/**
 * Minigolf im Handy-Format (Entwicklungswerkzeug): Menü, Solo-Einrichtung, Spiel in Hoch- und Querformat, Fehler/Warnungen.
 *   node scripts/minigolf-phone-shots.mjs [http://127.0.0.1:3100] [ausgabeordner]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = process.argv[3] || 'test-artifacts/minigolf/phone';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, w, h] of [['hoch', 390, 844], ['quer', 844, 390]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  await ctx.addInitScript(() => { try { localStorage.setItem('mgProfile', JSON.stringify({ name: 'Handy', color: 3 })); } catch (_) {} });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/favicon|AudioContext|GPU stall|swiftshader|GL Driver/i.test(m.text())) errs.push(m.type() + ' ' + m.text().slice(0, 200)); });
  await page.goto(`${base}/games/minigolf/?mock=1`, { waitUntil: 'domcontentloaded' });
  try { await page.waitForFunction(() => window.__mg, null, { timeout: 30000 }); } catch (e) { console.log(name, 'Spiel startet nicht! Meldungen:', errs, 'URL:', page.url()); await page.screenshot({ path: `${out}/${name}-0-fehler.png` }); await ctx.close(); continue; }
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${name}-1-start.png` });
  await page.tap('#smLocal'); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}-2-solo.png` });
  const sc = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, screenScroll: document.querySelector('.mp-screen-menu') && [document.querySelector('.mp-screen-menu').scrollHeight, document.querySelector('.mp-screen-menu').clientHeight] }));
  console.log(name, 'Layout', JSON.stringify(sc));
  await page.tap('#soloSetup [data-r="start"]');
  await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play', null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${name}-3-spiel.png` });
  console.log(name, errs.length ? errs.slice(0, 8) : 'keine Fehler');
  await ctx.close();
}
await browser.close();
