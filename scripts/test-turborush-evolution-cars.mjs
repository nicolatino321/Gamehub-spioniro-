/** Turbo Rush Evolution: fünf Autos, alle mit identischen Fahrwerten (Coupé). node scripts/test-turborush-evolution-cars.mjs */
const { CAR_TYPES, CAR_STATS, deriveSpec, carType } = await import(new URL('../games/turborush-evolution/js/physics/cars.js', import.meta.url).href);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
ok(CAR_TYPES.length === 5, 'fünf Autos');
ok(new Set(CAR_TYPES.map(c => c.id)).size === 5, 'Auto-IDs verschieden');
for (const d of [0, 1, 2, 3]) {
  const ref = JSON.stringify(deriveSpec('coupe', d));
  ok(CAR_TYPES.every(c => JSON.stringify(deriveSpec(c.id, d)) === ref), `alle Autos fahren wie das Coupé (Schwierigkeit ${d})`);
}
ok(CAR_STATS.speed === 5 && CAR_STATS.accel === 2 && CAR_STATS.handling === 3 && CAR_STATS.weight === 2 && CAR_STATS.offroad === 1, 'Werte entsprechen dem bisherigen Coupé');
ok(carType('sedan').id === 'hatch' && carType('pickup').id === 'monster', 'alte Auto-IDs werden übernommen');
ok(JSON.stringify(deriveSpec('sedan', 1)) === JSON.stringify(deriveSpec('coupe', 1)), 'alte IDs fahren ebenfalls wie das Coupé');
console.log(fails ? `${fails} fehlgeschlagen` : 'alle bestanden');
process.exit(fails ? 1 : 0);
