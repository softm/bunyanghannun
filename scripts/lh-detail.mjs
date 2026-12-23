import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { isRentalNotice, normaliseMoveIn } from "../public/js/quality.js";

const strip = s => s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&#13217;|&#x33a1;/gi,"㎡").replace(/\s+/g," ").trim();
const number = s => /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s) && Number(s.replaceAll(",","")) > 0 ? Number(s.replaceAll(",","")) : null;
const range = values => values.length ? [Math.min(...values),Math.max(...values)] : [null,null];
const cells = row => [...row.matchAll(/<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi)].map(m=>({value:strip(m[3]),span:/\b(?:rowspan|colspan)\s*=\s*["']?(?!1\b)\d/i.test(m[2])}));
export function officialLhUrl(notice) {
  try {
    const u = new URL(notice.officialUrl);
    return notice.source==="lh" && !isRentalNotice(notice) && u.origin==="https://apply.lh.or.kr" &&
      !u.username && !u.password && u.pathname==="/lhapply/apply/wt/wrtanc/selectWrtancInfo.do" &&
      u.searchParams.getAll("panId").length===1 && u.searchParams.get("panId")===notice.id.split(":")[1] ? u.href : null;
  } catch { return null; }
}
export function parseLhDetail(raw) {
  const html=raw.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi,"");
  const months=[...new Set([...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(m=>strip(m[1]).match(/^입주\s*예정(?:일|월)\s*:?\s*(\d{4}(?:\s*년\s*\d{1,2}월|[.-]\d{1,2}))$/)?.[1]).map(s=>normaliseMoveIn(s?.replace(/\s/g,""))).filter(Boolean))];
  const models=[];
  for(const [,table] of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const head=table.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i)?.[1];
    const body=table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1];
    if(!head||!body) continue;
    const headers=cells(head), labels=headers.map(c=>c.value.replace(/\s/g,""));
    const type=labels.indexOf("주택형"), area=labels.indexOf("전용면적(㎡)"), price=labels.indexOf("평균분양가격(원)");
    if(type<0||area<0||price<0||headers.some(c=>c.span)) continue;
    for(const [,row] of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const c=cells(row);
      if(c.length!==headers.length||c.some(x=>x.span)) continue;
      const housingType=c[type].value, exclusiveArea=number(c[area].value), won=number(c[price].value);
      if(!housingType||/합계|소계|계$/.test(housingType)||(!exclusiveArea&&!won)) continue;
      models.push({housingType,exclusiveArea,supplyArea:null,averagePriceTenThousand:won===null?null:won/10000});
    }
  }
  const unique=[...new Map(models.map(m=>[JSON.stringify(m),m])).values()];
  const [minAreaSquareMeter,maxAreaSquareMeter]=range(unique.map(m=>m.exclusiveArea).filter(v=>v!==null));
  const [minAveragePriceTenThousand,maxAveragePriceTenThousand]=range(unique.map(m=>m.averagePriceTenThousand).filter(v=>v!==null));
  return {models:unique,housingTypes:[...new Set(unique.map(m=>m.housingType))],minAreaSquareMeter,maxAreaSquareMeter,
    exclusiveAreas:[...new Set(unique.map(m=>m.exclusiveArea).filter(v=>v!==null))],areaBasis:"exclusive-v2",
    minAveragePriceTenThousand,maxAveragePriceTenThousand,priceBasis:"lh-average",
    moveIn:months.length===1?months[0]:"",moveInMonths:months};
}
export async function enrichLhDetails(notices,{fetcher=fetch,delay=400,concurrency=3}={}) {
  const rows=notices.filter(n=>n.source==="lh"&&!isRentalNotice(n));
  const htmlByUrl=new Map(), evidence=[];
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(concurrency,rows.length)},async()=>{
    while(cursor<rows.length) {
      const n=rows[cursor++], url=officialLhUrl(n);
      let status="invalid-url";
      if(url) {
        try {
          await pause(delay);
          let res=await fetcher(url,{signal:AbortSignal.timeout(15000),redirect:"error"});
          if ([502,503,504].includes(res.status)) { await res.body?.cancel(); await pause(1500); res=await fetcher(url,{signal:AbortSignal.timeout(15000),redirect:"error"}); }
          status="http-"+res.status;
          if(res.ok) {
            const html=await res.text();
            const data=parseLhDetail(html);
            status=data.models.length||data.moveInMonths.length?"parsed":"no-structured-data";
            if(status==="parsed"){
              // Original completion month on resale is not a new scheduled move-in.
              if(data.moveIn && n.publishedAt && (data.moveIn < n.publishedAt.slice(0,7) || (/일반매각/.test(n.title) && data.moveIn === n.publishedAt.slice(0,7)))) data.moveIn="";
              Object.assign(n,data,{lhDetailSourceUrl:url,lhDetailFetchedAt:new Date().toISOString()});
              htmlByUrl.set(n.officialUrl,html);
            }
          }
        } catch { status="fetch-error"; }
      }
      evidence.push({id:n.id,url,status,models:n.models?.length||0,price:n.minAveragePriceTenThousand??null,area:n.minAreaSquareMeter??null,moveIn:n.moveIn||null});
    }
  }));
  evidence.sort((a,b)=>a.id.localeCompare(b.id));
  console.log("LH_DETAIL_AUDIT "+JSON.stringify({total:rows.length,parsed:evidence.filter(x=>x.status==="parsed").length,price:evidence.filter(x=>x.price!==null).length,area:evidence.filter(x=>x.area!==null).length,moveIn:evidence.filter(x=>x.moveIn).length,statuses:Object.fromEntries([...new Set(evidence.map(x=>x.status))].map(s=>[s,evidence.filter(x=>x.status===s).length]))}));
  return {htmlByUrl,evidence};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [input,output]=process.argv.slice(2);
  if(!input||!output||input===output) throw Error("Use separate input and output paths");
  const snapshot=JSON.parse(await readFile(input,"utf8"));
  snapshot.notices=snapshot.notices.filter(n=>!isRentalNotice(n));
  const {evidence}=await enrichLhDetails(snapshot.notices);
  await writeFile(output,JSON.stringify({snapshot,evidence},null,2)+"\n");
}
