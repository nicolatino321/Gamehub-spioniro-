// GeoGuessr-Lobby – Live-Test gegen das Backend aus env.js (PostgREST, jede Anfrage eine eigene Transaktion).
// Prüft: Raum erstellen/beitreten/Kick/Host-Übergabe, Einstellungen (nur Host, begrenzt), Kandidaten (12 Länder),
// Plan-Validierung, Countdown, Tipps (endgültig, privat bis zur Auflösung), Punkte = JS-Formel,
// Duell-Modus wie bei GeoGuessr (Leben/HP, Schaden = Differenz zum besten Tipp × Multiplikator, KO, Zuschauer, Sieger),
// Teams (Zuweisung, wechseln, mischen, bester Tipp des Teams, gemeinsame Leben), Eile-Timer (15 s nach dem ersten Tipp),
// Zeitablauf, Host „Weiter“, Endstand, Lobby → neue Partie, gesperrte generische RPCs.
// Aufruf: node scripts/test-geo-room-backend.mjs   (dauert ca. 70 s: Countdown + Zeitablauf)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
const L = require('../games/geo/logic.js');
const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
const API = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1], KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
async function rpc(name, args) {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: H, body: JSON.stringify(args) });
  const text = await r.text(); const body = text ? JSON.parse(text) : null;
  if (!r.ok) { const e = new Error(body?.message || text); e.status = r.status; throw e; }
  return Array.isArray(body) && body.length === 1 ? body[0] : body;
}
async function readRoom(id) {
  const r = await fetch(`${API}/rest/v1/game_rooms?id=eq.${id}&select=id,code,game,host_player_id,state,version`, { headers: H });
  const rows = await r.json(); return rows[0] || null;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const step = m => console.log('✓ ' + m);
const run = Date.now().toString(36).slice(-6);
const mk = (n, name) => ({ pid: `g:qgr${n}${run}`, name, token: randomUUID(), avatar: '' });
const P1 = mk(1, 'QA Host'), P2 = mk(2, 'QA Zwei'), P3 = mk(3, 'QA Drei'), P4 = mk(4, 'QA Vier');
const a = (p, room, extra) => ({ p_room_id: room, p_player_id: p.pid, p_member_token: p.token, ...(extra || {}) });
const join = (code, p) => rpc('geo_room_join', { p_code: code, p_player_id: p.pid, p_player_name: p.name, p_avatar: p.avatar, p_member_token: p.token });
const rooms = [];
let off = 0;                                   // Serverzeit − lokale Zeit
const now = () => Date.now() + off;

async function newRoom(host, guests) {
  const c = await rpc('geo_room_create', { p_player_id: host.pid, p_player_name: host.name, p_avatar: '', p_member_token: host.token, p_settings: {} });
  rooms.push({ id: c.room_id, host });
  for (const g of guests) await join(c.room_code, g);
  return { id: c.room_id, code: c.room_code };
}
async function plan(room, host, n) {
  const cands = await rpc('geo_room_candidates', a(host, room.id));
  return { cands, plan: cands.slice(0, n).map((c, i) => ({ id: c.id, pano: `mock-${c.id}-${i}`, lat: c.lat + 0.001, lng: c.lng })) };
}
const waitStart = async (id) => { const s = (await readRoom(id)).state; await sleep(Math.max(0, s.startAt - now()) + 400); return s; };
const guess = (p, room, n, lat, lng) => rpc('geo_room_guess', a(p, room, { p_round: n, p_lat: lat, p_lng: lng }));
const far = (lat, deg) => (lat > 0 ? lat - deg : lat + deg);

async function main() {
  // ── Erstellen, Beitreten ───────────────────────────────────────────────────
  const R = await newRoom(P1, [P2, P3]);
  assert.match(R.code, /^[A-Z2-9]{6}$/);
  off = (await rpc('geo_room_sync', a(P1, R.id))).now - Date.now();
  let row = await readRoom(R.id);
  assert.equal(row.game, 'geo'); assert.equal(row.host_player_id, P1.pid);
  assert.equal(row.state.phase, 'lobby');
  assert.deepEqual(row.state.settings, { rounds: 0, time: 0, move: true, mm: 'move', mode: 'duel', hp: 6000, teams: 0, rush: true, rushSec: 15, multMode: 'slow', indiv: false }, 'Standard: Duell, unbegrenzte Runden, keine Rundenzeit');
  assert.equal(row.state.profiles[P2.pid].n, 'QA Zwei');
  await assert.rejects(rpc('geo_room_join', { p_code: 'ZZZZZZ', p_player_id: P2.pid, p_player_name: 'x', p_avatar: '', p_member_token: randomUUID() }), /Kein Raum/);
  await assert.rejects(rpc('geo_room_join', { p_code: R.code, p_player_id: P2.pid, p_player_name: 'x', p_avatar: '', p_member_token: randomUUID() }), /schon im Raum|angemeldeten Konto/);
  step(`Raum ${R.code}: Host + 2 Gäste, Standard-Einstellungen, falscher Code/fremdes Token abgelehnt`);

  // ── Generische RPCs und Direktzugriff gesperrt ─────────────────────────────
  await assert.rejects(rpc('game_room_set_state', { p_room_id: R.id, p_player_id: P1.pid, p_member_token: P1.token, p_expected_version: row.version, p_state: { phase: 'final' } }), /nur über geo_room/);
  await assert.rejects(rpc('game_room_join', { p_game: 'geo', p_code: R.code, p_player_id: 'g:x' + run, p_player_name: 'x' }), /eigenen Raumbeitritt/);
  await assert.rejects(rpc('game_room_create', { p_game: 'geo', p_player_id: 'g:y' + run, p_player_name: 'y', p_state: {}, p_max_players: 8 }), /Ungültige Raumdaten/);
  for (const t of ['geo_room_plan', 'geo_room_guesses']) { const r = await fetch(`${API}/rest/v1/${t}?select=*`, { headers: H }); assert.ok(!r.ok || (await r.json()).length === 0, `Direktzugriff auf ${t}`); }
  step('Generische RPCs (set_state/join/create) für Geo gesperrt, private Tabellen nicht lesbar');

  // ── Einstellungen ──────────────────────────────────────────────────────────
  await assert.rejects(rpc('geo_room_configure', a(P2, R.id, { p_settings: { rounds: 3 } })), /Nur der Host/);
  await rpc('geo_room_configure', a(P1, R.id, { p_settings: { rounds: 99, time: 45, mode: 'x', hp: 123, teams: 3, move: false } }));
  row = await readRoom(R.id);
  assert.deepEqual(row.state.settings, { rounds: 10, time: 45, move: false, mm: 'nomove', mode: 'duel', hp: 6000, teams: 0, rush: true, rushSec: 15, multMode: 'slow', indiv: false }, 'Einstellungen nicht begrenzt (ungültig → alter Wert, alter move-Schalter → nomove)');
  await rpc('geo_room_configure', a(P1, R.id, { p_settings: { rounds: 3, time: 0, mode: 'duel', hp: 3000, rush: false } }));
  row = await readRoom(R.id);
  assert.deepEqual(row.state.settings, { rounds: 3, time: 0, move: false, mm: 'nomove', mode: 'duel', hp: 3000, teams: 0, rush: false, rushSec: 0, multMode: 'slow', indiv: false });
  step('Einstellungen: nur Host, Werte begrenzt, Modus Duell + Leben 3.000, Zeit ∞, Eile aus');

  // ── Kandidaten + Plan-Validierung ──────────────────────────────────────────
  await assert.rejects(rpc('geo_room_candidates', a(P2, R.id)), /Nur der Host/);
  const { cands, plan: pl } = await plan(R, P1, 3);
  assert.equal(cands.length, 12); assert.equal(new Set(cands.map(c => c.id)).size, 12);
  await assert.rejects(rpc('geo_room_start', a(P2, R.id, { p_plan: pl })), /Nur der Host/);
  await assert.rejects(rpc('geo_room_start', a(P1, R.id, { p_plan: pl.slice(0, 2) })), /Ungültiger Plan/);
  await assert.rejects(rpc('geo_room_start', a(P1, R.id, { p_plan: [pl[0], pl[0], pl[1]] })), /Doppelter Ort/);
  await assert.rejects(rpc('geo_room_start', a(P1, R.id, { p_plan: [{ id: 99999, pano: 'abcd1234' }, pl[1], pl[2]] })), /Unbekannter Ort/);
  await assert.rejects(rpc('geo_room_start', a(P1, R.id, { p_plan: [{ ...pl[0], pano: 'bad pano!' }, pl[1], pl[2]] })), /Ungültiges Panorama/);
  step('Kandidaten: 12 verschiedene Orte (nur Host); Plan wird geprüft (Länge, Duplikate, Ort, Panorama)');

  // ── Start, Countdown, Vertraulichkeit ──────────────────────────────────────
  await rpc('geo_room_start', a(P1, R.id, { p_plan: pl }));
  row = await readRoom(R.id); let s = row.state;
  assert.equal(s.phase, 'round'); assert.equal(s.round, 1); assert.equal(s.total, 3); assert.equal(s.pano, pl[0].pano); assert.equal(s.mult, 1);
  assert.deepEqual(s.players.slice().sort(), [P1.pid, P2.pid, P3.pid].sort());
  assert.deepEqual(s.units.slice().sort(), s.players.slice().sort(), 'ohne Teams ist jeder Spieler eine Seite');
  assert.deepEqual(s.hp, { [P1.pid]: 3000, [P2.pid]: 3000, [P3.pid]: 3000 });
  assert.ok(s.startAt > now() + 3000 && s.startAt < now() + 7000, 'Countdown ≈ 5 s'); assert.equal(s.deadline, 0);
  const dump = JSON.stringify(row);
  for (const c of cands.slice(0, 3)) assert.ok(!dump.includes(String(c.lat)) && !dump.includes('"loc"'), 'Raumzustand verrät den Zielort');
  assert.ok(!('plan' in s) && !('guesses' in s) && s.results.length === 0);
  await assert.rejects(guess(P1, R.id, 1, 0, 0), /noch nicht begonnen/);
  await assert.rejects(rpc('geo_room_start', a(P1, R.id, { p_plan: pl })), /läuft bereits/);
  await assert.rejects(join(R.code, mk(9, 'Spät')), /Partie läuft/);
  await assert.rejects(rpc('geo_room_team', a(P1, R.id, { p_target: P2.pid, p_team: 1 })), /nur vor dem Spiel/);
  step('Start: Runde 1 mit 5-s-Countdown, 3.000 Leben je Spieler; Zustand enthält nur die Panorama-ID; Tippen vorher, Beitritt und Teamwechsel während der Partie abgelehnt');

  // ── Runde 1 (Schaden ×1): Tipps privat, Auflösung, Schaden = Differenz zum besten Tipp ────
  await sleep(Math.max(0, s.startAt - now()) + 400);
  const t = pl.map(p => ({ lat: p.lat, lng: p.lng }));          // Zielposition = Panorama-Position (≤ 1,5 km vom Ort)
  await assert.rejects(guess(P1, R.id, 2, 0, 0), /schon vorbei/);
  await assert.rejects(guess(P1, R.id, 1, 91, 0), /Ungültiger Tipp/);
  const g1 = await guess(P1, R.id, 1, t[0].lat, t[0].lng);       // perfekt
  assert.equal(g1.status, 'ok'); assert.equal(g1.repeat, false);
  assert.equal((await guess(P1, R.id, 1, 0, 0)).repeat, true, 'zweiter Tipp muss ignoriert werden');
  row = await readRoom(R.id); s = row.state;
  assert.equal(s.phase, 'round'); assert.deepEqual(s.guessed, { [P1.pid]: true }); assert.equal(s.rush, false, 'Eile aus → keine Frist');
  assert.ok(!JSON.stringify(row).includes(String(t[0].lat)), 'Tipp von P1 für andere sichtbar');
  const g2 = { lat: t[0].lat + 0.5, lng: t[0].lng }, g3 = { lat: far(t[0].lat, 20), lng: t[0].lng };
  await guess(P2, R.id, 1, g2.lat, g2.lng);
  await guess(P3, R.id, 1, g3.lat, g3.lng);
  row = await readRoom(R.id); s = row.state;
  assert.equal(s.phase, 'reveal', 'alle haben getippt → Auflösung'); assert.equal(s.results.length, 1);
  const r1 = s.results[0], dj = g => Math.round(L.distanceM(r1.lat, r1.lng, g.lat, g.lng));
  assert.ok(r1.name && r1.country && typeof r1.lat === 'number', 'Auflösung nennt Ort + Koordinate');
  assert.equal(r1.players[P1.pid].pts, 5000); assert.equal(r1.best, 5000); assert.equal(r1.mult, 1);
  assert.ok(Math.abs(r1.players[P2.pid].dist - dj(g2)) <= 1 && Math.abs(r1.players[P3.pid].dist - dj(g3)) <= 1, 'Server rechnet andere Entfernung als JS');
  const p2 = L.points(r1.players[P2.pid].dist), p3 = L.points(r1.players[P3.pid].dist);
  assert.equal(r1.players[P2.pid].pts, p2); assert.equal(r1.players[P3.pid].pts, p3, 'Punkte ≠ JS-Formel');
  assert.deepEqual(r1.units[P1.pid], { pts: 5000, dmg: 0, hp0: 3000, hp: 3000, best: true });
  assert.equal(r1.units[P2.pid].dmg, 5000 - p2); assert.equal(s.hp[P2.pid], 3000 - (5000 - p2)); assert.equal(r1.units[P2.pid].best, false);
  assert.equal(r1.units[P3.pid].dmg, 5000 - p3); assert.equal(s.hp[P3.pid], 0, 'Schaden ≥ Leben → KO'); assert.deepEqual(r1.ko, [P3.pid]); assert.equal(s.out[P3.pid], true);
  assert.equal(s.scores[P1.pid], 5000); assert.equal(s.uscore[P1.pid], 5000);
  await assert.rejects(guess(P3, R.id, 1, 0, 0), /schon vorbei/);
  step(`Runde 1: Tipps bis zur Auflösung privat; Schaden = bester Tipp − eigener Tipp (${5000 - p2} / ${5000 - p3}), Leben ${s.hp[P2.pid]} / 0 → Ausscheiden`);

  // ── Weiter (nur Host), Runde 2 (×1), Runde 3 (×1,5) ────────────────────────
  await assert.rejects(rpc('geo_room_next', a(P2, R.id)), /Nur der Host/);
  await rpc('geo_room_next', a(P1, R.id));
  row = await readRoom(R.id); s = row.state;
  assert.equal(s.phase, 'round'); assert.equal(s.round, 2); assert.equal(s.pano, pl[1].pano); assert.deepEqual(s.guessed, {}); assert.equal(s.mult, 1);
  assert.ok(s.startAt - now() < 3500, 'kurzer Countdown ab Runde 2');
  await sleep(Math.max(0, s.startAt - now()) + 400);
  await assert.rejects(guess(P3, R.id, 2, 0, 0), /schaust.*zu/);
  await guess(P1, R.id, 2, t[1].lat, t[1].lng);
  await guess(P2, R.id, 2, t[1].lat + 8, t[1].lng);
  s = (await readRoom(R.id)).state;
  assert.equal(s.phase, 'reveal'); assert.equal(Object.keys(s.results[1].players).length, 2, 'Ausgeschiedene zählen nicht mit');
  const r2 = s.results[1], q2 = L.points(r2.players[P2.pid].dist);
  assert.equal(r2.units[P2.pid].dmg, 5000 - q2); assert.equal(r2.units[P2.pid].hp, 3000 - (5000 - p2) - (5000 - q2));
  const hpAfter2 = r2.units[P2.pid].hp;
  assert.ok(hpAfter2 > 0, 'P2 überlebt Runde 2 knapp (sonst Testdaten anpassen)');
  await rpc('geo_room_next', a(P1, R.id));
  s = (await readRoom(R.id)).state;
  assert.equal(s.round, 3); assert.equal(s.mult, 1.5, 'Multiplikator steigt in Runde 3 auf ×1,5');
  await sleep(Math.max(0, s.startAt - now()) + 400);
  await guess(P1, R.id, 3, t[2].lat, t[2].lng);
  await guess(P2, R.id, 3, t[2].lat + 3, t[2].lng);
  s = (await readRoom(R.id)).state;
  const r3 = s.results[2], q3 = L.points(r3.players[P2.pid].dist);
  assert.equal(r3.mult, 1.5); assert.equal(r3.units[P2.pid].dmg, Math.round((5000 - q3) * 1.5), 'Schaden mit Multiplikator');
  assert.equal(s.hp[P2.pid], Math.max(0, hpAfter2 - Math.round((5000 - q3) * 1.5)));
  assert.equal(s.phase, 'reveal');
  await rpc('geo_room_next', a(P1, R.id));
  s = (await readRoom(R.id)).state;
  assert.equal(s.phase, 'final', 'Ende nach der letzten Runde / letzter Überlebender'); assert.equal(s.results.length, 3);
  step('Runde 2: Ausgeschiedene schauen nur zu, Weiter nur durch den Host; Runde 3: Multiplikator ×1,5 wirkt auf den Schaden; Endstand');

  // ── Endstand → Lobby → neue Partie (Punkte-Modus) ──────────────────────────
  const late = mk(8, 'QA Nachzügler');
  await join(R.code, late);
  assert.ok((await readRoom(R.id)).state.profiles[late.pid]);
  await assert.rejects(rpc('geo_room_to_lobby', a(P2, R.id)), /Nur der Host/);
  await rpc('geo_room_to_lobby', a(P1, R.id));
  assert.equal((await readRoom(R.id)).state.phase, 'lobby');
  await rpc('geo_room_configure', a(P1, R.id, { p_settings: { rounds: 3, mode: 'points', time: 0 } }));
  const pp = await plan(R, P1, 3);
  await rpc('geo_room_start', a(P1, R.id, { p_plan: pp.plan }));
  s = (await readRoom(R.id)).state;
  assert.equal(s.phase, 'round'); assert.equal(s.players.length, 4); assert.deepEqual(s.out, {}); assert.deepEqual(s.results, []); assert.deepEqual(s.hp, {});
  await sleep(Math.max(0, s.startAt - now()) + 400);
  for (const p of [P1, P2, P3, late]) await guess(p, R.id, 1, 10, 10);
  s = (await readRoom(R.id)).state;
  assert.equal(s.phase, 'reveal'); assert.deepEqual(s.results[0].ko, [], 'Punkte-Modus: kein Schaden'); assert.ok(!('dmg' in Object.values(s.results[0].units)[0]));
  step('Lobby → neue Partie im Punkte-Modus mit 4 Spielern: alles zurückgesetzt, keine Leben/Schaden');

  // ── Host weg → Übergabe, Kick, Wiedereintritt ──────────────────────────────
  await assert.rejects(rpc('geo_room_kick', a(P2, R.id, { p_target: P3.pid })), /Nur der Host/);
  await assert.rejects(rpc('geo_room_kick', a(P1, R.id, { p_target: P1.pid })), /nicht selbst/);
  await rpc('geo_room_kick', a(P1, R.id, { p_target: late.pid }));
  row = await readRoom(R.id); assert.ok(row.state.kicked.includes(late.pid)); assert.equal(row.state.out[late.pid], true);
  await assert.rejects(join(R.code, late), /entfernt/);
  await rpc('geo_room_leave', a(P1, R.id));
  row = await readRoom(R.id);
  assert.notEqual(row.host_player_id, P1.pid, 'Host nicht übergeben'); assert.ok([P2.pid, P3.pid].includes(row.host_player_id));
  const newHost = row.host_player_id === P2.pid ? P2 : P3;
  await assert.rejects(rpc('geo_room_sync', a(P1, R.id)), /Kein Zugriff/);
  assert.ok((await rpc('geo_room_sync', a(newHost, R.id))).now > 1.7e12, 'Serverzeit fehlt');
  await assert.rejects(rpc('geo_room_configure', a(newHost, R.id, { p_settings: { rounds: 4 } })), /nur vor dem Spiel/);
  step('Kick (nicht selbst, gesperrt beim Wiedereintritt), Host verlässt → Host-Übergabe, Verlassener hat keinen Zugriff, Serverzeit');
}

// ── Teams: Zuweisung, wechseln, mischen, bester Tipp zählt, gemeinsame Leben ──────
async function teams() {
  const Q = await newRoom(P1, [P2, P3, P4]);
  await rpc('geo_room_configure', a(P1, Q.id, { p_settings: { mode: 'duel', hp: 6000, teams: 2, rounds: 3, time: 0, rush: false } }));
  let s = (await readRoom(Q.id)).state;
  const cnt = () => Object.values(s.teams).reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {});
  assert.deepEqual(cnt(), { 0: 2, 1: 2 }, 'Teams automatisch ausgeglichen'); assert.equal(Object.keys(s.teams).length, 4);
  await assert.rejects(rpc('geo_room_team', a(P2, Q.id, { p_target: P3.pid, p_team: 0 })), /Nur der Host/);
  await assert.rejects(rpc('geo_room_team', a(P2, Q.id, { p_team: 5 })), /Ungültiges Team/);
  await rpc('geo_room_team', a(P2, Q.id, { p_team: 1 }));                           // man selbst
  assert.equal((await readRoom(Q.id)).state.teams[P2.pid], 1);
  for (const p of [P1, P2, P3, P4]) await rpc('geo_room_team', a(P1, Q.id, { p_target: p.pid, p_team: 0 }));   // Host verschiebt alle in Team 0
  await assert.rejects(rpc('geo_room_start', a(P1, Q.id, { p_plan: (await plan(Q, P1, 3)).plan })), /mindestens einen Spieler/);
  await rpc('geo_room_shuffle', a(P1, Q.id));
  s = (await readRoom(Q.id)).state; assert.deepEqual(cnt(), { 0: 2, 1: 2 }, 'Mischen ergibt 2 : 2');
  await assert.rejects(rpc('geo_room_shuffle', a(P2, Q.id)), /Nur der Host/);
  // Gewünschte Aufteilung herstellen: P1,P2 = Team 0 (Rot) · P3,P4 = Team 1 (Blau)
  for (const [p, tm] of [[P1, 0], [P2, 0], [P3, 1], [P4, 1]]) await rpc('geo_room_team', a(P1, Q.id, { p_target: p.pid, p_team: tm }));
  step('Teams: automatisch 2 : 2, selbst wechseln, Host verschiebt andere, Start nur mit beiden Teams, Mischen nur durch den Host');

  const pl = (await plan(Q, P1, 3)).plan;
  await rpc('geo_room_start', a(P1, Q.id, { p_plan: pl }));
  s = (await readRoom(Q.id)).state;
  assert.deepEqual(s.units, ['T0', 'T1']); assert.deepEqual(s.hp, { T0: 6000, T1: 6000 }); assert.equal(s.teams[P1.pid], 0); assert.equal(s.teams[P3.pid], 1);
  await sleep(Math.max(0, s.startAt - now()) + 400);
  const t0 = { lat: pl[0].lat, lng: pl[0].lng };
  await guess(P1, Q.id, 1, far(t0.lat, 25), t0.lng);          // Team 0: P1 schlecht …
  await guess(P2, Q.id, 1, t0.lat, t0.lng);                  // … P2 perfekt → Team 0 zählt mit 5000
  await guess(P3, Q.id, 1, t0.lat + 1, t0.lng);              // Team 1: P3 gut …
  await guess(P4, Q.id, 1, far(t0.lat, 30), t0.lng);         // … P4 schlecht → Team 1 zählt mit P3
  s = (await readRoom(Q.id)).state;
  const r = s.results[0], pP3 = L.points(r.players[P3.pid].dist);
  assert.equal(Object.keys(r.players).length, 4); assert.equal(r.units.T0.pts, 5000); assert.equal(r.units.T1.pts, pP3, 'Team zählt mit dem besten Tipp');
  assert.deepEqual({ dmg: r.units.T0.dmg, best: r.units.T0.best }, { dmg: 0, best: true });
  assert.equal(r.units.T1.dmg, 5000 - pP3); assert.equal(s.hp.T1, 6000 - (5000 - pP3)); assert.equal(s.hp.T0, 6000);
  assert.equal(s.scores[P1.pid], L.points(r.players[P1.pid].dist), 'Einzelpunkte bleiben erhalten');
  step(`Team-Runde: Rot zählt mit dem besten Tipp (5000), Blau mit seinem besten (${pP3}), Schaden ${5000 - pP3} trifft das ganze Team (${s.hp.T1} Leben)`);
}

