import {mapIcon} from './icons.mjs'
const https=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}}
export function mountDetailTools(host,{name='',address='',officialUrl='',photos=[],photoGrid=false,onShare,onReport,onExpand,onStatus=()=>{}}={}){
 const doc=host.ownerDocument,win=doc.defaultView,el=(tag,text)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;return n}
 const root=el('section');root.className='hn-detail-tools'
 const bar=el('div');bar.className='hn-detail-tool-bar'
 function button(icon,label,run){const b=el('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.append(mapIcon(doc,icon));b.onclick=run;bar.append(b);return b}
 if(address)button('copy','주소 복사',async()=>{try{await win.navigator.clipboard.writeText(address);onStatus('주소를 복사했습니다.')}catch{win.prompt('주소를 복사하세요.',address)}})
 const url=https(officialUrl);if(url){const a=el('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.title='공식 홈페이지';a.setAttribute('aria-label',a.title);a.append(mapIcon(doc,'external'));bar.append(a)}
 if(onReport)button('report','보고서',onReport)
 if(onShare)button('share','공유',onShare)
 if(onExpand)button('fit','전체 상세 보기 / 축소',onExpand)
 const images=new Map()
 for(const item of Array.isArray(photos)?photos:[]){
   const src=https(typeof item==='string'?item:item?.url)
   if(!src||images.has(src))continue
   images.set(src,{src,category:String(item?.category||'기타').trim()||'기타',label:String(item?.label||'').trim(),source:https(item?.source)})
 }
 const entries=[...images.values()]
 const gallery=el('div');gallery.className='hn-photo-gallery'
 if(entries.length){
   const prev=el('button','이전'),next=el('button','다음'),caption=el('span'),credit=el('a')
   prev.type=next.type='button'
   caption.setAttribute('aria-live','polite')
   credit.target='_blank';credit.rel='noopener noreferrer';credit.textContent='사진 출처'
   let index=0,photo=el('img')
   gallery.append(photo,prev,caption,next,credit)
   let viewer=null,start=null
   let album=null,opener=null,stage=null,filter=null,scope='',zoom=null
   const categories=['',...new Set(entries.map(p=>p.category))]
   const indices=key=>entries.flatMap((p,i)=>!key||p.category===key?[i]:[])
   const categoryLabel=key=>(key||'전체')+' '+indices(key).length
   if(photoGrid){
     const all=el('button','사진 모아보기 '+entries.length)
     all.type='button';all.className='hn-photo-all';gallery.append(all)
     all.onclick=()=>{
       if(!album){
         album=el('dialog');album.className='hn-discovery hn-photo-album'
         album.setAttribute('aria-label',name+' 사진 모아보기')
         album.onkeydown=e=>{if(e.key==='Escape')e.stopPropagation()}
         const head=el('header'),close=el('button','닫기')
         close.type='button';close.onclick=()=>album.close()
         head.append(el('strong',name+' 사진'),close)
         const choices=el('div'),grid=el('div')
         choices.className='hn-photo-choices';grid.className='hn-photo-grid'
         let observer
         const more=el('button','사진 더 보기')
         more.type='button'
         function select(category){
           observer?.disconnect()
           let limit=10,seen=0
           grid.replaceChildren()
           for(const b of choices.children)b.setAttribute('aria-pressed',String(b.value===category))
           function append(){
             seen=0
             const start=grid.children.length
             entries.forEach(({src,label,category:group},i)=>{
               if(category&&category!==group)return
               seen++
               if(seen<=start||seen>limit)return
               const tile=el('button'),thumb=el('img')
               tile.type='button';thumb.loading='lazy';thumb.alt=''
               thumb.referrerPolicy='no-referrer';thumb.onerror=()=>thumb.remove()
               thumb.src=src;tile.append(thumb,el('span',label||'사진 '+(i+1)))
               tile.onclick=()=>{opener=tile;scope=category;show(i);expand()}
               grid.append(tile)
             })
             more.hidden=seen<=limit
             if(more.hidden)observer?.disconnect()
           }
           more.onclick=()=>{limit+=10;append()}
           append()
           if(!more.hidden&&win.IntersectionObserver){
             observer=new win.IntersectionObserver(events=>{if(events.some(e=>e.isIntersecting)&&!more.hidden)more.click()},{root:album})
             observer.observe(more)
           }
         }
         for(const key of categories){
           const b=el('button',categoryLabel(key))
           b.type='button';b.value=key;b.onclick=()=>select(key);choices.append(b)
         }
         album.append(head,choices,grid,more);root.append(album);select('')
         album.onclose=()=>{if(root.isConnected)all.focus({preventScroll:true})}
       }
       album.showModal()
     }
   }
   function move(delta){
     const list=indices(scope),i=list[list.indexOf(index)+delta]
     if(i!==undefined)show(i)
   }
   function expand(){
     if(viewer)return
     const dialog=el('dialog'),close=el('button','닫기')
     if(typeof dialog.showModal!=='function')return
     dialog.className='hn-photo-viewer'
     dialog.onkeydown=e=>{
       if(e.key==='Escape'){e.stopPropagation();return}
       if(e.target===filter)return
       if(!gallery.contains(e.target))gallery.onkeydown(e)
     }
     dialog.setAttribute('aria-label',name+' 사진 크게 보기')
     close.type='button';close.autofocus=true
     close.onclick=()=>dialog.close()
     const all=gallery.querySelector('.hn-photo-all');if(all)all.hidden=true
     const heading=el('header')
     heading.append(el('strong',name),close)
     filter=el('select');filter.setAttribute('aria-label','사진 분류')
     for(const key of categories){
       const option=el('option',categoryLabel(key));option.value=key;filter.append(option)
     }
     filter.value=scope
     filter.onchange=()=>{scope=filter.value;show(indices(scope)[0])}
     stage=el('div');stage.className='hn-photo-stage'
     photo.before(stage);stage.append(photo)
     const tools=el('div');tools.className='hn-photo-zoom'
     tools.append(filter)
     zoom=photoZoom(stage,tools,()=>photo,move)
     root.append(dialog);dialog.append(heading,tools,gallery);viewer=dialog
     dialog.onclose=()=>{
       if(all)all.hidden=false
       stage.replaceWith(photo);stage=null;filter=null;zoom=null;scope=''
       photo.style.transform='';show(index)
       root.insertBefore(gallery,bar);dialog.remove();viewer=null;start=null
       if(root.isConnected)(album?.open&&opener?opener:photo.hidden?next:photo).focus({preventScroll:true})
       opener=null
     }
     dialog.showModal()
   }
   gallery.onkeydown=e=>{
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
       e.preventDefault();e.stopPropagation()
       const focused=doc.activeElement===photo
       move(e.key==='ArrowLeft'?-1:1)
       if(focused)photo.focus({preventScroll:true})
     }
   }
   gallery.ontouchstart=e=>{
     if(viewer)return
     const t=e.touches[0]
     start=e.touches.length===1?{id:t.identifier,x:t.clientX,y:t.clientY}:null
   }
   gallery.ontouchcancel=()=>{start=null}
   gallery.ontouchend=e=>{
     const a=start;start=null
     if(!a||e.touches.length||win?.visualViewport?.scale>1.01)return
     const t=Array.from(e.changedTouches).find(t=>t.identifier===a.id)
     if(!t)return
     const dx=t.clientX-a.x,dy=t.clientY-a.y
     if(Math.abs(dx)>=50&&Math.abs(dx)>1.4*Math.abs(dy)){
       if(e.cancelable)e.preventDefault()
       move(dx<0?1:-1)
     }
   }
   function show(i){
     const {src,label,source}=entries[i]
     index=i
     const list=indices(scope),pos=list.indexOf(i),count=(pos+1)+' / '+list.length
     caption.textContent=[label,count].filter(Boolean).join(' · ')
     prev.disabled=pos===0;next.disabled=pos===list.length-1
     credit.hidden=!source
     if(source)credit.href=source
     else credit.removeAttribute('href')
     const current=el('img')
     current.alt=[name,label||'사진'].filter(Boolean).join(' ')
     current.tabIndex=0;current.setAttribute('role','button')
     current.setAttribute('aria-label',current.alt+' 확대 또는 축소')
     current.draggable=false
     current.onclick=()=>{if(viewer)zoom.toggle();else expand()}
     current.onkeydown=e=>{
       if(e.key==='Enter'||e.key===' '){e.preventDefault();current.click()}
     }
     current.loading='lazy';current.referrerPolicy='no-referrer'
     current.onerror=()=>{
       if(photo!==current)return
       current.hidden=true
       caption.textContent=count+' · 사진을 불러올 수 없습니다.'
     }
     photo.replaceWith(current);photo=current;zoom?.reset();current.src=src
   }
   prev.onclick=()=>move(-1)
   next.onclick=()=>move(1)
   show(0)
 }else gallery.append(el('span','등록된 사진 없음'))
 root.append(gallery,bar);host.replaceChildren(root);return root
}

// One independent, lazy catalogue per detail. Remounting detaches pending results.
export function mountDetailCatalog(host,{title,load,source,sourceLabel='출처',empty='등록된 항목이 없습니다.',failure='불러오지 못했습니다. 다시 열어 주세요.'}){
 const doc=host.ownerDocument
 const el=(tag,text)=>{const node=doc.createElement(tag);if(text!=null)node.textContent=text;return node}
 const root=el('details'),summary=el('summary',title),body=el('div'),status=el('p')
 root.className='hn-detail-catalog'
 status.setAttribute('role','status')
 root.append(summary,status,body)
 const url=https(source)
 if(url){
   const link=el('a',sourceLabel)
   link.href=url;link.target='_blank';link.rel='noopener noreferrer';root.append(link)
 }
 let busy=false,done=false
 root.ontoggle=async()=>{
   if(!root.open||busy||done)return
   busy=true;status.textContent='불러오는 중…'
   try{
     const {items,note}=await load()
     if(root.parentNode!==host)return
     if(!items.length){status.textContent=empty;return}
     const select=el('select'),panel=el('div')
     select.setAttribute('aria-label',title)
     for(const item of items)select.append(el('option',item.label))
     function render(){
       const item=items[select.selectedIndex],fields=el('dl'),media=el('div')
       for(const [key,value] of item.fields)fields.append(el('dt',key),el('dd',value))
       panel.replaceChildren(fields)
       if(item.photos?.length){
         panel.append(media)
         mountDetailTools(media,{name:item.label,photos:item.photos,photoGrid:true})
       }
     }
     select.onchange=render;body.replaceChildren(select,panel);render()
     summary.textContent=title+' ('+items.length+')';status.textContent=note||'';done=true
   }catch{body.replaceChildren();status.textContent=failure}
   finally{busy=false}
 }
 host.replaceChildren(root)
 return root
}

// Presentation only. The host supplies actions, labels and selection state.
export function createMediaCard(doc,{title,subtitle,value,image,alt='',fallback='사진 없음',actions=[],onImage}){
 const el=(tag,text)=>{const node=doc.createElement(tag);if(text!=null)node.textContent=text;return node}
 const card=el('article'),media=el('div',fallback),body=el('div'),bar=el('div')
 card.className='hn-media-card';media.className='hn-media-cover';body.className='hn-media-body';bar.className='hn-media-actions'
 const url=https(image)
 if(url){
   const img=el('img')
   img.loading='lazy';img.decoding='async';img.alt=alt;img.referrerPolicy='no-referrer'
   img.onerror=()=>{media.textContent=fallback}
   if(onImage){
     const open=el('button');open.type='button';open.className='hn-media-open'
     open.setAttribute('aria-label',title+' 사진 크게 보기')
     open.onclick=()=>onImage(open);open.append(img);media.replaceChildren(open)
   }else media.replaceChildren(img)
   img.src=url
 }
 body.append(el('strong',title),el('small',subtitle),el('b',value))
 bar.append(...actions);card.append(media,body,bar)
 return card
}

export function createThumbnail(doc,src,alt=''){
 const frame=doc.createElement('span'),url=https(src)
 frame.className='hn-thumb'
 frame.textContent='사진 없음'
 if(url){
   const img=doc.createElement('img')
   img.alt=alt;img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer'
   img.onerror=()=>img.remove()
   frame.append(img);img.src=url
 }
 return frame
}

// Pointer tracking belongs to one open viewer. Inline images keep native vertical scroll.
function photoZoom(stage,tools,current,move){
 const points=new Map()
 let scale=1,x=0,y=0,origin=null,span=0,dragged=false
 const clamp=(v,max)=>Math.min(max,Math.max(-max,v))
 function draw(value){
   scale=Math.max(1,Math.min(4,value))
   const img=current(),w=stage.clientWidth,h=stage.clientHeight
   const ratio=Math.min(w/img.naturalWidth,h/img.naturalHeight)
   const limit=(size,frame)=>Math.max(0,((size*ratio||frame)*scale-frame)/2)
   x=clamp(x,limit(img.naturalWidth,w));y=clamp(y,limit(img.naturalHeight,h))
   img.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
   img.style.cursor=scale===1?'zoom-in':'grab'
   reset.textContent=Math.round(scale*100)+'%'
   minus.disabled=scale<=1;plus.disabled=scale>=4
 }
 function control(label,txt,action){
   const b=tools.ownerDocument.createElement('button')
   b.type='button';b.textContent=txt;b.setAttribute('aria-label',label);b.onclick=action;tools.append(b);return b
 }
 const minus=control('사진 축소','−',()=>draw(scale-.5))
 const reset=control('원래 크기','100%',()=>draw(1))
 const plus=control('사진 확대','+',()=>draw(scale+.5))
 const distance=()=>{const [a,b]=points.values();return Math.hypot(a.x-b.x,a.y-b.y)}
 stage.onpointerdown=e=>{
   if(e.button!==0)return
   e.target.setPointerCapture(e.pointerId)
   points.set(e.pointerId,{x:e.clientX,y:e.clientY})
   if(points.size===1){origin={x:e.clientX,y:e.clientY};dragged=false}
   else{origin=null;dragged=true;span=distance()}
 }
 stage.onpointermove=e=>{
   const p=points.get(e.pointerId)
   if(!p)return
   const dx=e.clientX-p.x,dy=e.clientY-p.y
   p.x=e.clientX;p.y=e.clientY
   if(points.size===2){
     const next=distance()
     if(span&&next)draw(scale*next/span)
     span=next
   }else if(points.size===1){
     if(origin&&Math.hypot(p.x-origin.x,p.y-origin.y)>6)dragged=true
     if(scale>1){x+=dx;y+=dy;draw(scale)}
   }
 }
 stage.onpointerup=e=>{
   if(!points.delete(e.pointerId)||!origin)return
   const dx=e.clientX-origin.x,dy=e.clientY-origin.y
   origin=null
   if(scale===1&&Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy)*1.4){dragged=true;move(dx<0?1:-1)}
 }
 stage.onpointercancel=stage.onlostpointercapture=e=>{
   if(points.delete(e.pointerId)){origin=null;dragged=true}
 }
 stage.addEventListener('click',e=>{if(dragged){e.stopPropagation();dragged=false}},true)
 stage.onwheel=e=>{if(!e.ctrlKey&&e.deltaY){e.preventDefault();draw(scale+(e.deltaY<0 ? .5 : -.5))}}
 draw(1)
 return {reset:()=>draw(1),toggle:()=>draw(scale===1?2:1)}
}

// Open the same viewer without requiring a permanent inline gallery.
export function openPhotoViewer(host,{name,photos,opener}){
 const mount=host.ownerDocument.createElement('div')
 const root=mountDetailTools(mount,{name,photos})
 const image=root.querySelector('.hn-photo-gallery img')
 if(!image)return null
 host.append(mount);image.click()
 const viewer=root.querySelector('dialog')
 if(!viewer){mount.remove();return null}
 viewer.addEventListener('close',()=>{mount.remove();opener?.focus({preventScroll:true})},{once:true})
 return viewer
}
