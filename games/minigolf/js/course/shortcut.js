/**
 * shortcut.js – Abkürzungsrampe: Eine Holzrampe ragt durch eine Lücke in der Bande aus der Bahn. Wer sie trifft,
 * fliegt über die Landschaft und landet auf einem späteren Bahnstück – der Ball verlässt die Bahn und überspringt
 * dabei einen Teil des Weges (z. B. eine Haarnadelkurve oder eine S-Kurve).
 *
 *  • findShortcut()  sucht (nur beim Host / Solo) eine Stelle und prüft sie mit echten Schuss-Simulationen:
 *                    Es wird nur ein Sprung veröffentlicht, den der Ball wirklich schafft, und die Bahn
 *                    bleibt danach spielbar (Geometrie + Löser).
 *  • applyShortcut() trägt das Ergebnis (kleine Datenstruktur sc) in die Bahnbeschreibung ein. Alle Mitspieler
 *                    rufen es mit demselben sc auf und erhalten dadurch bitgleich dieselbe Welt.
 *
 * sc = { i, ax, az, tx, tz, hb, side, ka, kb, dS, dA, dE, dR, rise, hw, land: { j, side, D }, win: [[s0, s1], …] }
 *   ax/az/tx/tz  Achse der Rampe (Ursprung auf der Bahnmitte an Stützstelle i, Richtung)
 *   side         Rand mit der Öffnung (+1 links / −1 rechts); ka…kb: geöffnete Intervalle der Bande
 *   dS/dA/dE     Rampe: Anfang, Beginn des Anstiegs, Ende (entlang der Achse); dR: ab hier Seitenwände
 *   land         Landebereich: Stützstelle j, geöffneter Rand, Abstand D hinter der Rampenspitze
 *   win          Streckenbereiche (s), in denen Hindernisse/Zonen entfernt werden (Platz für Rampe und Landung)
 */
import { buildCourse } from './build.js';
import { validateGeometry, solveCourse } from './validate.js';
import { simulate } from '../physics/ball.js';
import { F } from './generator.js';
import { R } from '../core/const.js';
import { namespaced } from '../core/rng.js';

/** Zähler der Ablehnungsgründe (nur für scripts/minigolf-shortcut-stats.mjs). */
export const SC_STATS = {};
const no = why => { SC_STATS[why] = (SC_STATS[why] || 0) + 1; return null; };
const BAD = F.GAP | F.BRIDGE | F.TUNNEL | F.OVER | F.UNDER | F.KICKER | F.SPLIT | F.LANDING | F.HIGH | F.OPEN_L | F.OPEN_R | F.TEE | F.GREEN | F.BANK;
const r4 = v => Math.round(v * 10000) / 10000;

/** Trägt die Abkürzung in die Spec ein (Flags für die Öffnungen + Rampendaten). Mutiert spec.fl/spec.ramps. */
export function applyShortcut(spec, sc) {
  if (!sc) return spec;
  const fl = spec.fl;
  const flag = side => (side > 0 ? F.OPEN_L : F.OPEN_R);
  for (let k = sc.ka; k < sc.kb; k++) fl[k] |= flag(sc.side);
  for (let k = sc.land.j - 3; k <= sc.land.j + 3; k++) if (fl[k] != null) fl[k] |= flag(sc.land.side);
  // Hindernisse und Zonen im Bereich von Rampe und Landung werden entfernt (Platz für den Sprung)
  const hit = (o) => sc.win.some(([a, b]) => {
    if (o.s != null && !o.ls && !o.rs) return o.s + 0.8 > a && o.s - 0.8 < b;
    if (o.t === 'island') return o.s1 + 0.5 > a && o.s0 - 0.5 < b;
    if (o.t === 'mover') return o.s1 + 0.5 > a && o.s0 - 0.5 < b;
    const hs = (o.sh === 'ell' ? o.rs : o.ls != null ? o.ls / 2 : 0.8) + 0.4;
    return o.s + hs > a && o.s - hs < b;
  });
  spec.obst = spec.obst.filter(o => !hit(o));
  spec.zones = spec.zones.filter(z => !hit(z));
  spec.ramps = (spec.ramps || []).concat([{ i: sc.i, ax: sc.ax, az: sc.az, tx: sc.tx, tz: sc.tz, hb: sc.hb, dS: sc.dS, dA: sc.dA, dE: sc.dE, dR: sc.dR, rise: sc.rise, hw: sc.hw, landD: sc.land.D, side: sc.side, ka: sc.ka, kb: sc.kb }]);
  return spec;
}

