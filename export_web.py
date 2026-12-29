"""Export rank snapshots only, for browser-side on-demand analysis."""
from pathlib import Path
import argparse
import json
import sqlite3
import struct
import hashlib
import zlib
import gzip
from collector import MAX_RANK

def export(paths, output, limit=24, sample=False):
    entries = []
    for path in paths:
        with sqlite3.connect(f"file:{Path(path).resolve()}?mode=ro", uri=True) as db:
            names = dict(db.execute("SELECT id,display_name FROM names"))
            rows = db.execute("SELECT s.started_utc,s.finished_utc,s.season,s.source_total,s.rank_limit,s.consistency,v.rank_count,v.payload,v.hash FROM snapshots s JOIN rank_vectors v ON s.vector_hash=v.hash ORDER BY s.started_utc DESC LIMIT ?", (limit if limit is not None else -1,)).fetchall()
            for started, finished, season, total, rank_limit, consistency, count, payload, digest in rows:
                raw = zlib.decompress(payload)
                if hashlib.sha256(raw).hexdigest()!=digest:
                    raise ValueError("rank vector integrity failure")
                entries.append((started,finished,season,total,min(rank_limit,MAX_RANK),consistency,[names[i] for i in struct.unpack(f"<{count}I",raw)[:MAX_RANK]]))
    entries.sort(key=lambda row:row[0])
    if not entries:
        raise ValueError("No snapshots")
    season = entries[-1][2]
    entries = [r for r in entries if r[2] == season]
    if limit is not None:
        entries = entries[-limit:]
    names = {}
    result = []
    for start, finish, _, total, rank_limit, consistency, rows in entries:
        result.append({"start":start,"end":finish,"total":total,"limit":rank_limit,"consistency":consistency,"ranks":[names.setdefault(n,len(names)) for n in rows]})
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"format":1,"region":"AP","mode":"standard","season":season,"sample":sample,"names":list(names),"snapshots":result},ensure_ascii=False,separators=(",",":"))
    if output.suffix == ".gz":
        with gzip.open(output, "wt", encoding="utf-8", compresslevel=3) as stream:
            stream.write(payload)
    else:
        output.write_text(payload, encoding="utf-8")

if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("database",nargs="+")
    p.add_argument("--output",default="docs/data/latest.json")
    p.add_argument("--limit",type=int,default=24,help="maximum recent snapshots; use larger number for history export")
    p.add_argument("--sample",action="store_true")
    a=p.parse_args()
    export(a.database,a.output,a.limit,a.sample)
