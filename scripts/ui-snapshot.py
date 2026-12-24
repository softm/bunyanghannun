"""UI-only releases preserve every byte of the deployed public data directory."""
import argparse
import hashlib
import json
import shutil
import time
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

BASE = "https://softm.github.io/bunyanghannun/"
REQUIRED = {"notices.json", "trades.json", "trade-radius.json", "trade-status.json", "release-provenance.json"}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def inventory(root):
    root = Path(root)
    if not root.is_dir() or root.is_symlink():
        raise ValueError("Missing data directory")
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Unexpected data symlink")
        if path.is_file():
            result[path.relative_to(root).as_posix()] = digest(path.read_bytes())
    if not REQUIRED <= result.keys():
        raise ValueError("Incomplete production snapshot")
    return result

def http_asset(name):
    # No official API, cache or quota access. Read only deployed public assets.
    url = BASE + quote(name, safe="/") + "?ui_snapshot=" + str(time.time_ns())
    with urlopen(Request(url, headers={"Cache-Control": "no-cache", "Accept-Encoding": "identity"}), timeout=60) as response:
        if response.status != 200 or not response.geturl().startswith(BASE):
            raise ValueError("Unexpected public data response")
        return response.read()

def http_bytes(name):
    return http_asset("data/" + name)

def verify_live(expected, fetch=http_bytes):
    for name, sha in expected.items():
        if digest(fetch(name)) != sha:
            raise ValueError("Live data SHA-256 mismatch: " + name)

def preserve(previous, dist, report, fetch=http_bytes):
    previous, dist = Path(previous), Path(dist)
    expected = inventory(previous / "data")
    verify_live(expected, fetch)
    target = dist / "data"
    if target.is_symlink():
        raise ValueError("Unexpected build data symlink")
    shutil.rmtree(target)
    shutil.copytree(previous / "data", target)
    if inventory(target) != expected:
        raise ValueError("Build data SHA-256 mismatch")
    report = Path(report)
    report.write_text(json.dumps(expected, sort_keys=True, indent=2) + "\n")
    report.with_name("ui-index-sha256.txt").write_text(digest((dist / "index.html").read_bytes()) + "\n")
    print("UI_SNAPSHOT_SHA256", json.dumps(expected, sort_keys=True))
    print("UI_SNAPSHOT_MATCH", len(expected), "files; previous deployment = live = candidate")

def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="mode", required=True)
    s = sub.add_parser("preserve")
    s.add_argument("previous"); s.add_argument("dist"); s.add_argument("report")
    s = sub.add_parser("verify-live")
    s.add_argument("report"); s.add_argument("--attempts", type=int, default=1)
    a = p.parse_args()
    if a.mode == "preserve":
        preserve(a.previous, a.dist, a.report)
    else:
        expected = json.loads(Path(a.report).read_text())
        if not REQUIRED <= expected.keys() or not all(isinstance(v, str) and len(v) == 64 for v in expected.values()):
            raise ValueError("Invalid snapshot verification report")
        for attempt in range(a.attempts):
            try:
                verify_live(expected)
                if digest(http_asset("index.html")) != Path(a.report).with_name("ui-index-sha256.txt").read_text().strip():
                    raise ValueError("Published UI build does not match the release candidate")
                print("UI_SNAPSHOT_LIVE_MATCH", len(expected), "files", json.dumps(expected, sort_keys=True))
                return
            except (OSError, ValueError) as e:
                if attempt + 1 == a.attempts:
                    raise
                print("Waiting for Pages propagation:", e, flush=True)
                time.sleep(10)

if __name__ == "__main__":
    main()
