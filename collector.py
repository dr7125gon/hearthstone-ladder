#!/usr/bin/env python3
"""Blizzard regional Standard leaderboard snapshot collector (stdlib + optional GitHub Releases persistence)."""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import gzip
import hashlib
import json
import math
import os
import re
import sqlite3
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = "https://hearthstone.blizzard.com/en-us/api/community/leaderboardsData"
REGION = os.environ.get("LADDER_REGION", "AP").upper()
if REGION not in {"AP", "EU", "US"}:
    raise ValueError("LADDER_REGION must be AP, EU or US")
MODE, PAGE_SIZE, MAX_RANK = "standard", 25, 2000
CHECKPOINT_PAGES = 25
TZ = ZoneInfo("Asia/Taipei")
MAX_RESPONSE = 4_000_000


class CaptureError(RuntimeError):
    pass


class RecoverableCaptureError(CaptureError):
    """Transient source/read failure; retry a full capture, then rescue."""


class SnapshotDrift(RecoverableCaptureError):
    """Expected source movement during capture; discard and wait for next interval."""


class SeasonDrift(SnapshotDrift):
    """Source season metadata disagrees; retry from page 1, never mix seasons."""


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


@dataclass(frozen=True)
class Page:
    season: int
    seasons: tuple[int, ...]
    total: int
    rows: tuple[tuple[int, str], ...]


def parse_page(data: dict, page: int, season: int | None, limit: int) -> Page:
    """Reject malformed pages, wrong seasons/regions and missing rank positions."""
    try:
        if data["region"] != REGION:
            raise CaptureError("Unexpected region")
        actual = int(data["seasonId"])
        seasons = tuple(int(s["season_id"]) for s in data["seasonMetaData"][REGION][MODE]["seasons"])
        if not seasons or actual != seasons[0] or (season is not None and actual != season):
            raise SeasonDrift("Unexpected or changed current season")
        lb = data["leaderboard"]
        total = int(lb["pagination"]["totalSize"])
        pages = int(lb["pagination"]["totalPages"])
        if total < 0 or pages != math.ceil(total / PAGE_SIZE):
            raise CaptureError("Invalid pagination")
        rows = tuple((int(row["rank"]), row["accountid"]) for row in lb["rows"])
        first = (page - 1) * PAGE_SIZE + 1
        expected = tuple(range(first, min(page * PAGE_SIZE, total) + 1))
        if tuple(r for r, _ in rows) != expected:
            raise RecoverableCaptureError(f"Page {page}: incomplete/noncontiguous ranks")
        if REGION != "AP":
            # The official regional list can include an unnamed rank. Keep its
            # position but represent an unavailable name as the empty string.
            # No identity should be inferred from an empty name.
            rows = tuple((r, "" if n is None or isinstance(n, str) and not n.strip() else n)
                         for r, n in rows)
        if any(not isinstance(n, str) or (REGION == "AP" and not n.strip()) for _, n in rows):
            raise CaptureError(f"Page {page}: invalid player name type or value")
        return Page(actual, seasons, total, tuple((rank, name) for rank, name in rows if rank <= limit))
    except (KeyError, TypeError, ValueError, IndexError) as e:
        raise CaptureError(f"Page {page}: malformed response: {e}") from e


