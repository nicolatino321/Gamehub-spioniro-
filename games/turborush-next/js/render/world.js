/**
 * world.js – baut die komplette 3D-Welt einer Turbo-Rush-Rennstrecke im Low-Poly-Stil (THREE r128).
 *
 * Basis wie Turbo Rush Evolution (gleiche Fläche wie die Physik, facettiertes Gelände),
 * dazu Rennstrecken-Ausstattung: Kiesbetten außen in Kurven, Werbemauern mit Fangzaun,
 * Reifenstapel, Boxengebäude an der Startgeraden, Streckenposten, Checkpoint-Tore.
 *
 * Gelände als facettierte Dreiecke (eine Farbe + Flächennormale je Dreieck,
 * abseits der Strecke große Grobfacetten), facettiertes Wasser, gestaffelte
 * Low-Poly-Fernberge, Wolken aus Ikosaedern, instanzierte Landschaftsobjekte.
 * Fahrbahn, Banden, Tunnel mit Portalbauwerken, Brücken, Schanzen, Zieltor (keine Tribünen).
 * Gleiche Fläche wie die Physik: y(s,d) = h(s) + tanβ·d.
 */
import { makeGeo, mergeGeos, mat4, stripGeo, hexToRgb } from './geo.js';
import * as TX from './textures.js';
import { FLAG, SURF } from '../track/trackModel.js';
import { jumpOffset, PORTAL_OUT, hoodOut, hoodBack } from '../track/terrain.js';
import { clamp, lerp, namespaced, wrapS, smoothstep } from '../core/util.js';

