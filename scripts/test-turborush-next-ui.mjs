/**
 * Browser-Prüfung für das neue Turbo Rush (games/turborush-next).
 *
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-turborush-next-ui.mjs http://127.0.0.1:3100 [--no-mp]
 *
 *  Desktop: Startmenü, Time Trial (3 Karten), Solo-Start, Fahren, Checkpoint-Rücksetzen,
 *           Autopilot ins Ziel, Ergebnis + gespeicherte Bestzeit, „Nochmal“ mit Geist,
 *           Neustart-Taste, Zeichenaufrufe.
 *  Handy:   Touch-Steuerung (Stick, CP, Bremse) sichtbar, Auto-Gas fährt.
 *  Online:  zwei Browser – Lobby, gleiche Strecke, gegenseitig sichtbar (als Geist),
 *           beide im Ziel, Ergebnisliste.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const withMp = !process.argv.includes('--no-mp');
const out = 'test-artifacts/turborush-next';
mkdirSync(out, { recursive: true });
let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (cond) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(opts = {}, name = 'Tester', color = 0) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 720 }, hasTouch: !!opts.touch, isMobile: !!opts.touch });
  await ctx.addInitScript(([n, c]) => { try { localStorage.setItem('trnextProfile', JSON.stringify({ name: n, color: c })); localStorage.setItem('trnextPrefs', JSON.stringify({ quality: 'low', ghost: true, autoGas: true })); } catch (_) {} }, [name, color]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|AudioContext/i.test(m.text())) errors.push(m.text()); });
  await page.goto(base + '/games/turborush-next/?mock=1' + (opts.query || ''), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__trn, null, { timeout: 30000 });
  return { ctx, page, errors };
}
/** Autopilot: KI fährt den lokalen Wagen synchron bis ins Ziel. */
const autopilot = P => P.page.evaluate(async () => {
  const G = window.__trn.G, r = G.race;
  const AI = await import('/games/turborush-next/js/physics/ai.js');
  const drv = AI.createDriver(G.track, AI.prepareAI(G.track), r.local.v, { skill: 1 });
  for (let i = 0; i < 120 * 900 && !r.local.finished; i++) {
    const inp = r.phase === 'race' ? AI.driveAI(drv, r.DT) : { throttle: 0, steer: 0 };
    r.step(r.DT, inp);
    if (r.phase === 'race' && !r.local.finished) G.recorder.push(r.DT, r.local.v);
  }
  return { finished: r.local.finished, time: r.local.finishT, cps: r.local.times.length, targets: r.targets.length };
});

