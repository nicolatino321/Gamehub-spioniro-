/**
 * ball.js – Ballphysik (fester Zeitschritt, Unterschritte nach Geschwindigkeit = kontinuierliche
 * Kollisionsprüfung: der Ball bewegt sich pro Unterschritt höchstens 40 % seines Radius).
 *
 * Bodenkontakt: Schwerkraft entlang der Ebene, Rollwiderstand je Oberfläche, Abheben an
 * Kanten/Kuppen, Landung mit gedämpftem Abprall. Banden und Hindernisse sind Kapseln/Kreise
 * mit Höhenbereich; bewegliche Teile geben ihre Geschwindigkeit an den Ball weiter.
 */
import { R, CUP_R, G, SURF_BY_ID } from '../core/const.js';

const LAUNCH = 0.85;      // ab dieser Normal-Geschwindigkeit hebt der Ball an Kuppen ab
const SNAP = 0.06;        // Bodenhaftung nach unten
const LAND_STICK = 1.3;   // darunter kein Abprall bei der Landung

export function createBall(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, air: false, rest: true, holed: false, out: null, moveT: 0, slowT: 0, zone: -1, teleCd: 0, overCup: false, lastH: y - R, s: 0, u: 0, surf: 0, zt: '', ghost: false };
}

export function placeBall(b, x, h, z) {
  b.x = x; b.y = h + R; b.z = z; b.vx = b.vy = b.vz = 0;
  b.air = false; b.rest = true; b.holed = false; b.out = null; b.moveT = 0; b.slowT = 0; b.zone = -1; b.teleCd = 0; b.overCup = false; b.lastH = h; b.ghost = false;
}

export function shoot(b, dx, dz, speed) {
  const l = Math.sqrt(dx * dx + dz * dz) || 1;
  b.vx = dx / l * speed; b.vz = dz / l * speed; b.vy = 0;
  b.rest = false; b.moveT = 0; b.slowT = 0; b.out = null;
  // Ein stehender Ball kann nicht getroffen werden: bewegliche Hindernisse ignorieren ihn, bis er
  // nach dem Schlag aus ihrem Wirkbereich heraus ist (kein Treffer direkt beim Abschlag).
  b.ghost = true;
}

/** Ein Physikschritt (dt fest, intern Unterschritte). ev sammelt Ereignisse für Ton/Effekte. */
export function stepBall(b, C, t, dt, ev) {
  if (b.rest || b.holed || b.out) return;
  b.moveT += dt;
  const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  const n = Math.min(24, Math.max(1, Math.ceil(sp * dt / (R * 0.4))));
  const h = dt / n;
  for (let k = 1; k <= n; k++) {
    sub(b, C, t - dt + k * h, h, ev);
    if (b.rest || b.holed || b.out) break;
  }
  if (b.teleCd > 0) b.teleCd -= dt;
  // Notbremse gegen Endlosrollen (z. B. Förderband-Ping-Pong)
  if (!b.rest && !b.holed && !b.out && b.moveT > 25) { b.vx = b.vy = b.vz = 0; if (!b.air) { b.rest = true; ev && ev.push({ t: 'rest' }); } }
}

