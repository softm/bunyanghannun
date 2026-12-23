"""Real official radius snapshot PC/mobile regression. Separate synthetic fixture not used."""
import json,mimetypes,os,sys
from pathlib import Path
from urllib.parse import urlparse,unquote,urlencode
from playwright.sync_api import sync_playwright,expect
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);base="https://softm.github.io/bunyanghannun/"
notices=json.loads((root/"data/notices.json").read_text())["notices"];data=json.loads((root/"data/trade-radius.json").read_text())
unique=[n for n in notices if n.get("source")=="applyhome" and not n.get("stale") and not n.get("supersededBy") and n.get("models") and sum(n["title"] in m["title"] for m in notices)==1]
matches=[]
for n in unique:
 for g,rs in data.get("notices",{}).get(n["id"],{}).get("groups",{}).items():
    count=rs["5"]["count"];matches.append((count,n,g))
matches.sort(key=lambda x:x[0],reverse=True)
count,sample,group=matches[0] if matches else (0,unique[0],None)
def route(r):
 u=urlparse(r.request.url)
 if u.hostname=="softm.github.io" and u.path.startswith("/bunyanghannun/"):
    rel=unquote(u.path[len("/bunyanghannun/"):]) or "index.html";p=(root/rel).resolve()
    if root not in p.parents or not p.is_file():return r.fulfill(status=404)
    return r.fulfill(path=str(p),content_type=mimetypes.guess_type(p)[0] or "application/octet-stream")
 if u.scheme=="https" and any(u.hostname==h or u.hostname.endswith("."+h) for h in ["naver.com","pstatic.net","naver.net","naverncp.com","ncloud.com","ntruss.com"]):return r.continue_()
 return r.abort()
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
 for width,height in [(1440,900),(390,844)]:
    c=b.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500,service_workers="block",locale="ko-KR");c.route("**/*",route);page=c.new_page()
    with page.expect_response(lambda r:"/data/trade-radius.json" in r.url,timeout=30000):page.goto(base+"?"+urlencode({"phase":"all","q":sample["title"]}))
    page.locator("#browseModes [data-mode-choice=list]").click();page.locator("#noticeGrid .notice-open").first.click()
    expect(page.locator("#tradeRadius")).to_be_visible();host=page.locator("#radiusResults")
    if group:
      page.locator("#radiusGroup").select_option(group)
      for radius in ["1","3","5"]:
        page.locator("#tradeRadius").select_option(radius)
        expected=data["notices"][sample["id"]]["groups"][group][radius]["count"]
        expect(host).to_contain_text(f"확인 표본 {expected}건");expect(host.locator(".trade-chart-row")).to_have_count(12)
        expect(host.locator(".radius-summary")).to_be_visible();expect(host.locator(".radius-evidence")).to_contain_text("표본 좌표 검증");expect(host.locator(".radius-models")).to_contain_text("중앙값 대비 차액·차이율")
      host.locator(".radius-summary").scroll_into_view_if_needed()
      page.screenshot(path=str(out/f"radius-summary-{width}.png"))
      host.locator(".radius-evidence").scroll_into_view_if_needed()
      page.screenshot(path=str(out/f"radius-evidence-{width}.png"))
      host.locator(".trade-chart").scroll_into_view_if_needed()
      results.append({"width":width,"status":"actual-radius-tested" if count else "actual-zero-sample-tested","count":count,"noticeId":sample["id"],"group":group})
    else:
      expect(host).to_contain_text("아직 확인되지 않았습니다");results.append({"width":width,"status":"unavailable-ui-tested"})
    page.screenshot(path=str(out/f"radius-{width}.png"))
    if group:
      second=next((n for ct,n,g in matches if g==group and n["id"]!=sample["id"] and ct>=3),None)
      params=[("view","saved"),("compare",sample["id"]),("compareArea",group),("compareRadius","5")]
      if second:params.append(("compare",second["id"]))
      with page.expect_response(lambda r:"/data/trade-radius.json" in r.url,timeout=30000):page.goto(base+"?"+urlencode(params))
      expect(page.locator("#bootSplash")).to_be_hidden(timeout=10000)
      table=page.locator("#compareTable");expect(table).to_be_visible();expect(table).to_contain_text("주변 실거래 중앙값 (5km)");expect(table).to_contain_text("표본 좌표 검증")
      expect(table.locator("tr").filter(has_text="확인 표본 / 필지")).to_contain_text(f"{count:,}건")
      for rad in ["1","3","5"]:
        page.locator("#compareRadius").select_option(rad)
        expect(table).to_contain_text(f"주변 실거래 중앙값 ({rad}km)")
      expect(table).to_contain_text("분양가 − 실거래 중앙값");expect(table).to_contain_text("최근 3개월 계약월 추이");expect(table).to_contain_text("전체 대상지역 수집 완전성")
      table.locator("tr").filter(has_text="주변 실거래 중앙값").scroll_into_view_if_needed()
      assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2"), "page horizontal overflow"
      page.screenshot(path=str(out/f"compare-{width}.png"));results[-1]["comparison"]="actual-shared-radius-tested";results[-1]["comparedNotices"]=2 if second else 1
    c.close()
 b.close()
(out/"radius-browser.json").write_text(json.dumps(results,ensure_ascii=False,indent=2));print("RADIUS_BROWSER",json.dumps(results,ensure_ascii=False))