const T = () => globalThis.THREE;
const TUBE_WALL = 3.3, TUBE_ROOF = 3.4, HOOD_TOP = 9.2;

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
  const shadows = q === 'high';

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
      void main(){ float h = clamp(vDir.y, -0.2, 1.0); float t = pow(max(h, 0.0), 0.6);
        vec3 c = mix(horizon, top, t); if (h < 0.0) c = horizon;
        float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        c += sunCol * (step(0.9993, s) * 0.9 + pow(s, 14.0) * 0.16);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(2400, 24, 12)), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  root.add(sky);

  const hemi = new THREE.HemisphereLight(bio.light.hemiSky, bio.light.hemiGround, bio.light.hemiI);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(bio.light.sun, bio.light.sunI);
  sun.position.copy(sunDir).multiplyScalar(200);
  root.add(sun); root.add(sun.target);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 420;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
  }

  // ── Gelände: facettierte Dreiecke ─────────────────────────────────────
  const terrainStats = buildTerrainMesh(THREE, terrain, root, keep, shadows);

  // ── Ferne Ebene hinter dem Randgebirge (unter dem Wasserspiegel, damit sie
  //    keine Flusstäler überdeckt; vom Fahrweg aus verdeckt das Randgebirge sie) ──
  {
    const c = new THREE.Color(bio.terrain.mid).lerp(new THREE.Color(bio.fog.color), 0.45);
    const fg = new THREE.Mesh(keep(new THREE.PlaneGeometry(9000, 9000)), keep(new THREE.MeshLambertMaterial({ color: c })));
    fg.rotation.x = -Math.PI / 2; fg.position.y = Math.min(-3, terrainStats.minH - 2);
    root.add(fg);
  }

  // ── Wasser (nur wenn das Gelände irgendwo darunter reicht) ─────────────
  if (terrainStats.minH < 0.6) buildWater(THREE, bio, terrain, root, keep, animated, q);

  // ── Fernberge in zwei Staffeln ─────────────────────────────────────────
  buildFarMountains(THREE, track, terrain, root, keep);

  // ── Wolken aus Ikosaedern ──────────────────────────────────────────────
  if (q !== 'low') buildClouds(THREE, track, terrain, root, keep, animated);

  // ── Fahrbahn & Seitenstreifen ──────────────────────────────────────────
  const n = track.n, ds = track.ds;
  const P = (i, d, lift = 0) => {
    const y = track.h[i] + track.tanBank[i] * d + lift;
    return [track.px[i] + track.rx[i] * d, y, track.pz[i] + track.rz[i] * d];
  };
  const isTunnel = i => !!(track.flags[i] & FLAG.TUNNEL);
  const shade = i => (isTunnel(i) ? 0.55 : 1);
  // Knoten im Portalbauwerk (vor/hinter jedem Tunnel), dort keine Banden
  const portalNode = new Uint8Array(n);
  for (const tn of track.features.tunnels) {
    for (const [a, b] of [[tn.s0 - PORTAL_OUT - 1.5, tn.s0], [tn.s1, tn.s1 + PORTAL_OUT + 1.5]]) {
      for (let s = a; s <= b; s += ds * 0.5) portalNode[Math.round(wrapS(s, track.L) / ds) % n] = 1;
    }
  }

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
    // Seitenstreifen: flache Farbe wie das Bankett daneben
    const shMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const sc = hexToRgb(bio.shoulder.color);
    const conc = [0.66, 0.65, 0.66];
    const gravel = bio.runoff ? hexToRgb(bio.runoff.gravel) : sc;
    // Rennstrecke: außen in Kurven mit breiter Auslaufzone ein Kiesbett, sonst Rasen
    const colSide = side => (i) => {
      const f = track.flags[i];
      const sh = side > 0 ? track.shR[i] : track.shL[i];
      const outside = Math.sign(track.kappa[i]) === side && Math.abs(track.kappa[i]) > 0.008 && sh > 3.2;
      const c = f & (FLAG.TUNNEL | FLAG.BRIDGE | FLAG.CROSS_UP) ? conc : f & (FLAG.PIT | FLAG.RAMP) ? [0.7, 0.6, 0.45] : (bio.circuit && outside ? gravel : sc);
      const s = shade(i) * (Math.floor(i / 3) % 2 ? 0.985 : 1);
      return [c[0] * s, c[1] * s, c[2] * s];
    };
    for (const [secs, side] of [[shLSecs, -1], [shRSecs, 1]]) {
      const g = keep(stripGeo(secs, { flip: true, colors: colSide(side) }));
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

  // ── Seitliche Schürze (Brückenrand, Schanzenseite, Dammkante) ─────────────
  {
    // Schürze in Boden-/Bankettfarbe: wo sie über das Gelände schaut, wirkt sie wie Erdreich
    const soil = hexToRgb(bio.shoulder.color);
    const skirtCol = i => {
      const f = track.flags[i];
      if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) return [0.74, 0.73, 0.7];
      if (f & FLAG.RAMP) return [0.95, 0.76, 0.2];
      return [soil[0] * 0.86, soil[1] * 0.86, soil[2] * 0.86];
    };
    const skirtMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (const side of [-1, 1]) {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const d = side * (track.halfW[i] + (side < 0 ? track.shL[i] : track.shR[i]));
        const top = P(i, d);
        const f = track.flags[i];
        const depth = f & (FLAG.BRIDGE | FLAG.CROSS_UP) ? 1.5 : f & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING) ? 3.2 : 1.6;
        secs.push([top, [top[0], top[1] - depth, top[2]]]);
      }
      const g = keep(stripGeo(secs, { include: i => !isTunnel(i) && !portalNode[i], colors: skirtCol }));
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
  const barrierInfo = buildBarriers(THREE, track, terrain, root, keep, P, shadows, q, portalNode);

  // ── Tunnel mit Portalbauwerken ───────────────────────────────────────────
  buildTunnels(THREE, track, terrain, root, keep, q);

  // ── Brückenpfeiler ───────────────────────────────────────────────────────
  buildPillars(THREE, track, terrain, root, keep);

  // ── Startbereich: Linie, Startplätze, Zieltor mit Ampel ──────────────────
  const startLights = buildStart(THREE, track, terrain, root, keep, shadows);
  if (bio.circuit) {
    buildPits(THREE, track, terrain, root, keep, shadows);
    buildMarshals(THREE, track, terrain, root, keep);
  }
  const gates = buildCheckpointGates(THREE, track, root, keep, opts.checkpoints || []);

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
    const postGeo = keep(new THREE.BoxGeometry(0.14, 1.4, 0.14));
    const postMat = keep(new THREE.MeshLambertMaterial({ color: 0x55565c }));
    const list = track.features.chevrons.filter((c, k) => k % 2 === 0);
    const boards = new THREE.InstancedMesh(boardGeo, mat, Math.max(1, list.length));
    const posts = new THREE.InstancedMesh(postGeo, postMat, Math.max(1, list.length * 2));
    boards.count = list.length; posts.count = list.length * 2;
    const tmpO = new THREE.Object3D();
    list.forEach((c, k) => {
      const f = track.frameAt(c.s);
      const sh = c.side > 0 ? f.shR : f.shL;
      const barrierOff = barrierInfo.offsetAt(f.i, c.side);
      const d = c.side * (f.halfW + sh + barrierOff + 0.9);
      const x = f.x + f.rx * d, z = f.z + f.rz * d, y = terrainYNear(terrain, x, z, f, d) + 1.75;
      const yaw = Math.atan2(-f.tx, -f.tz);
      tmpO.position.set(x, y, z);
      tmpO.rotation.set(0, yaw, 0);
      tmpO.scale.set(c.side > 0 ? -1 : 1, 1, 1);
      tmpO.updateMatrix();
      boards.setMatrixAt(k, tmpO.matrix);
      for (const off of [-0.7, 0.7]) {
        // Pfosten unter den Tafelenden (lokale x-Achse der Tafel)
        tmpO.position.set(x + Math.cos(yaw) * off, y - 0.95, z - Math.sin(yaw) * off);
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
    const shellGeo = keep(new THREE.IcosahedronGeometry(1.05, 0));
    const ringGeo = keep(new THREE.TorusGeometry(1.25, 0.07, 4, 12));
    const coreMat = keep(new THREE.MeshLambertMaterial({ color: 0xffc23d, emissive: 0xff8a1a, emissiveIntensity: 0.55 }));
    const shellMat = keep(new THREE.MeshPhongMaterial({ color: 0x8fd8ff, emissive: 0x2a4f8a, emissiveIntensity: 0.35, transparent: true, opacity: 0.45, shininess: 120, specular: 0xffffff, depthWrite: false, flatShading: true }));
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
  buildProps(THREE, terrain, root, keep, shadows, q);

  scene.add(root);

  const tmpV = new THREE.Vector3();
  let time = 0;
  const world = {
    root, sun, startLights, boxMeshes, gates, stats: terrainStats,
    update(dt, t, focus, boxes) {
      time = t;
      for (const a of animated) a(dt, time, focus);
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

function terrainYNear(terrain, x, z, f, d) {
  const lim = d > 0 ? f.halfW + f.shR : -(f.halfW + f.shL);
  const roadY = f.y + f.tanBank * lim;
  const ty = terrain.heightAt(x, z);
  return Math.max(ty, roadY - 0.2) > roadY + 3 ? roadY : Math.max(ty, roadY - 0.3);
}

/* ═══════════════════════════ Gelände ═══════════════════════════ */
function buildTerrainMesh(THREE, terrain, root, keep, shadows) {
  const { nx, nz, cs, minX, minZ, heights, hidden, roadE, coarse } = terrain;
  const F = coarse.F;
  const maxTris = (nx - 1) * (nz - 1) * 2;
  const pos = new Float32Array(maxTris * 9), nor = new Float32Array(maxTris * 9), col = new Float32Array(maxTris * 9);
  let o = 0, tris = 0, minH = Infinity;
  const c = [0, 0, 0];
  function tri(k0, k1, k2) {
    if (hidden[k0] || hidden[k1] || hidden[k2]) return;
    const x0 = minX + (k0 % nx) * cs, z0 = minZ + Math.floor(k0 / nx) * cs, y0 = heights[k0];
    const x1 = minX + (k1 % nx) * cs, z1 = minZ + Math.floor(k1 / nx) * cs, y1 = heights[k1];
    const x2 = minX + (k2 % nx) * cs, z2 = minZ + Math.floor(k2 / nx) * cs, y2 = heights[k2];
    // Normale = (v2 − v1) × (v0 − v1) (Dreiecke sind gegen den Uhrzeigersinn von oben)
    const ax = x2 - x1, ay = y2 - y1, az = z2 - z1, bx = x0 - x1, by = y0 - y1, bz = z0 - z1;
    let Nx = ay * bz - az * by, Ny = az * bx - ax * bz, Nz = ax * by - ay * bx;
    const l = Math.hypot(Nx, Ny, Nz) || 1; Nx /= l; Ny /= l; Nz /= l;
    const cy = (y0 + y1 + y2) / 3;
    terrain.faceColor((x0 + x1 + x2) / 3, (z0 + z1 + z2) / 3, cy, Ny, Math.min(roadE[k0], roadE[k1], roadE[k2]), c);
    pos[o] = x0; pos[o + 1] = y0; pos[o + 2] = z0;
    pos[o + 3] = x1; pos[o + 4] = y1; pos[o + 5] = z1;
    pos[o + 6] = x2; pos[o + 7] = y2; pos[o + 8] = z2;
    for (let v = 0; v < 3; v++) {
      nor[o + v * 3] = Nx; nor[o + v * 3 + 1] = Ny; nor[o + v * 3 + 2] = Nz;
      col[o + v * 3] = c[0]; col[o + v * 3 + 1] = c[1]; col[o + v * 3 + 2] = c[2];
    }
    o += 9; tris++;
    minH = Math.min(minH, y0, y1, y2);
  }
  for (let cz = 0; cz < coarse.nCz; cz++) for (let cx = 0; cx < coarse.nCx; cx++) {
    const i0 = cx * F, j0 = cz * F;
    if (coarse.cells[cz * coarse.nCx + cx]) {
      const a = j0 * nx + i0, b = a + F, cc = (j0 + F) * nx + i0, d = cc + F;
      tri(a, cc, b); tri(b, cc, d);
      continue;
    }
    // Mittelzellen (M×M) oder feine Zellen direkt an der Fahrbahn
    const M = coarse.M;
    for (let mj = 0; mj < F; mj += M) for (let mi = 0; mi < F; mi += M) {
      const mx = (i0 + mi) / M, mz = (j0 + mj) / M;
      if (coarse.mid[mz * coarse.nMx + mx]) {
        const a = (j0 + mj) * nx + i0 + mi, b = a + M, cc = a + M * nx, d = cc + M;
        tri(a, cc, b); tri(b, cc, d);
        continue;
      }
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
        const a = (j0 + mj + j) * nx + i0 + mi + i, b = a + 1, cc = a + nx, d = cc + 1;
        tri(a, cc, b); tri(b, cc, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, o), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, o), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, o), 3));
  g.computeBoundingSphere();
  keep(g);
  const m = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = shadows;
  root.add(mesh);
  return { tris, minH };
}

/* ═══════════════════════════ Wasser ═══════════════════════════ */
function buildWater(THREE, bio, terrain, root, keep, animated, q) {
  const w = bio.water;
  const cell = q === 'low' ? 34 : 22;
  const x0 = terrain.minX - 60, z0 = terrain.minZ - 60;
  const cols = Math.ceil((terrain.maxX - terrain.minX + 120) / cell), rows = Math.ceil((terrain.maxZ - terrain.minZ + 120) / cell);
  const pos = [], idx = [];
  const rng = namespaced(17, 'evo-water');
  const base = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    // leicht versetzte Gitterpunkte → unregelmäßige Facetten
    const jx = (i > 0 && i < cols) ? (rng() - 0.5) * cell * 0.5 : 0, jz = (j > 0 && j < rows) ? (rng() - 0.5) * cell * 0.5 : 0;
    const x = x0 + i * cell + jx, z = z0 + j * cell + jz;
    pos.push(x, 0, z);
    base.push(x, z, rng() * 6.283);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = keep(makeGeo(pos, idx));
  g.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const m = keep(new THREE.MeshPhongMaterial({
    color: w.color, emissive: w.deep, emissiveIntensity: 0.15, transparent: true, opacity: w.opacity, flatShading: true,
    shininess: w.ice ? 60 : 35, specular: w.ice ? 0x9fb6c8 : 0x4f7f9a,
  }));
  const water = new THREE.Mesh(g, m);
  water.renderOrder = 1;
  root.add(water);
  if (w.ice) return;   // Eis bewegt sich nicht
  const P = g.attributes.position.array;
  let acc = 0;
  animated.push((dt, time) => {
    acc += dt;
    if (acc < 1 / 20) return;   // Wellen reichen mit 20 Hz
    acc = 0;
    for (let k = 0, v = 0; k < base.length; k += 3, v += 3) {
      P[v + 1] = Math.sin(base[k] * 0.045 + time * 0.8 + base[k + 2]) * 0.16 + Math.sin(base[k + 1] * 0.06 - time * 0.6) * 0.12 - 0.15;
    }
    g.attributes.position.needsUpdate = true;
  });
}

/* ═══════════════════════════ Fernberge ═══════════════════════════ */
function buildFarMountains(THREE, track, terrain, root, keep) {
  const bio = track.biome, fm = bio.farMountains;
  const cx = (terrain.minX + terrain.maxX) / 2, cz = (terrain.minZ + terrain.maxZ) / 2;
  const R0 = Math.hypot(terrain.maxX - terrain.minX, terrain.maxZ - terrain.minZ) * 0.5 + 140;
  const rng = namespaced(track.seed, 'evo-farmount');
  const sunDir = new THREE.Vector3(...bio.light.dir).normalize();
  const horizon = new THREE.Color(bio.sky.horizon), fog = new THREE.Color(bio.fog.color);
  const pos = [], col = [];
  const tmpC = new THREE.Color();
  const layers = [
    { R: R0, H: fm.height * 0.62, haze: 0.28, seg: 64 },
    { R: R0 + 520, H: fm.height, haze: 0.52, seg: 48 },
  ];
  const base = new THREE.Color(fm.color), snow = new THREE.Color(0xf6f8fb);
  for (const Ly of layers) {
    const N = Ly.seg;
    const top = [], mid = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + (rng() - 0.5) * 0.04;
      const peak = i % 2 === 0;
      let h = Ly.H * (peak ? 0.62 + rng() * 0.38 : 0.34 + rng() * 0.22);
      if (fm.mesa) h = Math.round(h / 38) * 38 + 18;
      const r = Ly.R + (peak ? rng() * 90 : 40 + rng() * 60);
      top.push([cx + Math.cos(a) * r, terrain.farY + h, cz + Math.sin(a) * r]);
      const rm = Ly.R - 60 - rng() * 40;
      mid.push([cx + Math.cos(a) * rm, terrain.farY + h * (0.35 + rng() * 0.15), cz + Math.sin(a) * rm]);
    }
    const foot = i => { const a = (i / N) * Math.PI * 2; return [cx + Math.cos(a) * (Ly.R - 170), terrain.farY - 40, cz + Math.sin(a) * (Ly.R - 170)]; };
    const face = (p0, p1, p2) => {
      // Flächenfarbe: Grundton × Licht, nach oben Schnee, Dunst zum Horizont
      const ax = p2[0] - p1[0], ay = p2[1] - p1[1], az = p2[2] - p1[2], bx = p0[0] - p1[0], by = p0[1] - p1[1], bz = p0[2] - p1[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      // nach innen zeigende Flächen (zur Strecke) sind die sichtbaren
      const lit = 0.62 + 0.38 * Math.max(0, Math.abs(nx * sunDir.x + ny * sunDir.y + nz * sunDir.z));
      const hi = (Math.max(p0[1], p1[1], p2[1]) - terrain.farY) / Ly.H;
      tmpC.copy(fm.snow && Math.min(p0[1], p1[1], p2[1]) - terrain.farY > Ly.H * 0.48 ? snow : base).multiplyScalar(lit * (0.86 + hi * 0.2));
      tmpC.lerp(horizon, Ly.haze).lerp(fog, Ly.haze * 0.35);
      for (const p of [p0, p1, p2]) { pos.push(p[0], p[1], p[2]); col.push(tmpC.r, tmpC.g, tmpC.b); }
    };
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      face(mid[i], top[i], top[j]); face(mid[i], top[j], mid[j]);
      face(foot(i), mid[i], mid[j]); face(foot(i), mid[j], foot(j));
    }
  }
  const g = keep(makeGeo(pos, null, { color: col }));
  const m = keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = -5;
  mesh.frustumCulled = false;
  root.add(mesh);
}

/* ═══════════════════════════ Wolken ═══════════════════════════ */
function buildClouds(THREE, track, terrain, root, keep, animated) {
  const bio = track.biome;
  const count = bio.clouds || 12;
  const rng = namespaced(track.seed, 'evo-clouds');
  const parts = [];
  const blobs = [[0, 0, 0, 1.6], [1.7, -0.2, 0.3, 1.2], [-1.6, -0.3, -0.2, 1.1], [0.6, 0.5, -0.9, 1.0], [-0.5, 0.2, 1.0, 0.95]];
  blobs.forEach(([x, y, z, r], k) => parts.push({ geo: new THREE.IcosahedronGeometry(r, 0), matrix: mat4(x, y, z, k * 0.7, 1, 0.72, 1), color: 0xffffff, jitter: 0.18, seed: 11 + k }));
  const geo = keep(mergeGeos(parts, { flat: true }));
  const mat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x9aa4b4, emissiveIntensity: 0.55, fog: false }));
  const im = new THREE.InstancedMesh(geo, mat, count);
  const tmpO = new THREE.Object3D();
  const cx = (terrain.minX + terrain.maxX) / 2, cz = (terrain.minZ + terrain.maxZ) / 2;
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, r = 250 + rng() * 950;
    tmpO.position.set(cx + Math.cos(a) * r, 170 + rng() * 130, cz + Math.sin(a) * r);
    const s = 13 + rng() * 15;
    tmpO.scale.set(s, s * (0.8 + rng() * 0.3), s);
    tmpO.rotation.set(0, rng() * Math.PI * 2, 0);
    tmpO.updateMatrix();
    im.setMatrixAt(i, tmpO.matrix);
  }
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  im.position.set(-cx, 0, -cz);
  im.frustumCulled = false;
  grp.add(im);
  root.add(grp);
  animated.push(dt => { grp.rotation.y += dt * 0.0035; });
}

