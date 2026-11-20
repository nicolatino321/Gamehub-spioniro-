/**
 * courseMesh.js – Darstellung der Bahn selbst. Geometrie stammt 1:1 aus der Kollisionswelt
 * (build.js), damit Optik und Physik immer übereinstimmen.
 */
import { GB, colorOf, hash, lumpy } from './gb.js';
import { F } from '../course/generator.js';
import { CUP_R, CURB_W, WALL_H, WALL_HIGH } from '../core/const.js';

const THREE = globalThis.THREE;

export function buildCourseMesh(C, B, T) {
  const S = C.S, fl = C.fl, N = S.length;
  const feltMain = new GB(), feltO = new GB();      // Spielfläche (O = obere Fahrbahn bei Überführungen)
  const solidMain = new GB(), solidO = new GB(), solidT = new GB();   // Banden, Sockel, Brücken … (O = obere Fahrbahn, T = Tunnelröhre)
  let felt = feltMain, solid = solidMain;
  const group = new THREE.Group();
  const anim = [];                // Dinge mit update(t)
  const extraDeco = [];           // Deko-Punkte (z. B. Blumen auf der Insel)
  const UP = 0.0;
  const curbC = B.curb, curbTop = B.curbTop, plinth = B.plinth;
  /* ── Böschung: Gras-/Erdstreifen von der Bande hinunter zum Gelände, damit die Bahn in der Landschaft sitzt
        (statt wie eine Platte auf Stelzen zu stehen) ── */
  const bankG = new GB();
  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  const bankEnd = (P, o, hb) => {
    const g = T.height(P[0] + o[0] * (CURB_W + 0.1), P[1] + o[1] * (CURB_W + 0.1));   // Gelände direkt an der Bande
    const drop = hb - g;
    if (drop < 0.07) return null;
    const w = clampN(drop * 1.3 + 0.2, 0.4, 1.7);
    const ox = P[0] + o[0] * (CURB_W + w), oz = P[1] + o[1] * (CURB_W + w);
    const gh = Math.min(T.height(ox, oz) - 0.05, hb - 0.1);
    if (C.floorAt(ox, oz, hb + 0.45) || C.floorAt(P[0] + o[0] * (CURB_W + w * 0.5), P[1] + o[1] * (CURB_W + w * 0.5), hb + 0.45)) return null;   // dort liegt eine andere Bahnstelle
    return { ix: P[0] + o[0] * (CURB_W - 0.005), iz: P[1] + o[1] * (CURB_W - 0.005), ox, oz, gh, hb, e: CURB_W + w };
  };
  // Innen (an der Bande) dunkles Wiesengrün, außen genau die Geländefarbe an dieser Stelle → fließender Übergang
  const bankIn = () => { const v = T.vergeColor; return [v[0] * 0.8, v[1] * 0.84, v[2] * 0.78]; };
  const bank = (P0, P1, o0, o1, hb0, hb1, k) => {
    if (!T) return;
    const A = bankEnd(P0, o0, hb0), Bk = bankEnd(P1, o1, hb1);
    if (!A || !Bk) return;
    const cin = bankIn(), jit = (hash(k) - 0.5) * 0.02;
    const co = e => { const c = T.groundColor(e.gh, 0.5, e.e); return [c[0] + jit, c[1] + jit, c[2] + jit]; };
    bankG.quadV([A.ix, A.hb - 0.02, A.iz], [Bk.ix, Bk.hb - 0.02, Bk.iz], [Bk.ox, Bk.gh, Bk.oz], [A.ox, A.gh, A.oz], cin, cin, co(Bk), co(A));
  };

  /** Ecke zwischen Seitenböschung und Rückwand: schließt den Keil, durch den man sonst unter die Bahn sah. */
  const bankCorner = (Pside, oside, Pback, oback, hb) => {
    if (!T) return;
    const A = bankEnd(Pside, oside, hb), Bk = bankEnd(Pback, oback, hb);
    if (!A || !Bk) return;
    const cox = A.ox + (Bk.ox - Pback[0]), coz = A.oz + (Bk.oz - Pback[1]);
    const cgh = Math.min(T.height(cox, coz) - 0.05, hb - 0.1);
    const cin = bankIn(), jit = 0;
    const col = (x, z, y) => { const c = T.groundColor(y, 0.5, A.e); return [c[0] + jit, c[1] + jit, c[2] + jit]; };
    const ai = [A.ix, hb - 0.02, A.iz], bi = [Bk.ix, hb - 0.02, Bk.iz], ao = [A.ox, A.gh, A.oz], bo = [Bk.ox, Bk.gh, Bk.oz], co = [cox, cgh, coz];
    const cA = col(A.ox, A.oz, A.gh), cB = col(Bk.ox, Bk.oz, Bk.gh), cC = col(cox, coz, cgh);
    bankG.triV(ai, ao, co, cin, cA, cC); bankG.triV(ai, co, bo, cin, cC, cB); bankG.triV(ai, bo, bi, cin, cB, cin);
  };

  /* ── Spielfläche ── */
  // Um das Loch wird die Fläche ausgespart (echtes Loch); der Ausschnitt wird unten durch eine Polarscheibe ersetzt
  const CUPC = C.cup, CUT = CUP_R + 0.75;
  let holeR = 0;
  const feltPoly = (pts, col) => {
    let mn = 1e9, mx = 0;
    for (const p of pts) { const d = Math.hypot(p[0] - CUPC.x, p[2] - CUPC.z); if (d < mn) mn = d; if (d > mx) mx = d; }
    if (felt === feltMain && mn < CUT) { holeR = Math.max(holeR, mx); return; }
    if (pts.length === 4) felt.quad(pts[0], pts[1], pts[2], pts[3], col); else felt.tri(pts[0], pts[1], pts[2], col);
  };
  for (let i = 0; i < N - 1; i++) {
    if (fl[i] & F.GAP) continue;
    felt = (fl[i] & F.OVER) ? feltO : feltMain;
    const a = S[i], b = S[i + 1];
    const m = Math.max(2, Math.ceil(Math.max(a.w, b.w) / 0.42));
    const sm = (a.s + b.s) / 2;
    const surf = C.sf[i];
    let col;
    if (surf === 3) col = colorOf(B.wood, (i % 2 ? -0.03 : 0.02) + (hash(i) - 0.5) * 0.03);
    else if (surf === 4) col = colorOf(B.rock, (hash(i) - 0.5) * 0.05);
    else col = colorOf(B.felt[(fl[i] & F.GREEN) ? 0 : Math.floor(sm / 1.0) % 2 ? 1 : 0]);   // Grün: eine Farbe, keine Streifen
    for (let k = 0; k < m; k++) {
      const q0 = k / m, q1 = (k + 1) / m;
      const P = (e, q, h) => [C.edgeR[e][0] + (C.edgeL[e][0] - C.edgeR[e][0]) * q, h + UP, C.edgeR[e][1] + (C.edgeL[e][1] - C.edgeR[e][1]) * q];
      const c = surf === 0 && (k === 0 || k === m - 1) ? colorOf(B.feltEdge) : col;
      feltPoly([P(i, q0, a.h2), P(i + 1, q0, b.h), P(i + 1, q1, b.h), P(i, q1, a.h2)], c);
    }
  }
  felt = feltMain;
  // Abschlussrundung
  const last = S[N - 1];
  for (let k = 0; k < C.cap.length - 1; k++) {
    const p = C.cap[k], q = C.cap[k + 1];
    const ctr = [last.x, last.h + UP, last.z];
    const mid = (a, f) => [ctr[0] + (a[0] - ctr[0]) * f, ctr[1], ctr[2] + (a[1] - ctr[2]) * f];
    for (const [f0, f1, c] of [[0, 0.55, B.felt[0]], [0.55, 0.88, B.felt[0]], [0.88, 1, B.feltEdge]]) {
      if (f0 === 0) feltPoly([ctr, mid(q, f1), mid(p, f1)], c);
      else feltPoly([mid(p, f0), mid(p, f1), mid(q, f1), mid(q, f0)], c);
    }
  }

  /* ── Banden ── */
  const curbSeg = (P0, P1, o0, o1, hb0, hb1, top, kind, idx) => {
    const t0 = hb0 + top, t1 = hb1 + top;
    const O0 = [P0[0] + o0[0] * CURB_W, P0[1] + o0[1] * CURB_W], O1 = [P1[0] + o1[0] * CURB_W, P1[1] + o1[1] * CURB_W];
    const cc = colorOf(curbC, (idx % 2 ? -0.025 : 0.015));
    if (kind === 'rail') {
      // Brücke: niedrige Kante + Geländer
      const low = 0.07;
      solid.quad([P0[0], hb0, P0[1]], [P1[0], hb1, P1[1]], [P1[0], hb1 + low, P1[1]], [P0[0], hb0 + low, P0[1]], cc);
      solid.quad([P0[0], hb0 + low, P0[1]], [P1[0], hb1 + low, P1[1]], [O1[0], hb1 + low, O1[1]], [O0[0], hb0 + low, O0[1]], colorOf(curbTop));
      solid.quad([O0[0], hb0 + low, O0[1]], [O1[0], hb1 + low, O1[1]], [O1[0], hb1 - 0.2, O1[1]], [O0[0], hb0 - 0.2, O0[1]], colorOf(B.wood, -0.08));
      const mx = (P0[0] + O0[0]) / 2, mz = (P0[1] + O0[1]) / 2;
      if (idx % 3 === 0) solid.box(mx, hb0 + top / 2, mz, 0.045, top / 2, 0.045, 0, colorOf(B.wood, -0.05));
      const rx0 = (P0[0] + O0[0]) / 2, rz0 = (P0[1] + O0[1]) / 2, rx1 = (P1[0] + O1[0]) / 2, rz1 = (P1[1] + O1[1]) / 2;
      const rc = colorOf(B.wood, 0.04);
      const ox = o0[0] * 0.035, oz = o0[1] * 0.035;
      solid.quad([rx0 - ox, t0, rz0 - oz], [rx1 - ox, t1, rz1 - oz], [rx1 + ox, t1, rz1 + oz], [rx0 + ox, t0, rz0 + oz], rc);
      solid.quad([rx0 - ox, t0 - 0.05, rz0 - oz], [rx1 - ox, t1 - 0.05, rz1 - oz], [rx1 - ox, t1, rz1 - oz], [rx0 - ox, t0, rz0 - oz], rc);
      return;
    }
    solid.quad([P0[0], hb0 - 0.02, P0[1]], [P1[0], hb1 - 0.02, P1[1]], [P1[0], t1, P1[1]], [P0[0], t0, P0[1]], cc);
    solid.quad([P0[0], t0, P0[1]], [P1[0], t1, P1[1]], [O1[0], t1, O1[1]], [O0[0], t0, O0[1]], colorOf(curbTop, (idx % 2 ? 0.02 : 0)));
    const depth = kind === 'over' ? 0.25 : 1.6;
    if (kind === 'over' || !T) solid.quad([O0[0], t0, O0[1]], [O1[0], t1, O1[1]], [O1[0], hb1 - depth, O1[1]], [O0[0], hb0 - depth, O0[1]], colorOf(kind === 'over' ? B.wood : plinth, (idx % 2 ? -0.02 : 0)));
    else {
      // Außenseite der Bande: oben Holz, unten fließend in die Farbe der Landschaft (statt eines dunklen Sockels, der die Bahn wie eine Kiste aussehen lässt)
      const cw = colorOf(curbC, (idx % 2 ? -0.05 : -0.02)), v = T.vergeColor, vg = [v[0] * 0.85, v[1] * 0.88, v[2] * 0.8];
      // Die Außenwand reicht bis zum Boden darunter (auch über Schluchten und Gräben) – nichts hängt in der Luft
      const dn = (hb, O) => Math.max(0.25, Math.min(6, hb - T.height(O[0], O[1]) + 0.15));
      const d0 = dn(hb0, O0), d1 = dn(hb1, O1);
      solid.quad([O0[0], t0, O0[1]], [O1[0], t1, O1[1]], [O1[0], hb1 - 0.02, O1[1]], [O0[0], hb0 - 0.02, O0[1]], cw);
      solid.quadV([O0[0], hb0 - 0.02, O0[1]], [O1[0], hb1 - 0.02, O1[1]], [O1[0], hb1 - d1, O1[1]], [O0[0], hb0 - d0, O0[1]], cw, cw, vg, vg);
    }
  };
  // Wandabschnitt an Intervall k (null = keine Bande: Lücke, offene Kante oder außerhalb)
  const wallAt = (k, side) => {
    if (k < 0 || k >= N - 1 || (fl[k] & F.GAP) || (fl[k] & (side > 0 ? F.OPEN_L : F.OPEN_R))) return null;
    const f = fl[k];
    return { top: f & F.HIGH ? WALL_HIGH : f & F.BRIDGE ? 0.3 : WALL_H, kind: f & (F.BRIDGE | F.OVER) ? 'rail' : 'curb' };
  };
  /** Stirnfläche der Bande an einem Knoten (schließt den hohlen Querschnitt). */
  const wallEnd = (E, node, o, hb, w, side) => {
    const x = E[node][0], z = E[node][1], ox = x + o[0] * CURB_W, oz = z + o[1] * CURB_W;
    const y0 = hb - (w.kind === 'rail' ? 0.2 : 1.6), y1 = hb + w.top;
    solid.quad([x, y0, z], [ox, y0, oz], [ox, y1, oz], [x, y1, z], colorOf(curbC, side > 0 ? -0.06 : -0.08));
  };
  for (let i = 0; i < N - 1; i++) {
    const f = fl[i];
    if (f & F.GAP) continue;
    solid = (f & F.OVER) ? solidO : solidMain;      // obere Fahrbahn getrennt (blendet aus, wenn man darunter ist)
    const a = S[i], b = S[i + 1];
    const top = f & F.HIGH ? WALL_HIGH : f & F.BRIDGE ? 0.3 : WALL_H;
    const kind = f & (F.BRIDGE | F.OVER) ? 'rail' : 'curb';
    for (const side of [1, -1]) {
      const E = side > 0 ? C.edgeL : C.edgeR;
      const o0 = [a.nx * side, a.nz * side], o1 = [b.nx * side, b.nz * side];
      if (f & (side > 0 ? F.OPEN_L : F.OPEN_R)) {
        // offene Kante: nur Stirnfläche nach unten (Abgrund)
        if (T) {
          // Erdkante: oben Wiesengrün, nach unten bis zum Gelände (kein dunkler Felsabbruch)
          const v = T.vergeColor, top = [v[0] * 0.95, v[1] * 0.98, v[2] * 0.9], bot = [v[0] * 0.7, v[1] * 0.74, v[2] * 0.65];
          const dn = (h, P) => Math.max(0.2, Math.min(5, h - T.height(P[0], P[1]) + 0.12));
          solid.quadV([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - dn(b.h, E[i + 1]), E[i + 1][1]], [E[i][0], a.h2 - dn(a.h2, E[i]), E[i][1]], top, top, bot, bot);
        } else solid.quad([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - 1.4, E[i + 1][1]], [E[i][0], a.h2 - 1.4, E[i][1]], colorOf(B.rock, (i % 2 ? -0.04 : 0)));
        // Randleiste: eine helle, schmale Kante macht die ungesicherte Kante deutlich sichtbar
        { const ix0 = -o0[0] * 0.1, iz0 = -o0[1] * 0.1, ix1 = -o1[0] * 0.1, iz1 = -o1[1] * 0.1;
          solid.quad([E[i][0], a.h2 + 0.014, E[i][1]], [E[i + 1][0], b.h + 0.014, E[i + 1][1]], [E[i + 1][0] + ix1, b.h + 0.014, E[i + 1][1] + iz1], [E[i][0] + ix0, a.h2 + 0.014, E[i][1] + iz0], colorOf(B.curbTop, (i % 2 ? -0.04 : 0.02)));
          solid.quad([E[i][0], a.h2 - 0.04, E[i][1]], [E[i + 1][0], b.h - 0.04, E[i + 1][1]], [E[i + 1][0], b.h + 0.014, E[i + 1][1]], [E[i][0], a.h2 + 0.014, E[i][1]], colorOf(B.wood, -0.1)); }
        continue;
      }
      curbSeg(E[i], E[i + 1], o0, o1, a.h2, b.h, top, kind, i);
      if (kind === 'curb' && !(f & (F.OVER | F.BRIDGE | F.KICKER))) bank(E[i], E[i + 1], o0, o1, a.h2, b.h, i * 2 + (side > 0 ? 1 : 0));
      // Enden schließen, wo die Bande nicht nahtlos weiterläuft (Lücke, offene Kante, Stufe, Brücke)
      const me = { top, kind };
      const nx = wallAt(i + 1, side), pv = wallAt(i - 1, side);
      if (!nx || nx.top !== top || nx.kind !== kind || Math.abs(S[i + 1].h2 - b.h) > 1e-3) wallEnd(E, i + 1, o1, b.h, me, side);
      if (!pv || pv.top !== top || pv.kind !== kind || Math.abs(a.h - a.h2) > 1e-3) wallEnd(E, i, o0, a.h2, me, side);
    }
    // Unterseite erhöhter Abschnitte
    if (f & (F.BRIDGE | F.OVER)) {
      const d = 0.2;
      solid.quad([C.edgeL[i][0], a.h2 - d, C.edgeL[i][1]], [C.edgeL[i + 1][0], b.h - d, C.edgeL[i + 1][1]], [C.edgeR[i + 1][0], b.h - d, C.edgeR[i + 1][1]], [C.edgeR[i][0], a.h2 - d, C.edgeR[i][1]], colorOf(B.wood, -0.18));
      // Pfeiler
      if (i % 6 === 0) for (const E of [C.edgeL, C.edgeR]) {
        // keine Stütze dort, wo darunter eine andere Fahrbahn verläuft (Spirale/Überführung)
        if (f & F.OVER) {
          let blocked = false;
          for (const [dx, dz] of [[0, 0], [a.nx * 0.35, a.nz * 0.35], [-a.nx * 0.35, -a.nz * 0.35], [a.tx * 0.35, a.tz * 0.35], [-a.tx * 0.35, -a.tz * 0.35]]) {
            const fb = C.floorAt(E[i][0] + dx, E[i][1] + dz, a.h2 - 0.6);
            if (fb) { blocked = true; break; }
          }
          if (blocked) continue;
        }
        const g = T ? T.height(E[i][0], E[i][1]) : a.h2 - 3;
        const bottom = Math.min(g, T ? T.waterY : g) - 0.4;
        if (a.h2 - 0.2 - bottom > 0.3) solid.box(E[i][0], (a.h2 - 0.2 + bottom) / 2, E[i][1], 0.1, (a.h2 - 0.2 - bottom) / 2, 0.1, a.hd, colorOf(B.wood, -0.12));
      }
    }
  }
  solid = solidMain;
  // Rückwand + Rundung
  {
    const a = S[0];
    // Rückwand bis über die Seitenwände hinaus: schließt die Ecken (vorher fehlte dort ein Stück)
    const bR = [C.edgeR[0][0] - a.nx * CURB_W, C.edgeR[0][1] - a.nz * CURB_W], bL = [C.edgeL[0][0] + a.nx * CURB_W, C.edgeL[0][1] + a.nz * CURB_W];
    solid = (fl[0] & F.OVER) ? solidO : solidMain;
    curbSeg(bR, bL, [-a.tx, -a.tz], [-a.tx, -a.tz], a.h, a.h, WALL_H, (fl[0] & (F.OVER | F.BRIDGE)) ? 'over' : 'curb', 0);
    if (!(fl[0] & (F.OVER | F.BRIDGE))) {
      bank(bR, bL, [-a.tx, -a.tz], [-a.tx, -a.tz], a.h, a.h, 4001);
      bankCorner(C.edgeL[0], [a.nx, a.nz], bL, [-a.tx, -a.tz], a.h);
      bankCorner(C.edgeR[0], [-a.nx, -a.nz], bR, [-a.tx, -a.tz], a.h);
    }
    solid = solidMain;
    for (let k = 0; k < C.cap.length - 1; k++) {
      const p = C.cap[k], q = C.cap[k + 1];
      const op = [(p[0] - last.x) / C.endR, (p[1] - last.z) / C.endR], oq = [(q[0] - last.x) / C.endR, (q[1] - last.z) / C.endR];
      curbSeg(p, q, op, oq, last.h, last.h, WALL_H, 'curb', k);
      bank(p, q, op, oq, last.h, last.h, 5000 + k);
    }
  }
  // Stufen- und Lückenkanten
  for (let i = 1; i < N - 1; i++) {
    const p = S[i];
    const L = C.edgeL[i], Rr = C.edgeR[i];
    if (p.drop) solid.quad([Rr[0], p.h2, Rr[1]], [L[0], p.h2, L[1]], [L[0], p.h, L[1]], [Rr[0], p.h, Rr[1]], colorOf(plinth, 0.04));
    const gPrev = fl[i - 1] & F.GAP, gNext = fl[i] & F.GAP;
    const gapBot = (h, dir) => (T ? Math.max(h - 3, Math.min(h - 0.3, T.height((L[0] + Rr[0]) / 2 + p.tx * 0.6 * dir, (L[1] + Rr[1]) / 2 + p.tz * 0.6 * dir) - 0.1)) : h - 1.8);   // Fels bis zum Boden der Schlucht
    const rk = colorOf(B.rock, 0.02), rkd = colorOf(B.rock, -0.14);
    if (!gPrev && gNext) solid.quadV([L[0], p.h, L[1]], [Rr[0], p.h, Rr[1]], [Rr[0], gapBot(p.h, 1), Rr[1]], [L[0], gapBot(p.h, 1), L[1]], rk, rk, rkd, rkd);
    if (gPrev && !gNext) solid.quadV([Rr[0], p.h2, Rr[1]], [L[0], p.h2, L[1]], [L[0], gapBot(p.h2, -1), L[1]], [Rr[0], gapBot(p.h2, -1), Rr[1]], rk, rk, rkd, rkd);
  }
  // Schanze: Seitenwangen
  for (let i = 0; i < N - 1; i++) {
    if (!(fl[i] & F.KICKER)) continue;
    const a = S[i], b = S[i + 1];
    for (const E of [C.edgeL, C.edgeR]) solid.quad([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - 1.2, E[i + 1][1]], [E[i][0], a.h2 - 1.2, E[i][1]], colorOf(B.wood, -0.1));
  }

  /* ── Tunnel ── */
  const ARC = 7;
  const tunnelRing = (i, out) => {
    const p = S[i], h = i > 0 && fl[i - 1] & F.TUNNEL ? p.h : p.h2;
    const rx = p.w / 2 + CURB_W + 0.04 + out, ry = 1.18 + out;
    const pts = [];
    for (let k = 0; k <= ARC; k++) { const a = Math.PI * k / ARC; pts.push([p.x + p.nx * Math.cos(a) * rx, h + WALL_H * 0.6 + Math.sin(a) * ry, p.z + p.nz * Math.cos(a) * rx]); }
    return pts;
  };
  solid = solidT;                                   // Tunnelröhre separat: blendet durch, wenn man darin ist
  for (let i = 0; i < N - 1; i++) {
    if (!(fl[i] & F.TUNNEL)) continue;
    const A0 = tunnelRing(i, 0), A1 = tunnelRing(i + 1, 0), B0 = tunnelRing(i, 0.26), B1 = tunnelRing(i + 1, 0.26);
    for (let k = 0; k < ARC; k++) {
      solid.quad(A0[k], A0[k + 1], A1[k + 1], A1[k], colorOf(B.rock, -0.22 + (k % 2) * 0.03));
      solid.quad(B0[k], B1[k], B1[k + 1], B0[k + 1], colorOf(B.rock, (hash(i * 9 + k) - 0.5) * 0.08));
    }
    // Fuß der Röhre: Fels läuft bis zum Gelände hinunter und geht in die Bodenfarbe über (kein Spalt unter dem Tunnel)
    if (T) {
      const v = T.vergeColor, vg = [v[0] * 0.85, v[1] * 0.88, v[2] * 0.8], rk = colorOf(B.rock, -0.12);
      for (const k of [0, ARC]) {
        const p0 = B0[k], p1 = B1[k];
        const g0 = Math.min(p0[1] - 0.1, T.height(p0[0], p0[2]) - 0.15), g1 = Math.min(p1[1] - 0.1, T.height(p1[0], p1[2]) - 0.15);
        const sk = k === 0 ? [p0, p1, [p1[0], g1, p1[2]], [p0[0], g0, p0[2]]] : [p1, p0, [p0[0], g0, p0[2]], [p1[0], g1, p1[2]]];
        solidMain.quadV(sk[0], sk[1], sk[2], sk[3], rk, rk, vg, vg);
      }
    }
    const startHere = i === 0 || !(fl[i - 1] & F.TUNNEL), endHere = !(fl[i + 1] & F.TUNNEL);
    if (startHere || endHere) {
      const j = startHere ? i : i + 1;
      const In = tunnelRing(j, -0.02), Out = tunnelRing(j, 0.42);
      for (let k = 0; k < ARC; k++) solid.quad(In[k], Out[k], Out[k + 1], In[k + 1], colorOf(B.curbTop, k % 2 ? -0.05 : 0.02));
    }
  }
  solid = solidMain;

  const zoneG = new GB(), iceG = new GB();
  /* ── Abkürzungsrampen: Holzrampe mit Seitenbrettern, Stützen und gelben Pfeilen ── */
  for (const r of C.ramps || []) {
    const m = 8, wood = colorOf(B.wood, 0.04), woodDk = colorOf(B.wood, -0.12);
    for (let k = 0; k < m; k++) {
      const d0 = r.dS + (r.dE - r.dS) * k / m, d1 = r.dS + (r.dE - r.dS) * (k + 1) / m;
      const a0 = r.P(d0, r.hw), b0 = r.P(d0, -r.hw), a1 = r.P(d1, r.hw), b1 = r.P(d1, -r.hw);
      const y0 = r.hAt(d0) + 0.006, y1 = r.hAt(d1) + 0.006;
      solid.quad([b0[0], y0, b0[1]], [a0[0], y0, a0[1]], [a1[0], y1, a1[1]], [b1[0], y1, b1[1]], k % 2 ? colorOf(B.wood, 0.0) : wood);
      solid.quad([a0[0], y0 - 0.2, a0[1]], [b0[0], y0 - 0.2, b0[1]], [b1[0], y1 - 0.2, b1[1]], [a1[0], y1 - 0.2, a1[1]], woodDk);
    }
    // Seitenbretter (ab der Stelle, wo die Rampe die Bahn verlässt) und Stirnseite
    const mr = 6;
    for (let k = 0; k < mr; k++) {
      const d0 = r.dR + (r.dE - r.dR) * k / mr, d1 = r.dR + (r.dE - r.dR) * (k + 1) / mr;
      for (const sd of [1, -1]) {
        const o = r.P(d0, sd * (r.hw + 0.05)), q = r.P(d1, sd * (r.hw + 0.05)), oi = r.P(d0, sd * (r.hw - 0.03)), qi = r.P(d1, sd * (r.hw - 0.03));
        const ya = r.hAt(d0), yb = r.hAt(d1);
        solid.quad([o[0], ya - 0.2, o[1]], [q[0], yb - 0.2, q[1]], [q[0], yb + 0.17, q[1]], [o[0], ya + 0.17, o[1]], woodDk);
        solid.quad([oi[0], ya + 0.17, oi[1]], [qi[0], yb + 0.17, qi[1]], [q[0], yb + 0.17, q[1]], [o[0], ya + 0.17, o[1]], colorOf(B.wood, 0.1));
        solid.quad([qi[0], yb + 0.17, qi[1]], [oi[0], ya + 0.17, oi[1]], [oi[0], ya, oi[1]], [qi[0], yb, qi[1]], woodDk);
      }
    }
    // Pfeile auf der Rampe: zeigen in Flugrichtung
    for (let k = 0; k < 3; k++) {
      const d = r.dA + 0.1 + k * ((r.dE - r.dA - 0.5) / 3);
      const L = r.P(d, -0.3), Rr = r.P(d, 0.3), Tp = r.P(d + 0.32, 0), Ct = r.P(d + 0.1, 0);
      const yy = h => r.hAt(h) + 0.012;
      zoneG.tri([L[0], yy(d), L[1]], [Ct[0], yy(d + 0.1), Ct[1]], [Tp[0], yy(d + 0.32), Tp[1]], 0xffd23f);
      zoneG.tri([Rr[0], yy(d), Rr[1]], [Tp[0], yy(d + 0.32), Tp[1]], [Ct[0], yy(d + 0.1), Ct[1]], 0xffd23f);
    }
    // Stützen bis zum Gelände
    for (const [d, sd] of [[r.dE - 0.15, 1], [r.dE - 0.15, -1], [(r.dA + r.dE) / 2, 1], [(r.dA + r.dE) / 2, -1]]) {
      const q = r.P(d, sd * (r.hw - 0.08)), top = r.hAt(d) - 0.2;
      const g = T ? Math.min(T.height(q[0], q[1]), T.waterY + 0.1) : top - 1.5;
      if (top - g > 0.25) solid.box(q[0], (top + g) / 2 - 0.1, q[1], 0.06, (top - g) / 2 + 0.1, 0.06, 0, colorOf(B.wood, -0.18));
    }
  }

  /* ── Loch, Fahne, Abschlag ── */
  const cup = C.cup;
  // Echtes Loch: Schacht mit dunklen Wänden und Boden, weißer Rand, Fläche außen herum ausgespart
  const cupG = new GB();
  const DEPTH = 0.26, SEG = 24;      // flacher als der Boden unter der Bahn (0,3), sonst schaut das Gelände in den Schacht
  const cp = (a, r, y) => [cup.x + Math.cos(a) * r, y, cup.z + Math.sin(a) * r];
  const bands = [0x3b4048, 0x24272c, 0x101216];
  for (let k = 0; k < SEG; k++) {
    const a0 = k / SEG * Math.PI * 2, a1 = (k + 1) / SEG * Math.PI * 2;
    for (let j = 0; j < 3; j++) {
      const y0 = cup.h + 0.002 - DEPTH * j / 3, y1 = cup.h + 0.002 - DEPTH * (j + 1) / 3;
      cupG.quad(cp(a0, CUP_R, y0), cp(a1, CUP_R, y0), cp(a1, CUP_R, y1), cp(a0, CUP_R, y1), bands[j]);
    }
    cupG.tri(cp(0, 0, cup.h - DEPTH), cp(a0, CUP_R, cup.h - DEPTH), cp(a1, CUP_R, cup.h - DEPTH), 0x050506);
    cupG.quad(cp(a0, CUP_R, cup.h + 0.006), cp(a1, CUP_R, cup.h + 0.006), cp(a1, CUP_R + 0.04, cup.h + 0.006), cp(a0, CUP_R + 0.04, cup.h + 0.006), 0xf4f6f8);
  }
  group.add(new THREE.Mesh(cupG.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  if (holeR > 0) {
    const discG = new GB(), Rd = holeR + 0.03, y = cup.h + 0.002, RS = 3, DS2 = 28;
    const ex = S[N - 1].tx, ez = S[N - 1].tz;
    for (let j = 0; j < RS; j++) {
      const r0 = CUP_R + 0.04 + (Rd - CUP_R - 0.04) * j / RS, r1 = CUP_R + 0.04 + (Rd - CUP_R - 0.04) * (j + 1) / RS;
      for (let k = 0; k < DS2; k++) {
        const a0 = k / DS2 * Math.PI * 2, a1 = (k + 1) / DS2 * Math.PI * 2, am = (a0 + a1) / 2, rm = (r0 + r1) / 2;
        const along = Math.cos(am) * rm * ex + Math.sin(am) * rm * ez;       // vor/hinter dem Mittelpunkt der Rundung
        const col = B.felt[0];
        discG.quad(cp(a0, r0, y), cp(a1, r0, y), cp(a1, r1, y), cp(a0, r1, y), col);
      }
    }
    const dm = new THREE.Mesh(discG.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    dm.receiveShadow = true; group.add(dm);
  }
  const flag = new THREE.Group();
  {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.5, 6), new THREE.MeshLambertMaterial({ color: 0xf4f4f4 }));
    pole.position.y = 0.75; pole.castShadow = true; flag.add(pole);
    const clothG = new THREE.PlaneGeometry(0.52, 0.32, 6, 2); clothG.translate(0.26, 0, 0);
    const cloth = new THREE.Mesh(clothG, new THREE.MeshLambertMaterial({ color: B.accent, side: THREE.DoubleSide }));
    cloth.position.y = 1.32; cloth.castShadow = true; flag.add(cloth);
    flag.position.set(cup.x, cup.h, cup.z);
    group.add(flag);
    const base = clothG.attributes.position.array.slice();
    anim.push(t => {
      const p = clothG.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = base[i * 3]; p.setZ(i, Math.sin(t * 4 + x * 7) * 0.06 * x * 2); }
      p.needsUpdate = true; clothG.computeVertexNormals();
    });
  }
  // Abschlagmatte
  {
    const tee = C.tee, fr = C.frame(C.spec.tee[0]);
    const P = (a, b) => [tee.x + fr.tx * a + fr.nx * b, tee.h + 0.008, tee.z + fr.tz * a + fr.nz * b];
    // Liegt der Abschlag auf einer Überführung, gehören Matte und Marker zur oberen Fahrbahn (werden mit ihr durchsichtig)
    const ts = (fl[0] & F.OVER) ? solidO : solid;
    ts.quad(P(-0.45, -0.45), P(0.45, -0.45), P(0.45, 0.45), P(-0.45, 0.45), 0x2f6b3a);
    for (const sd of [-1, 1]) { const q = P(0, sd * 0.62); ts.cyl(q[0], q[2], tee.h, tee.h + 0.12, 0.06, 6, B.accent, 0xffffff, 0.02); }
  }

  /* ── Zonen ── */
  for (const z of C.zones) {
    if (z.t === 'water') continue;
    if (z.t === 'boost') {
      // Turbofeld: rosa Platte mit Tuschrand und gelben Pfeilen in Flugrichtung, pulsiert leicht (Cartoon-Design der Plattform)
      const pw = Math.max(0.5, Math.min(z.lu, C.frame(z.s).w - 0.2)), pl = Math.max(0.6, z.ls);
      const P = (a, b) => { const q = C.pointAt(z.s + a * pl / 2, z.u + b * pw / 2); return [q[0], q[2] + 0.014, q[1]]; };
      const pos = [], uv = [], d = z.dir || 1;
      for (const [a, b, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) { pos.push(...P(a, b)); uv.push(d > 0 ? uu : 1 - uu, vv); }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); bg.setIndex([0, 1, 2, 0, 2, 3]);
      const bm = new THREE.MeshBasicMaterial({ map: boostTexture(), side: THREE.DoubleSide, transparent: true, alphaTest: 0.4 });
      const bmesh = new THREE.Mesh(bg, bm); bmesh.renderOrder = 2; group.add(bmesh);
      anim.push(t => { const k = 0.9 + 0.1 * Math.sin(t * 6 + z.id); bm.color.setRGB(k, k, k); });
      continue;
    }
    if (z.t === 'ice') {
      // Eis: kräftiges Hellblau mit dunklerem Rand, glänzend und mit Glitzerpunkten – deutlich anders als Schnee, Beton oder Förderband
      const ptsI = zonePoly(C, z), ctrI = C.pointAt(z.s, z.u), yI = 0.009;
      for (let k = 0; k < ptsI.length; k++) {
        const p = ptsI[k], q = ptsI[(k + 1) % ptsI.length];
        iceG.tri([ctrI[0], ctrI[2] + yI, ctrI[1]], [q[0], q[2] + yI, q[1]], [p[0], p[2] + yI, p[1]], 0x4cb8e8);
        const sc = 0.84, P2 = [ctrI[0] + (p[0] - ctrI[0]) * sc, p[2] + yI + 0.004, ctrI[1] + (p[1] - ctrI[1]) * sc], Q2 = [ctrI[0] + (q[0] - ctrI[0]) * sc, q[2] + yI + 0.004, ctrI[1] + (q[1] - ctrI[1]) * sc];
        iceG.tri([ctrI[0], ctrI[2] + yI + 0.004, ctrI[1]], [Q2[0], Q2[1], Q2[2]], [P2[0], P2[1], P2[2]], 0xbcecff);
      }
      for (let k = 0; k < 9; k++) {
        const p = ptsI[Math.floor(hash(k * 7 + z.id * 3) * ptsI.length)], f = 0.2 + hash(k * 11 + z.id) * 0.6;
        const x = ctrI[0] + (p[0] - ctrI[0]) * f, zz = ctrI[1] + (p[1] - ctrI[1]) * f, h = ctrI[2] + (p[2] - ctrI[2]) * f + yI + 0.009, r = 0.035 + hash(k) * 0.03;
        iceG.quad([x - r, h, zz], [x, h, zz - r], [x + r, h, zz], [x, h, zz + r], 0xffffff);
      }
      continue;
    }
    const col = z.t === 'sand' ? 0xe0c98c : z.t === 'boost' ? 0xf08a2e : 0x2d3340;
    const y = 0.008;
    const pts = zonePoly(C, z);
    const ctr = C.pointAt(z.s, z.u);
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], q = pts[(k + 1) % pts.length];
      const c = z.t === 'sand' ? colorOf(col, (hash(k * 13 + z.id) - 0.5) * 0.08) : z.t === 'ice' ? colorOf(col, (hash(k * 7) - 0.5) * 0.06) : col;
      zoneG.tri([ctr[0], ctr[2] + y, ctr[1]], [q[0], q[2] + y, q[1]], [p[0], p[2] + y, p[1]], c);
    }
    if (z.t === 'boost') {
      // Pfeile
      for (let k = 0; k < 2; k++) {
        const s0 = z.s - 0.18 + k * 0.22;
        const A = C.pointAt(s0, z.u - 0.2), Bp = C.pointAt(s0 + 0.16, z.u), Cp = C.pointAt(s0, z.u + 0.2), D = C.pointAt(s0 + 0.07, z.u);
        zoneG.tri([A[0], A[2] + 0.014, A[1]], [D[0], D[2] + 0.014, D[1]], [Bp[0], Bp[2] + 0.014, Bp[1]], 0xffe14d);
        zoneG.tri([Cp[0], Cp[2] + 0.014, Cp[1]], [Bp[0], Bp[2] + 0.014, Bp[1]], [D[0], D[2] + 0.014, D[1]], 0xffe14d);
      }
    }
    if (z.t === 'conveyor') {
      // Warnstreifen an den Längskanten: macht die Fläche als Förderband erkennbar
      const lu2 = Math.min(z.lu, C.frame(z.s).w), nr = Math.max(2, Math.ceil(z.ls / 0.16));
      for (let k = 0; k < nr; k++) {
        const s0 = z.s - z.ls / 2 + z.ls * k / nr, s1 = z.s - z.ls / 2 + z.ls * (k + 1) / nr, rc = k % 2 ? 0x23252b : 0xffc400;
        for (const sd of [-1, 1]) {
          const o0 = C.pointAt(s0, z.u + sd * lu2 / 2), o1 = C.pointAt(s1, z.u + sd * lu2 / 2), i0 = C.pointAt(s0, z.u + sd * (lu2 / 2 - 0.07)), i1 = C.pointAt(s1, z.u + sd * (lu2 / 2 - 0.07));
          zoneG.quad([o0[0], o0[2] + 0.012, o0[1]], [o1[0], o1[2] + 0.012, o1[1]], [i1[0], i1[2] + 0.012, i1[1]], [i0[0], i0[2] + 0.012, i0[1]], rc);
        }
      }
      // Laufband: Textur mit großen gelben Pfeilspitzen, die in Laufrichtung über das Band wandern
      const TILE = 0.46, bw2 = Math.max(0.3, lu2 - 0.2), nSeg = Math.max(2, Math.ceil(z.ls / 0.2));
      const pos = [], uv = [], ix = [];
      const sA = z.s - z.ls / 2;
      for (let k = 0; k <= nSeg; k++) {
        const ss = sA + z.ls * k / nSeg;
        for (const sd of [-1, 1]) {
          const Pp = C.pointAt(ss, z.u + sd * bw2 / 2);
          pos.push(Pp[0], Pp[2] + 0.015, Pp[1]);
          uv.push(z.dir * (ss - sA) / TILE, (sd * bw2 / 2 + bw2 / 2) / TILE);
        }
        if (k > 0) { const q = k * 2; ix.push(q - 2, q - 1, q, q - 1, q + 1, q); }
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      sg.setIndex(ix);
      const tex = beltTexture().clone(); tex.needsUpdate = true;
      const sm = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, color: 0xe6e6e6 }));
      sm.renderOrder = 2; group.add(sm);
      anim.push(t => { tex.offset.x = -(t * z.v) / TILE; });
    }
  }
  if (zoneG.count) { const m = new THREE.Mesh(zoneG.build(), new THREE.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = true; group.add(m); }
  if (iceG.count) { const m = new THREE.Mesh(iceG.build(), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 140, specular: 0xffffff, flatShading: true })); m.receiveShadow = true; group.add(m); }
  // Wasserlöcher in der Bahn
  for (const z of C.zones) {
    if (z.t !== 'water') continue;
    const pts = zonePoly(C, z);
    const wg = new GB(), ctr = C.pointAt(z.s, z.u);
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], q = pts[(k + 1) % pts.length];
      wg.tri([ctr[0], ctr[2] - 0.035, ctr[1]], [q[0], q[2] - 0.035, q[1]], [p[0], p[2] - 0.035, p[1]], B.water);
      solid.quad([p[0], p[2] + 0.01, p[1]], [q[0], q[2] + 0.01, q[1]], [q[0], q[2] - 0.04, q[1]], [p[0], p[2] - 0.04, p[1]], colorOf(B.rock, -0.1));
      if (k % 2 === 0) { const m = new THREE.Matrix4().makeScale(1, 0.6, 1).setPosition(p[0], p[2] + 0.01, p[1]); solid.add(lumpy(0.07, 0, 0.4, k + z.id * 17), m, colorOf(B.rock, (hash(k) - 0.5) * 0.1)); }
    }
    const wm = new THREE.Mesh(wg.build(), new THREE.MeshPhongMaterial({ color: B.water, flatShading: true, shininess: 90, transparent: true, opacity: 0.9 }));
    group.add(wm);
    anim.push(t => { wm.position.y = Math.sin(t * 2 + z.id) * 0.004; });
  }

  /* ── Teleporter ── */
  for (const tp of C.tele) {
    for (const [x, h, z, col] of [[tp.ax, tp.ah, tp.az, 0xff7a3d], [tp.bx, tp.bh, tp.bz, 0x3dc5ff]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.045, 5, 14), new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.45 }));
      ring.rotation.x = Math.PI / 2; ring.position.set(x, h + 0.03, z); group.add(ring);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.25, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55 }));
      disc.rotation.x = -Math.PI / 2; disc.position.set(x, h + 0.012, z); group.add(disc);
      anim.push(t => { disc.rotation.z = t * 2.2; disc.material.opacity = 0.4 + Math.sin(t * 4) * 0.15; });
    }
  }

  /* ── Statische Hindernisse ── */
  const bumpers = [];
  for (const o of C.obst) {
    if (o.t === 'post') {
      // Holzpoller mit dunklem Band und Steinkappe
      solid.cyl(o.x, o.z, o.h - 0.02, o.h + o.height, o.r, 8, colorOf(B.wood, -0.1), colorOf(B.rock, 0.02));
      solid.cyl(o.x, o.z, o.h + o.height * 0.5, o.h + o.height * 0.66, o.r + 0.012, 8, colorOf(B.wood, -0.28), null);
      solid.cyl(o.x, o.z, o.h - 0.02, o.h + 0.07, o.r + 0.03, 8, colorOf(B.rock, -0.05), colorOf(B.rock, 0.04));
    } else if (o.t === 'bumper') {
      // Federpuffer: Holzfass mit Gummiring in der Akzentfarbe der Welt
      const g = new GB();
      g.cyl(0, 0, 0, o.height, o.r, 10, colorOf(B.wood, -0.12), colorOf(B.wood, 0.05));
      g.cyl(0, 0, o.height * 0.3, o.height * 0.62, o.r + 0.03, 10, colorOf(B.accent, -0.06), null);
      g.cyl(0, 0, o.height - 0.01, o.height + 0.03, o.r * 0.8, 10, colorOf(B.rock, -0.15), colorOf(B.rock, -0.05));
      const m = new THREE.Mesh(g.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      m.position.set(o.x, o.h, o.z); m.castShadow = true; group.add(m);
      bumpers.push({ mesh: m, ref: o.ref, hitT: -9 });
    } else if (o.t === 'rock') {
      const tops = o.pts.map((_, k) => o.h + o.height * (0.75 + hash(k * 17 + Math.round(o.h * 100)) * 0.45));
      solid.prism(o.pts.map(p => [p[0], p[1]]), o.h - 0.05, k => tops[k], k => colorOf(B.rock, (hash(k * 3) - 0.5) * 0.12), k => colorOf(B.rock, 0.06 + (hash(k * 5) - 0.5) * 0.1), { peak: 0.12 });
    } else if (o.t === 'block') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), o.h - 0.05, o.h + o.height, colorOf(B.wood, -0.1), colorOf(B.wood, 0.06));
    } else if (o.t === 'wedge') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), o.h - 0.05, o.h + o.height, colorOf(B.rock, -0.06), colorOf(B.rock, 0.08));
    } else if (o.t === 'island') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), o.h - 0.05, o.h + o.height, colorOf(B.rock, -0.05), colorOf(B.ground.mid, 0.02));
      for (let k = 0; k < o.pts.length; k += 3) {
        const p = o.pts[k], q = o.pts[o.pts.length - 1 - k];
        extraDeco.push({ x: (p[0] * 0.6 + q[0] * 0.4), z: (p[1] * 0.6 + q[1] * 0.4), y: o.h + o.height, kind: k % 2 ? 'flower' : 'bush', s: 0.6 });
      }
    }
  }
  anim.push(t => {
    for (const b of bumpers) {
      const k = Math.max(0, 1 - (t - b.hitT) * 5);
      b.mesh.scale.set(1 + k * 0.25, 1 - k * 0.15, 1 + k * 0.25);
    }
  });

  const mkMat = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (bankG.count) { const bm = new THREE.Mesh(bankG.build(), mkMat()); bm.receiveShadow = true; bm.name = 'bank'; group.add(bm); }
  const feltMesh = new THREE.Mesh(feltMain.build(), mkMat());
  feltMesh.receiveShadow = true; feltMesh.name = 'felt';
  const solidMesh = new THREE.Mesh(solidMain.build(), mkMat());
  solidMesh.castShadow = true; solidMesh.receiveShadow = true; solidMesh.name = 'solid';
  group.add(feltMesh, solidMesh);
  // Obere Fahrbahn bei Überführungen/Spiralen: wird durchsichtig, wenn man darunter ist oder von oben schaut
  const overMats = [];
  for (const g of [feltO, solidO]) {
    if (!g.count) continue;
    const m = new THREE.Mesh(g.build(), mkMat());
    m.castShadow = true; m.receiveShadow = true; m.name = 'over';
    overMats.push(m.material); group.add(m);
  }
  const tunMats = [];
  if (solidT.count) { const m = new THREE.Mesh(solidT.build(), mkMat()); m.castShadow = true; m.name = 'tunnel'; tunMats.push(m.material); group.add(m); }
  return {
    group, flag, extraDeco, occluders: [solidMesh], hasOver: overMats.length > 0, hasTunnel: tunMats.length > 0,
    update(t) { for (const f of anim) f(t); },
    bump(ref, t) { for (const b of bumpers) if (b.ref === ref) b.hitT = t; },
  };
}

