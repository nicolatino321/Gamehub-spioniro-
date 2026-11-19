/**
 * fx.js – Partikel (Drift-Funken, Boost, Staub, Reifenrauch, Treffer, Kapseln)
 * in zwei Points-Systemen mit festem Pool: additiv (Rauten-Funken) und normal
 * (Sechseck-Staub/Rauch) – Low-Poly-Formen statt weicher Scheiben.
 * Reifenspuren beim Driften als Ringpuffer aus Vierecken (ein Zeichenaufruf).
 * Keine Allokation pro Frame.
 */
import { hexTexture, diamondTexture } from './textures.js';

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
  const texGlow = diamondTexture(64), texDust = hexTexture(64);
  const mul = quality === 'low' ? 0.45 : quality === 'medium' ? 0.75 : 1;
  const glow = makeSystem(Math.round(1400 * mul), true, texGlow);
  const dust = makeSystem(Math.round(1100 * mul), false, texDust);
  scene.add(glow.pts, dust.pts);
  const color = new THREE.Color();
  const skids = makeSkids(THREE, quality === 'low' ? 360 : 1100);
  scene.add(skids.mesh);
  const carState = new WeakMap();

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
    car(v, dt, rear = 1.3) {
      if (!v) return;
      let cs = carState.get(v);
      if (!cs) carState.set(v, cs = { acc: 0, last: [null, null] });
      if (v.respawnT > 0) { cs.last[0] = cs.last[1] = null; return; }
      const sp = Math.hypot(v.vx, v.vz);
      // Karosserie-Ausrichtung (inkl. Driftwinkel): Hinterräder sitzen außen im Drift
      const by = v.yaw + (v.slip || 0);
      const fx = Math.sin(by), fz = Math.cos(by), rx = -fz, rz = fx;
      const drifting = ((v.drift && v.drift.on) || v.sliding) && v.grounded;
      // Reifenspuren der Hinterräder (Höhe aus der Fahrbahnnormalen)
      const ny = Math.max(0.3, v.ny || 1);
      for (let w = 0; w < 2; w++) {
        const side = w ? 1 : -1;
        const ox = -fx * rear + rx * side * 0.82, oz = -fz * rear + rz * side * 0.82;
        const x = v.x + ox, z = v.z + oz, y = v.y - ((v.nx || 0) * ox + (v.nz || 0) * oz) / ny + 0.03;
        if (drifting && sp > 6) {
          const l = cs.last[w];
          if (l) {
            const dx = x - l[0], dz = z - l[2], d2 = dx * dx + dz * dz;
            if (d2 > 0.36) { if (d2 < 16) skids.add(l[0], l[1], l[2], x, y, z); cs.last[w] = [x, y, z]; }
          } else cs.last[w] = [x, y, z];
        } else cs.last[w] = null;
      }
      // Drift-Funken (Farbe = Ladestufe) und Reifenrauch an den Hinterrädern
      if (drifting && v.drift && v.drift.on) {
        const c = DRIFT_COL[v.drift.level];
        const rate = (v.drift.level ? 60 : 24) * mul * dt;
        for (let i = 0; i < rate; i++) {
          for (const side of [-1, 1]) {
            const x = v.x - fx * rear + rx * side * 0.85, z = v.z - fz * rear + rz * side * 0.85;
            emit(glow, x, v.y + 0.15, z, -fx * 3 + (R() - 0.5) * 4 + rx * side * 2, 1 + R() * 3, -fz * 3 + (R() - 0.5) * 4 + rz * side * 2, 0.22 + R() * 0.22, v.drift.level ? 0.85 : 0.55, 0.12, c, 1, 9, 2);
          }
        }
      }
      // Reifenrauch beim Driften/Rutschen
      if (drifting) {
        const smoke = Math.min(18, sp * 0.55) * mul * dt;
        for (let i = 0; i < smoke; i++) {
          const side = R() < 0.5 ? -1 : 1;
          emit(dust, v.x - fx * rear + rx * side * 0.9, v.y + 0.25, v.z - fz * rear + rz * side * 0.9,
            (R() - 0.5) * 2 - fx * 1.5 + v.vx * 0.15, 0.8 + R() * 1.2, (R() - 0.5) * 2 - fz * 1.5 + v.vz * 0.15,
            0.5 + R() * 0.3, 0.7, 2.0, v.offroad ? (DUST_COL[v.surfaceKind] || DUST_COL.grass) : 0xe4e2e6, 0.26, -0.3, 2.2);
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
    step(dt) { stepSys(glow, dt); stepSys(dust, dt); skids.flush(); },
    dispose() {
      scene.remove(glow.pts, dust.pts, skids.mesh);
      glow.geo.dispose(); dust.geo.dispose(); glow.mat.dispose(); dust.mat.dispose(); texGlow.dispose(); texDust.dispose();
      skids.dispose();
    },
  };
}

/** Reifenspuren: Ringpuffer aus Vierecken, die ältesten werden überschrieben. */
function makeSkids(THREE, max) {
  const pos = new Float32Array(max * 4 * 3);
  const idx = new Uint32Array(max * 6);
  for (let i = 0; i < max; i++) {
    const a = i * 4;
    idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x18171c, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  let next = 0, used = 0, dirty = false;
  const HW = 0.16;
  return {
    mesh,
    add(x0, y0, z0, x1, y1, z1) {
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1;
      const px = -dz / l * HW, pz = dx / l * HW;
      const o = next * 12;
      pos[o] = x0 - px; pos[o + 1] = y0; pos[o + 2] = z0 - pz;
      pos[o + 3] = x0 + px; pos[o + 4] = y0; pos[o + 5] = z0 + pz;
      pos[o + 6] = x1 - px; pos[o + 7] = y1; pos[o + 8] = z1 - pz;
      pos[o + 9] = x1 + px; pos[o + 10] = y1; pos[o + 11] = z1 + pz;
      next = (next + 1) % max; used = Math.min(max, used + 1);
      dirty = true;
    },
    flush() {
      if (!dirty) return;
      dirty = false;
      geo.setDrawRange(0, used * 6);
      attr.needsUpdate = true;
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}
