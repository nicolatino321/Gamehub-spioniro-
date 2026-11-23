/**
 * obstacles.js – Hindernisse und Fahrzeuge je Themenwelt (Low-Poly, Vertexfarben) mit Objekt-Pooling.
 *
 * Modelle: Vorderkante bei z = 0, Länge nach −z (wie die Logik: d0 … d1), Breite = eine Spur.
 * Geometrien werden je (Welt, Art, Länge) einmal gebaut und geteilt; Meshes kommen aus Pools und gehen
 * beim Verlassen des Sichtbereichs zurück. Bewegte Hindernisse (Gegenzug, Rollen, Spurwechsler, Schranke,
 * Schwebeplattform) werden hier animiert – die Kollision rechnet weiter mit der Logik aus sim.js.
 */
import { GB, lumpy } from '../../../minigolf/js/render/gb.js';
import { laneX, LANE_W, VIEW_AHEAD } from '../core/const.js';
import { obsX } from '../core/sim.js';
import { WORLDS } from './worlds.js';

const THREE = globalThis.THREE;
const HW = 0.9;                                     // halbe Modellbreite

function m4(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
// GB.box nimmt Mittelpunkt + Halbmaße; hier praktischer: von/bis
const bx = (g, x0, x1, y0, y1, z0, z1, col, top) => g.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, Math.abs(z1 - z0) / 2, 0, col, top);
const wheel = (g, x, y, z, r, col, w = 0.12) => g.add(new THREE.CylinderGeometry(r, r, w, 9), m4(x, y, z, 1, 1, 1, 0, 0, Math.PI / 2), col);
const post = (g, x, z, y0, y1, r, col, top) => g.cyl(x, z, y0, y1, r, 6, col, top || col);
function stripes(g, x0, x1, y0, y1, z0, z1, n, a, b) {
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) bx(g, x0 + i * w, x0 + (i + 1) * w, y0, y1, z0, z1, i % 2 ? b : a);
}
function windows(g, glow, L, y0, y1, side, col, every = 1.6) {
  for (let z = -0.9; z > -L + 0.9; z -= every) {
    const z0 = z, z1 = z - every * 0.62;
    for (const s of side) {
      const x = s * (HW + 0.005);
      (glow || g).quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], col);
      (glow || g).quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], col);
    }
  }
}

