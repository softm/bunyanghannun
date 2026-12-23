"""Real official radius snapshot PC/mobile regression. Separate synthetic fixture not used."""
import json,mimetypes,os,sys,math,statistics
from pathlib import Path
from urllib.parse import urlparse,unquote,urlencode
from playwright.sync_api import sync_playwright,expect
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);base="https://softm.github.io/bunyanghannun/"
notices=json.loads((root/"data/notices.json").read_text())["notices"];data=json.loads((root/"data/trade-radius.json").read_text())
# Independently check all official generated samples, not merely a selected example.
validated=0; validated_cells=0
for notice in data.get("notices",{}).values():
 for group_rows in notice["groups"].values():
  previous=0
  for rad in [1,3,5]:
   t=group_rows[str(rad)];d=t["distribution"];ys=t["buildYears"];bands=t["distanceBands"]
   assert sum(x["count"] for x in ys)==sum(x["count"] for x in bands)==t["count"]
   assert bands[-1]["count"]==t["count"]-previous;previous=t["count"]
   assert all((x["medianPrice"] is None)==(x["count"]<3) for x in ys+bands)
   if t["count"]>=5:
    assert d["minPrice"]<=d["q1"]<=t["medianPrice"]<=d["q3"]<=d["maxPrice"]
    assert sum(x["count"] for x in d["histogram"])==t["count"]
    assert all(x["upper"]==y["lower"] for x,y in zip(d["histogram"],d["histogram"][1:]))
   else:assert d is None
   cells=t["priceCells"]
   prices=[p for c in cells for p,n in c["prices"] for _ in range(n)]
   assert len(prices)==t["count"]
   assert len({(c["year"],c["band"]) for c in cells})==len(cells)
   if len(prices)>=3:assert statistics.median(prices)==t["medianPrice"]
   if len(prices)>=5:
    q=statistics.quantiles(prices,n=4,method="inclusive");assert q[0]==d["q1"] and q[2]==d["q3"]
   for row in ys:assert sum(n for c in cells if c["year"]==row["year"] for _,n in c["prices"])==row["count"]
   for row in bands:assert sum(n for c in cells if c["band"]==row["toKm"] for _,n in c["prices"])==row["count"]
   validated_cells+=len(cells);validated+=1
print("BREAKDOWN_AUDIT",json.dumps({"radiusSamples":validated,"jointPriceCells":validated_cells}))
def rendered_price(value):
 value=math.floor(value+0.5);eok,man=divmod(value,10000)
 return (f"{eok}억 {man:,}만원" if man else f"{eok}억원") if eok else f"{man:,}만원"
unique=[n for n in notices if n.get("source")=="applyhome" and not n.get("stale") and not n.get("supersededBy") and n.get("models") and sum(n["title"] in m["title"] for m in notices)==1]
matches=[]
for n in unique:
 for g,rs in data.get("notices",{}).get(n["id"],{}).get("groups",{}).items():
    count=rs["5"]["count"];matches.append((count,n,g))
matches.sort(key=lambda x:x[0],reverse=True)
count,sample,group=matches[0] if matches else (0,unique[0],None)
def sample_prices(t,year="",band=""):
 return [p for c in t["priceCells"] if (not year or c["year"]==int(year)) and (not band or c["band"]==int(band)) for p,n in c["prices"] for _ in range(n)]
