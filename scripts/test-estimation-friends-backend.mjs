// Schätzfragen: Daily-Bestenliste nur mit Freunden (estimation_daily_friends) – Live-Test gegen das Backend aus env.js.
// Legt drei Test-Accounts „qestX…“ an (A und B befreundet, C fremd) und löscht sie am Ende über account_delete.
// Prüft: Gast → login, nur Du + bestätigte Freunde, keine Fremden, Sortierung nach Punkten, Punkte je Frage, erst mit allen 3 Antworten.
// Aufruf: node scripts/test-estimation-friends-backend.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
const run = Date.now().toString(36).slice(-6);
const mk = (n, name, code) => ({ u: `qest${n}${run}`, name, code });
const A = mk('a', 'QA Est A', 'QE1A'), B = mk('b', 'QA Est B', 'QE2B'), C = mk('c', 'QA Est C', 'QE3C');
const auth = p => ({ p_username: p.u, p_code: p.code });
const created = [];
const answer = (p, slot, guess) => rpc('estimation_daily_answer', { p_player_id: 'qa-est-' + p.u, p_player_name: p.name, p_slot: slot, p_guess: guess, ...auth(p) });
try {
  for (const p of [A, B, C]) { p.code = await rpc('account_register', { p_username: p.u, p_display_name: p.name, p_code: p.code }); created.push(p); p.id = (await rpc('account_login', { p_username: p.u, p_code: p.code }))[0]?.user_id; }
  assert.ok(A.id && B.id && C.id);

  const guest = await rpc('estimation_daily_friends', { p_username: null, p_code: null });
  assert.equal(guest.login, true); assert.deepEqual(guest.rows, []);
  const bad = await rpc('estimation_daily_friends', { p_username: A.u, p_code: 'XXXX' });
  assert.equal(bad.login, true, 'falscher Code wie Gast');
  step('Gast und falscher Code: login = true, keine Zeilen');

  const fid = await rpc('social_friend_request', { ...auth(A), p_target_user_id: B.id });
  await rpc('social_friend_respond', { ...auth(B), p_friendship_id: fid, p_accept: true });

  const st = await rpc('estimation_daily_state', { p_player_id: 'qa-est-' + A.u, ...auth(A) });
  assert.equal(st.questions.length, 3);
  // A: nur zwei Antworten → noch nicht in der Liste
  await answer(A, 1, 1000); await answer(A, 2, 1000);
  assert.deepEqual((await rpc('estimation_daily_friends', auth(A))).rows, [], 'Erst mit allen drei Fragen in der Liste');
  const aDone = await answer(A, 3, 1000);
  // B: bessere Schätzungen (nahe der Lösung) als A; C: fremd
  const bd = [];
  for (const slot of [1, 2, 3]) {
    const s = await rpc('estimation_daily_state', { p_player_id: 'qa-est-' + A.u, ...auth(A) });
    const ans = Number(s.questions.find(q => q.slot === slot).answer);
    const r = await answer(B, slot, ans); bd.push(r.questions.find(q => q.slot === slot).points);
    await answer(C, slot, ans * 1000);
  }
  const totalA = aDone.questions.reduce((a, q) => a + q.points, 0), totalB = bd.reduce((a, b) => a + b, 0);

  const la = await rpc('estimation_daily_friends', auth(A));
  assert.equal(la.login, false);
  assert.deepEqual(la.rows.map(r => r.user_id).sort(), [A.id, B.id].sort(), 'Nur Du + Freund, keine Fremden');
  assert.ok(la.rows.every(r => r.points >= 0 && Array.isArray(r.per) && r.per.length === 3 && r.username && 'avatar' in r && 'badges' in r), 'Zeilenformat');
  assert.equal(la.rows.find(r => r.me).user_id, A.id); assert.equal(la.rows.find(r => r.me).points, totalA);
  assert.equal(la.rows.find(r => r.user_id === B.id).points, totalB);
  assert.ok(la.rows[0].points >= la.rows[1].points, 'Sortierung nach Punkten absteigend');
  assert.equal(la.rows[0].user_id, B.id, 'B (genaue Schätzungen) liegt vorn'); assert.equal(la.rows[0].rank, 1);
  assert.equal(la.me.user_id, A.id); assert.equal(la.total, 2);
  const lb = await rpc('estimation_daily_friends', auth(B));
  assert.deepEqual(lb.rows.map(r => r.user_id).sort(), [A.id, B.id].sort());
  const lc = await rpc('estimation_daily_friends', auth(C));
  assert.deepEqual(lc.rows.map(r => r.user_id), [C.id], 'C hat keine Freunde: nur sich selbst');
  step('Freunde-Rangliste: nur Du + bestätigte Freunde, nach Punkten sortiert, Punkte je Frage, erst mit allen 3 Antworten, Fremde unsichtbar');
  console.log('Schätzfragen-Freunde-Backend OK');
} finally {
  for (const p of created) { try { await rpc('account_delete', auth(p)); } catch (e) { console.warn('Aufräumen fehlgeschlagen:', p.u, e.message); } }
}
