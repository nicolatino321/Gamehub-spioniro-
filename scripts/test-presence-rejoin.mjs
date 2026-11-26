/**
 * Browser-Test: Verhalten der Presence-Mehrspielernetze nach einem kurzen Verbindungsaussetzer (ohne echtes Supabase).
 *
 *   node scripts/serve-local.mjs 3000 &
 *   node scripts/test-presence-rejoin.mjs http://127.0.0.1:3000
 *
 * Realtime-Ersatz: scripts/lib/mock-realtime.mjs. Ein „Rejoin“ bildet nach, was supabase-js nach einem kurzen
 * Aussetzer tut: Der Kanal meldet CHANNEL_ERROR und danach wieder SUBSCRIBED; die Presence-Meldung des Clients ist
 * beim Server weg und muss neu gesendet werden.
 *
 *  • Poker, Minesweeper-Räume, Geo-Suche: Nach dem Rejoin muss der Spieler wieder in der Presence stehen
 *    (vorher blieb er für die anderen dauerhaft „offline“).
 *  • Memory: Nach einem Rejoin des Hosts muss es wieder genau einen Host geben – bei allen derselbe
 *    (vorher war der Raum danach ohne Host).
 */
import { chromium } from 'playwright';
import { createRelay } from './lib/mock-realtime.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const relay = createRelay();
relay.cond.lat = [20, 80];
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) });
const pages = [];

async function open(path, name) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  await relay.install(ctx);
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await ctx.route('**/online-gate.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.SpioniroOnlineGate={protect(){},run(f){f()}};' }));
  await ctx.addInitScript(n => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); localStorage.setItem('spioniroPlayerName', n); localStorage.setItem('mem_online_name', n); } catch (_) {} }, name);
  const page = await ctx.newPage();
  const P = { name, ctx, page, errors: [] };
  page.on('pageerror', e => P.errors.push(e.message));
  page.on('domcontentloaded', () => relay.dropPage(page));
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  pages.push(P);
  return P;
}
const until = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(100); } return false; };

/* ── Poker und Minesweeper: Raum-API direkt ── */
for (const [label, path, global, openFn, topic] of [
  ['Poker', '/games/poker/', 'PokerNet', 'open', 'poker:'],
  ['Minesweeper', '/games/minesweeper/?rooms=1', 'MinesNet', 'openRoom', 'minesroom:'],
]) {
  console.log(label);
  const A = await open(path, 'Anna'), B = await open(path, 'Ben');
  await Promise.all([A, B].map(P => P.page.waitForFunction(g => !!window[g], global, { timeout: 30000 })));
  const code = 'T' + Math.random().toString(36).slice(2, 7).toUpperCase();
  const openRoom = (P, id) => P.page.evaluate(async ([g, fn, c, i]) => { window.__t = await window[g][fn](c, i, {}); return true; }, [global, openFn, code, id]);
  await openRoom(A, 'pa'); await openRoom(B, 'pb');
  ok(await until(() => A.page.evaluate(() => window.__t.present('pb'))), 'beide im Raum (Presence)');
  await relay.rejoin(B.page, 1500);
  ok(await until(() => relay.members(topic).some(m => m.key === 'pb')), 'nach dem Rejoin meldet sich der Spieler neu an');
  ok(await until(() => A.page.evaluate(() => window.__t.present('pb'))), 'der andere sieht ihn wieder als anwesend');
  await A.ctx.close(); await B.ctx.close();
}

