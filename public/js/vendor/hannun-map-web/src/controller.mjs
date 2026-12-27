import {planMarkers,diffMarkers,viewportItems} from './markers.mjs'

export function createZoomResearch({enabled,prepare,search},clock=globalThis) {
  let until=-Infinity, pending=false, timer
  const now=()=>clock.now?.() ?? Date.now()
  const clear=()=>{clock.clearTimeout(timer);timer=null}
  const cancel=()=>{clear();pending=false;until=-Infinity}
  function research(reason='manual') {
    cancel()
    if(!enabled())return
    prepare(reason)
    return search(reason)
  }
  function schedule(){clear();timer=clock.setTimeout(()=>research('zoom'),650)}
  return {
    gesture(){until=now()+2000},
    zoom(){if(enabled() && now()<=until){prepare('zoom');pending=true;schedule()}},
    idle(){if(pending)schedule()},
    drag(){clear();pending=false},
    pending:()=>pending,research,cancel
  }
}

// Separate idle policy from the legacy zoom-only contract.
export function createViewportResearch({enabled,prepare,search,policy='idle',delay=650},clock=globalThis){
  let timer, pending=null, until=-Infinity
  const now=()=>clock.now?.()??Date.now()
  const clear=()=>{clock.clearTimeout(timer);timer=null}
  const cancel=()=>{clear();pending=null;until=-Infinity}
  function research(reason='manual'){cancel();if(enabled(reason)){prepare(reason);return search(reason)}}
  const schedule=()=>{clear();timer=clock.setTimeout(()=>research(pending),delay)}
  function mark(reason){if(policy==='manual'||!enabled(reason))return;pending=reason;prepare(reason);if(reason!=='drag')schedule()}
  return {gesture(){until=now()+2000},zoom(){if(now()<=until)mark('zoom')},
    drag(){clear();pending=null;if(policy==='idle')mark('drag')},
    idle(){if(pending)schedule()},pending:()=>!!pending,research,cancel}
}

function defaultFiltersActive(filters){
  return Object.values(filters??{}).some(value=>{
    if(Array.isArray(value))return value.length>0
    if(typeof value==='string')return !['','all','0','false'].includes(value.trim())
    return value===true || (typeof value==='number' && Number.isFinite(value) && value!==0)
  })
}

