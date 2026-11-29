/**
 * Prüfstand Minigolf (ohne Browser): Generator, Validierung, Physik, Determinismus.
 *
 *   node scripts/test-minigolf.mjs [seeds-je-kombination=3]
 *
 *  - Jede erzeugte Bahn (alle Schwierigkeiten × alle Biome) besteht Geometrie- und Löser-Prüfung,
 *    Par liegt im erlaubten Bereich; Rückfall-Bahnen werden gezählt.
 *  - Determinismus: gleicher Seed + Versuch → gleiche Signatur; buildHole() baut exakt nach.
 *  - Schwierigkeit wirkt: Länge, Breite und Hindernisse steigen von Einfach zu Extrem.
 *  - Match-Plan: keine direkte Wiederholung des Archetyps.
 *  - Physik: Ball ruht stabil, harte Schläge durchdringen keine Banden (Ball bleibt auf der Bahn),
 *    Einlochen bei passender Geschwindigkeit, Lippe bei zu schnellem Ball, jede Simulation endet.
 *  - Bewegliche Hindernisse liefern zu gleicher Zeit gleiche Zustände.
 */
const B = new URL('../games/minigolf/js/', import.meta.url).href;
const { generateHole, buildHole, planMatch, specSignature } = await import(B + 'course/index.js');
const { generateSpec, F } = await import(B + 'course/generator.js');
const { buildCourse } = await import(B + 'course/build.js');
const { validateGeometry, solveCourse } = await import(B + 'course/validate.js');
const { simulate, createBall, placeBall, shoot, stepBall, nudgeResting } = await import(B + 'physics/ball.js');
const { DIFFS, R, CUP_R, VMAX, ARCHETYPES } = await import(B + 'core/const.js');
const { BIOME_IDS } = await import(B + 'course/biomes.js');

const PER = Number(process.argv[2]) || 3;
let checks = 0, failures = 0;
const ok = (c, msg) => { checks++; if (!c) { failures++; console.log('  ✗ ' + msg); } };
const t0 = performance.now();

console.log('Generierung + Prüfung');
const stats = DIFFS.map(() => ({ n: 0, len: 0, w: 0, obst: 0, moving: 0, ms: 0, attempts: 0, fallback: 0, archs: new Set(), feats: new Set() }));
for (const D of DIFFS) {
  for (const biome of BIOME_IDS) {
    for (let k = 0; k < PER; k++) {
      const seed = 1000 + D.id * 7919 + BIOME_IDS.indexOf(biome) * 131 + k * 17;
      const t = performance.now();
      let r;
      try { r = generateHole({ seed, diff: D.id, biome }); } catch (e) { ok(false, `seed ${seed} d${D.id} ${biome}: ${e.message}`); continue; }
      const st = stats[D.id];
      st.ms += performance.now() - t; st.n++; st.attempts += r.info.attempt >= 900 ? 0 : r.info.attempt; if (r.info.fallback) st.fallback++;
      st.len += r.C.length; st.w += r.C.S.reduce((a, p) => a + p.w, 0) / r.C.S.length;
      st.obst += r.spec.obst.length; st.moving += r.C.dyn.length; st.archs.add(r.spec.arch); r.spec.feats.forEach(f => st.feats.add(f));
      const geo = validateGeometry(r.C, DIFFS[r.info.diff]);
      ok(geo.ok, `seed ${seed} d${D.id} ${biome}: Geometrie ${geo.errors.join(', ')}`);
      ok(r.sol.ok && r.sol.strokes <= DIFFS[r.info.diff].solveLimit, `seed ${seed}: Löser`);
      ok(r.info.par >= 2 && r.info.par <= 7, `seed ${seed}: Par ${r.info.par}`);
      // Nachbau beim Mitspieler
      const b = buildHole(r.info);
      ok(b.sigOk && specSignature(b.spec) === r.info.sig, `seed ${seed}: Nachbau weicht ab`);
      // Banden vorhanden, wo keine Lücke/offene Kante ist
      let walls = 0; for (const s of r.C.segs) if (s.kind === 'wall') walls++;
      ok(walls > r.C.S.length, `seed ${seed}: zu wenig Banden`);
    }
  }
}
for (const st of stats) { const n = st.n || 1; st.len /= n; st.w /= n; st.obst /= n; st.moving /= n; }
stats.forEach((s, i) => console.log(`  ${DIFFS[i].name.padEnd(8)} ${s.n} Bahnen · Ø ${s.ms / Math.max(1, s.n) | 0} ms · Versuche Ø ${(s.attempts / Math.max(1, s.n)).toFixed(1)} · Rückfall ${s.fallback} · Länge ${s.len.toFixed(1)} · Breite ${s.w.toFixed(2)} · Hindernisse ${s.obst.toFixed(1)} · beweglich ${s.moving.toFixed(1)} · Formen ${s.archs.size}`));
for (let i = 1; i < 4; i++) {
  ok(stats[i].len > stats[i - 1].len - 0.5, `Länge steigt nicht (${DIFFS[i].name})`);
  ok(stats[i].w < stats[i - 1].w, `Breite sinkt nicht (${DIFFS[i].name})`);
  ok(stats[i].obst + stats[i].moving > stats[i - 1].obst + stats[i - 1].moving - 0.3, `Hindernisse steigen nicht (${DIFFS[i].name})`);
}
ok(stats[0].moving === 0, 'Einfach hat bewegliche Hindernisse');
ok(stats[3].fallback <= Math.ceil(stats[3].n * 0.1), 'Extrem: zu viele Rückfall-Bahnen');
const allFeats = new Set(); stats.forEach(s => s.feats.forEach(f => allFeats.add(f)));
console.log('  Elemente gesehen: ' + [...allFeats].sort().join(', '));

