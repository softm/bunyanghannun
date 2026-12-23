import test from "node:test";
import assert from "node:assert/strict";
import { areaOf, queries, matchesSite, isRepresentativeAddress } from "../public/js/atlas.js";
import { REGIONS } from "../public/js/domain.js";
import { centers } from "../public/js/centers.js";

test("지도는 시도별 동명 구를 구분하고 주소의 시군구를 보완한다", () => {
  for (const region of REGIONS) assert.ok(centers[region]);
  assert.equal(areaOf({region:"인천",district:"서구"}),"인천 서구");
  assert.equal(areaOf({region:"부산",district:"서구"}),"부산 서구");
  assert.equal(areaOf({region:"경기",address:"경기도 하남시 교산동"}),"경기 하남시");
  assert.equal(areaOf({region:"서울"}),"서울");
  assert.equal(areaOf({region:"전국"}),"");
  assert.equal(areaOf({region:"광주특별시",district:"목포시"}),"전남 목포시");
});

test("official multipart malformed parcel address preserves the hyphenated lot",()=>{
 const address="서울특별시 동대문구 장안동 330.-6,10번지";
 assert.deepEqual(queries(address),["서울특별시 동대문구 장안동 330-6"]);
 assert.equal(matchesSite(queries(address)[0],"서울특별시 동대문구 장안동 330-6"),true);
 assert.equal(matchesSite(queries(address)[0],"서울특별시 동대문구 장안동 330"),false);
 assert.equal(isRepresentativeAddress(address),true);
 assert.equal(isRepresentativeAddress("서울특별시 동대문구 장안동 330-6번지"),false);
});

test("development and multiple parcels remain representative, conflicts never geocode", async()=>{
 const {planQueries, isSingleParcel}=await import("../public/js/atlas.js");
 assert.equal(planQueries({region:"경기",address:"서울특별시 구로구 구로동 40"}).status,"region-conflict");
 assert.equal(planQueries({region:"서울",address:"서울특별시 구로구 33, 33-5번지"}).status,"unparsed");
 const multi=planQueries({region:"경기",address:"경기도 하남시 학암동 648, 648-1 일원"});
 assert.deepEqual(multi.queries,["경기도 하남시 학암동 648","경기도 하남시 학암동 648-1"]);
 assert.equal(multi.representative,true);
 assert.equal(planQueries({region:"경기",address:"경기도 수원시 권선구 당수동 수원당수지구 B-3블록"}).representative,true);
 assert.equal(isSingleParcel("경기도 수원시 권선구 당수동 64-2"),true);
});
