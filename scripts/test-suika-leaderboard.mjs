// Suika – Live-Test der Bestenlisten gegen das Backend aus env.js.
// Prüft: Rekord eintragen (account_save behält den höheren Wert), „Alle“ (account_highscores_top),
// „Freunde“ (suika_friends_top: nur ich + bestätigte Freunde, sortiert, falscher Code abgewiesen).
// Legt zwei Test-Accounts „qsk…“ an und löscht sie am Ende wieder.
// Aufruf: node scripts/test-suika-leaderboard.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
const URL_ = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1];
const KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
async function rpc(name, args) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const t = await r.text(); const b = t ? JSON.parse(t) : null;
  if (!r.ok) throw new Error(b?.message || t); return b;
}
const step = m => console.log('✓ ' + m);
const run = Date.now().toString(36).slice(-7);
const A = { u: `qska${run}`, code: 'QS1A' }, B = { u: `qskb${run}`, code: 'QS2B' }, C = { u: `qskc${run}`, code: 'QS3C' };
const auth = p => ({ p_username: p.u, p_code: p.code });
const save = (p, score) => rpc('account_save', { ...auth(p), p_patch: { highscores: { suika: score } } });
const created = [];
try {
  for (const p of [A, B, C]) { p.code = await rpc('account_register', { p_username: p.u, p_display_name: 'QA ' + p.u.slice(3, 4).toUpperCase(), p_code: p.code }); created.push(p); p.id = (await rpc('account_login', { p_username: p.u, p_code: p.code }))[0].user_id; }

  await save(A, 5000000001); await save(B, 5000000002); await save(C, 5000000003);
  await save(A, 5000000000);                       // niedriger → bleibt 5000000001
  const login = (await rpc('account_login', { p_username: A.u, p_code: A.code }))[0];
  assert.equal(Number(login.highscores.suika), 5000000001, 'höherer Rekord wurde überschrieben');
  step('Rekord eintragen: account_save behält den höheren Wert');

  const all = await rpc('account_highscores_top', { p_game: 'suika', p_limit: 50 });
  const names = all.map(r => r.username);
  for (const p of [A, B, C]) assert.ok(names.includes(p.u), p.u + ' fehlt in „Alle“');
  for (let i = 1; i < all.length; i++) assert.ok(Number(all[i - 1].score) >= Number(all[i].score), '„Alle“ falsch sortiert');
  step(`„Alle“: ${all.length} Einträge, absteigend sortiert, Test-Accounts enthalten`);

  // Freunde: zuerst nur ich
  let fr = await rpc('suika_friends_top', { ...auth(A), p_limit: 50 });
  assert.deepEqual(fr.map(r => r.username), [A.u], 'Freunde-Liste enthält Nicht-Freunde');
  // A ↔ B befreunden, C bleibt Fremder
  const fid = await rpc('social_friend_request', { ...auth(A), p_target_user_id: B.id });
  fr = await rpc('suika_friends_top', { ...auth(A), p_limit: 50 });
  assert.deepEqual(fr.map(r => r.username), [A.u], 'offene Anfrage zählt schon als Freund');
  await rpc('social_friend_respond', { ...auth(B), p_friendship_id: fid, p_accept: true });
  fr = await rpc('suika_friends_top', { ...auth(A), p_limit: 50 });
  assert.deepEqual(fr.map(r => r.username), [B.u, A.u], 'Freund fehlt oder falsch sortiert (B hat 5000000002 > A 5000000001)');
  assert.equal(Number(fr[0].score), 5000000002);
  assert.ok('avatar' in fr[0] && Array.isArray(fr[0].badges) && fr[0].display_name);
  const frB = await rpc('suika_friends_top', { ...auth(B), p_limit: 50 });
  assert.deepEqual(frB.map(r => r.username), [B.u, A.u], 'Freundschaft nicht gegenseitig');
  assert.ok(!fr.some(r => r.username === C.u), 'Fremder in der Freunde-Liste');
  await assert.rejects(rpc('suika_friends_top', { p_username: A.u, p_code: 'XXXX', p_limit: 5 }), /wrong code/, 'falscher Code akzeptiert');
  assert.equal((await rpc('suika_friends_top', { ...auth(A), p_limit: 1 })).length, 1, 'Limit wird ignoriert');
  step('„Freunde“: erst nur ich, offene Anfrage zählt nicht, nach Annahme beide sortiert, Fremde draußen, falscher Code abgewiesen');
} finally {
  for (const p of created) { try { await rpc('account_delete', { p_username: p.u, p_code: p.code }); } catch (e) { console.warn('Aufräumen fehlgeschlagen', p.u, e.message); } }
}
const after = await rpc('account_highscores_top', { p_game: 'suika', p_limit: 100 });
assert.ok(!after.some(r => /^qsk/.test(r.username)), 'Test-Accounts noch in der Liste');
step('Test-Accounts entfernt');
