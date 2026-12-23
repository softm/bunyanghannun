import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { bytes, extract } from "./attachments.mjs";
import { officialIdentity } from "./notice-identity.mjs";
import { fetchJson, summariseModels } from "./sources.mjs";
const detailPath="/ai/aia/selectAPTRemndrLttotPblancDetailView.do";
const attachmentPath="/ai/aia/getAtchmnfl.do";
const aptPath="/ai/aia/selectAPTLttotPblancDetail.do";
export const typeKey=v=>{const m=String(v||"").trim().match(/^(\d{1,3}\.\d{4})([A-Z][0-9]*)?$/i);return m?Number(m[1]).toFixed(4)+(m[2]||"").toUpperCase():null;};
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<0.00015;
const sum=(a,b)=>+(a+b).toFixed(4);
const valid=(ex,co,su)=>ex>0&&co>0&&su>ex&&close(sum(ex,co),su);
export function target(n){return !n.stale&&n.source==="applyhome"&&["무순위","임의공급"].includes(n.type)&&(!n.minSupplyAreaSquareMeter||n.models?.some(m=>!m.supplyArea));}
function identity(n,path=detailPath){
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
  const id=identity(n);if(!id||!doc.pages?.some(p=>new RegExp("주택\\s*관리\\s*번호\\s*(?:는|은|[:：])?\\s*"+id.number+"(?!\\d)").test(p.text)))return {rows:[],original:null};
  const rows=[],refs=[];
  for(const p of doc.pages){
    const pos=p.page?{page:p.page}:{section:p.section};
    for(const m of p.text.matchAll(/최초\s*(?:입주자모집공고\s*)?주택\s*관리\s*번호\s*(?:는|은|[:：])?\s*(20\d{8})(?!\d)/g)){
      if(m[1]!==id.number)refs.push({...pos,number:m[1],line:m[0]});
    }
    const lines=p.text.split("\n");
    for(let i=0;i<lines.length;i++){
      // Require a housing-supply table with an explicit exclusive/common/subtotal header.
      const header=lines.slice(Math.max(0,i-2),i+1).join(" ").replace(/\s/g,"");
      if(!/주택형/.test(header)||!/주거전용/.test(header)||!/주거공용/.test(header)||!/소계|공급면적/.test(header))continue;
      for(let j=i+1;j<Math.min(i+17,lines.length);j++){
        const line=lines[j];
        if(j>i+3&&/합계|기타공용면적|공급금액|분양가격/.test(line))break;
        // The type code is followed by an optional nominal type, then exclusive/common/subtotal.
        const m=line.match(/(?:^|\s)(\d{1,3}\.\d{4}[A-Z0-9]*)(?:\s+\d{1,3}[A-Z][0-9]*|\s+\d{1,3})?\s+(\d{1,3}\.\d{3,4})\s+(\d{1,3}\.\d{3,4})\s+(\d{1,3}\.\d{3,4})(?=\s|$)/i);
        if(!m)continue;
        const [exclusiveArea,commonArea,supplyArea]=m.slice(2).map(Number);
        if(close(parseFloat(m[1]),exclusiveArea)&&valid(exclusiveArea,commonArea,supplyArea))rows.push({...pos,line:line.trim(),housingType:m[1],exclusiveArea,commonArea,supplyArea});
      }
    }
  }
  const unique=[...new Set(refs.map(r=>r.number))];
  return {rows,original:unique.length===1?refs[0]:null};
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
export function applyAreas(n,parsed,source,original){
  if(!n.models?.length)return false;
  const oid=original&&identity(original,aptPath);
  const verifiedOriginal=oid&&parsed.original?.number===oid.number&&oid.number===oid.noticeNumber&&n.address&&String(original.address||"").replace(/\s/g,"")===n.address.replace(/\s/g,"");
  const models=n.models.map(m=>{
    if(m.supplyArea)return m;
    const key=typeKey(m.housingType);if(!key||!m.exclusiveArea)return m;
    const rows=parsed.rows.filter(r=>typeKey(r.housingType)===key&&close(r.exclusiveArea,m.exclusiveArea));
    const unique=[...new Map(rows.map(r=>[r.supplyArea+"|"+r.commonArea,r])).values()];
    if(unique.length===1){const r=unique[0];return {...m,supplyArea:r.supplyArea,commonArea:r.commonArea,areaEvidence:{...source,...r,method:"official-table"}};}
    if(unique.length>1||!verifiedOriginal)return m;
    const matches=original.models?.filter(r=>typeKey(r.housingType)===key&&close(r.exclusiveArea,m.exclusiveArea)&&r.supplyArea>r.exclusiveArea)||[];
    if(matches.length!==1)return m;
    const r=matches[0],commonArea=+(r.supplyArea-r.exclusiveArea).toFixed(4);
    if(!valid(m.exclusiveArea,commonArea,r.supplyArea))return m;
    return {...m,supplyArea:r.supplyArea,commonArea,areaEvidence:{...source,...parsed.original,method:"original-api",originalNoticeId:original.id,originalUrl:original.officialUrl,originalHousingType:r.housingType,exclusiveArea:r.exclusiveArea,commonArea,supplyArea:r.supplyArea}};
  });
  // Do not advertise a partial model range as the complete notice.
  if(models.some(m=>!m.supplyArea)||!models.some(m=>m.areaEvidence))return false;
  n.models=models;n.minSupplyAreaSquareMeter=Math.min(...models.map(m=>m.supplyArea));n.maxSupplyAreaSquareMeter=Math.max(...models.map(m=>m.supplyArea));return true;
}
export async function enrichApplyhomeAreas(notices,{serviceKey="",fetcher=fetch,extractor=extract,delay=350,concurrency=5,budgetMs=480000,attachmentLookup=null}={}){
  const candidates=notices.filter(target),audit=[],cache=new Map(),start=Date.now();let cursor=0,failures=0;
  const originals=new Map(notices.filter(n=>!n.stale&&identity(n,aptPath)).map(n=>[identity(n,aptPath).number,n]));
  await Promise.all(Array.from({length:Math.min(concurrency,candidates.length)},async()=>{
    while(cursor<candidates.length){
      const n=candidates[cursor++];let status="unverified",url=null;
      try{
        if(Date.now()-start>budgetMs||failures>=20){status="budget-or-outage";continue;}
        if(!identity(n)){status="invalid-identity";continue;}
        await pause(delay);
        url=attachmentLookup?await attachmentLookup(n):attachmentUrl(n,String(await bytes(n.officialUrl,fetcher,2*1024*1024)));
        if(!url||!validAttachment(n,url)){status="no-official-attachment";continue;}
        const buffer=await bytes(url,fetcher),doc=await extractor(buffer),parsed=parseAreaDocument(doc,n);
        failures=0;
        const source={noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:url,sha256:createHash("sha256").update(buffer).digest("hex"),format:doc.format};
        let original=null;
        if(parsed.original){
          const num=parsed.original.number;
          original=originals.get(num);
          if(!original&&serviceKey){if(!cache.has(num))cache.set(num,originalApi(num,serviceKey).catch(()=>null));original=await cache.get(num);}
        }
        status=applyAreas(n,parsed,source,original)?"verified":"no-complete-verified-models";
      }catch{failures++;status="fetch-or-extract-error";}
      finally{audit.push({id:n.id,status,attachmentUrl:url,models:n.models?.length||0,verifiedModels:n.models?.filter(m=>m.areaEvidence).length||0});}
    }
  }));
  audit.sort((a,b)=>a.id.localeCompare(b.id));
  if(process.env.APPLYHOME_AREA_AUDIT_PATH)await writeFile(process.env.APPLYHOME_AREA_AUDIT_PATH,JSON.stringify(audit,null,2)+"\n");
  console.log("APPLYHOME_AREA_AUDIT "+JSON.stringify({total:audit.length,counts:Object.fromEntries([...new Set(audit.map(a=>a.status))].map(s=>[s,audit.filter(a=>a.status===s).length]))}));
  return audit;
}
