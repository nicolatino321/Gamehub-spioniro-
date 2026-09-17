(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SudokuEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FULL_MASK = 0x1ff;
  var PROFILES = {
    easy: { label: 'Leicht', clues: 42 },
    medium: { label: 'Mittel', clues: 36 },
    hard: { label: 'Schwer', clues: 31 },
    expert: { label: 'Experte', clues: 27 }
  };

  function hashSeed(value) {
    var text = String(value || 'SUDOKU');
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash += hash << 13;
    hash ^= hash >>> 7;
    hash += hash << 3;
    hash ^= hash >>> 17;
    hash += hash << 5;
    return hash >>> 0;
  }

  function createRandom(seed) {
    var state = hashSeed(seed) || 0x6d2b79f5;
    return function () {
      state += 0x6d2b79f5;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(values, random) {
    var result = values.slice();
    for (var i = result.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var tmp = result[i];
      result[i] = result[j];
      result[j] = tmp;
    }
    return result;
  }

  function buildSolution(seed) {
    var random = createRandom(seed + ':solution');
    var bands = shuffled([0, 1, 2], random);
    var stacks = shuffled([0, 1, 2], random);
    var rows = [];
    var cols = [];
    var digits = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], random);

    bands.forEach(function (band) {
      shuffled([0, 1, 2], random).forEach(function (row) {
        rows.push(band * 3 + row);
      });
    });
    stacks.forEach(function (stack) {
      shuffled([0, 1, 2], random).forEach(function (col) {
        cols.push(stack * 3 + col);
      });
    });

    var solution = [];
    rows.forEach(function (row) {
      cols.forEach(function (col) {
        solution.push(digits[(row * 3 + Math.floor(row / 3) + col) % 9]);
      });
    });
    return solution;
  }

  function bitCount(mask) {
    var count = 0;
    while (mask) {
      mask &= mask - 1;
      count++;
    }
    return count;
  }

  function analyze(grid, limit, captureFirst) {
    if (!Array.isArray(grid) || grid.length !== 81) return { count: 0, solution: null };

    var board = grid.map(function (value) {
      var n = Number(value);
      return n >= 1 && n <= 9 ? n : 0;
    });
    var rows = new Array(9).fill(0);
    var cols = new Array(9).fill(0);
    var boxes = new Array(9).fill(0);

    for (var i = 0; i < 81; i++) {
      var value = board[i];
      if (!value) continue;
      var row = Math.floor(i / 9);
      var col = i % 9;
      var box = Math.floor(row / 3) * 3 + Math.floor(col / 3);
      var bit = 1 << (value - 1);
      if ((rows[row] & bit) || (cols[col] & bit) || (boxes[box] & bit)) {
        return { count: 0, solution: null };
      }
      rows[row] |= bit;
      cols[col] |= bit;
      boxes[box] |= bit;
    }

    var count = 0;
    var first = null;
    var max = Math.max(1, Number(limit) || 1);

    function search() {
      if (count >= max) return;
      var bestIndex = -1;
      var bestMask = 0;
      var bestCount = 10;

      for (var index = 0; index < 81; index++) {
        if (board[index]) continue;
        var r = Math.floor(index / 9);
        var c = index % 9;
        var b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
        var mask = FULL_MASK & ~(rows[r] | cols[c] | boxes[b]);
        var choices = bitCount(mask);
        if (!choices) return;
        if (choices < bestCount) {
          bestCount = choices;
          bestIndex = index;
          bestMask = mask;
          if (choices === 1) break;
        }
      }

      if (bestIndex === -1) {
        count++;
        if (captureFirst && !first) first = board.slice();
        return;
      }

      var bestRow = Math.floor(bestIndex / 9);
      var bestCol = bestIndex % 9;
      var bestBox = Math.floor(bestRow / 3) * 3 + Math.floor(bestCol / 3);
      while (bestMask && count < max) {
        var candidateBit = bestMask & -bestMask;
        var candidate = 1;
        var shifted = candidateBit;
        while ((shifted >>= 1)) candidate++;

        board[bestIndex] = candidate;
        rows[bestRow] |= candidateBit;
        cols[bestCol] |= candidateBit;
        boxes[bestBox] |= candidateBit;
        search();
        board[bestIndex] = 0;
        rows[bestRow] &= ~candidateBit;
        cols[bestCol] &= ~candidateBit;
        boxes[bestBox] &= ~candidateBit;
        bestMask &= ~candidateBit;
      }
    }

    search();
    return { count: count, solution: first };
  }

  function countSolutions(grid, limit) {
    return analyze(grid, limit || 2, false).count;
  }

  function solve(grid) {
    return analyze(grid, 1, true).solution;
  }

  function isValidSolution(grid) {
    if (!Array.isArray(grid) || grid.length !== 81 || grid.some(function (v) { return v < 1 || v > 9; })) return false;
    var expected = FULL_MASK;
    for (var row = 0; row < 9; row++) {
      var rowMask = 0;
      var colMask = 0;
      for (var col = 0; col < 9; col++) {
        rowMask |= 1 << (grid[row * 9 + col] - 1);
        colMask |= 1 << (grid[col * 9 + row] - 1);
      }
      if (rowMask !== expected || colMask !== expected) return false;
    }
    for (var boxRow = 0; boxRow < 3; boxRow++) {
      for (var boxCol = 0; boxCol < 3; boxCol++) {
        var boxMask = 0;
        for (var dr = 0; dr < 3; dr++) {
          for (var dc = 0; dc < 3; dc++) {
            var boxIndex = (boxRow * 3 + dr) * 9 + boxCol * 3 + dc;
            boxMask |= 1 << (grid[boxIndex] - 1);
          }
        }
        if (boxMask !== expected) return false;
      }
    }
    return true;
  }

  function carvePuzzle(solution, seed, targetClues) {
    var puzzle = solution.slice();
    var random = createRandom(seed + ':carve');
    var pairs = [];
    for (var i = 0; i <= 40; i++) pairs.push(i === 40 ? [40] : [i, 80 - i]);
    pairs = shuffled(pairs, random);
    var clues = 81;

    function tryRemove(indices) {
      if (clues - indices.length < targetClues) return false;
      var previous = indices.map(function (index) { return puzzle[index]; });
      indices.forEach(function (index) { puzzle[index] = 0; });
      if (countSolutions(puzzle, 2) !== 1) {
        indices.forEach(function (index, position) { puzzle[index] = previous[position]; });
        return false;
      }
      clues -= indices.length;
      return true;
    }

    pairs.forEach(function (pair) {
      if (clues > targetClues) tryRemove(pair);
    });

    if (clues > targetClues) {
      shuffled(Array.from({ length: 81 }, function (_, index) { return index; }), random).forEach(function (index) {
        if (clues > targetClues && puzzle[index]) tryRemove([index]);
      });
    }

    return { puzzle: puzzle, clues: clues };
  }

  function normalizeDifficulty(value) {
    var key = String(value || '').toLowerCase();
    return PROFILES[key] ? key : 'medium';
  }

  function normalizeSeed(value) {
    var clean = String(value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    return clean || 'SUDOKU';
  }

  function generate(seed, difficulty) {
    var normalizedSeed = normalizeSeed(seed);
    var normalizedDifficulty = normalizeDifficulty(difficulty);
    var profile = PROFILES[normalizedDifficulty];
    var best = null;

    for (var attempt = 0; attempt < 5; attempt++) {
      var attemptSeed = normalizedSeed + ':' + normalizedDifficulty + ':' + attempt;
      var solution = buildSolution(attemptSeed);
      var carved = carvePuzzle(solution, attemptSeed, profile.clues);
      if (!best || carved.clues < best.clues) {
        best = { puzzle: carved.puzzle, solution: solution, clues: carved.clues };
      }
      if (carved.clues <= profile.clues) break;
    }

    return {
      id: normalizedDifficulty + ':' + normalizedSeed,
      seed: normalizedSeed,
      difficulty: normalizedDifficulty,
      difficultyLabel: profile.label,
      puzzle: best.puzzle,
      solution: best.solution,
      clues: best.clues
    };
  }

  function dailySeed(date, difficulty) {
    var d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) d = new Date();
    var year = d.getFullYear();
    var month = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return 'daily-' + year + month + day + '-' + normalizeDifficulty(difficulty);
  }

  return {
    profiles: PROFILES,
    generate: generate,
    solve: solve,
    countSolutions: countSolutions,
    isValidSolution: isValidSolution,
    normalizeSeed: normalizeSeed,
    normalizeDifficulty: normalizeDifficulty,
    dailySeed: dailySeed
  };
});
