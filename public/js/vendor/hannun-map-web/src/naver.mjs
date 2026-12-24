// Inject the maps namespace returned by loadNaverSdk.
export function createNaverAdapter({maps,host,center,zoom=12,options={},icon,tileTimeoutMs=15000}) {
  const position=p=>new maps.LatLng(p.lat,p.lng)
  // The SDK writes pixel sizes on its own element. Keep that element
  // inside the caller's responsive host so it cannot fix the canvas size.
  const surface=host.ownerDocument?.createElement?.('div')
  if(surface){
    surface.className='hn-naver-surface'
    surface.style.cssText='width:100%;height:100%;min-width:0;min-height:0'
    host.append(surface)
  }
  let instance
  try {instance=new maps.Map(surface||host,{...options,center:position(center),zoom})}
  catch(error){surface?.remove();throw error}
  let disposed=false,locationMarker=null,lastSize=null,observer,focusReturn=null
  let settled=false,resolveReady,rejectReady
  const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject})
  // Existing 0.4.0 callers may ignore readiness; avoid an unhandled rejection.
  ready.catch(()=>{})
  const finish=error=>{
    if(settled)return
    settled=true
    clearTimeout(timer)
    if(error)rejectReady(error)
    else resolveReady()
  }
  const timer=setTimeout(()=>finish(Error('NAVER_TILE_TIMEOUT')),tileTimeoutMs)
  timer.unref?.()

  const entries=new Map(), subscribers=new Map(), cleanup=[]
  const emit=(event,value)=>subscribers.get(event)?.forEach(fn=>fn(value))
  function listen(target,event,fn) {
    const handle=maps.Event.addListener(target,event,fn)
    return ()=>maps.Event.removeListener(handle)
  }
  for(const [event,alias] of [['zoom_changed','zoom'],['idle','idle'],['dragstart','drag']]) {
    cleanup.push(listen(instance,event,()=>emit(alias)))
  }
  cleanup.push(listen(instance,'tilesloaded',()=>{
    if(disposed)return
    finish()
    emit('tiles')
  }))
  function resize(){
    if(disposed||!maps.Size||!instance.setSize)return false
    const w=host.clientWidth,h=host.clientHeight
    if(!w||!h){lastSize=null;return false}
    if(lastSize?.[0]===w&&lastSize?.[1]===h)return false
    lastSize=[w,h]
    instance.setSize(new maps.Size(w,h))
    return true
  }
  const Resize=host.ownerDocument?.defaultView?.ResizeObserver
  if(Resize){observer=new Resize(resize);observer.observe(host)}
  function setLocation(point){
    if(disposed)return false
    if(point===null){
      locationMarker?.setMap(null)
      locationMarker=null
      return true
    }
    if(!point||!Number.isFinite(point.lat)||!Number.isFinite(point.lng)||Math.abs(point.lat)>90||Math.abs(point.lng)>180)return false
    const props={position:position(point),clickable:false,zIndex:0,icon:{
      content:'<span class="hn-user-location" style="display:block;width:18px;height:18px;box-sizing:border-box;border:3px solid white;border-radius:50%;background:#246ce1;box-shadow:0 0 0 6px #246ce155,0 0 0 13px #246ce17a;pointer-events:none" aria-label="현재 위치"></span>',
      anchor:new maps.Point(9,9)
    }}
    if(locationMarker)locationMarker.setOptions(props)
    else locationMarker=new maps.Marker({...props,map:instance})
    return true
  }
  const gesture=e=>{
    if(e.type==='touchstart' && e.touches.length<2)return
    if(e.type==='pointerdown' && !e.target.closest?.('[title*=확대],[title*=축소],[aria-label*=확대],[aria-label*=축소]'))return
    if(e.type==='keydown' && !['+','-','='].includes(e.key))return
    emit('gesture')
  }
  for(const event of ['wheel','touchstart','dblclick','pointerdown','keydown']) {
    host.addEventListener(event,gesture,{passive:true,capture:true})
    cleanup.push(()=>host.removeEventListener(event,gesture,true))
  }
  function defaultIcon(g) {
    const node=host.ownerDocument.createElement('div')
    const size=g.selected || g.ids.length>1?28:g.compact?10:20
    node.style.cssText='position:relative;border-radius:50%;color:white;text-align:center;font: bold 12px/'+size+'px system-ui;background:'+(g.selected?'#bd4423':'#006b61')+';width:'+size+'px;height:'+size+'px'
    if(g.ids.length>1)node.textContent=String(g.ids.length)
    if(g.label) {
      const text=host.ownerDocument.createElement('span')
      const {x,y}=project(g.point), r=g.label.rect
      text.style.cssText='position:absolute;background:white;color:#143644;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;left:'+(r.left-x+size/2)+'px;top:'+(r.top-y+size/2)+'px;width:'+r.width+'px;line-height:'+r.height+'px'
      text.textContent=g.name
      node.append(text)
    }
    return {content:node.outerHTML,anchor:new maps.Point(size/2,size/2)}
  }
  function project(p) {
    return instance.getProjection().fromCoordToOffset(position(p))
  }
  function remove(key) {
    const entry=entries.get(key)
    if(!entry)return
    entry.off()
    entry.marker.setMap(null)
    entries.delete(key)
  }
  function patch({add,update,remove:keys}) {
    keys.forEach(remove)
    for(const g of [...add,...update]) {
      const props={position:position(g.point),icon:(icon||defaultIcon)(g),zIndex:g.selected?1000:1}
      if(entries.has(g.key))entries.get(g.key).marker.setOptions(props)
      else {
        const marker=new maps.Marker({...props,map:instance})
        const key=g.key
        entries.set(key,{marker,off:listen(marker,'click',()=>emit('marker',key))})
      }
    }
  }
  const sameView=(a,b)=>a&&b&&a.zoom===b.zoom&&Math.abs(a.center.lat-b.center.lat)<1e-7&&Math.abs(a.center.lng-b.center.lng)<1e-7
  return {
    instance,ready,project,patch,resize,setLocation,
    zoomBy(delta){if(disposed)return false;emit('gesture');instance.setZoom(Math.max(1,Math.min(21,instance.getZoom()+delta)),false);return true},
    getMapType:()=>maps.MapTypeId&&instance.getMapTypeId?.()===maps.MapTypeId.HYBRID?'hybrid':'normal',
    focusPoint(point,rect){
      if(disposed)return false
      if(!rect){this.setView({center:point,zoom:instance.getZoom()});return true}
      if(rect.width<48||rect.height<48||typeof instance.getProjection!=='function')return false
      const at=project(point)
      if(!Number.isFinite(at.x)||!Number.isFinite(at.y))return false
      if(at.x>=rect.left&&at.x<=rect.right&&at.y>=rect.top&&at.y<=rect.bottom)return false
      const before=this.view(),center=instance.getCenter(),projection=instance.getProjection(),origin=project({lat:center.lat(),lng:center.lng()})
      const dx=at.x-(rect.left+rect.right)/2,dy=at.y-(rect.top+rect.bottom)/2
      if(projection.fromOffsetToCoord){
        // During a zoom/center transition the SDK offset origin can be stale.
        // Never send an invalid or far-away inverse projection to the map.
        const candidate=projection.fromOffsetToCoord(new maps.Point(origin.x+dx,origin.y+dy))
        const lat=candidate?.lat(),lng=candidate?.lng(),b=before.bounds
        const spanLat=Math.max(.00001,b.north-b.south),spanLng=Math.max(.00001,b.east-b.west)
        const lngDistance=Math.abs(((lng-point.lng+540)%360)-180)
        if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>85||Math.abs(lng)>180||Math.abs(lat-point.lat)>spanLat||lngDistance>spanLng){
          instance.setCenter(position(point));return false
        }
        instance.setCenter(candidate)
      }else{
        const v=this.view(),b=v.bounds
        instance.setCenter(position({lat:center.lat()-dy*(b.north-b.south)/Math.max(1,v.height),lng:center.lng()+dx*(b.east-b.west)/Math.max(1,v.width)}))
      }
      focusReturn={before:sameView(before,focusReturn?.after)?focusReturn.before:before,after:this.view()}
      return true
    },
    releaseFocus(){
      const saved=focusReturn;focusReturn=null
      if(!disposed&&saved&&sameView(this.view(),saved.after)){this.setView(saved.before);return true}
      return false
    },
    setMapType(type){if(disposed||!instance.setMapTypeId||!maps.MapTypeId||!['normal','hybrid'].includes(type))return false;instance.setMapTypeId(type==='hybrid'?maps.MapTypeId.HYBRID:maps.MapTypeId.NORMAL);return true},
    fitBounds(points){if(disposed||!points.length||!maps.LatLngBounds||!instance.fitBounds)return false;const bounds=new maps.LatLngBounds(position(points[0]),position(points[0]));for(const point of points)bounds.extend(position(point));instance.fitBounds(bounds);return true},
    view(){
      const b=instance.getBounds(),sw=b.getSW(),ne=b.getNE(),p=instance.getCenter()
      return {center:{lat:p.lat(),lng:p.lng()},zoom:instance.getZoom(),width:host.clientWidth,height:host.clientHeight,
        bounds:{west:sw.lng(),south:sw.lat(),east:ne.lng(),north:ne.lat()}}
    },
    setView(v){
      if(disposed)return
      focusReturn=null
      const now=instance.getCenter(),sameCenter=now&&Math.abs(now.lat()-v.center.lat)<1e-7&&Math.abs(now.lng()-v.center.lng)<1e-7
      if(instance.getZoom()!==v.zoom){
        instance.setZoom(v.zoom,false)
      }
      if(!sameCenter)instance.setCenter(position(v.center))
    },
    on(type,fn){
      if(!subscribers.has(type))subscribers.set(type,new Set())
      const set=subscribers.get(type)
      set.add(fn)
      return ()=>set.delete(fn)
    },
    destroy(){
      if(disposed)return
      disposed=true
      observer?.disconnect()
      finish(Error('NAVER_MAP_DESTROYED'))
      locationMarker?.setMap(null);locationMarker=null
      for(const key of entries.keys())remove(key)
      cleanup.splice(0).forEach(fn=>fn())
      subscribers.clear()
      instance.destroy?.()
      surface?.remove()
    }
  }
}
