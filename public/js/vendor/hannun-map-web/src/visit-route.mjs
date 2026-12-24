import {openMapReport} from './report.mjs'
import {distance} from './geo.mjs'
import {navigationLinks} from './navigation.mjs'
import {mapIcon} from './icons.mjs'
const valid=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=85&&Math.abs(p.lng)<=180
// Shortest open path for at most 16 stops. Each state is a remaining set and its first stop.
function shortestOrder(stops,start,fixed){
 const points=fixed?stops.slice(1):stops,n=points.length,all=(1<<n)-1
 const cost=new Float64Array((all+1)*n),next=new Int8Array(cost.length)
 const distances=points.map(a=>points.map(b=>distance(a.point,b.point)))
 for(let mask=1;mask<=all;mask++){
   for(let bits=mask;bits;bits&=bits-1){
     const i=31-Math.clz32(bits&-bits),rest=mask^(1<<i)
     if(!rest)continue
     let best=Infinity
     for(let candidates=rest;candidates;candidates&=candidates-1){
       const j=31-Math.clz32(candidates&-candidates)
       const length=distances[i][j]+cost[rest*n+j]
       if(length<best){best=length;next[mask*n+i]=j}
     }
     cost[mask*n+i]=best
   }
 }
 let first=0,best=Infinity
 for(let i=0;i<n;i++){
   const length=distance(start,points[i].point)+cost[all*n+i]
   if(length<best){first=i;best=length}
 }
 const result=fixed?[stops[0]]:[]
 for(let mask=all;mask;){
   result.push(points[first])
   const choice=next[mask*n+first]
   mask^=1<<first;first=choice
 }
 return result
}

