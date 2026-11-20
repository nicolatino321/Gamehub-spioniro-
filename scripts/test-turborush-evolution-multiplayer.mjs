/**
 * Mehrspielerprüfung für Turbo Rush Evolution über Supabase Realtime.
 * Zwei getrennte Browser-Kontexte: Host erstellt Lobby, Gast tritt per Code bei.
 *
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-turborush-evolution-multiplayer.mjs http://127.0.0.1:3100
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = 'test-artifacts/turborush-evolution';
mkdirSync(out, { recursive: true });
let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (cond) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 650 } });
  await ctx.addInitScript(n => { try { localStorage.setItem('trevoProfile', JSON.stringify({ name: n, type: n === 'Host' ? 'coupe' : 'pickup', color: n === 'Host' ? 0 : 5 })); localStorage.setItem('trevoPrefs', JSON.stringify({ quality: 'low' })); } catch (_) {} }, name);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) errors.push(m.text()); });
  await page.goto(base + '/games/turborush-evolution/?mock=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__evo && window.supabase, null, { timeout: 30000 });
  return { ctx, page, errors };
}

const A = await player('Host');
const B = await player('Gast');

console.log('Lobby');
await A.page.click('#smCreate');
await A.page.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#lobby [data-r="code"]')?.textContent || ''), null, { timeout: 20000 });
const code = await A.page.evaluate(() => document.querySelector('#lobby [data-r="code"]').textContent.trim());
ok(true, 'Lobby erstellt: ' + code);
await B.page.fill('#smCode', code);
await B.page.click('#smJoin');
await B.page.waitForFunction(() => document.querySelectorAll('#lobby .lp').length === 2, null, { timeout: 20000 });
await A.page.waitForFunction(() => document.querySelectorAll('#lobby .lp').length === 2, null, { timeout: 20000 });
ok(true, 'Gast ist beigetreten, beide sehen 2 Spieler');
await A.page.click('#lobby [data-key="bots"] [data-v="3"]');
await A.page.click('#lobby [data-key="length"] [data-v="0"]');
await B.page.waitForFunction(() => document.querySelector('#lobby [data-key="bots"] .is-on')?.dataset.v === '3', null, { timeout: 10000 });
ok(true, 'Einstellungen des Hosts kommen beim Gast an');
ok(await B.page.isDisabled('#lobby [data-key="bots"] [data-v="5"]'), 'Gast kann Einstellungen nicht ändern');
await A.page.screenshot({ path: `${out}/mp-lobby-host.png` });
ok(await B.page.locator('#lobby [data-r="ready"]').count() === 0, 'Kein Bereit-Knopf mehr (Host startet jederzeit)');
await A.page.waitForFunction(() => !document.querySelector('#lobby [data-r="start"]').disabled, null, { timeout: 10000 });
await A.page.click('#lobby [data-r="start"]');

console.log('Rennen');
for (const P of [A, B]) await P.page.waitForFunction(() => window.__evo.G && window.__evo.G.race.phase === 'race', null, { timeout: 90000 });
const sigA = await A.page.evaluate(() => window.__evo.G.track.signature);
const sigB = await B.page.evaluate(() => window.__evo.G.track.signature);
ok(sigA === sigB, `gleiche Strecke auf beiden Clients (${sigA})`);
const rosterA = await A.page.evaluate(() => window.__evo.G.race.racers.map(r => r.id + (r.owned ? '*' : '')).join(','));
const rosterB = await B.page.evaluate(() => window.__evo.G.race.racers.map(r => r.id + (r.owned ? '*' : '')).join(','));
ok(rosterA.split(',').length === 5 && rosterB.split(',').length === 5, '5 Autos (2 Spieler + 3 Bots) auf beiden Clients');
ok((rosterA.match(/\*/g) || []).length === 4 && (rosterB.match(/\*/g) || []).length === 1, 'Host steuert sich + Bots, Gast nur sich selbst');
for (const P of [A, B]) await P.page.keyboard.down('ArrowUp');
await A.page.waitForTimeout(6000);
const view = async (P, other) => P.page.evaluate(id => {
  const G = window.__evo.G; const r = G.race.racers.find(x => x.id !== G.localId && !x.bot);
  const sf = G.track.surface(r.v.loc, {});
  const bots = G.race.racers.filter(x => x.bot).map(x => x.v.dist);
  return { remoteDist: r.v.dist, dy: r.v.y - sf.y, bots };
});
const vA = await view(A), vB = await view(B);
ok(vA.remoteDist > 15, `Host sieht den Gast fahren (${vA.remoteDist.toFixed(0)} m, Höhe zur Fahrbahn ${vA.dy.toFixed(2)} m)`);
ok(vB.remoteDist > 15, `Gast sieht den Host fahren (${vB.remoteDist.toFixed(0)} m, Höhe zur Fahrbahn ${vB.dy.toFixed(2)} m)`);
ok(Math.abs(vA.dy) < 1.5 && Math.abs(vB.dy) < 1.5, 'übertragene Höhe passt zur Fahrbahn');
ok(vB.bots.every(d => d > 15), 'Gast sieht die Bots des Hosts fahren');
await A.page.screenshot({ path: `${out}/mp-race-host.png` });
await B.page.screenshot({ path: `${out}/mp-race-guest.png` });

