// Live-Test „Zeichnen & Raten“ gegen das Backend aus env.js (PostgREST → jede Anfrage eine eigene Transaktion).
// Prüft: Punktevergabe, gleichzeitige Antworten, Spielerwechsel, Rechte/RLS, Reconnect, Ausfall des Zeichners.
// Test-Spieler-IDs beginnen mit „qa-draw-“; alle verlassen am Ende den Raum (→ Raum wird gelöscht).
// Aufruf: node scripts/test-draw-backend.mjs   (dauert ca. 45 s wegen echter Wartezeiten)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { guessPoints } = require('../games/draw/logic.js');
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
async function get(path) { const r = await fetch(`${URL_}/rest/v1/${path}`, { headers: H }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const one = r => (Array.isArray(r) ? r[0] : r);
const run = Date.now().toString(36);
const P = ['a', 'b', 'c', 'd'].map(x => ({ id: `qa-draw-${x}-${run}`, name: 'QA ' + x.toUpperCase(), token: crypto.randomUUID() }));
const [A, B, C, D] = P;
const args = (p, extra) => ({ p_room_id: room, p_player_id: p.id, p_member_token: p.token, ...(extra || {}) });
let room = null, code = null;
const state = async () => (await get(`game_rooms?id=eq.${room}&select=state,version,host_player_id`)).body[0];
const step = m => console.log('✓ ' + m);

try {
  // ── Raum + Rechte ──────────────────────────────────────────────────
  const cr = one(await rpc('draw_create', { p_player_id: A.id, p_player_name: A.name, p_avatar: '', p_member_token: A.token, p_settings: { rounds: 1, drawTime: 60 } }));
  room = cr.room_id; code = cr.room_code;
  for (const p of [B, C, D]) await rpc('draw_join', { p_code: code, p_player_id: p.id, p_player_name: p.name, p_avatar: '', p_member_token: p.token });
  await assert.rejects(rpc('game_room_set_state', { p_room_id: room, p_player_id: A.id, p_member_token: A.token, p_expected_version: (await state()).version, p_state: { phase: 'final' } }), /draw_\*/, 'generisches State-Schreiben nicht gesperrt');
  await assert.rejects(rpc('draw_join', { p_code: code, p_player_id: B.id, p_player_name: 'Dieb', p_avatar: '', p_member_token: crypto.randomUUID() }), /schon im Raum/, 'aktive Sitzung mit fremdem Token übernommen');
  // RLS: private Tabellen und direkte Schreibzugriffe gesperrt
  assert.notEqual((await get('draw_words?select=word&limit=1')).status, 200, 'Wortliste öffentlich lesbar');
  const ins = await fetch(`${URL_}/rest/v1/draw_ops`, { method: 'POST', headers: H, body: JSON.stringify({ room_id: room, turn_no: 1, op: { k: 'c' } }) });
  assert.ok(ins.status >= 400, 'draw_ops direkt beschreibbar');
  step('Raum, 4 Spieler, Schutz vor State-Manipulation/Token-Diebstahl/direktem Schreiben');

  await rpc('draw_start', args(A));
  let s = (await state()).state;
  assert.equal(s.phase, 'choose'); assert.equal(s.drawer, A.id, 'erster Zeichner = erster Spieler');
  assert.ok(!JSON.stringify(s).includes('"w"'), 'Vorschläge im öffentlichen State');
  const sec = await rpc('draw_get_secret', args(A));
  assert.equal(sec.choices.length, 3, 'drei Vorschläge');
  assert.equal((await rpc('draw_get_secret', args(B))).choices, undefined, 'Rater bekommt Vorschläge');
  await rpc('draw_choose', args(A, { p_turn: s.turn, p_index: 1 }));
  const word = (await rpc('draw_get_secret', args(A))).word;
  assert.equal(word, sec.choices[1].w, 'gewähltes Wort');
  s = (await state()).state;
  assert.equal(s.phase, 'draw'); assert.equal([...s.mask].length, [...word].length, 'Maske hat Wortlänge');
  assert.ok(!JSON.stringify(s).includes(word), 'Wort im öffentlichen State');
  step(`Wortwahl: „${word}“ nur beim Zeichner sichtbar`);

  // ── Zeichnen ───────────────────────────────────────────────────────
  assert.equal(await rpc('draw_ops_add', args(A, { p_turn: s.turn, p_ops: [{ k: 's', i: 1, g: 0, c: '#000000', w: 10, p: [10, 10, 50, 50] }, { k: 's', i: 1, g: 1, c: '#000000', w: 10, p: [50, 50, 90, 20] }] })), 2);
  await assert.rejects(rpc('draw_ops_add', args(B, { p_turn: s.turn, p_ops: [{ k: 'c', i: 9 }] })), /nicht am Zeichnen/, 'Rater darf zeichnen');
  const ops = (await get(`draw_ops?room_id=eq.${room}&turn_no=eq.${s.turn}&select=seq,op&order=seq`)).body;
  assert.deepEqual(ops.map(o => o.op.g), [0, 1], 'Reconnect: Zeichnung vollständig und in Reihenfolge abrufbar');
  step('Nur der Zeichner zeichnet; Ops sind für Reconnects vollständig abrufbar');

  // ── Gleichzeitige richtige Antworten ───────────────────────────────
  const t0 = Date.now();
  const res = await Promise.all([B, C, D].map(p => rpc('draw_guess', args(p, { p_text: ' ' + word.toUpperCase() + ' ' }))));
  const elapsed = (Date.now() - t0) / 1000;
  assert.ok(res.every(r => r.result === 'correct'), 'nicht alle richtig: ' + JSON.stringify(res));
  assert.deepEqual(res.map(r => r.place).sort(), [1, 2, 3], 'Plätze nicht eindeutig');
  const byPlace = res.slice().sort((a, b) => a.place - b.place);
  for (let i = 1; i < byPlace.length; i++) assert.ok(byPlace[i].points < byPlace[i - 1].points, 'späterer Platz bekommt nicht weniger Punkte');
  byPlace.forEach(r => { const max = guessPoints(60, 60, r.place), min = guessPoints(60 - elapsed - 3, 60, r.place); assert.ok(r.points <= max && r.points >= min, `Punkte Platz ${r.place}: ${r.points} nicht in [${min}, ${max}]`); });
  s = (await state()).state;
  assert.equal(s.phase, 'turnEnd', 'alle erraten → Zugende'); assert.equal(s.last.reason, 'all');
  assert.equal(s.scores[A.id], 3 * 50 + 100, 'Zeichner: 3 × 50 + 100 Bonus');
  assert.equal(s.last.word, word);
  const again = await rpc('draw_guess', args(B, { p_text: word }));
  assert.notEqual(again.result, 'correct', 'Doppelwertung');
  const chat = (await get(`draw_chat?room_id=eq.${room}&select=kind,body,vis&order=id`)).body;
  assert.equal(chat.filter(m => m.kind === 'correct').length, 3, 'Erraten-Meldungen');
  assert.ok(!chat.some(m => m.body.toLowerCase().includes(word.toLowerCase()) && m.vis === 'all' && m.kind !== 'chat'), 'Lösung als Klartext im Chat');
  step(`Gleichzeitige Antworten: Plätze 1–3 eindeutig, Punkte ${byPlace.map(r => r.points).join(' > ')}, Zeichner 250, keine Doppelwertung`);

  // ── Spielerwechsel ────────────────────────────────────────────────
  await sleep(7300);
  await rpc('draw_sync', args(C));
  s = (await state()).state;
  assert.equal(s.phase, 'choose'); assert.equal(s.drawer, B.id, 'Zeichnerwechsel zu B');
  step('Nach der Auflösung (7 s) ist der nächste Spieler dran');

  // ── Reconnect ─────────────────────────────────────────────────────
  const rj = one(await rpc('draw_join', { p_code: code, p_player_id: C.id, p_player_name: C.name, p_avatar: '', p_member_token: C.token }));
  assert.equal(rj.status, 'player', 'Wiedereinstieg mit eigenem Token');
  assert.equal((await state()).state.scores[C.id], byPlace.find(r => r === res[1]).points, 'Punkte nach Reconnect erhalten');
  step('Reconnect mit gespeichertem Token: Platz und Punkte bleiben');

  // ── Ausfall des Zeichners: B meldet sich nicht mehr → nach ~20 s übersprungen ──
  console.log('  … warte auf die Reconnect-Frist des Zeichners (20 s ohne Lebenszeichen)');
  const silentSince = Date.now(); let skippedAfter = 0;
  for (let i = 0; i < 20 && !skippedAfter; i++) {
    await sleep(1500); await Promise.all([A, C, D].map(p => rpc('draw_sync', args(p))));
    s = (await state()).state;
    if (s.phase === 'turnEnd' && s.last?.reason === 'drawerLeft' && s.last.drawer === B.id) skippedAfter = (Date.now() - silentSince) / 1000;
  }
  assert.ok(skippedAfter, 'Zeichner-Ausfall nicht erkannt: ' + s.phase + '/' + s.last?.reason);
  assert.ok(skippedAfter >= 10, 'Zeichner zu früh übersprungen (' + skippedAfter + ' s)');
  step(`Zeichner ohne Verbindung wird nach der Frist übersprungen (nach ${skippedAfter.toFixed(0)} s Funkstille)`);

  // ── Endstand + Statistik ──────────────────────────────────────────
  for (let i = 0; i < 8 && s.phase !== 'choose'; i++) { await sleep(1200); await rpc('draw_sync', args(A)); s = (await state()).state; }
  assert.equal(s.drawer, C.id, 'nach dem Ausfall ist C dran');
  await rpc('draw_choose', args(C, { p_turn: s.turn, p_index: 0 }));
  await rpc('draw_leave', args(C));   // Zeichner verlässt das Spiel
  s = (await state()).state;
  assert.equal(s.last.reason, 'drawerLeft');
  await sleep(7300); await rpc('draw_sync', args(A));
  s = (await state()).state;
  assert.equal(s.drawer, D.id); assert.equal(s.phase, 'choose');
  step('Zeichner verlässt das Spiel → Zug übersprungen, D ist dran');
  assert.equal(s.stats[A.id].hits, 3); assert.equal(s.stats[A.id].possible, 3); assert.equal(s.stats[B.id].guessed, 1);
  step('Statistik: Trefferquote/geratene Wörter korrekt');
} finally {
  if (room) for (const p of P) { try { await rpc('draw_leave', args(p)); } catch (_) {} }
  if (room) { const left = (await get(`game_rooms?id=eq.${room}&select=id`)).body; assert.equal(left.length, 0, 'Raum nach dem Verlassen aller nicht gelöscht'); }
}
console.log('✓ Zeichnen & Raten: Backend-Live-Test bestanden');
