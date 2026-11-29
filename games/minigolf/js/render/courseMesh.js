/**
 * courseMesh.js – Darstellung der Bahn selbst. Geometrie stammt 1:1 aus der Kollisionswelt
 * (build.js), damit Optik und Physik immer übereinstimmen.
 */
import { GB, colorOf, hash, lumpy } from './gb.js';
import { F } from '../course/generator.js';
import { CUP_R, CURB_W, WALL_H, WALL_HIGH } from '../core/const.js';

const THREE = globalThis.THREE;

export function buildCourseMesh(C, B, T, meshH) {
  const S = C.S, fl = C.fl, N = S.length;
  const feltMain = new GB(), feltO = new GB();      // Spielfläche (O = obere Fahrbahn bei Überführungen)
  const solidMain = new GB(), solidO = new GB(), solidT = new GB();   // Banden, Sockel, Brücken … (O = obere Fahrbahn, T = Tunnelröhre)
  let felt = feltMain, solid = solidMain;
  const group = new THREE.Group();
  const anim = [];                // Dinge mit update(t)
  const extraDeco = [];           // Deko-Punkte (z. B. Blumen auf der Insel)
  const UP = 0.0;
  const curbC = B.curb, curbTop = B.curbTop, plinth = B.plinth;
  // Boden, wie er tatsächlich gezeichnet wird (feines Geländegitter; zwischen den Gitterpunkten oft tiefer als die Gelände-Funktion).
  // Alles, was an das Gelände anschließt (Böschung, Bretter, Kanten), richtet sich danach – sonst bleibt ein Spalt, durch den man sieht.
  const ground = (x, z) => (T ? Math.min(T.height(x, z), meshH ? meshH(x, z) : Infinity) : -Infinity);
  /* ── Böschung: ein Hang von der Bande hinunter ins Gelände. Jeder Punkt liegt auf einer gerundeten Schulterlinie (erst flach,
        dann steiler), höchstens aber knapp unter dem gezeichneten Boden: Sie kann nie frei schweben, und wo das Gelände höher liegt,
        verschwindet sie einfach darin. Wo sie endet (Stufe, Spalt, offene Kante, Rampe, Brücke), schließt eine Seitenfläche bis zum Boden. ── */
  const bankG = new GB();
  const SK_D = [0, 0.2, 0.45, 0.8, 1.25, 1.8, 2.5];        // Abstände der Profilpunkte von der Außenseite der Bande
  const SK_BURY = 0.05;                                    // so tief unter dem Boden liegen Punkte, die ihn erreicht haben
  const shoulder = d => 0.28 * d + 0.24 * d * d;           // Abfall unter dem Wandfuß: 0,2 m → 7 cm, 0,8 → 38 cm, 1,8 → 1,3 m
  // Innen (an der Bande) dunkles Wiesengrün, außen die Geländefarbe → fließender Übergang
  const bankIn = () => { const v = T.vergeColor; return [v[0] * 0.8, v[1] * 0.84, v[2] * 0.78]; };
  const profCache = new Map();
  // Abbruchkante am Spalt: dasselbe Prinzip in Fahrtrichtung, aber als steile Schluchtwand (wie das Gelände dort: Steigung ~1,3)
  // (gleiche Form wie das Gelände an der Lücke, terrain.js: 0,3 unter der Kante, dann Steigung 1,3 – so füllt die Wand nur aus,
  //  wo das grobe Gitter tiefer liegt, und steht nicht als eigene Fläche vor dem Gelände)
  const CL_D = [0, 0.06, 0.2, 0.45, 0.8, 1.3, 2.0];
  const cliff = d => Math.min(1, d / 0.06) * 0.28 + 1.3 * d;
  /** Profil der Böschung ab der Außenseite der Bande (P = Punkt auf der Bahnkante, o = Richtung nach außen). Punkte [x, y, z, Boden, d].
   *  steep: Schluchtwand am Spalt (beginnt direkt an der Kante statt hinter der Bande). */
  const skirtProfile = (P, o, hb, steep = false) => profileAt(steep ? P : [P[0] + o[0] * CURB_W, P[1] + o[1] * CURB_W], o, hb, steep ? 1 : 0);
  /** Profil ab dem Punkt Q in Richtung o; mix 0 = Böschung (gerundete Schulter), 1 = Schluchtwand, dazwischen stufenlos. */
  const profileAt = (Q, o, hb, mix) => {
    const key = Q[0].toFixed(4) + ',' + Q[1].toFixed(4) + ',' + o[0].toFixed(4) + ',' + o[1].toFixed(4) + ',' + hb.toFixed(4) + ',' + mix.toFixed(3);
    const hit = profCache.get(key);
    if (hit) return hit;
    const fall = d => shoulder(d) * (1 - mix) + cliff(d) * mix;
    const pts = [];
    let stop = false;
    for (let k = 0; k < SK_D.length; k++) {
      const d = SK_D[k] * (1 - mix) + CL_D[k] * mix, x = Q[0] + o[0] * d, z = Q[1] + o[1] * d;
      if (k > 0 && !stop && C.floorAt(x, z, hb + 0.45)) stop = true;          // dort liegt eine andere Bahnstelle: Hang endet davor
      if (stop) { const q = pts[k - 1]; pts.push([q[0], q[1], q[2], q[3], q[4]]); continue; }
      const g = ground(x, z) - SK_BURY;
      pts.push([x, k === 0 ? hb - 0.02 * (1 - mix) : Math.min(hb - 0.02 - fall(d), g), z, g, d]);
    }
    const steep = mix > 0.5;
    // Der äußerste Punkt liegt immer auf dem Boden – nichts endet in der Luft
    let li = pts.length - 1;
    while (li > 0 && pts[li][4] === pts[li - 1][4]) li--;
    if (li > 0) for (let k = li; k < pts.length; k++) pts[k][1] = pts[li][3];
    pts.steep = steep;
    profCache.set(key, pts);
    return pts;
  };
  const buried = q => q[1] <= q[3] + 1e-4;
  const skCol = (Pp, k, jit = 0) => {
    if (k === 0 && !Pp.steep) return bankIn();
    const kk = Math.max(1, k), sl = Math.abs(Pp[kk - 1][1] - Pp[kk][1]) / Math.max(0.05, Pp[kk][4] - Pp[kk - 1][4]);
    const c = T.groundColor(Pp[k][1], Pp.steep ? Math.max(1.2, sl) : Math.min(sl, 1.2), Pp[k][4] + CURB_W);
    // Schluchtwand: je Eckpunkt leicht andere Helligkeit → Felsfacetten wie im übrigen Gelände statt einer glatten Tafel
    if (Pp.steep && k > 0) jit += (hash(Math.round(Pp[k][0] * 31) * 977 + Math.round(Pp[k][2] * 47) * 131 + k) - 0.5) * 0.09;
    return [c[0] + jit, c[1] + jit, c[2] + jit];
  };
  /** Hangstreifen zwischen zwei Profilen. */
  const skirtStrip = (A, Bp, k0) => {
    const jit = (hash(k0) - 0.5) * 0.02;
    for (let k = 0; k < SK_D.length - 1; k++) {
      if (k > 0 && buried(A[k]) && buried(Bp[k]) && buried(A[k + 1]) && buried(Bp[k + 1])) continue;   // ganz im Boden: unsichtbar
      bankG.quadV(A[k], Bp[k], Bp[k + 1], A[k + 1], skCol(A, k, jit), skCol(Bp, k, jit), skCol(Bp, k + 1, jit), skCol(A, k + 1, jit));
    }
  };
  /** Seitenfläche am Ende einer Böschung: vom Profil A hinunter bis zum Profil U (gleiche Lage, tiefer) bzw. bis in den Boden. */
  const skirtCap = (A, U) => {
    for (let k = 0; k < SK_D.length - 1; k++) {
      const a0 = A[k], a1 = A[k + 1];
      const b0 = U ? U[k] : [a0[0], a0[3] - 0.04, a0[2], a0[3], a0[4]], b1 = U ? U[k + 1] : [a1[0], a1[3] - 0.04, a1[2], a1[3], a1[4]];
      if (a0[1] - b0[1] < 0.01 && a1[1] - b1[1] < 0.01) continue;
      const c0 = skCol(A, Math.max(1, k)), c1 = skCol(A, k + 1);
      const d0 = T.groundColor(b0[1], 1.0, b0[4] + CURB_W), d1 = T.groundColor(b1[1], 1.0, b1[4] + CURB_W);
      bankG.quadV(a0, a1, b1, b0, c0, c1, d1, d0);
    }
  };
  /** Ecke: Fächer aus Profilen ab demselben Außenpunkt Q, deren Richtung von oA nach oB dreht (und deren Form von mixA nach mixB). */
  const skirtFan = (Q, oA, oB, hb, k0, mixA = 0, mixB = 0) => {
    const seq = [];
    for (let s = 0; s <= 4; s++) {
      const f = s / 4; let ox = oA[0] * (1 - f) + oB[0] * f, oz = oA[1] * (1 - f) + oB[1] * f;
      const l = Math.hypot(ox, oz) || 1; ox /= l; oz /= l;
      seq.push(profileAt(Q, [ox, oz], hb, mixA + (mixB - mixA) * f));
    }
    for (let s = 0; s < seq.length - 1; s++) skirtStrip(seq[s], seq[s + 1], k0 + s);
    return seq;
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
      // (Steilkurve: quer geneigt – rechter Rand −bk, linker +bk)
      const P = (e, q, h) => [C.edgeR[e][0] + (C.edgeL[e][0] - C.edgeR[e][0]) * q, h + (S[e].bk || 0) * (2 * q - 1) + UP, C.edgeR[e][1] + (C.edgeL[e][1] - C.edgeR[e][1]) * q];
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
  const curbSeg = (P0, P1, o0, o1, hb0, hb1, top, kind, idx, top1 = top, lim = null) => {
    const t0 = hb0 + top, t1 = hb1 + top1;
    const O0 = [P0[0] + o0[0] * CURB_W, P0[1] + o0[1] * CURB_W], O1 = [P1[0] + o1[0] * CURB_W, P1[1] + o1[1] * CURB_W];
    const cc = colorOf(curbC, (idx % 2 ? -0.025 : 0.015));
    if (kind === 'rail') {
      // Brücke: niedrige Kante + Geländer
      const low = 0.07;
      solid.quad([P0[0], hb0, P0[1]], [P1[0], hb1, P1[1]], [P1[0], hb1 + low, P1[1]], [P0[0], hb0 + low, P0[1]], cc);
      solid.quad([P0[0], hb0 + low, P0[1]], [P1[0], hb1 + low, P1[1]], [O1[0], hb1 + low, O1[1]], [O0[0], hb0 + low, O0[1]], colorOf(curbTop));
      solid.quad([O0[0], hb0 + low, O0[1]], [O1[0], hb1 + low, O1[1]], [O1[0], hb1 - 0.2, O1[1]], [O0[0], hb0 - 0.2, O0[1]], colorOf(B.wood, -0.08));
      const mx = (P0[0] + O0[0]) / 2, mz = (P0[1] + O0[1]) / 2;
      if (idx % 3 === 0) solid.box(mx, hb0 + top / 2, mz, 0.045, top / 2, 0.045, 0, colorOf(B.wood, -0.05));   // (Pfosten ragen nur dort, wo das Geländer schon volle Höhe hat)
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
      const dn = (hb, O) => Math.max(0.25, Math.min(6, hb - ground(O[0], O[1]) + 0.15));
      // Wo eine Böschung an den Wandfuß anschließt, genügt ein kurzes Außenbrett (kein langes Brett bis zum Boden)
      const d0 = lim ? Math.min(lim[0], dn(hb0, O0)) : dn(hb0, O0), d1 = lim ? Math.min(lim[1], dn(hb1, O1)) : dn(hb1, O1);
      solid.quad([O0[0], t0, O0[1]], [O1[0], t1, O1[1]], [O1[0], hb1 - 0.02, O1[1]], [O0[0], hb0 - 0.02, O0[1]], cw);
      solid.quadV([O0[0], hb0 - 0.02, O0[1]], [O1[0], hb1 - 0.02, O1[1]], [O1[0], hb1 - d1, O1[1]], [O0[0], hb0 - d0, O0[1]], cw, cw, vg, vg);
    }
  };
  // Wandabschnitt an Intervall k (null = keine Bande: Lücke, offene Kante oder außerhalb)
  // Übergang Land ↔ Brücke: Bande und Geländer laufen über wenige Stützpunkte auf die Höhe der anderen Seite aus
  // (vorher: hohe Landbande mit 1,6 m tiefer Stirnfläche direkt neben der niedrigen Brückenkante = dicke Kante)
  const railLike = k => k >= 0 && k < N - 1 && !(fl[k] & F.GAP) && !!(fl[k] & (F.BRIDGE | F.OVER));
  const gapAt = k => k >= 0 && k < N - 1 && !!(fl[k] & F.GAP);
  const openAt = (k, side) => k >= 0 && k < N - 1 && !!(fl[k] & (side > 0 ? F.OPEN_L : F.OPEN_R));
  const sideKey = (k, side) => k * 2 + (side > 0 ? 1 : 0);
  const partAt = (k, side) => (C.wallPart && C.wallPart.get(sideKey(k, side))) || null;      // Bande nur auf einem Teil des Abschnitts (Rampenmündung)
  const rampMouth = (k, side) => !!(C.rampOpen && C.rampOpen.has(sideKey(k, side)));
  // Auch der Übergang von Bande zu offener Kante (Erdkante) läuft über wenige Stützpunkte aus – je Seite getrennt.
  // Nicht an der Mündung einer Rampe: Dort steht die Bande in voller Höhe bis an die Rampenbretter.
  const openT = (k, side) => openAt(k, side) && !rampMouth(k, side) && !partAt(k, side);
  const edgeNode = (j, side) => j > 0 && j < N - 1 && (railLike(j - 1) !== railLike(j) || gapAt(j - 1) !== gapAt(j) || openT(j - 1, side) !== openT(j, side));
  const nodeDists = { 1: new Float32Array(N).fill(99), '-1': new Float32Array(N).fill(99) };
  for (const side of [1, -1]) {
    const nd = nodeDists[side];
    let d = 99;
    for (let j = 0; j < N; j++) { d = edgeNode(j, side) ? 0 : d + 1; if (d < nd[j]) nd[j] = d; }
    d = 99;
    for (let j = N - 1; j >= 0; j--) { d = edgeNode(j, side) ? 0 : d + 1; if (d < nd[j]) nd[j] = d; }
  }
  const TAPER_LOW = 0.14;     // nie niedriger als der Ballradius (0,11): die Bande bleibt ein Hindernis
  const topNode = (k, node, side) => {     // Bandenhöhe über der Fläche am Knoten `node` des Abschnitts k
    const f = fl[k];
    if (f & F.HIGH) return WALL_HIGH;
    const d = nodeDists[side][node];
    if (f & (F.BRIDGE | F.OVER)) return TAPER_LOW + (0.3 - TAPER_LOW) * Math.min(1, d / 3);
    return d >= 6 ? WALL_H : TAPER_LOW + (WALL_H - TAPER_LOW) * (d / 6);
  };
  // Schanze: Tiefe von Seitenwange und Außenbrett läuft zur Spitze hin von 1,2 m auf 0,25 m aus (kein freihängendes Brett am Spalt)
  const kickAhead = k => { let a = 0; while (a < 9 && k + 1 + a < N - 1 && (fl[k + 1 + a] & F.KICKER)) a++; return a; };
  const cheekD = n => 0.25 + 0.95 * Math.min(1, n / 9);
  const wallAt = (k, side) => {
    if (k < 0 || k >= N - 1 || (fl[k] & F.GAP)) return null;
    const part = partAt(k, side);
    if (!part && (fl[k] & (side > 0 ? F.OPEN_L : F.OPEN_R))) return null;
    const f = fl[k];
    return { top: topNode(k, k, side), top1: topNode(k, k + 1, side), kind: f & (F.BRIDGE | F.OVER) ? 'rail' : 'curb', t0: part ? part[0] : 0, t1: part ? part[1] : 1 };
  };
  const vergeTop = () => { const v = T.vergeColor; return [v[0] * 0.95, v[1] * 0.98, v[2] * 0.9]; };
  const vergeBot = () => { const v = T.vergeColor; return [v[0] * 0.7, v[1] * 0.74, v[2] * 0.65]; };
  /** Stirnfläche der Bande am Punkt P (schließt den hohlen Querschnitt).
   *  mode 'gap': nur bis knapp unter die Spielfläche (die Abbruchkante bildet das Gelände) ·
   *  'open': bis in den Boden, unten erdfarben wie die offene Kante daneben · 'step': in Wandfarbe bis zum Boden (Stufe, Brücke). */
  const wallEndAt = (P, o, hb, top, kind, side, mode) => {
    const x = P[0], z = P[1], ox = x + o[0] * CURB_W, oz = z + o[1] * CURB_W, y1 = hb + top;
    const cw = colorOf(curbC, side > 0 ? -0.06 : -0.08);
    if (kind === 'rail' || mode === 'gap' || !T) {
      const y0 = hb - (kind === 'rail' ? 0.2 : mode === 'gap' ? 0.12 : 1.6);
      solid.quad([x, y0, z], [ox, y0, oz], [ox, y1, oz], [x, y1, z], cw);
      return;
    }
    const yE = Math.max(hb - 6, Math.min(hb - 0.2, ground(x, z) - 0.08)), yO = Math.max(hb - 6, Math.min(hb - 0.2, ground(ox, oz) - 0.08));
    if (mode === 'step') { solid.quad([x, yE, z], [ox, yO, oz], [ox, y1, oz], [x, y1, z], cw); return; }
    solid.quad([x, hb - 0.02, z], [ox, hb - 0.02, oz], [ox, y1, oz], [x, y1, z], cw);
    solid.quadV([x, hb - 0.02, z], [ox, hb - 0.02, oz], [ox, yO, oz], [x, yE, z], vergeTop(), vergeTop(), vergeBot(), vergeBot());
  };
  // Böschung an Abschnitt k auf dieser Seite? (nicht an Brücken, Überführungen, Spalten, offenen Kanten)
  const skirtOn = (k, side) => !!T && k >= 0 && k < N - 1 && !(fl[k] & (F.GAP | F.OVER | F.BRIDGE)) && (!openAt(k, side) || !!partAt(k, side));
  const lerp2 = (A, Bq, t) => [A[0] + (Bq[0] - A[0]) * t, A[1] + (Bq[1] - A[1]) * t];
  const nrm = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const sideNode = (j, side) => { const p = S[j]; return p.bk ? { ...p, h: p.h + side * p.bk, h2: p.h2 + side * p.bk } : p; };
  for (let i = 0; i < N - 1; i++) {
    const f = fl[i];
    if (f & F.GAP) continue;
    solid = (f & F.OVER) ? solidO : solidMain;      // obere Fahrbahn getrennt (blendet aus, wenn man darunter ist)
    const kind = f & (F.BRIDGE | F.OVER) ? 'rail' : 'curb';
    const a = S[i], b = S[i + 1];
    for (const side of [1, -1]) {
      // Höhen des Rands auf dieser Seite (in einer Steilkurve liegt der Außenrand höher)
      const a = sideNode(i, side), b = sideNode(i + 1, side);
      const top = topNode(i, i, side), top1 = topNode(i, i + 1, side);
      const E = side > 0 ? C.edgeL : C.edgeR;
      const o0 = [a.nx * side, a.nz * side], o1 = [b.nx * side, b.nz * side];
      const part = partAt(i, side);
      if (f & (side > 0 ? F.OPEN_L : F.OPEN_R)) {
        // offene Kante: nur Stirnfläche nach unten (Abgrund)
        if (T) {
          // Erdkante: oben Wiesengrün, nach unten bis in den gezeichneten Boden (auch in der Mitte des Abschnitts, wo das Gitter tiefer liegen kann)
          const gm = ground((E[i][0] + E[i + 1][0]) / 2, (E[i][1] + E[i + 1][1]) / 2);
          const dn = (h, P) => Math.max(0.2, Math.min(5, h - Math.min(ground(P[0], P[1]), gm) + 0.12));
          solid.quadV([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - dn(b.h, E[i + 1]), E[i + 1][1]], [E[i][0], a.h2 - dn(a.h2, E[i]), E[i][1]], vergeTop(), vergeTop(), vergeBot(), vergeBot());
        } else solid.quad([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - 1.4, E[i + 1][1]], [E[i][0], a.h2 - 1.4, E[i][1]], colorOf(B.rock, (i % 2 ? -0.04 : 0)));
        // Randleiste: eine helle, schmale Kante macht die ungesicherte Kante deutlich sichtbar
        { const ix0 = -o0[0] * 0.1, iz0 = -o0[1] * 0.1, ix1 = -o1[0] * 0.1, iz1 = -o1[1] * 0.1;
          solid.quad([E[i][0], a.h2 + 0.014, E[i][1]], [E[i + 1][0], b.h + 0.014, E[i + 1][1]], [E[i + 1][0] + ix1, b.h + 0.014, E[i + 1][1] + iz1], [E[i][0] + ix0, a.h2 + 0.014, E[i][1] + iz0], colorOf(B.curbTop, (i % 2 ? -0.04 : 0.02)));
          solid.quad([E[i][0], a.h2 - 0.04, E[i][1]], [E[i + 1][0], b.h - 0.04, E[i + 1][1]], [E[i + 1][0], b.h + 0.014, E[i + 1][1]], [E[i][0], a.h2 + 0.014, E[i][1]], colorOf(B.wood, -0.1)); }
        if (!part) continue;
      }
      // Bande (an einer Rampenmündung nur auf dem Teilstück [t0, t1])
      const t0 = part ? part[0] : 0, t1 = part ? part[1] : 1;
      if (t1 - t0 < 1e-3) continue;
      const P0 = part ? lerp2(E[i], E[i + 1], t0) : E[i], P1 = part ? lerp2(E[i], E[i + 1], t1) : E[i + 1];
      const h0 = a.h2 + (b.h - a.h2) * t0, h1 = a.h2 + (b.h - a.h2) * t1;
      const q0 = part ? nrm(lerp2(o0, o1, t0)) : o0, q1 = part ? nrm(lerp2(o0, o1, t1)) : o1;
      const tp0 = top + (top1 - top) * t0, tp1 = top + (top1 - top) * t1;
      const sk = kind === 'curb' && skirtOn(i, side);
      let lim = null;
      if (T && kind === 'curb') {
        if (sk) lim = [0.05, 0.05];
        else if (f & F.KICKER) { const ah = kickAhead(i); lim = [cheekD(ah + 1) + 0.1, cheekD(ah) + 0.1]; }
      }
      curbSeg(P0, P1, q0, q1, h0, h1, tp0, kind, i, tp1, lim);
      const nx = wallAt(i + 1, side), pv = wallAt(i - 1, side);
      if (sk) {
        const A = skirtProfile(P0, q0, h0), Bq = skirtProfile(P1, q1, h1);
        skirtStrip(A, Bq, sideKey(i, side));
        // Anfang: an einer Stufe Seitenfläche zwischen hohem und tiefem Hang, wo die Böschung aufhört bis in den Boden
        // (am Bahnanfang schließt die Ecke zur Rückwand an)
        // (am Spalt schließt die Ecke zur Schluchtwand an, siehe unten)
        const prevSk = skirtOn(i - 1, side) && (!pv || pv.t1 === 1);
        if (t0 > 0 || (i > 0 && !prevSk && !gapAt(i - 1))) skirtCap(A, null);
        else if (i > 0 && Math.abs(a.h - a.h2) > 1e-3) { const U = skirtProfile(E[i], o0, a.h); if (a.h > a.h2) skirtCap(U, A); else skirtCap(A, U); }
        // Ende (am Bahnende schließt die Abschlussrundung an)
        const nextSk = skirtOn(i + 1, side) && (!nx || nx.t0 === 0);
        if (t1 < 1 || (i + 1 < N - 1 && !nextSk && !gapAt(i + 1))) skirtCap(Bq, null);
      }
      // Enden schließen, wo die Bande nicht nahtlos weiterläuft (Lücke, offene Kante, Stufe, Brücke, Rampe)
      // (am Bahnanfang und -ende schließen Rückwand bzw. Abschlussrundung die Bande – dort keine eigene Stirnfläche, sonst ragt ein Stummel unten heraus)
      const endMode = (node, other) => (gapAt(node) || gapAt(node - 1) ? 'gap' : !other || other.t0 > 0 || other.t1 < 1 ? 'open' : 'step');
      if (t1 < 1) wallEndAt(P1, q1, h1, tp1, kind, side, 'open');
      else if (i + 1 < N - 1 && (!nx || nx.t0 > 0 || Math.abs(nx.top - top1) > 1e-3 || nx.kind !== kind || Math.abs(b.h2 - b.h) > 1e-3)) wallEndAt(E[i + 1], o1, b.h, top1, kind, side, endMode(i + 1, nx));
      if (t0 > 0) wallEndAt(P0, q0, h0, tp0, kind, side, 'open');
      else if (i > 0 && (!pv || pv.t1 < 1 || Math.abs(pv.top1 - top) > 1e-3 || pv.kind !== kind || Math.abs(a.h - a.h2) > 1e-3)) wallEndAt(E[i], o0, a.h2, top, kind, side, endMode(i, pv));
    }
    // Unterseite erhöhter Abschnitte
    if (f & (F.BRIDGE | F.OVER)) {
      const d = 0.2;
      solid.quad([C.edgeL[i][0], a.h2 - d, C.edgeL[i][1]], [C.edgeL[i + 1][0], b.h - d, C.edgeL[i + 1][1]], [C.edgeR[i + 1][0], b.h - d, C.edgeR[i + 1][1]], [C.edgeR[i][0], a.h2 - d, C.edgeR[i][1]], colorOf(B.wood, -0.18));
      // Widerlager: dünne Stirnwand unter dem Brückenanfang und -ende bis zum Boden (kein Loch zwischen Böschung und Fahrbahn)
      if (T && (f & F.BRIDGE) && !(f & F.OVER)) {
        const wc = colorOf(B.plinth, -0.05), NQ = 4;
        const plate = (k, h) => {
          const L = C.edgeL[k], R2 = C.edgeR[k];
          for (let q = 0; q < NQ; q++) {
            const t0 = q / NQ, t1 = (q + 1) / NQ;
            const x0 = L[0] + (R2[0] - L[0]) * t0, z0 = L[1] + (R2[1] - L[1]) * t0, x1 = L[0] + (R2[0] - L[0]) * t1, z1 = L[1] + (R2[1] - L[1]) * t1;
            const b0 = Math.min(h, ground(x0, z0) - 0.2), b1 = Math.min(h, ground(x1, z1) - 0.2);
            if (h - b0 < 0.02 && h - b1 < 0.02) continue;
            solid.quad([x0, b0, z0], [x1, b1, z1], [x1, h, z1], [x0, h, z0], wc);
            solid.quad([x0, h, z0], [x1, h, z1], [x1, b1, z1], [x0, b0, z0], wc);      // beidseitig sichtbar
          }
        };
        if (i === 0 || !(fl[i - 1] & F.BRIDGE)) plate(i, a.h2 - 0.2);
        if (i + 1 >= N - 1 || !(fl[i + 1] & F.BRIDGE)) plate(i + 1, b.h - 0.2);
      }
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
        const g = T ? ground(E[i][0], E[i][1]) : a.h2 - 3;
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
    const bo = [-a.tx, -a.tz];
    const backSk = !!T && !(fl[0] & (F.OVER | F.BRIDGE | F.KICKER));
    curbSeg(bR, bL, bo, bo, a.h, a.h, WALL_H, (fl[0] & (F.OVER | F.BRIDGE)) ? 'over' : 'curb', 0, WALL_H, backSk ? [0.05, 0.05] : null);
    if (backSk) {
      // Seitliche Enden der Rückwand (die Ecken) bis zum Wandfuß; darunter schließt der Hang an
      const cw = colorOf(curbC, -0.05);
      for (const P of [bR, bL]) {
        const O = [P[0] + bo[0] * CURB_W, P[1] + bo[1] * CURB_W];
        solid.quad([P[0], a.h + WALL_H, P[1]], [O[0], a.h + WALL_H, O[1]], [O[0], a.h - 0.05, O[1]], [P[0], a.h - 0.05, P[1]], cw);
      }
      skirtStrip(skirtProfile(bR, bo, a.h), skirtProfile(bL, bo, a.h), 4001);
      // Ecken: vom Seitenhang (quer zur Bahn) im Bogen zum Hang hinter der Rückwand
      for (const [Pc, Es, os, sd] of [[bR, C.edgeR[0], [-a.nx, -a.nz], -1], [bL, C.edgeL[0], [a.nx, a.nz], 1]]) {
        const Q = [Pc[0] + bo[0] * CURB_W, Pc[1] + bo[1] * CURB_W];
        // Streifen vom Seitenhang (beginnt an Pc) bis zum Eckpunkt Q, dann der Fächer
        const side0 = skirtProfile(Es, os, a.h), atQ = skirtProfile([Q[0] - os[0] * CURB_W, Q[1] - os[1] * CURB_W], os, a.h);
        if (skirtOn(0, sd)) skirtStrip(side0, atQ, 4002); else skirtCap(atQ, null);
        skirtFan(Q, os, bo, a.h, 4010);
      }
    }
    solid = solidMain;
    const capSk = !!T && !(fl[N - 2] & (F.OVER | F.BRIDGE));
    for (let k = 0; k < C.cap.length - 1; k++) {
      const p = C.cap[k], q = C.cap[k + 1];
      const op = [(p[0] - last.x) / C.endR, (p[1] - last.z) / C.endR], oq = [(q[0] - last.x) / C.endR, (q[1] - last.z) / C.endR];
      curbSeg(p, q, op, oq, last.h, last.h, WALL_H, 'curb', k, WALL_H, capSk ? [0.05, 0.05] : null);
      if (capSk) skirtStrip(skirtProfile(p, op, last.h), skirtProfile(q, oq, last.h), 5000 + k);
    }
  }
  // Stufen- und Lückenkanten
  for (let i = 1; i < N - 1; i++) {
    const p = S[i];
    const L = C.edgeL[i], Rr = C.edgeR[i];
    if (p.drop) solid.quad([Rr[0], p.h2, Rr[1]], [L[0], p.h2, L[1]], [L[0], p.h, L[1]], [Rr[0], p.h, Rr[1]], colorOf(plinth, 0.04));
    const gPrev = fl[i - 1] & F.GAP, gNext = fl[i] & F.GAP;
    // Abbruchkante am Spalt: Das Gelände (terrain.js) fällt direkt unter dem Rand steil in die Schlucht ab; hier nur die kurze
    // Stirnfläche der Platte, die in den Boden hineinreicht (keine schräge Platte mehr, die frei in der Schlucht steht)
    const rkv = T ? [T.vergeColor[0] * 0.95, T.vergeColor[1] * 0.98, T.vergeColor[2] * 0.9] : colorOf(B.rock, 0.02);
    const gc = T ? T.groundColor(p.h - 0.9, 1.2, 4) : null;            // Farbe des steilen Geländes darunter: die Kante geht ohne Farbsprung in den Fels über
    const rkd = T ? [gc[0] * 0.97, gc[1] * 0.97, gc[2] * 0.97] : colorOf(B.rock, -0.06);
    // Stirnfläche leicht nach außen geneigt (Steigung ~2,2), damit sie wie ein Fels abfällt und nicht wie eine senkrechte Tafel wirkt
    // Mit Gelände: Schluchtwand als Hangprofil in Fahrtrichtung (über die ganze Breite samt Banden), das der Steigung des Geländes
    // folgt und in Geländefarbe im gezeichneten Boden endet – keine eigene Platte, die frei über der Schlucht steht.
    const lip = (hh, dir) => {
      if (!T) {
        const sx = p.tx * 0.45 * dir, sz = p.tz * 0.45 * dir;
        solid.quadV([L[0], hh, L[1]], [Rr[0], hh, Rr[1]], [Rr[0] + sx, hh - 1, Rr[1] + sz], [L[0] + sx, hh - 1, L[1] + sz], rkv, rkv, rkd, rkd);
        return;
      }
      const o = [p.tx * dir, p.tz * dir], A = [Rr[0] - p.nx * CURB_W, Rr[1] - p.nz * CURB_W], Z = [L[0] + p.nx * CURB_W, L[1] + p.nz * CURB_W];
      const prof = [];
      const NL = 6;
      for (let k = 0; k <= NL; k++) prof.push(skirtProfile(lerp2(A, Z, k / NL), o, hh, true));
      for (let k = 0; k < NL; k++) skirtStrip(prof[k], prof[k + 1], 7000 + i * 8 + k);
      // Seitlich: Hat die Bahn dort eine Böschung, dreht diese im Bogen in die Schluchtwand (runde Ecke statt senkrechter Wand)
      const seg = dir > 0 ? i - 1 : i;
      for (const [Q, sd, pr] of [[A, -1, prof[0]], [Z, 1, prof[NL]]]) {
        if (skirtOn(seg, sd)) skirtFan(Q, [p.nx * sd, p.nz * sd], o, hh, 7100 + i * 8, 0, 1);
        else skirtCap(pr, null);
      }
    };
    if (!gPrev && gNext) lip(p.h, 1);
    if (gPrev && !gNext) lip(p.h2, -1);
  }
  // Schanze: Seitenwangen
  for (let i = 0; i < N - 1; i++) {
    if (!(fl[i] & F.KICKER)) continue;
    const a = S[i], b = S[i + 1];
    // Seitenwange läuft zur Schanzenspitze hin keilförmig aus (1,2 m → 0,25 m über die letzten ~2 m), statt als langes Brett frei zu hängen
    const ahead = kickAhead(i);
    const d0 = cheekD(ahead + 1), d1 = cheekD(ahead);
    // (wo die Böschung an die Bande anschließt, braucht es keine Wange: der Hang schließt den Raum unter der Schanze)
    for (const [E, sd] of [[C.edgeL, 1], [C.edgeR, -1]]) if (!skirtOn(i, sd)) solid.quad([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - d1, E[i + 1][1]], [E[i][0], a.h2 - d0, E[i][1]], colorOf(B.wood, -0.1));
  }

  /* ── Tunnel ── */
  const ARC = 7;
  const tunnelRing = (i, out, ext = false) => {
    const p = S[i], h = i > 0 && fl[i - 1] & F.TUNNEL ? p.h : p.h2;
    const rx = p.w / 2 + CURB_W + 0.04 + out, ry = 1.18 + out;
    const pts = [];
    for (let k = 0; k <= ARC; k++) { const a = Math.PI * k / ARC; pts.push([p.x + p.nx * Math.cos(a) * rx, h + WALL_H * 0.6 + Math.sin(a) * ry, p.z + p.nz * Math.cos(a) * rx]); }
    if (ext) {
      // Beine: die Röhre reicht an beiden Seiten senkrecht bis in den gezeichneten Boden (kein Spalt, kein Schweben)
      const leg = q => [q[0], Math.min(q[1], T ? ground(q[0], q[2]) - 0.06 : q[1] - 0.3), q[2]];
      pts.unshift(leg(pts[0])); pts.push(leg(pts[pts.length - 1]));
    }
    return pts;
  };
  const legCol = (q, top) => {
    const g = T ? T.groundColor(q[1], 1.0, q[1] + 0.45) : top, w = Math.min(1, Math.max(0, (top[3] - q[1]) / 0.9)) * 0.75;
    return [top[0] + (g[0] - top[0]) * w, top[1] + (g[1] - top[1]) * w, top[2] + (g[2] - top[2]) * w];
  };
  const lampG = new GB();
  solid = solidT;                                   // Tunnelröhre separat: blendet durch, wenn man darin ist
  for (let i = 0; i < N - 1; i++) {
    if (!(fl[i] & F.TUNNEL)) continue;
    const A0 = tunnelRing(i, 0), A1 = tunnelRing(i + 1, 0), B0 = tunnelRing(i, 0.26, true), B1 = tunnelRing(i + 1, 0.26, true);
    for (let k = 0; k < ARC; k++) {
      solid.quad(A0[k], A0[k + 1], A1[k + 1], A1[k], colorOf(B.rock, -0.04 + (k % 2) * 0.05));
      solid.quad(B0[k + 1], B1[k + 1], B1[k + 2], B0[k + 2], colorOf(B.rock, (hash(i * 9 + k) - 0.5) * 0.08));
    }
    // Beine links/rechts: Fels oben, nach unten in die Bodenfarbe
    for (const [k0, k1] of [[0, 1], [ARC + 1, ARC + 2]]) {
      const tc = colorOf(B.rock, (hash(i * 9 + k0) - 0.5) * 0.08).concat(B0[k1][1]);
      const c = (q) => legCol(q, tc);
      solid.quadV(B0[k0], B1[k0], B1[k1], B0[k1], c(B0[k0]), c(B1[k0]), c(B1[k1]), c(B0[k1]));
    }
    if (i % 2 === 0) {
      const t0 = A0[ARC >> 1], t1 = A1[ARC >> 1], m = [(t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2 - 0.03, (t0[2] + t1[2]) / 2];
      const ux = (t1[0] - t0[0]), uz = (t1[2] - t0[2]), ul = Math.hypot(ux, uz) || 1, ax = ux / ul * 0.22, az = uz / ul * 0.22, bx = -az * 0.5, bz = ax * 0.5;
      lampG.quad([m[0] - ax - bx, m[1], m[2] - az - bz], [m[0] + ax - bx, m[1], m[2] + az - bz], [m[0] + ax + bx, m[1], m[2] + az + bz], [m[0] - ax + bx, m[1], m[2] - az + bz], [1, 0.86, 0.5]);
    }
    const startHere = i === 0 || !(fl[i - 1] & F.TUNNEL), endHere = !(fl[i + 1] & F.TUNNEL);
    if (startHere || endHere) {
      const j = startHere ? i : i + 1;
      const In = tunnelRing(j, -0.02, true), Out = tunnelRing(j, 0.34, true);
      const key = (ARC + 1) >> 1;
      for (let k = 0; k < ARC + 2; k++) solid.quad(In[k], Out[k], Out[k + 1], In[k + 1], k === key ? colorOf(0xffc83f) : colorOf(0xece4d2, k === 0 || k === ARC + 1 ? -0.1 : -(k % 2) * 0.07));   // helle Steinbogen-Einfassung, goldener Schlussstein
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
    // Seitenbretter (ab der Stelle, wo die Rampe die Bahn verlässt). Außerhalb der Bahn reichen sie bis in den Boden:
    // Die Rampe steht als geschlossener Holzkeil im Gelände, man sieht nicht darunter hindurch.
    const mr = 6, OUT = r.hw + 0.05, IN = r.hw - 0.03;
    const foot = (Pt, y) => {
      if (!T) return y - 0.2;
      const fb = C.floorAt(Pt[0], Pt[1], y + 0.3);
      if (fb) return Math.max(y - 4, Math.min(y - 0.2, fb.h - 0.01));                // über der Bahn: bis auf die Spielfläche darunter
      return Math.max(y - 4, Math.min(y - 0.2, ground(Pt[0], Pt[1]) - 0.06));
    };
    for (let k = 0; k < mr; k++) {
      const d0 = r.dR + (r.dE - r.dR) * k / mr, d1 = r.dR + (r.dE - r.dR) * (k + 1) / mr;
      for (const sd of [1, -1]) {
        const o = r.P(d0, sd * OUT), q = r.P(d1, sd * OUT), oi = r.P(d0, sd * IN), qi = r.P(d1, sd * IN);
        const ya = r.hAt(d0), yb = r.hAt(d1);
        solid.quad([o[0], foot(o, ya), o[1]], [q[0], foot(q, yb), q[1]], [q[0], yb + 0.17, q[1]], [o[0], ya + 0.17, o[1]], woodDk);
        solid.quad([oi[0], ya + 0.17, oi[1]], [qi[0], yb + 0.17, qi[1]], [q[0], yb + 0.17, q[1]], [o[0], ya + 0.17, o[1]], colorOf(B.wood, 0.1));
        solid.quad([qi[0], yb + 0.17, qi[1]], [oi[0], ya + 0.17, oi[1]], [oi[0], ya, oi[1]], [qi[0], yb, qi[1]], woodDk);
      }
    }
    // Stirnseiten: Brettenden (Anfang in der Bahn, Ende an der Spitze) und die Spitze selbst bis zum Boden
    for (const sd of [1, -1]) for (const d of [r.dR, r.dE]) {
      const o = r.P(d, sd * OUT), oi = r.P(d, sd * IN), y = r.hAt(d);
      solid.quad([oi[0], y - 0.01, oi[1]], [o[0], y - 0.01, o[1]], [o[0], y + 0.17, o[1]], [oi[0], y + 0.17, oi[1]], woodDk);
    }
    // Spitze und Rückseite (dort, wo die Rampe die Bahn verlässt): senkrechte Wand, an jedem Querpunkt bis in den Boden –
    // sonst bleibt unter der Rampe eine Öffnung, durch die man hindurchsieht
    for (const [d, top, col, flip] of [[r.dE, r.hAt(r.dE) + 0.006, colorOf(B.wood, -0.16), true], [r.dR, r.hAt(r.dR) - 0.2, colorOf(B.wood, -0.2), true]]) {
      const NQ = 6, y = r.hAt(d);
      for (let k = 0; k < NQ; k++) {
        const u0 = OUT - 2 * OUT * k / NQ, u1 = OUT - 2 * OUT * (k + 1) / NQ, p0 = r.P(d, u0), p1 = r.P(d, u1);
        const gd = q => (T ? Math.max(y - 4, Math.min(top - 0.2, ground(q[0], q[1]) - 0.06)) : top - 0.2);      // immer bis ins Gelände (die Fläche darunter ist nur an manchen Stellen Bahn)
        const b0 = gd(p0), b1 = gd(p1);
        if (top - b0 < 0.01 && top - b1 < 0.01) continue;
        solid.quad([p0[0], b0, p0[1]], [p1[0], b1, p1[1]], [p1[0], top, p1[1]], [p0[0], top, p0[1]], col);
        if (flip) solid.quad([p0[0], top, p0[1]], [p1[0], top, p1[1]], [p1[0], b1, p1[1]], [p0[0], b0, p0[1]], col);
      }
    }
    // Auf der Bahn (vor den Seitenbrettern): Blende vom Rampenrand hinunter zur Spielfläche – kein hohler Keil unter der Rampe
    for (let k = 0; k < 4; k++) {
      const d0 = r.dA + (r.dR - r.dA) * k / 4, d1 = r.dA + (r.dR - r.dA) * (k + 1) / 4;
      if (d1 <= d0) break;
      const ya = r.hAt(d0) + 0.006, yb = r.hAt(d1) + 0.006;
      if (yb - r.hb < 0.004) continue;
      for (const sd of [1, -1]) {
        const o = r.P(d0, sd * r.hw), q = r.P(d1, sd * r.hw);
        solid.quad([o[0], r.hb, o[1]], [q[0], r.hb, q[1]], [q[0], yb, q[1]], [o[0], ya, o[1]], woodDk);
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
      const g = T ? Math.min(ground(q[0], q[1]), T.waterY + 0.1) : top - 1.5;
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
    const ex = S[N - 1].tx, ez = S[N - 1].tz, nx = S[N - 1].nx, nz = S[N - 1].nz, eR = C.endR - 0.005;
    // Die Scheibe darf nie über die Bahn hinausragen: Vor dem Loch begrenzt die Rundung (Radius endR), dahinter die Seiten
    // des Grüns (halbe Breite endR). Ihr Radius kommt vom entferntesten ersetzten Flächenstück – auf schmalen Bahnen ist das eine
    // Ecke an der Bande schräg hinter dem Loch, und die Scheibe stand seitlich über die Bande hinaus.
    const rMax = a => {
      const c = Math.cos(a), s = Math.sin(a), along = c * ex + s * ez, across = Math.abs(c * nx + s * nz);
      return along >= 0 ? eR : eR / Math.max(1e-3, across);
    };
    const pt = (a, r) => cp(a, Math.min(r, rMax(a)), y);
    for (let j = 0; j < RS; j++) {
      const r0 = CUP_R + 0.04 + (Rd - CUP_R - 0.04) * j / RS, r1 = CUP_R + 0.04 + (Rd - CUP_R - 0.04) * (j + 1) / RS;
      for (let k = 0; k < DS2; k++) {
        const a0 = k / DS2 * Math.PI * 2, a1 = (k + 1) / DS2 * Math.PI * 2;
        if (r0 >= rMax(a0) && r0 >= rMax(a1)) continue;                     // Ring liegt hier ganz außerhalb der Bahn
        discG.quad(pt(a0, r0), pt(a1, r0), pt(a1, r1), pt(a0, r1), B.felt[0]);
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
      // Turbofeld im Low-Poly-Stil: flache, kantige Platte in den Akzentfarben des Themas mit hellen Pfeilspitzen (Flugrichtung)
      const pw = Math.max(0.5, Math.min(z.lu, C.frame(z.s).w - 0.2)), pl = Math.max(0.6, z.ls), d = z.dir || 1;
      const P = (a, b, y) => { const q = C.pointAt(z.s + a * d * pl / 2, z.u + b * pw / 2); return [q[0], q[2] + y, q[1]]; };
      const bG = new GB();
      const rim = colorOf(B.accent, -0.3), plate = colorOf(B.accent), arrow = colorOf(B.curbTop, 0.08);
      const slab = (a0, b0, a1, b1, y, col) => {      // Raster, damit die Platte der Neigung/Kurve der Bahn folgt
        const na = 4, nb = 2;
        for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
          const p0 = a0 + (a1 - a0) * i / na, p1 = a0 + (a1 - a0) * (i + 1) / na, q0 = b0 + (b1 - b0) * j / nb, q1 = b0 + (b1 - b0) * (j + 1) / nb;
          bG.quad(P(p0, q0, y), P(p1, q0, y), P(p1, q1, y), P(p0, q1, y), col);
        }
      };
      slab(-1, -1, 1, 1, 0.012, rim);
      slab(-0.9, -0.86, 0.9, 0.86, 0.017, plate);
      for (const x of [-0.5, 0.2]) {
        const T = P(x + 0.5, 0, 0.022), t = P(x + 0.15, 0, 0.022);
        for (const sd of [-1, 1]) {
          const E = P(x - 0.05, sd * 0.68, 0.022), e = P(x - 0.4, sd * 0.68, 0.022);
          bG.quad(E, T, t, e, arrow);
        }
      }
      const bm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      const bmesh = new THREE.Mesh(bG.build(), bm); bmesh.receiveShadow = true; bmesh.renderOrder = 2; group.add(bmesh);
      anim.push(t => { const k = 0.92 + 0.08 * Math.sin(t * 6 + z.id); bm.color.setRGB(k, k, k); });
      continue;
    }
    if (z.t === 'turn') {
      // Drehscheibe: dunkler Ring auf der Bahn, darauf ein Teller mit Pfeilen, der sich wie in der Physik dreht
      const rimY = 0.008;
      for (const [p, q, r] of zoneTris(C, z)) zoneG.tri([p[0], p[1] + rimY, p[2]], [q[0], q[1] + rimY, q[2]], [r[0], r[1] + rimY, r[2]], 0x2b2540);
      const f = C.floorAt(z.cx, z.cz, z.h + 0.3);
      const tilt = new THREE.Object3D();
      tilt.position.set(z.cx, z.h + 0.016, z.cz);
      if (f) tilt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.nx, f.ny, f.nz));   // Teller liegt auf der (geneigten) Bahn
      const dg = new THREE.CircleGeometry(Math.min(z.rs, z.ru) * 0.93, 40); dg.rotateX(-Math.PI / 2);
      const disc = new THREE.Mesh(dg, new THREE.MeshLambertMaterial({ map: turnTexture(z.om > 0 ? 1 : -1), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      disc.receiveShadow = true; tilt.add(disc);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.05, 12), new THREE.MeshLambertMaterial({ color: 0xffd23f }));
      hub.position.y = 0.02; tilt.add(hub);
      group.add(tilt);
      anim.push(t => { disc.rotation.y = -z.om * t; });          // gleiche Drehrichtung wie in ball.js
      continue;
    }
    if (z.t === 'wind') {
      // Ventilator: Gehäuse neben der Bahn (auf der Seite, von der der Wind kommt), Rotor dreht; über die Fläche ziehen Windstreifen
      const fr = C.frame(z.s), wz = Math.min(z.lu, fr.w);
      const P = C.pointAt(z.s, -z.dir * (fr.w / 2 + 0.42));
      const fan = new THREE.Group();
      fan.position.set(P[0], P[2], P[1]);
      fan.rotation.y = Math.atan2(fr.nx * z.dir, fr.nz * z.dir);      // lokale +z zeigt in Windrichtung
      const body = new GB();
      const foot = T ? Math.min(-0.3, ground(P[0], P[1]) - P[2] - 0.05) : -0.3;      // Sockel reicht bis in den Boden (steht neben der Bahn oft tiefer)
      body.prism([[-0.42, -0.16], [0.42, -0.16], [0.42, 0.16], [-0.42, 0.16]], Math.max(-4, foot), 0.12, colorOf(B.wood, -0.12), colorOf(B.wood, 0.02));
      body.prism([[-0.06, -0.06], [0.06, -0.06], [0.06, 0.06], [-0.06, 0.06]], 0.1, 0.42, colorOf(B.rock, -0.25), colorOf(B.rock, -0.15));   // Ständer
      const bm = new THREE.Mesh(body.build(), new THREE.MeshLambertMaterial({ vertexColors: true })); bm.castShadow = true; fan.add(bm);
      // rundes Gehäuse (Ring + Gitterstreben), darin ein großer Rotor – auf Augenhöhe des Balls gut als Ventilator zu erkennen
      const head = new THREE.Group(); head.position.set(0, 0.68, 0); fan.add(head);
      const ringMat = new THREE.MeshLambertMaterial({ color: B.accent });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 28), ringMat); ring.castShadow = true; head.add(ring);
      const back = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24, 1, true).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2b2540, side: THREE.DoubleSide }));
      back.position.z = -0.04; head.add(back);
      const strutMat = new THREE.MeshLambertMaterial({ color: 0xd8dbe4 });
      for (let k = 0; k < 4; k++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.016, 0.016), strutMat); st.rotation.z = k * Math.PI / 4; st.position.z = 0.06; head.add(st); }
      const rotor = new THREE.Group(); head.add(rotor);
      const bladeMat = new THREE.MeshLambertMaterial({ color: 0xf4f6f8, side: THREE.DoubleSide });
      for (let k = 0; k < 4; k++) {
        const arm = new THREE.Group(); arm.rotation.z = k * Math.PI / 2; rotor.add(arm);
        const bl = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.26, 0.012), bladeMat);
        bl.position.y = 0.16; bl.rotation.y = 0.45; arm.add(bl);
      }
      rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 12).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xffd23f })));
      group.add(fan);
      anim.push(t => { rotor.rotation.z = t * 12; });
      // Windstreifen über der Fläche (Textur wandert in Windrichtung)
      const TILE = 0.7, nS = Math.max(2, Math.ceil(z.ls / 0.25)), pos = [], uv = [], ix = [];
      for (let k = 0; k <= nS; k++) {
        const ss = z.s - z.ls / 2 + z.ls * k / nS;
        for (const sd of [-1, 1]) {
          const q = C.pointAt(ss, sd * wz / 2);
          pos.push(q[0], q[2] + 0.02, q[1]);
          uv.push(z.dir * sd * wz / 2 / TILE, (ss - z.s) / TILE);
        }
        if (k > 0) { const q = k * 2; ix.push(q - 2, q - 1, q, q - 1, q + 1, q); }
      }
      const wg2 = new THREE.BufferGeometry();
      wg2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wg2.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); wg2.setIndex(ix);
      const tex = windTexture().clone(); tex.needsUpdate = true;
      const wm2 = new THREE.Mesh(wg2, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
      wm2.renderOrder = 3; group.add(wm2);
      anim.push(t => { tex.offset.x = -t * 1.4; });
      continue;
    }
    if (z.t === 'ice') {
      // Eis: kräftiges Hellblau mit dunklerem Rand, glänzend und mit Glitzerpunkten – deutlich anders als Schnee, Beton oder Förderband
      // (als Raster in Bahnkoordinaten: folgt der Kurve und der Neigung – ein Fächer vom Mittelpunkt schnitt in Kehren quer über die Bahn)
      const yI = 0.009, up = (p, dy) => [p[0], p[1] + dy, p[2]];
      for (const [p, q, r] of zoneTris(C, z)) iceG.tri(up(p, yI), up(q, yI), up(r, yI), 0x4cb8e8);
      for (const [p, q, r] of zoneTris(C, z, 0.84)) iceG.tri(up(p, yI + 0.004), up(q, yI + 0.004), up(r, yI + 0.004), 0xbcecff);
      for (let k = 0; k < 9; k++) {
        const an = hash(k * 7 + z.id * 3) * Math.PI * 2, f = 0.2 + hash(k * 11 + z.id) * 0.6;
        const [ra, rb] = z.sh === 'ell' ? [z.rs, z.ru] : [z.ls / 2, Math.min(z.lu, C.frame(z.s).w) / 2];
        const q = C.pointAt(z.s + Math.cos(an) * ra * f, z.u + Math.sin(an) * rb * f);
        const x = q[0], zz = q[1], h = q[2] + yI + 0.009, r = 0.035 + hash(k) * 0.03;
        iceG.quad([x - r, h, zz], [x, h, zz - r], [x + r, h, zz], [x, h, zz + r], 0xffffff);
      }
      continue;
    }
    const col = z.t === 'sand' ? 0xe0c98c : z.t === 'boost' ? 0xf08a2e : 0x2d3340;
    const y = 0.008;
    zoneTris(C, z).forEach(([p, q, r], k) => {
      const c = z.t === 'sand' ? colorOf(col, (hash(k * 13 + z.id) - 0.5) * 0.08) : col;
      zoneG.tri([p[0], p[1] + y, p[2]], [q[0], q[1] + y, q[2]], [r[0], r[1] + y, r[2]], c);
    });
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
    const wg = new GB();
    for (const [p, q, r] of zoneTris(C, z)) wg.tri([p[0], p[1] - 0.035, p[2]], [q[0], q[1] - 0.035, q[2]], [r[0], r[1] - 0.035, r[2]], B.water);
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], q = pts[(k + 1) % pts.length];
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
  // Unterkante am tiefsten Eckpunkt, Oberkante folgt dem Boden je Ecke: auf Schrägen kein Spalt und kein versunkenes Ende
  const lowOf = pts => pts.reduce((m, p) => Math.min(m, p[2]), Infinity);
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
      const tops = o.pts.map((p, k) => p[2] + o.height * (0.75 + hash(k * 17 + Math.round(o.h * 100)) * 0.45));
      solid.prism(o.pts.map(p => [p[0], p[1]]), lowOf(o.pts) - 0.05, k => tops[k], k => colorOf(B.rock, (hash(k * 3) - 0.5) * 0.12), k => colorOf(B.rock, 0.06 + (hash(k * 5) - 0.5) * 0.1), { peak: 0.12 });
    } else if (o.t === 'block') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), lowOf(o.pts) - 0.05, k => o.pts[k][2] + o.height, colorOf(B.wood, -0.1), colorOf(B.wood, 0.06));
    } else if (o.t === 'wedge') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), lowOf(o.pts) - 0.05, k => o.pts[k][2] + o.height, colorOf(B.rock, -0.06), colorOf(B.rock, 0.08));
    } else if (o.t === 'spring') {
      // Federbande: rot-weiß gestreifter Balken zwischen zwei Pfosten, davor Federn; wippt beim Treffer
      const dx = o.b[0] - o.a[0], dz = o.b[1] - o.a[1], L = Math.hypot(dx, dz), th = 0.07;
      const g = new GB(), n = 6;
      for (let k = 0; k < n; k++) {
        const x0 = -L / 2 + L * k / n, x1 = -L / 2 + L * (k + 1) / n;
        g.prism([[x0, -th], [x1, -th], [x1, th], [x0, th]], 0.02, 0.22, k % 2 ? 0xf4f6f8 : 0xe5394b, k % 2 ? 0xffffff : 0xff5a69);
      }
      for (const x of [-L / 2, L / 2]) g.cyl(x, 0, -0.02, 0.27, 0.06, 8, colorOf(B.wood, -0.15), colorOf(B.wood, 0.02));
      for (const x of [-L / 4, L / 4]) for (const sd of [-1, 1]) g.cyl(x, sd * (th + 0.03), 0.06, 0.18, 0.035, 6, 0xc9ced8, 0xe8ebf0);
      const m = new THREE.Mesh(g.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      m.position.set((o.a[0] + o.b[0]) / 2, o.h, (o.a[1] + o.b[1]) / 2);
      m.rotation.order = 'YZX';
      m.rotation.y = -Math.atan2(dz, dx); m.rotation.z = Math.atan2(o.b[2] - o.a[2], L);   // auf Schrägen dem Boden folgen
      m.castShadow = true; group.add(m);
      bumpers.push({ mesh: m, ref: o.ref, hitT: -9, bar: true });
    } else if (o.t === 'island') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), lowOf(o.pts) - 0.05, k => o.pts[k][2] + o.height, colorOf(B.rock, -0.05), colorOf(B.ground.mid, 0.02));
      for (let k = 0; k < o.pts.length; k += 3) {
        const p = o.pts[k], q = o.pts[o.pts.length - 1 - k];
        extraDeco.push({ x: (p[0] * 0.6 + q[0] * 0.4), z: (p[1] * 0.6 + q[1] * 0.4), y: o.h + o.height, kind: k % 2 ? 'flower' : 'bush', s: 0.6 });
      }
    }
  }
  anim.push(t => {
    for (const b of bumpers) {
      const k = Math.max(0, 1 - (t - b.hitT) * 5);
      if (b.bar) b.mesh.scale.set(1, 1 + k * 0.08, 1 + k * 0.9);     // Federbande: wird kurz dicker (federt aus)
      else b.mesh.scale.set(1 + k * 0.25, 1 - k * 0.15, 1 + k * 0.25);
    }
  });

  const mkMat = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (bankG.count) { const bm = new THREE.Mesh(bankG.build(), mkMat()); bm.receiveShadow = true; bm.name = 'bank'; group.add(bm); }
  const feltMesh = new THREE.Mesh(feltMain.build(true), mkMat());      // weich schattiert: Steilkurven und Hügel wirken rund (die Physik rechnet dieselbe glatte Fläche)
  feltMesh.receiveShadow = true; feltMesh.name = 'felt';
  const solidMesh = new THREE.Mesh(solidMain.build(), mkMat());
  solidMesh.castShadow = true; solidMesh.receiveShadow = true; solidMesh.name = 'solid';
  group.add(feltMesh, solidMesh);
  // Obere Fahrbahn bei Überführungen/Spiralen: wird durchsichtig, wenn man darunter ist oder von oben schaut
  const overMats = [];
  for (const g of [feltO, solidO]) {
    if (!g.count) continue;
    const m = new THREE.Mesh(g.build(g === feltO), mkMat());
    m.castShadow = true; m.receiveShadow = true; m.name = 'over';
    overMats.push(m.material); group.add(m);
  }
  const tunMats = [];
  if (solidT.count) { const m = new THREE.Mesh(solidT.build(), mkMat()); m.castShadow = true; m.name = 'tunnel'; tunMats.push(m.material); group.add(m); }
  if (lampG.count) { const m = new THREE.Mesh(lampG.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.name = 'tunnelLamps'; group.add(m); }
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

/** Drehscheiben-Textur: Teller mit Ringen und drei gebogenen Pfeilen in Drehrichtung (dir ±1). */
const TURN_TEX = {};
function turnTexture(dir) {
  if (TURN_TEX[dir]) return TURN_TEX[dir];
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), m = 128;
  x.fillStyle = '#5b4bb0'; x.beginPath(); x.arc(m, m, 126, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#6d5cc8'; x.beginPath(); x.arc(m, m, 96, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#5b4bb0'; x.beginPath(); x.arc(m, m, 60, 0, Math.PI * 2); x.fill();
  x.lineCap = 'round'; x.lineJoin = 'round';
  for (let k = 0; k < 3; k++) {
    const a0 = k * Math.PI * 2 / 3, a1 = a0 + 1.35 * dir, r = 88;
    x.strokeStyle = '#150f2b'; x.lineWidth = 26; x.beginPath(); x.arc(m, m, r, a0, a1, dir < 0); x.stroke();
    x.strokeStyle = '#ffd23f'; x.lineWidth = 14; x.beginPath(); x.arc(m, m, r, a0, a1, dir < 0); x.stroke();
    const ex = m + Math.cos(a1) * r, ey = m + Math.sin(a1) * r, tx = -Math.sin(a1) * dir, ty = Math.cos(a1) * dir;
    x.fillStyle = '#ffd23f'; x.strokeStyle = '#150f2b'; x.lineWidth = 6;
    x.beginPath(); x.moveTo(ex + tx * 26, ey + ty * 26); x.lineTo(ex - ty * 20, ey + tx * 20); x.lineTo(ex + ty * 20, ey - tx * 20); x.closePath(); x.stroke(); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  TURN_TEX[dir] = t;
  return t;
}

/** Wind-Textur: helle, lockere Streifen mit Pfeilspitzen (zeigen nach +x = Windrichtung), sonst durchsichtig. */
let WIND_TEX = null;
function windTexture() {
  if (WIND_TEX) return WIND_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(255,255,255,0.95)'; x.lineCap = 'round'; x.lineWidth = 7;
  for (const [y, x0, l] of [[22, 8, 70], [64, 40, 76], [104, 14, 60]]) {
    x.beginPath(); x.moveTo(x0, y); x.lineTo(x0 + l, y); x.stroke();
    x.beginPath(); x.moveTo(x0 + l - 12, y - 10); x.lineTo(x0 + l, y); x.lineTo(x0 + l - 12, y + 10); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  WIND_TEX = t;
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

/** Dreiecke einer Zone als Raster in Bahnkoordinaten (s, u) → Weltpunkte [x, h, z]. Folgt jeder Kurve und Neigung, auch in engen
 *  Kehren (ein Fächer vom Mittelpunkt schnitt dort quer über die Bahn). sc < 1 verkleinert die Zone um ihre Mitte. */
export function zoneTris(C, z, sc = 1) {
  const P = (a, b) => { const q = C.pointAt(z.s + a, z.u + b); return [q[0], q[2], q[1]]; };
  const out = [];
  if (z.sh === 'ell') {
    const R = 4, A = 18, rs = z.rs * sc, ru = z.ru * sc;
    const pt = (j, k) => { const r = j / R, an = k / A * Math.PI * 2; return P(Math.cos(an) * rs * r, Math.sin(an) * ru * r); };
    const c = P(0, 0);
    for (let k = 0; k < A; k++) out.push([c, pt(1, k + 1), pt(1, k)]);
    for (let j = 1; j < R; j++) for (let k = 0; k < A; k++) { out.push([pt(j, k), pt(j, k + 1), pt(j + 1, k + 1)]); out.push([pt(j, k), pt(j + 1, k + 1), pt(j + 1, k)]); }
  } else {
    const lu = Math.min(z.lu, C.frame(z.s).w) * sc, ls = z.ls * sc;
    const ns = Math.max(2, Math.ceil(ls / 0.3)), nu = Math.max(1, Math.ceil(lu / 0.35));
    for (let i = 0; i < ns; i++) for (let j = 0; j < nu; j++) {
      const a0 = -ls / 2 + ls * i / ns, a1 = -ls / 2 + ls * (i + 1) / ns, b0 = -lu / 2 + lu * j / nu, b1 = -lu / 2 + lu * (j + 1) / nu;
      out.push([P(a0, b0), P(a1, b1), P(a1, b0)]); out.push([P(a0, b0), P(a0, b1), P(a1, b1)]);
    }
  }
  return out;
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
