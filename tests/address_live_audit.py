"""Bounded live address QA against the owner's isolated application origin.
Use each result immediately in the map; export only validation categories, never coordinates.
"""
import json, os, sys, mimetypes, time
from pathlib import Path
from urllib.parse import urlparse, unquote
from collections import Counter
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve(); plan=json.loads(Path(sys.argv[2]).read_text()); out=Path(sys.argv[3])
cap=400
base="https://softm.github.io/bunyanghannun/"
html='''<!doctype html><html lang="ko"><meta charset="utf-8"><div id="map" style="width:800px;height:500px"></div><script src="https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=etfcybk8vf&submodules=geocoder"></script><script type="module">import {lookup} from "./js/atlas.js"; window.auditLookup=lookup; window.auditMap=new naver.maps.Map(document.querySelector("#map"),{center:new naver.maps.LatLng(36.1,127.8),zoom:7});</script></html>'''
def route(r):
 u=urlparse(r.request.url)
 if u.hostname=="softm.github.io" and u.path.startswith("/bunyanghannun/"):
  path=unquote(u.path[len("/bunyanghannun/"):])
  if path=="qa-address.html": return r.fulfill(body=html,content_type="text/html")
  target=(root/path).resolve()
  if root in target.parents and target.is_file(): return r.fulfill(path=str(target),content_type=mimetypes.guess_type(target)[0] or "application/octet-stream")
  return r.fulfill(status=404,body="isolated")
 if u.scheme=="https" and any(u.hostname==h or u.hostname.endswith("."+h) for h in ["naver.com","pstatic.net","naver.net","naverncp.com","ncloud.com","ntruss.com"]): return r.continue_()
 return r.abort()
statuses={}; stopped=""; http_errors=[]
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
  context=browser.new_context(service_workers="block");context.route("**/*",route);page=context.new_page()
  page.on("response",lambda r:http_errors.append(r.status) if "maps.apigw.ntruss.com" in r.url and r.status in [401,403,429] else None)
  page.goto(base+"qa-address.html");page.wait_for_function("typeof window.auditLookup === 'function' && typeof window.naver?.maps?.Service?.geocode === 'function'",timeout=30000)
  for i,q in enumerate(plan["queries"][:cap]):
   if http_errors: stopped="http-"+str(http_errors[-1]); break
   status=page.evaluate('''async q=>{const result=await window.auditLookup(naver.maps,q); if(result.site){window.auditMarker?.setMap(null);window.auditMarker=new naver.maps.Marker({map:window.auditMap,position:new naver.maps.LatLng(result.site.lat,result.site.lng)});window.auditMap.setCenter(window.auditMarker.getPosition());}return result.status;}''',q)
   statuses[q]=status
   if status in ["api-error","timeout"] or http_errors: stopped="http-"+str(http_errors[-1]) if http_errors else status;break
   if (i+1)%50==0: print("ADDRESS_BATCH "+json.dumps({"calls":i+1,"outcomes":dict(Counter(statuses.values()))}),flush=True);time.sleep(2)
   time.sleep(.5)
  browser.close()
except Exception as e:
 stopped="browser-error:"+str(e)[:200]
rows=[]
for row in plan["rows"]:
 state=row["status"]
 if state=="ready":
  found=[statuses.get(q,"not-run") for q in row["queries"]]
  if "matched" in found: state="representative-verified" if row["representative"] else "parcel-verified"
  elif "not-run" in found: state="not-run"
  else: state="unresolved"
 rows.append({"id":row["id"],"source":row["source"],"address":row["address"],"status":state})
result={"total":len(rows),"uniqueQueries":len(plan["queries"]),"calls":len(statuses),"cap":cap,"stopReason":stopped or ("budget" if len(plan["queries"])>cap else "complete"),"queryOutcomes":dict(Counter(statuses.values())),"noticeOutcomes":dict(Counter(r["status"] for r in rows))}
out.write_text(json.dumps({"summary":result,"notices":rows},ensure_ascii=False,indent=2))
print("ADDRESS_LIVE "+json.dumps(result,ensure_ascii=False),flush=True)
if stopped: sys.exit(1)
