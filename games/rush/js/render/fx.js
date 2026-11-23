/**
 * fx.js – Partikel (InstancedMesh-Ring, keine Allokationen im Lauf), Spur hinter der Figur,
 * Tempo-Linien, Aktivierungsring und Sicherheitsdrohne. Partikel leben in Weltkoordinaten
 * (z = −d): Staub und Spuren bleiben liegen, während die Welt vorbeizieht.
 */
const THREE = globalThis.THREE;
const MAXP = 420;

export function createFx(scene, world, quality) {
  const n = quality === 'low' ? 220 : MAXP;
  const pg = new THREE.TetrahedronGeometry(0.07);
  const pm = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  pm.frustumCulled = false; world.add(pm);
  const P = [];
  for (let i = 0; i < n; i++) P.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, g: 9 });
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) pm.setMatrixAt(i, hide);
  pm.setColorAt(0, new THREE.Color(1, 1, 1));
  let head = 0;
  const col = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();

  function burst(x, y, d, cnt, colors, speed = 2, up = 2, life = 0.7, size = 1, g = 9, back = 0) {
    for (let k = 0; k < cnt; k++) {
      const i = head; head = (head + 1) % n;
      const p = P[i], a = Math.random() * Math.PI * 2, s = speed * (0.35 + Math.random() * 0.65);
      p.life = life * (0.7 + Math.random() * 0.5); p.max = p.life; p.x = x; p.y = y; p.z = -d;
      p.vx = Math.cos(a) * s; p.vz = Math.sin(a) * s + back; p.vy = up * (0.4 + Math.random() * 0.8); p.s = size * (0.6 + Math.random() * 0.8); p.g = g;
      col.setHex(Array.isArray(colors) ? colors[(Math.random() * colors.length) | 0] : colors);
      pm.setColorAt(i, col);
    }
    if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
  }

  /* Tempo-Linien (Szenenraum, um die Kamera) */
  const LN = quality === 'low' ? 0 : 36;
  const lg = new THREE.BoxGeometry(0.025, 0.025, 2.6);
  const lines = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }), Math.max(1, LN));
  lines.frustumCulled = false; lines.count = 0; scene.add(lines);
  const L = [];
  for (let i = 0; i < LN; i++) L.push({ x: 0, y: 0, z: -999 });

  /* Aktivierungsring */
  const ringGeo = new THREE.RingGeometry(0.8, 1, 40); ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  scene.add(ring);
  let ringT = 9;

  /* Sicherheitsdrohne (nach dem Stolpern) */
  const drone = new THREE.Group();
  {
    const mat = new THREE.MeshPhongMaterial({ color: 0x3d4660, flatShading: true, shininess: 20 });
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), mat); body.scale.set(1.3, 0.6, 1.3); drone.add(body);
    const rot = new THREE.MeshPhongMaterial({ color: 0x9aa4b2, flatShading: true });
    for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.6), rot); arm.position.set(x / 2, 0, z / 2); arm.rotation.y = Math.atan2(x, z); drone.add(arm);
      const prop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.015, 0.05), rot); prop.position.set(x, 0.07, z); prop.userData.prop = true; drone.add(prop);
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4d5e })); eye.position.set(0, -0.08, -0.32); drone.add(eye);
    drone.userData.eye = eye;
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.4, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xff4d5e, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = -1.3; drone.add(beam); drone.userData.beam = beam;
  }
  drone.visible = false; scene.add(drone);
  let droneA = 0;

  let trailAcc = 0;
  return {
    burst,
    FX: {
      coin: (x, y, d) => burst(x, y, d, 4, [0xffe27a, 0xffffff, 0xffc93a], 1.2, 1.4, 0.35, 0.6, 4),
      land: (x, y, d, c) => burst(x, y + 0.05, d, 8, c, 2.2, 0.8, 0.4, 0.8, 6),
      slide: (x, y, d, c) => burst(x, y + 0.05, d, 3, c, 1.4, 0.6, 0.3, 0.6, 4, 2),
      crash: (x, y, d) => burst(x, y + 1, d, 26, [0xffffff, 0xffd23f, 0xff8f3d, 0x9aa4b2], 4, 4, 0.9, 1.2, 12),
      shatter: (x, y, d, c) => burst(x, y + 1.2, d, 36, c, 5, 4, 1.1, 1.8, 14),
      power: (x, y, d, c) => burst(x, y + 1, d, 22, [c, 0xffffff], 3, 3, 0.7, 1, 4),
      box: (x, y, d) => burst(x, y + 1, d, 26, [0x9b6bff, 0x2ee6ff, 0xffd23f, 0xffffff], 3, 4, 0.8, 1, 6),
      jet: (x, y, d) => burst(x, y + 0.5, d, 2, [0xffd23f, 0xff8f3d, 0xffffff], 0.4, -3, 0.35, 0.7, -2, 6),
    },
    ring(color) { ring.material.color.setHex(color); ringT = 0; },
    trail(x, y, d, colors, dt) {
      if (!colors) return;
      trailAcc += dt;
      while (trailAcc > 0.02) { trailAcc -= 0.02; burst(x + (Math.random() - 0.5) * 0.3, y + 0.35 + Math.random() * 0.5, d - 0.3, 1, colors, 0.2, 0.3, 0.55, 0.75, 0); }
    },
    update(dt, t, speed, hero, droneOn) {
      let any = false;
      for (let i = 0; i < n; i++) {
        const p = P[i];
        if (p.life <= 0) continue;
        any = true;
        p.life -= dt;
        if (p.life <= 0) { pm.setMatrixAt(i, hide); continue; }
        p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < -3) p.life = 0;
        const k = p.s * Math.min(1, p.life / p.max * 2);
        e.set(p.life * 7, p.life * 5, 0); q.setFromEuler(e); v.set(p.x, p.y, p.z); sc.set(k, k, k);
        m.compose(v, q, sc); pm.setMatrixAt(i, m);
      }
      if (any) pm.instanceMatrix.needsUpdate = true;
      // Tempo-Linien ab ~17 m/s
      const on = Math.max(0, Math.min(1, (speed - 17) / 9));
      let c = 0;
      if (LN && on > 0) {
        for (let i = 0; i < LN && i < Math.round(LN * on); i++) {
          const l = L[i];
          l.z += speed * dt * 2.2;
          if (l.z > 8 || l.z < -80) { const a = Math.random() * Math.PI * 2, r = 3.2 + Math.random() * 6; l.x = hero.x + Math.cos(a) * r; l.y = 2 + Math.sin(a) * r * 0.6 + 1.5; l.z = -40 - Math.random() * 40; }
          m.makeTranslation(l.x, l.y, l.z); lines.setMatrixAt(c++, m);
        }
      }
      lines.count = c; lines.instanceMatrix.needsUpdate = true; lines.material.opacity = 0.12 + on * 0.25;
      // Ring
      if (ringT < 0.6) { ringT += dt; const u = ringT / 0.6; ring.visible = true; ring.position.set(hero.x, hero.y + 0.05, 0); ring.scale.setScalar(0.6 + u * 3); ring.material.opacity = 0.8 * (1 - u); }
      else ring.visible = false;
      // Drohne
      droneA += ((droneOn ? 1 : 0) - droneA) * Math.min(1, dt * 4);
      drone.visible = droneA > 0.02;
      if (drone.visible) {
        drone.position.set(hero.x + Math.sin(t * 2.1) * 0.5, hero.y + 3.2 + Math.sin(t * 3.3) * 0.15, 2.6 - droneA * 1.4);
        drone.rotation.set(0.25, Math.sin(t) * 0.2, Math.sin(t * 2.1) * 0.15);
        drone.scale.setScalar(droneA);
        for (const ch of drone.children) if (ch.userData.prop) ch.rotation.y += dt * 40;
        drone.userData.eye.material.color.setHex(Math.sin(t * 12) > 0 ? 0xff4d5e : 0xffd23f);
      }
    },
    clear() { for (let i = 0; i < n; i++) { P[i].life = 0; pm.setMatrixAt(i, hide); } pm.instanceMatrix.needsUpdate = true; droneA = 0; drone.visible = false; },
    dispose() {
      world.remove(pm); scene.remove(lines); scene.remove(ring); scene.remove(drone);
      pg.dispose(); pm.material.dispose(); pm.dispose(); lg.dispose(); lines.material.dispose(); lines.dispose(); ringGeo.dispose(); ring.material.dispose();
      drone.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    },
  };
}