const cloneSpec = spec => ({ ...spec, fl: spec.fl.slice(), ramps: (spec.ramps || []).slice(), obst: spec.obst.slice(), zones: spec.zones.slice() });

/** Sucht eine prüfbare Abkürzung. C = gebaute Bahn (ohne Rampe). Gibt { sc, spec, C } oder null zurück. */
export function findShortcut(spec, C, D) {
  const S = C.S, N = S.length, fl = C.fl, sEnd = S[N - 1].s;
  const rng = namespaced(spec.seed + spec.attempt * 7919, 'shortcut');
  if (spec.arch !== 'uturn' && rng() > 0.4) return no('würfel');      // nicht jede Bahn hat eine Abkürzung (U-Kurven immer)
  const cands = [];
  const cleanWin = (a, b) => { for (let k = Math.max(0, a); k <= Math.min(N - 2, b); k++) if (fl[k] & BAD) return false; return true; };
  for (let i = 5; i < N - 22; i += 2) {
    const s0 = S[i].s;
    if (s0 < 3.5 || s0 > sEnd - 9) continue;
    const p = S[i];
    // (a) geradeaus weiter am Kurvenanfang: davor gerade, danach Kurve
    const turn = S[i + 12].hd - S[i].hd;
    if (Math.abs(S[i].hd - S[i - 5].hd) < 0.05 && Math.abs(turn) > 0.5 && cleanWin(i - 6, i + 22)) cands.push({ i, tx: p.tx, tz: p.tz, edge: turn > 0 ? -1 : 1 });
    // (b) seitlich aus der Bahn (über eine Kurve, Haarnadel oder Nachbarbahn hinweg)
    if (cleanWin(i - 6, i + 6)) for (const sd of [1, -1]) cands.push({ i, tx: p.nx * sd, tz: p.nz * sd, edge: sd });
  }
  for (let a = cands.length - 1; a > 0; a--) { const b = Math.floor(rng() * (a + 1)); [cands[a], cands[b]] = [cands[b], cands[a]]; }
  if (!cands.length) no('keine-kandidaten');
  let tries = 0;
  for (const cd of cands) {
    const r = tryCandidate(spec, C, D, cd);
    if (r) return r;
    if (r === 0) tries++;                                              // 0 = Simulation lief (teuer)
    if (tries >= 6) break;
  }
  return null;
}

