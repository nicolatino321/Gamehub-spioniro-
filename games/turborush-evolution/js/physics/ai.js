/**
 * ai.js – Computergegner (rein, Node-testbar).
 *
 * Pro Strecke wird einmal eine Ideallinie (seitlicher Versatz je Knoten) und
 * ein Geschwindigkeitsprofil berechnet. Das Profil folgt demselben Lenkmodell
 * wie vehicle.js (maximale Gierrate sinkt mit dem Tempo), inklusive Brems-
 * Rückwärtsdurchlauf. Die Fahrer folgen der Linie per Pure-Pursuit, driften in
 * langen Kurven, weichen Gefahren aus und überholen seitlich.
 *
 * Fahrstile (seit 19.11.2026): Jeder Bot hat eine eigene Persönlichkeit – wie stark
 * er die Ideallinie nutzt, bevorzugte Spur, Kurventempo, Bremspunkt, Lenkverhalten,
 * Driftlust, Pendeln auf Geraden, Fehlerquote und Überholfreude. Vorher fuhren alle
 * Bots dieselbe Linie im selben Tempo („Perlenkette“).
 */
import { clamp, wrapAngle, arcDelta, wrapS, TAU } from '../core/util.js';
import { FLAG } from '../track/trackModel.js';

export function prepareAI(track) {
  const { n, ds, kappa, halfW } = track;
  // Ideallinie: in Kurven zur Innenseite, durch Glättung entsteht außen-innen-außen
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = kappa[i];
    const amt = clamp(Math.abs(k) * 55, 0, 1);
    raw[i] = -Math.sign(k) * amt * Math.max(0, halfW[i] - 2.6);
    if (track.flags[i] & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING)) raw[i] = 0;
  }
  let line = raw;
  for (let p = 0; p < 3; p++) {
    const b = new Float32Array(n);
    const R = 6;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += line[(i + k + n) % n];
      b[i] = s / (2 * R + 1);
    }
    line = b;
  }
  for (let i = 0; i < n; i++) line[i] = clamp(line[i], -(halfW[i] - 2), halfW[i] - 2);
  // Anlauf auf Schanzen: mittig über das Boost-Feld
  for (const j of track.features.jumps) {
    for (let s = j.s0 - 55; s <= j.sEnd; s += ds) {
      const i = Math.floor(wrapS(s, track.L) / ds) % n;
      const w = clamp((s - (j.s0 - 55)) / 15, 0, 1);
      line[i] *= 1 - w;
    }
  }
  return { line, n, ds };
}

/** Fahrstil-Vorlagen; jeder Bot bekommt eine davon mit eigener Streuung. */
const STYLES = {
  profi:     { lineAmp: 1.0, corner: 1.0, brake: 1.0, look: 1.0, gain: 1.0, drift: 0.016, wander: 0.5, weave: 0.1, mistake: 0.004, overtake: 1.0, cutter: 0.6, rocket: 0.6 },
  rowdy:     { lineAmp: 0.75, corner: 1.035, brake: 0.7, look: 0.85, gain: 1.25, drift: 0.014, wander: 1.4, weave: 0.6, mistake: 0.02, overtake: 1.6, cutter: 1, rocket: 0.5 },
  smooth:    { lineAmp: 1.12, corner: 0.96, brake: 1.25, look: 1.25, gain: 0.8, drift: 0.03, wander: 0.4, weave: 0, mistake: 0.004, overtake: 0.6, cutter: 0.2, rocket: 0.4 },
  drifter:   { lineAmp: 0.95, corner: 1.0, brake: 0.9, look: 1.0, gain: 1.05, drift: 0.009, wander: 0.9, weave: 0.25, mistake: 0.01, overtake: 1.0, cutter: 0.7, rocket: 0.45 },
  cautious:  { lineAmp: 0.6, corner: 0.93, brake: 1.3, look: 1.15, gain: 0.9, drift: 99, wander: 1.0, weave: 0.3, mistake: 0.008, overtake: 0.5, cutter: 0, rocket: 0.25 },
  wild:      { lineAmp: 0.55, corner: 1.02, brake: 0.8, look: 0.8, gain: 1.35, drift: 0.012, wander: 2.0, weave: 1.1, mistake: 0.03, overtake: 1.3, cutter: 1, rocket: 0.35 },
};
export const STYLE_NAMES = Object.keys(STYLES);

