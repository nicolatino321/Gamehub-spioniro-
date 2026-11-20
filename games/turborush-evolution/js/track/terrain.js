/**
 * terrain.js – Low-Poly-Gelände passend zur Strecke (rein, ohne THREE).
 *
 * Aufbau in fünf Schritten:
 *  1. Natürliche Form: verzerrtes fBm mit wenigen Oktaven und kleiner
 *     Verstärkung (jede Oktave trägt weniger Steigung bei als die vorige),
 *     breite Bergmassive aus einer sehr tieffrequenten Maske, weiche
 *     Terrassen im Canyon, Randgebirge, Hügel über Tunneln, Flusstäler.
 *  2. Harte Steigungsgrenze: Lipschitz-Hülle (Chamfer-Distanz) von unten und
 *     oben. Einzelne zu hohe Punkte werden zu Kegeln mit maximaler Steigung
 *     abgetragen – Nadeln und Sprünge zwischen Nachbarpunkten sind danach
 *     mathematisch ausgeschlossen.
 *  3. Strecke als Randbedingung: Unter der Fahrbahn liegt das Gelände knapp
 *     unter der Fläche. Von dort wachsen eine obere Hülle (Einschnitt, max.
 *     Böschung CUT) und eine untere Hülle (Damm, max. Böschung FILL). Unter
 *     Brücken gilt nur eine Obergrenze, über Tunneln nur eine Untergrenze
 *     (der Berg liegt immer über der Röhre). Weil alle Hüllen stetig sind,
 *     entstehen keine Kanten, wo zwei Streckenteile „um denselben Punkt
 *     streiten“ – die Ursache der alten Spitzen.
 *  4. Leichte Glättung abseits der Fahrbahn, danach erneut in die Hüllen geklemmt.
 *  5. Facetten: Abseits der Strecke werden je 3×3 Zellen zu zwei großen
 *     Dreiecken zusammengefasst (exakt koplanar → keine Risse, wenige Polygone).
 *
 * Tunnelportale: Ein Höhenfeld kann keinen Überhang darstellen. Die Zellen im
 * Portalbereich werden deshalb nicht gezeichnet (`hidden`); das Portalbauwerk
 * (world.js) deckt die Öffnung ab.
 */
import { namespaced, makeNoise2D, fbm, clamp, smoothstep, lerp, wrapS } from '../core/util.js';
import { FLAG } from './trackModel.js';

/** Steigungsgrenzen (tan α): Einschnitt, Damm. Die natürliche steht im Biom. */
export const SLOPE_CUT = 0.85;
export const SLOPE_FILL = 0.75;
/**
 * Fahrbahnnahe Zellen bis zu diesem Kantenabstand liegen fest unter der Fläche
 * (Bankett). Mindestens eine Rasterzelle breit, sonst spannt in Einschnitten ein
 * Geländedreieck über die Fahrbahnkante.
 */
export const fixBand = cs => Math.max(1.2, cs * 0.8 + 0.6);
/** Abstand Tunneldecke ↔ Geländeoberfläche (Röhre: Wand 3,3 m + Gewölbe 3,4 m). */
export const TUNNEL_COVER = 8.2;
/** Länge des Portalbauwerks in die Röhre hinein bzw. davor. */
export const PORTAL_IN = 9, PORTAL_OUT = 3;
/** Flankensteigung des Bergs über einem Tunnel (steil, damit das Portal frei bleibt). */
const TUNNEL_FLANK = 1.3;
/**
 * Facetten in drei Stufen (verschachtelt, rissfrei): Großzellen COARSE×COARSE ab FAR_E
 * neben der Strecke, darin Mittelzellen MID×MID ab fixBand+1,5 m, feine Zellen nur direkt
 * an der Fahrbahn. Große Flächen lassen Berge groß wirken (kleine wirken wie Geröll).
 */
const COARSE = 6, MID = 2;
/** Seitlicher Überstand des Portalbauwerks über die Fahrbahnkante (deckt verdeckte Zellen ab). */
export const hoodOut = cs => fixBand(cs) + 2 + cs * 1.5;
/** Länge des Portalbauwerks hinter der Röhrenöffnung (bis über den verdeckten Übergang). */
export const hoodBack = cs => PORTAL_IN + cs * 2 + 2;
const FAR_E = 16;

