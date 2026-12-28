"""Build website with raw recent leaderboard snapshots from GitHub Releases."""
from pathlib import Path
import re
import shutil
import tempfile
from github_store import GitHubStore, MARKER, TAG, ASSET
from export_web import export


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
    days = sorted({m[1] for a in store.assets(latest) if (m:=ASSET.fullmatch(a.get("name",""))) and a.get("state")=="uploaded"})[-2:]
    if not days:
        raise RuntimeError("Latest production release has no archived days")
    with tempfile.TemporaryDirectory() as tmp:
        paths=[]
        for day in days:
            path=Path(tmp)/f"{day}.sqlite"
            store.download_if_exists(f"season/{season}/{day}.sqlite",path)
            if not path.exists():
                raise RuntimeError("Expected daily archive missing")
            paths.append(path)
        export(paths,dest/"data/latest.json",limit=24,sample=False)

if __name__=="__main__":
    main()
