/**
 * logic.js – 2048: Spielregeln, deterministisch und ohne DOM (läuft auch in Node).
 *
 * Gleiche Regeln wie private.g2048_run (supabase/schema/76_g2048.sql). Jede Änderung hier muss dort
 * 1:1 nachgezogen werden – sonst lehnt der Server Züge ab (Test: npm run test:2048-sql).
 *
 *   1. Feld        4 × 4, Wert je Feld als Exponent (0 = leer, 1 = 2, 2 = 4 … 11 = 2048)
 *   2. Zufall      MINSTD (Park–Miller, 48271), nur Ganzzahlen < 2^53 → identisch in SQL
 *   3. Zug         Richtung 0 = hoch, 1 = rechts, 2 = runter, 3 = links. Kacheln rutschen bis zum Rand,
 *                  gleiche Nachbarn verschmelzen einmal pro Zug (vom Zielrand aus gesehen).
 *                  Ein Zug, der nichts verschiebt, ist ungültig.
 *   4. Punkte      Wert jeder neu entstandenen Kachel (2+2 → +4, 1024+1024 → +2048).
 *   5. Neue Kachel nach jedem gültigen Zug: Feld = k-tes freies Feld (Zeile für Zeile) mit
 *                  k = Zufall(Anzahl freier Felder); Wert 4 bei Zufall(10) = 0, sonst 2.
 *                  Zu Beginn zwei Kacheln.
 *   6. Ende        Kein freies Feld und keine gleichen Nachbarn. 2048 beendet die Partie nicht.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.G2048Logic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SIZE = 4, CELLS = 16, RULES_VERSION = 1, WIN_EXP = 11;
  var DIRS = ['up', 'right', 'down', 'left'];

  // ── Zufall (MINSTD) ────────────────────────────────────────────────────────
  var RNG_M = 2147483647;
  function normalizeSeed(seed) {
    var n = Math.floor(Math.abs(Number(seed) || 0)) % (RNG_M - 1);
    return n + 1;                                      // 1 … 2^31-2
  }
  function randInt(st, n) {                            // Ganzzahl in [0, n), Zustand in st.rng
    st.rng = (st.rng * 48271) % RNG_M;
    return Math.floor(((st.rng - 1) * n) / (RNG_M - 1));
  }
  function randomSeed() {
    try {
      var a = new Uint32Array(1);
      (globalThis.crypto || require('crypto').webcrypto).getRandomValues(a);
      return normalizeSeed(a[0]);
    } catch (_) {
      return normalizeSeed(Math.floor(Math.random() * 2147483646));
    }
  }

  // Feld-Indizes einer Linie in Bewegungsrichtung: [0] liegt am Zielrand.
  function lineCells(dir, line) {
    var out = [];
    for (var j = 0; j < SIZE; j++) {
      out.push(dir === 0 ? j * SIZE + line
        : dir === 1 ? line * SIZE + (SIZE - 1 - j)
        : dir === 2 ? (SIZE - 1 - j) * SIZE + line
        : line * SIZE + j);
    }
    return out;
  }

  // Schiebt das Feld (ohne Zustand zu ändern). Ergebnis: neues Feld, Bewegungen, Verschmelzungen, Punkte.
  function slide(board, dir) {
    var next = board.slice(), moves = [], merged = [], gained = 0, changed = false;
    for (var line = 0; line < SIZE; line++) {
      var idx = lineCells(dir, line), tiles = [];
      for (var j = 0; j < SIZE; j++) if (board[idx[j]]) tiles.push({ from: idx[j], e: board[idx[j]] });
      var pos = 0;
      for (var t = 0; t < tiles.length; t++) {
        var target = idx[pos];
        if (t + 1 < tiles.length && tiles[t].e === tiles[t + 1].e) {
          var e = tiles[t].e + 1;
          next[target] = e;
          gained += Math.pow(2, e);
          merged.push({ to: target, e: e });
          moves.push({ from: tiles[t].from, to: target, merge: true });
          moves.push({ from: tiles[t + 1].from, to: target, merge: true });
          t++;
        } else {
          next[target] = tiles[t].e;
          moves.push({ from: tiles[t].from, to: target, merge: false });
        }
        pos++;
      }
      for (; pos < SIZE; pos++) next[idx[pos]] = 0;
    }
    for (var i = 0; i < CELLS; i++) if (next[i] !== board[i]) { changed = true; break; }
    return { board: next, moves: moves, merged: merged, gained: gained, changed: changed };
  }

  function emptyCount(board) { var n = 0; for (var i = 0; i < CELLS; i++) if (!board[i]) n++; return n; }

  function canMove(board) {
    for (var i = 0; i < CELLS; i++) {
      if (!board[i]) return true;
      var r = Math.floor(i / SIZE), c = i % SIZE;
      if (c < SIZE - 1 && board[i] === board[i + 1]) return true;
      if (r < SIZE - 1 && board[i] === board[i + SIZE]) return true;
    }
    return false;
  }
  function canMoveDir(board, dir) { return slide(board, dir).changed; }

  // Neue Kachel: k-tes freies Feld, 10 % eine 4. Liefert { at, e } oder null (Feld voll).
  function spawn(st) {
    var free = emptyCount(st.board);
    if (!free) return null;
    var k = randInt(st, free);
    for (var i = 0; i < CELLS; i++) {
      if (st.board[i]) continue;
      if (k === 0) {
        var e = randInt(st, 10) === 0 ? 2 : 1;
        st.board[i] = e;
        if (e > st.maxTile) st.maxTile = e;
        return { at: i, e: e };
      }
      k--;
    }
    return null;
  }

  function newGame(seed) {
    var st = {
      v: RULES_VERSION, seed: normalizeSeed(seed), rng: normalizeSeed(seed),
      board: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      score: 0, moves: 0, merges: 0, maxTile: 0, over: false,
    };
    spawn(st); spawn(st);
    st.over = !canMove(st.board);
    return st;
  }

  function cloneState(st) {
    return { v: st.v, seed: st.seed, rng: st.rng, board: st.board.slice(), score: st.score, moves: st.moves,
      merges: st.merges, maxTile: st.maxTile, over: st.over };
  }

  // Wendet einen Zug an (verändert st). Liefert ein Ereignis für Animationen
  // oder { ok:false, reason } ohne Änderung.
  function applyMove(st, dir) {
    dir = Number(dir);
    if (!(dir === 0 || dir === 1 || dir === 2 || dir === 3)) return { ok: false, reason: 'format' };
    if (st.over) return { ok: false, reason: 'over' };
    var res = slide(st.board, dir);
    if (!res.changed) return { ok: false, reason: 'blocked' };
    var hadWin = st.maxTile >= WIN_EXP;
    st.board = res.board;
    st.score += res.gained;
    st.merges += res.merged.length;
    for (var m = 0; m < res.merged.length; m++) if (res.merged[m].e > st.maxTile) st.maxTile = res.merged[m].e;
    st.moves++;
    var sp = spawn(st);
    st.over = !canMove(st.board);
    return {
      ok: true, dir: dir, moves: res.moves, merged: res.merged, gained: res.gained, spawn: sp,
      over: st.over, won: !hadWin && st.maxTile >= WIN_EXP, maxTile: st.maxTile,
    };
  }

  // Spielt eine Zugliste ab. Ungültiger Zug → Fehler mit Index (wie der Server).
  function replay(seed, moves) {
    var st = newGame(seed);
    for (var i = 0; i < (moves || []).length; i++) {
      var ev = applyMove(st, moves[i]);
      if (!ev.ok) { var e = new Error('g2048: ungültiger Zug ' + (i + 1) + ' (' + ev.reason + ')'); e.index = i; throw e; }
    }
    return st;
  }

  // Kompakte Zusammenfassung für Speicherstände
  function snapshot(st) {
    return { v: st.v, board: st.board.slice(), rng: st.rng, score: st.score, moves: st.moves, merges: st.merges, maxTile: st.maxTile, over: st.over };
  }
  function sameSnapshot(a, b) {
    if (!a || !b) return false;
    return String(a.board) === String(b.board) && a.rng === b.rng && a.score === b.score && a.moves === b.moves && a.over === b.over;
  }
  function tileValue(e) { return e ? Math.pow(2, e) : 0; }

  return {
    SIZE: SIZE, CELLS: CELLS, RULES_VERSION: RULES_VERSION, WIN_EXP: WIN_EXP, DIRS: DIRS,
    normalizeSeed: normalizeSeed, randInt: randInt, randomSeed: randomSeed,
    lineCells: lineCells, slide: slide, canMove: canMove, canMoveDir: canMoveDir, emptyCount: emptyCount,
    newGame: newGame, cloneState: cloneState, applyMove: applyMove, replay: replay,
    snapshot: snapshot, sameSnapshot: sameSnapshot, tileValue: tileValue,
  };
});
