// Solitär: Parität games/solitaire/logic.js ↔ supabase/schema/68_solitaire.sql in einem eingebetteten Postgres (PGlite),
// dazu Server-Ablauf (neue Partie, Sync, Konflikt, Undo, Siegpartie, Bestenliste, Statistik) und Rechte.
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-solitaire-sql.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { solve } from './solitaire-test-helpers.mjs';
const require = createRequire(import.meta.url), L = require('../games/solitaire/logic.js');

let PGlite;
try { ({ PGlite } = await import('@electric-sql/pglite')); }
catch (_) { console.error('PGlite fehlt: npm i --no-save @electric-sql/pglite'); process.exit(1); }
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema if not exists private;
create table public.accounts (id uuid primary key default gen_random_uuid(), username text unique not null, code text not null,
  ban_leaderboard boolean default false, locked boolean default false);
create function public._social_require_account(p_username text, p_code text) returns public.accounts language plpgsql as $$
declare a public.accounts; begin select * into a from public.accounts where username = lower(p_username) and code = p_code;
  if not found then raise exception 'Anmeldung fehlgeschlagen'; end if; return a; end $$;
insert into public.accounts(username, code) values ('anna', 'A1A1'), ('ben', 'B2B2');`);
await db.exec(readFileSync(new URL('../supabase/schema/68_solitaire.sql', import.meta.url), 'utf8'));
const q = async (sql, args) => (await db.query(sql, args)).rows[0];
const rpc = async (fn, args) => (await q(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`, args)).r;
const fails = async (sql, args) => { try { await db.query(sql, args); return false; } catch (_) { return true; } };

// 1) Parität: zufällige Partien mit Nachziehen, Zügen, Rückgängig in beiden Modi
let games = 0, actions = 0;
for (const seed of [1, 2, 701, 99999, 123456789, 2147483646]) for (const mode of [1, 3]) {
  const events = [], stack = [];
  let s = L.create(seed, mode);
  for (let i = 0; i < 160 && !s.won; i++) {
    if (i % 13 === 12 && stack.length) { events.push({ type: 'undo' }); s = stack.pop(); continue; }
    const legal = L.legalMoves(s), a = i % 4 === 0 || !legal.length ? { type: 'draw' } : legal[(seed + i * 17) % legal.length];
    const n = L.apply(s, a); if (!n) break;
    stack.push(s); s = n; events.push(a);
  }
  const server = (await q('select private.solitaire_run($1, $2, $3::jsonb) r', [seed, mode, JSON.stringify(events)])).r;
  assert.deepEqual(server, s, `Parität Seed ${seed} Modus ${mode}`);
  assert.equal(L.replay(seed, mode, events).state.moves, s.moves);
  games++; actions += events.length;
}
for (const seed of [5, 77, 31337]) for (const mode of [1, 3]) assert.deepEqual((await q('select private.solitaire_create($1, $2) r', [seed, mode])).r, L.create(seed, mode), 'Austeilen');
assert.ok(await fails(`select private.solitaire_run(1, 1, '[{"type":"undo"}]')`), 'Undo ohne Zug angenommen');
assert.ok(await fails(`select private.solitaire_run(1, 1, '[{"type":"move","from":{"pile":"tableau","index":0,"card":0},"to":{"pile":"foundation","index":2}}]')`), 'ungültiges Ziel angenommen');
console.log(`✓ Parität JS ↔ SQL: ${games} Partien, ${actions} Aktionen inkl. Rückgängig; ungültige Züge abgelehnt`);

// 2) Server-Ablauf
const A = ['anna', 'A1A1'];
assert.equal((await rpc('solitaire_state', A)).game, null);
let g = await rpc('solitaire_new', [...A, 3, null]);
assert.ok(g.official && g.events.length === 0);
const draws = [{ type: 'draw' }, { type: 'draw' }, { type: 'draw' }];
const sync = (game, base, events, elapsed = 1000) => rpc('solitaire_sync', [...A, game.id, base, JSON.stringify(events), elapsed, false]);
let r = await sync(g, 0, draws);
assert.equal(r.conflict, false); assert.equal(r.game.events.length, 3);
assert.equal((await sync(g, 0, draws)).game.events.length, 3, 'Wiederholung ist idempotent');
r = await sync(g, 2, [{ type: 'undo' }]);
assert.equal(r.conflict, true, 'abweichender Verlauf = Konflikt');
r = await sync(g, 3, [{ type: 'undo' }]);
assert.deepEqual(L.replay(g.seed, 3, r.game.events).state, L.replay(g.seed, 3, draws.slice(0, 2)).state, 'Undo serverseitig');
const wrongTo = (L.suit(L.replay(g.seed, 3, [...draws, { type: 'undo' }, { type: 'draw' }]).state.waste.at(-1)) + 1) % 4;
assert.ok(await fails('select public.solitaire_sync($1,$2,$3,$4,$5::jsonb,0,false)', [...A, g.id, 4, JSON.stringify([{ type: 'draw' }, { type: 'move', from: { pile: 'waste', index: 0 }, to: { pile: 'foundation', index: wrongTo } }])]), 'Manipulation angenommen');
assert.ok(await fails('select public.solitaire_state($1,$2)', ['anna', 'XXXX']), 'falscher Code');
assert.ok(await fails('select public.solitaire_sync($1,$2,$3,0,$4::jsonb,0,false)', ['ben', 'B2B2', g.id, '[]']), 'fremde Partie');

let won = null;
for (let i = 0; i < 25 && !won; i++) { g = await rpc('solitaire_new', [...A, 1, null]); won = solve(g.seed, 1, 16000); }
assert.ok(won, 'keine Siegpartie im Testbudget');
r = await sync(g, 0, won.events, 120000);
assert.ok(L.replay(g.seed, 1, r.game.events).state.won);
const board = await rpc('solitaire_leaderboard', [1, 'score', null, null]);
assert.equal(board[0].username, 'anna'); assert.equal(board[0].score, L.score(won.state)); assert.equal(board[0].moves, won.state.moves);
const stats = await rpc('solitaire_stats', [...A, 1]);
assert.equal(stats.wins, 1); assert.equal(stats.best, L.score(won.state));
console.log('✓ Server: neue Partie, Sync idempotent, Konflikt, Undo, Manipulation/Anmeldung abgewiesen, Siegpartie in Bestenliste und Statistik');

// 3) Rechte
await db.exec('set role anon');
assert.ok(await fails('select * from public.solitaire_games'), 'Direktzugriff auf Partien');
assert.ok(await fails(`select private.solitaire_run(1, 1, '[]')`), 'private Funktion aufrufbar');
await db.exec('reset role');
console.log('✓ Rechte: keine Direktzugriffe auf Partien und private Funktionen');
