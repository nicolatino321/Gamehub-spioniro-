/**
 * logic.js – Block Boom: komplette Spielregeln ohne DOM (Browser: window.BlockBoomLogic, Node: require).
 *
 * Die Regeln sind deterministisch und 1:1 in PostgreSQL nachgebaut
 * (supabase/schema/65_blockboom.sql → private.blockboom_run). Der Server bekommt
 * nur Seed + Zugliste und rechnet Punkte, Combos und Blockfolge selbst nach.
 * Jede Änderung an Formen, Gewichten, Zufall oder Wertung muss deshalb auch dort
 * erfolgen (Test: npm run test:blockboom-logic prüft Formen/Gewichte gegen die SQL-Datei).
 *
 * Module (Abschnitte):
 *   1. Blockformen      SHAPES, Farben, Größenklassen, Gewichte je Schwierigkeitsstufe
 *   2. Zufall           MINSTD (Park–Miller, 48271), nur Ganzzahlen < 2^53 → identisch in SQL
 *   3. Spielfeld        64 Felder (Index r*8+c), Wert 0 = leer, sonst Farb-ID
 *   4. Platzierung      canPlace / fitsAnywhere
 *   5. Linien           findLines (Reihen + Spalten gleichzeitig)
 *   6. Punkte + Combo   linePoints, Combo-Stufe ×1…×8, Reset nach 3 Zügen ohne Löschung
 *   7. Generierung      Dreiergruppe mit Gewichtung, Wiederholungs-Bremse, Platzierbarkeits-Garantie
 *   8. Spielablauf      newGame / applyMove / replay / Game-Over-Erkennung
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockBoomLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SIZE = 8;
  var CELLS = 64;
  var RULES_VERSION = 1;          // Regelversion (muss zu private.blockboom_run passen)
  var MAX_COMBO = 8;
  var COMBO_WINDOW = 3;           // so viele Züge ohne Löschung → Combo verfällt
  var PERFECT_BONUS = 300;

  // ── 1. Blockformen ──────────────────────────────────────────────────────────
  // Keine Drehung: jede Ausrichtung ist eine eigene Form. Reihenfolge = ID (0…36), nie umsortieren
  // (IDs stehen in gespeicherten Spielständen und in der SQL-Tabelle).
  // Farben: 1 gelb · 2 türkis · 3 grün · 4 pink · 5 blau · 6 orange · 7 lila · 8 rot
  var SHAPE_SRC = [
    ['dot', ['#'], 'tiny', 1],
    ['i2h', ['##'], 'tiny', 2],
    ['i2v', ['#', '#'], 'tiny', 2],
    ['i3h', ['###'], 'small', 3],
    ['i3v', ['#', '#', '#'], 'small', 3],
    ['c3a', ['##', '#.'], 'small', 4],
    ['c3b', ['##', '.#'], 'small', 4],
    ['c3c', ['#.', '##'], 'small', 4],
    ['c3d', ['.#', '##'], 'small', 4],
    ['i4h', ['####'], 'medium', 5],
    ['i4v', ['#', '#', '#', '#'], 'medium', 5],
    ['o2', ['##', '##'], 'medium', 1],
    ['l4a', ['#.', '#.', '##'], 'medium', 6],
    ['l4b', ['###', '#..'], 'medium', 6],
    ['l4c', ['##', '.#', '.#'], 'medium', 6],
    ['l4d', ['..#', '###'], 'medium', 6],
    ['j4a', ['.#', '.#', '##'], 'medium', 5],
    ['j4b', ['#..', '###'], 'medium', 5],
    ['j4c', ['##', '#.', '#.'], 'medium', 5],
    ['j4d', ['###', '..#'], 'medium', 5],
    ['t4a', ['###', '.#.'], 'medium', 7],
    ['t4b', ['.#.', '###'], 'medium', 7],
    ['t4c', ['#.', '##', '#.'], 'medium', 7],
    ['t4d', ['.#', '##', '.#'], 'medium', 7],
    ['s4h', ['.##', '##.'], 'twist', 3],
    ['s4v', ['#.', '##', '.#'], 'twist', 3],
    ['z4h', ['##.', '.##'], 'twist', 8],
    ['z4v', ['.#', '##', '#.'], 'twist', 8],
    ['i5h', ['#####'], 'large', 2],
    ['i5v', ['#', '#', '#', '#', '#'], 'large', 2],
    ['c5a', ['###', '#..', '#..'], 'large', 4],
    ['c5b', ['###', '..#', '..#'], 'large', 4],
    ['c5c', ['#..', '#..', '###'], 'large', 4],
    ['c5d', ['..#', '..#', '###'], 'large', 4],
    ['r6h', ['###', '###'], 'huge', 7],
    ['r6v', ['##', '##', '##'], 'huge', 7],
    ['o3', ['###', '###', '###'], 'huge', 8]
  ];

  // Gewicht je Form nach Größenklasse und Schwierigkeitsstufe 0…4.
  // Anfangs viele kleine Formen, später mehr große, sperrige Teile.
  var CLASS_WEIGHTS = {
    tiny:   [12, 10, 9, 8, 7],
    small:  [11, 10, 9, 8, 8],
    medium: [7, 7, 8, 8, 8],
    twist:  [3, 4, 5, 6, 6],
    large:  [4, 5, 6, 6, 7],
    huge:   [2, 3, 4, 5, 6]
  };
  // Schwierigkeitsstufe aus der Punktzahl (Untergrenzen der Stufen 1…4).
  var LEVEL_SCORES = [1500, 4000, 8000, 15000];
  var LEVELS = 5;

  var SHAPES = SHAPE_SRC.map(function (src, id) {
    var rows = src[1], cells = [], mask = 0n;
    for (var r = 0; r < rows.length; r++) {
      for (var c = 0; c < rows[r].length; c++) {
        if (rows[r][c] === '#') { cells.push([r, c]); mask |= 1n << BigInt(r * SIZE + c); }
      }
    }
    return {
      id: id, key: src[0], cls: src[2], color: src[3],
      w: rows[0].length, h: rows.length, n: cells.length,
      cells: cells, mask: mask, weights: CLASS_WEIGHTS[src[2]].slice()
    };
  });
  var SHAPE_COUNT = SHAPES.length;
  var LEVEL_TOTALS = [];
  for (var lv = 0; lv < LEVELS; lv++) {
    var t = 0;
    for (var s = 0; s < SHAPE_COUNT; s++) t += SHAPES[s].weights[lv];
    LEVEL_TOTALS.push(t);
  }

  function levelFor(score) {
    var level = 0;
    for (var i = 0; i < LEVEL_SCORES.length; i++) if (score >= LEVEL_SCORES[i]) level = i + 1;
    return level;
  }

  // ── 2. Zufall (MINSTD) ─────────────────────────────────────────────────────
  var RNG_M = 2147483647;
  function normalizeSeed(seed) {
    var n = Math.floor(Math.abs(Number(seed) || 0)) % (RNG_M - 1);
    return n + 1;                                      // 1 … 2^31-2
  }
  // Ganzzahl in [0, n). Zustand liegt in st.rng.
  function randInt(st, n) {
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

  // ── 3. Spielfeld ───────────────────────────────────────────────────────────
  function emptyBoard() { var b = new Array(CELLS); for (var i = 0; i < CELLS; i++) b[i] = 0; return b; }
  function isBoardEmpty(board) { for (var i = 0; i < CELLS; i++) if (board[i]) return false; return true; }

  // ── 4. Platzierung ─────────────────────────────────────────────────────────
  // (row, col) = linke obere Ecke des Form-Rahmens.
  function canPlace(board, shapeId, row, col) {
    var sh = SHAPES[shapeId];
    if (!sh || row < 0 || col < 0 || row + sh.h > SIZE || col + sh.w > SIZE) return false;
    for (var i = 0; i < sh.cells.length; i++) {
      if (board[(row + sh.cells[i][0]) * SIZE + col + sh.cells[i][1]]) return false;
    }
    return true;
  }
  function fitsAnywhere(board, shapeId) {
    var sh = SHAPES[shapeId];
    if (!sh) return false;
    for (var r = 0; r + sh.h <= SIZE; r++) for (var c = 0; c + sh.w <= SIZE; c++) if (canPlace(board, shapeId, r, c)) return true;
    return false;
  }
  function placements(board, shapeId) {
    var out = [], sh = SHAPES[shapeId];
    for (var r = 0; r + sh.h <= SIZE; r++) for (var c = 0; c + sh.w <= SIZE; c++) if (canPlace(board, shapeId, r, c)) out.push([r, c]);
    return out;
  }

  // ── 5. Linien ──────────────────────────────────────────────────────────────
  function findLines(board) {
    var rows = [], cols = [], r, c, full;
    for (r = 0; r < SIZE; r++) {
      full = true;
      for (c = 0; c < SIZE; c++) if (!board[r * SIZE + c]) { full = false; break; }
      if (full) rows.push(r);
    }
    for (c = 0; c < SIZE; c++) {
      full = true;
      for (r = 0; r < SIZE; r++) if (!board[r * SIZE + c]) { full = false; break; }
      if (full) cols.push(c);
    }
    return { rows: rows, cols: cols };
  }
  function lineCells(lines) {
    var set = {}, out = [];
    lines.rows.forEach(function (r) { for (var c = 0; c < SIZE; c++) set[r * SIZE + c] = 1; });
    lines.cols.forEach(function (c) { for (var r = 0; r < SIZE; r++) set[r * SIZE + c] = 1; });
    for (var k in set) out.push(+k);
    return out.sort(function (a, b) { return a - b; });
  }

  // ── 6. Punkte + Combo ──────────────────────────────────────────────────────
  // Platzierung: 1 Punkt je Quadrat. Linien: 10 × n² (1→10, 2→40, 3→90, 4→160, 5→250 …),
  // mal Combo-Stufe. Leeres Feld nach einer Löschung: +300 (ohne Multiplikator).
  function linePoints(lines) { return 10 * lines * lines; }
  // Combo-Übergang für einen Zug. Gibt die neue Stufe, den neuen Zähler und den Multiplikator zurück.
  function nextCombo(combo, streak, lines) {
    if (lines > 0) {
      var c = Math.min(combo + 1, MAX_COMBO);
      return { combo: c, streak: 0, mult: c };
    }
    var s = streak + 1;
    return { combo: s >= COMBO_WINDOW ? 0 : combo, streak: s, mult: 0 };
  }

  // ── 7. Generierung ─────────────────────────────────────────────────────────
  function pickShape(st, level) {
    var r = randInt(st, LEVEL_TOTALS[level]), acc = 0;
    for (var id = 0; id < SHAPE_COUNT; id++) {
      acc += SHAPES[id].weights[level];
      if (r < acc) return id;
    }
    return SHAPE_COUNT - 1;
  }
  // Neue Dreiergruppe für den aktuellen Zustand (verändert st.rng).
  //  • Gewichtete Auswahl nach Schwierigkeitsstufe (steigt behutsam mit der Punktzahl).
  //  • Form aus der letzten Gruppe oder schon in dieser Gruppe → einmal neu ziehen (weniger Wiederholungen).
  //  • Stufe 0–1: mindestens zwei Formen müssen passen, später eine. Nach 8 Versuchen reicht eine,
  //    nach 16 Versuchen ersetzt eine passende Form (zufällig) den ersten Platz → nie ein unspielbarer Start.
  function generateHand(st) {
    var level = levelFor(st.score);
    var need = level <= 1 ? 2 : 1;
    var hand = null, ok = false;
    for (var att = 0; att < 16; att++) {
      hand = [];
      for (var k = 0; k < 3; k++) {
        var id = pickShape(st, level);
        if (st.lastSet.indexOf(id) >= 0 || hand.indexOf(id) >= 0) id = pickShape(st, level);
        hand.push(id);
      }
      var fit = 0;
      for (var j = 0; j < 3; j++) if (fitsAnywhere(st.board, hand[j])) fit++;
      if (fit >= (att < 8 ? need : 1)) { ok = true; break; }
    }
    if (!ok) {
      var fitting = [];
      for (var sid = 0; sid < SHAPE_COUNT; sid++) if (fitsAnywhere(st.board, sid)) fitting.push(sid);
      if (fitting.length) hand[0] = fitting[randInt(st, fitting.length)];
    }
    st.lastSet = hand.slice();
    st.hand = hand.slice();
  }

  // ── 8. Spielablauf ─────────────────────────────────────────────────────────
  function encodeMove(slot, row, col) { return slot * CELLS + row * SIZE + col; }
  function decodeMove(m) {
    m = Number(m);
    if (!Number.isInteger(m) || m < 0 || m >= 3 * CELLS) return null;
    return { slot: Math.floor(m / CELLS), row: Math.floor((m % CELLS) / SIZE), col: m % SIZE };
  }

  function handEmpty(st) { return st.hand[0] < 0 && st.hand[1] < 0 && st.hand[2] < 0; }
  function anyMove(st) {
    for (var i = 0; i < 3; i++) if (st.hand[i] >= 0 && fitsAnywhere(st.board, st.hand[i])) return true;
    return false;
  }
  // Nach jedem Zug (und zu Beginn): leere Hand auffüllen, dann Game Over prüfen.
  function settle(st) {
    if (st.over) return;
    if (handEmpty(st)) generateHand(st);
    if (!anyMove(st)) st.over = true;
  }

  function newGame(seed) {
    var st = {
      v: RULES_VERSION, seed: normalizeSeed(seed), rng: normalizeSeed(seed),
      board: emptyBoard(), hand: [-1, -1, -1], lastSet: [],
      score: 0, combo: 0, streak: 0, lines: 0, maxCombo: 0, perfects: 0,
      placed: 0, moves: 0, over: false
    };
    settle(st);
    return st;
  }

  function cloneState(st) {
    return {
      v: st.v, seed: st.seed, rng: st.rng, board: st.board.slice(), hand: st.hand.slice(), lastSet: st.lastSet.slice(),
      score: st.score, combo: st.combo, streak: st.streak, lines: st.lines, maxCombo: st.maxCombo,
      perfects: st.perfects, placed: st.placed, moves: st.moves, over: st.over
    };
  }

  // Wendet einen Zug auf st an (verändert st). Liefert ein Ereignis für Animationen oder
  // { ok:false, reason } ohne Änderung, wenn der Zug ungültig ist.
  function applyMove(st, move) {
    var mv = typeof move === 'object' && move ? move : decodeMove(move);
    if (!mv) return { ok: false, reason: 'format' };
    if (st.over) return { ok: false, reason: 'over' };
    if (mv.slot < 0 || mv.slot > 2) return { ok: false, reason: 'slot' };
    var shapeId = st.hand[mv.slot];
    if (shapeId < 0) return { ok: false, reason: 'used' };
    if (!canPlace(st.board, shapeId, mv.row, mv.col)) return { ok: false, reason: 'blocked' };

    var sh = SHAPES[shapeId], placedCells = [];
    for (var i = 0; i < sh.cells.length; i++) {
      var idx = (mv.row + sh.cells[i][0]) * SIZE + mv.col + sh.cells[i][1];
      st.board[idx] = sh.color;
      placedCells.push(idx);
    }
    var placePts = sh.n;
    st.placed += sh.n;

    var lines = findLines(st.board);
    var count = lines.rows.length + lines.cols.length;
    var cleared = lineCells(lines);
    var clearedColors = cleared.map(function (k) { return st.board[k]; });
    for (var j = 0; j < cleared.length; j++) st.board[cleared[j]] = 0;

    var cb = nextCombo(st.combo, st.streak, count);
    st.combo = cb.combo; st.streak = cb.streak;
    if (st.combo > st.maxCombo) st.maxCombo = st.combo;
    var linePts = count ? linePoints(count) * cb.mult : 0;
    var perfect = count > 0 && isBoardEmpty(st.board);
    var bonus = perfect ? PERFECT_BONUS : 0;
    if (perfect) st.perfects++;
    st.lines += count;
    var gained = placePts + linePts + bonus;
    st.score += gained;
    st.moves++;
    st.hand[mv.slot] = -1;

    var hadHand = !handEmpty(st);
    settle(st);
    return {
      ok: true, slot: mv.slot, row: mv.row, col: mv.col, shape: shapeId, color: sh.color,
      placed: placedCells, rows: lines.rows, cols: lines.cols, lines: count,
      cleared: cleared, clearedColors: clearedColors,
      points: { place: placePts, lines: linePts, mult: cb.mult, bonus: bonus, total: gained },
      combo: st.combo, perfect: perfect, newHand: !hadHand, over: st.over
    };
  }

  // Spielt eine Zugliste ab. Ungültiger Zug → Fehler mit Index (wie der Server).
  function replay(seed, moves) {
    var st = newGame(seed);
    for (var i = 0; i < (moves || []).length; i++) {
      var ev = applyMove(st, moves[i]);
      if (!ev.ok) { var e = new Error('blockboom: ungültiger Zug ' + (i + 1) + ' (' + ev.reason + ')'); e.index = i; throw e; }
    }
    return st;
  }

  // Würden die Linien bei dieser Platzierung voll? (Vorschau beim Ziehen, ohne Zustand zu ändern)
  function previewClear(board, shapeId, row, col) {
    if (!canPlace(board, shapeId, row, col)) return null;
    var b = board.slice(), sh = SHAPES[shapeId];
    for (var i = 0; i < sh.cells.length; i++) b[(row + sh.cells[i][0]) * SIZE + col + sh.cells[i][1]] = sh.color;
    var lines = findLines(b);
    return { rows: lines.rows, cols: lines.cols, cells: lineCells(lines) };
  }

  // Kompakte Zusammenfassung für Speicherstände (alle Pflichtfelder des Speicherformats).
  function snapshot(st) {
    return {
      v: st.v, board: st.board.join(''), hand: st.hand.slice(), lastSet: st.lastSet.slice(), rng: st.rng,
      score: st.score, combo: st.combo, streak: st.streak, lines: st.lines, maxCombo: st.maxCombo,
      perfects: st.perfects, placed: st.placed, moves: st.moves, over: st.over
    };
  }
  function sameSnapshot(a, b) {
    if (!a || !b) return false;
    return a.board === b.board && a.rng === b.rng && a.score === b.score && a.combo === b.combo &&
      a.streak === b.streak && a.moves === b.moves && a.over === b.over && String(a.hand) === String(b.hand);
  }

  return {
    SIZE: SIZE, CELLS: CELLS, RULES_VERSION: RULES_VERSION, MAX_COMBO: MAX_COMBO, COMBO_WINDOW: COMBO_WINDOW,
    PERFECT_BONUS: PERFECT_BONUS, SHAPES: SHAPES, CLASS_WEIGHTS: CLASS_WEIGHTS, LEVEL_SCORES: LEVEL_SCORES,
    levelFor: levelFor, normalizeSeed: normalizeSeed, randInt: randInt, randomSeed: randomSeed,
    emptyBoard: emptyBoard, isBoardEmpty: isBoardEmpty,
    canPlace: canPlace, fitsAnywhere: fitsAnywhere, placements: placements,
    findLines: findLines, lineCells: lineCells, linePoints: linePoints, nextCombo: nextCombo,
    generateHand: generateHand, newGame: newGame, cloneState: cloneState, applyMove: applyMove, replay: replay,
    encodeMove: encodeMove, decodeMove: decodeMove, anyMove: anyMove, previewClear: previewClear,
    snapshot: snapshot, sameSnapshot: sameSnapshot
  };
});
