/**
 * index.js – Bahn-Fabrik: Erzeugen → Bauen → Prüfen → (bei Fehlschlag) nächster Versuch.
 *
 * Der Host (bzw. im Solo der eigene Browser) ruft generateHole() auf und verteilt nur
 * { seed, attempt, diff, biome, arch } an die Mitspieler. Diese rufen buildHole() auf –
 * dank deterministischer Generierung entsteht bitgleich dieselbe Bahn; die Signatur (sig)
 * dient als Gegenprobe.
 */
import { generateSpec, fingerprint, similarity, pickArchetype, avoidFromFingerprints, F } from './generator.js';
import { buildCourse } from './build.js';
import { validateGeometry, solveCourse } from './validate.js';
import { DIFFS, GEN_VERSION } from '../core/const.js';
import { fnv1a, namespaced, deriveSeed, shuffle, pick, weighted } from '../core/rng.js';
import { BIOMES, BIOME_IDS } from './biomes.js';
import { findShortcut, applyShortcut } from './shortcut.js';

const MAX_ATTEMPTS = 36;

export function specSignature(spec) {
  const s = spec.samples;
  let str = GEN_VERSION + '|' + spec.arch + '|' + s.length;
  for (let i = 0; i < s.length; i += 3) str += '|' + s[i][0].toFixed(3) + ',' + s[i][1].toFixed(3) + ',' + s[i][2].toFixed(3);
  str += '|' + spec.obst.length + '|' + spec.zones.length + '|' + spec.tele.length + '|' + spec.cup.map(v => v.toFixed(3)).join(',') + '|' + (spec.ramps ? spec.ramps.length : 0);
  return (fnv1a(str) >>> 0).toString(36);
}

// Keine Abkürzungsrampe bei Spiralen, Teleportern und Bahnen mit Überführungen (die Flugbahn könnte unter einer Brücke hindurchführen)
const a_noShortcut = spec => spec.arch === 'spiral' || spec.arch === 'teleport' || spec.arch === 'crossover' || spec.fl.some(f => f & F.OVER);

/** Erzeugt eine geprüfte Bahn. prev = Fingerabdrücke der bisherigen Bahnen im Match. */
export function generateHole({ seed, diff, biome, arch, prev = [] }) {
  const D = DIFFS[diff] || DIFFS[1];
  const report = [];
  const av = avoidFromFingerprints(prev);      // Elementarten der letzten zwei Bahnen: kommen auf dieser seltener vor
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const a = attempt < MAX_ATTEMPTS * 0.6 ? arch : undefined;
    const spec = generateSpec(seed, attempt, { diff, biome, arch: a, av });
    if (!spec) { report.push([attempt, 'Layout']); continue; }
    const fp = fingerprint(spec);
    if (attempt < MAX_ATTEMPTS * 0.8 && prev.some(p => similarity(fp, p) > 0.62)) { report.push([attempt, 'zu ähnlich']); continue; }
    const C = buildCourse(spec);
    const geo = validateGeometry(C, D);
    if (!geo.ok) { report.push([attempt, geo.errors[0]]); continue; }
    const sol = solveCourse(C, D);
    if (!sol.ok) { report.push([attempt, 'Löser: kein Weg (' + sol.sims + ')']); continue; }
    // Par: Löser-Ergebnis + 1 Schlag Puffer für menschliche Ungenauigkeit (Löser zielt perfekt)
    const par = Math.max(2, Math.min(7, sol.strokes + 1));
    // Abkürzungsrampe (ab „Mittel“): nur, wenn ein Sprung per Simulation nachweislich klappt und die Bahn spielbar bleibt
    let sc = null, specF = spec, CF = C;
    if (D.id >= 1 && !a_noShortcut(spec)) {
      const sh = findShortcut(spec, C, D);
      if (sh) { sc = sh.sc; specF = sh.spec; CF = sh.C; }
    }
    return { spec: specF, C: CF, info: { seed, attempt, diff, biome, arch: a || null, par, sig: specSignature(specF), v: GEN_VERSION, ...(av.length ? { av } : {}), ...(sc ? { sc } : {}) }, fp, sol, report };
  }
  // Rückfall: schlichte, sicher spielbare Bahn
  for (let k = 0; k < 8; k++) {
    const spec = generateSpec(seed, 900 + k, { diff: 0, biome, arch: 'scurve' });
    if (!spec) continue;
    const C = buildCourse(spec);
    if (!validateGeometry(C, DIFFS[0]).ok) continue;
    const sol = solveCourse(C, DIFFS[0], { limit: 5 });
    if (!sol.ok) continue;
    return { spec, C, info: { seed, attempt: 900 + k, diff: 0, biome, arch: 'scurve', par: Math.max(2, sol.strokes), sig: specSignature(spec), v: GEN_VERSION, fallback: true }, fp: fingerprint(spec), sol, report };
  }
  throw new Error('Bahn konnte nicht erzeugt werden (Seed ' + seed + ').');
}

