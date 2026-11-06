/**
 * track/index.js – Public API für die Track-Pipeline.
 *
 *   const result = generateTrack({ scene, seed, difficulty, length, type });
 *
 * Liefert ein Objekt mit:
 *   {
 *     group, nodes, walls, obstacles, startPos, startTangent, startRight,
 *     roadWidth, totalLength, laps, seed, settings, repair,
 *     getProgress(x,z), getNearestNodeIdx(x,z,hint?),
 *   }
 *
 * Die Funktion ist deterministisch in `seed + (difficulty, length, type)`.
 * Three.js wird via `globalThis.THREE` gezogen, damit der Bundler-freie
 * Modul-Lade-Modus weiter funktioniert.
 */

import { resolveTrackSettings } from '../config/index.js';
import { namespaced, toSeed } from '../core/rng.js';
import { generateControlPoints } from './controlPoints.js';
import { validateAndRepair, generateOvalFallback } from './validate.js';
import { createClosedCatmullRom } from './spline.js';
import { buildNodeGraph } from './nodeGraph.js';
import { segmentsIntersect } from '../core/math.js';

import { getMaterials } from './geometry/materials.js';
import { buildRoad }      from './geometry/road.js';
import { buildCurbs }     from './geometry/curbs.js';
import { buildWalls }     from './geometry/walls.js';
import { buildStartLine, buildStartArch } from './geometry/startLine.js';
import {
  buildMountains, buildStands, buildTrees, buildTires,
} from './geometry/decoration.js';

function THREE() { return globalThis.THREE; }

/**
 * buildTopology – berechnet ausschließlich NodeGraph + Settings, ohne
 * Three.js zu benötigen. Wird sowohl im Spiel als auch im Test verwendet.
 */
/**
 * polylineSelfIntersects – prüft die finale, resampelte Polyline auf
 * echte Self-Intersection.
 */
function polylineSelfIntersects(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsIntersect(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z, 0.001)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * polylineCorridorClash – prüft ob nicht-benachbarte Punkte der finalen
 * Polyline näher als `minDist` zueinander liegen. Erfasst echte
 * Wand-/Curb-Überlappungen zwischen getrennten Streckenteilen (Catmull-Rom
 * Ausschwingen + Hairpin-Cluster).
 */
function polylineCorridorClash(pts, minDist) {
  const n = pts.length;
  const K = Math.max(8, Math.round(n * 0.10));
  const minSq = minDist * minDist;
  for (let i = 0; i < n; i++) {
    for (let j = i + K; j < n; j++) {
      const cd = Math.min(j - i, n - (j - i));
      if (cd < K) continue;
      const dx = pts[i].x - pts[j].x;
      const dz = pts[i].z - pts[j].z;
      if (dx * dx + dz * dz < minSq) return true;
    }
  }
  return false;
}

function smoothPointsRing(pts, k) {
  const n = pts.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    out[i] = {
      x: b.x + ((a.x + c.x) * 0.5 - b.x) * k,
      z: b.z + ((a.z + c.z) * 0.5 - b.z) * k,
    };
  }
  return out;
}

/**
 * tryBuildTopology – ein einzelner Generierungs-Versuch mit gegebenem Seed.
 * Liefert {ok, topo} – ok=false wenn die Strecke nach internen Smoothing-
 * Versuchen noch immer Wand-/Korridor-Kollisionen hat ODER spitze Knicke
 * unter dem Mindestradius enthält. Der Aufrufer entscheidet dann, ob ein
 * neuer Seed probiert (Reroll) oder der Oval-Fallback genommen wird.
 */