/** Turbofeld-Textur: abgerundete rosa Platte mit dunklem Rand und drei gelben Pfeilspitzen (zeigen nach +x). */
let BOOST_TEX = null;
function boostTexture() {
  if (BOOST_TEX) return BOOST_TEX;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  const rr = (px, py, w, h, r) => { x.beginPath(); x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r); x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath(); };
  rr(8, 8, 240, 240, 46); x.fillStyle = '#150f2b'; x.fill();
  rr(22, 22, 212, 212, 34); x.fillStyle = '#ff5fa2'; x.fill();
  rr(30, 30, 196, 80, 26); x.fillStyle = 'rgba(255,255,255,0.16)'; x.fill();
  x.lineJoin = 'round'; x.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const ox = 58 + k * 52;
    x.beginPath(); x.moveTo(ox, 78); x.lineTo(ox + 44, 128); x.lineTo(ox, 178);
    x.strokeStyle = '#150f2b'; x.lineWidth = 38; x.stroke();
    x.strokeStyle = '#ffd23f'; x.lineWidth = 22; x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  BOOST_TEX = t;
  return t;
}

/** Laufband-Textur: dunkles Band mit großen gelben Pfeilspitzen (zeigen nach +x = Laufrichtung). */
let BELT_TEX = null;
function beltTexture() {
  if (BELT_TEX) return BELT_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#2d3340'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#383f4e'; x.fillRect(0, 0, 128, 14); x.fillRect(0, 114, 128, 14);
  x.strokeStyle = '#ffcf33'; x.lineWidth = 22; x.lineJoin = 'miter'; x.lineCap = 'butt';
  x.beginPath(); x.moveTo(28, 26); x.lineTo(92, 64); x.lineTo(28, 102); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  BELT_TEX = t;
  return t;
}

/** Umriss einer Zone in Weltkoordinaten [x, z, h]. */
export function zonePoly(C, z) {
  const pts = [];
  if (z.sh === 'ell') {
    for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2; pts.push(C.pointAt(z.s + Math.cos(a) * z.rs, z.u + Math.sin(a) * z.ru)); }
  } else {
    const n = Math.max(2, Math.ceil(z.ls / 0.3));
    const lu = Math.min(z.lu, C.frame(z.s).w);
    for (let k = 0; k <= n; k++) pts.push(C.pointAt(z.s - z.ls / 2 + z.ls * k / n, z.u - lu / 2));
    for (let k = n; k >= 0; k--) pts.push(C.pointAt(z.s - z.ls / 2 + z.ls * k / n, z.u + lu / 2));
  }
  return pts;
}
