// softm/hannun-map-web 0.4.62 @ e0ef4a35c5f78ffdf63eef01f3cce5b4eb6e7cbc src/marker-ranks.mjs
import {visibleMarkerRanks} from './marker-ranks-0f26dc532e.mjs';
// softm/hannun-map-web 0.4.61 @ 545fb80fd24ac54a7698a2135a8e769a04dae7b0 src/marker-picker.mjs
import {createMarkerPicker} from './marker-picker-d0ece59a72.mjs';
import {readSearchArea,writeSearchArea} from './discovery-rail-b426bf4149.mjs';
import {shouldFitResults} from './discovery-84b3e380a9.mjs';
import { createRegionFallback, showLocationHelp, createLocationViewport, createResultFit, loadNaverSdk, createNaverAdapter, createLocation, createQueue, mapIcon } from "./vendor/hannun-map-web/src/index.mjs";
import {groupSaleSites,saleSiteKey,createSaleMarkerLayer} from "./map-adapter.mjs";
import { getNoticePhase } from "./domain.js";
import { positiveNumber, validSite } from "./quality.js";
import { tradeMarker, tradeComparison } from "./trades.js";
import { unitPriceSummary, sameAreaGroups } from "./compare.js";
import { centers } from "./centers.js";

export function areaOf(notice) {
  const { region, district = "", address = "" } = notice;
  const province = region === "광주특별시" && (/^전남 |^전라남도 /.test(address) || centers["전남 " + district]) ? "전남" : region;
  const city = district || address.split(/\s+/).slice(1).find(part=>/[시군구]$/.test(part)) || "";
  const key = province + " " + city.replace(/\s/g, "");
  if (Object.hasOwn(centers, key)) return key;
  return Object.hasOwn(centers, province) ? province : "";
}


export const GEOCODE_LIMIT = 60;
export const GEOCODE_INTERVAL = 500;
const blockPattern = /(?:[A-Z]+-?\d+(?:-\d+)*|\d+(?:-\d+)*)\s*(?:BL|블록|블럭)|(?:BL|블록|블럭)\s*[A-Z]*\d+(?:-\d+)*/ig;
const plannedPattern = /개발(?:사업|구역|지구)|공공주택지구|택지|신도시|생활권|일원|일대|블록|블럭|\bBL\s*\d*\b/i;
export function queries(address="") {
  const raw = address.replace(/\s+/g," ").trim().replace(/(\d)\.\s*-\s*(?=\d)/g,"$1-");
  const parts = [raw,...Array.from(raw.matchAll(/\(([^)]+)\)/g),m=>m[1])];
  const admin = raw.match(/^([^\s]+(?:\s+[^\s()]+[시군구]){1,3})\s+/)?.[1] || "";
  const result = new Set();
  for (const part of parts) {
    const match = part.match(/^([^()]*?(?:동\d*가?|읍|면|리|가|길|로)\s*산?\s*\d+(?:-\d+)?)(?=번지|일원|일대|[\s,.(외]|$)/);
    if (!match) continue;
    let query = match[1];
    if (part!==raw && !/^(서울|경기|인천|강원|충청|전라|경상|제주|세종|광주|대전|대구|부산|울산)/.test(query))
      query = admin && !query.startsWith(admin.split(" ").at(-1)) ? admin+" "+query : raw.split(" ")[0]+" "+query;
    result.add(query);
    // Additional explicitly written lots; never infer omitted common lot numbers.
    const rest = part.slice(match[0].length).match(/^(?:번지)?\s*,\s*(\d+(?:-\d+))(?=번지|\s|,|$)/);
    if(rest) result.add(query.replace(/\d+(?:-\d+)?$/,rest[1]));
  }
  if (!result.size && [...raw.matchAll(blockPattern)].length===1 && admin) result.add(raw);
  return [...result];
}

export function isRepresentativeAddress(address) {
  return plannedPattern.test(address || "") || /\d(?:[-.]\d+)?\s*(?:번지)?\s*(?:,|외|및|일원|일대)/.test(address || "");
}

