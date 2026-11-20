/**
 * terrain.js – kontrolliert erzeugte Low-Poly-Landschaft um die Bahn.
 *
 * Höhe = min( max(natürlich, Tunnelberg, Stütze), Kappe ).
 *  • natürlich: weiches Rauschen (wenige Oktaven, niedrige Frequenz → keine Nadelspitzen) + sanft
 *    ansteigender Talkessel am Rand.
 *  • Kappe: unter jeder Bahnstelle liegt das Gelände mindestens 0,3 tiefer und darf nur mit begrenzter
 *    Steigung ansteigen → keine Überschneidung mit der Bahn. Unter Brücken/Lücken/offenen Kanten tiefer.
 *  • Stütze: direkt neben der Bahn nicht tiefer als 0,5 unter der Spielfläche → nichts schwebt.
 */
import { GB, colorOf, hash } from './gb.js';
import { F } from '../course/generator.js';
import { namespaced } from '../core/rng.js';

const THREE = globalThis.THREE;

function valueNoise(seed) {
  const rnd = namespaced(seed, 'terrain-noise');
  const P = new Float32Array(512); for (let i = 0; i < 512; i++) P[i] = rnd();
  const h = (x, z) => P[((Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) >>> 0) & 511];
  const sm = t => t * t * (3 - 2 * t);
  const n = (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = sm(x - ix), fz = sm(z - iz);
    const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
  return (x, z) => (n(x, z) * 0.62 + n(x * 2.03 + 17.1, z * 2.03 - 5.3) * 0.28 + n(x * 4.1 - 3.7, z * 4.1 + 9.2) * 0.1);
}

export function makeTerrain(C, B, seed) {
  const S = C.S, fl = C.fl;
  const minH = C.bounds.minH, maxH = C.bounds.maxH;
  const waterY = minH - (B.island ? 0.62 : 0.78);
  const noise = valueNoise(seed);
  const cx = (C.bounds.minX + C.bounds.maxX) / 2, cz = (C.bounds.minZ + C.bounds.maxZ) / 2;
  const ext = Math.max(C.bounds.maxX - C.bounds.minX, C.bounds.maxZ - C.bounds.minZ) / 2;
  // Stützstellen mit Art
  const pts = [];
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    const f = (fl[i] || 0) | (fl[i - 1] || 0);
    let kind = 0;                                           // 0 normal, 1 Brücke/Überführung, 2 Lücke/offen, 3 Tunnel
    if (f & (F.BRIDGE | F.OVER)) kind = 1;
    if (f & (F.GAP | F.OPEN_L | F.OPEN_R)) kind = 2;
    if (f & F.TUNNEL) kind = 3;
    pts.push({ x: p.x, z: p.z, h: Math.min(p.h, p.h2), hw: p.w / 2, kind, under: !!(f & F.UNDER) });
  }
  const last = S[S.length - 1];
  for (let k = 1; k <= 3; k++) pts.push({ x: last.x + last.tx * C.endR * k / 4, z: last.z + last.tz * C.endR * k / 4, h: last.h, hw: C.endR * Math.sqrt(1 - (k / 4) ** 2), kind: 0 });
  // Schmuck-Mittelpunkte (Kreisbahn) eben halten
  const flats = (C.spec.centers || []).map(c => ({ ...c }));

  function natural(x, z) {
    const n = noise(x * 0.075, z * 0.075);
    const dc = Math.hypot(x - cx, z - cz);
    const rim = Math.max(0, (dc - ext - 3) / 14);
    const bowl = Math.min(1, rim) ** 2 * B.hills * 2.6 + Math.max(0, rim - 1) * 1.2;
    return minH - 0.42 + B.hills * (n * 1.25 - 0.35 - B.lakes * 0.55) + bowl;
  }
  function height(x, z) {
    let cap = Infinity, sup = -Infinity, mound = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const dx = x - p.x, dz = z - p.z;
      if (dx > 14 || dx < -14 || dz > 14 || dz < -14) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      const e = d - p.hw;
      let c;
      if (p.kind === 1) c = waterY - 0.5 + 0.75 * Math.max(0, e - 1.6);
      else if (p.kind === 2) c = p.h - 1.9 + 0.8 * Math.max(0, e - 0.9);
      else if (p.kind === 3) { c = p.h - 0.32 + 2.6 * Math.max(0, e - 0.5); if (e < 6) mound = Math.max(mound, p.h + 1.95 - 0.5 * Math.max(0, e - 0.6)); }
      else c = p.h - 0.3 + 0.95 * Math.max(0, e - 0.45);
      if (c < cap) cap = c;
      if ((p.kind === 0 || p.kind === 3) && !p.under && e < 1.4) { const s = p.h - 0.48 - 1.1 * Math.max(0, e - 0.35); if (s > sup) sup = s; }
    }
    for (const f of flats) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r) cap = Math.min(cap, f.h - 0.3 + 0.4 * Math.max(0, d - f.r * 0.7)); }
    return Math.min(Math.max(natural(x, z), mound, sup), cap);
  }
  return { height, natural, waterY, cx, cz, ext, minH, maxH };
}

