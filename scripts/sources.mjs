import { isRentalNotice, normaliseMoveIn, positiveNumber, exclusiveAreaFromHouseType } from "../public/js/quality.js";
const APPLYHOME_BASE = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1";
const LH_URL = "https://apis.data.go.kr/B552555/lhLeaseNoticeInfo1/lhLeaseNoticeInfo1";
const SH_ORIGIN = "https://www.i-sh.co.kr";

export const APPLYHOME_ENDPOINTS = [
  ["getAPTLttotPblancDetail", "민간분양"],
  ["getUrbtyOfctlLttotPblancDetail", "오피스텔"],
  ["getRemndrLttotPblancDetail", "무순위"],
  ["getOPTLttotPblancDetail", "임의공급"]
];

export const SH_BOARDS = [{
  category: "공공분양",
  listUrl: `${SH_ORIGIN}/app/lay2/program/S1T294C296/www/brd/m_244/list.do?multi_itm_seq=1`,
  detailBase: `${SH_ORIGIN}/app/lay2/program/S1T294C296/www/brd/m_244/view.do`,
  sequence: "1"
}];

export const BUNYANG_TYPES = new Set(["민간분양", "공공분양", "오피스텔", "무순위", "임의공급"]);

function text(value) {
  return value == null ? "" : String(value).trim();
}

