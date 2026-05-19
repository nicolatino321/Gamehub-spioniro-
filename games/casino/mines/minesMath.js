/**
 * minesMath.js – Mathematik für Mines.
 *
 * Modell:
 *   N = Anzahl Felder (size × size)
 *   M = Anzahl Minen
 *   S = N - M = sichere Felder
 *   k = Anzahl bereits sicher aufgedeckter Felder
 *
 * Wahrscheinlichkeit, dass der (k+1)-te Klick auch sicher ist:
 *   P_next(k) = (S - k) / (N - k)
 *
 * Kumulative Wahrscheinlichkeit, dass die ersten k Klicks alle sicher sind:
 *   P_cum(k) = ∏_{i=0}^{k-1} (S - i) / (N - i)
 *            = C(S, k) / C(N, k)
 *
 * Multiplier nach k sicheren Klicks (für Cashout-Auszahlung):
 *   M(k) = targetRTP / P_cum(k)
 *
 * Damit ist EV(k) = P_cum(k) × M(k) = targetRTP für jedes k → Spiel fair.
 *
 * Exposed via window.MinesMath.
 */

window.MinesMath = (function () {
  'use strict';

  const TARGET_RTP = 0.95;

  /** Numerisch stabile Berechnung von C(n, k). */
  function combination(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let result = 1;
    for (let i = 1; i <= k; i++) {
      result = (result * (n - k + i)) / i;
    }
    return result;
  }

  /**
   * Wahrscheinlichkeit für (k+1)-ten sicheren Klick gegeben k bereits sicher.
   * 0 wenn keine sicheren Felder mehr übrig.
   */
  function safeProbability(totalFields, mines, safeRevealed) {
    const safeRemaining = totalFields - mines - safeRevealed;
    const fieldsRemaining = totalFields - safeRevealed;
    if (safeRemaining <= 0 || fieldsRemaining <= 0) return 0;
    return safeRemaining / fieldsRemaining;
  }

  /** Kumulative Wahrscheinlichkeit für k sichere Klicks in Folge. */
  function cumulativeSafeProbability(totalFields, mines, k) {
    let p = 1;
    for (let i = 0; i < k; i++) {
      const safe = totalFields - mines - i;
      const remaining = totalFields - i;
      if (safe <= 0 || remaining <= 0) return 0;
      p *= safe / remaining;
    }
    return p;
  }

  /**
   * Multiplier nach k sicheren Klicks. Bei k=0 gibt's keine Auszahlung,
   * Cashout sollte erst ab k=1 erlaubt sein.
   *
   * Auf 2 Nachkommastellen gerundet für saubere Anzeige.
   */
  function multiplierAtReveal(totalFields, mines, k, targetRTP) {
    targetRTP = (targetRTP === undefined) ? TARGET_RTP : targetRTP;
    if (k <= 0) return 0;
    const p = cumulativeSafeProbability(totalFields, mines, k);
    if (p <= 0) return 0;
    return Math.round((targetRTP / p) * 100) / 100;
  }

  /**
   * Maximaler Multiplier (wenn der Spieler alle sicheren Felder
   * aufdeckt). Astronomisch bei vielen Minen.
   */
  function maxMultiplier(totalFields, mines, targetRTP) {
    return multiplierAtReveal(totalFields, mines, totalFields - mines, targetRTP);
  }

  /**
   * Komplette Multiplier-Tabelle für eine Konfiguration.
   * Liefert Array von Multiplikatoren für k = 1..(N-M).
   */
  function multiplierTable(totalFields, mines, targetRTP) {
    const maxK = totalFields - mines;
    const out = [];
    for (let k = 1; k <= maxK; k++) {
      out.push(multiplierAtReveal(totalFields, mines, k, targetRTP));
    }
    return out;
  }

  /** Max-Minen für ein Board: muss mindestens 1 sicheres Feld geben. */
  function maxMinesForBoard(size) {
    return (size * size) - 1;
  }

  /** Min-Minen: 1. */
  function minMinesForBoard(_size) {
    return 1;
  }

  /** Default-Minen (mittlere Schwierigkeit). */
  function defaultMinesForBoard(size) {
    return Math.max(1, Math.floor((size * size) * 0.2));
  }

  /**
   * Debug-Helfer: Tabelle mit Multiplikatoren + Wahrscheinlichkeiten.
   * console.table(MinesMath.debugTable(5, 5));
   */
  function debugTable(size, mines, targetRTP) {
    const N = size * size;
    const maxK = N - mines;
    const rows = [];
    for (let k = 1; k <= maxK; k++) {
      const p = cumulativeSafeProbability(N, mines, k);
      const m = multiplierAtReveal(N, mines, k, targetRTP);
      rows.push({
        safeReveals: k,
        prob_pct: +(p * 100).toFixed(4),
        multiplier: m,
        ev_check: +(p * m).toFixed(4),  // sollte ≈ targetRTP sein
      });
    }
    return rows;
  }

  return {
    TARGET_RTP,
    combination,
    safeProbability,
    cumulativeSafeProbability,
    multiplierAtReveal,
    maxMultiplier,
    multiplierTable,
    maxMinesForBoard,
    minMinesForBoard,
    defaultMinesForBoard,
    debugTable,
  };
})();
