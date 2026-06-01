/**
 * bot.js – Computer-Gegner für Quoridor.
 *
 * Heuristik (klassisch & robust, kein langsames Minimax):
 *   bewertung = (gegnerDistanz - eigeneDistanz)
 *   Der Bot will: eigene Distanz klein, gegnerische groß.
 *
 *   1. Bewegung: Schritt entlang des eigenen kürzesten Pfades zum Ziel.
 *   2. Wand: aus einer Auswahl sinnvoller Kandidaten (rund um den Gegner und
 *      entlang seines Pfades) wird die Wand gesucht, die die Differenz am
 *      meisten zu Gunsten des Bots verschiebt – nur gesetzt, wenn der Gewinn
 *      eine schwellwertige Verbesserung bringt und Wände übrig sind.
 *
 * Schwierigkeit:
 *   'easy'   – bewegt sich fast immer nur, setzt selten Wände, etwas Zufall.
 *   'normal' – ausgewogenes Wandsetzen.
 *   'hard'   – aggressiv: setzt Wände, sobald sie netto helfen, prüft mehr
 *              Kandidaten und nutzt die Vorausschau „bremst der Schritt mich?".
 */
(function (root, factory) {
  const mod = factory(root.QuoridorEngine || (typeof require !== 'undefined' ? require('./engine.js') : null));
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else root.QuoridorBot = mod;
}(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  const LEVELS = {
    easy:   { wallChance: 0.18, wallThreshold: 2, candidates: 'near',  jitter: 0.5 },
    normal: { wallChance: 0.55, wallThreshold: 1, candidates: 'path',  jitter: 0.15 },
    hard:   { wallChance: 1.0,  wallThreshold: 1, candidates: 'full',  jitter: 0.0 },
  };

  // Schritt entlang des kürzesten Wegs: wähle den legalen Zug, der die eigene
  // Restdistanz minimiert (bei Gleichstand zufällig leicht variiert).
  function bestMove(g, me, rng) {
    const moves = E.legalMoves(g, me);
    let best = null, bestD = Infinity;
    for (const m of moves) {
      const t = E.clone(g);
      t.players[me].r = m.r; t.players[me].c = m.c;
      let d = E.shortestDistance(t, me);
      if (d < 0) d = Infinity;
      d += rng() * 0.001; // minimaler Tiebreak
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  // Liefert Kandidaten-Wände (orient,r,c), die nahe dem Gegner / seinem Pfad
  // liegen. 'scope' steuert die Breite der Suche.
  function wallCandidates(g, opp, scope) {
    const max = g.N - 2;
    const out = [];
    const seen = new Set();
    const add = (orient, r, c) => {
      if (r < 0 || c < 0 || r > max || c > max) return;
      const k = orient + r + ',' + c;
      if (seen.has(k)) return; seen.add(k);
      out.push({ orient, r, c });
    };
    const op = g.players[opp];

    // Wände direkt vor dem Gegner (in Richtung seines Ziels) sind am wirksamsten.
    const towardGoal = op.goalRow > op.r ? 1 : -1;
    const frontRow = towardGoal === 1 ? op.r : op.r - 1; // Anker-Zeile der h-Wand „vor" ihm
    add('h', frontRow, op.c - 1);
    add('h', frontRow, op.c);

    if (scope === 'near') return out;

    // Ring um den Gegner.
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        add('h', op.r + dr, op.c + dc);
        add('v', op.r + dr, op.c + dc);
      }
    }
    if (scope === 'path') return out;

    // 'full': zusätzlich entlang des kürzesten Gegnerpfads.
    const path = shortestPathCells(g, opp);
    for (const cell of path) {
      for (let dr = -1; dr <= 0; dr++) {
        for (let dc = -1; dc <= 0; dc++) {
          add('h', cell.r + dr, cell.c + dc);
          add('v', cell.r + dr, cell.c + dc);
        }
      }
    }
    return out;
  }

  // Rekonstruiert eine kürzeste Pfad-Zellfolge (für 'full'-Kandidaten).
  function shortestPathCells(g, playerIdx) {
    const me = g.players[playerIdx];
    const goal = me.goalRow;
    const prev = new Array(g.N * g.N).fill(-1);
    const dist = new Int16Array(g.N * g.N).fill(-1);
    const q = [[me.r, me.c]];
    dist[me.r * g.N + me.c] = 0;
    let head = 0, goalId = -1;
    while (head < q.length) {
      const [r, c] = q[head++];
      if (r === goal) { goalId = r * g.N + c; break; }
      for (const d of E.DIRS) {
        const nr = r + d.dr, nc = c + d.dc;
        if (nr < 0 || nc < 0 || nr >= g.N || nc >= g.N) continue;
        const id = nr * g.N + nc;
        if (dist[id] !== -1) continue;
        if (!E.canStep(g, r, c, nr, nc)) continue;
        dist[id] = dist[r * g.N + c] + 1;
        prev[id] = r * g.N + c;
        q.push([nr, nc]);
      }
    }
    const cells = [];
    let cur = goalId;
    while (cur !== -1) { cells.push({ r: Math.floor(cur / g.N), c: cur % g.N }); cur = prev[cur]; }
    return cells;
  }

  // Hauptfunktion: liefert die Aktion { type:'move', r, c } oder
  // { type:'wall', orient, r, c }.
  function chooseAction(g, opts) {
    opts = opts || {};
    const level = LEVELS[opts.level] || LEVELS.normal;
    const rng = opts.rng || Math.random;
    const me = g.turn;
    const opp = 1 - me;

    const move = bestMove(g, me, rng);
    const myDist = E.shortestDistance(g, me);
    const oppDist = E.shortestDistance(g, opp);

    // Wenn der Gegner kurz vor dem Sieg ist (Dist ≤ 2) und ich weiter weg bin,
    // priorisiere eine bremsende Wand stark.
    const emergency = oppDist <= 2 && myDist > oppDist;

    // Kein Wand-Limit mehr – der Bot kann jederzeit Wände in Betracht ziehen.
    const wantWall = emergency || rng() < level.wallChance;

    if (wantWall) {
      const baseDiff = oppDist - myDist; // höher = besser für mich
      const cands = wallCandidates(g, opp, level.candidates);
      let best = null, bestGain = -Infinity;
      for (const w of cands) {
        if (!E.canPlaceWall(g, w.orient, w.r, w.c)) continue;
        const t = E.clone(g);
        (w.orient === 'h' ? t.hWalls : t.vWalls).set(w.r + ',' + w.c, me);
        const nMy = E.shortestDistance(t, me);
        const nOpp = E.shortestDistance(t, opp);
        if (nMy < 0 || nOpp < 0) continue; // sollte canPlaceWall verhindern
        const newDiff = nOpp - nMy;
        let gain = newDiff - baseDiff + rng() * level.jitter;
        if (gain > bestGain) { bestGain = gain; best = w; }
      }
      // Nur setzen, wenn es netto genug bringt (oder im Notfall überhaupt bremst).
      const threshold = emergency ? 1 : level.wallThreshold;
      if (best && bestGain >= threshold) {
        return { type: 'wall', orient: best.orient, r: best.r, c: best.c };
      }
    }

    return { type: 'move', r: move.r, c: move.c };
  }

  return { chooseAction, LEVELS };
}));
