// The build prepends RELEASE and CACHE. Only verified, same-origin shell files are cached.
const base = self.registration.scope
const local = path => new URL(path,base).href
const shell = Object.keys(RELEASE).filter(path=>path==='index.html'||/^assets\/.+\.(js|css)$/.test(path))

async function checked(path) {
  const response=await fetch(local(path),{cache:'no-store',credentials:'omit',redirect:'error'})
  if(!response.ok)throw Error('UNAVAILABLE')
  const bytes=await response.clone().arrayBuffer()
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==RELEASE[path].sha256)
    throw Error('DIGEST')
  return response
}

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const items=await Promise.all(shell.map(checked))
  const cache=await caches.open(CACHE)
  await Promise.all(items.map((response,i)=>cache.put(local(shell[i]),response)))
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys()
  const prefix=CACHE.slice(0,CACHE.lastIndexOf(':')+1)
  await Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==CACHE).map(key=>caches.delete(key)))
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET')return
  const url=new URL(request.url)
  if(!url.href.startsWith(base))return
  const path=url.pathname.slice(new URL(base).pathname.length)
  const navigation=request.mode==='navigate'&&(path===''||path==='index.html')
  if(!navigation&&(!shell.includes(path)||path==='index.html'||url.search))return
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE)
    if(navigation){
      // Let a new release's HTML load immediately. Preserve the last complete
      // shell only for network failure. Query parameters stay in the address bar.
      try{return await fetch(request,{cache:'no-cache',signal:AbortSignal.timeout(5000)})}
      catch{return await cache.match(local('index.html'))||Response.error()}
    }
    const cached=await cache.match(local(path))
    if(cached)return cached
    const response=await checked(path)
    await cache.put(local(path),response.clone())
    return response
  })())
})
