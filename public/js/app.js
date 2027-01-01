// The normal route loads neither the adapter nor its CSS.
const entityEntry=document.documentElement.dataset.entity;
const entityUI=entityEntry ? await import(new URL(entityEntry,document.baseURI)) : null;
const entityProfile=entityUI ? await import('./entity-profile.js') : null;
let entityView;
import {attachFilterShell} from './required-filter-0.4.64.js';
import {formatPriceRange,priceLabel} from './notice-price.js';
// Address tools @ softm/hannun-map-web b4b280b127b5259b9cc29ee6f512c4936cfd45f7
import {createPlaceSearch,mountSearchTools} from './address-b4b280b127/discovery-tools.mjs';
// softm/hannun-map-web @ 23b108589599cfcd3e0e440e9ec9af4d8a842375
import {mountDiscoveryRail} from './discovery-rail-0.4.59.mjs';
import {mountDiscoveryControls} from './discovery-84b3e380a9.mjs';
import {openLinkActions} from './vendor/hannun-map-web/src/link-actions.mjs';
import {connectLists} from './public-lists.mjs';
let publicLists;
import {createComparisonView,toggleCollectionId} from './vendor/hannun-map-web/src/comparison-workspace.mjs';
import {mountWorkspace} from './workspace.js';
const cardView=createComparisonView(n=>n.id), choiceView=createComparisonView();
let common, savedKind='favorites';
let pendingRowFocus=null;
function noticeRecord(n){
  return {id:String(n.id),name:n.title,address:n.address,summary:formatPriceRange(n),
    point:n.sites?.find(s=>!s.approximate&&!s.representative),move:n.moveIn,url:safeOfficialUrl(n.officialUrl)};
}
function selectedNotices(){
  return (state.compared||[]).map(id=>state.notices.find(n=>n.id===id)).filter(Boolean);
}
function setupSaleFilters(){
  const by=id=>document.getElementById(id);
  const advanced=by('advancedFilters'),dialog=advanced.closest('dialog');
  const box=document.createElement('div');box.className='sale-presets';advanced.prepend(box);
  dialog.dataset.hnDomainFilter='';
  by('regionFilters').hidden=true;
  by('regionFilters').closest('details').querySelector('summary').textContent='주택 유형';
  function syncDraft(){
    for(const button of box.querySelectorAll('button'))button.sync();
    dialog.querySelector('.hn-filter-done').textContent='조건 적용';
  }
  const year=new Date().getFullYear()+1;
  const group=(title,keys,items)=>{
    const field=document.createElement('fieldset'),legend=document.createElement('legend');
    legend.textContent=title;field.append(legend);box.append(field);
    for(const [label,...values] of [['전체'],...items]){
      const button=document.createElement('button');button.type='button';button.textContent=label;
      button.sync=()=>button.setAttribute('aria-pressed',String(keys.every((k,i)=>by(k).value===String(values[i]||''))));
      button.onclick=()=>{keys.forEach((k,i)=>by(k).value=values[i]||'');syncDraft()};
      field.append(button);
    }
    return field;
  };
  const prices=group('청약홈 분양가',['maxPrice','maxAveragePrice','minPrice'],[4,6,9].map(i=>[i+'억 이하',i*10000]));
  const range=document.createElement('div');range.className='sale-range';
  range.append(by('minPrice').parentElement,by('maxPrice').parentElement);prices.after(range);
  group('전용면적',['minArea','maxArea'],[['60㎡ 미만','',59.999999],['60~84㎡',60,84.999999],['85㎡ 이상',85]]);
  group('입주 예정',['moveInFrom','moveInBy'],[0,1,2].map(i=>[year+i+'년'+(i===2?' 이후':''),year+i+'-01',i===2?'':year+i+'-12']));
  const reset=document.createElement('button');reset.type='button';reset.textContent='필터 초기화';
  reset.onclick=()=>{
    for(const key of Object.keys(state.conditions))by(key).value='';
    by('typeFilters').querySelector('button[data-type="전체"]')?.click();
    syncDraft();
  };
  const done=dialog.querySelector('.hn-filter-done');done.dataset.hnSubmit="";done.before(reset);
  attachFilterShell({panel:dialog,triggers:[by('toggleAdvanced')],header:dialog.querySelector('header'),
    footer:done.parentElement,submit:done});
  done.addEventListener('click',e=>{e.stopImmediatePropagation();applyConditions()},true);
  advanced.addEventListener('input',e=>{if(e.target.matches('input'))done.textContent='조건 적용'});
  dialog.addEventListener('close',()=>{renderConditionInputs();renderFilters();renderQuickConditions()});
  advanced.addEventListener('input',syncDraft);
  by('activeConditions').after(by('resetFiltersButton'));
  by('phaseFilters').querySelectorAll('button').forEach(b=>b.type='button');
}
import { isRentalNotice, normaliseMoveIn, sanitiseNotice, positiveNumber, areaVerification, areaReasonLabels } from "./quality.js";
import { areaOf, createAtlas } from "./atlas.js";
let atlas, explorer;
import { setupExplorer } from "./explorer-ui.js";
import {
  REGIONS,
  NOTICE_TYPES,
  DEFAULT_WATCH_PROFILE,
  buildCalendarEvents,
  createNoticeIcs,
  filterNotices,
  formatKoreanDate,
  formatPrice,
  getDday,
  getNoticePhase,
  matchesWatchProfile,
  parseDate,
  sanitizeWatchProfile,
  sortNotices,
  todayKey,
  toDateKey
} from "./domain.js";
import { unitPriceSummary, formatUnitPrice, COMPARE_LIMIT, comparableModels, sameAreaGroups, normaliseCompared, UNIT_SORT_MODES, unitSortValue, sameAreaPriceDifferences, comparisonFromUrl, comparisonUrl } from "./compare.js";
import { attachTrades, tradeComparison } from "./trades.js";
import { attachRadiusTrades, radiusComparison, coordinateLabel, reliabilityNotes, priceAnalysis } from "./trade-radius.js";
import { nearbyComparable } from "./nearby.js";
import { comparisonImage } from "./compare-image.js";
import { mountBottomAd } from "./adfit.js";

const STORAGE = {
  watch: "bunyanghannun:watch:v1",
  saved: "bunyanghannun:saved:v1",
  compared: "bunyanghannun:compared:v1",
  seen: "bunyanghannun:seen:v1",
  checklist: "bunyanghannun:checklist:v1"
};
const urlParams = new URLSearchParams(location.search);
const allowedPhases = new Set(["active", "open", "upcoming", "announced", "closed", "all"]);

const state = {
  envelope: { status: "loading", notices: [], sources: [] },
  notices: [],
  view: "feed",
  region: urlParams.get("region") || "전체",
  district: urlParams.get("district") || "전체",
  listStyle: (urlParams.get("mode")==="list"&&["cards","rows","compact"].includes(urlParams.get("listView")))
    ? {cards:"cards",rows:"table",compact:"simple"}[urlParams.get("listView")]
    : readJson("bunyanghannun:list-style:v1","cards"),
  type: urlParams.get("type") || "전체",
  phase: allowedPhases.has(urlParams.get("phase")) ? urlParams.get("phase") : "active",
  query: urlParams.get("q") || "",
  sort: ["deadline", "recent", "title", "priceAsc", "priceDesc", "averagePriceAsc", "averagePriceDesc", "areaAsc", "areaDesc", "moveInAsc", "moveInDesc", ...Object.keys(UNIT_SORT_MODES)].includes(urlParams.get("sort")) ? urlParams.get("sort") : "deadline",
  conditions: Object.fromEntries(["minPrice","maxPrice","maxAveragePrice","minArea","maxArea","moveInBy","moveInFrom"].map(key => [key, key.startsWith("moveIn") ? normaliseMoveIn(urlParams.get(key)) : positiveNumber(urlParams.get(key)) || ""])),
  saved: new Set(readJson(STORAGE.saved, [])),
  compared: normaliseCompared(readJson(STORAGE.compared, null))??[],
  sharedCompare: comparisonFromUrl(location.href),
  compareArea: comparisonFromUrl(location.href)?.area||"",
  compareRadius: comparisonFromUrl(location.href)?.radius||"3",
  compareYear: comparisonFromUrl(location.href)?.year||"",
  compareBand: comparisonFromUrl(location.href)?.band||"",
  dataLoaded: false,
  seen: new Set(readJson(STORAGE.seen, [])),
  watch: sanitizeWatchProfile(readJson(STORAGE.watch, DEFAULT_WATCH_PROFILE)),
  calendarEvents: [],
  calendarMonth: new Date(),
  selectedDate: todayKey(),
  visibleCount: 24,
  deferredInstallPrompt: null,
  demo: urlParams.get("demo") === "1"
};

const els = {};
let toastTimer = 0;

if(entityUI&&document.readyState!=="loading")queueMicrotask(init);
else document.addEventListener("DOMContentLoaded", init);
window.setTimeout(hideSplash, 5000);

async function init() {
  bindElements();
  els.searchInput.value = state.query;
  els.sortSelect.value = state.sort;
  renderConditionInputs();
  renderWatchChoices();
  restoreChecklist();
  if(!["cards","table","simple"].includes(state.listStyle))state.listStyle="cards";
  for(const b of document.querySelectorAll("[data-list-style]"))b.setAttribute("aria-pressed",String(b.dataset.listStyle===state.listStyle));
  bindEvents();
  window.addEventListener("resize",()=>{if(els.detailDialog.open&&els.detailDialog.parentElement.id==="feedView"&&matchMedia("(max-width:850px)").matches){els.detailDialog.close();}});
  explorer=setupExplorer({refreshMap:()=>atlas?.resize(),closeDetail:()=>els.detailDialog.close(),onCompare:openComparison});
  const feed=document.getElementById('feedView');
  const filters=document.createElement('div');
  filters.className='service-controls';
  feed.append(filters);
  filters.append(feed.querySelector('.explore-top'),feed.querySelector('.feed-heading'),feed.querySelector('.listing-tools'));
  els.searchForm.classList.add('search-form-hidden');
  const modes={cards:'cards',simple:'compact',table:'rows'};
  const modeButtons=document.getElementById('browseModes');
  setupSaleFilters();
  common=mountWorkspace({
    onListReady:port=>{
      const id=pendingRowFocus;
      pendingRowFocus=null;
      if(!id || document.activeElement!==document.body || state.view!=='feed')return;
      const row=[...port.querySelectorAll('.hn-row')].find(button=>button.dataset.id===id);
      row?.focus({preventScroll:true});
    },
    history:true,
    care:{savedOpener:'.notice-open',savedCard:n=>({
      name:n.title,address:[n.region,n.district,n.type].filter(Boolean).join(' · ')||n.address,
      metrics:[[priceLabel(n),formatPriceRange(n)],['접수 기간',formatDateRange(n.applyStart,n.applyEnd).replace(/(\d+)월\s*(\d+)일/g,'$1/$2')],
        ['전용면적',formatAreaRange(n)],['입주 예정',formatMoveIn(n.moveIn)]],
      tags:[getNoticePhase(n).label,n.supersededBy&&'이전 공고',getDday(n.applyEnd||n.applyStart||n.publishedAt),
        n.sourceName||n.provider,n.totalUnits&&Number(n.totalUnits).toLocaleString('ko-KR')+'세대',
        '공급 '+formatAreaRange({minAreaSquareMeter:n.minSupplyAreaSquareMeter,maxAreaSquareMeter:n.maxSupplyAreaSquareMeter}),
        areaVerification(n).label,UNIT_SORT_MODES[state.sort]&&unitSortValue(n,state.sort)!=null&&Math.round(unitSortValue(n,state.sort)).toLocaleString('ko-KR')+'만원/평']
    }),layout:true,collectionMenu:true,cardParts:{title:'h3',subtitle:'.card-location',facts:'.card-schedule',secondary:'.tag-row,.card-area-grid'},
      record:noticeRecord,compared:()=>selectedNotices().map(noticeRecord),
      metrics:rows=>[['접수중',rows.filter(n=>getNoticePhase(n).id==='open').length],['예정',rows.filter(n=>getNoticePhase(n).id==='upcoming').length]],
      fields:[{label:'입주 예정',value:r=>r.move||'미정'}],manage:()=>setView('saved'),
      savedKind:()=>savedKind,favoriteCount:()=>state.saved.size,switchSaved:key=>{savedKind=key;renderFeed()}},

    host:feed,title:'분양한눈',map:()=>atlas,canvas:feed.querySelector('.atlas'),filters,
    list:document.getElementById('listingScroll'),input:els.searchInput,searchForm:els.searchForm,
    detail:els.detailDialog,select:id=>{openDetail(id);atlas?.selectCard(id)},
    close:()=>{document.querySelector('#mapSheet:not([hidden]) button')?.click();if(els.detailDialog.open&&state.view==='feed')els.detailDialog.close()},
    findLabel:'분양찾기',compareSelector:'[data-add-compare]',favoriteSelector:'.save-button',
    shortcuts:[['지역','locate','#quickRegion'],['가격','price','#quickBudget'],['정렬','list','#sortSelect']],
    actions:[
      {label:'공고 원문',icon:'external',selector:'.detail-actions a'},
      {label:'일정 저장',icon:'list',selector:'[data-calendar-download]'},
      {label:'공유',icon:'share',selector:'[data-notice-share]'},
      {label:'담기',icon:'plus',selector:'[data-add-compare]',active:'담김',pressed:b=>b.textContent.includes('담김')}
    ],
    controls:{
      locate:()=>feed.querySelector('#mapTools .home').click(),
      plus:()=>feed.querySelector('#mapTools .plus').click(),
      minus:()=>feed.querySelector('#mapTools .minus').click(),
      layers:()=>feed.querySelector('#mapTools .layers').click(),
      fit:()=>atlas?.nationwide(),
      surface:()=>feed.querySelector('#mapTools .full').click(),
      research:()=>atlas?.searchVisibleArea(),
      share:()=>shareDiscovery()
    },compare:openComparison,
    workspace:()=>renderFeed(),
    menu:[{label:'관심조건 설정',icon:'filter',run:()=>document.getElementById('openWatchButton').click()},
      {label:'관심 단지 관리',icon:'saved',run:()=>setView('saved')},
      {section:'help',label:'데이터 출처와 갱신 상태',icon:'info',run:()=>document.getElementById('sourceButton').click()},
      {label:'분양 일정',icon:'list',run:()=>setView('calendar')},
      {section:'help',label:'비교 가이드',icon:'compare',run:()=>setView('prepare')},
      {section:'help',label:'청약한눈',icon:'share',run:()=>location.assign(document.querySelector('.service-switch').href)}],
    initialView:modes[state.listStyle],rowSelector:'#noticeGrid [data-card-id]',actionSelector:'.notice-open',
    modeChanged:mode=>{
      const target=mode==='list'?'list':'split';
      if(atlas&&feed.dataset.mode!==target)modeButtons.querySelector('[data-mode-choice='+target+']').click();
    },
    viewChanged:view=>{
      const style=Object.keys(modes).find(k=>modes[k]===view);
      if(style&&style!==state.listStyle)document.querySelector('[data-list-style='+style+']').click();
    }
  });
  const root=common.ui.root;
  if(entityUI)entityView=entityProfile.connect(entityUI,{common,els,state,formatAreaRange,formatDateRange,formatMoveIn,
    toggleSaved,toggleCompare,shareDiscovery,downloadCalendar});
  mountDiscoveryRail(common.ui,{
    openFilters:()=>document.getElementById('toggleAdvanced').click(),
    filterCount:()=>Object.values(state.conditions).filter(Boolean).length+Number(state.type!=='전체'),
    applySearch:({query,region,district})=>{
      state.district=region===state.region?district||'전체':'전체';
      state.region=region||'전체';els.searchInput.value=query;
      renderFilters();els.searchForm.requestSubmit();
    },
  openPlace:text=>placeTools.open(text),
    region:document.getElementById('quickRegion'),district:document.getElementById('quickDistrict'),
    input:els.searchInput,sort:els.sortSelect,total:els.resultSummary,reset:resetFilters,
    share:()=>shareDiscovery(),submit:()=>els.searchForm.requestSubmit()
  });
  const placeTools=mountSearchTools(document,{
    searchForm:root.querySelector('.hn-search'),
    search:createPlaceSearch({getMaps:()=>window.naver?.maps,
      local:()=>state.notices.flatMap(n=>(n.sites||[]).filter(s=>!s.approximate&&!s.representative).map(point=>({label:point.address||n.address,point})))}),
    onVoice:text=>{document.querySelector('dialog.hn-discovery-dialog[open]')?.close();els.searchInput.value=text;els.searchForm.requestSubmit()},
    onPlace:({point})=>{
      if(!atlas?.canNavigate()){showToast('지도 준비 후 다시 시도하세요.');return false}
    document.querySelector('dialog.hn-discovery-dialog[open]')?.close();
      common.ui.setWorkspace('search');common.ui.setMode('map');
      state.query=els.searchInput.value='';state.region=state.district='전체';state.visibleCount=24;
      renderFilters();renderFeed();atlas.showAddress(point);
    }
  });
  publicLists=connectLists({root,site:'bunyanghannun',title:'분양한눈',compared:selectedNotices,details:openDetail,demo:state.demo});
  const nativeTools=feed.querySelector('#mapTools');
  function syncControls(){
    for(const [key,cls] of [['locate','home'],['plus','plus'],['minus','minus'],['layers','layers']]){
      const original=nativeTools.querySelector('.'+cls),button=root.querySelector('[data-action='+key+']');
      if(!original||!button)continue;
      button.disabled=original.disabled;
      if(key==='layers')button.setAttribute('aria-pressed',original.getAttribute('aria-pressed')||'false');
    }
  }
  const toolObserver=new MutationObserver(syncControls);
  toolObserver.observe(nativeTools,{subtree:true,attributes:true,childList:true});
  syncControls();
  const views=root.querySelector('.hn-views');
  views.querySelector('[data-view=rows] span').textContent='표형';
  views.querySelector('[data-view=rows]').setAttribute('aria-label','표형');
  explorer.mountOverlay(root,()=>{
    if(state.sharedCompare||!window.confirm("비교함을 비울까요? 관심 단지는 유지됩니다."))return;
    cardView.reset();choiceView.reset();
    state.compared=[];
    persistJson(STORAGE.compared,state.compared);
    renderFeed();
    renderSaved();
  });
  const pin=()=>{if(root.dataset.mode==='map'&&root.dataset.sheet==='focus'&&matchMedia('(max-width:1000px)').matches)common.ui.setSheet('split')};
  els.searchForm.addEventListener('submit',pin);
  els.searchInput.addEventListener('input',pin);
  new MutationObserver(()=>{
    const mode=feed.dataset.mode;
    if(mode!=='full'&&root.dataset.mode!==(mode==='list'?'list':'map'))common.ui.setMode(mode==='list'?'list':'map');
    if(mode==='full')common.ui.setSurface('focus');else common.ui.setSurface('split');
  }).observe(feed,{attributes:true,attributeFilter:['data-mode']});
  configureWatchMode();
  configureInstallEntry();
  mountBottomAd();
  setInitialView();
  document.querySelector("#todayDate").textContent = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "short", timeZone: "Asia/Seoul" }).format(new Date());
  try {
    await loadData();
    renderAll();
    if(entityView&&!state.demo)watchNoticeUpdates();
    if(!state.demo){loadTradeData();loadRadiusData();}
    await notifyNewMatches();
  } catch (error) {
    console.error(error);
    state.envelope = { status: "error", generatedAt: null, notices: [], sources: [] };
    state.notices = [];
    renderAll();
  } finally {
    window.setTimeout(hideSplash, 280);
  }
  registerServiceWorker();
}

