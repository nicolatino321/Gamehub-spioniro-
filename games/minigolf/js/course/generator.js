/**
 * generator.js – regelbasierte, seedgesteuerte Bahngenerierung.
 *
 * Ablauf je Versuch (seed + attempt):
 *   1. Archetyp (Streckenform) wählen – vorgegeben vom Match-Planer oder gewichtet nach Schwierigkeit/Biom.
 *   2. Mittellinie mit einer „Schildkröte“ aus parametrisierten Modulen legen (Gerade, Bogen,
 *      Haarnadel, Spirale, Stufe, Schanze + Lücke, Brücke, Tunnel, Gabelung, Überführung …). Jede neue
 *      Stützstelle wird gegen ältere Bahnteile geprüft; Überschneidungen sind nur als Überführung mit
 *      ausreichendem Höhenabstand erlaubt.
 *   3. Höhenführung: Jede Welt hat ein Höhenband (biomes.js → style). Steigungen werden so gewählt,
 *      dass die Bahn darin bergauf UND bergab läuft (unten eher hinauf, oben eher hinab).
 *   4. Füllstrecken lenken zur Mitte der Bahn zurück, sobald sie sich zu weit entfernen → kompakte Bahnen.
 *   5. Spielelemente in passende Abschnitte („Slots“) setzen: statische und bewegliche Hindernisse,
 *      Oberflächenzonen, Teleporter, offene Kanten, Lochposition.
 *   6. Ergebnis ist eine reine Daten-Beschreibung (Spec). Gebaut wird sie in build.js,
 *      geprüft in validate.js.
 *
 * Nur dmath (dsin/dcos) und Ganzzahl-RNG → auf allen Geräten bitgleich.
 */
import { namespaced, range, irange, pick, chance, weighted } from '../core/rng.js';
import { dsin, dcos, PI, TAU, lerp, smooth } from '../core/dmath.js';
import { DS, DIFFS, CLEAR_OVER, GEN_VERSION, R, CUP_R } from '../core/const.js';
import { BIOMES, STYLE0 } from './biomes.js';

const DEG = PI / 180;
// Auf Wunsch aus: keine Teleporter-Portale und kein Wasser auf der Bahn (Code bleibt für später)
const TELEPORTS_ON = false, WATER_ON = false;
const MARG = 0.26;          // Abstand Bahnrand ↔ Nachbarbahn (Banden + Luft)
const CELL = 1.5;

/** Bitflags je Intervall (zwischen Stützstelle i und i+1). */
export const F = {
  GAP: 1, OPEN_L: 2, OPEN_R: 4, BRIDGE: 8, TUNNEL: 16, HIGH: 32, KICKER: 64, NOOBST: 128,
  TEE: 256, GREEN: 512, OVER: 1024, UNDER: 2048, SPLIT: 4096, LANDING: 8192, CURVE: 16384, BANK: 32768,
};
export const SURF_ID = { green: 0, sand: 1, ice: 2, wood: 3, stone: 4 };
// Über/unter diesen Abschnitten darf keine andere Bahn kreuzen (Grün, Tunnelröhre, Schanze, Landung, Steilkurve …).
// Der Abschlag ist erlaubt: Die Spirale führt traditionell über ihn hinweg.
const NO_OVER = F.GREEN | F.TUNNEL | F.GAP | F.KICKER | F.LANDING | F.BANK | F.SPLIT | F.BRIDGE;
// Seitlicher Zusatzabstand je Einheit Höhenunterschied zwischen benachbarten Bahnstücken (und Obergrenze)
const SEP_K = 1.0, SEP_MAX = 2.6;
// Höhenspanne je Schwierigkeit (Faktor auf style.relief)
const RELIEF_D = [0.75, 0.92, 1.0, 1.1];
/** Höhenverlauf einer Rampe: weich anfahren, gleichmäßig steigen, weich auslaufen (Spitzensteigung = 1,28 × Mittel;
 *  bei smooth() wäre es 1,5 × – so gewinnt die Bahn bei gleicher Höchststeigung mehr Höhe). */
const TRAP_A = 0.22;
function trap(t) {
  const tot = 1 - TRAP_A;
  if (t < TRAP_A) return t * t / (2 * TRAP_A) / tot;
  if (t > 1 - TRAP_A) { const u = 1 - t; return 1 - u * u / (2 * TRAP_A) / tot; }
  return (t - TRAP_A / 2) / tot;
}

/* ═════════════════════ Schildkröte ═════════════════════ */
function createTurtle(W0, hd0) {
  const S = [{ x: 0, z: 0, h: 0, h2: 0, w: W0, hd: hd0, s: 0 }];
  const fl = [], sf = [];
  const cells = new Map();
  const overs = [];
  const key = (ix, iz) => ix * 100003 + iz;
  function addCell(i) {
    const p = S[i];
    const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i);
  }
  addCell(0);

  /**
   * 0 = kein Konflikt, 1 = Überschneidung, 2 = erlaubte Überführung. j = Index der älteren Stützstelle (für ihre Flags).
   * Liegen zwei Bahnstücke auf verschiedener Höhe nebeneinander, wächst der nötige Abstand mit dem Höhenunterschied (Hang ≈ 1 : 1
   * statt einer senkrechten Wand zwischen den Ebenen) – außer bei einer echten Überführung (genug Höhe, Überführung erlaubt).
   */
  function conflict(c, o, overOK, j) {
    const rs = c.w / 2 + o.w / 2 + 2 * MARG;
    if (c.s - o.s < PI * rs * 0.5 + 1.2) return 0;            // Nachbarn auf dem Pfad
    const dx = c.x - o.x, dz = c.z - o.z, d2 = dx * dx + dz * dz, dh = Math.abs(c.h - o.h);
    const rsH = rs + Math.min(SEP_MAX, Math.max(0, dh - 0.5) * SEP_K);
    if (d2 >= rsH * rsH) return 0;
    const over = overOK && dh >= CLEAR_OVER && (j == null || !(((fl[j] | 0) | (fl[j - 1] | 0)) & NO_OVER));
    if (d2 < rs * rs) return over ? 2 : 1;
    return over ? 0 : 1;                                        // zu steiler Hang zwischen zwei Ebenen
  }
  function check(c, tmp, upto, overOK, found) {
    const ix = Math.floor(c.x / CELL), iz = Math.floor(c.z / CELL);
    const rr = Math.ceil((c.w / 2 + 2.6 + 2 * MARG + SEP_MAX) / CELL);
    for (let a = -rr; a <= rr; a++) for (let b = -rr; b <= rr; b++) {
      const arr = cells.get(key(ix + a, iz + b));
      if (!arr) continue;
      for (const j of arr) {
        const r = conflict(c, S[j], overOK, j);
        if (r === 1) return false;
        if (r === 2) found.push(j);
      }
    }
    for (let k = 0; k < upto; k++) {
      const r = conflict(c, tmp[k], overOK);
      if (r === 1) return false;
    }
    return true;
  }

  /** Führt ein Modul aus. stepper(k, n) → [Kursänderung, Schrittlänge]. */
  function run(n, stepper, o = {}) {
    const b = S[S.length - 1];
    let x = b.x, z = b.z, hd = b.hd, s = b.s;
    const h0 = b.h2, w0 = b.w, w1 = o.w != null ? o.w : w0, dh = o.dh || 0;
    const tmp = [];
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const [dth, len] = stepper(k, n);
      const mid = hd + dth / 2;
      x += len * dcos(mid); z += len * dsin(mid); hd += dth; s += len;
      const e = o.ease === 'lin' ? t : o.ease === 'quad' ? t * t : o.ease === 'smooth' ? smooth(t) : trap(t);
      let h = h0 + dh * e;
      if (o.humps) { const sv = dsin(PI * o.humps.n * t); h += o.humps.amp * sv * sv; }
      // Wellen: Kuppe und Mulde im Wechsel (jede Welle beginnt und endet waagerecht)
      if (o.waves) { const q = o.waves.n * t, kq = Math.min(o.waves.n - 1, Math.floor(q)), sv = dsin(PI * q); h += o.waves.amp * o.waves.s * (kq % 2 ? -1 : 1) * sv * sv; }
      const wt = o.wEase === 'early' ? smooth(Math.min(1, t * 2.2)) : smooth(t);
      // Steilkurve: Querneigung bk = Höhe des linken Rands über der Mitte (rechts −bk). Außen höher; weich ein- und ausgeblendet,
      // Anfang und Ende des Moduls sind eben (Anschluss an die Nachbarstücke)
      let bk = 0;
      if (o.bank && dth) { const env = smooth(Math.min(1, t * 3)) * smooth(Math.min(1, (1 - t) * 3)); bk = -(dth > 0 ? 1 : -1) * o.bank * env; }
      tmp.push({ x, z, h, h2: h, w: lerp(w0, w1, wt), hd, s, bk });
    }
    const overOK = !o.noOver && !((o.flags | 0) & NO_OVER) && !!(o.over || api.allowOver);
    const found = [];
    for (let k = 0; k < tmp.length; k++) {
      const f = [];
      if (!check(tmp[k], tmp, Math.max(0, k - 1), overOK, f)) return null;
      if (f.length) found.push([S.length + k, f]);
    }
    const i0 = S.length - 1;
    for (const p of tmp) { S.push(p); addCell(S.length - 1); fl.push(o.flags | 0); sf.push(o.surf | 0); }
    for (const [ci, list] of found) overs.push([ci, list]);
    return [i0, S.length - 1];
  }
  function straight(L, o) {
    const n = Math.max(1, Math.round(L / DS));
    return run(n, () => [0, L / n], o);
  }
  function arc(r, ang, o) {
    const n = Math.max(2, Math.round(Math.abs(ang) * r / DS));
    const dth = ang / n, len = 2 * r * dsin(Math.abs(dth) / 2);
    return run(n, () => [dth, len], { ...o, flags: (o && o.flags || 0) | F.CURVE });
  }
  function drop(d) {
    const p = S[S.length - 1];
    p.h2 = p.h - d; p.drop = d;
  }
  function undrop() {
    const p = S[S.length - 1];
    p.h2 = p.h; p.drop = 0;
  }
  function truncate(len) {
    S.length = len; fl.length = len - 1; sf.length = len - 1;
    for (const [k, a] of cells) { const b = a.filter(i => i < len); if (b.length) cells.set(k, b); else cells.delete(k); }
    for (let i = overs.length - 1; i >= 0; i--) if (overs[i][0] >= len) overs.splice(i, 1);
  }
  const api = { S, fl, sf, overs, run, straight, arc, drop, undrop, truncate, allowOver: false, get last() { return S[S.length - 1]; } };
  return api;
}

