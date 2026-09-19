/**
 * track.js v15 – Bridge zur neuen NodeGraph-Pipeline.
 *
 * Diese Datei ist jetzt ein ES-Modul (Eintragspunkt) und importiert
 * ausschließlich aus src/. Sie veröffentlicht weiterhin `window.TrackGen`
 * mit der unveränderten Signatur
 *     TrackGen.generate(scene, seed, difficulty) → { group, segments, ... }
 * damit car.js, race.js und game.js OHNE Anpassung weiterlaufen.
 *
 * Streckenlänge und Track-Typ werden aus `window.TurboConfig.track`
 * gelesen (trackLength: 0..3, trackType: string). Damit kann die bestehende
 * Lobby-UI das neue System steuern.
 *
 * Determinismus & Tests: siehe games/turborush/test.html und
 * games/turborush/test-geometry.html.
 */

import { legacyGenerate } from './src/track/legacyAdapter.js';
import { generateTrack, buildTopology } from './src/track/index.js';
import { applyThemeToMaterials } from './src/track/geometry/materials.js';

// Gemeinsame Protokollversion für die deterministische Strecken-Pipeline.
// Online-Clients mit einer anderen Version dürfen nicht auf scheinbar
// derselben, tatsächlich aber abweichenden Strecke starten.
const TRACK_VERSION = 17;

function mixHash(hash, value) {
  let v = value | 0;
  for (let i = 0; i < 4; i++) {
    hash ^= v & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
    v >>= 8;
  }
  return hash >>> 0;
}

/** Stabile Signatur aller für Physik und Runden relevanten Track-Nodes. */
function signature(topology) {
  const graph = topology?.graph || topology?._graph;
  const nodes = graph?.nodes || topology?.nodes || topology?._nodes || [];
  let hash = 0x811c9dc5;
  hash = mixHash(hash, TRACK_VERSION);
  hash = mixHash(hash, nodes.length);
  hash = mixHash(hash, Math.round(Number(graph?.totalLength || topology?.totalLength || topology?._totalLength || 0) * 1000));
  hash = mixHash(hash, Number(topology?.laps || topology?.settings?.laps || topology?._settings?.laps || 0));
  for (const node of nodes) {
    // Ein Millimeter Auflösung ist enger als jede spielerisch sichtbare
    // Abweichung, ignoriert aber reine Float-Rundungsreste.
    hash = mixHash(hash, Math.round(Number(node?.pos?.x || 0) * 1000));
    hash = mixHash(hash, Math.round(Number(node?.pos?.z || 0) * 1000));
    hash = mixHash(hash, Math.round(Number(node?.width || 0) * 1000));
    hash = mixHash(hash, node?.flags?.checkpoint ? 1 : 0);
    hash = mixHash(hash, node?.flags?.startLine ? 1 : 0);
  }
  return `tr${TRACK_VERSION}-${hash.toString(16).padStart(8, '0')}`;
}

window.TrackGen = {
  // Legacy-API (von game.js verwendet)
  generate: legacyGenerate,

  // Neue API – optional von späteren Refactors nutzbar
  generateTrack,
  buildTopology,
  // Theme-Hook für game.js (Light/Dark Switch in laufender Szene)
  applyThemeToMaterials,
  signature,
  TRACK_VERSION,
  version: TRACK_VERSION,
};