function bindElements() {
  [
    "dataBanner", "dataStatusTitle", "dataStatusCopy", "noticeGrid", "noticeEmpty", "savedGrid", "savedEmpty",
    "resultSummary", "sortSelect", "searchForm", "searchInput", "regionFilters", "typeFilters", "phaseFilters", "watchDialog",
    "watchForm", "watchRegions", "watchTypes", "watchTitle", "watchSummary", "permissionNote", "detailDialog",
    "detailContent", "detailSource", "detailDialogTitle", "sourceDialog", "sourceStatusList", "calendarGrid",
    "calendarEvents", "calendarTitle", "savedCountBadge", "deadlineList", "toast", "installButton", "installDialog",
    "installGuide", "prepareChecklist", "loadMoreButton"
  ].forEach((id) => { els[id] = document.getElementById(id); });
}

function bindEvents() {
  ["openWatchButton", "heroWatchButton", "sideWatchButton"].forEach((id) => document.getElementById(id)?.addEventListener("click", openWatchDialog));
  document.getElementById("heroCalendarButton")?.addEventListener("click", () => setView("calendar", { scroll: true }));
  document.getElementById("sourceButton")?.addEventListener("click", openSourceDialog);
  document.getElementById("footerSourceButton")?.addEventListener("click", openSourceDialog);
  document.getElementById("closeSourceButton")?.addEventListener("click", () => els.sourceDialog.close());
  document.getElementById("closeWatchButton")?.addEventListener("click", () => els.watchDialog.close());
  document.getElementById("closeDetailButton")?.addEventListener("click", () => els.detailDialog.close());
  document.getElementById("closeInstallButton")?.addEventListener("click", () => els.installDialog.close());
  document.getElementById("installButton")?.addEventListener("click", handleInstallClick);

  document.querySelectorAll("[role=tab][data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view, { scroll: true })));
  document.querySelector("[role=tablist]")?.addEventListener("keydown", handleTabKeydown);
  document.querySelectorAll("[data-view-target]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.viewTarget, { scroll: true })));
  document.querySelectorAll("[data-quick-phase]").forEach((button) => button.addEventListener("click", () => {
    state.phase = button.dataset.quickPhase;
    clearConditions();
    state.region = "전체"; state.district="전체";
    state.type = "전체";
    state.visibleCount = 24;
    setView("feed");
    renderFilters();
    renderFeed();
    document.querySelector("#feedView")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  const quickRegion=document.getElementById("quickRegion"),quickDistrict=document.getElementById("quickDistrict");
  quickRegion.addEventListener("change",()=>{state.region=quickRegion.value;state.district="전체";state.visibleCount=24;renderFilters();renderFeed();explorer?.expandForResults();});
  quickDistrict.addEventListener("change",()=>{state.district=quickDistrict.value;state.visibleCount=24;renderFilters();renderFeed();explorer?.expandForResults();});
  document.getElementById("quickBudget").addEventListener("change",e=>{
    const [key,value]=e.target.value.split(":"); if(key==="custom")return;
    state.conditions.minPrice="";state.conditions.maxPrice="";state.conditions.maxAveragePrice="";if(value)state.conditions[key]=Number(value);
    quickApply();
  });
  document.getElementById("quickArea").addEventListener("change",e=>{
    if(e.target.value==="custom")return;const g=Number(e.target.value);
    state.conditions.minArea=g||"";state.conditions.maxArea=g?g+0.999999999:"";quickApply();
  });
  document.getElementById("quickMove").addEventListener("change",e=>{state.conditions.moveInFrom="";state.conditions.moveInBy=e.target.value;quickApply();});
  for(const b of document.querySelectorAll("[data-list-style]"))b.addEventListener("click",()=>{state.listStyle=b.dataset.listStyle;persistJson("bunyanghannun:list-style:v1",state.listStyle);for(const c of document.querySelectorAll("[data-list-style]"))c.setAttribute("aria-pressed",String(c===b));renderFeed();explorer?.expandForResults();});
  els.detailDialog.addEventListener("close",()=>{if(els.detailDialog.open)return;document.getElementById("feedView").dataset.detailOpen="false";if(els.detailDialog.parentNode!==document.body)document.body.insertBefore(els.detailDialog,document.getElementById("sourceDialog"));atlas?.resize();});
  document.getElementById("detailNav").addEventListener("click",e=>{
    const b=e.target.closest("[data-detail-section]");if(!b)return;
    els.detailContent.querySelector('[data-detail-anchor="'+b.dataset.detailSection+'"]')?.scrollIntoView({block:"start",behavior:"smooth"});
  });
  els.detailContent.addEventListener("click",e=>{
    if(e.target.closest('[data-notice-share]'))return shareDiscovery(state.notices.find(n=>n.id===els.detailDialog.dataset.noticeId));
    const b=e.target.closest("[data-add-compare]");if(b){toggleCompare(b.dataset.addCompare);b.textContent=state.compared?.includes(b.dataset.addCompare)?"✓ 비교함 담김":"＋ 비교함 담기";}});
  els.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    state.query = els.searchInput.value.trim();
    state.visibleCount = 24;
    renderFeed();explorer?.expandForResults();
  });
  els.searchInput.addEventListener("input", () => {
    state.query = els.searchInput.value.trim();
    state.visibleCount = 24;
    renderFeed();
  });
  document.getElementById("applyConditions").addEventListener("click", applyConditions);
  document.getElementById("conditionFilters").addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.tagName === "INPUT") { event.preventDefault(); applyConditions(); }
  });
  els.sortSelect.addEventListener("change", () => { state.sort = els.sortSelect.value; state.visibleCount = 24; renderFeed(); });
  els.loadMoreButton.addEventListener("click", () => { state.visibleCount += 24; renderFeed(); });
  document.getElementById("resetFiltersButton")?.addEventListener("click", resetFilters);
  document.getElementById("emptyResetButton")?.addEventListener("click", resetFilters);

  document.getElementById("compareChoices").addEventListener("change", event=>{
    const input=event.target.closest("[data-compare-id]");if(!input||state.sharedCompare)return;
    const selected=new Set(state.compared||[]);
    if(input.checked&&selected.size>=COMPARE_LIMIT){input.checked=false;showToast("비교는 최대 4개 단지까지 가능합니다.");return;}
    if(input.checked)selected.add(input.dataset.compareId);else selected.delete(input.dataset.compareId);
    state.compared=[...selected];persistJson(STORAGE.compared,state.compared);renderFeed();renderSaved();
    [...document.querySelectorAll("[data-compare-id]")].find(e=>e.dataset.compareId===input.dataset.compareId)?.focus();
  });
  document.getElementById("compareArea").addEventListener("change",e=>{state.compareArea=e.target.value;state.compareYear="";state.compareBand="";renderComparison();document.getElementById("compareArea").focus();});
  document.getElementById("compareRadius").addEventListener("change",e=>{state.compareRadius=e.target.value;renderComparison();document.getElementById("compareRadius").focus();});
  for(const key of ["compareYear","compareBand"])document.getElementById(key).addEventListener("change",e=>{state[key]=e.target.value;renderComparison();document.getElementById(key).focus();});
  document.getElementById("shareCompare").addEventListener("click",shareComparison);
  document.getElementById("exitSharedCompare").addEventListener("click",()=>{
    state.sharedCompare=null;state.compareArea="";state.compareRadius="3";state.compareYear="";state.compareBand="";
    const url=new URL(location.href);url.searchParams.delete("compare");url.searchParams.delete("compareArea");url.searchParams.delete("compareRadius");url.searchParams.delete("compareYear");url.searchParams.delete("compareBand");history.replaceState(history.state,"",url);
    renderSaved();
  });
  document.getElementById("saveCompareImage").addEventListener("click",()=>exportCompareImage(false));
  document.getElementById("shareCompareImage").addEventListener("click",()=>exportCompareImage(true));
  document.getElementById("compareTable").addEventListener("click", event=>{
    const button=event.target.closest("[data-compare-open]");if(button)openDetail(button.dataset.compareOpen);
  });
  [els.noticeGrid, els.savedGrid].forEach((grid) => grid.addEventListener("click", handleNoticeGridClick));
  els.deadlineList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-notice-id]");
    if (button) openDetail(button.dataset.noticeId);
  });
  els.calendarEvents.addEventListener("click", (event) => {
    const button = event.target.closest("[data-notice-id]");
    if (button) openDetail(button.dataset.noticeId);
  });
  document.getElementById("prevMonth")?.addEventListener("click", () => shiftMonth(-1));
  document.getElementById("nextMonth")?.addEventListener("click", () => shiftMonth(1));

  els.watchForm.addEventListener("submit", handleWatchSubmit);
  document.getElementById("disableWatchButton")?.addEventListener("click", disableWatch);
  els.prepareChecklist.addEventListener("change", persistChecklist);
  window.addEventListener("popstate", () => {
    const wasShared=Boolean(state.sharedCompare);
    state.sharedCompare=comparisonFromUrl(location.href);
    if(state.sharedCompare||wasShared){
      state.compareArea=state.sharedCompare?.area||"";
      state.compareRadius=state.sharedCompare?.radius||"3";
      state.compareYear=state.sharedCompare?.year||"";
      state.compareBand=state.sharedCompare?.band||"";
    }
    const nextView=new URLSearchParams(location.search).get("view")||(state.sharedCompare?"saved":"feed");
    // A detail-only history entry must not rebuild the underlying feed.
    if(nextView===state.view&&!wasShared&&!state.sharedCompare)return;
    setView(nextView,{history:false});
  });
}

function watchNoticeUpdates(){
  let checked=Date.now(),day=todayKey(),pending=false;
  const refresh=async()=>{
    if(document.hidden||pending)return;
    const now=todayKey();
    if(day!==now){
      day=now;
      entityView.refresh();
      document.querySelector("#todayDate").textContent=new Intl.DateTimeFormat("ko-KR",{month:"long",day:"numeric",weekday:"short",timeZone:"Asia/Seoul"}).format(new Date());
    }
    // Never replace a user's trade form, calendar choice or comparison while reading.
    if(Date.now()-checked<600000||els.detailDialog.open||state.view!=='feed')return;
    pending=true;
    checked=Date.now();
    try{
      await loadData(true);
      renderDataStatus();renderFeed();renderSaved();renderDeadlines();
      loadTradeData();loadRadiusData();
    }catch{
      showToast('공고를 갱신하지 못해 이전 자료를 유지합니다.');
    }finally{pending=false}
  };
  document.addEventListener('visibilitychange',refresh);
  window.setInterval(refresh,60000);
}