// Region codes must agree with the official address. Do not silently translate
// renamed districts to an older, possibly different administrative area.
const provinces={서울:"서울",서울특별시:"서울",경기:"경기",경기도:"경기",인천:"인천",인천광역시:"인천",부산:"부산",부산광역시:"부산",대구:"대구",대구광역시:"대구",광주:"광주특별시",광주광역시:"광주특별시",광주특별시:"광주특별시",전남:"광주특별시",전라남도:"광주특별시",전남광주통합특별시:"광주특별시",대전:"대전",대전광역시:"대전",울산:"울산",울산광역시:"울산",세종:"세종",세종특별자치시:"세종",강원:"강원",강원도:"강원",강원특별자치도:"강원",충북:"충북",충청북도:"충북",충남:"충남",충청남도:"충남",전북:"전북",전라북도:"전북",전북특별자치도:"전북",경북:"경북",경상북도:"경북",경남:"경남",경상남도:"경남",제주:"제주",제주특별자치도:"제주"};
export function planQueries(row) {
  const address=(row.address||"").trim();
  if(!address)return {status:"no-address",queries:[],representative:false};
  const addressRegion=provinces[address.split(/\s+/)[0]], noticeRegion=provinces[row.region];
  if(addressRegion && noticeRegion && addressRegion!==noticeRegion) return {status:"region-conflict",queries:[],representative:false};
  const list=queries(address);
  // No incomplete parenthetical addresses or unqualified lot numbers.
  const filtered=list.filter(q=>provinces[q.split(/\s+/)[0]] && /\s[^\s]+[시군구](?:\s|$)/.test(q) || /^세종특별자치시\s/.test(q));
  return {status:filtered.length?"ready":"unparsed",queries:filtered,representative:isRepresentativeAddress(address)||filtered.some(q=>!isSingleParcel(q))};
}
export function isSingleParcel(query) { return /(?:동\d*가?|읍|면|리|가|길|로)\s*산?\s*\d+(?:-\d+)?$/.test(query || ""); }

export function matchesSite(query,address) {
  if(!address)return false;
  const normalize=value=>value.toUpperCase().replace(/블록|블럭/g,"BL")
    .replace(/([A-Z])-(?=\d)/g,"$1").replace(/\s+/g,"");
  const parcel=query.match(/([^\s]+(?:동\d*가?|읍|면|리|가|길|로))\s*(산?\s*\d+(?:-\d+)?)$/);
  if(parcel) {
    const target=normalize(parcel[0]);
    const aliases = v => v.replace(/서울특별시/g,"서울").replace(/경기도/g,"경기")
      .replace(/인천광역시/g,"인천").replace(/부산광역시/g,"부산").replace(/대구광역시/g,"대구")
      .replace(/광주광역시/g,"광주").replace(/대전광역시/g,"대전").replace(/울산광역시/g,"울산")
      .replace(/세종특별자치시/g,"세종").replace(/강원특별자치도|강원도/g,"강원")
      .replace(/충청북도/g,"충북").replace(/충청남도/g,"충남").replace(/전북특별자치도|전라북도/g,"전북")
      .replace(/전라남도/g,"전남").replace(/경상북도/g,"경북").replace(/경상남도/g,"경남").replace(/제주특별자치도/g,"제주");
    const prefix = aliases(query.slice(0,parcel.index)).trim().split(/\s+/).filter(Boolean);
    const actual = aliases(address).trim().split(/\s+/);
    // Require province + all specified city/district components, not just a matching street number.
    if (!prefix.length || !prefix.every((token,i)=>actual[i]===token)) return false;
    return address.split(/[,()]/).some(part=>normalize(part).endsWith(target));
  }
  const blocks = v=>[...v.matchAll(blockPattern)].map(m=>normalize(m[0]).replace(/^(?:BL)(.+)$/,"$1BL"));
  const requested=blocks(query), returned=blocks(address);
  if(requested.length!==1 || returned.length!==1 || requested[0]!==returned[0] || /[,·]/.test(query)) return false;
  const admin=query.match(/^([^\s]+(?:\s+[^\s()]+[시군구]){1,3})\s+/)?.[1];
  // Unresolved development blocks stay regional; no nearest/centroid substitution.
  return !!admin && address.startsWith(admin+" ") && normalize(address)===normalize(query);
}

