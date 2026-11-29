/**
 * build.js – baut aus einer Bahnbeschreibung (Spec) die Spielwelt für Physik und Grafik.
 *
 *  • Boden: Dreiecke je Mittellinien-Intervall + Fächer für die Abschlussrundung (mit (s,u)-Koordinaten
 *    je Ecke, damit Zonen in Bahnkoordinaten geprüft werden können).
 *  • Banden/Hindernisse: Segmente (Kapseln) und Kreise mit Höhenbereich (Überführungen, Tore).
 *  • Bewegliche Elemente: Zustandsfunktion der Zeit (dsin/dcos → auf allen Geräten gleich).
 *  • Räumliches Raster für schnelle Abfragen.
 */
import { dsin, dcos, PI, TAU, lerp, clamp, smooth } from '../core/dmath.js';
import { R, CUP_R, WALL_H, WALL_HIGH } from '../core/const.js';
import { namespaced, range } from '../core/rng.js';
import { F } from './generator.js';

const CELL = 1.0;
const E_WALL = 0.72, E_OBST = 0.66, E_BUMP = 1.32;

export function buildCourse(spec) {
  const S = spec.samples.map(a => ({ x: a[0], z: a[1], h: a[2], h2: a[3], w: a[4], hd: a[5], s: a[6], bk: a[7] || 0, drop: a[2] - a[3] > 1e-6 ? a[2] - a[3] : 0, tx: dcos(a[5]), tz: dsin(a[5]), nx: -dsin(a[5]), nz: dcos(a[5]) }));
  const N = S.length;
  const fl = spec.fl, sf = spec.sf;
  const last = S[N - 1];
  const endR = last.w / 2;

  function idx(s) {
    let lo = 0, hi = N - 1;
    if (s <= S[0].s) return 0;
    if (s >= S[N - 1].s) return N - 2;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m].s <= s) lo = m; else hi = m; }
    return lo;
  }
  /** Bahnrahmen an Position s. */
  function frame(s) {
    if (s > last.s) {
      const d = s - last.s;
      return { x: last.x + last.tx * d, z: last.z + last.tz * d, h: last.h2, bk: 0, w: last.w, tx: last.tx, tz: last.tz, nx: last.nx, nz: last.nz, i: N - 2, t: 1 };
    }
    if (s < 0) {
      const a = S[0];
      return { x: a.x + a.tx * s, z: a.z + a.tz * s, h: a.h2, bk: 0, w: a.w, tx: a.tx, tz: a.tz, nx: a.nx, nz: a.nz, i: 0, t: 0 };
    }
    const i = idx(s), a = S[i], b = S[i + 1];
    const t = b.s > a.s ? clamp((s - a.s) / (b.s - a.s), 0, 1) : 0;
    let nx = lerp(a.nx * a.w, b.nx * b.w, t), nz = lerp(a.nz * a.w, b.nz * b.w, t);
    const w = lerp(a.w, b.w, t);
    const nl = Math.sqrt(nx * nx + nz * nz) || 1;
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), h: lerp(a.h2, b.h, t), bk: lerp(a.bk, b.bk, t), w, tx: nz / nl, tz: -nx / nl, nx: nx / nl, nz: nz / nl, i, t, nlen: nl / w };
  }
  /** Weltpunkt zu Bahnkoordinaten (s längs, u quer; u>0 = links). */
  function pointAt(s, u) {
    const f = frame(s);
    const k = f.nlen ? f.nlen : 1;
    // Steilkurve: der Boden ist quer geneigt (linker Rand +bk, rechter −bk)
    return [f.x + f.nx * u * k, f.z + f.nz * u * k, f.bk ? f.h + f.bk * clamp(u / (f.w / 2), -1, 1) : f.h];
  }

  /* ─────────── Boden ─────────── */
  const tris = [];
  function addTri(a, b, c, surf, ival) {
    // a,b,c = [x,z,h,s,u]
    const v0x = b[0] - a[0], v0z = b[1] - a[1], v1x = c[0] - a[0], v1z = c[1] - a[1];
    const d00 = v0x * v0x + v0z * v0z, d01 = v0x * v1x + v0z * v1z, d11 = v1x * v1x + v1z * v1z;
    const den = d00 * d11 - d01 * d01;
    if (Math.abs(den) < 1e-12) return;
    // Ebene
    const ux = b[0] - a[0], uy = b[2] - a[2], uz = b[1] - a[1];
    const wx = c[0] - a[0], wy = c[2] - a[2], wz = c[1] - a[1];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    tris.push({ a, b, c, v0x, v0z, v1x, v1z, d00, d01, d11, inv: 1 / den, nx: nx / nl, ny: ny / nl, nz: nz / nl, surf, ival,
      minX: Math.min(a[0], b[0], c[0]), maxX: Math.max(a[0], b[0], c[0]), minZ: Math.min(a[1], b[1], c[1]), maxZ: Math.max(a[1], b[1], c[1]) });
  }
  const edgeL = [], edgeR = [];
  for (let i = 0; i < N; i++) {
    const p = S[i], hw = p.w / 2;
    edgeL.push([p.x + p.nx * hw, p.z + p.nz * hw]);
    edgeR.push([p.x - p.nx * hw, p.z - p.nz * hw]);
  }
  for (let i = 0; i < N - 1; i++) {
    if (fl[i] & F.GAP) continue;
    const a = S[i], b = S[i + 1];
    const A0 = [edgeL[i][0], edgeL[i][1], a.h2 + a.bk, a.s, a.w / 2], B0 = [edgeR[i][0], edgeR[i][1], a.h2 - a.bk, a.s, -a.w / 2];
    const A1 = [edgeL[i + 1][0], edgeL[i + 1][1], b.h + b.bk, b.s, b.w / 2], B1 = [edgeR[i + 1][0], edgeR[i + 1][1], b.h - b.bk, b.s, -b.w / 2];
    addTri(A0, B0, B1, sf[i], i);
    addTri(A0, B1, A1, sf[i], i);
    tris[tris.length - 1].trk = tris[tris.length - 2].trk = true;
  }

  /*
   * Glatte Spielfläche für die Physik: Die Dreiecke dienen nur noch zum Finden des Abschnitts. Höhe und Neigung kommen aus einer
   * glatten Fläche – längs als kubische Hermite-Kurve durch die Stützpunkte (Höhe und Querneigung, Steigung stetig), quer linear
   * zwischen den Rändern (bilineares Viereck statt zweier Dreiecke mit Knickfalte auf der Diagonale). Vorher sprang die Neigung an
   * jeder Abschnittsgrenze und quer über die Diagonale – in Steilkurven holperte der Ball über diese Kanten und flog heraus.
   * Die Darstellung zeichnet dieselben Stützpunkte (Abweichung < 1 cm) mit weichen Normalen.
   */
  const brk = j => j <= 0 || j >= N - 1 || S[j].drop > 0 || !!(fl[j - 1] & F.GAP) || !!(fl[j] & F.GAP);
  const tan = (j, side, val0, val1) => {        // Steigung je Einheit s am Knoten j (side −1: Ende von Intervall j−1, +1: Anfang von j)
    if (!brk(j)) return (val1(j + 1) - val0(j - 1)) / (S[j + 1].s - S[j - 1].s);
    return side > 0 ? (val1(j + 1) - val0(j)) / Math.max(1e-6, S[j + 1].s - S[j].s) : (val1(j) - val0(j - 1)) / Math.max(1e-6, S[j].s - S[j - 1].s);
  };
  const hStart = j => S[j].h2, hEnd = j => S[j].h, bkv = j => S[j].bk;
  const ivl = [];
  for (let i = 0; i < N - 1; i++) {
    const a = S[i], b = S[i + 1], ds = Math.max(1e-6, b.s - a.s);
    ivl.push({
      h0: a.h2, h1: b.h, mh0: tan(i, 1, hStart, hEnd) * ds, mh1: tan(i + 1, -1, hStart, hEnd) * ds,
      k0: a.bk, k1: b.bk, mk0: tan(i, 1, bkv, bkv) * ds, mk1: tan(i + 1, -1, bkv, bkv) * ds, ds,
    });
  }
  const SURF = { h: 0, nx: 0, ny: 1, nz: 0, s: 0, u: 0, bk: 0 };
  /** Glatte Fläche im Intervall i am Punkt (x,z); Startwerte t0, q0 (0 = rechter, 1 = linker Rand). Ergebnis in SURF. */
  function smoothSurf(i, x, z, t, q) {
    const R0 = edgeR[i], R1 = edgeR[i + 1], L0 = edgeL[i], L1 = edgeL[i + 1];
    const Ex = R1[0] - R0[0], Ez = R1[1] - R0[1], Fx = L0[0] - R0[0], Fz = L0[1] - R0[1];
    const Gx = L1[0] - L0[0] - Ex, Gz = L1[1] - L0[1] - Ez;
    let a = 1, b = 0, c = 0, d = 1, det = 1;
    for (let it = 0; it < 4; it++) {             // Newton: bilineare Abbildung (t, q) → (x, z) umkehren
      a = Ex + q * Gx; b = Fx + t * Gx; c = Ez + q * Gz; d = Fz + t * Gz;      // Jacobi-Matrix [[a b] [c d]]
      det = a * d - b * c;
      if (Math.abs(det) < 1e-9) break;
      const rx = R0[0] + t * Ex + q * Fx + t * q * Gx - x, rz = R0[1] + t * Ez + q * Fz + t * q * Gz - z;
      t -= (d * rx - b * rz) / det; q -= (a * rz - c * rx) / det;
    }
    t = t < 0 ? 0 : t > 1 ? 1 : t; q = q < 0 ? 0 : q > 1 ? 1 : q;
    // Für die Neigung: Längsrichtung weich zwischen den Nachbarabschnitten überblenden. Die Ränder sind Polygonzüge – ohne das
    // dreht die Querneigung an jeder Stützstelle sprunghaft um den Knickwinkel (in Steilkurven ein spürbarer Ruck).
    {
      const ex = Ex + q * Gx, ez = Ez + q * Gz, el = Math.hypot(ex, ez) || 1;
      const dirAt = k => { const r0 = edgeR[k], r1 = edgeR[k + 1], l0 = edgeL[k], l1 = edgeL[k + 1]; const dx = r1[0] - r0[0] + q * (l1[0] - l0[0] - r1[0] + r0[0]), dz = r1[1] - r0[1] + q * (l1[1] - l0[1] - r1[1] + r0[1]), l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
      const ux = ex / el, uz = ez / el;
      const p = brk(i) ? [ux, uz] : dirAt(i - 1), n = brk(i + 1) ? [ux, uz] : dirAt(i + 1);
      let dx, dz;
      if (t < 0.5) { const w = 0.5 - t; dx = ux + w * (p[0] - ux); dz = uz + w * (p[1] - uz); }
      else { const w = t - 0.5; dx = ux + w * (n[0] - ux); dz = uz + w * (n[1] - uz); }
      const dl = Math.hypot(dx, dz) || 1;
      a = dx / dl * el; c = dz / dl * el; b = Fx + t * Gx; d = Fz + t * Gz; det = a * d - b * c;
    }
    const I = ivl[i], t2 = t * t, t3 = t2 * t;
    const H00 = 2 * t3 - 3 * t2 + 1, H10 = t3 - 2 * t2 + t, H01 = -2 * t3 + 3 * t2, H11 = t3 - t2;
    const D00 = 6 * t2 - 6 * t, D10 = 3 * t2 - 4 * t + 1, D01 = -6 * t2 + 6 * t, D11 = 3 * t2 - 2 * t;
    const hc = H00 * I.h0 + H10 * I.mh0 + H01 * I.h1 + H11 * I.mh1, hcT = D00 * I.h0 + D10 * I.mh0 + D01 * I.h1 + D11 * I.mh1;
    const bk = H00 * I.k0 + H10 * I.mk0 + H01 * I.k1 + H11 * I.mk1, bkT = D00 * I.k0 + D10 * I.mk0 + D01 * I.k1 + D11 * I.mk1;
    const qq = 2 * q - 1;
    const Ht = hcT + bkT * qq, Hq = 2 * bk;
    // Gradient in (x, z): [Hx Hz] = J^-T [Ht Hq]
    let Hx = 0, Hz = 0;
    if (Math.abs(det) > 1e-9) { Hx = (d * Ht - c * Hq) / det; Hz = (-b * Ht + a * Hq) / det; }
    const il = 1 / Math.sqrt(1 + Hx * Hx + Hz * Hz);
    SURF.h = hc + bk * qq; SURF.nx = -Hx * il; SURF.ny = il; SURF.nz = -Hz * il; SURF.bk = bk;
    SURF.s = S[i].s + t * I.ds; SURF.u = qq * lerp(S[i].w, S[i + 1].w, t) / 2;
    return SURF;
  }
  // Abschlussrundung (Fächer)
  const CAP_N = 14, cap = [];
  for (let k = 0; k <= CAP_N; k++) {
    const ph = PI * k / CAP_N, c = dcos(ph), sn = dsin(ph);
    cap.push([last.x + (last.nx * c + last.tx * sn) * endR, last.z + (last.nz * c + last.tz * sn) * endR, last.h, last.s + endR * sn, endR * c]);
  }
  const capC = [last.x, last.z, last.h, last.s, 0];
  for (let k = 0; k < CAP_N; k++) addTri(capC, cap[k], cap[k + 1], 0, N - 1);

  /* ─────────── Banden & statische Hindernisse ─────────── */
  const segs = [], circles = [];
  const addSeg = (ax, az, bx, bz, y0, y1, e, kind, rr = 0, extra) => { const o = { ax, az, bx, bz, y0, y1, e, kind, rr, ...extra }; segs.push(o); return o; };
  // Mündung einer Abkürzungsrampe: Die Bande endet genau an der Außenseite der Rampenbretter (statt am nächsten Stützpunkt –
  // sonst ragt auf einer Seite ein Wandstück in die Rampe und auf der anderen klafft ein Spalt neben ihr).
  // wallPart: Schlüssel k*2+(links?1:0) → [t0, t1] = Teil des Abschnitts k, auf dem die Bande steht.
  const wallPart = new Map(), rampOpen = new Set();
  for (const r of spec.ramps || []) {
    if (r.side == null) continue;
    const E = r.side > 0 ? edgeL : edgeR, key = k => k * 2 + (r.side > 0 ? 1 : 0);
    const nx = -r.tz, nz = r.tx, LW = r.hw + 0.05;
    const lat = k => (E[k][0] - r.ax) * nx + (E[k][1] - r.az) * nz;
    const cut = (kOut, kIn) => { const lo = lat(kOut), li = lat(kIn), L = Math.sign(lo) * LW; return Math.abs(lo - li) < 1e-6 ? 0 : clamp((lo - L) / (lo - li), 0, 1); };
    for (let k = r.ka; k < r.kb; k++) rampOpen.add(key(k));
    if (r.ka >= 1) { const t = cut(r.ka - 1, r.ka); wallPart.set(key(r.ka - 1), [0, t]); }
    if (r.kb < N) { const t = cut(r.kb, r.kb - 1); if (t > 0.02) wallPart.set(key(r.kb - 1), [1 - t, 1]); }
  }
  for (let i = 0; i < N - 1; i++) {
    const f = fl[i];
    if (f & F.GAP) continue;
    const a = S[i], b = S[i + 1];
    for (const [E, open, sk] of [[edgeL, F.OPEN_L, 1], [edgeR, F.OPEN_R, 0]]) {
      const sd = sk ? 1 : -1;                     // Steilkurve: Bande folgt der Höhe ihres Rands
      const lo = Math.min(a.h2 + sd * a.bk, b.h + sd * b.bk) - (f & F.OVER ? 0.25 : 0.9);
      const hi = Math.max(a.h2 + sd * a.bk, b.h + sd * b.bk) + (f & F.HIGH ? WALL_HIGH : f & F.BRIDGE ? 0.3 : WALL_H);
      const part = wallPart.get(i * 2 + sk);
      if (part) {
        const p0 = [E[i][0] + (E[i + 1][0] - E[i][0]) * part[0], E[i][1] + (E[i + 1][1] - E[i][1]) * part[0]];
        const p1 = [E[i][0] + (E[i + 1][0] - E[i][0]) * part[1], E[i][1] + (E[i + 1][1] - E[i][1]) * part[1]];
        if (part[1] - part[0] > 1e-3) addSeg(p0[0], p0[1], p1[0], p1[1], lo, hi, E_WALL, 'wall');
      } else if (!(f & open)) addSeg(E[i][0], E[i][1], E[i + 1][0], E[i + 1][1], lo, hi, E_WALL, 'wall');
    }
  }
  // Rückwand hinter dem Abschlag
  addSeg(edgeL[0][0], edgeL[0][1], edgeR[0][0], edgeR[0][1], S[0].h - 0.9, S[0].h + WALL_H, E_WALL, 'wall');
  for (let k = 0; k < CAP_N; k++) addSeg(cap[k][0], cap[k][1], cap[k + 1][0], cap[k + 1][1], last.h - 0.9, last.h + WALL_H, E_WALL, 'wall');
  // Stufen- und Lückenkanten (senkrechte Stirnflächen)
  for (let i = 1; i < N - 1; i++) {
    const p = S[i];
    if (p.drop) addSeg(edgeL[i][0], edgeL[i][1], edgeR[i][0], edgeR[i][1], p.h2 - 0.9, p.h - 0.015, E_WALL, 'face');
    const gPrev = fl[i - 1] & F.GAP, gNext = fl[i] & F.GAP;
    if (!gPrev && gNext) addSeg(edgeL[i][0], edgeL[i][1], edgeR[i][0], edgeR[i][1], p.h - 3, p.h - 0.11, E_WALL, 'face');   // endet unter der Rampenkante: kein Anstoßen an der Schanze
    if (gPrev && !gNext) addSeg(edgeL[i][0], edgeL[i][1], edgeR[i][0], edgeR[i][1], p.h2 - 3, p.h2 - 0.015, E_WALL, 'face');
  }

  /* ─────────── Abkürzungsrampen (siehe shortcut.js) ─────────── */
  const ramps = (spec.ramps || []).map(r => {
    const hb = r.hb, tx = r.tx, tz = r.tz, nx = -tz, nz = tx;
    const hAt = d => hb + r.rise * Math.pow(clamp((d - r.dA) / (r.dE - r.dA), 0, 1), 2);
    const P = (d, u) => [r.ax + tx * d + nx * u, r.az + tz * d + nz * u];
    const m = 8;
    for (let k = 0; k < m; k++) {
      const d0 = r.dS + (r.dE - r.dS) * k / m, d1 = r.dS + (r.dE - r.dS) * (k + 1) / m;
      const a0 = P(d0, r.hw), b0 = P(d0, -r.hw), a1 = P(d1, r.hw), b1 = P(d1, -r.hw);
      const A0 = [a0[0], a0[1], hAt(d0), -1, 0], B0 = [b0[0], b0[1], hAt(d0), -1, 0], A1 = [a1[0], a1[1], hAt(d1), -1, 0], B1 = [b1[0], b1[1], hAt(d1), -1, 0];
      addTri(A0, B0, B1, 3, r.i); addTri(A0, B1, A1, 3, r.i);
    }
    // niedrige Seitenwände erst dort, wo die Rampe die Bahn verlassen hat (sonst würden sie die Bahn versperren)
    const mr = 6;
    for (let k = 0; k < mr; k++) {
      const d0 = r.dR + (r.dE - r.dR) * k / mr, d1 = r.dR + (r.dE - r.dR) * (k + 1) / mr;
      for (const u of [r.hw, -r.hw]) { const a = P(d0, u), b = P(d1, u); segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], y0: hAt(d0) - 0.3, y1: hAt(d1) + 0.17, e: E_WALL, kind: 'wall', rr: 0 }); }
    }
    const tip = P(r.dE, 0);
    return { i: r.i, x: r.ax, z: r.az, tx, tz, nx, nz, dS: r.dS, dA: r.dA, dE: r.dE, dR: r.dR, rise: r.rise, hw: r.hw, hb, hAt, P, tipX: tip[0], tipZ: tip[1], tipH: hAt(r.dE), landD: r.landD };
  });

  /* ─────────── Hindernisse ─────────── */
  const obst = [];      // für die Darstellung
  const dyn = [];       // bewegliche Elemente
  const polyWalls = (pts, y0, y1, e, kind) => { for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; addSeg(p[0], p[1], q[0], q[1], y0, y1, e, kind); } };
  const toWorld = list => list.map(([s, u]) => pointAt(s, u));
  // Höhenbereich eines Hindernis-Umrisses: auf einer Schräge liegen seine Ecken verschieden hoch (Kollision über die ganze Spanne)
  const hRange = w => { let a = Infinity, b = -Infinity; for (const p of w) { if (p[2] < a) a = p[2]; if (p[2] > b) b = p[2]; } return [a, b]; };
  /**
   * Bodenebene an einem beweglichen Hindernis (Steigung längs + Querneigung): h(x, z) = h0 + gx·(x − x0) + gz·(z − z0).
   * Drehkreuz und Karussell drehen sich in dieser Ebene – auf einer Schräge stecken sie so nicht auf einer Seite im Boden.
   */
  const plane = (s, x0, z0, h0) => {
    const f = frame(s), e = 0.35;
    const gT = (frame(s + e).h - frame(s - e).h) / (2 * e), gN = f.bk ? f.bk / (f.w / 2) : 0;
    const gx = gT * f.tx + gN * f.nx, gz = gT * f.tz + gN * f.nz;
    return { gx, gz, at: (x, z) => h0 + gx * (x - x0) + gz * (z - z0) };
  };
  spec.obst.forEach((o, k) => {
    const fr = frame(o.s != null ? o.s : (o.s0 + o.s1) / 2);
    const h = fr.h;
    if (o.t === 'post' || o.t === 'bumper') {
      const [x, z, hh] = pointAt(o.s, o.u);
      const height = o.t === 'post' ? 0.48 : 0.3;
      const c = { x, z, r: o.r, y0: hh - 0.6, y1: hh + height, e: o.t === 'bumper' ? E_BUMP : E_OBST, kind: o.t, id: k };
      circles.push(c);
      obst.push({ t: o.t, x, z, h: hh, r: o.r, height, ref: c });
    } else if (o.t === 'rock') {
      const rng = namespaced(spec.seed + k * 31, 'rock');
      const n = 7, pts = [];
      for (let j = 0; j < n; j++) {
        const a = o.rot + TAU * j / n, rr = o.r * range(rng, 0.82, 1.12);
        pts.push([o.s + dcos(a) * rr, o.u + dsin(a) * rr]);
      }
      const w = toWorld(pts), [hl, hh] = hRange(w);
      polyWalls(w, hl - 0.6, hh + 0.42, 0.58, 'rock');
      obst.push({ t: 'rock', pts: w, h, height: 0.3 + o.r * 0.7 });
    } else if (o.t === 'block') {
      const ct = dcos(o.rot || 0), st = dsin(o.rot || 0);
      const loc = [[-o.ls / 2, -o.lu / 2], [o.ls / 2, -o.lu / 2], [o.ls / 2, o.lu / 2], [-o.ls / 2, o.lu / 2]];
      const pts = loc.map(([a, b]) => [o.s + a * ct - b * st, o.u + a * st + b * ct]);
      const w = toWorld(pts), [hl, hh] = hRange(w);
      polyWalls(w, hl - 0.6, hh + 0.3, E_OBST, 'block');
      obst.push({ t: 'block', pts: w, h, height: 0.3 });
    } else if (o.t === 'funnel') {
      const w0 = fr.w / 2 + 0.06, L = o.len / 2;
      const lp = [[o.s - L, w0], [o.s - 0.07, o.u + o.g / 2], [o.s + 0.07, o.u + o.g / 2], [o.s + L, w0]];
      const rp = [[o.s - L, -w0], [o.s + L, -w0], [o.s + 0.07, o.u - o.g / 2], [o.s - 0.07, o.u - o.g / 2]];
      for (const p of [lp, rp]) { const w = toWorld(p), [hl, hh] = hRange(w); polyWalls(w, hl - 0.6, hh + 0.28, E_OBST, 'block'); obst.push({ t: 'wedge', pts: w, h, height: 0.28 }); }
    } else if (o.t === 'spring') {
      // Federbande: schräger Balken mit Federn – wirft den Ball kräftig zurück
      const ct = dcos(o.rot || 0), st = dsin(o.rot || 0);
      const [a, b] = toWorld([[o.s - st * o.len / 2, o.u - ct * o.len / 2], [o.s + st * o.len / 2, o.u + ct * o.len / 2]]);
      const seg = addSeg(a[0], a[1], b[0], b[1], h - 0.6, h + 0.26, 1.0, 'spring', 0.07);
      obst.push({ t: 'spring', a, b, h: (a[2] + b[2]) / 2, ref: seg });
    } else if (o.t === 'island') {
      const pts = [], m = Math.max(6, Math.round((o.s1 - o.s0) / 0.3));
      for (let j = 0; j <= m; j++) { const t = j / m, hw = o.w / 2 * smooth(Math.min(1, Math.min(t, 1 - t) * 5)); pts.push([lerp(o.s0, o.s1, t), o.u + hw]); }
      for (let j = m; j >= 0; j--) { const t = j / m, hw = o.w / 2 * smooth(Math.min(1, Math.min(t, 1 - t) * 5)); pts.push([lerp(o.s0, o.s1, t), o.u - hw]); }
      // doppelte Spitzen entfernen
      const w = toWorld(pts.filter((p, j) => j === 0 || Math.abs(p[0] - pts[j - 1][0]) + Math.abs(p[1] - pts[j - 1][1]) > 1e-6));
      const [hl, hh] = hRange(w);
      polyWalls(w, hl - 0.6, hh + 0.32, E_OBST, 'island');
      obst.push({ t: 'island', pts: w, h, height: 0.26 });
    } else {
      dyn.push(makeDyn(o, k));
    }
  });

  function makeDyn(o, k) {
    const om = TAU / o.per;
    const d = { t: o.t, o, id: k, caps: [], circ: [], floors: [] };
    if (o.t === 'windmill') {
      const fr = frame(o.s), w = fr.w;
      const sb = o.s - 0.5;
      const fb = frame(sb);
      // Mühlenhaus (statisch): zwei Blöcke links/rechts der Öffnung
      const hl = 0.34;
      for (const side of [1, -1]) {
        const pts = toWorld([[o.s - hl, side * o.open / 2], [o.s + hl, side * o.open / 2], [o.s + hl, side * (w / 2 + 0.12)], [o.s - hl, side * (w / 2 + 0.12)]]);
        polyWalls(pts, fr.h - 0.6, fr.h + 1.0, E_OBST, 'block');
      }
      // Flügel drehen sich vor dem Haus (bei s − 0,5): Nabe und Flügelspitze richten sich nach der Bodenhöhe DORT
      // (auf einer Schräge stießen die Flügel sonst in den Boden oder schwebten darüber)
      const hubY = fb.h + 1.28, Lb = 1.18, bw = 0.24, yB = fb.h + R;
      Object.assign(d, { x: fr.x, z: fr.z, h: fr.h, hLow: Math.min(fr.h, frame(o.s - 0.34).h, frame(o.s + 0.34).h), tx: fr.tx, tz: fr.tz, nx: fr.nx, nz: fr.nz, w, hubX: fb.x, hubZ: fb.z, hubY, Lb, bw, open: o.open, hl });
      d.eval = t => {
        const th = om * t + TAU * o.ph;
        d.angle = th; d.caps.length = 0;
        for (let j = 0; j < 4; j++) {
          let phi = th + j * PI / 2;
          phi = phi - TAU * Math.floor((phi + PI) / TAU);
          if (Math.abs(phi) > 0.75) continue;
          const c = dcos(phi), s = dsin(phi);
          const reach = (hubY - yB) / c;
          if (reach > Lb + 0.02) continue;
          const l = (hubY - yB) * s / c, half = bw / (2 * c);
          const vl = (hubY - yB) * om / (c * c);
          d.caps.push({ ax: fb.x + fb.nx * (l - half), az: fb.z + fb.nz * (l - half), bx: fb.x + fb.nx * (l + half), bz: fb.z + fb.nz * (l + half), rr: 0.05, y0: fb.h - 0.2, y1: fb.h + 0.25, vx: fb.nx * vl, vz: fb.nz * vl, e: 0.55 });
        }
      };
    } else if (o.t === 'spinner') {
      const [x, z, h] = pointAt(o.s, o.u || 0);
      const half = o.len / 2, w = o.dir * om, pl = plane(o.s, x, z, h);
      Object.assign(d, { x, z, h, half, gx: pl.gx, gz: pl.gz });
      d.eval = t => {
        const th = w * t + TAU * o.ph;
        d.angle = th;
        const c = dcos(th), s = dsin(th);
        const ha = pl.at(x - c * half, z - s * half), hb = pl.at(x + c * half, z + s * half);
        d.caps[0] = { ax: x - c * half, az: z - s * half, bx: x + c * half, bz: z + s * half, rr: 0.06, y0: Math.min(ha, hb) - 0.3, y1: Math.max(ha, hb) + 0.2, om: w, cx: x, cz: z, e: 0.6 };
      };
    } else if (o.t === 'pendulum') {
      const fr = frame(o.s);
      Object.assign(d, { x: fr.x, z: fr.z, h: fr.h, nx: fr.nx, nz: fr.nz, tx: fr.tx, tz: fr.tz, w: fr.w, r: o.r, amp: o.amp });
      d.eval = t => {
        const ph = om * t + TAU * o.ph;
        const u = o.amp * dsin(ph), vu = o.amp * om * dcos(ph);
        d.u = u;
        const k = fr.nlen || 1;
        d.circ[0] = { x: fr.x + fr.nx * u * k, z: fr.z + fr.nz * u * k, r: o.r, y0: fr.h - 0.3, y1: fr.h + 0.45, vx: fr.nx * vu, vz: fr.nz * vu, e: 0.7 };
      };
    } else if (o.t === 'slider') {
      const fr = frame(o.s), A = Math.max(0.1, fr.w / 2 - o.len / 2 - 0.02), ls = 0.3;
      Object.assign(d, { x: fr.x, z: fr.z, h: fr.h, nx: fr.nx, nz: fr.nz, tx: fr.tx, tz: fr.tz, w: fr.w, len: o.len, ls, A });
      d.eval = t => {
        const ph = om * t + TAU * o.ph;
        const u = A * dsin(ph), vu = A * om * dcos(ph);
        d.u = u;
        const cx = fr.x + fr.nx * u, cz = fr.z + fr.nz * u;
        const hx = fr.nx * o.len / 2, hz = fr.nz * o.len / 2, gx = fr.tx * ls / 2, gz = fr.tz * ls / 2;
        const P = [[cx - hx - gx, cz - hz - gz], [cx + hx - gx, cz + hz - gz], [cx + hx + gx, cz + hz + gz], [cx - hx + gx, cz - hz + gz]];
        for (let j = 0; j < 4; j++) { const p = P[j], q = P[(j + 1) % 4]; d.caps[j] = { ax: p[0], az: p[1], bx: q[0], bz: q[1], rr: 0.01, y0: fr.h - 0.3, y1: fr.h + 0.32, vx: fr.nx * vu, vz: fr.nz * vu, e: 0.62 }; }
      };
    } else if (o.t === 'gate') {
      const fr = frame(o.s);
      Object.assign(d, { x: fr.x, z: fr.z, h: fr.h, nx: fr.nx, nz: fr.nz, tx: fr.tx, tz: fr.tz, w: fr.w });
      const hw = fr.w / 2 + 0.1;
      d.eval = t => {
        let f = t / o.per + o.ph; f -= Math.floor(f);
        // offen (oben) für den Anteil o.open, dazwischen weiche Übergänge
        const tr = 0.1;
        let lift;
        if (f < tr) lift = smooth(f / tr); else if (f < o.open) lift = 1; else if (f < o.open + tr) lift = 1 - smooth((f - o.open) / tr); else lift = 0;
        d.lift = lift * 0.46;
        const y0 = fr.h - 0.02 + d.lift;
        d.caps[0] = { ax: fr.x + fr.nx * hw, az: fr.z + fr.nz * hw, bx: fr.x - fr.nx * hw, bz: fr.z - fr.nz * hw, rr: 0.07, y0, y1: y0 + 0.36, vx: 0, vz: 0, e: 0.6 };
      };
    } else if (o.t === 'orbiter') {
      const [x, z, h] = pointAt(o.s, o.u || 0), pl = plane(o.s, x, z, h);
      Object.assign(d, { x, z, h, rad: o.rad, r: o.r, n: o.n || 1, gx: pl.gx, gz: pl.gz, hAt: pl.at });
      // Mittelpfosten (statisch)
      circles.push({ x, z, r: 0.1, y0: h - 0.6, y1: h + 0.5, e: E_OBST, kind: 'post' });
      d.eval = t => {
        const th = om * t + TAU * o.ph;
        d.angle = th;
        for (let j = 0; j < d.n; j++) {
          const a = th + j * PI, c = dcos(a), s = dsin(a);
          const cx = x + c * o.rad, cz = z + s * o.rad, hc = pl.at(cx, cz);
          d.circ[j] = { x: cx, z: cz, r: o.r, y0: hc - 0.3, y1: hc + 0.45, vx: -s * o.rad * om, vz: c * o.rad * om, e: 0.7 };
        }
      };
    } else if (o.t === 'mover') {
      const fa = frame(o.s0), fb2 = frame(o.s1), fm = frame((o.s0 + o.s1) / 2);
      const halfL = (o.s1 - o.s0) / 2 + 0.06, A = fm.w / 2 + 0.25;
      Object.assign(d, { x: fm.x, z: fm.z, h: (fa.h + fb2.h) / 2, ha: fa.h, hb: fb2.h, tx: fm.tx, tz: fm.tz, nx: fm.nx, nz: fm.nz, halfL, len: o.len, A });
      d.eval = t => {
        const ph = om * t + TAU * o.ph;
        const u = A * dsin(ph), vu = A * om * dcos(ph);
        d.u = u;
        d.floors[0] = { cx: fm.x + fm.nx * u, cz: fm.z + fm.nz * u, tx: fm.tx, tz: fm.tz, nx: fm.nx, nz: fm.nz, halfL, halfW: o.len / 2, ha: fa.h, hb: fb2.h, vx: fm.nx * vu, vz: fm.nz * vu };
      };
    } else {
      d.eval = () => {};
    }
    d.eval(0);
    return d;
  }

  /* ─────────── Zonen, Teleporter, Loch, Abschlag ─────────── */
  const zones = spec.zones.map((z, k) => {
    const o = { ...z, id: k };
    if (z.t === 'turn') { const c = pointAt(z.s, z.u); o.cx = c[0]; o.cz = c[1]; o.h = c[2]; }   // Mittelpunkt der Drehscheibe
    return o;
  });
  const tele = spec.tele.map(t => {
    const a = pointAt(t.a[0], t.a[1]), b = pointAt(t.b[0], t.b[1]), fb = frame(t.b[0]);
    return { ax: a[0], az: a[1], ah: a[2], bx: b[0], bz: b[1], bh: b[2], dx: fb.tx, dz: fb.tz, sa: t.a[0], sb: t.b[0] };
  });
  const cupP = pointAt(spec.cup[0], spec.cup[1]);
  const cup = { x: cupP[0], z: cupP[1], h: cupP[2], s: spec.cup[0], u: spec.cup[1] };
  const teeP = pointAt(spec.tee[0], spec.tee[1]);
  const tee = { x: teeP[0], z: teeP[1], h: teeP[2], dx: S[0].tx, dz: S[0].tz };

  /* ─────────── Raster ─────────── */
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minH = Infinity, maxH = -Infinity;
  for (const t of tris) {
    minX = Math.min(minX, t.minX); maxX = Math.max(maxX, t.maxX); minZ = Math.min(minZ, t.minZ); maxZ = Math.max(maxZ, t.maxZ);
    for (const v of [t.a, t.b, t.c]) { minH = Math.min(minH, v[2]); maxH = Math.max(maxH, v[2]); }
  }
  for (const p of S) { minH = Math.min(minH, p.h - Math.abs(p.bk), p.h2 - Math.abs(p.bk)); maxH = Math.max(maxH, p.h + Math.abs(p.bk), p.h2 + Math.abs(p.bk)); minX = Math.min(minX, p.x - p.w); maxX = Math.max(maxX, p.x + p.w); minZ = Math.min(minZ, p.z - p.w); maxZ = Math.max(maxZ, p.z + p.w); }
  minX -= 2; minZ -= 2; maxX += 2; maxZ += 2;
  const GX = Math.ceil((maxX - minX) / CELL) + 1, GZ = Math.ceil((maxZ - minZ) / CELL) + 1;
  const gTri = new Array(GX * GZ), gSeg = new Array(GX * GZ), gCirc = new Array(GX * GZ);
  const cellsOf = (x0, z0, x1, z1, fn) => {
    const ix0 = clamp(Math.floor((x0 - minX) / CELL), 0, GX - 1), ix1 = clamp(Math.floor((x1 - minX) / CELL), 0, GX - 1);
    const iz0 = clamp(Math.floor((z0 - minZ) / CELL), 0, GZ - 1), iz1 = clamp(Math.floor((z1 - minZ) / CELL), 0, GZ - 1);
    for (let a = ix0; a <= ix1; a++) for (let b = iz0; b <= iz1; b++) fn(a * GZ + b);
  };
  const put = (g, k, v) => { (g[k] || (g[k] = [])).push(v); };
  tris.forEach(t => cellsOf(t.minX, t.minZ, t.maxX, t.maxZ, k => put(gTri, k, t)));
  const pad = R + 0.12;
  segs.forEach(s => cellsOf(Math.min(s.ax, s.bx) - pad - s.rr, Math.min(s.az, s.bz) - pad - s.rr, Math.max(s.ax, s.bx) + pad + s.rr, Math.max(s.az, s.bz) + pad + s.rr, k => put(gSeg, k, s)));
  circles.forEach(c => cellsOf(c.x - c.r - pad, c.z - c.r - pad, c.x + c.r + pad, c.z + c.r + pad, k => put(gCirc, k, c)));
  const EMPTY = [];
  const cellKey = (x, z) => {
    const ix = Math.floor((x - minX) / CELL), iz = Math.floor((z - minZ) / CELL);
    if (ix < 0 || iz < 0 || ix >= GX || iz >= GZ) return -1;
    return ix * GZ + iz;
  };

  const FH = { h: 0, nx: 0, ny: 1, nz: 0, s: 0, u: 0, surf: 0, ival: 0, mover: null };
  /** Höchster Boden unter (x,z), dessen Höhe ≤ yMax. Gibt ein wiederverwendetes Objekt oder null zurück. */
  function floorAt(x, z, yMax) {
    const k = cellKey(x, z);
    let best = null, bh = -Infinity, bu = 0, bv = 0, bw = 0, sm = false, snx = 0, sny = 1, snz = 0, ss = 0, su = 0, sbk = 0;
    if (k >= 0) {
      const list = gTri[k];
      if (list) for (let j = 0; j < list.length; j++) {
        const t = list[j];
        if (x < t.minX - 1e-6 || x > t.maxX + 1e-6 || z < t.minZ - 1e-6 || z > t.maxZ + 1e-6) continue;
        const v2x = x - t.a[0], v2z = z - t.a[1];
        const d20 = v2x * t.v0x + v2z * t.v0z, d21 = v2x * t.v1x + v2z * t.v1z;
        const v = (t.d11 * d20 - t.d01 * d21) * t.inv, w = (t.d00 * d21 - t.d01 * d20) * t.inv, u = 1 - v - w;
        if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue;
        if (t.trk) {
          const i = t.ival, sv = t.a[3] * u + t.b[3] * v + t.c[3] * w, uv = t.a[4] * u + t.b[4] * v + t.c[4] * w;
          const t0 = (sv - S[i].s) / ivl[i].ds, hw = lerp(S[i].w, S[i + 1].w, clamp(t0, 0, 1)) / 2;
          const P = smoothSurf(i, x, z, t0, (uv / hw + 1) / 2);
          if (P.h > yMax || P.h <= bh) continue;
          bh = P.h; best = t; sm = true; snx = P.nx; sny = P.ny; snz = P.nz; ss = P.s; su = P.u; sbk = P.bk;
          continue;
        }
        const h = t.a[2] * u + t.b[2] * v + t.c[2] * w;
        if (h > yMax || h <= bh) continue;
        bh = h; best = t; bu = u; bv = v; bw = w; sm = false;
      }
    }
    let mv = null;
    for (const d of dyn) for (const f of d.floors) {
      const dx = x - f.cx, dz = z - f.cz;
      const a = dx * f.tx + dz * f.tz, b = dx * f.nx + dz * f.nz;
      if (Math.abs(a) > f.halfL || Math.abs(b) > f.halfW) continue;
      const h = lerp(f.ha, f.hb, (a + f.halfL) / (2 * f.halfL));
      if (h > yMax || h <= bh) continue;
      bh = h; best = null; mv = f;
    }
    if (mv) {
      const sl = (mv.hb - mv.ha) / (2 * mv.halfL);
      const nl = Math.sqrt(1 + sl * sl);
      Object.assign(FH, { h: bh, nx: -mv.tx * sl / nl, ny: 1 / nl, nz: -mv.tz * sl / nl, s: -1, u: 0, surf: 3, ival: -1, mover: mv, bank: false });
      return FH;
    }
    if (!best) return null;
    const t = best;
    FH.h = bh; FH.surf = t.surf; FH.ival = t.ival; FH.mover = null;
    if (sm) { FH.nx = snx; FH.ny = sny; FH.nz = snz; FH.s = ss; FH.u = su; FH.bank = sbk !== 0 || ivl[t.ival].k0 !== 0 || ivl[t.ival].k1 !== 0; return FH; }
    FH.nx = t.nx; FH.ny = t.ny; FH.nz = t.nz; FH.bank = false;
    FH.s = t.a[3] * bu + t.b[3] * bv + t.c[3] * bw;
    FH.u = t.a[4] * bu + t.b[4] * bv + t.c[4] * bw;
    return FH;
  }
  function segsNear(x, z) { const k = cellKey(x, z); return k < 0 ? EMPTY : gSeg[k] || EMPTY; }
  function circlesNear(x, z) { const k = cellKey(x, z); return k < 0 ? EMPTY : gCirc[k] || EMPTY; }
  let dynT = NaN;
  function dynAt(t) { if (t === dynT) return dyn; dynT = t; for (const d of dyn) d.eval(t); return dyn; }
  function zoneAt(s, u) {
    let best = null;
    for (const z of zones) {
      let inside;
      if (z.sh === 'rect') inside = Math.abs(s - z.s) <= z.ls / 2 && Math.abs(u - z.u) <= z.lu / 2;
      else { const a = (s - z.s) / z.rs, b = (u - z.u) / z.ru; inside = a * a + b * b <= 1; }
      if (inside && (!best || PRIO[z.t] > PRIO[best.t])) best = z;
    }
    return best;
  }

  return {
    spec, S, fl, sf, N, tris, segs, circles, obst, dyn, zones, tele, cup, tee, cap, edgeL, edgeR, endR, ramps, wallPart, rampOpen,
    bounds: { minX, maxX, minZ, maxZ, minH, maxH }, killY: minH - 2.5,
    frame, pointAt, floorAt, segsNear, circlesNear, dynAt, zoneAt, idx,
    length: last.s,
  };
}
const PRIO = { water: 5, boost: 4, conveyor: 3, turn: 3, sand: 2, wind: 1.5, ice: 1 };
