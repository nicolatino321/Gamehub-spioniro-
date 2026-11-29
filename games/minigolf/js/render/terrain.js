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
  // detail 1 = alle Oktaven (nah an der Bahn), 0 = nur die weiche Grundform (weit weg: kein Zackenmuster durch das grobe Gitter)
  return (x, z, detail = 1) => (n(x, z) * 0.62 + (n(x * 2.03 + 17.1, z * 2.03 - 5.3) * 0.28 + n(x * 4.1 - 3.7, z * 4.1 + 9.2) * 0.1) * detail + 0.19 * (1 - detail));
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
    if ((f & F.BRIDGE) && !(f & F.OVER)) kind = 1;           // echte Brücke über Wasser; Überführungen/Spiralen bekommen normales Gelände
    if (f & F.GAP) kind = 2;                                  // Lücke: tiefe Schlucht
    if (f & F.TUNNEL) kind = 3;
    // (Steilkurve: der tiefere Rand zählt, sonst stößt das Gelände am Innenrand durch)
    pts.push({ x: p.x, z: p.z, h: Math.min(p.h, p.h2) - Math.abs(p.bk || 0), hw: p.w / 2, kind, under: !!(f & (F.UNDER | F.OVER)) });
  }
  // Lücken: je Lücke die beiden Ränder (Lage, Richtung in die Lücke, Höhe). Das Gelände fällt von dort steil in die Schlucht ab –
  // es bildet selbst die Abbruchkante (statt einer schrägen Platte, die frei in der Schlucht steht).
  const runs = [];
  for (let i = 0; i < S.length - 1; i++) {
    if (!(fl[i] & F.GAP) || (i > 0 && (fl[i - 1] & F.GAP))) continue;
    let e = i; while (e + 1 < S.length - 1 && (fl[e + 1] & F.GAP)) e++;
    const A = S[i], B2 = S[e + 1];
    const run = { ax: A.x, az: A.z, adx: A.tx, adz: A.tz, ah: A.h, bx: B2.x, bz: B2.z, bdx: -B2.tx, bdz: -B2.tz, bh: B2.h2 };
    runs.push(run);
    for (let k = i; k <= e + 1; k++) pts[k].run = run;
  }
  // Weicher Übergang: Brücken-/Lückenschlucht beginnt und endet nicht abrupt, sondern senkt sich über einige Meter ab
  // (t = 0 am Rand der Brücke, 1 in der Mitte) – sonst wird die Landschaft am Brückenanfang und -ende wie abgeschnitten.
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.kind !== 1 && p.kind !== 2) continue;
    let d = 0;
    for (let k = 1; k <= 16; k++) { const a = pts[i - k], b = pts[i + k]; if ((a && a.kind !== p.kind) || (b && b.kind !== p.kind) || !a || !b) { d = k; break; } d = 16; }
    const reach = p.kind === 1 ? 8 : 4;
    const t = Math.min(1, d / reach);
    p.blend = t * t * (3 - 2 * t);
  }
  // Abkürzungsrampen: Rampe und Flugschneise liegen über einer Senke (kein Hügel im Weg)
  // (erst ab dem Bahnrand: unter der Bahn selbst genügt deren eigene Kappe – sonst gräbt die Senke ein Loch unter die Bande)
  for (const r of C.ramps || []) for (let d = Math.max(r.dS, r.dR + 0.25); d <= r.dE + r.landD + 0.3; d += 0.4) pts.push({ x: r.x + r.tx * d, z: r.z + r.tz * d, h: r.hAt(Math.min(d, r.dE)), hw: r.hw + 0.12, kind: 4, under: true });
  const last = S[S.length - 1];
  for (let k = 1; k <= 3; k++) pts.push({ x: last.x + last.tx * C.endR * k / 4, z: last.z + last.tz * C.endR * k / 4, h: last.h, hw: C.endR * Math.sqrt(1 - (k / 4) ** 2), kind: 0 });
  // Schmuck-Mittelpunkte (Kreisbahn) eben halten
  const flats = (C.spec.centers || []).map(c => ({ ...c }));

  function natural(x, z) {
    const dc = Math.hypot(x - cx, z - cz);
    const fa = Math.max(0, Math.min(1, (dc - ext - 6) / 40)), detail = 1 - fa * fa * (3 - 2 * fa);
    const n = noise(x * 0.075, z * 0.075, detail);
    const rim = Math.max(0, (dc - ext - 3) / 14);
    const bowl = Math.min(1, rim) ** 2 * B.hills * 2.6 + Math.max(0, rim - 1) * 1.2;
    return minH - 0.42 + B.hills * (n * 1.25 - 0.35 - B.lakes * 0.55) + bowl;
  }
  function height(x, z, info) {
    let cap = Infinity, sup = -Infinity, mound = -Infinity, capI = -1, supI = -1;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const dx = x - p.x, dz = z - p.z;
      if (dx > 14 || dx < -14 || dz > 14 || dz < -14) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      const e = d - p.hw;
      let c;
      // Brücke: Schlucht unter der Brücke – bis zum Wasser, aber höchstens 2,2 unter der Fahrbahn (hoch gelegene Brücke: trockene
      // Schlucht statt eines tiefen Abgrunds, der benachbarte Bahnstücke wie Türme dastehen lässt)
      if (p.kind === 1) { const cb = Math.max(waterY - 0.5, p.h - 2.2) + 0.75 * Math.max(0, e - 1.6), cn = p.h - 0.3 + 0.95 * Math.max(0, e - 0.45); c = cn + (cb - cn) * p.blend; }
      else if (p.kind === 2 && p.run) {
        // Schlucht unter einer Lücke: schmal, flach genug für nur eine kleine Pfütze. An den Rändern der Lücke fällt das Gelände
        // von knapp unter der Spielfläche mit Steigung ~1,3 ab; hinter dem Rand (Bahnseite) gilt die Bahn.
        const R = p.run;
        const aA = (x - R.ax) * R.adx + (z - R.az) * R.adz, aB = (x - R.bx) * R.bdx + (z - R.bz) * R.bdz;
        if (aA < 0.05 || aB < 0.05) continue;
        c = Math.max(p.h - 1.2 + 1.4 * Math.max(0, e - 0.7), R.ah - 0.3 - 1.3 * aA, R.bh - 0.3 - 1.3 * aB);
      }
      else if (p.kind === 2) { const cg = p.h - 1.2 + 1.4 * Math.max(0, e - 0.7), cn = p.h - 0.3 + 0.95 * Math.max(0, e - 0.45); c = cn + (cg - cn) * p.blend; }
      else if (p.kind === 5) c = p.h - 0.9 + 1.3 * Math.max(0, e - 0.9);
      else if (p.kind === 4) c = p.h - 0.35 + 1.0 * Math.max(0, e);          // Rampe und Flugschneise: flache Mulde mit sanften Flanken (die Rampe steht im Gelände)
      else if (p.kind === 3) c = p.h - 0.32 + 2.6 * Math.max(0, e - 0.5);     // kein Berg über dem Tunnel: die Röhre bleibt durchsichtig/einsehbar
      else c = p.h - 0.3 + 0.24 * Math.min(1, Math.max(0, (e - 0.12) / 0.08)) + 0.95 * Math.max(0, e - 0.55);   // außerhalb der Bande darf das Gelände bis knapp unter die Spielfläche reichen (Bande wächst aus dem Boden)
      if (c < cap) { cap = c; capI = i; }
      // Damm: das Gelände steigt sanft bis zur Bande an (keine Bahn auf hohen Wänden). Hoch gelegene Bahnstücke stehen auf einem Hügel:
      // nach 4,2 Einheiten fällt der Damm steiler weiter ab, bis er das natürliche Gelände erreicht (keine Klippe am Dammrand).
      if ((p.kind === 0 || p.kind === 3) && !p.under && e < 13) { const s = (p.kind === 0 ? p.h - 0.06 - 0.5 * Math.min(3.7, Math.max(0, e - 0.5)) : p.h - 0.34 - 0.5 * Math.min(3.85, Math.max(0, e - 0.35))) - 0.85 * Math.max(0, e - 4.2); if (s > sup) { sup = s; supI = i; } }
    }
    for (const f of flats) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r) { const c = f.h - 0.3 + 0.4 * Math.max(0, d - f.r * 0.7); if (c < cap) { cap = c; capI = -2; } } }
    if (info) { info.cap = cap; info.capI = capI; info.capK = capI >= 0 ? pts[capI].kind : capI; info.sup = sup; info.supI = supI; }
    return Math.min(Math.max(natural(x, z), mound, sup), cap);
  }
  /** Abstand zum Bahnrand (Bahn = Bereich bis hw um die Stützpunkte); groß, wenn weit entfernt. */
  function edgeDist(x, z) {
    let best = 99;
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const dx = x - p.x, dz = z - p.z;
      if (dx > 6 || dx < -6 || dz > 6 || dz < -6) continue;
      const e = Math.sqrt(dx * dx + dz * dz) - p.hw;
      if (e < best) best = e;
    }
    return best;
  }
  /* Bodenfarbe stufenlos nach Höhe, Steilheit und Nähe zur Bahn: kein hartes Umspringen der Farbe,
     und rund um die Bahn ein weicher Wiesensaum, der Kunstrasen und Landschaft verbindet. */
  const Gd = B.ground, cLow = new THREE.Color(Gd.low), cMid = new THREE.Color(Gd.mid), cHigh = new THREE.Color(Gd.high), cPeak = new THREE.Color(Gd.peak), cSteep = new THREE.Color(Gd.steep);
  const cBed = new THREE.Color(Gd.low).lerp(new THREE.Color(B.waterDeep || B.water), 0.6).multiplyScalar(0.75);
  const cVerge = B.verge != null ? new THREE.Color(B.verge) : new THREE.Color(Gd.low).lerp(new THREE.Color(B.felt[0]), 0.38);
  const gtmp = new THREE.Color();
  const sm01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function groundColor(h, slope, e) {
    const rel = h - minH;
    gtmp.copy(cLow);
    gtmp.lerp(cMid, sm01(0.1, 1.2, rel));
    gtmp.lerp(cHigh, sm01(1.4, 2.8, rel));
    gtmp.lerp(cPeak, sm01(3.4, 4.8, rel));
    if (h < waterY + 0.05) gtmp.lerp(cBed, sm01(waterY + 0.05, waterY - 0.4, h));
    const st = Math.max(0, Math.min(1, (slope - 0.75) / 0.7));
    if (st > 0) gtmp.lerp(cSteep, st * 0.85);
    if (e != null && h > waterY + 0.02) { const k = (1 - sm01(0.2, 3.6, e)) * (1 - st) * 0.78; if (k > 0) gtmp.lerp(cVerge, k); }
    return [gtmp.r, gtmp.g, gtmp.b];
  }
  // (Entwicklung) welche Regel bestimmt die Höhe an (x, z)?
  const explain = (x, z) => { const info = {}; const h = height(x, z, info); return { h, nat: natural(x, z), ...info }; };
  return { height, natural, explain, waterY, cx, cz, ext, minH, maxH, edgeDist, groundColor, vergeColor: [cVerge.r, cVerge.g, cVerge.b] };
}

