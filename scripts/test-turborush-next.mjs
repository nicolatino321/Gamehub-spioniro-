/**
 * Prüfstand für das neue Turbo Rush (games/turborush-next, ohne Browser).
 *
 *   node scripts/test-turborush-next.mjs [anzahl=60]
 *
 *  - Strecken: deterministisch, keine Schanzen/Tunnel/Talbrücken/Boost-Felder,
 *    Rundkurse ohne Gerade über 170 m, Steigung im erlaubten Bereich
 *  - Gelände (jede 2. Strecke, Qualität wechselnd): kein Gelände in der Fahrbahn,
 *    Steigung/Spitzen begrenzt
 *  - Rennablauf: KI fährt alle Runden durch alle Checkpoints ins Ziel, keine
 *    Mini-Abheber; Zurücksetzen an den letzten Checkpoint behält den Fortschritt
 *  - Geist: Aufzeichnung → Wiedergabe trifft die Positionen
 *  - Time Trial: Seeds je Zeitraum stabil und verschieden
 */
const B = new URL('../games/turborush-next/js/', import.meta.url).href;
const { buildTrack, FLAG } = await import(B + 'track/trackModel.js');
const { buildTerrain } = await import(B + 'track/terrain.js');
const { BIOME_IDS } = await import(B + 'track/venues.js');
const { createRace, checkpointsFor } = await import(B + 'race.js');
const AI = await import(B + 'physics/ai.js');
const { createRecorder, createPlayer } = await import(B + 'ghost.js');
const { currentPeriod } = await import(B + 'timetrial.js');
const { mulberry32 } = await import(B + 'core/util.js');

const COUNT = Number(process.argv[2]) || 60;
let failures = 0;
const problems = [];
const fail = (seed, msg) => { failures++; problems.push(`seed ${seed}: ${msg}`); };
const stats = { eights: 0, banked: 0, crests: 0, bridges: 0, slides: 0, maxStraight: 0, slopeMax: 0, spikeMax: 0, lapTime: 0, laps: 0, micro: 0 };

function longestStraight(T) {
  let best = 0, run = 0;
  for (let i = 0; i < T.n * 2; i++) { if (Math.abs(T.kappa[i % T.n]) < 1 / 450) { run += T.ds; best = Math.max(best, run); } else run = 0; }
  return Math.min(best, T.L);
}

for (let k = 0; k < COUNT; k++) {
  const seed = 2000 + k * 6151;
  const difficulty = k % 4, length = Math.floor(k / 4) % 4;
  const layout = k % 4 === 3 ? 'eight' : 'circuit';
  const biome = BIOME_IDS[k % BIOME_IDS.length];
  const T = buildTrack({ seed, difficulty, length, layout, biome });
  if (T.signature !== buildTrack({ seed, difficulty, length, layout, biome }).signature) fail(seed, 'nicht deterministisch');
  const f = T.features;
  if (f.jumps.length || f.tunnels.length || f.boosts.length || f.bridges.some(b => !b.overpass)) fail(seed, 'unerwünschte Elemente (Schanze/Tunnel/Boost/Talbrücke)');
  if (T.kind === 'eight') stats.eights++;
  stats.banked += f.banked.length; stats.crests += f.crests.length; stats.bridges += f.bridges.length;
  if (T.kind === 'circuit') {
    const st = longestStraight(T);
    stats.maxStraight = Math.max(stats.maxStraight, st);
    if (st > 175) fail(seed, `Gerade ${st.toFixed(0)} m zu lang`);
  }
  // Gelände
  if (k % 2 === 0) {
    const quality = ['high', 'medium', 'low'][(k / 2) % 3];
    const ter = buildTerrain(T, quality);
    let poke = 0;
    for (let i = 0; i < T.n; i += 2) for (const d of [-1, -0.5, 0, 0.5, 1]) {
      const p = T.pointAt(i * T.ds, d * T.halfW[i]);
      if (ter.hiddenAt(p.x, p.z)) continue;
      if (ter.heightAt(p.x, p.z) > p.y + 0.1) poke++;
    }
    if (poke) fail(seed, `Gelände ragt ${poke}× in die Fahrbahn (${quality})`);
    const { nx, nz, cs, heights: H, hidden } = ter;
    const rim = Math.ceil(60 / cs);
    let slope = 0, spike = 0;
    for (let iz = rim; iz < nz - rim; iz++) for (let ix = rim; ix < nx - rim; ix++) {
      const k0 = iz * nx + ix; if (hidden[k0]) continue;
      let mx = -Infinity;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const kk = (iz + b) * nx + ix + a; if (hidden[kk]) continue;
        mx = Math.max(mx, H[kk]);
        slope = Math.max(slope, Math.abs(H[kk] - H[k0]) / (cs * Math.hypot(a, b)));
      }
      spike = Math.max(spike, (H[k0] - mx) / cs);
    }
    stats.slopeMax = Math.max(stats.slopeMax, slope); stats.spikeMax = Math.max(stats.spikeMax, spike);
    if (slope > 1.6) fail(seed, `Gelände zu steil (${slope.toFixed(2)})`);
    if (spike > 0.6) fail(seed, `Geländespitze (${(spike * cs).toFixed(1)} m)`);
  }
  // Rennen mit KI-Fahrer, einmal zwischendurch an den Checkpoint zurücksetzen
  const race = createRace({ track: T, entrants: [{ id: 'ai', name: 'KI', color: 0, owned: true }], localId: 'ai' });
  const r = race.local, v = r.v;
  const drv = AI.createDriver(T, AI.prepareAI(T), v, { skill: 1, rng: mulberry32(seed) });
  let wasG = true, airStart = null, micro = 0, respawned = false, distBefore = 0, cpBefore = 0;
  while (race.t < 600 && !r.finished) {
    const inp = race.phase === 'race' ? AI.driveAI(drv, race.DT) : { throttle: 0, steer: 0 };
    let respawn = false;
    if (!respawned && r.next >= 3) { respawned = true; respawn = true; distBefore = r.lastTarget.dist; cpBefore = r.next; }
    race.step(race.DT, { throttle: inp.throttle, steer: inp.steer, respawn });
    if (respawn && (Math.abs(v.dist - distBefore) > 0.5 || r.next !== cpBefore)) fail(seed, 'Zurücksetzen verliert den Fortschritt');
    if (v.sliding) stats.slides++;
    if (wasG && !v.grounded && v.launchKind === 'terrain') airStart = race.t;
    if (!wasG && v.grounded && airStart != null) { if (race.t - airStart < 0.12) micro++; airStart = null; }
    wasG = v.grounded;
    v.events.length = 0;
  }
  stats.micro += micro;
  if (!r.finished) fail(seed, `KI kommt nicht ins Ziel (CP ${r.next}/${race.targets.length}, ${race.t.toFixed(0)} s)`);
  else { stats.lapTime += r.finishT / race.laps; stats.laps++; }
  if (r.finished && r.times.length !== race.targets.length) fail(seed, 'Checkpoints fehlen');
  if (micro > 2) fail(seed, `${micro} Mini-Abheber`);
  process.stdout.write(`\r${k + 1}/${COUNT} geprüft`);
}

