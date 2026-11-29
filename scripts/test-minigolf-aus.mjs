/**
 * Prüfstand Minigolf „Aus“ (ohne Browser): festes Gelände, Rückholsprung, Kantenhilfe, Einklemmschutz.
 *
 *   node scripts/test-minigolf-aus.mjs
 *
 *  - Gelände: Der Ball fällt außerhalb der Bahn nie unter das Gelände; ohne Rückholhilfe wird er nach kurzer Zeit „Aus“.
 *  - Rückholsprung: Direkt neben der Bande hüpft der Ball einmal zurück auf die Bahn (kein Aus).
 *  - Kantenhilfe: Ein Sprung knapp unter eine höhere Kante landet auf der Kante, nicht tief darunter.
 *  - Einklemmen: Ein bewegliches Teil drückt den Ball nie durch die Bande; wird er trotzdem hinausgedrückt, kommt er zurück.
 *  - Ohne Gelände (Generator, Löser) bleibt alles wie vorher.
 *
 * Mit OLD=1 vergleicht der Test zusätzlich gegen games/minigolf/js/physics/ball_old.js (nur lokal, zum Vorher/Nachher-Vergleich).
 */
const B = new URL('../games/minigolf/js/', import.meta.url).href;
const { generateHole } = await import(B + 'course/index.js');
const P = await import(B + 'physics/ball.js');
const { createBall, stepBall, safeSpot } = P;
const { R, PHYS_DT } = await import(B + 'core/const.js');
const OLD = process.env.OLD ? await import(B + 'physics/ball_old.js') : null;

let checks = 0, failures = 0;
const ok = (c, msg) => { checks++; if (!c) failures++; console.log((c ? "  ✓ " : "  ✗ ") + msg); };

function hole(arch, seed = 4242, diff = 1) { return generateHole({ seed, diff, biome: 'meadow', arch }).C; }
const norm = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
/** Eine Bande mit Außenrichtung (weg von der Mittellinie). */
function wallSample(C, k = 0.5) {
  // Seitenbanden (kurze Stücke entlang der Bahn), nicht die Rückwand am Abschlag; nur Stücke mit gerader Nachbarschaft und Boden davor
  const walls = C.segs.filter(s => {
    if (s.kind !== 'wall' || Math.hypot(s.bx - s.ax, s.bz - s.az) > 0.4) return false;
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    return Math.hypot(mx - C.tee.x, mz - C.tee.z) > 2 && Math.hypot(mx - C.cup.x, mz - C.cup.z) > 2;
  });
  const s = walls[Math.floor(walls.length * k)];
  const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
  let best = null, bd = 1e9;
  for (const p of C.S) { const d = Math.hypot(p.x - mx, p.z - mz); if (d < bd) { bd = d; best = p; } }
  const [ox, oz] = norm(mx - best.x, mz - best.z);
  if (!(Math.hypot(mx - best.x, mz - best.z) > 0.3)) throw new Error('Bande ohne Abstand zur Mittellinie');
  return { s, mx, mz, ox, oz, h: best.h2 };
}
function run(b, C, t0, secs, mod) {
  let t = t0;
  const ev = [];
  for (let i = 0; i < secs * 120 && !b.rest && !b.out && !b.holed; i++) {
    t += PHYS_DT; ev.length = 0;
    (mod || P).stepBall(b, C, t, PHYS_DT, ev);
  }
  return { t, ev };
}