export function buildTerrainMesh(T, C, B, quality) {
  const res = quality === 'high' ? 0.62 : quality === 'medium' ? 0.8 : 1.05;
  const M = 15;
  const x0 = C.bounds.minX - M, x1 = C.bounds.maxX + M, z0 = C.bounds.minZ - M, z1 = C.bounds.maxZ + M;
  const G = B.ground;
  const w = T.waterY;
  const cs = { steep: new THREE.Color(G.steep), low: new THREE.Color(G.low), mid: new THREE.Color(G.mid), high: new THREE.Color(G.high), peak: new THREE.Color(G.peak) };
  cs.bed = new THREE.Color(G.low).lerp(new THREE.Color(B.waterDeep || B.water), 0.6).multiplyScalar(0.75);   // Seebett (unter Wasser, auch in Schluchten unter Lücken)
  const tmp = new THREE.Color();
  // Kein Strand mehr: Ufer bleibt in der Bodenfarbe (der eckige Sandstreifen sah im Low-Poly-Stil unschön aus)
  const pick = (hAvg, slope, k, e) => {
    const c = T.groundColor(hAvg, slope, e);
    tmp.setRGB(c[0], c[1], c[2]);
    tmp.offsetHSL(0, 0, (hash(k) - 0.5) * 0.02);
    return [tmp.r, tmp.g, tmp.b];
  };
  /** Gitter erzeugen. lowerIn: Ecken innerhalb des feinen Gitters werden abgesenkt (Naht unter dem Feingitter versteckt). */
  function grid(gb, gx0, gz0, gx1, gz1, r, skip, seed) {
    const nx = Math.ceil((gx1 - gx0) / r), nz = Math.ceil((gz1 - gz0) / r);
    const H = new Float32Array((nx + 1) * (nz + 1));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const x = gx0 + i * r, z = gz0 + j * r;
      let h = Math.max(T.height(x, z), w - 1.3);        // Seebett: kein Loch im Boden, durch das man in den Himmel sieht
      if (skip && x > skip.x0 + 0.01 && x < skip.x1 - 0.01 && z > skip.z0 + 0.01 && z < skip.z1 - 0.01) h -= 0.45;
      H[i * (nz + 1) + j] = h;
    }
    // Spitzen kappen: Grate/Finnen, die steiler als ~1,6 pro Einheit aus ihrer Umgebung ragen, werden abgeflacht
    // (nur nach unten – so kann das Gelände nie durch eine Bahn stoßen)
    const maxD = 1.6 * r, W1 = nz + 1;
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < nx; i++) for (let j = 1; j < nz; j++) {
      const k = i * W1 + j, m = Math.min(H[k - W1], H[k + W1], H[k - 1], H[k + 1]);
      if (H[k] > m + maxD) H[k] = m + maxD;
    }
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const xa = gx0 + i * r, xb = xa + r, za = gz0 + j * r, zb = za + r;
      if (skip && xa >= skip.x0 + r && xb <= skip.x1 - r && za >= skip.z0 + r && zb <= skip.z1 - r) continue;   // Mitte deckt das feinere Gitter ab
      const h00 = H[i * (nz + 1) + j], h10 = H[(i + 1) * (nz + 1) + j], h01 = H[i * (nz + 1) + j + 1], h11 = H[(i + 1) * (nz + 1) + j + 1];
      const k = i * 7919 + j + seed;
      const A = [xa, h00, za], Bv = [xb, h10, za], Cv = [xb, h11, zb], Dv = [xa, h01, zb];
      const col = pick((h00 + h10 + h01 + h11) / 4, Math.max(slopeOf(h00, h10, h11, r), slopeOf(h00, h01, h11, r)), k, r < 3 ? T.edgeDist((xa + xb) / 2, (za + zb) / 2) : null);
      if ((i + j) & 1) { gb.tri(A, Dv, Bv, col); gb.tri(Bv, Dv, Cv, col); }
      else { gb.tri(A, Cv, Bv, col); gb.tri(A, Dv, Cv, col); }
    }
    return { nx, nz, H };
  }
  const gbIn = new GB(), gbMid = new GB(), gbOut = new GB();
  const inner = grid(gbIn, x0, z0, x1, z1, res, null, 0);
  // Drei Stufen, damit die Detailstufe nach außen allmählich abnimmt (kein harter Schnitt von vielen zu wenigen Polygonen):
  // fein (um die Bahn) → mittel (etwa 45 Einheiten weiter) → grob (bis zum Horizont, Nebel).
  const MIDW = quality === 'low' ? 30 : 46, mres = Math.max(1.7, res * 2.6);
  const innerRect = { x0, z0, x1, z1 }, midRect = { x0: x0 - MIDW, z0: z0 - MIDW, x1: x1 + MIDW, z1: z1 + MIDW };
  grid(gbMid, midRect.x0, midRect.z0, midRect.x1, midRect.z1, mres, innerRect, 4242);
  const FAR = quality === 'low' ? 150 : 230, ores = quality === 'low' ? 6 : 4.5;
  grid(gbOut, x0 - FAR, z0 - FAR, x1 + FAR, z1 + FAR, ores, midRect, 99991);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const group = new THREE.Group();
  const mIn = new THREE.Mesh(gbIn.build(), mat), mMid = new THREE.Mesh(gbMid.build(), mat), mOut = new THREE.Mesh(gbOut.build(), mat);
  mIn.receiveShadow = true; mMid.receiveShadow = quality !== 'low'; mOut.receiveShadow = quality === 'high';
  group.add(mIn, mMid, mOut);
  group.name = 'terrain';
  // Höhe genau so, wie das feine Gitter sie zeichnet (gleiche Dreiecksteilung). Zwischen den Gitterpunkten kann das gezeichnete
  // Gelände tiefer liegen als height(): Wer Bretter, Böschungen und Kanten daran anschließt, muss diese Höhe verwenden.
  const H = inner.H, W1 = inner.nz + 1;
  function heightAt(x, z) {
    const gx = (x - x0) / res, gz = (z - z0) / res;
    const i = Math.floor(gx), j = Math.floor(gz);
    if (i < 0 || j < 0 || i >= inner.nx || j >= inner.nz) return T.height(x, z);
    const fx = gx - i, fz = gz - j;
    const h00 = H[i * W1 + j], h10 = H[(i + 1) * W1 + j], h01 = H[i * W1 + j + 1], h11 = H[(i + 1) * W1 + j + 1];
    if ((i + j) & 1) return fx + fz <= 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
    return fx >= fz ? h00 + (h10 - h00) * fx + (h11 - h10) * fz : h00 + (h01 - h00) * fz + (h11 - h01) * fx;
  }
  return { mesh: group, x0, z0, res, nx: inner.nx, nz: inner.nz, H: inner.H, far: FAR, heightAt };
}
function slopeOf(a, b, c, res) { return Math.max(Math.abs(a - b), Math.abs(a - c), Math.abs(b - c)) / res; }

