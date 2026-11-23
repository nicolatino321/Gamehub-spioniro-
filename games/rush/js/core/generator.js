/**
 * generator.js – endlose, prozedurale Strecke für Spioniro Rush.
 *
 * Die Strecke besteht aus „Mustern“ (Hindernisfolgen mit einer Idee: Slalom, Hürdenlauf, Wagenhof,
 * Gegenzug, Dächerweg, Schwebeplattformen …), getrennt durch kurze Verschnaufpausen. Abstände sind in
 * SEKUNDEN geplant und werden mit dem aktuellen Tempo in Meter umgerechnet – so bleibt die Reaktionszeit
 * auch bei hohem Tempo fair. Jedes Muster wird vor dem Einbau mit validate.js (echte Physik) geprüft:
 * lösbar von jeder Startspur aus, sonst wird neu gewürfelt (zuletzt eine sichere Ersatzfolge).
 * Der vom Löser gefundene Weg wird zur Münzspur – Münzen zeigen also immer einen machbaren Weg.
 *
 * Ergebnis (wächst mit ensure(d), alte Einträge werden mit prune(d) verworfen):
 *   obs     Hindernisse (Logik, siehe sim.js) + Darstellung: o.skin, o.v (Variante), o.k (Gegenverkehr)
 *   coins   { d, x, y, taken }
 *   items   { d, x, y, type: Power-up-ID | 'box', taken }
 *   worldAt(d) → { id, idx, from, to } · transitions: Übergänge zwischen den Welten
 */
import { namespaced, pick, chance, weighted, shuffle, range, irange } from '../../../minigolf/js/core/rng.js';
import {
  MODES, speedAt, laneX, WORLD_LEN, TRANS_HALF, WORLD_IDS, VIEW_AHEAD, POWER_MIN_GAP,
} from './const.js';
import { makeTrack, createPlayer } from './sim.js';
import { solvable, findPath, DEC } from './validate.js';

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;

/* ── Hindernis-Bausteine ─────────────────────────────────────────────────────────── */
let NEXT_ID = 1;
// Variante (Aussehen) hängt nur von der Position ab → gleicher Seed = gleiche Modelle
const mk = (o) => { o.id = NEXT_ID++; o.v = Math.abs(Math.floor(o.d0 * 7.31 + o.lane * 3)) % 7; return o; };
const q2 = x => Math.round(x * 2) / 2;            // Längen auf 0,5 m → Modelle lassen sich zwischenspeichern
export const OB = {
  low: (l, d, skin = 'low') => mk({ kind: 'low', lane: l, d0: d, d1: d + 0.7, y0: 0, y1: 0.9, top: null, skin }),
  // Balken: drunter durchrutschen (Unterkante 1,05 m) ODER obendrauf springen/landen (Oberkante 1,4 m) – wie bei Subway-Surfers-artigen Läufern.
  // Die Bahnschranke (skin 'gate') bleibt dagegen bis oben hin zu.
  high: (l, d, skin = 'high') => mk({ kind: 'high', lane: l, d0: d, d1: d + 0.6, y0: 1.05, y1: skin === 'gate' ? 3.2 : 1.4, top: skin === 'gate' ? null : 1.4, skin }),
  block: (l, d, skin = 'block') => mk({ kind: 'block', lane: l, d0: d, d1: d + 1.9, y0: 0, y1: 2.4, top: 2.4, skin }),
  car: (l, d, skin = 'car') => mk({ kind: 'block', lane: l, d0: d, d1: d + 3.8, y0: 0, y1: 2.2, top: 2.2, skin }),
  wagon: (l, d, len, skin = 'wagon') => mk({ kind: 'wagon', lane: l, d0: d, d1: d + q2(len), L: q2(len), y0: 0, y1: 3.0, top: 3.0, skin }),
  ramp: (l, d1, len = 7.5, skin = 'ramp') => mk({ kind: 'ramp', lane: l, d0: d1 - len, d1, h: 3.0, skin }),
  gap: (l, d, len = 2.6, skin = 'gap') => mk({ kind: 'gap', lane: l, d0: d, d1: d + len, skin }),
  /** Gegenzug: trifft den Spieler bei Distanz M, sichtbare Länge L, Geschwindigkeitsverhältnis k. */
  train: (l, M, L, k, skin = 'train') => mk({ kind: 'train', lane: l, d0: M, d1: M + q2(L) / (1 + k), y0: 0, y1: 3.1, top: 3.1, k, L: q2(L), skin }),
  /** Rollendes Hindernis (Baumstamm, Steppenläufer, Schneeball): niedrig, kommt entgegen. */
  roller: (l, M, k, skin = 'roller') => mk({ kind: 'low', lane: l, d0: M, d1: M + 0.9 / (1 + k), y0: 0, y1: 0.95, top: null, k, L: 0.9, skin }),
};

