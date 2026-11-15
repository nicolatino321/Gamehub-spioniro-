// Live-Test der Schätzfragen-RPCs (Daily + Gegeneinander) gegen das Backend aus env.js.
// Nutzt Test-Spieler-IDs mit Präfix „qa-est-“; Aufräumen: supabase/tests/estimation_cleanup.sql
// Aufruf: node scripts/test-estimation-backend.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
const URL_ = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1];
const KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
async function rpc(name, args) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const text = await r.text(); const body = text ? JSON.parse(text) : null;
  if (!r.ok) { const e = new Error(body?.message || text); e.status = r.status; throw e; }
  return body;
}
const run = Date.now().toString(36);
const A = 'qa-est-a-' + run, B = 'qa-est-b-' + run;

// ── Daily ────────────────────────────────────────────────────────────
const s1 = await rpc('estimation_daily_state', { p_player_id: A });
assert.equal(s1.status, 'ok', 'Daily nicht verfügbar');
assert.equal(s1.questions.length, 3, 'nicht genau drei Daily-Fragen');
assert.ok(s1.questions.every(q => !q.answered && q.answer == null && q.solution == null), 'Lösung vor Abgabe sichtbar');
const sB = await rpc('estimation_daily_state', { p_player_id: B });
assert.deepEqual(sB.questions.map(q => q.question), s1.questions.map(q => q.question), 'Spieler sehen nicht dieselben Fragen in derselben Reihenfolge');
await assert.rejects(rpc('estimation_daily_answer', { p_player_id: A, p_player_name: 'QA', p_slot: 2, p_guess: 100 }), /Reihe nach/, 'Reihenfolge nicht erzwungen');
const a1 = await rpc('estimation_daily_answer', { p_player_id: A, p_player_name: 'QA', p_slot: 1, p_guess: 1000 });
const q1 = a1.questions[0];
assert.ok(q1.answered && q1.answer > 0 && q1.solution && q1.points >= 0, 'Lösung nach Abgabe fehlt');
assert.ok(a1.questions[1].answer == null, 'Lösung der nächsten Frage vorzeitig sichtbar');
const again = await rpc('estimation_daily_answer', { p_player_id: A, p_player_name: 'QA', p_slot: 1, p_guess: Number(q1.answer) });
assert.equal(Number(again.questions[0].guess), 1000, 'Wiederholte Abgabe hat die Schätzung verändert');
const reload = await rpc('estimation_daily_state', { p_player_id: A });   // „Neuladen“
assert.deepEqual(reload.questions.map(q => q.question), s1.questions.map(q => q.question), 'Neuladen ändert die Tagesauswahl');
assert.ok(reload.questions[0].answered && !reload.questions[1].answered, 'Fortschritt nach Neuladen verloren');
console.log('✓ Daily: 3 gleiche Fragen, Reihenfolge, verborgene Lösungen, Fortschritt bleibt');

// ── Einheiten (Daily): gleicher Wert in verschiedenen Einheiten → gleiche Schätzung, gleiche Wertung ──
{
  const U1 = 'qa-est-u1-' + run, U2 = 'qa-est-u2-' + run;
  const st = await rpc('estimation_daily_state', { p_player_id: U1 });
  assert.ok(st.questions.every(q => Array.isArray(q.units) && q.units.length >= 1), 'Frage ohne Einheitenliste');
  assert.ok(st.questions.every(q => !q.units.some(u => /^(Tausend|Millionen|Milliarden) /.test(u.label))), 'Tausend/Millionen/Milliarden werden nicht mehr angeboten');
  await assert.rejects(rpc('estimation_daily_answer', { p_player_id: U1, p_player_name: 'QA', p_slot: 1, p_guess: 5, p_unit: 'kaputt' }), /Ungültige Einheit/, 'ungültige Einheit akzeptiert');
  await assert.rejects(rpc('estimation_daily_answer', { p_player_id: U1, p_player_name: 'QA', p_slot: 1, p_guess: -3 }), /Ungültige Schätzung/, 'negative Schätzung akzeptiert');
  let converted = 0;
  for (let slot = 1; slot <= 3; slot++) {
    // Spieler 1 gibt 3 in der ersten, Spieler 2 den gleichen Wert in der letzten angebotenen Einheit ein
    const q = st.questions[slot - 1], first = q.units[0], last = q.units[q.units.length - 1];
    const in1 = 3, in2 = in1 * (first.mul / first.div) / (last.mul / last.div);
    const r1 = (await rpc('estimation_daily_answer', { p_player_id: U1, p_player_name: 'QA', p_slot: slot, p_guess: in1, p_unit: first.key })).questions[slot - 1];
    const r2 = (await rpc('estimation_daily_answer', { p_player_id: U2, p_player_name: 'QA', p_slot: slot, p_guess: in2, p_unit: last.key })).questions[slot - 1];
    assert.ok(Math.abs(Number(r1.guess) - Number(r2.guess)) <= Math.abs(Number(r1.guess)) * 1e-9, `Slot ${slot}: gespeicherte Schätzung hängt von der Eingabeeinheit ab (${r1.guess} vs ${r2.guess})`);
    assert.equal(r1.points, r2.points, `Slot ${slot}: Wertung hängt von der Eingabeeinheit ab`);
    if (last.key !== first.key) converted++;
  }
  console.log(`✓ Einheiten: Eingabe in Basiseinheit und Fremdeinheit wird gleich gespeichert/gewertet (${converted} von 3 Fragen mit Umrechnung), ungültige Einheit abgelehnt`);
}

