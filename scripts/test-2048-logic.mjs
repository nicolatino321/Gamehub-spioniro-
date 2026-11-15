// 2048: Regeln von games/2048/logic.js (Schieben, Verschmelzen, Zufall, Ende) und der Speicher-Abgleich
// aus games/2048/store.js. Läuft ohne Browser und ohne Server (auch im CI-Check).
// Aufruf: node scripts/test-2048-logic.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { L, playGame } from './g2048-bot.mjs';

const require = createRequire(import.meta.url);
const Store = require('../games/2048/store.js');

// ── Schieben + Verschmelzen ─────────────────────────────────────────────
const row = (a) => { const b = new Array(16).fill(0); a.forEach((e, i) => { b[i] = e; }); return b; };
let r = L.slide(row([1, 1, 1, 1]), 3);                 // 2 2 2 2 nach links → 4 4 . .
assert.deepEqual(r.board.slice(0, 4), [2, 2, 0, 0]); assert.equal(r.gained, 8); assert.equal(r.merged.length, 2);
r = L.slide(row([1, 1, 1, 1]), 1);                     // nach rechts → . . 4 4
assert.deepEqual(r.board.slice(0, 4), [0, 0, 2, 2]);
r = L.slide(row([2, 1, 1, 0]), 3);                     // 4 2 2 . → 4 4 . . (keine Kettenverschmelzung)
assert.deepEqual(r.board.slice(0, 4), [2, 2, 0, 0]); assert.equal(r.gained, 4);
r = L.slide(row([1, 1, 2, 0]), 1);                     // 2 2 4 . nach rechts → . . 4 4
assert.deepEqual(r.board.slice(0, 4), [0, 0, 2, 2]); assert.equal(r.gained, 4);
r = L.slide(row([1, 0, 0, 1]), 3);                     // Lücken werden übersprungen
assert.deepEqual(r.board.slice(0, 4), [2, 0, 0, 0]);
r = L.slide(row([1, 2, 3, 4]), 3);                     // nichts bewegt sich
assert.equal(r.changed, false);
// Spalten: hoch / runter
const col = row([]); col[0] = 1; col[4] = 1; col[12] = 2;
r = L.slide(col, 0); assert.equal(r.board[0], 2); assert.equal(r.board[4], 2); assert.equal(r.board[12], 0);
r = L.slide(col, 2); assert.equal(r.board[12], 2); assert.equal(r.board[8], 2); assert.equal(r.board[0], 0);
// Bewegungen für Animationen: jede Kachel genau einmal, Ziel stimmt mit dem neuen Feld überein
const b0 = [1, 1, 2, 2, 0, 3, 0, 3, 4, 0, 0, 4, 1, 2, 1, 2];
for (let d = 0; d < 4; d++) {
  const s = L.slide(b0, d);
  assert.equal(s.moves.length, b0.filter(Boolean).length, 'Bewegung je Kachel');
  for (const m of s.moves) assert.ok(s.board[m.to] > 0, 'Ziel ist belegt');
}

// ── Spielende ───────────────────────────────────────────────────────────
assert.equal(L.canMove([1, 2, 1, 2, 2, 1, 2, 1, 1, 2, 1, 2, 2, 1, 2, 1]), false);
assert.equal(L.canMove([1, 2, 1, 2, 2, 1, 2, 1, 1, 2, 1, 2, 2, 1, 2, 2]), true);
assert.equal(L.canMove([1, 2, 1, 2, 2, 1, 2, 1, 1, 2, 1, 2, 2, 1, 2, 0]), true);