/* ═════════════════════ Kontext + Module ═════════════════════ */
function makeCtx(seed, attempt, opts) {
  const D = DIFFS[opts.diff] || DIFFS[1];
  const B = BIOMES[opts.biome] || BIOMES.forest;
  const st = B.style || STYLE0;
  const rng = namespaced((seed + Math.imul(attempt, 7919)) >>> 0, 'layout-v' + GEN_VERSION);
  const W = range(rng, D.w[0], D.w[1]);
  const T = createTurtle(W, range(rng, 0, TAU));
  T.allowOver = !!st.over;
  const slots = [];
  // Höhenband: die Bahn bleibt (weich) zwischen lo und hi; bias verschiebt es nach unten (Abfahrt) oder oben (Aufstieg)
  const relief = st.relief * RELIEF_D[D.id];
  const lo = -relief * (1 - st.bias), hi = relief * (1 + st.bias);
  // Kompaktheit: ab diesem Abstand zur Bahnmitte lenken Füllstrecken zurück (wächst mit Bahnlänge und -breite)
  const Rc = st.compact * Math.sqrt((D.len[0] + D.len[1]) / 2 / 30) * Math.sqrt(W / 2.5);
  // Zufälliger Elementmix je Bahn: Jede Hindernis-/Zonenart bekommt einen eigenen Faktor, damit nicht jede Bahn aus denselben
  // Pfosten, Blöcken und Felsen besteht (eigener Zufallsstrom: ändert den Bahnverlauf nicht).
  const prng = namespaced((seed + Math.imul(attempt, 104729)) >>> 0, 'palette-v' + GEN_VERSION);
  const pal = {};
  const PAL_KEYS = ['post', 'block', 'rock', 'bumper', 'funnel', 'chicane', 'spring', 'sand', 'ice', 'water', 'boost', 'conveyor', 'wind',
    'windmill', 'spinner', 'pendulum', 'slider', 'gate', 'orbiter'];
  for (const k of PAL_KEYS) { const u = prng(); pal[k] = 0.05 + 2.6 * u * u; }   // quadratisch: wenige Arten stark, die meisten schwach
  // Arten, die auf den letzten Bahnen des Matches vorkamen (opts.av, vom Host mitgeschickt), werden hier seltener
  for (const k of (Array.isArray(opts.av) ? opts.av.slice(0, 16) : [])) if (pal[k] != null) pal[k] *= 0.3;
  const C = {
    D, B, st, rng, W, T, slots, pal, cx: 0, cz: 0, sign: chance(rng, 0.5) ? 1 : -1, feats: new Set(), centers: [], lo, hi, Rc,
    rMin(w) { return (w || W) / 2 + 0.42; },
    mark(kind, r) { if (r) slots.push({ kind, i0: r[0], i1: r[1] }); return r; },
    straight(L, o = {}, kind) { return C.mark(kind, T.straight(L, o)); },
    /** Bogen; probiert beide Richtungen und notfalls kleinere Winkel (o.exact: nur den vollen Winkel). */
    turn(r, angAbs, o = {}, kind, prefer) {
      const s0 = prefer || (chance(rng, 0.62) ? -C.sign : C.sign);
      const { exact, ...oo } = o;
      // Steigung am Innenrand begrenzen: Dort ist der Weg kürzer (Radius r − w/2), die Steigung also steiler als auf der Mittellinie.
      // Ohne Grenze wird der Innenrand enger, ansteigender Kurven bis 3× so steil – der Ball rutscht hinunter oder hebt bergauf ab.
      if (oo.dh) {
        const ri = Math.max(0.3, r - (oo.w != null ? oo.w : T.last.w) / 2), peak = oo.ease === 'lin' ? 1 : 1.28;
        const cap = D.slope * 1.12 * ri * angAbs / peak;
        if (Math.abs(oo.dh) > cap) oo.dh = Math.sign(oo.dh) * cap;
      }
      for (const f of exact ? [1] : [1, 0.7, 0.45]) for (const s of [s0, -s0]) {
        // bei kleinerem Winkel auch die Höhenänderung anteilig (gleiche Steigung)
        const res = T.arc(r, s * angAbs * f, f === 1 ? oo : { ...oo, dh: (oo.dh || 0) * f });
        if (res) { C.sign = s; return C.mark(kind, res); }
      }
      return null;
    },
    /** Höhenänderung über L bei voller erlaubter Steigung (Trapezprofil: Spitze ≈ D.slope × frac). */
    slopeDh(L, frac = 1) { return D.slope * L * 0.78 * frac; },
    /**
     * Richtung der nächsten Steigung (+1 = bergauf). Mit Gedächtnis: Die Bahn steigt über mehrere Stücke an, bis sie oben im
     * Höhenband ist, und fällt dann wieder ab (statt zufällig hin und her zu pendeln) → echte Anstiege und Abfahrten.
     */
    dir() {
      const h = T.last.h2, span = Math.max(0.6, C.hi - C.lo), pos = (h - C.lo) / span;
      if (!C.vd) C.vd = chance(rng, Math.max(0.1, Math.min(0.9, 1 - pos))) ? 1 : -1;
      else if (C.vd > 0 && pos > 0.86) C.vd = -1;
      else if (C.vd < 0 && pos < 0.14) C.vd = 1;
      else if (chance(rng, 0.1)) C.vd = -C.vd;
      return C.vd;
    },
    /** Höhenänderung für ein Stück der Länge L (Anteil fr der erlaubten Steigung), im Höhenband gehalten. */
    vdh(L, fr = [0.55, 1], sgn) {
      const s = sgn || C.dir();
      const dh = s * range(rng, fr[0], fr[1]) * C.slopeDh(L) * st.steep;
      const h = T.last.h2;
      return Math.max(Math.min(0, C.lo - 0.25 - h), Math.min(Math.max(0, C.hi + 0.25 - h), dh));
    },
    /** Wellen: Kuppe und Mulde im Wechsel (n Wellen), optional mit Gesamtsteigung dh. o.s: erste Welle hinauf (+1) oder hinab (−1). */
    waves(L, o = {}) {
      const n = L > 6.6 ? irange(rng, 2, 3) : L > 4 ? 2 : 1;
      const dh = o.dh || 0;
      const budget = D.slope * 1.18 - 1.3 * Math.abs(dh) / L;      // Wellenflanke + Gesamtsteigung bleiben unter der Prüfgrenze
      const amp = Math.min(range(rng, 0.24, 0.46) * st.waveAmp, budget * L / (PI * n));
      if (amp < 0.07) return C.straight(L, { dh, flags: F.NOOBST }, 'humps');
      const s = o.s || (T.last.h2 < (C.lo + C.hi) / 2 ? 1 : chance(rng, 0.5) ? 1 : -1);
      const r = C.straight(L, { dh, waves: { n, amp, s }, flags: F.NOOBST }, 'humps');
      if (r) C.feats.add('waves');
      return r;
    },
    hill(L) { return C.waves(L, { s: 1 }); },
    dip(L) { return C.waves(L, { s: -1 }); },
    /** Stufe: kurzer Anlauf, senkrechter Absatz nach unten, Landefläche mit hohen Banden. */
    step() {
      if (!C.straight(range(rng, 1.3, 2.0), { flags: F.NOOBST })) return false;
      T.drop(range(rng, 0.28, D.id >= 2 ? 0.58 : 0.42));
      if (!C.straight(range(rng, 2.2, 3.0), { flags: F.LANDING | F.HIGH | F.NOOBST })) { T.undrop(); return false; }
      C.feats.add('drop');
      return true;
    },
    /** Lage zur Mitte der bisherigen Bahn: out = zu weit draußen und weiter auf dem Weg nach außen; toward = Drehsinn zur Mitte. */
    where() {
      const S = T.S; let sx = 0, sz = 0;
      for (let i = 0; i < S.length; i += 2) { sx += S[i].x; sz += S[i].z; }
      const n = Math.ceil(S.length / 2), L0 = T.last, ox = L0.x - sx / n, oz = L0.z - sz / n, d = Math.sqrt(ox * ox + oz * oz);   // (sqrt ist IEEE-exakt; hypot kann je Browser abweichen)
      const tx = dcos(L0.hd), tz = dsin(L0.hd);
      const cross = tx * oz - tz * ox;                              // > 0: Drehung im positiven Sinn führt von der Mitte weg
      const away = Math.abs(cross) > 0.15 * d ? (cross > 0 ? 1 : -1) : 0;
      const outward = tx * ox + tz * oz > -0.25 * d;
      return { d, out: d > C.Rc && outward, toward: away ? -away : (chance(rng, 0.5) ? 1 : -1), away };
    },
    /** Lockere Füllstrecke aus Geraden, Bögen, Wellen, Stufen und Steilkurven – je nach Welt gewichtet, kompakt gehalten. */
    wander(L, o = {}) {
      let done = 0, guard = 0;
      const fp = D.id === 0 ? 0.6 : 1;
      while (done < L - 0.5 && guard++ < 14) {
        const rest = L - done;
        const w = T.last.w, s0 = T.last.s;
        const pos = C.where();
        const lowRoom = T.last.h2 - (C.lo - 0.2);
        const kind = rest < 2 ? 'straight' : weighted(rng, [
          ['wave', rest > 3.8 ? st.waves * fp : 0],
          ['step', rest > 4 && lowRoom > 0.5 ? st.steps * fp : 0],
          ['straight', pos.out ? 0.3 : 0.85],
          ['turn', pos.out ? 2.6 : 1],
          ['bank', C.feats.has('banked') ? 0 : st.bank * 0.6 * (pos.out ? 3 : 1.4)],
        ]);
        let ok;
        if (kind === 'wave') {
          const len = Math.min(rest, range(rng, 4.4, 7.6));
          ok = C.waves(len, { dh: chance(rng, st.slopeP * 0.6) ? C.vdh(len, [0.2, 0.45]) : 0 });
        } else if (kind === 'step') {
          ok = C.step();
        } else if (kind === 'straight') {
          const len = Math.min(rest, range(rng, st.straightL[0], st.straightL[1]));
          const dh = chance(rng, st.slopeP) ? C.vdh(len, [0.55, 1]) : 0;
          // gelegentlich engere/weitere Stelle (Breite ändert sich weich)
          const wf = D.id >= 1 && chance(rng, 0.4) ? range(rng, 0.86, 1.14) : 1;
          ok = C.straight(len, { dh, w: Math.max(D.w[0] * 0.9, Math.min(D.w[1] * 1.12, (o.w || W) * wf)) }, 'any');
        } else {
          const bank = kind === 'bank';
          const r = range(rng, C.rMin(w) + st.turnR[0] + (bank ? 0.5 : 0), C.rMin(w) + st.turnR[1] + (bank ? 0.9 : 0));
          let ang = range(rng, st.turnA[0], Math.min(172, st.turnA[1] + (D.id >= 2 ? 15 : 0))) * DEG;
          if (pos.out) ang = Math.max(ang, range(rng, 95, 155) * DEG);       // zurück zur Mitte: kräftig einlenken
          if (bank) ang = Math.max(ang, 100 * DEG);
          const dh = chance(rng, st.slopeP) ? C.vdh(r * ang, bank ? [0.15, 0.4] : [0.45, 0.95]) : 0;
          const pref = pos.out ? (chance(rng, 0.88) ? pos.toward : undefined) : (pos.away && chance(rng, 0.35) ? pos.away : undefined);
          const oo = bank ? { bank: Math.min(0.44, w * range(rng, 0.12, 0.15)), flags: F.BANK | F.NOOBST, dh } : { dh, w: o.w || W };
          ok = C.turn(r, ang, oo, bank ? 'banked' : 'curve', pref);
          if (ok && bank) C.feats.add('banked');
        }
        if (ok) done += T.last.s - s0;
        else return done > L * 0.5;
      }
      return true;
    },
  };
  return C;
}

