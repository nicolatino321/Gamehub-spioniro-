/**
 * Browserprüfung für Turbo Rush Evolution (DevArena).
 *
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-turborush-evolution-ui.mjs http://127.0.0.1:3100
 *
 * Prüft: Startmenü, Solo-Einrichtung mit Streckenvorschau, Rennstart mit 7 Bots,
 * Countdown, Fahren mit Tastatur (Gas, Lenken, Drift, Item), keine Konsolenfehler,
 * Bildrate, Fahrzeug bleibt auf der Fahrbahn, Ergebnisbildschirm nach Zieleinlauf
 * (beschleunigt über die Test-Schnittstelle). Screenshots unter test-artifacts/turborush-evolution/.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = 'test-artifacts/turborush-evolution';
mkdirSync(out, { recursive: true });
let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (cond) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };

const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function newPage(viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/supabase|favicon|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console: ' + m.text()); });
  return { page, errors };
}

console.log('Desktop: Menü und Einrichtung');
{
  const { page, errors } = await newPage({ width: 1366, height: 820 });
  await page.goto(base + '/games/turborush-evolution/?mock=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__evo, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/home.png` });
  ok(await page.isVisible('#smLocal'), 'Startmenü (GeoGuessr-Stil) sichtbar');
  await page.click('#smLocal');
  await page.waitForTimeout(900);
  ok(await page.isVisible('#soloSetup [data-r="start"]'), 'Solo-Einrichtung sichtbar');
  const info = await page.textContent('#setupTrack .track-info');
  ok(/km/.test(info || ''), 'Streckenvorschau mit Daten: ' + (info || '').replace(/\s+/g, ' ').slice(0, 90));
  await page.screenshot({ path: `${out}/setup.png` });
  ok(errors.length === 0, 'keine Fehler im Menü' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

console.log('Desktop: Rennen');
{
  const { page, errors } = await newPage({ width: 1280, height: 720 });
  await page.goto(base + '/games/turborush-evolution/?mock=1&autostart=1&seed=424242&bots=7&difficulty=1&length=0&quality=medium', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__evo && window.__evo.G, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/countdown.png` });
  const meta = await page.evaluate(() => { const G = window.__evo.G; return { racers: G.race.racers.length, kind: G.track.kind, biome: G.track.biome.id, L: Math.round(G.track.L), sig: G.track.signature }; });
  ok(meta.racers === 8, `8 Autos am Start (${meta.kind}, ${meta.biome}, ${meta.L} m, ${meta.sig})`);
  // Raketenstart: Gas während der „1“
  await page.waitForFunction(() => window.__evo.G.race.phase === 'countdown' && window.__evo.G.race.t > -0.85, null, { timeout: 15000 });
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.__evo.G.race.phase === 'race', null, { timeout: 15000 });
  const rocket = await page.evaluate(() => ({ r: window.__evo.G.race.rocket.result, at: window.__evo.G.race.rocket.pressedAt }));
  ok(rocket.r === 'rocket', `Raketenstart mit Gas bei „1“ (${rocket.r}, gedrückt bei ${rocket.at && rocket.at.toFixed(2)} s)`);
  const t0 = Date.now();
  let frames0 = await page.evaluate(() => { window.__frames = 0; (function f() { window.__frames++; requestAnimationFrame(f); })(); return 0; });
  await page.waitForTimeout(3000);
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(500); await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('Space'); await page.keyboard.down('ArrowRight'); await page.waitForTimeout(1200); await page.keyboard.up('Space'); await page.keyboard.up('ArrowRight');
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(2500);
  const fps = await page.evaluate(() => window.__frames) / ((Date.now() - t0) / 1000);
  await page.screenshot({ path: `${out}/race.png` });
  const st = await page.evaluate(() => { const G = window.__evo.G, v = G.race.local.v; const sf = G.track.surface(v.loc, {}); return { dist: v.dist, speed: Math.hypot(v.vx, v.vz), dy: v.y - sf.y, grounded: v.grounded, rank: G.race.local.rank }; });
  // Die Testfahrt lenkt blind nach Zeitplan; je nach Streckenverlauf endet sie an einer Bande.
  // Geprüft wird nur, dass die Eingaben das Auto bewegen.
  ok(st.dist > 20, `Spieler fährt (${st.dist.toFixed(0)} m, ${(st.speed * 3.6).toFixed(0)} km/h, Platz ${st.rank})`);
  ok(st.dy > -0.06, `Auto nicht unter der Fahrbahn (Δy ${st.dy.toFixed(3)})`);
  ok(fps > 8, `Bildrate im Software-Renderer ${fps.toFixed(1)} fps`);
  const info = await page.evaluate(() => { const r = window.__evo.renderer.info; return { calls: r.render.calls, tris: r.render.triangles, geos: r.memory.geometries, tex: r.memory.textures }; });
  ok(info.calls < 400, `Zeichenaufrufe pro Bild: ${info.calls}, Dreiecke: ${Math.round(info.tris / 1000)}k, Geometrien: ${info.geos}, Texturen: ${info.tex}`);
  await page.keyboard.up('ArrowUp');
  // Rennen beschleunigt beenden: Spieler per Autopilot bis ins Ziel fahren lassen
  await page.evaluate(() => {
    const G = window.__evo.G; const r = G.race;
    for (let i = 0; i < 120 * 400 && !r.local.finished; i++) { const lr = r.local; lr.bot = true; if (!lr.driver) { /* Autopilot */ } r.step(r.DT, null); if (!lr.driver) break; }
  });
  await page.evaluate(async () => {
    const G = window.__evo.G; const r = G.race; const { createDriver } = await import('/games/turborush-evolution/js/physics/ai.js');
    r.local.driver = createDriver(G.track, r.plan, r.local.v, { skill: 1 });
    for (let i = 0; i < 120 * 600 && !r.local.finished; i++) r.step(r.DT, null);
  });
  await page.waitForTimeout(6500);
  ok(await page.isVisible('#results'), 'Ergebnisbildschirm nach dem Zieleinlauf');
  await page.screenshot({ path: `${out}/results.png` });
  ok(errors.length === 0, 'keine Fehler im Rennen' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  await page.close();
}

