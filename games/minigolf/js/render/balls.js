/**
 * balls.js – Golfbälle aller Spieler: facettierte Kugel (Grübchen-Look), Rollrotation aus der
 * Geschwindigkeit, farbiger Bodenring, Namensschild als HTML über dem Ball.
 */
import { R } from '../core/const.js';
import { BALL_COLORS, colorCss, colorOf, golfBaseTexture } from './ballskins.js';

const THREE = globalThis.THREE;
export { BALL_COLORS, colorCss };

/* Ballspuren (Belohnungen aus dem Levelsystem, Schlüssel 'trail.<id>'): kleine, verblassende Kugeln hinter dem rollenden Ball. */
export const TRAILS = {
  spark: { colors: [0xffd23f, 0xff9a3c, 0xfff1a8, 0xff5a5f], size: 1.15, life: 0.45, every: 0.011, spread: 0.07 },
  rainbow: { rainbow: true, size: 1.45, life: 0.7, every: 0.009, spread: 0.02 },
  stardust: { colors: [0xffffff, 0xb98cff, 0x7cf0d0, 0xfff1a8], size: 0.95, life: 0.9, every: 0.014, spread: 0.1, twinkle: true },
};
export const trailId = t => (typeof t === 'string' && TRAILS[t.replace(/^trail\./, '')] ? t.replace(/^trail\./, '') : '');
const POOL = 80;

export function createBalls(scene, labelHost) {
  const geo = new THREE.SphereGeometry(R, 28, 20);                     // glatte Kugel mit Farb-/Mustertextur (siehe ballskins.js)
  const ringGeo = new THREE.RingGeometry(R * 1.35, R * 1.75, 16);
  ringGeo.rotateX(-Math.PI / 2);
  const map = new Map();
  const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const dotGeo = new THREE.SphereGeometry(R * 0.42, 6, 4);
  function makeTrail(tid) {
    const cfg = TRAILS[tid]; if (!cfg) return null;
    const parts = [];
    for (let i = 0; i < POOL; i++) {
      const m = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false; m.renderOrder = 15; scene.add(m);
      parts.push({ m, age: 1e9, life: cfg.life });
    }
    return { cfg, parts, next: 0, acc: 0, n: 0 };
  }
  function stepTrail(t, x, y, z, sp, dt, hidden) {
    const c = t.cfg;
    // Letzte Position: neue Partikel werden über die Strecke seit dem letzten Bild verteilt (keine Lücken bei wenig FPS)
    const jump = t.lx == null || Math.hypot(x - t.lx, z - t.lz) > 2;
    const lx = jump ? x : t.lx, ly = jump ? y : t.ly, lz = jump ? z : t.lz;
    if (!hidden && sp > 0.35 && dt > 0) {
      t.acc += dt;
      const m = Math.min(t.parts.length >> 1, Math.floor(t.acc / c.every));
      t.acc -= m * c.every;
      for (let j = 1; j <= m; j++) {
        const f = j / m, p = t.parts[t.next]; t.next = (t.next + 1) % t.parts.length; t.n++;
        p.age = (1 - f) * dt; p.life = c.life * (0.8 + Math.random() * 0.4);
        p.m.position.set(lx + (x - lx) * f + (Math.random() - 0.5) * c.spread, ly + (y - ly) * f - R * 0.35 + (Math.random() - 0.5) * c.spread, lz + (z - lz) * f + (Math.random() - 0.5) * c.spread);
        if (c.rainbow) p.m.material.color.setHSL((t.n * 0.012) % 1, 0.9, 0.6);
        else p.m.material.color.setHex(c.colors[(Math.random() * c.colors.length) | 0]);
        p.m.visible = true;
      }
    } else t.acc = 0;
    if (hidden) t.lx = null; else { t.lx = x; t.ly = y; t.lz = z; }
    for (const p of t.parts) {
      if (!p.m.visible) continue;
      p.age += dt;
      const k = 1 - p.age / p.life;
      if (k <= 0 || hidden) { p.m.visible = false; continue; }
      p.m.scale.setScalar(c.size * (0.35 + 0.65 * k));
      p.m.material.opacity = (c.twinkle ? 0.55 + 0.45 * Math.sin(p.age * 40) : 1) * 0.85 * k;
    }
  }
  function add(id, colorIdx, name, me, trail) {
    if (map.has(id)) return map.get(id);
    const col = colorOf(colorIdx);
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
    const b = { id, mesh, ring, xray, label, me, alpha: 1, visible: true, trail: makeTrail(trailId(trail)) };
    map.set(id, b);
    return b;
  }
  function remove(id) {
    const b = map.get(id); if (!b) return;
    if (b.trail) for (const p of b.trail.parts) { scene.remove(p.m); p.m.material.dispose(); }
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
    if (b.trail) stepTrail(b.trail, x, y, z, sp, dt, hidden || b.alpha < 0.5);
  }
  function setAlpha(id, a) {
    const b = map.get(id); if (!b) return;
    b.alpha = a;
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
