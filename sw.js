// Spioniro Platform Service Worker - v216; optionale Offline-Speicherung deaktiviert.
const CACHE = 'spy-platform-v370';
let offlineAllowed = false;
let allowedUntil = 0;
let revoked = false;
function readPermission() {
  offlineAllowed = false;
  allowedUntil = 0;
  return new Promise(resolve => {
    const request = indexedDB.open('spioniro-privacy', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('choices');
    request.onerror = () => resolve(false);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('choices', 'readonly');
      const get = tx.objectStore('choices').get('offline');
      get.onsuccess = () => {
        const value = get.result;
        allowedUntil = Number(value?.until) || 0;
        offlineAllowed = !revoked && value?.offline === true && allowedUntil > Date.now();
        resolve(offlineAllowed);
      };
      get.onerror = () => resolve(false);
      tx.oncomplete = tx.onabort = () => db.close();
    };
  }).catch(() => false);
}
let permissionReady = readPermission();
let precachePromise = Promise.resolve();
const allowed = () => offlineAllowed && allowedUntil > Date.now();
const store = (cache, request, response) => allowed() ? cache.put(request, response) : Promise.resolve();
const PRECACHE = [
  '/privacy.js',
  '/imprint.html',
  '/datenschutz.html',
  '/nutzungsbedingungen.html',
  '/kontakt.html',
  '/404.html',
  '/legal.css',
  '/legal-nav.js',
  '/legal-config.js',
  '/legal-page.js',
  '/pencil-hint.js',
  '/pencil-hint.css',
  '/page-chrome.js',
  '/page-chrome.css',
  '/beta-guard.js',
  '/games/solitaire/',
  '/games/solitaire/index.html',
  '/games/solitaire/style.css',
  '/games/solitaire/logic.js',
  '/games/solitaire/net.js',
  '/games/solitaire/game.js',
  '/games/battleships/',
  '/games/battleships/index.html',
  '/games/battleships/style.css',
  '/games/battleships/engine.js',
  '/games/battleships/net.js',
  '/games/battleships/game.js',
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
  '/ban-ui.js',
  '/progress.js',
  '/account-ui.js',
  '/settings.css',
  '/changelog.js',
  '/avatar-draw.js',
  '/online-gate.js',
  '/feedback.js',
  '/admin/',
  '/admin/index.html',
  '/admin/app.js',
  '/admin/activity.js',
  '/admin/account-tools.js',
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
  '/games/poker/',
  '/games/poker/index.html',
  '/games/poker/poker.css',
  '/games/poker/engine.js',
  '/games/poker/bots.js',
  '/games/poker/net.js',
  '/games/poker/game.js',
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
  '/games/chess/review.js',
  '/games/chess/review.css',
  '/games/chess/local-analysis.js',
  '/games/shared/game-shell.css',
  '/games/shared/room-net.js',
  '/games/shared/start-menu.js',
  '/games/shared/start-menu.css',
  '/games/shared/mp-lobby.js',
  '/games/shared/mp-lobby.css',
  '/games/shared/mp-debug.js',
  '/games/shared/versus-end.js',
  '/games/shared/versus-end.css',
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
  '/games/2048/',
  '/games/2048/index.html',
  '/games/2048/style.css',
  '/games/2048/logic.js',
  '/games/2048/store.js',
  '/games/2048/net.js',
  '/games/2048/leaderboard.js',
  '/games/2048/game.js',
  '/games/minesweeper/',
  '/games/minesweeper/index.html',
  '/games/minesweeper/style.css',
  '/games/minesweeper/logic.js',
  '/games/minesweeper/board.js',
  '/games/minesweeper/match.js',
  '/games/minesweeper/net.js',
  '/games/minesweeper/room.js',
  '/games/minesweeper/game.js',
  '/games/skyward-defense/',
  '/games/skyward-defense/index.html',
  '/games/skyward-defense/style.css',
  '/games/skyward-defense/js/towers.js',
  '/games/skyward-defense/js/enemies.js',
  '/games/skyward-defense/js/maps.js',
  '/games/skyward-defense/js/sim.js',
  '/games/skyward-defense/js/art.js',
  '/games/skyward-defense/js/render.js',
  '/games/skyward-defense/js/audio.js',
  '/games/skyward-defense/js/progress.js',
  '/games/skyward-defense/js/app.js',
  '/games/turborush-evolution/',
  '/games/turborush-evolution/index.html',
  '/games/turborush-evolution/style.css',
  '/games/turborush-evolution/js/audio.js',
  '/games/turborush-evolution/js/hud.js',
  '/games/turborush-evolution/js/input.js',
  '/games/turborush-evolution/js/main.js',
  '/games/turborush-evolution/js/net.js',
  '/games/turborush-evolution/js/race.js',
  '/games/turborush-evolution/js/core/util.js',
  '/games/turborush-evolution/js/items/itemSystem.js',
  '/games/turborush-evolution/js/items/items.js',
  '/games/turborush-evolution/js/physics/ai.js',
  '/games/turborush-evolution/js/physics/cars.js',
  '/games/turborush-evolution/js/physics/vehicle.js',
  '/games/turborush-evolution/js/render/camera.js',
  '/games/turborush-evolution/js/render/carModel.js',
  '/games/turborush-evolution/js/render/fx.js',
  '/games/turborush-evolution/js/render/geo.js',
  '/games/turborush-evolution/js/render/textures.js',
  '/games/turborush-evolution/js/render/world.js',
  '/games/turborush-evolution/js/track/biomes.js',
  '/games/turborush-evolution/js/track/circuit.js',
  '/games/turborush-evolution/js/track/layout.js',
  '/games/turborush-evolution/js/track/profile.js',
  '/games/turborush-evolution/js/track/terrain.js',
  '/games/turborush-evolution/js/track/trackModel.js',
  '/games/turborush-next/',
  '/games/turborush-next/index.html',
  '/games/turborush-next/style.css',
  '/games/turborush-next/js/audio.js',
  '/games/turborush-next/js/core/rng.js',
  '/games/turborush-next/js/core/util.js',
  '/games/turborush-next/js/ghost.js',
  '/games/turborush-next/js/hud.js',
  '/games/turborush-next/js/input.js',
  '/games/turborush-next/js/main.js',
  '/games/turborush-next/js/net.js',
  '/games/turborush-next/js/physics/cars.js',
  '/games/turborush-next/js/physics/vehicle.js',
  '/games/turborush-next/js/race.js',
  '/games/turborush-next/js/render/camera.js',
  '/games/turborush-next/js/render/carModel.js',
  '/games/turborush-next/js/render/fx.js',
  '/games/turborush-next/js/render/geo.js',
  '/games/turborush-next/js/render/textures.js',
  '/games/turborush-next/js/render/world.js',
  '/games/turborush-next/js/timetrial.js',
  '/games/turborush-next/js/track/circuit.js',
  '/games/turborush-next/js/track/layout.js',
  '/games/turborush-next/js/track/profile.js',
  '/games/turborush-next/js/track/terrain.js',
  '/games/turborush-next/js/track/trackModel.js',
  '/games/turborush-next/js/track/venues.js',
  '/games/billiard/',
  '/games/billiard/index.html',
  '/games/billiard/style.css',
  '/games/billiard/engine.js',
  '/games/billiard/render.js',
  '/games/billiard/net.js',
  '/games/billiard/game.js',
  '/games/minigolf/',
  '/games/minigolf/index.html',
  '/games/minigolf/style.css',
  '/games/minigolf/js/audio.js',
  '/games/minigolf/js/ballstage.js',
  '/games/minigolf/js/gen-worker.js',
  '/games/minigolf/js/input.js',
  '/games/minigolf/js/main.js',
  '/games/minigolf/js/match.js',
  '/games/minigolf/js/net.js',
  '/games/minigolf/js/sync.js',
  '/games/minigolf/js/core/const.js',
  '/games/minigolf/js/core/dmath.js',
  '/games/minigolf/js/core/rng.js',
  '/games/minigolf/js/course/biomes.js',
  '/games/minigolf/js/course/build.js',
  '/games/minigolf/js/course/generator.js',
  '/games/minigolf/js/course/index.js',
  '/games/minigolf/js/course/shortcut.js',
  '/games/minigolf/js/course/validate.js',
  '/games/minigolf/js/physics/ball.js',
  '/games/minigolf/js/physics/fall.js',
  '/games/minigolf/js/render/ballskins.js',
  '/games/minigolf/js/render/balls.js',
  '/games/minigolf/js/render/camera.js',
  '/games/minigolf/js/render/courseMesh.js',
  '/games/minigolf/js/render/cutaway.js',
  '/games/minigolf/js/render/deco.js',
  '/games/minigolf/js/render/fx.js',
  '/games/minigolf/js/render/gb.js',
  '/games/minigolf/js/render/obstacles.js',
  '/games/minigolf/js/render/terrain.js',
  '/games/minigolf/js/render/world.js',
  '/games/rush/',
  '/games/rush/index.html',
  '/games/rush/js/audio.js',
  '/games/rush/js/core/bot.js',
  '/games/rush/js/core/const.js',
  '/games/rush/js/core/generator.js',
  '/games/rush/js/core/run.js',
  '/games/rush/js/core/sim.js',
  '/games/rush/js/core/validate.js',
  '/games/rush/js/input.js',
  '/games/rush/js/main.js',
  '/games/rush/js/net.js',
  '/games/rush/js/progress.js',
  '/games/rush/js/render/chars.js',
  '/games/rush/js/render/env.js',
  '/games/rush/js/render/fx.js',
  '/games/rush/js/render/hero.js',
  '/games/rush/js/render/obstacles.js',
  '/games/rush/js/render/pickups.js',
  '/games/rush/js/render/scenery.js',
  '/games/rush/js/render/track.js',
  '/games/rush/js/render/tw.js',
  '/games/rush/js/render/worlds.js',
  '/games/rush/style.css',
  '/games/turborush/src/config/difficulty.js',
  '/games/turborush/src/config/index.js',
  '/games/turborush/src/config/length.js',
  '/games/turborush/src/config/track-types.js',
  '/games/turborush/src/core/math.js',
  '/games/turborush/src/core/rng.js',
  '/games/turborush/src/track/controlPoints.js',
  '/games/turborush/src/track/index.js',
  '/games/turborush/src/track/legacyAdapter.js',
  '/games/turborush/src/track/nodeGraph.js',
  '/games/turborush/src/track/sectorBuilder.js',
  '/games/turborush/src/track/segmentBuilder.js',
  '/games/turborush/src/track/spline.js',
  '/games/turborush/src/track/validate.js',
  '/games/turborush/src/track/geometry/curbs.js',
  '/games/turborush/src/track/geometry/decoration.js',
  '/games/turborush/src/track/geometry/materials.js',
  '/games/turborush/src/track/geometry/road.js',
  '/games/turborush/src/track/geometry/startLine.js',
  '/games/turborush/src/track/geometry/walls.js',
  '/games/geo/',
  '/games/geo/index.html',
  '/games/geo/style.css',
  '/games/geo/logic.js',
  '/games/geo/locations.js',
  '/games/geo/spots.js',
  '/games/geo/net.js',
  '/games/geo/provider.js',
  '/games/geo/leaderboard.js',
  '/games/geo/online.js',
  '/games/geo/lobby.css',
  '/games/geo/game.js',
  '/games/geo/search/',
  '/games/geo/search/index.html',
  '/games/geo/search/search.css',
  '/games/geo/search/terms.js',
  '/games/geo/search/search.js',
  '/games/one-in-a-million/',
  '/games/one-in-a-million/index.html',
  '/games/one-in-a-million/style.css',
  '/games/one-in-a-million/logic.js',
  '/games/one-in-a-million/world.js',
  '/games/one-in-a-million/net.js',
  '/games/one-in-a-million/game.js',
  '/games/wordle/',
  '/games/wordle/index.html',
  '/games/wordle/game.js',
  '/games/wordle/words.js',
  '/games/wordle/daily.js',
  '/games/wordle/score.js',
  '/games/wordle/data/words.de.json',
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
  precachePromise =
    permissionReady.then(async () => {
      if (!allowed()) { await self.registration.unregister(); return null; }
      return caches.open(CACHE);
    })
      .then(c => c ? c.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' }))) : null)
      .then(() => allowed() ? self.skipWaiting() : caches.delete(CACHE))
      .catch(err => console.warn('[SW] precache failed:', err));
  e.waitUntil(precachePromise);
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    await permissionReady;
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('spy-platform-') && (k !== CACHE || !allowed())).map(k => caches.delete(k)));
    if (allowed()) await self.clients.claim(); else await self.registration.unregister();
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  if (e.data === 'PRIVACY_ENABLE_OFFLINE') { revoked = false; permissionReady = readPermission(); e.waitUntil(permissionReady); }
  if (e.data === 'PRIVACY_DISABLE_OFFLINE') {
    offlineAllowed = false;
    revoked = true;
    e.waitUntil(precachePromise.then(() => caches.keys()).then(keys => Promise.all(keys.filter(key => key.startsWith('spy-platform-')).map(key => caches.delete(key)))));
  }
});

