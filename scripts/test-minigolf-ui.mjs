/**
 * Browser-Prüfung Minigolf (games/minigolf).
 *
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-minigolf-ui.mjs http://127.0.0.1:3100 [--no-mp]
 *
 *  Desktop: Startmenü, Solo-Einrichtung, Bahn lädt, Maus-Ziehen am Ball schlägt, Tastatur-Zielen,
 *           Autopilot locht 2 Bahnen ein, Zwischenwertung, Endergebnis mit Scorekarte, keine Fehler.
 *  Handy:   echtes Touch-Ziehen (CDP) im Schlagbereich schlägt, Ein-Finger-Ziehen außerhalb dreht die
 *           Kamera, Zwei-Finger-Pinch zoomt, Seite scrollt nicht, Hochformat-Hinweis.
 *  Online:  zwei Browser – Lobby, gleiche Bahn (Signatur), gleichzeitiges Spielen, fremder Ball
 *           sichtbar, Reconnect (Neuladen) behält Schläge, gemeinsamer Bahnwechsel, gleiche Wertung.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const withMp = !process.argv.includes('--no-mp');
const out = 'test-artifacts/minigolf';
mkdirSync(out, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 720 }, hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: opts.touch ? 2 : 1 });
  await ctx.addInitScript(([o]) => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'low' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name: o.name || 'Tester', color: o.color || 0 }));
      localStorage.setItem('mgSolo', JSON.stringify({ diff: o.diff ?? 1, holes: o.holes || 2, biome: 'mixed', maxStrokes: 'auto', timeLimit: 0 }));
      localStorage.setItem('mgLobby', JSON.stringify({ diff: 1, holes: 2, biome: 'mixed', maxStrokes: 'auto', timeLimit: 150, vis: 'private' }));
    } catch (_) {}
  }, [opts]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|AudioContext/i.test(m.text())) errors.push(m.text()); });
  await page.goto(base + '/games/minigolf/?mock=1' + (opts.query || ''), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg, null, { timeout: 30000 });
  return { ctx, page, errors, name: opts.name || 'Tester' };
}
const startSolo = async (P, seed) => {
  await P.page.click('#smLocal');
  if (seed) await P.page.evaluate(v => { window.__mg.seed = v; }, String(seed));
  await P.page.click('#soloSetup [data-r="start"]');
  await P.page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play' && window.__mg.canShoot(), null, { timeout: 90000 });
};
const waitRest = P => P.page.waitForFunction(() => { const G = window.__mg.G; return !G.ball || G.ball.rest || G.ball.holed || G.done; }, null, { timeout: 60000 });
/** Ein Schlag nach dem Löser (Autopilot). */
const autoShot = P => P.page.evaluate(async () => {
  const V = await import('/games/minigolf/js/course/validate.js');
  const { DIFFS } = await import('/games/minigolf/js/core/const.js');
  const G = window.__mg.G;
  const sol = V.solveCourse(G.C, DIFFS[G.info.diff], { start: G.ball, t0: window.__mg.gameTime() + 0.05, limit: 6, maxSims: 1200 });
  if (sol.ok) { const s = sol.line[0]; window.__mg.shootV(s.dx, s.dz, s.v); return true; }
  const fr = G.C.frame(G.ball.s + 3); window.__mg.shootV(fr.x - G.ball.x, fr.z - G.ball.z, 5); return false;
});
async function playHole(P, h, shots = 12) {
  await P.page.waitForFunction(hh => window.__mg.S && window.__mg.S.hole === hh && window.__mg.S.ph === 'play' && window.__mg.G && window.__mg.G.hole === hh && window.__mg.G.ball, h, { timeout: 120000 });
  for (let k = 0; k < shots; k++) {
    await P.page.waitForFunction(() => window.__mg.G.done || window.__mg.canShoot(), null, { timeout: 60000 });
    if (await P.page.evaluate(() => window.__mg.G.done)) break;
    await autoShot(P);
    await P.page.waitForTimeout(250);
    await waitRest(P);
  }
  return P.page.evaluate(() => ({ strokes: window.__mg.G.strokes, holed: !!(window.__mg.G.ball && window.__mg.G.ball.holed), sig: window.__mg.G.info.sig }));
}
const ballScreen = P => P.page.evaluate(() => {
  const G = window.__mg.G, v = new THREE.Vector3(G.ball.x, G.ball.y, G.ball.z).project(window.__mg.cam.camera);
  return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
});