console.log('Festes Gelände');
{
  const C = hole('straight');
  const w = wallSample(C), gy = w.h - 0.3;
  C.terrain = { h: () => gy, water: -100 };
  // Ball knapp außerhalb der Bande, leicht über dem Gelände, ohne Rückholhilfe
  const b = createBall(w.mx + w.ox * 0.5, gy + R + 0.2, w.mz + w.oz * 0.5);
  b.air = true; b.rest = false; b.lastH = w.h; b.hopUsed = true; b.vx = w.ox * 1.2; b.vz = w.oz * 1.2;
  let t = 0, below = 0;
  const ev = [];
  for (let i = 0; i < 600 && !b.out; i++) { t += PHYS_DT; stepBall(b, C, t, PHYS_DT, ev); if (b.y - R < gy - 1e-6) below++; }
  ok(below === 0, 'Ball sinkt nie unter das Gelände (' + below + ' Schritte)');
  ok(b.out === 'fall', 'Ball liegt außen auf dem Gelände → Aus');
  ok(t < 1.2, 'Aus kommt schnell (' + t.toFixed(2) + ' s)');
  // Ohne Gelände wie bisher: fällt weiter (Generator/Löser)
  delete C.terrain;
  const b2 = createBall(w.mx + w.ox * 0.5, gy + R + 0.2, w.mz + w.oz * 0.5);
  b2.air = true; b2.rest = false; b2.lastH = w.h; b2.hopUsed = true;
  t = 0; for (let i = 0; i < 600 && !b2.out; i++) { t += PHYS_DT; stepBall(b2, C, t, PHYS_DT, []); }
  ok(b2.out === 'fall' && b2.y < gy - 1.0, 'ohne C.terrain fällt der Ball wie vorher durch');
}

console.log('Rückholsprung');
{
  let back = 0, tot = 0;
  for (const [arch, seed] of [['straight', 4242], ['scurve', 77], ['serpentine', 91], ['loop', 5], ['ramps', 12]]) {
    const C = hole(arch, seed);
    for (const k of [0.15, 0.4, 0.65, 0.9]) {
      const w = wallSample(C, k), gy = w.h - 0.3;
      C.terrain = { h: () => gy, water: -100 };
      const b = createBall(w.mx + w.ox * 0.3, gy + R + 0.03, w.mz + w.oz * 0.3);
      b.air = true; b.rest = false; b.lastH = w.h; b.vy = -1.2;
      run(b, C, 0, 4);
      tot++;
      if (!b.out && C.floorAt(b.x, b.z, b.y) && b.y - R > gy + 0.1) back++;
    }
  }
  ok(back >= tot * 0.8, `Rückholsprung bringt den Ball zurück auf die Bahn (${back}/${tot})`);
  // nur einmal pro Schlag
  const C = hole('straight'); const w = wallSample(C), gy = w.h - 0.3;
  C.terrain = { h: () => gy, water: -100 };
  const b = createBall(w.mx + w.ox * 0.3, gy + R, w.mz + w.oz * 0.3);
  b.air = true; b.rest = false; b.lastH = w.h; b.hopUsed = true;
  run(b, C, 0, 3);
  ok(b.out === 'fall', 'ohne Rückholsprung (schon benutzt) bleibt es beim Aus');
  // Mit Schwung hinausgeflogen: kein Zurückhüpfen (nur wer langsam über die Kante rollt, bekommt die Hilfe)
  const bf = createBall(w.mx + w.ox * 0.3, gy + R + 0.03, w.mz + w.oz * 0.3);
  bf.air = true; bf.rest = false; bf.lastH = w.h; bf.vy = -1.2; bf.vx = w.ox * 3.5; bf.vz = w.oz * 3.5;
  run(bf, C, 0, 4);
  ok(bf.out === 'fall', 'mit Schwung hinausgeflogen → Aus, kein Rückholsprung');
}