export function normaliseDate(value) {
  const match = text(value).match(/(\d{4})[-./]?(\d{2})[-./]?(\d{2})/);
  if (!match) return "";
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function minDate(...values) {
  const dates = values.map(normaliseDate).filter(Boolean).sort();
  return dates[0] || "";
}

function maxDate(...values) {
  const dates = values.map(normaliseDate).filter(Boolean).sort();
  return dates.at(-1) || "";
}

function regionFrom(address, explicit) {
  const source = text(explicit) || text(address).split(/\s+/)[0];
  const pairs = {
    서울특별시: "서울", 경기도: "경기", 인천광역시: "인천", 부산광역시: "부산",
    대구광역시: "대구", 광주광역시: "광주특별시", 광주: "광주특별시",
    전남광주통합특별시: "광주특별시", 전남광주특별시: "광주특별시", 전남광주통합: "광주특별시",
    대전광역시: "대전", 울산광역시: "울산",
    세종특별자치시: "세종", 강원특별자치도: "강원", 강원도: "강원", 충청북도: "충북",
    충청남도: "충남", 전북특별자치도: "전북", 전라북도: "전북", 전라남도: "광주특별시", 전남: "광주특별시",
    경상북도: "경북", 경상남도: "경남", 제주특별자치도: "제주", 전국: "전국"
  };
  return pairs[source] || source.replace(/[특별광역자치도시]/g, "") || "전국";
}

function inferDistrict(address) {
  const parts = text(address).split(/\s+/);
  return parts.find((part, index) => index > 0 && /[시군구]$/.test(part)) || "";
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

export function normaliseApplyhomeRow(row, category) {
  const address = text(row.HSSPLY_ADRES);
  const idParts = [category, row.HOUSE_MANAGE_NO, row.PBLANC_NO, row.HOUSE_NM].map(text).filter(Boolean);
  const type = category === "민간분양" && /공공/.test(text(row.HOUSE_SECD_NM)) ? "공공분양" : category;
  const specialStart = minDate(row.SPSPLY_RCEPT_BGNDE);
  const specialEnd = maxDate(row.SPSPLY_RCEPT_ENDDE);
  const applyStart = minDate(
    row.SUBSCRPT_RCEPT_BGNDE,
    row.GNRL_RCEPT_BGNDE,
    row.GNRL_RNK1_CRSPAREA_RCPTDE,
    row.GNRL_RNK1_ETC_GG_RCPTDE,
    row.GNRL_RNK1_ETC_AREA_RCPTDE,
    row.GNRL_RNK2_CRSPAREA_RCPTDE,
    specialStart
  );
  const applyEnd = maxDate(
    row.SUBSCRPT_RCEPT_ENDDE,
    row.GNRL_RCEPT_ENDDE,
    row.GNRL_RNK2_ETC_AREA_RCPTDE,
    row.GNRL_RNK2_ETC_GG_RCPTDE,
    row.GNRL_RNK2_CRSPAREA_RCPTDE,
    row.GNRL_RNK1_ETC_AREA_RCPTDE,
    specialEnd
  );
  const flags = [
    ["SPECLT_RDN_EARTH_AT", "투기과열지구"],
    ["MDAT_TRGET_AREA_SECD", "조정대상지역"],
    ["PARCPRC_ULS_AT", "분양가상한제"]
  ].filter(([field]) => text(row[field]).toUpperCase() === "Y").map(([, label]) => label);
  return {
    id: `applyhome:${idParts.join(":")}`,
    source: "applyhome",
    sourceName: "청약홈",
    title: text(row.HOUSE_NM || row.PBLANC_NM) || "이름 없는 분양 공고",
    region: regionFrom(address, row.SUBSCRPT_AREA_CODE_NM),
    district: inferDistrict(address),
    address,
    type,
    subtype: text(row.HOUSE_DTL_SECD_NM || row.HOUSE_SECD_NM || row.RENT_SECD_NM),
    totalUnits: Number(row.TOT_SUPLY_HSHLDCO || 0) || null,
    publishedAt: normaliseDate(row.RCRIT_PBLANC_DE),
    specialStart,
    specialEnd,
    applyStart,
    applyEnd,
    winnerDate: normaliseDate(row.PRZWNER_PRESNATN_DE),
    contractStart: normaliseDate(row.CNTRCT_CNCLS_BGNDE),
    contractEnd: normaliseDate(row.CNTRCT_CNCLS_ENDDE),
    moveIn: normaliseMoveIn(row.MVN_PREARNGE_YM),
    areaBasis: "exclusive-v2",
    officialUrl: text(row.PBLANC_URL || row.HMPG_ADRES),
    homepageUrl: text(row.HMPG_ADRES),
    contact: text(row.MDHS_TELNO),
    provider: text(row.BSNS_MBY_NM || row.CNSTRCT_ENTRPS_NM),
    minAreaSquareMeter: null,
    maxAreaSquareMeter: null,
    minPriceTenThousand: null,
    maxPriceTenThousand: null,
    tags: unique([text(row.HOUSE_SECD_NM), text(row.HOUSE_DTL_SECD_NM), text(row.RENT_SECD_NM), ...flags]),
    stale: false,
    __houseManageNo: text(row.HOUSE_MANAGE_NO),
    __pblancNo: text(row.PBLANC_NO)
  };
}

export function summariseModels(rows = [], endpoint = "getAPTLttotPblancMdl") {
  const models = rows.map(row => {
    const housingType = text(row.HOUSE_TY || row.TP);
    // HOUSE_TY is an exclusive area code on APT models; a bare TP can be an arbitrary label.
    const codedArea = endpoint !== "getUrbtyOfctlLttotPblancMdl"
      ? exclusiveAreaFromHouseType(row.HOUSE_TY) : null;
    return {
      housingType,
      exclusiveArea: endpoint === "getUrbtyOfctlLttotPblancMdl" ? positiveNumber(row.EXCLUSE_AR) : positiveNumber(codedArea),
      supplyArea: ["getAPTLttotPblancMdl","getRemndrLttotPblancMdl"].includes(endpoint) ? positiveNumber(row.SUPLY_AR) : null,
      priceTenThousand: positiveNumber(endpoint === "getUrbtyOfctlLttotPblancMdl" ? row.SUPLY_AMOUNT : row.LTTOT_TOP_AMOUNT)
    };
  }).filter(model => model.housingType || model.exclusiveArea || model.supplyArea || model.priceTenThousand);
  const range = key => {
    const values = models.map(model => model[key]).filter(value => value != null);
    return values.length ? [Math.min(...values), Math.max(...values)] : [null, null];
  };
  const [minAreaSquareMeter, maxAreaSquareMeter] = range("exclusiveArea");
  const [minSupplyAreaSquareMeter, maxSupplyAreaSquareMeter] = range("supplyArea");
  const [minPriceTenThousand, maxPriceTenThousand] = range("priceTenThousand");
  return { areaBasis: "exclusive-v2", minAreaSquareMeter, maxAreaSquareMeter,
    minSupplyAreaSquareMeter, maxSupplyAreaSquareMeter, minPriceTenThousand, maxPriceTenThousand,
    housingTypes: unique(models.map(model => model.housingType)), models };
}

export function extractLhRows(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) {
    const arrays = payload.flatMap((item) => extractLhRows(item));
    if (arrays.length) return arrays;
    return payload.every((item) => item && typeof item === "object") ? payload : [];
  }
  for (const key of ["dsList", "data", "items", "item", "result"]) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  for (const key of ["body", "response"]) {
    const rows = extractLhRows(payload[key]);
    if (rows.length) return rows;
  }
  return [];
}

export function normaliseLhRow(row) {
  const title = text(row.PAN_NM || row.panNm);
  const category = text(row.UPP_AIS_TP_NM || row.uppAisTpNm);
  const subtype = text(row.AIS_TP_CD_NM || row.aisTpCdNm);
  const region = regionFrom("", row.CNP_CD_NM || row.cnpCdNm);
  const publishedAt = normaliseDate(row.PAN_NT_ST_DT || row.panNtStDt || row.ANNOUNCEMENT_DATE);
  const applyEnd = normaliseDate(row.CLSG_DT || row.clsgDt);
  return {
    id: `lh:${text(row.PAN_ID || row.panId || row.RNUM)}:${title}`,
    source: "lh",
    sourceName: "LH청약플러스",
    title: title || "이름 없는 LH 공고",
    region,
    district: "",
    address: text(row.DTL_ADR || row.ADDRESS),
    type: !isRentalNotice({title, subtype, tags:[category]}) && /분양|일반매각/.test(`${category} ${subtype} ${title}`) ? "공공분양" : "공공임대",
    subtype: subtype || category,
    totalUnits: null,
    publishedAt,
    specialStart: "",
    specialEnd: "",
    applyStart: "",
    applyEnd,
    winnerDate: "",
    contractStart: "",
    contractEnd: "",
    moveIn: "",
    officialUrl: text(row.DTL_URL || row.dtlUrl) || "https://apply.lh.or.kr/lhapply/main.do",
    homepageUrl: "https://apply.lh.or.kr/lhapply/main.do",
    contact: "1600-1004",
    provider: "한국토지주택공사",
    tags: unique([category, subtype, text(row.PAN_SS || row.panSs)]),
    stale: false
  };
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseShBoard(html, board) {
  const rows = String(html || "").match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  return rows.flatMap((row) => {
    const link = row.match(/getDetailView\(['\"](\d+)['\"]\)[\s\S]*?<\/a>/i);
    if (!link) return [];
    const anchor = row.match(/<a[^>]*getDetailView\(['\"]\d+['\"]\)[^>]*>([\s\S]*?)<\/a>/i);
    const title = decodeHtml(anchor?.[1]);
    const date = normaliseDate(row.match(/\d{4}-\d{2}-\d{2}/)?.[0]);
    const relevant = /(입주자\s*모집|입주자모집|잔여세대.*모집|청약.*공고|분양주택.*모집)/.test(title);
    const outcome = /(당첨|결과|예비|계약안내|동호배정|서류심사|선정|이전등기|등기시행)/.test(title);
    if (!title || !date || !relevant || outcome) return [];
    const url = new URL(board.detailBase);
    url.searchParams.set("seq", link[1]);
    return [{
      id: `sh:${link[1]}`,
      source: "sh",
      sourceName: "SH인터넷청약시스템",
      title,
      region: "서울",
      // 서울시 공고 2023-2586 https://news.seoul.go.kr/culture/archives/520887
      district: link[1] === "312005" ? "강동구" : "",
      address: link[1] === "312005" ? "서울특별시 강동구 강일동 174" : "",
      type: board.category,
      subtype: /청년/.test(title) ? "청년주택" : /장기전세/.test(title) ? "장기전세" : board.category,
      totalUnits: null,
      publishedAt: date,
      specialStart: "",
      specialEnd: "",
      applyStart: "",
      applyEnd: "",
      winnerDate: "",
      contractStart: "",
      contractEnd: "",
      moveIn: "",
      officialUrl: url.href,
      homepageUrl: board.listUrl,
      contact: "1600-3456",
      provider: "서울주택도시개발공사",
      tags: unique([board.category, /청년/.test(title) ? "청년" : "", /신혼/.test(title) ? "신혼" : ""]),
      stale: false
    }];
  });
}

export async function fetchJson(url, options = {}) {
  // Retry transient network and upstream failures only; never retry invalid credentials.
  const { timeoutMs = 15000, retryDelayMs = 500, ...request } = options;
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        ...request,
        signal: request.signal || AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json", "User-Agent": "BunyangHannun/1.0 (+https://softm.github.io/bunyanghannun/)", ...(request.headers || {}) }
      });
    } catch {
      if (attempt === 2 || request.signal?.aborted) throw new Error("Official API connection failed: " + url.origin + url.pathname);
    }
    if (response?.ok) return response.json();
    if (response && (attempt === 2 || (response.status !== 429 && response.status < 500)))
      throw new Error(`HTTP ${response.status} ${url.origin}${url.pathname}`);
    await new Promise(resolve => setTimeout(resolve, retryDelayMs * (attempt + 1)));
  }
}

export async function fetchApplyhome(serviceKey, options = {}) {
  if (!serviceKey) throw new Error("DATA_GO_KR_SERVICE_KEY is required for ApplyHome");
  const startDate = options.startDate || new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  const rows = [];
  for (const [endpoint, category] of APPLYHOME_ENDPOINTS) {
    let page = 1;
    let total = Infinity;
    while (rows.filter((item) => item.__endpoint === endpoint).length < total && page <= 20) {
      const url = new URL(`${APPLYHOME_BASE}/${endpoint}`);
      url.searchParams.set("page", String(page));
      url.searchParams.set("perPage", "100");
      url.searchParams.set("returnType", "JSON");
      url.searchParams.set("serviceKey", serviceKey);
      url.searchParams.set("cond[RCRIT_PBLANC_DE::GTE]", startDate);
      const payload = await fetchJson(url);
      if (!Array.isArray(payload.data)) throw new Error("Invalid ApplyHome notice response");
      const data = payload.data;
      total = Number(payload.matchCount ?? payload.totalCount ?? data.length);
      rows.push(...data.map((row) => ({ ...normaliseApplyhomeRow(row, category), __endpoint: endpoint })));
      if (!data.length || data.length < 100) break;
      page += 1;
    }
  }
  const enriched = [];
  for (let index = 0; index < rows.length; index += 8) {
    const batch = rows.slice(index, index + 8).filter(isBunyangNotice);
    enriched.push(...await Promise.all(batch.map((notice) => enrichApplyhomeNotice(notice, serviceKey))));
  }
  return enriched.map(({ __endpoint, __houseManageNo, __pblancNo, ...notice }) => notice).filter(isBunyangNotice);
}

export async function enrichApplyhomeNotice(notice, serviceKey) {
  const modelEndpoint = {
    getAPTLttotPblancDetail: "getAPTLttotPblancMdl",
    getUrbtyOfctlLttotPblancDetail: "getUrbtyOfctlLttotPblancMdl",
    getRemndrLttotPblancDetail: "getRemndrLttotPblancMdl",
    getOPTLttotPblancDetail: "getOPTLttotPblancMdl"
  }[notice.__endpoint];
  if (!modelEndpoint || !notice.__houseManageNo || !notice.__pblancNo) return notice;
  try {
    const rows = [];
    for (let page = 1; page <= 20; page++) {
      const url = new URL(`${APPLYHOME_BASE}/${modelEndpoint}`);
      url.searchParams.set("page", String(page));
      url.searchParams.set("perPage", "100");
      url.searchParams.set("returnType", "JSON");
      url.searchParams.set("serviceKey", serviceKey);
      url.searchParams.set("cond[HOUSE_MANAGE_NO::EQ]", notice.__houseManageNo);
      url.searchParams.set("cond[PBLANC_NO::EQ]", notice.__pblancNo);
      const payload = await fetchJson(url, {timeoutMs: 15000});
      if (!Array.isArray(payload.data)) throw new Error("Missing model data");
      const data = payload.data;
      // Never combine prices for a different notice even if a remote filter is ignored.
      rows.push(...data.filter(row => text(row.HOUSE_MANAGE_NO) === notice.__houseManageNo &&
        text(row.PBLANC_NO) === notice.__pblancNo));
      if (data.length < 100 || page * 100 >= Number(payload.matchCount ?? Infinity)) break;
      if (page === 20) throw new Error("Model page limit");
    }
    const summary = summariseModels(rows, modelEndpoint);
    return { ...notice, ...summary, modelStatus: rows.length ? "ready" : "unavailable",
      tags: unique([...(notice.tags || []), ...summary.housingTypes]) };
  } catch {
    return {...notice, modelStatus: "error"};
  }
}

async function fetchLhApi(serviceKey, options = {}) {
  if (!serviceKey) throw new Error("DATA_GO_KR_SERVICE_KEY is required for LH");
  const start = options.startDate || new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  const end = options.endDate || new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  const all = [];
  for (const typeCode of ["05", "06", "13", "39"]) {
    for (let page = 1; page <= 20; page += 1) {
      const url = new URL(LH_URL);
      url.searchParams.set("ServiceKey", serviceKey);
      url.searchParams.set("PG_SZ", "100");
      url.searchParams.set("PAGE", String(page));
      url.searchParams.set("UPP_AIS_TP_CD", typeCode);
      url.searchParams.set("PAN_NT_ST_DT", start.replaceAll("-", "."));
      url.searchParams.set("CLSG_DT", end.replaceAll("-", "."));
      const payload = await fetchJson(url);
      const rows = extractLhRows(payload).filter((row) => text(row.PAN_NM || row.panNm));
      if (!rows.length && !JSON.stringify(payload).includes('"dsList"')) throw new Error("Invalid LH API response");
      all.push(...rows.map(normaliseLhRow));
      if (rows.length < 100) break;
    }
  }
  return all.filter(isBunyangNotice);
}

// Public LH board is a separately identified fallback, not a successful API call.
export function parseLhBoard(html, typeCode) {
  const count=html.match(/class="bbs_total"[^>]*>\s*전체\s*<strong>\s*([\d,]+)\s*<\/strong>건\s*&nbsp;\s*<strong>\s*(\d+)\s*<\/strong>\s*\/\s*(\d+)페이지/);
  if(!count||!html.includes('name="srchUppAisTpCd" value="'+typeCode+'"')||!html.includes('name="panSs" value=""')) throw Error("Invalid LH board/count");
  const rows=[];
  for(const [row] of html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)){
    const a=row.match(/<a\b[^>]*class="wrtancInfoBtn"[^>]*>[\s\S]*?<\/a>/i)?.[0];
    if(!a)continue;
    const ids=[1,2,3,4].map(i=>a.match(new RegExp('data-id'+i+'="(\\d+)"'))?.[1]);
    const c=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>decodeHtml(m[1]));
    const title=decodeHtml(a.replace(/<em\b[^>]*>[\s\S]*?<\/em>/gi,""));
    if(ids.some(x=>!x)||ids[2]!==typeCode||c.length!==9||!title||!normaliseDate(c[5]))throw Error("Unexpected LH board row");
    const u=new URL("https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do");
    ["panId","ccrCnntSysDsCd","uppAisTpCd","aisTpCd"].forEach((k,i)=>u.searchParams.set(k,ids[i]));u.searchParams.set("mi","1027");
    rows.push(normaliseLhRow({PAN_ID:ids[0],PAN_NM:title,UPP_AIS_TP_NM:c[1],CNP_CD_NM:c[3],PAN_NT_ST_DT:c[5],CLSG_DT:c[6],PAN_SS:c[7],DTL_URL:u.href}));
  }
  return {rows,total:Number(count[1].replaceAll(",","")),page:+count[2],pages:+count[3]};
}
export async function fetchLhBoard({startDate,endDate,fetcher=fetch,retryDelayMs=1200}={}){
  const start=startDate||new Date(Date.now()-120*86400000).toISOString().slice(0,10);
  const end=endDate||new Date().toISOString().slice(0,10);
  const rows=[];
  for(const code of ["05","39"]){
    let count=0,total=null,pages=1;const seen=new Set();
    for(let page=1;page<=pages;page++){
      const url=new URL("https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancList.do");
      url.search=new URLSearchParams({mi:"1027",srchUppAisTpCd:code,startDt:start,endDt:end,listCo:"100",panSs:"",srchY:"Y",schTy:"0",currPage:String(page)}).toString();
      let parsed;
      for(let attempt=0;attempt<3;attempt++){
        let res;
        try{res=await fetcher(url,{signal:AbortSignal.timeout(20000),redirect:"error",headers:{"User-Agent":"Mozilla/5.0",Accept:"text/html"}});}
        catch{if(attempt===2)throw Error("LH official board connection failed after 3 attempts");}
        if(res?.ok){parsed=parseLhBoard(await res.text(),code);break;}
        if(res){await res.body?.cancel();if(attempt===2||res.status!==429&&res.status<500)throw Error("LH board HTTP "+res.status);}
        await new Promise(resolve=>setTimeout(resolve,retryDelayMs*(attempt+1)));
      }
      if(!parsed)throw Error("LH official board unavailable");
      if(parsed.page!==page||parsed.pages>20||parsed.pages<1||total!==null&&total!==parsed.total)throw Error("LH board pagination mismatch");
      total=parsed.total;pages=parsed.pages;count+=parsed.rows.length;
      for(const row of parsed.rows){if(seen.has(row.id))throw Error("Duplicate LH board row");seen.add(row.id);if(row.publishedAt>=start&&row.publishedAt<=end&&isBunyangNotice(row))rows.push({...row,collectionMethod:"official-board"});}
    }
    if(count!==total)throw Error("Incomplete LH board");
  }
  return dedupeNotices(rows);
}
export async function fetchLh(serviceKey,options={}){
  try{return await fetchLhApi(serviceKey,options);}
  catch(error){
    if(!/Official API connection failed|HTTP (?:429|5\d\d) /.test(error.message))throw error;
    console.warn("LH API temporarily unavailable; using official LH board");
    const rows=await fetchLhBoard({startDate:options.startDate});
    if(!rows.length)throw Error("LH API unavailable and official board returned no sale notices");
    return rows;
  }
}

export async function fetchSh(options = {}) {
  const pages = Math.max(1, Math.min(5, Number(options.pages || 3)));
  const lookbackDays = Math.max(30, Math.min(730, Number(options.lookbackDays || 180)));
  const now = options.now instanceof Date ? options.now : new Date();
  const cutoff = new Date(now.getTime() - lookbackDays * 86_400_000).toISOString().slice(0, 10);
  const all = [];
  for (const board of SH_BOARDS) {
    for (let page = 1; page <= pages; page += 1) {
      const body = new URLSearchParams({
        page: String(page),
        seq: "",
        multi_itm_seq: board.sequence,
        multi_itm_seqsStr: board.sequence,
        srchTp: "0",
        srchWord: ""
      });
      const response = await fetch(board.listUrl, {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "BunyangHannun/1.0 (+https://softm.github.io/bunyanghannun/)"
        }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} SH ${board.category}`);
      all.push(...parseShBoard(await response.text(), board));
    }
  }
  const recent = dedupeNotices(all.filter(notice=>notice.publishedAt>=cutoff));
  for (const notice of recent) {
    if (notice.address) continue;
    try {
      const response = await fetch(notice.officialUrl,{signal:AbortSignal.timeout(5000)});
      if (!response.ok) continue;
      const text = decodeHtml(await response.text());
      const match = text.match(/(?:공급위치|사업위치|단지위치|주택소재지|대지위치|공급소재지)\s*[:：·-]?\s*(서울(?:특별시)?\s+([가-힣]+구)\s+[^<>\n]{1,45}?(?:동|가|로|길)\s*산?\s*\d+(?:-\d+)?)(?=\s|번지|일원|[,.()]|$)/);
      if (match) {
        notice.address=match[1];
        notice.district=match[2];
      }
    } catch { /* Keep notices without a verifiable site in the regional layer. */ }
  }
  return recent;
}

export function dedupeNotices(notices) {
  const byId = new Map();
  notices.forEach((notice) => {
    if (!notice?.id || !notice?.title) return;
    byId.set(notice.id, { ...notice, tags: unique(notice.tags || []) });
  });
  return [...byId.values()].sort((a, b) =>
    String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")) || String(a.title).localeCompare(String(b.title), "ko-KR")
  );
}

export function isBunyangNotice(notice) {
  return Boolean(notice && BUNYANG_TYPES.has(notice.type) && !isRentalNotice(notice));
}

