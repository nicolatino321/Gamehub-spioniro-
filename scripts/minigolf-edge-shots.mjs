/**
 * Tiefe Seitenaufnahmen entlang der Bahnränder (Entwicklungswerkzeug): findet Stellen, an denen die Bahn
 * nicht sauber mit der Landschaft verbunden ist (Lücken, schwebende Teile).
 *   node scripts/minigolf-edge-shots.mjs [http://127.0.0.1:3100] [ausgabeordner] [bahnen=6] [welt] [archetyp]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = process.argv[3] || 'test-artifacts/minigolf/edges';
const N = Number(process.argv[4]) || 6;
const biome = process.argv[5] || 'mixed';
const arch = process.argv[6] || '';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (let k = 1; k <= N; k++) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  await ctx.addInitScript(([b]) => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'medium' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name: 'Tester', color: 0 }));
      localStorage.setItem('mgSolo', JSON.stringify({ diff: 2, holes: 3, biome: b, maxStrokes: 'auto', timeLimit: 0 }));
    } catch (_) {}
  }, [biome]);
  const page = await ctx.newPage();
  await page.goto(`${base}/games/minigolf/?mock=1${arch ? '&arch=' + arch : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg, null, { timeout: 30000 });
  await page.click('#smLocal');
  await page.evaluate(v => { window.__mg.seed = v; }, String(k * 313));
  await page.click('#soloSetup [data-r="start"]');
  await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play', null, { timeout: 90000 });
  await page.waitForTimeout(500);
  const n = await page.evaluate(() => window.__mg.G.C.S.length);
  for (const [j, f] of [[1, 0.25], [2, 0.55], [3, 0.85]]) {
    await page.evaluate(([f]) => {
      const m = window.__mg, C = m.G.C, i = Math.floor(C.S.length * f), p = C.S[i];
      m.cam.setMode('overview', C.bounds);
      const t = [p.x + p.nx * p.w * 0.5, p.h2, p.z + p.nz * p.w * 0.5];
      m.cam.st.want.set(...t); m.cam.st.target.set(...t);
      m.cam.st.distW = 3.4; m.cam.st.dist = 3.4; m.cam.st.pitchW = 0.2; m.cam.st.pitch = 0.2;
      const yaw = Math.atan2(p.nx, p.nz) + 0.3; m.cam.st.yawW = yaw; m.cam.st.yaw = yaw;
    }, [f]);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/h${k}-${j}.png` });
  }
  console.log('Bahn', k, 'Stützpunkte', n);
  await ctx.close();
}
await browser.close();
