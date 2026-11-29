/**
 * validate.js – Spielbarkeitsprüfung jeder generierten Bahn.
 *
 *  1. Geometrie: Abschlag/Loch gültig und eben, Loch frei von Banden/Hindernissen/Zonen,
 *     Steigungen im Rahmen, Bahn zusammenhängend (Flutfüllung in Bahnkoordinaten mit um den
 *     Ballradius aufgeblähten Hindernissen → keine unpassierbaren Engstellen), Banden vorhanden.
 *  2. Physik: Best-First-Suche über echte Schuss-Simulationen (gleiche Physik wie im Spiel).
 *     Nur wenn der Löser das Loch innerhalb des Limits erreicht, wird die Bahn veröffentlicht.
 */
import { R, CUP_R, G, VMAX, DS, SLOPE_K } from '../core/const.js';
import { F } from './generator.js';
import { simulate } from '../physics/ball.js';

export function validateGeometry(C, D) {
  const errors = [];
  const tee = C.floorAt(C.tee.x, C.tee.z, C.tee.h + 0.05);
  if (!tee || tee.ny < 0.998) errors.push('Abschlag nicht eben');
  const cf = C.floorAt(C.cup.x, C.cup.z, C.cup.h + 0.05);
  if (!cf || cf.ny < 0.9995 || cf.mover) errors.push('Loch nicht eben');
  for (const s of C.segs) {
    if (Math.max(s.y0, C.cup.h - 0.5) > Math.min(s.y1, C.cup.h + 0.5)) continue;
    if (distSeg(C.cup.x, C.cup.z, s) < CUP_R + R + 0.06 + (s.rr || 0)) { errors.push('Loch zu nah an Bande/Hindernis'); break; }
  }
  for (const c of C.circles) if (Math.hypot(C.cup.x - c.x, C.cup.z - c.z) < CUP_R + c.r + R + 0.1) errors.push('Loch zu nah an Hindernis');
  if (C.zoneAt(C.cup.s, C.cup.u)) errors.push('Loch in einer Zone');
  for (const d of C.dyn) { const dx = C.cup.x - (d.x ?? 0), dz = C.cup.z - (d.z ?? 0); if (dx * dx + dz * dz < 1.4 * 1.4) errors.push('Bewegliches Hindernis am Loch'); }
  // Steigungen
  const S = C.S;
  for (let i = 0; i < S.length - 1; i++) {
    if (C.fl[i] & (F.KICKER | F.GAP)) continue;
    const sl = Math.abs(S[i + 1].h - S[i].h2) / Math.max(1e-3, S[i + 1].s - S[i].s);
    if (sl > D.slope * 1.3 + 0.015) { errors.push('Steigung zu steil @' + i); break; }
    // auch an beiden Rändern (Innenrand enger Kurven ist kürzer, also steiler; Querneigung der Steilkurven zählt hier nicht mit)
    let bad = false;
    for (const E of [C.edgeL, C.edgeR]) {
      const len = Math.hypot(E[i + 1][0] - E[i][0], E[i + 1][1] - E[i][1]);
      if (Math.abs(S[i + 1].h - S[i].h2) / Math.max(0.04, len) > D.slope * 1.45 + 0.02) bad = true;
    }
    if (bad) { errors.push('Rand zu steil @' + i); break; }
  }
  // Banden vorhanden (Sicherheitsbegrenzung): höchstens ein Viertel offen
  let open = 0, total = 0;
  for (let i = 0; i < S.length - 1; i++) { if (C.fl[i] & F.GAP) continue; total++; if (C.fl[i] & (F.OPEN_L | F.OPEN_R)) open++; }
  if (open > total * 0.25) errors.push('Zu viele offene Kanten');
  // Zusammenhang
  const flood = floodCheck(C);
  if (!flood.ok) errors.push('Bahn nicht durchgängig (' + flood.reason + ')');
  return { ok: errors.length === 0, errors, narrow: flood.narrow };
}

