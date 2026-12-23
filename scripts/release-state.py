"""Authenticated transfer and offline release compilation. Never calls an API."""
import argparse, base64, datetime as dt, gzip, hashlib, importlib.util, json, os, re, shutil, tempfile
from collections import defaultdict
from pathlib import Path

def module(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+".py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
history=module("trade-history")
automation=module("trade-automation")
FILES=("trade-history/months.json","trade-history/locations.json","trade-history/district-codes.json","trade-quota/ledger.json")
OUTPUTS=("notices.json","trades.json","trade-radius.json","trade-status.json")
MAGIC=b"BUNYANG-STATE-v1\0"
MINIMUM=533

def sha(b):return hashlib.sha256(b).hexdigest()
def read_state(root):
    root=Path(root)
    raw={n:(root/n).read_bytes() for n in FILES}
    objects={n:json.loads(b) for n,b in raw.items()}
    cache,registry,codes,ledger=(objects[n] for n in FILES)
    keys=automation.ready_keys(cache)
    if len(keys)<MINIMUM:raise ValueError("monthly state below handoff floor")
    if codes.get("sourceUrl")!="https://www.code.go.kr/stdcode/regCodeL.do" or not registry or not codes.get("codes"):raise ValueError("official code/coordinate state missing")
    if not isinstance(ledger.get("reserved"),int) or not 0<=ledger["reserved"]<=automation.DAY_CAP:raise ValueError("invalid quota reservation")
    if ledger.get("dailyCap")!=automation.DAY_CAP or ledger.get("perRunCap")!=automation.RUN_CAP:raise ValueError("quota caps differ")
    if not ledger.get("readyKeys") or {tuple(k) for k in ledger["readyKeys"]}-keys or not MINIMUM<=ledger.get("minimumReady",0)<=len(keys):
        raise ValueError("ledger/cache floor mismatch")
    if dt.date.fromisoformat(ledger["day"])>dt.date.fromisoformat(automation.day()):raise ValueError("future ledger")
    if not isinstance(ledger.get("runs"),dict):raise ValueError("missing reservation history")
    return raw,objects,{"ready":len(keys),"reserved":ledger["reserved"],"day":ledger["day"],"hashes":{n:sha(b) for n,b in raw.items()}}

def key_from_env():
    k=base64.b64decode(os.environ["BUNYANG_HANDOFF_KEY"],validate=True)
    if len(k)!=32:raise ValueError("handoff key must be 32 bytes")
    return k

def export(root,bundle,key):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    raw,_,summary=read_state(root)
    payload=json.dumps({"schema":1,"files":{n:base64.b64encode(b).decode("ascii") for n,b in raw.items()},"summary":summary},separators=(",",":")).encode()
    nonce=os.urandom(12);blob=MAGIC+nonce+AESGCM(key).encrypt(nonce,gzip.compress(payload),MAGIC)
    Path(bundle).write_bytes(blob)
    return {**summary,"bundleSha256":sha(blob)}

def restore(bundle,dest,key,expected):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    dest=Path(dest);blob=Path(bundle).read_bytes()
    if not re.fullmatch(r"[0-9a-f]{64}",expected) or sha(blob)!=expected or not blob.startswith(MAGIC):raise ValueError("handoff hash/version mismatch")
    if dest.exists():raise ValueError("refusing to overwrite state")
    payload=json.loads(gzip.decompress(AESGCM(key).decrypt(blob[len(MAGIC):len(MAGIC)+12],blob[len(MAGIC)+12:],MAGIC)))
    if payload.get("schema")!=1 or set(payload["files"])!=set(FILES):raise ValueError("invalid handoff file set")
    dest.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        stage=Path(tmp)/"state"
        for n,b64 in payload["files"].items():
            p=stage/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(base64.b64decode(b64,validate=True))
        _,_,summary=read_state(stage)
        if summary!=payload["summary"]:raise ValueError("handoff integrity mismatch")
        if dest.exists():raise ValueError("destination appeared")
        stage.rename(dest)
    return summary

def legacy(data,cache,today):
    api=history.api;months=api.months_before(today)
    out={"schemaVersion":1,"sourceUrl":api.SOURCE,"codeSourceUrl":api.CODES,"generatedAt":today.isoformat(),"months":months,"scope":"same-legal-dong","status":"unavailable","districts":{},"notices":{},"groups":{}}
    targets=history.targets(data);norm=lambda x:re.sub(r"[^가-힣a-zA-Z0-9]","",x).lower()
    for label,notices in targets.items():
        p=cache.get("aliases",{}).get(label,label);d=cache.get("districts",{}).get(p,{})
        records=d.get("months",{})
        if p in cache.get("codeConflicts",{}) or not all(history.applicable(cache,p,m) and history.fresh(records.get(m),today,m) for m in months):continue
        codes={records[m].get("sourceUrl") for m in months}
        code=d.get("code")
        if not code or not codes<={api.SOURCE,api.BASIC}:continue
        out["districts"][label]={"code":code,"sourceUrl":api.BASIC if api.BASIC in codes else api.SOURCE,"status":"ready","cancelledCount":sum(records[m].get("counts",{}).get("cancelled",0) for m in months),"unknownCancellationCount":sum(records[m].get("counts",{}).get("cancellation-unknown",0) for m in months)}
        groups=defaultdict(list)
        for m in months:
            for r in history.visible_rows(cache,p,m,records[m]):groups[r["dong"],int(r["area"])].append(r)
        for n,dong in notices:
            locality=label+" "+dong
            own=re.match(r"^"+re.escape(locality)+r"\s+(\d+(?:-\d+)?)(?:번지|\s|$)",n.get("address",""))
            name=norm(re.sub(r"\([^)]*\)","",n["title"]))
            entry={"locality":locality,"district":label,"groups":{}}
            for g in {int(m["exclusiveArea"]) for m in n.get("models",[]) if isinstance(m.get("exclusiveArea"),(int,float)) and m["exclusiveArea"]>0}:
                rows=[r for r in groups[dong,g] if not (own and r["parcel"]==own[1]) and norm(r["apartment"])!=name]
                if not rows:continue
                k=n["id"]+"|"+str(g);prices=[r["price"] for r in rows]
                rows.sort(key=lambda r:(r["contractDate"],r["apartment"],r["area"],r["floor"],r["price"]),reverse=True)
                out["groups"][k]={"count":len(rows),"medianPrice":history.statistics.median(prices),"minPrice":min(prices),"maxPrice":max(prices),"recent":rows[:10]}
                entry["groups"][str(g)]=k
            if entry["groups"]:out["notices"][n["id"]]=entry
    out["status"]="ready" if targets and len(out["districts"])==len(targets) else "partial" if out["districts"] else "unavailable"
    return out

def compile_release(root,data_dir):
    data_dir=Path(data_dir);notice_bytes=(data_dir/"notices.json").read_bytes()
    data=json.loads(notice_bytes);_,objects,summary=read_state(root)
    cache,registry,codes,_=(objects[n] for n in FILES)
    today=dt.date.fromisoformat(automation.day())
    outputs={"trades.json":legacy(data,cache,today),"trade-radius.json":history.build(data,cache,registry,today),"trade-status.json":history.status_report(data,cache,registry,today,codes)}
    for name,obj in outputs.items():history.write(data_dir/name,obj)
    if (data_dir/"notices.json").read_bytes()!=notice_bytes or read_state(root)[2]!=summary:raise ValueError("input changed during build")
    manifest={"schemaVersion":1,"generatedAt":today.isoformat(),"readyKeys":summary["ready"],"stateHashes":summary["hashes"],"files":{n:sha((data_dir/n).read_bytes()) for n in OUTPUTS}}
    history.write(data_dir/"release-provenance.json",manifest)
    return manifest

def rehearsal(root,data_dir,evidence):
    evidence=Path(evidence);evidence.mkdir(parents=True,exist_ok=True);source=read_state(root)[2]
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp);key=os.urandom(32);bundle=tmp/"transfer.enc";target=tmp/"candidate"
        exported=export(root,bundle,key);digest=exported["bundleSha256"]
        assert restore(bundle,target,key,digest)==source
        for dest,k,expected in [(target,key,digest),(tmp/"wrong-key",os.urandom(32),digest),(tmp/"wrong-digest",key,"0"*64)]:
            try:restore(bundle,dest,k,expected)
            except Exception:pass
            else:raise AssertionError("unsafe handoff accepted")
        assert not (tmp/"wrong-key").exists() and not (tmp/"wrong-digest").exists()
        _,target_objects,_=read_state(target)
        ledger=target_objects[FILES[-1]];keys=automation.ready_keys(target_objects[FILES[0]])
        reservation=automation.reserve(ledger,keys,ledger["day"],"isolated-production-rehearsal",1,1)
        assert reservation["priorReserved"]==source["reserved"] and reservation["reserved"]<=automation.DAY_CAP
        if source["reserved"]==automation.DAY_CAP:assert reservation["batches"]==0
        manifest=compile_release(target,data_dir)
        shutil.rmtree(target)
        assert read_state(root)[2]==source
        report={"preservedMonthlyKeys":source["ready"],"quotaDay":source["day"],"reserved":source["reserved"],"byteExact":True,"wrongKeyRejected":True,"wrongDigestRejected":True,"overwriteRejected":True,"rollbackSourceUnchanged":True,"isolatedProductionReservation":{"prior":reservation["priorReserved"],"after":reservation["reserved"],"batches":reservation["batches"],"networkCalls":0},"manifest":manifest}
        history.write(evidence/"release-rehearsal.json",report);print("RELEASE_REHEARSAL",json.dumps(report))
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["export","import","compile","rehearse","check"]);p.add_argument("state");p.add_argument("path",nargs="?");p.add_argument("--sha");p.add_argument("--evidence");a=p.parse_args()
    if a.mode=="export":print(json.dumps(export(a.state,a.path,key_from_env())))
    elif a.mode=="import":print(json.dumps(restore(a.path,a.state,key_from_env(),a.sha)))
    elif a.mode=="compile":print(json.dumps(compile_release(a.state,a.path)))
    elif a.mode=="check":print(json.dumps(read_state(a.state)[2]))
    else:rehearsal(a.state,a.path,a.evidence)
if __name__=="__main__":main()
