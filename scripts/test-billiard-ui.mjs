// Billard im Browser: lokale Partie (Maus + Touch), Fouls, Spielende, Revanche und eine Online-Partie in zwei Fenstern.
//   npm run serve (Port 3000) · einmalig: npm i --no-save @electric-sql/pglite
//   node scripts/test-billiard-ui.mjs [http://127.0.0.1:3000] [--shots]      PW_CHANNEL=chrome nutzt das installierte Chrome.
// Der Server ist nachgebaut: Die RPC-Aufrufe laufen gegen supabase/schema/84_billiard.sql in PGlite (echte SQL-Logik),
// die echte Datenbank bleibt unberührt. Realtime ist im Test aus → der Abgleich läuft über billiard_sync.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { setupBilliardDb } from './billiard-db.mjs';

const base = (process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3000').replace(/\/$/, '');
const shots = process.argv.includes('--shots');
const OUT = 'test-artifacts/billiard';
if (shots) mkdirSync(OUT, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, m) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m); } };
const shot = async (s, name) => { if (shots) await s.page.screenshot({ path: `${OUT}/${name}.png` }); };

const db = await setupBilliardDb();
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const offline = new Set(), dropAfterShoot = new Set();
const presence = new Map(), invites = [];   // Ersatz für social_*: wer ist in welcher Lobby, gesendete Einladungen

