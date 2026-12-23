// Compare the production baseline and isolated fresh snapshot; never mutate either.
import {validRegisterEvidence} from "./register-model-review.mjs";
import { validAttachment, typeKey, originalNotice } from "./applyhome-areas.mjs";
import { pathToFileURL } from "node:url";
import { readFile, writeFile } from "node:fs/promises";
import { isRentalNotice, normaliseMoveIn, positiveNumber, sanitiseNotice, validSite, officialSite } from "../public/js/quality.js";

const isOffice=n=>n.type==="오피스텔"&&n.subtype==="오피스텔"||n.source==="lh"&&/오피스텔/.test(n.title);
export function audit(old, fresh) {
  const eligible = old.notices.filter(n=>!isRentalNotice(n));
  const oldById = new Map(eligible.map(n=>[n.id,sanitiseNotice(n)]));
  const next = fresh.notices.filter(n=>!n.stale && !isRentalNotice(n));
  const matched = next.filter(n=>oldById.has(n.id));
  const fields = {
    price: n=>positiveNumber(n.minPriceTenThousand),
    lhAveragePrice: n=>positiveNumber(n.minAveragePriceTenThousand),
    documentPrice: n=>positiveNumber(n.minDocumentPriceTenThousand),
    anySalePrice: n=>positiveNumber(n.minPriceTenThousand)||positiveNumber(n.minAveragePriceTenThousand)||positiveNumber(n.minDocumentPriceTenThousand),
    landRent: n=>positiveNumber(n.minMonthlyLandRentWon),
    exclusive: n=>positiveNumber(n.minAreaSquareMeter),
    supply: n=>positiveNumber(n.minSupplyAreaSquareMeter),
    officeSubtotal: n=>isOffice(n)&&n.models?.length>0&&n.models.every(m=>positiveNumber(m.buildingSubtotalArea))?true:null,
    residentialCommon: n=>n.models?.length>0&&n.models.every(m=>positiveNumber(m.commonArea)||m.areaVariants?.length>1&&m.areaVariants.every(v=>positiveNumber(v.commonArea)))?true:null,
    moveIn: n=>normaliseMoveIn(n.moveIn)||null,
    coordinates: n=>n.sites?.some(s=>officialSite(s,n)) ? true : null
  };
  const coverage = (rows, f) => {
    const present = rows.filter(n=>f(n)!=null).length;
    return {total:rows.length,present,missing:rows.length-present,missingPct:rows.length?+(100*(rows.length-present)/rows.length).toFixed(2):null};
  };
  const issues = [];
  const byId=new Map(next.map(n=>[n.id,n]));
  for(const n of next) {
    for(const [min,max,modelKey] of [["minAveragePriceTenThousand","maxAveragePriceTenThousand","averagePriceTenThousand"],["minPriceTenThousand","maxPriceTenThousand","priceTenThousand"],["minAreaSquareMeter","maxAreaSquareMeter","exclusiveArea"],["minSupplyAreaSquareMeter","maxSupplyAreaSquareMeter","supplyArea"]]) {
      const values=(n.models||[]).flatMap(m=>m.areaVariants?.length&&["exclusiveArea","supplyArea"].includes(modelKey)?m.areaVariants.map(v=>positiveNumber(v[modelKey])):[positiveNumber(m[modelKey])]).filter(v=>v!==null);
      if (values.length && (Math.min(...values)!==n[min] || Math.max(...values)!==n[max])) issues.push({id:n.id,field:modelKey,reason:"model range mismatch"});
      if (positiveNumber(n[min]) && positiveNumber(n[max]) && n[min]>n[max]) issues.push({id:n.id,field:modelKey,reason:"reversed range"});
    }
    for(const [min,max,field,scale] of [["minDocumentPriceTenThousand","maxDocumentPriceTenThousand","documentPriceEvidence",10000],["minMonthlyLandRentWon","maxMonthlyLandRentWon","landRentEvidence",1]]){
      if(n[min]!=null||n[max]!=null){
        const e=n[field];let official=false;
        try{const u=new URL(e.attachmentUrl);official=u.protocol==="https:"&&((n.source==="lh"&&u.hostname==="apply.lh.or.kr"&&u.pathname==="/lhapply/lhFile.do")||(n.source==="sh"&&u.hostname==="www.i-sh.co.kr"&&u.pathname==="/app/com/file/innoFD.do"&&u.searchParams.get("brdId")==="GS0401"&&u.searchParams.get("seq")===n.id.split(":")[1]&&u.searchParams.get("fileTp")==="A"&&/^\d+$/.test(u.searchParams.get("fileSeq"))));}catch{}
        const located=v=>Number.isInteger(v?.page)&&v.page>0||Number.isInteger(v?.section)&&v.section>=0;
        if(!official||e.noticeId!==n.id||e.noticeUrl!==n.officialUrl||!/^[a-f0-9]{64}$/.test(e.sha256)||!located(e.min)||!located(e.max)||e.min.won!==Math.round(n[min]*scale)||e.max.won!==Math.round(n[max]*scale)||n[min]>n[max]||!positiveNumber(n[min]))issues.push({id:n.id,field,reason:"invalid attachment provenance/range"});
        if(field==="landRentEvidence"&&(n.source!=="sh"||!/토지임대부/.test(n.title)))issues.push({id:n.id,field,reason:"not land lease"});
      }
    }
    for(const m of n.models||[]){
      if(!m.areaVariants)continue;
      const v=m.areaVariants;
      const nominal=Math.floor(parseFloat(m.housingType))+String(m.housingType).slice(-1), label=new RegExp("^"+nominal+"[0-9]*$");
      if(!Array.isArray(v)||v.length<2||m.supplyArea!=null||m.commonArea!=null||new Set(v.map(r=>r.subtype)).size!==v.length||new Set(v.map(r=>r.areaEvidence?.variantGroup)).size!==1||!v.some(r=>Math.abs(r.exclusiveArea-m.exclusiveArea)<0.00015)||v.some(r=>!label.test(r.subtype)||r.areaEvidence?.method!=="official-table-variant"||r.areaEvidence?.subtype!==r.subtype||!r.areaEvidence?.variantGroup||typeKey(r.areaEvidence?.housingType)!==typeKey(m.housingType)))issues.push({id:n.id,field:"areaVariants",reason:"invalid variant group"});
    }
    for(const m of (n.models||[]).flatMap(m=>Array.isArray(m.areaVariants)&&m.areaVariants.length?m.areaVariants.map(v=>({...m,...v})): [m])){
      if(m.registerAreaEvidence&&!validRegisterEvidence(n,m))issues.push({id:n.id,field:"registerAreaEvidence",reason:"invalid register model evidence"});
      const e=m.areaEvidence;if(!e)continue;
      const loc=Number.isInteger(e.page)&&e.page>0||Number.isInteger(e.section)&&e.section>=0;
      const original=e.method==="original-api", other=byId.get(e.originalNoticeId);
      const o=originalNotice(e.number), validRef=o&&e.originalNoticeId?.split(":")[2]===e.number&&e.originalNoticeId?.split(":")[3]===e.number&&typeKey(e.originalHousingType)===typeKey(m.housingType)&&e.originalUrl===o.officialUrl;
      const validOriginal=original&&validRef&&(!other||other.models?.some(o=>typeKey(o.housingType)===typeKey(m.housingType)&&o.supplyArea===m.supplyArea&&Math.abs(o.exclusiveArea-m.exclusiveArea)<0.00015));
      const op=e.originalPosition;
      const validPdf=e.method==="original-pdf"&&validRef&&validAttachment(o,e.originalAttachmentUrl)&&/^[a-f0-9]{64}$/.test(e.originalSha256)&&op&&(Number.isInteger(op.page)&&op.page>0||Number.isInteger(op.section)&&op.section>=0)&&op.line&&op.exclusiveArea===e.exclusiveArea&&op.commonArea===e.commonArea&&op.supplyArea===e.supplyArea;
      const pc=e.planChange;
      const planOk=pc?e.method==="original-pdf"&&typeKey(pc.applicationHousingType)===typeKey(m.applicationHousingType)&&typeKey(pc.actualHousingType)===typeKey(m.housingType)&&Math.abs(parseFloat(m.applicationHousingType)-m.applicationExclusiveArea)<0.00015&&Math.abs(parseFloat(m.housingType)-m.exclusiveArea)<0.00015&&(Number.isInteger(pc.page)&&pc.page>0||Number.isInteger(pc.section)&&pc.section>=0)&&pc.line?.includes(pc.applicationHousingType)&&pc.line?.includes(pc.actualHousingType):!m.applicationHousingType&&!m.applicationExclusiveArea;
      const lhOffice=e.method==="lh-office-table", office=e.method==="office-table"||lhOffice, urban=e.method==="urban-table", lh=e.method==="lh-table";
      const validSource=lh||lhOffice?n.source==="lh"&&Boolean(/오피스텔/.test(n.title))===lhOffice&&/^https:\/\/apply\.lh\.or\.kr\/lhapply\/lhFile\.do\?fileid=\d+$/.test(e.attachmentUrl):validAttachment(n,e.attachmentUrl);
      const common=office?m.buildingCommonArea:m.commonArea, supply=office?m.buildingSubtotalArea:m.supplyArea;
      const methodOk=office?(lhOffice?n.source==="lh"&&/오피스텔/.test(n.title):n.type==="오피스텔"&&n.subtype==="오피스텔")&&m.supplyArea==null&&m.commonArea==null&&m.contractArea===e.contractArea&&m.contractArea>supply:urban?n.subtype==="도시형생활주택"&&m.contractArea===e.contractArea&&m.contractArea>supply:lh||e.method==="official-table"||e.method==="official-table-variant"&&m.areaVariants?.length>1||validOriginal||validPdf;
      if(!validSource||e.noticeId!==n.id||e.noticeUrl!==n.officialUrl||!/^[a-f0-9]{64}$/.test(e.sha256)||!loc||!e.line||!Number.isFinite(e.exclusiveArea)||Math.abs(e.exclusiveArea-m.exclusiveArea)>=0.00015||e.commonArea!==common||e.supplyArea!==supply||!(common>0)||Math.abs(m.exclusiveArea+common-supply)>0.00015||!methodOk||!planOk)issues.push({id:n.id,field:"areaEvidence",reason:"invalid model area evidence"});

    }
    if(n.documentSupplyEvidence){
      const e=n.documentSupplyEvidence;
      const valid=v=>v&&(Number.isInteger(v.page)&&v.page>0||Number.isInteger(v.section)&&v.section>=0)&&["official-subtotal","exclusive-plus-residential-common"].includes(v.basis)&&positiveNumber(v.exclusiveArea)&&positiveNumber(v.commonArea)&&Math.abs(v.value-v.exclusiveArea-v.commonArea)<0.015;
      if(e.noticeId!==n.id||e.noticeUrl!==n.officialUrl||!/^https:\/\/apply\.lh\.or\.kr\/lhapply\/lhFile\.do\?fileid=\d+$/.test(e.attachmentUrl)||!/^[a-f0-9]{64}$/.test(e.sha256)||!valid(e.min)||!valid(e.max)||e.min.value!==n.minSupplyAreaSquareMeter||e.max.value!==n.maxSupplyAreaSquareMeter||e.min.value>e.max.value)issues.push({id:n.id,field:"documentSupplyEvidence",reason:"invalid supply evidence"});
    }
    for(const link of n.relatedOfficialNotices||[]){
      const other=byId.get(link.id);
      if(!other||other.source===n.source||other.houseIdentity?.number!==n.houseIdentity?.number||link.houseManageNo!==n.houseIdentity?.number||other.officialUrl!==link.officialUrl||!other.relatedOfficialNotices?.some(x=>x.id===n.id))issues.push({id:n.id,field:"relatedOfficialNotices",reason:"invalid reciprocal official identity"});
    }
    if(n.linkedOfficialEvidence){
      const e=n.linkedOfficialEvidence, other=byId.get(e.id);
      const fields={supply:["minSupplyAreaSquareMeter","maxSupplyAreaSquareMeter"],exclusive:["minAreaSquareMeter","maxAreaSquareMeter"],moveIn:["moveIn"]};
      if(!other||other.source!=="applyhome"||other.houseIdentity?.number!==e.houseManageNo||other.officialUrl!==e.officialUrl||!n.relatedOfficialNotices?.some(x=>x.id===e.id)||!e.fields.every(f=>fields[f]?.every(k=>n[k]===other[k])))issues.push({id:n.id,field:"linkedOfficialEvidence",reason:"invalid linked values"});
    }
    if(n.priceUnitIssue){
      const e=n.priceUnitIssue,other=byId.get(e.referenceNoticeId);
      if(!other||n.supersededBy!==other.id||other.houseIdentity?.number!==n.houseIdentity?.number||e.referenceUrl!==other.officialUrl||n.minAveragePriceTenThousand!=null||n.models?.some(m=>m.averagePriceTenThousand!=null)||!e.rawModels?.every(m=>other.models?.some(o=>o.housingType===m.housingType&&Math.abs(o.averagePriceTenThousand/m.averagePriceTenThousand-1000)<0.001)))issues.push({id:n.id,field:"priceUnitIssue",reason:"invalid correction evidence"});
    }
    if(n.moveInEvidence&&(n.moveInEvidence.value!==n.moveIn||n.moveInEvidence.noticeId!==n.id))issues.push({id:n.id,field:"moveInEvidence",reason:"invalid attachment move-in"});
    if(n.moveIn && normaliseMoveIn(n.moveIn)!==n.moveIn) issues.push({id:n.id,field:"moveIn",reason:"invalid month"});
    if((n.sites||[]).some(s=>!validSite(s)||!officialSite(s,n))) issues.push({id:n.id,field:"coordinates",reason:"invalid provenance or range"});
  }
  const paired = Object.fromEntries(Object.entries(fields).map(([key,f])=>{
    const before=matched.map(n=>oldById.get(n.id));
    const both=matched.filter(n=>f(oldById.get(n.id))!=null&&f(n)!=null);
    const changes=both.filter(n=>f(oldById.get(n.id))!==f(n));
    return [key,{old:coverage(before,f),fresh:coverage(matched,f),bothPresent:both.length,changed: key==="coordinates"?null:changes.length}];
  }));
  const distanceMeters=(a,b)=>{
    const rad=Math.PI/180, dLat=(b.lat-a.lat)*rad, dLng=(b.lng-a.lng)*rad;
    return 6371000*2*Math.asin(Math.min(1,Math.sqrt(Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2)));
  };
  const coordinatePairs=[];
  for(const n of matched) for(const site of n.sites||[]) {
    const oldSite=(oldById.get(n.id).sites||[]).find(s=>s.address.replace(/\s/g,"")===site.address.replace(/\s/g,""));
    if(oldSite) coordinatePairs.push(Math.round(distanceMeters(oldSite,site)));
  }
  const coordinateComparison={matchedAddressPairs:coordinatePairs.length,within100m:coordinatePairs.filter(m=>m<=100).length,over100m:coordinatePairs.filter(m=>m>100).length,maxDifferenceMeters:coordinatePairs.length?Math.max(...coordinatePairs):null};
  const breakdown=Object.fromEntries([...new Set(next.map(n=>n.source+":"+n.type))].sort().map(k=>{
    const rows=next.filter(n=>n.source+":"+n.type===k);
    return [k,{count:rows.length,fields:Object.fromEntries(Object.entries(fields).map(([key,f])=>[key,coverage(rows,f)])),
      modelStatus:Object.fromEntries([...new Set(rows.map(n=>n.modelStatus||"not-applicable"))].map(status=>[status,rows.filter(n=>(n.modelStatus||"not-applicable")===status).length]))}];
  }));
  return {baselineAt:old.generatedAt,freshAt:fresh.generatedAt,sourceStatus:fresh.sources.map(({id,status,message})=>({id,status,message})),
    counts:{old:old.notices.length,oldRental:old.notices.length-eligible.length,fresh:fresh.notices.length,freshRental:fresh.notices.filter(isRentalNotice).length,stale:fresh.notices.filter(n=>n.stale).length,matched:matched.length,new:next.length-matched.length,oldUnmatched:eligible.length-matched.length},
    coverage:Object.fromEntries(Object.entries(fields).map(([key,f])=>[key,{old:coverage([...oldById.values()],f),fresh:coverage(next,f)}])),
    areaCategoryCoverage:{
      residentialSupply:{old:coverage([...oldById.values()].filter(n=>!isOffice(n)),fields.supply),fresh:coverage(next.filter(n=>!isOffice(n)),fields.supply)},
      officeSubtotal:{old:coverage([...oldById.values()].filter(isOffice),fields.officeSubtotal),fresh:coverage(next.filter(isOffice),fields.officeSubtotal)}
    },
    baselineRawAreaLabeledExclusive:eligible.filter(n=>n.source==="applyhome"&&!n.areaBasis&&positiveNumber(n.minAreaSquareMeter)).length,
    baselineRawCoordinates:eligible.filter(n=>n.sites?.some(validSite)).length,
    paired,coordinateComparison,breakdown,issues};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [oldPath,freshPath,outPath]=process.argv.slice(2);
  const old=JSON.parse(await readFile(oldPath,"utf8")), fresh=JSON.parse(await readFile(freshPath,"utf8"));
  const report=audit(old,fresh);
  await writeFile(outPath,JSON.stringify(report,null,2)+"\n");
  console.log("AUDIT_SUMMARY "+JSON.stringify({...report,breakdown:undefined,issues:report.issues.slice(0,10),issueCount:report.issues.length}));
  console.log("AUDIT_BY_TYPE "+JSON.stringify(report.breakdown));
  if(report.issues.length || report.counts.freshRental || report.counts.stale || fresh.status!=="ready" || !fresh.notices.length) process.exitCode=1;
}
