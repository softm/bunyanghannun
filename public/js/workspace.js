import {mountMapUI} from './vendor/hannun-map-web/src/ui.mjs';

// Service data, marker rendering, original form listeners and per-card actions
// remain owned by the host. One common controller drives the visible workspace.
export function mountWorkspace({host,title,canvas,list,input,filters,detail,select,close,
  controls,menu,compare,saved,workspace,map,refresh,modeChanged,viewChanged,searchForm,
  rowSelector,actionSelector,initialView,header,footer,history=false,onScrollSelect}) {
  const q=(node,selector)=>node.querySelector(selector);
  const mobile=matchMedia('(max-width:1000px)');
  const dock=document.createElement('div');
  dock.className='service-bar';
  const button=(label,run)=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=label;b.onclick=run;dock.append(b);return b;
  };
  const savedButton=button(saved.label,()=>saved.run(ui));
  button('비교함',compare);
  const filterDialog=document.createElement('dialog');
  filterDialog.className='service-filters';
  filterDialog.setAttribute('aria-label','검색 조건');
  const done=document.createElement('button');
  done.type='button';done.textContent='결과 보기';done.onclick=()=>filterDialog.close();
  document.body.append(filterDialog);
  filterDialog.append(done);
  function filter(){
    if(!mobile.matches||root.dataset.mode==='list'){filters.querySelector('select,button,input')?.focus();return}
    filterDialog.showModal();
  }
  button('필터',filter);

  let scroller,catalog=[],previous,requested,inside=false,view,mode;
  let storage;
  try{storage=localStorage}catch{}
  const ui=mountMapUI(host,{
    title,history,interactionProfile:'hannun',workspaceLayout:{accountIconOnly:true,header:dock,sidebarExtra:filters},
    policy:{viewport:'manual',initialSheet:'focus',pullRefresh:!!refresh},
    storage,storageKey:title+':hannun-view',searchInput:input,
    theme:{primary:'#075b52',accent:'#b65320',sidebar:'clamp(382px,31vw,490px)'},
    mobileFilters:[{icon:'filter',label:'조건',run:filter}],
    controls:{share:false,filter,...controls},
    menu:[{icon:'search',label:'지도에서 찾기',run:a=>{a.setWorkspace('search');a.setMode('map')}},
      {icon:'list',label:'목록 보기',run:a=>a.setMode('list')},saved,
      {label:'비교함 보기',icon:'compare',run:compare},{label:'검색 조건',icon:'filter',run:filter},...menu],
    savedLabel:saved.label,openSaved:saved.run,onWorkspace:workspace,
    bottomNav:[{label:'지도',icon:'map',run:a=>a.setMode('map')},saved,{label:'비교함',icon:'compare',run:compare}],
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
      if(scroller.moveBefore&&list.isConnected){
        scroller.replaceChildren();
        scroller.moveBefore(list,null);
      }else scroller.replaceChildren(list);
    }
  });
  const {root}=ui;
  const place=document.createElement('div');
  place.hidden=true;host.append(place);
  // Keep existing ad frames connected when the common list swaps row buttons.
  function park(){
    if(place.moveBefore&&list.isConnected&&scroller.contains(list))place.moveBefore(list,null);
  }
  const panel=q(root,'.hn-detail');scroller=q(root,'.hn-list');
  scroller.append(list);
  root.classList.add('service-ui');
  if(header)q(root,'.hn-header').append(header);
  if(footer)q(root,'.hn-panel').append(footer);
  q(root,'.hn-tools').append(dock);
  q(root,'.hn-search').addEventListener('focusin',()=>{if(mobile.matches)ui.setSheet('focus')});
  const adapt=()=>{
    if(filterDialog.open)filterDialog.close();
    if(mobile.matches&&root.dataset.mode!=='list')filterDialog.insertBefore(filters,done);
    else q(root,'.hn-sidebar-controls').append(filters);
    if(mobile.matches)q(root,'.hn-tools').append(dock);
    else q(root,'.hn-header').insertBefore(dock,q(root,'.hn-segment'));
  };
  mobile.addEventListener('change',adapt);adapt();
  if(initialView)ui.setView(initialView);
  function reflect(){
    const next=root.dataset;
    if(mode!==next.mode){mode=next.mode;adapt();modeChanged?.(mode);requestAnimationFrame(()=>map()?.resize?.())}
    if(view!==next.view){view=next.view;viewChanged?.(view)}
    savedButton.setAttribute('aria-pressed',String(next.workspace==='saved'));
  }
  new MutationObserver(reflect).observe(root,{attributes:true,attributeFilter:['data-mode','data-view','data-workspace']});
  panel.addEventListener('close',()=>{if(!panel.open){requested=null;close()}});
  detail.addEventListener('close',()=>{if(!detail.open&&panel.open)ui.closeDetail()});
  q(root,'.hn-grip').addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.preventDefault();
    const levels=['focus','split','list'],i=levels.indexOf(root.dataset.sheet);
    ui.setSheet(e.key==='Home'?'focus':e.key==='End'?'list':levels[Math.max(0,Math.min(2,i+(e.key==='ArrowUp'?1:-1)))]);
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
  let generation=0,pending=false,deferred;
  function sync(rows,selected){
    const nodes=[...list.querySelectorAll(rowSelector)];
    catalog=rows.flatMap((row,i)=>{
      const action=nodes[i]?.querySelector(actionSelector);
      return action?[{id:String(row.id),name:row.name||row.title,action}]:[];
    });
    const ticket=++generation;
    pending=true;
    const top=scroller.scrollTop,left=scroller.scrollLeft;
    park();
    ui.search({text:input.value},{scope:root.dataset.workspace==='saved'?'saved':'query',preserveSelection:true}).then(()=>{
      if(ticket!==generation)return;
      pending=false;
      if(place.contains(list))scroller.moveBefore(list,null);
      scroller.scrollTop=top;scroller.scrollLeft=left;
      const target=deferred||selected;
      deferred=null;
      if(target&&(!panel.open||requested!==String(target)))open(target);
    });
  }
  reflect();
  if(history)window.hannunMapHost={handleBack:()=>ui.handleBack()};
  return {ui,sync,open,filter,scroller};
}
