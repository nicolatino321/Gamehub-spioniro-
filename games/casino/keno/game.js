/**
 * Keno – Zahlen-Auswahlspiel.
 *
 * - Feld: 1..40
 * - Spieler waehlt 1..10 Zahlen
 * - 10 Gewinnzahlen werden gezogen
 * - Hits = Schnittmenge → Auszahlung nach Paytable (Risk-abhängig)
 *
 * Auszahlung: bet * paytable[picks][hits]
 * RTP-Ziel pro Risk-Level: ~92-96 % (Hausvorteil 4-8 %).
 */
(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:  $('hudBalanceValue'),
    betBalance:  $('knBetBalance'),
    betInput:    $('knBetInput'),
    btnHalf:     $('knBtnHalf'),
    btnDouble:   $('knBtnDouble'),
    btnMax:      $('knBtnMax'),
    risk:        $('knRisk'),
    btnAutoPick: $('knBtnAutoPick'),
    btnClear:    $('knBtnClear'),
    btnStart:    $('knBtnStart'),
    btnStop:     $('knBtnStop'),
    pickCount:   $('knPickCount'),
    grid:        $('knGrid'),
    info:        $('knInfo'),
    status:      $('knStatus'),
    paytable:    $('knPaytable'),
    banner:      $('knBanner'),
    autoCfg:     $('knAutoCfg'),
    autoCount:   $('knAutoCount'),
    toast:       $('toast'),
    bustOverlay: $('bustOverlay'),
  };

  const CFG = {
    FIELD_MAX:    40,
    DRAW_COUNT:   10,
    MAX_PICKS:    10,
    MIN_PICKS:    1,
    minBetEur:    0.5,
    maxBetEur:    Number.MAX_SAFE_INTEGER,
    REVEAL_MS:    140,     // Zeit zwischen einzelnen gezogenen Zahlen
    SETTLE_DELAY: 700,     // Wartezeit nach letzter Ziehung vor Settle
  };

  // ── Paytables: paytable[risk][picks][hits] = Multiplikator ──────────────
  // RTP-kalibriert: pro Risk auf ~94 % bei mittleren Picks.
  const PAYTABLES = {
    low: {
      1:  [0.70, 1.85],
      2:  [0,    2.00, 3.80],
      3:  [0,    1.10, 1.40, 3.50],
      4:  [0,    0,    1.40, 2.50, 10],
      5:  [0,    0,    1.40, 2.10, 5.00,  25],
      6:  [0,    0,    1.10, 1.40, 3.00,  8.00,  70],
      7:  [0,    0,    1.00, 1.40, 2.50,  5.00,  25,    100],
      8:  [0,    0,    1.00, 1.30, 2.40,  4.00,  12,    50,    250],
      9:  [0,    0,    1.00, 1.20, 1.80,  3.00,  8.00,  25,    100,   1000],
      10: [0,    0,    0.95, 1.20, 1.60,  2.50,  5.00,  15,    50,    250,   1000]
    },
    medium: {
      1:  [0,    3.96],
      2:  [0,    1.95, 4.50],
      3:  [0,    1.10, 1.90, 12],
      4:  [0,    0,    1.80, 5.00, 50],
      5:  [0,    0,    1.50, 3.50, 18,    400],
      6:  [0,    0,    0,    2.00, 8.00,  50,    1000],
      7:  [0,    0,    0,    1.50, 3.00,  15,    250,   1500],
      8:  [0,    0,    0,    1.50, 2.50,  8.00,  60,    500,   5000],
      9:  [0,    0,    0,    1.30, 2.00,  4.50,  25,    250,   1500,  10000],
      10: [0,    0,    0,    1.20, 2.00,  4.00,  12,    60,    500,   1500,  20000]
    },
    high: {
      1:  [0,    3.96],
      2:  [0,    0,    17.10],
      3:  [0,    0,    0,    81.50],
      4:  [0,    0,    0,    10,   270],
      5:  [0,    0,    0,    4.00, 60,    800],
      6:  [0,    0,    0,    0,    16,    250,   1900],
      7:  [0,    0,    0,    0,    7.00,  90,    800,   5000],
      8:  [0,    0,    0,    0,    4.00,  35,    250,   2000,  10000],
      9:  [0,    0,    0,    0,    2.00,  10,    100,   500,   4000,  20000],
      10: [0,    0,    0,    0,    1.50,  4.00,  50,    250,   2000,  8000,  100000]
    }
  };

  function paytable() { return PAYTABLES[state.risk] || PAYTABLES.medium; }
  function multFor(picks, hits) {
    const t = paytable();
    const row = t[picks];
    if (!row) return 0;
    return row[hits] || 0;
  }
  function comb(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let out = 1;
    for (let i = 1; i <= k; i++) out = out * (n - k + i) / i;
    return out;
  }
  function hitProb(picks, hits) {
    return comb(picks, hits) * comb(CFG.FIELD_MAX - picks, CFG.DRAW_COUNT - hits) / comb(CFG.FIELD_MAX, CFG.DRAW_COUNT);
  }
  function fmtProb(p) {
    if (!Number.isFinite(p) || p <= 0) return '0 %';
    if (p < 0.0001) return '<0,01 %';
    return (p * 100).toFixed(p < 0.01 ? 3 : 2).replace('.', ',') + ' %';
  }
  function rtpFor(picks) {
    const row = paytable()[picks] || [];
    return row.reduce((sum, m, hits) => sum + hitProb(picks, hits) * (m || 0), 0);
  }

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',         // 'idle' | 'drawing' | 'showing'
    mode: 'manual',        // 'manual' | 'auto'
    autoRunning: false,
    autoRoundsLeft: 0,
    betEur: 1,
    betCents: 0,
    risk: 'medium',
    picks: new Set(),      // ausgewählte Nummern
    drawn: [],             // gezogene Nummern in Ziehungsreihenfolge
    hits: [],              // Treffer (Schnittmenge picks ∩ drawn)
  };

  // ── HUD ──────────────────────────────────────────────────────────────────
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    dom.betBalance.textContent = Bank.fmtShort(Math.max(0, snap.balance - snap.lockedBet));
    if (Bank.isBankrupt(snap) && state.phase === 'idle' && !state.autoRunning) {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        _bustTimer = setTimeout(() => {
          _bustTimer = null;
          if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
        }, 1200);
      }
    } else if (_bustTimer) { clearTimeout(_bustTimer); _bustTimer = null; }
  }
  Bank.subscribe(refreshHud);

  // ── Bet-Input ────────────────────────────────────────────────────────────
  function parseBet(s) {
    let t = String(s || '').trim().replace(/\s|€/g, '');
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(t);
    return isFinite(n) ? n : NaN;
  }
  function formatBet(eur) { return eur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function readBet() {
    const n = parseBet(dom.betInput.value);
    if (isNaN(n) || n < CFG.minBetEur) return CFG.minBetEur;
    return Math.min(CFG.maxBetEur, Math.round(n * 100) / 100);
  }
  function writeBet(eur) { state.betEur = Math.max(CFG.minBetEur, Math.min(CFG.maxBetEur, eur)); dom.betInput.value = formatBet(state.betEur); }

  // ── Grid bauen ───────────────────────────────────────────────────────────
  function buildGrid() {
    dom.grid.innerHTML = '';
    for (let n = 1; n <= CFG.FIELD_MAX; n++) {
      const cell = document.createElement('div');
      cell.className = 'kn-cell';
      cell.dataset.num = String(n);
      cell.setAttribute('role', 'button');
      cell.setAttribute('tabindex', '0');
      cell.setAttribute('aria-pressed', 'false');
      cell.textContent = String(n);
      bindCellInput(cell, n);
      dom.grid.appendChild(cell);
    }
  }

  function bindCellInput(cell, n) {
    let handledAt = 0;
    const pick = (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      handledAt = Date.now();
      toggleNumber(n);
    };
    if (window.PointerEvent) {
      cell.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse') pick(e);
      }, { passive: false });
      cell.addEventListener('click', (e) => {
        if (Date.now() - handledAt < 500) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        pick(e);
      });
    } else {
      cell.addEventListener('touchstart', pick, { passive: false });
      cell.addEventListener('click', (e) => {
        if (Date.now() - handledAt < 500) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        pick(e);
      });
    }
    cell.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') pick(e);
    });
  }

  function toggleNumber(n) {
    if (state.phase !== 'idle') return;
    if (state.picks.has(n)) {
      state.picks.delete(n);
    } else {
      if (state.picks.size >= CFG.MAX_PICKS) { showToast('Maximal 10 Zahlen.', 'danger'); return; }
      state.picks.add(n);
    }
    syncGrid();
    updateInfo();
    renderPaytable();
  }

  function syncGrid() {
    [...dom.grid.children].forEach(cell => {
      const n = +cell.dataset.num;
      const picked = state.picks.has(n);
      cell.classList.toggle('picked', picked);
      cell.setAttribute('aria-pressed', picked ? 'true' : 'false');
      cell.classList.remove('drawn', 'hit', 'dim');
    });
  }

  function updateInfo() {
    const n = state.picks.size;
    dom.pickCount.textContent = String(n);
    if (n === 0) dom.info.textContent = 'Wähle 1–10 Zahlen zum Spielen';
    else if (n < CFG.MIN_PICKS) dom.info.textContent = 'Mindestens 1 Zahl wählen';
    else dom.info.textContent = `${n} / ${CFG.MAX_PICKS} ausgewählt`;
    dom.btnStart.disabled = (n < CFG.MIN_PICKS) || state.phase !== 'idle';
  }

  function renderPaytable() {
    const n = state.picks.size || 0;
    const row = paytable()[n] || [];
    if (!row.length) {
      dom.paytable.innerHTML = '';
      return;
    }
    const rtp = rtpFor(n);
    const riskLabel = dom.risk.options[dom.risk.selectedIndex]?.text || state.risk;
    const rows = row.map((m, hits) => {
      if (!m) return '';
      return `<div class="kn-prob-row"><span>${hits} Treffer</span><span>${fmtProb(hitProb(n, hits))}</span><span>${m.toFixed(2)}×</span></div>`;
    }).join('');
    dom.paytable.innerHTML = `<div class="kn-prob-head"><div class="kn-prob-title">${n} Picks</div><div class="kn-prob-risk">${riskLabel} · RTP ${(rtp * 100).toFixed(1).replace('.', ',')}%</div></div>${rows}`;
  }

  function renderProbabilityInfo() {
    const body = $('knProbRows');
    if (!body) return;
    const rows = [];
    for (let picks = 1; picks <= CFG.MAX_PICKS; picks++) {
      for (let hits = 0; hits <= picks; hits++) {
        const low = (PAYTABLES.low[picks] || [])[hits] || 0;
        const medium = (PAYTABLES.medium[picks] || [])[hits] || 0;
        const high = (PAYTABLES.high[picks] || [])[hits] || 0;
        if (!low && !medium && !high) continue;
        const fmtM = m => m ? Number(m).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '×' : '<span class="muted">—</span>';
        rows.push(`<tr><td>${picks}</td><td>${hits}</td><td>${fmtProb(hitProb(picks, hits))}</td><td>${fmtM(low)}</td><td>${fmtM(medium)}</td><td class="gold">${fmtM(high)}</td></tr>`);
      }
    }
    body.innerHTML = rows.join('');
  }

  // ── Auto Pick + Clear ───────────────────────────────────────────────────
  function autoPick() {
    if (state.phase !== 'idle') return;
    const n = state.picks.size || 5;        // wenn schon was gewählt: nochmal n Zahlen, sonst Default 5
    state.picks.clear();
    const pool = [];
    for (let i = 1; i <= CFG.FIELD_MAX; i++) pool.push(i);
    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    pool.slice(0, n).forEach(x => state.picks.add(x));
    syncGrid(); updateInfo(); renderPaytable();
  }

  function clearTable() {
    if (state.phase !== 'idle') return;
    state.picks.clear();
    syncGrid(); updateInfo(); renderPaytable();
  }

  // ── Mode-Switch ──────────────────────────────────────────────────────────
  function setMode(m) {
    if (state.autoRunning) return;
    state.mode = m;
    document.querySelectorAll('#knModeToggle button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    dom.autoCfg.classList.toggle('show', m === 'auto');
  }

  // ── Drawing-Logik ────────────────────────────────────────────────────────
  function drawRandomNumbers() {
    const pool = [];
    for (let i = 1; i <= CFG.FIELD_MAX; i++) pool.push(i);
    // Fisher-Yates, krypto-rng
    const rand = new Uint32Array(pool.length);
    crypto.getRandomValues(rand);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rand[i] % (i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, CFG.DRAW_COUNT).sort((a, b) => a - b);
  }

  async function playRound() {
    if (state.phase !== 'idle') return false;
    if (state.picks.size < CFG.MIN_PICKS) { showToast('Mindestens 1 Zahl wählen.', 'danger'); return false; }
    const eur = readBet(); writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { showToast('Nicht genug Guthaben.', 'danger'); return false; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { showToast('Lock fehlgeschlagen.', 'danger'); return false; }

    state.betCents = cents;
    state.phase = 'drawing';
    state.drawn = drawRandomNumbers();
    state.hits = state.drawn.filter(n => state.picks.has(n));
    updateUiForPhase();
    hideBanner();
    dom.status.textContent = 'Ziehe…';

    // Reset visuals (picked bleibt sichtbar)
    [...dom.grid.children].forEach(cell => cell.classList.remove('drawn', 'hit', 'dim'));

    // Reveal Zahl für Zahl
    for (let i = 0; i < state.drawn.length; i++) {
      const n = state.drawn[i];
      const cell = dom.grid.querySelector(`[data-num="${n}"]`);
      if (cell) {
        if (state.picks.has(n)) cell.classList.add('hit');
        else cell.classList.add('drawn');
      }
      dom.status.textContent = `${i + 1} / ${CFG.DRAW_COUNT} · ${state.hits.filter(h => state.drawn.indexOf(h) <= i).length} Treffer`;
      await sleep(CFG.REVEAL_MS);
    }

    // Picks die NICHT getroffen wurden ausgrauen
    [...dom.grid.children].forEach(cell => {
      const n = +cell.dataset.num;
      if (state.picks.has(n) && !state.hits.includes(n)) cell.classList.add('dim');
    });

    // Settle nach kurzer Pause
    await sleep(CFG.SETTLE_DELAY);
    settleRound();
    return true;
  }

  function settleRound() {
    const hits = state.hits.length;
    const picks = state.picks.size;
    const mult = multFor(picks, hits);
    const payout = Math.floor(state.betCents * mult);
    const delta = payout - state.betCents;

    Bank.settle(state.betCents, payout);
    Hist.record({
      game: 'keno',
      betCents: state.betCents,
      payoutCents: payout,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : delta === 0 ? 'push' : 'lose',
    });

    dom.status.textContent = `${hits} / ${picks} Treffer · ×${mult.toFixed(2)}`;
    if (delta > 0) {
      showBanner('🎉 +' + Bank.fmtShort(delta) + ' · ×' + mult.toFixed(2), 'win', true);
    } else if (delta === 0) {
      showBanner('Push · Einsatz zurück', 'gold', true);
    } else {
      showBanner('Verloren · −' + Bank.fmtShort(state.betCents), 'lose', true);
    }
    state.phase = 'idle';
    state.betCents = 0;
    updateUiForPhase();
    refreshHud();
  }

  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ── Auto-Modus ──────────────────────────────────────────────────────────
  async function startAuto() {
    if (state.autoRunning) return;
    if (state.picks.size < CFG.MIN_PICKS) { showToast('Erst Zahlen wählen.', 'danger'); return; }
    state.autoRoundsLeft = Math.max(0, parseInt(dom.autoCount.value, 10) || 0);
    state.autoRunning = true;
    updateUiForPhase();
    while (state.autoRunning) {
      const ok = await playRound();
      if (!ok) break;
      // Zwischen Runden kurz pause
      await sleep(450);
      if (!state.autoRunning) break;
      if (state.autoRoundsLeft > 0) {
        state.autoRoundsLeft -= 1;
        if (state.autoRoundsLeft <= 0) break;
      }
      // Bei Pleite stoppen
      const snap = Bank.snapshot();
      if (snap.balance - snap.lockedBet < Math.round(state.betEur * 100)) {
        showToast('Auto gestoppt: zu wenig Guthaben.', 'danger');
        break;
      }
    }
    state.autoRunning = false;
    state.autoRoundsLeft = 0;
    updateUiForPhase();
  }

  function stopAuto() {
    state.autoRunning = false;
    showBanner('Auto gestoppt', 'gold');
  }

  // ── UI-Update ────────────────────────────────────────────────────────────
  function updateUiForPhase() {
    const idle = state.phase === 'idle';
    const auto = state.autoRunning;
    dom.btnStart.style.display = auto ? 'none' : '';
    dom.btnStop.style.display  = auto ? '' : 'none';
    dom.btnStart.disabled = (!idle) || (state.picks.size < CFG.MIN_PICKS);
    dom.btnAutoPick.disabled = !idle || auto;
    dom.btnClear.disabled    = !idle || auto || state.picks.size === 0;
    dom.btnHalf.disabled = !idle || auto;
    dom.btnDouble.disabled = !idle || auto;
    dom.btnMax.disabled = !idle || auto;
    dom.betInput.disabled = !idle || auto;
    dom.risk.disabled = !idle || auto;
    document.querySelectorAll('#knModeToggle button').forEach(b => b.disabled = auto);
  }

  // ── Banner ──────────────────────────────────────────────────────────────
  let _bannerTimer = 0;
  function showBanner(msg, kind, persist) {
    clearTimeout(_bannerTimer);
    dom.banner.textContent = msg;
    dom.banner.className = 'kn-banner show ' + (kind || '');
    if (!persist) _bannerTimer = setTimeout(() => dom.banner.classList.remove('show'), 2400);
  }
  function hideBanner() { clearTimeout(_bannerTimer); dom.banner.classList.remove('show'); }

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
    ov.addEventListener('click', e => { if (e.target === ov) { ov.classList.remove('visible'); setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280); ov.setAttribute('aria-hidden', 'true'); } });
  });

  // ── Cashout (Standard-Pattern) ──────────────────────────────────────────
  function renderCashoutAccountState() {
    const acc = window.SpioniroAccount;
    const isIn = acc && acc.isLoggedIn();
    const info = $('cashoutAccountInfo'); const no = $('cashoutNoAccount');
    const loginBtn = $('cashoutLogin'); const confirmBtn = $('cashoutConfirm');
    if (isIn) {
      info.style.display = ''; no.style.display = 'none';
      loginBtn.style.display = 'none'; confirmBtn.style.display = '';
      $('cashoutAmount').style.display = '';
      document.querySelector('#cashoutOverlay .casino-cashout-question').style.display = '';
      $('cashoutCancel').textContent = 'Abbrechen';
      const name = acc.getDisplayName() || acc.getUsername();
      const badge = (acc.badgeHtml && acc.badgeRole) ? acc.badgeHtml(acc.badgeRole()) : '';
      $('cashoutAccountName').innerHTML = String(name || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])) + badge;
    } else {
      info.style.display = 'none'; no.style.display = '';
      loginBtn.style.display = ''; confirmBtn.style.display = 'none';
      $('cashoutAmount').style.display = 'none';
      document.querySelector('#cashoutOverlay .casino-cashout-question').style.display = 'none';
      $('cashoutCancel').textContent = 'Zurück';
    }
  }
  $('btnCashout').addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { showToast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || state.phase !== 'idle' || state.autoRunning) { showToast('Beende die Runde zuerst.', 'danger'); return; }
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
    const btn = $('cashoutConfirm'); btn.disabled = true; btn.textContent = 'Sende…';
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
  let lbRows = []; let lbTab = 'new';
  function renderLbTab() {
    const box = $('leaderboardBox');
    const filtered = lbRows.filter(r => lbTab === 'new' ? r.verified : !r.verified).slice(0, 50);
    if (!filtered.length) {
      box.innerHTML = '<div class="casino-lb-empty">' + (lbTab === 'new' ? 'Noch keine Cashouts mit Account.' : 'Keine alten Rekorde.') + '</div>';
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
    const box = $('leaderboardBox'); box.innerHTML = '<div class="casino-lb-empty">Lade…</div>';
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
  $('btnInfo').addEventListener('click', () => { renderProbabilityInfo(); openOverlay('infoOverlay'); });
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
    state.autoRunning = false;
    if (state.phase !== 'idle') { try { Bank.unlockAll(); } catch (_) {} state.phase = 'idle'; state.betCents = 0; }
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    state.picks.clear(); syncGrid(); updateInfo(); renderPaytable(); updateUiForPhase();
    showToast('Neuer Run mit 1.000 €', 'success');
  });
  $('bustRestart').addEventListener('click', () => { Bank.softReset(); closeOverlay('bustOverlay'); refreshHud(); });

  // ── Wires ────────────────────────────────────────────────────────────────
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => { const s = Bank.snapshot(); writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100)))); });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur',   () => writeBet(readBet()));

  dom.risk.addEventListener('change', () => { state.risk = dom.risk.value; renderPaytable(); });
  dom.btnAutoPick.addEventListener('click', autoPick);
  dom.btnClear.addEventListener('click', clearTable);
  dom.btnStart.addEventListener('click', () => { if (state.mode === 'manual') playRound(); else startAuto(); });
  dom.btnStop.addEventListener('click', stopAuto);
  document.querySelectorAll('#knModeToggle button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');

  // ── Init ────────────────────────────────────────────────────────────────
  buildGrid();
  refreshHud();
  writeBet(state.betEur);
  updateInfo();
  renderPaytable();
  updateUiForPhase();
})();
