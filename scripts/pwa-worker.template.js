const scope=self.registration.scope
const prefix='deepsearch-shell:'+encodeURIComponent(scope)+':'
const version=prefix+__VERSION__
const urls=new Set(__FILES__.map(f=>new URL(f,scope).href))
const shell=new URL('index.html',scope).href
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version)
  try{await cache.addAll([...urls].map(url=>new Request(url,{credentials:'omit',cache:'reload'})))}
  catch(error){await caches.delete(version);throw error}
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const r=event.request
  if(r.method!=='GET')return
  const clean=r.url.split(/[?#]/)[0]
  const asset=r.mode==='navigate'&&(clean===shell||clean===scope)?shell:urls.has(r.url)?r.url:null
  if(asset)event.respondWith((async()=>(await (await caches.open(version)).match(asset))||fetch(r))())
})
