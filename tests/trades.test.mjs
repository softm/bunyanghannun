import test from "node:test";
import assert from "node:assert/strict";
import {attachTrades,tradeComparison,tradeMarker,TRADE_SOURCE} from "../public/js/trades.js";
import {markerLabel} from "../public/js/atlas.js";
const n={id:"a",title:"분양",source:"applyhome",address:"서울특별시 서초구 반포동 10",areaBasis:"exclusive-v2",models:[{housingType:"84A",exclusiveArea:84.92,priceTenThousand:60000}]};
const t={apartment:"기존",dong:"반포동",parcel:"11",area:84.2,price:50000,floor:7,contractDate:"2026-11-15",buildYear:2020,tradeType:"중개거래"};
function env(count=3){return {schemaVersion:1,status:"partial",generatedAt:"2026-12-23",months:["202611","202610","202609"],districts:{"서울특별시 서초구":{status:"ready",sourceUrl:TRADE_SOURCE}},notices:{a:{district:"서울특별시 서초구",locality:"서울특별시 서초구 반포동",groups:{"84":"a|84"}}},groups:{"a|84":{count,medianPrice:50000,minPrice:40000,maxPrice:60000,recent:Array.from({length:count},()=>({...t}))}}};}
test("actual sales comparison uses same nominal group, signed difference and distinct published basis",()=>{
 const row=structuredClone(n);attachTrades([row],env(),"2026-12-23");
 const r=tradeComparison(row,84);assert.equal(r.median,50000);assert.equal(r.models[0].difference,10000);assert.equal(r.models[0].percent,20);
 assert.match(markerLabel([row],false,13,"trade","84"),/84급 실거래 5억/);assert.equal(tradeComparison(row,59),null);
 assert.equal(tradeMarker(row,59),"실거래 미확인");assert.equal(tradeComparison({...row,stale:true},84),null);
});
test("low sample, cancelled, stale data, wrong district or area never produces a median",()=>{
 const a=structuredClone(n);attachTrades([a],env(2),"2026-12-23");assert.equal(tradeComparison(a,84).median,null);
 for(const [change,day] of [[e=>e.groups["a|84"].recent[0].cancelled=true,"2026-12-23"],[e=>e.groups["a|84"].recent[0].area=59.9,"2026-12-23"],[e=>{},"2027-03-01"],[e=>e.notices.a.locality="서울특별시 서초구 잠원동","2026-12-23"]]){
  const b=structuredClone(n),e=env();change(e);attachTrades([b],e,day);assert.equal(tradeComparison(b,84),null);
 }
});
