/**
 * camera.js – Verfolgerkamera für 3D-Strecken.
 *  - folgt Fahrtrichtung (beim Driften eher dem Bewegungsvektor) weich nach
 *  - neigt sich mit Steigung/Gefälle (Blickziel auf Fahrbahnhöhe voraus)
 *  - federt Höhenänderungen bei Sprüngen gedämpft nach (Übersicht in der Luft)
 *  - bleibt immer über der Fahrfläche, innerhalb der Banden und unter der Tunneldecke
 *  - FOV wächst mit Tempo und Boost, kurzes Wackeln bei Landungen/Treffern
 */
import { clamp, wrapAngle, lerp } from '../core/util.js';
import { FLAG } from '../track/trackModel.js';

const PRESETS = { near: { dist: 5.6, h: 2.15 }, normal: { dist: 6.7, h: 2.55 }, far: { dist: 8.2, h: 3.15 } };

export function createChaseCamera(track, aspect = 16 / 9) {
  const THREE = globalThis.THREE;
  const cam = new THREE.PerspectiveCamera(64, aspect, 0.35, 5200);
  const st = {
    heading: 0, y: 0, ready: false, fov: 64, shake: 0, preset: PRESETS.normal,
    pos: new THREE.Vector3(), look: new THREE.Vector3(), lookY: 0, orbit: 0,
  };
  const loc = {}, sf = {}, fr = {};

  function keepInside(p, hint) {
    track.locate(p.x, p.z, hint, loc);
    const lim = (loc.d < 0 ? loc.halfW + loc.shL : loc.halfW + loc.shR) - 0.5;
    // offene Seite (Auslauf/Abkürzung): Kamera darf hinaus, bleibt aber über dem Gelände
    const open = track.ground && (loc.d < 0 ? loc.openL : loc.openR);
    if (Math.abs(loc.d) > lim && !open) {
      const push = (Math.abs(loc.d) - lim) * Math.sign(loc.d);
      p.x -= loc.rx * push; p.z -= loc.rz * push;
      loc.d -= push;
    }
    track.surface(loc, sf);
    let minY = sf.y + 1.15;
    if (open && Math.abs(loc.d) > lim) minY = Math.max(minY, track.ground(p.x, p.z) + 1.15);
    if (p.y < minY) p.y = minY;
    if (loc.flags & FLAG.TUNNEL) {
      const W = loc.halfW + Math.max(loc.shL, loc.shR);
      const ceil = sf.y + 3.1 + 3.2 * Math.sqrt(Math.max(0, 1 - (loc.d / W) ** 2)) - 0.7;
      if (p.y > ceil) p.y = ceil;
    }
  }

  return {
    camera: cam,
    setPreset(name) { st.preset = PRESETS[name] || PRESETS.normal; },
    shake(a) { st.shake = Math.max(st.shake, a); },
    reset() { st.ready = false; },
    /**
     * car: { x,y,z,yaw, vx,vz, grounded, s, hint, boost, speed }
     * mode: 'chase' | 'intro' | 'orbit'
     */
    update(dt, car, mode = 'chase', introT = 1, lookBack = false) {
      const speed = Math.hypot(car.vx, car.vz);
      const velYaw = speed > 4 ? Math.atan2(car.vx, car.vz) : car.yaw;
      let wantH = speed > 4 ? car.yaw + wrapAngle(velYaw - car.yaw) * 0.55 : car.yaw;
      if (car.reverse) wantH = car.yaw;
      if (!st.ready) { st.heading = wantH; st.y = car.y; st.lookY = car.y; }
      st.heading += wrapAngle(wantH - st.heading) * (1 - Math.exp(-(car.grounded ? 6 : 2.2) * dt));
      st.y += (car.y - st.y) * (1 - Math.exp(-(car.grounded ? 9 : 2.8) * dt));

      const P = st.preset;
      let dist = P.dist + speed * 0.045, height = P.h + speed * 0.012;
      let h = st.heading + (lookBack ? Math.PI : 0);
      if (mode === 'intro') {
        const u = clamp(introT, 0, 1), e = u * u * (3 - 2 * u);
        h = st.heading + lerp(Math.PI * 0.92, 0, e);
        dist = lerp(11, dist, e); height = lerp(4.2, height, e);
      } else if (mode === 'orbit') {
        st.orbit += dt * 0.35;
        h = st.heading + st.orbit;
        dist = 9.5; height = 3.4;
      } else st.orbit = 0;

      const fx = Math.sin(h), fz = Math.cos(h);
      const want = { x: car.x - fx * dist, y: st.y + height, z: car.z - fz * dist };
      keepInside(want, car.hint);
      if (!st.ready) { st.pos.set(want.x, want.y, want.z); st.ready = true; }
      const kH = 1 - Math.exp(-(mode === 'chase' ? 10 : 6) * dt);
      const kV = 1 - Math.exp(-(car.grounded ? 8 : 4) * dt);
      st.pos.x += (want.x - st.pos.x) * kH;
      st.pos.z += (want.z - st.pos.z) * kH;
      st.pos.y += (want.y - st.pos.y) * kV;
      const p = { x: st.pos.x, y: st.pos.y, z: st.pos.z };
      keepInside(p, car.hint);
      st.pos.set(p.x, p.y, p.z);

      // Blickziel: voraus, Höhe aus Fahrbahn voraus (Steigung sichtbar)
      const ahead = (lookBack ? -1 : 1) * (5 + speed * 0.14);
      const f = track.frameAt(car.s + ahead * (mode === 'chase' ? 1 : 0.2), fr);
      const roadAhead = f.y + 1.0;
      const targetLY = car.grounded ? lerp(st.y + 1.15, roadAhead, 0.42) : st.y + 0.9;
      st.lookY += (targetLY - st.lookY) * (1 - Math.exp(-5 * dt));
      const lx = car.x + Math.sin(st.heading + (lookBack ? Math.PI : 0)) * Math.abs(ahead) * (mode === 'orbit' ? 0 : 1);
      const lz = car.z + Math.cos(st.heading + (lookBack ? Math.PI : 0)) * Math.abs(ahead) * (mode === 'orbit' ? 0 : 1);
      st.look.set(lx, mode === 'orbit' ? car.y + 1 : st.lookY, lz);

      // Wackeln
      if (st.shake > 0.001) {
        const a = st.shake;
        st.pos.x += (Math.random() - 0.5) * a; st.pos.y += (Math.random() - 0.5) * a; st.pos.z += (Math.random() - 0.5) * a;
        st.shake *= Math.exp(-9 * dt);
      }
      cam.position.copy(st.pos);
      cam.lookAt(st.look);
      const wantFov = 62 + clamp(speed - 18, 0, 26) * 0.32 + (car.boost ? 7 : 0);
      st.fov += (wantFov - st.fov) * (1 - Math.exp(-4 * dt));
      if (Math.abs(cam.fov - st.fov) > 0.05) { cam.fov = st.fov; cam.updateProjectionMatrix(); }
    },
  };
}
