import tempfile
import threading
import unittest
from pathlib import Path
from dataclasses import replace

from collector import rescue_prefix, RecoverableCaptureError, SeasonDrift, SnapshotDrift, CaptureError, Page, Snapshot, collect, parse_page, save_snapshot, read_rows, prune_candidates


def fake_data(page, total=51, season=158):
    return {"region": "AP", "seasonId": season,
            "seasonMetaData": {"AP": {"standard": {"seasons": [{"season_id": 158}, {"season_id": 157}]}}},
            "leaderboard": {"pagination": {"totalSize": total, "totalPages": (total+24)//25},
                            "rows": [{"rank": i, "accountid": f"P{i}"} for i in range((page-1)*25+1, min(page*25,total)+1)]}}


class FakeClient:
    def __init__(self, change=False, error=False, total=51):
        self.requests = 0
        self.cancelled = threading.Event()
        self.counts = {}
        self.change, self.error = change, error
        self.total = total
        self.lock = threading.Lock()

    def get(self, page, season, limit):
        with self.lock:
            self.requests += 1
            self.counts[page] = self.counts.get(page, 0) + 1
            n = self.counts[page]
        if page == 2 and self.error:
            raise CaptureError("simulated partial failure")
        d = fake_data(page, total=self.total)
        if self.change and page == 1 and n > 1:
            d["leaderboard"]["rows"][0]["accountid"] = "changed"
        return parse_page(d, page, season, limit)


class Tests(unittest.TestCase):
    def test_parse_and_limit(self):
        p = parse_page(fake_data(2), 2, 158, 30)
        self.assertEqual(len(p.rows), 5)
        self.assertEqual(p.rows[-1], (30, "P30"))

    def test_wrong_season(self):
        with self.assertRaises(SeasonDrift):
            parse_page(fake_data(1, season=157), 1, None, 50)

    def test_invalid_rank(self):
        d = fake_data(2)
        d["leaderboard"]["rows"][0]["rank"] = 25
        with self.assertRaises(CaptureError):
            parse_page(d, 2, 158, 50)

    def test_complete_and_clipped(self):
        s = collect(FakeClient(), 50)
        self.assertEqual(s.names, tuple(f"P{i}" for i in range(1,51)))
        self.assertEqual(s.requests, 4)
        self.assertEqual(s.total, 51)

    def test_full_2000_handles_80_pages(self):
        c = FakeClient(total=11485)
        s = collect(c, 2000)
        self.assertEqual(max(c.counts), 80)
        self.assertEqual(len(s.names), 2000)
        self.assertEqual(s.names[-1], "P2000")
        self.assertEqual(s.requests, 85)

    def test_mixed_update_rejected(self):
        with self.assertRaises(SnapshotDrift):
            collect(FakeClient(change=True), 50)

    def test_early_drift_stops_before_full_scan(self):
        c = FakeClient(change=True, total=11485)
        with self.assertRaises(SnapshotDrift):
            collect(c, 2000)
        self.assertEqual(c.requests, 26)

    def test_retry_uses_fresh_client_and_only_saves_success(self):
        from unittest.mock import patch
        from collector import main
        snap = collect(FakeClient(), 50)
        with patch("sys.argv", ["collector", "collect", "--limit", "50", "--drift-retries", "1"]), patch("collector.collect", side_effect=[SnapshotDrift("boundary changed"), snap]) as capture, patch("collector.time.sleep"), patch("collector.save_snapshot") as save:
            main()
            self.assertEqual(capture.call_count, 2)
            self.assertIsNot(capture.call_args_list[0].args[0], capture.call_args_list[1].args[0])
            save.assert_called_once()
            self.assertIs(save.call_args.args[1], snap)

    def test_skip_drift_never_writes_archive(self):
        from unittest.mock import patch
        from collector import main
        with patch("sys.argv", ["collector", "collect", "--github", "--prune", "--skip-drift", "--drift-retries", "1"]), patch("collector.collect", side_effect=SnapshotDrift("boundary changed")) as capture, patch("collector.time.sleep"), patch("collector.save_snapshot") as save, patch("github_store.GitHubStore") as remote:
            main()
            self.assertEqual(capture.call_count, 2)
            save.assert_not_called()
            remote.assert_not_called()

    def test_hard_error_not_skipped(self):
        from unittest.mock import patch
        from collector import main
        with patch("sys.argv", ["collector", "collect", "--github", "--prune", "--skip-drift", "--drift-retries", "1"]), patch("collector.collect", side_effect=CaptureError("HTTP 429; stop")) as capture, patch("collector.save_snapshot") as save:
            with self.assertRaises(CaptureError):
                main()
            self.assertEqual(capture.call_count, 1)
            save.assert_not_called()

    def test_prefix_rescue_only_after_two_full_failures(self):
        from unittest.mock import patch
        from collector import main
        snap = rescue_prefix(FakeClient(total=100), 100)
        with patch("sys.argv", ["collector", "collect", "--limit", "100", "--drift-retries", "1", "--rescue-prefix"]), patch("collector.collect", side_effect=SnapshotDrift("drift")) as full, patch("collector.rescue_prefix", return_value=snap) as rescue, patch("collector.save_snapshot") as save, patch("collector.time.sleep"):
            main()
            self.assertEqual(full.call_count, 2)
            rescue.assert_called_once()
            self.assertIs(save.call_args.args[1], snap)
        with patch("sys.argv", ["collector", "collect", "--limit", "100", "--drift-retries", "1", "--rescue-prefix"]), patch("collector.collect", side_effect=[RecoverableCaptureError("transient"), snap]), patch("collector.rescue_prefix") as rescue, patch("collector.save_snapshot"), patch("collector.time.sleep"):
            main()
            rescue.assert_not_called()

    def test_rescue_keeps_only_verified_prefix(self):
        class BadMiddle(FakeClient):
            def get(self, page, season, limit):
                if page == 6:
                    raise RecoverableCaptureError("temporary read failure")
                return super().get(page, season, limit)
        snap = rescue_prefix(BadMiddle(total=400), 400)
        self.assertEqual(len(snap.names), 100)
        self.assertEqual(snap.consistency, "prefix_double_checked_not_atomic")
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/"day.sqlite"
            save_snapshot(path, snap)
            self.assertEqual(len(read_rows(path)), 100)
        class HardMiddle(BadMiddle):
            def get(self, page, season, limit):
                if page == 6:
                    raise CaptureError("HTTP 429; stop")
                return super().get(page, season, limit)
        with self.assertRaises(CaptureError):
            rescue_prefix(HardMiddle(total=400), 400)

    def test_rescue_rejects_changed_boundary(self):
        class MovingBoundary(FakeClient):
            def get(self, page, season, limit):
                p = super().get(page, season, limit)
                if page == 4 and self.counts[page] > 2:
                    return replace(p, rows=((76, "changed"),)+p.rows[1:])
                return p
        with self.assertRaises(SnapshotDrift):
            rescue_prefix(MovingBoundary(total=300), 300)

    def test_season_mismatch_retries_then_rescues(self):
        from unittest.mock import patch
        from collector import main
        snap = rescue_prefix(FakeClient(total=100), 100)
        with patch("sys.argv", ["collector", "collect", "--limit", "100", "--drift-retries", "1", "--rescue-prefix"]), patch("collector.collect", side_effect=SeasonDrift("bad season")) as full, patch("collector.rescue_prefix", return_value=snap) as rescue, patch("collector.save_snapshot") as save, patch("collector.time.sleep"):
            main()
            self.assertEqual(full.call_count, 2)
            rescue.assert_called_once()
            save.assert_called_once()

    def test_rescue_season_change_discards_even_valid_prefix(self):
        class ChangedSeason(FakeClient):
            def get(self, page, season, limit):
                if page == 6:
                    raise SeasonDrift("changed season")
                return super().get(page, season, limit)
        with self.assertRaises(SeasonDrift):
            rescue_prefix(ChangedSeason(total=400), 400)

    def test_missing_page_rejected(self):
        with self.assertRaises(CaptureError):
            collect(FakeClient(error=True), 50)

    def test_sqlite_roundtrip_duplicate_names(self):
        s = Snapshot(158, (158,157), "2026-12-28T10:00:00+00:00",
                     "2026-12-28T10:00:15+00:00", 3, ("A","同名","同名"), 10000, 2)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/"day.sqlite"
            save_snapshot(path,s)
            self.assertEqual(read_rows(path), [(1,"A"), (2,"同名"), (3,"同名")])
            s2 = replace(s, started="2026-12-28T10:05:00+00:00", finished="2026-12-28T10:05:10+00:00")
            save_snapshot(path,s2)
            import sqlite3
            with sqlite3.connect(path) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM snapshots").fetchone()[0], 2)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM rank_vectors").fetchone()[0], 1)
                self.assertEqual(db.execute("SELECT duplicate_names FROM snapshots LIMIT 1").fetchone()[0], 1)

    def test_retention(self):
        keys = ["season/156/2026-10-30.sqlite", "season/157/2026-11-30.sqlite",
                "season/158/2026-12-28.sqlite", "season/159/2027-01-01.sqlite", "watchlist.json",
                "season/156/unexpected.json"]
        self.assertEqual(prune_candidates(keys,(158,157)), keys[:1])
        self.assertEqual(prune_candidates(keys,(158,)), [])

if __name__ == "__main__":
    unittest.main()