console.log('Determinismus');
for (let k = 0; k < 12; k++) {
  const a = generateSpec(5000 + k, 0, { diff: k % 4, biome: BIOME_IDS[k % BIOME_IDS.length] });
  const b = generateSpec(5000 + k, 0, { diff: k % 4, biome: BIOME_IDS[k % BIOME_IDS.length] });
  ok((a === null) === (b === null), 'Layout-Ergebnis schwankt');
  if (a) ok(specSignature(a) === specSignature(b) && JSON.stringify(a) === JSON.stringify(b), `Spec ${5000 + k} nicht deterministisch`);
}

console.log('Match-Plan');
for (let d = 0; d < 4; d++) {
  const plan = planMatch(42 + d, { diff: d, holes: 18, biome: 'mixed' });
  ok(plan.length === 18, 'Plan-Länge');
  let rep = 0; for (let i = 1; i < plan.length; i++) if (plan[i].arch === plan[i - 1].arch) rep++;
  ok(rep === 0, `direkte Archetyp-Wiederholung (${DIFFS[d].name})`);
  ok(new Set(plan.map(p => p.biome)).size === BIOME_IDS.length, 'gemischte Biome decken nicht alle ab');
  ok(plan.every(p => DIFFS[d].arche[p.arch] != null && ARCHETYPES[p.arch]), 'Archetyp passt nicht zur Schwierigkeit');
}

