/**
 * decoration.js – Bäume, Berge, Tribünen, Reifenstapel.
 *
 * Wichtig: hier wird ausschließlich der `decoRng` aus dem 'decoration'-Stream
 * verwendet. Dekoration darf die Topologie nie beeinflussen.
 *
 * Pro Mobilfreundlichkeit ist die Anzahl Meshes bewusst begrenzt.
 */

import { getMaterials } from './materials.js';

function THREE() { return globalThis.THREE; }

const TIRE_MAT_CACHE = {};
function tireMats() {
  const T = THREE();
  if (!TIRE_MAT_CACHE.tire) {
    TIRE_MAT_CACHE.tire     = new T.MeshLambertMaterial({ color: 0x141414 });
    TIRE_MAT_CACHE.tireBand = new T.MeshLambertMaterial({ color: 0xdc8a10 });
    TIRE_MAT_CACHE.trunk    = new T.MeshLambertMaterial({ color: 0x5a3418 });
    TIRE_MAT_CACHE.tree     = new T.MeshLambertMaterial({ color: 0x2a8040 });
    TIRE_MAT_CACHE.treeDark = new T.MeshLambertMaterial({ color: 0x1e6030 });
    TIRE_MAT_CACHE.standBase= new T.MeshLambertMaterial({ color: 0x525e6a });
    TIRE_MAT_CACHE.standSeat= new T.MeshLambertMaterial({ color: 0x2a3650 });
    TIRE_MAT_CACHE.standRoof= new T.MeshLambertMaterial({ color: 0x8a96a8 });
    TIRE_MAT_CACHE.mountA   = new T.MeshLambertMaterial({ color: 0x4a5468, flatShading: true });
    TIRE_MAT_CACHE.mountB   = new T.MeshLambertMaterial({ color: 0x38405c, flatShading: true });
    TIRE_MAT_CACHE.mountC   = new T.MeshLambertMaterial({ color: 0x5e6882, flatShading: true });
  }
  return TIRE_MAT_CACHE;
}

