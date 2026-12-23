import test from "node:test";
import assert from "node:assert/strict";
import {tableRows,lhTableRows,uniqueRow} from "../scripts/area-table-rows.mjs";
import {applyOfficeAreas,parseAreaDocument,applyAreas,originalNotice} from "../scripts/applyhome-areas.mjs";
import {applyLhAreas} from "../scripts/attachments.mjs";
import {fetchLhBoard} from "../scripts/sources.mjs";
const doc=text=>({format:"pdf",pages:[{page:3,text}]});
const n={id:"applyhome:임의공급:2026940006:2026940006:단지",source:"applyhome",type:"임의공급",officialUrl:"https://www.applyhome.co.kr/ai/aia/selectAPTRemndrLttotPblancDetailView.do?houseManageNo=2026940006&pblancNo=2026940006",models:[{housingType:"058.0117",exclusiveArea:58.0117,priceTenThousand:30000}]};
const clone=x=>structuredClone(x);
const source={noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:"https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do?houseManageNo=2026940006&pblancNo=2026940006&atchmnflSeqNo=1&atchmnflSn=1",sha256:"a".repeat(64),format:"pdf"};
test("split headers, hyphenated management numbers, correct residential subtotal",()=>{
 const d=doc("주택관리번호는 2026-940006\n최초 주택관리번호는 2025-000447\n주택형 모델 약식표기 주거 주거 기타공용 계약면적\n(전용면적기준) 소계 지하주차장\n전용면적 공용면적\n01 058.0117 58 58.0117 22.2178 80.2295 41.1382 121.3677");
 const p=parseAreaDocument(d,n);assert.equal(p.original.number,"2025000447");
 const x=clone(n);assert.equal(applyAreas(x,p,source,null),true);assert.equal(x.models[0].supplyArea,80.2295);
 assert.equal(parseAreaDocument(d,{...n,id:n.id.replaceAll("2026940006","2026940007")}).identityVerified,false);
});
test("explicit original PDF only, exact model and both references",()=>{
 const x=clone(n),p={rows:[],original:{number:"2025000447",page:2,line:"최초 주택관리번호는 2025-000447"}};
 const o=originalNotice(p.original.number),pdf={original:o,rows:[{housingType:"058.0117",exclusiveArea:58.0117,commonArea:22.2178,supplyArea:80.2295,page:4,line:"58.0117 22.2178 80.2295"}],attachmentUrl:"https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do?houseManageNo=2025000447&pblancNo=2025000447&atchmnflSeqNo=1&atchmnflSn=1",sha256:"b".repeat(64),format:"pdf"};
 assert.equal(applyAreas(x,p,source,null,pdf),true);assert.equal(x.models[0].areaEvidence.method,"original-pdf");assert.equal(x.models[0].priceTenThousand,30000);
 assert.equal(applyAreas(clone(n),{...p,original:{...p.original,number:"2025000448"}},source,null,pdf),false);
});
test("officetel subtotal and contract remain separate from apartment supply",()=>{
 const x={id:"applyhome:오피스텔:2026950080:2026950080:단지",source:"applyhome",type:"오피스텔",subtype:"오피스텔",officialUrl:"https://www.applyhome.co.kr/ai/aia/selectPRMOLttotPblancDetailView.do?houseManageNo=2026950080&pblancNo=2026950080&houseSecd=02",models:[{housingType:"34A",exclusiveArea:34.993}]};
 const d=doc("군 타입 공급호실 계약면적 대지지분\n전용면적 공용면적 소계 주차장면적 포함\n34A 156 34.9930 15.2004 50.1934 30.2670 80.4604 10.4468");
 const s={attachmentUrl:source.attachmentUrl.replaceAll("2026940006","2026950080")};
 assert.equal(applyOfficeAreas(x,d,s),true);assert.equal(x.models[0].buildingSubtotalArea,50.1934);assert.equal(x.models[0].contractArea,80.4604);assert.equal(x.models[0].supplyArea,undefined);
 const urban={...x,subtype:"도시형생활주택",models:[{housingType:"34A",exclusiveArea:34.993}]};assert.equal(applyOfficeAreas(urban,d,s),true);assert.equal(urban.minSupplyAreaSquareMeter,50.1934);
});
test("LH nominal type versus actual private area, parking excluded",()=>{
 const d=doc("주택형 타입 평형 주거 주거 기타 지 하 계약면적\n전용 공용 공용 주차장\n59.0000A 59A 59.97 21.5036 8.8773 42.0742 132.4251 41.2970");
 const x={source:"lh",title:"공공분양",models:[{housingType:"59.0000A",exclusiveArea:59.97}]};
 assert.equal(applyLhAreas(x,d,{}),true);assert.equal(x.models[0].supplyArea,81.4736);
 const y={source:"lh",title:"공공분양",models:[{housingType:"59.0000A",exclusiveArea:59.97},{housingType:"59.0000B",exclusiveArea:59.92}]};assert.equal(applyLhAreas(y,d,{}),false);
});
test("LH board retries connection failure, never silently reports empty data",async()=>{
 let calls=0;await assert.rejects(fetchLhBoard({fetcher:async()=>{calls++;throw Error("network");},retryDelayMs:0}),/3 attempts/);assert.equal(calls,3);
});
test("LH office advert verifies contract sum separately, excludes other common and parking",()=>{
 const d=doc("주택형 타입 공급호실 계약면적\n전용면적 공용면적 기타공용면적 주차장면적 계\nC-27 059.6300A 59A 90 59.63 25.3374 11.6408 32.1088 128.7170 58.5416");
 const x={source:"lh",title:"오피스텔 분양광고",models:[{housingType:"059.6300A",exclusiveArea:59.63}]};
 assert.equal(applyLhAreas(x,d,{}),true);assert.equal(x.models[0].buildingSubtotalArea,84.9674);assert.equal(x.models[0].contractArea,128.717);assert.equal(x.models[0].supplyArea,undefined);
});