function sub(b, C, t, h, ev) {
  const dyn = C.dynAt(t);
  if (!b.air) {
    const f = C.floorAt(b.x, b.z, b.y - R + SNAP);
    if (!f || b.y - R - f.h > SNAP) { b.air = true; }
    else {
      let mu, drag, rest;
      const surf = SURF_BY_ID[f.surf] || SURF_BY_ID[0];
      mu = surf.mu; drag = surf.drag; rest = surf.rest;
      let bx = 0, bz = 0;           // Bandgeschwindigkeit (Förderband/Plattform/Drehscheibe)
      let wax = 0, waz = 0;         // Wind (Ventilator): Beschleunigung quer zur Bahn
      const z = f.s >= 0 ? C.zoneAt(f.s, f.u) : null;
      const zid = z ? z.id : -1;
      if (z) {
        if (z.t === 'sand' || z.t === 'ice') { const s2 = SURF_BY_ID[z.t === 'sand' ? 1 : 2]; mu = s2.mu; drag = s2.drag; rest = s2.rest; }
        else if (z.t === 'water') { b.out = 'water'; b.vx = b.vy = b.vz = 0; ev && ev.push({ t: 'water', x: b.x, y: b.y, z: b.z }); return; }
        else if (z.t === 'conveyor') { const fr = C.frame(f.s); bx = fr.tx * z.dir * z.v; bz = fr.tz * z.dir * z.v; mu = 2.6; drag = 0.4; }
        else if (z.t === 'turn') {
          // Drehscheibe: Untergrund dreht sich um die Mitte und schleudert leicht nach außen (der Ball bleibt nicht ewig darauf)
          const dx = b.x - z.cx, dz = b.z - z.cz;
          bx = -z.om * dz + Math.abs(z.om) * 0.3 * dx; bz = z.om * dx + Math.abs(z.om) * 0.3 * dz; mu = 2.4; drag = 0.35;
        }
        else if (z.t === 'wind') { const fr = C.frame(f.s); wax = fr.nx * z.dir * z.a; waz = fr.nz * z.dir * z.a; }
        else if (z.t === 'boost' && b.zone !== zid) {
          const fr = C.frame(f.s); const tx = fr.tx * z.dir, tz = fr.tz * z.dir;
          const along = b.vx * tx + b.vz * tz, add = Math.max(3.2, 6.8 - along);
          b.vx += tx * add; b.vz += tz * add;
          ev && ev.push({ t: 'boost', x: b.x, y: b.y, z: b.z });
        }
      }
      b.zone = zid;
      b.zt = z ? z.t : '';
      if (f.mover) { bx = f.mover.vx; bz = f.mover.vz; }
      b.surf = z && (z.t === 'sand' || z.t === 'ice') ? (z.t === 'sand' ? 1 : 2) : f.surf;
      // Schwerkraft entlang der Ebene: g − (g·n)n
      const gn = -G * f.ny;
      const ax = -gn * f.nx, ay = -G - gn * f.ny, az = -gn * f.nz;
      b.vx += (ax + wax) * h; b.vy += ay * h; b.vz += (az + waz) * h;
      // Rollwiderstand relativ zum Untergrund
      let rx = b.vx - bx, ry = b.vy, rz = b.vz - bz;
      const rs = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const dec = (mu + drag * rs) * h;
      if (rs > dec) { const k = (rs - dec) / rs; rx *= k; ry *= k; rz *= k; } else { rx = ry = rz = 0; }
      b.vx = rx + bx; b.vy = ry; b.vz = rz + bz;
      // Bewegen
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      collide(b, C, dyn, ev);
      // Boden folgen
      const f2 = C.floorAt(b.x, b.z, b.y - R + SNAP + 0.04);
      if (!f2 || b.y - R - f2.h > SNAP) { b.air = true; }
      else {
        b.y = f2.h + R; b.lastH = f2.h; b.s = f2.s; b.u = f2.u;
        const vn = b.vx * f2.nx + b.vy * f2.ny + b.vz * f2.nz;
        if (vn > LAUNCH) { b.air = true; b.y += 0.002; }
        else { b.vx -= vn * f2.nx; b.vy -= vn * f2.ny; b.vz -= vn * f2.nz; }
        if (f2.mover) { b.x += f2.mover.vx * h; b.z += f2.mover.vz * h; }
        if (!b.air) {
          if (cupCheck(b, C, h, ev)) return;
          teleCheck(b, C, ev);
          // Ruhe?
          const rvx = b.vx - bx, rvz = b.vz - bz, rsp = Math.sqrt(rvx * rvx + b.vy * b.vy + rvz * rvz);
          const slopeAcc = G * Math.sqrt(Math.max(0, 1 - f2.ny * f2.ny)) + Math.sqrt(wax * wax + waz * waz);   // Wind wirkt wie ein Gefälle
          const onBelt = (bx !== 0 || bz !== 0);
          if (rsp < 0.35) b.slowT += h; else b.slowT = 0;
          if (!onBelt && ((rsp < 0.09 && slopeAcc < rest) || (b.slowT > 0.9 && slopeAcc < rest * 1.3))) {
            b.vx = b.vy = b.vz = 0; b.rest = true; ev && ev.push({ t: 'rest' });
          }
        }
      }
    }
  }
  if (b.air) {
    b.vy -= G * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    collide(b, C, dyn, ev);
    const f = C.floorAt(b.x, b.z, b.y - R + Math.max(0.03, -b.vy * h * 1.6));
    b.nfT = f ? 0 : (b.nfT || 0) + h;
    if (f && b.y - R <= f.h) {
      b.y = f.h + R;
      const vn = b.vx * f.nx + b.vy * f.ny + b.vz * f.nz;
      if (vn < -LAND_STICK) {
        const e = 0.34;
        b.vx -= (1 + e) * vn * f.nx; b.vy -= (1 + e) * vn * f.ny; b.vz -= (1 + e) * vn * f.nz;
        b.vx *= 0.92; b.vz *= 0.92;
        ev && ev.push({ t: 'land', v: -vn, x: b.x, y: b.y, z: b.z, surf: f.surf });
      } else {
        if (vn < 0) { b.vx -= vn * f.nx; b.vy -= vn * f.ny; b.vz -= vn * f.nz; }
        b.air = false;
        if (vn < -0.4) ev && ev.push({ t: 'land', v: -vn, x: b.x, y: b.y, z: b.z, surf: f.surf });
      }
    } else if (b.y < C.killY || (!f && b.y - R < b.lastH - 1.6 && (b.nfT || 0) > 0.35)) {   // Schonfrist: nach einem Sprung über die Bande/Rampe kann der Ball noch zurück auf die Bahn fallen
      b.out = 'fall'; ev && ev.push({ t: 'fall', x: b.x, y: b.y, z: b.z });
    }
  }
}

