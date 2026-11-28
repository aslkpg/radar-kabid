/* RADAR KABID — Service Worker: cangkang aplikasi tersedia offline. Data diurus aplikasi (localStorage + antrean). */
const VERSI = 'radar-kabid-v1';
const INTI = ['./', './index.html', './style.css', './app.js', './config.js', './manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSI).then(c => c.addAll(INTI)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSI).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.hostname.endsWith('script.google.com') || u.hostname.endsWith('googleusercontent.com')) return; // API: jangan di-cache
  e.respondWith(caches.open(VERSI).then(async c => {
    const ada = await c.match(r, { ignoreSearch: false });
    const jaringan = fetch(r).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; }).catch(() => ada);
    return ada || jaringan; // stale-while-revalidate
  }));
});
