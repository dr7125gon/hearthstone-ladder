import gzip
import json
import tempfile
import unittest
from pathlib import Path
from collector import Snapshot, save_snapshot
from export_web import export

class ArchiveExportTest(unittest.TestCase):
    def test_full_daily_export_and_recent_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"day.sqlite"
            for i in range(26):
                t=f"2026-12-28T10:{i:02}:00+00:00"
                save_snapshot(path, Snapshot(158,(158,157),t,t,3,("A","B","C"),10000,2))
            out=Path(tmp)/"day.json.gz"
            export([path],out,limit=None)
            with gzip.open(out,"rt",encoding="utf-8") as fp:
                d=json.load(fp)
            self.assertEqual(len(d["snapshots"]),26)
            self.assertEqual(d["names"],["A","B","C"])
            export([path],Path(tmp)/"recent.json",limit=24)
            self.assertEqual(len(json.loads((Path(tmp)/"recent.json").read_text())["snapshots"]),24)

    def test_publish_includes_all_archive_days(self):
        import os
        import shutil
        from unittest.mock import patch
        from prepare_pages import main
        from github_store import MARKER
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/"docs").mkdir()
            (root/"docs"/"index.html").write_text("test")
            dates=["2026-12-27","2026-12-28","2026-12-29"]
            for day in dates:
                t=day+"T10:00:00+00:00"
                save_snapshot(root/(day+".sqlite"),Snapshot(158,(158,157),t,t,3,("A","B","C"),10000,2))
            class FakeStore:
                base="/repo"
                def list_all(self,path):
                    return [{"id":1,"tag_name":"ladder-data-s158","body":MARKER}]
                def assets(self,release):
                    return [{"name":day+"--1234567890123456789.sqlite","state":"uploaded"} for day in dates]
                def download_if_exists(self,key,path):
                    shutil.copyfile(root/key.split("/")[-1],path)
            before=Path.cwd()
            try:
                os.chdir(root)
                with patch("prepare_pages.GitHubStore",FakeStore):
                    main()
                manifest=json.loads((root/"dist/data/history/index.json").read_text())
                self.assertEqual([d["day"] for d in manifest["days"]],dates)
                for d in manifest["days"]:
                    with gzip.open(root/"dist/data/history"/d["file"],"rt") as fp:
                        self.assertEqual(len(json.load(fp)["snapshots"]),1)
                self.assertEqual(len(json.loads((root/"dist/data/latest.json").read_text())["snapshots"]),2)
                latest=json.loads((root/"dist/data/latest.json").read_text())
                meta=json.loads((root/"dist/data/latest-meta.json").read_text())
                self.assertEqual(meta, {"format":1,"season":latest["season"],
                    "start":latest["snapshots"][-1]["start"],"end":latest["snapshots"][-1]["end"]})
            finally:
                os.chdir(before)

    def test_legacy_archive_can_append_smaller_snapshot_and_export_trims(self):
        from collector import read_rows
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"day.sqlite"
            first="2026-12-29T10:00:00+00:00"
            second="2026-12-29T10:05:00+00:00"
            old=tuple("P"+str(i) for i in range(1,10001))
            save_snapshot(path,Snapshot(158,(158,157),first,first,12000,old,10000,405))
            save_snapshot(path,Snapshot(158,(158,157),second,second,12000,old[:2000],2000,85))
            self.assertEqual(len(read_rows(path,first)),10000)
            self.assertEqual(len(read_rows(path,second)),2000)
            output=Path(tmp)/"history.json"
            export([path],output,limit=None)
            d=json.loads(output.read_text())
            self.assertEqual([len(s["ranks"]) for s in d["snapshots"]],[2000,2000])
            self.assertEqual([s["limit"] for s in d["snapshots"]],[2000,2000])
            self.assertEqual(len(d["names"]),2000)
            self.assertNotIn("P2001",d["names"])

    def test_partial_metadata_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"day.sqlite"
            t="2026-12-29T10:00:00+00:00"
            save_snapshot(path,Snapshot(158,(158,157),t,t,2000,("A","B"),2000,8,"prefix_double_checked_not_atomic"))
            out=Path(tmp)/"latest.json"
            export([path],out)
            snap=json.loads(out.read_text())["snapshots"][0]
            self.assertEqual(snap["consistency"],"prefix_double_checked_not_atomic")
            self.assertEqual(len(snap["ranks"]),2)
            self.assertEqual(snap["limit"],2000)
