import {contains, intersects} from './geo.mjs'
import {fit} from './placement.mjs'

export function markerDensityLimit(width, height) {
  return Math.max(12, Math.min(80, Math.floor((width || 1000) * (height || 720) / 9000)))
}
export function markerScale(zoom) {
  return zoom < 13 ? 'dot' : zoom < 16 ? 'pin' : zoom < 18 ? 'name' : 'detail'
}
export function labelBudget(zoom, width, height) {
  const area = Math.max(0,width) * Math.max(0,height)
  if (!area) return 0
  const [spacing,limit] = zoom < 12 ? [50000,6] : zoom < 14 ? [35000,12] : zoom < 16 ? [24000,24] : [16000,40]
  return Math.max(1,Math.min(limit,Math.floor(area/spacing)))
}
export function validPoint(p) {
  return Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180
}
export function viewportItems(items, bounds) {
  const ids = new Set()
  return items.filter(item => {
    if (!item.id || typeof item.id !== 'string' || ids.has(item.id)) throw Error('Invalid or duplicate item ID')
    ids.add(item.id)
    if (validPoint(item.point)) return contains(bounds,item.point)
    return intersects(item.regionBox,bounds) && intersects(item.neighborhoodBox,bounds,0.001)
  })
}

// A strategy supplies a cell key, never a replacement list of items.
export function gridCluster(size = 64, untilZoom = 17) {
  if (!(size > 0 && Number.isFinite(size))) throw RangeError('Invalid cell size')
  return ({x,y},view) => view.zoom >= untilZoom ? null : Math.floor(x/size)+','+Math.floor(y/size)
}
export function box(left, top, width, height) {
  return {left,top,width,height,right:left+width,bottom:top+height}
}
export function planMarkers(items,view,selectedId,previous,{project,cluster,measure,obstacles=[]}) {
  const {zoom,width,height}=view
  const budget=labelBudget(zoom,width,height)
  const groups=new Map(), cells=new Map()
  let count=0
  for (const item of items) {
    if (!validPoint(item.point)) continue
    count++
    const {lat,lng}=item.point
    const coord=lat+','+lng
    let key=cells.get(coord)
    if (!key) {
      const cell=cluster?.(project(item.point),view)
      key=cell==null ? 'item:'+item.id : 'cell:'+String(cell)
      cells.set(coord,key)
    }
    let group=groups.get(key)
    if (!group) {
      group={key,ids:[],point:item.point,name:item.name,selected:false,scale:markerScale(zoom),label:null,clustered:false}
      groups.set(key,group)
    }
    if (lat!==group.point.lat || lng!==group.point.lng) group.clustered=true
    group.ids.push(item.id)
    if (selectedId===item.id) {
      group.name=item.name
      group.selected=true
      group.point=item.point
    }
  }
  const compact=count>markerDensityLimit(width,height), dense=count>500
  const priority=g=>g.selected?0:previous.get(g.key)?.label?1:2
  const sorted=[...groups.values()].sort((a,b)=>priority(a)-priority(b)||a.key.localeCompare(b.key))
  const occupied=[...obstacles], bounds=box(0,0,width,height)
  let labels=0
  for(const g of sorted) {
    g.compact=compact
    g.dense=dense
    if(labels>=budget) continue
    const {x,y}=project(g.point)
    const pin=box(x-10,y-10,20,20)
    const rects=measure?.(g,pin) ?? [box(x-48,y-44,96,24)]
    g.label=fit(rects,pin,bounds,occupied,previous.get(g.key)?.label?.side)
    if(g.label) { occupied.push(g.label.rect); labels++ }
  }
  return {groups,compact,dense,labels,budget,count}
}
export function diffMarkers(before,after) {
  const add=[],update=[],remove=[]
  for (const [key,g] of after) {
    const old=before.get(key)
    if(!old) add.push(g)
    else if(old.name!==g.name || old.selected!==g.selected || old.scale!==g.scale ||
      old.compact!==g.compact || old.dense!==g.dense || old.clustered!==g.clustered ||
      old.point.lat!==g.point.lat || old.point.lng!==g.point.lng ||
      old.ids.length!==g.ids.length || old.ids.some((id,i)=>id!==g.ids[i]) ||
      (old.label!==g.label && JSON.stringify(old.label)!==JSON.stringify(g.label))) update.push(g)
  }
  for(const key of before.keys()) if(!after.has(key)) remove.push(key)
  return {add,update,remove}
}

// Opt-in visual policy: category keys are service-owned, visual tokens are safe.
export function facilityMarkerStyle({category='',name='',zoom=0,nationwideZoom=7,selected=false,single=true,palette={}}={}){
  const allowed=['blue','green','purple','amber','gray','teal']
  const shapes=['circle','rounded','square']
  const custom=Object.hasOwn(palette,category)?palette[category]:{}
  return {color:allowed.includes(custom?.color)?custom.color:'teal',
    shape:shapes.includes(custom?.shape)?custom.shape:'circle',
    symbol:single?String(custom?.symbol||'●').slice(0,3):'',
    label:single&&(selected||zoom>nationwideZoom)?String(name):''}
}

// Use viewport pixels. A missing placement hides the annotation only.
export function placeMarkerMetrics(points,{width,height,obstacles=[]}){
 const result=new Map(),bounds=box(0,0,width,height)
 const visible=points.filter(p=>p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height)
 const pin=p=>box(p.x-23,p.y-23,46,46)
 const occupied=[...obstacles,...visible.map(pin)]
 const distance=p=>Math.hypot(p.x-width/2,p.y-height/2)
 visible.sort((a,b)=>Number(!!b.selected)-Number(!!a.selected)||distance(a)-distance(b))
 for(const p of visible){
   const candidate=(w,h)=>box(p.x-w/2,p.y-33-h,w,h)
   const sizes=[candidate(120,32)]
   if(p.image)sizes.push(candidate(164,48))
   const hit=fit(sizes,pin(p),bounds,occupied,'bottom')
   if(!hit)continue
   const r=hit.rect
   occupied.push(r)
   result.set(p.key,{left:Math.round(r.left-p.x),top:Math.round(r.top-p.y),photo:hit.level===1})
 }
 return result
}