export function markerLabel(rows, approximate, zoom, priceMode="total",tradeGroup="84") {
  if (approximate) return rows.length > 1 ? String(rows.length) : "권역";
  if (rows.length > 1) return String(rows.length);
  if (zoom < 11) return "분";
  if(priceMode==="trade")return tradeMarker(rows[0],tradeGroup);
  if(priceMode==="difference"){
    const r=tradeComparison(rows[0],tradeGroup);
    const models=r?.models?.filter(m=>Number.isFinite(m.percent)).sort((a,b)=>a.price-b.price);
    if(!models?.length)return "차이율 미확인";
    const v=models[0].percent;return (v>0?"+":"")+v.toFixed(1)+"%";
  }
  if(["exclusive","supply"].includes(priceMode)){
    const summary=unitPriceSummary(rows[0]||{}),r=summary[priceMode];
    return r?(rows[0].source==="lh"?"평균 ":"")+Math.round(r.min).toLocaleString("ko-KR")+"만/평":"평당가 미확인";
  }
  const average = positiveNumber(rows[0]?.minAveragePriceTenThousand);
  const documentPrice = positiveNumber(rows[0]?.minDocumentPriceTenThousand);
  const price = average || documentPrice || positiveNumber(rows[0]?.minPriceTenThousand);
  return price ? (average ? "평균 " : documentPrice ? (rows[0]?.documentPriceBasis === "sh-building" ? "건물 " : "공고 ") : "") + (price >= 10000 ? (price / 10000).toFixed(4).replace(/0+$/, "").replace(/\.$/, "") + "억" : price.toLocaleString("ko-KR") + "만") : "가격 미확인";
}
export function lookup(maps,query) {
  return new Promise(resolve=>{
    const timeout = setTimeout(()=>resolve({status:"timeout"}),6500);
    maps.Service.geocode({query},(status,response)=>{
      clearTimeout(timeout);
      const rows = response?.v2?.addresses || [];
      if (status!==maps.Service.Status.OK) return resolve({status:"api-error"});
      if(!rows.length) return resolve({status:"not-found"});
      if(rows.length!==1) return resolve({status:"ambiguous"});
      const row=rows[0], lat=Number(row.y), lng=Number(row.x);
      const matches=[row.jibunAddress,row.roadAddress].some(a=>matchesSite(query,a));
      if(!matches) return resolve({status:"address-mismatch"});
      const site={lat,lng,address:query};
      resolve(validSite(site)?{status:"matched",site}:{status:"invalid-coordinate"});
    });
  });
}

