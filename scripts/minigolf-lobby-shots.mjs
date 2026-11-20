/**
 * Screenshots der Minigolf-Menüs/Lobby in mehreren Fenstergrößen (Entwicklungswerkzeug).
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/minigolf-lobby-shots.mjs [http://127.0.0.1:3100] [ausgabeordner] [spiel: minigolf|turborush-evolution]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const out = process.argv[3] || 'test-artifacts/minigolf/lobby';
const game = process.argv[4] || 'minigolf';
mkdirSync(out, { recursive: true });
const SIZES = [['pc', 1280, 720], ['ipad-quer', 1180, 820], ['ipad-hoch', 820, 1180], ['handy', 390, 844]];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, w, h] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'low' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name: 'Nico', color: 9 }));
      localStorage.setItem('mgLobby', JSON.stringify({ diff: 1, holes: 6, biome: 'mixed', maxStrokes: 'auto', timeLimit: 120, vis: 'private', coll: true }));
    } catch (_) {}
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/games/${game}/?mock=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#smCreate', { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${game}-${name}-start.png` });
  await page.click('#smLocal');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${game}-${name}-solo.png` });
  await page.goto(`${base}/games/${game}/?mock=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#smCreate', { timeout: 30000 });
  await page.click('#smCreate');
  await page.waitForSelector('#lobby:not([hidden]) [data-r="players"] .lp', { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${game}-${name}-lobby.png` });
  const mine = await page.$('#lobby [data-myball]');
  if (mine) { await mine.click(); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${game}-${name}-lobby-ball.png` }); }
  console.log(name, errors.length ? errors : 'ok');
  await ctx.close();
}
await browser.close();