/* Archetypen: jeweils der charakteristische Kern einer Bahn. */
const ARCH = {
  straight(C) {
    const { rng, st } = C;
    if (!C.straight(range(rng, 1.5, 2.5))) return false;
    if (chance(rng, 0.65) && !C.waves(range(rng, 4.6, 6.8))) return false;
    const L = range(rng, 7, 10);
    if (!C.straight(L, { dh: chance(rng, st.slopeP) ? C.vdh(L, [0.45, 0.9]) : 0 }, 'chicane')) return false;
    return !!C.turn(range(rng, 3, 6), range(rng, 25, 55) * DEG, {}, 'curve');
  },
  scurve(C) {
    const { rng, W, st } = C;
    if (!C.straight(range(rng, 1.5, 3))) return false;
    for (let k = 0; k < (C.D.id >= 2 ? 3 : 2); k++) {
      const r = range(rng, C.rMin() + 0.4, C.rMin() + 3), ang = range(rng, 65, 115) * DEG;
      if (!C.turn(r, ang, { dh: chance(rng, st.slopeP + 0.2) ? C.vdh(r * ang, [0.55, 1]) : 0 }, 'curve', k ? -C.sign : undefined)) return false;
      if (k === 0 && chance(rng, 0.5)) { if (!C.waves(range(rng, 4.2, 6.2))) return false; }
      else if (!C.straight(range(rng, 1.8, 3.2), { w: W }, 'chicane')) return false;
    }
    return true;
  },
  /** Serpentinen: Kehren hinauf ODER hinab (je nach Lage im Höhenband). */
  serpentine(C) {
    const { rng, W, D } = C;
    if (!C.straight(range(rng, 2, 3.2), {}, 'chicane')) return false;
    const n = D.id >= 2 ? irange(rng, 2, 3) : 2;
    const dir = C.dir();
    let s = chance(rng, 0.5) ? 1 : -1;
    for (let k = 0; k < n; k++) {
      const r = C.rMin() + range(rng, 0.35, 0.85);            // etwas weiter: gestaffelte Ebenen brauchen Platz für den Hang dazwischen
      if (!C.turn(r, range(rng, 172, 186) * DEG, { dh: C.vdh(PI * r, [0.3, 0.6], dir) }, 'hairpin', s)) return false;
      const L = range(rng, 2.6, 4.4);
      if (!C.straight(L, { dh: C.vdh(L, [0.5, 1], dir), w: W }, 'chicane')) return false;
      s = -C.sign;
    }
    C.feats.add(dir > 0 ? 'climb' : 'serpentine');
    return true;
  },
  loop(C) {
    const { rng, st } = C;
    if (!C.straight(range(rng, 1.8, 3))) return false;
    const r = range(rng, 3.4, 4.8), ang = range(rng, 200, 238) * DEG;
    const res = C.turn(r, ang, { dh: chance(rng, st.slopeP + 0.2) ? C.vdh(r * ang, [0.45, 0.85]) : 0 }, 'loop');
    if (!res) return false;
    const loopSign = C.sign;
    // Mittelpunkt des Bogens als Schmuckstück (Teich, Mühle, Baum …)
    const a = C.T.S[res[0]], hdn = a.hd + C.sign * PI / 2;
    C.centers.push({ x: a.x + r * dcos(hdn), z: a.z + r * dsin(hdn), h: Math.max(a.h2, C.T.last.h2), r: r - C.T.S[res[0]].w / 2 - 0.4 });
    // Gegenbogen: weg von der Zufahrt
    if (!C.turn(range(rng, C.rMin() + 0.4, C.rMin() + 1.8), range(rng, 75, 110) * DEG, {}, 'curve', -loopSign)) return false;
    C.sign = -loopSign;
    C.feats.add('loop');
    return true;
  },
  /** Spirale: windet sich hinab oder hinauf und kreuzt dabei die eigene Zufahrt. */
  spiral(C) {
    const { rng, T } = C;
    if (!C.straight(range(rng, 1.8, 3))) return false;
    const r = C.W + MARG * 2 + range(rng, 0.35, 1.0);
    const ang = range(rng, 6.4, 7.4);
    // Bei ~270° kreuzt die Spirale die eigene Zufahrt: bis dahin muss sie CLEAR_OVER tiefer (bzw. höher) liegen.
    const dh = (CLEAR_OVER + 0.08) * ang / 4.45;
    const dir = C.dir();
    const res = C.turn(r, ang, { dh: dir * dh, ease: 'lin', over: true, exact: true }, 'spiral');
    if (!res || Math.abs(C.T.S[res[1]].hd - C.T.S[res[0]].hd) < 6) return false;
    C.feats.add('spiral');
    T.allowOver = true;   // Ausfahrt darf unter (bzw. über) der ersten Windung hindurch
    return true;
  },
  /** Terrassen: Stufen hinab, dazwischen oft eine Rampe wieder hinauf. */
  terraces(C) {
    const { rng, D, T } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    const n = D.id >= 2 ? irange(rng, 2, 3) : irange(rng, 1, 2);
    for (let k = 0; k < n; k++) {
      if (!C.straight(range(rng, 1.6, 2.6), { flags: F.NOOBST })) return false;
      T.drop(range(rng, 0.3, D.id >= 2 ? 0.65 : 0.45));
      if (!C.straight(range(rng, 2.2, 3.2), { flags: F.LANDING | F.HIGH | F.NOOBST })) return false;
      if (k < n - 1) {
        const r = range(rng, C.rMin() + 0.3, C.rMin() + 2.4), ang = range(rng, 50, 110) * DEG;
        const up = chance(rng, 0.6) || T.last.h2 < C.lo + 0.4;
        if (!C.turn(r, ang, { dh: up ? C.vdh(r * ang, [0.7, 1], 1) : 0 }, 'curve')) return false;
        if (up) C.feats.add('ramp');
      }
    }
    C.feats.add('drop');
    return true;
  },
  /** Rampen & Wellen: steil hinauf (oder hinab), Wellen, und in Gegenrichtung zurück. */
  ramps(C) {
    const { rng } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    const dir = C.dir();
    const L1 = range(rng, 5.5, 8);
    if (!C.straight(L1, { dh: C.vdh(L1, [0.85, 1], dir), flags: F.NOOBST }, dir > 0 ? 'uphill' : 'downhill')) return false;
    if (!C.turn(range(rng, C.rMin() + 0.4, C.rMin() + 2.6), range(rng, 50, 110) * DEG, {}, 'curve')) return false;
    if (!C.waves(range(rng, 5, 7.8), { s: -dir })) return false;
    const L3 = range(rng, 3.5, 5);
    if (!C.straight(L3, { dh: C.vdh(L3, [0.6, 1], -dir) }, 'chicane')) return false;
    C.feats.add('ramp');
    return true;
  },
  jump(C) {
    const { rng, D, W } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    const L = range(rng, 3, 4.2);
    if (!C.straight(L, { dh: -C.slopeDh(L, 0.9), flags: F.NOOBST }, 'runup')) return false;
    // Extrem: manchmal statt Schanze eine Fähre (bewegliche Plattform) über die Lücke
    C.useMover = D.id >= 3 && chance(rng, 0.4);
    const kl = range(rng, 1.3, 1.6), rise = C.useMover ? 0 : range(rng, 0.3, 0.4);
    if (!C.straight(kl, { dh: rise, ease: 'quad', flags: (C.useMover ? 0 : F.KICKER) | F.NOOBST, surf: SURF_ID.wood, w: W * 0.9 })) return false;
    const gl = D.id <= 1 ? range(rng, 0.9, 1.25) : C.useMover ? range(rng, 1.4, 1.8) : range(rng, 1.4, D.id >= 3 ? 2.2 : 1.9);
    const gap = C.straight(gl, { dh: C.useMover ? -0.12 : -range(rng, 0.45, 0.6), ease: 'lin', flags: F.GAP | F.NOOBST, w: W * 0.9 });
    if (!gap) return false;
    C.mark('gap', gap);
    C.T.last.h2 = C.T.last.h; // Landefläche beginnt auf Höhe der Lücke
    if (!C.straight(range(rng, 3.4, 4.4), { flags: F.LANDING | F.HIGH | F.NOOBST, w: W * 1.05 })) return false;
    C.feats.add('jump');
    return true;
  },
  split(C) {
    const { rng, W } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    if (!C.wander(range(rng, 1.5, 3.5))) return false;
    const W2 = Math.min(4.8, W * 2.05 + 0.4);
    if (!C.straight(1.6, { w: W2, flags: F.NOOBST })) return false;
    const r = W2 / 2 + range(rng, 1.4, 2.8);
    const res = C.turn(r, range(rng, 70, 125) * DEG, { w: W2, flags: F.SPLIT | F.NOOBST }, 'split');
    if (!res) return false;
    C.splitSign = C.sign;
    if (!C.straight(1.6, { w: W, flags: F.NOOBST })) return false;
    C.feats.add('split');
    return true;
  },
  tunnel(C) {
    const { rng } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    if (!C.wander(range(rng, 1.5, 3))) return false;
    const L = range(rng, 4.5, 7.5);
    const res = chance(rng, 0.5)
      ? C.straight(L, { flags: F.TUNNEL, dh: C.vdh(L, [0.2, 0.7]) }, 'tunnel')
      : C.turn(range(rng, C.rMin() + 2, C.rMin() + 4.5), range(rng, 45, 80) * DEG, { flags: F.TUNNEL }, 'tunnel');
    if (!res) return false;
    C.feats.add('tunnel');
    return true;
  },
  bridge(C) {
    const { rng, W } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    if (!C.wander(range(rng, 1.5, 3))) return false;
    if (!C.straight(0.8, { w: Math.max(1.4, W * 0.82) })) return false;
    const L = range(rng, 4, 6.5);
    const res = C.straight(L, { flags: F.BRIDGE | F.NOOBST, surf: SURF_ID.wood, humps: { n: 1, amp: 0.12 } }, 'bridge');
    if (!res) return false;
    if (!C.straight(0.8, { w: W })) return false;
    C.feats.add('bridge');
    return true;
  },
  gauntlet(C) {
    const { rng, W } = C;
    if (!C.straight(range(rng, 1.6, 2.4))) return false;
    if (!C.straight(range(rng, 3.4, 4.4), { w: W }, 'moving')) return false;
    const r = range(rng, C.rMin() + 0.6, C.rMin() + 3), ang = range(rng, 60, 110) * DEG;
    if (!C.turn(r, ang, { dh: C.vdh(r * ang, [0.6, 1]) }, 'curve')) return false;
    if (!C.straight(range(rng, 3.4, 4.4), { w: W }, 'moving')) return false;
    C.feats.add('gauntlet');
    return true;
  },
  /** Steilkurven: Bögen, deren Außenrand höher liegt (der Ball läuft an der Wand hoch statt abzuprallen), dazwischen eine Mulde. */
  banked(C) {
    const { rng, D, W, st } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    const n = chance(rng, D.id >= 2 ? 0.35 : 0.2) ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const r = C.rMin() + range(rng, 0.7, 2.4), ang = range(rng, 110, 175) * DEG;
      const bank = Math.min(0.44, W * range(rng, 0.12, 0.15));    // Querneigung bis ~17°: deutlich sichtbar, der Ball läuft außen hoch
      if (!C.turn(r, ang, { bank, flags: F.BANK | F.NOOBST, dh: chance(rng, st.slopeP + 0.15) ? C.vdh(r * ang, [0.3, 0.6]) : 0 }, 'banked', k ? -C.sign : undefined)) return false;
      if (k < n - 1) { if (!(chance(rng, 0.55) ? C.dip(range(rng, 3.6, 5.2)) : C.straight(range(rng, 1.8, 3), { w: W }, 'chicane'))) return false; }
    }
    if (!C.straight(range(rng, 1.6, 2.6), { w: W }, 'chicane')) return false;
    C.feats.add('banked');
    return true;
  },
  /** Große U-Kurve mit breitem Abstand zwischen Hin- und Rückspur: Platz für eine Abkürzungsrampe (siehe shortcut.js). */
  uturn(C) {
    const { rng, W } = C;
    if (!C.straight(range(rng, 1.8, 2.6))) return false;
    const L1 = range(rng, 4.4, 6.2);
    if (!C.straight(L1, { w: W, dh: chance(rng, 0.75) ? C.vdh(L1, [0.5, 1]) : 0 }, 'chicane')) return false;
    const gap = range(rng, 2.4, 3.4);
    if (!C.turn((W + gap) / 2, range(rng, 176, 184) * DEG, { w: W }, 'hairpin')) return false;
    const L2 = range(rng, 4.2, 6);
    if (!C.straight(L2, { w: W, dh: chance(rng, 0.6) ? C.vdh(L2, [0.4, 0.9]) : 0 }, 'chicane')) return false;
    C.feats.add('uturn');
    return true;
  },
  /**
   * Überführung: Anlauf geradeaus, dann ein ¾-Kreis, der gleichmäßig steigt (oder fällt), und auf einer Brücke über
   * (bzw. durch eine Unterführung unter) den eigenen Anlauf hinweg. Kreuzt die Bahn nicht wirklich, gilt der Versuch nicht.
   */
  crossover(C) {
    const { rng, D, T } = C;
    if (!C.straight(range(rng, 1.0, 2.0))) return false;
    const n0 = T.overs.length;
    const dir = C.dir();
    const ang = range(rng, 262, 280) * DEG;
    // Radius so, dass der Kreis an der Kreuzung genug Höhe gewonnen hat (Δh ≥ CLEAR_OVER + Reserve) und die gleichmäßige
    // Steigung auch am Innenrand (Radius r − W/2) im Rahmen bleibt
    const kAt = r => Math.min(D.slope * 0.95, D.slope * 1.1 * (r - C.W / 2) / r);
    let r = C.rMin() + 0.5;
    while (r < 5.2 && r * kAt(r) * 1.5 * PI < CLEAR_OVER + 0.5) r += 0.1;
    r *= range(rng, 1.0, 1.08);
    const k = kAt(r);
    if (r > 5.6 || r * k * ang < CLEAR_OVER + 0.45) return false;
    const L1 = r + range(rng, 3.4, 4.6);
    if (!C.straight(L1, { w: C.W }, 'chicane')) return false;
    if (!C.turn(r, ang, { dh: dir * k * r * ang, ease: 'lin', over: true, exact: true }, 'loop')) return false;
    // Brücke bzw. Unterführung: eben, quer über den Anlauf und ein Stück darüber hinaus
    if (!C.straight(r + C.W + 2 * MARG + range(rng, 0.6, 1.4), { over: true, w: C.W }, 'crossX')) return false;
    if (T.overs.length === n0) return false;
    T.allowOver = true;
    C.feats.add('crossover');
    return true;
  },
  teleport(C) {
    const { rng, W } = C;
    if (!C.straight(range(rng, 3, 4.2), {}, 'teleA')) return false;
    const r = C.rMin() + range(rng, 0.2, 0.8);
    if (!C.turn(r, range(rng, 170, 185) * DEG, {}, 'hairpin')) return false;
    if (!C.straight(range(rng, 3, 4.6), { w: W }, 'chicane')) return false;
    if (!C.turn(r, range(rng, 170, 185) * DEG, {}, 'hairpin', -C.sign)) return false;
    if (!C.straight(range(rng, 2.6, 3.4), { w: W }, 'teleB')) return false;
    C.feats.add('teleport');
    return true;
  },
};

