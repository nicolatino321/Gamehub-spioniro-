/**
 * Drift-Prüfstand für Turbo Rush Evolution (ohne Browser).
 *
 *   node scripts/test-turborush-evolution-drift.mjs
 *
 * Fährt alle Fahrzeugtypen auf einer unendlichen, ebenen Fläche (keine Banden)
 * und prüft das Arcade-Drift-Modell:
 *  - Auslösen: Taste + Lenken → Hüpfer, Drift beim Aufsetzen (< 0,45 s); nur Taste → kein Drift;
 *    Einlenken innerhalb der Gnadenfrist nach dem Aufsetzen startet ihn noch, deutlich später nicht mehr
 *  - Halten: 3 s Drift ohne Dreher, Karosseriewinkel im Band, Fahrtrichtung folgt
 *    der Karosserie ohne Ausbrechen, Tempo bleibt erhalten
 *  - Lenkung: Einlenken = engerer, Gegenlenken = weiterer Radius, Richtung bleibt
 *  - Übergänge: Gierrate ändert sich pro Schritt nur begrenzt (kein Ruck)
 *  - Ausleiten: Mini-Turbo nach Stufe ≥ 2, Karosserie dreht in < 0,9 s zurück
 */
const B = new URL('../games/turborush-evolution/js/', import.meta.url).href;
const V = await import(B + 'physics/vehicle.js');
const { deriveSpec, CAR_TYPES } = await import(B + 'physics/cars.js');

const L = 1e6;
/** Ebene Teststrecke entlang +z, unendlich breit. */
const flat = {
  L, n: 1, ds: 1, biome: { shoulder: { kind: 'grass' } },
  features: { boosts: [] },
  locate(x, z, hint, out = {}) {
    Object.assign(out, { i: 0, t: 0, s: ((z % L) + L) % L, cx: 0, cz: z, tx: 0, tz: 1, rx: -1, rz: 0, d: -x, halfW: 5000, shL: 0, shR: 0, tanBank: 0, flags: 0, surf: 0 });
    return out;
  },
  surface(loc, out = {}) { out.y = 0; out.nx = 0; out.ny = 1; out.nz = 0; out.slope = 0; return out; },
  frameAt(s, out = {}) { return Object.assign(out, { x: 0, z: s, y: 0, tx: 0, tz: 1, rx: -1, rz: 0, i: 0, t: 0, s, halfW: 5000, shL: 0, shR: 0, tanBank: 0, flags: 0, surf: 0, heading: 0 }); },
  pointAt(s, d, out = {}) { return Object.assign(out, { x: -d, y: 0, z: s, d }); },
};

let failures = 0;
const fail = (msg) => { failures++; console.log('  FEHLER: ' + msg); };
const DT = V.DT;

function makeCar(type) {
  const v = V.createVehicle(flat, deriveSpec(type, 2));
  V.placeOnGrid(v, 100, 0);
  return v;
}
function runUp(v, speed) {
  // gerade beschleunigen bis zum Zieltempo
  for (let t = 0; t < 20 && Math.hypot(v.vx, v.vz) < speed; t += DT) V.stepVehicle(v, { throttle: 1, steer: 0, drift: false }, DT);
  v.events.length = 0;
}
const velYaw = v => Math.atan2(v.vx, v.vz);
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

