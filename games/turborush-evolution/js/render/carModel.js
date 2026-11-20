/**
 * carModel.js – Low-Poly-Alltagsautos (THREE r128).
 *
 * Jede Karosserie entsteht aus Seitenprofilen (Unterbau, Fensterband, Dach),
 * die mit einer einzigen Fase extrudiert werden → klare Facetten, flach
 * schattiert, passend zur Low-Poly-Welt. Räder als Achtecke.
 * Fünf sehr verschiedene Silhouetten: Kompakt, Coupé, Monstertruck, Kleinbus, Rennwagen (offene Räder, Flügel).
 */
import { nameTagTexture } from './textures.js';
import { mergeGeos, mat4 } from './geo.js';

const T = () => globalThis.THREE;

// Seitenprofile: [z (vorn +), y]. Unterbau bis Gürtellinie, Kabine (Glas), Dach.
const BODIES = {
  hatch: {
    len: 3.75, width: 1.8, wheelR: 0.36, wheelZ: [1.18, -1.12], track: 0.8,
    lower: [[-1.86, 0.3], [1.86, 0.3], [1.92, 0.55], [1.84, 0.76], [1.0, 0.92], [-1.7, 0.98], [-1.9, 0.8], [-1.92, 0.5]],
    cabin: [[0.95, 0.9], [0.12, 1.42], [-1.42, 1.44], [-1.78, 0.96]],
    roof: [[0.2, 1.4], [-1.42, 1.42], [-1.42, 1.5], [0.12, 1.48]],
  },
  coupe: {
    len: 4.25, width: 1.86, wheelR: 0.37, wheelZ: [1.35, -1.28], track: 0.84,
    lower: [[-2.1, 0.28], [2.12, 0.28], [2.18, 0.46], [2.05, 0.62], [0.95, 0.78], [-1.6, 0.86], [-2.12, 0.84], [-2.18, 0.5]],
    cabin: [[0.85, 0.76], [-0.05, 1.2], [-0.75, 1.22], [-1.85, 0.84]],
    roof: [[-0.02, 1.18], [-0.78, 1.2], [-0.8, 1.27], [-0.05, 1.26]],
    spoiler: true,
  },
  // Monstertruck: Riesenräder, hoch gesetzte Karosserie mit Ladefläche
  monster: {
    len: 4.7, width: 1.7, wheelR: 0.82, tireW: 0.62, wheelX: 1.18, shadowW: 2.6, noArch: true, wheelZ: [1.5, -1.5], track: 0.9,
    lower: [[-2.3, 1.0], [2.25, 1.0], [2.35, 1.22], [2.25, 1.5], [1.2, 1.6], [-2.3, 1.62], [-2.36, 1.2]],
    cabin: [[1.15, 1.56], [0.62, 2.18], [-0.4, 2.2], [-0.5, 1.58]],
    roof: [[0.62, 2.16], [-0.42, 2.18], [-0.42, 2.28], [0.6, 2.26]],
    bed: true, bedY: 1.9, bedZ: -1.45, bedTailZ: -2.3,
    extras: [
      { w: 0.12, h: 0.12, d: 4.2, x: -0.55, y: 0.86, z: 0, trim: true }, { w: 0.12, h: 0.12, d: 4.2, x: 0.55, y: 0.86, z: 0, trim: true }, { w: 2.1, h: 0.1, d: 0.1, x: 0, y: 0.8, z: 1.5, trim: true }, { w: 2.1, h: 0.1, d: 0.1, x: 0, y: 0.8, z: -1.5, trim: true },   // Rahmenholme
      { w: 1.5, h: 0.1, d: 0.1, x: 0, y: 2.34, z: 0.5, trim: true },                                                                      // Lichtbalken
    ],
  },
  van: {
    len: 4.5, width: 1.9, wheelR: 0.38, wheelZ: [1.42, -1.38], track: 0.84,
    lower: [[-2.22, 0.34], [2.2, 0.34], [2.28, 0.62], [2.18, 0.92], [1.55, 1.0], [-2.2, 1.04], [-2.28, 0.6]],
    cabin: [[1.5, 0.98], [0.82, 1.78], [-2.05, 1.8], [-2.18, 1.0]],
    roof: [[0.84, 1.76], [-2.05, 1.78], [-2.05, 1.92], [0.8, 1.9]],
    extras: [{ w: 1.5, h: 0.05, d: 2.2, x: 0, y: 1.97, z: -0.7, trim: true }],   // Dachgepäckträger
  },
  // Rennwagen: offene Räder, schmale Spitze, Front- und Heckflügel
  racer: {
    len: 5.0, width: 1.0, wheelR: 0.42, tireW: 0.52, wheelX: 1.08, shadowW: 2.8, noArch: true, noRoof: true, wheelZ: [1.7, -1.55], track: 0.9,
    lower: [[-2.1, 0.22], [2.55, 0.22], [2.62, 0.36], [1.2, 0.52], [-0.2, 0.74], [-1.5, 0.78], [-2.1, 0.62]],
    cabin: [[0.45, 0.56], [0.12, 0.98], [-0.45, 1.0], [-0.85, 0.68]],
    extras: [
      { w: 2.1, h: 0.06, d: 0.55, x: 0, y: 0.26, z: 2.5 }, { w: 0.06, h: 0.2, d: 0.6, x: -1.02, y: 0.34, z: 2.5, trim: true }, { w: 0.06, h: 0.2, d: 0.6, x: 1.02, y: 0.34, z: 2.5, trim: true },   // Frontflügel
      { w: 1.7, h: 0.07, d: 0.6, x: 0, y: 1.2, z: -2.0 }, { w: 0.07, h: 0.5, d: 0.62, x: -0.85, y: 1.0, z: -2.0, trim: true }, { w: 0.07, h: 0.5, d: 0.62, x: 0.85, y: 1.0, z: -2.0, trim: true },     // Heckflügel
      { w: 0.1, h: 0.42, d: 0.1, x: 0, y: 0.95, z: -1.95, trim: true },
      { w: 0.5, h: 0.34, d: 1.2, x: -0.78, y: 0.44, z: 0.1 }, { w: 0.5, h: 0.34, d: 1.2, x: 0.78, y: 0.44, z: 0.1 },                                                                          // Seitenkästen
    ],
  },
};

