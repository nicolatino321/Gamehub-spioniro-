/**
 * Minigolf-Screenshots zur Sichtprüfung (Entwicklungswerkzeug).
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/minigolf-shots.mjs [http://127.0.0.1:3100] [archetypen,kommagetrennt] [seed] [ausgabeordner]
 * Je Archetyp: Kamera hinter dem Ball + Bahnübersicht.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const archs = (process.argv[3] || 'straight,jump,bridge,tunnel,spiral').split(',');
const seed = process.argv[4] || '4242';
const out = process.argv[5] || 'test-artifacts/minigolf/audit';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const arch of archs) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'medium' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name: 'Tester', color: 0 }));
      localStorage.setItem('mgSolo', JSON.stringify({ diff: 2, holes: 3, biome: 'mixed', maxStrokes: 'auto', timeLimit: 0 }));
    } catch (_) {}
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/games/minigolf/?mock=1&arch=${arch}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg, null, { timeout: 30000 });
  await page.click('#smLocal');
  await page.evaluate(v => { window.__mg.seed = v; }, seed);
  await page.click('#soloSetup [data-r="start"]');
  await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play', null, { timeout: 90000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${arch}-ball.png` });
  await page.evaluate(() => { const m = window.__mg; m.cam.setMode('overview', m.G.C.bounds); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${arch}-over.png` });
  console.log(arch, errors.length ? errors : 'ok');
  await ctx.close();
}
await browser.close();