/* ── Wagen-Baukasten (Stadtbahn, Bergbahn, Inselbahn, Magnetbahn, Güterwagen) ───────────── */
function railcar(g, gl, L, o) {
  const top = 3.0, base = o.hover ? 0.55 : 0.35, r = o.round ? 0.18 : 0;
  // Fahrgestell + Räder
  if (!o.hover) {
    bx(g, -HW + 0.15, HW - 0.15, 0.08, base, -L + 0.4, -0.4, 0x3d4250);
    for (const z of [-1.4, -L + 1.4]) for (const s of [-1, 1]) wheel(g, s * 0.72, 0.28, z, 0.28, 0x2b2f38, 0.14), wheel(g, s * 0.72, 0.28, z - 1, 0.28, 0x2b2f38, 0.14);
  } else {
    bx(g, -HW + 0.3, HW - 0.3, 0.12, base, -L + 0.8, -0.8, 0x1c1a3a);
    if (gl) bx(gl, -HW + 0.35, HW - 0.35, 0.06, 0.12, -L + 1, -1, o.glow || 0x2ee6ff);
  }
  // Wagenkasten
  bx(g, -HW, HW, base, top - 0.22 - r, -L, 0, o.body, o.body);
  bx(g, -HW + 0.06, HW - 0.06, top - 0.22 - r, top - r * 0.3, -L + 0.05, -0.05, o.roof, o.roofTop || o.roof);
  if (o.stripe) bx(g, -HW - 0.01, HW + 0.01, base + 0.35, base + 0.55, -L + 0.02, -0.02, o.stripe);
  if (o.open) {
    // offene Seiten (Inselbahn): nur Pfosten + Dach
    for (let z = -0.25; z > -L; z -= 2.2) for (const s of [-1, 1]) post(g, s * 0.82, z, base, top - 0.25, 0.06, o.trim || 0xffffff);
  }
  windows(g, o.winGlow ? gl : null, L, base + 0.85, top - 0.6, [-1, 1], o.win);
  // Stirnseiten
  for (const zf of [0.005, -L - 0.005]) {
    const s = zf > 0 ? 1 : -1;
    const q = (a, b, c, d, col) => (s > 0 ? g.quad(a, b, c, d, col) : g.quad(d, c, b, a, col));
    q([-0.55, base + 0.95, zf], [0.55, base + 0.95, zf], [0.55, top - 0.6, zf], [-0.55, top - 0.6, zf], o.win);
  }
  // Dachaufbauten (betretbar, flach bleiben)
  if (o.roofBox) bx(g, -0.5, 0.5, top - 0.02, top + 0.12, -L * 0.6, -L * 0.4, o.roofBox);
  if (o.snowRoof) bx(g, -HW - 0.04, HW + 0.04, top - 0.08, top + 0.06, -L + 0.1, -0.1, 0xf3f7fb);
}
function cabFront(g, gl, o) {
  // Führerstand-Front (zeigt nach +z zum Spieler, bleibt hinter der Vorderkante z = 0): Scheibe, Scheinwerfer, Anzeige
  g.quad([-0.78, 1.3, 0.012], [0.78, 1.3, 0.012], [0.78, 2.35, 0.012], [-0.78, 2.35, 0.012], o.win);
  bx(g, -HW, HW, 0.35, 0.7, -0.25, 0.0, o.stripe || o.body);
  if (gl) {
    for (const s of [-1, 1]) gl.add(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 8), m4(s * 0.6, 0.95, 0.02, 1, 1, 1, Math.PI / 2), 0xfff6c8);
    bx(gl, -0.55, 0.55, 2.45, 2.65, 0.01, 0.02, o.display || 0xffb13d);
  }
  if (o.plough) { g.quad([-HW, 0.05, 0], [HW, 0.05, 0], [HW, 0.7, -0.55], [-HW, 0.7, -0.55], o.plough); }
}
function steamLoco(g, gl, L) {
  // Dampflok (Wüste): Kessel, Schornstein, Führerhaus, Kuhfänger
  bx(g, -HW + 0.1, HW - 0.1, 0.1, 0.6, -L + 0.3, -0.3, 0x2b2f38);
  for (let z = -1.2; z > -L + 1; z -= 1.6) for (const s of [-1, 1]) wheel(g, s * 0.78, 0.5, z, 0.5, 0xb4683e, 0.12);
  g.add(new THREE.CylinderGeometry(0.85, 0.85, L * 0.5, 10), m4(0, 1.45, -0.65 - L * 0.25, 1, 1, 1, Math.PI / 2), 0x3d2a26);
  for (let k = 0; k < 3; k++) g.add(new THREE.CylinderGeometry(0.88, 0.88, 0.12, 10), m4(0, 1.45, -0.6 - k * L * 0.18, 1, 1, 1, Math.PI / 2), 0xd9a441);
  g.cyl(0, -0.9, 2.2, 3.05, 0.22, 8, 0x2b2f38, 0x1b1d22, 0.32);
  g.add(new THREE.SphereGeometry(0.3, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), m4(0, 2.25, -L * 0.33), 0xd9a441);
  bx(g, -HW, HW, 0.6, 3.0, -L, -L * 0.58, 0x7a2e24, 0x2b2f38);
  bx(g, -HW - 0.05, HW + 0.05, 2.9, 3.05, -L - 0.05, -L * 0.58 + 0.05, 0x2b2f38);
  g.quad([-0.7, 1.7, -L * 0.58 + 0.01], [0.7, 1.7, -L * 0.58 + 0.01], [0.7, 2.5, -L * 0.58 + 0.01], [-0.7, 2.5, -L * 0.58 + 0.01], 0xf3d27a);
  // Kuhfänger
  g.quad([-HW, 0.05, 0], [HW, 0.05, 0], [HW, 0.8, -0.6], [-HW, 0.8, -0.6], 0x9c2e24);
  // Rauchkammer-Front
  g.add(new THREE.CylinderGeometry(0.86, 0.86, 0.1, 10), m4(0, 1.45, -0.62, 1, 1, 1, Math.PI / 2), 0x1b1d22);
  // Oberkante betretbar
  bx(g, -HW, HW, 2.95, 3.0, -L * 0.58, -0.4, 0x3d2a26);
  if (gl) gl.add(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 8), m4(0, 2.0, -0.6, 1, 1, 1, Math.PI / 2), 0xfff0a8);
}

/* ── Modelle je Welt ─────────────────────────────────────────────────────────────── */
const PAL = {
  city: { wagon: { body: 0xd5dde7, roof: 0x7d8796, stripe: 0xd94c3d, win: 0x2f4a62, roofBox: 0x5f6b7a, vars: [0xd5dde7, 0x7fb8e0, 0xe9c25a] }, train: { body: 0xffd23f, roof: 0x7d8796, stripe: 0x2b2152, win: 0x3d5f7a, display: 0xffb13d } },
  tropic: { wagon: { body: 0x3ddc84, roof: 0xffd23f, stripe: 0xff6f91, win: 0x2fb8c8, open: true, trim: 0xfff7ea, roofTop: 0xffe27a }, train: { body: 0xff6f91, roof: 0xffd23f, stripe: 0x2ee6c9, win: 0x2fb8c8, display: 0x2ee6c9 } },
  snow: { wagon: { body: 0xd9473f, roof: 0x8a5d3e, stripe: 0xf3f6fa, win: 0x4a6a8a, snowRoof: true }, train: { body: 0x3fa7ff, roof: 0xf3f6fa, stripe: 0xffffff, win: 0x23384f, plough: 0xffd23f, snowRoof: true } },
  neon: { wagon: { body: 0x2b2756, roof: 0x1c1a3a, stripe: null, win: 0x2ee6ff, winGlow: true, hover: true, glow: 0xff3fd2 }, train: { body: 0x36306a, roof: 0x1c1a3a, win: 0xff3fd2, winGlow: true, hover: true, glow: 0x2ee6ff, display: 0x2ee6ff } },
  desert: { wagon: { body: 0xa8673a, roof: 0x6e4a2e, stripe: 0x6e4a2e, win: 0x3d2a1e, roofBox: 0xd9a441 } },
};

