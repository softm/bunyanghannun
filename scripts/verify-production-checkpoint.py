"""Fail closed when an Actions cache prefix silently falls back to a prior run.
Only GitHub workflow metadata is read; no RTMS requests or mutations.
"""
import json, os, subprocess, sys

def api(path):
    return json.loads(subprocess.check_output(["gh","api",path],text=True))
def expected_checkpoint(runs, jobs, run_id, attempt):
    for run in runs:
        rid=str(run["id"]);att=run["run_attempt"]
        if rid==run_id:
            if attempt<=1:continue
            att=attempt-1
        elif run["status"]!="completed":continue
        # If a prior run attempted bootstrap or collection, it must have left a
        # checkpoint; otherwise an operator must investigate instead of calling API.
        candidates=jobs(rid,att)
        if any(j["name"] in ("bootstrap","collect") and j.get("conclusion")!="skipped" for j in candidates):
            job=next(j for j in candidates if j["name"] in ("bootstrap","collect") and j.get("conclusion")!="skipped")
            steps=job.get("steps",[])
            # The named successful save step, not just the run ID, identifies the latest immutable state.
            kinds=[("Save exact final state","final"),("Save exact batch state","batch"),("Save exact reservation","reservation"),("Save exact bootstrap state","bootstrap")]
            stage=next((kind for name,kind in kinds if any(x.get("name")==name and x.get("conclusion")=="success" for x in steps)),None)
            if not stage:raise ValueError("Previous production execution has no verified saved state")
            return rid,att,stage
    raise ValueError("no prior production checkpoint run")
def main():
    repo=os.environ["GITHUB_REPOSITORY"];rid=os.environ["GITHUB_RUN_ID"];attempt=int(os.environ["GITHUB_RUN_ATTEMPT"])
    base=f"repos/{repo}/actions"
    runs=api(f"{base}/workflows/trade-production.yml/runs?branch=main&per_page=100")["workflow_runs"]
    prior=expected_checkpoint(runs,lambda id,a:api(f"{base}/runs/{id}/attempts/{a}/jobs?per_page=100")["jobs"],rid,attempt)
    key=sys.argv[1]
    if key!=f"trade-production-state-v1-{prior[2]}-{prior[0]}-{prior[1]}":
        raise SystemExit("Missing latest production checkpoint: refusing unaccounted API calls")
    print("Verified prior production checkpoint run",*prior)
if __name__=="__main__":main()
