/**
 * Startseiten und Hub-Kacheln fotografieren (Entwicklungswerkzeug für Design-Vergleiche).
 *   node scripts/shots-start-pages.mjs [http://127.0.0.1:3000] [ausgabeordner] [spiele,komma]
 * Je Spiel: Startseite Desktop (1280×800) + Smartphone (390×844); dazu die Hub-Kacheln der Spiele.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const out = process.argv[3] || 'test-artifacts/start-pages';
const games = (process.argv[4] || 'minigolf,billiard,uno,one-in-a-million').split(',');
const HUB_ID = { minigolf: 'minigolf', billiard: 'billiard', uno: 'uno', 'one-in-a-million': 'oiam' };
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const init = () => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} };
for (const [name, vp] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: name === 'phone' ? 2 : 1, serviceWorkers: 'block', isMobile: name === 'phone', hasTouch: name === 'phone' });
  await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  for (const g of games) {
    await page.goto(`${base}/games/${g}/`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${out}/${g}-${name}.png` });
  }
  // Hub-Kacheln
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1500);
  for (const g of games) {
    const id = HUB_ID[g] || g;
    const card = page.locator(`[data-id="${id}"], [data-game="${id}"], a[href="/games/${g}/"]`).first();
    if (await card.count()) { await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await card.screenshot({ path: `${out}/hub-${g}-${name}.png` }).catch(() => {}); }
    else console.log('Kachel nicht gefunden:', g);
  }
  if (errors.length) console.log(name, 'Seitenfehler:', errors.slice(0, 3));
  await ctx.close();
}
await browser.close();
console.log('fertig →', out);
