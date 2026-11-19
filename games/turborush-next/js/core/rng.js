/**
 * rng.js – Deterministic pseudo-random number generators.
 *
 * Wir verwenden Mulberry32: 32-bit Integer State, sehr schnell, brauchbare
 * statistische Eigenschaften für Spiel-Zwecke. Gleicher Seed → exakt gleiche
 * Sequenz auf allen Browsern (rein integer-arithmetisch, kein Math.random).
 *
 * Konvention: Niemals Math.random() in track-/multiplayer-relevantem Code.
 * Stattdessen über `namespaced(seed, label)` Sub-Streams erzeugen, damit
 * z. B. Dekoration die Topologie nicht verschiebt.
 */

/**
 * Stellt sicher, dass aus dem Eingabewert ein gültiger uint32-Seed wird.
 * 0 ist als Seed problematisch (Mulberry32 produziert dann immer 0), daher
 * Fallback auf einen festen Wert.
 */
export function toSeed(value) {
  let n = (value >>> 0);
  if (n === 0) n = 99991;
  return n;
}

/**
 * Mulberry32 – kleiner, schneller PRNG mit uint32-State.
 * Liefert eine Funktion, die bei jedem Aufruf einen Float in [0,1) zurückgibt.
 */
export function mulberry32(seed) {
  let state = toSeed(seed);
  return function next() {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * FNV-1a Hash über einen String → uint32.
 * Wird genutzt um Labels in eine reproduzierbare Zahl zu wandeln, damit aus
 * (seed, label) ein neuer Sub-Stream-Seed erzeugt werden kann.
 */
export function fnv1a(str) {
  let h = 0x811C9DC5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * namespaced(seed, label) – erzeugt einen reproduzierbaren PRNG, dessen Stream
 * sowohl vom Seed als auch vom Label abhängt. Damit kann z. B.
 *   const trackRng = namespaced(seed, 'track');
 *   const decoRng  = namespaced(seed, 'decoration');
 * unabhängig laufen, ohne dass Änderungen an `decoRng` die Track-Topologie
 * verschieben.
 */
export function namespaced(seed, label) {
  const labelHash = fnv1a(String(label || ''));
  const mixed = toSeed((toSeed(seed) ^ labelHash) >>> 0);
  return mulberry32(mixed);
}

/**
 * Hilfsfunktionen, die auf einer rng-Funktion arbeiten.
 * Diese bewusst klein halten – komplexere Verteilungen gehören in
 * spezifische Module (z. B. track/controlPoints).
 */
export function randRange(rng, min, max) {
  return min + (max - min) * rng();
}

export function randInt(rng, minInclusive, maxInclusive) {
  return Math.floor(minInclusive + rng() * (maxInclusive - minInclusive + 1));
}

export function pick(rng, array) {
  if (!array || array.length === 0) return undefined;
  return array[Math.floor(rng() * array.length)];
}

/**
 * randomSeed() – erzeugt einen 32-bit Seed über crypto.getRandomValues, falls
 * verfügbar, sonst per Date.now+Math.random. Nur an Stellen verwenden, an
 * denen NEU gewürfelt wird (z. B. „Host startet Rennen"), nie innerhalb der
 * Track-Generierung.
 */
export function randomSeed() {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return toSeed(buf[0]);
  }
  return toSeed((Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0);
}
