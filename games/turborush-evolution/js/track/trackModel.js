/**
 * trackModel.js – vollständige 3D-Strecke + Abfrage-API (rein, Node-testbar).
 *
 *   const track = buildTrack({ seed, difficulty, length, layout, biome });
 *   const loc = track.locate(x, z, hintIdx, out)   // s, d, Knoten, Rahmen
 *   const surf = track.surface(loc, out)           // Höhe y + Normale
 *
 * Fahrbare Fläche:  y(s, d) = h(s) + tan(bank(s)) · d
 * Seitliche Grenzen: d ∈ [−(halfW+shL), +(halfW+shR)] – dort stehen immer
 * sichtbare Begrenzungen (Leitplanke, Mauer, Zaun, Tunnelwand, Geländer).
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
export const TRACK_PROTOCOL = 3;

export function buildTrack({ seed, difficulty = 1, length = 1, layout = 'auto', biome = 'auto' }) {
  const lay = buildLayout({ seed, difficulty, length, layout });
  const bio = pickBiome(biome, namespaced(lay.seed, 'evo-biome'));
  const prof = planProfile(lay, bio);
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

  function projectSeg(x, z, i, out) {
    const j = (i + 1) % n;
    const ax = px[i], az = pz[i];
    const ex = px[j] - ax, ez = pz[j] - az;
    const len2 = ex * ex + ez * ez;
    let t = len2 > 1e-9 ? ((x - ax) * ex + (z - az) * ez) / len2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const cx = ax + ex * t, cz = az + ez * t;
    const dx = x - cx, dz = z - cz;
    out._d2 = dx * dx + dz * dz;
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
    out.flags = t < 0.5 ? prof.flags[i] : prof.flags[j];
    out.surf = t < 0.5 ? prof.surf[i] : prof.surf[j];
    return out;
  }

  /** Höhe + Normale an (loc.s, d). d optional (Standard: loc.d). */
  function surface(loc, out = {}, dOverride = null, dir = 0) {
    const d = dOverride == null ? loc.d : dOverride;
    const lim = clamp(d, -(loc.halfW + loc.shL + 2), loc.halfW + loc.shR + 2);
    const h = hAt(loc.s);
    // Neigung einseitig in Fahrtrichtung (hinter dem Auto) messen: kurz vor
    // einer Schanzenkante darf die Normale den Abbruch noch nicht „sehen“.
    const sl = dir > 0 ? (h - hAt(loc.s - 0.4)) / 0.4 : dir < 0 ? (hAt(loc.s + 0.4) - h) / 0.4 : slopeAt(loc.s);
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
  sigVals.push(f.jumps.length, f.tunnels.length, f.bridges.length, f.itemRows.length, f.boosts.length);
  const signature = 'evo' + TRACK_PROTOCOL + '-' + hashNumbers(sigVals).toString(16).padStart(8, '0');

  return {
    seed: lay.seed, difficulty, length, kind: lay.kind, circuitType: lay.circuitType, biome: bio,
    L, n, ds, laps: prof.laps, px, pz, tx, tz, rx, rz,
    h: prof.h, halfW: prof.halfW, shL: prof.shL, shR: prof.shR, bank: prof.bank, tanBank,
    kappa: prof.kappa, flags: prof.flags, surf: prof.surf, features: f, crossing: f.crossing,
    height: hAt, slopeAt, curvAt, locate, surface, frameAt, pointAt, signature,
    jumpShape, maxGrade: f.maxGrade,
  };
}
