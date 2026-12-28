"""On scheduled runs, fail closed after a failed collection until manual reset."""
import os
from github_store import GitHubStore

STEP = "Collect valid snapshot and retain current/previous seasons"

def decision(runs, jobs_for, current):
    for run in runs:
        if str(run["id"]) == str(current) or run.get("status") != "completed":
            continue
        for job in jobs_for(run["id"]):
            for step in job.get("steps", []):
                if step.get("name") != STEP:
                    continue
                conclusion = step.get("conclusion")
                if conclusion == "success":
                    return True
                if conclusion in ("failure", "cancelled", "timed_out", "action_required"):
                    return False
    return False

def main():
    g = GitHubStore()
    runs = g.request("GET", f"{g.base}/actions/workflows/capture.yml/runs?per_page=20")["workflow_runs"]
    def jobs_for(rid):
        return g.request("GET", f"{g.base}/actions/runs/{rid}/jobs?per_page=50")["jobs"]
    if not decision(runs, jobs_for, os.environ["GITHUB_RUN_ID"]):
        raise RuntimeError("Automatic capture paused: latest completed collection failed or no verified collection. Inspect logs and retry manually.")
    print("Previous collection verified; scheduled capture permitted")

if __name__=="__main__":
    main()
