import {renderBriefing} from './report.mjs'
import {createThumbnail} from './detail-tools.mjs'
import {createSavedOrderHandle} from './saved-order.mjs'
import {mapIcon} from './icons.mjs'

// Only the visible order is retained. The host's live collection remains the
// sole source of truth for persistence, counts, sharing, and limits.
export function createComparisonView(key=value=>value){
 let rows=new Map()
 function reset(){rows.clear();removed.clear()}
 function update(items,active=true){
   const live=new Map(Array.from(items,item=>[key(item),item]))
   if(!active){reset();return [...live.values()]}
   const pending=[...rows].some(([id])=>!live.has(id))
   const restored=[...live.keys()].some(id=>removed.has(id))
   if(!pending&&!restored)rows=live
   else for(const [id,item] of live)rows.set(id,item)
   removed=new Set([...rows.keys()].filter(id=>!live.has(id)))
   return [...rows.values()]
 }
 let removed=new Set()
 return {update,reset}
}
const tableViews=new WeakMap()

// Semantic table keeps a fixed attribute column and facility headers. Domain
// values, links, comparison limits and persistence are supplied by the host.
export function renderComparisonTable(host,{items=[],fields=[],showDifferences=false,briefing,image,id=row=>row.id,name=row=>row.name,badge=()=>'',onRemove,onRestore,onSelect,onMove,empty='비교할 장소를 담아 주세요.',valueText=v=>v==null||String(v).trim()===''?'정보 없음':String(v)}={}){
 if(!host?.ownerDocument)throw TypeError('comparison host required')
 const activeIds=new Set(items.map(id))
 const dialog=host.closest?.('dialog')
 if(onRestore&&dialog){
   let view=tableViews.get(host)
   if(!view){
     view=createComparisonView(id)
     tableViews.set(host,view)
     dialog.addEventListener('close',()=>{if(!dialog.open)view.reset()})
   }
   if(!dialog.open)view.reset()
   items=view.update(items)
 }
 const doc=host.ownerDocument,scroll=[host.scrollLeft,host.scrollTop]
 const el=(tag,cls,txt)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=String(txt);return n}
 host.classList.add('hn-comparison-scroll');host.setAttribute('tabindex','0')
 if(!items.length){host.replaceChildren(el('p','hn-comparison-empty',empty));return}
 const table=el('table','hn-comparison-table'),head=el('thead'),tr=el('tr'),first=el('th',null,'비교 항목');first.scope='col';tr.append(first)
 for(const [index,item] of items.entries()){
   const th=el('th');th.scope='col';const label=name(item),type=badge(item)
   if(image)th.append(createThumbnail(doc,image(item),label))
   if(showDifferences)th.append(el('span','hn-compare-rank',index+1))
   if(type)th.append(el('span','hn-comparison-badge',type))
   const title=el(onSelect?'button':'strong','hn-comparison-title',label)
   if(onSelect){title.type='button';title.onclick=()=>onSelect(id(item),item)}
   th.append(title)
   const removed=!activeIds.has(id(item))
   if(removed)th.dataset.removed='true'
   if(onRemove){
     const remove=el('button','hn-comparison-remove')
     remove.type='button'
     remove.setAttribute('aria-label',label+(removed?' 비교함에 다시 담기':' 비교함에서 빼기'))
     remove.append(mapIcon(doc,removed?'plus':'close'),doc.createTextNode(removed?' 다시 담기':' 빼기'))
     remove.onclick=()=>(removed?onRestore:onRemove)(id(item),item)
     th.append(remove)
   }
   if(onMove&&!removed){th.dataset.hnOrderId=id(item);th.append(createSavedOrderHandle(doc,{id:id(item),name:label,onMove,getIds:()=>[...activeIds],selector:'th[data-hn-order-id]'}))}
   tr.append(th)
 }
 head.append(tr);table.append(head)
 const body=el('tbody')
 for(const field of fields){
   const row=el('tr'),h=el('th',null,field.label);h.scope='row';row.append(h)
   for(const item of items){const td=el('td'),v=field.value(item)
     if(!activeIds.has(id(item)))td.dataset.removed='true'
     if(field.render){const child=field.render(v,item,doc);if(child?.nodeType)td.append(child);else td.textContent=valueText(child)}
     else td.textContent=valueText(v)
     row.append(td)
   }
   if(showDifferences&&items.length>1){
     const values=Array.from(row.children).slice(1).map(cell=>cell.querySelector('a')?.href||cell.textContent.trim())
     row.dataset.diff=String(new Set(values.map(String)).size>1)
   }
   body.append(row)
 }
 table.append(body)
 if(showDifferences&&items.length>1){
   const bar=el('div','hn-diff-bar'),button=el('button',null,'차이만 보기')
   button.type='button'
   const different=body.querySelectorAll('[data-diff=true]').length
   bar.append(el('strong',null,(activeIds.size===items.length?items.length+'곳 비교':activeIds.size+'곳 담김 · '+items.length+'곳 표시')+' · 다른 항목 '+different+'개'),button)
   function apply(only){
     button.setAttribute('aria-pressed',String(only))
     button.textContent=only?'전체 보기':'차이만 보기'
     for(const row of body.children)row.hidden=only&&row.dataset.diff==='false'
   }
   button.disabled=!different
   apply(different>0&&host.querySelector('.hn-diff-bar button')?.getAttribute('aria-pressed')==='true')
   button.onclick=()=>apply(button.getAttribute('aria-pressed')!=='true')
   host.replaceChildren(bar,table)
 }else host.replaceChildren(table)
 if(briefing)host.append(renderBriefing(doc,briefing))
 host.scrollLeft=scroll[0];host.scrollTop=scroll[1]
}

