/**
 * Statistik zu den Abkürzungsrampen (Entwicklungswerkzeug): Wie oft entsteht eine geprüfte Abkürzung?
 *   node scripts/minigolf-shortcut-stats.mjs [anzahl=60]
 */
const idx = new URL('../games/minigolf/js/course/index.js', import.meta.url).href;
const { generateHole } = await import(idx);
const { BIOME_IDS } = await import(new URL('../games/minigolf/js/course/biomes.js', import.meta.url).href);
const N = Number(process.argv[2]) || 60;
const rows = [];
for (let diff = 1; diff <= 3; diff++) {
  let withSc = 0, ms = 0;
  const samples = [];
  for (let k = 0; k < N; k++) {
    const t0 = performance.now();
    const r = generateHole({ seed: 9000 + k * 131 + diff * 7, diff, biome: BIOME_IDS[k % BIOME_IDS.length] });
    ms += performance.now() - t0;
    if (r.info.sc) { withSc++; if (samples.length < 3) samples.push({ arch: r.info.arch, i: r.info.sc.i, land: r.info.sc.land, dE: +r.info.sc.dE.toFixed(2) }); }
  }
  rows.push([diff, N, withSc, (ms / N).toFixed(1) + ' ms', JSON.stringify(samples)]);
}
const { SC_STATS } = await import(new URL('../games/minigolf/js/course/shortcut.js', import.meta.url).href);
console.log('Ablehnungsgründe:', JSON.stringify(SC_STATS));
console.log('Stufe | Bahnen | mit Abkürzung | Ø Zeit | Beispiele');
for (const r of rows) console.log(r.join(' | '));