let shared = null;
function sharedAssets() {
  const THREE = T();
  if (shared) return shared;
  shared = {
    glass: new THREE.MeshPhongMaterial({ color: 0x2a3a4e, specular: 0x8aa2bc, shininess: 70, flatShading: true }),
    trim: new THREE.MeshPhongMaterial({ color: 0x2c2e35, specular: 0x333333, shininess: 20, flatShading: true }),
    wheel: new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x555555, shininess: 40, flatShading: true }),
    head: new THREE.MeshBasicMaterial({ color: 0xfff6d8 }),
    tail: new THREE.MeshBasicMaterial({ color: 0xff3b3b }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }),
    shield: new THREE.MeshPhongMaterial({ color: 0x8fe3ff, emissive: 0x2a7fb0, transparent: true, opacity: 0.28, shininess: 140, depthWrite: false, side: THREE.DoubleSide, flatShading: true }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    flameCore: new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    geoCache: new Map(),
  };
  // weicher Schattenfleck
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(0.6, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  shared.shadow.map = new THREE.CanvasTexture(c);
  shared.shadow.opacity = 0.55;
  return shared;
}

function extrudeProfile(points, width, bevel) {
  const THREE = T();
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? shape.lineTo(z, y) : shape.moveTo(z, y)));
  shape.closePath();
  // Eine Fasenstufe → klare Facetten statt runder Kanten
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, width - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 1, curveSegments: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Unterbau-Profil mit ausgeschnittenen Radläufen (Räder sitzen in der Karosserie). */
function archedLower(B) {
  const pts = B.lower;
  const yb = pts[0][1];
  const out = [pts[0]];
  const r = B.wheelR + 0.08, cy = B.wheelR;
  const delta = Math.asin(Math.max(-1, Math.min(1, (cy - yb) / r)));
  const wheels = B.wheelZ.slice().sort((a, b) => a - b);
  for (const zc of wheels) {
    const steps = 5;
    for (let k = 0; k <= steps; k++) {
      const phi = Math.PI + delta - (Math.PI + 2 * delta) * (k / steps);
      out.push([zc + r * Math.cos(phi), cy + r * Math.sin(phi)]);
    }
  }
  for (let i = 1; i < pts.length; i++) out.push(pts[i]);
  return out;
}

