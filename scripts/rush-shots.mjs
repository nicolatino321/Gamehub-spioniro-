// Spioniro Rush: Screenshots typischer Streckenstellen je Welt (Wagenreihe, Balken, Gegenzug, Seitenwände).
//   node scripts/serve-local.mjs 3100 &
//   node scripts/rush-shots.mjs http://127.0.0.1:3100 [phone]
// Ergebnis: test-artifacts/rush/shot-<welt>-<art>.png
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = (process.argv[2] || '').replace(/\/$/, '');
const phone = process.argv[3] === 'phone';
if (!base) { console.error('Test-URL angeben'); process.exit(2); }
mkdirSync('test-artifacts/rush', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(phone
  ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
  : { viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('Fehler:', e.message));
await page.goto(base + '/games/rush/?mock=1&seed=4242', { waitUntil: 'load' });
await page.waitForFunction(() => window.__rush && window.__rush.screen === 'menu');
await page.click('#btnPlay');
await page.waitForFunction(() => window.__rush.screen === 'play');
await page.evaluate(() => window.__rush.bot(true));

// Für jede Welt: erst eine Wagenreihe (mit Rampe), dann einen Balken suchen und kurz davor anhalten
const seen = new Set();
for (let guard = 0; guard < 400 && seen.size < 12; guard++) {
  const want = await page.evaluate((seen) => {
    const r = window.__rush.run, p = r.P.d;
    const w = r.gen.worldAt(p + 40).id;
    const list = r.gen.obs.filter(o => o.d0 > p + 30 && o.d0 < p + 120);
    const pick = (kind, test) => list.find(test);
    const c = {
      wagons: pick('wagons', o => o.kind === 'wagon' && o.skin === 'wagon' && r.gen.obs.some(q => q.kind === 'ramp' && q.lane === o.lane && Math.abs(q.d1 - o.d0) < 0.01)),
      beam: pick('beam', o => o.kind === 'high' && o.skin !== 'gate' && o.top != null),
      train: pick('train', o => o.kind === 'train'),
    };
    for (const k in c) if (c[k] && !seen.includes(w + '-' + k)) return { key: w + '-' + k, d: c[k].d0 - (k === 'train' ? 28 : 22), w };
    return null;
  }, [...seen]);
  if (want) {
    seen.add(want.key);
    await page.evaluate(d => { const r = window.__rush.run; while (r.P.d < d && !r.R.over) window.__rush.fast(0.25); window.__rush.pause(); }, want.d);
    await page.addStyleTag({ content: '#pause{display:none!important}' }).catch(() => {});
    await page.waitForTimeout(250);
    await page.screenshot({ path: `test-artifacts/rush/shot-${phone ? 'phone-' : ''}${want.key}.png` });
    console.log('Bild', want.key);
    await page.evaluate(() => window.__rush.resume());
    await page.waitForFunction(() => window.__rush.screen === 'play' || window.__rush.screen === 'count', null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => window.__rush.screen === 'play', null, { timeout: 8000 }).catch(() => {});
  }
  const over = await page.evaluate(() => { const r = window.__rush.run; if (r.R.over) return true; window.__rush.fast(8); return false; });
  if (over) break;
}
await browser.close();
