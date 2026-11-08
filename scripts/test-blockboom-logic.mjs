// Block Boom: Spielregeln ohne Browser (läuft auch im CI-Check).
// Platzierung, Ränder, Reihen/Spalten (auch gleichzeitig), Punkte, Combos, neue Dreiergruppe, Game Over,
// Blockgenerierung (deterministisch, immer spielbar, Balance), Speicher-Abgleich, Formen identisch mit SQL.
// Aufruf: node scripts/test-blockboom-logic.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { L, playGame, greedyMove } from './blockboom-bot.mjs';

const require = createRequire(import.meta.url);
const Store = require('../games/blockboom/store.js');
const ok = m => console.log('✓ ' + m);
const id = key => L.SHAPES.find(s => s.key === key).id;
// Zustand mit eigenem Feld + eigener Hand (Rest wie neue Partie)
function make(rows, hand) {
  const st = L.newGame(4242);
  st.board = L.emptyBoard();
  (rows || []).forEach((line, r) => [...line].forEach((ch, c) => { if (ch !== '.') st.board[r * 8 + c] = Number(ch) || 1; }));
  st.hand = hand.map(k => (k == null ? -1 : id(k)));
  return st;
}
const mv = (slot, r, c) => L.encodeMove(slot, r, c);

// ── Formen ──────────────────────────────────────────────────────────────────────
assert.equal(L.SHAPES.length, 37);
const patterns = new Set();
for (const s of L.SHAPES) {
  assert.ok(s.color >= 1 && s.color <= 8, `${s.key}: Farbe`);
  assert.equal(s.n, s.cells.length);
  assert.ok(s.cells.some(([r]) => r === 0) && s.cells.some(([, c]) => c === 0), `${s.key}: Rahmen nicht bündig`);
  assert.equal(Math.max(...s.cells.map(([r]) => r)) + 1, s.h); assert.equal(Math.max(...s.cells.map(([, c]) => c)) + 1, s.w);
  // zusammenhängend (4er-Nachbarschaft)
  const seen = new Set(['0']); const q = [0]; const set = new Set(s.cells.map(([r, c]) => r * 8 + c)); q[0] = [...set][0]; seen.clear(); seen.add(q[0]);
  while (q.length) { const k = q.pop(); for (const d of [-8, 8, -1, 1]) { const n = k + d; if (set.has(n) && !seen.has(n) && !(d === -1 && k % 8 === 0) && !(d === 1 && k % 8 === 7)) { seen.add(n); q.push(n); } } }
  assert.equal(seen.size, set.size, `${s.key}: nicht zusammenhängend`);
  const pat = s.cells.map(c => c.join(',')).join(';');
  assert.ok(!patterns.has(pat), `${s.key}: doppelte Form`); patterns.add(pat);
}
for (const k of ['dot', 'i2h', 'i2v', 'i3h', 'i4v', 'i5h', 'o2', 'o3', 'r6h', 'r6v', 'l4a', 'j4b', 't4c', 's4h', 'z4v', 'c3a', 'c5d']) assert.ok(L.SHAPES.some(s => s.key === k), `Form ${k} fehlt`);
// Formen + Gewichte stimmen exakt mit der SQL-Tabelle überein
const sql = readFileSync(new URL('../supabase/schema/65_blockboom.sql', import.meta.url), 'utf8');
const rows = [...sql.matchAll(/\((\d+), '(\w+)', (\d), (\d), (\d), (\d+), '(\w+)', array\[([\d,]+)\]\)/g)];
assert.equal(rows.length, L.SHAPES.length, 'SQL: Anzahl Formen');
rows.forEach(m => {
  const s = L.SHAPES[+m[1]];
  assert.deepEqual([m[2], +m[3], +m[4], +m[5], m[6], m[7], m[8]], [s.key, s.w, s.h, s.n, s.mask.toString(), s.cls, s.weights.join(',')], `SQL-Form ${m[1]} weicht ab`);
});
assert.match(sql, /when v_score >= 15000 then 4 when v_score >= 8000 then 3\s+when v_score >= 4000 then 2 when v_score >= 1500 then 1/, 'SQL: Stufengrenzen');
assert.deepEqual(L.LEVEL_SCORES, [1500, 4000, 8000, 15000]);
ok(`${L.SHAPES.length} Blockformen (Linien 1–5, Quadrate, Rechtecke, L/J, T, S/Z, Ecken), zusammenhängend, identisch mit SQL`);