export function planVisitRoute(items,{origin=null,optimize=true,limit=16}={}){
 if(!Array.isArray(items)||items.length<2||items.length>limit)throw Error('방문 시설은 2곳부터 '+limit+'곳까지 선택해 주세요.')
 if(origin!==null&&!valid(origin))throw Error('출발지 좌표를 확인해 주세요.')
 const distinct=new Set(),stops=items.map(r=>{
   if(typeof r?.id!=='string'||!r.id||distinct.has(r.id)||!valid(r.point))throw Error('시설 ID 또는 좌표를 확인해 주세요.')
   distinct.add(r.id);return {id:r.id,name:String(r.name??r.id),address:String(r.address??''),point:{lat:r.point.lat,lng:r.point.lng}}
 })
 const start=origin?{lat:origin.lat,lng:origin.lng}:stops[0].point,ordered=optimize?[]:[...stops]
 if(optimize&&stops.length<=16)ordered.push(...shortestOrder(stops,start,!origin))
 else if(optimize){
   const remaining=[...stops];let current=start
   if(!origin)ordered.push(remaining.shift())
   while(remaining.length){let best=0;for(let i=1;i<remaining.length;i++)if(distance(current,remaining[i].point)<distance(current,remaining[best].point))best=i;const next=remaining.splice(best,1)[0];ordered.push(next);current=next.point}
   // Preserve the first facility when origin absent; improve open route only.
   const min=origin?0:1
   for(let pass=0;pass<limit;pass++){let changed=false
     for(let i=min;i<ordered.length-1;i++)for(let j=i+1;j<ordered.length;j++){
       const before=i?ordered[i-1].point:start,after=ordered[j+1]?.point
       const old=distance(before,ordered[i].point)+(after?distance(ordered[j].point,after):0)
       const next=distance(before,ordered[j].point)+(after?distance(ordered[i].point,after):0)
       if(next+1e-8<old){ordered.splice(i,j-i+1,...ordered.slice(i,j+1).reverse());changed=true}
     }
     if(!changed)break
   }
 }
 const baselineKm=stops.reduce((total,r,i)=>total+distance(i?stops[i-1].point:start,r.point),0)
 let previous=start
 const legs=ordered.map((r,i)=>{const from=previous,km=distance(from,r.point);previous=r.point;return {id:r.id,from,to:r.point,km,hasLeg:!!origin||i>0}})
 const path=origin?[start,...ordered.map(r=>r.point)]:ordered.map(r=>r.point)
 return {kind:'straight',baselineKm,optimized:optimize,origin:origin?start:null,stops:ordered,legs,path,distanceKm:legs.reduce((sum,l)=>sum+l.km,0)}
}
// Approved road provider can be injected by the host. No hardcoded service
// credentials/proxy, no request without explicit caller invocation.
export async function resolveVisitRoute(plan,{provider,signal,candidates=[]}={}){
 if(typeof provider!=='function')return plan
 if(signal?.aborted)throw Error('cancelled')
 if(candidates.length){
   const key=p=>JSON.stringify(p.stops.map(s=>s.id))
   const signature=p=>JSON.stringify([p.origin,p.stops.map(s=>[s.id,s.point.lat,s.point.lng]).sort((a,b)=>a[0].localeCompare(b[0]))])
   const seen=new Set(),routes=[]
   for(const candidate of [plan,...candidates]){
     if(seen.has(key(candidate))||signature(candidate)!==signature(plan)||(!plan.origin&&candidate.stops[0].id!==plan.stops[0].id))continue
     seen.add(key(candidate))
     const route=await resolveVisitRoute(candidate,{provider,signal})
     if(route.kind==='road')routes.push(route)
     else if(!routes.length)break
     if(seen.size>=3)break
   }
   if(!routes.length)return {...plan,roadUnavailable:true}
   const winner=routes.reduce((a,b)=>a.durationSeconds<=b.durationSeconds?a:b)
   return {...winner,optimized:true,baselineKm:plan.baselineKm,roadCount:routes.length}
 }
 try{
   const data=await provider({start:plan.path[0],goal:plan.path.at(-1),waypoints:plan.path.slice(1,-1),signal})
   if(signal?.aborted)throw Error('cancelled')
   if(!Array.isArray(data?.path)||data.path.length<2||data.path.length>100000||!data.path.every(valid)||!Number.isFinite(data.distanceMeters)||data.distanceMeters<0||!Number.isFinite(data.durationSeconds)||data.durationSeconds<0)throw Error('invalid road route')
   return {...plan,kind:'road',path:data.path.map(p=>({lat:p.lat,lng:p.lng})),distanceMeters:data.distanceMeters,durationSeconds:data.durationSeconds}
 }catch(error){if(signal?.aborted)throw error;return {...plan,roadUnavailable:true}}
}
export function visitLegNavigation(from,stop){
 const target=navigationLinks(stop)
 if(!valid(from)||!valid(stop.point)||Math.abs(from.lat)>85||Math.abs(stop.point.lat)>85)return target.web
 const radius=6378137,place=(p,name)=>[radius*p.lng*Math.PI/180,radius*Math.log(Math.tan(Math.PI/4+p.lat*Math.PI/360)),encodeURIComponent(name), '', 'ADDRESS_POI'].join(',')
 return 'https://map.naver.com/p/directions/'+place(from,'출발지')+'/'+place(stop.point,stop.name)+'/-/car'
}
// The server holds API credentials. Endpoint is supplied by the consuming service.
export function createDirectionsProvider({endpoint,fetcher=globalThis.fetch,timeoutMs=15000}={}){
 const url=new URL(endpoint);if(url.protocol!=='https:'||url.username||url.password)throw Error('HTTPS directions endpoint required')
 return async ({start,goal,waypoints=[],signal})=>{
  if(![start,goal,...waypoints].every(valid)||waypoints.length>15)throw Error('invalid coordinates')
  const controller=new AbortController(),cancel=()=>controller.abort();if(signal?.aborted)cancel();signal?.addEventListener('abort',cancel,{once:true})
  const timer=setTimeout(cancel,timeoutMs)
  try{
   const res=await fetcher(url.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({start,goal,waypoints,option:'traoptimal'}),signal:controller.signal,credentials:'omit'})
   if(!res.ok)throw Error('도로 경로 응답 오류')
   const data=await res.json()
   if(!Array.isArray(data.path))throw Error('도로 경로 누락')
   const metres=data.summary?.distance??data.distance,ms=data.summary?.duration??data.duration
   if(!Number.isFinite(metres)||!Number.isFinite(ms))throw Error('도로 경로 요약 누락')
   return {path:data.path.map(p=>Array.isArray(p)?{lng:p[0],lat:p[1]}:p),distanceMeters:metres,durationSeconds:ms/1000}
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }
}
export function visitRouteSummary(plan){
 return plan.kind==='road'?'도로 거리 '+(plan.distanceMeters/1000).toFixed(1)+'km · 약 '+Math.round(plan.durationSeconds/60)+'분':'직선거리 합계 '+plan.distanceKm.toFixed(1)+'km (도로 거리 아님)'
}
function orderSummary(plan){
 if(plan.roadCount)return (plan.roadCount>1?'추천 순서 · 도로 '+plan.roadCount+'개 후보 중 예상시간 최소':'도로 확인 1개 · 시간 비교 불가')+' · '+(plan.origin?'현재 위치 출발':'첫 방문지 고정')
 const delta=Math.max(0,(plan.baselineKm??plan.distanceKm)-plan.distanceKm)
 return (plan.optimized?'추천 순서':'직접 정한 순서')+' · '+(plan.origin?'현재 위치 출발':'첫 방문지 고정')+' · 직선거리 '+(plan.baselineKm??plan.distanceKm).toFixed(1)+' → '+plan.distanceKm.toFixed(1)+'km'+(delta>=.05?' ('+delta.toFixed(1)+'km 단축)':'')
}
export function openVisitRouteReport(doc,plan){
 const fields=plan.stops.map((stop,i)=>({label:(i+1)+'. '+stop.name,value:()=>[stop.address,plan.legs[i].hasLeg?'구간 직선거리 '+plan.legs[i].km.toFixed(1)+'km':'출발'].filter(Boolean).join(' · ')}))
 return openMapReport(doc,{title:'방문 경로 보고서',items:[{name:'방문 일정'}],fields:[{label:'순서 기준',value:()=>orderSummary(plan)},{label:'전체 경로',value:()=>visitRouteSummary(plan)},...fields],note:plan.kind==='road'?'도로 거리와 예상 시간은 전체 경로 기준입니다. 구간별 거리는 직선거리입니다.':'직선거리만 표시합니다. 실제 도로 거리와 예상 이동시간은 확인되지 않았습니다.'})
}
export function mountVisitPlanner(doc,{items=()=>[],getOrigin=()=>null,onDraw,provider,limit=16}={}){
 let dialog,abort,sequence=0
 const el=(tag,txt)=>{const n=doc.createElement(tag);if(txt!=null)n.textContent=String(txt);return n}
 function open(input=items()){
   dialog?.close();dialog?.remove();const d=el('dialog');dialog=d;d.className='hn-visit-dialog';d.setAttribute('aria-label','선택 시설 방문 경로')
   const heading=el('header'),h=el('h2','방문 경로'),close=el('button','닫기');close.type='button';close.onclick=()=>d.close();heading.append(h,close)
   const note=el('p','시설 2~'+limit+'곳을 선택하세요. 직선 최단 순서와 직접 정한 순서 등 최대 3개 경로의 도로 예상시간을 비교합니다. 실패 시 직선거리만 표시합니다.')
   const options=el('div');options.className='hn-visit-options';const selectOrigin=el('select')
   for(const [v,txt] of [['first','첫 시설부터'],['location','확인한 현재 위치부터']]){const opt=el('option',txt);opt.value=v;selectOrigin.append(opt)}
   selectOrigin.options[1].disabled=!valid(getOrigin());selectOrigin.setAttribute('aria-label','출발지')
   const optLabel=el('label'),opt=el('input');opt.type='checkbox';opt.checked=true;optLabel.append(opt,doc.createTextNode(' 도로 예상시간 기준 추천 순서'));options.append(selectOrigin,optLabel)
   const chosen=new Set(input.slice(0,limit).map(x=>x.id)),order=[...input]
   const list=el('ol');list.className='hn-visit-list'
   const status=el('p');status.setAttribute('role','status')
   const result=el('div');result.className='hn-visit-result'
   const actions=el('div');actions.className='hn-collection-actions'
   const compute=el('button','방문 순서 계산'),draw=el('button','지도에 방문 순서 표시');compute.type=draw.type='button';draw.disabled=true;actions.append(compute);if(onDraw)actions.append(draw);const report=el('button','경로 보고서');report.type='button';report.disabled=true;report.onclick=()=>{if(plan)openVisitRouteReport(doc,plan)};actions.append(report)
   let plan=null
   function dirty(){sequence++;abort?.abort();plan=null;draw.disabled=report.disabled=true;result.replaceChildren();status.textContent='선택 '+chosen.size+'곳';compute.disabled=false}
   function render(){list.replaceChildren();order.forEach((r,i)=>{const li=el('li'),label=el('label'),check=el('input');check.type='checkbox';check.checked=chosen.has(r.id);check.onchange=()=>{if(check.checked&&chosen.size>=limit){check.checked=false;status.textContent='최대 '+limit+'곳까지 선택할 수 있습니다.';return}check.checked?chosen.add(r.id):chosen.delete(r.id);dirty()};label.append(check,el('span',r.name));li.append(label)
     for(const [delta,txt] of [[-1,'위로'],[1,'아래로']]){const b=el('button',delta<0?'↑':'↓');b.type='button';b.setAttribute('aria-label',r.name+' '+txt);b.disabled=i+delta<0||i+delta>=order.length;b.onclick=()=>{const j=i+delta;[order[i],order[j]]=[order[j],order[i]];opt.checked=false;dirty();render()};li.append(b)}
     list.append(li)})
   }
   selectOrigin.onchange=opt.onchange=dirty;render();dirty()
   compute.onclick=async()=>{const token=++sequence;abort?.abort();abort=new AbortController();const signal=abort.signal;draw.disabled=report.disabled=true;compute.disabled=true
     try{const start=selectOrigin.value==='location'?getOrigin():null;if(selectOrigin.value==='location'&&!valid(start))throw Error('현재 위치를 다시 확인해 주세요.')
       const selected=order.filter(r=>chosen.has(r.id))
       const base=planVisitRoute(selected,{origin:start,optimize:opt.checked,limit})
       const candidates=[]
       if(opt.checked&&provider){
         const manual=rows=>planVisitRoute(rows,{origin:start,optimize:false,limit})
         candidates.push(manual(selected))
         const alternate=[...base.stops],first=start?0:1
         if(alternate.length-first>1){
           let i=first
           for(let j=first+1;j<alternate.length-1;j++)if(base.legs[j+1].km>base.legs[i+1].km)i=j
           alternate.splice(i,2,alternate[i+1],alternate[i])
           candidates.push(manual(alternate))
         }
         status.textContent='도로 예상시간 비교 중…'
       }
       const next=await resolveVisitRoute(base,{provider,signal,candidates});if(token!==sequence||!d.open)return;plan=next;result.replaceChildren()
       result.append(el('strong',visitRouteSummary(next)),el('p',orderSummary(next)),el('small','복귀 구간 제외 · 도로 거리와 시간은 선택한 순서 전체 기준'))
       const ol=el('ol');next.stops.forEach((r,i)=>{const li=el('li'),leg=next.legs[i];li.append(el('strong',r.name),el('small',r.address),el('small',leg.hasLeg?'직선 '+leg.km.toFixed(1)+'km':'첫 방문지 · 출발'));const a=el('a','네이버 지도 길찾기');a.target='_blank';a.rel='noopener noreferrer';a.href=leg.hasLeg?visitLegNavigation(leg.from,r):navigationLinks(r).web;li.append(a);ol.append(li)});result.append(ol);draw.disabled=report.disabled=false;status.textContent=next.roadUnavailable?'도로 정보 확인 실패 · 직선거리 순서 표시':'방문 순서를 확인하세요.'
     }catch(e){if(token===sequence)status.textContent=e.message||'방문 순서를 계산할 수 없습니다.'}
     finally{if(token===sequence)compute.disabled=false}
   }
   draw.onclick=()=>{if(!plan)return;const value=plan;d.close();onDraw?.(value)}
   d.addEventListener('close',()=>{sequence++;abort?.abort();if(dialog===d)dialog=null;d.remove()},{once:true})
   d.append(heading,note,options,list,actions,status,result);doc.body.append(d);d.showModal()
 }
 return {open,get isOpen(){return !!dialog?.open},close(){dialog?.close()}}
}
// Independent route layer, preserving existing marker diff and map lifecycle.
export function createNaverVisitOverlay({maps,map}){
 let line=null,pins=[]
 function clear(){line?.setMap(null);line=null;for(const p of pins)p.setMap(null);pins=[]}
 function draw(plan){clear();if(!plan||!maps.Polyline||!maps.Marker||!maps.LatLng||!maps.Point)return false
   const at=p=>new maps.LatLng(p.lat,p.lng)
   line=new maps.Polyline({map,path:plan.path.map(at),strokeColor:plan.kind==='road'?'#6d35dc':'#7855a4',strokeWeight:5,strokeOpacity:.85,strokeStyle:plan.kind==='road'?'solid':'shortdash',clickable:false})
   pins=plan.stops.map((r,i)=>new maps.Marker({map,position:at(r.point),clickable:false,zIndex:2000,icon:{content:'<span class="hn-visit-pin">'+(i+1)+'</span>',anchor:new maps.Point(12,28)}}))
   return true
 }
 return {draw,clear}
}