/* ═══════════════════════════ Banden ═══════════════════════════ */
/**
 * Banden je Seite und Knoten. Alle Typen stehen auf derselben Linie (Korridorrand +
 * BAR_OFF) und auf Höhe der Korridorkante (nicht der verlängerten Querneigung) →
 * beim Typwechsel keine Lücke, nirgends schwebend. Ein Abschnitt i→i+1 wird mit dem
 * Typ von Knoten i gezeichnet, dadurch schließen die Typen lückenlos aneinander.
 */
const BAR_OFF = 0.3;
function buildBarriers(THREE, track, terrain, root, keep, P, shadows, q, portalNode) {
  const n = track.n;
  const bio = track.biome;
  const types = [new Array(n), new Array(n)];
  const canyon = bio.barrier === 'concrete';
  const circuit = bio.barrier === 'circuit';
  for (let si = 0; si < 2; si++) {
    const side = si ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const f = track.flags[i];
      // Linkskurve (κ > 0) → rechts (+1) ist außen
      const outside = Math.sign(track.kappa[i]) === side;
      const sh = side > 0 ? track.shR[i] : track.shL[i];
      let t;
      if ((f & FLAG.TUNNEL) || portalNode[i]) t = 'none';
      else if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) t = 'bridge';
      else if ((f & FLAG.BANKED) && outside) t = 'wallHigh';
      else if (outside && Math.abs(track.kappa[i]) > 0.017 && sh > 4) t = 'tires';
      else {
        const d = side * (track.halfW[i] + sh + 3);
        const x = track.px[i] + track.rx[i] * d, z = track.pz[i] + track.rz[i] * d;
        const roadY = track.h[i] + track.tanBank[i] * side * (track.halfW[i] + sh);
        const drop = roadY - terrain.heightAt(x, z);
        if (drop > 2.2 || (f & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING))) t = canyon ? 'fence' : 'rail';
        else t = circuit ? 'adwall' : canyon ? 'stone' : (Math.abs(track.kappa[i]) < 0.006 ? 'fence' : 'rail');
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
  const offs = { none: 0, bridge: BAR_OFF, wallHigh: BAR_OFF, tires: 0.6, rail: BAR_OFF, wall: BAR_OFF, fence: BAR_OFF, stone: BAR_OFF, adwall: BAR_OFF };
  const fenceMat = keep(new THREE.MeshBasicMaterial({ color: 0x3a3d44, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  const fencePosts = [];
  const adCols = (bio.ads || [0xd9473f, 0x3b6fd1, 0xffc23d, 0xf4f1ea]).map(hexToRgb);

  const railMat = keep(new THREE.MeshLambertMaterial({ color: 0xc9ced6, side: THREE.DoubleSide }));
  const postMat = keep(new THREE.MeshLambertMaterial({ color: 0x8b9099 }));
  const wallMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const woodMat = keep(new THREE.MeshLambertMaterial({ color: 0x8f6843, side: THREE.DoubleSide }));
  const postsRail = [], postsWood = [], tires = [];
  const tmpO = new THREE.Object3D();

  for (let si = 0; si < 2; si++) {
    const side = si ? 1 : -1;
    const arr = types[si];
    const corr = i => side * (track.halfW[i] + (side > 0 ? track.shR[i] : track.shL[i]));
    // Lage: Korridorrand + Versatz; Höhe: Korridorkante (Bankett liegt dort, nichts schwebt)
    const base = i => {
      const c = corr(i), d = c + side * BAR_OFF;
      const y = track.h[i] + track.tanBank[i] * c;
      return [track.px[i] + track.rx[i] * d, y, track.pz[i] + track.rz[i] * d];
    };
    const B = [];
    for (let i = 0; i < n; i++) B.push(base(i));
    const drawn = type => i => arr[i] === type;
    const strip = (type, y0, y1, mat, colors, outward = 0) => {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const b = B[i];
        const ox = track.rx[i] * side * outward, oz = track.rz[i] * side * outward;
        secs.push([[b[0] + ox, b[1] + y0, b[2] + oz], [b[0] + ox, b[1] + y1, b[2] + oz]]);
      }
      const g = stripGeo(secs, { include: drawn(type), colors, flatColors: true });
      if (g) { keep(g); const m = new THREE.Mesh(g, mat); m.castShadow = shadows; root.add(m); }
    };
    const topStrip = (type, y, w, mat, colors) => {
      const secs = [];
      for (let i = 0; i < n; i++) {
        const b = B[i];
        const ox = track.rx[i] * side * w, oz = track.rz[i] * side * w;
        secs.push([[b[0], b[1] + y, b[2]], [b[0] + ox, b[1] + y, b[2] + oz]]);
      }
      const g = stripGeo(secs, { include: drawn(type), colors, flatColors: true });
      if (g) { keep(g); root.add(new THREE.Mesh(g, mat)); }
    };
    // Leitplanke: Planke + obere Kante (wirkt wie ein Profil), Pfosten jeden Knoten
    strip('rail', 0.4, 0.8, railMat);
    topStrip('rail', 0.8, 0.12, railMat);
    strip('bridge', 0.55, 0.85, railMat, null, 0.05);
    // Steilwand außen: große rot-weiße Blöcke, flach schattiert
    const stripe = i => (Math.floor(i / 3) % 2 ? [0.84, 0.3, 0.26] : [0.94, 0.93, 0.89]);
    const plain = () => [0.78, 0.77, 0.74];
    strip('wallHigh', -0.7, 1.4, wallMat, stripe);
    topStrip('wallHigh', 1.4, 0.45, wallMat, stripe);
    strip('wall', -0.7, 0.95, wallMat, plain);
    topStrip('wall', 0.95, 0.4, wallMat, plain);
    // Canyon: niedrige Sandsteinmauer aus Blöcken (zwei Töne), hellere Abdeckplatte
    const sandA = hexToRgb(0xead0a6), sandB = hexToRgb(0xdcbc8f), capC = hexToRgb(0xf6e4c4);
    const sandBlock = i => ((i >> 1) % 2 ? sandA : sandB);
    strip('stone', -0.7, 0.62, wallMat, sandBlock);
    strip('stone', -0.7, 0.62, wallMat, sandBlock, 0.55);
    topStrip('stone', 0.62, 0.55, wallMat, () => capC);
    strip('bridge', -0.3, 0.5, wallMat, plain);
    topStrip('bridge', 0.5, 0.35, wallMat, plain);
    // Rennstrecke: Betonmauer, unten grau, oben Werbetafeln (je 4 Knoten eine Farbe), darüber Fangzaun
    const adPanel = i => adCols[Math.floor(i / 4) % adCols.length];
    strip('adwall', -0.7, 0.35, wallMat, () => [0.8, 0.8, 0.79]);
    strip('adwall', 0.35, 1.05, wallMat, adPanel, -0.02);
    topStrip('adwall', 1.05, 0.38, wallMat, () => [0.88, 0.88, 0.86]);
    if (circuit) {
      for (const type of ['adwall', 'wallHigh']) {
        const h0 = type === 'adwall' ? 1.05 : 1.4;
        const fs = [];
        for (let i = 0; i < n; i++) {
          const b = B[i], ox = track.rx[i] * side * 0.2, oz = track.rz[i] * side * 0.2;
          fs.push([[b[0] + ox, b[1] + h0, b[2] + oz], [b[0] + ox, b[1] + h0 + 2.4, b[2] + oz]]);
          if (arr[i] === type && i % 4 === 0) fencePosts.push([b[0] + ox, b[1] + h0, b[2] + oz]);
        }
        const g = stripGeo(fs, { include: drawn(type) });
        if (g) { keep(g); const m = new THREE.Mesh(g, fenceMat); m.renderOrder = 4; root.add(m); }
      }
    }
    strip('fence', 0.35, 0.5, woodMat);
    strip('fence', 0.75, 0.9, woodMat);
    for (let i = 0; i < n; i++) {
      const t = arr[i];
      if (t === 'rail') postsRail.push(B[i]);
      else if (t === 'fence' && i % 2 === 0) postsWood.push(B[i]);
      else if (t === 'tires') {
        const c = corr(i) + side * 0.6;
        const b = [track.px[i] + track.rx[i] * c, B[i][1], track.pz[i] + track.rz[i] * c];
        for (const off of [0, 1.5]) tires.push([b[0] + track.tx[i] * off, b[1], b[2] + track.tz[i] * off, (i + (off ? 1 : 0)) % 2]);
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
  inst(keep(new THREE.BoxGeometry(0.16, 1.5, 0.16)), postMat, postsRail, 0.15, false);
  inst(keep(new THREE.BoxGeometry(0.12, 2.5, 0.12)), postMat, fencePosts, 1.2, false);
  inst(keep(new THREE.BoxGeometry(0.18, 1.7, 0.18)), woodMat, postsWood, 0.25, false);
  if (tires.length) {
    const tg = keep(flatGeo(THREE, new THREE.CylinderGeometry(0.55, 0.55, 0.9, 8)));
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

/** Einzelgeometrie mit Flächennormalen (Low-Poly unter Lambert). */
function flatGeo(THREE, geo) {
  const g = mergeGeos([{ geo }], { flat: true });
  geo.dispose();
  return g;
}

/* ═══════════════════════════ Tunnel ═══════════════════════════ */
function buildTunnels(THREE, track, terrain, root, keep, q) {
  if (!track.features.tunnels.length) return;
  const bio = track.biome;
  // Röhre innen unbeleuchtet mit eingebackener Schattierung: kein Grünstich vom Himmelslicht
  const mat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const lampMat = keep(new THREE.MeshBasicMaterial({ color: 0xffe2a6 }));
  const lampGeo = keep(new THREE.BoxGeometry(0.5, 0.12, 2.4));
  // leichte Eigenhelligkeit: Portale stehen oft im Gegenlicht und würden sonst fast schwarz
  const hoodMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x3a3630, emissiveIntensity: 0.5 }));
  const lamps = [];
  const tmpO = new THREE.Object3D();
  const ARC = 8;
  const HO = hoodOut(terrain.cs);
  const rock = hexToRgb(bio.terrain.rock), rockD = hexToRgb(bio.terrain.rockDark), conc = hexToRgb(0xc4bfb4), stripeC = hexToRgb(0xe3a23b);
  const topC = hexToRgb(bio.terrain.mid), topC2 = topC.map(v => v * 0.94);
  /** Querschnitt der Röhre an einem Rahmen (lokal u quer, y absolut). */
  const tubeSection = f => {
    const L = -(f.halfW + f.shL + 0.15), R = f.halfW + f.shR + 0.15;
    const W = R - L, cx = (L + R) / 2;
    const yL = f.y + f.tanBank * L, yR = f.y + f.tanBank * R;
    const sec = [[L, yL - 0.3], [L, yL + TUBE_WALL]];
    for (let a = 1; a < ARC; a++) {
      const th = Math.PI * (1 - a / ARC);
      const d = cx + Math.cos(th) * W / 2;
      sec.push([d, lerp(yL, yR, (d - L) / W) + TUBE_WALL + Math.sin(th) * TUBE_ROOF]);
    }
    sec.push([R, yR + TUBE_WALL], [R, yR - 0.3]);
    return { sec, L, R, cx };
  };
  for (const tn of track.features.tunnels) {
    // Röhre (vom vorderen bis zum hinteren Portal)
    const s0 = tn.s0 - PORTAL_OUT, s1 = tn.s1 + PORTAL_OUT;
    const steps = Math.ceil((s1 - s0) / 3);
    const secs = [];
    for (let k = 0; k <= steps; k++) {
      const s = s0 + (s1 - s0) * k / steps;
      const f = track.frameAt(s);
      const { sec, cx } = tubeSection(f);
      secs.push(sec.map(([u, y]) => [f.x + f.rx * u, y, f.z + f.rz * u]));
      if (k % 4 === 2) {
        const ly = f.y + TUBE_WALL + TUBE_ROOF - 0.15;
        tmpO.position.set(f.x + f.rx * cx, ly, f.z + f.rz * cx);
        tmpO.rotation.set(0, Math.atan2(f.tx, f.tz), 0);
        tmpO.updateMatrix();
        lamps.push(tmpO.matrix.clone());
      }
    }
    const m = secs[0].length;
    const g = keep(stripGeo(secs, {
      closed: false,
      flatColors: true,
      colors: (i, k) => {
        const rib = i % 6 === 0 ? 0.86 : 1;
        if (k === 0 || k === m - 1) return [0.44 * rib, 0.43 * rib, 0.42 * rib];      // Sockel
        if (k === 1 || k === m - 2) return [0.6 * rib, 0.58 * rib, 0.55 * rib];       // Wand
        const v = (k % 2 ? 0.66 : 0.62) * rib;                                          // Gewölbe
        return [v, v * 0.985, v * 0.96];
      },
    }));
    root.add(new THREE.Mesh(g, mat));

    // Portalbauwerke wie ein Hügel: Trapez-Querschnitt (flacher Rücken über der Röhre,
    // Hangflanken zum Boden), Stirnseite als Felswand mit Betonring um die Öffnung.
    const HB = hoodBack(terrain.cs);
    for (const [sFront, sBack, dir] of [[tn.s0 - PORTAL_OUT, tn.s0 + HB, -1], [tn.s1 + PORTAL_OUT, tn.s1 - HB, 1]]) {
      /** Querschnitt (lokal u quer, y absolut) an einem Rahmen: 6 Punkte von links unten nach rechts unten. */
      const profile = f => {
        const cL = -(f.halfW + f.shL + 0.15), cR = f.halfW + f.shR + 0.15;
        const uL = cL - HO, uR = cR + HO;
        const yl = f.y + f.tanBank * -(f.halfW + f.shL), yr = f.y + f.tanBank * (f.halfW + f.shR);
        const top = Math.max(yl, yr) + HOOD_TOP;
        const ridgeL = cL - 2.2, ridgeR = cR + 2.2;          // Rücken etwas breiter als die Röhre
        return [
          // Flankenfuß tief im Boden: fällt das Gelände daneben ab, schwebt nichts
          [uL - 3, yl - 14], [lerp(uL, ridgeL, 0.55), lerp(yl - 2.5, top, 0.68)], [ridgeL, top],
          [ridgeR, top], [lerp(uR, ridgeR, 0.55), lerp(yr - 2.5, top, 0.68)], [uR + 3, yr - 14],
        ];
      };
      const hood = [];
      const hs = Math.max(6, Math.ceil(Math.abs(sBack - sFront) / 3));
      for (let k = 0; k <= hs; k++) {
        const f = track.frameAt(lerp(sFront, sBack, k / hs));
        hood.push(profile(f).map(([u, y]) => [f.x + f.rx * u, y, f.z + f.rz * u]));
      }
      // untere Flanke Fels, obere Flanke + Rücken in Geländefarbe (gehört zum Berg)
      const hg = keep(stripGeo(hood, {
        closed: false, flatColors: true,
        colors: (i, k) => (k === 0 || k === 5 ? (i % 2 ? rock : rockD) : (i % 2 ? topC : topC2)),
      }));
      root.add(new THREE.Mesh(hg, hoodMat));
      // Stirnseite: gleicher Umriss, Röhrenöffnung ausgespart, Felsfarbe
      const f = track.frameAt(sFront);
      const { sec, cx } = tubeSection(f);
      const outline = profile(f);
      const shape = new THREE.Shape();
      outline.forEach(([u, y], k) => (k ? shape.lineTo(u, y) : shape.moveTo(u, y)));
      shape.closePath();
      // Betonring: Röhrenumriss, von der Mitte aus um 1,3 m nach außen geschoben
      const midY = f.y + TUBE_WALL;
      const ring = sec.map(([u, y]) => {
        const du = u - cx, dy = y - midY, l = Math.hypot(du, dy) || 1;
        return [u + (du / l) * 1.3, y < f.y + 0.5 ? y : y + (dy / l) * 1.3];
      });
      const hole = new THREE.Path();
      ring.forEach(([u, y], k) => (k ? hole.lineTo(u, y) : hole.moveTo(u, y)));
      hole.closePath();
      shape.holes.push(hole);
      const off = dir * -0.35;
      const toWorld = (u, y, o) => [f.x + f.rx * u + f.tx * o, y, f.z + f.rz * u + f.tz * o];
      const sg = new THREE.ShapeGeometry(shape);
      const sp = sg.attributes.position.array;
      const wpos = [], wcol = [];
      for (let i = 0; i < sp.length; i += 3) { wpos.push(...toWorld(sp[i], sp[i + 1], off)); wcol.push(...rockD); }
      const idx = sg.index ? Array.from(sg.index.array) : null;
      sg.dispose();
      root.add(new THREE.Mesh(keep(makeGeo(wpos, idx, { color: wcol })), hoodMat));
      // Betonring als Streifen zwischen Röhrenrand und Ringrand (oben ein Warnband)
      const ringSecs = sec.map(([u, y], k) => [toWorld(u, y, off * 1.02), toWorld(ring[k][0], ring[k][1], off * 1.02)]);
      const rg = keep(stripGeo(ringSecs, {
        closed: false, flatColors: true,
        colors: k => (k >= 2 && k <= sec.length - 4 && k % 2 ? stripeC : conc),
      }));
      root.add(new THREE.Mesh(rg, hoodMat));
    }
  }
  if (lamps.length) {
    const im = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length);
    lamps.forEach((mm, k) => im.setMatrixAt(k, mm));
    root.add(im);
  }
}

/* ═══════════════════════════ Brückenpfeiler ═══════════════════════════ */
function buildPillars(THREE, track, terrain, root, keep) {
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
          track.locate(x, z, -1, loc, top - 9);
          // anderer Streckenteil (Bogenabstand groß) = untere Fahrbahn der Kreuzung
          const arc = Math.abs(((loc.s - s + track.L * 1.5) % track.L) - track.L / 2);
          const far = arc > 30;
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
  const g = keep(flatGeo(THREE, new THREE.CylinderGeometry(0.85, 1.0, 1, 6)));
  const m = keep(new THREE.MeshLambertMaterial({ color: 0xaeaaa2 }));
  const im = new THREE.InstancedMesh(g, m, list.length);
  const tmpO = new THREE.Object3D();
  list.forEach((p, k) => { tmpO.position.set(p[0], p[1], p[2]); tmpO.rotation.set(0, p[4], 0); tmpO.scale.set(1, p[3], 1); tmpO.updateMatrix(); im.setMatrixAt(k, tmpO.matrix); });
  root.add(im);
}

/* ═══════════════════════════ Start ═══════════════════════════ */
function buildStart(THREE, track, terrain, root, keep, shadows) {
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
    const up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < 12; k++) {
      const row = Math.floor(k / 2), side = k % 2 ? 1 : -1;
      const s = track.L - 9 - row * 7.5 + 2.6;
      const f = track.frameAt(s);
      const d = side * f.halfW * 0.36 + (row % 2 ? 0.6 : -0.6) * side;
      tmpO.position.set(f.x + f.rx * d, f.y + f.tanBank * d + 0.04, f.z + f.rz * d);
      tmpO.rotation.set(-Math.PI / 2, 0, 0);
      tmpO.rotateOnWorldAxis(up, Math.atan2(f.tx, f.tz) + Math.PI / 2);
      tmpO.updateMatrix();
      im.setMatrixAt(k, tmpO.matrix);
    }
    root.add(im);
  }
  // Zieltor im Low-Poly-Stil: Sechskant-Pfeiler, flacher Bogen mit Zielkaros, Banner + Startampel
  const f = track.frameAt(3);
  const L = -(f.halfW + f.shL + 1.4), R = f.halfW + f.shR + 1.4;
  const W = R - L, cx = (L + R) / 2;
  const grp = new THREE.Group();
  const gateMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const PH = 7.4;                       // Pfeilerhöhe
  const parts = [];
  for (const px of [-W / 2, W / 2]) {
    parts.push({ geo: new THREE.CylinderGeometry(0.85, 1.25, PH, 6), matrix: mat4(px, PH / 2, 0), color: 0x3a3158 });
    parts.push({ geo: new THREE.CylinderGeometry(1.32, 1.4, 0.7, 6), matrix: mat4(px, 0.35, 0), color: 0x2b2440 });
    parts.push({ geo: new THREE.CylinderGeometry(1.0, 1.05, 0.45, 6), matrix: mat4(px, PH * 0.42, 0), color: 0xff9a3c });
    parts.push({ geo: new THREE.CylinderGeometry(0.95, 0.9, 0.45, 6), matrix: mat4(px, PH - 0.4, 0), color: 0xffc23d });
  }
  // Bogen: halber Torus, flach gedrückt, Abschnitte schwarz/weiß (Zielflagge)
  const arc = new THREE.TorusGeometry(W / 2, 0.75, 5, 14, Math.PI);
  const arcG = mergeGeos([{ geo: arc, matrix: mat4(0, PH, 0, 0, 1, 0.42, 1), color: 0xffffff }], { flat: true });
  {
    const P = arcG.attributes.position.array, C = arcG.attributes.color.array;
    for (let t = 0; t < P.length; t += 9) {
      const mx = (P[t] + P[t + 3] + P[t + 6]) / 3, my = (P[t + 1] + P[t + 4] + P[t + 7]) / 3 - PH;
      const seg = Math.floor(Math.atan2(my / 0.42, mx) / (Math.PI / 14));
      const v = seg % 2 ? 0.16 : 0.96;
      for (let k = 0; k < 9; k += 3) { C[t + k] = v; C[t + k + 1] = v; C[t + k + 2] = v * (seg % 2 ? 1.1 : 0.98); }
    }
  }
  const gateG = keep(mergeGeos([...parts, { geo: arcG }], { flat: true }));
  arcG.dispose();
  const gate = new THREE.Mesh(gateG, gateMat);
  gate.castShadow = shadows;
  grp.add(gate);
  // Banner unter dem Scheitel (beidseitig) + Ampelkasten zur Startaufstellung
  const bannerTex = keep(TX.bannerTexture('TURBO RUSH EVOLUTION'));
  const bm = keep(new THREE.MeshBasicMaterial({ map: bannerTex }));
  const bw = Math.min(W * 0.62, 16);
  const darkM = keep(new THREE.MeshLambertMaterial({ color: 0x2f2946 }));
  const board = new THREE.Mesh(keep(new THREE.BoxGeometry(bw + 0.5, 1.9, 0.5)), darkM); board.position.set(0, PH + 1.2, 0);
  const banner1 = new THREE.Mesh(keep(new THREE.PlaneGeometry(bw, 1.5)), bm);
  banner1.position.set(0, PH + 1.2, -0.27); banner1.rotation.y = Math.PI;
  const banner2 = banner1.clone(); banner2.position.z = 0.27; banner2.rotation.y = 0;
  grp.add(board, banner1, banner2);
  const lampGeo = keep(new THREE.IcosahedronGeometry(0.34, 0));
  const lights = [];
  for (let k = 0; k < 5; k++) {
    const m = keep(new THREE.MeshBasicMaterial({ color: 0x2a2238 }));
    const l = new THREE.Mesh(lampGeo, m);
    l.position.set((k - 2) * 0.95, PH - 0.55, -0.55);
    grp.add(l);
    lights.push(l);
  }
  const box = new THREE.Mesh(keep(new THREE.BoxGeometry(5.6, 1.05, 0.5)), darkM);
  box.position.set(0, PH - 0.55, -0.22);
  grp.add(box);
  grp.position.set(f.x + f.rx * cx, f.y + f.tanBank * cx, f.z + f.rz * cx);
  grp.rotation.y = Math.atan2(f.tx, f.tz);
  root.add(grp);

  return lights;
}

/* ═══════════════════════════ Landschaftsobjekte ═══════════════════════════ */
function buildProps(THREE, terrain, root, keep, shadows, q) {
  const kinds = {};
  for (const p of terrain.props) (kinds[p.kind] ||= []).push(p);
  for (const p of terrain.specials) (kinds[p.kind] ||= []).push(p);
  const density = q === 'low' ? 0.45 : q === 'medium' ? 0.75 : 1;
  const geos = propGeometries(THREE, keep);
  const mat = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const tmpO = new THREE.Object3D();
  const tint = new THREE.Color();
  const SPECIAL = ['mesa', 'cabin', 'barn', 'arch', 'snowman'];
  const SMALL = ['rock', 'rock2', 'bush', 'shrub', 'iceblock'];
  for (const kind in kinds) {
    const def = geos[kind];
    if (!def) continue;
    let list = kinds[kind];
    if (density < 1 && !SPECIAL.includes(kind)) list = list.filter((_, i) => (i * 0.618) % 1 < density);
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(def.geo, mat, list.length);
    list.forEach((p, k) => {
      const sc = p.s * (def.scale || 1);
      tmpO.position.set(p.x, p.y + (def.yOff || 0) * sc, p.z);
      tmpO.rotation.set(0, p.r, 0);
      tmpO.scale.set(sc, sc * (def.stretch ? 0.85 + p.c * 0.4 : 1), sc);
      tmpO.updateMatrix();
      im.setMatrixAt(k, tmpO.matrix);
      const v = 0.88 + p.c * 0.22;
      tint.setRGB(v, v * (def.hueVar ? 0.95 + p.c * 0.09 : 1), v * (def.hueVar ? 0.97 : 1));
      im.setColorAt(k, tint);
    });
    im.castShadow = shadows && !SMALL.includes(kind);
    im.receiveShadow = false;
    root.add(im);
  }
}

/** Low-Poly-Modelle: wenige Seiten, Flächennormalen, Farben je Teil. */
function propGeometries(THREE, keep) {
  const M = mat4;
  const g = {};
  const cone = (r, h, s = 6) => new THREE.ConeGeometry(r, h, s);
  const cyl = (r1, r2, h, s = 6) => new THREE.CylinderGeometry(r1, r2, h, s);
  const ico = r => new THREE.IcosahedronGeometry(r, 0);
  const flat = parts => keep(mergeGeos(parts, { flat: true }));
  g.pine = { geo: flat([
    { geo: cyl(0.26, 0.36, 2.2, 5), matrix: M(0, 1.1, 0), color: 0x6b4a2f },
    { geo: cone(2.5, 3.6), matrix: M(0, 3.4, 0), color: 0x2f6e3d },
    { geo: cone(2.0, 3.1), matrix: M(0, 5.1, 0, 0.5), color: 0x37804a },
    { geo: cone(1.35, 2.6), matrix: M(0, 6.8, 0, 0.2), color: 0x418f55 },
  ]), stretch: true, hueVar: true };
  g.autumn = { geo: flat([
    { geo: cyl(0.3, 0.44, 2.8, 5), matrix: M(0, 1.4, 0), color: 0x6e4a30 },
    { geo: ico(2.5), matrix: M(0, 4.4, 0, 0, 1, 0.82, 1), color: 0xd9822f, jitter: 0.55, seed: 3 },
    { geo: ico(1.7), matrix: M(1.3, 3.9, 0.7, 0.4, 1, 0.85, 1), color: 0xc8582b, jitter: 0.4, seed: 5 },
    { geo: ico(1.4), matrix: M(-1.2, 4.2, -0.6, 0.9, 1, 0.85, 1), color: 0xe8b33c, jitter: 0.35, seed: 7 },
  ]), stretch: true, hueVar: true };
  g.oak = { geo: flat([
    { geo: cyl(0.3, 0.44, 2.8, 5), matrix: M(0, 1.4, 0), color: 0x7a5434 },
    { geo: ico(2.5), matrix: M(0, 4.4, 0, 0, 1, 0.82, 1), color: 0x5f9e45, jitter: 0.55, seed: 3 },
    { geo: ico(1.7), matrix: M(1.3, 3.9, 0.7, 0.4, 1, 0.85, 1), color: 0x6cad50, jitter: 0.4, seed: 5 },
    { geo: ico(1.4), matrix: M(-1.2, 4.2, -0.6, 0.9, 1, 0.85, 1), color: 0x548f3e, jitter: 0.35, seed: 7 },
  ]), stretch: true, hueVar: true };
  g.snowpine = { geo: flat([
    { geo: cyl(0.26, 0.36, 2.2, 5), matrix: M(0, 1.1, 0), color: 0x6b4a2f },
    { geo: cone(2.5, 3.6), matrix: M(0, 3.4, 0), color: 0x2f5f4a },
    { geo: cone(1.7, 1.2), matrix: M(0, 4.75, 0, 0.5), color: 0xf2f6fa },
    { geo: cone(2.0, 3.1), matrix: M(0, 5.3, 0, 0.5), color: 0x356a55 },
    { geo: cone(1.35, 1.0), matrix: M(0, 6.55, 0, 0.2), color: 0xf2f6fa },
    { geo: cone(1.3, 2.4), matrix: M(0, 7.0, 0, 0.2), color: 0x3b7360 },
    { geo: cone(0.7, 1.0), matrix: M(0, 8.0, 0), color: 0xffffff },
  ]), stretch: true };
  g.cactus = { geo: flat([
    { geo: cyl(0.42, 0.5, 4.2), matrix: M(0, 2.1, 0), color: 0x5b8f4a },
    { geo: cone(0.42, 0.5), matrix: M(0, 4.45, 0), color: 0x6aa057 },
    { geo: cyl(0.26, 0.3, 1.6), matrix: M(0.95, 2.6, 0), color: 0x5b8f4a },
    { geo: cyl(0.26, 0.28, 0.9), matrix: M(0.55, 1.85, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x5b8f4a },
    { geo: cyl(0.24, 0.27, 1.2), matrix: M(-0.85, 3.1, 0), color: 0x5b8f4a },
    { geo: cyl(0.24, 0.26, 0.7), matrix: M(-0.5, 2.6, 0, 0, 1, 1, 1, 0, Math.PI / 2), color: 0x5b8f4a },
  ]), stretch: true };
  g.deadtree = { geo: flat([
    { geo: cyl(0.18, 0.32, 3.2, 5), matrix: M(0, 1.6, 0), color: 0x8a6a4e },
    { geo: cyl(0.08, 0.14, 1.8, 4), matrix: M(0.55, 3.3, 0, 0, 1, 1, 1, 0, -0.7), color: 0x8a6a4e },
    { geo: cyl(0.07, 0.12, 1.5, 4), matrix: M(-0.45, 3.0, 0.2, 0.6, 1, 1, 1, 0, 0.8), color: 0x7d5f45 },
    { geo: cyl(0.06, 0.1, 1.1, 4), matrix: M(0.1, 3.6, -0.4, 0, 1, 1, 1, -0.7, 0), color: 0x8a6a4e },
  ]) };
  g.rock = { geo: flat([{ geo: new THREE.DodecahedronGeometry(1.4, 0), matrix: M(0, 0.45, 0, 0, 1.3, 0.75, 1.1), color: 0x8f8a80, jitter: 0.45, seed: 9 }]), hueVar: true };
  g.rock2 = { geo: flat([
    { geo: ico(1.3), matrix: M(0, 0.4, 0, 0, 1.1, 0.7, 1.25), color: 0x8a867d, jitter: 0.5, seed: 13 },
    { geo: ico(0.7), matrix: M(1.2, 0.2, 0.5, 0.3, 1, 0.8, 1), color: 0x9a958b, jitter: 0.25, seed: 15 },
  ]), hueVar: true };
  g.bush = { geo: flat([
    { geo: ico(1.1), matrix: M(0, 0.75, 0, 0, 1, 0.8, 1), color: 0x4f8f40, jitter: 0.3, seed: 21 },
    { geo: ico(0.8), matrix: M(0.85, 0.55, 0.3), color: 0x5c9e4b, jitter: 0.2, seed: 23 },
  ]), hueVar: true };
  g.shrub = { geo: flat([
    { geo: ico(0.9), matrix: M(0, 0.55, 0, 0, 1, 0.7, 1), color: 0x9a9a5a, jitter: 0.3, seed: 25 },
    { geo: ico(0.6), matrix: M(0.7, 0.4, 0.2), color: 0x8d8a4f, jitter: 0.2, seed: 27 },
  ]), hueVar: true };
  g.iceblock = { geo: flat([
    { geo: new THREE.OctahedronGeometry(1.2, 0), matrix: M(0, 0.6, 0, 0.3, 1.2, 0.9, 1), color: 0xb9dcf0, jitter: 0.3, seed: 29 },
    { geo: new THREE.OctahedronGeometry(0.7, 0), matrix: M(1.0, 0.35, 0.4, 0.8, 1, 0.8, 1), color: 0xcfe8f6, jitter: 0.2, seed: 31 },
  ]) };
  // Satteldach: dreiseitiges Prisma, First entlang z, Traufe auf Höhe y
  const gable = (w, h, len, y, color) => ({ geo: cyl(1, 1, 1, 3), matrix: M(0, y + h / 3, 0, 0, w / 1.732, len, h / 1.5, -Math.PI / 2, 0), color });
  g.cabin = { geo: flat([
    { geo: new THREE.BoxGeometry(7, 3.8, 5.5), matrix: M(0, 1.9, 0), color: 0x8a5a36 },
    gable(7.9, 2.8, 6.1, 3.8, 0x9b3d33),
    { geo: new THREE.BoxGeometry(1.2, 2.2, 0.15), matrix: M(0, 1.1, 2.8), color: 0x4a3020 },
    { geo: new THREE.BoxGeometry(1.2, 1.0, 0.15), matrix: M(-2.2, 2.2, 2.8), color: 0xf2d27a },
    { geo: new THREE.BoxGeometry(0.8, 2.2, 0.8), matrix: M(2.1, 5.6, -0.8), color: 0x6d6a66 },
  ]) };
  g.barn = { geo: flat([
    { geo: new THREE.BoxGeometry(9, 5, 7), matrix: M(0, 2.5, 0), color: 0xb5473b },
    gable(9.9, 3.6, 7.7, 5.0, 0x4e4a52),
    { geo: new THREE.BoxGeometry(3.2, 3.6, 0.15), matrix: M(0, 1.8, 3.55), color: 0xf1ece0 },
    { geo: new THREE.BoxGeometry(2.6, 3.0, 0.2), matrix: M(0, 1.6, 3.6), color: 0x8f342b },
  ]) };
  g.snowman = { geo: flat([
    { geo: new THREE.IcosahedronGeometry(1.15, 1), matrix: M(0, 1.0, 0), color: 0xffffff },
    { geo: new THREE.IcosahedronGeometry(0.82, 1), matrix: M(0, 2.5, 0), color: 0xffffff },
    { geo: new THREE.IcosahedronGeometry(0.56, 1), matrix: M(0, 3.6, 0), color: 0xffffff },
    { geo: cone(0.13, 0.65, 5), matrix: M(0, 3.6, 0.68, 0, 1, 1, 1, Math.PI / 2, 0), color: 0xff8f3d },
    { geo: cyl(0.42, 0.42, 0.62, 6), matrix: M(0, 4.3, 0), color: 0x2b2540 },
  ]) };
  g.mesa = { geo: flat([
    { geo: cyl(18.5, 20, 3, 7), matrix: M(0, 1.5, 0), color: 0xa45a36 },
    { geo: cyl(15.5, 18, 6, 7), matrix: M(0, 6, 0, 0.2), color: 0xc77b4c },
    { geo: cyl(14.2, 15.5, 6, 7), matrix: M(0, 12, 0, 0.35), color: 0xb5683f },
    { geo: cyl(13.4, 14.2, 4, 7), matrix: M(0, 17, 0, 0.5), color: 0xd99a64 },
    { geo: cyl(13.0, 13.4, 1.2, 7), matrix: M(0, 19.6, 0, 0.5), color: 0xe2b483 },
  ]) };
  g.arch = { geo: flat([
    { geo: new THREE.TorusGeometry(9, 2.4, 5, 9, Math.PI), matrix: M(0, 0, 0), color: 0xb5683f },
    { geo: new THREE.BoxGeometry(5.5, 2.5, 5.5), matrix: M(9, 0.6, 0, 0.3), color: 0xa45a36 },
    { geo: new THREE.BoxGeometry(5.5, 2.5, 5.5), matrix: M(-9, 0.6, 0, -0.2), color: 0xa45a36 },
  ]) };
  return g;
}

export { smoothstep, clamp, wrapS, jumpOffset };

/* ═══════════════════════ Rennstrecken-Ausstattung ═══════════════════════ */
/** Boxengebäude an der Startgeraden (Seite mit mehr Platz), mit Garagentoren und Turm. */
function buildPits(THREE, track, terrain, root, keep, shadows) {
  const s0 = track.L - 95, len = 110;
  const iA = Math.floor(s0 / track.ds) % track.n;
  const side = track.shR[iA] >= track.shL[iA] ? 1 : -1;
  const parts = [];
  const garages = 9;
  for (let k = 0; k < garages; k++) {
    const s = s0 + (k + 0.5) * (len / garages);
    const f = track.frameAt(s);
    const sh = side > 0 ? f.shR : f.shL;
    const d = side * (f.halfW + sh + 10);
    const x = f.x + f.rx * d, z = f.z + f.rz * d;
    const y = Math.min(terrain.heightAt(x, z), f.y) - 0.3;
    const yaw = Math.atan2(f.tx, f.tz);
    const w = len / garages + 0.05;
    // Block (Breite längs der Strecke, Tiefe quer), Garagentor zur Strecke, Dachkante
    parts.push({ geo: new THREE.BoxGeometry(w, 6, 12), matrix: mat4(x + f.rx * side * 6, y + 3, z + f.rz * side * 6, yaw), color: 0xe9e6df });
    parts.push({ geo: new THREE.BoxGeometry(w * 0.72, 3.6, 0.2), matrix: mat4(x - f.rx * side * 0.05, y + 1.8, z - f.rz * side * 0.05, yaw), color: k % 2 ? 0x3a3d47 : 0x2f323b });
    parts.push({ geo: new THREE.BoxGeometry(w, 0.5, 14), matrix: mat4(x + f.rx * side * 6.5, y + 6.25, z + f.rz * side * 6.5, yaw), color: 0x3b6fd1 });
    parts.push({ geo: new THREE.BoxGeometry(w, 0.9, 0.2), matrix: mat4(x - f.rx * side * 0.08, y + 4.6, z - f.rz * side * 0.08, yaw), color: 0x26283a });
  }
  // Turm in der Mitte
  const fm = track.frameAt(s0 + len / 2);
  const shm = side > 0 ? fm.shR : fm.shL;
  const dm = side * (fm.halfW + shm + 22);
  const tx = fm.x + fm.rx * dm, tz = fm.z + fm.rz * dm, ty = Math.min(terrain.heightAt(tx, tz), fm.y) - 0.3;
  const yawm = Math.atan2(fm.tx, fm.tz);
  parts.push({ geo: new THREE.CylinderGeometry(3.2, 3.6, 14, 6), matrix: mat4(tx, ty + 7, tz, yawm), color: 0xe9e6df });
  parts.push({ geo: new THREE.CylinderGeometry(4.6, 4.2, 3.2, 6), matrix: mat4(tx, ty + 15.2, tz, yawm), color: 0x2b2540 });
  parts.push({ geo: new THREE.CylinderGeometry(4.9, 4.9, 0.5, 6), matrix: mat4(tx, ty + 17, tz, yawm), color: 0xffc23d });
  const g = keep(mergeGeos(parts, { flat: true }));
  const m = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = shadows;
  root.add(mesh);
}

/** Streckenposten-Häuschen außen an Kurven (instanziert). */
function buildMarshals(THREE, track, terrain, root, keep) {
  const list = [];
  let last = -999;
  for (let i = 0; i < track.n; i++) {
    const s = i * track.ds;
    if (s - last < 170 || Math.abs(track.kappa[i]) < 0.012 || (track.flags[i] & (FLAG.BRIDGE | FLAG.CROSS_UP | FLAG.START))) continue;
    const side = Math.sign(track.kappa[i]) || 1;
    const sh = side > 0 ? track.shR[i] : track.shL[i];
    const d = side * (track.halfW[i] + sh + 3.2);
    const x = track.px[i] + track.rx[i] * d, z = track.pz[i] + track.rz[i] * d;
    list.push([x, terrain.heightAt(x, z), z, Math.atan2(track.tx[i], track.tz[i])]);
    last = s;
  }
  if (!list.length) return;
  const geo = keep(mergeGeos([
    { geo: new THREE.BoxGeometry(1.6, 2.2, 1.6), matrix: mat4(0, 1.1, 0), color: 0xf4f1ea },
    { geo: new THREE.CylinderGeometry(0.01, 1.4, 0.8, 4), matrix: mat4(0, 2.6, 0, Math.PI / 4), color: 0xe8803a },
    { geo: new THREE.BoxGeometry(1.0, 0.5, 0.1), matrix: mat4(0, 1.5, 0.81), color: 0x2b2540 },
  ], { flat: true }));
  const mat = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const o = new THREE.Object3D();
  list.forEach((p, k) => { o.position.set(p[0], p[1], p[2]); o.rotation.set(0, p[3], 0); o.updateMatrix(); im.setMatrixAt(k, o.matrix); });
  root.add(im);
}

/**
 * Checkpoint-Tore: zwei Pfosten + Querträger über die volle Breite, Signalfarbe.
 * Ein Mesh für alle Tore; liefert je Tor eine Mittelposition (für Effekte).
 */
function buildCheckpointGates(THREE, track, root, keep, list) {
  if (!list.length) return [];
  const parts = [];
  const out = [];
  for (const s of list) {
    const f = track.frameAt(s);
    const L = -(f.halfW + f.shL + 0.6), R = f.halfW + f.shR + 0.6;
    const W = R - L, cx = (L + R) / 2;
    const yaw = Math.atan2(f.tx, f.tz);
    const at = (u, y) => [f.x + f.rx * u, f.y + f.tanBank * Math.max(L, Math.min(R, u)) + y, f.z + f.rz * u];
    const H = 5.6;
    for (const u of [L, R]) {
      const p = at(u, H / 2);
      parts.push({ geo: new THREE.BoxGeometry(0.55, H, 0.55), matrix: mat4(p[0], p[1], p[2], yaw), color: 0x2b2540 });
    }
    const c = at(cx, H);
    // Querträger aus Blöcken im Wechsel (gut lesbar aus der Ferne)
    const blocks = Math.max(4, Math.round(W / 2.2));
    for (let k = 0; k < blocks; k++) {
      const u = L + (k + 0.5) * (W / blocks);
      const p = at(u, H);
      parts.push({ geo: new THREE.BoxGeometry(0.6, 0.7, W / blocks + 0.02), matrix: mat4(p[0], c[1], p[2], yaw + Math.PI / 2), color: k % 2 ? 0x2fd3e0 : 0xf4f1ea });
    }
    out.push({ s, x: c[0], y: c[1], z: c[2] });
  }
  const g = keep(mergeGeos(parts, { flat: true }));
  const m = keep(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0d3a40, emissiveIntensity: 0.6 }));
  root.add(new THREE.Mesh(g, m));
  return out;
}
