// Shared by collection and web consumption, including old cached snapshots.
export const RENTAL_PATTERN = /행복\s*주택|국민\s*임대|영구\s*임대|공공\s*임대|민간\s*임대|매입\s*임대|전세\s*임대|장기\s*전세|통합공공임대|임대\s*주택|분양전환\s*가능\s*임대/;
export function isRentalNotice(notice) {
  return [notice.title, notice.subtype, ...(notice.tags || [])].some(value => {
    const text = String(value || "");
    // ApplyHome's broad endpoint category includes rental and non-rental subtypes.
    if (/오피스텔/.test(text) && /민간임대/.test(text) && text.includes("/")) return false;
    return RENTAL_PATTERN.test(text);
  });
}
export function normaliseMoveIn(value) {
  const match = String(value || "").trim().match(/^(\d{4})(?:[-./]|년\s*)?(\d{1,2})월?$/);
  if (!match || +match[1] < 1900 || +match[2] < 1 || +match[2] > 12) return "";
  return match[1] + "-" + match[2].padStart(2, "0");
}
export function exclusiveAreaFromHouseType(value) {
  return positiveNumber(String(value || "").trim().match(/^(\d{1,3}\.\d+)(?:[A-Z][0-9]*)?$/i)?.[1]);
}
export function positiveNumber(value) {
  const number = Number(String(value ?? "").replaceAll(",", "").trim());
  return Number.isFinite(number) && number > 0 ? number : null;
}
export function validSite(site) {
  return Number.isFinite(site?.lat) && Number.isFinite(site?.lng) &&
    site.lat >= 33 && site.lat < 39 && site.lng > 124 && site.lng < 132 &&
    typeof site.address === "string" && site.address.trim().length > 0 && !/address_\d+/.test(site.address);
}
export function officialSite(site, notice) {
  if (!validSite(site)) return false;
  // Existing LH coordinates from the official detail page/seed can be retained.
  // Unverified third-party representative pins must never become exact pins.
  try {
    const url = new URL(site.sourceUrl || "");
    return url.protocol === "https:" && ["apply.lh.or.kr", "www.i-sh.co.kr", "www.applyhome.co.kr", "applyhome.co.kr"].includes(url.hostname);
  } catch {
    return notice.source === "lh" && !site.representative && !site.sourceUrl &&
      /^https:\/\/apply\.lh\.or\.kr\//.test(notice.officialUrl || "");
  }
}
export function sanitiseNotice(notice) {
  const result = {...notice, moveIn: normaliseMoveIn(notice.moveIn)};
  // The old collector used SUPLY_AR as minAreaSquareMeter. Never use that value as exclusive area.
  if (notice.source === "applyhome" && !notice.areaBasis && !notice.demo) {
    result.minSupplyAreaSquareMeter = notice.minAreaSquareMeter ?? null;
    result.maxSupplyAreaSquareMeter = notice.maxAreaSquareMeter ?? null;
    const areas = notice.type !== "오피스텔" ? (notice.housingTypes || []).map(exclusiveAreaFromHouseType).filter(Boolean) : [];
    result.exclusiveAreas = areas;
    result.minAreaSquareMeter = areas.length ? Math.min(...areas) : null;
    result.maxAreaSquareMeter = areas.length ? Math.max(...areas) : null;
    result.areaBasis = "exclusive-v2";
  }
  result.sites = (notice.sites || []).filter(site => officialSite(site, notice));
  delete result.siteQuery;
  delete result.siteSource;
  return result;
}

// A structured API area is not the same as a table checked against a PDF.
export function areaVerification(notice) {
  const office=notice.subtype==="오피스텔"||notice.source==="lh"&&/오피스텔/.test(notice.title||"");
  const models=notice.models||[];
  const complete=office?models.length>0&&models.every(m=>positiveNumber(m.buildingSubtotalArea)):positiveNumber(notice.minSupplyAreaSquareMeter)&&positiveNumber(notice.maxSupplyAreaSquareMeter)&&(!models.length||models.every(m=>positiveNumber(m.supplyArea)||m.areaVariants?.length>1&&m.areaVariants.every(v=>positiveNumber(v.supplyArea)))||Boolean(notice.documentSupplyEvidence));
  if(notice.supersededBy)return {label:"후속 정정공고 확인",tone:"unknown"};
  if(!complete)return {label:office?"오피스텔 면적 미확인":"공급면적 미확인",tone:"unknown"};
  if(models.length&&models.every(m=>m.registerAreaEvidence?.method==="register-model-exact"))return {label:"건축물대장 주택형 검증",tone:"verified"};
  if(models.some(m=>m.areaVariants?.length>1))return {label:"세부 타입 면적 원문 검증",tone:"verified"};
  if(models.some(m=>m.areaEvidence?.planChange))return {label:"사업계획 변경 확인",tone:"verified"};
  if(notice.documentSupplyEvidence||models.length&&models.every(m=>m.areaEvidence&&m.areaEvidence.method!=="original-api"))return {label:office?"오피스텔 원문 검증":"면적 원문 검증",tone:"verified"};
  return {label:office?"오피스텔 공식 면적":"공식 데이터 면적",tone:"official"};
}
export const areaReasonLabels={
  "original-model-mismatch":"과거 공고와 현재 주택형 또는 면적 불일치",
  "original-document-unavailable":"과거 공고 원문 확보 불가",
  "original-table-unavailable":"과거 공고에 검증 가능한 면적표 없음",
  "no-original-reference-or-table":"원문에서 공급면적표 또는 최초 공고 번호 미확인",
  "ambiguous-original-reference":"최초 공고 번호가 복수로 확인됨",
  "document-identity-unverified":"원문 주택관리번호 불일치 또는 미확인",
  "office-table-model-mismatch":"오피스텔 면적표와 주택형 불일치",
  "no-official-attachment":"공식 첨부파일 미확인",
  "fetch-or-extract-error":"공식 원문 수집 또는 분석 실패",
  "budget-or-outage":"수집 한도 또는 기관 연결 장애",
  "invalid-identity":"공식 공고 식별자 검증 실패"
};
