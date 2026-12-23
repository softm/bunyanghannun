"""Browser regression using actual isolated status file, not invented fixtures."""
import json, mimetypes, os, sys
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright,expect
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);base="https://softm.github.io/bunyanghannun/"
data=json.loads((root/"data/trade-status.json").read_text());summary=data["summary"]
assert len(data["districts"])==summary["districts"] and len(data["months"])==12
assert summary["targetMonths"]==12*len(data["districts"])
assert sum(d["collectedMonths"] for d in data["districts"])==summary["collectedMonths"]
assert sum(d["freshMonths"] for d in data["districts"])==summary["freshMonths"]
assert sum(d["validTrades"] for d in data["districts"] if not d.get("duplicate"))==summary["validTrades"]
assert sum(d["locatedTrades"] for d in data["districts"] if not d.get("duplicate"))==summary["locatedTrades"]
assert summary["locatedTrades"]<=summary["validTrades"]
assert summary["uniqueCollectedMonths"]<=summary["uniqueApplicableMonths"]
assert sum(d["collectedMonths"] for d in data["districts"] if not d.get("duplicate"))==summary["uniqueCollectedMonths"]
def route(r):
    u=urlparse(r.request.url)
    if u.hostname=="softm.github.io" and u.path.startswith("/bunyanghannun/"):
        p=(root/unquote(u.path[len("/bunyanghannun/"):])).resolve()
        if root in p.parents and p.is_file():return r.fulfill(path=str(p),content_type=mimetypes.guess_type(p)[0] or "application/octet-stream")
    return r.abort()
results=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
    for w,h in [(1440,900),(390,844)]:
        c=b.new_context(viewport={"width":w,"height":h},is_mobile=w<500,has_touch=w<500,service_workers="block",locale="ko-KR")
        c.route("**/*",route);page=c.new_page();page.goto(base+"data-status.html")
        expect(page.locator("#trade-districts details")).to_have_count(summary["districts"])
        expect(page.locator("#trade-months")).to_contain_text(f"{summary['collectedMonths']:,} / {summary['targetMonths']:,}")
        expect(page.locator("#trade-cancelled")).to_contain_text(f"{summary['cancelledExcluded']:,}")
        if data.get("scopeProbes"):
            expect(page.locator("#trade-scope summary")).to_contain_text("행정구역 변경 전후")
            page.locator("#trade-scope summary").click()
            expect(page.locator("#trade-scope .month-card")).to_have_count(len(data["scopeProbes"]))
        d=next((d for d in data["districts"] if d["collectedMonths"]),data["districts"][0])
        page.locator("#trade-search").fill(d["name"])
        expect(page.locator("#trade-districts details")).to_have_count(1)
        page.locator("#trade-districts summary").click()
        expect(page.locator("#trade-districts .month-card")).to_have_count(12)
        assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+2")
        page.locator("#trade-status").scroll_into_view_if_needed();page.screenshot(path=str(out/f"status-{w}.png"))
        page.locator("#trade-search").fill("");page.locator("#trade-filter").select_option("missing")
        expected=sum(any(m["state"] in ("missing","conflict") for m in d["months"]) for d in data["districts"])
        expect(page.locator("#trade-districts details")).to_have_count(expected)
        results.append({"viewport":w,"status":"actual-status-tested","districts":summary["districts"],"collectedMonths":summary["collectedMonths"]});c.close()
    b.close()
(out/"status-browser.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
print("TRADE_STATUS_BROWSER",json.dumps(results,ensure_ascii=False))
