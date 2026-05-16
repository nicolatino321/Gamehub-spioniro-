/**
 * math.js – Engine-agnostische 2D-Mathe-Helpers.
 *
 * Das Track-System rechnet in der XZ-Ebene (Three.js-Konvention für „flach
 * auf dem Boden"). Wir kapseln Vector-Ops hier als reine Objekte
 * `{x, z}`, damit der NodeGraph ohne Three.js gebaut, getestet und
 * serialisiert werden kann.
 */

export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function lerpAngle(a, b, t) {
  let d = ((b - a) % TAU + TAU) % TAU;
  if (d > Math.PI) d -= TAU;
  return a + d * t;
}

export function v(x, z) { return { x, z }; }
export function vAdd(a, b) { return { x: a.x + b.x, z: a.z + b.z }; }
export function vSub(a, b) { return { x: a.x - b.x, z: a.z - b.z }; }
export function vScale(a, k) { return { x: a.x * k, z: a.z * k }; }
export function vLen(a) { return Math.hypot(a.x, a.z); }
export function vLenSq(a) { return a.x * a.x + a.z * a.z; }
export function vDist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
export function vDistSq(a, b) { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; }

export function vNormalize(a) {
  const len = Math.hypot(a.x, a.z);
  if (len < 1e-9) return { x: 0, z: 0 };
  return { x: a.x / len, z: a.z / len };
}

/** 90° im Uhrzeigersinn (XZ-Ebene): right von tangent (x,z) → (z, -x). */
export function vPerpRight(a) {
  return { x: a.z, z: -a.x };
}

/** Punkt-zu-Segment-Distanz im 2D-XZ; gibt {distSq, t, cx, cz} zurück. */
export function pointSegmentDistSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) {
    const ex = px - ax, ez = pz - az;
    return { distSq: ex * ex + ez * ez, t: 0, cx: ax, cz: az };
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  const ex = px - cx, ez = pz - cz;
  return { distSq: ex * ex + ez * ez, t, cx, cz };
}

/**
 * Segment-Segment-Schnitt (echte Überschneidung, Endpunkte ausgeschlossen).
 * Schneller als bisheriges Code in track.js v14 und nutzt explizite Epsilons.
 */
export function segmentsIntersect(ax, az, bx, bz, cx, cz, dx, dz, eps = 0.05) {
  const r1x = bx - ax, r1z = bz - az;
  const r2x = dx - cx, r2z = dz - cz;
  const cross = r1x * r2z - r1z * r2x;
  if (Math.abs(cross) < 1e-10) return false;
  const t = ((cx - ax) * r2z - (cz - az) * r2x) / cross;
  const u = ((cx - ax) * r1z - (cz - az) * r1x) / cross;
  return t > eps && t < 1 - eps && u > eps && u < 1 - eps;
}

/**
 * AABB einer Punktliste {x, z} → {min:{x,z}, max:{x,z}, center, size}.
 */
export function aabb(points) {
  let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
  for (const p of points) {
    if (p.x < mnx) mnx = p.x;
    if (p.x > mxx) mxx = p.x;
    if (p.z < mnz) mnz = p.z;
    if (p.z > mxz) mxz = p.z;
  }
  return {
    min: { x: mnx, z: mnz },
    max: { x: mxx, z: mxz },
    center: { x: (mnx + mxx) * 0.5, z: (mnz + mxz) * 0.5 },
    size:   { x: mxx - mnx, z: mxz - mnz },
  };
}

/** Wickelt einen Index zyklisch in [0,n). */
export function wrapIndex(i, n) {
  return ((i % n) + n) % n;
}

/** Wickelt einen Float zyklisch in [0, period). */
export function wrap(value, period) {
  return ((value % period) + period) % period;
}
