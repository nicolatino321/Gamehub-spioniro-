/**
 * Prüfstand für offene Seiten, Rückhol-System, Abkürzungen, Item-Auswahl und Bot-Fahrstile
 * (Turbo Rush Evolution, ohne Browser).
 *
 *   node scripts/test-turborush-evolution-offroad.mjs [anzahl=24]
 *
 *  - Streckenregeln: keine „sehr langen“ Strecken mehr, keine Buckelpisten, Kreuzungen in
 *    normalen Rundkursen (selten, höchstens zwei, Höhenabstand), kürzere Geraden auf schweren Strecken
 *  - offene Auslaufzonen außen: Auto verlässt die Strecke, fährt auf dem Gelände, wird zurückgesetzt
 *  - hinter einer geschlossenen Bande: Bande wirkt von außen, Rückholung nach kurzer Zeit
 *  - Absturz (deutlich unter der Fahrbahnkante) → Rückholung
 *  - Abkürzungen (Testvariante): mit Boost über die Innenseite, ohne Rückholung, mit Zeitgewinn
 *  - Item-Auswahl: Tastendruck während der Auswahl stoppt sie, danach sofort einsetzbar
 *  - Bots: unterschiedliche Fahrstile → Spurlage und Rundenzeiten streuen; Rennen mit Gelände,
 *    Abkürzungen und Items: alle im Ziel, kaum Rückholungen
 */
const B = new URL('../games/turborush-evolution/js/', import.meta.url).href;
const { buildTrack, FLAG } = await import(B + 'track/trackModel.js');
const { buildTerrain } = await import(B + 'track/terrain.js');
const { BIOME_IDS } = await import(B + 'track/biomes.js');
const { MAX_STRAIGHT_BY_DIFF } = await import(B + 'track/circuit.js');
const V = await import(B + 'physics/vehicle.js');
const { deriveSpec, CAR_TYPES } = await import(B + 'physics/cars.js');
const AI = await import(B + 'physics/ai.js');
const { createRace } = await import(B + 'race.js');
const { createItemSystem } = await import(B + 'items/itemSystem.js');
const { arcDelta, wrapS } = await import(B + 'core/util.js');

const COUNT = Number(process.argv[2]) || 24;
const problems = [];
const fail = (tag, msg) => problems.push(`${tag}: ${msg}`);
const stats = { tracks: 0, crossTracks: 0, crossings: 0, doubleCross: 0, runoffNodes: 0, sideNodes: 0, shortcuts: 0, scTracks: 0,
  runoffTests: 0, runoffReturns: 0, wallTests: 0, wallReturns: 0, fallTests: 0, fallReturns: 0, cutTests: 0, cutGain: 0, cutOk: 0,
  races: 0, raceReturns: 0, botCuts: 0, lapSpread: 0, laneSpread: 0 };

/* ── 1. Streckenregeln über viele Seeds ── */
for (let k = 0; k < COUNT * 4; k++) {
  const seed = 5000 + k * 3571, difficulty = k % 4, length = (k >> 2) % 4; // length 3 = alte Einstellung „Sehr lang“
  const T = buildTrack({ seed, difficulty, length, biome: BIOME_IDS[k % BIOME_IDS.length] });
  stats.tracks++;
  if (T.length > 2 && T.L > 2300) fail(seed, `sehr lange Strecke (${T.L.toFixed(0)} m)`);
  if (T.features.rollers.length) fail(seed, 'Buckelpiste geplant');
  if (T.kind === 'eight') fail(seed, 'Achterkurs im Zufall');
  const cs = T.features.crossings;
  if (cs.length > 2) fail(seed, `${cs.length} Kreuzungen`);
  if (cs.length) { stats.crossTracks++; stats.crossings += cs.length; if (cs.length === 2) stats.doubleCross++; }
  for (const c of cs) if (c.clearance < 8.5) fail(seed, `Kreuzung zu niedrig (${c.clearance.toFixed(1)} m)`);
  // längste Gerade (geglättet wie im Generator)
  let run = 0, best = 0;
  for (let i = 0; i < T.n * 2; i++) { if (Math.abs(T.kappa[i % T.n]) < 1 / 450) { run += T.ds; best = Math.max(best, run); } else run = 0; }
  if (best > MAX_STRAIGHT_BY_DIFF[difficulty] + 25) fail(seed, `Gerade ${best.toFixed(0)} m (Schwierigkeit ${difficulty})`);
  for (let i = 0; i < T.n; i++) { stats.sideNodes += 2; stats.runoffNodes += T.openL[i] + T.openR[i]; }
  // offene Seiten nie an Brücken, Tunneln, Kreuzungen, Start
  for (let i = 0; i < T.n; i++) {
    if ((T.openL[i] || T.openR[i]) && (T.flags[i] & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP | FLAG.CROSS_LOW | FLAG.START))) { fail(seed, `offene Seite an Knoten ${i} (Bauwerk)`); break; }
  }
}

