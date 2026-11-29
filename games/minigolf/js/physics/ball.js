/**
 * ball.js – Ballphysik (fester Zeitschritt, Unterschritte nach Geschwindigkeit = kontinuierliche
 * Kollisionsprüfung: der Ball bewegt sich pro Unterschritt höchstens 40 % seines Radius).
 *
 * Bodenkontakt: Schwerkraft entlang der Ebene, Rollwiderstand je Oberfläche, Abheben an
 * Kanten/Kuppen, Landung mit gedämpftem Abprall. Banden und Hindernisse sind Kapseln/Kreise
 * mit Höhenbereich; bewegliche Teile geben ihre Geschwindigkeit an den Ball weiter.
 */
import { R, CUP_R, G, SURF_BY_ID, SLOPE_K } from '../core/const.js';

/*
 * Abheben an Kuppen (siehe docs/MINIGOLF.md, Abschnitt 16): Der Boden besteht aus ebenen Dreiecken – die Normale springt an jeder
 * Dreieckskante. Statt diesen Sprung zu bewerten (dann lösen kleine Netzkanten aus, weiche Hügel aber nie), schaut der Ball
 * ballistisch voraus: Fällt der Boden in LIFT_T Sekunden schneller weg als eine Wurfparabel mit LIFT_ADH-facher Schwerkraft,
 * hebt er ab. Das entspricht v²/r > LIFT_ADH·g an einer Kuppe mit Radius r – nur ein kräftiger Schlag fliegt über einen Hügel,
 * kleine Kanten bleiben folgenlos. In Steilkurven hebt der Ball nie ab (die Querneigung soll ihn halten, an ihren Ein- und
 * Ausläufen hat der Außenrand sonst scharfe Kuppen). Schanzen, Stufen und Abkürzungsrampen sind nicht betroffen – dort endet
 * der Boden, und der Ball fliegt ohnehin.
 */
const LIFT_T = 0.12;      // Vorausschau (s)
const LIFT_ADH = 1.5;     // „Haftung“ (Gras, Drall): so viel stärker als die Schwerkraft muss die Kuppe den Ball nach oben tragen
const LIFT_CLEAR = 0.015; // Mindestabstand über dem Boden am Ende der Vorausschau
const LIFT_VN = 0.12;     // erst ab diesem Normalanteil wird überhaupt vorausgeschaut (spart Rechenzeit)
const LAUNCH = 1.9;       // Rückfall, wenn vor dem Ball kein Boden liegt (Bahnende, Bande)
const SNAP = 0.06;        // Bodenhaftung nach unten
const LAND_STICK = 1.3;   // darunter kein Abprall bei der Landung
const TERR_E = 0.2;       // Abprall am Gelände neben der Bahn (gering: der Ball soll im Aus liegen bleiben, nicht zurückspringen)
const HOP_VMAX = 1.6;     // Rückholsprung nur für Bälle, die langsam über die Kante gerollt sind – wer mit Schwung hinausfliegt, ist im Aus
const TERR_OUT = 0.45;    // so lange (s) darf der Ball nach der ersten Geländeberührung noch zurück auf die Bahn finden
const STEP_UP = 0.17;     // Kantenhilfe: so tief unter einer Kante darf ein Sprung noch auf die Kante tragen

export function createBall(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, air: false, rest: true, holed: false, out: null, moveT: 0, slowT: 0, zone: -1, teleCd: 0, overCup: false, lastH: y - R, s: 0, u: 0, surf: 0, zt: '', ghost: false, terrOn: false, terrT: 0, terrN: 0, hopUsed: false, dynT: 0, safe: { x, y, z } };
}

export function placeBall(b, x, h, z) {
  b.x = x; b.y = h + R; b.z = z; b.vx = b.vy = b.vz = 0;
  b.air = false; b.rest = true; b.holed = false; b.out = null; b.moveT = 0; b.slowT = 0; b.zone = -1; b.teleCd = 0; b.overCup = false; b.lastH = h; b.ghost = false;
  b.terrOn = false; b.terrT = 0; b.terrN = 0; b.hopUsed = false; b.dynT = 0; b.safe = { x, y: h + R, z };
}

