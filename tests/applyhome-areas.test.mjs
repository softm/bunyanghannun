import test from "node:test";
import assert from "node:assert/strict";
import { attachmentUrl,parseAreaDocument,applyAreas,enrichApplyhomeAreas } from "../scripts/applyhome-areas.mjs";
import {parseLhBoard,isBunyangNotice} from "../scripts/sources.mjs";
const id="2026910325",originalId="2026000563",base="https://www.applyhome.co.kr/ai/aia/";
const n=()=>({id:"applyhome:무순위:"+id+":"+id+":단지",source:"applyhome",type:"무순위",officialUrl:base+"selectAPTRemndrLttotPblancDetailView.do?houseManageNo="+id+"&pblancNo="+id,address:"부산광역시 남구 문현동 334번지 일원",models:[{housingType:"084.4817",exclusiveArea:84.4817,supplyArea:null,priceTenThousand:82300}]});
const original={id:"applyhome:민간분양:"+originalId+":"+originalId+":단지",source:"applyhome",type:"민간분양",officialUrl:base+"selectAPTLttotPblancDetail.do?houseManageNo="+originalId+"&pblancNo="+originalId,address:n().address,models:[{housingType:"084.4817",exclusiveArea:84.4817,supplyArea:114.2913,priceTenThousand:84900}]};
const url="https://static.applyhome.co.kr/ai/aia/getAtchmnfl.do?houseManageNo="+id+"&pblancNo="+id+"&atchmnflSeqNo=2068993&atchmnflSn=3";
const doc={format:"pdf",pages:[{page:2,text:"주택관리번호는 "+id+"입니다.\n최초 주택관리번호는 "+originalId+"이므로, 최초 공고문을 확인"}]};
const source={attachmentUrl:url,sha256:"a".repeat(64),format:"pdf"};
test("official attachment is exact notice and official path, no ambiguous links",()=>{
 const html='<a href="'+url.replaceAll("&","&amp;")+'">모집공고문 보기</a>';
 assert.equal(attachmentUrl(n(),html),url);
 assert.equal(attachmentUrl(n(),html.replace(id,"2026910326")),null);
 assert.equal(attachmentUrl(n(),html+html.replace("Sn=3","Sn=4")),null);
});
test("explicit original PDF reference and API original exact housing type; keep current price",()=>{
 const notice=n(),parsed=parseAreaDocument(doc,notice);
 assert.equal(parsed.original.number,originalId);assert.equal(parsed.original.page,2);
 assert.equal(applyAreas(notice,parsed,source,original),true);
 assert.equal(notice.models[0].supplyArea,114.2913);assert.equal(notice.models[0].commonArea,29.8096);assert.equal(notice.models[0].priceTenThousand,82300);
 assert.equal(notice.models[0].areaEvidence.method,"original-api");
 assert.equal(applyAreas(n(),parsed,source,{...original,address:"다른 주소"}),false);
 assert.equal(applyAreas(n(),parsed,source,{...original,models:[{...original.models[0],housingType:"084.4817A"}]}),false);
});
test("explicit table, no incomplete or inconsistent range",()=>{
 const notice=n(),p=parseAreaDocument({pages:[{page:3,text:"주택관리번호는 "+id+"입니다.\n주택형 주거전용 주거공용 소계 기타공용\n084.4817 84 84.4817 29.8096 114.2913 55.3211"}]},notice);
 assert.equal(applyAreas(notice,p,source,null),true);
 assert.equal(notice.models[0].areaEvidence.method,"official-table");
 const partial=n();partial.models.push({housingType:"059.1111",exclusiveArea:59.1111});
 assert.equal(applyAreas(partial,p,source,null),false);assert.equal(partial.models[0].supplyArea,null);
 const bad=parseAreaDocument({pages:[{page:3,text:"주택관리번호는 "+id+"입니다.\n주택형 주거전용 주거공용 소계\n084.4817 84 84.4817 29.8096 154.2913"}]},n());
 assert.equal(bad.rows.length,0);
});
test("LH board authoritative count, exact ID and rental excluded",()=>{
 const row=(category,title,num)=>'<tr><td>1</td><td>'+category+'</td><td><a data-id1="'+num+'" data-id2="02" data-id3="39" data-id4="42" class="wrtancInfoBtn">'+title+'<em>1일전</em></a></td><td>경기도</td><td>첨부</td><td>2026.12.22</td><td>2026.12.30</td><td>공고중</td><td>1</td></tr>';
 const h='<input name="srchUppAisTpCd" value="39"><input name="panSs" value=""><p class="bbs_total">전체 <strong>2 </strong>건 &nbsp;<strong>1</strong>/1페이지</p>'+row("공공분양(신혼희망)","공공분양 입주자모집","0000000001")+row("행복주택(신혼희망)","행복주택 입주자모집","0000000002");
 const parsed=parseLhBoard(h,"39");assert.equal(parsed.total,2);assert.equal(parsed.rows.filter(isBunyangNotice).length,1);assert.match(parsed.rows[0].officialUrl,/panId=0000000001/);assert.throws(()=>parseLhBoard(h,"05"));
});
test("isolated collection records failed and successful candidates",async()=>{
 const notice=n(),bad={...n(),id:"bad"};
 const result=await enrichApplyhomeAreas([notice,bad,original],{delay:0,attachmentLookup:()=>url,fetcher:async()=>new Response("pdf"),extractor:async()=>doc});
 assert.equal(result.length,2);assert.equal(result.find(x=>x.id===notice.id).status,"verified");assert.equal(result.find(x=>x.id==="bad").status,"invalid-identity");
});

