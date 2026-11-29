/**
 * deco.js – Low-Poly-Dekoration als InstancedMesh (eine Zeichnung je Bauteil, egal wie viele Bäume).
 * Platzierung: gestreutes Raster, Wahrscheinlichkeit nach Biom-Gewichten, nie auf/zu nah an der Bahn,
 * nie im Wasser, nie an steilen Hängen – Objekte stehen immer auf dem Gelände.
 */
import { GB, colorOf, hash, lumpy } from './gb.js';
import { namespaced, weighted } from '../core/rng.js';

const THREE = globalThis.THREE;
let PARTS = null;

function m4(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) {
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return m;
}
/** Bauteile je Deko-Art: [Geometrie, Grundfarbe (Instanzfarbe tönt), Name]. */
function parts() {
  if (PARTS) return PARTS;
  const P = {};
  const mk = (fn) => { const g = new GB(); fn(g); return g.build(); };
  const W = 0xffffff;
  P.tree = [
    [mk(g => g.cyl(0, 0, 0, 0.85, 0.11, 5, 0x7a5232, null, 0.08)), 'trunk'],
    [mk(g => { g.add(lumpy(0.72, 0, 0.35, 3), m4(0, 1.22, 0, 1, 0.95, 1), W, 0.12); g.add(lumpy(0.48, 0, 0.35, 7), m4(0.32, 1.62, 0.1), W, 0.12); }), 'leaf'],
  ];
  P.pine = [
    [mk(g => g.cyl(0, 0, 0, 0.5, 0.09, 5, 0x6b4a2e, null, 0.07)), 'trunk'],
    [mk(g => { g.add(new THREE.ConeGeometry(0.62, 0.95, 6), m4(0, 0.85, 0), W, 0.1); g.add(new THREE.ConeGeometry(0.46, 0.8, 6), m4(0, 1.35, 0, 1, 1, 1, 0.5), W, 0.1); g.add(new THREE.ConeGeometry(0.3, 0.6, 6), m4(0, 1.8, 0, 1, 1, 1, 1), W, 0.1); }), 'needle'],
  ];
  P.snowpine = [
    P.pine[0],
    [mk(g => { g.add(new THREE.ConeGeometry(0.62, 0.95, 6), m4(0, 0.85, 0), W, 0.1); g.add(new THREE.ConeGeometry(0.46, 0.8, 6), m4(0, 1.35, 0, 1, 1, 1, 0.5), W, 0.1); }), 'needle'],
    [mk(g => g.add(new THREE.ConeGeometry(0.33, 0.62, 6), m4(0, 1.82, 0, 1, 1, 1, 1), 0xf6f9fc, 0.04)), 'snowcap'],
  ];
  P.palm = [
    [mk(g => { for (let k = 0; k < 4; k++) g.cyl(0.06 * k, 0, k * 0.48, k * 0.48 + 0.5, 0.075 - k * 0.01, 6, colorOf(0x9a7650, (k % 2) * 0.05), null, 0.068 - k * 0.01); }), 'palmtrunk'],
    [mk(g => {
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2;
        const geo = new THREE.ConeGeometry(0.12, 0.95, 4); geo.translate(0, 0.47, 0);
        const m = new THREE.Matrix4().makeTranslation(0.18, 1.95, 0)
          .multiply(new THREE.Matrix4().makeRotationY(a))
          .multiply(new THREE.Matrix4().makeRotationZ(-1.2 + (k % 2) * 0.25))
          .multiply(new THREE.Matrix4().makeScale(1, 1, 0.35));
        g.add(geo, m, W, 0.1); geo.dispose();
      }
    }), 'leaf'],
  ];
  P.cactus = [[mk(g => { g.cyl(0, 0, 0, 1.15, 0.16, 7, W, W, 0.14); g.cyl(0.16, 0, 0.45, 0.62, 0.08, 6, W, null, 0.08); g.cyl(0.3, 0, 0.5, 0.95, 0.075, 6, W, W, 0.06); g.cyl(-0.15, 0, 0.6, 0.72, 0.07, 6, W, null); g.cyl(-0.27, 0, 0.66, 0.98, 0.065, 6, W, W, 0.055); }), 'cactus']];
  P.rock = [[mk(g => g.add(lumpy(0.45, 0, 0.5, 11), m4(0, 0.12, 0, 1.2, 0.7, 1), W, 0.12)), 'rock']];
  P.bush = [[mk(g => { g.add(lumpy(0.38, 0, 0.35, 5), m4(0, 0.2, 0, 1, 0.75, 1), W, 0.12); g.add(lumpy(0.28, 0, 0.35, 9), m4(0.3, 0.16, 0.08, 1, 0.75, 1), W, 0.12); }), 'leaf']];
  P.flower = [[mk(g => { for (let k = 0; k < 4; k++) { const a = k * 1.7; g.cyl(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0, 0.18 + k * 0.03, 0.012, 3, 0x3f8a3d, null); g.add(new THREE.OctahedronGeometry(0.06), m4(Math.cos(a) * 0.12, 0.2 + k * 0.03, Math.sin(a) * 0.12), W); } }), 'blossom']];
  P.grass = [[mk(g => { for (let k = 0; k < 5; k++) { const a = k * 1.3; g.cyl(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0, 0.22 + (k % 3) * 0.06, 0.035, 3, W, null, 0.002); } }), 'grass']];
  P.mushroom = [
    [mk(g => g.cyl(0, 0, 0, 0.35, 0.07, 6, 0xf3ead8, null, 0.06)), 'stem'],
    [mk(g => { g.cyl(0, 0, 0.32, 0.5, 0.3, 7, W, W, 0.05); }), 'cap'],
  ];
  P.crystal = [[mk(g => { g.add(new THREE.OctahedronGeometry(0.22), m4(0, 0.4, 0, 0.7, 2, 0.7), W); g.add(new THREE.OctahedronGeometry(0.14), m4(0.18, 0.25, 0.05, 0.7, 1.8, 0.7, 0, 0, -0.4), W); }), 'crystal']];
  P.hut = [[mk(g => {
    g.box(0, 0.35, 0, 0.5, 0.35, 0.4, 0, 0xe9dcc2, 0xe9dcc2);
    const r = (a, b, c, d, col) => g.quad(a, b, c, d, col);
    r([-0.6, 0.7, -0.5], [0.6, 0.7, -0.5], [0.6, 1.15, 0], [-0.6, 1.15, 0], 0xb5523b); r([0.6, 0.7, 0.5], [-0.6, 0.7, 0.5], [-0.6, 1.15, 0], [0.6, 1.15, 0], 0x9e4532);
    g.tri([-0.5, 0.7, -0.4], [-0.5, 1.12, 0], [-0.5, 0.7, 0.4], 0xe9dcc2); g.tri([0.5, 0.7, -0.4], [0.5, 0.7, 0.4], [0.5, 1.12, 0], 0xe9dcc2);
    g.quad([-0.12, 0, 0.405], [0.12, 0, 0.405], [0.12, 0.42, 0.405], [-0.12, 0.42, 0.405], 0x6b4a2e);
  }), 'house']];
  P.snowman = [[mk(g => { g.add(lumpy(0.3, 1, 0.08, 2), m4(0, 0.28, 0), 0xf8fbff); g.add(lumpy(0.21, 1, 0.08, 4), m4(0, 0.7, 0), 0xf8fbff); g.cyl(0, 0, 0.88, 1.05, 0.12, 6, 0x2b2b33, 0x2b2b33); g.add(new THREE.ConeGeometry(0.035, 0.18, 4), m4(0, 0.72, 0.24, 1, 1, 1, 0, Math.PI / 2), 0xff8a2a); }), 'house']];
  P.stump = [[mk(g => g.cyl(0, 0, 0, 0.22, 0.16, 6, 0x7a5232, 0xc89a62, 0.18)), 'trunk']];
  P.mesa = [[mk(g => g.cyl(0, 0, 0, 1.4, 0.6, 6, W, W, 0.42)), 'rock']];
  P.ruin = [[mk(g => { g.cyl(-0.3, 0, 0, 1.1, 0.13, 7, 0xe6e0f0, 0xe6e0f0); g.cyl(0.3, 0, 0, 0.6, 0.13, 7, 0xe6e0f0, 0xd8d0e8); g.box(0, 1.15, 0, 0.5, 0.07, 0.17, 0, 0xd8d0e8); g.box(0.45, 0.06, 0.3, 0.2, 0.06, 0.12, 0.6, 0xd0c8e0); }), 'stone']];
  P.shell = P.rock; P.skull = P.rock; P.fence = P.stump;
  PARTS = P;
  return P;
}

