// GeoGuessr – Live-Test gegen das Backend aus env.js (PostgREST, jede Anfrage eine eigene Transaktion).
// Prüft: Daily-Plan für alle gleich, Serverwertung (Entfernung/Punkte = logic.js), Idempotenz bei doppelter
// Abgabe, Rundenzahl, Planreihenfolge + übersprungene Orte, Manipulation (fremde Partie, falscher Ort,
// ungültiger Tipp, 6. Runde), Panorama-Toleranz, Abbrechen, Bestenliste (global, Freunde, Daily, Gleichstand).
// Legt zwei Test-Accounts „qgeo…“ an und löscht sie am Ende wieder über account_delete (inkl. aller Partien).
// Aufruf: node scripts/test-geo-backend.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../games/geo/logic.js');
// Ziel eines Plan-Eintrags ohne Panorama: Zufallspunkt (olat/olng), sonst lat/lng (Format vor 2026-11-16)
const T = q => (q.olat != null ? [q.olat, q.olng] : [q.lat, q.lng]);
const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
const URL_ = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1];
const KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
async function rpc(name, args) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: H, body: JSON.stringify(args) });
  const text = await r.text(); const body = text ? JSON.parse(text) : null;
  if (!r.ok) { const e = new Error(body?.message || text); e.status = r.status; throw e; }
  return body;
}
const step = m => console.log('✓ ' + m);
const run = Date.now().toString(36).slice(-7);
const A = { u: `qgeoa${run}`, name: 'QA Geo A', code: 'QG1A' }, B = { u: `qgeob${run}`, name: 'QA Geo B', code: 'QG2B' };
const auth = p => ({ p_username: p.u, p_code: p.code });
const guess = (p, g, round, loc, lat, lng, pano) => rpc('geo_guess', { ...auth(p), p_game_id: g, p_round: round, p_location_id: loc, p_lat: lat, p_lng: lng, p_pano_lat: pano ? pano.lat : null, p_pano_lng: pano ? pano.lng : null });
const byId = (plan, id) => plan.find(p => p.id === id);

