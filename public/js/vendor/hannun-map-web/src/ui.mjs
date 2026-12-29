import {openLinkActions} from './link-actions.mjs'
import {createSavedOrderHandle} from './saved-order.mjs'
import { createMapShareUrl, createReturnStore } from './session.mjs'
import { mapIcon } from './icons.mjs'
import { createMapController } from './controller.mjs'
import { createSheetState } from './sheet.mjs'
import { pickSearchScrollRow } from './scroll.mjs'
import { visibleRect } from './popup.mjs'
import { swipeStep, isTap, pullDistance, readingStage } from './interaction.mjs'

const views = ['cards','rows','compact']
const modes = ['focus','map','split','list']
export function resolveListView(href, saved) {
  try {
    const params = new URL(href).searchParams
    const view = params.get('listView')
    if (params.get('mode') === 'list' && views.includes(view)) return view
  } catch {}
  return views.includes(saved) ? saved : 'cards'
}

export function mountMapUI(host, {
  title='한눈 지도', createMap, source, menu=[], card, detail, theme={}, storage, storageKey,
  history=false, href=host.ownerDocument.location.href, ...options
}) {
  if (host.querySelector(':scope > [data-hannun-map]')) throw Error('Already mounted')
  const allowedWorkspaces=options.sharedWorkspace?['search','saved','shared']:['search','saved']
  const enhanced=options.interactionProfile==='hannun', workspaceLayout=enhanced&&options.workspaceLayout, policy=options.policy??{}, controls=options.controls??{}
  const doc=host.ownerDocument, win=doc.defaultView
  const life=new win.AbortController()
  const on=(node,type,fn,opts={})=>node.addEventListener(type,fn,{...opts,signal:life.signal})
  const root=doc.createElement('div')
  root.setAttribute('data-hannun-map','')
  if(options.careLayout)root.dataset.careLayout='true'
  root.innerHTML=`
    <header class="hn-header">
      <button class="hn-toggle" aria-expanded="false" aria-label="메뉴">☰</button>
      <strong class="hn-brand"></strong>
      <form class="hn-search" role="search"><input type="search" aria-label="검색어" placeholder="이름 또는 지역 검색"><button>검색</button></form>
      <button class="hn-mode"></button>
    </header>
    <nav class="hn-menu" aria-label="서비스 메뉴" hidden></nav>
    <div class="hn-stage">
      <div class="hn-canvas" aria-label="지도"></div>
      <button class="hn-research">↻ 이 지역 재검색</button>
      <section class="hn-panel" aria-label="검색 결과">
        <button class="hn-grip" aria-label="목록 높이 조절"><span></span></button>
        <div class="hn-tools"><strong class="hn-count"></strong><div class="hn-views" role="group" aria-label="목록 보기"></div></div>
        <div class="hn-pull" role="status" hidden></div>
        <div class="hn-list" tabindex="0" aria-label="장소 목록"></div>
      </section>
      <div class="hn-feedback" role="status" hidden><span></span><button hidden>다시 시도</button></div>
    </div>
    <dialog class="hn-detail" aria-label="장소 상세">
      <div class="hn-bar"><strong></strong><button class="hn-expand">전체 보기</button><button class="hn-close" aria-label="상세 닫기">×</button></div>
      <div class="hn-content"></div>
      <div class="hn-foot"><button class="hn-prev">이전</button><span></span><button class="hn-next">다음</button></div>
    </dialog>
    <dialog class="hn-confirm" aria-label="확인"><p></p><div class="hn-foot"><button>취소</button><button>확인</button></div></dialog>
    <div class="hn-toast" role="status" hidden></div>`
  for(const b of root.querySelectorAll('button')) b.type=b.closest('form')?'submit':'button'
  const get=key=>root.querySelector('.hn-'+key)
  const list=get('list'), canvas=get('canvas'), panel=get('panel'), grip=get('grip')
  let input=get('search').querySelector('input');const dialog=get('detail'), content=get('content')
  const nav=get('menu'), toggle=get('toggle'), confirmBox=get('confirm')
  const sheet=createSheetState()
  if(enhanced)sheet.set(policy.initialSheet??'focus')
  let scrollFrame=0, suppressUntil=0, scrollIntent=false, rememberedAnchor, surface='split', pointerTap
  const horizontal=()=>enhanced&&mobile.matches&&!landscape.matches&&mode==='map'&&sheet.state()==='split'&&view==='cards'
  let hud,shareNode,segment,float,filterRow,bottom,workspace='search',returnStore
  if(enhanced&&options.returnKey&&storage)returnStore=createReturnStore({storage,key:options.returnKey})
  function iconButton(icon,label,fn,text=''){
    const b=button(text);b.prepend(mapIcon(doc,icon));b.setAttribute('aria-label',label);on(b,'click',fn);return b
  }
  const mobile=win.matchMedia('(max-width: 1000px)')
  const landscape=win.matchMedia('(max-width: 1000px) and (max-height: 600px) and (orientation: landscape)')
  // A service-scoped key survives same-tab account navigation; no crypto.randomUUID
  // dependency for ordinary history on older WebViews or non-secure previews.
  const historyKey='hn-'+(options.returnKey??win.crypto?.randomUUID?.()??Math.random().toString(36).slice(2))
  let historyClosing=false
  let saved
  try { if(storageKey) saved=storage?.getItem(storageKey) } catch {}
  let view=resolveListView(href,saved), mode='map'
  try { if(new URL(href).searchParams.get('mode')==='list')mode='list' } catch {}
  let reading='expanded',lastReadTop=0,pull=null,refreshing=false,readSuppressed=0,upDistance=0
  let rows=[], buttons=new Map(), selected=null, trigger, position, touch, drag
  let dead=false, version=0, toastTimer, resolveConfirm, restoring=false, lastState
  function setTheme(values) {
    for(const key of ['primary','accent','surface','text','radius','sidebar','font','detail-width']) {
      if(Object.hasOwn(values,key))root.style.setProperty('--hn-'+key,values[key])
    }
  }
  setTheme(theme)
  get('brand').textContent=title
  host.append(root)
  if(enhanced){
    root.dataset.profile='hannun'
    toggle.replaceChildren(mapIcon(doc,'menu'))
    get('close').replaceChildren(mapIcon(doc,'close'))
    get('research').replaceChildren(mapIcon(doc,'refresh'),doc.createTextNode(' 이 지역 재검색'))
    segment=doc.createElement('div');segment.className='hn-segment'
    for(const type of ['list','map']){const b=iconButton(type,type==='list'?'목록 모드':'지도 모드',()=>setMode(type),type==='list'?'목록':'지도');b.dataset.mode=type;segment.append(b)}
    get('mode').hidden=true;get('header').append(segment)
    hud=doc.createElement('div');hud.className='hn-hud';get('stage').append(hud)
    shareNode=doc.createElement('div');shareNode.className='hn-share';get('stage').append(shareNode)
    filterRow=doc.createElement('div');filterRow.className='hn-filterrow';get('stage').append(filterRow)
    float=doc.createElement('div');float.className='hn-float';get('stage').append(float)
    float.append(iconButton('list','목록 열기',()=>setSheet(sheet.state()==='focus'?'split':'focus'),'목록'),iconButton(options.savedIcon||'saved',options.savedLabel||'담은 장소',()=>workspace==='saved'?setWorkspace('search'):options.openSaved?options.openSaved(api):setWorkspace('saved'),options.savedLabel||'담은 장소'),iconButton('more','더보기',()=>showMenu(nav.hidden),'더보기'))
    float.children[1].hidden=!options.onWorkspace&&!controls.saved
    bottom=doc.createElement('nav');bottom.className='hn-bottomnav';bottom.setAttribute('aria-label','주요 메뉴');root.append(bottom)
    const destinations=[...(options.bottomNav??[])]
    if(options.careLayout&&controls.filter&&destinations.length===3){
      destinations.splice(2,0,{icon:'filter',label:'필터',run:a=>controls.filter(a)})
    }
    for(const action of destinations){
      const b=iconButton(action.icon??'more',action.label,()=>action.run(api),action.label)
      if(action.collection)b.dataset.destination=action.collection
      bottom.append(b)
    }
    bottom.hidden=!bottom.children.length
  }
  // Optional full-width desktop workspace. Move the original nodes (not clones)
  // so service listeners, form state, keyboard focus and mobile layout survive.
  if(workspaceLayout){
    root.dataset.layout='workspace'
    const slots=workspaceLayout
    // Keep the account component's focus, profile picture and authenticated menu intact.
    if(slots.accountIconOnly)root.dataset.accountIconOnly='true'
    const sidebar=doc.createElement('div');sidebar.className='hn-sidebar-controls';panel.insertBefore(sidebar,get('tools'))
    const header=get('header'), searchForm=get('search')
    const moves=[]
    function relocate(node,dest,before=null){
      if(!node)return
      const anchor=doc.createComment('hn-workspace-slot');node.before(anchor)
      moves.push({node,anchor,dest,before})
    }
    relocate(slots.header,header,segment)
    relocate(slots.sidebarTop,sidebar)
    relocate(searchForm,sidebar)
    relocate(slots.sidebarExtra,sidebar)
    function refreshWorkspace(){
      for(const {node,anchor,dest,before} of moves){
        if(mobile.matches){if(node.parentNode!==anchor.parentNode)anchor.after(node)}
        else if(node.parentNode!==dest)dest.insertBefore(node,before)
      }
    }
    refreshWorkspace();on(mobile,'change',refreshWorkspace)
    life.signal.addEventListener('abort',()=>{for(const {node,anchor} of moves){anchor.after(node);anchor.remove()}},{once:true})
    if(slots.mapInfo){const info=doc.createElement('div');info.className='hn-map-info';info.append(slots.mapInfo);get('stage').append(info)}
    if(slots.detailActions){const actions=doc.createElement('div');actions.className='hn-detail-actions';get('foot').before(actions);actions.append(slots.detailActions)}
  }
  function button(text) {
    const b=doc.createElement('button')
    b.type='button'
    b.textContent=text
    return b
  }
  // Service-specific switches stay outside the shared query schema.
  let extraConditions=options.extraConditionsActive===true
  const conditionIcon=enhanced?mapIcon(doc,'filter'):null
  if(enhanced){
    conditionIcon.classList.add('hn-condition-indicator')
    toggle.append(conditionIcon)
  }
  function syncConditions(){
    if(!enhanced||dead)return
    const visible=mobile.matches&&mode==='map'&&workspace==='search'&&nav.hidden
    const active=visible&&(extraConditions||lastState?.hasConditions||
      !!filterRow.querySelector('.hn-mobile-filter:is([aria-pressed=true],[aria-checked=true])')||
      [...root.querySelectorAll('[data-filter-count]')].some(node=>Number(node.dataset.filterCount)>0))
    conditionIcon.style.display=active?'block':'none'
    toggle.setAttribute('aria-label',active?'메뉴, 조회 조건 적용 중':'메뉴')
  }
  function setExtraConditionsActive(value){
    extraConditions=value===true
    syncConditions()
  }
  if(enhanced){
    const conditions=new win.MutationObserver(syncConditions)
    conditions.observe(root,{subtree:true,attributes:true,attributeFilter:['data-filter-count']})
    conditions.observe(filterRow,{subtree:true,attributes:true,attributeFilter:['aria-pressed','aria-checked','data-filter-count']})
    life.signal.addEventListener('abort',()=>conditions.disconnect(),{once:true})
  }
  function showMenu(open) {
    nav.hidden=!open
    toggle.setAttribute('aria-expanded',String(open))
    if(enhanced)root.dataset.menu=String(open)
    syncConditions()
    if(open&&!enhanced)nav.querySelector('button')?.focus()
  }
  const actions=menu.length?menu:[{label:'지도 보기',run:()=>setMode('map')},{label:'목록 보기',run:()=>setMode('list')}]
  for(const action of actions) {
    const b=button(action.label)
    if(workspaceLayout&&action.icon){
      b.dataset.menuIcon=action.icon
      b.prepend(mapIcon(doc,action.icon))
    }
    if(action.section==='help')b.dataset.menuSection='help'
    on(b,'click',()=>{showMenu(false);toggle.focus();action.run(api)})
    nav.append(b)
  }
  on(toggle,'click',()=>showMenu(nav.hidden))
  on(doc,'pointerdown',e=>{if(enhanced&&canvas.contains(e.target))return;if(!nav.hidden && !nav.contains(e.target) && !toggle.contains(e.target) && !filterRow?.contains(e.target) && !float?.contains(e.target))showMenu(false)})
  on(root,'keydown',e=>{if(e.key==='Escape'){if(!nav.hidden){showMenu(false);toggle.focus()}else if(enhanced&&dialog.open)closeDetail();else if(enhanced)root.dataset.search='false'}})
  if(enhanced){
    on(canvas,'pointerdown',e=>{if(!e.isPrimary){if(pointerTap)pointerTap.multi=true;return}pointerTap={id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp}})
    on(canvas,'pointermove',e=>{if(pointerTap&&Math.hypot(e.clientX-pointerTap.x,e.clientY-pointerTap.y)>10)pointerTap.moved=true})
    on(canvas,'pointercancel',()=>{pointerTap=null})
    on(canvas,'pointerup',e=>{if(isTap(pointerTap,{id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,inside:canvas.contains(e.target)})&&!e.target.closest('button')){showMenu(false);root.dataset.search='false'}pointerTap=null})
  }
  function toast(message,ms=2400) {
    const node=get('toast')
    win.clearTimeout(toastTimer)
    node.hidden=false
    node.textContent=message
    toastTimer=win.setTimeout(()=>{node.hidden=true},ms)
  }
  function confirm(message) {
    if(dead || confirmBox.open)return Promise.resolve(false)
    confirmBox.querySelector('p').textContent=message
    confirmBox.returnValue=''
    confirmBox.showModal()
    return new Promise(resolve=>{resolveConfirm=resolve})
  }
  confirmBox.querySelectorAll('button').forEach((b,i)=>on(b,'click',()=>confirmBox.close(String(i))))
  on(confirmBox,'close',()=>{resolveConfirm?.(confirmBox.returnValue==='1');resolveConfirm=null})
  function feedback(text='',retry=false) {
    const node=get('feedback')
    node.hidden=!text
    node.firstElementChild.textContent=text
    node.lastElementChild.hidden=!retry
    list.setAttribute('aria-busy',String(!!text&&!retry))
  }
  function capture() {
    if(enhanced&&list.inert&&rememberedAnchor)return rememberedAnchor
    const axis=horizontal()?'left':'top', end=axis==='left'?'right':'bottom', start=list.getBoundingClientRect()[axis]
    const children=list.children
    let lo=0,hi=children.length
    while(lo<hi){const mid=(lo+hi)>>1;if(children[mid].getBoundingClientRect()[end]<=start)lo=mid+1;else hi=mid}
    const row=children[lo]
    const anchor={scroll:axis==='left'?list.scrollLeft:list.scrollTop,id:row?.dataset.id,offset:row?row.getBoundingClientRect()[axis]-start:0,axis}
    if(enhanced&&!list.inert&&anchor.id)rememberedAnchor=anchor
    return anchor
  }
  function rebase(anchor) {
    if(!anchor)return
    if(enhanced){rememberedAnchor=anchor;if(list.inert)return}
    suppressUntil=win.performance.now()+180;scrollIntent=false
    const axis=horizontal()?'left':'top', prop=axis==='left'?'scrollLeft':'scrollTop'
    list[prop]=anchor.axis===undefined||anchor.axis===axis?anchor.scroll:0
    const row=buttons.get(anchor.id)
    if(row && (anchor.scroll>0||anchor.axis!==axis)){
      const rect=row.getBoundingClientRect()
      const offset=anchor.axis!==axis||anchor.offset<=-(axis==='left'?rect.width:rect.height)+24?0:Math.min(0,anchor.offset)
      list[prop]+=Math.ceil(rect[axis]-list.getBoundingClientRect()[axis]-offset)
    }
  }
  function setReading(next){
    if(reading===next)return
    reading=next;root.dataset.reading=next
  }
  function safeMarkerRect(){
    if(mode!=='map'||!dialog.open)return null
    const bounds=canvas.getBoundingClientRect()
    const r=visibleRect(bounds,dialog.getBoundingClientRect(),{top:mobile.matches&&sheet.state()==='focus'?110:24,left:24,right:24,bottom:32,gap:12})
    return {left:r.left-bounds.left,top:r.top-bounds.top,right:r.right-bounds.left,bottom:r.bottom-bounds.top,width:r.width,height:r.height}
  }
  function reposition(){
    if(!enhanced||!dialog.open||!selected||mode!=='map')return
    const rect=safeMarkerRect(),row=rows.find(r=>r.id===selected)
    if(row?.point&&map.focusPoint)map.focusPoint(row.point,rect)
    options.reposition?.(row,rect)
  }
  function layout(){
    syncConditions()
    root.dataset.mode=mode
    root.dataset.reading=mode==='list'?reading:'expanded'
    if(options.careLayout&&bottom){
      for(const [i,b] of [...bottom.children].entries()){
        b.setAttribute('aria-current',(i===0&&workspace==='search')||(workspace==='saved'&&(b.dataset.destination?b.dataset.destination===root.dataset.collectionKind:i===1))?'page':'false')
      }
    }
    if(enhanced){root.dataset.surface=surface;root.dataset.workspace=workspace;float.children[1].setAttribute('aria-pressed',String(workspace==='saved'));const savedText=workspace==='saved'?'검색 결과':options.savedLabel||'담은 장소';float.children[1].lastChild.textContent=savedText;float.children[1].setAttribute('aria-label',savedText)}
    root.dataset.sheet=sheet.state()
    root.dataset.view=view
    if(enhanced){for(const b of segment.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));float.hidden=!mobile.matches||mode==='list';float.firstElementChild.lastChild.textContent='목록 '+rows.length;root.dataset.menu=String(!nav.hidden)}
    get('mode').textContent=mode==='map'?'목록':'지도'
    const collapsed=mobile.matches && mode==="map"
    list.inert=enhanced&&surface==='focus'&&mode==='map'&&!mobile.matches||collapsed && ["map","focus"].includes(sheet.state())
    get("tools").inert=collapsed && sheet.state()==="focus"
    grip.setAttribute('aria-expanded',String(sheet.state()==='list'))
    for(const b of get('views').children)b.setAttribute('aria-pressed',String(b.dataset.view===view))
  }
  on(landscape,"change",()=>{if(enhanced){const a=capture();layout();rebase(a)}})
  on(mobile,"change",()=>{const a=capture();layout();if(enhanced)rebase(a)})
  function setWorkspace(next){
    if(!enhanced||!allowedWorkspaces.includes(next)||next===workspace)return
    const previous=snapshot()
    if(dialog.open)closeDetail()
    workspace=next
    refreshRowActions()
    controller.setScope(next==='search'?'query':'saved')
    layout()
    if(options.onWorkspace)options.onWorkspace(next,api,previous)
    else if(controls.saved)controls.saved(api)
  }
  function setSheet(next){const a=capture();sheet.set(next);layout();if(enhanced)rebase(a)}
  function setSurface(next){if(!['split','focus'].includes(next))return;const a=capture();surface=next;layout();rebase(a)}
  function setMode(next){
    if(!['map','list'].includes(next))return
    const anchor=capture()
    if(enhanced&&dialog.open)closeDetail()
    mode=next
    setReading('expanded');lastReadTop=list.scrollTop;upDistance=0
    layout()
    controller.setListState({mode})
    rebase(anchor)
  }
  function setView(next){
    const anchor=capture()
    view=resolveListView('',next)
    layout()
    try { if(storageKey)storage?.setItem(storageKey,view) } catch {}
    controller.setListState({listView:view})
    rebase(anchor)
  }
  for(const [i,label] of ['카드형','목록형','간단형'].entries()){
    const b=button(label),icon=['cards','rows','compact'][i]
    const caption=doc.createElement('span');caption.textContent=label
    b.replaceChildren(mapIcon(doc,icon),caption)
    b.setAttribute('aria-label',label);b.title=label
    b.dataset.view=views[i]
    on(b,'click',()=>setView(views[i]))
    get('views').append(b)
  }
  on(get('mode'),'click',()=>setMode(mode==='map'?'list':'map'))
  on(grip,'pointerdown',e=>{
    if(!e.isPrimary || e.button!==0)return
    drag={id:e.pointerId,y:e.clientY,height:panel.offsetHeight}
    grip.setPointerCapture(e.pointerId)
  })
  on(grip,'pointermove',e=>{
    if(drag?.id===e.pointerId && !landscape.matches)root.style.setProperty('--hn-drag-height',Math.max(38,Math.min(panel.parentElement.clientHeight,drag.height+drag.y-e.clientY))+'px')
  })
  function finishDrag(e){
    if(drag?.id!==e.pointerId)return
    const anchor=enhanced?capture():null
    if(e.type==='pointerup'){
      const delta=e.clientY-drag.y
      if(Math.abs(delta)<6)sheet.toggle()
      else sheet.drag(delta)
    }
    drag=null
    root.style.removeProperty('--hn-drag-height')
    layout();if(enhanced)rebase(anchor)
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])on(grip,event,finishDrag)
  on(grip,'click',e=>{if(e.detail===0){sheet.toggle();layout()}})
  on(grip,'keydown',e=>{
    if(['ArrowUp','ArrowDown'].includes(e.key)){const a=capture();e.preventDefault();sheet.drag(e.key==='ArrowUp'?-45:45);layout();if(enhanced)rebase(a)}
  })
  function fill(node,item,slot) {
    node.replaceChildren()
    if(slot){node.append(slot(item,doc));return}
    for(const [tag,value] of [['strong',item.name],['span',item.address],['small',item.summary]]){
      if(!value)continue
      const part=doc.createElement(tag)
      part.textContent=value
      node.append(part)
    }
  }
  function expand(value){
    dialog.classList.toggle('hn-full',value)
    get('expand').textContent=value?'축소':'전체 보기'
    get('expand').setAttribute('aria-expanded',String(value))
  }
  function openDetail(id,origin){
    const index=rows.findIndex(r=>r.id===id)
    if(index<0)return
    if(!dialog.open){
      trigger=origin==='list'?buttons.get(id):doc.activeElement
      position=capture()
      expand(false)
      if(history&&!historyClosing&&!win.history.state?.[historyKey])win.history.pushState({...win.history.state,[historyKey]:enhanced?id:true},'')
      if(enhanced){dialog.show();get('close').focus({preventScroll:true})}else dialog.showModal()
    }
    if(history&&enhanced&&!historyClosing&&win.history.state?.[historyKey]!==id)win.history.replaceState({...win.history.state,[historyKey]:id},'')
    get('bar').firstElementChild.textContent=rows[index].name
    fill(content,rows[index],detail)
    content.scrollTop=0
    get('prev').disabled=index===0
    get('next').disabled=index===rows.length-1
    get('foot').querySelector('span').textContent=(index+1)+' / '+rows.length
  }
  function closeDetail(back=false,clear=true){
    if(!dialog.open)return
    dialog.close()
    if(enhanced)map.releaseFocus?.()
    if(history && !back && win.history.state?.[historyKey]&&!historyClosing){historyClosing=true;win.history.back()}
    if(clear)controller.select(null)
    if(position&&!enhanced)list.scrollTop=position.scroll
    // Service cards may have been replaced between opening and closing.
    const target=trigger?.isConnected?trigger:buttons.get(trigger?.dataset?.id)
    if(target?.isConnected)target.focus({preventScroll:true})
    trigger=position=null
  }
  function move(delta){
    const index=rows.findIndex(r=>r.id===selected)
    if(rows[index+delta])controller.select(rows[index+delta].id,'detail')
  }
  on(get('prev'),'click',()=>move(-1))
  on(get('next'),'click',()=>move(1))
  on(get('expand'),'click',()=>{expand(!dialog.classList.contains('hn-full'));reposition()})
  on(get('close'),'click',()=>closeDetail())
  on(dialog,'cancel',e=>{e.preventDefault();closeDetail()})
  on(dialog,'click',e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDetail()
  })
  on(content,'pointerdown',e=>{touch=e.isPrimary&&(!enhanced||e.pointerType==='touch'&&!e.target.closest('input,textarea,select,button,a,[data-hn-swipe-ignore],img,video'))?e:null})
  // A second finger anywhere in the surface invalidates the detail swipe.
  on(doc,'pointerdown',e=>{
    if(e.pointerType!=='touch')return
    if(touch&&e.pointerId!==touch.pointerId)touch=null
    if(pointerTap&&e.pointerId!==pointerTap.id)pointerTap.multi=true
  },{capture:true})
  on(content,'pointercancel',()=>{touch=null})
  on(content,'lostpointercapture',()=>{touch=null})
  on(win,'blur',()=>{touch=null;pointerTap=null;pull=null;if(!refreshing){get('pull').hidden=true;root.dataset.pull='idle'}})
  on(content,'pointermove',e=>{if(touch&&(!e.isPrimary||Math.abs(e.clientY-touch.clientY)>Math.abs(e.clientX-touch.clientX)*.75&&Math.abs(e.clientY-touch.clientY)>12))touch=null})
  on(content,'pointerup',e=>{
    if(touch?.pointerId!==e.pointerId)return
    const step=swipeStep(e.clientX-touch.clientX,e.clientY-touch.clientY,e.timeStamp-touch.timeStamp)
    touch=null
    if(step)move(step==='next'?1:-1)
  })
  if(history)on(win,'popstate',()=>{
    if(historyClosing){
      historyClosing=false
      // A new selection may have arrived while the previous history.back was pending.
      if(dialog.open&&selected&&enhanced&&!win.history.state?.[historyKey])win.history.pushState({...win.history.state,[historyKey]:selected},'')
      return
    }
    const id=win.history.state?.[historyKey]
    if(!id)closeDetail(true)
    else if(enhanced&&typeof id==='string')controller.select(id,'detail')
  })
  // The host must call this before WebView.goBack()/activity exit, not both.
  function handleBack(){
    if(dead)return false
    if(historyClosing)return true // consume repeated native Back until popstate settles
    const viewer=root.querySelector('.hn-photo-viewer[open]')
    if(viewer){viewer.close();return true}
    const album=root.querySelector('.hn-photo-album[open]')
    if(album){album.close();return true}
    if(options.onBack?.()===true)return true
    if(confirmBox.open){confirmBox.close('0');return true}
    if(doc.activeElement?.matches('input,textarea,[contenteditable=true]')&&root.contains(doc.activeElement)){doc.activeElement.blur();return true}
    if(!nav.hidden){showMenu(false);return true}
    if(root.dataset.search==='true'){root.dataset.search='false';return true}
    if(dialog.open){closeDetail();return true}
    if(enhanced&&mobile.matches&&mode==='map'&&sheet.state()!=='focus'){setSheet('focus');return true}
    if(enhanced&&mode==='list'){setMode('map');return true}
    return false
  }
  // Only shrink layout for an unzoomed visual viewport while editing. A pinch
  // must never resize the map or change the application sheet.
  function syncVisualViewport(){
    const vv=win.visualViewport,active=doc.activeElement
    const editing=active?.matches('input,textarea,[contenteditable=true]')&&root.contains(active)
    const keyboard=!!(vv&&editing&&Math.abs(vv.scale-1)<.02&&win.innerHeight-vv.height>100)
    if(keyboard){
      const available=Math.max(0,vv.height+vv.offsetTop-root.getBoundingClientRect().top)
      root.style.setProperty('--hn-keyboard-height',available+'px')
      root.dataset.keyboard='true'
    }else{root.style.removeProperty('--hn-keyboard-height');delete root.dataset.keyboard}
  }
  if(win.visualViewport){
    on(win.visualViewport,'resize',syncVisualViewport)
    on(win.visualViewport,'scroll',syncVisualViewport)
    on(root,'focusin',syncVisualViewport)
    on(root,'focusout',()=>win.requestAnimationFrame(()=>{if(!dead)syncVisualViewport()}))
    on(win,'resize',syncVisualViewport)
  }
  on(list,'click',e=>{
    const b=e.target.closest('.hn-row')
    if(b&&!refreshing&&(!enhanced||!e.target.closest('a,input,[data-hn-action]'))){scrollIntent=false;controller.select(b.dataset.id)}
  })
  if(enhanced){
    function restoreReading(){
      if(mode!=='list'||reading==='expanded')return
      const a=capture();setReading('expanded');upDistance=0;readSuppressed=win.performance.now()+300;rebase(a);lastReadTop=list.scrollTop
    }
    on(get('search'),'focusin',restoreReading)
    on(list,'wheel',e=>{if(e.deltaY< -12)restoreReading()})
    on(list,'keydown',e=>{if(['ArrowUp','PageUp','Home'].includes(e.key))restoreReading()})
    let readingTouch=null
    on(list,'touchstart',e=>{readingTouch=e.touches.length===1?e.touches[0].clientY:null})
    on(list,'touchmove',e=>{if(e.touches.length!==1){readingTouch=null;return}if(readingTouch!==null&&e.touches[0].clientY-readingTouch>24){restoreReading();readingTouch=null}})
    on(list,'touchend',()=>{readingTouch=null})
    on(list,'touchcancel',()=>{readingTouch=null})
    function resetPull(){pull=null;if(!refreshing){get('pull').hidden=true;root.dataset.pull='idle'}}
    async function refresh(){
      if(refreshing||dead)return
      refreshing=true;root.dataset.pull='refreshing';get('pull').hidden=false;get('pull').textContent='새로고침 중…'
      const before=controller.snapshot()
      try{
        if(options.onRefresh)await options.onRefresh(api)
        else await search(before.query,{scope:before.scope,preserveSelection:true})
        if(!dead)toast('목록을 새로고침했습니다.')
      }catch(error){if(!dead){toast('새로고침 실패 · 기존 결과를 유지합니다.');options.onError?.(error)}}
      finally{refreshing=false;resetPull()}
    }
    if(policy.pullRefresh){
      on(list,'touchstart',e=>{
        if(e.touches.length!==1||mode!=='list'||list.scrollTop>1||dialog.open||!nav.hidden||confirmBox.open||refreshing||e.target.closest('a,input,textarea,select,[data-hn-action],[data-hn-swipe-ignore]')){resetPull();return}
        const t=e.touches[0];pull={id:t.identifier,x:t.clientX,y:t.clientY,armed:false}
      })
      on(list,'touchmove',e=>{
        if(!pull)return
        const t=e.touches[0]
        if(e.touches.length!==1||t.identifier!==pull.id||dialog.open||mode!=='list'){resetPull();return}
        const dx=t.clientX-pull.x,dy=t.clientY-pull.y
        if(dy<-8||Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)*.65){resetPull();return}
        const p=pullDistance(dx,dy)
        if(!p.distance)return
        if(e.cancelable)e.preventDefault()
        pull.armed=p.armed;root.dataset.pull=p.armed?'armed':'pulling'
        get('pull').hidden=false;get('pull').textContent=p.armed?'놓으면 새로고침':'당겨서 새로고침'
      },{passive:false})
      on(list,'touchcancel',resetPull)
      on(list,'touchend',e=>{if(!pull)return;const armed=pull.armed;resetPull();if(armed&&e.touches.length===0){e.preventDefault();refresh()}})
    }
    for(const event of ['wheel','touchstart','pointerdown','keydown'])on(list,event,()=>{scrollIntent=true;suppressUntil=0})
    on(list,'scroll',()=>{
      controller.setListState({scrollTop:list.scrollTop})
      if(mode==='list'&&policy.stickyReading!==false&&scrollIntent&&!dialog.open&&!get('search').contains(doc.activeElement)&&(win.performance.now()>=readSuppressed||list.scrollTop<=4)){
        const top=list.scrollTop;upDistance=top<lastReadTop?upDistance+lastReadTop-top:0
        const next=readingStage(lastReadTop,top,reading)
        if(next!==reading||upDistance>=24){
          const a=capture();setReading(upDistance>=24?'expanded':next);upDistance=0;readSuppressed=win.performance.now()+180;rebase(a)
        }
        lastReadTop=list.scrollTop
      }
      if(!scrollIntent||win.performance.now()<suppressUntil||scrollFrame)return
      scrollFrame=win.requestAnimationFrame(()=>{
        scrollFrame=0
        const anchor=capture(),index=rows.findIndex(r=>r.id===anchor.id)
        const bounds=list.getBoundingClientRect(),rects=[]
        for(let i=Math.max(0,index);i<rows.length;i++){
          const node=buttons.get(rows[i].id),r=node.getBoundingClientRect()
          if(horizontal()?r.left>=bounds.right:r.top>=bounds.bottom)break
          rects.push({id:rows[i].id,top:r.top,bottom:r.bottom,left:r.left,right:r.right})
        }
        const id=pickSearchScrollRow(rects,bounds,list,horizontal())?.id??anchor.id
        if(id&&id!==selected)controller.select(id,dialog.open?'scroll':'scroll-active')
      })
    })
  }
  // A sibling action keeps the row a native button (no nested interactive elements).
  function refreshRowActions(){
    if(!options.rowAction&&!options.favoriteAction)return
    for(const row of rows){
      const wrap=buttons.get(row.id)?.parentElement
      const favorite=wrap?.querySelector('.hn-row-favorite')
      if(favorite){const chosen=!!options.favoriteAction.selected(row);favorite.hidden=!options.careLayout&&workspace!=='saved';favorite.setAttribute('aria-pressed',String(chosen));favorite.setAttribute('aria-label',row.name+' '+(chosen?'즐겨찾기 해제':'즐겨찾기 추가'));favorite.title=chosen?'즐겨찾기 해제':'즐겨찾기 추가'}
      const action=wrap?.querySelector('[data-hn-action=compare]')
      if(!action)continue
      const selected=!!options.rowAction.selected(row)
      action.replaceChildren(mapIcon(doc,selected?(workspace==='saved'&&options.savedCards?'check':'minus'):'plus'))
      action.setAttribute('aria-pressed',String(selected))
      action.setAttribute('aria-label',row.name+' '+(selected?'담기 해제':'담기'))
      const removed=workspace==='saved'&&root.dataset.collectionKind==='comparison'&&!selected
      wrap.toggleAttribute('data-comparison-removed',removed)
      action.title=removed?'비교함에 다시 담기':selected?'담기 해제':'담기'
      if(removed)action.setAttribute('aria-label',row.name+' 비교함에 다시 담기')
    }
  }
  function render(state){
    lastState=state
    if(rows!==state.items){
      const anchor=enhanced?capture():null
      rows=state.items
      const fragment=doc.createDocumentFragment()
      buttons=new Map()
      for(const row of rows){
        const b=button('')
        b.dataset.id=row.id
        b.className='hn-row'
        fill(b,row,card)
        if(workspace==='saved')options.decorateSavedCard?.(b,row)
        const supplied=options.cardPhoto?.(row)
        if(supplied){
          const candidates=new Set()
          for(const entry of (Array.isArray(supplied)?supplied:[supplied]).slice(0,4)){
            try{
              const url=new URL(entry)
              if(url.protocol==='https:'&&!url.username&&!url.password)candidates.add(url.href)
            }catch{}
          }
          if(candidates.size){
            const image=doc.createElement('img'),urls=[...candidates]
            image.className='hn-card-photo';image.alt=''
            image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer'
            image.onerror=()=>{
              if(!urls.length||!image.isConnected){image.remove();return}
              image.src=urls.shift()
            }
            image.src=urls.shift();b.append(image)
          }
        }
        buttons.set(row.id,b)
        if(options.rowAction||options.favoriteAction||options.savedOrder){
          const wrap=doc.createElement('div');wrap.className='hn-row-wrap';wrap.dataset.id=row.id;wrap.append(b)
          if(options.rowAction){const action=button('');action.className='hn-row-action';action.dataset.hnAction='compare';action.onclick=()=>{options.rowAction.toggle(row);refreshRowActions()};wrap.append(action)}
          if(options.favoriteAction){const favorite=button('');favorite.className='hn-row-action hn-row-favorite';favorite.dataset.hnAction='favorite';if(!options.careLayout)favorite.append(mapIcon(doc,'saved'));favorite.onclick=()=>{options.favoriteAction.toggle(row);refreshRowActions()};wrap.append(favorite)}
          if(options.savedOrder&&workspace==='saved'){wrap.dataset.hnOrderId=row.id;wrap.append(createSavedOrderHandle(doc,{id:row.id,name:row.name,onMove:options.savedOrder.move,getIds:()=>rows.map(r=>r.id)}))}
          fragment.append(wrap)
        }else fragment.append(b)
      }
      if(!rows.length){
        const empty=doc.createElement('p')
        empty.textContent=workspace==='saved'&&options.savedEmptyText?options.savedEmptyText:'검색 결과가 없습니다. 다른 검색어나 지역을 선택하세요.'
        fragment.append(empty)
      }
      list.replaceChildren(fragment)
      refreshRowActions()
      if(enhanced&&anchor?.id&&buttons.has(anchor.id))rebase(anchor);else list.scrollTop=state.reason==='restore'?state.scrollTop:0
      get('count').textContent=rows.length.toLocaleString('ko-KR')+'건'+(state.partial?' · 일부':'')
    }
    buttons.get(selected)?.removeAttribute('aria-current')
    selected=state.selectedId
    buttons.get(selected)?.setAttribute('aria-current','true')
    if(selected && ['marker','list','detail','scroll'].includes(state.reason)){
      if((state.reason==='marker'||enhanced&&state.reason==='detail')&&(!mobile.matches||enhanced)){scrollIntent=false;suppressUntil=win.performance.now()+180;buttons.get(selected)?.scrollIntoView({block:'nearest',inline:'nearest'})}
      openDetail(selected,state.reason)
    }else if(!selected && dialog.open)closeDetail(false,false)
    if(enhanced){layout();if(['list','detail','scroll','scroll-active'].includes(state.reason)&&selected){const row=rows.find(r=>r.id===selected);if(row?.point&&map.focusPoint&&mode==='map')map.focusPoint(row.point,dialog.open?safeMarkerRect():undefined)}}
    options.render?.(state,{markerRect:safeMarkerRect()})
  }
  layout()
  const map=createMap(canvas)
  if(enhanced){
    const action=(node,key,icon,label,otherwise,text='')=>{
      const fn=controls[key]===false?null:(controls[key]??otherwise)
      if(fn){const b=iconButton(icon,label,()=>fn(api),text);b.dataset.action=key;node.append(b)}
    }
    action(hud,'locate','locate','현재 위치',null)
    action(hud,'plus','plus','지도 확대',map.zoomBy?()=>map.zoomBy(1):null)
    action(hud,'minus','minus','지도 축소',map.zoomBy?()=>map.zoomBy(-1):null)
    action(hud,'fit','fit',controls.research===false?'전국 지도 보기':'전체 위치',map.fitBounds?()=>map.fitBounds(rows.map(r=>r.point).filter(Boolean)):null)
    action(hud,'surface','map','전체 지도',()=>mobile.matches?setSheet(sheet.state()==='focus'?'split':'focus'):setSurface(surface==='focus'?'split':'focus'))
    action(shareNode,'share','share','지도 공유 (지도 중심 포함)',()=>share(true))
    action(filterRow,'filter','filter','필터',null,'필터')
    action(filterRow,'search','search','검색',()=>{root.dataset.search='true';input.focus()},'검색')
    for(const item of options.mobileFilters??[]){
      const b=iconButton(item.icon,item.label,()=>item.run(api,b),item.label)
      b.classList.add('hn-mobile-filter');filterRow.append(b)
    }
    action(filterRow,'layers','layers','지도 유형',map.setMapType?()=>{map.setMapType(map.getMapType?.()==='normal'?'hybrid':'normal');syncMapType()}:null)
    // Keep map type reachable even when filters are collapsed or horizontally scrolled.
    const layers=filterRow.querySelector('[data-action=layers]')
    if(layers){
      const positionLayers=()=> (mobile.matches?shareNode:filterRow).append(layers)
      positionLayers()
      on(mobile,'change',positionLayers)
    }
    if(options.searchInput){input.replaceWith(options.searchInput);input=options.searchInput}
  }
  let mapReady=!map.ready
  if(controls.research===false)get('research').hidden=true
  get('research').disabled=!mapReady
  const controller=createMapController({...options,map,source,render,viewportPolicy:enhanced?(policy.viewport??'idle'):'legacy',
    enabled:()=>mapReady&&!dialog.open && (options.enabled?.()??true),
    obstacles:()=>{
      const bounds=canvas.getBoundingClientRect()
      const occupied=[...(options.obstacles?.()??[])]
      for(const node of [panel,get('research')]){
        const r=node.getBoundingClientRect()
        if(r.width && r.height && r.left<bounds.right && r.right>bounds.left)
          occupied.push({left:r.left-bounds.left,right:r.right-bounds.left,top:r.top-bounds.top,bottom:r.bottom-bounds.top,width:r.width,height:r.height})
      }
      return occupied
    }})
  controller.setListState({mode,listView:view})
  const ready=Promise.resolve(map.ready)
  ready.then(()=>{
    if(dead)return
    mapReady=true
    get('research').disabled=false
    if(enhanced)syncMapType()
    if(lastState)controller.redraw()
  }).catch(error=>{if(!dead)options.onError?.(error)})

  async function search(query={text:input.value.trim()},settings={}){
    const token=++version
    feedback('검색 중…')
    try {return await controller.search(query,enhanced?{scope:settings.scope??(query.text?'query':'viewport'),selection:settings.preserveSelection?selected:null}:undefined)}
    catch(error){
      if(token===version){feedback('검색에 실패했습니다.',true);options.onError?.(error)}
      return {error}
    } finally {if(token===version && get('feedback').lastElementChild.hidden)feedback()}
  }
  on(get('search'),'submit',e=>{e.preventDefault();if(enhanced&&options.onSearch)options.onSearch(input.value,api);else search()})
  on(get('feedback').lastElementChild,'click',()=>search())
  on(get('research'),'click',()=>controls.research?controls.research(api):controller.research())
  function syncMapType(){
    const type=map.getMapType?.()
    if(type==='normal'||type==='hybrid')root.dataset.mapType=type
    else delete root.dataset.mapType
    const b=root.querySelector('[data-action=layers]')
    if(b)b.setAttribute('aria-pressed',String(type==='hybrid'))
  }
  async function share(choose=false){
    if(workspace==='shared'&&options.shareShared)return options.shareShared()
    const state=controller.snapshot(), extra=options.shareState?.()??{}
    const url=createMapShareUrl(options.shareHref??doc.location.href,{mode,listView:view,mapType:map.getMapType?.(),center:state.view.center,zoom:state.view.zoom,id:dialog.open?selected:null,filters:extra.filters},{includeCenter:true,filterKeys:options.shareFilterKeys??[]})
    if(choose===true){openLinkActions(doc,{title,url});return {url,method:'menu'}}
    try{if(win.navigator.share){await win.navigator.share({title,url});return {url,method:'share'}}}
    catch(error){if(error.name==='AbortError')return {url,method:'cancelled'}}
    try{await win.navigator.clipboard.writeText(url);toast('공유 링크를 복사했습니다.');return {url,method:'clipboard'}}
    catch{win.prompt?.('공유 링크를 복사하세요.',url);return {url,method:'manual'}}
  }
  function snapshot(){
    return {controller:controller.snapshot(),anchor:capture(),sheet:sheet.state(),text:input.value,...(enhanced?{surface,workspace,detailId:dialog.open?selected:null,mapType:map.getMapType?.()}: {})}
  }
  async function restore(data){
    if(!data?.controller || data.controller.version!==1)throw Error('Invalid UI state')
    closeDetail()
    const token=++version
    feedback()
    mode=data.controller.mode
    setReading('expanded');lastReadTop=0;upDistance=0
    view=resolveListView('',data.controller.listView)
    sheet.set(data.sheet)
    if(enhanced){surface=data.surface==='focus'?'focus':'split';if(data.mapType)map.setMapType?.(data.mapType);syncMapType();workspace=allowedWorkspaces.includes(data.workspace)?data.workspace:'search'}
    input.value=data.text??''
    layout()
    restoring=true
    try {
      // Host filters/workspace must be restored before fetching the snapshot.
      if(enhanced)await options.onRestoreWorkspace?.(workspace,data)
      if(dead||token!==version)return {cancelled:true}
      const result=await controller.restore(data.controller)
      if(!result.cancelled && token===version){rebase(data.anchor);if(enhanced&&data.detailId){controller.select(data.detailId,'detail');rebase(data.anchor)}}
      return result
    }finally{restoring=false}
  }
  const observer=new win.ResizeObserver(()=>{
    if(dead||restoring)return
    if(map.resize?.()!==false){controller.redraw();reposition()}
  })
  observer.observe(canvas)
  observer.observe(panel)
  function destroy(){
    if(dead)return
    dead=true
    version++
    if(dialog.open)closeDetail(true,false)
    pull=null
    resolveConfirm?.(false)
    observer.disconnect()
    if(scrollFrame)win.cancelAnimationFrame(scrollFrame)
    life.abort()
    win.clearTimeout(toastTimer)
    controller.destroy()
    root.remove()
  }
  const api={root,controller,ready,setExtraConditionsActive,refreshRowActions,handleBack,setLocation:point=>!dead&&(map.setLocation?.(point)??false),search,setMode,setView,setSheet,setSurface,setWorkspace,share,saveReturn:()=>returnStore?.save(snapshot())??null,restoreReturn:async token=>{const data=returnStore?.consume(token);return data?restore(data):null},setScope:controller.setScope,setTheme,syncMapType,toast,confirm,closeDetail,snapshot,restore,destroy}
  return api
}

