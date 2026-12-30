import { readdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const names = [
  '/',
  '/index.html',
  ...readdirSync('dist', { recursive: true })
    .filter((x) => /\.(js|css|woff2|png|svg|webmanifest)$/.test(x) && x !== 'sw.js')
    .map((x) => '/' + x.replaceAll('\\', '/')),
]
const hash = createHash('sha256').update(names.join())
for (const path of names) hash.update(readFileSync('dist' + (path === '/' ? '/index.html' : path)))
const rev = hash.digest('hex').slice(0, 12)
writeFileSync(
  'dist/sw.js',
  `
const cacheName='shiti-${rev}', files=${JSON.stringify(names)}
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('shiti-') && k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(e.request.method!=='GET'||u.origin!==location.origin||!files.includes(u.pathname))return
 e.respondWith(caches.open(cacheName).then(async c=>(await c.match(u.pathname))||fetch(e.request)))
})
`,
)
