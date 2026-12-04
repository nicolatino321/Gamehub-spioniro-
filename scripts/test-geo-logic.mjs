// GeoGuessr: Spiellogik ohne Browser (läuft auch im CI-Check).
// Entfernung (Haversine), Punkteformel (Grenzen, Monotonie, Werte = SQL-Formel), Formatierung, Kandidatenauswahl
// ohne Dopplungen, Rundenfolge mit übersprungenen Orten, Speicherformat, Ortspool + Seed-SQL aktuell.
// Aufruf: node scripts/test-geo-logic.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const L = require('../games/geo/logic.js');
const Pool = require('../games/geo/locations.js');
const ok = m => console.log('✓ ' + m);

// ── Entfernung ────────────────────────────────────────────────────────────────
const km = (a, b) => L.distanceM(a[0], a[1], b[0], b[1]) / 1000;
assert.ok(Math.abs(km([52.5170, 13.3888], [48.8606, 2.3376]) - 878) < 3, 'Berlin–Paris ≈ 878 km');
assert.ok(Math.abs(km([40.7580, -73.9855], [51.5080, -0.1281]) - 5570) < 15, 'New York–London ≈ 5570 km');
assert.ok(Math.abs(km([0, 0], [0, 180]) - 20015) < 5, 'halber Erdumfang');
assert.equal(L.distanceM(10, 10, 10, 10), 0);
const wrapA = km([-33.8610, 151.2110], [-33.8610, -151.2110]), wrapB = km([-33.8610, 151.2110], [-33.8610, 208.7890]);
assert.ok(Math.abs(wrapA - wrapB) < 0.001 && wrapA > 4000 && wrapA < 5500, 'über die Datumsgrenze (kurzer Weg)');
ok('Haversine: Berlin–Paris, New York–London, Antipoden, Datumsgrenze');

// ── Punkte ────────────────────────────────────────────────────────────────────
assert.equal(L.points(0), 5000); assert.equal(L.points(25), 5000); assert.equal(L.points(26), 5000);
assert.equal(L.points(1000), 4997);
assert.equal(L.points(1500 * 1000), 1839);                          // e^-1
assert.equal(L.points(878 * 1000), 2785);
assert.equal(L.points(20000 * 1000), 0);
assert.equal(L.points(-5), 5000); assert.equal(L.points(NaN), 5000);
let prev = 5000;
for (let d = 0; d <= 20000000; d += 25000) { const p = L.points(d); assert.ok(p <= prev && p >= 0 && p <= 5000, `monoton bei ${d}`); prev = p; }
assert.equal(L.MAX_GAME, 25000);
// SQL spiegelt dieselbe Formel (Konstanten im Schema)
const sql = readFileSync(new URL('../supabase/schema/73_geoguessr.sql', import.meta.url), 'utf8');
assert.ok(/p_dist_m <= 25 then 5000/.test(sql) && /5000 \* pg_catalog\.exp\(-\(p_dist_m \/ 1000\) \/ 1500\)/.test(sql), 'SQL-Formel weicht ab');
assert.ok(/6371\.0088/.test(sql), 'Erdradius in SQL');
assert.ok(/<= 1500/.test(sql), 'Panorama-Toleranz 1500 m in SQL');
ok('Punkte: 5000 bis 25 m, e^(−km/1500), monoton fallend, 0 bei 20.000 km, Formel = SQL');

// ── Formatierung ──────────────────────────────────────────────────────────────
assert.equal(L.formatDistance(534), '534 m'); assert.equal(L.formatDistance(999.4), '999 m');
assert.equal(L.formatDistance(4321), '4,3 km'); assert.equal(L.formatDistance(878123), '878 km');
assert.equal(L.formatDistance(12345678), '12.346 km'); assert.equal(L.formatPoints(24999), '24.999');
ok('Formatierung: Meter, Kilometer mit Komma, Tausenderpunkte');