console.log('Physik');
{
  const r = generateHole({ seed: 77, diff: 0, biome: 'forest' });
  const C = r.C;
  // Ruhe
  const b = createBall(C.tee.x, C.tee.h + R, C.tee.z); placeBall(b, C.tee.x, C.tee.h, C.tee.z);
  ok(b.rest, 'Ball liegt nach dem Platzieren nicht still');
  // Harte Schläge in alle Richtungen: nie durch die Bande
  let escaped = 0, endless = 0;
  for (let a = 0; a < 48; a++) {
    const ang = a / 48 * Math.PI * 2;
    const res = simulate(C, { x: C.tee.x, y: C.tee.h + R, z: C.tee.z }, Math.cos(ang), Math.sin(ang), VMAX, 0, { maxT: 45 });
    if (res.ball.out) escaped++;
    if (!res.ball.rest && !res.ball.holed && !res.ball.out) endless++;
    if (res.ball.rest) { const f = C.floorAt(res.ball.x, res.ball.z, res.ball.y); ok(!!f && Math.abs(f.h + R - res.ball.y) < 0.02, 'Ball ruht nicht auf der Bahn'); }
  }
  ok(escaped === 0, `Ball verließ eine geschlossene Bahn (${escaped}×)`);
  ok(endless === 0, `Simulation ohne Ende (${endless}×)`);
  // Einlochen: langsam aufs Loch
  const c = C.cup;
  const fr = C.frame(c.s - 0.8);
  const start = C.pointAt(c.s - 0.8, c.u);
  const s1 = simulate(C, { x: start[0], y: start[2] + R, z: start[1] }, c.x - start[0], c.z - start[1], 2.2, 0);
  ok(s1.ball.holed, 'langsamer Ball fällt nicht ins Loch');
  const s2 = createBall(start[0], start[2] + R, start[1]); s2.rest = false; shoot(s2, c.x - start[0], c.z - start[1], 9);
  let holedFast = false; for (let i = 0; i < 60; i++) { stepBall(s2, C, i / 120, 1 / 120, null); if (s2.holed) { holedFast = true; break; } }
  ok(!holedFast, 'zu schneller Ball fällt trotzdem ins Loch');
  void fr;
}
{
  // Bewegliche Hindernisse: gleiche Zeit → gleicher Zustand (auch über neu gebaute Welten)
  let found = 0;
  for (let k = 0; k < 30 && found < 4; k++) {
    const spec = generateSpec(900 + k, 0, { diff: 3, biome: 'forest', arch: 'gauntlet' });
    if (!spec) continue;
    const A = buildCourse(spec), Bc = buildCourse(JSON.parse(JSON.stringify(spec)));
    if (!A.dyn.length) continue;
    found++;
    for (const t of [0, 1.234, 17.5, 333.3]) ok(JSON.stringify(A.dynAt(t).map(d => [d.caps, d.circ, d.floors])) === JSON.stringify(Bc.dynAt(t).map(d => [d.caps, d.circ, d.floors])), 'bewegliches Hindernis nicht deterministisch');
  }
  ok(found > 0, 'keine Bahn mit beweglichen Hindernissen gefunden');
}
{
  // Schanze: genug Tempo → Ball fliegt über die Lücke (Löser hat es geschafft), offene Kanten → Absturz möglich
  let jumps = 0;
  for (let k = 0; k < 20 && jumps < 3; k++) {
    const r = generateHole({ seed: 3000 + k, diff: 2, biome: 'mountain', arch: 'jump' });
    if (!r.spec.feats.includes('jump')) continue;
    jumps++;
    ok(r.C.fl.some(f => f & F.GAP), 'Schanzenbahn ohne Lücke');
  }
  ok(jumps > 0, 'keine Schanzenbahn erzeugt');
}

console.log('Abkürzungsrampe');
{
  // U-Kurven mit Rampe: Die Abkürzung wird nur veröffentlicht, wenn ein Schlag wirklich auf der späteren Bahn landet;
  // buildHole() baut sie bitgleich nach, und die Rampe bleibt im Spec-/Signaturvergleich enthalten.
  let withSc = 0, tried = 0;
  for (let k = 0; k < 40 && withSc < 3; k++) {
    const r = generateHole({ seed: 7100 + k * 13, diff: 2, biome: BIOME_IDS[k % BIOME_IDS.length], arch: 'uturn' });
    tried++;
    if (!r.info.sc) continue;
    withSc++;
    const sc = r.info.sc, C = r.C;
    ok(C.ramps.length === 1, 'Rampe fehlt in der gebauten Bahn');
    const b2 = buildHole(JSON.parse(JSON.stringify(r.info)));
    ok(b2.sigOk, 'Abkürzung: Nachbau weicht von der Signatur ab');
    ok(b2.C.ramps.length === 1 && JSON.stringify(b2.C.ramps[0].tipX) === JSON.stringify(C.ramps[0].tipX), 'Abkürzung: Nachbau hat andere Rampe');
    ok(validateGeometry(C, DIFFS[2]).ok, 'Bahn mit Abkürzung besteht die Geometrieprüfung nicht');
    // Praxis: aus der Bahnmitte in Rampenrichtung; mindestens eine Geschwindigkeit landet auf einem späteren Bahnstück
    const p = C.S[sc.i], from = C.pointAt(p.s, 0);
    let landed = 0;
    for (const v of [3.6, 5, 6.2, 7.4, 8.6, 9.8, 11]) {
      const res = simulate(C, { x: from[0], y: from[2] + R, z: from[1] }, sc.tx, sc.tz, v, 0, { maxT: 12 });
      if (res.ball.holed || (res.ball.rest && !res.ball.out && res.ball.s > p.s + 4.5)) landed++;
    }
    ok(landed >= 1, 'Abkürzung: kein Schlag landet auf dem späteren Bahnstück');
    // Ohne Rampe wäre der Weg länger: Landung liegt weit hinten im Streckenverlauf
    ok(C.S[sc.land.j].s - p.s > 5.5, 'Abkürzung spart zu wenig Weg');
  }
  ok(withSc > 0, `keine U-Kurve mit Abkürzung erzeugt (${tried} Versuche)`);
}

