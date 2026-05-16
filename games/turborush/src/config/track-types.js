/**
 * track-types.js – Streckenarten als Charakter-Profile.
 *
 * Jeder Typ hat:
 *   - generator:   'segment' (Standard) oder 'oval' (Fallback / Highspeed)
 *   - sizeScale:   Skaliert alle Längen/Radien des Difficulty-Presets
 *   - bias:        Verschiebt die Segment-Gewichte (multiplikativ, optional)
 *
 * Mit 'segment' funktioniert die Strecken-Charakteristik über bias, nicht
 * mehr über stretchX/stretchZ-Ellipsen.
 */

export const TRACK_TYPES = {
  classic: {
    id: 'classic',
    name: 'Klassisch',
    emoji: '🏁',
    generator: 'sector',
    sizeScale: 1.0,
    // Ausgewogene Mix aus allen Elementen
    bias: { straight: 1.0, curve: 1.0, sCurve: 1.0, chicane: 1.0, hairpin: 1.0, longCurve: 1.0 },
    banking: false,
  },
  flowing: {
    id: 'flowing',
    name: 'Fließend',
    emoji: '🌊',
    generator: 'sector',
    sizeScale: 1.15,
    // Lange, fließende Kurven – Suzuka/Spa-Feel. Weniger Zacken, mehr Flow.
    bias: { longCurve: 2.0, curve: 1.3, straight: 1.2, sCurve: 0.9, hairpin: 0.2, chicane: 0.3 },
    banking: false,
  },
  technical: {
    id: 'technical',
    name: 'Technisch',
    emoji: '🛠️',
    generator: 'sector',
    sizeScale: 0.92,
    // Haarnadeln, Chicanen, S-Kurven – Monaco/Macau-Feel. Enge, komplexe Strecke.
    bias: { hairpin: 2.0, chicane: 1.8, sCurve: 1.6, straight: 0.6, longCurve: 0.3, curve: 0.9 },
    banking: false,
  },
  oval: {
    id: 'oval',
    name: 'Oval',
    emoji: '🥚',
    generator: 'oval',
    sizeScale: 1.0,
    bias: null,
    banking: false,
  },
};

export const DEFAULT_TRACK_TYPE = 'classic';

export function getTrackType(id) {
  return TRACK_TYPES[id] || TRACK_TYPES[DEFAULT_TRACK_TYPE];
}

export function listTrackTypes() {
  return Object.values(TRACK_TYPES);
}