/* ── Welten ──────────────────────────────────────────────────────────────────────── */
function worldPlan(seed) {
  const rng = namespaced(seed, 'worlds');
  // Die ersten fünf Welten sind alle verschieden (Stadt zuerst), danach gemischte Runden ohne direkte Wiederholung
  const seq = ['city', ...shuffle(rng, WORLD_IDS.filter(w => w !== 'city'))];
  let last = seq[seq.length - 1];
  for (let round = 0; round < 40; round++) {
    let p = shuffle(rng, WORLD_IDS);
    if (p[0] === last) p = [...p.slice(1), p[0]];
    seq.push(...p); last = p[p.length - 1];
  }
  return seq;
}

/* Vorlieben je Welt (Muster-Gewichte) */
const LIKES = {
  city: { trains: 1.5, wagons: 1.4, gate: 1.3, shifter: 1.2, gaps: 0.4, rollers: 0.3, platforms: 0.6, rooftop: 1.2 },
  tropic: { trains: 0.7, wagons: 1, gate: 0.6, shifter: 0.6, gaps: 1.5, rollers: 1.5, platforms: 1.3, rooftop: 0.9 },
  snow: { trains: 1.3, wagons: 1, gate: 0.9, shifter: 0.5, gaps: 1.2, rollers: 1.4, platforms: 0.8, rooftop: 1 },
  neon: { trains: 1.2, wagons: 1, gate: 1.3, shifter: 1.5, gaps: 0.9, rollers: 0.5, platforms: 1.6, rooftop: 1.1 },
  desert: { trains: 1.2, wagons: 1.2, gate: 0.8, shifter: 0.9, gaps: 1.3, rollers: 1.5, platforms: 0.9, rooftop: 1 },
};

/* ── Muster ─────────────────────────────────────────────────────────────────────── */
// Jede Funktion: (c) → { len (m), obs: [...], prefer?: Spur der Münzspur, coins?: false, bonus?: true }
// c: { d, v, diff, rng, world, free(l, a, b) → Spur l in [a, b] frei (Reservierungen beachten) }
const ROWKINDS = ['low', 'high', 'block'];
function rowOf(c, d, opts = {}) {
  // Eine Reihe: mindestens eine Spur ohne Block; Mischungen aus niedrig/hoch/Block
  const r = c.rng, out = [];
  const t = weighted(r, [['oneFree', 3], ['jumpAll', 0.9], ['slideAll', 0.9], ['mixed', 2 + c.diff * 2], ['single', 2.2 - c.diff]]);
  const lanes = [0, 1, 2];
  if (t === 'single') {
    const l = pick(r, lanes);
    out.push(OB[pick(r, ROWKINDS)](l, d));
  } else if (t === 'oneFree') {
    const free = opts.free != null ? opts.free : pick(r, lanes);
    for (const l of lanes) if (l !== free) out.push(chance(r, 0.75) ? OB.block(l, d) : OB[pick(r, ['low', 'high'])](l, d));
  } else if (t === 'jumpAll') {
    for (const l of lanes) out.push(OB.low(l, d));
  } else if (t === 'slideAll') {
    for (const l of lanes) out.push(OB.high(l, d));
  } else {
    const kinds = shuffle(r, ['low', 'high', chance(r, 0.5) ? 'block' : pick(r, ['low', 'high'])]);
    lanes.forEach((l, i) => out.push(OB[kinds[i]](l, d)));
  }
  return out;
}