class Client:
    """Rate-limited, bounded concurrency; stop on denial / rate limit."""
    def __init__(self, rps: float = 2, timeout: float = 20, budget: float = 270):
        self.rps, self.timeout = rps, timeout
        self.deadline = time.monotonic() + budget
        self.next_request = 0.0
        self.lock = threading.Lock()
        self.cancelled = threading.Event()
        self.requests = 0

    def get(self, page: int, season: int | None, limit: int) -> Page:
        for attempt in range(2):
            if self.cancelled.is_set():
                raise CaptureError("Capture cancelled")
            with self.lock:
                now = time.monotonic()
                slot = max(now, self.next_request)
                self.next_request = slot + 1 / self.rps
            if slot >= self.deadline or self.cancelled.wait(max(0, slot - now)):
                raise RecoverableCaptureError("Capture time budget exceeded/cancelled")
            remaining = self.deadline - time.monotonic()
            if remaining <= 0:
                raise RecoverableCaptureError("Capture time budget exceeded")
            query = {"region": REGION, "leaderboardId": MODE, "page": page}
            if season is not None:
                query["seasonId"] = season
            req = urllib.request.Request(BASE + "?" + urllib.parse.urlencode(query), headers={
                "Accept": "application/json", "Accept-Encoding": "gzip",
                "User-Agent": f"{REGION}-Standard-Ladder-Archive/0.1 (read-only leaderboard collector)",
            })
            try:
                with self.lock:
                    self.requests += 1
                with urllib.request.urlopen(req, timeout=min(self.timeout, remaining)) as resp:
                    raw = resp.read(MAX_RESPONSE + 1)
                    if len(raw) > MAX_RESPONSE:
                        raise CaptureError("Response too large")
                    if resp.headers.get("Content-Encoding", "").lower() == "gzip":
                        raw = gzip.decompress(raw)
                        if len(raw) > MAX_RESPONSE:
                            raise CaptureError("Decompressed response too large")
                    if time.monotonic() > self.deadline:
                        raise RecoverableCaptureError("Capture time budget exceeded")
                    return parse_page(json.loads(raw), page, season, limit)
            except urllib.error.HTTPError as e:
                if e.code in (403, 429):
                    self.cancelled.set()
                    raise CaptureError(f"HTTP {e.code}; stop, Retry-After={e.headers.get('Retry-After', 'not provided')}") from e
                if e.code not in (500, 502, 503, 504) or attempt:
                    raise (RecoverableCaptureError if e.code in (500, 502, 503, 504) else CaptureError)(f"Page {page}: HTTP {e.code}") from e
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as e:
                if attempt:
                    raise RecoverableCaptureError(f"Page {page}: {e}") from e
            if self.cancelled.wait(2):
                raise CaptureError("Capture cancelled")
        raise CaptureError("Request failed")


@dataclass(frozen=True)
class Snapshot:
    season: int
    seasons: tuple[int, ...]
    started: str
    finished: str
    total: int
    names: tuple[str, ...]
    limit: int
    requests: int
    consistency: str = "boundary_checked_not_atomic"

    @property
    def day(self):
        return datetime.fromisoformat(self.started).astimezone(TZ).date().isoformat()


def collect(client, limit: int, workers: int = 2) -> Snapshot:
    if not 1 <= limit <= MAX_RANK:
        raise CaptureError(f"Capture limit must be between 1 and {MAX_RANK}")
    started = utc_now()
    first = client.get(1, None, limit)
    if first.total == 0:
        raise CaptureError("Empty current leaderboard; not storing/pruning")
    count = min(first.total, limit)
    n_pages = math.ceil(count / PAGE_SIZE)
    pages = {1: first}
    def validate(p: Page):
        if p.season != first.season or p.seasons[:2] != first.seasons[:2]:
            raise SeasonDrift("Season changed during capture")
        if min(p.total, limit) != count:
            raise SnapshotDrift("Tracked population changed during capture")
    def check_boundary(i):
        check = client.get(i, first.season, limit)
        validate(check)
        if check.rows != pages[i].rows:
            raise SnapshotDrift(f"Page {i} changed during capture; discard mixed snapshot")

    # Drain each batch before checking the first page again. Detect drift
    # earlier without increasing request rate or concurrent requests.
    with cf.ThreadPoolExecutor(max_workers=workers) as pool:
        pending = {}
        next_page = 2
        for batch_end in range(CHECKPOINT_PAGES, n_pages + CHECKPOINT_PAGES, CHECKPOINT_PAGES):
            batch_end = min(batch_end, n_pages)
            def fill():
                nonlocal next_page
                while len(pending) < workers and next_page <= batch_end:
                    pending[pool.submit(client.get, next_page, first.season, limit)] = next_page
                    next_page += 1
            fill()
            try:
                while pending:
                    done, _ = cf.wait(pending, return_when=cf.FIRST_COMPLETED)
                    # Resolve completed requests before checking drift, so
                    # an HTTP denial in the same batch is not retried.
                    completed = []
                    failure = None
                    for f in done:
                        page = pending.pop(f)
                        try:
                            completed.append((page, f.result()))
                        except RecoverableCaptureError as exc:
                            failure = exc
                    if failure:
                        raise failure
                    for page, value in completed:
                        validate(value)
                        pages[page] = value
                    fill()
                if batch_end < n_pages:
                    check_boundary(1)
            except RecoverableCaptureError:
                # Let already-issued requests finish and surface hard errors
                # before deciding that a clean retry is safe.
                for f in pending:
                    try:
                        f.result()
                    except RecoverableCaptureError:
                        pass
                raise
            except BaseException:
                client.cancelled.set()
                for f in pending:
                    f.cancel()
                raise
    # Boundary rechecks catch some, but not all, non-atomic page updates.
    for i in sorted({1, n_pages}):
        check_boundary(i)
    rows = tuple(row for i in range(1, n_pages + 1) for row in pages[i].rows)
    if tuple(r for r, _ in rows) != tuple(range(1, count + 1)):
        raise CaptureError("Missing/noncontiguous final ranks")
    return Snapshot(first.season, first.seasons, started, utc_now(), first.total,
                    tuple(n for _, n in rows), limit, client.requests)