function distSeg(x, z, s) {
  const abx = s.bx - s.ax, abz = s.bz - s.az, l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((x - s.ax) * abx + (z - s.az) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - (s.ax + abx * t), z - (s.az + abz * t));
}

/** Flutfüllung im (s,u)-Raster. Hindernisse um Ballradius + Luft aufgebläht. */
function floodCheck(C) {
  const S = C.S, N = S.length;
  let wmax = 0; for (const p of S) wmax = Math.max(wmax, p.w);
  const du = 0.08, cols = Math.ceil(wmax / du) + 2, half = (cols * du) / 2;
  const rows = N - 1 + 4;               // + Zeilen der Abschlussrundung
  const free = new Uint8Array(rows * cols);
  const infl = R * 1.22;
  const blocked = (x, z, h) => {
    for (const s of C.segsNear(x, z)) {
      if (s.kind === 'wall' || s.kind === 'face') continue;
      if (s.y1 < h + 0.02 || s.y0 > h + 2 * R) continue;
      if (distSeg(x, z, s) < infl + (s.rr || 0)) return true;
    }
    for (const c of C.circlesNear(x, z)) {
      if (c.y1 < h + 0.02 || c.y0 > h + 2 * R) continue;
      if (Math.hypot(x - c.x, z - c.z) < infl + c.r) return true;
    }
    return false;
  };
  const rowS = [];
  for (let r = 0; r < rows; r++) {
    let sm, wm, gap = false;
    if (r < N - 1) { sm = (S[r].s + S[r + 1].s) / 2; wm = (S[r].w + S[r + 1].w) / 2; gap = !!(C.fl[r] & F.GAP); }
    else { const k = r - (N - 1); sm = S[N - 1].s + (k + 0.5) * (C.endR / 4); const off = sm - S[N - 1].s; wm = 2 * Math.sqrt(Math.max(0, C.endR * C.endR - off * off)); }
    rowS.push(sm);
    for (let c = 0; c < cols; c++) {
      const u = -half + (c + 0.5) * du;
      if (Math.abs(u) > wm / 2 - R * 1.05) continue;
      if (gap) { free[r * cols + c] = 1; continue; }
      const [x, z, h] = C.pointAt(sm, u);
      const z0 = C.zoneAt(sm, u);
      if (z0 && z0.t === 'water') continue;
      if (blocked(x, z, h)) continue;
      free[r * cols + c] = 1;
    }
  }
  const cellOf = (s, u) => {
    let r = 0; while (r < rows - 1 && rowS[r + 1] <= s) r++;
    if (r > 0 && Math.abs(rowS[r - 1] - s) < Math.abs(rowS[r] - s)) r--;
    const c = Math.max(0, Math.min(cols - 1, Math.round((u + half) / du - 0.5)));
    return [r, c];
  };
  const seen = new Uint8Array(rows * cols);
  const [tr, tc] = cellOf(C.spec.tee[0], C.spec.tee[1]);
  if (!free[tr * cols + tc]) return { ok: false, reason: 'Abschlag blockiert' };
  const q = [tr * cols + tc]; seen[q[0]] = 1;
  const teleEdges = C.tele.map(t => [cellOf(t.sa, C.spec.tele[C.tele.indexOf(t)].a[1]), cellOf(t.sb, C.spec.tele[C.tele.indexOf(t)].b[1])]);
  while (q.length) {
    const k = q.pop(), r = (k / cols) | 0, c = k % cols;
    const nb = [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]];
    for (const [ta, tb] of teleEdges) if (Math.abs(ta[0] - r) <= 1 && Math.abs(ta[1] - c) <= 3) nb.push(tb);
    for (const [rr, cc] of nb) {
      if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      const kk = rr * cols + cc;
      if (seen[kk] || !free[kk]) continue;
      seen[kk] = 1; q.push(kk);
    }
  }
  const [cr, cc] = cellOf(C.cup.s, C.cup.u);
  for (let a = -2; a <= 2; a++) for (let b = -3; b <= 3; b++) {
    const rr = cr + a, c2 = cc + b;
    if (rr >= 0 && rr < rows && c2 >= 0 && c2 < cols && seen[rr * cols + c2]) return { ok: true };
  }
  return { ok: false, reason: 'Loch unerreichbar' };
}

