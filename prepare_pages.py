"""Build website with raw recent leaderboard snapshots from GitHub Releases."""
from pathlib import Path
import re
import json
import hashlib
import shutil
import tempfile
from github_store import GitHubStore, MARKER, TAG, ASSET
from export_web import export
from collector import MAX_RANK


def main():
    dest = Path("dist")
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree("docs", dest)
    store = GitHubStore()
    rels = [r for r in store.list_all(f"{store.base}/releases")
            if TAG.fullmatch(r.get("tag_name","")) and r.get("body")==MARKER and not r.get("draft")]
    if not rels:
        print("No production releases yet: deploying clearly labeled development sample")
        return
    latest = max(rels,key=lambda r:int(TAG.fullmatch(r["tag_name"])[1]))
    season = int(TAG.fullmatch(latest["tag_name"])[1])
    days = sorted({m[1] for a in store.assets(latest) if (m:=ASSET.fullmatch(a.get("name",""))) and a.get("state")=="uploaded"})
    if not days:
        raise RuntimeError("Latest production release has no archived days")
    with tempfile.TemporaryDirectory() as tmp:
        paths=[]
        history = dest / "data/history"
        history.mkdir(parents=True, exist_ok=True)
        manifest = []
        for day in days:
            path=Path(tmp)/f"{day}.sqlite"
            store.download_if_exists(f"season/{season}/{day}.sqlite",path)
            if not path.exists():
                raise RuntimeError("Expected daily archive missing")
            if day in days[-2:]:
                paths.append(path)
            revision = hashlib.sha256(f"prefix-rescue-v1:rank-limit:{MAX_RANK}:".encode()+path.read_bytes()).hexdigest()[:16]
            filename = f"{day}-{revision}.json.gz"
            export([path], history/filename, limit=None, sample=False)
            manifest.append({"day": day, "file": filename})
        latest_path = dest / "data/latest.json"
        export(paths, latest_path, limit=24, sample=False)
        # Tiny version check: clients only fetch the full rankings for a new capture.
        latest_data = json.loads(latest_path.read_text(encoding="utf-8"))
        snapshot = latest_data["snapshots"][-1]
        (dest / "data/latest-meta.json").write_text(json.dumps({
            "format": 1, "season": latest_data["season"],
            "start": snapshot["start"], "end": snapshot["end"],
        }, separators=(",", ":")), encoding="utf-8")
        (history/"index.json").write_text(json.dumps({"format":1,"season":season,"days":manifest},separators=(",",":")), encoding="utf-8")

if __name__=="__main__":
    main()
