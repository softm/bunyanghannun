import unittest, importlib.util, datetime as dt, xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import patch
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
if __name__=="__main__":unittest.main()
