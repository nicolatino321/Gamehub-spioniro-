/**
 * Minigolf: Anschluss von Bahn und Gelände (Entwicklungswerkzeug + Prüfung).
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-minigolf-edges.mjs [formen,komma] [seeds,komma] [welten,komma]
 * Zählt je Bahnform (1) Stellen, an denen das Gelände die Spielfläche durchstößt (muss 0 sein) und (2) Randpunkte, an denen
 * das Gelände neben der Bande steil abfällt (bei Brücken, Spiralen und Rampen gewollt; sonst sollte es 0 sein).
 */
import { chromium } from 'playwright';
const base = 'http://127.0.0.1:3100';
const archs = (process.argv[2] || 'straight,scurve,serpentine,loop,spiral,terraces,ramps,split,tunnel,bridge,gauntlet,jump,uturn,banked').split(',');
const seeds = (process.argv[3] || '313,626,939').split(',');
const biomes = (process.argv[4] || 'snow').split(',');
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const total = {};
for (const biome of biomes) for (const arch of archs) {
  for (const seed of seeds) {
    const ctx = await browser.newContext({ viewport: { width: 500, height: 400 } });
    await ctx.addInitScript(([b]) => { try { localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'low' })); localStorage.setItem('mgProfile', JSON.stringify({ name: 'T', color: 0 })); localStorage.setItem('mgSolo', JSON.stringify({ diff: 2, holes: 3, biome: b, maxStrokes: 'auto', timeLimit: 0 })); } catch (_) {} }, [biome]);
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log('pageerror', e.message));
    await page.goto(`${base}/games/minigolf/?mock=1&arch=${arch}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__mg, null, { timeout: 30000 });
    await page.click('#smLocal');
    await page.evaluate(v => { window.__mg.seed = v; }, seed);
    await page.click('#soloSetup [data-r="start"]');
    await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play', null, { timeout: 90000 });
    const r = await page.evaluate(() => {
      const G = window.__mg.G, C = G.C, T = G.world.T, S = C.S, fl = C.fl, N = S.length;
      const out = { poke: 0, pokeMax: 0, nodes: 0, cliff: 0, cliffUnder: 0, high: 0, kinds: {}, worst: [] };
      for (let i = 1; i < N - 1; i++) {
        if (fl[i] & 1) continue;
        if (!(fl[i] & (8 | 1024 | 2048 | 16))) {
          const p = S[i]; const L = C.edgeL[i], Rr = C.edgeR[i];
          for (const q of [0.1, 0.5, 0.9]) {
            const x = Rr[0] + (L[0] - Rr[0]) * q, z = Rr[1] + (L[1] - Rr[1]) * q;
            if (C.floorAt(x, z, p.h2 - 1.0) && C.floorAt(x, z, p.h2 - 1.0).h !== undefined && Math.abs(C.floorAt(x, z, p.h2 - 1.0).h - p.h2) > 0.3) continue;
            const over = T.height(x, z) - (p.h2 - 0.02);
            if (over > 0) { out.poke++; out.pokeMax = Math.max(out.pokeMax, over); }
          }
        }
        for (const side of [1, -1]) {
          if (fl[i] & (side > 0 ? 2 : 4)) continue;
          const E = side > 0 ? C.edgeL[i] : C.edgeR[i], p = S[i], hb = p.h2 + side * (p.bk || 0);   // Steilkurve: Randhöhe
          const nx = p.nx * side, nz = p.nz * side;
          // andere Bahn daneben (auch tiefer gelegen: kompakte Bahnen mit Höhen haben dort einen gewollten Hang zwischen den Ebenen)
          if ([0.9, 2.2, 3.3, 4.4].some(d => C.floorAt(E[0] + nx * d, E[1] + nz * d, hb + 0.45))) continue;
          const drop = d => hb - T.height(E[0] + nx * (0.13 + d), E[1] + nz * (0.13 + d));
          const d6 = drop(0.6), d15 = drop(1.5), d3 = drop(3);
          out.nodes++;
          const bad = d6 > 1.0 || d15 > 1.8 || d3 > 3.0;
          if (bad) {
            out.cliff++;
            // Auslauf vor/nach einer Brücke zählt zur Brücke: in der Nähe oder wenn das Gelände dort von der Brückenschlucht bestimmt wird
            const ex = T.explain ? T.explain(E[0] + nx * 0.73, E[1] + nz * 0.73) : null;
            const nearBr = Array.from({ length: 29 }, (_, q) => q - 14).some(d => fl[i + d] & 8) || (ex && ex.capK === 1);
            const kind = (nearBr ? 'bridge ' : '') + (fl[i] & 16 ? 'tunnel ' : '') + (fl[i] & 32 ? 'high ' : '') + (fl[i] & 64 ? 'kicker ' : '') + ((fl[i] | fl[i - 1]) & ~0 && C.under && C.under[i] ? 'under ' : '') || 'normal';
            out.kinds[kind] = (out.kinds[kind] || 0) + 1;
            if (out.worst.length < 3) out.worst.push([i, +hb.toFixed(2), +d6.toFixed(2), +d15.toFixed(2), +d3.toFixed(2), fl[i]]);
          }
        }
      }
      return out;
    });
    const k = biome + '/' + arch;
    total[k] = total[k] || { nodes: 0, cliff: 0, kinds: {}, worst: [] };
    total[k].nodes += r.nodes; total[k].cliff += r.cliff; total[k].poke = (total[k].poke || 0) + r.poke; total[k].pokeMax = Math.max(total[k].pokeMax || 0, r.pokeMax);
    for (const [a, b] of Object.entries(r.kinds)) total[k].kinds[a] = (total[k].kinds[a] || 0) + b;
    if (r.worst.length && total[k].worst.length < 2) total[k].worst.push({ seed, w: r.worst[0] });
    await ctx.close();
  }
  const t = total[biome + '/' + arch];
  console.log(`${(biome + '/' + arch).padEnd(18)} Randpunkte ${String(t.nodes).padStart(4)}  Durchstoß ${t.poke || 0} (max ${(t.pokeMax || 0).toFixed(2)})  steil/frei ${String(t.cliff).padStart(4)} (${(100 * t.cliff / Math.max(1, t.nodes)).toFixed(0)} %)  ${JSON.stringify(t.kinds)}  Bsp ${JSON.stringify(t.worst)}`);
}
await browser.close();
const bad = Object.entries(total).filter(([, t]) => t.poke > 0);
const free = Object.entries(total).filter(([k, t]) => !/spiral|ramps/.test(k) && (t.kinds.normal || 0) > 0);   // Brücken-Auslauf ist gewollt steil, normale Ränder nicht
if (bad.length) console.log('FEHLER: Gelände ragt durch die Spielfläche bei ' + bad.map(([k]) => k).join(', '));
if (free.length) console.log('FEHLER: steile Ränder bei normalen Bahnen: ' + free.map(([k]) => k).join(', '));
if (!bad.length && !free.length) console.log('Anschluss Bahn/Gelände OK.');
process.exit(bad.length || free.length ? 1 : 0);