export function buildDeco(C, B, T, seed, quality, extra = []) {
  const P = parts();
  const rnd = namespaced(seed, 'deco');
  const dens = quality === 'high' ? 0.42 : quality === 'medium' ? 0.32 : 0.2;     // bewusst sparsam: weniger Dekoration
  const entries = Object.entries(B.deco);
  const total = entries.reduce((a, [, w]) => a + w, 0);
  const S = C.S;
  const courseDist = (x, z) => {
    let best = 1e9;
    for (let i = 0; i < S.length; i += 2) { const p = S[i]; const d = Math.hypot(x - p.x, z - p.z) - p.w / 2; if (d < best) best = d; }
    const l = S[S.length - 1]; best = Math.min(best, Math.hypot(x - l.x, z - l.z) - C.endR);
    for (const r of C.ramps || []) for (let d = r.dS; d <= r.dE + r.landD; d += 0.6) best = Math.min(best, Math.hypot(x - (r.x + r.tx * d), z - (r.z + r.tz * d)) - r.hw - 0.4);
    return best;
  };
  const inst = {};                    // kind → [{x,y,z,s,r}]
  const add = (kind, x, y, z, s, r) => { (inst[kind] || (inst[kind] = [])).push({ x, y, z, s, r }); };
  const step = 1.45;
  const M = 14;
  for (let x = C.bounds.minX - M; x < C.bounds.maxX + M; x += step) {
    for (let z = C.bounds.minZ - M; z < C.bounds.maxZ + M; z += step) {
      const jx = x + (rnd() - 0.5) * step * 0.9, jz = z + (rnd() - 0.5) * step * 0.9;
      const pr = rnd();
      if (pr > 0.62 * dens) continue;
      const cd = courseDist(jx, jz);
      if (cd < 0.75) continue;
      const kind = weighted(rnd, entries);
      const big = ['tree', 'pine', 'snowpine', 'palm', 'hut', 'mesa', 'ruin', 'cactus'].includes(kind);
      if (big && cd < 1.6) continue;
      if (big && cd < 3.2 && rnd() < 0.55) continue;              // Sicht auf die Bahn frei halten
      const y = T.height(jx, jz);
      if (y < T.waterY + 0.08) continue;
      const sl = Math.abs(T.height(jx + 0.4, jz) - y) + Math.abs(T.height(jx, jz + 0.4) - y);
      if (sl > (big ? 0.42 : 0.6)) continue;
      const s = kind === 'hut' ? 0.9 + rnd() * 0.3 : kind === 'grass' || kind === 'flower' ? 0.8 + rnd() * 0.6 : 0.65 + rnd() * 0.7;
      add(kind, jx, y - 0.02, jz, s, rnd() * Math.PI * 2);
      if ((kind === 'tree' || kind === 'pine') && rnd() < 0.2) add('grass', jx + 0.5, T.height(jx + 0.5, jz) - 0.01, jz, 0.9, rnd() * 6);
    }
  }
  for (const e of extra) add(e.kind, e.x, e.y, e.z, e.s || 0.8, hash(Math.round(e.x * 100)) * 6);
  // Mittelstücke (Kreisbahn): Teich mit Steinen oder großer Baum
  for (const c of C.spec.centers || []) {
    if (c.r < 0.8) continue;
    const y = T.height(c.x, c.z);
    add(B.deco.palm ? 'palm' : B.deco.mushroom ? 'mushroom' : B.deco.pine && !B.deco.tree ? 'pine' : 'tree', c.x, y, c.z, 1.6, 0.4);
    for (let k = 0; k < 6; k++) { const a = k * 1.05; add('flower', c.x + Math.cos(a) * 0.9, T.height(c.x + Math.cos(a) * 0.9, c.z + Math.sin(a) * 0.9), c.z + Math.sin(a) * 0.9, 1, a); }
  }
  // Wolken
  const clouds = [];
  for (let k = 0; k < (quality === 'low' ? 5 : 10); k++) {
    // Wolken am Rand und hoch oben – sie sollen die Bahnübersicht nicht verdecken
    const a = rnd() * Math.PI * 2, r = T.ext + 12 + rnd() * 30;
    clouds.push({ x: T.cx + Math.cos(a) * r, y: T.maxH + 16 + rnd() * 8, z: T.cz + Math.sin(a) * r, s: 1.6 + rnd() * 2.2 });
  }

  const group = new THREE.Group();
  const tints = {
    trunk: [0xffffff], leaf: B.id === 'desert' ? [0x8aa64a, 0x9db05a] : [0x4f9a3f, 0x5fae4a, 0x3f8a3a, 0x78b84f, 0x93c24f],
    needle: B.id === 'snow' ? [0x2f6b4c, 0x3a7a58] : [0x2f6b3c, 0x3d7d44, 0x2a5f36], snowcap: [0xffffff], palmtrunk: [0xffffff],
    cactus: [0x4f9a5a, 0x5aa864, 0x468a50], rock: [colorOfHex(B.rock), colorOfHex(B.rock, 0.08), colorOfHex(B.rock, -0.06)],
    blossom: [0xff5f7a, 0xffe14d, 0xffffff, 0xb07aff, 0xff9a3d], grass: B.id === 'snow' ? [0xdfe8ee] : B.id === 'desert' ? [0xc8b46a, 0xa8a050] : [0x5aa64a, 0x6cb552, 0x4c9a40],
    stem: [0xffffff], cap: [0xe0453d, 0xff7ac4, 0x8f6bff, 0xffb13d], crystal: [0x9ad8ff, 0xd29cff, 0xff9ad8], house: [0xffffff], stone: [0xffffff],
  };
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  let n = 0;
  for (const [kind, list] of Object.entries(inst)) {
    const pl = P[kind] || P.rock;
    for (const [geo, role] of pl) {
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: role === 'crystal' ? 0x332255 : 0x000000 });
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((p, k) => {
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.r, 0); dummy.scale.setScalar(p.s);
        dummy.updateMatrix(); im.setMatrixAt(k, dummy.matrix);
        const tl = tints[role] || [0xffffff];
        col.setHex(tl[Math.floor(hash(k * 31 + kind.length) * tl.length)]);
        im.setColorAt(k, col);
      });
      im.castShadow = quality !== 'low' && role !== 'grass' && role !== 'blossom';
      im.receiveShadow = false;
      im.frustumCulled = false;   // three r128 schneidet InstancedMesh nach der Hüllkugel der Grundform am Ursprung weg → Deko verschwand am Bildrand
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      group.add(im); n += list.length;
    }
  }
  // Wolken als eine Geometrie
  const cg = new GB();
  clouds.forEach((c, k) => { for (let j = 0; j < 3; j++) cg.add(lumpy(c.s * (1 - j * 0.2), 0, 0.3, k * 5 + j), m4(c.x + j * c.s * 0.8, c.y + (j % 2) * 0.3, c.z + (j - 1) * 0.4, 1, 0.55, 0.8), 0xffffff, 0.04); });
  const cm = new THREE.Mesh(cg.build(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x666666, transparent: true, opacity: 0.92 }));
  group.add(cm);
  return { group, count: n, update(t) { cm.position.x = Math.sin(t * 0.02) * 6; } };
}
function colorOfHex(h, t = 0) { const c = new THREE.Color(h); if (t) c.offsetHSL(0, 0, t); return c.getHex(); }
void colorOf;
