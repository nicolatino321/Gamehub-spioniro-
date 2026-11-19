/**
 * layout.js – 2D-Streckenverlauf (Draufsicht) für Turbo Rush Evolution.
 *
 * Zwei Quellen:
 *  1. „Rundkurs“: eigener Rennstrecken-Generator (circuit.js: Geraden + Kurven mit
 *     eigenem Radius, freie/gestreckte Grundrisse und Stadtkurse, Schikanen).
 *     Nur wenn er scheitert, greift die Sektor-Pipeline des Original-Turbo-Rush
 *     (buildTopology, read-only importiert, leicht hochskaliert).
 *     Rundkurse können seit 19.11.2026 selten ein bis zwei Kreuzungen haben
 *     (Über-/Unterführung, profile.js legt dort eine Brücke an).
 *  2. „Achterkurs“: eigener Generator (gestörte Gerono-Lemniskate) mit GENAU
 *     einer Kreuzung. Nur noch über layout=eight (Prüfstände), nicht mehr im Zufall.
 *
 * Ausgabe ist ein fein abgetasteter (≈3 m) geschlossener Polygonzug mit
 * Bogenlänge, Tangente, Rechts-Vektor und vorzeichenbehafteter Krümmung
 * (links positiv). Konvention: vorwärts = (sin yaw, cos yaw), rechts = (-fz, fx).
 */
import { buildTopology } from '../../../turborush/src/track/index.js';
import { buildCircuit, LENGTH_MUL } from './circuit.js';
import { namespaced, toSeed, clamp, TAU, rand, randInt } from '../core/util.js';

export const LAYOUT_SCALE = 1.12;
export const SAMPLE_SPACING = 3;

const CIRCUIT_TYPES = ['classic', 'flowing', 'technical'];

/** Centripetal Catmull-Rom über einen geschlossenen Punktring, gleichmäßig nach Bogenlänge neu abgetastet. */
export function resampleClosed(points, spacing) {
  const n = points.length;
  // 1) dicht abtasten
  const dense = [];
  const SUB = 10;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    const d01 = Math.max(1e-4, Math.pow(Math.hypot(p1.x - p0.x, p1.z - p0.z), 0.5));
    const d12 = Math.max(1e-4, Math.pow(Math.hypot(p2.x - p1.x, p2.z - p1.z), 0.5));
    const d23 = Math.max(1e-4, Math.pow(Math.hypot(p3.x - p2.x, p3.z - p2.z), 0.5));
    for (let k = 0; k < SUB; k++) {
      const u = k / SUB;
      dense.push(catmull(p0, p1, p2, p3, d01, d12, d23, u));
    }
  }
  // 2) Bogenlänge
  const m = dense.length;
  const acc = new Float64Array(m + 1);
  for (let i = 0; i < m; i++) {
    const a = dense[i], b = dense[(i + 1) % m];
    acc[i + 1] = acc[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const total = acc[m];
  const count = Math.max(24, Math.round(total / spacing));
  const step = total / count;
  const out = new Array(count);
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (j < m - 1 && acc[j + 1] < target) j++;
    const seg = acc[j + 1] - acc[j];
    const t = seg > 1e-9 ? (target - acc[j]) / seg : 0;
    const a = dense[j], b = dense[(j + 1) % m];
    out[k] = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
  return { points: out, total };
}

function catmull(p0, p1, p2, p3, d01, d12, d23, u) {
  // Barry-Goldman-Formulierung, centripetal (alpha 0.5)
  const t0 = 0, t1 = d01, t2 = t1 + d12, t3 = t2 + d23;
  const t = t1 + (t2 - t1) * u;
  const L = (pa, pb, ta, tb) => {
    const w = (tb - ta) > 1e-9 ? (t - ta) / (tb - ta) : 0;
    return { x: pa.x + (pb.x - pa.x) * w, z: pa.z + (pb.z - pa.z) * w };
  };
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}

/** Tangenten, Rechts-Vektoren und Krümmung für einen gleichmäßig abgetasteten Ring. */
export function frameRing(points, total) {
  const n = points.length;
  const ds = total / n;
  const tx = new Float32Array(n), tz = new Float32Array(n);
  const curv = new Float32Array(n);
  const heading = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n], b = points[(i + 1) % n];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    tx[i] = dx / l; tz[i] = dz / l;
    heading[i] = Math.atan2(tx[i], tz[i]);
  }
  for (let i = 0; i < n; i++) {
    const a = heading[(i - 1 + n) % n], b = heading[(i + 1) % n];
    let d = b - a;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    curv[i] = d / (2 * ds);
  }
  return { tx, tz, curv, heading, ds };
}

