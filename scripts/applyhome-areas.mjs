import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { bytes, extract } from "./attachments.mjs";
import { officialIdentity } from "./notice-identity.mjs";
import { tableRows, uniqueRow, modelKey } from "./area-table-rows.mjs";
import { fetchJson, summariseModels } from "./sources.mjs";
const detailPath="/ai/aia/selectAPTRemndrLttotPblancDetailView.do";
const attachmentPath="/ai/aia/getAtchmnfl.do";
const officePath="/ai/aia/selectPRMOLttotPblancDetailView.do";
const aptPath="/ai/aia/selectAPTLttotPblancDetail.do";
export const typeKey=v=>{const m=String(v||"").trim().match(/^(\d{1,3}\.\d{4})([A-Z][0-9]*)?$/i);return m?Number(m[1]).toFixed(4)+(m[2]||"").toUpperCase():null;};
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<0.00015;
const sum=(a,b)=>+(a+b).toFixed(4);
const valid=(ex,co,su)=>ex>0&&co>0&&su>ex&&close(sum(ex,co),su);
const modelSupply=m=>m.areaVariants?.length?m.areaVariants.map(v=>v.supplyArea):m.supplyArea?[m.supplyArea]:[];
const modelExclusive=m=>m.areaVariants?.length?m.areaVariants.map(v=>v.exclusiveArea):[m.exclusiveArea];
export function target(n){return !n.stale&&n.source==="applyhome"&&(["무순위","임의공급"].includes(n.type)&&(!n.minSupplyAreaSquareMeter||n.models?.some(m=>!modelSupply(m).length))||n.type==="오피스텔"&&(!n.models?.length||n.models.some(m=>n.subtype==="도시형생활주택"?!m.supplyArea:!m.buildingSubtotalArea)));}
const pathFor=n=>n.type==="오피스텔"?officePath:["민간분양","공공분양"].includes(n.type)?aptPath:detailPath;
function identity(n,path=pathFor(n)){
  const id=officialIdentity(n);if(!id)return null;
  try{const u=new URL(n.officialUrl);return u.pathname===path&&!u.username&&!u.password?id:null;}catch{return null;}
}
export function validAttachment(n,url){
  const id=identity(n);if(!id)return false;
  try{const u=new URL(url),keys=["houseManageNo","pblancNo","atchmnflSeqNo","atchmnflSn"];
    return u.origin==="https://static.applyhome.co.kr"&&u.pathname===attachmentPath&&!u.username&&!u.password&&[...u.searchParams.keys()].length===4&&keys.every(k=>u.searchParams.getAll(k).length===1)&&u.searchParams.get(keys[0])===id.number&&u.searchParams.get(keys[1])===id.noticeNumber&&keys.slice(2).every(k=>/^\d+$/.test(u.searchParams.get(k)));
  }catch{return false;}
}
export function attachmentUrl(n,html){
  const links=[...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].filter(m=>/^모집공고문\s*보기$/.test(m[2].replace(/<[^>]*>/g,"").trim())).map(m=>m[1].replaceAll("&amp;","&")).filter(u=>validAttachment(n,u));
  const unique=[...new Set(links)];return unique.length===1?unique[0]:null;
}
export function parseAreaDocument(doc,n){
  const id=identity(n);if(!id)return {rows:[],original:null,identityVerified:false};
  const idPattern=id.number.slice(0,4)+"[- ]?"+id.number.slice(4);
  const identityVerified=doc.pages?.some(p=>new RegExp("주택\\s*관리\\s*번호\\s*(?:는|은|[:：])?\\s*\\[?"+idPattern+"(?!\\d)").test(p.text)||
    new RegExp("(?<!\\d)"+idPattern+"(?!\\d)").test(p.text)&&/관리\s*번호|관리[\s\S]{0,100}번호/.test(p.text));
  // An exact official attachment link is necessary but not sufficient for an apartment: require its number.
  if(!identityVerified)return {rows:[],original:null,identityVerified:false};
  const rows=tableRows(doc),refs=[],changes=[];
  // Current notice explicitly maps the application code to the actual area after a plan change.
  for(const p of doc.pages||[]){
    if(!/사업계획\s*변경\s*승인/.test(p.text))continue;
    const lines=p.text.split(/\r?\n/);
    for(let i=0;i<lines.length;i++){
      if(!/주택형\s*\([^)]*(?:신청|사전청약)[^)]*기준\)/.test(lines[i]))continue;
      const actual=lines.slice(i+1,i+4).find(l=>/주택형\s*\(실제\s*전용면적\s*기준\)/.test(l));
      if(!actual)continue;
      const codes=l=>[...l.matchAll(/\d{1,3}\.\d{4}[A-Z0-9]*/g)].map(m=>m[0]);
      const from=codes(lines[i]),to=codes(actual);
      if(!from.length||from.length!==to.length||new Set(from.map(typeKey)).size!==from.length||new Set(to.map(typeKey)).size!==to.length)continue;
      from.forEach((applicationHousingType,j)=>changes.push({page:p.page,section:p.section,line:lines[i].trim()+" | "+actual.trim(),applicationHousingType,actualHousingType:to[j]}));
    }
  }
  for(const p of doc.pages){
    const pos=p.page?{page:p.page}:{section:p.section};
    for(const m of p.text.matchAll(/(?:최초|임의공급\s*1차)[^\n]{0,100}?주택\s*관리\s*번호\s*(?:는|은|[:：])?\s*\[?(20\d{2})[- ]?(\d{6})(?!\d)/g)){
      const num=m[1]+m[2];if(num!==id.number)refs.push({...pos,number:num,line:m[0]});
    }
  }
  const unique=[...new Set(refs.map(r=>r.number))];
  return {rows,changes,original:unique.length===1?refs[0]:null,identityVerified:true,ambiguousOriginal:unique.length>1};
}
export function originalNotice(number){
  if(!/^20\d{8}$/.test(number))return null;
  const priorRemnant=/^20\d{2}9[14]/.test(number),type=priorRemnant?"임의공급":"민간분양";
  return {id:"applyhome:"+type+":"+number+":"+number+":최초공고",source:"applyhome",type,officialUrl:"https://www.applyhome.co.kr"+(priorRemnant?detailPath:aptPath)+"?houseManageNo="+number+"&pblancNo="+number};
}
export async function originalPdf(number,fetcher=fetch,extractor=extract){
  const original=originalNotice(number);if(!original)return null;
  const html=String(await bytes(original.officialUrl,fetcher,2*1024*1024)),url=attachmentUrl(original,html);
  if(!url)return null;
  const buffer=await bytes(url,fetcher),doc=await extractor(buffer);
  // Older original documents may not print the management number. Their current reference and exact official
  // detail/attachment identifiers bind the PDF; require an explicit supply table and exact model+exclusive area.
  const rows=original.type==="임의공급"?parseAreaDocument(doc,original).rows:tableRows(doc);
  return {original,rows,attachmentUrl:url,sha256:createHash("sha256").update(buffer).digest("hex"),format:doc.format};
}
export function applyOfficeAreas(n,doc,source){
  if(!n.models?.length||!validAttachment(n,source.attachmentUrl))return false;
  const rows=tableRows(doc,"office"),urban=n.subtype==="도시형생활주택";
  const selected=n.models.map(m=>uniqueRow(rows,m));
  if(selected.some(r=>!r))return false;
  n.models=n.models.map((m,i)=>{
    const r=selected[i],e={...source,...r,method:urban?"urban-table":"office-table"};
    return urban?{...m,commonArea:r.commonArea,supplyArea:r.supplyArea,contractArea:r.contractArea,areaEvidence:e}:{...m,buildingCommonArea:r.commonArea,buildingSubtotalArea:r.supplyArea,contractArea:r.contractArea,areaEvidence:e};
  });
  if(urban){n.minSupplyAreaSquareMeter=Math.min(...n.models.map(m=>m.supplyArea));n.maxSupplyAreaSquareMeter=Math.max(...n.models.map(m=>m.supplyArea));}
  return true;
}
async function originalApi(number,key){
  if(!key)return null;
  const base="https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/";
  const query=async endpoint=>{
    const u=new URL(base+endpoint);u.search=new URLSearchParams({page:"1",perPage:"100",returnType:"JSON",serviceKey:key,"cond[HOUSE_MANAGE_NO::EQ]":number,"cond[PBLANC_NO::EQ]":number}).toString();
    const p=await fetchJson(u,{timeoutMs:9000});
    if(!Array.isArray(p.data)||Number(p.matchCount??p.data.length)>100||p.data.some(r=>String(r.HOUSE_MANAGE_NO)!==number||String(r.PBLANC_NO)!==number))return [];
    return p.data;
  };
  const [detail,models]=await Promise.all([query("getAPTLttotPblancDetail"),query("getAPTLttotPblancMdl")]);
  if(detail.length!==1||!models.length)return null;
  const d=detail[0];
  return {id:"applyhome:민간분양:"+number+":"+number+":"+d.HOUSE_NM,source:"applyhome",type:"민간분양",officialUrl:"https://www.applyhome.co.kr"+aptPath+"?houseManageNo="+number+"&pblancNo="+number,address:d.HSSPLY_ADRES,models:summariseModels(models).models};
}
export function applyAreas(n,parsed,source,original,pdf=null){
  if(!n.models?.length)return false;
  const oid=original&&identity(original,aptPath);
  const verifiedOriginal=oid&&parsed.original?.number===oid.number&&oid.number===oid.noticeNumber&&n.address&&String(original.address||"").replace(/\s/g,"")===n.address.replace(/\s/g,"");
  const models=n.models.map(m=>{
    if(modelSupply(m).length)return m;
    const key=typeKey(m.housingType);if(!key||!m.exclusiveArea)return m;
    const changes=(parsed.changes||[]).filter(c=>typeKey(c.applicationHousingType)===key);
    const change=changes.length===1&&close(parseFloat(m.housingType),m.exclusiveArea)&&typeKey(changes[0].actualHousingType)!==key?changes[0]:null;
    if(changes.length>1)return m;
    const variantRows=parsed.rows.filter(r=>typeKey(r.housingType)===key&&r.variantGroup);
    const groups=[...new Set(variantRows.map(r=>r.variantGroup))];
    if(groups.length===1&&variantRows.length>1&&variantRows.some(r=>close(r.exclusiveArea,m.exclusiveArea))){
      const variants=variantRows.map(r=>({subtype:r.subtype,exclusiveArea:r.exclusiveArea,commonArea:r.commonArea,supplyArea:r.supplyArea,areaEvidence:{...source,...r,method:"official-table-variant"}}));
      return {...m,areaVariants:variants,supplyArea:null,commonArea:null};
    }
    if(groups.length)return m;
    const rows=parsed.rows.filter(r=>typeKey(r.housingType)===key&&close(r.exclusiveArea,m.exclusiveArea));
    const unique=[...new Map(rows.map(r=>[r.supplyArea+"|"+r.commonArea,r])).values()];
    if(unique.length===1){const r=unique[0];return {...m,supplyArea:r.supplyArea,commonArea:r.commonArea,areaEvidence:{...source,...r,method:"official-table"}};}
    if(unique.length>1)return m;
    if(pdf&&parsed.original?.number===identity(pdf.original)?.number){
      const actual=change?{...m,housingType:change.actualHousingType,exclusiveArea:parseFloat(change.actualHousingType)}:m;
      const r=uniqueRow(pdf.rows,actual);
      if(r)return {...actual,...(change?{applicationHousingType:m.housingType,applicationExclusiveArea:m.exclusiveArea}:{}),supplyArea:r.supplyArea,commonArea:r.commonArea,areaEvidence:{...source,...parsed.original,method:"original-pdf",...(change?{planChange:change}:{}),originalNoticeId:pdf.original.id,originalUrl:pdf.original.officialUrl,originalAttachmentUrl:pdf.attachmentUrl,originalSha256:pdf.sha256,originalFormat:pdf.format,originalPosition:{...r},originalHousingType:r.housingType,exclusiveArea:r.exclusiveArea,commonArea:r.commonArea,supplyArea:r.supplyArea}};
    }
    if(!verifiedOriginal||change)return m;
    const matches=original.models?.filter(r=>typeKey(r.housingType)===key&&close(r.exclusiveArea,m.exclusiveArea)&&r.supplyArea>r.exclusiveArea)||[];
    if(matches.length!==1)return m;
    const r=matches[0],commonArea=+(r.supplyArea-r.exclusiveArea).toFixed(4);
    if(!valid(m.exclusiveArea,commonArea,r.supplyArea))return m;
    return {...m,supplyArea:r.supplyArea,commonArea,areaEvidence:{...source,...parsed.original,method:"original-api",originalNoticeId:original.id,originalUrl:original.officialUrl,originalHousingType:r.housingType,exclusiveArea:r.exclusiveArea,commonArea,supplyArea:r.supplyArea}};
  });
  // Do not advertise a partial model range as the complete notice.
  if(models.some(m=>!modelSupply(m).length)||!models.some(m=>m.areaEvidence||m.areaVariants?.length))return false;
  n.models=models;if(models.some(m=>m.applicationHousingType||m.areaVariants?.length)){n.minAreaSquareMeter=Math.min(...models.flatMap(modelExclusive));n.maxAreaSquareMeter=Math.max(...models.flatMap(modelExclusive));n.exclusiveAreas=[...new Set(models.flatMap(modelExclusive))];n.housingTypes=[...new Set(models.map(m=>m.housingType))];}n.minSupplyAreaSquareMeter=Math.min(...models.flatMap(modelSupply));n.maxSupplyAreaSquareMeter=Math.max(...models.flatMap(modelSupply));return true;
}
export async function enrichApplyhomeAreas(notices,{serviceKey="",fetcher=fetch,extractor=extract,delay=350,concurrency=5,budgetMs=480000,attachmentLookup=null}={}){
  const candidates=notices.filter(target),audit=[],cache=new Map(),pdfCache=new Map(),start=Date.now();let cursor=0,failures=0;
  const originals=new Map(notices.filter(n=>!n.stale&&identity(n,aptPath)).map(n=>[identity(n,aptPath).number,n]));
  await Promise.all(Array.from({length:Math.min(concurrency,candidates.length)},async()=>{
    while(cursor<candidates.length){
      const n=candidates[cursor++];let status="unverified",url=null,reason=null,reference=null;
      try{
        if(Date.now()-start>budgetMs||failures>=20){status="budget-or-outage";continue;}
        if(!identity(n)){status="invalid-identity";continue;}
        await pause(delay);
        url=attachmentLookup?await attachmentLookup(n):attachmentUrl(n,String(await bytes(n.officialUrl,fetcher,2*1024*1024)));
        if(!url||!validAttachment(n,url)){status="no-official-attachment";continue;}
        const buffer=await bytes(url,fetcher),doc=await extractor(buffer),parsed=parseAreaDocument(doc,n);
        failures=0;
        const source={noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:url,sha256:createHash("sha256").update(buffer).digest("hex"),format:doc.format};
        if(n.type==="오피스텔"){
          status=applyOfficeAreas(n,doc,source)?"verified":"no-complete-verified-models";
          reason=status==="verified"?null:"office-table-model-mismatch";continue;
        }
        if(!parsed.identityVerified){status="no-complete-verified-models";reason="document-identity-unverified";continue;}
        if(applyAreas(n,parsed,source,null)){status="verified";continue;}
        let original=null;
        if(parsed.original){
          const num=parsed.original.number;reference=num;
          original=originals.get(num);
          if(!original&&serviceKey&&originalNotice(num)?.type==="민간분양"){if(!cache.has(num))cache.set(num,originalApi(num,serviceKey).catch(()=>null));original=await cache.get(num);}
        }
        if(applyAreas(n,parsed,source,original)){status="verified";continue;}
        if(reference){
          if(!pdfCache.has(reference))pdfCache.set(reference,originalPdf(reference,fetcher,extractor).catch(()=>null));
          const pdf=await pdfCache.get(reference);
          if(pdf&&applyAreas(n,parsed,source,original,pdf)){status="verified";continue;}
          reason=pdf?(pdf.rows.length?"original-model-mismatch":"original-table-unavailable"):"original-document-unavailable";
        }else reason=parsed.ambiguousOriginal?"ambiguous-original-reference":"no-original-reference-or-table";
        status="no-complete-verified-models";
      }catch{failures++;status="fetch-or-extract-error";}
      finally{n.areaVerification={status,reason,reference,attachmentUrl:url&&validAttachment(n,url)?url:null};audit.push({id:n.id,status,reason,reference,attachmentUrl:url,models:n.models?.length||0,verifiedModels:n.models?.filter(m=>m.areaEvidence||m.areaVariants?.length).length||0});}
    }
  }));
  audit.sort((a,b)=>a.id.localeCompare(b.id));
  if(process.env.APPLYHOME_AREA_AUDIT_PATH)await writeFile(process.env.APPLYHOME_AREA_AUDIT_PATH,JSON.stringify(audit,null,2)+"\n");
  console.log("APPLYHOME_AREA_AUDIT "+JSON.stringify({total:audit.length,counts:Object.fromEntries([...new Set(audit.map(a=>a.status))].map(s=>[s,audit.filter(a=>a.status===s).length]))}));
  return audit;
}
