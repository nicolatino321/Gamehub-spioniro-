// Solitär: Regeln aus games/solitaire/logic.js (ohne Browser, läuft in npm run ci:check).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { solve } from './solitaire-test-helpers.mjs';
const require = createRequire(import.meta.url), L = require('../games/solitaire/logic.js');
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('✓ ' + name); }
const T = (index, card = 0) => ({ pile: 'tableau', index, card });
const toT = index => ({ pile: 'tableau', index });
const toF = index => ({ pile: 'foundation', index });
const move = (from, to) => ({ type: 'move', from, to });
// Karte: Farbe s (0 Pik, 1 Herz, 2 Kreuz, 3 Karo), Wert r (1–13)
const C = (s, r) => s * 13 + r - 1;
function fixture(columns, foundations = [[], [], [], []], waste = []) {
  const s = L.create(1, 1);
  s.tableau = Array.from({ length: 7 }, (_, i) => (columns[i] || []).map(c => typeof c === 'number' ? { id: c, up: true } : c));
  s.foundations = foundations.map(f => f.slice()); s.waste = waste.slice();
  const used = new Set([...s.tableau.flat().map(c => c.id), ...foundations.flat(), ...waste]);
  s.stock = Array.from({ length: 52 }, (_, i) => i).filter(id => !used.has(id));
  return s;
}

