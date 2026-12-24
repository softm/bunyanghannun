import {createThumbnail} from './detail-tools.mjs'
// Identity-preserving move: unknown IDs or equal source/target are no-ops.
export function moveSavedItem(ids,from,to){
 const next=[...ids],i=next.indexOf(from),j=next.indexOf(to)
 if(i<0||j<0||i===j)return next
 next.splice(i,1);next.splice(j,0,from);return next
}
// Opt-in drag handle, not a draggable card. Touch scroll outside the handle is unchanged.
export function createSavedOrderHandle(doc,{id,name,onMove,getIds,selector='[data-hn-order-id]'}){
 const b=doc.createElement('button');b.type='button';b.className='hn-order-handle';b.textContent='⠿';b.dataset.hnOrderId=id
 b.title='드래그하여 순서 변경 · 방향키로 이동';b.setAttribute('aria-label',name+' 순서 변경 (방향키)')
 let pointer=null
 b.onpointerdown=e=>{if(e.button!==0)return;e.stopPropagation();pointer=e.pointerId;b.setPointerCapture(e.pointerId);b.dataset.dragging='true'}
 b.onpointerup=e=>{if(pointer!==e.pointerId)return;e.stopPropagation();pointer=null;delete b.dataset.dragging;const target=doc.elementFromPoint(e.clientX,e.clientY)?.closest(selector)?.dataset.hnOrderId;if(target&&target!==id)onMove(id,target)}
 b.onpointercancel=b.onlostpointercapture=()=>{pointer=null;delete b.dataset.dragging}
 b.onkeydown=e=>{if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;const ids=getIds(),i=ids.indexOf(id),target=ids[i+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1)];e.preventDefault();e.stopPropagation();if(target!=null)onMove(id,target)}
 b.onclick=e=>{e.stopPropagation()}
 return b
}
// Safe marker badge content (no service-provided markup).
export function savedMarkerBadge({saved=0,compared=0}={}){
 const s=Number.isInteger(saved)&&saved>0?saved:0,c=Number.isInteger(compared)&&compared>0?compared:0
 return {text:s?'★':c?'+':'',label:[s?'즐겨찾기 '+s+'곳':'',c?'비교함 '+c+'곳':''].filter(Boolean).join(' · ')}
}

export function createMarkerMetric(doc,{value,count,label,image,placement}={}){
 const text=[value,count].filter(v=>v!=null&&v!=='').join(' · ')
 if(!text)return null
 const node=doc.createElement('span')
 node.className='hn-marker-metric'
 node.textContent=text
 if(placement){
   node.classList.add('hn-metric-placed')
   node.style.left='calc(50% + '+placement.left+'px)'
   node.style.top='calc(50% + '+placement.top+'px)'
   if(placement.photo&&image){
     node.classList.add('hn-metric-photo')
     const thumb=createThumbnail(doc,image,'')
     thumb.firstChild.remove()
     node.prepend(thumb)
   }
 }
 node.title=label||text
 return node
}
