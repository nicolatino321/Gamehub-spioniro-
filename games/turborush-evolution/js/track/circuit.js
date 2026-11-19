/**
 * circuit.js – Rundkurse nach dem Muster echter Rennstrecken (rein, Node-testbar).
 *
 * Statt einer verformten Schleife entsteht ein Grundriss aus Geraden und Kurven:
 *  1. Grundriss-Polygon nach Archetyp
 *     - „frei“:      unregelmäßiges, sternförmiges Polygon mit Einbuchtungen
 *                    (Haarnadeln), wechselnden Abständen und Streckung
 *     - „gestreckt“: wenige Punkte, starke Streckung → lange Geraden, enge Wenden
 *     - „Stadtkurs“: Rand eines zufälligen Blockrasters (Polyomino) → 90°-Ecken,
 *                    verwinkelte Abschnitte wie auf einem Straßenkurs
 *  2. Jede Ecke wird mit eigenem Radius ausgerundet (Haarnadel eng, flache Ecke
 *     als schneller Bogen) – dazwischen bleiben echte Geraden.
 *  3. Lange Kanten werden mit seitlich versetzten Zwischenpunkten unterteilt
 *     (→ Bögen und Kurvenfolgen statt langer Geraden), dazu Schikanen.
 *  4. Prüfung: Mindestradius, Abstand getrennter Streckenteile, keine Gerade länger
 *     als MAX_STRAIGHT_BY_DIFF; Selbstschnitte nur als gewollte Kreuzung (höchstens
 *     zwei, Winkel ≥ 40°, weit auseinander) – dort baut profile.js eine Brücke.
 * Alles deterministisch aus dem Seed.
 */
import { namespaced, rand, randInt, clamp, TAU } from '../core/util.js';

/**
 * buildCircuit(seed, difficulty, length, widthHint, helpers, opts) → { points, total, frame, style, crossings } | null
 * opts: { crossings: false → keine Kreuzungen, crossChance }
 * helpers: { resampleClosed, frameRing, findCrossings, corridorClash } aus layout.js
 */
export function buildCircuit(seed, difficulty, length, widthHint, H, opts = {}) {
  const rng = namespaced(seed, 'evo-circuit');
  const target = 1350 * (LENGTH_MUL[length] ?? 1) * rand(rng, 0.92, 1.12);
  const minR = [44, 34, 28, 24][difficulty] ?? 32;
  const maxStraight = MAX_STRAIGHT_BY_DIFF[difficulty] ?? MAX_STRAIGHT;
  const edgeF = [1, 0.88, 0.78, 0.7][difficulty] ?? 1;
  const styles = ['free', 'free', 'stretched', 'street'];
  const first = styles[Math.floor(rng() * styles.length)];
  // Kreuzungen (Über-/Unterführung) in normalen Rundkursen: selten, höchstens zwei
  const crossRng = namespaced(seed, 'evo-circuit-cross');
  const wantCross = opts.crossings === false ? 0 : crossRng() < (opts.crossChance ?? 0.45) ? (crossRng() < 0.2 ? 2 : 1) : 0;
  for (let attempt = 0; attempt < 48; attempt++) {
    // Kreuzung nur für freie/gestreckte Grundrisse; nach vielen Fehlversuchen ohne
    const want = attempt < 34 ? wantCross : 0;
    let style = attempt < 24 ? first : styles[attempt % styles.length];
    if (want) style = 'free';
    let poly = style === 'street' ? streetPolygon(rng, difficulty) : radialPolygon(rng, style === 'stretched', difficulty, !!want);
    if (!poly) continue;
    if (want && !(poly = twistPolygon(rng, poly, want))) continue;
    // auf Ziellänge skalieren (Ausrundungen kürzen etwas)
    let per = 0;
    for (let i = 0; i < poly.length; i++) per += dist(poly[i], poly[(i + 1) % poly.length]);
    const k = target / (per * 0.93);
    poly = poly.map(p => ({ x: p.x * k, z: p.z * k }));
    // lange Kanten aufbrechen (Ecken fressen je Seite einige zehn Meter, deshalb großzügig)
    poly = breakLongEdges(rng, poly, (style === 'street' ? 190 : 210) * edgeF);
    const path = filletPath(rng, poly, difficulty, minR);
    if (!path) continue;
    let pts = path;
    if (difficulty > 0) pts = addChicanes(rng, pts, difficulty);
    const { points, total } = H.resampleClosed(pts, 3);
    if (total < target * 0.7 || total > target * 1.35) continue;
    const frame = H.frameRing(points, total);
    let tight = Infinity;
    for (let i = 0; i < points.length; i++) tight = Math.min(tight, 1 / Math.max(1e-6, Math.abs(frame.curv[i])));
    if (tight < minR * 0.88) continue;
    const coarse = H.findCrossings(points.filter((_, i) => i % 3 === 0));
    if (coarse.length !== want) continue;
    let crossings = [];
    if (want) {
      crossings = checkCrossings(coarse, points, frame, total);
      if (!crossings) continue;
      const near = (p, r) => crossings.some(c => Math.hypot(p.x - c.x, p.z - c.z) < r);
      if (H.corridorClash(points, widthHint + 24, (a, b) => near(a, 62) && near(b, 62))) continue;
    } else if (H.corridorClash(points, widthHint + 24)) continue;
    if (longestStraight(frame, points.length, total / points.length) > maxStraight) continue;
    return { points, total, frame, style, crossings };
  }
  return null;
}

