import datetime as dt, hashlib, importlib.util, unittest
from pathlib import Path
def load(name):
    s=importlib.util.spec_from_file_location(name,Path(__file__).resolve().parents[1]/"scripts"/(name+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
l=load("trade-location");g=load("trade-geocode");h=load("trade-history")
class Test(unittest.TestCase):
    def setUp(self):
        self.new="인천광역시 검단구 원당동";self.old="인천광역시 서구 원당동"
        self.idx={self.new:{"name":self.new,"code":"2829010100"},self.old:{"name":self.new,"code":"2829010100"}}
    def test_exact_alias_and_lot(self):
        a=self.new+" 10-2"
        self.assertEqual(l.query(self.idx,self.old+" 0010-02")["address"],a)
        self.assertIsNone(l.query(self.idx,self.old+" 10-2 외2필지",True))
        self.assertIsNone(l.query(self.idx,self.old+" 10-2, 11",True))
        self.assertIsNone(l.query(self.idx,self.old+" 산 10"))
        self.assertIsNone(l.query(self.idx,self.old+""))
        self.assertEqual(h.address("인천광역시 서구",{"dong":" 원당동 ","parcel":"0010-02"},{"locationIndex":self.idx}),a)
    def test_reverse_exact_code_and_lot(self):
        a=self.new+" 10-2";f=g.result(a,[{"jibunAddress":self.old+" 10-2 아파트","y":"37.5","x":"126.7"}],self.idx)
        self.assertEqual(f["status"],"matched")
        response={"results":[{"name":"addr","code":{"id":"2829010100","type":"L"},"land":{"type":"1","number1":"10","number2":"2"}}]}
        self.assertEqual(g.reverse_check(a,f,self.idx,response)["officialLegalCode"],"2829010100")
        response["results"][0]["land"]["number2"]="3"
        self.assertIsNone(g.reverse_check(a,f,self.idx,response))
        response["results"][0]["land"]["number2"]="2";response["results"][0]["code"]["id"]="2826010100"
        self.assertIsNone(g.reverse_check(a,f,self.idx,response))
    def test_cache_and_duplicate(self):
        a=self.new+" 10";old=self.old+" 10"
        r={"status":"matched","address":old,"matchedAddress":old,"returnedAddress":old,"lat":37.5,"lng":126.7,"source":"naver-geocoder","checked":"2026-01-01"}
        registry={old:r}
        self.assertEqual(l.migrate(registry,self.idx)["aliasReused"],1)
        self.assertEqual(g.pending_queries([old,a,a+"-0",self.old+" 11",self.new+" 11"],registry,"2026-12-24",self.idx),[self.new+" 11"])
        registry[a]={**registry[a],"lat":37.6}
        self.assertEqual(l.migrate(registry,self.idx)["aliasConflicts"],1)
        self.assertEqual(registry[a]["lat"],37.6)
    def test_official_code_sources_conflict(self):
        mois=("법정동코드\t법정동명\t폐지여부\n2829010100\t"+self.new+"\t존재\n").encode()
        molit="법정동코드,시도명,시군구명,읍면동명,리명\n2829010100,인천광역시,검단구,원당동,\n".encode()
        def meta(b):return {"sources":{"https://www.code.go.kr/stdcode/regCodeL.do":{"sha256":hashlib.sha256(mois).hexdigest()},"https://www.data.go.kr/data/15063424/fileData.do":{"sha256":hashlib.sha256(b).hexdigest()}}}
        self.assertEqual(l.index(mois,molit,meta(molit),bytes.decode)[self.new]["code"],"2829010100")
        bad=molit.replace("원당동".encode(),"다른동".encode())
        self.assertEqual(l.index(mois,bad,meta(bad),bytes.decode),{})
        with self.assertRaises(ValueError):l.index(mois,bad,meta(molit),bytes.decode)
if __name__=="__main__":unittest.main()