const created = [];
try {
  for (const p of [A, B]) { p.code = await rpc('account_register', { p_username: p.u, p_display_name: p.name, p_code: p.code }); created.push(p); p.id = (await rpc('account_login', { p_username: p.u, p_code: p.code }))[0]?.user_id; }
  assert.ok(A.id && B.id, 'Test-Accounts ohne ID');

  // ── Stand + Daily-Plan ─────────────────────────────────────────────────────
  const sA = await rpc('geo_state', auth(A)), sB = await rpc('geo_state', auth(B));
  assert.match(sA.day, /^\d{4}-\d{2}-\d{2}$/); assert.equal(sA.day, L.berlinDay());
  assert.equal(sA.daily.mode, 'daily'); assert.equal(sA.daily.day, sA.day); assert.ok(sA.daily.plan.length >= 10, 'Daily-Kandidaten');   // seit 2026-11-17: 20 (ältere Tagespläne 10) assert.deepEqual(sA.daily.rounds, []);
  assert.deepEqual(sA.daily.plan.map(p => p.id), sB.daily.plan.map(p => p.id), 'Daily-Plan unterscheidet sich zwischen Spielern');
  assert.equal(new Set(sA.daily.plan.map(p => p.id)).size, 10, 'doppelte Orte im Daily');
  assert.equal(sA.free, null); assert.equal(sA.best, null);
  assert.ok(sA.daily.plan.every(p => typeof p.lat === 'number' && !('name' in p)), 'Plan verrät Namen');
  await assert.rejects(rpc('geo_state', { p_username: A.u, p_code: 'XXXX' }), /wrong code/);
  step(`Daily ${sA.day}: ${sA.daily.plan.length} Kandidaten, für beide Spieler identisch; falscher Code abgelehnt`);

  // ── Freie Partie: Wertung, Idempotenz, Reihenfolge ────────────────────────
  const g = await rpc('geo_game_start', auth(A));
  assert.equal(g.mode, 'free'); assert.equal(g.status, 'active'); assert.equal(g.plan.length, 20); assert.equal(new Set(g.plan.map(p => p.id)).size, 20);
  const P = g.plan;
  await assert.rejects(guess(A, g.id, 2, P[0].id, ...T(P[0])), /falsche Runde/);
  await assert.rejects(guess(A, g.id, 1, 999999, 0, 0), /gehört nicht zur Partie/);
  await assert.rejects(guess(A, g.id, 1, P[0].id, 95, 0), /ungültiger Tipp/);
  await assert.rejects(guess(B, g.id, 1, P[0].id, ...T(P[0])), /nicht gefunden/);
  // Runde 1: Tipp exakt auf der Panorama-Position (111 m vom Ort) → 5000
  const pano1 = { lat: P[0].lat + 0.001, lng: P[0].lng };
  let r = await guess(A, g.id, 1, P[0].id, pano1.lat, pano1.lng, pano1);
  assert.equal(r.status, 'ok'); assert.equal(r.repeat, false); assert.equal(r.round.points, 5000); assert.equal(r.round.dist_m, 0); assert.equal(r.round.n, 1);
  assert.ok(Math.abs(r.round.lat - pano1.lat) < 1e-9, 'Panorama-Position nicht übernommen'); assert.ok(r.round.name && r.round.country, 'Ortsname fehlt im Ergebnis');
  assert.equal(r.game.score, 5000); assert.equal(r.game.rounds.length, 1);
  // Doppelte Abgabe → unverändert; anderer Ort für dieselbe Runde → Fehler
  const dup = await guess(A, g.id, 1, P[0].id, 10, 10);
  assert.equal(dup.repeat, true); assert.equal(dup.round.points, 5000); assert.equal(dup.game.rounds.length, 1);
  await assert.rejects(guess(A, g.id, 1, P[1].id, 0, 0), /bereits abgegeben/);
  const par = await Promise.all([guess(A, g.id, 2, P[1].id, 0, 0), guess(A, g.id, 2, P[1].id, 0, 0), guess(A, g.id, 2, P[1].id, 0, 0)]);
  assert.ok(par.every(x => x.status === 'ok' && x.game.rounds.length === 2), 'parallele Abgaben haben mehrfach gewertet');
  // Ohne Panorama zählt der Zufallspunkt (olat/olng); lat/lng ist seit 2026-11-16 wieder der Pool-Ort (ältere Clients)
  assert.ok(Number.isFinite(P[1].olat) && Number.isFinite(P[1].olng) && Array.isArray(P[1].alt), 'Plan ohne Zufallspunkt (olat/olng/alt)');
  const d2 = L.distanceM(P[1].olat, P[1].olng, 0, 0);
  assert.ok(Math.abs(par[0].round.dist_m - Math.round(d2)) <= 1 && Math.abs(par[0].round.points - L.points(d2)) <= 1, `Server rechnet anders: ${par[0].round.dist_m}/${par[0].round.points} vs ${Math.round(d2)}/${L.points(d2)}`);
  step(`Runde 1 = 5000 (Panorama-Position), Runde 2: ${par[0].round.dist_m} m → ${par[0].round.points} Punkte = JS; doppelt/parallel idempotent`);

  // Panorama zu weit weg → gespeicherter Ort zählt; Reihenfolge: P[2], P[3] überspringen, P[4] spielen, dann P[2] verboten
  // Panorama zu weit weg → der Zufallspunkt der Partie (olat/olng) ist das Ziel
  r = await guess(A, g.id, 3, P[4].id, P[4].olat, P[4].olng, { lat: P[4].lat + 1, lng: P[4].lng });
  assert.equal(r.round.dist_m, 0); assert.equal(r.round.points, 5000); assert.deepEqual(r.game.skipped, [P[2].id, P[3].id], 'übersprungene Orte nicht gemerkt');
  await assert.rejects(guess(A, g.id, 4, P[2].id, 0, 0), /Reihenfolge/);
  await assert.rejects(guess(A, g.id, 4, P[4].id, 0, 0), /Reihenfolge/);
  r = await guess(A, g.id, 4, P[5].id, ...T(P[5]));
  r = await guess(A, g.id, 5, P[6].id, ...T(P[6]));
  assert.equal(r.game.status, 'finished'); assert.equal(r.game.rounds.length, 5); assert.ok(r.game.finished_at);
  const expected = r.game.rounds.reduce((s, x) => s + x.points, 0);
  assert.equal(r.game.score, expected); assert.ok(r.game.score <= 25000);
  await assert.rejects(guess(A, g.id, 6, P[7].id, 0, 0), /ungültige Runde/);
  const st = await rpc('geo_state', auth(A));
  assert.equal(st.free, null, 'beendete Partie gilt noch als laufend'); assert.equal(st.best.score, expected);
  step(`Panorama-Toleranz, Reihenfolge erzwungen, 5 Runden → beendet mit ${expected} Punkten, Rekord im Stand`);

  // Abbrechen: neue Partie ersetzt laufende; abandon nur für freie, aktive Partien
  const g2 = await rpc('geo_game_start', auth(A));
  const g3 = await rpc('geo_game_start', auth(A));
  assert.notEqual(g2.id, g3.id);
  await assert.rejects(guess(A, g2.id, 1, g2.plan[0].id, 0, 0), /beendet/);
  assert.equal((await rpc('geo_game_abandon', { ...auth(A), p_game_id: g3.id })).status, 'ok');
  assert.equal((await rpc('geo_game_abandon', { ...auth(A), p_game_id: g3.id })).status, 'noop');
  assert.equal((await rpc('geo_game_abandon', { ...auth(A), p_game_id: sA.daily.id })).status, 'noop', 'Daily darf nicht abgebrochen werden');
  assert.equal((await rpc('geo_state', auth(A))).free, null);
  step('Neue Partie bricht die laufende ab; Abbrechen idempotent, Daily nicht abbrechbar');

  // ── Daily: Fortschritt serverseitig, nur eine Partie, Tipps endgültig ─────
  const D = sA.daily.plan;
  r = await guess(A, sA.daily.id, 1, D[0].id, ...T(D[0]));
  assert.equal(r.round.points, 5000);
  let st2 = await rpc('geo_state', auth(A));
  assert.equal(st2.daily.id, sA.daily.id, 'zweite Daily-Partie angelegt'); assert.equal(st2.daily.rounds.length, 1); assert.equal(st2.daily.score, 5000);
  for (let n = 2; n <= 5; n++) r = await guess(A, sA.daily.id, n, D[n - 1].id, 0, 0);
  assert.equal(r.game.status, 'finished');
  await assert.rejects(guess(A, sA.daily.id, 5, D[5].id, 0, 0), /bereits abgegeben/);
  st2 = await rpc('geo_state', auth(A)); assert.equal(st2.daily.status, 'finished'); assert.equal(st2.daily.id, sA.daily.id);
  step('Daily: Fortschritt liegt auf dem Server, genau eine Partie je Tag, Tipps endgültig');

  // ── Daily: Ergebnisse der Freunde je Runde – erst nach dem eigenen Tipp ───────
  const dr = (p, n) => rpc('geo_daily_round', { ...auth(p), p_round: n });
  await assert.rejects(dr(B, 1), /erst nach deinem Tipp/, 'B hat noch nicht getippt und darf nichts sehen');
  await assert.rejects(dr(A, 6), /ungültige Runde/); await assert.rejects(dr(A, 0), /ungültige Runde/);
  assert.deepEqual((await dr(A, 1)).rows, [], 'Ohne Freundschaft keine Ergebnisse');
  const fid = await rpc('social_friend_request', { ...auth(A), p_target_user_id: B.id });
  await rpc('social_friend_respond', { ...auth(B), p_friendship_id: fid, p_accept: true });
  assert.deepEqual((await dr(A, 1)).rows, [], 'B hat noch nichts gespielt');
  const sB2 = await rpc('geo_state', auth(B)), DB = sB2.daily.plan;
  const rB = await guess(B, sB2.daily.id, 1, DB[0].id, DB[0].lat + 1, DB[0].lng);
  const seen = await dr(A, 1);
  assert.equal(seen.rows.length, 1); assert.equal(seen.rows[0].user_id, B.id); assert.equal(seen.rows[0].display_name, B.name);
  assert.equal(seen.rows[0].round.points, rB.round.points); assert.equal(seen.rows[0].round.dist_m, rB.round.dist_m); assert.ok(typeof seen.rows[0].round.glat === 'number');
  assert.ok(!seen.rows.some(x => x.user_id === A.id), 'eigene Zeile gehört nicht in die Freundesliste');
  assert.deepEqual((await dr(A, 2)).rows, [], 'B hat Runde 2 noch nicht gespielt');
  assert.equal((await dr(B, 1)).rows[0].user_id, A.id, 'B sieht A nach dem eigenen Tipp');
  await assert.rejects(dr(B, 2), /erst nach deinem Tipp/, 'B darf Runde 2 erst nach dem eigenen Tipp sehen');
  step('Daily-Freunde: erst nach dem eigenen Tipp, nur bestätigte Freunde, nur wer die Runde gespielt hat');

  // ── Bestenliste: global, Freunde, Daily, Gleichstand ──────────────────────
  // B spielt eine perfekte Partie (25.000 / 0 m), A auch → gleicher Rang 1; danach spielt B schlechter (Rekord bleibt)
  const perfect = async (p) => { const gg = await rpc('geo_game_start', auth(p)); let x; for (let n = 1; n <= 5; n++) { const q = gg.plan[n - 1]; x = await guess(p, gg.id, n, q.id, ...T(q)); } return x.game; };
  const pa = await perfect(A), pb = await perfect(B);
  assert.equal(pa.score, 25000); assert.equal(pb.score, 25000); assert.equal(pa.distance_m, 0);
  const worse = await rpc('geo_game_start', auth(B));
  for (let n = 1; n <= 5; n++) await guess(B, worse.id, n, worse.plan[n - 1].id, 0, 0);
  let lb = await rpc('geo_leaderboard', { ...auth(A), p_scope: 'global', p_limit: 100, p_offset: 0 });
  const rowA = lb.rows.find(x => x.user_id === A.id), rowB = lb.rows.find(x => x.user_id === B.id);
  assert.ok(rowA && rowB, 'Testspieler fehlen in der Bestenliste'); assert.equal(rowA.score, 25000); assert.equal(rowB.score, 25000, 'Rekord von B wurde durch schlechtere Partie ersetzt');
  assert.equal(rowA.rank, rowB.rank, 'Gleichstand (Punkte + Entfernung) ergibt nicht denselben Rang');
  assert.equal(rowA.rank, 1); assert.equal(rowA.me, true); assert.equal(rowB.me, false); assert.equal(lb.me.user_id, A.id);
  assert.ok(rowA.display_name === A.name && 'avatar' in rowA && Array.isArray(rowA.badges));
  const withoutMe = await rpc('geo_leaderboard', { p_username: null, p_code: null, p_scope: 'global', p_limit: 5 });
  assert.equal(withoutMe.me, null); assert.ok(withoutMe.rows.length <= 5);
  await assert.rejects(rpc('geo_leaderboard', { p_username: null, p_code: null, p_scope: 'friends' }), /Anmeldung/);
  await assert.rejects(rpc('geo_leaderboard', { ...auth(A), p_scope: 'week' }), /unbekannte Ansicht/);
  const fr = await rpc('geo_leaderboard', { ...auth(A), p_scope: 'friends' });
  assert.ok(fr.rows.length === 2 && fr.rows.every(x => [A.id, B.id].includes(x.user_id)), 'Freunde-Ansicht zeigt nicht genau Du + Freund');
  const dl = await rpc('geo_leaderboard', { ...auth(B), p_scope: 'daily' });
  assert.ok(dl.rows.some(x => x.user_id === A.id) && !dl.rows.some(x => x.user_id === B.id), 'Daily-Ansicht: nur beendete Dailys von heute');
  assert.equal(dl.me, null); assert.equal(dl.day, sA.day);
  // B beendet das Daily → Freunde-Ansicht des Dailys zeigt beide, Alle-Ansicht ebenfalls
  for (let n = 2; n <= 5; n++) await guess(B, sB2.daily.id, n, DB[n - 1].id, 0, 0);
  const dfA = await rpc('geo_leaderboard', { ...auth(A), p_scope: 'daily_friends' });
  assert.ok(dfA.rows.some(x => x.user_id === A.id) && dfA.rows.some(x => x.user_id === B.id), 'daily_friends zeigt nicht Du + Freund');
  assert.ok(dfA.rows.every(x => [A.id, B.id].includes(x.user_id)), 'daily_friends zeigt Fremde');
  assert.ok(dfA.rows[0].score >= dfA.rows[1].score);
  await assert.rejects(rpc('geo_leaderboard', { p_username: null, p_code: null, p_scope: 'daily_friends' }), /Anmeldung/);
  step('Daily-Freunde-Bestenliste: Du + Freund, keine Fremden, Anmeldung nötig');
  // Tie-Break: geringere Entfernung gewinnt bei gleichen Punkten → Reihenfolge nach distance_m aufsteigend
  for (let i = 1; i < lb.rows.length; i++) { const p = lb.rows[i - 1], q = lb.rows[i]; assert.ok(p.score > q.score || (p.score === q.score && p.distance_m <= q.distance_m), 'Sortierung verletzt'); if (p.score === q.score && p.distance_m === q.distance_m) assert.equal(p.rank, q.rank); }
  step('Bestenliste: Rekord je Spieler, Gleichstand = gleicher Rang, Freunde nur eigene/bestätigte, Daily nur heute beendet');

  // Direktzugriff gesperrt
  for (const t of ['geo_games', 'geo_locations', 'geo_daily_plans']) {
    const res = await fetch(`${URL_}/rest/v1/${t}?select=*&limit=1`, { headers: H });
    assert.ok(!res.ok || (await res.json()).length === 0, `Direktzugriff auf ${t} möglich`);
  }
  step('Kein Direktzugriff auf Tabellen');
  console.log('GeoGuessr-Backend OK');
} finally {
  for (const p of created) { try { await rpc('account_delete', auth(p)); } catch (e) { console.warn('Aufräumen fehlgeschlagen:', p.u, e.message); } }
}
