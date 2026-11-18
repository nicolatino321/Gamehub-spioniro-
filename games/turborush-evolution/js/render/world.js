/**
 * world.js – baut die komplette 3D-Welt einer Strecke (THREE r128).
 *
 * Fahrbahn, Seitenstreifen, Curbs, Banden, Tunnel, Brücken, Schanzen,
 * Boost-Felder, Item-Kapseln, Startportal, Tribüne, Gelände, Wasser, Himmel,
 * Fernberge, Wolken und Landschaftsobjekte. Gleiche Fläche wie die Physik:
 * y(s,d) = h(s) + tanβ·d, die Höhen kommen aus track.height (analytisch).
 */
import { makeGeo, mergeGeos, mat4, stripGeo, hexToRgb } from './geo.js';
import * as TX from './textures.js';
import { FLAG, SURF } from '../track/trackModel.js';
import { jumpOffset } from '../track/terrain.js';
import { clamp, lerp, namespaced, wrapS, smoothstep } from '../core/util.js';

const T = () => globalThis.THREE;

export function buildWorld(scene, track, terrain, opts = {}) {
  const THREE = T();
  const q = opts.quality || 'high';
  const bio = track.biome;
  const root = new THREE.Group();
  root.name = 'evo-world';
  const disposables = [];
  const keep = o => { disposables.push(o); return o; };
  const aniso = q === 'high' ? 8 : q === 'medium' ? 4 : 1;
  const animated = [];

  // ── Himmel, Nebel, Licht ──────────────────────────────────────────────
  const sunDir = new THREE.Vector3(...bio.light.dir).normalize();
  scene.fog = new THREE.Fog(bio.fog.color, bio.fog.near, bio.fog.far * (q === 'low' ? 0.8 : 1));
  const skyMat = keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(bio.sky.top) }, horizon: { value: new THREE.Color(bio.sky.horizon) },
      sunCol: { value: new THREE.Color(bio.sky.sun) }, sunDir: { value: sunDir.clone() },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunCol; uniform vec3 sunDir; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, -0.2, 1.0); float t = pow(max(h, 0.0), 0.55);
        vec3 c = mix(horizon, top, t); if (h < 0.0) c = mix(horizon, horizon*0.92, -h*4.0);
        float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        c += sunCol * (pow(s, 600.0) * 1.6 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(2400, 32, 16)), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  root.add(sky);

  const hemi = new THREE.HemisphereLight(bio.light.hemiSky, bio.light.hemiGround, bio.light.hemiI);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(bio.light.sun, bio.light.sunI);
  sun.position.copy(sunDir).multiplyScalar(200);
  root.add(sun); root.add(sun.target);
  const shadows = q === 'high';
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 420;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
  }

  // ── Gelände ────────────────────────────────────────────────────────────
  {
    const { nx, nz, cs, minX, minZ, heights, colors } = terrain;
    const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const k = iz * nx + ix;
      pos[k * 3] = minX + ix * cs; pos[k * 3 + 1] = heights[k]; pos[k * 3 + 2] = minZ + iz * cs;
      uv[k * 2] = (minX + ix * cs) / 9; uv[k * 2 + 1] = (minZ + iz * cs) / 9;
    }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let o = 0;
    for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix, b = a + 1, c = a + nx, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    keep(g);
    const tex = keep(TX.detailTexture(bio.shoulder.kind === 'snow' ? 'snow' : bio.shoulder.kind === 'sand' ? 'sand' : 'grass'));
    tex.anisotropy = aniso;
    const m = keep(new THREE.MeshLambertMaterial({ vertexColors: true, map: tex }));
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = shadows;
    root.add(mesh);
    // Ferne Ebene, damit der Geländerand nie sichtbar wird
    const farY = terrain.farY ?? -2;
    const fg = new THREE.Mesh(keep(new THREE.PlaneGeometry(9000, 9000)), keep(new THREE.MeshLambertMaterial({ color: bio.terrain.under })));
    fg.rotation.x = -Math.PI / 2; fg.position.y = Math.min(farY, -1.5);
    root.add(fg);
  }

  // ── Wasser ─────────────────────────────────────────────────────────────
  {
    const w = bio.water;
    const m = keep(new THREE.MeshPhongMaterial({
      color: w.color, transparent: true, opacity: w.opacity, shininess: w.ice ? 120 : 90,
      specular: w.ice ? 0xffffff : 0x9fd8ff,
    }));
    const water = new THREE.Mesh(keep(new THREE.PlaneGeometry(9000, 9000, 1, 1)), m);
    water.rotation.x = -Math.PI / 2; water.position.y = 0;
    water.renderOrder = 1;
    root.add(water);
  }

  // ── Fernberge (ohne Nebel, farblich zum Horizont gemischt) ─────────────
  {
    const fm = bio.farMountains;
    const cx = (terrain.minX + terrain.maxX) / 2, cz = (terrain.minZ + terrain.maxZ) / 2;
    const R = Math.max(terrain.maxX - terrain.minX, terrain.maxZ - terrain.minZ) * 0.5 + 900;
    const rng = namespaced(track.seed, 'evo-farmount');
    const N = 160;
    const pos = [], col = [], idx = [];
    const base = new THREE.Color(fm.color).lerp(new THREE.Color(bio.sky.horizon), 0.38);
    const snow = new THREE.Color(0xf4f7fb).lerp(new THREE.Color(bio.sky.horizon), 0.3);
    const foot = base.clone().lerp(new THREE.Color(bio.fog.color), 0.55);
    let ph = [];
    for (let k = 0; k < 6; k++) ph.push({ f: 2 + Math.floor(rng() * 14), a: rng(), p: rng() * 6.283 });
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      let hgt = 0;
      for (const p of ph) hgt += p.a * Math.sin(a * p.f + p.p);
      hgt = fm.height * (0.55 + 0.25 * hgt / 2 + rng() * 0.12);
      if (fm.mesa) hgt = Math.round(hgt / 40) * 40 + 20;
      const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      pos.push(x, -30, z, x, hgt, z);
      col.push(foot.r, foot.g, foot.b);
      const top = fm.snow && hgt > fm.height * 0.62 ? snow : base;
      col.push(top.r, top.g, top.b);
      if (i < N) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    const g = keep(makeGeo(pos, idx, { color: col }));
    const m = keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = -5;
    root.add(mesh);
  }

  // ── Wolken ─────────────────────────────────────────────────────────────
  if (q !== 'low') {
    const ctex = keep(TX.cloudTexture());
    const rng = namespaced(track.seed, 'evo-clouds');
    for (let i = 0; i < 16; i++) {
      const m = keep(new THREE.SpriteMaterial({ map: ctex, fog: false, transparent: true, opacity: 0.75 + rng() * 0.2, depthWrite: false }));
      const s = new THREE.Sprite(m);
      const a = rng() * Math.PI * 2, r = 300 + rng() * 900;
      s.position.set(Math.cos(a) * r, 190 + rng() * 140, Math.sin(a) * r);
      const sc = 160 + rng() * 200;
      s.scale.set(sc, sc * 0.45, 1);
      root.add(s);
    }
  }

  // ── Fahrbahn & Seitenstreifen ──────────────────────────────────────────
  const n = track.n, ds = track.ds;
  const P = (i, d, lift = 0) => {
    const y = track.h[i] + track.tanBank[i] * d + lift;
    return [track.px[i] + track.rx[i] * d, y, track.pz[i] + track.rz[i] * d];
  };
  const isTunnel = i => !!(track.flags[i] & FLAG.TUNNEL);
  const shade = i => (isTunnel(i) ? 0.52 : 1);

  const roadSecs = [], shLSecs = [], shRSecs = [];
  for (let i = 0; i < n; i++) {
    const hw = track.halfW[i];
    roadSecs.push([P(i, -hw), P(i, -hw * 0.5), P(i, 0), P(i, hw * 0.5), P(i, hw)]);
    shLSecs.push([P(i, -(hw + track.shL[i])), P(i, -hw)]);
    shRSecs.push([P(i, hw), P(i, hw + track.shR[i])]);
  }
  const vAlong = len => (i, nxt) => ((nxt ? i + 1 : i) * ds) / len;
  const roadColors = (i) => { const s = shade(i); return [s, s, s]; };
  const surfMats = {
    [SURF.ASPHALT]: keep(new THREE.MeshLambertMaterial({ map: keep(TX.roadTexture(bio.road.asphalt, bio.road.line, aniso)), vertexColors: true })),
    [SURF.CONCRETE]: keep(new THREE.MeshLambertMaterial({ map: keep(TX.concreteTexture(aniso)), vertexColors: true })),
    [SURF.GRAVEL]: keep(new THREE.MeshLambertMaterial({ map: keep(TX.gravelTexture()), vertexColors: true })),
    [SURF.RAMP]: keep(new THREE.MeshLambertMaterial({ map: keep(TX.rampTexture()), vertexColors: true })),
  };
  for (const code of [SURF.ASPHALT, SURF.CONCRETE, SURF.GRAVEL, SURF.RAMP]) {
    const g = stripGeo(roadSecs, {
      flip: true, include: i => track.surf[i] === code,
      uAcross: k => k / 4, vAlong: vAlong(code === SURF.GRAVEL ? 6 : code === SURF.RAMP ? 8 : 12), colors: roadColors,
    });
    if (!g) continue;
    keep(g);
    const mesh = new THREE.Mesh(g, surfMats[code]);
    mesh.receiveShadow = shadows;
    root.add(mesh);
  }
  {
    const shTex = keep(TX.detailTexture(bio.shoulder.kind === 'snow' ? 'snow' : bio.shoulder.kind === 'sand' ? 'sand' : 'grass'));
    shTex.anisotropy = aniso;
    const shMat = keep(new THREE.MeshLambertMaterial({ map: shTex, vertexColors: true }));
    const sc = hexToRgb(bio.shoulder.color);
    const conc = [0.62, 0.62, 0.64];
    const col = (i) => {
      const f = track.flags[i];
      const c = f & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP) ? conc : f & (FLAG.PIT | FLAG.RAMP) ? [0.66, 0.58, 0.45] : sc;
      const s = shade(i);
      return [c[0] * s, c[1] * s, c[2] * s];
    };
    for (const secs of [shLSecs, shRSecs]) {
      const g = keep(stripGeo(secs, { flip: true, uAcross: k => k * 0.6, vAlong: vAlong(5), colors: col }));
      const mesh = new THREE.Mesh(g, shMat);
      mesh.receiveShadow = shadows;
      root.add(mesh);
    }
  }

  // ── Curbs in Kurven ─────────────────────────────────────────────────────
  {
    const curbMat = keep(new THREE.MeshLambertMaterial({ map: keep(TX.curbTexture()), vertexColors: true }));
    const isCurb = i => Math.abs(track.kappa[i]) > 0.013 && !(track.flags[i] & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP | FLAG.RAMP | FLAG.PIT | FLAG.START));
    for (const side of [-1, 1]) {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const hw = track.halfW[i];
        const a = side * hw, b = side * (hw + 1.05);
        secs.push(side < 0 ? [P(i, b, 0.035), P(i, a, 0.035)] : [P(i, a, 0.035), P(i, b, 0.035)]);
      }
      const g = stripGeo(secs, { flip: true, include: isCurb, uAcross: k => k, vAlong: vAlong(4), colors: roadColors });
      if (g) { keep(g); root.add(new THREE.Mesh(g, curbMat)); }
    }
  }

  // ── Seitliche Schürze (versteckt Nahtstellen; Brückenrand; Schanzenseite) ─
  {
    const skirtCol = i => {
      const f = track.flags[i];
      if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) return [0.74, 0.73, 0.7];
      if (f & FLAG.RAMP) return [0.95, 0.76, 0.2];
      return hexToRgb(bio.terrain.under).map(v => v * 0.85);
    };
    const skirtMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (const side of [-1, 1]) {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const d = side * (track.halfW[i] + (side < 0 ? track.shL[i] : track.shR[i]));
        const top = P(i, d);
        const f = track.flags[i];
        const depth = f & (FLAG.BRIDGE | FLAG.CROSS_UP) ? 1.5 : f & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING) ? 3.2 : 2.2;
        secs.push([top, [top[0], top[1] - depth, top[2]]]);
      }
      const g = keep(stripGeo(secs, { include: i => !isTunnel(i), colors: skirtCol }));
      root.add(new THREE.Mesh(g, skirtMat));
    }
    // Brücken-Unterseite
    const under = [];
    for (let i = 0; i < n; i++) {
      const L = -(track.halfW[i] + track.shL[i]), R = track.halfW[i] + track.shR[i];
      const a = P(i, L), b = P(i, R);
      under.push([[a[0], a[1] - 1.5, a[2]], [b[0], b[1] - 1.5, b[2]]]);
    }
    const ug = stripGeo(under, { include: i => !!(track.flags[i] & (FLAG.BRIDGE | FLAG.CROSS_UP)), colors: () => [0.55, 0.55, 0.56] });
    if (ug) { keep(ug); root.add(new THREE.Mesh(ug, skirtMat)); }
  }

  // ── Banden ───────────────────────────────────────────────────────────────
  const barrierInfo = buildBarriers(THREE, track, terrain, root, keep, P, shadows, q);

  // ── Tunnel ───────────────────────────────────────────────────────────────
  buildTunnels(THREE, track, root, keep, P, q, animated);

  // ── Brückenpfeiler ───────────────────────────────────────────────────────
  buildPillars(THREE, track, terrain, root, keep, P);

  // ── Startbereich: Linie, Startplätze, Portal mit Ampel, Tribüne ──────────
  const startLights = buildStart(THREE, track, terrain, root, keep, P, shadows);

  // ── Boost-Felder ─────────────────────────────────────────────────────────
  {
    const tex = keep(TX.boostTexture());
    const m = keep(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95, depthWrite: false }));
    for (const b of track.features.boosts) {
      const secs = [];
      const steps = 4;
      for (let k = 0; k <= steps; k++) {
        const s = b.s - b.len / 2 + (b.len * k) / steps;
        const f = track.frameAt(s);
        const pt = d => { const x = f.x + f.rx * d, z = f.z + f.rz * d; return [x, f.y + f.tanBank * d + 0.05, z]; };
        secs.push([pt(b.d - b.w / 2), pt(b.d + b.w / 2)]);
      }
      const g = keep(stripGeo(secs, { closed: false, flip: true, uAcross: k => k, vAlong: (i, nx) => (nx ? i + 1 : i) / steps }));
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 2;
      root.add(mesh);
    }
    animated.push(dt => { tex.offset.y -= dt * 1.6; });
  }

  // ── Kurvenschilder ───────────────────────────────────────────────────────
  {
    const tex = keep(TX.chevronTexture());
    const boardGeo = keep(new THREE.PlaneGeometry(2.0, 1.0));
    const mat = keep(new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    const postGeo = keep(new THREE.BoxGeometry(0.12, 1.4, 0.12));
    const postMat = keep(new THREE.MeshLambertMaterial({ color: 0x55565c }));
    const list = track.features.chevrons.filter((c, k) => k % 2 === 0);
    const boards = new THREE.InstancedMesh(boardGeo, mat, list.length);
    const posts = new THREE.InstancedMesh(postGeo, postMat, list.length * 2);
    const tmpO = new THREE.Object3D();
    list.forEach((c, k) => {
      const f = track.frameAt(c.s);
      const sh = c.side > 0 ? f.shR : f.shL;
      const barrierOff = barrierInfo.offsetAt(f.i, c.side);
      const d = c.side * (f.halfW + sh + barrierOff + 0.9);
      const x = f.x + f.rx * d, z = f.z + f.rz * d, y = terrainYNear(terrain, track, x, z, f, d) + 1.75;
      tmpO.position.set(x, y, z);
      tmpO.rotation.set(0, Math.atan2(-f.tx, -f.tz), 0);
      tmpO.scale.set(c.side > 0 ? -1 : 1, 1, 1);
      tmpO.updateMatrix();
      boards.setMatrixAt(k, tmpO.matrix);
      for (const off of [-0.7, 0.7]) {
        tmpO.position.set(x + f.tx * 0 + (-f.tz) * off * 0 + Math.cos(0) * 0, y - 0.95, z);
        tmpO.position.x += f.rx * 0; // Pfosten unter der Tafel (quer zur Fahrtrichtung)
        const px = x + (f.tz) * 0 + f.rz * 0;
        void px;
        const lx = x + Math.cos(Math.atan2(-f.tx, -f.tz)) * off, lz = z - Math.sin(Math.atan2(-f.tx, -f.tz)) * off;
        tmpO.position.set(lx, y - 0.95, lz);
        tmpO.rotation.set(0, 0, 0); tmpO.scale.set(1, 1, 1);
        tmpO.updateMatrix();
        posts.setMatrixAt(k * 2 + (off < 0 ? 0 : 1), tmpO.matrix);
      }
    });
    boards.castShadow = shadows;
    root.add(boards, posts);
  }

  // ── Item-Kapseln ─────────────────────────────────────────────────────────
  const boxMeshes = [];
  {
    const coreGeo = keep(new THREE.OctahedronGeometry(0.55, 0));
    const shellGeo = keep(new THREE.IcosahedronGeometry(1.05, 1));
    const ringGeo = keep(new THREE.TorusGeometry(1.25, 0.06, 6, 32));
    const coreMat = keep(new THREE.MeshLambertMaterial({ color: 0xffc23d, emissive: 0xff8a1a, emissiveIntensity: 0.55 }));
    const shellMat = keep(new THREE.MeshPhongMaterial({ color: 0x8fd8ff, emissive: 0x2a4f8a, emissiveIntensity: 0.35, transparent: true, opacity: 0.42, shininess: 120, specular: 0xffffff, depthWrite: false, flatShading: true }));
    const ringMat = keep(new THREE.MeshBasicMaterial({ color: 0xfff1c9 }));
    opts.boxes?.forEach(b => {
      const g = new THREE.Group();
      const core = new THREE.Mesh(coreGeo, coreMat);
      const shell = new THREE.Mesh(shellGeo, shellMat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      g.add(core, shell, ring);
      g.position.set(b.x, b.y, b.z);
      g.userData = { core, shell, ring, phase: b.i * 0.7, scale: 1 };
      root.add(g);
      boxMeshes.push(g);
    });
  }

  // ── Landschaftsobjekte ───────────────────────────────────────────────────
  buildProps(THREE, track, terrain, root, keep, shadows, q);

  scene.add(root);

  const tmpV = new THREE.Vector3();
  const world = {
    root, sun, startLights, boxMeshes,
    update(dt, time, focus, boxes) {
      for (const a of animated) a(dt, time);
      if (shadows && focus) {
        sun.target.position.set(focus.x, focus.y, focus.z);
        tmpV.copy(sunDir).multiplyScalar(220).add(sun.target.position);
        sun.position.copy(tmpV);
        sun.target.updateMatrixWorld();
      }
      if (focus) sky.position.set(focus.x, 0, focus.z);
      if (boxes) {
        for (let k = 0; k < boxMeshes.length; k++) {
          const m = boxMeshes[k], b = boxes[k], u = m.userData;
          const target = b && b.active ? 1 : 0;
          u.scale += (target - u.scale) * Math.min(1, dt * (target ? 3 : 12));
          m.visible = u.scale > 0.02;
          m.scale.setScalar(Math.max(0.001, u.scale));
          u.core.rotation.y = time * 1.6 + u.phase; u.core.rotation.x = time * 0.7;
          u.shell.rotation.y = -time * 0.5;
          u.ring.rotation.x = Math.PI / 2 + Math.sin(time * 1.3 + u.phase) * 0.35;
          u.ring.rotation.y = time * 0.9;
          m.position.y = b.y + Math.sin(time * 2 + u.phase) * 0.18;
        }
      }
    },
    dispose() {
      scene.remove(root);
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      for (const d of disposables) { try { d.dispose && d.dispose(); } catch (_) {} }
      scene.fog = null;
    },
  };
  return world;
}

function terrainYNear(terrain, track, x, z, f, d) {
  const lim = d > 0 ? f.halfW + f.shR : -(f.halfW + f.shL);
  const roadY = f.y + f.tanBank * lim;
  const ty = terrain.heightAt(x, z);
  return Math.max(ty, roadY - 0.2) > roadY + 3 ? roadY : Math.max(ty, roadY - 0.3);
}

/* ═══════════════════════════ Banden ═══════════════════════════ */
function buildBarriers(THREE, track, terrain, root, keep, P, shadows, q) {
  const n = track.n;
  const bio = track.biome;
  // Typ je Knoten und Seite
  const types = [new Array(n), new Array(n)];
  for (let si = 0; si < 2; si++) {
    const side = si ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const f = track.flags[i];
      const outside = Math.sign(track.kappa[i]) === -side; // Linkskurve (κ>0) → rechts (+1) außen
      const sh = side > 0 ? track.shR[i] : track.shL[i];
      let t;
      if (f & FLAG.TUNNEL) t = 'none';
      else if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) t = 'bridge';
      else if ((f & FLAG.BANKED) && outside) t = 'wallHigh';
      else if (outside && Math.abs(track.kappa[i]) > 0.017 && sh > 4) t = 'tires';
      else {
        const d = side * (track.halfW[i] + sh + 3);
        const x = track.px[i] + track.rx[i] * d, z = track.pz[i] + track.rz[i] * d;
        const roadY = track.h[i] + track.tanBank[i] * side * (track.halfW[i] + sh);
        const drop = roadY - terrain.heightAt(x, z);
        if (drop > 2.2 || (f & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING))) t = 'rail';
        else t = bio.barrier === 'concrete' ? 'wall' : (Math.abs(track.kappa[i]) < 0.006 ? 'fence' : 'rail');
      }
      types[si][i] = t;
    }
    // Mindestlänge je Abschnitt (keine flackernden Wechsel)
    const arr = types[si];
    for (let pass = 0; pass < 2; pass++) {
      let i = 0;
      while (i < n) {
        let j = i;
        while (j < i + n && arr[j % n] === arr[i]) j++;
        if (j - i < 6 && arr[i] !== 'none' && arr[i] !== 'bridge') {
          const prev = arr[(i - 1 + n) % n];
          for (let k = i; k < j; k++) arr[k % n] = prev;
        }
        i = j;
      }
    }
  }
  const offs = { none: 0, bridge: 0.25, wallHigh: 0.3, tires: 0.6, rail: 0.35, wall: 0.3, fence: 0.3 };

  const railMat = keep(new THREE.MeshLambertMaterial({ color: 0xb9bec7, side: THREE.DoubleSide }));
  const postMat = keep(new THREE.MeshLambertMaterial({ color: 0x8b9099 }));
  const wallMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const woodMat = keep(new THREE.MeshLambertMaterial({ color: bio.id === 'coast' ? 0xf1ece0 : 0x8a6440, side: THREE.DoubleSide }));
  const postsRail = [], postsWood = [], tires = [];
  const tmpO = new THREE.Object3D();

  for (let si = 0; si < 2; si++) {
    const side = si ? 1 : -1;
    const arr = types[si];
    const edge = i => side * (track.halfW[i] + (side > 0 ? track.shR[i] : track.shL[i]) + offs[arr[i]]);
    const base = i => P(i, edge(i));
    // Schienen- und Wandstreifen
    const strip = (type, y0, y1, mat, colors, outward = 0) => {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const b = base(i);
        const ox = track.rx[i] * side * outward, oz = track.rz[i] * side * outward;
        secs.push([[b[0] + ox, b[1] + y0, b[2] + oz], [b[0] + ox, b[1] + y1, b[2] + oz]]);
      }
      const g = stripGeo(secs, { include: i => arr[i] === type && arr[(i + 1) % n] === type, colors });
      if (g) { keep(g); const m = new THREE.Mesh(g, mat); m.castShadow = shadows; root.add(m); }
    };
    const topStrip = (type, y, w, mat, colors) => {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const b = base(i);
        const ox = track.rx[i] * side * w, oz = track.rz[i] * side * w;
        secs.push([[b[0], b[1] + y, b[2]], [b[0] + ox, b[1] + y, b[2] + oz]]);
      }
      const g = stripGeo(secs, { include: i => arr[i] === type && arr[(i + 1) % n] === type, colors });
      if (g) { keep(g); root.add(new THREE.Mesh(g, mat)); }
    };
    // Leitplanke
    strip('rail', 0.42, 0.82, railMat);
    strip('bridge', 0.55, 0.85, railMat, null, 0.05);
    // Betonwände
    const stripe = (i, k) => (Math.floor(i / 2) % 2 ? [0.86, 0.27, 0.24] : [0.95, 0.94, 0.9]);
    const plain = () => [0.78, 0.77, 0.74];
    const white = () => [0.94, 0.93, 0.9];
    strip('wallHigh', -0.2, 1.5, wallMat, stripe);
    topStrip('wallHigh', 1.5, 0.45, wallMat, stripe);
    strip('wall', -0.2, 0.95, wallMat, bio.id === 'coast' ? white : plain);
    topStrip('wall', 0.95, 0.4, wallMat, bio.id === 'coast' ? white : plain);
    strip('bridge', -0.3, 0.5, wallMat, plain);
    topStrip('bridge', 0.5, 0.35, wallMat, plain);
    // Holzzaun (zwei Latten)
    strip('fence', 0.35, 0.5, woodMat);
    strip('fence', 0.75, 0.9, woodMat);
    // Pfosten / Reifen
    for (let i = 0; i < n; i++) {
      const t = arr[i];
      if (t === 'rail' && i % 2 === 0) postsRail.push(base(i));
      else if (t === 'fence' && i % 2 === 0) postsWood.push(base(i));
      else if (t === 'tires') {
        const b = base(i);
        for (const off of [0, 1.5]) {
          const x = b[0] + track.tx[i] * off, z = b[2] + track.tz[i] * off;
          tires.push([x, b[1], z, (i + (off ? 1 : 0)) % 2]);
        }
      }
    }
  }
  const inst = (geo, mat, list, yOff, shadow) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, k) => { tmpO.position.set(p[0], p[1] + yOff, p[2]); tmpO.rotation.set(0, 0, 0); tmpO.scale.set(1, 1, 1); tmpO.updateMatrix(); im.setMatrixAt(k, tmpO.matrix); });
    im.castShadow = shadow;
    root.add(im);
    return im;
  };
  inst(keep(new THREE.BoxGeometry(0.16, 0.95, 0.16)), postMat, postsRail, 0.45, false);
  inst(keep(new THREE.BoxGeometry(0.18, 1.15, 0.18)), woodMat, postsWood, 0.5, false);
  if (tires.length) {
    const tg = keep(new THREE.CylinderGeometry(0.55, 0.55, 0.9, q === 'low' ? 8 : 12));
    const tm = keep(new THREE.MeshLambertMaterial({ color: 0xffffff }));
    const im = new THREE.InstancedMesh(tg, tm, tires.length);
    const cA = new THREE.Color(0x2a2a30), cB = new THREE.Color(0xe8e4dc), cC = new THREE.Color(0xd9473f);
    tires.forEach((p, k) => {
      tmpO.position.set(p[0], p[1] + 0.45, p[2]); tmpO.rotation.set(0, 0, 0); tmpO.scale.set(1, 1, 1); tmpO.updateMatrix();
      im.setMatrixAt(k, tmpO.matrix);
      im.setColorAt(k, p[3] ? (k % 4 < 2 ? cB : cC) : cA);
    });
    im.castShadow = shadows;
    root.add(im);
  }
  return { types, offsetAt: (i, side) => offs[types[side > 0 ? 1 : 0][i]] || 0 };
}

