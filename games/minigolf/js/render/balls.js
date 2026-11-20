/**
 * balls.js – Golfbälle aller Spieler: facettierte Kugel (Grübchen-Look), Rollrotation aus der
 * Geschwindigkeit, farbiger Bodenring, Namensschild als HTML über dem Ball.
 */
import { R } from '../core/const.js';
import { BALL_COLORS, colorCss, golfBaseTexture } from './ballskins.js';

const THREE = globalThis.THREE;
export { BALL_COLORS, colorCss };

export function createBalls(scene, labelHost) {
  const geo = new THREE.SphereGeometry(R, 28, 20);                     // glatte Kugel mit Farb-/Mustertextur (siehe ballskins.js)
  const ringGeo = new THREE.RingGeometry(R * 1.35, R * 1.75, 16);
  ringGeo.rotateX(-Math.PI / 2);
  const map = new Map();
  const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3();
  function add(id, colorIdx, name, me) {
    if (map.has(id)) return map.get(id);
    const col = BALL_COLORS[colorIdx % BALL_COLORS.length];
    const tex = golfBaseTexture(colorIdx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: 0xffffff, map: tex, specular: 0x9a9a9a, shininess: 70, emissive: 0xffffff, emissiveIntensity: 0.08 }));
    mesh.castShadow = true;
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: me ? 0.85 : 0.5, depthWrite: false }));
    // Durchblick: wo Wand, Hügel oder Hindernis den Ball verdecken, bleibt eine farbige Silhouette sichtbar
    const xray = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: me ? 0.6 : 0.4, depthFunc: THREE.GreaterDepth, depthWrite: false }));
    xray.scale.setScalar(1.02); xray.renderOrder = 20;
    scene.add(mesh, ring, xray);
    let label = null;
    if (!me && labelHost) {
      label = document.createElement('div');
      label.className = 'mg-label';
      label.style.setProperty('--c', '#' + col.toString(16).padStart(6, '0'));
      label.textContent = name;
      labelHost.appendChild(label);
    }
    const b = { id, mesh, ring, xray, label, me, alpha: 1, visible: true };
    map.set(id, b);
    return b;
  }
  function remove(id) {
    const b = map.get(id); if (!b) return;
    scene.remove(b.mesh, b.ring, b.xray); b.mesh.material.dispose();       // geteilte Skin-Texturen bleiben erhalten b.ring.material.dispose(); b.xray.material.dispose();
    if (b.label) b.label.remove();
    map.delete(id);
  }
  function set(id, x, y, z, vx, vz, dt, hidden) {
    const b = map.get(id); if (!b) return;
    b.mesh.position.set(x, y, z);
    b.ring.position.set(x, y - R + 0.012, z);
    b.xray.position.set(x, y, z);
    const sp = Math.hypot(vx, vz);
    if (sp > 1e-3 && dt > 0) {
      v.set(vx, 0, vz); axis.crossVectors(up, v).normalize();
      q.setFromAxisAngle(axis, sp * dt / R); b.mesh.quaternion.premultiply(q);
    }
    b.visible = !hidden;
    b.mesh.visible = b.ring.visible = b.xray.visible = !hidden;
  }
  function setAlpha(id, a) {
    const b = map.get(id); if (!b) return;
    b.mesh.material.transparent = a < 1; b.mesh.material.opacity = a; b.ring.material.opacity = a * (b.me ? 0.85 : 0.5); b.xray.material.opacity = a * (b.me ? 0.6 : 0.4);
  }
  const tmp = new THREE.Vector3();
  function labels(camera, w, h, show) {
    for (const b of map.values()) {
      if (!b.label) continue;
      if (!show || !b.visible) { b.label.style.display = 'none'; continue; }
      tmp.copy(b.mesh.position); tmp.y += 0.32; tmp.project(camera);
      if (tmp.z > 1 || tmp.z < -1) { b.label.style.display = 'none'; continue; }
      b.label.style.display = '';
      b.label.style.transform = `translate(${((tmp.x + 1) / 2 * w).toFixed(1)}px, ${((1 - tmp.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
  function clear() { for (const id of [...map.keys()]) remove(id); }
  return { add, remove, set, setAlpha, labels, clear, get: id => map.get(id), has: id => map.has(id) };
}
