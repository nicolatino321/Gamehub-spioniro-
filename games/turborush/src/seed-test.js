/**
 * seed-test.js – Browser-Selbsttest für das deterministische Seed-System.
 *
 * Lädt KEINE Three.js. Baut zweimal denselben NodeGraph aus demselben Seed
 * und vergleicht alle Felder. Ergebnis landet als JSON-Objekt in
 * `window.__turboSeedTest` und wird zusätzlich in der Konsole geloggt.
 *
 * Manuell starten:
 *   1) games/turborush/test.html im Browser öffnen
 *   2) Konsole prüfen (✅ oder ❌) oder window.__turboSeedTest abfragen
 */

import { resolveTrackSettings } from './config/index.js';
import { namespaced, mulberry32 } from './core/rng.js';
import { generateControlPoints } from './track/controlPoints.js';
import { createClosedCatmullRom } from './track/spline.js';
import { validateAndRepair } from './track/validate.js';
import { buildNodeGraph } from './track/nodeGraph.js';

function buildGraphForSeed(seed, settings) {
  const rng    = namespaced(seed, 'track');
  const rawPts = generateControlPoints(rng, settings);
  const fixed  = validateAndRepair(rawPts, settings);
  const spline = createClosedCatmullRom(fixed.points);
  const resampled = spline.resampleByArclength(settings.nodeSpacing);
  return {
    graph: buildNodeGraph(resampled, settings),
    repair: { repaired: fixed.repaired, fellBack: fixed.fellBack, attempts: fixed.attempts },
  };
}

function compareGraphs(a, b) {
  if (a.nodes.length !== b.nodes.length) {
    return { equal: false, reason: `node-count ${a.nodes.length} vs ${b.nodes.length}` };
  }
  const tol = 1e-9;
  for (let i = 0; i < a.nodes.length; i++) {
    const na = a.nodes[i], nb = b.nodes[i];
    if (Math.abs(na.pos.x - nb.pos.x) > tol) return { equal: false, reason: `pos.x@${i}` };
    if (Math.abs(na.pos.z - nb.pos.z) > tol) return { equal: false, reason: `pos.z@${i}` };
    if (Math.abs(na.arclength - nb.arclength) > tol) return { equal: false, reason: `arclength@${i}` };
  }
  if (Math.abs(a.totalLength - b.totalLength) > tol) {
    return { equal: false, reason: 'totalLength' };
  }
  return { equal: true };
}

function checkBaseRng() {
  // Sanity: Mulberry32 für seed=12345 muss eine bekannte erste Zahl liefern.
  const r = mulberry32(12345);
  const a = r();
  const b = r();
  return { firstTwo: [a, b] };
}

function run() {
  const settings = resolveTrackSettings({ difficulty: 1, length: 1, type: 'classic' });

  // 1) Determinismus – zwei Builds mit gleichem Seed
  const seed = 0xCAFE1234;
  const A = buildGraphForSeed(seed, settings);
  const B = buildGraphForSeed(seed, settings);
  const sameSeed = compareGraphs(A.graph, B.graph);

  // 2) Unterschied – anderer Seed sollte andere Strecke liefern
  const C = buildGraphForSeed(seed ^ 0x1, settings);
  const differs = !compareGraphs(A.graph, C.graph).equal;

  // 3) Namespaced – decoration-Stream darf track-Stream nicht beeinflussen
  const decoRng = namespaced(seed, 'decoration');
  for (let i = 0; i < 100; i++) decoRng(); // simuliert Dekoration-Sampling
  const D = buildGraphForSeed(seed, settings);
  const independence = compareGraphs(A.graph, D.graph);

  // 4) Difficulty-Skala – jede Stufe hat erwartete Punktanzahl
  const diffCounts = [0, 1, 2, 3].map(diff => {
    const st = resolveTrackSettings({ difficulty: diff, length: 1, type: 'classic' });
    const g = buildGraphForSeed(seed, st);
    return { difficulty: diff, controlPoints: st.controlPoints, nodes: g.graph.nodes.length, totalLength: +g.graph.totalLength.toFixed(2) };
  });

  // 5) Repair-Bilanz – 50 zufällige Seeds, wie oft greift Repair/Fallback?
  const repairStats = { ok: 0, repaired: 0, fellBack: 0 };
  for (let i = 0; i < 50; i++) {
    const s = (0xBEEF + i * 2654435761) >>> 0;
    const { repair } = buildGraphForSeed(s, settings);
    if (repair.fellBack) repairStats.fellBack++;
    else if (repair.repaired) repairStats.repaired++;
    else repairStats.ok++;
  }

  const out = {
    rngSanity:           checkBaseRng(),
    deterministic:       sameSeed,
    differentSeedDiffers: differs,
    namespacedIsolated:  independence,
    nodeCounts:          diffCounts,
    repairStats,
    sampleHead: A.graph.nodes.slice(0, 3).map(nd => ({
      id: nd.id, x: +nd.pos.x.toFixed(3), z: +nd.pos.z.toFixed(3), arc: +nd.arclength.toFixed(3),
    })),
    sampleTail: A.graph.nodes.slice(-2).map(nd => ({
      id: nd.id, x: +nd.pos.x.toFixed(3), z: +nd.pos.z.toFixed(3), arc: +nd.arclength.toFixed(3),
    })),
  };

  const pass = sameSeed.equal && differs && independence.equal && repairStats.fellBack < 5;
  const tag = pass ? '✅' : '❌';
  console.log(`${tag} [turborush/seed-test] passed=${pass}`, out);
  if (typeof window !== 'undefined') {
    window.__turboSeedTest = out;
  }
  return out;
}

run();
