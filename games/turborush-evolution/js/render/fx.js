/**
 * fx.js – Partikel (Drift-Funken, Boost, Staub, Treffer, Kapseln) in zwei
 * Points-Systemen mit festem Pool: additiv (Leuchten) und normal (Staub/Rauch).
 * Keine Allokation pro Frame.
 */
import { softDisc } from './textures.js';

const T = () => globalThis.THREE;

const VERT = `attribute float size; attribute float alpha; attribute vec3 pcolor;
varying float vAlpha; varying vec3 vColor;
uniform float scale;
void main(){ vAlpha = alpha; vColor = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const FRAG = `uniform sampler2D map; varying float vAlpha; varying vec3 vColor;
void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vColor, t.a * vAlpha); if (gl_FragColor.a < 0.01) discard; }`;

function makeSystem(max, additive, tex) {
  const THREE = T();
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max), col = new Float32Array(max * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('pcolor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, scale: { value: 300 } },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = additive ? 6 : 5;
  const P = []; // Partikeldaten
  for (let i = 0; i < max; i++) P.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a0: 1, r: 1, g: 1, b: 1, grav: 0, drag: 0 });
  return { pts, geo, mat, P, max, next: 0, live: 0 };
}

export function createFx(scene, quality = 'high') {
  const THREE = T();
  const tex = softDisc(64);
  const mul = quality === 'low' ? 0.45 : quality === 'medium' ? 0.75 : 1;
  const glow = makeSystem(Math.round(1400 * mul), true, tex);
  const dust = makeSystem(Math.round(1100 * mul), false, tex);
  scene.add(glow.pts, dust.pts);
  const color = new THREE.Color();

  function emit(sys, x, y, z, vx, vy, vz, life, s0, s1, hex, a0 = 1, grav = 0, drag = 1.5) {
    const p = sys.P[sys.next];
    sys.next = (sys.next + 1) % sys.max;
    p.life = life; p.max = life;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.s0 = s0; p.s1 = s1; p.a0 = a0; p.grav = grav; p.drag = drag;
    color.setHex(hex); p.r = color.r; p.g = color.g; p.b = color.b;
  }

  function stepSys(sys, dt) {
    const pos = sys.geo.attributes.position.array, size = sys.geo.attributes.size.array, alpha = sys.geo.attributes.alpha.array, col = sys.geo.attributes.pcolor.array;
    let n = 0;
    for (let i = 0; i < sys.max; i++) {
      const p = sys.P[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.grav * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = 1 - p.life / p.max;
      pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
      size[n] = p.s0 + (p.s1 - p.s0) * t;
      alpha[n] = p.a0 * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85);
      col[n * 3] = p.r; col[n * 3 + 1] = p.g; col[n * 3 + 2] = p.b;
      n++;
    }
    sys.geo.setDrawRange(0, n);
    for (const k of ['position', 'size', 'alpha', 'pcolor']) sys.geo.attributes[k].needsUpdate = true;
  }

  const R = Math.random;
  const DRIFT_COL = [0xd9e4f2, 0x3fd5ff, 0xffa53a, 0xd35cff];
  const DUST_COL = { grass: 0x7f8f5a, sand: 0xd7b98a, snow: 0xf2f6fb, gravel: 0xb19c7c, road: 0xbdb7ad };

  return {
    resize(h) { glow.mat.uniforms.scale.value = h * 0.5; dust.mat.uniforms.scale.value = h * 0.5; },
    /** Pro Frame: Emitter aus einem Fahrzeugzustand ableiten. */
    car(v, dt, wheelsRear) {
      if (!v || v.respawnT > 0) return;
      const sp = Math.hypot(v.vx, v.vz);
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), rx = -fz, rz = fx;
      // Drift-Funken an den Hinterrädern
      if (v.drift && v.drift.on && v.grounded) {
        const c = DRIFT_COL[v.drift.level];
        const rate = (v.drift.level ? 70 : 30) * mul * dt;
        for (let i = 0; i < rate; i++) {
          for (const side of [-1, 1]) {
            const x = v.x - fx * 1.3 + rx * side * 0.85, z = v.z - fz * 1.3 + rz * side * 0.85;
            emit(glow, x, v.y + 0.15, z, -fx * 3 + (R() - 0.5) * 4 + rx * side * 2, 1 + R() * 3, -fz * 3 + (R() - 0.5) * 4 + rz * side * 2, 0.25 + R() * 0.25, v.drift.level ? 0.9 : 0.6, 0.1, c, 1, 9, 2);
          }
        }
      }
      // Boost-Flammen-Funken
      if (v.boostT > 0) {
        const rate = 40 * mul * dt;
        for (let i = 0; i < rate; i++) {
          const x = v.x - fx * 2.3, z = v.z - fz * 2.3;
          emit(glow, x + (R() - 0.5) * 0.8, v.y + 0.45, z + (R() - 0.5) * 0.8, -fx * 6 + v.vx * 0.6, 0.5 + R(), -fz * 6 + v.vz * 0.6, 0.18 + R() * 0.12, 1.4, 0.3, R() < 0.5 ? 0xffb347 : 0xff6a2a, 0.9, 0, 3);
        }
      }
      // Staub abseits der Straße oder im Kies
      if (v.grounded && sp > 6 && (v.offroad || v.surfaceKind === 'gravel')) {
        const c = DUST_COL[v.surfaceKind] || DUST_COL.grass;
        const rate = Math.min(60, sp * 1.6) * mul * dt;
        for (let i = 0; i < rate; i++) {
          const side = R() < 0.5 ? -1 : 1;
          emit(dust, v.x - fx * 1.5 + rx * side * 0.9, v.y + 0.25, v.z - fz * 1.5 + rz * side * 0.9, (R() - 0.5) * 3 - fx * 2, 1.5 + R() * 2.5, (R() - 0.5) * 3 - fz * 2, 0.6 + R() * 0.5, 1.2, 3.4, c, 0.55, 2, 1.8);
        }
      }
      // Rauch beim Dreher
      if (v.spinT > 0) {
        const rate = 30 * mul * dt;
        for (let i = 0; i < rate; i++) emit(dust, v.x + (R() - 0.5) * 2, v.y + 0.4, v.z + (R() - 0.5) * 2, (R() - 0.5) * 2, 1 + R() * 2, (R() - 0.5) * 2, 0.7, 1.4, 3.5, 0xd8d6dc, 0.5, -0.5, 1.5);
      }
      void wheelsRear;
    },
    burst(x, y, z, hex, count = 30, speed = 8, size = 1.1, life = 0.6, additive = true) {
      const sys = additive ? glow : dust;
      const n = Math.round(count * mul);
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2, e = (R() - 0.3) * Math.PI;
        const v = speed * (0.4 + R() * 0.6);
        emit(sys, x, y, z, Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v + speed * 0.3, Math.sin(a) * Math.cos(e) * v, life * (0.6 + R() * 0.6), size, size * 0.2, hex, 1, 8, 2.2);
      }
    },
    puff(x, y, z, hex, count = 16, size = 2.2) {
      const n = Math.round(count * mul);
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2;
        emit(dust, x + Math.cos(a) * 1.2, y + 0.2, z + Math.sin(a) * 1.2, Math.cos(a) * 4, 1 + R() * 1.5, Math.sin(a) * 4, 0.7 + R() * 0.4, size, size * 2, hex, 0.55, 0, 2.5);
      }
    },
    trail(x, y, z, hex, size = 0.8, life = 0.35) { emit(glow, x, y, z, 0, 0.3, 0, life, size, 0.1, hex, 0.9, 0, 1); },
    dustColor: kind => DUST_COL[kind] || DUST_COL.grass,
    step(dt) { stepSys(glow, dt); stepSys(dust, dt); },
    dispose() { scene.remove(glow.pts, dust.pts); glow.geo.dispose(); dust.geo.dispose(); glow.mat.dispose(); dust.mat.dispose(); tex.dispose(); },
  };
}
