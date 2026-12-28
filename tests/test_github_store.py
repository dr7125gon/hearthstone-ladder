import hashlib
import tempfile
import unittest
from pathlib import Path
from github_store import GitHubStore, GitHubError, APIError, matching_assets, old_release_seasons, MARKER

class FakeStore(GitHubStore):
    def __init__(self):
        super().__init__("owner/repo", "test-token")
        self.rel = {"id": 1, "tag_name": "ladder-data-s158", "body": MARKER}
        self.data = b"SQLite format 3\x00previous"
        self.old = {"id": 42, "name": "2026-12-28--0000000000000000001.sqlite",
                    "state": "uploaded", "size": len(self.data)}
        self.objects = [self.old]
        self.blobs = {42: self.data}
        self.deleted = []
        self.corrupt = False
    def release(self, season, create=False):
        return self.rel
    def assets(self, release):
        return self.objects[:]
    def request(self, method, path, data=None, **kwargs):
        if method == "POST":
            from urllib.parse import parse_qs, urlsplit
            name = parse_qs(urlsplit(path).query)["name"][0]
            a = {"id": 43, "name": name, "state": "uploaded", "size": len(data),
                 "digest": "sha256:" + hashlib.sha256(data).hexdigest()}
            self.objects.append(a)
            self.blobs[43] = b"corrupt" if self.corrupt else data
            return a
        if method == "GET":
            return self.blobs[int(path.rsplit("/",1)[1])]
        if method == "DELETE":
            i = int(path.rsplit("/",1)[1])
            self.deleted.append(i)
            self.objects = [a for a in self.objects if a["id"] != i]
            return None
        raise AssertionError(method)

class Tests(unittest.TestCase):
    def test_download_latest(self):
        g = FakeStore()
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "day.sqlite"
            g.download_if_exists("season/158/2026-12-28.sqlite", p)
            self.assertEqual(p.read_bytes(), g.data)

    def test_upload_then_clean(self):
        g = FakeStore()
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "db.sqlite"
            p.write_bytes(b"SQLite format 3\x00next")
            g.upload("season/158/2026-12-28.sqlite", p)
            self.assertEqual(g.deleted, [42])
            self.assertEqual(g.blobs[43], p.read_bytes())

    def test_corrupted_upload_keeps_old_asset(self):
        g = FakeStore()
        g.corrupt = True
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "db.sqlite"
            p.write_bytes(b"SQLite format 3\x00new")
            with self.assertRaises(GitHubError):
                g.upload("season/158/2026-12-28.sqlite", p)
            self.assertEqual(g.deleted, [43])
            self.assertIn(g.old, g.objects)

    def test_retention_safety(self):
        rels = [{"tag_name": f"ladder-data-s{i}", "body": MARKER} for i in [156,157,158,159]]
        rels.extend([{"tag_name":"ladder-data-s155","body":"unrelated"},
                     {"tag_name":"v1.0","body":MARKER},
                     {"tag_name":"ladder-data-s154","body":MARKER,"immutable":True}])
        self.assertEqual(old_release_seasons(rels,(158,157)),rels[:1])

    def test_asset_safe_sort(self):
        g = FakeStore()
        a = {**g.old, "name":"2026-12-28--0000000000000000002.sqlite"}
        self.assertEqual(matching_assets([g.old, a], "2026-12-28"), [a,g.old])
        self.assertEqual(matching_assets([a], "2026-12-29"), [])

if __name__ == "__main__":
    unittest.main()
