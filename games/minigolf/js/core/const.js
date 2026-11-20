/**
 * const.js – gemeinsame Spielkonstanten (Physik, Generator, Darstellung).
 * Einheiten: 1 Einheit ≈ 0,5 m einer echten Minigolfbahn.
 */
export const GEN_VERSION = 1;      // erhöhen, sobald derselbe Seed eine andere Bahn ergibt
export const NET_PROTO = 1;        // Mehrspieler-Protokoll
export const DS = 0.25;            // Abstand der Mittellinien-Stützpunkte
export const R = 0.11;             // Ballradius
export const CUP_R = 0.2;          // Lochradius (arcade-freundlich ≈ 1,8 × Ball)
export const G = 14;               // Schwerkraft
export const VMAX = 11;            // maximale Abschlaggeschwindigkeit
export const WALL_H = 0.22;        // Bandenhöhe über der Spielfläche
export const WALL_HIGH = 0.5;      // erhöhte Banden (Landezonen)
export const CURB_W = 0.13;        // Bandenstärke (nur Darstellung)
export const CLEAR_OVER = 1.3;     // Mindest-Höhenabstand bei Überführungen
export const PHYS_DT = 1 / 120;    // fester Physik-Zeitschritt

export const DIFFS = [
  {
    id: 0, key: 'easy', name: 'Einfach', len: [13, 21], w: [2.8, 3.3], slope: 0.09, hair: false,
    obst: [1, 2], moving: [0, 0], zones: [0, 1], neck: 0, open: 0, gap: 0, maxStrokes: 6, solveLimit: 4, aim: 3.4, minGap: 0.9,
    arche: { straight: 3, scurve: 3, loop: 2, ramps: 2, split: 1.4, bridge: 2, tunnel: 1.5 },
  },
  {
    id: 1, key: 'medium', name: 'Mittel', len: [19, 28], w: [2.3, 2.8], slope: 0.15, hair: true,
    obst: [2, 3], moving: [0, 1], zones: [1, 2], neck: 0.25, open: 0, gap: 1, maxStrokes: 8, solveLimit: 6, aim: 2.4, minGap: 0.7,
    arche: { straight: 1.4, scurve: 2, serpentine: 2, loop: 1.5, spiral: 1.1, terraces: 1.6, ramps: 1.5, split: 2, tunnel: 1.2, bridge: 1.2, gauntlet: 1.4, teleport: 1.3, jump: 0.9 },
  },
  {
    id: 2, key: 'hard', name: 'Schwer', len: [24, 35], w: [1.9, 2.4], slope: 0.2, hair: true,
    obst: [3, 4], moving: [1, 2], zones: [1, 3], neck: 0.5, open: 0.4, gap: 2, maxStrokes: 10, solveLimit: 8, aim: 1.6, minGap: 0.55,
    arche: { straight: 1, scurve: 1.4, serpentine: 2, loop: 1.2, spiral: 1.5, terraces: 1.8, ramps: 1.5, split: 1.8, tunnel: 1, bridge: 1, gauntlet: 2, teleport: 1.4, jump: 2 },
  },
  {
    id: 3, key: 'extreme', name: 'Extrem', len: [28, 40], w: [1.6, 2.05], slope: 0.24, hair: true,
    obst: [4, 6], moving: [2, 3], zones: [2, 3], neck: 0.7, open: 0.6, gap: 2, maxStrokes: 12, solveLimit: 10, aim: 1.0, minGap: 0.42,
    arche: { scurve: 1, serpentine: 2, loop: 1, spiral: 1.6, terraces: 1.8, ramps: 1.2, split: 1.6, tunnel: 0.8, bridge: 0.8, gauntlet: 2.2, teleport: 1.4, jump: 2.4 },
  },
];

export const ARCHETYPES = {
  straight: 'Gerade mit Hindernissen', scurve: 'S-Kurve', serpentine: 'Serpentinen', loop: 'Kreisbahn',
  spiral: 'Spirale', terraces: 'Terrassen', ramps: 'Rampen & Wellen', jump: 'Sprungschanze', split: 'Zwei Wege',
  tunnel: 'Tunnel', bridge: 'Brücke', gauntlet: 'Hindernis-Parcours', teleport: 'Teleporter-Abkürzung',
};

/** Oberflächen: mu = Rollwiderstand (Verzögerung), drag = geschwindigkeitsabhängige Bremsung, rest = Haftschwelle. */
export const SURF = {
  green: { id: 0, mu: 1.5, drag: 0.1, rest: 0.95, name: 'Kunstrasen' },
  sand: { id: 1, mu: 5.2, drag: 1.4, rest: 3.0, name: 'Sand' },
  ice: { id: 2, mu: 0.32, drag: 0.02, rest: 0.42, name: 'Eis' },
  wood: { id: 3, mu: 1.65, drag: 0.1, rest: 1.0, name: 'Holz' },
  stone: { id: 4, mu: 1.4, drag: 0.09, rest: 0.95, name: 'Stein' },
};
export const SURF_BY_ID = Object.values(SURF);