function bodyGeos(typeId) {
  const THREE = T();
  const key = typeId;
  const S = shared;
  if (S.geoCache.has(key)) return S.geoCache.get(key);
  const B = BODIES[typeId] || BODIES.hatch;
  const g = {
    lower: extrudeProfile(B.noArch ? B.lower : archedLower(B), B.width, 0.14),
    sill: new THREE.BoxGeometry(B.width + 0.02, 0.1, Math.abs(B.wheelZ[0] - B.wheelZ[1]) - (B.wheelR + 0.08) * 2 - 0.05),
    cabin: extrudeProfile(B.cabin, Math.max(0.3, B.width - 0.26), 0.1),
    roof: B.roof ? extrudeProfile(B.roof, B.width - 0.2, 0.07) : null,
    bumper: new THREE.BoxGeometry(B.width + 0.04, 0.2, 0.28),
    lamp: new THREE.BoxGeometry(0.42, 0.13, 0.08),
    tire: new THREE.CylinderGeometry(B.wheelR, B.wheelR, B.tireW || 0.3, 8),
    rim: new THREE.CylinderGeometry(B.wheelR * 0.6, B.wheelR * 0.6, (B.tireW || 0.3) + 0.02, 6),
    spoke: new THREE.BoxGeometry(B.wheelR * 1.05, (B.tireW || 0.3) + 0.03, 0.09),
    mirror: new THREE.BoxGeometry(0.22, 0.14, 0.12),
    shadow: new THREE.PlaneGeometry((B.shadowW || B.width) + 0.9, B.len + 0.9),
    shield: new THREE.IcosahedronGeometry(Math.max(2.6, B.len * 0.62), 1),
    flame: new THREE.ConeGeometry(0.14, 0.9, 5),
  };
  if (B.bed) {
    g.bedWall = new THREE.BoxGeometry(0.1, 0.42, Math.abs((B.bedTailZ || -2.25) - (B.bedZ || -1.38)) * 2 - 0.1);
    g.bedTail = new THREE.BoxGeometry(B.width - 0.1, 0.42, 0.1);
  }
  if (B.spoiler) g.spoiler = new THREE.BoxGeometry(B.width - 0.3, 0.06, 0.3);
  S.geoCache.set(key, g);
  return g;
}

