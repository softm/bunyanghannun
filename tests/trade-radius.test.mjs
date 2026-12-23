import test from "node:test";
import assert from "node:assert/strict";
import {attachRadiusTrades,radiusComparison,validCoverage,coordinateLabel,validateBreakdown,reliabilityNotes,validatePriceCells,priceAnalysis} from "../public/js/trade-radius.js";
const n={id:"a",title:"분양",source:"applyhome",address:"서울특별시 서초구 반포동 10",areaBasis:"exclusive-v2",models:[{housingType:"84A",exclusiveArea:84.92,priceTenThousand:60000}]};
const months=["202611","202610","202609","202608","202607","202606","202605","202604","202603","202602","202601","202512"];
function envelope(){const t={apartment:"기존",address:"서울특별시 서초구 반포동 11",locationId:"a".repeat(24),distanceKm:2,area:84.2,price:50000,floor:7,contractDate:"2026-11-15",buildYear:2020,tradeType:"중개거래"};const r={count:3,medianPrice:50000,recent:[t,t,t],trend:[...months].reverse().map(month=>({month,count:month==="202611"?3:0,medianPrice:month==="202611"?50000:null}))};return {schemaVersion:1,scope:"verified-parcel-radius-sample",sourceUrl:"https://www.data.go.kr/data/15126468/openapi.do",generatedAt:"2026-12-23",months,notices:{a:{originAddress:n.address,groups:{"84":{"3":r,"5":structuredClone(r)}}}}};}
test("radius comparison keeps sparse monthly gaps and signed price basis",()=>{let row=structuredClone(n);attachRadiusTrades([row],envelope(),"2026-12-23");const r=radiusComparison(row,84,3);assert.equal(r.models[0].difference,10000);assert.equal(r.models[0].percent,20);assert.equal(r.trade.trend[0].medianPrice,null);assert.equal(radiusComparison(row,84,1),null);});
test("wrong address, distance, stale snapshot, cancellation and wrong month fail closed",()=>{for(const change of [e=>e.notices.a.originAddress+="1",e=>e.generatedAt="2026-12-01",e=>e.notices.a.groups["84"]["3"].recent[0].distanceKm=4,e=>e.notices.a.groups["84"]["3"].recent[0].cancelled=true,e=>e.notices.a.groups["84"]["3"].trend[0].month="202611"]){const row=structuredClone(n),e=envelope();change(e);attachRadiusTrades([row],e,"2026-12-23");assert.equal(radiusComparison(row,84,3),null);}});

test("verified coverage, sample quality and signed comparisons preserve unknowns",()=>{
 const e=envelope(), row=structuredClone(n), r=e.notices.a.groups["84"]["3"];
 e.coverage={totalMonths:10,freshMonths:4,readyMonths:5,validTrades:100,locatedTrades:30};
 e.notices.a.districtCoverage={district:"서울특별시 서초구",totalMonths:12,freshMonths:4,readyMonths:5,validTrades:100,locatedTrades:30};
 e.notices.a.reportedOriginAddress=n.address;e.notices.a.originVerification="forward-only";
 r.parcelCount=1;r.distanceKm={min:2,median:2,max:2};r.coordinateVerification={"forward-reverse":2,"official-alias":0,"forward-only":1,unverified:0};
 row.models[0].priceTenThousand=50000;
 attachRadiusTrades([row],e,"2026-12-23");
 const c=radiusComparison(row,84,3);assert.equal(c.models[0].difference,0);
 assert.equal(c.snapshot.coverage.readyMonths,5);assert.equal(c.trade.parcelCount,1);assert.equal(c.trade.distanceKm.median,2);
 assert.equal(c.trade.coordinateVerification["forward-reverse"],2);assert.match(coordinateLabel(c.snapshot.originVerification),/정검색/);
 row.models[0].priceTenThousand=40000;assert.equal(radiusComparison(row,84,3).models[0].percent,-20);
 r.distanceKm.max=4;r.parcelCount=5;r.coordinateVerification["forward-only"]=8;e.coverage.locatedTrades=101;
 attachRadiusTrades([row],e,"2026-12-23");
 const bad=radiusComparison(row,84,3);assert.equal(bad.trade.distanceKm,null);assert.equal(bad.trade.parcelCount,null);assert.equal(bad.trade.coordinateVerification,null);assert.equal(bad.snapshot.coverage,null);
 assert.equal(validCoverage({totalMonths:3,freshMonths:3,readyMonths:2,validTrades:1,locatedTrades:1}),null);
});