/** Längenfaktoren je Einstellung (Kurz, Mittel, Lang) – sehr lange Strecken gibt es nicht mehr. */
export const LENGTH_MUL = [0.8, 1.0, 1.2];

/**
 * Kreuzungen prüfen: Winkel ≥ 40°, an der Kreuzung keine enge Kurve, beide Durchfahrten
 * und mehrere Kreuzungen weit genug auseinander (Brückenrampen dürfen sich nicht stören).
 */
function checkCrossings(coarse, points, frame, total) {
  const n = points.length, ds = total / n;
  const out = [];
  for (const c of coarse) {
    const ia = c.i * 3, ib = c.j * 3;
    const dot = Math.abs(frame.tx[ia] * frame.tx[ib] + frame.tz[ia] * frame.tz[ib]);
    if (dot > Math.cos(40 * Math.PI / 180)) return null;
    for (const i0 of [ia, ib]) {
      for (let q = -12; q <= 12; q++) if (Math.abs(frame.curv[(i0 + q + n) % n]) > 1 / 45) return null;
    }
    out.push({ x: c.x, z: c.z, ia: Math.min(ia, ib), ib: Math.max(ia, ib) });
  }
  const ss = [];
  for (const c of out) ss.push(c.ia * ds, c.ib * ds);
  for (let a = 0; a < ss.length; a++) for (let b = a + 1; b < ss.length; b++) {
    let d = Math.abs(ss[a] - ss[b]); d = Math.min(d, total - d);
    if (d < 240) return null;
  }
  return out;
}

/**
 * Grundriss „verdrehen“: Eine Teilkette wird in umgekehrter Reihenfolge durchfahren
 * (umgekehrter 2-opt-Schritt). Die beiden neuen Verbindungskanten schneiden sich genau
 * einmal → eine Über-/Unterführung, ohne dass ein reiner Achterkurs entsteht.
 */
function twistPolygon(rng, poly, count) {
  const n = poly.length;
  if (n < 6) return null;
  let pts = poly.slice();
  for (let c = 0; c < count; c++) {
    let done = false;
    for (let tries = 0; tries < 12 && !done; tries++) {
      // etwa halber Grundriss: die Kreuzung liegt quer im Inneren, die Ecken bleiben fahrbar
      const len = clamp(Math.round(n * (c ? 0.3 : 0.5)) + randInt(rng, -1, 1), 3, n - 3);
      const i = randInt(rng, 1, n - len - 1);
      const j = i + len - 1;
      const seg = pts.slice(i, j + 1).reverse();
      pts = pts.slice(0, i).concat(seg, pts.slice(j + 1));
      done = true;
    }
    if (!done) return null;
  }
  return pts;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** Längste erlaubte Gerade (m, |κ| < 1/450) – darüber wirkt eine Strecke zu einfach. */
export const MAX_STRAIGHT = 170;
/** Je Schwierigkeit kürzere Geraden → schwerere Strecken sind kurvenreicher. */
export const MAX_STRAIGHT_BY_DIFF = [170, 140, 118, 102];

/** Kanten länger als maxLen mit seitlich versetztem Mittelpunkt unterteilen (bis alle kurz genug sind). */
function breakLongEdges(rng, poly, maxLen) {
  let pts = poly.slice();
  for (let pass = 0; pass < 4; pass++) {
    const out = [];
    let changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      out.push(a);
      const len = dist(a, b);
      if (len > maxLen) {
        const t = rand(rng, 0.38, 0.62);
        const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
        const off = (rng() < 0.5 ? -1 : 1) * len * rand(rng, 0.13, 0.24);
        out.push({ x: a.x + (b.x - a.x) * t + nx * off, z: a.z + (b.z - a.z) * t + nz * off });
        changed = true;
      }
    }
    pts = out;
    if (!changed) break;
  }
  return pts;
}