console.log('Unter der Bahn');
{
  // Ball liegt neben einer offenen Kante auf dem Gelände (~0,3 unter der Spielfläche) und rollt zur Bahn hin
  let tot = 0, onTrack = 0, under = 0;
  for (let seed = 1; seed < 60 && tot < 30; seed++) {
    let C; try { C = hole(undefined, seed, 3); } catch (e) { continue; }
    for (let i = 3; i < C.N - 3 && tot < 30; i++) for (const [flag, ed] of [[2, C.edgeL], [4, C.edgeR]]) {
      if (!(C.fl[i] & flag) || (C.fl[i] & 1) || C.S[i].bk) continue;
      const p = C.S[i], ex = ed[i], [nx, nz] = norm(ex[0] - p.x, ex[1] - p.z), gy = p.h2 - 0.3;
      C.terrain = { h: () => gy, water: -100 };
      const b = createBall(ex[0] + nx * 0.3, gy + R, ex[1] + nz * 0.3);
      b.air = true; b.rest = false; b.lastH = p.h2; b.hopUsed = true; b.vx = -nx * 1.5; b.vz = -nz * 1.5;
      tot++;
      run(b, C, 0, 5);
      const u = C.floorAt(b.x, b.z, b.y + R + 0.6);
      if (!b.out && u && u.h > b.y - R + 0.05) under++; else if (!b.out) onTrack++;
    }
  }
  ok(tot >= 10, 'offene Kanten gefunden (' + tot + ')');
  ok(under === 0, `Ball bleibt nie unter der Bahn liegen (${under}/${tot})`);
  ok(onTrack >= tot * 0.8, `Ball rollt vom Gelände zurück auf die Bahn (${onTrack}/${tot})`);
}

console.log('Kantenhilfe');
{
  let tot = 0, up = 0, upOld = 0;
  for (const seed of [11, 22, 33, 44, 55, 66]) {
    let C;
    try { C = hole('terraces', seed, 2); } catch (e) { continue; }
    for (let i = 2; i < C.N - 2; i++) {
      const p = C.S[i];
      if (!p.drop || p.drop < 0.3) continue;
      // Ball auf der tieferen Seite, 0,10 unter der Kante, fliegt gegen die Stirnfläche
      const run1 = mod => {
        const x = p.x + p.tx * (R + 0.01), z = p.z + p.tz * (R + 0.01), y = p.h - 0.1 + R;
        const b = createBall(x, y, z); b.air = true; b.rest = false; b.lastH = p.h2; b.vx = -p.tx * 1.0; b.vz = -p.tz * 1.0; b.vy = 0.3;
        const ev = []; let t = 0;
        for (let k = 0; k < 120 && !b.out; k++) { t += PHYS_DT; (mod || P).stepBall(b, C, t, PHYS_DT, ev); }
        return b.y - R > p.h - 0.05;      // oben gelandet
      };
      tot++; if (run1()) up++; if (OLD && run1(OLD)) upOld++;
    }
  }
  ok(tot > 0, 'Terrassenbahnen mit Stufen gefunden (' + tot + ')');
  ok(up >= tot * 0.9, `Sprung knapp unter die Kante landet auf der Kante (${up}/${tot}${OLD ? ', alt: ' + upOld : ''})`);
}

const SPD = Number(process.env.SPD) || 4, RR = Number(process.env.RR) || 0.2;
console.log("Einklemmen");
{
  let leaks = 0, leaksOld = 0, runs = 0, outs = 0, outsOld = 0;
  for (const [arch, seed] of [['straight', 4242], ['scurve', 77], ['serpentine', 91], ['straight', 6]]) {
    const C = hole(arch, seed);
    for (const k of [0.2, 0.5, 0.8]) for (const mod of OLD ? [P, OLD] : [P]) {
      const w = wallSample(C, k), gy = w.h;
      C.terrain = { h: () => gy - 0.3, water: -100 };
      // Schieber: lange Kapsel parallel zur Bande, schiebt mit 4/s nach außen
      const tx = -w.oz, tz = w.ox;
      const x0 = w.mx - w.ox * 0.55, z0 = w.mz - w.oz * 0.55;
      const T0 = 0.2;
      C.dynAt = t => {
        const o = Math.max(0, t - T0) * 1.8, dx = w.ox * o, dz = w.oz * o;
        return [{ t: 'slider', eval() {}, circ: [], caps: [{ ax: x0 + dx - tx * 0.5, az: z0 + dz - tz * 0.5, bx: x0 + dx + tx * 0.5, bz: z0 + dz + tz * 0.5, rr: RR, y0: gy - 0.1, y1: gy + 0.4, vx: w.ox * SPD, vz: w.oz * SPD, e: 0.6 }] }];
      };
      const b = createBall(w.mx - w.ox * 0.3, gy + R, w.mz - w.oz * 0.3);
      b.air = false; b.rest = false; b.lastH = gy; b.safe = { x: b.x, y: b.y, z: b.z };
      let t = 0, pen = 0;
      const ev = [];
      for (let i = 0; i < 6 * 120 && !b.out; i++) {
        t += PHYS_DT; ev.length = 0; mod.stepBall(b, C, t, PHYS_DT, ev);

      }
      if (!b.out && !C.floorAt(b.x, b.z, b.y + 0.5)) pen++;        // am Ende nicht mehr über der Bahn = durch die Bande gedrückt
      if (mod === P) { runs++; if (pen) leaks++; if (b.out) outs++; } else { if (pen) leaksOld++; if (b.out) outsOld++; }
    }
  }
  ok(leaks === 0, `Ball wird nie durch die Bande gedrückt (${leaks}/${runs}${OLD ? ', alt: ' + leaksOld : ''})`);
  ok(outs === 0, `Eingeklemmter Ball landet nicht im Aus (${outs}/${runs}${OLD ? ', alt: ' + outsOld : ''})`);
}

