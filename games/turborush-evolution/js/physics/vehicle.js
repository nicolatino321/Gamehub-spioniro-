/**
 * vehicle.js – Arcade-Fahrphysik mit echter Gravitation (rein, Node-testbar).
 *
 * Bodenhaftung:  Geschwindigkeit liegt in der Tangentialebene der Fahrbahn;
 *                Hangabtrieb (G · Steigung) bremst bergauf und schiebt bergab.
 * Abheben:       Ein Auto verliert den Bodenkontakt, sobald die Fahrbahn sich
 *                schneller wegkrümmt, als die Schwerkraft es halten kann
 *                (v² · κ_vertikal > g). Kuppen, Buckel und Schanzenkanten
 *                entstehen dadurch physikalisch, nicht per Sonderfall.
 * Flug:          ballistisch, leichte Luftsteuerung, Landung mit Impulsverlust
 *                je nach Aufprallwinkel, Trick-Boost bei sauberer Landung.
 * Drift:         Hüpfer + Lenkung → Drift mit dreistufiger Aufladung, Loslassen
 *                gibt einen Mini-Turbo.
 * Fahrbahn ist analytisch (trackModel.surface) – Durchfallen ist unmöglich,
 * jede Position wird bei Bodenkontakt exakt auf die Fläche gesetzt.
 */
import { clamp, wrapAngle, arcDelta, wrapS } from '../core/util.js';
import { FLAG, SURF } from '../track/trackModel.js';

export const G = 26;
export const DT = 1 / 120;
export const CAR_HALF_W = 1.05;
export const CAR_RADIUS = 1.55;
const BRAKE = 40, REV_MAX = 11, REV_ACC = 14;
const DRIFT_LEVELS = [0.8, 1.65, 2.6];
const DRIFT_BOOST = [0, 0.5, 0.9, 1.35];
const LAUNCH_GAP = 0.5 * G * DT * DT * 1.5 + 0.0025;

export function createVehicle(track, spec, opts = {}) {
  const v = {
    id: opts.id || 'car', spec, track,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0,
    nx: 0, ny: 1, nz: 0,
    grounded: true, air: 0, airTotal: 0, launchKind: null,
    loc: {}, surf: {}, hint: -1,
    s: 0, dist: 0, lap: 1, finished: false, finishTime: 0,
    vF: 0, steerS: 0, accelF: 0, latAcc: 0,
    drift: { on: false, dir: 0, t: 0, level: 0 }, driftHeld: false, hopLand: false,
    boostT: 0, boostP: 0, boostKind: '',
    spinT: 0, spinDur: 0, invulnT: 0, shieldT: 0, magnetT: 0, magnetTarget: null,
    trick: false, trickT: 0,
    offroad: false, surfaceKind: 'road', onPad: false,
    respawnT: 0, stuckT: 0, wrongT: 0, wrongWay: false,
    lastWall: 0, rubber: 1, speedMul: 1,
    events: [],
    prev: { x: 0, y: 0, z: 0, yaw: 0 },
  };
  return v;
}

export function placeOnGrid(v, s, d, yawOffset = 0) {
  const t = v.track;
  const p = t.pointAt(s, d);
  const f = t.frameAt(s);
  v.x = p.x; v.z = p.z; v.y = p.y;
  v.yaw = f.heading + yawOffset;
  v.vx = v.vy = v.vz = 0; v.vF = 0;
  v.grounded = true; v.air = 0;
  v.hint = f.i;
  v.s = wrapS(s, t.L);
  v.dist = v.s > t.L / 2 ? v.s - t.L : v.s;
  v.lap = 1;
  const loc = t.locate(v.x, v.z, v.hint, v.loc);
  const sf = t.surface(loc, v.surf);
  v.nx = sf.nx; v.ny = sf.ny; v.nz = sf.nz;
  v.prev.x = v.x; v.prev.y = v.y; v.prev.z = v.z; v.prev.yaw = v.yaw;
}

export function speedOf(v) { return Math.hypot(v.vx, v.vy, v.vz); }

export function addBoost(v, power, seconds, kind = 'boost') {
  if (v.boostT <= 0 || power >= v.boostP) v.boostP = power;
  v.boostT = Math.max(v.boostT, seconds);
  v.boostKind = kind;
  v.events.push({ type: 'boost', kind });
}

