/**
 * ghost.js – Bestzeit-Geister: Aufzeichnung, Wiedergabe, lokale Speicherung.
 *
 * Aufzeichnung mit 15 Hz (x, y, z, yaw, vF), gerundet; Wiedergabe interpoliert
 * linear. Gespeichert wird je Strecke (Seed + Einstellungen) die persönliche
 * Bestzeit mit Zwischenzeiten und Geist; höchstens MAX_TRACKS Strecken
 * (älteste fliegt raus).
 */
const RATE = 15;
const KEY = 'trnextPB:';
const INDEX = 'trnextPBIndex';
const MAX_TRACKS = 12;

export function trackKey(seed, cfg) {
  return [seed >>> 0, cfg.difficulty, cfg.length, cfg.layout || 'auto', cfg.biome || 'auto'].join(':');
}

export function createRecorder() {
  const data = [];
  let acc = 0, t = 0;
  return {
    /** Pro Physikschritt aufrufen (nach dem Start). */
    push(dt, v) {
      t += dt; acc += dt;
      if (acc < 1 / RATE && data.length) return;
      acc = 0;
      data.push(+t.toFixed(3), +v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2), +v.yaw.toFixed(3), +v.vF.toFixed(1));
    },
    finish(time) { return { rate: RATE, data: data.slice(), time }; },
  };
}

/** Wiedergabe: sample(t) → {x,y,z,yaw,vF} oder null nach dem Ende. */
export function createPlayer(ghost) {
  const d = ghost && ghost.data;
  if (!d || d.length < 12) return null;
  const N = d.length / 6;
  let i = 0;
  const out = { x: 0, y: 0, z: 0, yaw: 0, vF: 0, done: false };
  return {
    time: ghost.time,
    sample(t) {
      if (t <= d[0]) i = 0;
      while (i < N - 2 && d[(i + 1) * 6] <= t) i++;
      while (i > 0 && d[i * 6] > t) i--;
      const a = i * 6, b = Math.min(N - 1, i + 1) * 6;
      const span = d[b] - d[a];
      const u = span > 0 ? Math.max(0, Math.min(1, (t - d[a]) / span)) : 0;
      out.x = d[a + 1] + (d[b + 1] - d[a + 1]) * u;
      out.y = d[a + 2] + (d[b + 2] - d[a + 2]) * u;
      out.z = d[a + 3] + (d[b + 3] - d[a + 3]) * u;
      let dy = d[b + 4] - d[a + 4];
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      out.yaw = d[a + 4] + dy * u;
      out.vF = d[a + 5] + (d[b + 5] - d[a + 5]) * u;
      out.done = t > d[(N - 1) * 6];
      return out;
    },
  };
}

function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } }

/** Persönliche Bestzeit einer Strecke: { time, splits:[…], ghost } oder null. */
export function loadBest(key) { return lsGet(KEY + key); }

/** Speichert, wenn schneller. Gibt true zurück, wenn es eine neue Bestzeit ist. */
export function saveBest(key, time, splits, ghost) {
  const old = loadBest(key);
  if (old && old.time <= time) return false;
  const index = (lsGet(INDEX) || []).filter(k => k !== key);
  index.push(key);
  while (index.length > MAX_TRACKS) { const drop = index.shift(); try { localStorage.removeItem(KEY + drop); } catch (_) {} }
  lsSet(INDEX, index);
  if (!lsSet(KEY + key, { time, splits, ghost, at: Date.now() })) lsSet(KEY + key, { time, splits, ghost: null, at: Date.now() });
  return true;
}
