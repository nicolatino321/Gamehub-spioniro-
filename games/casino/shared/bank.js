/**
 * bank.js – Casino-Wallet mit Anti-Cheat-Signatur und Run-Lifecycle.
 *
 * VERANTWORTUNGEN
 *   • Persistenter Kontostand (localStorage) in Cent (integer).
 *   • Run-Lifecycle: startRun() → mehrere Spielrunden → cashOut() → Leaderboard.
 *   • Anti-Cheat: HMAC-artige Signatur über (balance + runId + nonce + secret).
 *     Manipuliert jemand localStorage manuell, schlägt die Signatur fehl und
 *     der Run wird verworfen (Reset auf Startgeld).
 *   • Bet-Lock: gesetztes Geld wird in lockedBet "reserviert" bis settle().
 *
 * NICHT: Echtgeld, Server-Synchronisation. Anti-Cheat ist client-only und
 * verhindert nur naive localStorage-Edits – nicht aber Debugger-Angriffe.
 * Serverseitig fängt der DB-Check-Constraint trotzdem absurde Werte ab.
 */

window.CasinoBank = (function () {
  'use strict';

  const STARTING_BALANCE_CENTS = 100_000;            // 1.000,00 €
  // Praktisch unendlich: Number.MAX_SAFE_INTEGER liegt bei 9.007.199.254.740.991.
  // Wir setzen es auf 10^15 Cent (= 10 Billionen €), was weit unter MAX_SAFE_INTEGER
  // liegt und alle realistischen Spielstände abdeckt OHNE Float-Präzisionsrisiken.
  // Ab diesem Wert würden Multiplikationen (z.B. 2× bei Win) gefährlich nah an
  // die Float-Grenze kommen. So bleibt die Mathematik exakt (Integer-Domain).
  const MAX_BALANCE_CENTS      = 1_000_000_000_000_000; // 10^15 Cent ≈ 10 Bio. €
  // Pleite-Schwelle: unter 1 € (= 100 Cent) gilt der Spieler als pleite.
  // Damit hängt niemand mehr mit ein paar Mini-Cents fest, die für keinen
  // Mindesteinsatz reichen. Wird zentral genutzt – Game-Code prüft via
  // Bank.isBankrupt(snapshot) oder snapshot.busted.
  const BANKRUPT_THRESHOLD_CENTS = 100;
  const STORAGE_KEY            = 'casinoRunV1';
  const SECRET                 = 'spioniro-casino-v1-sig';

  /**
   * isBankrupt – einheitliche Pleite-Definition für alle Casino-Spiele.
   * Pleite, sobald sowohl Balance < 1 € als auch keine Wette mehr offen ist.
   */
  function isBankrupt(snap) {
    if (!snap) snap = state ? getView() : null;
    if (!snap) return false;
    return snap.balance < BANKRUPT_THRESHOLD_CENTS && snap.lockedBet <= 0;
  }

  // ── Hash (FNV-1a 64-bit, in zwei 32-bit-Hälften) ──────────────────────────
  // Kein Krypto – nur eine Hürde gegen "balance: 999999" im DevTools-Edit.
  function hash(str) {
    let h1 = 0x811c9dc5 >>> 0, h2 = 0x9e3779b9 >>> 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    }
    return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0'));
  }

  function sign(state) {
    return hash(`${state.runId}|${state.balance}|${state.lockedBet}|${state.nonce}|${SECRET}`);
  }

  // ── State ─────────────────────────────────────────────────────────────────
  let state = null;
  const listeners = new Set();

  function emit() {
    for (const fn of listeners) {
      try { fn(getView()); } catch (_) { /* noop */ }
    }
  }

  function getView() {
    return {
      runId:     state.runId,
      balance:   state.balance,
      lockedBet: state.lockedBet,
      available: state.balance - state.lockedBet,
      // Pleite, sobald < 1 € verfügbar und keine offene Wette mehr (siehe
      // BANKRUPT_THRESHOLD_CENTS). Damit kein Hängenbleiben mit Restcents.
      busted:    state.balance < BANKRUPT_THRESHOLD_CENTS && state.lockedBet <= 0,
      // freshFromBust = true bedeutet: gerade automatisch nach Pleite resetted,
      // alte Historie soll noch sichtbar bleiben bis zum ersten neuen Einsatz.
      freshFromBust: !!state.freshFromBust,
    };
  }

  function freshState() {
    return {
      runId: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      balance: STARTING_BALANCE_CENTS,
      lockedBet: 0,
      nonce: Math.floor(Math.random() * 0xffffffff),
      freshFromBust: false,
      ver: 1,
    };
  }

  function load() {
    let raw;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (_) { raw = null; }
    if (!raw) return freshState();
    try {
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return freshState();
      if (obj.ver !== 1) return freshState();
      if (typeof obj.balance !== 'number' || obj.balance < 0 || obj.balance > MAX_BALANCE_CENTS) return freshState();
      if (typeof obj.lockedBet !== 'number' || obj.lockedBet < 0 || obj.lockedBet > obj.balance) return freshState();
      if (typeof obj.runId !== 'string' || obj.runId.length < 4) return freshState();
      if (typeof obj.sig !== 'string') return freshState();
      const expected = sign(obj);
      if (expected !== obj.sig) {
        console.warn('[Bank] Signature mismatch – resetting run');
        return freshState();
      }
      return {
        runId: obj.runId,
        balance: obj.balance,
        lockedBet: obj.lockedBet,
        nonce: obj.nonce,
        freshFromBust: !!obj.freshFromBust,
        ver: 1,
      };
    } catch (_) {
      return freshState();
    }
  }

  function save() {
    const payload = { ...state, sig: sign(state) };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); } catch (_) { /* noop */ }
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /** Initialisiert die Bank. Idempotent. */
  function init() {
    if (state) return getView();
    state = load();
    save();   // sichert sofortige Signatur falls fresh
    return getView();
  }

  /** Aktueller Stand als unveränderliches View-Objekt. */
  function snapshot() {
    if (!state) init();
    return getView();
  }

  /** Listener auf jede Bank-Änderung. Liefert Unsubscribe-Fn. */
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /**
   * lockBet – reserviert einen Betrag (Cent) für die laufende Spielrunde.
   * Liefert true bei Erfolg, false wenn nicht genug verfügbar.
   */
  function lockBet(cents) {
    if (!state) init();
    cents = Math.floor(Math.max(0, cents));
    if (cents <= 0) return false;
    if (state.balance - state.lockedBet < cents) return false;
    state.lockedBet += cents;
    // Erster echter Einsatz nach Auto-Recovery → Flag zurücksetzen.
    // Der Caller verwirft danach die alte Historie (lokal in game.js).
    if (state.freshFromBust) state.freshFromBust = false;
    state.nonce = (state.nonce + 1) >>> 0;
    save();
    emit();
    return true;
  }

  /**
   * unlockBet – gibt einen reservierten Betrag wieder frei OHNE Auswirkung
   * auf die Balance (z.B. wenn Spieler eine Wette zurückzieht).
   */
  function unlockBet(cents) {
    if (!state) init();
    cents = Math.floor(Math.max(0, cents));
    if (cents <= 0) return;
    state.lockedBet = Math.max(0, state.lockedBet - cents);
    state.nonce = (state.nonce + 1) >>> 0;
    save();
    emit();
  }

  /**
   * unlockAll – setzt lockedBet auf 0 ohne die Balance zu verändern.
   * Wird vom Spiel beim Start aufgerufen, wenn ein vorheriger Run
   * abgebrochen wurde (z.B. Browser geschlossen mid-game). So bleibt
   * kein "Phantom-Bet" hängen, der dem Spieler einen Teil des Guthabens
   * blockiert.
   */
  function unlockAll() {
    if (!state) init();
    if (state.lockedBet === 0) return false;
    state.lockedBet = 0;
    state.nonce = (state.nonce + 1) >>> 0;
    save();
    emit();
    return true;
  }

  /**
   * settle – Ergebnis einer Wette verbuchen.
   *   betCents   Einsatz, der vorher per lockBet reserviert wurde.
   *   payoutCents  Rückzahlung (z.B. 2× bei Gewinn, 0 bei Verlust, 2.5× bei BJ).
   *
   * payout > bet  = Nettogewinn; payout == bet = Push; payout < bet = Verlust.
   */
  function settle(betCents, payoutCents) {
    if (!state) init();
    betCents     = Math.floor(Math.max(0, betCents));
    payoutCents  = Math.floor(Math.max(0, payoutCents));
    state.lockedBet = Math.max(0, state.lockedBet - betCents);
    // Effektive Balance-Änderung = payout - bet (bet war im balance enthalten,
    // wurde aber nicht abgezogen sondern nur "locked"). Wir ziehen jetzt den
    // Einsatz tatsächlich ab und schreiben den Payout gut.
    state.balance = Math.max(0, Math.min(MAX_BALANCE_CENTS, state.balance - betCents + payoutCents));
    state.nonce = (state.nonce + 1) >>> 0;
    save();
    emit();
  }

  /**
   * adjustBet – ändert den reservierten Betrag (z.B. Double Down +X).
   * Negative Werte geben frei (siehe unlockBet).
   */
  function adjustBet(deltaCents) {
    deltaCents = Math.floor(deltaCents || 0);
    if (deltaCents > 0) return lockBet(deltaCents);
    if (deltaCents < 0) { unlockBet(-deltaCents); return true; }
    return true;
  }

  /** Setzt einen frischen Run (neues Startgeld, neue runId). */
  function resetRun() {
    state = freshState();
    save();
    emit();
    return getView();
  }

  /**
   * softReset – wie resetRun, aber markiert den neuen Stand als "freshFromBust".
   * Wird vom Caller automatisch beim Page-Load aufgerufen, wenn die Balance 0
   * ist (Auto-Recovery nach Pleite). Die alte Historie wird NICHT gelöscht –
   * erst der erste neue Einsatz triggert das Hist.clear() im Game-Code.
   */
  function softReset() {
    if (!state) init();
    state = freshState();
    state.freshFromBust = true;
    save();
    emit();
    return getView();
  }

  /**
   * cashOut – beendet den aktuellen Run und liefert die finale Balance.
   * Setzt anschließend den Run auf Startbedingungen zurück, damit die
   * nächste Session frisch beginnt. Liefert {name, balance, runId} zurück
   * (Caller verarbeitet Leaderboard-Submit).
   */
  function cashOut() {
    if (!state) init();
    // Falls (durch Race oder Bug) noch Locks offen sind, lösen wir sie still
    // auf statt zu crashen – die UI verhindert Cashout während aktiver Hand
    // bereits, aber wir wollen sicher sein dass der Run sauber endet.
    if (state.lockedBet > 0) state.lockedBet = 0;
    const result = { runId: state.runId, balance: state.balance };
    state = freshState();
    save();
    emit();
    return result;
  }

  /** Formatiert Cent als Euro-String, z.B. 1234500 → "12.345,00 €". */
  function fmt(cents) {
    cents = Math.floor(cents || 0);
    const neg = cents < 0;
    const abs = Math.abs(cents);
    const eu  = Math.floor(abs / 100);
    const ct  = abs % 100;
    const euStr = eu.toLocaleString('de-DE');
    return (neg ? '-' : '') + euStr + ',' + String(ct).padStart(2, '0') + ' €';
  }

  /** Formatiert Cent als kompakter String ohne Cent-Anteil (für HUDs). */
  function fmtShort(cents) {
    cents = Math.floor(cents || 0);
    const eu = Math.floor(Math.abs(cents) / 100);
    return (cents < 0 ? '-' : '') + eu.toLocaleString('de-DE') + ' €';
  }

  /** Wie fmtShort, aber ohne €-Zeichen (für HUD-Ball). */
  function fmtNum(cents) {
    cents = Math.floor(cents || 0);
    const eu = Math.floor(Math.abs(cents) / 100);
    return (cents < 0 ? '-' : '') + eu.toLocaleString('de-DE');
  }

  return {
    init, snapshot, subscribe,
    lockBet, unlockBet, unlockAll, adjustBet, settle,
    resetRun, softReset, cashOut,
    fmt, fmtShort, fmtNum, isBankrupt,
    STARTING_BALANCE_CENTS, MAX_BALANCE_CENTS, BANKRUPT_THRESHOLD_CENTS,
  };
})();
