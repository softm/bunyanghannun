import test from "node:test";
import assert from "node:assert/strict";
import { normaliseLhRow, normaliseApplyhomeRow, isBunyangNotice, summariseModels, enrichApplyhomeNotice } from "../scripts/sources.mjs";
import { sanitiseNotice, normaliseMoveIn, officialSite } from "../public/js/quality.js";
import { filterNotices, sortNotices } from "../public/js/domain.js";
import { matchesSite, markerLabel } from "../public/js/atlas.js";

const now = new Date("2026-12-23T12:00:00+09:00");
test("LH 신혼희망타운 행복주택 및 청약홈 임대 혼입 차단", () => {
  for (const name of ["신혼희망타운 행복주택 예비입주자 모집", "신혼희망타운 국민임대주택 모집"]) {
    const row = normaliseLhRow({PAN_NM:name, UPP_AIS_TP_NM:"공공분양(신혼희망)", AIS_TP_CD_NM:"행복주택(신혼희망)"});
    assert.equal(isBunyangNotice(row),false);
  }
  assert.equal(isBunyangNotice(normaliseLhRow({PAN_NM:"신혼희망타운(공공분양) 입주자 모집",UPP_AIS_TP_NM:"공공분양"})),true);
  assert.equal(isBunyangNotice({type:"오피스텔",subtype:"오피스텔",tags:["도시형/오피스텔/생활숙박시설/민간임대","오피스텔"]}),true);
  assert.equal(isBunyangNotice(normaliseApplyhomeRow({HOUSE_NM:"민간임대",RENT_SECD_NM:"임대주택"},"오피스텔")),false);
  assert.equal(normaliseApplyhomeRow({CNSTRCT_ENTRPS_ADRES:"시행사 주소", HSSPLY_ZIP:"12345"},"민간분양").address,"");
});
test("입주월 표준화와 이전 수집본 면적 정정", () => {
  for (const v of ["203003","2030-03","2030년 3월"]) assert.equal(normaliseMoveIn(v),"2030-03");
  for (const v of ["203013","203000","2030","미정"]) assert.equal(normaliseMoveIn(v),"");
  const result=sanitiseNotice({source:"applyhome",minAreaSquareMeter:112,maxAreaSquareMeter:115,moveIn:"203003"});
  assert.equal(result.minAreaSquareMeter,null);
  assert.equal(result.minSupplyAreaSquareMeter,112);
  assert.equal(result.moveIn,"2030-03");
  assert.deepEqual(sanitiseNotice(result),result);
  assert.equal(sanitiseNotice({source:"applyhome",type:"민간분양",housingTypes:["084.1234A"],minAreaSquareMeter:112}).minAreaSquareMeter,84.1234);
});
test("공식 API별 면적과 가격만 사용", () => {
  const apt=summariseModels([{HOUSE_TY:"059.9324A",SUPLY_AR:"84.12",LTTOT_TOP_AMOUNT:"45,000"}]);
  assert.equal(apt.minAreaSquareMeter,59.9324);
  assert.equal(apt.minPriceTenThousand,45000);
  assert.equal(summariseModels([{HOUSE_TY:"84A",SUPLY_AR:"112"}]).minAreaSquareMeter,null);
  const office=summariseModels([{TP:"84A",EXCLUSE_AR:"29.12",SUPLY_AMOUNT:"25000"}],"getUrbtyOfctlLttotPblancMdl");
  assert.equal(office.minAreaSquareMeter,29.12);
  assert.equal(office.minSupplyAreaSquareMeter,null);
  assert.equal(summariseModels([{HOUSE_TY:"084.9",SUPLY_AR:"111",LTTOT_TOP_AMOUNT:"50000"}],"getOPTLttotPblancMdl").minSupplyAreaSquareMeter,null);
});
test("무순위·임의공급은 공식 전용 모델 API를 조회하고 공고 번호 검증", async t => {
  const calls=[];
  t.mock.method(globalThis,"fetch",async url => {
    calls.push(url);
    return {ok:true,json:async()=>({data:[
      {HOUSE_MANAGE_NO:"A",PBLANC_NO:"B",HOUSE_TY:"084.99A",LTTOT_TOP_AMOUNT:"50000"},
      {HOUSE_MANAGE_NO:"A",PBLANC_NO:"other",HOUSE_TY:"059.99",LTTOT_TOP_AMOUNT:"1"}
    ]})};
  });
  for (const endpoint of ["getRemndrLttotPblancDetail","getOPTLttotPblancDetail"]) {
    const n=await enrichApplyhomeNotice({__endpoint:endpoint,__houseManageNo:"A",__pblancNo:"B",tags:[]},"test");
    assert.equal(n.minPriceTenThousand,50000);
    assert.equal(n.minAreaSquareMeter,84.99);
    assert.equal(n.models.length,1);
  }
  assert.match(calls[0].pathname,/getRemndrLttotPblancMdl$/);
  assert.match(calls[1].pathname,/getOPTLttotPblancMdl$/);
  assert.equal(calls[0].searchParams.get("cond[PBLANC_NO::EQ]"),"B");
});
test("가격·면적 조건은 같은 주택형에 적용하며 미확인값은 제외", () => {
  const a={id:"a",provider:"테스트 시행사",moveIn:"2030-03",models:[{exclusiveArea:59.9,priceTenThousand:30000},{exclusiveArea:84.9,priceTenThousand:60000}]};
  const b={id:"b",moveIn:"2028-01",models:[{exclusiveArea:84.9,priceTenThousand:40000}]};
  assert.deepEqual(filterNotices([a,b,{}],{maxPrice:50000,minArea:84,maxArea:85,moveInBy:"2029-01"},now),[b]);
  assert.deepEqual(filterNotices([a,b],{maxPrice:50000,minArea:84},now),[b]);
  assert.deepEqual(filterNotices([a,b],{query:"시행사"},now),[a]);
});
test("가격·면적·입주월 정렬은 오름/내림 모두 미확인값 마지막", () => {
  const a={id:"a",minPriceTenThousand:20000,minAreaSquareMeter:59,moveIn:"2028-03"};
  const b={id:"b",minPriceTenThousand:50000,minAreaSquareMeter:84,moveIn:"2029-01"};
  const c={id:"c"};
  for (const key of ["price","area","moveIn"]) {
    assert.deepEqual(sortNotices([c,b,a],key+"Asc",now),[a,b,c]);
    assert.deepEqual(sortNotices([c,a,b],key+"Desc",now),[b,a,c]);
  }
  assert.deepEqual(sortNotices([{id:"old",applyEnd:"2026-01-01"},{id:"soon",applyStart:"2026-12-24"},{id:"open",applyStart:"2026-12-23",applyEnd:"2026-12-30"}],"deadline",now).map(n=>n.id),["open","soon","old"]);
});
test("공급 위치 시군구 확인 및 권역 마커와 실제 가격 마커 분리", () => {
  assert.equal(matchesSite("인천광역시 서구 청라동 10","인천광역시 서구 청라동 10"),true);
  assert.equal(matchesSite("인천광역시 서구 청라동 10","부산광역시 서구 청라동 10"),false);
  assert.equal(matchesSite("경기도 김포시 고촌읍 수기로 137","경기 김포시 고촌읍 수기로 137"),true);
  assert.equal(markerLabel([{minPriceTenThousand:50000}],false,13),"5억");
  assert.equal(markerLabel([{minPriceTenThousand:50000}],true,13),"권역");
  assert.equal(markerLabel([{}],false,13),"가격 미확인");
  assert.equal(markerLabel([{},{}],false,13),"2");
  assert.equal(officialSite({lat:37,lng:127,address:"주소",sourceUrl:"https://example.com"},{}),false);
  assert.equal(officialSite({lat:37,lng:127,address:"주소",sourceUrl:"https://apply.lh.or.kr/a"},{source:"lh"}),true);
});

test("시군구 통합 필터는 동일 이름의 타 지역 구를 배제",()=>{
 const a={id:"a",region:"인천",district:"서구"},b={id:"b",region:"부산",district:"서구"},c={id:"c",region:"인천",district:"연수구"};
 assert.deepEqual(filterNotices([a,b,c],{region:"인천",district:"서구"},now),[a]);
 assert.deepEqual(filterNotices([a,b,c],{region:"인천",district:"전체"},now),[a,c]);
});
test("가격 차이율 마커는 미확인 거래와 권역의 가격을 추정하지 않는다",()=>{
 assert.equal(markerLabel([{minPriceTenThousand:50000}],false,13,"difference","84"),"차이율 미확인");
 assert.equal(markerLabel([{minPriceTenThousand:50000}],true,13,"difference","84"),"권역");
});
