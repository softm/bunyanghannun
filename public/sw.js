const CACHE_NAME='bunyanghannun-shell-source';
const BUILD_ASSETS=[];
const PAGES=['./','./index.html','./privacy.html','./delete-account.html','./data-status.html'];
const SHELL=[...new Set([
  ...PAGES,'./manifest.webmanifest',
  './assets/icon.svg','./assets/icon-192.png','./assets/icon-512.png','./assets/icon-maskable-512.png','./assets/apple-touch-icon.png',
  ...BUILD_ASSETS
])];

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(SHELL.map(path=>new Request(new URL(path,self.registration.scope),{cache:"reload"})))).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('bunyanghannun-shell-')&&key!==CACHE_NAME).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||url.pathname.includes('/data/')||url.pathname.includes('/api/'))return;
  const scope=self.registration.scope;
  const page=PAGES.find(path=>new URL(path,scope).pathname===url.pathname);
  if(request.mode==='navigate'){
    if(!page)return; // Never replace an unknown route with the home document.
    // Precached documents belong to this worker's build. Do not overwrite one
    // with a response from another page or a newer, not-yet-installed build.
    event.respondWith(fetch(request,{cache:"no-cache"}).catch(()=>caches.open(CACHE_NAME).then(cache=>cache.match(new URL(page,scope)))));
    return;
  }
  // Only known shell assets are served from this build's cache. Official data,
  // map tiles, ads and other network responses must not become offline snapshots.
  if(!SHELL.some(path=>new URL(path,scope).href===url.href))return;
  event.respondWith(caches.open(CACHE_NAME).then(async cache=>
    (await cache.match(request))||fetch(request)));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=event.notification.data?.url||'./';
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    const existing=list.find(client=>'focus' in client);
    if(existing){existing.navigate(target);return existing.focus();}
    return clients.openWindow(target);
  }));
});