function resolve(b, nx, nz, d, rr, e, svx, svz, kind, ev, ref) {
  const pen = R + rr - d;
  b.x += nx * pen; b.z += nz * pen;
  const rvx = b.vx - svx, rvz = b.vz - svz;
  const vn = rvx * nx + rvz * nz;
  if (vn < 0) {
    let tx = rvx - vn * nx, tz = rvz - vn * nz;
    tx *= 0.96; tz *= 0.96;
    let out = -vn * e;
    if (kind === 'bumper') out = Math.max(out, 3.2);
    else if (kind === 'spring') out = Math.max(out * 1.15, 3.6);     // Federbande: federt kräftig zurück
    b.vx = tx + nx * out + svx; b.vz = tz + nz * out + svz;
    if (ev && -vn > 0.25) ev.push({ t: 'hit', v: -vn, kind, x: b.x, y: b.y, z: b.z, ref });
  } else if (svx || svz) {
    // bewegtes Teil schiebt den ruhenden/langsamen Ball an
    const sn = svx * nx + svz * nz;
    if (sn > 0 && vn < sn) { b.vx += nx * (sn - vn) * 1.1; b.vz += nz * (sn - vn) * 1.1; }
  }
}

function capsule(b, s, ev, dynamic) {
  const abx = s.bx - s.ax, abz = s.bz - s.az;
  const l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((b.x - s.ax) * abx + (b.z - s.az) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = s.ax + abx * t, qz = s.az + abz * t;
  let dx = b.x - qx, dz = b.z - qz;
  const d2 = dx * dx + dz * dz, rr = R + (s.rr || 0);
  if (d2 >= rr * rr) return false;
  let d = Math.sqrt(d2);
  if (d < 1e-6) { dx = -abz; dz = abx; d = Math.sqrt(dx * dx + dz * dz) || 1; dx /= d; dz /= d; d = 0; } else { dx /= d; dz /= d; }
  let svx = 0, svz = 0;
  if (dynamic) {
    if (s.om) { svx = -s.om * (qz - s.cz); svz = s.om * (qx - s.cx); }
    else { svx = s.vx || 0; svz = s.vz || 0; }
  }
  resolve(b, dx, dz, d, s.rr || 0, s.e, svx, svz, s.kind || 'dyn', ev, s);
  return true;
}
function circle(b, c, ev, dynamic) {
  let dx = b.x - c.x, dz = b.z - c.z;
  const rr = R + c.r, d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr) return false;
  let d = Math.sqrt(d2);
  if (d < 1e-6) { dx = 1; dz = 0; d = 0; } else { dx /= d; dz /= d; }
  resolve(b, dx, dz, d, c.r, c.e, dynamic ? c.vx || 0 : 0, dynamic ? c.vz || 0 : 0, c.kind || 'dyn', ev, c);
  return true;
}
const inY = (b, o) => !(o.y1 <= b.y - R * 0.8 || o.y0 >= b.y + R * 0.8);
function segDist(b, s) {
  const abx = s.bx - s.ax, abz = s.bz - s.az, l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((b.x - s.ax) * abx + (b.z - s.az) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = b.x - (s.ax + abx * t), dz = b.z - (s.az + abz * t);
  return Math.sqrt(dx * dx + dz * dz);
}

function collide(b, C, dyn, ev) {
  for (let it = 0; it < 3; it++) {
    let hit = false;
    // Banden: je Durchgang nur den tiefsten Kontakt auflösen. An der Stoßstelle zweier Bandenstücke berührt der Ball sonst zuerst
    // den Endpunkt des einen (schräge Normale) und prallt danach am anderen noch einmal ab → falscher, verzogener Abprall.
    // Weitere Kontakte (echte Ecken) folgen im nächsten Durchgang.
    const segs = C.segsNear(b.x, b.z);
    let best = null, bd = Infinity;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (!inY(b, s)) continue;
      const d = segDist(b, s) - (s.rr || 0);
      if (d < R && d < bd) { bd = d; best = s; }
    }
    if (best && capsule(b, best, ev, false)) hit = true;
    const cs = C.circlesNear(b.x, b.z);
    for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (inY(b, c) && circle(b, c, ev, false)) hit = true; }
    if (b.ghost && !touchesDyn(b, dyn)) b.ghost = false;
    for (let j = 0; j < dyn.length && !b.ghost; j++) {
      const d = dyn[j];
      for (const s of d.caps) { s.kind = d.t; if (inY(b, s) && capsule(b, s, ev, true)) hit = true; }
      for (const c of d.circ) { c.kind = d.t; if (inY(b, c) && circle(b, c, ev, true)) hit = true; }
    }
    if (!hit) break;
  }
}