console.log('Rampen: Ball kommt schnell zur Ruhe');
{
  let n = 0, slow = 0, rolled = 0;
  for (let k = 0; k < 40 && n < 24; k++) {
    const spec = generateSpec(4000 + k, 0, { diff: 1 + (k % 3), biome: 'forest', arch: ['ramps', 'terraces', 'jump'][k % 3] });
    if (!spec) continue;
    const C = buildCourse(spec);
    for (const sp of [1.6, 2.4, 3.4, 4.6]) {
      const r = simulate(C, { x: C.tee.x, y: C.tee.h + R, z: C.tee.z }, C.S[0].tx, C.S[0].tz, sp, 0, { maxT: 30 });
      if (r.ball.out || r.ball.holed) continue;
      n++;
      if (!r.ball.rest) rolled++;
      if (r.t > 14) slow++;
    }
  }
  ok(n > 10, 'zu wenige Rampen-Schüsse');
  ok(rolled === 0, `Ball kommt auf Rampen nicht zur Ruhe (${rolled}×)`);
  ok(slow === 0, `Ball braucht auf Rampen über 14 s bis zur Ruhe (${slow}×)`);
}
console.log('Gemischte Schwierigkeit');
{
  const plan = planMatch(99, { diff: 1, mix: true, holes: 18, biome: 'mixed' });
  ok(new Set(plan.map(h => h.diff)).size >= 3, 'Mix enthält zu wenige Schwierigkeiten');
  let rep = 0; for (let i = 1; i < plan.length; i++) if (plan[i].arch === plan[i - 1].arch) rep++;
  ok(rep === 0, 'Mix wiederholt Bahnform direkt');
  for (const h of plan.slice(0, 6)) { const r = generateHole(h); ok(r.sol.ok, 'Mix-Bahn nicht lösbar'); }
}
console.log('Abprall an der Bande');
{
  // Gerade Bande: Einfallswinkel = Ausfallswinkel, Normalgeschwindigkeit × 0,72, Tangentialgeschwindigkeit × 0,96
  // Bahn suchen, deren erste 4 m gerade, eben und gleich breit sind (hängt vom Generator ab – daher kein fester Seed)
  let r = null;
  for (let sd = 91; sd < 191 && !r; sd++) {
    const h = generateHole({ seed: sd, diff: 0, biome: 'forest', arch: 'straight' });
    const S = h.C.S, a = S[0];
    if (S.filter(p => p.s <= 4).every(p => Math.abs(p.hd - a.hd) < 1e-6 && Math.abs(p.h - a.h) < 1e-6 && Math.abs(p.h2 - a.h) < 1e-6 && Math.abs(p.w - a.w) < 1e-6)) r = h;
  }
  ok(!!r, 'Bahn mit gerader, ebener Zufahrt gefunden');
  const C = buildCourse({ ...r.spec, obst: [], zones: [] }), s0 = 1.2, fr = C.frame(s0), p0 = C.pointAt(s0, 0);      // ohne Hindernisse und Zonen
  for (const alpha of [0.35, 0.6, 0.9]) {
    for (const sd of [1, -1]) {
      const b = createBall(p0[0], p0[2] + R, p0[1]); placeBall(b, p0[0], p0[2], p0[1]);
      const v = 4.5, dx = fr.tx * Math.cos(alpha) + fr.nx * sd * Math.sin(alpha), dz = fr.tz * Math.cos(alpha) + fr.nz * sd * Math.sin(alpha);
      shoot(b, dx, dz, v); b.ghost = false;
      const ev = []; let before = null, after = null;
      for (let i = 0; i < 400 && !after; i++) {
        const vx = b.vx, vz = b.vz;
        ev.length = 0; stepBall(b, C, i / 120, 1 / 120, ev);
        if (ev.some(e => e.t === 'hit' && e.kind === 'wall') || ev.some(e => e.t === 'hit')) { before = [vx, vz]; after = [b.vx, b.vz]; }
      }
      ok(!!after, `keine Berührung der Bande (α=${alpha})`);
      if (!after) continue;
      const tn = (x, z) => ({ t: x * fr.tx + z * fr.tz, n: (x * fr.nx + z * fr.nz) * sd });
      const A = tn(...before), Bf = tn(...after);
      ok(Math.abs(Bf.n + A.n * 0.72) < Math.abs(A.n) * 0.12 + 0.05, `Normalanteil kehrt um (α=${alpha}): ${A.n.toFixed(2)} → ${Bf.n.toFixed(2)}`);
      ok(Math.abs(Bf.t - A.t * 0.96) < Math.abs(A.t) * 0.08 + 0.1, `Tangentialanteil bleibt erhalten (α=${alpha}): ${A.t.toFixed(2)} → ${Bf.t.toFixed(2)}`);
    }
  }
  // Bumper: gibt dem Ball mindestens 3,2 Geschwindigkeit nach außen
  let bumpers = 0;
  for (let k = 0; k < 40 && bumpers < 2; k++) {
    const h = generateHole({ seed: 400 + k, diff: 2, biome: 'forest' });
    for (const c of h.C.circles) if (c.kind === 'bumper') {
      const f = h.C.floorAt(c.x, c.z, 99), f0 = h.C.floorAt(c.x - 0.9, c.z, f ? f.h + 0.05 : 99); if (!f || !f0 || Math.abs(f0.h - f.h) > 0.05) continue;   // Anlauf muss auf der Bahn liegen
      bumpers++;
      const b = createBall(c.x - 0.9, f.h + R, c.z); placeBall(b, c.x - 0.9, f.h, c.z); shoot(b, 1, 0, 4); b.ghost = false;
      let out = 0;
      for (let i = 0; i < 300; i++) { stepBall(b, h.C, i / 120, 1 / 120, null); if (b.vx < 0) { out = Math.max(out, -b.vx); } }
      ok(out >= 3, `Bumper schleudert den Ball zurück (${out.toFixed(2)})`);
      break;
    }
  }
}

