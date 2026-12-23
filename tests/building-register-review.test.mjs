import test from "node:test";
import assert from "node:assert/strict";
import {probeRegister,reviewCandidates} from "../scripts/building-register-review.mjs";
test("register availability probe uses exact parcel and never publishes raw unit data",async()=>{
 const result=await probeRegister("test-key",async u=>{
  assert.equal(u.hostname,"apis.data.go.kr");assert.equal(u.searchParams.get("numOfRows"),"1");
  assert.equal(u.searchParams.get("sigunguCd"),"11230");
  return new Response(JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:2,items:{item:{hoNm:"private-unit",area:84}}}}}));
 });
 assert.equal(result.results.length,4);assert.ok(result.results.every(x=>x.status==="records-available"&&x.count===2));
 assert.ok(!JSON.stringify(result).includes("private-unit"));assert.ok(!JSON.stringify(result).includes("test-key"));
 assert.equal((await probeRegister("")).status,"no-key");
});
test("expected move-in is not register completion, office and known supply excluded",()=>{
 const rows=reviewCandidates([{id:"a",moveIn:"2026-11"},{id:"b",moveIn:"2026-12"},{id:"c",moveIn:"2027-01"},{id:"d",subtype:"오피스텔"},{id:"e",minSupplyAreaSquareMeter:100}],"2026-12");
 assert.deepEqual(rows.map(r=>r.stage),["past-expected","current-month","future-expected"]);
 assert.ok(rows.every(r=>r.status==="requires-register-and-official-project-match"));
});
