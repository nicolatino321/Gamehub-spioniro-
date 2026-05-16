/**
 * controlPoints.js – Generatoren, die aus (rng, settings) eine Liste von
 * 2D-Kontrollpunkten erzeugen. Topologie-Eingabe für `spline.js`.
 *
 * Bisher: radial gestörte Ellipsen-Punkte → Strecken sahen aus wie Sterne.
 * Jetzt:
 *   - 'segment'-Generator (Default): baut Segmentfolge aus Geraden + Kurven
 *     und liefert eine bereits gesampelte Polyline der Mittellinie. Diese
 *     dichten Punkte werden in spline.js mit Tension 0.5 nur leicht
 *     interpoliert, der grobe Streckenverlauf bleibt damit erhalten.
 *   - 'oval'-Generator: einfacher Ellipsen-Generator als Fallback /
 *     Highspeed-Profil.
 *
 * Beide sind rein deterministisch über `rng`.
 */

import { randRange } from '../core/rng.js';
import { generateSegments } from './segmentBuilder.js';
import { generateSectorTrack } from './sectorBuilder.js';

/**
 * sector – Anker-basierter Generator. Erzeugt echte Rennstrecken-Layouts
 * mit 3-6 Sektor-Ankern auf einem asymmetrischen Polygon. Default für
 * alle nicht-oval Track-Types.
 */
export function sector(rng, settings) {
  const result = generateSectorTrack(rng, settings);
  if (settings) {
    settings.lastMeta    = result.meta;
    settings.lastAnchors = result.anchors;
  }
  return result.points;
}

/**
 * segment – alter Generator (linear Segment für Segment, mit Closure-
 * Halbkreis). Bleibt als Fallback bestehen, wird aber nicht mehr per Default
 * verwendet, weil er strukturell zu ovalen Layouts neigt.
 */
export function segment(rng, settings) {
  const result = generateSegments(rng, settings);
  if (settings) settings.lastMeta = result.meta;
  return result.points;
}

/**
 * oval – Ellipse, primär als Fallback. Auch nutzbar als TRACK_TYPE oval.
 */
export function oval(rng, settings) {
  const n = Math.max(8, settings.targetSegments * 2);
  const baseRadius = settings.baseRadius || 140;
  const stretchX = randRange(rng, 1.30, 1.55);
  const stretchZ = randRange(rng, 0.65, 0.80);
  const pts = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts[i] = {
      x: Math.cos(a) * baseRadius * stretchX,
      z: Math.sin(a) * baseRadius * stretchZ,
    };
  }
  return pts;
}

const GENERATORS = { sector, segment, oval };

export function generateControlPoints(rng, settings) {
  // Default: sector-Generator (Anker-basiert, echte Rennstrecken-Layouts).
  // 'segment' bleibt als Legacy/Fallback verfügbar, 'oval' nur für TRACK_TYPE oval.
  const gen = GENERATORS[settings.generator] || sector;
  return gen(rng, settings);
}
