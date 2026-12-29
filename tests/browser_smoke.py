"""Optional local UI regression: npm run build; python tests/browser_smoke.py
Requires Python Playwright + Chromium (CHROMIUM_BIN can override the executable).
Uses synthetic official-schema fixtures and a mock Naver SDK; no network/ads/production writes.
"""
import os, json, threading
from datetime import datetime, timedelta, timezone
from functools import partial
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
today = datetime.now(timezone(timedelta(hours=9))).date()
def day(offset): return (today+timedelta(days=offset)).isoformat()
def row(id, title, start, end, area, price, month):
    return dict(id=id,title=title,source="applyhome",sourceName="청약홈",region="서울",district="서초구",
                address="서울특별시 서초구 반포동 10",type="민간분양",subtype="분양주택",
                areaBasis="exclusive-v2",provider="테스트 시행사",publishedAt=day(-10),applyStart=day(start),
                applyEnd=day(end),moveIn=month,minAreaSquareMeter=area,maxAreaSquareMeter=area,
                minSupplyAreaSquareMeter=area+25,maxSupplyAreaSquareMeter=area+25,
                minPriceTenThousand=price,maxPriceTenThousand=price,
                models=[dict(housingType="084.9200A",exclusiveArea=area,supplyArea=area+25,priceTenThousand=price)],
                tags=["분양주택"],officialUrl="https://www.applyhome.co.kr/")
