"""Isolated rolling official apartment trade cache and radius snapshot.
Cache contains only public normalized rows. Each successfully paginated month replaces
its previous snapshot (including cancellations); failed refresh never overwrites it.
"""
import argparse, datetime as dt, hashlib, importlib.util, json, os, re, statistics, time, math
from collections import Counter, defaultdict
from pathlib import Path
spec=importlib.util.spec_from_file_location("collector",Path(__file__).with_name("collect-trades.py"))
api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
spec=importlib.util.spec_from_file_location("trade_location",Path(__file__).with_name("trade-location.py"))
loc=importlib.util.module_from_spec(spec);spec.loader.exec_module(loc)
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
    # Include verified sibling districts even without a notice, for complete coverage.
    for p,h in cache.get("historyCrosswalk",{}).items():
        if p in result or any(q in result for q in h["predecessors"]) or any(
            x.split("|")[0]==p for x in cache.get("scopeProbes",{})):
            result.setdefault(p,[])
            for q in h["predecessors"]:
                if q in cache.get("districts",{}):result.setdefault(q,[])
    return result
def legal_applicable(cache,p,m):
    period=cache.get("periods",{}).get(p,{})
    return period.get("from","000000")<=m<=period.get("through","999999")
def historical_probe(cache,p,m):
    h=cache.get("historyCrosswalk",{}).get(p,{})
    r=cache.get("scopeProbes",{}).get(p+"|"+m,{})
    code=h.get("code")
    return r if h.get("dongMap") and m<h["effectiveFrom"] and r.get("status")=="ready" and r.get("responseScope")=="matched" and r.get("rows",0)>0 and r.get("returnedCodes")=={code:r["rows"]} and r.get("returnedMonths")=={m:r["rows"]} else None
def applicable(cache,p,m):
    return legal_applicable(cache,p,m) or bool(historical_probe(cache,p,m))
def historical_mapping(cache,p,m,row):
    if legal_applicable(cache,p,m):return None
    h=cache.get("historyCrosswalk",{}).get(p,{})
    dong=" ".join(row["dong"].split())
    dong=h.get("renames",{}).get(dong,{}).get("currentDong",dong)
    return h.get("dongMap",{}).get(dong) if historical_probe(cache,p,m) else None
def normalized_rename(cache,p,m,row):
    """Only the official same-territory rename; never rewrite cached raw rows."""
    h=cache.get("historyCrosswalk",{}).get(p,{})
    dong=" ".join(row["dong"].split())
    canonical=h.get("renames",{}).get(dong,{}).get("currentDong",dong)
    link=h.get("dongMap",{}).get(canonical,{})
    if not link.get("renameFrom"):return row
    return {**row,"reportedDong":row["dong"],"dong":canonical,"legalDongAtContract":link["oldDong"] if m<link["renameFrom"] else canonical,
            "legalDongCodeAtContract":link["oldCode"] if m<h["effectiveFrom"] else link["intermediateCode"] if m<link["renameFrom"] else link["currentCode"],
            "currentLegalDongCode":link["currentCode"]}
def history_audit(cache,p,m,items,rows,counts,probe):
    by_dong=defaultdict(Counter)
    for item in items:
        dong=api.text(item,"umdNm") or "(missing)"
        by_dong[dong]["raw"]+=1
        if historical_mapping(cache,p,m,{"dong":dong}):by_dong[dong]["mappedRaw"]+=1
        else:by_dong[dong]["unmappedRaw"]+=1
    for row in rows:
        by_dong[row["dong"]]["valid"]+=1
        if historical_mapping(cache,p,m,row):by_dong[row["dong"]]["mappedValid"]+=1
        else:by_dong[row["dong"]]["unmappedValid"]+=1
    return {"previousProbeRows":probe["rows"],"rawRows":len(items),"mappedValid":sum(x["mappedValid"] for x in by_dong.values()),"unmappedValid":sum(x["unmappedValid"] for x in by_dong.values()),"mappedRaw":sum(x["mappedRaw"] for x in by_dong.values()),"unmappedRaw":sum(x["unmappedRaw"] for x in by_dong.values()),"cancelled":counts.get("cancelled",0),"counts":dict(counts),"byReportedDong":{k:dict(v) for k,v in sorted(by_dong.items())},"lineageVersion":2}
def visible_rows(cache,p,m,record):
    """Choose one source snapshot per predecessor dong/month, never collapse
    identical-value legitimate contracts within a snapshot. Raw cache is immutable."""
    if not ready_record(record):return
    historical=not legal_applicable(cache,p,m)
    related=defaultdict(list)
    for successor,h in cache.get("historyCrosswalk",{}).items():
        if m>=h["effectiveFrom"] or successor in cache.get("codeConflicts",{}):continue
        for dong,link in h["dongMap"].items():
            related[link["oldDistrict"],link.get("oldDong",dong)].append(successor)
    from functools import lru_cache
    @lru_cache(None)
    def successor_ready(q):
        r=cache.get("districts",{}).get(q,{}).get("months",{}).get(m,{})
        return bool(historical_probe(cache,q,m) and ready_record(r) and r.get("historyAudit",{}).get("rawRows",0)>0 and r.get("historyAudit",{}).get("unmappedValid",1)==0)
    @lru_cache(None)
    def old_dongs(q):
        r=cache.get("districts",{}).get(q,{}).get("months",{}).get(m,{})
        return {" ".join(x["dong"].split()) for x in r.get("rows",[])} if ready_record(r) else set()
    for row in record["rows"]:
        dong=" ".join(row["dong"].split())
        if historical:
            link=historical_mapping(cache,p,m,row)
            if not link:continue
            old=link["oldDistrict"];old_dong=link.get("oldDong",dong);siblings=related[old,old_dong]
            prior=cache.get("districts",{}).get(old,{}).get("months",{}).get(m,{})
            if old_dong in old_dongs(old) and not all(successor_ready(q) for q in siblings):continue
            yield {**normalized_rename(cache,p,m,row),"reportedDistrict":p,"legalDistrictAtContract":old,"historicalLegalDongCode":link["oldCode"],"currentLegalDongCode":link["currentCode"],"historyStatus":"official-code-history"}
        elif not (related[p,dong] and all(successor_ready(q) for q in related[p,dong])):
            yield normalized_rename(cache,p,m,row)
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