/* ── Hilfen ── */
function withGround(T, q = 'medium') { const ter = buildTerrain(T, q); T.setGround(ter); return ter; }
function findRun(T, arr, minLen = 10) {
  let i = 0;
  while (i < T.n) {
    if (!arr[i]) { i++; continue; }
    let j = i; while (j < T.n && arr[j]) j++;
    if (j - i >= minLen && !(T.flags[i] & FLAG.START)) return { i0: i, i1: j };
    i = j;
  }
  return null;
}
/** Auto bei s auf Spur d mit Tempo in Fahrtrichtung platzieren. */
function place(T, s, d, speed, typeId = 'sedan') {
  const car = V.createVehicle(T, deriveSpec(typeId, T.difficulty));
  V.placeOnGrid(car, s, d);
  const f = T.frameAt(s);
  car.vx = f.tx * speed; car.vz = f.tz * speed; car.vF = speed;
  return car;
}
function drive(car, secs, inputFn) {
  const ev = [];
  for (let t = 0; t < secs; t += V.DT) {
    V.stepVehicle(car, inputFn(car, t), V.DT);
    for (const e of car.events) ev.push({ ...e, t });
    car.events.length = 0;
  }
  return ev;
}

/* ── 2. Auslaufzone, Bande von außen, Absturz ── */
let tested = 0;
for (let k = 0; tested < Math.max(4, COUNT / 3) && k < 200; k++) {
  const seed = 9100 + k * 613;
  const T = buildTrack({ seed, difficulty: k % 4, length: 1, biome: BIOME_IDS[k % BIOME_IDS.length] });
  const side = findRun(T, T.openR) ? 1 : findRun(T, T.openL) ? -1 : 0;
  if (!side) continue;
  tested++;
  withGround(T);
  const r = findRun(T, side > 0 ? T.openR : T.openL);
  const sMid = ((r.i0 + r.i1) / 2) * T.ds;
  // a) Auslauf: quer hinaus lenken und Gas geben → draußen auf dem Gelände, danach Rückholung
  stats.runoffTests++;
  {
    const car = place(T, sMid - 25, side * 2, 24);
    let wasOut = false, onGround = true, returned = false, after = null;
    const ev = drive(car, 14, c => {
      if (c.outside) {
        wasOut = true;
        if (c.grounded && c.respawnT <= 0) {
          const gy = T.ground(c.x, c.z);
          if (Math.abs(c.y - gy) > 0.25) onGround = false;
        }
      }
      if (c.respawnT > 0) returned = true;
      else if (returned) { c._after = (c._after || 0) + 1; if (c._after === 3) after = { outside: c.outside, d: Math.abs(c.loc.d), hw: c.loc.halfW }; }
      return { throttle: 1, steer: c.outside || returned ? 0 : side * 1 };
    });
    const ret = ev.find(e => e.type === 'respawn' && e.reason === 'offtrack');
    if (!wasOut) fail(seed, 'Auto kommt über die offene Seite nicht hinaus');
    else if (!onGround) fail(seed, 'Auto liegt draußen nicht auf dem Gelände');
    if (ret) stats.runoffReturns++; else if (wasOut) fail(seed, 'keine Rückholung nach dem Verlassen der Auslaufzone');
    if (after && (after.outside || after.d > after.hw)) fail(seed, 'nach der Rückholung nicht auf der Fahrbahn');
  }
  // b) geschlossene Bande von außen: Auto hinter einer Bande → wird hinausgeschoben und zurückgeholt
  {
    let iC = -1;
    for (let i = 0; i < T.n; i += 3) {
      const f = T.flags[i];
      if (!T.openL[i] && !T.openR[i] && !(f & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP | FLAG.CROSS_LOW | FLAG.START))) { iC = i; break; }
    }
    if (iC >= 0) {
      stats.wallTests++;
      const s = iC * T.ds;
      const f = T.frameAt(s);
      const car = place(T, s, 0, 10);
      const d = f.halfW + f.shR + 1.8;
      car.x = f.x + f.rx * d; car.z = f.z + f.rz * d; car.y = T.ground(car.x, car.z) + 0.3; car.outside = 1; car.grounded = false;
      let inside = 0;
      const ev = drive(car, 5, (c, tt) => {
        if (tt > 0 && c.respawnT <= 0 && c.outside && Math.abs(c.loc.d) < c.loc.halfW + c.loc.shR) inside++;
        return { throttle: 0.6, steer: -1 };
      });
      if (inside) fail(seed, `Bande von außen durchfahren (${inside} Schritte)`);
      if (ev.some(e => e.type === 'respawn' && e.reason === 'offtrack')) stats.wallReturns++;
      else fail(seed, 'hinter der Bande keine Rückholung');
    }
  }
  // c) Absturz: Auto draußen deutlich unter der Kante → Rückholung
  {
    stats.fallTests++;
    const f = T.frameAt(sMid);
    const d = side * (f.halfW + (side > 0 ? f.shR : f.shL) + 3);
    const car = place(T, sMid, 0, 5);
    car.x = f.x + f.rx * d; car.z = f.z + f.rz * d; car.outside = side;
    car.y = T.ground(car.x, car.z) - 0.01;
    const edgeY = f.y + f.tanBank * d;
    // Gelände künstlich absenken (Abgrund) über einen Wrapper
    const g0 = T.ground;
    T.setGround((x, z) => g0(x, z) - 8);
    car.y = T.ground(car.x, car.z);
    const ev = drive(car, 1.5, () => ({ throttle: 0, steer: 0 }));
    T.setGround(g0);
    if (ev.some(e => e.type === 'respawn' && e.reason === 'offtrack')) stats.fallReturns++;
    else fail(seed, `Absturz ${(edgeY - car.y).toFixed(1)} m unter die Kante ohne Rückholung`);
  }
}

