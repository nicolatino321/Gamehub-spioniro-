/**
 * plinkoMultipliers.js – Multiplier-Tabellen für 3 Risiko-Stufen × 5 Reihen.
 *
 * Die Basis-Tabellen sind so gewählt, dass sie auch ohne Normalisierung
 * eine vernünftige Spielerfahrung bieten. Beim Laden werden sie via
 * PlinkoMath.normalizeMultipliersToRTP() auf RTP=0.95 skaliert und gerundet.
 *
 * Bin-Farben: Rot (außen) → Orange → Gelb (mittig). Hochwertige Plinko-
 * Optik wie im Casino-Bild.
 *
 * Exposed via window.PlinkoMultipliers.
 */

window.PlinkoMultipliers = (function () {
  'use strict';

  const ROW_OPTIONS = [8, 10, 12, 14, 16];

  /**
   * Basis-Tabellen pro Risiko-Stufe. Jede Tabelle hat (rows + 1) Werte,
   * symmetrisch um die Mitte. Werte sind so kalibriert, dass das aktuell
   * laufende RTP zwischen 0.85 und 1.05 liegt; die Normalisierung trimmt
   * dann auf exakt 0.95 (oder den gewünschten Wert).
   */
  const BASE = {
    low: {
      8:  [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
      10: [8.9, 3.0, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 3.0, 8.9],
      12: [10,  3.0, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3.0, 10],
      14: [7.1, 4.0, 1.9, 1.4, 1.3, 1.1, 1.0, 0.5, 1.0, 1.1, 1.3, 1.4, 1.9, 4.0, 7.1],
      16: [16,  9.0, 2.0, 1.4, 1.4, 1.2, 1.1, 1.0, 0.5, 1.0, 1.1, 1.2, 1.4, 1.4, 2.0, 9.0, 16],
    },
    medium: {
      8:  [13,  3.0, 1.3, 0.7, 0.4, 0.7, 1.3, 3.0, 13],
      10: [22,  5.0, 2.0, 1.4, 0.6, 0.4, 0.6, 1.4, 2.0, 5.0, 22],
      12: [33, 11.0, 4.0, 2.0, 1.1, 0.6, 0.3, 0.6, 1.1, 2.0, 4.0, 11.0, 33],
      14: [58, 15.0, 7.0, 4.0, 1.9, 1.0, 0.5, 0.2, 0.5, 1.0, 1.9, 4.0, 7.0, 15.0, 58],
      16: [110,41.0,10.0, 5.0, 3.0, 1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3.0, 5.0,10.0, 41.0,110],
    },
    high: {
      8:  [29,   4.0, 1.5, 0.3, 0.2, 0.3, 1.5,  4.0, 29],
      10: [76,  10.0, 3.0, 0.9, 0.3, 0.2, 0.3,  0.9, 3.0, 10.0, 76],
      12: [170, 24.0, 8.1, 2.0, 0.7, 0.2, 0.2,  0.2, 0.7, 2.0,  8.1, 24.0, 170],
      14: [420, 56.0,18.0, 5.0, 1.9, 0.4, 0.2,  0.2, 0.2, 0.4,  1.9, 5.0, 18.0, 56.0, 420],
      16: [1000,130, 26.0, 9.0, 4.0, 2.0, 0.2,  0.2, 0.2, 0.2,  0.2, 2.0, 4.0,  9.0, 26.0,130,1000],
    },
  };

  const RISK_LABELS = {
    low:    'Sicher',
    medium: 'Mittel',
    high:   'Risiko',
  };

  /**
   * Liefert die einsatzfertigen (normalisierten) Multiplier für eine
   * Risk × Rows-Kombination. Cached für Performance.
   */
  const _cache = {};
  function getMultipliers(risk, rows, targetRTP) {
    targetRTP = (targetRTP === undefined) ? 0.95 : targetRTP;
    const key = `${risk}|${rows}|${targetRTP}`;
    if (_cache[key]) return _cache[key];
    const base = BASE[risk] && BASE[risk][rows];
    if (!base) return null;
    const norm = window.PlinkoMath.normalizeMultipliersToRTP(rows, base, targetRTP);
    _cache[key] = norm;
    return norm;
  }

  /**
   * Bin-Farbe: rot (außen) → orange → gelb (mittig).
   * `i` = Slot-Index, `total` = Anzahl Slots.
   */
  function getColor(i, total) {
    const mid = (total - 1) / 2;
    const dist = Math.min(1, Math.abs(i - mid) / mid);
    // Sättige außen mehr Richtung rot.
    const r = 255;
    const g = Math.round(225 - dist * 200);    // 225 (gelb) → 25 (rot)
    const b = Math.round(85 - dist * 85);      // 85 → 0
    return `rgb(${r}, ${g}, ${b})`;
  }

  return { ROW_OPTIONS, BASE, RISK_LABELS, getMultipliers, getColor };
})();
