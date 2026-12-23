import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { officialLhUrl } from "./lh-detail.mjs";
import { isRentalNotice } from "../public/js/quality.js";
import { officialIdentity } from "./notice-identity.mjs";
import { lhTableRows, lhOfficeTableRows, uniqueRow } from "./area-table-rows.mjs";
import { parseAttachment } from "./attachment-parse.mjs";
const exec=promisify(execFile), MAX=32*1024*1024;
const officialSH=n=>{
  try{const u=new URL(n.officialUrl);return n.source==="sh"&&u.origin==="https://www.i-sh.co.kr"&&u.pathname==="/app/lay2/program/S1T294C296/www/brd/m_244/view.do"&&u.searchParams.getAll("seq").length===1&&u.searchParams.get("seq")===n.id.split(":")[1]?u.href:null;}catch{return null;}
};
const noticeFile=name=>/공고|모집|분양광고/.test(name)&&/\.(pdf|hwp|hwpx)$/i.test(name)&&!/팸플|팜플|서약|위임|동의|참고|최초공고|동호표|잔여세대목록|양식/.test(name);
const correction=name=>/정정|수정/.test(name);
export function selectAttachments(n,html){
  let list=[];
  if(officialLhUrl(n)) {
    // The official LH fileDownLoad() routes these exact attachment IDs to lhFile.do.
    list=[...html.matchAll(/<a\b[^>]*href=["']javascript:fileDownLoad\('([0-9]+)'\);?["'][^>]*>([^<]+)<\/a>/gi)].map(m=>({name:m[2].trim(),url:"https://apply.lh.or.kr/lhapply/lhFile.do?fileid="+m[1]}));
  } else if(officialSH(n)){
    // Official sh_innorix.js / innorix.config.js builds innoFD.do from the board metadata. The viewer returns converted HTML, not the original PDF.
    try {
      const rows=JSON.parse(html.match(/initParam\.downList\s*=\s*(\[[^\n]*?\]);/)?.[1]||"[]");
      list=rows.filter(r=>r.brdId==="GS0401"&&r.seq===n.id.split(":")[1]&&r.fileTp==="A"&&/^\d+$/.test(r.fileSeq)).map(r=>({name:r.oriFileNm,url:"https://www.i-sh.co.kr/app/com/file/innoFD.do?brdId=GS0401&seq="+r.seq+"&fileTp=A&fileSeq="+r.fileSeq,viewerUrl:"https://www.i-sh.co.kr/app/com/util/htmlConverter.do?brd_id=GS0401&seq="+r.seq+"&data_tp=A&file_seq="+r.fileSeq}));
    }catch{}
  }
  list=list.filter(x=>noticeFile(x.name));
  // Prefer explicitly corrected document, never combine it with a prior version.
  if(list.some(x=>correction(x.name))) list=list.filter(x=>correction(x.name));
  // Multiple unrelated document stems are ambiguous; PDF/HWP(X) siblings are alternatives only.
  const stems=new Set(list.map(x=>x.name.replace(/^\d+\.\s*/,"").replace(/\.(pdf|hwp|hwpx)$/i,"").replace(/\(1\)$/,"")));
  if(stems.size!==1)return [];
  return list.sort((a,b)=>Number(/\.pdf$/i.test(b.name))-Number(/\.pdf$/i.test(a.name))).slice(0,3);
}
export async function bytes(url,fetcher,limit=MAX){
  let res=await fetcher(url,{signal:AbortSignal.timeout(20000),redirect:"error",headers:{Accept:"*/*","User-Agent":"Mozilla/5.0"}});
  if([502,503,504].includes(res.status)){await res.body?.cancel();await pause(1000);res=await fetcher(url,{signal:AbortSignal.timeout(20000),redirect:"error",headers:{Accept:"*/*","User-Agent":"Mozilla/5.0"}});}
  if(!res.ok)throw Error("http-"+res.status);
  if(Number(res.headers.get("content-length"))>limit){await res.body?.cancel();throw Error("size-limit");}
  const reader=res.body.getReader(),chunks=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>limit)throw Error("size-limit");chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks,length);
}
export async function extract(buffer) {
  const dir=await mkdtemp(join(tmpdir(),"bunyang-doc-"));
  try{
    const path=join(dir,"notice");await writeFile(path,buffer);
    const {stdout}=await exec("python3",[fileURLToPath(new URL("./attachment-text.py",import.meta.url)),path],{timeout:35000,maxBuffer:40*1024*1024});
    return JSON.parse(stdout);
  }finally{await rm(dir,{recursive:true,force:true});}
}
export function applyLhAreas(n,doc,source){
  if(n.source!=="lh"||!n.models?.length||n.minSupplyAreaSquareMeter||n.models.some(m=>m.supplyArea))return false;
  if(/오피스텔/.test(n.title)){
    const selected=n.models.map(m=>uniqueRow(lhOfficeTableRows(doc),m));
    if(selected.some(r=>!r))return false;
    n.models=n.models.map((m,i)=>({...m,buildingCommonArea:selected[i].commonArea,buildingSubtotalArea:selected[i].supplyArea,contractArea:selected[i].contractArea,areaEvidence:{...source,...selected[i],method:"lh-office-table"}}));
    return true;
  }
  const rows=lhTableRows(doc),selected=n.models.map(m=>uniqueRow(rows,m,{lh:true}));
  if(selected.some((r,i)=>!r||Math.abs(r.exclusiveArea-n.models[i].exclusiveArea)>=0.00015))return false;
  n.models=n.models.map((m,i)=>({...m,commonArea:selected[i].commonArea,supplyArea:selected[i].supplyArea,areaEvidence:{...source,...selected[i],method:"lh-table"}}));
  n.minSupplyAreaSquareMeter=Math.min(...n.models.map(m=>m.supplyArea));
  n.maxSupplyAreaSquareMeter=Math.max(...n.models.map(m=>m.supplyArea));return true;
}
export function applyAttachment(n,analysis,evidence){
  // These totals are listed ranges, not a unit-weighted LH average or ApplyHome model maximum.
  if(analysis.price){
    n.documentPriceBasis=n.source==="sh"?"sh-building":/일반매각/.test(n.title)?"lh-unit-sale":"lh-listed-floor";
    n.minDocumentPriceTenThousand=analysis.price.min.won/10000;n.maxDocumentPriceTenThousand=analysis.price.max.won/10000;
    n.documentPriceEvidence={...evidence,...analysis.price};
  }
  if(analysis.landRent&&n.source==="sh"&&/토지임대부/.test(n.title)){
    n.minMonthlyLandRentWon=analysis.landRent.min.won;n.maxMonthlyLandRentWon=analysis.landRent.max.won;
    n.landRentEvidence={...evidence,...analysis.landRent};
  }
  if(!n.moveIn&&analysis.moveIn){n.moveIn=analysis.moveIn.value;n.moveInEvidence={...evidence,...analysis.moveIn};}
  if(!/오피스텔/.test(n.title)&&!n.minSupplyAreaSquareMeter&&!n.maxSupplyAreaSquareMeter&&analysis.supplyEvidence?.length&&!n.models?.some(m=>m.supplyArea)){
    const rows=analysis.supplyEvidence;
    const min=rows.reduce((a,b)=>a.value<=b.value?a:b),max=rows.reduce((a,b)=>a.value>=b.value?a:b);
    n.minSupplyAreaSquareMeter=min.value;n.maxSupplyAreaSquareMeter=max.value;
    n.documentSupplyEvidence={...evidence,min,max,count:rows.length};
  }
  // Do not overwrite or broaden existing structured model ranges with partial document extraction.
  if(!n.minAreaSquareMeter&&!n.models?.length&&analysis.areas.length){
    n.minAreaSquareMeter=Math.min(...analysis.areas);n.maxAreaSquareMeter=Math.max(...analysis.areas);
    n.exclusiveAreas=analysis.areas;n.areaBasis="exclusive-v2";
    n.documentAreaEvidence={...evidence,min:analysis.areaEvidence.find(a=>a.value===n.minAreaSquareMeter),max:analysis.areaEvidence.find(a=>a.value===n.maxAreaSquareMeter)};
  }
}
// Retain original notices for history; only exact title/region/source matches with a later correction.
export function markEarlierRevisions(notices){
  const title=n=>String(n.title||"").replace(/\[정정공고\]|\[정정\]|\(정정공고\)|\(정정\)/g,"").replace(/\s+/g,"");
  const corrections=notices.filter(n=>["lh","sh"].includes(n.source)&&correction(n.title)&&n.publishedAt&&!n.stale);
  for(const n of notices){
    if(!n.publishedAt||!n.region)continue;
    const matches=corrections.filter(c=>c.id!==n.id&&c.source===n.source&&c.region===n.region&&title(c)===title(n)&&c.publishedAt>n.publishedAt).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
    if(matches.length&&(matches.length===1||matches[0].publishedAt!==matches[1].publishedAt))n.supersededBy=matches[0].id;
  }
}
export async function enrichAttachments(notices,{htmlByUrl=new Map(),fetcher=fetch,extractor=extract,delay=400,concurrency=2}={}){
  const rows=notices.filter(n=>!n.stale&&!isRentalNotice(n)&&(officialSH(n)||officialLhUrl(n)&&(!n.minAveragePriceTenThousand||!n.moveIn||!n.minSupplyAreaSquareMeter)));
  // Corrected notices are evaluated first, without copying values between notice IDs.
  rows.sort((a,b)=>Number(correction(b.title))-Number(correction(a.title))||String(b.publishedAt).localeCompare(String(a.publishedAt)));
  const evidence=[];let cursor=0;
  await Promise.all(Array.from({length:Math.min(concurrency,rows.length)},async()=>{
    while(cursor<rows.length){
      const n=rows[cursor++];let status="no-unique-attachment",attempts=[];
      try{
        const url=officialLhUrl(n)||officialSH(n);
        const html=htmlByUrl.get(n.officialUrl)||String(await bytes(url,fetcher,4*1024*1024));
        const identity=officialIdentity(n,html);if(identity)n.houseIdentity=identity;
        const files=selectAttachments(n,html);
        if(n.source==="sh"&&files.length)n.officialAttachment={filename:files[0].name,viewerUrl:files[0].viewerUrl,downloadUrl:files[0].url,status:"unverified"};
        for(const f of files){
          try{
            await pause(delay);
            const buffer=await bytes(f.url,fetcher), sha256=createHash("sha256").update(buffer).digest("hex");
            const doc=await extractor(buffer);
            // Only the isolated PR workflow sets this directory; never publish documents to Pages.
            if(n.source==="sh"&&process.env.SH_ATTACHMENT_EVIDENCE_DIR&&/^sh:\d+$/.test(n.id)&&doc.format==="pdf"){
              await writeFile(join(process.env.SH_ATTACHMENT_EVIDENCE_DIR,n.id.replace(":","-")+"-"+sha256.slice(0,12)+".pdf"),buffer);
            }
            const parsed=parseAttachment(doc,n);
            const source={noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:f.url,filename:f.name,sha256,format:doc.format,corrected:correction(n.title)||correction(f.name)};
            attempts.push({name:f.name,status:"parsed",format:doc.format});
            status="parsed-no-verified-values";
            const modelAreas=applyLhAreas(n,doc,source);
            if(modelAreas||parsed.price||parsed.landRent||parsed.moveIn||parsed.supplyAreas.length){applyAttachment(n,parsed,source);status="verified";break;}
          }catch(e){status="attachment-unavailable";attempts.push({name:f.name,status:/^http-\d+|^size-limit$/.test(e.message)?e.message:"download-or-extraction-failed"});}
        }
      }catch{status="notice-unavailable";}
      if(n.officialAttachment)n.officialAttachment.status=status;
      evidence.push({id:n.id,status,attempts,price:n.minDocumentPriceTenThousand??null,moveIn:n.moveInEvidence?.value??null,landRent:n.minMonthlyLandRentWon??null});
    }
  }));
  evidence.sort((a,b)=>a.id.localeCompare(b.id));
  console.log("ATTACHMENT_AUDIT "+JSON.stringify(evidence));
  return evidence;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [input,output]=process.argv.slice(2);
  if(!input||!output||resolve(input)===resolve(output))throw Error("Separate isolated input/output required");
  const snapshot=JSON.parse(await readFile(input,"utf8"));
  const evidence=await enrichAttachments(snapshot.notices);
  await writeFile(output,JSON.stringify({snapshot,evidence},null,2)+"\n");
}
