// A release-only read-only gate. Empty checked-in snapshots are valid for source
// builds and PR previews, but must never be packaged as a working comparison release.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { todayKey, NOTICE_TYPES } from "../public/js/domain.js";
import { sanitiseNotice, isRentalNotice } from "../public/js/quality.js";
import { attachRadiusTrades, radiusComparison, validCoverage } from "../public/js/trade-radius.js";
import { attachTrades, tradeComparison } from "../public/js/trades.js";

const integer=n=>Number.isSafeInteger(n)&&n>=0;
const dateKey=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const fresh=(date,today,days)=>dateKey(date)&&dateKey(today)&&date<=today&&(Date.parse(today)-Date.parse(date))/86400000<=days;
const monthsEqual=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===12&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const object=x=>x&&typeof x==="object"&&!Array.isArray(x);

export function validateReleaseBundle({notices,radius,status,trades},today=todayKey()){
 const errors=[];
 const rows=Array.isArray(notices?.notices)?notices.notices:[];
 const ids=new Set(rows.map(n=>n?.id));
 if(notices?.schemaVersion!==1||!["ready","partial"].includes(notices.status)||!rows.length||ids.size!==rows.length||
    rows.some(n=>!n?.id||!n.title||!NOTICE_TYPES.includes(n.type)||n.demo||isRentalNotice(n)))
  errors.push("Official notice snapshot is empty, invalid, duplicate, demo or rental");
 const c=validCoverage(radius?.coverage),s=status?.summary;
 if(radius?.schemaVersion!==1||!fresh(radius.generatedAt,today,2)||radius.scope!=="verified-parcel-radius-sample"||
    !object(radius.notices)||!Object.keys(radius.notices).length||!c||!c.totalMonths||!c.validTrades||!c.locatedTrades||!c.readyMonths)
  errors.push("Radius snapshot is absent, empty, stale or unverifiable");
 if(status?.schemaVersion!==1||!fresh(status.generatedAt,today,2)||status.generatedAt!==radius?.generatedAt||
    !monthsEqual(status?.months,radius?.months)||!object(s)||!Array.isArray(status?.districts)||!status.districts.length||
    !integer(s?.districts)||s.districts!==status.districts.length)
  errors.push("District/month status is absent, stale or differs from radius snapshot");
 if(!c||!s||s.uniqueApplicableMonths!==c.totalMonths||s.uniqueCollectedMonths!==c.readyMonths||
    s.validTrades!==c.validTrades||s.locatedTrades!==c.locatedTrades||s.uniqueDistricts!==radius?.coverage?.targetDistricts||
    status?.coordinateQuality?.validTrades!==c.validTrades||status?.coordinateQuality?.locatedTrades!==c.locatedTrades)
  errors.push("Radius and collection-status coverage totals disagree");
 if(trades?.schemaVersion!==1||!["ready","partial"].includes(trades.status)||!fresh(trades.generatedAt,today,45)||
    !object(trades.notices)||!Object.keys(trades.notices).length)
  errors.push("Existing three-month trade comparison snapshot is absent, empty or stale");
 const clean=rows.filter(n=>n?.id&&n.title&&!isRentalNotice(n)).map(n=>sanitiseNotice(n));
 const byId=new Map(clean.map(n=>[n.id,n]));
 let radiusRows=0,radiusGroups=0,usablePercentile=0,legacyGroups=0;
 if(object(radius?.notices)){
  try{
   attachRadiusTrades(clean,radius,today);
   for(const [id,entry] of Object.entries(radius.notices)){
    const notice=byId.get(id),groups=notice?.radiusTradeSnapshot?.groups;
    if(!groups||!object(entry?.groups)||!Object.keys(entry.groups).length){errors.push("Missing or mismatched radius notice: "+id);continue;}
    radiusRows++;
    for(const [group,raw] of Object.entries(entry.groups)){
     radiusGroups++;
     for(const r of [1,3,5]){
      const t=groups[group]?.[r];
      if(!raw?.[r]||!t||!Array.isArray(t.priceCells)||!t.coordinateVerification){
       errors.push("Invalid radius summary or joint cells: "+id+"|"+group+"|"+r);continue;
      }
      if(t.count>=5&&radiusComparison(notice,group,r))usablePercentile++;
     }
    }
   }
  }catch(e){errors.push("Radius validation failed: "+e.message);}
 }
 if(!usablePercentile)errors.push("No usable housing-type price percentile in release");
 try{
  attachTrades(clean,trades,today);
  for(const n of clean)for(const group of Object.keys(n.tradeSnapshot?.groups||{}))if(tradeComparison(n,group))legacyGroups++;
 }catch(e){errors.push("Three-month trade validation failed: "+e.message);}
 if(!legacyGroups)errors.push("No usable existing three-month trade comparison in release");
 return {ready:errors.length===0,errors,noticeCount:rows.length,radiusRows,radiusGroups,usablePercentile,legacyGroups,
  coverage:c&&{freshMonths:c.freshMonths,totalMonths:c.totalMonths,locatedTrades:c.locatedTrades,validTrades:c.validTrades}};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const dir=resolve(process.argv[2]||"dist"),data=resolve(dir,"data");
  const json=async name=>JSON.parse(await readFile(resolve(data,name),"utf8"));
  const result=validateReleaseBundle({notices:await json("notices.json"),radius:await json("trade-radius.json"),
   status:await json("trade-status.json"),trades:await json("trades.json")});
  console.log("RELEASE_READINESS "+JSON.stringify(result));
  if(!result.ready)process.exitCode=1;
 }catch(e){console.error("RELEASE_READINESS blocked: "+e.message);process.exitCode=1;}
}