function build(world, skin, L, v) {
  const W = WORLDS[world];
  const g = new GB(), gl = new GB();
  const A = W.accent, A2 = W.accent2;
  switch (skin) {
    case 'low': case 'hurdle': {
      if (world === 'city') { for (const s of [-1, 1]) { post(g, s * 0.78, -0.35, 0, 0.9, 0.05, 0x5a6378); bx(g, s * 0.78 - 0.18, s * 0.78 + 0.18, 0, 0.06, -0.55, -0.15, 0x3d4250); } stripes(g, -HW, HW, 0.58, 0.88, -0.4, -0.3, 6, 0xd94c3d, 0xffffff); if (v % 2) gl.add(new THREE.SphereGeometry(0.07, 6, 4), m4(0.78, 0.96, -0.35), 0xffb13d); }
      else if (world === 'tropic') { g.add(new THREE.CylinderGeometry(0.28, 0.32, 1.8, 7), m4(0, 0.3, -0.35, 1, 1, 1, 0, 0, Math.PI / 2), 0x9c6c40); for (const s of [-1, 1]) g.add(lumpy(0.3, 0, 0.3, 3 + s), m4(s * 0.7, 0.15, -0.35, 1, 0.7, 1), 0x8e8a86); g.add(new THREE.ConeGeometry(0.14, 0.4, 4), m4(0.2, 0.7, -0.35, 1, 1, 0.3, 0, 0, -0.6), 0x5fae4a); }
      else if (world === 'snow') { g.add(lumpy(0.55, 1, 0.12, 7), m4(0, 0.18, -0.35, 1.7, 0.6, 0.65), 0xf3f7fb, 0.03); for (const s of [-1, 1]) post(g, s * 0.75, -0.35, 0, 0.9, 0.05, 0xd9473f, 0xffffff); bx(g, -0.8, 0.8, 0.72, 0.86, -0.4, -0.3, 0x8a5d3e); }
      else if (world === 'neon') { bx(g, -HW, HW, 0, 0.22, -0.55, -0.15, 0x2b2756, 0x36306a); for (const s of [-1, 1]) bx(g, s * 0.82 - 0.08, s * 0.82 + 0.08, 0, 0.92, -0.42, -0.28, 0x36306a); bx(gl, -0.75, 0.75, 0.55, 0.62, -0.37, -0.33, 0xff3fd2); bx(gl, -0.75, 0.75, 0.8, 0.86, -0.37, -0.33, 0xff3fd2); }
      else { bx(g, -HW, HW, 0.55, 0.8, -0.42, -0.28, 0x9c6c40); for (const s of [-1, 1]) post(g, s * 0.75, -0.35, 0, 0.9, 0.07, 0x7a5232); wheel(g, -0.35, 0.32, -0.36, 0.3, 0x6e4a2e, 0.08); }
      break;
    }
    case 'high': case 'bar': {
      const posts = (col) => { for (const s of [-1, 1]) post(g, s * 0.95, -0.3, 0, 3.2, 0.07, col); };
      if (world === 'city') { posts(0x9aa4b2); stripes(g, -HW, HW, 1.05, 1.4, -0.6, 0, 6, 0xd94c3d, 0xffffff); bx(g, -0.85, 0.85, 1.6, 3.05, -0.32, -0.28, 0x2f6fd6); g.tri([-0.3, 2.0, -0.27], [0.3, 2.0, -0.27], [0, 2.6, -0.27], 0xffffff); if (gl) for (const s of [-1, 1]) gl.add(new THREE.SphereGeometry(0.08, 6, 4), m4(s * 0.95, 3.25, -0.3), 0xffb13d); }
      else if (world === 'tropic') { for (const s of [-1, 1]) post(g, s * 0.95, -0.3, 0, 3.2, 0.09, 0xc99a62); bx(g, -1.05, 1.05, 3.0, 3.2, -0.38, -0.22, 0x9c6c40); for (let x = -0.8; x <= 0.81; x += 0.2) g.add(new THREE.ConeGeometry(0.11, 1.95, 4), m4(x, 2.05, -0.3, 1, 1, 0.3, Math.PI), [0x4f9a3f, 0x5fae4a, 0x78b84f][Math.round(x * 5 + 4) % 3]); if (gl) for (const s of [-1, 1]) gl.add(new THREE.OctahedronGeometry(0.1), m4(s * 0.5, 2.9, -0.2), 0xff8f3d); }
      else if (world === 'snow') { for (const s of [-1, 1]) post(g, s * 0.95, -0.3, 0, 3.2, 0.06, 0xd9473f, 0xffffff); bx(g, -0.95, 0.95, 1.6, 3.1, -0.33, -0.27, 0xd9473f); bx(g, -0.9, 0.9, 1.65, 1.95, -0.34, -0.26, 0xffffff); for (let x = -0.8; x <= 0.81; x += 0.16) g.add(new THREE.ConeGeometry(0.05, 0.3 + (Math.round(x * 10) % 3) * 0.12, 4), m4(x, 1.4, -0.3, 1, 1, 1, Math.PI), 0xcfe8ff); }
      else if (world === 'neon') { for (const s of [-1, 1]) bx(g, s * 0.9 - 0.09, s * 0.9 + 0.09, 0, 3.2, -0.38, -0.22, 0x36306a); bx(g, -1, 1, 3.05, 3.25, -0.4, -0.2, 0x36306a); for (let y = 1.15; y < 3.1; y += 0.32) bx(gl, -0.82, 0.82, y, y + 0.05, -0.32, -0.28, y < 1.5 ? 0xffd23f : 0x2ee6ff); }
      else { for (const s of [-1, 1]) post(g, s * 0.95, -0.3, 0, 3.2, 0.1, 0x7a5232); bx(g, -1.05, 1.05, 2.95, 3.2, -0.4, -0.2, 0x6e4a2e); for (let x = -0.7; x <= 0.71; x += 0.35) post(g, x, -0.3, 1.3, 2.95, 0.02, 0xc9a26a); if (gl) gl.add(new THREE.OctahedronGeometry(0.12), m4(0, 2.7, -0.18), 0xffd27a); }
      // Balken zum Drunterrutschen (Unterkante 1,05 m) oder Draufspringen (Oberkante 1,40 m, 0,6 m tief) – passt zur Kollision
      if (world !== 'city') {
        const bc = { tropic: [0x9c6c40, 0xc99a62], snow: [0x8a5d3e, 0xf3f7fb], neon: [0x2b2756, 0x36306a], desert: [0x8a5d36, 0xc48a54] }[world];
        bx(g, -HW, HW, 1.05, 1.4, -0.6, 0, bc[0], bc[1]);
        if (world === 'neon') bx(gl, -HW, HW, 1.4, 1.43, -0.6, 0, 0x2ee6ff);
      }
      break;
    }
    case 'block': {
      if (world === 'city') { bx(g, -HW, HW, 0, 1.15, -1.9, 0, 0xff8f3d, 0xffffff); stripes(g, -HW - 0.01, HW + 0.01, 0.55, 0.8, -1.91, 0.01, 6, 0xffffff, 0xff8f3d); bx(g, -0.8, 0.8, 1.15, 2.4, -1.75, -0.15, 0xd8d3ca, 0xc9c2b8); g.add(new THREE.ConeGeometry(0.22, 0.55, 6), m4(0.4, 2.65, -0.9), 0xff8f3d); if (gl) gl.add(new THREE.SphereGeometry(0.11, 6, 4), m4(-0.45, 2.52, -0.9), 0xffb13d); }
      else if (world === 'tropic') { for (let k = 0; k < 3; k++) bx(g, -0.86 + (k === 2 ? 0.3 : 0), 0.86 - (k === 2 ? 0.3 : 0), k * 0.8, k * 0.8 + 0.78, -1.85, -0.05, k % 2 ? 0xc99a62 : 0xb88a56, 0xd8ad78); for (let k = 0; k < 3; k++) g.add(new THREE.IcosahedronGeometry(0.15, 0), m4(-0.4 + k * 0.4, 2.4, -0.9), [0xffd23f, 0xff8f3d, 0x7cd44a][k]); }
      else if (world === 'snow') { g.add(lumpy(0.7, 1, 0.06, 2), m4(0, 0.6, -0.95), 0xf8fbff); g.add(lumpy(0.52, 1, 0.06, 4), m4(0, 1.55, -0.95), 0xf8fbff); g.add(lumpy(0.36, 1, 0.06, 6), m4(0, 2.15, -0.95), 0xf8fbff); g.cyl(0, -0.95, 2.4, 2.62, 0.22, 7, 0x2b2b33, 0x2b2b33); g.add(new THREE.ConeGeometry(0.06, 0.32, 5), m4(0, 2.15, -0.5, 1, 1, 1, -Math.PI / 2), 0xff8a2a); for (const s of [-1, 1]) g.add(new THREE.OctahedronGeometry(0.04), m4(s * 0.12, 2.25, -0.62), 0x1b1730); bx(g, -0.35, 0.35, 1.85, 1.95, -1.3, -0.6, 0xd9473f); }
      else if (world === 'neon') { bx(g, -0.85, 0.85, 0.05, 2.4, -1.85, -0.05, 0x221f44, 0x2b2756); for (const y of [0.05, 2.35]) for (const s of [-1, 1]) bx(gl, s * 0.85 - 0.04, s * 0.85 + 0.04, y, y + 0.05, -1.86, -0.04, v % 2 ? 0xff3fd2 : 0x2ee6ff); for (const s of [-1, 1]) bx(gl, s * 0.85 - 0.03, s * 0.85 + 0.03, 0.05, 2.4, -0.07, -0.03, v % 2 ? 0xff3fd2 : 0x2ee6ff); bx(gl, -0.4, 0.4, 1.0, 1.4, -0.04, -0.03, 0xffd23f); }
      else { for (let k = 0; k < 2; k++) g.add(new THREE.CylinderGeometry(0.45, 0.45, 1.15, 9), m4(k ? 0.35 : -0.35, 0.58 + k * 1.15 * (v % 2), -0.95 - k * 0.2), 0x8a5d36); bx(g, -0.85, 0.85, 0, 1.2, -1.85, -1.0, 0xa8673a, 0xc48a54); g.cyl(0.5, -0.4, 0, 2.4, 0.16, 7, 0x5aa864, 0x6cb552); g.cyl(0.66, -0.4, 1.0, 1.7, 0.09, 6, 0x5aa864, 0x6cb552); }
      break;
    }
    case 'car': case 'shiftcar': {
      const body = world === 'city' ? (skin === 'shiftcar' ? 0x3fa7ff : [0xffd23f, 0xd94c3d, 0x3ddc84][v % 3]) : world === 'tropic' ? [0xff6f91, 0x2ee6c9, 0xffd23f][v % 3] : world === 'snow' ? 0xff8f3d : world === 'neon' ? 0x36306a : 0xb4683e;
      if (world === 'neon') {
        bx(g, -0.85, 0.85, 0.45, 1.5, -3.7, -0.1, body, 0x2b2756); bx(g, -0.7, 0.7, 1.5, 2.2, -2.6, -0.8, 0x221f44); g.quad([-0.65, 1.55, -0.79], [0.65, 1.55, -0.79], [0.65, 2.1, -0.79], [-0.65, 2.1, -0.79], 0x2ee6ff);
        bx(gl, -0.8, 0.8, 0.3, 0.4, -3.6, -0.2, 0xff3fd2); for (const s of [-1, 1]) bx(gl, s * 0.6 - 0.15, s * 0.6 + 0.15, 0.85, 1.0, 0, 0.01, 0xfff6c8);
      } else if (world === 'snow') {
        // Pistenraupe
        bx(g, -0.9, 0.9, 0.1, 0.55, -3.7, -0.2, 0x2b2f38); for (const s of [-1, 1]) for (let z = -0.5; z > -3.6; z -= 0.6) wheel(g, s * 0.75, 0.3, z, 0.25, 0x3d4250, 0.3);
        bx(g, -0.85, 0.85, 0.55, 1.4, -3.6, -0.5, body, body); bx(g, -0.75, 0.75, 1.4, 2.2, -2.8, -0.9, body, 0xf3f7fb); g.quad([-0.7, 1.45, -0.89], [0.7, 1.45, -0.89], [0.7, 2.1, -0.89], [-0.7, 2.1, -0.89], 0x23384f);
        g.quad([-HW, 0.1, 0.25], [HW, 0.1, 0.25], [HW, 0.9, -0.2], [-HW, 0.9, -0.2], 0xffd23f);
        for (const s of [-1, 1]) bx(gl, s * 0.5 - 0.12, s * 0.5 + 0.12, 2.12, 2.22, -0.9, -0.88, 0xfff6c8);
      } else {
        // Lieferwagen / Kiosk / Pickup
        bx(g, -0.85, 0.85, 0.35, 1.25, -3.7, -0.1, body, body);
        bx(g, -0.82, 0.82, 1.25, 2.2, -3.6, world === 'desert' ? -2.2 : -1.1, world === 'tropic' ? 0xfff7ea : body, world === 'tropic' ? 0xff6f91 : 0xe9ecf2);
        if (world !== 'desert') g.quad([-0.75, 1.3, -1.09], [0.75, 1.3, -1.09], [0.75, 2.05, -1.09], [-0.75, 2.05, -1.09], 0x3d5f7a);
        else { bx(g, -0.8, 0.8, 1.25, 1.95, -1.9, -1.0, body, body); g.quad([-0.7, 1.3, -0.99], [0.7, 1.3, -0.99], [0.7, 1.85, -0.99], [-0.7, 1.85, -0.99], 0x3d2a1e); }
        g.quad([-0.7, 0.75, -0.09], [0.7, 0.75, -0.09], [0.7, 1.15, -0.09], [-0.7, 1.15, -0.09], 0x3d5f7a);
        for (const z of [-0.75, -3.0]) for (const s of [-1, 1]) wheel(g, s * 0.82, 0.32, z, 0.32, 0x2b2f38, 0.16);
        if (gl) for (const s of [-1, 1]) bx(gl, s * 0.62 - 0.13, s * 0.62 + 0.13, 0.55, 0.7, -0.09, -0.08, 0xfff6c8);
        if (world === 'city' && skin === 'shiftcar') bx(g, -0.8, 0.8, 0.8, 1.0, -3.71, -0.09, 0xffffff);
        if (world === 'tropic') stripes(g, -0.86, 0.86, 2.2, 2.4, -3.65, -1.05, 6, 0xff6f91, 0xffffff);
      }
      if (gl && skin === 'shiftcar') for (const s of [-1, 1]) bx(gl, s * 0.86 - 0.02, s * 0.86 + 0.02, 0.6, 0.8, -0.4, -0.2, 0xffb13d);
      break;
    }
    case 'wagon': case 'train': {
      if (world === 'desert' && skin === 'train') { steamLoco(g, gl, L); break; }
      const pal = (PAL[world] || PAL.city)[skin] || PAL[world].wagon;
      const o = { ...pal };
      if (skin === 'wagon' && pal.vars) o.body = pal.vars[v % pal.vars.length];
      else if (skin === 'wagon' && v % 3 === 1 && world !== 'neon') { o.body = mixHex(o.body, A, 0.5); }
      railcar(g, gl, L, o);
      if (skin === 'train') cabFront(g, gl, o);
      if (world === 'desert') { bx(g, -HW - 0.02, HW + 0.02, 1.0, 1.1, -L + 0.2, -0.2, 0x3d2a1e); for (let z = -0.6; z > -L + 0.5; z -= 1.8) bx(g, -HW - 0.03, HW + 0.03, 0.4, 2.7, z - 0.08, z, 0x6e4a2e); }
      break;
    }
    case 'ramp': case 'pramp': {
      const len = 7.5, h = 3.0;
      const top = world === 'neon' ? 0x2b2756 : world === 'tropic' ? 0xc99a62 : world === 'snow' ? 0xbfd0e0 : world === 'desert' ? 0x9c6c40 : 0x9aa4b2;
      const side = world === 'neon' ? 0x1c1a3a : world === 'tropic' ? 0x9c6c40 : world === 'snow' ? 0x8a9cb2 : world === 'desert' ? 0x6e4a2e : 0x6b7484;
      // Fläche von z = 0 (unten, Spielerseite) bis z = −len (oben)
      for (let k = 0; k < 10; k++) {
        const z0 = -k * len / 10, z1 = -(k + 1) * len / 10, y0 = h * k / 10, y1 = h * (k + 1) / 10;
        g.quad([-HW, y0, z0], [HW, y0, z0], [HW, y1, z1], [-HW, y1, z1], k % 2 ? top : mixHex(top, 0xffffff, 0.08));
        g.quad([-HW, 0, z0], [-HW, y0, z0], [-HW, y1, z1], [-HW, 0, z1], side);
        g.quad([HW, 0, z1], [HW, y1, z1], [HW, y0, z0], [HW, 0, z0], side);
      }
      // Warnkanten
      if (world === 'neon') { bx(gl, -HW, -HW + 0.06, 0, 0.03, -len, 0, 0x2ee6ff); for (let k = 0; k < 10; k++) { const z = -k * 0.75 - 0.2; bx(gl, -HW - 0.01, -HW + 0.05, h * (k * 0.75 + 0.2) / len - 0.02, h * (k * 0.75 + 0.2) / len + 0.04, z - 0.1, z, 0x2ee6ff); bx(gl, HW - 0.05, HW + 0.01, h * (k * 0.75 + 0.2) / len - 0.02, h * (k * 0.75 + 0.2) / len + 0.04, z - 0.1, z, 0xff3fd2); } }
      else stripes(g, -HW, HW, 0, 0.06, -0.12, 0.08, 6, 0xffd23f, 0x2b2152);
      break;
    }
    case 'platform': {
      const len = L, y0 = 2.3, y1 = 3.0;
      const top = world === 'neon' ? 0x2b2756 : world === 'tropic' ? 0xc99a62 : world === 'snow' ? 0xdbe6f1 : world === 'desert' ? 0x9c6c40 : 0x9aa4b2;
      const side = world === 'neon' ? 0x1c1a3a : world === 'tropic' ? 0x8a5d36 : world === 'snow' ? 0x9fb8cc : world === 'desert' ? 0x6e4a2e : 0x6b7484;
      bx(g, -HW, HW, y0, y1, -len, 0, side, top);
      if (world === 'neon') { for (const s of [-1, 1]) bx(gl, s * HW - 0.03, s * HW + 0.03, y1 - 0.03, y1 + 0.02, -len, 0, s < 0 ? 0x2ee6ff : 0xff3fd2); for (let z = -2; z > -len + 1; z -= 4) gl.add(new THREE.CylinderGeometry(0.25, 0.05, 0.4, 6), m4(0, y0 - 0.2, z, 1, 1, 1, Math.PI), 0x7c4fe0); }
      else {
        for (let z = -1; z > -len + 0.5; z -= 3.5) for (const s of [-1, 1]) post(g, s * 0.75, z, -3.2, y0, world === 'tropic' ? 0.12 : 0.09, world === 'snow' ? 0x8a9cb2 : 0x7a5232);
        for (let z = 0; z > -len; z -= 0.5) bx(g, -HW - 0.01, HW + 0.01, y1 - 0.02, y1 + 0.005, z - 0.22, z - 0.2, side);
        for (const s of [-1, 1]) { bx(g, s * (HW - 0.04) - 0.03, s * (HW - 0.04) + 0.03, y1, y1 + 0.55, -len, 0, side); }
      }
      break;
    }
    case 'roller': {
      if (world === 'desert') { const gg = lumpy(0.48, 1, 0.3, 9); g.add(gg, m4(0, 0, 0), (i) => [0xc9a26a, 0xa8834e, 0xd8b47a][i % 3]); gg.dispose(); }
      else if (world === 'snow') g.add(lumpy(0.48, 1, 0.1, 4), m4(0, 0, 0), 0xf6f9fc, 0.04);
      else if (world === 'neon') { g.add(new THREE.IcosahedronGeometry(0.45, 1), m4(0, 0, 0), 0x2b2756); gl.add(new THREE.TorusGeometry(0.47, 0.04, 4, 16), m4(0, 0, 0), 0xff3fd2); gl.add(new THREE.TorusGeometry(0.47, 0.04, 4, 16), m4(0, 0, 0, 1, 1, 1, Math.PI / 2), 0x2ee6ff); }
      else if (world === 'tropic') { g.add(new THREE.CylinderGeometry(0.46, 0.46, 1.7, 9), m4(0, 0, 0, 1, 1, 1, 0, 0, Math.PI / 2), (i) => (i % 4 < 2 ? 0x9c6c40 : 0x8a5d36)); }
      else { g.add(new THREE.CylinderGeometry(0.46, 0.46, 1.5, 10), m4(0, 0, 0, 1, 1, 1, 0, 0, Math.PI / 2), 0x8a5d36); g.add(new THREE.CylinderGeometry(0.3, 0.3, 1.52, 10), m4(0, 0, 0, 1, 1, 1, 0, 0, Math.PI / 2), 0xd94c3d); }
      break;
    }
    case 'gate': {
      // ganze Breite (alle drei Spuren), Mitte = mittlere Spur; Arme drehen an den Pfosten (Animation in update)
      for (const s of [-1, 1]) { post(g, s * 3.55, -0.3, 0, 1.5, 0.12, 0xe9ecf2); bx(g, s * 3.55 - 0.3, s * 3.55 + 0.3, 0, 0.12, -0.6, 0, 0x5a6378); g.add(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 10), m4(s * 3.55, 2.0, -0.18, 1, 1, 1, Math.PI / 2), 0xffffff); }
      if (gl) for (const s of [-1, 1]) for (const k of [-1, 1]) gl.add(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8), m4(s * 3.55 + k * 0.12, 2.0, -0.14, 1, 1, 1, Math.PI / 2), 0xff4d5e);
      break;
    }
  }
  return { lit: g.count ? g.build() : null, glow: gl.count ? gl.build() : null };
}
function gateArm(world) {
  // Schrankenarm mit Gitterbehang, Drehpunkt bei x = 0, reicht 3.45 m zur Mitte (+x)
  const g = new GB(), gl = new GB();
  const a = world === 'neon' ? 0x36306a : 0xd94c3d, b = world === 'neon' ? 0x2b2756 : 0xffffff;
  stripes(g, 0, 3.45, -0.12, 0.12, -0.36, -0.24, 8, a, b);
  for (let x = 0.35; x < 3.45; x += 0.34) { const h = 1.45; if (world === 'neon') bx(gl, x - 0.02, x + 0.02, 0.12, h, -0.31, -0.29, 0xff3fd2); else bx(g, x - 0.02, x + 0.02, 0.12, h, -0.32, -0.28, 0xe9ecf2); }
  bx(world === 'neon' ? gl : g, 0.2, 3.45, 1.45, 1.55, -0.33, -0.27, world === 'neon' ? 0x2ee6ff : 0xd94c3d);
  return { lit: g.build(), glow: gl.count ? gl.build() : null };
}
function mixHex(a, b, t) { return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex(); }