export function shoot(b, dx, dz, speed) {
  const l = Math.sqrt(dx * dx + dz * dz) || 1;
  b.vx = dx / l * speed; b.vz = dz / l * speed; b.vy = 0;
  b.rest = false; b.moveT = 0; b.slowT = 0; b.out = null;
  // Ein stehender Ball kann nicht getroffen werden: bewegliche Hindernisse ignorieren ihn, bis er
  // nach dem Schlag aus ihrem Wirkbereich heraus ist (kein Treffer direkt beim Abschlag).
  b.ghost = true;
  b.hopUsed = false;      // pro Schlag gibt es einmal die Rückholhilfe nach einem Sprung ins Aus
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
  if (b.dynT > 0) b.dynT -= dt;
  // Notbremse gegen Endlosrollen (z. B. Förderband-Ping-Pong)
  if (!b.rest && !b.holed && !b.out && b.moveT > 25) { b.vx = b.vy = b.vz = 0; if (!b.air) { b.rest = true; ev && ev.push({ t: 'rest' }); } }
  // Hängt der Ball danach immer noch „in der Luft“ fest (z. B. zwischen Kanten eingeklemmt), kommt er ohne Strafschlag an
  // eine sichere Stelle zurück. Sonst könnte der Spieler nie wieder schlagen und ein Match ohne Zeitlimit stünde für alle still.
  if (!b.rest && !b.holed && !b.out && b.moveT > 32) {
    const s = b.safe || { x: b.x, y: b.y, z: b.z };
    const sp = safeSpot(C, t, s.x, s.y, s.z);
    placeBall(b, sp.x, sp.y - R, sp.z);
    b.ghost = true;
    ev && ev.push({ t: 'rescue', x: b.x, y: b.y, z: b.z }, { t: 'rest' });
  }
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
      // Schwerkraft entlang der Ebene: g − (g·n)n, abgeschwächt mit SLOPE_K (Hangabtrieb, siehe const.js)
      const gn = -G * f.ny;
      const ax = -gn * f.nx * SLOPE_K, ay = (-G - gn * f.ny) * SLOPE_K, az = -gn * f.nz * SLOPE_K;
      b.vx += (ax + wax) * h; b.vy += ay * h; b.vz += (az + waz) * h;
      // Rollwiderstand relativ zum Untergrund
      let rx = b.vx - bx, ry = b.vy, rz = b.vz - bz;
      const rs = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const dec = (mu + drag * rs) * h;
      if (rs > dec) { const k = (rs - dec) / rs; rx *= k; ry *= k; rz *= k; } else { rx = ry = rz = 0; }
      b.vx = rx + bx; b.vy = ry; b.vz = rz + bz;
      // Bewegen
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      const bumped = collide(b, C, dyn, ev);
      // Boden folgen
      const f2 = C.floorAt(b.x, b.z, b.y - R + SNAP + 0.04);
      if (!f2 || b.y - R - f2.h > SNAP) { b.air = true; }
      else {
        b.y = f2.h + R; b.lastH = f2.h; b.s = f2.s; b.u = f2.u;
        b.terrOn = false; b.terrN = 0;
        const fnx = f2.nx, fny = f2.ny, fnz = f2.nz, mover = f2.mover;   // f2 ist ein geteiltes Objekt (liftOff fragt den Boden erneut ab)
        const vn = b.vx * fnx + b.vy * fny + b.vz * fnz;
        // Abheben nur an Kuppen und nie in Steilkurven. Nach einem Bandenstoß nie: Rollt der Ball bergauf an der Bande entlang, lenkt
        // die Bande nur die waagrechte Bewegung um – die Aufwärtsbewegung bliebe, und der Ball flöge über die Bande.
        if (!bumped && (mover ? vn > LAUNCH : vn > LIFT_VN && !f2.bank && liftOff(b, C, vn))) { b.air = true; b.y += 0.002; }
        else { b.vx -= vn * fnx; b.vy -= vn * fny; b.vz -= vn * fnz; }
        if (mover) {
          b.x += mover.vx * h; b.z += mover.vz * h;
          collideStatic(b, C, null);          // die Plattform schiebt den Ball nie durch eine Bande
        } else if (b.dynT <= 0) { const sf = b.safe; sf.x = b.x; sf.y = b.y; sf.z = b.z; }
        if (!b.air) {
          if (cupCheck(b, C, h, ev)) return;
          teleCheck(b, C, ev);
          // Ruhe?
          const rvx = b.vx - bx, rvz = b.vz - bz, rsp = Math.sqrt(rvx * rvx + b.vy * b.vy + rvz * rvz);
          const slopeAcc = G * SLOPE_K * Math.sqrt(Math.max(0, 1 - fny * fny)) + Math.sqrt(wax * wax + waz * waz);   // Wind wirkt wie ein Gefälle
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
    if (b.terrOn) b.terrT += h;
    if (f && b.y - R <= f.h) {
      b.terrOn = false; b.terrT = 0; b.terrN = 0;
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
    } else {
      // Außerhalb der Bahn ist das Gelände fest: Der Ball prallt kurz ab (und darf dabei noch zurück auf die Bahn finden).
      // Erst wenn er wirklich im Aus liegt, zählt es als Aus.
      if (!f && C.terrain && underDeck(b, C, ev)) return;
      const onTerrain = !f && terrainContact(b, C, h, ev);
      if (onTerrain && (b.terrN >= 2 || b.terrT > TERR_OUT)) knockOut(b, C, t, ev);
      else if (b.y < C.killY || (!f && b.y - R < b.lastH - 1.6 && (b.nfT || 0) > 0.35)) knockOut(b, C, t, ev);   // Schonfrist: nach einem Sprung über die Bande/Rampe kann der Ball noch zurück auf die Bahn fallen
    }
  }
}

/**
 * Ballistische Vorausschau (siehe LIFT_*): Der Ball liegt gerade auf dem Boden und bewegt sich tangential zur bisherigen Fläche.
 * Bleibt seine Wurfbahn (mit LIFT_ADH-facher Schwerkraft) über die ganze Vorausschau über dem Boden und am Ende mindestens
 * LIFT_CLEAR darüber, fällt der Boden schneller weg, als die Haftung ihn halten kann → abheben.
 */
function liftOff(b, C, vn) {
  const g = G * LIFT_ADH, y0 = b.y - R;
  let seen = 0;
  for (let k = 1; k <= 4; k++) {
    const t = LIFT_T * k / 4;
    const px = b.x + b.vx * t, pz = b.z + b.vz * t, py = y0 + b.vy * t - 0.5 * g * t * t;
    const f = C.floorAt(px, pz, py + 0.5);
    if (!f) continue;                                   // kein Boden (Bahnrand, Lücke): dieser Punkt sagt nichts
    seen = k;
    const c = py - f.h;
    if (c < 0 || (k === 4 && c < LIFT_CLEAR)) return false;
  }
  if (!seen) return vn > LAUNCH;
  if (seen < 4) {                                       // nur ein Teil der Vorausschau liegt über Boden: Mindestabstand anteilig
    const t = LIFT_T * seen / 4, px = b.x + b.vx * t, pz = b.z + b.vz * t, py = y0 + b.vy * t - 0.5 * g * t * t;
    const f = C.floorAt(px, pz, py + 0.5);
    if (f && py - f.h < LIFT_CLEAR * seen / 4) return false;
  }
  return true;
}

/**
 * Unter der Bahn: Das Gelände liegt direkt neben der Spielfläche nur ~0,3 darunter – ein Ball, der von der Seite (offene Kante,
 * Rampenmündung, Lücke) unter das Brett rollt oder fliegt, passt dort hinein. Das ist nie gewollt: Er hüpft stattdessen durch
 * das Brett nach oben und liegt wieder auf der Bahn. (Echte Unterführungen haben ≥ 1,3 Abstand und sind nicht betroffen.)
 */
function underDeck(b, C, ev) {
  const u = C.floorAt(b.x, b.z, b.y + R + 0.6);
  if (!u || u.mover || u.h <= b.y - R + 0.05) return false;
  const rise = u.h - (b.y - R) + 0.05;
  const need = Math.sqrt(2 * G * rise);
  if (b.vy < need - 0.01) {                       // Sprung nur einmal auslösen, danach steigt der Ball von selbst
    b.vy = need; b.vx *= 0.6; b.vz *= 0.6;
    ev && ev.push({ t: 'hop', x: b.x, y: b.y, z: b.z });
  }
  b.terrOn = false; b.terrT = 0; b.terrN = 0;
  return true;
}

/** Ball ist im Aus. Wurde er zuvor von einem beweglichen Teil eingeklemmt oder durch die Bande gedrückt, kommt er stattdessen zurück auf die Bahn (kein Strafschlag). */
function knockOut(b, C, t, ev) {
  if (b.dynT > 0 && b.safe) {
    const sp = safeSpot(C, t, b.safe.x, b.safe.y, b.safe.z);
    placeBall(b, sp.x, sp.y - R, sp.z);
    b.ghost = true; b.rest = true;
    ev && ev.push({ t: 'rescue', x: b.x, y: b.y, z: b.z }, { t: 'rest' });
    return;
  }
  b.out = 'fall'; ev && ev.push({ t: 'fall', x: b.x, y: b.y, z: b.z });
}

/**
 * Festes Gelände außerhalb der Bahn (C.terrain, nur im laufenden Spiel gesetzt – Generator und Löser rechnen ohne):
 * Der Ball prallt ab und rollt, statt durchzufallen. Gibt true zurück, wenn er das Gelände berührt.
 */
function terrainContact(b, C, h, ev) {
  const T = C.terrain;
  if (!T) return false;
  const g = T.h(b.x, b.z);
  if (g < T.water - 0.02 || b.y - R > g) return false;      // Wasser/Abgrund: weiter wie bisher
  const e = 0.12;
  const gx = (T.h(b.x + e, b.z) - T.h(b.x - e, b.z)) / (2 * e), gz = (T.h(b.x, b.z + e) - T.h(b.x, b.z - e)) / (2 * e);
  const il = 1 / Math.sqrt(1 + gx * gx + gz * gz), nx = -gx * il, ny = il, nz = -gz * il;
  b.y = g + R;
  if (!b.terrOn) {
    b.terrOn = true; b.terrT = 0; b.terrN = 0;
    if (!b.hopUsed && Math.hypot(b.vx, b.vz) < HOP_VMAX && rescueHop(b, C, ev)) return true;
  }
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn < 0) {
    if (vn < -1.0) {
      b.terrN++;
      b.vx -= (1 + TERR_E) * vn * nx; b.vy -= (1 + TERR_E) * vn * ny; b.vz -= (1 + TERR_E) * vn * nz;
      ev && ev.push({ t: 'land', v: -vn, x: b.x, y: b.y, z: b.z, surf: 0 });
    } else { b.vx -= vn * nx; b.vy -= vn * ny; b.vz -= vn * nz; }
  }
  const k = Math.max(0, 1 - 2.4 * h); b.vx *= k; b.vz *= k;
  return true;
}

