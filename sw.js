// Keeps the app usable without a network. The browser checks this file for changes itself.
const CACHE = 'schleifwinkel-7';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'dial.js', 'measure.js', 'sensor.js', 'sound.js',
  'archivo.woff2', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('schleifwinkel-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// An update must arrive whole, or old and new files would mix: raise CACHE with every release.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
