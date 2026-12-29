import {createCollectionMenu} from './comparison-workspace.mjs';
import {mountCareTools} from './care-tools.mjs';
import {mountMapUI} from './ui.mjs';

// Service data, marker rendering, original form listeners and per-card actions
// remain owned by the host. One common controller drives the visible workspace.
import {mapIcon} from './icons.mjs';

// Mount a service with native data/SDK handlers in the shared workspace.
// All selectors are supplied by the service. Keep form controls and links live.
export function mountServiceWorkspace({host,title,canvas,list,input,filters,detail,select,close,
  controls,menu,compare,saved,workspace,map,refresh,modeChanged,viewChanged,searchForm,
  rowSelector,actionSelector,initialView,header,footer,history=false,onScrollSelect,shortcuts=[],actions=[],findLabel='찾기',
  compareSelector,favoriteSelector,shareKeys=[],onBack,info,onListReady,extraMenu=[],care}) {
  const q=(node,selector)=>node.querySelector(selector);
  const mobile=matchMedia('(max-width:1000px)');
  const home={listParent:list.parentNode,listNext:list.nextSibling,detailParent:detail.parentNode,detailNext:detail.nextSibling};
  const life=new AbortController();
  const signal=life.signal;
  const mapInfo=document.createElement('span'),actionBar=document.createElement('div');
  const icon=name=>mapIcon(document,name);
  const dock=document.createElement('div');
  dock.className='service-bar';
  const button=(label,run)=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=label;b.onclick=run;dock.append(b);return b;
  };
  const goFind=a=>{if(a.root.dataset.workspace!=='search')a.setWorkspace('search');else a.setMode('map')};
  const collections=care?.collectionMenu;
  const [favoriteNav,compareNav]=collections?createCollectionMenu(kind=>{
    ui.closeDetail();
    const key=kind==='favorites'?'favorites':'compared';
    if(care.savedKind()!==key)care.switchSaved(key);
    ui.setWorkspace('saved');
    if(ui.root.dataset.mode!=='list')ui.setMode('list');
  }):[saved,{label:'비교함',icon:'compare',run:compare}];
  const savedButton=button(favoriteNav.label,()=>favoriteNav.run(ui));
  const compareButton=button(compareNav.label,compareNav.run);
  if(collections)compareButton.dataset.section='comparison';
  const filterDialog=document.createElement('dialog');
  filterDialog.className='service-filters';
  filterDialog.setAttribute('aria-label','검색 조건');
  const done=document.createElement('button');
  done.type='button';done.textContent='결과 보기';done.onclick=()=>filterDialog.close();
  document.body.append(filterDialog);
  filterDialog.append(done);
  function filter(){
    if(care&&!filterDialog.contains(filters))filterDialog.insertBefore(filters,done);
    if(!care&&(!mobile.matches||root.dataset.mode==='list')){filters.querySelector('select,button,input')?.focus();return}
    filterDialog.showModal();moveChips();
  }
  button('필터',filter);
  [favoriteNav.icon,compareNav.icon,'filter'].forEach((key,i)=>dock.children[i].prepend(icon(key)));
  const findButton=button(findLabel,()=>goFind(ui));
  findButton.prepend(icon('search'));findButton.dataset.section='search';
  savedButton.dataset.section='saved';
  const heading=document.createElement('strong');
  heading.textContent='검색 조건';
  filterDialog.prepend(heading);
  if(care){
    filterDialog.classList.add('hn-care-filter');
    const dismiss=document.createElement('button');
    dismiss.type='button';dismiss.textContent='×';dismiss.setAttribute('aria-label','검색 조건 닫기');
    dismiss.onclick=()=>filterDialog.close();heading.append(dismiss);
    filterDialog.addEventListener('close',()=>{
      if(!signal.aborted&&(!mobile.matches||root.dataset.mode==='list'))q(root,'.hn-sidebar-controls').append(filters);
    });
  }
  const jump=selector=>{
    filter();
    const field=filters.querySelector(selector);
    if(field){field.scrollIntoView({block:'nearest'});field.focus()}
  };
  let prior;
  function switchWorkspace(next,a,previous){
    if(previous.workspace==='search') prior={mode:a.root.dataset.mode,sheet:previous.sheet,top:scroller.scrollTop,left:scroller.scrollLeft};
    if(next==='saved'&&mobile.matches)a.setMode('list');
    if(next==='search'&&prior){a.setMode(prior.mode);a.setSheet(prior.sheet)}
    workspace?.(next,a,previous);
    if(next==='search'&&prior){
      const position=prior;prior=null;
      requestAnimationFrame(()=>{if(!signal.aborted&&a.root.dataset.workspace==='search')scroller.scrollTo(position.left,position.top)});
    }
  }
  const actionLinks=new Map();
  function refreshActions(){
    for(const spec of actions){
      const target=detail.querySelector(spec.selector);
      let b=actionLinks.get(spec);
      if(!b){
        b=document.createElement('button');b.type='button';
        b.addEventListener('click',()=>detail.querySelector(spec.selector)?.click(),{signal});
        actionLinks.set(spec,b);actionBar.append(b);
      }
      b.hidden=!target||target.hidden;
      if(b.hidden)continue;
      b.disabled=!!target.disabled;
      const pressed=target.getAttribute('aria-pressed')==='true'||!!spec.pressed?.(target);
      const label=pressed&&spec.active?spec.active:spec.label;
      if(spec.active)b.setAttribute('aria-pressed',String(pressed));
      if(b.dataset.label!==label){b.dataset.label=label;b.replaceChildren(icon(pressed?'check':spec.icon),document.createTextNode(label))}
    }
    actionBar.parentElement.hidden=![...actionBar.children].some(el=>!el.hidden);
  }
  function decorate(card,index){
    card.classList.add('hn-service-card');
    if(care?.layout)for(const [role,selector] of Object.entries(care.cardParts||{})){
      for(const el of card.querySelectorAll(selector))el.classList.add('hn-care-'+role);
    }
    if(card.tagName!=='TR'){
      const rank=document.createElement('span');rank.className='hn-service-rank';
      rank.textContent=String(index+1);rank.setAttribute('aria-hidden','true');
      card.querySelector(':scope > .hn-service-rank')?.remove();
      card.prepend(rank);
    }
    for(const [selector,key] of [[compareSelector,'compare'],[favoriteSelector,'favorite']]){
      const control=selector&&card.querySelector(selector);
      if(!control)continue;
      control.dataset.serviceAction=key;
      if(care?.layout&&key==='favorite')control.title=control.getAttribute('aria-pressed')==='true'?'즐겨찾기 해제':'즐겨찾기 추가';
      if(key==='compare'&&card.tagName!=='TR'){
        // Keep the delegated native handler and accessible text, including updates.
        control.classList.add('hn-service-add');
        if(!control.title)control.title='비교함에 담기 또는 빼기';
      }
    }
  }

  let scroller,catalog=[],previous,requested,inside=false,view,mode,sheet;
  let storage;
  try{storage=localStorage}catch{}
  const ui=mountMapUI(host,{
    title,history,careLayout:!!care?.layout,returnKey:title+':workspace',savedCards:true,
    onBack:()=>{if(filterDialog.open){filterDialog.close();return true}return !!onBack?.()},
    shareFilterKeys:shareKeys,interactionProfile:'hannun',workspaceLayout:{accountIconOnly:true,header:dock,sidebarExtra:filters,mapInfo,detailActions:actionBar},
    policy:{viewport:'manual',initialSheet:'focus',pullRefresh:!!refresh},
    storage,storageKey:title+':hannun-view',searchInput:input,
    theme:{primary:'#004541',accent:'#b64c26',sidebar:'clamp(395px,30vw,610px)'},
    mobileFilters:shortcuts.map(([label,key,selector])=>({label,icon:key,run:()=>jump(selector)})),
    controls:{filter,...controls},
    // Map/list and saved collections are already reachable in the header or bottom nav.
    menu:[
      {label:'검색 조건',icon:'filter',run:filter},
      ...(collections?[{label:'비교표 보기',icon:'compare',run:compare}]:[]),
      ...menu.filter(item=>item.section!=='help'),
      ...extraMenu,
      ...menu.filter(item=>item.section==='help')
    ],
    savedLabel:favoriteNav.label,savedIcon:favoriteNav.icon,openSaved:favoriteNav.run,onWorkspace:switchWorkspace,
    bottomNav:[{label:findLabel,icon:'search',run:goFind},favoriteNav,compareNav],
    onRefresh:refresh,onSearch:()=>searchForm.requestSubmit(),
    createMap(slot){
      slot.append(canvas);
      return {
        view:()=>({center:map()?.getCenter?.()||{lat:36.4,lng:127.5},zoom:map()?.getZoom?.()||7,
          bounds:map()?.getBounds?.()||{west:124,east:132,south:33,north:39},width:slot.clientWidth,height:slot.clientHeight}),
        resize:()=>map()?.resize?.(),setView:v=>map()?.setCenter?.(v.center,v.zoom),
        // Domain adapters already own SDK listeners and grouped/price markers.
        on:()=>()=>{},patch(){}
      };
    },
    source:()=>({items:catalog}),
    card(row){
      const fragment=document.createDocumentFragment();
      for(const child of row.action.childNodes)fragment.append(child.cloneNode(true));
      return fragment;
    },
    detail(row){
      if(!inside && requested!==row.id){
        requested=row.id;
        queueMicrotask(()=>{if(requested===row.id&&panel.open)select(row.id)});
      }
      return detail;
    },
    render(state){
      if(state.reason==='scroll-active'&&state.selectedId)onScrollSelect?.(state.selectedId);
      if(!scroller||previous===state.items)return;
      previous=state.items;
      // Keep the service's semantic cards, ad positions, table and action
      // siblings. Only the primary button belongs to the common selector.
      const buttons=Array.from(scroller.querySelectorAll('.hn-row'));
      for(const [i,row] of state.items.entries()){
        const button=buttons[i],old=row.action;
        for(const attr of old.attributes)if(!['class','data-id','aria-current'].includes(attr.name))button.setAttribute(attr.name,attr.value);
        button.classList.add(...old.classList);
        button.dataset.id=row.id;
        old.replaceWith(button);
        row.action=button;
      }
      // An early mode change may reuse the existing list without painting rows.
      // Detaching that list would make the following atomic move invalid.
      if(list.parentNode===scroller&&scroller.childNodes.length===1)return;
      if(scroller.moveBefore&&scroller.isConnected&&list.isConnected&&!scroller.contains(list)){
        scroller.replaceChildren();
        scroller.moveBefore(list,null);
      }else scroller.replaceChildren(list);
    }
  });
  const {root}=ui;
  const status=document.createElement('span');
  status.className='hn-service-status';status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');mapInfo.append(status);
  const place=document.createElement('div');
  place.hidden=true;host.append(place);
  // Keep existing ad frames connected when the common list swaps row buttons.
  function park(){
    if(place.moveBefore&&list.isConnected&&scroller.contains(list))place.moveBefore(list,null);
  }
  const panel=q(root,'.hn-detail');scroller=q(root,'.hn-list');
  scroller.append(list);
  root.classList.add('service-ui');
  root.dataset.serviceWorkspace='true';
  if(care)root.dataset.care='true';
  const careTools=care?mountCareTools({root,care,title,signal,compare}):null;
  const detailObserver=new MutationObserver(refreshActions);
  detailObserver.observe(detail,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-pressed','disabled','hidden','open'],characterData:true});
  refreshActions();
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  let recognition;
  if(Recognition){
    const mic=document.createElement('button');mic.type='button';mic.className='hn-service-mic';
    mic.setAttribute('aria-label','음성 검색');mic.append(icon('mic'));
    q(root,'.hn-search').append(mic);
    mic.onclick=()=>{
      try{
        if(recognition){recognition.abort();return}
        recognition=new Recognition();recognition.lang='ko-KR';
        recognition.onresult=e=>{input.value=e.results[0][0].transcript;input.dispatchEvent(new Event('input',{bubbles:true}));searchForm.requestSubmit()};
        recognition.onerror=e=>{if(e.error!=='aborted')ui.toast('음성 인식을 사용할 수 없습니다. 검색어를 입력해 주세요.')};
        recognition.onend=()=>{recognition=null;mic.setAttribute('aria-pressed','false')};
        recognition.start();mic.setAttribute('aria-pressed','true');
      }catch{recognition=null;ui.toast('음성 검색을 시작할 수 없습니다.')}
    };
  }
  if(header)q(root,'.hn-header').append(header);
  if(footer)q(root,'.hn-panel').append(footer);
  q(root,'.hn-tools').append(dock);
  q(root,'.hn-search').addEventListener('focusin',()=>{if(mobile.matches)ui.setSheet('focus')});
  const sidebar=q(root,'.hn-sidebar-controls');
  const shortcutsBar=document.createElement('div');
  shortcutsBar.className='hn-care-shortcuts';
  shortcutsBar.setAttribute('role','group');
  shortcutsBar.setAttribute('aria-label','빠른 검색 조건');
  const chips=care?.quick?filters.querySelector('.hn-active-filters'):null;
  const anchor=document.createComment('applied filter position');
  chips?.before(anchor);
  const quickActions=[];
  if(care?.quick){
    sidebar.prepend(shortcutsBar);
    for(const [label,key,selector] of [['필터','filter',null],...shortcuts]){
      const b=document.createElement('button');b.type='button';
      b.append(icon(key),document.createTextNode(label));
      b.setAttribute('aria-haspopup','dialog');
      b.onclick=()=>selector?jump(selector):filter();
      shortcutsBar.append(b);
      quickActions.push({b,label,selector});
    }
  }
  function syncShortcuts(){
    for(const {b,label,selector} of quickActions){
      const field=selector&&filters.querySelector(selector);
      const option=field?.selectedOptions?.[0];
      const active=selector?!!option&&field.selectedIndex>0:!!chips&&!chips.hidden;
      const value=option?.textContent.trim();
      b.lastChild.textContent=active&&value?value:label;
      b.setAttribute('aria-label',active&&value?label+' '+value:label);
      b.setAttribute('aria-pressed',String(active));
    }
  }
  function moveChips(){
    if(!chips)return;
    if(mobile.matches&&root.dataset.mode==='list'&&!filterDialog.open)shortcutsBar.after(chips);
    else anchor.after(chips);
  }
  filterDialog.addEventListener('close',moveChips,{signal});
  const adapt=()=>{
    if(filterDialog.open)filterDialog.close();
    if(mobile.matches&&root.dataset.mode!=='list')filterDialog.insertBefore(filters,done);
    else q(root,'.hn-sidebar-controls').append(filters);
    moveChips();syncShortcuts();
    if(mobile.matches)q(root,'.hn-tools').append(dock);
    else q(root,'.hn-header').insertBefore(dock,q(root,'.hn-segment'));
  };
  mobile.addEventListener('change',adapt,{signal});adapt();
  if(initialView)ui.setView(initialView);
  function reflect(){
    const next=root.dataset;
    if(mode!==next.mode){mode=next.mode;adapt();modeChanged?.(mode);requestAnimationFrame(()=>map()?.resize?.())}
    if(sheet!==next.sheet){sheet=next.sheet;modeChanged?.(next.mode)}
    if(view!==next.view){view=next.view;viewChanged?.(view)}
    findButton.setAttribute('aria-pressed',String(next.workspace==='search'));
    const nav=root.querySelectorAll('.hn-bottomnav button');
    if(!collections)nav.forEach((item,index)=>item.setAttribute('aria-current',(index===0&&next.workspace==='search')||(index===1&&next.workspace==='saved')?'page':'false'));
    const comparison=collections&&next.collectionKind==='comparison';
    savedButton.setAttribute('aria-pressed',String(next.workspace==='saved'&&!comparison));
    if(collections)compareButton.setAttribute('aria-pressed',String(next.workspace==='saved'&&comparison));
  }
  const layoutObserver=new MutationObserver(reflect);layoutObserver.observe(root,{attributes:true,attributeFilter:['data-mode','data-view','data-workspace','data-sheet','data-collection-kind']});
  panel.addEventListener('close',()=>{if(!panel.open){requested=null;close()}});
  detail.addEventListener('close',()=>{if(!detail.open&&panel.open)ui.closeDetail()},{signal});
  q(root,'.hn-grip').addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.preventDefault();
    if(e.key.startsWith('Arrow'))return;

    ui.setSheet(e.key==='Home'?'focus':'list');
  });
  function open(id){
    if(!id||requested===String(id)&&panel.open)return;
    if(pending){deferred=id;return}
    inside=true;
    try{
      if(ui.controller.select(String(id),'marker'))requested=String(id);
      else if(!panel.open&&panel.contains(detail))document.body.append(detail);
    }finally{inside=false}
  }
  let generation=0,pending=false,deferred,parkedPosition;
  function sync(rows,selected){
    const nodes=[...list.querySelectorAll(rowSelector)];
    nodes.forEach(decorate);
    careTools?.update(rows,nodes);syncShortcuts();
    if(care)done.textContent=(care.count?.()??rows.length).toLocaleString('ko-KR')+'건 결과 보기';
    status.textContent=info?.()||((root.dataset.workspace==='saved'?(root.dataset.collectionKind==='comparison'?compareNav.label:favoriteNav.label):findLabel)+' · '+rows.length.toLocaleString('ko-KR')+'건');
    list.toggleAttribute('data-saved-cards',root.dataset.workspace==='saved');
    list.querySelector(':scope > .hn-service-empty')?.remove();
    if(!nodes.length&&!list.textContent.trim()&&list.childElementCount===0){
      const empty=document.createElement('p');empty.className='hn-service-empty';
      empty.textContent=root.dataset.workspace==='saved'?'저장한 항목이 없습니다.':'검색 조건을 변경해 보세요.';
      list.append(empty);
    }
    catalog=rows.flatMap((row,i)=>{
      const action=nodes[i]?.querySelector(actionSelector);
      return action?[{id:String(row.id),name:row.name||row.title,action}]:[];
    });
    const ticket=++generation;
    pending=true;
    // Multiple syncs can overlap while the only list is parked outside its scroll port.
    // Do not replace the last real position with the empty container's zero.
    if(!place.contains(list)||!parkedPosition)parkedPosition={top:scroller.scrollTop,left:scroller.scrollLeft};
    const {top,left}=parkedPosition;
    park();
    ui.search({text:input.value},{scope:root.dataset.workspace==='saved'?'saved':'query',preserveSelection:true}).then(()=>{
      if(signal.aborted||ticket!==generation)return;
      pending=false;
      if(place.contains(list))scroller.moveBefore(list,null);
      parkedPosition=null;
      scroller.scrollTop=top;scroller.scrollLeft=left;
      const target=deferred||selected;
      deferred=null;
      if(target&&(!panel.open||requested!==String(target)))open(target);
      if(!panel.open&&!signal.aborted&&ticket===generation)onListReady?.(scroller);
    });
  }
  reflect();
  const bridge={handleBack:()=>ui.handleBack()};
  if(history)window.hannunMapHost=bridge;
  const destroy=ui.destroy;
  ui.destroy=()=>{
    if(signal.aborted)return;
    if(chips){anchor.after(chips);anchor.remove()}life.abort();detailObserver.disconnect();layoutObserver.disconnect();recognition?.abort();
    filterDialog.remove();place.remove();
    for(const [node,parent,next] of [[list,home.listParent,home.listNext],[detail,home.detailParent,home.detailNext]]){
      if(parent&&parent!==node)parent.insertBefore(node,next?.parentNode===parent?next:null);
    }
    if(window.hannunMapHost===bridge)delete window.hannunMapHost;
    destroy();
  };
  function writeView(params){
    const {mode,view}=root.dataset;
    params.set('mode',mode);
    if(mode==='list')params.set('listView',view);
    else params.delete('listView');
  }
  return {ui,sync,open,filter,scroller,writeView};
}
