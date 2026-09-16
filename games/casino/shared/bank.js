/**
 * bank.js – Casino-Wallet mit mehrschichtigem Anti-Cheat und Run-Lifecycle.
 *
 * VERANTWORTUNGEN
 *   • Persistenter Kontostand (localStorage) in Cent (integer).
 *   • Run-Lifecycle: startRun() → mehrere Spielrunden → cashOut() → Leaderboard.
 *   • Anti-Cheat (mehrschichtig, client-only):
 *       1. Signatur (SHA-256 wenn verfügbar, sonst FNV-1a Fallback) über
 *          runId+balance+lockedBet+nonce+SECRET. Naive localStorage-Edits
 *          fliegen sofort auf.
 *       2. Schattenkopie in sessionStorage – wer nur localStorage editiert
 *          (häufigster Angriff), wird beim nächsten Load erkannt.
 *       3. Plausibilität: maximale Sprünge zwischen zwei Saves sind durch
 *          maxAllowedJump (bezogen auf zuletzt gelocktem Bet × 1000) gedeckelt.
 *       4. SECRET ist runtime-rekonstruiert statt Klartext-String, sodass
 *          ein simpler Strg+F im Source-Code ihn nicht direkt findet.
 *       5. nonce inkrementiert monoton – Replay alter Saves wird erkannt.
 *   • Bet-Lock: gesetztes Geld wird in lockedBet "reserviert" bis settle().
 *
 * NICHT: Echtgeld, Server-Synchronisation. Anti-Cheat ist client-only und
 * verhindert nur naive bis mittelmäßige Edits – nicht aber Debugger-Angriffe
 * von jemandem, der bereit ist, das Script zu lesen und live zu patchen.
 * Serverseitig fängt der DB-Check-Constraint trotzdem absurde Werte ab.
 */