// ── Kandidaten ────────────────────────────────────────────────────────────────
let seed = 7; const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (let i = 0; i < 50; i++) {
  const c = L.pickCandidates(Pool, 10, rng);
  assert.equal(c.length, 10); assert.equal(new Set(c.map(x => x.id)).size, 10, 'doppelte Orte');
  const countries = new Set(c.map(x => Pool.find(p => p.id === x.id).country));
  assert.equal(countries.size, 10, 'Kandidaten aus 10 Ländern');
  c.forEach(x => assert.ok(Number.isFinite(x.lat) && Number.isFinite(x.lng) && !('name' in x), 'Kandidat trägt Name/Land (Hinweis)'));
}
ok('Kandidaten: 10 verschiedene Orte aus 10 Ländern, ohne Namen im Plan');

// ── Zufallsversatz (= private.geo_offset in 73_geoguessr.sql) ───────────────────
{
  const { createHash } = await import('node:crypto');
  const off = (s, lat, lng, mx) => { const h = createHash('md5').update(s).digest('hex'); return L.offsetPoint(lat, lng, parseInt(h.slice(0, 7), 16) / 268435455, parseInt(h.slice(7, 14), 16) / 268435455, mx); };
  // Werte aus der SQL-Funktion (Postgres 17, 2026-11-16) – JS muss identisch rechnen
  const sql = [['daily:2026-11-16:19', 51.508, -0.1281, 35, 51.524727, 0.337879], ['game:abc:31', 64.1455, -21.927, 35, 64.071608, -21.585489],
    ['x:1', -36.85, 174.76, 35, -36.649631, 174.872708], ['x:2', 65.0, 179.99, 35, 65.144812, -179.674636], ['x:3', 49.6116, 6.13, 10, 49.542281, 6.129493]];
  sql.forEach(([s, lat, lng, mx, elat, elng]) => { const o = off(s, lat, lng, mx); assert.ok(Math.abs(o.lat - elat) < 1e-6 && Math.abs(o.lng - elng) < 1e-6, 'Versatz ≠ SQL: ' + s); });
  for (let i = 0; i < 2000; i++) {
    const p = L.offsetPoint(48 + rng() * 10, -179.9 + rng() * 359.8, rng(), rng());
    const d = L.distanceM(p.lat, p.lng, p.lat, p.lng); assert.equal(d, 0);
    assert.ok(p.lng >= -180 && p.lng <= 180, 'Längengrad außerhalb ±180');
  }
  const a = L.pickCandidates(Pool, 10, rng), b = L.pickCandidates(Pool, 10, rng);
  a.forEach(x => { const c = Pool.find(p => p.id === x.id).country, hi = L.maxOffsetKm(c), km = L.distanceM(x.lat, x.lng, x.clat, x.clng) / 1000; assert.ok(km >= Math.min(L.OFFSET_MIN_KM, hi / 4) - 0.01 && km <= hi + 0.01, 'Versatz außerhalb des Radius: ' + km + ' km in ' + c); });
  assert.equal(L.maxOffsetKm('Luxemburg'), 10); assert.equal(L.maxOffsetKm('Frankreich'), 35); assert.equal(L.placeName('Lyon'), 'Nähe Lyon');
  assert.notDeepEqual(a.map(x => [x.lat, x.lng]), b.map(x => [x.lat, x.lng]), 'zwei Partien mit identischen Punkten');
  // Ziel: Panorama am Zufallspunkt oder am Pool-Ort zählt, weiter weg nicht
  const c0 = a[0];
  assert.deepEqual(L.target(c0, { lat: c0.lat + 0.005, lng: c0.lng }), { lat: c0.lat + 0.005, lng: c0.lng });
  assert.deepEqual(L.target(c0, { lat: c0.clat + 0.005, lng: c0.clng }), { lat: c0.clat + 0.005, lng: c0.clng });
  assert.deepEqual(L.target(c0, { lat: c0.lat + 0.05, lng: c0.lng }), { lat: c0.lat + 0.05, lng: c0.lng }, 'Bild 5,5 km neben dem Zufallspunkt (Suchradius 6 km) zählt');
  assert.deepEqual(L.target(c0, { lat: c0.lat + 1, lng: c0.lng }), { lat: c0.lat, lng: c0.lng });
  assert.equal(L.sanitizeGame({ plan: [c0] }).plan[0].clat, c0.clat, 'clat geht beim Speichern verloren');
}
ok('Zufallsversatz: 1–35 km (Kleinstaaten weniger), JS = SQL, Datumsgrenze, jede Partie eigene Punkte, Rückfall auf Pool-Ort');