/** Dreher durch Treffer. Gibt false zurück, wenn ein Schild/Unverwundbarkeit schützt. */
export function spinOut(v, seconds = 1.0, keep = 0.4, kind = 'hit') {
  if (v.invulnT > 0) return false;
  if (v.shieldT > 0) { v.shieldT = 0; v.invulnT = 0.6; v.events.push({ type: 'shieldPop' }); return false; }
  v.spinT = seconds; v.spinDur = seconds;
  v.vx *= keep; v.vz *= keep; v.vy = Math.min(v.vy, 0) * keep;
  v.drift.on = false; v.drift.t = 0; v.drift.level = 0;
  v.boostT = 0;
  v.invulnT = seconds + 0.9;
  v.events.push({ type: 'spin', kind });
  return true;
}

export function launch(v, vy, kind = 'spring') {
  v.vy = Math.max(v.vy, vy);
  v.grounded = false; v.air = 0; v.airTotal = 0; v.launchKind = kind;
  v.events.push({ type: 'launch', kind });
}

export function requestRespawn(v, reason = 'manual') {
  if (v.respawnT > 0 || v.finished) return;
  v.respawnT = 1.1;
  v.events.push({ type: 'respawn', reason });
}

function doRespawn(v) {
  const t = v.track;
  let s = v.s - 4;
  // Nicht in Schanze/Grube absetzen
  for (let k = 0; k < 60; k++) {
    const f = t.frameAt(s);
    if (!(f.flags & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING | FLAG.ROLLERS))) break;
    s -= 3;
  }
  const f = t.frameAt(s);
  const p = t.pointAt(s, 0);
  const oldS = v.s;
  v.x = p.x; v.z = p.z; v.y = p.y + 2.2;
  v.yaw = f.heading;
  v.vx = f.tx * 8; v.vz = f.tz * 8; v.vy = 0; v.vF = 8;
  v.grounded = false; v.air = 0; v.launchKind = 'respawn';
  v.hint = f.i;
  v.s = wrapS(s, t.L);
  v.dist += arcDelta(oldS, v.s, t.L);
  v.spinT = 0; v.drift.on = false; v.invulnT = 1.8; v.stuckT = 0; v.wrongT = 0;
  v.prev.x = v.x; v.prev.y = v.y; v.prev.z = v.z; v.prev.yaw = v.yaw;
}

/**
 * Ein fester Physikschritt.
 * input: { throttle -1..1, steer -1..1 (rechts +), drift bool, reset bool }
 */
