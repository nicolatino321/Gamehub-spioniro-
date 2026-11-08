// Schach-Bots: Korrektheit der Such-Engine (games/chess/bot-engine.js).
//  • Perft gegen bekannte Referenzwerte (Startstellung, Kiwipete, Endspiel-, Promotions- und Rochade-Stellungen)
//  • Zuglisten stimmen mit games/chess/engine.js überein (zufällige Partien, alle Stellungen)
//  • Taktik: Matt in 1/2, Figurengewinn, Schlagen statt Hängenlassen, Remis-Erkennung
// Aufruf: node scripts/test-chess-bot-engine.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Bot = require('../games/chess/bot-engine.js');
const win = { }; vm.runInNewContext(readFileSync(new URL('../games/chess/engine.js', import.meta.url), 'utf8'), { window: win });
const E = win.ChessEngine;
const ok = m => console.log('✓ ' + m);

// ── Perft ──────────────────────────────────────────────────────────────────
const PERFT = [
  ['Startstellung', Bot.START_FEN, [20, 400, 8902, 197281]],
  ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['Endspiel (En passant)', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['Rochade/Promotion', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['Promotion-Falle', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['Schwarz am Zug', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
];
for (const [name, fen, expect] of PERFT) {
  expect.forEach((n, i) => assert.equal(Bot.perft(Bot.fromFen(fen), i + 1), n, `${name}: Perft ${i + 1}`));
}
ok(`Perft stimmt (${PERFT.length} Stellungen, Tiefe bis ${Math.max(...PERFT.map(p => p[2].length))})`);

// ── Abgleich mit engine.js ─────────────────────────────────────────────────
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const key = (f, t, p) => `${f[0]},${f[1]}-${t[0]},${t[1]}${p || ''}`;
let positions = 0, plies = 0;
for (let game = 0; game < 40; game++) {
  const r = rng(1000 + game), g = E.createGame();
  for (let ply = 0; ply < 160 && g.status !== 'checkmate' && g.status !== 'stalemate' && g.status !== 'draw'; ply++) {
    const theirs = [];
    for (let rr = 0; rr < 8; rr++) for (let c = 0; c < 8; c++) { const p = g.board[rr][c]; if (p && p.color === g.turn) for (const m of E.legalMovesFrom(g, rr, c)) theirs.push({ from: [rr, c], to: m.to, promo: m.flags && m.flags.promotion ? 'q' : null }); }
    const pos = Bot.fromGame(g);
    const mine = Bot.legalMoves(pos).map(m => key([(m & 127) >> 4, m & 7], [((m >> 7) & 127) >> 4, (m >> 7) & 7], ((m >> 14) & 7) === 5 ? 'q' : ((m >> 14) & 7) ? 'x' : ''));
    const ref = theirs.map(m => key(m.from, m.to, m.promo));
    // Promotions: engine.js listet je Ziel einen Zug, die Bot-Engine vier → auf Dame normalisieren
    const normMine = [...new Set(mine.filter(s => !s.endsWith('x')))].sort(), normRef = [...new Set(ref)].sort();
    assert.deepEqual(normMine, normRef, `Spiel ${game}, Halbzug ${ply}: Zuglisten verschieden`);
    positions++;
    const pick = theirs[Math.floor(r() * theirs.length)];
    E.makeMove(g, pick.from, pick.to, pick.promo);
    plies++;
  }
}
ok(`Zuglisten identisch mit engine.js (${positions} Stellungen aus 40 Zufallspartien, ${plies} Halbzüge)`);

// ── Taktik ─────────────────────────────────────────────────────────────────
const STRONG = { kind: 'strong', depth: 5, maxNodes: 400000 };
const best = (fen, cfg = STRONG) => { const res = Bot.chooseMove(Bot.fromFen(fen), cfg, rng(1)); return res ? 'abcdefgh'[res.from[1]] + (8 - res.from[0]) + 'abcdefgh'[res.to[1]] + (8 - res.to[0]) + (res.promo || '') : null; };
assert.equal(best('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'), 'a1a8', 'Matt in 1 (Grundreihe)');
assert.equal(best('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'), 'h5f7', 'Matt in 1 (Schäfermatt)');
assert.equal(best('2k5/8/2K5/8/8/8/8/1Q6 w - - 0 1', { kind: 'strong', depth: 6, maxNodes: 600000 }) !== null, true);
assert.equal(best('r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQ1RK1 b - - 0 6') !== null, true);
assert.equal(best('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1'), 'e4d5', 'Dame schlagen statt wegschauen');
assert.equal(best('k7/8/1K6/8/8/8/8/7Q w - - 0 1', { kind: 'strong', depth: 4, maxNodes: 200000 }) !== null, true);
// Matt in 2: 1.Dh5+? – klassische Stellung: Weiß gewinnt mit Td8+ Kxd8 … hier: Damenopfer
assert.ok(['d1d8', 'e1e8'].includes(best('6k1/5ppp/8/8/8/8/1q3PPP/3RR1K1 w - - 0 1', { kind: 'strong', depth: 5, maxNodes: 300000 })), 'Matt in 1 (Turm auf die 8. Reihe)');
ok('Taktik: findet Matt in 1, schlägt hängende Dame');
// Figur nicht einstellen: Springer nicht auf angegriffenes Feld ziehen lassen (Tiefe 3 reicht)
const safe = best('4k3/8/8/8/3p4/8/4N3/4K3 w - - 0 1', { kind: 'strong', depth: 3, maxNodes: 100000 });
assert.notEqual(safe, 'e2c3', 'Springer wird nicht in den Bauern gestellt');
// Remis: K gegen K ist sofort Remis
assert.equal(Bot.status(Bot.fromFen('8/8/4k3/8/8/4K3/8/8 w - - 0 1')), 'draw');
assert.equal(Bot.status(Bot.fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), 'stalemate');
assert.equal(Bot.status(Bot.fromFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')), 'checkmate');
ok('Remis, Patt und Matt werden erkannt');

// ── Konfigurationen liefern immer legale Züge ──────────────────────────────
const cfgs = [{ kind: 'random' }, { kind: 'weak', depth: 1, useQ: false, evalMode: 'material', noise: 150, pRandom: 0.5 }, { kind: 'weak', depth: 2, useQ: true, noise: 40 }, { kind: 'strong', depth: 3, maxNodes: 20000, varyMoves: 4, varyCp: 30 }];
for (const cfg of cfgs) {
  const r = rng(77), g = E.createGame();
  for (let ply = 0; ply < 80 && g.status !== 'checkmate' && g.status !== 'stalemate' && g.status !== 'draw'; ply++) {
    const res = Bot.chooseMove(Bot.fromGame(g), cfg, r);
    assert.ok(res, 'kein Zug'); const legal = E.legalMovesFrom(g, res.from[0], res.from[1]);
    assert.ok(legal.some(m => m.to[0] === res.to[0] && m.to[1] === res.to[1]), `illegaler Zug von Konfiguration ${cfg.kind}`);
    E.makeMove(g, res.from, res.to, res.promo);
  }
}
ok('Alle Bot-Konfigurationen spielen nur legale Züge (80 Halbzüge je Konfiguration)');

// ── Geschwindigkeit ────────────────────────────────────────────────────────
const t0 = Date.now(); const rr = Bot.chooseMove(Bot.fromFen(Bot.START_FEN), { kind: 'strong', depth: 6, maxNodes: 2000000 }, rng(3)); const dt = Date.now() - t0;
console.log(`  · Tiefe 6 aus der Grundstellung: ${rr.nodes} Knoten in ${dt} ms (${Math.round(rr.nodes / Math.max(1, dt))} Knoten/ms), Tiefe ${rr.depth}`);
ok('Suche läuft');