/** Längste Gerade eines fertigen Rings (m), auf geglätteter Krümmung wie im Höhen-/Banking-Planer. */
function longestStraight(frame, n, ds) {
  let k = Float32Array.from(frame.curv);
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0; for (let q = -5; q <= 5; q++) a += k[(i + q + n) % n]; b[i] = a / 11; }
    k = b;
  }
  let best = 0, run = 0;
  for (let i = 0; i < n * 2; i++) {
    if (Math.abs(k[i % n]) < 1 / 450) { run += ds; if (run > best) best = run; } else run = 0;
  }
  return Math.min(best, n * ds);
}

/** Sternförmiges Polygon (Winkel sortiert → immer einfach), Radien mit Einbuchtungen. */
function radialPolygon(rng, stretched, difficulty = 1, noDeep = false) {
  const extra = difficulty >= 2 ? randInt(rng, 1, 2) : difficulty === 1 ? randInt(rng, 0, 1) : 0;
  const N = (stretched ? randInt(rng, 5, 7) : randInt(rng, 6, 10)) + extra;
  const angles = [];
  // ungleichmäßige Winkelabstände (Mindestabstand), damit keine gleichförmige Rosette entsteht
  const w = [];
  for (let i = 0; i < N; i++) w.push(0.45 + rng() * 1.1);
  const sw = w.reduce((a, b) => a + b, 0);
  let acc = rng() * TAU;
  for (let i = 0; i < N; i++) { angles.push(acc); acc += (w[i] / sw) * TAU; }
  const r = [];
  let lastDeep = false;
  for (let i = 0; i < N; i++) {
    const deep = !lastDeep && rng() < (noDeep ? 0 : (stretched ? 0.15 : 0.3) + difficulty * 0.04);
    r.push(deep ? rand(rng, 0.3, 0.46) : rand(rng, 0.62, 1.0));
    lastDeep = deep;
  }
  if (r[0] < 0.5 && r[N - 1] < 0.5) r[0] = 0.8;
  const aspect = stretched ? rand(rng, 0.3, 0.46) : rand(rng, 0.55, 1.0);
  const rot = rng() * TAU;
  const pts = angles.map((a, i) => {
    const x = Math.cos(a) * r[i], z = Math.sin(a) * r[i] * aspect;
    return { x: x * Math.cos(rot) - z * Math.sin(rot), z: x * Math.sin(rot) + z * Math.cos(rot) };
  });
  return pts;
}