/**
 * Einmaliger Rückholsprung: Berührt der Ball das Gelände direkt neben der Bahn, hüpft er einmal über die Bande zurück auf
 * die Fläche – statt sofort „Aus“. Gibt true zurück, wenn der Sprung ausgelöst wurde.
 */
function rescueHop(b, C, ev) {
  const bottom = b.y - R;
  let P = null;
  for (let r = 0.22; r <= 0.8 && !P; r += 0.2) {
    for (let k = 0; k < 12 && !P; k++) {
      const a = k / 12 * 6.2832, px = b.x + Math.cos(a) * r, pz = b.z + Math.sin(a) * r;
      const f = C.floorAt(px, pz, bottom + 0.9);
      if (f && f.h > bottom - 0.3 && !f.mover) P = { x: px, z: pz, h: f.h };
    }
  }
  if (!P) return false;
  // Höhe der Bande dazwischen
  let top = P.h + 0.22;
  for (const [qx, qz] of [[b.x, b.z], [P.x, P.z], [(b.x + P.x) / 2, (b.z + P.z) / 2]]) {
    const segs = C.segsNear(qx, qz), q = { x: qx, z: qz };
    for (let i = 0; i < segs.length; i++) { const s = segs[i]; if (s.y1 > top && s.y1 < P.h + 1.2 && s.y0 < P.h && segDist(q, s) < 0.6) top = s.y1; }
  }
  const apex = top + 0.11, rise = apex - bottom;
  if (rise > 1.5) return false;
  const vy0 = Math.sqrt(2 * G * Math.max(0.2, rise)), T = vy0 / G + Math.sqrt(2 * Math.max(0.01, apex - P.h) / G);
  const dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz) || 1, vh = Math.min(7, (d + 0.1) / T);
  b.vx = dx / d * vh; b.vz = dz / d * vh; b.vy = vy0;
  b.hopUsed = true; b.terrT = -(T + 0.1); b.terrN = 0; b.y += 0.01;
  ev && ev.push({ t: 'hop', x: b.x, y: b.y, z: b.z });
  return true;
}

