/**
 * carModel.js – Low-Poly-Rennwagen für Turbo Rush (THREE r128).
 *
 * Formel-Silhouette aus wenigen Grundkörpern: Monocoque als extrudiertes
 * Seitenprofil, Seitenkästen, Front- und Heckflügel, Fahrerhelm, freistehende
 * Achtkant-Räder. Teile je Material zusammengeführt (wenige Zeichenaufrufe).
 * opts.ghost: durchscheinend, ohne Schatten (Bestzeit-Geist / Online-Gegner).
 *
 * Schnittstelle wie Evolution: { root, shadow, update, placeShadow, setName, dispose, paint, dims, tag }.
 */
import { nameTagTexture } from './textures.js';
import { mergeGeos, mat4 } from './geo.js';

const T = () => globalThis.THREE;

const DIMS = { len: 4.5, width: 2.05, wheelR: 0.38, wheelZ: [1.42, -1.36] };

let shared = null;
function sharedAssets() {
  const THREE = T();
  if (shared) return shared;
  // Monocoque: Seitenprofil (z vorn +, y), extrudiert über die Breite
  const prof = [[2.3, 0.2], [2.3, 0.3], [1.2, 0.5], [0.45, 0.66], [0.1, 0.8], [-0.55, 0.86], [-1.3, 0.74], [-2.05, 0.56], [-2.1, 0.22], [-0.2, 0.16]];
  const shape = new THREE.Shape();
  prof.forEach(([z, y], i) => (i ? shape.lineTo(z, y) : shape.moveTo(z, y)));
  shape.closePath();
  const mono = new THREE.ExtrudeGeometry(shape, { depth: 0.78, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 1, curveSegments: 1 });
  mono.translate(0, 0, -0.39); mono.rotateY(-Math.PI / 2);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const paintParts = [
    { geo: mono },
    // Seitenkästen (keilförmig: vorn schmaler)
    { geo: box(0.5, 0.42, 1.55), matrix: mat4(-0.68, 0.4, -0.25, 0.06) },
    { geo: box(0.5, 0.42, 1.55), matrix: mat4(0.68, 0.4, -0.25, -0.06) },
    // Endplatten der Flügel
    { geo: box(0.06, 0.32, 0.55), matrix: mat4(-1.0, 0.3, 2.12) },
    { geo: box(0.06, 0.32, 0.55), matrix: mat4(1.0, 0.3, 2.12) },
    { geo: box(0.06, 0.52, 0.62), matrix: mat4(-0.82, 1.0, -2.05) },
    { geo: box(0.06, 0.52, 0.62), matrix: mat4(0.82, 1.0, -2.05) },
    // Motorabdeckung-Finne
    { geo: box(0.06, 0.3, 1.0), matrix: mat4(0, 0.98, -1.2) },
  ];
  const trimParts = [
    { geo: box(2.0, 0.06, 0.5), matrix: mat4(0, 0.2, 2.15) },             // Frontflügel
    { geo: box(1.62, 0.07, 0.55), matrix: mat4(0, 1.18, -2.05, 0, 1, 1, 1, -0.12) }, // Heckflügel oben
    { geo: box(1.62, 0.05, 0.4), matrix: mat4(0, 0.92, -2.12, 0, 1, 1, 1, -0.2) },   // Heckflügel unten
    { geo: box(0.08, 0.5, 0.08), matrix: mat4(-0.3, 0.75, -1.92) },
    { geo: box(0.08, 0.5, 0.08), matrix: mat4(0.3, 0.75, -1.92) },
    { geo: box(1.7, 0.08, 3.2), matrix: mat4(0, 0.12, -0.1) },            // Unterboden
    { geo: box(0.07, 0.07, 1.2), matrix: mat4(-0.9, 0.36, 1.35, 0.3) },   // Querlenker vorn
    { geo: box(0.07, 0.07, 1.2), matrix: mat4(0.9, 0.36, 1.35, -0.3) },
    { geo: box(0.07, 0.07, 1.1), matrix: mat4(-0.88, 0.38, -1.35, -0.3) }, // hinten
    { geo: box(0.07, 0.07, 1.1), matrix: mat4(0.88, 0.38, -1.35, 0.3) },
  ];
  const accentParts = [
    { geo: new THREE.IcosahedronGeometry(0.24, 1), matrix: mat4(0, 0.98, -0.1, 0, 1, 1.05, 1.1), color: 0xf4f1ea }, // Helm
    { geo: box(0.36, 0.1, 0.08), matrix: mat4(0, 1.0, 0.14), color: 0x2b2540 },                                    // Visier
    { geo: box(0.82, 0.04, 0.26), matrix: mat4(0, 0.885, -1.0), color: 0xf4f1ea },                                // Streifen
    { geo: box(0.05, 0.06, 0.9), matrix: mat4(0, 0.69, 0.95, 0, 1, 1, 1, -0.2), color: 0xf4f1ea },                // Nasenstreifen
    { geo: box(0.08, 0.32, 0.08), matrix: mat4(0, 1.02, 0.42), color: 0x2b2540 },                                  // Bügel
  ];
  const wheelParts = [
    { geo: new THREE.CylinderGeometry(1, 1, 1, 8), matrix: mat4(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x1d1d22 },
    { geo: new THREE.CylinderGeometry(0.55, 0.55, 1.04, 6), matrix: mat4(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0xc9ccd4 },
    { geo: box(0.9, 1.06, 0.12), matrix: mat4(0, 0, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x2c2e35 },
  ];
  shared = {
    paintGeo: mergeGeos(paintParts, { flat: true }),
    trimGeo: mergeGeos(trimParts, { flat: true }),
    accentGeo: mergeGeos(accentParts, { flat: true }),
    wheelGeo: mergeGeos(wheelParts, { flat: true }),
    shadowGeo: new THREE.PlaneGeometry(DIMS.width + 0.7, DIMS.len + 0.6),
    trim: new THREE.MeshPhongMaterial({ color: 0x24242b, specular: 0x333333, shininess: 25, flatShading: true }),
    accent: new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x555555, shininess: 40, flatShading: true }),
    wheel: new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x444444, shininess: 30, flatShading: true }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }),
  };
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(0.6, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  shared.shadow.map = new THREE.CanvasTexture(c);
  return shared;
}

