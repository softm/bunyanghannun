import {dependentOptions} from './explore.mjs'
import {createGeocoder,normalizeAddressKey} from './geocoder.mjs'

import {districtName} from './discovery-rail.mjs'
export {districtName}
export function districtOptions(rows,getAddress=r=>r.address){
  const key=r=>districtName(getAddress(r))||'미분류'
  const choices=[...new Set(rows.map(key))].sort((a,b)=>a.localeCompare(b,'ko')).map(s=>[s,s])
  return dependentOptions(rows,choices,key,{allLabel:'전체 시군구'})
}
export function photoCategory(label,rules,fallback='기타'){
  const text=String(label??'').normalize('NFKC').trim()
  return rules.find(([,test])=>test(text))?.[0]||fallback
}

export function createPlaceSearch({getMaps,local=()=>[]}){
  let geocoder,maps
  return async value=>{
    const query=String(value??'').trim().slice(0,160)
    if(!query)return {items:[],offline:false}
    const key=normalizeAddressKey(query).replaceAll(' ','')
    const saved=key?local().filter(p=>normalizeAddressKey(p.label).replaceAll(' ','').includes(key)):[]
    let remote=[],offline=false
    try{
      const sdk=getMaps()
      if(!geocoder||sdk!==maps){geocoder=createGeocoder(sdk);maps=sdk}
      remote=await geocoder.searchAddresses(query)
    }catch{offline=true}
    const unique=new Map()
    for(const p of [...remote,...saved]){
      const {lat,lng}=p.point||{}
      if(!p.label||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>85||Math.abs(lng)>180)continue
      const id=normalizeAddressKey(p.label)
      if(!unique.has(id))unique.set(id,p)
    }
    return {items:[...unique.values()].slice(0,15),offline}
  }
}

function controls(doc){
  const el=(tag,value,cls)=>{
    const n=doc.createElement(tag)
    if(value)n.textContent=value
    if(cls)n.className=cls
    if(tag==='button')n.type='button'
    return n
  }
  function panel(title){
    const dialog=el('dialog',null,'hn-discovery'),header=el('header'),close=el('button','닫기')
    dialog.setAttribute('aria-label',title)
    header.append(el('strong',title),close);dialog.append(header);doc.body.append(dialog)
    close.onclick=()=>dialog.close()
    return dialog
  }
  return {el,panel}
}