/* ═════════════════════ Spielelemente ═════════════════════ */
function slotRange(C, sl) { const S = C.T.S; return [S[sl.i0].s, S[sl.i1].s]; }
function idxAt(S, s) {
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m].s <= s) lo = m; else hi = m; }
  return lo;
}
function widthAt(S, s) { const i = idxAt(S, s), a = S[i], b = S[Math.min(i + 1, S.length - 1)]; const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0; return lerp(a.w, b.w, t); }
function rangeFlags(C, s0, s1) {
  const S = C.T.S; let f = 0;
  for (let i = idxAt(S, s0); i < S.length - 1 && S[i].s < s1; i++) f |= C.T.fl[i] | (S[i + 1].drop ? F.NOOBST : 0);
  return f;
}
/** Größte Steigung (Betrag) zwischen s0 und s1 – Stufen (drop) zählen nicht, die sind senkrecht und eigens markiert. */
function rangeSlope(C, s0, s1) {
  const S = C.T.S; let m = 0;
  for (let i = idxAt(S, s0); i < S.length - 1 && S[i].s < s1; i++) m = Math.max(m, Math.abs(S[i + 1].h - S[i].h2) / Math.max(1e-3, S[i + 1].s - S[i].s));
  return m;
}
function rangeTurn(C, s0, s1) {
  const S = C.T.S; return Math.abs(S[idxAt(S, s1)].hd - S[idxAt(S, s0)].hd);
}

