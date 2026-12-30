// Red primero, caché como respaldo: con el servidor encendido siempre se usa la
// última versión; sin él, la app instalada abre igual. Subir VERSION al cambiar FILES.
const VERSION = 'v3';
const CACHE = `web-dmm-logger-${VERSION}`;
const FILES = [
  './',
  './manifest.json',
  './css/app.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/app.js',
  './js/ble.js',
  './js/db.js',
  './js/demo.js',
  './js/export.js',
  './js/format.js',
  './js/recorder.js',
  './js/retimer.js',
  './js/stats.js',
  './js/wakelock.js',
  './js/protocol/commands.js',
  './js/protocol/detect.js',
  './js/protocol/offline.js',
  './js/protocol/owon14.js',
  './js/protocol/owon6.js',
  './js/protocol/reading.js',
  './js/ui/chart.js',
  './js/ui/console.js',
  './js/ui/display.js',
  './js/ui/sessions.js',
  './vendor/uplot/uPlot.esm.js',
  './vendor/uplot/uPlot.min.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('web-dmm-logger-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(respond(event.request, url));
});

async function respond(request, url) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (response.ok && !url.search) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw error;
  }
}
