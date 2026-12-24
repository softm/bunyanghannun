"""Read-only resolution of the latest successful Pages deployment and rollback artifact."""
import importlib.util, os, sys
from pathlib import Path
spec=importlib.util.spec_from_file_location("checkpoint",Path(__file__).with_name("verify-production-checkpoint.py"))
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
def deployed(runs,jobs,current):
    candidates=[]
    for r in runs:
        if str(r["id"])==current or r["event"]=="pull_request" or r.get("status")!="completed":continue
        for j in jobs(str(r["id"]),r["run_attempt"]):
            if j["name"]=="deploy" and j["conclusion"]=="success":
                candidates.append((j["completed_at"],str(r["id"])))
    if not candidates:raise ValueError("No prior successful Pages deployment found")
    return max(candidates)[1]
if __name__=="__main__":
    repo=os.environ["GITHUB_REPOSITORY"];base=f"repos/{repo}/actions"
    runs=c.api(f"{base}/workflows/pages.yml/runs?branch=main&status=completed&per_page=100")["workflow_runs"]
    rid=deployed(runs,lambda id,a:c.api(f"{base}/runs/{id}/attempts/{a}/jobs?per_page=100")["jobs"],os.environ["GITHUB_RUN_ID"])
    artifacts=c.api(f"{base}/runs/{rid}/artifacts?per_page=100")["artifacts"]
    names={x["name"] for x in artifacts if not x["expired"]}
    if "bunyang-rollback-build" in names:source,kind=rid,"archive"
    elif "github-pages" in names:source,kind=rid,"pages"
    elif "--preview" in sys.argv:
        candidates=c.api(f"{base}/workflows/trade-history-preview.yml/runs?status=success&per_page=100")["workflow_runs"]
        source=None
        for r in candidates:
            available=c.api(f"{base}/runs/{r['id']}/artifacts?name=bunyang-production-baseline-rollback")["artifacts"]
            if any(x["name"]=="bunyang-production-baseline-rollback" and not x["expired"] for x in available):
                source=str(r["id"]);break
        if source is None:raise ValueError("No preserved previous production build; release requires approved baseline")
        kind="backup-preview"
    else:
        source=os.environ.get("APPROVED_BACKUP_RUN","")
        if not source.isdigit() or not os.environ.get("APPROVED_BACKUP_SHA"):raise ValueError("Previous deployment artifact expired; approved exact rollback backup required")
        kind="backup"
    with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write(f"run={rid}\nsource={source}\nkind={kind}\n")
    print("Latest deployed Pages run",rid,"rollback source",source,kind)