function tryBuildTopology({ seed, difficulty, length, type }, allowFallback) {
  const settings = resolveTrackSettings({ difficulty, length, type });
  const usedSeed = toSeed(seed);
  const trackRng = namespaced(usedSeed, 'track');

  const rawPoints = generateControlPoints(trackRng, settings);
  const segmentMeta = settings.lastMeta || null;
  const anchors     = settings.lastAnchors || null;
  let repair    = validateAndRepair(rawPoints, settings);

  // FINAL HARDGUARD: resample + auf Self-Intersection UND auf Korridor-
  // Kollision prüfen. Korridor-Kollision = zwei getrennte Streckenteile
  // liegen näher als (Asphalt + Curbs + Wand + Puffer) → Wände würden
  // sich optisch überschneiden, auch wenn die Mittellinie sich nicht
  // schneidet (typisch nach Hairpin-Cluster oder Catmull-Rom-Ausschwingen).
  const corridorMin = settings.roadWidth + 2 * (1.5 + 0.3 + 0.85) + 4;

  let spline    = createClosedCatmullRom(repair.points);
  let resampled = spline.resampleByArclength(settings.nodeSpacing);
  let needsFix = polylineSelfIntersects(resampled.samples)
              || polylineCorridorClash(resampled.samples, corridorMin);

  if (needsFix) {
    let fixedPts = repair.points.map(p => ({ x: p.x, z: p.z }));
    let resolved = false;
    for (let pass = 0; pass < 20; pass++) {
      fixedPts = smoothPointsRing(fixedPts, 0.30);
      spline = createClosedCatmullRom(fixedPts);
      resampled = spline.resampleByArclength(settings.nodeSpacing);
      const ok = !polylineSelfIntersects(resampled.samples)
              && !polylineCorridorClash(resampled.samples, corridorMin);
      if (ok) { resolved = true; break; }
    }
    if (!resolved) {
      if (!allowFallback) {
        // Versuch fehlgeschlagen – Reroll erlauben.
        return {
          ok: false,
          reason: polylineSelfIntersects(resampled.samples) ? 'self-intersection' : 'corridor-clash',
        };
      }
      const baseRadius = settings.baseRadius
        || ((settings.minCornerRadius + settings.maxCornerRadius) * 0.6) || 140;
      const ovalPts = generateOvalFallback(Math.max(24, repair.points.length), baseRadius, 1.4, 0.75);
      spline    = createClosedCatmullRom(ovalPts);
      resampled = spline.resampleByArclength(settings.nodeSpacing);
      repair = { points: ovalPts, repaired: false, fellBack: true,
                 fellBackReason: 'final-corridor-or-intersection',
                 attempts: repair.attempts + 20,
                 worstBend: repair.worstBend };
    } else {
      repair = { ...repair, points: fixedPts, repaired: true };
    }
  }

  const graph = buildNodeGraph(resampled, settings, { checkpoints: 8 });

  // RADIUS-CHECK: wenn der engste Kurvenradius zu klein ist, würde das
  // Auto an der Innenkante in die Wand klemmen. minDriveableRadius
  // skaliert mit der Straßenbreite, damit auf schmalen Strecken
  // (Extrem-Schwierigkeit) etwas mehr Toleranz nötig ist.
  // Faustregel: minR = max( roadWidth*0.5 + 6m Puffer , 12m absolut ).
  if (!repair.fellBack) {
    const minDriveableRadius = Math.max(12, settings.roadWidth * 0.55 + 5);
    let tightestRadius = Infinity;
    for (const nd of graph.nodes) {
      const c = Math.abs(nd.curvature);
      if (c > 1e-6) {
        const r = 1 / c;
        if (r < tightestRadius) tightestRadius = r;
      }
    }
    if (tightestRadius < minDriveableRadius) {
      if (!allowFallback) {
        return { ok: false, reason: 'tight-radius', tightestRadius };
      }
      // letzter Versuch: trotzdem akzeptieren, damit wir nicht im Fallback
      // hängenbleiben. Spieler bekommt im Notfall den Oval-Fallback aus
      // dem Korridor-Pfad, wenn der nochmal zuschlägt – hier ist die
      // Strecke wenigstens schnittfrei.
    }
  }

  return {
    ok: true,
    topo: { graph, settings, seed: usedSeed, repair, controlPoints: repair.points, segmentMeta, anchors },
  };
}

