import {mapIcon} from './icons.mjs'

// Semantic table keeps a fixed attribute column and facility headers. Domain
// values, links, comparison limits and persistence are supplied by the host.
export function renderComparisonTable(host,{items=[],fields=[],id=row=>row.id,name=row=>row.name,badge=()=>'',onRemove,onSelect,empty='비교할 장소를 담아 주세요.',valueText=v=>v==null||String(v).trim()===''?'정보 없음':String(v)}={}){
 if(!host?.ownerDocument)throw TypeError('comparison host required')
 const doc=host.ownerDocument,scroll=[host.scrollLeft,host.scrollTop]
 const el=(tag,cls,txt)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=String(txt);return n}
 host.classList.add('hn-comparison-scroll');host.setAttribute('tabindex','0')
 if(!items.length){host.replaceChildren(el('p','hn-comparison-empty',empty));return}
 const table=el('table','hn-comparison-table'),head=el('thead'),tr=el('tr'),first=el('th',null,'비교 항목');first.scope='col';tr.append(first)
 for(const item of items){
   const th=el('th');th.scope='col';const label=name(item),type=badge(item)
   if(type)th.append(el('span','hn-comparison-badge',type))
   const title=el(onSelect?'button':'strong','hn-comparison-title',label)
   if(onSelect){title.type='button';title.onclick=()=>onSelect(id(item),item)}
   th.append(title)
   if(onRemove){const remove=el('button','hn-comparison-remove');remove.type='button';remove.setAttribute('aria-label',label+' 비교함에서 빼기');remove.append(mapIcon(doc,'close'),doc.createTextNode(' 빼기'));remove.onclick=()=>onRemove(id(item),item);th.append(remove)}
   tr.append(th)
 }
 head.append(tr);table.append(head)
 const body=el('tbody')
 for(const field of fields){
   const row=el('tr'),h=el('th',null,field.label);h.scope='row';row.append(h)
   for(const item of items){const td=el('td'),v=field.value(item)
     if(field.render){const child=field.render(v,item,doc);if(child?.nodeType)td.append(child);else td.textContent=valueText(child)}
     else td.textContent=valueText(v)
     row.append(td)
   }
   body.append(row)
 }
 table.append(body);host.replaceChildren(table);host.scrollLeft=scroll[0];host.scrollTop=scroll[1]
}

// This component lives inside the existing map/section; no additional data store.
export function mountSavedWorkspace(host,{onFind,onCompare,onSync,label='담은 장소',empty='담은 장소가 없습니다.'}={}){
 if(!host?.ownerDocument)throw TypeError('saved host required')
 const doc=host.ownerDocument,node=doc.createElement('section');node.className='hn-saved-workspace';node.hidden=true
 const title=doc.createElement('strong');title.textContent=label
 const count=doc.createElement('span');count.className='hn-saved-count';count.setAttribute('aria-live','polite')
 const heading=doc.createElement('div');heading.className='hn-saved-heading';heading.append(title,count)
 const actions=doc.createElement('div');actions.className='hn-saved-actions'
 function btn(icon,label,run){const b=doc.createElement('button');b.type='button';b.append(mapIcon(doc,icon),doc.createTextNode(' '+label));b.onclick=run;actions.append(b);return b}
 if(onFind)btn('search','전체 검색',onFind)
 const compare=onCompare?btn('compare','비교표 보기',onCompare):null
 if(onSync)btn('refresh','계정 동기화',onSync)
 const msg=doc.createElement('p');msg.className='hn-saved-empty';msg.textContent=empty
 node.append(heading,actions,msg);host.append(node)
 return Object.freeze({element:node,update({active=false,savedCount=0,compareCount=0}={}){node.hidden=!active;count.textContent=' '+savedCount+'곳';msg.hidden=savedCount!==0;if(compare){compare.disabled=compareCount===0;compare.lastChild.textContent=' 비교표 '+compareCount+'곳'}},destroy(){node.remove()}})
}
