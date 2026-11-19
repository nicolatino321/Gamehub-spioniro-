/**
 * trackModel.js – vollständige 3D-Strecke + Abfrage-API (rein, Node-testbar).
 *
 *   const track = buildTrack({ seed, difficulty, length, layout, biome });
 *   const loc = track.locate(x, z, hintIdx, out)   // s, d, Knoten, Rahmen
 *   const surf = track.surface(loc, out)           // Höhe y + Normale
 *
 * Fahrbare Fläche:  y(s, d) = h(s) + tan(bank(s)) · d
 * Seitliche Grenzen: d ∈ [−(halfW+shL), +(halfW+shR)] – dort stehen sichtbare
 * Begrenzungen (Leitplanke, Mauer, Zaun, Tunnelwand, Geländer). Ausnahme: offene
 * Seiten (openL/openR – Auslaufzonen, Abkürzungen). Dahinter gilt das Gelände als
 * Fahrfläche, sobald `setGround(terrain)` aufgerufen wurde (groundSurface).
 *
 * Achterkurse überlappen sich in der Draufsicht. Deshalb sucht `locate` mit
 * Hinweis-Index lokal entlang der Strecke; ein Auto „springt“ nie auf die
 * andere Ebene. Ohne Hinweis kann eine Höhe mitgegeben werden (locate3d).
 */
import { buildLayout } from './layout.js';
import { planProfile, FLAG, SURF, ROAD_BASE, jumpShape } from './profile.js';
import { pickBiome } from './biomes.js';
import { namespaced, wrapS, arcDelta, clamp, hashNumbers } from '../core/util.js';

export { FLAG, SURF, ROAD_BASE };

