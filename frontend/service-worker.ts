// The build's static files enter Cache Storage, and so do the machine guide's animations and still frames (#201), which
// never change for a machine id, so a guide page seen once still shows them without connection. No other runtime
// response is stored. The name keeps its old "gifs" prefix: activate deletes older versions by that prefix.
export const GIF_CACHE = 'natatorio-machine-gifs-2'

export function serviceWorkerSource(files: string[], version: string): string {
  return `
const CACHE = ${JSON.stringify(`natatorio-shell-${version}`)};
const GIF_CACHE = ${JSON.stringify(GIF_CACHE)};
const GIF = /^\\/api\\/user\\/machines\\/[0-9a-f-]{36}\\/(gif|still)$/i;
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new worker never stores an old copy of a file.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names
    .filter((name) => (name.startsWith('natatorio-shell-') && name !== CACHE)
      || (name.startsWith('natatorio-machine-gifs-') && name !== GIF_CACHE))
    .map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Non-GET requests go straight to the network: Safari can drop a File body when a service worker re-sends a multipart POST (Discussion #142).
  if (request.method !== 'GET') return;
  if (GIF.test(url.pathname)) {
    // Cache Storage never decides whether the animation shows: if it fails, the network answer is returned as it is.
    event.respondWith(caches.open(GIF_CACHE).then((cache) => cache.match(request).then((cached) => cached
      || fetch(request, { cache: 'no-store' }).then((response) => {
        if (response.ok) event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
        return response;
      }))).catch(() => fetch(request, { cache: 'no-store' })));
    return;
  }
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then((cache) => cache.match('/index.html'))));
    return;
  }
  if (FILES.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(url.pathname)).then((cached) => cached || fetch(request)));
  }
});
`
}
