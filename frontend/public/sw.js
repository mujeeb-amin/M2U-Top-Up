const CACHE_PREFIX = 'afghan-power-static-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const OFFLINE_PAGE = '/offline.html';
const PUBLIC_ASSETS = new Set([
  '/offline.css',
  '/offline.js',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
]);

self.addEventListener('install', (event) => {
  const files = [OFFLINE_PAGE, ...PUBLIC_ASSETS].map((path) =>
    new Request(new URL(path, self.location.origin), {
      cache: 'reload',
      credentials: 'omit',
      redirect: 'error',
    }),
  );
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(files)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const oldCaches = (await caches.keys()).filter((name) =>
      name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME,
    );
    await Promise.all(oldCaches.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Only app entry pages have an offline representation. API and other paths go to the network.
  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(OFFLINE_PAGE)) ?? Response.error();
    }));
    return;
  }

  if (url.search || !PUBLIC_ASSETS.has(url.pathname) || request.headers.has('authorization')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(request)) ?? fetch(request);
  })());
});