// ── Nachgebauter Server ──────────────────────────────────────────────────
function rpcHandler(id) {
  return async route => {
    const req = route.request(), url = new URL(req.url());
    const m = url.pathname.match(/\/rest\/v1\/rpc\/((?:billiard_[a-z]+)|social_presence_heartbeat|social_friends_get|social_invite_send)$/);
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (!m) return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: JSON.stringify({ message: 'Im Test nicht nachgebaut' }) });
    if (offline.has(id)) return route.abort('internetdisconnected');
    const args = JSON.parse(req.postData() || '{}'), keys = Object.keys(args);
    if (!keys.every(k => /^p_[a-z_]+$/.test(k))) return route.fulfill({ status: 400, headers: cors, body: '{}' });
    const vals = keys.map(k => (args[k] === null ? null : typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
    const reply = (b, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (m[1] === 'social_presence_heartbeat') { presence.set(args.p_username, { status: args.p_status, game: args.p_game_id, lobby: args.p_lobby_id }); return reply(null); }
    if (m[1] === 'social_friends_get') return reply([{ user_id: '00000000-0000-4000-8000-0000000000b1', username: 'ben', display_name: 'Ben', avatar: '', relationship: 'accepted', presence: { status: 'ONLINE' } }]);
    if (m[1] === 'social_invite_send') {   // Regel aus social_invite_send (05_social.sql): Absender muss in genau dieser Lobby gemeldet sein
      const p = presence.get(args.p_username) || {};
      if (!['IN_LOBBY', 'IN_GAME'].includes(p.status) || p.game !== args.p_game_id || p.lobby !== (args.p_lobby_id || '')) return reply({ code: 'P0001', message: 'lobby no longer exists' }, 400);
      invites.push(args); return reply('00000000-0000-4000-8000-0000000000c1');
    }
    try {
      const r = (await db.query(`select public.${m[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, vals)).rows[0].r;
      if (m[1] === 'billiard_shoot' && dropAfterShoot.has(id)) { dropAfterShoot.delete(id); offline.add(id); }
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(r ?? null) });
    } catch (e) {
      return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) });
    }
  };
}
async function open(id, vp, who, path = '/games/billiard/') {
  const touch = !!vp.touch;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  await ctx.addInitScript(acc => {
    try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {}
    if (!acc) return;
    let real;   // Konto „angemeldet“ (Server-Login wird im Test nicht gebraucht; Billard prüft Name + Code selbst)
    Object.defineProperty(window, 'SpioniroAccount', { configurable: true, get() { return real; }, set(v) {
      real = v; if (!v) return;
      v.isLoggedIn = () => true; v.getUsername = () => acc.u; v.getCode = () => acc.c; v.getDisplayName = () => acc.d;
    } });
  }, who);
  await ctx.route(/api\.spioniro\.de/, rpcHandler(id));
  try { await ctx.routeWebSocket(/api\.spioniro\.de/, ws => ws.close()); } catch (_) {}
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__billiard, null, { timeout: 20000 });
  return { id, ctx, page, errors, cdp: touch ? await ctx.newCDPSession(page) : null };
}

// ── Hilfen ───────────────────────────────────────────────────────────────
const state = s => s.page.evaluate(() => JSON.parse(JSON.stringify(window.__billiard.state)));
const until = (s, expr, timeout = 30000) => s.page.waitForFunction(e => { const b = window.__billiard; if (!b || b.anim || !b.state) return false; return new Function('s', 'b', 'return ' + e)(b.state, b); }, expr, { timeout });
const client = (s, x, y) => s.page.evaluate(([x, y]) => window.__billiard.toClient(x, y), [x, y]);
const text = (s, sel) => s.page.locator(sel).innerText();
async function drag(s, from, to) {   // Tischkoordinaten; Maus oder echte Touch-Eingabe (CDP)
  const a = await client(s, from[0], from[1]), b = await client(s, to[0], to[1]);
  if (s.cdp) {
    await s.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
    for (let i = 1; i <= 6; i++) await s.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (b.x - a.x) * i / 6, y: a.y + (b.y - a.y) * i / 6 }] });
    await s.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await s.page.mouse.move(a.x, a.y); await s.page.mouse.down();
    await s.page.mouse.move(b.x, b.y, { steps: 6 }); await s.page.mouse.up();
  }
}
const aimAt = async (s, x, y) => { const b = await s.page.evaluate(() => { const p = window.__billiard.place, c = window.__billiard.state.balls[0]; return p ? [p.x, p.y] : c; }); const d = Math.hypot(x - b[0], y - b[1]); await drag(s, [b[0] + (x - b[0]) * 0.6 + (d < 80 ? 0 : 0), b[1] + (y - b[1]) * 0.6], [x, y]); };
async function fire(s, pct) { await s.page.locator('#power').fill(String(pct)); if (s.cdp) await s.page.tap('#btnShoot'); else await s.page.click('#btnShoot'); }
const aimDir = s => s.page.evaluate(() => window.__billiard.aim);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.dx * b.dx + a.dy * b.dy)));
function layout(over) {   // kontrollierter Tisch: Weiße links, Kugeln rechts
  const balls = Array(16).fill(null);
  balls[0] = [200, 250];
  [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15].forEach((id, i) => { balls[id] = [620 + (i % 4) * 70, 120 + Math.floor(i / 4) * 80]; });
  balls[8] = [900, 420];
  return Object.assign({ phase: 'playing', balls, turn: 0, groups: ['solids', 'stripes'], ballInHand: false, isBreak: false, shotNo: 20,
    winner: null, last: null, breaker: 0, round: 1, pending: null, lastShot: null, rematch: [false, false] }, over);
}
function nearEnd(over) {   // Volle abgeräumt, die 8 liegt vor der Ecke oben rechts, Weiße in Linie
  const s = layout(over);
  for (const i of [1, 2, 3, 4, 5, 6, 7]) s.balls[i] = null;
  s.balls[8] = [930, 70]; s.balls[0] = [840, 160];
  return s;
}

try {
  // ═══ 1. Lokal (Desktop, Maus) ════════════════════════════════════════
  console.log('Lokal – Desktop mit Maus');
  const L = await open('L', { width: 1280, height: 800 }, null);
  ok(await L.page.locator('#smCreate').isVisible() && await L.page.locator('#smLocal').isVisible() && await L.page.locator('#smCode').isVisible(), 'Startmenü wie bei den anderen Spielen: Lobby erstellen, Lokal spielen, Lobby-Code');
  // erst messen, wenn die Einblend-Animation der Startkarte (smIn, skaliert) fertig ist
  await L.page.waitForFunction(() => { const c = document.querySelector('.sm-card'); return c && c.getAnimations().every(a => a.playState === 'finished'); }, null, { timeout: 5000 }).catch(() => {});
  { const a = await L.page.locator('#smLocal').boundingBox(), b = await L.page.locator('#smCreate').boundingBox();
    ok(a.y + a.height <= b.y && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1, '„Lokal spielen“ steht über „Lobby erstellen“ und ist genauso groß'); }
  await L.page.click('#smLocal');
  ok(await L.page.locator('#localSetup [data-sw="0"]').getAttribute('aria-checked') === 'true' && await L.page.locator('#localSetup [data-sw="1"]').getAttribute('aria-checked') === 'true' && !(await L.page.locator('#localSetup input').count()), 'Lokal: keine Namen, zwei Schalter (beide an)');
  await L.page.click('#localSetup [data-r="start"]');
  await until(L, "s.phase === 'playing' && s.isBreak");
  ok((await L.page.locator('#pl0.is-turn').count()) === 1 && /Spieler 1/.test(await text(L, '#pl0')), 'Spieler 1 ist markiert');
  ok(await L.page.locator('#msg[data-kind="hint"]').isVisible() && /Anstoß/.test(await text(L, '#msg')), 'Hinweis-Banner (gelb) zum Anstoß');
  ok((await text(L, '#pl0 .bl-turn-tag')) === 'Anstoß', 'Schild am Kasten: Anstoß (Weiße darf gesetzt werden)');
  ok(await L.page.evaluate(() => getComputedStyle(document.getElementById('msg')).position === 'fixed'), 'Banner sitzt in der Kopfzeile und schiebt nichts');
  const box0 = await L.page.locator('#table').boundingBox();
  ok(!(await L.page.locator('#rotL, #rotR').count()), 'keine Drehknöpfe mehr');
  ok((await L.page.locator('#pl0 .bl-pballs svg').count()) === 0, 'Gruppen anfangs offen (keine Kugeln in der Leiste)');
  await shot(L, 'lokal-anstoss');
  await aimAt(L, 600, 120);
  const want = (() => { const dx = 600 - 200, dy = 120 - 250, l = Math.hypot(dx, dy); return { dx: dx / l, dy: dy / l }; })();
  ok(angle(await aimDir(L), want) < 0.02, 'Zielen mit der Maus: Richtung folgt dem Zeiger');
  // Weiße hinter der Linie verschieben, vor der Linie gesperrt
  await drag(L, [200, 250], [150, 330]);
  let p = await L.page.evaluate(() => window.__billiard.place);
  ok(Math.abs(p.x - 150) < 1.5 && Math.abs(p.y - 330) < 1.5 && p.ok, 'Weiße per Maus platziert');
  await drag(L, [150, 330], [500, 330]);
  p = await L.page.evaluate(() => window.__billiard.place);
  ok(p.x <= 250 + 1e-9, 'Anstoß: Weiße bleibt hinter der Kopflinie');
  // Foul: keine Kugel getroffen
  await aimAt(L, p.x, 30);
  await fire(L, 20);
  await until(L, 's.shotNo === 1');
  let s = await state(L);
  ok(s.last.code === 'no_hit' && s.turn === 1 && s.ballInHand, 'Foul „keine Kugel getroffen“ → Ben am Zug mit Ball in der Hand');
  ok(await L.page.locator('#msg[data-kind="foul"]').isVisible() && (await text(L, '#msg span')) === 'Nichts getroffen' && /Spieler 2 darf die Weiße setzen/.test(await text(L, '#msg small')), 'Foul-Banner (rot): Grund und wer die Weiße setzt');
  ok((await text(L, '#pl0 .bl-turn-tag.is-foul')) === 'Foul' && (await text(L, '#pl1 .bl-turn-tag.is-hand')) === 'Weiße setzen', 'Kästen: Spieler 1 „Foul“, Spieler 2 „Weiße setzen“');
  const box1 = await L.page.locator('#table').boundingBox(), ban = await L.page.locator('#msg').boundingBox();
  ok(ban.y + ban.height <= box1.y - 4, 'Foul-Banner bedeckt den Tisch nicht (Desktop)');
  ok(Math.abs(box0.y - box1.y) < 0.5 && Math.abs(box0.height - box1.height) < 0.5 && Math.abs(box0.width - box1.width) < 0.5, 'Tisch bleibt an derselben Stelle, wenn Banner kommt');
  ok((await L.page.locator('#pl1.is-turn').count()) === 1, 'Spieler 2 ist markiert');
  await shot(L, 'lokal-foul');
  // Foul: Weiße versenkt (Ben legt sie vor die Ecktasche)
  const pl = await L.page.evaluate(() => window.__billiard.place);
  await drag(L, [pl.x, pl.y], [70, 430]);
  await aimAt(L, 0, 500);
  await fire(L, 35);
  await until(L, 's.shotNo === 2');
  s = await state(L);
  ok(s.last.code === 'scratch' && s.balls[0] === null && s.turn === 0 && s.ballInHand, 'Foul „Weiße versenkt“ → Anna darf platzieren');
  ok(await L.page.evaluate(() => !!window.__billiard.place && window.__billiard.place.ok), 'Vorschlag für die Weiße liegt frei');
  ok(!(await L.page.locator('#btnShoot').isDisabled()), 'Stoßen wieder möglich');
  // Tastatur: ← → zielen, Leertaste stößt nicht während der Animation doppelt
  const before = await aimDir(L);
  await L.page.locator('#table').focus().catch(() => {});
  await L.page.keyboard.press('ArrowRight');
  ok(angle(before, await aimDir(L)) > 0.001, 'Tastatur dreht das Ziel');
  // Spielende: Acht korrekt versenkt → Sieg, dann Revanche
  ok(await L.page.evaluate(st => window.__billiard.loadLocal(st), nearEnd({ turn: 0 })), 'Stand vor dem Spielende geladen');
  await aimAt(L, 930, 70); await fire(L, 40);
  await until(L, "s.phase === 'over'");
  s = await state(L);
  ok(s.winner === 0 && s.last.code === 'eight_win', 'Acht nach abgeräumter Gruppe → Anna gewinnt');
  await L.page.locator('#endOverlay').waitFor({ state: 'visible', timeout: 5000 });
  ok((await text(L, '#endTitle')) === 'Spieler 1 gewinnt!' && /versenkt die 8/.test(await text(L, '#endText')), 'Ende: Sieger und Grund');
  await shot(L, 'lokal-ende');
  await L.page.click('#endRematch');
  await until(L, "s.phase === 'playing' && s.round === 2");
  s = await state(L);
  ok(s.breaker === 1 && s.turn === 1 && s.isBreak && s.balls.filter(Boolean).length === 16, 'Revanche: neues Dreieck, Ben stößt an');
  ok(await L.page.locator('#endOverlay').isHidden(), 'Ende-Fenster geschlossen');
  // Acht vor der eigenen Gruppe → Niederlage
  const early = nearEnd({ turn: 0, round: 2, breaker: 1 }); early.balls[3] = [300, 400];
  await L.page.evaluate(st => window.__billiard.loadLocal(st), early);
  await aimAt(L, 930, 70); await fire(L, 40);
  await until(L, "s.phase === 'over'");
  s = await state(L);
  ok(s.winner === 1 && s.last.code === 'eight_foul' && /mit Foul – Spieler 2 gewinnt/.test(await text(L, '#endText')), 'Acht vor der eigenen Gruppe (zuerst getroffen = Foul) → Spieler 2 gewinnt');
  await L.page.click('#endMenu');
  ok(await L.page.locator('#menu').isVisible(), 'Zum Menü');
  // Einstellungen aus: keine Laufrichtung, fremde Kugel zuerst ist kein Foul
  await L.page.click('#smLocal');
  await L.page.click('#localSetup [data-sw="0"]'); await L.page.click('#localSetup [data-sw="1"]');
  await L.page.click('#localSetup [data-r="start"]');
  await until(L, "s.phase === 'playing'");
  ok(await L.page.evaluate(() => { const o = window.__billiard.opts; return o.guide === false && o.firstHit === false; }), 'Einstellungen übernommen (Laufrichtung aus, Regel aus)');
  await L.page.evaluate(st => window.__billiard.loadLocal(st), layout({ turn: 0, opts: { guide: false, firstHit: false } }));
  await aimAt(L, 620, 280);   // Kugel 10 (Halbe), frei erreichbar; Spieler 1 hat Volle
  await fire(L, 45);
  await until(L, 's.shotNo === 21');
  s = await state(L);
  ok(s.last.first === 10 && s.last.code !== 'wrong_first' && !(s.last.foul && s.last.code === 'wrong_first'), 'Regel aus: Halbe zuerst getroffen ohne Foul (' + s.last.code + ')');
  await L.page.click('#backLink'); await L.page.locator('.c-confirm [data-ok]').click();
  await L.page.click('#smLocal');
  ok(await L.page.locator('#localSetup [data-sw="0"]').getAttribute('aria-checked') === 'false' && await L.page.locator('#localSetup [data-sw="1"]').getAttribute('aria-checked') === 'false', 'Einstellungen bleiben gespeichert');
  await L.page.click('#localSetup [data-sw="0"]'); await L.page.click('#localSetup [data-sw="1"]');
  await L.page.click('#menu .sm-back');
  ok(await L.page.locator('#smCreate').isVisible(), 'Zurück zur Startkarte');
  ok(L.errors.length === 0, 'keine Browserfehler (lokal) ' + L.errors.join(' | '));
  await L.ctx.close();

  // ═══ 2. Lokal (Handy, Touch) ═════════════════════════════════════════
  console.log('Lokal – Handy mit Touch');
  const T = await open('T', { width: 390, height: 844, touch: true }, null);
  await T.page.tap('#smLocal'); await T.page.tap('#localSetup [data-r="start"]');
  await until(T, "s.phase === 'playing'");
  ok(await T.page.evaluate(() => window.innerHeight >= document.documentElement.scrollHeight - 1), 'Handy: kein Scrollen nötig');
  const box = await T.page.locator('#table').boundingBox(), sb = await T.page.locator('#btnShoot').boundingBox(), pw = await T.page.locator('#power').boundingBox();
  ok(box.height > box.width && sb.y + sb.height <= 844 && pw.y + pw.height <= 844, 'Tisch im Hochformat, Stoßen und Stärke im Bild');
  const tl = await client(T, 0, 0), br = await client(T, 1000, 500);
  ok(tl.y > br.y && tl.x >= box.x && br.x <= box.x + box.width && tl.y <= box.y + box.height, 'ganzer Tisch sichtbar, Anstoßseite unten');
  await shot(T, 'handy-anstoss');
  await drag(T, [200, 250], [140, 160]);
  p = await T.page.evaluate(() => window.__billiard.place);
  ok(Math.abs(p.x - 140) < 2 && Math.abs(p.y - 160) < 2, 'Touch: Weiße verschoben (gedrehter Tisch richtig umgerechnet)');
  await aimAt(T, 700, 300);
  const wT = (() => { const dx = 700 - p.x, dy = 300 - p.y, l = Math.hypot(dx, dy); return { dx: dx / l, dy: dy / l }; })();
  ok(angle(await aimDir(T), wT) < 0.02, 'Touch: Zielen folgt dem Finger');
  await fire(T, 90);
  await until(T, 's.shotNo === 1');
  ok(true, 'Touch: Stoß ausgeführt');
  ok(T.errors.length === 0, 'keine Browserfehler (Touch) ' + T.errors.join(' | '));
  await shot(T, 'handy-nach-anstoss');
  await T.ctx.close();

  // ═══ 3. Online: zwei Fenster ═════════════════════════════════════════
  console.log('Online – Anna (Desktop) und Ben (Handy, Touch)');
  const A = await open('A', { width: 1280, height: 800 }, { u: 'anna', c: 'ABCD', d: 'Anna' });
  await A.page.click('#smCreate');
  await A.page.locator('#lobby').waitFor({ state: 'visible', timeout: 15000 });
  const code = (await text(A, '#lobby [data-r="code"]')).trim();
  ok(/^[A-Z2-9]{6}$/.test(code), 'Raum erstellt, Code ' + code);
  ok((await text(A, '#lobby [data-r="count"]')) === '1/2' && await A.page.locator('#lobby [data-r="start"]').isDisabled(), 'Lobby (gemeinsame Oberfläche): 1/2 Spieler, Start erst zu zweit');
  ok(await A.page.locator('#lobby [data-r="invite"]').isVisible(), 'Einladen-Knopf wie bei den anderen Spielen');
  await A.page.waitForFunction(() => { const c = window.SpioniroSocial && window.SpioniroSocial.getGameContext(); return !!c && c.gameId === 'billiard' && c.status === 'IN_LOBBY'; }, null, { timeout: 8000 });
  ok(await A.page.evaluate(code => { const c = window.SpioniroSocial.getGameContext(); return c.lobbyId === code && c.joinUrl === '/games/billiard/?join=' + code && c.capacity === 2; }, code), 'Lobby ist als „Billard“ für Einladungen gemeldet (Code und Link stimmen)');
  await A.page.click('#lobby [data-r="invite"]');
  await A.page.locator('.overlay:not(.hidden) .invite-sheet [data-invite-user]').first().waitFor({ timeout: 8000 });
  ok(/Ben/.test(await text(A, '.overlay:not(.hidden) .invite-sheet [data-i="on"]')), 'Einladen-Fenster listet die Freunde');
  await A.page.click('.overlay:not(.hidden) .invite-sheet [data-invite-user]');
  await A.page.waitForFunction(() => /Gesendet/.test(document.querySelector('.overlay:not(.hidden) .invite-sheet [data-invite-user]').textContent), null, { timeout: 8000 });
  ok(invites.length === 1 && invites[0].p_game_id === 'billiard' && invites[0].p_lobby_id === code && invites[0].p_join_url === '/games/billiard/?join=' + code, 'Einladung gesendet: Spiel „billiard“, Raumcode und Link stimmen, Server hätte sie angenommen');
  await A.page.click('.overlay:not(.hidden) .invite-sheet [data-i="close"]');
  await A.page.click('#lobby [data-sw="0"]');
  await A.page.waitForFunction(() => document.querySelector('#lobby [data-sw="0"]').getAttribute('aria-checked') === 'false', null, { timeout: 8000 });
  await shot(A, 'online-raum');
  const B = await open('B', { width: 390, height: 844, touch: true }, { u: 'ben', c: 'BBBB', d: 'Ben' }, '/games/billiard/?join=' + code);
  await B.page.locator('#lobby').waitFor({ state: 'visible', timeout: 15000 });
  ok(/Warte, bis Anna/.test(await text(B, '#lobby [data-r="hint"]')), 'Ben (per Einladungslink) wartet auf den Start');
  await A.page.waitForFunction(() => !document.querySelector('#lobby [data-r="start"]').disabled, null, { timeout: 10000 });
  ok(/Ben/.test(await text(A, '#lobby [data-r="players"]')) && (await text(A, '#lobby [data-r="count"]')) === '2/2', 'Anna sieht Ben im Raum (2/2)');
  await B.page.waitForFunction(() => document.querySelector('#lobby [data-sw="0"]').getAttribute('aria-checked') === 'false', null, { timeout: 10000 });
  ok(await B.page.locator('#lobby [data-sw="0"]').isDisabled() && await B.page.locator('#lobby [data-sw="1"]').getAttribute('aria-checked') === 'true', 'Ben sieht Annas Einstellungen (nur lesen)');
  ok(await B.page.locator('#lobby [data-r="start"]').isHidden(), 'Nur der Host sieht „Partie starten“');
  await A.page.click('#lobby [data-r="start"]');
  for (const X of [A, B]) await until(X, "s.phase === 'playing' && s.isBreak");
  ok(await A.page.evaluate(() => window.__billiard.seat) === 0 && await B.page.evaluate(() => window.__billiard.seat) === 1, 'Plätze: Anna 0, Ben 1');
  ok((await text(A, '#pl0 .bl-turn-tag')) === 'Anstoß' && (await text(B, '#pl0 .bl-turn-tag')) === 'Anstoß', 'Schild „Anstoß“ auf beiden Geräten');
  ok(await A.page.locator('#msg[data-kind="hint"]').isVisible() && !(await B.page.locator('#msg').isVisible()), 'Anstoß-Hinweis nur bei dem, der dran ist');
  ok(await B.page.evaluate(() => window.__billiard.opts.guide === false), 'Einstellung „Laufrichtung aus“ gilt in der Partie');
  ok((await A.page.locator('#pl0 .av svg').count()) === 1, 'Spielerleiste zeigt Annas Profilbild');
  ok(await B.page.locator('#btnShoot').isDisabled(), 'Ben kann nicht stoßen, solange Anna dran ist');
  const forbidden = await B.page.evaluate(async () => { try { await window.BilliardNet.shoot(window.__billiard.room, 0, { dx: 1, dy: 0, power: 0.5, cx: 200, cy: 250 }); return 'angenommen'; } catch (e) { return e.message; } });
  ok(/nicht am Zug/.test(forbidden), 'Server lehnt Stoß außer der Reihe ab');
  await shot(B, 'online-handy-anstoss');
  // Anstoß
  await fire(A, 100);
  for (const X of [A, B]) await until(X, 's.shotNo === 1 && !s.pending');
  let sa = await state(A), sb2 = await state(B);
  ok(JSON.stringify(sa) === JSON.stringify(sb2), 'nach dem Anstoß: Spielstand auf beiden Geräten gleich');
  const twice = await A.page.evaluate(async () => { try { await window.BilliardNet.shoot(window.__billiard.room, 0, { dx: 1, dy: 0, power: 0.5 }); return 'angenommen'; } catch (e) { return e.message; } });
  ok(/schon gespielt|nicht am Zug|rollen/.test(twice), 'derselbe Zug kann nicht zweimal gestoßen werden');
  // ein paar Züge im Wechsel (wer dran ist, zielt auf eine Kugel)
  for (let k = 0; k < 3; k++) {
    const cur = await state(A); if (cur.phase !== 'playing') break;
    const X = cur.turn === 0 ? A : B;
    const target = cur.balls.findIndex((b, i) => b && i && i !== 8);
    await aimAt(X, cur.balls[target][0], cur.balls[target][1]);
    await fire(X, 45);
    for (const Y of [A, B]) await until(Y, `s.shotNo === ${cur.shotNo + 1} && !s.pending`);
    ok(JSON.stringify(await state(A)) === JSON.stringify(await state(B)), `Zug ${cur.shotNo + 1} (${X.id === 'A' ? 'Anna' : 'Ben'}): gleich auf beiden Geräten → ${(await state(A)).last.code}`);
  }
  // Foul online (kontrollierter Tisch über die Test-Datenbank)
  const round = (await state(A)).round;
  const inject = async st => db.query('update public.billiard_rooms set state = $1::jsonb, version = version + 1, updated_at = now() where code = $2', [JSON.stringify(st), code]);
  await inject(layout({ turn: 0, round, shotNo: 40 }));
  for (const X of [A, B]) await until(X, 's.shotNo === 40', 15000);
  await aimAt(A, 200, 30); await fire(A, 20);
  for (const X of [A, B]) await until(X, 's.shotNo === 41 && !s.pending');
  s = await state(B);
  ok(s.last.code === 'no_hit' && s.turn === 1 && s.ballInHand, 'Online-Foul: Ben bekommt Ball in der Hand');
  ok(await B.page.locator('#msg[data-kind="foul"]').isVisible() && (await text(B, '#msg span')) === 'Nichts getroffen' && /Ben darf die Weiße setzen/.test(await text(B, '#msg small')), 'Ben sieht Foul und Grund des Wechsels');
  { const ban = await B.page.locator('#msg').boundingBox(), tb = await B.page.locator('#table').boundingBox(), h = await B.page.locator('.bl-hud').boundingBox();
    ok(ban.y + ban.height <= h.y && ban.y + ban.height <= tb.y - 4 && ban.x >= 56 && ban.x + ban.width <= 390 - 100, 'Handy: Foul-Banner liegt in der Kopfzeile, ohne Tisch, Kästen, Zurück- und Freunde-Knopf zu berühren'); }
  ok((await text(B, '#pl1 .bl-turn-tag.is-hand')) === 'Weiße setzen' && (await text(A, '#pl0 .bl-turn-tag.is-foul')) === 'Foul', 'Schilder: Ben „Weiße setzen“, Anna „Foul“');
  ok(await B.page.evaluate(() => !!window.__billiard.place), 'Ben darf die Weiße platzieren');
  const bp = await B.page.evaluate(() => window.__billiard.place);
  await drag(B, [bp.x, bp.y], [400, 420]);
  ok(await B.page.evaluate(() => { const p = window.__billiard.place; return Math.abs(p.x - 400) < 2 && Math.abs(p.y - 420) < 2 && p.ok; }), 'Ben legt die Weiße per Touch');
  await shot(B, 'online-handy-ball-in-hand');
  await aimAt(B, 620 + 70, 120);   // Kugel 10 (Halbe)
  await fire(B, 45);
  for (const X of [A, B]) await until(X, 's.shotNo === 42 && !s.pending');
  sa = await state(A);
  const bw = await B.page.evaluate(() => window.__billiard.state.lastShot.before[0]);
  ok(Math.abs(sa.lastShot.before[0][0] - 400) < 2 && Math.abs(sa.lastShot.before[0][1] - 420) < 2 && JSON.stringify(bw) === JSON.stringify(sa.lastShot.before[0]), 'Server übernimmt Bens Platz für die Weiße');
  ok(JSON.stringify(sa) === JSON.stringify(await state(B)), 'nach Ball in der Hand: gleich auf beiden Geräten');

  // Verbindungsabbruch des Schützen direkt nach dem Stoß → Gegner meldet das Ergebnis, Anzeige „nicht verbunden“
  await inject(layout({ turn: 0, round, shotNo: 50 }));
  for (const X of [A, B]) await until(X, 's.shotNo === 50', 15000);
  dropAfterShoot.add('A');
  await aimAt(A, 620, 120); await fire(A, 40);
  await until(B, 's.shotNo === 51 && !s.pending', 30000);
  ok(true, 'Ben hat das Ergebnis gemeldet, obwohl Anna weg ist');
  await A.page.locator('#connBanner:not([hidden])').waitFor({ timeout: 15000 });
  ok(/Verbindung unterbrochen/.test(await text(A, '#connBanner')), 'Anna sieht „Verbindung unterbrochen“');
  await B.page.waitForFunction(() => /nicht verbunden/.test(document.getElementById('connBanner').textContent) && !document.getElementById('connBanner').hidden, null, { timeout: 30000 });
  ok(true, 'Ben sieht „Anna ist nicht verbunden“');
  await shot(B, 'online-handy-getrennt');
  offline.delete('A');
  await until(A, 's.shotNo === 51 && !s.pending', 20000);
  await A.page.waitForFunction(() => document.getElementById('connBanner').hidden, null, { timeout: 15000 });
  await B.page.waitForFunction(() => document.getElementById('connBanner').hidden, null, { timeout: 15000 });
  ok(JSON.stringify(await state(A)) === JSON.stringify(await state(B)), 'nach der Rückkehr: Anna wieder synchron, Hinweise weg');
  // Neu laden → Wiedereinstieg über die gespeicherte Sitzung
  await B.page.reload({ waitUntil: 'domcontentloaded' });
  await B.page.waitForFunction(() => window.__billiard && window.__billiard.mode === 'online', null, { timeout: 15000 });
  await until(B, 's.shotNo === 51');
  ok(await B.page.evaluate(() => window.__billiard.seat) === 1 && JSON.stringify(await state(A)) === JSON.stringify(await state(B)), 'Ben lädt neu und ist sofort zurück in der Partie');
  // anderes Gerät, gleiches Konto, ohne gespeicherte Sitzung: Code eingeben
  const C = await open('C', { width: 1024, height: 700 }, { u: 'ben', c: 'BBBB', d: 'Ben' });
  await C.page.fill('#smCode', code.toLowerCase()); await C.page.click('#smJoin');
  await until(C, 's.shotNo === 51', 15000);
  ok(await C.page.evaluate(() => window.__billiard.seat) === 1, 'Ben kommt per Code von einem anderen Gerät auf seinen Platz zurück');
  await C.ctx.close();

  // Spielende + Revanche online
  await inject(nearEnd({ turn: 0, round, shotNo: 60, breaker: 0 }));
  for (const X of [A, B]) await until(X, 's.shotNo === 60', 15000);
  await aimAt(A, 930, 70); await fire(A, 40);
  for (const X of [A, B]) await until(X, "s.phase === 'over'");
  for (const X of [A, B]) await X.page.locator('#endOverlay').waitFor({ state: 'visible', timeout: 5000 });
  ok((await text(A, '#endTitle')) === 'Du hast gewonnen!' && (await text(B, '#endTitle')) === 'Anna gewinnt!', 'Ende: „Du hast gewonnen!“ / „Anna gewinnt!“');
  ok(/Anna versenkt die 8 und gewinnt/.test(await text(B, '#endText')), 'Ben sieht, warum die Partie endet');
  ok((await A.page.locator('#endVs .gdf-side.win .gdf-av .av svg').count()) === 1 && (await A.page.locator('#endVs .gdf-side.win [data-profile-id]').count()) > 0, 'Endstand: Annas echtes Profilbild springt mit Krone (Profil anklickbar)');
  ok((await B.page.locator('#endVs .gdf-side.lose .gdf-tear').count()) === 3, 'Verlierer weint');
  await shot(A, 'online-ende'); await shot(B, 'online-handy-ende');
  await A.page.click('#endRematch');
  await A.page.waitForFunction(() => /Warte auf Ben/.test(document.getElementById('endRematch').textContent), null, { timeout: 10000 });
  await B.page.waitForFunction(() => /möchte eine Revanche/.test(document.getElementById('endNote').textContent), null, { timeout: 10000 });
  ok((await text(B, '#endRematch')) === 'Revanche annehmen', 'Ben sieht die Revanche-Anfrage');
  await B.page.tap('#endRematch');
  for (const X of [A, B]) await until(X, `s.phase === 'playing' && s.round === ${round + 1}`);
  s = await state(B);
  ok(s.breaker === 1 && s.turn === 1 && s.isBreak && (await text(B, '#pl1 .bl-turn-tag')) === 'Anstoß', 'Revanche läuft, Ben stößt an');
  ok(await A.page.locator('#endOverlay').isHidden() && await B.page.locator('#endOverlay').isHidden(), 'Ende-Fenster auf beiden Geräten zu');
  // Aufgeben
  await B.page.tap('#backLink');
  await B.page.locator('.c-confirm [data-ok]').tap();
  await until(A, "s.phase === 'over' && s.last && s.last.code === 'left'", 15000);
  ok((await text(A, '#endTitle')) === 'Du hast gewonnen!' && /Ben hat die Partie verlassen/.test(await text(A, '#endText')), 'Ben gibt auf → Anna gewinnt');
  ok(await A.page.locator('#endRematch').isDisabled(), 'ohne Mitspieler keine Revanche');
  ok(A.errors.length === 0 && B.errors.length === 0, 'keine Browserfehler (online) ' + [...A.errors, ...B.errors].join(' | '));
  await A.ctx.close(); await B.ctx.close();
} catch (e) {
  failures++; console.error(e);
} finally {
  await browser.close();
}
console.log(failures ? `Billard-UI: ${failures} von ${checks} Prüfungen fehlgeschlagen.` : `Billard-UI: ${checks} Prüfungen bestanden.`);
process.exit(failures ? 1 : 0);
