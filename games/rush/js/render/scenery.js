/**
 * scenery.js – Kulisse neben der Strecke, ferne Silhouetten, belebte Details und Wetterpartikel.
 *
 * Kulisse: je Welt eine Handvoll Bauteile als InstancedMesh (eine Zeichnung je Bauteil). Alle 6 m und
 * je Seite entscheidet ein fester Hash, was dort steht → beim Wiederkommen derselben Distanz dasselbe Bild.
 * Instanzen werden beim Verlassen des Sichtbereichs freigegeben und weiterverwendet (kein Wachstum).
 * Silhouetten, Himmel-Details und Partikel liegen im Szenenraum um den Spieler (nicht in der Welt).
 */
import { GB, lumpy, hash } from '../../../minigolf/js/render/gb.js';
import { heightAt, blendAt, h2 } from './track.js';
import { WORLDS } from './worlds.js';
import { VIEW_AHEAD } from '../core/const.js';

const THREE = globalThis.THREE;
const ROW = 6;
const W = 0xffffff;
function m4(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
const mk = fn => { const g = new GB(); fn(g); return g.build(); };
/** Fenster als eine Fläche (2 Dreiecke) auf einer Fassade; n = Außenrichtung ('x+','x-','z+','z-'). */
function win(g, x, y, z, w, h, n, col) {
  const a = w / 2, b = h / 2;
  // 3 cm vor die Fassade (gegen Flimmern/Z-Fighting in der Ferne)
  const o = 0.03;
  if (n === 'z+') z += o; else if (n === 'z-') z -= o; else if (n === 'x+') x += o; else x -= o;
  if (n === 'z+') g.quad([x - a, y - b, z], [x + a, y - b, z], [x + a, y + b, z], [x - a, y + b, z], col);
  else if (n === 'z-') g.quad([x + a, y - b, z], [x - a, y - b, z], [x - a, y + b, z], [x + a, y + b, z], col);
  else if (n === 'x+') g.quad([x, y - b, z + a], [x, y - b, z - a], [x, y + b, z - a], [x, y + b, z + a], col);
  else g.quad([x, y - b, z - a], [x, y - b, z + a], [x, y + b, z + a], [x, y + b, z - a], col);
}

/* ── Bauteile: kind → [[Geometrie, Rolle], …]; Rolle bestimmt die Tönung je Instanz ───────────── */
function buildParts() {
  const P = {};
  // Stadt
  P.house = [
    [mk(g => { g.box(0, 2.2, 0, 2.6, 2.2, 2.2, 0, W, W); for (let y = 0; y < 2; y++) for (let x = -1; x <= 1; x++) { win(g, x * 1.4, 1.2 + y * 1.9, 2.21, 0.72, 1.0, 'z+', 0x3d5f7a); win(g, x * 1.4, 1.2 + y * 1.9, -2.21, 0.72, 1.0, 'z-', 0x3d5f7a); } win(g, 0, 0.7, 2.22, 0.9, 1.4, 'z+', 0x6b4a2e); }), 'wall'],
    [mk(g => { g.quad([-2.8, 4.4, -2.4], [2.8, 4.4, -2.4], [2.8, 6.2, 0], [-2.8, 6.2, 0], W); g.quad([2.8, 4.4, 2.4], [-2.8, 4.4, 2.4], [-2.8, 6.2, 0], [2.8, 6.2, 0], W); g.tri([-2.6, 4.4, -2.2], [-2.6, 6.1, 0], [-2.6, 4.4, 2.2], 0xe9dcc2); g.tri([2.6, 4.4, -2.2], [2.6, 4.4, 2.2], [2.6, 6.1, 0], 0xe9dcc2); g.box(1.4, 6, 0.8, 0.25, 0.7, 0.25, 0, 0x8e5a46); }), 'roof'],
  ];
  P.tower = [
    [mk(g => { g.box(0, 7, 0, 3, 7, 3, 0, W, 0xc9c2b8); for (let y = 0; y < 6; y++) for (let x = -1; x <= 1; x++) for (const s of [-1, 1]) { win(g, x * 1.7, 1.6 + y * 2.1, s * 3.01, 0.9, 1.2, s > 0 ? 'z+' : 'z-', 0x3d5f7a); win(g, s * 3.01, 1.6 + y * 2.1, x * 1.7, 0.9, 1.2, s > 0 ? 'x+' : 'x-', 0x3d5f7a); } g.box(0, 14.4, 0, 1, 0.4, 1, 0, 0x9aa4b2); g.cyl(0.5, 0.5, 14.8, 17, 0.05, 4, 0x9aa4b2, 0x9aa4b2); }), 'wall'],
  ];
  P.tree = [
    [mk(g => g.cyl(0, 0, 0, 1.6, 0.18, 6, 0x7a5232, null, 0.13)), 'trunk'],
    [mk(g => { g.add(lumpy(1.3, 0, 0.35, 3), m4(0, 2.3, 0, 1, 0.95, 1), W, 0.12); g.add(lumpy(0.9, 0, 0.35, 7), m4(0.55, 3.0, 0.2), W, 0.12); }), 'leaf'],
  ];
  P.lamp = [
    [mk(g => { g.cyl(0, 0, 0, 4.2, 0.07, 6, 0x5a6378, 0x5a6378, 0.05); g.box(-0.45, 4.15, 0, 0.5, 0.05, 0.08, 0, 0x5a6378); }), 'metal'],
    [mk(g => g.box(-0.85, 4.05, 0, 0.18, 0.07, 0.12, 0, 0xfff2c8)), 'glow'],
  ];
  P.bush = [[mk(g => { g.add(lumpy(0.6, 0, 0.35, 5), m4(0, 0.35, 0, 1, 0.75, 1), W, 0.12); g.add(lumpy(0.45, 0, 0.35, 9), m4(0.5, 0.28, 0.1, 1, 0.75, 1), W, 0.12); }), 'leaf']];
  P.billboard = [
    [mk(g => { for (const s of [-1, 1]) g.cyl(s * 1.6, 0, 0, 3.2, 0.1, 5, 0x5a6378, 0x5a6378); }), 'metal'],
    [mk(g => { g.box(0, 4.2, 0, 2.4, 1.1, 0.1, 0, W); }), 'board'],
  ];
  // Tropen
  P.palm = [
    [mk(g => { for (let k = 0; k < 5; k++) g.cyl(0.12 * k, 0, k * 0.9, k * 0.9 + 0.95, 0.17 - k * 0.018, 6, k % 2 ? 0x9a7650 : 0xae8a5e, null, 0.155 - k * 0.018); }), 'trunk'],
    [mk(g => { for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2; const geo = new THREE.ConeGeometry(0.28, 2.2, 4); geo.translate(0, 1.1, 0); const m = new THREE.Matrix4().makeTranslation(0.6, 4.6, 0).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(-1.25 + (k % 2) * 0.25)).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)); g.add(geo, m, W, 0.1); geo.dispose(); } g.add(new THREE.IcosahedronGeometry(0.22, 0), m4(0.45, 4.45, 0.1), 0x6b4a2e); }), 'leaf'],
  ];
  P.hut = [
    [mk(g => { for (const x of [-1.2, 1.2]) for (const z of [-1, 1]) g.cyl(x, z, -1, 1.2, 0.1, 5, 0x8a5d36, 0x8a5d36); g.box(0, 1.25, 0, 1.5, 0.1, 1.3, 0, 0xc99a62); g.box(0, 2.0, 0, 1.2, 0.75, 1.0, 0, W, W); g.box(0, 1.9, 1.01, 0.3, 0.55, 0.02, 0, 0x6b4a2e); }), 'wall'],
    [mk(g => { g.add(new THREE.ConeGeometry(1.9, 1.5, 4), m4(0, 3.4, 0, 1, 1, 1, 0, Math.PI / 4), 0xd8b47a, 0.08); }), 'thatch'],
  ];
  P.rock = [[mk(g => g.add(lumpy(0.9, 0, 0.45, 11), m4(0, 0.3, 0, 1.3, 0.75, 1), W, 0.12)), 'rock']];
  P.parasol = [
    [mk(g => g.cyl(0, 0, 0, 2.2, 0.04, 4, 0xffffff, 0xffffff)), 'metal'],
    [mk(g => { for (let k = 0; k < 8; k++) { const a0 = k / 8 * Math.PI * 2, a1 = (k + 1) / 8 * Math.PI * 2; g.tri([0, 2.5, 0], [Math.cos(a1) * 1.3, 1.95, Math.sin(a1) * 1.3], [Math.cos(a0) * 1.3, 1.95, Math.sin(a0) * 1.3], k % 2 ? W : 0xffffff); } }), 'board'],
  ];
  // Schnee
  P.pine = [
    [mk(g => g.cyl(0, 0, 0, 1.0, 0.16, 5, 0x6b4a2e, null, 0.12)), 'trunk'],
    [mk(g => { g.add(new THREE.ConeGeometry(1.3, 2.0, 7), m4(0, 1.7, 0), W, 0.08); g.add(new THREE.ConeGeometry(0.95, 1.7, 7), m4(0, 2.7, 0, 1, 1, 1, 0, 0.4), W, 0.08); g.add(new THREE.ConeGeometry(0.6, 1.3, 7), m4(0, 3.6, 0, 1, 1, 1, 0, 0.8), W, 0.08); }), 'needle'],
    [mk(g => { g.add(new THREE.ConeGeometry(0.66, 0.75, 7), m4(0, 4.0, 0, 1, 1, 1, 0, 0.8), 0xf6f9fc); g.add(new THREE.ConeGeometry(1.0, 0.5, 7), m4(0, 2.4, 0, 1, 1, 1, 0, 0.4), 0xf6f9fc); }), 'snow'],
  ];
  P.chalet = [
    [mk(g => { g.box(0, 1.5, 0, 2.2, 1.5, 1.8, 0, W, W); for (const x of [-1.1, 1.1]) g.box(x, 1.6, 1.81, 0.4, 0.45, 0.02, 0, 0xffd27a); g.box(0, 0.75, 1.81, 0.4, 0.75, 0.02, 0, 0x4a3020); g.box(0, 2.8, 1.95, 2.0, 0.08, 0.3, 0, 0x6b4a2e); }), 'wood'],
    [mk(g => { g.quad([-2.7, 3.0, -2.2], [2.7, 3.0, -2.2], [2.7, 4.6, 0], [-2.7, 4.6, 0], W); g.quad([2.7, 3.0, 2.2], [-2.7, 3.0, 2.2], [-2.7, 4.6, 0], [2.7, 4.6, 0], W); g.tri([-2.2, 3.0, -1.8], [-2.2, 4.5, 0], [-2.2, 3.0, 1.8], 0x8a5d3e); g.tri([2.2, 3.0, -1.8], [2.2, 3.0, 1.8], [2.2, 4.5, 0], 0x8a5d3e); }), 'snow'],
  ];
  P.snowrock = [[mk(g => { g.add(lumpy(1.1, 0, 0.45, 13), m4(0, 0.35, 0, 1.3, 0.8, 1), 0x8c96a4, 0.1); g.add(lumpy(0.9, 0, 0.3, 14), m4(0, 0.75, 0, 1.25, 0.35, 0.95), 0xf3f7fb, 0.03); }), 'rock']];
  // Neon
  P.ntower = [
    [mk(g => { g.box(0, 10, 0, 3, 10, 3, 0, W, 0x2b2756); g.box(0, 20.6, 0, 2, 0.6, 2, 0, W); }), 'wall'],
    [mk(g => { for (let y = 1.5; y < 19; y += 2.2) for (const s of [-1, 1]) { win(g, 0, y, s * 3.02, 4.8, 0.24, s > 0 ? 'z+' : 'z-', W); win(g, s * 3.02, y, 0, 4.8, 0.24, s > 0 ? 'x+' : 'x-', W); } g.box(0, 21.4, 0, 0.1, 0.3, 0.1, 0, W); }), 'glow'],
  ];
  P.holo = [
    [mk(g => { g.cyl(0, 0, 0, 3.0, 0.12, 6, 0x2b2756, 0x2b2756); }), 'metal'],
    [mk(g => { g.box(0, 4.3, 0, 1.8, 1.2, 0.04, 0, W); }), 'glow'],
  ];
  P.npole = [
    [mk(g => { g.cyl(0, 0, 0, 3.6, 0.08, 6, 0x36306a, 0x36306a); }), 'metal'],
    [mk(g => { g.box(0, 3.75, 0, 0.12, 0.18, 0.12, 0, W); g.box(0, 2.0, 0.09, 0.03, 1.5, 0.02, 0, W); }), 'glow'],
  ];
  P.ncube = [
    [mk(g => { g.box(0, 1.2, 0, 1.2, 1.2, 1.2, 0, W, W); }), 'wall'],
    [mk(g => { for (const y of [0.02, 2.38]) for (const s of [-1, 1]) { g.box(s * 1.2, y, 0, 0.03, 0.03, 1.21, 0, W); g.box(0, y, s * 1.2, 1.21, 0.03, 0.03, 0, W); } }), 'glow'],
  ];
  // Wüste
  P.cactus = [[mk(g => { g.cyl(0, 0, 0, 2.6, 0.3, 7, W, W, 0.26); g.cyl(0.32, 0, 0.9, 1.25, 0.15, 6, W, null); g.cyl(0.56, 0, 1.0, 2.0, 0.14, 6, W, W, 0.12); g.cyl(-0.3, 0, 1.3, 1.6, 0.13, 6, W, null); g.cyl(-0.52, 0, 1.35, 2.15, 0.12, 6, W, W, 0.1); }), 'cactus']];
  P.mesa = [[mk(g => { g.cyl(0, 0, 0, 7, 5.5, 7, W, W, 4.2); g.cyl(0, 0, 7, 7.3, 4.2, 7, W, W, 3.9); }), 'rock']];
  P.windmill = [
    [mk(g => { for (const s of [-1, 1]) for (const t of [-1, 1]) g.add(new THREE.CylinderGeometry(0.06, 0.06, 6.2, 4), m4(s * 0.5, 3, t * 0.5, 1, 1, 1, t * 0.08, 0, s * -0.08), 0x8a5d36); g.box(0, 6.2, 0, 0.3, 0.3, 0.3, 0, 0x6e4a2e); }), 'wood'],
    [mk(g => { for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; g.quad([0, 6.2, 0.35], [Math.cos(a) * 1.5, 6.2 + Math.sin(a) * 1.5, 0.35], [Math.cos(a + 0.3) * 1.5, 6.2 + Math.sin(a + 0.3) * 1.5, 0.35], [0, 6.2, 0.35], 0xd8c08a); } g.quad([0, 6.2, 0.2], [-1.4, 6.0, 0.2], [-1.4, 6.6, 0.2], [0, 6.2, 0.2], 0xd94c3d); }), 'wood'],
  ];
  P.barrel = [[mk(g => { g.add(new THREE.CylinderGeometry(0.4, 0.4, 1.0, 8), m4(0, 0.5, 0), 0x8a5d36); g.add(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 8), m4(0, 0.25, 0), 0x3d2a1e); g.add(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 8), m4(0, 0.75, 0), 0x3d2a1e); }), 'wood']];
  P.deadtree = [[mk(g => { g.cyl(0, 0, 0, 2.2, 0.16, 5, 0x8a6a4a, null, 0.1); g.add(new THREE.CylinderGeometry(0.05, 0.08, 1.2, 4), m4(0.4, 2.0, 0, 1, 1, 1, 0, 0, -0.8), 0x8a6a4a); g.add(new THREE.CylinderGeometry(0.04, 0.07, 0.9, 4), m4(-0.3, 1.6, 0.1, 1, 1, 1, 0.2, 0, 0.9), 0x8a6a4a); }), 'wood']];
  // Seitenwände: je Reihe ein 6,3 m langes Stück (Reihenabstand 6 m) → geschlossene Wand. Mit Tiefe: Vorsprünge, Balkone, Erker,
  // Vordächer, Stufen. Gebaut mit der Gleisseite bei −x (rechte Seite); die linke Seite wird um 180° gedreht. Unterkante bei −4 m.
  const WX = 1.75, WZ = 3.15, FR = 0xf4efe2;
  const frame = (g, y, z, hy = 0.62, hz = 0.5) => { g.box(-WX - 0.04, y, z, 0.06, hy, hz, 0, FR); };
  const glass = (g, y, z, w = 0.8, h = 1.1, col = 0x9cc3e0) => win(g, -WX - 0.07, y, z, w, h, 'x-', col);
  const cityWall = (variant) => [
    // Korpus (+ Erker bei Variante B), Sockel mit Schaufenstern
    [mk(g => {
      g.box(0, 3, 0, WX, 7, WZ, 0, W, W);
      if (variant) for (const y of [4.5, 7.9]) g.box(-WX - 0.38, y, 0.0, 0.38, 0.95, 1.0, 0, W, W);
    }), 'wall'],
    [mk(g => { g.box(-0.12, -0.85, 0, WX + 0.12, 3.15, WZ, 0, W, W); }), 'base'],
    // Fensterrahmen, Balkone, Gesims
    [mk(g => {
      for (let i = 0; i < 4; i++) for (let k = -1; k <= 1; k++) {
        const y = 3.45 + i * 1.75, z = k * 2.05;
        if (variant && k === 0 && (i === 1 || i === 3)) continue;
        frame(g, y, z);
        if (!variant && k === 0 && i % 2 === 1) { g.box(-WX - 0.5, y - 0.62, 0, 0.5, 0.06, 0.85, 0, FR); g.box(-WX - 0.98, y - 0.22, 0, 0.03, 0.34, 0.85, 0, 0x5a6378); }
      }
      if (variant) for (const y of [4.5, 7.9]) for (const z of [-0.45, 0.45]) g.box(-WX - 0.78, y, z, 0.04, 0.6, 0.3, 0, FR);
      g.box(-WX - 0.3, 10.0, 0, 0.35, 0.12, WZ, 0, FR);
    }), 'trim'],
    [mk(g => {
      for (const z of [-1.55, 1.55]) win(g, -WX - 0.24, 1.15, z, 2.1, 1.5, 'x-', 0x7fb6d8);          // Schaufenster
      g.box(-WX - 0.25, 0.9, 0, 0.03, 0.95, 0.45, 0, 0x6b4a2e);                                      // Tür
      for (let i = 0; i < 4; i++) for (let k = -1; k <= 1; k++) { if (variant && k === 0 && (i === 1 || i === 3)) continue; glass(g, 3.45 + i * 1.75, k * 2.05, 0.8, 1.1); }
      if (variant) for (const y of [4.5, 7.9]) for (const z of [-0.45, 0.45]) win(g, -WX - 0.8, y, z, 0.5, 1.0, 'x-', 0x9cc3e0);
    }), 'glass'],
    [mk(g => { for (const z of [-1.55, 1.55]) g.box(-WX - 0.75, 2.45, z, 0.5, 0.06, 1.0, 0, W); }), 'awn'],
    // Dach: Kante + Aufbauten
    [mk(g => { g.box(-0.2, 10.3, 0, WX + 0.2, 0.2, WZ, 0, W); g.box(0.6, 11.0, 1.6, 0.28, 0.55, 0.28, 0, W); if (variant) g.cyl(-0.6, -1.3, 10.4, 12.4, 0.8, 8, W, W); else g.box(-0.4, 10.9, -1.2, 0.6, 0.4, 0.5, 0, W); }), 'roof'],
  ];
  P.wcityA = cityWall(false);
  P.wcityB = cityWall(true);
  // Tropen: Felswand mit Vorsprüngen, Felsbrocken am Fuß, Dschungelkrone mit hängenden Blättern
  P.wtropic = [
    [mk(g => { g.box(0, 3, 0, WX, 7, WZ, 0, W, W); for (const [y, z, hz, out] of [[2.2, -1.2, 1.7, 0.55], [4.6, 1.0, 1.9, 0.75], [7.2, -0.6, 1.5, 0.45]]) g.box(-WX - out / 2, y, z, out / 2 + 0.05, 0.28, hz, 0, W, W); }), 'cliff'],
    [mk(g => { for (const z of [-2.2, 0.2, 2.3]) g.add(lumpy(0.9, 0, 0.4, 5 + Math.round(z * 3)), m4(-WX - 0.55, 0.25, z, 1.2, 0.8, 1.3), W, 0.12); }), 'rock'],
    [mk(g => {
      for (let k = -1; k <= 1; k++) g.add(lumpy(1.55, 0, 0.35, k + 5), m4(-0.5, 10.1, k * 2.1, 1.35, 0.85, 1.4), W, 0.12);
      for (const z of [-2.4, -0.6, 1.2, 2.7]) g.add(new THREE.ConeGeometry(0.22, 2.2, 4), m4(-WX - 0.45, 8.9, z, 1, 1, 0.45, Math.PI), W, 0.1);
      for (const [z, y] of [[-1.2, 2.55], [1.0, 4.95]]) g.add(lumpy(0.45, 0, 0.3, 9), m4(-WX - 0.75, y + 0.15, z, 1.3, 0.7, 1.3), W, 0.1);
    }), 'leaf'],
  ];
  // Schnee: Felswand mit verschneiten Absätzen und Felsbrocken
  P.wsnow = [
    [mk(g => { g.box(0, 3, 0, WX, 7, WZ, 0, 0xb8c4d6, 0xb8c4d6); for (const [y, z, hz, out] of [[2.4, 1.1, 1.8, 0.6], [5.0, -1.0, 1.9, 0.85], [7.6, 0.8, 1.4, 0.5]]) g.box(-WX - out / 2, y, z, out / 2 + 0.05, 0.3, hz, 0, 0x98a6bb, 0x98a6bb); for (const z of [-1.8, 2.0]) g.add(lumpy(0.8, 0, 0.4, 11 + Math.round(z * 3)), m4(-WX - 0.5, 0.3, z, 1.2, 0.8, 1.2), 0x8c96a4, 0.1); }), 'rock'],
    [mk(g => {
      g.add(lumpy(1.5, 0, 0.2, 21), m4(-0.4, 10.2, 0, 1.4, 0.55, 2.2), 0xf3f7fb, 0.05);
      for (const [y, z, hz, out] of [[2.4, 1.1, 1.8, 0.6], [5.0, -1.0, 1.9, 0.85], [7.6, 0.8, 1.4, 0.5]]) g.box(-WX - out / 2, y + 0.33, z, out / 2 + 0.06, 0.07, hz + 0.05, 0, 0xf3f7fb);
    }), 'snow'],
  ];
  // Neon: Hochhaus mit Stufen, Leuchtstreifen, Neonschildern und Metallgesimsen
  P.wneon = [
    [mk(g => { g.box(0, 3, 0, WX, 7, WZ, 0, W, W); g.box(0.45, 13.2, 0, WX - 0.55, 3.2, WZ - 0.2, 0, W, W); g.box(-0.2, 3, -2.9, 0.3, 7, 0.28, 0, W); g.box(-0.2, 3, 2.9, 0.3, 7, 0.28, 0, W); }), 'wall'],
    [mk(g => {
      for (let y = 1.4; y < 9.6; y += 1.9) win(g, -WX, y, 0, 5.0, 0.16, 'x-', W);
      for (const z of [-2.2, 2.2]) g.box(-WX - 0.3, 5.5, z, 0.04, 4.0, 0.05, 0, W);
      g.box(-WX - 0.28, 6.4, 0.9, 0.05, 0.55, 1.1, 0, W);
      for (let y = 11.0; y < 15.5; y += 1.8) g.box(0.45 - WX + 0.55 - 0.02, y, 0, 0.02, 0.07, 2.6, 0, W);
    }), 'glow'],
    [mk(g => { for (const y of [3.6, 7.2, 10.2]) g.box(-WX - 0.2, y, 0, 0.2, 0.07, WZ, 0, 0x36306a); }), 'metal'],
  ];
  // Wüste: geschichtete Canyonwand mit weit vorspringenden Bändern und Geröll
  P.wdesert = [
    [mk(g => {
      g.box(0, 3, 0, WX, 7, WZ, 0, W, W);
      for (const [y, z, hz, out, c] of [[1.8, 0.6, 2.4, 0.5, 0xb4683e], [3.6, -1.0, 1.9, 0.8, 0xa85d36], [5.5, 1.1, 2.1, 0.55, 0xc07644], [7.4, -0.5, 2.5, 0.9, 0xa85d36], [9.0, 0.7, 1.6, 0.5, 0xb4683e]]) g.box(-WX - out / 2, y, z, out / 2 + 0.05, 0.3, hz, 0, c);
      for (const z of [-2.1, 1.9]) g.add(lumpy(0.8, 0, 0.45, 31 + Math.round(z * 3)), m4(-WX - 0.5, 0.3, z, 1.3, 0.8, 1.2), 0xb4683e, 0.1);
    }), 'rock'],
    [mk(g => { g.add(lumpy(1.3, 0, 0.4, 31), m4(-0.3, 10.2, 0, 1.3, 0.7, 2), W, 0.1); }), 'rock'],
  ];
  return P;
}
const WALL = { city: ['wcityA', 'wcityB'], tropic: ['wtropic'], snow: ['wsnow'], neon: ['wneon'], desert: ['wdesert'] };
const WALL_KINDS = Object.values(WALL).flat();
// Zweite Reihe dahinter (höher, mit Abstand → Tiefe statt flacher Kulisse): Art, x-Bereich, Maßstab, Anzahl je Reihe und Seite
const BACK = {
  city: { kind: 'tower', x0: 14.5, x1: 19, s0: 0.95, s1: 1.45, sy0: 1.0, sy1: 1.9, n: 1, face: true },
  tropic: { kind: 'palm', x0: 12.5, x1: 19, s0: 1.5, s1: 2.2, sy0: 1, sy1: 1.2, n: 2 },
  snow: { kind: 'pine', x0: 12.5, x1: 19, s0: 1.6, s1: 2.5, sy0: 1, sy1: 1.2, n: 2 },
  neon: { kind: 'ntower', x0: 15.5, x1: 21, s0: 0.9, s1: 1.4, sy0: 1.0, sy1: 1.8, n: 1, face: true },
  desert: { kind: 'mesa', x0: 21, x1: 26, s0: 0.8, s1: 1.2, sy0: 0.9, sy1: 1.3, n: 1 },
};