/** Nächster freier Punkt (kein bewegliches Hindernis, keine Bande) zu einer Wunschposition – für Zurücksetzen und Rettung. */
export function safeSpot(C, t, x, y, z) {
  const dyn = C.dynAt(t);
  const bad = (px, py, pz) => {
    const q = { x: px, y: py, z: pz };
    if (touchesDyn(q, dyn, 0.12)) return true;
    const segs = C.segsNear(px, pz);
    for (let i = 0; i < segs.length; i++) { const s = segs[i]; if (inY(q, s) && segDist(q, s) - (s.rr || 0) < R + 0.02) return true; }
    const cs = C.circlesNear(px, pz);
    for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (inY(q, c) && Math.hypot(px - c.x, pz - c.z) < R + c.r + 0.02) return true; }
    return false;
  };
  if (!bad(x, y, z)) return { x, y, z };
  for (const r of [0.3, 0.6, 0.95, 1.4, 2]) {
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * 6.2832, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const f = C.floorAt(px, pz, y - R + 0.3);
      if (!f || f.mover || Math.abs(f.h - (y - R)) > 0.25) continue;
      if (!bad(px, f.h + R, pz)) return { x: px, y: f.h + R, z: pz };
    }
  }
  return { x, y, z };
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

/**
 * Ball streift die Oberkante einer Bande/eines Hindernisses (Mitte höher als die Kante): Kugel gegen Kante in 3D. Die Normale zeigt
 * schräg nach oben – je höher der Ball, desto eher rollt er über die Kante hinweg, statt wie an einer Wand zurückzuprallen.
 */
