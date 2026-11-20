/** Fotos der fünf Autos in der Solo-Auswahl (Entwicklungswerkzeug). node scripts/evo-car-shots.mjs [base] [out] */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = process.argv[3] || 'test-artifacts/evo-cars';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const type of ['hatch', 'coupe', 'monster', 'van', 'racer']) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  await ctx.addInitScript(t => { try { localStorage.setItem('trevoProfile', JSON.stringify({ name: 'X', type: t, color: 0 })); localStorage.setItem('trevoPrefs', JSON.stringify({ quality: 'low' })); } catch (_) {} }, type);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(`${base}/games/turborush-evolution/?mock=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#smLocal');
  await page.click('#smLocal');
  await page.waitForTimeout(1500);
  const box = await (await page.$('#setupCarCanvas')).boundingBox();
  await page.screenshot({ path: `${out}/${type}.png`, clip: box });
  console.log(type, errs.length ? errs : 'ok');
  await ctx.close();
}
await browser.close();