/** Berührt oder nähert sich der Ball (mit Sicherheitsabstand) einem beweglichen Hindernis? */
function touchesDyn(b, dyn) {
  const m = R + 0.22;
  for (let j = 0; j < dyn.length; j++) {
    const d = dyn[j];
    for (const s of d.caps) {
      if (!inY(b, s)) continue;
      const abx = s.bx - s.ax, abz = s.bz - s.az, l2 = abx * abx + abz * abz;
      let t = l2 > 0 ? ((b.x - s.ax) * abx + (b.z - s.az) * abz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = b.x - (s.ax + abx * t), dz = b.z - (s.az + abz * t), rr = m + (s.rr || 0);
      if (dx * dx + dz * dz < rr * rr) return true;
    }
    for (const c of d.circ) {
      if (!inY(b, c)) continue;
      const dx = b.x - c.x, dz = b.z - c.z, rr = m + c.r;
      if (dx * dx + dz * dz < rr * rr) return true;
    }
  }
  return false;
}

function cupCheck(b, C, h, ev) {
  const c = C.cup;
  const dx = b.x - c.x, dz = b.z - c.z;
  const d2 = dx * dx + dz * dz;
  if (Math.abs(b.y - R - c.h) > 0.08) return false;
  const ZONE = CUP_R + R * 0.85;                 // Kantenzone: hier „kippt“ der Ball zum Loch hin
  if (d2 > ZONE * ZONE) { b.overCup = false; return false; }
  const d = Math.sqrt(d2);
  const sp = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
  if (d < CUP_R * 0.92) {
    // Mitte über dem Loch: langsam genug → fällt hinein (in der Mitte darf er schneller sein als am Rand)
    const cap = 3.3 * (1 - 0.6 * d / CUP_R) + 0.45;
    if (sp < cap) {
      b.holed = true; b.vx *= 0.3; b.vz *= 0.3;
      ev && ev.push({ t: 'holed', x: c.x, y: c.h, z: c.z });
      return true;
    }
    if (!b.overCup) {
      // zu schnell: Lippe – Ball springt über das Loch, wird leicht abgelenkt und gebremst
      b.overCup = true;
      const k = 0.88, side = (dx * b.vz - dz * b.vx) / (sp * (d || 1) + 1e-6);
      const ang = 0.35 * side * (1 - d / CUP_R);
      const cs = Math.cos(ang), sn = Math.sin(ang);
      const vx = b.vx * cs - b.vz * sn, vz = b.vx * sn + b.vz * cs;
      b.vx = vx * k; b.vz = vz * k;
      ev && ev.push({ t: 'lip', x: b.x, y: b.y, z: b.z });
    }
  } else if (d > 1e-4) {
    // Ball rollt über die Kante: sinkt zum Loch hin ab (stärker je näher an der Mitte und je langsamer)
    const w = 1 - (d - CUP_R * 0.92) / (ZONE - CUP_R * 0.92);
    const pull = (5 + 7 / (1 + sp * 0.7)) * w * w;
    b.vx -= dx / d * pull * h; b.vz -= dz / d * pull * h;
  }
  return false;
}

function teleCheck(b, C, ev) {
  if (b.teleCd > 0 || !C.tele.length) return;
  for (const t of C.tele) {
    const dx = b.x - t.ax, dz = b.z - t.az;
    if (dx * dx + dz * dz > 0.26 * 0.26 || Math.abs(b.y - R - t.ah) > 0.15) continue;
    const sp = Math.sqrt(b.vx * b.vx + b.vz * b.vz), out = Math.max(1.8, sp * 0.75);
    ev && ev.push({ t: 'tele', x: b.x, y: b.y, z: b.z, x2: t.bx, y2: t.bh + R, z2: t.bz });
    b.x = t.bx + t.dx * 0.32; b.z = t.bz + t.dz * 0.32; b.y = t.bh + R;
    b.vx = t.dx * out; b.vz = t.dz * out; b.vy = 0;
    b.teleCd = 0.8; b.zone = -1;
    return;
  }
}

/**
 * Ein liegender Ball wird von beweglichen Hindernissen (Drehbalken, Pendel, Schieber, Mühlenflügel …) angestoßen und
 * weggeschoben – auch wenn er stillsteht. Gibt true zurück, wenn der Ball dadurch wieder in Bewegung kam.
 */
export function nudgeResting(b, C, t, ev) {
  if (!b.rest || b.holed || b.out) return false;
  const dyn = C.dynAt(t);
  let touch = false;
  for (let j = 0; j < dyn.length && !touch; j++) {
    const d = dyn[j];
    for (const s of d.caps) {
      if (!inY(b, s)) continue;
      const abx = s.bx - s.ax, abz = s.bz - s.az, l2 = abx * abx + abz * abz;
      let u = l2 > 0 ? ((b.x - s.ax) * abx + (b.z - s.az) * abz) / l2 : 0;
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      const dx = b.x - (s.ax + abx * u), dz = b.z - (s.az + abz * u), rr = R + (s.rr || 0);
      if (dx * dx + dz * dz < rr * rr) { touch = true; break; }
    }
    if (touch) break;
    for (const c of d.circ) {
      if (!inY(b, c)) continue;
      const dx = b.x - c.x, dz = b.z - c.z, rr = R + c.r;
      if (dx * dx + dz * dz < rr * rr) { touch = true; break; }
    }
  }
  if (!touch) return false;
  b.rest = false; b.ghost = false; b.moveT = 0; b.slowT = 0; b.zone = -1;
  collide(b, C, dyn, ev);
  return true;
}

/** Simuliert einen Schlag bis zum Stillstand (für Validierung und Zielhilfe). */
export function simulate(C, start, dx, dz, speed, t0, opts = {}) {
  const b = createBall(start.x, start.y, start.z);
  b.rest = false; b.lastH = start.y - R;
  shoot(b, dx, dz, speed);
  const dt = opts.dt || 1 / 120, maxT = opts.maxT || 16;
  let t = t0;
  const path = opts.path ? [] : null;
  const ev = opts.events ? [] : null;
  let dist = 0, px = b.x, pz = b.z;
  while (!b.rest && !b.holed && !b.out && t - t0 < maxT) {
    t += dt;
    stepBall(b, C, t, dt, ev);
    if (path) {
      dist += Math.sqrt((b.x - px) * (b.x - px) + (b.z - pz) * (b.z - pz)); px = b.x; pz = b.z;
      path.push(b.x, b.y, b.z);
      if (opts.maxDist && dist > opts.maxDist) break;
    }
  }
  return { ball: b, t, path, events: ev };
}