// Desktop controls mirror the original form. All filtering and navigation
// remain with the host, including dependent options and login state.
export function mountResultLayout(ui,{regions=[],sort,type,toggle,actions=[],columns=[],locate,comparison,share=()=>ui.share(true)}={}){
 const {root}=ui,doc=root.ownerDocument
 const el=(tag,cls,text)=>{const n=doc.createElement(tag);n.className=cls;if(text!=null)n.textContent=text;return n}
 const make=({icon,label,run})=>{
   const b=el('button','hn-result-action',typeof label==='function'?label():label)
   b.type='button';b.onclick=run
   if(icon)b.prepend(mapIcon(doc,icon))
   return b
 }
 const copies=[]
 function proxy(source,label){
   const n=el('select','hn-quick-select')
   n.setAttribute('aria-label',label)
   n.onchange=()=>{source.value=n.value;source.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}))}
   let last=''
   copies.push(()=>{
     const options=source.innerHTML
     if(options!==last){n.replaceChildren(...Array.from(source.options,o=>o.cloneNode(true)));last=options}
     n.value=source.value;n.disabled=source.disabled
   })
   return n
 }
 const select=opts=>proxy(opts.source,opts.label)
 const submit=root.querySelector('.hn-search button[type=submit]'),previousLabel=submit.textContent
 submit.textContent='조회'
 root.dataset.results='rich'
 const sidebar=root.querySelector('.hn-sidebar-controls'),tools=root.querySelector('.hn-tools')
 const nav=el('nav','hn-result-nav')
 nav.setAttribute('aria-label','주요 탐색 메뉴')
 const tabs=actions.map(action=>make(action))
 nav.append(...tabs)
 const brand=root.querySelector('.hn-brand')
 brand.after(nav)
 if(type){const n=select(type);n.classList.add('hn-result-type');brand.after(n)}
 const quick=el('div','hn-regions')
 quick.append(...regions.map(select));sidebar.prepend(quick)
 if(locate){const b=make(locate);b.classList.add('hn-rail-locate');sidebar.append(b)}
 const title=el('strong','hn-result-title')
 tools.prepend(title)
 const shareButton=make({label:'목록 공유',icon:'share',run:()=>share()})
 shareButton.classList.add('hn-list-share')
 tools.querySelector('.hn-views').before(shareButton)
 if(sort)shareButton.after(select(sort))
 const strip=el('div','hn-result-strip')
 if(toggle){
   const b=make(toggle);b.setAttribute('role','switch')
   copies.push(()=>b.setAttribute('aria-checked',String(toggle.checked())))
   strip.append(b)
 }
 if(comparison){
   const b=make(comparison)
   copies.push(()=>{b.textContent=comparison.label();b.disabled=!comparison.count()})
   strip.append(b)
 }
 const analysis=el('details','hn-analysis'),stats=el('div','hn-stats')
 analysis.open=true;analysis.append(el('summary','','검색 결과 분석'),stats)
 const head=el('div','hn-result-columns')
 for(const label of columns)head.append(el('span','',label))
 tools.after(strip,analysis,head)
 const syncNav=()=>tabs.forEach((b,i)=>{if(actions[i].workspace)b.setAttribute('aria-pressed',String(actions[i].workspace===root.dataset.workspace&&(!actions[i].collection||actions[i].collection===root.dataset.collectionKind)))})
 const observer=new doc.defaultView.MutationObserver(syncNav)
 observer.observe(root,{attributes:true,attributeFilter:['data-workspace','data-collection-kind']})
 syncNav()
 function update(total,items=[]){
   title.textContent='검색 결과 '+total.toLocaleString('ko-KR')+'곳'
   stats.replaceChildren(...items.map(([label,value])=>{
     const cell=el('div','',label);cell.prepend(el('b','',value));return cell
   }))
   for(const sync of copies)sync()
   syncNav()
 }
 return {update,destroy(){submit.textContent=previousLabel;observer.disconnect();for(const n of [nav,quick,title,strip,analysis,head,shareButton,...root.querySelectorAll('.hn-quick-select,.hn-rail-locate')])n.remove();delete root.dataset.results}}
}
