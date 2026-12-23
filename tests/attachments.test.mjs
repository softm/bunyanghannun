import test from "node:test";
import assert from "node:assert/strict";
import {selectAttachments,applyAttachment,markEarlierRevisions,enrichAttachments} from "../scripts/attachments.mjs";
import {parseAttachment} from "../scripts/attachment-parse.mjs";
import {audit} from "../scripts/audit-notices.mjs";
import {filterNotices} from "../public/js/domain.js";
import {markerLabel} from "../public/js/atlas.js";
const n={id:"lh:123:notice",source:"lh",title:"[정정공고]테스트 공공분양",region:"경기",publishedAt:"2026-12-23",officialUrl:"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=123"};
const html='<a href="javascript:fileDownLoad(\'42\');">모집공고문.pdf</a><a href="javascript:fileDownLoad(\'43\');">(정정)모집공고문.pdf</a><a href="javascript:fileDownLoad(\'44\');">(정정)모집공고문.hwpx</a><a href="javascript:fileDownLoad(\'45\');">위임장.pdf</a>';
const floor={format:"pdf",pages:[{page:2,text:"※ 입주예정 시기는 ‘29년 02월입니다.\n공급금액 [단위 : 천원]\n형별 타입별 층별 주택가격 계약금 잔금 할부금\n84.9900A 84A 1층 286,380 5,000 143,918 137,462 103,097.00\n2층 289,430 5,000 145,504 138,926 104,194.50\n※ 끝\n4층 999,999 1,000 1,000 997,999"}]};
test("corrected official PDF preferred; reject cross-notice and ambiguous documents",()=>{
 assert.deepEqual(selectAttachments(n,html).map(f=>f.url),["https://apply.lh.or.kr/lhapply/lhFile.do?fileid=43","https://apply.lh.or.kr/lhapply/lhFile.do?fileid=44"]);
 assert.deepEqual(selectAttachments({...n,id:"lh:124"},html),[]);
 assert.deepEqual(selectAttachments(n,html+'<a href="javascript:fileDownLoad(\'99\');">(정정)다른공고.pdf</a>'),[]);
});
test("floor prices: thousands of won conversion, contract arithmetic, physical page, no averages",()=>{
 const a=parseAttachment(floor,n);assert.equal(a.price.min.won,286380000);assert.equal(a.price.max.won,289430000);assert.equal(a.price.count,2);assert.equal(a.price.min.page,2);assert.equal(a.moveIn.value,"2029-02");assert.deepEqual(a.areas,[84.99]);
 const v={...n};applyAttachment(v,a,{noticeId:n.id,noticeUrl:n.officialUrl,attachmentUrl:selectAttachments(n,html)[0].url,sha256:"a".repeat(64),format:"pdf"});
 assert.equal(v.minDocumentPriceTenThousand,28638);assert.equal(v.minAveragePriceTenThousand,undefined);assert.equal(v.minPriceTenThousand,undefined);
 assert.equal(v.documentPriceBasis,"lh-listed-floor");assert.equal(markerLabel([v],false,13),"공고 2.8638억");
 assert.deepEqual(filterNotices([v],{maxPrice:30000}),[]);assert.deepEqual(filterNotices([v],{maxAveragePrice:30000}),[]);
 assert.deepEqual(audit({notices:[]},{notices:[v],sources:[]}).issues,[]);
 assert.ok(audit({notices:[]},{notices:[{...v,documentPriceEvidence:{...v.documentPriceEvidence,sha256:"bad"}}],sources:[]}).issues.length);
});
test("resale payment total, area arithmetic, no first occupancy substituted",()=>{
 const p=parseAttachment({format:"pdf",pages:[{page:3,text:"세대당 계약면적(㎡)\n분양가격(원)\n주거전용 주거공용 소계 총계 계 계약금 잔금\n4016 502 84.8100 28.2031 113.0131 48.0520 161.0651 916,000,000 91,600,000 824,400,000\n4016 503 84.8100 28.2031 113.0131 48.0520 161.0651 999,000,000 91,600,000 824,400,000\n최초 입주 2013년 5월"}]}, {...n,title:"일반매각"});
 assert.equal(p.price.count,1);assert.deepEqual(p.areas,[84.81]);assert.deepEqual(p.supplyAreas,[113.0131]);assert.equal(p.moveIn,null);
});
test("SH building and monthly rent separated and true section locator",()=>{
 const sh={id:"sh:312005",source:"sh",title:"토지임대부 분양주택",officialUrl:"https://www.i-sh.co.kr/app/lay2/program/S1T294C296/www/brd/m_244/view.do?seq=312005",publishedAt:"2026-10-16"};
 const h='initParam.downList = [{"brdId":"GS0401","seq":"312005","fileSeq":"1","oriFileNm":"입주자모집공고문.pdf","fileTp":"A"}];';
 const f=selectAttachments(sh,h)[0];assert.equal(f.url,"https://www.i-sh.co.kr/app/com/file/innoFD.do?brdId=GS0401&seq=312005&fileTp=A&fileSeq=1");assert.match(f.viewerUrl,/htmlConverter\.do/);
 const a=parseAttachment({format:"hwpx",pages:[{section:0,text:"건물분양가격: 350,000,000원\n월 토지임대료: 620,000원\n토지임대료 보증금 전환: 90,000,000원"}]},sh);
 applyAttachment(sh,a,{noticeId:sh.id,noticeUrl:sh.officialUrl,attachmentUrl:f.url,sha256:"b".repeat(64),format:"hwpx"});
 assert.equal(sh.minDocumentPriceTenThousand,35000);assert.equal(sh.minMonthlyLandRentWon,620000);assert.equal(sh.landRentEvidence.min.section,0);assert.equal(sh.landRentEvidence.min.page,undefined);
 assert.equal(markerLabel([sh],false,13),"건물 3.5억");assert.deepEqual(audit({notices:[]},{notices:[sh],sources:[]}).issues,[]);
});
test("extractor injection verifies exact URL and preserves authoritative data",async()=>{
 const v={...n};const data=await enrichAttachments([v],{htmlByUrl:new Map([[v.officialUrl,html]]),fetcher:async url=>{assert.match(url,/fileid=43$/);return new Response("%PDF-test")},extractor:async()=>floor,delay:0});
 assert.equal(data[0].status,"verified");assert.equal(v.documentPriceEvidence.sha256.length,64);
});
test("earlier revisions only exact same title, source, region and strictly older date",()=>{
 const old={...n,id:"lh:1",title:"테스트 공공분양",publishedAt:"2026-11-01"};
 const different={...old,id:"lh:2",region:"서울"};markEarlierRevisions([old,different,n]);
 assert.equal(old.supersededBy,n.id);assert.equal(different.supersededBy,undefined);
 assert.equal(filterNotices([old],{phase:"active"}).length,0);
});
test("SH table only accepts labelled and aligned building / monthly ground rent columns",()=>{
 const v=parseAttachment({format:"pdf",pages:[{page:4,text:"주택형  건물분양가격(만원)  월토지임대료(원)\n59A  35,000  620,000\n59B  39,000  680,000\n※ 보증금 전환\n59A  1,000  900,000"}]},{source:"sh",title:"토지임대부 분양주택"});
 assert.equal(v.price.min.won,350000000);assert.equal(v.price.max.won,390000000);assert.equal(v.landRent.min.won,620000);assert.equal(v.landRent.max.won,680000);
});
