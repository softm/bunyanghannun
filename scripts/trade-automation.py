"""Safe continuation of the isolated PR collector. No production writes.
Reserve complete HTTP-call budgets before network I/O; do not refund a crashed run.
"""
import argparse, datetime as dt, json, os, shutil
from pathlib import Path

RUN_CAP=120
DAY_CAP=720
BASELINE=455
BOOTSTRAP_DAY="2026-12-24"
# #7-10 used 423 HTTP attempts; reserve 177 more for other earlier activity.
BOOTSTRAP_RESERVED=600
MAX_BATCHES=3

def day():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date().isoformat()
def read(p):
    return json.loads(Path(p).read_text())
def write(p,obj):
    p=Path(p);p.parent.mkdir(parents=True,exist_ok=True);tmp=p.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(p)
def ready_keys(cache):
    return {(p,m) for p,d in cache.get("districts",{}).items() for m,r in d.get("months",{}).items() if r.get("status")=="ready"}
def reserve(previous,keys,today,run,attempt,max_batches=MAX_BATCHES):
    today=dt.date.fromisoformat(today).isoformat()
    if len(keys)<BASELINE:raise ValueError("monthly cache below baseline")
    if previous is None:
        if today!=BOOTSTRAP_DAY or len(keys)!=BASELINE or attempt!=1:raise ValueError("quota ledger missing; refuse unaccounted calls")
        previous={"day":today,"reserved":BOOTSTRAP_RESERVED,"runs":{},"minimumReady":BASELINE}
    if not isinstance(previous.get("reserved"),int) or not 0<=previous["reserved"]<=DAY_CAP:raise ValueError("quota ledger invalid")
    if {tuple(k) for k in previous.get("readyKeys",[])}-keys:raise ValueError("restored monthly cache lost verified keys")
    if previous.get("minimumReady",0)>len(keys):raise ValueError("restored cache below last reservation floor")
    if previous["day"]>today:raise ValueError("quota ledger in future")
    same_day=previous["day"]==today
    used=previous["reserved"] if same_day else 0
    runs=dict(previous.get("runs",{})) if same_day else {}
    key=f"{run}-{attempt}"
    if key in runs:raise ValueError("reservation already made")
    batches=min(1 if attempt==1 else max_batches,(DAY_CAP-used)//RUN_CAP)
    # At most three verified collection batches each job; first PR attempt is a single test batch.
    runs[key]={"batches":batches,"reserved":batches*RUN_CAP,"minimumReady":len(keys)}
    return {"day":today,"reserved":used+batches*RUN_CAP,"runs":runs,"minimumReady":len(keys),"readyKeys":sorted(keys),"perRunCap":RUN_CAP,"dailyCap":DAY_CAP,"priorReserved":used,"batches":batches,"run":key}
def batch_result(a,previous_keys,keys):
    if previous_keys-keys:raise ValueError("previous monthly key lost")
    if not isinstance(a.get("httpCalls"),int) or not 0<=a["httpCalls"]<=RUN_CAP:raise ValueError("HTTP call cap violated")
    c=a.get("cacheIntegrity",{})
    if c.get("missingReadyKeys")!=0 or c.get("preservedReadyKeys")!=len(previous_keys):raise ValueError("collector cache integrity mismatch")
    after=a["after"];remaining=after["applicable"]-after["collected"]
    if remaining<0 or after["readyRecords"]!=len(keys):raise ValueError("inconsistent monthly count")
    reason=a.get("stopReason")
    ok=a.get("preflight",{}).get("status")=="ready" and reason in ("queue-complete","batch-limit","request-budget-exhausted","time-budget") and not any(x.get("error") in ("http-401","http-403","http-429","api-20","api-21","api-22","api-30","api-31","api-32") for x in a.get("attempted",[]))
    progress=after["collected"]-a["before"]["collected"]
    successful=[x for x in a.get("attempted",[]) if not x.get("error")]
    if a.get("attempted") and not successful:ok=False
    return {"remaining":remaining,"ready":len(keys),"httpCalls":a["httpCalls"],"newMonths":progress,
            "refreshedMonths":sum(x.get("kind")=="refresh" for x in successful),
            "stopReason":reason,"continue":bool(ok and remaining>0 and progress>0),"providerStop":not ok}
def summarize(state,keys,status):
    if {tuple(k) for k in state["readyKeys"]}-keys:raise ValueError("verified monthly key lost")
    if state["minimumReady"]>len(keys):raise ValueError("monthly cache below reservation floor")
    summary=status["summary"];remaining=summary["uniqueApplicableMonths"]-summary["uniqueCollectedMonths"]
    if not 0<=remaining<=summary["uniqueApplicableMonths"]:raise ValueError("invalid status coverage")
    return {"day":state["day"],"reserved":state["reserved"],"batches":state["batches"],
            "remaining":remaining,"ready":len(keys),"collected":summary["uniqueCollectedMonths"],
            "applicable":summary["uniqueApplicableMonths"],"stopReason":"daily-quota-reserved" if not state["batches"] else "collection-finished"}
def output(k,v):
    with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write(f"{k}={str(v).lower() if isinstance(v,bool) else v}\n")
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["reserve","finish","summarize"])
    p.add_argument("--cache",required=True);p.add_argument("--ledger",required=True);p.add_argument("--evidence",required=True)
    p.add_argument("--batch",type=int,default=0);p.add_argument("--run",default=os.getenv("GITHUB_RUN_ID","local"));p.add_argument("--attempt",type=int,default=int(os.getenv("GITHUB_RUN_ATTEMPT","1")))
    p.add_argument("--single-batch",action="store_true")
    a=p.parse_args();cache=Path(a.cache);ledger=Path(a.ledger);evidence=Path(a.evidence)
    keys=ready_keys(read(cache));snapshot=evidence/"ready-keys.json"
    if a.mode=="reserve":
        state=reserve(read(ledger) if ledger.exists() else None,keys,day(),a.run,a.attempt,1 if a.single_batch else MAX_BATCHES)
        write(ledger,state);write(snapshot,sorted(keys));write(evidence/"quota-reservation.json",state)
        output("batches",state["batches"]);output("day",state["day"])
        print("QUOTA_RESERVATION",json.dumps({k:v for k,v in state.items() if k!="readyKeys"},ensure_ascii=False),flush=True)
    elif a.mode=="summarize":
        state=read(ledger);result=summarize(state,keys,read(evidence/"status.json"))
        write(evidence/"collection-result.json",result)
        print("COLLECTION_RESULT",json.dumps(result,ensure_ascii=False),flush=True)
    else:
        state=read(ledger);prior={tuple(k) for k in read(snapshot)}
        if a.batch<1 or a.batch>state["batches"]:raise ValueError("unreserved batch")
        if state["day"]!=day():raise ValueError("day changed; resume with new reservation")
        audit=read(evidence/"audit.json")
        result=batch_result(audit,prior,keys);result["batch"]=a.batch
        # Evidence is immutable per batch; audit.json remains last successful snapshot.
        dst=evidence/f"batch-{a.batch}";dst.mkdir(parents=True,exist_ok=True)
        for name in ("audit.json","audit.json.scope.json","audit.json.addresses.json"):
            shutil.copy2(evidence/name,dst/name)
        write(dst/"result.json",result);write(snapshot,sorted(keys))
        state["minimumReady"]=len(keys);state["readyKeys"]=sorted(keys);write(ledger,state)
        output("continue",result["continue"]);output("remaining",result["remaining"])
        print("BATCH_RESULT",json.dumps(result,ensure_ascii=False),flush=True)
        # The production workflow saves the batch checkpoint on failure too.
        # Do not mark a day lost to an upstream outage as a successful collection.
        if os.getenv("GITHUB_EVENT_NAME")=="schedule" and result["providerStop"]:
            raise SystemExit("Scheduled trade collection stopped: "+result["stopReason"])
if __name__=="__main__":main()