/* ── Pool & Steuerung ───────────────────────────────────────────────────────────── */
export function createObstacles(root, gen, quality, onBreak) {
  const litMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const cache = new Map(), pools = new Map(), active = new Map();
  const shadows = quality !== 'low';
  const origin = { o: 0 };

  function geom(world, skin, L, v) {
    const key = world + ':' + skin + ':' + (L || 0) + ':' + (skin === 'car' || skin === 'low' || skin === 'block' || skin === 'wagon' ? v % 3 : 0);
    let c = cache.get(key);
    if (!c) { c = build(world, skin, L, v); cache.set(key, c); }
    return [key, c];
  }
  function make(key, c, world, skin) {
    const grp = new THREE.Group();
    if (c.lit) { const m = new THREE.Mesh(c.lit, litMat); m.castShadow = shadows; m.receiveShadow = false; grp.add(m); }
    if (c.glow) grp.add(new THREE.Mesh(c.glow, glowMat));
    if (skin === 'gate') {
      const arm = gateArmGeo(world);
      for (const s of [-1, 1]) {
        const pivot = new THREE.Group(); pivot.position.set(s * 3.55, 1.25, 0);
        if (arm.lit) { const m = new THREE.Mesh(arm.lit, litMat); m.castShadow = shadows; m.scale.x = -s; pivot.add(m); }
        if (arm.glow) { const m = new THREE.Mesh(arm.glow, glowMat); m.scale.x = -s; pivot.add(m); }
        pivot.userData.side = s;
        grp.add(pivot);
      }
      grp.userData.arms = grp.children.filter(c2 => c2.userData.side);
    }
    grp.userData.key = key;
    return grp;
  }
  const armCache = {};
  function gateArmGeo(world) { return armCache[world] || (armCache[world] = gateArm(world)); }

  function acquire(o) {
    const world = gen.worldAt(o.d0 + 0.1).id;
    if (o.skin === 'gate' && !o.gateLead) return null;
    if (o.kind === 'gap') return null;
    const [key, c] = geom(world, o.skin, o.L ? o.L : o.skin === 'platform' ? Math.round((o.d1 - o.d0) * 2) / 2 : 0, o.v || 0);
    if (!c.lit && !c.glow && o.skin !== 'gate') return null;
    const pool = pools.get(key);
    const g = pool && pool.length ? pool.pop() : make(key, c, world, o.skin);
    g.visible = true;
    root.add(g);
    return g;
  }
  function release(id) {
    const a = active.get(id);
    if (!a) return;
    if (a.g) {
      root.remove(a.g);
      const k = a.g.userData.key;
      if (!pools.has(k)) pools.set(k, []);
      pools.get(k).push(a.g);
    }
    active.delete(id);
  }

  return {
    origin,
    update(p, t) {
      const seen = new Set();
      for (const o of gen.obs) {
        if (o.d0 > p + VIEW_AHEAD + 40) break;
        // sichtbare Vorderkante (Gegenverkehr bewegt sich)
        const front = o.k ? o.d0 + o.k * (o.d0 - p) : o.d0;
        const back = o.k ? front + o.L : o.d1;
        if (front > p + VIEW_AHEAD || back < p - 16) continue;
        if (o.broken) { if (active.has(o.id)) { const a = active.get(o.id); if (a.g && onBreak) onBreak(o, a.g); release(o.id); } continue; }
        seen.add(o.id);
        let a = active.get(o.id);
        if (!a) { a = { g: acquire(o), o }; active.set(o.id, a); }
        const g = a.g;
        if (!g) continue;
        const x = o.skin === 'gate' ? 0 : obsX(o, p);
        let y = 0, rx = 0, ry = 0;
        if (o.skin === 'roller') { y = 0.48; rx = (front - o.d0) / 0.48; }
        if (o.skin === 'platform' || (o.skin === 'wagon' && gen.worldAt(o.d0).id === 'neon')) y = Math.sin(t * 2.2 + o.id) * 0.05;
        if (o.shift) { const dx = obsX(o, p + 1) - x; ry = Math.atan2(dx, 1) * 0.6; }
        g.position.set(x, y, -(front - origin.o));
        g.rotation.set(rx, ry, 0);
        if (o.skin === 'gate' && g.userData.arms) {
          // Schranke senkt sich zwischen 80 und 45 m vor dem Spieler
          const k = Math.max(0, Math.min(1, (p - (o.d0 - 80)) / 35));
          const ang = (1 - k * k * (3 - 2 * k)) * Math.PI / 2 * 0.98;
          for (const arm of g.userData.arms) arm.rotation.z = arm.userData.side < 0 ? ang : -ang;
          if (g.children[1]) g.children[1].visible = Math.sin(t * 9) > 0;      // Warnlichter blinken
        }
      }
      for (const id of [...active.keys()]) if (!seen.has(id)) release(id);
    },
    rebase(dz) { origin.o += dz; },
    clear() { for (const id of [...active.keys()]) release(id); },
    setGen(g) { this.clear(); gen = g; },
    get count() { return active.size; },
    dispose() {
      this.clear();
      for (const [, c] of cache) { if (c.lit) c.lit.dispose(); if (c.glow) c.glow.dispose(); }
      for (const k in armCache) { armCache[k].lit.dispose(); if (armCache[k].glow) armCache[k].glow.dispose(); }
      litMat.dispose(); glowMat.dispose();
    },
  };
}
export { LANE_W, laneX };