function placeAll(C, spec) {
  const { rng, D, B, T } = C;
  const S = T.S;
  const used = [];                                  // belegte s-Bereiche
  const sEnd = S[S.length - 1].s;
  const teeEnd = 2.0, greenStart = spec.greenS;
  const free = (s0, s1, pad = 0.7) => s0 > teeEnd && s1 < greenStart - 0.3 && used.every(u => s1 + pad < u[0] || s0 - pad > u[1]);
  const okFlags = (s0, s1, bad) => !(rangeFlags(C, s0, s1) & bad);
  const BAD = F.NOOBST | F.GAP | F.KICKER | F.TEE | F.GREEN | F.LANDING | F.OVER | F.UNDER | F.BANK;
  const slotsOf = (...kinds) => C.slots.filter(s => kinds.includes(s.kind));
  const findSpot = (kinds, len, bad = BAD, maxTurn = 9, tries = 14, maxSlope = 9) => {
    const cand = slotsOf(...kinds);
    for (let k = 0; k < tries && cand.length; k++) {
      const sl = pick(rng, cand);
      const [a, b] = slotRange(C, sl);
      if (b - a < len + 0.2) continue;
      const s0 = range(rng, a + 0.1, b - len - 0.1);
      if (!free(s0, s0 + len) || !okFlags(s0, s0 + len, bad) || rangeTurn(C, s0, s0 + len) > maxTurn || rangeSlope(C, s0 - 0.3, s0 + len + 0.3) > maxSlope) continue;
      return s0;
    }
    return null;
  };
  const take = (s0, s1) => used.push([s0, s1]);
  const allSlots = ['any', 'chicane', 'curve', 'moving', 'uphill', 'humps', 'loop', 'hairpin', 'spiral', 'teleA', 'teleB', 'tunnel', 'runup'];

  // Teleporter (Abkürzung)
  if (TELEPORTS_ON && (C.feats.has('teleport') || (D.id >= 1 && chance(rng, 0.12 * (B.likes.teleport || 0)) && sEnd > 18))) {
    const sa = findSpot(C.feats.has('teleport') ? ['teleA'] : ['any', 'chicane'], 1.4, BAD, 0.6);
    if (sa != null) {
      const wa = widthAt(S, sa + 0.7), sideA = chance(rng, 0.5) ? 1 : -1;
      const ua = sideA * (wa / 2 - 0.42);
      const sbCand = slotsOf(C.feats.has('teleport') ? 'teleB' : 'chicane').filter(sl => S[sl.i0].s > sa + 8);
      if (sbCand.length) {
        const sl = pick(rng, sbCand);
        const [a, b] = slotRange(C, sl);
        const sb = Math.min(b - 0.6, Math.max(a + 0.6, (a + b) / 2));
        if (free(sb - 0.5, sb + 0.5, 0.3)) {
          spec.tele.push({ a: [sa + 0.7, ua], b: [sb, 0] });
          take(sa, sa + 1.4); take(sb - 0.5, sb + 0.5);
          // Schutzpfosten vor dem Portal: Präzision gefragt
          if (D.id >= 2) spec.obst.push({ t: 'post', s: sa + 0.15, u: ua - sideA * 0.42, r: 0.12 });
        }
      }
    }
  }

  // Bewegliche Hindernisse
  const nMov = irange(rng, D.moving[0], D.moving[1]) + (C.feats.has('gauntlet') ? 1 : 0);
  for (let k = 0; k < nMov; k++) {
    const type = weighted(rng, [['windmill', 1.2 * (B.likes.windmill || 0.5) * C.pal.windmill], ['spinner', C.pal.spinner], ['pendulum', 0.9 * C.pal.pendulum], ['slider', C.pal.slider], ['gate', 0.8 * C.pal.gate], ['orbiter', 0.8 * C.pal.orbiter]]);
    const len = type === 'windmill' ? 1.6 : type === 'spinner' || type === 'orbiter' ? 2 : 1.2;
    const s0 = findSpot(['moving', 'chicane', 'any', 'curve'], len, BAD | F.TUNNEL | F.BRIDGE | F.SPLIT, type === 'spinner' || type === 'orbiter' ? 0.9 : 0.35);
    if (s0 == null) continue;
    const sc = s0 + len / 2, w = widthAt(S, sc);
    if (w < 1.45) continue;
    const per = range(rng, 3.2, 5.8) / (1 + D.id * 0.12);
    const ph = range(rng, 0, 1);
    let o = null;
    if (type === 'windmill') o = { t: 'windmill', s: sc, open: Math.max(0.62, Math.min(1.0, D.minGap + 0.3)), per: per * 1.25, ph };
    if (type === 'spinner') o = { t: 'spinner', s: sc, u: 0, len: Math.min(w * 0.72, w / 2 + 0.6), per, ph, dir: chance(rng, 0.5) ? 1 : -1 };
    if (type === 'pendulum') o = { t: 'pendulum', s: sc, amp: w / 2 - 0.3, r: 0.2, per, ph };
    if (type === 'slider') o = { t: 'slider', s: sc, len: Math.min(w * 0.55, 1.2), per, ph };
    if (type === 'gate') o = { t: 'gate', s: sc, per: per * 1.1, ph, open: range(rng, 0.42, 0.6) };
    if (type === 'orbiter') o = { t: 'orbiter', s: sc, u: 0, rad: Math.min(w / 2 - 0.42, 0.8), r: 0.2, per, ph, n: D.id >= 3 ? 2 : 1 };
    spec.obst.push(o); take(s0, s0 + len); C.feats.add(type);
  }

  // Gabelung: Insel + unterschiedliche Spuren
  for (const sl of slotsOf('split')) {
    const [a, b] = slotRange(C, sl);
    const w2 = widthAt(S, (a + b) / 2);
    const iw = Math.max(0.5, w2 - 2 * Math.max(1.0, C.W * 0.78));
    spec.obst.push({ t: 'island', s0: a + 0.35, s1: b - 0.35, u: 0, w: iw });
    take(a, b);
    const inner = C.splitSign || 1; // Innenkurve kürzer
    const mid = (a + b) / 2, laneU = inner * (iw / 2 + (w2 / 2 - iw / 2) / 2);
    const kind = weighted(rng, [['sand', 1.4 * (B.likes.sand + 0.3)], ['ice', B.likes.ice], ['water', WATER_ON ? 0.6 * B.likes.water : 0], ['bumpers', 1], ['narrow', D.id >= 2 ? 1.2 : 0.3]]);
    if (kind === 'sand' || kind === 'ice') spec.zones.push({ t: kind, sh: 'ell', s: mid, u: laneU, rs: (b - a) * (kind === 'ice' ? 0.42 : 0.28), ru: (w2 / 2 - iw / 2) * (kind === 'ice' ? 0.62 : 0.48) });
    else if (kind === 'water') spec.zones.push({ t: 'water', sh: 'ell', s: mid, u: laneU + inner * 0.12, rs: (b - a) * 0.2, ru: (w2 / 2 - iw / 2) * 0.32 });
    else if (kind === 'bumpers') { spec.obst.push({ t: 'bumper', s: mid - 0.7, u: laneU, r: 0.2 }); spec.obst.push({ t: 'bumper', s: mid + 0.7, u: laneU - inner * 0.22, r: 0.2 }); }
    else spec.obst.push({ t: 'post', s: mid, u: laneU, r: Math.max(0.12, (w2 / 2 - iw / 2) / 2 - D.minGap / 2 - 0.12) });
    spec.zones.push({ t: 'boost', sh: 'rect', s: a + 0.9, u: -laneU, ls: 0.6, lu: 0.6, dir: 1 });
    C.feats.add('split-' + kind);
  }

  // Statische Hindernisse
  const nObs = irange(rng, D.obst[0], D.obst[1]);
  let placed = 0;
  for (let k = 0; k < nObs * 3 && placed < nObs; k++) {
    const P = C.pal, type = weighted(rng, [['post', P.post], ['block', 1.2 * P.block], ['rock', (0.8 + (B.rock ? 0.3 : 0)) * P.rock], ['bumper', 0.7 * (B.likes.bumper || 0.5) * P.bumper], ['funnel', D.neck * 2 * P.funnel], ['chicane', (D.id >= 1 ? 0.8 : 0.3) * P.chicane], ['spring', (D.id >= 1 ? 0.8 : 0.45) * P.spring]]);
    const len = type === 'funnel' ? 1.4 : type === 'chicane' ? 2.6 : type === 'spring' ? 1.1 : 0.8;
    const s0 = findSpot(C.feats.has('straight') || chance(rng, 0.6) ? ['chicane', 'any', 'curve', 'hairpin', 'loop', 'spiral', 'teleB'] : allSlots, len, BAD | F.SPLIT, type === 'funnel' || type === 'chicane' ? 0.5 : 2);
    if (s0 == null) continue;
    const sc = s0 + len / 2, w = widthAt(S, sc);
    const gap = D.minGap + 0.25;
    if (type === 'post' || type === 'rock' || type === 'bumper') {
      const r = type === 'post' ? range(rng, 0.12, 0.22) : type === 'rock' ? range(rng, 0.22, Math.min(0.48, w * 0.2)) : 0.2;
      const lim = w / 2 - r - 0.08;
      let u = range(rng, -lim, lim);
      if (Math.max(w / 2 - (u + r), (u - r) + w / 2) < gap) u = 0;
      spec.obst.push({ t: type, s: sc, u, r, rot: range(rng, 0, TAU) });
    } else if (type === 'block') {
      const side = pick(rng, [-1, 0, 1]);
      const lu = side ? range(rng, 0.45, Math.max(0.5, Math.min(w * 0.55, w - gap - 0.2))) : range(rng, 0.4, Math.max(0.45, Math.min(w * 0.4, w - 2 * gap)));
      spec.obst.push({ t: 'block', s: sc, u: side ? side * (w / 2 - lu / 2) : 0, lu, ls: range(rng, 0.22, 0.38), rot: side ? 0 : range(rng, -0.45, 0.45) });
    } else if (type === 'funnel') {
      const g = Math.max(D.minGap + 0.18, Math.min(w * 0.5, D.minGap + range(rng, 0.2, 0.55)));
      const u0 = range(rng, -1, 1) * Math.max(0, w / 2 - g / 2 - 0.35);
      spec.obst.push({ t: 'funnel', s: sc, u: u0, g, len: 1.3 });
    } else if (type === 'spring') {
      // Federbande: schräger Balken von einer Seitenwand aus; daneben bleibt immer eine Lücke frei
      const th = range(rng, 0.35, 0.8) * (chance(rng, 0.5) ? 1 : -1), side = chance(rng, 0.5) ? 1 : -1;
      const L = Math.min(1.1, Math.max(0.5, (w - gap - 0.15) / dcos(th)));
      const span = L * dcos(th);
      spec.obst.push({ t: 'spring', s: sc, u: side * (w / 2 - span / 2 - 0.02), len: L, rot: th });
    } else if (type === 'chicane') {
      const side = chance(rng, 0.5) ? 1 : -1;
      const lu = Math.max(0.5, w - gap - 0.15) * range(rng, 0.55, 0.7);
      spec.obst.push({ t: 'block', s: s0 + 0.5, u: side * (w / 2 - lu / 2), lu, ls: 0.26, rot: 0 });
      spec.obst.push({ t: 'block', s: s0 + 2.1, u: -side * (w / 2 - lu / 2), lu, ls: 0.26, rot: 0 });
    }
    take(s0, s0 + len); placed++; C.feats.add(type);
  }

  // Oberflächenzonen
  const nZ = irange(rng, D.zones[0], D.zones[1]);
  for (let k = 0, made = 0; k < nZ * 3 && made < nZ; k++) {
    const P = C.pal, type = weighted(rng, [['sand', (B.likes.sand + 0.2) * P.sand], ['ice', B.likes.ice * P.ice], ['water', WATER_ON && D.id >= 1 ? B.likes.water * 0.8 * P.water : 0], ['boost', 0.8 * P.boost], ['conveyor', D.id >= 1 ? B.likes.conveyor * P.conveyor : 0], ['wind', (D.id >= 1 ? 1.1 : 0.5) * P.wind]]);
    const wHere = T.last.w;
    const len = type === 'boost' ? 0.8 : type === 'ice' ? range(rng, 2.8, 4.8) : type === 'turn' ? Math.min(2.0, wHere * 0.8) : range(rng, 1.4, 2.6);
    // Drehscheibe und Wind nur auf (fast) geraden Stücken, nicht im Tunnel/auf Brücken
    const s0 = findSpot(allSlots, len, BAD | F.SPLIT | (type === 'water' || type === 'turn' || type === 'wind' ? F.BRIDGE | F.TUNNEL : 0), type === 'water' || type === 'conveyor' ? 0.6 : type === 'turn' || type === 'wind' ? 0.6 : 3, 14,
      type === 'ice' ? 0.04 : 9);                    // Eis nur auf ebenen Stücken: auf einer Schräge rutscht der Ball sonst immer wieder hinunter
    if (s0 == null) continue;
    const sc = s0 + len / 2, w = widthAt(S, sc);
    if (type === 'sand') spec.zones.push({ t: 'sand', sh: 'ell', s: sc, u: range(rng, -0.25, 0.25) * w, rs: len / 2, ru: w * range(rng, 0.22, 0.36) });
    else if (type === 'ice') spec.zones.push({ t: 'ice', sh: 'rect', s: sc, u: 0, ls: len, lu: w + 0.1 });
    else if (type === 'water') {
      if (w < 2.0) continue;
      const ru = Math.min((w - D.minGap - 0.5) / 2, w * 0.3);
      if (ru < 0.35) continue;
      const side = chance(rng, 0.5) ? 1 : -1;
      spec.zones.push({ t: 'water', sh: 'ell', s: sc, u: side * (w / 2 - ru - 0.02), rs: len / 2, ru });
    } else if (type === 'boost') spec.zones.push({ t: 'boost', sh: 'rect', s: sc, u: range(rng, -0.2, 0.2) * w, ls: 0.6, lu: Math.min(0.9, w * 0.4), dir: 1 });
    else if (type === 'turn') {
      const rr = Math.min(1.1, w * 0.42, len / 2);
      if (rr < 0.6) continue;
      spec.zones.push({ t: 'turn', sh: 'ell', s: sc, u: 0, rs: rr, ru: rr, om: (D.id >= 2 ? range(rng, 2.2, 3) : range(rng, 1.5, 2.2)) * (chance(rng, 0.5) ? 1 : -1) });
    } else if (type === 'wind') spec.zones.push({ t: 'wind', sh: 'rect', s: sc, u: 0, ls: len, lu: w + 0.1, dir: chance(rng, 0.5) ? 1 : -1, a: Math.min(2.9, 1.7 + D.id * 0.38) });
    else if (type === 'conveyor') spec.zones.push({ t: 'conveyor', sh: 'rect', s: sc, u: 0, ls: len, lu: w + 0.1, dir: D.id >= 2 && chance(rng, 0.35) ? -1 : 1, v: range(rng, 1.2, 2.2) });
    take(s0, s0 + len); made++; C.feats.add(type);
  }
  // Schanze auf Mittel: Sprungfeld als Hilfe vor der Lücke
  if (C.feats.has('jump') && D.id <= 1) {
    const g = slotsOf('runup')[0];
    if (g) { const [a, b] = slotRange(C, g); spec.zones.push({ t: 'boost', sh: 'rect', s: b - 0.7, u: 0, ls: 0.6, lu: 0.9, dir: 1 }); }
  }
  // Bewegliche Plattform über der Lücke (Extrem)
  if (C.useMover) {
    const g = slotsOf('gap')[0];
    if (g) { const [a, b] = slotRange(C, g); spec.obst.push({ t: 'mover', s0: a, s1: b, len: 0.9, per: range(rng, 3.5, 5), ph: range(rng, 0, 1) }); C.feats.add('mover'); }
  }

  // Offene Kanten (Abgrund ohne Bande) – in Berg und Canyon häufiger
  if (chance(rng, Math.min(0.85, D.open * (C.st.open || 1)))) {
    for (let k = 0; k < 8; k++) {
      const L = range(rng, 2.6, 4.5);
      // nur auf (fast) ebenen Stücken: An einer Schräge rollt ein langsamer Ball sonst über die offene Kante hinunter
      const s0 = findSpot(['any', 'chicane', 'curve', 'hairpin'], L, BAD | F.TUNNEL | F.BRIDGE | F.SPLIT | F.HIGH, 2.4, 14, 0.05);
      if (s0 == null) continue;
      const side = chance(rng, 0.5) ? 'L' : 'R';
      const S2 = C.T.S;
      for (let i = idxAt(S2, s0); i < S2.length - 1 && S2[i].s < s0 + L; i++) C.T.fl[i] |= side === 'L' ? F.OPEN_L : F.OPEN_R;
      take(s0, s0 + L); C.feats.add('open');
      break;
    }
  }
}