for (const car of CAR_TYPES) {
  console.log(`${car.name}:`);
  // ── 1. Auslösen + 3 s halten (rechts, voll eingelenkt) ──
  {
    const v = makeCar(car.id);
    runUp(v, 30);
    const v0 = Math.hypot(v.vx, v.vz);
    let startT = null, t = 0, maxSlip = 0, minSlip = 9, maxDelta = 0, maxVelErr = 0, lastRate = v.yawRate, spins = 0;
    let boost = null, yawStart = v.yaw;
    while (t < 3.2) {
      V.stepVehicle(v, { throttle: 1, steer: 1, drift: true }, DT); t += DT;
      if (v.drift.on && startT == null) startT = t;
      if (v.drift.on && v.drift.time > 0.5) {
        maxSlip = Math.max(maxSlip, Math.abs(v.slip)); minSlip = Math.min(minSlip, Math.abs(v.slip));
        maxVelErr = Math.max(maxVelErr, Math.abs(wrap(velYaw(v) - v.yaw)));
      }
      maxDelta = Math.max(maxDelta, Math.abs(v.yawRate - lastRate)); lastRate = v.yawRate;
      for (const e of v.events) if (e.type === 'spin') spins++;
      v.events.length = 0;
    }
    const speed = Math.hypot(v.vx, v.vz);
    const radius = speed / Math.max(1e-3, Math.abs(v.yawRate));
    const level = v.drift.level;
    // loslassen
    let backT = null;
    for (let k = 0; k < 150; k++) {
      V.stepVehicle(v, { throttle: 1, steer: 0, drift: false }, DT);
      for (const e of v.events) if (e.type === 'boost') boost = e.kind;
      v.events.length = 0;
      maxDelta = Math.max(maxDelta, Math.abs(v.yawRate - lastRate)); lastRate = v.yawRate;
      if (backT == null && Math.abs(v.slip) < 0.04) backT = (k + 1) * DT;
    }
    console.log(`  Start ${startT?.toFixed(2)} s · Winkel ${minSlip.toFixed(2)}–${maxSlip.toFixed(2)} rad · Radius ${radius.toFixed(1)} m · Tempo ${(v0 * 3.6).toFixed(0)}→${(speed * 3.6).toFixed(0)} km/h · Stufe ${level} → ${boost} · zurück ${backT?.toFixed(2)} s · max ΔGier ${(maxDelta / DT).toFixed(1)} rad/s² · Schiebewinkel ${maxVelErr.toFixed(3)}`);
    if (startT == null || startT > 0.45) fail(`${car.name}: Drift startet nicht zuverlässig (${startT})`);
    if (spins) fail(`${car.name}: Dreher im Drift`);
    if (maxSlip > 0.58 || minSlip < 0.22) fail(`${car.name}: Karosseriewinkel außerhalb des Bands (${minSlip.toFixed(2)}–${maxSlip.toFixed(2)})`);
    if (maxVelErr > 0.12) fail(`${car.name}: Auto rutscht seitlich weg (${maxVelErr.toFixed(3)} rad)`);
    if (speed < v0 * 0.9) fail(`${car.name}: Drift kostet zu viel Tempo (${(speed / v0).toFixed(2)})`);
    if (radius < 14 || radius > 40) fail(`${car.name}: Driftradius unpassend (${radius.toFixed(1)} m)`);
    if (level < 2 || !boost || !boost.startsWith('drift')) fail(`${car.name}: Kein Mini-Turbo (Stufe ${level}, ${boost})`);
    if (backT == null || backT > 0.9) fail(`${car.name}: Karosserie dreht zu langsam zurück (${backT})`);
    if (maxDelta / DT > 40) fail(`${car.name}: Ruck in der Gierrate (${(maxDelta / DT).toFixed(1)} rad/s²)`);
    void yawStart;
  }
  // ── 2. Lenkband: eng / neutral / gegengelenkt, Richtung bleibt ──
  {
    const radii = [];
    for (const steer of [1, 0, -1]) {
      const v = makeCar(car.id);
      runUp(v, 30);
      for (let t = 0; t < 0.6; t += DT) V.stepVehicle(v, { throttle: 1, steer: 1, drift: true }, DT);
      for (let t = 0; t < 1.2; t += DT) V.stepVehicle(v, { throttle: 1, steer, drift: true }, DT);
      radii.push({ r: Math.hypot(v.vx, v.vz) / Math.abs(v.yawRate), dir: Math.sign(-v.yawRate), on: v.drift.on });
    }
    console.log(`  Radius eng ${radii[0].r.toFixed(1)} · neutral ${radii[1].r.toFixed(1)} · gegen ${radii[2].r.toFixed(1)} m`);
    if (!(radii[0].r < radii[1].r && radii[1].r < radii[2].r)) fail(`${car.name}: Lenkung verstellt den Radius nicht`);
    if (radii.some(x => !x.on || x.dir !== 1)) fail(`${car.name}: Gegenlenken beendet/dreht den Drift`);
  }
  // ── 3. Hüpfer ohne Lenken: Gnadenfrist nach dem Aufsetzen, später kein Drift mehr ──
  {
    const hopLand = (v) => {
      let hop = false, early = false, landT = null;
      for (let t = 0; t < 0.6; t += DT) {
        const wasAir = !v.grounded;
        V.stepVehicle(v, { throttle: 1, steer: 0, drift: true }, DT);
        for (const e of v.events) if (e.type === 'hop') hop = true;
        v.events.length = 0;
        if (v.drift.on) early = true;
        if (wasAir && v.grounded && landT == null) { landT = t; break; }
      }
      return { hop, early, landT };
    };
    // a) innerhalb der Gnadenfrist einlenken → Drift
    const a = makeCar(car.id); runUp(a, 25);
    const ra = hopLand(a);
    let late = null;
    for (let t = 0; t < 0.3; t += DT) { V.stepVehicle(a, { throttle: 1, steer: -1, drift: true }, DT); if (a.drift.on && late == null) late = t; }
    if (!ra.hop) fail(`${car.name}: kein Hüpfer beim Drücken`);
    if (ra.early) fail(`${car.name}: Drift ohne Lenken ausgelöst`);
    if (late == null || a.drift.dir !== -1) fail(`${car.name}: Einlenken in der Gnadenfrist startet keinen Drift`);
    // b) deutlich später einlenken → kein Drift (neu hüpfen nötig)
    const b = makeCar(car.id); runUp(b, 25);
    hopLand(b);
    for (let t = 0; t < 0.3; t += DT) V.stepVehicle(b, { throttle: 1, steer: 0, drift: true }, DT);
    let lateB = false;
    for (let t = 0; t < 0.4; t += DT) { V.stepVehicle(b, { throttle: 1, steer: -1, drift: true }, DT); if (b.drift.on) lateB = true; }
    if (lateB) fail(`${car.name}: Drift startet noch lange nach dem Aufsetzen`);
  }
  // ── 4. Einschwenken sichtbar: Karosseriewinkel baut sich über ~0,3 s auf ──
  {
    const v = makeCar(car.id); runUp(v, 28);
    let t0 = null, slipAt = null;
    for (let t = 0; t < 1.2; t += DT) {
      V.stepVehicle(v, { throttle: 1, steer: 1, drift: true }, DT);
      if (v.drift.on && t0 == null) t0 = t;
      if (t0 != null && slipAt == null && t - t0 >= 0.1) slipAt = Math.abs(v.slip);
    }
    if (slipAt == null || slipAt > 0.25) fail(`${car.name}: Heck bricht schlagartig aus (${slipAt?.toFixed(2)} rad nach 0,1 s)`);
  }
}
console.log(failures ? `\n${failures} Probleme gefunden.` : '\nDrift-Verhalten bestanden.');
process.exit(failures ? 1 : 0);
