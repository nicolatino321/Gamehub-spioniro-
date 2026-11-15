// 2048 – Live-Test gegen das Backend aus env.js (gleiches Muster wie test-blockboom-backend.mjs).
// Prüft: Seed vom Server, Nachrechnen, Idempotenz, Manipulation (falsche Züge, erfundene Partie, Direktzugriff),
// zweites Gerät, Konflikt + Ersetzen, Spielende + Rekord + Profil-Highscore, Bestenlisten, Verlauf, Statistik.
// Legt zwei Test-Accounts „qg2…“ an und löscht sie am Ende wieder über account_delete (inkl. aller Partien).
// Aufruf: node scripts/test-2048-backend.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { L, playGame, greedyMove } from './g2048-bot.mjs';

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
const A = { u: `qg2a${run}`, name: 'QA 2048 A', code: 'QG1A' }, B = { u: `qg2b${run}`, name: 'QA 2048 B', code: 'QG2B' };
const auth = p => ({ p_username: p.u, p_code: p.code });
const sync = (p, gameId, base, moves, extra) => rpc('g2048_sync', { ...auth(p), p_game_id: gameId, p_base: base, p_moves: moves, p_play_ms: 1000, p_force: false, ...(extra || {}) });

const created = [];
try {
  for (const p of [A, B]) { p.code = await rpc('account_register', { p_username: p.u, p_display_name: p.name, p_code: p.code }); created.push(p); p.id = (await rpc('account_login', { p_username: p.u, p_code: p.code }))[0]?.user_id; }
  assert.ok(A.id && B.id, 'Test-Accounts ohne ID');

  // ── Start: Seed + Partie-ID vom Server ─────────────────────────────────────
  let s = await rpc('g2048_state', auth(A));
  assert.equal(s.current, null); assert.ok(s.player.next_game_id && s.player.next_seed > 0);
  const g1 = s.player.next_game_id, seed1 = Number(s.player.next_seed);
  const full = playGame(seed1, { maxMoves: 3000 }); const M = full.moves;
  assert.ok(full.state.over && M.length > 40, 'Bot-Partie zu kurz');
  let r = await sync(A, g1, 0, M.slice(0, 20));
  assert.equal(r.status, 'ok'); assert.equal(r.game.version, 20); assert.equal(r.game.score, L.replay(seed1, M.slice(0, 20)).score);
  r = await sync(A, g1, 0, M.slice(0, 20)); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 20, 'Wiederholung nicht idempotent');
  r = await sync(A, g1, 10, M.slice(10, 20)); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 20);
  s = await rpc('g2048_state', auth(A)); assert.notEqual(s.player.next_game_id, g1, 'Seed nicht verbraucht');
  step(`Server-Seed, 20 Züge nachgerechnet (${r.game.score} Punkte), Wiederholungen idempotent`);

  // ── Manipulation ───────────────────────────────────────────────────────────
  const st20 = L.replay(seed1, M.slice(0, 20));
  const blocked = [0, 1, 2, 3].find(d => !L.canMoveDir(st20.board, d));
  if (blocked != null) { r = await sync(A, g1, 20, [blocked]); assert.equal(r.status, 'invalid'); assert.match(r.reason, /verschiebt nichts/); }
  r = await sync(A, g1, 20, [7]); assert.equal(r.status, 'invalid');
  r = await sync(A, '00000000-0000-4000-8000-000000000001', 0, M.slice(0, 5)); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'unknown');
  await assert.rejects(rpc('g2048_sync', { ...auth(B), p_game_id: g1, p_base: 20, p_moves: [M[20]], p_play_ms: 0, p_force: false }), /unbekannte Partie/);
  const get = await fetch(`${URL_}/rest/v1/g2048_games?select=score`, { headers: H }); assert.ok(get.status >= 400 || (await get.json()).length === 0, 'Partien direkt lesbar');
  const upd = await fetch(`${URL_}/rest/v1/g2048_players?user_id=eq.${A.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ best_score: 999999 }) });
  assert.ok(upd.status >= 400 || upd.status === 204);
  await assert.rejects(rpc('g2048_run', { p_seed: 1, p_state: null, p_moves: [] }));
  s = await rpc('g2048_state', auth(A)); assert.ok(s.player.best < 999999);
  step('Manipulation abgewiesen: Zug ohne Wirkung, Format, erfundene/fremde Partie, Direktzugriff, Engine nicht öffentlich');

  // ── Zweites Gerät + Konflikt ───────────────────────────────────────────────
  const dev2 = await rpc('g2048_state', auth(A));
  assert.deepEqual(L.snapshot(L.replay(Number(dev2.current.seed), dev2.current.moves)), L.snapshot(st20), 'Zweites Gerät sieht anderen Stand');
  const alt = L.replay(seed1, M.slice(0, 18)), altMoves = M.slice(0, 18);
  const other = [0, 1, 2, 3].find(d => d !== M[18] && L.canMoveDir(alt.board, d));
  if (other != null) {
    L.applyMove(alt, other); altMoves.push(other);
    for (let i = 0; i < 3 && !alt.over; i++) { const d = greedyMove(alt); L.applyMove(alt, d); altMoves.push(d); }
    r = await sync(A, g1, 18, altMoves.slice(18)); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'diverged');
    r = await sync(A, g1, 0, altMoves, { p_force: true }); assert.equal(r.status, 'ok'); assert.equal(r.game.score, alt.score);
    r = await sync(A, g1, 0, M.slice(0, 20), { p_force: true }); assert.equal(r.status, 'ok'); assert.equal(r.game.version, 20);
    step('Zweites Gerät identisch; Konflikt erkannt und bewusst ersetzt');
  } else step('Zweites Gerät identisch (Konflikt-Test übersprungen)');

  // ── Zu Ende spielen → Rekord + Profil-Highscore ────────────────────────────
  r = await sync(A, g1, 20, M.slice(20));
  assert.equal(r.status, 'ok'); assert.equal(r.game.status, 'over'); assert.equal(r.game.score, full.state.score); assert.equal(r.game.max_tile, full.state.maxTile);
  assert.equal(r.record, true); assert.equal(r.player.best, full.state.score); assert.equal(r.player.best_tile, full.state.maxTile);
  r = await sync(A, g1, M.length, [0]); assert.equal(r.status, 'mismatch'); assert.equal(r.reason, 'over');
  const login = (await rpc('account_login', { p_username: A.u, p_code: A.code }))[0];
  assert.equal(Number(login.highscores.g2048), full.state.score, 'Profil-Highscore nicht gesetzt');
  step(`Partie beendet (${M.length} Züge, ${full.state.score} Punkte, Kachel ${2 ** full.state.maxTile}), Rekord + Profil-Highscore`);

  // ── B spielt, Freundschaft, Bestenlisten ───────────────────────────────────
  const sb = await rpc('g2048_state', auth(B));
  const gb = playGame(Number(sb.player.next_seed), { maxMoves: 30 });
  r = await sync(B, sb.player.next_game_id, 0, gb.moves); assert.equal(r.status, 'ok');
  let lb = await rpc('g2048_leaderboard', { ...auth(A), p_scope: 'friends', p_limit: 25, p_offset: 0 });
  assert.deepEqual(lb.rows.map(x => x.username), [A.u], 'Freunde-Liste enthält Nicht-Freunde');
  const fid = await rpc('social_friend_request', { ...auth(A), p_target_user_id: B.id });
  await rpc('social_friend_respond', { ...auth(B), p_friendship_id: fid, p_accept: true });
  lb = await rpc('g2048_leaderboard', { ...auth(A), p_scope: 'friends', p_limit: 25, p_offset: 0 });
  assert.deepEqual(lb.rows.map(x => x.username).sort(), [A.u, B.u].sort());
  assert.equal(lb.me.score, full.state.score); assert.equal(lb.me.tile, full.state.maxTile);
  for (const scope of ['global', 'week', 'month']) {
    const all = await rpc('g2048_leaderboard', { ...auth(A), p_scope: scope, p_limit: 100, p_offset: 0 });
    const meRow = all.rows.find(x => x.username === A.u);
    assert.ok(meRow, `${scope}: eigener Eintrag fehlt`); assert.equal(meRow.score, full.state.score);
    for (let i = 1; i < all.rows.length; i++) assert.ok(all.rows[i - 1].score >= all.rows[i].score, `${scope}: falsch sortiert`);
  }
  const pub = await rpc('g2048_leaderboard', { p_username: null, p_code: null, p_scope: 'global', p_limit: 5, p_offset: 0 });
  assert.equal(pub.me, null);
  await assert.rejects(rpc('g2048_leaderboard', { p_username: null, p_code: null, p_scope: 'friends', p_limit: 5, p_offset: 0 }), /Anmeldung/);
  step('Bestenlisten: Freunde (nur bestätigte), Global, Woche, Monat mit Kachel, Gäste nur öffentlich');

  // ── Verlauf + Statistik ────────────────────────────────────────────────────
  const hist = await rpc('g2048_history', { ...auth(A), p_limit: 10 });
  assert.equal(hist[0].score, full.state.score); assert.equal(hist[0].status, 'over');
  s = await rpc('g2048_state', auth(A));
  assert.equal(s.player.stats.games, 1); assert.equal(s.player.stats.max_tile, full.state.maxTile);
  assert.equal(s.player.stats.merges, full.state.merges); assert.ok(s.player.stats.play_ms > 0);
  step(`Statistik: ${s.player.stats.games} Partie, Kachel ${2 ** s.player.stats.max_tile}, ${s.player.stats.merges} Verschmelzungen`);
} finally {
  for (const p of created) { try { await rpc('account_delete', { p_username: p.u, p_code: p.code }); } catch (e) { console.warn('Aufräumen fehlgeschlagen', p.u, e.message); } }
}
const after = await rpc('g2048_leaderboard', { p_username: null, p_code: null, p_scope: 'global', p_limit: 100, p_offset: 0 });
assert.ok(!after.rows.some(x => x.username === A.u || x.username === B.u), 'Test-Accounts noch in der Bestenliste');
step('Test-Accounts samt Partien entfernt');
