import importlib.util, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("trade_automation",Path(__file__).resolve().parents[1]/"scripts/trade-automation.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def setUp(self):
        self.keys={("11000",str(i)) for i in range(455)}
    def test_quota_rollover(self):
        a=m.reserve(None,self.keys,"2026-12-24","1",1)
        self.assertEqual((a["batches"],a["reserved"]),(1,720))
        b=m.reserve(a,self.keys,"2026-12-24","1",2)
        self.assertEqual(b["batches"],0)
        c=m.reserve(b,self.keys,"2026-12-25","1",3)
        self.assertEqual((c["batches"],c["reserved"]),(3,360))
        d=m.reserve(c,self.keys,"2026-12-25","1",4)
        self.assertEqual(d["reserved"],720)
        self.assertEqual(m.reserve(d,self.keys,"2026-12-25","1",5)["batches"],0)
        with self.assertRaises(ValueError):m.reserve(d,self.keys,"2026-12-25","1",4)
    def test_missing_or_lost_cache(self):
        with self.assertRaises(ValueError):m.reserve(None,self.keys,"2026-12-25","1",1)
        a=m.reserve(None,self.keys,"2026-12-24","1",1)
        changed=(self.keys-{next(iter(self.keys))})|{("99999","202612")}
        with self.assertRaises(ValueError):m.reserve(a,changed,"2026-12-25","1",2)
    def test_zero_budget_reports_coverage_and_preserves_keys(self):
        a=m.reserve(None,self.keys,"2026-12-24","1",1)
        b=m.reserve(a,self.keys,"2026-12-24","1",2)
        status={"summary":{"uniqueApplicableMonths":1271,"uniqueCollectedMonths":450}}
        result=m.summarize(b,self.keys,status)
        self.assertEqual((result["batches"],result["reserved"],result["remaining"],result["stopReason"]),(0,720,821,"daily-quota-reserved"))
        lost=set(self.keys);lost.pop()
        with self.assertRaises(ValueError):m.summarize(b,lost,status)
    def test_batch(self):
        keys=self.keys|{("11110","202601")}
        audit={"httpCalls":120,"cacheIntegrity":{"missingReadyKeys":0,"preservedReadyKeys":455},"before":{"collected":450},"after":{"collected":451,"applicable":1267,"readyRecords":456},"preflight":{"status":"ready"},"stopReason":"batch-limit","attempted":[]}
        self.assertTrue(m.batch_result(audit,self.keys,keys)["continue"])
        audit["stopReason"]="http-429"
        self.assertFalse(m.batch_result(audit,self.keys,keys)["continue"])
        audit["httpCalls"]=121
        with self.assertRaises(ValueError):m.batch_result(audit,self.keys,keys)
        audit["httpCalls"]=120
        with self.assertRaises(ValueError):m.batch_result(audit,keys,self.keys)
if __name__=="__main__":unittest.main()