// ── Partie: Rundenfolge, Überspringen, lokale Wertung ────────────────────────
const plan = L.pickCandidates(Pool, 10, rng);
const g = L.newGame({ mode: 'free', official: false, plan });
assert.equal(L.nextCandidate(g).id, plan[0].id);
g.skipped.push(plan[0].id);
assert.equal(L.nextCandidate(g).id, plan[1].id, 'nach Überspringen rückt der nächste nach');
const loc1 = Pool.find(p => p.id === plan[1].id);
const r1 = L.applyGuess(g, loc1, { lat: loc1.lat, lng: loc1.lng }, { lat: loc1.lat + 0.001, lng: loc1.lng }, '2026-11-14T10:00:00Z');
assert.equal(r1.n, 1); assert.ok(r1.dist_m > 100 && r1.dist_m < 120, 'Ziel = Panorama-Position (111 m)'); assert.equal(r1.points, 5000);
assert.equal(r1.name, loc1.name); assert.equal(g.score, 5000); assert.equal(L.nextCandidate(g).id, plan[2].id);
// Panorama zu weit weg → gespeicherter Ort zählt
const loc2 = Pool.find(p => p.id === plan[2].id);
const r2 = L.applyGuess(g, loc2, { lat: plan[2].lat, lng: plan[2].lng }, { lat: loc2.lat + 1, lng: loc2.lng });
assert.equal(r2.dist_m, 0); assert.equal(r2.points, 5000);
for (let i = 3; i <= 5; i++) { const lc = Pool.find(p => p.id === plan[i].id); L.applyGuess(g, lc, { lat: 0, lng: 0 }, null); }
{ // Ohne Wertung zählt das gezeigte Bild am Zufallspunkt, nicht die Stadtmitte
  const lg = L.newGame({ plan: L.pickCandidates(Pool, 5, rng) }), p = lg.plan[0], town = Pool.find(x => x.id === p.id);
  const r = L.applyGuess(lg, town, { lat: p.lat, lng: p.lng }, { lat: p.lat, lng: p.lng });
  assert.equal(r.dist_m, 0, 'Ziel ist nicht der gezeigte Punkt'); assert.deepEqual([r.lat, r.lng, r.name], [p.lat, p.lng, town.name]);
}
assert.equal(g.status, 'finished'); assert.equal(g.rounds.length, 5); assert.equal(L.nextCandidate(g).id, plan[6].id);
assert.equal(g.score, g.rounds.reduce((s, r) => s + r.points, 0)); assert.ok(g.score <= 25000);
assert.equal(L.roundsLeft(g), 0);
ok('Partie: Reihenfolge, Überspringen, Panorama-Toleranz 1,5 km, 5 Runden → beendet');

// ── Speicherformat ────────────────────────────────────────────────────────────
const s = L.sanitizeGame(JSON.parse(JSON.stringify(g)));
assert.deepEqual(s.rounds.map(r => r.points), g.rounds.map(r => r.points)); assert.equal(s.status, 'finished'); assert.equal(s.official, false);
assert.equal(L.sanitizeGame(null), null); assert.equal(L.sanitizeGame({ plan: [] }), null); assert.equal(L.sanitizeGame({ plan: [{ id: 'x' }] }), null);
const tampered = L.sanitizeGame({ plan, rounds: [{ loc: plan[0].id, dist_m: 5, points: 99999, lat: 1, lng: 1, glat: 1, glng: 1 }] });
assert.equal(tampered.score, 5000, 'Punkte werden begrenzt'); assert.equal(tampered.status, 'active');
const srv = L.fromServer({ id: 'abc', mode: 'daily', day: '2026-11-14', plan, rounds: [], status: 'active', skipped: [3] });
assert.equal(srv.official, true); assert.equal(srv.day, '2026-11-14'); assert.deepEqual(srv.skipped, [3]);
const withDraft = L.sanitizeGame({ plan, rounds: [], current: { loc: plan[0].id, pano: 'p', lat: 1, lng: 2, glat: 3, glng: 4 } });
assert.deepEqual(withDraft.current, { loc: plan[0].id, pano: 'p', lat: 1, lng: 2, glat: 3, glng: 4 });
ok('Speicherformat: Bereinigung, Punktdeckel, Serverformat, Entwurf (Panorama + Marker)');