test("merged model cell requires exact private and valid residential and contract sums",()=>{
 const doc={pages:[{page:7,text:"주택형 주거전용 주거공용 소계 기타공용 계약면적\n84B 84.9195 25.4805 110.4000 84.2004 194.6004 158\n03 084.9195B 178 1 177\n84B1 84.9195 25.4805 110.4000 84.2004 194.6004 2"}]};
 const m={housingType:"084.9195B",exclusiveArea:84.9195};
 assert.equal(uniqueRow(tableRows(doc),m).supplyArea,110.4);
 const conflict={pages:[{page:7,text:doc.pages[0].text.replace("84B1 84.9195 25.4805 110.4000 84.2004 194.6004","84B1 84.9195 26.4805 111.4000 84.2004 195.6004")}]};
 assert.equal(uniqueRow(tableRows(conflict),m),null);
});

test("official separately printed nominal label B only aliases exact area with validated contract total",()=>{
 const doc={pages:[{page:3,text:"주택형 전용면적 공용면적 주택공급면적 소계 기타공용 계약면적\n02 59.9668 59B 59.9668 19.0375 79.0043 55.0269 134.0312 80.8022 3"}]};
 const rows=tableRows(doc);
 assert.equal(rows.find(r=>r.housingType==="59.9668B")?.supplyArea,79.0043);
 assert.equal(tableRows({pages:[{page:3,text:doc.pages[0].text.replace("134.0312","134.0300")}]}).some(r=>r.housingType==="59.9668B"),false);
});

test("actual Yeonsu official page 3 supplies both models atomically with explicit nominal B",()=>{
 const n={id:"applyhome:임의공급:2025940314:2025940314:연수 서해그랑블 5단지(4차)",officialUrl:"https://www.applyhome.co.kr/ai/aia/selectAPTRemndrLttotPblancDetailView.do?houseManageNo=2025940314&pblancNo=2025940314",source:"applyhome",type:"임의공급",models:[{housingType:"053.5854",exclusiveArea:53.5854},{housingType:"059.9668B",exclusiveArea:59.9668}]};
 const pdf=doc("주택관리번호 2025940314\n주택형 주택공급면적 전용면적 공용면적 소계 기타공용 계약면적\n01 53.5854 53 53.5854 17.6661 71.2515 49.1712 120.4227 72.2036 1\n02 59.9668 59B 59.9668 19.0375 79.0043 55.0269 134.0312 80.8022 3");
 const parsed=parseAreaDocument(pdf,n);assert.equal(parsed.identityVerified,true);
 assert.equal(applyAreas(n,parsed,{noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:"https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do?houseManageNo=2025940314&pblancNo=2025940314&atchmnflSeqNo=1661179&atchmnflSn=2",sha256:"f655a97b0850f2395b405f454d82c4d04e37e9015ad348dcb0f2c9486c01f077",format:"pdf"},null),true);
 assert.deepEqual(n.models.map(m=>[m.commonArea,m.supplyArea]),[[17.6661,71.2515],[19.0375,79.0043]]);
});
