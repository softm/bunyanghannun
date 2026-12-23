"""Isolated rolling official apartment trade cache and radius snapshot.
Cache contains only public normalized rows. Each successfully paginated month replaces
its previous snapshot (including cancellations); failed refresh never overwrites it.
"""
import argparse, datetime as dt, hashlib, importlib.util, json, os, re, statistics, time, math
from collections import Counter, defaultdict
from pathlib import Path
spec=importlib.util.spec_from_file_location("collector",Path(__file__).with_name("collect-trades.py"))
api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
def read(path,default):
    return json.loads(Path(path).read_text()) if Path(path).exists() else default
def write(path,data):
    p=Path(path);p.parent.mkdir(parents=True,exist_ok=True);tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(p)
def targets(data):
    result=defaultdict(list)
    for n in data["notices"]:
        if n.get("stale") or n.get("supersededBy") or n.get("subtype")=="오피스텔" or re.search("오피스텔|토지임대부",n.get("title","")):continue
        loc=api.locality(n.get("address",""))
        if loc:result[loc[0]].append((n,loc[1]))
    return result
def scoped_targets(data,cache):
    result=defaultdict(list)
    for p,records in targets(data).items():result[cache.get("aliases",{}).get(p,p)].extend(records)
    return result
def applicable(cache,p,m):
    period=cache.get("periods",{}).get(p,{})
    return period.get("from","000000")<=m<=period.get("through","999999")
def fresh(record,today,month):
    if not record or record.get("status")!="ready":return False
    try:age=(today-dt.date.fromisoformat(record["checked"])).days
    except (KeyError,ValueError):return False
    return 0<=age<=(2 if month in api.months_before(today,3) else 14)
def plan(cache,prefixes,months,today,limit):
    attempts=cache.get("attempts",{})
    # Recent months first per district, round-robin among districts; failures rotate.
    per={}
    for p in prefixes:
        per[p]=sorted((m for m in months if applicable(cache,p,m) and not fresh(cache.get("districts",{}).get(p,{}).get("months",{}).get(m),today,m)),key=lambda m:(attempts.get(p+"|"+m,0),months.index(m)))
    queue=[]
    while any(per.values()) and len(queue)<limit:
        order=sorted((p for p in per if per[p]),key=lambda p:(attempts.get(p+"|"+per[p][0],0),p not in api.PILOT,-len(prefixes[p]),p))
        for p in order:
            if len(queue)>=limit:break
            queue.append((p,per[p].pop(0)))
    return queue
