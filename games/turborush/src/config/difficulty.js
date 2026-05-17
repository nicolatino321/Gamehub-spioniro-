/**
 * difficulty.js – Schwierigkeits-Presets für den Track-Generator.
 *
 * Die Schwierigkeit verändert die SEGMENT-VERTEILUNG (Geraden- vs.
 * Kurvenanteil, Kurvenradien, Häufigkeit von S-Kurven / Haarnadeln /
 * technischen Sektionen) UND die Streckenbreite, sodass man Einfach
 * von Extrem auf den ersten Blick unterscheiden kann:
 *
 *   Einfach  – breit, weite Bögen, ruhiger Flow, fast keine Hairpins
 *   Mittel   – ausgewogen, erste technische Passagen
 *   Schwer   – deutlich mehr S-Kurven, mehr Hairpins, weniger Geraden
 *   Extrem   – höchste Kurvendichte, mehrere Hairpins, kurze Reaktionen
 *
 * Alle Werte sind in Welt-Einheiten (Meter / Bogenmaß), nicht in
 * relativen Multiplikatoren – damit sie direkt aussagekräftig sind.
 *
 * ── curveConfig ──
 * Pro Schwierigkeit wird zusätzlich ein curveConfig definiert. Es teilt
 * Kurven in drei Buckets (easy/medium/hard) und steuert:
 *   weight        : relative Häufigkeit dieses Buckets (Anteile, summieren
 *                   müssen nicht 1 ergeben – werden im Sampling normalisiert)
 *   minLateral    : Mindest-Lateral-Auslenkung der Bezier-Kurve, ANTEILIG zur
 *                   Sektorlänge (0..0.6). Höher = engerer Bogen.
 *   maxLateral    : Maximale Lateral-Auslenkung (anteilig zur Sektorlänge).
 *   minAngle      : Mindest-Heading-Change in Grad, der durch den Bucket
 *                   typischerweise erzeugt wird (informativ, beeinflusst
 *                   Hairpin-Häufigkeit).
 *   maxAngle      : Max-Heading-Change in Grad.
 *
 * Sektor-Charaktere werden den Buckets zugeordnet:
 *   easy   → fast, flow, mixed
 *   medium → flow, tech, mixed
 *   hard   → tech, hairpin
 * Der Generator wählt zuerst einen Bucket nach Gewicht, dann einen
 * Charakter aus den passenden Charakteren.
 */

