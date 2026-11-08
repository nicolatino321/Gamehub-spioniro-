// Block Boom: Parität zwischen games/blockboom/logic.js und private.blockboom_run (PostgreSQL).
// Spielt Bot-Partien in JS, lässt dieselben Züge in Postgres nachrechnen (komplett und in Teilstücken)
// und vergleicht Zustand für Zustand. Prüft außerdem, dass regelwidrige Züge abgelehnt werden.
// Alles läuft in EINER Transaktion mit ROLLBACK – die Datenbank wird nicht verändert.
//
// Aufruf: node scripts/test-blockboom-sql.mjs
//   psql-Befehl über BLOCKBOOM_PSQL anpassbar (Standard: Raspberry Pi per SSH, siehe Projektdoku).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { L, playGame, boardMask } from './blockboom-bot.mjs';

const PSQL = process.env.BLOCKBOOM_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres';
const schema = readFileSync(new URL('../supabase/schema/65_blockboom.sql', import.meta.url), 'utf8');

const cases = [];
// Partien mit Strahlsuche (lang, erreichen höhere Stufen) und gierigem Bot (kurz), verschiedene Seeds
for (let i = 0; i < 4; i++) cases.push({ seed: 7001 + i * 104729, ...playGame(7001 + i * 104729, { bot: 'plan', maxMoves: 900 }) });
for (let i = 0; i < 8; i++) cases.push({ seed: 1 + i * 2654435761 % 2147483646, ...playGame(1 + i * 2654435761 % 2147483646) });
cases.push({ seed: 2147483646, ...playGame(2147483646) });            // Randwert der Seed-Normalisierung
const levels = cases.map(c => L.levelFor(c.state.score));
assert.ok(Math.max(...levels) >= 2, 'Testpartien erreichen keine höhere Schwierigkeitsstufe');

const arr = moves => `array[${moves.join(',')}]::smallint[]`;
const jsSnap = st => ({
  board: boardMask(st.board), hand: st.hand, lastSet: st.lastSet, rng: st.rng, score: st.score, combo: st.combo,
  streak: st.streak, lines: st.lines, maxCombo: st.maxCombo, perfects: st.perfects, placed: st.placed,
  moves: st.moves, over: st.over,
});

let sql = `\\set ON_ERROR_STOP on\n\\pset format unaligned\n\\pset tuples_only on\nbegin;\nset local client_min_messages = warning;\n${schema}\n`;
sql += `create function pg_temp.bb_try(p_seed bigint, p_moves smallint[]) returns text language plpgsql as $f$
begin perform private.blockboom_run(p_seed, null, p_moves); return 'ok';
exception when raise_exception then return sqlerrm; end $f$;\n`;
cases.forEach((c, i) => {
  sql += `select 'full${i}|' || private.blockboom_run(${c.seed}, null, ${arr(c.moves)})::text;\n`;
  // inkrementell in drei Teilstücken (wie bei der Synchronisierung)
  const a = Math.floor(c.moves.length / 3), b = Math.floor(c.moves.length * 2 / 3);
  sql += `select 'part${i}|' || private.blockboom_run(${c.seed}, private.blockboom_run(${c.seed}, private.blockboom_run(${c.seed}, null, ${arr(c.moves.slice(0, a))}), ${arr(c.moves.slice(a, b))}), ${arr(c.moves.slice(b))})::text;\n`;
});
// Regelwidrige Züge
const g0 = cases[4];
const st0 = L.newGame(g0.seed);
const bigSlot = st0.hand.findIndex(id => id >= 0 && (L.SHAPES[id].h > 1 || L.SHAPES[id].w > 1));
const big = L.SHAPES[st0.hand[bigSlot]];
const outsideMove = big.h > 1 ? L.encodeMove(bigSlot, 9 - big.h, 0) : L.encodeMove(bigSlot, 0, 9 - big.w);
// Zweiter Zug, der den ersten überdeckt (anderer Platz, Position im Feld, aber belegt)
const st1 = L.newGame(g0.seed); L.applyMove(st1, g0.moves[0]);
let overlapMove = null;
for (let s = 0; s < 3 && overlapMove === null; s++) {
  const id = st1.hand[s]; if (id < 0) continue;
  for (let r = 0; r + L.SHAPES[id].h <= 8 && overlapMove === null; r++)
    for (let c = 0; c + L.SHAPES[id].w <= 8; c++) if (!L.canPlace(st1.board, id, r, c)) { overlapMove = L.encodeMove(s, r, c); break; }
}
const bad = {
  outside: [outsideMove],
  overlap: [g0.moves[0], overlapMove],
  reuse: [g0.moves[0], g0.moves[0]],
  format: [192],
  afterEnd: g0.moves.concat([g0.moves[g0.moves.length - 1]]),
};
for (const [k, moves] of Object.entries(bad)) sql += `select 'bad_${k}|' || pg_temp.bb_try(${g0.seed}, ${arr(moves)});\n`;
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
console.log(`✓ ${cases.length} Partien (${cases.reduce((s, c) => s + c.moves.length, 0)} Züge, Punkte bis ${Math.max(...cases.map(c => c.state.score))}, Stufe bis ${Math.max(...levels)}) identisch in JS und SQL – komplett und inkrementell`);

for (const k of Object.keys(bad)) {
  if (!out['bad_' + k]) continue;
  assert.notEqual(out['bad_' + k], 'ok', `regelwidrige Zugfolge „${k}“ wurde akzeptiert`);
  assert.match(out['bad_' + k], /^blockboom:/, `„${k}“: unerwartete Fehlermeldung ${out['bad_' + k]}`);
}
// Die JS-Engine lehnt dieselben Folgen ab
for (const [k, moves] of Object.entries(bad)) assert.throws(() => L.replay(g0.seed, moves), /ungültiger Zug/, `JS akzeptiert „${k}“`);
console.log(`✓ Regelwidrige Züge (${Object.keys(bad).join(', ')}) werden in SQL und JS abgelehnt`);
console.log(`  (Laufzeit inkl. Verbindung: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
