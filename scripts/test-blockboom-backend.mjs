// Block Boom – Live-Test gegen das Backend aus env.js (PostgREST, jede Anfrage eine eigene Transaktion).
// Prüft: Seed vom Server, Nachrechnen der Züge, Idempotenz/doppelte und parallele Anfragen, Manipulation
// (falsche Züge, fremde IDs, erfundene Partien, Direktzugriff), Geräte-Wechsel, Konflikt + Ersetzen,
// Rekord, Bestenlisten (global, Freunde, Woche, Monat, Seiten), Verlauf, Statistik.
// Legt zwei Test-Accounts „qbb…“ an und löscht sie am Ende wieder über account_delete (inkl. aller Partien).
// Aufruf: node scripts/test-blockboom-backend.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { L, playGame, greedyMove } from './blockboom-bot.mjs';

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
const A = { u: `qbba${run}`, name: 'QA Block A', code: 'QB1A' }, B = { u: `qbbb${run}`, name: 'QA Block B', code: 'QB2B' };
const auth = p => ({ p_username: p.u, p_code: p.code });
const sync = (p, gameId, base, moves, extra) => rpc('blockboom_sync', { ...auth(p), p_game_id: gameId, p_base: base, p_moves: moves, p_play_ms: 1000, p_force: false, ...(extra || {}) });

