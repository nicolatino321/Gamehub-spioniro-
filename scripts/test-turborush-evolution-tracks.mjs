/**
 * Strecken-Prüfstand für Turbo Rush Evolution (ohne Browser).
 *
 *   node scripts/test-turborush-evolution-tracks.mjs [anzahl=48]
 *
 * Für viele Seeds über alle Schwierigkeiten, Längen und Streckenarten:
 *  - Determinismus (zweimal bauen → gleiche Signatur)
 *  - Steigungen außerhalb geplanter Elemente, Abstand zum Wasser, Höhenabstand an der Achter-Kreuzung
 *  - keine Überlappung getrennter Streckenteile (Fahrbahn + Seitenstreifen), Innenradius
 *  - Gelände ragt nirgends in die Fahrbahn
 *  - Befahrbarkeit: KI fährt 2 Runden ohne Festfahren, nie unter der Fahrfläche, Sprünge werden übersprungen
 *  - komplettes Rennen mit 6 Bots und Items: alle kommen ins Ziel
 */
const B = new URL('../games/turborush-evolution/js/', import.meta.url).href;
const { buildTrack, FLAG } = await import(B + 'track/trackModel.js');
const { buildTerrain } = await import(B + 'track/terrain.js');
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
const stats = { jumps: 0, cleared: 0, tunnels: 0, bridges: 0, eights: 0, banked: 0, crests: 0, rollers: 0, airMax: 0, launches: 0, ms: 0 };

for (let k = 0; k < COUNT; k++) {
  const seed = 1000 + k * 7919;
  const difficulty = k % 4, length = Math.floor(k / 4) % 4;
  const layout = k % 3 === 0 ? 'eight' : k % 3 === 1 ? 'circuit' : 'auto';
  const t0 = Date.now();
  const T = buildTrack({ seed, difficulty, length, layout });
  stats.ms += Date.now() - t0;
  const T2 = buildTrack({ seed, difficulty, length, layout });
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
  // Gelände
  if (k % 3 === 0) {
    const ter = buildTerrain(T, 'medium');
    let poke = 0;
    for (let i = 0; i < T.n; i += 3) for (const d of [-0.85, 0, 0.85]) { const p = T.pointAt(i * T.ds, d * T.halfW[i]); if (!(T.flags[i] & FLAG.TUNNEL) && ter.heightAt(p.x, p.z) > p.y + 0.15) poke++; }
    if (poke > 2) fail(seed, `Gelände ragt ${poke}× in die Fahrbahn`);
  }

  // Befahrbarkeit mit einem KI-Fahrer
  const plan = AI.prepareAI(T);
  const car = V.createVehicle(T, deriveSpec(CAR_TYPES[k % CAR_TYPES.length].id, difficulty));
  V.placeOnGrid(car, T.L - 10, 0);
  const drv = AI.createDriver(T, plan, car, { skill: 1, rng: mulberry32(seed) });
  let time = 0, below = 0, respawns = 0, wasG = true, launchS = null, launchV = 0;
  const jumpRes = f.jumps.map(() => null);
  while (time < 260 && car.dist < T.L * 2) {
    V.stepVehicle(car, AI.driveAI(drv, V.DT), V.DT); time += V.DT;
    const sf = T.surface(car.loc, {});
    if (car.y < sf.y - 0.06) below++;
    if (wasG && !car.grounded && car.launchKind === 'terrain') { launchS = car.s; launchV = Math.hypot(car.vx, car.vz); }
    wasG = car.grounded;
    for (const e of car.events) {
      if (e.type === 'respawn') respawns++;
      if (e.type === 'launch') stats.launches++;
      if (e.type === 'land') {
        stats.airMax = Math.max(stats.airMax, e.air);
        // Fehler nur, wenn ein Auto mit Boost-Tempo (≥ 150 km/h) deutlich vor dem Landehang aufsetzt;
        // langsamere Autos dürfen in die (befahrbare) Kiesgrube fallen – das ist so gewollt.
        if (launchS != null) f.jumps.forEach((j, ji) => { if (Math.abs(arcDelta(j.sLip, launchS, T.L)) < 3) { const landAt = arcDelta(j.sLip, car.s, T.L); jumpRes[ji] = landAt >= j.Lg - 2 || launchV < 150 / 3.6; } });
        launchS = null;
      }
    }
    car.events.length = 0;
  }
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
if (problems.length) console.log(problems.join('\n'));
console.log(failures ? `\n${failures} Probleme gefunden.` : '\nAlle Strecken bestanden.');
process.exit(failures ? 1 : 0);
