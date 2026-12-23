import { officialSite, validSite } from "../public/js/quality.js";
export function supplySites(html) {
  const points = new Map();
  const locations = [...html.matchAll(/소재지\s*:\s*([^<]+)/g)].map(match=>match[1].trim());
  for (const [,i,y] of html.matchAll(/var\s+lat_(\d+)\s*=\s*["']([\d.]+)["']/g)) {
    const x = html.match(new RegExp("var\\s+lng_"+i+"\\s*=\\s*[\"']([\\d.]+)"))?.[1];
    const label = html.match(new RegExp("var\\s+contentString_"+i+"\\s*=.*?<div[^>]*>([^<]+)</div>"))?.[1]?.trim();
    const address = label?.includes("address_") ? html.match(new RegExp("var\\s+address_"+i+"\\s*=\\s*[\"']([^\"']+)"))?.[1] : label;
    const lat = Number(y), lng = Number(x);
    const location = address || locations[Number(i)];
    if (location && lat>33 && lat<39 && lng>124 && lng<132)
      points.set(lat+","+lng, {lat,lng,address:location});
  }
  return [...points.values()];
}

import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

export async function attachSites(notices, previous, htmlByUrl = new Map()) {
  const seed = JSON.parse(await readFile(new URL("./lh-sites.json",import.meta.url),"utf8"));
  const cache = new Map(previous.filter(n=>n.source === "lh").map(n=>[n.officialUrl,(n.sites || []).filter(site=>officialSite(site,n))]));
  for (const notice of notices) {
    if (notice.source !== "lh") continue;
    const url = notice.officialUrl;
    if (!/^https:\/\/apply\.lh\.or\.kr\/lhapply\/apply\/wt\/wrtanc\/selectWrtancInfo\.do\?/.test(url)) continue;
    let sites = htmlByUrl.has(url) ? supplySites(htmlByUrl.get(url)) : cache.get(url);
    if (!sites?.length) sites = cache.get(url) || seed[url];
    if (!sites?.length) {
      try {
        await pause(400);
        const response = await fetch(url,{signal:AbortSignal.timeout(6000),redirect:"error"});
        if (response.ok) sites = supplySites(await response.text());
      } catch { /* Keep the notice available at regional precision. */ }
    }
    if (!sites?.length) continue;
    sites = sites.filter(validSite).map(site=>({...site,sourceUrl: url}));
    if (!sites.length) continue;
    notice.sites = sites;
    if (sites.length === 1) {
      notice.address = sites[0].address;
      notice.district ||= notice.address.split(/\s+/).slice(1).find(s=>/[시군구]$/.test(s)) || "";
    }
  }
  console.log("LH 공급 위치 확인",notices.filter(n=>n.sites?.length).length);
}