function edgeHit(b, s, ev) {
  const abx = s.bx - s.ax, abz = s.bz - s.az, l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((b.x - s.ax) * abx + (b.z - s.az) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  let hx = b.x - (s.ax + abx * t), hz = b.z - (s.az + abz * t);
  const hd = Math.sqrt(hx * hx + hz * hz);
  if (hd > 1e-6) { hx /= hd; hz /= hd; } else { hx = 0; hz = 0; }
  const dh = Math.max(0, hd - (s.rr || 0)), dy = b.y - s.y1, d = Math.hypot(dh, dy) || 1e-6;
  if (d >= R) return false;
  const nx = hx * dh / d, ny = dy / d, nz = hz * dh / d, pen = R - d;
  b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn < 0) {
    const e = Math.min(s.e || 0.6, 0.4), k = 1 + e;      // streifender Stoß an der Kante: weniger elastisch als frontal an der Wand
    b.vx -= k * vn * nx; b.vy -= k * vn * ny; b.vz -= k * vn * nz;
    b.vx *= 0.97; b.vz *= 0.97;
    if (ev && -vn > 0.25) ev.push({ t: 'hit', v: -vn, kind: s.kind || 'wall', x: b.x, y: b.y, z: b.z, ref: s });
  }
  return true;
}

/** Feste Teile: Banden, Stirnflächen, Pfosten. Gibt true zurück, wenn der Ball etwas berührt hat. */
function collideStatic(b, C, ev) {
  if (b.air && stepUp(b, C)) return true;
  let hit = false;
  // Banden: je Durchgang nur den tiefsten Kontakt auflösen. An der Stoßstelle zweier Bandenstücke berührt der Ball sonst zuerst
  // den Endpunkt des einen (schräge Normale) und prallt danach am anderen noch einmal ab → falscher, verzogener Abprall.
  // Weitere Kontakte (echte Ecken) folgen im nächsten Durchgang.
  const segs = C.segsNear(b.x, b.z);
  let best = null, bd = Infinity, edge = false;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    // Ballmitte über der Oberkante (nur im Flug möglich): Kontakt mit der Kante selbst, nicht mit der senkrechten Seitenfläche
    if (b.y > s.y1 && s.kind !== 'face') {
      const dy = b.y - s.y1;
      if (dy >= R || s.y0 >= b.y) continue;
      const d = Math.hypot(Math.max(0, segDist(b, s) - (s.rr || 0)), dy);
      if (d < R && d < bd) { bd = d; best = s; edge = true; }
      continue;
    }
    if (!inY(b, s)) continue;
    const d = segDist(b, s) - (s.rr || 0);
    if (d < R && d < bd) { bd = d; best = s; edge = false; }
  }
  if (best && (edge ? edgeHit(b, best, ev) : capsule(b, best, ev, false))) hit = true;
  const cs = C.circlesNear(b.x, b.z);
  for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (inY(b, c) && circle(b, c, ev, false)) hit = true; }
  return hit;
}

