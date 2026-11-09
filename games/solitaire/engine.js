/* Klondike: reine, deterministische Regeln. Auch unter Node und im SQL-Replay getestet. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SolitaireEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];
  const clone = x => JSON.parse(JSON.stringify(x));
  const rank = id => id % 13 + 1;
  const suit = id => Math.floor(id / 13);
  const red = id => suit(id) % 2 === 1;
  function shuffled(seed) {
    let rng = Math.trunc(seed);
    if (!(rng > 0 && rng < 2147483647)) throw new Error('Ungültiger Seed');
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      rng = rng * 48271 % 2147483647;
      const j = Math.floor(rng / 2147483647 * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }
  function create(seed, mode = 1) {
    if (mode !== 1 && mode !== 3) throw new Error('Ungültiger Modus');
    const stock = shuffled(seed), tableau = [];
    for (let c = 0; c < 7; c++) tableau.push(Array.from({ length: c + 1 }, (_, i) => ({ id: stock.pop(), up: i === c })));
    return { seed, mode, stock, waste: [], tableau, foundations: [[], [], [], []], revealed: [], moves: 0, passes: 0, won: false };
  }
  function source(st, from) {
    if (!from || !Number.isInteger(from.index)) return [];
    if (from.pile === 'waste') return from.index === 0 && st.waste.length ? [st.waste.at(-1)] : [];
    if (from.pile === 'foundation') return from.index >= 0 && from.index < 4 && st.foundations[from.index].length ? [st.foundations[from.index].at(-1)] : [];
    if (from.pile !== 'tableau' || from.index < 0 || from.index > 6 || !Number.isInteger(from.card)) return [];
    const col = st.tableau[from.index];
    if (from.card < 0 || from.card >= col.length || !col[from.card].up) return [];
    const run = col.slice(from.card);
    if (!run.every((c, i) => c.up && (!i || rank(run[i - 1].id) === rank(c.id) + 1 && red(run[i - 1].id) !== red(c.id)))) return [];
    return run.map(c => c.id);
  }
  function canMove(st, from, to) {
    if (st.won || !to || !Number.isInteger(to.index)) return false;
    if (from && from.pile === to.pile && from.index === to.index) return false;
    const cards = source(st, from);
    if (!cards.length) return false;
    const id = cards[0];
    if (to.pile === 'foundation' && to.index >= 0 && to.index < 4)
      return cards.length === 1 && suit(id) === to.index && rank(id) === st.foundations[to.index].length + 1;
    if (to.pile !== 'tableau' || to.index < 0 || to.index > 6) return false;
    const target = st.tableau[to.index].at(-1);
    return !target ? rank(id) === 13 : target.up && red(target.id) !== red(id) && rank(target.id) === rank(id) + 1;
  }
  function apply(st, action) {
    if (!action || st.won) return null;
    if (action.type === 'draw') {
      if (!st.stock.length && !st.waste.length) return null;
      const next = clone(st);
      if (next.stock.length) {
        for (let i = 0; i < st.mode && next.stock.length; i++) next.waste.push(next.stock.pop());
      } else { next.stock = next.waste.reverse(); next.waste = []; next.passes++; }
      next.moves++;
      return next;
    }
    if (action.type !== 'move' || !canMove(st, action.from, action.to)) return null;
    const next = clone(st), cards = source(st, action.from), f = action.from, t = action.to;
    if (f.pile === 'waste') next.waste.pop();
    if (f.pile === 'foundation') next.foundations[f.index].pop();
    if (f.pile === 'tableau') {
      const col = next.tableau[f.index]; col.splice(f.card);
      const top = col.at(-1);
      if (top && !top.up) { top.up = true; if (!next.revealed.includes(top.id)) next.revealed.push(top.id); }
    }
    if (t.pile === 'foundation') next.foundations[t.index].push(cards[0]);
    else next.tableau[t.index].push(...cards.map(id => ({ id, up: true })));
    next.moves++;
    next.won = next.foundations.every(p => p.length === 13);
    return next;
  }
  function score(st) { return st.revealed.length * 5 + st.foundations.reduce((n, p) => n + p.length * 10, 0) + (st.won ? 500 : 0); }
  function sources(st) {
    const result = [];
    if (st.waste.length) result.push({ pile: 'waste', index: 0 });
    st.tableau.forEach((col, index) => col.forEach((c, card) => { if (c.up) result.push({ pile: 'tableau', index, card }); }));
    st.foundations.forEach((p, index) => { if (p.length) result.push({ pile: 'foundation', index }); });
    return result;
  }
  function legalMoves(st) {
    const result = [];
    for (const from of sources(st)) {
      for (const pile of ['foundation', 'tableau']) for (let index = 0; index < (pile === 'foundation' ? 4 : 7); index++) {
        const to = { pile, index };
        if (canMove(st, from, to)) result.push({ type: 'move', from, to });
      }
    }
    return result;
  }
  function useful(st, a) {
    const f = a.from;
    if (f.pile === 'foundation') return -10;
    if (a.to.pile === 'foundation') return 80;
    if (f.pile === 'waste') return 30;
    if (f.card > 0 && !st.tableau[f.index][f.card - 1].up) return 100;
    if (f.card === 0 && !st.tableau[a.to.index].length) return -5;
    return 10;
  }
  function hint(st) {
    const moves = legalMoves(st).filter(a => useful(st, a) > 0).sort((a, b) => useful(st, b) - useful(st, a));
    if (moves.length) return moves[0];
    // Einen ganzen Vorratsdurchlauf simulieren: keinen endlosen Nachziehtipp geben.
    let test = clone(st);
    const seen = new Set();
    while (test.stock.length || test.waste.length) {
      const key = JSON.stringify([test.stock, test.waste]);
      if (seen.has(key)) break;
      seen.add(key); test = apply(test, { type: 'draw' });
      if (legalMoves(test).some(a => a.from.pile === 'waste' && useful(test, a) > 0)) return { type: 'draw' };
    }
    return legalMoves(st)[0] || null;
  }
  function finishPlan(st) {
    if (st.won || st.stock.length || st.waste.length || st.tableau.some(p => p.some(c => !c.up))) return null;
    const result = []; let test = st;
    while (!test.won) {
      const a = legalMoves(test).find(a => a.to.pile === 'foundation' && a.from.pile !== 'foundation');
      if (!a) return null;
      result.push(a); test = apply(test, a);
    }
    return result;
  }
  function replay(seed, mode, events) {
    if (!Array.isArray(events) || events.length > 12000) throw new Error('Ungültiger Zugverlauf');
    let state = create(seed, mode); const history = [];
    for (const a of events) {
      if (a.type === 'undo') {
        if (!history.length || state.won) throw new Error('Ungültiges Rückgängig');
        state = history.pop();
      } else {
        const next = apply(state, a);
        if (!next) throw new Error('Ungültiger Spielzug');
        history.push(state); state = next;
      }
    }
    return { state, history };
  }
  function valid(st) {
    try {
      const ids = [...st.stock, ...st.waste, ...st.foundations.flat(), ...st.tableau.flat().map(c => c.id)];
      return ids.length === 52 && new Set(ids).size === 52 && ids.every(id => Number.isInteger(id) && id >= 0 && id < 52);
    } catch (_) { return false; }
  }
  return { SUITS, rank, suit, red, clone, shuffled, create, source, canMove, apply, score, sources, legalMoves, hint, finishPlan, replay, valid };
});