def rescue_prefix(client, limit: int) -> Snapshot:
    """Fresh, bounded top-first rescue. Two equal reads per group, including
    the preceding boundary page; stop at first uncertain group. Not atomic."""
    started = utc_now()
    first = client.get(1, None, limit)
    count = min(first.total, limit)
    n_pages = math.ceil(count / PAGE_SIZE)
    if not n_pages:
        raise SnapshotDrift("Empty leaderboard during rescue")
    accepted = {}
    def read(i):
        p = client.get(i, first.season, limit)
        if p.season != first.season or p.seasons[:2] != first.seasons[:2]:
            raise SeasonDrift("Season changed during rescue")
        if min(p.total, limit) != count:
            raise SnapshotDrift("Tracked population changed during rescue")
        return p
    for lo in range(1, n_pages + 1, 4):
        hi = min(lo + 3, n_pages)
        indices = range(max(1, lo - 1), hi + 1)
        try:
            a = {i: read(i) for i in indices}
            b = {i: read(i) for i in indices}
            if lo > 1 and (a[lo-1].rows != accepted[lo-1].rows or
                           b[lo-1].rows != accepted[lo-1].rows):
                # Boundary changed: do not retain the preceding group either.
                for i in range(max(1, lo-4), lo):
                    accepted.pop(i, None)
                raise SnapshotDrift("Rescue boundary changed")
            if any(a[i].rows != b[i].rows for i in indices):
                raise SnapshotDrift("Unstable rescue group")
        except SeasonDrift:
            # A season mismatch invalidates the entire rescue, even its earlier prefix.
            raise
        except RecoverableCaptureError as exc:
            print(f"Rescue stopped at rank {(lo-1)*PAGE_SIZE+1}: {exc}", flush=True)
            break
        accepted.update({i: b[i] for i in range(lo, hi + 1)})
        # Prioritize the high end: stop extending after a bounded time budget.
        if client.cancelled.is_set():
            raise CaptureError("Rescue cancelled")
    if not accepted:
        raise SnapshotDrift("No reliably observed prefix")
    rows = tuple(row for i in sorted(accepted) for row in accepted[i].rows)
    if tuple(r for r, _ in rows) != tuple(range(1, len(rows)+1)):
        raise CaptureError("Invalid rescued prefix")
    return Snapshot(first.season, first.seasons, started, utc_now(), first.total,
                    tuple(n for _, n in rows), limit, client.requests,
                    "prefix_double_checked_not_atomic")


