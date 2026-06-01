/**
 * engine.js – Reine Spiel-Logik für Quoridor (rundenbasiertes 1v1).
 *
 * Brett: N×N Felder (Standard 9×9). Koordinaten {r, c} mit r = Zeile (0 = oben),
 *        c = Spalte (0 = links).
 *
 * Spieler:
 *   P0 startet UNTEN mittig (r = N-1) und will nach OBEN (Ziel r = 0).
 *   P1 startet OBEN  mittig (r = 0)   und will nach UNTEN (Ziel r = N-1).
 *   (Im UI ist P0 türkis = unten, P1 rot = oben, passend zum Screenshot.)
 *
 * Wände:
 *   Eine Doppelwand belegt zwei benachbarte „Schlitze" und sitzt zwischen
 *   Feldern. Wir speichern sie über ihre Anker-Position in einem (N-1)×(N-1)
 *   Gitter aus „Kreuzungspunkten".
 *
 *   Horizontale Wand mit Anker (r, c):  blockiert die vertikale Bewegung
 *     zwischen Zeile r und r+1 für die Spalten c und c+1.
 *     (Liegt also auf der Kante UNTER den Feldern (r,c) und (r,c+1).)
 *
 *   Vertikale Wand mit Anker (r, c):    blockiert die horizontale Bewegung
 *     zwischen Spalte c und c+1 für die Zeilen r und r+1.
 *     (Liegt also auf der Kante RECHTS der Felder (r,c) und (r+1,c).)
 *
 *   Anker-Bereich: r, c ∈ [0 .. N-2].
 *
 * Die Engine ist UI-frei und deterministisch – ideal zum Testen.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else root.QuoridorEngine = mod;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DIRS = [
    { dr: -1, dc: 0 }, // oben
    { dr: 1, dc: 0 },  // unten
    { dr: 0, dc: -1 }, // links
    { dr: 0, dc: 1 },  // rechts
  ];

  function createGame(opts) {
    opts = opts || {};
    const N = opts.size || 9;
    const mid = Math.floor(N / 2);
    return {
      N,
      players: [
        { r: N - 1, c: mid, goalRow: 0 },     // P0 unten → oben
        { r: 0,     c: mid, goalRow: N - 1 },  // P1 oben  → unten
      ],
      // Wände als Maps "r,c" → Besitzer-Index (für Spielerfarbe), getrennt nach
      // Orientierung. Es gibt KEIN Wand-Limit – beliebig viele Wände erlaubt,
      // solange sie gültig sind (keine Überschneidung, kein Einsperren).
      hWalls: new Map(), // horizontale Wände (Anker → owner)
      vWalls: new Map(), // vertikale Wände (Anker → owner)
      turn: 0,           // welcher Spieler dran ist
      winner: null,      // null | 0 | 1
      moveCount: 0,
    };
  }

  function clone(g) {
    return {
      N: g.N,
      players: g.players.map(p => ({ r: p.r, c: p.c, goalRow: p.goalRow })),
      hWalls: new Map(g.hWalls),
      vWalls: new Map(g.vWalls),
      turn: g.turn,
      winner: g.winner,
      moveCount: g.moveCount,
    };
  }

  const key = (r, c) => r + ',' + c;

  // ── Wand-Blockaden zwischen zwei orthogonal benachbarten Feldern ─────────
  // Gibt true zurück, wenn KEINE Wand zwischen (r,c) und (nr,nc) liegt.
  function canStep(g, r, c, nr, nc) {
    if (nr < 0 || nc < 0 || nr >= g.N || nc >= g.N) return false;
    if (nr === r - 1 && nc === c) {
      // Bewegung nach OBEN: blockiert von h-Wand, die unter Zeile (r-1) liegt,
      // also Anker-Zeile r-1, Spalten c-1 oder c.
      return !(g.hWalls.has(key(r - 1, c)) || g.hWalls.has(key(r - 1, c - 1)));
    }
    if (nr === r + 1 && nc === c) {
      // nach UNTEN: h-Wand mit Anker-Zeile r, Spalten c-1 oder c.
      return !(g.hWalls.has(key(r, c)) || g.hWalls.has(key(r, c - 1)));
    }
    if (nc === c - 1 && nr === r) {
      // nach LINKS: v-Wand mit Anker-Spalte c-1, Zeilen r-1 oder r.
      return !(g.vWalls.has(key(r, c - 1)) || g.vWalls.has(key(r - 1, c - 1)));
    }
    if (nc === c + 1 && nr === r) {
      // nach RECHTS: v-Wand mit Anker-Spalte c, Zeilen r-1 oder r.
      return !(g.vWalls.has(key(r, c)) || g.vWalls.has(key(r - 1, c)));
    }
    return false; // nicht orthogonal benachbart
  }

  // ── Erlaubte Figur-Bewegungen (inkl. Springen über den Gegner) ───────────
  // Quoridor-Regel: Steht der Gegner direkt vor dir, darfst du über ihn
  // springen (gerade). Ist dahinter eine Wand/Rand, darfst du diagonal
  // ausweichen.
  function legalMoves(g, playerIdx) {
    const me = g.players[playerIdx];
    const opp = g.players[1 - playerIdx];
    const out = [];
    for (const d of DIRS) {
      const nr = me.r + d.dr, nc = me.c + d.dc;
      if (!canStep(g, me.r, me.c, nr, nc)) continue;
      if (opp.r === nr && opp.c === nc) {
        // Gegner steht im Weg → Sprung versuchen.
        const jr = nr + d.dr, jc = nc + d.dc;
        if (canStep(g, nr, nc, jr, jc)) {
          out.push({ r: jr, c: jc });
        } else {
          // Geradeaus blockiert → diagonale Ausweichfelder neben dem Gegner.
          for (const e of DIRS) {
            if (e.dr === d.dr && e.dc === d.dc) continue;       // nicht zurück durch uns
            if (e.dr === -d.dr && e.dc === -d.dc) continue;     // nicht rückwärts
            const sr = nr + e.dr, sc = nc + e.dc;
            if (canStep(g, nr, nc, sr, sc)) out.push({ r: sr, c: sc });
          }
        }
      } else {
        out.push({ r: nr, c: nc });
      }
    }
    return out;
  }

  function isLegalMove(g, playerIdx, r, c) {
    return legalMoves(g, playerIdx).some(m => m.r === r && m.c === c);
  }

  // ── BFS: Gibt es für Spieler playerIdx noch einen Weg zur Zielzeile? ──────
  function hasPathToGoal(g, playerIdx) {
    const me = g.players[playerIdx];
    const goal = me.goalRow;
    const seen = new Uint8Array(g.N * g.N);
    const stack = [[me.r, me.c]];
    seen[me.r * g.N + me.c] = 1;
    while (stack.length) {
      const [r, c] = stack.pop();
      if (r === goal) return true;
      for (const d of DIRS) {
        const nr = r + d.dr, nc = c + d.dc;
        if (nr < 0 || nc < 0 || nr >= g.N || nc >= g.N) continue;
        const id = nr * g.N + nc;
        if (seen[id]) continue;
        if (!canStep(g, r, c, nr, nc)) continue;
        seen[id] = 1;
        stack.push([nr, nc]);
      }
    }
    return false;
  }

  // ── Kürzeste Distanz zur Zielzeile (für die KI). -1 = kein Weg. ──────────
  function shortestDistance(g, playerIdx) {
    const me = g.players[playerIdx];
    const goal = me.goalRow;
    const dist = new Int16Array(g.N * g.N).fill(-1);
    const q = [[me.r, me.c]];
    dist[me.r * g.N + me.c] = 0;
    let head = 0;
    while (head < q.length) {
      const [r, c] = q[head++];
      if (r === goal) return dist[r * g.N + c];
      for (const d of DIRS) {
        const nr = r + d.dr, nc = c + d.dc;
        if (nr < 0 || nc < 0 || nr >= g.N || nc >= g.N) continue;
        const id = nr * g.N + nc;
        if (dist[id] !== -1) continue;
        if (!canStep(g, r, c, nr, nc)) continue;
        dist[id] = dist[r * g.N + c] + 1;
        q.push([nr, nc]);
      }
    }
    return -1;
  }

  // ── Wand-Validität ───────────────────────────────────────────────────────
  // orient: 'h' | 'v', Anker (r, c) ∈ [0 .. N-2].
  // Prüft Bereich, Überschneidung und dass kein Spieler eingesperrt wird.
  function wallReason(g, orient, r, c) {
    const max = g.N - 2;
    if (r < 0 || c < 0 || r > max || c > max) return 'outside';
    // Kein Wand-Limit: beliebig viele Wände, solange gültig.

    if (orient === 'h') {
      // Direkter Slot schon belegt?
      if (g.hWalls.has(key(r, c))) return 'occupied';
      // Überschneidung mit kollinearen Nachbar-h-Wänden (teilen einen Slot).
      if (g.hWalls.has(key(r, c - 1)) || g.hWalls.has(key(r, c + 1))) return 'overlap';
      // Kreuzung mit einer v-Wand am selben Mittelpunkt.
      if (g.vWalls.has(key(r, c))) return 'cross';
    } else { // 'v'
      if (g.vWalls.has(key(r, c))) return 'occupied';
      if (g.vWalls.has(key(r - 1, c)) || g.vWalls.has(key(r + 1, c))) return 'overlap';
      if (g.hWalls.has(key(r, c))) return 'cross';
    }

    // Probehalber setzen und beide Pfade prüfen.
    const map = orient === 'h' ? g.hWalls : g.vWalls;
    map.set(key(r, c), g.turn);
    const ok = hasPathToGoal(g, 0) && hasPathToGoal(g, 1);
    map.delete(key(r, c));
    if (!ok) return 'traps';

    return null; // gültig
  }

  function canPlaceWall(g, orient, r, c) {
    return wallReason(g, orient, r, c) === null;
  }

  // ── Aktionen ausführen ────────────────────────────────────────────────────
  function applyMove(g, r, c) {
    if (g.winner !== null) return false;
    if (!isLegalMove(g, g.turn, r, c)) return false;
    const me = g.players[g.turn];
    me.r = r; me.c = c;
    g.moveCount++;
    if (me.r === me.goalRow) { g.winner = g.turn; return true; }
    g.turn = 1 - g.turn;
    return true;
  }

  function applyWall(g, orient, r, c) {
    if (g.winner !== null) return false;
    if (!canPlaceWall(g, orient, r, c)) return false;
    // Wand mit Besitzer speichern (für die Spielerfarbe beim Zeichnen).
    (orient === 'h' ? g.hWalls : g.vWalls).set(key(r, c), g.turn);
    g.moveCount++;
    g.turn = 1 - g.turn;
    return true;
  }

  return {
    DIRS,
    createGame,
    clone,
    canStep,
    legalMoves,
    isLegalMove,
    hasPathToGoal,
    shortestDistance,
    wallReason,
    canPlaceWall,
    applyMove,
    applyWall,
  };
}));
