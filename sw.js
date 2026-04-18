// Spioniro Platform Service Worker – v71
const CACHE = 'spy-platform-v71';
const PRECACHE = [
  '/',
  '/index.html',
  '/games/spioniro/',
  '/games/spioniro/index.html',
  '/manifest.webmanifest',
  '/logo-192.png',
  '/logo-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Always network-first for HTML (so updates are instant)
  if (e.request.mode === 'navigate' || e.request.destination === 'document') {
    e.respondWith(
      fetch(e.request)
        .then(r => { const c = r.clone(); caches.open(CACHE).then(cache => cache.put(e.request, c)); return r; })
        .catch(() => caches.match(e.request) || caches.match('/index.html'))
    );
    return;
  }

  // env.js: always network (never stale)
  if (url.pathname.endsWith('/env.js')) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }

  // Cache-first for pre-cached assets (icons, manifest)
  if (PRECACHE.some(p => url.pathname === p || url.pathname.endsWith(p))) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
    return;
  }

  // Default: network-first, fall back to cache
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
