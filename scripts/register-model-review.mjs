import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {positiveNumber} from "../public/js/quality.js";
const base="https://apis.data.go.kr/1613000/BldRgstHubService/";
export const REGISTER_SOURCE="https://www.data.go.kr/data/15134735/openapi.do";
export const projects=[
 {name:"그린힐스아파트",address:"서울특별시 동대문구 답십리동 75-18 그린힐스아파트",sigunguCd:"11230",bjdongCd:"10500",bun:"0075",ji:"0018",ids:["2026940010"]},
 {name:"디엠그레이스서초",address:"서울특별시 서초구 방배동 952-2",sigunguCd:"11650",bjdongCd:"10100",bun:"0952",ji:"0002",ids:["2026940121","2026940063"]},
 {name:"연수서해그랑블5단지",address:"인천광역시 연수구 동춘동 1148-1 연수 서해그랑블 5단지",sigunguCd:"28185",bjdongCd:"10500",bun:"1148",ji:"0001",ids:["2025940314"]}
];
const norm=v=>String(v??"").replace(/[^가-힣a-zA-Z0-9]/g,"").toLowerCase();
const round=v=>Math.round(v*10000)/10000;
const equal=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<0.00005;
const date=v=>/^\d{8}$/.test(String(v??""))&&Number.isFinite(Date.parse(String(v).replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3")));
const unitKey=r=>r.hoNm?JSON.stringify([String(r.dongNm??"").trim(),String(r.hoNm).trim()]):null;
const isResidential=r=>/^(공동주택|아파트|연립주택|다세대주택)$/.test(String(r.mainPurpsCdNm??"").trim())||/^(아파트|연립주택|다세대주택)$/.test(String(r.etcPurps??"").trim());
function commonKind(r){
 const p=norm(r.etcPurps), k=String(r.exposPubuseGbCdNm??"").trim();
 if(k==="전유")return "exclusive";
 if(k!=="공용")return "unknown";
 // Housing Supply Rules Art.21(5): residential common is above-ground
 // shared residential area; underground and other facilities are excluded.
 const floor=String(r.flrGbCdNm??"").trim(),above=/^지상(?:층)?$/.test(floor),below=/^지하(?:층)?$/.test(floor);
 const main=String(r.mainAtchGbCdNm??"").trim()==="주건축물";
 const explicitResidence=/주거공용/.test(p),other=/기타공용|주차장|관리사무소|경비실|기계실|전기실|주민공동시설|부대복리시설|커뮤니티/.test(p);
 if(explicitResidence&&(below||other||/지하/.test(p)))return "unknown";
 if(other)return "other";
 if(below&&!/지상|주거공용/.test(p))return "other";
 if(main&&!above&&/^지하(?:층)?(?:공용(?:면적)?|계단실|계단|복도|승강기홀|승강기|pit|층|및|과|공용부분)+$/.test(p))return "other";
 if(explicitResidence)return "residential";
 const circ=p.replace(/^(공동주택|아파트|연립주택|다세대주택)/,"").replace(/및|과/g,"");
 // Explicit above-ground common wall or residential circulation, not generic common use.
 if(main&&above&&circ!=="홀"&&/^(?:벽체(?:공용(?:면적)?)?|계단실|계단|복도|승강기홀|승강기|엘리베이터홀|엘리베이터|ev홀|공동현관|홀)+$/.test(circ))return "residential";
 return "unknown";
}
// Limit concurrency, pace requests and retain only safe diagnostics (never URLs, keys or raw rows).
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function registerError(reason,endpoint,page,details={}){
 const e=new Error(reason);e.diagnostic={reason,endpoint,page,...details};return e;
}
export async function fetchRegisterRows(project,endpoint,key,fetcher=fetch,{pause=fetcher===fetch?wait:async()=>{},delayMs=350}={}){
 const {sigunguCd,bjdongCd,bun,ji}=project;
 let total=null, rows=[],pageSize=100;
 for(let page=1;page<=60;page++){
  const u=new URL(base+endpoint);u.search=new URLSearchParams({sigunguCd,bjdongCd,bun,ji,platGbCd:"0",serviceKey:key,_type:"json",pageNo:String(page),numOfRows:String(pageSize)});
  let body;
  for(let attempt=1;attempt<=3;attempt++){
   await pause(delayMs*(attempt===1?1:2**(attempt-1)));
   let res;
   try{res=await fetcher(u,{signal:AbortSignal.timeout(20000)});}catch{
    if(attempt<3)continue;throw registerError("network-or-timeout",endpoint,page,{attempt});
   }
   if(!res.ok){
    if([408,500,502,503,504].includes(res.status)&&attempt<3)continue;
    throw registerError("http-response",endpoint,page,{http:res.status,attempt});
   }
   const raw=await res.text().catch(()=>"");
   let j;
   try{j=JSON.parse(raw);}catch{
    const code=raw.match(/<(?:returnReasonCode|resultCode)>\s*(\d{1,4})\s*<\//)?.[1];
    if(!code&&attempt<3)continue;
    throw registerError("non-json-response",endpoint,page,{...(code?{resultCode:code}:{}),attempt});
   }
   const h=j.response?.header,b=j.response?.body,code=String(h?.resultCode??j?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode??"");
   if(!["00","0","0000"].includes(code)){
    if(["01","02","04","05"].includes(code)&&attempt<3)continue;
    throw registerError("api-result",endpoint,page,{...(/^\d{1,4}$/.test(code)?{resultCode:code}:{}),attempt});
   }
   body=b;break;
  }
  const c=Number(body?.totalCount);
  if(body?.totalCount==null||!Number.isSafeInteger(c)||c<0||c>3000||total!==null&&c!==total)throw registerError("invalid-total",endpoint,page);
  total=c;const item=body.items?.item,pageRows=Array.isArray(item)?item:item?[item]:[];
  // Honour an explicit server-side page-size cap; restart only before accepting any rows.
  const advertised=Number(body.numOfRows);
  if(page===1&&Number.isInteger(advertised)&&advertised>=50&&advertised<pageSize&&pageRows.length===Math.min(advertised,total))pageSize=advertised;
  if(pageRows.length!==Math.min(pageSize,total-rows.length))throw registerError("incomplete-page",endpoint,page,{expected:Math.min(pageSize,total-rows.length),received:pageRows.length});
  if(body.pageNo!=null&&Number(body.pageNo)!==page)throw registerError("wrong-page",endpoint,page);
  rows.push(...pageRows);
  if(rows.length===total)return rows;
 }
 throw registerError("page-limit",endpoint,60);
}
export function matchRegisterModels(project,notice,title,units,areas,asOf){
 const output={id:notice.id,status:"unverified",models:[],counts:{titles:title.length,units:units.length,areaRows:areas.length},classification:{},unknownPurposeSummary:{},unknownExactUsage:{},exclusiveAreaFrequency:{}};
 const approvalDates=[...new Set(title.map(r=>String(r.useAprDay)))].sort();
 if(!title.length||title.some(r=>norm(r.bldNm)!==norm(project.name)||!date(r.useAprDay)||String(r.useAprDay)>asOf||String(r.useAprDay)>String(notice.publishedAt??"").replaceAll("-",""))){output.status="title-or-approval-mismatch";return output;}
 output.approvalDates=approvalDates;
 const inProject=r=>!r.bldNm||norm(r.bldNm)===norm(project.name);
 const byUnit=new Map(), duplicates=new Set(), perUnit=new Map(), distinctRows=new Set(), repeatedStairLabels=new Map();
 for(const r of units){const k=unitKey(r);if(!k||title.length>1&&!String(r.dongNm??"").trim()||!inProject(r)){output.status="unit-identity-mismatch";return output;}if(byUnit.has(k))duplicates.add(k);byUnit.set(k,r);}
 if(duplicates.size){output.status="duplicate-unit-key";return output;}
 for(const r of areas){
  const fingerprint=JSON.stringify(r);if(distinctRows.has(fingerprint)){output.status="duplicate-area-row";return output;}distinctRows.add(fingerprint);
  const k=unitKey(r),kind=commonKind(r);output.classification[kind]=(output.classification[kind]||0)+1;
  if(kind==="unknown"){
   // Aggregate official usage terms only; never include any dwelling name, ID, address or free text outside the usage vocabulary.
   const p=String(r.etcPurps??"").trim(),terms=p.match(/주거공용|기타공용|공동주택|아파트|연립주택|다세대주택|계단실|계단|복도|승강기홀|승강기|엘리베이터홀|엘리베이터|공동현관|공용면적|공용부분|공용부|공용|벽체|주차장|관리사무소|기계실|전기실|경비실|주민공동시설|부대복리시설|지하|창고|피트|홀|현관|방재실|다목적실|경로당|어린이집|기타/g)||[];
   const label=(terms.join("+")||"미분류")+"/"+(["주건축물","부속건축물"].includes(r.mainAtchGbCdNm)?r.mainAtchGbCdNm:"미확인")+"/"+(["지상","지하","옥탑"].includes(r.flrGbCdNm)?r.flrGbCdNm:"미확인");
   output.unknownPurposeSummary[label]=(output.unknownPurposeSummary[label]||0)+1;
   // Only export exact strings made entirely of public-purpose vocabulary and punctuation.
   // No floor number, unit, building ID, or arbitrary free text leaves the runner.
   const vocab=/주거공용|기타공용|공동주택|아파트|연립주택|다세대주택|계단실|계단|복도|승강기홀|승강기|엘리베이터홀|엘리베이터|공동현관|공용면적|공용부분|공용부|공용|벽체|주차장|관리사무소|기계실|전기실|경비실|주민공동시설|부대복리시설|지하|지상|옥탑|창고|피트|홀|현관|방재실|다목적실|경로당|어린이집|기타|층|부분|면적|시설|전실|외벽|내벽|벽|통로|및|과|별|공간|공동|주거|주택|건축물|PIT|E\/V|EV|옥외|옥내|외부|내부|연결|대피|방풍|출입|승강장|승강|공조|샤프트|실|건물|지붕|층|\d{1,2}층|[\s,/·ㆍ:;()\[\]+.\-~&、ㆍ\u318D]/gi;
   const exact=p.length<=120&&!p.replace(vocab,"")?p||"(빈값)":"(비공개 용어 포함)";
   const context=[exact,["주건축물","부속건축물"].includes(r.mainAtchGbCdNm)?r.mainAtchGbCdNm:"미확인",["지상","지하","옥탑"].includes(r.flrGbCdNm)?r.flrGbCdNm:"미확인",["공동주택","아파트","계단실","기타","주차장"].includes(r.mainPurpsCdNm)?r.mainPurpsCdNm:"미확인"].join(" / ");
   output.unknownExactUsage[context]=(output.unknownExactUsage[context]||0)+1;
   // Repeated use-category text is public register metadata, not dwelling data.
   // Allow only aggregate staircase labels containing floor/circulation terms;
   // no unit/address markers, digits outside floor designation or other IDs.
   if(project.name==="연수서해그랑블5단지"&&p.length<=100&&p.includes("계단실")&&p.includes("지하")&&!/주소|번지|성명|이름|호수|\d+동|\d+호|[0-9]/.test(p.replace(/\d{1,2}층/g,""))&&/^[가-힣a-zA-Z0-9\s()/,·ㆍ.\-+&\[\]~]+$/.test(p))repeatedStairLabels.set(p,(repeatedStairLabels.get(p)||0)+1);

  }
  if(!k||!byUnit.has(k)||!inProject(r)){output.status="unmatched-area-row";return output;}
  if(!perUnit.has(k))perUnit.set(k,[]);perUnit.get(k).push(r);
 }
 output.repeatedStairUsage=Object.fromEntries([...repeatedStairLabels].filter(([,count])=>count>=5));
 if([...byUnit.keys()].some(k=>!perUnit.get(k)?.some(r=>commonKind(r)==="exclusive"))){output.status="incomplete-unit-area-coverage";return output;}
 for(const rows of perUnit.values()){
  const ex=round(rows.filter(r=>commonKind(r)==="exclusive").reduce((a,r)=>a+(positiveNumber(r.area)||0),0));
  if(ex>0)output.exclusiveAreaFrequency[ex]=(output.exclusiveAreaFrequency[ex]||0)+1;
 }
 for(const m of notice.models||[]){
  const exact=positiveNumber(m.exclusiveArea),model={housingType:m.housingType,exclusiveArea:exact,status:"no-exact-exclusive-match",unitCount:0};
  if(m.supplyArea||m.areaVariants?.length||!exact){model.status="already-known-or-variant";output.models.push(model);continue;}
  const candidates=[];
  for(const [k,u] of byUnit){
   const rows=perUnit.get(k)||[], ex=rows.filter(r=>commonKind(r)==="exclusive");
   const sum=ex.reduce((a,r)=>a+(positiveNumber(r.area)||0),0);
   if(equal(sum,exact))candidates.push({u,rows,ex});
  }
  model.unitCount=candidates.length;
  if(!candidates.length&&Object.keys(output.exclusiveAreaFrequency).length){
   const nearest=Object.keys(output.exclusiveAreaFrequency).map(Number).sort((a,b)=>Math.abs(a-exact)-Math.abs(b-exact))[0];
   model.nearestRegisteredArea=nearest;model.exclusiveDifference=round(nearest-exact);
  }
  if(candidates.length){
   const commonValues=[];
   for(const {u,rows,ex} of candidates){
    // Exposed unit header and explicit residential exclusive record must agree in identity/area.
    // Some header endpoints omit area; the joined exclusive row is authoritative then.
    if(!isResidential(u)&&!ex.every(isResidential)||ex.some(r=>!isResidential(r)||!positiveNumber(r.area))){model.status="non-residential-or-invalid-exclusive";break;}
    if(positiveNumber(u.area)&&!equal(positiveNumber(u.area),exact)){model.status="header-exclusive-mismatch";break;}
    if(rows.some(r=>commonKind(r)==="unknown"||!positiveNumber(r.area))){model.status="ambiguous-unit-or-common-class";break;}
    const common=round(rows.filter(r=>commonKind(r)==="residential").reduce((a,r)=>a+Number(r.area),0));
    if(!(common>0)){model.status="no-explicit-residential-common";break;}
    commonValues.push(common);
   }
   if(commonValues.length===candidates.length){
    if(new Set(commonValues).size!==1)model.status="conflicting-same-exclusive-common";
    else if(notice.models.filter(x=>equal(positiveNumber(x.exclusiveArea),exact)).length!==1)model.status="ambiguous-same-exclusive-housing-types";
    else Object.assign(model,{status:"matched",commonArea:commonValues[0],supplyArea:round(exact+commonValues[0])});
   }
  }
  output.models.push(model);
 }
 output.status=output.models.length&&output.models.every(m=>m.status==="matched")?"matched":"unverified-models";
 return output;
}
export function validRegisterEvidence(n,m){
 const e=m.registerAreaEvidence;
 return e&&projects.some(p=>p.ids.includes(n.id.split(":")[2])&&p.address===n.address&&p.name===e.project)&&n.source==="applyhome"&&e.method==="register-model-exact"&&e.noticeId===n.id&&e.housingType===m.housingType&&e.sourceUrl===REGISTER_SOURCE&&/^[a-f0-9]{64}$/.test(e.responseSha256)&&Array.isArray(e.approvalDates)&&e.approvalDates.length>0&&e.approvalDates.every(d=>date(d)&&d<=String(n.publishedAt).replaceAll("-",""))&&Number.isInteger(e.unitCount)&&e.unitCount>0&&equal(e.exclusiveArea,m.exclusiveArea)&&e.commonArea===m.commonArea&&e.supplyArea===m.supplyArea&&m.commonArea>0&&equal(m.exclusiveArea+m.commonArea,m.supplyArea);
}
export async function enrichRegisterSnapshot(data,key,fetcher=fetch,asOf=new Date().toISOString().slice(0,10).replaceAll("-","")){
 const evidence=[];let blocked=null;
 if(!key)return {status:"no-key",evidence};
 for(const p of projects){
  const notices=data.notices.filter(n=>n.source==="applyhome"&&!n.stale&&!n.supersededBy&&!n.minSupplyAreaSquareMeter&&n.address===p.address&&p.ids.includes(n.id.split(":")[2]));
  if(!notices.length)continue;
  if(blocked){for(const n of notices)evidence.push({id:n.id,status:"api-blocked",diagnostic:blocked});continue;}
  try{
   const title=await fetchRegisterRows(p,"getBrTitleInfo",key,fetcher);
   const units=await fetchRegisterRows(p,"getBrExposInfo",key,fetcher);
   const areas=await fetchRegisterRows(p,"getBrExposPubuseAreaInfo",key,fetcher);
   const digest=createHash("sha256").update(JSON.stringify([title,units,areas])).digest("hex");
   for(const n of notices){
    const r=matchRegisterModels(p,n,title,units,areas,asOf);evidence.push(r);
    if(r.status!=="matched")continue;
    for(const m of n.models){const x=r.models.find(x=>x.housingType===m.housingType);m.commonArea=x.commonArea;m.supplyArea=x.supplyArea;m.registerAreaEvidence={method:"register-model-exact",noticeId:n.id,project:p.name,sourceUrl:REGISTER_SOURCE,responseSha256:digest,classificationRule:"housing-supply-rules-art21-5",approvalDates:r.approvalDates,unitCount:x.unitCount,housingType:m.housingType,exclusiveArea:m.exclusiveArea,commonArea:x.commonArea,supplyArea:x.supplyArea};}
    n.minSupplyAreaSquareMeter=Math.min(...n.models.map(m=>m.supplyArea));n.maxSupplyAreaSquareMeter=Math.max(...n.models.map(m=>m.supplyArea));n.areaVerification={status:"register-model-verified"};
   }
  }catch(e){const diagnostic=e.diagnostic||{reason:"internal-error"};for(const n of notices)evidence.push({id:n.id,status:"api-or-pagination-unavailable",diagnostic});if([401,403,429].includes(diagnostic.http)||["20","21","22","30","31","32"].includes(diagnostic.resultCode))blocked=diagnostic;}
 }
 return {status:"reviewed",evidence};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,output]=process.argv.slice(2);if(!input||!output)throw Error("input and evidence paths required");
 const data=JSON.parse(await readFile(input,"utf8"));const result=await enrichRegisterSnapshot(data,process.env.DATA_GO_KR_SERVICE_KEY);
 await writeFile(output,JSON.stringify(result,null,2)+"\n");
 if(result.status==="no-key")throw Error("Official key unavailable");
 await writeFile(input,JSON.stringify(data,null,2)+"\n");
 console.log("REGISTER_MODEL_REVIEW",JSON.stringify(result));
}