async function loadData(keepSelection=false) {
  const file = state.demo ? "./data/sample-notices.json" : "./data/notices.json";
  const response = await fetch(`${file}?t=${Date.now()}`, { cache: "no-store", headers: { "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error(`Notice data HTTP ${response.status}`);
  const envelope = await response.json();
  if (!Array.isArray(envelope.notices)) throw new Error("Invalid notice data envelope");
  const next = envelope.notices.filter((notice) => notice?.id && notice?.title && NOTICE_TYPES.includes(notice.type) && !isRentalNotice(notice)).map(sanitiseNotice);
  if(keepSelection&&(els.detailDialog.open||state.view!=='feed'))return;
  const events=buildCalendarEvents(next);
  state.envelope=envelope;
  state.dataLoaded=true;
  state.notices=next;
  state.calendarEvents=events;
  if(keepSelection)return;
  const nearest = state.calendarEvents.find((event) => event.date >= todayKey()) || state.calendarEvents.at(-1);
  if (nearest) {
    const date = parseDate(nearest.date);
    state.calendarMonth = date || new Date();
    state.selectedDate = nearest.date;
  }
}

async function loadTradeData(){
 try{
  const r=await fetch("./data/trades.json?t="+Date.now(),{cache:"no-store"});
  if(!r.ok)return;
  attachTrades(state.notices,await r.json(),todayKey());
  renderFeed();
  if(els.detailDialog.open){const n=state.notices.find(n=>n.id===els.detailDialog.dataset.noticeId),g=els.detailContent.querySelector("#tradeGroup");if(n&&g)renderTrade(n,g.value);}
 }catch{} // Independent data is optional; notice list must remain usable.
}
async function loadRadiusData(){
 try{
  const r=await fetch("./data/trade-radius.json?t="+Date.now(),{cache:"no-store"});
  if(!r.ok)return;attachRadiusTrades(state.notices,await r.json(),todayKey());renderComparison();
  if(els.detailDialog.open){const n=state.notices.find(n=>n.id===els.detailDialog.dataset.noticeId);if(n)renderRadius(n);}
 }catch{} // Independent optional data.
}
function renderAll() {
  renderDataStatus();
  renderFilters();
  renderSummary();
  renderFeed();
  renderSaved();
  renderWatchSummary();
  renderDeadlines();
  renderCalendar();
  renderSourceStatus();
}

function renderDataStatus() {
  const status = state.envelope.status;
  const count = state.notices.length;
  els.dataBanner.className = "data-banner";
  if (state.demo) {
    els.dataBanner.classList.add("warning");
    els.dataStatusTitle.textContent = "화면 검증용 데모 데이터";
    els.dataStatusCopy.textContent = "실제 공고가 아니며 기능·디자인 확인에만 사용합니다.";
    return;
  }
  if (status === "ready") {
    const age = dataAgeHours(state.envelope.generatedAt);
    if (age !== null && age >= 24) {
      els.dataBanner.classList.add("warning");
      els.dataStatusTitle.textContent = `공식 공고 ${count.toLocaleString("ko-KR")}건 · 갱신 지연`;
      els.dataStatusCopy.textContent = `${relativeDataAge(age)} 마지막 확인 · 신청 전 기관 원문을 확인하세요.`;
      return;
    }
    els.dataStatusTitle.textContent = `공식 공고 ${count.toLocaleString("ko-KR")}건 확인`;
    els.dataStatusCopy.textContent = age === null ? "갱신 기준 확인 중" : `${relativeDataAge(age)} 갱신`;
    return;
  }
  if (status === "partial") {
    els.dataBanner.classList.add("warning");
    els.dataStatusTitle.textContent = `일부 공식 공고 ${count.toLocaleString("ko-KR")}건 확인`;
    els.dataStatusCopy.textContent = "연결되지 않은 기관은 출처 상태에서 확인하세요.";
    return;
  }
  if (status === "awaiting_credentials") {
    els.dataBanner.classList.add("warning");
    els.dataStatusTitle.textContent = "공식 데이터 연결 준비 중";
    els.dataStatusCopy.textContent = "공공데이터 인증키 연결 전이며 오래된 공고를 최신처럼 표시하지 않습니다.";
    return;
  }
  els.dataBanner.classList.add("error");
  els.dataStatusTitle.textContent = "공식 공고를 불러오지 못했어요";
  els.dataStatusCopy.textContent = "인터넷 연결 후 다시 열어 주세요. 오프라인에서는 공식 공고·실거래·지도 정보를 확인할 수 없습니다.";
}

function dataAgeHours(value) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? Math.max(0, (Date.now() - timestamp) / 3_600_000) : null;
}

function relativeDataAge(hours) {
  if (hours < 1) return "1시간 이내";
  if (hours < 24) return `${Math.floor(hours)}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

function renderSummary() {
  const phases = state.notices.reduce((counts, notice) => {
    counts[getNoticePhase(notice).id] = (counts[getNoticePhase(notice).id] || 0) + 1;
    return counts;
  }, {});
  document.getElementById("openCount").textContent = phases.open || 0;
  document.getElementById("upcomingCount").textContent = phases.upcoming || 0;
  document.getElementById("newCount").textContent = phases.announced || 0;
  const matched = state.notices.filter((notice) => matchesWatchProfile(notice, state.watch));
  const firstDeadline = sortNotices(matched.length ? matched : state.notices).find((notice) => notice.applyEnd && notice.applyEnd >= todayKey());
  document.getElementById("todayHeadline").textContent = firstDeadline
    ? `${firstDeadline.region} ${firstDeadline.title}, ${getDday(firstDeadline.applyEnd)} 마감`
    : state.notices.length
      ? "새 분양 단지와 접수 일정을 확인해 보세요"
      : "공식 분양 공고 연결 상태를 확인해 주세요";
  document.getElementById("todayNote").textContent = state.watch.enabled
    ? `${watchLabel(state.watch)} 조건으로 ${matched.length.toLocaleString("ko-KR")}건을 보고 있어요.`
    : "관심단지 조건을 설정하면 맞는 분양부터 보여드려요.";
}

function renderFilters() {
  const availableRegions = [...new Set(state.notices.map((notice) => notice.region).filter(Boolean))];
  const regions = ["전체", ...REGIONS.filter((region) => availableRegions.includes(region)), ...availableRegions.filter((region) => !REGIONS.includes(region))];
  els.regionFilters.innerHTML = regions.map((region) => `<button type="button" class="${state.region === region ? "active" : ""}" aria-pressed="${state.region === region}" data-region="${escapeAttribute(region)}">${escapeHtml(region)}</button>`).join("");
  els.regionFilters.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => { state.region = button.dataset.region; state.district="전체"; state.visibleCount = 24; renderFilters(); renderFeed(); }));
  const quickRegion=document.getElementById("quickRegion"),quickDistrict=document.getElementById("quickDistrict");
  quickRegion.replaceChildren(...regions.map(r=>new Option(r==="전체"?"전국":r,r)));
  if(!regions.includes(state.region)){state.region="전체";state.district="전체";}
  quickRegion.value=state.region;
  const districts=["전체",...new Set(state.notices.filter(n=>state.region==="전체"||n.region===state.region).map(n=>n.district).filter(Boolean))];
  if(!districts.includes(state.district))state.district="전체";
  quickDistrict.replaceChildren(...districts.map(d=>new Option(d==="전체"?"시군구 전체":d,d)));quickDistrict.value=state.district;
  const featuredTypes = ["전체", "민간분양", "공공분양", "무순위", "오피스텔", "임의공급"];
  els.typeFilters.innerHTML = featuredTypes.map((type) => `<button type="button" class="${state.type === type ? "active" : ""}" aria-pressed="${state.type === type}" data-type="${escapeAttribute(type)}">${escapeHtml(type)}</button>`).join("");
  els.typeFilters.querySelectorAll("button").forEach(button=>button.addEventListener("click",()=>{
    if(button.closest('dialog[open]')){
      for(const b of els.typeFilters.querySelectorAll('button')){
        b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));
      }
      return;
    }
    state.type=button.dataset.type;state.visibleCount=24;renderFilters();renderFeed();
  }));
  const phases = [["active", "분양중·예정"], ["open", "접수중"], ["upcoming", "분양예정"], ["announced", "신규단지"], ["closed", "마감단지"], ["all", "전체"]];
  const phaseCounts=state.notices.reduce((out,n)=>{const k=getNoticePhase(n).id;out[k]=(out[k]||0)+1;return out;},{});
  document.getElementById("phaseBrief").replaceChildren(...phases.slice(1,4).map(([value,label])=>{const b=document.createElement("button");b.type="button";b.textContent=label+" "+(phaseCounts[value]||0)+"건";b.setAttribute("aria-pressed",String(state.phase===value));b.onclick=()=>{state.phase=value;state.visibleCount=24;renderFilters();renderFeed();explorer?.expandForResults();};return b;}));
  els.phaseFilters.innerHTML = phases.map(([value, label]) => `<button type="button" class="${state.phase === value ? "active" : ""}" aria-pressed="${state.phase === value}" data-phase="${value}">${label}</button>`).join("");
  els.phaseFilters.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => { state.phase = button.dataset.phase; state.visibleCount = 24; renderFilters(); renderFeed(); }));
}

function openMapDetail(id) {
  // A marker can belong to a later page. Load through that row so the
  // workspace can reveal it in the user's sort order, without pinning it.
  if(![...els.noticeGrid.querySelectorAll("[data-card-id]")].some(card=>card.dataset.cardId===id)){
    renderFeed({revealId:id});
  }
  openDetail(id);
}

function renderFeed({revealId}={}) {
  common?.ui.setExtraConditionsActive(Boolean(state.query.trim() || state.phase!=="active" || [state.region,state.district,state.type].some(v=>v&&v!=="전체") || Object.values(state.conditions).some(Boolean)));
  const matches = sortNotices(filterNotices(state.notices, {
    region: state.region, district:state.district,
    type: state.type,
    phase: state.phase,
    query: state.query, ...state.conditions
  }).filter(n=>(!state.conditions.minPrice||(!n.priceUnitIssue&&Number(n.minPriceTenThousand)>=state.conditions.minPrice))&&
    (!state.conditions.moveInFrom||normaliseMoveIn(n.moveIn)>=state.conditions.moveInFrom)), state.sort);
  atlas ??= createAtlas(openMapDetail, renderFeed, state.saved, showToast, toggleCompare, id=>!!state.compared?.includes(id));
  const saved=common?.ui.root.dataset.workspace==="saved";
  const compared=cardView.update(selectedNotices(),state.view==='feed'&&saved&&savedKind==='compared');
  const scoped=saved?(savedKind==='compared'?compared:state.notices.filter(n=>state.saved.has(n.id))):matches;
  const filtered = atlas.update(scoped, JSON.stringify([state.query,state.type,state.phase,state.region,state.conditions,state.district]));
  if(revealId)state.visibleCount=Math.max(state.visibleCount,filtered.findIndex(n=>n.id===revealId)+1);
  const visible = filtered.slice(0, state.visibleCount);
  els.noticeGrid.dataset.density=state.listStyle;
  els.noticeGrid.classList.toggle("table-mode",state.listStyle==="table");
  // Geocoding, history and trade responses can rebuild the same list in
  // succession. Preserve only the focused row until the last sync commits.
  const active=document.activeElement;
  if(els.noticeGrid.contains(active)&&active.matches('.hn-row'))pendingRowFocus=active.dataset.id;
  else if(active!==document.body)pendingRowFocus=null;
  els.noticeGrid.innerHTML = state.listStyle==="table"?renderNoticeTable(visible):visible.map(renderNoticeCard).join("");
  if(els.detailDialog.open){const id=els.detailDialog.dataset.noticeId;[...els.noticeGrid.querySelectorAll("[data-card-id]")].find(c=>c.dataset.cardId===id)?.classList.add("selected-card");}
  publicLists?.update(visible);
  if(state.dataLoaded)publicLists?.receive(state.notices);
  common?.sync(visible,els.detailDialog.open&&state.view==='feed'?els.detailDialog.dataset.noticeId:null);
  if(state.listStyle!=='table')entityView?.render(visible,els.noticeGrid.querySelectorAll('.notice-card'));
  renderQuickConditions();renderTray();
  document.querySelector('#advancedFilters').closest('dialog').querySelector('.hn-filter-done').textContent=filtered.length.toLocaleString('ko-KR')+'건 결과 보기';
  els.noticeEmpty.hidden = filtered.length > 0;
  els.loadMoreButton.hidden = visible.length >= filtered.length;
  els.loadMoreButton.textContent = `분양 단지 더 보기 (${(filtered.length - visible.length).toLocaleString("ko-KR")}개 남음)`;
  els.resultSummary.textContent = `${filtered.length.toLocaleString("ko-KR")}개 분양 단지${visible.length < filtered.length ? ` · ${visible.length.toLocaleString("ko-KR")}개 표시` : ""}${state.phase !== "all" ? ` · ${phaseLabel(state.phase)}` : ""}`;
  syncBrowseUrl();
}

function renderSaved() {
  const saved = sortNotices(state.notices.filter((notice) => state.saved.has(notice.id)));
  els.savedGrid.innerHTML = saved.map(renderNoticeCard).join("");
  entityView?.renderSaved(saved,els.savedGrid.querySelectorAll(".notice-card"));
  els.savedGrid.hidden=Boolean(state.sharedCompare);
  els.savedEmpty.hidden = Boolean(state.sharedCompare)||saved.length > 0;
  els.savedCountBadge.textContent = String(saved.length);
  renderComparison(saved);
}
function renderComparison(saved=sortNotices(state.notices.filter(n=>state.saved.has(n.id)))){
  const panel=document.getElementById("comparisonPanel"),choices=document.getElementById("compareChoices"),table=document.getElementById("compareTable");
  const shared=state.sharedCompare,shareButton=document.getElementById("shareCompare"),status=document.getElementById("sharedCompareStatus");
  const visibleIds=choiceView.update(state.compared,!shared&&state.view==='saved');
  panel.hidden=!shared&&!saved.length&&!visibleIds.length;shareButton.disabled=true;
  for(const id of ["saveCompareImage","shareCompareImage"])document.getElementById(id).disabled=true;
  document.getElementById("compareShareFallback").hidden=true;
  document.getElementById("exitSharedCompare").hidden=!shared;status.hidden=!shared;
  if(!state.dataLoaded)return;
  // Comparison membership is independent. Keep missing IDs until explicitly removed.
  const selected=shared?shared.ids.map(id=>state.notices.find(n=>n.id===id)).filter(Boolean):selectedNotices();
  const candidates=[...saved];
  if(!shared)for(const id of visibleIds){
    if(!state.saved.has(id)||!saved.some(n=>n.id===id)){
      candidates.push(state.notices.find(n=>n.id===id)||{id,title:'현재 공고에서 확인할 수 없는 단지 ('+id+')'});
    }
  }
  if(shared)status.textContent="공유받은 비교표 · 최신 공고 기준 · 내 관심 단지는 변경되지 않습니다."+ (selected.length<shared.ids.length?" · "+(shared.ids.length-selected.length)+"건은 현재 공고에서 미확인":"");
  shareButton.disabled=!selected.length;
  for(const id of ["saveCompareImage","shareCompareImage"])document.getElementById(id).disabled=!selected.length;
  shareButton.dataset.ids=JSON.stringify(selected.map(n=>n.id));
  const areaControl=document.getElementById("compareArea"),groups=sameAreaGroups(selected);
  if(!groups.includes(Number(state.compareArea)))state.compareArea="";
  areaControl.innerHTML='<option value="">전체 주택형</option>'+groups.map(g=>'<option value="'+g+'">전용 '+g+'㎡급</option>').join("");
  areaControl.value=state.compareArea;areaControl.disabled=!groups.length;
  const radiusControl=document.getElementById("compareRadius");radiusControl.value=state.compareRadius;radiusControl.disabled=!state.compareArea;
  const yc=document.getElementById("compareYear"),bc=document.getElementById("compareBand");yc.disabled=bc.disabled=true;
  choices.innerHTML=shared?"":candidates.map(n=>`<label class="compare-choice"><input type="checkbox" data-compare-id="${escapeAttribute(n.id)}" ${state.compared.includes(n.id)?"checked":""}> <span>${escapeHtml(n.title)}</span></label>`).join("");
  document.getElementById("compareCount").textContent=(shared?selected.length:state.compared.length)+"/4개 선택";renderTray();
  if(!selected.length){table.innerHTML='<p class="detail-caution">비교할 관심 단지를 선택하세요.</p>';return;}
  const values=selected.map(n=>({n,price:unitPriceSummary(n)}));
  const differences=state.compareArea?sameAreaPriceDifferences(selected,state.compareArea):new Map();
  const fields=state.compareArea?[["동일 전용면적급 분양가",v=>{const rows=comparableModels(v.n).filter(m=>m.group===Number(state.compareArea));return rows.length?rows.map(m=>m.housingType+" · "+m.area+"㎡ · "+formatPrice(m.price)+" ("+m.basis+")").join(" / "):"해당 주택형 없음";}],["동일 가격 기준 최저액 대비",v=>{const rows=differences.get(v.n.id)||[];return rows.length?rows.map(r=>r.housingType+" · "+(r.difference? "+"+formatPrice(r.difference):"기준 최저액")).join(" / "):"동일 가격 기준 비교 대상 없음";}],["전용 기준 평당가",v=>modelRates(v.n,state.compareArea,"exclusive")],["공급 기준 평당가",v=>modelRates(v.n,state.compareArea,"supply")],["가격 기준",v=>priceLabel(v.n)]]:[
    ["분양가",v=>formatPriceRange(v.n)],["가격 기준",v=>priceLabel(v.n)],
    ["전용면적",v=>formatAreaRange(v.n)],["공급면적",v=>formatAreaRange({minAreaSquareMeter:v.n.minSupplyAreaSquareMeter,maxAreaSquareMeter:v.n.maxSupplyAreaSquareMeter})],
    ["전용 기준 평당가",v=>formatUnitPrice(v.price.exclusive)],["공급 기준 평당가",v=>formatUnitPrice(v.price.supply)],
    ["평당가 산출 기준",v=>v.price.basis||"산출 근거 미확인"],
    ["월 토지임대료",v=>v.n.minMonthlyLandRentWon?formatWonRange(v.n.minMonthlyLandRentWon,v.n.maxMonthlyLandRentWon):"—"],
    ["입주 예정",v=>formatMoveIn(v.n.moveIn)],["접수 기간",v=>formatDateRange(v.n.applyStart,v.n.applyEnd)],["면적 검증",v=>areaVerification(v.n).label]
  ];
  if(state.compareArea){
    const radiusRows=selected.map(n=>[n.id,radiusComparison(n,state.compareArea,state.compareRadius)]);
    const radiusMap=new Map(radiusRows),read=get=>v=>{const r=radiusMap.get(v.n.id);return r?get(r):"해당 면적급·반경 실거래 미확인";};
    const html=get=>v=>{const r=radiusMap.get(v.n.id);return r?get(r):"해당 면적급·반경 실거래 미확인";};
    const years=[...new Set(radiusRows.flatMap(([,r])=>r?.trade.priceCells?.map(c=>c.year)||[]))].sort((a,b)=>b-a);
    if(years.length&&!years.includes(+state.compareYear))state.compareYear="";
    if(+state.compareBand>+state.compareRadius)state.compareBand="";
    fillAnalysisOptions(yc,bc,years,state.compareRadius,state.compareYear,state.compareBand,radiusRows.some(([,r])=>!!r?.trade.priceCells));
    const analyses=new Map(radiusRows.filter(([,r])=>r).map(([,r])=>[r,priceAnalysis(r.trade,r.models,state.compareYear,state.compareBand,state.compareRadius)]));
    const scale=Math.max(1,...radiusRows.flatMap(([,r])=>[...(analyses.get(r)?.distanceBands||[]),...(r?.trade.buildYears||[])].map(x=>x.medianPrice||0)));
    fields.push(
      ["주변 실거래 중앙값 ("+state.compareRadius+"km)",read(r=>medianText(r.trade))],
      ["분양가 − 실거래 중앙값",read(r=>r.models.map(m=>m.housingType+" · "+signedDifference(m)).join(" / "))],
      ["실거래 가격 분포 (25·75백분위)",html(r=>!analyses.get(r)&&(state.compareYear||state.compareBand)?'<p class="analysis-muted">선택 조건 자료 미확인</p>':distributionView(analyses.get(r)||r.trade,analyses.get(r),state.compareYear,state.compareBand)),true],
      ["주택형별 분양가 백분위",html(r=>percentileView(analyses.get(r))),true],
      ["준공연도별 실거래 중앙값",html(r=>yearView(r.trade,scale)),true],
      ["거리 구간별 실거래 중앙값",html(r=>!analyses.get(r)&&(state.compareYear||state.compareBand)?'<p class="analysis-muted">선택 조건 자료 미확인</p>':distanceView(analyses.get(r)||r.trade,scale,state.compareBand)),true],
      ["데이터 신뢰도 안내",html(r=>reliabilityView(r.trade,r.snapshot)),true],
      ["확인 표본 / 필지",read(r=>sampleText(r.trade))],
      ["표본 직선거리",read(r=>distanceText(r.trade))],
      ["최근 3개월 계약월 추이",read(r=>r.trade.trend.slice(-3).map(x=>monthLabel(x.month)+" "+(x.medianPrice===null?"—":formatPrice(x.medianPrice))+" ("+x.count+"건)").join(" / "))],
      ["해당 시군구 수집 완전성",read(r=>coverageText(r.snapshot.districtCoverage))],
      ["전체 대상지역 수집 완전성",read(r=>coverageText(r.snapshot.coverage))],
      ["기준 단지 좌표 검증",read(r=>coordinateLabel(r.snapshot.originVerification))],
      ["표본 좌표 검증 (거래건)",read(r=>verificationText(r.trade))],
      ["공식 자료 조회일",read(r=>r.snapshot.generatedAt)]
    );
  }else fields.push(["주변 실거래 비교",()=> "같은 전용면적급을 선택하면 중앙값·차액·표본·좌표 근거를 표시합니다."]);
  table.innerHTML=`${state.compareArea?'<p class="analysis-muted compare-analysis-note">건축연도·거리 필터는 분포와 백분위에 적용됩니다. 거리 비교는 선택 건축연도의 모든 거리 구간, 나머지 요약·검증·추이는 반경 전체 기준입니다. 막대는 비교 단지 공통 가격 축(분포는 단지별 건수 축).</p>':""}<table class="compare-table"><caption class="sr-only">관심 단지 면적·분양가 비교표</caption><thead><tr><th scope="col">항목</th>${values.map(({n},i)=>`<th scope="col"><span class="compare-rank">${i+1}</span><button type="button" data-compare-open="${escapeAttribute(n.id)}">${escapeHtml(n.title)}</button></th>`).join("")}</tr></thead><tbody>${fields.map(([label,get,markup])=>`<tr><th scope="row">${escapeHtml(label)}</th>${values.map(v=>`<td>${markup?get(v):escapeHtml(get(v))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  if(values.length>1){
    const rows=[...table.querySelectorAll("tbody tr")];
    const different=rows.filter(row=>{
      const cells=[...row.querySelectorAll("td")];
      const diff=new Set(cells.map(c=>c.textContent.trim())).size>1;
      row.dataset.diff=String(diff);
      return diff;
    });
    const button=document.createElement("button");
    button.type="button";button.className="compare-differences";
    function show(only){
      button.setAttribute("aria-pressed",String(only));
      button.textContent=only?"전체 보기":"차이만 보기 ("+different.length+")";
      for(const row of rows)row.hidden=only&&row.dataset.diff==="false";
    }
    button.disabled=!different.length;
    button.onclick=()=>show(button.getAttribute("aria-pressed")!=="true");
    show(false);table.prepend(button);
  }
}

async function shareComparison(){
 const b=document.getElementById("shareCompare");if(b.disabled)return;
 const ids=JSON.parse(b.dataset.ids||"[]"),url=comparisonUrl(location.href,ids,state.compareArea,state.compareRadius,state.compareYear,state.compareBand);
 const names=[...document.querySelectorAll("#compareTable [data-compare-open]")].map(el=>el.textContent.trim());
 openLinkActions(document,{title:["분양한눈 비교표",...names].join(" · "),url:String(url)});
}
async function exportCompareImage(share){
 if(document.getElementById("saveCompareImage").disabled)return;
 try{
  const rows=[...document.querySelectorAll("#compareTable tr")].map(r=>[...r.querySelectorAll("th,td")].map(c=>c.textContent.trim()));
  const blob=comparisonImage(rows,{area:state.compareArea,date:todayKey(),note:"공식 공고 기준. 전용면적급은 소수점 이하를 버린 ㎡ 단위입니다. 청약홈 최고 공급금액과 LH 평균분양가격을 구분합니다. 토지임대료·옵션·취득비용 제외. 실거래가는 위치 확인 표본으로 전체 시장을 대표하지 않습니다. 공식 원문과 최신 일정 확인: 분양한눈"});
  const filename="분양한눈-비교표-"+todayKey()+".png",file=new File([blob],filename,{type:"image/png"});
  if(share&&navigator.share&&navigator.canShare?.({files:[file]})){
   try{await navigator.share({files:[file],title:"분양한눈 비교표"});return;}catch(e){if(e.name==="AbortError")return;}
  }
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  showToast(share?"이미지 직접 공유가 지원되지 않아 PNG를 저장했어요.":"비교표 이미지를 저장했어요.");
 }catch{showToast("이미지를 만들 수 없어요. 비교표 링크 공유를 이용해주세요.");}
}
function modelRates(n,group,key){const rows=comparableModels(n).filter(m=>m.group===Number(group)&&m[key]!=null);return rows.length?rows.map(m=>m.housingType+" · "+Math.round(m[key]).toLocaleString("ko-KR")+"만원/평").join(" / "):"산출 불가";}

function renderNoticeCard(notice) {
  const phase = getNoticePhase(notice);
  const date = notice.applyEnd || notice.applyStart || notice.publishedAt;
  const saved = state.saved.has(notice.id);
  const tags = (notice.tags || []).slice(0, 3);
  return `
    <article class="notice-card ${notice.stale ? "stale" : ""}" data-card-id="${escapeAttribute(notice.id)}">
      <button class="notice-open" type="button" data-open-notice="${escapeAttribute(notice.id)}" aria-label="${escapeAttribute(notice.title)} 상세 보기">
        <span class="card-topline">
          <span class="card-badges"><span class="badge phase ${phase.tone}">${escapeHtml(phase.label)}</span><span class="badge source">${escapeHtml(notice.sourceName || "공식기관")}</span>${notice.supersededBy ? '<span class="badge">이전 공고</span>' : ""}</span>
          <span class="dday">${escapeHtml(getDday(date))}</span>
        </span>
        <h3>${escapeHtml(notice.title)}</h3>
        <p class="card-location">${escapeHtml([notice.region, notice.district, notice.type].filter(Boolean).join(" · "))}</p>
        <span class="card-schedule">
          <span class="schedule-cell"><small>접수 기간</small><strong>${escapeHtml(formatDateRange(notice.applyStart, notice.applyEnd))}</strong></span>
          <span class="schedule-cell"><small>${priceLabel(notice)}</small><strong>${escapeHtml(formatPriceRange(notice))}</strong></span>
        </span>
        ${UNIT_SORT_MODES[state.sort]?'<p class="card-location">'+(UNIT_SORT_MODES[state.sort].area==="supply"?"공급":"전용")+' 기준 최저 평당가: '+(unitSortValue(notice,state.sort)==null?"산출 불가":Math.round(unitSortValue(notice,state.sort)).toLocaleString("ko-KR")+"만원/평")+'</p>':""}
        <span class="card-area-grid"><span><small>전용면적</small><b>${escapeHtml(formatAreaRange(notice))}</b></span><span><small>공급면적</small><b>${escapeHtml(formatAreaRange({minAreaSquareMeter:notice.minSupplyAreaSquareMeter,maxAreaSquareMeter:notice.maxSupplyAreaSquareMeter}))}</b></span><span><small>입주 예정</small><b>${escapeHtml(formatMoveIn(notice.moveIn))}</b></span></span>
        <span class="tag-row">${tags.map((tag) => `<span>#${escapeHtml(tag)}</span>`).join("")}</span>
      </button>
      <footer class="card-footer"><span>${notice.totalUnits ? `${Number(notice.totalUnits).toLocaleString("ko-KR")}세대` : escapeHtml(notice.provider || "공식 분양")} · 전용 ${formatAreaRange(notice)} <small class="area-status ${areaVerification(notice).tone}">${escapeHtml(areaVerification(notice).label)}</small></span>${(notice.sites?.length || areaOf(notice)) ? `<button class="locate" data-locate="${escapeAttribute(notice.id)}">${notice.sites?.length?"지도 보기":"권역 보기"}</button>` : notice.sites?.length ? "" : '<small>좌표 미확인</small>'}<button class="compare-add" type="button" data-add-compare="${escapeAttribute(notice.id)}" aria-pressed="${!!state.compared?.includes(notice.id)}">${state.compared?.includes(notice.id)?"✓ 비교":"＋ 비교"}</button><button class="save-button ${saved ? "saved" : ""}" type="button" data-save-notice="${escapeAttribute(notice.id)}" aria-label="${saved ? "즐겨찾기 해제" : "즐겨찾기 추가"}" aria-pressed="${saved}">${saved ? "♥" : "♡"}</button></footer>
    </article>`;
}

function renderNoticeTable(rows){
 if(!rows.length)return "";
 return `<table class="notice-table"><thead><tr><th scope="col">단지 · 상태</th><th scope="col">분양가 · 면적</th><th scope="col">입주 · 비교</th></tr></thead><tbody>${rows.map(n=>{const id=escapeAttribute(n.id),checked=!!state.compared?.includes(n.id),saved=state.saved.has(n.id);return `<tr data-card-id="${id}"><td><button type="button" class="notice-open" data-open-notice="${id}">${escapeHtml(n.title)}</button><small>${escapeHtml([n.region,n.district,n.sourceName,getNoticePhase(n).label].filter(Boolean).join(" · "))}</small><small>${escapeHtml(formatDateRange(n.applyStart,n.applyEnd))}</small></td><td><small>${escapeHtml(priceLabel(n))}</small><b>${escapeHtml(formatPriceRange(n))}</b><small>전용 ${escapeHtml(formatAreaRange(n))} · 공급 ${escapeHtml(formatAreaRange({minAreaSquareMeter:n.minSupplyAreaSquareMeter,maxAreaSquareMeter:n.maxSupplyAreaSquareMeter}))}</small></td><td><small>${escapeHtml(formatMoveIn(n.moveIn))}</small><button type="button" class="compare-add" data-add-compare="${id}" aria-pressed="${checked}">${checked?"✓ 비교":"＋ 비교"}</button><button type="button" class="save-button" data-save-notice="${id}" aria-pressed="${saved}" aria-label="${saved?"즐겨찾기 해제":"즐겨찾기 추가"}">${saved?"♥":"♡"}</button></td></tr>`;}).join("")}</tbody></table>`;
}

function handleNoticeGridClick(event) {
  const compare=event.target.closest("[data-add-compare]");
  if(compare){document.querySelector('#mapSheet:not([hidden]) button')?.click();toggleCompare(compare.dataset.addCompare);return;}
  const locate = event.target.closest("[data-locate]");
  if (locate) {
    if (state.view !== "feed") { resetFilters(); state.phase = "all"; renderFilters(); renderFeed(); }
    setView("feed");
    atlas.locate(locate.dataset.locate);
    return;
  }
  const save = event.target.closest("[data-save-notice]");
  if (save) {
    toggleSaved(save.dataset.saveNotice);
    return;
  }
  const open = event.target.closest("[data-open-notice]");
  if (open && !open.classList.contains("hn-row")) {
    const id=open.dataset.openNotice;
    openDetail(id);
    if(state.view==="feed")atlas?.selectCard(id);
  }
}

function quickApply(){state.visibleCount=24;renderConditionInputs();renderFeed();explorer?.expandForResults();}
function renderQuickConditions(){
 const c=state.conditions,b=document.getElementById("quickBudget"),a=document.getElementById("quickArea"),m=document.getElementById("quickMove");
 for(const control of [b,a])control.querySelector('option[value="custom"]')?.remove();
 const budget=c.maxPrice?"maxPrice:"+c.maxPrice:c.maxAveragePrice?"maxAveragePrice:"+c.maxAveragePrice:"";
 if(budget&&![...b.options].some(o=>o.value===budget)){b.add(new Option("직접 입력","custom"));b.value="custom";}else b.value=budget;
 const group=c.minArea&&c.maxArea&&Math.abs(c.maxArea-(Number(c.minArea)+.999999999))<.000001?String(c.minArea):"";
 if((c.minArea||c.maxArea)&&(!group||![...a.options].some(o=>o.value===group))){a.add(new Option("직접 입력","custom"));a.value="custom";}else a.value=group;
 const months=[...new Set([...state.notices.map(n=>normaliseMoveIn(n.moveIn)),c.moveInBy].filter(Boolean))].sort();
 if(m.dataset.months!==months.join(",")){m.dataset.months=months.join(",");m.replaceChildren(new Option("입주 전체",""),...months.map(v=>new Option(v+"까지",v)));}
 m.value=c.moveInBy||"";
 const tags=[];
 function add(label,clear){if(label)tags.push([label,clear])}
 add(state.query,()=>{state.query=els.searchInput.value=''});
 if(state.region!=='전체')add(state.region,()=>state.region=state.district='전체');
 if(state.district!=='전체')add(state.district,()=>state.district='전체');
 if(state.type!=='전체')add(state.type,()=>state.type='전체');
 if(state.phase!=='active')add(phaseLabel(state.phase),()=>state.phase='active');
 if(c.minPrice)add(formatPrice(c.minPrice)+' 이상',()=>c.minPrice='');
 if(c.maxPrice)add(formatPrice(c.maxPrice)+' 이하',()=>c.maxPrice='');
 if(c.maxAveragePrice)add('LH 평균 '+formatPrice(c.maxAveragePrice)+' 이하',()=>c.maxAveragePrice='');
 if(c.minArea||c.maxArea)add(group?group+'㎡급':(c.minArea||'')+'~'+(c.maxArea?Math.floor(c.maxArea):'')+'㎡',()=>c.minArea=c.maxArea='');
 if(c.moveInFrom||c.moveInBy)add((c.moveInFrom||'')+'~'+(c.moveInBy||''),()=>c.moveInFrom=c.moveInBy='');
 const host=document.getElementById('activeConditions');
 host.replaceChildren(...tags.map(([label,clear])=>{
   const btn=document.createElement('button');btn.type='button';btn.textContent=label+' ×';btn.setAttribute('aria-label',label+' 조건 삭제');
   btn.onclick=()=>{atlas?.preserveCamera();clear();renderFilters();quickApply()};return btn;
 }));
 host.hidden=!tags.length;
 const toggle=document.getElementById('toggleAdvanced');
 toggle.dataset.count=tags.length||'';
 toggle.closest('.quick-selects').dataset.regional=String(state.region!=='전체');
 for(const menu of document.querySelectorAll('[data-mirror]')){
   const source=document.getElementById(menu.dataset.mirror);menu.innerHTML=source.innerHTML;menu.value=source.value;menu.setAttribute('aria-label',source.getAttribute('aria-label'));
 }
 for(const button of document.querySelectorAll('.sale-presets button'))button.sync();
}
function renderTray(){
 const ids=state.compared,selected=selectedNotices();
 for(const b of document.querySelectorAll("[data-compare-notice]")){
   const active=ids.includes(b.dataset.compareNotice);
   b.setAttribute("aria-pressed",String(active));
   b.textContent=active?"✓ 담김":"＋ 담기";
   const notice=state.notices.find(n=>n.id===b.dataset.compareNotice);
   if(notice)b.setAttribute("aria-label",notice.title+(active?" 비교함에서 빼기":" 비교함 담기"));
 }
 document.getElementById("compareNav").textContent="비교함"+(selected.length?" "+selected.length:"");
 explorer?.updateTray(state.sharedCompare?[]:selected.map(n=>({id:n.id,name:n.title})));
}
function openComparison(){setView("saved",{scroll:true});document.getElementById("comparisonPanel").scrollIntoView({block:"start"});}
function toggleCompare(id){
 if(state.sharedCompare){showToast("내 관심 단지 보기로 돌아가 비교함을 변경하세요.");return;}
 if(!state.notices.some(n=>n.id===id))return;
 const ids=new Set(state.compared);
 if(!toggleCollectionId(ids,id,COMPARE_LIMIT)){showToast("비교는 최대 4개 단지까지 가능합니다.");return;}
 state.compared=[...ids];
 persistJson(STORAGE.compared,state.compared);
 showToast(ids.has(id)?"비교함에 담았습니다.":"비교 선택을 해제했습니다.");
 renderFeed();renderSaved();
}
function toggleSaved(id) {
  if(state.sharedCompare||!state.notices.some(n=>n.id===id))return;
  toggleCollectionId(state.saved,id);
  persistJson(STORAGE.saved,[...state.saved]);
  showToast(state.saved.has(id)?"즐겨찾기에 저장했어요.":"즐겨찾기에서 뺐어요.");
  renderFeed();renderSaved();
}

function openDetail(id) {
  const notice = state.notices.find((item) => item.id === id);
  if (!notice) return;
  const sameNotice=els.detailDialog.open && els.detailDialog.dataset.noticeId===String(notice.id);
  const scrollPane=()=>els.detailDialog.closest('.hn-content') || (els.detailDialog.parentElement.id==='feedView' ? els.detailDialog : els.detailContent.closest('.detail-shell'));
  const previousTop=sameNotice?scrollPane().scrollTop:0;
  const controls='a[href],button,select,input';
  const focused=sameNotice && els.detailContent.contains(document.activeElement)?document.activeElement:null;
  const controlKey=el=>JSON.stringify([el.tagName,el.id,el.getAttribute('href'),el.dataset]);
  const focusKey=focused && controlKey(focused);
  els.detailDialog.dataset.noticeId=notice.id;
  const phase = getNoticePhase(notice);
  const date = notice.applyEnd || notice.applyStart || notice.publishedAt;
  const unitPrice=unitPriceSummary(notice);
  els.detailSource.textContent = `${notice.sourceName || "공식기관"} · ${notice.region || "전국"}`;
  els.detailDialogTitle.textContent = notice.title;
  els.detailContent.innerHTML = `
    <section data-hn-card class="detail-hero" data-detail-anchor="summary">
      <div class="detail-badges" data-hn-badges><span class="badge phase ${phase.tone}">${escapeHtml(phase.label)}</span><span class="badge">${escapeHtml(notice.type || "공고")}</span>${notice.stale ? '<span class="badge" data-hn-badge="caution">이전 수집본</span>' : ""}${notice.supersededBy ? '<span class="badge" data-hn-badge="caution">후속 정정공고 있음</span>' : ""}</div>
      <h3 class="detail-title">${escapeHtml(notice.title)}</h3>
      <p class="detail-address">${escapeHtml(notice.address || [notice.region, notice.district].filter(Boolean).join(" ") || "주소 원문 확인")}</p>
      ${(notice.sites || []).map(site=>`<a class="address-map" target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(site.representative ? site.name : site.address)}">${site.representative?"단지 대표 위치":"공급 위치"} · ${escapeHtml(site.address)} ↗</a>`).join("<br>")}
      ${notice.address && !notice.sites?.length ? `<a class="address-map" target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(notice.address)}">네이버 지도에서 주소 검색 ↗</a>` : ""}
      <div class="detail-primary-date"><span><small>접수 기간</small><strong>${escapeHtml(formatDateRange(notice.applyStart, notice.applyEnd))}</strong></span><b>${escapeHtml(getDday(date))}</b></div>
    </section>
    <section data-hn-card class="detail-section" data-detail-anchor="schedule"><h3>중요 일정</h3><div class="timeline">
      ${renderTimelineRow("모집공고", notice.publishedAt)}
      ${renderTimelineRow("특별공급", notice.specialStart, notice.specialEnd)}
      ${renderTimelineRow("청약 접수", notice.applyStart, notice.applyEnd)}
      ${renderTimelineRow("당첨자 발표", notice.winnerDate)}
      ${renderTimelineRow("계약", notice.contractStart, notice.contractEnd)}
    </div></section>
    <section data-hn-card class="detail-section" data-detail-anchor="models"><h3>공급 정보</h3><div class="detail-facts">
      ${renderFact("면적 검증 상태", areaVerification(notice).label)}
      ${renderFact("주택 유형", [notice.type, notice.subtype].filter(Boolean).join(" · ") || "원문 확인")}
      ${renderFact("공급 세대", notice.totalUnits ? `${Number(notice.totalUnits).toLocaleString("ko-KR")}세대` : "원문 확인")}
      ${renderFact("전용면적", formatAreaRange(notice))}
      ${notice.models?.length&&notice.models.every(m=>m.buildingSubtotalArea)?renderFact("전용+공용 소계 (오피스텔)",formatAreaRange({minAreaSquareMeter:Math.min(...notice.models.map(m=>m.buildingSubtotalArea)),maxAreaSquareMeter:Math.max(...notice.models.map(m=>m.buildingSubtotalArea))})):renderFact("공급면적", formatAreaRange({minAreaSquareMeter:notice.minSupplyAreaSquareMeter,maxAreaSquareMeter:notice.maxSupplyAreaSquareMeter}))}
      ${renderFact(priceLabel(notice) + " 범위", formatPriceRange(notice))}
      ${renderFact("전용 기준 평당가",formatUnitPrice(unitPrice.exclusive))}
      ${renderFact("공급 기준 평당가",formatUnitPrice(unitPrice.supply))}
      ${unitPrice.basis?renderFact("평당가 산출 기준",unitPrice.basis):""}
      ${notice.minMonthlyLandRentWon ? renderFact("월 토지임대료 (건물가격 별도)", formatWonRange(notice.minMonthlyLandRentWon,notice.maxMonthlyLandRentWon)) : /토지임대부/.test(notice.title) ? renderFact("월 토지임대료","기관 원문 확인") : ""}
      ${notice.minDocumentPriceTenThousand && notice.minAveragePriceTenThousand ? renderFact("공고문 기재 공급가격",formatPriceRange({...notice,minAveragePriceTenThousand:null})) : ""}
      ${renderFact("입주 예정", formatMoveIn(notice.moveIn))}
      ${!notice.moveIn && notice.moveInMonths?.length ? renderFact("공고 기재 입주월 (복수 또는 과거)", notice.moveInMonths.map(formatMoveIn).join(" · ")) : ""}
      ${renderFact("시행·공급", notice.provider || "원문 확인")}
      ${renderFact("문의", notice.contact || "기관 원문 확인")}
    </div></section>
    ${notice.models?.length ? `<section data-hn-card class="detail-section"><h3>${notice.priceBasis === "lh-average" ? "주택형별 평균분양가격" : "주택형별 공급금액"}</h3><div class="detail-facts">${notice.models.map(model => renderFact(model.housingType || "주택형 원문 확인", [
      model.areaVariants?.length ? "신청형 기준 전용 "+model.exclusiveArea+"㎡" : model.exclusiveArea ? "전용 "+model.exclusiveArea+"㎡" : "전용 원문 확인",
      model.applicationHousingType ? "청약 신청형 "+model.applicationHousingType+" (변경 전)" : "",
      model.commonArea ? "주거공용 "+model.commonArea+"㎡"+(model.areaEvidence?.method==="original-api"?" (공급−전용)":"") : "",
      model.buildingCommonArea ? "공용 "+model.buildingCommonArea+"㎡" : "",
      model.areaVariants?.length ? "공급 "+Math.min(...model.areaVariants.map(v=>v.supplyArea))+"~"+Math.max(...model.areaVariants.map(v=>v.supplyArea))+"㎡ (세부 타입별)" : model.buildingSubtotalArea ? "전용+공용 소계 "+model.buildingSubtotalArea+"㎡" : model.supplyArea ? "공급 "+model.supplyArea+"㎡" : "공급 원문 확인",
      model.contractArea ? "계약 "+model.contractArea+"㎡" : "",
      formatPrice(notice.priceBasis === "lh-average" ? model.averagePriceTenThousand : model.priceTenThousand)
    ].filter(Boolean).join(" · "))).join("")}</div></section>` : ""}
    <div data-detail-anchor="evidence"></div>
    ${(notice.models||[]).filter(m=>m.areaVariants?.length).map(m=>`<section data-hn-card class="detail-section"><h3>${escapeHtml(m.housingType)} 세부 타입별 면적</h3><div class="detail-facts">${m.areaVariants.map(v=>renderFact(v.subtype,"전용 "+v.exclusiveArea+"㎡ · 주거공용 "+v.commonArea+"㎡ · 공급 "+v.supplyArea+"㎡")).join("")}</div><p class="detail-caution"><a href="${escapeAttribute(safeOfficialUrl(m.areaVariants[0].areaEvidence.attachmentUrl))}" target="_blank" rel="noopener">현재 공식 공고문 · ${escapeHtml(evidencePosition(m.areaVariants[0].areaEvidence))}</a></p></section>`).join("")}
    ${(notice.models||[]).filter(m=>m.registerAreaEvidence).map(m=>`<p class="detail-caution"><a href="https://www.data.go.kr/data/15134735/openapi.do" target="_blank" rel="noopener">${escapeHtml(m.housingType)} 건축물대장 전유·주거공용 근거</a> · 동일 면적 검증 ${m.registerAreaEvidence.unitCount}세대</p>`).join("")}
    ${(notice.models||[]).filter(m=>m.areaEvidence).map(m=>`<p class="detail-caution"><a href="${escapeAttribute(safeOfficialUrl(m.areaEvidence.attachmentUrl))}" target="_blank" rel="noopener">${escapeHtml(m.housingType)} 면적 근거 · ${escapeHtml(evidencePosition(m.areaEvidence))}</a>${["original-api","original-pdf"].includes(m.areaEvidence.method)?` · <a href="${escapeAttribute(safeOfficialUrl(m.areaEvidence.originalAttachmentUrl||m.areaEvidence.originalUrl))}" target="_blank" rel="noopener">최초 공고 참조${m.areaEvidence.originalPosition?" · "+escapeHtml(evidencePosition(m.areaEvidence.originalPosition)):""}</a>`:""}</p>`).join("")}
    ${(notice.models||[]).filter(m=>m.areaEvidence?.planChange).map(m=>`<p class="detail-caution"><a href="${escapeAttribute(safeOfficialUrl(m.areaEvidence.attachmentUrl))}" target="_blank" rel="noopener">사업계획 변경표 · ${escapeHtml(evidencePosition(m.areaEvidence.planChange))}</a> · ${escapeHtml(m.applicationHousingType)} → ${escapeHtml(m.housingType)}</p>`).join("")}
    ${areaVerification(notice).tone==="unknown"?`<p class="detail-caution">${escapeHtml(areaReasonLabels[notice.areaVerification?.reason||notice.areaVerification?.status]||"검증 가능한 면적 원문을 확인해 주세요.")} · <a href="${escapeAttribute(safeOfficialUrl(notice.areaVerification?.attachmentUrl||notice.officialUrl))}" target="_blank" rel="noopener">공식 원문 확인</a></p>`:""}
    ${[["공고문 가격 근거",notice.documentPriceEvidence],["토지임대료 근거",notice.landRentEvidence],["입주월 근거",notice.moveInEvidence],["공급면적 근거",notice.documentSupplyEvidence]].filter(([,e])=>e).map(([label,e])=>`<p class="detail-caution"><a href="${escapeAttribute(safeOfficialUrl(e.attachmentUrl))}" target="_blank" rel="noopener">${escapeHtml(label)} · ${escapeHtml(evidencePosition(e.min || e))}${e.max && evidencePosition(e.max)!==evidencePosition(e.min)?" ~ "+escapeHtml(evidencePosition(e.max)):""}</a></p>`).join("")}
    ${notice.officialAttachment && notice.officialAttachment.status!=="verified" ? `<p class="detail-caution">첨부 원문 자동 수집 미확인 · <a href="${escapeAttribute(safeOfficialUrl(notice.officialAttachment.viewerUrl))}" target="_blank" rel="noopener">기관 PDF 미리보기</a> · <a href="${escapeAttribute(safeOfficialUrl(notice.officialUrl))}" target="_blank" rel="noopener">직접 다운로드</a></p>` : ""}
    ${notice.priceUnitIssue ? `<p class="detail-caution">이전 공고 가격 단위 오류 확인 · <a href="${escapeAttribute(safeOfficialUrl(notice.priceUnitIssue.referenceUrl))}" target="_blank" rel="noopener">정정공고 확인</a></p>` : ""}
    ${notice.relatedOfficialNotices?.length ? `<p class="detail-caution">동일 주택관리번호 ${escapeHtml(notice.houseIdentity.number)} · ${notice.relatedOfficialNotices.map(o=>`<a href="${escapeAttribute(safeOfficialUrl(o.officialUrl))}" target="_blank" rel="noopener">${escapeHtml(o.sourceName)} 원문</a>`).join(" · ")}</p>` : ""}
    ${notice.linkedOfficialEvidence ? `<p class="detail-caution">청약홈 동일 공고에서 보완: ${escapeHtml(notice.linkedOfficialEvidence.fields.map(f=>({supply:"공급면적",exclusive:"전용면적",moveIn:"입주 예정"})[f]).join(" · "))}</p>` : ""}
    <p class="detail-caution">청약홈 최고 공급금액 · LH 평균분양가격 · 공고문 기재가격 별도. 계약 조건과 일정은 기관 원문 기준.${notice.demo ? " 이 공고는 화면 검증용 예시입니다." : ""}</p>
    <div data-detail-anchor="trade"></div>${tradeSection(notice)}
    ${radiusSection(notice)}
    ${nearbySection(notice)}
    <div class="detail-actions"><button type="button" data-notice-share>공유</button><button type="button" data-add-compare="${escapeAttribute(notice.id)}">${state.compared?.includes(notice.id)?"✓ 비교함 담김":"＋ 비교함 담기"}</button><button type="button" data-calendar-download="${escapeAttribute(notice.id)}">캘린더에 저장</button><a href="${escapeAttribute(safeOfficialUrl(notice.officialUrl))}" target="_blank" rel="noopener">기관 원문 확인</a></div>`;
  els.detailContent.querySelector("[data-calendar-download]")?.addEventListener("click", () => downloadCalendar(notice));
  const trade=els.detailContent.querySelector("#tradeGroup");
  if(trade){const render=()=>renderTrade(notice,trade.value);trade.addEventListener("change",render);render();}
  for(const id of ["radiusGroup","tradeRadius","radiusYear","radiusBand"])els.detailContent.querySelector("#"+id)?.addEventListener("change",()=>renderRadius(notice));
  renderRadius(notice);
  const nearby=els.detailContent.querySelector("#nearbyGroup");
  if(nearby){
   const render=()=>renderNearby(notice,nearby.value);
   nearby.addEventListener("change",render);render();
   els.detailContent.querySelector("#nearbyResults").addEventListener("click",event=>{
    const open=event.target.closest("[data-nearby-open]");if(open){openDetail(open.dataset.nearbyOpen);els.detailDialog.scrollTop=0;return;}
    const add=event.target.closest("[data-nearby-add]");if(!add||state.sharedCompare)return;
    const selected=new Set(state.compared||[]);
    selected.add(notice.id);selected.add(add.dataset.nearbyAdd);
    if(selected.size>COMPARE_LIMIT){showToast("비교함은 최대 4개입니다. 기존 선택을 해제해주세요.");return;}
    state.compared=[...selected];persistJson(STORAGE.compared,state.compared);state.compareArea=nearby.value;
    renderFeed();renderSaved();showToast("두 단지를 비교함에 담았어요.");render();
   });
  }
  const feed=document.getElementById("feedView"),dialog=els.detailDialog;
  if(state.view==="feed"&&common&&[...els.noticeGrid.querySelectorAll("[data-card-id]")].some(c=>c.dataset.cardId===id)){
    common.open(id);
    feed.dataset.detailOpen="true";
    if(!dialog.open)dialog.show();
    dialog.scrollTop=0;dialog.setAttribute("aria-modal","false");
  }else if(state.view==="feed"&&matchMedia("(min-width:851px)").matches&&feed.dataset.mode!=="list"&&feed.dataset.mode!=="full"){
    if(dialog.parentNode!==feed){if(dialog.open)dialog.close();feed.append(dialog);}
    feed.dataset.detailOpen="true";if(!dialog.open)dialog.show();dialog.scrollTop=0;dialog.setAttribute("aria-modal","false");atlas?.resize();
  }else{if(dialog.parentNode!==document.body){if(dialog.open)dialog.close();document.body.insertBefore(dialog,document.getElementById("sourceDialog"));}dialog.removeAttribute("aria-modal");showDialog(dialog);dialog.scrollTop=0;}
  for(const c of els.noticeGrid.querySelectorAll("[data-card-id]"))c.classList.toggle("selected-card",c.dataset.cardId===id);
  if(focusKey)[...els.detailContent.querySelectorAll(controls)].find(el=>controlKey(el)===focusKey)?.focus({preventScroll:true});
  scrollPane().scrollTop=previousTop;
  entityView?.show(notice);
}
function tradeSection(n){
 const groups=sameAreaGroups([n]);if(!groups.length||n.subtype==="오피스텔"||/오피스텔|토지임대부/.test(n.title||""))return "";
 return `<section data-hn-card class="detail-section nearby-section"><h3>주변 아파트 매매 실거래가 비교</h3><label>전용면적급 <select id="tradeGroup">${groups.map(g=>`<option value="${g}">${g}㎡급</option>`).join("")}</select></label><p class="detail-caution">동일 법정동 · 소수점 이하를 버린 전용면적급 · 최근 3개 완료 계약월. 건축연도가 계약연도보다 이전인 아파트만 사용하며 사용승인일은 별도 미검증입니다. 취소·취소여부 미확인 제외. 가격은 시세나 감정가가 아닙니다.</p><div id="tradeResults" aria-live="polite"></div></section>`;
}
function renderTrade(n,group){
 const host=els.detailContent.querySelector("#tradeResults"),r=tradeComparison(n,group);
 if(!r){host.innerHTML='<p class="detail-caution">공식 실거래가 수집 범위 또는 동일 면적급의 거래가 아직 확인되지 않았습니다.</p>';return;}
 const sign=v=>v===0?"0":(v>0?"+":"−")+formatPrice(Math.abs(v));
 host.innerHTML=`<p class="detail-caution">${escapeHtml(r.snapshot.locality)} · ${escapeHtml(r.snapshot.months.slice().sort().join(" / "))} · 조회 ${escapeHtml(r.snapshot.generatedAt)} · 유효 ${r.trade.count}건 · <a href="${escapeAttribute(r.snapshot.sourceUrl)}" target="_blank" rel="noopener">국토교통부 원문</a></p>
 <div class="detail-facts">${renderFact("실거래 중위가",r.median?formatPrice(r.median):"3건 미만 · 산출 보류")}${renderFact("실거래 범위",formatPrice(r.trade.minPrice)+" ~ "+formatPrice(r.trade.maxPrice))}</div>
 ${r.models.map(m=>`<p class="detail-caution">${escapeHtml(m.housingType+" · "+m.area+"㎡ · "+m.basis+" "+formatPrice(m.price))} · 분양가 − 실거래 중위가: ${escapeHtml(m.difference===null?"산출 보류":sign(m.difference)+" ("+(m.percent>0?"+":"")+m.percent.toFixed(1)+"%)")}</p>`).join("")}
 <p class="detail-caution">동일 시군구 전체 조회 중 취소 제외 ${r.snapshot.cancelledDistrict??"미확인"}건, 취소여부 미확인 제외 ${r.snapshot.unknownCancellationDistrict??"미확인"}건. 최근 최대 10건만 아래에 표시합니다. 동일 확정 필지·동일 단지명은 제외하되 주소가 불완전하면 동일 단지를 완전히 배제할 수 없습니다.</p>
 ${r.trade.recent.map(t=>`<article class="nearby-card"><strong>${escapeHtml(t.apartment)}</strong><span>${escapeHtml(t.area+"㎡ · "+formatPrice(t.price)+" · "+t.floor+"층")}</span><small>${escapeHtml("계약 "+t.contractDate+" · 건축 "+t.buildYear+"년 · "+t.tradeType+" · 취소 신고 없음(조회 시점)")}</small>${t.parcel&&/^\d+(?:-\d+)?$/.test(t.parcel)?`<a target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(r.snapshot.locality+" "+t.parcel)}">공식 거래 신고 주소 지도 검색</a>`:""}</article>`).join("")}`;
}
function radiusSection(n){
 const groups=sameAreaGroups([n]);if(!groups.length||n.subtype==="오피스텔"||/오피스텔|토지임대부/.test(n.title||""))return "";
 return `<section data-hn-card class="detail-section nearby-section"><h3>거리별 실거래가 · 최근 1년</h3><div class="radius-controls"><label>전용면적급 <select id="radiusGroup">${groups.map(g=>`<option value="${g}">${g}㎡급</option>`).join("")}</select></label><label>직선 반경 <select id="tradeRadius"><option value="1">1km</option><option value="3" selected>3km</option><option value="5">5km</option></select></label><label>건축연도 <select id="radiusYear" disabled><option value="">전체</option></select></label><label>분포 거리 구간 <select id="radiusBand" disabled><option value="">반경 전체</option></select></label></div><p class="detail-caution">공식 신고 주소의 일치 좌표만 사용한 확인 표본입니다. 좌표 미확인, 미수집 지역·월의 거래는 제외되며 반경 전체 시장을 대표하지 않습니다.</p><div id="radiusResults" aria-live="polite"></div></section>`;
}
const monthLabel=m=>m.slice(0,4)+"."+m.slice(4);
const sampleText=t=>t.count.toLocaleString("ko-KR")+"건"+(t.parcelCount===null?" · 필지 수 미확인":" / "+t.parcelCount.toLocaleString("ko-KR")+"필지");
const medianText=t=>t.medianPrice===null?"3건 미만 · 산출 보류":formatPrice(t.medianPrice);
function signedDifference(m){
 if(m.difference===null)return "3건 미만 · 산출 보류";
 if(m.difference===0)return "0원 (0.0%)";
 const sign=m.difference>0?"+":m.difference<0?"−":"";
 return sign+formatPrice(Math.abs(m.difference))+" ("+(m.percent>0?"+":"")+m.percent.toFixed(1)+"%)";
}
function distanceText(t){
 const d=t.distanceKm;if(!d)return t.count?"거리 요약 미확인":"표본 없음";
 return d.min.toFixed(2)+"~"+d.max.toFixed(2)+"km · 중앙 "+d.median.toFixed(2)+"km";
}
function coverageText(c){
 if(!c)return "수집 범위 미확인";
 const ratio=(n,d)=>d>0?(n*100/d).toFixed(1)+"%":"산출 불가";
 return (c.district?c.district+" · ":"")+"최신 "+c.freshMonths+"/"+c.totalMonths+" 지역·월 ("+ratio(c.freshMonths,c.totalMonths)+")"+(c.readyMonths!==null?" · 수집 "+c.readyMonths+"/"+c.totalMonths:"")+" · 좌표 "+c.locatedTrades.toLocaleString("ko-KR")+"/"+c.validTrades.toLocaleString("ko-KR")+"건 ("+ratio(c.locatedTrades,c.validTrades)+")";
}
function verificationText(t){
 const v=t.coordinateVerification;if(!v)return "검증 구분 미확인";
 return "정·역검색 "+v["forward-reverse"]+"건 · 공식 주소 이력 "+v["official-alias"]+"건 · 정검색 "+v["forward-only"]+"건 · 미확인 "+v.unverified+"건";
}
const analysisPrice=v=>v===0?"0원":formatPrice(Math.round(v));
const analysisMissing="분포 자료 미확인";
const bandLabel=b=>+b===1?"0~1km":+b===3?"1km 초과~3km":+b===5?"3km 초과~5km":"반경 전체";
function fillAnalysisOptions(yc,bc,years,radius,year,band,available){
 yc.innerHTML='<option value="">전체</option>'+years.map(y=>`<option value="${y}">${y}년</option>`).join("");
 bc.innerHTML='<option value="">반경 전체</option>'+[1,3,5].filter(b=>b<=+radius).map(b=>`<option value="${b}">${bandLabel(b)}</option>`).join("");
 yc.value=year;bc.value=band;yc.disabled=!available;bc.disabled=!available;
}
function percentileView(a){
 if(!a)return '<p class="analysis-muted">백분위 자료 미확인</p>';
 return `<div class="price-percentiles"><p class="analysis-muted">선택 표본 ${a.count.toLocaleString("ko-KR")}건 · 분양가 이하 거래 비율 (동일 가격 포함)</p>${a.models.map(m=>`<div class="price-rank" data-model-price="${m.price}"><b>${escapeHtml(m.housingType)} · ${escapeHtml(analysisPrice(m.price))}</b><small>${escapeHtml(m.basis)}</small><strong>${m.percentile===null?"5건 미만 · 산출 보류":m.percentile.toFixed(1)+"백분위 · "+m.atOrBelow.toLocaleString("ko-KR")+"/"+a.count.toLocaleString("ko-KR")+"건"}</strong></div>`).join("")}<p class="analysis-muted">확인 표본의 비율이며 적정 분양가·수익률 판단이 아닙니다.</p></div>`;
}
function graphPosition(a,bin){
 if(!a?.distribution)return "";
 const d=a.distribution;
 return a.models.filter(m=>m.price>=d.minPrice&&m.price<=d.maxPrice&&m.price>=bin.lower&&m.price<bin.upper).map(m=>`<span class="price-position" data-model-price="${m.price}">${escapeHtml(m.housingType)} · 분양 ${escapeHtml(analysisPrice(m.price))}</span>`).join("");
}
function outsidePositions(a){
 if(!a?.distribution)return "";
 const d=a.distribution;
 return a.models.filter(m=>m.price<d.minPrice||m.price>d.maxPrice).map(m=>`<span class="price-position price-outside" data-model-price="${m.price}">${escapeHtml(m.housingType)} · ${escapeHtml(analysisPrice(m.price))} · 표본 ${m.price<d.minPrice?"최저가 미만":"최고가 초과"}</span>`).join("");
}
function distributionView(t,a=null,year="",band=""){
 const d=t.distribution;
 const scope=`<p class="analysis-scope">선택 표본 ${t.count.toLocaleString("ko-KR")}건 · ${year?escapeHtml(year)+"년 건축":"전체 건축연도"} · ${bandLabel(band)}</p>`;
 if(!d)return scope+'<p class="analysis-muted">'+(t.count===0?"선택 조건 확인 표본 없음":t.count<5?"5건 미만 · 산출 보류":analysisMissing)+'</p>';
 const max=Math.max(1,...d.histogram.map(x=>x.count));
 const amount=v=>escapeHtml(analysisPrice(v));
 return `<div class="trade-distribution">${scope}
 <div class="analysis-quartiles"><div><small>하위 25% 경계 (Q1)</small><strong>${amount(d.q1)}</strong></div><div><small>중앙값</small><strong>${amount(t.medianPrice)}</strong></div><div><small>상위 25% 경계 (Q3)</small><strong>${amount(d.q3)}</strong></div></div>
 <p class="analysis-muted">최저 ${amount(d.minPrice)} · 최고 ${amount(d.maxPrice)}<br>가운데 50%: ${amount(d.q1)} ~ ${amount(d.q3)}</p>
 <div class="analysis-histogram" aria-label="가격 구간별 거래 건수">${d.histogram.map(x=>`<div class="analysis-bar-row"><small>${amount(x.lower)} 이상 ~ ${amount(x.upper)} 미만</small><div class="analysis-track" aria-hidden="true"><i style="width:${100*x.count/max}%"></i></div><b>${x.count.toLocaleString("ko-KR")}건</b>${graphPosition(a,x)}</div>`).join("")}</div><div class="price-positions-outside">${outsidePositions(a)}</div>
 <p class="analysis-muted">막대는 구간별 거래 건수, 분양가는 해당 가격 구간에 표시합니다. 표본 범위 밖은 별도 표시합니다. 분위수는 만원 단위 반올림.</p></div>`;
}
function segmentView(rows,label,scale,kind){
 if(!rows)return '<p class="analysis-muted">세부 자료 미확인</p>';
 if(!rows.length)return '<p class="analysis-muted">확인 표본 없음</p>';
 return `<div class="analysis-segments ${kind}" aria-label="구간별 실거래 중앙값">${rows.map(x=>`<div class="analysis-segment"><small>${escapeHtml(label(x))} · ${x.count.toLocaleString("ko-KR")}건</small><div class="analysis-track" aria-hidden="true">${x.medianPrice===null?"":`<i style="width:${100*x.medianPrice/scale}%"></i>`}</div><b>${x.medianPrice===null?(x.count===0?"표본 없음":"3건 미만"):escapeHtml(analysisPrice(x.medianPrice))}</b></div>`).join("")}</div>`;
}
function yearView(t,scale){
 if(!t.buildYears)return '<p class="analysis-muted">준공연도 자료 미확인</p>';
 if(!t.buildYears.length)return '<p class="analysis-muted">확인 표본 없음</p>';
 return `<details class="analysis-years"><summary>준공연도별 ${t.buildYears.length}개 연도 펼치기</summary>${segmentView(t.buildYears,x=>x.year+"년 준공",scale,"year-segments")}</details>`;
}
function distanceView(t,scale,selectedBand=""){
 return segmentView(t.distanceBands,x=>bandLabel(x.toKm)+(selectedBand&&+selectedBand===x.toKm?" · 선택":""),scale,"distance-segments");
}
function reliabilityView(t,snapshot){
 return `<div class="analysis-reliability"><ul>${reliabilityNotes(t,snapshot).map(x=>"<li>"+escapeHtml(x)+"</li>").join("")}</ul><p class="analysis-muted">확인 표본의 기술통계로 시장 전수·적정 가격 또는 미래 가격 추정이 아닙니다. 반경 및 계약월·좌표 누락에 따라 결과가 달라집니다.</p></div>`;
}
function renderRadius(n){
 const host=els.detailContent.querySelector("#radiusResults"),group=els.detailContent.querySelector("#radiusGroup"),radius=els.detailContent.querySelector("#tradeRadius");
 if(!host||!group||!radius)return;
 const r=radiusComparison(n,group.value,radius.value);
 if(!r){for(const id of ["radiusYear","radiusBand"]){const control=els.detailContent.querySelector("#"+id);if(control)control.disabled=true;}host.innerHTML='<p class="detail-caution">정확한 공급 주소·실거래 위치 또는 공식 수집 자료가 아직 확인되지 않았습니다. 동일 법정동 비교는 위에서 확인할 수 있습니다.</p>';return;}
 const t=r.trade,max=Math.max(1,...t.trend.map(x=>x.medianPrice||0)),yc=els.detailContent.querySelector("#radiusYear"),bc=els.detailContent.querySelector("#radiusBand");
 const years=[...new Set(t.priceCells?.map(c=>c.year)||[])].sort((a,b)=>b-a),year=years.includes(+yc.value)?yc.value:"",band=+bc.value<=+radius.value?bc.value:"";
 fillAnalysisOptions(yc,bc,years,radius.value,year,band,!!t.priceCells);
 const a=priceAnalysis(t,r.models,year,band,radius.value),analysisScale=Math.max(1,...[...(t.buildYears||[]),...(a?.distanceBands||t.distanceBands||[])].map(x=>x.medianPrice||0));
 host.innerHTML=`<p class="detail-caution">조회 ${escapeHtml(r.snapshot.generatedAt)} · 확인 표본 ${t.count}건 · 전용 ${escapeHtml(group.value)}㎡급 · 직선 ${escapeHtml(radius.value)}km 이내</p>
 <div class="radius-summary" aria-label="실거래 비교 요약">
 ${renderFact("최근 1년 표본 중앙값",medianText(t))}
 ${renderFact("확인 표본 / 필지",sampleText(t))}
 ${renderFact("표본 직선거리",distanceText(t))}
 ${renderFact("기준 단지 좌표",coordinateLabel(r.snapshot.originVerification))}
 </div>
 <h4>분양가와 실거래 중앙값 비교</h4>
 <div class="radius-models">${r.models.map(m=>`<article class="radius-model"><strong>${escapeHtml(m.housingType+" · "+m.area+"㎡")}</strong><small>${escapeHtml(m.basis)}</small><div><span>분양가</span><b>${escapeHtml(formatPrice(m.price))}</b></div><div><span>중앙값 대비 차액·차이율</span><b class="radius-difference">${escapeHtml(signedDifference(m))}</b></div></article>`).join("")}</div>
 <p class="detail-caution">차이율은 (공식 분양가 − 실거래 중앙값) ÷ 실거래 중앙값입니다. 옵션·취득비용 등은 제외하며 청약홈 최고 공급금액과 LH 평균분양가격을 구분합니다.</p>
 <section class="radius-analysis"><h4>실거래 가격 분포</h4>${distributionView(a||t,a,year,band)}<h4>주택형별 분양가 백분위</h4>${percentileView(a)}
 <h4>준공연도별 실거래 중앙값</h4>${yearView(t,analysisScale)}
 <h4>거리 구간별 실거래 중앙값</h4>${distanceView(a||t,analysisScale,band)}
 <p class="analysis-muted">거리 비교는 선택 건축연도의 모든 거리 구간을 중복 없이 집계합니다. 중앙값은 3건 이상. 기존 요약·수집·좌표 근거·계약월 추이는 반경 전체 기준입니다.</p>
 <h4>데이터 신뢰도 안내</h4>${reliabilityView(t,r.snapshot)}</section>
 <div class="radius-evidence" aria-label="데이터 완전성 및 좌표 검증"><h4>데이터 완전성</h4><p><strong>해당 시군구</strong> ${escapeHtml(coverageText(r.snapshot.districtCoverage))}</p><p><strong>전체 대상지역</strong> ${escapeHtml(coverageText(r.snapshot.coverage))}</p><p><strong>표본 좌표 검증</strong> ${escapeHtml(verificationText(t))}</p><p class="detail-caution">수집률은 지역·계약월 기준이고 좌표 확인률은 유효 거래건 기준입니다. 반경 전체 거래의 완전성을 뜻하지 않습니다. 좌표는 필지 위치이며 건물 입구가 아닙니다.</p>${r.snapshot.sourceUrls.map(u=>`<a target="_blank" rel="noopener" href="${escapeAttribute(u)}">국토교통부 실거래 원문 (${u.includes("15126469")?"기본":"상세"})</a>`).join(" ")}</div>
 <h4>최근 12개월 실거래 중앙값</h4><p class="detail-caution">월별 확인 표본 3건 이상만 가격 표시. 빈 칸은 미수집 또는 표본 부족이며 0원이 아닙니다.</p>
 <div class="trade-chart" role="group" aria-label="월별 실거래 중앙값">${t.trend.map(x=>`<div class="trade-chart-row"><span>${escapeHtml(monthLabel(x.month))}</span><div class="trade-chart-track">${x.medianPrice===null?"":`<div class="trade-chart-bar" style="width:${100*x.medianPrice/max}%"></div>`}</div><span>${x.medianPrice===null?"—":formatPrice(x.medianPrice)} <small>(${x.count}건)</small></span></div>`).join("")}</div>
 <h4>최근 확인 거래 (최대 10건)</h4>
 ${t.recent.map(x=>`<article class="nearby-card"><strong>${escapeHtml(x.apartment)}</strong><span>${escapeHtml(x.distanceKm.toFixed(2)+"km · "+x.area+"㎡ · "+formatPrice(x.price)+" · "+x.floor+"층")}</span><small>${escapeHtml("계약 "+x.contractDate+" · 건축 "+x.buildYear+"년 · "+x.tradeType+" · 조회 시 취소 신고 없음")}</small><small>${escapeHtml(coordinateLabel(x.coordinateVerification))}</small><a target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(x.address)}">신고 주소 지도 검색</a></article>`).join("")}`;
}
function nearbySection(n){
 const groups=sameAreaGroups([n]);if(!groups.length||n.subtype==="오피스텔")return "";
 return `<section data-hn-card class="detail-section nearby-section"><h3>주변 동일 전용면적급 분양단지</h3><label>전용면적급 <select id="nearbyGroup">${groups.map(g=>`<option value="${g}">${g}㎡급</option>`).join("")}</select></label><p class="detail-caution">확인된 단일 공급 위치 기준 직선 10km 이내. 좌표 미확인·대표 위치는 동일 시군구만 표시하고 거리를 계산하지 않습니다. 같은 공식 가격 기준의 공고만 비교하며 마감 공고도 포함합니다.</p><div id="nearbyResults" aria-live="polite"></div></section>`;
}
function renderNearby(n,group){
 const host=els.detailContent.querySelector("#nearbyResults"),rows=nearbyComparable(n,state.notices,group);
 host.innerHTML=rows.length?rows.map(r=>`<article class="nearby-card"><button class="nearby-title" type="button" data-nearby-open="${escapeAttribute(r.notice.id)}">${escapeHtml(r.notice.title)}</button><small>${escapeHtml(r.km===null?"동일 시군구 · 거리 미확인":r.km.toFixed(1)+"km · 직선거리")} · ${escapeHtml(getNoticePhase(r.notice).label)}</small><span>${escapeHtml(r.models.map(m=>m.housingType+" · "+m.area+"㎡ · "+formatPrice(m.price)).join(" / "))}</span><span>기준 단지 동일 가격 기준 최저액 대비 ${escapeHtml(r.price===r.baseline?"동일":(r.price>r.baseline?"+":"−")+formatPrice(Math.abs(r.price-r.baseline)))}</span>${state.sharedCompare?"":`<button type="button" data-nearby-add="${escapeAttribute(r.notice.id)}">${state.compared?.includes(n.id)&&state.compared?.includes(r.notice.id)?"비교함에 담김":"두 단지 비교함에 담기"}</button>`}</article>`).join(""):'<p class="detail-caution">확인된 동일 면적급·가격 기준의 주변 공고가 없습니다.</p>';
}

function renderTimelineRow(label, start, end = "") {
  if (!start && !end) return "";
  const value = start && end && start !== end ? formatDateRange(start, end) : formatKoreanDate(start || end, { weekday: true });
  return `<div class="timeline-row"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`;
}

function renderFact(label, value) {
  return `<div class="detail-fact"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`;
}

function downloadCalendar(notice) {
  const content = createNoticeIcs(notice);
  if (!content) { showToast("저장할 일정이 아직 없어요."); return; }
  const native = postNative({ type: "downloadText", name: `${safeFilename(notice.title)}.ics`, mime: "text/calendar", text: content });
  if (native) { showToast("캘린더 파일 저장 화면을 열었어요."); return; }
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeFilename(notice.title)}.ics`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("캘린더 파일을 저장했어요.");
}

function renderWatchChoices() {
  els.watchRegions.innerHTML = REGIONS.map((region) => `<label><input type="checkbox" name="region" value="${region}"><span>${region}</span></label>`).join("");
  els.watchTypes.innerHTML = NOTICE_TYPES.map((type) => `<label><input type="checkbox" name="type" value="${type}"><span>${type}</span></label>`).join("");
}

function openWatchDialog() {
  els.watchForm.querySelectorAll('input[name="region"]').forEach((input) => { input.checked = state.watch.regions.includes(input.value); });
  els.watchForm.querySelectorAll('input[name="type"]').forEach((input) => { input.checked = state.watch.types.includes(input.value); });
  els.watchForm.elements.newNotice.checked = state.watch.newNotice;
  els.watchForm.elements.deadline3.checked = state.watch.deadline3;
  els.watchForm.elements.deadline1.checked = state.watch.deadline1;
  els.permissionNote.textContent = isAndroidApp()
    ? "Android 앱이 약 6시간마다 공식 공고를 확인합니다. 시스템 절전 상태에 따라 알림 시각은 조금 늦어질 수 있어요."
    : "웹은 방문할 때 새 공고를 표시하고, 캘린더 저장으로 마감을 챙길 수 있어요. 웹이 닫혀 있을 때 푸시 알림을 보내지는 않습니다.";
  showDialog(els.watchDialog);
}

async function handleWatchSubmit(event) {
  event.preventDefault();
  const regions = [...els.watchForm.querySelectorAll('input[name="region"]:checked')].map((input) => input.value);
  const types = [...els.watchForm.querySelectorAll('input[name="type"]:checked')].map((input) => input.value);
  state.watch = sanitizeWatchProfile({
    enabled: true,
    regions,
    types,
    newNotice: els.watchForm.elements.newNotice.checked,
    deadline3: els.watchForm.elements.deadline3.checked,
    deadline1: els.watchForm.elements.deadline1.checked,
    deadlineToday: els.watchForm.elements.deadline1.checked,
    confirmedAt: new Date().toISOString()
  });
  persistJson(STORAGE.watch, state.watch);
  postNative({ type: "saveWatchProfile", profile: state.watch });
  if (isAndroidApp()) {
    postNative({ type: "requestNotificationPermission" });
  }
  const baseline = state.notices.filter((notice) => matchesWatchProfile(notice, state.watch)).map((notice) => notice.id);
  baseline.forEach((id) => state.seen.add(id));
  persistJson(STORAGE.seen, [...state.seen].slice(-1200));
  els.watchDialog.close();
  renderWatchSummary();
  renderSummary();
  showToast(isAndroidApp() ? "내 분양 알림 조건을 저장했어요." : "관심단지 조건을 이 기기에 저장했어요.");
}

function disableWatch() {
  state.watch = sanitizeWatchProfile(DEFAULT_WATCH_PROFILE);
  persistJson(STORAGE.watch, state.watch);
  postNative({ type: "saveWatchProfile", profile: state.watch });
  els.watchDialog.close();
  renderWatchSummary();
  renderSummary();
  showToast("저장한 관심조건을 지웠어요.");
}

function renderWatchSummary() {
  if (!state.watch.enabled) {
    els.watchTitle.textContent = "아직 조건이 없어요";
    els.watchSummary.textContent = "관심 지역과 분양 유형을 선택해 새 단지와 접수 일정을 받아보세요.";
    return;
  }
  els.watchTitle.textContent = isAndroidApp() ? "분양 알림이 준비됐어요" : "관심단지 조건을 저장했어요";
  els.watchSummary.textContent = `${watchLabel(state.watch)} · 맞는 공고부터 보여드려요.`;
}

function configureWatchMode() {
  const label = document.getElementById("headerWatchLabel");
  const dialogTitle = document.getElementById("watchDialogTitle");
  const saveButton = document.getElementById("saveWatchButton");
  if (!isAndroidApp()) return;
  if (label) label.textContent = "분양 알림";
  if (dialogTitle) dialogTitle.textContent = "내 분양 알림";
  if (saveButton) saveButton.textContent = "알림 저장";
  document.getElementById("notificationOptions").hidden = false;
}

function watchLabel(profile) {
  const regions = profile.regions.length ? profile.regions.slice(0, 2).join("·") + (profile.regions.length > 2 ? ` 외 ${profile.regions.length - 2}` : "") : "전국";
  const types = profile.types.length ? profile.types.slice(0, 2).join("·") + (profile.types.length > 2 ? ` 외 ${profile.types.length - 2}` : "") : "모든 유형";
  return `${regions} · ${types}`;
}

function renderDeadlines() {
  const base = state.watch.enabled ? state.notices.filter((notice) => matchesWatchProfile(notice, state.watch)) : state.notices;
  const deadlines = sortNotices(base).filter((notice) => notice.applyEnd && notice.applyEnd >= todayKey()).slice(0, 3);
  els.deadlineList.innerHTML = deadlines.length ? deadlines.map((notice) => `<button class="deadline-item" type="button" data-notice-id="${escapeAttribute(notice.id)}"><span class="deadline-day">${escapeHtml(getDday(notice.applyEnd))}</span><span><strong>${escapeHtml(notice.title)}</strong><small>${escapeHtml(formatKoreanDate(notice.applyEnd, { year: false }))} 마감</small></span></button>`).join("") : '<p class="mini-empty">다가오는 접수 마감이 없어요.</p>';
}

function renderCalendar() {
  const month = state.calendarMonth;
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  const last = new Date(year, monthIndex + 1, 0);
  const gridStart = new Date(year, monthIndex, 1 - first.getDay());
  const cells = Math.ceil((first.getDay() + last.getDate()) / 7) * 7;
  const eventMap = new Map();
  state.calendarEvents.forEach((event) => {
    if (!eventMap.has(event.date)) eventMap.set(event.date, []);
    eventMap.get(event.date).push(event);
  });
  els.calendarTitle.textContent = `${year}년 ${monthIndex + 1}월`;
  els.calendarGrid.innerHTML = Array.from({ length: cells }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const key = toDateKey(date);
    const events = eventMap.get(key) || [];
    const classes = [date.getMonth() !== monthIndex ? "muted" : "", key === state.selectedDate ? "selected" : "", key === todayKey() ? "today" : ""].filter(Boolean).join(" ");
    return `<button type="button" class="calendar-day ${classes}" data-calendar-date="${key}" aria-label="${key}, 일정 ${events.length}개"><strong>${date.getDate()}</strong><span class="calendar-dots">${events.slice(0, 4).map((event) => `<i class="${event.kind}" aria-hidden="true"></i>`).join("")}</span></button>`;
  }).join("");
  els.calendarGrid.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => { state.selectedDate = button.dataset.calendarDate; renderCalendar(); }));
  renderCalendarEvents(eventMap.get(state.selectedDate) || []);
}

function renderCalendarEvents(events) {
  els.calendarEvents.innerHTML = `<div class="calendar-events-header"><strong>${escapeHtml(formatKoreanDate(state.selectedDate, { weekday: true }))}</strong><span>${events.length}개 일정</span></div>${events.length ? `<div class="calendar-event-list">${events.map((event) => `<button class="calendar-event" type="button" data-notice-id="${escapeAttribute(event.notice.id)}"><span class="calendar-event-date">${escapeHtml(event.label.replace("청약 ", ""))}</span><span><strong>${escapeHtml(event.notice.title)}</strong><small>${escapeHtml(event.notice.region)} · ${escapeHtml(event.notice.sourceName || "공식기관")}</small></span></button>`).join("")}</div>` : '<div class="calendar-empty">이날 등록된 분양 일정이 없어요.</div>'}`;
}

function shiftMonth(delta) {
  state.calendarMonth = new Date(state.calendarMonth.getFullYear(), state.calendarMonth.getMonth() + delta, 1);
  state.selectedDate = toDateKey(state.calendarMonth);
  renderCalendar();
}

function renderSourceStatus() {
  const labels = { ready: "정상", demo: "데모", partial: "일부", awaiting_credentials: "연결 필요", error: "확인 필요" };
  els.sourceStatusList.innerHTML = (state.envelope.sources || []).map((source) => {
    const tone = ["ready", "demo"].includes(source.status) ? "" : source.status === "error" ? "error" : "warning";
    return `<article class="source-status-item"><div><strong>${escapeHtml(source.name)}</strong><span class="${tone}">${escapeHtml(labels[source.status] || source.status)}</span></div><p>${escapeHtml(source.message || (source.fetchedAt ? `${formatTimestamp(source.fetchedAt)} 확인` : "상태 확인 중"))}</p><a href="${escapeAttribute(safeOfficialUrl(source.id === "sh" ? "https://housing.seoul.go.kr/site/main/sh/publicSale/list" : source.officialUrl))}" target="_blank" rel="noopener">공식 출처 확인</a></article>`;
  }).join("") || '<p class="mini-empty">출처 상태를 불러오지 못했습니다.</p>';
}

function openSourceDialog() { showDialog(els.sourceDialog); }

function setInitialView() {
  const requested = new URLSearchParams(location.search).get("view")||(state.sharedCompare?"saved":null);
  setView(["feed", "calendar", "saved", "prepare"].includes(requested) ? requested : "feed", { history: false });
}

function setView(view, options = {}) {
  if (!["feed", "calendar", "saved", "prepare"].includes(view)) view = "feed";
  if(view!==state.view&&els.detailDialog?.open)els.detailDialog.close();
  if(view!==state.view){cardView.reset();choiceView.reset()}
  state.view = view;
  // Keep native status and install controls reachable with either header.
  const menu = document.querySelector("#feedView .hn-menu");
  if (view === "feed" && menu) {
    menu.prepend(els.dataBanner);
    menu.append(els.installButton);
  } else {
    document.getElementById("mainContent").prepend(els.dataBanner);
    document.getElementById("sourceButton").before(els.installButton);
  }
  document.querySelectorAll("[data-view-panel]").forEach((panel) => { const active = panel.dataset.viewPanel === view; panel.hidden = !active; panel.classList.toggle("active", active); });
  document.querySelectorAll("[role=tab][data-view]").forEach((button) => {
    const active = button.dataset.view === view;
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll(".bottom-nav [data-view-target]").forEach((button) => {
    const active = button.dataset.viewTarget === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
  });
  if (view === "feed") {common?.ui.setWorkspace("search");atlas?.resize();explorer?.measure();}
  if (view === "calendar") renderCalendar();
  if (view === "saved") renderSaved();
  if (options.history !== false) {
    const url = new URL(location.href);
    if (view === "feed" && !state.sharedCompare) url.searchParams.delete("view"); else url.searchParams.set("view", view);
    history.pushState({ view }, "", url);
  }
  const workspaceTop = document.querySelector(".workspace")?.offsetTop || 0;
  const activePanel = document.querySelector(`[data-view-panel="${view}"]`);
  const activeTop = activePanel ? Math.max(0, window.scrollY + activePanel.getBoundingClientRect().top - 84) : workspaceTop;
  window.scrollTo({ top: options.scroll ? activeTop : Math.min(window.scrollY, workspaceTop), behavior: view==="feed"?"instant":"smooth" });
}

function handleTabKeydown(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...document.querySelectorAll('[role="tab"][data-view]')];
  const current = Math.max(0, tabs.indexOf(document.activeElement));
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[next].focus();
  setView(tabs[next].dataset.view);
}

async function shareDiscovery(notice){
  const url=new URL(location.href);
  for(const key of [...url.searchParams.keys()])if(key.startsWith('compare')||key==='view')url.searchParams.delete(key);
  for(const key of ['mapLat','mapLng','mapZoom','area','mode','listView','mapType'])url.searchParams.delete(key);
  if(!notice)common?.writeView(url.searchParams);
  if(!notice)for(const [key,value] of Object.entries(atlas?.currentView?.()||{}))url.searchParams.set(key,String(value));
  if(notice){url.search='';url.searchParams.set('q',notice.title);url.searchParams.set('phase','all')}
  openLinkActions(document,{title:notice?.title||'분양한눈',url:url.href});
}

function syncBrowseUrl() {
  const url = new URL(location.href);
  const setOrDelete = (key, value, defaultValue) => value && value !== defaultValue ? url.searchParams.set(key, value) : url.searchParams.delete(key);
  setOrDelete("region", state.region, "전체");
  setOrDelete("district",state.district,"전체");
  setOrDelete("type", state.type, "전체");
  setOrDelete("phase", state.phase, "active");
  for (const [key,value] of Object.entries(state.conditions)) setOrDelete(key,value,"");
  setOrDelete("sort", state.sort, "deadline");
  setOrDelete("q", state.query, "");
  history.replaceState(history.state, "", url);
}

function formatMoveIn(value) {
  const month = normaliseMoveIn(value);
  return month ? month.slice(0,4) + "년 " + Number(month.slice(5)) + "월" : "원문 확인";
}
function renderConditionInputs() {
  for (const [key,value] of Object.entries(state.conditions)) document.getElementById(key).value = value;
  if (Object.values(state.conditions).some(Boolean)) document.getElementById("conditionFilters").open = true;
}
function clearConditions() {
  for (const key of Object.keys(state.conditions)) state.conditions[key] = "";
  renderConditionInputs();
}
function applyConditions() {
  const next = {};
  for (const key of Object.keys(state.conditions)) {
    const input = document.getElementById(key);
    if (!input.checkValidity()) { input.reportValidity(); return; }
    next[key] = key.startsWith("moveIn") ? normaliseMoveIn(input.value) : positiveNumber(input.value) || "";
  }
  if(next.minPrice&&next.maxPrice&&next.minPrice>next.maxPrice){showToast('최소 금액이 최대 금액보다 큽니다.');return}
  if(next.moveInFrom&&next.moveInBy&&next.moveInFrom>next.moveInBy){showToast('입주 예정 기간을 확인해 주세요.');return}
  if ((next.minPrice||next.maxPrice) && next.maxAveragePrice) { showToast("가격 기준은 하나만 입력해 주세요."); return; }
  if (next.minArea && next.maxArea && next.minArea > next.maxArea) {
    showToast("최소 전용면적은 최대 전용면적 이하여야 합니다."); return;
  }
  state.type=els.typeFilters.querySelector('[aria-pressed=true]')?.dataset.type||state.type;
  state.conditions = next;
  renderFilters();
  state.visibleCount = 24;
  renderFeed();
  explorer?.closeFilters();
  document.querySelector(".service-filters[open]")?.close();
}
function resetFilters() {
  atlas?.reset();
  state.region = "전체";state.district="전체";
  state.type = "전체";
  state.phase = "active";
  clearConditions();
  state.sort = "deadline";
  els.sortSelect.value = state.sort;
  state.query = "";
  els.searchInput.value = "";
  state.visibleCount = 24;
  renderFilters();
  renderFeed();
}

function restoreChecklist() {
  const checked = new Set(readJson(STORAGE.checklist, []));
  els.prepareChecklist.querySelectorAll("input").forEach((input) => { input.checked = checked.has(input.value); });
}

function persistChecklist() {
  const checked = [...els.prepareChecklist.querySelectorAll("input:checked")].map((input) => input.value);
  persistJson(STORAGE.checklist, checked);
}

async function notifyNewMatches() {
  if (!state.watch.enabled) return;
  const matched = state.notices.filter((notice) => matchesWatchProfile(notice, state.watch));
  const fresh = matched.filter((notice) => !state.seen.has(notice.id));
  matched.forEach((notice) => state.seen.add(notice.id));
  persistJson(STORAGE.seen, [...state.seen].slice(-1200));
  if (!fresh.length || isAndroidApp()) return;
  showToast(`관심조건에 맞는 새 분양 단지 ${fresh.length.toLocaleString("ko-KR")}건을 확인했어요.`);
}

function configureInstallEntry() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (standalone || isAndroidApp()) return;
  els.installButton.hidden = false;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
  });
  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    els.installButton.hidden = true;
    showToast("분양한눈을 홈 화면에 설치했어요.");
  });
}