/* ═══════════════════════════ Tunnel ═══════════════════════════ */
function buildTunnels(THREE, track, root, keep, P, q, animated) {
  if (!track.features.tunnels.length) return;
  const tex = keep(TX.tunnelTexture());
  const mat = keep(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide, emissive: 0x2b2620, emissiveIntensity: 0.6 }));
  const lampMat = keep(new THREE.MeshBasicMaterial({ color: 0xffe2a6 }));
  const lampGeo = keep(new THREE.BoxGeometry(0.5, 0.12, 2.4));
  const portalMat = keep(new THREE.MeshLambertMaterial({ color: 0x9e9a92 }));
  const lamps = [];
  const tmpO = new THREE.Object3D();
  for (const tn of track.features.tunnels) {
    const secs = [];
    const s0 = tn.s0 - 1, s1 = tn.s1 + 1;
    const steps = Math.ceil((s1 - s0) / 3);
    const ARC = 9;
    for (let k = 0; k <= steps; k++) {
      const s = s0 + (s1 - s0) * k / steps;
      const f = track.frameAt(s);
      const L = -(f.halfW + f.shL + 0.15), R = f.halfW + f.shR + 0.15;
      const W = R - L, cx = (L + R) / 2;
      const yL = f.y + f.tanBank * L, yR = f.y + f.tanBank * R;
      const wallH = 3.3, roof = 3.4;
      const sec = [];
      const pt = (d, y) => [f.x + f.rx * d, y, f.z + f.rz * d];
      sec.push(pt(L, yL - 0.3));
      sec.push(pt(L, yL + wallH));
      for (let a = 1; a < ARC; a++) {
        const th = Math.PI * (1 - a / ARC);
        const d = cx + Math.cos(th) * W / 2;
        const yb = lerp(yL, yR, (d - L) / W) + wallH;
        sec.push(pt(d, yb + Math.sin(th) * roof));
      }
      sec.push(pt(R, yR + wallH));
      sec.push(pt(R, yR - 0.3));
      secs.push(sec);
      if (k % 4 === 2) {
        const ly = f.y + wallH + roof - 0.15;
        tmpO.position.set(f.x + f.rx * cx, ly, f.z + f.rz * cx);
        tmpO.rotation.set(0, Math.atan2(f.tx, f.tz), 0);
        tmpO.updateMatrix();
        lamps.push(tmpO.matrix.clone());
      }
    }
    const m = secs[0].length;
    const g = keep(stripGeo(secs, {
      closed: false, uAcross: k => k / 3, vAlong: (i, nx) => (nx ? i + 1 : i) * 0.75,
      colors: (i, k) => { const v = k === 0 || k === m - 1 ? 0.55 : 0.85; return [v, v, v * 0.97]; },
    }));
    root.add(new THREE.Mesh(g, mat));
    // Portale
    for (const [s, dir] of [[tn.s0 - 1, -1], [tn.s1 + 1, 1]]) {
      const f = track.frameAt(s);
      const L = -(f.halfW + f.shL + 0.15), R = f.halfW + f.shR + 0.15;
      const W = R - L, cx = (L + R) / 2;
      const yaw = Math.atan2(f.tx, f.tz);
      const grp = new THREE.Group();
      const pil = keep(new THREE.BoxGeometry(2.2, 9, 1.6));
      const top = keep(new THREE.BoxGeometry(W + 4.4, 3.2, 1.8));
      const a = new THREE.Mesh(pil, portalMat); a.position.set(-W / 2 - 1.1, 3.5, 0);
      const b = new THREE.Mesh(pil, portalMat); b.position.set(W / 2 + 1.1, 3.5, 0);
      const c = new THREE.Mesh(top, portalMat); c.position.set(0, 3.3 + 3.4 + 1.2, 0);
      const stripeM = keep(new THREE.MeshBasicMaterial({ color: 0xe3a23b }));
      const st = new THREE.Mesh(keep(new THREE.BoxGeometry(W + 4.5, 0.35, 1.85)), stripeM); st.position.set(0, 3.3 + 3.4 - 0.1, 0);
      grp.add(a, b, c, st);
      grp.position.set(f.x + f.rx * cx, f.y - 0.5, f.z + f.rz * cx);
      grp.rotation.y = yaw;
      // Pfeiler stehen links/rechts quer zur Fahrtrichtung
      grp.children.forEach(ch => { ch.position.x *= -1; });
      root.add(grp);
      void dir;
    }
  }
  if (lamps.length) {
    const im = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length);
    lamps.forEach((mm, k) => im.setMatrixAt(k, mm));
    root.add(im);
  }
}