// This component lives inside the existing map/section; no additional data store.
export function mountSavedWorkspace(host,{savedCards=false,mapRoot,onClear,onFind,onCompare,onSync,onShare,onRoute,onReport,collections=[],onCollection,label='담은 장소',empty='담은 장소가 없습니다.'}={}){
 if(!host?.ownerDocument)throw TypeError('saved host required')
 const doc=host.ownerDocument,node=doc.createElement('section');node.className='hn-saved-workspace';node.hidden=true
 const title=doc.createElement('strong');title.textContent=label
 const count=doc.createElement('span');count.className='hn-saved-count';count.setAttribute('aria-live','polite')
 const heading=doc.createElement('div');heading.className='hn-saved-heading';heading.append(title,count)
 const actions=doc.createElement('div');actions.className='hn-saved-actions'
 function btn(icon,label,run){const b=doc.createElement('button');b.type='button';b.title=label;b.append(mapIcon(doc,icon),doc.createTextNode(' '+label));b.onclick=run;actions.append(b);return b}
 const tabs=doc.createElement('div')
 tabs.className='hn-saved-tabs'
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label','저장 목록 선택')
 const choices=collections.map(({key,label})=>{
   const b=doc.createElement('button');b.type='button';b.dataset.collection=key
   b.onclick=()=>onCollection(key);tabs.append(b)
   return (selected,counts)=>{b.textContent=label+' '+(counts[key]??0);b.setAttribute('aria-pressed',String(selected===key))}
 })
 if(onFind)btn('search','전체 검색',onFind)
 const compare=onCompare?btn('compare','비교표 보기',onCompare):null
 const report=onReport?btn('report','비교 보고서',onReport):null
 if(onSync)btn('refresh','계정 동기화',onSync)
 const share=onShare?btn('share','공유',onShare):null
 const route=onRoute?btn('directions','방문 경로',onRoute):null
 const panel=savedCards&&(mapRoot?.querySelector('.hn-panel')??host.closest('.hn-panel'))
 const dock=doc.createElement('div')
 const clear=onClear?btn('trash','비교함 비우기',onClear):null
 if(panel){
   panel.dataset.savedCards='true'
   dock.className='hn-saved-actions hn-saved-dock'
   for(const [b,text] of [[compare,'비교하기'],[route,'경로탐색'],[report,'보고서']]){
     if(b){b.lastChild.textContent=' '+text;dock.append(b)}
   }
   for(const b of [clear,share])if(b){
     b.title=b.textContent.trim();b.setAttribute('aria-label',b.title);b.lastChild.remove();heading.append(b)
   }
   panel.append(dock)
 }
 const msg=doc.createElement('p');msg.className='hn-saved-empty';msg.textContent=empty
 node.append(heading,...(choices.length?[tabs]:[]),actions,msg);host.append(node)
 let brief
 function update({briefing,active=false,savedCount=0,compareCount=0,selected,counts={},emptyText=empty}={}){
   node.hidden=dock.hidden=!active
   if(mapRoot&&choices.length&&selected){
     reflectCollection(mapRoot,selected)
     title.textContent=collections.find(c=>c.key===selected)?.label||label
   }
   const expanded=brief?.open
   brief?.remove()
   if(active&&panel&&savedCount&&briefing){
     brief=renderBriefing(doc,briefing)
     brief.open=!!expanded
     dock.prepend(brief)
   }
   if(clear)clear.disabled=!compareCount
   for(const sync of choices)sync(selected,counts)
   count.textContent=' '+savedCount+'곳';msg.hidden=savedCount!==0;msg.textContent=emptyText
   if(compare){compare.disabled=!compareCount;if(!panel)compare.lastChild.textContent=' 비교표 '+compareCount+'곳'}
   if(report)report.disabled=!compareCount
   if(share)share.disabled=!savedCount
   if(route)route.disabled=savedCount<2
 }
 return Object.freeze({element:node,update,destroy(){dock.remove();if(panel)delete panel.dataset.savedCards;node.remove()}})
}