// ── Platzierung ─────────────────────────────────────────────────────────────────
{
  const st = make(['1.......'], ['o2', 'i3h', 'dot']);
  assert.equal(L.canPlace(st.board, id('o2'), 0, 0), false, 'belegtes Feld akzeptiert');
  assert.equal(L.canPlace(st.board, id('o2'), 0, 1), true);
  assert.equal(L.canPlace(st.board, id('o2'), 7, 0), false, 'unterer Rand verlassen');
  assert.equal(L.canPlace(st.board, id('o2'), 0, 7), false, 'rechter Rand verlassen');
  assert.equal(L.canPlace(st.board, id('o2'), -1, 2), false, 'oberer Rand verlassen');
  assert.equal(L.canPlace(st.board, id('o2'), 2, -1), false, 'linker Rand verlassen');
  assert.equal(L.canPlace(st.board, id('i5h'), 3, 3), true); assert.equal(L.canPlace(st.board, id('i5h'), 3, 4), false);
  assert.equal(L.canPlace(st.board, id('o2'), 6, 6), true, 'Ecke unten rechts');
  const before = JSON.stringify(st);
  assert.equal(L.applyMove(st, mv(0, 0, 0)).ok, false); assert.equal(L.applyMove(st, mv(0, 7, 0)).ok, false);
  assert.equal(JSON.stringify(st), before, 'ungültiger Zug hat den Zustand verändert');
  const ev = L.applyMove(st, mv(0, 0, 1));
  assert.ok(ev.ok); assert.equal(st.hand[0], -1);
  assert.equal(L.applyMove(st, mv(0, 4, 4)).reason, 'used', 'Block doppelt gesetzt');
  assert.equal(L.applyMove(st, 192).ok, false); assert.equal(L.applyMove(st, -1).ok, false);
  assert.equal(st.board[1] && st.board[2] && st.board[9] && st.board[10] ? 1 : 0, 1, 'Quadrat nicht gesetzt');
  ok('Platzierung: keine belegten Felder, kein Verlassen des Felds, kein doppeltes Setzen, ungültige Züge ändern nichts');
}

// ── Linien ──────────────────────────────────────────────────────────────────────
{
  const st = make(['1111111.', '........', '..3.....'], ['dot', 'dot', 'dot']);
  const ev = L.applyMove(st, mv(0, 0, 7));
  assert.deepEqual([ev.rows, ev.cols, ev.lines], [[0], [], 1]);
  assert.ok(st.board.slice(0, 8).every(v => v === 0), 'Reihe nicht entfernt');
  assert.equal(ev.perfect, false);
  assert.equal(ev.points.total, 1 + 10);
}
{
  const col = Array.from({ length: 8 }, (_, r) => (r < 7 ? '...1....' : '........'));
  const st = make(col, ['dot', 'i2h', 'i2h']); st.board[6 * 8 + 4] = 2;
  const ev = L.applyMove(st, mv(0, 7, 3));
  assert.deepEqual([ev.rows, ev.cols], [[], [3]]);
  for (let r = 0; r < 8; r++) assert.equal(st.board[r * 8 + 3], 0, 'Spalte nicht entfernt');
  assert.equal(st.board[6 * 8 + 4], 2, 'Nachbarblock wurde mit entfernt / ist gefallen');
}
{
  // Reihe 3 und Spalte 5 gleichzeitig: Kreuzung zählt als ein Feld, beide Linien zählen
  const rows = Array.from({ length: 8 }, (_, r) => (r === 3 ? '11111.11' : '.....1..'));
  const st = make(rows, ['dot', 'dot', 'dot']);
  st.board[3 * 8 + 5] = 0; st.board[0 * 8 + 5] = 1;
  const ev = L.applyMove(st, mv(1, 3, 5));
  assert.deepEqual([ev.rows, ev.cols, ev.lines, ev.cleared.length], [[3], [5], 2, 15]);
  assert.ok(L.isBoardEmpty(st.board), 'Kreuz nicht komplett entfernt');
  assert.equal(ev.points.lines, 40); assert.equal(ev.perfect, true); assert.equal(ev.points.bonus, 300);
  assert.equal(ev.points.total, 1 + 40 + 300);
}
{
  // Keine Schwerkraft: Block über einer gelöschten Reihe bleibt an seiner Position
  const st = make(['..2.....', '1111111.'], ['dot', 'dot', 'dot']);
  L.applyMove(st, mv(0, 1, 7));
  assert.equal(st.board[2], 2); assert.equal(st.board[8 + 2], 0, 'Block ist nach unten gefallen');
}
ok('Linien: Reihen, Spalten und Kreuzungen gleichzeitig; übrige Blöcke bleiben liegen (keine Schwerkraft)');