/**
 * Löser: sucht mit echten Schuss-Simulationen einen Weg ins Loch.
 * Rückgabe { ok, strokes, sims, line:[{x,z,dx,dz,v}] }.
 */
export function solveCourse(C, D, opts = {}) {
  const limit = opts.limit || D.solveLimit;
  const maxSims = opts.maxSims || 900;
  let start = { x: C.tee.x, y: C.tee.h + R, z: C.tee.z, s: C.spec.tee[0] };
  if (opts.start) { const f = C.floorAt(opts.start.x, opts.start.z, opts.start.y); start = { x: opts.start.x, y: opts.start.y, z: opts.start.z, s: f && f.s >= 0 ? f.s : 0 }; }
  const open = [{ p: start, s: start.s, strokes: 0, t: opts.t0 || 0, line: [] }];
  const seen = [];
  let sims = 0;
  const cup = C.cup;
  const muEff = 1.75;
  const needV = (d, dh) => Math.sqrt(Math.max(0.2, 2 * muEff * d + 2 * G * SLOPE_K * Math.max(-0.5, dh)));
  while (open.length && sims < maxSims) {
    open.sort((a, b) => (b.s - 3.5 * b.strokes) - (a.s - 3.5 * a.strokes));
    const node = open.shift();
    if (node.strokes >= limit) continue;
    const shots = [];
    const p = node.p;
    // direkt aufs Loch
    const dcx = cup.x - p.x, dcz = cup.z - p.z, dc = Math.hypot(dcx, dcz);
    if (dc < 18) for (const f of [0.95, 1.12, 1.35]) shots.push([dcx, dcz, needV(dc, cup.h - (p.y - R)) * f]);
    // Zielpunkte entlang der Bahn
    for (const ds of [1.6, 3, 5, 8, 12]) {
      const st = Math.min(C.length + 0.3, node.s + ds);
      const fr = C.frame(st);
      for (const uf of [0, 0.28, -0.28]) {
        const [tx, tz, th] = C.pointAt(st, uf * fr.w);
        const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
        if (d < 0.3) continue;
        const v = needV(Math.max(d, (st - node.s) * 0.85), th - (p.y - R));
        shots.push([dx, dz, v]);
        if (uf === 0) shots.push([dx, dz, v * 1.4]);
      }
    }
    { const fr = C.frame(Math.min(C.length, node.s + 3)); const dx = fr.x - p.x, dz = fr.z - p.z; shots.push([dx, dz, VMAX], [dx, dz, VMAX * 0.82]); }
    for (const [dx, dz, v0] of shots) {
      if (sims >= maxSims) break;
      const v = Math.min(VMAX, Math.max(0.6, v0));
      sims++;
      const res = simulate(C, p, dx, dz, v, node.t, { maxT: 14 });
      const b = res.ball;
      const line = node.line.concat([{ x: p.x, z: p.z, dx, dz, v }]);
      if (b.holed) return { ok: true, strokes: node.strokes + 1, sims, line };
      if (b.out || !b.rest) continue;
      const ns = b.s;
      if (ns < node.s + 0.4 && Math.hypot(b.x - p.x, b.z - p.z) < 1.2) continue;
      if (seen.some(q => Math.abs(q.x - b.x) + Math.abs(q.z - b.z) < 0.45 && Math.abs(q.y - b.y) < 0.3 && q.k <= node.strokes + 1)) continue;
      seen.push({ x: b.x, y: b.y, z: b.z, k: node.strokes + 1 });
      open.push({ p: { x: b.x, y: b.y, z: b.z }, s: ns, strokes: node.strokes + 1, t: res.t + 1.5, line });
    }
  }
  return { ok: false, sims };
}

export { DS };