/* ── 3. Abkürzungen mit Boost ── */
let cutTracks = 0;
for (let k = 0; cutTracks < Math.max(4, COUNT / 3) && k < 120; k++) {
  const seed = 20200 + k * 977;
  const T = buildTrack({ seed, difficulty: k % 4, length: k % 3, biome: BIOME_IDS[k % BIOME_IDS.length], shortcuts: true });
  const T0 = buildTrack({ seed, difficulty: k % 4, length: k % 3, biome: BIOME_IDS[k % BIOME_IDS.length] });
  if (T.signature === T0.signature && T.features.shortcuts.length) fail(seed, 'Abkürzungen ändern die Signatur nicht');
  if (!T.features.shortcuts.length) continue;
  cutTracks++;
  stats.shortcuts += T.features.shortcuts.length; stats.scTracks++;
  withGround(T);
  for (const sc of T.features.shortcuts) {
    stats.cutTests++;
    // Fläche entlang der geplanten Bahn eben (dort, wo sie neben der Fahrbahn liegt)
    let maxSl = 0;
    for (const p of sc.path) {
      const loc = T.locate(p.x, p.z, -1, {});
      if (Math.abs(loc.d) < loc.halfW + Math.max(loc.shL, loc.shR) + 1) continue;
      const sl = Math.hypot(T.ground(p.x + 1, p.z) - T.ground(p.x - 1, p.z), T.ground(p.x, p.z + 1) - T.ground(p.x, p.z - 1)) / 2;
      maxSl = Math.max(maxSl, sl);
    }
    if (maxSl > 0.12) fail(seed, `Abkürzungsfläche zu steil (${maxSl.toFixed(2)})`);
    // KI-Fahrer: Abkürzung gegen Ideallinie, jeweils mit und ohne Boost (Boost am Beginn des Geländeteils)
    const plan = AI.prepareAI(T);
    const run = (cutter, boost) => {
      const car = place(T, sc.s0 - 60, 0, 30);
      const p = AI.makePersonality(() => 0.5, 0);
      Object.assign(p, { cutter, mistake: 0, weave: 0, wander: 0, lane: 0 });
      const drv = AI.createDriver(T, plan, car, { skill: 1, rng: () => 0.3, personality: p });
      let t = 0, boosted = false, committed = false, ret = 0;
      const goal = car.dist + wrapS(sc.s1 - sc.s0, T.L) + 120;
      while (car.dist < goal && t < 25) {
        if (!boosted && arcDelta(car.s, sc.offS0, T.L) < 6) { if (boost) V.addBoost(car, 0.42, 1.5, 'nitro'); boosted = true; }
        if (cutter && !committed && arcDelta(car.s, sc.s0, T.L) < 4) { drv.cutting = sc; drv.cutIdx = 0; committed = true; }
        V.stepVehicle(car, AI.driveAI(drv, V.DT), V.DT); t += V.DT;
        for (const e of car.events) if (e.type === 'respawn') ret++;
        car.events.length = 0;
      }
      return { t, ret };
    };
    const cb = run(1, 1), nb = run(0, 1), c0 = run(1, 0), n0 = run(0, 0);
    if (cb.ret || c0.ret) fail(seed, `Rückholung auf der Abkürzung (s ${sc.s0.toFixed(0)}–${sc.s1.toFixed(0)})`);
    else stats.cutOk++;
    stats.cutGain += nb.t - cb.t;           // Zeitgewinn mit Boost (s)
    stats.cutLoss = (stats.cutLoss || 0) + (c0.t - n0.t);   // Zeitverlust ohne Boost (s)
    if (nb.t - cb.t < -0.35) fail(seed, `Abkürzung mit Boost deutlich langsamer (${(cb.t - nb.t).toFixed(2)} s)`);
  }
}

