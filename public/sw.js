// Minimal service worker for PWA installability and basic offline shell.
// Network-first for navigation/API, cache-first for same-origin static assets.
const CACHE = 'baantna-v1';
const STATIC = [
  '/baantna/',
  '/baantna/index.html',
  '/baantna/manifest.webmanifest',
  '/baantna/favicon.svg',
  '/baantna/icons/icon-192.png',
  '/baantna/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(STATIC).catch(() => undefined)),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache Supabase/API calls.
  if (url.origin !== self.location.origin) return;

  // Navigation: network-first, fall back to cached app shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/baantna/index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('/baantna/index.html')),
    );
    return;
  }

  // Static assets: cache-first.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    }),
  );
});