/** Fahrstil mit Streuung; idx verteilt die Vorlagen gleichmäßig über das Feld. */
export function makePersonality(rng, idx = 0) {
  const name = STYLE_NAMES[(idx + Math.floor(rng() * 2)) % STYLE_NAMES.length];
  const base = STYLES[name];
  const j = (v, a) => v * (1 + (rng() * 2 - 1) * a);
  return {
    style: name,
    lineAmp: j(base.lineAmp, 0.12), corner: j(base.corner, 0.015), brake: j(base.brake, 0.12),
    look: j(base.look, 0.1), gain: j(base.gain, 0.1), drift: base.drift * (1 + (rng() - 0.5) * 0.3),
    wander: j(base.wander, 0.25), weave: j(base.weave, 0.3), mistake: j(base.mistake, 0.3),
    overtake: j(base.overtake, 0.2), cutter: base.cutter, rocket: base.rocket,
    lane: (rng() - 0.5) * 0.7,                // bevorzugte Spur (Anteil der halben Breite)
    weaveF: 0.18 + rng() * 0.3, weavePh: rng() * TAU,
    driftFactor: 1.04 + rng() * 0.14,         // eigenes Tempoprofil
    oneSide: rng() < 0.5 ? -1 : 1,            // Lieblingsseite beim Überholen
  };
}

/** Geschwindigkeitsprofil für ein konkretes Fahrzeug. */
export function speedProfile(track, spec, driftFactor = 1.12) {
  const { n, ds, kappa, halfW, tanBank } = track;
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(kappa[i]);
    const keff = k / (1 + k * halfW[i] * 0.75);
    const bank = 1 + Math.min(0.55, Math.abs(tanBank[i]) * 1.3);
    let lo = 4, hi = spec.vmax * 1.3;
    for (let it = 0; it < 22; it++) {
      const m = (lo + hi) / 2;
      const g = Math.min(1, m / 6) / (1 + m / 30);
      if (m * keff <= spec.turn * g * bank * 0.93 * driftFactor) lo = m; else hi = m;
    }
    v[i] = lo;
  }
  const BR = 26;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = n - 1; k >= 0; k--) {
      const i = k, j = (k + 1) % n;
      v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * BR * ds));
    }
  }
  return v;
}

export function createDriver(track, plan, vehicle, opts = {}) {
  const p = opts.personality || null;
  return {
    track, plan, car: vehicle, p,
    vlim: speedProfile(track, vehicle.spec, p ? p.driftFactor : 1.12),
    skill: opts.skill ?? 0.95,
    time: 0, mistakeT: 0, mistake: null,
    bias: 0, biasTarget: 0, biasT: 0,
    avoid: 0,
    reverseT: 0, slowT: 0,
    driftWant: 0,
    rng: opts.rng || Math.random,
    itemDelay: 1 + (opts.rng ? opts.rng() : Math.random()) * 2,
  };
}

const _p = {};
/**
 * Liefert das Eingabe-Objekt. `world` (optional): { cars: [...], hazards: [{x,z,s}] }
 */
