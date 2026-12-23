import test from "node:test";
import assert from "node:assert/strict";
import { audit } from "../scripts/audit-notices.mjs";
test("audit compares matching IDs and separates legacy supply area from exclusive area",()=>{
 const old={notices:[{id:"a",source:"applyhome",type:"민간분양",minAreaSquareMeter:112.5,maxAreaSquareMeter:112.5,housingTypes:["084.9200A"]},{id:"r",title:"행복주택"}]};
 const fresh={sources:[],notices:[{id:"a",source:"applyhome",type:"민간분양",areaBasis:"exclusive-v2",minAreaSquareMeter:84.92,maxAreaSquareMeter:84.92,minSupplyAreaSquareMeter:112.5,maxSupplyAreaSquareMeter:112.5,models:[{exclusiveArea:84.92,supplyArea:112.5}]},{id:"new",stale:true}]};
 const report=audit(old,fresh);
 assert.equal(report.counts.matched,1);
 assert.equal(report.counts.oldRental,1);
 assert.equal(report.counts.stale,1);
 assert.equal(report.paired.exclusive.changed,0);
 assert.equal(report.paired.supply.changed,0);
 assert.deepEqual(report.issues,[]);
});
