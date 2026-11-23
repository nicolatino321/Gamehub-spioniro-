/**
 * profile.js – Dritte Dimension und Streckenelemente.
 *
 * Aus dem 2D-Layout entsteht hier eine vollständige 3D-Streckenbeschreibung:
 *  - Höhenprofil h(s): periodische Fourier-Hügel (geschlossener Kurs!) mit
 *    begrenzter Steigung, flacher Startbereich, darüber gezielt geplante
 *    Elemente (Sprungschanze mit Kiesgrube, Kuppe, Buckelpiste, Brücke über
 *    eine Kreuzung im Achterkurs).
 *  - Überhöhung (Banking) aus der geglätteten Krümmung, Steilkurven in langen Bögen.
 *  - Variable Fahrbahnbreite und Auslaufzonen (Seitenstreifen) je Seite,
 *    begrenzt durch den Abstand zu anderen Streckenteilen und den Kurvenradius.
 *  - Tunnel- und Brückenabschnitte, Boost-Felder, Item-Reihen, Kurvenschilder.
 *  - Offene Seiten (keine Bande): Auslaufzonen außen in engen Kurven und – als
 *    Testvariante (opts.shortcuts) – Abkürzungen über die Innenseite einer Kurve.
 *    Dort fährt das Auto auf dem Gelände weiter; wer zu weit weg ist oder abstürzt,
 *    wird zurück auf die Strecke gesetzt (vehicle.js).
 *
 * h(s) bleibt eine ANALYTISCHE Funktion – Physik und Darstellung werten exakt
 * dieselbe Fläche aus, es gibt keine Treppen oder Nähte, durch die ein Auto
 * fallen könnte. Alles ist deterministisch aus dem Seed.
 */
import { namespaced, clamp, smooth, arcDelta, wrapS, rand, TAU } from '../core/util.js';

export const FLAG = {
  START: 1, TUNNEL: 2, BRIDGE: 4, RAMP: 8, PIT: 16, LANDING: 32, ROLLERS: 64,
  CREST: 128, BANKED: 256, CROSS_UP: 512, CROSS_LOW: 1024, SHORTCUT: 2048,
};
export const SURF = { ASPHALT: 0, CONCRETE: 1, GRAVEL: 2, RAMP: 3 };
export const ROAD_BASE = 30;          // Grundhöhe der Strecke über dem Wasserspiegel (y=0)
export const CROSS_CLEARANCE = 9;     // Mindest-Höhenabstand an einer Kreuzung

/** Sprungschanzen planen? (vorerst aus) */
export const JUMPS_ENABLED = false;
/** Buckelpisten planen? (entfernt 19.11.2026 – die Hubbel haben genervt; Code bleibt) */
export const ROLLERS_ENABLED = false;
/** Offene Auslaufzone außen erst ab diesem Abstand zu anderen Streckenteilen (m, ab Korridorrand). */
const OPEN_CLEAR = 46;
const GRADE = [0.085, 0.11, 0.14, 0.16];
const RANGE = [9, 14, 19, 24];

function blurRing(src, radius, passes = 1) {
  const n = src.length;
  let a = Float32Array.from(src);
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += a[(i + k + n) % n];
      b[i] = s / (2 * radius + 1);
    }
    a = b;
  }
  return a;
}

/** Fenster: 1 im Kern [a,b], weicher Übergang der Breite r außerhalb. */
function plateau(u, a, b, r) {
  if (u >= a && u <= b) return 1;
  if (u < a) return 1 - smooth((a - u) / r);
  return 1 - smooth((u - b) / r);
}