// ── Punkte ──────────────────────────────────────────────────────────────────────
assert.deepEqual([1, 2, 3, 4, 5].map(L.linePoints), [10, 40, 90, 160, 250]);
{
  // 3 Reihen auf einmal mit einem senkrechten 3er
  const st = make(['1111111.', '1111111.', '1111111.', '1.......'], ['i3v', 'dot', 'dot']);
  const ev = L.applyMove(st, mv(0, 0, 7));
  assert.equal(ev.lines, 3); assert.equal(ev.points.place, 3); assert.equal(ev.points.lines, 90 * 1); assert.equal(ev.points.total, 93);
}
{
  // 2 Reihen + 2 Spalten = 4 Linien = 160 (×Combo 1) + Quadrat 4 (+ Leerfeld-Bonus)
  const rows = ['11111..1', '11111..1', '.....11.', '.....11.', '.....11.', '.....11.', '.....11.', '.....11.'];
  const st = make(rows, ['o2', 'dot', 'dot']);
  const ev = L.applyMove(st, mv(0, 0, 5));
  assert.deepEqual([ev.rows, ev.cols], [[0, 1], [5, 6]]);
  assert.equal(ev.lines, 4, 'vier Linien erwartet'); assert.equal(ev.points.lines, 160); assert.equal(ev.points.place, 4);
  assert.equal(ev.points.total, 4 + 160 + 300);
}
ok('Punkte: 1 je Quadrat, Linien 10 × n² (10/40/90/160/250), Leerfeld-Bonus 300');

// ── Combo ───────────────────────────────────────────────────────────────────────
{
  assert.deepEqual(L.nextCombo(0, 0, 1), { combo: 1, streak: 0, mult: 1 });
  assert.deepEqual(L.nextCombo(1, 2, 2), { combo: 2, streak: 0, mult: 2 });
  assert.deepEqual(L.nextCombo(1, 0, 0), { combo: 1, streak: 1, mult: 0 });
  assert.deepEqual(L.nextCombo(3, 2, 0), { combo: 0, streak: 3, mult: 0 }, 'Combo nach 3 Zügen ohne Löschung nicht zurückgesetzt');
  assert.deepEqual(L.nextCombo(8, 1, 1), { combo: 8, streak: 0, mult: 8 }, 'Combo über ×8');
  // Ablauf mit echten Zügen: Löschen, 2 Züge ohne, Löschen (×2), 3 Züge ohne → zurück
  const st = make(['1111111.', '1111111.', '1111111.', '1111111.'], [null, null, null]);
  const step = (key, r, c) => { st.hand = [id(key), id('dot'), id('dot')]; return L.applyMove(st, mv(0, r, c)); };
  let ev = step('dot', 0, 7); assert.equal(ev.combo, 1); assert.equal(ev.points.lines, 10);
  ev = step('dot', 6, 0); assert.equal(ev.points.lines, 0); assert.equal(st.combo, 1);
  ev = step('dot', 6, 2); assert.equal(st.combo, 1, 'Combo zu früh verfallen');
  ev = step('dot', 1, 7); assert.equal(ev.combo, 2); assert.equal(ev.points.lines, 20); assert.equal(ev.points.place, 1, 'Multiplikator wirkt auf Platzierungspunkte');
  step('dot', 7, 0); step('dot', 7, 2); assert.equal(st.combo, 2);
  ev = step('dot', 7, 4); assert.equal(st.combo, 0, 'Combo nach 3 Zügen ohne Löschung nicht zurückgesetzt');
  ev = step('dot', 2, 7); assert.equal(ev.combo, 1); assert.equal(st.maxCombo, 2);
  // bis ×8 und nicht weiter
  const st2 = make([], [null, null, null]);
  for (let i = 0; i < 10; i++) {
    st2.board = L.emptyBoard(); for (let c = 0; c < 7; c++) st2.board[c] = 1; st2.board[63] = 1;
    st2.hand = [id('dot'), id('dot'), id('dot')];
    L.applyMove(st2, mv(0, 0, 7));
  }
  assert.equal(st2.combo, 8); assert.equal(st2.maxCombo, 8);
  ok('Combo: ×1, ×2 … bis ×8, hält 3 Züge, verfällt nach 3 Zügen ohne Löschung, nur auf Linienpunkte');
}

