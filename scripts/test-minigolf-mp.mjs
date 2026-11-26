/**
 * Browser-Ende-zu-Ende-Test Minigolf-Mehrspieler mit 6 echten Spielinstanzen – ohne echtes Supabase.
 *
 *   node scripts/serve-local.mjs 3000 &
 *   node scripts/test-minigolf-mp.mjs http://127.0.0.1:3000 [--players 6] [--holes 2]
 *
 * supabase-js wird per Netzwerk-Abfang durch einen kleinen Realtime-Ersatz ersetzt (Presence + Broadcast), dessen
 * Nachrichten über diesen Node-Prozess laufen. Dort werden gezielt Störungen eingespeist:
 *   • Paketverlust, doppelte Zustellung, schwankende Latenz (→ vertauschte Reihenfolge),
 *   • Verbindungsabbruch eines Spielers (Kanal-Fehler, Presence weg, später Wiederverbindung),
 *   • Neuladen mitten in der Bahn und nach dem Einlochen,
 *   • Host im Hintergrund-Tab (requestAnimationFrame steht still).
 * Alle Spieler spielen mit dem eingebauten Löser (echte Physik, echte Schläge). Geprüft wird am Ende, dass alle
 * denselben verbindlichen Spielstand sehen und kein gültiger Fortschritt verloren ging.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { createRelay } from './lib/mock-realtime.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const base = (process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:3000').replace(/\/$/, '');
const N = Number(arg('--players', 6)), HOLES = Number(arg('--holes', 2));
const out = 'test-artifacts/minigolf-mp';
mkdirSync(out, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T0 = Date.now(), ts = () => ((Date.now() - T0) / 1000).toFixed(1) + 's';

/* ───────────── Realtime-Ersatz mit Störungen (scripts/lib/mock-realtime.mjs) ───────────── */
// --real: gegen das echte Supabase aus env.js (keine eingespeisten Störungen; Abbruch = Browser wirklich offline)
const REAL = process.argv.includes('--real');
const relay = createRelay();
const cond = relay.cond, relayStats = relay.stats, slowPresence = relay.slowPresence;
const ctxOf = new Map(), sysMsgs = [];
// echter Abbruch: Netz aus UND bestehende WebSocket-Verbindung schließen (Offline-Emulation allein trennt sie nicht)
const disconnect = p => REAL ? ctxOf.get(p).setOffline(true).then(() => p.evaluate(() => { const rt = window.__mg.rt(); if (rt) rt.disconnect(); })) : relay.disconnect(p);
const reconnect = p => REAL ? ctxOf.get(p).setOffline(false) : relay.reconnect(p);
const dropPage = p => { if (!REAL) relay.dropPage(p); };