const PATTERNS = {
  single(c) {
    return { len: 4, obs: rowOf(c, c.d + 1) };
  },
  rows(c) {
    const n = irange(c.rng, 2, 2 + Math.round(c.diff * 2.4));
    const g = lerp(1.3, 0.78, c.diff) * c.v;
    const obs = [];
    for (let i = 0; i < n; i++) obs.push(...rowOf(c, c.d + 1 + i * g));
    return { len: (n - 1) * g + 4, obs };
  },
  slalom(c) {
    const n = irange(c.rng, 3, 3 + Math.round(c.diff * 2));
    const g = lerp(1.15, 0.74, c.diff) * c.v;
    let free = irange(c.rng, 0, 2);
    const obs = [];
    for (let i = 0; i < n; i++) {
      for (let l = 0; l < 3; l++) if (l !== free) obs.push(i % 2 && chance(c.rng, 0.4) ? OB.car(l, c.d + 1 + i * g, 'car') : OB.block(l, c.d + 1 + i * g));
      free = free === 0 ? 1 : free === 2 ? 1 : pick(c.rng, [0, 2]);
    }
    return { len: (n - 1) * g + 6, obs };
  },
  hurdles(c) {
    const n = irange(c.rng, 2, 3 + Math.round(c.diff * 2));
    const g = lerp(1.05, 0.7, c.diff) * c.v;
    const obs = [];
    let k = chance(c.rng, 0.5);
    for (let i = 0; i < n; i++) {
      const d = c.d + 1 + i * g;
      for (let l = 0; l < 3; l++) obs.push(k ? OB.low(l, d, 'hurdle') : OB.high(l, d, 'bar'));
      if (chance(c.rng, 0.75)) k = !k;
    }
    return { len: (n - 1) * g + 4, obs };
  },
  wagons(c) {
    // Stehende Wagenreihen wie im Genre üblich: 1–2 Spuren nebeneinander, Rampe davor, Münzen auf dem Dach
    const r = c.rng, obs = [], coins = [];
    const lanes = shuffle(r, [0, 1, 2]).slice(0, chance(r, 0.4 + c.diff * 0.3) ? 2 : 1);
    const abreast = chance(r, 0.65);
    const base = c.d + range(r, 10, 16);
    let maxEnd = c.d;
    lanes.forEach((l, i) => {
      const d0 = abreast ? base + (i ? range(r, -0.5, 2) : 0) : base + (i ? range(r, 6, 16) : 0);
      const cars = irange(r, 1 + (c.diff > 0.3 ? 1 : 0), 3);
      let d = d0;
      const ramp = chance(r, 0.78);
      if (ramp) { obs.push(OB.ramp(l, d)); coins.push({ l, from: d - 7, to: d, ramp: true }); }
      for (let k = 0; k < cars; k++) { const L = q2(range(r, 11, 16)); obs.push(OB.wagon(l, d, L)); d += L; }
      if (ramp) coins.push({ l, from: d0 + 1.5, to: d - 1.5, y: 3.0 });
      maxEnd = Math.max(maxEnd, d);
    });
    // Freie Spur bekommt Bodenhindernisse (Balken zum Drunterrutschen/Draufspringen, niedrige Hürden)
    const freeL = [0, 1, 2].filter(l => !lanes.includes(l));
    for (const l of freeL) if (chance(r, 0.4 + c.diff * 0.5)) {
      const span = maxEnd - base;
      let nn = irange(r, 1, 2);
      if (span / (nn + 1) < 1.4 * c.v) nn = 1;          // zwei Hindernisse in einer eingeklemmten Spur brauchen Abstand für einen ganzen Sprung
      for (let i = 0; i < nn; i++) obs.push(OB[pick(r, ['low', 'high'])](l, base + 4 + span * (i + 1) / (nn + 1)));
    }
    return { len: maxEnd - c.d + 3, obs, coins, prefer: chance(r, 0.7) ? lanes[0] : null };
  },
  trains(c) {
    const r = c.rng, obs = [];
    const n = chance(r, 0.35 + c.diff * 0.4) ? 2 : 1;
    const lanes = shuffle(r, [0, 1, 2]).filter(l => c.free(l, c.d - 15, c.d + 60));
    if (!lanes.length) return null;
    let t = 0.4, end = c.d;
    for (let i = 0; i < Math.min(n, lanes.length); i++) {
      const l = lanes[i], M = c.d + 2 + t * c.v, L = range(r, 18, 30), k = range(r, 0.45, 0.7);
      const o = OB.train(l, M, L, k); obs.push(o);
      c.reserve(l, M - 15, M + k * VIEW_AHEAD / (1 + k) + L + 6);
      end = Math.max(end, o.d1);
      t += range(r, 1.0, 1.6) * (1.1 - c.diff * 0.25);
    }
    // Daneben vielleicht ein stehender Waggon
    const rest = [0, 1, 2].filter(l => !obs.some(o => o.lane === l));
    if (rest.length > 1 && chance(r, 0.45)) { const l = pick(r, rest); obs.push(OB.wagon(l, c.d + range(r, 4, 14), range(r, 12, 18))); end = Math.max(end, obs[obs.length - 1].d1); }
    return { len: end - c.d + 3, obs };
  },
  gaps(c) {
    const r = c.rng, obs = [];
    const n = irange(r, 1, 1 + Math.round(c.diff * 2));
    const g = lerp(1.25, 0.8, c.diff) * c.v;
    for (let i = 0; i < n; i++) {
      const d = c.d + 1 + i * g;
      const all = chance(r, 0.55);
      const keep = all ? -1 : irange(r, 0, 2);
      for (let l = 0; l < 3; l++) if (l !== keep) obs.push(OB.gap(l, d, range(r, 2.4, 3.2)));
      if (!all && chance(r, 0.5)) obs.push(OB[pick(r, ['low', 'high', 'block'])](keep, d + range(r, -1, 1)));
    }
    return { len: (n - 1) * g + 6, obs };
  },
  gate(c) {
    const r = c.rng, obs = [];
    const d = c.d + 2;
    for (let l = 0; l < 3; l++) obs.push(OB.high(l, d, 'gate'));
    obs[0].gateLead = true;
    if (chance(r, 0.5 + c.diff * 0.3)) obs.push(...rowOf(c, d + lerp(1.2, 0.8, c.diff) * c.v));
    return { len: 4 + lerp(1.2, 0.8, c.diff) * c.v + 3, obs };
  },
  shifter(c) {
    const r = c.rng, obs = [];
    const a = irange(r, 0, 2), b = a === 1 ? pick(r, [0, 2]) : 1;
    const M = c.d + 2 + 0.6 * c.v;
    if (!c.free(a, M - 4, M + 8) || !c.free(b, M - 4, M + 8)) return null;
    const o = OB.car(a, M, 'shiftcar'); o.lane = b; o.shift = { a, b, p0: M - 75, p1: M - 34 };
    obs.push(o);
    const other = [0, 1, 2].find(l => l !== a && l !== b);
    if (chance(r, 0.55)) obs.push(OB[pick(r, ['block', 'low', 'high'])](other, M + range(r, -2, 2)));
    return { len: M - c.d + 8, obs };
  },
  rooftop(c) {
    // Alternativer Weg: Rampe + lange Waggonkette oben voller Münzen, unten dichter Hindernis-Parcours
    const r = c.rng, obs = [];
    const l = irange(r, 0, 2);
    let d = c.d + 9;
    obs.push(OB.ramp(l, d));
    const cars = irange(r, 3, 4);
    for (let k = 0; k < cars; k++) { const L = q2(range(r, 12, 15)); obs.push(OB.wagon(l, d, L)); d += L; }
    const end = d;
    const g = lerp(1.15, 0.8, c.diff) * c.v;
    // Bodenweg bleibt begehbar: eine Bodenspur bekommt nur Sprung-/Rutsch-Hindernisse
    const ground = [0, 1, 2].filter(k => k !== l), safe = pick(r, ground);
    for (let x = c.d + 12; x < end - 4; x += g) {
      for (const k of ground) if (chance(r, 0.55)) obs.push(OB[pick(r, k === safe ? ['low', 'high'] : ['low', 'high', 'block'])](k, x + range(r, -1, 1)));
    }
    return { len: end - c.d + 3, obs, prefer: l, coins: [{ l, from: c.d + 10, to: end - 1.5, y: 3.0 }] };
  },
  rollers(c) {
    const r = c.rng, obs = [];
    const n = irange(r, 1, 2 + Math.round(c.diff));
    let t = 0.3, end = c.d;
    for (let i = 0; i < n; i++) {
      const lanes = [0, 1, 2].filter(l => c.free(l, c.d - 10, c.d + 80));
      if (!lanes.length) break;
      const l = pick(r, lanes), M = c.d + 2 + t * c.v, k = range(r, 0.25, 0.45);
      const o = OB.roller(l, M, k); obs.push(o);
      c.reserve(l, M - 10, M + k * VIEW_AHEAD / (1 + k) + 4);
      end = Math.max(end, o.d1);
      t += range(r, 0.8, 1.3);
    }
    if (!obs.length) return null;
    return { len: end - c.d + 4, obs };
  },
  platforms(c) {
    // Abgrund über alle Spuren, nur über Rampen + Plattformen zu überqueren
    const r = c.rng, obs = [];
    const voidA = c.d + 12, voidL = range(r, 15, 22);
    for (let l = 0; l < 3; l++) obs.push(OB.gap(l, voidA, voidL, 'void'));
    const lanes = shuffle(r, [0, 1, 2]).slice(0, chance(r, 0.5) ? 2 : 1);
    for (const l of lanes) {
      const pa = voidA - range(r, 1, 3), pb = voidA + voidL + range(r, 1, 3);
      obs.push(OB.ramp(l, pa, 7.5, 'pramp'));
      obs.push(OB.wagon(l, pa, pb - pa, 'platform'));
    }
    return { len: voidA + voidL + 6 - c.d, obs, prefer: lanes[0] };
  },
  bonus(c) {
    return { len: 150, obs: [], bonus: true };
  },
};
// Freigabe (ab Schwierigkeit) und Grundgewicht
const PDEF = {
  single: [0, 1.4], rows: [0, 3], slalom: [0.12, 1.6], hurdles: [0.05, 1.3], wagons: [0, 1.8], trains: [0.06, 1.6],
  gaps: [0.04, 1.1], gate: [0.02, 0.8], shifter: [0.18, 0.9], rooftop: [0.1, 0.9], rollers: [0.08, 1], platforms: [0.2, 0.8], bonus: [0.12, 0.09],
};

