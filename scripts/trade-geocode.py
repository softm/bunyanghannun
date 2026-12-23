"""Bounded isolated geocoding of official reported parcel addresses.
Coordinates are address points, not building entrances, and never inherited from a notice.
"""
import argparse, datetime as dt, json, os, re, importlib.util
from pathlib import Path
from urllib.parse import urlparse
BASE="https://softm.github.io/bunyanghannun/"
SDK="https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=etfcybk8vf&submodules=geocoder"
spec=importlib.util.spec_from_file_location("trade_location",Path(__file__).with_name("trade-location.py"))
loc=importlib.util.module_from_spec(spec);spec.loader.exec_module(loc)
def normalize(a):
    return " ".join(a.split())
def exact(query,returned):
    # Require the official province, district, legal dong and complete lot number.
    # Geocoder may append an apartment/building name, not another numeric lot.
    return re.match(r"^"+re.escape(normalize(query))+r"(?:$|\s+[^\d\s,~-].*)",normalize(returned)) is not None and not re.search(r"\s(?:외|일원|일대|및)(?:\s|$)",normalize(returned))
def result(query,addresses,index=None):
    matches={}
    for a in addresses:
        if index is not None:
            hit=loc.query(index,query);returned=loc.query(index,a.get("jibunAddress",""),True)
            if not hit or hit!=returned:continue
        elif not exact(query,a.get("jibunAddress","")):continue
        try:lat=float(a["y"]);lng=float(a["x"])
        except (KeyError,ValueError,TypeError):continue
        if 33<=lat<39 and 124<lng<132:matches[(lat,lng)]=a
    if len(matches)!=1:return {"status":"ambiguous" if matches else "not-found"}
    (lat,lng),a=next(iter(matches.items()))
    return {"status":"matched","address":query,"matchedAddress":query,"returnedAddress":a["jibunAddress"],"roadAddress":a.get("roadAddress",""),"lat":lat,"lng":lng,"source":"naver-geocoder","precision":"parcel-address-point"}
def reverse_check(query,result,index,reverse):
    expected=loc.query(index,query)
    if not expected or not reverse:return None
    for r in reverse.get("results",[]):
        code=r.get("code",{});land=r.get("land",{})
        if r.get("name")!="addr" or code.get("type") not in ("L","S") or code.get("id")!=expected["code"] or str(land.get("type"))!="1":continue
        n1=str(land.get("number1") or "");n2=str(land.get("number2") or "")
        if loc.lot(n1+("-"+n2 if n2 else ""))!=expected["lot"]:continue
        return {"officialLegalCode":expected["code"],"reverseLegalCode":code["id"],"reverseLot":expected["lot"],"validation":"official-dual-code-forward-reverse"}
    return None

def pending_queries(addresses,cache,today,index=None):
    pending=[];seen=set()
    for raw in addresses:
        if index is not None:
            hit=loc.query(index,raw)
            if not hit:continue
            q=hit["address"]
        else:q=normalize(raw)
        if not q or q in seen:continue
        seen.add(q);r=cache.get(q,{})
        try:age=(dt.date.fromisoformat(today)-dt.date.fromisoformat(r.get("checked",""))).days
        except ValueError:age=999
        if r.get("status")=="matched":continue # exact verified cache never incurs duplicate calls
        if 0<=age<2:continue
        pending.append(q)
    return pending

def main():
    from playwright.sync_api import sync_playwright
    p=argparse.ArgumentParser();p.add_argument("addresses");p.add_argument("registry");p.add_argument("--limit",type=int,default=60);p.add_argument("--index");p.add_argument("--evidence");a=p.parse_args()
    if not 0<=a.limit<=60:raise SystemExit("geocode budget")
    path=Path(a.registry);cache=json.loads(path.read_text()) if path.exists() else {};today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date().isoformat()
    addresses=json.loads(Path(a.addresses).read_text());attempted=0;new_matched=0
    index=json.loads(Path(a.index).read_text()) if a.index else None
    pending=pending_queries(addresses,cache,today,index)
    # Budget counts both forward and reverse calls; one lookup per canonical parcel.
    new=[q for q in pending if q not in cache];retry=[q for q in pending if q in cache]
    reserve=min(len(retry),max(1,a.limit//20)) if new else a.limit
    pending=new[:max(0,a.limit//2-reserve)]+retry[:reserve]+new[max(0,a.limit//2-reserve):]+retry[reserve:]
    calls=0;reverse_calls=0;verified=0;rejected=0;details=[]
    failures=0
    def route(r):
        u=urlparse(r.request.url)
        if r.request.url==BASE:return r.fulfill(content_type="text/html",body='<html><head><script src="'+SDK+'"></script></head><body></body></html>')
        if u.scheme=="https" and any(u.hostname==h or u.hostname.endswith("."+h) for h in ["naver.com","pstatic.net","naver.net","naverncp.com","ncloud.com","ntruss.com"]):return r.continue_()
        return r.abort()
    if pending and a.limit:
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"]);page=b.new_page();page.route("**/*",route)
            page.goto(BASE)
            try:page.wait_for_function("typeof window.naver?.maps?.Service?.geocode === 'function'",timeout=20000)
            except Exception: pending=[]
            for q in pending:
                if failures>=3 or calls+(2 if index is not None else 1)>a.limit:break
                attempted+=1;calls+=1
                data=page.evaluate("""q=>new Promise(resolve=>{let timer=setTimeout(()=>resolve(null),10000);naver.maps.Service.geocode({query:q},(s,r)=>{clearTimeout(timer);resolve(s===naver.maps.Service.Status.OK?r.v2?.addresses||[]:null)})})""",q)
                if data is None:failures+=1;continue
                failures=0;previous=cache.get(q,{});found=result(q,data,index)
                if found["status"]=="matched" and index is not None:
                    calls+=1;reverse_calls+=1
                    reverse=page.evaluate("""p=>new Promise(resolve=>{let timer=setTimeout(()=>resolve(null),10000);naver.maps.Service.reverseGeocode({coords:new naver.maps.LatLng(p.lat,p.lng),orders:'addr'},(s,r)=>{clearTimeout(timer);resolve(s===naver.maps.Service.Status.OK?r.v2:null)})})""",{"lat":found["lat"],"lng":found["lng"]})
                    check=reverse_check(q,found,index,reverse)
                    if not check:
                        rejected+=1
                        details.append({"query":q,"status":"reverse-unverified","forward":found,"reverse":reverse})
                        if reverse is None:failures+=1
                        found={"status":"reverse-unverified"}
                    else:found.update(check);verified+=1
                if found["status"]=="matched" and previous.get("status")!="matched":new_matched+=1
                details.append({"query":q,**found})
                cache[q]={**found,"checked":today};page.wait_for_timeout(500)
            b.close()
    path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(cache,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(path)
    report={"candidateCount":len(addresses),"matched":sum(r.get("status")=="matched" for r in cache.values()),"cached":len(cache),"consecutiveErrors":failures,"attempted":attempted,"newMatched":new_matched,"totalCalls":calls,"reverseCalls":reverse_calls,"crossVerified":verified,"reverseRejected":rejected,"limit":a.limit}
    if a.evidence:Path(a.evidence).write_text(json.dumps({"summary":report,"details":details},ensure_ascii=False)+"\n")
    print("GEOCODE",json.dumps(report))
if __name__=="__main__":main()
