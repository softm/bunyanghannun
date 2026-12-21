import test from "node:test";
import assert from "node:assert/strict";
import { areaOf } from "../public/js/atlas.js";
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
