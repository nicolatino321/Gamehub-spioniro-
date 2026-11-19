/**
 * cars.js – Turbo Rush: ein einziger Rennwagen (wie im Original), nur die Farbe
 * ist frei wählbar. Fahrstil „race“: viel Grip, kein Drift-Knopf, Rutschen über
 * Bremsen + Einlenken (siehe vehicle.js).
 */
export const CAR_TYPES = [
  {
    id: 'racer', name: 'Turbo-Renner', kind: 'Rennwagen',
    desc: 'Leicht, schnell und direkt – Zeit holst du über die Linie.',
    stats: { speed: 5, accel: 4, handling: 4, weight: 2, offroad: 2 },
  },
];

export const CAR_COLORS = [
  { id: 'red', hex: 0xd9473f, name: 'Rennrot' },
  { id: 'orange', hex: 0xe8803a, name: 'Orange' },
  { id: 'yellow', hex: 0xe9be3c, name: 'Gelb' },
  { id: 'green', hex: 0x4c9e5a, name: 'Grün' },
  { id: 'teal', hex: 0x2fa3a0, name: 'Petrol' },
  { id: 'blue', hex: 0x3b6fd1, name: 'Blau' },
  { id: 'violet', hex: 0x7a55c8, name: 'Violett' },
  { id: 'pink', hex: 0xd8558e, name: 'Pink' },
  { id: 'white', hex: 0xeceae4, name: 'Weiß' },
  { id: 'graphite', hex: 0x3b3f48, name: 'Graphit' },
  { id: 'sand', hex: 0xc9ad84, name: 'Sand' },
  { id: 'mint', hex: 0x86cdb0, name: 'Mint' },
];

export function carType(id) {
  return CAR_TYPES.find(c => c.id === id) || CAR_TYPES[0];
}

/** Tempo-Klasse je Schwierigkeit: schwerere Strecken werden schneller gefahren. */
export const SPEED_CLASS = [0.92, 1.0, 1.06, 1.12];

export function deriveSpec(typeId, difficulty = 1) {
  const cls = SPEED_CLASS[difficulty] ?? 1;
  return {
    style: 'race',
    vmax: 44 * cls,                     // ≈ 158 km/h auf „Mittel“
    accel: 21 * Math.sqrt(cls),
    turn: 2.05,
    grip: 11.5,
    mass: 1,
    offroad: 0.62,
    driftCharge: 1,
    airControl: 0.9,
  };
}