SCHEMA = """
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS names(id INTEGER PRIMARY KEY, display_name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS rank_vectors(
    hash TEXT PRIMARY KEY, rank_count INTEGER NOT NULL, encoding TEXT NOT NULL,
    payload BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS snapshots(
    started_utc TEXT PRIMARY KEY, finished_utc TEXT NOT NULL,
    season INTEGER NOT NULL, source_total INTEGER NOT NULL, rank_count INTEGER NOT NULL,
    rank_limit INTEGER NOT NULL, requests INTEGER NOT NULL, duplicate_names INTEGER NOT NULL,
    consistency TEXT NOT NULL, vector_hash TEXT NOT NULL REFERENCES rank_vectors(hash)
);
"""


def save_snapshot(path: Path, snap: Snapshot):
    path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(path) as db:
        db.executescript(SCHEMA)
        with db:
            for key, value in {"schema_version": "1", "region": REGION, "mode": MODE,
                               "season": str(snap.season), "day_taipei": snap.day}.items():
                db.execute("INSERT OR IGNORE INTO metadata VALUES (?,?)", (key, value))
                if db.execute("SELECT value FROM metadata WHERE key=?", (key,)).fetchone()[0] != value:
                    raise CaptureError(f"Database metadata mismatch: {key}")
            # Daily archives can contain snapshots from before and after a
            # scope change. Keep the largest stored limit as legacy metadata;
            # each snapshot has its own exact rank_limit and rank_count.
            db.execute("INSERT OR IGNORE INTO metadata VALUES ('rank_limit',?)", (str(snap.limit),))
            old_limit = int(db.execute("SELECT value FROM metadata WHERE key='rank_limit'").fetchone()[0])
            if snap.limit > old_limit:
                db.execute("UPDATE metadata SET value=? WHERE key='rank_limit'", (str(snap.limit),))
            db.executemany("INSERT OR IGNORE INTO names(display_name) VALUES (?)",
                           ((n,) for n in dict.fromkeys(snap.names)))
            ids = {name: i for i, name in db.execute("SELECT id,display_name FROM names")}
            raw = struct.pack(f"<{len(snap.names)}I", *(ids[n] for n in snap.names))
            digest = hashlib.sha256(raw).hexdigest()
            db.execute("INSERT OR IGNORE INTO rank_vectors VALUES (?,?,?,?)",
                       (digest, len(snap.names), "u32le+zlib", zlib.compress(raw, 6)))
            duplicates = sum(c - 1 for c in Counter(snap.names).values() if c > 1)
            db.execute("INSERT INTO snapshots VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (snap.started, snap.finished, snap.season, snap.total, len(snap.names),
                        snap.limit, snap.requests, duplicates, snap.consistency, digest))
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise CaptureError("SQLite quick_check failed")


def read_rows(path: Path, started: str | None = None):
    if not path.is_file():
        raise CaptureError(f"Database does not exist: {path}")
    with sqlite3.connect(f"file:{path.resolve()}?mode=ro", uri=True) as db:
        if started:
            row = db.execute("SELECT v.payload,v.rank_count,v.hash FROM snapshots s JOIN rank_vectors v ON s.vector_hash=v.hash WHERE s.started_utc=?", (started,)).fetchone()
        else:
            row = db.execute("SELECT v.payload,v.rank_count,v.hash FROM snapshots s JOIN rank_vectors v ON s.vector_hash=v.hash ORDER BY s.started_utc DESC LIMIT 1").fetchone()
        if not row:
            raise CaptureError("No snapshot")
        raw = zlib.decompress(row[0])
        if hashlib.sha256(raw).hexdigest() != row[2]:
            raise CaptureError("Corrupted rank vector")
        ids = struct.unpack(f"<{row[1]}I", raw)
        names = dict(db.execute("SELECT id,display_name FROM names"))
        return [(i, names[name_id]) for i, name_id in enumerate(ids, 1)]


def prune_candidates(keys, seasons):
    """Only remove older seasons, never current, previous, newer or unknown keys."""
    if len(seasons) < 2 or not seasons[0] > seasons[1]:
        return []
    cutoff = seasons[1]
    return [k for k in keys if (m := re.fullmatch(r"season/(\d+)/\d{4}-\d{2}-\d{2}\.sqlite", k))
            and int(m[1]) < cutoff]