const created = [];
try {
  for (const p of [A, B]) { p.code = await rpc('account_register', { p_username: p.u, p_display_name: p.name, p_code: p.code }); created.push(p); p.id = (await rpc('account_login', { p_username: p.u, p_code: p.code }))[0]?.user_id; }
  assert.ok(A.id && B.id, 'Test-Accounts ohne ID');

  // ── Start: Seed + Partie-ID kommen vom Server ──────────────────────────────
  let st0 = await rpc('blockboom_state', auth(A));
  assert.equal(st0.current, null); assert.equal(st0.player.best, 0);
  const g1 = st0.player.next_game_id, seed1 = Number(st0.player.next_seed);
  assert.match(g1, /^[0-9a-f-]{36}$/); assert.ok(seed1 >= 1 && seed1 <= 2147483646);
  await assert.rejects(rpc('blockboom_state', { p_username: A.u, p_code: 'XXXX' }), /wrong code/);
  step('Server vergibt Seed und Partie-ID, falscher Code wird abgelehnt');

  // Ganze Partie lokal mit dem Server-Seed spielen (wie der Client)
  const full = playGame(seed1, { maxMoves: 4000 });
  assert.ok(full.moves.length > 30, 'Testpartie zu kurz');
  const M = full.moves;
  const scoreAt = n => L.replay(seed1, M.slice(0, n)).score;

  let r = await sync(A, g1, 0, M.slice(0, 10));
  assert.equal(r.status, 'ok'); assert.equal(r.game.version, 10); assert.equal(r.game.score, scoreAt(10), 'Server rechnet andere Punkte');
  assert.equal(r.player.next_game_id === g1, false, 'nächste Partie-ID nicht gewechselt');
  step(`Neue Partie angelegt, 10 Züge nachgerechnet: ${r.game.score} Punkte = JS`);

  // ── Idempotenz + doppelte/parallele Anfragen ───────────────────────────────
  r = await sync(A, g1, 0, M.slice(0, 10)); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 10);
  r = await sync(A, g1, 5, M.slice(5, 10)); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 10);
  r = await sync(A, g1, 5, M.slice(5, 14)); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 14, 'Überlappende Anfrage nicht korrekt fortgesetzt');
  const par = await Promise.all([sync(A, g1, 14, M.slice(14, 20)), sync(A, g1, 14, M.slice(14, 20)), sync(A, g1, 14, M.slice(14, 18))]);
  par.slice(0, 2).forEach(x => assert.equal(x.status, 'ok', 'parallele identische Anfrage abgelehnt: ' + JSON.stringify(x).slice(0, 200)));
  // Die kürzere Anfrage ist je nach Reihenfolge ok oder „behind“ (Server weiter, Client übernimmt) – nie ein Konflikt
  assert.ok(par[2].status === 'ok' || (par[2].status === 'mismatch' && par[2].reason === 'behind'), 'kürzere parallele Anfrage: ' + par[2].reason);
  let s = await rpc('blockboom_state', auth(A));
  assert.equal(s.current.version, 20); assert.deepEqual(s.current.moves, M.slice(0, 20), 'Zugliste nach parallelen Anfragen inkonsistent');
  assert.equal(s.current.score, scoreAt(20));
  step('Wiederholte, überlappende und parallele Anfragen: keine doppelten Züge, Version 20, Punkte konsistent');

  // ── Manipulation ───────────────────────────────────────────────────────────
  const stNow = L.replay(seed1, M.slice(0, 20));
  const slot = stNow.hand.findIndex(x => x >= 0);
  let blocked = null;
  for (let rr = 0; rr < 8 && blocked === null; rr++) for (let cc = 0; cc < 8; cc++) {
    const sh = L.SHAPES[stNow.hand[slot]];
    if (rr + sh.h <= 8 && cc + sh.w <= 8 && !L.canPlace(stNow.board, stNow.hand[slot], rr, cc)) { blocked = L.encodeMove(slot, rr, cc); break; }
  }
  r = await sync(A, g1, 20, [blocked]); assert.equal(r.status, 'invalid', 'Zug auf belegte Felder akzeptiert'); assert.match(r.reason, /überdeckt/);
  r = await sync(A, g1, 20, [500]); assert.equal(r.status, 'invalid');
  const usedSlot = L.decodeMove(M[19]).slot; const handAfter = stNow.hand;
  if (handAfter[usedSlot] < 0) { r = await sync(A, g1, 20, [L.encodeMove(usedSlot, 0, 0)]); assert.equal(r.status, 'invalid', 'leerer Platz akzeptiert'); }
  r = await sync(A, g1, 25, M.slice(25, 30)); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'ahead');
  const forged = M.slice(0, 20); forged[12] = forged[12] === M[13] ? M[11] : M[13];
  r = await sync(A, g1, 0, forged); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'diverged');
  r = await sync(A, crypto.randomUUID(), 0, M.slice(0, 5)); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'unknown', 'erfundene Partie angelegt');
  await assert.rejects(sync(B, g1, 20, M.slice(20, 22)), /unbekannte Partie/, 'fremde Partie beschreibbar');
  s = await rpc('blockboom_state', auth(A)); assert.equal(s.current.version, 20); assert.equal(s.current.score, scoreAt(20));
  // Direktzugriff auf Tabellen / interne Funktionen
  const get = await fetch(`${URL_}/rest/v1/blockboom_games?select=score`, { headers: H }); assert.ok(get.status >= 400 || (await get.json()).length === 0, 'Partien direkt lesbar');
  const ins = await fetch(`${URL_}/rest/v1/blockboom_players`, { method: 'POST', headers: H, body: JSON.stringify({ user_id: A.id, best_score: 999999 }) });
  assert.ok(ins.status >= 400, 'Rekord direkt schreibbar');
  const upd = await fetch(`${URL_}/rest/v1/blockboom_players?user_id=eq.${A.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ best_score: 999999 }) });
  assert.ok(upd.status >= 400 || (await upd.text()) === '', 'Rekord direkt änderbar');
  await assert.rejects(rpc('blockboom_run', { p_seed: 1, p_state: null, p_moves: [] }));
  s = await rpc('blockboom_state', auth(A)); assert.ok(s.player.best < 999999);
  step('Manipulation abgewiesen: belegte Felder, Format, leerer Platz, Lücken, gefälschte Zugfolge, erfundene/fremde Partie, Direktzugriff');

  // ── Zweites Gerät: gleicher Stand ─────────────────────────────────────────
  const dev2 = await rpc('blockboom_state', auth(A));
  const st2 = L.replay(Number(dev2.current.seed), dev2.current.moves);
  assert.deepEqual(L.snapshot(st2), L.snapshot(L.replay(seed1, M.slice(0, 20))), 'Zweites Gerät sieht anderen Stand');
  step(`Geräte-Wechsel: identisches Feld, gleiche Blöcke, ${st2.score} Punkte, Combo ×${st2.combo}`);

  // ── Konflikt + bewusstes Ersetzen ─────────────────────────────────────────
  // Gerät 2 spielt ab Zug 18 anders weiter, Gerät 1 hat 20 Züge hochgeladen → Konflikt, dann Ersetzen (force)
  const alt = L.replay(seed1, M.slice(0, 18)); const altMoves = M.slice(0, 18);
  let first = null;                                                 // bewusst anderer, gültiger Zug an Stelle 19
  for (let sl = 0; sl < 3 && first === null; sl++) if (alt.hand[sl] >= 0) for (const [rr, cc] of L.placements(alt.board, alt.hand[sl])) { const m = L.encodeMove(sl, rr, cc); if (m !== M[18]) { first = m; break; } }
  L.applyMove(alt, first); altMoves.push(first);
  for (let i = 0; i < 3 && !alt.over; i++) { const m = greedyMove(alt); L.applyMove(alt, m); altMoves.push(m); }
  r = await sync(A, g1, 18, altMoves.slice(18));
  const diverged = altMoves.slice(18, 20).join() !== M.slice(18, 20).join();
  if (diverged) {
    assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'diverged');
    r = await sync(A, g1, 0, altMoves, { p_force: true });
    assert.equal(r.status, 'ok'); assert.equal(r.game.version, altMoves.length); assert.equal(r.game.score, alt.score);
    // zurück zur ursprünglichen Partie (wieder per force), damit der Rest des Tests M nutzt
    r = await sync(A, g1, 0, M.slice(0, 20), { p_force: true }); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 20);
    step('Konflikt erkannt (abweichende Zugfolge) und bewusst ersetzt – beide Stände geprüft');
  } else step('Konflikt-Test übersprungen (Bot spielte identisch weiter)');

  // ── Partie zu Ende spielen → Rekord ───────────────────────────────────────
  r = await sync(A, g1, 20, M.slice(20));
  assert.equal(r.status, 'ok'); assert.equal(r.game.status, 'over', 'Spielende nicht erkannt'); assert.equal(r.game.score, full.state.score);
  assert.equal(r.record, true); assert.equal(r.player.best, full.state.score); assert.equal(r.player.rank >= 1, true);
  r = await sync(A, g1, M.length, [M[0]]); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'over', 'Züge nach Spielende angenommen');
  r = await sync(A, g1, 0, M, { p_force: true }); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'over', 'beendete Partie ersetzbar');
  const login = (await rpc('account_login', { p_username: A.u, p_code: A.code }))[0];
  assert.equal(Number(login.highscores.blockboom), full.state.score, 'Profil-Highscore nicht gesetzt');
  step(`Partie beendet (${M.length} Züge, ${full.state.score} Punkte), Rekord + Profil-Highscore gesetzt, danach gesperrt`);

  // ── Neue Partie, Rekord bleibt; alte aktive Partie wird beim nächsten Start beendet ──
  s = await rpc('blockboom_state', auth(A));
  const g2 = s.player.next_game_id, seed2 = Number(s.player.next_seed);
  const short = playGame(seed2, { maxMoves: 6 });
  r = await sync(A, g2, 0, short.moves); assert.equal(r.status, 'ok'); assert.equal(r.player.best, full.state.score, 'Rekord bei neuer Partie verloren');
  s = await rpc('blockboom_state', auth(A));
  const g3 = s.player.next_game_id;
  r = await sync(A, g3, 0, []); assert.equal(r.status, 'ok');
  r = await sync(A, g2, 6, [short.moves[0]]); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'replaced', 'ersetzte Partie weiter beschreibbar');
  step('Neue Partie: Rekord bleibt, vorige laufende Partie wird beendet und nicht mehr fortgesetzt');

  // ── B spielt etwas, Freundschaft, Bestenlisten ────────────────────────────
  const sb = await rpc('blockboom_state', auth(B));
  const gb = playGame(Number(sb.player.next_seed), { maxMoves: 40 });
  r = await sync(B, sb.player.next_game_id, 0, gb.moves); assert.equal(r.status, 'ok');
  let lb = await rpc('blockboom_leaderboard', { ...auth(A), p_scope: 'friends', p_limit: 25, p_offset: 0 });
  assert.deepEqual(lb.rows.map(x => x.username), [A.u], 'Freunde-Liste enthält Nicht-Freunde');
  const fid = await rpc('social_friend_request', { ...auth(A), p_target_user_id: B.id });
  await rpc('social_friend_respond', { ...auth(B), p_friendship_id: fid, p_accept: true });
  lb = await rpc('blockboom_leaderboard', { ...auth(A), p_scope: 'friends', p_limit: 25, p_offset: 0 });
  assert.deepEqual(lb.rows.map(x => x.username).sort(), [A.u, B.u].sort(), 'Freund fehlt in der Freunde-Liste');
  const sorted = lb.rows.map(x => x.score); assert.deepEqual(sorted, sorted.slice().sort((a, b) => b - a));
  assert.equal(lb.me.username, A.u); assert.equal(lb.me.me, true); assert.equal(lb.me.score, full.state.score);
  for (const scope of ['global', 'week', 'month']) {
    const all = await rpc('blockboom_leaderboard', { ...auth(A), p_scope: scope, p_limit: 100, p_offset: 0 });
    const meRow = all.rows.find(x => x.username === A.u);
    assert.ok(meRow, `${scope}: eigener Eintrag fehlt`); assert.equal(meRow.score, full.state.score);
    assert.ok(all.rows.find(x => x.username === B.u), `${scope}: B fehlt`);
    assert.equal(all.me.rank, meRow.rank); assert.ok('avatar' in meRow && Array.isArray(meRow.badges) && meRow.games >= 1);
    for (let i = 1; i < all.rows.length; i++) assert.ok(all.rows[i - 1].score >= all.rows[i].score, `${scope}: falsch sortiert`);
  }
  const p1 = await rpc('blockboom_leaderboard', { p_username: null, p_code: null, p_scope: 'global', p_limit: 1, p_offset: 0 });
  const p2 = await rpc('blockboom_leaderboard', { p_username: null, p_code: null, p_scope: 'global', p_limit: 1, p_offset: 1 });
  assert.equal(p1.rows.length, 1); assert.equal(p1.me, null);
  if (p1.total > 1) assert.notEqual(p1.rows[0].user_id, p2.rows[0].user_id, 'Seiten überlappen');
  await assert.rejects(rpc('blockboom_leaderboard', { p_username: null, p_code: null, p_scope: 'friends', p_limit: 5, p_offset: 0 }), /Anmeldung/);
  step('Bestenlisten: Freunde (nur bestätigte), Global, Woche, Monat, eigener Rang, Seiten, Gäste nur öffentlich');

  // ── Verlauf + Statistik ───────────────────────────────────────────────────
  const hist = await rpc('blockboom_history', { ...auth(A), p_limit: 10 });
  assert.equal(hist[0].score, full.state.score); assert.equal(hist[0].status, 'over');
  s = await rpc('blockboom_state', auth(A));
  assert.equal(s.player.stats.games, 2, 'gespielte Partien'); assert.equal(s.player.stats.max_combo, Math.max(full.state.maxCombo, short.state.maxCombo));
  assert.equal(s.player.stats.lines, full.state.lines + short.state.lines);
  assert.equal(s.player.stats.total_score, full.state.score + short.state.score);
  assert.ok(s.player.stats.play_ms > 0);
  step(`Statistik: ${s.player.stats.games} Partien, Ø ${s.player.stats.avg_score}, ${s.player.stats.lines} Linien, Combo ×${s.player.stats.max_combo}`);
} finally {
  for (const p of created) { try { await rpc('account_delete', { p_username: p.u, p_code: p.code }); } catch (e) { console.warn('Aufräumen fehlgeschlagen', p.u, e.message); } }
}
// Nach dem Löschen sind auch die Partien weg (Cascade)
const after = await rpc('blockboom_leaderboard', { p_username: null, p_code: null, p_scope: 'global', p_limit: 100, p_offset: 0 });
assert.ok(!after.rows.some(x => x.username === A.u || x.username === B.u), 'Test-Accounts noch in der Bestenliste');
step('Test-Accounts samt Partien entfernt');
