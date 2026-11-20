/**
 * rng.js – deterministische Zufallszahlen für Minigolf.
 *
 * Mulberry32 (reine Ganzzahl-Arithmetik) liefert auf allen Browsern exakt
 * dieselbe Folge. Bahn-relevanter Code nutzt NIE Math.random(), sondern
 * benannte Teilströme (`namespaced(seed, 'layout')`), damit z. B. die
 * Dekoration die Streckenform nicht verschiebt.
 */
export function toSeed(value) {
  let n = (value >>> 0);
  if (n === 0) n = 99991;
  return n;
}

export function mulberry32(seed) {
  let state = toSeed(seed);
  return function next() {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fnv1a(str) {
  let h = 0x811C9DC5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Teilstrom aus Seed + Bezeichnung. */
export function namespaced(seed, label) {
  return mulberry32(toSeed((toSeed(seed) ^ fnv1a(String(label || ''))) >>> 0));
}

/** Leitet aus einem Seed und einer Zahl einen neuen Seed ab (z. B. Bahn i eines Matches). */
export function deriveSeed(seed, n, label = '') {
  const r = namespaced((toSeed(seed) + Math.imul(n + 1, 0x9E3779B1)) >>> 0, 'derive' + label);
  return toSeed(Math.floor(r() * 4294967296));
}

export const range = (rng, a, b) => a + (b - a) * rng();
export const irange = (rng, a, b) => Math.floor(a + rng() * (b - a + 1));
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
export const chance = (rng, p) => rng() < p;
export function weighted(rng, entries) {
  // entries: [[value, weight], …]
  let sum = 0;
  for (const e of entries) sum += Math.max(0, e[1]);
  if (sum <= 0) return entries[0] && entries[0][0];
  let x = rng() * sum;
  for (const e of entries) { x -= Math.max(0, e[1]); if (x < 0) return e[0]; }
  return entries[entries.length - 1][0];
}
export function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

/** Neuer Seed für „neu würfeln“ – nur außerhalb der Generierung verwenden. */
export function randomSeed() {
  const c = globalThis.crypto;
  if (c && c.getRandomValues) { const b = new Uint32Array(1); c.getRandomValues(b); return toSeed(b[0]); }
  return toSeed((Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0);
}
