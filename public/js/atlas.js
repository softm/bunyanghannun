import { centers } from "./centers.js";

export function areaOf(notice) {
  const { region, district = "", address = "" } = notice;
  const province = region === "광주특별시" && (/^전남 |^전라남도 /.test(address) || centers["전남 " + district]) ? "전남" : region;
  const city = district || address.split(/\s+/).slice(1).find(part=>/[시군구]$/.test(part)) || "";
  const key = province + " " + city.replace(/\s/g, "");
  if (Object.hasOwn(centers, key)) return key;
  return Object.hasOwn(centers, province) ? province : "";
}

export function createAtlas(select, openDetail) {
  const L = window.L;
  const note = document.getElementById("mapNote");
  const home = document.getElementById("mapHome");
  if (!L) {
    note.textContent = "지도를 열 수 없습니다. 목록을 이용하세요.";
    home.hidden = true;
    return () => {};
  }
  const map = L.map("estateMap", {minZoom:5, maxZoom:16, zoomSnap:0.25, scrollWheelZoom:false, zoomControl:false});
  L.control.zoom({position:"topright"}).addTo(map);
  const pins = L.layerGroup().addTo(map);
  let groups = new Map(), selected = "", previous, failed = false;
  const sites = new Map();
  const position = key => sites.get(key)?.point || centers[key];
  function caption() {
    const missing = groups.get("") || 0;
    note.textContent = failed ? "배경 지도 연결 실패 · 목록에서 확인하세요" :
      "민트 단지 위치 "+sites.size+"곳 · 남색 지역 요약" + (missing ? " · 위치 미상 " + missing + "건은 목록에 표시" : "");
  }
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom:16
  }).on("tileerror", () => { failed = true; caption(); })
    .on("tileload", () => { failed = false; caption(); }).addTo(map);
  function draw() {
    pins.clearLayers();
    const clusters = [];
    for (const [key,count] of groups) {
      if (!key) continue;
      const point = map.latLngToContainerPoint(position(key));
      if (!map.getBounds().contains(position(key))) continue;
      const near = clusters.find(c => Math.abs(c.point.x-point.x)<92 && Math.abs(c.point.y-point.y)<48);
      if (near) {
        near.keys.push(key);
        near.count += count;
      } else clusters.push({point,keys:[key],count});
    }
    for (const {keys,count} of clusters) {
      const key = keys[0];
      const site = keys.length===1 && sites.get(key);
      const label = keys.length > 1 ? keys.length+"곳" : site ? "단지" : key.split(" ").at(-1);
      const el = document.createElement("span");
      el.textContent = label;
      const number = document.createElement("b");
      number.textContent = count;
      el.append(number);
      const icon = L.divIcon({html:el,className:"areaPin"+(site?" exact":"")+(keys.includes(selected)?" chosen":""),iconSize:[92,48]});
      const marker = L.marker(position(key),{icon,title:site ? site.address : label+" · "+count+"건"});
      marker.on("add",()=>marker.getElement().setAttribute("aria-label",marker.options.title)).addTo(pins);
      marker.on("click",()=>{
        if (keys.length>1 && map.getZoom()<16) {
          map.fitBounds(keys.map(position),{padding:[60,60],maxZoom:16});
          return;
        }
        if (site && site.items.length===1) return openDetail(site.items[0].id);
        if (site || keys.length>1) {
          const list = document.createElement("div");
          for (const k of keys) {
            const match = sites.get(k);
            for (const item of match?.items || [null]) {
              const button = document.createElement("button");
              button.className = "pinChoice";
              button.textContent = item ? item.title : k;
              button.onclick = () => { map.closePopup(); item ? openDetail(item.id) : select(k); };
              list.append(button);
            }
          }
          L.popup({maxHeight:200}).setLatLng(position(key)).setContent(list).openOn(map);
          return;
        }
        select(key);
      });
    }
  }
  function focus(region) {
    const points = [...groups.keys()].filter(Boolean).map(position);
    if (selected) map.setView(centers[selected],11);
    else if (points.length) map.fitBounds(points,{paddingTopLeft:[54,64],paddingBottomRight:[66,54],maxZoom:10});
    else if (centers[region]) map.setView(centers[region],9);
    else map.fitBounds([[33.25,126.3],[38.5,129.6]]);
    draw();
  }
  home.onclick = () => { previous = null; select(""); };
  map.on("moveend",draw);
  new ResizeObserver(()=>map.invalidateSize()).observe(map.getContainer());
  return (items,area,region) => {
    groups = new Map();
    sites.clear();
    for (const item of items) {
      if (item.sites?.length) {
        for (const {lat,lng,address} of item.sites) {
          const id = lat+","+lng;
          if (!sites.has(id)) sites.set(id,{point:[lat,lng],address,items:[]});
          sites.get(id).items.push(item);
          groups.set(id,sites.get(id).items.length);
        }
        continue;
      }
      const key = areaOf(item);
      groups.set(key,(groups.get(key)||0)+1);
    }
    const signature = JSON.stringify([region,area,[...groups]]);
    selected = area;
    caption();
    if (signature !== previous) { map.closePopup(); focus(region); }
    previous = signature;
  };
}