// Geist-Rundlauf
{
  const T = buildTrack({ seed: 4711, difficulty: 1, length: 0, layout: 'circuit', biome: 'gp' });
  const race = createRace({ track: T, entrants: [{ id: 'a', name: 'a', color: 0, owned: true }], localId: 'a' });
  const v = race.local.v, rec = createRecorder();
  const drv = AI.createDriver(T, AI.prepareAI(T), v, { skill: 1, rng: mulberry32(1) });
  const probes = [];
  while (race.t < 40) {
    const inp = race.phase === 'race' ? AI.driveAI(drv, race.DT) : { throttle: 0, steer: 0 };
    race.step(race.DT, inp);
    if (race.phase === 'race') { rec.push(race.DT, v); if (Math.random() < 0.01) probes.push([race.t, v.x, v.z]); }
  }
  const pl = createPlayer(rec.finish(40));
  let worst = 0;
  for (const [t, x, z] of probes) { const s = pl.sample(t); worst = Math.max(worst, Math.hypot(s.x - x, s.z - z)); }
  if (worst > 3) fail('ghost', `Geist weicht ${worst.toFixed(1)} m ab`);
}
// Time-Trial-Seeds
{
  const now = new Date('2026-11-19T10:00:00Z');
  const a = currentPeriod('daily', now), b = currentPeriod('daily', now), c = currentPeriod('weekly', now), d = currentPeriod('three_hour', now);
  if (a.seed !== b.seed) fail('tt', 'Seed nicht stabil');
  if (a.seed === c.seed || a.seed === d.seed) fail('tt', 'Zeiträume teilen einen Seed');
  if (currentPeriod('daily', new Date('2026-11-20T10:00:00Z')).seed === a.seed) fail('tt', 'Tages-Seed wechselt nicht');
}

console.log('\n');
console.log(`Strecken: ${COUNT} (${stats.eights} Achterkurse), ${stats.banked} Steilkurven, ${stats.crests} Kuppen, ${stats.bridges} Brückenkreuzungen, längste Gerade ${stats.maxStraight.toFixed(0)} m`);
console.log(`KI: Ø Runde ${(stats.lapTime / Math.max(1, stats.laps)).toFixed(1)} s, Rutschschritte ${stats.slides}, Mini-Abheber ${stats.micro}`);
console.log(`Gelände: max. Steigung ${stats.slopeMax.toFixed(2)}, höchste Einzelspitze ${stats.spikeMax.toFixed(2)} × Raster`);
if (problems.length) console.log(problems.join('\n'));
console.log(failures ? `\n${failures} Probleme gefunden.` : '\nAlles bestanden.');
process.exit(failures ? 1 : 0);
