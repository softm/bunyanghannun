// No account implementation, persistent storage, or network at import time.
// The host supplies an authenticated, revision-bound encrypted store.
export function normalizeSavedData(data,{compareLimit=4,maxFavorites=20000}={}){
 if(!data||data.schema!==1||!Array.isArray(data.favorites)||!Array.isArray(data.comparison))throw Error('지원하지 않는 보관소 자료입니다.')
 const unique=(a,limit)=>{if(a.length>limit||a.some(x=>typeof x!=='string'||!x.length||x.length>200))throw Error('보관소 자료의 형식 또는 개수 제한을 확인해 주세요.');return [...new Set(a)]}
 return {schema:1,favorites:unique(data.favorites,maxFavorites),comparison:unique(data.comparison,compareLimit)}
}
export function planSavedSync(local,remote,{compareLimit=4,maxFavorites=20000}={}){
 const options={compareLimit,maxFavorites},a=normalizeSavedData(local,options),b=remote==null?null:normalizeSavedData(remote,options)
 const union=(x,y)=>[...new Set([...x,...y])]
 const merged={schema:1,favorites:union(a.favorites,b?.favorites??[]),comparison:union(a.comparison,b?.comparison??[])}
 const canMerge=merged.comparison.length<=compareLimit&&merged.favorites.length<=maxFavorites
 return {local:a,remote:b,merged:canMerge?merged:null,compareLimit,mergedCompareCount:merged.comparison.length}
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export function mountSavedSync(doc,{getSession,readLocal,writeLocal,readRemote,writeRemote,compareLimit=4,formatSummary,title='계정 자료 동기화'}={}){
 for(const fn of [getSession,readLocal,writeLocal,readRemote,writeRemote])if(typeof fn!=='function')throw TypeError('sync adapters required')
 const el=(tag,txt)=>{const n=doc.createElement(tag);if(txt)n.textContent=txt;return n},dialog=el('dialog')
 dialog.className='hn-saved-sync';dialog.setAttribute('aria-label',title)
 const head=el('header'),heading=el('h2',title),close=el('button','닫기');close.type='button';close.onclick=()=>dialog.close();head.append(heading,close)
 const notice=el('p','로그인만으로 자동 업로드하지 않습니다. 기기와 계정 보관소 자료를 확인하고 선택한 작업만 수행합니다. 보관소 비밀번호는 서버로 전송하거나 저장하지 않습니다.')
 const label=el('label','보관소 비밀번호'),pass=el('input');pass.type='password';pass.autocomplete='current-password';pass.required=true;label.append(pass)
 const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite')
 const preview=el('div');preview.className='hn-sync-preview'
 const consent=el('label'),check=el('input');check.type='checkbox';consent.append(check,doc.createTextNode(' 표시된 변경을 확인했습니다.'));consent.hidden=true
 const buttons=el('div');buttons.className='hn-sync-actions'
 function btn(label,run){const b=el('button',label);b.type='button';b.onclick=run;buttons.append(b);return b}
 let planned=null,busy=false,epoch=0
 const review=btn('기기·보관소 자료 확인',()=>inspect()),merge=btn('합쳐서 양쪽에 저장',()=>apply('merge')),upload=btn('기기 자료로 보관소 갱신',()=>apply('upload')),restore=btn('보관소 자료로 기기 복원',()=>apply('restore'))
 function controls(){review.disabled=busy;close.disabled=busy;pass.disabled=busy;check.disabled=busy;consent.hidden=!planned;for(const b of [merge,upload,restore])b.hidden=!planned;merge.disabled=busy||!check.checked||!planned?.plan.merged;upload.disabled=busy||!check.checked;restore.disabled=busy||!check.checked||!planned?.plan.remote}
 function invalidate(){planned=null;check.checked=false;preview.replaceChildren();controls()}
 pass.oninput=invalidate;check.onchange=controls
 const opts={compareLimit}
 const current=()=>{const s=getSession();if(!s?.uid)throw Error('먼저 한눈 계정으로 로그인해 주세요.');return s}
 function assertSession(s,e){if(e!==epoch||!dialog.open||current().uid!==s.uid||current().client!==s.client)throw Error('로그인 상태가 변경되었습니다. 다시 확인해 주세요.')}
 const summary=d=>d?formatSummary?formatSummary(d):'즐겨찾기 '+d.favorites.length+'곳 · 비교함 '+d.comparison.length+'곳':'저장된 자료 없음'
 async function inspect(){
   if(busy)return;invalidate();busy=true;controls();const e=epoch
   try{
     const s=current();if(!pass.value)throw Error('보관소 비밀번호를 입력해 주세요.')
     const local=normalizeSavedData(readLocal(),opts),remote=await readRemote(s,pass.value);assertSession(s,e)
     if(remote&&(!Number.isInteger(remote.revision)||remote.revision<1))throw Error('보관소 버전을 확인할 수 없습니다.')
     const plan=planSavedSync(local,remote?.value??null,opts);planned={s,plan,revision:remote?.revision??0,e}
     const device=el('p','현재 기기: '+summary(plan.local)),cloud=el('p','계정 보관소: '+summary(plan.remote))
     const change=el('p',plan.merged?'합치면: '+summary(plan.merged):'합친 비교함이 최대 '+compareLimit+'곳을 넘습니다. 기기 또는 보관소 기준을 직접 선택하거나 비교함을 먼저 정리해 주세요.')
     preview.append(device,cloud,change,el('p','보관소 갱신은 기존 보관소 자료를 교체합니다. 기기 복원은 기기 자료 전체를 교체하며 복원 직전 백업을 남깁니다.'))
     status.textContent='자료를 확인했습니다. 실행할 작업을 선택해 주세요.'
   }catch(error){status.textContent=error?.message||'자료를 확인할 수 없습니다.'}
   finally{busy=false;controls()}
 }
 async function apply(mode){
   if(busy||!planned||!check.checked)return
   const {s,plan,revision,e}=planned;busy=true;controls();let cloudSaved=false
   try{
     assertSession(s,e);if(!same(normalizeSavedData(readLocal(),opts),plan.local))throw Error('기기 자료가 변경되었습니다. 다시 확인해 주세요.')
     const next=mode==='merge'?plan.merged:mode==='upload'?plan.local:plan.remote
     if(!next)throw Error('선택한 작업을 할 수 없습니다.')
     // Even restore checks the revision again, so stale remote data is not applied.
     if(mode==='restore'){const fresh=await readRemote(s,pass.value);assertSession(s,e);if(fresh?.revision!==revision||!same(normalizeSavedData(fresh.value,opts),plan.remote))throw Error('보관소 자료가 변경되었습니다. 다시 확인해 주세요.')}
     else {await writeRemote(s,next,pass.value,revision);cloudSaved=true;assertSession(s,e)}
     if(mode!=='upload'&&!same(next,plan.local)){if(!same(normalizeSavedData(readLocal(),opts),plan.local))throw Error('기기 자료가 변경되었습니다. 다시 확인해 주세요.');await writeLocal(next,plan.local)}
     status.textContent=mode==='upload'?'계정 보관소에 저장했습니다.':mode==='restore'?'기기 자료를 복원했습니다.':'기기와 계정 보관소에 저장했습니다.'
   }catch(error){status.textContent=(cloudSaved?'보관소 저장은 완료됐지만 기기 변경은 완료되지 않았습니다. ':'')+(error?.status===409?'보관소 자료가 변경되었습니다. 다시 확인해 주세요.':error?.message||'동기화하지 못했습니다.')}
   finally{busy=false;pass.value='';invalidate()}
 }
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault()});dialog.addEventListener('close',()=>{epoch++;pass.value='';invalidate()})
 dialog.append(head,notice,label,preview,consent,buttons,status);doc.body.append(dialog);controls()
 return Object.freeze({element:dialog,open(){if(dialog.open)return;epoch++;status.textContent='';invalidate();dialog.showModal();try{current()}catch(error){status.textContent=error.message}},close(){if(!busy&&dialog.open)dialog.close()},get isOpen(){return dialog.open},destroy(){epoch++;pass.value='';dialog.remove()}})
}
