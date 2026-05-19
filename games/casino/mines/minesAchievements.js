/**
 * minesAchievements.js – Persistente Stats + Achievement-Tracking für Mines.
 *
 * Speichert nur Spiel-Statistiken pro Spieler-Browser (localStorage).
 * Cashout-Stand für Leaderboard läuft separat über Bank/Leaderboard – hier
 * geht's nur um "Career-Stats" für die Casino-Erfahrung.
 *
 * Stats (kumulativ über alle Runs):
 *   totalRounds       gespielte Runden (Cashout oder Bust)
 *   cashouts          Anzahl Cashouts
 *   mineHits          Anzahl Verluste durch Mine
 *   biggestWinCents   größter Cashout-Gewinn (Netto)
 *   maxMultiplier     größter erreichter Multiplier
 *   maxSafeStreak     meiste sicheren Klicks in einer Runde
 *   maxMinesWon       höchste Minenanzahl in einer gewonnenen Runde
 *
 * Achievements werden bei jedem Round-End ausgewertet.
 *
 * Exposed via window.MinesAchievements.
 */

window.MinesAchievements = (function () {
  'use strict';

  const STORAGE_KEY = 'minesStatsV1';

  const ACHIEVEMENTS = [
    { id: 'first_round',   icon: '🎮', label: 'Erste Runde',       desc: 'Spiele deine erste Mines-Runde.',
      check: s => s.totalRounds >= 1 },
    { id: 'first_cashout', icon: '💸', label: 'Erstes Cashout',     desc: 'Casse den ersten Gewinn aus.',
      check: s => s.cashouts >= 1 },
    { id: 'safe_5',        icon: '🍀', label: '5 sichere Felder',   desc: 'Decke 5 sichere Felder in einer Runde auf.',
      check: s => s.maxSafeStreak >= 5 },
    { id: 'safe_10',       icon: '🔥', label: '10 sichere Felder',  desc: 'Decke 10 sichere Felder in einer Runde auf.',
      check: s => s.maxSafeStreak >= 10 },
    { id: 'mult_10',       icon: '⭐', label: '10× Multiplier',     desc: 'Erreiche einen Multiplier von mindestens 10.',
      check: s => s.maxMultiplier >= 10 },
    { id: 'mult_100',      icon: '💎', label: '100× Multiplier',    desc: 'Erreiche einen Multiplier von 100 oder mehr.',
      check: s => s.maxMultiplier >= 100 },
    { id: 'risk_taker',    icon: '😎', label: 'Riskanter Gewinn',   desc: 'Gewinne eine Runde mit 10+ Minen.',
      check: s => s.maxMinesWon >= 10 },
    { id: 'veteran',       icon: '🏆', label: '100 Runden',         desc: 'Spiele 100 Mines-Runden.',
      check: s => s.totalRounds >= 100 },
  ];

  function defaultStats() {
    return {
      totalRounds: 0,
      cashouts: 0,
      mineHits: 0,
      biggestWinCents: 0,
      maxMultiplier: 0,
      maxSafeStreak: 0,
      maxMinesWon: 0,
      unlocked: [],  // Array von Achievement-IDs
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultStats();
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return defaultStats();
      const def = defaultStats();
      // Merge defensiv (neue Felder kommen sauber rein)
      for (const k of Object.keys(def)) {
        if (k === 'unlocked') o[k] = Array.isArray(o[k]) ? o[k] : [];
        else if (typeof o[k] !== 'number') o[k] = def[k];
      }
      return o;
    } catch (_) { return defaultStats(); }
  }
  function save(stats) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stats)); } catch (_) { /* noop */ }
  }

  let cached = null;
  function get() {
    if (cached === null) cached = load();
    return cached;
  }

  /**
   * recordRound – Stats nach einem Round-End aktualisieren.
   *   outcome: { type:'cashout'|'mine'|'maxedOut',
   *              safeReveals, multiplier, deltaCents, mines }
   * Liefert Array NEU freigeschalteter Achievements.
   */
  function recordRound(outcome) {
    const s = get();
    s.totalRounds++;
    if (outcome.safeReveals > s.maxSafeStreak) s.maxSafeStreak = outcome.safeReveals;
    if (outcome.multiplier > s.maxMultiplier) s.maxMultiplier = outcome.multiplier;
    if (outcome.type === 'cashout' || outcome.type === 'maxedOut') {
      s.cashouts++;
      if (outcome.deltaCents > s.biggestWinCents) s.biggestWinCents = outcome.deltaCents;
      if (outcome.mines > s.maxMinesWon) s.maxMinesWon = outcome.mines;
    } else if (outcome.type === 'mine') {
      s.mineHits++;
    }

    // Achievements prüfen
    const newlyUnlocked = [];
    for (const a of ACHIEVEMENTS) {
      if (s.unlocked.indexOf(a.id) === -1 && a.check(s)) {
        s.unlocked.push(a.id);
        newlyUnlocked.push(a);
      }
    }
    save(s);
    return newlyUnlocked;
  }

  function winRate() {
    const s = get();
    if (s.totalRounds === 0) return 0;
    return s.cashouts / s.totalRounds;
  }

  function resetAll() {
    cached = defaultStats();
    save(cached);
  }

  return {
    ACHIEVEMENTS,
    get,
    recordRound,
    winRate,
    resetAll,
  };
})();
