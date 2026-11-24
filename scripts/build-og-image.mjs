// Vorschaubild für geteilte Links (Open Graph / Twitter), 1200×630: node scripts/build-og-image.mjs
// Läuft über den lokalen Server, damit die Hausschriften (Fredoka/Nunito) geladen werden.
//   npm run serve   dann:   node scripts/build-og-image.mjs [http://127.0.0.1:3000]
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const out = fileURLToPath(new URL('../og-image.png', import.meta.url));
const letter = 'M91 27Q75 15 53 20Q30 24 31 44Q32 61 60 64L72 66Q83 70 74 77Q63 86 39 73L29 93Q52 109 78 101Q104 94 101 74Q99 56 73 52L59 50Q49 48 54 42Q63 34 82 45Z';
const star = 'M100 13L104 23L115 27L104 31L100 42L96 31L85 27L96 23Z';
const logo = `<svg viewBox="0 0 128 128" width="250" height="250"><rect width="128" height="128" rx="30" fill="#3d2f73" stroke="#150f2b" stroke-width="5"/><path d="${letter}" fill="#150f2b" stroke="#150f2b" stroke-width="9" stroke-linejoin="round" transform="translate(0 5)"/><path d="${letter}" fill="#ff5fa2" stroke="#150f2b" stroke-width="5" stroke-linejoin="round"/><path d="${star}" fill="#ffd23f" stroke="#150f2b" stroke-width="3" stroke-linejoin="round"/></svg>`;
const chips = ['Imposter', 'Zeichnen & Raten', 'Wordle', 'GeoGuessr', 'Turbo Rush', 'UNO'];
const colors = ['#8a63ff', '#e879f9', '#3ddc84', '#4fb6ff', '#ffb03f', '#ff5a6e'];

const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${base}/cartoon.css">
<style>
  html,body{margin:0;width:1200px;height:630px;overflow:hidden}
  body{background:#2b2152;background-image:radial-gradient(rgba(255,255,255,.07) 2.5px,transparent 3px);background-size:30px 30px;
    font-family:'Nunito',system-ui,sans-serif;color:#fff7ea;display:flex;align-items:center;gap:64px;padding:0 84px;box-sizing:border-box}
  .logo{flex:0 0 auto;filter:drop-shadow(0 10px 0 #150f2b)}
  h1{margin:0 0 10px;font:700 104px/1 'Fredoka',sans-serif;letter-spacing:-.01em;
     background:linear-gradient(90deg,#ffd23f,#ff8f3d 45%,#ff5fa2);-webkit-background-clip:text;background-clip:text;color:transparent;
     filter:drop-shadow(3px 0 0 #150f2b) drop-shadow(-3px 0 0 #150f2b) drop-shadow(0 3px 0 #150f2b) drop-shadow(0 -3px 0 #150f2b) drop-shadow(0 7px 0 #150f2b)}
  p{margin:0 0 30px;font:800 38px/1.2 'Nunito',sans-serif;color:#fff7ea}
  .chips{display:flex;flex-wrap:wrap;gap:12px;max-width:700px}
  .chip{padding:9px 18px;border:4px solid #150f2b;border-radius:999px;font:700 25px/1 'Fredoka',sans-serif;color:#150f2b;box-shadow:0 5px 0 #150f2b}
</style></head><body>
  <div class="logo">${logo}</div>
  <div><h1>spioniro.de</h1><p>Kostenlose Partyspiele &amp; Browserspiele</p>
  <div class="chips">${chips.map((c, i) => `<span class="chip" style="background:${colors[i]}">${c.replace('&', '&amp;')}</span>`).join('')}</div></div>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(base + '/404.html'); // gleicher Ursprung → Schriften dürfen laden
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, type: 'png' });
  console.log('og-image.png geschrieben');
} finally {
  await browser.close();
}
