import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkReleaseDirectory, validateReleaseBundle } from "../scripts/release-readiness.mjs";
import { TRADE_SOURCE } from "../public/js/trades.js";

const today="2026-12-24";
const months=["202611","202610","202609","202608","202607","202606","202605","202604","202603","202602","202601","202512"];
const district="서울특별시 서초구",locality=district+" 반포동";
function bundle(){
 const notice={id:"a",title:"공식 분양",type:"민간분양",source:"applyhome",address:locality+" 10",areaBasis:"exclusive-v2",models:[{housingType:"84A",exclusiveArea:84.92,priceTenThousand:60000}]};
 const t={apartment:"기존",address:locality+" 11",locationId:"a".repeat(24),distanceKm:.5,area:84.2,price:50000,floor:7,contractDate:"2026-11-15",buildYear:2020,tradeType:"중개거래",dong:"반포동",parcel:"11"};
 const rows=Array.from({length:5},()=>({...t}));
 const r=radius=>({count:5,medianPrice:50000,recent:rows,trend:[...months].reverse().map(month=>({month,count:month==="202611"?5:0,medianPrice:month==="202611"?50000:null})),
  parcelCount:1,distanceKm:{min:.5,median:.5,max:.5},coordinateVerification:{"forward-reverse":5,"official-alias":0,"forward-only":0,unverified:0},
  distribution:{minPrice:50000,q1:50000,q3:50000,maxPrice:50000,histogram:[{lower:50000,upper:55000,count:5}]},
  buildYears:[{year:2020,count:5,medianPrice:50000}],distanceBands:[1,3,5].filter(n=>n<=radius).map((toKm,i)=>({fromKm:[0,1,3][i],toKm,count:i===0?5:0,medianPrice:i===0?50000:null})),
  priceCells:[{year:2020,band:1,prices:[[50000,5]]}]});
 const coverage={targetDistricts:1,totalMonths:12,freshMonths:3,readyMonths:4,validTrades:10,locatedTrades:5};
 return {notices:{schemaVersion:1,status:"ready",notices:[notice]},radius:{schemaVersion:1,scope:"verified-parcel-radius-sample",sourceUrl:TRADE_SOURCE,generatedAt:today,months,coverage,notices:{a:{originAddress:notice.address,groups:{"84":{"1":r(1),"3":r(3),"5":r(5)}}}}},
  status:{schemaVersion:1,generatedAt:today,months,districts:[{name:district}],summary:{districts:1,uniqueDistricts:1,uniqueApplicableMonths:12,uniqueCollectedMonths:4,validTrades:10,locatedTrades:5},coordinateQuality:{validTrades:10,locatedTrades:5}},
  trades:{schemaVersion:1,status:"partial",sourceUrl:TRADE_SOURCE,generatedAt:today,months:months.slice(0,3),districts:{[district]:{status:"ready",sourceUrl:TRADE_SOURCE}},notices:{a:{district,locality,groups:{"84":"a|84"}}},groups:{"a|84":{count:5,medianPrice:50000,minPrice:50000,maxPrice:50000,recent:rows}}}};
}
test("release gate accepts partial, coherent official coverage and both comparison modes",()=>{
 const r=validateReleaseBundle(bundle(),today);
 assert.equal(r.ready,true,JSON.stringify(r.errors));
 assert.equal(r.radiusRows,1);assert.equal(r.usablePercentile,3);assert.equal(r.legacyGroups,1);
});
test("fresh months must agree independently of the preserved month count",()=>{
 const b=bundle();
 b.status.summary.uniqueFreshMonths=3;
 assert.equal(validateReleaseBundle(b,today).ready,true);
 b.status.summary.uniqueFreshMonths=4;
 assert.equal(validateReleaseBundle(b,today).ready,false);
});
test("empty source placeholders are allowed for development but not release",async()=>{
 const data=async name=>JSON.parse(await readFile(new URL("../public/data/"+name,import.meta.url),"utf8"));
 const r=validateReleaseBundle({notices:await data("notices.json"),radius:{schemaVersion:1,notices:{}},status:{schemaVersion:1,districts:[]},trades:{schemaVersion:1,status:"unavailable",notices:{}}},today);
 assert.equal(r.ready,false);assert.match(r.errors.join("\n"),/Radius snapshot/);
});
test("stale, wrong date, mismatched origin, missing cells, inconsistent status and missing legacy data block release",()=>{
 for(const change of [
  b=>b.radius.generatedAt="2026-12-21",b=>b.status.generatedAt="2026-12-23",
  b=>b.radius.notices.a.originAddress+="1",b=>b.radius.notices.a.groups["84"]["5"].priceCells=[],
  b=>b.status.summary.locatedTrades=6,b=>b.trades.notices={},
  b=>b.notices.notices[0].demo=true,b=>b.radius.notices.a.groups["84"]["1"].recent[0].cancelled=true
 ]){
  const b=bundle();change(b);assert.equal(validateReleaseBundle(b,today).ready,false);
 }
});
test("release guard runs on real snapshot previews and before Pages upload",async()=>{
 const y=await readFile(new URL("../.github/workflows/pages.yml",import.meta.url),"utf8");
 assert.match(y,/name: Block incomplete production release bundle\s+if: github.event_name != 'pull_request' \|\| env.UI_ONLY == 'true'\s+run: node scripts\/release-readiness.mjs dist[\s\S]*?- name: Upload Pages artifact/);
});