export function buildTerrainMesh(T, C, B, quality) {
  const res = quality === 'high' ? 0.62 : quality === 'medium' ? 0.8 : 1.05;
  const M = 15;
  const x0 = C.bounds.minX - M, x1 = C.bounds.maxX + M, z0 = C.bounds.minZ - M, z1 = C.bounds.maxZ + M;
  const nx = Math.ceil((x1 - x0) / res), nz = Math.ceil((z1 - z0) / res);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    // leichte Gitterverschiebung für den Facetten-Look (nicht an der Bahn)
    H[i * (nz + 1) + j] = T.height(x0 + i * res, z0 + j * res);
  }
  const gb = new GB();
  const G = B.ground;
  const w = T.waterY;
  const cs = { beach: new THREE.Color(G.beach), steep: new THREE.Color(G.steep), low: new THREE.Color(G.low), mid: new THREE.Color(G.mid), high: new THREE.Color(G.high), peak: new THREE.Color(G.peak) };
  const tmp = new THREE.Color();
  const pick = (hAvg, slope, k) => {
    const rel = hAvg - T.minH;
    let base;
    if (hAvg < w + 0.12) base = cs.beach;
    else if (rel > 3.6) base = cs.peak;
    else if (rel > 1.8) base = cs.high;
    else if (rel > 0.25) base = cs.mid;
    else base = cs.low;
    tmp.copy(base);
    const st = Math.max(0, Math.min(1, (slope - 0.75) / 0.7));
    if (st > 0) tmp.lerp(cs.steep, st * 0.85);
    tmp.offsetHSL(0, 0, (hash(k) - 0.5) * 0.045);
    return [tmp.r, tmp.g, tmp.b];
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const xa = x0 + i * res, xb = xa + res, za = z0 + j * res, zb = za + res;
    const h00 = H[i * (nz + 1) + j], h10 = H[(i + 1) * (nz + 1) + j], h01 = H[i * (nz + 1) + j + 1], h11 = H[(i + 1) * (nz + 1) + j + 1];
    if (Math.max(h00, h10, h01, h11) < w - 1.2) continue;     // vollständig unter Wasser
    const k = i * 7919 + j;
    const flip = (i + j) & 1;
    const A = [xa, h00, za], Bv = [xb, h10, za], Cv = [xb, h11, zb], Dv = [xa, h01, zb];
    // eine Farbe je Gitterzelle (kein Schachbrett), Facetten entstehen durch das Licht
    const col = pick((h00 + h10 + h01 + h11) / 4, Math.max(slopeOf(h00, h10, h11, res), slopeOf(h00, h01, h11, res)), k);
    if (flip) { gb.tri(A, Dv, Bv, col); gb.tri(Bv, Dv, Cv, col); }
    else { gb.tri(A, Cv, Bv, col); gb.tri(A, Dv, Cv, col); }
  }
  const mesh = new THREE.Mesh(gb.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return { mesh, x0, z0, res, nx, nz, H };
}
function slopeOf(a, b, c, res) { return Math.max(Math.abs(a - b), Math.abs(a - c), Math.abs(b - c)) / res; }