console.log('Handy quer: Touch-Steuerung');
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/turborush-evolution/?mock=1&autostart=1&seed=777&bots=5&quality=low', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__evo && window.__evo.G && window.__evo.G.race.phase === 'countdown', null, { timeout: 60000 });
  ok(await page.evaluate(() => { const b = document.getElementById('touchGas'); return !b.hidden && b.classList.contains('is-rocket'); }), 'Countdown: Gas-Knopf trotz Auto-Gas sichtbar (Raketenstart)');
  ok(await page.evaluate(() => getComputedStyle(document.body).webkitUserSelect === 'none' || getComputedStyle(document.body).userSelect === 'none'), 'keine Textauswahl/Lupe im Rennen');
  await page.waitForFunction(() => window.__evo.G.race.phase === 'countdown' && window.__evo.G.race.t > -0.85, null, { timeout: 15000 });
  // Finger auf den Gas-Knopf legen und halten (echtes Touch-Ereignis über CDP)
  const gb = await page.locator('#touchGas').boundingBox();
  const cdp = await ctx.newCDPSession(page);
  const pt = [{ x: gb.x + gb.width / 2, y: gb.y + gb.height / 2, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await page.waitForFunction(() => window.__evo && window.__evo.G && window.__evo.G.race.phase === 'race', null, { timeout: 60000 });
  const mr = await page.evaluate(() => window.__evo.G.race.rocket.result);
  ok(mr === 'rocket', 'Raketenstart am Handy trotz Auto-Gas (' + mr + ')');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.getElementById('touchGas').hidden), 'nach dem Start: Gas-Knopf wieder ausgeblendet (Auto-Gas)');
  await page.waitForTimeout(2500);
  ok(await page.isVisible('#touchDrift'), 'Touch-Tasten sichtbar');
  const d = await page.evaluate(() => window.__evo.G.race.local.v.dist);
  ok(d > 3, `Auto-Gas auf Touch-Geräten (${d.toFixed(0)} m trotz Software-Renderer)`);
  await page.screenshot({ path: `${out}/mobile.png` });
  ok(errors.length === 0, 'keine Fehler auf dem Handy' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
}

await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden.`);
process.exit(failures ? 1 : 0);
