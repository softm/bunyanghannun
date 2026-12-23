import test from "node:test";
import assert from "node:assert/strict";
import { parseLhDetail, officialLhUrl, enrichLhDetails } from "../scripts/lh-detail.mjs";
import { createEntranceIndex, MOIS_SOURCE } from "../scripts/mois-coordinate-index.mjs";
import { filterNotices, sortNotices } from "../public/js/domain.js";
import { markerLabel } from "../public/js/atlas.js";
const html='<li>입주예정월 : 2029년 07월</li><table><thead><tr><th>주택형</th><th>전용면적(㎡)</th><th>세대수</th><th>평균분양가격(원)</th></tr></thead><tbody><tr><th>59.0000A</th><td>59.98</td><td>146</td><td>502,000,000</td></tr><tr><th>84A</th><td>84.77</td><td>98</td><td>700,000,000</td></tr></tbody></table>';
test("LH 공식 열만 파싱하고 원→만원, 입주월, 공급면적 미확인을 분리",()=>{
  const x=parseLhDetail(html);
  assert.equal(x.minAveragePriceTenThousand,50200);
  assert.equal(x.maxAveragePriceTenThousand,70000);
  assert.equal(x.minAreaSquareMeter,59.98);
  assert.equal(x.moveIn,"2029-07");
  assert.equal(x.models[0].supplyArea,null);
  assert.equal(x.models[0].priceTenThousand,undefined);
  assert.equal(parseLhDetail(html+'<li>입주예정일 : 2030년 08월</li>').moveIn,"");
  assert.equal(parseLhDetail(html.replace("평균분양가격(원)","임대보증금(원)")).models.length,0);
});
test("공고 ID, 호스트, 임대 차단 및 실제 요청 경계",async()=>{
  const n={source:"lh",id:"lh:123:공공분양",title:"공공분양",officialUrl:"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=123"};
  assert.ok(officialLhUrl(n));
  assert.equal(officialLhUrl({...n,id:"lh:124:공공분양"}),null);
  assert.equal(officialLhUrl({...n,title:"행복주택"}),null);
  assert.equal(officialLhUrl({...n,officialUrl:n.officialUrl.replace("apply.lh.or.kr","bad.example")}),null);
  const result=await enrichLhDetails([n],{delay:0,fetcher:async()=>new Response(html)});
  assert.equal(result.evidence[0].status,"parsed");
  assert.equal(n.minAveragePriceTenThousand,50200);
});
test("동일 주택형 가격 조건과 평균/최고액 정렬·표시 분리",()=>{
  const lh={id:"lh",...parseLhDetail(html)}, ap={id:"ap",minPriceTenThousand:40000,models:[{exclusiveArea:59.98,priceTenThousand:40000}]};
  assert.deepEqual(filterNotices([lh,ap],{maxPrice:60000}).map(n=>n.id),["ap"]);
  assert.deepEqual(filterNotices([lh,ap],{maxAveragePrice:60000}).map(n=>n.id),["lh"]);
  assert.equal(filterNotices([lh],{maxAveragePrice:60000,minArea:80}).length,0);
  assert.equal(sortNotices([lh,ap],"priceAsc")[0].id,"ap");
  assert.equal(sortNotices([ap,lh],"averagePriceAsc")[0].id,"lh");
  assert.equal(markerLabel([lh],false,13),"평균 5.02억");
});
test("행안부 원본 승인 후 구동할 정확 주소 인덱스 계약",()=>{
  const metadata={sourceUrl:MOIS_SOURCE,datasetVersion:"synthetic-test",sourceCrs:"test-only",outputCrs:"EPSG:4326"};
  const r={buildingId:"1",roadAddress:"서울특별시 강동구 테스트로 1",lat:37.5,lng:127.1};
  assert.throws(()=>createEntranceIndex([r],{}));
  const resolve=createEntranceIndex([r],metadata);
  assert.equal(resolve(r.roadAddress).site.coordinateRole,"main-entrance");
  assert.equal(resolve("서울특별시 강동구 테스트로 2").status,"not-found");
  assert.equal(resolve(r.roadAddress+" 외 2필지").status,"unresolved-development-or-multiple");
  assert.equal(createEntranceIndex([r,{...r,buildingId:"2"}],metadata)(r.roadAddress).status,"ambiguous");
});