def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="action", required=True)
    run = sub.add_parser("collect")
    run.add_argument("--limit", type=int, default=MAX_RANK)
    run.add_argument("--rps", type=float, default=2)
    run.add_argument("--workers", type=int, default=2)
    run.add_argument("--budget", type=float, default=270)
    run.add_argument("--output", type=Path, default=Path("data"))
    run.add_argument("--github", action="store_true")
    run.add_argument("--prune", action="store_true")
    run.add_argument("--skip-drift", action="store_true", help="Discard a moving leaderboard without pausing the next scheduled capture")
    run.add_argument("--drift-retries", type=int, choices=(0, 1), default=0, help="Retry a discarded mixed snapshot once with a fresh collection")
    run.add_argument("--rescue-prefix", action="store_true", help="After full retry fails, independently verify a top-ranked prefix")
    show = sub.add_parser("show")
    show.add_argument("database", type=Path)
    show.add_argument("--started")
    show.add_argument("--limit", type=int, default=10)
    args = p.parse_args()
    if args.action == "show":
        print(json.dumps(read_rows(args.database, args.started)[:args.limit], ensure_ascii=False))
        return
    if not 1 <= args.limit <= MAX_RANK or not 0 < args.rps <= 2 or not 1 <= args.workers <= 2 or not 0 < args.budget <= 300:
        p.error(f"limit 1–{MAX_RANK}, rps (0,2], workers 1–2, budget (0,300]")
    if args.github and args.limit != MAX_RANK:
        p.error(f"GitHub production requires full {MAX_RANK} limit; test locally")
    if args.prune and not args.github:
        p.error("--prune is available with --github only")
    if args.rescue_prefix and args.drift_retries != 1:
        p.error("--rescue-prefix requires one full retry")
    for attempt in range(args.drift_retries + 1):
        client = Client(args.rps, budget=args.budget)
        try:
            snap = collect(client, args.limit, args.workers)
            break
        except RecoverableCaptureError as exc:
            if attempt < args.drift_retries:
                print(f"Snapshot attempt {attempt + 1} discarded: {exc}. Retrying from page 1.", flush=True)
                time.sleep(1)
                continue
            if args.rescue_prefix:
                try:
                    snap = rescue_prefix(Client(args.rps, budget=45), args.limit)
                    print(f"Rescued {len(snap.names)} ranks after two failed full captures.", flush=True)
                    break
                except RecoverableCaptureError as rescue_error:
                    print(f"Prefix rescue also failed: {rescue_error}", flush=True)
            if not args.skip_drift:
                raise
            message = (f"Snapshot skipped after {attempt + 1} attempt(s): {exc}. "
                       "No archive was written; previous valid snapshots retained. "
                       "Retry at the next scheduled interval.")
            print(message)
            if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
                with open(summary, "a", encoding="utf-8") as out:
                    out.write("### Snapshot skipped — source changed\n\n" + message + "\n")
            return
    key = f"season/{snap.season}/{snap.day}.sqlite"
    path = args.output / key
    from github_store import GitHubStore
    remote = GitHubStore() if args.github else None
    if remote:
        if path.exists():
            raise CaptureError("Use a fresh working directory for GitHub collection")
        remote.download_if_exists(key, path)
    save_snapshot(path, snap)
    if remote:
        remote.upload(key, path)
        if args.prune:
            remote.prune(snap.seasons)
    # Only a newly persisted capture may trigger an external notification.
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a", encoding="utf-8") as out:
            out.write(f"captured=true\ncapture_path={path}\ncapture_started={snap.started}\n")
    print(json.dumps({"region": REGION, "season": snap.season, "retained_seasons": list(snap.seasons[:2]),
                      "source_total": snap.total, "tracked": len(snap.names),
                      "unnamed_ranks": sum(not n.strip() for n in snap.names),
                      "started_utc": snap.started, "finished_utc": snap.finished,
                      "requests": snap.requests, "path": str(path),
                      "consistency": snap.consistency}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"Operation failed (invalid captures are never published): {e}", file=sys.stderr)
        sys.exit(1)
