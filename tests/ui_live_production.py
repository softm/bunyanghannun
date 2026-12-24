"""Post-release verification against live Pages and Naver, never intercepting requests."""
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlencode, urlparse
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

BASE = "https://softm.github.io/bunyanghannun/"
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
with urlopen(BASE + "data/notices.json", timeout=60) as response:
    rows = json.load(response)["notices"]
candidates = [n for n in rows if n.get("sites") and n.get("minPriceTenThousand") and n.get("title")]
sample = next((n for n in candidates if sum(n["title"] in m["title"] for m in rows) == 1), None)
assert sample, "No unique priced notice with official stored coordinates"
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    for width, height in [(1440, 900), (390, 844)]:
        context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=width < 500, has_touch=width < 500, locale="ko-KR")
        page = context.new_page()
        images = []
        def record(r):
            host = urlparse(r.url).hostname or ""
            if r.request.resource_type == "image" and 200 <= r.status < 300 and any(host == h or host.endswith("." + h) for h in ("naver.com", "pstatic.net", "naver.net", "naverncp.com", "ncloud.com", "ntruss.com")):
                images.append(host)
        page.on("response", record)
        try:
            page.goto(BASE + "?" + urlencode({"phase": "all", "q": sample["title"]}), wait_until="domcontentloaded", timeout=60000)
            expect(page.locator("#noticeGrid h3").first).to_have_text(sample["title"], timeout=45000)
            page.wait_for_function("typeof window.naver?.maps?.Map === 'function'", timeout=45000)
            expect(page.locator(".atlas[data-map-state=ready]")).to_be_visible(timeout=45000)
            if width < 500:
                page.locator("#listGrabber").press("ArrowUp")
                expect(page.locator("#feedView")).to_have_attribute("data-sheet-level", "1")
            card = page.locator("#noticeGrid [data-card-id]").first
            card.locator(".locate").click()
            expect(page.locator(".salePin.price i").first).to_be_visible(timeout=45000)
            page.wait_for_timeout(3000)
            assert images, "No successful real Naver tile/image responses"
            marker = page.locator(".salePin.price i").first.inner_text()
            assert "억" in marker or "만" in marker, marker
            page.screenshot(path=str(out / f"map-{width}.png"))
            if page.locator("#mapSheet").is_visible():
                page.locator("#mapSheet button").first.click()
            page.locator("#mapPriceMode").select_option("exclusive")
            if width < 500:
                page.locator("#listGrabber").press("End")
            card.locator(".notice-open").click()
            expect(page.locator("#detailDialog")).to_be_visible(timeout=15000)
            assert page.locator("#detailDialog").evaluate("(d)=>d.matches(':modal')") == (width < 500)
            page.screenshot(path=str(out / f"detail-{width}.png"))
            page.locator("#closeDetailButton").click()
            page.locator("#browseModes [data-mode-choice=list]").click()
            card.locator("[data-add-compare]").click()
            expect(page.locator("#trayCount")).to_have_text("비교함 1/4")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=60000)
            revision = page.locator("html").get_attribute("data-build")
            assert revision and len(revision) == 12
            context.set_offline(True)
            page.goto(BASE, wait_until="domcontentloaded", timeout=30000)
            expect(page.locator("html")).to_have_attribute("data-build", revision)
            print("UI_LIVE", json.dumps({"width":width,"revision":revision,"tileResponses":len(images),"marker":marker,"noticeId":sample["id"],"offlineShell":True},ensure_ascii=False), flush=True)
        except Exception:
            page.screenshot(path=str(out / f"failure-{width}.png"))
            raise
        finally:
            context.close()
    browser.close()
