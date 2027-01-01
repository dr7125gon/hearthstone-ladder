"""Avoid duplicate captures without permanently pausing scheduled runs."""
import os
from datetime import datetime, timezone
from github_store import GitHubStore, REGION

STEP = "Collect valid snapshot and retain current/previous seasons"

def latest_collection(runs, jobs_for, current, region="AP"):
    for run in runs:
        if str(run["id"]) == str(current) or run.get("status") != "completed":
            continue
        for job in jobs_for(run["id"]):
            if region != "AP" and job.get("name") != f"capture ({region})":
                continue
            for step in job.get("steps", []):
                if step.get("name") != (STEP if region == "AP" else "Collect regional snapshot"):
                    continue
                conclusion = step.get("conclusion")
                if conclusion in ("success", "failure", "cancelled", "timed_out", "action_required"):
                    return step
    return None

def decision(runs, jobs_for, current, now=None, region="AP"):
    step = latest_collection(runs, jobs_for, current, region)
    return not too_recent(step, now or datetime.now(timezone.utc))

def too_recent(step, now, minimum_seconds=240):
    """Avoid overlapping native and external schedules, based on source capture start."""
    if not step or not step.get("started_at"):
        return False
    started = datetime.fromisoformat(step["started_at"].replace("Z", "+00:00"))
    return (now - started).total_seconds() < minimum_seconds

def main():
    g = GitHubStore()
    workflow = "capture.yml" if REGION == "AP" else "capture-regions.yml"
    runs = g.request("GET", f"{g.base}/actions/workflows/{workflow}/runs?per_page=20")["workflow_runs"]
    def jobs_for(rid):
        return g.request("GET", f"{g.base}/actions/runs/{rid}/jobs?per_page=50")["jobs"]
    collect = decision(runs, jobs_for, os.environ["GITHUB_RUN_ID"], region=REGION)
    print("Automatic capture permitted (previous failure does not pause scheduling)" if collect else "Recent capture, skip duplicate")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"collect={str(collect).lower()}\n")

if __name__=="__main__":
    main()