/* ───────────── Spieler ───────────── */
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const NAMES = ['Anna', 'Ben', 'Cem', 'Dana', 'Emil', 'Fiona', 'Gül', 'Hugo'];
async function open(i) {
  // Gemischte Geräte (Emulation): Ben = Smartphone quer, Emil = Tablet, alle anderen Desktop
  const DEVICE = { 1: { kind: 'Smartphone', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }, 4: { kind: 'Tablet', viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true } }[i];
  const ctx = await browser.newContext(DEVICE ? { viewport: DEVICE.viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 560, height: 340 } });
  if (!REAL) await relay.install(ctx);
  await ctx.addInitScript(([name, color, REAL_]) => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'low' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name, color }));
      localStorage.setItem('mgLobby', JSON.stringify({ diff: 0, holes: 2, biome: 'mixed', maxStrokes: 'auto', timeLimit: 0, vis: 'private' }));
      localStorage.setItem('mpDebug', REAL_ ? '1' : '0');
    } catch (_) {}
  }, [NAMES[i], i, REAL]);
  const page = await ctx.newPage();
  const P = { i, name: NAMES[i], device: DEVICE ? DEVICE.kind : 'Desktop', ctx, page, errors: [], holes: [] };
  page.on('pageerror', e => P.errors.push(e.message));
  page.on('console', m => { if (REAL && m.type() === 'debug' && /\[mp\] golf (system|channel)/.test(m.text()) && !/SUBSCRIBED/.test(m.text())) sysMsgs.push(m.text().slice(0, 160)); });
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|AudioContext|net::ERR/i.test(m.text())) P.errors.push(m.text()); });
  ctxOf.set(page, ctx);
  page.on('domcontentloaded', () => dropPage(page));
  await page.goto(base + '/games/minigolf/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg, null, { timeout: 60000 });
  return P;
}
const evalSafe = (P, fn, a) => P.page.evaluate(fn, a).catch(() => null);
/** Ein Schlag nach dem Löser (wie test-minigolf-ui.mjs). */
const autoShot = P => P.page.evaluate(async () => {
  const V = await import('/games/minigolf/js/course/validate.js');
  const { DIFFS } = await import('/games/minigolf/js/core/const.js');
  const G = window.__mg.G;
  if (!G || !G.ball || !window.__mg.canShoot()) return null;
  const sol = V.solveCourse(G.C, DIFFS[G.info.diff], { start: G.ball, t0: window.__mg.gameTime() + 0.05, limit: 6, maxSims: 900 });
  if (sol.ok) { const s = sol.line[0]; window.__mg.shootV(s.dx, s.dz, s.v); return true; }
  const fr = G.C.frame(G.ball.s + 3); window.__mg.shootV(fr.x - G.ball.x, fr.z - G.ball.z, 5); return false;
}).catch(() => null);
const view = P => evalSafe(P, () => { const m = window.__mg; if (!m || !m.S || !m.G) return null; const me = m.S.P[m.net.id]; return { ph: m.S.ph, hole: m.S.hole, gh: m.G.hole, done: !!m.G.done, strokes: m.G.strokes, can: m.canShoot(), rest: !m.G.ball || m.G.ball.rest || m.G.ball.holed, holed: !!(m.G.ball && m.G.ball.holed) || (!!me && me.why === 'holed'), ball: m.G.ball ? [m.G.ball.x, m.G.ball.y, m.G.ball.z] : null }; });
/** Spielt die Bahn h bis zum Ende; robust gegen Neuladen und Verbindungsabbrüche der eigenen Seite. */
async function playHole(P, h, hooks = {}) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < 420000) {
    if (P.pause) { await sleep(300); continue; }
    const v = await view(P);
    if (!v) { await sleep(400); continue; }
    if (v.hole > h || v.ph === 'final' || v.ph === 'holeEnd') { if (v.gh === h || last) break; }
    if (v.hole !== h || v.gh !== h || v.ph !== 'play') { await sleep(300); continue; }
    last = v;
    if (hooks.each) await hooks.each(v);
    if (v.done) break;
    if (v.can) { await autoShot(P); await sleep(350); }
    else await sleep(250);
  }
  const v = await view(P) || last;
  P.holes[h] = { strokes: v ? v.strokes : null, holed: v ? v.holed : false };
  return P.holes[h];
}

console.log(`Minigolf-Mehrspieler · ${N} Spieler · ${HOLES} Bahnen · ${base}${REAL ? ' · ECHTES Supabase' : ' · Realtime-Ersatz'}`);
const players = [];
for (let i = 0; i < N; i++) players.push(await open(i));
const [A] = players;
const dump = async why => { console.log('  DIAG ' + why); for (const P of players) console.log('   ', P.name, JSON.stringify(await evalSafe(P, () => { const m = window.__mg; return { screen: document.querySelector('#app').dataset.screen, host: m.net.isHost, conn: m.net.connected, players: m.net.players.length, ph: m.S && m.S.ph, hole: m.S && m.S.hole, info: !!(m.S && m.S.info), ep: m.S && m.S.ep, v: m.S && m.S.v, G: !!m.G, gh: m.G && m.G.hole, ball: !!(m.G && m.G.ball), ld: m.S && Object.values(m.S.P).map(p => p.ld + '/' + p.q), stats: m.net.stats, log: window.SpioniroMpDebug && window.SpioniroMpDebug.entries().slice(-6).map(e => e.k) }; }))); };
await A.page.click('#smCreate');
await A.page.waitForFunction(() => window.__mg.net.code, null, { timeout: 20000 });
const code = await A.page.evaluate(() => window.__mg.net.code);
for (const P of players.slice(1)) { await P.page.fill('#smCode', code); await P.page.click('#smJoin'); }
if (!(await A.page.waitForFunction(n => window.__mg.net.players.length === n, N, { timeout: 30000 }).then(() => true).catch(() => false))) { await dump('Lobby'); throw new Error('Lobby unvollständig'); }
ok(true, `Lobby ${code}: ${N} Spieler (${players.map(P => P.name + "=" + P.device).join(", ")}) (${ts()})`);
await Promise.all(players.map(P => P.page.waitForFunction(n => window.__mg.net.players.length === n, N, { timeout: 30000 }).catch(() => {})));
const dupIds = await Promise.all(players.map(P => P.page.evaluate(() => window.__mg.net.players.map(p => p.id))));
ok(dupIds.every(l => l.length === N && new Set(l).size === N), 'alle sehen alle Spieler, keine doppelten Einträge' + (dupIds.every(l => l.length === N && new Set(l).size === N) ? '' : ': ' + dupIds.map((l, i) => players[i].name + '=' + l.length).join(' ')));
if (process.argv.includes('--lobby-only')) { if (!dupIds.every(l => l.length === N)) await dump('Lobby'); await browser.close(); process.exit(failures ? 1 : 0); }