/* Welten: was steht wo (nah: neben der Strecke, mitte, fern) */
const LAYOUT = {
  city: { near: [['lamp', 3], ['bush', 2], ['none', 3]], mid: [['house', 5], ['tree', 4], ['billboard', 1], ['bush', 1]], far: [['tower', 5], ['house', 2], ['tree', 2]] },
  tropic: { near: [['palm', 2], ['bush', 2], ['parasol', 1.2], ['none', 3]], mid: [['palm', 5], ['hut', 2], ['rock', 2], ['bush', 2]], far: [['palm', 3], ['rock', 2], ['none', 3]] },
  snow: { near: [['pine', 2], ['snowrock', 1], ['none', 4]], mid: [['pine', 7], ['chalet', 1.4], ['snowrock', 2]], far: [['pine', 6], ['snowrock', 2]] },
  neon: { near: [['npole', 3], ['none', 3]], mid: [['holo', 2], ['ncube', 2.5], ['npole', 1], ['none', 2]], far: [['ntower', 6], ['holo', 1]] },
  desert: { near: [['cactus', 2], ['rock', 2], ['barrel', 1], ['none', 4]], mid: [['cactus', 4], ['rock', 3], ['deadtree', 1.4], ['windmill', 0.6]], far: [['mesa', 3], ['rock', 2], ['cactus', 2]] },
};
const TINT = {
  city: { base: [0xc4aa8c, 0xa8b4c0, 0xb89c80, 0x9fb8a8], trim: [W], glass: [W], awn: [0xd94c3d, 0x3fa7ff, 0xffd23f, 0x3ddc84, 0xff8f3d], wall: [0xf2c9a0, 0xe9dcc2, 0xb7d3e8, 0xf4a7a0, 0xc8e0b4, 0xffe1a8, 0xd8d0e8], roof: [0xb5523b, 0x8e5a46, 0x5f6b7a, 0x9e4532], trunk: [W], leaf: [0x4f9a3f, 0x5fae4a, 0x78b84f, 0x3f8a3a], metal: [W], glow: [W], board: [0xff5fa2, 0x3fa7ff, 0xffd23f, 0x3ddc84] },
  tropic: { cliff: [0xcaa77a, 0xd4b48a, 0xbf9a6e], trunk: [W], leaf: [0x4f9a3f, 0x5fae4a, 0x78b84f, 0x93c24f], wall: [0xff9a8a, 0x8fe0d0, 0xffe27a, 0xb8a0ff], thatch: [W], rock: [0x9e968a, 0xb0a898, 0x8c8478], metal: [W], board: [0xff6f91, 0x2ee6c9, 0xffd23f, 0xff8f3d] },
  snow: { trunk: [W], needle: [0x2f6b4c, 0x3a7a58, 0x2a5f44], snow: [W], wood: [0xa8774a, 0x9a6a44, 0xb88a56], rock: [W] },
  neon: { wall: [0x221f44, 0x2b2756, 0x1c1a3a], glow: [0x2ee6ff, 0xff3fd2, 0xffd23f, 0x7cff6b, 0x9b6bff], metal: [W] },
  desert: { cactus: [0x4f9a5a, 0x5aa864, 0x468a50], rock: [0xc0784a, 0xcf8a58, 0xb4683e, 0xd9a06a], wood: [W] },
};

