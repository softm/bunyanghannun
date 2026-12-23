import { centers } from "./centers.js";

export function areaOf(notice) {
  const { region, district = "", address = "" } = notice;
  const province = region === "광주특별시" && (/^전남 |^전라남도 /.test(address) || centers["전남 " + district]) ? "전남" : region;
  const city = district || address.split(/\s+/).slice(1).find(part=>/[시군구]$/.test(part)) || "";
  const key = province + " " + city.replace(/\s/g, "");
  if (Object.hasOwn(centers, key)) return key;
  return Object.hasOwn(centers, province) ? province : "";
}


export function queries(address="") {
  const raw = address.replace(/\s+/g," ").trim().replace(/전남광주통합특별시|광주특별시/g,"광주광역시");
  const parts = [raw,...Array.from(raw.matchAll(/\(([^)]+)\)/g),m=>m[1])];
  const result = new Set();
  for (const part of parts) {
    const match = part.match(/^([^()]*?(?:동\d*가?|읍|면|리|가|길|로)\s*산?\s*\d+(?:-\d+)?)(?=번지|일원|일대|[\s,.(외]|$)/);
    if (!match) continue;
    let query = match[1];
    if (part!==raw && !/^(서울|경기|인천|강원|충청|전라|경상|제주|세종|광주|대전|대구|부산|울산)/.test(query))
      query = raw.split(" ")[0]+" "+query;
    result.add(query);
    if (query.includes("제물포구")) result.add(query.replace("제물포구","중구"));
  }
  if (!result.size && /[A-Z0-9-]+\s*(?:BL|블록)/i.test(raw)) result.add(raw);
  return [...result];
}

export function matchesSite(query,address) {
  if(!address)return false;
  const normalize=value=>value.toUpperCase().replace(/블록|블럭/g,"BL")
    .replace(/([A-Z])-(?=\d)/g,"$1").replace(/\s+/g,"");
  const parcel=query.match(/([^\s]+(?:동\d*가?|읍|면|리|가|길|로))\s*(산?\s*\d+(?:-\d+)?)$/);
  if(parcel) {
    const target=normalize(parcel[0]);
    return address.split(/[,()]/).some(part=>normalize(part).endsWith(target));
  }
  const blocks=normalize(query).match(/[A-Z]+\d+(?:-\d+)?BL/g);
  if(blocks?.length!==1 || /[,·]/.test(query))return false;
  const city=query.split(/\s+/).slice(1).find(s=>/[시군구]$/.test(s));
  return !!city && address.includes(city) && normalize(address).match(/[A-Z]+\d+(?:-\d+)?BL/g)?.includes(blocks[0]);
}

function lookup(maps,query) {
  return new Promise(resolve=>{
    const timeout = setTimeout(()=>resolve(null),6500);
    maps.Service.geocode({query},(status,response)=>{
      clearTimeout(timeout);
      const rows = response?.v2?.addresses || [];
      if (status!==maps.Service.Status.OK || rows.length!==1) return resolve(null);
      const row = rows[0], lat=Number(row.y), lng=Number(row.x);
      const matches = [row.jibunAddress,row.roadAddress].some(a=>matchesSite(query,a));
      resolve(matches && lat>33 && lat<39 && lng>124 && lng<132 ? {lat,lng,address:query} : null);
    });
  });
}

