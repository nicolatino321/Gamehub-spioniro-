// 2048: Parität zwischen games/2048/logic.js und private.g2048_run (PostgreSQL).
// Spielt Bot-Partien in JS, lässt dieselben Züge in Postgres nachrechnen (komplett und in Teilstücken)
// und vergleicht den Zustand. Prüft außerdem, dass regelwidrige Züge abgelehnt werden.
// Alles läuft in EINER Transaktion mit ROLLBACK – die Datenbank wird nicht verändert.
//
// Aufruf: node scripts/test-2048-sql.mjs
//   psql-Befehl über G2048_PSQL anpassbar (Standard: Raspberry Pi per SSH, siehe Projektdoku).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { L, playGame } from './g2048-bot.mjs';

const PSQL = process.env.G2048_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres';
const schema = readFileSync(new URL('../supabase/schema/76_g2048.sql', import.meta.url), 'utf8');

const cases = [];
for (let i = 0; i < 10; i++) { const seed = 1 + (i * 2654435761 + 7001) % 2147483646; cases.push({ seed, ...playGame(seed, { maxMoves: 3000 }) }); }
cases.push({ seed: 2147483646, ...playGame(2147483646) });            // Randwert der Seed-Normalisierung
cases.push({ seed: 5, ...playGame(5, { maxMoves: 0 }) });             // nur Startfeld
assert.ok(cases.some(c => c.state.over), 'mindestens eine Partie endet');

const arr = moves => moves.length ? `array[${moves.join(',')}]::smallint[]` : `'{}'::smallint[]`;
const jsSnap = st => ({ board: st.board, rng: st.rng, score: st.score, moves: st.moves, merges: st.merges, maxTile: st.maxTile, over: st.over });

let sql = `\\set ON_ERROR_STOP on\n\\pset format unaligned\n\\pset tuples_only on\nbegin;\nset local client_min_messages = warning;\n${schema}\n`;
sql += `create function pg_temp.g2_try(p_seed bigint, p_moves smallint[]) returns text language plpgsql as $f$
begin perform private.g2048_run(p_seed, null, p_moves); return 'ok';
exception when raise_exception then return sqlerrm; end $f$;\n`;
cases.forEach((c, i) => {
  sql += `select 'full${i}|' || private.g2048_run(${c.seed}, null, ${arr(c.moves)})::text;\n`;
  const a = Math.floor(c.moves.length / 3), b = Math.floor(c.moves.length * 2 / 3);
  sql += `select 'part${i}|' || private.g2048_run(${c.seed}, private.g2048_run(${c.seed}, private.g2048_run(${c.seed}, null, ${arr(c.moves.slice(0, a))}), ${arr(c.moves.slice(a, b))}), ${arr(c.moves.slice(b))})::text;\n`;
});
// Regelwidrige Züge
const g0 = cases[0];
const ended = cases.find(c => c.state.over);
// Erste Stellung in Partie 0, in der eine Richtung nichts verschiebt → genau dieser Zug muss abgelehnt werden
let blockedMoves = null;
{ const s = L.newGame(g0.seed);
  for (let i = 0; i <= g0.moves.length && !blockedMoves; i++) {
    const d = [0, 1, 2, 3].find(x => !L.canMoveDir(s.board, x));
    if (d != null) blockedMoves = g0.moves.slice(0, i).concat([d]);
    else if (i < g0.moves.length) L.applyMove(s, g0.moves[i]);
  } }
assert.ok(blockedMoves, 'keine blockierte Stellung gefunden');
const bad = {
  format: [4],
  negative: [-1],
  blocked: blockedMoves,
  afterEnd: ended.moves.concat([0]),
};
for (const [k, moves] of Object.entries(bad)) sql += `select 'bad_${k}|' || pg_temp.g2_try(${k === 'afterEnd' ? ended.seed : g0.seed}, ${arr(moves)});\n`;
sql += 'rollback;\n';

const t0 = Date.now();
const [cmd, ...args] = PSQL.split(' ');
const res = spawnSync(cmd, args, { input: sql, encoding: 'utf8', maxBuffer: 64 << 20 });
if (res.status !== 0) { console.error(res.stderr || res.stdout); process.exit(1); }
const out = Object.fromEntries(res.stdout.split(/\r?\n/).filter(l => /^\w+\|/.test(l)).map(l => { const i = l.indexOf('|'); return [l.slice(0, i), l.slice(i + 1)]; }));

cases.forEach((c, i) => {
  const want = jsSnap(c.state);
  for (const kind of ['full', 'part']) {
    assert.ok(out[kind + i], `${kind}${i}: keine Antwort vom Server`);
    const got = JSON.parse(out[kind + i]);
    for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], `${kind}${i} (Seed ${c.seed}, ${c.moves.length} Züge): Feld ${k} weicht ab`);
  }
});
const totalMoves = cases.reduce((s, c) => s + c.moves.length, 0);
console.log(`✓ ${cases.length} Partien (${totalMoves} Züge, Punkte bis ${Math.max(...cases.map(c => c.state.score))}, Kachel bis ${2 ** Math.max(...cases.map(c => c.state.maxTile))}) identisch in JS und SQL – komplett und inkrementell`);

for (const k of Object.keys(bad)) {
  assert.ok(out['bad_' + k], `bad_${k}: keine Antwort`);
  assert.notEqual(out['bad_' + k], 'ok', `regelwidrige Zugfolge „${k}“ wurde akzeptiert`);
  assert.match(out['bad_' + k], /^g2048:/, `„${k}“: unerwartete Fehlermeldung ${out['bad_' + k]}`);
}
for (const [k, moves] of Object.entries(bad)) assert.throws(() => L.replay(k === 'afterEnd' ? ended.seed : g0.seed, moves), /ungültiger Zug/, `JS akzeptiert „${k}“`);
console.log(`✓ Regelwidrige Züge (${Object.keys(bad).join(', ')}) werden in SQL und JS abgelehnt`);
console.log(`  (Laufzeit inkl. Verbindung: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
