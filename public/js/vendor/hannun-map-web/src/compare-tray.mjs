import {mapIcon} from './icons.mjs'

// The service owns membership, persistence and the full comparison dialog.
export function mountCompareTray(root,{onOpen,onClear,label='비교함',limit,care=false,onRoute,onReport}={}){
  if(!root?.ownerDocument||typeof onOpen!=='function')throw new TypeError('root and onOpen required')
  const doc=root.ownerDocument,win=doc.defaultView
  const node=doc.createElement('aside');node.className='hn-compare-tray';node.setAttribute('aria-label',label)
  const dock=doc.createElement('button');dock.type='button';dock.className='hn-compare-restore';dock.append(mapIcon(doc,'compare'),doc.createTextNode(' '+label+' 열기'));dock.setAttribute('aria-expanded','false')
  const create=(tag,cls,txt)=>{const el=doc.createElement(tag);el.className=cls;if(txt)el.textContent=txt;return el}
  const bar=create('div','hn-compare-heading')
  const title=create('strong','hn-compare-count');title.setAttribute('aria-live','polite')
  const close=create('button','hn-compare-close','×');close.type='button';close.setAttribute('aria-label',label+' 요약 닫기')
  bar.append(title,close)
  const names=create('div','hn-compare-names')
  const actions=create('div','hn-compare-actions')
  const open=create('button','hn-compare-open','비교표 보기');open.type='button'
  const clear=create('button','hn-compare-clear','비우기');clear.type='button';clear.hidden=typeof onClear!=='function'
  actions.append(open,clear);node.append(bar,names,actions);root.append(node,dock)
  if(care){
    node.classList.add('hn-care-tray')
    for(const [label,kind,run] of [['경로탐색','route',onRoute],['보고서','report',onReport]]){
      const b=create('button','hn-compare-'+kind,label);b.type='button'
      b.onclick=run||(()=>root.dispatchEvent(new win.CustomEvent('hn-collection',{detail:kind})))
      actions.insertBefore(b,clear)
    }
  }
  let initialized=false
  let items=[],expanded=false,dead=false,previousDetail=false
  const detail=()=>Boolean(root.querySelector('.hn-detail[open]'))
  const mobile=()=>win.matchMedia('(max-width:1000px)').matches
  function sync(){
    if(dead)return
    const d=detail()
    if(care&&root.dataset.workspace==='saved')expanded=false
    if(d&&!previousDetail)expanded=false
    previousDetail=d
    const visible=items.length>0,blocked=(d&&mobile())||(care&&root.dataset.workspace==='saved')
    node.hidden=!visible||!expanded||blocked;dock.hidden=!visible||expanded||blocked
    root.dataset.compareTray=String(!node.hidden)
    dock.setAttribute('aria-expanded',String(expanded))
    const panel=root.querySelector('.hn-panel')
    if(panel&&!mobile()&&root.dataset.mode==='map'){
      const r=panel.getBoundingClientRect(),base=root.getBoundingClientRect()
      if(r.width>0){node.style.setProperty('--hn-tray-left',Math.max(8,r.left-base.left+8)+'px');node.style.setProperty('--hn-tray-width',Math.max(0,r.width-16)+'px')}
    }else{node.style.removeProperty('--hn-tray-left');node.style.removeProperty('--hn-tray-width')}
  }
  function collapse(){expanded=false;sync()}
  function update(next){
    if(dead)return
    const old=new Set(items.map(x=>x.id));items=Array.isArray(next)?next.map(x=>({id:String(x.id),name:String(x.name??''),badge:String(x.badge??'')})):[]
    if(items.some(x=>!old.has(x.id))&&(!detail()||(care&&initialized&&!mobile()))&&(!mobile()||(care&&initialized)))expanded=true
    initialized=true
    if(!items.length)expanded=false
    title.textContent=Number.isInteger(limit)&&limit>0?label+' '+items.length+'/'+limit:'담은 장소 '+items.length+'곳'
    names.replaceChildren(...items.map(x=>{const box=create('span','hn-compare-item');if(x.badge)box.append(create('b','hn-compare-badge',x.badge));const name=create('span','hn-compare-name',x.name);name.title=x.name;box.append(name);return box}))
    sync()
  }
  dock.onclick=()=>{expanded=true;sync();if(!node.hidden)open.focus({preventScroll:true})}
  close.onclick=()=>{collapse();if(!dock.hidden)dock.focus({preventScroll:true})}
  node.onkeydown=e=>{if(e.key==='Escape'&&!node.hidden){e.stopPropagation();close.click()}}
  open.onclick=()=>{if(care)collapse();onOpen()}
  clear.onclick=()=>onClear?.()
  const observer=new win.MutationObserver(sync)
  observer.observe(root,{subtree:true,attributes:true,attributeFilter:['open','data-mode','data-workspace','data-sheet']})
  win.addEventListener('resize',sync)
  sync()
  return Object.freeze({element:node,update,collapse,get isExpanded(){return expanded&&!node.hidden},destroy(){if(dead)return;dead=true;observer.disconnect();win.removeEventListener('resize',sync);node.remove();dock.remove();delete root.dataset.compareTray}})
}
