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
const { simulate, createBall, placeBall, shoot, stepBall } = await import(B + 'physics/ball.js');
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
  const a = generateSpec(5000 + k, 0, { diff: k % 4, biome: BIOME_IDS[k % 6] });
  const b = generateSpec(5000 + k, 0, { diff: k % 4, biome: BIOME_IDS[k % 6] });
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

console.log('Stehender Ball ist immun');
{
  let tested = 0;
  for (let k = 0; k < 60 && tested < 3; k++) {
    const spec = generateSpec(1200 + k, 0, { diff: 3, biome: 'forest', arch: 'gauntlet' });
    if (!spec) continue;
    const C = buildCourse(spec);
    const d = C.dyn.find(x => x.t === 'spinner' || x.t === 'orbiter' || x.t === 'pendulum');
    if (!d) continue;
    const cap = d.caps[0] || d.circ[0];
    const x = cap.ax != null ? (cap.ax + cap.bx) / 2 : cap.x, z = cap.az != null ? (cap.az + cap.bz) / 2 : cap.z;
    const f = C.floorAt(x, z, 99);
    if (!f) continue;
    tested++;
    // Ball liegt genau im Hindernis (z. B. nach dem Stehenbleiben unter dem Drehbalken) – wird nie weggeschleudert
    const b = createBall(x, f.h + R, z); placeBall(b, x, f.h, z);
    for (let i = 0; i < 240; i++) stepBall(b, C, i / 120, 1 / 120, null);
    ok(b.rest && b.vx === 0 && b.vz === 0, 'ruhender Ball wurde bewegt');
    shoot(b, 1, 0, 1.2);
    ok(b.ghost, 'Ball nach dem Schlag nicht geschützt');
    let vmax = 0;
    for (let i = 0; i < 40 && !b.rest; i++) { stepBall(b, C, 2 + i / 120, 1 / 120, null); vmax = Math.max(vmax, Math.hypot(b.vx, b.vz)); }
    ok(vmax <= 1.3, `Ball direkt nach dem Schlag von beweglichem Hindernis getroffen (v=${vmax.toFixed(2)})`);
  }
  ok(tested > 0, 'keine Bahn mit Drehhindernis gefunden');
}

console.log('Match-Regeln (Host)');
{
  const { createMatch, standings } = await import(B + 'match.js');
  let clock = 1000;
  const m = createMatch({ now: () => clock, isHost: () => true, myId: () => 'a', publish: () => {}, generate: async () => ({ seed: 1, attempt: 0, diff: 1, biome: 'forest', arch: 'scurve', par: 3, sig: 'x' }) });
  const cfg = { diff: 1, holes: 2, biome: 'forest', maxStrokes: 4, timeLimit: 60 };
  m.start(cfg, [{ id: 'a', name: 'A', color: 0 }, { id: 'b', name: 'B', color: 1 }, { id: 'c', name: 'C', color: 2 }], 5, [{}, {}]);
  await new Promise(r => setTimeout(r, 5));
  const S = () => m.S;
  ok(S().ph === 'loading' && S().info, 'Bahn verteilt');
  m.handle('a', { k: 'loaded', h: 0 }); m.handle('b', { k: 'loaded', h: 0 }); m.tick();
  ok(S().ph === 'loading', 'wartet auf alle Spieler');
  m.handle('c', { k: 'loaded', h: 0 }); m.tick();
  ok(S().ph === 'countdown' && S().startAt > clock, 'Countdown nach vollständigem Laden');
  m.handle('a', { k: 'shot', h: 0, n: 1, pw: 0.5 });
  ok(S().P.a.cur === 0, 'Schlag vor dem Start wird ignoriert');
  clock = S().startAt; m.tick();
  ok(S().ph === 'play', 'Spiel startet zur gemeinsamen Startzeit');
  m.handle('a', { k: 'shot', h: 0, n: 1, pw: 7 });
  ok(S().P.a.cur === 0, 'ungültige Schlagkraft abgelehnt');
  m.handle('a', { k: 'shot', h: 0, n: 1, pw: 0.6 }); m.handle('a', { k: 'shot', h: 0, n: 1, pw: 0.6 });
  ok(S().P.a.cur === 1, 'doppelte Meldung zählt einmal');
  m.handle('a', { k: 'holed', h: 0, n: 2 });
  ok(S().P.a.done && S().P.a.sc[0] === 2, 'Einlochen gewertet');
  for (let n = 1; n <= 4; n++) m.handle('b', { k: n % 2 ? 'shot' : 'pen', h: 0, n, pw: 0.4 });
  m.handle('b', { k: 'rest', h: 0, n: 4, p: [0, 0, 0] });
  ok(S().P.b.done && S().P.b.why === 'limit' && S().P.b.sc[0] === 5, 'Schlaglimit → Limit + 1');
  m.roster([{ id: 'a' }, { id: 'b' }]);
  clock += 26000; m.tick();
  ok(S().P.c.done && S().P.c.why === 'left' && S().P.c.sc[0] === 5, 'Verbindungsabbruch blockiert nicht');
  ok(S().ph === 'holeEnd', 'alle fertig → Zwischenwertung');
  clock = S().nextAt + 1; m.tick();
  await new Promise(r => setTimeout(r, 5));
  ok(S().hole === 1 && S().ph === 'loading', 'gemeinsamer Wechsel auf Bahn 2');
  m.roster([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  for (const id of ['a', 'b', 'c']) m.handle(id, { k: 'loaded', h: 1 });
  m.tick(); clock = S().startAt; m.tick();
  m.handle('a', { k: 'shot', h: 0, n: 3, pw: 0.5 });
  ok(S().P.a.cur === 0, 'Meldung für alte Bahn ignoriert');
  m.handle('a', { k: 'shot', h: 1, n: 1, pw: 0.5 }); m.handle('a', { k: 'holed', h: 1, n: 1 });
  clock = S().endAt; m.tick();
  ok(S().P.b.why === 'time' && S().P.b.sc[1] === 5, 'Zeitlimit → Limit + 1');
  ok(S().ph === 'holeEnd', 'Zeitablauf beendet die Bahn');
  clock = S().nextAt + 1; m.tick();
  ok(S().ph === 'final', 'Endergebnis nach letzter Bahn');
  const rows = standings(S(), false);
  ok(rows[0].id === 'a' && rows[0].total === 3 && rows[1].total === 10 && rows[1].rank === 2 && rows[2].rank === 2, 'Rangliste mit gleichem Platz bei Gleichstand: ' + rows.map(r => r.id + r.total + '#' + r.rank).join(' '));
}

console.log(`\n${checks - failures}/${checks} Prüfungen bestanden in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