// ── Neue Partie + Zufall ────────────────────────────────────────────────
const g = L.newGame(12345);
assert.equal(g.board.filter(Boolean).length, 2, 'zwei Startkacheln');
assert.ok(g.board.every(e => e === 0 || e === 1 || e === 2));
assert.deepEqual(L.newGame(12345).board, g.board, 'gleicher Seed → gleiches Feld');
assert.equal(L.normalizeSeed(0), 1); assert.equal(L.normalizeSeed(2147483646), 1); assert.equal(L.normalizeSeed(-5), 6);
// Ungültige Züge ändern nichts
const st0 = L.newGame(7); const snap0 = JSON.stringify(st0);
assert.equal(L.applyMove(st0, 4).ok, false); assert.equal(L.applyMove(st0, -1).ok, false); assert.equal(L.applyMove(st0, 'x').ok, false);
assert.equal(JSON.stringify(st0), snap0);
const blocked = [0, 1, 2, 3].find(d => !L.canMoveDir(st0.board, d));
if (blocked != null) { assert.equal(L.applyMove(st0, blocked).reason, 'blocked'); assert.equal(JSON.stringify(st0), snap0); }

// ── Bot-Partien: Determinismus, Punkte = Summe der Verschmelzungen, 4er-Anteil ≈ 10 % ──
let fours = 0, spawns = 0, best = 0;
for (let i = 0; i < 12; i++) {
  const seed = 1 + (i * 2654435761) % 2147483646;
  const { moves, state, events } = playGame(seed, { maxMoves: 4000 });
  assert.ok(state.over || moves.length === 4000);
  const again = L.replay(seed, moves);
  assert.deepEqual(L.snapshot(again), L.snapshot(state), 'Replay identisch');
  const sum = events.reduce((a, e) => a + e.gained, 0);
  assert.equal(state.score, sum, 'Punkte = Summe der Verschmelzungen');
  assert.equal(state.moves, moves.length);
  events.forEach(e => { if (e.spawn) { spawns++; if (e.spawn.e === 2) fours++; } });
  best = Math.max(best, state.maxTile);
  // Nach Spielende sind weitere Züge ungültig, Replay mit Zusatzzug wirft
  if (state.over) assert.throws(() => L.replay(seed, moves.concat([0])), /g2048: ungültiger Zug/);
}
assert.ok(fours / spawns > 0.06 && fours / spawns < 0.14, `4er-Anteil ${fours}/${spawns}`);
assert.ok(best >= 9, 'Bot erreicht mindestens 512');
// Beschädigte Zugliste wird erkannt
assert.throws(() => L.replay(99, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), /g2048: ungültiger Zug/);

// ── Speicher-Abgleich (gleiche Logik wie Block Boom) ────────────────────
const local = { gameId: 'g1', official: true, moves: [0, 1, 2], synced: 1, status: 'active' };
assert.equal(Store.reconcile(local, { current: { id: 'g1', status: 'active', moves: [0], version: 1 } }).action, 'push');
assert.equal(Store.reconcile(local, { current: { id: 'g1', status: 'active', moves: [0, 1, 2], version: 3 } }).action, 'keep');
assert.equal(Store.reconcile(local, { current: { id: 'g1', status: 'active', moves: [0, 1, 2, 3], version: 4 } }).action, 'adopt');
assert.equal(Store.reconcile(local, { current: { id: 'g1', status: 'active', moves: [0, 3], version: 2 } }).action, 'conflict');
assert.equal(Store.reconcile({ ...local, gameId: 'n1', synced: 0 }, { player: { next_game_id: 'n1' } }).action, 'push');
assert.equal(Store.KEY_PREFIX, 'g2048:save:v1:');

// ── SQL-Datei: Engine und RPCs vorhanden, Regeln-Kommentar aktuell ──────
const sql = readFileSync(new URL('../supabase/schema/76_g2048.sql', import.meta.url), 'utf8');
for (const f of ['private.g2048_run', 'public.g2048_state', 'public.g2048_sync', 'public.g2048_leaderboard', 'public.g2048_history'])
  assert.ok(sql.includes('function ' + f), f + ' fehlt');
assert.ok(sql.includes('48271') && sql.includes("'{g2048}'"), 'Zufall/Highscore-Schlüssel');

console.log(`✓ 2048-Logik: Schieben, Verschmelzen, Zufall (4er ${(100 * fours / spawns).toFixed(1)} %), Spielende, Replay, Abgleich – Bot bis ${2 ** best}`);