export function mountSearchTools(doc,{search,onPlace,onVoice,searchForm}){
  const {el,panel}=controls(doc),win=doc.defaultView
  const dialog=panel('주소·음성 검색'),form=el('form'),field=el('input')
  field.type='search';field.placeholder='도로명 또는 지번 주소';field.maxLength=160
  field.setAttribute('aria-label','주소 입력');field.autocomplete='off'
  const submit=el('button','주소 찾기'),voice=el('button','음성 검색'),status=el('p'),results=el('div',null,'hn-place-results')
  submit.type='submit';status.setAttribute('role','status')
  form.append(field,submit);dialog.append(form,voice,status,results)
  const Recognition=win.SpeechRecognition||win.webkitSpeechRecognition
  let generation=0,active
  function stop(){
    generation++
    const previous=active;active=null
    previous?.abort()
    voice.textContent='음성 검색'
  }
  function clear(){
    stop();results.replaceChildren();status.textContent=''
  }
  field.oninput=clear
  form.onsubmit=async e=>{
    e.preventDefault();clear()
    const token=generation
    if(!field.value.trim()){status.textContent='주소를 입력하세요.';return}
    status.textContent='주소를 찾고 있습니다.'
    try{
      const {items,offline}=await search(field.value)
      if(token!==generation||!dialog.open)return
      status.textContent=(offline?'지도 주소 검색에 연결할 수 없어 등록 주소만 검색했습니다. ':'')+
        (items.length?'주소를 선택하면 주변을 표시합니다.':'일치하는 주소가 없습니다.')
      for(const item of items){
        const choice=el('button',item.label)
        choice.onclick=()=>{if(onPlace(item)!==false)dialog.close()}
        results.append(choice)
      }
    }catch{if(token===generation)status.textContent='검색에 실패했습니다. 다시 시도하세요.'}
  }
  voice.onclick=()=>{
    if(active){stop();status.textContent='음성 검색을 취소했습니다.';return}
    clear()
    if(!Recognition){status.textContent='이 브라우저는 음성 검색을 지원하지 않습니다. 검색창에 직접 입력하세요.';return}
    try{
      const session=new Recognition()
      active=session;session.lang='ko-KR';session.continuous=false;session.interimResults=false
      const finish=()=>{active=null;voice.textContent='음성 검색'}
      session.onresult=e=>{
        if(active!==session)return
        const text=e.results?.[0]?.[0]?.transcript?.trim()
        finish()
        if(text){dialog.close();onVoice(text.slice(0,160))}
        else status.textContent='다시 말씀해 주세요.'
      }
      session.onerror=e=>{
        if(active!==session)return
        finish()
        status.textContent=['not-allowed','service-not-allowed'].includes(e.error)?'마이크 권한을 확인하거나 직접 입력하세요.':'음성을 인식하지 못했습니다. 다시 시도하세요.'
      }
      session.onend=()=>{if(active===session){finish();status.textContent='다시 말씀해 주세요.'}}
      voice.textContent='듣기 취소';status.textContent='검색할 이름이나 지역을 말씀하세요.'
      session.start()
    }catch{active=null;voice.textContent='음성 검색';status.textContent='마이크를 사용할 수 없습니다.'}
  }
  dialog.onclose=clear
  // Optional service workspace entry. Keep the native submit button last.
  let address
  const api={
    open(value='',listen=false){
      clear();field.value=value;dialog.showModal()
      if(listen)voice.click()
      else{status.textContent='주소는 네이버 지도에서 조회합니다. 음성 검색은 브라우저의 음성 인식 기능을 사용합니다.';field.focus()}
    },
    close(){if(!dialog.open)return false;stop();dialog.close();return true},
    destroy(){clear();address?.remove();dialog.remove()}
  }
  if(searchForm){
    const input=searchForm.querySelector('input[type=search]')
    const submit=searchForm.querySelector('button[type=submit]')||searchForm.querySelector('button:not([type])')
    address=el('button','주소','hn-service-mic hn-address-search')
    address.setAttribute('aria-label','주소 검색')
    address.setAttribute('aria-haspopup','dialog')
    address.onclick=()=>api.open(input?.value||'')
    if(submit)searchForm.append(address,...searchForm.querySelectorAll('.hn-service-mic:not(.hn-address-search)'),submit)
    else searchForm.append(address)
  }
  return api
}

export function mountPwaGuide(doc,{registration,notify=()=>{}}={}){
  const win=doc.defaultView,sw=win.navigator.serviceWorker,{el,panel}=controls(doc)
  const dialog=panel('앱 설치 및 업데이트'),info=el('p'),install=el('button','앱 설치'),update=el('button','업데이트 확인'),status=el('p')
  status.setAttribute('role','status');dialog.append(info,install,update,status)
  const life=new win.AbortController(),opts={signal:life.signal}
  let prompt,reg,reloading=false,announced=false
  const native=/AdMobNative\/1|; wv\)/.test(win.navigator.userAgent)
  function render(){
    const standalone=win.matchMedia?.('(display-mode: standalone)').matches||win.navigator.standalone
    install.hidden=native||standalone||!prompt
    info.textContent=native?'앱 버전은 Google Play에서 확인하세요.':standalone?'홈 화면 앱으로 실행 중입니다.':prompt?'홈 화면에서 이 지도를 바로 열 수 있습니다.':/iPhone|iPad|iPod/.test(win.navigator.userAgent)?'Safari에서 공유 → 홈 화면에 추가를 선택하세요.':'브라우저 메뉴에 앱 설치 또는 홈 화면에 추가가 있으면 선택하세요.'
    update.disabled=!reg
    update.textContent=reg?.waiting?'새 버전 적용 후 새로고침':'웹 업데이트 확인'
    if(reg?.waiting&&!announced){announced=true;notify('새 버전이 있습니다. 메뉴에서 업데이트를 적용하세요.')}
  }
  function watch(worker){
    worker?.addEventListener('statechange',()=>{
      if(worker.state==='installed'&&sw.controller)win.setTimeout(render,0)
    },opts)
  }
  win.addEventListener('beforeinstallprompt',e=>{if(!native){e.preventDefault();prompt=e;render()}},opts)
  win.addEventListener('appinstalled',()=>{prompt=null;render();status.textContent='설치했습니다.'},opts)
  sw?.addEventListener('controllerchange',()=>{if(reloading){reloading=false;win.location.reload()}},opts)
  Promise.resolve(registration).then(r=>{
    if(!r||life.signal.aborted)return
    reg=r;watch(r.installing);reg.addEventListener('updatefound',()=>watch(reg.installing),opts);render()
  }).catch(()=>{status.textContent='웹 업데이트를 확인할 수 없습니다.'})
  install.onclick=async()=>{
    const event=prompt
    if(!event)return
    prompt=null
    try{await event.prompt();const result=await event.userChoice;status.textContent=result.outcome==='accepted'?'설치를 요청했습니다.':'설치를 취소했습니다.'}
    catch{status.textContent='브라우저 메뉴에서 설치를 확인하세요.'}
    render()
  }
  update.onclick=async()=>{
    if(!reg)return
    if(reg.waiting){
      reloading=true;reg.waiting.postMessage({type:'HN_ACTIVATE_UPDATE'})
      status.textContent='업데이트를 적용하고 있습니다.'
      win.setTimeout(()=>{if(reloading){reloading=false;status.textContent='열린 탭을 모두 닫고 다시 열어 주세요.'}},6000)
      return
    }
    update.disabled=true
    try{await reg.update();status.textContent=reg.waiting?'새 버전을 적용할 수 있습니다.':reg.installing?'새 버전을 내려받고 있습니다.':'최신 버전입니다.'}
    catch{status.textContent='연결 상태를 확인한 후 다시 시도하세요.'}
    render()
  }
  return {open(){render();dialog.showModal()},close(){if(!dialog.open)return false;dialog.close();return true},destroy(){life.abort();dialog.remove()}}
}

