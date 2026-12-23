// Isolated read-only check of official notices with past or current expected move-in.
import {pathToFileURL} from "node:url";
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {bytes,extract} from "./attachments.mjs";
import {attachmentUrl,parseAreaDocument} from "./applyhome-areas.mjs";
import {reviewCandidates} from "./building-register-review.mjs";
// Only explicit affirmative wording in a housing notice, not predicted dates or defect/legal clauses.
const completed=/(?:사용승인검사\s*\(준공\)\s*및\s*보존등기가\s*완료|사용승인을\s*득하였|\d{4}년\s*\d{1,2}월\s*준공\s*완료한\s*주택)/;
export function completionEvidence(doc){
 for(const p of doc.pages||[])for(const line of p.text.split("\n")){
  if(completed.test(line)&&!/(예정|미완료|미승인|불가)/.test(line))return {page:p.page,section:p.section,line:line.trim()};
 }
 return null;
}
const [input,output]=process.argv.slice(2);
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href&&input&&output){
 const data=JSON.parse(await readFile(input,"utf8")),month=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit"}).format(new Date());
 const ids=new Set(reviewCandidates(data.notices,month).filter(c=>["past-expected","current-month"].includes(c.stage)).map(c=>c.id));
 const rows=[];
 for(const n of data.notices.filter(n=>ids.has(n.id))){
  let row={id:n.id,status:"not-confirmed"};
  try{
   const url=attachmentUrl(n,String(await bytes(n.officialUrl,fetch,2*1024*1024)));
   if(!url){rows.push({...row,status:"no-attachment"});continue;}
   const buffer=await bytes(url,fetch),doc=await extract(buffer),parsed=parseAreaDocument(doc,n),e=completionEvidence(doc);
   if(e&&parsed.identityVerified)row={...row,status:"official-notice-completed",attachmentUrl:url,sha256:createHash("sha256").update(buffer).digest("hex"),...e};
   else if(!parsed.identityVerified)row.status="identity-unverified";
  }catch{row.status="fetch-or-extract-error";}
  rows.push(row);
 }
 await writeFile(output,JSON.stringify(rows,null,2)+"\n");console.log("COMPLETION_REVIEW",JSON.stringify(rows));
}
