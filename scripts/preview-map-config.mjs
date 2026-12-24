// Only the JS SDK's public web Client ID is accepted; no Client Secret.
export function previewMapConfig(env) {
  const id = env.BUNYANG_PREVIEW_NAVER_MAP_CLIENT_ID;
  const origin = env.BUNYANG_PREVIEW_ORIGIN;
  if (id === undefined && origin === undefined) return null;
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id || "")) throw new Error("Invalid Preview web Client ID");
  let parsed;
  try { parsed = new URL(origin); } catch { throw new Error("Invalid Preview origin"); }
  if (parsed.protocol !== "https:" || parsed.origin !== origin || !parsed.hostname.endsWith(".chatgpt.site") || parsed.port) {
    throw new Error("Preview origin must be the exact HTTPS chatgpt.site origin");
  }
  return { id, origin };
}
export function configurePreviewAtlas(source, config) {
  if (!config) return source;
  const sdk = /script\.src="https:\/\/oapi\.map\.naver\.com\/openapi\/v3\/maps\.js\?ncpKeyId=[A-Za-z0-9_-]+&submodules=geocoder";/g;
  const append = /document\.head\.append\(script\);/g;
  if ([...source.matchAll(sdk)].length !== 1 || [...source.matchAll(append)].length !== 1) throw new Error("Preview SDK injection target changed");
  return source.replace(sdk, 'script.src='+JSON.stringify('https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId='+config.id+'&submodules=geocoder')+';')
    .replace(append, 'if(window.location.origin==='+JSON.stringify(config.origin)+')document.head.append(script);else queueMicrotask(()=>script.onerror());');
}
export function configurePreviewManifest(manifest, config) {
  if (!config) return manifest;
  return {...manifest, id:"/", scope:"/", start_url:"/?source=pwa"};
}
export function configurePreviewWorker(source, config) {
  if (!config) return source;
  const target = "const page=PAGES.find(path=>new URL(path,scope).pathname===url.pathname);";
  if (source.split(target).length!==2) throw new Error("Preview worker navigation target changed");
  // The isolated host canonicalizes /privacy.html etc. to /privacy.
  // Map only known shell aliases to the same precached request; never data routes.
  return source.replace(target, 'const page=PAGES.find(path=>new URL(path,scope).pathname===url.pathname||(path.endsWith(".html")&&path!=="./index.html"&&new URL(path.slice(0,-5),scope).pathname===url.pathname));');
}
