"""Read-only bootstrap authorization check: source export must be the latest freeze."""
import importlib.util, os, sys
from pathlib import Path
spec=importlib.util.spec_from_file_location("checkpoint",Path(__file__).with_name("verify-production-checkpoint.py"))
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
def validate(run,source_jobs,latest,repo):
    if run["conclusion"]!="success" or run["event"]!="pull_request" or run["head_branch"]!=c.PREVIEW_BRANCH or run["path"].split("@")[0]!=".github/workflows/trade-history-preview.yml" or run["head_repository"]["full_name"]!=repo:raise ValueError("Unapproved handoff source run")
    exports=[j for j in source_jobs if j["name"]=="handoff-export" and j["conclusion"]=="success"]
    if len(exports)!=1 or not latest or latest[2]["completed_at"]>=exports[0]["started_at"]:raise ValueError("No successful freeze export or collection ran after export")
if __name__=="__main__":
    repo=os.environ["GITHUB_REPOSITORY"];base=f"repos/{repo}/actions";rid=sys.argv[1]
    run=c.api(f"{base}/runs/{rid}")
    jobs=lambda id,a:c.api(f"{base}/runs/{id}/attempts/{a}/jobs?per_page=100")["jobs"]
    validate(run,jobs(rid,run["run_attempt"]),c.latest_job(c.runs_for(base,"preview"),jobs,"",1,"preview"),repo)
    print("Handoff source and freeze verified")
