/* The build replaces __CACHE_ID__ and __ASSETS__ with a hash and a static allowlist. */
const root=new URL(self.registration.scope)
const prefix='inventro-device:'+root.pathname+':'
const cacheName=prefix+'__CACHE_ID__'
const urls=__ASSETS__.map(path=>new URL(path,root).href)
const allowed=new Set(urls)
const entry=new URL('index.html',root).href
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})))))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return
  const url=new URL(event.request.url)
  const key=event.request.mode==='navigate'&&url.origin===root.origin&&
    (url.pathname===root.pathname||url.pathname===new URL(entry).pathname)?entry:url.href
  if(!allowed.has(key))return
  event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(key))||fetch(event.request)))
})
