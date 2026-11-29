/**
 * Minigolf: echte Schwerkraft (Absturz, Loch) und Ball-Kollision.
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-minigolf-extras.mjs http://127.0.0.1:3100
 */
import { chromium } from 'playwright';
const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? '  ✓ ' : '  ✗ ') + m); };
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function open(name) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  await ctx.addInitScript(([n]) => { localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'low' })); localStorage.setItem('mgProfile', JSON.stringify({ name: n, color: 1 })); localStorage.setItem('mgSolo', JSON.stringify({ diff: 0, holes: 1, biome: 'mixed', maxStrokes: 'auto', timeLimit: 0 })); localStorage.setItem('mgLobby', JSON.stringify({ diff: 0, holes: 1, biome: 'mixed', maxStrokes: 'auto', timeLimit: 0, vis: 'private', coll: true })); }, [name]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/minigolf/?mock=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg, null, { timeout: 30000 });
  return { ctx, page, errors };
}
console.log('Schwerkraft');
{
  const P = await open('Solo');
  await P.page.click('#smLocal'); await P.page.evaluate(v => { window.__mg.seed = v; }, '777'); await P.page.click('#soloSetup [data-r="start"]');
  await P.page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play' && window.__mg.canShoot(), null, { timeout: 90000 });
  // Absturz: Ball seitlich weit neben die Bahn setzen und fallen lassen
  // (Stelle suchen, unter der auf dem ganzen Driftweg keine Bahn liegt – kompakte Bahnen können 8 Einheiten neben dem Abschlag weiterführen)
  const r = await P.page.evaluate(async () => {
    const G = window.__mg.G, b = G.ball, s0 = G.strokes, C = G.C;
    // (keine Bahn darunter und weit genug vom Bahnrand, sonst greift die Rückholhilfe; Starthöhe 2,6 über dem Gelände → messbarer freier Fall)
    const T = G.world.T;
    let spot = null;
    const clear = (x, z) => { let g = -Infinity; for (let t = -0.6; t <= 3.2; t += 0.2) for (const q of [-0.6, 0, 0.6]) { if (C.floorAt(x + t, z + q, 99) || T.edgeDist(x + t, z + q) < 2.5) return null; g = Math.max(g, T.height(x + t, z + q)); } return g; };
    for (const d of [8, 10, 12, 15, 18, 22]) { for (let k = 0; k < 24 && !spot; k++) { const a = k / 24 * Math.PI * 2, x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d, g = clear(x, z); if (g != null) spot = [x, z, g]; } if (spot) break; }
    b.rest = false; b.air = true; b.x = spot[0]; b.z = spot[1]; b.y = Math.max(b.y + 1.2, spot[2] + 2.6); b.vy = 0; b.vx = 0.6;
    const ys = []; let hit = null;
    for (let i = 0; i < 70; i++) { await new Promise(r => setTimeout(r, 50)); ys.push(b.y); if (G.fall && G.fall.t > 0.3 && !hit) hit = { y: b.y, vy: b.vy }; if (!b.out && i > 5 && b.rest) break; }
    return { ys, strokes: G.strokes - s0, out: b.out, rest: b.rest };
  });
  const falling = r.ys.slice(0, 8);
  const accel = (falling[0] - falling[3]) < (falling[4] - falling[7]);   // 2. Hälfte fällt schneller als die erste
  ok(r.strokes === 1, 'Absturz gibt genau einen Strafschlag (' + r.strokes + ')');
  ok(falling[3] < falling[0] - 0.2 && accel, 'Ball fällt beschleunigt (Gravitation), y: ' + falling.map(v => v.toFixed(2)).join(' '));
  await P.page.waitForTimeout(2500);
  const after = await P.page.evaluate(() => { const b = window.__mg.G.ball; return { rest: b.rest, out: b.out, y: b.y }; });
  ok(after.rest && !after.out, 'Ball liegt nach dem Absturz wieder an der Ruheposition');
  // Loch: Ball mit kleiner Geschwindigkeit über das Loch rollen
  const h = await P.page.evaluate(async () => {
    const G = window.__mg.G, b = G.ball, c = G.C.cup;
    const fr = G.C.frame(Math.max(0, G.C.length - 0.9));
    b.x = c.x - fr.tx * 0.45; b.z = c.z - fr.tz * 0.45; b.y = c.h + 0.11; b.vx = fr.tx * 0.9; b.vz = fr.tz * 0.9; b.rest = false; b.air = false;
    const ys = [];
    for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 40)); if (G.drop) ys.push(G.drop.y - c.h); if (G.drop && G.drop.rest) break; }
    return { holed: b.holed, ys, depth: ys.length ? Math.min(...ys) : 0 };
  });
  ok(h.holed, 'Ball wird eingelocht');
  ok(h.ys.length > 3 && h.depth < -0.08, 'Ball fällt per Physik in den Schacht (tiefster Punkt ' + h.depth.toFixed(2) + ')');
  ok(P.errors.length === 0, 'keine Seitenfehler ' + P.errors.join('|'));
  await P.ctx.close();
}
console.log('Ball-Kollision');
{
  const A = await open('Anna'), B = await open('Ben');
  await A.page.click('#smCreate');
  await A.page.waitForFunction(() => window.__mg.net.code, null, { timeout: 20000 });
  const code = await A.page.evaluate(() => window.__mg.net.code);
  await B.page.fill('#smCode', code); await B.page.click('#smJoin');
  await A.page.waitForFunction(() => window.__mg.net.players.length === 2, null, { timeout: 20000 });
  ok(await A.page.evaluate(() => document.querySelector('#lobby [data-sw]').getAttribute('aria-checked')) === 'true', 'Kollisions-Schalter in der Lobby an');
  await A.page.click('#lobby [data-r="start"]');
  await A.page.waitForFunction(() => window.__mg.S && window.__mg.S.ph === 'play' && window.__mg.canShoot() && window.__mg.G.others.size === 1, null, { timeout: 120000 });
  ok(await A.page.evaluate(() => window.__mg.S.cfg.coll === true), 'Match-Konfiguration enthält coll');
  const res = await A.page.evaluate(async () => {
    const G = window.__mg.G, b = G.ball, o = [...G.others.values()][0];
    b.vx = 0; b.vz = 0; b.rest = true;
    // Spielregel (main.js, ballCollisions): Kollision erst, wenn beide schon geschlagen haben
    G.strokes = Math.max(1, G.strokes); o.str = 1;
    const x0 = b.x;
    // fremder Ball rast von rechts auf den liegenden Ball zu
    // künstlichen Ball während der ganzen Prüfung festhalten (echte Ruhebilder des Mitspielers würden ihn sonst verdrängen)
    const inj = () => { o.sim = null; o.buf = [{ t: window.__mg.net.now() + 1e7, x: b.x + 0.18, y: b.y, z: b.z, vx: -3, vz: 0, m: 1 }]; };
    inj(); const iv = setInterval(inj, 30);
    await new Promise(r => setTimeout(r, 600));
    clearInterval(iv);
    return { vx: b.vx, moved: Math.abs(b.x - x0), rest: b.rest };
  });
  ok(res.moved > 0.02 || res.vx < -0.2, `Eigener Ball wird angestoßen (bewegt ${res.moved.toFixed(2)}, vx ${res.vx.toFixed(2)})`);
  await A.ctx.close(); await B.ctx.close();
}
await browser.close();
console.log(fails ? fails + ' Fehler' : 'alle bestanden');
process.exit(fails ? 1 : 0);
