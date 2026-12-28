"""On scheduled runs, fail closed after a failed collection until manual reset."""
import os
from datetime import datetime, timezone
from github_store import GitHubStore

STEP = "Collect valid snapshot and retain current/previous seasons"

def latest_collection(runs, jobs_for, current):
    for run in runs:
        if str(run["id"]) == str(current) or run.get("status") != "completed":
            continue
        for job in jobs_for(run["id"]):
            for step in job.get("steps", []):
                if step.get("name") != STEP:
                    continue
                conclusion = step.get("conclusion")
                if conclusion in ("success", "failure", "cancelled", "timed_out", "action_required"):
                    return step
    return None

def decision(runs, jobs_for, current):
    step = latest_collection(runs, jobs_for, current)
    return bool(step and step.get("conclusion") == "success")

def too_recent(step, now, minimum_seconds=240):
    """Avoid overlapping native and external schedules, based on source capture start."""
    if not step or not step.get("started_at"):
        return False
    started = datetime.fromisoformat(step["started_at"].replace("Z", "+00:00"))
    return (now - started).total_seconds() < minimum_seconds

def main():
    g = GitHubStore()
    runs = g.request("GET", f"{g.base}/actions/workflows/capture.yml/runs?per_page=20")["workflow_runs"]
    def jobs_for(rid):
        return g.request("GET", f"{g.base}/actions/runs/{rid}/jobs?per_page=50")["jobs"]
    step = latest_collection(runs, jobs_for, os.environ["GITHUB_RUN_ID"])
    if not step or step.get("conclusion") != "success":
        raise RuntimeError("Automatic capture paused: latest completed collection failed or no safe collection. Inspect logs and retry manually.")
    collect = not too_recent(step, datetime.now(timezone.utc))
    print("Previous collection completed safely; " + ("automatic capture permitted" if collect else "recent capture, skip duplicate"))
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"collect={str(collect).lower()}\n")

if __name__=="__main__":
    main()