export function driveAI(drv, dt, world = null) {
  const car = drv.car, t = drv.track, plan = drv.plan;
  const input = drv._in || (drv._in = { throttle: 0, steer: 0, drift: false, reset: false });
  input.reset = false;
  if (car.respawnT > 0) { input.throttle = 0; input.steer = 0; input.drift = false; return input; }
  const speed = Math.hypot(car.vx, car.vz);
  const P = drv.p || NEUTRAL;
  drv.time += dt;

  // Persönliche Linienabweichung (langsam veränderlich)
  drv.biasT -= dt;
  if (drv.biasT <= 0) { drv.biasT = 2 + drv.rng() * 3; drv.biasTarget = (drv.rng() - 0.5) * 3.2 * (1.15 - drv.skill) * P.wander; }
  drv.bias += (drv.biasTarget - drv.bias) * Math.min(1, dt * 0.8);

  // Fahrfehler: zu spät gebremst, weit getragen oder kurz vom Gas
  if (drv.mistakeT > 0) { drv.mistakeT -= dt; if (drv.mistakeT <= 0) drv.mistake = null; }
  else if (P.mistake > 0 && drv.rng() < P.mistake * dt) {
    const r = drv.rng();
    drv.mistake = r < 0.4 ? 'late' : r < 0.75 ? 'wide' : 'lift';
    drv.mistakeT = drv.mistake === 'lift' ? 0.5 + drv.rng() * 0.5 : 1 + drv.rng() * 1.2;
    drv.mistakeSide = drv.rng() < 0.5 ? -1 : 1;
  }

  // Ausweichen: Gefahren und Autos voraus
  let avoidTarget = 0;
  if (world) {
    const myD = car.loc.d || 0;
    for (const h of world.hazards || []) {
      const ahead = arcDelta(car.s, h.s, t.L);
      if (ahead > 2 && ahead < 32 && Math.abs((h.d ?? 0) - (myD + avoidTarget)) < 3.2) {
        avoidTarget += (h.d ?? 0) > myD ? -3.6 : 3.6;
      }
    }
    for (const o of world.cars || []) {
      if (o === car) continue;
      const ahead = arcDelta(car.s, o.s, t.L);
      if (ahead > 1 && ahead < 11 * P.overtake && Math.abs((o.loc?.d ?? 0) - myD) < 2.6 && speed > (Math.hypot(o.vx, o.vz) - 0.5)) {
        const od = o.loc?.d ?? 0;
        // mittig hinter dem Vordermann: Lieblingsseite, sonst an der freien Seite vorbei
        const dir = Math.abs(od - myD) < 0.6 ? P.oneSide || 1 : od > myD ? -1 : 1;
        avoidTarget += dir * 3 * Math.min(1.4, P.overtake);
        break;
      }
    }
  }
  drv.avoid += (avoidTarget - drv.avoid) * Math.min(1, dt * 3);

  // Pure Pursuit auf die (persönliche) Linie
  const look = (7 + speed * 0.42) * P.look;
  const sT = wrapS(car.s + look, t.L);
  const i = Math.floor(sT / plan.ds) % plan.n;
  const f = t.frameAt(sT, _p);
  let lim = f.halfW - 1.8;
  const straightNow = Math.abs(t.kappa[i]) < 0.006;
  const weave = straightNow ? P.weave * Math.sin(drv.time * P.weaveF * TAU + P.weavePh) : 0;
  let dT = plan.line[i] * P.lineAmp + P.lane * Math.max(0, f.halfW - 2.5) + drv.bias + drv.avoid + weave;
  if (drv.mistake === 'wide') dT += drv.mistakeSide * 3.2;
  // Abkürzung mit Boost (nur mutige Fahrstile, nur wenn das Gelände befahrbar ist)
  // Entscheidung fällt mit Boost vor der Einfahrt und gilt bis zur Ausfahrt
  if (!drv.cutting && t.ground && car.boostT > 0.35 && P.cutter > 0 && !car.outside) {
    const sc = shortcutAt(t, car.s, look);
    const toStart = sc ? arcDelta(car.s, sc.s0, t.L) : -1;
    if (sc && toStart > -6 && toStart < look) {
      if (drv.cutFor !== sc) { drv.cutFor = sc; drv.cutRoll = drv.rng(); }
      if (drv.cutRoll < P.cutter) { drv.cutting = sc; drv.cutIdx = 0; }
    }
  }
  dT = clamp(dT, -lim, lim);
  let tx = f.x + f.rx * dT, tz = f.z + f.rz * dT;
  let cutting = false;
  if (drv.cutting) {
    // Ziel auf der geplanten Bahn; an ihrem Ende wieder die normale Linie
    if (cutTarget(drv, drv.cutting, car, look, _c)) { tx = _c.x; tz = _c.z; cutting = true; }
    else drv.cutting = null;
  }
  const want = Math.atan2(tx - car.x, tz - car.z);
  const err = wrapAngle(want - car.yaw);
  let steer = clamp(-err * 2.4 * P.gain, -1, 1);

  // Tempo
  const ci = Math.floor(car.s / plan.ds) % plan.n;
  const ahead = Math.floor(wrapS(car.s + 8 + speed * 0.25 * P.brake, t.L) / plan.ds) % plan.n;
  const late = drv.mistake === 'late' ? 1.07 : 1;
  const vlim = Math.min(drv.vlim[ci], drv.vlim[ahead]) * (0.9 + 0.1 * drv.skill) * P.corner * late;
  let throttle = 1;
  if (speed > vlim + 1.5) throttle = speed > vlim + 5 ? -1 : 0;
  if (drv.mistake === 'lift') throttle = Math.min(throttle, 0.35);
  if (cutting) throttle = 1;
  if (Math.abs(err) > 1.3) throttle = speed > 10 ? 0.2 : 0.75; // umdrehen: langsam, aber mit Schwung

  // Drift in langen Kurven
  let curvAhead = 0, sameSign = true;
  const k0 = t.kappa[ahead];
  for (let k = 0; k < 9; k++) {
    const kk = t.kappa[(ci + 3 + k) % plan.n];
    curvAhead += Math.abs(kk);
    if (Math.sign(kk) !== Math.sign(k0)) sameSign = false;
  }
  curvAhead /= 9;
  const wantDrift = car.grounded && speed > 15 && curvAhead > (drv.p ? P.drift : 0.017) && sameSign && drv.skill > 0.8;
  if (car.drift.on) {
    // Drift halten, solange die Kurve anhält und in die richtige Richtung geht.
    // Gegenlenken weitet nur den Radius (gehört zum Drift); erst wenn selbst der
    // weiteste Radius dauerhaft zu eng ist oder die Kurve wechselt, wird gelöst.
    drv.counterT = steer * car.drift.dir < -0.9 ? (drv.counterT || 0) + dt : 0;
    const wrongDir = Math.sign(-k0) !== car.drift.dir && Math.abs(k0) > 0.006;
    input.drift = !wrongDir && drv.counterT < 0.3 && curvAhead > 0.008;
    steer = clamp(steer + car.drift.dir * 0.1, -1, 1);
  } else if (!car.grounded && car.launchKind === 'hop') {
    // Während des Hüpfers festhalten – beim Aufsetzen beginnt der Drift
    input.drift = drv.hopHeld;
    steer = clamp(steer + Math.sign(-k0) * 0.35, -1, 1);
  } else {
    input.drift = wantDrift && Math.sign(-k0) === Math.sign(steer || -k0);
    drv.hopHeld = input.drift;
  }

  // Festgefahren → zurücksetzen
  if (speed < 2 && car.grounded && car.spinT <= 0) drv.slowT += dt; else drv.slowT = 0;
  if (drv.slowT > 1.4) { drv.reverseT = 1.0; drv.slowT = 0; }
  if (drv.reverseT > 0) {
    drv.reverseT -= dt;
    throttle = -1; steer = -steer;
    input.drift = false;
  }
  // Nur zurücksetzen, wenn Umdrehen dauerhaft nicht gelingt
  drv.wrongT = car.wrongWay ? (drv.wrongT || 0) + dt : 0;
  if (drv.wrongT > 4.5) { input.reset = true; drv.wrongT = 0; }

  if (cutting) input.drift = false;       // auf der Abkürzung kein Drift-Hüpfer
  input.throttle = throttle;
  input.steer = steer;
  return input;
}