console.log('Abheben: Steilkurven halten, Hügel nur bei kräftigem Schlag');
{
  // Abheben = Ball geht in die Luft, obwohl direkt darunter Boden liegt (keine Kante/Schanze)
  const fly = (C, p, dx, dz, v) => {
    const b = createBall(p.x, p.y, p.z); b.rest = false; b.lastH = p.y - R; shoot(b, dx, dz, v); b.ghost = false;
    let was = false, bank = 0, lift = 0, hi = 0;
    for (let i = 0; i < 1400 && !b.rest && !b.out && !b.holed; i++) {
      stepBall(b, C, i / 120, 1 / 120, null);
      if (b.air && !was) { const f = C.floorAt(b.x, b.z, b.y - R + 0.02); if (f && b.y - R - f.h < 0.08) { lift++; if (Math.abs(C.frame(Math.max(0, b.s)).bk) > 1e-3) bank++; } }
      if (b.air && lift) { const f = C.floorAt(b.x, b.z, b.y); if (f) hi = Math.max(hi, b.y - R - f.h); }
      was = b.air;
    }
    return { lift, bank, hi };
  };
  let bankShots = 0, bankLift = 0, crests = 0, hardHigh = 0, softLift = 0;
  for (let k = 0; k < 30; k++) {
    const h = generateHole({ seed: 900 + k * 7, diff: 1 + k % 3, biome: 'meadow', arch: k % 2 ? 'banked' : 'ramps' });
    const C = h.C, S = C.S;
    // Steilkurven: volle Kraft aus jedem Punkt davor
    for (let i = 4; i < S.length - 8; i += 6) {
      if (!S.slice(i, i + 16).some(p => Math.abs(p.bk) > 0.05)) continue;
      const p = S[i], q = S[Math.min(S.length - 1, i + 10)];
      for (const v of [VMAX * 0.85, VMAX]) { bankShots++; if (fly(C, { x: p.x, y: p.h + R, z: p.z }, q.x - p.x, q.z - p.z, v).bank) bankLift++; }
    }
    // Wellenkuppen (Mittellinie, keine Steilkurve, nicht am Rand der Bahn)
    for (let i = 12; i < S.length - 12; i++) {
      const p = S[i];
      if (p.drop || p.bk || !(p.h > S[i - 4].h + 0.12 && p.h > S[i + 4].h + 0.12 && p.h >= S[i - 1].h && p.h >= S[i + 1].h)) continue;
      const a = S[i - 10];
      if (S.slice(i - 10, i + 4).some(q => q.drop || Math.abs(q.bk) > 1e-3)) continue;
      crests++;
      if (fly(C, { x: a.x, y: a.h + R, z: a.z }, p.x - a.x, p.z - a.z, VMAX).hi > 0.06) hardHigh++;
      if (fly(C, { x: a.x, y: a.h + R, z: a.z }, p.x - a.x, p.z - a.z, VMAX * 0.5).lift) softLift++;
      i += 8;
    }
  }
  ok(bankShots > 20, `Steilkurven gefunden (${bankShots} Schläge)`);
  ok(bankLift === 0, `Ball hebt in Steilkurven nie ab (${bankLift}/${bankShots})`);
  ok(crests >= 5, `Wellenkuppen gefunden (${crests})`);
  ok(hardHigh >= crests * 0.4, `voller Schlag fliegt über die Kuppe (${hardHigh}/${crests})`);
  console.log(`  Steilkurve ${bankLift}/${bankShots} · Kuppen ${crests}, voll hoch ${hardHigh}, halb abgehoben ${softLift}`);
  ok(softLift === 0, `halber Schlag bleibt auf der Kuppe am Boden (${softLift}/${crests})`);
}