// Auch nach einem Worker-Neustart gilt die gespeicherte, befristete Auswahl.
self.addEventListener('fetch', event => {
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(permissionReady.then(() => allowed() ? offlineResponse(event.request) : fetch(event.request)));
});

async function offlineResponse(request) {
  if (request.method !== 'GET') return fetch(request);
  const url = new URL(request.url);
  const navigate = request.mode === 'navigate' || request.destination === 'document';
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  // Bilder bleiben cache-first; HTML und alle anderen Dateien network-first.
  if (/\.(png|svg|ico|jpg|jpeg|webp)$/i.test(url.pathname) && cached) return cached;
  try {
    const response = await fetch(request);
    if (response.status === 200 && !url.pathname.endsWith('/env.js')) await store(cache, request, response.clone());
    return response;
  } catch (error) {
    if (cached && allowed()) return cached;
    if (navigate && allowed()) {
      const pathWithIndex = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
      const index = await cache.match(pathWithIndex);
      if (index) return index;
      // Saubere Adressen der Rechtstexte (/impressum, /datenschutz …) → gecachte .html-Datei
      const clean = url.pathname.replace(/\/$/, '');
      const legal = await cache.match(clean === '/impressum' ? '/imprint.html' : clean + '.html');
      if (legal) return legal;
      const parent = url.pathname.match(/^(.*\/)[^/]+\/?$/);
      if (parent) { const entry = await cache.match(parent[1]); if (entry) return entry; }
      const home = await cache.match('/index.html');
      if (home) return home;
    }
    throw error;
  }
}