export function planProfile(layout, biome, opts = {}) {
  const { n, total: L, ds, frame, points } = layout;
  const diff = clamp(layout.difficulty | 0, 0, 3);
  const rng = namespaced(layout.seed, 'evo-profile-' + biome.id);
  const P = biome.planner;
  const lenF = L / 1300;
  const kappa = blurRing(frame.curv, 5, 2);
  const absK = Float32Array.from(kappa, Math.abs);
  const idx = s => ((Math.round(wrapS(s, L) / ds) % n) + n) % n;
  const reserved = new Uint8Array(n);
  const flags = new Uint16Array(n);
  const features = { jumps: [], crests: [], rollers: [], tunnels: [], bridges: [], banked: [], boosts: [], itemRows: [], chevrons: [], shortcuts: [], crossing: null, crossings: [] };

  const arcLen = (s0, s1) => wrapS(s1 - s0, L);
  const markRange = (s0, s1, flag, reserve = true) => {
    for (let s = s0; s <= s1; s += ds * 0.5) {
      const i = idx(s);
      if (flag) flags[i] |= flag;
      if (reserve) reserved[i] = 1;
    }
  };
  const freeRange = (s0, s1) => { for (let s = s0; s <= s1; s += ds) if (reserved[idx(s)]) return false; return true; };
  const maxK = (s0, s1) => { let m = 0; for (let s = s0; s <= s1; s += ds) m = Math.max(m, absK[idx(s)]); return m; };

  // ── Startbereich (Startaufstellung hinter der Linie, Gerade danach) ──
  markRange(-80, 70, FLAG.START);

  // ── Kreuzungen (Achterkurs oder Rundkurs mit Über-/Unterführung) ──
  const crosses = (layout.crossings || (layout.crossing ? [layout.crossing] : [])).map(c => ({ sA: c.ia * ds, sB: c.ib * ds, x: c.x, z: c.z }));
  for (const cross of crosses) {
    markRange(cross.sA - 110, cross.sA + 110, 0);
    markRange(cross.sB - 110, cross.sB + 110, 0);
  }

  const expected = base => { const e = base * lenF; return Math.floor(e) + (rng() < e - Math.floor(e) ? 1 : 0); };
  const candidates = (span, ok) => {
    const out = [];
    for (let i = 0; i < n; i += 2) {
      const s = i * ds;
      if (ok(s, span)) out.push(s);
    }
    return out;
  };
  const takeRandom = list => list.length ? list.splice(Math.floor(rng() * list.length), 1)[0] : null;

  // ── Sprungschanzen ──
  // Sprungschanzen vorerst abgeschaltet (Wunsch 19.11.2026) – Code bleibt für später erhalten
  const jumpCount = JUMPS_ENABLED ? Math.min(3, expected([0.55, 0.95, 1.25, 1.6][diff] * P.jumps)) : 0;
  for (let j = 0; j < jumpCount; j++) {
    const Lr = 16, Lg = [15.5, 17, 18.5, 20][diff] + rand(rng, -0.8, 1.2), Ll = 38;
    const span = Lr + Lg + Ll;
    const list = candidates(span, s => freeRange(s - 70, s + span + 55) && maxK(s - 10, s + span) < 0.0085 && maxK(s - 45, s + span + 40) < 0.013);
    const s0 = takeRandom(list);
    if (s0 == null) break;
    const Hl = [1.4, 1.55, 1.7, 1.85][diff];
    features.jumps.push({ s0, Lr, Lg, Ll, Hl, sLip: s0 + Lr, sLand: s0 + Lr + Lg, sEnd: s0 + span });
    markRange(s0 - 75, s0 + span + 60, 0);
    markRange(s0, s0 + Lr, FLAG.RAMP, false);
    markRange(s0 + Lr + 0.5, s0 + Lr + Lg, FLAG.PIT, false);
    markRange(s0 + Lr + Lg, s0 + span, FLAG.LANDING, false);
    features.boosts.push({ s: s0 - 34, d: 0, len: 7, w: 6.5, reason: 'jump' });
  }

  // ── Abkürzungen (Testvariante): Innenseite einer Kurve ohne Bande ──
  // vor den Steilkurven geplant, sonst sind die lohnendsten Kurven schon vergeben
  if (opts.shortcuts) planShortcuts();

  // ── Steilkurven (lange gleichsinnige Bögen) ──
  {
    const runs = [];
    let i = 0;
    while (i < n) {
      if (absK[i] > 0.012) {
        const sg = Math.sign(kappa[i]);
        let j = i;
        let turn = 0;
        while (j < i + n && absK[j % n] > 0.009 && Math.sign(kappa[j % n]) === sg) { turn += kappa[j % n] * ds; j++; }
        if ((j - i) * ds >= 40 && Math.abs(turn) > 0.95) runs.push({ s0: i * ds, s1: j * ds, dir: sg, turn: Math.abs(turn) });
        i = j + 1;
      } else i++;
    }
    runs.sort((a, b) => b.turn - a.turn);
    const want = [1, 1, 2, 2][diff];
    for (const r of runs) {
      if (features.banked.length >= want) break;
      if (!freeRange(r.s0 - 15, r.s1 + 15)) continue;
      features.banked.push(r);
      markRange(r.s0 - 18, r.s1 + 18, FLAG.BANKED);
      features.boosts.push({ s: r.s1 + 14, d: 0, len: 6, w: 5, reason: 'bank', inside: -r.dir });
    }
  }

  /**
   * Abkürzung = eigene, fahrbare Bahn über die Innenseite einer Kurve. Bei Boost-Tempo
   * lässt sich nicht eng einlenken – die kürzere Linie ist deshalb ein GRÖSSERER Bogen,
   * der schon auf der Geraden davor abzweigt und erst danach zurückkommt (Hermite-Kurve
   * zwischen zwei Punkten der Mittellinie, tangential an die Strecke).
   */
  function planShortcuts() {
    const runs = [];
    let i = 0;
    while (i < n) {
      if (absK[i] > 0.008) {
        const sg = Math.sign(kappa[i]);
        let j = i, turn = 0;
        while (j < i + n && absK[j % n] > 0.005 && Math.sign(kappa[j % n]) === sg) { turn += kappa[j % n] * ds; j++; }
        if ((j - i) * ds >= 20 && Math.abs(turn) > 0.7 && Math.abs(turn) < 2.6) runs.push({ i0: i, i1: j, dir: sg });
        i = j + 1;
      } else i++;
    }
    const want = 1 + (rng() < 0.35 + lenF * 0.25 ? 1 : 0);
    const skipNb = Math.ceil(80 / ds);
    const cands = [];
    for (const r of runs) {
      const side = r.dir > 0 ? -1 : 1;                 // Linkskurve (κ > 0) → innen links (−1)
      let best = null;
      for (const pre of [10, 18, 26, 35, 45, 58, 72, 90]) {
        const a = r.i0 - Math.round(pre / ds), e = r.i1 + Math.round(pre / ds);
        if ((e - a) * ds > 360) break;
        const c = shortcutPath(a, e, side);
        if (c && (!best || c.gain / (1 + c.offLen / 70) > best.gain / (1 + best.offLen / 70))) best = c;
      }
      if (best) cands.push({ ...best, side, score: best.gain / (1 + best.offLen / 70) * (0.75 + rng() * 0.5) });
    }
    cands.sort((x, y) => y.score - x.score);
    for (const c of cands) {
      if (features.shortcuts.length >= want) break;
      const s0 = c.a * ds, s1 = c.e * ds;
      if (!freeRange(s0 - 25, s1 + 25)) continue;
      // nichts anderes von der Strecke auf oder neben der Bahn
      let ok = true;
      for (let k = 0; k < c.path.length && ok; k += 2) {
        const p = c.path[k];
        for (let j = 0; j < n; j += 2) {
          const q = ((c.a + Math.round(k * (c.e - c.a) / (c.path.length - 1))) % n + n) % n;
          let dj = Math.abs(j - q); dj = Math.min(dj, n - dj);
          if (dj < skipNb) continue;
          if (Math.hypot(p.x - points[j].x, p.z - points[j].z) < 34) { ok = false; break; }
        }
      }
      if (!ok) continue;
      features.shortcuts.push({ s0: wrapS(s0, L), s1: wrapS(s1, L), i0: ((c.a % n) + n) % n, i1: ((c.e % n) + n) % n, side: c.side, gain: c.gain, offLen: c.offLen, path: c.path, reach: c.reach });
      markRange(s0 - 30, s1 + 30, 0);
      markRange(s0, s1, FLAG.SHORTCUT, false);
    }
  }
  /** Bahn von Knoten a nach e (Indizes, dürfen über n hinaus laufen) auf Seite `side` prüfen. */
  function shortcutPath(a, e, side) {
    const A = points[((a % n) + n) % n], E = points[((e % n) + n) % n];
    const ia = ((a % n) + n) % n, ie = ((e % n) + n) % n;
    const chord = Math.hypot(E.x - A.x, E.z - A.z);
    const h = chord * 0.4;
    const c1 = { x: A.x + frame.tx[ia] * h, z: A.z + frame.tz[ia] * h };
    const c2 = { x: E.x - frame.tx[ie] * h, z: E.z - frame.tz[ie] * h };
    const STEPS = Math.max(12, Math.round(chord / 3));
    const path = [];
    for (let k = 0; k <= STEPS; k++) {
      const u = k / STEPS, v = 1 - u;
      const b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
      path.push({ x: b0 * A.x + b1 * c1.x + b2 * c2.x + b3 * E.x, z: b0 * A.z + b1 * c1.z + b2 * c2.z + b3 * E.z });
    }
    let len = 0, minR = Infinity;
    for (let k = 1; k <= STEPS; k++) len += Math.hypot(path[k].x - path[k - 1].x, path[k].z - path[k - 1].z);
    for (let k = 1; k < STEPS; k++) {
      const p0 = path[k - 1], p1 = path[k], p2 = path[k + 1];
      const ax = p1.x - p0.x, az = p1.z - p0.z, bx = p2.x - p1.x, bz = p2.z - p1.z;
      const cr = Math.abs(ax * bz - az * bx), la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(p2.x - p0.x, p2.z - p0.z);
      if (cr > 1e-9) minR = Math.min(minR, (la * lb * lc) / (2 * cr));
    }
    const gain = (e - a) * ds - len;
    if (minR < 50 || gain < 10) return null;
    // Seitenabstand je Knoten (Fächer-Projektion: Knoten, dessen Normale durch den Punkt läuft)
    const cnt = e - a + 1;
    const reach = new Float32Array(cnt);
    let q = 0;
    for (const p of path) {
      let bestQ = q, bestAl = Infinity;
      for (let k = Math.max(0, q - 3); k < Math.min(cnt, q + 25); k++) {
        const j = ((a + k) % n + n) % n;
        const al = Math.abs((p.x - points[j].x) * frame.tx[j] + (p.z - points[j].z) * frame.tz[j]);
        if (al < bestAl) { bestAl = al; bestQ = k; }
      }
      q = bestQ;
      const j = ((a + q) % n + n) % n;
      const d = (p.x - points[j].x) * -frame.tz[j] + (p.z - points[j].z) * frame.tx[j];
      if (d * side < -2.5) return null;               // Bahn darf nicht nach außen ausweichen
      const R = 1 / Math.max(1e-5, absK[j]);
      if (d * side > R * 0.75) return null;           // Abstand zum Kurvenmittelpunkt (Fächer bleibt eindeutig)
      reach[q] = Math.max(reach[q], d * side);
    }
    // Lücken der Zuordnung füllen (benachbarte Knoten)
    for (let k = 1; k < cnt - 1; k++) reach[k] = Math.max(reach[k], Math.min(reach[k - 1], reach[k + 1]));
    // Anteil neben der Fahrbahn: ein Boost (≈ 70 m) soll ihn möglichst abdecken
    let offLen = 0;
    const edge = layout.baseWidth * 0.5 + 3;
    for (let k = 0; k < cnt - 1; k++) if (reach[k] > edge) offLen += ds;
    // lohnend nur mit Boost: kurzer Geländeteil, deutlicher Weggewinn
    if (offLen < 15 || offLen > 55 || gain < 15) return null;
    return { a, e, path, gain, reach, offLen };
  }

  // ── Kuppen (Airtime bei Vollgas) ──
  const crestCount = Math.min(3, expected([0.35, 0.7, 0.9, 1.2][diff] * P.crests));
  for (let c = 0; c < crestCount; c++) {
    const sigma = [15, 12.5, 11.5, 11][diff];
    const list = candidates(0, s => freeRange(s - 60, s + 60) && maxK(s - 40, s + 40) < 0.011);
    const s = takeRandom(list);
    if (s == null) break;
    features.crests.push({ s, sigma, A: [2.2, 3.2, 3.4, 3.8][diff] });
    markRange(s - 62, s + 62, 0);
    markRange(s - sigma * 2.3, s + sigma * 2.3, FLAG.CREST, false);
  }

  // ── Buckelpiste ──
  const rollerCount = ROLLERS_ENABLED ? Math.min(2, expected([0.2, 0.5, 0.7, 0.8][diff] * P.rollers)) : 0;
  for (let r = 0; r < rollerCount; r++) {
    const lambda = 15, count = diff >= 2 ? 4 : 3, len = lambda * count;
    const list = candidates(len, s => freeRange(s - 40, s + len + 40) && maxK(s - 20, s + len + 20) < 0.01);
    const s0 = takeRandom(list);
    if (s0 == null) break;
    features.rollers.push({ s0, lambda, count, len, A: [0.55, 0.75, 0.85, 0.95][diff] });
    markRange(s0 - 42, s0 + len + 42, 0);
    markRange(s0, s0 + len, FLAG.ROLLERS, false);
  }

  // ── Tunnel ──
  const tunnelCount = Math.min(2, expected(0.6 * P.tunnels));
  for (let t = 0; t < tunnelCount; t++) {
    const len = rand(rng, 85, 150);
    const list = candidates(len, s => freeRange(s - 25, s + len + 25) && maxK(s, s + len) < 0.03);
    const s0 = takeRandom(list);
    if (s0 == null) break;
    features.tunnels.push({ s0, s1: s0 + len });
    markRange(s0 - 30, s0 + len + 30, 0);
    markRange(s0, s0 + len, FLAG.TUNNEL, false);
  }

  // ── Brücken über Täler ──
  const bridgeCount = Math.min(2, expected(0.6 * P.bridges));
  for (let b = 0; b < bridgeCount; b++) {
    const len = rand(rng, 60, 110);
    const list = candidates(len, s => freeRange(s - 20, s + len + 20) && maxK(s, s + len) < 0.022);
    const s0 = takeRandom(list);
    if (s0 == null) break;
    features.bridges.push({ s0, s1: s0 + len, river: true });
    markRange(s0 - 22, s0 + len + 22, 0);
    markRange(s0, s0 + len, FLAG.BRIDGE, false);
  }

  // ── Höhenprofil ──
  const K = clamp(Math.round(L / 260), 3, 9);
  const harmonics = [];
  for (let k = 1; k <= K; k++) harmonics.push({ k, a: rand(rng, 0.45, 1) / Math.pow(k, 1.05), ph: rand(rng, 0, TAU) });
  const baseRaw = s => { let v = 0; for (const h of harmonics) v += h.a * Math.sin(TAU * h.k * s / L + h.ph); return v; };
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const v = baseRaw(i * ds); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  let amp = (RANGE[diff] * (P.hills || 1)) / Math.max(1e-6, hi - lo);

  let height = null, layers = null;
  const designed = FLAG.RAMP | FLAG.PIT | FLAG.LANDING | FLAG.CREST | FLAG.ROLLERS;
  for (let iter = 0; iter < 8; iter++) {
    const A = amp;
    const base = s => baseRaw(s) * A;
    layers = [];
    const evalH = (s, upto) => {
      s = wrapS(s, L);
      let v = base(s);
      for (let li = 0; li < upto; li++) {
        const ly = layers[li];
        const u = arcDelta(ly.c, s, L);
        if (u < ly.lo || u > ly.hi) continue;
        if (ly.flat) {
          const w = ly.flat(u);
          if (w > 0) {
            // Ziel ist eine GERADE Rampe zwischen Kern-Anfang und -Ende (keine Stufe):
            // so entstehen an den Übergängen keine künstlichen Steilstücke.
            const q = clamp((u - ly.a) / (ly.b - ly.a), 0, 1);
            const level = ly.la + (ly.lb - ly.la) * q;
            v += (level - v) * w;
          }
        }
        if (ly.shape) v += ly.shape(u);
      }
      return v;
    };
    const addLayer = ly => {
      if (ly.flat) {
        if (ly.a == null) { ly.a = 0; ly.b = 0; }
        ly.la = evalH(ly.c + ly.a, layers.length);
        ly.lb = evalH(ly.c + ly.b, layers.length);
        // Gefälle im geglätteten Bereich begrenzen (Sprünge/Start fast eben)
        const span = Math.max(1, ly.b - ly.a), maxG = ly.maxGrade ?? 0.05;
        const g = (ly.lb - ly.la) / span;
        if (Math.abs(g) > maxG) { const mid = (ly.la + ly.lb) / 2; ly.la = mid - Math.sign(g) * maxG * span / 2; ly.lb = mid + Math.sign(g) * maxG * span / 2; }
      }
      layers.push(ly);
    };

    addLayer({ c: 0, lo: -170, hi: 160, a: -80, b: 72, maxGrade: 0.02, flat: u => plateau(u, -80, 72, 80) });
    for (const j of features.jumps) {
      const { Lr, Lg, Ll, Hl } = j;
      addLayer({
        c: j.s0, lo: -95, hi: Lr + Lg + Ll + 80, a: -36, b: Lr + Lg + Ll + 12, maxGrade: 0.035,
        flat: u => plateau(u, -36, Lr + Lg + Ll + 12, 50),
        shape: u => jumpShape(u, Lr, Lg, Ll, Hl),
      });
    }
    for (const c of features.crests) {
      const half = c.sigma * 2.6;
      addLayer({ c: c.s, lo: -half - 50, hi: half + 50, a: -half, b: half, maxGrade: 0.06, flat: u => plateau(u, -half, half, 40) * 0.85, shape: u => c.A * Math.exp(-(u * u) / (2 * c.sigma * c.sigma)) });
    }
    for (const r of features.rollers) {
      addLayer({
        c: r.s0, lo: -60, hi: r.len + 60, a: -14, b: r.len + 14, maxGrade: 0.05,
        flat: u => plateau(u, -14, r.len + 14, 40),
        shape: u => (u > 0 && u < r.len ? r.A * (1 - Math.cos(TAU * u / r.lambda)) * 0.5 : 0),
      });
    }
    for (const b of features.bridges) {
      // Brücken bekommen einen sanften, gleichmäßigen Bogen statt Wellen
      const len = b.s1 - b.s0;
      addLayer({ c: b.s0, lo: -45, hi: len + 45, a: 0, b: len, maxGrade: 0.07, flat: u => plateau(u, 0, len, 35) * 0.8, shape: u => (u > 0 && u < len ? Math.sin(Math.PI * u / len) * 1.2 : 0) });
    }
    for (const sc of features.shortcuts) {
      // Abkürzung: Abschnitt fast eben, damit die Innenfläche flach bleibt
      const len = arcLen(sc.s0, sc.s1);
      addLayer({ c: sc.s0, lo: -70, hi: len + 70, a: -10, b: len + 10, maxGrade: 0.012, flat: u => plateau(u, -10, len + 10, 45) });
    }
    for (const cross of crosses) {
      const hA = evalH(cross.sA, layers.length), hB = evalH(cross.sB, layers.length);
      const upperIsA = hA >= hB;
      const sU = upperIsA ? cross.sA : cross.sB, sLow = upperIsA ? cross.sB : cross.sA;
      const need = CROSS_CLEARANCE + 0.8 - Math.abs(hA - hB);
      const sig = 78;
      const aU = need > 0 ? need * 0.6 : 0, aL = need > 0 ? need * 0.4 : 0;
      addLayer({ c: sU, lo: -260, hi: 260, shape: u => aU * Math.exp(-(u * u) / (2 * sig * sig)) });
      addLayer({ c: sLow, lo: -260, hi: 260, shape: u => -aL * Math.exp(-(u * u) / (2 * sig * sig)) });
      cross.sUpper = sU; cross.sLower = sLow;
    }
    height = s => evalH(s, layers.length);

    // Steigung prüfen (nur außerhalb geplanter Elemente)
    let worst = 0;
    for (let s = 0; s < L; s += 1) {
      const f = flagsAtS(s);
      if (f & designed) continue;
      worst = Math.max(worst, Math.abs(height(s + 0.5) - height(s - 0.5)));
    }
    if (worst <= GRADE[diff] + 0.02 || iter === 7) { features.maxGrade = worst; break; }
    amp *= 0.85;
  }
  function flagsAtS(s) { return flags[idx(s)]; }

  // Kreuzungen: Höhenabstand garantieren
  for (const cross of crosses) {
    cross.clearance = height(cross.sUpper) - height(cross.sLower);
    markRange(cross.sUpper - 45, cross.sUpper + 45, FLAG.CROSS_UP | FLAG.BRIDGE, false);
    markRange(cross.sLower - 30, cross.sLower + 30, FLAG.CROSS_LOW, false);
    features.crossings.push(cross);
    features.bridges.push({ s0: cross.sUpper - 45, s1: cross.sUpper + 45, river: false, overpass: true });
  }
  features.crossing = features.crossings[0] || null;

  // ── Breiten, Seitenstreifen, Banking ──
  const halfW = new Float32Array(n), shL = new Float32Array(n), shR = new Float32Array(n), bank = new Float32Array(n);
  const wPh1 = rand(rng, 0, TAU), wPh2 = rand(rng, 0, TAU), wK = 2 + Math.floor(rng() * 3);
  const clear = clearanceRing(points, ds, crosses);
  for (let i = 0; i < n; i++) {
    const s = i * ds, f = flags[i];
    let m = 1 + 0.1 * Math.sin(TAU * wK * s / L + wPh1) + 0.05 * Math.sin(TAU * (wK + 3) * s / L + wPh2);
    if (f & FLAG.START) m = 1.12;
    if (f & (FLAG.TUNNEL)) m = Math.min(m, 0.94);
    if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) m = Math.min(m, 0.96);
    if (f & FLAG.BANKED) m = Math.max(m, 1.06);
    halfW[i] = layout.baseWidth * 0.5 * clamp(m, 0.85, 1.2);
  }
  const hwS = blurRing(halfW, 6, 2);
  for (let i = 0; i < n; i++) {
    const f = flags[i];
    const kOut = absK[i];
    const outside = kappa[i] > 0 ? 1 : -1; // Linkskurve → rechts außen (+d)
    let base = 3.2, out = base + clamp((kOut - 0.008) * 520, 0, 7.5);
    let inS = base;
    if (f & FLAG.TUNNEL) { out = inS = 0.9; }
    if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) { out = inS = 1.1; }
    if (f & (FLAG.PIT | FLAG.RAMP)) { out = inS = 1.4; }
    if (f & FLAG.BANKED) { out = 1.4; inS = Math.max(inS, 3.5); }
    shR[i] = outside > 0 ? out : inS;
    shL[i] = outside > 0 ? inS : out;
  }
  let sL = blurRing(shL, 4, 2), sR = blurRing(shR, 4, 2);
  // Abstand (in Knoten) zur nächsten Brücke: der Seitenstreifen verengt sich vor und nach der Brücke
  // allmählich, statt am ersten Brückenknoten in einem Schritt von bis zu 4,7 m auf 1,1 m zu springen
  // (das war die „fette Kante“ am Brückenanfang: Bande und Brüstung sprangen seitlich).
  const bridgeDist = new Float32Array(n).fill(1e9);
  {
    const isB = i => !!(flags[i] & (FLAG.BRIDGE | FLAG.CROSS_UP));
    let d = 1e9;
    for (let k = 0; k < 2 * n; k++) { const i = k % n; d = isB(i) ? 0 : d + 1; if (d < bridgeDist[i]) bridgeDist[i] = d; }
    d = 1e9;
    for (let k = 2 * n - 1; k >= 0; k--) { const i = k % n; d = isB(i) ? 0 : d + 1; if (d < bridgeDist[i]) bridgeDist[i] = d; }
  }
  for (let i = 0; i < n; i++) {
    // Engpässe hart erzwingen (Tunnel/Brücke/Grube) – nicht weichzeichnen
    const f = flags[i];
    if (f & FLAG.TUNNEL) { sL[i] = Math.min(sL[i], 0.9); sR[i] = Math.min(sR[i], 0.9); }
    if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) { sL[i] = Math.min(sL[i], 1.1); sR[i] = Math.min(sR[i], 1.1); }
    else if (bridgeDist[i] < 24) {
      const cap = 1.1 + 0.25 * bridgeDist[i];   // 24 Knoten ≈ 72 m Auslauf, 0,25 m Breitenänderung je 3-m-Knoten
      sL[i] = Math.min(sL[i], cap); sR[i] = Math.min(sR[i], cap);
    }
    // Abstand zu anderen Streckenteilen
    const room = (clear[i] - 5) * 0.5;
    let hw = Math.min(hwS[i], Math.max(5.5, room - 1));
    sL[i] = clamp(Math.min(sL[i], room - hw), 0.7, 12);
    sR[i] = clamp(Math.min(sR[i], room - hw), 0.7, 12);
    // Innenseite enger Kurven: Versatz < Radius
    const R = 1 / Math.max(1e-5, absK[i]);
    const innerMax = R * 0.82;
    if (kappa[i] > 0) { if (hw + sL[i] > innerMax) sL[i] = Math.max(0.7, innerMax - hw); }
    else if (kappa[i] < 0) { if (hw + sR[i] > innerMax) sR[i] = Math.max(0.7, innerMax - hw); }
    if (hw > innerMax - 0.7) hw = Math.max(5.5, innerMax - 0.7);
    halfW[i] = hw;
  }
  shL.set(sL); shR.set(sR);

  const maxBank = [0.28, 0.34, 0.38, 0.4][diff];
  for (let i = 0; i < n; i++) bank[i] = clamp(kappa[i] * 2.4, -0.075, 0.075);
  for (const b of features.banked) {
    const len = b.s1 - b.s0;
    for (let s = b.s0 - 30; s <= b.s1 + 30; s += ds * 0.5) {
      const w = plateau(s - b.s0, 0, len, 28);
      const i = idx(s);
      bank[i] = bank[i] * (1 - w) + b.dir * maxBank * w;
    }
  }
  for (let i = 0; i < n; i++) if (flags[i] & (designed | FLAG.START)) bank[i] *= 0.15;
  const bankS = blurRing(bank, 5, 2);
  bank.set(bankS);
  for (let i = 0; i < n; i++) if (flags[i] & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING)) bank[i] = 0;
  for (let i = 0; i < n; i++) if (flags[i] & FLAG.SHORTCUT) bank[i] = clamp(bank[i], -0.02, 0.02);

  // ── Offene Seiten (keine Bande) + ebene Abkürzungsfläche ──
  const openL = new Uint8Array(n), openR = new Uint8Array(n);
  const cutL = new Float32Array(n), cutR = new Float32Array(n);
  {
    const closedFlags = FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP | FLAG.CROSS_LOW | FLAG.BANKED | FLAG.START | FLAG.RAMP | FLAG.PIT | FLAG.LANDING;
    // Auslaufzone außen in engen Kurven (dort standen früher Reifenstapel)
    for (let i = 0; i < n; i++) {
      if (flags[i] & closedFlags) continue;
      if (absK[i] < 0.016) continue;
      const outR = kappa[i] > 0;                 // Linkskurve → rechts außen
      const sh = outR ? shR[i] : shL[i];
      if (sh < 4) continue;
      if (clear[i] - (halfW[i] + sh) < OPEN_CLEAR) continue;
      (outR ? openR : openL)[i] = 1;
    }
    for (const arr of [openL, openR]) {
      // kurze Stücke schließen, damit keine Bandenfetzen entstehen
      let i = 0;
      while (i < n) {
        if (!arr[i]) { i++; continue; }
        let j = i; while (j < n && arr[j]) j++;
        if (j - i < 8) for (let k = i; k < j; k++) arr[k] = 0;
        i = j;
      }
    }
    for (const sc of features.shortcuts) {
      const open = sc.side < 0 ? openL : openR, cut = sc.side < 0 ? cutL : cutR, sh = sc.side < 0 ? shL : shR;
      // offen, wo die Bahn die Fahrbahn verlässt (± 4 Knoten); ebene Fläche = Bahn + 7 m Rand
      let first = -1, last = -1;
      // Maximum über ±6 Knoten: die Zuordnung Bahnpunkt → Knoten ist innen in Kurven unscharf
      const R6 = sc.reach.map((_, q) => { let m = 0; for (let w = -6; w <= 6; w++) m = Math.max(m, sc.reach[q + w] || 0); return m; });
      R6.forEach((d, q) => {
        const k = (sc.i0 + q) % n;
        if (sc.reach[q] > halfW[k] - 2) { if (first < 0) first = q; last = q; }
        cut[k] = Math.max(cut[k], d + 7 - halfW[k] - sh[k]);
      });
      if (first < 0) { first = 0; last = sc.reach.length - 1; }
      for (let q = first - 4; q <= last + 4; q++) open[((sc.i0 + q) % n + n) % n] = 1;
      // Abschnitt neben der Fahrbahn (dort lohnt der Boost)
      sc.offS0 = wrapS((sc.i0 + first) * ds, L); sc.offS1 = wrapS((sc.i0 + last) * ds, L);
    }
    for (const cut of [cutL, cutR]) cut.set(blurRing(cut, 2, 1));
    // Tunnel: keine offene Seite in der Röhre und rund um die Portale. Die Röhre reicht 3 m vor die
    // Tunnelmarkierung (Portal) – dort war die Seite „offen“, man fuhr durch die Tunnelwand.
    const guard = Math.ceil(10 / ds);
    for (let i = 0; i < n; i++) {
      if (!(flags[i] & FLAG.TUNNEL)) continue;
      for (let k = -guard; k <= guard; k++) {
        const j = ((i + k) % n + n) % n;
        openL[j] = 0; openR[j] = 0; cutL[j] = 0; cutR[j] = 0;
      }
    }
  }

  // ── Oberflächen ──
  const surf = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const f = flags[i];
    if (f & FLAG.PIT) surf[i] = SURF.GRAVEL;
    else if (f & FLAG.RAMP) surf[i] = SURF.RAMP;
    else if (f & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP)) surf[i] = SURF.CONCRETE;
  }

  // ── Zusätzliche Boost-Felder auf langen Geraden (Risiko-Linie am Rand) ──
  {
    const extra = Math.min(2, Math.floor(lenF * 1.2));
    for (let e = 0; e < extra; e++) {
      const list = candidates(0, s => freeRange(s - 30, s + 30) && maxK(s - 30, s + 40) < 0.008);
      const s = takeRandom(list);
      if (s == null) break;
      const side = rng() < 0.5 ? -1 : 1;
      features.boosts.push({ s, d: side * 0.5, len: 6, w: 4.5, reason: 'line' });
      markRange(s - 30, s + 30, 0);
    }
  }
  // Boost-Felder auflösen: d relativ (−1..1 → Anteil der halben Breite)
  for (const b of features.boosts) {
    const i = idx(b.s);
    const hw = halfW[i];
    if (b.reason === 'bank') b.d = b.inside * hw * 0.45;
    else if (b.reason === 'line') b.d = b.d * hw;
    b.s = wrapS(b.s, L);
  }

  // ── Item-Reihen ──
  {
    const rows = clamp(Math.round(L / 360), 2, 6);
    const blocked = FLAG.RAMP | FLAG.PIT | FLAG.LANDING | FLAG.TUNNEL | FLAG.ROLLERS | FLAG.CREST;
    for (let r = 0; r < rows; r++) {
      const target = L * (0.12 + r / rows);
      let best = null, bestScore = Infinity;
      for (let off = -90; off <= 90; off += ds) {
        const s = wrapS(target + off, L), i = idx(s);
        if (flags[i] & blocked) continue;
        if (features.boosts.some(b => Math.abs(arcDelta(b.s, s, L)) < 30)) continue;
        const sc = absK[i] * 2000 + Math.abs(off) * 0.08;
        if (sc < bestScore) { bestScore = sc; best = s; }
      }
      if (best == null) continue;
      const hw = halfW[idx(best)];
      const count = hw < 8 ? 3 : 4;
      const ds_ = [];
      for (let k = 0; k < count; k++) ds_.push((-0.62 + 1.24 * (k / (count - 1))) * hw);
      features.itemRows.push({ s: best, ds: ds_ });
    }
  }

  // ── Kurvenschilder (Chevrons) außen an engen Kurven ──
  for (let i = 0; i < n; i += 4) {
    if (absK[i] < 0.022 || (flags[i] & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP))) continue;
    features.chevrons.push({ s: i * ds, side: kappa[i] > 0 ? 1 : -1 });
  }

  // ── Knotenhöhen + Diagnose ──
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = height(i * ds) + ROAD_BASE;

  return {
    L, n, ds, flags, surf, halfW, shL, shR, bank, kappa, h, features, openL, openR, cutL, cutR,
    height: s => height(s) + ROAD_BASE,
    laps: lapsFor(L, layout.length),
  };
}

