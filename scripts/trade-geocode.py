"""Bounded isolated geocoding of official reported parcel addresses.
Coordinates are address points, not building entrances, and never inherited from a notice.
"""
import argparse, datetime as dt, json, os, re
from pathlib import Path
from urllib.parse import urlparse
BASE="https://softm.github.io/bunyanghannun/"
SDK="https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=etfcybk8vf&submodules=geocoder"
def normalize(a):
    return " ".join(a.split())
def exact(query,returned):
    # Require the official province, district, legal dong and complete lot number.
    # Geocoder may append an apartment/building name, not another numeric lot.
    return re.match(r"^"+re.escape(normalize(query))+r"(?:$|\s+[^\d\s,~-].*)",normalize(returned)) is not None and not re.search(r"\s(?:외|일원|일대|및)(?:\s|$)",normalize(returned))
def result(query,addresses):
    matches={}
    for a in addresses:
        if not exact(query,a.get("jibunAddress","")):continue
        try:lat=float(a["y"]);lng=float(a["x"])
        except (KeyError,ValueError,TypeError):continue
        if 33<=lat<39 and 124<lng<132:matches[(lat,lng)]=a
    if len(matches)!=1:return {"status":"ambiguous" if matches else "not-found"}
    (lat,lng),a=next(iter(matches.items()))
    return {"status":"matched","address":query,"matchedAddress":query,"returnedAddress":a["jibunAddress"],"roadAddress":a.get("roadAddress",""),"lat":lat,"lng":lng,"source":"naver-geocoder","precision":"parcel-address-point"}
def main():
    from playwright.sync_api import sync_playwright
    p=argparse.ArgumentParser();p.add_argument("addresses");p.add_argument("registry");p.add_argument("--limit",type=int,default=60);a=p.parse_args()
    if not 0<=a.limit<=60:raise SystemExit("geocode budget")
    path=Path(a.registry);cache=json.loads(path.read_text()) if path.exists() else {};today=dt.date.today().isoformat()
    addresses=json.loads(Path(a.addresses).read_text());pending=[];attempted=0;new_matched=0
    for q in addresses:
        r=cache.get(q,{})
        try:age=(dt.date.fromisoformat(today)-dt.date.fromisoformat(r.get("checked",""))).days
        except ValueError:age=999
        if age< (90 if r.get("status")=="matched" else 2):continue
        pending.append(q)
    # Preserve collector's transaction-weighted ordering; expired negatives get
    # a bounded retry allowance, while existing verified locations are reused.
    new=[q for q in pending if q not in cache];retry=[q for q in pending if q in cache]
    reserve=min(len(retry),max(1,a.limit//10)) if new else a.limit
    pending=new[:max(0,a.limit-reserve)]+retry[:reserve]+new[max(0,a.limit-reserve):]+retry[reserve:]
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
            for q in pending[:a.limit]:
                if failures>=3:break
                attempted+=1
                data=page.evaluate("""q=>new Promise(resolve=>{let timer=setTimeout(()=>resolve(null),10000);naver.maps.Service.geocode({query:q},(s,r)=>{clearTimeout(timer);resolve(s===naver.maps.Service.Status.OK?r.v2?.addresses||[]:null)})})""",q)
                if data is None:failures+=1;continue
                failures=0;previous=cache.get(q,{});found=result(q,data)
                if found["status"]=="matched" and previous.get("status")!="matched":new_matched+=1
                # Never treat a vanished/ambiguous geocode as a verified point.
                cache[q]={**found,"checked":today};page.wait_for_timeout(500)
            b.close()
    path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps(cache,ensure_ascii=False,separators=(",",":"))+"\n")
    print("GEOCODE",json.dumps({"candidateCount":len(addresses),"matched":sum(r.get("status")=="matched" for r in cache.values()),"cached":len(cache),"consecutiveErrors":failures,"attempted":attempted,"newMatched":new_matched}))
if __name__=="__main__":main()
