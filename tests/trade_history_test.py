import datetime as dt, importlib.util, unittest
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("history",Path(__file__).resolve().parents[1]/"scripts/trade-history.py")
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
geo_spec=importlib.util.spec_from_file_location("geo",Path(__file__).resolve().parents[1]/"scripts/trade-geocode.py")
geo=importlib.util.module_from_spec(geo_spec);geo_spec.loader.exec_module(geo)
code_spec=importlib.util.spec_from_file_location("codes",Path(__file__).resolve().parents[1]/"scripts/trade-district-codes.py")
codes=importlib.util.module_from_spec(code_spec);code_spec.loader.exec_module(codes)
today=dt.date(2026,12,23);prefix="서울특별시 서초구";a=prefix+" 반포동 10";b=prefix+" 반포동 11"
n={"id":"a","title":"신규","address":a,"models":[{"exclusiveArea":84.9}]}
def row(price=50000):return {"apartment":"기존","dong":"반포동","parcel":"11","area":84.9,"price":price,"floor":3,"contractDate":"2026-11-15","buildYear":2020,"tradeType":"중개거래"}
def record(rows,checked="2026-12-23"):return {"status":"ready","checked":checked,"rows":rows,"counts":{}}
def point(address,lat=37.5):return {"status":"matched","address":address,"matchedAddress":address,"source":"naver-geocoder","lat":lat,"lng":127}
class Test(unittest.TestCase):
 def test_distribution_year_and_disjoint_distance_bands(self):
    rows=[{**row(price),"distanceKm":distance,"buildYear":year,"locationId":str(i)} for i,(price,distance,year) in enumerate([(10000,0,2010),(20000,1,2010),(30000,1,2010),(40000,1.01,2020),(50000,3,2020),(60000,3.01,2021),(70000,5,2021)])]
    r=h.summarise(rows,["202611"],5)
    self.assertEqual((r["distribution"]["q1"],r["medianPrice"],r["distribution"]["q3"]),(25000,40000,55000))
    self.assertEqual(sum(b["count"] for b in r["distribution"]["histogram"]),7)
    self.assertEqual([x["count"] for x in r["distanceBands"]],[3,2,2])
    self.assertEqual(r["priceCells"],[{"year":2010,"band":1,"prices":[[10000,1],[20000,1],[30000,1]]},{"year":2020,"band":3,"prices":[[40000,1],[50000,1]]},{"year":2021,"band":5,"prices":[[60000,1],[70000,1]]}])
    self.assertEqual([x["medianPrice"] for x in r["distanceBands"]],[20000,None,None])
    self.assertEqual([x["year"] for x in r["buildYears"]],[2021,2020,2010])
    self.assertEqual(r["buildYears"][-1]["medianPrice"],20000)
    self.assertIsNone(h.price_distribution(rows[:4]))
    identical=[{**rows[0],"price":10000} for _ in range(5)]
    d=h.price_distribution(identical);self.assertEqual(d["q1"],10000);self.assertEqual(d["histogram"],[{"lower":10000,"upper":15000,"count":5}])
    self.assertEqual(h.breakdown([],1),{"distribution":None,"buildYears":[],"distanceBands":[{"fromKm":0,"toKm":1,"count":0,"medianPrice":None}]})
 def test_radius_and_gaps(self):
    cache={"districts":{prefix:{"months":{"202611":record([row(40000),row(),row(60000)]),"202610":record([row()],checked="2026-10-01")}}}}
    result=h.build({"notices":[n]},cache,{a:point(a),b:point(b,37.52)},today)
    r=result["notices"]["a"]["groups"]["84"]
    self.assertEqual(r["1"]["count"],0);self.assertEqual(r["3"]["medianPrice"],50000);self.assertEqual(r["5"]["count"],3)
    self.assertEqual(r["3"]["parcelCount"],1);self.assertEqual(r["3"]["coordinateVerification"]["forward-only"],3)
    self.assertLessEqual(r["3"]["distanceKm"]["min"],r["3"]["distanceKm"]["max"])
    self.assertEqual(result["notices"]["a"]["originVerification"],"forward-only")
    self.assertEqual(result["notices"]["a"]["districtCoverage"]["readyMonths"],2)
    self.assertEqual(len(r["3"]["trend"]),12);self.assertIsNone(r["3"]["trend"][-2]["medianPrice"])
    self.assertEqual(h.build({"notices":[n]},cache,{a:point(a)},today)["notices"]["a"]["groups"]["84"]["5"]["count"],0)
 def test_refresh_replaces_cancelled_and_failure_preserves(self):
    cache={"districts":{prefix:{"months":{"202611":record([row()],checked="2026-12-01")}}}}
    with patch.object(h,"plan",return_value=[(prefix,"202611")]),patch.object(h.api,"fetch_month",return_value=[]),patch.object(h.time,"sleep"):
      h.collect({"notices":[n]},cache,today,"key","",1)
    self.assertEqual(cache["districts"][prefix]["months"]["202611"]["rows"],[])
    with patch.object(h,"plan",return_value=[(prefix,"202611")]),patch.object(h.api,"fetch_month",side_effect=ValueError("network-or-format")),patch.object(h.time,"sleep"):
      h.collect({"notices":[n]},cache,today,"key","",1)
    self.assertEqual(cache["districts"][prefix]["months"]["202611"]["checked"],"2026-12-23")
 def test_exact_geocoding(self):
    raw={"jibunAddress":b+" 기존아파트","x":"127","y":"37.5"}
    self.assertEqual(geo.result(b,[raw])["status"],"matched")
    self.assertEqual(geo.result(b,[{**raw,"jibunAddress":b+"0"}])["status"],"not-found")
    self.assertEqual(geo.result(b,[{**raw,"jibunAddress":b+" 외 2필지"}])["status"],"not-found")
    self.assertEqual(geo.result(b,[raw,{**raw,"x":"127.01"}])["status"],"ambiguous")
 def test_official_active_code_file(self):
    raw="법정동코드\t법정동명\t폐지여부\n1165000000\t서울특별시 서초구\t존재\n4111000000\t경기도 수원시 장안구\t폐지\n1165010100\t서울특별시 서초구 방배동\t존재\n".encode("cp949")
    self.assertEqual(codes.parse(raw),{prefix:"11650"})
 def test_code_block_does_not_stop_known_district_refresh(self):
    unknown={"id":"b","title":"분양","address":"경기도 시흥시 은행동 11","models":[]}
    cache={}
    with patch.object(h,"plan",side_effect=[[( "경기도 시흥시","202611"),(prefix,"202611")],[(prefix,"202611")]]),patch.object(h.api,"resolve_code",side_effect=ValueError("http-403")),patch.object(h.api,"fetch_month",return_value=[]),patch.object(h.time,"sleep"):
      audit=h.collect({"notices":[n,unknown]},cache,today,"key","",2)
    self.assertEqual(audit["freshMonths"],1);self.assertEqual(audit["attempted"][0]["error"],"district-code-http-403")
 def test_molit_and_conflicts(self):
    raw="법정동코드,시도명,시군구명,읍면동명,리명\n1165000000,서울특별시,서초구,,\n1165010100,서울특별시,서초구,방배동,\n".encode()
    self.assertEqual(codes.parse(raw,codes.MOLIT),{prefix:"11650"})
    a={codes.SOURCE:{"codes":{prefix:"11650"}},codes.MOLIT:{"codes":{prefix:"11651"}}}
    matched,prov,conflicts=codes.reconcile(a)
    self.assertNotIn(prefix,matched);self.assertIn(prefix,conflicts)
    a[codes.MOLIT]["codes"][prefix]="11650"
    self.assertEqual(codes.reconcile(a)[1][prefix],"both")
 def test_status_counts_and_cache_preservation(self):
    cache={"districts":{prefix:{"code":"11650","months":{"202611":record([row()]),"202610":record([],checked="2026-10-01"),"202401":record([row()])}}}}
    report=h.status_report({"notices":[n]},cache,{b:point(b)},today,{"codes":{prefix:"11650"},"provenance":{prefix:"both"}})
    self.assertEqual(report["summary"]["collectedMonths"],2);self.assertEqual(report["summary"]["freshMonths"],1)
    self.assertEqual(report["summary"]["locatedTrades"],1);self.assertEqual(report["summary"]["dualVerifiedDistricts"],1)
    self.assertEqual(report["districts"][0]["months"][2]["state"],"missing")
    h.collect({"notices":[n]},cache,today,None,None)
    self.assertIn("202401",cache["districts"][prefix]["months"])
 def test_administrative_transition_and_alias(self):
    city="경기도 화성시 만세구";alias="경기도 화성특례시 만세구";old="인천광역시 서구";new="인천광역시 검단구"
    raw="법정동코드\t법정동명\t폐지여부\n2826000000\t인천광역시 서구\t폐지\n".encode("cp949")
    self.assertEqual(codes.retired_codes(raw),{old:"28260"})
    sources={codes.SOURCE:{"codes":{city:"41591",new:"28290","세종특별자치시":"36110"},"retired":{old:"28260"}},codes.MOLIT:{"codes":{"경기도 화성시만세구":"41591",new:"28290","세종특별자치시 세종시":"36110","세종특별자치시":"36000"}}}
    matched,prov,conflicts=codes.reconcile(sources)
    self.assertEqual(len(conflicts),0);self.assertEqual(prov[city],"both");self.assertEqual(matched["세종특별자치시"],"36110")
    aliases,periods,historical=codes.transitions(matched,prov,sources)
    self.assertEqual(aliases[alias],city)
    cache={"aliases":aliases,"periods":periods,"districts":{old:{"code":"28260","months":{"202611":record([row()]),"202606":record([row()])}}}}
    prefixes={old:[1],new:[1],city:[1]}
    self.assertNotIn((old,"202611"),h.plan(cache,prefixes,["202611","202606","202601"],today,99))
    self.assertNotIn((new,"202606"),h.plan(cache,prefixes,["202611","202606","202601"],today,99))
    self.assertNotIn((city,"202601"),h.plan(cache,prefixes,["202611","202606","202601"],today,99))
    self.assertEqual([m for p,m,r in h.rows_ready(cache,today)],["202606"])
    self.assertIn("202611",cache["districts"][old]["months"])
    notices={"notices":[{**n,"address":p+" 반포동 10"} for p in (city,alias,old,new)]}
    report=h.status_report(notices,cache,{},today,{"codes":matched,"provenance":prov,"historical":historical})
    self.assertEqual(report["summary"]["districts"],4);self.assertEqual(report["summary"]["uniqueDistricts"],3)
    self.assertEqual(report["summary"]["fileVerifiedDistricts"],4)
 def test_historical_query_and_source_selection(self):
    old="경기도 화성시";new="경기도 화성시 동탄구";sibling="경기도 화성시 병점구";month="202601"
    raw=("법정동코드\t법정동명\t폐지여부\n4159010100\t경기도 화성시 능동\t폐지\n"
         "4159710100\t경기도 화성시 동탄구 능동\t존재\n4159510300\t경기도 화성시 병점구 능동\t존재\n"
         "4159711100\t경기도 화성시 동탄구 여울동\t존재\n").encode("cp949")
    periods={old:{"through":month},new:{"from":"202602"},sibling:{"from":"202602"}}
    cross=codes.history_crosswalk(raw,{old:"41590",new:"41597",sibling:"41595"},{new:"both",sibling:"both"},periods,{})
    self.assertEqual(cross[new]["unresolved"],["여울동"])
    self.assertEqual(cross[new]["dongMap"]["능동"]["oldCode"],"4159010100")
    def probe(code):return {"status":"ready","responseScope":"matched","rows":2,"returnedCodes":{code:2},"returnedMonths":{month:2}}
    r={**row(),"dong":"능동","contractDate":"2026-01-15"}
    old_r=record([r,r]);new_r={**record([r,r]),"historyAudit":{"rawRows":2,"unmappedValid":0}}
    cache={"periods":periods,"historyCrosswalk":cross,"scopeProbes":{new+"|"+month:probe("41597"),sibling+"|"+month:probe("41595")},"districts":{old:{"months":{month:old_r}},new:{"months":{month:new_r}}}}
    self.assertFalse(h.legal_applicable(cache,new,month));self.assertTrue(h.applicable(cache,new,month));self.assertFalse(h.applicable(cache,new,"202512"))
    self.assertEqual(len(list(h.visible_rows(cache,old,month,old_r))),2)
    self.assertEqual(len(list(h.visible_rows(cache,new,month,new_r))),0)
    cache["districts"][sibling]={"months":{month:new_r}}
    self.assertEqual(len(list(h.visible_rows(cache,old,month,old_r))),0)
    self.assertEqual(len(list(h.visible_rows(cache,new,month,new_r))),2)
    self.assertEqual(list(h.visible_rows(cache,new,month,new_r))[0]["legalDistrictAtContract"],old)
    self.assertEqual(len(old_r["rows"]),2)
    self.assertEqual(list(h.visible_rows(cache,new,month,record([{**r,"dong":"여울동"}]))),[])
    cache["scopeProbes"][new+"|"+month]["returnedMonths"]={"202602":2}
    self.assertFalse(h.applicable(cache,new,month))
 def test_explicit_osandong_rename_and_stage9_refresh(self):
    old="경기도 화성시";new="경기도 화성시 동탄구";m="202601"
    raw=("법정동코드\t법정동명\t폐지여부\n4159012900\t경기도 화성시 오산동\t폐지\n"
         "4159710400\t경기도 화성시 동탄구 오산동\t폐지\n4159711500\t경기도 화성시 동탄구 여울동\t존재\n").encode("cp949")
    periods={old:{"through":m},new:{"from":"202602"}}
    cross=codes.history_crosswalk(raw,{old:"41590",new:"41597"},{new:"both"},periods,{})
    self.assertEqual(cross[new]["unresolved"],[])
    self.assertEqual(cross[new]["dongMap"]["여울동"]["oldCode"],"4159012900")
    bad=raw.replace(b"4159710400",b"4159710900")
    self.assertEqual(codes.history_crosswalk(bad,{old:"41590",new:"41597"},{new:"both"},periods,{})[new]["unresolved"],["여울동"])
    r={**row(),"dong":"여울동","contractDate":"2026-01-15"}
    prior={**r,"dong":"오산동"}
    historic={**record([r,prior]),"historyAudit":{"rawRows":2,"unmappedRaw":2,"unmappedValid":2}}
    recent={**record([row()]),"counts":{"cancelled":9}}
    c={"periods":periods,"historyCrosswalk":cross,"lastSampleRefresh":today.isoformat(),"scopeProbes":{new+"|"+m:{"status":"ready","responseScope":"matched","rows":2,"returnedCodes":{"41597":2},"returnedMonths":{m:2}}},"districts":{new:{"months":{m:historic,"202611":recent}}}}
    self.assertTrue(h.historical_mapping(c,new,m,prior))
    self.assertTrue(h.historical_mapping(c,new,m,r))
    self.assertEqual(h.normalized_rename(c,new,"202602",prior)["legalDongCodeAtContract"],"4159710400")
    self.assertEqual(h.normalized_rename(c,new,"202603",prior)["legalDongCodeAtContract"],"4159711500")
    self.assertEqual(h.normalized_rename(c,new,m,r)["legalDongCodeAtContract"],"4159012900")
    self.assertEqual(h.address(new,h.normalized_rename(c,new,m,prior)),new+" 여울동 11")
    self.assertEqual(prior["dong"],"오산동")
    q=h.plan(c,{new:[1]},["202611",m,"202610","202609"],today,8)
    self.assertIn((new,m),q);self.assertIn((new,"202611"),q)
    # Old source retained until the new snapshot has been validated.
    c["districts"][old]={"months":{m:record([prior])}}
    self.assertEqual(list(h.visible_rows(c,new,m,historic)),[])
    historic["historyAudit"]["unmappedValid"]=0
    self.assertEqual(len(list(h.visible_rows(c,new,m,historic))),2)
    self.assertEqual(list(h.visible_rows(c,old,m,c["districts"][old]["months"][m])),[])
 def test_backfill_refresh_cooldown_and_checkpoint(self):
    cache={"districts":{prefix:{"code":"11650","months":{"202611":record([row()],checked="2026-12-01"),"202610":record([row()],checked="2026-12-01")}}}}
    months=h.api.months_before(today,12);queue=h.plan(cache,{prefix:[n]},months,today,8)
    self.assertEqual(sum(m in ("202611","202610") for p,m in queue),2)
    self.assertEqual(len(queue),8)
    d=cache["districts"][prefix];h.set_attempt(d,"202609",today,"error","network-or-format")
    self.assertFalse(h.retry_allowed(cache,prefix,"202609"))
    self.assertNotIn((prefix,"202609"),h.plan(cache,{prefix:[n]},months,today,12))
    self.assertTrue(h.retry_allowed(cache,prefix,"202609",d["attemptStatus"]["202609"]["retryAfter"]))
    checkpoint=[]
    with patch.object(h.api,"fetch_month",return_value=[]),patch.object(h.time,"sleep"):
      audit=h.collect({"notices":[n]},cache,today,"key","",8,checkpoint=lambda c:checkpoint.append(c["sequence"]))
    self.assertEqual(audit["before"]["collected"],2);self.assertEqual(audit["after"]["collected"],8)
    self.assertEqual(sum(a["kind"]=="refresh" for a in audit["attempted"]),2)
    self.assertEqual(d["months"]["202611"]["refreshCount"],1);self.assertEqual(cache["lastRefresh"],today.isoformat())
    self.assertTrue(checkpoint)
 def test_due_refresh_retry_even_when_snapshot_fresh(self):
    # Stage 11 evidence: a fresh snapshot can have an earlier failed cancellation refresh.
    district="인천광역시 연수구";month="202611";missing="202602"
    cache={"districts":{district:{"months":{month:record([row()])},"attemptStatus":{
        month:{"status":"error","reason":"network-or-format","retryAfter":100},
        missing:{"status":"error","reason":"network-or-format","retryAfter":100}}}},
        "attempts":{district+"|"+missing:999}}
    months=h.api.months_before(today,12)
    with patch.object(h.time,"time",return_value=99):
      self.assertNotIn((district,month),h.plan(cache,{district:[n]},months,today,8,"sweep"))
      self.assertNotIn((district,missing),h.plan(cache,{district:[n]},months,today,8,"sweep"))
    with patch.object(h.time,"time",return_value=100):
      planned=h.plan(cache,{district:[n]},months,today,8,"sweep")
      self.assertEqual(planned[0],(district,month))
      self.assertEqual(planned[1],(district,missing))
      self.assertEqual(cache["districts"][district]["months"][month]["rows"],[row()])
 def test_wrong_code_response_and_auth_preserve_snapshot(self):
    import xml.etree.ElementTree as ET
    cache={"districts":{prefix:{"code":"11650","months":{"202611":record([row()],checked="2026-12-01")}}}}
    item=ET.fromstring("<item><sggCd>11110</sggCd><cdealType>O</cdealType></item>")
    with patch.object(h,"plan",return_value=[(prefix,"202611")]),patch.object(h.api,"fetch_month",return_value=[item]),patch.object(h.time,"sleep"):
      audit=h.collect({"notices":[n]},cache,today,"key","",1)
    self.assertEqual(audit["attempted"][0]["error"],"district-mismatch")
    self.assertEqual(cache["districts"][prefix]["months"]["202611"]["rows"],[row()])
    cache["districts"][prefix]["attemptStatus"].clear()
    with patch.object(h,"plan",return_value=[(prefix,"202611"),(prefix,"202610")]),patch.object(h.api,"fetch_month",side_effect=ValueError("http-429")),patch.object(h.time,"sleep"):
      audit=h.collect({"notices":[n]},cache,today,"key","",2)
    self.assertEqual(audit["stopReason"],"http-429");self.assertEqual(len(audit["attempted"]),1)
 def test_probe_isolation_and_cache(self):
    import xml.etree.ElementTree as ET
    old="인천광역시 서구";new="인천광역시 검단구"
    meta={"codes":{new:"28290"},"historical":{old:"28260"},"periods":{old:{"through":"202606"},new:{"from":"202607"}}}
    cache={"periods":meta["periods"],"districts":{old:{"months":{"202606":record([row()])}}}}
    def fetch(code,m,key,detail):
      return [ET.fromstring(f"<item><sggCd>{code}</sggCd><dealYear>{m[:4]}</dealYear><dealMonth>{m[4:]}</dealMonth><cdealType>O</cdealType></item>")]
    with patch.object(h.api,"fetch_month",side_effect=fetch) as call:
      probe=h.scope_probes(cache,meta,today,"key")
      self.assertEqual(probe["attempted"],4);self.assertEqual(call.call_count,4)
      self.assertEqual(sum(not r["withinEffectivePeriod"] and r["responseScope"]=="matched" for r in probe["results"]),2)
      self.assertEqual(h.scope_probes(cache,meta,today,"key")["attempted"],0)
    self.assertNotIn(new,cache["districts"]);self.assertEqual(len(cache["districts"][old]["months"]),1)
 def test_probe_stops_two_failures_and_preflight(self):
    old="인천광역시 서구";new="인천광역시 검단구"
    meta={"codes":{prefix:"11650",new:"28290"},"historical":{old:"28260"},"periods":{old:{"through":"202606"},new:{"from":"202607"}}}
    cache={"periods":meta["periods"]}
    with patch.object(h.api,"fetch_month",side_effect=ValueError("network-or-format")) as fetch:
      self.assertEqual(h.preflight(cache,meta,today,"key")["status"],"error")
      self.assertEqual(fetch.call_count,1)
      probe=h.scope_probes(cache,meta,today,"key")
      self.assertEqual(probe["stopReason"],"probe-consecutive-errors");self.assertEqual(probe["attempted"],2)
    self.assertEqual(h.api.network_reason(TimeoutError()),"timeout")
    with patch.object(h.api,"fetch_month",return_value=[]):
      self.assertEqual(h.preflight(cache,meta,today,"key")["status"],"ready")
 def test_coordinate_priority_weights(self):
    cache={"districts":{prefix:{"months":{"202611":record([{**row(),"parcel":"12"}]*5+[{**row(),"parcel":"11"}])}}}}
    candidates=h.candidates({"notices":[n]},cache,today)
    self.assertLess(candidates.index(prefix+" 반포동 12"),candidates.index(b))
 def test_stage10_rotation_and_coordinate_gain(self):
    q="경기도 광명시";m="202611";m2="202610"
    high={**record([row()]),"counts":{"cancelled":20},"refreshCount":1}
    low={**record([row()]),"counts":{"cancelled":7}}
    c={"lastStage9Refresh":today.isoformat(),"lastSampleRefresh":today.isoformat(),"districts":{prefix:{"months":{m:high,m2:low}},q:{"months":{m:low}}}}
    months=[m,m2,"202609","202608","202607","202606"]
    planned=h.plan(c,{prefix:[n],q:[n]},months,today,8,"stage10")
    self.assertEqual(set(planned[:2]),{(prefix,m2),(q,m)})
    c["refreshSweeps"]={"stage10":[prefix+"|"+m2,q+"|"+m]}
    self.assertNotIn((prefix,m2),h.plan(c,{prefix:[n],q:[n]},months,today,8,"stage10"))
    data={"notices":[n]}
    c={"districts":{prefix:{"months":{m:record([{**row(),"parcel":"12"}]*5+[row()])}}}}
    before=h.coordinate_quality(data,c,{},today)
    highaddr=prefix+" 반포동 12";reg={highaddr:{**point(highaddr),"checked":today.isoformat()}}
    after=h.coordinate_quality(data,c,reg,today)
    self.assertEqual(after["locatedTrades"]-before["locatedTrades"],5)
    self.assertNotIn(highaddr,h.candidates(data,c,today,reg))
    self.assertEqual(after["uniqueParcelAddresses"],2)
 def test_code_change_preserves_prior_ready_month(self):
    c={"districts":{prefix:{"code":"11650","months":{"202611":record([row()])}}}}
    with self.assertRaisesRegex(ValueError,"explicit migration"):
      h.collect({"notices":[n]},c,today,"key","",8,official_codes={prefix:"11680"})
    self.assertEqual(c["districts"][prefix]["months"]["202611"]["rows"],[row()])
 def test_rotation(self):
    p={prefix:[1],"경기도 광명시":[1]}
    cache={"attempts":{prefix+"|202611":1}}
    q=h.plan(cache,p,["202611","202610"],today,2)
    self.assertEqual(len(set(x[0] for x in q)),2);self.assertNotIn((prefix,"202611"),q)
    self.assertEqual(h.origin({**n,"address":a+" 외 2필지"}),"")
if __name__=="__main__":unittest.main()