// ── Gegeneinander ────────────────────────────────────────────────────
const one = r => Array.isArray(r) ? r[0] : r;
const host = one(await rpc('game_room_create', { p_game: 'estimation', p_player_id: A, p_player_name: 'QA Host', p_state: { phase: 'lobby' }, p_max_players: 8 }));
const guest = one(await rpc('game_room_join', { p_game: 'estimation', p_code: host.room_code, p_player_id: B, p_player_name: 'QA Gast' }));
const room = host.room_id, tA = host.member_token, tB = guest.member_token;
const state = async () => { const r = await fetch(`${URL_}/rest/v1/game_rooms?id=eq.${room}&select=state,version`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }); return (await r.json())[0]; };
await assert.rejects(rpc('game_room_set_state', { p_room_id: room, p_player_id: A, p_member_token: tA, p_expected_version: 0, p_state: { phase: 'final' } }), /estimation_room/, 'freies State-Schreiben nicht gesperrt');
await assert.rejects(rpc('estimation_room_start', { p_room_id: room, p_player_id: B, p_member_token: tB }), /Host/, 'Gast darf starten');
await rpc('estimation_room_configure', { p_room_id: room, p_player_id: A, p_member_token: tA, p_total: 2, p_endless: false, p_seconds: 0 });
await rpc('estimation_room_start', { p_room_id: room, p_player_id: A, p_member_token: tA });
let s = (await state()).state;
assert.equal(s.phase, 'guess'); assert.ok(s.question && !s.result && s.answer == null, 'Lösung während der Schätzphase im Raum sichtbar');
await rpc('estimation_room_submit', { p_room_id: room, p_player_id: A, p_member_token: tA, p_guess: 500 });
s = (await state()).state;
assert.deepEqual(s.submitted, [A], 'Abgabe nicht vermerkt');
assert.ok(!JSON.stringify(s).includes('500'), 'Schätzung vor der Auflösung im Raum sichtbar');
// Der Host kann nicht überspringen: vorzeitiges Auflösen ist für alle gesperrt (auch ohne Zeitlimit)
await assert.rejects(rpc('estimation_room_reveal', { p_room_id: room, p_player_id: A, p_member_token: tA }), /Noch nicht alle/, 'Host darf vorzeitig auflösen');
await assert.rejects(rpc('estimation_room_reveal', { p_room_id: room, p_player_id: B, p_member_token: tB }), /Noch nicht alle/, 'Gast darf vorzeitig auflösen');
assert.equal((await state()).state.phase, 'guess', 'Runde wurde trotz gesperrtem Auflösen beendet');
await rpc('estimation_room_submit', { p_room_id: room, p_player_id: B, p_member_token: tB, p_guess: 50000 });
s = (await state()).state;
assert.equal(s.phase, 'result', 'keine Auflösung, obwohl alle abgegeben haben');
const ans = Number(s.result.answer), gA = s.result.guesses.find(g => g.player_id === A), gB = s.result.guesses.find(g => g.player_id === B);
const closer = Math.abs(Math.log10(500 / ans)) < Math.abs(Math.log10(50000 / ans)) ? gA : gB, farther = closer === gA ? gB : gA;
assert.ok(closer.points >= farther.points, 'nähere Schätzung schneidet nicht besser ab');
assert.equal(s.scores[A], gA.points);
await rpc('estimation_room_ready', { p_room_id: room, p_player_id: A, p_member_token: tA });
await rpc('estimation_room_ready', { p_room_id: room, p_player_id: B, p_member_token: tB });
s = (await state()).state;
assert.equal(s.phase, 'guess'); assert.equal(s.round, 2, 'nächste Runde startet nicht automatisch');
// Einheiten in Online-Runden: gleicher Wert in verschiedenen Einheiten = gleiche Schätzung und Wertung
assert.ok(Array.isArray(s.units) && s.units.length >= 1, 'Runde ohne Einheitenliste');
const uo = s.units[s.units.length - 1], ub = s.units[0];
await rpc('estimation_room_submit', { p_room_id: room, p_player_id: A, p_member_token: tA, p_guess: 2, p_unit: uo.key });
await rpc('estimation_room_submit', { p_room_id: room, p_player_id: B, p_member_token: tB, p_guess: 2 * (uo.mul / uo.div) / (ub.mul / ub.div), p_unit: ub.key });
s = (await state()).state;
assert.equal(s.phase, 'result');
{ const [g1, g2] = s.result.guesses; assert.ok(Math.abs(Number(g1.guess) - Number(g2.guess)) <= Number(g1.guess) * 1e-9, 'Raum: Schätzung hängt von der Eingabeeinheit ab'); assert.equal(g1.points, g2.points, 'Raum: Wertung hängt von der Eingabeeinheit ab'); }
await rpc('estimation_room_ready', { p_room_id: room, p_player_id: A, p_member_token: tA });
await rpc('estimation_room_ready', { p_room_id: room, p_player_id: B, p_member_token: tB });
s = (await state()).state;
assert.equal(s.phase, 'final', 'Spiel endet nicht nach der eingestellten Rundenzahl');
await rpc('game_room_leave', { p_room_id: room, p_player_id: B, p_member_token: tB });
await rpc('game_room_leave', { p_room_id: room, p_player_id: A, p_member_token: tA });
console.log('✓ Gegeneinander: Host-Rechte, verborgene Schätzungen, gemeinsame Auflösung, Punkte, Rundenende');
console.log('Test-IDs:', A, B, '· Raum', host.room_code);