function tryCandidate(spec, C, D, cd) {
  const S = C.S, N = S.length, i = cd.i, p = S[i];
  const hw = 0.5, rise = 0.4;
  const ax = r4(p.x), az = r4(p.z), tx = r4(cd.tx), tz = r4(cd.tz);
  const nx = -tz, nz = tx;
  const E = cd.edge > 0 ? C.edgeL : C.edgeR;                           // Rand, durch den die Rampe hinausragt
  // Mündung: zusammenhängende Randpunkte, die höchstens hw neben der Achse liegen
  let ka = -1, kb = -1, dA = 1e9, dB = -1e9;
  for (let k = Math.max(0, i - 8); k < Math.min(N - 2, i + 40); k++) {
    const dx = E[k][0] - ax, dz = E[k][1] - az;
    const along = dx * tx + dz * tz, lat = dx * nx + dz * nz;
    const inBand = along > 0.2 && Math.abs(lat) <= hw;
    if (inBand) { if (ka < 0) ka = k; kb = k + 1; dA = Math.min(dA, along); dB = Math.max(dB, along); }
    else if (ka >= 0) break;
  }
  if (ka < 0 || kb - ka < 2 || kb - ka > 18) return no('mündung');
  const hb = r4(p.h2);
  // Bis zur ersten fremden Bahn entlang der Achse (Nachbarbahn bei seitlichen Rampen) – dort endet die Rampe spätestens
  let dMax = dB + 1.5;
  for (let d = dB + 0.25; d <= dB + 1.5; d += 0.05) {
    if (C.floorAt(ax + tx * d, az + tz * d, hb + 0.8)) { dMax = d - 0.12; break; }
  }
  const dE = r4(Math.min(dB + 1.5, dMax)), dS = r4(dA - 0.1);
  if (dE - dA < 1.25 || dE > 7) return no('länge');
  const tipX = ax + tx * dE, tipZ = az + tz * dE;
  // Hinter der Rampenspitze: erste Bahn, die die Achse kreuzt (muss deutlich weiter vorne im Streckenverlauf liegen)
  let land = null;
  for (let d = 0.12; d <= 6.6; d += 0.06) {
    const x = tipX + tx * d, z = tipZ + tz * d;
    const f = C.floorAt(x, z, hb + rise + 0.6);
    if (!f) continue;
    if (f.s < 0 || f.s < p.s + 5.5) return no('landung-früh');         // eigene/frühere Bahn → ungeeignet
    land = { x, z, s: f.s, h: f.h, D: d };
    break;
  }
  if (!land) return no('keine-landung');
  const j = C.idx(land.s);
  for (let k = j - 4; k <= j + 4; k++) if (k < 0 || k >= N - 1 || (C.fl[k] & BAD)) return no('landung-flags');
  // Lohnt sich der Sprung? Die übersprungene Strecke muss deutlich länger sein als der Sprung selbst und eine echte Kurve
  // enthalten (die Rampe schneidet eine Ecke/Kehre ab). Sonst liegt sie nur neben einer normalen Strecke: schwerer, bringt aber nichts.
  const skip = S[j].s - p.s, jump = dE + land.D;
  if (skip < Math.max(9, 2.6 * jump)) return no('lohnt-nicht');
  let turn = 0; for (let k = i; k < j; k++) turn += Math.abs(S[k + 1].hd - S[k].hd);
  if (turn < 1.6) return no('keine-kurve');
  const pj = S[j];
  const lt = (land.x - pj.x) * pj.nx + (land.z - pj.z) * pj.nz;
  const landSide = lt > 0 ? 1 : -1;
  const sc = { i, ax, az, tx, tz, hb, side: cd.edge, ka, kb, dS, dA: r4(dA), dE, dR: r4(dB - 0.1), rise, hw, land: { j, side: landSide, D: r4(land.D) },
    win: [[r4(S[Math.max(0, ka - 2)].s - 0.8), r4(S[Math.min(N - 1, kb + 2)].s + 0.8)], [r4(S[j - 4].s - 0.4), r4(S[j + 4].s + 0.4)]] };
  const sp2 = cloneSpec(spec); applyShortcut(sp2, sc);
  const C2 = buildCourse(sp2);
  // Praxisprobe: Schuss aus der Bahnmitte in Richtung der Rampe
  const back = cd.tx === p.tx && cd.tz === p.tz ? 1.4 : 0;           // geradeaus: etwas Anlauf; seitlich: aus der Bahnmitte
  const sx = C2.pointAt(p.s - back, 0);
  let landed = 0;
  for (const v of [3.6, 5, 6.2, 7.4, 8.6, 9.8, 11]) {
    const res = simulate(C2, { x: sx[0], y: sx[2] + R, z: sx[1] }, tx, tz, v, 0, { maxT: 12 });
    const b = res.ball;
    if (b.holed || (b.rest && !b.out && b.s >= pj.s - 1.5 && b.s > p.s + 4.5)) landed++;
  }
  if (landed < 1) { no('sim'); return 0; }
  const geo = validateGeometry(C2, D);
  if (!geo.ok) { no('geo:' + geo.errors[0]); return 0; }
  const sol = solveCourse(C2, D);
  if (!sol.ok) { no('löser'); return 0; }
  return { sc, spec: sp2, C: C2 };
}