function mergedGeos(typeId, B, G) {
  const THREE = T();
  const S = shared;
  const key = 'm:' + typeId;
  if (S.geoCache.has(key)) return S.geoCache.get(key);
  const frontZ = B.lower.reduce((m, p) => Math.max(m, p[0]), -9);
  const rearZ = B.lower.reduce((m, p) => Math.min(m, p[0]), 9);
  const lowY = B.lower[0][1];
  const lampY = lowY + 0.32, hx = B.width / 2 - 0.32;
  const mirrorZ = B.cabin[0][0] - 0.12, mirrorY = B.cabin[0][1] + 0.12;
  const paint = [
    { geo: G.lower },
    { geo: G.mirror, matrix: mat4(-(B.width / 2 + 0.06), mirrorY, mirrorZ) },
    { geo: G.mirror, matrix: mat4(B.width / 2 + 0.06, mirrorY, mirrorZ) },
  ];
  const trim = [
    { geo: G.sill, matrix: mat4(0, lowY + 0.06, (B.wheelZ[0] + B.wheelZ[1]) / 2) },
    { geo: G.bumper, matrix: mat4(0, lowY + 0.08, frontZ + 0.02) },
    { geo: G.bumper, matrix: mat4(0, lowY + 0.08, rearZ - 0.02) },
  ];
  if (G.roof) paint.push({ geo: G.roof });
  if (G.bedWall) {
    const bedY = B.bedY || 1.1 + 0.2, bz = B.bedZ || -1.38, tz = B.bedTailZ || -2.25;
    paint.push({ geo: G.bedWall, matrix: mat4(-(B.width / 2 - 0.08), bedY, bz) }, { geo: G.bedWall, matrix: mat4(B.width / 2 - 0.08, bedY, bz) }, { geo: G.bedTail, matrix: mat4(0, bedY, tz) });
    trim.push({ geo: new THREE.BoxGeometry(B.width - 0.2, 0.06, 0.06), matrix: mat4(0, bedY + 0.45, -0.45) });
  }
  for (const e of B.extras || []) (e.trim ? trim : paint).push({ geo: new THREE.BoxGeometry(e.w, e.h, e.d), matrix: mat4(e.x, e.y, e.z) });
  if (G.spoiler) trim.push({ geo: G.spoiler, matrix: mat4(0, 0.94, rearZ + 0.12) });
  const wheelParts = [
    { geo: G.tire, matrix: mat4(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x1d1d22 },
    { geo: G.rim, matrix: mat4(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0xc9ccd4 },
    { geo: G.spoke, matrix: mat4(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x2c2e35 },
    { geo: G.spoke, matrix: mat4(0, 0, 0, 0, 1, 1, 1, Math.PI / 2, Math.PI / 2), color: 0x2c2e35 },
  ];
  const out = {
    paint: mergeGeos(paint),
    glass: mergeGeos([{ geo: G.cabin }]),
    trim: mergeGeos(trim),
    head: mergeGeos([{ geo: G.lamp, matrix: mat4(-hx, lampY, frontZ + 0.07) }, { geo: G.lamp, matrix: mat4(hx, lampY, frontZ + 0.07) }]),
    tail: mergeGeos([{ geo: G.lamp, matrix: mat4(-hx, lampY + 0.05, rearZ - 0.07) }, { geo: G.lamp, matrix: mat4(hx, lampY + 0.05, rearZ - 0.07) }]),
    wheel: mergeGeos(wheelParts),
  };
  S.geoCache.set(key, out);
  return out;
}

/**
 * createCarModel(typeId, colorHex, { envMap, name, showName, quality })
 * → { root, update(state, dt, time), dispose(), setName() }
 */
export function createCarModel(typeId, colorHex, opts = {}) {
  const THREE = T();
  const S = sharedAssets();
  if (!BODIES[typeId]) typeId = ({ sedan: 'hatch', pickup: 'monster' })[typeId] || 'hatch';
  const B = BODIES[typeId];
  const G = bodyGeos(typeId);
  const paint = new THREE.MeshPhongMaterial({ color: colorHex, specular: 0x4a4a55, shininess: 45, flatShading: true });
  const tail = S.tail.clone();

  const root = new THREE.Group();        // Position + Ausrichtung an der Fahrbahn
  const chassis = new THREE.Group();     // Gieren (inkl. Drift-/Dreher-Versatz)
  const body = new THREE.Group();        // Neigen/Rollen/Federn
  root.add(chassis); chassis.add(body);

  // Teile je Material zu einer Geometrie zusammengefasst (pro Typ einmal) → wenige Zeichenaufrufe
  const M = mergedGeos(typeId, B, G);
  const mk = (geo, mat) => { const m = new THREE.Mesh(geo, mat); body.add(m); m.castShadow = !!opts.shadows; return m; };
  mk(M.paint, paint);
  mk(M.glass, S.glass);
  mk(M.trim, S.trim).castShadow = false;
  mk(M.head, S.head).castShadow = false;
  mk(M.tail, tail).castShadow = false;
  const lowY = B.lower[0][1];
  const rearZ = B.lower.reduce((m, p) => Math.min(m, p[0]), 9);
  const tl1 = null, tl2 = null;

  // Räder (ein Mesh je Rad: Reifen, Felge, Speichen mit Vertex-Farben)
  const wheels = [], steer = [];
  const wx = B.wheelX != null ? B.wheelX : B.width / 2 - 0.2;
  for (const z of B.wheelZ) {
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * wx, B.wheelR, z);
      const spin = new THREE.Mesh(M.wheel, S.wheel);
      pivot.add(spin);
      chassis.add(pivot);
      wheels.push({ pivot, spin, baseY: B.wheelR, front: z > 0, side: sx });
      if (z > 0) steer.push(pivot);
    }
  }

  // Schattenfleck (folgt der Fahrbahn, nicht dem Sprung)
  const shadow = new THREE.Mesh(G.shadow, S.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = 3;

  // Schutzblase
  const shield = new THREE.Mesh(G.shield, S.shield);
  shield.position.y = 0.9;
  shield.visible = false;
  root.add(shield);

  // Boost-Flammen am Heck
  const flames = [];
  for (const sx of [-0.45, 0.45]) {
    const f = new THREE.Group();
    const outer = new THREE.Mesh(G.flame, S.flame); outer.rotation.x = -Math.PI / 2;
    const inner = new THREE.Mesh(G.flame, S.flameCore); inner.rotation.x = -Math.PI / 2; inner.scale.set(0.55, 0.6, 0.55);
    f.add(outer, inner);
    f.position.set(sx, lowY + 0.12, rearZ - 0.25);
    f.visible = false;
    body.add(f);
    flames.push(f);
  }

  // Namensschild
  let tag = null;
  function setName(name, colorCss) {
    if (tag) { body.remove(tag); tag.material.map.dispose(); tag.material.dispose(); tag = null; }
    if (!name) return;
    const tex = nameTagTexture(name, colorCss);
    const m = new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, sizeAttenuation: false });
    tag = new THREE.Sprite(m);
    tag.scale.set(0.16, 0.04, 1);
    tag.position.set(0, 2.9, 0);
    tag.renderOrder = 10;
    root.add(tag);
  }
  if (opts.name) setName(opts.name, opts.nameColor);

  const st = { wheelAng: 0, pitch: 0, roll: 0, squash: 0, bob: 0, visYaw: 0, upX: 0, upY: 1, upZ: 0, airT: 0 };
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const up = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);

  /**
   * update(s, dt, time): s = { x,y,z,yaw, nx,ny,nz, grounded, vF, steer, accel, lat, drift:{on,dir,level}, spin, spinDur, boost, shield, invuln, surfY, visible }
   */
  function update(s, dt, time) {
    root.visible = s.visible !== false;
    // Normale glätten. Erst bei echtem Flug (> 0,25 s) langsam zur Senkrechten – kurzer
    // Bodenverlust lässt das Auto an der Fahrbahn ausgerichtet (kein Kippeln in Steilkurven).
    st.airT = s.grounded ? 0 : st.airT + dt;
    const flying = st.airT > 0.25;
    const k = 1 - Math.exp(-(flying ? 2.5 : 16) * dt);
    if (!flying && s.nx != null) { st.tnx = s.nx; st.tny = s.ny; st.tnz = s.nz; }
    const tx = flying ? 0 : (st.tnx ?? 0), ty = flying ? 1 : (st.tny ?? 1), tz = flying ? 0 : (st.tnz ?? 0);
    st.upX += (tx - st.upX) * k; st.upY += (ty - st.upY) * k; st.upZ += (tz - st.upZ) * k;
    up.set(st.upX, st.upY, st.upZ).normalize();
    root.position.set(s.x, s.y, s.z);
    q1.setFromUnitVectors(yAxis, up);
    root.quaternion.copy(q1);
    // Gieren relativ zur Normale
    let vis = s.yaw;
    // Karosseriewinkel: aus der Physik (eigene Autos/Bots) oder aus dem Drift-Flag (entfernte Fahrer)
    const slipT = s.slip != null ? s.slip : (s.drift && s.drift.on ? -s.drift.dir * 0.4 : 0);
    st.visYaw += (slipT - st.visYaw) * Math.min(1, dt * (s.slip != null ? 30 : 7));
    let spinAng = 0;
    if (s.spin > 0 && s.spinDur > 0) spinAng = (1 - s.spin / s.spinDur) * Math.PI * 2 * (s.spinDur > 1.2 ? 2 : 1);
    q2.setFromAxisAngle(yAxis, vis + st.visYaw + spinAng);
    chassis.quaternion.copy(q2);
    // Neigen/Rollen aus Beschleunigung und Querbeschleunigung
    const tp = Math.max(-0.07, Math.min(0.07, -(s.accel || 0) * 0.004));
    const tr = Math.max(-0.08, Math.min(0.08, (s.lat || 0) * 0.006 + (s.drift && s.drift.on ? s.drift.dir * 0.04 : 0)));
    st.pitch += (tp - st.pitch) * Math.min(1, dt * 6);
    st.roll += (tr - st.roll) * Math.min(1, dt * 6);
    if (s.grounded && st.wasFlying) st.squash = 0.12;
    st.wasFlying = flying;
    st.squash += (0 - st.squash) * Math.min(1, dt * 7);
    body.rotation.set(st.pitch, 0, st.roll);
    body.position.y = -st.squash * 0.5 + (s.boost ? Math.sin(time * 40) * 0.008 : 0);
    // Räder
    st.wheelAng += (s.vF || 0) * dt / B.wheelR;
    for (const w of wheels) {
      w.spin.rotation.x = st.wheelAng;
      w.pivot.position.y = w.baseY + (flying ? -0.08 : 0);
    }
    for (const p of steer) p.rotation.y = -(s.steer || 0) * 0.42;
    // Effekte
    shield.visible = s.shield > 0;
    if (shield.visible) { const sc = 1 + Math.sin(time * 6) * 0.03; shield.scale.set(sc, sc * 0.72, sc); S.shield.opacity = 0.2 + Math.sin(time * 3) * 0.05; }
    const showFlame = !!s.boost;
    for (const f of flames) {
      f.visible = showFlame;
      if (showFlame) { const l = 0.8 + Math.random() * 0.6; f.scale.set(1, 1, l * (s.boostPower ? 0.7 + s.boostPower * 1.5 : 1)); }
    }
    const brake = (s.accel || 0) < -12;
    tail.color.setHex(brake ? 0xff6a6a : 0xc42626);
    // Blinken bei Unverwundbarkeit
    if (s.invuln > 0 && !(s.shield > 0)) chassis.visible = Math.floor(time * 14) % 2 === 0; else chassis.visible = true;
    void tl1; void tl2;
  }

  function placeShadow(x, y, z, nx, ny, nz, yaw, height) {
    shadow.position.set(x, y + 0.06, z);
    up.set(nx, ny, nz);
    q1.setFromUnitVectors(yAxis, up);
    q2.setFromAxisAngle(yAxis, yaw);
    shadow.quaternion.copy(q1).multiply(q2);
    shadow.rotateX(-Math.PI / 2);
    const f = Math.max(0.35, 1 - height * 0.08);
    shadow.scale.set(f, f, 1);
    S.shadow.opacity = 0.55;
  }

  function dispose() {
    paint.dispose(); tail.dispose();
    if (tag) { tag.material.map.dispose(); tag.material.dispose(); }
    root.parent && root.parent.remove(root);
    shadow.parent && shadow.parent.remove(shadow);
  }

  return { root, shadow, update, placeShadow, setName, dispose, paint, dims: B, get tag() { return tag; } };
}

export const CAR_BODIES = BODIES;