/** Rand eines zufälligen Polyominos (ohne Löcher und Engstellen) → Stadtkurs mit 90°-Ecken. */
function streetPolygon(rng, difficulty = 1) {
  const W = 5, Hh = 4;
  const target = randInt(rng, 5, 9) + (difficulty >= 2 ? 1 : 0);
  for (let tries = 0; tries < 30; tries++) {
    const cells = new Set();
    const key = (x, z) => x + ',' + z;
    cells.add(key(randInt(rng, 1, W - 2), randInt(rng, 1, Hh - 2)));
    let guard = 0;
    while (cells.size < target && guard++ < 200) {
      const list = [...cells];
      const [cx, cz] = list[Math.floor(rng() * list.length)].split(',').map(Number);
      const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rng() * 4)];
      const nx = cx + dir[0], nz = cz + dir[1];
      if (nx < 0 || nz < 0 || nx >= W || nz >= Hh) continue;
      cells.add(key(nx, nz));
    }
    const has = (x, z) => cells.has(key(x, z));
    // keine Engstelle (nur diagonal verbundene Zellen)
    let pinch = false;
    for (let x = -1; x < W; x++) for (let z = -1; z < Hh; z++) {
      const a = has(x, z), b = has(x + 1, z), c = has(x, z + 1), d = has(x + 1, z + 1);
      if ((a && d && !b && !c) || (b && c && !a && !d)) pinch = true;
    }
    if (pinch) continue;
    // keine Löcher: Außenbereich fluten
    const seen = new Set([key(-1, -1)]);
    const stack = [[-1, -1]];
    while (stack.length) {
      const [x, z] = stack.pop();
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Z = z + dz;
        if (X < -1 || Z < -1 || X > W || Z > Hh || seen.has(key(X, Z)) || has(X, Z)) continue;
        seen.add(key(X, Z)); stack.push([X, Z]);
      }
    }
    if ((W + 2) * (Hh + 2) - seen.size !== cells.size) continue;
    // Randkanten gegen den Uhrzeigersinn, gemeinsame Kanten heben sich auf
    const edges = new Map();
    for (const c of cells) {
      const [x, z] = c.split(',').map(Number);
      const e = [[x, z, x + 1, z], [x + 1, z, x + 1, z + 1], [x + 1, z + 1, x, z + 1], [x, z + 1, x, z]];
      for (const [a, b, c2, d] of e) {
        if (edges.has(key(c2, d) + '>' + key(a, b))) edges.delete(key(c2, d) + '>' + key(a, b));
        else edges.set(key(a, b) + '>' + key(c2, d), [a, b, c2, d]);
      }
    }
    const next = new Map();
    for (const [, [a, b, c2, d]] of edges) next.set(key(a, b), [c2, d]);
    const start = [...next.keys()][0];
    const loop = [];
    let cur = start;
    for (let i = 0; i <= next.size; i++) {
      const [x, z] = cur.split(',').map(Number);
      loop.push({ x, z });
      cur = key(...next.get(cur));
      if (cur === start) break;
    }
    // kollineare Punkte entfernen
    const poly = [];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[(i - 1 + loop.length) % loop.length], b = loop[i], c = loop[(i + 1) % loop.length];
      if ((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x) !== 0) poly.push(b);
    }
    if (poly.length < 6) continue;
    // ungleiche Blockgrößen + leichtes Verziehen → keine perfekte Schachbrettstadt
    const colW = [], rowH = [];
    for (let i = 0; i <= W; i++) colW.push(rand(rng, 0.75, 1.3));
    for (let i = 0; i <= Hh; i++) rowH.push(rand(rng, 0.75, 1.3));
    const X = i => colW.slice(0, i).reduce((a, b) => a + b, 0), Z = i => rowH.slice(0, i).reduce((a, b) => a + b, 0);
    const rot = rng() * TAU, skew = rand(rng, -0.18, 0.18);
    return poly.map(p => {
      const x = X(p.x) + Z(p.z) * skew, z = Z(p.z);
      return { x: x * Math.cos(rot) - z * Math.sin(rot), z: x * Math.sin(rot) + z * Math.cos(rot) };
    });
  }
  return null;
}

