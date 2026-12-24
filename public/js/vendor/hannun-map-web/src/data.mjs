import { cacheTasks } from './requests.mjs'

export function createDataLoader({baseURL, fetcher = globalThis.fetch, ...options} = {}) {
  const cache = cacheTasks(options)
  return {
    clear:cache.clear,
    async load(path,{signal} = {}) {
      const url = new URL(path,baseURL).href
      async function read() {
        signal?.throwIfAborted()
        const response = await fetcher(url,{cache:'no-cache',signal})
        if (!response.ok) throw Error('HTTP ' + response.status)
        const bytes = new Uint8Array(await response.arrayBuffer())
        let text
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
          if (typeof DecompressionStream !== 'function') throw Error('GZIP_UNSUPPORTED')
          text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
        } else text = new TextDecoder().decode(bytes)
        signal?.throwIfAborted()
        return JSON.parse(text)
      }
      return signal ? read() : cache.get(url,read)
    }
  }
}