/* ═════════════════════ Hauptfunktion ═════════════════════ */
/**
 * Erzeugt eine Bahnbeschreibung. Gibt null zurück, wenn das Layout in diesem
 * Versuch nicht aufgeht (dann nächster Versuch mit attempt+1).
 * opts: { diff, biome, arch }
 */
export function generateSpec(seed, attempt, opts) {
  const C = makeCtx(seed, attempt, opts);
  const { rng, D, T, W } = C;
  const arch = opts.arch && ARCH[opts.arch] ? opts.arch : pickArchetype(rng, D, C.B);
  // Abschlagfläche
  if (!T.straight(2.0, { flags: F.TEE | F.NOOBST })) return null;
  if (!ARCH[arch](C)) return null;
  // Kombination: zusätzlich eine zweite Bahnform anhängen (nie zwei komplizierte hintereinander)
  let arch2 = null;
  if (['scurve', 'serpentine', 'terraces', 'ramps', 'tunnel', 'bridge', 'gauntlet', 'straight', 'loop', 'split', 'banked', 'crossover'].includes(arch) && T.last.s < D.len[1] - (D.id === 0 ? 14 : 11) && chance(rng, [0.2, 0.5, 0.55, 0.6][D.id])) {
    // zweite Form passend zur Welt (Gewichte aus style.arche), nie dieselbe wie die erste
    const sty = C.st.arche || {};
    const pool = ['scurve', 'serpentine', 'terraces', 'ramps', 'tunnel', 'bridge', 'gauntlet', 'banked', 'crossover'].filter(k => k !== arch && D.arche[k] != null).map(k => [k, (sty[k] != null ? sty[k] : 1) * (k === 'banked' ? 0.5 : 1)]);
    const cand = pool.length ? weighted(rng, pool) : null;
    if (cand) {
      const snap0 = T.S.length, slots0 = C.slots.length, feats0 = new Set(C.feats), cent0 = C.centers.length, sign0 = C.sign;
      if (ARCH[cand](C)) arch2 = cand;
      else { T.truncate(snap0); C.slots.length = slots0; C.feats = feats0; C.centers.length = cent0; C.sign = sign0; }
    }
  }
  // Länge auffüllen + Grün; bei Sackgasse bis zu 4× die Füllstrecke neu würfeln (Rückverfolgung)
  const target = range(rng, D.len[0], D.len[1]);
  const Wg = Math.min(4.4, Math.max(W * 1.25, W + 0.7));
  const glen = range(rng, 1.6, 2.6);
  const snap = T.S.length, slotSnap = C.slots.length;
  let greenS = T.last.s, ok = false;
  for (let tries = 0; tries < 5 && !ok; tries++) {
    if (tries) { T.truncate(snap); C.slots.length = slotSnap; }
    const rest = target - T.last.s - 4.2;
    if (rest > 1.2 && !C.wander(rest)) continue;
    if (T.last.s < D.len[0] - 4.5) continue;
    for (let k = 0; k < 3 && !ok; k++) {
      if (k > 0 && !C.turn(range(rng, C.rMin() + 0.3, C.rMin() + 2.5), range(rng, 40, 100) * DEG, {}, 'curve')) break;
      greenS = T.last.s;
      const a = T.straight(1.3, { w: Wg, flags: F.NOOBST | F.GREEN, wEase: 'early' });
      if (!a) continue;
      if (T.straight(glen, { w: Wg, flags: F.NOOBST | F.GREEN })) { ok = true; break; }
      T.truncate(a[0] + 1);
    }
  }
  if (!ok) return null;

  const S = T.S;
  // Überführungen markieren (oben = Brücke, unten = Unterführung)
  for (const [ci, list] of T.overs) {
    for (const j of list) {
      const up = S[ci].h > S[j].h ? ci : j, lo = up === ci ? j : ci;
      for (const i of [up - 1, up]) if (T.fl[i] != null) T.fl[i] |= F.OVER | F.BRIDGE;
      for (const i of [lo - 1, lo]) if (T.fl[i] != null) T.fl[i] |= F.UNDER;
    }
  }
  for (let i = 0; i < T.fl.length; i++) if (T.fl[i] & F.OVER) T.sf[i] = SURF_ID.wood;

  const last = S[S.length - 1];
  const spec = {
    v: GEN_VERSION, seed, attempt, diff: D.id, biome: C.B.id, arch, arch2,
    samples: S.map(p => [p.x, p.z, p.h, p.h2, p.w, p.hd, p.s, p.bk || 0]),
    fl: T.fl, sf: T.sf,
    tee: [0.8, 0], cup: null, obst: [], zones: [], tele: [], centers: C.centers,
    greenS, endR: Wg / 2, feats: [],
  };
  placeAll(C, spec);
  spec.fl = T.fl.slice(); spec.sf = T.sf.slice();
  // Loch: auf dem Grün, Abstand zur Abschlussrundung
  // Das Loch liegt mittig am Ende (Mittelpunkt der Abschlussrundung)
  const back = 0, u = 0;
  spec.cup = [last.s, 0];
  if (D.id >= 2 && chance(rng, 0.45)) {
    const t = chance(rng, 0.5) ? 'post' : 'bumper';
    spec.obst.push({ t, s: last.s - 1.0, u: range(rng, -0.35, 0.35), r: t === 'post' ? 0.13 : 0.18 });
    C.feats.add('guard');
  }
  spec.feats = Array.from(C.feats).sort();
  return spec;
}

