/**
 * hero.js – Spielfigur: Low-Poly-Modell mit Gelenk-Hierarchie und eine Animations-Zustandsmaschine.
 *
 * Jeder Zustand (idle, run, jump, fall, slide, fly, crash, trip, pit, caught, cheer) berechnet eine Pose
 * (Gelenkwinkel). Zustandswechsel werden über Gewichte weich überblendet (~0,12 s); darüber liegen
 * additive Schichten: Neigung beim Spurwechsel, Stauchen bei der Landung, Wackeln beim Stolpern,
 * Salto beim Super-Sprung, Schal und Mantelschoß, die im Fahrtwind flattern.
 */
import { GB, lumpy } from '../../../minigolf/js/render/gb.js';
import { charById } from './chars.js';

const THREE = globalThis.THREE;
const J = ['body', 'hips', 'spine', 'head', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR', 'tail', 'scarf'];
const NJ = J.length, NP = NJ * 3 + 3;            // + bodyY, bodyZ, squash
const IDX = {}; J.forEach((n, i) => IDX[n] = i * 3);
const OY = NJ * 3, OZ = NJ * 3 + 1, SQ = NJ * 3 + 2;
const STATES = ['idle', 'run', 'jump', 'slide', 'fly', 'crash', 'trip', 'pit', 'caught', 'cheer'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

function m4(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
/** Gliedmaße: vom Gelenk (y=0) nach unten, leicht verjüngt, mit runder Kappe am Ende. */
function limb(g, len, r0, r1, col, endCol) {
  g.cyl(0, 0, -len, 0, r1, 7, col, col, r0);
  g.add(new THREE.IcosahedronGeometry(r1 * 1.02, 0), m4(0, -len, 0), endCol || col);
}

export function createHero(scene, quality) {
  const root = new THREE.Group(); root.name = 'hero';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const joints = {};
  for (const n of J) { joints[n] = new THREE.Group(); joints[n].name = n; }
  // Hierarchie
  root.add(joints.body);
  joints.body.position.y = 0.78;
  joints.body.add(joints.hips);
  joints.hips.add(joints.spine); joints.spine.position.y = 0.06;
  joints.spine.add(joints.head); joints.head.position.y = 0.5;
  joints.spine.add(joints.armL); joints.armL.position.set(-0.235, 0.4, 0);
  joints.spine.add(joints.armR); joints.armR.position.set(0.235, 0.4, 0);
  joints.armL.add(joints.foreL); joints.foreL.position.y = -0.27;
  joints.armR.add(joints.foreR); joints.foreR.position.y = -0.27;
  joints.hips.add(joints.legL); joints.legL.position.set(-0.1, -0.04, 0);
  joints.hips.add(joints.legR); joints.legR.position.set(0.1, -0.04, 0);
  joints.legL.add(joints.shinL); joints.shinL.position.y = -0.36;
  joints.legR.add(joints.shinR); joints.shinR.position.y = -0.36;
  joints.shinL.add(joints.footL); joints.footL.position.y = -0.33;
  joints.shinR.add(joints.footR); joints.footR.position.y = -0.33;
  joints.hips.add(joints.tail); joints.tail.position.set(0, 0.02, 0.13);
  joints.spine.add(joints.scarf); joints.scarf.position.set(0.06, 0.42, 0.14);

  let parts = [];                                  // Meshes der aktuellen Figur (zum Austauschen)
  const shadowsOn = quality !== 'low';
  function addPart(joint, g, glow) {
    const m = new THREE.Mesh(g.build(), glow ? glowMat : mat);
    m.castShadow = shadowsOn && !glow;
    joints[joint].add(m); parts.push(m);
    return m;
  }

  /* Modell aus Figur + Outfit bauen */
  function build(charId, outfit) {
    for (const m of parts) { m.parent.remove(m); m.geometry.dispose(); }
    parts = [];
    const ch = charById(charId);
    const C = (ch.outfits[outfit] || ch.outfits[0]).c;
    const robot = !!ch.robot;
    // Becken
    let g = new GB();
    g.add(new THREE.CylinderGeometry(0.17, 0.15, 0.2, 7), m4(0, -0.02, 0, 1, 1, 0.78), C.pants);
    addPart('hips', g);
    // Oberkörper (Mantel), Gürtel, Kragen
    g = new GB();
    g.add(new THREE.CylinderGeometry(0.23, 0.18, 0.46, 7), m4(0, 0.22, 0, 1, 1, 0.74), (i, tri) => (tri[0][1] + tri[1][1] + tri[2][1]) / 3 > 0.2 ? C.coat : C.coat2);
    g.add(new THREE.CylinderGeometry(0.188, 0.188, 0.05, 7), m4(0, 0.04, 0, 1, 1, 0.76), robot ? C.sole : C.band);
    if (!robot) {
      g.add(new THREE.ConeGeometry(0.21, 0.16, 7, 1, true), m4(0, 0.47, 0.02, 1, 1, 0.8, Math.PI), C.coat2);
      // Knopfleiste
      for (let k = 0; k < 3; k++) g.add(new THREE.OctahedronGeometry(0.018), m4(0.05, 0.14 + k * 0.1, -0.165), C.band);
    } else {
      g.add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), m4(0, 0.3, -0.17, 1, 1, 1, Math.PI / 2), C.sole);
    }
    addPart('spine', g);
    if (robot) { const gg = new GB(); gg.add(new THREE.CylinderGeometry(0.05, 0.05, 0.022, 8), m4(0, 0.3, -0.172, 1, 1, 1, Math.PI / 2), C.sole); addPart('spine', gg, true); }
    // Rucksack / Gadget
    if (ch.extra === 'pack') {
      g = new GB();
      g.box(0, 0.25, 0.19, 0.13, 0.15, 0.06, 0, C.pack, C.pack);
      g.cyl(0.08, 0.2, 0.38, 0.5, 0.012, 4, 0x9aa4b2, 0x9aa4b2);
      g.add(new THREE.OctahedronGeometry(0.025), m4(0.08, 0.51, 0.2), C.scarf);
      addPart('spine', g);
    }
    // Mantelschoß
    g = new GB();
    if (!robot) {
      g.quad([-0.17, 0, 0], [0.17, 0, 0], [0.2, -0.36, 0.04], [-0.2, -0.36, 0.04], C.coat2);
      g.quad([0.17, 0, 0], [-0.17, 0, 0], [-0.2, -0.36, 0.04], [0.2, -0.36, 0.04], C.coat2);
    }
    addPart('tail', g);
    // Schal
    g = new GB();
    if (ch.hat !== 'antenna') {
      g.quad([-0.045, 0, 0], [0.045, 0, 0], [0.04, -0.34, 0.02], [-0.04, -0.34, 0.02], C.scarf);
      g.quad([0.045, 0, 0], [-0.045, 0, 0], [-0.04, -0.34, 0.02], [0.04, -0.34, 0.02], C.scarf);
      g.add(new THREE.OctahedronGeometry(0.03), m4(0, -0.34, 0.02), C.scarf);
    }
    addPart('scarf', g);
    // Halstuch-Ring
    g = new GB();
    if (ch.hat !== 'antenna') g.add(new THREE.CylinderGeometry(0.1, 0.12, 0.07, 8), m4(0, 0.45, 0, 1, 1, 0.9), C.scarf);
    addPart('spine', g);
    // Kopf
    g = new GB();
    const hairCol = (tri) => {
      const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      if (ch.hair === 'none') return C.skin;
      if (ch.hair === 'bob') return cy > 0.13 || (cz > -0.05 && cy > -0.12) ? C.hair : C.skin;
      return cy > 0.17 || (cz > 0.06 && cy > -0.02) ? C.hair : C.skin;
    };
    g.add(new THREE.IcosahedronGeometry(0.24, 1), m4(0, 0.2, 0, 1, robot ? 0.95 : 1.06, 1), (i, tri) => hairCol(tri.map(p => [p[0], p[1] - 0.2, p[2]])));
    // Ohren, Nase
    if (!robot) {
      for (const s of [-1, 1]) g.add(new THREE.IcosahedronGeometry(0.06, 0), m4(s * 0.235, 0.19, 0.01, 0.6, 1, 0.9), C.skin);
      g.add(new THREE.ConeGeometry(0.035, 0.08, 5), m4(0, 0.15, -0.245, 1, 1, 1, -Math.PI / 2), C.skin);
      // Lächeln
      g.box(0, 0.06, -0.222, 0.05, 0.01, 0.01, 0, 0x7a3a2a);
    }
    // Sonnenbrille / Visier
    if (ch.hat === 'mask') g.box(0, 0.22, -0.2, 0.25, 0.06, 0.06, 0, C.glasses);
    else if (robot) g.box(0, 0.22, -0.205, 0.17, 0.06, 0.04, 0, C.glasses);
    else { for (const s of [-1, 1]) g.box(s * 0.085, 0.22, -0.222, 0.07, 0.045, 0.02, 0, C.glasses); g.box(0, 0.235, -0.225, 0.03, 0.012, 0.012, 0, C.glasses); }
    // Hut / Kopfbedeckung
    if (ch.hat === 'fedora') {
      g.cyl(0, 0, 0.37, 0.4, 0.38, 12, C.hat, C.hat, 0.36);
      g.add(new THREE.CylinderGeometry(0.2, 0.23, 0.2, 9), m4(0, 0.5, 0), C.hat);
      g.add(new THREE.CylinderGeometry(0.232, 0.235, 0.05, 9), m4(0, 0.425, 0), C.band);
      g.add(new THREE.BoxGeometry(0.2, 0.04, 0.12), m4(0, 0.6, 0), C.hat);
    } else if (ch.hat === 'beret') {
      g.add(lumpy(0.22, 1, 0.08, 5), m4(0.04, 0.42, 0.02, 1.15, 0.38, 1.1, 0, 0, -0.25), C.hat);
      g.add(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 5), m4(0.05, 0.52, 0.02), C.hat);
    } else if (ch.hat === 'cap') {
      g.add(new THREE.SphereGeometry(0.25, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), m4(0, 0.3, 0, 1, 0.8, 1), C.hat);
      g.add(new THREE.BoxGeometry(0.3, 0.03, 0.2), m4(0, 0.31, -0.28, 1, 1, 1, -0.12), C.hat);
    } else if (ch.hat === 'antenna') {
      g.cyl(0, 0, 0.42, 0.68, 0.018, 5, C.band, C.band);
      for (const s of [-1, 1]) g.add(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 8), m4(s * 0.24, 0.2, 0, 1, 1, 1, 0, 0, Math.PI / 2), C.band);
    } else if (ch.hat === 'mask') {
      g.add(new THREE.CylinderGeometry(0.255, 0.255, 0.07, 10), m4(0, 0.3, 0, 1, 1, 1.02), C.hat);
    }
    if (ch.extra === 'phones') {
      g.add(new THREE.TorusGeometry(0.26, 0.022, 4, 10, Math.PI), m4(0, 0.2, 0), 0x2b2152);
      for (const s of [-1, 1]) g.add(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 8), m4(s * 0.255, 0.18, 0, 1, 1, 1, 0, 0, Math.PI / 2), 0x2b2152);
    }
    addPart('head', g);
    if (ch.hat === 'antenna') { const gg = new GB(); gg.add(new THREE.IcosahedronGeometry(0.05, 0), m4(0, 0.7, 0), C.hat); addPart('head', gg, true); }
    if (ch.hat === 'mask') { const gg = new GB(); gg.quad([0.2, 0.3, 0.2], [0.24, 0.3, 0.2], [0.32, 0.05, 0.42], [0.28, 0.05, 0.42], C.hat); gg.quad([0.24, 0.3, 0.2], [0.2, 0.3, 0.2], [0.28, 0.05, 0.42], [0.32, 0.05, 0.42], C.hat); addPart('head', gg); }
    // Arme
    for (const s of ['L', 'R']) {
      g = new GB(); limb(g, 0.27, 0.07, 0.058, C.coat); addPart('arm' + s, g);
      g = new GB(); limb(g, 0.23, 0.056, 0.046, robot ? C.coat2 : C.coat2);
      g.add(new THREE.IcosahedronGeometry(0.062, 0), m4(0, -0.27, -0.005, 1, 1.1, 1), C.skin);
      addPart('fore' + s, g);
      g = new GB(); limb(g, 0.36, 0.088, 0.07, C.pants); addPart('leg' + s, g);
      g = new GB(); limb(g, 0.31, 0.068, 0.056, C.pants); addPart('shin' + s, g);
      g = new GB();
      g.box(0, -0.035, -0.05, 0.075, 0.05, 0.14, 0, C.shoes, C.shoes);
      g.box(0, -0.075, -0.05, 0.08, 0.018, 0.15, 0, C.sole, C.sole);
      g.box(0, -0.02, -0.17, 0.05, 0.02, 0.02, 0, C.sole);
      addPart('foot' + s, g);
    }
  }

  /* Zubehör: Jetpack, Magnet in der Hand, Schild-Blase, Sprungfedern */
  const extras = {};
  {
    let g = new GB();
    for (const s of [-1, 1]) { g.cyl(s * 0.09, 0.22, 0.05, 0.42, 0.075, 8, 0xc9d1dc, 0xff8f3d); g.cyl(s * 0.09, 0.22, -0.02, 0.05, 0.05, 8, 0x5a6378, null, 0.075); }
    g.box(0, 0.26, 0.17, 0.1, 0.12, 0.04, 0, 0x5a6378);
    extras.jet = new THREE.Mesh(g.build(), mat); extras.jet.visible = false; joints.spine.add(extras.jet);
    g = new GB();
    g.add(new THREE.TorusGeometry(0.09, 0.035, 5, 10, Math.PI), m4(0, -0.3, -0.03, 1, 1, 1, 0, 0, Math.PI), 0xff4d5e);
    for (const s of [-1, 1]) g.box(s * 0.09, -0.3, -0.03, 0.036, 0.03, 0.036, 0, 0xe9ecf2);
    extras.magnet = new THREE.Mesh(g.build(), mat); extras.magnet.visible = false; extras.magnet.scale.setScalar(1.7); extras.magnet.position.y = 0.2; joints.foreR.add(extras.magnet);
    const sg = new THREE.IcosahedronGeometry(1.05, 1);
    extras.shield = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0x5fb8ff, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }));
    extras.shieldWire = new THREE.LineSegments(new THREE.EdgesGeometry(sg), new THREE.LineBasicMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.8 }));
    extras.shield.add(extras.shieldWire);
    extras.shield.position.y = 0.95; extras.shield.visible = false; root.add(extras.shield);
    // Flammen des Jetpacks
    g = new GB();
    for (const s of [-1, 1]) g.add(new THREE.ConeGeometry(0.06, 0.32, 6), m4(s * 0.09, -0.16, 0.22, 1, 1, 1, Math.PI), (i) => (i % 2 ? 0xffd23f : 0xff8f3d));
    extras.flame = new THREE.Mesh(g.build(), glowMat); extras.flame.visible = false; joints.spine.add(extras.flame);
  }
  // Blob-Schatten (immer, auch ohne Schattenkarte)
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.renderOrder = 2; scene.add(blob);
  scene.add(root);

  /* ── Animation ─────────────────────────────────────────────────────────────────── */
  const W = {}; for (const s of STATES) W[s] = 0; W.idle = 1;
  const pose = new Float32Array(NP), tmp = new Float32Array(NP);
  let target = 'idle', st = { t: 0, ph: 0, vy: 0, lat: 0, flip: 0, crashT: 0, cheerT: 0, idleVar: 0, idleT: 0, squash: 0, squashV: 0, stumble: 0, sp: 0 };
  const set = (P, j, x, y = 0, z = 0) => { const i = IDX[j]; P[i] = x; P[i + 1] = y; P[i + 2] = z; };
  const add = (P, j, x, y = 0, z = 0) => { const i = IDX[j]; P[i] += x; P[i + 1] += y; P[i + 2] += z; };

  const POSES = {
    idle(P, s) {
      const b = Math.sin(s.t * 2.1) * 0.025;
      set(P, 'spine', b); set(P, 'head', -b * 0.5, Math.sin(s.t * 0.55) * 0.3);
      set(P, 'armL', 0.05, 0, -0.13); set(P, 'armR', 0.05, 0, 0.13); set(P, 'foreL', 0.2); set(P, 'foreR', 0.2);
      set(P, 'legL', 0.04, 0, -0.04); set(P, 'legR', -0.04, 0, 0.04); set(P, 'shinL', -0.06); set(P, 'shinR', -0.06);
      set(P, 'tail', -0.05); set(P, 'scarf', -0.1 + Math.sin(s.t * 1.3) * 0.05);
      // kleine Gesten: Hut richten, auf die Uhr sehen, strecken
      const g = s.idleT, k = Math.sin(clamp(g / 1.6, 0, 1) * Math.PI);
      if (s.idleVar === 1) { add(P, 'armR', 2.2 * k, 0, 0.5 * k); add(P, 'foreR', 1.4 * k); add(P, 'head', 0.15 * k); }
      if (s.idleVar === 2) { add(P, 'armL', 1.0 * k, 0, 0.3 * k); add(P, 'foreL', 1.6 * k, 0.6 * k); add(P, 'head', -0.35 * k, 0.3 * k); }
      if (s.idleVar === 3) { add(P, 'armL', 0, 0, -2.6 * k); add(P, 'armR', 0, 0, 2.6 * k); add(P, 'spine', 0.12 * k); P[SQ] += 0.04 * k; }
    },
    run(P, s) {
      const ph = s.ph, si = Math.sin(ph), co = Math.cos(ph), amp = 0.75 + Math.min(0.3, s.sp * 0.012);
      set(P, 'legL', amp * si); set(P, 'legR', -amp * si);
      set(P, 'shinL', -(0.25 + 1.35 * Math.max(0, co))); set(P, 'shinR', -(0.25 + 1.35 * Math.max(0, -co)));
      set(P, 'footL', 0.25 * Math.max(0, -co)); set(P, 'footR', 0.25 * Math.max(0, co));
      set(P, 'armL', -0.8 * si, 0, -0.16); set(P, 'armR', 0.8 * si, 0, 0.16);
      set(P, 'foreL', 1.35 + 0.35 * Math.max(0, -si)); set(P, 'foreR', 1.35 + 0.35 * Math.max(0, si));
      set(P, 'spine', -0.22, 0.17 * si); set(P, 'hips', 0, -0.12 * si);
      set(P, 'head', 0.16, -0.1 * si);
      set(P, 'tail', -(0.45 + 0.14 * Math.sin(ph * 2)) * Math.min(1, s.sp / 12));
      set(P, 'scarf', -(1.15 + 0.22 * Math.sin(ph * 3)), 0.15 * Math.sin(ph * 1.5));
      P[OY] = 0.05 * (1 - Math.abs(si)) - 0.03;
    },
    jump(P, s) {
      const k = clamp(0.5 - s.vy / 14, 0, 1);       // 0 = steigen, 1 = fallen
      set(P, 'legL', 1.15 * (1 - k) + 0.45 * k); set(P, 'shinL', -1.7 * (1 - k) - 0.35 * k);
      set(P, 'legR', 0.15 * (1 - k) - 0.15 * k); set(P, 'shinR', -0.55 * (1 - k) - 0.25 * k);
      set(P, 'footL', 0.3); set(P, 'footR', 0.2);
      set(P, 'armL', 0.9 * (1 - k) - 0.2 * k, 0, -0.5 - 0.7 * k); set(P, 'armR', -0.5 * (1 - k) - 0.2 * k, 0, 0.5 + 0.7 * k);
      set(P, 'foreL', 0.9); set(P, 'foreR', 0.6);
      set(P, 'spine', -0.18 + 0.1 * k); set(P, 'head', 0.18);
      set(P, 'tail', -0.9 + 0.5 * k); set(P, 'scarf', -1.3 + 0.6 * k);
    },
    slide(P, s) {
      const w = Math.sin(s.t * 18) * 0.03;
      set(P, 'body', 1.12); P[OY] = -0.47;
      set(P, 'legL', 0.42); set(P, 'shinL', -0.05); set(P, 'legR', 0.5); set(P, 'shinR', -0.75);
      set(P, 'footL', -0.4); set(P, 'footR', -0.2);
      set(P, 'armL', -1.75 + w, 0, -0.5); set(P, 'foreL', 0.15); set(P, 'armR', 0.35, 0, 0.35); set(P, 'foreR', 0.9);
      set(P, 'spine', 0.05); set(P, 'head', -0.85);
      set(P, 'tail', 0.6); set(P, 'scarf', -0.25 + w * 3);
    },
    fly(P, s) {
      const w = Math.sin(s.t * 6) * 0.08;
      set(P, 'body', -0.55);
      set(P, 'legL', -0.2 + w); set(P, 'shinL', -0.55); set(P, 'legR', -0.05 - w); set(P, 'shinR', -0.35);
      set(P, 'armL', 0.4, 0, -0.75 + w); set(P, 'armR', 0.4, 0, 0.75 - w); set(P, 'foreL', 0.6); set(P, 'foreR', 0.6);
      set(P, 'head', 0.5); set(P, 'tail', -1.1); set(P, 'scarf', -1.4 + w);
    },
    crash(P, s) {
      const u = ease(s.crashT / 0.5);
      set(P, 'body', 1.45 * u); P[OY] = -0.55 * u; P[OZ] = 0.9 * u;
      set(P, 'armL', 2.5 * u, 0, -0.6); set(P, 'armR', 2.3 * u, 0, 0.7); set(P, 'foreL', 0.3); set(P, 'foreR', 0.5);
      set(P, 'legL', 0.7 * u); set(P, 'shinL', -0.4); set(P, 'legR', 0.4 * u); set(P, 'shinR', -0.9 * u);
      set(P, 'head', -0.4 * u, 0.3 * u); set(P, 'tail', 0.5 * u); set(P, 'scarf', 0.4 * u);
    },
    trip(P, s) {
      const u = ease(s.crashT / 0.55);
      set(P, 'body', -1.45 * u); P[OY] = -0.5 * u; P[OZ] = -0.7 * u;
      set(P, 'armL', 2.6 * u, 0, -0.4); set(P, 'armR', 2.6 * u, 0, 0.4); set(P, 'foreL', 0.2); set(P, 'foreR', 0.2);
      set(P, 'legL', -0.3 * u); set(P, 'shinL', -1.1 * u); set(P, 'legR', -0.1); set(P, 'shinR', -0.6 * u);
      set(P, 'head', 0.9 * u); set(P, 'tail', -1.2 * u); set(P, 'scarf', -1.6 * u);
    },
    pit(P, s) {
      const w = Math.sin(s.t * 16);
      set(P, 'armL', 0.3, 0, -2.4 - w * 0.4); set(P, 'armR', 0.3, 0, 2.4 + w * 0.4); set(P, 'foreL', 0.4); set(P, 'foreR', 0.4);
      set(P, 'legL', 0.6 * w); set(P, 'shinL', -0.8); set(P, 'legR', -0.6 * w); set(P, 'shinR', -0.8);
      set(P, 'head', -0.5); set(P, 'scarf', 1.2); set(P, 'tail', 0.8);
    },
    caught(P, s) {
      const b = Math.sin(s.t * 3) * 0.04;
      set(P, 'armL', 0.15, 0, -2.75 + b); set(P, 'armR', 0.15, 0, 2.75 - b); set(P, 'foreL', 0.3, 0, -0.2); set(P, 'foreR', 0.3, 0, 0.2);
      set(P, 'head', -0.25 + b, 0.2 * Math.sin(s.t * 1.2)); set(P, 'spine', 0.08);
      set(P, 'legL', 0.05, 0, -0.06); set(P, 'legR', -0.05, 0, 0.06);
    },
    cheer(P, s) {
      const h = Math.abs(Math.sin(s.cheerT * 6.5));
      P[OY] = h * 0.28;
      set(P, 'armL', 0.2 * Math.sin(s.cheerT * 13), 0, -2.6); set(P, 'armR', -0.2 * Math.sin(s.cheerT * 13), 0, 2.6);
      set(P, 'foreL', 0.4); set(P, 'foreR', 0.4);
      set(P, 'legL', 0.5 * h); set(P, 'shinL', -1.0 * h); set(P, 'legR', 0.5 * h); set(P, 'shinR', -1.0 * h);
      set(P, 'head', -0.25); set(P, 'scarf', -0.6 * h); set(P, 'tail', -0.3 * h);
    },
  };

  /* Zustand von außen: Spielzustand → Ziel-Zustand + Parameter */
  function update(dt, g) {
    st.t += dt;
    st.sp = g.speed || 0;
    st.vy = g.vy || 0;
    // Gangfrequenz wächst mit dem Tempo
    st.ph += dt * (Math.PI * 2) * (g.state === 'run' ? 1.55 + st.sp * 0.07 : 0);
    if (g.state !== target) {
      if (g.state === 'crash' || g.state === 'trip') st.crashT = 0;
      if (g.state === 'cheer') st.cheerT = 0;
      target = g.state;
    }
    if (target === 'crash' || target === 'trip') st.crashT += dt;
    if (target === 'cheer') st.cheerT += dt;
    if (target === 'idle') {
      st.idleT += dt;
      if (st.idleT > (st.idleVar ? 1.6 : 4.5)) { st.idleT = 0; st.idleVar = st.idleVar ? 0 : 1 + Math.floor(Math.random() * 3); }
    } else { st.idleVar = 0; st.idleT = 0; }
    // Gewichte überblenden
    const rate = target === 'crash' || target === 'trip' || target === 'pit' ? 14 : target === 'jump' ? 11 : 8.5;
    let sum = 0;
    for (const s of STATES) { W[s] = clamp(W[s] + (s === target ? 1 : -1) * dt * rate, 0, 1); sum += W[s]; }
    pose.fill(0);
    for (const s of STATES) {
      const w = W[s] / (sum || 1);
      if (w < 0.002) continue;
      tmp.fill(0);
      POSES[s](tmp, st);
      for (let i = 0; i < NP; i++) pose[i] += tmp[i] * w;
    }
    // Additiv: Neigung beim Spurwechsel
    const lat = Math.max(-9, Math.min(9, g.lat || 0));          // Spurwechsel ≈ 13 m/s seitwärts → gedeckelt
    st.lat += (lat - st.lat) * Math.min(1, dt * 10);
    pose[IDX.body + 2] += -st.lat * 0.024; pose[IDX.body + 1] += -st.lat * 0.018;
    pose[IDX.spine + 2] += -st.lat * 0.012; pose[IDX.head + 2] += st.lat * 0.02;
    // Salto beim Super-Sprung
    if (g.flip != null) pose[IDX.body] += -Math.PI * 2 * g.flip;
    // Stolpern
    if (g.stumble > 0) {
      const u = g.stumble;
      pose[IDX.body + 2] += Math.sin(st.t * 28) * 0.22 * u; pose[IDX.spine] += 0.35 * u;
      pose[IDX.armL + 2] += -1.4 * u * (0.6 + 0.4 * Math.sin(st.t * 20)); pose[IDX.armR + 2] += 1.4 * u * (0.6 + 0.4 * Math.cos(st.t * 22));
      pose[IDX.head] += -0.3 * u;
    }
    // Landestauchung (Feder)
    st.squashV += (-st.squash * 160 - st.squashV * 14) * dt; st.squash += st.squashV * dt;
    const sq = st.squash + pose[SQ];
    // Anwenden
    for (const n of J) { const i = IDX[n]; joints[n].rotation.set(pose[i], pose[i + 1], pose[i + 2]); }
    joints.body.position.set(0, 0.78 + pose[OY] + Math.min(0, sq) * 0.4, pose[OZ]);
    joints.body.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    // Zubehör
    extras.jet.visible = !!g.jet; extras.flame.visible = !!g.jet;
    if (g.jet) extras.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
    extras.magnet.visible = !!g.magnet;
    extras.shield.visible = !!g.shield;
    if (g.shield) {
      extras.shield.rotation.y += dt * 0.8; extras.shield.rotation.x = Math.sin(st.t) * 0.2;
      const blink = g.shield < 3 ? (Math.sin(st.t * 18) > 0 ? 1 : 0.35) : 1;
      extras.shield.material.opacity = 0.26 * blink; extras.shieldWire.material.opacity = 0.8 * blink;
      extras.shield.position.y = target === 'slide' ? 0.55 : 0.95; extras.shield.scale.setScalar(target === 'slide' ? 0.8 : 1);
    }
  }
  return {
    root, joints, blob, build,
    update,
    land(hard) { st.squashV -= hard ? 2.6 : 1.5; },
    takeoff() { st.squashV += 1.2; },
    get state() { return target; },
    dispose() {
      for (const m of parts) m.geometry.dispose();
      for (const k in extras) { if (extras[k].geometry) extras[k].geometry.dispose(); if (extras[k].material) extras[k].material.dispose(); }
      mat.dispose(); glowMat.dispose(); blob.geometry.dispose(); blob.material.dispose();
      scene.remove(root); scene.remove(blob);
    },
  };
}
