/**
 * config/index.js – Zentrale Re-Exports und Settings-Resolver.
 *
 * Jede Stelle, die wissen muss „was für ein Track wird gebaut?", ruft
 * `resolveTrackSettings({ difficulty, length, type })` auf und bekommt ein
 * flaches, voll aufgelöstes Settings-Objekt. Damit gibt es nur EINE Stelle,
 * an der Difficulty + Length + Track-Type kombiniert werden.
 */

import {
  DIFFICULTY, DEFAULT_DIFFICULTY, getDifficulty,
} from './difficulty.js';
import {
  LENGTH, DEFAULT_LENGTH, getLength,
} from './length.js';
import {
  TRACK_TYPES, DEFAULT_TRACK_TYPE, getTrackType, listTrackTypes,
} from './track-types.js';

export {
  DIFFICULTY, DEFAULT_DIFFICULTY, getDifficulty,
  LENGTH, DEFAULT_LENGTH, getLength,
  TRACK_TYPES, DEFAULT_TRACK_TYPE, getTrackType, listTrackTypes,
};

function applyBias(weights, bias) {
  if (!bias) return { ...weights };
  const out = { ...weights };
  for (const k of Object.keys(bias)) {
    if (typeof out[k] === 'number') out[k] *= bias[k];
  }
  return out;
}

/**
 * resolveTrackSettings – kombiniert die drei Configs zu einem
 * Settings-Objekt für den Track-Generator. Reine Funktion.
 */
export function resolveTrackSettings({ difficulty, length, type } = {}) {
  const diff = getDifficulty(difficulty);
  const len  = getLength(length);
  const tt   = getTrackType(type);

  const scale = tt.sizeScale ?? 1.0;
  const lenMul = len.lengthMultiplier ?? len.radiusMultiplier ?? 1.0;
  const segMul = len.segmentMultiplier ?? len.controlPointMultiplier ?? 1.0;

  const targetSegments = Math.max(8, Math.round(diff.targetSegments * segMul));

  return {
    // Quellen (zur Diagnose)
    difficulty: diff,
    length:     len,
    trackType:  tt,

    // Strecken-Charakteristik
    generator:       tt.generator,
    targetSegments,
    weights:         applyBias(diff.weights, tt.bias),
    // Kurven-Konfiguration (Buckets easy/medium/hard) – wird vom
    // sectorBuilder genutzt, um Charakter-Wahl + Lateral-Stärke der
    // Bezier-Pfade pro Schwierigkeit zu steuern.
    curveConfig:     diff.curveConfig || null,
    // Hindernis-Konfiguration pro Schwierigkeit (min/max Range, finaler
    // Count wird im track/index.js berechnet).
    obstacleConfig:  diff.obstacleConfig || null,

    // Längen (Meter)
    startStraightLength:  diff.startStraightLength  * lenMul * scale,
    finishStraightLength: diff.finishStraightLength * lenMul * scale,
    minStraightLength:    diff.minStraightLength    * lenMul * scale,
    maxStraightLength:    diff.maxStraightLength    * lenMul * scale,

    // Kurven (Meter, Bogenmaß)
    minCornerRadius:  diff.minCornerRadius * scale,
    maxCornerRadius:  diff.maxCornerRadius * scale,
    maxHeadingChange: diff.maxHeadingChange,

    // Validierung
    minPointSpacing:   diff.minPointSpacing,
    smoothingStrength: diff.smoothingStrength,

    // Geometrie
    roadWidth:    diff.roadWidth,
    nodeSpacing:  len.nodeSpacing,
    banking:      !!tt.banking,

    // Renn-Parameter
    laps:            len.laps,
    speedMultiplier: diff.speedMultiplier,

    // Legacy-Felder (von altem Code möglicherweise erwartet)
    controlPoints:  targetSegments,
    baseRadius:     (diff.minCornerRadius + diff.maxCornerRadius) * 0.5 * scale,
    curveAmplitude: 0.30,
    curveBase:      0.08,
    stretch:        { xMin: 0.9, xMax: 1.1, zMin: 0.9, zMax: 1.1 },
  };
}