// Zustandsbericht alle 30 s (Fehlersuche bei hängenden Spielern)
const status = async () => { for (const P of players) { const raf = await evalSafe(P, () => Promise.race([new Promise(r => requestAnimationFrame(() => r(true))), new Promise(r => setTimeout(() => r(false), 1500))])); const vis = await evalSafe(P, () => document.visibilityState); const v = await evalSafe(P, () => { const m = window.__mg; if (!m || !m.S) return null; const G = m.G, b = G && G.ball, me = m.S.P[m.net.id]; return { id: m.net.id, host: m.net.isHost, conn: m.net.connected, ph: m.S.ph, hole: m.S.hole, ep: m.S.ep, v: m.S.v, gh: G && G.hole, done: G && G.done, str: G && G.strokes, can: m.canShoot(), ball: b ? { rest: b.rest, out: !!b.out, holed: !!b.holed, air: !!b.air, x: +b.x.toFixed(2), z: +b.z.toFixed(2), sp: +Math.hypot(b.vx, b.vz).toFixed(2) } : null, outT: G && G.outT, me: me && { cur: me.cur, done: me.done, why: me.why, q: me.q, spec: me.spec, off: me.off }, pend: m.net.stats, lag: G ? +(m.gameTime() - G.physT).toFixed(2) : null }; }); console.log('    [' + ts() + '] ' + P.name + ' raf=' + raf + ' vis=' + vis + ' ' + JSON.stringify(v)); } };
const statusTimer = process.argv.includes('--status') ? setInterval(() => { status().catch(() => {}); }, 30000) : null;
// Ab jetzt gestörtes Netz
cond.loss = 0.15; cond.dup = 0.1; cond.lat = [40, 260];
await A.page.click('#lobby [data-r="start"]');
const started = await Promise.all(players.map(P => P.page.waitForFunction(() => window.__mg.S && window.__mg.S.ph === 'play' && window.__mg.G && window.__mg.G.ball, null, { timeout: 60000 }).then(() => true).catch(() => false)));
if (!started.every(Boolean)) { await dump('Start'); throw new Error('Match startet nicht'); }
const sigs = await Promise.all(players.map(P => P.page.evaluate(() => window.__mg.G.info.sig)));
ok(sigs.every(s => s === sigs[0]), `alle spielen dieselbe Bahn (${ts()})`);