const NEUTRAL = { lineAmp: 1, corner: 1, brake: 1, look: 1, gain: 1, drift: 0.017, wander: 1, weave: 0, mistake: 0, overtake: 1, cutter: 0, lane: 0, weaveF: 0, weavePh: 0, oneSide: 1 };

const _c = {};
/**
 * Zielpunkt auf der geplanten Abkürzungsbahn, `look` Meter vor dem nächsten Bahnpunkt.
 * Gibt false zurück, sobald das Ende der Bahn erreicht ist.
 */
function cutTarget(drv, sc, car, look, out) {
  const P = sc.path, last = P.length - 1;
  let k = drv.cutIdx || 0, best = Infinity, bk = k;
  for (let q = Math.max(0, k - 2); q <= Math.min(last, k + 12); q++) {
    const d2 = (P[q].x - car.x) ** 2 + (P[q].z - car.z) ** 2;
    if (d2 < best) { best = d2; bk = q; }
  }
  drv.cutIdx = bk;
  const step = Math.hypot(P[1].x - P[0].x, P[1].z - P[0].z) || 3;
  const ti = bk + Math.round(look / step);
  if (ti >= last || best > 14 * 14) return false;
  out.x = P[ti].x; out.z = P[ti].z;
  return true;
}

/** Abkürzung, deren Einfahrt gerade vor dem Auto liegt (oder in der es schon ist). */
export function shortcutAt(t, s, ahead = 30) {
  for (const sc of t.features.shortcuts || []) {
    const a = arcDelta(s, sc.s0, t.L);
    if (a > -wrapS(sc.s1 - sc.s0, t.L) * 0.7 && a < ahead) return sc;
  }
  return null;
}
