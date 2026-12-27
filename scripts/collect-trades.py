"""Read-only MOLIT apartment sales collector. Secrets stay on the collection runner.
Monthly district requests are bounded; complete pagination only, no partial medians.
"""
import argparse, datetime as dt, json, os, re, statistics, time, socket, ssl, urllib.request, urllib.parse, urllib.error, xml.etree.ElementTree as ET
from collections import defaultdict, Counter
from http.client import IncompleteRead
from pathlib import Path
SOURCE="https://www.data.go.kr/data/15126468/openapi.do"
BASIC="https://www.data.go.kr/data/15126469/openapi.do"
CODES="https://www.data.go.kr/data/15077871/openapi.do"
BASE="https://apis.data.go.kr"
# Explicit pilot districts, administrative standard codes. Exact address prefixes only.
# Seoul, Incheon, Gyeonggi target districts; other regions must be resolved by official code API.
PILOT={"서울특별시 동대문구":"11230","서울특별시 성동구":"11200","서울특별시 강동구":"11740","서울특별시 서초구":"11650","서울특별시 양천구":"11470","서울특별시 강서구":"11500","인천광역시 서구":"28260","인천광역시 연수구":"28185","경기도 광명시":"41210","경기도 부천시 오정구":"41196","경기도 수원시 장안구":"41111"}
def locality(address):
    # Exact legal dong/eup/myeon and administrative prefix; no development-block guessing.
    m=re.match(r"^((?:서울특별시|인천광역시|경기도|부산광역시|대구광역시|대전광역시|울산광역시|광주광역시|광주특별시|세종특별자치시|강원특별자치도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|경상북도|경상남도|제주특별자치도)(?:\s+[^\s()]+[시군구]){0,2})\s+([^\s()]+(?:동\d*가?|읍|면|가))(?=\s|$)",address or "")
    return (m[1],m[2]) if m else None
REQUEST_DIAGNOSTICS=Counter()
def network_reason(error):
    cause=error.reason if isinstance(error,urllib.error.URLError) else error
    if isinstance(cause,(TimeoutError,socket.timeout)):return "timeout"
    if isinstance(cause,socket.gaierror):return "dns"
    if isinstance(cause,ssl.SSLError):return "tls"
    if isinstance(cause,ET.ParseError):return "invalid-xml"
    if isinstance(cause,IncompleteRead):return "incomplete-response"
    if isinstance(cause,ConnectionError):return "connection"
    return "transport-other"
def request(path,params,key):
    url=BASE+path+"?"+urllib.parse.urlencode({**params,"serviceKey":key})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(url,timeout=20) as r:
                raw=r.read(12*1024*1024+1)
                if len(raw)>12*1024*1024: raise ValueError("response-too-large")
            return ET.fromstring(raw)
        except urllib.error.HTTPError as e:
            REQUEST_DIAGNOSTICS["http-"+str(e.code)]+=1
            if e.code in (500,502,503,504,408) and attempt==0: time.sleep(1);continue
            raise ValueError("http-"+str(e.code)) from None
        except (OSError,ET.ParseError,IncompleteRead) as e:
            REQUEST_DIAGNOSTICS[network_reason(e)]+=1
            if attempt==0: time.sleep(1);continue
            raise ValueError("network-or-format") from None
def text(node,tag): return (node.findtext(tag) or "").strip()
def resolve_code(prefix,key):
    # Resolve exact active district (not a fuzzy match or upper-level city).
    root=request("/1741000/StanReginCd/getStanReginCdList",{"type":"xml","locatadd_nm":prefix,"numOfRows":1000,"pageNo":1},key)
    matches={text(r,"region_cd")[:5] for r in root.findall(".//row") if text(r,"locatadd_nm")==prefix and re.fullmatch(r"\d{5}00000",text(r,"region_cd"))}
    if len(matches)==1:return matches.pop()
    raise ValueError("district-code-unverified")
def months_before(today,n=3):
    return [f"{(today.year*12+today.month-2-i)//12:04d}{(today.year*12+today.month-2-i)%12+1:02d}" for i in range(n)]
