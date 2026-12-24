const registry = new WeakMap()
const endpoint = 'https://oapi.map.naver.com/openapi/v3/maps.js'

// Share the script per document. Core-only consumers may resolve before Service.
export async function loadNaverSdk({key, env = globalThis, geocoder = true,
  loadTimeout = 30000, serviceTimeout = 20000, poll = 100} = {}) {
  const doc = env.document
  if (!doc || !/^[A-Za-z0-9_-]+$/.test(key || '')) throw Error('SDK_CONFIG')
  let entry = registry.get(doc)
  if (entry && entry.key !== key) throw Error('SDK_KEY_CONFLICT')
  if (!entry) {
    const existing = [...(doc.scripts || [])].find(s => s.src?.split('?')[0] === endpoint)
    if (existing && new URL(existing.src).searchParams.get('ncpKeyId') !== key) throw Error('SDK_KEY_CONFLICT')
    const owned = !existing && !env.naver?.maps?.Map
    const script = owned ? doc.createElement('script') : existing
    entry = {key, owned, script, loaded:!owned, waiters:0}
    registry.set(doc,entry)
    if (owned) {
      script.async = true
      script.src = endpoint + '?ncpKeyId=' + key + '&submodules=geocoder'
      script.onload = () => { entry.loaded = true }
      script.onerror = () => { entry.error = Error('SDK_LOAD_FAILED') }
      try { doc.head.appendChild(script) } catch (error) { entry.error = error }
    }
  }
  entry.waiters++
  let ready = false
  try {
    let deadline = Date.now() + loadTimeout, servicePhase = false
    for (;;) {
      if (entry.error) throw entry.error
      const maps = env.naver?.maps
      if (maps?.Map && (!geocoder || (maps.Service?.geocode && maps.Service?.reverseGeocode))) {
        ready = true
        return maps
      }
      if (entry.loaded && !servicePhase) {
        servicePhase = true
        deadline = Date.now() + serviceTimeout
      }
      if (Date.now() >= deadline) throw Error(maps?.Map ? 'SDK_SERVICE_TIMEOUT' : 'SDK_TIMEOUT')
      await new Promise(resolve => setTimeout(resolve,poll))
    }
  } finally {
    if (--entry.waiters === 0 && entry.owned) {
      entry.script.onload = entry.script.onerror = null
      if (!ready && !env.naver?.maps?.Map) {
        entry.script.remove()
        registry.delete(doc)
      }
    }
  }
}
