"""Resolve exact latest immutable checkpoint from GitHub Actions execution history.
No cache prefix fallback, no RTMS calls. Historical reruns are ordered by job time,
not workflow creation order. Missing/ambiguous proof blocks collection and build.
"""
import argparse, json, os, subprocess
from pathlib import Path
from urllib.parse import urlencode

ANCHOR="51414382948"
ANCHOR_HASHES={
 "trade-history/months.json":"c8219072a50c8af1dc228cb7a0926287d556a717cb7a07a2f5e336610131abab",
 "trade-history/locations.json":"9704d4d9812ee13019484554e08f45984509afd29ac9854de1e20841b18686f8",
 "trade-history/district-codes.json":"5f48a48170fdae7c9cbdd422b3d49077d5e47a38ee25374db66a174388de4cb3",
 "trade-quota/ledger.json":"ee2c14361563f634c3d63b7b338a0fecdbb01a272fd4732b25175d2fda40015c"}
PREVIEW_BRANCH="feature/bunyang-data-quality-and-explorer"
SCOPES={
 "preview":("trade-history-preview.yml",PREVIEW_BRANCH,{"radius-preview"},"trade-preview-state-v2"),
 "production":("trade-production.yml","main",{"bootstrap","collect"},"trade-production-state-v1")}
STAGES=[("Save exact final state","final"),("Save exact batch 3 state","batch3"),("Save exact batch 2 state","batch2"),("Save exact batch 1 state","batch1"),("Save exact batch state","batch"),("Save exact reservation","reservation"),("Save exact bootstrap state","bootstrap")]

def api(path):
    return json.loads(subprocess.check_output(["gh","api",path],text=True))
def runs_for(base,scope):
    workflow,branch,_,_=SCOPES[scope]
    q=urlencode({"branch":branch,"per_page":100})
    pages=json.loads(subprocess.check_output(["gh","api","--paginate","--slurp",f"{base}/workflows/{workflow}/runs?{q}"],text=True))
    runs=[r for page in pages for r in page["workflow_runs"]]
    if not pages or len({str(r["id"]) for r in runs})!=len(runs) or len(runs)<pages[0]["total_count"]:
        raise ValueError("Incomplete or ambiguous Actions run history")
    return runs

def latest_job(runs,jobs,run_id,attempt,scope):
    names=SCOPES[scope][2];candidates=[]
    for run in runs:
        rid=str(run["id"]);att=run["run_attempt"]
        if rid==run_id:
            if attempt<=1:continue
            att=attempt-1
        elif run["status"] in ("queued","requested","waiting","pending"):continue
        # Inspect current/latest attempts. Older attempts of a rerun cannot be newer
        # than its latest attempt; if skipped, examine the previous attempt too.
        for a in range(att,0,-1):
            work=[j for j in jobs(rid,a) if j["name"] in names and j.get("conclusion")!="skipped" and j.get("started_at")]
            if not work:continue
            for job in work:
                if job.get("status")!="completed":raise ValueError("Another state writer is not completed")
                if not job.get("completed_at"):raise ValueError("Missing checkpoint execution timestamp")
                candidates.append((job["completed_at"],int(job["id"]),rid,a,job))
            break
    if not candidates:return None
    _,_,rid,att,job=max(candidates,key=lambda x:(x[0],x[1]))
    return rid,att,job

def select(runs,jobs,run_id,attempt,scope):
    prior=latest_job(runs,jobs,run_id,attempt,scope)
    if prior is None:raise ValueError("No prior checkpoint execution")
    rid,att,job=prior
    # The sole legacy migration anchor was verified in Actions #23 (both exact
    # cache saves and four state hashes). Never discover older split keys by prefix.
    if scope=="preview" and rid==ANCHOR and att==1 and job.get("conclusion")=="success":
        return {"kind":"legacy","history":f"trade-history-v1-{rid}-{att}-final","quota":f"trade-quota-v1-{rid}-{att}","run":rid,"attempt":att}
    stage=next((stage for name,stage in STAGES if any(x.get("name")==name and x.get("conclusion")=="success" for x in job.get("steps",[]))),None)
    if not stage:raise ValueError("Latest writer has no verified saved checkpoint; operator recovery required")
    return {"kind":"combined","key":f"{SCOPES[scope][3]}-{stage}-{rid}-{att}","run":rid,"attempt":att}

def validate_keys(expected,combined="",history="",quota=""):
    if expected["kind"]=="legacy":
        if combined or history!=expected["history"] or quota!=expected["quota"]:raise ValueError("Legacy checkpoint pair differs from approved anchor")
    elif combined!=expected["key"] or history or quota:raise ValueError("Latest immutable checkpoint missing or different")

def validate_anchor(root):
    import hashlib
    for name,digest in ANCHOR_HASHES.items():
        if hashlib.sha256((Path(root)/name).read_bytes()).hexdigest()!=digest:raise ValueError("Legacy anchor state digest mismatch: "+name)

def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["resolve","verify","bootstrap-empty","notice-source"]);p.add_argument("scope",choices=SCOPES)
    p.add_argument("--expected");p.add_argument("--combined",default="");p.add_argument("--history",default="");p.add_argument("--quota",default="");p.add_argument("--root",default=".cache")
    a=p.parse_args()
    if a.mode=="verify":
        expected=json.loads(Path(a.expected).read_text());validate_keys(expected,a.combined,a.history,a.quota)
        if expected["kind"]=="legacy":validate_anchor(a.root)
        print("Verified exact state",expected);return
    repo=os.environ["GITHUB_REPOSITORY"];rid=os.environ["GITHUB_RUN_ID"];attempt=int(os.environ["GITHUB_RUN_ATTEMPT"]);base=f"repos/{repo}/actions"
    jobs=lambda id,n:api(f"{base}/runs/{id}/attempts/{n}/jobs?per_page=100")["jobs"]
    if a.mode=="notice-source":
        q=urlencode({"branch":PREVIEW_BRANCH,"status":"success","per_page":100})
        runs=api(f"{base}/workflows/pages.yml/runs?{q}")["workflow_runs"]
        # Latest completed isolated artifact; no dependency on an expiring fixed
        # run after the one-time #136 release rehearsal.
        for run in runs:
            if run.get("event")!="pull_request":continue
            artifacts=api(f"{base}/runs/{run['id']}/artifacts?name=bunyang-isolated-audit-preview")["artifacts"]
            if any(x["name"]=="bunyang-isolated-audit-preview" and not x["expired"] for x in artifacts):
                with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write(f"run={run['id']}\n")
                return
        raise ValueError("No current successful isolated official notice artifact")
    runs=runs_for(base,a.scope)
    if a.mode=="bootstrap-empty":
        if latest_job(runs,jobs,rid,attempt,a.scope):raise ValueError("Production checkpoint history exists; bootstrap/reimport forbidden even after cache eviction")
        print("No previous production writer");return
    expected=select(runs,jobs,rid,attempt,a.scope)
    Path(a.expected).write_text(json.dumps(expected))
    with open(os.environ["GITHUB_OUTPUT"],"a") as f:
        for k in ("kind","key","history","quota","run"):f.write(f"{k}={expected.get(k,'')}\n")
    print("Required exact checkpoint",expected)
if __name__=="__main__":main()
