// 2048: einfacher Bot für Tests (Logik-, SQL- und Backend-Test). Deterministisch.
// Strategie: Zug wählen, der leere Felder + Ecken-Monotonie maximiert (eine Ebene vorausschauend).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const L = require('../games/2048/logic.js');

function evaluate(board) {
  let empty = 0, mono = 0, merges = 0;
  for (let i = 0; i < 16; i++) {
    if (!board[i]) empty++;
    const r = Math.floor(i / 4), c = i % 4;
    if (c < 3) { mono += board[i] >= board[i + 1] ? board[i] : -board[i + 1]; if (board[i] && board[i] === board[i + 1]) merges++; }
    if (r < 3) { mono += board[i] >= board[i + 4] ? board[i] : -board[i + 4]; if (board[i] && board[i] === board[i + 4]) merges++; }
  }
  return empty * 12 + mono * 1.5 + merges * 6 + board[0] * 4;
}

// Gieriger Zug: beste Bewertung nach dem Schieben (ohne Zufall). Bevorzugt hoch/links.
export function greedyMove(st) {
  let best = -1, bestScore = -Infinity;
  for (const d of [0, 3, 1, 2]) {
    const s = L.slide(st.board, d);
    if (!s.changed) continue;
    const v = evaluate(s.board) + s.gained / 8 - (d === 2 ? 40 : d === 1 ? 10 : 0);
    if (v > bestScore) { bestScore = v; best = d; }
  }
  return best;
}

export function playGame(seed, opts = {}) {
  const max = opts.maxMoves ?? 3000;
  const st = L.newGame(seed), moves = [], events = [];
  while (!st.over && moves.length < max) {
    const d = greedyMove(st);
    if (d < 0) break;
    const ev = L.applyMove(st, d);
    if (!ev.ok) throw new Error('Bot-Zug ungültig');
    moves.push(d); events.push(ev);
  }
  return { moves, state: st, events };
}