// ── Zeitablauf (30 s) und Eile-Timer (15 s nach dem ersten Tipp) – parallel in zwei Räumen ─────
async function timers() {
  const T = await newRoom(P1, [P2]);
  await rpc('geo_room_configure', a(P1, T.id, { p_settings: { rounds: 3, time: 30, mode: 'duel', rush: false } }));
  const pt = await plan(T, P1, 3);
  await rpc('geo_room_start', a(P1, T.id, { p_plan: pt.plan }));
  let s = (await readRoom(T.id)).state;
  assert.ok(s.deadline - s.startAt === 30000, 'Frist = Countdown + 30 s');
  await sleep(Math.max(0, s.startAt - now()) + 300);
  await guess(P1, T.id, 1, pt.plan[0].lat, pt.plan[0].lng);                    // P2 tippt nicht
  s = (await readRoom(T.id)).state; assert.equal(s.phase, 'round', 'P2 fehlt noch'); assert.equal(s.rush, false);
  await sleep(Math.max(0, s.deadline - now()) + 600);
  await rpc('geo_room_sync', a(P2, T.id));                                      // zeitgesteuerter Übergang
  s = (await readRoom(T.id)).state;
  assert.equal(s.phase, 'reveal', 'Zeitablauf löst auf'); const tr = s.results[0];
  assert.equal(tr.players[P2.pid].pts, 0); assert.equal(tr.players[P2.pid].lat, null);
  assert.equal(tr.units[P2.pid].dmg, 5000, 'Wer nicht tippt, nimmt den vollen Schaden');
  step('Zeitablauf (30 s): Runde wird ohne Tipp ausgewertet, 0 Punkte, voller Schaden (5000 × 1)');
}
async function rush() {
  const U = await newRoom(P1, [P2]);
  await rpc('geo_room_configure', a(P1, U.id, { p_settings: { rounds: 3, time: 0, mode: 'points', rush: true } }));
  const pu = await plan(U, P1, 3);
  await rpc('geo_room_start', a(P1, U.id, { p_plan: pu.plan }));
  let s = await waitStart(U.id);
  assert.equal(s.deadline, 0, 'ohne Zeitlimit zunächst keine Frist');
  await guess(P1, U.id, 1, pu.plan[0].lat, pu.plan[0].lng);
  s = (await readRoom(U.id)).state;
  assert.equal(s.rush, true); assert.ok(s.deadline - now() > 13000 && s.deadline - now() <= 15500, 'Eile-Timer ≈ 15 s nach dem ersten Tipp');
  await sleep(Math.max(0, s.deadline - now()) + 600);
  await rpc('geo_room_sync', a(P2, U.id));
  s = (await readRoom(U.id)).state;
  assert.equal(s.phase, 'reveal'); assert.equal(s.results[0].players[P2.pid].pts, 0);
  step('Eile-Timer: nach dem ersten Tipp bleiben 15 s, dann wird ohne den Zögernden aufgelöst');
}

