"""Official snapshot and actual MOLIT output. Never use fabricated trades here."""
import json,mimetypes,os,sys,re
from pathlib import Path
from urllib.parse import urlparse,unquote,urlencode
from playwright.sync_api import sync_playwright,expect
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);base="https://softm.github.io/bunyanghannun/"
notices=json.loads((root/"data/notices.json").read_text())["notices"]
trades=json.loads((root/"data/trades.json").read_text())
sample=None;group=None
for n in notices:
    rec=trades.get("notices",{}).get(n["id"],{})
    if n.get("source")!="applyhome" or n.get("stale") or n.get("supersededBy"):continue
    if sum(n["title"] in m["title"] for m in notices)!=1:continue
    for m in n.get("models",[]):
        g=str(int(m.get("exclusiveArea") or 0));s=trades.get("groups",{}).get(rec.get("groups",{}).get(g),{})
        if m.get("priceTenThousand") and s.get("count",0)>=3 and re.search(r"(동|로|길|리|읍|면)\s*\d+",n.get("address","")):
            sample=n;group=g;break
    if sample:break
actual=sample is not None
if not actual:
    sample=next(n for n in notices if n.get("source")=="applyhome" and n.get("models") and sum(n["title"] in m["title"] for m in notices)==1)
def route(r):
    u=urlparse(r.request.url)
    if u.hostname=="softm.github.io" and u.path.startswith("/bunyanghannun/"):
        rel=unquote(u.path[len("/bunyanghannun/"):]) or "index.html";p=(root/rel).resolve()
        if root not in p.parents or not p.is_file():return r.fulfill(status=404,body="not in preview")
        return r.fulfill(path=str(p),content_type=mimetypes.guess_type(p)[0] or "application/octet-stream")
    if u.scheme=="https" and any(u.hostname==h or u.hostname.endswith("."+h) for h in ["naver.com","pstatic.net","naver.net","naverncp.com","ncloud.com","ntruss.com"]):return r.continue_()
    return r.abort()
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
    for width,height in [(1440,900),(390,844)]:
        context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500,service_workers="block",locale="ko-KR")
        context.route("**/*",route);page=context.new_page()
        try:
            with page.expect_response(lambda r:"/data/trades.json" in r.url,timeout=30000):
                page.goto(base+"?"+urlencode({"phase":"all","q":sample["title"]}))
            expect(page.locator("#noticeGrid h3").first).to_be_visible()
            page.locator("#browseModes [data-mode-choice=list]").click()
            page.locator("#noticeGrid .notice-open").first.click()
            expect(page.locator("#tradeGroup")).to_be_visible()
            if actual:
                page.locator("#tradeGroup").select_option(group)
                expect(page.locator("#tradeResults")).to_contain_text("실거래 중위가")
                expect(page.locator("#tradeResults")).to_contain_text("계약")
                expect(page.locator("#tradeResults")).to_contain_text("취소 신고 없음")
                expect(page.locator("#tradeResults")).to_contain_text("분양가 − 실거래 중위가")
                page.screenshot(path=str(out/f"trade-detail-{width}.png"))
                page.locator("#closeDetailButton").click()
                page.locator("#browseModes [data-mode-choice=split]").click()
                page.wait_for_function("typeof window.naver?.maps?.Map === 'function'",timeout=30000)
                expect(page.locator("#mapNote")).to_contain_text("1/1건",timeout=45000)
                page.locator("#noticeGrid .locate").first.click()
                if page.locator("#mapSheet").is_visible():page.locator("#mapSheet button").first.click()
                page.locator("#mapPriceMode").select_option("trade");page.locator("#tradeMapGroup").select_option(group)
                expect(page.locator(".salePin.price i").first).to_contain_text(group+"급 실거래")
                marker=page.locator(".salePin.price i").first.inner_text();page.screenshot(path=str(out/f"trade-map-{width}.png"))
                results.append(dict(viewport=width,status="actual-trade-tested",noticeId=sample["id"],group=group,marker=marker))
            else:
                expect(page.locator("#tradeResults")).to_contain_text("아직 확인되지 않았습니다")
                results.append(dict(viewport=width,status="unavailable-ui-tested",sourceStatus=trades["status"]))
                page.screenshot(path=str(out/f"trade-unavailable-{width}.png"))
        finally:context.close()
    browser.close()
(out/"trade-browser.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
print("TRADE_BROWSER",json.dumps(results,ensure_ascii=False))
