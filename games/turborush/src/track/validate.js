/**
 * validate.js – Validierung & Repair für Polyline-Strecken.
 *
 * Kontrollen:
 *   1. Self-Intersection (Segment-Segment-Schnitt).
 *   2. Mindestabstand nicht-benachbarter Punkte (verhindert „Knäuel").
 *   3. Mindest-Kurvenradius (Winkel zwischen aufeinander folgenden
 *      Segmenten begrenzt → keine spitzen Zacken).
 *
 * Garantie: nach `validateAndRepair(...)` ist die Punktliste schnittfrei
 * UND ohne extrem spitze Knicke ODER der Oval-Fallback wurde gewählt.
 */

import {
  segmentsIntersect, vDistSq, wrapIndex,
} from '../core/math.js';

/**
 * Liefert den signed Winkel zwischen Eingangs- und Ausgangsrichtung an
 * Punkt p (in Radiant; 0 = gerade, π = vollständige Umkehr).
 */
function bendAngle(prev, p, next) {
  const ax = p.x - prev.x, az = p.z - prev.z;
  const bx = next.x - p.x, bz = next.z - p.z;
  const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
  if (la < 1e-9 || lb < 1e-9) return 0;
  let c = (ax * bx + az * bz) / (la * lb);
  if (c < -1) c = -1; else if (c > 1) c = 1;
  return Math.acos(c);
}

/**
 * checkSelfIntersection – Self-Intersection + Mindestabstand.
 */
export function checkSelfIntersection(pts, minSpacing) {
  const n = pts.length;
  if (n < 4) return { ok: false, reason: 'too-few-points' };

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[wrapIndex(i + 1, n)];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[wrapIndex(j + 1, n)];
      if (segmentsIntersect(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z)) {
        return { ok: false, reason: 'segment-cross', i, j };
      }
    }
  }
  const minSq = minSpacing * minSpacing;
  // Cyclic-Exclusion: ignoriere Paare, die in Index-Abstand näher als K
  // sind. K skaliert mit n: kleinere Strecken haben kleinere K, größere
  // Strecken haben mehr. Verhindert false-positives bei dichter
  // Sampling-Polyline am Start- und Endbereich (z. B. wenn Start-Gerade
  // mehrere Anker dicht gepackt hat).
  const K = Math.max(6, Math.round(n * 0.18));
  for (let i = 0; i < n; i++) {
    for (let j = i + K; j < n; j++) {
      const cyclicDist = Math.min(j - i, n - (j - i));
      if (cyclicDist < K) continue;
      if (vDistSq(pts[i], pts[j]) < minSq) {
        return { ok: false, reason: 'too-close', i, j };
      }
    }
  }
  return { ok: true };
}

/**
 * checkMinRadius – findet die spitzeste Stelle. Liefert ihren Index und
 * den Knick-Winkel (in rad). Akzeptanz: bendAngle < maxBend.
 */
export function checkMaxBend(pts, maxBend) {
  let worstIdx = -1, worst = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[wrapIndex(i - 1, n)];
    const next = pts[wrapIndex(i + 1, n)];
    const b = bendAngle(prev, pts[i], next);
    if (b > worst) { worst = b; worstIdx = i; }
  }
  return { ok: worst <= maxBend, worst, idx: worstIdx };
}

/**
 * generateOvalFallback – garantiert schnittfreie Strecke. Wird genutzt,
 * wenn auch nach Repair-Versuchen keine Stabilität erreicht wird.
 */
export function generateOvalFallback(count, baseRadius, stretchX = 1.4, stretchZ = 0.75) {
  const c = Math.max(16, count);
  const pts = new Array(c);
  for (let i = 0; i < c; i++) {
    const a = (i / c) * Math.PI * 2;
    pts[i] = {
      x: Math.cos(a) * baseRadius * stretchX,
      z: Math.sin(a) * baseRadius * stretchZ,
    };
  }
  return pts;
}

/**
 * validateAndRepair – nimmt eine Punktliste und versucht, sie zu retten.
 *
 * 1) Wenn schon OK → unverändert zurück.
 * 2) Sonst Smoothing-Loop (Laplace) – jeder Pass glättet Knicke und löst
 *    enge Schnitte. Maximal `maxIter` Iterationen.
 * 3) Falls auch das nicht reicht: Oval-Fallback.
 *
 * Liefert {points, repaired, fellBack, attempts, worstBend, fellBackReason}.
 */
export function validateAndRepair(pts, settings, opts = {}) {
  const minSpacing = (settings.roadWidth || 18) * (settings.minPointSpacing || 1.5);
  const maxBend    = Math.PI - 0.35;  // sehr spitz: nahe 180° Knick verboten
  const k          = settings.smoothingStrength ?? 0.16;
  const maxIter    = opts.maxIter || 40;       // mehr Glättungs-Iterationen

  let current = pts.map(p => ({ x: p.x, z: p.z }));
  let attempts = 0;
  let lastBend = checkMaxBend(current, maxBend);

  let intersection = checkSelfIntersection(current, minSpacing);
  if (intersection.ok && lastBend.ok) {
    return { points: current, repaired: false, fellBack: false, attempts: 0, worstBend: lastBend.worst };
  }

  let repaired = false;
  while (attempts < maxIter) {
    attempts++;
    // Glättungsfaktor steigt im Verlauf, damit hartnäckige Schnitte
    // doch noch aufgelöst werden bevor wir auf Oval fallen müssen.
    const kThis = k * (1 + Math.min(2, attempts / 10) * 0.5);
    current = smoothRing(current, Math.min(0.45, kThis));

    intersection = checkSelfIntersection(current, minSpacing);
    lastBend = checkMaxBend(current, maxBend);

    if (intersection.ok && lastBend.ok) {
      repaired = true;
      return { points: current, repaired, fellBack: false, attempts, worstBend: lastBend.worst };
    }
  }

  // Fallback
  const baseRadius = settings.baseRadius
    || ((settings.minCornerRadius + settings.maxCornerRadius) * 0.6)
    || 140;
  return {
    points: generateOvalFallback(Math.max(24, current.length), baseRadius, 1.4, 0.75),
    repaired: false,
    fellBack: true,
    fellBackReason: intersection.ok ? 'sharp-bend' : intersection.reason,
    attempts,
    worstBend: lastBend.worst,
  };
}

/**
 * smoothRing – Laplace-Smoothing pro Punkt mit Faktor k (zyklisch).
 */
function smoothRing(pts, k) {
  const n = pts.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[wrapIndex(i - 1, n)];
    const b = pts[i];
    const c = pts[wrapIndex(i + 1, n)];
    const mx = (a.x + c.x) * 0.5;
    const mz = (a.z + c.z) * 0.5;
    out[i] = {
      x: b.x + (mx - b.x) * k,
      z: b.z + (mz - b.z) * k,
    };
  }
  return out;
}