// ── Neue Dreiergruppe + Game Over ───────────────────────────────────────────────
{
  const st = L.newGame(99);
  assert.equal(st.hand.filter(x => x >= 0).length, 3);
  const order = [2, 0, 1];
  for (let k = 0; k < 3; k++) {
    const s = order[k], [r, c] = L.placements(st.board, st.hand[s])[0];
    const ev = L.applyMove(st, mv(s, r, c));
    assert.equal(ev.newHand, k === 2, 'neue Gruppe zur falschen Zeit');
  }
  assert.equal(st.hand.filter(x => x >= 0).length, 3, 'nach drei Blöcken keine drei neuen');
  ok('Drei Blöcke in beliebiger Reihenfolge, danach drei neue');
}
{
  // Freie Felder nur als schräges Band (je Reihe/Spalte zwei Lücken → keine Linie voll)
  const band = Array.from({ length: 8 }, (_, r) => [...'11111111'].map((ch, c) => (c === r || c === (r + 1) % 8 ? '.' : ch)).join(''));
  const st = make(band, ['dot', 'o3', 'i5h']);
  assert.equal(L.anyMove(st), true);
  const ev = L.applyMove(st, mv(0, 0, 0));                // 1×1 setzen → o3 und i5h passen nirgends
  assert.equal(ev.lines, 0);
  assert.equal(ev.over, true, 'Game Over nicht erkannt'); assert.equal(st.over, true);
  assert.equal(L.applyMove(st, mv(1, 0, 0)).reason, 'over');
  const st2 = make(band, ['dot', 'o3', 'i2h']);
  const ev2 = L.applyMove(st2, mv(0, 0, 0));
  assert.equal(ev2.over, false, 'Game Over, obwohl der verbleibende 1×2 noch passt');
  assert.equal(L.fitsAnywhere(st2.board, id('o3')), false);
}
ok('Game Over erst, wenn kein verbleibender Block mehr passt');