def verify_rank(host,prices):
 ranks=host.locator(".price-rank")
 assert ranks.count()>0
 for rank in ranks.all():
  price=float(rank.get_attribute("data-model-price"))
  if len(prices)<5:expect(rank).to_contain_text("산출 보류")
  else:
   below=sum(p<=price for p in prices)
   expect(rank).to_contain_text(f"{below:,}/{len(prices):,}건")
   expect(rank).to_contain_text("백분위")
 return ranks.count()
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
        t=data["notices"][sample["id"]]["groups"][group][radius]
        if expected>=5:
          expect(host.locator(".analysis-quartiles strong").nth(0)).to_have_text(rendered_price(t["distribution"]["q1"]))
          expect(host.locator(".analysis-quartiles strong").nth(2)).to_have_text(rendered_price(t["distribution"]["q3"]))
          expect(host.locator(".analysis-histogram .analysis-bar-row")).to_have_count(len(t["distribution"]["histogram"]))
        expect(host.locator(".distance-segments .analysis-segment")).to_have_count(len(t["distanceBands"]))
        expect(host.locator(".analysis-reliability")).to_contain_text("시장 전수")
        expect(host.locator(".radius-summary")).to_be_visible();expect(host.locator(".radius-evidence")).to_contain_text("표본 좌표 검증");expect(host.locator(".radius-models")).to_contain_text("중앙값 대비 차액·차이율")
      t=data["notices"][sample["id"]]["groups"][group]["5"];prices=sample_prices(t)
      model_count=verify_rank(host,prices)
      if count>=5:expect(host.locator(".price-position")).to_have_count(model_count)
      host.locator(".price-percentiles").scroll_into_view_if_needed();page.screenshot(path=str(out/f"percentile-{width}.png"))
      if t["priceCells"]:
        cell=max(t["priceCells"],key=lambda c:sum(n for _,n in c["prices"]));year=str(cell["year"]);band=str(cell["band"])
        page.locator("#radiusYear").select_option(year);page.locator("#radiusBand").select_option(band)
        filtered=sample_prices(t,year,band)
        expect(host.locator(".analysis-scope")).to_contain_text(f"{len(filtered):,}건")
        verify_rank(host,filtered)
        if len(filtered)>=5:expect(host.locator(".price-position")).to_have_count(model_count)
        host.locator(".radius-analysis h4").first.scroll_into_view_if_needed();page.screenshot(path=str(out/f"filtered-{width}.png"))
        page.locator("#radiusYear").select_option("");page.locator("#radiusBand").select_option("")
      host.locator(".radius-analysis").locator("h4").first.scroll_into_view_if_needed()
      page.screenshot(path=str(out/f"distribution-{width}.png"))
      if count:
        host.locator(".analysis-years summary").click()
        expect(host.locator(".year-segments .analysis-segment")).to_have_count(len(data["notices"][sample["id"]]["groups"][group]["5"]["buildYears"]))
        host.locator(".analysis-years summary").click()
      host.locator(".distance-segments").scroll_into_view_if_needed()
      page.screenshot(path=str(out/f"distance-{width}.png"))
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
        td=table.locator("tr").filter(has_text="실거래 가격 분포 (25·75백분위)").locator("td").first
        tr=data["notices"][sample["id"]]["groups"][group][rad]
        if tr["count"]>=5:expect(td.locator(".analysis-quartiles strong").first).to_have_text(rendered_price(tr["distribution"]["q1"]))
        expect(table.locator("tr").filter(has_text="거리 구간별 실거래 중앙값").locator("td").first.locator(".analysis-segment")).to_have_count(len(tr["distanceBands"]))
      first_rank=table.locator("tr").filter(has_text="주택형별 분양가 백분위").locator("td").first
      verify_rank(first_rank,prices)
      if t["priceCells"]:
        page.locator("#compareYear").select_option(year);page.locator("#compareBand").select_option(band)
        verify_rank(first_rank,filtered);expect(table.locator(".analysis-scope").first).to_contain_text(f"{len(filtered):,}건")
        with page.expect_response(lambda r:"/data/trade-radius.json" in r.url,timeout=30000):page.goto(base+"?"+urlencode(params+[("compareYear",year),("compareBand",band)]))
        expect(page.locator("#bootSplash")).to_be_hidden(timeout=10000)
        expect(page.locator("#compareYear")).to_have_value(year);expect(page.locator("#compareBand")).to_have_value(band)
        verify_rank(first_rank,filtered)
        # Browser history restores all shared filters rather than the last UI values.
        page.locator("#compareYear").select_option("");page.locator("#compareBand").select_option("")
        page.locator("#compareRadius").select_option("1")
        page.locator("#feedTab" if width>=680 else ".bottom-nav [data-view-target=feed]").click()
        page.go_back()
        expect(page.locator("#compareRadius")).to_have_value("5")
        expect(page.locator("#compareYear")).to_have_value(year)
        expect(page.locator("#compareBand")).to_have_value(band)
        verify_rank(first_rank,filtered)
        page.go_forward()
        expect(page.locator("#noticeGrid")).to_be_visible()
        page.go_back()
        expect(table).to_be_visible()
        page.locator("#compareYear").select_option("");page.locator("#compareBand").select_option("")
      expect(table).to_contain_text("분양가 − 실거래 중앙값");expect(table).to_contain_text("최근 3개월 계약월 추이");expect(table).to_contain_text("전체 대상지역 수집 완전성")
      expect(table.locator("tr").filter(has_text="데이터 신뢰도 안내")).to_contain_text("시장 전수")
      if count:
        summary=table.locator("tr").filter(has_text="준공연도별 실거래 중앙값").locator("td").first.locator("summary")
        summary.click();expect(table.locator(".year-segments .analysis-segment").first).to_be_visible();summary.click()
      table.locator("tr").filter(has_text="실거래 가격 분포 (25·75백분위)").scroll_into_view_if_needed()
      assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2"), "page horizontal overflow"
      page.screenshot(path=str(out/f"compare-{width}.png"));results[-1]["comparison"]="actual-shared-radius-tested";results[-1]["comparedNotices"]=2 if second else 1
    c.close()
 b.close()
(out/"radius-browser.json").write_text(json.dumps(results,ensure_ascii=False,indent=2));print("RADIUS_BROWSER",json.dumps(results,ensure_ascii=False))
