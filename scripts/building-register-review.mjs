// Read-only feasibility probe, isolated CI only. Never return unit records or enrich sale area.
import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const base="https://apis.data.go.kr/1613000/BldRgstHubService/";
// Exact official legal-dong codes (Seoul archive), exact parcel from the official notices.
// Do not derive parcel numbers from development blocks or multi-parcel representative addresses.
const parcels=[
 {label:"동대문구 답십리동 75-18",sigunguCd:"11230",bjdongCd:"10500",bun:"0075",ji:"0018"},
 {label:"동대문구 제기동 892-65",sigunguCd:"11230",bjdongCd:"10300",bun:"0892",ji:"0065"}
];
export async function probeRegister(key,fetcher=fetch){
 if(!key)return {status:"no-key",results:[]};
 const results=[];
 for(const p of parcels)for(const endpoint of ["getBrExposInfo","getBrExposPubuseAreaInfo"]){
  const {label,...parcel}=p,u=new URL(base+endpoint);
  u.search=new URLSearchParams({...parcel,platGbCd:"0",serviceKey:key,_type:"json",pageNo:"1",numOfRows:"1"});
  let result={label,endpoint,status:"unavailable"};
  try{
   const res=await fetcher(u,{signal:AbortSignal.timeout(12000)});
   result.http=res.status;
   if(res.ok){
    const j=await res.json(),h=j.response?.header,b=j.response?.body;
    const code=String(h?.resultCode??"");
    if(/^\d{1,4}$/.test(code))result.resultCode=code;
    if(["00","0","0000"].includes(code)&&b?.totalCount!=null&&Number.isSafeInteger(Number(b.totalCount))&&Number(b.totalCount)>=0){
      result.count=Number(b.totalCount);result.status=result.count?"records-available":"no-records";
    }else result.status="api-denied-or-unexpected";
   }
  }catch{result.status="network-or-format-error";}
  results.push(result);
 }
 return {status:"probed",results};
}
export function reviewCandidates(notices,month){
 return notices.filter(n=>!n.stale&&!n.minSupplyAreaSquareMeter&&n.subtype!=="오피스텔"&&!(n.source==="lh"&&/오피스텔/.test(n.title))).map(n=>({
  id:n.id,address:n.address,expectedMoveIn:n.moveIn??null,
  stage:!n.moveIn?"unknown":n.moveIn<month?"past-expected":n.moveIn===month?"current-month":"future-expected",
  // Expected move-in is not proof of completion or of register issuance.
  status:"requires-register-and-official-project-match"
 }));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,output]=process.argv.slice(2),data=JSON.parse(await readFile(input,"utf8"));
 const month=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit"}).format(new Date());
 const result={month,candidates:reviewCandidates(data.notices,month),probe:await probeRegister(process.env.DATA_GO_KR_SERVICE_KEY)};
 await writeFile(output,JSON.stringify(result,null,2)+"\n");console.log("BUILDING_REGISTER_REVIEW",JSON.stringify({candidates:result.candidates.length,probe:result.probe}));
}
