/**
 * terrain.js – Gelände passend zur Strecke (rein, ohne THREE).
 *
 * natürliches Gelände = Biom-Grundhöhe + fBm-Rauschen (+ Grate, Terrassen, Küste)
 *   + Hügel über jedem Tunnel (die Strecke fährt wirklich durch einen Berg)
 *   − Flusstäler unter Talbrücken (Wasser bei y = 0)
 * Nahe der Strecke wird es weich auf Fahrbahnhöhe gezogen (Dämme/Einschnitte),
 * unter Brücken bleibt es tief, in Tunneln wird ein Graben ausgespart.
 */
import { namespaced, makeNoise2D, fbm, clamp, smoothstep, lerp, wrapS } from '../core/util.js';
import { FLAG } from './trackModel.js';

export function buildTerrain(track, quality = 'high') {
  const bio = track.biome;
  const rng = namespaced(track.seed, 'evo-terrain');
  const noise = makeNoise2D(rng);
  const noise2 = makeNoise2D(namespaced(track.seed, 'evo-terrain-2'));
  const G = bio.ground;
  const n = track.n;

  // Bounds
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const M = 300;
  minX -= M; maxX += M; minZ -= M; maxZ += M;
  const cs = quality === 'low' ? 8 : quality === 'medium' ? 6 : 4.6;
  const nx = Math.ceil((maxX - minX) / cs) + 1, nz = Math.ceil((maxZ - minZ) / cs) + 1;

  let roadMin = Infinity, roadMax = -Infinity;
  for (let i = 0; i < n; i++) { roadMin = Math.min(roadMin, track.h[i]); roadMax = Math.max(roadMax, track.h[i]); }
  const roadMid = (roadMin + roadMax) / 2;

  // Küste: Meer auf einer Seite
  const coastAng = rng() * Math.PI * 2;
  const cdx = Math.cos(coastAng), cdz = Math.sin(coastAng);
  let coastOff = 0;
  if (G.coastal) {
    let mx = -Infinity;
    for (let i = 0; i < n; i++) mx = Math.max(mx, track.px[i] * cdx + track.pz[i] * cdz);
    coastOff = mx + 45;
  }

  // Stempel: Tunnelhügel und Flusstäler
  const stamps = [];
  for (const tn of track.features.tunnels) {
    const len = tn.s1 - tn.s0;
    const mid = track.frameAt(tn.s0 + len / 2);
    stamps.push({ kind: 'hill', x: mid.x, z: mid.z, sigma: Math.max(38, len * 0.5), top: mid.y + 16 });
  }
  for (const b of track.features.bridges) {
    if (b.overpass) continue;
    const len = b.s1 - b.s0;
    const mid = track.frameAt(b.s0 + len / 2);
    stamps.push({ kind: 'valley', x: mid.x, z: mid.z, tx: mid.tx, tz: mid.tz, sigma: Math.max(14, len * 0.26), along: 230, depth: -4.5 });
  }

  const natural = (x, z) => {
    let h = G.base + G.amp * fbm(noise, x * G.scale, z * G.scale, 5);
    if (G.ridge) h += G.amp * 0.6 * G.ridge * (1 - Math.abs(noise2(x * G.scale * 0.6, z * G.scale * 0.6))) - G.amp * 0.3 * G.ridge;
    if (G.terrace) { const t = G.terrace; const q = Math.round(h / t) * t; h = lerp(h, q, 0.55); }
    if (G.coastal) {
      const dd = x * cdx + z * cdz - coastOff;
      if (dd > -60) h -= clamp((dd + 60) * 0.28, 0, 60);
    }
    for (const s of stamps) {
      const dx = x - s.x, dz = z - s.z;
      if (s.kind === 'hill') {
        const w = Math.exp(-(dx * dx + dz * dz) / (2 * s.sigma * s.sigma));
        if (w > 0.002) h = Math.max(h, lerp(h, s.top, w * 1.25 > 1 ? 1 : w * 1.25));
      } else {
        // Tal quer zur Straße
        const across = dx * s.tx + dz * s.tz;           // Abstand längs der Straße = quer zum Fluss
        const along = -dx * s.tz + dz * s.tx;
        const w = Math.exp(-(across * across) / (2 * s.sigma * s.sigma)) * Math.exp(-(along * along) / (2 * s.along * s.along));
        if (w > 0.002) h = lerp(h, Math.min(h, s.depth), w);
      }
    }
    return h;
  };

  // Knotenraster
  const CELL = 30;
  const grid = new Map();
  const key = (a, b) => a * 92821 + b;
  for (let i = 0; i < n; i++) {
    const k = key(Math.floor(track.px[i] / CELL), Math.floor(track.pz[i] / CELL));
    let arr = grid.get(k); if (!arr) grid.set(k, arr = []); arr.push(i);
  }

  const baseH = s => track.height(s) - jumpOffset(track, s);

  /** Nächster Streckenbezug für einen Punkt: Kanten-Abstand e (≤0 innen), Kantenhöhe, Flags. */
  function nearest(x, z, out) {
    out.e = Infinity; out.e2 = Infinity; out.eAny = Infinity; out.bridgeMin = Infinity; out.tunnelCarve = Infinity; out.i = -1;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let gx = cx - 3; gx <= cx + 3; gx++) for (let gz = cz - 3; gz <= cz + 3; gz++) {
      const arr = grid.get(key(gx, gz)); if (!arr) continue;
      for (const j of arr) {
        const dx = x - track.px[j], dz = z - track.pz[j];
        const along = dx * track.tx[j] + dz * track.tz[j];
        if (Math.abs(along) > track.ds * 0.75) continue;
        const d = dx * track.rx[j] + dz * track.rz[j];
        const L = track.halfW[j] + track.shL[j], R = track.halfW[j] + track.shR[j];
        const e = d > 0 ? d - R : -d - L;
        const f = track.flags[j];
        if (e < out.eAny) out.eAny = e;
        // Schanzen sind Bauwerke: weiter weg folgt das Gelände der Grundhöhe,
        // direkt an der Fahrbahn (≤ eine Rasterzelle) der echten Fläche (Grube!).
        const jumpy = f & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING);
        let yRoad = track.h[j];
        if (jumpy) {
          if (e > cs * 2 + 1) yRoad = baseH(j * track.ds);
          else {
            // Abbruchkante ist schmaler als das Raster: tiefsten Punkt der Umgebung nehmen
            const w = Math.ceil(cs / track.ds) + 1;
            for (let q = -w; q <= w; q++) yRoad = Math.min(yRoad, track.h[(j + q + n) % n]);
          }
        }
        const yEdge = yRoad + track.tanBank[j] * clamp(d, -L, R);
        if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) {
          if (e < 10) out.bridgeMin = Math.min(out.bridgeMin, yEdge - 3.2 - Math.max(0, e) * 0.2);
          continue;
        }
        if (f & FLAG.TUNNEL) {
          if (e < cs + 1.6) out.tunnelCarve = Math.min(out.tunnelCarve, yEdge - 0.6);
          continue;
        }
        if (e < out.e) { out.e2 = out.e; out.e = e; out.y = yEdge; out.i = j; }
      }
    }
    return out;
  }

  const heights = new Float32Array(nx * nz);
  const roadE = new Float32Array(nx * nz);
  const tmp = {};
  for (let iz = 0; iz < nz; iz++) {
    const z = minZ + iz * cs;
    for (let ix = 0; ix < nx; ix++) {
      const x = minX + ix * cs;
      let h = natural(x, z);
      nearest(x, z, tmp);
      if (tmp.i >= 0) {
        const e = tmp.e;
        if (e <= 0) h = tmp.y - 0.45;
        else {
          const diff = Math.abs(h - tmp.y);
          const fall = 22 + diff * 1.15;
          const w = 1 - smoothstep(0, fall, e);
          h = lerp(h, tmp.y - 0.3, w);
          if (e < 3) h = Math.min(h, tmp.y - 0.15);
        }
      }
      if (tmp.bridgeMin < Infinity) h = Math.min(h, tmp.bridgeMin);
      if (tmp.tunnelCarve < Infinity) h = Math.min(h, tmp.tunnelCarve);
      heights[iz * nx + ix] = h;
      // Abstand zu JEDEM Streckenteil (auch Tunnel/Brücke) – keine Bäume im Tunnel oder unter Brücken
      roadE[iz * nx + ix] = Math.min(tmp.i >= 0 ? tmp.e : 999, tmp.eAny);
    }
  }

  function heightAt(x, z) {
    const fx = clamp((x - minX) / cs, 0, nx - 1.001), fz = clamp((z - minZ) / cs, 0, nz - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = heights[iz * nx + ix], b = heights[iz * nx + ix + 1];
    const c = heights[(iz + 1) * nx + ix], d = heights[(iz + 1) * nx + ix + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }
  function edgeDistAt(x, z) {
    const ix = clamp(Math.round((x - minX) / cs), 0, nx - 1), iz = clamp(Math.round((z - minZ) / cs), 0, nz - 1);
    return roadE[iz * nx + ix];
  }

  // Farben
  const T = bio.terrain;
  const colors = new Float32Array(nx * nz * 3);
  const c3 = hex => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
  const pal = { low: c3(T.low), mid: c3(T.mid), high: c3(T.high), peak: c3(T.peak), steep: c3(T.steep), shore: c3(T.shore), under: c3(T.under), sh: c3(bio.shoulder.color) };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const k = iz * nx + ix;
    const x = minX + ix * cs, z = minZ + iz * cs;
    const h = heights[k];
    const hx = heights[iz * nx + Math.min(nx - 1, ix + 1)] - heights[iz * nx + Math.max(0, ix - 1)];
    const hz = heights[Math.min(nz - 1, iz + 1) * nx + ix] - heights[Math.max(0, iz - 1) * nx + ix];
    const slope = Math.hypot(hx, hz) / (2 * cs);
    const rel = (h - roadMid) / 40;
    let c = mix(pal.low, pal.mid, clamp(0.5 + rel * 0.8 + noise2(x * 0.012, z * 0.012) * 0.35, 0, 1));
    c = mix(c, pal.high, smoothstep(0.55, 1.4, rel + noise2(x * 0.02, z * 0.02) * 0.15));
    if (bio.farMountains.snow || bio.id === 'snow') c = mix(c, pal.peak, smoothstep(1.2, 1.9, rel));
    c = mix(c, pal.steep, smoothstep(0.55, 1.1, slope));
    c = mix(c, pal.shore, 1 - smoothstep(0.8, 2.6, h));
    if (h < 0) c = mix(c, pal.under, clamp(-h / 3, 0, 1));
    const e = roadE[k];
    if (e < 6) c = mix(c, pal.sh, (1 - smoothstep(0, 6, e)) * 0.6);
    const v = 0.94 + noise(x * 0.07, z * 0.07) * 0.06;
    colors[k * 3] = c[0] * v; colors[k * 3 + 1] = c[1] * v; colors[k * 3 + 2] = c[2] * v;
  }

  // Objekte verteilen (gejittertes Raster)
  const props = [];
  const P = bio.props;
  const pr = namespaced(track.seed, 'evo-props');
  const step = quality === 'low' ? 15 : quality === 'medium' ? 11.5 : 9;
  for (let z = minZ + 10; z < maxZ - 10; z += step) {
    for (let x = minX + 10; x < maxX - 10; x += step) {
      const px = x + (pr() - 0.5) * step * 0.9, pz = z + (pr() - 0.5) * step * 0.9;
      const e = edgeDistAt(px, pz);
      if (e < 5.5) continue;
      const h = heightAt(px, pz);
      if (h < 1.2) continue;
      const sl = Math.abs(heightAt(px + 2, pz) - heightAt(px - 2, pz)) + Math.abs(heightAt(px, pz + 2) - heightAt(px, pz - 2));
      const forest = fbm(noise2, px * 0.006, pz * 0.006, 3);
      const r = pr();
      // Nähe zur Strecke: lockerer, damit die Sicht frei bleibt
      const near = e < 22 ? 0.35 : 1;
      if (r < (0.16 + Math.max(0, forest) * 0.75) * P.treeDensity * near && sl < 2.6) {
        props.push({ kind: P.tree, x: px, y: h, z: pz, s: 0.75 + pr() * 0.6, r: pr() * Math.PI * 2, c: pr() });
      } else if (r > 1 - 0.05 * P.rocks) {
        props.push({ kind: 'rock', x: px, y: h - 0.3, z: pz, s: 0.6 + pr() * 1.9, r: pr() * Math.PI * 2, c: pr() });
      } else if (r > 0.97 - 0.05 * P.rocks && bio.id !== 'snow') {
        props.push({ kind: 'bush', x: px, y: h, z: pz, s: 0.6 + pr() * 0.7, r: pr() * Math.PI * 2, c: pr() });
      }
    }
  }
  // Besondere Objekte weit weg von der Strecke
  const specials = [];
  for (let k = 0; k < 40 && specials.length < 7; k++) {
    const x = minX + 40 + pr() * (maxX - minX - 80), z = minZ + 40 + pr() * (maxZ - minZ - 80);
    const e = edgeDistAt(x, z);
    const h = heightAt(x, z);
    if (e < 26 || h < 2) continue;
    const kind = P.extra[Math.floor(pr() * P.extra.length)];
    specials.push({ kind, x, y: h, z, s: 1, r: pr() * Math.PI * 2, c: pr() });
  }
  // Küste: Leuchtturm an der Uferlinie
  if (G.coastal) {
    for (let k = 0; k < 80; k++) {
      const x = minX + pr() * (maxX - minX), z = minZ + pr() * (maxZ - minZ);
      const h = heightAt(x, z);
      if (h > 2.5 && h < 7 && edgeDistAt(x, z) > 30) { specials.push({ kind: 'lighthouse', x, y: h, z, s: 1, r: 0, c: 0 }); break; }
    }
  }

  return {
    minX, minZ, maxX, maxZ, cs, nx, nz, heights, colors, props, specials,
    heightAt, edgeDistAt, natural, roadMin, roadMax, waterLevel: 0,
  };
}

/** Summe der Schanzen-Form an s (für Gelände: Rampen sind Bauwerke, kein Hügel). */
export function jumpOffset(track, s) {
  let off = 0;
  for (const j of track.features.jumps) {
    let u = s - j.s0;
    if (u < -track.L / 2) u += track.L;
    if (u > track.L / 2) u -= track.L;
    if (u > 0 && u < j.Lr + j.Lg + j.Ll) off += track.jumpShape(u, j.Lr, j.Lg, j.Ll, j.Hl);
  }
  return off;
}
export { wrapS };