/** Wasser: leicht bewegte Facettenfläche (Phong mit Flat-Shading). */
export function buildWater(T, C, B, quality) {
  const size = Math.max(C.bounds.maxX - C.bounds.minX, C.bounds.maxZ - C.bounds.minZ) + 140;
  const seg = quality === 'low' ? 24 : 54;
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(T.cx, T.waterY, T.cz);
  const mat = new THREE.MeshPhongMaterial({ color: B.water, flatShading: true, shininess: 70, specular: 0x9fd8ff, transparent: true, opacity: 0.88 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = quality !== 'low';
  mesh.name = 'water';
  const pos = g.attributes.position, base = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) base[i] = (hash(i * 3 + 1) - 0.5) * 0.09;
  function update(t) {
    if (quality === 'low') return;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, T.waterY + base[i] + Math.sin(t * 1.3 + x * 0.55 + z * 0.3) * 0.045);
    }
    pos.needsUpdate = true;
  }
  return { mesh, update };
}

/** Ferne Kulisse je Biom (Hügel, Tafelberge, Gipfel, Inseln, schwebende Inseln). */
export function buildFar(T, C, B, seed) {
  const gb = new GB();
  const rnd = namespaced(seed, 'far');
  const R0 = T.ext + 30;
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + rnd() * 0.25;
    const r = R0 + rnd() * 26;
    const x = T.cx + Math.cos(a) * r, z = T.cz + Math.sin(a) * r;
    const s = 6 + rnd() * 10;
    const m = new THREE.Matrix4();
    const base = T.waterY - 1;
    if (B.far === 'peaks') {
      const h = s * (1.4 + rnd() * 0.9);
      const g = new THREE.ConeGeometry(s, h, 6 + Math.floor(rnd() * 3), 2);
      m.makeRotationY(rnd() * 6); m.setPosition(x, base + h / 2, z);
      gb.add(g, m, (k, tri) => { const y = (tri[0][1] + tri[1][1] + tri[2][1]) / 3; return colorOf(y > base + h * 0.62 ? 0xf6f8fb : B.ground.steep, (hash(k + i * 50) - 0.5) * 0.08); });
      g.dispose();
    } else if (B.far === 'mesas') {
      const h = s * (0.5 + rnd() * 0.5);
      const g = new THREE.CylinderGeometry(s * 0.75, s, h, 7, 1);
      m.makeRotationY(rnd() * 6); m.setPosition(x, base + h / 2, z);
      gb.add(g, m, (k, tri) => colorOf(k % 3 ? B.ground.steep : B.ground.high, (hash(k + i * 40) - 0.5) * 0.08));
      g.dispose();
    } else if (B.far === 'floating') {
      const g = new THREE.ConeGeometry(s * 0.6, s * 1.1, 7, 1);
      g.rotateX(Math.PI);
      const y = base + 6 + rnd() * 10;
      m.makeRotationY(rnd() * 6); m.setPosition(x, y, z);
      gb.add(g, m, (k, tri) => colorOf((tri[0][1] + tri[1][1] + tri[2][1]) / 3 > y + s * 0.5 ? B.ground.mid : B.ground.steep, (hash(k + i) - 0.5) * 0.08));
      g.dispose();
    } else {
      const g = new THREE.IcosahedronGeometry(s, 1);
      const sy = B.far === 'islands' ? 0.35 : 0.55;
      m.makeScale(1, sy, 1); m.setPosition(x, base, z);
      gb.add(g, m, (k, tri) => colorOf((tri[0][1] + tri[1][1] + tri[2][1]) / 3 < base + 0.6 ? B.ground.beach : B.ground.mid, (hash(k + i * 9) - 0.5) * 0.1));
      g.dispose();
    }
  }
  const mesh = new THREE.Mesh(gb.build(), new THREE.MeshLambertMaterial({ vertexColors: true, fog: true }));
  mesh.name = 'far';
  return mesh;
}