rows=[row("a","검증 A",0,2,84.92,45000,"2029-03"),row("b","검증 B",3,4,59.92,30000,"2028-01"),row("c","마감 C",-10,-5,84.92,20000,"2027-01")]
rows[1]["models"][0]["housingType"]="059.9200A"
rows[2]["models"][0]["housingType"]="084.9200A"
rows[0]["models"][0].update(commonArea=25,areaEvidence=dict(method="original-api",page=2,attachmentUrl="https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do",originalUrl="https://www.applyhome.co.kr/"))
lh=row("lh","LH 평균 검증",1,3,59.98,50200,"2029-07")
lh.update(source="lh",sourceName="LH청약플러스",priceBasis="lh-average",minPriceTenThousand=None,maxPriceTenThousand=None,minAveragePriceTenThousand=50200,maxAveragePriceTenThousand=50200,models=[dict(housingType="59A",exclusiveArea=59.98,averagePriceTenThousand=50200)])
lh.update(minDocumentPriceTenThousand=48000,maxDocumentPriceTenThousand=53000,documentPriceBasis="lh-listed-floor",documentPriceEvidence=dict(attachmentUrl="https://apply.lh.or.kr/lhapply/lhFile.do?fileid=123",min=dict(page=2),max=dict(page=3)))
rows.append(lh)
rows.append({**row("r","행복주택 임대 테스트",0,9,84.92,10000,"2027-01"),"source":"lh","type":"공공분양","tags":["행복주택(신혼희망)"]})
# Real folio locations differ, geocoder returns the exact input.
for i,n in enumerate(rows): n["address"]="서울특별시 서초구 반포동 "+str(10+i)
fixture = dict(schemaVersion=1,status="ready",generatedAt=datetime.now(timezone.utc).isoformat(),sources=[],notices=rows)
months=[(today.replace(day=1)-timedelta(days=i)).strftime("%Y%m") for i in (1,32,63)]
trade_fixture=dict(schemaVersion=1,status="partial",generatedAt=today.isoformat(),months=months,districts={"서울특별시 서초구":dict(status="ready",sourceUrl="https://www.data.go.kr/data/15126468/openapi.do",cancelledCount=1,unknownCancellationCount=0)},notices={"a":dict(district="서울특별시 서초구",locality="서울특별시 서초구 반포동",groups={"84":"a|84"})},groups={"a|84":dict(count=3,medianPrice=40000,minPrice=38000,maxPrice=42000,recent=[dict(apartment="실거래 검증",dong="반포동",parcel="99",area=84.2,price=p,floor=7,contractDate=months[0][:4]+"-"+months[0][4:]+"-15",buildYear=2020,tradeType="중개거래") for p in (38000,40000,42000)])})
sdk = r"""
(()=>{const ev=new WeakMap();class Pt{constructor(x,y){this.x=x;this.y=y}}
class Map{constructor(host,opts){this.host=host;this.zoom=opts.zoom;this.center=opts.center;this.size={width:host.clientWidth,height:host.clientHeight}}
getSize(){return this.size} setSize(s){this.size=s;this.host.style.width=s.width+"px";this.host.style.height=s.height+"px"} setCenter(p){this.center=p} getCenter(){return {lat:()=>this.center.x,lng:()=>this.center.y}} getZoom(){return this.zoom}
setZoom(v){this.zoom=v;ev.get(this)?.idle?.()} setMapTypeId(){} getBounds(){return {getSW:()=>({lat:()=>33,lng:()=>124}),getNE:()=>({lat:()=>39,lng:()=>132}),hasLatLng:p=>p.x>=33&&p.x<=39&&p.y>=124&&p.y<=132}}
getProjection(){return {fromCoordToOffset:()=>({x:100,y:100})}}}
class Marker{constructor(opts){this.el=document.createElement("div");this.el.innerHTML=opts.icon.content;opts.map.host.append(this.el);this.el.style.display="inline-block"}
setOptions(opts){if(opts.icon)this.el.innerHTML=opts.icon.content}
setMap(v){if(!v)this.el.remove()}}
window.naver={maps:{Map,Marker,LatLng:Pt,Point:Pt,Size:class{constructor(width,height){this.width=width;this.height=height}},
MapTypeId:{HYBRID:1,NORMAL:2},Event:{addListener(obj,name,fn){if(name==="click"&&obj.el)obj.el.onclick=fn;else {if(!ev.has(obj))ev.set(obj,{});ev.get(obj)[name]=fn}return {obj,name}},removeListener(h){if(h?.obj?.el)h.obj.el.onclick=null}},
Service:{reverseGeocode(){},Status:{OK:"OK"},geocode({query},fn){fn("OK",{v2:{addresses:[{jibunAddress:query,y:37.5,x:127+Number(query.split(" ").at(-1))/1000}]}})}}}};
})();
"""
def check_map_scroll(page):
    notices=[]
    for i in range(1,26):
        n=row(f"scroll-{i}",f"스크롤 검증 {i}",i,i+1,84.92,45000,"2029-03")
        n["sites"]=[dict(lat=37.5,lng=127+i/1000,address=n["address"],sourceUrl=n["officialUrl"])]
        notices.append(n)
    data={**fixture,"notices":notices[:3]}
    def deliver_notices(route):
        # A workspace render can detach the service list before data arrives.
        # The existing grid reference must be enough for sync to reattach it.
        if len(data["notices"])==3:
            page.evaluate("document.getElementById('listingScroll')?.remove()")
        route.fulfill(json=data)
    page.route("**/data/notices.json?*",deliver_notices)
    page.goto(base+"?phase=upcoming")
    page.locator(".atlas[data-map-state=ready]").wait_for()
    page.locator(".hn-views [data-view=compact]").click()
    titles=page.locator("#noticeGrid h3")
    ordered=[n["title"] for n in data["notices"]]
    expect(titles).to_have_text(ordered)
    page.locator(".hn-row").first.click()
    position=page.locator(".hn-detail .hn-foot span")
    expect(position).to_have_text("1 / 3")
    listing=page.locator(".hn-list")
    listing.hover()
    for delta,index in [(2000,3),(-2000,1)]:
        page.mouse.wheel(0,delta)
        expect(page.locator("#detailDialog")).to_have_attribute("data-notice-id",f"scroll-{index}")
        expect(position).to_have_text(f"{index} / 3")
        expect(titles).to_have_text(ordered)
        assert listing.evaluate("(el,end)=>Math.abs(el.scrollTop-(end?el.scrollHeight-el.clientHeight:0))<2",index==3)

    # Selecting a marker beyond the first page must reveal it in place.
    data["notices"]=notices
    page.goto(base+"?phase=upcoming")
    page.locator(".atlas[data-map-state=ready]").wait_for()
    expect(titles).to_have_count(24)
    page.locator(".hn-row").first.click()
    page.locator('.salePin.price[data-notice-id="scroll-25"]').dispatch_event("click")
    expect(position).to_have_text("25 / 25")
    expect(titles).to_have_text([n["title"] for n in notices])
    expect(page.locator('.hn-row[data-id="scroll-25"]')).to_be_in_viewport()

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(ROOT/"dist")))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f"http://127.0.0.1:{server.server_port}/"
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox","--no-proxy-server"])
        for width,height in [(1360,900),(390,844)]:
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500,service_workers="block")
            page=context.new_page()
            page.set_default_timeout(7000)
            page.on("pageerror",lambda e:print("Script error",e.stack[:300]))
            errors=[]
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.route("**/data/notices.json?*",lambda route:route.fulfill(json=fixture))
            # Hold only the secondary price response until the reader returns.
            pending=[]
            page.route("**/data/trades.json?*",lambda route:pending.append(route))
            page.route("https://oapi.map.naver.com/**",lambda route:route.fulfill(content_type="application/javascript",body=sdk))
            page.route("https://**",lambda route:route.abort() if "oapi.map.naver.com" not in route.request.url else route.fallback())
            page.goto(base,wait_until="domcontentloaded")
            expect(page.locator("#resultSummary")).to_contain_text("3개")
            page.locator(".hn-segment [data-mode=list]").click()
            returnButton=page.locator('#noticeGrid [data-card-id="a"] .notice-open')
            returnButton.press('Enter')
            expect(page.locator('.hn-detail[open]')).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.locator('.hn-detail[open]')).to_have_count(0)
            expect(returnButton).to_be_focused()
            # A same-view history event and independent list refreshes can
            # occur before the trade request has even returned.
            old=returnButton.element_handle()
            page.evaluate("""()=>{
              dispatchEvent(new PopStateEvent('popstate',{state:history.state}));
              const refresh=()=>document.querySelector('#sortSelect').dispatchEvent(new Event('change'));
              refresh();queueMicrotask(refresh);
            }""")
            page.wait_for_function('element=>!element.isConnected',arg=old)
            expect(returnButton).to_be_focused()
            old=returnButton.element_handle()
            assert len(pending)==1
            pending.pop().fulfill(json=trade_fixture)
            page.wait_for_function('element=>!element.isConnected',arg=old)
            expect(returnButton).to_be_focused()
            assert not errors,errors
            context.close()
            print("PASS late trade refresh after detail",width,flush=True)
        for width,height in [(390,844),(1440,900)]:
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500,service_workers="block")
            page=context.new_page()
            page.set_default_timeout(7000)
            page.on("pageerror",lambda e:print("Script error",e.stack[:300]))
            errors=[]
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.route("**/data/notices.json?*",lambda route:route.fulfill(json=fixture))
            page.route("**/data/trades.json?*",lambda route:route.fulfill(json=trade_fixture))
            page.route("https://oapi.map.naver.com/**",lambda route:route.fulfill(content_type="application/javascript",body=sdk))
            page.route("https://**",lambda route:route.abort() if "oapi.map.naver.com" not in route.request.url else route.fallback())
            page.goto(base)
            expect(page.locator("#resultSummary")).to_contain_text("3개")
            expect(page.locator(".listing-tools .result-bar")).to_be_hidden()
            expect(page.locator(".listing-tools .hn-result-tools")).to_have_count(0)
            expect(page.locator("#noticeGrid h3")).to_have_text(["검증 A","LH 평균 검증","검증 B"])
            # Actual SDK uses inline pixel dimensions; mock that behavior and verify
            # parent-driven resizing instead of reading the stale SDK host size.
            page.locator(".atlas[data-map-state=ready]").wait_for()
            page.evaluate("""()=>{const e=document.querySelector('.hn-naver-surface');e.style.width=e.clientWidth+'px';e.style.height=e.clientHeight+'px'}""")
            initial_mode=page.locator("#feedView").get_attribute("data-mode")
            page.locator('.hn-hud [data-action=fit]').click()
            assert page.locator("#feedView").get_attribute("data-mode") == initial_mode
            page.locator('.hn-research').click()
            expect(page.locator('#areaTitle')).to_have_text('지도 안')
            page.locator('.hn-hud [data-action=fit]').click()
            page.locator('.hn-hud [data-action=surface]').click()
            expect(page.locator("#feedView")).to_have_attribute("data-mode","full")
            page.wait_for_function("""()=>{const h=document.querySelector('.hn-naver-surface'),p=h.parentElement;return p.clientHeight>0 && Math.abs(h.clientHeight-p.clientHeight)<=1 && Math.abs(h.clientWidth-p.clientWidth)<=1}""")
            page.locator("#mapTools .full").click()
            expect(page.locator("#feedView")).to_have_attribute("data-mode","split")
            page.wait_for_function("""()=>{const h=document.querySelector('.hn-naver-surface'),p=h.parentElement;return p.clientHeight>0 && Math.abs(h.clientHeight-p.clientHeight)<=1 && Math.abs(h.clientWidth-p.clientWidth)<=1}""")
            # Map-first entry, responsive sheet and split detail.
            expect(page.locator("#mapPriceMode")).to_be_visible()
            if width<500:
                expect(page.locator(".service-ui")).to_have_attribute("data-sheet","focus")
                page.locator(".hn-float button").first.click()
                expect(page.locator(".service-ui")).to_have_attribute("data-sheet","split")
                page.locator(".hn-grip").press("End")
                expect(page.locator(".service-ui")).to_have_attribute("data-sheet","list")
                page.locator('#noticeGrid [data-card-id="a"] .locate').click()
                page.locator('#mapSheet button').first.click(timeout=5000)
                expect(page.locator('#mapSheet')).to_be_hidden()
                if page.locator('.service-ui').get_attribute('data-sheet')=='focus':
                    page.locator('.hn-float button').first.click()
                page.locator('.hn-grip').press('End')
            page.locator('#noticeGrid [data-card-id="a"] .notice-open').click()
            expect(page.locator("#detailDialog")).to_be_visible()
            expect(page.locator(".hn-detail[open] #detailDialog")).to_be_visible()
            expect(page.locator('.hn-detail-actions button:visible')).to_have_count(4)
            page.locator(".hn-detail[open] .hn-close,body>#detailDialog[open] #closeDetailButton").first.click()
            def collections():
                return page.evaluate('''()=>['saved','compared'].map(k=>JSON.parse(localStorage.getItem('bunyanghannun:'+k+':v1'))||[])''')
            heart=page.locator('#noticeGrid [data-card-id="a"] .save-button')
            heart.click()
            assert collections()==[['a'],[]]
            expect(page.locator('.hn-compare-tray')).to_be_hidden()
            heart.click()
            assert collections()==[[],[]]
            page.locator('#noticeGrid [data-card-id="a"] [data-add-compare]').click()
            assert collections()==[[],['a']]

            tray=page.locator(".service-ui > .hn-compare-tray")
            expect(tray.locator(".hn-compare-item")).to_have_count(1)
            expect(tray).to_be_visible()
            assert page.locator('#toast').evaluate('''t => {
                const a=document.querySelector('.service-ui > .hn-compare-tray .hn-compare-actions').getBoundingClientRect()
                const r=t.getBoundingClientRect()
                return r.bottom<=a.top || r.top>=a.bottom || r.right<=a.left || r.left>=a.right
            }''')
            expect(tray).to_have_css("position","absolute")
            expect(page.locator(".hn-compare-count")).to_have_text("비교함 1/4")
            expect(page.get_by_role("button",name="비교함 1곳 보기",exact=True)).to_have_count(0)
            page.locator(".hn-compare-close").click()
            heart.click()
            assert collections()==[['a'],['a']]
            heart.click()
            assert collections()==[[],['a']]
            nav=page.locator('.hn-header .service-bar button:visible,.hn-bottomnav button:visible')
            fav=nav.filter(has_text='즐겨찾기')
            fav.click()
            tabs=page.locator('.hn-care-tabs button')
            expect(tabs).to_have_text(['즐겨찾기 0','비교함 1'])
            expect(tabs.first).to_have_attribute('aria-pressed','true')
            nav.filter(has_text='비교함').click()
            expect(tabs.last).to_have_attribute('aria-pressed','true')
            expect(page.locator('#noticeGrid [data-card-id="a"]')).to_be_visible()
            page.locator('.hn-views [data-view=cards]').click()
            expect(page.locator('.hn-saved-body:visible .hn-saved-cell')).to_have_count(4)
            page.screenshot(path=f'review-{width}-comparison-card.png')
            heart.click()
            fav.click()
            expect(page.locator('.hn-saved-body:visible .hn-saved-cell')).to_have_count(4)
            page.screenshot(path=f'review-{width}-favorite-card.png')
            heart.click()
            expect(tabs.first).to_have_attribute('aria-pressed','true')
            nav.filter(has_text='분양찾기').click()
            assert collections()==[[],['a']]
            heart.click()
            page.locator('#noticeGrid [data-card-id="a"] [data-add-compare]').click()
            assert collections()==[['a'],[]]
            heart.click()
            assert collections()==[[],[]]
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator('.hn-views [data-view=compact]').click()
            expect(page.locator("#noticeGrid")).to_have_attribute("data-density","simple")
            page.locator('.hn-views [data-view=rows]').click()
            expect(page.locator("#noticeGrid table tbody tr")).to_have_count(3)
            page.locator('.hn-views [data-view=cards]').click()
            # A history step belongs to the detail, not the previous document.
            if width==390:
                current=page.url
                first=page.locator('#noticeGrid [data-card-id="a"] .notice-open')
                first.click()
                expect(page.locator(".hn-detail[open]")).to_be_visible()
                page.evaluate("history.back()")
                expect(page.locator(".hn-detail[open]")).to_have_count(0)
                expect(first).to_be_focused()
                assert page.url==current
            expect(page.locator(".hn-bottomnav button")).to_have_count(4)
            if width==390:
                page.locator(".hn-bottomnav button").nth(2).click()
                expect(page.locator("dialog[open][data-hn-domain-filter] #advancedFilters")).to_be_visible()
                expect(page.locator("dialog[open] .hn-discovery-region")).to_have_count(0)
                page.locator(".sale-presets button",has_text="6억 이하").click()
                expect(page.locator("#maxPrice")).to_have_value("60000")
                page.keyboard.press("Escape")
                expect(page.locator(".hn-sidebar-controls #quickRegion")).to_be_visible()
            grid=page.locator("#noticeGrid")
            grid.evaluate("""el=>{
              const original=[...el.querySelectorAll('.notice-card')];
              for(let i=original.length;i<24;i++){
                const node=original[i%original.length].cloneNode(true);
                node.dataset.cardId='size-check-'+i;
                node.querySelector('h3').textContent='대규모 공동주택 분양 단지 장문 제목 '+i;
                el.append(node);
              }
            }""")
            expect(grid.locator(".notice-card")).to_have_count(24)
            assert grid.locator(".notice-card").evaluate_all("""cards=>cards.length>0 && cards.every(c=>{
                const box=s=>c.querySelector(s).getBoundingClientRect();
                const top=box('.card-topline'),title=box('h3'),address=box('.card-location'),price=box('.card-schedule');
                return title.height>0 && title.top>=top.bottom-1 && address.top>=title.bottom-1 &&
                  price.top>=address.bottom-1 && price.height>20 && price.bottom<=c.getBoundingClientRect().bottom+1;
            })""")
            page.screenshot(path=f"review-{width}-24.png")
            grid.locator('[data-card-id^="size-check-"]').evaluate_all("nodes=>nodes.forEach(n=>n.remove())")
            area = page.locator('.hn-sidebar-controls .hn-discovery-region select[aria-label="시도·검색 범위"]:visible, .hn-sidebar-controls #quickRegion:visible')
            district = page.locator('.hn-sidebar-controls .hn-discovery-region select[aria-label="시군구"]:visible, .hn-sidebar-controls #quickDistrict:visible')
            expect(area).to_have_count(1)
            area.select_option("서울")
            expect(page.locator("#quickRegion")).to_have_value("서울")
            expect(district).to_have_count(1)
            page.screenshot(path=f"review-{width}-list.png")
            district.select_option("서초구")
            page.locator('#activeConditions button').last.click()
            expect(page.locator("#quickDistrict")).to_have_value("전체")
            district.select_option("서초구")
            expect(page.locator("#resultSummary")).to_contain_text("3개")
            page.locator(".hn-discovery-reset:visible, #resetFiltersButton:visible").click()
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator("#toggleAdvanced").click()
            expect(page.locator(".hn-filter-dialog")).to_be_visible()
            page.screenshot(path=f"review-{width}-conditions.png")
            page.locator(".sale-presets button",has_text="6억 이하").click()
            expect(page.locator("#maxPrice")).to_have_value("60000")
            expect(page.locator("#quickBudget")).to_have_value("")
            if not page.locator("#minArea").is_visible(): page.locator("#conditionFilters summary").click()
            page.locator("#maxPrice").fill("50000")
            page.locator("#minArea").fill("84")
            page.locator("#moveInBy").fill("2029-03")
            page.locator("#applyConditions").click()
            expect(page.locator("#noticeGrid h3")).to_have_text(["검증 A"])
            page.locator("#noticeGrid .notice-open").click()
            expect(page.locator("#detailDialog")).to_be_visible()
            expect(page.locator("#detailContent")).to_contain_text("2029년 3월")
            expect(page.locator("#detailContent")).to_contain_text("109.9㎡")
            expect(page.locator("#detailContent")).to_contain_text("주거공용 25㎡ (공급−전용)")
            expect(page.locator("#detailContent")).to_contain_text("최초 공고 참조")
            expect(page.locator("#detailContent")).to_contain_text("공식 데이터 면적")
            expect(page.locator("#tradeResults")).to_contain_text("실거래 검증")
            expect(page.locator("#tradeResults")).to_contain_text("12.5%")
            expect(page.locator("#tradeResults")).to_contain_text("7층")
            expect(page.locator("#tradeResults")).to_contain_text("취소 제외 1건")
            page.locator(".hn-detail[open] .hn-close,body>#detailDialog[open] #closeDetailButton").first.click()
            page.locator("#noticeGrid .save-button").click()
            page.locator('.hn-toggle').click()
            expect(page.locator(".hn-menu #dataBanner")).to_be_visible()
            expect(page.locator(".hn-menu #installButton")).to_be_visible()
            page.locator("#installButton").click()
            expect(page.locator("#installDialog")).to_be_visible()
            page.locator("#closeInstallButton").click()
            page.locator('.hn-toggle').click()
            page.locator('.hn-menu button').filter(has_text='관심 단지 관리').click()
            expect(page.locator(".app-header #installButton")).to_be_attached()
            expect(page.locator("#savedGrid h3")).to_have_text(["검증 A"])
            assert collections()==[['a'],[]]
            page.locator("#compareChoices input").check()
            assert collections()==[['a'],['a']]
            expect(page.locator("#compareTable")).to_contain_text("전용 기준 평당가")
            expect(page.locator("#compareTable")).to_contain_text("1,353만원/평")
            expect(page.locator("#compareTable")).to_contain_text("주택형별 최고 공급금액")
            with page.expect_download() as download:
                page.locator("#saveCompareImage").click()
            assert download.value.suggested_filename.endswith(".png")
            assert download.value.path().read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
            page.evaluate("Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true}); Object.defineProperty(navigator,'share',{configurable:true,value:async v=>{window.sharedImage=v.files[0].type}})")
            page.locator("#shareCompareImage").click()
            assert page.evaluate("window.sharedImage")== "image/png"
            page.locator("#compareChoices input").uncheck()
            expect(page.locator("#compareTable")).to_contain_text("비교할 관심 단지를 선택하세요")
            page.locator("#compareChoices input").check()
            page.locator("#compareTable [data-compare-open]").click()
            expect(page.locator("#detailContent")).to_contain_text("공급 기준 평당가")
            expect(page.locator("#nearbyResults")).to_contain_text("마감 C")
            expect(page.locator("#nearbyResults")).to_contain_text("2억 5,000만원")
            expect(page.locator("#nearbyResults")).not_to_contain_text("검증 B")
            page.locator("#nearbyResults [data-nearby-add]").click()
            expect(page.locator("#nearbyResults [data-nearby-add]")).to_have_text("비교함에 담김")
            expect(page.locator("#compareCount")).to_have_text("2/4개 선택")
            # Restore selection for the existing saved-state regression.
            page.locator(".hn-detail[open] .hn-close,body>#detailDialog[open] #closeDetailButton").first.click()
            assert collections()==[['a'],['a','c']]
            expect(page.locator('#savedGrid [data-card-id="c"]')).to_have_count(0)
            page.locator('#compareChoices [data-compare-id="c"]').click()
            assert collections()==[['a'],['a']]
            expect(page.locator("#compareCount")).to_have_text("1/4개 선택")
            page.locator("#compareTable [data-compare-open]").click()
            page.locator(".hn-detail[open] .hn-close,body>#detailDialog[open] #closeDetailButton").first.click()
            page.locator("#calendarTab" if width>=680 else ".bottom-nav [data-view-target=calendar]").click()
            expect(page.locator("#calendarGrid")).to_be_visible()
            page.locator("#feedTab" if width>=680 else ".bottom-nav [data-view-target=feed]").click()
            page.locator(".hn-discovery-reset:visible, #resetFiltersButton:visible").click()
            page.locator(".hn-segment [data-mode=list]").click()
            # Scroll the target above the fixed mobile menu, then use a real click.
            page.locator('#noticeGrid [data-card-id="b"] .save-button').evaluate("(e)=>e.scrollIntoView({block:'center',behavior:'instant'})")
            page.locator('#noticeGrid [data-card-id="b"] .save-button').click()
            page.locator('.hn-toggle').click()
            page.locator('.hn-menu button').filter(has_text='관심 단지 관리').click()
            page.locator('#compareChoices [data-compare-id="b"]').check()
            expect(page.locator("#compareCount")).to_have_text("2/4개 선택")
            page.locator("#compareArea").select_option("59")
            expect(page.locator("#compareTable")).to_contain_text("동일 전용면적급 분양가")
            expect(page.locator("#compareTable")).to_contain_text("해당 주택형 없음")
            expect(page.locator("#compareTable")).to_contain_text("3억원")
            expect(page.locator("#compareTable")).to_contain_text("동일 가격 기준 비교 대상 없음")
            expect(page.locator("#compareTable .compare-rank")).to_have_text(["1","2"])
            page.locator("#compareTable .compare-differences").click()
            expect(page.locator('#compareTable tr[data-diff="false"]:visible')).to_have_count(0)
            page.locator("#compareTable .compare-differences").click()
            page.evaluate("""Object.defineProperty(navigator, 'share', {configurable:true,value:async x=>{window.sharedLink=x.url;window.sharedTitle=x.title;}})""")
            page.locator("#shareCompare").click()
            actions=page.locator("dialog[data-link-actions][open]")
            expect(actions.locator('[data-link-action="copy"]')).to_be_visible()
            actions.locator('[data-link-action="share"]').click()
            assert page.evaluate("window.sharedLink.includes('compare=a') && window.sharedLink.includes('compare=b') && window.sharedLink.includes('compareArea=59')")
            assert "검증 B" in page.evaluate("window.sharedTitle")

            page.reload()
            expect(page.locator("#compareCount")).to_have_text("2/4개 선택")
            expect(page.locator('#compareChoices [data-compare-id="b"]')).to_be_checked()
            expect(page.locator("#compareTable [data-compare-open]")).to_have_text(["검증 A","검증 B"])
            saved_before=page.evaluate("localStorage.getItem('bunyanghannun:saved:v1')")
            compared_before=page.evaluate("localStorage.getItem('bunyanghannun:compared:v1')")
            page.goto(base+"?view=saved&compare=a&compare=c&compareArea=84")
            expect(page.locator("#sharedCompareStatus")).to_contain_text("공유받은 비교표")
            expect(page.locator("#compareTable")).to_contain_text("+2억 5,000만원")
            expect(page.locator("#compareTable")).to_contain_text("기준 최저액")
            assert saved_before==page.evaluate("localStorage.getItem('bunyanghannun:saved:v1')")
            assert compared_before==page.evaluate("localStorage.getItem('bunyanghannun:compared:v1')")
            page.locator("#exitSharedCompare").click()
            expect(page.locator("#compareTable [data-compare-open]")).to_have_text(["검증 A","검증 B"])
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            page.locator('#savedGrid [data-card-id="b"] .save-button').click()
            expect(page.locator("#compareCount")).to_have_text("2/4개 선택")
            assert collections()==[['a'],['a','b']]
            page.reload()
            expect(page.locator('#compareChoices [data-compare-id="b"]')).to_be_checked()
            assert collections()==[['a'],['a','b']]
            page.locator('#compareChoices [data-compare-id="b"]').click()
            expect(page.locator("#compareCount")).to_have_text("1/4개 선택")
            page.locator("#feedTab" if width>=680 else ".bottom-nav [data-view-target=feed]").click()
            page.locator(".hn-segment [data-mode=list]").click()
            # The shared result bar mirrors the native service control. Verify both the
            # visible interaction and the service's actual sort value.
            sort_control = page.locator('.hn-tools select[aria-label="결과 정렬"]')
            expect(sort_control).to_be_visible()
            expect(page.locator('.hn-tools .hn-count')).to_be_visible()
            expect(page.locator('.hn-tools .hn-discovery-share')).to_be_visible()
            expect(page.locator('.listing-tools .result-bar')).to_be_hidden()
            sort_control.select_option("applyhomeUnitSupplyAsc")
            expect(page.locator("#sortSelect")).to_have_value("applyhomeUnitSupplyAsc")
            expect(page.locator("#noticeGrid h3")).to_have_text(["검증 B","검증 A","LH 평균 검증"])
            expect(page.locator("#noticeGrid")).to_contain_text("공급 기준 최저 평당가")
            sort_control.select_option("priceAsc")
            expect(page.locator("#sortSelect")).to_have_value("priceAsc")
            expect(page.locator("#noticeGrid h3")).to_have_text(["검증 B","검증 A","LH 평균 검증"])
            page.locator("#phaseFilters [data-phase=all]").click()
            expect(page.locator("#noticeGrid h3")).to_have_text(["마감 C","검증 B","검증 A","LH 평균 검증"])
            page.locator("#searchInput").fill("테스트 시행사")
            expect(page.locator("#noticeGrid h3")).to_have_count(4)
            page.locator(".hn-discovery-reset:visible, #resetFiltersButton:visible").click()
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator("#toggleAdvanced").click()
            if not page.locator("#maxAveragePrice").is_visible(): page.locator("#conditionFilters summary").click()
            page.locator("#maxAveragePrice").fill("55000")
            page.locator("#applyConditions").click()
            expect(page.locator("#noticeGrid h3")).to_have_text(["LH 평균 검증"])
            page.locator("#noticeGrid .notice-open").click()
            expect(page.locator("#detailContent")).to_contain_text("주택형별 평균분양가격")
            expect(page.locator("#detailContent")).to_contain_text("공고문 기재 공급가격")
            expect(page.locator("#detailContent")).to_contain_text("PDF 2쪽")
            expect(page.locator("#detailContent")).to_contain_text("공급면적 미확인")
            expect(page.locator("#detailContent")).to_contain_text("공식 원문 확인")
            page.locator(".hn-detail[open] .hn-close,body>#detailDialog[open] #closeDetailButton").first.click()
            page.locator(".hn-discovery-reset:visible, #resetFiltersButton:visible").click()
            page.locator(".hn-segment [data-mode=map]").click()
            if width<500: page.locator(".hn-grip").press("Home")
            # Geocoding and full map marker render use mock SDK, not live Naver.
            expect(page.locator("#mapNote")).to_contain_text("3/3건",timeout=12000)
            page.locator('.hn-hud [data-action=plus]').click()
            for _ in range(4): page.locator('.hn-hud [data-action=plus]').click()
            price=page.locator(".salePin.price[data-notice-id=a] i").first
            expect(price).to_be_visible()
            assert "억" in price.inner_text()
            assert "SUIT Variable" in price.evaluate("(el)=>getComputedStyle(el).fontFamily")
            page.locator("#mapPriceMode").select_option("exclusive")
            expect(price).to_contain_text("만/평")
            page.locator("#mapPriceMode").select_option("supply")
            expect(price).to_contain_text("만/평")
            page.locator("#mapPriceMode").select_option("trade")
            page.locator("#tradeMapGroup").select_option("84")
            expect(price).to_contain_text("실거래")
            page.locator("#mapPriceMode").select_option("difference")
            expect(price).to_contain_text("+12.5%")
            page.locator("#mapPriceMode").select_option("total")
            expect(price).to_contain_text("억")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            # Independently verify SH building price and monthly rent without mixing the two.
            sh=row("sh","SH 토지임대부 검증",0,2,59.98,0,"2029-07")
            sh.update(source="sh",sourceName="SH",minPriceTenThousand=None,maxPriceTenThousand=None,models=[],documentPriceBasis="sh-building",minDocumentPriceTenThousand=35000,maxDocumentPriceTenThousand=39000,minMonthlyLandRentWon=620000,maxMonthlyLandRentWon=680000)
            sh.update(houseIdentity=dict(number="2026000373"),relatedOfficialNotices=[dict(id="a",sourceName="청약홈",officialUrl="https://www.applyhome.co.kr/")],linkedOfficialEvidence=dict(fields=["supply","moveIn"]))
            fixture["notices"].append(sh)
            page.reload()
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator("#searchInput").fill("SH 토지임대부 검증")
            page.locator("#noticeGrid .notice-open").click()
            expect(page.locator("#detailContent")).to_contain_text("SH 건물 분양가격")
            expect(page.locator("#detailContent")).to_contain_text("620,000~680,000원")
            expect(page.locator("#detailContent")).to_contain_text("동일 주택관리번호 2026000373")
            expect(page.locator("#detailContent")).to_contain_text("청약홈 동일 공고에서 보완: 공급면적 · 입주 예정")
            fixture["notices"].remove(sh)
            office=row("office","오피스텔 면적 검증",0,2,34.993,58000,"2029-07")
            office.update(type="오피스텔",subtype="오피스텔",minSupplyAreaSquareMeter=None,maxSupplyAreaSquareMeter=None,models=[dict(housingType="34A",exclusiveArea=34.993,buildingCommonArea=15.2004,buildingSubtotalArea=50.1934,contractArea=80.4604)])
            fixture["notices"].append(office)
            page.reload()
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator("#searchInput").fill("오피스텔 면적 검증")
            page.locator("#noticeGrid .notice-open").click()
            expect(page.locator("#detailContent")).to_contain_text("전용+공용 소계 (오피스텔)")
            expect(page.locator("#detailContent")).to_contain_text("공용 15.2004㎡")
            expect(page.locator("#detailContent")).to_contain_text("계약 80.4604㎡")
            fixture["notices"].remove(office)
            changed=row("changed","사업계획 변경 검증",0,2,84.7762,40000,"2029-07")
            changed.update(minSupplyAreaSquareMeter=109.7439,maxSupplyAreaSquareMeter=109.7439,models=[dict(housingType="084.7762A",exclusiveArea=84.7762,applicationHousingType="084.9200A",applicationExclusiveArea=84.92,commonArea=24.9677,supplyArea=109.7439,areaEvidence=dict(method="original-pdf",page=2,attachmentUrl="https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do",originalUrl="https://www.applyhome.co.kr/",originalPosition=dict(page=7),planChange=dict(page=3)))])
            fixture["notices"].append(changed)
            page.reload()
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator("#searchInput").fill("사업계획 변경 검증")
            expect(page.locator("#noticeGrid .area-status")).to_have_text("사업계획 변경 확인")
            page.locator("#noticeGrid .notice-open").click()
            expect(page.locator("#detailContent")).to_contain_text("청약 신청형 084.9200A")
            expect(page.locator("#detailContent")).to_contain_text("사업계획 변경표 · PDF 3쪽")
            expect(page.locator("#detailContent")).to_contain_text("최초 공고 참조 · PDF 7쪽")
            fixture["notices"].remove(changed)
            variant=row("variant","세부 타입 면적 검증",0,2,98.99,40000,"2029-07")
            def av(label,common,supply):
                return dict(subtype=label,exclusiveArea=98.99,commonArea=common,supplyArea=supply,areaEvidence=dict(method="official-table-variant",page=3,attachmentUrl="https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do"))
            variant.update(minSupplyAreaSquareMeter=133.75,maxSupplyAreaSquareMeter=134.02,models=[dict(housingType="098.9900B",exclusiveArea=98.99,areaVariants=[av("98B",35.03,134.02),av("98B1",34.76,133.75)])])
            fixture["notices"].append(variant)
            page.reload()
            page.locator(".hn-segment [data-mode=list]").click()
            page.locator("#searchInput").fill("세부 타입 면적 검증")
            expect(page.locator("#noticeGrid .area-status")).to_have_text("세부 타입 면적 원문 검증")
            page.locator("#noticeGrid .notice-open").click()
            expect(page.locator("#detailContent")).to_contain_text("133.75~134.02㎡")
            expect(page.locator("#detailContent")).to_contain_text("98B1")
            expect(page.locator("#detailContent")).to_contain_text("현재 공식 공고문 · PDF 3쪽")
            fixture["notices"].remove(variant)
            if width==1440:
                check_map_scroll(page)
                print("PASS detached list startup, map scroll, sort order, detail index and off-page marker")
            assert not errors, errors
            print(f"PASS Chromium {width}x{height}: filters, detail, saved, calendar, sorting, search, map markers")
            context.close()
        # Verify the actual failure path without making any requests to Naver.
        for width,height in [(1440,900),(360,800)]:
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500,service_workers="block")
            page=context.new_page()
            page.set_default_timeout(7000)
            page.on("pageerror",lambda e:print("Script error",e.stack[:300]))
            errors=[]
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.route("**/data/notices.json?*",lambda route:route.fulfill(json=fixture))
            page.route("**/data/trades.json?*",lambda route:route.fulfill(json=trade_fixture))
            context.route("**/*",lambda route:route.continue_() if route.request.url.startswith(base) else route.abort("internetdisconnected"))
            page.goto(base)
            expect(page.locator(".atlas")).to_have_attribute("data-map-state","unavailable",timeout=10000)
            expect(page.locator("#mapTools .plus")).to_be_disabled()
            expect(page.locator("#mapPriceMode")).to_be_disabled()
            expect(page.locator("#searchMapArea")).to_be_hidden()
            expect(page.locator("#mapNote")).to_be_enabled()
            page.locator("#mapNote").click()
            expect(page.locator("#feedView")).to_have_attribute("data-mode","list")
            expect(page.locator("#noticeGrid h3")).to_have_count(3)
            page.locator("#noticeGrid .notice-open").first.click()
            expect(page.locator("#detailDialog")).to_be_visible()
            assert not errors,errors
            print(f"PASS Chromium {width}x{height}: map authentication/network failure, list recovery, detail")
            context.close()
        browser.close()
finally:
    server.shutdown()
