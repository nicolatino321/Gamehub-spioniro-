/**
 * HiLo – Kartenspiel mit strikt "höher" vs. strikt "niedriger".
 *
 * Kartenwerte 1..13:  1 = Ass (niedrigste), 11/12/13 = Bube/Dame/König.
 * Farben sind rein dekorativ und für den Wertvergleich egal.
 *
 * Gleichstand ist eindeutig: gleiche Karte verliert bei beiden Picks.
 *
 * Wahrscheinlichkeit und Multiplikator (mit 4 % Hausvorteil):
 *   p_higher(v)         = (13 - v) / 13      // newCard.v > v
 *   p_lower_strict(v)   = (v - 1)  / 13      // newCard.v <  v
 *   mult                = (1 / p) * 0.96
 *
 * Sonderfälle:
 *   v = 1  (Ass): „Niedriger" ist unmöglich (0 % → Button deaktiviert).
 *   v = 13 (König): „Höher" ist unmöglich (0 % → Button deaktiviert).
 *
 * Spielablauf:
 *   1. Einsatz setzen → Bank.lockBet → erste Karte ziehen.
 *   2. Pick (Höher / Niedriger): nächste Karte ziehen, Mult akkumuliert
 *      bei richtigem Pick. Falsch → Einsatz verloren.
 *   3. Skip: neue Ausgangskarte (kein Mult-Effekt, kein History-Eintrag).
 *   4. Cashout: settle(bet, bet × mult) → Runde vorbei.
 */