check('Austeilen: 52 eindeutige Karten, Spalten 1–7, je eine offen, 24 im Vorrat, reproduzierbar', () => {
  for (let seed = 1; seed <= 200; seed++) for (const mode of [1, 3]) {
    const s = L.create(seed, mode);
    assert.ok(L.valid(s)); assert.equal(s.stock.length, 24);
    assert.deepEqual(s.tableau.map(c => c.length), [1, 2, 3, 4, 5, 6, 7]);
    assert.ok(s.tableau.every(col => col.every((c, i) => c.up === (i === col.length - 1))));
    assert.deepEqual(s, L.create(seed, mode));
  }
  assert.notDeepEqual(L.deck(1), L.deck(2));
  assert.throws(() => L.create(0, 1)); assert.throws(() => L.create(2147483647, 1)); assert.throws(() => L.create(1, 2));
});
check('Kartenwerte, Farben und Namen', () => {
  assert.equal(L.rank(C(0, 1)), 1); assert.equal(L.rank(C(3, 13)), 13);
  assert.ok(L.red(C(1, 5)) && L.red(C(3, 5)) && !L.red(C(0, 5)) && !L.red(C(2, 5)));
  assert.equal(L.name(C(1, 12)), 'Herz Dame'); assert.equal(L.name(C(2, 11)), 'Kreuz Bube');
});
check('Spalten: absteigend, Farben wechseln; leere Spalte nur König', () => {
  const s = fixture([[C(0, 8)], [C(1, 7)], [C(2, 7)], [C(3, 13)], []]);
  assert.ok(L.canMove(s, T(1), toT(0)), 'Herz 7 auf Pik 8');
  assert.ok(!L.canMove(s, T(2), toT(0)), 'Kreuz 7 nicht auf Pik 8');
  assert.ok(!L.canMove(s, T(0), toT(1)), 'nicht aufsteigend');
  assert.ok(L.canMove(s, T(3), toT(4)), 'König in leere Spalte');
  assert.ok(!L.canMove(s, T(1), toT(4)), 'nur König in leere Spalte');
  assert.ok(!L.canMove(s, T(0), toT(0)), 'nicht auf sich selbst');
});
check('Folgen ziehen gemeinsam; ungeordnete Folgen und verdeckte Karten sind nicht beweglich', () => {
  const s = fixture([[{ id: C(2, 4), up: false }, C(0, 10), C(1, 9), C(2, 8)], [C(3, 11)], [C(0, 9), C(0, 8)]]);
  assert.deepEqual(L.source(s, T(0, 1)), [C(0, 10), C(1, 9), C(2, 8)]);
  assert.deepEqual(L.source(s, T(0, 0)), [], 'verdeckt');
  assert.deepEqual(L.source(s, T(2, 0)), [], 'gleiche Farbe');
  const n = L.apply(s, move(T(0, 1), toT(1)));
  assert.equal(n.tableau[1].length, 4); assert.equal(n.tableau[0].length, 1);
  assert.ok(n.tableau[0][0].up, 'darunter wird aufgedeckt'); assert.deepEqual(n.revealed, [C(2, 4)]);
  assert.equal(L.score(n), 5);
  assert.equal(s.tableau[0].length, 4, 'alter Zustand bleibt unverändert');
});
check('Zielstapel: feste Farbe, Ass bis König, nur Einzelkarten; zurücklegen erlaubt', () => {
  const s = fixture([[C(1, 1)], [C(0, 1)], [C(0, 3), C(1, 2)], [C(0, 2)], [C(1, 3)]]);
  assert.ok(L.canMove(s, T(0), toF(1))); assert.ok(!L.canMove(s, T(0), toF(0)), 'falsche Farbe');
  assert.ok(!L.canMove(s, T(3), toF(0)), 'erst das Ass');
  let n = L.apply(L.apply(s, move(T(1), toF(0))), move(T(3), toF(0)));
  assert.deepEqual(n.foundations[0], [C(0, 1), C(0, 2)]); assert.equal(L.score(n), 20);
  assert.ok(!L.canMove(n, T(2, 0), toF(1)), 'keine Folgen auf den Zielstapel');
  assert.ok(!L.canMove(n, { pile: 'foundation', index: 0 }, toT(2)), 'Pik 2 nicht auf Herz 2');
  n = L.apply(n, move({ pile: 'foundation', index: 0 }, toT(4)));
  assert.ok(n, 'Pik 2 zurück auf Herz 3'); assert.equal(L.score(n), 10);
});
check('Vorrat: 1 bzw. 3 Karten ziehen, nur oberste Ablagekarte spielbar, Durchläufe unbegrenzt', () => {
  for (const mode of [1, 3]) {
    let s = L.create(7, mode);
    s = L.apply(s, { type: 'draw' });
    assert.equal(s.waste.length, mode); assert.equal(s.stock.length, 24 - mode);
    assert.deepEqual(L.source(s, { pile: 'waste', index: 0 }), [s.waste[s.waste.length - 1]]);
    assert.deepEqual(L.source(s, { pile: 'waste', index: 1 }), []);
    while (s.stock.length) s = L.apply(s, { type: 'draw' });
    const order = s.waste.slice();
    s = L.apply(s, { type: 'draw' });
    assert.equal(s.passes, 1); assert.equal(s.waste.length, 0); assert.deepEqual(s.stock, order.reverse(), 'Ablage kommt umgedreht zurück');
  }
  const empty = fixture([[C(0, 13)]]); empty.stock = []; empty.waste = [];
  assert.equal(L.apply(empty, { type: 'draw' }), null);
});
check('Punkte: aufgedeckt × 5 + Zielstapel × 10 + 500 beim Sieg', () => {
  const s = fixture([[C(0, 13)]], [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38], [39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51]]);
  s.stock = [];
  assert.equal(L.score(s), 51 * 10);
  const w = L.apply(s, move(T(0), toF(0)));
  assert.ok(w.won); assert.equal(L.score(w), 520 + 500);
  assert.equal(L.apply(w, { type: 'draw' }), null, 'nach dem Sieg keine Züge');
});
check('Nachspielen mit Rückgängig; ungültige Verläufe werden abgewiesen', () => {
  const s0 = L.create(42, 1), a = L.legalMoves(s0)[0] || { type: 'draw' };
  const r = L.replay(42, 1, [{ type: 'draw' }, a, { type: 'undo' }, { type: 'undo' }]);
  assert.deepEqual(r.state, s0); assert.equal(r.history.length, 0);
  assert.throws(() => L.replay(42, 1, [{ type: 'undo' }]));
  assert.throws(() => L.replay(42, 1, [move(T(0), toF(3))].filter(() => !L.canMove(s0, T(0), toF(3)))));
  assert.throws(() => L.replay(42, 1, new Array(12001).fill({ type: 'draw' })));
});
check('Antippen (bester Zug): Zielstapel vor Spalte, besetzte Spalte vor leerer', () => {
  const s = fixture([[C(1, 1)], [C(0, 13)], [C(2, 12)], [C(1, 13)], [], [C(0, 12)]]);
  assert.deepEqual(L.bestMove(s, T(0)).to, toF(1));
  const q = L.bestMove(s, T(5));       // Pik Dame: auf Herz König, nicht in die leere Spalte
  assert.deepEqual(q.to, toT(3));
  assert.equal(L.bestMove(s, T(2)).to.index, 3, 'Kreuz Dame auf Herz König');
});
check('Tipp und Fertig legen', () => {
  const s = fixture([[{ id: C(2, 5), up: false }, C(1, 1)], [C(0, 9)]]);
  assert.deepEqual(L.hint(s).to, toF(1), 'Ass zuerst');
  assert.equal(L.finishPlan(fixture([[{ id: C(0, 1), up: false }]])), null, 'nicht bei verdeckten Karten');
  let tiny = fixture([[C(0, 2)], [C(0, 1)]], [[], Array.from({ length: 13 }, (_, i) => C(1, i + 1)), Array.from({ length: 13 }, (_, i) => C(2, i + 1)), Array.from({ length: 13 }, (_, i) => C(3, i + 1))]);
  tiny.tableau[2] = Array.from({ length: 11 }, (_, i) => ({ id: C(0, 13 - i), up: true }));
  tiny.stock = [];
  // Spalte 2 ist absteigend gleichfarbig → finishPlan muss trotzdem alles einzeln ablegen können
  const plan = L.finishPlan(tiny);
  assert.ok(plan && plan.length === 13);
  let t = tiny; plan.forEach(a => { t = L.apply(t, a); });
  assert.ok(t.won);
});
check('Echte Siegpartie mit der Logik lösbar (Löser aus den Tests)', () => {
  let won = null;
  for (let seed = 1; seed < 60 && !won; seed++) won = solve(seed, 1, 12000);
  assert.ok(won && won.state.won && L.valid(won.state));
  assert.equal(L.score(won.state), won.state.revealed.length * 5 + 520 + 500);
});
console.log(`${checks} Solitär-Prüfgruppen bestanden.`);
