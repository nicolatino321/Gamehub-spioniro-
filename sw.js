// Spioniro Platform Service Worker – v83
const CACHE = 'spy-platform-v83';
const PRECACHE = [
  '/',
  '/index.html',
  '/games/spioniro/',
  '/games/spioniro/index.html',
  '/games/spioniro/words.json',
  '/games/uno/',
  '/games/uno/index.html',
  '/games/turborush/',
  '/games/turborush/index.html',
  '/games/turborush/car.js',
  '/games/turborush/track.js',
  '/games/turborush/race.js',
  '/games/turborush/multiplayer.js',
  '/games/turborush/game.js',
  '/games/suika/',
  '/games/suika/index.html',
  '/games/suika/game.js',
  '/games/suika/leaderboard.js',
  '/games/suika/assets/01-grape.svg',
  '/games/suika/assets/02-cherry.svg',
  '/games/suika/assets/03-strawberry.svg',
  '/games/suika/assets/04-mandarine.svg',
  '/games/suika/assets/05-apple.svg',
  '/games/suika/assets/06-plum.svg',
  '/games/suika/assets/07-peach.svg',
  '/games/suika/assets/08-pineapple.svg',
  '/games/suika/assets/09-coconut.svg',
  '/games/suika/assets/10-watermelon.svg',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/favicon-32.png',
  '/favicon-16.png',
  '/apple-touch-icon.png',
  '/apple-touch-icon.svg',
  '/logo-192.png',
  '/logo-512.png',
  '/icon-maskable-192.png',
  '/icon-maskable-512.png',
  '/logo.svg',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
      .catch(err => console.warn('[SW] precache failed:', err))
  );
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Only handle same-origin requests
  if (url.origin !== self.location.origin) return;

  // Always network-first for HTML (instant updates)
  if (e.request.mode === 'navigate' || e.request.destination === 'document') {
    e.respondWith(
      fetch(e.request)
        .then(r => { const c = r.clone(); caches.open(CACHE).then(cache => cache.put(e.request, c)); return r; })
        .catch(() => caches.match(e.request).then(r => r || caches.match('/index.html')))
    );
    return;
  }

  // env.js: always network
  if (url.pathname.endsWith('/env.js')) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }

  // Manifest: network-first (so icon updates go live)
  if (url.pathname.endsWith('/manifest.webmanifest')) {
    e.respondWith(
      fetch(e.request)
        .then(r => { const c = r.clone(); caches.open(CACHE).then(cache => cache.put(e.request, c)); return r; })
        .catch(() => caches.match(e.request))
    );
    return;
  }

  // Icons / images: cache-first, fallback network
  if (/\.(png|svg|ico|jpg|jpeg|webp)$/i.test(url.pathname)) {
    e.respondWith(
      caches.match(e.request).then(r => r || fetch(e.request).then(resp => {
        const c = resp.clone();
        caches.open(CACHE).then(cache => cache.put(e.request, c));
        return resp;
      }).catch(() => r))
    );
    return;
  }

  // words.json: network-first (neue Inhalte gehen sofort live)
  if (url.pathname.endsWith('/words.json')) {
    e.respondWith(
      fetch(e.request)
        .then(r => { const c = r.clone(); caches.open(CACHE).then(cache => cache.put(e.request, c)); return r; })
        .catch(() => caches.match(e.request))
    );
    return;
  }

  // Default: network-first, fall back to cache
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
