const CACHE_NAME = 'cineitv-shell-v3';
const APP_SHELL = ['./', './index.html', './manifest.json', './icon.svg'];
const base = new URL(self.registration.scope);
const shellURLs = new Set(APP_SHELL.map(p=>new URL(p,base).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(k=>k.startsWith('cineitv-shell-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))),
    self.clients.claim()
  ]));
});
self.addEventListener('fetch', event => {
  if (event.request.method!=='GET') return;
  const url = new URL(event.request.url);
  if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return;
  // Do not store authorization callbacks or requests carrying credentials.
  if(url.search||event.request.headers.has('Authorization'))return;
  if(event.request.mode==='navigate'){
    event.respondWith(fetch(event.request).then(async response=>{
      if(response.ok&&shellURLs.has(url.href)){
        const cache=await caches.open(CACHE_NAME);await cache.put(event.request,response.clone());
      }
      return response;
    }).catch(()=>caches.match('./index.html',{cacheName:CACHE_NAME})));
    return;
  }
  if(!shellURLs.has(url.href))return;
  event.respondWith(caches.match(event.request,{cacheName:CACHE_NAME}).then(cached=>cached||fetch(event.request)));
});