function segIntersect(a, b, c, d) {
  const d1x = b.x - a.x, d1z = b.z - a.z, d2x = d.x - c.x, d2z = d.z - c.z;
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const ux = c.x - a.x, uz = c.z - a.z;
  const t = (ux * d2z - uz * d2x) / den;
  const u = (ux * d1z - uz * d1x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u };
}

/** Alle Selbstschnitte eines Rings (O(n²), nur auf grob abgetasteten Ringen benutzen). */
export function findCrossings(points) {
  const n = points.length;
  const hits = [];
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const r = segIntersect(a, b, points[j], points[(j + 1) % n]);
      if (r) hits.push({ i, j, ti: r.t, tj: r.u, x: a.x + (b.x - a.x) * r.t, z: a.z + (b.z - a.z) * r.t });
    }
  }
  return hits;
}

/* ───────────────────────── Achterkurs ───────────────────────── */

function figureEightPoints(rng, targetLen) {
  const A = 1, B = rand(rng, 0.62, 0.86);
  const harmonics = [];
  for (let k = 2; k <= 4; k++) {
    harmonics.push({ k, ax: rand(rng, -0.07, 0.07) / k, az: rand(rng, -0.06, 0.06) / k, px: rand(rng, 0, TAU), pz: rand(rng, 0, TAU) });
  }
  const lobe = rand(rng, -0.18, 0.18); // ungleich große Schleifen
  const rot = rand(rng, 0, TAU);
  const N = 96;
  let pts = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * TAU;
    let x = A * Math.sin(t) * (1 + lobe * Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)));
    let z = B * Math.sin(t) * Math.cos(t);
    for (const h of harmonics) {
      // Störungen an der Kreuzung (t≈0, π) ausblenden, damit der Kreuzungswinkel stabil bleibt
      const fade = Math.min(1, Math.abs(Math.sin(t)) * 2.2);
      x += h.ax * Math.sin(h.k * t + h.px) * fade;
      z += h.az * Math.sin(h.k * t + h.pz) * fade;
    }
    pts.push({ x: x * Math.cos(rot) - z * Math.sin(rot), z: x * Math.sin(rot) + z * Math.cos(rot) });
  }
  let per = 0;
  for (let i = 0; i < N; i++) per += Math.hypot(pts[(i + 1) % N].x - pts[i].x, pts[(i + 1) % N].z - pts[i].z);
  const k = targetLen / per;
  pts = pts.map(p => ({ x: p.x * k, z: p.z * k }));
  // Start nicht auf der Kreuzung: Ring so rotieren, dass Index 0 mitten in einer Schleife liegt
  const startIdx = Math.round(N * rand(rng, 0.18, 0.32));
  return pts.slice(startIdx).concat(pts.slice(0, startIdx));
}

function corridorClash(points, minDist, ignore) {
  const n = points.length;
  const ds = 3;
  const skip = Math.ceil(70 / ds);
  const minSq = minDist * minDist;
  for (let i = 0; i < n; i += 2) {
    for (let j = i + skip; j < n; j += 2) {
      if (n - (j - i) < skip) continue;
      const dx = points[i].x - points[j].x, dz = points[i].z - points[j].z;
      if (dx * dx + dz * dz < minSq) {
        if (ignore && ignore(points[i], points[j])) continue;
        return true;
      }
    }
  }
  return false;
}

function buildFigureEight(seed, difficulty, length, widthHint) {
  const rng = namespaced(seed, 'evo-eight');
  const target = 1250 * (LENGTH_MUL[length] ?? 1) * (difficulty >= 2 ? 0.95 : 1.05);
  const minR = [40, 32, 26, 24][difficulty] || 30;
  for (let attempt = 0; attempt < 14; attempt++) {
    const coarse = figureEightPoints(rng, target);
    const crossings = findCrossings(coarse);
    if (crossings.length !== 1) continue;
    const { points, total } = resampleClosed(coarse, SAMPLE_SPACING);
    const fr = frameRing(points, total);
    let tight = Infinity;
    for (let i = 0; i < points.length; i++) tight = Math.min(tight, 1 / Math.max(1e-6, Math.abs(fr.curv[i])));
    if (tight < minR) continue;
    const fine = findCrossings(points.filter((_, i) => i % 2 === 0));
    if (fine.length !== 1) continue;
    const c = fine[0];
    const near = (p, r) => Math.hypot(p.x - c.x, p.z - c.z) < r;
    if (corridorClash(points, widthHint + 22, (a, b) => near(a, 60) && near(b, 60))) continue;
    // Kreuzungswinkel prüfen
    const ia = c.i * 2, ib = c.j * 2;
    const dot = Math.abs(fr.tx[ia] * fr.tx[ib] + fr.tz[ia] * fr.tz[ib]);
    if (dot > Math.cos(38 * Math.PI / 180)) continue;
    return { points, total, frame: fr, crossing: { x: c.x, z: c.z, ia, ib } };
  }
  return null;
}