test("only exact, verified UI republishes can retain an older production snapshot",async t=>{
 const temp=await mkdtemp(join(tmpdir(),"bunyang-release-"));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const dist=join(temp,"dist"),previous=join(temp,"previous-restored");
 const env={UI_ONLY:"true",GITHUB_EVENT_NAME:"push",GITHUB_REF:"refs/heads/main",RUNNER_TEMP:temp};
 const check=(changes={},day="2026-12-27")=>checkReleaseDirectory(dist,{...env,...changes},day);
 const report=join(temp,"ui-data-hashes.json");
 const digest=data=>createHash("sha256").update(data).digest("hex");
 const hashes=files=>Object.fromEntries(Object.entries(files).map(([k,v])=>[k,digest(v)]));
 async function publish(b){
  const data={"notices.json":JSON.stringify(b.notices),"trades.json":JSON.stringify(b.trades),
   "trade-radius.json":JSON.stringify(b.radius),"trade-status.json":JSON.stringify(b.status)};
  const manifest={schemaVersion:1,generatedAt:today,readyKeys:533,files:hashes(data),
   stateHashes:Object.fromEntries(["a","b","c","d"].map(k=>[k,digest(k)]))};
  data["release-provenance.json"]=JSON.stringify(manifest);
  data["sample-notices.json"]="{}";
  for(const root of [dist,previous]){
   await mkdir(join(root,"data"),{recursive:true});
   for(const [name,bytes] of Object.entries(data))await writeFile(join(root,"data",name),bytes);
  }
  await writeFile(report,JSON.stringify(hashes(data)));
  return data;
 }
 const data=await publish(bundle());
 const result=await check();
 assert.equal(result.ready,true);
 assert.equal(result.preservedSnapshot.withinTwoDays,false);
 assert.equal((await check({GITHUB_EVENT_NAME:"workflow_dispatch"})).ready,true);
 for(const other of [{UI_ONLY:"false"},{GITHUB_EVENT_NAME:"schedule"},{GITHUB_REF:"refs/heads/other"}])
  await assert.rejects(check(other),/release provenance/);
 assert.equal((await check({UI_ONLY:"false"},"2026-12-26")).ready,true);
 await assert.rejects(check({},"2026-12-23"),/release provenance/);
 for(const root of [dist,previous]){
  for(const [name,bytes] of Object.entries(data)){
   const path=join(root,"data",name);
   await writeFile(path,bytes+" ");
   await assert.rejects(check(),/snapshot mismatch/);
   await writeFile(path,bytes);
  }
 }
 await writeFile(report,"{}");
 await assert.rejects(check(),/evidence/);
 await rm(report);
 await assert.rejects(check(),/ENOENT/);
 const broken=bundle();
 broken.status.summary.locatedTrades++;
 await publish(broken);
 assert.equal((await check()).ready,false);
 const extra=join(dist,"data","other.json");
 await writeFile(extra,"{}");
 await assert.rejects(check(),/inventory/);
 await rm(extra);
 await rm(join(dist,"data","sample-notices.json"));
 await assert.rejects(check(),/inventory/);
});

test("UI-only main pushes cannot touch collectors, caches or quota, and keep schedule",async()=>{
 const y=await readFile(new URL("../.github/workflows/pages.yml",import.meta.url),"utf8");
 assert.match(y,/UI_ONLY:.*github.event_name == 'push'.*inputs.release_mode == 'ui-only'/);
 assert.match(y,/release_mode:[\s\S]*?options: \[collect, ui-only\][\s\S]*?default: collect/);
 assert.match(y,/cron: '17 \*\/6 \* \* \*'/);
 for(const name of ["Restore the latest official notice snapshot","Install official attachment extractors","Collect official sale notices from ApplyHome, LH and SH","Restore production RTMS checkpoint","Reject stale production checkpoint","Build all comparisons from the exact official notice snapshot","Save the official notice snapshot"]){
  const step=y.split("- name: "+name)[1].split(/\n      - /)[0];
  assert.match(step,/if: .*env.UI_ONLY != 'true'/,name);
 }
 assert.match(y,/Restore exact published snapshot and compare every live data hash[\s\S]*?ui-snapshot.py preserve[\s\S]*?Block incomplete production release bundle[\s\S]*?Upload Pages artifact/);
 assert.match(y,/verify-ui-production:[\s\S]*?needs: deploy[\s\S]*?ui-snapshot.py verify-live/);
});