export function stepVehicle(v, input, dt = DT) {
  const t = v.track, sp = v.spec;
  v.prev.x = v.x; v.prev.y = v.y; v.prev.z = v.z; v.prev.yaw = v.yaw;

  if (v.respawnT > 0) {
    v.respawnT -= dt;
    if (v.respawnT <= 0) doRespawn(v);
    return;
  }
  if (input.reset) requestRespawn(v, 'manual');

  // Timer
  if (v.boostT > 0) v.boostT -= dt;
  if (v.spinT > 0) v.spinT -= dt;
  if (v.invulnT > 0) v.invulnT -= dt;
  if (v.shieldT > 0) v.shieldT -= dt;
  if (v.magnetT > 0) v.magnetT -= dt;
  if (v.trickT > 0) v.trickT -= dt;

  const spinning = v.spinT > 0;
  let throttle = spinning || v.finishedCoast ? 0 : clamp(input.throttle || 0, -1, 1);
  let steerIn = spinning ? 0 : clamp(input.steer || 0, -1, 1);
  if (v.finishedCoast) { throttle = 0.35; }
  const driftBtn = !spinning && !!input.drift;
  const driftPressed = driftBtn && !v.driftHeld;
  v.driftHeld = driftBtn;

  // Lenkung glätten (Tastatur → weiche Rampe)
  const rate = Math.abs(steerIn) > Math.abs(v.steerS) ? 7.5 : 11;
  v.steerS += clamp(steerIn - v.steerS, -rate * dt, rate * dt);
  const steer = v.steerS;

  const loc = t.locate(v.x, v.z, v.hint, v.loc);
  v.hint = loc.i;
  const sf = t.surface(loc, v.surf, null, (v.vx * loc.tx + v.vz * loc.tz) >= 0 ? 1 : -1);

  // Oberfläche
  const onRoad = Math.abs(loc.d) <= loc.halfW + 0.15;
  v.offroad = !onRoad;
  const gravel = onRoad && loc.surf === SURF.GRAVEL;
  v.surfaceKind = !onRoad ? t.biome.shoulder.kind : gravel ? 'gravel' : 'road';
  // Boost-Felder
  v.onPad = false;
  if (v.grounded) {
    for (const b of t.features.boosts) {
      if (Math.abs(arcDelta(b.s, loc.s, t.L)) < b.len * 0.5 && Math.abs(loc.d - b.d) < b.w * 0.5) {
        v.onPad = true;
        if (v.boostKind !== 'pad' || v.boostT < 0.9) addBoost(v, 0.34, 1.15, 'pad');
        break;
      }
    }
  }

  const fx0 = Math.sin(v.yaw), fz0 = Math.cos(v.yaw);

  if (v.grounded) {
    const nx = sf.nx, ny = sf.ny, nz = sf.nz;
    // Vorwärts/Seite in der Fahrbahnebene
    let fd = fx0 * nx + fz0 * nz;
    let Fx = fx0 - nx * fd, Fy = -ny * fd, Fz = fz0 - nz * fd;
    let fl = Math.hypot(Fx, Fy, Fz) || 1; Fx /= fl; Fy /= fl; Fz /= fl;
    let vF = v.vx * Fx + v.vy * Fy + v.vz * Fz;

    // Tempo-Obergrenze
    const rubber = v.rubber * v.speedMul;
    let cap = sp.vmax * rubber;
    if (!onRoad) cap *= sp.offroad;
    if (gravel) cap *= 0.6;
    const boosting = v.boostT > 0;
    if (boosting) cap = Math.max(cap, sp.vmax * rubber * (1 + v.boostP) * (onRoad ? 1 : 0.86));
    const vF0 = vF;

    if (throttle > 0) {
      if (vF < -0.3) vF += BRAKE * throttle * dt;
      else if (vF < cap) {
        const r = clamp(Math.max(0, vF) / cap, 0, 1);
        vF += sp.accel * (1 - Math.pow(r, 1.7)) * throttle * dt + (v.startBoost || 0) * dt;
        if (vF > cap) vF = cap;
      }
    } else if (throttle < 0) {
      if (vF > 0.3) vF -= BRAKE * -throttle * dt;
      else vF = Math.max(-REV_MAX, vF - REV_ACC * -throttle * dt);
    } else {
      const c = (2.2 + 0.04 * Math.abs(vF)) * dt;
      vF = Math.abs(vF) <= c ? 0 : vF - Math.sign(vF) * c;
    }
    if (boosting && vF < cap) vF = Math.min(cap, vF + 36 * dt);
    if (v.onPad) vF = Math.max(vF, cap * 0.93);
    if (vF > cap) vF -= (vF - cap) * (onRoad ? 1.1 : 3.2) * dt;
    // Hangabtrieb
    vF -= G * Fy * 0.8 * dt;
    v.accelF = (vF - vF0) / dt;

    // Drift-Zustand
    const absV = Math.abs(vF);
    if (driftPressed && !v.drift.on) {
      // Hüpfer: kurzer Sprung, beim Aufsetzen beginnt der Drift
      v.vy = 0; // wird unten als Sprung addiert
      v.hopPending = true;
    }
    if (v.drift.on) {
      if (!driftBtn || absV < 8.5) endDrift(v, absV >= 8.5);
    } else if (driftBtn && !v.hopPending && Math.abs(steer) > 0.3 && vF > 10.5) {
      startDrift(v, Math.sign(steer));
    }

    // Gieren
    const bankHelp = 1 + Math.min(0.55, Math.abs(loc.tanBank) * 1.3);
    let yawRate;
    const vAbs = Math.max(0, vF);
    const g = clamp(Math.abs(vF) / 6, 0, 1) / (1 + vAbs / 30);
    if (v.drift.on) {
      const into = steer * v.drift.dir; // −1..1
      const f = 0.5 + 0.42 * (into + 1); // 0.5..1.34
      yawRate = -v.drift.dir * sp.turn * 1.08 * f * g * bankHelp;
      v.drift.t += dt * sp.driftCharge * (0.65 + 0.5 * Math.max(0, into));
      const lvl = v.drift.t >= DRIFT_LEVELS[2] ? 3 : v.drift.t >= DRIFT_LEVELS[1] ? 2 : v.drift.t >= DRIFT_LEVELS[0] ? 1 : 0;
      if (lvl > v.drift.level) { v.drift.level = lvl; v.events.push({ type: 'driftLevel', level: lvl }); }
    } else {
      yawRate = -steer * sp.turn * g * Math.sign(vF || 1) * (spinning ? 0 : 1) * bankHelp;
    }
    // Magnet: sanft zum Ziel lenken
    if (v.magnetT > 0 && v.magnetTarget) {
      const dx = v.magnetTarget.x - v.x, dz = v.magnetTarget.z - v.z;
      const want = Math.atan2(dx, dz);
      yawRate += clamp(wrapAngle(want - v.yaw) * 2.2, -1.2, 1.2);
    }
    v.yaw = wrapAngle(v.yaw + yawRate * dt);

    // Neue Basis nach Gieren
    const fx1 = Math.sin(v.yaw), fz1 = Math.cos(v.yaw);
    fd = fx1 * nx + fz1 * nz;
    Fx = fx1 - nx * fd; Fy = -ny * fd; Fz = fz1 - nz * fd;
    fl = Math.hypot(Fx, Fy, Fz) || 1; Fx /= fl; Fy /= fl; Fz /= fl;
    const Sx = Fy * nz - Fz * ny, Sy = Fz * nx - Fx * nz, Sz = Fx * ny - Fy * nx;
    // Geschwindigkeit: vorwärts aus vF, seitlich aus altem Vektor
    let vS = v.vx * Sx + v.vy * Sy + v.vz * Sz;
    // Seitliche Schwerkraft auf überhöhten Flächen
    vS -= G * Sy * 0.6 * dt;
    let grip = sp.grip * (onRoad ? 1 : 0.8) * (gravel ? 0.7 : 1);
    if (v.drift.on) grip = 2.6 + sp.grip * 0.08;
    if (spinning) grip = 1.2;
    const vSnew = vS * Math.exp(-grip * dt);
    v.latAcc = (vSnew - vS) / dt;
    vS = vSnew;
    // Spinning: Tempo abbauen
    if (spinning) vF *= Math.exp(-2.4 * dt);

    v.vx = Fx * vF + Sx * vS;
    v.vy = Fy * vF + Sy * vS;
    v.vz = Fz * vF + Sz * vS;
    v.vF = vF;

    // Hüpfer
    if (v.hopPending) {
      v.hopPending = false;
      v.vy += 4.4;
      v.grounded = false; v.air = 0; v.airTotal = 0; v.launchKind = 'hop';
      v.hopLand = true;
      v.events.push({ type: 'hop' });
    }

    // Bewegen
    v.x += v.vx * dt; v.y += v.vy * dt; v.z += v.vz * dt;

    if (v.grounded) {
      const loc2 = t.locate(v.x, v.z, v.hint, v.loc);
      v.hint = loc2.i;
      const sf2 = t.surface(loc2, v.surf, null, (v.vx * loc2.tx + v.vz * loc2.tz) >= 0 ? 1 : -1);
      // Abheben: Fällt die Fahrbahn in diesem Schritt weiter weg, als die
      // Schwerkraft das Auto in derselben Zeit ziehen kann (½·g·dt²), fliegt es.
      // Diskrete Form von v²·κ > g – greift exakt an Kuppe und Schanzenkante.
      const gap = v.y - sf2.y;
      if (gap > LAUNCH_GAP && Math.hypot(v.vx, v.vz) > 3) {
        v.grounded = false; v.air = 0; v.airTotal = 0; v.launchKind = 'terrain'; v.launchSent = false;
      } else {
        v.y = sf2.y;
        // Geschwindigkeit an neue Ebene anpassen (Betrag erhalten)
        const vn = v.vx * sf2.nx + v.vy * sf2.ny + v.vz * sf2.nz;
        const mag0 = Math.hypot(v.vx, v.vy, v.vz);
        v.vx -= sf2.nx * vn; v.vy -= sf2.ny * vn; v.vz -= sf2.nz * vn;
        const mag1 = Math.hypot(v.vx, v.vy, v.vz);
        if (mag1 > 1e-4) { const k = mag0 / mag1; v.vx *= k; v.vy *= k; v.vz *= k; }
        v.nx = sf2.nx; v.ny = sf2.ny; v.nz = sf2.nz;
      }
    }
  } else {
    // ── Flug ──
    v.air += dt; v.airTotal += dt;
    if (!v.launchSent && v.airTotal > 0.09 && v.launchKind === 'terrain') { v.launchSent = true; v.events.push({ type: 'launch', kind: 'terrain' }); }
    v.vy -= G * dt;
    const drag = 1 - 0.04 * dt;
    v.vx *= drag; v.vz *= drag;
    // Luftsteuerung: Gieren dreht auch den Flugvektor leicht mit (Arcade)
    const yr = -steer * sp.turn * 0.5 * sp.airControl;
    v.yaw = wrapAngle(v.yaw + yr * dt);
    const hv = Math.hypot(v.vx, v.vz);
    if (hv > 1) {
      const vyaw = Math.atan2(v.vx, v.vz);
      const nyaw = vyaw + clamp(wrapAngle(v.yaw - vyaw), -1, 1) * 0.9 * dt;
      v.vx = Math.sin(nyaw) * hv; v.vz = Math.cos(nyaw) * hv;
    }
    if (driftPressed && !v.trick && v.air < 0.5 && (v.launchKind === 'terrain' || v.launchKind === 'spring')) {
      v.trick = true; v.trickT = 0.6;
      v.events.push({ type: 'trick' });
    }
    v.x += v.vx * dt; v.y += v.vy * dt; v.z += v.vz * dt;
    const loc2 = t.locate(v.x, v.z, v.hint, v.loc);
    v.hint = loc2.i;
    const sf2 = t.surface(loc2, v.surf);
    // Tunneldecke
    if ((loc2.flags & FLAG.TUNNEL) && v.y > sf2.y + 5.2) { v.y = sf2.y + 5.2; v.vy = Math.min(v.vy, 0); }
    if (v.y <= sf2.y) {
      // Landung
      v.y = sf2.y;
      const vn = v.vx * sf2.nx + v.vy * sf2.ny + v.vz * sf2.nz;
      v.vx -= sf2.nx * vn; v.vy -= sf2.ny * vn; v.vz -= sf2.nz * vn;
      const impact = Math.max(0, -vn);
      if (impact > 9) { const k = clamp(1 - (impact - 9) * 0.022, 0.72, 1); v.vx *= k; v.vy *= k; v.vz *= k; }
      v.grounded = true;
      v.nx = sf2.nx; v.ny = sf2.ny; v.nz = sf2.nz;
      const air = v.airTotal;
      if (air > 0.09) v.events.push({ type: 'land', impact, air, kind: v.launchKind });
      if (v.trick && air > 0.35) addBoost(v, 0.22, 0.75, 'trick');
      v.trick = false;
      v.air = 0;
      // Hüpfer gelandet → Drift starten, falls gelenkt
      if (v.hopLand) {
        v.hopLand = false;
        const fwd = v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw);
        if (v.driftHeld && Math.abs(v.steerS) > 0.28 && fwd > 10.5) startDrift(v, Math.sign(v.steerS));
      }
      if (v.drift.on && air > 0.6) endDrift(v, false);
    }
  }

  // ── Seitliche Begrenzung (immer sichtbare Barriere) ──
  {
    const loc3 = t.locate(v.x, v.z, v.hint, v.loc);
    v.hint = loc3.i;
    const limL = -(loc3.halfW + loc3.shL) + CAR_HALF_W;
    const limR = loc3.halfW + loc3.shR - CAR_HALF_W;
    let push = 0;
    if (loc3.d < limL) push = limL - loc3.d;
    else if (loc3.d > limR) push = limR - loc3.d;
    if (push !== 0) {
      v.x += loc3.rx * push; v.z += loc3.rz * push;
      const vR = v.vx * loc3.rx + v.vz * loc3.rz;
      if ((push > 0 && vR < 0) || (push < 0 && vR > 0)) {
        const impact = Math.abs(vR);
        v.vx -= loc3.rx * vR * 1.3; v.vz -= loc3.rz * vR * 1.3;
        const k = 1 - Math.min(0.22, impact * 0.012);
        v.vx *= k; v.vz *= k;
        // Nase von der Wand wegdrehen, damit man nicht festklebt
        const trackYaw = Math.atan2(loc3.tx, loc3.tz);
        const fwdDot = Math.sin(v.yaw) * loc3.tx + Math.cos(v.yaw) * loc3.tz;
        const refYaw = fwdDot >= 0 ? trackYaw : wrapAngle(trackYaw + Math.PI);
        const diff = wrapAngle(refYaw - v.yaw);
        if (Math.abs(diff) > 0.35) v.yaw = wrapAngle(v.yaw + diff * 0.18);
        if (impact > 2.5 && v.lastWall <= 0) {
          v.events.push({ type: 'wall', impact, side: push > 0 ? -1 : 1 });
          v.lastWall = 0.25;
        }
        if (v.drift.on && impact > 7) endDrift(v, false);
      }
    }
    if (v.lastWall > 0) v.lastWall -= dt;

    // Fortschritt
    const ds = arcDelta(v.s, loc3.s, t.L);
    v.dist += ds;
    v.s = loc3.s;
    v.lap = Math.max(1, Math.floor(v.dist / t.L) + 1);

    // Falsche Richtung / festgefahren
    const fwdT = Math.sin(v.yaw) * loc3.tx + Math.cos(v.yaw) * loc3.tz;
    const sp2 = Math.hypot(v.vx, v.vz);
    if (fwdT < -0.25 && sp2 > 3 && (v.vx * loc3.tx + v.vz * loc3.tz) < 0) v.wrongT += dt; else v.wrongT = Math.max(0, v.wrongT - dt * 2);
    v.wrongWay = v.wrongT > 1.4;
    if (!v.finished && throttle > 0.5 && sp2 < 1.6 && v.grounded && !spinning) v.stuckT += dt; else v.stuckT = Math.max(0, v.stuckT - dt);
    if (v.stuckT > 3.2) { v.stuckT = 0; requestRespawn(v, 'stuck'); }
    // Sicherheitsnetz: niemals unter der Fläche
    const sf3 = t.surface(loc3, v.surf);
    if (v.y < sf3.y - 0.05) { v.y = sf3.y; if (v.vy < 0) v.vy = 0; }
    if (!Number.isFinite(v.x + v.y + v.z + v.vx + v.vy + v.vz)) {
      v.vx = v.vy = v.vz = 0; doRespawn(v);
    }
  }
}