/* ───────────────────────── öffentliche API ───────────────────────── */

/**
 * buildLayout({ seed, difficulty, length, layout }) – deterministisch.
 * layout: 'circuit' | 'eight' | 'auto' (auto = Rundkurs, gelegentlich mit Kreuzung;
 * 'circuit' = Rundkurs ohne Kreuzung; 'eight' = alter Achterkurs, nur noch für Tests)
 */
export function buildLayout({ seed, difficulty = 1, length = 1, layout = 'auto' }) {
  const s = toSeed(seed);
  const pickRng = namespaced(s, 'evo-layout-pick');
  length = clamp(length | 0, 0, LENGTH_MUL.length - 1);
  let kind = layout === 'eight' ? 'eight' : 'circuit';
  const circuitType = CIRCUIT_TYPES[randInt(pickRng, 0, CIRCUIT_TYPES.length - 1)];
  const baseWidth = [21, 18, 16, 15][difficulty] ?? 18;

  if (kind === 'eight') {
    const eight = buildFigureEight(s, difficulty, length, baseWidth);
    if (eight) {
      return finish({ ...eight, crossings: [eight.crossing], kind: 'eight', circuitType: 'eight', baseWidth, seed: s, difficulty, length });
    }
    kind = 'circuit'; // Fallback: Rundkurs
  }

  const own = buildCircuit(s, difficulty, length, baseWidth, { resampleClosed, frameRing, findCrossings, corridorClash }, { crossings: layout !== 'circuit' });
  if (own) {
    return finish({ points: own.points, total: own.total, frame: own.frame, crossings: own.crossings, kind: 'circuit', circuitType: own.style, baseWidth, seed: s, difficulty, length });
  }
  const topo = buildTopology({ seed: s, difficulty, length, type: circuitType });
  const raw = topo.graph.nodes.map(nd => ({ x: nd.pos.x * LAYOUT_SCALE, z: nd.pos.z * LAYOUT_SCALE }));
  const { points, total } = resampleClosed(raw, SAMPLE_SPACING);
  const frame = frameRing(points, total);
  return finish({
    points, total, frame, crossings: [], kind: 'circuit', circuitType, baseWidth,
    seed: s, difficulty, length, laps: topo.settings.laps, fellBack: !!topo.repair?.fellBack,
  });
}

function finish(L) {
  // Fahrtrichtung so, dass Index 0 auf einer möglichst geraden Stelle liegt (Startgerade)
  const n = L.points.length;
  const win = Math.round(90 / SAMPLE_SPACING);
  let best = 0, bestScore = Infinity;
  for (let i = 0; i < n; i++) {
    let sc = 0;
    for (let k = -win; k <= Math.round(win * 0.7); k++) sc += Math.abs(L.frame.curv[(i + k + n) % n]);
    for (const c of L.crossings || []) {
      const p = L.points[i];
      if (Math.hypot(p.x - c.x, p.z - c.z) < 140) sc += 50;
    }
    if (sc < bestScore) { bestScore = sc; best = i; }
  }
  const pts = L.points.slice(best).concat(L.points.slice(0, best));
  const frame = frameRing(pts, L.total);
  const crossings = (L.crossings || []).map(c => {
    const ia = (c.ia - best + n) % n, ib = (c.ib - best + n) % n;
    return { x: c.x, z: c.z, ia: Math.min(ia, ib), ib: Math.max(ia, ib) };
  });
  // Zentrieren
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p.x; cz += p.z; }
  cx /= n; cz /= n;
  for (const p of pts) { p.x -= cx; p.z -= cz; }
  for (const c of crossings) { c.x -= cx; c.z -= cz; }
  const laps = L.laps || [2, 3, 3][L.length] || 3;
  return {
    kind: L.kind, circuitType: L.circuitType, seed: L.seed, difficulty: L.difficulty, length: L.length,
    points: pts, total: L.total, n, ds: L.total / n, frame, crossings, crossing: crossings[0] || null, baseWidth: L.baseWidth, laps,
    fellBack: !!L.fellBack,
  };
}

export const _internal = { clamp };