def collect(data,cache,today,key,codekey,limit=48,seconds=240,official_codes=None,conflicts=None,metadata=None):
    months=api.months_before(today,12);cache.setdefault("districts",{});cache.setdefault("attempts",{})
    if metadata:
        for k in ("aliases","periods"):cache[k]=metadata.get(k,{})
        official_codes={**(official_codes or {}),**metadata.get("historical",{})}
    prefixes=scoped_targets(data,cache)
    cache["sequence"]=cache.get("sequence",0);cache["version"]=1
    # Preserve historical results, including out-of-scope months and districts.
    official_codes=official_codes or {};conflicts=conflicts or {};cache["codeConflicts"]=conflicts;known=set(api.PILOT)|set(official_codes)|{p for p,d in cache["districts"].items() if d.get("code")}
    # Code authorization failure is distinct from MOLIT trade failure. Still backfill already verified districts.
    for p,code in official_codes.items():
        if p not in prefixes:continue
        d=cache["districts"].setdefault(p,{"months":{}})
        if d.get("code") and d["code"]!=code:
            d.setdefault("historicalCodes",{})[d["code"]]=d["months"];d["months"]={}
        d["code"]=code
    eligible={p:v for p,v in prefixes.items() if p not in conflicts}
    queue=plan(cache,eligible,months,today,limit)
    if any(p not in known for p,m in queue):
        extra=plan(cache,{p:v for p,v in prefixes.items() if p in known and p not in conflicts},months,today,limit)
        queue=list(dict.fromkeys(queue+extra))
    audit={"targetDistricts":len(targets(data)),"targetMonths":len(targets(data))*12,"uniqueDistricts":len(prefixes),"uniqueApplicableMonths":sum(applicable(cache,p,m) for p in prefixes for m in months),"attempted":[]}
    start=time.monotonic();failures=0;code_blocked=False
    if key:
        for p,m in queue:
            if time.monotonic()-start>=seconds or failures>=3 or len(audit["attempted"])>=limit:break
            if (code_blocked and p not in known) or not applicable(cache,p,m):continue
            cache["sequence"]+=1;cache["attempts"][p+"|"+m]=cache["sequence"]
            d=cache["districts"].setdefault(p,{"months":{}})
            d.setdefault("attemptStatus",{})[m]={"date":today.isoformat(),"status":"pending"}
            try:
                try:code=official_codes.get(p) or api.PILOT.get(p) or d.get("code") or api.resolve_code(p,codekey or key)
                except ValueError as e:
                    reason=str(e);d["attemptStatus"][m]={"date":today.isoformat(),"status":"error","reason":"district-code-"+reason};audit["attempted"].append({"district":p,"month":m,"error":"district-code-"+reason})
                    if reason in ("http-401","http-403","api-20","api-30","api-31","api-32"):code_blocked=True
                    if reason in ("http-429","api-22","request-budget-exhausted"):break
                    continue
                d["code"]=code
                detail=cache.get("endpoint")!="basic"
                try:items=api.fetch_month(code,m,key,detail)
                except ValueError as e:
                    if not detail or str(e) not in ("http-401","http-403","api-20","api-21","api-30","api-31","api-32"):raise
                    items=api.fetch_month(code,m,key,False);detail=False;cache["endpoint"]="basic"
                rows=[];counts=Counter()
                for item in items:
                    row,reason=api.parse_trade(item,code,m,today);counts[reason]+=1
                    if row:rows.append(row)
                d["attemptStatus"][m]={"date":today.isoformat(),"status":"ready"}
                d["months"][m]={"status":"ready","checked":today.isoformat(),"sourceUrl":api.SOURCE if detail else api.BASIC,"rows":rows,"counts":dict(counts)}
                audit["attempted"].append({"district":p,"month":m,"counts":dict(counts)});failures=0
            except ValueError as e:
                reason=str(e);d["attemptStatus"][m]={"date":today.isoformat(),"status":"error","reason":reason};audit["attempted"].append({"district":p,"month":m,"error":reason});failures+=1
                if reason in ("http-429","api-22","request-budget-exhausted"):break
            time.sleep(.25)
    audit["freshMonths"]=sum(fresh(d.get("months",{}).get(m),today,m) for p,d in cache["districts"].items() if p in prefixes and p not in conflicts for m in months if applicable(cache,p,m))
    audit["completeDistricts"]=sum(all(fresh(d.get("months",{}).get(m),today,m) for m in months if applicable(cache,p,m)) for p,d in cache["districts"].items() if p in prefixes and p not in conflicts and any(applicable(cache,p,m) for m in months))
    return audit
def address(prefix,row):
    dong=row.get("dong","");parcel=row.get("parcel","")
    if not re.fullmatch(r"[가-힣0-9]+(?:동\d*가?|읍|면|리|가)",dong) or not re.fullmatch(r"\d+(?:-\d+)?",parcel):return ""
    return prefix+" "+dong+" "+parcel
def origin(n):
    # No multi-parcel, development-block or inferred address coordinates.
    loc=api.locality(n.get("address",""))
    if not loc:return ""
    a=n["address"].strip();match=re.fullmatch(re.escape(" ".join(loc))+r"\s+(\d+(?:-\d+)?)(?:번지)?",a)
    return " ".join(loc)+" "+match[1] if match else ""
def rows_ready(cache,today,prefixes=None):
    for p,d in cache.get("districts",{}).items():
        if (prefixes is not None and p not in prefixes) or p in cache.get("codeConflicts",{}):continue
        for m,r in d.get("months",{}).items():
            if m in api.months_before(today,12) and applicable(cache,p,m) and fresh(r,today,m):
                for row in r["rows"]:yield p,m,row
def candidates(data,cache,today):
    # Prioritize single-parcel origins then actual same-district trades of requested floor-area classes.
    groups=defaultdict(set);exact_groups=defaultdict(set);addresses={};district_targets=scoped_targets(data,cache)
    for p,records in district_targets.items():
        for n,dong in records:
            a=origin(n)
            if a:addresses[a]=0 if p in cache.get("districts",{}) and any(fresh(r,today,m) for m,r in cache["districts"][p].get("months",{}).items()) else 3
            for model in n.get("models",[]):
                v=model.get("exclusiveArea")
                if isinstance(v,(int,float)) and v>0:
                    groups[p].add(int(v))
                    if a:exact_groups[p,dong].add(int(v))
    for p,m,r in rows_ready(cache,today,district_targets):
        a=address(p,r)
        if a and int(r["area"]) in groups[p]:addresses.setdefault(a,1 if int(r["area"]) in exact_groups[p,r["dong"]] else 2)
    ordered=[sorted(a for a,v in addresses.items() if v==i) for i in range(4)]
    result=[]
    while any(ordered):
        for i in (0,1,1,1,2,3):
            if ordered[i]:result.append(ordered[i].pop(0))
    return result
