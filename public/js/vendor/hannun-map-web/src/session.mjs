// Public links never serialize a controller snapshot, user location, account, or saved data.
const views=['cards','rows','compact'], mapTypes=['normal','hybrid']
const validId=id=>typeof id==='string'&&/^[\p{L}\p{N}:._-]{1,160}$/u.test(id)
const validCenter=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180
export function publicMapState(input,{includeCenter=false,filterKeys=[]}={}){
  const s=input??{}, out={v:1,mode:s.mode==='list'?'list':'map',listView:views.includes(s.listView)?s.listView:'cards'}
  if(mapTypes.includes(s.mapType))out.mapType=s.mapType
  if(validId(s.id))out.id=s.id
  if(includeCenter&&validCenter(s.center)&&Number.isFinite(s.zoom)){
    out.center={lat:Math.round(s.center.lat*100000)/100000,lng:Math.round(s.center.lng*100000)/100000}
    out.zoom=Math.max(1,Math.min(21,Math.round(s.zoom)))
  }
  const filters={}
  for(const k of filterKeys)if(typeof s.filters?.[k]==='string'&&s.filters[k].length<=100)filters[k]=s.filters[k]
  if(Object.keys(filters).length)out.filters=filters
  return out
}
export function createMapShareUrl(href,state,options){
  const url=new URL(href)
  if(!['https:','http:'].includes(url.protocol))throw Error('Invalid share origin')
  url.search='';url.hash='';url.username='';url.password=''
  url.searchParams.set('hn',JSON.stringify(publicMapState(state,options)))
  return url.href
}
export function readMapShareUrl(href,options){
  try{
    const raw=new URL(href).searchParams.get('hn')
    if(!raw||raw.length>4096)return null
    const s=JSON.parse(raw)
    return s?.v===1?publicMapState(s,options):null
  }catch{return null}
}
export function createReturnStore({storage,key,now=Date.now,nonce=()=>globalThis.crypto.randomUUID?.()??Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),ttl=10*60*1000}){
  if(!key||!storage)throw Error('Return storage and service key required')
  const slot='hannun:return:'+key
  return {
    save(snapshot){
      try{const token=nonce();storage.setItem(slot,JSON.stringify({v:1,token,expires:now()+ttl,snapshot}));return token}catch{return null}
    },
    consume(token){
      try{
        const raw=storage.getItem(slot);if(!raw)return null
        const r=JSON.parse(raw)
        if(r?.v!==1||r.expires<=now()){storage.removeItem(slot);return null}
        if(typeof token!=='string'||r.token!==token)return null
        storage.removeItem(slot)
        return r.snapshot??null
      }catch{return null}
    },
    clear(){try{storage.removeItem(slot)}catch{}}
  }
}