// ── Einstellungen: Ortsart, Rundenzahl, Zeitlimit ──────────────────────────────
{
  const Spots = require('../games/geo/spots.js'), all = Pool.concat(Spots), by = new Map(all.map(l => [l.id, l]));
  assert.ok(Spots.every(s => L.isSpot(s.id) && s.kind === 'random') && Pool.every(l => !L.isSpot(l.id)));
  assert.deepEqual(L.normOptions(), { region: 'world', kind: 'town', total: 5, mm: 'move', time: 0 });
  assert.deepEqual(L.normOptions({ region: 'eu', kind: 'x', total: 7, mm: 'nmpz', time: '30' }), { region: 'eu', kind: 'town', total: 5, mm: 'nmpz', time: 30 });
  const town = L.pickCandidates(all, 20, rng, {});
  assert.ok(town.every(p => !L.isSpot(p.id)), 'Städtenah enthält Zufallsstellen');
  const rnd = L.pickCandidates(all, 20, rng, { kind: 'random', region: 'eu' });
  assert.ok(rnd.length === 20 && rnd.every(p => { const s = by.get(p.id); return L.isSpot(p.id) && L.isEu(s.country) && p.lat === s.lat && p.clat === s.lat; }), 'Zufallsstellen: kein Versatz, nur EU');
  let spotsIn = 0; for (let i = 0; i < 100; i++) spotsIn += L.pickCandidates(all, 20, rng, { kind: 'mix', region: 'eu' }).filter(p => L.isSpot(p.id)).length;
  assert.ok(spotsIn > 1200 && spotsIn < 1600, 'gemischt ≈ 70 % Zufall: ' + spotsIn / 2000);
  assert.equal(L.placeName('36 km von Tartu'), '36 km von Tartu'); assert.equal(L.placeName('Bei Wien'), 'Bei Wien');

  const lossy = g => L.sanitizeGame(JSON.parse(JSON.stringify(g)));
  const guessOn = (g, n) => { for (let i = 0; i < n; i++) { const c = L.nextCandidate(g), lc = by.get(c.id); L.applyGuess(g, lc, { lat: lc.lat, lng: lc.lng }, null); } };
  const three = L.newGame({ total: 3, time: 60, mm: 'nomove', plan: L.pickCandidates(Pool, 20, rng) });
  guessOn(three, 3); assert.equal(three.status, 'finished'); assert.equal(lossy(three).total, 3); assert.equal(lossy(three).status, 'finished'); assert.equal(lossy(three).mm, 'nomove');
  const endless = L.newGame({ total: 0, plan: L.pickCandidates(Pool, 20, rng) });
  for (let i = 0; i < 60; i++) { L.extendPlan(endless, all, rng, []); guessOn(endless, 1); }
  assert.equal(endless.status, 'active'); assert.equal(endless.rounds.length, 60); assert.equal(new Set(endless.rounds.map(r => r.loc)).size, 60, 'endlos wiederholt Orte');
  assert.equal(lossy(endless).rounds.length, 60); assert.equal(L.totalOf(lossy(endless)), 0);
  endless.status = 'finished'; assert.equal(lossy(endless).status, 'finished');
  const timed = L.newGame({ time: 30, plan: L.pickCandidates(Pool, 20, rng) });
  timed.current = { loc: timed.plan[0].id, pano: 'p', lat: 50, lng: 10, deadline: 12345 };
  assert.equal(lossy(timed).current.deadline, 12345, 'Frist geht beim Neuladen verloren');
  const hd = L.viewHeading('2026-12-04:17');
  assert.ok(Number.isInteger(hd) && hd >= 0 && hd < 360 && hd === L.viewHeading('2026-12-04:17'), 'Blickrichtung nicht fest');
  assert.ok(new Set(Array.from({ length: 50 }, (_, i) => L.viewHeading('2026-12-04:' + i))).size > 35, 'Blickrichtung kaum verschieden');
  const day = lossy({ mode: 'daily', total: 0, time: 30, mm: 'nmpz', kind: 'random', region: 'eu', plan: L.pickCandidates(Pool, 20, rng) });
  assert.deepEqual([day.total, day.time, day.mm, day.kind, day.region], [5, 0, 'move', 'town', 'world'], 'Daily ignoriert Einstellungen');
}
ok('Einstellungen: Ortsart (gemischt ≈ 70 % Zufall), 3 Runden, endlos ohne Wiederholung, Frist; feste Blickrichtung');

