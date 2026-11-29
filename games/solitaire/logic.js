/**
 * logic.js – Solitär (Klondike), reine Regeln ohne DOM. Läuft im Browser (window.SolitaireLogic) und unter Node.
 *
 * Muss 1:1 zur Server-Prüfung passen (supabase/schema/68_solitaire.sql, private.solitaire_*):
 *   • Karten 0–51: Farbe = floor(id / 13) (0 Pik, 1 Herz, 2 Kreuz, 3 Karo; ungerade = rot), Wert = id % 13 + 1.
 *   • Mischen: Fisher-Yates mit MINSTD (rng = rng · 48271 mod 2³¹−1), Seed 1 … 2³¹−2.
 *   • Austeilen: Spalte 0 … 6 bekommt 1 … 7 Karten vom Ende des Stapels, die letzte offen; Rest = Vorrat (oberste = letzte).
 *   • Zielstapel i gehört fest zur Farbe i. Ereignisse: {type:'draw'} · {type:'move',from,to} · {type:'undo'}
 *     from = {pile:'waste'|'foundation'|'tableau', index, card?}, to = {pile:'foundation'|'tableau', index}.
 *   • Punkte: aufgedeckte Karten × 5 + Karten auf den Zielstapeln × 10 + 500 beim Sieg.
 * Test: npm run test:solitaire (Regeln) und npm run test:solitaire-sql (Parität mit der SQL-Engine).
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SolitaireLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const M = 2147483647;
  const SUIT_NAMES = ['Pik', 'Herz', 'Kreuz', 'Karo'];
  const RANK_NAMES = ['Ass', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Bube', 'Dame', 'König'];
  const RANK_SHORT = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K'];

  const rank = id => id % 13 + 1;
  const suit = id => Math.floor(id / 13);
  const red = id => suit(id) % 2 === 1;
  const name = id => SUIT_NAMES[suit(id)] + ' ' + RANK_NAMES[rank(id) - 1];
  const copy = s => ({
    seed: s.seed, mode: s.mode, stock: s.stock.slice(), waste: s.waste.slice(),
    tableau: s.tableau.map(col => col.map(c => ({ id: c.id, up: c.up }))),
    foundations: s.foundations.map(f => f.slice()), revealed: s.revealed.slice(),
    moves: s.moves, passes: s.passes, won: s.won,
  });
  const isIndex = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

  function deck(seed) {
    let rng = Math.trunc(Number(seed));
    if (!(rng >= 1 && rng < M)) throw new Error('Ungültiger Seed');
    const d = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      rng = rng * 48271 % M;
      const j = Math.floor(rng / M * (i + 1));
      const t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }

  function create(seed, mode) {
    if (mode !== 1 && mode !== 3) throw new Error('Ungültiger Modus');
    const stock = deck(seed), tableau = [];
    for (let c = 0; c < 7; c++) {
      const col = [];
      for (let i = 0; i <= c; i++) col.push({ id: stock.pop(), up: i === c });
      tableau.push(col);
    }
    return { seed, mode, stock, waste: [], tableau, foundations: [[], [], [], []], revealed: [], moves: 0, passes: 0, won: false };
  }

  // Karten, die von „from“ aus gemeinsam bewegt würden (leer = ungültig).
  function source(s, from) {
    if (!from) return [];
    if (from.pile === 'waste') return from.index === 0 && s.waste.length ? [s.waste[s.waste.length - 1]] : [];
    if (from.pile === 'foundation') return isIndex(from.index, 3) && s.foundations[from.index].length ? [s.foundations[from.index][s.foundations[from.index].length - 1]] : [];
    if (from.pile !== 'tableau' || !isIndex(from.index, 6) || !Number.isInteger(from.card) || from.card < 0) return [];
    const col = s.tableau[from.index];
    if (from.card >= col.length) return [];
    const out = [];
    for (let k = from.card; k < col.length; k++) {
      const c = col[k];
      if (!c.up) return [];
      if (out.length) { const prev = out[out.length - 1]; if (rank(prev) !== rank(c.id) + 1 || red(prev) === red(c.id)) return []; }
      out.push(c.id);
    }
    return out;
  }

  function canMove(s, from, to) {
    if (s.won || !from || !to || !Number.isInteger(to.index)) return false;
    if (from.pile === to.pile && from.index === to.index) return false;
    const cards = source(s, from);
    if (!cards.length) return false;
    const id = cards[0];
    if (to.pile === 'foundation') return isIndex(to.index, 3) && cards.length === 1 && suit(id) === to.index && rank(id) === s.foundations[to.index].length + 1;
    if (to.pile !== 'tableau' || !isIndex(to.index, 6)) return false;
    const col = s.tableau[to.index], top = col[col.length - 1];
    if (!top) return rank(id) === 13;
    return top.up && red(top.id) !== red(id) && rank(top.id) === rank(id) + 1;
  }

  // Wendet eine Aktion an; gibt den neuen Zustand zurück oder null (ungültig). Der alte Zustand bleibt unverändert.
  function apply(s, a) {
    if (!a || s.won) return null;
    if (a.type === 'draw') {
      if (!s.stock.length && !s.waste.length) return null;
      const n = copy(s);
      if (n.stock.length) { for (let i = 0; i < n.mode && n.stock.length; i++) n.waste.push(n.stock.pop()); }
      else { n.stock = n.waste.reverse(); n.waste = []; n.passes++; }
      n.moves++;
      return n;
    }
    if (a.type !== 'move' || !canMove(s, a.from, a.to)) return null;
    const n = copy(s), cards = source(s, a.from), f = a.from, t = a.to;
    if (f.pile === 'waste') n.waste.pop();
    else if (f.pile === 'foundation') n.foundations[f.index].pop();
    else {
      const col = n.tableau[f.index];
      col.length = f.card;
      const top = col[col.length - 1];
      if (top && !top.up) { top.up = true; if (n.revealed.indexOf(top.id) < 0) n.revealed.push(top.id); }
    }
    if (t.pile === 'foundation') n.foundations[t.index].push(cards[0]);
    else cards.forEach(id => n.tableau[t.index].push({ id, up: true }));
    n.moves++;
    n.won = n.foundations.every(p => p.length === 13);
    return n;
  }

  const score = s => s.revealed.length * 5 + s.foundations.reduce((sum, p) => sum + p.length * 10, 0) + (s.won ? 500 : 0);

  // Alle legalen Kartenzüge (ohne Nachziehen).
  function legalMoves(s) {
    const out = [], froms = [];
    if (s.waste.length) froms.push({ pile: 'waste', index: 0 });
    s.tableau.forEach((col, index) => col.forEach((c, card) => { if (c.up) froms.push({ pile: 'tableau', index, card }); }));
    s.foundations.forEach((p, index) => { if (p.length) froms.push({ pile: 'foundation', index }); });
    for (const from of froms) {
      for (let i = 0; i < 4; i++) { const to = { pile: 'foundation', index: i }; if (canMove(s, from, to)) out.push({ type: 'move', from, to }); }
      for (let i = 0; i < 7; i++) { const to = { pile: 'tableau', index: i }; if (canMove(s, from, to)) out.push({ type: 'move', from, to }); }
    }
    return out;
  }

  // Wie sinnvoll ist ein Zug? (> 0 = sinnvoll). Grundlage für Tipp und Antippen.
  function value(s, a) {
    const f = a.from;
    if (f.pile === 'foundation') return -20;                                     // zurücklegen nur, wenn nötig
    if (f.pile === 'tableau' && f.card === 0 && a.to.pile === 'tableau' && !s.tableau[a.to.index].length) return -10;   // König von Leer zu Leer
    if (a.to.pile === 'foundation') return 80;
    if (f.pile === 'tableau' && f.card > 0 && !s.tableau[f.index][f.card - 1].up) return 100;   // deckt eine Karte auf
    if (f.pile === 'waste') return 40;
    if (f.pile === 'tableau' && f.card === 0 && s.tableau[f.index].length && a.to.pile === 'tableau') return 5;   // macht eine Spalte frei
    // Folge innerhalb des Tableaus verschieben, ohne etwas aufzudecken: nur sinnvoll, wenn darunter ein Ziel frei wird
    if (f.pile === 'tableau') {
      const below = s.tableau[f.index][f.card - 1];
      if (below && below.up) {
        const t = { pile: 'foundation', index: suit(below.id) };
        if (rank(below.id) === s.foundations[t.index].length + 1) return 60;
      }
      return -1;
    }
    return 1;
  }

  // Bestes Ziel beim Antippen einer Karte: Zielstapel zuerst, sonst sinnvollste Tableau-Spalte.
  function bestMove(s, from) {
    const key = JSON.stringify(from);
    const options = legalMoves(s).filter(a => JSON.stringify(a.from) === key);
    if (!options.length) return null;
    const onFoundation = options.find(a => a.to.pile === 'foundation' && source(s, from).length === 1);
    if (onFoundation) return onFoundation;
    options.sort((a, b) => {
      const ea = !s.tableau[a.to.index].length, eb = !s.tableau[b.to.index].length;
      return (ea - eb) || (a.to.index - b.to.index);   // lieber auf eine Karte als in eine leere Spalte
    });
    return options[0];
  }

  // Tipp: sinnvollster Zug; sonst Nachziehen, wenn ein Durchlauf des Vorrats etwas Spielbares bringt; sonst null.
  function hint(s) {
    if (s.won) return null;
    const moves = legalMoves(s).filter(a => value(s, a) > 0).sort((a, b) => value(s, b) - value(s, a));
    if (moves.length) return moves[0];
    if (!s.stock.length && !s.waste.length) return null;
    let t = s;
    for (let i = 0; i <= 52 / s.mode + 2; i++) {
      t = apply(t, { type: 'draw' });
      if (!t) break;
      if (legalMoves(t).some(a => a.from.pile === 'waste' && value(t, a) > 0)) return { type: 'draw' };
    }
    return null;
  }

  // Automatisch beenden: nur wenn alles offen liegt und Vorrat + Ablage leer sind. Vollständiger Plan oder null.
  function finishPlan(s) {
    if (s.won || s.stock.length || s.waste.length || s.tableau.some(col => col.some(c => !c.up))) return null;
    const plan = [];
    let t = s;
    while (!t.won) {
      const a = legalMoves(t).find(m => m.to.pile === 'foundation' && m.from.pile === 'tableau');
      if (!a) return null;
      plan.push(a); t = apply(t, a);
    }
    return plan;
  }

  // Spielt eine Ereignisliste nach (wie private.solitaire_run). Wirft bei ungültigen Ereignissen.
  function replay(seed, mode, events) {
    if (!Array.isArray(events) || events.length > 12000) throw new Error('Ungültiger Zugverlauf');
    let s = create(seed, mode);
    const history = [];
    for (const a of events) {
      if (a && a.type === 'undo') {
        if (!history.length || s.won) throw new Error('Ungültiges Rückgängig');
        s = history.pop();
      } else {
        const n = apply(s, a);
        if (!n) throw new Error('Ungültiger Spielzug');
        history.push(s); s = n;
      }
    }
    return { state: s, history };
  }

  function valid(s) {
    try {
      const ids = [].concat(s.stock, s.waste, ...s.foundations, ...s.tableau.map(col => col.map(c => c.id)));
      return ids.length === 52 && new Set(ids).size === 52 && ids.every(id => Number.isInteger(id) && id >= 0 && id < 52);
    } catch (_) { return false; }
  }

  return { SUIT_NAMES, RANK_NAMES, RANK_SHORT, rank, suit, red, name, deck, create, source, canMove, apply, score, legalMoves, value, bestMove, hint, finishPlan, replay, valid };
});
