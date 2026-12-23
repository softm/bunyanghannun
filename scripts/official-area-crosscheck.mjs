// Independent read-only audit of the current official PDF supply table.
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {bytes,extract} from "./attachments.mjs";
import {validAttachment,parseAreaDocument,applyAreas} from "./applyhome-areas.mjs";
import {projects} from "./register-model-review.mjs";
const [input,output,updated]=process.argv.slice(2);
const data=JSON.parse(await readFile(input,"utf8"));
const rows=[];
for(const n of data.notices.filter(n=>projects.some(p=>p.ids.includes(n.id.split(":")[2])&&p.address===n.address))){
 const url=n.areaVerification?.attachmentUrl;
 const row={id:n.id,noticeUrl:n.officialUrl,attachmentUrl:url,status:"unverified"};
 try{
  if(!validAttachment(n,url)){rows.push({...row,status:"no-valid-attachment"});continue;}
  const buffer=await bytes(url,fetch),doc=await extract(buffer),parsed=parseAreaDocument(doc,n);
  Object.assign(row,{sha256:createHash("sha256").update(buffer).digest("hex"),identityVerified:parsed.identityVerified,officialRows:parsed.rows,original:parsed.original,status:parsed.identityVerified?(parsed.rows.length?"official-table-found":"no-verified-supply-table"):"identity-unverified"});
  // Public notice text only: retain short area-table headers, not dwelling lists.
  if(updated&&parsed.identityVerified&&applyAreas(n,parsed,{noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:url,sha256:row.sha256,format:doc.format},null)){n.areaVerification={status:"verified",reason:null,reference:null,attachmentUrl:url};row.status="official-table-applied";}
  row.tableHeaders=doc.pages.flatMap(p=>p.text.split("\n").filter(l=>/전용|주거공용|공급면적/.test(l)&&/면적|공용/.test(l)&&l.length<=220).slice(0,8).map(l=>({page:p.page,text:l.trim()}))).slice(0,24);
 }catch{row.status="fetch-or-extract-error";}
 rows.push(row);
}
if(updated)await writeFile(updated,JSON.stringify(data,null,2)+"\n");
await writeFile(output,JSON.stringify(rows,null,2)+"\n");
console.log("OFFICIAL_AREA_CROSSCHECK",JSON.stringify(rows.map(({tableHeaders,...r})=>r)));
