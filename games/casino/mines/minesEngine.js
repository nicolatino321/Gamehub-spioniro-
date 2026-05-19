/**
 * minesEngine.js – Reine Spiel-Logik für Mines.
 *
 * Wichtige Fairness-Regeln:
 *   • Beim Start werden ALLE Minenpositionen SOFORT mit kryptographischem
 *     RNG generiert (Fisher-Yates-Shuffle). Sie bleiben unveränderlich.
 *   • Reveal kann das Board nicht "anpassen" – das Ergebnis steht fest.
 *   • Multiplier wird live aus MinesMath berechnet (RTP-konform).
 *
 * State-Maschine:
 *   'idle'      – kein Spiel läuft
 *   'playing'   – Spieler deckt sichere Felder auf
 *   'lost'      – Mine getroffen
 *   'cashedOut' – Spieler hat Cashout gedrückt
 *   'maxedOut'  – alle sicheren Felder aufgedeckt (Max-Win)
 *
 * Exposed via window.MinesEngine.
 */

window.MinesEngine = (function () {
  'use strict';

  /**
   * Krypto-RNG-Boolesche Funktion analog zu Plinko. Liefert int in [0, n).
   */
  function randomInt(n) {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      // Verzerrungs-armer Rejection-Sampling-Ansatz
      const max = Math.floor(0xffffffff / n) * n;
      const arr = new Uint32Array(1);
      let v;
      do { crypto.getRandomValues(arr); v = arr[0]; } while (v >= max);
      return v % n;
    }
    return Math.floor(Math.random() * n);
  }

  /** Fisher-Yates – mischt Array in-place. */
  function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /**
   * createGame – generiert ein frisches Mines-Spiel.
   *   size       3 / 5 / 7 (oder beliebig, solange ≥ 2)
   *   mineCount  1 .. (size*size - 1)
   *   betCents   Einsatz (vom Caller bereits gelockt)
   */
  function createGame(size, mineCount, betCents) {
    const N = size * size;
    const maxMines = N - 1;
    if (size < 2) throw new Error('size must be ≥ 2');
    if (mineCount < 1 || mineCount > maxMines) throw new Error('invalid mineCount');

    // Minen positionieren – Fisher-Yates auf Indizes [0, N)
    const indices = Array.from({ length: N }, (_, i) => i);
    shuffleInPlace(indices);
    const mines = new Set(indices.slice(0, mineCount));

    return {
      size,
      N,
      mineCount,
      mines,                    // Set<number> der Mine-Indizes
      revealed: new Set(),      // Set<number> der aufgedeckten Felder
      safeCount: 0,             // Anzahl sicher aufgedeckter Felder
      multiplier: 0,            // aktueller Cashout-Multiplier (k≥1)
      state: 'playing',         // 'playing' | 'lost' | 'cashedOut' | 'maxedOut'
      betCents: betCents | 0,
      startedAt: Date.now(),
      revealOrder: [],          // Reihenfolge der Klicks (für Replays/Stats)
    };
  }

  /**
   * reveal – deckt ein Feld auf.
   * Liefert {type:'mine'|'safe', allRevealed?}, oder null wenn ungültig.
   */
  function reveal(game, idx, targetRTP) {
    if (!game || game.state !== 'playing') return null;
    if (idx < 0 || idx >= game.N) return null;
    if (game.revealed.has(idx)) return null;

    game.revealed.add(idx);
    game.revealOrder.push(idx);

    if (game.mines.has(idx)) {
      game.state = 'lost';
      return { type: 'mine', allRevealed: false };
    }

    game.safeCount++;
    game.multiplier = window.MinesMath.multiplierAtReveal(
      game.N, game.mineCount, game.safeCount, targetRTP
    );

    // Alle sicheren Felder offen → automatischer Max-Win
    if (game.safeCount >= game.N - game.mineCount) {
      game.state = 'maxedOut';
      return { type: 'safe', allRevealed: true };
    }
    return { type: 'safe', allRevealed: false };
  }

  /**
   * cashOut – schließt das Spiel und liefert Auszahlungs-Daten.
   * Cashout ist nur möglich, wenn mindestens 1 sicheres Feld aufgedeckt wurde.
   */
  function cashOut(game) {
    if (!game || game.state !== 'playing') return null;
    if (game.safeCount < 1) return null;
    game.state = 'cashedOut';
    const payoutCents = Math.floor(game.betCents * game.multiplier);
    return {
      multiplier: game.multiplier,
      payoutCents,
      betCents: game.betCents,
      deltaCents: payoutCents - game.betCents,
      safeReveals: game.safeCount,
    };
  }

  /** Liefert alle Mine-Indizes (z.B. um sie nach Verlust aufzudecken). */
  function mineIndices(game) {
    return Array.from(game.mines);
  }

  /** Liefert true wenn das Feld eine Mine ist (für End-of-Game-Reveal-Animation). */
  function isMine(game, idx) {
    return game.mines.has(idx);
  }

  return {
    createGame,
    reveal,
    cashOut,
    mineIndices,
    isMine,
  };
})();
