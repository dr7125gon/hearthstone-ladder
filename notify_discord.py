"""Temporary Discord loss notification; never exposes webhook credentials."""
from __future__ import annotations

import json
import os
import random
import sqlite3
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from export_web import export
from github_store import GitHubStore

TZ = ZoneInfo("Asia/Taipei")
END = datetime(2027, 1, 1, tzinfo=TZ)
TARGET = "Nagitololz"

LINES = (
    "噗哈哈哈！{name}，這場敗北的味道是不是很絕望呀？",
    "啊啦～{name}，希望剛剛是不是又碎掉了？絕望得真有戲劇性！",
    "恭喜{name}！今天的絕望收藏又多了一場，真是可喜可賀呀！",
    "{name}，這就是你努力之後獲得的結局嗎？好絕望，好有趣！",
    "噗噗～{name}，勝利又跑掉啦！下一場的希望可別也一起掉了喔。",
)

def enabled(now):
    return now.astimezone(TZ) < END


def message(event, choose=random.choice):
    name = event["name"]
    ranks = f"#{event['from']} → #{event['to']}"
    stamp = datetime.fromisoformat(event["at"]).astimezone(TZ).strftime("%m/%d %H:%M")
    return (choose(LINES).format(name=name) +
            f"\n📉 推估落敗｜{ranks}｜{stamp}（台灣時間）"
            "\n（排行榜推估，非官方對戰紀錄）")


def valid_webhook(url):
    p = urllib.parse.urlsplit(url)
    return (p.scheme == "https" and p.netloc == "discord.com" and
            p.path.startswith("/api/webhooks/") and not p.query and not p.fragment)


def send(url, content):
    # One POST, no retries: a timeout does not tell us if Discord posted it.
    req = urllib.request.Request(url + "?wait=true", method="POST",
        headers={"Content-Type": "application/json", "User-Agent": "LadderNotification/1.0"},
        data=json.dumps({"content": content, "allowed_mentions": {"parse": []}},
                        ensure_ascii=False).encode())
    try:
        with urllib.request.urlopen(req, timeout=8) as response:
            if response.status not in (200, 204):
                print("Discord notification did not confirm delivery.")
                return False
    except (urllib.error.URLError, TimeoutError, OSError):
        # Never log exceptions containing the secret URL.
        print("Discord notification failed or delivery is uncertain; not retrying.")
        return False
    print("Discord test notification delivered.")
    return True


def main():
    now = datetime.now(timezone.utc)
    if not enabled(now):
        print("Discord test expired.")
        return
    url = os.environ.get("DISCORD_WEBHOOK_URL", "")
    if not url or not valid_webhook(url):
        print("Discord webhook secret not configured or invalid; notification skipped.")
        return
    path = Path(os.environ["CAPTURE_PATH"])
    started = os.environ["CAPTURE_STARTED"]
    with sqlite3.connect(f"file:{path.resolve()}?mode=ro", uri=True) as db:
        recent = db.execute("SELECT started_utc,season FROM snapshots ORDER BY started_utc DESC LIMIT 2").fetchall()
    if not recent or recent[0][0] != started:
        print("No new matching capture; notification skipped.")
        return
    with tempfile.TemporaryDirectory() as temp:
        paths = [path]
        # First snapshot of a Taipei day: read the previous day in the same season.
        if len(recent) < 2:
            day = datetime.fromisoformat(started).astimezone(TZ).date() - timedelta(days=1)
            prior = Path(temp) / "previous.sqlite"
            GitHubStore().download_if_exists(f"season/{recent[0][1]}/{day}.sqlite", prior)
            if prior.exists():
                paths.insert(0, prior)
        filename = Path(temp) / "recent.json"
        export(paths, filename, limit=2)
        data = json.loads(filename.read_text(encoding="utf-8"))
        if data["snapshots"][-1]["start"] != started:
            return
        if len(data["snapshots"]) < 2:
            print("Not enough observations.")
            return
        event = json.loads(subprocess.run(
            ["node", str(Path(__file__).with_name("notify_loss.js"))],
            input=filename.read_text(encoding="utf-8"), text=True,
            capture_output=True, check=True, timeout=10).stdout)
        if not event:
            print("No independently inferred target loss.")
            return
        if event["name"] != TARGET or not enabled(datetime.fromisoformat(event["at"])) or not enabled(datetime.now(timezone.utc)):
            return
        send(url, message(event))

if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Deliberately no traceback to keep secrets out of action logs.
        print("Discord test notification skipped due to an internal error.")
