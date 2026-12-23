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
