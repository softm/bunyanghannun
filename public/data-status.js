import { isRentalNotice } from "./js/quality.js";
const $ = (selector) => document.querySelector(selector);
const formatCount = (value) => Number(value || 0).toLocaleString("ko-KR");
const statusLabels = { ready: "정상", partial: "일부 정상", awaiting_credentials: "인증 준비 중", error: "오류", demo: "데모" };

function safeOfficialUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "#";
  } catch { return "#"; }
}

function dataAgeHours(value) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? Math.max(0, (Date.now() - timestamp) / 3_600_000) : null;
}

function renderSources(sources, counts) {
  const body = $("#sources");
  body.replaceChildren(...sources.map((source) => {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    const nameStrong = document.createElement("b");
    nameStrong.textContent = source.name || "공식기관";
    name.append(nameStrong);
    const status = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `badge ${source.status === "error" ? "error" : ""}`;
    badge.textContent = statusLabels[source.status] || source.status || "확인 중";
    status.append(badge);
    const count = document.createElement("td");
    count.textContent = `${formatCount(counts[source.id])}건`;
    const message = document.createElement("td");
    message.textContent = source.message || "상태 확인 중";
    const linkCell = document.createElement("td");
    const link = document.createElement("a");
    link.href = safeOfficialUrl(source.officialUrl);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "공식 출처";
    linkCell.append(link);
    row.append(name, status, count, message, linkCell);
    return row;
  }));
}

function formatTimestamp(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return value;
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium" }).format(parsed);
}