test("validated quartiles, histogram and mutually exclusive bins fail closed independently",()=>{
 const r={count:5,medianPrice:30000,distribution:{minPrice:10000,q1:20000,q3:40000,maxPrice:50000,histogram:[{lower:10000,upper:35000,count:3},{lower:35000,upper:60000,count:2}]},buildYears:[{year:2020,count:2,medianPrice:null},{year:2010,count:3,medianPrice:30000}],distanceBands:[{fromKm:0,toKm:1,count:3,medianPrice:20000},{fromKm:1,toKm:3,count:2,medianPrice:null}]};
 const good=validateBreakdown(r,3,2026);
 assert.equal(good.distribution.q1,20000);assert.equal(good.buildYears[1].medianPrice,30000);assert.equal(good.distanceBands[1].count,2);
 for(const change of [x=>x.distribution.q1=40000,x=>x.distribution.histogram[1].count=1,x=>x.distribution.histogram[1].lower=30000]){
  const bad=structuredClone(r);change(bad);assert.equal(validateBreakdown(bad,3,2026).distribution,null);
 }
 r.buildYears[0].medianPrice=40000;r.distanceBands[1].fromKm=0;
 assert.equal(validateBreakdown(r,3,2026).buildYears,null);assert.equal(validateBreakdown(r,3,2026).distanceBands,null);
 assert.equal(validateBreakdown({count:3,medianPrice:5},1,2026).distribution,null);
});
test("reliability flags are evidence-based, not investment ratings",()=>{
 const notes=reliabilityNotes({count:4,parcelCount:1,coordinateVerification:{"forward-reverse":0}}, {districtCoverage:{freshMonths:1,totalMonths:2},coverage:{freshMonths:1,totalMonths:2,locatedTrades:2,validTrades:10},originVerification:"forward-only"});
 assert.ok(notes.some(x=>x.includes("5건 미만")));assert.ok(notes.some(x=>x.includes("미수집")));assert.ok(notes.some(x=>x.includes("교차 검증")));
});

test("joint year and distance price frequencies give exact inclusive ranks and fail closed",()=>{
 const r={count:7,medianPrice:40000,distribution:{minPrice:10000,q1:25000,q3:55000,maxPrice:70000,histogram:[{lower:10000,upper:20000,count:1},{lower:20000,upper:30000,count:1},{lower:30000,upper:40000,count:1},{lower:40000,upper:50000,count:1},{lower:50000,upper:60000,count:1},{lower:60000,upper:70000,count:1},{lower:70000,upper:80000,count:1}]},buildYears:[{year:2021,count:2,medianPrice:null},{year:2020,count:2,medianPrice:null},{year:2010,count:3,medianPrice:20000}],distanceBands:[{fromKm:0,toKm:1,count:3,medianPrice:20000},{fromKm:1,toKm:3,count:2,medianPrice:null},{fromKm:3,toKm:5,count:2,medianPrice:null}],priceCells:[{year:2010,band:1,prices:[[10000,1],[20000,1],[30000,1]]},{year:2020,band:3,prices:[[40000,1],[50000,1]]},{year:2021,band:5,prices:[[60000,1],[70000,1]]}]};
 assert.ok(validatePriceCells(r,5,2026));
 const a=priceAnalysis(r,[{price:40000},{price:9999},{price:70000}],"","",5);
 assert.equal(a.models[0].atOrBelow,4);assert.equal(a.models[1].percentile,0);assert.equal(a.models[2].percentile,100);
 const filtered=priceAnalysis(r,[{price:20000}],"2010","1",5);assert.equal(filtered.count,3);assert.equal(filtered.medianPrice,20000);assert.equal(filtered.models[0].percentile,null);assert.equal(filtered.distanceBands[1].count,0);
 assert.equal(priceAnalysis(r,[],"2020","1",5).count,0);
 const malformed=structuredClone(r);malformed.priceCells[0].prices[0][1]=2;assert.equal(validatePriceCells(malformed,5,2026),null);
 const tie={priceCells:[{year:2020,band:1,prices:[[40000,5]]}]};assert.equal(priceAnalysis(tie,[{price:40000}],"","1",1).models[0].percentile,100);
});