async function handleInstallClick() {
  if (els.installButton.closest(".hn-menu:not([hidden])")) document.querySelector("#feedView .hn-toggle").click();
  if (state.deferredInstallPrompt) {
    const prompt = state.deferredInstallPrompt;
    state.deferredInstallPrompt = null;
    await prompt.prompt();
    await prompt.userChoice.catch(() => null);
    return;
  }
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) {
    els.installGuide.innerHTML = "<p>Safari에서 아래 순서로 홈 화면에 추가할 수 있어요.</p><ol><li>하단의 공유 버튼을 누릅니다.</li><li><strong>홈 화면에 추가</strong>를 선택합니다.</li><li>오른쪽 위 <strong>추가</strong>를 누릅니다.</li></ol>";
  } else if (/SamsungBrowser/i.test(ua)) {
    els.installGuide.innerHTML = "<p>Samsung Internet 메뉴에서 설치할 수 있어요.</p><ol><li>브라우저 메뉴를 엽니다.</li><li><strong>현재 페이지 추가</strong>를 누릅니다.</li><li><strong>홈 화면</strong>을 선택합니다.</li></ol>";
  } else if (/Android/i.test(ua)) {
    els.installGuide.innerHTML = "<p>브라우저 메뉴에서 홈 화면에 추가할 수 있어요.</p><ol><li>오른쪽 위 메뉴를 엽니다.</li><li><strong>홈 화면에 추가</strong> 또는 <strong>앱 설치</strong>를 선택합니다.</li></ol>";
  } else {
    els.installGuide.innerHTML = "<p>주소창의 설치 아이콘이나 브라우저 메뉴를 이용하세요.</p><ol><li>브라우저 메뉴를 엽니다.</li><li><strong>분양한눈 설치</strong> 또는 <strong>앱 설치</strong>를 선택합니다.</li></ol>";
  }
  showDialog(els.installDialog);
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  try { await navigator.serviceWorker.register("./sw.js", { scope: "./" }); }
  catch (error) { console.warn("Service worker registration failed", error); }
}