// Neue Einstellungen: Bewegungsart, Zeit nach dem ersten Tipp, Schadensmultiplikator, individuelle Multiplikatoren, unbegrenzte Runden
async function unlimited() {
  const U = await newRoom(P1, [P2]);
  const base = { rounds: 0, time: 0, move: false, mm: 'nmpz', mode: 'duel', hp: 3000, teams: 0, rush: true, rushSec: 5, multMode: 'fast', indiv: true };
  await rpc('geo_room_configure', a(P1, U.id, { p_settings: { mode: 'duel', rounds: 0, time: 0, mm: 'nmpz', hp: 3000, rushSec: 5, multMode: 'fast', indiv: true } }));
  assert.deepEqual((await readRoom(U.id)).state.settings, base, 'neue Einstellungen werden gespeichert');
  await rpc('geo_room_configure', a(P1, U.id, { p_settings: { rushSec: 3, hp: 500, time: 5, multMode: 'x', mm: 'y' } }));
  assert.deepEqual((await readRoom(U.id)).state.settings, { ...base, rushSec: 15 }, 'ungültige Werte → alter Wert (Zeit nach Tipp 5–120 s)');
  await rpc('geo_room_configure', a(P1, U.id, { p_settings: { rushSec: 5, time: 90, hp: 20000 } }));
  assert.deepEqual((await readRoom(U.id)).state.settings, { ...base, time: 90, hp: 20000 }, 'Rundenzeit 10–600 s und Leben bis 50.000 frei wählbar');
  await rpc('geo_room_configure', a(P1, U.id, { p_settings: { mode: 'points' } }));
  assert.equal((await readRoom(U.id)).state.settings.rounds, 5, 'unbegrenzte Runden gibt es nur im Duell');
  await rpc('geo_room_configure', a(P1, U.id, { p_settings: { mode: 'duel', rounds: 0, time: 0, hp: 3000 } }));
  assert.equal((await readRoom(U.id)).state.settings.rounds, 0);
  step('Einstellungen: Bewegung (move/nomove/nmpz), Leben, Rundenzeit, Zeit nach dem Tipp, Multiplikator-Modus, individuell, ∞ Runden nur im Duell');

  const pu = await plan(U, P1, 4);
  await assert.rejects(rpc('geo_room_extend', a(P1, U.id, { p_plan: pu.plan.slice(0, 1) })), /Keine Verlängerung/);
  await rpc('geo_room_start', a(P1, U.id, { p_plan: pu.plan }));
  let s = (await readRoom(U.id)).state;
  assert.equal(s.total, 0, 'unbegrenzt: total 0'); assert.equal(s.planned, 4); assert.deepEqual(s.umult, { [P1.pid]: 1, [P2.pid]: 1 });
  await waitStart(U.id);
  // Runde 1: Spieler 1 gewinnt, Zeit nach dem ersten Tipp = 5 s
  const p1 = pu.plan[0];
  await guess(P1, U.id, 1, p1.lat, p1.lng);
  s = (await readRoom(U.id)).state;
  const left = s.deadline - now(); assert.ok(s.rush === true && left > 3000 && left <= 5500, 'Zeit nach dem ersten Tipp = 5 s: ' + left);
  await guess(P2, U.id, 1, far(p1.lat, 5), p1.lng);
  s = (await readRoom(U.id)).state; assert.equal(s.phase, 'reveal');
  let r = s.results[0]; const q1 = r.players[P2.pid].pts;
  assert.equal(r.mult, 1); assert.equal(r.units[P2.pid].dmg, Math.round((5000 - q1) * 1));
  assert.equal(r.units[P1.pid].um, 1.5, 'Sieger erhöht seinen eigenen Multiplikator (fast: +0,5)'); assert.equal(r.units[P2.pid].um, 1, 'Verlierer bleibt bei ×1');
  assert.equal(s.hp[P2.pid], 3000 - r.units[P2.pid].dmg); assert.deepEqual(s.umult, { [P1.pid]: 1.5, [P2.pid]: 1 });
  step('Individuelle Multiplikatoren: nur der Rundensieger steigt (×1 → ×1,5), Schaden mit seinem Multiplikator');
  // Plan nachlegen (Host, ohne schon verplante Orte)
  const c2 = await rpc('geo_room_candidates', a(P1, U.id)), used = new Set(pu.plan.map(x => x.id));
  assert.ok(c2.length > 0 && c2.every(c => !used.has(c.id)), 'Kandidaten ohne schon verplante Orte');
  await assert.rejects(rpc('geo_room_candidates', a(P2, U.id)), /Nur der Host/);
  const ext = c2.slice(0, 3).map((c, i) => ({ id: c.id, pano: 'mock-x' + c.id + '-' + i, lat: c.lat + 0.001, lng: c.lng }));
  await assert.rejects(rpc('geo_room_extend', a(P2, U.id, { p_plan: ext })), /Nur der Host/);
  await assert.rejects(rpc('geo_room_extend', a(P1, U.id, { p_plan: [pu.plan[0]] })), /Doppelter Ort/);
  await assert.rejects(rpc('geo_room_extend', a(P1, U.id, { p_plan: [] })), /Ungültiger Plan/);
  await rpc('geo_room_extend', a(P1, U.id, { p_plan: ext }));
  s = (await readRoom(U.id)).state; assert.equal(s.planned, 7); assert.equal(s.phase, 'reveal');
  step('Unbegrenzt: Host legt den Plan nach (nur Host, keine Duplikate, nur im Duell ohne Rundenlimit)');
  // Runde 2: Spieler 2 gewinnt → Schaden mit SEINEM Multiplikator (×1)
  await rpc('geo_room_next', a(P1, U.id)); await waitStart(U.id);
  const p2 = pu.plan[1];
  await guess(P2, U.id, 2, p2.lat, p2.lng); await guess(P1, U.id, 2, far(p2.lat, 5), p2.lng);
  s = (await readRoom(U.id)).state; r = s.results[1]; const q2 = r.players[P1.pid].pts;
  assert.equal(r.mult, 1, 'Schaden nutzt den Multiplikator des Siegers (Spieler 2: ×1)'); assert.equal(r.units[P1.pid].dmg, Math.round((5000 - q2) * 1));
  assert.deepEqual(s.umult, { [P1.pid]: 1.5, [P2.pid]: 1.5 });
  // Runde 3: Spieler 1 gewinnt mit ×1,5 → Spieler 2 ist KO, die Partie endet obwohl der Plan noch Runden hat
  await rpc('geo_room_next', a(P1, U.id)); await waitStart(U.id);
  const p3 = pu.plan[2];
  await guess(P1, U.id, 3, p3.lat, p3.lng); await guess(P2, U.id, 3, far(p3.lat, 5), p3.lng);
  s = (await readRoom(U.id)).state; r = s.results[2]; const q3 = r.players[P2.pid].pts;
  assert.equal(r.mult, 1.5); assert.equal(r.units[P2.pid].dmg, Math.round((5000 - q3) * 1.5)); assert.deepEqual(r.ko, [P2.pid]);
  await rpc('geo_room_next', a(P1, U.id));
  s = (await readRoom(U.id)).state; assert.equal(s.phase, 'final', 'unbegrenzt endet, sobald eine Seite 0 Leben hat'); assert.ok(s.round < s.planned);
  step('Unbegrenzte Runden: gespielt bis zum KO (Runde 3 von 7 geplanten), danach Endstand');
}
async function multModes() {
  const W = await newRoom(P1, [P2]);
  await rpc('geo_room_configure', a(P1, W.id, { p_settings: { mode: 'duel', rounds: 3, time: 0, hp: 3000, multMode: 'rapid', rushSec: 0 } }));
  const pw = await plan(W, P1, 3);
  await rpc('geo_room_start', a(P1, W.id, { p_plan: pw.plan }));
  await assert.rejects(rpc('geo_room_extend', a(P1, W.id, { p_plan: [] })), /Keine Verlängerung/);
  let s = await waitStart(W.id); assert.equal(s.rush, false);
  for (let n = 1; n <= 3; n++) {
    assert.equal(s.mult, 1 + (n - 1), 'rapid: ×' + n + ' in Runde ' + n);
    const p = pw.plan[n - 1];
    await guess(P1, W.id, n, p.lat, p.lng); await guess(P2, W.id, n, p.lat, p.lng);   // Gleichstand: kein Schaden
    s = (await readRoom(W.id)).state; assert.equal(s.phase, 'reveal');
    if (n < 3) { await rpc('geo_room_next', a(P1, W.id)); s = await waitStart(W.id); }
  }
  step('Schadensmultiplikator „sehr schnell“: ×1, ×2, ×3 je Runde (Gleichstand = kein Schaden)');
}

try {
  await main();
  await Promise.all([teams(), timers(), rush(), unlimited(), multModes()]);
  console.log('GeoGuessr-Lobby-Backend OK');
} finally {
  for (const r of rooms) for (const p of [P1, P2, P3, P4]) { try { await rpc('geo_room_leave', a(p, r.id)); } catch (_) {} }
}
