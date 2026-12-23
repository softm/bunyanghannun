import { comparableModels } from "./compare.js";
const SOURCE="https://www.data.go.kr/data/15126468/openapi.do";
const validPrice=v=>Number.isFinite(v)&&v>0;
const validMonth=m=>/^\d{4}(0[1-9]|1[0-2])$/.test(m);
export function attachRadiusTrades(notices,data,today){
 if(data?.schemaVersion!==1||data.scope!=="verified-parcel-radius-sample"||data.sourceUrl!==SOURCE||!/^\d{4}-\d{2}-\d{2}$/.test(data.generatedAt)||data.generatedAt>today||(Date.parse(today)-Date.parse(data.generatedAt))/86400000>2||!Array.isArray(data.months)||data.months.length!==12||new Set(data.months).size!==12||!data.months.every(validMonth))return;
 const monthIndex=m=>+m.slice(0,4)*12 + +m.slice(4);
 if(data.months.some((m,i)=>i&&monthIndex(data.months[i-1])-monthIndex(m)!==1))return;
 for(const n of notices){
  const row=data.notices?.[n.id];if(!row||!row.originAddress||n.address?.replace(/번지$/,"").trim()!==row.originAddress)continue;
  const groups={};
  for(const [g,radii] of Object.entries(row.groups||{})){
   if(!/^\d{1,3}$/.test(g))continue;
   const clean={};
   for(const radius of [1,3,5]){
    const r=radii[radius];
    if(!r||!Number.isInteger(r.count)||r.count<0||(r.count>=3?!validPrice(r.medianPrice):r.medianPrice!==null)||!Array.isArray(r.trend)||r.trend.length!==12||!Array.isArray(r.recent)||r.recent.length!==Math.min(r.count,10))continue;
    if(!r.trend.every((t,i)=>t.month===data.months[11-i]&&Number.isInteger(t.count)&&t.count>=0&&(t.count>=3?validPrice(t.medianPrice):t.medianPrice===null))||r.trend.reduce((s,t)=>s+t.count,0)!==r.count)continue;
    if(!r.recent.every(t=>typeof t.apartment==="string"&&typeof t.address==="string"&&t.address!==row.originAddress&&/^[a-f0-9]{24}$/.test(t.locationId)&&Number.isFinite(t.distanceKm)&&t.distanceKm>=0&&t.distanceKm<=radius&&validPrice(t.price)&&Number.isFinite(t.area)&&Math.floor(t.area)===+g&&Number.isInteger(t.floor)&&Number.isInteger(t.buildYear)&&/^\d{4}-\d{2}-\d{2}$/.test(t.contractDate)&&t.contractDate<=today&&t.buildYear<+t.contractDate.slice(0,4)&&data.months.includes(t.contractDate.slice(0,7).replace("-",""))&&t.cancelled!==true))continue;
    clean[radius]=r;
   }
   if(Object.keys(clean).length)groups[g]=clean;
  }
  n.radiusTradeSnapshot={groups,originAddress:row.originAddress,generatedAt:data.generatedAt,coverage:data.coverage||{}};
 }
}
export function radiusComparison(n,group,radius){
 if(![1,3,5].includes(+radius)||n.stale||n.supersededBy||n.subtype==="오피스텔"||/오피스텔|토지임대부/.test(n.title||""))return null;
 const snapshot=n.radiusTradeSnapshot,trade=snapshot?.groups?.[group]?.[radius];
 const models=comparableModels(n).filter(m=>m.group===+group);
 if(!trade||!models.length)return null;
 return {snapshot,trade,models:models.map(m=>({...m,difference:trade.medianPrice===null?null:m.price-trade.medianPrice,percent:trade.medianPrice===null?null:(m.price-trade.medianPrice)/trade.medianPrice*100}))};
}