// Item über das Netz: Host feuert eine Suchdrohne. Der Gast merkt sich jede empfangene
// Item-Meldung – die Drohne kann ihr Ziel erreichen und verschwinden, bevor wir nachsehen.
await B.page.evaluate(() => {
  const it = window.__evo.G.race.items, orig = it.applyRemote.bind(it);
  window.__evo.__spawned = new Set();
  it.applyRemote = (t, p) => { if (t === 'spawn' && p && p.e) window.__evo.__spawned.add(p.e.id); return orig(t, p); };
});
const droneId = await A.page.evaluate(() => {
  const G = window.__evo.G, r = G.race.local; r.item = { id: 'drone', uses: 1, rollT: 0 };
  G.race.items.useItem(G.race, r, false);
  return [...G.race.items.entities.keys()].pop();
});
const seen = await B.page.waitForFunction(id => window.__evo.__spawned.has(id) || window.__evo.G.race.items.entities.has(id), droneId, { timeout: 6000 }).then(() => true, () => false);
ok(!!seen, 'Item (Suchdrohne) erscheint beim Gast');

// Zieleinlauf beschleunigt: beide per Autopilot bis ins Ziel
for (const P of [A, B]) await P.page.keyboard.up('ArrowUp');
const autoFin = [];
for (const P of [B, A]) {
  autoFin.push(await P.page.evaluate(async () => {
    const G = window.__evo.G; const r = G.race; const { createDriver } = await import('/games/turborush-evolution/js/physics/ai.js');
    r.local.driver = createDriver(G.track, r.plan, r.local.v, { skill: 1 });
    r.local.bot = true;
    for (let i = 0; i < 120 * 900 && !r.local.finished; i++) r.step(r.DT, null);
    r.local.bot = false;
    return { finished: r.local.finished, laps: +(r.local.v.dist / G.track.L).toFixed(2) };
  }));
}
// Zieleinlauf des Gasts kommt per Netz (Meldung + jedes Positionspaket): bis zu 10 s Zeit geben
const fin = await A.page.waitForFunction(() => window.__evo.G.race.racers.filter(r => !r.bot && r.finished).length === 2, null, { timeout: 10000 })
  .then(() => 2, async () => A.page.evaluate(() => window.__evo.G.race.racers.filter(r => !r.bot && r.finished).length));
ok(fin === 2, `Host kennt beide Zieleinläufe${fin === 2 ? '' : ` (nur ${fin}; Autopilot Gast/Host: ${JSON.stringify(autoFin)})`}`);
for (const P of [A, B]) await P.page.waitForSelector('#results:not([hidden])', { timeout: 60000 });
ok(true, 'Ergebnis bei Host und Gast');
await B.page.screenshot({ path: `${out}/mp-results-guest.png` });
await A.page.click('#resHostBack');
await B.page.waitForFunction(() => document.body.dataset.screen === 'lobby', null, { timeout: 15000 });
ok(true, 'Host bringt alle zurück in die Lobby');
// Host verlässt → Gast wird Host
await A.page.click('#backLink');
await B.page.waitForFunction(() => !document.querySelector('#lobby [data-r="start"]').classList.contains('hidden'), null, { timeout: 20000 });
ok(true, 'Gast übernimmt nach Verlassen des Hosts die Host-Rolle');
ok(A.errors.length === 0 && B.errors.length === 0, 'keine Fehler' + (A.errors.length + B.errors.length ? ': ' + [...A.errors, ...B.errors].slice(0, 4).join(' | ') : ''));
await B.page.evaluate(() => document.querySelector('#backLink').click());   // Aufräumen (der Chrome-Knopf kann im Hintergrund-Tab noch ausgeblendet sein)
await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden.`);
process.exit(failures ? 1 : 0);