// Mutate exactly one caller-owned collection. No implicit enrollment or storage.
export function toggleCollectionId(ids,id,limit=Infinity){
  if(!(ids instanceof Set)||typeof id!=='string'||!id.length)throw new TypeError('Set and nonempty string id required')
  if(limit!==Infinity&&(!Number.isSafeInteger(limit)||limit<0))throw new RangeError('invalid collection limit')
  if(ids.delete(id))return true
  if(ids.size>=limit)return false
  ids.add(id)
  return true
}

// Both destinations share the saved workspace, but never infer intent from its contents.
export function createCollectionMenu(open){
 if(typeof open!=='function')throw new TypeError('collection handler required')
 const entry=(collection,icon,label)=>({workspace:'saved',collection,icon,label,run:()=>open(collection)})
 return [entry('favorites','heart','즐겨찾기'),entry('comparison','plus','비교함')]
}

export function reflectCollection(root,kind){
 root.dataset.collectionKind=kind
 const active=root.dataset.workspace==='saved'
 for(const b of root.querySelectorAll('.hn-bottomnav [data-destination]')){
   b.setAttribute('aria-current',active&&b.dataset.destination===kind?'page':'false')
 }
}

// Render only text supplied by the service. Keep the original opener, drag
// handle, comparison, favorite and navigation events on their native elements.
export function appendSavedCard(opener,{name,address,metrics=[],tags=[]}={}){
 if(!opener?.ownerDocument)throw new TypeError('saved card button required')
 const doc=opener.ownerDocument
 const span=(cls,text)=>{
   const node=doc.createElement('span')
   node.className=cls
   if(text!=null)node.textContent=String(text)
   return node
 }
 opener.querySelector(':scope > .hn-saved-body')?.remove()
 const body=span('hn-saved-body')
 body.append(span('hn-saved-name',name),span('hn-saved-address',address||'위치 정보 없음'))
 const grid=span('hn-saved-grid')
 for(const [label,value] of metrics.slice(0,4)){
   const cell=span('hn-saved-cell')
   cell.append(span('hn-saved-key',label),span('hn-saved-value',value==null||value===''?'미확인':value))
   grid.append(cell)
 }
 body.append(grid)
 const strip=span('hn-saved-tags')
 for(const tag of new Set(tags.filter(Boolean)))strip.append(span('hn-saved-tag',tag))
 if(strip.childElementCount)body.append(strip)
 opener.classList.add('hn-saved-opener')
 opener.append(body)
 return body
}
