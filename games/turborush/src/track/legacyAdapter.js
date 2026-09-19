/**
 * legacyAdapter.js – Kompatibilitätsschicht zur alten TrackGen-API.
 *
 * Alte Signatur (track.js v14):
 *   TrackGen.generate(scene, seed, difficulty) → {
 *     group, segments, obstacles, waypoints[], startPos, startDir, startRight,
 *     roadWidth, seed
 *   }
 *   - startPos, startDir, startRight sind THREE.Vector3
 *   - waypoints[] = [{pos: Vector3, dir: Vector3, right: Vector3}, ...]
 *
 * Diese Datei mappt die neue generateTrack(...)-Ausgabe zurück auf genau
 * dieses Format, damit car.js/race.js/game.js OHNE Änderungen weiterlaufen.
 *
 * Zusätzlich wird die Streckenlänge (length, 0..3) aus
 * `window.TurboConfig.track.trackLength` gelesen, falls vorhanden – damit
 * die bestehende Lobby-UI das neue System steuern kann, ohne game.js zu
 * modifizieren.
 */

import { generateTrack } from './index.js';

function THREE() { return globalThis.THREE; }

function readLength() {
  const v = globalThis.TurboConfig?.track?.trackLength;
  return Number.isFinite(v) ? Math.max(0, Math.min(3, v | 0)) : 1;
}

function readType() {
  const t = globalThis.TurboConfig?.track?.trackType;
  return typeof t === 'string' ? t : 'classic';
}

/**
 * legacyGenerate – stellt die alte 3-Parameter-API bereit. Wird von
 * `window.TrackGen.generate` aus track.js (Bridge) verwendet.
 */
export function legacyGenerate(scene, seed, difficulty) {
  const T = THREE();
  const result = generateTrack({
    scene,
    seed,
    difficulty,
    length: readLength(),
    type:   readType(),
  });

  const v3 = (o) => new T.Vector3(o.x, o.y || 0, o.z);

  // Waypoints im alten Format: jedes 4. Sample der alten Pipeline. Bei
  // unserem Node-Spacing von ~8m und ~400 Samples früher liegen unsere
  // Nodes selbst bereits passend weit auseinander. Wir nehmen JEDEN Node
  // → race.js' WP_R=25 funktioniert mit dichteren Waypoints sogar besser.
  const waypoints = result.nodes.map(nd => ({
    pos:   new T.Vector3(nd.pos.x, 0, nd.pos.z),
    dir:   new T.Vector3(nd.tangent.x, 0, nd.tangent.z),
    right: new T.Vector3(nd.right.x,   0, nd.right.z),
    width: Number(nd.width) || result.roadWidth || 18,
    flags: { ...(nd.flags || {}) },
  }));

  return {
    // alte Felder
    group:     result.group,
    segments:  result.segments,
    obstacles: result.obstacles,
    waypoints,
    startPos:    v3(result.startPos),
    startDir:    v3(result.startTangent),
    startRight:  v3(result.startRight),
    roadWidth:   result.roadWidth,
    seed:        result.seed,

    // neue Zusatzfelder – game.js darf sie nutzen, muss aber nicht
    _nodes:    result.nodes,
    _graph:    result.graph,
    _settings: result.settings,
    _repair:   result.repair,
    _segmentMeta: result.segmentMeta,
    _totalLength: result.totalLength,
    _dispose:  result.dispose,
  };
}