/* ── Bahn 1 mit Störungen ── */
const B = players[1], C = players[2], D = players[3];
const results = { reloadMid: null, reloadHoled: null };
const disturb = (async () => {
  // D verliert für 8 s die Verbindung
  await sleep(4000);
  console.log(`  … ${ts()} Verbindungsabbruch ${D.name} (8 s)`);
  disconnect(D.page);
  await sleep(8000);
  reconnect(D.page);
  console.log(`  … ${ts()} ${D.name} wieder verbunden`);
  // stiller Abbruch (Socket weg, Kanäle ohne Ereignis) – nur über den Wächter in net.js erkennbar
  if (!REAL && players[4]) { console.log(`  … ${ts()} stiller Abbruch ${players[4].name} (6 s)`); relay.silentDrop(players[4].page); await sleep(6000); relay.reconnect(players[4].page); }
})();
const playB = playHole(B, 0, {
  async each(v) {
    if (results.reloadMid || v.strokes < 1 || !v.rest || v.done) return;
    await sleep(1600);                                  // Ruheposition gemeldet
    const before = await view(B); if (!before || !before.rest || before.done) return;
    console.log(`  … ${ts()} ${B.name} lädt neu (Bahn läuft, ${before.strokes} Schläge)`);
    B.pause = true;
    // Presence für B verzögern: der Match-Zustand kommt so VOR der Spielerliste an (früher landete B dann in der Lobby, U11)
    slowPresence.add(B.page); setTimeout(() => slowPresence.delete(B.page), 20000);
    await B.page.reload({ waitUntil: 'domcontentloaded' });
    await B.page.waitForFunction(() => window.__mg && window.__mg.G && window.__mg.G.world && window.__mg.S && window.__mg.S.ph === 'play', null, { timeout: 90000 });
    await sleep(500);
    const after = await view(B);
    const dist = after && after.ball && before.ball ? Math.hypot(after.ball[0] - before.ball[0], after.ball[2] - before.ball[2]) : 99;
    const screen = await evalSafe(B, () => document.querySelector('#app').dataset.screen);
    results.reloadMid = { before: before.strokes, after: after && after.strokes, dist, screen };
    B.pause = false;
  },
});
const playC = (async () => {
  const r = await playHole(C, 0);
  if (!r.holed) return r;
  console.log(`  … ${ts()} ${C.name} lädt nach dem Einlochen neu`);
  await C.page.reload({ waitUntil: 'domcontentloaded' });
  await C.page.waitForFunction(() => window.__mg && window.__mg.G && window.__mg.S && window.__mg.G.hole >= 0, null, { timeout: 90000 }).catch(() => {});
  await sleep(1500);
  results.reloadHoled = await evalSafe(C, () => { const m = window.__mg; const me = m.S.P[m.net.id]; return { done: m.G.done, ball: !!m.G.ball, why: me && me.why, strokes: m.G.strokes, hostSc: me && me.sc[0], screen: document.querySelector('#app').dataset.screen }; });
  return r;
})();
await Promise.all([...players.filter(P => P !== B && P !== C).map(P => playHole(P, 0)), playB, playC, disturb]);
console.log(`  … ${ts()} Bahn 1 von allen beendet`);
ok(results.reloadMid && results.reloadMid.after === results.reloadMid.before && results.reloadMid.dist < 0.3 && results.reloadMid.screen === 'game',
  `Neuladen mitten in der Bahn: Schläge und Ballposition bleiben (${JSON.stringify(results.reloadMid)})`);
ok(results.reloadHoled && results.reloadHoled.done && !results.reloadHoled.ball && results.reloadHoled.why === 'holed' && results.reloadHoled.screen === 'game',
  `Neuladen nach dem Einlochen: weiterhin „eingelocht“, nicht zurückgesetzt (${JSON.stringify(results.reloadHoled)})`);
const dState = await evalSafe(A, () => { const m = window.__mg; const d = Object.entries(m.S.P).find(([, p]) => p.n === 'Dana'); return d ? { why: d[1].why, sc: d[1].sc[0] } : null; });
ok(dState && dState.why !== 'left', `kurzer Verbindungsabbruch (8 s) führt nicht zum Ausschluss (${JSON.stringify(dState)})`);
if (!REAL && players[4]) { const eState = await evalSafe(A, () => { const m = window.__mg; const d = Object.entries(m.S.P).find(([, p]) => p.n === 'Emil'); return d ? { why: d[1].why, sc: d[1].sc[0] } : null; }); const eRec = await evalSafe(players[4], () => window.__mg.net.stats.reconnects); ok(eState && eState.why !== 'left' && eRec >= 1, `stiller Abbruch (6 s): Wächter verbindet neu, kein Ausschluss (${JSON.stringify(eState)}, Wiederverbindungen ${eRec})`); }

