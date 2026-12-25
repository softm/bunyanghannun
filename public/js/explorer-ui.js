import {bindConditionIndicator} from './condition-indicator.mjs';
import {mountFilterPopup,mountCompareTray,mapIcon} from "./vendor/hannun-map-web/src/index.mjs";
// Presentation only. The official notice, pricing, location and comparison models
// remain owned by app/domain/atlas and the existing data modules.
export function setupExplorer({refreshMap, closeDetail, onCompare}) {
  const feed=document.getElementById("feedView"), listing=document.getElementById("explorerListing");
  const grab=document.getElementById("listGrabber"), scroll=document.getElementById("listingScroll");
  let level=0, pointer=null, suppressClick=false, lastHeight=0;
  const levels=["목록 펼치기","목록 더 펼치기","목록 접기"];
  function measure(){
    const top=feed.getBoundingClientRect().top;
    const nav=document.querySelector(".bottom-nav");
    const navHeight=nav&&getComputedStyle(nav).display!=="none"?nav.offsetHeight:0;
    const ad=parseFloat(getComputedStyle(document.body).getPropertyValue("--adfit-bottom-ad-space"))||0;
    const available=Math.max(310,Math.round(window.innerHeight-Math.max(0,top)-navHeight-ad));
    if(available!==lastHeight){lastHeight=available;feed.style.setProperty("--explorer-height",available+"px");}
  }
  function setLevel(next){
    level=Math.max(0,Math.min(2,next));feed.dataset.sheetLevel=String(level);
    grab.querySelector("b").textContent=levels[level];grab.setAttribute("aria-expanded",String(level>0));
    grab.setAttribute("aria-label",levels[level]);scroll.inert=level===0&&matchMedia("(max-width:850px)").matches&&feed.dataset.mode!=="list";
    listing.style.removeProperty("--sheet-drag-height");refreshMap();
  }
  const mobile=()=>matchMedia("(max-width:850px)").matches&&feed.dataset.mode!=="list"&&feed.dataset.mode!=="full";
  grab.addEventListener("pointerdown",e=>{
    if(!mobile()||e.button!==0)return;
    pointer={id:e.pointerId,y:e.clientY,height:listing.getBoundingClientRect().height,moved:false};grab.setPointerCapture(e.pointerId);
  });
  grab.addEventListener("pointermove",e=>{
    if(!pointer||e.pointerId!==pointer.id)return;
    const delta=pointer.y-e.clientY;
    if(Math.abs(delta)>9)pointer.moved=true;
    if(pointer.moved){ listing.style.setProperty("--sheet-drag-height",Math.max(94,Math.min(feed.clientHeight-70,pointer.height+delta))+"px");refreshMap(); }
  });
  function end(e,cancelled=false){
    if(!pointer||e.pointerId!==pointer.id)return;
    const delta=pointer.y-e.clientY, moved=pointer.moved;pointer=null;
    suppressClick=moved;if(moved&&!cancelled)setLevel(level+(delta>24?1:delta<-24?-1:0));else setLevel(level);
    if(moved)setTimeout(()=>{suppressClick=false;},250);
  }
  grab.addEventListener("pointerup",e=>end(e));grab.addEventListener("pointercancel",e=>end(e,true));
  grab.addEventListener("click",()=>{if(!suppressClick)setLevel((level+1)%3);});
  grab.addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","Home","End"].includes(e.key)){e.preventDefault();setLevel(e.key==="Home"?0:e.key==="End"?2:level+(e.key==="ArrowUp"?1:-1));}});
  const resize=()=>{measure();setLevel(level);};window.addEventListener("resize",resize);window.visualViewport?.addEventListener("resize",measure);
  const observer=new ResizeObserver(measure);for(const node of [document.querySelector(".app-header"),document.querySelector(".data-banner"),document.querySelector(".view-tabs"),document.querySelector(".explore-top"),document.querySelector(".bottom-nav")])if(node)observer.observe(node);
  new MutationObserver(()=>{setLevel(level);measure();}).observe(feed,{attributes:true,attributeFilter:["data-mode","hidden"]});
  for(const id of ["openCompareTray","compareNav","mobileCompareNav"])document.getElementById(id).addEventListener("click",onCompare);
  const toggle=document.getElementById("toggleAdvanced"),advanced=document.getElementById("advancedFilters");
  advanced.hidden=false;
  const filter=mountFilterPopup({content:advanced,title:"분양 상세 조건",closeLabel:"닫기"});
  let active=false;
  const badge=bindConditionIndicator(toggle,mapIcon);
  function sync(){badge.update({active,map:feed.dataset.mode!=="list",search:!feed.hidden,expanded:filter.element.open});}
  new MutationObserver(sync).observe(feed,{attributes:true,attributeFilter:["data-mode","hidden"]});
  new MutationObserver(sync).observe(filter.element,{attributes:true,attributeFilter:["open"]});
  toggle.prepend(mapIcon(document,"filter"));
  toggle.setAttribute("aria-haspopup","dialog");
  toggle.addEventListener("click",()=>{if(filter.open(toggle))toggle.setAttribute("aria-expanded","true");});
  filter.element.addEventListener("close",()=>toggle.setAttribute("aria-expanded","false"));
  for(const button of document.querySelectorAll("[data-list-style]")){
    const label=button.textContent.trim();
    button.setAttribute("aria-label",label);button.title=label;
    button.prepend(mapIcon(document,button.dataset.listStyle==="cards"?"cards":"rows"));
  }
  const trayHost=document.createElement("div");
  trayHost.id="commonCompareOverlay";trayHost.dataset.hannunMap="";
  document.querySelector("#feedView .atlas").append(trayHost);
  const tray=mountCompareTray(trayHost,{onOpen:onCompare,label:"관심 단지 비교함"});
  new MutationObserver(()=>{
    if(feed.dataset.detailOpen==="true"||feed.hidden)tray.collapse();
  }).observe(feed,{attributes:true,attributeFilter:["data-detail-open","hidden"]});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&feed.dataset.detailOpen==="true"&&!document.querySelector("dialog:modal")){e.preventDefault();e.stopImmediatePropagation();closeDetail();}},true);
  setLevel(0);measure();
  return {setConditions(value){active=value;sync();},measure,setLevel,closeFilters:()=>filter.close(),updateTray:items=>{tray.update(items);if(feed.dataset.detailOpen==="true")tray.collapse();},expandForResults(){if(mobile()&&level===0)setLevel(1);}};
}
