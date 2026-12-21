export function supplySites(html) {
  const points = new Map();
  for (const [,i,y] of html.matchAll(/var\s+lat_(\d+)\s*=\s*["']([\d.]+)["']/g)) {
    const x = html.match(new RegExp("var\\s+lng_"+i+"\\s*=\\s*[\"']([\\d.]+)"))?.[1];
    const address = html.match(new RegExp("var\\s+contentString_"+i+"\\s*=.*?<div[^>]*>([^<]+)</div>"))?.[1]?.trim();
    const lat = Number(y), lng = Number(x);
    if (address && lat>33 && lat<39 && lng>124 && lng<132)
      points.set(lat+","+lng, {lat,lng,address});
  }
  return [...points.values()];
}

import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

export async function attachSites(notices, previous) {
  const seed = JSON.parse(await readFile(new URL("./lh-sites.json",import.meta.url),"utf8"));
  const cache = new Map(previous.filter(n=>n.sites?.length).map(n=>[n.officialUrl,n.sites]));
  for (const notice of notices) {
    if (notice.source !== "lh") continue;
    const url = notice.officialUrl;
    if (!/^https:\/\/apply\.lh\.or\.kr\/lhapply\/apply\/wt\/wrtanc\/selectWrtancInfo\.do\?/.test(url)) continue;
    let sites = cache.get(url) || seed[url];
    if (!sites?.length) {
      try {
        await pause(400);
        const response = await fetch(url,{signal:AbortSignal.timeout(6000),redirect:"error"});
        if (response.ok) sites = supplySites(await response.text());
      } catch { /* Keep the notice available at regional precision. */ }
    }
    if (!sites?.length) continue;
    notice.sites = sites;
    if (sites.length === 1) {
      notice.address = sites[0].address;
      notice.district ||= notice.address.split(/\s+/).slice(1).find(s=>/[시군구]$/.test(s)) || "";
    }
  }
  console.log("LH 공급 위치 확인",notices.filter(n=>n.sites?.length).length);
}
