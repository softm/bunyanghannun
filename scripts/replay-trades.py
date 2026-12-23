"""Replay immutable successful official response artifact, *only* complete groups.
For CI validation only; never use this as a live source or publish this file.
"""
import json,sys,re,statistics
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location("collector",Path(__file__).with_name("collect-trades.py"));c=module_from_spec(spec);spec.loader.exec_module(c)
notices=json.loads(Path(sys.argv[1]).read_text())["notices"]
prior=json.loads(Path(sys.argv[2]).read_text());audit=json.loads(Path(sys.argv[3]).read_text())
out={**prior,"status":"partial","notices":{},"groups":{}}
for district,r in out["districts"].items():
    months=audit["districts"][district]["months"]
    r.update(cancelledCount=sum(m["counts"].get("cancelled",0) for m in months.values()),unknownCancellationCount=sum(m["counts"].get("cancellation-unknown",0) for m in months.values()))
def norm(v):return re.sub(r"[^가-힣a-zA-Z0-9]","",v).lower()
for n in notices:
    if n.get("stale") or n.get("supersededBy") or n.get("subtype")=="오피스텔" or any(x in n.get("title","") for x in ("오피스텔","토지임대부")):continue
    loc=c.locality(n.get("address",""))
    if not loc:continue
    district,dong=loc;lid=district+" "+dong
    if prior["notices"].get(n["id"])!=lid or district not in out["districts"]:continue
    own=re.match(r"^"+re.escape(lid)+r"\s+(\d+(?:-\d+)?)(?:번지|\s|$)",n["address"])
    lot=own[1] if own else "";name=norm(re.sub(r"\([^)]*\)","",n["title"]))
    groups={}
    for g in {int(m.get("exclusiveArea") or 0) for m in n.get("models",[]) if isinstance(m.get("exclusiveArea"),(int,float))}:
        raw=prior["groups"].get(lid+"|"+str(g))
        if not raw or raw["count"]!=len(raw["recent"]) or raw["count"]>10:continue # no partial-data median
        if statistics.median(t["price"] for t in raw["recent"])!=raw["medianPrice"]:raise ValueError("replay median mismatch")
        rows=[t for t in raw["recent"] if not (lot and t["parcel"]==lot) and norm(t["apartment"])!=name]
        if not rows:continue
        k=n["id"]+"|"+str(g);groups[str(g)]=k
        out["groups"][k]=dict(count=len(rows),medianPrice=statistics.median(t["price"] for t in rows),minPrice=min(t["price"] for t in rows),maxPrice=max(t["price"] for t in rows),recent=rows)
    if groups:out["notices"][n["id"]]=dict(locality=lid,district=district,groups=groups)
assert any(r["count"]>=3 for r in out["groups"].values()),"No complete official replay group"
Path(sys.argv[4]).write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n")
print("OFFICIAL_IMMUTABLE_REPLAY",len(out["notices"]),len(out["groups"]),sum(r["count"]>=3 for r in out["groups"].values()))
