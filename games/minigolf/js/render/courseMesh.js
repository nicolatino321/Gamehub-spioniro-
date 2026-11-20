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
  const felt = new GB();          // Spielfläche
  const solid = new GB();         // Banden, Sockel, Hindernisse, Brücken …
  const group = new THREE.Group();
  const anim = [];                // Dinge mit update(t)
  const extraDeco = [];           // Deko-Punkte (z. B. Blumen auf der Insel)
  const UP = 0.0;
  const curbC = B.curb, curbTop = B.curbTop, plinth = B.plinth;

  /* ── Spielfläche ── */
  for (let i = 0; i < N - 1; i++) {
    if (fl[i] & F.GAP) continue;
    const a = S[i], b = S[i + 1];
    const m = Math.max(2, Math.ceil(Math.max(a.w, b.w) / 0.42));
    const sm = (a.s + b.s) / 2;
    const surf = C.sf[i];
    let col;
    if (surf === 3) col = colorOf(B.wood, (i % 2 ? -0.03 : 0.02) + (hash(i) - 0.5) * 0.03);
    else if (surf === 4) col = colorOf(B.rock, (hash(i) - 0.5) * 0.05);
    else col = colorOf(B.felt[Math.floor(sm / 1.0) % 2 ? 1 : 0]);
    for (let k = 0; k < m; k++) {
      const q0 = k / m, q1 = (k + 1) / m;
      const P = (e, q, h) => [C.edgeR[e][0] + (C.edgeL[e][0] - C.edgeR[e][0]) * q, h + UP, C.edgeR[e][1] + (C.edgeL[e][1] - C.edgeR[e][1]) * q];
      const c = surf === 0 && (k === 0 || k === m - 1) ? colorOf(B.feltEdge) : col;
      felt.quad(P(i, q0, a.h2), P(i + 1, q0, b.h), P(i + 1, q1, b.h), P(i, q1, a.h2), c);
    }
  }
  // Abschlussrundung
  const last = S[N - 1];
  for (let k = 0; k < C.cap.length - 1; k++) {
    const p = C.cap[k], q = C.cap[k + 1];
    const ctr = [last.x, last.h + UP, last.z];
    const mid = (a, f) => [ctr[0] + (a[0] - ctr[0]) * f, ctr[1], ctr[2] + (a[1] - ctr[2]) * f];
    for (const [f0, f1, c] of [[0, 0.55, B.felt[0]], [0.55, 0.88, B.felt[1]], [0.88, 1, B.feltEdge]]) {
      if (f0 === 0) felt.tri(ctr, mid(q, f1), mid(p, f1), c);
      else felt.quad(mid(p, f0), mid(p, f1), mid(q, f1), mid(q, f0), c);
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
    solid.quad([O0[0], t0, O0[1]], [O1[0], t1, O1[1]], [O1[0], hb1 - depth, O1[1]], [O0[0], hb0 - depth, O0[1]], colorOf(kind === 'over' ? B.wood : plinth, (idx % 2 ? -0.02 : 0)));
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
    const a = S[i], b = S[i + 1];
    const top = f & F.HIGH ? WALL_HIGH : f & F.BRIDGE ? 0.3 : WALL_H;
    const kind = f & (F.BRIDGE | F.OVER) ? 'rail' : 'curb';
    for (const side of [1, -1]) {
      const E = side > 0 ? C.edgeL : C.edgeR;
      const o0 = [a.nx * side, a.nz * side], o1 = [b.nx * side, b.nz * side];
      if (f & (side > 0 ? F.OPEN_L : F.OPEN_R)) {
        // offene Kante: nur Stirnfläche nach unten (Abgrund)
        solid.quad([E[i][0], a.h2, E[i][1]], [E[i + 1][0], b.h, E[i + 1][1]], [E[i + 1][0], b.h - 1.4, E[i + 1][1]], [E[i][0], a.h2 - 1.4, E[i][1]], colorOf(B.rock, (i % 2 ? -0.04 : 0)));
        continue;
      }
      curbSeg(E[i], E[i + 1], o0, o1, a.h2, b.h, top, kind, i);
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
        const g = T ? T.height(E[i][0], E[i][1]) : a.h2 - 3;
        const bottom = Math.min(g, T ? T.waterY : g) - 0.4;
        if (a.h2 - 0.2 - bottom > 0.3) solid.box(E[i][0], (a.h2 - 0.2 + bottom) / 2, E[i][1], 0.1, (a.h2 - 0.2 - bottom) / 2, 0.1, a.hd, colorOf(B.wood, -0.12));
      }
    }
  }
  // Rückwand + Rundung
  {
    const a = S[0];
    // Rückwand bis über die Seitenwände hinaus: schließt die Ecken (vorher fehlte dort ein Stück)
    const bR = [C.edgeR[0][0] - a.nx * CURB_W, C.edgeR[0][1] - a.nz * CURB_W], bL = [C.edgeL[0][0] + a.nx * CURB_W, C.edgeL[0][1] + a.nz * CURB_W];
    curbSeg(bR, bL, [-a.tx, -a.tz], [-a.tx, -a.tz], a.h, a.h, WALL_H, 'curb', 0);
    for (let k = 0; k < C.cap.length - 1; k++) {
      const p = C.cap[k], q = C.cap[k + 1];
      const op = [(p[0] - last.x) / C.endR, (p[1] - last.z) / C.endR], oq = [(q[0] - last.x) / C.endR, (q[1] - last.z) / C.endR];
      curbSeg(p, q, op, oq, last.h, last.h, WALL_H, 'curb', k);
    }
  }
  // Stufen- und Lückenkanten
  for (let i = 1; i < N - 1; i++) {
    const p = S[i];
    const L = C.edgeL[i], Rr = C.edgeR[i];
    if (p.drop) solid.quad([Rr[0], p.h2, Rr[1]], [L[0], p.h2, L[1]], [L[0], p.h, L[1]], [Rr[0], p.h, Rr[1]], colorOf(plinth, 0.04));
    const gPrev = fl[i - 1] & F.GAP, gNext = fl[i] & F.GAP;
    if (!gPrev && gNext) solid.quad([L[0], p.h, L[1]], [Rr[0], p.h, Rr[1]], [Rr[0], p.h - 1.8, Rr[1]], [L[0], p.h - 1.8, L[1]], colorOf(B.wood, -0.1));
    if (gPrev && !gNext) solid.quad([Rr[0], p.h2, Rr[1]], [L[0], p.h2, L[1]], [L[0], p.h2 - 1.8, L[1]], [Rr[0], p.h2 - 1.8, Rr[1]], colorOf(plinth));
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
  for (let i = 0; i < N - 1; i++) {
    if (!(fl[i] & F.TUNNEL)) continue;
    const A0 = tunnelRing(i, 0), A1 = tunnelRing(i + 1, 0), B0 = tunnelRing(i, 0.26), B1 = tunnelRing(i + 1, 0.26);
    for (let k = 0; k < ARC; k++) {
      solid.quad(A0[k], A0[k + 1], A1[k + 1], A1[k], colorOf(B.rock, -0.22 + (k % 2) * 0.03));
      solid.quad(B0[k], B1[k], B1[k + 1], B0[k + 1], colorOf(B.rock, (hash(i * 9 + k) - 0.5) * 0.08));
    }
    const startHere = i === 0 || !(fl[i - 1] & F.TUNNEL), endHere = !(fl[i + 1] & F.TUNNEL);
    if (startHere || endHere) {
      const j = startHere ? i : i + 1;
      const In = tunnelRing(j, -0.02), Out = tunnelRing(j, 0.42);
      for (let k = 0; k < ARC; k++) solid.quad(In[k], Out[k], Out[k + 1], In[k + 1], colorOf(B.curbTop, k % 2 ? -0.05 : 0.02));
    }
  }

  /* ── Loch, Fahne, Abschlag ── */
  const cup = C.cup;
  const cupG = new GB();
  for (let k = 0; k < 18; k++) {
    const a0 = k / 18 * Math.PI * 2, a1 = (k + 1) / 18 * Math.PI * 2;
    const P = (r, a, y) => [cup.x + Math.cos(a) * r, y, cup.z + Math.sin(a) * r];
    cupG.tri(P(0, 0, cup.h + 0.004), P(CUP_R, a1, cup.h + 0.004), P(CUP_R, a0, cup.h + 0.004), 0x14161a);
    cupG.quad(P(CUP_R, a0, cup.h + 0.006), P(CUP_R, a1, cup.h + 0.006), P(CUP_R + 0.035, a1, cup.h + 0.006), P(CUP_R + 0.035, a0, cup.h + 0.006), 0xf4f6f8);
  }
  const cupMesh = new THREE.Mesh(cupG.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  group.add(cupMesh);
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
    solid.quad(P(-0.45, -0.45), P(0.45, -0.45), P(0.45, 0.45), P(-0.45, 0.45), 0x2f6b3a);
    for (const sd of [-1, 1]) { const q = P(0, sd * 0.62); solid.cyl(q[0], q[2], tee.h, tee.h + 0.12, 0.06, 6, B.accent, 0xffffff, 0.02); }
  }

  /* ── Zonen ── */
  const zoneG = new GB();
  for (const z of C.zones) {
    if (z.t === 'water') continue;
    const col = z.t === 'sand' ? 0xe6cf92 : z.t === 'ice' ? 0xd8f1fb : z.t === 'boost' ? 0xff8a2a : 0x4a4d57;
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
      const n = Math.round(z.ls / 0.3);
      const stripes = new GB();
      for (let k = 0; k < n; k++) {
        const s0 = z.s - z.ls / 2 + (k + 0.5) * z.ls / n;
        const A = C.pointAt(s0 - 0.05 * z.dir, z.u - z.lu * 0.4), Bp = C.pointAt(s0 + 0.07 * z.dir, z.u), Cp = C.pointAt(s0 - 0.05 * z.dir, z.u + z.lu * 0.4);
        stripes.tri([A[0], A[2] + 0.016, A[1]], [Bp[0], Bp[2] + 0.016, Bp[1]], [Cp[0], Cp[2] + 0.016, Cp[1]], 0xffc93c);
      }
      const sm = new THREE.Mesh(stripes.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
      group.add(sm);
      const fr = C.frame(z.s), per = z.ls / n;
      anim.push(t => { const off = ((t * z.v) % per) * z.dir; sm.position.set(fr.tx * off, 0, fr.tz * off); });
    }
  }
  if (zoneG.count) { const m = new THREE.Mesh(zoneG.build(), new THREE.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = true; group.add(m); }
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
      solid.cyl(o.x, o.z, o.h - 0.02, o.h + o.height, o.r, 8, colorOf(B.accent), 0xffffff);
      solid.cyl(o.x, o.z, o.h + o.height * 0.55, o.h + o.height * 0.72, o.r + 0.004, 8, 0xffffff, null);
    } else if (o.t === 'bumper') {
      const g = new GB();
      g.cyl(0, 0, 0, o.height, o.r, 10, 0xff5fa2, 0xffe14d);
      g.cyl(0, 0, o.height * 0.35, o.height * 0.65, o.r + 0.03, 10, 0xffffff, null);
      const m = new THREE.Mesh(g.build(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x330a1a }));
      m.position.set(o.x, o.h, o.z); m.castShadow = true; group.add(m);
      bumpers.push({ mesh: m, ref: o.ref, hitT: -9 });
    } else if (o.t === 'rock') {
      const tops = o.pts.map((_, k) => o.h + o.height * (0.75 + hash(k * 17 + Math.round(o.h * 100)) * 0.45));
      solid.prism(o.pts.map(p => [p[0], p[1]]), o.h - 0.05, k => tops[k], k => colorOf(B.rock, (hash(k * 3) - 0.5) * 0.12), k => colorOf(B.rock, 0.06 + (hash(k * 5) - 0.5) * 0.1), { peak: 0.12 });
    } else if (o.t === 'block' || o.t === 'wedge') {
      solid.prism(o.pts.map(p => [p[0], p[1]]), o.h - 0.05, o.h + o.height, colorOf(curbC, -0.05), colorOf(curbTop));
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

  const feltMesh = new THREE.Mesh(felt.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  feltMesh.receiveShadow = true; feltMesh.name = 'felt';
  const solidMesh = new THREE.Mesh(solid.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  solidMesh.castShadow = true; solidMesh.receiveShadow = true; solidMesh.name = 'solid';
  group.add(feltMesh, solidMesh);
  return {
    group, flag, extraDeco, occluders: [solidMesh],
    update(t) { for (const f of anim) f(t); },
    bump(ref, t) { for (const b of bumpers) if (b.ref === ref) b.hitT = t; },
  };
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
