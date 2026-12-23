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
 return [...new Set(Array.isArray(requested)?requested:[])].filter(id=>ids.has(id)).slice(0,limit);
}

// Same nominal exclusive-m² class, retaining exact model area/type and price basis.
export function comparableModels(notice){
 const summary=unitPriceSummary(notice);
 return summary.rows.flatMap((r,i)=>{
  const m=notice.models[i], area=positiveNumber(m.exclusiveArea);
  const price=positiveNumber(notice.source==="lh"?m.averagePriceTenThousand:m.priceTenThousand);
  return r.exclusive&&area&&price?[{housingType:m.housingType,group:Math.floor(area),area,price,exclusive:r.exclusive,supply:r.supply,basis:summary.basis}]:[];
 });
}
export function sameAreaGroups(notices){
 return [...new Set(notices.flatMap(n=>comparableModels(n).map(m=>m.group)))].sort((a,b)=>a-b);
}
export const UNIT_SORT_MODES=Object.fromEntries(["applyhome","lh"].flatMap(source=>["exclusive","supply"].flatMap(area=>["Asc","Desc"].map(dir=>[source+"Unit"+area[0].toUpperCase()+area.slice(1)+dir,{source,area,desc:dir==="Desc"}]))));
export function unitSortValue(notice,mode){
 const spec=UNIT_SORT_MODES[mode];
 return spec&&notice.source===spec.source?unitPriceSummary(notice)[spec.area]?.min??null:null;
}
export function normaliseCompared(value){
 return Array.isArray(value)?[...new Set(value.filter(v=>typeof v==="string"))].slice(0,COMPARE_LIMIT):null;
}

// Benchmark only within the same official price basis AND same nominal exclusive-area class.
// Each model retains the published area; the benchmark is the lowest eligible model
// from at least two distinct selected notices, not a sale/market valuation.
export function sameAreaPriceDifferences(notices,group){
 const result=new Map(),buckets=new Map();
 for(const n of notices)for(const m of comparableModels(n).filter(m=>m.group===Number(group))){
  const rows=buckets.get(m.basis)||[];rows.push({id:n.id,...m});buckets.set(m.basis,rows);
 }
 for(const rows of buckets.values()){
  if(new Set(rows.map(r=>r.id)).size<2)continue;
  const min=Math.min(...rows.map(r=>r.price));
  for(const r of rows){const values=result.get(r.id)||[];values.push({...r,baseline:min,difference:r.price-min});result.set(r.id,values);}
 }
 return result;
}
export function comparisonFromUrl(url){
 const p=new URL(url).searchParams;
 const ids=[...new Set(p.getAll("compare").filter(id=>id.length>0&&id.length<=300&&!/[\u0000-\u001f]/.test(id)))].slice(0,COMPARE_LIMIT);
 const area=p.get("compareArea")||"";
 const radius=p.get("compareRadius"),year=p.get("compareYear"),band=p.get("compareBand");
 return ids.length?{ids,area:/^\d{1,3}$/.test(area)?area:"",...(["1","3","5"].includes(radius)?{radius}:{}),...(/^\d{4}$/.test(year||"")?{year}:{}),...(["1","3","5"].includes(band)&&+band<=+(["1","3","5"].includes(radius)?radius:3)?{band}:{})}:null;
}
export function comparisonUrl(url,ids,area,radius="3",year="",band=""){
 const u=new URL(url);const demo=u.searchParams.get("demo")==="1";u.search="";u.hash="";
 if(demo)u.searchParams.set("demo","1");
 u.searchParams.set("view","saved");
 for(const id of [...new Set(ids)].slice(0,COMPARE_LIMIT))if(typeof id==="string"&&id.length<=300&&id.length>0&&!/[\u0000-\u001f]/.test(id))u.searchParams.append("compare",id);
 if(/^\d{1,3}$/.test(String(area)))u.searchParams.set("compareArea",String(area));
 if(["1","5"].includes(String(radius)))u.searchParams.set("compareRadius",String(radius));
 if(/^\d{4}$/.test(String(year)))u.searchParams.set("compareYear",String(year));
 if(["1","3","5"].includes(String(band))&&+band<=+radius)u.searchParams.set("compareBand",String(band));
 return u.toString();
}