export function buildTerrain(track, quality = 'high') {
  const bio = track.biome;
  const G = bio.ground;
  const n = track.n;
  const noiseA = makeNoise2D(namespaced(track.seed, 'evo-terrain'));
  const noiseB = makeNoise2D(namespaced(track.seed, 'evo-terrain-2'));
  const noiseC = makeNoise2D(namespaced(track.seed, 'evo-terrain-3'));

  // ── Ausdehnung ──
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const M = 380;
  minX -= M; maxX += M; minZ -= M; maxZ += M;
  const cs = quality === 'low' ? 7.5 : quality === 'medium' ? 5.5 : 4;
  // Rasterbreite als Vielfaches der Facettengröße (+1) → saubere Grobzellen bis zum Rand
  const cellsX = Math.ceil((maxX - minX) / cs / COARSE) * COARSE, cellsZ = Math.ceil((maxZ - minZ) / cs / COARSE) * COARSE;
  const nx = cellsX + 1, nz = cellsZ + 1;
  maxX = minX + cellsX * cs; maxZ = minZ + cellsZ * cs;
  const N = nx * nz;
  const FIX_BAND = fixBand(cs);

  let roadMin = Infinity, roadMax = -Infinity;
  for (let i = 0; i < n; i++) { roadMin = Math.min(roadMin, track.h[i]); roadMax = Math.max(roadMax, track.h[i]); }
  const roadMid = (roadMin + roadMax) / 2;

  // ── Stempel: breite Berge über Tunneln, Flusstäler unter Talbrücken ──
  const stamps = [];
  for (const tn of track.features.tunnels) {
    const len = tn.s1 - tn.s0;
    let top = -Infinity;
    for (let s = tn.s0; s <= tn.s1; s += 4) top = Math.max(top, track.height(s));
    const mid = track.frameAt(tn.s0 + len / 2);
    stamps.push({ kind: 'hill', x: mid.x, z: mid.z, sigma: Math.max(70, len * 0.62), top: top + TUNNEL_COVER + 10 });
  }
  for (const b of track.features.bridges) {
    if (b.overpass) continue;
    const len = b.s1 - b.s0;
    const mid = track.frameAt(b.s0 + len / 2);
    stamps.push({ kind: 'valley', x: mid.x, z: mid.z, tx: mid.tx, tz: mid.tz, sigma: Math.max(16, len * 0.3), along: 260, depth: -5 });
  }

  const terrace = G.terrace || 0;
  /** Natürliche Höhe (vor Steigungsgrenze und Strecke). */
  /** e: Abstand zur nächsten Fahrbahnkante (für das Tal: Hänge steigen von der Strecke weg an). */
  function natural(x, z, e = 999) {
    // Verzerrung: organische statt gitterförmiger Formen
    const wx = x + 58 * noiseB(x / 430, z / 430), wz = z + 58 * noiseB(x / 430 + 17.3, z / 430 - 9.1);
    let h = G.base + G.amp * fbm(noiseA, wx * G.scale, wz * G.scale, 4, 2.0, 0.42);
    // Bergmassive: breite Maske, oben facettiert statt spitz
    // Maske sättigt kaum (hi weit oben) → Gipfel statt Plateaus; Potenz macht die Füße breit
    const m = fbm(noiseC, wx / G.mtnScale, wz / G.mtnScale, 3, 2.0, 0.45) * 0.5 + 0.5;
    const mm = clamp((m - G.mtnLo) / (G.mtnHi - G.mtnLo), 0, 1);
    if (mm > 0) h += G.mtn * Math.pow(mm, 1.35) * (0.85 + 0.15 * noiseA(wx / 140 + 40, wz / 140 - 40));
    if (terrace) {
      // weiche Terrassen: flache Stufen, Steilstufe auf 30 % der Höhe
      const q = h / terrace, k = Math.floor(q);
      h = lerp(h, (k + smoothstep(0.35, 0.65, q - k)) * terrace, 0.8);
    }
    // Tal: die Strecke liegt im Talgrund, beidseits steigen die Hänge an (Reichweite < Suchradius 60 m)
    if (G.valley) h += G.valley * smoothstep(6, 55, e) * (0.8 + 0.2 * noiseB(x / 150 + 3.3, z / 150 - 7.7));
    for (const s of stamps) {
      const dx = x - s.x, dz = z - s.z;
      if (s.kind === 'hill') {
        const w = Math.exp(-(dx * dx + dz * dz) / (2 * s.sigma * s.sigma));
        if (w > 0.002) h = Math.max(h, lerp(h, s.top, Math.min(1, w * 1.2)));
      } else {
        const across = dx * s.tx + dz * s.tz, along = -dx * s.tz + dz * s.tx;
        const w = Math.exp(-(across * across) / (2 * s.sigma * s.sigma)) * Math.exp(-(along * along) / (2 * s.along * s.along));
        if (w > 0.002) h = lerp(h, Math.min(h, s.depth), w);
      }
    }
    // Randgebirge: der Kartenrand liegt immer hinter einem Bergkamm
    const edge = Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
    const r = 1 - smoothstep(20, 170, edge);
    if (r > 0) {
      // Kamm mit Gipfeln und Sätteln (keine Platte)
      const ridge = 0.5 + 0.5 * Math.max(-0.6, noiseC(x / 95 + 7.7, z / 95 - 3.1) + 0.5 * noiseB(x / 45, z / 45));
      h = Math.max(h, lerp(h, G.base + G.rim * (0.45 + 0.65 * ridge), r));
    }
    return h;
  }

  // ── Streckenknoten im Raster ──
  const CELL = 30;
  const grid = new Map();
  const key = (a, b) => a * 92821 + b;
  for (let i = 0; i < n; i++) {
    const k = key(Math.floor(track.px[i] / CELL), Math.floor(track.pz[i] / CELL));
    let arr = grid.get(k); if (!arr) grid.set(k, arr = []); arr.push(i);
  }
  // Portalbauwerke je Knoten: davor/darin liegt das Gelände auf Fahrbahnhöhe (portal),
  // am hinteren Ende wird der Übergang zum Tunnelberg nicht gezeichnet (back)
  const portal = new Uint8Array(n), back = new Uint8Array(n);
  const mark = (arr, a, b) => { for (let s = a; s <= b; s += track.ds * 0.5) arr[Math.round(wrapS(s, track.L) / track.ds) % n] = 1; };
  const bb = cs + 1;
  for (const tn of track.features.tunnels) {
    mark(portal, tn.s0 - PORTAL_OUT, tn.s0 + PORTAL_IN); mark(portal, tn.s1 - PORTAL_IN, tn.s1 + PORTAL_OUT);
    mark(back, tn.s0 + PORTAL_IN - bb, tn.s0 + PORTAL_IN + bb); mark(back, tn.s1 - PORTAL_IN - bb, tn.s1 - PORTAL_IN + bb);
  }
  const jumpBase = new Float32Array(n);
  {
    const w = Math.ceil(cs / track.ds) + 2;
    for (let i = 0; i < n; i++) {
      if (!(track.flags[i] & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING))) continue;
      let m = track.h[i];
      for (let q = -w; q <= w; q++) m = Math.min(m, track.h[(i + q + n) % n]);
      jumpBase[i] = m;
    }
  }

  // Abkürzungsbahnen: ebene Fläche (Halbbreite SC_HALF) direkt an der Bahn, Höhe aus der Fahrbahn
  const SC_HALF = 7;
  const scPaths = track.features.shortcuts.map(sc => {
    const P = sc.path, len = wrapS(sc.s1 - sc.s0, track.L);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    // Höhe: linear zwischen Ein- und Ausfahrt (die Fahrbahn ist dort fast eben, profile.js)
    const lc = {}, sf = {};
    const hAt = p => { track.locate(p.x, p.z, -1, lc); return track.surface(lc, sf, 0).y; };
    const h0 = hAt(P[0]), h1 = hAt(P[P.length - 1]);
    const hs = P.map((_, k) => h0 + (h1 - h0) * k / (P.length - 1));
    void len;
    return { P, hs, minX: minX - 40, maxX: maxX + 40, minZ: minZ - 40, maxZ: maxZ + 40 };
  });
  function pathNear(x, z, out) {
    out.d = Infinity; out.h = 0;
    for (const sp of scPaths) {
      if (x < sp.minX || x > sp.maxX || z < sp.minZ || z > sp.maxZ) continue;
      const P = sp.P;
      for (let k = 0; k < P.length - 1; k++) {
        const ax = P[k].x, az = P[k].z, bx = P[k + 1].x - ax, bz = P[k + 1].z - az;
        const l2 = bx * bx + bz * bz || 1;
        let t = ((x - ax) * bx + (z - az) * bz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - ax - bx * t, dz = z - az - bz * t, d = Math.sqrt(dx * dx + dz * dz);
        if (d < out.d) { out.d = d; out.h = sp.hs[k] + (sp.hs[k + 1] - sp.hs[k]) * t; }
      }
    }
    return out;
  }
  const _pn = {};

  /** Streckenbezug eines Punkts: Fahrbahn (fest), Brücke (Obergrenze), Tunnel (Untergrenze), Portal (verdeckt). */
  function nearest(x, z, out) {
    out.e = Infinity; out.eAny = Infinity; out.eReal = Infinity; out.y = 0; out.bridgeU = Infinity; out.tunnelL = -Infinity; out.hide = false;
    out.cutZone = false; out.open = false; out.openNear = false;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let gx = cx - 2; gx <= cx + 2; gx++) for (let gz = cz - 2; gz <= cz + 2; gz++) {
      const arr = grid.get(key(gx, gz)); if (!arr) continue;
      for (const j of arr) {
        const dx = x - track.px[j], dz = z - track.pz[j];
        const along = dx * track.tx[j] + dz * track.tz[j];
        const d = dx * track.rx[j] + dz * track.rz[j];
        // Außen in engen Kurven liegen die Knoten weiter auseinander → Toleranz wächst mit |d·κ|
        if (Math.abs(along) > track.ds * (0.75 + Math.abs(d * track.kappa[j]))) continue;
        const L = track.halfW[j] + track.shL[j], R = track.halfW[j] + track.shR[j];
        const e = d > 0 ? d - R : -d - L;
        // Abkürzungsflächen kommen exakt aus der Bahn (pathNear); die Knotenbreite cutL/cutR
        // ist tief in Kurven unscharf zugeordnet und dient nur Physik/Kamera als Grobmaß
        const cut = 0;
        const open = !!(d > 0 ? track.openR[j] : track.openL[j]);
        const eR = e > 0 && cut > 0 ? e - cut : e;
        if (e < out.eReal) out.eReal = e;
        if (eR < out.eAny) out.eAny = eR;
        if (open && e > -1 && e < 26) out.openNear = true;
        if (eR > 6) continue;
        const f = track.flags[j];
        const yEdge = track.h[j] + track.tanBank[j] * clamp(d, -L, R);
        if (f & FLAG.TUNNEL) {
          // Berg erst hinter dem Portalbauwerk – davor deckt das Bauwerk die Röhre ab
          if (e < 2.5 && !portal[j]) out.tunnelL = Math.max(out.tunnelL, yEdge + TUNNEL_COVER);
          if (back[j] && e < FIX_BAND + 1) out.hide = true;
          // Im Portalbauwerk zählt die Röhre als Fahrbahn: Gelände bleibt darunter
          if (!portal[j]) continue;
        }
        if (f & (FLAG.BRIDGE | FLAG.CROSS_UP)) {
          if (e < 3) out.bridgeU = Math.min(out.bridgeU, yEdge - 3.4);
          continue;
        }
        if (eR < out.e) {
          out.e = eR;
          out.cutZone = e > 0 && cut > 0;
          out.open = open;
          // Auf der tiefen Seite einer Querneigung setzt das Bankett die Neigung fort
          // (sonst entsteht am Rand eine Mulde, über die ein Geländedreieck hinwegragt).
          const bankY = Math.min(track.tanBank[j] * clamp(d, -L, R), track.tanBank[j] * d);
          // Schanzen sind Bauwerke: daneben liegt das Gelände auf dem tiefsten Punkt der Umgebung
          // Höhe an der tatsächlichen Bogenlänge (nicht am Knoten: bei Steigung bis 0,3 m Unterschied)
          const hs = track.height(j * track.ds + along / Math.max(0.5, 1 + track.kappa[j] * d));
          out.y = (f & (FLAG.RAMP | FLAG.PIT | FLAG.LANDING) ? Math.min(jumpBase[j], hs) : hs) + bankY;
          out.bank = Math.abs(track.tanBank[j]);
        }
      }
    }
    // Abkürzungsbahn: wie eine Fahrbahn der Halbbreite SC_HALF (eben, bündig)
    out.pathD = Infinity;
    if (scPaths.length) {
      pathNear(x, z, _pn);
      out.pathD = _pn.d;
      if (_pn.d < SC_HALF + 26) out.openNear = true;
      const eP = _pn.d - SC_HALF;
      if (eP < out.eAny) out.eAny = eP;
      if (eP < out.e && eP <= 6) { out.e = Math.min(eP, 0); out.cutZone = true; out.open = true; out.y = _pn.h + (eP > 0 ? -0.04 * eP : 0); out.bank = 0; }
    }
    return out;
  }

  // ── 1. natürliche Höhen + Randbedingungen ──
  const nat = new Float32Array(N);
  const U = new Float32Array(N).fill(Infinity);   // Obergrenze (Einschnitt/Brücke)
  const Lo = new Float32Array(N).fill(-Infinity); // Untergrenze (Damm)
  const TL = new Float32Array(N).fill(-Infinity); // Untergrenze Tunnelberg (hat Vorrang)
  const fixed = new Uint8Array(N);
  const hidden = new Uint8Array(N);
  const roadE = new Float32Array(N);
  const colorE = new Float32Array(N);              // echter Abstand zur Fahrbahnkante (Farben)
  const openNear = new Uint8Array(N);              // offene Auslaufzone / Abkürzung (keine Objekte)
  // Abgefahrener Boden auf Abkürzungen: halb sichtbarer Erdton, läuft aus dem Seitenstreifen heraus
  const wear = scPaths.length ? new Float32Array(N) : null;
  const tmp = {};
  for (let iz = 0; iz < nz; iz++) {
    const z = minZ + iz * cs;
    for (let ix = 0; ix < nx; ix++) {
      const x = minX + ix * cs, k = iz * nx + ix;
      nearest(x, z, tmp);
      roadE[k] = Math.min(tmp.eAny, 999);
      colorE[k] = Math.min(tmp.eReal, 999);
      if (wear && tmp.pathD < 14) wear[k] = 0.5 * (1 - smoothstep(2.5, 12, tmp.pathD));
      if (tmp.openNear) openNear[k] = 1;
      if (tmp.hide) hidden[k] = 1;
      if (tmp.e <= FIX_BAND) {
        // Unter der Fahrbahn: Abstand wächst mit Rasterweite und Querneigung, weil die
        // Fahrfläche in überhöhten Kurven über eine Zelle hinweg nicht eben ist.
        // Daneben ein leicht fallendes Bankett (Entwässerung), nie über der Fahrbahnkante.
        // Offene Seiten und Abkürzungen: bündig, damit man ohne Stufe hinüberfährt.
        const y = tmp.e <= 0
          ? (tmp.cutZone ? tmp.y - 0.06 : tmp.y - (0.35 + cs * 0.04 + tmp.bank * cs * 0.12))
          : tmp.open ? tmp.y - 0.06 - 0.04 * tmp.e : tmp.y - 0.3 - 0.06 * tmp.e;
        U[k] = y; Lo[k] = y; fixed[k] = 1;
      }
      // Unter der Brücke Platz schaffen – aber nie unter der Zufahrt (sonst Höhle am Brückenkopf)
      if (tmp.bridgeU < Infinity && !fixed[k]) U[k] = Math.min(U[k], tmp.bridgeU);
      if (tmp.tunnelL > -Infinity) TL[k] = tmp.tunnelL;
    }
  }
  // Natürliche Höhe mit Tal-Anstieg; der Abstand zur Strecke wird vorher geglättet
  // (er springt sonst zwischen Nachbarpunkten → einzelne Spitzen im Hang)
  {
    let eb = Float32Array.from(roadE, v => Math.min(v, 90));
    const tmpE = new Float32Array(N);
    for (let pass = 0; pass < 3; pass++) {
      tmpE.set(eb);
      for (let iz = 1; iz < nz - 1; iz++) for (let ix = 1; ix < nx - 1; ix++) {
        const k = iz * nx + ix;
        eb[k] = (tmpE[k] * 2 + tmpE[k - 1] + tmpE[k + 1] + tmpE[k - nx] + tmpE[k + nx]) / 6;
      }
    }
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const k = iz * nx + ix;
      nat[k] = natural(minX + ix * cs, minZ + iz * cs, eb[k]);
    }
  }

  // ── 2./3. Hüllen per Chamfer-Distanz (8 Nachbarn, zwei Durchläufe je Richtung) ──
  const D1 = cs, D2 = cs * Math.SQRT2;
  /** mode +1: f = min(f, f_nb + s·d) (Obergrenze), −1: f = max(f, f_nb − s·d) (Untergrenze). */
  function chamfer(f, s, mode, rounds = 2) {
    const a = s * D1, b = s * D2;
    for (let r = 0; r < rounds; r++) {
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
        const k = iz * nx + ix;
        let v = f[k];
        if (mode > 0) {
          if (ix > 0) v = Math.min(v, f[k - 1] + a);
          if (iz > 0) {
            v = Math.min(v, f[k - nx] + a);
            if (ix > 0) v = Math.min(v, f[k - nx - 1] + b);
            if (ix < nx - 1) v = Math.min(v, f[k - nx + 1] + b);
          }
        } else {
          if (ix > 0) v = Math.max(v, f[k - 1] - a);
          if (iz > 0) {
            v = Math.max(v, f[k - nx] - a);
            if (ix > 0) v = Math.max(v, f[k - nx - 1] - b);
            if (ix < nx - 1) v = Math.max(v, f[k - nx + 1] - b);
          }
        }
        f[k] = v;
      }
      for (let iz = nz - 1; iz >= 0; iz--) for (let ix = nx - 1; ix >= 0; ix--) {
        const k = iz * nx + ix;
        let v = f[k];
        if (mode > 0) {
          if (ix < nx - 1) v = Math.min(v, f[k + 1] + a);
          if (iz < nz - 1) {
            v = Math.min(v, f[k + nx] + a);
            if (ix < nx - 1) v = Math.min(v, f[k + nx + 1] + b);
            if (ix > 0) v = Math.min(v, f[k + nx - 1] + b);
          }
        } else {
          if (ix < nx - 1) v = Math.max(v, f[k + 1] - a);
          if (iz < nz - 1) {
            v = Math.max(v, f[k + nx] - a);
            if (ix < nx - 1) v = Math.max(v, f[k + nx + 1] - b);
            if (ix > 0) v = Math.max(v, f[k + nx - 1] - b);
          }
        }
        f[k] = v;
      }
    }
    return f;
  }
  const sNat = G.slope || 1.1;
  // Inf-Faltung: größte s-Lipschitz-Funktion unter `nat` → Spitzen werden zu Kegeln
  // mit Steigung ≤ s abgetragen, enge Senken weiten sich ebenso auf.
  chamfer(nat, sNat, +1, 1);
  chamfer(U, SLOPE_CUT, +1, 1);
  chamfer(Lo, SLOPE_FILL, -1, 1);
  chamfer(TL, TUNNEL_FLANK, -1, 1);

  const heights = new Float32Array(N);
  const clampAt = (k, h) => {
    h = Math.min(Math.max(h, Lo[k]), U[k]);
    // Tunnelberg hat Vorrang vor Einschnitten – nie aber vor der Fahrbahn selbst
    if (h < TL[k] && !fixed[k]) h = TL[k];
    return h;
  };
  for (let k = 0; k < N; k++) heights[k] = clampAt(k, nat[k]);

  // ── 4. Glätten abseits der Fahrbahn (Böschungskanten weicher), erneut klemmen ──
  {
    const tmpH = new Float32Array(N);
    for (let pass = 0; pass < 2; pass++) {
      tmpH.set(heights);
      for (let iz = 1; iz < nz - 1; iz++) for (let ix = 1; ix < nx - 1; ix++) {
        const k = iz * nx + ix;
        if (fixed[k]) continue;
        const s = 4 * tmpH[k] + 2 * (tmpH[k - 1] + tmpH[k + 1] + tmpH[k - nx] + tmpH[k + nx])
          + tmpH[k - nx - 1] + tmpH[k - nx + 1] + tmpH[k + nx - 1] + tmpH[k + nx + 1];
        heights[k] = clampAt(k, s / 16);
      }
    }
  }

  // ── 5. Facetten: Groß- und Mittelzellen (Höhen exakt koplanar → keine Risse) ──
  const MID_E = FIX_BAND + 1.5, BIG_E = Math.max(FAR_E, MID_E + 6);
  // Randpunkte einer Facette dürfen nur wenig von der Kantenlinie abweichen – sonst entsteht
  // zum feiner aufgelösten Nachbarn eine Stufe (z. B. an Flusstälern unter Talbrücken).
  const maxDev = cs * 0.45;
  const cellOk = (i0, j0, F, minE) => {
    for (let j = 0; j <= F; j++) for (let i = 0; i <= F; i++) {
      const k = (j0 + j) * nx + i0 + i;
      if (roadE[k] < minE || hidden[k]) return 0;
    }
    const a = heights[j0 * nx + i0], b = heights[j0 * nx + i0 + F];
    const c = heights[(j0 + F) * nx + i0], d = heights[(j0 + F) * nx + i0 + F];
    for (let q = 1; q < F; q++) {
      const u = q / F;
      if (Math.abs(heights[j0 * nx + i0 + q] - (a + (b - a) * u)) > maxDev) return 0;
      if (Math.abs(heights[(j0 + F) * nx + i0 + q] - (c + (d - c) * u)) > maxDev) return 0;
      if (Math.abs(heights[(j0 + q) * nx + i0] - (a + (c - a) * u)) > maxDev) return 0;
      if (Math.abs(heights[(j0 + q) * nx + i0 + F] - (b + (d - b) * u)) > maxDev) return 0;
    }
    return 1;
  };
  const flatten = (i0, j0, F) => {
    const a = heights[j0 * nx + i0], b = heights[j0 * nx + i0 + F];
    const c = heights[(j0 + F) * nx + i0], d = heights[(j0 + F) * nx + i0 + F];
    for (let j = 0; j <= F; j++) for (let i = 0; i <= F; i++) {
      if ((i === 0 || i === F) && (j === 0 || j === F)) continue;
      const u = i / F, v = j / F;
      heights[(j0 + j) * nx + i0 + i] = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    }
  };
  const nCx = cellsX / COARSE, nCz = cellsZ / COARSE;
  const coarse = new Uint8Array(nCx * nCz);
  const nMx = cellsX / MID, nMz = cellsZ / MID;
  const mid = new Uint8Array(nMx * nMz);
  for (let cz = 0; cz < nCz; cz++) for (let cx = 0; cx < nCx; cx++) {
    coarse[cz * nCx + cx] = cellOk(cx * COARSE, cz * COARSE, COARSE, BIG_E);
  }
  // erst die großen Zellen, dann die mittleren (nur außerhalb großer Zellen)
  for (let cz = 0; cz < nCz; cz++) for (let cx = 0; cx < nCx; cx++) if (coarse[cz * nCx + cx]) flatten(cx * COARSE, cz * COARSE, COARSE);
  for (let mz = 0; mz < nMz; mz++) for (let mx = 0; mx < nMx; mx++) {
    if (coarse[Math.floor(mz * MID / COARSE) * nCx + Math.floor(mx * MID / COARSE)]) continue;
    if (cellOk(mx * MID, mz * MID, MID, MID_E)) { mid[mz * nMx + mx] = 1; flatten(mx * MID, mz * MID, MID); }
  }

  /** Höhe auf der gezeichneten Fläche (Dreiecke mit Diagonale (ix+1,iz)–(ix,iz+1)). */
  function heightAt(x, z) {
    const fx = clamp((x - minX) / cs, 0, nx - 1.0001), fz = clamp((z - minZ) / cs, 0, nz - 1.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
    const k = iz * nx + ix;
    const a = heights[k], b = heights[k + 1], c = heights[k + nx], d = heights[k + nx + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  function edgeDistAt(x, z) {
    const ix = clamp(Math.round((x - minX) / cs), 0, nx - 1), iz = clamp(Math.round((z - minZ) / cs), 0, nz - 1);
    return roadE[iz * nx + ix];
  }
  /** true in offenen Auslaufzonen/Abkürzungen (dort stehen keine Objekte, durch die man führe). */
  function openAt(x, z) {
    const ix = clamp(Math.round((x - minX) / cs), 0, nx - 1), iz = clamp(Math.round((z - minZ) / cs), 0, nz - 1);
    return !!openNear[iz * nx + ix];
  }
  /** true, wenn die Geländezelle unter (x,z) nicht gezeichnet wird (Portalbereich). */
  function hiddenAt(x, z) {
    const ix = clamp(Math.floor((x - minX) / cs), 0, nx - 2), iz = clamp(Math.floor((z - minZ) / cs), 0, nz - 2);
    const k = iz * nx + ix;
    return !!(hidden[k] | hidden[k + 1] | hidden[k + nx] | hidden[k + nx + 1]);
  }

  // ── Flächenfarbe (Low-Poly: eine Farbe je Dreieck) ──
  const T = bio.terrain;
  const c3 = hex => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
  const pal = {
    low: c3(T.low), mid: c3(T.mid), high: c3(T.high), rock: c3(T.rock), rockDark: c3(T.rockDark),
    peak: c3(T.peak), shore: c3(T.shore), under: c3(T.under), sh: c3(bio.shoulder.color),
    dirt: c3(bio.id === 'canyon' ? 0xc28d5a : bio.id === 'snow' ? 0xb7ad9b : 0x9c8658),
    strata: T.strata ? T.strata.map(c3) : null,
  };
  const mixc = (o, b, t) => { o[0] += (b[0] - o[0]) * t; o[1] += (b[1] - o[1]) * t; o[2] += (b[2] - o[2]) * t; return o; };
  const snowLine = roadMid + (bio.snowLine ?? 999);
  // Baumgrenze (Hochgebirge): darüber Geröll und Fels statt Wiese, keine Bäume
  const treeLine = roadMid + (bio.treeLine ?? 999);
  const rockS = T.rockSlope || [0.5, 0.85];
  /**
   * Farbe eines Dreiecks aus Mittelpunkt, Höhe, Normalen-y und Kantenabstand.
   * Schreibt in `out` (3 Werte 0..1).
   */
  function faceColor(x, z, h, ny, e, out, wr = 0) {
    const slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / Math.max(0.05, ny);
    const rel = (h - roadMid) / 34;
    const n1 = noiseB(x * 0.011, z * 0.011);
    out[0] = pal.low[0]; out[1] = pal.low[1]; out[2] = pal.low[2];
    mixc(out, pal.mid, clamp(0.45 + rel * 0.9 + n1 * 0.45, 0, 1));
    mixc(out, pal.high, smoothstep(0.55, 1.3, rel + n1 * 0.2));
    if (pal.strata) {
      // Canyon: waagrechte Gesteinsschichten
      const band = Math.floor((h + n1 * 2.2) / 3.4);
      const sc = pal.strata[((band % pal.strata.length) + pal.strata.length) % pal.strata.length];
      mixc(out, sc, smoothstep(0.3, 0.75, slope) * 0.8);
    }
    // Straßenböschungen (Einschnitt/Damm bis ~40 m neben der Fahrbahn) sind begrünt –
    // Fels nur an natürlichen Hängen, sonst wirken die Böschungen wie graue Narben.
    if (T.valleyRock) {
      // Tal-Look: unten an der Strecke Felswände, grün erst weiter oben und dahinter
      const low = 1 - smoothstep(roadMid + 10, roadMid + 28, h + n1 * 5);
      const near = 1 - smoothstep(30, 70, e);
      mixc(out, slope > 0.9 ? pal.rockDark : pal.rock, smoothstep(0.16, 0.34, slope) * Math.max(low, near * 0.92));
      mixc(out, pal.rock, smoothstep(0.85, 1.1, slope) * 0.8);
    } else {
      const made = 1 - smoothstep(16, 42, e);
      mixc(out, pal.high, smoothstep(0.3, 0.8, slope) * made * 0.6);
      // Über der Baumgrenze Geröll/Fels, an steilen natürlichen Flanken Fels
      if (h > treeLine - 6) mixc(out, pal.rock, smoothstep(treeLine - 6, treeLine + 6, h + n1 * 4) * 0.85 * (1 - made * 0.7));
      mixc(out, slope > 0.95 ? pal.rockDark : pal.rock, smoothstep(rockS[0], rockS[1], slope) * (1 - made * 0.85));
    }
    // Schnee auf Gipfeln (nicht an Felswänden), klare Schneegrenze
    if (h > snowLine - 4) mixc(out, pal.peak, smoothstep(snowLine - 4, snowLine + 2, h + n1 * 3) * (1 - smoothstep(0.85, 1.15, slope)));
    // Ufer / unter Wasser
    // (kein Sandstreifen am Ufer: sah mit den eckigen Facetten unschön aus)
    if (h < 0) mixc(out, pal.under, clamp(-h / 3, 0, 1));
    // Bankett neben der Fahrbahn
    // Bankett direkt neben der Fahrbahn in Seitenstreifenfarbe (nahtloser Übergang)
    if (e < 9) mixc(out, pal.sh, 1 - smoothstep(1.5, 9, e));
    // Abkürzung: abgefahrener Boden, nur angedeutet (Flecken über Rauschen)
    if (wr > 0) mixc(out, pal.dirt, clamp(wr * (0.75 + 0.5 * n1), 0, 0.6));
    // Facettenrauschen: jede Fläche minimal anders hell
    const j = 0.965 + 0.07 * fract(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
    out[0] *= j; out[1] *= j; out[2] *= j;
    return out;
  }

  // ── Objekte verteilen (gejittertes Raster) ──
  const props = [];
  const P = bio.props;
  const pr = namespaced(track.seed, 'evo-props');
  const treeKinds = Object.entries(P.trees);
  const pickTree = r => { let a = 0; for (const [k, w] of treeKinds) { a += w; if (r <= a) return k; } return treeKinds[0][0]; };
  const step = quality === 'low' ? 15 : quality === 'medium' ? 11.5 : 9;
  for (let z = minZ + 12; z < maxZ - 12; z += step) {
    for (let x = minX + 12; x < maxX - 12; x += step) {
      const px = x + (pr() - 0.5) * step * 0.9, pz = z + (pr() - 0.5) * step * 0.9;
      const r = pr(), r2 = pr(), r3 = pr(), r4 = pr();
      const e = edgeDistAt(px, pz);
      if (e < 6 || hiddenAt(px, pz) || openAt(px, pz)) continue;
      const h = heightAt(px, pz);
      if (h < 1.0) continue;
      // Hinter dem Nebel lohnt sich nichts: weit weg ausdünnen
      const keep = e < 120 ? 1 : e < 230 ? 0.55 : 0.22;
      if (r4 > keep) continue;
      const sl = Math.abs(heightAt(px + 2, pz) - heightAt(px - 2, pz)) + Math.abs(heightAt(px, pz + 2) - heightAt(px, pz - 2));
      const forest = fbm(noiseB, px * 0.006, pz * 0.006, 2);
      const near = e < 22 ? 0.35 : 1;
      const aboveTrees = h > treeLine + (r3 - 0.5) * 6;
      if (r < (0.14 + Math.max(0, forest) * 0.8) * P.treeDensity * near && sl < 2.4 && !aboveTrees) {
        props.push({ kind: pickTree(r2), x: px, y: h, z: pz, s: 0.75 + r3 * 0.6, r: r2 * Math.PI * 2, c: r3 });
      } else if (r > 1 - 0.055 * P.rocks) {
        props.push({ kind: r2 < 0.5 ? 'rock' : 'rock2', x: px, y: h - 0.35, z: pz, s: 0.6 + r3 * 2.0, r: r2 * Math.PI * 2, c: r3 });
      } else if (r > 0.97 - 0.05 * P.rocks && sl < 2.4) {
        props.push({ kind: bio.id === 'snow' ? 'iceblock' : bio.id === 'canyon' ? 'shrub' : 'bush', x: px, y: h, z: pz, s: 0.6 + r3 * 0.7, r: r2 * Math.PI * 2, c: r3 });
      }
    }
  }
  // Besondere Objekte abseits der Strecke auf ebenem Grund
  const specials = [];
  for (let k = 0; k < 80 && specials.length < 7; k++) {
    const x = minX + 60 + pr() * (maxX - minX - 120), z = minZ + 60 + pr() * (maxZ - minZ - 120);
    const kind = P.extra[Math.floor(pr() * P.extra.length)];
    const rr = pr();
    const e = edgeDistAt(x, z);
    const big = kind === 'mesa' || kind === 'arch';
    if (e < (big ? 45 : 26) || hiddenAt(x, z)) continue;
    const h = heightAt(x, z);
    if (h < 2) continue;
    const sl = Math.abs(heightAt(x + 4, z) - heightAt(x - 4, z)) + Math.abs(heightAt(x, z + 4) - heightAt(x, z - 4));
    if (!big && sl > 3) continue;
    specials.push({ kind, x, y: h - (big ? 1.5 : 0.2), z, s: 1, r: rr * Math.PI * 2, c: rr });
  }

  return {
    minX, minZ, maxX, maxZ, cs, nx, nz, heights, hidden, roadE, colorE, openNear, wear, props, specials, openAt,
    coarse: { F: COARSE, nCx, nCz, cells: coarse, M: MID, nMx, nMz, mid },
    heightAt, edgeDistAt, hiddenAt, faceColor, natural, roadMin, roadMax, roadMid, waterLevel: 0,
    farY: G.base - 6,
  };
}

function fract(v) { return v - Math.floor(v); }

/** Summe der Schanzen-Form an s (Rampen sind Bauwerke, kein Hügel). */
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
