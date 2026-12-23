import test from "node:test";
import assert from "node:assert/strict";
import {unitPriceSummary,formatUnitPrice,selectCompared,PYEONG_M2} from "../public/js/compare.js";
const base={source:"applyhome",areaBasis:"exclusive-v2",models:[{housingType:"59A",exclusiveArea:59,supplyArea:80,priceTenThousand:50000},{housingType:"84A",exclusiveArea:84,supplyArea:110,priceTenThousand:75000}]};
test("unit price pairs each model, never cross-combines min/max price and area",()=>{
 const r=unitPriceSummary(base);
 assert.equal(r.exclusive.min,50000*PYEONG_M2/59);
 assert.equal(r.supply.max,75000*PYEONG_M2/110);
 assert.equal(r.supply.count,2);
 assert.equal(r.basis,"주택형별 최고 공급금액");
});
test("unknown areas, variant prices, office supply, wrong units and LH average remain distinct",()=>{
 const n={...base,models:[base.models[0],{...base.models[1],areaVariants:[{supplyArea:110}]}]};
 assert.match(formatUnitPrice(unitPriceSummary(n).supply),/1\/2/);
 assert.equal(unitPriceSummary({...base,subtype:"오피스텔"}).supply,null);
 assert.equal(unitPriceSummary({...base,priceUnitIssue:{}}).exclusive,null);
 assert.equal(unitPriceSummary({...base,source:"sh"}).exclusive,null);
 assert.equal(unitPriceSummary({...base,source:"lh",priceBasis:"lh-average"}).supply,null);
 const lh={...base,source:"lh",priceBasis:"lh-average",models:[{...base.models[0],averagePriceTenThousand:30000}]};
 assert.equal(unitPriceSummary(lh).supply.min,30000*PYEONG_M2/80);
 assert.equal(unitPriceSummary(lh).basis,"주택형별 평균분양가격");
});
test("compare selection excludes removed, duplicate and excess saved IDs",()=>{
 const saved=["a","b","c","d","e"].map(id=>({id}));
 assert.deepEqual(selectCompared(saved,["x","a","a","b","c","d","e"]),["a","b","c","d"]);
});
import {comparableModels,sameAreaGroups,normaliseCompared,unitSortValue} from "../public/js/compare.js";
import {sortNotices} from "../public/js/domain.js";
test("same nominal class preserves exact area, each model price and distinct basis",()=>{
 const a={...base,models:[{...base.models[0],exclusiveArea:59.98},{...base.models[1],exclusiveArea:84.99}]};
 assert.deepEqual(sameAreaGroups([a]),[59,84]);
 assert.equal(comparableModels(a)[0].area,59.98);
 assert.equal(comparableModels(a)[0].price,50000);
 assert.deepEqual(normaliseCompared(["a",null,"a","b"]),["a","b"]);
 assert.equal(normaliseCompared({bad:true}),null);
 assert.deepEqual(normaliseCompared([]),[]);
});
test("per-pyeong sort uses source-specific minimum, missing last both directions",()=>{
 const a={...base,id:"a"}, b={...base,id:"b",models:[{...base.models[0],priceTenThousand:60000}]};
 const lh={...base,id:"lh",source:"lh",priceBasis:"lh-average",models:[{...base.models[0],averagePriceTenThousand:1000}]};
 assert.equal(unitSortValue(lh,"applyhomeUnitSupplyAsc"),null);
 assert.deepEqual(sortNotices([lh,b,a],"applyhomeUnitSupplyAsc").map(n=>n.id),["a","b","lh"]);
 assert.deepEqual(sortNotices([lh,b,a],"applyhomeUnitSupplyDesc").map(n=>n.id),["b","a","lh"]);
});
import {sameAreaPriceDifferences,comparisonFromUrl,comparisonUrl} from "../public/js/compare.js";
import {markerLabel} from "../public/js/atlas.js";
test("same-area price differences separate source basis and distinct notices",()=>{
 const a={...base,id:"a"},b={...base,id:"b",models:[{...base.models[0],priceTenThousand:65000}]},lh={...base,id:"lh",source:"lh",priceBasis:"lh-average",models:[{...base.models[0],averagePriceTenThousand:1000}]};
 const d=sameAreaPriceDifferences([a,b,lh],59);
 assert.equal(d.get("a")[0].difference,0);assert.equal(d.get("b")[0].difference,15000);assert.equal(d.has("lh"),false);
 assert.equal(sameAreaPriceDifferences([a,b],84).size,0);
});
test("share link contains only selected public IDs and group, sanitizes arbitrary parameters",()=>{
 const before="https://example.com/bunyang/?q=private&view=feed";
 const link=comparisonUrl(before,["a","b","a","c","d","e"],59);
 assert.deepEqual(comparisonFromUrl(link),{ids:["a","b","c","d"],area:"59"});
 assert.equal(new URL(link).searchParams.has("q"),false);
 assert.equal(comparisonFromUrl("https://example.com/?compare=a&compareArea=bad").area,"");
});
test("map marker amount per pyeong respects verified basis, missing area, region/cluster",()=>{
 assert.equal(markerLabel([base],false,13,"supply"),Math.round(unitPriceSummary(base).supply.min).toLocaleString("ko-KR")+"만/평");
 assert.equal(markerLabel([base],true,13,"supply"),"권역");
 assert.equal(markerLabel([base,base],false,13,"exclusive"),"2");
 assert.equal(markerLabel([{}],false,13,"supply"),"평당가 미확인");
});