export function buildTopology({ seed, difficulty, length, type }) {
  // Auto-Reroll: bis zu 10 verschiedene Sub-Seeds probieren, wenn die
  // generierte Strecke Wand-/Korridor-Konflikte hat. Sub-Seeds werden
  // deterministisch aus dem Original-Seed abgeleitet, damit dasselbe
  // Resultat reproduzierbar bleibt (gleicher Original-Seed → gleicher
  // ggf. nach Reroll gewählter Sub-Seed).
  const MAX_REROLLS = 10;
  const origSeed = toSeed(seed);
  let lastReason = null;
  let rerollSeed = origSeed;

  for (let attempt = 0; attempt < MAX_REROLLS; attempt++) {
    const isLast = attempt === MAX_REROLLS - 1;
    const result = tryBuildTopology(
      { seed: rerollSeed, difficulty, length, type },
      isLast, // Beim letzten Versuch Oval-Fallback erlauben
    );
    if (result.ok) {
      const topo = result.topo;
      if (attempt > 0) {
        topo.repair = {
          ...topo.repair,
          rerollAttempts: attempt,
          rerolledFromSeed: origSeed,
        };
      }
      return topo;
    }
    lastReason = result.reason;
    // Neuer Sub-Seed: mische Attempt-Index per FNV-ähnlicher Operation
    // ein. Deterministisch, aber sicher anders als der Original-Seed.
    rerollSeed = toSeed(((origSeed ^ (0x9E3779B1 * (attempt + 1))) >>> 0) + attempt * 2654435761) >>> 0;
  }

  // Sollte nie passieren (letzter Versuch hat allowFallback=true), aber
  // als sicherer Notnagel: einfacher Oval mit Original-Seed.
  return tryBuildTopology({ seed: origSeed, difficulty, length, type }, true).topo;
}

/**
 * generateTrack – baut Topologie + Three.js-Geometrie und hängt alles an
 * `scene` an. Liefert ein Objekt, das alle Felder enthält, die das
 * bestehende Spiel (track.js v14) bisher erwartet.
 */
export function generateTrack({ scene, seed, difficulty, length, type }) {
  const T = THREE();
  if (!T) throw new Error('generateTrack: THREE ist nicht global verfügbar');

  const topo = buildTopology({ seed, difficulty, length, type });
  const { graph, settings, seed: usedSeed, repair, segmentMeta } = topo;
  const nodes = graph.nodes;

  // Sicherstellen, dass das Material-Cache schon hier instanziiert ist
  getMaterials();

  const group = new T.Group();
  group.name = 'TrackRoot';

  // Boden (großzügig, damit man nicht über die Kante schaut)
  const ground = new T.Mesh(new T.PlaneGeometry(5000, 5000), getMaterials().grass);
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = -1; // zuerst zeichnen; Straße/Curbs liegen darüber
  group.add(ground);

  const decoRng = namespaced(usedSeed, 'decoration');

  // Hintergrund-Berge ZUERST (weit weg, unter allem)
  group.add(buildMountains(nodes, decoRng));

  // Straßen-Layer
  group.add(buildRoad(nodes));
  group.add(buildCurbs(nodes));
  group.add(buildStartLine(nodes));
  group.add(buildStartArch(nodes));

  // Tribünen → liefern Exklusionszonen für Bäume
  const stands = buildStands(nodes, decoRng);
  group.add(stands.group);
  const treeExclusions = stands.positions.map(p => ({ x: p.x, z: p.z, r: 22 }));
  group.add(buildTrees(nodes, decoRng, treeExclusions));

  // Reifenstapel → liefern Obstacles für Auto-Kollision. Anzahl skaliert
  // über settings.obstacleConfig je nach Difficulty.
  const tires = buildTires(nodes, decoRng, settings);
  group.add(tires.group);

  // Bandenmesh + Collider-Segmente
  const walls = buildWalls(nodes);
  group.add(walls.vis);

  if (scene) scene.add(group);

  // Start-Daten aus Node 0
  const start = nodes.find(nd => nd.flags.startLine) || nodes[0];

  return {
    // Topologie
    nodes,
    graph,
    settings,
    seed: usedSeed,
    repair,
    segmentMeta,
    totalLength: graph.totalLength,
    laps:        settings.laps,
    roadWidth:   settings.roadWidth,

    // Three.js-Szenegraph
    group,

    // Physik-/Kollisions-Daten
    walls,                       // {vis, segments}
    segments: walls.segments,    // Shortcut für Legacy
    obstacles: tires.obstacles,

    // Start-Frame
    startPos:    { x: start.pos.x, y: 0.44, z: start.pos.z },
    startTangent:{ x: start.tangent.x, z: start.tangent.z },
    startRight:  { x: start.right.x,   z: start.right.z },

    // Progress-API (für race/progress.js später)
    getProgress: (x, z, hint = null) => graph.getProgress(x, z, hint),
    getNearestNodeIdx: (x, z, hint = null) => graph.getNearestNodeIdx(x, z, hint),

    /**
     * dispose – entfernt die Geometrie aus der Szene und gibt Geometrien frei.
     * Materials bleiben (shared).
     */
    dispose() {
      if (scene && group.parent === scene) scene.remove(group);
      group.traverse(obj => {
        if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose();
      });
    },
  };
}
