"""Post-release verification against live Pages and Naver, never intercepting requests."""
import json
import os
import re
from datetime import datetime, timezone, timedelta
import sys
from pathlib import Path
from urllib.parse import urlencode, urlparse
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect, TimeoutError as PlaywrightTimeout

BASE = "https://softm.github.io/bunyanghannun/"
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
with urlopen(BASE + "data/notices.json", timeout=60) as response:
    rows = json.load(response)["notices"]
# The public snapshot intentionally need not persist Naver-derived coordinates.
# Select one real priced official street/parcel, then wait for the existing
# browser geocoder to resolve it. No bulk lookup, no synthetic coordinates.
today = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
def active(n):
    end = n.get("applyEnd") or n.get("specialEnd") or ""
    start = n.get("applyStart") or n.get("specialStart") or ""
    return not n.get("supersededBy") and not (end and end < today) and bool(start or n.get("publishedAt"))
def eligible(n):
    return (n.get("source") == "applyhome" and n.get("minPriceTenThousand")
            and n.get("title") and (n.get("sites") or re.search(r"(동|로|길|리|읍|면)\s*\d+", n.get("address") or "")))
sample = None
for phase, population in (("active", [n for n in rows if active(n)]), ("all", rows)):
    candidates = [n for n in population if eligible(n) and sum(n["title"] in m["title"] for m in population) == 1]
    # Prefer stored official positions, then a parcel address verified on the real
    # production map on 2026-12-24, then another uniquely searchable official row.
    candidates.sort(key=lambda n: (not bool(n.get("sites")), not bool(re.search(r"(로|길)\s*\d+", n.get("address") or "")), n.get("title") != "더샵 트리센트(조합원 자격상실 세대분)"))
    if candidates:
        sample = candidates[0]
        break
assert sample, "No uniquely searchable priced official address for live map test"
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
            # An official parcel can legitimately have only an area fallback.
            # Try at most three unique notices. Require the same verified pin on mobile.
            for candidate in (candidates[:3] if width == 1440 else [sample]):
                page.goto(BASE + "?" + urlencode({"phase": phase, "q": candidate["title"]}), wait_until="domcontentloaded", timeout=60000)
                expect(page.locator("#noticeGrid h3").first).to_have_text(candidate["title"], timeout=45000)
                page.wait_for_function("typeof window.naver?.maps?.Map === 'function'", timeout=45000)
                expect(page.locator(".atlas[data-map-state=ready]")).to_be_visible(timeout=45000)
                locate = page.locator("#noticeGrid .locate").first
                try:
                    page.wait_for_function('document.querySelector("#noticeGrid .locate")?.textContent.trim() === "지도 보기"', timeout=30000)
                except PlaywrightTimeout:
                    expect(locate).to_have_text("권역 보기")
                    print("UI_AREA_ONLY", candidate["id"], flush=True)
                    continue
                expect(locate).to_have_text("지도 보기")
                sample = candidate
                break
            else:
                raise AssertionError("No exact production price marker available for the verified sample")
            if width < 500:
                page.locator(".hn-float button").first.click()
                expect(page.locator(".service-ui")).to_have_attribute("data-sheet", "split")
                page.locator(".hn-grip").press("End")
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
            if width < 500:
                if page.locator(".service-ui").get_attribute("data-sheet") != "focus":
                    page.locator(".hn-grip").press("Home")
                expect(page.locator(".service-ui")).to_have_attribute("data-sheet", "focus")
            page.locator("#mapPriceMode").select_option("exclusive")
            expect(page.locator(".salePin.price i").first).to_contain_text("만/평")
            if width < 500:
                page.locator(".hn-float button").first.click()
                page.locator(".hn-grip").press("End")
            card.locator(".notice-open").click()
            expect(page.locator("#detailDialog")).to_be_visible(timeout=15000)
            expect(page.locator(".hn-detail[open] #detailDialog")).to_be_visible()
            page.screenshot(path=str(out / f"detail-{width}.png"))
            page.locator(".hn-detail .hn-close").click()
            page.locator(".hn-segment [data-mode=list]").click()
            card.locator("[data-add-compare]").click()
            tray=page.locator(".service-ui > .hn-compare-tray")
            expect(tray.locator(".hn-compare-item")).to_have_count(1)
            expect(tray.locator(".hn-compare-count")).to_have_text("비교함 1/4")
            if width == 390 and not page.locator(".hn-care-tray").count():
                page.locator(".service-ui > .hn-compare-restore").click()
            expect(tray).to_be_visible()
            expect(tray).to_have_css("position","absolute")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            page.locator('.hn-compare-close').click()
            page.locator('.hn-views [data-view=cards]').click()
            page.locator('#resetFiltersButton').evaluate("button=>button.click()")
            cards=page.locator('#noticeGrid .notice-card')
            cards.first.wait_for()
            page.screenshot(path=str(out / f"list-{width}.png"))
            assert cards.evaluate_all("""cards=>cards.length>0 && cards.every(c=>{
                const box=s=>c.querySelector(s).getBoundingClientRect();
                const top=box('.card-topline'),title=box('h3'),address=box('.card-location'),price=box('.card-schedule');
                return title.height>0 && title.top>=top.bottom-1 && address.top>=title.bottom-1 &&
                  price.top>=address.bottom-1 && price.height>20 && price.bottom<=c.getBoundingClientRect().bottom+1;
            })""")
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
