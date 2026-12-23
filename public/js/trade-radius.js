import { comparableModels } from "./compare.js";
const SOURCE="https://www.data.go.kr/data/15126468/openapi.do";
const validPrice=v=>Number.isFinite(v)&&v>0;
const BASIC="https://www.data.go.kr/data/15126469/openapi.do";
const verificationKinds=["forward-reverse","official-alias","forward-only","unverified"];
const count=v=>Number.isInteger(v)&&v>=0;
export function validCoverage(c){
 if(!c||![c.totalMonths,c.freshMonths,c.validTrades,c.locatedTrades].every(count)||c.freshMonths>c.totalMonths||c.locatedTrades>c.validTrades)return null;
 if(c.readyMonths!==undefined&&(!count(c.readyMonths)||c.readyMonths<c.freshMonths||c.readyMonths>c.totalMonths))return null;
 return {totalMonths:c.totalMonths,freshMonths:c.freshMonths,readyMonths:c.readyMonths??null,validTrades:c.validTrades,locatedTrades:c.locatedTrades,district:typeof c.district==="string"?c.district:null};
}
// Optional additive fields are validated independently; legacy snapshots remain readable.
export function validateBreakdown(r,radius,latestYear){
 const d=r.distribution,b=d?.histogram;
 const validD=r.count>=5&&d&&[d.minPrice,d.q1,d.q3,d.maxPrice].every(validPrice)&&d.minPrice<=d.q1&&d.q1<=r.medianPrice&&r.medianPrice<=d.q3&&d.q3<=d.maxPrice&&Array.isArray(b)&&b.length>=1&&b.length<=9&&b.every((x,i)=>x&&count(x.lower)&&count(x.upper)&&x.upper>x.lower&&count(x.count)&&(i===0||b[i-1].upper===x.lower))&&b[0].lower<=d.minPrice&&d.minPrice<b[0].upper&&b[0].count>0&&b.at(-1).lower<=d.maxPrice&&d.maxPrice<b.at(-1).upper&&b.at(-1).count>0&&b.reduce((a,x)=>a+x.count,0)===r.count;
 const segment=x=>x&&count(x.count)&&(x.count>=3?validPrice(x.medianPrice):x.medianPrice===null)&&(!validD||x.medianPrice===null||x.medianPrice>=d.minPrice&&x.medianPrice<=d.maxPrice);
 const y=r.buildYears,validY=Array.isArray(y)&&y.length<=200&&y.every((x,i)=>segment(x)&&x.count>0&&Number.isInteger(x.year)&&x.year>1800&&x.year<latestYear&&(i===0||y[i-1].year>x.year))&&y.reduce((a,x)=>a+x.count,0)===r.count;
 const bands=r.distanceBands,ends=[1,3,5].filter(n=>n<=radius);
 const validB=Array.isArray(bands)&&bands.length===ends.length&&bands.every((x,i)=>segment(x)&&x.fromKm===(ends[i-1]||0)&&x.toKm===ends[i])&&bands.reduce((a,x)=>a+x.count,0)===r.count;
 return {distribution:validD?d:null,buildYears:validY?y:null,distanceBands:validB?bands:null};
}
// Joint year × non-overlapping distance cells support exact recombination without
// interpolating histogram bars or publishing transaction addresses/identifiers.
function frequencyStats(freq){
 const entries=[...freq.entries()].sort((a,b)=>a[0]-b[0]),n=entries.reduce((s,x)=>s+x[1],0);
 const valueAt=i=>{let k=i;for(const [price,c] of entries){if(k<c)return price;k-=c;}return null;};
 const quantile=p=>{const i=(n-1)*p,j=Math.floor(i),a=valueAt(j),b=valueAt(Math.ceil(i));return a+(b-a)*(i-j);};
 const medianPrice=n>=3?quantile(.5):null;
 let distribution=null;
 if(n>=5){
  const low=entries[0][0],high=entries.at(-1)[0],step=Math.max(5000,Math.ceil((high-low+1)/8/5000)*5000),start=Math.floor(low/step)*step,bins=[];
  for(let x=start;x<=high;x+=step)bins.push({lower:x,upper:x+step,count:0});
  for(const [price,c] of entries)bins[Math.floor((price-start)/step)].count+=c;
  distribution={minPrice:low,q1:quantile(.25),q3:quantile(.75),maxPrice:high,histogram:bins};
 }
 return {count:n,medianPrice,distribution,entries};
}
function mergeCells(cells,year="",band=""){
 const freq=new Map();
 for(const c of cells)if((!year||c.year===+year)&&(!band||c.band===+band))for(const [p,n] of c.prices)freq.set(p,(freq.get(p)||0)+n);
 return frequencyStats(freq);
}
export function validatePriceCells(t,radius,latestYear){
 const cells=t.priceCells;
 if(!Array.isArray(cells)||cells.length>600)return null;
 const keys=new Set();let total=0;
 for(const c of cells){
  if(!c||!Number.isInteger(c.year)||c.year<1900||c.year>=latestYear||![1,3,5].includes(c.band)||c.band>radius||!Array.isArray(c.prices)||!c.prices.length)return null;
  const k=c.year+"|"+c.band;if(keys.has(k))return null;keys.add(k);
  let last=0;
  for(const p of c.prices){if(!Array.isArray(p)||p.length!==2||!Number.isInteger(p[0])||p[0]<=last||p[0]>=10000000||!Number.isSafeInteger(p[1])||p[1]<=0)return null;last=p[0];total+=p[1];if(total>t.count)return null;}
 }
 if(total!==t.count)return null;
 const stats=mergeCells(cells),d=t.distribution;
 if(stats.medianPrice!==t.medianPrice)return null;
 if(stats.distribution&&(!d||["minPrice","q1","q3","maxPrice"].some(k=>stats.distribution[k]!==d[k])||JSON.stringify(stats.distribution.histogram)!==JSON.stringify(d.histogram)))return null;
 if(t.buildYears===null||t.distanceBands===null)return null;
 for(const row of t.buildYears||[]){const x=mergeCells(cells,row.year);if(x.count!==row.count||x.medianPrice!==row.medianPrice)return null;}
 for(const row of t.distanceBands||[]){const x=mergeCells(cells,"",row.toKm);if(x.count!==row.count||x.medianPrice!==row.medianPrice)return null;}
 return cells;
}
export function priceAnalysis(t,models,year="",band="",radius=5){
 if(!t.priceCells)return null;
 if(year&&!/^\d{4}$/.test(String(year))||band&&(![1,3,5].includes(+band)||+band>+radius))return null;
 const stats=mergeCells(t.priceCells,year,band);
 const bands=[1,3,5].filter(x=>x<=+radius).map(toKm=>{const x=mergeCells(t.priceCells,year,toKm);return {fromKm:toKm===1?0:toKm===3?1:3,toKm,count:x.count,medianPrice:x.medianPrice};});
 return {...stats,distanceBands:bands,models:models.map(m=>{
  const atOrBelow=stats.entries.reduce((s,[p,n])=>s+(p<=m.price?n:0),0);
  return {...m,atOrBelow:stats.count>=5?atOrBelow:null,percentile:stats.count>=5?100*atOrBelow/stats.count:null};
 })};
}
export function reliabilityNotes(trade,snapshot){
 const notes=[];
 if(trade.count<5)notes.push("5건 미만 · 분위수 및 가격 분포 산출 보류");
 else if(trade.count<10)notes.push("10건 미만 · 표본 변화에 민감");
 if(trade.parcelCount===null)notes.push("필지 수 미확인");
 else if(trade.parcelCount<3)notes.push("3필지 미만 · 일부 단지에 표본 집중 가능");
 const c=snapshot.districtCoverage,g=snapshot.coverage;
 if(!c)notes.push("해당 시군구 수집률 미확인");
 else if(c.freshMonths<c.totalMonths)notes.push("해당 시군구 미수집·갱신 필요 월 존재");
 if(g&&g.freshMonths<g.totalMonths)notes.push("전체 대상지역 수집 미완료");
 if(!g||!g.validTrades)notes.push("전체 좌표 확인률 미확인");
 else if(g.locatedTrades<g.validTrades)notes.push("좌표 미확인 거래 제외");
 if(snapshot.originVerification!=="forward-reverse")notes.push("기준 단지 정·역검색 교차 검증 미확인");
 if(!trade.coordinateVerification)notes.push("표본 좌표 검증 구분 미확인");
 else if(trade.coordinateVerification["forward-reverse"]<trade.count)notes.push("표본 일부 또는 전체 정·역검색 교차 검증 미확인");
 return notes.length?notes:["현재 확인된 수집·좌표 항목에서 추가 경고 없음"];
}
function quality(r,radius){
 const v=r.coordinateVerification,d=r.distanceKm;
 const validV=v&&verificationKinds.every(k=>count(v[k]))&&verificationKinds.reduce((sum,k)=>sum+v[k],0)===r.count;
 const validD=r.count===0?d===null:d&&[d.min,d.median,d.max].every(Number.isFinite)&&0<=d.min&&d.min<=d.median&&d.median<=d.max&&d.max<=radius;
 return {coordinateVerification:validV?v:null,distanceKm:validD?d:null,parcelCount:count(r.parcelCount)&&r.parcelCount<=r.count&&(r.count===0||r.parcelCount>0)?r.parcelCount:null};
}
export function coordinateLabel(kind){
 return ({"forward-reverse":"법정동·지번 정·역검색 일치","official-alias":"공식 주소 이력·정검색 일치","forward-only":"주소 정검색 일치","unverified":"검증 상태 미확인"})[kind]||"검증 상태 미확인";
}
const validMonth=m=>/^\d{4}(0[1-9]|1[0-2])$/.test(m);
export function attachRadiusTrades(notices,data,today){
 if(data?.schemaVersion!==1||data.scope!=="verified-parcel-radius-sample"||data.sourceUrl!==SOURCE||!/^\d{4}-\d{2}-\d{2}$/.test(data.generatedAt)||data.generatedAt>today||(Date.parse(today)-Date.parse(data.generatedAt))/86400000>2||!Array.isArray(data.months)||data.months.length!==12||new Set(data.months).size!==12||!data.months.every(validMonth))return;
 const monthIndex=m=>+m.slice(0,4)*12 + +m.slice(4);
 if(data.months.some((m,i)=>i&&monthIndex(data.months[i-1])-monthIndex(m)!==1))return;
 for(const n of notices){
  const row=data.notices?.[n.id];if(!row||typeof row.originAddress!=="string"||!row.originAddress||n.address?.trim().replace(/번지$/,"").trim()!==(row.reportedOriginAddress??row.originAddress))continue;
  if(row.reportedOriginAddress&&(!verificationKinds.includes(row.originVerification)||row.originVerification==="unverified"))continue;
  const groups={};
  for(const [g,radii] of Object.entries(row.groups||{})){
   if(!/^\d{1,3}$/.test(g))continue;
   const clean={};
   for(const radius of [1,3,5]){
    const r=radii[radius];
    if(!r||!Number.isInteger(r.count)||r.count<0||(r.count>=3?!validPrice(r.medianPrice):r.medianPrice!==null)||!Array.isArray(r.trend)||r.trend.length!==12||!Array.isArray(r.recent)||r.recent.length!==Math.min(r.count,10))continue;
    if(!r.trend.every((t,i)=>t.month===data.months[11-i]&&Number.isInteger(t.count)&&t.count>=0&&(t.count>=3?validPrice(t.medianPrice):t.medianPrice===null))||r.trend.reduce((s,t)=>s+t.count,0)!==r.count)continue;
    if(!r.recent.every(t=>typeof t.apartment==="string"&&typeof t.address==="string"&&t.address!==row.originAddress&&/^[a-f0-9]{24}$/.test(t.locationId)&&Number.isFinite(t.distanceKm)&&t.distanceKm>=0&&t.distanceKm<=radius&&validPrice(t.price)&&Number.isFinite(t.area)&&Math.floor(t.area)===+g&&Number.isInteger(t.floor)&&Number.isInteger(t.buildYear)&&/^\d{4}-\d{2}-\d{2}$/.test(t.contractDate)&&t.contractDate<=today&&t.buildYear<+t.contractDate.slice(0,4)&&data.months.includes(t.contractDate.slice(0,7).replace("-",""))&&t.cancelled!==true))continue;
    const validated={...r,...quality(r,radius),...validateBreakdown(r,radius,+data.months[0].slice(0,4)+1)};
    clean[radius]={...validated,priceCells:validatePriceCells(validated,radius,+data.months[0].slice(0,4)+1),recent:r.recent.map(t=>({...t,coordinateVerification:verificationKinds.includes(t.coordinateVerification)?t.coordinateVerification:"unverified"}))};
   }
   if(Object.keys(clean).length)groups[g]=clean;
  }
  n.radiusTradeSnapshot={groups,originAddress:row.originAddress,generatedAt:data.generatedAt,coverage:validCoverage(data.coverage),districtCoverage:validCoverage(row.districtCoverage),originVerification:verificationKinds.includes(row.originVerification)?row.originVerification:"unverified",sourceUrls:Array.isArray(data.sourceUrls)?[...new Set(data.sourceUrls.filter(u=>u===SOURCE||u===BASIC))]:[]};
 }
}
export function radiusComparison(n,group,radius){
 if(![1,3,5].includes(+radius)||n.stale||n.supersededBy||n.subtype==="오피스텔"||/오피스텔|토지임대부/.test(n.title||""))return null;
 const snapshot=n.radiusTradeSnapshot,trade=snapshot?.groups?.[group]?.[radius];
 const models=comparableModels(n).filter(m=>m.group===+group);
 if(!trade||!models.length)return null;
 return {snapshot,trade,models:models.map(m=>({...m,difference:trade.medianPrice===null?null:m.price-trade.medianPrice,percent:trade.medianPrice===null?null:(m.price-trade.medianPrice)/trade.medianPrice*100}))};
}
