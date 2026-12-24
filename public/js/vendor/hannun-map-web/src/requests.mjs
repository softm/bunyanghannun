export function createQueue(limit = 4) {
  if (!Number.isInteger(limit) || limit < 1) throw RangeError('Invalid concurrency')
  const waiting = []
  let running = 0
  function pump() {
    while (running < limit && waiting.length) {
      const {run, resolve, reject} = waiting.shift()
      running++
      Promise.resolve().then(run).then(resolve,reject).finally(() => { running--; pump() })
    }
  }
  return run => new Promise((resolve,reject) => {
    waiting.push({run,resolve,reject})
    pump()
  })
}

// clear() also fences off stale in-flight writes.
export function cacheTasks({maxEntries = 256, ttl = 300000, now = Date.now} = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 0 || !(ttl >= 0)) throw RangeError('Invalid cache limits')
  const cache = new Map(), pending = new Map()
  function get(key, load) {
    const hit = cache.get(key)
    if (hit && hit.until > now()) return Promise.resolve(hit.value)
    cache.delete(key)
    if (pending.has(key)) return pending.get(key)
    const task = Promise.resolve().then(load).then(value => {
      if (pending.get(key) === task && value != null && maxEntries && ttl) {
        cache.set(key,{value,until:now()+ttl})
        if (cache.size > maxEntries) cache.delete(cache.keys().next().value)
      }
      return value
    }).finally(() => { if (pending.get(key) === task) pending.delete(key) })
    pending.set(key,task)
    return task
  }
  return {get,clear(){ cache.clear(); pending.clear() }}
}