/** Bahnform gewichtet nach Schwierigkeit und Welt (style.arche). avoid: zuletzt gespielte Formen (die erste wird nie wiederholt). */
export function pickArchetype(rng, D, B, avoid = [], used = {}) {
  const sty = (B && B.style && B.style.arche) || {};
  const e = Object.entries(D.arche).map(([k, w]) => {
    // Weltvorlieben nur abgeschwächt (^0,6): Im Schnee kommen Steilkurven öfter, aber nicht ständig
    let f = w * (sty[k] != null ? Math.pow(sty[k], 0.6) : 1);
    f *= Math.pow(0.4, used[k] || 0);          // schon in diesem Match gespielte Formen seltener (nicht nur die letzten drei)
    if (k === 'teleport') f *= 0.5 + ((B && B.likes.teleport) || 0) * 0.5;
    const ai = avoid.indexOf(k);
    if (ai === 0) f = 0; else if (ai > 0) f *= 0.12 * ai;
    return [k, f];
  });
  return weighted(rng, e);
}

/** Hindernis-/Zonenarten der zuletzt erzeugten Bahnen (Fingerabdrücke) – Eingabe `av` für die nächste Bahn. */
export function avoidFromFingerprints(prev) {
  const KEYS = new Set(['post', 'block', 'rock', 'bumper', 'funnel', 'chicane', 'spring', 'sand', 'ice', 'water', 'boost', 'conveyor', 'wind',
    'windmill', 'spinner', 'pendulum', 'slider', 'gate', 'orbiter']);
  const out = [];
  for (const p of prev.slice(-2)) for (const f of (p && p.feats) || []) if (KEYS.has(f)) out.push(f);
  return out;
}

