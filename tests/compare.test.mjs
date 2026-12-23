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
