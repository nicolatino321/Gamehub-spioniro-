/**
 * history.js – Verlauf gespielter Hände (lokal in localStorage).
 *
 * Speichert pro Hand:
 *   { game, ts, betCents, payoutCents, deltaCents, balanceAfter, result }
 *
 *   game         "blackjack" / später "roulette" / "poker"
 *   ts           Timestamp (ms)
 *   betCents     Einsatz in Cent
 *   payoutCents  Auszahlung in Cent (inkl. Einsatz)
 *   deltaCents   Netto-Veränderung der Balance (payout - bet, negativ bei Loss)
 *   balanceAfter Balance NACH der Hand (in Cent)
 *   result       'win' | 'bj' | 'push' | 'lose' | 'bust'
 *
 * Aufbewahrt die letzten MAX_ENTRIES Hände. Wird bei resetRun / cashOut
 * vom aufrufenden Code gecleared (siehe sub-hub / blackjack-Code).
 */

window.CasinoHistory = (function () {
  'use strict';

  const STORAGE_KEY = 'casinoHistoryV1';
  const MAX_ENTRIES = 100;

  const listeners = new Set();
  let cached = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr
        .filter(e => e && typeof e.deltaCents === 'number')
        .slice(-MAX_ENTRIES);
    } catch (_) { return []; }
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cached || [])); } catch (_) { /* noop */ }
  }

  function emit() {
    const view = list();
    for (const fn of listeners) {
      try { fn(view); } catch (_) { /* noop */ }
    }
  }

  /** Aktuelle Liste (chronologisch, älteste zuerst). */
  function list() {
    if (cached === null) cached = load();
    return cached.slice();
  }

  /** Aktuelle Liste, neueste zuerst. */
  function recent(n) {
    const arr = list();
    return arr.slice(-Math.max(1, n | 0 || 50)).reverse();
  }

  /** Eintrag hinzufügen. */
  function record(entry) {
    if (cached === null) cached = load();
    const e = {
      game:         String(entry.game || 'blackjack'),
      ts:           Date.now(),
      betCents:     Math.floor(entry.betCents || 0),
      payoutCents:  Math.floor(entry.payoutCents || 0),
      deltaCents:   Math.floor(entry.deltaCents || 0),
      balanceAfter: Math.floor(entry.balanceAfter || 0),
      result:       String(entry.result || 'lose'),
    };
    cached.push(e);
    if (cached.length > MAX_ENTRIES) cached.splice(0, cached.length - MAX_ENTRIES);
    save();
    emit();
  }

  function clear() {
    cached = [];
    save();
    emit();
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /** Aggregat-Statistik: total wins/losses, total wagered, net. */
  function summary() {
    const arr = list();
    let wagered = 0, won = 0, lost = 0, net = 0, hands = arr.length;
    let wins = 0, losses = 0, pushes = 0, bjs = 0;
    for (const e of arr) {
      wagered += e.betCents;
      net     += e.deltaCents;
      if (e.deltaCents > 0) won  += e.deltaCents;
      if (e.deltaCents < 0) lost += -e.deltaCents;
      if (e.result === 'win')  wins++;
      if (e.result === 'bj')   { wins++; bjs++; }
      if (e.result === 'lose' || e.result === 'bust') losses++;
      if (e.result === 'push') pushes++;
    }
    return { hands, wagered, won, lost, net, wins, losses, pushes, bjs };
  }

  /** Balance-Verlauf für Sparkline: Array aus balanceAfter-Werten. */
  function balanceSeries() {
    return list().map(e => e.balanceAfter);
  }

  /** Mapping Spiel-Key → Icon und Label (für UI-Anzeige). */
  const GAME_META = {
    blackjack:    { icon: '🂡', label: 'Blackjack' },
    roulette:     { icon: '🎡', label: 'Roulette' },
    poker:        { icon: '♠',  label: 'Poker' },
    plinko:       { icon: '⚪', label: 'Plinko' },
    mines:        { icon: '💣', label: 'Mines' },
    crash:        { icon: '🚀', label: 'Crash' },
    tower:        { icon: '🏯', label: 'Tower' },
    chicken:      { icon: '🐔', label: 'Chicken Cross' },
    horses:       { icon: '🐎', label: 'Pferdewette' },
    overunder:    { icon: '🎯', label: 'Over-Under' },
    craps:        { icon: '🎲', label: 'Craps' },
  };
  function meta(game) {
    return GAME_META[String(game || '').toLowerCase()] || { icon: '🎲', label: String(game || '?') };
  }

  return { list, recent, record, clear, subscribe, summary, balanceSeries, meta };
})();