console.log('Bewegliche Hindernisse schieben liegende Bälle weg; frisch geschlagener Ball ist geschützt');
{
  let tested = 0;
  for (let k = 0; k < 60 && tested < 3; k++) {
    const spec = generateSpec(1200 + k, 0, { diff: 3, biome: 'forest', arch: 'gauntlet' });
    if (!spec) continue;
    const C = buildCourse(spec);
    C.dynAt(2);                                                    // Hindernisse so stellen, wie sie beim Schlag (t = 2 s) stehen
    const d = C.dyn.find(x => x.t === 'spinner' || x.t === 'orbiter' || x.t === 'pendulum');
    if (!d) continue;
    const cap = d.caps[0] || d.circ[0];
    const x = cap.ax != null ? (cap.ax + cap.bx) / 2 : cap.x, z = cap.az != null ? (cap.az + cap.bz) / 2 : cap.z;
    const f = C.floorAt(x, z, 99);
    if (!f || f.ny < 0.9995 || C.zoneAt(f.s, f.u)) continue;      // nur ebene Stellen ohne Beschleuniger/Förderband (sonst beschleunigt der Boden)
    tested++;
    // Ball liegt im Wirkbereich des Hindernisses: wird angestoßen und weggeschoben (auch wenn er stillsteht)
    const b = createBall(x, f.h + R, z); placeBall(b, x, f.h, z);
    let nudged = false;
    for (let i = 0; i < 240; i++) { if (b.rest) nudged = nudgeResting(b, C, 2 + i / 120, null) || nudged; else stepBall(b, C, 2 + i / 120, 1 / 120, null); }
    ok(nudged && Math.hypot(b.x - x, b.z - z) > 0.05, 'liegender Ball wird vom beweglichen Hindernis nicht weggeschoben');
    placeBall(b, x, f.h, z);
    shoot(b, 1, 0, 1.2);
    ok(b.ghost, 'Ball nach dem Schlag nicht geschützt');
    let vmax = 0;
    for (let i = 0; i < 12 && !b.rest; i++) { stepBall(b, C, 2 + i / 120, 1 / 120, null); vmax = Math.max(vmax, Math.hypot(b.vx, b.vz)); }
    ok(vmax <= 1.3, `Ball direkt nach dem Schlag von beweglichem Hindernis getroffen (v=${vmax.toFixed(2)})`);
  }
  ok(tested > 0, 'keine Bahn mit Drehhindernis gefunden');
}