export function createAtlas(detail, refresh, saved) {
  const byId = id=>document.getElementById(id);
  const host=byId("estateMap"), panel=host.parentElement, sheet=byId("mapSheet");
  const note=byId("mapNote"), feed=byId("feedView"), tools=byId("mapTools");
  let maps,map,items=[],signature,selected="",mode="split",bounded=false,hybrid=true;
  let markers=[], pending=false, error="", savedOnly=false, origin=0;
  const attempted=new Set(), cache=new Map();
  const cacheKey="bunyanghannun:map-address:v2";
  try {
    const stored=JSON.parse(localStorage.getItem(cacheKey));
    if(stored?.until>Date.now()) for(const [q,site] of stored.points) {
      if(site?.lat>33 && site.lat<39 && site.lng>124 && site.lng<132)cache.set(q,site);
    }
  } catch { /* Storage may be unavailable in a WebView. */ }
  const paths={
    plus:"M5 12h14M12 5v14",minus:"M5 12h14",
    layers:"m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5",
    full:"M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6",
    back:"m15 5-7 7 7 7",search:"M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-2 4 7 7",
    saved:"M6 3h12v18l-6-4-6 4Z",list:"M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",
    home:"M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0"
  };
  function control(name,label,action) {
    const b=document.createElement("button");
    b.type="button"; b.className=name; b.onclick=action;
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
    b.title=label; b.setAttribute("aria-label",label); tools.append(b);
    return b;
  }
  const full=control("full","전체 지도",()=>switchMode(mode==="full"?"split":"full"));
  control("search","단지 검색",()=>{switchMode("split");byId("searchInput").focus();});
  control("home","전국 보기",()=>{reset();refresh();});
  const bookmark=control("saved","관심 단지만 표시",()=>{
    savedOnly=!savedOnly; bookmark.setAttribute("aria-pressed",String(savedOnly)); close(); refresh();
  });
  control("plus","확대",()=>{bounded=true;map?.setZoom(map.getZoom()+1);});
  control("minus","축소",()=>{bounded=true;map?.setZoom(map.getZoom()-1);});
  const layer=control("layers","기본지도로 전환",()=>{
    hybrid=!hybrid;
    map?.setMapTypeId(hybrid?maps.MapTypeId.HYBRID:maps.MapTypeId.NORMAL);
    layer.setAttribute("aria-pressed",String(hybrid));
    layer.title=hybrid?"기본지도로 전환":"실사지도로 전환";
    layer.setAttribute("aria-label",layer.title);
  });
  layer.setAttribute("aria-pressed","true");
  const list=control("list","목록 보기",()=>switchMode("list"));
  byId("returnMap").onclick=()=>switchMode("split");

  function resize() {
    if (map && host.clientWidth && (map.getSize().width!==host.clientWidth || map.getSize().height!==host.clientHeight)) map.setSize(new maps.Size(host.clientWidth,host.clientHeight));
  }
  new ResizeObserver(resize).observe(host);
  function switchMode(next) {
    if(mode==="split") origin=scrollY;
    mode=next;
    feed.dataset.mode=mode;
    byId("returnMap").hidden=mode!=="list";
    full.querySelector("path").setAttribute("d",mode==="full"?paths.back:paths.full);
    full.title=mode==="full"?"전체 지도 닫기":"전체 지도";
    full.setAttribute("aria-label",full.title);
    resize();
    if(mode==="split") scrollTo(0,origin);
    if(mode==="list") feed.scrollIntoView({block:"start"});
    refresh();
  }
  function close() {
    sheet.hidden=true; selected=""; sheet.replaceChildren();
  }
  function reset() {
    close(); bounded=false; savedOnly=false;
    bookmark.setAttribute("aria-pressed","false");
    if(map) {map.setCenter(new maps.LatLng(36.1,127.8));map.setZoom(7);}
  }
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape" || document.querySelector("dialog[open]") || feed.hidden)return;
    if(!sheet.hidden){close();refresh();}
    else if(mode!=="split")switchMode("split");
  });
  function show(group) {
    close();
    selected=group.id;
    if(mode==="split" && innerWidth<=760)switchMode("full");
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
        : group.address+(group.representative?" · 단지 대표 위치":"");
      b.append(name,document.createTextNode(location+" · "+(row.totalUnits?row.totalUnits+"세대":row.type)+" · 상세 보기"));
      b.onclick=()=>detail(row.id);
      sheet.append(b);
    }
    refresh();
    if(mode==="split" && group.id!=="unlocated") {
      const card=[...byId("noticeGrid").children].find(c=>c.dataset.cardId===group.rows[0].id);
      card?.scrollIntoView({block:"nearest"});
    }
  }
  function positions(row) {
    if(row.sites?.length)return row.sites;
    const area=areaOf(row);
    if(!area)return [];
    const [lat,lng]=centers[area];
    return [{lat,lng,address:area+" · 행정구역 중심 (단지 위치 미확인)",approximate:true}];
  }
  const point = s=>new maps.LatLng(s.lat,s.lng);
  const key = s=>s.lat+","+s.lng;
  function draw(rows) {
    markers.forEach(m=>m.setMap(null));markers=[];
    const groups=new Map();
    for(const row of rows)for(const site of positions(row)){
      const id=key(site);
      if(!groups.has(id))groups.set(id,{...site,id,rows:[]});
      groups.get(id).rows.push(row);
    }
    const labels=[];
    for(const group of groups.values()){
      const pos=point(group), active=selected===group.id, zoom=map.getZoom();
      const el=document.createElement("div");
      el.className="salePin"+(group.approximate?" approx":"")+(active?" picked":zoom<11?" dot":"");
      const pin=document.createElement("i");
      pin.textContent=group.rows.length>1?group.rows.length:group.approximate?"권역":"분";
      el.append(pin);
      if(group.rows.some(row=>saved.has(row.id)))el.classList.add("bookmarked");
      const pixel=map.getProjection()?.fromCoordToOffset(pos);
      if(active || (zoom>=13 && pixel && !labels.some(p=>Math.abs(p.x-pixel.x)<160&&Math.abs(p.y-pixel.y)<60))){
        if(pixel)labels.push(pixel);
        const label=document.createElement("span");label.textContent=group.approximate?"권역 · "+areaOf(group.rows[0]):group.rows[0].title;
        el.append(label);
      }
      const marker=new maps.Marker({map,position:pos,title:group.rows[0].title,zIndex:active?4200:100,
        icon:{content:el.outerHTML,anchor:new maps.Point(24,32)}});
      maps.Event.addListener(marker,"click",()=>show(group));
      markers.push(marker);
    }
  }
  function locate(id) {
    const row=items.find(r=>r.id===id), site=row && positions(row)[0];
    if(!site||!map){note.textContent="지도 연결을 확인하세요";return;}
    switchMode("full");
    map.setCenter(point(site));map.setZoom(site.approximate?11:16);
    show({...site,id:key(site),rows:[row]});
  }
  async function resolveSites(){
    if(pending || !maps?.Service?.geocode)return;
    pending=true;
    try {
      while(true){
        const row=items.find(r=>!r.sites?.length&&!attempted.has(r.id));
        if(!row)break;
        attempted.add(row.id);
        for(const query of new Set([...queries(row.siteQuery),...queries(row.address)])){
          if(!cache.has(query)){
            await new Promise(done=>setTimeout(done,250));
            cache.set(query,await lookup(maps,query));
          }
          const site=cache.get(query);
          if(site){row.sites=[{...site,sourceUrl:query===row.siteQuery ? row.siteSource : row.officialUrl}];break;}
        }
        if(attempted.size%8===0)refresh();
      }
    } catch {error="주소 변환 연결 실패";}
    finally {
      try {
        const points=[...cache].filter(([,site])=>site).slice(-600);
        localStorage.setItem(cacheKey,JSON.stringify({until:Date.now()+86400000,points}));
      } catch { /* Continue with the in-memory results. */ }
      pending=false;
      refresh();
    }
  }
  function update(rows,filter) {
    items=rows;
    if(signature!==filter){
      signature=filter;bounded=false;close();
      const center=centers[JSON.parse(filter)[3]];
      if(map && center){map.setCenter(new maps.LatLng(...center));map.setZoom(10);}
    }
    const source=savedOnly?rows.filter(r=>saved.has(r.id)):rows;
    const located=source.filter(r=>r.sites?.length);
    const bounds=map?.getBounds();
    const visible=bounded&&bounds?source.filter(r=>positions(r).some(s=>bounds.hasLatLng(point(s)))):source;
    if(map && map.getProjection() && host.clientWidth)draw(visible);
    list.title="목록 보기 · "+visible.length+"건";
    list.setAttribute("aria-label",list.title);
    list.dataset.count=visible.length;
    const missing=source.filter(r=>!r.sites?.length);
    note.disabled=!map || !missing.length || !!error;
    note.onclick=()=>show({id:"unlocated",approximate:true,rows:missing});
    note.textContent=error||(!map?"네이버 지도 연결 중":("단지 "+located.length+"/"+source.length+"건"+(missing.length?" · 위치 미확인 "+missing.length+"건 보기":"")+(pending?" · 변환 중":"")));
    byId("areaTitle").textContent=savedOnly?"관심":bounded?"지도 안":JSON.parse(filter)[3]==="전체"?"전국":JSON.parse(filter)[3];
    if(map && !pending && !error && rows.some(r=>!r.sites?.length&&!attempted.has(r.id)))queueMicrotask(resolveSites);
    return selected ? [...visible].sort((a,b)=>Number(positions(b).some(s=>key(s)===selected)||false)-Number(positions(a).some(s=>key(s)===selected)||false)) : visible;
  }
  document.querySelectorAll("[data-view],[data-view-target]").forEach(button=>button.addEventListener("click",()=>{
    if(mode!=="split")switchMode("split");
  }));
  const script=document.createElement("script");
  script.src="https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=etfcybk8vf&submodules=geocoder";
  script.onerror=window.navermap_authFailure=()=>{error="네이버 지도 연결 실패 · 목록을 이용하세요";note.textContent=error;};
  script.onload=()=>{
    maps=window.naver?.maps;
    if(!maps?.Map || error)return script.onerror();
    map=new maps.Map(host,{center:new maps.LatLng(36.1,127.8),zoom:7,minZoom:6,maxZoom:19,mapTypeId:maps.MapTypeId.HYBRID});
    host.addEventListener("wheel",()=>{bounded=true;},{passive:true});
    maps.Event.addListener(map,"dragstart",()=>{bounded=true;close();});
    maps.Event.addListener(map,"idle",refresh);
    maps.Event.addListener(map,"click",()=>{close();refresh();});
    let retries=0;
    const ready=setInterval(()=>{
      if(maps.Service?.geocode || ++retries>20){
        clearInterval(ready);
        if(!maps.Service?.geocode)error="네이버 주소 변환 모듈 연결 실패";
        refresh();
      }
    },500);
    signature=null;
    refresh();
  };
  document.head.append(script);
  return {update,resize,locate,reset};
}
