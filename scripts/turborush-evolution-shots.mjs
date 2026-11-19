/**
 * Bildprüfung der Streckenelemente von Turbo Rush Evolution.
 * Setzt das eigene Auto per Test-Schnittstelle vor Tunnel, Brücken, Schanzen,
 * Steilkurven und die Achter-Kreuzung und speichert je ein Bild.
 *
 *   node scripts/turborush-evolution-shots.mjs http://127.0.0.1:3100 [seed,seed,…]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const seeds = (process.argv[3] || '').split(',').filter(Boolean);
const out = 'test-artifacts/turborush-evolution/shots';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('pageerror', e.message));

const jobs = seeds.length ? seeds.map(s => ({ seed: Number(s) })) : [
  { seed: 101, biome: 'alpine', layout: 'eight', difficulty: 2 },
  { seed: 202, biome: 'canyon', layout: 'circuit', difficulty: 3 },
  { seed: 303, biome: 'alpine', layout: 'circuit', difficulty: 1 },
  { seed: 404, biome: 'snow', layout: 'eight', difficulty: 2 },
];
for (const job of jobs) {
  const q = new URLSearchParams({ mock: '1', autostart: '1', seed: String(job.seed), bots: '3', quality: 'high', ...(job.biome ? { biome: job.biome } : {}), ...(job.layout ? { layout: job.layout } : {}), ...(job.difficulty != null ? { difficulty: String(job.difficulty) } : {}) });
  await page.goto(`${base}/games/turborush-evolution/?${q}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__evo && window.__evo.G && window.__evo.G.race.phase === 'race', null, { timeout: 90000 });
  const spots = await page.evaluate(() => {
    const G = window.__evo.G, f = G.track.features, list = [];
    if (f.tunnels[0]) list.push(['tunnel-entry', f.tunnels[0].s0 - 40], ['tunnel-inside', f.tunnels[0].s0 + 30]);
    const vb = f.bridges.find(b => !b.overpass); if (vb) list.push(['bridge', vb.s0 - 30]);
    if (f.jumps[0]) list.push(['jump', f.jumps[0].s0 - 30]);
    if (f.banked[0]) list.push(['banked', f.banked[0].s0 + 5]);
    if (f.crossing) list.push(['crossing-low', f.crossing.sLower - 45], ['crossing-up', f.crossing.sUpper - 45]);
    if (f.rollers[0]) list.push(['rollers', f.rollers[0].s0 - 20]);
    if (f.itemRows[0]) list.push(['items', f.itemRows[0].s - 25]);
    list.push(['start', G.track.L - 30]);
    return { list, biome: G.track.biome.id, kind: G.track.kind };
  });
  for (const [name, s] of spots.list) {
    await page.evaluate(async (s) => {
      const G = window.__evo.G; const { placeOnGrid } = await import('/games/turborush-evolution/js/physics/vehicle.js');
      const v = G.race.local.v; placeOnGrid(v, s, 0); v.vF = 22; v.vx = Math.sin(v.yaw) * 22; v.vz = Math.cos(v.yaw) * 22;
      G.cam.reset();
    }, s);
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${out}/${job.seed}-${spots.biome}-${name}.png` });
    console.log('shot', job.seed, spots.biome, spots.kind, name);
  }
}
await browser.close();