/* ── Generator ──────────────────────────────────────────────────────────────────── */
export function createGenerator(seed, mode = 'normal', opts = {}) {
  const M = MODES[mode] || MODES.normal;
  const rng = namespaced(seed, 'track');
  const plan = worldPlan(seed);
  const G = {
    seed, mode, obs: [], coins: [], items: [], cursor: 70, recent: [], lastPower: 120, lastBox: 300, lastBonus: 0,
    reserved: [[], [], []], patterns: 0, fallbacks: 0, log: opts.log ? [] : null, hist: [],
  };
  const track = makeTrack(mode, []);
  track.list = G.obs;                                  // gemeinsame, sortierte Liste
  // makeTrack hat maxLen der leeren Liste – für die laufende Liste nachführen
  let maxLen = 0;
  track.near = (function () {
    const out = [];
    return function (a, b) {
      out.length = 0;
      const list = G.obs;
      let lo = 0, hi = list.length;
      const k = a - maxLen;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].d0 < k) lo = m + 1; else hi = m; }
      for (let i = lo; i < list.length && list[i].d0 <= b; i++) { const o = list[i]; if (o.d1 >= a) out.push(o); }
      return out;
    };
  })();

  function worldAt(d) {
    const i = Math.max(0, Math.floor(d / WORLD_LEN));
    return { id: plan[i % plan.length], idx: i, from: i * WORLD_LEN, to: (i + 1) * WORLD_LEN };
  }
  /** Übergang bei Weltgrenze B: { at: B, from, to, kind } */
  function transitionNear(d) {
    const B = Math.round(d / WORLD_LEN) * WORLD_LEN;
    if (B <= 0) return null;
    const from = worldAt(B - 1).id, to = worldAt(B + 1).id;
    return { at: B, from, to, kind: TRANS_KIND[to] };
  }
  const diffAt = d => clamp01((d - 120) / (M.dcap * 0.75)) * Math.min(1.25, M.dens);

  function isFree(l, a, b) {
    for (const [x, y] of G.reserved[l]) if (x < b && y > a) return false;
    return true;
  }
  function reserve(l, a, b, into) { (into || G.reserved[l]).push([a, b]); }

  function insert(list) {
    list.sort((a, b) => a.d0 - b.d0);
    for (const o of list) {
      maxLen = Math.max(maxLen, o.d1 - o.d0);
      // fast immer am Ende; sonst sortiert einfügen
      const arr = G.obs;
      let i = arr.length;
      while (i > 0 && arr[i - 1].d0 > o.d0) i--;
      arr.splice(i, 0, o);
    }
  }

  function coinsAlong(path, d0, d1, every = 2.5, avoid = null) {
    if (!path || path.length < 2) return;
    let next = d0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      while (next <= b.d && next <= d1) {
        if (next >= a.d) {
          const t = (next - a.d) / Math.max(1e-6, b.d - a.d);
          const y = a.y + (b.y - a.y) * t, x = a.x + (b.x - a.x) * t;
          const cy = y + (a.slide || b.slide ? 0.5 : 0.95);
          if (!avoid || !avoid.some(q => Math.abs(q.d - next) < 1.4 && Math.abs(q.x - x) < 1 && Math.abs(q.y - cy) < 1.3)) G.coins.push({ d: next, x, y: cy, taken: false });
        }
        next += every;
      }
    }
  }
  function lineCoins(l, d0, d1, every = 2.4) {
    for (let d = d0; d <= d1; d += every) G.coins.push({ d, x: laneX(l), y: 0.95, taken: false });
  }

  function placeItem(path, d0, d1, r) {
    const d = G.cursor;
    // Power-up
    if (d - G.lastPower > POWER_MIN_GAP + 40 && chance(r, 0.32)) {
      const cand = path.filter(p => p.d > d0 + 4 && p.d < d1 - 4);
      if (cand.length) {
        const p = pick(r, cand);
        const type = weighted(r, [['magnet', 3], ['shield', 2.2], ['boost', 2], ['superjump', 1.8], ['jetpack', p.d > 300 ? 1.6 : 0]]);
        G.coins = G.coins.filter(c => Math.abs(c.d - p.d) > 1.6 || Math.abs(c.x - p.x) > 1);
        G.items.push({ d: p.d, x: p.x, y: p.y + (p.slide ? 0.5 : 1.0), type, taken: false });
        G.lastPower = p.d;
        return;
      }
    }
    // Agentenkoffer (seltene Belohnung für die Sammlung, nicht für die Punkte)
    if (d - G.lastBox > 650 && chance(r, 0.2)) {
      const cand = path.filter(p => p.d > d0 + 4 && p.d < d1 - 4);
      if (cand.length) {
        const p = pick(r, cand);
        G.coins = G.coins.filter(c => Math.abs(c.d - p.d) > 1.6 || Math.abs(c.x - p.x) > 1);
        G.items.push({ d: p.d, x: p.x, y: p.y + (p.slide ? 0.5 : 1.0), type: 'box', taken: false });
        G.lastBox = p.d;
      }
    }
  }

  function choosePattern(r, diff, world) {
    const likes = LIKES[world] || {};
    const entries = Object.entries(PDEF).filter(([k, [min]]) => diff >= min && !(k === 'bonus' && G.cursor - G.lastBonus < 1800))
      .map(([k, [, w]]) => {
        let wt = w * (likes[k] || 1);
        const rc = G.recent.indexOf(k);
        if (rc >= 0) wt *= rc === 0 ? 0.08 : rc === 1 ? 0.3 : 0.6;
        if (k === 'single') wt *= 1.4 - diff;
        return [k, wt];
      });
    return weighted(r, entries);
  }

  /** Nächstes Stück erzeugen (Muster oder Übergangszone). */
  function next() {
    const d = G.cursor;
    const r = namespaced(seed, 'p' + G.patterns);
    G.patterns++;
    const tr = nextBoundary(d);
    const v = speedAt(mode, d), diff = diffAt(d);
    const world = worldAt(d + 5).id;
    const breathe = lerp(1.0, 0.62, clamp01(diff)) / Math.min(1.2, M.dens) * v;   // am Anfang etwas dichter; bei hohem Tempo nicht kürzer als 0,62 s (sonst ist man vom Sprung davor noch in der Luft)

    // Übergang zwischen zwei Welten: keine Hindernisse, Münzbogen, evtl. Power-up
    if (tr - TRANS_HALF - d < 70) {
      const l = irange(r, 0, 2);
      lineCoins(l, d + 6, tr + TRANS_HALF - 8, 2.6);
      G.cursor = tr + TRANS_HALF + 8;
      return;
    }

    let made = null;
    for (let attempt = 0; attempt < 7 && !made; attempt++) {
      const pr = namespaced(seed, 'p' + G.patterns + ':' + attempt);
      const kind = attempt < 5 ? choosePattern(pr, diff, world) : 'single';
      const tmpRes = [[], [], []];
      const c = {
        d, v, diff: clamp01(diff), rng: pr, world,
        free: (l, a, b) => isFree(l, a, b) && !tmpRes[l].some(([x, y]) => x < b && y > a),
        reserve: (l, a, b) => reserve(l, a, b, tmpRes[l]),
      };
      const p = PATTERNS[kind](c);
      if (!p) continue;
      // Reservierte Spuren (vorbeifahrende Gegenzüge): Hindernisse dort streichen
      p.obs = p.obs.filter(o => o.k || isFree(o.lane, o.d0 - 3, o.d1 + 3) && !(o.shift && !isFree(o.shift.a, o.d0 - 3, o.d1 + 3)));
      if (p.obs.length === 0 && !p.bonus) continue;
      if (p.len + d > tr - TRANS_HALF - 4) continue;        // Muster darf nicht in den Übergang ragen
      // Prüfen: Strecke = bisherige Hindernisse in der Nähe + neues Muster
      const near = G.obs.filter(o => o.d1 > d - 40);
      const T = makeTrack(mode, [...near, ...p.obs]);
      const dEnd = d + p.len + 1;
      const okRes = p.bonus ? { ok: true } : solvable(T, d - breathe * 0.5, dEnd);
      if (!okRes.ok) { if (G.log) G.log.push({ kind, d, fail: okRes }); continue; }
      made = { kind, p, T, dEnd, tmpRes, r: pr };
    }
    if (!made) {
      G.fallbacks++;
      G.cursor = d + 30;
      return;
    }
    const { kind, p, T, dEnd, tmpRes, r: pr } = made;
    insert(p.obs);
    // Münzen, die das Muster selbst vorgibt (auf Rampen und Wagendächern)
    const explicit = [];
    if (p.coins) for (const cl of p.coins) {
      const x = laneX(cl.l);
      for (let dd = cl.from; dd <= cl.to; dd += 2.2) {
        const y = (cl.ramp ? 3 * Math.max(0, Math.min(1, (dd - (cl.to - 7.5)) / 7.5)) : cl.y) + 0.95;
        explicit.push({ d: dd, x, y, taken: false });
      }
    }
    G.coins.push(...explicit);
    for (let l = 0; l < 3; l++) G.reserved[l].push(...tmpRes[l]);
    G.recent.unshift(kind); G.recent.length = Math.min(G.recent.length, 4);
    if (G.log) G.log.push({ kind, d, len: p.len, n: p.obs.length });
    G.hist.push({ kind, d, end: dEnd, from: d - breathe * 0.5 }); if (G.hist.length > 40) G.hist.shift();

    // Münzen entlang eines gefundenen Weges
    if (p.bonus) {
      for (let l = 0; l < 3; l++) lineCoins(l, d + 4, d + p.len - 4, 2.2);
      G.lastBonus = d;
      G.bonusAt = G.bonusAt || [];
      G.bonusAt.push([d, d + p.len]);
    } else if (chance(pr, 0.82)) {
      const startLane = p.prefer != null ? p.prefer : irange(pr, 0, 2);
      const P0 = createPlayer(d - breathe * 0.4, startLane);
      const res = findPath(T, P0, dEnd, { rng: pr, prefer: p.prefer, budget: 4000 });
      if (res.ok) {
        coinsAlong(res.path, d + 1, dEnd - 1, kind === 'rooftop' ? 2.0 : 2.2, explicit);
        placeItem(res.path, d, dEnd, pr);
      }
    }
    G.cursor = dEnd + breathe;
    // in der Pause meist eine Münzreihe (leere Strecke wirkt tot)
    if (chance(pr, 0.6) && breathe > 8) lineCoins(irange(pr, 0, 2), dEnd + 2, G.cursor - 2);
    G.coins.sort((a, b) => a.d - b.d);
  }
  // erste Weltgrenze, deren Übergangszone noch nicht ganz hinter d liegt
  function nextBoundary(d) { return (Math.floor((d - TRANS_HALF) / WORLD_LEN) + 1) * WORLD_LEN; }

  return {
    G, track, worldAt, transitionNear, plan,
    get obs() { return G.obs; }, get coins() { return G.coins; }, get items() { return G.items; },
    diffAt,
    /** Strecke bis mindestens d erzeugen. */
    ensure(dTo) { let guard = 0; while (G.cursor < dTo && guard++ < 200) next(); },
    /** Alles hinter d verwerfen (Speicher bleibt konstant). */
    prune(d) {
      let i = 0; while (i < G.obs.length && G.obs[i].d1 < d && G.obs[i].d0 < d - maxLen) i++;
      if (i > 0) G.obs.splice(0, i);
      if (G.coins.length && G.coins[0].d < d) G.coins = G.coins.filter(c => c.d >= d);
      if (G.items.length && G.items[0].d < d) G.items = G.items.filter(c => c.d >= d);
      for (let l = 0; l < 3; l++) G.reserved[l] = G.reserved[l].filter(([, b]) => b > d);
    },
    inBonus(d) { return (G.bonusAt || []).some(([a, b]) => d >= a && d <= b); },
  };
}

/* Übergangsarten je Zielwelt */
export const TRANS_KIND = { city: 'underpass', tropic: 'bridge', snow: 'tunnel', neon: 'portal', desert: 'arch' };
export { DEC };