// ── Blockgenerierung ────────────────────────────────────────────────────────────
{
  assert.deepEqual(L.replay(123, []), L.replay(123, []), 'gleicher Seed → andere Startgruppe');
  const a = playGame(31337), b = playGame(31337);
  assert.deepEqual(a.moves, b.moves); assert.equal(a.state.score, b.state.score);
  const starts = new Set(Array.from({ length: 40 }, (_, i) => L.newGame(1000 + i).hand.join(',')));
  assert.ok(starts.size >= 36, 'Startgruppen wiederholen sich zu oft');

  // Jede neue Gruppe ist sofort spielbar; Verteilung je Stufe; wenig Wiederholungen
  const cls = { 0: {}, 4: {} }; let hands = 0, dupes = 0, unplayable = 0, early = 0, levelSeen = new Set();
  const short = [];
  for (let g = 0; g < 160; g++) {
    const st = L.newGame(5000 + g * 7919); let prev = null, moves = 0;
    const check = () => {
      hands++;
      if (!st.hand.some(x => x >= 0 && L.fitsAnywhere(st.board, x))) unplayable++;
      if (new Set(st.hand).size < 3) dupes++;
      const lv = L.levelFor(st.score); levelSeen.add(lv);
      if (cls[lv]) st.hand.forEach(x => { const c = L.SHAPES[x].cls; cls[lv][c] = (cls[lv][c] || 0) + 1; });
      prev = st.hand.join();
    };
    check();
    while (!st.over && moves < 1500) { const ev = L.applyMove(st, greedyMove(st)); moves++; if (ev.newHand && !st.over) check(); }
    if (moves < 9) early++;
    short.push(moves);
  }
  assert.equal(unplayable, 0, 'unspielbare neue Dreiergruppe erzeugt');
  assert.ok(dupes / hands < 0.06, `zu viele doppelte Formen in einer Gruppe (${(dupes / hands * 100).toFixed(1)} %)`);
  assert.equal(early, 0, 'Partie endet schon in den ersten 9 Zügen (unfaire Startgruppen)');
  const share = (lv, list) => { const t = Object.values(cls[lv]).reduce((a, b) => a + b, 0); return list.reduce((a, c) => a + (cls[lv][c] || 0), 0) / t; };
  const bigStart = share(0, ['large', 'huge']);
  assert.ok(bigStart < 0.16, `zu viele große Formen am Anfang (${(bigStart * 100).toFixed(1)} %)`);
  // Stufe 4: Gewichte direkt prüfen (Bot erreicht sie selten)
  const tot = lv => L.SHAPES.reduce((a, s) => a + s.weights[lv], 0);
  const bigW = lv => L.SHAPES.filter(s => s.cls === 'large' || s.cls === 'huge').reduce((a, s) => a + s.weights[lv], 0) / tot(lv);
  assert.ok(bigW(4) > bigW(0) * 1.7, 'Schwierigkeit steigt nicht mit der Punktzahl');
  short.sort((x, y) => x - y);
  ok(`Generierung: deterministisch, ${hands} Gruppen alle sofort spielbar, ${(dupes / hands * 100).toFixed(1)} % mit Doppel, große Formen anfangs ${(bigStart * 100).toFixed(1)} % → Stufe 4 ${(bigW(4) * 100).toFixed(0)} % (Gewicht), kürzeste Bot-Partie ${short[0]} Züge`);
}
{
  // Auch auf fast vollem Feld: Fallback liefert eine passende Form
  const st = make(Array.from({ length: 8 }, () => '11111111'), [null, null, null]);
  for (let r = 0; r < 8; r++) st.board[r * 8 + (r % 8)] = 0;       // Diagonale frei → nur 1×1 passt
  st.lastSet = [];
  L.generateHand(st);
  assert.ok(st.hand.some(x => L.fitsAnywhere(st.board, x)), 'Fallback ohne passende Form');
  ok('Generierung: auf einem Feld, auf das nur 1×1 passt, enthält die Gruppe trotzdem einen passenden Block');
}

// ── Replay / Zugformat ─────────────────────────────────────────────────────────
{
  for (let s = 0; s < 3; s++) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) assert.deepEqual(L.decodeMove(L.encodeMove(s, r, c)), { slot: s, row: r, col: c });
  const g = playGame(777);
  const re = L.replay(777, g.moves);
  assert.deepEqual(L.snapshot(re), L.snapshot(g.state));
  assert.throws(() => L.replay(777, g.moves.concat([0])), /ungültiger Zug/);
  assert.throws(() => L.replay(778, g.moves), /ungültiger Zug/, 'fremder Seed akzeptiert dieselben Züge');
  const snap = L.snapshot(g.state);
  for (const k of ['board', 'hand', 'rng', 'score', 'combo', 'streak', 'lines', 'maxCombo', 'perfects', 'moves', 'over', 'v']) assert.ok(k in snap, `Speicherformat: ${k} fehlt`);
  ok('Replay: Zugliste + Seed ergeben exakt denselben Zustand; fremde/zusätzliche Züge werden abgelehnt');
}

