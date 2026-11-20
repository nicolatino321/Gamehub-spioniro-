/**
 * fx.js – Zielhilfe (gepunktete Bahnvorschau + Pfeil + Kraftring) und Partikel (Treffer, Sand,
 * Wasser, Einlochen, Teleporter). Ein InstancedMesh-Pool, keine Allokationen im Spielbetrieb.
 */
const THREE = globalThis.THREE;
const MAXP = 260;

export function createFx(scene) {
  /* Zielhilfe */
  const DOTS = 40;
  const dotGeo = new THREE.CircleGeometry(0.035, 6); dotGeo.rotateX(-Math.PI / 2);
  const dots = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), DOTS);
  dots.count = 0; dots.frustumCulled = false; scene.add(dots);
  const arrowGeo = new THREE.BufferGeometry();
  arrowGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.16, 0.13, 0, 0.08, -0.13, 0, 0.08, 0, 0, -0.16, -0.13, 0, 0.08, 0.13, 0, 0.08], 3));
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false, transparent: true });
  const arrow = new THREE.Mesh(arrowGeo, arrowMat); arrow.visible = false; scene.add(arrow);
  const ringGeo = new THREE.RingGeometry(0.9, 1, 32, 1, 0, Math.PI * 2); ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false });
  const ring = new THREE.Mesh(ringGeo, ringMat); ring.visible = false; scene.add(ring);
  const zoneGeo = new THREE.RingGeometry(0.97, 1, 40); zoneGeo.rotateX(-Math.PI / 2);
  const zone = new THREE.Mesh(zoneGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
  zone.visible = false; scene.add(zone);
  // Gummiband der Schleuder: vom Ball nach hinten (dorthin, wo man gezogen hat) mit rundem Griff am Ende
  const bandGeo = new THREE.PlaneGeometry(1, 1); bandGeo.rotateX(-Math.PI / 2);
  const bandMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
  const band = new THREE.Mesh(bandGeo, bandMat); band.visible = false; band.renderOrder = 6; scene.add(band);
  const knobGeo = new THREE.CircleGeometry(0.075, 20); knobGeo.rotateX(-Math.PI / 2);
  const knob = new THREE.Mesh(knobGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false })); knob.visible = false; knob.renderOrder = 7; scene.add(knob);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  const powerColor = p => col.setHSL(0.33 - 0.33 * Math.min(1, p), 0.85, 0.58);

  function aim(ball, dir, power, path, sling, tip, tipD) {
    if (!dir) { dots.count = 0; arrow.visible = false; ring.visible = false; band.visible = false; knob.visible = false; return; }
    powerColor(power);
    dots.material.color.copy(col); arrowMat.color.copy(col); ringMat.color.copy(col); bandMat.color.copy(col); knob.material.color.copy(col);
    if (sling && power > 0.02) {
      const Lb = 0.18 + power * 1.25, ang = Math.atan2(dir[0], dir[1]);
      const bx = ball.x - dir[0] * Lb / 2, bz = ball.z - dir[1] * Lb / 2, by = ball.y - 0.09 + 0.02;
      band.visible = true; band.position.set(bx, by, bz); band.rotation.set(0, ang, 0); band.scale.set(0.05 + 0.03 * power, 1, Lb);
      knob.visible = true; knob.position.set(ball.x - dir[0] * Lb, by + 0.005, ball.z - dir[1] * Lb);
    } else { band.visible = false; knob.visible = false; }
    let n = 0;
    if (path) {
      // Der Weg ist schon in festen Schritten (0,16) abgetastet: jeder Punkt wird gezeichnet. (Früher entschied eine
      // Summe mit Rundungsfehlern, ob ein Punkt kommt – dadurch blinkten die Punkte, sobald sich die Richtung minimal änderte.)
      for (let i = 3; i < path.length && n < DOTS; i += 3) {
        const x = path[i], y = path[i + 1], z = path[i + 2];
        if (tipD && Math.hypot(x - path[0], z - path[2]) > tipD - 0.2) break;
        m.makeTranslation(x, y - 0.1 + 0.02, z); dots.setMatrixAt(n++, m);
      }
    }
    dots.count = n; dots.instanceMatrix.needsUpdate = true;
    // Pfeil sitzt VOR den Punkten (am Ende der Punktlinie); ohne Punktlinie am Ball. Der Kreis um den Ball entfällt.
    let ax = ball.x + dir[0] * (0.35 + power), ay = ball.y - 0.09, az = ball.z + dir[1] * (0.35 + power);
    if (tip) { ax = tip[0]; ay = tip[1] - 0.1 + 0.02; az = tip[2]; }
    arrow.visible = true;
    arrow.position.set(ax, ay, az);
    arrow.rotation.set(0, Math.atan2(-dir[0], -dir[1]), 0);
    ring.visible = false;
  }
  function hitZone(ball, radius, show) {
    zone.visible = !!show;
    if (show) { zone.position.set(ball.x, ball.y - 0.1 + 0.008, ball.z); zone.scale.set(radius, 1, radius); zone.material.opacity = 0.22 + Math.sin(performance.now() / 300) * 0.08; }
  }

  /* Partikel */
  const pg = new THREE.TetrahedronGeometry(0.045);
  const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAXP);
  pm.frustumCulled = false; pm.count = MAXP; scene.add(pm);
  const P = [];
  for (let i = 0; i < MAXP; i++) P.push({ life: 0, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, s: 1, g: 9 });
  let head = 0;
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAXP; i++) pm.setMatrixAt(i, hide);
  function burst(x, y, z, n, color, speed = 2, up = 2, life = 0.8, size = 1, g = 9) {
    for (let k = 0; k < n; k++) {
      const p = P[head]; head = (head + 1) % MAXP;
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.6);
      Object.assign(p, { life, max: life, x, y, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: up * (0.5 + Math.random() * 0.7), s: size * (0.6 + Math.random() * 0.8), g });
      col.setHex(Array.isArray(color) ? color[k % color.length] : color);
      pm.setColorAt((head + MAXP - 1) % MAXP, col);
    }
    if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
  }
  const e = new THREE.Euler(), qq = new THREE.Quaternion(), vv = new THREE.Vector3(), ss = new THREE.Vector3();
  function update(dt) {
    let any = false;
    for (let i = 0; i < MAXP; i++) {
      const p = P[i];
      if (p.life <= 0) continue;
      any = true;
      p.life -= dt;
      if (p.life <= 0) { pm.setMatrixAt(i, hide); continue; }
      p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = p.s * Math.min(1, p.life / p.max * 2);
      e.set(p.life * 7, p.life * 5, 0); qq.setFromEuler(e); vv.set(p.x, p.y, p.z); ss.set(k, k, k);
      m.compose(vv, qq, ss); pm.setMatrixAt(i, m);
    }
    if (any) pm.instanceMatrix.needsUpdate = true;
  }
  const FX = {
    hit: (x, y, z, v) => burst(x, y, z, Math.min(10, 2 + v * 1.2), [0xffffff, 0xffe9a6], 1.2 + v * 0.3, 1.2, 0.35, 0.7),
    bumper: (x, y, z) => burst(x, y, z, 14, [0xff5fa2, 0xffe14d, 0xffffff], 2.6, 2, 0.5, 0.9),
    sand: (x, y, z) => burst(x, y, z, 10, [0xe6cf92, 0xd8bd78], 1.2, 1.6, 0.5, 0.8),
    water: (x, y, z) => burst(x, y, z, 26, [0x7fd0ff, 0xffffff, 0x3f9fd0], 1.8, 4.2, 0.9, 1),
    holed: (x, y, z) => burst(x, y + 0.05, z, 46, [0xffd23f, 0xff5fa2, 0x4dd4ff, 0x7cf08a, 0xffffff], 2.2, 5.2, 1.4, 1.2, 7),
    tele: (x, y, z) => burst(x, y, z, 18, [0xff7a3d, 0x3dc5ff, 0xffffff], 1.4, 2.6, 0.7, 0.8, 3),
    boost: (x, y, z) => burst(x, y, z, 10, [0xff8a2a, 0xffe14d], 1.4, 1.2, 0.4, 0.7),
    land: (x, y, z, v) => burst(x, y, z, Math.min(10, 3 + v * 2), [0xffffff, 0xd8e6c8], 1 + v * 0.3, 1.2, 0.4, 0.7),
  };
  return { aim, hitZone, update, burst, FX };
}