console.log('Match-Regeln (Host)');
{
  // Fortschritt kommt als Schnappschuss mit Sequenznummer (sync.js); hier von Hand erzeugt
  const { createMatch, standings, OFFLINE_GRACE } = await import(B + 'match.js');
  let clock = 1000;
  const m = createMatch({ now: () => clock, isHost: () => true, myId: () => 'a', publish: () => {}, generate: async () => ({ seed: 1, attempt: 0, diff: 1, biome: 'forest', arch: 'scurve', par: 3, sig: 'x' }) });
  const cfg = { diff: 1, holes: 2, biome: 'forest', maxStrokes: 4, timeLimit: 60 };
  m.start(cfg, [{ id: 'a', name: 'A', color: 0 }, { id: 'b', name: 'B', color: 1 }, { id: 'c', name: 'C', color: 2 }], 5, [{}, {}]);
  await new Promise(r => setTimeout(r, 5));
  const S = () => m.S;
  const qs = {}, snap = {};
  const prog = (id, patch) => { snap[id] = { ...(snap[id] || { h: 0, n: 0, st: 1, ld: -1, sk: -1, sc: {} }), ...patch }; qs[id] = (qs[id] || 0) + 1; const msg = { k: 'prog', m: S().id, q: qs[id], ...snap[id] }; m.handle(id, msg); return msg; };
  ok(S().ph === 'loading' && S().info, 'Bahn verteilt');
  prog('a', { ld: 0 }); prog('b', { ld: 0 }); m.tick();
  ok(S().ph === 'loading', 'wartet auf alle Spieler');
  prog('c', { ld: 0 }); m.tick();
  ok(S().ph === 'countdown' && S().startAt > clock, 'Countdown nach vollständigem Laden');
  prog('a', { n: 1, st: 0 });
  ok(S().P.a.cur === 0, 'Schlag vor dem Start wird ignoriert');
  clock = S().startAt; m.tick();
  ok(S().ph === 'play', 'Spiel startet zur gemeinsamen Startzeit');
  m.handle('a', { k: 'prog', m: 'fremd', q: 99, h: 0, n: 3, st: 2 });
  ok(S().P.a.cur === 0 && !S().P.a.done, 'Schnappschuss eines anderen Matches abgelehnt');
  const dup = prog('a', { n: 1, st: 0 }); m.handle('a', dup);
  ok(S().P.a.cur === 1, 'doppelte Meldung zählt einmal');
  prog('a', { n: 2, st: 2, sc: { 0: 2 } });
  ok(S().P.a.done && S().P.a.sc[0] === 2, 'Einlochen gewertet');
  for (let n = 1; n <= 4; n++) prog('b', { n, st: 0 });
  prog('b', { n: 4, p: [0, 0, 0], st: 1 });
  ok(S().P.b.done && S().P.b.why === 'limit' && S().P.b.sc[0] === 5, 'Schlaglimit → Limit + 1');
  m.roster([{ id: 'a' }, { id: 'b' }]);
  clock += OFFLINE_GRACE + 1000; m.tick();
  ok(S().P.c.done && S().P.c.why === 'left' && S().P.c.sc[0] === 5, 'Verbindungsabbruch blockiert nicht');
  ok(S().ph === 'holeEnd', 'alle fertig → Zwischenwertung');
  ok(S().nextAt - clock >= 12000, 'Zwischenwertung bleibt ca. 10 s sichtbar');
  prog('a', { sk: 0 }); m.tick();
  ok(S().ph === 'holeEnd' && S().P.a.sk === 0, 'ein Spieler will weiter → wartet auf die anderen');
  prog('b', { sk: 0 }); m.tick();
  await new Promise(r => setTimeout(r, 5));
  await new Promise(r => setTimeout(r, 5));
  ok(S().hole === 1 && S().ph === 'loading', 'alle (verbundenen) wollen weiter → sofort Bahn 2');
  m.roster([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  for (const id of ['a', 'b', 'c']) prog(id, { h: 1, n: 0, st: 1, ld: 1, p: null });
  m.tick(); clock = S().startAt; m.tick();
  m.handle('a', { k: 'prog', m: S().id, q: ++qs.a, h: 0, n: 3, st: 1 });
  ok(S().P.a.cur === 0, 'Meldung für alte Bahn ignoriert');
  prog('a', { h: 1, n: 1, st: 0 }); prog('a', { h: 1, n: 1, st: 2, sc: { 0: 2, 1: 1 } });
  clock = S().endAt + 1600; m.tick();                     // verbundene Spieler: 1,5 s Nachfrist für knappes Einlochen
  ok(S().P.b.why === 'time' && S().P.b.sc[1] === 5, 'Zeitlimit → Limit + 1');
  ok(S().ph === 'final', 'letzte Bahn: Zeitablauf führt direkt zum Ergebnis (ohne Zwischenstand/Countdown)');
  const rows = standings(S(), false);
  ok(rows[0].id === 'a' && rows[0].total === 3 && rows[1].total === 10 && rows[1].rank === 2 && rows[2].rank === 2, 'Rangliste mit gleichem Platz bei Gleichstand: ' + rows.map(r => r.id + r.total + '#' + r.rank).join(' '));
}

console.log(`\n${checks - failures}/${checks} Prüfungen bestanden in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
