import {createCollectionShareUrl,readCollectionShareUrl} from './vendor/hannun-map-web/src/collection-share.mjs'
import {openLinkActions} from './vendor/hannun-map-web/src/link-actions.mjs'

// Only public IDs cross devices. Never import a received list into local favorites.
export function connectLists({root,site,title,compared,details,regionAll=false,demo=false}){
  const incoming=readCollectionShareUrl(location.href,{site})
  let visible=[],received=false
  function send(rows,kind){
    const ids=[...new Set(rows.map(row=>String(row.id)))]
    if(!ids.length)return window.alert('공유할 항목이 없습니다.')
    try{
      const url=new URL(createCollectionShareUrl(location.href,{site,kind,ids}))
      if(regionAll)url.searchParams.set('region','all')
      if(demo)url.searchParams.set('demo','1')
      openLinkActions(document,{title:title+(kind==='comparison'?' 비교함':' 목록')+' '+ids.length+'건',url:url.href})
    }catch(e){
      if(ids.length===1)return window.alert(e.message)
      const half=Math.ceil(ids.length/2)
      const panel=dialog('한 링크에 담기 어려운 목록입니다. 나누어 공유해 주세요.')
      for(const [start,end] of [[0,half],[half,ids.length]]){
        button(panel,(start+1)+'~'+end+'번 공유',()=>send(ids.slice(start,end).map(id=>({id})),kind))
      }
    }
  }
  function button(parent,label,run){
    const b=document.createElement('button')
    b.type='button';b.textContent=label;b.onclick=run
    b.style.cssText='display:block;padding:12px;min-height:44px;width:100%;white-space:normal'
    parent.append(b)
  }
  function dialog(label){
    const d=document.createElement('dialog')
    d.setAttribute('aria-label',label)
    d.style.cssText='width:min(420px,90vw);max-height:80vh;overflow:auto;border:0;border-radius:16px;padding:18px'
    const h=document.createElement('h3');h.textContent=label;d.append(h)
    button(d,'닫기',()=>d.close())
    d.onclose=()=>d.remove()
    document.body.append(d);d.showModal()
    return d
  }
  root.addEventListener('click',event=>{
    if(!event.target.closest('.hn-care-summary > button'))return
    event.stopImmediatePropagation()
    send(visible,'favorites')
  },true)
  root.addEventListener('hn-collection',event=>{
    if(event.detail!=='share')return
    event.stopImmediatePropagation()
    send(compared(),'comparison')
  },true)
  return {
    update(rows){visible=rows},
    receive(rows){
      if(received||!incoming)return
      received=true
      if(incoming.error)return window.alert(incoming.error)
      const index=new Map(rows.map(row=>[String(row.id),row]))
      const found=incoming.ids.map(id=>index.get(id)).filter(Boolean)
      const d=dialog(title+' · 공유받은 '+(incoming.kind==='comparison'?'비교함':'목록')+' '+found.length+'건')
      if(found.length<incoming.ids.length)d.append('현재 확인할 수 없는 항목 '+(incoming.ids.length-found.length)+'건 제외')
      if(found.length)button(d,'다시 공유',()=>send(found,incoming.kind))
      for(const row of found)button(d,row.name||row.title||String(row.id),()=>{d.close();details(row.id)})
    }
  }
}
