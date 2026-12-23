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