// ── Speicher-Abgleich (lokal ↔ Server) ──────────────────────────────────────────
{
  const R = Store.reconcile;
  const G = (id, moves, status = 'active', version = moves.length) => ({ id, seed: 1, moves, status, version, score: 0 });
  const loc = (o) => Object.assign({ gameId: 'g1', official: true, moves: [1, 2, 3], synced: 3, status: 'active' }, o);
  assert.deepEqual(R(null, { current: G('g1', [1]) }).action, 'adopt');
  assert.deepEqual(R(null, {}).action, 'none');
  assert.deepEqual(R(loc(), { current: G('g1', [1, 2, 3]) }), { action: 'keep', version: 3 });
  assert.deepEqual(R(loc({ moves: [1, 2, 3, 4, 5], synced: 3 }), { current: G('g1', [1, 2, 3]) }), { action: 'push', from: 3 });
  assert.deepEqual(R(loc({ moves: [1, 2, 3, 4], synced: 1 }), { current: G('g1', [1, 2]) }), { action: 'push', from: 2 }, 'Antwort ging verloren → ab Serverstand nachsenden');
  assert.equal(R(loc(), { current: G('g1', [1, 2, 3, 9]) }).action, 'adopt', 'anderes Gerät weiter: übernehmen (lokal nichts Neues)');
  assert.equal(R(loc({ moves: [1, 2, 3, 4] , synced: 3 }), { current: G('g1', [1, 2, 3, 9]) }).action, 'conflict', 'Divergenz nicht als Konflikt erkannt');
  assert.equal(R(loc({ moves: [1, 2, 3, 4], synced: 3 }), { game: G('g1', [1, 2, 3], 'abandoned'), current: G('g2', []) }).reason, 'replaced');
  assert.equal(R(loc(), { game: G('g1', [1, 2, 3], 'abandoned'), current: G('g2', [7]) }).action, 'adopt');
  assert.equal(R(loc({ gameId: 'g9', moves: [1], synced: 1 }), { current: G('g2', [7]) }).action, 'adopt', 'vollständig gesicherte alte Partie → neue vom anderen Gerät übernehmen');
  assert.deepEqual(R(loc({ gameId: 'n1', moves: [4, 5], synced: 0 }), { current: G('g2', [7]), player: { next_game_id: 'n1' } }), { action: 'push', from: 0 }, 'offline gestartete neue Partie wird nicht hochgeladen');
  assert.equal(R(loc({ gameId: 'zz', moves: [4, 5], synced: 0 }), { current: null, player: { next_game_id: 'n1' } }).action, 'orphan');
  // Gast-/Offline-Partie gegen laufende Online-Partie
  const off = loc({ gameId: 'local-1', official: false, synced: 0 });
  assert.equal(R(off, { current: G('g2', [7]) }).action, 'conflict');
  assert.equal(R(Object.assign({}, off, { abandonedId: 'g2' }), { current: G('g2', [7]) }).action, 'keep', 'bewusst verlassene Online-Partie erneut angeboten');
  assert.equal(R(Object.assign({}, off, { ignoreServer: 'g2@1' }), { current: G('g2', [7]) }).action, 'keep');
  assert.equal(R(Object.assign({}, off, { ignoreServer: 'g2@1' }), { current: G('g2', [7, 8]) }).action, 'conflict', 'neuer Online-Stand nicht erneut angeboten');
  assert.equal(R(off, { current: G('g2', [7], 'over') }).action, 'keep');
  ok('Abgleich: behalten, nachsenden, übernehmen, Konflikt (nie stilles Überschreiben), Offline-Partien');
}

// ── Leistung ────────────────────────────────────────────────────────────────────
{
  const t0 = performance.now(); const g = playGame(4711, { maxMoves: 2000 }); const t1 = performance.now();
  L.replay(4711, g.moves); const t2 = performance.now();
  assert.ok(t2 - t1 < 150, `Replay zu langsam (${(t2 - t1).toFixed(0)} ms)`);
  ok(`Leistung: ${g.moves.length} Züge abspielen in ${(t2 - t1).toFixed(1)} ms`);
}