function startDrift(v, dir) {
  if (!dir) return;
  v.drift.on = true; v.drift.dir = dir; v.drift.t = 0; v.drift.level = 0;
  v.events.push({ type: 'driftStart', dir });
}

function endDrift(v, reward) {
  const lvl = v.drift.level;
  v.drift.on = false; v.drift.t = 0; v.drift.level = 0;
  if (reward && lvl > 0) addBoost(v, 0.2 + lvl * 0.03, DRIFT_BOOST[lvl], 'drift' + lvl);
  v.events.push({ type: 'driftEnd', level: reward ? lvl : 0 });
}

/** Einfache Kreis-Kollision zwischen zwei Autos (gleiche Höhe). Verschiebt beide nach Masse. */
export function collideCars(a, b, onlyA = false) {
  if (a.respawnT > 0 || b.respawnT > 0) return false;
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
  if (Math.abs(dy) > 1.8) return false;
  const d2 = dx * dx + dz * dz;
  const R = CAR_RADIUS * 2;
  if (d2 >= R * R || d2 < 1e-6) return false;
  const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
  const overlap = R - d;
  const ma = a.spec.mass, mb = b.spec.mass;
  const wa = onlyA ? 1 : mb / (ma + mb), wb = onlyA ? 0 : ma / (ma + mb);
  a.x -= nx * overlap * wa; a.z -= nz * overlap * wa;
  if (!onlyA) { b.x += nx * overlap * wb; b.z += nz * overlap * wb; }
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rv < 0) {
    const j = -(1.35) * rv / (1 / ma + 1 / mb);
    a.vx -= (j / ma) * nx; a.vz -= (j / ma) * nz;
    if (!onlyA) { b.vx += (j / mb) * nx; b.vz += (j / mb) * nz; }
    if (-rv > 3) {
      a.events.push({ type: 'bump', impact: -rv });
      if (!onlyA) b.events.push({ type: 'bump', impact: -rv });
    }
  }
  return true;
}
