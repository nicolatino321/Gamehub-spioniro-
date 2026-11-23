/**
 * pickups.js – Münzen (ein InstancedMesh, nur sichtbare werden jedes Bild gesetzt), fliegende Münzen
 * beim Magneten und die Power-up-Modelle (Pool je Typ) mit Leuchtring, Schweben und Drehen.
 */
import { GB } from '../../../minigolf/js/render/gb.js';
import { VIEW_AHEAD } from '../core/const.js';

const THREE = globalThis.THREE;
function m4(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

function coinGeo() {
  const g = new GB();
  // Münze: achteckige Scheibe mit Rand und eingeprägtem „S“-Rhombus
  g.add(new THREE.CylinderGeometry(0.34, 0.34, 0.09, 10), m4(0, 0, 0, 1, 1, 1, Math.PI / 2), 0xffc93a);
  g.add(new THREE.CylinderGeometry(0.25, 0.25, 0.11, 10), m4(0, 0, 0, 1, 1, 1, Math.PI / 2), 0xffe27a);
  g.add(new THREE.OctahedronGeometry(0.13), m4(0, 0, 0, 0.8, 1, 0.55), 0xe8a816);
  return g.build();
}

function itemModel(type) {
  const g = new GB(), gl = new GB();
  if (type === 'magnet') {
    g.add(new THREE.TorusGeometry(0.32, 0.12, 6, 12, Math.PI), m4(0, 0.05, 0, 1, 1, 1, 0, 0, Math.PI), 0xff4d5e);
    for (const s of [-1, 1]) g.box(s * 0.32, -0.05, 0, 0.125, 0.13, 0.125, 0, 0xe9ecf2);
  } else if (type === 'shield') {
    const pts = [[0, 0.42], [0.36, 0.3], [0.32, -0.1], [0, -0.45], [-0.32, -0.1], [-0.36, 0.3]];
    for (const z of [0.07, -0.07]) for (let i = 0; i < 6; i++) { const a = pts[i], b = pts[(i + 1) % 6]; if (z > 0) g.tri([0, 0, z], [a[0], a[1], z], [b[0], b[1], z], i % 2 ? 0x3fa7ff : 0x5bb8ff); else g.tri([0, 0, z], [b[0], b[1], z], [a[0], a[1], z], 0x2f8fe0); }
    for (let i = 0; i < 6; i++) { const a = pts[i], b = pts[(i + 1) % 6]; g.quad([a[0], a[1], 0.07], [a[0], a[1], -0.07], [b[0], b[1], -0.07], [b[0], b[1], 0.07], 0xe9ecf2); }
    g.add(new THREE.OctahedronGeometry(0.12), m4(0, 0.03, 0.08, 1, 1, 0.4), 0xffffff);
  } else if (type === 'jetpack') {
    for (const s of [-1, 1]) { g.cyl(s * 0.16, 0, -0.32, 0.3, 0.13, 8, 0xc9d1dc, 0xff8f3d); g.cyl(s * 0.16, 0, -0.42, -0.32, 0.09, 8, 0x5a6378, null, 0.13); }
    g.box(0, 0, -0.12, 0.12, 0.25, 0.08, 0, 0x5a6378);
    for (const s of [-1, 1]) gl.add(new THREE.ConeGeometry(0.08, 0.25, 6), m4(s * 0.16, -0.55, 0, 1, 1, 1, Math.PI), 0xffb13d);
  } else if (type === 'boost') {
    const r0 = 0.42, r1 = 0.18;
    for (let i = 0; i < 10; i++) {
      const a0 = i / 10 * Math.PI * 2 + Math.PI / 2, a1 = (i + 1) / 10 * Math.PI * 2 + Math.PI / 2;
      const ra = i % 2 ? r1 : r0, rb = i % 2 ? r0 : r1;
      const A = [Math.cos(a0) * ra, Math.sin(a0) * ra], B = [Math.cos(a1) * rb, Math.sin(a1) * rb];
      g.tri([0, 0, 0.1], [A[0], A[1], 0], [B[0], B[1], 0], 0xffd23f); g.tri([0, 0, -0.1], [B[0], B[1], 0], [A[0], A[1], 0], 0xf0b820);
    }
    gl.box(0, 0, 0.11, 0.09, 0.025, 0.01, 0.785, 0xb5520a); gl.box(0, 0, 0.11, 0.09, 0.025, 0.01, -0.785, 0xb5520a);
  } else if (type === 'superjump') {
    // Sprungfeder mit Schuh
    for (let k = 0; k < 5; k++) g.add(new THREE.TorusGeometry(0.17, 0.035, 4, 10), m4(0, -0.35 + k * 0.1, 0, 1, 1, 1, Math.PI / 2), 0x3ddc84);
    g.box(0, 0.22, -0.04, 0.17, 0.11, 0.3, 0, 0x2b2152, 0x3ddc84); g.box(0, 0.12, -0.04, 0.18, 0.03, 0.31, 0, 0xffffff);
  } else if (type === 'box') {
    // Agentenkoffer
    g.box(0, 0, 0, 0.42, 0.3, 0.12, 0, 0x3d2f73, 0x4c3c8a);
    g.add(new THREE.TorusGeometry(0.1, 0.03, 4, 8, Math.PI), m4(0, 0.3, 0), 0x2b2152);
    for (const s of [-1, 1]) g.box(s * 0.22, 0.17, 0.13, 0.05, 0.04, 0.02, 0, 0xffd23f);
    g.box(0, 0, 0.125, 0.43, 0.025, 0.01, 0, 0xffd23f);
    gl.add(new THREE.OctahedronGeometry(0.06), m4(0, -0.06, 0.14, 1, 1, 0.3), 0x2ee6ff);
  }
  return { lit: g.build(), glow: gl.count ? gl.build() : null };
}
const ITEM_COL = { magnet: 0xff4d5e, shield: 0x3fa7ff, jetpack: 0xff8f3d, boost: 0xffd23f, superjump: 0x3ddc84, box: 0x9b6bff };

export function createPickups(world, run, quality) {
  const CAP = 260;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x6a4a00 });
  const geo = coinGeo();
  const coins = new THREE.InstancedMesh(geo, mat, CAP);
  coins.frustumCulled = false; coins.count = 0; coins.castShadow = quality === 'high';
  world.add(coins);
  const fly = new THREE.InstancedMesh(geo, mat, 40);
  fly.frustumCulled = false; fly.count = 0; world.add(fly);
  const flying = [];
  const dummy = new THREE.Object3D();

  const litMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x222222 });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const ringGeo = new THREE.RingGeometry(0.42, 0.56, 24); ringGeo.rotateX(-Math.PI / 2);
  const models = {}, pools = {}, active = new Map();
  function getModel(type) {
    if (!models[type]) models[type] = itemModel(type);
    if (!pools[type]) pools[type] = [];
    if (pools[type].length) return pools[type].pop();
    const M = models[type], g = new THREE.Group();
    const body = new THREE.Group(); g.add(body);
    body.add(new THREE.Mesh(M.lit, litMat));
    if (M.glow) body.add(new THREE.Mesh(M.glow, glowMat));
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: ITEM_COL[type], transparent: true, opacity: 0.55, depthWrite: false }));
    ring.position.y = -0.85; g.add(ring);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 8), new THREE.MeshBasicMaterial({ color: ITEM_COL[type], transparent: true, opacity: 0.16, depthWrite: false }));
    g.add(halo);
    g.userData = { type, body, ring, halo };
    return g;
  }

  return {
    update(t, dt) {
      const P = run.P;
      const p = P.d;
      let n = 0;
      const spin = t * 3.2;
      const place = (list) => {
        for (let i = 0; i < list.length && n < CAP; i++) {
          const c = list[i];
          if (c.d > p + VIEW_AHEAD) break;
          if (c.taken || c.d < p - 3) continue;
          dummy.position.set(c.x, c.y + Math.sin(t * 3 + c.d * 0.4) * 0.06, -c.d);
          dummy.rotation.set(0, spin + c.d * 0.25, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix(); coins.setMatrixAt(n++, dummy.matrix);
        }
      };
      place(run.gen.coins); place(run.R.sky);
      coins.count = n; coins.instanceMatrix.needsUpdate = true;
      // fliegende Münzen (Magnet)
      let k = 0;
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i]; f.t += dt;
        const u = Math.min(1, f.t / 0.22);
        if (u >= 1) { flying.splice(i, 1); continue; }
        const x = f.x + (P.x - f.x) * u, y = f.y + (P.y + 1 - f.y) * u + Math.sin(u * Math.PI) * 0.6, d = f.d + (P.d + 0.3 - f.d) * u;
        dummy.position.set(x, y, -d); dummy.rotation.set(0, spin * 2, 0); dummy.scale.setScalar(1 - u * 0.5);
        dummy.updateMatrix(); if (k < 40) fly.setMatrixAt(k++, dummy.matrix);
      }
      fly.count = k; fly.instanceMatrix.needsUpdate = true;
      // Power-ups
      const seen = new Set();
      for (const it of run.gen.items) {
        if (it.d > p + VIEW_AHEAD) break;
        if (it.taken || it.d < p - 3) continue;
        seen.add(it);
        let g = active.get(it);
        if (!g) { g = getModel(it.type); active.set(it, g); world.add(g); }
        g.position.set(it.x, it.y + Math.sin(t * 2.6 + it.d) * 0.12, -it.d);
        g.userData.body.rotation.y = t * 2;
        g.userData.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.08);
        g.userData.halo.scale.setScalar(1 + Math.sin(t * 5 + 1) * 0.07);
      }
      for (const [it, g] of active) if (!seen.has(it)) { world.remove(g); pools[g.userData.type].push(g); active.delete(it); }
    },
    flyCoin(c) { if (flying.length < 40) flying.push({ x: c.x, y: c.y, d: c.d, t: 0 }); },
    clear() { for (const [it, g] of active) { world.remove(g); pools[g.userData.type].push(g); } active.clear(); flying.length = 0; coins.count = 0; },
    setRun(r) { run = r; this.clear(); },
    /** Einzelmodell für Menüs/HUD-Vorschau. */
    model: getModel,
    dispose() {
      this.clear(); world.remove(coins); world.remove(fly); geo.dispose(); mat.dispose(); coins.dispose(); fly.dispose();
      for (const k in models) { models[k].lit.dispose(); if (models[k].glow) models[k].glow.dispose(); }
      for (const k in pools) for (const g of pools[k]) g.traverse(o => { if (o.material && o !== g) o.material.dispose?.(); });
      ringGeo.dispose(); litMat.dispose(); glowMat.dispose();
    },
  };
}
export { ITEM_COL };