function lapsFor(L, lengthSetting) {
  const target = [2600, 3700, 4600][lengthSetting] || 3700;
  return clamp(Math.round(target / L), 2, 5);
}

/** Sprungschanze: Rampe → Abbruchkante → Kiesgrube → Landehang (lokal relativ zum Rampenbeginn). */
export function jumpShape(u, Lr, Lg, Ll, Hl) {
  if (u <= 0) return 0;
  if (u <= Lr) { const t = u / Lr; return Hl * t * t; }
  const edge = 1.6;
  if (u <= Lr + edge) { const t = (u - Lr) / edge; return Hl + (-0.6 - Hl) * smooth(t); }
  if (u <= Lr + Lg) {
    const p = (u - Lr - edge) / (Lg - edge);
    return -0.6 - 0.5 * Math.sin(Math.PI * p) + 1.75 * smooth(p);
  }
  if (u <= Lr + Lg + Ll) { const q = (u - Lr - Lg) / Ll; return 1.15 * (1 - smooth(q)); }
  return 0;
}

/** Für jeden Knoten: Abstand zum nächsten NICHT benachbarten Streckenteil (Kreuzungszone ausgenommen). */
function clearanceRing(points, ds, crosses) {
  const n = points.length;
  const skip = Math.ceil(85 / ds);
  const out = new Float32Array(n).fill(1e9);
  const nearCross = p => crosses.some(c => Math.hypot(p.x - c.x, p.z - c.z) < 55);
  // grobes Raster zur Beschleunigung
  const cell = 40;
  const grid = new Map();
  const key = (x, z) => Math.floor(x / cell) + ':' + Math.floor(z / cell);
  points.forEach((p, i) => { const k = key(p.x, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell);
    for (let gx = cx - 2; gx <= cx + 2; gx++) {
      for (let gz = cz - 2; gz <= cz + 2; gz++) {
        const list = grid.get(gx + ':' + gz);
        if (!list) continue;
        for (const j of list) {
          let d = Math.abs(i - j); d = Math.min(d, n - d);
          if (d < skip) continue;
          if (nearCross(p) && nearCross(points[j])) continue;
          const dist = Math.hypot(p.x - points[j].x, p.z - points[j].z);
          if (dist < out[i]) out[i] = dist;
        }
      }
    }
  }
  return out;
}
