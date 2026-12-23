import { comparableModels } from "./compare.js";
import { officialSite } from "./quality.js";
import { planQueries, matchesSite } from "./atlas.js";

const addressKey=n=>{const p=planQueries(n);return p.status==="ready"&&!p.representative&&p.queries.length===1?p.queries[0].replace(/\s+/g,""):"";};
function exactPoint(n){
 const p=planQueries(n);
 if(p.status!=="ready"||p.representative||p.queries.length!==1)return null;
 const sites=(n.sites||[]).filter(s=>!s.representative&&!s.approximate&&officialSite(s,n)&&matchesSite(p.queries[0],s.address));
 return sites.length===1?sites[0]:null;
}
export function distanceKm(a,b){
 const rad=v=>v*Math.PI/180,dlat=rad(b.lat-a.lat),dlng=rad(b.lng-a.lng);
 const h=Math.sin(dlat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dlng/2)**2;
 return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
const sameDistrict=(a,b)=>a.region&&a.region===b.region&&a.district&&a.district===b.district;
// Same official price basis and nominal area; different notices of the same site excluded.
export function nearbyComparable(origin,notices,group,{radius=10,limit=8}={}){
 const base=comparableModels(origin).filter(m=>m.group===Number(group));
 if(!base.length||origin.subtype==="오피스텔")return [];
 const point=exactPoint(origin),key=addressKey(origin),identity=origin.houseIdentity?.number,rows=[];
 for(const n of notices){
  if(n.id===origin.id||n.stale||n.supersededBy||n.subtype==="오피스텔"||identity&&n.houseIdentity?.number===identity||key&&addressKey(n)===key)continue;
  if(origin.address&&origin.address===n.address)continue;
  const models=comparableModels(n).filter(m=>m.group===Number(group)&&m.basis===base[0].basis);
  if(!models.length)continue;
  const target=exactPoint(n),km=point&&target?distanceKm(point,target):null;
  if(km!==null?km>radius:!sameDistrict(origin,n))continue;
  rows.push({notice:n,models,km,baseline:Math.min(...base.map(m=>m.price)),price:Math.min(...models.map(m=>m.price))});
 }
 rows.sort((a,b)=>(a.km??Infinity)-(b.km??Infinity)||a.price-b.price||a.notice.id.localeCompare(b.notice.id));
 const seen=new Set();return rows.filter(r=>{const k=addressKey(r.notice)||r.notice.houseIdentity?.number||r.notice.address||r.notice.id;if(seen.has(k))return false;seen.add(k);return true;}).slice(0,limit);
}
