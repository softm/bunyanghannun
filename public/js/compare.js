import { positiveNumber } from "./quality.js";
export const PYEONG_M2=400/121;
export const COMPARE_LIMIT=4;
export function unitPriceSummary(notice){
 const models=Array.isArray(notice.models)?notice.models:[];
 const basis=notice.source==="applyhome"?"주택형별 최고 공급금액":notice.source==="lh"&&notice.priceBasis==="lh-average"?"주택형별 평균분양가격":null;
 const office=notice.subtype==="오피스텔"||notice.source==="lh"&&/오피스텔/.test(notice.title||"");
 const eligible=basis&&!notice.priceUnitIssue&&!notice.supersededBy&&!notice.stale&&notice.areaBasis==="exclusive-v2";
 const rows=eligible?models.map(m=>{
  const price=positiveNumber(notice.source==="lh"?m.averagePriceTenThousand:m.priceTenThousand);
  // Variant price is not linked to individual subtype in the official structured API.
  // Do not turn one housing-type maximum into a subtype transaction price.
  const ex=m.areaVariants?.length?null:positiveNumber(m.exclusiveArea);
  const su=office||m.areaVariants?.length?null:positiveNumber(m.supplyArea);
  const rate=area=>price&&area?price*PYEONG_M2/area:null;
  return {housingType:m.housingType,exclusive:rate(ex),supply:ex&&su&&su>=ex?rate(su):null};
 }):[];
 const range=key=>{const v=rows.map(r=>r[key]).filter(Number.isFinite);return v.length?{min:Math.min(...v),max:Math.max(...v),count:v.length,total:models.length}:null;};
 return {basis:eligible?basis:null,exclusive:range("exclusive"),supply:range("supply"),rows};
}
export function formatUnitPrice(range){
 if(!range)return "산출 불가";
 const fmt=v=>Math.round(v).toLocaleString("ko-KR");
 return (Math.round(range.min)===Math.round(range.max)?fmt(range.min):fmt(range.min)+"~"+fmt(range.max))+"만원/평"+(range.count<range.total?" ("+range.count+"/"+range.total+"개 주택형)":"");
}
export function selectCompared(saved,requested,limit=COMPARE_LIMIT){
 const ids=new Set(saved.map(n=>n.id));
 return [...new Set(requested||[])].filter(id=>ids.has(id)).slice(0,limit);
}
