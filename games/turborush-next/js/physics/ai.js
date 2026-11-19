/**
 * ai.js – Computergegner (rein, Node-testbar).
 *
 * Pro Strecke wird einmal eine Ideallinie (seitlicher Versatz je Knoten) und
 * ein Geschwindigkeitsprofil berechnet. Das Profil folgt demselben Lenkmodell
 * wie vehicle.js (maximale Gierrate sinkt mit dem Tempo), inklusive Brems-
 * Rückwärtsdurchlauf. Die Fahrer folgen der Linie per Pure-Pursuit, driften in
 * langen Kurven, weichen Gefahren aus und überholen seitlich.
 */
import { clamp, wrapAngle, arcDelta, wrapS } from '../core/util.js';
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
  return {
    track, plan, car: vehicle,
    vlim: speedProfile(track, vehicle.spec),
    skill: opts.skill ?? 0.95,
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

  // Persönliche Linienabweichung (langsam veränderlich)
  drv.biasT -= dt;
  if (drv.biasT <= 0) { drv.biasT = 2 + drv.rng() * 3; drv.biasTarget = (drv.rng() - 0.5) * 3.2 * (1.15 - drv.skill); }
  drv.bias += (drv.biasTarget - drv.bias) * Math.min(1, dt * 0.8);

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
      if (ahead > 1 && ahead < 11 && Math.abs((o.loc?.d ?? 0) - myD) < 2.6 && speed > (Math.hypot(o.vx, o.vz) - 0.5)) {
        avoidTarget += (o.loc?.d ?? 0) > myD ? -3 : 3;
        break;
      }
    }
  }
  drv.avoid += (avoidTarget - drv.avoid) * Math.min(1, dt * 3);

  // Pure Pursuit auf die Ideallinie
  const look = 7 + speed * 0.42;
  const sT = wrapS(car.s + look, t.L);
  const i = Math.floor(sT / plan.ds) % plan.n;
  const f = t.frameAt(sT, _p);
  const lim = f.halfW - 1.8;
  const dT = clamp(plan.line[i] + drv.bias + drv.avoid, -lim, lim);
  const tx = f.x + f.rx * dT, tz = f.z + f.rz * dT;
  const want = Math.atan2(tx - car.x, tz - car.z);
  const err = wrapAngle(want - car.yaw);
  let steer = clamp(-err * 2.4, -1, 1);

  // Tempo
  const ci = Math.floor(car.s / plan.ds) % plan.n;
  const ahead = Math.floor(wrapS(car.s + 8 + speed * 0.25, t.L) / plan.ds) % plan.n;
  const vlim = Math.min(drv.vlim[ci], drv.vlim[ahead]) * (0.9 + 0.1 * drv.skill);
  let throttle = 1;
  if (speed > vlim + 1.5) throttle = speed > vlim + 5 ? -1 : 0;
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
  const wantDrift = car.grounded && speed > 15 && curvAhead > 0.017 && sameSign && drv.skill > 0.8;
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

  input.throttle = throttle;
  input.steer = steer;
  return input;
}