/** Wasser: leicht bewegte Facettenfläche (Phong mit Flat-Shading). */
export function buildWater(T, C, B, quality) {
  const size = Math.max(C.bounds.maxX - C.bounds.minX, C.bounds.maxZ - C.bounds.minZ) + 1100;
  const seg = quality === 'low' ? 24 : 70;
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(T.cx, T.waterY, T.cz);
  const mat = new THREE.MeshPhongMaterial({ color: B.water, flatShading: true, shininess: 35, specular: 0x28485a, transparent: true, opacity: 0.82 });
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

/** Ferne Berge im Hintergrund (wenige Polygone, Nebel macht sie dunstig). Zwei Ringe, damit es nach Gebirge aussieht. */
export function buildFar(T, C, B, seed) {
  const gb = new GB();
  const rnd = namespaced(seed, 'far');
  const base = T.waterY - 3;
  const hazeTint = new THREE.Color(B.fog);
  const mix = (hex, k) => { const c = new THREE.Color(hex); c.lerp(hazeTint, k); return [c.r, c.g, c.b]; };
  for (const [ring, count, rMin, rMax, hMul] of [[0, 26, 215, 275, 1], [1, 22, 290, 360, 1.6]]) {
    for (let i = 0; i < count; i++) {
      const a = (i + rnd() * 0.8) / count * Math.PI * 2;
      const r = T.ext + rMin + rnd() * (rMax - rMin);
      const x = T.cx + Math.cos(a) * r, z = T.cz + Math.sin(a) * r;
      const sz = (26 + rnd() * 34) * (ring ? 1.25 : 1);
      const m = new THREE.Matrix4();
      const tint = ring ? 0.35 : 0.2;                       // hintere Reihe dunstiger
      const jitter = k => (hash(k + i * 31 + ring * 977) - 0.5) * 0.09;
      if (B.far === 'peaks' || B.far === 'hills') {
        const peaky = B.far === 'peaks';
        const h = sz * (peaky ? 1.7 + rnd() * 1.1 : 0.7 + rnd() * 0.9) * hMul;
        const g = new THREE.ConeGeometry(sz * (peaky ? 0.95 : 1.4), h, peaky ? 5 + Math.floor(rnd() * 3) : 7, peaky ? 3 : 2);
        const pos = g.attributes.position;                  // Ecken leicht verschieben → zerklüftete Gipfel
        for (let q = 0; q < pos.count; q++) { const f = 1 + (hash(q * 13 + i) - 0.5) * (peaky ? 0.38 : 0.2); pos.setX(q, pos.getX(q) * f); pos.setZ(q, pos.getZ(q) * f); if (pos.getY(q) < h / 2 - 0.1) pos.setY(q, pos.getY(q) + (hash(q * 7 + i) - 0.5) * h * 0.12); }
        m.makeRotationY(rnd() * 6); m.setPosition(x, base + h / 2, z);
        const snowLine = base + h * (B.id === 'snow' ? 0.45 : B.id === 'mountain' ? 0.62 : 0.8);
        gb.add(g, m, (k, tri) => {
          const y = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
          const peakCol = peaky && y > snowLine ? 0xf4f7fb : y > base + h * 0.5 ? B.ground.high : y > base + h * 0.25 ? B.ground.steep : B.ground.mid;
          return mix(peakCol, tint + jitter(k));
        });
        g.dispose();
      } else if (B.far === 'mesas') {
        const h = sz * (0.6 + rnd() * 0.7) * hMul;
        const g = new THREE.CylinderGeometry(sz * 0.8, sz * 1.15, h, 7, 2);
        m.makeRotationY(rnd() * 6); m.setPosition(x, base + h / 2, z);
        gb.add(g, m, (k, tri) => mix(((tri[0][1] + tri[1][1] + tri[2][1]) / 3 > base + h * 0.7 ? B.ground.high : k % 3 ? B.ground.steep : B.ground.mid), tint + jitter(k)));
        g.dispose();
      } else {                                              // schwebende Inseln mit Gipfel
        const h = sz * (0.9 + rnd() * 0.8) * hMul;
        const g = new THREE.ConeGeometry(sz * 0.8, h, 7, 2); g.rotateX(Math.PI);
        const y = base + 25 + rnd() * 45;
        m.makeRotationY(rnd() * 6); m.setPosition(x, y + h / 2, z);
        gb.add(g, m, (k, tri) => mix(((tri[0][1] + tri[1][1] + tri[2][1]) / 3 > y + h * 0.35 ? B.ground.mid : B.ground.steep), tint + jitter(k)));
        g.dispose();
        const g2 = new THREE.ConeGeometry(sz * 0.7, sz * 1.6, 6, 1); const m2 = new THREE.Matrix4(); m2.setPosition(x, base + sz * 0.8, z);
        gb.add(g2, m2, (k) => mix(B.ground.high, tint + jitter(k))); g2.dispose();
      }
    }
  }
  const mesh = new THREE.Mesh(gb.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'far';
  return mesh;
}