(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;
  const Rules = window.HiLoRules;

  if (!Rules) throw new Error('HiLo-Regeln konnten nicht geladen werden.');

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:    $('hudBalanceValue'),
    betBalance:    $('hlBetBalance'),
    betInput:      $('hlBetInput'),
    btnHalf:       $('hlBtnHalf'),
    btnDouble:     $('hlBtnDouble'),
    btnMax:        $('hlBtnMax'),
    mult:          $('hlMult'),
    potential:     $('hlPotential'),
    btnStart:      $('hlBtnStart'),
    btnCashout:    $('hlBtnCashout'),
    bigMult:       $('hlBigMult'),
    card:          $('hlCard'),
    rankTop:       $('hlRankTop'),
    rankBot:       $('hlRankBot'),
    suit:          $('hlSuit'),
    btnHigher:     $('hlBtnHigher'),
    btnLower:      $('hlBtnLower'),
    multHigher:    $('hlMultHigher'),
    multLower:     $('hlMultLower'),
    probHigher:    $('hlProbHigher'),
    probLower:     $('hlProbLower'),
    btnSkip:       $('hlBtnSkip'),
    history:       $('hlHistory'),
    banner:        $('hlBanner'),
    toast:         $('toast'),
    bustOverlay:   $('bustOverlay'),
    bustRestart:   $('bustRestart'),
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: Number.MAX_SAFE_INTEGER,
    FLIP_MS: 600,
  };

  const SUITS = ['♠', '♥', '♦', '♣'];
  const SUIT_RED = new Set([1, 2]);   // ♥ und ♦

  function rankLabel(v) {
    if (v === 1) return 'A';
    if (v === 11) return 'J';
    if (v === 12) return 'Q';
    if (v === 13) return 'K';
    return String(v);
  }
  function drawRandomCard() {
    const randomInt = max => {
      const range = 0x100000000;
      const limit = range - (range % max);
      const value = new Uint32Array(1);
      do { crypto.getRandomValues(value); } while (value[0] >= limit);
      return value[0] % max;
    };
    return { v: randomInt(13) + 1, suit: randomInt(4) };
  }
  // Gleichstand verliert bei beiden Richtungen.
  function probHigherStrict(v) { return Rules.probability(v, 'higher'); }
  function probLowerStrict(v)  { return Rules.probability(v, 'lower'); }
  function multForHigher(v)    { return Rules.multiplier(v, 'higher'); }
  function multForLower(v)     { return Rules.multiplier(v, 'lower'); }

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',   // 'idle' | 'playing' | 'flipping'
    betEur: 1,
    betCents: 0,
    currentCard: drawRandomCard(),   // initial Vorschau-Karte
    multiplier: 1.0,
    picksMade: 0,
    history: [],
    actionSeq: 0,
  };

  // ── HUD ──────────────────────────────────────────────────────────────────
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    dom.betBalance.textContent = Bank.fmtShort(Math.max(0, snap.balance - snap.lockedBet));
    if (Bank.isBankrupt(snap) && state.phase === 'idle') {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        _bustTimer = setTimeout(() => {
          _bustTimer = null;
          if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
        }, 1200);
      }
    } else if (_bustTimer) {
      clearTimeout(_bustTimer); _bustTimer = null;
    }
  }
  Bank.subscribe(refreshHud);

  // ── Bet-Input ────────────────────────────────────────────────────────────
  function parseBet(s) {
    let t = String(s || '').trim().replace(/\s|€/g, '');
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(t);
    return isFinite(n) ? n : NaN;
  }
  function formatBet(eur) {
    return eur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function readBet() {
    const n = parseBet(dom.betInput.value);
    if (isNaN(n) || n < CFG.minBetEur) return CFG.minBetEur;
    return Math.min(CFG.maxBetEur, Math.round(n * 100) / 100);
  }
  function writeBet(eur) {
    state.betEur = Math.max(CFG.minBetEur, Math.min(CFG.maxBetEur, eur));
    dom.betInput.value = formatBet(state.betEur);
  }

  // ── Karten-Render ────────────────────────────────────────────────────────
  function renderCard(card) {
    if (!card) return;
    dom.rankTop.textContent = rankLabel(card.v);
    dom.rankBot.textContent = rankLabel(card.v);
    dom.suit.textContent    = SUITS[card.suit];
    dom.card.classList.toggle('red',   SUIT_RED.has(card.suit));
    dom.card.classList.toggle('black', !SUIT_RED.has(card.suit));
  }
  function flipCard(newCard, complete) {
    state.phase = 'flipping';
    setControlsDisabled(true);
    dom.card.classList.add('flip');
    setTimeout(() => {
      renderCard(newCard);
      state.currentCard = newCard;
      dom.card.classList.remove('flip');
    }, CFG.FLIP_MS / 2);
    setTimeout(() => complete && complete(), CFG.FLIP_MS);
  }

  // ── Pick-Multiplikatoren rendern ─────────────────────────────────────────
  function renderPickButtons() {
    const v = state.currentCard.v;
    const mh = multForHigher(v);
    const ml = multForLower(v);
    const ph = probHigherStrict(v);
    const pl = probLowerStrict(v);
    dom.multHigher.textContent = ph > 0 ? mh.toFixed(2) + '×' : '—';
    dom.multLower.textContent  = pl > 0 ? ml.toFixed(2) + '×' : '—';
    dom.probHigher.textContent = (ph * 100).toFixed(2).replace('.', ',') + ' %';
    dom.probLower.textContent  = (pl * 100).toFixed(2).replace('.', ',') + ' %';
    dom.btnHigher.querySelector('.lbl').textContent = 'Höher als ' + rankLabel(v);
    dom.btnLower.querySelector('.lbl').textContent = 'Niedriger als ' + rankLabel(v);
    if (state.phase === 'playing') {
      dom.btnHigher.disabled = ph <= 0;
      dom.btnLower.disabled = pl <= 0;
    }
  }

  function renderMultDisplay() {
    const text = state.multiplier.toFixed(2) + '×';
    dom.mult.textContent = text;
    dom.bigMult.textContent = text;
    dom.potential.textContent = Bank.fmtShort(Math.floor(state.betCents * state.multiplier));
  }

  function renderHistory() {
    dom.history.innerHTML = '';
    if (!state.history.length) {
      dom.history.innerHTML = '<div style="font-size:12px;color:var(--muted);font-weight:600;align-self:center;">Noch nichts gespielt.</div>';
      return;
    }
    // Maximal letzte 16, neueste rechts
    const visible = state.history.slice(-16);
    visible.forEach(h => {
      const el = document.createElement('div');
      if (h.skip) {
        el.className = 'hl-mini-card skip';
        el.textContent = '⏭';
      } else {
        el.className = 'hl-mini-card' + (SUIT_RED.has(h.suit) ? ' red' : '');
        const top = document.createElement('div');
        top.textContent = rankLabel(h.v);
        const mid = document.createElement('div');
        mid.className = 'mini-suit';
        mid.textContent = SUITS[h.suit];
        el.append(top, mid);
        if (typeof h.correct === 'boolean') {
          const badge = document.createElement('div');
          badge.className = 'mini-badge ' + (h.correct ? 'win' : 'lose');
          badge.textContent = h.correct ? '✓' : '✕';
          el.appendChild(badge);
        }
      }
      dom.history.appendChild(el);
    });
  }

  // ── UI-State ─────────────────────────────────────────────────────────────
  function setControlsDisabled(d) {
    dom.btnHigher.disabled = d;
    dom.btnLower.disabled  = d;
    dom.btnSkip.disabled   = d;
    dom.btnCashout.disabled = d;
  }
  function updateUiForPhase() {
    if (state.phase === 'idle') {
      dom.btnStart.style.display = '';
      dom.btnStart.disabled = false;
      dom.btnCashout.style.display = 'none';
      dom.btnCashout.disabled = false;
      dom.btnHigher.disabled = true;
      dom.btnLower.disabled  = true;
      dom.btnSkip.disabled   = true;
      dom.betInput.disabled = false;
      dom.btnHalf.disabled  = false;
      dom.btnDouble.disabled = false;
      dom.btnMax.disabled   = false;
    } else if (state.phase === 'playing') {
      dom.btnStart.style.display = 'none';
      dom.btnCashout.style.display = state.picksMade > 0 ? '' : 'none';
      dom.btnCashout.disabled = state.picksMade === 0;
      dom.btnHigher.disabled = probHigherStrict(state.currentCard.v) <= 0;
      dom.btnLower.disabled  = probLowerStrict(state.currentCard.v) <= 0;
      dom.btnSkip.disabled   = false;
      dom.betInput.disabled = true;
      dom.btnHalf.disabled  = true;
      dom.btnDouble.disabled = true;
      dom.btnMax.disabled   = true;
    }
  }

  // ── Banner ──────────────────────────────────────────────────────────────
  let _bannerTimer = 0;
  function showBanner(msg, kind, persist) {
    clearTimeout(_bannerTimer);
    dom.banner.textContent = msg;
    dom.banner.className = 'hl-banner show ' + (kind || '');
    if (!persist) _bannerTimer = setTimeout(() => dom.banner.classList.remove('show'), 2200);
  }
  function hideBanner() { clearTimeout(_bannerTimer); dom.banner.classList.remove('show'); }

  // ── Spiel-Aktionen ───────────────────────────────────────────────────────
  function startRound() {
    if (state.phase !== 'idle') return;
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { showToast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { showToast('Lock fehlgeschlagen.', 'danger'); return; }
    state.betCents = cents;
    state.multiplier = 1.0;
    state.picksMade = 0;
    state.history = [];
    state.currentCard = drawRandomCard();
    state.phase = 'playing';
    renderCard(state.currentCard);
    renderPickButtons();
    renderMultDisplay();
    renderHistory();
    hideBanner();
    updateUiForPhase();
  }

  function pick(direction) {
    if (state.phase !== 'playing') return;
    const seq = ++state.actionSeq;
    const oldCard = state.currentCard;
    const useMult = direction === 'higher' ? multForHigher(oldCard.v) : multForLower(oldCard.v);
    if (useMult <= 0) return;
    const newCard = drawRandomCard();
    const correct = Rules.isCorrectGuess(oldCard.v, newCard.v, direction);
    const oldLabel = rankLabel(oldCard.v);
    const newLabel = rankLabel(newCard.v);

    flipCard(newCard, () => {
      if (seq !== state.actionSeq) return;
      state.history.push({ v: newCard.v, suit: newCard.suit, correct, previousV: oldCard.v, direction });
      if (correct) {
        state.multiplier *= useMult;
        state.picksMade += 1;
        renderPickButtons();
        renderMultDisplay();
        renderHistory();
        state.phase = 'playing';
        updateUiForPhase();
        showBanner(`${newLabel} ist ${direction === 'higher' ? 'höher' : 'niedriger'} als ${oldLabel} · Richtig`, 'win');
      } else {
        // Verloren – Einsatz weg.
        Bank.settle(state.betCents, 0);
        Hist.record({
          game: 'hilo',
          betCents: state.betCents,
          payoutCents: 0,
          deltaCents: -state.betCents,
          balanceAfter: Bank.snapshot().balance,
          result: 'lose',
        });
        renderPickButtons();
        renderMultDisplay();
        renderHistory();
        state.phase = 'idle';
        state.picksMade = 0;
        state.multiplier = 1.0;
        state.betCents = 0;
        updateUiForPhase();
        refreshHud();
        const result = newCard.v === oldCard.v
          ? `${newLabel} = ${oldLabel} · Gleichstand verliert`
          : `${newLabel} ist ${newCard.v > oldCard.v ? 'höher' : 'niedriger'} als ${oldLabel} · ${direction === 'higher' ? 'Höher' : 'Niedriger'} war falsch`;
        showBanner(result, 'lose');
      }
    });
  }

  function skipCard() {
    if (state.phase !== 'playing') return;
    const seq = ++state.actionSeq;
    const newCard = drawRandomCard();
    state.history.push({ skip: true, v: newCard.v, suit: newCard.suit });
    flipCard(newCard, () => {
      if (seq !== state.actionSeq) return;
      state.phase = 'playing';
      renderPickButtons();
      renderHistory();
      updateUiForPhase();
      showBanner('Karte übersprungen', 'gold');
    });
  }

  function cashoutRound() {
    if (state.phase !== 'playing' || state.picksMade === 0) return;
    const payout = Math.floor(state.betCents * state.multiplier);
    Bank.settle(state.betCents, payout);
    const delta = payout - state.betCents;
    Hist.record({
      game: 'hilo',
      betCents: state.betCents,
      payoutCents: payout,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : delta === 0 ? 'push' : 'lose',
    });
    showBanner('💰 Gesichert mit ×' + state.multiplier.toFixed(2) + ' · +' + Bank.fmtShort(Math.max(0, delta)), 'gold', true);
    state.phase = 'idle';
    state.picksMade = 0;
    state.multiplier = 1.0;
    state.betCents = 0;
    renderMultDisplay();
    updateUiForPhase();
  }

  // ── Toast ───────────────────────────────────────────────────────────────
  let toastTimer = 0;
  function showToast(msg, kind) {
    clearTimeout(toastTimer);
    dom.toast.textContent = msg;
    dom.toast.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    toastTimer = setTimeout(() => dom.toast.classList.remove('show'), 2200);
  }

  // ── Overlay-Helper ──────────────────────────────────────────────────────
  function openOverlay(id) {
    const ov = document.getElementById(id);
    ov.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('visible')));
    ov.setAttribute('aria-hidden', 'false');
  }
  function closeOverlay(id) {
    const ov = document.getElementById(id);
    ov.classList.remove('visible');
    setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280);
    ov.setAttribute('aria-hidden', 'true');
  }
  document.querySelectorAll('.casino-overlay').forEach(ov => {
    ov.addEventListener('click', e => {
      if (e.target === ov) { ov.classList.remove('visible'); setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280); ov.setAttribute('aria-hidden', 'true'); }
    });
  });

  // ── Cashout-Modal (analog zu wheel/craps) ────────────────────────────────
  function renderCashoutAccountState() {
    const acc = window.SpioniroAccount;
    const isIn = acc && acc.isLoggedIn();
    const info = $('cashoutAccountInfo');
    const no = $('cashoutNoAccount');
    const loginBtn = $('cashoutLogin');
    const confirmBtn = $('cashoutConfirm');
    if (isIn) {
      info.style.display = '';
      no.style.display = 'none';
      loginBtn.style.display = 'none';
      confirmBtn.style.display = '';
      $('cashoutAmount').style.display = '';
      document.querySelector('#cashoutOverlay .casino-cashout-question').style.display = '';
      $('cashoutCancel').textContent = 'Abbrechen';
      const name = acc.getDisplayName() || acc.getUsername();
      const badge = (acc.badgeHtml && acc.badgeRole) ? acc.badgeHtml(acc.badgeRole()) : '';
      $('cashoutAccountName').innerHTML = String(name || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])) + badge;
    } else {
      info.style.display = 'none';
      no.style.display = '';
      loginBtn.style.display = '';
      confirmBtn.style.display = 'none';
      $('cashoutAmount').style.display = 'none';
      document.querySelector('#cashoutOverlay .casino-cashout-question').style.display = 'none';
      $('cashoutCancel').textContent = 'Zurück';
    }
  }
  $('btnCashout').addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { showToast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || state.phase !== 'idle') { showToast('Beende die Runde zuerst.', 'danger'); return; }
    $('cashoutAmount').textContent = Bank.fmtShort(snap.balance);
    renderCashoutAccountState();
    openOverlay('cashoutOverlay');
  });
  $('cashoutCancel').addEventListener('click', () => closeOverlay('cashoutOverlay'));
  $('cashoutLogin').addEventListener('click', () => { closeOverlay('cashoutOverlay'); if (window.SpioniroAccountUI) window.SpioniroAccountUI.open(); });
  $('cashoutConfirm').addEventListener('click', async () => {
    const acc = window.SpioniroAccount;
    if (!acc || !acc.isLoggedIn()) { showToast('Bitte einloggen.', 'danger'); return; }
    const name = acc.getDisplayName() || acc.getUsername();
    const snap = Bank.snapshot();
    const btn = $('cashoutConfirm');
    btn.disabled = true; btn.textContent = 'Sende…';
    let ok = false;
    try { await LB.submit(name, snap.balance); ok = true; } catch (_) {}
    Bank.cashOut(); Hist.clear();
    closeOverlay('cashoutOverlay');
    btn.disabled = false; btn.textContent = 'Eintragen';
    showToast(ok ? '🎉 Eingetragen mit ' + Bank.fmtShort(snap.balance) : 'Cashout ohne Leaderboard', ok ? 'success' : 'danger');
    refreshHud();
  });
  if (window.SpioniroAccount) window.SpioniroAccount.onChange(renderCashoutAccountState);

  // ── Leaderboard mit Tabs ─────────────────────────────────────────────────
  let lbRows = [];
  let lbTab = 'new';
  function renderLbTab() {
    const box = $('leaderboardBox');
    const filtered = lbRows.filter(r => lbTab === 'new' ? r.verified : !r.verified).slice(0, 50);
    if (!filtered.length) {
      box.innerHTML = '<div class="casino-lb-empty">' +
        (lbTab === 'new' ? 'Noch keine Cashouts mit Account.' : 'Keine alten Rekorde.') + '</div>';
      return;
    }
    box.innerHTML = filtered.map((r, i) => {
      const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
      return '<div class="casino-lb-row ' + cls + '">' +
        '<div class="casino-lb-pos">' + (i + 1) + '</div>' +
        '<div class="casino-lb-name">' + LB.renderName(r) + '</div>' +
        '<div class="casino-lb-balance">' + Bank.fmtShort(r.balance) + '</div>' +
      '</div>';
    }).join('');
  }
  async function loadLb() {
    const box = $('leaderboardBox');
    box.innerHTML = '<div class="casino-lb-empty">Lade…</div>';
    try { lbRows = await LB.fetchTop(200); renderLbTab(); }
    catch (e) { box.innerHTML = '<div class="casino-lb-empty">Leaderboard nicht erreichbar.</div>'; }
  }
  document.querySelectorAll('#lbTabs [data-lb-tab]').forEach(b => b.addEventListener('click', () => {
    lbTab = b.dataset.lbTab;
    document.querySelectorAll('#lbTabs [data-lb-tab]').forEach(x => {
      const on = x.dataset.lbTab === lbTab;
      x.classList.toggle('on', on);
      x.style.background = on ? 'var(--casino-gold,#c8a050)' : 'transparent';
      x.style.color = on ? '#1a1408' : 'var(--muted)';
    });
    renderLbTab();
  }));
  $('btnLeaderboard').addEventListener('click', () => { openOverlay('leaderboardOverlay'); loadLb(); });
  $('leaderboardClose').addEventListener('click', () => closeOverlay('leaderboardOverlay'));

  // ── Theme-Settings ───────────────────────────────────────────────────────
  const FAMILIES = ['neutral','pastel','mint','peach','sky'];
  const THEME_MATRIX = {
    'neutral:dark':'dark','neutral:light':'light',
    'pastel:light':'pastel','pastel:dark':'pastel-dark',
    'mint:light':'mint','mint:dark':'mint-dark',
    'peach:light':'peach','peach:dark':'peach-dark',
    'sky:light':'sky','sky:dark':'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode')||'dark'; curFamily = localStorage.getItem('spyFamily')||'neutral'; } catch (_) {}
  if (!['light','dark'].includes(curMode)) curMode = 'dark';
  if (!FAMILIES.includes(curFamily)) curFamily = 'neutral';
  function applyTheme(mode, family) {
    const key = THEME_MATRIX[family + ':' + mode] || 'dark';
    document.documentElement.setAttribute('data-theme', key);
    try { localStorage.setItem('spyMode', mode); localStorage.setItem('spyFamily', family); localStorage.setItem('spyTheme', key); } catch (_) {}
    curMode = mode; curFamily = family;
    document.querySelectorAll('#settingsModeToggle button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    document.querySelectorAll('.casino-theme-chip').forEach(b => b.classList.toggle('active', b.dataset.family === family));
  }
  applyTheme(curMode, curFamily);
  document.querySelectorAll('#settingsModeToggle button').forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.mode, curFamily)));
  document.querySelectorAll('.casino-theme-chip').forEach(b => b.addEventListener('click', () => applyTheme(curMode, b.dataset.family)));

  $('btnSettings').addEventListener('click', () => openOverlay('settingsOverlay'));
  $('settingsClose').addEventListener('click', () => closeOverlay('settingsOverlay'));
  $('btnInfo').addEventListener('click', () => openOverlay('infoOverlay'));
  $('infoClose').addEventListener('click', () => closeOverlay('infoOverlay'));
  $('btnAccount').addEventListener('click', () => { if (window.SpioniroAccountUI) window.SpioniroAccountUI.open(); });

  // Reset-Run
  $('btnResetRun').addEventListener('click', () => {
    $('resetBalancePreview').textContent = Bank.fmtShort(Bank.snapshot().balance);
    closeOverlay('settingsOverlay');
    setTimeout(() => openOverlay('resetConfirmOverlay'), 280);
  });
  $('resetCancel').addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  $('resetConfirm').addEventListener('click', () => {
    if (state.phase !== 'idle') {
      try { Bank.unlockAll(); } catch (_) {}
      state.phase = 'idle'; state.betCents = 0; state.multiplier = 1.0; state.picksMade = 0;
    }
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    state.currentCard = drawRandomCard();
    renderCard(state.currentCard);
    renderPickButtons();
    renderMultDisplay();
    renderHistory();
    updateUiForPhase();
    showToast('Neuer Run mit 1.000 €', 'success');
  });
  $('bustRestart').addEventListener('click', () => {
    Bank.softReset();
    closeOverlay('bustOverlay');
    refreshHud();
  });

  // ── Bet-Input-Wires ──────────────────────────────────────────────────────
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => {
    const s = Bank.snapshot();
    writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100))));
  });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur',   () => writeBet(readBet()));

  // ── Spiel-Wires ──────────────────────────────────────────────────────────
  dom.btnStart.addEventListener('click', startRound);
  dom.btnHigher.addEventListener('click', () => pick('higher'));
  dom.btnLower.addEventListener('click',  () => pick('lower'));
  dom.btnSkip.addEventListener('click',  skipCard);
  dom.btnCashout.addEventListener('click', cashoutRound);

  // Online-Counter
  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');

  // ── Init ────────────────────────────────────────────────────────────────
  refreshHud();
  writeBet(state.betEur);
  renderCard(state.currentCard);
  renderPickButtons();
  renderMultDisplay();
  renderHistory();
  updateUiForPhase();
})();
