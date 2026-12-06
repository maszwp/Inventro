// Only the app's HTML navigation has an offline fallback. Browser requests for API
// data, signed-in operations and versioned build assets go directly to the network.
const scope=new URL(self.registration.scope)
const entry=new URL('index.html',scope)
const offlinePage=`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light"><title>Inventro · Offline</title>
<style>body{margin:0;padding:24px;min-height:80vh;display:grid;place-items:center;background:#151827;color:#f4f3fc;font:16px/1.5 system-ui,sans-serif}main{max-width:32rem}h1{font-size:2rem}small{color:#b4adff}button{padding:.65rem 1rem;border:0;border-radius:.5rem;background:#a59bff;color:#181629;font:inherit;font-weight:650;cursor:pointer}section{margin:1rem 0 1.5rem}</style>
<main><small>Inventro</small><h1>You’re offline</h1><p>Reconnect to view live products and orders. If a transaction was interrupted, check its status before trying again.</p>
<section lang="tr"><h2>Çevrimdışısınız</h2><p>Güncel ürünleri ve siparişleri görmek için yeniden bağlanın. Bir işlem kesildiyse tekrar denemeden önce durumunu kontrol edin.</p></section>
<button type="button">Try again · <span lang="tr">Tekrar dene</span></button></main>
<script>document.querySelector('button').addEventListener('click',()=>location.reload())</script></html>`

self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||request.mode!=='navigate')return
  const url=new URL(request.url)
  if(url.origin!==scope.origin || (url.pathname!==scope.pathname && url.pathname!==entry.pathname))return
  event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>new Response(offlinePage,{
    status:503,
    headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-FuVcHp/Y44plbkaI0E4oQLDB1YfjRMcp/xlmLecqTrA='; base-uri 'none'; form-action 'none'"}
  })))
})
