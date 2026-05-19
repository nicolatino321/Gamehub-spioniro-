/**
 * roulette.js – Europäisches Roulette: Pocket-Layout, Farben, Wett-Auswertung.
 *
 * 37 Pockets (0–36). 0 ist grün. Restliche Zahlen sind rot oder schwarz
 * gemäß Standard-Layout.
 *
 * Wett-Typen (siehe BET_TYPES):
 *   straight   – einzelne Zahl                           35:1
 *   red/black  – Farbe                                    1:1
 *   even/odd   – gerade/ungerade (0 ausgeschlossen)      1:1
 *   low/high   – 1-18 / 19-36                             1:1
 *   dozen1/2/3 – 1-12 / 13-24 / 25-36                    2:1
 *   col1/2/3   – Reihe (vertikal im Tisch-Layout)         2:1
 *
 * Auszahlung = Einsatz × (Payout + 1) inklusive Einsatz.
 * Verlust = 0 Auszahlung.
 *
 * Wheel-Reihenfolge (im Uhrzeigersinn ab 0):
 *   europäisches Single-Zero Layout, fest definiert.
 */

window.CasinoRoulette = (function () {
  'use strict';

  // ── Pocket-Daten ──────────────────────────────────────────────────────────
  const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

  /** Reihenfolge der Zahlen auf dem europäischen Rad (37 Pockets, 0 oben). */
  const WHEEL_ORDER = [
    0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,
    5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26
  ];

  function colorOf(n) {
    if (n === 0) return 'green';
    return RED.has(n) ? 'red' : 'black';
  }

  /** Position-Index eines Pockets auf dem Rad (0 = 12 Uhr). */
  function wheelIndex(n) {
    const i = WHEEL_ORDER.indexOf(n);
    return i < 0 ? 0 : i;
  }

  /** Winkel (rad) einer Zahl, 0 = 12 Uhr, im Uhrzeigersinn. */
  function angleOf(n) {
    const i = wheelIndex(n);
    return (i / WHEEL_ORDER.length) * Math.PI * 2;
  }

  // ── Wett-Typen ────────────────────────────────────────────────────────────
  // Jeder Eintrag definiert: id, label, payout, predicate(n) → boolean.
  const BET_TYPES = {
    red:    { label: 'Rot',     payout: 1, test: n => colorOf(n) === 'red'   },
    black:  { label: 'Schwarz', payout: 1, test: n => colorOf(n) === 'black' },
    even:   { label: 'Gerade',  payout: 1, test: n => n !== 0 && n % 2 === 0 },
    odd:    { label: 'Ungerade',payout: 1, test: n => n !== 0 && n % 2 === 1 },
    low:    { label: '1–18',    payout: 1, test: n => n >= 1 && n <= 18 },
    high:   { label: '19–36',   payout: 1, test: n => n >= 19 && n <= 36 },
    dozen1: { label: '1–12',    payout: 2, test: n => n >= 1 && n <= 12 },
    dozen2: { label: '13–24',   payout: 2, test: n => n >= 13 && n <= 24 },
    dozen3: { label: '25–36',   payout: 2, test: n => n >= 25 && n <= 36 },
    col1:   { label: 'Spalte 1',payout: 2, test: n => n !== 0 && n % 3 === 1 },
    col2:   { label: 'Spalte 2',payout: 2, test: n => n !== 0 && n % 3 === 2 },
    col3:   { label: 'Spalte 3',payout: 2, test: n => n !== 0 && n % 3 === 0 },
  };

  /** Liefert Payout-Faktor für einen Bet (1 = Einsatz zurück + 1× Profit). */
  function payoutFor(betType, number, winningNumber) {
    if (betType === 'straight') {
      return number === winningNumber ? 35 : -1;
    }
    const t = BET_TYPES[betType];
    if (!t) return -1;
    return t.test(winningNumber) ? t.payout : -1;
  }

  /**
   * settleBet – berechnet Auszahlung für eine Wette nach Spin.
   *   bet: { type, number?, amountCents }
   *   winningNumber: 0..36
   * Liefert payoutCents (inkl. Einsatz wenn gewonnen, 0 sonst).
   */
  function settleBet(bet, winningNumber) {
    const factor = payoutFor(bet.type, bet.number, winningNumber);
    if (factor < 0) return 0;
    return bet.amountCents * (factor + 1);
  }

  /** Zufalls-Spin: gleichverteilt 0..36. */
  function spin(rng) {
    rng = rng || Math.random;
    return Math.floor(rng() * 37);
  }

  return {
    WHEEL_ORDER, BET_TYPES,
    colorOf, wheelIndex, angleOf,
    payoutFor, settleBet, spin,
  };
})();
