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
def ready_record(record):
    return bool(record and record.get("status")=="ready")
def retry_allowed(cache,p,m,now=None):
    attempt=cache.get("districts",{}).get(p,{}).get("attemptStatus",{}).get(m,{})
    return attempt.get("retryAfter",0)<=(time.time() if now is None else now)
def set_attempt(d,m,today,status,reason=None):
    previous=d.setdefault("attemptStatus",{}).get(m,{})
    attempt={"date":today.isoformat(),"status":status}
    if status=="error":
        count=previous.get("failureCount",0)+1
        attempt.update(reason=reason,failureCount=count,retryAfter=int(time.time())+min(86400,300*2**min(count-1,8)))
    d["attemptStatus"][m]=attempt
def coverage(cache,prefixes,months,today):
    records=[cache.get("districts",{}).get(p,{}).get("months",{}).get(m) for p in prefixes for m in months if applicable(cache,p,m) and p not in cache.get("codeConflicts",{})]
    return {"collected":sum(ready_record(r) for r in records),"applicable":sum(applicable(cache,p,m) for p in prefixes for m in months),"readyRecords":sum(ready_record(r) for d in cache.get("districts",{}).values() for r in d.get("months",{}).values())}
def plan(cache,prefixes,months,today,limit):
    attempts=cache.get("attempts",{})
    def record(p,m):return cache.get("districts",{}).get(p,{}).get("months",{}).get(m)
    def round_robin(pool,n):
        per={p:sorted(ms,key=lambda m:(attempts.get(p+"|"+m,0),months.index(m))) for p,ms in pool.items()}
        result=[]
        while any(per.values()) and len(result)<n:
            order=sorted((p for p in per if per[p]),key=lambda p:(attempts.get(p+"|"+per[p][0],0),p not in api.PILOT,-len(prefixes[p]),p))
            for p in order:
                if len(result)>=n:break
                result.append((p,per[p].pop(0)))
        return result
    missing=defaultdict(list);refresh=defaultdict(list)
    for p in prefixes:
        for m in months:
            if not applicable(cache,p,m) or not retry_allowed(cache,p,m):continue
            r=record(p,m)
            if not ready_record(r):missing[p].append(m)
            elif not fresh(r,today,m):refresh[p].append(m)
    # At least one quarter of the batch is reserved for due cancellation refreshes.
    # Missing slots get the remainder; a one-per-day recent sample verifies replacement even if not due.
    reserve=min(sum(map(len,refresh.values())),max(1,limit//4)) if missing else limit
    refresh_queue=round_robin(refresh,reserve)
    if not refresh_queue and limit>=4 and cache.get("lastSampleRefresh")!=today.isoformat():
        ready=[(p,m) for p in prefixes for m in months[:3] if applicable(cache,p,m) and ready_record(record(p,m)) and retry_allowed(cache,p,m) and record(p,m).get("rows")]
        if ready:refresh_queue=[min(ready,key=lambda x:(attempts.get(x[0]+"|"+x[1],0),months.index(x[1]),x[0]))]
    backfill=round_robin(missing,limit-len(refresh_queue))
    extra=round_robin(refresh,limit)
    return list(dict.fromkeys(refresh_queue+backfill+extra))[:limit]
def collect(data,cache,today,key,codekey,limit=48,seconds=240,official_codes=None,conflicts=None,metadata=None,checkpoint=None):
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
    audit["before"]=coverage(cache,prefixes,months,today)
    audit["planned"]=len(queue);audit["stopReason"]="queue-complete" if key else "no-key"
    start=time.monotonic();failures=0;code_blocked=False
    if key:
        for p,m in queue:
            if time.monotonic()-start>=seconds or failures>=3 or len(audit["attempted"])>=limit:
                audit["stopReason"]="time-budget" if time.monotonic()-start>=seconds else "consecutive-errors" if failures>=3 else "batch-limit";break
            if (code_blocked and p not in known) or not applicable(cache,p,m):continue
            cache["sequence"]+=1;cache["attempts"][p+"|"+m]=cache["sequence"]
            d=cache["districts"].setdefault(p,{"months":{}})
            old=d.get("months",{}).get(m);kind="refresh" if ready_record(old) else "backfill"
            # Keep the previous attempt metadata until success/failure is recorded.
            if not retry_allowed(cache,p,m):continue
            try:
                try:code=official_codes.get(p) or api.PILOT.get(p) or d.get("code") or api.resolve_code(p,codekey or key)
                except ValueError as e:
                    reason=str(e);set_attempt(d,m,today,"error","district-code-"+reason);audit["attempted"].append({"district":p,"month":m,"kind":kind,"error":"district-code-"+reason})
                    if reason in ("http-401","http-403","api-20","api-30","api-31","api-32"):code_blocked=True
                    if reason in ("http-429","api-22","request-budget-exhausted"):audit["stopReason"]=reason;break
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
                # A wrong-code response is not an empty district. Do not replace an old snapshot.
                if counts.get("district-mismatch") or any(api.text(item,"sggCd")!=code for item in items):raise ValueError("district-mismatch")
                set_attempt(d,m,today,"ready")
                if kind=="refresh" and fresh(old,today,m):cache["lastSampleRefresh"]=today.isoformat()
                if kind=="refresh":cache["lastRefresh"]=today.isoformat()
                d["months"][m]={"status":"ready","checked":today.isoformat(),"sourceUrl":api.SOURCE if detail else api.BASIC,"rows":rows,"counts":dict(counts),"refreshCount":(old or {}).get("refreshCount",0)+(kind=="refresh")}
                audit["attempted"].append({"district":p,"month":m,"kind":kind,"counts":dict(counts),"previousValid":len(old.get("rows",[])) if ready_record(old) else None,"previousCancelled":old.get("counts",{}).get("cancelled",0) if ready_record(old) else None});failures=0
            except ValueError as e:
                reason=str(e);set_attempt(d,m,today,"error",reason);audit["attempted"].append({"district":p,"month":m,"kind":kind,"error":reason});failures+=1
                if reason in ("http-429","api-22","request-budget-exhausted","http-401","http-403","api-20","api-21","api-30","api-31","api-32"):audit["stopReason"]=reason;break
            if checkpoint and len(audit["attempted"])%8==0:
                checkpoint(cache);print("HISTORY_PROGRESS",len(audit["attempted"]),flush=True)
            time.sleep(.25)
    if checkpoint:checkpoint(cache)
    audit["after"]=coverage(cache,prefixes,months,today)
    audit["freshMonths"]=sum(fresh(d.get("months",{}).get(m),today,m) for p,d in cache["districts"].items() if p in prefixes and p not in conflicts for m in months if applicable(cache,p,m))
    audit["completeDistricts"]=sum(all(fresh(d.get("months",{}).get(m),today,m) for m in months if applicable(cache,p,m)) for p,d in cache["districts"].items() if p in prefixes and p not in conflicts and any(applicable(cache,p,m) for m in months))
    return audit
def preflight(cache,codes,today,key):
    # Select one verified, historically successful pilot from the official code file.
    # A distinct runner failure is not proof of API-wide unavailability.
    if not key:return {"status":"no-key"}
    p="서울특별시 서초구";code=codes.get("codes",{}).get(p)
    if not code:return {"status":"unverified-code"}
    month=api.months_before(today,1)[0]
    try:
        detail=cache.get("endpoint")!="basic"
        try:items=api.fetch_month(code,month,key,detail)
        except ValueError as e:
            if not detail or str(e) not in ("http-401","http-403","api-20","api-21","api-30","api-31","api-32"):raise
            items=api.fetch_month(code,month,key,False);cache["endpoint"]="basic";detail=False
        if any(api.text(r,"sggCd")!=code for r in items):raise ValueError("district-mismatch")
        return {"status":"ready","district":p,"month":month,"code":code,"rows":len(items),"sourceUrl":api.SOURCE if detail else api.BASIC}
    except ValueError as e:return {"status":"error","error":str(e),"district":p,"month":month,"code":code}
def scope_probes(cache,codes,today,key,limit=24,seconds=150,checkpoint=None):
    """Read-only before/after boundary samples. Never merge out-of-period data into monthly cache."""
    saved=cache.setdefault("scopeProbes",{})
    all_codes={**codes.get("codes",{}),**codes.get("historical",{})}
    requests=[]
    # All predecessor and successor codes, including the fourth Hwaseong gu outside notice targets.
    for p,period in sorted(codes.get("periods",{}).items()):
        if p not in all_codes:continue
        before,after=("202606","202607") if p.startswith("인천광역시 ") else ("202601","202602")
        for m in (before,after):
            if m>=today.strftime("%Y%m"):continue
            k=p+"|"+m
            old=saved.get(k,{})
            try:age=(today-dt.date.fromisoformat(old["checked"])).days
            except (ValueError,KeyError):age=999
            if old.get("status")=="ready" and 0<=age<=7 and old.get("code")==all_codes[p]:continue
            requests.append((p,m,all_codes[p]))
    if not key:return {"attempted":0,"results":list(saved.values())}
    attempted=0;stop=None;failures=0;start=time.monotonic()
    for p,m,code in requests[:limit]:
        if time.monotonic()-start>=seconds:stop="probe-time-budget";break
        attempted+=1;k=p+"|"+m
        result={"district":p,"month":m,"code":code,"withinEffectivePeriod":applicable(cache,p,m),"checked":today.isoformat()}
        try:
            detail=cache.get("endpoint")!="basic"
            try:items=api.fetch_month(code,m,key,detail)
            except ValueError as e:
                if not detail or str(e) not in ("http-401","http-403","api-20","api-21","api-30","api-31","api-32"):raise
                items=api.fetch_month(code,m,key,False);cache["endpoint"]="basic";detail=False
            returned=Counter(api.text(row,"sggCd") or "missing" for row in items)
            returned_months=Counter(api.text(row,"dealYear")+api.text(row,"dealMonth").zfill(2) for row in items)
            counts=Counter(api.parse_trade(row,code,m,today)[1] for row in items)
            result.update(status="ready",rows=len(items),returnedCodes=dict(returned),returnedMonths=dict(returned_months),counts=dict(counts),sourceUrl=api.SOURCE if detail else api.BASIC,
                responseScope="empty" if not items else "matched" if set(returned)=={code} and set(returned_months)=={m} else "mismatch")
            saved[k]=result;failures=0
        except ValueError as e:
            result.update(status="error",error=str(e))
            # Do not erase a previous successful scope probe.
            if saved.get(k,{}).get("status")!="ready":saved[k]=result
            failures+=1
            if str(e) in ("request-budget-exhausted","probe-budget-exhausted","http-429","api-22","http-401","http-403","api-20","api-21","api-30","api-31","api-32"):stop=str(e);break
            if failures>=2:stop="probe-consecutive-errors";break
        finally:
            if checkpoint:checkpoint(cache)
    return {"attempted":attempted,"results":list(saved.values()),"stopReason":stop}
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
    groups=defaultdict(set);exact_groups=defaultdict(set);addresses={};weights=Counter();district_targets=scoped_targets(data,cache)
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
        if a:
            weights[a]+=1
            priority=1 if int(r["area"]) in exact_groups[p,r["dong"]] else 2 if int(r["area"]) in groups[p] else 4
            addresses[a]=min(addresses.get(a,4),priority)
    ordered=[sorted((a for a,v in addresses.items() if v==i),key=lambda a:(-weights[a],a)) for i in range(5)]
    result=[]
    while any(ordered):
        for i in (0,1,1,1,2,3,4):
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
            details.append({"month":m,"state":state,"checked":r.get("checked") if r else None,"validTrades":count,"locatedTrades":located,"cancelledExcluded":counts.get("cancelled",0) if state in ("fresh","stale") else None,"cancellationUnknown":counts.get("cancellation-unknown",0) if state in ("fresh","stale") else None,"lastAttempt":attempt.get("date"),"attemptStatus":attempt.get("status"),"error":attempt.get("reason"),"retryAfter":attempt.get("retryAfter"),"refreshCount":r.get("refreshCount",0) if r else 0})
        districts.append({"name":label,"canonicalName":p,"duplicate":duplicate,"code":None if code_status=="conflict" else code,"codeStatus":code_status,"collectedMonths":sum(m["state"] in ("fresh","stale") for m in details),"freshMonths":sum(m["state"]=="fresh" for m in details),"validTrades":sum(m["validTrades"] for m in details),"locatedTrades":sum(m["locatedTrades"] for m in details),"months":details})
    summary={"districts":len(districts),"targetMonths":len(districts)*12,"collectedMonths":sum(d["collectedMonths"] for d in districts),"freshMonths":sum(d["freshMonths"] for d in districts),"fileVerifiedDistricts":sum(d["codeStatus"] in ("both","mois","molit","historical") for d in districts),"dualVerifiedDistricts":sum(d["codeStatus"]=="both" for d in districts),"conflicts":sum(d["codeStatus"]=="conflict" for d in districts),"validTrades":sum(d["validTrades"] for d in districts if not d["duplicate"]),"locatedTrades":sum(d["locatedTrades"] for d in districts if not d["duplicate"]),"cancelledExcluded":sum(m["cancelledExcluded"] or 0 for d in districts if not d["duplicate"] for m in d["months"]),"cancellationUnknown":sum(m["cancellationUnknown"] or 0 for d in districts if not d["duplicate"] for m in d["months"])}
    summary.update({"historicalDistricts":sum(d["codeStatus"]=="historical" for d in districts),
       "uniqueDistricts":len(seen),"notApplicableMonths":sum(m["state"]=="not-applicable" for d in districts for m in d["months"]),
       "uniqueApplicableMonths":sum(m["state"]!="not-applicable" for d in districts if not d["duplicate"] for m in d["months"]),
       "uniqueCollectedMonths":sum(d["collectedMonths"] for d in districts if not d["duplicate"]),"refreshedMonths":sum(bool(m["refreshCount"]) for d in districts if not d["duplicate"] for m in d["months"] if m["state"] in ("fresh","stale")),"lastRefresh":cache.get("lastRefresh")})
    sources=[{"url":url,"checked":s.get("checked"),"sha256":s.get("sha256"),"codeCount":len(s.get("codes",{}))} for url,s in codes.get("sources",{}).items()]
    return {"schemaVersion":1,"generatedAt":today.isoformat(),"months":months,"summary":summary,"districts":districts,"codeSources":sources,"codeErrors":codes.get("errors",{}),"scopeProbes":list(cache.get("scopeProbes",{}).values())}
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["collect","build","status"]);p.add_argument("notices");p.add_argument("cache");p.add_argument("registry");p.add_argument("out");p.add_argument("--district-codes");p.add_argument("--limit",type=int,default=48);p.add_argument("--seconds",type=int,default=240);p.add_argument("--probe-budget",type=int,default=36);p.add_argument("--minimum-cache",type=int,default=0);a=p.parse_args()
    if not 1<=a.limit<=120 or not 1<=a.seconds<=600 or not 0<=a.probe_budget<=36 or a.minimum_cache<0:raise SystemExit("invalid budget")
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date();data=read(a.notices,{});cache=read(a.cache,{})
    if a.mode=="collect":
        original=api.urllib.request.urlopen;calls=0;probing=False
        if sum(ready_record(r) for d in cache.get("districts",{}).values() for r in d.get("months",{}).values())<a.minimum_cache:
            raise SystemExit("Existing monthly cache missing or incomplete; refusing to reset it")
        def bounded(*args,**kwargs):
            nonlocal calls
            if calls>=120:raise ValueError("request-budget-exhausted")
            if probing and calls>=a.probe_budget:raise ValueError("probe-budget-exhausted")
            calls+=1;return original(*args,**kwargs)
        api.urllib.request.urlopen=bounded
        codes=read(a.district_codes,{}) if a.district_codes else {}
        official_codes=codes.get("codes",{}) if codes.get("sourceUrl")=="https://www.code.go.kr/stdcode/regCodeL.do" else {}
        key=os.getenv("RTMS_SERVICE_KEY") or os.getenv("DATA_GO_KR_SERVICE_KEY")
        if codes:
            for k in ("aliases","periods"):cache[k]=codes.get(k,{})
        check=preflight(cache,codes,today,key)
        print("TRADE_PREFLIGHT",json.dumps(check,ensure_ascii=False),flush=True)
        probing=True
        probe=scope_probes(cache,codes,today,key,checkpoint=lambda c:write(a.cache,c)) if a.probe_budget and check["status"]=="ready" else {"attempted":0,"results":list(cache.get("scopeProbes",{}).values())}
        probe["httpCalls"]=calls;write(str(a.out)+".scope.json",probe);write(a.cache,cache)
        print("SCOPE_PROBES",json.dumps(probe,ensure_ascii=False),flush=True)
        probing=False
        audit=collect(data,cache,today,None if check["status"]!="ready" or probe.get("stopReason") not in (None,"probe-budget-exhausted","probe-time-budget","probe-consecutive-errors") else key,os.getenv("MOIS_SERVICE_KEY"),a.limit,a.seconds,official_codes,codes.get("conflicts",{}),codes,lambda c:write(a.cache,c))
        audit["httpCalls"]=calls;audit["scopeProbeCalls"]=probe["httpCalls"]
        if check["status"]!="ready":audit["stopReason"]="preflight-"+check.get("error",check["status"])
        elif probe.get("stopReason") not in (None,"probe-budget-exhausted","probe-time-budget","probe-consecutive-errors"):audit["stopReason"]=probe["stopReason"]
        audit["preflight"]=check;audit["networkDiagnostics"]=dict(api.REQUEST_DIAGNOSTICS)
        write(a.cache,cache);write(a.out,audit);write(str(a.out)+".addresses.json",candidates(data,cache,today));print("HISTORY_AUDIT",json.dumps(audit,ensure_ascii=False))
    elif a.mode=="build":
        result=build(data,cache,read(a.registry,{}),today);write(a.out,result);print("RADIUS_COVERAGE",json.dumps(result["coverage"],ensure_ascii=False))
    else:
        result=status_report(data,cache,read(a.registry,{}),today,read(a.district_codes,{}) if a.district_codes else {});write(a.out,result);print("TRADE_STATUS",json.dumps(result["summary"],ensure_ascii=False))
if __name__=="__main__":main()