/** Baut eine vom Host verteilte Bahn nach (ohne erneute Prüfung). */
export function buildHole(info) {
  const spec = generateSpec(info.seed, info.attempt, { diff: info.diff, biome: info.biome, arch: info.arch || undefined, av: info.av });
  if (!spec) throw new Error('Bahn-Seed ungültig.');
  if (info.sc) applyShortcut(spec, info.sc);
  const C = buildCourse(spec);
  return { spec, C, sigOk: !info.sig || specSignature(spec) === info.sig };
}

/**
 * Plan für ein Match: Seeds, Biome und Archetypen ohne direkte Wiederholung.
 * Die Bahnform wird je Welt gewichtet (biomes.js → style.arche): Im Bergabenteuer gibt es viele Überführungen und
 * Spiralen, im Canyon Terrassen und Schanzen, im Schnee Steilkurven, im Wald Wellen – so ähneln sich die Welten nicht.
 * Die letzten drei Formen werden gemieden (die letzte nie wiederholt).
 */
export function planMatch(matchSeed, cfg) {
  const rng = namespaced(matchSeed, 'plan');
  const holes = [];
  // Feste Welt nur, wenn ausdrücklich gewählt; „Zufällig“ und „Gemischt“ wechseln die Welt von Bahn zu Bahn
  const fixedBiome = cfg.biome && BIOMES[cfg.biome] ? cfg.biome : null;
  const randomBiome = pick(rng, BIOME_IDS);
  let biomeDeck = [];
  const usedArch = {};
  // „Gemischt“: nur die gewählten Stufen/Welten (leer oder ungültig → alle)
  const DW = [[0, 1], [1, 2], [2, 2], [3, 1]];
  const diffW = (Array.isArray(cfg.mixDiffs) && DW.filter(([id]) => cfg.mixDiffs.map(Number).includes(id))) || [];
  const mixW = diffW.length ? diffW : DW;
  const biomePool = (Array.isArray(cfg.mixBiomes) && cfg.mixBiomes.filter(b => BIOMES[b])) || [];
  const deckIds = biomePool.length ? biomePool : BIOME_IDS;
  for (let i = 0; i < cfg.holes; i++) {
    // „Gemischt“: jede Bahn bekommt eine eigene, zufällige Schwierigkeit (Mitte häufiger)
    const d = cfg.mix ? weighted(rng, mixW) : (DIFFS[cfg.diff] || DIFFS[1]).id;
    let biome = fixedBiome || randomBiome;
    if (!fixedBiome) {
      if (!biomeDeck.length) { biomeDeck = shuffle(rng, deckIds); if (holes.length && biomeDeck[0] === holes[holes.length - 1].biome) biomeDeck.push(biomeDeck.shift()); }
      biome = biomeDeck.shift();
    }
    const recent = holes.slice(-3).reverse().map(h => h.arch);
    const arch = pickArchetype(rng, DIFFS[d], BIOMES[biome], recent, usedArch);
    usedArch[arch] = (usedArch[arch] || 0) + 1;
    holes.push({ seed: deriveSeed(matchSeed, i, 'hole'), diff: d, biome, arch });
  }
  return holes;
}