export function createAtlas(detail, refresh, saved, notify, compare=()=>{}, compared=()=>false) {
  const byId = id=>document.getElementById(id);
  const host=byId("estateMap"), panel=host.parentElement, sheet=byId("mapSheet");
  const note=byId("mapNote"), feed=byId("feedView"), tools=byId("mapTools");
  let maps,map,adapter,markerLayer,items=[],visible=[],signature,selected="",mode="split",bounded=false,hybrid=true;
  let priceMode="total";
  const priceControl=byId("mapPriceMode"),legend=panel.querySelector(".price-map-legend");
  const baseLegend=legend.textContent;
  const tradeGroupControl=byId("tradeMapGroup");
  tradeGroupControl.addEventListener("change",()=>{refresh();});
  priceControl.addEventListener("change",()=>{priceMode=priceControl.value;byId("tradeMapGroupLabel").hidden=!["trade","difference"].includes(priceMode);legend.textContent=priceMode==="difference"?"동일 법정동·전용면적급 실거래 중앙값 대비 최저 공식 주택형 분양가 차이율 (3건 이상) · 반경 비교 아님":priceMode==="trade"?"분양 단지 위치에 동일 법정동·전용면적급 매매 중위가 표시(3건 이상) · 거래 위치 아님":priceMode==="total"?baseLegend:(priceMode==="exclusive"?"전용":"공급")+"면적 기준 최저 평당가 (만원/평) · LH 평균, 청약홈 최고액 기준 · 대표/권역 별도";refresh();});
  const resultFit=createResultFit(panel,view=>adapter?.setView(view),{minZoom:6});
  let fitRequested=false,resetPending=false;
  let pending=false, error="", mapUnavailable=false, savedOnly=false, origin=0;
  const attempted=new Set(), cache=new Map();
  const geocodeQueue=createQueue(1), location=createLocation(window);
  let calls=0, stopped=false;
  // NAVER terms prohibit separately persisting returned coordinates. Only hold
  // current-view results in memory; erase historical persisted coordinate caches.
  try { for(let version=1;version<=4;version++) localStorage.removeItem("bunyanghannun:map-address:v"+version); } catch {}
  const paths={
    plus:"M5 12h14M12 5v14",minus:"M5 12h14",
    layers:"m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5",
    full:"M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6",
    back:"m15 5-7 7 7 7",search:"M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-2 4 7 7",
    saved:"M6 3h12v18l-6-4-6 4Z",
    home:"M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0"
  };
  function control(name,label,action) {
    const b=document.createElement("button");
    b.type="button"; b.className=name; b.onclick=action;
    if(["full","back"].includes(name))b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
    else b.append(mapIcon(document,name==="home"?"locate":name));
    b.title=label; b.setAttribute("aria-label",label); tools.append(b);
    return b;
  }
  const full=control("full","전체 지도",()=>switchMode(mode==="full"?"split":"full"));
  control("search","단지 검색",()=>{switchMode("split");byId("searchInput").focus();});
  let requestId=0, initial=true, selectedRow=null;
  const home=control("home","현위치로 이동",()=>locateUser());
  function cancelLocation() {
    requestId++;
    home.removeAttribute("aria-busy");
  }
  let lastError;
  const fallbackView=createRegionFallback({
    site:'bunyanghannun',host,enabled:()=>canSearchArea(),
    read:()=>map&&({lat:map.getCenter().lat(),lng:map.getCenter().lng(),zoom:map.getZoom()}),
    choices:()=>Object.entries(centers).map(([name,[lat,lng]])=>({name,lat,lng,zoom:12})),
    retry:locateUser,help:()=>showLocationHelp(lastError,{retry:locateUser}),
    move:({lat,lng,zoom})=>{
      area.cancel();resultFit.cancel();close();clearArea();bounded=true;
      adapter.setView({center:{lat,lng},zoom});
      requestAnimationFrame(searchVisibleArea);
    }
  });
  function locateUser() {
    area.cancel();resultFit.cancel();
    if(!map || home.hasAttribute("aria-busy"))return;
    const token=fallbackView.begin();
    if(!navigator.geolocation){lastError={reason:'unsupported'};return fallbackView.restore(token)}
    const id=++requestId;
    home.setAttribute("aria-busy","true");
    const failed=reason=>{
      if(id!==requestId)return;
      cancelLocation();
      lastError=reason;fallbackView.restore(token);
    };
    location.request({isCurrent:()=>id===requestId}).then(({lat,lng})=>{
      if(id!==requestId)return;
      cancelLocation();
      if(feed.hidden || mode==="list" || !adapter)return;
      adapter.setLocation({lat,lng});
      close();
      clearArea();bounded=true;nearbyRanks=true;
      adapter.setView({center:{lat,lng},zoom:14});
      refresh();
    },failed);
  }
  let areaBounds=null, nearbyRanks=false;
  const canSearchArea=()=>!!adapter&&!error&&!feed.hidden&&mode!=="list"&&
    !feed.closest('[data-workspace="saved"]')&&!feed.querySelector('[data-workspace="saved"]');
  const area=createLocationViewport({delay:400,enabled:canSearchArea,apply:searchVisibleArea});
  function searchVisibleArea(){
    if(!canSearchArea())return;
    area.cancel();resultFit.cancel();cancelLocation();close();
    areaBounds=map.getBounds();bounded=true;
    refresh();
  }
  function clearArea(){nearbyRanks=false;area.cancel();bounded=false;areaBounds=null;}
  function nationwide(){
    if(!adapter||error)return;
    cancelLocation();resultFit.cancel();clearArea();close();
    adapter.setView({center:{lat:36.1,lng:127.8},zoom:7});
    refresh();
  }
  function browse(){cancelLocation();selectedRow=null;}
  const bookmark=control("saved","관심 단지만 표시",()=>{
    resultFit.cancel();fitRequested=false; savedOnly=!savedOnly; bookmark.setAttribute("aria-pressed",String(savedOnly)); close(); refresh();
  });
  control("plus","확대",()=>{browse();adapter?.zoomBy(1);});
  control("minus","축소",()=>{browse();adapter?.zoomBy(-1);});
  const layer=control("layers","기본지도로 전환",()=>{
    hybrid=!hybrid;
    host.dataset.mapType=hybrid?"hybrid":"normal";
    adapter?.setMapType(hybrid?"hybrid":"normal");
    layer.setAttribute("aria-pressed",String(hybrid));
    layer.title=hybrid?"기본지도로 전환":"실사지도로 전환";
    layer.setAttribute("aria-label",layer.title);
  });
  layer.setAttribute("aria-pressed","true");
  const choices=byId("browseModes").querySelectorAll("button");
  for(const choice of choices)choice.onclick=()=>switchMode(choice.dataset.modeChoice);

  function resize() {
    // The real SDK pins its host to inline pixel sizes. The parent is the
    // responsive layout authority, including split/full and mobile sheet.
    const width=panel.clientWidth,height=panel.clientHeight;
    panel.dataset.mapCompact=String(height>0&&height<285);
    if (map && width && height) adapter?.resize();
    if(initial && map && !feed.hidden && mode!=="list" && signature){
      initial=false;
      // Initial view is nationwide; location is requested by the explicit control.
    }
  }
  new ResizeObserver(resize).observe(panel);
  function switchMode(next) {
    if(mode==="split") origin=scrollY;
    mode=next;
    feed.dataset.mode=mode;
    if(mode==="list"){cancelLocation();close();}
    if(byId("detailDialog")?.open&&feed.dataset.detailOpen==="true"&&next!=="split")byId("detailDialog").close();
    for(const choice of choices)choice.setAttribute("aria-pressed",String(choice.dataset.modeChoice===(mode==="list"?"list":"split")));
    full.querySelector("path").setAttribute("d",mode==="full"?paths.back:paths.full);
    full.title=mode==="full"?"전체 지도 닫기":"전체 지도";
    full.setAttribute("aria-label",full.title);
    resize();
    if(mode==="split") scrollTo(0,origin);
    if(mode==="list") feed.scrollIntoView({block:"start",behavior:"instant"});
    refresh();
  }
  function close() {
    selectedRow=null;
    sheet.hidden=true; selected=""; sheet.replaceChildren();
  }
  function reset() {
    cancelLocation();
    close(); savedOnly=false;resetPending=true;
    bookmark.setAttribute("aria-pressed","false");
    resultFit.cancel();fitRequested=false;
  }
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape" || document.querySelector("dialog[open]") || feed.hidden)return;
    if(!sheet.hidden){close();refresh();}
    else if(mode!=="split")switchMode("split");
  });
  function show(group,focusedRow=null) {
    area.cancel();resultFit.cancel();
    cancelLocation();
    close();
    selectedRow=focusedRow;
    selected=group.id;

    sheet.hidden=false;
    sheet.scrollTop=0;
    const dismiss=document.createElement("button");
    dismiss.textContent="×"; dismiss.setAttribute("aria-label","위치 정보 닫기");
    dismiss.onclick=()=>{close();refresh();};
    sheet.append(dismiss);
    for(const row of group.rows){
      const b=document.createElement("button");
      const name=document.createElement("strong");
      name.textContent=row.title;
      const location=group.approximate ? (row.address || areaOf(row))+" · 단지 위치 미확인"
        : group.address+(group.representative?" · 단지 대표 위치":" · 공급 주소 위치");
      const period=document.createElement("span");
      period.className="period";
      period.textContent="접수 "+([...new Set([row.applyStart,row.applyEnd].filter(Boolean))].join(" ~ ") || "일정 원문 확인")+" · "+markerLabel([row],false,13,priceMode,tradeGroupControl.value);
      b.append(name,period,document.createTextNode(location+" · "+(row.totalUnits?row.totalUnits+"세대":row.type)+" · 상세 보기"));
      b.onclick=()=>detail(row.id);
      const add=document.createElement("button");add.type="button";add.className="map-add-compare";add.dataset.compareNotice=row.id;
      const sync=()=>{
        const active=compared(row.id);
        add.setAttribute("aria-pressed",String(active));
        add.textContent=active?"✓ 담김":"＋ 담기";
        add.setAttribute("aria-label",row.title+(active?" 비교함에서 빼기":" 비교함 담기"));
      };
      sync();add.onclick=()=>{compare(row.id);sync()};
      const item=document.createElement("div");item.className="map-result-row";item.append(b,add);sheet.append(item);
    }
    // Scrolling an open detail also selects a site. Keep the list and its
    // order intact while the map follows the active row.
    redrawMarkers();
  }
  function positions(row) {
    if(row.sites?.some(validSite))return row.sites.filter(validSite);
    const area=areaOf(row);
    if(!area)return [];
    const [lat,lng]=centers[area];
    return [{lat,lng,address:area+" · 행정구역 중심 (단지 위치 미확인)",approximate:true}];
  }
  const point = s=>new maps.LatLng(s.lat,s.lng);
  const key = saleSiteKey;
  function redrawMarkers(){
    if(map && !error && map.getProjection() && host.clientWidth)draw(visible);
  }
  const picker=createMarkerPicker(host,{
    choices:key=>markerLayer.group(key)?.rows.map(row=>({
      id:row.id,name:row.title,detail:[row.address,row.id].filter(Boolean).join(" · ")
    })),
    select(id,key){
      const group=markerLayer.group(key),row=group?.rows.find(item=>item.id===id);
      if(row){show(group,row);detail(id);}
    }
  });
  function draw(rows) {
    const groups=groupSaleSites(rows,positions);
    const labels=[];
    // Rank real sites in result order. Area centroids cannot represent a specific site.
    const bounds=nearbyRanks && !savedOnly && map.getBounds();
    const ranks=visibleMarkerRanks(groups.values(),g=>g.id,
      g=>bounds && !g.approximate && !g.representative && bounds.hasLatLng(point(g)));
    markerLayer.update(groups,group=>{
      const pos=point(group), active=selected===group.id, zoom=map.getZoom();
      const el=document.createElement("div");
      el.className="salePin"+(group.approximate?" approx":group.representative?" representative":"")+(active?" picked":zoom<11?" dot":"");
      const pin=document.createElement("i");
      pin.textContent=(group.representative && zoom>=11 ? "대표 " : "")+markerLabel(group.rows,group.approximate,zoom,priceMode,tradeGroupControl.value);
      if (!group.approximate && group.rows.length === 1 && zoom >= 11) {
        el.dataset.noticeId=group.rows[0].id;
        el.setAttribute("aria-label",group.rows[0].title+" "+pin.textContent);
        el.classList.add("price", getNoticePhase(group.rows[0]).id);
      }
      el.append(pin);
      const rank=ranks.get(group.id);
      if(rank){
        el.classList.remove("dot");
        el.dataset.hnRank=String(rank);
        el.dataset.hnKey=group.id;
        const chip=document.createElement("b");
        chip.className="hn-rank-chip";
        chip.textContent=rank+"위";
        el.append(chip);
        el.setAttribute("aria-label",chip.textContent+" "+(el.getAttribute("aria-label")||pin.textContent));
      }
      if(group.rows.some(row=>saved.has(row.id)))el.classList.add("bookmarked");
      const pixel=map.getProjection()?.fromCoordToOffset(pos);
      if(active || (zoom>=13 && pixel && !labels.some(p=>Math.abs(p.x-pixel.x)<160&&Math.abs(p.y-pixel.y)<60))){
        if(pixel)labels.push(pixel);
        const label=document.createElement("span");
        label.textContent=group.approximate?"권역 · "+areaOf(group.rows[0]):(active && selectedRow ? selectedRow.title : group.rows[0].title);
        el.append(label);
      }
      return {html:el.outerHTML,selected:active};
    });
  }
  function locate(id,expand=true) {
    const row=items.find(r=>r.id===id), site=row && positions(row)[0];
    if(!site||!map||error){if(expand)notify("지도를 표시할 수 없어요.");return false;}
    if(mode==="list")switchMode("split");
    // Focusing a result is not a new search around the zoomed-in marker.
    if(bounded && !areaBounds)areaBounds=map.getBounds();
    map.setCenter(point(site));map.setZoom(site.approximate?11:16);
    show({...site,id:key(site),rows:[row]},row);
    return true;
  }
  async function resolveSites(){
    if(pending || stopped || !maps?.Service?.geocode)return;
    pending=true;
    try {
      while(true){
        const needsLookup=r=>!r.sites?.length&&!attempted.has(r.id);
        const row=selectedRow && needsLookup(selectedRow) ? selectedRow : items.find(needsLookup);
        if(!row)break;
        attempted.add(row.id);
        for(const query of new Set(planQueries(row).queries)){
          if(!cache.has(query)){
            if(calls>=GEOCODE_LIMIT){stopped=true;break;}
            await new Promise(done=>setTimeout(done,GEOCODE_INTERVAL));
            if(stopped||!map)break;
            calls++;
            const result=await geocodeQueue(()=>lookup(maps,query));
            if(stopped||!map)break;
            cache.set(query,result);
            if(["api-error","timeout"].includes(result.status)){stopped=true;break;}
          }
          const site=cache.get(query)?.site;
          if(site){row.sites=[...(row.sites||[]),{...site,sourceUrl:row.officialUrl,representative:planQueries(row).representative}];}
          if(!isRepresentativeAddress(row.address) && row.sites?.length)break;
        }
        if(stopped)break;
        if(row===selectedRow && row.sites?.length && !feed.hidden)locate(row.id,false);
        else if(attempted.size%8===0)refresh();
      }
    } catch {error="주소 변환 연결 실패";}
    finally {
      pending=false;
      refresh();
    }
  }
  function update(rows,filter) {
    items=rows;
    const groupOptions=sameAreaGroups(rows),selectedGroup=tradeGroupControl.value;
    const validGroups=[...new Set([59,84,...groupOptions])].sort((a,b)=>a-b);
    const signatureGroups=validGroups.join(",");
    if(tradeGroupControl.dataset.groups!==signatureGroups){
     tradeGroupControl.dataset.groups=signatureGroups;
     tradeGroupControl.replaceChildren(...validGroups.map(g=>new Option(g+"㎡급",String(g))));
     tradeGroupControl.value=selectedGroup||"84";
     if(!tradeGroupControl.value)tradeGroupControl.value="84";
    }
    if(signature!==filter){
      const old=signature?JSON.parse(signature):null;
      const next=JSON.parse(filter);
      const intent=old && (old[3]!==next[3] || old[5]!==next[5])?'region':old && old[0]!==next[0] && next[0]?'keyword':'filter';
      resultFit.cancel();
      fitRequested=!resetPending&&shouldFitResults(intent);
      if(fitRequested){
        const keepNearby=nearbyRanks && intent==='filter';
        fallbackView.cancel();cancelLocation();clearArea();
        nearbyRanks=keepNearby;
      }
      signature=filter;close();
      const f=JSON.parse(filter),region=f[3],district=f[5],center=centers[region+" "+String(district||"").replace(/\s/g,"")]||centers[region];
      if(map&&!error&&!old&&!fitRequested){
        const params=new URLSearchParams(location.search);
        const lat=Number(params.get('mapLat')),lng=Number(params.get('mapLng')),zoom=Number(params.get('mapZoom'));
        if(lat>=32&&lat<=40&&lng>=123&&lng<=133&&Number.isInteger(zoom)&&zoom>=5&&zoom<=21){
          adapter.setView({center:{lat,lng},zoom});
          if(params.get('mapType')==='normal'&&hybrid)layer.click();
          const box=readSearchArea(params.get('area'));
          if(box){
            areaBounds=new maps.LatLngBounds(new maps.LatLng(box.south,box.west),new maps.LatLng(box.north,box.east));
            bounded=true;
          }
        }
        else
        if(center){map.setCenter(new maps.LatLng(...center));map.setZoom(district&&district!=="전체"?12:10);}
        else if(region==="전체"){map.setCenter(new maps.LatLng(36.1,127.8));map.setZoom(7);}
      }
    }
    resetPending=false;
    const source=savedOnly?rows.filter(r=>saved.has(r.id)):rows;
    if(fitRequested && adapter && !error){
      fitRequested=false;
      resultFit.request(source.flatMap(positions));
    }
    const located=source.filter(r=>r.sites?.length);
    const representative=located.filter(r=>r.sites.every(s=>s.representative)).length;
    const bounds=map&&!error?(areaBounds??map.getBounds()):null;
    const inMap=bounded && bounds;
    visible=inMap?source.filter(r=>positions(r).some(s=>bounds.hasLatLng(point(s)))):source;
    redrawMarkers();
    const missing=source.filter(r=>!r.sites?.length);
    note.disabled=!mapUnavailable&&(!map || !missing.length || !!error);
    note.onclick=mapUnavailable?()=>switchMode("list"):()=>show({id:"unlocated",approximate:true,rows:missing});
    note.textContent=error||(!map?"네이버 지도 연결 중":("단지 "+located.length+"/"+source.length+"건"+(representative?" · 대표 "+representative+"건":"")+(missing.length?" · 위치 미확인 "+missing.length+"건 보기":"")+(pending?" · 변환 중":stopped?" · 이번 화면 호출 한도/연결 확인":"")));
    byId("areaTitle").textContent=savedOnly?"관심":inMap?"지도 안":JSON.parse(filter)[3]==="전체"?"전국":JSON.parse(filter)[3];
    if(map && mode!=="list" && !pending && !stopped && !error && rows.some(r=>!r.sites?.length&&!attempted.has(r.id)))queueMicrotask(resolveSites);
    return visible;
  }
  document.querySelectorAll("[role=tab][data-view],[data-view-target]").forEach(button=>button.addEventListener("click",()=>{
    if(mode==="full")switchMode("split");
  }));
  const mapConfig={key:"etfcybk8vf",origin:null};
  const fail=window.navermap_authFailure=()=>{
    if(mapUnavailable)return;
    error="네이버 지도 연결 실패 · 목록으로 보기";mapUnavailable=true;stopped=true;
    // Establish fallback state before SDK teardown: a partially initialized
    // or auth-failed SDK can throw while removing its own event handlers.
    picker.close();
    const failedAdapter=adapter;adapter=null;map=null;
    cancelLocation();clearArea();close();
    panel.dataset.mapState="unavailable";
    panel.dataset.mapTiles="unverified";
    try {failedAdapter?.destroy();} catch {}
    for(const b of tools.querySelectorAll(".home,.plus,.minus,.layers"))b.disabled=true;
    area.detach();priceControl.disabled=true;tradeGroupControl.disabled=true;
    note.textContent=error;note.disabled=false;note.onclick=()=>switchMode("list");
    refresh();
  };
  async function initializeMap(){
    if(mapConfig.origin && window.location.origin!==mapConfig.origin)return fail();
    try {
      maps=await loadNaverSdk({key:mapConfig.key});
      if(mapUnavailable)return;
      adapter=createNaverAdapter({maps,host,center:{lat:36.1,lng:127.8},zoom:7,
        options:{minZoom:6,maxZoom:19,mapTypeId:maps.MapTypeId.HYBRID},
        icon:marker=>({content:marker.html,anchor:new maps.Point(24,32)})});
      if(mapUnavailable){adapter.destroy();adapter=null;return;}
      map=adapter.instance;
      host.dataset.mapType=hybrid?"hybrid":"normal";
      area.attach(adapter);
      markerLayer=createSaleMarkerLayer(adapter);
      adapter.on("marker",id=>{
        const group=markerLayer.group(id);
        if(!group || picker.open(id))return;
        show(group,group.rows.length===1?group.rows[0]:null);
        if(group.rows.length===1)detail(group.rows[0].id);
      });
      panel.dataset.mapState="ready";
      host.addEventListener("wheel",browse,{passive:true});
      host.addEventListener("touchstart",cancelLocation,{passive:true});
      adapter.on("drag",()=>{browse();close();});
      adapter.on("idle",()=>bounded && !areaBounds ? refresh() : redrawMarkers());
      maps.Event.addListener(map,"click",()=>{close();refresh();});
      // Tile timeout is not an authentication verdict. Keep the original
      // explicit authentication failure/list fallback and diagnose separately.
      adapter.ready.then(()=>{if(!mapUnavailable)panel.dataset.mapTiles="ready";},()=>{if(!mapUnavailable)panel.dataset.mapTiles="unverified";});
      signature=null;
      refresh();
      resize();
      const shared=new URLSearchParams(location.search);
      if(shared.get('mode')==='list'&&shared.has('mapLat')&&mode!=='list')switchMode('list');
    } catch {fail();}
  }
  // The host assigns its atlas facade only after createAtlas returns.
  // Even a synchronously rejected Preview origin must not re-enter renderFeed.
  queueMicrotask(initializeMap);
  function currentView(){
    if(!map)return null;
    const view={mapType:hybrid?'hybrid':'normal',mapLat:map.getCenter().lat(),mapLng:map.getCenter().lng(),mapZoom:map.getZoom()};
    if(bounded){
      const bounds=areaBounds??map.getBounds(),sw=bounds.getSW(),ne=bounds.getNE(),params=new URLSearchParams();
      writeSearchArea(params,{south:sw.lat(),west:sw.lng(),north:ne.lat(),east:ne.lng()});
      if(params.has('area'))view.area=params.get('area');
    }
    return view;
  }
  function preserveCamera(){
    resetPending=true;resultFit.cancel();fitRequested=false;
  }
  function showAddress(point){
    if(!adapter||error)return;
    cancelLocation();fallbackView.cancel();resultFit.cancel();fitRequested=false;clearArea();close();
    if(mode==='list')switchMode('split');
    resize();bounded=true;
    adapter.setView({center:{lat:point.lat,lng:point.lng},zoom:13});
    refresh();
  }
  return {currentView,update,resize,locate,reset,nationwide,searchVisibleArea,preserveCamera,showAddress,canNavigate:()=>!!adapter&&!error,selectCard:id=>mode==="split" && locate(id,false)};
}
