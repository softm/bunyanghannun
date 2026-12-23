import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normaliseApplyhomeRow, normaliseLhRow, parseShBoard, SH_BOARDS, dedupeNotices, isBunyangNotice, summariseModels, fetchJson } from "../scripts/sources.mjs";

const applyhomeRow = JSON.parse(await readFile(new URL("./fixtures/applyhome-row.json", import.meta.url), "utf8"));
const shHtml = await readFile(new URL("./fixtures/sh-board.html", import.meta.url), "utf8");

test("청약홈 분양 공고의 일정과 지역을 공통 계약으로 정규화한다", () => {
  const notice = normaliseApplyhomeRow(applyhomeRow, "민간분양");
  assert.equal(notice.id, "applyhome:민간분양:2026000123:2026000123:테스트 로즈 아파트");
  assert.equal(notice.region, "서울");
  assert.equal(notice.district, "서초구");
  assert.equal(notice.applyStart, "2026-11-25");
  assert.equal(notice.applyEnd, "2026-11-27");
  assert.equal(notice.totalUnits, 120);
  assert.ok(notice.tags.includes("분양가상한제"));
});

test("LH 공고의 기관·유형·마감일을 정규화한다", () => {
  const notice = normaliseLhRow({
    PAN_ID: "LH-1", PAN_NM: "고양 행복주택", UPP_AIS_TP_NM: "임대주택", AIS_TP_CD_NM: "행복주택",
    CNP_CD_NM: "경기도", PAN_NT_ST_DT: "2026.11.20", CLSG_DT: "2026.12.01", PAN_SS: "접수중", DTL_URL: "https://apply.lh.or.kr/detail"
  });
  assert.equal(notice.source, "lh");
  assert.equal(notice.region, "경기");
  assert.equal(notice.type, "공공임대");
  assert.equal(notice.applyEnd, "2026-12-01");
});

test("통합 행정구역은 법정 약칭 광주특별시로 정규화한다", () => {
  const applyhome = normaliseApplyhomeRow({
    HOUSE_MANAGE_NO: "GJ-1", PBLANC_NO: "GJ-1", HOUSE_NM: "광주 테스트 단지",
    HSSPLY_ADRES: "전남광주통합특별시 광산구 하산동", SUBSCRPT_AREA_CODE_NM: "전남광주통합특별시"
  }, "민간분양");
  const lh = normaliseLhRow({ PAN_ID: "GJ-2", PAN_NM: "광주 공공분양", CNP_CD_NM: "전남광주통합" });
  assert.equal(applyhome.region, "광주특별시");
  assert.equal(lh.region, "광주특별시");
});

test("SH 분양 게시판에서 모집공고만 추출하고 결과 공지는 제외한다", () => {
  const notices = parseShBoard(shHtml, SH_BOARDS[0]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].id, "sh:9001");
  assert.equal(notices[0].region, "서울");
  assert.match(notices[0].officialUrl, /seq=9001/);
});

test("분양한눈은 임대 공고를 제외하고 신규 분양 유형만 허용한다", () => {
  assert.equal(isBunyangNotice({ type: "공공분양" }), true);
  assert.equal(isBunyangNotice({ type: "무순위" }), true);
  assert.equal(isBunyangNotice({ type: "공공임대" }), false);
  assert.equal(isBunyangNotice({ type: "민간임대" }), false);
});

test("주택형 응답에서 전용면적과 공급면적을 분리한다", () => {
  const result = summariseModels([
    { SUPLY_AR: "84.12", LTTOT_TOP_AMOUNT: "48000", HOUSE_TY: "059.9200A" },
    { SUPLY_AR: "113.18", LTTOT_TOP_AMOUNT: "62000", HOUSE_TY: "084.9700B" }
  ]);
  assert.equal(result.minAreaSquareMeter,59.92);
  assert.equal(result.maxAreaSquareMeter,84.97);
  assert.equal(result.minSupplyAreaSquareMeter,84.12);
  assert.equal(result.maxSupplyAreaSquareMeter,113.18);
  assert.equal(result.minPriceTenThousand,48000);
  assert.equal(result.models[1].priceTenThousand,62000);
});

test("동일한 공고 ID는 마지막 값 하나만 유지한다", () => {
  const notices = dedupeNotices([{ id: "x", title: "이전", tags: [] }, { id: "x", title: "최신", tags: ["청년", "청년"] }]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, "최신");
  assert.deepEqual(notices[0].tags, ["청년"]);
});



test("transient official API failures retry without exposing the key; 401 does not retry", async () => {
 const original=globalThis.fetch; let calls=0;
 try {
   globalThis.fetch=async()=>{calls++; if(calls===1)throw new TypeError("network"); if(calls===2)return new Response("busy",{status:503}); return Response.json({data:[]});};
   assert.deepEqual(await fetchJson(new URL("https://example.test/api?serviceKey=private"),{retryDelayMs:0}),{data:[]});
   assert.equal(calls,3);
   calls=0; globalThis.fetch=async()=>{calls++;return new Response("auth",{status:401});};
   await assert.rejects(fetchJson(new URL("https://example.test/api?serviceKey=private"),{retryDelayMs:0}),err=>err.message.includes("HTTP 401")&&!err.message.includes("private"));
   assert.equal(calls,1);
 } finally {globalThis.fetch=original;}
});