export function createMapController({map,source,cluster,measure,obstacles=()=>[],clock,
  filtersActive=defaultFiltersActive,
  render=()=>{},onError=console.error,enabled=()=>true,viewportPolicy='legacy',scope:initialScope='viewport'}) {
  let generation=0, active,disposed=false,items=[],groups=new Map(),selectedId=null,partial=false
  let hasConditions=false, query={}, mode='map', listView='cards', scrollTop=0, scope=initialScope
  const enhanced=viewportPolicy!=='legacy'
  const off=[]
  function stop() { generation++; active?.abort(); active=null }
  function paint(rows=items,id=selectedId,reason='layout',incomplete=partial) {
    const view=map.view()
    const plan=planMarkers(rows,view,id,groups,{project:p=>map.project(p),cluster,measure,obstacles:obstacles()})
    const patch=diffMarkers(groups,plan.groups)
    map.patch(patch)
    items=rows
    groups=plan.groups
    selectedId=id
    partial=incomplete
    const state={...plan,items,selectedId,partial,reason,mode,listView,scrollTop,scope,patch}
    if(enhanced)state.hasConditions=hasConditions
    render(state)
    return state
  }
  async function search(params=query,{reason='search',selection=null,scope:nextScope=scope}={}) {
    if(disposed) throw Error('Destroyed controller')
    research.cancel()
    stop()
    const view=map.view()
    const next=structuredClone(params)
    const request=active=new AbortController()
    try {
      const cancelled=new Promise(resolve=>request.signal.addEventListener('abort',()=>resolve(null),{once:true}))
      const response=await Promise.race([cancelled,source({query:structuredClone(next),view,signal:request.signal})])
      if(request.signal.aborted)return {cancelled:true}
      const rows=enhanced && (mode==='list'||nextScope!=='viewport')?viewportItems(response.items,{west:-180,east:180,south:-90,north:90}):viewportItems(response.items,view.bounds)
      const id=rows.some(row=>row.id===selection)?selection:null
      // Only successful, current requests may change the indicator.
      if(enhanced)hasConditions=!!(typeof next?.text==='string' && next.text.trim()) ||
        (next?.filters!=null && !!filtersActive(structuredClone(next.filters)))
      query=next
      scope=nextScope
      return paint(rows,id,reason,!!response.partial)
    } catch(error) {
      if(request.signal.aborted)return {cancelled:true}
      throw error
    } finally { if(active===request)active=null }
  }
  function select(id,origin='list') {
    if(disposed)return false
    if(id!==null && !items.some(item=>item.id===id))return false
    research.cancel()
    stop()
    paint(items,id,origin)
    return true
  }
  function marker(key) {
    const ids=groups.get(key)?.ids
    if(!ids)return
    select(ids[(ids.indexOf(selectedId)+1)%ids.length],'marker')
  }
  function snapshot() {
    return structuredClone({version:1,view:map.view(),selectedId,query,mode,listView,scrollTop,...(enhanced?{scope}:{})})
  }
  function setListState(state={}) {
    if(['map','list'].includes(state.mode))mode=state.mode
    if(['cards','rows','compact'].includes(state.listView))listView=state.listView
    if(Number.isFinite(state.scrollTop))scrollTop=Math.max(0,state.scrollTop)
  }
  async function restore(state) {
    if(disposed || state?.version!==1 || !state.view)throw Error('Invalid restore')
    cancel()
    setListState(state)
    if(enhanced && ['viewport','query','region','saved'].includes(state.scope))scope=state.scope
    const restoreToken=generation
    await map.setView(state.view)
    if(disposed || generation!==restoreToken)return {cancelled:true}
    return search(state.query,{reason:'restore',selection:state.selectedId})
  }
  const research=(enhanced?createViewportResearch:createZoomResearch)({
    policy:viewportPolicy,
    enabled:reason=>!disposed && mode==='map' && enabled(reason) && (!enhanced || scope!=='saved' && (scope!=='region'||reason==='manual')),
    prepare:()=>stop(),
    search:reason=>search(query,{reason,scope:enhanced?'viewport':scope}).catch(onError)
  },clock)
  function cancel(){stop();research.cancel()}
  const handlers={
    gesture:research.gesture,zoom:research.zoom,drag:()=>{stop();research.drag()},
    idle:()=>{research.idle();if(!disposed && groups.size)paint()},
    marker
  }
  for(const [event,fn] of Object.entries(handlers))off.push(map.on(event,fn))
  return {
    search,select,snapshot,restore,cancel,
    research:()=>research.research(),
    setScope(next){if(['viewport','query','region','saved'].includes(next)){cancel();scope=next}},
    setListState(state){
      if(disposed)return
      const previous=mode, style=listView
      setListState(state)
      if(previous!==mode)cancel()
      if(previous!==mode || style!==listView)paint()
    },
    redraw(){if(!disposed)return paint()},
    destroy(){
      if(disposed)return
      disposed=true
      cancel()
      for(const remove of off)remove()
      map.patch(diffMarkers(groups,new Map()))
      map.destroy?.()
      items=[];groups.clear()
    }
  }
}

// Opt-in transition from a distance search to the visible bounds on user movement.
export function createLocationViewport({enabled,apply,clock=globalThis,delay=650}){
 let map,off=[],startZoom,latest
 const policy=createViewportResearch({enabled,delay,prepare(){},search(reason){
   const b=map?.view().bounds??latest
   if(!b||![b.west,b.south,b.east,b.north].every(Number.isFinite)||b.south>b.north)return
   apply({...b},reason)
 }},clock)
 function cancel(){startZoom=undefined;latest=null;policy.cancel()}
 function detach(){cancel();off.forEach(fn=>fn?.());off=[];map=null}
 function attach(next){
   detach();map=next
   off=[
     map.on('gesture',()=>{if(enabled()){startZoom=map.view().zoom;policy.gesture()}}),
     map.on('zoom',policy.zoom),
     map.on('drag',policy.drag),
     map.on('idle',()=>{
       if(startZoom!=null&&startZoom!==map.view().zoom)policy.zoom()
       startZoom=undefined;policy.idle()
     })
   ]
 }
 function moved(bounds){
   if(!enabled())return
   latest={...bounds};policy.drag();policy.idle()
 }
 return {attach,moved,cancel,detach}
}