/* ── Bahn 2: Host geht in den Hintergrund, sobald er fertig ist ── */
await Promise.all(players.map(P => P.page.waitForFunction(() => window.__mg.S && window.__mg.S.hole === 1 && window.__mg.S.ph === 'play' && window.__mg.G && window.__mg.G.hole === 1, null, { timeout: 120000 }).catch(() => {})));
const playA2 = (async () => {
  const r = await playHole(A, 1);
  console.log(`  … ${ts()} Host ${A.name} geht in den Hintergrund (requestAnimationFrame steht)`);
  await A.page.evaluate(() => { window.requestAnimationFrame = () => 0; Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  return r;
})();
await Promise.all([playA2, ...players.slice(1).map(P => playHole(P, 1))]);
const final = await Promise.all(players.map(P => P.page.waitForFunction(() => window.__mg.S && window.__mg.S.ph === 'final', null, { timeout: 90000 }).then(() => true).catch(() => false)));
ok(final.every(Boolean), `alle sehen das Endergebnis, obwohl der Host im Hintergrund ist (${ts()})`);
await sleep(2500);

/* ── Auswertung ── */
const states = await Promise.all(players.map(P => evalSafe(P, () => JSON.stringify(Object.entries(window.__mg.S.P).map(([id, p]) => [id, p.n, p.sc, p.why]).sort()))));
ok(states.every(s => s && s === states[0]), 'alle sehen denselben verbindlichen Spielstand');
const hostS = await A.page.evaluate(() => window.__mg.S);
const maxS = hostS.cfg.maxStrokes;
const bad = [];
for (const P of players) {
  const id = await P.page.evaluate(() => window.__mg.net.id);
  for (let h = 0; h < HOLES; h++) {
    const loc = P.holes[h]; if (!loc) { bad.push(`${P.name}/Bahn${h + 1}: nicht gespielt`); continue; }
    const want = loc.holed ? loc.strokes : maxS + 1;
    if (hostS.P[id].sc[h] !== want) bad.push(`${P.name}/Bahn${h + 1}: Host ${hostS.P[id].sc[h]} · selbst gezählt ${loc.strokes}${loc.holed ? ' (eingelocht)' : ''}`);
  }
}
ok(bad.length === 0, 'jede Wertung entspricht den selbst gezählten Schlägen' + (bad.length ? ': ' + bad.join('; ') : ''));
const dbg = await Promise.all(players.map(P => evalSafe(P, () => ({ c: window.SpioniroMpDebug ? window.SpioniroMpDebug.counts() : {}, s: window.__mg.net.stats, sys: window.SpioniroMpDebug ? window.SpioniroMpDebug.entries().filter(e => e.k === 'system' || (e.k === 'channel' && e.status !== 'SUBSCRIBED')).map(e => e.k + ':' + (e.status || '') + ':' + (e.msg || '')) : [] }))));
if (REAL) { const agg = {}; for (const m of sysMsgs) { const k = m.replace(/code: \w+, /, '').replace(/retry: \d+, /, ''); agg[k] = (agg[k] || 0) + 1; } console.log('  Konsole: ' + JSON.stringify(agg)); const all = {}; for (const d of dbg) for (const m of (d && d.sys) || []) all[m] = (all[m] || 0) + 1; if (Object.keys(all).length) console.log('  Server-/Kanalmeldungen: ' + JSON.stringify(all)); }
const sum = k => dbg.reduce((a, d) => a + ((d && d.c[k]) || 0), 0);
const sims = sum('golf:ball-sim'), simEnds = sum('golf:ball-sim-end');
const byEv = {}; for (const d of dbg) for (const [k, v] of Object.entries((d && d.s && d.s.ev) || {})) byEv[k] = (byEv[k] || 0) + v;
console.log('  gesendet je Nachrichtentyp (alle Spieler): ' + JSON.stringify(byEv));
console.log(`  Nachbildung fremder Bälle: ${sims} Schläge nachgebildet, ${simEnds} davon abgebrochen (abgewichen/ins Aus)`);
ok(sims > 0, 'fremde Bälle werden aus den Schlagdaten nachgebildet');
const progSends = sum('golf:prog-send'), reconnects = dbg.reduce((a, d) => a + ((d && d.s && d.s.reconnects) || 0), 0);
if (!REAL) console.log(`  Relay: ${relayStats.sent} Nachrichten, ${relayStats.lost} verloren (${Math.round(relayStats.lost / Math.max(1, relayStats.sent) * 100)} %), ${relayStats.dup} doppelt · Fortschritt gesendet: ${progSends} · Wiederverbindungen: ${reconnects}`);
if (REAL) console.log(`  echter Server · Fortschritt gesendet: ${progSends} · Wiederverbindungen: ${reconnects} · Systemmeldungen des Servers: ${sum('golf:system')} · Kanal-Fehler: ${sum('golf:channel') - N}`);
else ok(relayStats.lost > 0 && relayStats.dup > 0, 'Störungen wurden tatsächlich eingespeist');
ok(reconnects >= 1, 'Wiederverbindung nach dem Abbruch erfolgte automatisch');
await A.page.screenshot({ path: `${out}/final-host.png` });
const errs = players.flatMap(P => P.errors.map(e => P.name + ': ' + e));
ok(errs.length === 0, 'keine Seitenfehler' + (errs.length ? ': ' + errs.slice(0, 4).join(' | ') : ''));

if (statusTimer) clearInterval(statusTimer);
await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden (${ts()})`);
process.exit(failures ? 1 : 0);
