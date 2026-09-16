/**
 * game.js – Plinko-Glue.
 *
 * Verwendet:
 *   • PlinkoMath        – Wahrscheinlichkeits/Pfad-Logik
 *   • PlinkoMultipliers – Tabellen + Farben
 *   • PlinkoPhysics     – Canvas-Animation entlang Pfad
 *   • Bank, Hist, LB    – Casino-Shared
 *
 * Flow pro Ball:
 *   1. Spieler klickt "Wetten" oder "Auto starten".
 *   2. Bet wird in Cent via Bank.lockBet reserviert.
 *   3. PlinkoMath.generatePath(rows) liefert {path, slotIndex}.
 *   4. PlinkoPhysics.animateBall folgt dem Pfad.
 *   5. Beim Landen wird Bank.settle(bet, bet * multiplier) ausgeführt.
 *   6. Hist.record + UI-Banner.
 *
 * Autoplay: sequentiell, Schutz gegen parallele Bälle, Stop-Button.
 */

(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;
  const PM   = window.PlinkoMath;
  const PMul = window.PlinkoMultipliers;
  const PP   = window.PlinkoPhysics;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);

  // ── Session-Aggregat: nur EIN History-Eintrag pro Plinko-Session ──────
  // Verhindert, dass 50 Plinko-Drops die anderen Casino-Spiele aus dem
  // Verlauf verdrängen. Erst beim Verlassen der Seite wird die Summe
  // gespeichert.
  const session = { betCents: 0, payoutCents: 0, drops: 0, written: false };
  function flushSession() {
    if (session.written) return;
    if (session.drops === 0) return;
    session.written = true;
    const delta = session.payoutCents - session.betCents;
    Hist.record({
      game: 'plinko',
      betCents: session.betCents,
      payoutCents: session.payoutCents,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : delta === 0 ? 'push' : 'lose',
      // Marker für aggregierten Eintrag, kann von der History-UI als Badge genutzt werden
      drops: session.drops,
    });
  }
  window.addEventListener('pagehide', flushSession);
  window.addEventListener('beforeunload', flushSession);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSession();
  });
  const dom = {
    hudBalance:   $('hudBalanceValue'),
    canvas:       $('plCanvas'),
    bins:         $('plBins'),
    banner:       $('plBanner'),
    riskSelect:   $('plRisk'),
    rowsSelect:   $('plRows'),
    betInput:     $('plBetInput'),
    betBalance:   $('plBetBalance'),
    btnDrop:      $('plBtnDrop'),
    btnHalf:      $('plBtnHalf'),
    btnDouble:    $('plBtnDouble'),
    btnMax:       $('plBtnMax'),
    btnAutoStart: $('plBtnAutoStart'),
    btnAutoStop:  $('plBtnAutoStop'),
    autoCount:    $('plAutoCount'),
    manualSection:$('plManualSection'),
    autoSection:  $('plAutoSection'),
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
    maxBetEur: Number.MAX_SAFE_INTEGER,
    targetRTP: 0.95,
    autoMinDelayMs: 220,  // Schutz gegen Loop-Spam
  };

  const state = {
    mode: 'manual',        // 'manual' | 'auto'
    risk: 'medium',
    rows: 16,
    betEur: 1,
    autoActive: false,
    autoRemaining: 0,
    multipliers: null,     // gecachte normalisierte Tabelle für aktuelles risk/rows
  };

  // ── Canvas-Setup ──────────────────────────────────────────────────────────
  const ctx = dom.canvas.getContext('2d');
  let W = 600, H = 540;
  let board = null;

  function setupBoard() {
    const stage = dom.canvas.parentElement;
    const rect  = stage.getBoundingClientRect();
    const cssWidth = Math.max(280, rect.width - 24);
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    W = cssWidth;
    // Canvas-Höhe per Viewport begrenzen, damit auf iPad NICHT gescrollt
    // werden muss. Reserve: ~ 240 px für Topbar + Bins + Paddings.
    const vh = window.innerHeight || 720;
    // Bins (~40px) + Stage-Padding (~24px) + Wrap-Padding (~140px) abziehen.
    // Auf dem Handy niedrigerer Mindestwert, damit das Brett nicht unnötig
    // groß/hoch wirkt (passt zur schmaleren Breite via CSS).
    const phone = window.matchMedia('(max-width: 600px)').matches;
    const minH = phone ? 300 : 440;
    const maxByViewport = phone ? Math.max(300, Math.round(vh * 0.5)) : Math.max(380, vh - 200);
    H = Math.min(720, Math.max(cssWidth * 0.95, minH), maxByViewport);
    dom.canvas.width  = W * dpr;
    dom.canvas.height = H * dpr;
    dom.canvas.style.width  = W + 'px';
    dom.canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    board = PP.buildBoard({
      width: W, height: H, rows: state.rows,
      padTop: 24, padBottom: 30,
    });
    PP.BallManager.setBoard(board, W, H);
  }

  function drawBoard() {
    ctx.clearRect(0, 0, W, H);
    PP.drawPegs(ctx, board);
  }

  function renderBins() {
    state.multipliers = PMul.getMultipliers(state.risk, state.rows, CFG.targetRTP);
    const bins = state.multipliers.length;
    dom.bins.style.gridTemplateColumns = `repeat(${bins}, minmax(0,1fr))`;
    dom.bins.innerHTML = state.multipliers.map((m, i) => {
      const bg = PMul.getColor(i, bins);
      const display = m >= 10 ? Math.round(m) : (m).toFixed(m < 1 ? 2 : 1);
      return `<div class="pl-bin" data-i="${i}" style="background:${bg};">${display}×</div>`;
    }).join('');
  }

  // ── Bet-Input-Helpers ─────────────────────────────────────────────────────
  function parseBet(s) {
    if (!s) return NaN;
    let t = String(s).trim().replace(/\s|€/g, '');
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
    if (n > CFG.maxBetEur) return CFG.maxBetEur;
    return Math.round(n * 100) / 100;
  }
  function writeBet(eur) {
    state.betEur = Math.max(CFG.minBetEur, Math.min(CFG.maxBetEur, eur));
    dom.betInput.value = formatBet(state.betEur);
    refreshHud();
  }

  // ── Drop-Logik (Path-basiert, mehrere Bälle parallel) ─────────────────────
  function canDrop() {
    const eur = readBet();
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    return (snap.balance - snap.lockedBet) >= cents;
  }

  function dropBall() {
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return false; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return false; }

    // 1) Pfad VOR Animation generieren
    const { path, slotIndex } = PM.generatePath(state.rows);

    // 2) Ball-Animation in den BallManager geben – läuft parallel zu anderen.
    PP.BallManager.add(path, slotIndex, (landedIndex) => {
      finalizeDrop(landedIndex, cents);
    });
    PP.BallManager.setup(ctx, board, W, H); // sicher dass ctx gesetzt ist
    return true;
  }

  function finalizeDrop(slotIndex, betCents) {
    const mult = state.multipliers[slotIndex];
    const payoutCents = Math.round(betCents * mult);
    Bank.settle(betCents, payoutCents);
    const delta = payoutCents - betCents;

    // Aggregat statt Einzel-Eintrag: erst beim Verlassen wird die Summe in
    // die History geschrieben (siehe flushSession oben).
    session.betCents += betCents;
    session.payoutCents += payoutCents;
    session.drops += 1;
    session.written = false;   // neue Drops nach evtl. flush wieder erlauben

    // Highlight Bin
    const binEl = dom.bins.querySelector(`[data-i="${slotIndex}"]`);
    if (binEl) {
      binEl.classList.add('hit');
      setTimeout(() => binEl.classList.remove('hit'), 1300);
    }

    // Banner
    const dEur = delta / 100;
    dom.banner.textContent = `${mult}× · ${(dEur >= 0 ? '+' : '−') + Math.abs(dEur).toLocaleString('de-DE', {minimumFractionDigits:0,maximumFractionDigits:2})} €`;
    dom.banner.classList.add('show');
    setTimeout(() => dom.banner.classList.remove('show'), 1500);

    refreshHud();

    if (Bank.isBankrupt(Bank.snapshot()) && PP.BallManager.count() === 0) {
      stopAuto();
      openOverlay('bustOverlay');
      return;
    }
  }

  // Autoplay-Tick: läuft unabhängig und startet Bälle in Intervallen.
  let autoTimer = null;
  function autoTick() {
    if (!state.autoActive) return;
    if (state.autoRemaining === 0) { stopAuto(); return; }
    if (!canDrop()) { stopAuto(); toast('Nicht genug Guthaben.', 'danger'); return; }
    if (dropBall()) {
      if (state.autoRemaining > 0) state.autoRemaining--;
    }
    autoTimer = setTimeout(autoTick, CFG.autoMinDelayMs);
  }

  // ── Autoplay ──────────────────────────────────────────────────────────────
  function startAuto() {
    if (state.autoActive) return;
    const count = parseInt(dom.autoCount.value, 10);
    state.autoRemaining = (isFinite(count) && count > 0) ? count : -1;
    state.autoActive = true;
    dom.btnAutoStart.classList.add('casino-hidden');
    dom.btnAutoStop.classList.remove('casino-hidden');
    autoTick();
  }
  function stopAuto() {
    state.autoActive = false;
    state.autoRemaining = 0;
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    dom.btnAutoStart.classList.remove('casino-hidden');
    dom.btnAutoStop.classList.add('casino-hidden');
  }

  // ── HUD / Toast / Overlay ─────────────────────────────────────────────────
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    const available = Math.max(0, snap.balance - snap.lockedBet);
    if (dom.betBalance) dom.betBalance.textContent = Bank.fmtShort(available);
    if (Bank.isBankrupt(snap)) {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        console.info('[Plinko Bankrupt] Pleite erkannt (<1 €) – Overlay in 1.2s');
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

  // ── Mode-Tabs (Manuell/Auto) ──────────────────────────────────────────────
  document.querySelectorAll('.pl-mode-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const m = tab.dataset.mode;
      state.mode = m;
      document.querySelectorAll('.pl-mode-tab').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
      dom.manualSection.classList.toggle('active', m === 'manual');
      dom.autoSection  .classList.toggle('active', m === 'auto');
      if (m === 'manual') stopAuto();
    });
  });

  // ── Wires ─────────────────────────────────────────────────────────────────
  dom.btnDrop.addEventListener('click', () => { if (canDrop()) dropBall(); });
  dom.btnAutoStart.addEventListener('click', startAuto);
  dom.btnAutoStop.addEventListener('click', stopAuto);
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => { const s = Bank.snapshot(); writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100)))); });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur',   () => writeBet(readBet()));
  dom.riskSelect.addEventListener('change', () => {
    state.risk = dom.riskSelect.value;
    renderBins();
  });
  dom.rowsSelect.addEventListener('change', () => {
    if (PP.BallManager.count() > 0) {
      dom.rowsSelect.value = String(state.rows);
      toast('Warten bis Bälle gelandet sind.', 'danger');
      return;
    }
    state.rows = parseInt(dom.rowsSelect.value, 10) || 16;
    setupBoard();
    drawBoard();
    renderBins();
  });

  dom.bustRestart.addEventListener('click', () => {
    Bank.softReset();
    closeOverlay('bustOverlay');
    refreshHud();
  });

  // ── Leaderboard ───────────────────────────────────────────────────────────
  async function openLeaderboard() {
    openOverlay('leaderboardOverlay');
    dom.lbBox.innerHTML = '<div class="casino-lb-empty">Lade Leaderboard…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || rows.length === 0) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts. Sei der Erste!</div>'; return; }
      dom.lbBox.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        const name = LB.renderName(r);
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
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || PP.BallManager.count() > 0 || state.autoActive) { toast('Beende laufende Drops zuerst.', 'danger'); return; }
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
    session.betCents = 0; session.payoutCents = 0; session.drops = 0; session.written = false;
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

  // Info-Modal
  const infoBtn = document.getElementById('btnInfo');
  const infoOv  = document.getElementById('infoOverlay');
  const infoCls = document.getElementById('infoClose');
  if (infoBtn && infoOv && infoCls) {
    infoBtn.addEventListener('click', () => openOverlay('infoOverlay'));
    infoCls.addEventListener('click', () => closeOverlay('infoOverlay'));
    infoOv.addEventListener('click', e => { if (e.target === infoOv) closeOverlay('infoOverlay'); });
  }
  dom.btnResetRun.addEventListener('click', () => {
    dom.resetBalancePreview.textContent = Bank.fmtShort(Bank.snapshot().balance);
    closeOverlay('settingsOverlay');
    setTimeout(() => openOverlay('resetConfirmOverlay'), 280);
  });
  dom.resetCancel.addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  dom.resetConfirm.addEventListener('click', () => {
    Bank.resetRun(); Hist.clear();
    session.betCents = 0; session.payoutCents = 0; session.drops = 0; session.written = false;
    stopAuto();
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
      list.innerHTML = '<div class="casino-history-empty">Lass einen Ball fallen …</div>';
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
  window.plinkoDebug = {
    /** Berechnete Wahrscheinlichkeitstabelle ausgeben. */
    table(risk, rows) {
      risk = risk || state.risk;
      rows = rows || state.rows;
      const m = PMul.getMultipliers(risk, rows, CFG.targetRTP);
      console.table(PM.debugTable(rows, m));
      console.log('Theoretischer RTP:', PM.calculateExpectedValue(rows, m).toFixed(4));
      return m;
    },
    /** Monte-Carlo-Simulation: empirischer RTP. */
    simulate(risk, rows, n) {
      risk = risk || state.risk;
      rows = rows || state.rows;
      const m = PMul.getMultipliers(risk, rows, CFG.targetRTP);
      const result = PM.simulatePlinko(rows, m, n || 100000);
      console.log('Empirischer RTP nach ' + result.rounds + ' Bällen:', result.averageMultiplier.toFixed(4));
      return result;
    },
  };

  // ── Init ──────────────────────────────────────────────────────────────────
  setupBoard();
  drawBoard();
  renderBins();
  writeBet(state.betEur);

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (PP.BallManager.count() > 0) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { setupBoard(); drawBoard(); }, 80);
  });

  // BallManager initial setup
  PP.BallManager.setup(ctx, board, W, H);

  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');
})();