export function createCarModel(typeId, colorHex, opts = {}) {
  const THREE = T();
  const S = sharedAssets();
  const ghost = !!opts.ghost;
  const ghostMat = m => { if (ghost) { m.transparent = true; m.opacity = opts.ghostOpacity ?? 0.42; m.depthWrite = false; } return m; };
  const paint = ghostMat(new THREE.MeshPhongMaterial({ color: colorHex, specular: 0x4a4a55, shininess: 45, flatShading: true }));
  const trim = ghost ? ghostMat(S.trim.clone()) : S.trim;
  const accent = ghost ? ghostMat(S.accent.clone()) : S.accent;
  const wheelMat = ghost ? ghostMat(S.wheel.clone()) : S.wheel;
  const own = ghost ? [trim, accent, wheelMat] : [];

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  const body = new THREE.Group();
  root.add(chassis); chassis.add(body);
  const mk = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = !ghost && !!opts.shadows && shadow; body.add(m); return m; };
  mk(S.paintGeo, paint); mk(S.trimGeo, trim); mk(S.accentGeo, accent, false);

  const wheels = [], steer = [];
  for (const [z, r, w, x] of [[DIMS.wheelZ[0], 0.36, 0.34, 0.97], [DIMS.wheelZ[1], 0.4, 0.42, 0.95]]) {
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * x, r, z);
      const spin = new THREE.Mesh(S.wheelGeo, wheelMat);
      spin.scale.set(w, r, r);     // Zylinderachse liegt nach Drehung auf x: Breite = x-Skala
      spin.castShadow = !ghost && !!opts.shadows;
      pivot.add(spin);
      chassis.add(pivot);
      wheels.push({ pivot, spin, baseY: r, r });
      if (z > 0) steer.push(pivot);
    }
  }

  const shadow = new THREE.Mesh(S.shadowGeo, S.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = 3;
  shadow.visible = !ghost;

  let tag = null;
  function setName(name, colorCss) {
    if (tag) { root.remove(tag); tag.material.map.dispose(); tag.material.dispose(); tag = null; }
    if (!name) return;
    const tex = nameTagTexture(name, colorCss);
    const m = new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, sizeAttenuation: false });
    tag = new THREE.Sprite(m);
    tag.scale.set(0.16, 0.04, 1);
    tag.position.set(0, 2.4, 0);
    tag.renderOrder = 10;
    root.add(tag);
  }
  if (opts.name) setName(opts.name, opts.nameColor);

  const st = { wheelAng: 0, pitch: 0, roll: 0, squash: 0, upX: 0, upY: 1, upZ: 0, airT: 0, visYaw: 0 };
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const up = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);

  function update(s, dt) {
    root.visible = s.visible !== false;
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
    st.visYaw += ((s.slip || 0) - st.visYaw) * Math.min(1, dt * 20);
    q2.setFromAxisAngle(yAxis, s.yaw + st.visYaw);
    chassis.quaternion.copy(q2);
    const tp = Math.max(-0.05, Math.min(0.05, -(s.accel || 0) * 0.003));
    const tr = Math.max(-0.05, Math.min(0.05, (s.lat || 0) * 0.004));
    st.pitch += (tp - st.pitch) * Math.min(1, dt * 6);
    st.roll += (tr - st.roll) * Math.min(1, dt * 6);
    if (s.grounded && st.wasFlying) st.squash = 0.1;
    st.wasFlying = flying;
    st.squash += (0 - st.squash) * Math.min(1, dt * 7);
    body.rotation.set(st.pitch, 0, st.roll);
    body.position.y = -st.squash * 0.5;
    st.wheelAng += (s.vF || 0) * dt / DIMS.wheelR;
    for (const w of wheels) { w.spin.rotation.x = st.wheelAng; w.pivot.position.y = w.baseY + (flying ? -0.06 : 0); }
    for (const p of steer) p.rotation.y = -(s.steer || 0) * 0.38;
    if (!ghost && s.invuln > 0) chassis.visible = Math.floor((s.time || 0) * 14) % 2 === 0; else chassis.visible = true;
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
  }

  function dispose() {
    paint.dispose(); for (const m of own) m.dispose();
    if (tag) { tag.material.map.dispose(); tag.material.dispose(); }
    root.parent && root.parent.remove(root);
    shadow.parent && shadow.parent.remove(shadow);
  }

  return { root, shadow, update, placeShadow, setName, dispose, paint, dims: DIMS, get tag() { return tag; } };
}

export const CAR_BODIES = { racer: DIMS };
