/**
 * game.js – Blackjack Engine + UI.
 *
 * Regeln (Standard Vegas-Strip-Style, klar dokumentiert):
 *   • 6 Decks im Shoe, neu gemischt bei < 25% verbleibend ("Cut Card")
 *   • Dealer steht auf Soft 17 (S17)
 *   • Blackjack zahlt 3:2 (1.5× Einsatz Profit)
 *   • Double Down: nur auf erste zwei Karten, jede Summe
 *   • Split: bei zwei gleichen Werten (10/J/Q/K zählen alle als 10 ⇒ Split erlaubt)
 *   • Split-Aces: jede gesplittete Ass-Hand bekommt genau EINE Karte
 *   • Re-Split bis zu 3 Splits (4 Hände) erlaubt
 *   • Insurance: 0.5× Einsatz, zahlt 2:1 wenn Dealer BJ
 *   • Bust = sofortiger Verlust für die Hand
 *
 * Architektur:
 *   STATE   – pure data (deck, hands, dealer, phase, …)
 *   render() – DOM aus state aufbauen (idempotent)
 *   actions – player input handlers
 *   flow    – startRound → playerTurn → dealerTurn → settle → ready-for-next
 */

(function () {
  'use strict';

  // ── Abhängigkeiten ────────────────────────────────────────────────────────
  const Bank   = window.CasinoBank;
  const Cards  = window.CasinoCards;
  const Chips  = window.CasinoChips;
  const Anim   = window.CasinoAnim;
  const Hist   = window.CasinoHistory;

  Bank.init();
  // Auto-Recovery: Wenn der vorherige Run pleite endete und der Spieler die
  // Seite wechselt und zurück kommt, geben wir ihm automatisch ein frisches
  // Startgeld. Die alte Historie bleibt aber sichtbar (Hist.clear erfolgt
  // erst beim ersten neuen Einsatz, getriggert in startRound).
  // Phantom-Locks aus abgebrochenen Runden freigeben
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  // ── DOM-Refs ──────────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:      $('hudBalanceValue'),
    centerMessage:   $('centerMessage'),
    betSpot:         $('betSpot'),
    betSpotEmpty:    $('betSpotEmpty'),
    betSpotAmount:   $('betSpotAmount'),
    dealerHand:      $('dealerHand'),
    dealerScore:     $('dealerScore'),
    playerHands:     $('playerHands'),
    playerScore:     $('playerScore'),
    actionBar:       $('actionBar'),
    btnHit:          $('btnHit'),
    btnStand:        $('btnStand'),
    btnDouble:       $('btnDouble'),
    btnSplit:        $('btnSplit'),
    betBar:          $('betBar'),
    chipRow:         $('chipRow'),
    btnDeal:         $('btnDeal'),
    btnClearBet:     $('btnClearBet'),
    btnLastBet:      $('btnLastBet'),
    nextRoundBar:    $('nextRoundBar'),
    btnNextRound:    $('btnNextRound'),
    table:           $('bjTable'),
    toast:           $('toast'),
    bustOverlay:     $('bustOverlay'),
    bustRestart:     $('bustRestart'),
    btnLeaderboard:  $('btnLeaderboard'),
    btnCashout:      $('btnCashout'),
    btnSettings:     $('btnSettings'),
    btnResetRun:     $('btnResetRun'),
    settingsClose:   $('settingsClose'),
    resetBalancePreview: $('resetBalancePreview'),
    resetCancel:     $('resetCancel'),
    resetConfirm:    $('resetConfirm'),
    historyList:     $('historyList'),
    historyNet:      $('historyNet'),
    historyChart:    $('historyChart'),
    lbOverlay:       $('leaderboardOverlay'),
    lbBox:           $('leaderboardBox'),
    lbClose:         $('leaderboardClose'),
    coOverlay:       $('cashoutOverlay'),
    coAmount:        $('cashoutAmount'),
    coName:          $('cashoutName'),
    coCancel:        $('cashoutCancel'),
    coConfirm:       $('cashoutConfirm'),
  };

  // ── Konfiguration ─────────────────────────────────────────────────────────
  const CFG = {
    numDecks: 6,
    reshuffleAtFraction: 0.25,
    minBetEur: 5,
    // Kein künstliches Tisch-Limit: nur Guthaben begrenzt den Einsatz.
    maxBetEur: Number.MAX_SAFE_INTEGER,
    dealerStandsOnSoft17: false,
    blackjackPayoutNum: 3,
    blackjackPayoutDen: 2,
    maxSplits: 3, // = 4 Hände total
    chipChoices: [5, 25, 100, 500, 1000, 5000, 10000],
    dealDelayMs: 160,
    flipDelayMs: 280,
    revealDelayMs: 420,
    afterRoundMs: 1100,
  };

  // ── State ─────────────────────────────────────────────────────────────────
  /**
   * phase:
   *   'betting'       – Spieler legt Einsatz fest
   *   'dealing'       – Karten werden ausgeteilt (Animation)
   *   'insurance'     – Dealer zeigt Ass, Spieler wählt Insurance
   *   'playerTurn'    – Spieler entscheidet (Hit/Stand/Double/Split)
   *   'dealerTurn'    – Dealer spielt zu Ende
   *   'settle'        – Auswertung, Auszahlung
   *   'over'          – Pleite-Screen
   */
  const state = {
    phase: 'betting',
    shoe: [],
    cutIndex: 0,
    betEurCurrent: 0,         // noch unbestätigter Einsatz
    lastBetEur: loadLastBet(),
    dealer: { cards: [], hiddenIndex: -1 },
    playerHands: [],          // [{cards, betCents, doubled, finished, result, isSplit, fromAces}]
    activeHandIdx: 0,
    msgQueue: [],
  };

  function loadLastBet() {
    try {
      const v = parseInt(localStorage.getItem('bjLastBet') || '25', 10);
      if (isNaN(v) || v < CFG.minBetEur || v > CFG.maxBetEur) return 25;
      return v;
    } catch (_) { return 25; }
  }
  function saveLastBet(eur) {
    try { localStorage.setItem('bjLastBet', String(eur)); } catch (_) { /* noop */ }
  }

  // ── Shoe-Management ───────────────────────────────────────────────────────
  function newShoe() {
    const cards = [];
    for (let d = 0; d < CFG.numDecks; d++) cards.push(...Cards.deck(1));
    state.shoe = Cards.shuffle(cards);
    state.cutIndex = Math.floor(state.shoe.length * CFG.reshuffleAtFraction);
  }
  function drawCard() {
    if (state.shoe.length <= state.cutIndex) newShoe();
    return state.shoe.pop();
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  function fmtBet() { return Chips.formatEUR(state.betEurCurrent); }

  /**
   * renderBetSpot – zeigt aktuellen Einsatz als Chip-Stack zentral auf dem
   * Tisch. Wenn der Einsatz 0 ist, wird nur "Einsatz"-Label gezeigt.
   * In playerTurn/dealerTurn wird der Total der aktiven/aller Hände gezeigt.
   */
  function renderBetSpot() {
    if (!dom.betSpot || !dom.betSpotEmpty || !dom.betSpotAmount) return;
    const empty = dom.betSpotEmpty;
    const amt   = dom.betSpotAmount;
    let totalEur = 0;
    if (state.phase === 'betting') {
      totalEur = state.betEurCurrent;
    } else {
      for (const h of state.playerHands) totalEur += Math.floor(h.betCents / 100);
    }
    // Stack rendern
    dom.betSpot.querySelectorAll('.casino-chip-stack').forEach(el => el.remove());
    if (totalEur > 0) {
      const stack = Chips.mountBetStack(totalEur, { max: 6 });
      dom.betSpot.appendChild(stack);
      empty.classList.add('casino-hidden');
      amt.classList.remove('casino-hidden');
      amt.textContent = Chips.formatEUR(totalEur) + ' €';
      dom.betSpot.classList.add('has-bet');
    } else {
      empty.classList.remove('casino-hidden');
      amt.classList.add('casino-hidden');
      dom.betSpot.classList.remove('has-bet');
    }
  }

  function flashBetSpot() {
    dom.betSpot.classList.remove('flash');
    void dom.betSpot.offsetWidth;
    dom.betSpot.classList.add('flash');
  }

  function toast(msg, kind) {
    const t = dom.toast;
    t.textContent = msg;
    t.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.remove('show'), 2400);
  }
  function setMessage(msg, kind) {
    dom.centerMessage.style.opacity = '0';
    dom.centerMessage.style.transform = 'translateY(4px)';
    setTimeout(() => {
      dom.centerMessage.textContent = msg || '';
      dom.centerMessage.className = 'bj-message' + (kind ? ' ' + kind : '');
      dom.centerMessage.style.opacity = '1';
      dom.centerMessage.style.transform = 'translateY(0)';
    }, 90);
  }
  // HUD zeigt das "frei verfügbare" Guthaben: bereits gelockte Einsätze sowie
  // der gerade gewählte (noch nicht gegebene) Einsatz werden abgezogen. So
  // sieht der Spieler in Echtzeit, wieviel ihm bleibt, wenn er Chips wählt.
  let _bustTimer = null;
  function refreshBalanceHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    const inIdlePhase = !state || state.phase === 'betting' || state.phase === 'over' || state.phase === 'postRound';
    if (Bank.isBankrupt(snap) && inIdlePhase) {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        console.info('[BJ Bankrupt] Spieler ist pleite (<1 €) – Overlay erscheint in 1.2s');
        _bustTimer = setTimeout(() => {
          _bustTimer = null;
          // Doppel-Check: durch softReset kann sich der Zustand drehen.
          if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
        }, 1200);
      }
    } else if (_bustTimer) {
      clearTimeout(_bustTimer); _bustTimer = null;
    }
  }
  Bank.subscribe(refreshBalanceHud);
  refreshBalanceHud();

  // ── Bet-Chips rendern ─────────────────────────────────────────────────────
  function renderChipRow() {
    dom.chipRow.innerHTML = '';
    for (const v of CFG.chipChoices) {
      const denom = Chips.DENOMS.find(d => d.v === v);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bj-chip-btn';
      btn.dataset.value = v;
      btn.setAttribute('aria-label', '+' + v + ' €');
      btn.appendChild(Chips.mountChip(denom, {}));
      const tag = document.createElement('div');
      tag.className = 'bj-chip-btn-label';
      tag.textContent = '+' + v;
      btn.appendChild(tag);
      btn.addEventListener('click', () => addBet(v));
      dom.chipRow.appendChild(btn);
    }
  }

  function addBet(eur) {
    if (state.phase !== 'betting') return;
    const snap = Bank.snapshot();
    const next = state.betEurCurrent + eur;
    const availableCents = snap.balance - snap.lockedBet;
    if (next * 100 > availableCents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    // Kein Hard-Limit mehr – nur das Guthaben begrenzt.
    state.betEurCurrent = next;
    renderBetSpot();
    flashBetSpot();
    refreshBalanceHud();
  }
  function clearBet() {
    if (state.phase !== 'betting') return;
    state.betEurCurrent = 0;
    renderBetSpot();
    refreshBalanceHud();
  }
  function loadLast() {
    if (state.phase !== 'betting') return;
    const snap = Bank.snapshot();
    const availEur = Math.floor((snap.balance - snap.lockedBet) / 100);
    const eur = Math.min(state.lastBetEur || 25, availEur, CFG.maxBetEur);
    state.betEurCurrent = Math.max(CFG.minBetEur, eur);
    renderBetSpot();
    flashBetSpot();
    refreshBalanceHud();
  }

  function pulse(el) {
    if (!el) return;
    el.style.transition = 'transform .18s cubic-bezier(.2,.8,.2,1)';
    el.style.transform = 'scale(1.08)';
    setTimeout(() => { el.style.transform = 'scale(1)'; }, 130);
  }

  // ── UI-Visibility per Phase ───────────────────────────────────────────────
  function applyPhaseUI() {
    const isBetting   = state.phase === 'betting';
    const isPlayer    = state.phase === 'playerTurn';
    const isPostRound = state.phase === 'postRound';
    // Bet-Bar nur in 'betting' sichtbar – nach Runde-Ende muss erst der
    // "Neue Runde"-Button gedrückt werden, dann erscheinen die Chips.
    if (dom.betBar)          dom.betBar.classList.toggle('casino-hidden', !isBetting);
    if (dom.actionBar)       dom.actionBar.classList.toggle('casino-hidden', !isPlayer);
    if (dom.nextRoundBar)    dom.nextRoundBar.classList.toggle('casino-hidden', !isPostRound);
    if (state.phase === 'over') openOverlay('bustOverlay');
  }

  function openOverlay(id) {
    const ov = document.getElementById(id);
    ov.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('visible')));
  }
  function closeOverlay(id) {
    const ov = document.getElementById(id);
    ov.classList.remove('visible');
    setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280);
  }

  // ── Karten rendern (idempotent, kein Re-Mount für bestehende Karten) ─────
  // Wichtig: Wir bauen das DOM NICHT bei jedem render() neu auf. Stattdessen
  // syncen wir die Karten inkrementell – neue Karten werden mit Deal-Animation
  // appended, bestehende behalten ihren Zustand. Wenn die verdeckte Dealer-
  // Karte aufgedeckt wird, wird nur deren Front-Content gesetzt + face-up
  // gefliped (CSS-Flip-Animation, kein DOM-Replace).
  function renderDealer() {
    const container = dom.dealerHand;
    const need = state.dealer.cards.length;
    // Falls weniger Karten gebraucht (neue Runde) → vollständig entleeren
    while (container.children.length > need) container.lastChild.remove();
    // Neue Karten appenden
    for (let i = container.children.length; i < need; i++) {
      const card = state.dealer.cards[i];
      const isHidden = i === state.dealer.hiddenIndex;
      const el = Cards.mountCard(isHidden ? null : card, { faceUp: !isHidden });
      el.dataset.idx = i;
      container.appendChild(el);
    }
    // Bestehende Karten: nur Flip-Status anpassen (für verdeckte → aufgedeckt)
    for (let i = 0; i < need; i++) {
      const el = container.children[i];
      const card = state.dealer.cards[i];
      const isHidden = i === state.dealer.hiddenIndex;
      const shouldFaceUp = !isHidden;
      const isFaceUp = el.classList.contains('face-up');
      if (shouldFaceUp && !isFaceUp) {
        Cards.setCardFront(el, card);
        Cards.flipCard(el, true);
      } else if (!shouldFaceUp && isFaceUp) {
        Cards.flipCard(el, false);
      }
    }
    updateDealerScore();
  }

  function updateDealerScore() {
    const visibleCards = state.dealer.cards.filter((_, i) => i !== state.dealer.hiddenIndex);
    if (visibleCards.length === 0) {
      dom.dealerScore.textContent = '—';
      dom.dealerScore.className = 'bj-score';
      return;
    }
    if (state.dealer.hiddenIndex >= 0) {
      // nur sichtbare Karten zählen
      const v = Cards.blackjackValue(visibleCards);
      dom.dealerScore.textContent = String(v.total) + (v.isSoft ? '+' : '');
      dom.dealerScore.className = 'bj-score' + (v.isSoft ? ' soft' : '');
    } else {
      const v = Cards.blackjackValue(state.dealer.cards);
      dom.dealerScore.textContent = String(v.total);
      let cls = 'bj-score';
      if (v.isBust) cls += ' bust';
      else if (v.isBlackjack) cls += ' bj';
      else if (v.isSoft) cls += ' soft';
      dom.dealerScore.className = cls;
    }
  }

  function renderPlayer() {
    const container = dom.playerHands;
    // Sync Anzahl der Hand-Wrapper (Splits)
    while (container.children.length > state.playerHands.length) container.lastChild.remove();
    while (container.children.length < state.playerHands.length) {
      const wrap = document.createElement('div');
      wrap.className = 'bj-player-hand';
      const hand = document.createElement('div'); hand.className = 'bj-hand';
      wrap.appendChild(hand);
      const betRow = document.createElement('div'); betRow.className = 'bj-bet-row';
      wrap.appendChild(betRow);
      container.appendChild(wrap);
    }
    // Pro Hand: Klassen, Karten, Bet-Row, Result-Badge syncen
    state.playerHands.forEach((h, idx) => {
      const wrap = container.children[idx];
      wrap.classList.toggle('active', idx === state.activeHandIdx && state.phase === 'playerTurn');
      wrap.classList.toggle('won',   h.result === 'win'  || h.result === 'bj');
      wrap.classList.toggle('lost',  h.result === 'lose' || h.result === 'bust');
      wrap.classList.toggle('push',  h.result === 'push');

      // Karten inkrementell appenden (keine Neu-Animation für bestehende)
      const handEl = wrap.querySelector('.bj-hand');
      while (handEl.children.length > h.cards.length) handEl.lastChild.remove();
      for (let i = handEl.children.length; i < h.cards.length; i++) {
        handEl.appendChild(Cards.mountCard(h.cards[i], { faceUp: true }));
      }

      // Bet-Row: nur neu rendern wenn sich der Einsatz geändert hat (Double)
      const betRow = wrap.querySelector('.bj-bet-row');
      const desired = String(h.betCents);
      if (betRow.dataset.bet !== desired) {
        betRow.dataset.bet = desired;
        betRow.innerHTML = '';
        const stack = Chips.mountBetStack(Math.floor(h.betCents / 100), { small: true });
        betRow.appendChild(stack);
        const lbl = document.createElement('div');
        lbl.className = 'bj-bet-amount';
        lbl.textContent = Chips.formatEUR(Math.floor(h.betCents / 100)) + ' €';
        betRow.appendChild(lbl);
      }

      // Result-Badge: nur einmal anlegen, dann Text/Klasse anpassen
      let badge = wrap.querySelector('.bj-hand-result');
      if (h.result) {
        if (!badge) { badge = document.createElement('div'); wrap.appendChild(badge); }
        const variantClass = h.result === 'bj' ? 'bj' : h.result === 'win' ? 'win' : h.result === 'push' ? 'push' : 'lose';
        const nextCls = 'bj-hand-result show ' + variantClass;
        if (badge.className !== nextCls) badge.className = nextCls;
        const text = h.result === 'bj' ? 'Blackjack' :
                     h.result === 'win' ? 'Win' :
                     h.result === 'push' ? 'Push' :
                     h.result === 'bust' ? 'Bust' : 'Lose';
        if (badge.textContent !== text) badge.textContent = text;
      } else if (badge) {
        badge.remove();
      }
    });
    updatePlayerScore();
  }

  function updatePlayerScore() {
    const h = state.playerHands[state.activeHandIdx];
    if (!h || h.cards.length === 0) {
      dom.playerScore.textContent = '—';
      dom.playerScore.className = 'bj-score';
      return;
    }
    const v = Cards.blackjackValue(h.cards);
    dom.playerScore.textContent = String(v.total);
    let cls = 'bj-score';
    if (v.isBust) cls += ' bust';
    else if (v.isBlackjack) cls += ' bj';
    else if (v.isSoft) cls += ' soft';
    dom.playerScore.className = cls;
  }

  function updateActionButtons() {
    const h = state.playerHands[state.activeHandIdx];
    if (!h) return;
    const snap = Bank.snapshot();
    const v = Cards.blackjackValue(h.cards);
    const canDouble = h.cards.length === 2 && !h.fromAces && snap.balance - snap.lockedBet >= h.betCents;
    const r0 = h.cards[0] ? Cards.rankValue(h.cards[0].rank) : 0;
    const r1 = h.cards[1] ? Cards.rankValue(h.cards[1].rank) : 0;
    // Split nur bei zwei Karten gleicher Wertigkeit (10/J/Q/K alle = 10)
    const sameValue = h.cards.length === 2 && r0 === r1;
    const splitsLeft = state.playerHands.length <= CFG.maxSplits;
    const canSplit = sameValue && splitsLeft && snap.balance - snap.lockedBet >= h.betCents;
    dom.btnHit.disabled    = h.finished || v.isBust;
    dom.btnStand.disabled  = h.finished || v.isBust;
    dom.btnDouble.disabled = !canDouble || h.finished;
    dom.btnSplit.disabled  = !canSplit || h.finished;
  }

  function render() {
    renderDealer();
    renderPlayer();
    updateActionButtons();
    renderBetSpot();
    applyPhaseUI();
  }

  // ── Spielzug-Helpers ──────────────────────────────────────────────────────
  function activeHand() { return state.playerHands[state.activeHandIdx]; }

  async function dealCardTo(target, cardObj, faceUp) {
    // Daten zuerst, dann renderTask – einfacher als positions-Tween.
    if (target === 'dealer') {
      state.dealer.cards.push(cardObj);
    } else {
      activeHand().cards.push(cardObj);
    }
    renderDealer();
    renderPlayer();
    if (!faceUp && target === 'dealer') {
      // Karte wird verdeckt eingefügt; ggf. wird sie später geflippt.
    }
    await Anim.delay(CFG.dealDelayMs);
  }

  // ── Runden-Lifecycle ──────────────────────────────────────────────────────
  async function startRound() {
    // Race-Guard: nur aus 'betting'-Phase darf gedealt werden.
    if (state.phase !== 'betting') return;
    const eur = state.betEurCurrent;
    if (eur < CFG.minBetEur) { toast('Min. Einsatz: 5 €', 'danger'); return; }
    const cents = eur * 100;
    // Erster Einsatz nach Auto-Recovery: alte Historie wird jetzt verworfen.
    if (Bank.snapshot().freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Nicht genug Guthaben.', 'danger'); return; }

    // Reset state für neue Runde
    state.dealer = { cards: [], hiddenIndex: -1 };
    state.playerHands = [{
      cards: [], betCents: cents, doubled: false, finished: false,
      result: null, isSplit: false, fromAces: false,
    }];
    state.activeHandIdx = 0;
    state.phase = 'dealing';
    saveLastBet(eur);
    state.lastBetEur = eur;

    setMessage('');
    render();

    // Deal-Sequenz: Spieler – Dealer – Spieler – Dealer(verdeckt)
    await dealCardTo('player', drawCard(), true);
    await dealCardTo('dealer', drawCard(), true);
    await dealCardTo('player', drawCard(), true);
    // Zweite Dealer-Karte verdeckt
    state.dealer.cards.push(drawCard());
    state.dealer.hiddenIndex = 1;
    renderDealer();
    await Anim.delay(CFG.dealDelayMs);

    // Dealer-Up-Card prüfen für sofortige Showdown-Fälle.
    const upCard = state.dealer.cards[0];

    // Player-Blackjack: wenn Dealer 10er oder Ass zeigt → Push-Check via Showdown,
    // sonst direkt Win mit BJ-Auszahlung.
    const pv0 = Cards.blackjackValue(state.playerHands[0].cards);
    if (pv0.isBlackjack) {
      if (upCard && (upCard.rank === 'A' || Cards.rankValue(upCard.rank) === 10)) {
        await revealDealerAndSettle();
        return;
      }
      state.phase = 'settle';
      state.playerHands[0].result = 'bj';
      state.playerHands[0].finished = true;
      renderPlayer();
      await finalizeRound();
      return;
    }

    // Dealer-Peek auf Blackjack (wenn er Ass oder 10er zeigt) – ohne Insurance
    if (upCard && (upCard.rank === 'A' || Cards.rankValue(upCard.rank) === 10)) {
      const dv = Cards.blackjackValue(state.dealer.cards);
      if (dv.isBlackjack) {
        await revealDealerAndSettle();
        return;
      }
    }

    state.phase = 'playerTurn';
    setMessage('');
    render();
  }

  /**
   * revealDealerAndSettle – Dealer-Karte aufdecken und Hand sofort settlen.
   * Wird nur in Sonderfällen aufgerufen: Player-BJ + Dealer-Up-Card 10/Ass,
   * sowie Dealer-BJ-Peek bei 10er/Ass-Up-Card.
   */
  async function revealDealerAndSettle() {
    state.phase = 'settle';
    state.dealer.hiddenIndex = -1;
    renderDealer();
    await Anim.delay(CFG.revealDelayMs);
    const dv = Cards.blackjackValue(state.dealer.cards);
    if (dv.isBlackjack) {
      // Spieler-BJ → Push; sonst → Lose.
      for (const h of state.playerHands) {
        const pv = Cards.blackjackValue(h.cards);
        h.finished = true;
        h.result = pv.isBlackjack ? 'push' : 'lose';
      }
      renderPlayer();
      await finalizeRound();
      return;
    }
    // Dealer kein BJ → Player-BJ-Win zahlen, Rest verliert (Player ist BJ-Hand,
    // sonst wären wir nicht hier – Caller setzt nur bei pv0.isBlackjack auf bj).
    for (const h of state.playerHands) {
      const pv = Cards.blackjackValue(h.cards);
      if (pv.isBlackjack) { h.result = 'bj'; h.finished = true; }
    }
    renderPlayer();
    await finalizeRound();
  }

  // ── Player-Aktionen ───────────────────────────────────────────────────────
  async function hit() {
    if (state.phase !== 'playerTurn') return;
    const h = activeHand();
    if (h.finished) return;
    h.cards.push(drawCard());
    renderPlayer();
    await Anim.delay(CFG.dealDelayMs);
    const v = Cards.blackjackValue(h.cards);
    if (v.isBust) {
      h.result = 'bust';
      h.finished = true;
      renderPlayer();
      await Anim.delay(360);
      await nextHandOrDealer();
    } else if (v.total === 21) {
      // Bei 21 automatisch Stand
      await stand();
    } else {
      updateActionButtons();
    }
  }

  async function stand() {
    if (state.phase !== 'playerTurn') return;
    const h = activeHand();
    h.finished = true;
    renderPlayer();
    await nextHandOrDealer();
  }

  async function doubleDown() {
    if (state.phase !== 'playerTurn') return;
    const h = activeHand();
    if (h.cards.length !== 2 || h.fromAces) return;
    if (!Bank.lockBet(h.betCents)) { toast('Nicht genug Guthaben.', 'danger'); return; }
    h.betCents *= 2;
    h.doubled = true;
    renderPlayer();
    h.cards.push(drawCard());
    h.finished = true;
    renderPlayer();
    await Anim.delay(CFG.dealDelayMs + 80);
    const v = Cards.blackjackValue(h.cards);
    if (v.isBust) h.result = 'bust';
    renderPlayer();
    await Anim.delay(360);
    await nextHandOrDealer();
  }

  async function split() {
    if (state.phase !== 'playerTurn') return;
    const h = activeHand();
    if (h.cards.length !== 2) return;
    const r0 = Cards.rankValue(h.cards[0].rank);
    const r1 = Cards.rankValue(h.cards[1].rank);
    if (r0 !== r1) return;
    if (state.playerHands.length > CFG.maxSplits) return;
    if (!Bank.lockBet(h.betCents)) { toast('Nicht genug Guthaben.', 'danger'); return; }
    // Aus 1 Hand → 2 Hände
    const c1 = h.cards[1];
    h.cards = [h.cards[0]];
    h.isSplit = true;
    const fromAces = h.cards[0].rank === 'A';
    h.fromAces = fromAces;
    const newHand = {
      cards: [c1],
      betCents: h.betCents,
      doubled: false,
      finished: false,
      result: null,
      isSplit: true,
      fromAces,
    };
    state.playerHands.splice(state.activeHandIdx + 1, 0, newHand);
    renderPlayer();
    await Anim.delay(CFG.dealDelayMs);
    // Aktive Hand bekommt zweite Karte
    h.cards.push(drawCard());
    renderPlayer();
    await Anim.delay(CFG.dealDelayMs);
    if (fromAces) {
      // Split-Aces: nur 1 Karte pro Hand, alle Hände sind sofort finished
      h.finished = true;
      // weiter zur nächsten Split-Hand
      await nextHandOrDealer();
      return;
    }
    updateActionButtons();
  }

  async function nextHandOrDealer() {
    // Nächste nicht-finished Hand?
    let nextIdx = state.activeHandIdx + 1;
    while (nextIdx < state.playerHands.length && state.playerHands[nextIdx].finished) nextIdx++;
    if (nextIdx < state.playerHands.length) {
      // Falls die nächste Hand noch nur 1 Karte hat (frischer Split), erste Karte ziehen
      const next = state.playerHands[nextIdx];
      state.activeHandIdx = nextIdx;
      renderPlayer();
      if (next.cards.length === 1) {
        next.cards.push(drawCard());
        renderPlayer();
        await Anim.delay(CFG.dealDelayMs);
        if (next.fromAces) {
          next.finished = true;
          await nextHandOrDealer();
          return;
        }
      }
      updateActionButtons();
      updatePlayerScore();
      return;
    }
    // Alle Player-Hände fertig → Dealer spielt
    await playDealer();
  }

  async function playDealer() {
    state.phase = 'dealerTurn';
    setMessage('Dealer spielt…');
    render();
    // Zweite Karte umdrehen
    state.dealer.hiddenIndex = -1;
    renderDealer();
    await Anim.delay(CFG.revealDelayMs);

    // Wenn alle Player-Hände bust oder bj sind, Dealer muss nichts ziehen (außer
    // Push-Check). Für Klarheit zieht der Dealer aber trotzdem nach Regel.
    const allBustOrBJ = state.playerHands.every(h => h.result === 'bust' || h.result === 'bj');

    if (!allBustOrBJ) {
      let v = Cards.blackjackValue(state.dealer.cards);
      while (shouldDealerHit(v)) {
        state.dealer.cards.push(drawCard());
        renderDealer();
        await Anim.delay(CFG.dealDelayMs + 80);
        v = Cards.blackjackValue(state.dealer.cards);
      }
    }
    await settleHands();
  }

  function shouldDealerHit(v) {
    if (v.total < 17) return true;
    if (v.total === 17 && v.isSoft && !CFG.dealerStandsOnSoft17) return true;
    return false;
  }

  async function settleHands() {
    state.phase = 'settle';
    const dv = Cards.blackjackValue(state.dealer.cards);
    // Pro Hand Ergebnis bestimmen.
    // Reihenfolge wichtig: 1) Player-Bust ist sofort verloren, egal was Dealer hat.
    //                      2) Dealer-Bust → alle nicht-busted Player-Hände gewinnen.
    //                      3) Ansonsten Punkte vergleichen.
    for (const h of state.playerHands) {
      if (h.result === 'bj') continue; // schon als BJ resolved (revealDealerAndSettle)
      // h.result === 'bust' kann aus hit()/doubleDown() bereits gesetzt sein → nicht überschreiben
      const pv = Cards.blackjackValue(h.cards);
      if (pv.isBust || h.result === 'bust') { h.result = 'bust'; continue; }
      if (dv.isBust)                         { h.result = 'win';  continue; }
      if (pv.total >  dv.total)              { h.result = 'win';  continue; }
      if (pv.total <  dv.total)              { h.result = 'lose'; continue; }
      h.result = 'push';
    }
    renderPlayer();
    await Anim.delay(360);
    await finalizeRound();
  }

  /**
   * finalizeRound – zahlt für alle Hände aus, schreibt History und setzt
   * Center-Nachricht. Wird von ALLEN Pfaden aufgerufen (normales Settle,
   * Player-BJ-Sofortgewinn, Dealer-BJ-Peek). So gibt es nur eine einzige
   * Stelle, an der Bank.settle() läuft – keine vergessenen Auszahlungen mehr.
   *
   * Voraussetzung: jede Hand hat h.result gesetzt (bj/win/push/lose/bust).
   */
  async function finalizeRound() {
    let totalWon = 0, totalLost = 0;
    let winCount = 0, loseCount = 0, pushCount = 0, bjCount = 0, bustCount = 0;
    const dv = Cards.blackjackValue(state.dealer.cards);
    for (const h of state.playerHands) {
      // Sicherheitsnetz: falls Caller h.result nicht gesetzt hat → aus pv/dv ableiten
      if (!h.result) {
        const pv = Cards.blackjackValue(h.cards);
        if (pv.isBust) h.result = 'bust';
        else if (state.dealer.hiddenIndex < 0 && dv.isBust) h.result = 'win';
        else if (state.dealer.hiddenIndex < 0 && pv.total > dv.total) h.result = 'win';
        else if (state.dealer.hiddenIndex < 0 && pv.total < dv.total) h.result = 'lose';
        else if (state.dealer.hiddenIndex < 0) h.result = 'push';
        else h.result = 'lose'; // Fallback – sollte nie passieren
      }
      let payout = 0;
      if (h.result === 'bj') {
        // 3:2 → Einsatz zurück + 1.5× Einsatz Gewinn
        payout = h.betCents + Math.floor(h.betCents * CFG.blackjackPayoutNum / CFG.blackjackPayoutDen);
        bjCount++;
      } else if (h.result === 'win') {
        payout = h.betCents * 2;
        winCount++;
      } else if (h.result === 'push') {
        payout = h.betCents;
        pushCount++;
      } else if (h.result === 'bust') {
        payout = 0;
        bustCount++;
      } else {
        payout = 0;
        loseCount++;
      }
      console.info('[BJ Settle]', {
        result: h.result,
        bet: h.betCents,
        payout,
        delta: payout - h.betCents,
        playerTotal: Cards.blackjackValue(h.cards).total,
        dealerTotal: state.dealer.hiddenIndex < 0 ? dv.total : '(hidden)',
      });
      Bank.settle(h.betCents, payout);
      if (payout > h.betCents) totalWon += (payout - h.betCents);
      else if (payout < h.betCents) totalLost += (h.betCents - payout);
      Hist.record({
        game: 'blackjack',
        betCents: h.betCents,
        payoutCents: payout,
        deltaCents: payout - h.betCents,
        balanceAfter: Bank.snapshot().balance,
        result: h.result,
      });
    }
    renderPlayer();

    // Center-Nachricht abhängig vom Gesamt-Ergebnis.
    // Wir priorisieren die eindeutigen Spezialfälle (BJ, Bust) vor Netto.
    if (bjCount > 0 && loseCount === 0 && bustCount === 0 && winCount === 0 && pushCount === 0) {
      setMessage('Blackjack! +' + Chips.formatEUR(Math.floor(totalWon / 100)) + ' €', 'win');
      spawnConfetti();
    } else if (bustCount > 0 && winCount === 0 && bjCount === 0 && pushCount === 0) {
      setMessage('Bust – Verloren', 'lose');
    } else if (totalWon > 0 && totalLost === 0) {
      setMessage('Gewonnen +' + Chips.formatEUR(Math.floor(totalWon / 100)) + ' €', 'win');
      spawnConfetti();
    } else if (totalWon === 0 && totalLost > 0) {
      setMessage('Verloren', 'lose');
    } else if (totalWon > 0 && totalLost > 0) {
      const net = totalWon - totalLost;
      const prefix = net >= 0 ? 'Netto +' : 'Netto −';
      setMessage(prefix + Chips.formatEUR(Math.floor(Math.abs(net) / 100)) + ' €', net >= 0 ? 'win' : 'lose');
    } else {
      setMessage('Unentschieden', 'push');
    }
    await endRound();
  }

  async function endRound() {
    await Anim.delay(700);
    // Pleite-Check zuerst – Restcents < 1 € reichen für keinen Min-Einsatz
    if (Bank.isBankrupt(Bank.snapshot())) {
      state.phase = 'over';
      applyPhaseUI();
      return;
    }
    // Sonst: postRound-Phase mit "Neue Runde"-Button
    state.phase = 'postRound';
    applyPhaseUI();
  }

  /**
   * startNewRound – räumt den Tisch ab, zeigt Bet-Bar und wartet auf nächsten
   * Einsatz. Wird vom "Neue Runde"-Button (postRound-Phase) ausgelöst.
   */
  function startNewRound() {
    // Falls ein Render-Restzustand offen ist (z.B. nach Cashout während Pleite),
    // zwingen wir den Tisch in den Anfangszustand.
    state.dealer = { cards: [], hiddenIndex: -1 };
    state.playerHands = [];
    state.activeHandIdx = 0;
    state.betEurCurrent = 0;
    state.phase = 'betting';
    // Sicherheits-Reset: falls die Bank durch einen Crash noch Locks hat
    if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();
    setMessage('');
    render();
  }

  // ── Konfetti bei Gewinn ───────────────────────────────────────────────────
  function spawnConfetti() {
    const colors = ['#f0c860','#5cf490','#7c5cfc','#5cf4fc','#ffba5a'];
    const rect = dom.table.getBoundingClientRect();
    for (let i = 0; i < 28; i++) {
      const c = document.createElement('div');
      c.className = 'bj-confetti';
      c.style.background = colors[Math.floor(Math.random() * colors.length)];
      c.style.left = Math.random() * 100 + '%';
      c.style.top  = '-12px';
      const drift = (Math.random() - 0.5) * 140;
      const dur = 1100 + Math.random() * 800;
      const rot = (Math.random() - 0.5) * 720;
      c.style.opacity = '0.95';
      dom.table.appendChild(c);
      requestAnimationFrame(() => {
        c.style.transition = `transform ${dur}ms cubic-bezier(.2,.7,.4,1), opacity ${dur}ms linear`;
        c.style.transform = `translate(${drift}px, ${rect.height + 30}px) rotate(${rot}deg)`;
        c.style.opacity = '0';
      });
      setTimeout(() => c.remove(), dur + 60);
    }
  }

  // ── Event-Wires ───────────────────────────────────────────────────────────
  dom.btnHit.addEventListener('click', hit);
  dom.btnStand.addEventListener('click', stand);
  dom.btnDouble.addEventListener('click', doubleDown);
  dom.btnSplit.addEventListener('click', split);
  dom.btnDeal.addEventListener('click', startRound);
  dom.btnClearBet.addEventListener('click', clearBet);
  dom.btnLastBet.addEventListener('click', loadLast);
  dom.btnNextRound.addEventListener('click', startNewRound);
  dom.bustRestart.addEventListener('click', () => {
    // softReset: Balance auf 1000 €, aber Historie bleibt sichtbar bis
    // zum ersten neuen Einsatz (Hist.clear() in startRound).
    Bank.softReset();
    closeOverlay('bustOverlay');
    startNewRound();
  });

  // ── Leaderboard-Modal (Pokal) ─────────────────────────────────────────────
  const LB = window.CasinoLeaderboard;
  async function openLeaderboard() {
    openOverlay('leaderboardOverlay');
    dom.lbBox.innerHTML = '<div class="casino-lb-empty">Lade Leaderboard…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || rows.length === 0) {
        dom.lbBox.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts. Sei der Erste!</div>';
        return;
      }
      dom.lbBox.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        const name = String(r.name || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${name}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch (e) {
      console.warn('[Leaderboard]', e);
      dom.lbBox.innerHTML = '<div class="casino-lb-empty">Leaderboard gerade nicht erreichbar.</div>';
    }
  }
  dom.btnLeaderboard.addEventListener('click', openLeaderboard);
  dom.lbClose.addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  dom.lbOverlay.addEventListener('click', e => { if (e.target === dom.lbOverlay) closeOverlay('leaderboardOverlay'); });

  // ── Cashout-Modal (💸) ────────────────────────────────────────────────────
  dom.btnCashout.addEventListener('click', () => {
    const snap = Bank.snapshot();
    // Cashout nur, wenn echtes Guthaben da ist (≥ 1 €) – sonst gilt der Spieler
    // als pleite und es lohnt sich nicht, einen Mini-Eintrag ins Leaderboard zu setzen.
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0) { toast('Beende die Runde zuerst.', 'danger'); return; }
    dom.coAmount.textContent = Bank.fmtShort(snap.balance);
    try { dom.coName.value = localStorage.getItem('casinoLastName') || ''; } catch (_) {}
    openOverlay('cashoutOverlay');
    setTimeout(() => dom.coName.focus(), 320);
  });
  dom.coCancel.addEventListener('click', () => closeOverlay('cashoutOverlay'));
  dom.coOverlay.addEventListener('click', e => { if (e.target === dom.coOverlay) closeOverlay('cashoutOverlay'); });
  dom.coConfirm.addEventListener('click', async () => {
    const cleaned = LB.cleanName(dom.coName.value);
    if (cleaned.length < 2) { dom.coName.focus(); toast('Name zu kurz.', 'danger'); return; }
    try { localStorage.setItem('casinoLastName', cleaned); } catch (_) {}
    const balance = Bank.snapshot().balance;
    dom.coConfirm.disabled = true;
    dom.coConfirm.textContent = 'Sende…';
    let submitOK = false;
    let errorReason = '';
    try {
      await LB.submit(cleaned, balance);
      submitOK = true;
    } catch (e) {
      console.error('[Cashout submit]', e);
      errorReason = (e && e.message) ? e.message : String(e);
    }
    // Auch ohne Supabase: Cashout immer lokal abschließen, sonst klebt der
    // User in seinem Run fest und versteht nicht warum der Knopf nichts tut.
    Bank.cashOut();
    Hist.clear();
    closeOverlay('cashoutOverlay');
    dom.coConfirm.disabled = false;
    dom.coConfirm.textContent = 'Eintragen';
    if (submitOK) toast('🎉 Eingetragen mit ' + Bank.fmtShort(balance), 'success');
    else          toast('Cashout ohne Leaderboard-Eintrag (' + errorReason + ')', 'danger');
    startNewRound();
  });

  // ── Settings-Modal (⚙) ────────────────────────────────────────────────────
  // Synchronisiert Theme mit dem globalen Hub-Schema (spyMode/spyFamily).
  const FAMILIES = ['neutral','pastel','mint','peach','sky'];
  const THEME_MATRIX = {
    'neutral:dark':'dark','neutral:light':'light',
    'pastel:light':'pastel','pastel:dark':'pastel-dark',
    'mint:light':'mint','mint:dark':'mint-dark',
    'peach:light':'peach','peach:dark':'peach-dark',
    'sky:light':'sky','sky:dark':'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try {
    curMode   = localStorage.getItem('spyMode')   || 'dark';
    curFamily = localStorage.getItem('spyFamily') || 'neutral';
  } catch (_) {}
  if (!['light','dark'].includes(curMode)) curMode = 'dark';
  if (!FAMILIES.includes(curFamily))       curFamily = 'neutral';
  function applyTheme(mode, family) {
    const key = THEME_MATRIX[family + ':' + mode] || 'dark';
    document.documentElement.setAttribute('data-theme', key);
    try {
      localStorage.setItem('spyMode',  mode);
      localStorage.setItem('spyFamily', family);
      localStorage.setItem('spyTheme', key);
    } catch (_) {}
    curMode = mode; curFamily = family;
    document.querySelectorAll('#settingsModeToggle button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    document.querySelectorAll('.casino-theme-chip').forEach(b => b.classList.toggle('active', b.dataset.family === family));
  }
  applyTheme(curMode, curFamily);
  document.querySelectorAll('#settingsModeToggle button').forEach(b => {
    b.addEventListener('click', () => applyTheme(b.dataset.mode, curFamily));
  });
  document.querySelectorAll('.casino-theme-chip').forEach(b => {
    b.addEventListener('click', () => applyTheme(curMode, b.dataset.family));
  });

  dom.btnSettings.addEventListener('click', () => openOverlay('settingsOverlay'));
  dom.settingsClose.addEventListener('click', () => closeOverlay('settingsOverlay'));

  // Info-Modal (Spielregeln + Auszahlungen)
  const infoBtn = document.getElementById('btnInfo');
  const infoOv  = document.getElementById('infoOverlay');
  const infoCls = document.getElementById('infoClose');
  if (infoBtn && infoOv && infoCls) {
    infoBtn.addEventListener('click', () => openOverlay('infoOverlay'));
    infoCls.addEventListener('click', () => closeOverlay('infoOverlay'));
    infoOv.addEventListener('click', e => { if (e.target === infoOv) closeOverlay('infoOverlay'); });
  }

  // Reset-Run mit Bestätigung
  dom.btnResetRun.addEventListener('click', () => {
    dom.resetBalancePreview.textContent = Bank.fmtShort(Bank.snapshot().balance);
    closeOverlay('settingsOverlay');
    setTimeout(() => openOverlay('resetConfirmOverlay'), 280);
  });
  dom.resetCancel.addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  dom.resetConfirm.addEventListener('click', () => {
    Bank.resetRun();
    Hist.clear();
    closeOverlay('resetConfirmOverlay');
    closeOverlay('bustOverlay');
    startNewRound();
    toast('Neuer Run mit 1.000 €', 'success');
  });

  // ── History-Sidebar rendern ──────────────────────────────────────────────
  function renderHistory() {
    const list  = dom.historyList;
    const net   = dom.historyNet;
    const chart = dom.historyChart;
    if (!list || !net || !chart) return;
    const entries = Hist.recent(50);
    const summary = Hist.summary();
    const netEur = Math.floor(summary.net / 100);
    net.textContent = (netEur >= 0 ? '+' : '−') + Math.abs(netEur).toLocaleString('de-DE') + ' €';
    net.className = 'h-net' + (netEur > 0 ? ' pos' : netEur < 0 ? ' neg' : '');
    drawSparkline(chart, Hist.balanceSeries());
    if (entries.length === 0) {
      list.innerHTML = '<div class="casino-history-empty">Spiel deine erste Hand …</div>';
      return;
    }
    list.innerHTML = entries.map(e => {
      const cls = e.result === 'bj' ? 'bj' :
                  e.result === 'win' ? 'win' :
                  e.result === 'push' ? 'push' : 'lose';
      const tag = e.result === 'bj' ? 'BJ' :
                  e.result === 'win' ? 'Win' :
                  e.result === 'push' ? 'Push' :
                  e.result === 'bust' ? 'Bust' : 'Lose';
      const dEur = Math.floor(e.deltaCents / 100);
      const dCls = dEur > 0 ? 'pos' : dEur < 0 ? 'neg' : '';
      const dStr = (dEur >= 0 ? '+' : '−') + Math.abs(dEur).toLocaleString('de-DE') + ' €';
      const betEur = Math.floor(e.betCents / 100);
      const gm = Hist.meta(e.game);
      return `<div class="casino-history-item ${cls}">
        <span class="h-game" title="${gm.label}">${gm.icon}</span>
        <div class="h-bet">${betEur.toLocaleString('de-DE')} €</div>
        <span class="h-result">${tag}</span>
        <div class="h-delta ${dCls}">${dStr}</div>
      </div>`;
    }).join('');
  }

  function drawSparkline(svg, series) {
    if (!svg) return;
    svg.innerHTML = '';
    if (!series || series.length < 2) return;
    const W = 200, H = 64, pad = 4;
    const min = Math.min(...series);
    const max = Math.max(...series);
    const range = Math.max(1, max - min);
    const step = (W - pad * 2) / (series.length - 1);
    const pts = series.map((v, i) => {
      const x = pad + i * step;
      const y = H - pad - ((v - min) / range) * (H - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const last = series[series.length - 1];
    const first = series[0];
    const accent = last >= first ? 'var(--casino-success)' : 'var(--casino-danger)';
    const ns = 'http://www.w3.org/2000/svg';
    const area = document.createElementNS(ns, 'polyline');
    area.setAttribute('points', `${pad},${H-pad} ${pts} ${pad + (series.length-1)*step},${H-pad}`);
    area.setAttribute('fill', accent);
    area.setAttribute('fill-opacity', '0.10');
    area.setAttribute('stroke', 'none');
    svg.appendChild(area);
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', pts);
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', accent);
    line.setAttribute('stroke-width', '2');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line);
  }

  renderHistory();
  Hist.subscribe(renderHistory);

  // ── Init ──────────────────────────────────────────────────────────────────
  newShoe();
  renderChipRow();
  render();
  setMessage('');

  // Online-Counter
  if (window.CasinoOnline) {
    const oc = document.getElementById('onlineCount');
    window.CasinoOnline.start(n => { if (oc) oc.textContent = String(n); });
  }
})();
