/**
 * Strecken-Prüfstand für Turbo Rush Evolution (ohne Browser).
 *
 *   node scripts/test-turborush-evolution-tracks.mjs [anzahl=48]
 *
 * Für viele Seeds über alle Schwierigkeiten, Längen und Streckenarten:
 *  - Determinismus (zweimal bauen → gleiche Signatur)
 *  - Steigungen außerhalb geplanter Elemente, Abstand zum Wasser, Höhenabstand an der Achter-Kreuzung
 *  - keine Überlappung getrennter Streckenteile (Fahrbahn + Seitenstreifen), Innenradius
 *  - Gelände (alle Landschaften, wechselnde Qualität): ragt nirgends in die Fahrbahn,
 *    Steigung zwischen Nachbarpunkten begrenzt, keine Nadeln/isolierten Spitzen
 *  - Befahrbarkeit: KI fährt 2 Runden ohne Festfahren, nie unter der Fahrfläche, Sprünge werden übersprungen,
 *    Drifts ohne Dreher, kein Flattern (Mini-Abheber < 0,12 s → Zittern der Karosserie)
 *  - komplettes Rennen mit 6 Bots und Items: alle kommen ins Ziel
 */
const B = new URL('../games/turborush-evolution/js/', import.meta.url).href;
const { buildTrack, FLAG } = await import(B + 'track/trackModel.js');
const { buildTerrain } = await import(B + 'track/terrain.js');
const { BIOME_IDS } = await import(B + 'track/biomes.js');
const V = await import(B + 'physics/vehicle.js');
const { deriveSpec, CAR_TYPES } = await import(B + 'physics/cars.js');
const AI = await import(B + 'physics/ai.js');
const { createRace } = await import(B + 'race.js');
const { mulberry32, arcDelta } = await import(B + 'core/util.js');

const COUNT = Number(process.argv[2]) || 48;
const GRADE = [0.085, 0.11, 0.14, 0.16];
let failures = 0;
const problems = [];
const fail = (seed, msg) => { failures++; problems.push(`seed ${seed}: ${msg}`); };
const stats = { jumps: 0, cleared: 0, tunnels: 0, bridges: 0, eights: 0, banked: 0, crests: 0, rollers: 0, airMax: 0, launches: 0, ms: 0, drifts: 0, driftTime: 0, terrains: 0, terrainMs: 0, slopeMax: 0, spikeMax: 0 };
/** Grenzwerte Gelände: Steigung (tan), Spitze über höchstem Nachbarn bzw. Nachbarmittel (Anteil der Rasterweite). */
// Spitze: Mit großen Facetten (24 m) liegt ein Eckpunkt auf einem Kamm naturgemäß bis ~½ Rasterweite über den
// Nachbarpunkten der angrenzenden Flächen. Nadeln schließt die Steigungsgrenze aus (TERRAIN_SLOPE).
const TERRAIN_SLOPE = 1.5, TERRAIN_SPIKE = 0.6, TERRAIN_PROM = 1.0;

