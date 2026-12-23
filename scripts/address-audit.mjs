import {readFile,writeFile} from "node:fs/promises";
import {planQueries} from "../public/js/atlas.js";
import {isRentalNotice,officialSite} from "../public/js/quality.js";
const [source,out]=process.argv.slice(2);
const snapshot=JSON.parse(await readFile(source,"utf8"));
const rows=snapshot.notices.filter(n=>!isRentalNotice(n)).map(n=>{
 const official=(n.sites||[]).filter(s=>officialSite(s,n));
 const plan=planQueries(n);
 return {id:n.id,source:n.source,address:n.address||"",region:n.region,officialSites:official.length,status:official.length?"official":plan.status,queries:official.length?[]:plan.queries,representative:plan.representative||official.length>1};
});
const queries=[...new Set(rows.flatMap(n=>n.queries))];
const summary={generatedAt:snapshot.generatedAt,total:rows.length,byStatus:Object.fromEntries([...new Set(rows.map(r=>r.status))].map(s=>[s,rows.filter(r=>r.status===s).length])),uniqueQueries:queries.length,representativeCandidates:rows.filter(r=>r.representative).length};
await writeFile(out,JSON.stringify({summary,rows,queries},null,2)+"\n");
console.log("ADDRESS_PLAN "+JSON.stringify(summary));
