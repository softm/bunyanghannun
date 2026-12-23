import re
"""Isolated browser preview of the owner's Pages origin with local build assets.
Only the existing site's path is intercepted; Naver SDK, map tiles and geocoder are real.
No writes to Pages, no ads, no service workers, no synthetic map fixtures.
"""
import json, mimetypes, os, re, sys
from pathlib import Path
from urllib.parse import urlparse, unquote, urlencode
from playwright.sync_api import sync_playwright, expect
root=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
out.mkdir(parents=True,exist_ok=True)
base="https://softm.github.io/bunyanghannun/"
snapshot=json.loads((root/"data/notices.json").read_text())
# Limit live geocoder traffic to a small set; use actual freshly collected data.
candidates=[n for n in snapshot["notices"] if n.get("source")=="applyhome" and n.get("minPriceTenThousand") and n.get("address") and re.search(r"(동|로|길|리|읍|면)\s*\d+",n["address"])]
assert candidates, "No freshly collected price/address sample"
# Unique titles avoid triggering geocoding hundreds of rows.
sample=next((n for n in candidates if sum(n["title"] in m["title"] for m in snapshot["notices"])==1),candidates[0])
results=[]
def route_asset(route):
    url=urlparse(route.request.url)
    if url.hostname=="softm.github.io" and url.path.startswith("/bunyanghannun/"):
        rel=unquote(url.path[len("/bunyanghannun/"):]) or "index.html"
        target=(root/rel).resolve()
        if root not in target.parents or not target.is_file():
            return route.fulfill(status=404,body="Not in isolated preview")
        return route.fulfill(path=str(target),content_type=mimetypes.guess_type(target)[0] or "application/octet-stream")
    if url.scheme=="https" and any(url.hostname==h or url.hostname.endswith("."+h) for h in ["naver.com","pstatic.net","naver.net","naverncp.com","ncloud.com","ntruss.com"]):
        return route.continue_()
    return route.abort()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
    for width,height in [(1440,900),(390,844)]:
        context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500,service_workers="block",locale="ko-KR")
        context.route("**/*",route_asset)
        page=context.new_page()
        responses=[]
        page.on("response",lambda r: responses.append((urlparse(r.url).hostname,r.status,r.request.resource_type)) if any(h in r.url for h in ["naver","pstatic","ntruss","ncloud"]) else None)
        result={"viewport":f"{width}x{height}","noticeId":sample["id"],"address":sample["address"]}
        try:
            page.goto(base+"?"+urlencode({"phase":"all","q":sample["title"]}),wait_until="domcontentloaded")
            expect(page.locator("#noticeGrid h3").first).to_be_visible(timeout=30000)
            page.wait_for_function("typeof window.naver?.maps?.Map === 'function'",timeout=30000)
            expect(page.locator("#mapNote")).to_contain_text("1/1건",timeout=45000)
            result["mapNote"]=page.locator("#mapNote").inner_text()
            result["sdkNetworkResponses"]=sum(200<=status<300 for _,status,_ in responses)
            assert result["sdkNetworkResponses"]>0,"No real map network response"
            # Do not persist or export NAVER response coordinates.
            assert page.evaluate("localStorage.getItem('bunyanghannun:map-address:v4') === null")
            page.locator("#noticeGrid .locate").first.click()
            page.wait_for_timeout(1500)
            expect(page.locator(".salePin.price i").first).to_be_visible(timeout=15000)
            result["tileImageResponses"]=sum(200<=status<300 and kind=="image" for _,status,kind in responses)
            assert result["tileImageResponses"]>0,"No live map image response"
            result["marker"]=page.locator(".salePin.price i").first.inner_text()
            # The map SDK can attach markers to its own DOM. Explicitly use our
            # bundled Korean glyph font rather than the SDK/OS generic sans-serif.
            page.evaluate("async()=>{await document.fonts.load('800 13px \"SUIT Variable\"','대표 억만원');await document.fonts.ready}")
            for selector in [".salePin.price i",".salePin span"]:
                font=page.locator(selector).first.evaluate("(el)=>getComputedStyle(el).fontFamily")
                assert "SUIT Variable" in font,font
            result["markerKoreanFont"]=page.evaluate("document.fonts.check('800 13px \"SUIT Variable\"','대표 억만원')")
            assert result["markerKoreanFont"]
            assert "억" in result["marker"] or "만" in result["marker"]
            page.screenshot(path=str(out/f"map-{width}.png"))
            if page.locator("#mapSheet").is_visible():
                page.locator("#mapSheet button").first.click()
            page.locator("#mapPriceMode").select_option("exclusive")
            expect(page.locator(".salePin.price i").first).to_contain_text(re.compile("만/평|평당가 미확인"))
            result["exclusiveMarker"]=page.locator(".salePin.price i").first.inner_text()
            page.locator("#mapPriceMode").select_option("supply")
            expect(page.locator(".salePin.price i").first).to_contain_text(re.compile("만/평|평당가 미확인"))
            result["supplyMarker"]=page.locator(".salePin.price i").first.inner_text()
            page.locator("#mapPriceMode").select_option("total")
            page.keyboard.press("Escape")
            page.locator("#browseModes [data-mode-choice=list]").click()
            page.locator("#noticeGrid .notice-open").first.click()
            expect(page.locator("#detailDialog")).to_be_visible()
            page.screenshot(path=str(out/f"detail-{width}.png"))
            # Verify locally generated PNG from actual public notice data at both viewport sizes.
            page.locator("#closeDetailButton").click()
            page.locator("#noticeGrid .save-button").first.click()
            page.locator("#savedTab" if width>=680 else ".bottom-nav [data-view-target=saved]").click()
            expect(page.locator("#compareTable")).to_contain_text(sample["title"])
            with page.expect_download() as download:
                page.locator("#saveCompareImage").click()
            payload=download.value.path().read_bytes()
            assert payload[:8]==b"\x89PNG\r\n\x1a\n" and len(payload)>1000
            (out/f"comparison-{width}.png").write_bytes(payload)
            result["comparisonImageBytes"]=len(payload)
            result["status"]="passed"
        except Exception as error:
            result["status"]="failed"
            result["error"]=str(error)[:500]
            result["mapNote"]=page.locator("#mapNote").inner_text() if page.locator("#mapNote").count() else None
            result["sdkNetworkResponses"]=sum(200<=status<300 for _,status,_ in responses)
            result["tileImageResponses"]=sum(200<=status<300 and kind=="image" for _,status,kind in responses)
            page.screenshot(path=str(out/f"failure-{width}.png"))
        finally:
            result["networkHosts"]=sorted({host for host,status,_ in responses if host})
            results.append(result)
            context.close()
    browser.close()
(out/"live-map.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
print("LIVE_MAP "+json.dumps(results,ensure_ascii=False))
if not all(r["status"]=="passed" for r in results): sys.exit(1)
