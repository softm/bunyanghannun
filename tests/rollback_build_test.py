import importlib.util, tempfile, unittest, tarfile
from pathlib import Path
spec=importlib.util.spec_from_file_location("rollback",Path(__file__).resolve().parents[1]/"scripts/rollback-build.py")
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class Test(unittest.TestCase):
    def test_exact_restore_and_tamper(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);src=d/"src";(src/"data").mkdir(parents=True)
            for name in ("index.html","sw.js","data/notices.json"):(src/name).write_text(name)
            m=r.pack(src,d/"archive");r.restore(d/"archive",d/"restored",m["archiveSha256"])
            self.assertEqual(r.files(src),r.files(d/"restored"))
            with self.assertRaises(ValueError):r.restore(d/"archive",d/"restored",m["archiveSha256"])
            with self.assertRaises(ValueError):r.restore(d/"archive",d/"wrong","0"*64)
            self.assertFalse((d/"wrong").exists())
            pages=d/"pages";pages.mkdir()
            with tarfile.open(pages/"artifact.tar","w") as z:z.add(src,arcname=".")
            r.preserve_pages(pages,d/"previous","123");r.verify_preserved(d/"previous","123")
            with self.assertRaises(ValueError):r.verify_preserved(d/"previous","124")
if __name__=="__main__":unittest.main()
