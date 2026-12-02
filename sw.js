const CACHE='readlingua-v13-audio-dictionary';
const FILES=['./','./index.html','./i18n.js','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
const LIBS=['./lib/dict.json','./lib/pdf.min.mjs','./lib/pdf.worker.min.mjs','./lib/jszip.min.js'];
const OCR=/(^|\.)(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|tessdata\.projectnaptha\.com)$/;
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{await c.addAll(FILES);await Promise.all(LIBS.map(u=>c.add(u).catch(()=>{})))}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('readlingua-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;const own=u.origin===location.origin;if(!own&&!OCR.test(u.hostname))return;
e.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(r,{ignoreSearch:own});
const net=fetch(r).then(res=>{if(res.status===200||res.type==='opaque')c.put(r,res.clone()).catch(()=>{});return res}).catch(()=>null);
if(hit){e.waitUntil(net);return hit}
return (await net)||(r.mode==='navigate'?c.match('./index.html'):Response.error())}))});