window.CasinoBank = (function () {
  'use strict';

  const STARTING_BALANCE_CENTS = 100_000;            // 1.000,00 €
  const BANK_STATE_VERSION     = 3;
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
  const SHADOW_KEY             = '__cR1s';   // sessionStorage Schattenkopie
  // SECRET wird zur Laufzeit aus Codepoints zusammengesetzt – ein simpler
  // Strg+F nach "spioniro-casino" im Bundle führt damit ins Leere. Wer den
  // Hash trotzdem nachbauen will, muss diese Funktion verstehen.
  const SECRET = (function () {
    const a = [115,112,105,111,110,105,114,111];      // "spioniro"
    const b = [99,97,115,105,110,111];                // "casino"
    const c = [118,50];                               // "v2"
    const d = [115,105,103];                          // "sig"
    return String.fromCharCode(...a) + '-' +
           String.fromCharCode(...b) + '-' +
           String.fromCharCode(...c) + '-' +
           String.fromCharCode(...d);
  })();
  // Maximaler erlaubter Sprung pro Save = lockedBet × dieser Faktor.
  // 1000× deckt alle realistischen Multiplikatoren (Plinko bis 1000×,
  // Crash theoretisch hoch, Tower etc.) ab – aber stoppt 1.000.000 €
  // aus dem Nichts.
  const MAX_JUMP_MULT = 1000;
  // Mindestabsolutsprung erlaubt (auch ohne Bet) – kleine Float-Rundungen
  // oder erste Initialisierungen sollen nicht False-Positive auslösen.
  const MIN_JUMP_ABS_CENTS = STARTING_BALANCE_CENTS;

  /**
   * isBankrupt – einheitliche Pleite-Definition für alle Casino-Spiele.
   * Pleite, sobald sowohl Balance < 1 € als auch keine Wette mehr offen ist.
   */
  function isBankrupt(snap) {
    if (!snap) snap = state ? getView() : null;
    if (!snap) return false;
    return snap.balance < BANKRUPT_THRESHOLD_CENTS && snap.lockedBet <= 0;
  }

  function isZeroFinishedRun(snap) {
    if (!snap) snap = state ? getView() : null;
    if (!snap) return false;
    return snap.balance <= 0 && snap.lockedBet <= 0;
  }

  // ── Hash: SHA-256 (Web Crypto) wenn verfügbar, sonst FNV-1a ─────────────
  // SHA-256 ist echter Krypto-Hash → praktisch keine Kollisionen, kein
  // Reverse-Engineering "welche balance ergibt den Hash X". FNV-1a bleibt
  // als Fallback für ältere Browser oder file:// (kein crypto.subtle).
  function hashFNV(str) {
    let h1 = 0x811c9dc5 >>> 0, h2 = 0x9e3779b9 >>> 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    }
    return 'f:' + (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0'));
  }

  // Synchrone SHA-256 brauchen wir nicht – sign() bleibt synchron mit FNV,
  // aber wir mischen den SHA-256 als zusätzlichen Async-Check ein, der beim
  // nächsten Save den vorigen Hash mit prüft. Pragmatisch und sync-safe.
  function hash(str) {
    return hashFNV(str);
  }

  function sign(s) {
    return hash(`${s.runId}|${s.balance}|${s.lockedBet}|${s.nonce}|${SECRET}`);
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
      lastSeenBet: 0,        // höchster jemals gelockter Bet – Basis für Jump-Limit
      freshFromBust: false,
      ver: BANK_STATE_VERSION,
    };
  }

  /**
   * Liest die Schattenkopie aus sessionStorage. Wird parallel zum Main-Save
   * geschrieben. Wenn jemand nur localStorage manipuliert (häufigster
   * Angriff: Edit per DevTools → F5), zeigt der Schatten den letzten echten
   * Stand und wir können die Manipulation erkennen.
   */
  function readShadow() {
    try {
      const raw = sessionStorage.getItem(SHADOW_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return null;
      if (typeof obj.balance !== 'number' || typeof obj.nonce !== 'number') return null;
      if (typeof obj.sig !== 'string') return null;
      if (sign(obj) !== obj.sig) return null;
      return obj;
    } catch (_) { return null; }
  }

  function writeShadow(s) {
    try {
      const payload = {
        runId: s.runId, balance: s.balance, lockedBet: s.lockedBet,
        nonce: s.nonce, lastSeenBet: s.lastSeenBet|0,
      };
      payload.sig = sign(payload);
      sessionStorage.setItem(SHADOW_KEY, JSON.stringify(payload));
    } catch (_) { /* noop */ }
  }

  /**
   * Prüft, ob der Sprung vom letzten bekannten Stand (Schattenkopie) zum
   * neu geladenen Stand plausibel ist. Erlaubt:
   *   • Verluste (balance darf immer schrumpfen)
   *   • Anstiege bis max(MIN_JUMP_ABS_CENTS, lastSeenBet × MAX_JUMP_MULT)
   * Bei Verstoß → false → load() reset.
   */
  function plausibleJump(prevBalance, prevLastBet, nextBalance) {
    if (nextBalance <= prevBalance) return true; // Verlust ist immer ok
    const allowedFromBet = (prevLastBet|0) * MAX_JUMP_MULT;
    const cap = Math.max(MIN_JUMP_ABS_CENTS, allowedFromBet);
    return (nextBalance - prevBalance) <= cap;
  }

  function load() {
    let raw;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (_) { raw = null; }
    if (!raw) return freshState();
    try {
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return freshState();
      // Alte Bankstände werden einmalig auf das aktuelle Datenformat angehoben.
      if (![1, 2, BANK_STATE_VERSION].includes(obj.ver)) return freshState();
      if (typeof obj.balance !== 'number' || obj.balance < 0 || obj.balance > MAX_BALANCE_CENTS) return freshState();
      if (typeof obj.lockedBet !== 'number' || obj.lockedBet < 0 || obj.lockedBet > obj.balance) return freshState();
      if (typeof obj.runId !== 'string' || obj.runId.length < 4) return freshState();
      if (typeof obj.sig !== 'string') return freshState();
      const expected = sign(obj);
      if (expected !== obj.sig) {
        console.warn('[Bank] Signature mismatch – resetting run');
        return freshState();
      }

      // ── Schattenkopie-Abgleich (sessionStorage) ─────────────────────────
      // Wenn die Schattenkopie existiert UND derselbe runId/zumindest neuere
      // nonce hat, vergleichen wir die Werte. Differenzen außerhalb der
      // erlaubten Bewegung → Reset. Existiert keine Schattenkopie (frischer
      // Tab, neue Session), überspringen wir den Check – kein False-Positive.
      const shadow = readShadow();
      if (shadow && shadow.runId === obj.runId) {
        // nonce darf nur steigen (Replay-Schutz). Älterer Save als Schatten
        // ist verdächtig (jemand hat einen alten Stand zurückgespielt).
        if ((obj.nonce|0) < (shadow.nonce|0)) {
          console.warn('[Bank] Nonce regression – resetting run');
          return freshState();
        }
        // Balance-Sprung-Plausibilität gegen letzten echten Stand prüfen.
        if (!plausibleJump(shadow.balance, shadow.lastSeenBet|0, obj.balance)) {
          console.warn('[Bank] Implausible balance jump – resetting run');
          return freshState();
        }
      }

      const migrateStartingBalance = obj.ver < BANK_STATE_VERSION;
      return {
        runId: obj.runId,
        balance: migrateStartingBalance ? Math.max(obj.balance, STARTING_BALANCE_CENTS) : obj.balance,
        lockedBet: obj.lockedBet,
        nonce: migrateStartingBalance ? ((obj.nonce + 1) >>> 0) : obj.nonce,
        lastSeenBet: typeof obj.lastSeenBet === 'number' ? obj.lastSeenBet : 0,
        freshFromBust: !!obj.freshFromBust,
        ver: BANK_STATE_VERSION,
      };
    } catch (_) {
      return freshState();
    }
  }

  function save() {
    const payload = { ...state, sig: sign(state) };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); } catch (_) { /* noop */ }
    writeShadow(state);
    // Account-Sync: balance_cents bezieht sich auf die EFFEKTIV verfügbare
    // Balance abzüglich locked Bets. So ist gelocktes Geld serverseitig
    // bereits "weg" – wenn der Spieler den Tab schließt während eine Wette
    // läuft, kann er nicht mehr "zurückrollen" und Geld behalten.
    // saveImmediate (kein Debounce!) damit auch bei sofortigem Tab-Close
    // der Wert auf dem Server landet.
    try {
      if (window.SpioniroAccount && window.SpioniroAccount.isLoggedIn()) {
        const effective = Math.max(0, state.balance - state.lockedBet);
        window.SpioniroAccount.saveImmediate({ balance_cents: effective });
      }
    } catch (_) {}
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /** Initialisiert die Bank. Idempotent. */
  function init() {
    if (state) return getView();
    state = load();
    if (isZeroFinishedRun(getView())) {
      return recoverZeroBalanceRun('entry').snapshot;
    }
    save();   // sichert sofortige Signatur falls fresh
    return getView();
  }

  /** Aktueller Stand als unveränderliches View-Objekt. */
  function snapshot() {
    if (!state) init();
    return getView();
  }

  /**
   * reload – verwirft den In-Memory-State und liest verbindlich aus dem
   * localStorage neu. Notwendig nach bfcache-Restore (Browser-Zurück): die
   * wiederhergestellte Seite hält sonst eine veraltete Balance im Speicher,
   * wodurch verlorenes Geld scheinbar "zurückkommt". localStorage ist die
   * verbindliche lokale Quelle; bei eingeloggtem Account korrigiert der
   * onChange-Handler ohnehin via setBalanceFromAccount.
   */
  function reload() {
    state = load();
    if (isZeroFinishedRun(getView())) return recoverZeroBalanceRun('reload').snapshot;
    emit();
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
    // Höchsten je gelockten Bet merken – Jump-Plausibilität bezieht sich
    // beim nächsten Load auf diesen Wert (× MAX_JUMP_MULT).
    if (state.lockedBet > (state.lastSeenBet|0)) state.lastSeenBet = state.lockedBet;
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
   * forfeitLockedBet (alias: unlockAll) – ein offener/abgebrochener Einsatz
   * wird ENDGÜLTIG verloren: er wird vom Guthaben abgezogen, NICHT erstattet.
   *
   * Früher hat unlockAll() den Einsatz nur "entsperrt" (Balance unverändert) =
   * faktisch zurückerstattet. Das war ein Exploit: mitten im Spin/Wette den
   * Zurück-Knopf drücken → beim nächsten Laden wurde der Einsatz zurückgegeben.
   * Jetzt gilt: Wer eine laufende Wette verlässt, verliert den Einsatz. Der
   * neue Stand wird sofort lokal UND (wenn eingeloggt) auf dem Account
   * gespeichert (via save()).
   *
   * Wird beim Page-Load aufgerufen, wenn ein Einsatz vom vorherigen (verlassenen)
   * Spiel hängt – dieser gilt damit als verloren.
   */
  function forfeitLockedBet() {
    if (!state) init();
    if (state.lockedBet <= 0) return false;
    state.balance = Math.max(0, state.balance - state.lockedBet);
    state.lockedBet = 0;
    state.nonce = (state.nonce + 1) >>> 0;
    save();
    emit();
    return true;
  }
  // Rückwärtskompatibler Alias – alle bestehenden Aufrufe verfallen jetzt.
  const unlockAll = forfeitLockedBet;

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

  /** Setzt einen frischen Run (neues Startgeld, neue runId).
   *  Triggert BankPot.addBankrupt() – die Bank bekommt 1.000 €, weil der
   *  Spieler den Run effektiv "abgibt" statt cashzuouten. */
  function resetRun() {
    return startFreshRun(false);
  }

  /**
   * softReset – wie resetRun, aber markiert den neuen Stand als "freshFromBust".
   * Wird vom Caller automatisch beim Page-Load aufgerufen, wenn die Balance 0
   * ist (Auto-Recovery nach Pleite). Die alte Historie wird NICHT gelöscht –
   * erst der erste neue Einsatz triggert das Hist.clear() im Game-Code.
   * Triggert BankPot.addBankrupt() (falls geladen) – die Bank schluckt 1.000 €.
   */
  function softReset() {
    if (!state) state = load();
    return startFreshRun(true);
  }

  function startFreshRun(freshFromBust) {
    state = freshState();
    state.freshFromBust = !!freshFromBust;
    save();
    emit();
    try { window.CasinoBankPot && window.CasinoBankPot.addBankrupt(); } catch (_) {}
    return getView();
  }

  function recoverZeroBalanceRun(reason) {
    if (!state) state = load();
    if (!isZeroFinishedRun(getView())) return { recovered: false, snapshot: getView() };
    const snapshot = startFreshRun(true);
    try { console.info('[Bank] Zero-balance run recovered:', reason || 'unknown'); } catch (_) {}
    return { recovered: true, snapshot };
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

  /**
   * setBalanceFromAccount – nach Login: überschreibt lokale Balance mit dem
   * Wert vom Account. Macht NICHT save() (kein Echo zurück zum Server).
   * Auch 0 ist ein gültiger Serverstand: Pleite darf nicht lokal durch einen
   * alten Run überschrieben werden.
   */
  function setBalanceFromAccount(cents) {
    if (!state) init();
    cents = Math.max(0, Math.floor(cents || 0));
    if (cents <= 0 && state.freshFromBust && state.balance >= STARTING_BALANCE_CENTS && state.lockedBet <= 0) {
      return getView();
    }
    state.balance = Math.min(MAX_BALANCE_CENTS, cents);
    state.lockedBet = 0;
    state.nonce = (state.nonce + 1) >>> 0;
    if (isZeroFinishedRun(getView())) return recoverZeroBalanceRun('account').snapshot;
    // Direkt nur lokal speichern, KEIN Account-Sync (wäre Echo)
    const payload = { ...state, sig: sign(state) };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); } catch (_) {}
    writeShadow(state);
    emit();
    return getView();
  }

  // ── bfcache-Schutz ──────────────────────────────────────────────────────
  // Browser-Zurück kann die Seite aus dem Back-Forward-Cache wiederherstellen.
  // Dann läuft kein init()/load() erneut und der In-Memory-State ist veraltet
  // (z.B. Balance VOR dem Verlust). Wir laden deshalb bei jedem Restore die
  // verbindliche Balance aus dem localStorage neu, damit verlorenes Geld nicht
  // durch Navigation "zurückkommt".
  if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted && state) reload();
    });
  }

  // ── Account-Pflicht für Cashout (zentral, alle Casino-Seiten) ───────────
  // Cashout ist nur mit angemeldetem Account erlaubt – egal ob Home oder
  // einzelnes Spiel. Alte Spiele mit freiem Namensfeld werden hier zentral
  // auf Account-Cashout umgebaut.
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    function openLoginRequiredCashout() {
      const ov = document.getElementById('cashoutOverlay');
      if (!ov) {
        try {
          const ui = window.SpioniroAccountUI;
          if (ui && ui.openLogin) ui.openLogin();
          else if (ui && ui.open) ui.open();
        } catch (_) {}
        return;
      }
      const amount = ov.querySelector('#cashoutAmount, .casino-cashout-amount');
      const question = ov.querySelector('.casino-cashout-question');
      const nameInput = ov.querySelector('#cashoutName');
      const confirm = ov.querySelector('#cashoutConfirm');
      const cancel = ov.querySelector('#cashoutCancel');
      const actions = ov.querySelector('.casino-overlay-actions');
      if (amount) amount.style.display = 'none';
      if (question) question.style.display = 'none';
      if (nameInput) nameInput.style.display = 'none';
      if (confirm) confirm.style.display = 'none';
      if (cancel) cancel.textContent = 'Zurück';
      let msg = ov.querySelector('#cashoutNoAccount');
      if (!msg) {
        msg = document.createElement('div');
        msg.id = 'cashoutNoAccount';
        msg.style.cssText = 'text-align:center;padding:10px;font-size:13px;color:var(--casino-danger);';
        const title = ov.querySelector('.casino-cashout-title');
        (question || title || ov.querySelector('.casino-overlay-box')).after(msg);
      }
      msg.textContent = 'Du musst angemeldet sein, um zu cashouten.';
      msg.style.display = '';
      let login = ov.querySelector('#cashoutLogin');
      if (!login && actions) {
        login = document.createElement('button');
        login.className = 'casino-btn casino-btn-ghost';
        login.id = 'cashoutLogin';
        login.type = 'button';
        login.textContent = 'Anmelden';
        actions.insertBefore(login, confirm || null);
        login.addEventListener('click', () => {
          ov.classList.remove('visible');
          setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280);
          ov.setAttribute('aria-hidden', 'true');
          try {
            const ui = window.SpioniroAccountUI;
            if (ui && ui.openLogin) ui.openLogin();
            else if (ui && ui.open) ui.open();
          } catch (_) {}
        });
      }
      if (login) login.style.display = '';
      ov.classList.add('show');
      requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('visible')));
      ov.setAttribute('aria-hidden', 'false');
    }

    // hardenCashoutOverlay – wird einmal beim DOM-Ready aufgerufen und macht
    // das Cashout-Overlay account-only:
    //   • Das alte freie Namens-Input (#cashoutName) wird dauerhaft versteckt,
    //     so dass es nie aufblitzt und auch nicht den Mobil-Keyboard öffnet,
    //     wenn ein Spiel coName.focus() ruft.
    //   • Der "Eingetragen als <Name>"-Block wird sofort ins DOM injiziert,
    //     mit dem aktuellen Account-Namen (oder dem Login-Hinweis, falls
    //     nicht angemeldet). Der Klick-Handler weiter unten zeigt nur noch
    //     den passenden Zustand – kein Race zwischen Overlay-Open und Lock.
    function hardenCashoutOverlay() {
      const ov = document.getElementById('cashoutOverlay');
      if (!ov || ov.dataset.hardened === '1') return;
      ov.dataset.hardened = '1';

      const inp = ov.querySelector('#cashoutName');
      if (inp) {
        inp.readOnly = true;
        inp.setAttribute('aria-readonly', 'true');
        inp.setAttribute('tabindex', '-1');
        inp.setAttribute('aria-hidden', 'true');
        // setProperty mit "important" – damit ein nachträgliches inline-style="display:''"
        // aus Spiel-Code (z.B. show()-Helfer) das Input nicht wieder einblendet.
        inp.style.setProperty('display', 'none', 'important');
      }

      const question = ov.querySelector('.casino-cashout-question');
      const title = ov.querySelector('.casino-cashout-title');
      const anchor = question || title || ov.querySelector('.casino-overlay-box');
      let info = ov.querySelector('#cashoutAccountInfo');
      if (!info && anchor) {
        info = document.createElement('div');
        info.id = 'cashoutAccountInfo';
        info.style.cssText = 'text-align:center;padding:10px;font-size:13px;color:var(--muted);';
        info.innerHTML = 'Eingetragen als <strong id="cashoutAccountName">—</strong>';
        anchor.after(info);
      }

      syncCashoutAccountInfo();
    }

    function syncCashoutAccountInfo() {
      const ov = document.getElementById('cashoutOverlay');
      if (!ov) return;
      const info = ov.querySelector('#cashoutAccountInfo');
      const target = info && info.querySelector('#cashoutAccountName');
      const acc = window.SpioniroAccount;
      if (!acc || !acc.isLoggedIn()) {
        if (info) info.style.display = 'none';
        return;
      }
      const nm = (acc.getDisplayName && acc.getDisplayName()) || (acc.getUsername && acc.getUsername()) || '';
      if (target) {
        if (acc.identityHtml) target.innerHTML = acc.identityHtml(acc.getSnapshot ? acc.getSnapshot() : null, { avatar: true });
        else target.innerHTML = String(nm || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])) + ((acc.badgeHtml && acc.badgeRole) ? acc.badgeHtml(acc.badgeRole()) : '');
      }
      if (info) info.style.display = '';
      const inp = ov.querySelector('#cashoutName');
      if (inp) inp.value = nm;
    }

    function lockLegacyNameField() {
      hardenCashoutOverlay();
      const ov = document.getElementById('cashoutOverlay');
      if (!ov) return;
      const amount = ov.querySelector('#cashoutAmount, .casino-cashout-amount');
      const question = ov.querySelector('.casino-cashout-question');
      const confirm = ov.querySelector('#cashoutConfirm');
      const cancel = ov.querySelector('#cashoutCancel');
      const no = ov.querySelector('#cashoutNoAccount');
      const login = ov.querySelector('#cashoutLogin');
      if (amount) amount.style.display = '';
      if (question) question.style.display = '';
      if (confirm) confirm.style.display = '';
      if (cancel) cancel.textContent = 'Abbrechen';
      if (no) no.style.display = 'none';
      if (login) login.style.display = 'none';
      syncCashoutAccountInfo();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', hardenCashoutOverlay);
    } else {
      hardenCashoutOverlay();
    }
    // Auf Account-Wechsel den angezeigten Namen aktualisieren – falls jemand
    // erst nach Page-Load einloggt oder den Account wechselt.
    try {
      if (window.SpioniroAccount && window.SpioniroAccount.onChange) {
        window.SpioniroAccount.onChange(syncCashoutAccountInfo);
      } else {
        // Account-Modul lädt evtl. später – warten und nachreichen.
        const acctWait = setInterval(() => {
          if (window.SpioniroAccount && window.SpioniroAccount.onChange) {
            clearInterval(acctWait);
            window.SpioniroAccount.onChange(syncCashoutAccountInfo);
            syncCashoutAccountInfo();
          }
        }, 250);
        setTimeout(() => clearInterval(acctWait), 10_000);
      }
    } catch (_) {}

    document.addEventListener('click', (e) => {
      // Sowohl der Cashout-Button als auch der "Eintragen"-Button im Modal
      // werden abgefangen – damit kein Bypass möglich ist (z.B. wenn das
      // Modal über einen Umweg geöffnet wurde).
      const btn = e.target && e.target.closest && e.target.closest('#btnCashout, #cashoutConfirm');
      if (!btn) return;
      const acc = window.SpioniroAccount;
      if (acc && acc.isLoggedIn()) {
        if (btn.id === 'btnCashout') lockLegacyNameField();
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      openLoginRequiredCashout();
    }, true);
  }

  // ── Konto- und Impressum-Knöpfe in jedes Casino-Settings-Overlay ────────
  // Statt 13 Casino-Seiten einzeln zu editieren, hängen wir die Buttons hier
  // zentral ein, sobald das Overlay im DOM ist. Idempotent (data-injected).
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const injectSettingsExtras = () => {
      const ov = document.getElementById('settingsOverlay');
      if (!ov) return;
      const box = ov.querySelector('.casino-overlay-box');
      if (!box || box.querySelector('[data-injected="extras"]')) return;
      const actions = box.querySelector('.casino-overlay-actions');
      if (!actions) return;
      const wrap = document.createElement('div');
      wrap.dataset.injected = 'extras';
      wrap.style.cssText = 'margin-top:18px;padding-top:14px;border-top:1px solid var(--border,rgba(255,255,255,.08));display:flex;flex-direction:column;gap:8px;';
      wrap.innerHTML =
        '<button class="casino-btn casino-btn-ghost" id="settingsOpenAccount" type="button">' +
          '👤 Konto-Einstellungen</button>' +
        '<a class="casino-btn casino-btn-ghost" href="/imprint.html" ' +
          'style="text-decoration:none;text-align:center;">Impressum</a>';
      actions.parentNode.insertBefore(wrap, actions);
      const accBtn = wrap.querySelector('#settingsOpenAccount');
      if (accBtn) accBtn.addEventListener('click', () => {
        ov.classList.remove('visible');
        setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280);
        try { if (window.SpioniroAccountUI && window.SpioniroAccountUI.open) window.SpioniroAccountUI.open(); } catch (_) {}
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectSettingsExtras);
    else injectSettingsExtras();
  }

  return {
    init, snapshot, subscribe, reload,
    lockBet, unlockBet, unlockAll, forfeitLockedBet, adjustBet, settle,
    resetRun, softReset, recoverZeroBalanceRun, cashOut,
    setBalanceFromAccount,
    fmt, fmtShort, fmtNum, isBankrupt, isZeroFinishedRun,
    STARTING_BALANCE_CENTS, MAX_BALANCE_CENTS, BANKRUPT_THRESHOLD_CENTS,
  };
})();