/* ═══════════════════════════ Brückenpfeiler ═══════════════════════════ */
function buildPillars(THREE, track, terrain, root, keep, P) {
  const list = [];
  const loc = {};
  for (const b of track.features.bridges) {
    const len = b.s1 - b.s0;
    const count = Math.max(2, Math.round(len / 16));
    for (let k = 0; k <= count; k++) {
      const s = b.s0 + len * k / count;
      const f = track.frameAt(s);
      for (const off of [-0.45, 0.45]) {
        const d = off * f.halfW;
        const x = f.x + f.rx * d, z = f.z + f.rz * d;
        const top = f.y + f.tanBank * d - 1.5;
        let bottom = Math.min(terrain.heightAt(x, z), top - 0.5) - 2;
        if (b.overpass) {
          // Nicht auf der unteren Fahrbahn
          track.locate(x, z, -1, loc, top - 9);
          const far = Math.abs(((loc.s - s + track.L * 1.5) % track.L) - track.L / 2) < track.L / 2 - 30;
          if (far && Math.abs(loc.d) < loc.halfW + Math.max(loc.shL, loc.shR) + 1.5) continue;
          if (far) bottom = Math.min(bottom, track.height(loc.s) - 1);
        }
        const h = top - bottom;
        if (h < 1.5) continue;
        list.push([x, bottom + h / 2, z, h, Math.atan2(f.tx, f.tz)]);
      }
    }
  }
  if (!list.length) return;
  const g = keep(new THREE.BoxGeometry(1.5, 1, 1.5));
  const m = keep(new THREE.MeshLambertMaterial({ color: 0xa8a59e }));
  const im = new THREE.InstancedMesh(g, m, list.length);
  const tmpO = new THREE.Object3D();
  list.forEach((p, k) => { tmpO.position.set(p[0], p[1], p[2]); tmpO.rotation.set(0, p[4], 0); tmpO.scale.set(1, p[3], 1); tmpO.updateMatrix(); im.setMatrixAt(k, tmpO.matrix); });
  root.add(im);
}