def point(registry,a):
    r=registry.get(a,{})
    if r.get("status")!="matched" or r.get("address")!=a or r.get("source")!="naver-geocoder" or r.get("matchedAddress")!=a:return None
    lat,lng=r.get("lat"),r.get("lng")
    if not isinstance(lat,(int,float)) or not isinstance(lng,(int,float)) or not 33<=lat<39 or not 124<lng<132:return None
    return lat,lng
def km(a,b):
    x,y=map(math.radians,a);u,v=map(math.radians,b);h=math.sin((x-u)/2)**2+math.cos(x)*math.cos(u)*math.sin((y-v)/2)**2
    return 6371*2*math.asin(min(1,math.sqrt(h)))
def summarise(rows,months):
    # Missing months and sparse samples are gaps, not zero-price observations.
    latest=sorted(rows,key=lambda r:r["contractDate"],reverse=True)
    return {"count":len(rows),"medianPrice":statistics.median(r["price"] for r in rows) if len(rows)>=3 else None,
      "recent":latest[:10],"trend":[{"month":m,"count":len(rs),"medianPrice":statistics.median(r["price"] for r in rs) if len(rs)>=3 else None} for m in reversed(months) for rs in [[r for r in rows if r["contractDate"][:7].replace("-","")==m]]]}
def build(data,cache,registry,today):
    months=api.months_before(today,12);prefixes=scoped_targets(data,cache)
    index=defaultdict(list);all_count=0;located=0
    for p,m,r in rows_ready(cache,today,prefixes):
        all_count+=1;a=address(p,r);pt=point(registry,a)
        if pt:located+=1;index[int(r["area"])].append((p,a,pt,r))
    result={"schemaVersion":1,"generatedAt":today.isoformat(),"sourceUrl":api.SOURCE,"months":months,"scope":"verified-parcel-radius-sample","coverage":{"targetDistricts":len(prefixes),"freshMonths":sum(fresh(d.get("months",{}).get(m),today,m) for p,d in cache.get("districts",{}).items() if p in prefixes and p not in cache.get("codeConflicts",{}) for m in months if applicable(cache,p,m)),"totalMonths":sum(applicable(cache,p,m) for p in prefixes for m in months),"validTrades":all_count,"locatedTrades":located},"notices":{}}
    for p,records in prefixes.items():
        for n,dong in records:
            a=origin(n);pt=point(registry,a)
            if not pt:continue
            groups={}
            for model in n.get("models",[]):
                v=model.get("exclusiveArea")
                if not isinstance(v,(int,float)) or v<=0:continue
                g=int(v)
                if str(g) in groups:continue
                rows=[]
                for district,addr,target,row in index[g]:
                    if addr==a or re.sub(r"[^가-힣a-zA-Z0-9]","",row["apartment"]).lower()==re.sub(r"[^가-힣a-zA-Z0-9]","",n.get("title","")).lower():continue
                    distance=km(pt,target)
                    if distance<=5:rows.append({**row,"address":addr,"distanceKm":distance,"locationId":hashlib.sha256(addr.encode()).hexdigest()[:24]})
                groups[str(g)]={str(radius):summarise([r for r in rows if r["distanceKm"]<=radius],months) for radius in (1,3,5)}
            if groups:result["notices"][n["id"]]={"originAddress":a,"groups":groups}
    return result
