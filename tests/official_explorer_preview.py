"""PC/mobile explorer regression against an isolated official snapshot, no live API calls."""
import json, mimetypes, os, sys, re
from pathlib import Path
from urllib.parse import urlparse, unquote, urlencode
from playwright.sync_api import sync_playwright, expect
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
base="https://softm.github.io/bunyanghannun/"
notices=json.loads((root/"data/notices.json").read_text())["notices"]
# Use a type exclusive to ApplyHome and observed exact model price/area, not envelope guesses.
def eligible(n):
    return n.get("source")=="applyhome" and n.get("type")=="무순위" and n.get("region") and re.fullmatch(r"\d{4}-\d{2}",n.get("moveIn") or "") and n["moveIn"]<="2030-12" and any(
        isinstance(m.get("exclusiveArea"),(int,float)) and 59<=m["exclusiveArea"]<=85 and isinstance(m.get("priceTenThousand"),(int,float)) and 0<m["priceTenThousand"]<=90000 for m in n.get("models",[]))
groups={}
for n in notices:
    if eligible(n):groups.setdefault(n["region"],[]).append(n)
region,rows=next(((r,v) for r,v in groups.items() if 2<=len(v)<=24),max(groups.items(),key=lambda x:len(x[1])))
def price(n):return n.get("minPriceTenThousand") or float("inf")
def route(r):
    u=urlparse(r.request.url)
    if u.hostname=="softm.github.io" and u.path.startswith("/bunyanghannun/"):
        rel=unquote(u.path[len("/bunyanghannun/"):]) or "index.html";f=(root/rel).resolve()
        if root not in f.parents or not f.is_file():return r.fulfill(status=404)
        return r.fulfill(path=str(f),content_type=mimetypes.guess_type(f)[0] or "application/octet-stream")
    return r.abort()
results=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
    for w,h in [(1440,900),(390,844)]:
        c=b.new_context(viewport={"width":w,"height":h},is_mobile=w<500,has_touch=w<500,service_workers="block")
        c.route("**/*",route);page=c.new_page()
        page.goto(base+"?"+urlencode({"phase":"all","region":region,"type":"무순위"}))
        page.locator("#browseModes [data-mode-choice=list]").click()
        expect(page.locator("#noticeGrid h3").first).to_be_visible()
        page.locator("#toggleAdvanced").click()
        page.locator("#conditionFilters summary").click()
        for k,v in {"maxPrice":"90000","minArea":"59","maxArea":"85","moveInBy":"2030-12"}.items():page.locator("#"+k).fill(v)
        page.locator("#applyConditions").click()
        expect(page.locator("#resultSummary")).to_contain_text(f"{len(rows):,}개 분양 단지")
        page.locator("#sortSelect").select_option("priceAsc")
        expected=sorted(rows,key=price)[:24]
        actual=page.locator("#noticeGrid [data-card-id]").evaluate_all("(els)=>els.map(e=>e.dataset.cardId)")
        assert len(set(actual))==len(expected) and all(x in {n["id"] for n in rows} for x in actual)
        assert [price(next(n for n in rows if n["id"]==x)) for x in actual]==[price(n) for n in expected]
        byid={n["id"]:n for n in rows}
        assert [price(byid[x]) for x in actual]==sorted(price(byid[x]) for x in actual)
        page.locator("#sortSelect").select_option("moveInAsc")
        ids=page.locator("#noticeGrid [data-card-id]").evaluate_all("(els)=>els.map(e=>e.dataset.cardId)")
        assert [byid[x]["moveIn"] for x in ids]==sorted(byid[x]["moveIn"] for x in ids)
        sample=rows[0];page.locator("#searchInput").fill(sample["title"])
        expect(page.locator("#noticeGrid h3").filter(has_text=sample["title"]).first).to_be_visible()
        provider=sample.get("provider")
        if provider:
            page.locator("#searchInput").fill(provider)
            expect(page.locator("#noticeGrid h3").filter(has_text=sample["title"]).first).to_be_visible()
        page.screenshot(path=str(out/f"official-explorer-{w}.png"))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+2")
        results.append({"width":w,"region":region,"matches":len(rows),"priceAreaMoveIn":True,"priceSort":True,"moveInSort":True,"search":True})
        c.close()
    b.close()
(out/"official-explorer.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
print("OFFICIAL_EXPLORER",json.dumps(results,ensure_ascii=False))
