// Read-only feasibility probe, isolated CI only. Never return unit records or enrich sale area.
import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const base="https://apis.data.go.kr/1613000/BldRgstHubService/";
// Legal-dong lookup inputs and parcel from official notices.
// A multi-parcel notice may only be probed at its stated first parcel, never treated as a full-site match.
const parcels=[
 {label:"동대문구 답십리동 75-18",expectedName:"그린힐스아파트",sigunguCd:"11230",bjdongCd:"10500",bun:"0075",ji:"0018"},
 {label:"동대문구 제기동 892-65",expectedName:"이안센트럴제기동역",sigunguCd:"11230",bjdongCd:"10300",bun:"0892",ji:"0065"},
 {label:"강동구 둔촌동 435-5",expectedName:"둔촌월드메르디앙올림픽파크",sigunguCd:"11740",bjdongCd:"10600",bun:"0435",ji:"0005"},
 {label:"서초구 방배동 952-2",expectedName:"디엠그레이스서초",sigunguCd:"11650",bjdongCd:"10100",bun:"0952",ji:"0002"},
 {label:"연수구 동춘동 1148-1",expectedName:"연수서해그랑블5단지",sigunguCd:"28185",bjdongCd:"10500",bun:"1148",ji:"0001"},
 {label:"광명시 소하동 30-1 (대표 필지)",expectedName:"광명소하파크타워",sigunguCd:"41210",bjdongCd:"10400",bun:"0030",ji:"0001",representativeParcel:true}
];
export async function probeRegister(key,fetcher=fetch){
 if(!key)return {status:"no-key",results:[]};
 const results=[];
 for(const p of parcels)for(const endpoint of ["getBrTitleInfo","getBrExposInfo","getBrExposPubuseAreaInfo"]){
  const {label,expectedName,representativeParcel=false,...parcel}=p,u=new URL(base+endpoint);
  u.search=new URLSearchParams({...parcel,platGbCd:"0",serviceKey:key,_type:"json",pageNo:"1",numOfRows:endpoint==="getBrTitleInfo"?"100":"1"});
  let result={label,endpoint,status:"unavailable",...(representativeParcel?{representativeParcel:true}:{})};
  try{
   const res=await fetcher(u,{signal:AbortSignal.timeout(12000)});
   result.http=res.status;
   if(res.ok){
    const j=await res.json(),h=j.response?.header,b=j.response?.body;
    const code=String(h?.resultCode??"");
    if(/^\d{1,4}$/.test(code))result.resultCode=code;
    if(["00","0","0000"].includes(code)&&b?.totalCount!=null&&Number.isSafeInteger(Number(b.totalCount))&&Number(b.totalCount)>=0){
      result.count=Number(b.totalCount);result.status=result.count?"records-available":"no-records";
      if(endpoint==="getBrTitleInfo"&&result.count>0){
       const normalize=v=>String(v??"").replace(/[^가-힣a-zA-Z0-9]/g,"").toLowerCase();
       const items=b.items?.item,records=Array.isArray(items)?items:items?[items]:[];
       const matches=records.filter(r=>normalize(r.bldNm)===normalize(expectedName));
       result.exactNameMatches=matches.length;
       result.pageComplete=records.length===result.count;
       result.approvalDates=[...new Set(matches.map(r=>String(r.useAprDay??"")).filter(v=>/^\d{8}$/.test(v)))].sort();
       // A parcel-level match is not enough to identify a sale type or its residential common area.
      }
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
