import test from "node:test";
import assert from "node:assert/strict";
import {probeRegister,reviewCandidates} from "../scripts/building-register-review.mjs";
test("register availability probe uses exact parcel and never publishes raw unit data",async()=>{
 const result=await probeRegister("test-key",async u=>{
  assert.equal(u.hostname,"apis.data.go.kr");assert.equal(u.searchParams.get("numOfRows"),u.pathname.endsWith("getBrTitleInfo")?"100":"1");
  assert.ok(["11230","11740","11650","28185","41210"].includes(u.searchParams.get("sigunguCd")));
  return new Response(JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:2,items:{item:{hoNm:"private-unit",area:84}}}}}));
 });
 assert.equal(result.results.length,18);assert.ok(result.results.every(x=>x.status==="records-available"&&x.count===2));
 assert.ok(!JSON.stringify(result).includes("private-unit"));assert.ok(!JSON.stringify(result).includes("test-key"));
 assert.equal((await probeRegister("")).status,"no-key");
});
test("expected move-in is not register completion, office and known supply excluded",()=>{
 const rows=reviewCandidates([{id:"a",moveIn:"2026-11"},{id:"b",moveIn:"2026-12"},{id:"c",moveIn:"2027-01"},{id:"d",subtype:"오피스텔"},{id:"e",minSupplyAreaSquareMeter:100}],"2026-12");
 assert.deepEqual(rows.map(r=>r.stage),["past-expected","current-month","future-expected"]);
 assert.ok(rows.every(r=>r.status==="requires-register-and-official-project-match"));
});
import {completionEvidence} from "../scripts/completion-review.mjs";
test("only affirmative completion statement, not anticipated date or legal boilerplate",()=>{
 assert.equal(completionEvidence({pages:[{page:1,text:"본 아파트는 사용승인을 득하였으므로, 즉시 입주 가능한 아파트입니다."}]}).page,1);
 assert.equal(completionEvidence({pages:[{page:1,text:"사용승인 예정\n사용검사전 발생하자"}]}),null);
});

test("approval dates only from exact building name; completeness and representative parcel remain explicit",async()=>{
 const result=await probeRegister("test",async u=>new Response(JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:2,items:{item:[{bldNm:"그린힐스 아파트",useAprDay:"20260102"},{bldNm:"different",useAprDay:"20000101"}]}}}})));
 const title=result.results[0];
 assert.equal(title.exactNameMatches,1);assert.equal(title.pageComplete,true);
 assert.deepEqual(title.approvalDates,["20260102"]);
 assert.ok(result.results.filter(x=>x.representativeParcel).length===3);
});
