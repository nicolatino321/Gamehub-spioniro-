// Skyward Defense: Live-Test des Konto-Fortschritts gegen das Pi-Backend (öffentliche API).
// Zwei getrennte Browser, dasselbe temporäre Konto: Missionssieg auf Gerät A erscheint auf Gerät B
// (Medaille, Kartenfreischaltung, Erfolg, Statistik); gleichzeitige Siege auf beiden Geräten werden
// konfliktfrei addiert. Das temporäre Konto wird am Ende gelöscht.
// Aufruf: SPIONIRO_TEST_URL=http://127.0.0.1:3100 node scripts/test-skyward-live.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { chromium } from 'playwright';

const base = process.env.SPIONIRO_TEST_URL || process.argv[2] || 'http://127.0.0.1:3100';
const context = { window: {} }; vm.runInNewContext(readFileSync(new URL('../env.js', import.meta.url), 'utf8'), context);
const e = context.window.ENV, headers = { apikey: e.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + e.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' };
async function rpc(name, args) {
  const r = await fetch(e.SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(15000) });
  const text = await r.text(), body = text ? JSON.parse(text) : null;
  if (!r.ok) throw Error(body?.message || r.status);
  return body;
}
const auth = { p_username: 'qsky' + Date.now().toString(36), p_code: 'SK1Y' };
const remote = () => rpc('account_game_state_sync', { ...auth, p_game: 'skyward', p_revision: null, p_state: null });
async function until(fn, msg, ms = 20000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return; await new Promise(r => setTimeout(r, 300)); } throw Error('Zeitüberschreitung: ' + msg); }

const browser = await chromium.launch({ headless: true });
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; };
const errors = [];
async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} });
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', x => errors.push(name + ': ' + x.message));
  await page.goto(`${base}/games/skyward-defense/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#btnPlay').waitFor();
  await page.waitForFunction(() => window.SpioniroAccount && window.SpioniroAccount.login);
  await page.evaluate(([u, c]) => window.SpioniroAccount.login(u, c), [auth.p_username, auth.p_code]);
  return { ctx, page };
}
async function winMission(page, mapId) {
  await page.evaluate(id => { window.__skyward.setup.mapId = id; window.__skyward.setup.diff = 'normal'; window.__skyward.setup.mode = 'campaign'; window.__skyward.startGame(null); }, mapId);
  await page.evaluate(() => {
    const api = window.__skyward.game.api; api.sim.money = 1e5;
    for (let y = 40; y < 700; y += 14) for (let x = 40; x < 1250; x += 14) if (api.sim.towers.length < 2 && api.canPlace('speer', x, y).ok) api.place('speer', x, y);
    api.startWave(); for (let i = 0; i < 60 * 60 && !api.idle(); i++) api.step(1 / 60);
    api.sim.wave = api.sim.maxWave; api.sim.waves.push({ w: api.sim.maxWave, left: 0, spawns: [], clock: 0 });
  });
  await page.locator('#endModal').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('#btnToMaps').click();
}

try {
  auth.p_code = await rpc('account_register', { ...auth, p_display_name: 'QA Skyward' });
  ok((await remote()).revision === 0, 'Neues Konto ohne Skyward-Stand');
  const A = await device('A');
  await winMission(A.page, 'meadow');
  await until(async () => { const r = await remote(); return r.state && r.state.maps.meadow.normal === 1; }, 'Sieg erreicht den Server');
  const r1 = await remote();
  ok(r1.state.stats.games === 1 && r1.state.stats.wins === 1 && r1.state.ach.firstWin, 'Statistik und Erfolg auf dem Server');

  const B = await device('B');
  await until(() => B.page.evaluate(() => window.SkyProgress.state.maps.meadow.normal === 1), 'Gerät B lädt den Stand');
  ok(await B.page.evaluate(() => window.SkyProgress.mapUnlocked('peaks')), 'Gerät B: dritte Karte freigeschaltet');
  ok(await B.page.evaluate(() => window.SkyProgress.towerUnlocked('wind')), 'Gerät B: Windläufer freigeschaltet');

  // gleichzeitige Siege auf beiden Geräten → Zähler addieren, Medaillen vereinigen
  await Promise.all([winMission(A.page, 'harbor'), winMission(B.page, 'meadow')]);
  await until(async () => { const r = await remote(); return r.state && r.state.stats.games === 3 && r.state.maps.harbor.normal === 1; }, 'Zusammenführung auf dem Server', 30000);
  for (const d of [A, B]) {
    await d.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await until(() => d.page.evaluate(() => window.SkyProgress.state.stats.games === 3 && window.SkyProgress.state.maps.harbor.normal === 1), 'Gerät übernimmt Zusammenführung', 20000);
  }
  ok(true, 'Gleichzeitige Siege konfliktfrei addiert (3 Missionen, beide Medaillen)');
  // Abmelden trennt die Stände
  await B.page.evaluate(() => window.SpioniroAccount.logout());
  await until(() => B.page.evaluate(() => window.SkyProgress.state.stats.games === 0), 'Gast-Stand nach Abmelden getrennt');
  ok(true, 'Abmelden zeigt den getrennten Gast-Stand');
  ok(errors.length === 0, 'Keine JS-Fehler: ' + errors.join('; '));
  await A.ctx.close(); await B.ctx.close();
  console.log(`Skyward-Live: ${checks} Prüfungen bestanden.`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  try { await rpc('account_delete', auth); console.log('Temporäres Testkonto gelöscht.'); } catch (x) { console.error('Konto-Löschung fehlgeschlagen: ' + x.message); process.exitCode = 1; }
}