/* ── 4. Item-Auswahl: Druck stoppt die Auswahl, danach sofort einsetzbar ── */
{
  const T = buildTrack({ seed: 4242, difficulty: 1, length: 0 });
  const items = createItemSystem(T, { mode: 'normal', rng: () => 0.3 });
  const v = V.createVehicle(T, deriveSpec('sedan', 1));
  V.placeOnGrid(v, 30, 0);
  const racer = { id: 'me', v, item: { id: 'nitro', uses: 1, rollT: 1.2 }, rank: 1, finished: false };
  const race = { racers: [racer], byId: new Map([['me', racer]]) };
  if (items.useItem(race, racer)) fail('items', 'Item während der Auswahl eingesetzt');
  if (!(racer.item.rollT <= 0.12)) fail('items', `Auswahl nicht gestoppt (rollT ${racer.item.rollT})`);
  for (let t = 0; t < 0.15; t += V.DT) items.step(V.DT, race);
  if (!items.useItem(race, racer)) fail('items', 'Item nach gestoppter Auswahl nicht einsetzbar');
}

/* ── 5. Bot-Fahrstile und Rennen mit Gelände + Abkürzungen ── */
for (let k = 0; k < Math.max(3, Math.round(COUNT / 6)); k++) {
  const seed = 70000 + k * 1543;
  const T = buildTrack({ seed, difficulty: 1 + (k % 3), length: k % 2, biome: BIOME_IDS[k % BIOME_IDS.length], shortcuts: k % 2 === 0 });
  withGround(T, ['high', 'medium', 'low'][k % 3]);
  const ents = [];
  for (let b = 0; b < 7; b++) ents.push({ id: 'b' + b, name: 'Bot' + b, type: 'sedan', color: b, bot: true, owned: true });
  const race = createRace({ track: T, entrants: ents, seed, itemsMode: 'normal' });
  const styles = new Set(race.racers.map(r => r.driver.p.style));
  if (styles.size < 3) fail(seed, `nur ${styles.size} Fahrstile im Feld`);
  // gleiche Autos: Spurlage auf Geraden und Zielzeiten müssen streuen
  const lane = race.racers.map(() => ({ sum: 0, n: 0 }));
  let returns = 0;
  while (race.t < 420 && race.racers.some(r => !r.finished)) {
    race.step(race.DT, null);
    race.racers.forEach((r, i) => {
      for (const e of r.v.events) if (e.type === 'respawn' && e.reason === 'offtrack') returns++;
      if (r.v.outside && T.features.shortcuts.length && (r.v.loc.flags & FLAG.SHORTCUT)) r.cutSeen = true;
      if (race.phase === 'race' && Math.abs(T.kappa[r.v.hint]) < 0.004) { lane[i].sum += r.v.loc.d || 0; lane[i].n++; }
    });
    for (const r of race.racers) r.v.events.length = 0;
  }
  stats.races++; stats.raceReturns += returns;
  stats.botCuts += race.racers.filter(r => r.cutSeen).length;
  const done = race.racers.filter(r => r.finished);
  if (done.length < 7) fail(seed, `nur ${done.length}/7 Bots im Ziel`);
  if (returns > 6) fail(seed, `${returns} Rückholungen im Rennen`);
  const times = done.map(r => r.finishT).sort((a, b) => a - b);
  const spread = times.length ? times[times.length - 1] - times[0] : 0;
  const means = lane.filter(l => l.n).map(l => l.sum / l.n);
  const laneSp = Math.max(...means) - Math.min(...means);
  stats.lapSpread += spread; stats.laneSpread += laneSp;
  if (laneSp < 1.2) fail(seed, `Bots fahren dieselbe Spur (Streuung ${laneSp.toFixed(2)} m)`);
  if (spread < 2) fail(seed, `Zielzeiten fast gleich (${spread.toFixed(2)} s)`);
}

