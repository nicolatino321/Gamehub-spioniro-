/**
 * Nahaufnahmen der Spielelemente (Entwicklungswerkzeug): sucht Bahnen mit Förderband, Eis, Pendel, Karussell,
 * Hindernissen und Rampen und fotografiert jedes Element einmal aus der Nähe.
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/minigolf-feature-shots.mjs [http://127.0.0.1:3100] [ausgabeordner] [seeds-anzahl=12] [welt]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = process.argv[3] || 'test-artifacts/minigolf/features';
const SEEDS = Number(process.argv[4]) || 12;
const biome = process.argv[5] || 'mixed';
mkdirSync(out, { recursive: true });
const WANT = (process.argv[6] || 'conveyor,ice,sand,pendulum,orbiter,spinner,slider,gate,windmill,post,bumper,block,rock,ramp,open,tunnel,boost,step').split(',');
const done = new Set();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (let seed = 1; seed <= SEEDS && done.size < WANT.length; seed++) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 650 } });
  await ctx.addInitScript(([b]) => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'medium' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name: 'Tester', color: 0 }));
      localStorage.setItem('mgSolo', JSON.stringify({ diff: 3, holes: 3, biome: b, maxStrokes: 'auto', timeLimit: 0 }));
      localStorage.setItem('mgZoneSeen', JSON.stringify({ ice: 1, sand: 1, conveyor: 1, boost: 1 }));
      localStorage.setItem('mgRampSeen', '9');
    } catch (_) {}
  }, [biome]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/games/minigolf/?mock=1${process.argv[7] ? '&arch=' + process.argv[7] : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg, null, { timeout: 30000 });
  await page.click('#smLocal');
  await page.evaluate(v => { window.__mg.seed = v; }, String(seed * 977));
  await page.click('#soloSetup [data-r="start"]');
  await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play', null, { timeout: 90000 });
  await page.waitForTimeout(800);
  const found = await page.evaluate(() => {
    const C = window.__mg.G.C, list = [];
    for (const z of C.zones) list.push({ k: z.t, x: C.pointAt(z.s, z.u)[0], z: C.pointAt(z.s, z.u)[1], y: C.pointAt(z.s, z.u)[2] });
    for (const d of C.dyn) list.push({ k: d.t, x: d.x, z: d.z, y: d.h });
    for (const o of C.obst) { const x = o.x ?? (o.pts ? o.pts[0][0] : 0), z = o.z ?? (o.pts ? o.pts[0][1] : 0); list.push({ k: o.t === 'wedge' ? 'block' : o.t, x, z, y: o.h }); }
    for (let i = 0; i < C.fl.length; i++) if (C.fl[i] & 6) { list.push({ k: 'open', x: C.S[i].x, z: C.S[i].z, y: C.S[i].h }); break; }
    for (let i = 0; i < C.fl.length; i++) if (C.fl[i] & 16) { list.push({ k: 'tunnel', x: C.S[i].x, z: C.S[i].z, y: C.S[i].h }); break; }
    for (const z of C.zones) if (z.t === 'boost') { const q = C.pointAt(z.s, z.u); list.push({ k: 'boost', x: q[0], z: q[1], y: q[2] }); break; }
    for (let i = 1; i < C.S.length; i++) if (C.S[i].drop) { list.push({ k: 'step', x: C.S[i].x, z: C.S[i].z, y: C.S[i].h }); break; }
    for (const r of C.ramps || []) list.push({ k: 'ramp', x: r.x + r.tx * (r.dA + 1), z: r.z + r.tz * (r.dA + 1), y: r.hb });
    return list;
  });
  for (const f of found) {
    if (!WANT.includes(f.k) || done.has(f.k)) continue;
    done.add(f.k);
    await page.evaluate(f => {
      const m = window.__mg;
      m.cam.setMode('overview', m.G.C.bounds);
      m.cam.st.want.set(f.x, f.y, f.z); m.cam.st.target.set(f.x, f.y, f.z);
      m.cam.st.distW = f.k === 'ramp' || f.k === 'tunnel' ? 6 : 3.6; m.cam.st.dist = m.cam.st.distW; m.cam.st.pitchW = 0.75; m.cam.st.pitch = 0.75; m.cam.st.yawW = 0.6; m.cam.st.yaw = 0.6;
    }, f);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${f.k}.png` });
    console.log('Foto', f.k, '(Seed ' + seed * 977 + ')');
  }
  if (errors.length) console.log('Fehler', errors);
  await ctx.close();
}
console.log('Nicht gefunden:', WANT.filter(k => !done.has(k)).join(', ') || '–');
await browser.close();