def fetch_month(code,month,key,detail=True):
    service="RTMSDataSvcAptTradeDev" if detail else "RTMSDataSvcAptTrade"
    rows=[];total=None;size=500
    for page in range(1,21):
        root=request(f"/1613000/{service}/get{service}",{"LAWD_CD":code,"DEAL_YMD":month,"numOfRows":size,"pageNo":page},key)
        result=text(root,"header/resultCode") or text(root,".//returnReasonCode")
        if result not in ("00","000","0","0000"):raise ValueError("api-"+(result if re.fullmatch(r"\d{1,4}",result) else "unexpected"))
        count=text(root,"body/totalCount")
        if not count.isdigit() or int(count)>10000 or total is not None and int(count)!=total:raise ValueError("invalid-total")
        total=int(count);items=root.findall("body/items/item")
        if len(items)!=min(size,total-len(rows)):raise ValueError("incomplete-page")
        if text(root,"body/pageNo") not in ("",str(page)):raise ValueError("wrong-page")
        rows.extend(items)
        if len(rows)==total:return rows
        time.sleep(.25)
    raise ValueError("page-limit")
def parse_trade(item,code,month,today):
    status=text(item,"cdealType");cancel=text(item,"cdealDay")
    # Empty known fields mean no cancellation reported. Absent fields -> unknown, fail closed.
    if cancel or status not in ("","0","N"):return None,"cancelled"
    if item.find("cdealType") is None and item.find("cdealDay") is None:return None,"cancellation-unknown"
    try:
        if text(item,"sggCd")!=code:return None,"district-mismatch"
        d=dt.date(int(text(item,"dealYear")),int(text(item,"dealMonth")),int(text(item,"dealDay")))
        area=float(text(item,"excluUseAr"));price=int(text(item,"dealAmount").replace(",",""));floor=int(text(item,"floor"));year=int(text(item,"buildYear"))
        if d.strftime("%Y%m")!=month or d>today or not (0<area<=400 and 0<price<10000000 and -10<=floor<=150 and 1900<=year<d.year):return None,"invalid-or-not-prior-build-year"
        name=text(item,"aptNm");dong=text(item,"umdNm");lot=text(item,"jibun")
        if not name or not dong or len(name)>100 or len(dong)>40:return None,"missing-identity"
        return {"apartment":name,"dong":dong,"parcel":lot if re.fullmatch(r"\d+(?:-\d+)?",lot) else "", "area":area,"price":price,"floor":floor,"contractDate":d.isoformat(),"buildYear":year,"tradeType":text(item,"dealingGbn") if text(item,"dealingGbn") in ("중개거래","직거래") else "미확인"},"valid"
    except (ValueError,TypeError,OverflowError):return None,"invalid-field"