function postNative(payload) {
  try {
    if (window.BunyangNative?.postMessage) {
      window.BunyangNative.postMessage(JSON.stringify(payload));
      return true;
    }
  } catch (error) { console.warn("Native bridge failed", error); }
  return false;
}

function isAndroidApp() {
  return /BunyangHannunAndroid\/|AdMobNative\/1/i.test(navigator.userAgent);
}

function showDialog(dialog) {
  if (!dialog.open) dialog.showModal();
}

function hideSplash() {
  const splash = document.getElementById("bootSplash");
  if (!splash || splash.classList.contains("done")) return;
  splash.classList.add("done");
  window.setTimeout(() => splash.remove(), 350);
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("show");
  toastTimer = window.setTimeout(() => els.toast.classList.remove("show"), 2600);
}

function formatDateRange(start, end) {
  if (!start && !end) return "기관 원문 확인";
  if (!end || start === end) return formatKoreanDate(start || end, { year: false, weekday: true });
  return `${formatKoreanDate(start, { year: false })} ~ ${formatKoreanDate(end, { year: false })}`;
}

function formatAreaRange(notice) {
  const min = Number(notice.minAreaSquareMeter);
  const max = Number(notice.maxAreaSquareMeter);
  if (!Number.isFinite(max) || max <= 0) return "면적 원문 확인";
  const roundedMax = Math.round(max * 10) / 10;
  if (!Number.isFinite(min) || min <= 0 || Math.abs(min - max) < 0.05) return `${roundedMax.toLocaleString("ko-KR")}㎡`;
  return `${(Math.round(min * 10) / 10).toLocaleString("ko-KR")}~${roundedMax.toLocaleString("ko-KR")}㎡`;
}

function evidencePosition(e){return e.page ? "PDF "+e.page+"쪽" : "문서 구역 "+(e.section+1);}
function formatWonRange(min,max){return min===max||!max?Number(min).toLocaleString("ko-KR")+"원":Number(min).toLocaleString("ko-KR")+"~"+Number(max).toLocaleString("ko-KR")+"원";}
function formatTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "갱신시각 미정";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function phaseLabel(id) {
  return ({ active: "분양중·예정", open: "접수중", upcoming: "분양예정", announced: "신규단지", closed: "마감단지" })[id] || "전체";
}

function safeOfficialUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "https://www.applyhome.co.kr/";
  } catch { return "https://www.applyhome.co.kr/"; }
}

function safeFilename(value) {
  return String(value || "분양일정").replace(/[\\/:*?\"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "분양일정";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function escapeAttribute(value) { return escapeHtml(value).replace(/`/g, "&#96;"); }

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function persistJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Storage can be unavailable in private browsing. */ }
}

mountDiscoveryControls(document,{search:'#searchForm [type=submit]',filter:'#toggleAdvanced',submit:'.hn-filter-done'});
