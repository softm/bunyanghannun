import {appendSavedCard,reflectCollection} from './comparison-workspace.mjs'
import {mountVisitPlanner} from './visit-route.mjs'
import {openMapReport} from './report.mjs'
import {moveSavedItem,createSavedOrderHandle} from './saved-order.mjs'
// Service adapters supply public records. Do not serialize account data or location.
function el(tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text!=null)node.textContent=text
  return node
}
function action(label,run){
  const b=el('button','',label);b.type='button';b.onclick=run;return b
}
async function share(title,rows){
  if(!rows.length)return
  const text=[title,...rows.map((r,i)=>[i+1+'. '+r.name,r.address,r.summary,r.url].filter(Boolean).join(' · '))].join('\n')
  try{
    if(navigator.share){await navigator.share({title,text});return}
  }catch(e){if(e.name==='AbortError')return}
  try{await navigator.clipboard.writeText(text);window.alert('목록을 복사했습니다.')}
  catch{window.prompt('공유할 목록을 복사하세요.',text)}
}
export function mountCareTools({root,care,title,signal,compare}){
  const tools=root.querySelector('.hn-tools')
  const summary=el('div','hn-care-summary')
  const facts=el('div','hn-care-stats')
  let current=[]
  const included=()=>{
    if(root.dataset.workspace!=='saved'||care.savedKind?.()!=='compared')return current
    const ids=new Set(care.compared().map(r=>String(r.id)))
    return current.filter(r=>ids.has(String(r.id)))
  }
  const shareList=action('목록 공유',()=>share(title+' · 표시된 목록 '+included().length+'건',included()))
  summary.append(facts,shareList)
  tools.after(summary)
  const planner=mountVisitPlanner(document)
  signal.addEventListener('abort',()=>planner.close(),{once:true})
  function route(rows){
    const valid=rows.filter(r=>Number.isFinite(r.point?.lat)&&Number.isFinite(r.point?.lng))
    if(valid.length<2)return window.alert('좌표가 확인된 항목을 두 곳 이상 담아 주세요.')
    if(valid.length<rows.length&&!window.confirm('좌표가 확인된 '+valid.length+'곳으로 경로를 계획할까요?'))return
    planner.open(valid)
  }
  function report(rows){
    if(!rows.length)return window.alert('먼저 항목을 담아 주세요.')
    openMapReport(document,{title:title+' 비교 보고서',items:rows,comparison:true,
      fields:[{label:'주소',value:r=>r.address},{label:'주요 정보',value:r=>r.summary},...(care.fields||[])],
      note:'현재 표시된 자료입니다. 방문 전 최신 정보를 확인하세요.'})
  }
  root.addEventListener('hn-collection',e=>{
    const rows=care.compared?.()||[]
    if(e.detail==='route')route(rows)
    if(e.detail==='report')report(rows)
    if(e.detail==='share')share(title+' 비교함',rows)
  },{signal})
  const saved=el('div','hn-care-actions')
  const key=title+':saved-order:v1'
  let order=[]
  try{const a=JSON.parse(localStorage.getItem(key));if(Array.isArray(a))order=a.filter(id=>typeof id==='string')}catch{}
  let pairs=[]
  function arrange(){
    const ranks=new Map(order.map((id,i)=>[id,i]))
    const rank=r=>ranks.get(r.item.id)??Infinity
    pairs.sort((a,b)=>rank(a)-rank(b))
    current=pairs.map(v=>v.item)
    if(!pairs.length)return
    const parent=pairs[0].node.parentElement,after=[...parent.children].filter(n=>n.dataset.hnOrderId).at(-1)?.nextSibling||null
    pairs.forEach(({node},i)=>{
      parent.insertBefore(node,after)
      const rank=node.querySelector('.hn-service-rank');if(rank)rank.textContent=String(i+1)
    })
  }
  function move(from,to){
    const ids=current.map(v=>v.id)
    order=moveSavedItem(ids,from,to).concat(order.filter(id=>!ids.includes(id))).slice(0,2000)
    try{localStorage.setItem(key,JSON.stringify(order))}catch{}
    arrange()
    pairs.find(v=>v.item.id===from)?.node?.querySelector('.hn-order-handle')?.focus()
  }
  const openCompare=action('비교하기',compare)
  saved.append(openCompare,action('경로탐색',()=>route(included())),action('보고서',()=>report(included())))
  if(care.switchSaved){
    const tabs=el('div','hn-care-tabs')
    const choice=(id,label)=>action(label,()=>care.switchSaved(id))
    tabs.append(choice('favorites','즐겨찾기'),choice('compared','비교함'))
    tabs.firstChild.dataset.collection='favorites'
    tabs.lastChild.dataset.collection='comparison'
    summary.prepend(tabs)
  }
  if(care.manage)saved.append(action('관리',care.manage))
  const panel=root.querySelector('.hn-panel')
  panel.append(saved)
  function update(rows,nodes){
    current=rows.map(care.record)
    const active=root.dataset.workspace==='saved'
    saved.hidden=!active
    if(care.savedCard){
      if(active&&tools.previousElementSibling!==summary)tools.before(summary)
      if(!active&&tools.nextElementSibling!==summary)tools.after(summary)
    }
    const tabs=summary.querySelector('.hn-care-tabs')
    if(tabs){
      tabs.hidden=!active
      const compareTab=care.savedKind()==='compared'
      reflectCollection(root,compareTab?'comparison':'favorites')
      tabs.lastChild.textContent='비교함 '+care.compared().length
      tabs.firstChild.textContent='즐겨찾기 '+care.favoriteCount()
      tabs.lastChild.setAttribute('aria-pressed',String(compareTab))
      tabs.firstChild.setAttribute('aria-pressed',String(!compareTab))
    }
    pairs=current.map((item,i)=>({item,node:nodes[i],source:rows[i]}))
    const selected=active&&care.savedKind?.()==='compared'?new Set(care.compared().map(r=>String(r.id))):null
    for(const {item,node,source} of pairs){
      if(!node)continue
      const removed=selected&&!selected.has(String(item.id))
      node.toggleAttribute('data-comparison-removed',!!removed)
      const toggle=node.querySelector('[data-service-action=compare]')
      if(removed&&toggle){
        toggle.title='비교함에 다시 담기'
        toggle.setAttribute('aria-label',item.name+' 비교함에 다시 담기')
      }
      node.querySelector('.hn-order-handle')?.remove()
      delete node.dataset.hnOrderId
      if(!active||node.tagName==='TR')continue
      const opener=care.savedCard&&node.querySelector(care.savedOpener)
      if(opener)appendSavedCard(opener,care.savedCard(source))
      node.dataset.hnOrderId=item.id
      const handle=createSavedOrderHandle(document,{id:item.id,name:item.name,getIds:()=>current.map(r=>r.id),onMove:move})
      handle.onclick=e=>e.stopPropagation()
      node.append(handle)
    }
    if(active&&pairs.length&&pairs.every(p=>p.node&&p.node.tagName!=='TR'&&p.node.parentElement===nodes[0].parentElement))arrange()
    const stats=care.metrics?.(rows)||[]
    facts.replaceChildren(...[['표시',rows.length+'건'],...stats].map(([label,value])=>{
      const cell=el('span','',label+' ');if(label==='표시')cell.dataset.total='';cell.append(el('b','',value));return cell
    }))
    shareList.disabled=!included().length
    shareList.title='선택된 '+included().length+'건 공유'
  }
  return {update}
}
