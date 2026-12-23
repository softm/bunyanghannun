import { comparableModels } from "./compare.js";
export const TRADE_SOURCE="https://www.data.go.kr/data/15126468/openapi.do";
export const TRADE_BASIC="https://www.data.go.kr/data/15126469/openapi.do";
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
export function attachTrades(notices,envelope,today){
 if(envelope?.schemaVersion!==1||!["ready","partial"].includes(envelope.status)||!datePattern.test(envelope.generatedAt)||envelope.generatedAt>today||!Array.isArray(envelope.months)||envelope.months.length!==3||envelope.months.some(m=>!/^\d{6}$/.test(m)))return;
 // A separate snapshot older than 45 days must not appear current.
 if((Date.parse(today)-Date.parse(envelope.generatedAt))/86400000>45)return;
 for(const n of notices){
  const link=envelope.notices?.[n.id],district=envelope.districts?.[link?.district];if(!link||!district||district.status!=="ready"||![TRADE_SOURCE,TRADE_BASIC].includes(district.sourceUrl)||!n.address?.startsWith(link.locality+" "))continue;
  const groups={};
  for(const [group,key] of Object.entries(link.groups||{})){
   if(key!==n.id+"|"+group||!/^\d{1,3}$/.test(group))continue;
   const r=envelope.groups?.[key];if(!r||!Number.isInteger(r.count)||r.count<1||!Number.isFinite(r.medianPrice)||r.medianPrice<=0||!Number.isFinite(r.minPrice)||!Number.isFinite(r.maxPrice)||r.minPrice<=0||r.minPrice>r.medianPrice||r.medianPrice>r.maxPrice||!Array.isArray(r.recent)||r.recent.length!==Math.min(r.count,10))continue;
   const valid=r.recent.every(t=>typeof t.apartment==="string"&&typeof t.dong==="string"&&link.locality===link.district+" "+t.dong&&Number.isFinite(t.area)&&Math.floor(t.area)===+group&&Number.isInteger(t.price)&&t.price>0&&Number.isInteger(t.floor)&&datePattern.test(t.contractDate)&&envelope.months.includes(t.contractDate.slice(0,7).replace("-",""))&&t.contractDate<=today&&Number.isInteger(t.buildYear)&&t.buildYear<+t.contractDate.slice(0,4)&&["중개거래","직거래","미확인"].includes(t.tradeType)&&t.cancelled!==true);
   if(valid)groups[group]=r;
  }
  n.tradeSnapshot={locality:link.locality,months:envelope.months,generatedAt:envelope.generatedAt,sourceUrl:district.sourceUrl,cancelledDistrict:district.cancelledCount??null,unknownCancellationDistrict:district.unknownCancellationCount??null,groups};
 }
}
export function tradeComparison(n,group){
 const models=comparableModels(n).filter(m=>m.group===Number(group));if(!models.length||n.subtype==="오피스텔"||/오피스텔|토지임대부/.test(n.title||"")||n.stale||n.supersededBy)return null;
 const snapshot=n.tradeSnapshot,trade=snapshot?.groups?.[group];if(!trade)return null;
 const median=trade.count>=3?trade.medianPrice:null;
 return {snapshot,trade,median,models:models.map(m=>({...m,difference:median===null?null:m.price-median,percent:median===null?null:(m.price-median)/median*100}))};
}
export function tradeMarker(n,group){
 const r=tradeComparison(n,group);
 return r?.median?String(group)+"급 실거래 "+(r.median>=10000?(r.median/10000).toFixed(4).replace(/0+$/,"").replace(/\.$/,"")+"억":r.median.toLocaleString("ko-KR")+"만"):"실거래 미확인";
}