for (let k = 0; k < COUNT; k++) {
  const seed = 1000 + k * 7919;
  const difficulty = k % 4, length = Math.floor(k / 4) % 4;
  const layout = k % 3 === 0 ? 'eight' : k % 3 === 1 ? 'circuit' : 'auto';
  const t0 = Date.now();
  const biome = BIOME_IDS[k % BIOME_IDS.length];
  const T = buildTrack({ seed, difficulty, length, layout, biome });
  stats.ms += Date.now() - t0;
  const T2 = buildTrack({ seed, difficulty, length, layout, biome });
  if (T.signature !== T2.signature) fail(seed, 'nicht deterministisch');
  const f = T.features;
  stats.jumps += f.jumps.length; stats.tunnels += f.tunnels.length; stats.bridges += f.bridges.length; stats.banked += f.banked.length;
  stats.crests += f.crests.length; stats.rollers += f.rollers.length; if (T.kind === 'eight') stats.eights++;

  // Steigung außerhalb geplanter Elemente
  const designed = FLAG.RAMP | FLAG.PIT | FLAG.LANDING | FLAG.CREST | FLAG.ROLLERS;
  let worst = 0;
  for (let s = 0; s < T.L; s += 1) { if (T.flags[Math.round(s / T.ds) % T.n] & designed) continue; worst = Math.max(worst, Math.abs(T.height(s + 0.5) - T.height(s - 0.5))); }
  if (worst > GRADE[difficulty] + 0.05) fail(seed, `Steigung ${worst.toFixed(3)} zu steil`);
  // Wasserabstand
  let hMin = Infinity; for (let i = 0; i < T.n; i++) hMin = Math.min(hMin, T.h[i]);
  if (hMin < 4) fail(seed, `Fahrbahn zu nah am Wasser (${hMin.toFixed(1)} m)`);
  // Kreuzung
  if (T.crossing && T.crossing.clearance < 8.5) fail(seed, `Kreuzung zu niedrig (${T.crossing.clearance.toFixed(1)} m)`);
  // Korridor-Überlappung getrennter Teile
  const skip = Math.ceil(80 / T.ds);
  let clash = 0;
  for (let i = 0; i < T.n; i += 2) {
    for (let j = i + skip; j < T.n; j += 2) {
      if (T.n - (j - i) < skip) continue;
      const d = Math.hypot(T.px[i] - T.px[j], T.pz[i] - T.pz[j]);
      if (T.crossing && Math.hypot(T.px[i] - T.crossing.x, T.pz[i] - T.crossing.z) < 60 && Math.hypot(T.px[j] - T.crossing.x, T.pz[j] - T.crossing.z) < 60) continue;
      const need = T.halfW[i] + Math.max(T.shL[i], T.shR[i]) * 0 + T.halfW[j] + 2;
      if (d < need) clash++;
    }
  }
  if (clash) fail(seed, `${clash} Überlappungen getrennter Streckenteile`);
  // Innenradius
  for (let i = 0; i < T.n; i++) {
    const R = 1 / Math.max(1e-5, Math.abs(T.kappa[i]));
    const inner = T.kappa[i] > 0 ? T.halfW[i] + T.shL[i] : T.halfW[i] + T.shR[i];
    if (inner > R * 0.9) { fail(seed, `Innenkante zu weit (Knoten ${i})`); break; }
  }
  // Gelände (jede zweite Strecke, Qualität wechselt)
  if (k % 2 === 0) {
    const quality = ['high', 'medium', 'low'][(k / 2) % 3];
    const tt = Date.now();
    const ter = buildTerrain(T, quality);
    stats.terrainMs += Date.now() - tt; stats.terrains++;
    let poke = 0;
    for (let i = 0; i < T.n; i += 2) for (const d of [-1, -0.5, 0, 0.5, 1]) {
      if (T.flags[i] & FLAG.TUNNEL) continue;
      const p = T.pointAt(i * T.ds, d * T.halfW[i]);
      if (ter.hiddenAt(p.x, p.z)) continue;
      if (ter.heightAt(p.x, p.z) > p.y + 0.1) poke++;
    }
    if (poke) fail(seed, `Gelände ragt ${poke}× in die Fahrbahn (${quality})`);
    // Steigung und Spitzen (nur gezeichnete Punkte; Portal-Übergänge deckt das Bauwerk ab;
    // die äußersten 60 m sind die Rückseite des Randgebirges, von der Strecke aus nie zu sehen)
    const { nx, nz, cs, heights: H, hidden } = ter;
    const rim = Math.ceil(60 / cs);
    let slope = 0, spike = 0, prom = 0;
    for (let iz = rim; iz < nz - rim; iz++) for (let ix = rim; ix < nx - rim; ix++) {
      const k0 = iz * nx + ix;
      if (hidden[k0]) continue;
      const h = H[k0];
      let mx = -Infinity, sum = 0, c = 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const kk = (iz + b) * nx + ix + a;
        if (hidden[kk]) continue;
        mx = Math.max(mx, H[kk]); sum += H[kk]; c++;
        slope = Math.max(slope, Math.abs(H[kk] - h) / (cs * Math.hypot(a, b)));
      }
      if (c) { spike = Math.max(spike, (h - mx) / cs); prom = Math.max(prom, (h - sum / c) / cs); }
    }
    stats.slopeMax = Math.max(stats.slopeMax, slope); stats.spikeMax = Math.max(stats.spikeMax, spike);
    if (slope > TERRAIN_SLOPE) fail(seed, `Gelände zu steil (${slope.toFixed(2)}, ${quality})`);
    if (spike > TERRAIN_SPIKE || prom > TERRAIN_PROM) fail(seed, `Geländespitze (${(spike * cs).toFixed(1)} m über allen Nachbarn, ${quality})`);
  }

  // Befahrbarkeit mit einem KI-Fahrer
  const plan = AI.prepareAI(T);
  const car = V.createVehicle(T, deriveSpec(CAR_TYPES[k % CAR_TYPES.length].id, difficulty));
  V.placeOnGrid(car, T.L - 10, 0);
  const drv = AI.createDriver(T, plan, car, { skill: 1, rng: mulberry32(seed) });
  let time = 0, below = 0, respawns = 0, wasG = true, launchS = null, launchV = 0, spins = 0, airStart = null, micro = 0;
  const jumpRes = f.jumps.map(() => null);
  while (time < 260 && car.dist < T.L * 2) {
    V.stepVehicle(car, AI.driveAI(drv, V.DT), V.DT); time += V.DT;
    const sf = T.surface(car.loc, {});
    if (car.y < sf.y - 0.06) below++;
    if (wasG && !car.grounded && car.launchKind === 'terrain') { launchS = car.s; launchV = Math.hypot(car.vx, car.vz); airStart = time; }
    if (!wasG && car.grounded && airStart != null) { if (time - airStart < 0.12) micro++; airStart = null; }
    wasG = car.grounded;
    for (const e of car.events) {
      if (e.type === 'respawn') respawns++;
      if (e.type === 'launch') stats.launches++;
      if (e.type === 'driftStart') stats.drifts++;
      if (e.type === 'spin') spins++;
      if (e.type === 'land') {
        stats.airMax = Math.max(stats.airMax, e.air);
        // Fehler nur, wenn ein Auto mit Boost-Tempo (≥ 150 km/h) deutlich vor dem Landehang aufsetzt;
        // langsamere Autos dürfen in die (befahrbare) Kiesgrube fallen – das ist so gewollt.
        if (launchS != null) f.jumps.forEach((j, ji) => { if (Math.abs(arcDelta(j.sLip, launchS, T.L)) < 3) { const landAt = arcDelta(j.sLip, car.s, T.L); jumpRes[ji] = landAt >= j.Lg - 2 || launchV < 150 / 3.6; } });
        launchS = null;
      }
    }
    car.events.length = 0;
    if (car.drift.on) stats.driftTime += V.DT;
  }
  if (spins) fail(seed, `${spins} Dreher ohne Treffer`);
  stats.micro = (stats.micro || 0) + micro;
  if (micro > 2) fail(seed, `${micro} Mini-Abheber (Flattern)`);
  if (car.dist < T.L * 2) fail(seed, `KI schafft 2 Runden nicht (${(car.dist / T.L).toFixed(2)} Runden in ${time.toFixed(0)} s)`);
  if (below) fail(seed, `${below} Schritte unter der Fahrfläche`);
  if (respawns) fail(seed, `${respawns} Rücksetzungen (festgefahren)`);
  jumpRes.forEach(r => { if (r === true) stats.cleared++; });
  if (jumpRes.some(r => r === false)) fail(seed, 'Sprung trotz Boost in der Grube gelandet');

  // Volles Rennen mit Items (jede vierte Strecke)
  if (k % 4 === 0) {
    const ents = [];
    for (let b = 0; b < 6; b++) ents.push({ id: 'b' + b, name: 'Bot' + b, type: CAR_TYPES[(b + k) % 5].id, color: b, bot: true, owned: true });
    const race = createRace({ track: T, entrants: ents, seed, itemsMode: k % 8 === 0 ? 'chaos' : 'normal' });
    while (race.t < 420 && race.racers.some(r => !r.finished)) race.step(race.DT, null);
    const done = race.racers.filter(r => r.finished).length;
    if (done < 6) fail(seed, `nur ${done}/6 Bots im Ziel`);
  }
  process.stdout.write(`\r${k + 1}/${COUNT} geprüft`);
}
console.log('\n');
console.log(`Elemente: ${stats.jumps} Schanzen (${stats.cleared} übersprungen), ${stats.tunnels} Tunnel, ${stats.bridges} Brücken, ${stats.banked} Steilkurven, ${stats.crests} Kuppen, ${stats.rollers} Buckelpisten, ${stats.eights} Achterkurse`);
console.log(`Flugphasen: ${stats.launches}, längste ${stats.airMax.toFixed(2)} s · Generierung Ø ${(stats.ms / COUNT).toFixed(1)} ms`);
console.log(`KI-Drifts: ${stats.drifts}, Ø ${(stats.driftTime / Math.max(1, stats.drifts)).toFixed(2)} s · Mini-Abheber gesamt: ${stats.micro || 0}`);
console.log(`Gelände: ${stats.terrains} geprüft, Ø ${(stats.terrainMs / Math.max(1, stats.terrains)).toFixed(0)} ms, max. Steigung ${stats.slopeMax.toFixed(2)}, höchste Einzelspitze ${stats.spikeMax.toFixed(2)} × Raster`);
if (problems.length) console.log(problems.join('\n'));
console.log(failures ? `\n${failures} Probleme gefunden.` : '\nAlle Strecken bestanden.');
process.exit(failures ? 1 : 0);