def comparison_windows(cache,prefixes,months,today,budget,now):
    """Finish three-month windows before spreading all requests across districts."""
    if len(months)<3 or budget<3:return []
    groups=[]
    for p,notices in prefixes.items():
        if not notices or p in cache.get("codeConflicts",{}):continue
        if not all(applicable(cache,p,m) for m in months[:3]):continue
        records=cache.get("districts",{}).get(p,{}).get("months",{})
        needed=[m for m in months[:3] if not fresh(records.get(m),today,m)]
        if not needed or not all(retry_allowed(cache,p,m,now) for m in needed):continue
        # Prefer districts with previously observed trades near current notices.
        dongs={item[1] for item in notices if isinstance(item,tuple)}
        evidence=any(row.get("dong") in dongs for m in months[:3]
                     for row in records.get(m,{}).get("rows",[]))
        last=max(cache.get("attempts",{}).get(p+"|"+m,0) for m in needed)
        groups.append((not evidence,len(needed),last,-len(notices),p,needed))
    queue=[]
    for *_,p,needed in sorted(groups):
        if len(queue)+len(needed)<=budget:
            queue.extend((p,m) for m in needed)
    return queue

def plan(cache,prefixes,months,today,limit,refresh_sweep=None):
    attempts=cache.get("attempts",{})
    now=time.time()
    def due_retry(p,m):
        a=cache.get("districts",{}).get(p,{}).get("attemptStatus",{}).get(m,{})
        return a.get("status")=="error" and retry_allowed(cache,p,m,now)
    def record(p,m):return cache.get("districts",{}).get(p,{}).get("months",{}).get(m)
    def round_robin(pool,n):
        per={p:sorted(ms,key=lambda m:(not due_retry(p,m),attempts.get(p+"|"+m,0),months.index(m))) for p,ms in pool.items()}
        result=[]
        while any(per.values()) and len(result)<n:
            order=sorted((p for p in per if per[p]),key=lambda p:(not due_retry(p,per[p][0]),attempts.get(p+"|"+per[p][0],0),p not in api.PILOT,-len(prefixes[p]),p))
            for p in order:
                if len(result)>=n:break
                result.append((p,per[p].pop(0)))
        return result
    missing=defaultdict(list);refresh=defaultdict(list)
    for p in prefixes:
        for m in months:
            if not applicable(cache,p,m) or not retry_allowed(cache,p,m,now):continue
            r=record(p,m)
            if not ready_record(r):missing[p].append(m)
            elif due_retry(p,m) or not fresh(r,today,m):refresh[p].append(m)
    # Re-audit the previously unmapped historical month against the explicit lineage.
    lineage=[(p,m) for p in prefixes for m in months if historical_probe(cache,p,m) and ready_record(record(p,m)) and retry_allowed(cache,p,m)
             and record(p,m).get("historyAudit",{}).get("unmappedRaw",0)>0
             and record(p,m).get("historyAudit",{}).get("lineageVersion",1)<2
             and cache.get("historyCrosswalk",{}).get(p,{}).get("renames")]
    # At least one quarter of the batch is reserved for due cancellation refreshes.
    # Missing slots get the remainder; a one-per-day recent sample verifies replacement even if not due.
    reserve=min(sum(map(len,refresh.values())),max(1,limit//4)) if missing else limit
    refresh_queue=round_robin(refresh,reserve)
    # One distinct recent sample per stage, even when the preceding run was today.
    if limit>=4 and cache.get("lastStage9Refresh")!=today.isoformat():
        ready=[(p,m) for p in prefixes for m in months[:3] if applicable(cache,p,m) and ready_record(record(p,m)) and retry_allowed(cache,p,m) and record(p,m).get("rows")]
        if ready:
            chosen=min(ready,key=lambda x:(-record(*x).get("counts",{}).get("cancelled",0),attempts.get(x[0]+"|"+x[1],0),months.index(x[1]),x[0]))
            refresh_queue=list(dict.fromkeys([chosen]+refresh_queue))
    elif not refresh_queue and limit>=4 and cache.get("lastSampleRefresh")!=today.isoformat():
        ready=[(p,m) for p in prefixes for m in months[:3] if applicable(cache,p,m) and ready_record(record(p,m)) and retry_allowed(cache,p,m) and record(p,m).get("rows")]
        if ready:refresh_queue=[min(ready,key=lambda x:(attempts.get(x[0]+"|"+x[1],0),months.index(x[1]),x[0]))]
    if refresh_sweep and limit>=8:
        # Rotate cancellation-bearing recent months, even for consecutive runs on
        # the same date. A retry of an identical sweep does not repeat success.
        done=set(cache.get("refreshSweeps",{}).get(refresh_sweep,[]))
        candidates=[(p,m) for p in prefixes for m in months[:3] if applicable(cache,p,m) and ready_record(record(p,m))
                    and retry_allowed(cache,p,m) and record(p,m).get("rows") and p+"|"+m not in done]
        candidates.sort(key=lambda x:(record(*x).get("refreshCount",0),-record(*x).get("counts",{}).get("cancelled",0),attempts.get(x[0]+"|"+x[1],0),months.index(x[1]),x[0]))
        chosen=[];districts={x.split("|")[0] for x in done}
        for p,m in candidates:
            if len(chosen)+len(done)>=2:break
            if p in districts:continue
            chosen.append((p,m));districts.add(p)
        refresh_queue=list(dict.fromkeys(chosen+refresh_queue))
    # A failed refresh remains due even when its preserved snapshot is still fresh.
    # Give eligible retries precedence over rotating samples; keep the refresh budget bounded.
    retry_refresh=round_robin({p:[m for m in ms if due_retry(p,m)] for p,ms in refresh.items()},limit)
    refresh_queue=list(dict.fromkeys(retry_refresh+lineage+refresh_queue))[:max(1,limit//4)]
    historical_first=[(p,m) for p,ms in sorted(missing.items()) for m in ms if historical_probe(cache,p,m)]
    retry_missing=round_robin({p:[m for m in ms if due_retry(p,m)] for p,ms in missing.items()},limit)
    backfill=list(dict.fromkeys(retry_missing+historical_first+round_robin(missing,limit-len(refresh_queue))))[:limit-len(refresh_queue)]
    extra=round_robin(refresh,limit)
    # Reserve at most a quarter for complete recent windows. Keep retries,
    # cancellation sweeps and ordinary backfill in the same bounded queue.
    windows=comparison_windows(cache,prefixes,months,today,limit//4,now)
    priority=retry_refresh[:max(1,limit//4)]
    return list(dict.fromkeys(priority+windows+refresh_queue+backfill+extra))[:limit]
def collect(data,cache,today,key,codekey,limit=48,seconds=240,official_codes=None,conflicts=None,metadata=None,checkpoint=None,refresh_sweep=None):
    months=api.months_before(today,12);cache.setdefault("districts",{});cache.setdefault("attempts",{})
    if metadata:
        for k in ("aliases","periods","historyCrosswalk"):cache[k]=metadata.get(k,{})
        official_codes={**(official_codes or {}),**metadata.get("historical",{})}
    prefixes=scoped_targets(data,cache)
    cache["sequence"]=cache.get("sequence",0);cache["version"]=1
    original_keys={(p,m) for p,d in cache["districts"].items() for m,r in d.get("months",{}).items() if ready_record(r)}
    # Preserve historical results, including out-of-scope months and districts.
    official_codes=official_codes or {};conflicts=conflicts or {};cache["codeConflicts"]=conflicts;known=set(api.PILOT)|set(official_codes)|{p for p,d in cache["districts"].items() if d.get("code")}
    # Code authorization failure is distinct from MOLIT trade failure. Still backfill already verified districts.
    for p,code in official_codes.items():
        if p not in prefixes:continue
        d=cache["districts"].setdefault(p,{"months":{}})
        if d.get("code") and d["code"]!=code:
            # Fail closed before checkpointing a remap that would remove ready keys.
            if any(ready_record(r) for r in d["months"].values()):raise ValueError("district code changed with ready months; explicit migration required")
            d.setdefault("historicalCodes",{})[d["code"]]=d["months"];d["months"]={}
        d["code"]=code
    eligible={p:v for p,v in prefixes.items() if p not in conflicts}
    queue=plan(cache,eligible,months,today,limit,refresh_sweep)
    if any(p not in known for p,m in queue):
        extra=plan(cache,{p:v for p,v in prefixes.items() if p in known and p not in conflicts},months,today,limit,refresh_sweep)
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
                if counts.get("district-mismatch") or any(api.text(item,"sggCd")!=code or api.text(item,"dealYear")+api.text(item,"dealMonth").zfill(2)!=m for item in items):raise ValueError("district-mismatch")
                probe=historical_probe(cache,p,m)
                if probe and not items:raise ValueError("historical-scope-empty")
                set_attempt(d,m,today,"ready")
                if kind=="refresh" and fresh(old,today,m):
                    cache["lastSampleRefresh"]=today.isoformat()
                    if m in months[:3]:cache["lastStage9Refresh"]=today.isoformat()
                if kind=="refresh":
                    cache["lastRefresh"]=today.isoformat()
                    if refresh_sweep and m in months[:3]:
                        sweep=cache.setdefault("refreshSweeps",{}).setdefault(refresh_sweep,[])
                        if p+"|"+m not in sweep:sweep.append(p+"|"+m)
                d["months"][m]={"status":"ready","checked":today.isoformat(),"sourceUrl":api.SOURCE if detail else api.BASIC,"rows":rows,"counts":dict(counts),"refreshCount":(old or {}).get("refreshCount",0)+(kind=="refresh")}
                probe=historical_probe(cache,p,m)
                if probe:
                    d["months"][m]["historyAudit"]=history_audit(cache,p,m,items,rows,counts,probe)
                audit["attempted"].append({"district":p,"month":m,"kind":kind,"historyAudit":d["months"][m].get("historyAudit"),"counts":dict(counts),"previousValid":len(old.get("rows",[])) if ready_record(old) else None,"previousCancelled":old.get("counts",{}).get("cancelled",0) if ready_record(old) else None});failures=0
            except ValueError as e:
                reason=str(e);set_attempt(d,m,today,"error",reason);audit["attempted"].append({"district":p,"month":m,"kind":kind,"error":reason});failures+=1
                if reason in ("http-429","api-22","request-budget-exhausted","http-401","http-403","api-20","api-21","api-30","api-31","api-32"):audit["stopReason"]=reason;break
            if checkpoint and len(audit["attempted"])%8==0:
                checkpoint(cache);print("HISTORY_PROGRESS",len(audit["attempted"]),flush=True)
            time.sleep(.25)
    if checkpoint:checkpoint(cache)
    audit["after"]=coverage(cache,prefixes,months,today)
    remaining_keys={(p,m) for p,d in cache["districts"].items() for m,r in d.get("months",{}).items() if ready_record(r)}
    audit["cacheIntegrity"]={"previousReadyKeys":len(original_keys),"preservedReadyKeys":len(original_keys&remaining_keys),"missingReadyKeys":len(original_keys-remaining_keys)}
    if original_keys-remaining_keys:raise ValueError("prior ready month lost")
    audit["freshMonths"]=sum(fresh(d.get("months",{}).get(m),today,m) for p,d in cache["districts"].items() if p in prefixes and p not in conflicts for m in months if applicable(cache,p,m))
    audit["completeDistricts"]=sum(all(fresh(d.get("months",{}).get(m),today,m) for m in months if applicable(cache,p,m)) for p,d in cache["districts"].items() if p in prefixes and p not in conflicts and any(applicable(cache,p,m) for m in months))
    return audit
def check_pilot(cache,codes,today,key,p):
    # Select one verified, historically successful pilot from the official code file.
    # A distinct runner failure is not proof of API-wide unavailability.
    if not key:return {"status":"no-key"}
    code=codes.get("codes",{}).get(p)
    if not code or p in codes.get("conflicts",{}):return {"status":"unverified-code"}
    month=api.months_before(today,1)[0]
    try:
        detail=cache.get("endpoint")!="basic"
        try:items=api.fetch_month(code,month,key,detail)
        except ValueError as e:
            if not detail or str(e) not in ("http-401","http-403","api-20","api-21","api-30","api-31","api-32"):raise
            items=api.fetch_month(code,month,key,False);cache["endpoint"]="basic";detail=False
        if any(api.text(r,"sggCd")!=code or api.text(r,"dealYear")+api.text(r,"dealMonth").zfill(2)!=month for r in items):
            raise ValueError("district-mismatch")
        return {"status":"ready","district":p,"month":month,"code":code,"rows":len(items),"sourceUrl":api.SOURCE if detail else api.BASIC}
    except ValueError as e:return {"status":"error","error":str(e),"district":p,"month":month,"code":code}

def preflight(cache,codes,today,key):
    primary="서울특별시 서초구"
    check=check_pilot(cache,codes,today,key,primary)
    # Only retry transient failures, never a quota, authentication or scope error.
    if check.get("error") not in {"network-or-format","http-408","http-500","http-502","http-503","http-504"}:
        return check
    month=check["month"]
    alternatives=[]
    for p,d in cache.get("districts",{}).items():
        code=codes.get("codes",{}).get(p)
        record=d.get("months",{}).get(month)
        if (not code or code==check["code"] or code!=d.get("code") or p in codes.get("conflicts",{})
            or not applicable(cache,p,month) or not ready_record(record) or not retry_allowed(cache,p,month)):continue
        if record.get("rows"):alternatives.append((len(record["rows"]),p))
    if not alternatives:return check
    # Both requests go through the same daily reservation and HTTP counter.
    time.sleep(5)
    retry=check_pilot(cache,codes,today,key,min(alternatives)[1])
    return {**retry,"retried":True,"firstError":check["error"]}
def scope_probes(cache,codes,today,key,limit=24,seconds=150,checkpoint=None):
    """Exact month scope probes, independent of the legal effective period."""
    saved=cache.setdefault("scopeProbes",{})
    all_codes={**codes.get("codes",{}),**codes.get("historical",{})}
    requests=[]
    # All predecessor and successor codes, including the fourth Hwaseong gu outside notice targets.
    for p,period in sorted(codes.get("periods",{}).items()):
        if p not in all_codes:continue
        before,after=("202606","202607") if p.startswith("인천광역시 ") else ("202601","202602")
        months_to_probe=[before,after]
        # Expand one older month per run only once the boundary snapshot was audited.
        if "from" in period and p in cache.get("historyCrosswalk",{}):
            for m in sorted(x for x in api.months_before(today,12) if x<before)[::-1]:
                later=before if len(months_to_probe)==2 else months_to_probe[-1]
                record=cache.get("districts",{}).get(p,{}).get("months",{}).get(later,{})
                if not record.get("historyAudit"):break
                months_to_probe.append(m)
                if not historical_probe(cache,p,m):break
        for m in months_to_probe:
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
        result={"district":p,"month":m,"code":code,"withinEffectivePeriod":legal_applicable(cache,p,m),"checked":today.isoformat()}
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
def address(prefix,row,cache=None):
    dong=loc.norm(row.get("dong",""));parcel=loc.lot(row.get("parcel",""))
    if cache and cache.get("locationIndex") and parcel:
        hit=loc.query(cache["locationIndex"],loc.norm(prefix+" "+dong+" "+parcel))
        if hit:return hit["address"]
    if not re.fullmatch(r"[가-힣0-9]+(?:동\d*가?|읍|면|리|가)",dong) or not re.fullmatch(r"\d+(?:-\d+)?",parcel):return ""
    return prefix+" "+dong+" "+parcel
def origin(n,cache=None):
    # No multi-parcel, development-block or inferred address coordinates.
    a=n.get("address","").strip()
    if cache and cache.get("locationIndex"):
        hit=loc.query(cache["locationIndex"],re.sub(r"번지$","",a))
        if hit:return hit["address"]
    locality=api.locality(a)
    if not locality:return ""
    match=re.fullmatch(re.escape(" ".join(locality))+r"\s+(\d+(?:-\d+)?)(?:번지)?",a)
    return " ".join(locality)+" "+match[1] if match else ""
def rows_ready(cache,today,prefixes=None):
    for p,d in cache.get("districts",{}).items():
        if (prefixes is not None and p not in prefixes) or p in cache.get("codeConflicts",{}):continue
        for m,r in d.get("months",{}).items():
            if m in api.months_before(today,12) and applicable(cache,p,m) and fresh(r,today,m):
                for row in visible_rows(cache,p,m,r):yield p,m,row
def candidates(data,cache,today,registry=None):
    # Prefer transaction-weighted parcels; keep two slots per ten for comparison origins/area classes.
    groups=defaultdict(set);exact_groups=defaultdict(set);addresses={};weights=Counter();district_targets=scoped_targets(data,cache)
    for p,records in district_targets.items():
        for n,dong in records:
            a=origin(n,cache)
            if a:addresses[a]=0 if p in cache.get("districts",{}) and any(fresh(r,today,m) for m,r in cache["districts"][p].get("months",{}).items()) else 3
            for model in n.get("models",[]):
                v=model.get("exclusiveArea")
                if isinstance(v,(int,float)) and v>0:
                    groups[p].add(int(v))
                    if a:exact_groups[p,dong].add(int(v))
    for p,m,r in rows_ready(cache,today,district_targets):
        a=address(p,r,cache)
        if a:
            weights[a]+=1
            priority=1 if int(r["area"]) in exact_groups[p,r["dong"]] else 2 if int(r["area"]) in groups[p] or r.get("historyStatus") else 4
            addresses[a]=min(addresses.get(a,4),priority)
    registry=registry or {}
    def pending(a):
        # Keep verified cache entries; never spend request slots on unresolved code or cooldown.
        if point(registry,a):return False
        if cache.get("locationIndex") and not loc.query(cache["locationIndex"],a):return False
        try:age=(today-dt.date.fromisoformat(registry.get(a,{}).get("checked",""))).days
        except ValueError:age=999
        return not 0<=age<2
    ordered=[sorted((a for a,v in addresses.items() if v==i and pending(a)),key=lambda a:(-weights[a],a)) for i in range(5)]
    from collections import deque
    ordered=[deque(a) for a in ordered]
    volume=deque(sorted((a for a in weights if pending(a)),key=lambda a:(-weights[a],a)))
    result=[];seen=set()
    while any(ordered) or volume:
        for queue in (volume,volume,volume,volume,ordered[0],volume,volume,volume,volume,ordered[1]):
            while queue and queue[0] in seen:queue.popleft()
            if queue:
                a=queue.popleft();seen.add(a);result.append(a)
        if not volume:
            for queue in ordered[2:]:
                while queue:
                    a=queue.popleft()
                    if a not in seen:seen.add(a);result.append(a)
    return result
def point(registry,a):
    r=registry.get(a,{})
    if r.get("status")!="matched" or r.get("address")!=a or r.get("source")!="naver-geocoder" or r.get("matchedAddress")!=a:return None
    lat,lng=r.get("lat"),r.get("lng")
    if not isinstance(lat,(int,float)) or not isinstance(lng,(int,float)) or not 33<=lat<39 or not 124<lng<132:return None
    return lat,lng
def coordinate_quality(data,cache,registry,today):
    total=located=addressable=0;weights=Counter()
    for p,m,row in rows_ready(cache,today,scoped_targets(data,cache)):
        total+=1;a=address(p,row,cache)
        if a:
            addressable+=1;weights[a]+=1
            if point(registry,a):located+=1
    return {"validTrades":total,"addressableTrades":addressable,"locatedTrades":located,"uniqueParcelAddresses":len(weights),"locatedParcelAddresses":sum(bool(point(registry,a)) for a in weights)}
def km(a,b):
    x,y=map(math.radians,a);u,v=map(math.radians,b);h=math.sin((x-u)/2)**2+math.cos(x)*math.cos(u)*math.sin((y-v)/2)**2
    return 6371*2*math.asin(min(1,math.sqrt(h)))
def coordinate_verification(registry,a):
    if not point(registry,a):return "unverified"
    r=registry[a]
    if r.get("validation")=="official-dual-code-forward-reverse" and r.get("officialLegalCode")==r.get("reverseLegalCode") and r.get("reverseLot"):return "forward-reverse"
    if r.get("validation")=="official-alias-forward":return "official-alias"
    return "forward-only"
def price_distribution(rows):
    # Inclusive linear interpolation (type 7); small groups do not expose ranges.
    prices=sorted(r["price"] for r in rows)
    if len(prices)<5:return None
    q1,_,q3=statistics.quantiles(prices,n=4,method="inclusive")
    low,high=prices[0],prices[-1]
    # At most nine readable half-open price bins, aligned to 5,000만원.
    step=max(5000,math.ceil((high-low+1)/8/5000)*5000)
    start=math.floor(low/step)*step
    bins=[{"lower":x,"upper":x+step,"count":0} for x in range(start,math.floor(high/step)*step+1,step)]
    for price in prices:bins[math.floor((price-start)/step)]["count"]+=1
    return {"minPrice":low,"q1":q1,"q3":q3,"maxPrice":high,"histogram":bins}
def segment_summary(rows):
    return {"count":len(rows),"medianPrice":statistics.median(r["price"] for r in rows) if len(rows)>=3 else None}
def breakdown(rows,radius):
    years=defaultdict(list)
    for r in rows:years[r["buildYear"]].append(r)
    bands=[]
    previous=0
    for upper in (1,3,5):
        if upper>radius:break
        group=[r for r in rows if (previous<r["distanceKm"] or previous==0 and r["distanceKm"]==0) and r["distanceKm"]<=upper]
        bands.append({"fromKm":previous,"toKm":upper,**segment_summary(group)})
        previous=upper
    return {"distribution":price_distribution(rows),"buildYears":[{"year":y,**segment_summary(ys)} for y,ys in sorted(years.items(),reverse=True)],"distanceBands":bands}
def price_cells(rows):
    # Joint buckets contain only public aggregate counts; no transaction identifiers.
    cells=defaultdict(Counter)
    for r in rows:
        band=next(k for k in (1,3,5) if r["distanceKm"]<=k)
        cells[(r["buildYear"],band)][r["price"]]+=1
    return [{"year":year,"band":band,"prices":[[price,count] for price,count in sorted(freq.items())]} for (year,band),freq in sorted(cells.items())]
def summarise(rows,months,radius=5):
    # Missing months and sparse samples are gaps, not zero-price observations.
    latest=sorted(rows,key=lambda r:r["contractDate"],reverse=True)
    distances=[r["distanceKm"] for r in rows if "distanceKm" in r]
    validation=Counter(r.get("coordinateVerification","unverified") for r in rows)
    return {"count":len(rows),"medianPrice":statistics.median(r["price"] for r in rows) if len(rows)>=3 else None,
      "parcelCount":len({r["locationId"] for r in rows if "locationId" in r}),
      "distanceKm":{"min":min(distances),"median":statistics.median(distances),"max":max(distances)} if distances else None,
      "coordinateVerification":{k:validation[k] for k in ("forward-reverse","official-alias","forward-only","unverified")},
      **breakdown(rows,radius),"priceCells":price_cells(rows),"recent":latest[:10],"trend":[{"month":m,"count":len(rs),"medianPrice":statistics.median(r["price"] for r in rs) if len(rs)>=3 else None} for m in reversed(months) for rs in [[r for r in rows if r["contractDate"][:7].replace("-","")==m]]]}
def build(data,cache,registry,today):
    months=api.months_before(today,12);prefixes=scoped_targets(data,cache)
    index=defaultdict(list);all_count=0;located=0;district_counts=defaultdict(Counter)
    for p,m,r in rows_ready(cache,today,prefixes):
        all_count+=1;district_counts[p]["validTrades"]+=1;a=address(p,r,cache);pt=point(registry,a)
        if pt:
            located+=1;district_counts[p]["locatedTrades"]+=1
            index[int(r["area"])].append((p,a,pt,{**r,"coordinateVerification":coordinate_verification(registry,a)}))
    result={"schemaVersion":1,"generatedAt":today.isoformat(),"sourceUrl":api.SOURCE,"months":months,"scope":"verified-parcel-radius-sample","coverage":{"targetDistricts":len(prefixes),"freshMonths":sum(fresh(d.get("months",{}).get(m),today,m) for p,d in cache.get("districts",{}).items() if p in prefixes and p not in cache.get("codeConflicts",{}) for m in months if applicable(cache,p,m)),"totalMonths":sum(applicable(cache,p,m) for p in prefixes for m in months),"validTrades":all_count,"locatedTrades":located},"notices":{}}
    def coverage_for(p):
        records=cache.get("districts",{}).get(p,{}).get("months",{})
        scope=[m for m in months if applicable(cache,p,m)]
        valid=p not in cache.get("codeConflicts",{})
        return {"district":p,"totalMonths":len(scope),"readyMonths":sum(ready_record(records.get(m)) for m in scope) if valid else 0,
                "freshMonths":sum(fresh(records.get(m),today,m) for m in scope) if valid else 0,
                "validTrades":district_counts[p]["validTrades"],"locatedTrades":district_counts[p]["locatedTrades"]}
    coverage_by_district={p:coverage_for(p) for p in prefixes}
    result["coverage"]["readyMonths"]=sum(x["readyMonths"] for x in coverage_by_district.values())
    result["sourceUrls"]=sorted({r.get("sourceUrl") for p,d in cache.get("districts",{}).items() if p in prefixes for m,r in d.get("months",{}).items() if m in months and applicable(cache,p,m) and fresh(r,today,m) and r.get("sourceUrl") in (api.SOURCE,api.BASIC)})
    for p,records in prefixes.items():
        for n,dong in records:
            a=origin(n,cache);pt=point(registry,a)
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
                groups[str(g)]={str(radius):summarise([r for r in rows if r["distanceKm"]<=radius],months,radius) for radius in (1,3,5)}
            if groups:result["notices"][n["id"]]={"originAddress":a,"reportedOriginAddress":re.sub(r"번지$","",n.get("address","").strip()).strip(),"originVerification":coordinate_verification(registry,a),"districtCoverage":coverage_by_district[p],"groups":groups}
    return result
def status_report(data,cache,registry,today,codes):
    months=api.months_before(today,12);prefixes=targets(data);districts=[]
    for p in scoped_targets(data,cache):
        if p not in {cache.get("aliases",{}).get(q,q) for q in prefixes}:prefixes[p]=[]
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
            rows=list(visible_rows(cache,p,m,r)) if state in ("fresh","stale") else []
            count=len(rows);located=sum(bool(point(registry,address(p,row,cache))) for row in rows)
            counts=r.get("counts",{}) if r else {}
            details.append({"month":m,"legalPeriod":legal_applicable(cache,p,m),"apiHistoricalVerified":bool(historical_probe(cache,p,m)),"historyAudit":r.get("historyAudit") if r else None,"excludedFromComparison":len(r.get("rows",[]))-count if r and state in ("fresh","stale") else 0,"state":state,"checked":r.get("checked") if r else None,"validTrades":count,"locatedTrades":located,"cancelledExcluded":counts.get("cancelled",0) if state in ("fresh","stale") else None,"cancellationUnknown":counts.get("cancellation-unknown",0) if state in ("fresh","stale") else None,"lastAttempt":attempt.get("date"),"attemptStatus":attempt.get("status"),"error":attempt.get("reason"),"retryAfter":attempt.get("retryAfter"),"refreshCount":r.get("refreshCount",0) if r else 0})
        # Keep historical month details for audit. Only fresh rows participate
        # in the published comparison and coordinate totals.
        current=[m for m in details if m["state"]=="fresh"]
        districts.append({"name":label,"legalPeriod":cache.get("periods",{}).get(p,{}),
            "scopeOnly":not bool(prefixes[label]),"canonicalName":p,"duplicate":duplicate,
            "code":None if code_status=="conflict" else code,"codeStatus":code_status,
            "collectedMonths":sum(m["state"] in ("fresh","stale") for m in details),
            "freshMonths":len(current),"validTrades":sum(m["validTrades"] for m in current),
            "locatedTrades":sum(m["locatedTrades"] for m in current),"months":details})
    summary={"districts":len(districts),"targetMonths":len(districts)*12,"collectedMonths":sum(d["collectedMonths"] for d in districts),"freshMonths":sum(d["freshMonths"] for d in districts),"fileVerifiedDistricts":sum(d["codeStatus"] in ("both","mois","molit","historical") for d in districts),"dualVerifiedDistricts":sum(d["codeStatus"]=="both" for d in districts),"conflicts":sum(d["codeStatus"]=="conflict" for d in districts),"validTrades":sum(d["validTrades"] for d in districts if not d["duplicate"]),"locatedTrades":sum(d["locatedTrades"] for d in districts if not d["duplicate"]),"cancelledExcluded":sum(m["cancelledExcluded"] or 0 for d in districts if not d["duplicate"] for m in d["months"]),"cancellationUnknown":sum(m["cancellationUnknown"] or 0 for d in districts if not d["duplicate"] for m in d["months"])}
    summary.update({"historicalDistricts":sum(d["codeStatus"]=="historical" for d in districts),
       "uniqueFreshMonths":sum(d["freshMonths"] for d in districts if not d["duplicate"]),
       "uniqueDistricts":len(seen),"notApplicableMonths":sum(m["state"]=="not-applicable" for d in districts for m in d["months"]),
       "uniqueApplicableMonths":sum(m["state"]!="not-applicable" for d in districts if not d["duplicate"] for m in d["months"]),
       "uniqueCollectedMonths":sum(d["collectedMonths"] for d in districts if not d["duplicate"]),"refreshedMonths":sum(bool(m["refreshCount"]) for d in districts if not d["duplicate"] for m in d["months"] if m["state"] in ("fresh","stale")),"lastRefresh":cache.get("lastRefresh")})
    sources=[{"url":url,"checked":s.get("checked"),"sha256":s.get("sha256"),"codeCount":len(s.get("codes",{}))} for url,s in codes.get("sources",{}).items()]
    return {"schemaVersion":1,"generatedAt":today.isoformat(),"months":months,"summary":summary,"coordinateQuality":coordinate_quality(data,cache,registry,today),"districts":districts,"codeSources":sources,"codeErrors":codes.get("errors",{}),"scopeProbes":list(cache.get("scopeProbes",{}).values()),"historyCrosswalkSummary":{p:{"mapped":len(h["dongMap"]),"unresolved":len(h["unresolved"]),"effectiveFrom":h["effectiveFrom"],"effectiveDate":h.get("effectiveDate")} for p,h in cache.get("historyCrosswalk",{}).items()}}
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["collect","build","status","locations"]);p.add_argument("notices");p.add_argument("cache");p.add_argument("registry");p.add_argument("out");p.add_argument("--district-codes");p.add_argument("--limit",type=int,default=48);p.add_argument("--seconds",type=int,default=240);p.add_argument("--probe-budget",type=int,default=36);p.add_argument("--minimum-cache",type=int,default=0);p.add_argument("--refresh-sweep");p.add_argument("--quota-day");p.add_argument("--code-evidence");a=p.parse_args()
    if not 1<=a.limit<=120 or not 1<=a.seconds<=600 or not 0<=a.probe_budget<=36 or a.minimum_cache<0:raise SystemExit("invalid budget")
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date();data=read(a.notices,{});cache=read(a.cache,{})
    if a.mode=="collect":
        original=api.urllib.request.urlopen;calls=0;probing=False
        if sum(ready_record(r) for d in cache.get("districts",{}).values() for r in d.get("months",{}).values())<a.minimum_cache:
            raise SystemExit("Existing monthly cache missing or incomplete; refusing to reset it")
        def bounded(*args,**kwargs):
            nonlocal calls
            if a.quota_day and dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date().isoformat()!=a.quota_day:raise ValueError("request-budget-exhausted")
            if calls>=120:raise ValueError("request-budget-exhausted")
            if probing and calls>=a.probe_budget:raise ValueError("probe-budget-exhausted")
            calls+=1;return original(*args,**kwargs)
        api.urllib.request.urlopen=bounded
        codes=read(a.district_codes,{}) if a.district_codes else {}
        official_codes=codes.get("codes",{}) if codes.get("sourceUrl")=="https://www.code.go.kr/stdcode/regCodeL.do" else {}
        key=os.getenv("RTMS_SERVICE_KEY") or os.getenv("DATA_GO_KR_SERVICE_KEY")
        if codes:
            for k in ("aliases","periods","historyCrosswalk"):cache[k]=codes.get(k,{})
        check=preflight(cache,codes,today,key)
        print("TRADE_PREFLIGHT",json.dumps(check,ensure_ascii=False),flush=True)
        probing=True
        probe=scope_probes(cache,codes,today,key,checkpoint=lambda c:write(a.cache,c)) if a.probe_budget and check["status"]=="ready" else {"attempted":0,"results":list(cache.get("scopeProbes",{}).values())}
        probe["httpCalls"]=calls;write(str(a.out)+".scope.json",probe);write(a.cache,cache)
        print("SCOPE_PROBES",json.dumps(probe,ensure_ascii=False),flush=True)
        probing=False
        audit=collect(data,cache,today,None if check["status"]!="ready" or probe.get("stopReason") not in (None,"probe-budget-exhausted","probe-time-budget","probe-consecutive-errors") else key,os.getenv("MOIS_SERVICE_KEY"),a.limit,a.seconds,official_codes,codes.get("conflicts",{}),codes,lambda c:write(a.cache,c),a.refresh_sweep)
        audit["httpCalls"]=calls;audit["scopeProbeCalls"]=probe["httpCalls"]
        if check["status"]!="ready":audit["stopReason"]="preflight-"+check.get("error",check["status"])
        elif probe.get("stopReason") not in (None,"probe-budget-exhausted","probe-time-budget","probe-consecutive-errors"):audit["stopReason"]=probe["stopReason"]
        audit["preflight"]=check;audit["networkDiagnostics"]=dict(api.REQUEST_DIAGNOSTICS)
        registry=read(a.registry,{})
        audit["coordinatesBeforeGeocode"]=coordinate_quality(data,cache,registry,today)
        write(a.cache,cache);write(a.out,audit);write(str(a.out)+".addresses.json",candidates(data,cache,today,registry));print("HISTORY_AUDIT",json.dumps(audit,ensure_ascii=False))
    elif a.mode=="locations":
        registry=read(a.registry,{});before=coordinate_quality(data,cache,registry,today)
        codes=read(a.district_codes,{});e=Path(a.code_evidence)
        spec=importlib.util.spec_from_file_location("district_codes",Path(__file__).with_name("trade-district-codes.py"))
        code=importlib.util.module_from_spec(spec);spec.loader.exec_module(code)
        idx=loc.index((e/"mois-official-original.bin").read_bytes(),(e/"molit-official-original.bin").read_bytes(),codes,code.decode)
        if len(idx)<1000:raise ValueError("incomplete official legal-locality index")
        cache["locationIndex"]=idx;reuse=loc.migrate(registry,idx)
        after=coordinate_quality(data,cache,registry,today)
        if after["locatedTrades"]<before["locatedTrades"]:raise ValueError("coordinate coverage regressed during normalization")
        pending=candidates(data,cache,today,registry)
        write(a.cache,cache);write(a.registry,registry);write(a.out,pending)
        write(str(a.out)+".index.json",idx)
        report={"before":before,"normalized":after,"officialLocalities":len(idx),"candidateCount":len(pending),**reuse}
        write(str(a.out)+".quality.json",report);print("LOCATION_NORMALIZATION",json.dumps(report,ensure_ascii=False))
    elif a.mode=="build":
        registry=read(a.registry,{})
        result=build(data,cache,registry,today);write(a.out,result);print("RADIUS_COVERAGE",json.dumps(result["coverage"],ensure_ascii=False))
        print("COORDINATE_QUALITY",json.dumps(coordinate_quality(data,cache,registry,today),ensure_ascii=False))
    else:
        result=status_report(data,cache,read(a.registry,{}),today,read(a.district_codes,{}) if a.district_codes else {});write(a.out,result);print("TRADE_STATUS",json.dumps(result["summary"],ensure_ascii=False))
if __name__=="__main__":main()
