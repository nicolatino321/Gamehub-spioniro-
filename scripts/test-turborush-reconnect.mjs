/**
 * Browser-Test: Wiederaufbau der Lobby-Verbindung in Turbo Rush (neu) und Turbo Rush Evolution (ohne echtes Supabase).
 *
 *   node scripts/serve-local.mjs 3000 &
 *   node scripts/test-turborush-reconnect.mjs http://127.0.0.1:3000
 *
 * Realtime-Ersatz: scripts/lib/mock-realtime.mjs. Der Server schließt den Kanal des Gastes (Status CLOSED, z. B. nach
 * einem Nachrichtenlimit oder längerem Funkloch); 3 s später ist das Netz wieder da. supabase-js baut geschlossene
 * Kanäle nicht selbst wieder auf – das muss net.js tun. Geprüft: Der Gast steht danach wieder in der Lobby des Hosts,
 *   a) ohne Hilfe innerhalb von 4 s nach Netzrückkehr (vorher frühestens nach 10 s),
 *   b) mit dem Ereignis „online“ sofort (innerhalb von 1,5 s),
 *   c) nach einem stillen Abbruch (Socket weg, Kanäle ohne Ereignis) über den Wächter (innerhalb von 5 s).
 */
import { chromium } from 'playwright';
import { createRelay } from './lib/mock-realtime.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const relay = createRelay();
relay.cond.lat = [20, 80];
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const allErrors = [];

const GAMES = [
  { label: 'Turbo Rush (neu)', path: '/games/turborush-next/', topic: 'trnext-', ready: () => !!window.__trn,
    create: async p => { await p.click('#btnCreate'); await p.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#lobbyCode').textContent.trim()), null, { timeout: 20000 }); return (await p.textContent('#lobbyCode')).trim(); },
    join: async (p, code) => { await p.fill('#joinCode', code); await p.click('#btnJoin'); },
    count: p => p.evaluate(() => parseInt(document.querySelector('#lobbyCount').textContent, 10) || 0) },
  { label: 'Turbo Rush Evolution', path: '/games/turborush-evolution/', topic: 'trevo-', ready: () => !!window.__evo,
    create: async p => { await p.click('#smCreate'); await p.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#lobby [data-r="code"]')?.textContent || ''), null, { timeout: 20000 }); return (await p.textContent('#lobby [data-r="code"]')).trim(); },
    join: async (p, code) => { await p.fill('#smCode', code); await p.click('#smJoin'); },
    count: p => p.evaluate(() => document.querySelectorAll('#lobby .lp').length) },
];

async function open(g, name) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 650 } });
  await relay.install(ctx);
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await ctx.addInitScript(n => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); for (const k of ['trevoProfile', 'trnProfile']) localStorage.setItem(k, JSON.stringify({ name: n })); for (const k of ['trevoPrefs', 'trnPrefs']) localStorage.setItem(k, JSON.stringify({ quality: 'low' })); } catch (_) {} }, name);
  const page = await ctx.newPage();
  page.on('pageerror', e => allErrors.push(g.label + ' ' + name + ': ' + e.message));
  page.on('domcontentloaded', () => relay.dropPage(page));
  await page.goto(base + g.path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(g.ready, null, { timeout: 30000 });
  return { ctx, page };
}
const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await sleep(100); } return -1; };

for (const g of GAMES) {
  console.log(g.label);
  const A = await open(g, 'Host'), B = await open(g, 'Gast');
  const code = await g.create(A.page);
  await g.join(B.page, code);
  ok(await until(async () => (await g.count(A.page)) === 2 && (await g.count(B.page)) === 2, 20000) >= 0, 'Lobby mit 2 Spielern');
  for (const [mode, limit] of [['ohne Hilfe', 4000], ['mit „online“-Ereignis', 1500], ['stiller Abbruch (Socket weg, kein Kanal-Ereignis)', 5000]]) {
    if (mode.startsWith('stiller')) relay.silentDrop(B.page); else relay.close(B.page);
    ok(await until(async () => (await g.count(A.page)) === 1, 5000) >= 0, `${mode}: Host sieht den Gast als getrennt`);
    await sleep(3000);
    relay.reconnect(B.page);
    if (mode !== 'ohne Hilfe') await B.page.evaluate(() => window.dispatchEvent(new Event('online')));
    const t = await until(async () => (await g.count(A.page)) === 2, 15000);
    ok(t >= 0 && t <= limit, `${mode}: Gast nach Netzrückkehr wieder in der Lobby (${t < 0 ? 'nicht innerhalb 15 s' : (t / 1000).toFixed(1) + ' s'}, Grenze ${limit / 1000} s)`);
    await sleep(500);
  }
  await A.ctx.close(); await B.ctx.close();
}
const errs = allErrors.filter(e => !/AudioContext|WebGL|offline \(Test\)/.test(e));
ok(errs.length === 0, 'keine Seitenfehler' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