test("official plan change table preserves application code and uses exact actual area",()=>{
 const notice=n();notice.models=[{housingType:"084.9200A",exclusiveArea:84.92,priceTenThousand:82300}];
 const parsed=parseAreaDocument({pages:[{page:2,text:"주택관리번호는 "+id+"입니다.\n최초 주택관리번호는 "+originalId+"입니다."},{page:3,text:"주택형(인터넷 청약신청 기준) 084.9200A\n주택형(실제 전용면적 기준) 084.7762A\n사업계획변경승인에 의해 실제 면적 변경"}]},notice);
 const pdf={original,rows:[{housingType:"084.7762A",exclusiveArea:84.7762,commonArea:24.9677,supplyArea:109.7439,page:7,line:"공급표"}],attachmentUrl:"test",sha256:"b".repeat(64),format:"pdf"};
 assert.equal(applyAreas(notice,parsed,source,null,pdf),true);
 assert.equal(notice.models[0].applicationHousingType,"084.9200A");
 assert.equal(notice.models[0].exclusiveArea,84.7762);
 assert.equal(notice.models[0].priceTenThousand,82300);
 assert.deepEqual(notice.exclusiveAreas,[84.7762]);
 assert.equal(notice.models[0].areaEvidence.planChange.page,3);
 const wrong=n();wrong.models=[{housingType:"084.9200A",exclusiveArea:84.92}];
 assert.equal(applyAreas(wrong,parsed,source,null,{...pdf,rows:[{...pdf.rows[0],exclusiveArea:84.7772}]}),false);
});

test("current official merged subtypes preserve all areas and never fabricate a scalar",()=>{
 const notice=n();notice.models=[{housingType:"103.0590A",exclusiveArea:103.059,priceTenThousand:82300}];
 const current={pages:[{page:3,text:"주택관리번호는 "+id+"입니다.\n주택형 주거전용 주거공용 소계 기타공용 계약면적\n103A1 103.0590 36.1646 139.2236 68.0079 207.2315\n03 103.0590A 103A2 103.4096 35.4513 138.8609 68.2393 207.1002\n103A3 103.7610 35.1443 138.9053 68.4712 207.3765"}]};
 const parsed=parseAreaDocument(current,notice);
 assert.equal(applyAreas(notice,parsed,source,null),true);
 assert.equal(notice.models[0].supplyArea,null);
 assert.equal(notice.models[0].areaVariants.length,3);
 assert.equal(notice.models[0].priceTenThousand,82300);
 assert.deepEqual([notice.minAreaSquareMeter,notice.maxAreaSquareMeter],[103.059,103.761]);
 assert.deepEqual([notice.minSupplyAreaSquareMeter,notice.maxSupplyAreaSquareMeter],[138.8609,139.2236]);
 assert.equal(notice.models[0].areaVariants[0].areaEvidence.method,"official-table-variant");
});