/* ── Geo-Suche: Raum über die Spiel-API ── */
{
  console.log('Geo-Suche');
  const A = await open('/games/geo/search/', 'Anna'), B = await open('/games/geo/search/', 'Ben');
  await Promise.all([A, B].map(P => P.page.waitForFunction(() => window.__geoSearch && window.__geoSearch.net, null, { timeout: 30000 })));
  await A.page.evaluate(() => window.__geoSearch.net.create());
  const code = await A.page.evaluate(() => window.__geoSearch.net.code);
  B.page.evaluate(c => window.__geoSearch.net.join(c), code).catch(() => {});
  ok(await until(() => relay.members('geosearch:').length === 2, 12000), 'beide im Raum (Presence)');
  const bKey = relay.members('geosearch:').find(m => m.page === B.page).key;
  await relay.rejoin(B.page, 1500);
  ok(await until(() => relay.members('geosearch:').some(m => m.key === bKey)), 'nach dem Rejoin meldet sich der Spieler neu an');
  ok(await until(() => A.page.evaluate(k => window.__geoSearch.net.present(k), bKey)), 'der Host sieht ihn wieder als anwesend');
  await A.ctx.close(); await B.ctx.close();
}

/* ── Memory: Host-Rejoin → wieder genau ein Host ── */
{
  console.log('Memory');
  const names = ['Anna', 'Ben', 'Cem'];
  const P = [];
  for (const n of names) P.push(await open('/games/memory/', n));
  await Promise.all(P.map(p => p.page.waitForSelector('#smCreate', { timeout: 30000 })));
  await P[0].page.click('#smCreate');
  const created = await P[0].page.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.getElementById('waitingCode').textContent.trim()), null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (!created) {
    console.log('  DIAG', JSON.stringify(await P[0].page.evaluate(() => ({ code: document.getElementById('waitingCode').textContent, toast: (document.querySelector('.toast, #toast') || {}).textContent, visible: [...document.querySelectorAll('.screen')].filter(s => s.offsetParent).map(s => s.id) }))), P[0].errors.slice(0, 3));
    throw new Error('Memory-Lobby wurde nicht erstellt');
  }
  const code = (await P[0].page.textContent('#waitingCode')).trim();
  for (const p of P.slice(1)) { await p.page.fill('#smCode', code); await p.page.click('#smJoin'); }
  const rows = p => p.page.evaluate(() => [...document.querySelectorAll('#waitingPlayers .online-player-row')].map(r => ({ host: !!r.querySelector('.host-chip') })));
  ok(await until(async () => (await Promise.all(P.map(rows))).every(r => r.length === 3), 15000), 'alle drei sehen alle drei');
  const hosts = async () => Promise.all(P.map(async p => (await rows(p)).filter(r => r.host).length));
  ok((await hosts()).every(n => n === 1), 'vorher: genau ein Host bei allen');
  await relay.rejoin(P[0].page, 1500);       // Host hat einen kurzen Aussetzer
  await sleep(5000);                         // Rejoin + Presence-Abgleich + Neuwahl (1,5 s) abwarten
  const h1 = await hosts();
  ok(h1.every(n => n === 1), 'nach dem Rejoin des Hosts: wieder genau ein Host bei allen (' + h1.join('/') + ')');
  // Host-Name je Seite; die eigene Zeile zeigt statt des Namens „Du“ (Namensfeld) → dann der eigene Name
  const hostNames = async () => Promise.all(P.map(async p => {
    const r = await p.page.evaluate(() => { const row = [...document.querySelectorAll('#waitingPlayers .online-player-row')].find(x => x.querySelector('.host-chip')); return row ? { self: !!row.querySelector('.you-chip'), text: row.textContent.replace(/Host|Du|\s+/g, '').replace(/[^\p{L}\p{N}]/gu, '') } : null; });
    return r ? (r.self ? p.name : r.text) : '';
  }));
  const nm = await hostNames();
  ok(nm.every(n => n && n === nm[0]), 'alle sehen denselben Host (' + nm.join(' | ') + ')');
  for (const p of P) await p.ctx.close();
}

const errs = pages.flatMap(p => p.errors.map(e => p.name + ': ' + e)).filter(e => !/AudioContext|offline \(Test\)/.test(e));
ok(errs.length === 0, 'keine Seitenfehler' + (errs.length ? ': ' + errs.slice(0, 4).join(' | ') : ''));
await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
