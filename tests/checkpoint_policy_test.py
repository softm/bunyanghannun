import importlib.util, unittest, tempfile, hashlib
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("policy",Path(__file__).resolve().parents[1]/"scripts/verify-production-checkpoint.py")
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
def run(id,attempt=1,status="completed"):
    return {"id":id,"run_attempt":attempt,"status":status}
def job(id,date,stage="Save exact final state",name="radius-preview",conclusion="success"):
    return {"id":id,"name":name,"status":"completed","conclusion":conclusion,"started_at":date,"completed_at":date,"steps":[{"name":stage,"conclusion":"success"}]}
class Policy(unittest.TestCase):
    def test_legacy_anchor_no_prefix_or_older_quota(self):
        a=int(p.ANCHOR)
        exact=p.select([run(a)],lambda i,n:[job(1,"2026-12-24T04:00:00Z")],"new",1,"preview")
        p.validate_keys(exact,history=exact["history"],quota=exact["quota"])
        with self.assertRaises(ValueError):p.validate_keys(exact,history=exact["history"],quota="trade-quota-v1-older")
        with self.assertRaises(ValueError):p.select([run(a,2)],lambda i,n:[job(1,"2026-12-24T04:00:00Z",stage="old unnamed")],"new",1,"preview")
    def test_hash_anchor_rejects_older_ledger_even_same_ready_keys(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);original=b'{"reserved":720,"readyKeys":[1,2]}'
            ledger=root/"trade-quota/ledger.json";ledger.parent.mkdir();ledger.write_bytes(original)
            with patch.object(p,"ANCHOR_HASHES",{"trade-quota/ledger.json":hashlib.sha256(original).hexdigest()}):
                p.validate_anchor(root)
                ledger.write_bytes(b'{"reserved":600,"readyKeys":[1,2]}')
                with self.assertRaises(ValueError):p.validate_anchor(root)
    def test_latest_rerun_not_created_order(self):
        runs=[run(3),run(2,2),run(1)]
        def jobs(i,a):return [job(int(i),{"3":"2026-12-24T03:00:00Z","2":"2026-12-24T04:00:00Z","1":"2026-12-24T01:00:00Z"}[i])]
        expected=p.select(runs,jobs,"4",1,"preview")
        self.assertEqual(expected["key"],"trade-preview-state-v2-final-2-2")
        with self.assertRaises(ValueError):p.validate_keys(expected,combined="trade-preview-state-v2-final-3-1")
        with self.assertRaises(ValueError):p.validate_keys(expected,combined="")
    def test_latest_failure_before_save_does_not_fall_back(self):
        def jobs(i,a):return [job(int(i),f"2026-12-24T0{i}:00:00Z","before save" if i=="2" else "Save exact final state",conclusion="failure")]
        with self.assertRaises(ValueError):p.select([run(2),run(1)],jobs,"3",1,"preview")
    def test_production_pages_and_collector_same_key(self):
        runs=[run(7),run(8,status="in_progress")]
        def jobs(i,a):return [job(int(i),"2026-12-24T01:00:00Z","Save exact reservation",name="collect")]
        expected=p.select(runs,jobs,"8",1,"production")
        self.assertEqual(expected["key"],"trade-production-state-v1-reservation-7-1")
        p.validate_keys(expected,combined=expected["key"])
        with self.assertRaises(ValueError):p.validate_keys(expected,combined="trade-production-state-v1-bootstrap-6-1")
    def test_skipped_rerun_retains_previous_attempt(self):
        def jobs(i,a):return [job(7,"2026-12-24T01:00:00Z",name="collect",conclusion="skipped" if a==2 else "success")]
        self.assertEqual(p.select([run(7,2)],jobs,"8",1,"production")["key"],"trade-production-state-v1-final-7-1")
if __name__=="__main__":unittest.main()
