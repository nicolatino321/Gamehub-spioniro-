/**
 * const.js – gemeinsame Spielkonstanten (Physik, Generator, Darstellung).
 * Einheiten: 1 Einheit ≈ 0,5 m einer echten Minigolfbahn.
 */
export const GEN_VERSION = 11;     // erhöhen, sobald derselbe Seed eine andere Bahn ergibt (11: abwechslungsreicher – Elementmix je Bahn, Gedächtnis über die Match-Bahnen, weniger Steilkurven · 6: Höhenführung, Überführungen, Weltenstil · 7: Eis/offene Kanten nur eben, sanfterer Hang · 8: Hindernisse folgen der Schräge · 9: nur lohnende Abkürzungen · 10: glatte Bahnfläche + Abheben per Vorausschau, der Löser rechnet damit)
export const NET_PROTO = 2;        // Mehrspieler-Protokoll (2: Fortschritt mit Sequenznummer + Bestätigung, Host-Epoche)
export const DS = 0.25;            // Abstand der Mittellinien-Stützpunkte
export const R = 0.11;             // Ballradius
export const CUP_R = 0.2;          // Lochradius (arcade-freundlich ≈ 1,8 × Ball)
export const G = 14;               // Schwerkraft
// Hangabtrieb auf der Bahn (Anteil der Schwerkraft entlang der Schräge): Echte Minigolfbahnen sind flacher als unsere hügeligen
// Bahnen. Mit dem vollen Wert bleibt der Ball auf Steigungen über ~0,27 nicht liegen und rollt den ganzen Hang zurück, bergab
// wird er unkontrollierbar schnell. 0,7: Der Ball bleibt auf jeder Bahnsteigung (bis ~0,38) liegen, Gefälle bleibt spürbar.
export const SLOPE_K = 0.7;
export const VMAX = 11;            // maximale Abschlaggeschwindigkeit
export const WALL_H = 0.22;        // Bandenhöhe über der Spielfläche
export const WALL_HIGH = 0.5;      // erhöhte Banden (Landezonen)
export const CURB_W = 0.13;        // Bandenstärke (nur Darstellung)
export const CLEAR_OVER = 1.3;     // Mindest-Höhenabstand bei Überführungen
export const PHYS_DT = 1 / 120;    // fester Physik-Zeitschritt

export const DIFFS = [
  {
    id: 0, key: 'easy', name: 'Einfach', len: [17, 26], w: [2.8, 3.3], slope: 0.115, hair: false,
    obst: [2, 3], moving: [0, 0], zones: [0, 1], neck: 0, open: 0, gap: 0, maxStrokes: 7, solveLimit: 5, aim: 3.4, minGap: 0.9,
    arche: { straight: 2, scurve: 3, loop: 2, ramps: 2.4, split: 1.4, bridge: 2, tunnel: 1.5, banked: 1.0, crossover: 1.4 },
  },
  {
    id: 1, key: 'medium', name: 'Mittel', len: [24, 34], w: [2.3, 2.8], slope: 0.165, hair: true,
    obst: [3, 5], moving: [0, 1], zones: [1, 2], neck: 0.25, open: 0, gap: 1, maxStrokes: 9, solveLimit: 7, aim: 2.4, minGap: 0.7,
    arche: { straight: 1, scurve: 2, serpentine: 2, loop: 1.5, spiral: 1.3, terraces: 1.6, ramps: 1.8, split: 2, tunnel: 1.2, bridge: 1.2, gauntlet: 1.4, jump: 0.9, uturn: 1.6, banked: 1.1, crossover: 2 },
  },
  {
    id: 2, key: 'hard', name: 'Schwer', len: [30, 43], w: [1.9, 2.4], slope: 0.21, hair: true,
    obst: [4, 6], moving: [1, 2], zones: [1, 3], neck: 0.5, open: 0.4, gap: 2, maxStrokes: 11, solveLimit: 9, aim: 1.6, minGap: 0.55,
    arche: { straight: 0.8, scurve: 1.4, serpentine: 2, loop: 1.2, spiral: 1.6, terraces: 1.8, ramps: 1.6, split: 1.8, tunnel: 1, bridge: 1, gauntlet: 2, jump: 2, uturn: 1.8, banked: 1.1, crossover: 2 },
  },
  {
    id: 3, key: 'extreme', name: 'Extrem', len: [35, 48], w: [1.6, 2.05], slope: 0.24, hair: true,
    obst: [5, 8], moving: [2, 3], zones: [2, 3], neck: 0.7, open: 0.6, gap: 2, maxStrokes: 13, solveLimit: 11, aim: 1.0, minGap: 0.42,
    arche: { scurve: 1, serpentine: 2, loop: 1, spiral: 1.7, terraces: 1.8, ramps: 1.4, split: 1.6, tunnel: 0.8, bridge: 0.8, gauntlet: 2.2, jump: 2.4, uturn: 1.8, banked: 1.0, crossover: 2 },
  },
];

export const ARCHETYPES = {
  straight: 'Gerade mit Hindernissen', scurve: 'S-Kurve', serpentine: 'Serpentinen', loop: 'Kreisbahn',
  spiral: 'Spirale', terraces: 'Terrassen', ramps: 'Rampen & Wellen', jump: 'Sprungschanze', split: 'Zwei Wege',
  tunnel: 'Tunnel', bridge: 'Brücke', gauntlet: 'Hindernis-Parcours', teleport: 'Teleporter-Abkürzung', uturn: 'U-Kurve mit Rampe', banked: 'Steilkurven',
  crossover: 'Überführung',
};

/** Oberflächen: mu = Rollwiderstand (Verzögerung), drag = geschwindigkeitsabhängige Bremsung, rest = Haftschwelle. */
export const SURF = {
  green: { id: 0, mu: 1.5, drag: 0.1, rest: 3.7, name: 'Kunstrasen' },
  sand: { id: 1, mu: 5.2, drag: 1.4, rest: 6.0, name: 'Sand' },
  ice: { id: 2, mu: 0.32, drag: 0.02, rest: 0.42, name: 'Eis' },
  wood: { id: 3, mu: 1.65, drag: 0.1, rest: 3.7, name: 'Holz' },
  stone: { id: 4, mu: 1.4, drag: 0.09, rest: 3.6, name: 'Stein' },
};
export const SURF_BY_ID = Object.values(SURF);
