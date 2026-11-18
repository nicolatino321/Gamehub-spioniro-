/**
 * util.js – kleine, reine Hilfsfunktionen (kein THREE, Node-testbar).
 * Zufall kommt ausschließlich aus dem deterministischen Mulberry32-Generator
 * des Original-Turbo-Rush (read-only importiert), damit alle Mehrspieler-
 * Clients aus demselben Seed exakt dieselbe Strecke bauen.
 */
export { mulberry32, namespaced, toSeed, fnv1a, randomSeed } from '../../../turborush/src/core/rng.js';

export const TAU = Math.PI * 2;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const smoothstep = (e0, e1, x) => smooth((x - e0) / (e1 - e0));
export const sign = v => (v < 0 ? -1 : 1);

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
export function lerpAngle(a, b, t) { return a + wrapAngle(b - a) * t; }

/** Abstand zweier Bogenlängen auf einem geschlossenen Kurs (vorzeichenbehaftet, b relativ zu a). */
export function arcDelta(a, b, total) {
  let d = b - a;
  if (d > total / 2) d -= total;
  if (d < -total / 2) d += total;
  return d;
}
export const wrapS = (s, total) => ((s % total) + total) % total;

export const rand = (rng, a, b) => a + (b - a) * rng();
export const randInt = (rng, a, b) => Math.floor(a + rng() * (b - a + 1));
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

/** Gewichtete Auswahl aus {key: gewicht}. */
export function weighted(rng, weights) {
  let sum = 0;
  for (const k in weights) sum += Math.max(0, weights[k]);
  let r = rng() * sum;
  for (const k in weights) {
    r -= Math.max(0, weights[k]);
    if (r <= 0) return k;
  }
  return Object.keys(weights)[0];
}

/** Seeded 2D-Gradient-Noise (Perlin-artig), Werte etwa in [-1,1]. */
export function makeNoise2D(rng) {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const GX = [1, -1, 1, -1, 1, -1, 0, 0], GZ = [1, 1, -1, -1, 0, 0, 1, -1];
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  function grad(h, x, z) { const g = h & 7; return GX[g] * x + GZ[g] * z; }
  return function noise(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z);
    const xf = x - xi, zf = z - zi;
    const X = xi & 255, Z = zi & 255;
    const u = fade(xf), v = fade(zf);
    const aa = perm[perm[X] + Z], ab = perm[perm[X] + Z + 1];
    const ba = perm[perm[X + 1] + Z], bb = perm[perm[X + 1] + Z + 1];
    const x1 = lerp(grad(aa, xf, zf), grad(ba, xf - 1, zf), u);
    const x2 = lerp(grad(ab, xf, zf - 1), grad(bb, xf - 1, zf - 1), u);
    return lerp(x1, x2, v) * 1.4;
  };
}

export function fbm(noise, x, z, octaves = 4, lac = 2.03, gain = 0.5) {
  let a = 1, f = 1, s = 0, n = 0;
  for (let i = 0; i < octaves; i++) {
    s += a * noise(x * f, z * f);
    n += a; a *= gain; f *= lac;
  }
  return s / n;
}

/** Stabile 32-bit-Signatur über Zahlenlisten (FNV-artig). */
export function hashNumbers(values, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (const value of values) {
    let v = Math.round(value) | 0;
    for (let i = 0; i < 4; i++) {
      h ^= v & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      v >>= 8;
    }
  }
  return h >>> 0;
}
