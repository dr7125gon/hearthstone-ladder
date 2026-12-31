"""GitHub-only persistence: versioned, per-day SQLite release assets.

Each release is explicitly marked as belonging to this collector. An uploaded
asset is validated before any superseded asset can be removed.
"""
from __future__ import annotations
import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REGION = os.environ.get("LADDER_REGION", "AP").upper()
if REGION not in {"AP", "EU", "US"}:
    raise ValueError("LADDER_REGION must be AP, EU or US")
MARKER = f"{REGION.lower()}-standard-ladder-archive:v1"
TAG_PREFIX = "ladder-data-s" if REGION == "AP" else f"ladder-data-{REGION.lower()}-s"
TAG = re.compile(re.escape(TAG_PREFIX) + r"(\d+)")
KEY = re.compile(r"season/(\d+)/(\d{4}-\d{2}-\d{2})\.sqlite")
ASSET = re.compile(r"(\d{4}-\d{2}-\d{2})--(\d{19})\.sqlite")
MAX_DB = 100_000_000


class GitHubError(RuntimeError):
    pass


class APIError(GitHubError):
    def __init__(self, status, method, path):
        self.status = status
        super().__init__(f"GitHub HTTP {status}: {method} {path}")


def old_release_seasons(releases, seasons):
    if len(seasons) < 2 or not seasons[0] > seasons[1]:
        return []
    return [r for r in releases
            if (m := TAG.fullmatch(r.get("tag_name", "")))
            and int(m[1]) < seasons[1]
            and r.get("body") == MARKER
            and not r.get("immutable")]


def matching_assets(assets, day):
    return sorted([a for a in assets if (m := ASSET.fullmatch(a.get("name", "")))
                   and m[1] == day and a.get("state") == "uploaded"
                   and 0 < int(a.get("size", 0)) <= MAX_DB],
                  key=lambda a: a["name"], reverse=True)


class GitHubStore:
    def __init__(self, repo=None, token=None):
        self.repo = repo or os.environ["GITHUB_REPOSITORY"]
        self.token = token or os.environ["GH_TOKEN"]
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", self.repo) or not self.token:
            raise GitHubError("Invalid repository or missing GH_TOKEN")
        self.base = f"/repos/{self.repo}"

    def request(self, method, path, data=None, *, upload=False, binary=False):
        host = "https://uploads.github.com" if upload else "https://api.github.com"
        if data is not None and not upload:
            data = json.dumps(data).encode()
        req = urllib.request.Request(host + path, data=data, method=method, headers={
            "Accept": "application/octet-stream" if binary else "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": f"{REGION}-Standard-Ladder-Archive/0.2",
            "Content-Type": "application/octet-stream" if upload else "application/json",
        })
        # A signed CDN redirect does not need our GitHub token.
        req.add_unredirected_header("Authorization", f"Bearer {self.token}")
        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                raw = response.read(MAX_DB + 1)
        except urllib.error.HTTPError as e:
            raise APIError(e.code, method, path) from e
        if len(raw) > MAX_DB:
            raise GitHubError("Response exceeded archive size limit")
        return raw if binary else json.loads(raw) if raw else None

    def list_all(self, path):
        result = []
        for page in range(1, 101):
            items = self.request("GET", f"{path}?per_page=100&page={page}")
            if not isinstance(items, list):
                raise GitHubError("Expected list")
            result.extend(items)
            if len(items) < 100:
                return result
        raise GitHubError("Pagination bound exceeded")

    def release(self, season, create=False):
        tag = f"{TAG_PREFIX}{season}"
        try:
            r = self.request("GET", f"{self.base}/releases/tags/{tag}")
        except APIError as e:
            if e.status != 404:
                raise
            if not create:
                return None
            r = self.request("POST", f"{self.base}/releases",
                             {"tag_name": tag, "name": f"{REGION} Standard season {season} archive",
                              "body": MARKER, "prerelease": True, "draft": False})
        if r.get("tag_name") != tag or r.get("body") != MARKER or r.get("immutable") or r.get("draft"):
            raise GitHubError("Refusing to modify release not owned by collector, draft, or immutable")
        return r

    def assets(self, release):
        return self.list_all(f"{self.base}/releases/{release['id']}/assets")

    def download_if_exists(self, key, path: Path):
        m = KEY.fullmatch(key)
        if not m or path.exists():
            raise GitHubError("Invalid key or stale local path")
        r = self.release(int(m[1]))
        if r is None:
            return
        candidates = matching_assets(self.assets(r), m[2])
        if not candidates:
            return
        latest = candidates[0]
        raw = self.request("GET", f"{self.base}/releases/assets/{latest['id']}", binary=True)
        if len(raw) != latest["size"] or not raw.startswith(b"SQLite format 3\x00"):
            raise GitHubError("Download size/header mismatch; refusing to overwrite archive")
        digest = latest.get("digest")
        if digest and digest != "sha256:" + hashlib.sha256(raw).hexdigest():
            raise GitHubError("Archive digest mismatch")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)

    def upload(self, key, path: Path):
        m = KEY.fullmatch(key)
        if not m:
            raise GitHubError("Invalid key")
        raw = path.read_bytes()
        if not raw or len(raw) > MAX_DB:
            raise GitHubError("Daily archive too large")
        r = self.release(int(m[1]), create=True)
        name = f"{m[2]}--{time.time_ns():019d}.sqlite"
        a = self.request("POST", f"{self.base}/releases/{r['id']}/assets?"
                         + urllib.parse.urlencode({"name": name}), raw, upload=True)
        if a.get("name") != name or a.get("state") != "uploaded" or a.get("size") != len(raw):
            raise GitHubError("Upload confirmation invalid; keeping previous archives")
        digest = a.get("digest")
        if digest and digest != "sha256:" + hashlib.sha256(raw).hexdigest():
            raise GitHubError("Upload digest mismatch")
        # Re-read the uploaded bytes before cleaning up prior versions.
        downloaded = self.request("GET", f"{self.base}/releases/assets/{a['id']}", binary=True)
        if hashlib.sha256(downloaded).digest() != hashlib.sha256(raw).digest():
            self.request("DELETE", f"{self.base}/releases/assets/{a['id']}")
            raise GitHubError("Uploaded archive differs; removed only the new invalid asset")
        current = matching_assets(self.assets(r), m[2])
        if not current or current[0]["id"] != a["id"]:
            raise GitHubError("Unexpected concurrent upload; keeping all versions")
        for old in current[1:]:
            self.request("DELETE", f"{self.base}/releases/assets/{old['id']}")
        print(f"Published archive: {name}", flush=True)

    def prune(self, seasons):
        # Called only after complete, validated current-season data is published.
        for release in old_release_seasons(self.list_all(f"{self.base}/releases"), seasons):
            assets = self.assets(release)
            if any(not ASSET.fullmatch(a.get("name", "")) for a in assets):
                print(f"Skip pruning release with unfamiliar assets: {release['tag_name']}", flush=True)
                continue
            self.request("DELETE", f"{self.base}/releases/{release['id']}")
            print(f"Pruned old season release {release['tag_name']}", flush=True)