/* ═══════════════════════════ Start ═══════════════════════════ */
function buildStart(THREE, track, terrain, root, keep, P, shadows) {
  // Ziellinie (Schachbrett)
  {
    const secs = [];
    for (const s of [-1.1, 1.1]) {
      const f = track.frameAt(s);
      const pt = d => [f.x + f.rx * d, f.y + f.tanBank * d + 0.04, f.z + f.rz * d];
      secs.push([pt(-f.halfW), pt(f.halfW)]);
    }
    const tex = keep(TX.checkerTexture());
    tex.repeat.set(Math.round(track.halfW[0] / 2), 1);
    const g = keep(stripGeo(secs, { closed: false, flip: true, uAcross: k => k, vAlong: (i, nx) => (nx ? 1 : 0) }));
    root.add(new THREE.Mesh(g, keep(new THREE.MeshLambertMaterial({ map: tex }))));
  }
  // Startplätze (weiße Winkel)
  {
    const m = keep(new THREE.MeshBasicMaterial({ color: 0xf4f1e6 }));
    const g1 = keep(new THREE.PlaneGeometry(3.2, 0.25));
    const tmpO = new THREE.Object3D();
    const im = new THREE.InstancedMesh(g1, m, 12);
    for (let k = 0; k < 12; k++) {
      const row = Math.floor(k / 2), side = k % 2 ? 1 : -1;
      const s = track.L - 9 - row * 7.5 + 2.6;
      const f = track.frameAt(s);
      const d = side * f.halfW * 0.36 + (row % 2 ? 0.6 : -0.6) * side;
      tmpO.position.set(f.x + f.rx * d, f.y + f.tanBank * d + 0.04, f.z + f.rz * d);
      tmpO.rotation.set(-Math.PI / 2, 0, Math.atan2(f.tx, f.tz) + Math.PI / 2, 'YXZ');
      tmpO.rotation.set(-Math.PI / 2, 0, 0);
      tmpO.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.atan2(f.tx, f.tz) + Math.PI / 2);
      tmpO.updateMatrix();
      im.setMatrixAt(k, tmpO.matrix);
    }
    root.add(im);
  }
  // Portal mit Banner und Startampel
  const f = track.frameAt(3);
  const L = -(f.halfW + f.shL + 1.2), R = f.halfW + f.shR + 1.2;
  const W = R - L, cx = (L + R) / 2;
  const grp = new THREE.Group();
  const darkM = keep(new THREE.MeshStandardMaterial({ color: 0x2b2540, roughness: 0.5, metalness: 0.3 }));
  const pil = keep(new THREE.BoxGeometry(1.0, 8.4, 1.0));
  const a = new THREE.Mesh(pil, darkM); a.position.set(L - cx, 4.2, 0);
  const b = new THREE.Mesh(pil, darkM); b.position.set(R - cx, 4.2, 0);
  const beam = new THREE.Mesh(keep(new THREE.BoxGeometry(W + 1, 1.9, 0.9)), darkM); beam.position.set(0, 8.1, 0);
  const bannerTex = keep(TX.bannerTexture('TURBO RUSH EVOLUTION'));
  const bm = keep(new THREE.MeshBasicMaterial({ map: bannerTex }));
  const banner1 = new THREE.Mesh(keep(new THREE.PlaneGeometry(Math.min(W, 22), 1.6)), bm);
  banner1.position.set(0, 8.1, -0.47); banner1.rotation.y = Math.PI;
  const banner2 = banner1.clone(); banner2.position.z = 0.47; banner2.rotation.y = 0;
  grp.add(a, b, beam, banner1, banner2);
  a.castShadow = b.castShadow = beam.castShadow = shadows;
  // Ampel: 5 Lampen, Blick zur Startaufstellung (−Tangente)
  const lampGeo = keep(new THREE.SphereGeometry(0.34, 14, 10));
  const lights = [];
  for (let k = 0; k < 5; k++) {
    const m = new THREE.MeshBasicMaterial({ color: 0x2a2238 });
    keep(m);
    const l = new THREE.Mesh(lampGeo, m);
    l.position.set((k - 2) * 0.95, 6.75, -0.55);
    grp.add(l);
    lights.push(l);
  }
  const box = new THREE.Mesh(keep(new THREE.BoxGeometry(5.6, 1.1, 0.5)), darkM);
  box.position.set(0, 6.75, -0.25);
  grp.add(box);
  grp.position.set(f.x + f.rx * cx, f.y + f.tanBank * cx, f.z + f.rz * cx);
  grp.rotation.y = Math.atan2(f.tx, f.tz);
  // Gruppe ist entlang lokaler x quer, z längs → um 0 drehen passt (Pfeiler bei ±x)
  grp.children.forEach(ch => { ch.position.x *= -1; });
  root.add(grp);

  // Tribüne auf der Seite mit mehr Platz
  {
    const sStart = track.L - 62;
    const side = track.shR[Math.floor(sStart / track.ds) % track.n] >= track.shL[Math.floor(sStart / track.ds) % track.n] ? 1 : -1;
    const crowdC = document.createElement('canvas'); crowdC.width = 256; crowdC.height = 64;
    const cx2 = crowdC.getContext('2d');
    cx2.fillStyle = '#4a4560'; cx2.fillRect(0, 0, 256, 64);
    const cols = ['#e8573f', '#f2c230', '#3b6fd1', '#ffffff', '#4c9e5a', '#d8558e', '#ff8f3d', '#86cdb0'];
    let seed = 7;
    const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 520; i++) { cx2.fillStyle = cols[Math.floor(r() * cols.length)]; cx2.beginPath(); cx2.arc(r() * 256, r() * 64, 2.3, 0, 7); cx2.fill(); }
    const ct = new THREE.CanvasTexture(crowdC); keep(ct);
    ct.wrapS = ct.wrapT = THREE.RepeatWrapping;
    const crowdM = keep(new THREE.MeshLambertMaterial({ map: ct }));
    const standM = keep(new THREE.MeshLambertMaterial({ color: 0x8e8aa0 }));
    const roofM = keep(new THREE.MeshStandardMaterial({ color: 0x3b6fd1, roughness: 0.6 }));
    for (let k = 0; k < 3; k++) {
      const s = sStart + k * 18;
      const fr = track.frameAt(s);
      const sh = side > 0 ? fr.shR : fr.shL;
      const d = side * (fr.halfW + sh + 7);
      const x = fr.x + fr.rx * d, z = fr.z + fr.rz * d;
      const baseY = Math.min(terrain.heightAt(x, z), fr.y);
      const g = new THREE.Group();
      for (let t = 0; t < 4; t++) {
        const step = new THREE.Mesh(keep(new THREE.BoxGeometry(16, 1.0 + t * 1.0, 2.2)), t % 2 ? standM : standM);
        step.position.set(0, (1.0 + t * 1.0) / 2, t * 2.2 * side * -1 * -1);
        const crowd = new THREE.Mesh(keep(new THREE.PlaneGeometry(15.6, 0.9)), crowdM);
        crowd.position.set(0, 1.0 + t * 1.0 + 0.4, t * 2.2 - 1.12);
        crowd.rotation.y = Math.PI;
        g.add(step, crowd);
      }
      const roof = new THREE.Mesh(keep(new THREE.BoxGeometry(17, 0.3, 10)), roofM);
      roof.position.set(0, 7.2, 3.3); roof.rotation.x = -0.12;
      g.add(roof);
      for (const px of [-7.8, 7.8]) { const p = new THREE.Mesh(keep(new THREE.BoxGeometry(0.3, 7, 0.3)), standM); p.position.set(px, 3.5, 7.6); g.add(p); }
      g.position.set(x, baseY, z);
      // lokale +z zeigt von der Strecke weg
      g.rotation.y = Math.atan2(fr.rx * side, fr.rz * side);
      g.children.forEach(ch => { ch.castShadow = shadows; });
      root.add(g);
    }
  }
  return lights;
}