/** Abstand eines Punkts zu einem offenen Polygonzug [{x,z}]. */
export function polyDist(P, x, z) {
  let best = Infinity;
  for (let k = 0; k < P.length - 1; k++) {
    const ax = P[k].x, az = P[k].z, bx = P[k + 1].x - ax, bz = P[k + 1].z - az;
    const l2 = bx * bx + bz * bz || 1;
    let t = ((x - ax) * bx + (z - az) * bz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - ax - bx * t, dz = z - az - bz * t;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}
export const TRACK_PROTOCOL = 5;

/**
 * shortcuts: Testvariante – Kurven-Innenseiten ohne Bande (mit Boost abkürzbar).
 */
export function buildTrack({ seed, difficulty = 1, length = 1, layout = 'auto', biome = 'auto', shortcuts = false }) {
  const lay = buildLayout({ seed, difficulty, length, layout });
  const bio = pickBiome(biome, namespaced(lay.seed, 'evo-biome'));
  const prof = planProfile(lay, bio, { shortcuts: !!shortcuts });
  const n = lay.n, L = lay.total, ds = lay.ds;

  const px = new Float32Array(n), pz = new Float32Array(n);
  const tx = new Float32Array(n), tz = new Float32Array(n);
  const rx = new Float32Array(n), rz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = lay.points[i].x; pz[i] = lay.points[i].z;
    tx[i] = lay.frame.tx[i]; tz[i] = lay.frame.tz[i];
    rx[i] = -tz[i]; rz[i] = tx[i];
  }
  const tanBank = Float32Array.from(prof.bank, b => Math.tan(b));
  const height = prof.height;
  // Änderung der Querneigung je Meter (zentrale Differenz → stetig zwischen Knoten)
  const dBank = new Float32Array(n);
  for (let i = 0; i < n; i++) dBank[i] = (tanBank[(i + 1) % n] - tanBank[(i - 1 + n) % n]) / (2 * ds);
  // Geometrische Krümmung der Knotentangenten (für den Wegfaktor 1 + κ·d in der Normalen)
  const kGeo = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    let dth = Math.atan2(tx[b], tz[b]) - Math.atan2(tx[a], tz[a]);
    while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
    kGeo[i] = dth / (2 * ds);
  }

  // Feine Höhentabelle (0.5 m) für schnelle Abfragen; Interpolation kubisch-hermitesch
  const HSTEP = 0.5;
  const hm = Math.ceil(L / HSTEP);
  const hTab = new Float32Array(hm + 1);
  for (let i = 0; i <= hm; i++) hTab[i] = height(i * HSTEP);
  function hAt(s) {
    s = wrapS(s, L);
    const f = s / HSTEP;
    const i = Math.floor(f), t = f - i;
    const i0 = (i - 1 + hm) % hm, i1 = i % hm, i2 = (i + 1) % hm, i3 = (i + 2) % hm;
    const p0 = hTab[i0], p1 = hTab[i1], p2 = hTab[i2], p3 = hTab[i3];
    // Catmull-Rom
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  }
  const slopeAt = s => (hAt(s + 0.5) - hAt(s - 0.5));
  const curvAt = s => (hAt(s + 0.5) - 2 * hAt(s) + hAt(s - 0.5)) * 4;

  // Räumliches Raster der Knoten für globale Suchen
  const CELL = 24;
  const grid = new Map();
  const gkey = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  for (let i = 0; i < n; i++) {
    const k = gkey(Math.floor(px[i] / CELL), Math.floor(pz[i] / CELL));
    let arr = grid.get(k);
    if (!arr) grid.set(k, arr = []);
    arr.push(i);
  }

  /**
   * Stetige Projektion auf Abschnitt i: gesucht ist t, bei dem die zwischen den
   * Knotennormalen interpolierte Querachse r(t) genau durch (x,z) läuft:
   *   (p − c(t)) × r(t) = 0,  c(t) = P_i + t·e,  r(t) = r_i + t·Δr   (quadratisch in t)
   * Benachbarte Abschnitte teilen sich die Normale am Knoten → s und d sind auch
   * innen in Kurven stetig (die reine Lotprojektion springt dort um Meter).
   * Fällt die Lösung aus [0,1], gilt der Punkt als außerhalb dieses Fächers (_ok = false).
   */
  function projectSeg(x, z, i, out) {
    const j = (i + 1) % n;
    const ax = x - px[i], az = z - pz[i];
    const ex = px[j] - px[i], ez = pz[j] - pz[i];
    const rix = rx[i], riz = rz[i], drx = rx[j] - rix, drz = rz[j] - riz;
    const A = -(ex * drz - ez * drx);
    const Bq = (ax * drz - az * drx) - (ex * riz - ez * rix);
    const C = ax * riz - az * rix;
    let t = -1;
    if (Math.abs(A) < 1e-9) t = Math.abs(Bq) > 1e-12 ? -C / Bq : -1;
    else {
      const disc = Bq * Bq - 4 * A * C;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        const t1 = (-Bq + sq) / (2 * A), t2 = (-Bq - sq) / (2 * A);
        const in1 = t1 >= -1e-6 && t1 <= 1 + 1e-6, in2 = t2 >= -1e-6 && t2 <= 1 + 1e-6;
        t = in1 && in2 ? (Math.abs(t1 - 0.5) < Math.abs(t2 - 0.5) ? t1 : t2) : in1 ? t1 : in2 ? t2 : -1;
      }
    }
    out._ok = t >= -1e-6 && t <= 1 + 1e-6;
    if (!out._ok) {
      // Ersatz: Lotprojektion (nur zur Rangfolge, wird gegenüber gültigen Fächern bestraft)
      const len2 = ex * ex + ez * ez;
      t = len2 > 1e-9 ? (ax * ex + az * ez) / len2 : 0;
    }
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const cx = ex * t, cz = ez * t;
    const dx = ax - cx, dz = az - cz;
    out._d2 = dx * dx + dz * dz + (out._ok ? 0 : 1e4);
    out._t = t;
    return out;
  }

  const tmp = { _d2: 0, _t: 0 };
  /** Lokale/ globale Projektion auf die Mittellinie. Schreibt in `out` und gibt es zurück. */
  function locate(x, z, hint = -1, out = {}, y = null) {
    let bestI = 0, bestT = 0, bestD2 = Infinity;
    if (hint >= 0) {
      for (let k = -7; k <= 7; k++) {
        const i = (hint + k + n) % n;
        projectSeg(x, z, i, tmp);
        if (tmp._d2 < bestD2) { bestD2 = tmp._d2; bestI = i; bestT = tmp._t; }
      }
    }
    if (hint < 0 || bestD2 > 60 * 60) {
      bestD2 = Infinity;
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      let found = false;
      for (let r = 1; r <= 6 && !found; r++) {
        for (let gx = cx - r; gx <= cx + r; gx++) {
          for (let gz = cz - r; gz <= cz + r; gz++) {
            const arr = grid.get(gkey(gx, gz));
            if (!arr) continue;
            for (const i0 of arr) {
              for (const i of [i0, (i0 - 1 + n) % n]) {
                projectSeg(x, z, i, tmp);
                let score = tmp._d2;
                if (y != null) { const dy = y - hTab[Math.round(((i + tmp._t) * ds) / HSTEP) % hm]; score += dy * dy * 4; }
                if (score < bestD2) { bestD2 = score; bestI = i; bestT = tmp._t; found = true; }
              }
            }
          }
        }
      }
      if (!found) {
        for (let i = 0; i < n; i++) {
          projectSeg(x, z, i, tmp);
          if (tmp._d2 < bestD2) { bestD2 = tmp._d2; bestI = i; bestT = tmp._t; }
        }
      }
    }
    const i = bestI, j = (i + 1) % n, t = bestT;
    const cx = px[i] + (px[j] - px[i]) * t, cz = pz[i] + (pz[j] - pz[i]) * t;
    let ttx = tx[i] + (tx[j] - tx[i]) * t, ttz = tz[i] + (tz[j] - tz[i]) * t;
    const tl = Math.hypot(ttx, ttz) || 1; ttx /= tl; ttz /= tl;
    const rrx = -ttz, rrz = ttx;
    out.i = i; out.t = t;
    out.s = wrapS((i + t) * ds, L);
    out.cx = cx; out.cz = cz;
    out.tx = ttx; out.tz = ttz; out.rx = rrx; out.rz = rrz;
    out.d = (x - cx) * rrx + (z - cz) * rrz;
    out.halfW = prof.halfW[i] + (prof.halfW[j] - prof.halfW[i]) * t;
    out.shL = prof.shL[i] + (prof.shL[j] - prof.shL[i]) * t;
    out.shR = prof.shR[i] + (prof.shR[j] - prof.shR[i]) * t;
    out.tanBank = tanBank[i] + (tanBank[j] - tanBank[i]) * t;
    out.dBank = dBank[i] + (dBank[j] - dBank[i]) * t;
    out.kappa = kGeo[i] + (kGeo[j] - kGeo[i]) * t;
    out.flags = t < 0.5 ? prof.flags[i] : prof.flags[j];
    out.surf = t < 0.5 ? prof.surf[i] : prof.surf[j];
    // offene Seiten: offen, wenn einer der beiden Knoten offen ist (keine Bande dazwischen)
    out.openL = prof.openL[i] | prof.openL[j];
    out.openR = prof.openR[i] | prof.openR[j];
    out.cutL = prof.cutL[i] + (prof.cutL[j] - prof.cutL[i]) * t;
    out.cutR = prof.cutR[i] + (prof.cutR[j] - prof.cutR[i]) * t;
    return out;
  }

  /**
   * Gelände als Fahrfläche neben offenen Seiten. Ohne Gelände (Prüfstände ohne
   * terrain) bleiben auch offene Seiten geschlossen.
   */
  let ground = null;
  function setGround(g) { ground = g && g.heightAt ? g.heightAt : g || null; api.ground = ground; }
  /** Höhe + Normale des Geländes an (x,z). */
  function groundSurface(x, z, out = {}) {
    const H = ground;
    const y = H(x, z);
    const gx = (H(x + 0.9, z) - H(x - 0.9, z)) / 1.8, gz = (H(x, z + 0.9) - H(x, z - 0.9)) / 1.8;
    const l = Math.hypot(gx, 1, gz);
    out.y = y; out.nx = -gx / l; out.ny = 1 / l; out.nz = -gz / l;
    out.slope = 0;
    return out;
  }

  /**
   * Abstand (m) zur nächsten Abkürzungsbahn, deren Abschnitt s enthält (sonst Infinity).
   * Rückhol-System und Gelände richten sich exakt nach der Bahn, nicht nach Knoten.
   */
  function shortcutDist(x, z, s) {
    let best = Infinity;
    for (const sc of prof.features.shortcuts) {
      const len = wrapS(sc.s1 - sc.s0, L);
      const u = wrapS(s - sc.s0 + 15, L);
      if (u > len + 30) continue;
      best = Math.min(best, polyDist(sc.path, x, z));
    }
    return best;
  }

  /** Höhe + Normale an (loc.s, d). d optional (Standard: loc.d). */
  function surface(loc, out = {}, dOverride = null, dir = 0) {
    const d = dOverride == null ? loc.d : dOverride;
    const lim = clamp(d, -(loc.halfW + loc.shL + 2), loc.halfW + loc.shR + 2);
    const h = hAt(loc.s);
    // Neigung einseitig in Fahrtrichtung (hinter dem Auto) messen: kurz vor
    // einer Schanzenkante darf die Normale den Abbruch noch nicht „sehen“.
    let sl = dir > 0 ? (h - hAt(loc.s - 0.4)) / 0.4 : dir < 0 ? (hAt(loc.s + 0.4) - h) / 0.4 : slopeAt(loc.s);
    // Längsneigung an der Querposition d: Querneigung ändert sich entlang s (d·tanβ'),
    // und außen in der Kurve ist der Weg länger (1 + κ·d). Ohne diese Terme passt die
    // Normale in Steilkurven nicht zur Fläche → das Auto hebt ständig minimal ab (Zittern).
    if (loc.dBank != null) sl = (sl + lim * loc.dBank) / Math.max(0.5, 1 + (loc.kappa || 0) * lim);
    out.y = h + loc.tanBank * lim;
    // Normale = (R, tanβ) × (T, h')
    const ax = loc.rx, ay = loc.tanBank, az = loc.rz;
    const bx = loc.tx, by = sl, bz = loc.tz;
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const nl = Math.hypot(nx, ny, nz) || 1;
    out.nx = nx / nl; out.ny = ny / nl; out.nz = nz / nl;
    out.slope = sl;
    return out;
  }

  /** Rahmen an Bogenlänge s (für Startaufstellung, KI, Items, Darstellung). */
  function frameAt(s, out = {}) {
    s = wrapS(s, L);
    const f = s / ds;
    const i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
    out.x = px[i] + (px[j] - px[i]) * t;
    out.z = pz[i] + (pz[j] - pz[i]) * t;
    let ttx = tx[i] + (tx[j] - tx[i]) * t, ttz = tz[i] + (tz[j] - tz[i]) * t;
    const tl = Math.hypot(ttx, ttz) || 1; ttx /= tl; ttz /= tl;
    out.tx = ttx; out.tz = ttz; out.rx = -ttz; out.rz = ttx;
    out.i = i; out.t = t; out.s = s;
    out.y = hAt(s);
    out.halfW = prof.halfW[i] + (prof.halfW[j] - prof.halfW[i]) * t;
    out.shL = prof.shL[i] + (prof.shL[j] - prof.shL[i]) * t;
    out.shR = prof.shR[i] + (prof.shR[j] - prof.shR[i]) * t;
    out.tanBank = tanBank[i] + (tanBank[j] - tanBank[i]) * t;
    out.flags = prof.flags[t < 0.5 ? i : j];
    out.surf = prof.surf[t < 0.5 ? i : j];
    out.heading = Math.atan2(ttx, ttz);
    return out;
  }

  /** Weltpunkt an (s, d) auf der Fahrfläche. */
  function pointAt(s, d, out = {}) {
    const f = frameAt(s, out);
    const x = f.x + f.rx * d, z = f.z + f.rz * d;
    out.x = x; out.z = z;
    out.y = f.y + f.tanBank * clamp(d, -(f.halfW + f.shL + 2), f.halfW + f.shR + 2);
    out.d = d;
    return out;
  }

  // Signatur über alles, was Physik/Runden beeinflusst (Mehrspieler-Abgleich)
  const sigVals = [TRACK_PROTOCOL, n, Math.round(L * 100), prof.laps];
  for (let i = 0; i < n; i += 3) {
    sigVals.push(px[i] * 100, pz[i] * 100, prof.h[i] * 100, prof.halfW[i] * 100, prof.bank[i] * 1000);
  }
  const f = prof.features;
  sigVals.push(f.jumps.length, f.tunnels.length, f.bridges.length, f.itemRows.length, f.boosts.length, f.shortcuts.length);
  for (let i = 0; i < n; i += 2) sigVals.push(prof.openL[i] + prof.openR[i] * 2, Math.round((prof.cutL[i] + prof.cutR[i]) * 10));
  const signature = 'evo' + TRACK_PROTOCOL + '-' + hashNumbers(sigVals).toString(16).padStart(8, '0');

  const api = {
    seed: lay.seed, difficulty, length, kind: lay.kind, circuitType: lay.circuitType, biome: bio,
    L, n, ds, laps: prof.laps, px, pz, tx, tz, rx, rz,
    h: prof.h, halfW: prof.halfW, shL: prof.shL, shR: prof.shR, bank: prof.bank, tanBank,
    kappa: prof.kappa, flags: prof.flags, surf: prof.surf, features: f, crossing: f.crossing, crossings: f.crossings,
    openL: prof.openL, openR: prof.openR, cutL: prof.cutL, cutR: prof.cutR, shortcuts: !!shortcuts,
    height: hAt, slopeAt, curvAt, locate, surface, frameAt, pointAt, signature,
    jumpShape, maxGrade: f.maxGrade, ground: null, setGround, groundSurface, shortcutDist,
  };
  return api;
}