console.log(`Strecken: ${stats.tracks}, mit Kreuzung ${stats.crossTracks} (${(100 * stats.crossTracks / stats.tracks).toFixed(0)} %, ${stats.doubleCross}× zwei), offene Seiten ${(100 * stats.runoffNodes / stats.sideNodes).toFixed(1)} %`);
console.log(`Auslauf: ${stats.runoffReturns}/${stats.runoffTests} zurückgeholt · Bande von außen: ${stats.wallReturns}/${stats.wallTests} · Absturz: ${stats.fallReturns}/${stats.fallTests}`);
console.log(`Abkürzungen: ${stats.shortcuts} auf ${stats.scTracks} Strecken, ${stats.cutOk}/${stats.cutTests} ohne Rückholung, Ø mit Boost ${(stats.cutGain / Math.max(1, stats.cutTests)).toFixed(2)} s schneller, ohne Boost ${((stats.cutLoss || 0) / Math.max(1, stats.cutTests)).toFixed(2)} s langsamer`);
if (stats.cutTests && stats.cutGain <= 0) fail('abkürzung', 'mit Boost im Mittel kein Zeitgewinn');
if (stats.cutTests && (stats.cutLoss || 0) <= 0) fail('abkürzung', 'ohne Boost im Mittel kein Nachteil (Abkürzung wäre immer besser)');
console.log(`Rennen: ${stats.races}, Rückholungen ${stats.raceReturns}, Bots auf Abkürzungen ${stats.botCuts}, Ø Zielzeit-Streuung ${(stats.lapSpread / Math.max(1, stats.races)).toFixed(1)} s, Ø Spur-Streuung ${(stats.laneSpread / Math.max(1, stats.races)).toFixed(2)} m`);
if (problems.length) {
  console.log('\n' + problems.slice(0, 40).join('\n'));
  console.log(`\n${problems.length} Probleme gefunden.`);
  process.exit(1);
}
console.log('\nAlles bestanden.');
