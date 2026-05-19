/**
 * game.js – Mines-Glue: UI, Bank-Integration, Achievements.
 *
 * Trennung:
 *   • MinesMath          – reine Mathematik, RTP
 *   • MinesEngine        – Spiel-State (Board, Reveal, Cashout)
 *   • MinesAchievements  – persistente Stats & Achievement-Tracking
 *   • Bank/Hist/LB       – Casino-Shared
 *
 * Flow:
 *   1. Player wählt Einsatz / Boardgröße / Minen.
 *   2. Klick auf "Wetten" → lockBet + MinesEngine.createGame.
 *   3. Player klickt Felder. Sicher → multiplier hoch, Mine → lost.
 *   4. Player kann ab safeReveals≥1 cashen.
 *   5. Stats werden persistent (localStorage), Achievements toasten.
 */

(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;
  const MM   = window.MinesMath;
  const ME   = window.MinesEngine;
  const MA   = window.MinesAchievements;

  Bank.init();
  if (Bank.snapshot().balance <= 0) Bank.softReset();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:   $('hudBalanceValue'),
    grid:         $('mnGrid'),
    banner:       $('mnBanner'),
    betInput:     $('mnBetInput'),
    betBalance:   $('mnBetBalance'),
    btnHalf:      $('mnBtnHalf'),
    btnDouble:    $('mnBtnDouble'),
    sizeSelect:   $('mnSize'),
    minesInput:   $('mnMinesInput'),
    minesSlider:  $('mnMinesSlider'),
    minesRange:   $('mnMinesRange'),
    mult:         $('mnMult'),
    potential:    $('mnPotential'),
    btnStart:     $('mnBtnStart'),
    btnAchievements: $('mnBtnAchievements'),
    achOverlay:   $('achievementsOverlay'),
    achList:      $('mnAchList'),
    achClose:     $('mnAchClose'),
    statsGrid:    $('mnStatsGrid'),
    achToast:     $('mnAchToast'),
    achToastTitle:$('mnAchToastTitle'),
    achToastDesc: $('mnAchToastDesc'),
    toast:        $('toast'),
    bustOverlay:  $('bustOverlay'),
    bustRestart:  $('bustRestart'),
    btnLeaderboard:$('btnLeaderboard'),
    btnCashout:   $('btnCashout'),
    btnSettings:  $('btnSettings'),
    btnResetRun:  $('btnResetRun'),
    settingsClose:$('settingsClose'),
    resetBalancePreview: $('resetBalancePreview'),
    resetCancel:  $('resetCancel'),
    resetConfirm: $('resetConfirm'),
    lbOverlay:    $('leaderboardOverlay'),
    lbBox:        $('leaderboardBox'),
    lbClose:      $('leaderboardClose'),
    coOverlay:    $('cashoutOverlay'),
    coAmount:     $('cashoutAmount'),
    coName:       $('cashoutName'),
    coCancel:     $('cashoutCancel'),
    coConfirm:    $('cashoutConfirm'),
    historyList:  $('historyList'),
    historyNet:   $('historyNet'),
    historyChart: $('historyChart'),
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: 10000,
    targetRTP: MM.TARGET_RTP,
  };

  const state = {
    size: 5,
    mines: 5,
    betEur: 1,
    game: null,               // aktive ME-Instanz, oder null
  };

  // ── Bet-Input-Helpers ─────────────────────────────────────────────────────
  function parseBet(s) {
    if (!s) return NaN;
    const t = String(s).trim().replace(/\s|€/g, '').replace(',', '.');
    const n = parseFloat(t);
    return isFinite(n) ? n : NaN;
  }
  function formatBet(eur) {
    return eur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function readBet() {
    const n = parseBet(dom.betInput.value);
    if (isNaN(n) || n < CFG.minBetEur) return CFG.minBetEur;
    if (n > CFG.maxBetEur) return CFG.maxBetEur;
    return Math.round(n * 100) / 100;
  }
  function writeBet(eur) {
    state.betEur = Math.max(CFG.minBetEur, Math.min(CFG.maxBetEur, eur));
    dom.betInput.value = formatBet(state.betEur);
    refreshHud();
    renderStatus();
  }

  // ── Board-/Minen-Auswahl ──────────────────────────────────────────────────
  function applySizeAndMines() {
    state.size  = parseInt(dom.sizeSelect.value, 10) || 5;
    const maxM  = MM.maxMinesForBoard(state.size);
    const minM  = MM.minMinesForBoard(state.size);
    // Slider/Input neu kalibrieren (dynamisch)
    dom.minesSlider.min = String(minM);
    dom.minesSlider.max = String(maxM);
    dom.minesInput.min  = String(minM);
    dom.minesInput.max  = String(maxM);
    if (state.mines > maxM) state.mines = maxM;
    if (state.mines < minM) state.mines = minM;
    dom.minesSlider.value = String(state.mines);
    dom.minesInput.value  = String(state.mines);
    dom.minesRange.textContent = `${state.mines} (max ${maxM})`;
    buildGrid();
    renderStatus();
  }

  function setMines(n) {
    const max = MM.maxMinesForBoard(state.size);
    n = Math.max(1, Math.min(max, Math.floor(+n || 1)));
    state.mines = n;
    dom.minesSlider.value = String(n);
    dom.minesInput.value  = String(n);
    dom.minesRange.textContent = `${n} (max ${max})`;
    renderStatus();
  }

  // ── Grid-Aufbau ───────────────────────────────────────────────────────────
  function buildGrid() {
    const N = state.size * state.size;
    dom.grid.style.gridTemplateColumns = `repeat(${state.size}, 1fr)`;
    dom.grid.style.gridTemplateRows    = `repeat(${state.size}, 1fr)`;
    dom.grid.innerHTML = '';
    for (let i = 0; i < N; i++) {
      const t = document.createElement('div');
      t.className = 'mn-tile locked';
      t.dataset.i = i;
      dom.grid.appendChild(t);
    }
  }

  function tileEl(i) {
    return dom.grid.children[i];
  }

  // ── Spiel starten / Reveal / Cashout ──────────────────────────────────────
  function startGame() {
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }

    state.game = ME.createGame(state.size, state.mines, cents);
    setControlsRunning(true);
    clearTiles();
    renderStatus();
    dom.banner.classList.remove('show');
  }

  function clearTiles() {
    for (const el of dom.grid.children) {
      // Standard-Zustand: klickbar (unlocked) – ohne 'locked' und ohne 'revealed'
      el.className = 'mn-tile';
      el.innerHTML = '';
    }
  }
  function lockAllTiles() {
    for (const el of dom.grid.children) {
      if (!el.classList.contains('revealed')) el.classList.add('locked');
    }
  }

  function onTileClick(i) {
    if (!state.game) return;
    const g = state.game;
    if (g.state !== 'playing') return;
    if (g.revealed.has(i)) return;
    const result = ME.reveal(g, i, CFG.targetRTP);
    if (!result) return;
    const el = tileEl(i);

    if (result.type === 'mine') {
      el.classList.add('revealed', 'mine');
      el.innerHTML = '<span class="icon">💣</span>';
      revealAllMines(i);
      showBanner('Boom! Mine getroffen', 'danger');
      finalizeRound('mine');
    } else {
      el.classList.add('revealed', 'safe');
      el.innerHTML = '<span class="icon">💎</span>';
      renderStatus();
      if (result.allRevealed) {
        showBanner('Maximaler Gewinn!', 'gold');
        // Engine hat state bereits auf 'maxedOut' gesetzt. Auszahlung direkt
        // aus g.multiplier ableiten (entspricht maximalem Multiplier).
        const payoutCents = Math.floor(g.betCents * g.multiplier);
        Bank.settle(g.betCents, payoutCents);
        finalizeRoundWithPayout('maxedOut', payoutCents);
      }
    }
  }

  function doCashout() {
    if (!state.game) return;
    if (state.game.state !== 'playing') return;
    if (state.game.safeCount < 1) { toast('Mindestens 1 sicheres Feld nötig.', 'danger'); return; }
    const result = ME.cashOut(state.game);
    if (!result) return;
    Bank.settle(result.betCents, result.payoutCents);
    showBanner(`Cashout · ${result.multiplier}× · +${Math.abs(result.deltaCents/100).toLocaleString('de-DE',{minimumFractionDigits:0,maximumFractionDigits:2})} €`, 'gold');
    revealAllMines(-1); // alle Minen aufdecken (zur Schau)
    finalizeRoundWithPayout('cashout', result.payoutCents);
  }

  function revealAllMines(triggerIdx) {
    const g = state.game;
    for (const m of g.mines) {
      if (m === triggerIdx) continue; // schon explosion-styled
      const el = tileEl(m);
      if (!el.classList.contains('revealed')) {
        el.classList.add('revealed', 'mine-end');
        el.innerHTML = '<span class="icon">💣</span>';
      }
    }
  }

  /** Round-End ohne explizite Settle (Mine = Verlust, Bet schon gelockt). */
  function finalizeRound(reason) {
    const g = state.game;
    // Mine: settle mit payout=0 → ganzer Bet weg
    Bank.settle(g.betCents, 0);
    const safeReveals = g.safeCount;
    const mult = g.multiplier;
    const mines = g.mineCount;
    Hist.record({
      game: 'mines',
      betCents: g.betCents,
      payoutCents: 0,
      deltaCents: -g.betCents,
      balanceAfter: Bank.snapshot().balance,
      result: 'lose',
    });
    handleAchievements({
      type: 'mine',
      safeReveals,
      multiplier: mult,
      deltaCents: -g.betCents,
      mines,
    });
    state.game = null;
    setControlsRunning(false);
    lockAllTiles();
    renderStatus();

    if (Bank.snapshot().balance <= 0) openOverlay('bustOverlay');
  }

  /** Round-End nach Auszahlung (Cashout oder Maxed). */
  function finalizeRoundWithPayout(type, payoutCents) {
    const g = state.game;
    const betCents = g.betCents;
    const mult = g.multiplier;
    const safeReveals = g.safeCount;
    const mines = g.mineCount;
    const delta = payoutCents - betCents;
    Hist.record({
      game: 'mines',
      betCents,
      payoutCents,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : delta === 0 ? 'push' : 'lose',
    });
    handleAchievements({
      type, safeReveals, multiplier: mult, deltaCents: delta, mines,
    });
    state.game = null;
    setControlsRunning(false);
    lockAllTiles();
    renderStatus();
  }

  // ── Achievements-Trigger ──────────────────────────────────────────────────
  function handleAchievements(outcome) {
    const unlocked = MA.recordRound(outcome);
    if (unlocked && unlocked.length > 0) {
      // Toasts hintereinander mit kurzem Versatz zeigen
      unlocked.forEach((a, i) => setTimeout(() => showAchievementToast(a), i * 2200));
    }
  }

  let achToastTimer = null;
  function showAchievementToast(a) {
    dom.achToast.querySelector('.ico').textContent = a.icon;
    dom.achToastTitle.textContent = a.label;
    dom.achToastDesc.textContent = a.desc;
    dom.achToast.classList.add('show');
    clearTimeout(achToastTimer);
    achToastTimer = setTimeout(() => dom.achToast.classList.remove('show'), 2000);
  }

  // ── Controls-Visibility während laufender Runde ──────────────────────────
  function setControlsRunning(running) {
    dom.btnStart.disabled = running;
    dom.sizeSelect.disabled = running;
    dom.minesSlider.disabled = running;
    dom.minesInput.disabled  = running;
    dom.betInput.disabled    = running;
    dom.btnHalf.disabled     = running;
    dom.btnDouble.disabled   = running;

    if (running) {
      // Während der Runde: Start-Button zeigt "Cashout"
      dom.btnStart.textContent = 'Cashout';
      dom.btnStart.classList.add('mn-btn-cashout');
      dom.btnStart.onclick = doCashout;
      dom.btnStart.disabled = false;  // Cashout ist aktiv
    } else {
      dom.btnStart.textContent = 'Wetten';
      dom.btnStart.classList.remove('mn-btn-cashout');
      dom.btnStart.onclick = startGame;
    }
  }

  // ── Status (Multiplier + Möglicher Gewinn) ──────────────────────────────
  function renderStatus() {
    if (state.game && state.game.state === 'playing') {
      const m = state.game.multiplier;
      dom.mult.textContent = m > 0 ? `${m}×` : '—';
      const payout = m > 0 ? Math.floor(state.game.betCents * m) / 100 : 0;
      dom.potential.textContent = payout.toLocaleString('de-DE', {minimumFractionDigits:0,maximumFractionDigits:2}) + ' €';
    } else {
      // Vorschau: Multiplier nach 1. sicherem Klick (zeigt Risiko-Indikation)
      const N = state.size * state.size;
      const m1 = MM.multiplierAtReveal(N, state.mines, 1, CFG.targetRTP);
      dom.mult.textContent = m1 > 0 ? `${m1}×` : '—';
      dom.potential.textContent = (state.betEur * m1).toLocaleString('de-DE', {minimumFractionDigits:0,maximumFractionDigits:2}) + ' €';
    }
  }

  // ── HUD / Toast / Overlay ─────────────────────────────────────────────────
  function refreshHud() {
    const snap = Bank.snapshot();
    const display = Math.max(0, snap.balance - snap.lockedBet);
    dom.hudBalance.textContent = Bank.fmtShort(display);
    if (dom.betBalance) dom.betBalance.textContent = Bank.fmtShort(display);
  }
  Bank.subscribe(refreshHud);
  refreshHud();

  function toast(msg, kind) {
    const t = dom.toast;
    t.textContent = msg;
    t.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2200);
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

  function showBanner(text, variant) {
    dom.banner.textContent = text;
    dom.banner.className = 'mn-result-banner show' + (variant === 'danger' ? ' danger' : '');
    setTimeout(() => dom.banner.classList.remove('show'), 1900);
  }

  // ── Tile-Clicks (delegated) ───────────────────────────────────────────────
  dom.grid.addEventListener('click', e => {
    const t = e.target.closest('.mn-tile');
    if (!t) return;
    if (t.classList.contains('locked') || t.classList.contains('revealed')) return;
    const i = parseInt(t.dataset.i, 10);
    if (isFinite(i)) onTileClick(i);
  });

  // ── Wires ─────────────────────────────────────────────────────────────────
  dom.btnStart.addEventListener('click', startGame); // Start-Click; während Runde wird onclick auf cashout umgehängt
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur',   () => writeBet(readBet()));
  dom.sizeSelect.addEventListener('change', applySizeAndMines);
  dom.minesSlider.addEventListener('input', () => setMines(dom.minesSlider.value));
  dom.minesInput.addEventListener('change', () => setMines(dom.minesInput.value));

  dom.bustRestart.addEventListener('click', () => {
    Bank.softReset();
    closeOverlay('bustOverlay');
    refreshHud();
  });

  // ── Achievements-Modal ────────────────────────────────────────────────────
  function renderAchModal() {
    const s = MA.get();
    const wr = MA.winRate();
    dom.statsGrid.innerHTML = `
      <div class="mn-stat-box"><div class="lbl">Runden</div><div class="val">${s.totalRounds.toLocaleString('de-DE')}</div></div>
      <div class="mn-stat-box"><div class="lbl">Cashouts</div><div class="val">${s.cashouts.toLocaleString('de-DE')}</div></div>
      <div class="mn-stat-box"><div class="lbl">Win-Rate</div><div class="val">${Math.round(wr*100)}%</div></div>
      <div class="mn-stat-box"><div class="lbl">Mine-Hits</div><div class="val">${s.mineHits.toLocaleString('de-DE')}</div></div>
      <div class="mn-stat-box"><div class="lbl">Max Multi</div><div class="val">${s.maxMultiplier > 0 ? s.maxMultiplier + '×' : '—'}</div></div>
      <div class="mn-stat-box"><div class="lbl">Längste Streak</div><div class="val">${s.maxSafeStreak}</div></div>
      <div class="mn-stat-box"><div class="lbl">Bester Gewinn</div><div class="val">${s.biggestWinCents > 0 ? '+' + Math.floor(s.biggestWinCents/100).toLocaleString('de-DE') + ' €' : '—'}</div></div>
      <div class="mn-stat-box"><div class="lbl">Max Minen Gew.</div><div class="val">${s.maxMinesWon}</div></div>
    `;
    dom.achList.innerHTML = MA.ACHIEVEMENTS.map(a => {
      const done = s.unlocked.indexOf(a.id) !== -1;
      return `<div class="mn-ach-item ${done?'done':''}">
        <span class="ico">${a.icon}</span>
        <div class="meta"><div class="title">${a.label}</div><div class="desc">${a.desc}</div></div>
      </div>`;
    }).join('');
  }
  dom.btnAchievements.addEventListener('click', () => {
    renderAchModal();
    openOverlay('achievementsOverlay');
  });
  dom.achClose.addEventListener('click', () => closeOverlay('achievementsOverlay'));
  dom.achOverlay.addEventListener('click', e => { if (e.target === dom.achOverlay) closeOverlay('achievementsOverlay'); });

  // ── Leaderboard ───────────────────────────────────────────────────────────
  async function openLeaderboard() {
    openOverlay('leaderboardOverlay');
    dom.lbBox.innerHTML = '<div class="casino-lb-empty">Lade Leaderboard…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || rows.length === 0) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts. Sei der Erste!</div>'; return; }
      dom.lbBox.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        const name = String(r.name || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${name}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch (e) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Leaderboard gerade nicht erreichbar.</div>'; }
  }
  dom.btnLeaderboard.addEventListener('click', openLeaderboard);
  dom.lbClose.addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  dom.lbOverlay.addEventListener('click', e => { if (e.target === dom.lbOverlay) closeOverlay('leaderboardOverlay'); });

  // ── Cashout ───────────────────────────────────────────────────────────────
  dom.btnCashout.addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (snap.balance <= 0) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || (state.game && state.game.state === 'playing')) { toast('Beende die Runde zuerst.', 'danger'); return; }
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
    let submitOK = false, errorReason = '';
    try { await LB.submit(cleaned, balance); submitOK = true; }
    catch (e) { errorReason = (e && e.message) ? e.message : String(e); }
    Bank.cashOut(); Hist.clear();
    closeOverlay('cashoutOverlay');
    dom.coConfirm.disabled = false;
    dom.coConfirm.textContent = 'Eintragen';
    if (submitOK) toast('🎉 Eingetragen mit ' + Bank.fmtShort(balance), 'success');
    else          toast('Cashout ohne Leaderboard-Eintrag (' + errorReason + ')', 'danger');
    refreshHud();
  });

  // ── Settings + Theme ──────────────────────────────────────────────────────
  const FAMILIES = ['neutral','pastel','mint','peach','sky'];
  const THEME_MATRIX = {
    'neutral:dark':'dark','neutral:light':'light',
    'pastel:light':'pastel','pastel:dark':'pastel-dark',
    'mint:light':'mint','mint:dark':'mint-dark',
    'peach:light':'peach','peach:dark':'peach-dark',
    'sky:light':'sky','sky:dark':'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode') || 'dark'; curFamily = localStorage.getItem('spyFamily') || 'neutral'; } catch (_) {}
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
  dom.btnSettings.addEventListener('click', () => openOverlay('settingsOverlay'));
  dom.settingsClose.addEventListener('click', () => closeOverlay('settingsOverlay'));
  dom.btnResetRun.addEventListener('click', () => {
    dom.resetBalancePreview.textContent = Bank.fmtShort(Bank.snapshot().balance);
    closeOverlay('settingsOverlay');
    setTimeout(() => openOverlay('resetConfirmOverlay'), 280);
  });
  dom.resetCancel.addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  dom.resetConfirm.addEventListener('click', () => {
    if (state.game) {
      // Falls Runde läuft: Bet zurückgeben, Spielstate verwerfen.
      try { Bank.unlockAll(); } catch (_) {}
      state.game = null;
      setControlsRunning(false);
    }
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    closeOverlay('bustOverlay');
    refreshHud();
    toast('Neuer Run mit 1.000 €', 'success');
  });

  // ── History-Sidebar ───────────────────────────────────────────────────────
  function renderHistory() {
    const list = dom.historyList, net = dom.historyNet, chart = dom.historyChart;
    if (!list || !net || !chart) return;
    const entries = Hist.recent(50);
    const summary = Hist.summary();
    const netEur = Math.floor(summary.net / 100);
    net.textContent = (netEur >= 0 ? '+' : '−') + Math.abs(netEur).toLocaleString('de-DE') + ' €';
    net.className = 'h-net' + (netEur > 0 ? ' pos' : netEur < 0 ? ' neg' : '');
    drawSparkline(chart, Hist.balanceSeries());
    if (entries.length === 0) {
      list.innerHTML = '<div class="casino-history-empty">Starte eine Runde …</div>';
      return;
    }
    list.innerHTML = entries.map(e => {
      const cls = e.result === 'bj' ? 'bj' : e.result === 'win' ? 'win' : e.result === 'push' ? 'push' : 'lose';
      const tag = e.result === 'bj' ? 'BJ' : e.result === 'win' ? 'Win' : e.result === 'push' ? 'Push' : e.result === 'bust' ? 'Bust' : 'Lose';
      const dEur = e.deltaCents / 100;
      const dCls = dEur > 0 ? 'pos' : dEur < 0 ? 'neg' : '';
      const dStr = (dEur >= 0 ? '+' : '−') + Math.abs(dEur).toLocaleString('de-DE', {minimumFractionDigits:0,maximumFractionDigits:2}) + ' €';
      const betEur = e.betCents / 100;
      const gm = Hist.meta(e.game);
      return `<div class="casino-history-item ${cls}"><span class="h-game" title="${gm.label}">${gm.icon}</span><div class="h-bet">${betEur.toLocaleString('de-DE')} €</div><span class="h-result">${tag}</span><div class="h-delta ${dCls}">${dStr}</div></div>`;
    }).join('');
  }
  function drawSparkline(svg, series) {
    if (!svg) return;
    svg.innerHTML = '';
    if (!series || series.length < 2) return;
    const W = 200, H = 64, pad = 4;
    const min = Math.min(...series), max = Math.max(...series);
    const range = Math.max(1, max - min);
    const step = (W - pad * 2) / (series.length - 1);
    const pts = series.map((v, i) => {
      const x = pad + i * step;
      const y = H - pad - ((v - min) / range) * (H - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const last = series[series.length - 1], first = series[0];
    const accent = last >= first ? 'var(--casino-success)' : 'var(--casino-danger)';
    const ns = 'http://www.w3.org/2000/svg';
    const area = document.createElementNS(ns, 'polyline');
    area.setAttribute('points', `${pad},${H-pad} ${pts} ${pad + (series.length-1)*step},${H-pad}`);
    area.setAttribute('fill', accent); area.setAttribute('fill-opacity', '0.10'); area.setAttribute('stroke', 'none');
    svg.appendChild(area);
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', pts); line.setAttribute('fill', 'none');
    line.setAttribute('stroke', accent); line.setAttribute('stroke-width', '2');
    line.setAttribute('stroke-linejoin', 'round'); line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line);
  }
  renderHistory();
  Hist.subscribe(renderHistory);

  // ── Debug-API (Konsole) ───────────────────────────────────────────────────
  window.minesDebug = {
    table(size, mines) {
      size = size || state.size;
      mines = mines || state.mines;
      console.table(MM.debugTable(size, mines, CFG.targetRTP));
      return MM.multiplierTable(size * size, mines, CFG.targetRTP);
    },
    stats() { console.log(MA.get()); return MA.get(); },
    resetStats() { MA.resetAll(); console.log('Stats reset.'); },
  };

  // ── Init ──────────────────────────────────────────────────────────────────
  applySizeAndMines();
  writeBet(state.betEur);
})();
