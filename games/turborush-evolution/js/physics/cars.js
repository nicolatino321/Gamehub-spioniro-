/**
 * cars.js – Fahrzeugtypen (reine Daten). Werte 1–5 für die Anzeige; die
 * Physik leitet daraus ihre Kennzahlen ab (vehicle.js → deriveSpec).
 * Bewusst nur fünf Alltagsautos mit klar unterscheidbarem Charakter.
 */
export const CAR_TYPES = [
  {
    id: 'hatch', name: 'Flitzer', kind: 'Kompaktwagen',
    desc: 'Klein, spritzig und wendig. Ideal für enge Kurven und schnelle Drifts.',
    stats: { speed: 2, accel: 5, handling: 5, weight: 1, offroad: 3 },
  },
  {
    id: 'sedan', name: 'Limousine', kind: 'Mittelklasse',
    desc: 'Der Allrounder: ausgewogen in allem, ohne echte Schwäche.',
    stats: { speed: 3, accel: 3, handling: 4, weight: 3, offroad: 2 },
  },
  {
    id: 'coupe', name: 'Coupé', kind: 'Sportcoupé',
    desc: 'Höchstes Tempo auf der Geraden, braucht aber Anlauf und eine saubere Linie.',
    stats: { speed: 5, accel: 2, handling: 3, weight: 2, offroad: 1 },
  },
  {
    id: 'pickup', name: 'Pickup', kind: 'Geländewagen',
    desc: 'Schwer und robust: schiebt andere beiseite, verliert abseits der Straße kaum Tempo.',
    stats: { speed: 3, accel: 2, handling: 2, weight: 5, offroad: 5 },
  },
  {
    id: 'van', name: 'Kleinbus', kind: 'Lieferwagen',
    desc: 'Gutmütig und stabil in der Luft. Drifts laden besonders schnell auf.',
    stats: { speed: 3, accel: 3, handling: 3, weight: 4, offroad: 3, drift: 1 },
  },
];

export const CAR_COLORS = [
  { id: 'red', hex: 0xd9473f, name: 'Kirschrot' },
  { id: 'orange', hex: 0xe8803a, name: 'Orange' },
  { id: 'yellow', hex: 0xe9be3c, name: 'Senfgelb' },
  { id: 'green', hex: 0x4c9e5a, name: 'Tannengrün' },
  { id: 'teal', hex: 0x2fa3a0, name: 'Petrol' },
  { id: 'blue', hex: 0x3b6fd1, name: 'Königsblau' },
  { id: 'violet', hex: 0x7a55c8, name: 'Violett' },
  { id: 'pink', hex: 0xd8558e, name: 'Beere' },
  { id: 'white', hex: 0xeceae4, name: 'Perlweiß' },
  { id: 'graphite', hex: 0x3b3f48, name: 'Graphit' },
  { id: 'sand', hex: 0xc9ad84, name: 'Sand' },
  { id: 'mint', hex: 0x86cdb0, name: 'Mint' },
];

export function carType(id) {
  return CAR_TYPES.find(c => c.id === id) || CAR_TYPES[0];
}

/** Rennklasse je Schwierigkeit (wie Hubraumklassen): mehr Tempo auf schwereren Strecken. */
export const SPEED_CLASS = [0.9, 1.0, 1.06, 1.11];

export function deriveSpec(typeId, difficulty = 1) {
  const s = carType(typeId).stats;
  const cls = SPEED_CLASS[difficulty] ?? 1;
  return {
    vmax: (31.5 + s.speed * 1.15) * cls,
    accel: (12.5 + s.accel * 2.3) * Math.sqrt(cls),
    turn: 1.62 + s.handling * 0.1,
    grip: 7.5 + s.handling * 0.9,
    mass: 0.85 + s.weight * 0.2,
    offroad: 0.48 + s.offroad * 0.065,
    driftCharge: 1 + (s.drift || 0) * 0.18 + (s.handling - 3) * 0.03,
    airControl: 1 - (s.weight - 3) * 0.06,
  };
}