def status_report(data,cache,registry,today,codes):
    months=api.months_before(today,12);prefixes=targets(data);districts=[]
    code_map={**codes.get("codes",{}),**codes.get("historical",{})};provenance={**codes.get("provenance",{}),**{k:"historical" for k in codes.get("historical",{})}};conflicts=codes.get("conflicts",{})
    aliases=cache.get("aliases",{});seen=set()
    for label in sorted(prefixes):
        p=aliases.get(label,label);duplicate=p in seen;seen.add(p)
        d=cache.get("districts",{}).get(p,{});records=d.get("months",{});details=[]
        code=code_map.get(p) or d.get("code") or api.PILOT.get(p)
        code_status="conflict" if p in conflicts else provenance.get(p,"cached" if code else "unverified")
        for m in months:
            r=records.get(m);attempt=d.get("attemptStatus",{}).get(m,{}) if applicable(cache,p,m) else {}
            state="missing" if not r or r.get("status")!="ready" else "fresh" if fresh(r,today,m) else "stale"
            if p in conflicts:state="conflict"
            if not applicable(cache,p,m):state="not-applicable"
            rows=r.get("rows",[]) if state in ("fresh","stale") else []
            count=len(rows);located=sum(bool(point(registry,address(p,row))) for row in rows)
            counts=r.get("counts",{}) if r else {}
            details.append({"month":m,"state":state,"checked":r.get("checked") if r else None,"validTrades":count,"locatedTrades":located,"cancelledExcluded":counts.get("cancelled",0) if state in ("fresh","stale") else None,"cancellationUnknown":counts.get("cancellation-unknown",0) if state in ("fresh","stale") else None,"lastAttempt":attempt.get("date"),"attemptStatus":attempt.get("status"),"error":attempt.get("reason")})
        districts.append({"name":label,"canonicalName":p,"duplicate":duplicate,"code":None if code_status=="conflict" else code,"codeStatus":code_status,"collectedMonths":sum(m["state"] in ("fresh","stale") for m in details),"freshMonths":sum(m["state"]=="fresh" for m in details),"validTrades":sum(m["validTrades"] for m in details),"locatedTrades":sum(m["locatedTrades"] for m in details),"months":details})
    summary={"districts":len(districts),"targetMonths":len(districts)*12,"collectedMonths":sum(d["collectedMonths"] for d in districts),"freshMonths":sum(d["freshMonths"] for d in districts),"fileVerifiedDistricts":sum(d["codeStatus"] in ("both","mois","molit","historical") for d in districts),"dualVerifiedDistricts":sum(d["codeStatus"]=="both" for d in districts),"conflicts":sum(d["codeStatus"]=="conflict" for d in districts),"validTrades":sum(d["validTrades"] for d in districts if not d["duplicate"]),"locatedTrades":sum(d["locatedTrades"] for d in districts if not d["duplicate"]),"cancelledExcluded":sum(m["cancelledExcluded"] or 0 for d in districts if not d["duplicate"] for m in d["months"]),"cancellationUnknown":sum(m["cancellationUnknown"] or 0 for d in districts if not d["duplicate"] for m in d["months"])}
    summary.update({"historicalDistricts":sum(d["codeStatus"]=="historical" for d in districts),
       "uniqueDistricts":len(seen),"notApplicableMonths":sum(m["state"]=="not-applicable" for d in districts for m in d["months"]),
       "uniqueApplicableMonths":sum(m["state"]!="not-applicable" for d in districts if not d["duplicate"] for m in d["months"]),
       "uniqueCollectedMonths":sum(d["collectedMonths"] for d in districts if not d["duplicate"])})
    sources=[{"url":url,"checked":s.get("checked"),"sha256":s.get("sha256"),"codeCount":len(s.get("codes",{}))} for url,s in codes.get("sources",{}).items()]
    return {"schemaVersion":1,"generatedAt":today.isoformat(),"months":months,"summary":summary,"districts":districts,"codeSources":sources,"codeErrors":codes.get("errors",{})}
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["collect","build","status"]);p.add_argument("notices");p.add_argument("cache");p.add_argument("registry");p.add_argument("out");p.add_argument("--district-codes");p.add_argument("--limit",type=int,default=48);p.add_argument("--seconds",type=int,default=240);a=p.parse_args()
    if not 1<=a.limit<=120 or not 1<=a.seconds<=600:raise SystemExit("invalid budget")
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date();data=read(a.notices,{});cache=read(a.cache,{})
    if a.mode=="collect":
        original=api.urllib.request.urlopen;calls=0
        def bounded(*args,**kwargs):
            nonlocal calls
            if calls>=120:raise ValueError("request-budget-exhausted")
            calls+=1;return original(*args,**kwargs)
        api.urllib.request.urlopen=bounded
        codes=read(a.district_codes,{}) if a.district_codes else {}
        official_codes=codes.get("codes",{}) if codes.get("sourceUrl")=="https://www.code.go.kr/stdcode/regCodeL.do" else {}
        audit=collect(data,cache,today,os.getenv("RTMS_SERVICE_KEY") or os.getenv("DATA_GO_KR_SERVICE_KEY"),os.getenv("MOIS_SERVICE_KEY"),a.limit,a.seconds,official_codes,codes.get("conflicts",{}),codes);audit["httpCalls"]=calls;write(a.cache,cache);write(a.out,audit);write(str(a.out)+".addresses.json",candidates(data,cache,today));print("HISTORY_AUDIT",json.dumps(audit,ensure_ascii=False))
    elif a.mode=="build":
        result=build(data,cache,read(a.registry,{}),today);write(a.out,result);print("RADIUS_COVERAGE",json.dumps(result["coverage"],ensure_ascii=False))
    else:
        result=status_report(data,cache,read(a.registry,{}),today,read(a.district_codes,{}) if a.district_codes else {});write(a.out,result);print("TRADE_STATUS",json.dumps(result["summary"],ensure_ascii=False))
if __name__=="__main__":main()