console.log('Desktop');
{
  const P = await open({ holes: 2 });
  ok(await P.page.isVisible('#smLocal') && await P.page.isVisible('#smCreate'), 'Startmenü (GeoGuessr-Stil) mit Solo und Lobby');
  await startSolo(P, 4242);
  ok(await P.page.isVisible('#hud'), 'HUD sichtbar');
  const hud = await P.page.textContent('#hudHole');
  ok(/Bahn 1\/2/.test(hud), 'Bahnanzeige ' + hud);
  // Maus: am Ball greifen und zurückziehen
  const bs = await ballScreen(P);
  const before = await P.page.evaluate(() => window.__mg.G.strokes);
  await P.page.mouse.move(bs.x, bs.y); await P.page.mouse.down();
  await P.page.mouse.move(bs.x, bs.y + 60, { steps: 4 });
  ok(await P.page.isVisible('#power'), 'Kraftanzeige beim Zielen');
  await P.page.mouse.move(bs.x + 5, bs.y + 140, { steps: 6 });
  await P.page.screenshot({ path: `${out}/ui-aim.png` });
  await P.page.mouse.up();
  await P.page.waitForTimeout(300);
  ok(await P.page.evaluate(b => window.__mg.G.strokes === b + 1 && !window.__mg.G.ball.rest, before), 'Maus-Ziehen schlägt den Ball');
  await waitRest(P);
  // Tastatur
  if (await P.page.evaluate(() => window.__mg.canShoot())) {
    const n = await P.page.evaluate(() => window.__mg.G.strokes);
    await P.page.keyboard.press('ArrowUp'); await P.page.keyboard.press('ArrowLeft'); await P.page.keyboard.press('Space');
    await P.page.waitForTimeout(200);
    ok(await P.page.evaluate(m => window.__mg.G.strokes === m + 1, n), 'Pfeiltasten + Leertaste schlagen');
    await waitRest(P);
  }
  // Rest der Bahn per Autopilot
  const r1 = await playHole(P, 0);
  ok(r1.holed, `Bahn 1 eingelocht (${r1.strokes} Schläge)`);
  await P.page.waitForFunction(() => window.__mg.S.ph === 'holeEnd', null, { timeout: 20000 });
  // erst fällt der Ball ins Loch und die Meldung erscheint, danach kommt die Zwischenwertung
  ok(!(await P.page.isVisible('#holeEnd')), 'Zwischenwertung erscheint nicht sofort nach dem Einlochen');
  await P.page.waitForSelector('#holeEnd', { state: 'visible', timeout: 10000 });
  ok(true, 'Zwischenwertung nach Bahn 1');
  ok(await P.page.evaluate(s => window.__mg.S.P.me.sc[0] === s, r1.strokes), 'Host-Wertung = gezählte Schläge');
  await P.page.click('#heGo');
  const r2 = await playHole(P, 1);
  ok(r2.holed, `Bahn 2 eingelocht (${r2.strokes} Schläge)`);
  await P.page.waitForFunction(() => window.__mg.S.ph === 'final', null, { timeout: 30000 });
  await P.page.waitForSelector('#final', { state: 'visible', timeout: 10000 });
  await P.page.waitForTimeout(300);
  ok(await P.page.isVisible('#final') && (await P.page.locator('#finCard tr').count()) === 3, 'Endergebnis mit Scorekarte');
  await P.page.screenshot({ path: `${out}/ui-final.png` });
  await P.page.click('#finAgain');
  await P.page.waitForFunction(() => window.__mg.S.ph !== 'final' && window.__mg.S.hole === 0, null, { timeout: 30000 });
  ok(true, 'Revanche startet neues Match');
  ok(P.errors.length === 0, 'keine Seitenfehler' + (P.errors.length ? ': ' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.ctx.close();
}

console.log('Handy (Touch)');
{
  const P = await open({ touch: true, viewport: { width: 844, height: 390 }, holes: 3 });
  await startSolo(P, 99);
  const cdp = await P.ctx.newCDPSession(P.page);
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
  // Kamera drehen außerhalb des Schlagbereichs
  const yaw0 = await P.page.evaluate(() => window.__mg.cam.st.yawW);
  await touch('touchStart', [{ x: 120, y: 200 }]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: 120 + i * 25, y: 200 }]);
  await touch('touchEnd', []);
  const yaw1 = await P.page.evaluate(() => window.__mg.cam.st.yawW);
  ok(Math.abs(yaw1 - yaw0) > 0.3, 'Ein-Finger-Ziehen dreht die Kamera');
  ok(await P.page.evaluate(() => window.__mg.G.strokes === 0), 'Kameradrehen schlägt nicht');
  // Pinch-Zoom
  const d0 = await P.page.evaluate(() => window.__mg.cam.st.distW);
  await touch('touchStart', [{ x: 300, y: 200 }, { x: 500, y: 200 }]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: 300 - i * 15, y: 200 }, { x: 500 + i * 15, y: 200 }]);
  await touch('touchEnd', []);
  const d1 = await P.page.evaluate(() => window.__mg.cam.st.distW);
  ok(d1 < d0, `Zwei-Finger-Spreizen zoomt heran (${d0.toFixed(2)} → ${d1.toFixed(2)})`);
  await P.page.waitForTimeout(700);
  // Schlag per Touch-Ziehen
  const bs = await ballScreen(P);
  await touch('touchStart', [{ x: bs.x, y: bs.y }]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: bs.x - i * 3, y: bs.y + i * 18 }]);
  ok(await P.page.isVisible('#power'), 'Kraftanzeige beim Touch-Zielen');
  await P.page.screenshot({ path: `${out}/ui-phone-aim.png` });
  await touch('touchEnd', []);
  await P.page.waitForTimeout(250);
  ok(await P.page.evaluate(() => window.__mg.G.strokes === 1), 'Touch-Ziehen schlägt den Ball');
  ok(await P.page.evaluate(() => scrollY === 0 && document.scrollingElement.scrollTop === 0), 'Seite scrollt nicht');
  await waitRest(P);
  // Abbrechen: zurück zum Ball ziehen
  if (await P.page.evaluate(() => window.__mg.canShoot())) {
    const b2 = await ballScreen(P);
    await touch('touchStart', [{ x: b2.x, y: b2.y }]);
    await touch('touchMove', [{ x: b2.x, y: b2.y + 80 }]);
    await touch('touchMove', [{ x: b2.x + 2, y: b2.y + 4 }]);
    await touch('touchEnd', []);
    await P.page.waitForTimeout(200);
    ok(await P.page.evaluate(() => window.__mg.G.strokes === 1), 'Zurückziehen zum Ball bricht den Schlag ab');
  }
  await P.page.screenshot({ path: `${out}/ui-phone.png` });
  await P.page.setViewportSize({ width: 390, height: 844 });
  await P.page.waitForTimeout(400);
  ok(await P.page.isVisible('#portraitHint'), 'Hinweis im Hochformat');
  await P.page.screenshot({ path: `${out}/ui-phone-portrait.png` });
  ok(P.errors.length === 0, 'keine Seitenfehler' + (P.errors.length ? ': ' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.ctx.close();
}

if (withMp) {
  console.log('Online');
  const A = await open({ name: 'Anna', color: 2 }), B = await open({ name: 'Ben', color: 3 });
  await A.page.click('#smCreate');
  await A.page.waitForFunction(() => window.__mg.net.code, null, { timeout: 20000 });
  const code = await A.page.evaluate(() => window.__mg.net.code);
  await B.page.fill('#smCode', code); await B.page.click('#smJoin');
  await A.page.waitForFunction(() => window.__mg.net.players.length === 2, null, { timeout: 20000 });
  ok(true, 'Lobby ' + code + ': zwei Spieler');
  await A.page.click('#lobby [data-r="start"]');
  await Promise.all([A, B].map(P => P.page.waitForFunction(() => window.__mg.S && window.__mg.S.ph === 'play' && window.__mg.G && window.__mg.G.ball && window.__mg.canShoot(), null, { timeout: 120000 })));
  const sigs = await Promise.all([A, B].map(P => P.page.evaluate(() => window.__mg.G.info.sig)));
  ok(sigs[0] === sigs[1], 'beide spielen dieselbe Bahn');
  // gleichzeitig schlagen
  await Promise.all([autoShot(A), autoShot(B)]);
  // Der fremde Ball wird aus den Schlagdaten nachgebildet (kein Positionsstrom): er muss sich bei A sichtbar bewegen
  const p0 = await A.page.evaluate(() => { const o = [...window.__mg.G.others.values()][0]; return o && o.x != null ? [o.x, o.z] : null; });
  await A.page.waitForTimeout(500);
  const seen = await A.page.evaluate(p => { const o = [...window.__mg.G.others.values()][0]; return { moved: o && p ? Math.hypot(o.x - p[0], o.z - p[1]) : 0, sim: !!(o && o.sim), buf: o ? o.buf.length : 0 }; }, p0);
  ok(seen.moved > 0.05 && (seen.sim || seen.buf > 1), `fremder Ball bewegt sich live (${seen.moved.toFixed(2)} in 0,5 s, ${seen.sim ? 'Nachbildung' : 'Bilder'})`);
  await A.page.screenshot({ path: `${out}/ui-mp.png` });
  await Promise.all([waitRest(A), waitRest(B)]);
  // Reconnect: Ben lädt neu
  const bStrokes = await B.page.evaluate(() => window.__mg.G.strokes);
  await B.page.reload({ waitUntil: 'domcontentloaded' });
  await B.page.waitForFunction(() => window.__mg && window.__mg.G && window.__mg.G.ball && window.__mg.S && window.__mg.S.ph === 'play', null, { timeout: 60000 });
  const bAfter = await B.page.evaluate(() => window.__mg.G.strokes);
  ok(bAfter === bStrokes, `Reconnect behält die Schläge (${bStrokes} → ${bAfter})`);
  const [ra, rb] = await Promise.all([playHole(A, 0), playHole(B, 0)]);
  ok(ra.holed && rb.holed, 'beide lochen Bahn 1 ein');
  await Promise.all([A, B].map(P => P.page.waitForFunction(() => window.__mg.S.ph === 'holeEnd' || window.__mg.S.hole === 1, null, { timeout: 30000 })));
  await Promise.all([A, B].map(P => P.page.waitForFunction(() => window.__mg.S.hole === 1 && window.__mg.G.hole === 1, null, { timeout: 90000 })));
  ok(true, 'gemeinsamer Wechsel auf Bahn 2');
  await Promise.all([playHole(A, 1), playHole(B, 1)]);
  await Promise.all([A, B].map(P => P.page.waitForFunction(() => window.__mg.S.ph === 'final', null, { timeout: 40000 })));
  const ws = await Promise.all([A, B].map(P => P.page.evaluate(() => JSON.stringify(Object.entries(window.__mg.S.P).map(([id, p]) => [p.n, p.sc])))));
  ok(ws[0] === ws[1], 'beide sehen dieselbe Endwertung ' + ws[0]);
  await A.page.screenshot({ path: `${out}/ui-mp-final.png` });
  ok(A.errors.length + B.errors.length === 0, 'keine Seitenfehler' + ([...A.errors, ...B.errors].length ? ': ' + [...A.errors, ...B.errors].slice(0, 3).join(' | ') : ''));
  await A.ctx.close(); await B.ctx.close();
}

await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
