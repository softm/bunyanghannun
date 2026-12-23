import test from "node:test";
import assert from "node:assert/strict";
import {officialIdentity,linkOfficialNotices,quarantinePriceUnits} from "../scripts/notice-identity.mjs";
import {parseAttachment} from "../scripts/attachment-parse.mjs";
import {applyAttachment} from "../scripts/attachments.mjs";
import {filterNotices,sortNotices} from "../public/js/domain.js";
const sh={source:"sh",id:"sh:312005",region:"서울",district:"강동구",publishedAt:"2026-10-16",officialUrl:"https://www.i-sh.co.kr/app/lay2/program/S1T294C296/www/brd/m_244/view.do?seq=312005"};
const a={source:"applyhome",id:"applyhome:민간분양:2026000373:2026000373:고덕강일",region:"서울",district:"강동구",publishedAt:"2026-10-16",officialUrl:"https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do?houseManageNo=2026000373&pblancNo=2026000373",minAreaSquareMeter:49,maxAreaSquareMeter:59,minSupplyAreaSquareMeter:72.05,maxSupplyAreaSquareMeter:88.61,moveIn:"2027-05",minPriceTenThousand:29567,models:[{exclusiveArea:49},{exclusiveArea:59}]};
test("exact official ID and date; preserve different pricing basis",()=>{
 const n={...sh,houseIdentity:officialIdentity(sh,"<p>주택관리번호: 2026000373</p>")};const row={...a};
 linkOfficialNotices([n,row]);assert.equal(n.relatedOfficialNotices[0].id,a.id);assert.equal(n.minSupplyAreaSquareMeter,72.05);assert.equal(n.moveIn,"2027-05");assert.equal(n.minPriceTenThousand,undefined);assert.deepEqual(n.linkedOfficialEvidence.fields,["supply","exclusive","moveIn"]);
 assert.equal(officialIdentity(sh,"주택관리번호: 2026000373 주택관리번호: 2026000374"),null);
 const other={...sh,houseIdentity:n.houseIdentity,publishedAt:"2026-10-17"};linkOfficialNotices([other,row]);assert.equal(other.relatedOfficialNotices,undefined);
 const unrelated={...sh,houseIdentity:n.houseIdentity,district:"다른구"};linkOfficialNotices([unrelated,row]);assert.equal(unrelated.relatedOfficialNotices,undefined);
});
test("LH corrected 1000x price quarantined; no inference or false budget match",()=>{
 const id="2026000648";const base={source:"lh",id:"lh:1",priceBasis:"lh-average",houseIdentity:{number:id},models:[{housingType:"59A",exclusiveArea:59.98,averagePriceTenThousand:50.2}],minAveragePriceTenThousand:50.2,maxAveragePriceTenThousand:50.2,supersededBy:"lh:2"};
 const next={...base,id:"lh:2",supersededBy:undefined,models:[{housingType:"59A",exclusiveArea:59.98,averagePriceTenThousand:50200}],minAveragePriceTenThousand:50200,maxAveragePriceTenThousand:50200};
 const low={...base,id:"lh:3",houseIdentity:{number:"2026000123"}};
 quarantinePriceUnits([base,next,low]);assert.equal(base.priceUnitIssue.rawMin,50.2);assert.equal(base.minAveragePriceTenThousand,null);assert.equal(low.minAveragePriceTenThousand,50.2);assert.equal(filterNotices([base],{maxAveragePrice:100}).length,0);assert.equal(sortNotices([base,next],"averagePriceAsc")[0].id,next.id);
});
test("document supply area: only residential common added; no contract area",()=>{
 const n={source:"lh",title:"공공분양"};
 const doc={format:"pdf",pages:[{page:2,text:"주거    주거   기타   지 하\n전용    공용   공용   주차장\n059.8900A 59A 59.89 20.3283 4.6752 32.1379 117.0314\n※ 끝\n059.9100B 59B 59.91 20.3351 4.6767 32.1486 117.0704"}]};
 const p=parseAttachment(doc,n);assert.deepEqual(p.supplyAreas,[80.2183]);applyAttachment(n,p,{});assert.equal(n.minSupplyAreaSquareMeter,80.2183);assert.equal(n.documentSupplyEvidence.min.page,2);
});
test("SH official standalone monthly rent and complete per-unit building price tables",()=>{
 const n={source:"sh",title:"고덕강일지구 3단지 토지임대부 분양주택"};
 const doc={format:"pdf",pages:[{page:1,text:"공급대상 : 토지임대부 분양주택 2세대"},{page:2,text:"동 호 주택형 평면유형 주택가격(천원) 계 계약금 잔금 발코니 확장비용\n301 102 049.0000A 49A 283,361 28,336 255,025 987,800\n301 2102 059.0000B 59B 390,500 39,050 351,450 5,825,600"},{page:3,text:"5. 토지임대료\n전용면적(m2) 토지임대료(원/월) 비 고\n49 426,000 전용 49m2 전체 주택형에 동일 적용\n59 511,500 전용 59m2 전체 주택형에 동일 적용\n전환 전 토지임대료(원/월) 전환 후 토지임대료\n49 171,830 전용 49m2 전체 주택형에 동일 적용"}]};
 const p=parseAttachment(doc,n);assert.equal(p.landRent.min.won,426000);assert.equal(p.landRent.max.won,511500);assert.equal(p.landRent.min.page,3);assert.equal(p.price.min.won,283361000);assert.equal(p.price.max.won,390500000);
 assert.equal(parseAttachment({...doc,pages:doc.pages.slice(1)},n).price,null);
});