console.log('Desktop');
{
  const P = await open();
  ok(await P.page.isVisible('#btnTT'), 'Startmenü sichtbar');
  await P.page.click('#btnTT');
  await P.page.waitForSelector('.tt-card .tt-info li', { timeout: 20000 });
  ok(await P.page.locator('.tt-card').count() === 3, 'Time Trial: drei Zeiträume mit Streckenvorschau');
  await P.page.screenshot({ path: `${out}/tt.png` });
  await P.page.click('#ttBack');
  await P.page.click('#btnSolo');
  await P.page.waitForSelector('#setupTrack .track-info li', { timeout: 20000 });
  ok(true, 'Solo-Einrichtung mit Streckenvorschau');
  await P.page.click('#setupStart');
  await P.page.waitForFunction(() => window.__trn.G && window.__trn.G.race.phase === 'race', null, { timeout: 90000 });
  await P.page.keyboard.down('ArrowUp');
  await P.page.waitForTimeout(3500);
  const drive = await P.page.evaluate(() => { const G = window.__trn.G, v = G.race.local.v; return { kmh: Math.hypot(v.vx, v.vz) * 3.6, t: G.race.t, clock: document.querySelector('#hudTime').textContent }; });
  ok(drive.kmh > 20 && drive.t > 1, `Wagen fährt (${drive.kmh.toFixed(0)} km/h, Uhr ${drive.clock})`);
  await P.page.keyboard.up('ArrowUp');
  const info = await P.page.evaluate(() => { const r = window.__trn.renderer.info; return { calls: r.render.calls, tris: r.render.triangles }; });
  ok(info.calls < 400, `Zeichenaufrufe ${info.calls}, Dreiecke ${Math.round(info.tris / 1000)}k`);
  await P.page.screenshot({ path: `${out}/race.png` });
  await P.page.keyboard.press('Enter');
  await P.page.waitForTimeout(300);
  ok(await P.page.evaluate(() => window.__trn.G.race.local.respawns === 1), 'Enter setzt an den letzten Checkpoint (bzw. Start) zurück');
  const res = await autopilot(P);
  ok(res.finished && res.cps === res.targets, `Autopilot im Ziel (${res.time.toFixed(2)} s, ${res.cps}/${res.targets} Zielmarken)`);
  await P.page.waitForSelector('#results:not([hidden])', { timeout: 20000 });
  const best = await P.page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('trnextPB:')); return k ? JSON.parse(localStorage.getItem(k)) : null; });
  ok(best && best.time > 0 && best.ghost && best.ghost.data.length > 100, `Bestzeit mit Geist gespeichert (${best ? best.time.toFixed(2) : '–'} s)`);
  await P.page.screenshot({ path: `${out}/results.png` });
  await P.page.click('#resAgain');
  await P.page.waitForFunction(() => window.__trn.G.race.phase === 'race', null, { timeout: 20000 });
  ok(await P.page.evaluate(() => !!window.__trn.G.ghost && !!window.__trn.G.ghostModel), '„Nochmal“: Geist der Bestzeit fährt mit');
  await P.page.waitForTimeout(800);
  await P.page.keyboard.press('Backspace');
  ok(await P.page.waitForFunction(() => window.__trn.G.race.phase === 'countdown', null, { timeout: 3000 }).then(() => true, () => false), 'Rücktaste startet den Lauf neu');
  ok(P.errors.length === 0, 'keine Fehler' + (P.errors.length ? ': ' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.ctx.close();
}

console.log('Handy');
{
  const P = await open({ viewport: { width: 844, height: 390 }, touch: true, query: '&autostart=1&seed=99&length=0' });
  await P.page.waitForFunction(() => window.__trn.G && window.__trn.G.race.phase === 'race', null, { timeout: 90000 });
  ok(await P.page.isVisible('#touchStickZone') && await P.page.isVisible('#touchRespawn') && await P.page.isVisible('#touchBrake'), 'Touch: Stick, CP- und Brems-Taste sichtbar');
  await P.page.waitForTimeout(2500);
  const d = await P.page.evaluate(() => window.__trn.G.race.local.v.dist);
  ok(d > 5, `Auto-Gas fährt (${d.toFixed(0)} m)`);
  await P.page.screenshot({ path: `${out}/phone.png` });
  ok(P.errors.length === 0, 'keine Fehler auf dem Handy');
  await P.ctx.close();
}

if (withMp) {
  console.log('Online');
  const A = await open({ viewport: { width: 1000, height: 600 } }, 'Host', 0);
  const B = await open({ viewport: { width: 1000, height: 600 } }, 'Gast', 5);
  await A.page.click('#btnCreate');
  await A.page.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#lobbyCode')?.textContent || ''), null, { timeout: 20000 });
  const code = await A.page.textContent('#lobbyCode');
  await B.page.fill('#joinCode', code);
  await B.page.click('#btnJoin');
  await A.page.waitForFunction(() => document.querySelectorAll('#lobbyPlayers li').length === 2, null, { timeout: 20000 });
  ok(true, `Lobby ${code}: beide verbunden`);
  await A.page.click('#lobbyRace [data-opt="length"] [data-v="0"]');
  await B.page.waitForFunction(() => document.querySelector('#lobbyRace [data-opt="length"] .is-on')?.dataset.v === '0', null, { timeout: 10000 });
  ok(true, 'Einstellungen des Hosts kommen an');
  ok(await B.page.locator('#lobbyReady').count() === 0, 'Kein Bereit-Knopf mehr');
  await A.page.waitForFunction(() => !document.querySelector('#lobbyStart').disabled, null, { timeout: 10000 });
  await A.page.click('#lobbyStart');
  for (const P of [A, B]) await P.page.waitForFunction(() => window.__trn.G && window.__trn.G.race.phase === 'race', null, { timeout: 90000 });
  const sig = await Promise.all([A, B].map(P => P.page.evaluate(() => window.__trn.G.track.signature)));
  ok(sig[0] === sig[1], `gleiche Strecke (${sig[0]})`);
  for (const P of [A, B]) await P.page.keyboard.down('ArrowUp');
  await A.page.waitForTimeout(5000);
  const seen = await Promise.all([A, B].map(P => P.page.evaluate(() => { const G = window.__trn.G; const o = G.race.racers.find(r => !r.owned); return o ? o.v.dist : -1; })));
  ok(seen[0] > 10 && seen[1] > 10, `beide sehen den anderen fahren (${seen.map(x => x.toFixed(0)).join(' / ')} m)`);
  ok(await A.page.evaluate(() => { const G = window.__trn.G; const o = G.race.racers.find(r => !r.owned); return G.models.get(o.id).paint.transparent; }), 'Gegner wird als Geist dargestellt');
  for (const P of [A, B]) await P.page.keyboard.up('ArrowUp');
  const fin = await Promise.all([autopilot(B), autopilot(A)]);
  ok(fin.every(f => f.finished), 'beide im Ziel');
  const both = await A.page.waitForFunction(() => window.__trn.G && window.__trn.G.race.racers.filter(r => r.finished).length === 2, null, { timeout: 15000 }).then(() => true, () => false);
  ok(both, 'Host kennt beide Zieleinläufe');
  for (const P of [A, B]) await P.page.waitForSelector('#results:not([hidden])', { timeout: 60000 });
  ok(await A.page.locator('#resList li').count() === 2, 'Ergebnisliste mit beiden Fahrern');
  await A.page.screenshot({ path: `${out}/mp-results.png` });
  ok(A.errors.length === 0 && B.errors.length === 0, 'keine Fehler online' + (A.errors.length + B.errors.length ? ': ' + [...A.errors, ...B.errors].slice(0, 3).join(' | ') : ''));
  await net(A); await net(B);
}
async function net(P) { try { await P.page.click('#resLeave'); } catch (_) {} await P.ctx.close(); }

await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden.`);
process.exit(failures ? 1 : 0);