console.log('Bandenkante im Flug');
{
  // Ball fliegt waagrecht auf eine Bande zu: unter der Oberkante prallt er flach zurück; trifft er die Kante unter seiner Mitte,
  // springt er schräg nach oben ab; deutlich darüber rollt er über die Kante hinweg
  // (vorher prallte er bis 0,088 über der Kante wie an einer senkrechten Wand flach ab).
  const C = hole('straight');
  const out = [];
  for (const k of [0.3, 0.5, 0.7]) {
    const w = wallSample(C, k), top = w.s.y1;
    const res = {};
    for (const [name, dy] of [['unter', -0.04], ['knapp', 0.045], ['drüber', 0.085]]) {
      const b = createBall(w.mx - w.ox * 0.2, top + dy, w.mz - w.oz * 0.2);
      b.air = true; b.rest = false; b.lastH = w.h; b.hopUsed = true; b.vx = w.ox * 5; b.vz = w.oz * 5; b.vy = 0;
      let t = 0, crossed = false, up = null;
      for (let i = 0; i < 40; i++) {
        const ev = [];
        t += PHYS_DT; stepBall(b, C, t, PHYS_DT, ev);
        if (up === null && ev.some(e => e.t === 'hit')) up = b.vy;       // senkrechte Geschwindigkeit direkt nach dem Stoß
        if ((b.x - w.mx) * w.ox + (b.z - w.mz) * w.oz > 0.15) crossed = true;
        if (b.out) break;
      }
      res[name] = crossed; res[name + 'Up'] = up === null ? 0 : up;
    }
    out.push(res);
  }
  ok(out.every(r => !r.unter), 'Ball knapp unter der Oberkante prallt zurück');
  ok(out.every(r => r.unterUp < 0.5), 'flacher Abprall unter der Oberkante (' + out.map(r => r.unterUp.toFixed(2)).join(' ') + ')');
  ok(out.every(r => r.knappUp > 1.5), 'Treffer auf die Kante wirft den Ball nach oben (' + out.map(r => r.knappUp.toFixed(2)).join(' ') + ')');
  ok(out.every(r => r.drüber), 'Ball deutlich über der Oberkante fliegt über die Bande (' + out.map(r => r.drüber ? 1 : 0).join(' ') + ')');
}

console.log('Zurücksetzen');
{
  const C = hole('straight');
  const p = C.tee, gy = p.h;
  C.dynAt = () => [{ t: 'slider', eval() {}, circ: [{ x: p.x, z: p.z, r: 0.3, y0: gy - 0.1, y1: gy + 0.5, vx: 0, vz: 0, e: 0.6 }], caps: [] }];
  const sp = safeSpot(C, 0, p.x, gy + R, p.z);
  ok(Math.hypot(sp.x - p.x, sp.z - p.z) > 0.3 + R, 'Rücksetzpunkt liegt nicht im beweglichen Hindernis');
  ok(!!C.floorAt(sp.x, sp.z, gy + 0.3), 'Rücksetzpunkt liegt auf der Bahn');
}

console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
