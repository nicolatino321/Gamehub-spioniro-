// Ladezeit messen (Doku: docs/SEO_UND_SICHERHEIT.md, Punkt „Ladezeit unter 2 Sek.“)
//   node scripts/measure-load.mjs [basis-url] [pfad …]
// Misst je Seite FCP, LCP, DOMContentLoaded und load – einmal ungedrosselt (Desktop) und einmal
// mit gedrosseltem Netz (≈ mobiles 4G: 9 Mbit/s, 1,5 Mbit/s hoch, 170 ms RTT) und 4× langsamerer CPU.
// Jeder Lauf mit leerem Cache (erster Besuch = schlechtester Fall).
import { chromium } from 'playwright';

const base = (process.argv[2] || 'https://spioniro.de').replace(/\/$/, '');
const paths = process.argv.slice(3).length ? process.argv.slice(3) : ['/', '/games/wordle/', '/games/uno/', '/games/blockboom/'];
const profiles = [
  { name: 'Desktop', viewport: { width: 1280, height: 800 }, net: null, cpu: 1 },
  { name: 'Mobil 4G', viewport: { width: 390, height: 844 }, net: { latency: 170, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 }, cpu: 4 },
];

const browser = await chromium.launch();
const rows = [];
try {
  for (const prof of profiles) {
    for (const path of paths) {
      const ctx = await browser.newContext({ viewport: prof.viewport, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      if (prof.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...prof.net });
      if (prof.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
      await page.addInitScript(() => {
        window.__lcp = 0;
        new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      });
      await page.goto(base + path, { waitUntil: 'load', timeout: 60000 });
      await page.waitForTimeout(1500);
      const m = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        const bytes = performance.getEntriesByType('resource').reduce((s, r) => s + (r.transferSize || 0), nav.transferSize || 0);
        return { fcp: fcp ? fcp.startTime : 0, lcp: window.__lcp, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, kb: bytes / 1024, n: performance.getEntriesByType('resource').length + 1 };
      });
      rows.push({ profil: prof.name, seite: path, ...m });
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
const s = ms => (ms / 1000).toFixed(2) + ' s';
console.log(`Basis: ${base}\n`);
console.log('Profil     Seite                  FCP      LCP      DCL      load     Anfragen  Übertragen');
for (const r of rows) console.log(`${r.profil.padEnd(10)} ${r.seite.padEnd(22)} ${s(r.fcp).padEnd(8)} ${s(r.lcp).padEnd(8)} ${s(r.dcl).padEnd(8)} ${s(r.load).padEnd(8)} ${String(r.n).padEnd(9)} ${Math.round(r.kb)} KB`);