import {nearbyComparable,distanceKm} from "../public/js/nearby.js";
import {wrapCanvasText} from "../public/js/compare-image.js";
test("nearby same nominal and basis excludes same parcel, far locations and representative distances",()=>{
 const mk=(id,lot,lng,extra={})=>({...base,id,region:"서울",district:"서초구",address:"서울특별시 서초구 반포동 "+lot,sites:lng?[{lat:37.5,lng,address:"서울특별시 서초구 반포동 "+lot,sourceUrl:"https://www.applyhome.co.kr/"}]:[],...extra});
 const a=mk("a",1,127),b=mk("b",2,127.01),c=mk("c",3,127.3),d=mk("d",4,127.02,{sites:[{lat:37.5,lng:127.02,address:"서울특별시 서초구 반포동 4",representative:true,sourceUrl:"https://www.applyhome.co.kr/"}]}),same=mk("same",1,127),other=mk("other",5,127.02,{source:"lh"});
 const results=nearbyComparable(a,[a,b,c,d,same,other],59);
 assert.deepEqual(results.map(r=>r.notice.id),["b","d"]);
 assert.ok(results[0].km>0&&results[0].km<2);assert.equal(results[1].km,null);
 assert.equal(distanceKm(a.sites[0],a.sites[0]),0);
 assert.deepEqual(wrapCanvasText({measureText:s=>({width:s.length})},"가나다라마바사",3),["가나다","라마바","사"]);
});

test("comparison links preserve nondefault radius and ignore invalid values",()=>{
 assert.deepEqual(comparisonFromUrl(comparisonUrl("https://example.com/",["a","b"],84,5)),{ids:["a","b"],area:"84",radius:"5"});
 assert.equal(comparisonFromUrl("https://example.com/?compare=a&compareRadius=9").radius,undefined);
});

test("comparison URL preserves selected construction year and valid exclusive distance band",()=>{
 const url=comparisonUrl("https://example.com/",["a"],84,5,"2020","3");
 assert.deepEqual(comparisonFromUrl(url),{ids:["a"],area:"84",radius:"5",year:"2020",band:"3"});
 assert.equal(comparisonFromUrl("https://example.com/?compare=a&compareRadius=1&compareBand=5").band,undefined);
});
