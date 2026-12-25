// Opt-in filter UI: service owns values and search. Move the actual form, never clone it.
let nextId=0
export function mountFilterPopup({content, title='검색 필터', closeLabel='결과 보기', parent=content?.ownerDocument?.body}={}){
  if(!content?.ownerDocument||!parent||content.ownerDocument!==parent.ownerDocument||!content.parentNode)throw new TypeError('연결된 필터 DOM이 필요합니다.')
  const doc=content.ownerDocument
  const anchor=doc.createComment('hn-filter-origin')
  content.before(anchor)
  const dialog=doc.createElement('dialog');dialog.className='hn-filter-dialog'
  const header=doc.createElement('header'), heading=doc.createElement('h2')
  heading.id='hn-filter-heading-'+(++nextId);heading.textContent=title
  dialog.setAttribute('aria-labelledby',heading.id)
  const button=(text,cls)=>{const b=doc.createElement('button');b.type='button';b.className=cls;b.textContent=text;return b}
  const dismiss=button('×','hn-filter-close');dismiss.setAttribute('aria-label','필터 닫기')
  header.append(heading,dismiss)
  const body=doc.createElement('div');body.className='hn-filter-body';body.append(content)
  const footer=doc.createElement('footer'),done=button(closeLabel,'hn-filter-done');footer.append(done)
  dialog.append(header,body,footer);parent.append(dialog)
  let activator=null,disposed=false
  const restoreFocus=()=>{const el=activator;activator=null;if(el?.isConnected)el.focus({preventScroll:true})}
  const close=()=>{if(dialog.open)dialog.close();return true}
  dismiss.addEventListener('click',close);done.addEventListener('click',close)
  dialog.addEventListener('close',restoreFocus)
  // Backdrop click only; never treat clicks on the form or its controls as dismissal.
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close()
  })
  return Object.freeze({
    element:dialog,
    get isOpen(){return dialog.open},
    open(trigger=doc.activeElement){
      if(disposed||dialog.open)return false
      activator=trigger;dialog.showModal();dismiss.focus({preventScroll:true});return true
    },
    close,
    destroy(){
      if(disposed)return;disposed=true
      close();if(anchor.parentNode)anchor.replaceWith(content);dialog.remove()
    }
  })
}

export function mountFilterSummary(host,{triggers=[],reset}){
 const doc=host.ownerDocument,root=doc.createElement('div')
 root.className='hn-active-filters';root.hidden=true
 root.setAttribute('role','group');root.setAttribute('aria-label','적용 중인 검색조건')
 const badges=triggers.filter(Boolean).map(button=>{
   const count=doc.createElement('span')
   count.className='hn-filter-count';count.hidden=true;button.append(count)
   return {button,count}
 })
 function action(label,fn){
   const b=doc.createElement('button');b.type='button';b.textContent=label
   b.onclick=()=>{fn();if(!b.isConnected)(root.hidden?badges[0]?.button:root.querySelector('button'))?.focus({preventScroll:true})}
   root.append(b);return b
 }
 host.append(root)
 function update(items=[]){
   const n=items.length
   for(const {button,count} of badges){
     button.dataset.filterCount=String(n);count.hidden=!n;count.textContent=n?String(n):''
     if(n)count.setAttribute('aria-label','적용 조건 '+n+'개')
   }
   root.hidden=!n;root.replaceChildren()
   if(n){
     action('↻ 조건 초기화',reset).className='hn-reset-filters'
     for(const {label,remove} of items){
       const chip=action(label+' ×',remove)
       chip.setAttribute('aria-label',label+' 조건 해제')
     }
   }
 }
 update()
 return {update,root,destroy(){root.remove();for(const {button,count} of badges){delete button.dataset.filterCount;count.remove()}}}
}