/** Ecken ausrunden: Geraden + Kreisbögen mit eigenem Radius je Ecke. Punkte alle ~6 m. */
function filletPath(rng, poly, difficulty, minR) {
  const n = poly.length;
  const corners = [];
  for (let i = 0; i < n; i++) {
    const A = poly[(i - 1 + n) % n], B = poly[i], C = poly[(i + 1) % n];
    const l1 = dist(A, B), l2 = dist(B, C);
    const u1 = { x: (A.x - B.x) / l1, z: (A.z - B.z) / l1 }, u2 = { x: (C.x - B.x) / l2, z: (C.z - B.z) / l2 };
    const phi = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.z * u2.z)));   // Innenwinkel
    const turn = Math.PI - phi;
    // Radius nach Kurvencharakter: flache Ecke = schneller Bogen, Haarnadel = eng
    const tight = [0.25, 0.45, 0.6, 0.7][difficulty] ?? 0.5;
    let r;
    if (turn < 0.6) r = rand(rng, 110, 220);
    else if (turn > 2.0) r = minR * rand(rng, 1.05, 1.35);
    else r = rng() < tight ? minR * rand(rng, 1.1, 1.7) : rand(rng, minR * 1.8, minR * 3.6);
    corners.push({ B, u1, u2, phi, r, l1, l2 });
  }
  // Tangentenlängen begrenzen (zwischen zwei Ecken bleibt immer ein Stück Gerade)
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < n; i++) {
      const c = corners[i], d = corners[(i + 1) % n];
      const L = c.l2;
      const tc = c.r / Math.tan(c.phi / 2), td = d.r / Math.tan(d.phi / 2);
      if (tc + td > L * 0.88) {
        const f = (L * 0.88) / (tc + td);
        c.r *= f; d.r *= f;
      }
    }
  }
  if (corners.some(c => c.r < minR * 0.9)) return null;
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = corners[i];
    const t = c.r / Math.tan(c.phi / 2);
    const T1 = { x: c.B.x + c.u1.x * t, z: c.B.z + c.u1.z * t }, T2 = { x: c.B.x + c.u2.x * t, z: c.B.z + c.u2.z * t };
    const bx = c.u1.x + c.u2.x, bz = c.u1.z + c.u2.z, bl = Math.hypot(bx, bz) || 1;
    const h = c.r / Math.sin(c.phi / 2);
    const O = { x: c.B.x + (bx / bl) * h, z: c.B.z + (bz / bl) * h };
    let a0 = Math.atan2(T1.z - O.z, T1.x - O.x), a1 = Math.atan2(T2.z - O.z, T2.x - O.x);
    let da = a1 - a0;
    while (da > Math.PI) da -= TAU;
    while (da < -Math.PI) da += TAU;
    const steps = Math.max(2, Math.ceil(Math.abs(da) * c.r / 6));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + da * (k / steps);
      out.push({ x: O.x + Math.cos(a) * c.r, z: O.z + Math.sin(a) * c.r, arc: true });
    }
    // Gerade bis zur nächsten Ecke
    const d = corners[(i + 1) % n];
    const tn = d.r / Math.tan(d.phi / 2);
    const N1 = { x: d.B.x + d.u1.x * tn, z: d.B.z + d.u1.z * tn };
    const len = dist(T2, N1);
    const m = Math.floor(len / 6);
    for (let k = 1; k < m; k++) out.push({ x: T2.x + (N1.x - T2.x) * (k / m), z: T2.z + (N1.z - T2.z) * (k / m), arc: false, straight: len });
  }
  return out;
}

/** Schikanen auf langen Geraden: seitlicher S-Versatz (links–rechts) mit weichem Fenster. */
function addChicanes(rng, pts, difficulty) {
  const n = pts.length;
  const out = pts.map(p => ({ x: p.x, z: p.z }));
  const chance = [0, 0.35, 0.55, 0.7][difficulty];
  const A = [0, 5, 6.5, 7.5][difficulty];
  const minStraight = [999, 220, 170, 150][difficulty];
  let i = 0, placed = 0;
  while (i < n && placed < 2) {
    if (pts[i].straight > minStraight && !pts[i].arc) {
      let j = i;
      while (j < n && !pts[j].arc) j++;
      const run = j - i;
      if (rng() < chance && run > 26) {
        const len = Math.min(run - 10, 24);            // ≈ 6 m je Punkt → ~140 m Schikane
        const s0 = i + Math.floor((run - len) / 2);
        const dir = rng() < 0.5 ? 1 : -1;
        for (let k = 0; k <= len; k++) {
          const u = k / len;
          const lat = dir * A * Math.sin(TAU * u) * Math.sin(Math.PI * u) ** 2;
          const a = pts[(s0 + k - 1 + n) % n], b = pts[(s0 + k + 1) % n];
          const tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1;
          out[(s0 + k) % n].x += (-tz / tl) * lat;
          out[(s0 + k) % n].z += (tx / tl) * lat;
        }
        placed++;
      }
      i = j;
    } else i++;
  }
  return out;
}
