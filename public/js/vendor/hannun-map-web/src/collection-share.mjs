import {createThumbnail} from './detail-tools.mjs'
import {mapIcon} from './icons.mjs'
const validId=id=>typeof id==='string'&&/^[\p{L}\p{N}:._-]{1,160}$/u.test(id)
const kinds=['favorites','comparison']
const siteOK=s=>typeof s==='string'&&/^[a-z0-9_-]{1,64}$/.test(s)
const MAX_URL=24000
function payload({site,kind,ids},{maxItems=500}={}){
 if(!siteOK(site)||!kinds.includes(kind)||!Array.isArray(ids)||!ids.length||ids.length>maxItems||!ids.every(validId))throw Error('공유할 목록을 확인해 주세요.')
 return {v:1,site,kind,ids:[...new Set(ids)]}
}
// Explicitly selected public facility IDs only. No user state, location, token,
// account ID, or unrelated URL query. Link is public to anyone who receives it.
export function createCollectionShareUrl(href,data,options){
 const url=new URL(href);if(!['https:','http:'].includes(url.protocol))throw Error('공유 주소를 확인해 주세요.')
 url.search='';url.hash='';url.username='';url.password=''
 url.searchParams.set('hns',JSON.stringify(payload(data,options)))
 if(url.href.length>MAX_URL)throw Error('공유 목록이 너무 깁니다. 나누어 공유해 주세요.')
 return url.href
}
export function readCollectionShareUrl(href,{site,maxItems=500,validIds}={}){
 try{
   const url=new URL(href),raw=url.searchParams.get('hns')
   if(raw===null)return null
   if(raw.length>MAX_URL||url.href.length>MAX_URL||url.searchParams.getAll('hns').length!==1)throw Error()
   const parsed=JSON.parse(raw);if(parsed?.v!==1||parsed.site!==site)throw Error()
   const data=payload(parsed,{maxItems}),found=validIds?data.ids.filter(id=>validIds.has(id)):data.ids
   return {...data,ids:found,missing:data.ids.length-found.length,total:data.ids.length}
 }catch{return {error:'올바르지 않은 공유 목록입니다.'}}
}
export function clearCollectionShareUrl(href){const url=new URL(href);url.searchParams.delete('hns');return url.href}
// Optional native host bridge is opt-in; otherwise Web Share -> clipboard -> manual copy.
export async function shareCollectionLink({url,title},env=globalThis){
 const native=env.HannunTextShare
 if(typeof native?.postMessage==='function'){
   try{native.postMessage(JSON.stringify({url,title}));return 'native-requested'}catch{}
 }
 try{if(typeof env.navigator?.share==='function'){await env.navigator.share({url,title});return 'shared'}}catch(e){if(e?.name==='AbortError')return 'cancelled'}
 try{await env.navigator.clipboard.writeText(url);return 'copied'}catch{return 'manual'}
}
export function mountCollectionShare(doc,{site,href=()=>doc.location.href,rows,onView,onImport,onRoute,onCompare,itemLabel='시설',unit='곳',maxItems=500}={}){
 const win=doc.defaultView,el=(tag,txt)=>{const n=doc.createElement(tag);if(txt!=null)n.textContent=String(txt);return n}
 let dialog
 function panel(title,note){
   dialog?.close();dialog?.remove();const previous=doc.activeElement
   const d=el('dialog');d.className='hn-collection-dialog';d.setAttribute('aria-label',title)
   const head=el('header'),heading=el('h2',title),close=el('button','닫기');close.type='button';close.onclick=()=>d.close();head.append(heading,close)
   const list=el('ol');list.className='hn-collection-list'
   const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite')
   const actions=el('div');actions.className='hn-collection-actions'
   d.append(head,el('p',note),list,actions,status);doc.body.append(d);dialog=d
   d.addEventListener('close',()=>{if(dialog===d)dialog=null;d.remove();if(previous?.isConnected)previous.focus({preventScroll:true})},{once:true})
   const action=(label,fn,icon)=>{const b=el('button');b.type='button';if(icon)b.append(mapIcon(doc,icon));b.append(doc.createTextNode(' '+label));b.onclick=fn;actions.append(b);return b}
   return {d,list,status,action}
 }
 const lookup=()=>new Map((rows?.()??[]).map(r=>[r.id,r]))
 function fill(list,ids){const m=lookup();for(const id of ids){const r=m.get(id),li=el('li');if(r&&'image' in r)li.append(createThumbnail(doc,r.image,r.name));li.append(el('strong',r?.name??id));if(r?.address)li.append(el('small',r.address));list.append(li)}}
 function open(kind,ids){
   const p=panel(kind==='comparison'?'비교함 공유':(itemLabel==='시설'?'':itemLabel+' ')+'즐겨찾기 공유','공유하는 '+itemLabel+' ID는 링크를 받은 사람에게 공개됩니다. 계정·현재 위치·검색 기록은 포함하지 않습니다.')
   let url
   try{const state=payload({site,kind,ids},{maxItems});url=createCollectionShareUrl(href(),state,{maxItems});fill(p.list,state.ids)
     const input=el('textarea');input.readOnly=true;input.value=url;input.rows=2;input.setAttribute('aria-label','공유 링크');p.list.after(input)
     p.action('카카오톡 등 공유',async()=>{const method=await shareCollectionLink({url,title:(kind==='comparison'?'비교함':'즐겨찾기')+' '+state.ids.length+unit},win);p.status.textContent=({shared:'공유 요청을 완료했습니다.',cancelled:'공유를 취소했습니다.',copied:'링크를 복사했습니다. 카카오톡에 붙여넣으세요.',manual:'링크를 직접 선택해 복사해 주세요.','native-requested':'기기 공유창을 요청했습니다.'})[method]},'share')
     p.action('링크 복사',async()=>{try{await win.navigator.clipboard.writeText(url);p.status.textContent='링크를 복사했습니다.'}catch{input.focus();input.select();p.status.textContent='선택된 링크를 복사해 주세요.'}},'share')
   }catch(e){p.status.textContent=e.message}
   p.d.showModal()
 }
 function receive(incoming){
   if(!incoming)return false
   const p=panel('공유받은 '+(incoming.kind==='comparison'?'비교함':'즐겨찾기'),incoming.error??('공유 '+itemLabel+' '+incoming.ids.length+unit+(incoming.missing?' · 현재 데이터에서 확인되지 않는 '+incoming.missing+unit+' 제외':'')+'. 내 기기 목록은 자동으로 변경되지 않습니다.'))
   if(!incoming.error&&incoming.ids.length){
     fill(p.list,incoming.ids)
     if(onView)p.action('지도·목록에서 보기',()=>{p.d.close();onView(incoming)},'map')
     if(onCompare&&incoming.kind==='comparison')p.action('공유 비교표 보기',()=>{p.d.close();onCompare(incoming)},'compare')
     if(onRoute&&incoming.ids.length>=2)p.action('방문 순서 보기',()=>{p.d.close();onRoute(incoming)},'directions')
     if(onImport)p.action('내 목록에 추가',async()=>{try{await onImport(incoming);p.status.textContent='기존 목록을 유지하고 추가했습니다.'}catch(e){p.status.textContent=e.message||'추가하지 못했습니다.'}},'plus')
   }
   p.d.showModal();return true
 }
 return {open,receive,get isOpen(){return !!dialog?.open},close(){dialog?.close()}}
}