/* ═══════════════════════════ Landschaftsobjekte ═══════════════════════════ */
function buildProps(THREE, track, terrain, root, keep, shadows, q) {
  const kinds = {};
  for (const p of terrain.props) (kinds[p.kind] ||= []).push(p);
  for (const p of terrain.specials) (kinds[p.kind] ||= []).push(p);
  const density = q === 'low' ? 0.45 : q === 'medium' ? 0.75 : 1;
  const geos = propGeometries(THREE, keep, q);
  const mat = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const flatMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const tmpO = new THREE.Object3D();
  const tint = new THREE.Color();
  for (const kind in kinds) {
    const def = geos[kind];
    if (!def) continue;
    let list = kinds[kind];
    if (density < 1 && !['mesa', 'cabin', 'house', 'lighthouse', 'arch', 'snowman'].includes(kind)) list = list.filter((_, i) => (i * 0.618) % 1 < density);
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(def.geo, def.flat ? flatMat : mat, list.length);
    list.forEach((p, k) => {
      const sc = p.s * (def.scale || 1);
      tmpO.position.set(p.x, p.y + (def.yOff || 0) * sc, p.z);
      tmpO.rotation.set(0, p.r, 0);
      tmpO.scale.set(sc, sc * (def.stretch ? 0.85 + p.c * 0.4 : 1), sc);
      tmpO.updateMatrix();
      im.setMatrixAt(k, tmpO.matrix);
      const v = 0.86 + p.c * 0.26;
      tint.setRGB(v, v * (def.hueVar ? 0.94 + p.c * 0.1 : 1), v);
      im.setColorAt(k, tint);
    });
    im.castShadow = shadows && kind !== 'rock' && kind !== 'bush';
    im.receiveShadow = false;
    root.add(im);
  }
}

