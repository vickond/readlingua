const CACHE='readlingua-v15-word-taps';
const FILES=['./','./index.html','./i18n.js','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
const LIBS=['./lib/dict.json','./lib/pdf.min.mjs','./lib/pdf.worker.min.mjs','./lib/jszip.min.js'];
const OCR=/(^|\.)(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|tessdata\.projectnaptha\.com)$/;
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{await c.addAll(FILES);await Promise.all(LIBS.map(u=>c.add(u).catch(()=>{})))}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('readlingua-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;const own=u.origin===location.origin;if(!own&&!OCR.test(u.hostname))return;
e.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(r,{ignoreSearch:own});
const net=fetch(r).then(res=>{if(res.status===200||res.type==='opaque')c.put(r,res.clone()).catch(()=>{});return res}).catch(()=>null);
// For the reader entry point, prefer the latest published HTML while preserving offline data and OCR caches.
const readerRoot=new URL('./',self.registration.scope),readerIndex=new URL('./index.html',self.registration.scope);
if(r.mode==='navigate'&&own&&(u.pathname===readerRoot.pathname||u.pathname===readerIndex.pathname)){const latest=await net;if(latest?.ok)return latest;return hit||await c.match('./index.html')||Response.error()}
if(hit){e.waitUntil(net);return hit}
return (await net)||(r.mode==='navigate'?c.match('./index.html'):Response.error())}))});
