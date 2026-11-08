// Test-Helfer für Block Boom: deterministische Bots, die gültige Zugfolgen erzeugen.
// greedy: bester Einzelzug (Linien + wenige isolierte Löcher) · plan: Strahlsuche über die ganze Hand.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const L = require('../games/blockboom/logic.js');

function evalBoard(b) {
  let score = 0, filled = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const i = r * 8 + c;
    if (b[i]) { filled++; continue; }
    let n = 0;
    if (r > 0 && !b[i - 8]) n++; if (r < 7 && !b[i + 8]) n++;
    if (c > 0 && !b[i - 1]) n++; if (c < 7 && !b[i + 1]) n++;
    if (n === 0) score -= 8; else if (n === 1) score -= 3;
  }
  if (L.fitsAnywhere(b, 36)) score += 10;
  if (L.fitsAnywhere(b, 28)) score += 5;
  if (L.fitsAnywhere(b, 29)) score += 5;
  return score - filled * 1.5;
}

export function greedyMove(st) {
  let best = null;
  for (let s = 0; s < 3; s++) {
    const id = st.hand[s]; if (id < 0) continue;
    for (const [r, c] of L.placements(st.board, id)) {
      const t = L.cloneState(st), m = L.encodeMove(s, r, c), ev = L.applyMove(t, m);
      const v = ev.lines * 30 + evalBoard(t.board) - (t.over ? 1000 : 0);
      if (!best || v > best.v) best = { v, m };
    }
  }
  return best ? best.m : null;
}

export function planMoves(st, beamWidth = 10) {
  let beam = [{ st, moves: [], acc: 0 }];
  const remaining = st.hand.filter(x => x >= 0).length;
  for (let d = 0; d < remaining; d++) {
    const next = [];
    for (const node of beam) {
      if (node.st.over) { next.push(node); continue; }
      for (let s = 0; s < 3; s++) {
        const id = node.st.hand[s]; if (id < 0) continue;
        for (const [r, c] of L.placements(node.st.board, id)) {
          const t = L.cloneState(node.st), m = L.encodeMove(s, r, c), ev = L.applyMove(t, m);
          next.push({ st: t, moves: node.moves.concat(m), acc: node.acc + ev.points.total, fresh: ev.newHand });
        }
      }
    }
    if (!next.length) break;
    next.forEach(n => { n.v = n.acc * 0.3 + evalBoard(n.st.board) - (n.st.over ? 5000 : 0); });
    next.sort((a, b) => b.v - a.v);
    beam = next.slice(0, beamWidth);
  }
  return beam[0].moves;
}

// Spielt eine Partie bis zum Ende (oder maxMoves) und liefert Zugliste + Endzustand.
export function playGame(seed, { bot = 'greedy', maxMoves = 5000 } = {}) {
  const st = L.newGame(seed), moves = [];
  while (!st.over && moves.length < maxMoves) {
    const batch = bot === 'plan' ? planMoves(st) : [greedyMove(st)];
    for (const m of batch) {
      if (st.over || moves.length >= maxMoves) break;
      const ev = L.applyMove(st, m);
      if (!ev.ok) throw new Error('Bot-Zug ungültig');
      moves.push(m);
      if (ev.newHand) break;
    }
  }
  return { moves, state: st };
}

// Belegung als 64-Bit-Maske (wie im Server: Bit Zeile*8+Spalte), als vorzeichenbehaftete Zahl in Textform.
export function boardMask(board) {
  let m = 0n;
  for (let i = 0; i < 64; i++) if (board[i]) m |= 1n << BigInt(i);
  return BigInt.asIntN(64, m).toString();
}
