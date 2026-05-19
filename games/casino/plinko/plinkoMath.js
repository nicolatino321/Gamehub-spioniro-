/**
 * plinkoMath.js – Wahrscheinlichkeits- und Pfad-Mathematik für Plinko.
 *
 * Korrektes Binomial-Modell: Bei `rows` Reihen Pegs trifft die Kugel an jeder
 * Reihe einmal eine 50/50-Entscheidung (links/rechts). Die Zahl der Rechts-
 * Entscheidungen ergibt den Slot-Index am Boden:
 *
 *   slotIndex ∈ [0, rows]   →   rows + 1 mögliche End-Slots
 *
 * Wahrscheinlichkeit für Slot k:
 *
 *   P(k) = C(rows, k) / 2^rows
 *
 * → Mitte ist häufig, Außen extrem selten.
 *
 * Die Animation MUSS dem generierten Pfad exakt folgen. Es darf keinen
 * separaten Zufalls-Wurf geben, der von der Animation abweicht.
 *
 * Exposed via window.PlinkoMath.
 */

window.PlinkoMath = (function () {
  'use strict';

  /** Binomialkoeffizient C(n, k) – numerisch stabil. */
  function combination(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let result = 1;
    for (let i = 1; i <= k; i++) {
      result = (result * (n - k + i)) / i;
    }
    return result;
  }

  /** Wahrscheinlichkeit für Slot k bei `rows` Reihen. */
  function binomialProbability(rows, slotIndex) {
    return combination(rows, slotIndex) / Math.pow(2, rows);
  }

  /** Erwartungswert (Rückzahlfaktor) einer Multiplier-Tabelle. */
  function calculateExpectedValue(rows, multipliers) {
    let ev = 0;
    for (let i = 0; i < multipliers.length; i++) {
      ev += binomialProbability(rows, i) * multipliers[i];
    }
    return ev;
  }

  /**
   * Skaliert eine Multiplier-Tabelle so, dass der EV dem targetRTP entspricht.
   * Beispiel: targetRTP=0.95 → Spieler bekommt langfristig 95 % zurück
   * (5 % theoretischer Hausvorteil).
   *
   * Rundet auf 2 Nachkommastellen für saubere Anzeige.
   */
  function normalizeMultipliersToRTP(rows, multipliers, targetRTP) {
    const rtp = (targetRTP === undefined) ? 0.95 : targetRTP;
    const ev = calculateExpectedValue(rows, multipliers);
    if (ev <= 0) return multipliers.slice();
    return multipliers.map(m => Math.round((m * rtp / ev) * 100) / 100);
  }

  /**
   * Crypto-basierter Coinflip. Fallback auf Math.random wenn crypto fehlt
   * (z.B. bei file://-Aufruf in alten Browsern – sollte heute nicht mehr
   * vorkommen, ist aber als Defensive drin).
   */
  function cryptoRandomBool() {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      return (arr[0] & 1) === 1;
    }
    return Math.random() < 0.5;
  }

  /**
   * Generiert den Ball-Pfad: für jede Reihe eine L/R-Entscheidung.
   * slotIndex = Anzahl der R-Entscheidungen.
   */
  function generatePath(rows) {
    const path = new Array(rows);
    let rights = 0;
    for (let i = 0; i < rows; i++) {
      const right = cryptoRandomBool();
      path[i] = right ? 'R' : 'L';
      if (right) rights++;
    }
    return { path, slotIndex: rights };
  }

  /**
   * Monte-Carlo-Simulation: läuft `rounds` Bälle, gibt durchschnittlichen
   * Multiplier (= empirisches RTP) und Trefferverteilung zurück.
   *
   * Aufrufbar als window.plinkoDebug.simulate(...) zum Verifizieren.
   */
  function simulatePlinko(rows, multipliers, rounds) {
    rounds = rounds | 0 || 100000;
    let totalMultiplier = 0;
    const hits = new Array(rows + 1).fill(0);
    for (let i = 0; i < rounds; i++) {
      const result = generatePath(rows);
      hits[result.slotIndex]++;
      totalMultiplier += multipliers[result.slotIndex];
    }
    return { averageMultiplier: totalMultiplier / rounds, hits, rounds };
  }

  /**
   * Debug-Tabelle mit Slot, Multiplier, Wahrscheinlichkeit in %, RTP-Beitrag.
   * console.table-freundliches Array of Objects.
   */
  function debugTable(rows, multipliers) {
    const rows_ = [];
    for (let k = 0; k < multipliers.length; k++) {
      const p = binomialProbability(rows, k);
      rows_.push({
        slot: k,
        multiplier: multipliers[k],
        probability_pct: +(p * 100).toFixed(4),
        rtp_contribution: +(p * multipliers[k]).toFixed(4),
      });
    }
    rows_.push({
      slot: 'TOTAL',
      multiplier: '',
      probability_pct: +rows_.reduce((s, r) => s + r.probability_pct, 0).toFixed(4),
      rtp_contribution: +rows_.reduce((s, r) => s + r.rtp_contribution, 0).toFixed(4),
    });
    return rows_;
  }

  return {
    combination,
    binomialProbability,
    calculateExpectedValue,
    normalizeMultipliersToRTP,
    cryptoRandomBool,
    generatePath,
    simulatePlinko,
    debugTable,
  };
})();
