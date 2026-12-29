// Keeps a copy of the app's files on the phone so it opens without signal.
// IMPORTANT: raise VERSION whenever any app file changes, or phones keep the old copy.
const VERSION = 1;
const PREFIX = 'gym-tracker-v';
const CACHE = PREFIX + VERSION;
const ASSETS = [
  './index.html', './styles.css', './app.js', './logic.js', './db.js', './chart.js', './timer.js',
  './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === 'navigate' ? './index.html' : e.request;
    return await cache.match(key, { ignoreSearch: true }) || fetch(e.request);
  })());
});
