import test from "node:test";
import assert from "node:assert/strict";
import {projects,matchRegisterModels,enrichRegisterSnapshot,validRegisterEvidence,fetchRegisterRows} from "../scripts/register-model-review.mjs";
const p=projects[0],title=[{bldNm:p.name,useAprDay:"20251217"}];
const n={id:"applyhome:임의공급:2026940010:2026940010:그린힐스 아파트",source:"applyhome",address:p.address,publishedAt:"2026-01-01",models:[{housingType:"059.9854A",exclusiveArea:59.9854}]};
const u={dongNm:"101",hoNm:"202",bldNm:p.name,mainPurpsCdNm:"공동주택"};
const row=(kind,area,etcPurps)=>({...u,exposPubuseGbCdNm:kind,area,etcPurps,mainAtchGbCdNm:"주건축물",flrGbCdNm:"지상"});
const rows=[row("전유",59.9854,"아파트"),row("공용",20.1234,"주거공용"),row("공용",14,"기타공용 주차장")];
const check=(t=title,us=[u],rs=rows,notice=n)=>matchRegisterModels(p,notice,t,us,rs,"20261223");
test("exact dwelling join and explicit residential common excludes parking",()=>{
 const r=check();assert.equal(r.status,"matched");assert.equal(r.models[0].supplyArea,80.1088);
 assert.ok(!JSON.stringify(r).includes("202\""));
});
test("unmatched title, unknown common, changed area, duplicate or same-exclusive conflict rejected",()=>{
 assert.equal(check([{...title[0],bldNm:"wrong"}]).status,"title-or-approval-mismatch");
 assert.equal(check(title,[u],[...rows,row("공용",12,"공용면적")]).models[0].status,"ambiguous-unit-or-common-class");
 assert.equal(check(title,[u],[{...rows[0],area:59.9855},...rows.slice(1)]).models[0].status,"no-exact-exclusive-match");
 assert.equal(check(title,[u,u]).status,"duplicate-unit-key");
 const u2={...u,hoNm:"303"},rows2=rows.map(r=>({...r,hoNm:"303",area:r.etcPurps==="주거공용"?21:r.area}));
 assert.equal(check(title,[u,u2],[...rows,...rows2]).models[0].status,"conflicting-same-exclusive-common");
 const m={...n,models:[...n.models,{housingType:"059.9854B",exclusiveArea:59.9854}]};
 assert.equal(check(title,[u],rows,m).models[0].status,"ambiguous-same-exclusive-housing-types");
});
test("complete match updates only isolated data; provenance checks and no private identifiers",async()=>{
 const data={notices:[structuredClone(n)]};
 const fetcher=async url=>{const r=url.pathname.endsWith("getBrTitleInfo")?title:url.pathname.endsWith("getBrExposInfo")?[u]:rows;return new Response(JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:r.length,items:{item:r}}}}));};
 const out=await enrichRegisterSnapshot(data,"secret",fetcher,"20261223");
 assert.equal(out.evidence[0].status,"matched");assert.equal(data.notices[0].minSupplyAreaSquareMeter,80.1088);
 const m=data.notices[0].models[0];assert.ok(validRegisterEvidence(data.notices[0],m));assert.ok(!validRegisterEvidence(data.notices[0],{...m,supplyArea:99}));
 assert.ok(!JSON.stringify(out).includes("secret"));assert.ok(!JSON.stringify(out).includes("hoNm"));
});
test("pagination must be complete",async()=>{
 await assert.rejects(fetchRegisterRows(p,"getBrExposInfo","key",async()=>new Response(JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:2,items:{item:[u]}}}}))),/incomplete-page/);
});
test("register transient retry, credential and quota fail closed without leaking secret",async()=>{
 let calls=0;
 const result=await fetchRegisterRows(p,"getBrExposInfo","secret",async()=>++calls===1?new Response("",{status:503}):new Response(JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:1,items:{item:[u]}}}})));
 assert.equal(result.length,1);assert.equal(calls,2);
 calls=0;
 await assert.rejects(fetchRegisterRows(p,"getBrExposInfo","secret",async()=>{calls++;return new Response("<returnReasonCode>22</returnReasonCode>");}),e=>e.diagnostic.resultCode==="22"&&!JSON.stringify(e.diagnostic).includes("secret"));
 assert.equal(calls,1);
});
test("nearest register exclusive area is evidence only, never automatic match",()=>{
 const r=check(title,[u],[{...rows[0],area:59.98},...rows.slice(1)]);
 assert.equal(r.models[0].nearestRegisteredArea,59.98);
 assert.equal(r.models[0].exclusiveDifference,-0.0054);
 assert.equal(r.models[0].status,"no-exact-exclusive-match");
});

test("explicit residential wall and ground circulation included, underground excluded; generic ground remains unknown",()=>{
 const rs=[rows[0],row("공용",3,"벽체공용"),row("공용",17,"E/V홀 및 계단실"),{...row("공용",8,"지하계단실"),flrGbCdNm:"지하"},rows[2]];
 assert.equal(check(title,[u],rs).models[0].supplyArea,79.9854);
 assert.equal(check(title,[u],[...rs,row("공용",2,"공용")]).models[0].status,"ambiguous-unit-or-common-class");
 assert.equal(check(title,[u],[...rs,{...row("공용",2,"주거공용"),flrGbCdNm:"지하"}]).models[0].status,"ambiguous-unit-or-common-class");
});
