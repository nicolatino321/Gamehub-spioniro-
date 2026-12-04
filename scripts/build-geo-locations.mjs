#!/usr/bin/env node
/**
 * build-geo-locations.mjs – GeoGuessr-Ortspool prüfen und als SQL-Upsert bauen.
 *
 * Quelle der Wahrheit: games/geo/locations.js. Prüft: feste, eindeutige IDs, gültige Koordinaten,
 * bekannte Regionen, keine zwei Orte näher als 300 m, mindestens 200 Orte aus mindestens 60 Ländern.
 *
 * Aufruf:
 *   node scripts/build-geo-locations.mjs           # prüft + schreibt supabase/seed/geo_locations.sql
 *   node scripts/build-geo-locations.mjs --check   # prüft nur (CI), Exit 1 bei Fehlern/veralteter SQL
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const locations = require(join(ROOT, 'games', 'geo', 'locations.js'));
const Logic = require(join(ROOT, 'games', 'geo', 'logic.js'));
const spots = require(join(ROOT, 'games', 'geo', 'spots.js'));
const OUT = join(ROOT, 'supabase', 'seed', 'geo_locations.sql');
const REGIONS = new Set(['europe', 'asia', 'oceania', 'north-america', 'south-america', 'africa']);
const MIN_TOTAL = 200, MIN_COUNTRIES = 60;
const check = process.argv.includes('--check');

const errors = [];
const ids = new Set();
for (const l of locations) {
  if (!Number.isInteger(l.id) || l.id < 1) errors.push(`ungültige id: ${JSON.stringify(l)}`);
  if (ids.has(l.id)) errors.push(`doppelte id ${l.id}`);
  ids.add(l.id);
  if (!l.name || !l.country || typeof l.name !== 'string' || typeof l.country !== 'string') errors.push(`id ${l.id}: Name/Land fehlt`);
  if (!REGIONS.has(l.region)) errors.push(`id ${l.id}: unbekannte Region „${l.region}“`);
  if (!(Number.isFinite(l.lat) && Math.abs(l.lat) <= 90 && Number.isFinite(l.lng) && Math.abs(l.lng) <= 180)) errors.push(`id ${l.id}: ungültige Koordinaten`);
  if (/[|;]/.test(l.name + l.country)) errors.push(`id ${l.id}: Sonderzeichen`);
}
for (let i = 0; i < locations.length; i++) for (let j = i + 1; j < locations.length; j++) {
  const a = locations[i], b = locations[j];
  if (Logic.distanceM(a.lat, a.lng, b.lat, b.lng) < 300) errors.push(`${a.name} (${a.id}) und ${b.name} (${b.id}) liegen näher als 300 m`);
}
const countries = new Set(locations.map(l => l.country));
if (locations.length < MIN_TOTAL) errors.push(`Nur ${locations.length} Orte (mindestens ${MIN_TOTAL})`);
if (countries.size < MIN_COUNTRIES) errors.push(`Nur ${countries.size} Länder (mindestens ${MIN_COUNTRIES})`);
for (const l of spots) {
  if (!Logic.isSpot(l.id) || ids.has(l.id)) errors.push(`Zufallsstelle: ungültige oder doppelte id ${l.id}`);
  ids.add(l.id);
  if (!l.name || !countries.has(l.country) || !REGIONS.has(l.region)) errors.push(`Zufallsstelle ${l.id}: Name/Land/Region fehlt`);
  if (!(Number.isFinite(l.lat) && Math.abs(l.lat) <= 90 && Number.isFinite(l.lng) && Math.abs(l.lng) <= 180)) errors.push(`Zufallsstelle ${l.id}: ungültige Koordinaten`);
}
const all = locations.concat(spots);
if (errors.length) { console.error('✗ Ortspool fehlerhaft:\n  ' + errors.join('\n  ')); process.exit(1); }

const q = s => `'${String(s).replace(/'/g, "''")}'`;
const n = v => Number(v).toFixed(5);
const sql = `-- GENERIERT von scripts/build-geo-locations.mjs – nicht von Hand bearbeiten.
-- Quelle: games/geo/locations.js (${locations.length} Orte in ${countries.size} Ländern) + games/geo/spots.js (${spots.length} Zufallsstellen)
-- Setzt 73_geoguessr.sql voraus. Idempotent: Upsert + nicht mehr gelistete Orte werden deaktiviert.
begin;
insert into public.geo_locations(id, name, country, region, lat, lng, active, kind) values
${all.map(l => `  (${l.id}, ${q(l.name)}, ${q(l.country)}, ${q(l.region)}, ${n(l.lat)}, ${n(l.lng)}, true, '${l.kind === 'random' ? 'random' : 'town'}')`).join(',\n')}
on conflict (id) do update set name = excluded.name, country = excluded.country, region = excluded.region, lat = excluded.lat, lng = excluded.lng, active = true, kind = excluded.kind;
update public.geo_locations set active = false where not (id = any(array[${all.map(l => l.id).join(',')}]::integer[]));
commit;
`;
const summary = `${locations.length} Orte, ${countries.size} Länder, ${spots.length} Zufallsstellen`;
if (check) {
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== sql) { console.error('✗ supabase/seed/geo_locations.sql ist veraltet – node scripts/build-geo-locations.mjs ausführen'); process.exit(1); }
  console.log(`✓ Ortspool ok: ${summary}, SQL aktuell`);
} else {
  writeFileSync(OUT, sql);
  console.log(`✓ ${OUT.replace(ROOT, '.')} geschrieben: ${summary}`);
}