/**
 * Kantenhilfe: Springt der Ball (in der Luft) knapp unter die Kante einer höheren Ebene, wird er auf die Kante gehoben,
 * statt an der Stirnfläche abzuprallen und zurückzufallen. Nur im Aufwärts-/Schwebeflug gegen die Kante.
 */
function stepUp(b, C) {
  if (b.vy < -0.35) return false;
  const segs = C.segsNear(b.x, b.z), bottom = b.y - R;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.kind !== 'face' || bottom > s.y1 + 0.015 || bottom < s.y1 - STEP_UP) continue;
    const abx = s.bx - s.ax, abz = s.bz - s.az, l2 = abx * abx + abz * abz;
    let u = l2 > 0 ? ((b.x - s.ax) * abx + (b.z - s.az) * abz) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const dx = b.x - (s.ax + abx * u), dz = b.z - (s.az + abz * u), d = Math.sqrt(dx * dx + dz * dz);
    if (d > R + 0.03 || d < 1e-5) continue;
    const nx = dx / d, nz = dz / d;
    if (b.vx * nx + b.vz * nz > -0.15) continue;                  // nur, wenn der Ball gegen die Kante fliegt
    const px = b.x - nx * (d + R * 0.4), pz = b.z - nz * (d + R * 0.4);
    const f = C.floorAt(px, pz, s.y1 + 0.08);
    if (!f || f.h < s.y1 - 0.03 || f.mover) continue;
    b.x = px; b.z = pz; b.y = f.h + R + 0.004; b.vy = Math.max(b.vy, 0);
    return true;
  }
  return false;
}

function collide(b, C, dyn, ev) {
  let dynHit = false, any = false;
  for (let it = 0; it < 3; it++) {
    let hit = collideStatic(b, C, ev);
    if (b.ghost && !touchesDyn(b, dyn)) b.ghost = false;
    for (let j = 0; j < dyn.length && !b.ghost; j++) {
      const d = dyn[j];
      for (const s of d.caps) { s.kind = d.t; if (inY(b, s) && capsule(b, s, ev, true)) hit = dynHit = true; }
      for (const c of d.circ) { c.kind = d.t; if (inY(b, c) && circle(b, c, ev, true)) hit = dynHit = true; }
    }
    if (hit) any = true;
    if (!hit) break;
  }
  if (dynHit) {
    // Die Bande hat Vorrang: Ein bewegliches Teil kann den Ball nicht durch die Wand drücken. Wird er dabei eingeklemmt,
    // geht er durch das Teil hindurch (Geist), bis er frei ist – er bleibt auf der Bahn.
    b.dynT = 2.5;
    const x0 = b.x, z0 = b.z;
    for (let it = 0; it < 3; it++) if (!collideStatic(b, C, null)) break;
    if (Math.abs(b.x - x0) + Math.abs(b.z - z0) > 0.003 && touchesDyn(b, dyn, 0.03)) b.ghost = true;
  }
  return any;
}

/** Berührt oder nähert sich der Ball (mit Sicherheitsabstand) einem beweglichen Hindernis? */
function touchesDyn(b, dyn, margin = 0.22) {
  const m = R + margin;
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
