import datetime as dt, importlib.util, json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
def load(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).resolve().parents[1]/"scripts"/(name+".py"))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
r=load("release-state");c=load("verify-production-checkpoint")
class Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name);self.state=self.root/"source"
        self.today=dt.date.fromisoformat(r.automation.day());months=r.history.api.months_before(self.today)
        self.prefix="서울특별시 서초구";self.notice={"id":"a","title":"신규","address":self.prefix+" 반포동 10","models":[{"exclusiveArea":84.9}]}
        row={"apartment":"기존","dong":"반포동","parcel":"11","area":84.9,"price":50000,"floor":3,"contractDate":months[0][:4]+"-"+months[0][4:]+"-15","buildYear":2020,"tradeType":"중개거래"}
        record={"status":"ready","checked":self.today.isoformat(),"rows":[row],"sourceUrl":r.history.api.SOURCE,"counts":{"cancelled":1}}
        cache={"districts":{self.prefix:{"code":"11650","months":{m:{**record,"rows":[{**row,"contractDate":m[:4]+"-"+m[4:]+"-15"}]} for m in months}},**{str(i):{"months":{"202001":{"status":"ready"}}} for i in range(530)}}}
        keys=sorted(r.automation.ready_keys(cache));ledger={"day":self.today.isoformat(),"reserved":720,"runs":{},"readyKeys":keys,"minimumReady":533,"perRunCap":120,"dailyCap":720}
        codes={"sourceUrl":"https://www.code.go.kr/stdcode/regCodeL.do","codes":{self.prefix:"11650"}}
        for name,data in zip(r.FILES,(cache,{"dummy":{}},codes,ledger)):r.history.write(self.state/name,data)
        self.data=self.root/"data";r.history.write(self.data/"notices.json",{"notices":[self.notice]})
    def test_transfer_and_rollback(self):
        report=r.read_state(self.state)[2];self.assertEqual(report["ready"],533)
        key=os.urandom(32);bundle=self.root/"bundle";meta=r.export(self.state,bundle,key)
        dst=self.root/"target";self.assertEqual(r.restore(bundle,dst,key,meta["bundleSha256"]),report)
        with self.assertRaises(ValueError):r.restore(bundle,dst,key,meta["bundleSha256"])
        with self.assertRaises(Exception):r.restore(bundle,self.root/"wrong",os.urandom(32),meta["bundleSha256"])
        self.assertFalse((self.root/"wrong").exists())
        self.assertEqual(r.automation.reserve(json.loads((dst/r.FILES[-1]).read_text()),r.automation.ready_keys(json.loads((dst/r.FILES[0]).read_text())),self.today.isoformat(),"new",1)["batches"],0)
        self.assertEqual(r.read_state(self.state)[2],report)
    def test_legacy_complete_only(self):
        raw,objects,summary=r.read_state(self.state);cache=objects[r.FILES[0]]
        result=r.legacy({"notices":[self.notice]},cache,self.today)
        self.assertEqual(result["groups"]["a|84"]["count"],3)
        self.assertEqual(result["districts"][self.prefix]["cancelledCount"],3)
        cache["districts"][self.prefix]["months"].pop(next(iter(cache["districts"][self.prefix]["months"])))
        self.assertFalse(r.legacy({"notices":[self.notice]},cache,self.today)["groups"])
    def test_missing_ledger_and_bad_floor(self):
        ledger=self.state/r.FILES[-1];data=json.loads(ledger.read_text());data["minimumReady"]=534;r.history.write(ledger,data)
        with self.assertRaises(ValueError):r.read_state(self.state)
        ledger.unlink()
        with self.assertRaises(FileNotFoundError):r.read_state(self.state)
    def test_checkpoint_guard(self):
        runs=[{"id":3,"run_attempt":1,"status":"in_progress"},{"id":2,"run_attempt":1,"status":"completed"},{"id":1,"run_attempt":1,"status":"completed"}]
        self.assertEqual(c.expected_checkpoint(runs,lambda id,a:[{"name":"collect","conclusion":"failure","steps":[{"name":"Save exact reservation","conclusion":"success"}]}],"3",1),("2",1,"reservation"))
        self.assertEqual(c.expected_checkpoint(runs,lambda id,a:[{"name":"collect","conclusion":"skipped"}] if id=="2" else [{"name":"bootstrap","conclusion":"success","steps":[{"name":"Save exact bootstrap state","conclusion":"success"}]}],"3",1),("1",1,"bootstrap"))
if __name__=="__main__":unittest.main()
