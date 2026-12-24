import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("snapshot", Path(__file__).resolve().parents[1] / "scripts/ui-snapshot.py")
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)

class SnapshotTest(unittest.TestCase):
    def test_preservation_and_rejection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            previous, dist = root / "previous", root / "dist"
            (previous / "data").mkdir(parents=True)
            (dist / "data").mkdir(parents=True)
            payload = {name: (name + "\n").encode() for name in s.REQUIRED | {"sample-notices.json", "extra.json"}}
            for name, data in payload.items():
                (previous / "data" / name).write_bytes(data)
            (dist / "data" / "stale.json").write_bytes(b"stale")
            (dist / "index.html").write_text("new UI")
            report = root / "report.json"
            with self.assertRaises(ValueError):
                s.preserve(previous, dist, report, lambda name: b"wrong")
            self.assertTrue((dist / "data" / "stale.json").exists())
            self.assertFalse(report.exists())
            s.preserve(previous, dist, report, payload.__getitem__)
            self.assertEqual(s.inventory(previous / "data"), s.inventory(dist / "data"))
            self.assertFalse((dist / "data" / "stale.json").exists())
            self.assertEqual((dist / "index.html").read_text(), "new UI")
            (previous / "data" / "notices.json").unlink()
            with self.assertRaises(ValueError):
                s.preserve(previous, dist, report, payload.__getitem__)

if __name__ == "__main__":
    unittest.main()