function propGeometries(THREE, keep, q) {
  const seg = q === 'low' ? 5 : 7;
  const M = mat4;
  const g = {};
  const cone = (r, h, s = seg) => new THREE.ConeGeometry(r, h, s);
  const cyl = (r1, r2, h, s = seg) => new THREE.CylinderGeometry(r1, r2, h, s);
  g.pine = { geo: keep(mergeGeos([
    { geo: cyl(0.28, 0.38, 2.4), matrix: M(0, 1.2, 0), color: 0x6b4a2f },
    { geo: cone(2.4, 4.2), matrix: M(0, 3.8, 0), color: 0x2f6b3c },
    { geo: cone(1.9, 3.4), matrix: M(0, 5.6, 0), color: 0x35784a },
    { geo: cone(1.2, 2.6), matrix: M(0, 7.2, 0), color: 0x3d8653 },
  ])), stretch: true, hueVar: true };
  g.snowpine = { geo: keep(mergeGeos([
    { geo: cyl(0.28, 0.38, 2.4), matrix: M(0, 1.2, 0), color: 0x6b4a2f },
    { geo: cone(2.4, 4.2), matrix: M(0, 3.8, 0), color: 0x2f5f4a },
    { geo: cone(1.95, 1.6), matrix: M(0, 5.0, 0), color: 0xf4f8fc },
    { geo: cone(1.9, 3.4), matrix: M(0, 5.7, 0), color: 0x356a55 },
    { geo: cone(1.25, 2.4), matrix: M(0, 7.3, 0), color: 0xf4f8fc },
  ])), stretch: true };
  {
    const parts = [];
    for (let k = 0; k < 6; k++) parts.push({ geo: cyl(0.22 - k * 0.015, 0.25 - k * 0.015, 1.25), matrix: M(Math.sin(k * 0.35) * 0.5 * k * 0.25, 0.6 + k * 1.15, 0, 0, 1, 1, 1, 0, -0.12 * (k * 0.3)), color: 0x9a7650 });
    const topX = Math.sin(5 * 0.35) * 0.5 * 5 * 0.25, topY = 7.3;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      parts.push({ geo: new THREE.BoxGeometry(0.7, 0.08, 3.4), matrix: M(topX + Math.sin(a) * 1.5, topY - 0.35, Math.cos(a) * 1.5, a, 1, 1, 1, 0.42, 0), color: 0x4f9a45 });
    }
    parts.push({ geo: new THREE.SphereGeometry(0.45, 6, 5), matrix: M(topX, topY, 0), color: 0x6b4a2f });
    g.palm = { geo: keep(mergeGeos(parts)), hueVar: true };
  }
  g.cactus = { geo: keep(mergeGeos([
    { geo: cyl(0.42, 0.48, 4.2), matrix: M(0, 2.1, 0), color: 0x5b8f4a },
    { geo: new THREE.SphereGeometry(0.42, seg, 5), matrix: M(0, 4.2, 0), color: 0x5b8f4a },
    { geo: cyl(0.26, 0.28, 1.6), matrix: M(0.95, 2.4, 0), color: 0x5b8f4a },
    { geo: cyl(0.26, 0.28, 0.9), matrix: M(0.55, 1.75, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x5b8f4a },
    { geo: cyl(0.24, 0.26, 1.2), matrix: M(-0.85, 3.0, 0), color: 0x5b8f4a },
    { geo: cyl(0.24, 0.26, 0.7), matrix: M(-0.5, 2.5, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x5b8f4a },
  ])), stretch: true };
  g.rock = { geo: keep(mergeGeos([{ geo: new THREE.DodecahedronGeometry(1.4, 0), matrix: M(0, 0.4, 0, 0, 1.3, 0.75, 1.1), color: 0x8f8a80 }])), flat: true, hueVar: true };
  g.bush = { geo: keep(mergeGeos([
    { geo: new THREE.IcosahedronGeometry(1.1, 0), matrix: M(0, 0.8, 0), color: 0x4b8a3e },
    { geo: new THREE.IcosahedronGeometry(0.8, 0), matrix: M(0.8, 0.6, 0.3), color: 0x579847 },
  ])), flat: true, hueVar: true };
  g.cabin = { geo: keep(mergeGeos([
    { geo: new THREE.BoxGeometry(7, 4, 5.5), matrix: M(0, 2, 0), color: 0x8a5a36 },
    { geo: new THREE.CylinderGeometry(0.01, 4.6, 3, 4, 1), matrix: M(0, 5.4, 0, Math.PI / 4, 1.12, 1, 0.86), color: 0x8f3b32 },
    { geo: new THREE.BoxGeometry(1.2, 2.2, 0.1), matrix: M(0, 1.1, 2.8), color: 0x4a3020 },
  ])), flat: true };
  g.house = { geo: keep(mergeGeos([
    { geo: new THREE.BoxGeometry(8, 5, 7), matrix: M(0, 2.5, 0), color: 0xf2ece0 },
    { geo: new THREE.CylinderGeometry(0.01, 5.8, 3, 4, 1), matrix: M(0, 6.5, 0, Math.PI / 4, 1.0, 1, 0.9), color: 0xd0643d },
    { geo: new THREE.BoxGeometry(1.4, 1.4, 0.1), matrix: M(-2, 3, 3.55), color: 0x3b6fd1 },
    { geo: new THREE.BoxGeometry(1.4, 1.4, 0.1), matrix: M(2, 3, 3.55), color: 0x3b6fd1 },
  ])), flat: true };
  g.lighthouse = { geo: keep(mergeGeos([
    { geo: cyl(1.6, 2.4, 6, 12), matrix: M(0, 3, 0), color: 0xf4f1ea },
    { geo: cyl(1.4, 1.6, 6, 12), matrix: M(0, 9, 0), color: 0xd9473f },
    { geo: cyl(1.2, 1.4, 5, 12), matrix: M(0, 14.5, 0), color: 0xf4f1ea },
    { geo: cyl(1.5, 1.5, 2, 12), matrix: M(0, 18, 0), color: 0xffe08a },
    { geo: cone(1.7, 1.8, 12), matrix: M(0, 19.9, 0), color: 0x2b2540 },
  ])) };
  g.mesa = { geo: keep(mergeGeos([
    { geo: cyl(14, 18, 16, 9), matrix: M(0, 8, 0), color: 0xb5683f },
    { geo: cyl(13.2, 14, 5, 9), matrix: M(0, 18.5, 0), color: 0xc98552 },
    { geo: cyl(18.5, 20, 3, 9), matrix: M(0, 1.5, 0), color: 0xa45a36 },
  ])), flat: true };
  g.arch = { geo: keep(mergeGeos([
    { geo: new THREE.TorusGeometry(9, 2.4, 6, 12, Math.PI), matrix: M(0, 0, 0), color: 0xb5683f },
  ])), flat: true };
  g.snowman = { geo: keep(mergeGeos([
    { geo: new THREE.SphereGeometry(1.1, 10, 8), matrix: M(0, 1.0, 0), color: 0xffffff },
    { geo: new THREE.SphereGeometry(0.8, 10, 8), matrix: M(0, 2.5, 0), color: 0xffffff },
    { geo: new THREE.SphereGeometry(0.55, 10, 8), matrix: M(0, 3.6, 0), color: 0xffffff },
    { geo: cone(0.12, 0.6, 6), matrix: M(0, 3.6, 0.65, 0, 1, 1, 1, Math.PI / 2, 0), color: 0xff8f3d },
    { geo: cyl(0.4, 0.4, 0.6, 10), matrix: M(0, 4.3, 0), color: 0x2b2540 },
  ])) };
  g.fence = null;
  return g;
}

export { smoothstep, clamp, wrapS, jumpOffset };