export function mountFieldDialog(doc,{title,fields=[],submitLabel='조회',onSubmit}){
 const {el,panel}=controls(doc),dialog=panel(title),form=el('form'),inputs={},content=el('div')
 form.className='hn-fields'
 for(const f of fields){
   const label=el('label',f.label),input=el(f.options?'select':'input')
   if(f.options)for(const [value,text] of f.options){
     const option=el('option',text);option.value=value;input.append(option)
   }
   else input.type=f.type||'text'
   for(const k of ['min','max','step','placeholder','value','required'])if(f[k]!=null)input[k]=f[k]
   input.name=f.key;inputs[f.key]=input;label.append(input);form.append(label)
 }
 const submit=el('button',submitLabel);submit.type='submit';form.append(submit)
 form.onsubmit=e=>{e.preventDefault();onSubmit?.(Object.fromEntries(new doc.defaultView.FormData(form)))}
 dialog.append(form,content)
 return {dialog,inputs,content,submit,open(){dialog.showModal()},close(){if(!dialog.open)return false;dialog.close();return true},destroy(){dialog.remove()}}
}

export function mountLocationHelp(button,retry){
 const doc=button.ownerDocument,{panel,el}=controls(doc),dialog=panel('현재 위치 설정')
 const again=el('button','현재 위치 다시 찾기')
 dialog.append(el('p','브라우저 주소창의 사이트 설정에서 위치 권한을 허용하세요. 휴대전화는 기기 위치 서비스와 앱의 위치 권한도 확인하세요.'),again)
 again.onclick=()=>{dialog.close();retry()}
 const original=button.getAttribute('aria-label')
 let permission,dead=false
 function setDenied(denied){
   if(dead)return
   button.classList.toggle('hn-denied',denied)
   button.title=denied?'위치 권한 꺼짐 · 설정 안내':original||'현재 위치'
   button.setAttribute('aria-label',button.title)
 }
 function sync(){setDenied(permission.state==='denied')}
 function click(e){if(button.classList.contains('hn-denied')){e.stopImmediatePropagation();dialog.showModal()}}
 button.addEventListener('click',click,true)
 async function watch(){
   try{
     permission=await doc.defaultView.navigator.permissions.query({name:'geolocation'})
     if(!dead){sync();permission.addEventListener('change',sync)}
   }catch{/* Permission API is optional. */}
 }
 watch()
 return {setDenied,close(){if(!dialog.open)return false;dialog.close();return true},destroy(){dead=true;permission?.removeEventListener('change',sync);button.removeEventListener('click',click,true);dialog.remove()}}
}