/** Kenngrößen zum Vergleich zweier Bahnen (Abwechslung im Match). */
export function fingerprint(spec) {
  const s = spec.samples;
  let turn = 0, hMin = Infinity, hMax = -Infinity, left = 0, climb = 0;
  for (let i = 1; i < s.length; i++) { const d = s[i][5] - s[i - 1][5]; turn += Math.abs(d); left += d; hMin = Math.min(hMin, s[i][2]); hMax = Math.max(hMax, s[i][2]); climb += Math.max(0, s[i][2] - s[i - 1][3]); }
  return { arch: spec.arch, biome: spec.biome, len: s[s.length - 1][6], turn, net: left, hr: hMax - hMin, climb, feats: spec.feats };
}
export function similarity(a, b) {
  let sim = 0;
  if (a.arch === b.arch) sim += 0.45;
  sim += 0.15 * (1 - Math.min(1, Math.abs(a.len - b.len) / 8));
  sim += 0.15 * (1 - Math.min(1, Math.abs(a.turn - b.turn) / 4));
  sim += 0.1 * (1 - Math.min(1, Math.abs(a.hr - b.hr) / 1.2));
  if (a.climb != null && b.climb != null) sim += 0.05 * (1 - Math.min(1, Math.abs(a.climb - b.climb) / 1.5));
  const fa = new Set(a.feats), fb = new Set(b.feats);
  const inter = [...fa].filter(x => fb.has(x)).length, uni = new Set([...fa, ...fb]).size || 1;
  sim += 0.15 * inter / uni;
  return sim;
}
export { idxAt };
void R;