// ── Alleine spielen (Solo-Raum): ein Spieler darf starten, Fragen/Wertung vom Server, nie dieselbe Frage doppelt ──
{
  const S = 'qa-est-solo-' + run;
  const mk = async state => one(await rpc('game_room_create', { p_game: 'estimation', p_player_id: S, p_player_name: 'QA Solo', p_state: state, p_max_players: 1 }));
  // Ohne Solo-Kennzeichen braucht der Host weiterhin einen Mitspieler
  const plain = await mk({ phase: 'lobby' });
  await assert.rejects(rpc('estimation_room_start', { p_room_id: plain.room_id, p_player_id: S, p_member_token: plain.member_token }), /Mindestens 2/, 'ohne solo darf ein Spieler nicht starten');
  await rpc('game_room_leave', { p_room_id: plain.room_id, p_player_id: S, p_member_token: plain.member_token });
  const sr = await mk({ phase: 'lobby', round: 0, total: 3, endless: false, seconds: 0, scores: {}, solo: true });
  const a = { p_room_id: sr.room_id, p_player_id: S, p_member_token: sr.member_token };
  const st = async () => { const r = await fetch(`${URL_}/rest/v1/game_rooms?id=eq.${sr.room_id}&select=state`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }); return (await r.json())[0].state; };
  await rpc('estimation_room_configure', { ...a, p_total: 3, p_endless: false, p_seconds: 0 });
  await rpc('estimation_room_start', a);
  const seen = new Set(); let total = 0;
  for (let n = 1; n <= 3; n++) {
    let s = await st();
    assert.equal(s.phase, 'guess'); assert.equal(s.round, n); assert.ok(s.question && !seen.has(s.question), 'Frage doppelt oder fehlt'); seen.add(s.question);
    await assert.rejects(rpc('estimation_room_reveal', a), /Noch nicht alle/, 'Solo: vorzeitig auflösen gesperrt');
    await rpc('estimation_room_submit', { ...a, p_guess: 1000 });                       // allein: löst sofort auf
    s = await st(); assert.equal(s.phase, 'result', 'Solo: keine sofortige Auflösung'); assert.ok(s.result.answer > 0 && s.result.guesses.length === 1);
    total += s.result.guesses[0].points; assert.equal(s.scores[S], total, 'Punktestand stimmt nicht');
    await rpc('estimation_room_ready', a);
  }
  const fin = await st(); assert.equal(fin.phase, 'final', 'Solo endet nach der eingestellten Rundenzahl');
  await rpc('estimation_room_start', a); assert.equal((await st()).round, 1, 'Nochmal spielen startet neu'); assert.deepEqual((await st()).scores, {});
  await rpc('game_room_leave', { p_room_id: sr.room_id, p_player_id: S, p_member_token: sr.member_token });
  console.log('✓ Alleine spielen: Solo-Raum startet mit einem Spieler, 3 verschiedene Fragen, sofortige Auflösung, Punktestand, Endstand, Nochmal');
}