def collect(data,key,codekey,today,limit=12):
    by_prefix=defaultdict(set); mapping={}
    for n in data["notices"]:
        if n.get("stale") or n.get("supersededBy") or n.get("subtype")=="오피스텔" or any(x in n.get("title","") for x in ("오피스텔","토지임대부")):continue
        loc=locality(n.get("address",""))
        if loc:by_prefix[loc[0]].add(loc[1]);mapping[n["id"]]=(loc,n)
    ordered=sorted(by_prefix,key=lambda p:(p not in PILOT,-len(by_prefix[p]),p))
    out={"schemaVersion":1,"sourceUrl":SOURCE,"codeSourceUrl":CODES,"generatedAt":today.isoformat(),"months":months_before(today),"scope":"same-legal-dong","status":"unavailable","districts":{},"notices":{},"groups":{}}
    audit={"eligibleDistricts":len(ordered),"districtLimit":limit,"districts":{},"unmappedNotices":len(data["notices"])-len(mapping)}
    if not key: audit["status"]="no-key";return out,audit
    blocked=False; endpoint_detail=True; started=time.monotonic(); network_failures=0
    for prefix in ordered[:limit]:
        info={"status":"unavailable","months":{}}
        audit["districts"][prefix]=info
        if blocked:info["status"]="api-blocked";continue
        if time.monotonic()-started>240:info["status"]="budget-exhausted";continue
        try:
            code=PILOT.get(prefix) or resolve_code(prefix,codekey or key)
        except ValueError as e:info["reason"]=str(e);continue
        info["code"]=code
        all_rows=[]; complete=True; source=SOURCE if endpoint_detail else BASIC
        for month in out["months"]:
            try:
                try: items=fetch_month(code,month,key,detail=endpoint_detail)
                except ValueError as e:
                    if not endpoint_detail or str(e) not in ("http-401","http-403","api-20","api-21","api-30","api-31","api-32"):raise
                    items=fetch_month(code,month,key,detail=False);source=BASIC;endpoint_detail=False
                counts=Counter()
                for item in items:
                    row,reason=parse_trade(item,code,month,today);counts[reason]+=1
                    if row and row["dong"] in by_prefix[prefix]:all_rows.append(row)
                info["months"][month]={"total":len(items),"counts":dict(counts)}
            except ValueError as e:
                info["months"][month]={"error":str(e)};complete=False
                if str(e) in ("http-401","http-403","http-429","api-20","api-21","api-22","api-30","api-31","api-32"):blocked=True
                if str(e)=="network-or-format":
                    network_failures+=1
                    if network_failures>=3:blocked=True
                break
            time.sleep(.25)
        if not complete:continue
        network_failures=0
        info["status"]="ready";out["districts"][prefix]={"code":code,"sourceUrl":source,"status":"ready","cancelledCount":sum(m["counts"].get("cancelled",0) for m in info["months"].values()),"unknownCancellationCount":sum(m["counts"].get("cancellation-unknown",0) for m in info["months"].values())}
        groups=defaultdict(list)
        for row in all_rows:groups[(row["dong"],int(row["area"]))].append(row)
        def norm(v):return re.sub(r"[^가-힣a-zA-Z0-9]","",v).lower()
        for id,((p,dong),notice) in mapping.items():
            if p!=prefix:continue
            loc=prefix+" "+dong
            own=re.match(r"^"+re.escape(loc)+r"\s+(\d+(?:-\d+)?)(?:번지|\s|$)",notice.get("address",""))
            own_lot=own[1] if own else ""
            name=norm(re.sub(r"\([^)]*\)","",notice.get("title","")))
            out["notices"][id]={"locality":loc,"district":prefix,"groups":{}}
            for (d,group),group_rows in groups.items():
                if d!=dong or group not in {int(m.get("exclusiveArea") or 0) for m in notice.get("models",[]) if isinstance(m.get("exclusiveArea"),(int,float))}:continue
                rows=[r for r in group_rows if not (own_lot and r["parcel"]==own_lot) and norm(r["apartment"])!=name]
                if not rows:continue
                k=id+"|"+str(group)
                rows.sort(key=lambda r:(r["contractDate"],r["apartment"],r["area"],r["floor"],r["price"]),reverse=True)
                out["groups"][k]={"count":len(rows),"medianPrice":statistics.median(r["price"] for r in rows),"minPrice":min(r["price"] for r in rows),"maxPrice":max(r["price"] for r in rows),"recent":rows[:10]}
                out["notices"][id]["groups"][str(group)]=k
    out["status"]="ready" if len(out["districts"])==len(ordered) else "partial" if out["districts"] else "unavailable"
    audit["status"]=out["status"];audit["groups"]=len(out["groups"]);audit["mappedNotices"]=len(out["notices"])
    return out,audit
def main():
    ap=argparse.ArgumentParser();ap.add_argument("notices");ap.add_argument("output");ap.add_argument("audit");ap.add_argument("--limit",type=int,default=12);a=ap.parse_args()
    if not 1<=a.limit<=120:raise SystemExit("Invalid district limit")
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
    data=json.loads(Path(a.notices).read_text());out,audit=collect(data,os.getenv("RTMS_SERVICE_KEY") or os.getenv("DATA_GO_KR_SERVICE_KEY"),os.getenv("MOIS_SERVICE_KEY"),today,a.limit)
    for path,body in [(a.output,out),(a.audit,audit)]:Path(path).write_text(json.dumps(body,ensure_ascii=False,indent=2)+"\n")
    print("MOLIT_TRADE_AUDIT",json.dumps(audit,ensure_ascii=False))
if __name__=="__main__":main()