async function loadStatus() {
  const notice = $("#notice");
  $("#reload").disabled = true;
  try {
    const response = await fetch(`data/notices.json?t=${Date.now()}`, { cache: "no-store", headers: { "Cache-Control": "no-cache" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const envelope = await response.json();
    const items = Array.isArray(envelope.notices) ? envelope.notices.filter(notice=>!isRentalNotice(notice)) : [];
    const sources = Array.isArray(envelope.sources) ? envelope.sources : [];
    const counts = items.reduce((result, item) => {
      result[item.source] = (result[item.source] || 0) + 1;
      return result;
    }, {});
    $("#total").textContent = formatCount(items.length);
    $("#applyhome").textContent = formatCount(counts.applyhome);
    $("#lh").textContent = formatCount(counts.lh);
    $("#sh").textContent = formatCount(counts.sh);
    $("#generated").textContent = formatTimestamp(envelope.generatedAt);
    $("#overall-status").textContent = statusLabels[envelope.status] || envelope.status || "—";
    const published = items.map((item) => item.publishedAt).filter(Boolean).sort();
    $("#latest-notice").textContent = published.at(-1) || "—";
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
    const next = items.filter((item) => item.applyStart >= today).sort((a, b) => a.applyStart.localeCompare(b.applyStart))[0];
    $("#next-apply").textContent = next ? `${next.applyStart} · ${next.title}` : "예정 일정 없음";
    renderSources(sources, counts);
    const age = dataAgeHours(envelope.generatedAt);
    const delayed = age !== null && age >= 24;
    notice.className = `notice ${envelope.status === "ready" && !delayed ? "ok" : envelope.status === "error" ? "error" : ""}`;
    notice.textContent = envelope.status === "ready" && !delayed
      ? `공식 공고 ${formatCount(items.length)}건을 정상 제공하고 있습니다. 세 원천이 모두 정상입니다.`
      : delayed
        ? `공식 공고 ${formatCount(items.length)}건을 제공 중이지만 마지막 갱신이 ${Math.floor(age / 24)}일 전입니다. 신청 전 기관 원문을 확인해 주세요.`
      : `공식 공고 ${formatCount(items.length)}건을 제공 중입니다. 원천별 상태를 확인해 주세요.`;
  } catch (error) {
    notice.className = "notice error";
    notice.textContent = `데이터 현황을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요. (${error.message})`;
  } finally {
    $("#reload").disabled = false;
  }
}

$("#reload").addEventListener("click", loadStatus);
loadStatus();

let tradeReport = null;
const codeLabels = {historical:"폐지 이전 공식 코드",both:"양 기관 일치",mois:"행정안전부 파일",molit:"국토교통부 파일",cached:"기존 확인 코드 · 파일 미검증",unverified:"미확인",conflict:"공식 코드 불일치"};
const monthLabels = {"not-applicable":"조회 범위 미확인 / 시행 범위 외",fresh:"최신",stale:"갱신 필요",missing:"미수집",conflict:"코드 충돌"};
const pct=(a,b)=>b>0 ? (100*a/b).toFixed(1)+"%" : "—";
function elem(tag,text,cls){
  const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;
}
function renderTradeDistricts(){
  const host=$("#trade-districts");host.replaceChildren();if(!tradeReport)return;
  const q=$("#trade-search").value.trim(),filter=$("#trade-filter").value;
  const items=tradeReport.districts.filter(d=>{
    if(!d.name.includes(q))return false;
    if(filter==="missing")return d.months.some(m=>m.state==="missing"||m.state==="conflict");
    if(filter==="stale")return d.months.some(m=>m.state==="stale"||m.attemptStatus==="error");
    if(filter==="unverified")return !["both","mois","molit","historical"].includes(d.codeStatus);
    if(filter==="ready")return d.freshMonths===d.months.filter(m=>m.state!=="not-applicable").length;
    return true;
  });
  $("#trade-result-count").textContent=items.length+"개 지역 / "+tradeReport.districts.length+"개 대상 지역";
  for(const d of items){
    const details=elem("details",undefined,"trade-district"),summary=elem("summary"),applicable=d.months.filter(m=>m.state!=="not-applicable").length;
    summary.append(elem("b",d.name),elem("span",d.code?d.code+" · "+(codeLabels[d.codeStatus]||"미확인"):(codeLabels[d.codeStatus]||"미확인"),"district-meta"),elem("span",d.collectedMonths+"/"+applicable+"월 수집 ("+pct(d.collectedMonths,applicable)+") · 최신 "+d.freshMonths+"월 · 위치 "+pct(d.locatedTrades,d.validTrades),"district-meta"));
    const missing=d.months.filter(m=>m.state==="missing"||m.state==="conflict").map(m=>m.month.slice(0,4)+"-"+m.month.slice(4));
    const list=elem("div",undefined,"month-list");
    for(const m of d.months){
      const card=elem("article",undefined,"month-card");card.dataset.state=m.state;
      card.append(elem("strong",m.month.slice(0,4)+"-"+m.month.slice(4)+" · "+(monthLabels[m.state]||"미확인")));
      if(m.apiHistoricalVerified)card.append(elem("div","시행 전 계약월 · API 조회 범위 확인"));
      if(m.historyAudit){
        card.append(elem("div","공식 이력 일치 "+formatCount(m.historyAudit.mappedRaw)+"/"+formatCount(m.historyAudit.rawRows)+"건 · 미확인 "+formatCount(m.historyAudit.unmappedRaw)+"건"));
        const unresolved=Object.entries(m.historyAudit.byReportedDong||{}).filter(([,v])=>v.unmappedRaw);
        if(unresolved.length)card.append(elem("div","미확인 법정동: "+unresolved.map(([name,v])=>name+" "+formatCount(v.unmappedRaw)+"건").join(", ")));
      }
      if(m.excludedFromComparison)card.append(elem("div","중복·이력 미확인으로 비교 제외 "+formatCount(m.excludedFromComparison)+"건"));
      if(["fresh","stale"].includes(m.state)){
        card.append(elem("div","거래 "+formatCount(m.validTrades)+"건 · 위치 "+pct(m.locatedTrades,m.validTrades)),elem("div","취소 제외 "+formatCount(m.cancelledExcluded)+"건 · 취소여부 미확인 "+formatCount(m.cancellationUnknown)+"건"),elem("div","취소 포함 확인 "+(m.checked||"미확인")+" · 재조회 "+formatCount(m.refreshCount)+"회"));
      }
      if(m.attemptStatus==="error"){
        card.append(elem("div","최근 시도 실패 · "+(m.lastAttempt||"미확인")+" · "+(m.error||"오류")));
        if(m.retryAfter)card.append(elem("div","재시도 가능 "+formatTimestamp(m.retryAfter*1000)));
      }
      list.append(card);
    }
    if(d.scopeOnly)summary.append(elem("span","행정구역 이력 검증 대상","district-meta"));
    if(d.legalPeriod?.from)summary.append(elem("span","법적 시행일: "+(tradeReport.historyCrosswalkSummary?.[d.canonicalName]?.effectiveDate||d.legalPeriod.from),"district-meta"));
    if(d.canonicalName && d.canonicalName!==d.name)summary.append(elem("span","공식 명칭: "+d.canonicalName,"district-meta"));
    details.append(summary,elem("p",missing.length?"미수집 월: "+missing.join(", "):"미수집 월 없음","trade-note"),list);host.append(details);
  }
  if(!items.length)host.append(elem("p","선택한 조건에 해당하는 지역이 없습니다.","trade-note"));
}
async function loadTradeStatus(){
  const msg=$("#trade-status-message");msg.className="notice";msg.textContent="실거래 수집 자료를 확인 중입니다.";
  try{
    const res=await fetch("data/trade-status.json?t="+Date.now(),{cache:"no-store"});
    if(!res.ok)throw Error("HTTP "+res.status);
    const data=await res.json();
    if(data.schemaVersion!==1||!Array.isArray(data.districts)||!Array.isArray(data.months)||!data.summary||!data.generatedAt)throw Error("미생성");
    tradeReport=data;const s=data.summary;
    $("#trade-months").textContent=formatCount(s.collectedMonths)+" / "+formatCount(s.targetMonths);
    $("#trade-fresh").textContent="최신 "+formatCount(s.freshMonths)+"월 · 수집률 "+pct(s.collectedMonths,s.targetMonths)+" · 변경 제외 "+formatCount(s.notApplicableMonths)+"월 · 중복 제외 실제 "+formatCount(s.uniqueCollectedMonths??s.collectedMonths)+"/"+formatCount(s.uniqueApplicableMonths??s.targetMonths)+"월 ("+pct(s.uniqueCollectedMonths??s.collectedMonths,s.uniqueApplicableMonths??s.targetMonths)+")";
    $("#trade-codes").textContent=formatCount(s.fileVerifiedDistricts)+" / "+formatCount(s.districts);
    $("#trade-dual").textContent="양 기관 일치 "+formatCount(s.dualVerifiedDistricts)+"곳 · 폐지 이전 "+formatCount(s.historicalDistricts)+"곳 · 충돌 "+formatCount(s.conflicts)+"곳";
    $("#trade-located").textContent=pct(s.locatedTrades,s.validTrades);
    $("#trade-trades").textContent=formatCount(s.locatedTrades)+" / "+formatCount(s.validTrades)+"건";
    if(tradeReport.coordinateQuality){
      const q=tradeReport.coordinateQuality;
      $("#trade-trades").textContent+=" · 최신 거래 지번 "+formatCount(q.locatedParcelAddresses)+"/"+formatCount(q.uniqueParcelAddresses)+"개 확인";
    }
    $("#trade-cancelled").textContent=formatCount(s.cancelledExcluded)+"건";
    $("#trade-unknown").textContent="취소여부 미확인 "+formatCount(s.cancellationUnknown)+"건 제외 · 재조회 "+formatCount(s.refreshedMonths)+"월 · 최근 "+(s.lastRefresh||"미확인");
    msg.textContent="기준일 "+data.generatedAt+" (한국시간) · 단계별 수집 결과. 운영 전체 데이터와 별도일 수 있습니다.";
    const sources=$("#trade-code-sources");sources.replaceChildren();
    for(const source of data.codeSources||[]){
      const a=elem("a",source.url.includes("code.go.kr")?"행정안전부 코드 원문":"국토교통부 코드 원문");a.href=safeOfficialUrl(source.url);a.target="_blank";a.rel="noopener";
      const p=elem("p");p.append(a,document.createTextNode(" · 확인 "+source.checked+" · "+source.codeCount+"개 코드"));sources.append(p);
    }
    for(const [url,error] of Object.entries(data.codeErrors||{}))sources.append(elem("p",(url.includes("code.go.kr")?"행정안전부":"국토교통부")+" 원문 최근 확보 실패: "+error));
    const scope=$("#trade-scope");scope.replaceChildren();
    const probes=data.scopeProbes||[];
    if(probes.length){
      const detail=elem("details",undefined,"trade-district");
      detail.append(elem("summary","행정구역 변경 전후 API 응답 검증 ("+probes.length+"건)"),elem("p","법적 시행월과 API 조회 가능 계약월을 구분합니다. 시행 전 거래는 요청 코드·월 및 공식 법정동 이력 일치 건만 비교에 사용합니다. 0건 응답은 거래 부재를 확정하지 않습니다.","trade-note"));
      const list=elem("div",undefined,"month-list");
      for(const p of probes){
        const item=elem("article",undefined,"month-card");
        item.append(elem("strong",p.district+" "+p.month.slice(0,4)+"-"+p.month.slice(4)),elem("div",p.code+" · "+(p.withinEffectivePeriod?"시행 범위 내":"시행 범위 외")),elem("div",p.status==="ready"?"API 응답 "+formatCount(p.rows)+"건 · "+({empty:"0건 응답",matched:"요청 코드·월 일치",mismatch:"응답 범위 불일치"}[p.responseScope]||"미확인"):"조회 실패 · "+(p.error||"미확인")));
        list.append(item);
      }
      detail.append(list);scope.append(detail);
    }
    renderTradeDistricts();
  }catch{
    msg.className="notice error";msg.textContent="실거래 지역별 수집 자료가 아직 생성되지 않았거나 불러오지 못했습니다. 미수집 상태와 거래 0건을 구분합니다.";
    tradeReport=null;$("#trade-districts").replaceChildren();$("#trade-result-count").textContent="";
    for(const id of ["trade-months","trade-fresh","trade-codes","trade-dual","trade-located","trade-trades","trade-cancelled","trade-unknown"])$("#"+id).textContent="—";
    $("#trade-code-sources").replaceChildren();$("#trade-scope").replaceChildren();
  }
}
$("#trade-search").addEventListener("input",renderTradeDistricts);
$("#trade-filter").addEventListener("change",renderTradeDistricts);
$("#reload").addEventListener("click",loadTradeStatus);
loadTradeStatus();