export function createScenery(scene, world, gen, quality) {
  const P = buildParts();
  const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const cap = quality === 'low' ? 60 : 110;
  const meshes = {};          // key = welt:kind → [{im, role, free:[], n}]
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  function partsFor(w, kind) {
    const key = w + ':' + kind;
    if (meshes[key]) return meshes[key];
    const list = P[kind].map(([geo, role]) => {
      const isWall = WALL_KINDS.includes(kind);
      const cp = isWall || Object.values(BACK).some(b => b.kind === kind) ? 180 : cap;   // Wandstücke und zweite Reihe: je Reihe und Seite eines (oder zwei)
      const im = new THREE.InstancedMesh(geo, role === 'glow' ? glow : lit, cp);
      im.count = cp; im.frustumCulled = false;
      for (let i = 0; i < cp; i++) im.setMatrixAt(i, hide);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      im.castShadow = quality === 'high' && !isWall && role !== 'glow' && kind !== 'tower' && kind !== 'ntower' && kind !== 'mesa';
      im.visible = false;
      world.add(im);
      return { im, role, free: Array.from({ length: cp }, (_, i) => cp - 1 - i), used: 0 };
    });
    meshes[key] = list;
    return list;
  }
  const rows = new Map();     // Reihenindex → [{list, idx[]}]
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const dens = quality === 'low' ? 0.55 : quality === 'medium' ? 0.8 : 1;

  function pickW(entries, r) { let s = 0; for (const e of entries) s += e[1]; let x = r * s; for (const e of entries) { x -= e[1]; if (x < 0) return e[0]; } return entries[entries.length - 1][0]; }

  function putParts(w, kind, x, dd, y, rot, s, sy, ri, side) {
    const parts = partsFor(w, kind);
    const idx = [];
    parts.forEach((pt, k) => {
      const i = pt.free.pop();
      if (i == null) { idx.push(-1); return; }
      dummy.position.set(x, y - 0.05, -dd); dummy.rotation.set(0, rot, 0); dummy.scale.set(s, sy, s);
      dummy.updateMatrix(); pt.im.setMatrixAt(i, dummy.matrix);
      const tl = (TINT[w] && TINT[w][pt.role]) || [W];
      col.setHex(tl[Math.floor(h2(ri * 13 + k, side + 5) * tl.length)]);
      pt.im.setColorAt(i, col);
      pt.im.instanceMatrix.needsUpdate = true; if (pt.im.instanceColor) pt.im.instanceColor.needsUpdate = true;
      pt.used++; pt.im.visible = true;
      idx.push(i);
    });
    return { parts, idx };
  }
  function addRow(ri) {
    const d = ri * ROW;
    const bl = blendAt(gen, d);
    const w = bl.t < 0.5 ? bl.a : bl.b;
    const inTrans = bl.B != null && Math.abs(d - bl.B) < 34;
    const L = LAYOUT[w];
    const placed = [];
    // geschlossene Seitenwand (nicht im Übergangsbereich: dort stehen Tunnel/Brücke/Portal; nicht über Wasser)
    if (!inTrans) for (const side of [-1, 1]) {
      // Tiefe: die Wandflucht springt von Reihe zu Reihe um bis zu 1,5 m vor/zurück; Varianten wechseln
      const off = [0, 0.7, 1.5, 0.3][Math.floor(h2(ri * 3, side + 4) * 4)];
      const x = side * (9.4 + off), dd = d + ROW / 2, y = heightAt(gen, x, dd);
      if (y < -1.2) continue;
      const kinds = WALL[w], wk = kinds[Math.floor(h2(ri, side + 55) * kinds.length)];
      placed.push(putParts(w, wk, x, dd, y, side > 0 ? 0 : Math.PI, 1, 0.8 + h2(ri, side + 21) * 0.75, ri, side));
    }
    // zweite Reihe dahinter: höher und weiter weg (Tiefenstaffelung, verdeckt den Himmelsschlitz über der Wand)
    const bk = BACK[w];
    if (!inTrans && bk && quality !== 'low') for (const side of [-1, 1]) for (let n = 0; n < bk.n; n++) {
      const x = side * (bk.x0 + (bk.x1 - bk.x0) * h2(ri * 5 + n, side + 2)), dd = d + h2(ri + n * 17, side + 91) * ROW;
      const y = heightAt(gen, x, dd);
      if (y < -1.2) continue;
      const sc = bk.s0 + (bk.s1 - bk.s0) * h2(ri * 7 + n, side + 8), sy = sc * (bk.sy0 + (bk.sy1 - bk.sy0) * h2(ri * 11 + n, side + 13));
      placed.push(putParts(w, bk.kind, x, dd, y, bk.face ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : h2(ri, side + 3) * Math.PI * 2, sc, sy, ri + n * 1000, side));
    }
    for (const side of [-1, 1]) {
      const slots = [['near', 4.6, 7.2], ['mid', 12.6, 21], ['far', w === 'neon' ? 28 : 24, 48]];
      for (const [slot, x0, x1] of slots) {
        if (inTrans && slot !== 'far') continue;
        if (slot === 'mid' && quality !== 'low') continue;                 // mittlere Reihe ersetzt die Wand + zweite Reihe
        const r = h2(ri * 7 + (slot === 'near' ? 1 : slot === 'mid' ? 2 : 3), side + 11);
        if (r > (slot === 'near' ? 0.75 : 0.9) * dens) continue;
        const kind = pickW(L[slot], h2(ri, side * 31 + x0));
        if (kind === 'none') continue;
        // Laternen/Masten in festem Takt, sonst gestreut
        if ((kind === 'lamp' || kind === 'npole') && ri % 3 !== (side > 0 ? 0 : 1)) continue;
        const x = side * (x0 + (x1 - x0) * h2(ri * 3 + 5, side + x0));
        const dd = d + h2(ri, side + 77) * ROW * 0.8;
        const y = heightAt(gen, x, dd);
        if (y < -1.2 && kind !== 'hut') continue;               // nicht ins Wasser
        const s = (kind === 'tower' || kind === 'ntower' ? 0.85 + h2(ri, 5) * 0.8 : kind === 'mesa' ? 1 + h2(ri, 6) * 0.9 : 0.8 + h2(ri, side + 9) * 0.45);
        let rot = h2(ri, side + 3) * Math.PI * 2;
        if (kind === 'house' || kind === 'tower' || kind === 'chalet' || kind === 'hut' || kind === 'billboard' || kind === 'holo' || kind === 'ntower' || kind === 'ncube') rot = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        if (kind === 'lamp' || kind === 'npole') rot = side > 0 ? 0 : Math.PI;
        const sy = kind === 'tower' || kind === 'ntower' ? s * (0.8 + h2(ri, 13) * 0.9) : s;
        const { parts, idx } = putParts(w, kind, x, dd, y, rot, s, sy, ri, side);
        placed.push({ parts, idx });
      }
    }
    rows.set(ri, placed);
  }
  function dropRow(ri) {
    const placed = rows.get(ri);
    if (!placed) return;
    for (const { parts, idx } of placed) parts.forEach((pt, k) => {
      const i = idx[k]; if (i < 0) return;
      pt.im.setMatrixAt(i, hide); pt.im.instanceMatrix.needsUpdate = true;
      pt.free.push(i); pt.used--; if (pt.used <= 0) pt.im.visible = false;
    });
    rows.delete(ri);
  }

  /* ── Ferne Silhouetten (Szenenraum, folgen dem Spieler) ─────────────────────────────── */
  const far = {};
  const farMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  function farMesh(w) {
    const Wd = WORLDS[w], g = new GB(), fogC = new THREE.Color(Wd.fog);
    const tone = (hex, k) => { const c = new THREE.Color(hex).lerp(fogC, k); return [c.r, c.g, c.b]; };
    for (let i = 0; i < 46; i++) {
      const a = -Math.PI * 0.95 + i / 46 * Math.PI * 0.9 - Math.PI * 0.025, r = 300 + hash(i * 7) * 60;
      const x = Math.cos(a + Math.PI / 2) * r, z = -Math.abs(Math.sin(a + Math.PI / 2) * r) - 40;
      const k = 0.45 + hash(i * 3) * 0.25;
      if (w === 'city') { const h = 25 + hash(i) * 70, wd = 10 + hash(i * 5) * 12; g.box(x, h / 2 - 5, z, wd, h / 2, wd, a, tone(0x8aa0b8, k), tone(0x9ab0c8, k)); }
      else if (w === 'snow') { const h = 60 + hash(i) * 90; g.add(new THREE.ConeGeometry(40 + hash(i * 2) * 30, h, 5), m4(x, h / 2 - 8, z, 1, 1, 1, 0, a), (fi, tri) => { const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3; return tone(cy > h * 0.62 - 8 ? 0xf3f7fb : 0x8796ab, k); }); }
      else if (w === 'desert') { const h = 18 + hash(i) * 40, rr = 22 + hash(i * 2) * 26; g.cyl(x, z, -6, h, rr, 7, tone(0xc0784a, k), tone(0xd99a62, k), rr * 0.8); }
      else if (w === 'tropic') { if (i % 3) continue; const h = 30 + hash(i) * 50; g.add(new THREE.ConeGeometry(70 + hash(i) * 40, h, 7), m4(x, h / 2 - 10, z, 1, 1, 1, 0, a), (fi, tri) => tone((tri[0][1] + tri[1][1] + tri[2][1]) / 3 > h * 0.2 - 10 ? 0x5fae4a : 0xd8c08a, k + 0.1)); }
      else if (w === 'neon') { const h = 40 + hash(i) * 110, wd = 8 + hash(i * 5) * 10; g.box(x, h / 2 - 5, z, wd, h / 2, wd, a, tone(0x1c1a3a, 0.25), tone(0x2b2756, 0.2)); for (let y = 8; y < h - 8; y += 9) if (hash(i * 31 + y) > 0.45) g.box(x, y, z + wd + 0.5, wd * 0.8, 0.5, 0.2, 0, [0x2ee6ff, 0xff3fd2, 0xffd23f, 0x9b6bff][(i + y) % 4]); }
    }
    if (w === 'tropic') { const c = tone(WORLDS.tropic.water, 0.25); g.quad([-500, -1.2, 0], [500, -1.2, 0], [500, -1.2, -500], [-500, -1.2, -500], c); }
    if (w === 'neon') { g.add(new THREE.CircleGeometry(38, 20), m4(-90, 120, -330), [1, 0.62, 0.92]); }
    const m = new THREE.Mesh(g.build(), farMat);
    m.visible = false; scene.add(m); far[w] = m;
    return m;
  }
  let farCur = null;

  /* ── Belebte Details je Welt ────────────────────────────────────────────────────────── */
  const amb = new THREE.Group(); scene.add(amb);
  const ambMat = new THREE.MeshLambertMaterial({ vertexColors: true }), ambGlow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const AMB = {};
  {
    // Vögel / Möwen / Geier (V-Form, Flügelschlag über Skalierung)
    const bird = mk(g => { g.tri([0, 0, 0], [-0.9, 0.25, 0.3], [-0.2, 0, 0.25], W); g.tri([0, 0, 0], [0.2, 0, 0.25], [0.9, 0.25, 0.3], W); g.tri([-0.9, 0.25, 0.3], [0, 0, 0], [-0.2, 0, 0.25], W); g.tri([0.2, 0, 0.25], [0, 0, 0], [0.9, 0.25, 0.3], W); });
    AMB.birds = []; for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(bird, ambMat); m.visible = false; amb.add(m); AMB.birds.push(m); }
    // Luftschiff (Stadt)
    const blimp = new GB(); blimp.add(new THREE.SphereGeometry(4, 10, 6), m4(0, 0, 0, 1, 1, 2.6), 0xf3f6fa); blimp.box(0, -4.3, 0, 1, 0.6, 2.2, 0, 0x3d4660); blimp.box(0, 0, 9.6, 0.15, 2, 1.2, 0, 0xd94c3d); blimp.box(0, 0.5, 0, 4.05, 1.0, 5, 0, 0xff5fa2);
    AMB.blimp = new THREE.Mesh(blimp.build(), ambMat); AMB.blimp.visible = false; amb.add(AMB.blimp);
    // Gondeln (Schnee) an einem Seil
    const gond = new GB(); gond.box(0, 0, 0, 0.9, 0.8, 0.9, 0, 0xd94c3d, 0xf3f6fa); gond.box(0, 0.25, 0.91, 0.7, 0.35, 0.02, 0, 0x4a6a8a); gond.box(0, 0.25, -0.91, 0.7, 0.35, 0.02, 0, 0x4a6a8a); gond.cyl(0, 0, 0.8, 2.3, 0.05, 4, 0x5a6378, 0x5a6378);
    AMB.gondola = []; const gg = gond.build(); for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(gg, ambMat); m.visible = false; amb.add(m); AMB.gondola.push(m); }
    AMB.cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 400, 4), new THREE.MeshBasicMaterial({ color: 0x3d4250 })); AMB.cable.rotation.x = Math.PI / 2; AMB.cable.visible = false; amb.add(AMB.cable);
    // Schwebeautos (Neon)
    const hc = new GB(); hc.box(0, 0, 0, 0.9, 0.35, 2, 0, 0x36306a, 0x2b2756); hc.box(0, 0.45, -0.2, 0.7, 0.25, 1, 0, 0x221f44);
    const hg = new GB(); hg.box(0, -0.38, 0, 0.8, 0.04, 1.8, 0, 0xff3fd2); hg.box(0, 0, -2.01, 0.6, 0.1, 0.02, 0, 0xff4d5e); hg.box(0, 0, 2.01, 0.6, 0.1, 0.02, 0, 0xfff6c8);
    const hcg = hc.build(), hgg = hg.build();
    AMB.hover = []; for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(hcg, ambMat); m.add(new THREE.Mesh(hgg, ambGlow)); m.visible = false; amb.add(m); AMB.hover.push(m); }
    // Segelboote (Tropen)
    const boat = new GB(); boat.box(0, 0, 0, 0.8, 0.3, 2.2, 0, 0xffffff); boat.cyl(0, 0, 0.3, 5, 0.06, 4, 0x8a5d36, 0x8a5d36); boat.tri([0.05, 0.6, 0.2], [0.05, 4.8, 0.1], [0.05, 0.6, -1.9], 0xfff7ea); boat.tri([0.05, 0.6, 0.2], [0.05, 0.6, -1.9], [0.05, 4.8, 0.1], 0xfff7ea);
    const bg = boat.build(); AMB.boats = []; for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(bg, ambMat); m.visible = false; amb.add(m); AMB.boats.push(m); }
    // Heißluftballon (Wüste)
    const bal = new GB(); bal.add(new THREE.SphereGeometry(3, 10, 7), m4(0, 4, 0, 1, 1.2, 1), (i) => [0xff5fa2, 0xffd23f, 0x3fa7ff, 0xff8f3d][Math.floor(i / 4) % 4]); bal.box(0, -0.6, 0, 0.7, 0.5, 0.7, 0, 0x8a5d36);
    AMB.balloon = new THREE.Mesh(bal.build(), ambMat); AMB.balloon.visible = false; amb.add(AMB.balloon);
  }

  /* ── Wetterpartikel (Blätter, Blüten, Schnee, Funken, Staub) ───────────────────────────── */
  const PN = quality === 'low' ? 110 : 260;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(PN * 3), pSeed = new Float32Array(PN);
  for (let i = 0; i < PN; i++) { pPos[i * 3] = (Math.random() - 0.5) * 40; pPos[i * 3 + 1] = Math.random() * 14; pPos[i * 3 + 2] = -Math.random() * 90 + 8; pSeed[i] = Math.random(); }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  const pMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.85, depthWrite: false });
  const points = new THREE.Points(pGeo, pMat); points.frustumCulled = false; scene.add(points);
  const PCFG = {
    leaves: { col: 0xb8d86a, size: 0.14, fall: 0.8, sway: 1.2, on: 0.5 },
    petals: { col: 0xff9ac4, size: 0.13, fall: 0.6, sway: 1.4, on: 0.55 },
    snow: { col: 0xffffff, size: 0.16, fall: 1.6, sway: 0.6, on: 1 },
    sparks: { col: 0x2ee6ff, size: 0.11, fall: -0.9, sway: 0.4, on: 0.8 },
    dust: { col: 0xe9cf9a, size: 0.12, fall: 0.15, sway: 2.2, on: 0.6 },
  };

  let lastRowMin = 0, lastRowMax = -1;
  return {
    update(p, t, dt, speed, wNow, wNext, blendT) {
      // Reihen nachführen
      // bis kurz vor das Kachelende (≈ p + 222) → Häuser tauchen erst im dichten Nebel auf, nicht sichtbar „aufploppend“
      const r0 = Math.floor((p - 24) / ROW), r1 = Math.floor((p + VIEW_AHEAD + 42) / ROW);
      for (let r = lastRowMin; r <= lastRowMax; r++) if (r < r0 || r > r1) dropRow(r);
      for (let r = r0; r <= r1; r++) if (!rows.has(r)) addRow(r);
      lastRowMin = r0; lastRowMax = r1;
      // Silhouette der aktuellen Welt
      const fw = blendT < 0.5 ? wNow : wNext;
      if (farCur !== fw) { if (farCur && far[farCur]) far[farCur].visible = false; (far[fw] || farMesh(fw)).visible = true; farCur = fw; }
      // Belebte Details
      for (const m of amb.children) m.visible = false;
      const W0 = fw;
      if (W0 === 'city' || W0 === 'tropic' || W0 === 'desert') {
        AMB.birds.forEach((b, i) => {
          const a = t * 0.25 + i * 0.6, R = W0 === 'desert' ? 9 : 14;
          b.visible = true; b.material = ambMat;
          b.position.set((W0 === 'desert' ? 14 : -18) + Math.cos(a) * R + (i % 3) * 1.4, 15 + Math.sin(t * 0.7 + i) * 1.2 + (i % 2) * 2, -55 + Math.sin(a) * R - i * 1.2);
          b.rotation.set(0, -a + Math.PI, 0); b.scale.set(W0 === 'desert' ? 1.6 : 1, 1 + Math.sin(t * 9 + i) * 0.5, 1);
        });
      }
      if (W0 === 'city') { AMB.blimp.visible = true; AMB.blimp.position.set(40 + Math.sin(t * 0.03) * 20, 38, -160); AMB.blimp.rotation.y = Math.PI / 2 + 0.3; }
      if (W0 === 'snow') {
        AMB.cable.visible = true; AMB.cable.position.set(-24, 17, -80);
        AMB.gondola.forEach((g, i) => { g.visible = true; const z = ((t * 6 + i * 48) % 240) - 200; g.position.set(-24, 14.7, z); g.rotation.z = Math.sin(t * 1.2 + i) * 0.04; });
      }
      if (W0 === 'neon') AMB.hover.forEach((h, i) => { h.visible = true; const dir = i % 2 ? 1 : -1, z = ((t * (14 + i * 3) * dir + i * 60) % 260 + 260) % 260 - 220; h.position.set((i % 3 - 1) * 16 + (i % 2 ? 9 : -9), 9 + (i % 3) * 4 + Math.sin(t + i) * 0.4, z); h.rotation.y = dir > 0 ? Math.PI : 0; });
      if (W0 === 'tropic') AMB.boats.forEach((b, i) => { b.visible = true; b.position.set((i % 2 ? 1 : -1) * (40 + i * 18), -0.9 + Math.sin(t * 1.3 + i) * 0.15, -90 - i * 50 + Math.sin(t * 0.05 + i) * 20); b.rotation.z = Math.sin(t * 1.1 + i) * 0.06; });
      if (W0 === 'desert') { AMB.balloon.visible = true; AMB.balloon.position.set(-50 + Math.sin(t * 0.04) * 15, 30 + Math.sin(t * 0.3) * 2, -170); }
      // Partikel
      const cfg = PCFG[WORLDS[fw].particles];
      pMat.color.setHex(cfg.col); pMat.size = cfg.size;
      const fall = cfg.fall, sway = cfg.sway, move = speed * dt;
      for (let i = 0; i < PN; i++) {
        const k = i * 3, s = pSeed[i];
        pPos[k] += Math.sin(t * (0.8 + s) + s * 20) * sway * dt;
        pPos[k + 1] -= fall * (0.6 + s) * dt;
        pPos[k + 2] += move * (0.92 + s * 0.15);
        if (pPos[k + 2] > 10 || pPos[k + 1] < -0.5 || pPos[k + 1] > 16) { pPos[k] = (Math.random() - 0.5) * 40; pPos[k + 1] = fall < 0 ? Math.random() * 2 : 4 + Math.random() * 11; pPos[k + 2] = -60 - Math.random() * 40; }
      }
      pGeo.attributes.position.needsUpdate = true;
      points.visible = cfg.on > 0 && quality !== 'low' || fw === 'snow';
    },
    reset() { for (const r of [...rows.keys()]) dropRow(r); lastRowMin = 0; lastRowMax = -1; },
    setGen(g) { this.reset(); gen = g; },
    dispose() {
      this.reset();
      for (const k in meshes) for (const pt of meshes[k]) { world.remove(pt.im); pt.im.dispose(); }
      for (const k in P) for (const [geo] of P[k]) geo.dispose();
      for (const k in far) { far[k].geometry.dispose(); scene.remove(far[k]); }
      amb.traverse(o => { if (o.geometry) o.geometry.dispose(); }); scene.remove(amb);
      pGeo.dispose(); pMat.dispose(); scene.remove(points);
      lit.dispose(); glow.dispose(); farMat.dispose(); ambMat.dispose(); ambGlow.dispose();
    },
  };
}
