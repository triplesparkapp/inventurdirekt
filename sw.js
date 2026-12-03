/*
 * Service Worker nur fuer den optionalen Browser-/PWA-Modus (http/https).
 * Unter file:// wird er von app.js bewusst NICHT registriert.
 */
// Eigene Cache-Revision je Assetstand, damit nie altes HTML mit neuem app.js
// gemischt wird.
const CACHE='invtest-0.2.9';
const FILES=['./','index.html','styles.css','theme.js','syntax-probe.js','compat.js','products.js','core.js','daily.js','weekly-daily.js','handoff.js','missing.js','catalog.js','app.js','file-ui.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).catch(()=>{})));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))));
