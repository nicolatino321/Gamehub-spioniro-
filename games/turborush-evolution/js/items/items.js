/**
 * items.js – Item-Definitionen und faire, positionsabhängige Verteilung (rein).
 *
 * p = Platzierungsanteil: 0 = Führender, 1 = Letzter. Vorne gibt es eher
 * Verteidigung (Ölfleck, Schutzblase, Schockpuck), hinten eher Aufholhilfen
 * (Nitro ×3, Windmagnet, Suchdrohne) – der Orbitalstrahl nur im hinteren
 * Feld. Fahrerisches Können bleibt entscheidend: kein Item macht unbesiegbar,
 * fast alles lässt sich ausweichen oder mit der Schutzblase abfangen.
 */
export const ITEMS = {
  nitro:  { id: 'nitro',  name: 'Nitro',        uses: 1, desc: 'Kurzer, kräftiger Schub.' },
  nitro3: { id: 'nitro3', name: 'Nitro ×3',     uses: 3, desc: 'Drei Schübe zum Einteilen.' },
  puck:   { id: 'puck',   name: 'Schockpuck',   uses: 1, desc: 'Gleitet geradeaus, prallt von Banden ab. Mit Bremse nach hinten.' },
  drone:  { id: 'drone',  name: 'Suchdrohne',   uses: 1, desc: 'Fliegt die Strecke entlang zum nächsten Auto vor dir.' },
  oil:    { id: 'oil',    name: 'Ölfleck',      uses: 1, desc: 'Wird hinter dir abgelegt. Wer drüberfährt, dreht sich.' },
  shield: { id: 'shield', name: 'Schutzblase',  uses: 1, desc: 'Fängt den nächsten Treffer ab (8 s).' },
  magnet: { id: 'magnet', name: 'Windmagnet',   uses: 1, desc: 'Zieht dich mit Schub zum Auto vor dir und schubst es beiseite.' },
  spring: { id: 'spring', name: 'Sprungfeder',  uses: 1, desc: 'Hoher Satz nach vorn – überspringt Fallen und Geschosse.' },
  beam:   { id: 'beam',   name: 'Orbitalstrahl', uses: 1, desc: 'Trifft nach kurzer Warnung den Führenden.' },
};
export const ITEM_IDS = Object.keys(ITEMS);

export function itemWeights(p, mode = 'normal', fieldSize = 8) {
  const q = Math.max(0, Math.min(1, p));
  const w = {
    nitro: 10 + 12 * q,
    nitro3: q > 0.3 ? 20 * q * q : 0,
    puck: 26 - 10 * q,
    drone: q > 0.05 ? 4 + 15 * q : 0,
    oil: 26 - 20 * q,
    shield: 17 - 9 * q,
    magnet: 2 + 13 * q,
    spring: 10 - 4 * q,
    beam: q > 0.6 && fieldSize > 2 ? 9 * (q - 0.6) / 0.4 : 0,
  };
  if (mode === 'chaos') { w.puck *= 1.4; w.drone *= 1.6; w.beam *= 1.6; w.oil *= 1.2; w.shield *= 0.7; }
  if (fieldSize <= 1) { w.drone = 0; w.magnet = 0; w.beam = 0; w.puck *= 0.5; }
  return w;
}

export function rollItem(rng, p, mode, fieldSize) {
  const w = itemWeights(p, mode, fieldSize);
  let sum = 0;
  for (const k in w) sum += w[k];
  let r = rng() * sum;
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'nitro';
}