export const DIFFICULTY = {
  0: {
    id: 0,
    name: 'Einfach',
    emoji: '🟢',
    roadWidth: 24,                // wirklich breit, viel Fehlertoleranz
    speedMultiplier: 0.82,

    startStraightLength:  85,
    finishStraightLength: 60,

    minStraightLength: 35,
    maxStraightLength: 95,

    minCornerRadius: 42,          // weite Radien (= sanft)
    maxCornerRadius: 105,

    maxHeadingChange: 1.55,       // ~89°

    // Stark geraden-/flow-lastig, kaum technische Passagen.
    weights: {
      straight: 1.50,
      curve:    1.20,
      sCurve:   0.30,
      hairpin:  0.08,
      chicane:  0.18,
      longCurve:0.80,
    },

    curveConfig: {
      easy:   { weight: 0.70, minLateral: 0.05, maxLateral: 0.14, minAngle: 15, maxAngle: 45 },
      medium: { weight: 0.28, minLateral: 0.10, maxLateral: 0.22, minAngle: 40, maxAngle: 80 },
      hard:   { weight: 0.02, minLateral: 0.18, maxLateral: 0.30, minAngle: 75, maxAngle: 110 },
    },
    obstacleConfig: { min: 2, max: 5 },

    targetSegments: 12,
    minPointSpacing: 1.85,
    smoothingStrength: 0.20,
  },

  1: {
    id: 1,
    name: 'Mittel',
    emoji: '🟡',
    roadWidth: 19,
    speedMultiplier: 1.00,

    startStraightLength:  75,
    finishStraightLength: 55,

    minStraightLength: 25,
    maxStraightLength: 75,

    minCornerRadius: 32,
    maxCornerRadius: 85,

    maxHeadingChange: 2.00,       // ~115°

    weights: {
      straight: 0.85,
      curve:    1.20,
      sCurve:   0.75,
      hairpin:  0.32,
      chicane:  0.55,
      longCurve:0.55,
    },

    curveConfig: {
      easy:   { weight: 0.40, minLateral: 0.06, maxLateral: 0.16, minAngle: 18, maxAngle: 50 },
      medium: { weight: 0.45, minLateral: 0.14, maxLateral: 0.26, minAngle: 45, maxAngle: 90 },
      hard:   { weight: 0.15, minLateral: 0.22, maxLateral: 0.36, minAngle: 80, maxAngle: 125 },
    },
    obstacleConfig: { min: 6, max: 10 },

    targetSegments: 18,
    minPointSpacing: 1.6,
    smoothingStrength: 0.16,
  },

  2: {
    id: 2,
    name: 'Schwer',
    emoji: '🟠',
    roadWidth: 16,
    speedMultiplier: 1.15,

    startStraightLength:  65,
    finishStraightLength: 50,

    minStraightLength: 18,
    maxStraightLength: 58,

    minCornerRadius: 24,
    maxCornerRadius: 68,

    maxHeadingChange: 2.40,       // ~138°

    // Deutlich mehr S-Kurven & Hairpins, weniger Geraden.
    weights: {
      straight: 0.50,
      curve:    1.00,
      sCurve:   1.40,
      hairpin:  0.95,
      chicane:  1.00,
      longCurve:0.35,
    },

    curveConfig: {
      easy:   { weight: 0.18, minLateral: 0.08, maxLateral: 0.18, minAngle: 22, maxAngle: 55 },
      medium: { weight: 0.42, minLateral: 0.18, maxLateral: 0.32, minAngle: 55, maxAngle: 105 },
      hard:   { weight: 0.40, minLateral: 0.28, maxLateral: 0.44, minAngle: 95, maxAngle: 145 },
    },
    obstacleConfig: { min: 12, max: 18 },

    targetSegments: 24,
    minPointSpacing: 1.5,
    smoothingStrength: 0.14,
  },

  3: {
    id: 3,
    name: 'Extrem',
    emoji: '🔴',
    // Etwas weniger schmal als ursprünglich (14 → 15), damit das Auto in
    // engen Kurven nicht in den Curbs klemmt. Schwierigkeit kommt aus
    // Kurvendichte, nicht aus Engstellen.
    roadWidth: 15,
    speedMultiplier: 1.30,

    startStraightLength:  55,
    finishStraightLength: 45,

    minStraightLength: 14,
    maxStraightLength: 45,

    // Mindestradius bleibt fahrbar (carRadius=2.05). 22m ist absolutes
    // Minimum bei moderaten Geschwindigkeiten.
    minCornerRadius: 22,
    maxCornerRadius: 55,

    maxHeadingChange: 2.70,       // ~155°

    // Extrem viele technische Passagen, regelmäßig Hairpins.
    weights: {
      straight: 0.30,
      curve:    0.80,
      sCurve:   1.65,
      hairpin:  1.65,
      chicane:  1.40,
      longCurve:0.20,
    },

    curveConfig: {
      easy:   { weight: 0.08, minLateral: 0.10, maxLateral: 0.20, minAngle: 25, maxAngle: 60 },
      medium: { weight: 0.37, minLateral: 0.22, maxLateral: 0.36, minAngle: 65, maxAngle: 115 },
      hard:   { weight: 0.55, minLateral: 0.34, maxLateral: 0.50, minAngle: 110, maxAngle: 160 },
    },
    obstacleConfig: { min: 20, max: 28 },

    targetSegments: 28,
    minPointSpacing: 1.45,
    smoothingStrength: 0.12,
  },
};

export const DEFAULT_DIFFICULTY = 1;

export function getDifficulty(id) {
  const key = (id == null) ? DEFAULT_DIFFICULTY : id;
  return DIFFICULTY[key] || DIFFICULTY[DEFAULT_DIFFICULTY];
}
