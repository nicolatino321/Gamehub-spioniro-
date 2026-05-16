/**
 * length.js – Streckenlänge.
 *
 * Lange Strecken sollen NICHT nur größer skaliert sein, sondern wirklich
 * MEHR INHALT haben (mehr Sektoren, mehr Kurven, mehr Hindernisse). Der
 * Radius-/Größen-Multiplikator wächst daher viel sanfter als der
 * Segment-Multiplikator, damit Lang/Sehr Lang nicht "leerer" wirken
 * sondern voller.
 *
 *   segmentMultiplier ↑ : Sektoren-Anzahl (=> mehr Kurven, mehr Inhalt)
 *   lengthMultiplier  ↑ : Sektorabstand   (=> Strecke wird länger)
 *   nodeSpacing       : Spline-Sampling-Dichte
 */

export const LENGTH = {
  0: {
    id: 0,
    name: 'Kurz',
    emoji: '🔹',
    laps: 2,
    segmentMultiplier: 0.80,
    lengthMultiplier:  0.85,
    nodeSpacing:       8,
    controlPointMultiplier: 0.80,
    radiusMultiplier:       0.85,
  },
  1: {
    id: 1,
    name: 'Mittel',
    emoji: '🔷',
    laps: 3,
    segmentMultiplier: 1.00,
    lengthMultiplier:  1.00,
    nodeSpacing:       8,
    controlPointMultiplier: 1.00,
    radiusMultiplier:       1.00,
  },
  2: {
    id: 2,
    name: 'Lang',
    emoji: '🔵',
    laps: 3,
    // Inhalt deutlich rauf, Größe nur moderat – so bleibt die Kurvendichte
    // (Kurven pro Meter) ähnlich wie Kurz/Mittel.
    segmentMultiplier: 1.55,
    lengthMultiplier:  1.10,
    nodeSpacing:       8,
    controlPointMultiplier: 1.55,
    radiusMultiplier:       1.10,
  },
  3: {
    id: 3,
    name: 'Sehr Lang',
    emoji: '🌐',
    laps: 4,
    // Sehr viel Inhalt: ~2× Sektoren, aber nur ~1.20× geometrische Größe.
    // Damit fühlt sich Sehr Lang wie eine echte Endurance-Strecke an,
    // nicht wie Mittel × 1.5.
    segmentMultiplier: 2.00,
    lengthMultiplier:  1.20,
    nodeSpacing:       8,
    controlPointMultiplier: 2.00,
    radiusMultiplier:       1.20,
  },
};

export const DEFAULT_LENGTH = 1;

export function getLength(id) {
  const key = (id == null) ? DEFAULT_LENGTH : id;
  return LENGTH[key] || LENGTH[DEFAULT_LENGTH];
}
