/**
 * dmath.js – plattformunabhängige Winkelfunktionen.
 *
 * Math.sin/Math.cos dürfen sich je nach JS-Engine im letzten Bit unterscheiden.
 * Für Bahngenerierung, Validierung und bewegliche Hindernisse brauchen alle
 * Mitspieler aber bitgleiche Ergebnisse. Darum: nur +, −, ×, ÷ und Math.floor/
 * Math.sqrt (beide laut IEEE 754 exakt gerundet).
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;

const S3 = -1 / 6, S5 = 1 / 120, S7 = -1 / 5040, S9 = 1 / 362880, S11 = -1 / 39916800, S13 = 1 / 6227020800, S15 = -1 / 1307674368000;

export function dsin(x) {
  const k = Math.floor(x / TAU + 0.5);
  x = x - k * TAU;
  if (x > HALF_PI) x = PI - x; else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  return x * (1 + x2 * (S3 + x2 * (S5 + x2 * (S7 + x2 * (S9 + x2 * (S11 + x2 * (S13 + x2 * S15)))))));
}
export function dcos(x) { return dsin(x + HALF_PI); }

/** atan für |z| ≤ 1 (Reduktion über tan(π/12)). */
const T12 = 0.2679491924311227, SQ3 = 1.7320508075688772;
function atanSmall(z) {
  let off = 0;
  if (z > T12) { z = (z * SQ3 - 1) / (z + SQ3); off = PI / 6; }
  const z2 = z * z;
  return off + z * (1 + z2 * (-1 / 3 + z2 * (1 / 5 + z2 * (-1 / 7 + z2 * (1 / 9 + z2 * (-1 / 11 + z2 * (1 / 13 + z2 * (-1 / 15))))))));
}
export function datan(z) {
  if (z < 0) return -datan(-z);
  if (z > 1) return HALF_PI - atanSmall(1 / z);
  return atanSmall(z);
}
export function datan2(y, x) {
  if (x === 0 && y === 0) return 0;
  if (Math.abs(x) >= Math.abs(y)) {
    const a = datan(y / x);
    if (x > 0) return a;
    return y >= 0 ? a + PI : a - PI;
  }
  const a = HALF_PI - datan(x / y);
  return y > 0 ? a : a - PI;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const len2 = (x, z) => Math.sqrt(x * x + z * z);
