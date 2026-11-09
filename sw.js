// Spioniro Platform Service Worker - v197
const CACHE = 'spy-platform-v197';
const PRECACHE = [
  '/pencil-hint.js',
  '/pencil-hint.css',
  '/beta-guard.js',
  '/games/solitaire/',
  '/games/solitaire/index.html',
  '/games/solitaire/style.css',
  '/games/solitaire/engine.js',
  '/games/solitaire/store.js',
  '/games/solitaire/net.js',
  '/games/solitaire/game.js',
  '/',
  '/index.html',
  '/theme-guard.js',
  '/cartoon.css',
  '/cartoon.js',
  '/cartoon-legacy.css',
  '/icons.js',
  '/fonts/fredoka-latin.woff2',
  '/fonts/nunito-latin.woff2',
  '/hub-online.css',
  '/no-zoom.js',
  '/platform-features.css',
  '/platform-features.js',
  '/update-notify.js',
  '/hub-online.js',
  '/player-identity.js',
  '/account.js',
  '/account-ui.js',
  '/settings.css',
  '/avatar-draw.js',
  '/online-gate.js',
  '/admin/',
  '/admin/index.html',
  '/admin/app.js',
  '/social.js',
  '/social.css',
  '/games/spioniro/',
  '/games/spioniro/index.html',
  '/games/spioniro/words.json',
  '/games/uno/',
  '/games/uno/index.html',
  '/games/memory/',
  '/games/memory/index.html',
  '/games/memory/game.js',
  '/games/turborush/',
  '/games/turborush/index.html',
  '/games/turborush/car.js',
  '/games/turborush/track.js',
  '/games/turborush/race.js',
  '/games/turborush/time-trial.js',
  '/games/turborush/multiplayer.js',
  '/games/turborush/game.js',
  '/games/suika/',
  '/games/suika/index.html',
  '/games/suika/game.js',
  '/games/suika/leaderboard.js',
  '/games/casino/',
  '/games/casino/index.html',
  '/games/casino/blackjack/',
  '/games/casino/blackjack/index.html',
  '/games/casino/blackjack/game.js',
  '/games/casino/roulette/',
  '/games/casino/roulette/index.html',
  '/games/casino/roulette/game.js',
  '/games/casino/plinko/',
  '/games/casino/plinko/index.html',
  '/games/casino/mines/',
  '/games/casino/mines/index.html',
  '/games/casino/crash/',
  '/games/casino/crash/index.html',
  '/games/casino/tower/',
  '/games/casino/tower/index.html',
  '/games/casino/tower/game.js',
  '/games/casino/chicken/',
  '/games/casino/chicken/index.html',
  '/games/casino/chicken/game.js',
  '/games/casino/shared/bank.js',
  '/games/casino/shared/cards.js',
  '/games/casino/shared/ui.css',
  '/games/casino/shared/casino-cartoon.css',
  '/games/casino/shared/casino-fx.js',
  '/games/casino/shared/history.js',
  '/games/casino/shared/leaderboard.js',
  '/games/casino/shared/anim.js',
  '/games/casino/shared/chips.js',
  '/games/casino/shared/roulette.js',
  '/games/casino/shared/online.js',
  '/games/casino/shared/casino-chrome.js',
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
  '/games/quoridor/',
  '/games/quoridor/index.html',
  '/games/quoridor/engine.js',
  '/games/quoridor/bot.js',
  '/games/quoridor/game.js',
  '/games/chess/',
  '/games/chess/index.html',
  '/games/chess/engine.js',
  '/games/chess/pieces.js',
  '/games/chess/net.js',
  '/games/chess/bots.js',
  '/games/chess/bot-engine.js',
  '/games/chess/bot-worker.js',
  '/games/chess/game.js',
  '/games/shared/game-shell.css',
  '/games/shared/room-net.js',
  '/games/shared/start-menu.js',
  '/games/shared/start-menu.css',
  '/games/connect-four/',
  '/games/connect-four/index.html',
  '/games/connect-four/game.js',
  '/games/estimation/',
  '/games/estimation/index.html',
  '/games/estimation/game.js',
  '/games/estimation/style.css',
  '/games/estimation/estimation-input.js',
  '/games/estimation/calculator.js',
  '/games/draw/',
  '/games/draw/index.html',
  '/games/draw/style.css',
  '/games/draw/logic.js',
  '/games/draw/board.js',
  '/games/draw/game.js',
  '/games/draw/chat-scroll.js',
  '/games/stille-post/',
  '/games/stille-post/index.html',
  '/games/stille-post/style.css',
  '/games/stille-post/logic.js',
  '/games/stille-post/canvas.js',
  '/games/stille-post/game.js',
  '/games/sudoku/',
  '/games/sudoku/index.html',
  '/games/sudoku/style.css',
  '/games/sudoku/engine.js',
  '/games/sudoku/game.js',
  '/games/blockboom/',
  '/games/blockboom/index.html',
  '/games/blockboom/style.css',
  '/games/blockboom/logic.js',
  '/games/blockboom/store.js',
  '/games/blockboom/net.js',
  '/games/blockboom/fx.js',
  '/games/blockboom/input.js',
  '/games/blockboom/leaderboard.js',
  '/games/blockboom/game.js',
  '/games/wordle/',
  '/games/wordle/index.html',
  '/games/wordle/game.js',
  '/games/party/',
  '/games/party/index.html',
  '/games/party/party.js',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/favicon-mask.svg',
  '/favicon-32.png',
  '/favicon-16.png',
  '/apple-touch-icon.png',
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

  // Always network-first for HTML (instant updates).
  // WICHTIG für Casino-Subseiten (/games/casino/blackjack/ etc.): bei einem
  // Cache-Miss NICHT auf '/index.html' fallbacken (das verursachte den
  // beobachteten "Hub-Loop"-Bug, weil der Casino-Hub ohne Pleite-Check sofort
  // auf die Wurzel verweist). Erst index.html der jeweiligen URL versuchen,
  // dann den dazugehörigen Ordner (z.B. /games/casino/), und nur im
  // allerletzten Notfall die Root – aber nur wenn nichts anderes greift.
  if (e.request.mode === 'navigate' || e.request.destination === 'document') {
    e.respondWith(
      fetch(e.request)
        .then(r => { const c = r.clone(); caches.open(CACHE).then(cache => cache.put(e.request, c)); return r; })
        .catch(async () => {
          const cache = await caches.open(CACHE);
          const cached = await cache.match(e.request);
          if (cached) return cached;
          // Versuche: gleiche URL + 'index.html'
          const pathWithIndex = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
          const idx = await cache.match(pathWithIndex);
          if (idx) return idx;
          // Eltern-Ordner-Index versuchen (z.B. /games/casino/blackjack → /games/casino/)
          const parentMatch = url.pathname.match(/^(.*\/)[^/]+\/?$/);
          if (parentMatch) {
            const parentIdx = await cache.match(parentMatch[1]);
            if (parentIdx) return parentIdx;
          }
          // Letzter Notfall: Root
          return cache.match('/index.html');
        })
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

  // Default: network-first, Antwort für Offline mitcachen. Fallback ignoriert
  // die Query (?v=…), damit versionierte Assets offline auf den Precache treffen.
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (e.request.method === 'GET' && r.status === 200) {
          const c = r.clone();
          caches.open(CACHE).then(cache => cache.put(e.request, c)).catch(() => {});
        }
        return r;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match(e.request, { ignoreSearch: true })))
  );
});
