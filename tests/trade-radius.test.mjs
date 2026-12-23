import test from "node:test";
import assert from "node:assert/strict";
import {attachRadiusTrades,radiusComparison,validCoverage,coordinateLabel} from "../public/js/trade-radius.js";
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