// ── Tag ───────────────────────────────────────────────────────────────────────
assert.match(L.berlinDay(new Date('2026-11-14T23:30:00Z')), /^2026-11-15$/, 'Berliner Tag (UTC+1)');
ok('Daily-Tag nach Europe/Berlin');

// ── Ortspool + Seed-SQL ───────────────────────────────────────────────────────
const r = spawnSync(process.execPath, [new URL('./build-geo-locations.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--check'], { encoding: 'utf8' });
if (r.status !== 0) throw new Error(r.stderr || r.stdout);
ok(r.stdout.trim());
console.log('GeoGuessr-Logik OK');

// ── Duell: Multiplikator, Schaden, Leben-Stufen, Punkte-Einordnung ────────────────────────────
{
  const assert2 = (await import('node:assert/strict')).default;
  const rr = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert2.deepEqual(rr.map(x => L.multiplier(x)), [1, 1, 1.5, 1.5, 2, 2, 2.5, 2.5, 3, 3]);
  assert2.deepEqual(rr.map(x => L.multiplier(x, 'slow')), [1, 1, 1.5, 1.5, 2, 2, 2.5, 2.5, 3, 3]);
  assert2.deepEqual(rr.map(x => L.multiplier(x, 'off')), [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert2.deepEqual(rr.map(x => L.multiplier(x, 'fast')), [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
  assert2.deepEqual(rr.map(x => L.multiplier(x, 'rapid')), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert2.deepEqual(['off', 'slow', 'fast', 'rapid'].map(m => L.multStep(m)), [0, 0.5, 0.5, 1]);
  assert2.equal(L.multiplier(0), 1);
  assert2.equal(L.damage(5000, 4818, 1), 182); assert2.equal(L.damage(5000, 4818, 1.5), 273); assert2.equal(L.damage(4000, 4000, 3), 0); assert2.equal(L.damage(3000, 4000, 2), 0, 'kein negativer Schaden');
  assert2.equal(L.hpLevel(6000, 6000), 'hp-ok'); assert2.equal(L.hpLevel(2500, 6000), 'hp-mid'); assert2.equal(L.hpLevel(1000, 6000), 'hp-low'); assert2.equal(L.hpLevel(0, 0), 'hp-low');
  assert2.equal(L.formatMult(1), '×1'); assert2.equal(L.formatMult(1.5), '×1,5');
  const lab = p => L.pointsLabel(p).text;
  assert2.deepEqual([5000, 4900, 4899, 4000, 2500, 1000, 250, 249, 0].map(lab), ['Volltreffer!', 'Volltreffer!', 'Super!', 'Super!', 'Gut', 'Geht so', 'Weit weg', 'Daneben', 'Daneben']);
  // Formel im Server identisch (Multiplikator + Schaden)
  const sql2 = readFileSync(new URL('../supabase/schema/74_geo_rooms.sql', import.meta.url), 'utf8');
  assert2.ok(/1 \+ 0\.5 \* \(\(greatest\(p_round, 1\) - 1\) \/ 2\)/.test(sql2), 'Multiplikator-Formel in SQL');
  assert2.ok(/pg_catalog\.round\(\(best - up\) \* mult\)/.test(sql2), 'Schadensformel in SQL');
  ok('Duell: Multiplikator ×1/×1/×1,5/×1,5/×2 …, Schaden = (Bester − eigener) × Multiplikator (nie negativ), Leben-Stufen, Punkte-Einordnung, Formeln = SQL');
}
console.log('GeoGuessr-Logik (Duell) OK');
