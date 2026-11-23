/**
 * track.js – Strecke und Gelände als wiederverwendete Kacheln (je TILE m).
 *
 * Jede Kachel besitzt feste GPU-Puffer (TW); beim Weiterwandern wird sie für den neuen Abschnitt neu
 * beschrieben: Gleisbett/Holzsteg/Glasbahn je Welt, echte Löcher für Lücken (mit Grubenwänden und
 * Wasser/Abgrund), Seitenstreifen und Gelände mit sanftem Rauschen. Höhe und Farbe hängen nur von
 * (x, d) ab → Kacheln schließen nahtlos aneinander. Weltwechsel werden über die Übergangszone gemischt.
 * Dazu kommen die Bauwerke der Übergänge (Tunnel, Brücke, Portal, Felsbogen, Unterführung).
 */
import { TW, rgb, mix } from './tw.js';
import { WORLDS } from './worlds.js';
import { laneX, LANE_W, WORLD_LEN, TRANS_HALF } from '../core/const.js';
import { TRANS_KIND } from '../core/generator.js';
import { GB, lumpy } from '../../../minigolf/js/render/gb.js';

const THREE = globalThis.THREE;
export const TILE = 16;

/* ── Rauschen ──────────────────────────────────────────────────────────────────── */
function h2(x, y) { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Geländehöhe einer Welt bei (x, d) – nur außerhalb der Strecke. */
function terrainH(w, x, d) {
  const ax = Math.abs(x), n = vnoise(x * 0.09 + 17, d * 0.06) - 0.5, n2 = vnoise(x * 0.03 - 3, d * 0.025 + 9);
  const away = sstep(4.2, 9, ax);
  switch (w) {
    case 'city': return -0.06 + away * (n * 0.5 + sstep(24, 44, ax) * n2 * 3);
    case 'tropic': return -0.06 + away * (n * 0.5) - sstep(11, 17, ax) * (1.7 + n2 * 0.6) + sstep(30, 48, ax) * n2 * 5;
    case 'snow': return -0.08 + away * (n * 0.8) + sstep(10, 30, ax) * (2 + n2 * 9) * (0.6 + 0.4 * vnoise(x * 0.05, d * 0.02));
    case 'neon': return -0.06 + away * sstep(14, 40, ax) * n2 * 1.5;
    case 'desert': return -0.06 + away * (n * 0.6 + Math.max(0, n2 - 0.3) * 2.5) + sstep(15, 23, ax) * (5 + n2 * 7);
    default: return 0;
  }
}
function groundCol(W, x, d) {
  const n = vnoise(x * 0.21 + 5, d * 0.13);
  const c = W.ground[n < 0.33 ? 0 : n < 0.66 ? 1 : 2];
  return c;
}

/* ── Weltmischung ──────────────────────────────────────────────────────────────── */
/** Welt-A, Welt-B, Mischfaktor t an Distanz d (t>0 nur in Übergangszonen). */
export function blendAt(gen, d) {
  const B = Math.round(d / WORLD_LEN) * WORLD_LEN;
  if (B > 0 && Math.abs(d - B) < TRANS_HALF) {
    return { a: gen.worldAt(B - 1).id, b: gen.worldAt(B + 1).id, t: sstep(-TRANS_HALF * 0.7, TRANS_HALF * 0.7, d - B), B };
  }
  const id = gen.worldAt(d).id;
  return { a: id, b: id, t: 0, B: null };
}

export function createTrack(root, gen, quality) {
  const N = Math.ceil(220 / TILE) + 1;
  const litMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  const tiles = [];
  for (let i = 0; i < N; i++) {
    const lit = new TW(quality === 'low' ? 9000 : 13000), glow = new TW(1800);
    const m = new THREE.Mesh(lit.geo, litMat); m.receiveShadow = quality !== 'low'; m.matrixAutoUpdate = true;
    const g = new THREE.Mesh(glow.geo, glowMat);
    lit.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -TILE / 2), 70);
    glow.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -TILE / 2), 70);
    m.add(g); root.add(m);
    tiles.push({ a: -1e9, lit, glow, mesh: m });
  }
  const XS = quality === 'low' ? [3.4, 4.4, 6.5, 10, 16, 26, 44] : [3.4, 4.2, 5.4, 7, 9.5, 13, 18, 25, 34, 46];
  const ZS = quality === 'low' ? 4 : 2.67;

  function gapsIn(a, b) {
    const out = [];
    for (const o of gen.obs) { if (o.d0 > b) break; if (o.kind === 'gap' && o.d1 > a) out.push(o); }
    return out;
  }

  function build(T) {
    const a = T.a, L = T.lit, G = T.glow;
    L.reset(); G.reset();
    const mid = blendAt(gen, a + TILE / 2);
    const WA = WORLDS[mid.a], WB = WORLDS[mid.b];
    const zOf = d => -(d - a);
    // Weltzuordnung je Längsposition
    const worldAtD = d => { const bl = blendAt(gen, d); return bl.t < 0.5 ? bl.a : bl.b; };
    const hAt = (x, d) => heightAt(gen, x, d);      // Brückenzone: Gelände fällt zum Wasser ab
    const colAt = (x, d) => {
      const bl = blendAt(gen, d);
      const ca = groundCol(WORLDS[bl.a], x, d);
      if (bl.t <= 0) return ca;
      return mix(ca, groundCol(WORLDS[bl.b], x, d), bl.t);
    };
    // Gelände beidseitig
    for (const side of [-1, 1]) {
      for (let z = 0; z < TILE - 1e-6; z += ZS) {
        const d0 = a + z, d1 = a + Math.min(TILE, z + ZS);
        for (let i = 0; i < XS.length - 1; i++) {
          const x0 = XS[i] * side, x1 = XS[i + 1] * side;
          const p00 = [x0, hAt(x0, d0), zOf(d0)], p10 = [x1, hAt(x1, d0), zOf(d0)], p01 = [x0, hAt(x0, d1), zOf(d1)], p11 = [x1, hAt(x1, d1), zOf(d1)];
          const c = rgb(colAt((x0 + x1) / 2, (d0 + d1) / 2), (h2(i * 7 + side, Math.floor(d0)) - 0.5) * 0.04);
          // Diagonale wechseln → weniger Streifenmuster
          if (side > 0) { L.tri(p00, p10, p11, c); L.tri(p00, p11, p01, c); }
          else { L.tri(p00, p11, p10, c); L.tri(p00, p01, p11, c); }
        }
      }
    }
    // Strecke je Spur
    const gaps = gapsIn(a, a + TILE);
    const step = 0.5;
    for (let l = 0; l < 3; l++) {
      const lx = laneX(l);
      // Abschnitte ohne Loch bestimmen
      const segs = [];
      let s0 = a;
      const gl = gaps.filter(g => g.lane === l).sort((p, q) => p.d0 - q.d0);
      for (const g of gl) { if (g.d0 > s0) segs.push([s0, Math.min(g.d0, a + TILE)]); s0 = Math.max(s0, g.d1); }
      if (s0 < a + TILE) segs.push([s0, a + TILE]);
      for (const [d0, d1] of segs) laneSurface(L, G, lx, d0, d1, zOf, worldAtD, step);
      for (const g of gl) pit(L, G, lx, Math.max(a, g.d0), Math.min(a + TILE, g.d1), g, zOf, worldAtD, gaps);
    }
    // Seitenstreifen zwischen Strecke und Gelände
    for (const side of [-1, 1]) {
      for (let d = a; d < a + TILE - 1e-6; d += 2) {
        const w = worldAtD(d + 1), W = WORLDS[w];
        const x0 = side * 3.3, x1 = side * 3.5, z0 = zOf(d), z1 = zOf(d + 2);
        const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
        if (w === 'city') L.box(side < 0 ? -4.4 : 3.3, side < 0 ? -3.3 : 4.4, -0.2, 0.12, z1, z0, rgb(W.side), rgb(W.sideTop, (h2(d, side) - 0.5) * 0.03));
        else if (w === 'snow') L.box(lo - 0.6 * (side > 0 ? 0 : 1), hi + 0.6 * (side > 0 ? 1 : 0), -0.2, 0.22 + h2(d, 3) * 0.1, z1, z0, rgb(W.side), rgb(W.sideTop));
        else if (w === 'neon') { L.box(lo, hi, -0.2, 0.1, z1, z0, rgb(W.side), rgb(W.sideTop)); G.box(side * 3.36 - 0.03, side * 3.36 + 0.03, 0.1, 0.14, z1 + 0.05, z0 - 0.05, rgb(side < 0 ? W.glow[0] : W.glow[1])); }
        else if (w === 'desert') L.box(lo, hi, -0.2, 0.1, z1, z0, rgb(W.edge), rgb(W.edge, 0.05));
        else L.box(lo, hi, -0.2, 0.08, z1, z0, rgb(W.edge), rgb(W.edge, 0.04));
      }
    }
    L.commit(); G.commit();
    T.mesh.position.set(0, 0, -(a - originRef.o));
  }

  function laneSurface(L, G, lx, d0, d1, zOf, worldAtD, step) {
    for (let d = d0; d < d1 - 1e-6;) {
      const w = worldAtD(d), W = WORLDS[w];
      const e = Math.min(d1, Math.floor(d / step + 1) * step);
      const z0 = zOf(d), z1 = zOf(e);
      if (W.track === 'boards') {
        // Holzsteg: Bretter quer, kleine Fugen
        const k = Math.floor(d / step);
        L.box(lx - 1.06, lx + 1.06, -0.16, -0.0, z1 + 0.03, z0 - 0.03, rgb(W.tie, -0.08), rgb(k % 3 === 0 ? W.bed : W.tie, (h2(k, lx * 10) - 0.5) * 0.06));
        if (k % 8 === 0) { L.box(lx - 1.08, lx - 0.94, -1.6, -0.1, z1 + 0.1, z0 - 0.1, rgb(W.rail)); L.box(lx + 0.94, lx + 1.08, -1.6, -0.1, z1 + 0.1, z0 - 0.1, rgb(W.rail)); }
      } else if (W.track === 'glass') {
        const k = Math.floor(d / step);
        L.quad([lx - 1.06, 0, z0], [lx + 1.06, 0, z0], [lx + 1.06, 0, z1], [lx - 1.06, 0, z1], rgb(k % 2 ? W.bed : W.tie, -0.02));
        if (k % 2 === 0) {
          G.quad([lx - 1.02, 0.01, z0], [lx - 0.94, 0.01, z0], [lx - 0.94, 0.01, z1], [lx - 1.02, 0.01, z1], rgb(W.glow[0], -0.1));
          G.quad([lx + 0.94, 0.01, z0], [lx + 1.02, 0.01, z0], [lx + 1.02, 0.01, z1], [lx + 0.94, 0.01, z1], rgb(W.glow[1], -0.1));
        }
        if (k % 6 === 0) {
          // Pfeil-Chevron in Laufrichtung
          G.tri([lx - 0.3, 0.012, z1 + 0.1], [lx, 0.012, z1 - 0.2], [lx - 0.18, 0.012, z1 + 0.1], rgb(W.glow[0], -0.25));
          G.tri([lx + 0.18, 0.012, z1 + 0.1], [lx, 0.012, z1 - 0.2], [lx + 0.3, 0.012, z1 + 0.1], rgb(W.glow[0], -0.25));
        }
      } else {
        // Schotterbett + Schwellen + Schienen
        const k = Math.floor(d / step);
        const bed = rgb(W.bed, (h2(k, Math.round(lx)) - 0.5) * 0.05);
        L.quad([lx - 1.0, -0.02, z0], [lx + 1.0, -0.02, z0], [lx + 1.0, -0.02, z1], [lx - 1.0, -0.02, z1], bed);
        L.quad([lx - 1.1, -0.14, z0], [lx - 1.0, -0.02, z0], [lx - 1.0, -0.02, z1], [lx - 1.1, -0.14, z1], rgb(W.bed, -0.06));
        L.quad([lx + 1.0, -0.02, z0], [lx + 1.1, -0.14, z0], [lx + 1.1, -0.14, z1], [lx + 1.0, -0.02, z1], rgb(W.bed, -0.06));
        if (k % 2 === 0) L.box(lx - 0.86, lx + 0.86, -0.02, 0.05, z1 + 0.14, z1 + 0.36 > z0 ? z0 : z1 + 0.36, rgb(W.tie), rgb(W.tie, 0.04));
        for (const s of [-0.52, 0.52]) L.box(lx + s - 0.04, lx + s + 0.04, 0.05, 0.13, z1, z0, rgb(W.rail, -0.12), rgb(W.rail, 0.08));
      }
      d = e;
    }
  }

  function pit(L, G, lx, d0, d1, g, zOf, worldAtD, gaps) {
    const w = worldAtD((d0 + d1) / 2), W = WORLDS[w];
    const z0 = zOf(d0), z1 = zOf(d1), deep = -3.4;
    const wall = rgb(w === 'neon' ? 0x14122a : w === 'snow' ? 0x9fc4e0 : w === 'tropic' ? 0x8a6a44 : w === 'desert' ? 0xa0623a : 0x6d6a66);
    const wall2 = rgb(w === 'neon' ? 0x0c0a1e : w === 'snow' ? 0x7aa6cc : w === 'tropic' ? 0x6a4e30 : w === 'desert' ? 0x80482a : 0x55524f);
    const x0 = lx - LANE_W / 2, x1 = lx + LANE_W / 2;
    // Stirnwände (nur an echten Lochenden)
    if (Math.abs(d0 - g.d0) < 1e-6) L.quad([x1, 0, z0], [x1, deep, z0], [x0, deep, z0], [x0, 0, z0], wall2);
    if (Math.abs(d1 - g.d1) < 1e-6) L.quad([x0, 0, z1], [x0, deep, z1], [x1, deep, z1], [x1, 0, z1], wall);
    // Seitenwände, wenn die Nachbarspur kein Loch hat
    const nb = (l2) => gaps.some(q => q.lane === l2 && q.d0 <= d0 + 0.01 && q.d1 >= d1 - 0.01);
    const lane = g.lane;
    if (lane === 0 || !nb(lane - 1)) L.quad([x0, 0, z0], [x0, deep, z0], [x0, deep, z1], [x0, 0, z1], wall2);
    if (lane === 2 || !nb(lane + 1)) L.quad([x1, 0, z1], [x1, deep, z1], [x1, deep, z0], [x1, 0, z0], wall2);
    // Boden: Wasser / Eis / Abgrund
    const bottom = w === 'tropic' ? rgb(W.water) : w === 'snow' ? rgb(0x6fb6e2) : w === 'neon' ? rgb(0x3a1a6e) : w === 'desert' ? rgb(0x5a2e1a) : rgb(0x3d5f7a);
    if (w === 'neon') G.quad([x0, deep + 0.4, z0], [x1, deep + 0.4, z0], [x1, deep + 0.4, z1], [x0, deep + 0.4, z1], rgb(0x5a1aa8));
    else L.quad([x0, deep + 0.6, z0], [x1, deep + 0.6, z0], [x1, deep + 0.6, z1], [x0, deep + 0.6, z1], bottom);
    // Warnstreifen an der Vorderkante
    if (Math.abs(d0 - g.d0) < 1e-6) {
      const stripe = w === 'neon' ? null : rgb(W.accent2 || 0xffd23f);
      for (let k = 0; k < 5; k++) {
        const xa = x0 + (k + 0.1) * LANE_W / 5, xb = xa + LANE_W / 10;
        if (stripe) L.box(xa, xb, -0.04, 0.03, z0, z0 + 0.25, stripe);
        else G.box(xa, xb, 0.0, 0.03, z0, z0 + 0.22, rgb(W.glow[2]));
      }
    }
  }

  /* ── Übergangsbauwerke ──────────────────────────────────────────────────────────── */
  const sets = {};
  const setMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const setGlow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  function mk(name, fnLit, fnGlow) {
    const g = new GB(); fnLit(g);
    const m = new THREE.Mesh(g.build(), setMat); m.castShadow = false; m.receiveShadow = quality !== 'low';
    if (fnGlow) { const gg = new GB(); fnGlow(gg); m.add(new THREE.Mesh(gg.build(), setGlow)); }
    m.visible = false; root.add(m); sets[name] = m;
    return m;
  }
  const len = TRANS_HALF * 2;
  // Tunnel in die Schneeberge: Felsmassiv mit Röhre, Lichtbänder
  mk('tunnel', g => {
    const rock = [0x8c96a4, 0x7d8796, 0x9aa4b2];
    const z0 = 12, z1 = -len + 6;
    for (let i = 0; i < 7; i++) {
      const a0 = Math.PI * i / 7, a1 = Math.PI * (i + 1) / 7, r = 4.7;
      const p = (a, z) => [Math.cos(a) * r * 1.05, Math.sin(a) * r * 0.95 - 0.2, z];
      g.quad(p(a0, z1), p(a1, z1), p(a1, z0), p(a0, z0), i % 2 ? 0x5d6470 : 0x666e7b);
    }
    // Bergmasse darüber
    // Bergmasse: über der Röhre (Unterkante über dem Scheitel) und daneben auf dem Boden – nie im Lichtraum
    for (let k = 0; k < 18; k++) {
      const col = k % 6, row = Math.floor(k / 6);
      const x = (col - 2.5) * 7.5, s = 5 + (k * 37 % 4);
      const above = Math.abs(x) < 9;
      const y = above ? 5.6 + s * 0.75 : s * 0.55;
      const z = 4 - row * (len - 6) / 2.2;
      g.add(lumpy(s, 1, 0.3, k * 3), new THREE.Matrix4().compose(new THREE.Vector3(x + (x > 0 ? 3 : -3) * (above ? 0 : 1), y, z), new THREE.Quaternion(), new THREE.Vector3(1.25, 0.8, 1.5)), rock[k % 3], 0.08);
    }
    for (const zf of [z0 + 0.5, z1 - 0.5]) {
      // Steinbogen
      for (let i = 0; i < 9; i++) { const a0 = Math.PI * i / 9, a1 = Math.PI * (i + 1) / 9; const r0 = 4.8, r1 = 5.9;
        g.quad([Math.cos(a0) * r0, Math.sin(a0) * r0 - 0.2, zf], [Math.cos(a1) * r0, Math.sin(a1) * r0 - 0.2, zf], [Math.cos(a1) * r1, Math.sin(a1) * r1 - 0.2, zf], [Math.cos(a0) * r1, Math.sin(a0) * r1 - 0.2, zf], i % 2 ? 0xb0b8c4 : 0xa2aab6); }
    }
  }, g => { for (let z = 6; z > -len + 8; z -= 6) g.box(0, 4.3, z, 0.6, 0.06, 0.5, 0, 0xfff2c8); });
  // Brücke zur Tropeninsel: Pfeiler, Geländer, Wasserfläche
  mk('bridge', g => {
    for (let z = 6; z > -len - 6; z -= 8) {
      for (const x of [-3.6, 3.6]) g.box(x, -3, z, 0.35, 3, 0.35, 0, 0xa8774a);
      g.box(0, -0.35, z, 3.7, 0.25, 0.3, 0, 0x8a5d36);
    }
    for (const x of [-3.7, 3.7]) { g.box(x, 0.75, -len / 2, 0.06, 0.05, len / 2 + 6, 0, 0xffffff); for (let z = 6; z > -len - 6; z -= 2) g.box(x, 0.4, z, 0.06, 0.4, 0.06, 0, 0xe9dcc2); }
    // Wasser
    const W = WORLDS.tropic;
    g.quad([-120, -2.9, 60], [120, -2.9, 60], [120, -2.9, -len - 60], [-120, -2.9, -len - 60], W.water);
  });
  // Portal in die Neon-Stadt: leuchtender Ring
  mk('portal', g => {
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g.box(Math.cos(a) * 6.2, 3 + Math.sin(a) * 6.2, 0, 0.7, 0.7, 0.5, a, 0x2b2756); }
    for (const x of [-6.6, 6.6]) g.box(x, -0.5, 0, 0.8, 0.6, 1.2, 0, 0x36306a);
  }, g => {
    for (let i = 0; i < 32; i++) { const a0 = i / 32 * Math.PI * 2, a1 = (i + 1) / 32 * Math.PI * 2, r0 = 5.3, r1 = 5.8;
      g.quad([Math.cos(a0) * r0, 3 + Math.sin(a0) * r0, 0.3], [Math.cos(a1) * r0, 3 + Math.sin(a1) * r0, 0.3], [Math.cos(a1) * r1, 3 + Math.sin(a1) * r1, 0.3], [Math.cos(a0) * r1, 3 + Math.sin(a0) * r1, 0.3], i % 2 ? 0x2ee6ff : 0xff3fd2); }
  });
  // Felsbogen in den Wüstencanyon
  mk('arch', g => {
    const c = [0xc0784a, 0xb4683e, 0xcf8a58];
    for (let i = 0; i < 10; i++) { const a = Math.PI * (i + 0.5) / 10; g.add(lumpy(1.9, 0, 0.3, i * 5), new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * 6.3, Math.sin(a) * 6.6, 0), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1.4)), c[i % 3], 0.06); }
    for (const x of [-6.8, 6.8]) g.add(lumpy(2.2, 0, 0.25, x > 0 ? 3 : 9), new THREE.Matrix4().compose(new THREE.Vector3(x, 0.4, 0), new THREE.Quaternion(), new THREE.Vector3(1, 1.3, 1.5)), c[1], 0.06);
  });
  // Unterführung in die Stadt: Betonröhre mit Streifen, Stadtschild
  mk('underpass', g => {
    const z0 = 10, z1 = -26;
    g.box(-4.2, 2.6, (z0 + z1) / 2, 0.5, 2.8, (z0 - z1) / 2, 0, 0xb3aca2);
    g.box(4.2, 2.6, (z0 + z1) / 2, 0.5, 2.8, (z0 - z1) / 2, 0, 0xb3aca2);
    g.box(0, 5.7, (z0 + z1) / 2, 4.7, 0.4, (z0 - z1) / 2, 0, 0x9c958c, 0x7cb553);
    for (let z = z0; z > z1; z -= 3) { g.box(-3.68, 1.2, z, 0.02, 0.3, 1.2, 0, [0xff5fa2, 0x3fa7ff, 0xffd23f, 0x3ddc84][Math.abs(Math.round(z)) % 4]); }
    g.box(0, 6.8, z0 + 0.2, 2.6, 0.7, 0.1, 0, 0x2b2152);
  }, g => { for (let z = 8; z > -24; z -= 5) g.box(0, 5.25, z, 1.2, 0.04, 0.2, 0, 0xfff2c8); g.box(0, 6.8, 10.35, 2.4, 0.55, 0.02, 0, 0x3fa7ff); });

  const originRef = { o: 0 };
  let lastSet = null;
  return {
    originRef,
    sets,
    /** Kacheln für den sichtbaren Bereich um p bereitstellen. */
    update(p, t) {
      const first = Math.floor((p - 18) / TILE) * TILE;
      const want = new Set();
      for (let i = 0; i < N; i++) want.add(first + i * TILE);
      const free = [];
      for (const T of tiles) { if (!want.has(T.a)) free.push(T); else want.delete(T.a); }
      for (const a of want) { const T = free.pop(); if (!T) break; T.a = a; build(T); }
      // Übergangsbauwerk
      const B = Math.round((p + 80) / WORLD_LEN) * WORLD_LEN;
      let show = null;
      if (B > 0 && B - p < 230 && p - B < 60) {
        const kind = TRANS_KIND[gen.worldAt(B + 1).id];
        show = sets[kind];
        if (show) {
          const zB = kind === 'portal' || kind === 'arch' ? B : kind === 'underpass' ? B + 8 : B - TRANS_HALF;
          show.position.set(0, 0, -(zB - originRef.o));
          if (kind === 'portal') show.children[0].rotation.z = t * 0.6;
        }
      }
      if (lastSet && lastSet !== show) lastSet.visible = false;
      if (show) show.visible = true;
      lastSet = show;
    },
    rebase(dz) { originRef.o += dz; for (const T of tiles) T.mesh.position.z += dz; for (const k in sets) sets[k].position.z += dz; },
    setGen(g) { gen = g; for (const T of tiles) T.a = -1e9; if (lastSet) { lastSet.visible = false; lastSet = null; } },
    rebuildAll() { for (const T of tiles) if (T.a > -1e8) build(T); },
    dispose() { for (const T of tiles) { T.lit.geo.dispose(); T.glow.geo.dispose(); } litMat.dispose(); glowMat.dispose(); for (const k in sets) sets[k].traverse(o => { if (o.geometry) o.geometry.dispose(); }); setMat.dispose(); setGlow.dispose(); },
  };
}
/** Geländehöhe wie in den Kacheln (inkl. Weltmischung und Brückenzone) – für Kulissen. */
export function heightAt(gen, x, d) {
  const bl = blendAt(gen, d);
  let h = bl.t <= 0 ? terrainH(bl.a, x, d) : bl.t >= 1 ? terrainH(bl.b, x, d) : terrainH(bl.a, x, d) * (1 - bl.t) + terrainH(bl.b, x, d) * bl.t;
  if (bl.B != null && TRANS_KIND[bl.b] === 'bridge') h -= 4.2 * sstep(TRANS_HALF + 2, TRANS_HALF - 14, Math.abs(d - bl.B)) * sstep(3.3, 6, Math.abs(x));
  return h;
}
export { terrainH, vnoise, h2 };
