import unittest, importlib.util, datetime as dt, xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import patch
from http.client import IncompleteRead
from io import BytesIO
spec=importlib.util.spec_from_file_location("collect_trades",Path(__file__).resolve().parents[1]/"scripts/collect-trades.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def item(cancel="",year=2020,lot="12"):
    return ET.fromstring(f"<item><sggCd>11650</sggCd><umdNm>반포동</umdNm><aptNm>기존</aptNm><jibun>{lot}</jibun><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>15</dealDay><excluUseAr>84.9</excluUseAr><dealAmount>50,000</dealAmount><floor>3</floor><buildYear>{year}</buildYear><cdealType>{'O' if cancel else ''}</cdealType><cdealDay>{cancel}</cdealDay><dealingGbn>중개거래</dealingGbn></item>")
class Test(unittest.TestCase):
    def test_trade(self):
        today=dt.date(2026,12,23)
        row,status=m.parse_trade(item(),"11650","202611",today);self.assertEqual(status,"valid");self.assertEqual(row["price"],50000);self.assertEqual(row["floor"],3)
        self.assertEqual(m.parse_trade(item("26.12.01"),"11650","202611",today)[1],"cancelled")
        self.assertEqual(m.parse_trade(item(year=2026),"11650","202611",today)[1],"invalid-or-not-prior-build-year")
        unknown=item();unknown.remove(unknown.find("cdealType"));unknown.remove(unknown.find("cdealDay"));self.assertEqual(m.parse_trade(unknown,"11650","202611",today)[1],"cancellation-unknown")
    def test_locality(self):
        self.assertEqual(m.locality("경기도 부천시 오정구 고강동 293-2"),("경기도 부천시 오정구","고강동"))
        self.assertIsNone(m.locality("인천광역시 검단지구 공동주택용지 AB20-2BL"))
        self.assertEqual(m.months_before(dt.date(2026,1,1)),["202512","202511","202510"])
    def test_collection(self):
        n={"id":"a","title":"분양","address":"서울특별시 서초구 반포동 10","models":[{"exclusiveArea":84.9}]}
        with patch.object(m,"months_before",return_value=["202611"]),patch.object(m,"fetch_month",return_value=[item(),item(lot="10"),item("26.12.01")]),patch.object(m.time,"sleep"):
            out,a=m.collect({"notices":[n]},"secret","",dt.date(2026,12,23))
        self.assertEqual(out["groups"]["a|84"]["count"],1);self.assertEqual(out["districts"]["서울특별시 서초구"]["cancelledCount"],1)
        self.assertNotIn("secret",str(out)+str(a))
spec=importlib.util.spec_from_file_location("release",Path(__file__).resolve().parents[1]/"scripts/release-state.py")
release=importlib.util.module_from_spec(spec);spec.loader.exec_module(release)
h=release.history

class Recovery(unittest.TestCase):
    today=dt.date(2026,12,28)
    primary="서울특별시 서초구"
    second="서울특별시 성동구"
    def setUp(self):
        self.codes={"codes":{self.primary:"11650",self.second:"11200"}}
        self.months=h.api.months_before(self.today,12)
        self.stale={"status":"ready","checked":"2026-12-25","sourceUrl":h.api.SOURCE,
                    "rows":[m.parse_trade(item(),"11650","202611",self.today)[0]]}
        self.cache={"districts":{self.second:{"code":"11200","months":{"202611":self.stale}}}}
    def test_timeout_recovery_and_quota_stop(self):
        with patch.object(h.time,"sleep"),patch.object(h.api,"fetch_month",
            side_effect=[ValueError("network-or-format"),[]]) as call:
            result=h.preflight(self.cache,self.codes,self.today,"key")
            self.assertEqual(result["status"],"ready")
            self.assertTrue(result["retried"])
            self.assertEqual([c.args[0] for c in call.call_args_list],["11650","11200"])
        for failure in ("http-429","api-22","request-budget-exhausted","district-mismatch"):
            with patch.object(h.api,"fetch_month",side_effect=ValueError(failure)) as call:
                self.assertEqual(h.preflight(self.cache,self.codes,self.today,"key")["error"],failure)
                self.assertEqual(call.call_count,1)
    def test_partial_response_and_month_mismatch(self):
        with patch.object(m.time,"sleep"),patch.object(m.urllib.request,"urlopen",
            side_effect=[IncompleteRead(b"partial"),BytesIO(b"<response/>")]) as call:
            self.assertEqual(m.request("/fixture",{},"key").tag,"response")
            self.assertEqual(call.call_count,2)
        wrong=item()
        wrong.find("dealMonth").text="10"
        with patch.object(h.api,"fetch_month",return_value=[wrong]):
            self.assertEqual(h.preflight(self.cache,self.codes,self.today,"key")["error"],"district-mismatch")
    def test_fresh_comparisons_and_stale_inventory(self):
        p=self.primary
        addr=p+" 반포동 12"
        point={"status":"matched","address":addr,"matchedAddress":addr,"source":"naver-geocoder","lat":37.5,"lng":127}
        data={"notices":[{"id":"a","title":"신규","address":p+" 반포동 10","models":[{"exclusiveArea":84.9}]}]}
        fresh={**self.stale,"checked":self.today.isoformat()}
        cache={"districts":{p:{"code":"11650","months":{"202611":fresh,"202610":self.stale}}}}
        radius=h.build(data,cache,{addr:point},self.today)["coverage"]
        status=h.status_report(data,cache,{addr:point},self.today,self.codes)
        summary=status["summary"]
        self.assertEqual((summary["uniqueCollectedMonths"],summary["uniqueFreshMonths"]),(2,1))
        self.assertEqual(status["districts"][0]["months"][1]["validTrades"],1)
        for field in ("validTrades","locatedTrades"):
            self.assertEqual(radius[field],1)
            self.assertEqual(summary[field],radius[field])
            self.assertEqual(summary[field],status["coordinateQuality"][field])
        self.assertFalse(release.legacy(data,cache,self.today)["groups"])
    def test_rebuild_complete_window_and_cancelled_trade_within_budget(self):
        p=self.primary
        data={"notices":[{"id":"a","title":"신규","address":p+" 반포동 10","models":[{"exclusiveArea":84.9}]}]}
        cache={"districts":{p:{"code":"11650","months":{m:self.stale for m in self.months[:3]}}}}
        def respond(code,month,key,detail):
            transactions=[item(),item("26.12.01")]
            for transaction in transactions:
                transaction.find("dealYear").text=month[:4]
                transaction.find("dealMonth").text=month[4:]
            return transactions
        with patch.object(h.api,"fetch_month",side_effect=respond),patch.object(h.time,"sleep"):
            audit=h.collect(data,cache,self.today,"key","",limit=12,official_codes=self.codes["codes"])
        self.assertEqual(audit["cacheIntegrity"]["preservedReadyKeys"],3)
        self.assertEqual([e["month"] for e in audit["attempted"][:3]],self.months[:3])
        self.assertLessEqual(len(audit["attempted"]),12)
        legacy=release.legacy(data,cache,self.today)
        self.assertEqual(legacy["districts"][p]["cancelledCount"],3)
        self.assertEqual(legacy["groups"]["a|84"]["count"],3)
    def test_round_robin_does_not_scatter_all_recent_months(self):
        regions={f"지역 {i}":[({},"반포동")] for i in range(100)}
        cache={"districts":{p:{"months":{m:self.stale for m in self.months[:3]}} for p in regions}}
        cache["districts"]["지역 0"]["attemptStatus"]={"202610":{"status":"error","retryAfter":10**11}}
        q=h.plan(cache,regions,self.months,self.today,80,"batch")
        self.assertEqual(len(q),80)
        self.assertEqual(len(set(q)),80)
        self.assertNotIn(("지역 0","202610"),q)
        self.assertGreaterEqual(sum(all((p,m) in q for m in self.months[:3]) for p in regions),6)
        self.assertGreaterEqual(sum(m not in self.months[:3] for p,m in q),40)
    def test_two_timeouts_without_work_fail_after_persisting_the_reservation(self):
        import os,sys,tempfile
        from contextlib import redirect_stdout
        from io import StringIO
        auto=release.automation
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            keys=sorted(auto.ready_keys(self.cache))
            h.write(root/"cache.json",self.cache)
            h.write(root/"ready-keys.json",keys)
            h.write(root/"quota.json",{"reserved":120,"day":auto.day(),"batches":1,"readyKeys":keys})
            audit={"httpCalls":2,"preflight":{"status":"error"},"stopReason":"preflight-network-or-format",
                   "cacheIntegrity":{"missingReadyKeys":0,"preservedReadyKeys":1},"attempted":[],
                   "before":{"collected":1},"after":{"collected":1,"applicable":12,"readyRecords":1}}
            h.write(root/"audit.json",audit)
            for filename in ("audit.json.scope.json","audit.json.addresses.json"):h.write(root/filename,{})
            args=["trade-automation.py","finish","--batch","1","--cache",str(root/"cache.json"),
                  "--ledger",str(root/"quota.json"),"--evidence",tmp]
            with patch.object(sys,"argv",args),patch.dict(os.environ,{"GITHUB_EVENT_NAME":"schedule","GITHUB_OUTPUT":str(root/"outputs")}),redirect_stdout(StringIO()):
                with self.assertRaisesRegex(SystemExit,"preflight-network-or-format"):auto.main()
            self.assertTrue(auto.read(root/"batch-1/result.json")["providerStop"])
            self.assertEqual(auto.read(root/"quota.json")["reserved"],120)
            self.assertEqual(auto.read(root/"quota.json")["readyKeys"],[list(k) for k in keys])
if __name__=="__main__":unittest.main()
