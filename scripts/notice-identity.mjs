// Official identifiers only; LH PAN_ID and SH board sequence are not housing management numbers.
import { officialLhUrl } from "./lh-detail.mjs";
const number=v=>/^20\d{8}$/.test(String(v||""))?String(v):null;
export function officialIdentity(n,html=""){
  if(n.source==="applyhome"){
    try{
      const u=new URL(n.officialUrl);
      const m=number(u.searchParams.get("houseManageNo")),p=number(u.searchParams.get("pblancNo"));
      if(u.origin==="https://www.applyhome.co.kr"&&m&&p&&u.searchParams.getAll("houseManageNo").length===1&&u.searchParams.getAll("pblancNo").length===1&&n.id.split(":")[2]===m&&n.id.split(":")[3]===p)
        return {number:m,noticeNumber:p,sourceUrl:n.officialUrl,basis:"applyhome-api"};
    }catch{}
    return null;
  }
  if(!officialLhUrl(n)&&!(n.source==="sh"&&n.officialUrl==="https://www.i-sh.co.kr/app/lay2/program/S1T294C296/www/brd/m_244/view.do?seq="+n.id.split(":")[1]))return null;
  const body=html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ");
  const ids=[...new Set([...body.matchAll(/주택\s*관리\s*번호\s*(?:는|은|[:：])?\s*(20\d{8})(?!\d)/g)].map(m=>m[1]))];
  const dates=[...new Set([...body.matchAll(/(?:입주자\s*)?모집공고일\s*(?:은|는|[:：])?\s*(20\d{2})[.\-]\s*(\d{1,2})[.\-]\s*(\d{1,2})/g)].map(m=>m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0")))];
  return ids.length===1?{number:ids[0],sourceUrl:n.officialUrl,basis:"official-labelled-html",...(dates.length===1?{noticeDate:dates[0]}:{})}:null;
}
export function linkOfficialNotices(rows){
  const groups=new Map();
  for(const n of rows){
    delete n.relatedOfficialNotices;
    if(n.stale)continue;
    if(n.source==="applyhome")n.houseIdentity=officialIdentity(n);
    if(!number(n.houseIdentity?.number)||!n.region||!n.publishedAt)continue;
    const k=[n.houseIdentity.number,n.region,n.houseIdentity.noticeDate||n.publishedAt].join("|");
    if(!groups.has(k))groups.set(k,[]);groups.get(k).push(n);
  }
  for(const candidates of groups.values()){
    const current=candidates.filter(n=>!n.supersededBy);
    // Ambiguous same-source current notices are not automatically linked.
    if(new Set(current.map(n=>n.source)).size!==current.length||current.length<2)continue;
    if(current.some(n=>n.district&&current.some(o=>o.district&&o.district!==n.district)))continue;
    for(const n of current){
      n.relatedOfficialNotices=current.filter(o=>o!==n).map(o=>({id:o.id,source:o.source,sourceName:o.sourceName,officialUrl:o.officialUrl,houseManageNo:o.houseIdentity.number}));
      const a=current.find(o=>o.source==="applyhome");
      if(!a||n===a)continue;
      const fields=[];
      // No price basis is copied. Only complete official API ranges for the same notice.
      if(!n.minSupplyAreaSquareMeter&&!n.maxSupplyAreaSquareMeter&&a.minSupplyAreaSquareMeter&&a.maxSupplyAreaSquareMeter&&!n.models?.some(m=>m.supplyArea)){
        n.minSupplyAreaSquareMeter=a.minSupplyAreaSquareMeter;n.maxSupplyAreaSquareMeter=a.maxSupplyAreaSquareMeter;fields.push("supply");
      }
      if(!n.minAreaSquareMeter&&!n.maxAreaSquareMeter&&!n.models?.length&&a.minAreaSquareMeter&&a.maxAreaSquareMeter){
        n.minAreaSquareMeter=a.minAreaSquareMeter;n.maxAreaSquareMeter=a.maxAreaSquareMeter;n.exclusiveAreas=[...new Set(a.models.map(m=>m.exclusiveArea).filter(Boolean))];fields.push("exclusive");
      }
      if(!n.moveIn&&a.moveIn){n.moveIn=a.moveIn;fields.push("moveIn");}
      if(fields.length)n.linkedOfficialEvidence={id:a.id,officialUrl:a.officialUrl,houseManageNo:a.houseIdentity.number,fields};
    }
  }
}
// Preserve raw values as evidence; quarantine a confirmed 1000x correction rather than guessing units.
export function quarantinePriceUnits(rows){
  const byId=new Map(rows.map(n=>[n.id,n]));
  for(const n of rows){
    if(n.stale||n.source!=="lh"||!n.models?.length)continue;
    const ref=byId.get(n.supersededBy);
    if(!ref||ref.stale||!n.houseIdentity||n.houseIdentity.number!==ref.houseIdentity?.number||ref.models?.length!==n.models.length)continue;
    if(!n.models.every(m=>{
      const matches=ref.models.filter(o=>o.housingType===m.housingType&&o.exclusiveArea===m.exclusiveArea);
      return matches.length===1&&m.averagePriceTenThousand>0&&Math.abs(matches[0].averagePriceTenThousand/m.averagePriceTenThousand-1000)<0.001;
    }))continue;
    n.priceUnitIssue={basis:"official-correction-1000x",referenceNoticeId:ref.id,referenceUrl:ref.officialUrl,rawMin:n.minAveragePriceTenThousand,rawMax:n.maxAveragePriceTenThousand,rawModels:n.models.map(m=>({housingType:m.housingType,averagePriceTenThousand:m.averagePriceTenThousand}))};
    n.minAveragePriceTenThousand=null;n.maxAveragePriceTenThousand=null;
    n.models=n.models.map(m=>({...m,averagePriceTenThousand:null}));
  }
}