function nearestDistSq(px, pz, nodes, stride = 4) {
  let best = Infinity;
  for (let i = 0; i < nodes.length; i += stride) {
    const dx = px - nodes[i].pos.x, dz = pz - nodes[i].pos.z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return best;
}

export function buildMountains(nodes, rng) {
  const T = THREE();
  const M = tireMats();
  const group = new T.Group();
  let mnX = 1e9, mxX = -1e9, mnZ = 1e9, mxZ = -1e9;
  for (const nd of nodes) {
    if (nd.pos.x < mnX) mnX = nd.pos.x;
    if (nd.pos.x > mxX) mxX = nd.pos.x;
    if (nd.pos.z < mnZ) mnZ = nd.pos.z;
    if (nd.pos.z > mxZ) mxZ = nd.pos.z;
  }
  const cx = (mnX + mxX) * 0.5, cz = (mnZ + mxZ) * 0.5;
  const span = Math.max(mxX - mnX, mxZ - mnZ);
  const mats = [M.mountA, M.mountB, M.mountC];

  const rings = [
    [22, span * 0.8 + 180, 110, 220, 50, 95, 14],
    [26, span * 0.8 + 300, 150, 300, 70, 135, 18],
  ];
  for (const [cnt, r, hMn, hMx, bMn, bMx, ys] of rings) {
    for (let i = 0; i < cnt; i++) {
      const a = (i / cnt) * Math.PI * 2 + rng() * 0.12;
      const rr = r + (rng() - 0.5) * 35;
      const h  = hMn + rng() * (hMx - hMn);
      const base = bMn + rng() * (bMx - bMn);
      const m = new T.Mesh(new T.ConeGeometry(base, h, 5 + Math.floor(rng() * 3)), mats[i % 3]);
      m.position.set(cx + Math.cos(a) * rr, h * 0.5 - ys, cz + Math.sin(a) * rr);
      m.rotation.y = rng() * Math.PI;
      m.scale.set(0.8 + rng() * 0.6, 1, 0.75 + rng() * 0.65);
      group.add(m);
    }
  }
  return group;
}

export function buildStands(nodes, rng) {
  const T = THREE();
  const M = tireMats();
  const group = new T.Group();
  const positions = [];
  const rW = nodes[0]?.width ?? 18;
  const minD = rW / 2 + 1.5 + 25;

  for (const frac of [0.08, 0.30, 0.55, 0.78]) {
    const si = Math.floor(frac * (nodes.length - 1));
    const s  = nodes[si];
    const side = rng() > 0.5 ? 1 : -1;
    const cx = s.pos.x + s.right.x * side * (minD + rng() * 14);
    const cz = s.pos.z + s.right.z * side * (minD + rng() * 14);
    if (nearestDistSq(cx, cz, nodes) < minD * minD) continue;

    let skip = false;
    for (const p of positions) {
      const dx = cx - p.x, dz = cz - p.z;
      if (dx * dx + dz * dz < 40 * 40) { skip = true; break; }
    }
    if (skip) continue;

    const st = new T.Group();
    for (let tier = 0; tier < 4; tier++) {
      const seat = new T.Mesh(
        new T.BoxGeometry(16, 0.75, 9.5 - tier * 1.2),
        tier === 0 ? M.standBase : M.standSeat,
      );
      seat.position.set(0, tier * 0.68 + 0.375, tier * -0.85);
      st.add(seat);
    }
    const roof = new T.Mesh(new T.BoxGeometry(18, 0.32, 9), M.standRoof);
    roof.position.set(0, 3.9, -2.2);
    st.add(roof);
    for (const x of [-6.8, 6.8]) {
      const post = new T.Mesh(new T.BoxGeometry(0.4, 3.7, 0.4), M.standBase);
      post.position.set(x, 1.85, -2.2);
      st.add(post);
    }
    st.position.set(cx, 0, cz);
    st.lookAt(s.pos.x, 0, s.pos.z);
    group.add(st);
    positions.push({ x: cx, z: cz });
  }
  return { group, positions };
}

export function buildTrees(nodes, rng, exclusions = []) {
  const T = THREE();
  const M = tireMats();
  const group = new T.Group();
  const rW = nodes[0]?.width ?? 18;
  const minD = rW / 2 + 1.5 + 16;
  const all  = [...exclusions];
  let placed = 0, guard = 0;

  while (placed < 50 && guard < 700) {
    guard++;
    const si = Math.floor(rng() * nodes.length);
    const s  = nodes[si];
    const side = rng() > 0.5 ? 1 : -1;
    const dist = minD + rng() * 55;
    const px = s.pos.x + s.right.x * side * dist + (rng() - 0.5) * 9;
    const pz = s.pos.z + s.right.z * side * dist + (rng() - 0.5) * 9;
    if (nearestDistSq(px, pz, nodes) < minD * minD) continue;

    let skip = false;
    for (const e of all) {
      const dx = px - e.x, dz = pz - e.z;
      if (dx * dx + dz * dz < e.r * e.r) { skip = true; break; }
    }
    if (skip) continue;

    const sc = 0.55 + rng() * 0.85;
    const th = 2.2 * sc, ch = 7 * sc, cr = 2.6 * sc;
    const trunk = new T.Mesh(new T.CylinderGeometry(0.36 * sc, 0.46 * sc, th, 6), M.trunk);
    trunk.position.set(px, th * 0.5, pz);
    const crown = new T.Mesh(new T.ConeGeometry(cr, ch, 6), rng() > 0.4 ? M.tree : M.treeDark);
    crown.position.set(px, th + ch * 0.5, pz);
    group.add(trunk, crown);
    all.push({ x: px, z: pz, r: cr + 3 });
    placed++;
  }
  return group;
}

export function buildTires(nodes, rng, settings = null) {
  const T = THREE();
  const M = tireMats();
  const group = new T.Group();
  const obstacles = [];
  const rW = nodes[0]?.width ?? 18;
  const tG = new T.TorusGeometry(0.9, 0.25, 5, 10);
  const bG = new T.TorusGeometry(0.93, 0.06, 4, 8);
  const used = [];
  const n = nodes.length;
  // Anzahl Hindernisse: Quelle in dieser Reihenfolge:
  //   1) settings.obstacleConfig (aus difficulty.js → resolveTrackSettings)
  //   2) TurboConfig.track.obstacleCount (manueller Override, z. B. Seed-Lab)
  //   3) Default 5
  // settings.obstacleConfig liefert {min,max}; wir wählen reproduzierbar
  // mit rng() innerhalb dieser Range, damit gleicher Seed → gleicher Count.
  let targetCount = 5;
  const oc = settings && settings.obstacleConfig;
  if (oc && Number.isFinite(oc.min) && Number.isFinite(oc.max) && oc.max >= oc.min) {
    targetCount = Math.floor(oc.min + rng() * (oc.max - oc.min + 1));
  }
  const override = globalThis.TurboConfig?.track?.obstacleCount;
  if (Number.isFinite(override)) targetCount = override | 0;
  targetCount = Math.max(0, Math.min(60, targetCount));
  let guard = 0;

  // Verbotene Zonen: in den ersten und letzten 10 % der Strecke (Start/Ziel-
  // Bereich) keine Hindernisse, sowie ein Mindestabstand zueinander.
  const startZone = Math.floor(n * 0.10);
  const endZone   = Math.floor(n * 0.90);
  const minDistIdx = Math.max(2, Math.floor(n * 0.025));

  while (obstacles.length < targetCount && guard < Math.max(80, targetCount * 60)) {
    guard++;
    // Index gleichverteilt in der Mitte 80 %.
    const idx = startZone + Math.floor(rng() * (endZone - startZone));
    if (used.some(v => Math.abs(v - idx) < minDistIdx)) continue;

    // Kurveneingangs-Filter: nicht direkt VOR oder IM scharfen Kurveneingang
    // platzieren (sonst extrem unfair). Wir prüfen 2 nodes davor + node selbst:
    // wenn |curvature| dort hoch ist, lehnen wir ab.
    const checkIdxs = [
      Math.max(0, idx - 2),
      Math.max(0, idx - 1),
      idx,
    ];
    const maxC = Math.max(
      ...checkIdxs.map(i => Math.abs(nodes[i].curvature || 0)),
    );
    if (maxC > 0.035) continue;  // 1/R > 0.035 → R < ~28m → scharf

    used.push(idx);

    const s = nodes[idx];
    const side = rng() > 0.5 ? 1 : -1;
    const off  = rW * (0.1 + rng() * 0.12);
    const px = s.pos.x + s.right.x * side * off;
    const pz = s.pos.z + s.right.z * side * off;

    const stack = new T.Group();
    const ry = rng() * Math.PI;
    for (let k = 0; k < 3; k++) {
      const t = new T.Mesh(tG, M.tire);
      t.rotation.x = Math.PI / 2;
      t.rotation.z = ry + (k % 2) * 0.12;
      t.position.y = 0.45 + k * 0.44;
      stack.add(t);
    }
    const b = new T.Mesh(bG, M.tireBand);
    b.rotation.x = Math.PI / 2;
    b.position.y = 0.9;
    stack.add(b);

    stack.position.set(px, 0, pz);
    group.add(stack);
    // Reifen-Radius: optisches Außenmaß des Reifenstapels (~1.15m).
    // Die Auto-Collision shrinkt nicht mehr (OBS_R_SHRINK=1.0) → Hitbox
    // entspricht dem was du siehst.
    obstacles.push({ x: px, z: pz, radius: 1.15 });
  }
  return { group, obstacles };
}
