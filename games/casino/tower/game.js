(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:    $('hudBalanceValue'),
    betBalance:    $('twBetBalance'),
    betInput:      $('twBetInput'),
    btnHalf:       $('twBtnHalf'),
    btnDouble:     $('twBtnDouble'),
    btnMax:        $('twBtnMax'),
    rowsSelect:    $('twRows'),
    bombsSelect:   $('twBombs'),
    multDisplay:   $('twMult'),
    potential:     $('twPotential'),
    btnStart:      $('twBtnStart'),
    tower:         $('twTower'),
    banner:        $('twBanner'),
    toast:         $('toast'),
    bustOverlay:   $('bustOverlay'),
    bustRestart:   $('bustRestart'),
    lbOverlay:     $('leaderboardOverlay'),
    lbBox:         $('leaderboardBox'),
    lbClose:       $('leaderboardClose'),
    coOverlay:     $('cashoutOverlay'),
    coAmount:      $('cashoutAmount'),
    coName:        $('cashoutName'),
    coCancel:      $('cashoutCancel'),
    coConfirm:     $('cashoutConfirm'),
    settingsOverlay: $('settingsOverlay'),
    btnSettings:   $('btnSettings'),
    settingsClose: $('settingsClose'),
    btnResetRun:   $('btnResetRun'),
    resetBalancePreview: $('resetBalancePreview'),
    resetCancel:   $('resetCancel'),
    resetConfirm:  $('resetConfirm'),
    btnLeaderboard: $('btnLeaderboard'),
    btnCashout:    $('btnCashout'),
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: 1_000_000,
    targetRTP: 0.95,
    cols: 3,  // Felder pro Reihe (fest)
  };

  // ── Krypto-RNG ───────────────────────────────────────────────────────────
  function randomInt(n) {
    const max = Math.floor(0xffffffff / n) * n;
    const arr = new Uint32Array(1);
    let v;
    do { crypto.getRandomValues(arr); v = arr[0]; } while (v >= max);
    return v % n;
  }

  // ── Multiplier-Berechnung ────────────────────────────────────────────────
  // P(sichere Reihe) = (cols - bombs) / cols
  // P_cum(k) = ((cols-bombs)/cols)^k
  // mult(k) = RTP / P_cum(k), gerundet auf 2 Stellen
  function calcMult(level, bombs) {
    if (level <= 0) return 1;
    const pSafe = (CFG.cols - bombs) / CFG.cols;
    const pCum  = Math.pow(pSafe, level);
    return Math.round((CFG.targetRTP / pCum) * 100) / 100;
  }

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',       // 'idle' | 'playing' | 'lost' | 'won'
    betEur: 1,
    betCents: 0,
    rows: 9,
    bombs: 1,
    level: 0,            // wie viele Reihen bereits sicher geklettert
    board: [],           // Array von Arrays: board[row][col] = true/false (Mine)
    game: null,
  };

  // ── Board-Generierung ────────────────────────────────────────────────────
  function generateBoard(rows, bombs) {
    const board = [];
    for (let r = 0; r < rows; r++) {
      const row = Array(CFG.cols).fill(false);
      // bombs zufällige Positionen als Mine setzen
      const positions = Array.from({length: CFG.cols}, (_, i) => i);
      for (let b = 0; b < bombs; b++) {
        const idx = randomInt(positions.length);
        row[positions[idx]] = true;
        positions.splice(idx, 1);
      }
      board.push(row);
    }
    return board;
  }

  // ── Bet-Input ────────────────────────────────────────────────────────────
  function parseBet(s) {
    let t = String(s||'').trim().replace(/\s|€/g,'');
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(t);
    return isFinite(n) ? n : NaN;
  }
  function formatBet(eur) {
    return eur.toLocaleString('de-DE', {minimumFractionDigits:2, maximumFractionDigits:2});
  }
  function readBet() {
    const n = parseBet(dom.betInput.value);
    if (isNaN(n) || n < CFG.minBetEur) return CFG.minBetEur;
    return Math.min(CFG.maxBetEur, Math.round(n * 100) / 100);
  }
  function writeBet(eur) {
    state.betEur = Math.max(CFG.minBetEur, Math.min(CFG.maxBetEur, eur));
    dom.betInput.value = formatBet(state.betEur);
    renderStatus();
  }

  // ── HUD ──────────────────────────────────────────────────────────────────
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    const available = Math.max(0, snap.balance - snap.lockedBet);
    dom.betBalance.textContent = Bank.fmtShort(available);
    if (snap.balance <= 0 && snap.lockedBet <= 0 && state.phase !== 'playing') {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        _bustTimer = setTimeout(() => { _bustTimer = null; openOverlay('bustOverlay'); }, 1200);
      }
    } else if (_bustTimer) {
      clearTimeout(_bustTimer); _bustTimer = null;
    }
  }
  Bank.subscribe(refreshHud);
  refreshHud();

  function renderStatus() {
    const m = state.phase === 'playing' && state.level > 0
      ? calcMult(state.level, state.bombs)
      : calcMult(1, state.bombs);
    dom.multDisplay.textContent = m > 0 ? `${m}×` : '—';
    const pot = state.phase === 'playing'
      ? (state.betCents * (state.level > 0 ? calcMult(state.level, state.bombs) : 1)) / 100
      : state.betEur * calcMult(1, state.bombs);
    dom.potential.textContent = pot.toLocaleString('de-DE', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
  }

  // ── Tower-Rendering ───────────────────────────────────────────────────────
  function buildTower() {
    dom.tower.innerHTML = '';
    for (let r = 0; r < state.rows; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'tw-row';
      rowEl.dataset.row = r;

      for (let c = 0; c < CFG.cols; c++) {
        const cell = document.createElement('div');
        cell.className = 'tw-cell locked';
        cell.dataset.row = r;
        cell.dataset.col = c;
        rowEl.appendChild(cell);
      }

      // Multiplier-Label
      const multEl = document.createElement('div');
      const m = calcMult(r + 1, state.bombs);
      multEl.className = 'tw-row-mult';
      multEl.dataset.row = r;
      multEl.textContent = `${m}×`;
      rowEl.appendChild(multEl);

      dom.tower.appendChild(rowEl);
    }
  }

  function activateRow(rowIdx) {
    // Alle Reihen sperren
    dom.tower.querySelectorAll('.tw-cell').forEach(c => c.classList.add('locked'));
    // Aktuelle Reihe freischalten
    dom.tower.querySelectorAll(`.tw-cell[data-row="${rowIdx}"]`).forEach(c => {
      c.classList.remove('locked');
      c.classList.add('active');
    });
    // Multiplier-Label highlighten
    dom.tower.querySelectorAll('.tw-row-mult').forEach(m => {
      m.classList.remove('current', 'cleared');
      const r = parseInt(m.dataset.row);
      if (r === rowIdx) m.classList.add('current');
      else if (r < rowIdx) m.classList.add('cleared');
    });
    // Zur aktuellen Reihe scrollen
    const rowEl = dom.tower.querySelector(`.tw-row[data-row="${rowIdx}"]`);
    if (rowEl) rowEl.scrollIntoView({behavior:'smooth', block:'nearest'});
  }

  // ── Spiel-Logik ───────────────────────────────────────────────────────────
  function startGame() {
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    state.rows  = parseInt(dom.rowsSelect.value, 10) || 9;
    state.bombs = parseInt(dom.bombsSelect.value, 10) || 1;
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }
    state.betCents = cents;
    state.level    = 0;
    state.board    = generateBoard(state.rows, state.bombs);
    state.phase    = 'playing';
    dom.banner.classList.remove('show');
    buildTower();
    activateRow(0);
    setControlsRunning(true);
    renderStatus();
  }

  function onCellClick(rowIdx, colIdx) {
    if (state.phase !== 'playing') return;
    if (rowIdx !== state.level) return;

    const isMine = state.board[rowIdx][colIdx];
    const cell = dom.tower.querySelector(`.tw-cell[data-row="${rowIdx}"][data-col="${colIdx}"]`);

    if (isMine) {
      cell.classList.add('revealed', 'mine');
      cell.textContent = '💣';
      revealMines(rowIdx, colIdx);
      showBanner('Boom! Mine getroffen', 'danger');
      endGame('lose');
    } else {
      cell.classList.add('revealed', 'safe');
      cell.textContent = '💎';
      state.level++;
      renderStatus();
      setControlsRunning(true); // Cashout-Button nach 1. Feld freischalten

      if (state.level >= state.rows) {
        // Alle Stufen erklommen = Max-Win
        const mult = calcMult(state.rows, state.bombs);
        const payoutCents = Math.floor(state.betCents * mult);
        Bank.settle(state.betCents, payoutCents);
        Hist.record({ game:'tower', betCents:state.betCents, payoutCents, deltaCents:payoutCents-state.betCents, balanceAfter:Bank.snapshot().balance, result:'win' });
        showBanner(`Max Win! ${mult}× `, 'gold');
        revealMines(-1, -1);
        state.phase = 'won';
        setControlsRunning(false);
        if (Bank.snapshot().balance <= 0) openOverlay('bustOverlay');
      } else {
        activateRow(state.level);
      }
    }
  }

  function doCashout() {
    if (state.phase !== 'playing' || state.level < 1) return;
    const mult = calcMult(state.level, state.bombs);
    const payoutCents = Math.floor(state.betCents * mult);
    Bank.settle(state.betCents, payoutCents);
    const delta = payoutCents - state.betCents;
    Hist.record({ game:'tower', betCents:state.betCents, payoutCents, deltaCents:delta, balanceAfter:Bank.snapshot().balance, result: delta > 0 ? 'win' : 'push' });
    showBanner(`Cashout · ${mult}× · +${(delta/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`, 'gold');
    revealMines(-1, -1);
    state.phase = 'won';
    setControlsRunning(false);
    if (Bank.snapshot().balance <= 0) openOverlay('bustOverlay');
  }

  function endGame(reason) {
    Bank.settle(state.betCents, 0);
    Hist.record({ game:'tower', betCents:state.betCents, payoutCents:0, deltaCents:-state.betCents, balanceAfter:Bank.snapshot().balance, result:'lose' });
    state.phase = 'lost';
    setControlsRunning(false);
    if (Bank.snapshot().balance <= 0) openOverlay('bustOverlay');
  }

  function revealMines(skipRow, skipCol) {
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < CFG.cols; c++) {
        if (state.board[r][c] && !(r === skipRow && c === skipCol)) {
          const cell = dom.tower.querySelector(`.tw-cell[data-row="${r}"][data-col="${c}"]`);
          if (cell && !cell.classList.contains('revealed')) {
            cell.classList.add('revealed', 'mine-end');
            cell.textContent = '💣';
          }
        }
      }
    }
    // Alle aktiven Felder sperren
    dom.tower.querySelectorAll('.tw-cell').forEach(c => {
      c.classList.remove('active');
      c.classList.add('locked');
    });
  }

  // ── Controls ──────────────────────────────────────────────────────────────
  function setControlsRunning(running) {
    dom.betInput.disabled   = running;
    dom.btnHalf.disabled    = running;
    dom.btnDouble.disabled  = running;
    dom.btnMax.disabled     = running;
    dom.rowsSelect.disabled = running;
    dom.bombsSelect.disabled= running;

    if (running) {
      dom.btnStart.textContent = state.level < 1 ? 'Cashout (1 Feld nötig)' : 'Cashout';
      dom.btnStart.classList.add('tw-btn-cashout');
      dom.btnStart.onclick = doCashout;
      dom.btnStart.disabled = state.level < 1;
    } else {
      dom.btnStart.textContent = 'Wetten';
      dom.btnStart.classList.remove('tw-btn-cashout');
      dom.btnStart.onclick = startGame;
      dom.btnStart.disabled = false;
    }
  }

  function showBanner(text, variant) {
    dom.banner.textContent = text;
    dom.banner.className = 'tw-banner show' + (variant === 'danger' ? ' danger' : '');
    setTimeout(() => dom.banner.classList.remove('show'), 2200);
  }

  // ── Klick-Delegation ──────────────────────────────────────────────────────
  dom.tower.addEventListener('click', e => {
    const cell = e.target.closest('.tw-cell');
    if (!cell) return;
    if (cell.classList.contains('locked') || cell.classList.contains('revealed')) return;
    const row = parseInt(cell.dataset.row, 10);
    const col = parseInt(cell.dataset.col, 10);
    if (isFinite(row) && isFinite(col)) onCellClick(row, col);
  });

  // ── Wires ─────────────────────────────────────────────────────────────────
  dom.btnStart.onclick = startGame;
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => { const s = Bank.snapshot(); writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100)))); });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur', () => writeBet(readBet()));
  dom.rowsSelect.addEventListener('change', () => { state.rows = parseInt(dom.rowsSelect.value,10)||9; renderStatus(); if (state.phase === 'idle') buildPreview(); });
  dom.bombsSelect.addEventListener('change', () => { state.bombs = parseInt(dom.bombsSelect.value,10)||1; renderStatus(); if (state.phase === 'idle') buildPreview(); });

  dom.bustRestart.addEventListener('click', () => { Bank.softReset(); closeOverlay('bustOverlay'); refreshHud(); });

  dom.btnLeaderboard.addEventListener('click', async () => {
    openOverlay('leaderboardOverlay');
    dom.lbBox.innerHTML = '<div class="casino-lb-empty">Lade…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || !rows.length) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Noch keine Einträge.</div>'; return; }
      dom.lbBox.innerHTML = rows.map((r,i) => {
        const cls = i===0?'top1':i===1?'top2':i===2?'top3':'';
        const name = String(r.name||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${name}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch(e) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Nicht erreichbar.</div>'; }
  });
  dom.lbClose.addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  dom.lbOverlay.addEventListener('click', e => { if (e.target === dom.lbOverlay) closeOverlay('leaderboardOverlay'); });

  dom.btnCashout.addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (snap.balance <= 0) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || state.phase === 'playing') { toast('Beende die Runde zuerst.', 'danger'); return; }
    dom.coAmount.textContent = Bank.fmtShort(snap.balance);
    try { dom.coName.value = localStorage.getItem('casinoLastName') || ''; } catch(_) {}
    openOverlay('cashoutOverlay');
    setTimeout(() => dom.coName.focus(), 320);
  });
  dom.coCancel.addEventListener('click', () => closeOverlay('cashoutOverlay'));
  dom.coOverlay.addEventListener('click', e => { if (e.target === dom.coOverlay) closeOverlay('cashoutOverlay'); });
  dom.coConfirm.addEventListener('click', async () => {
    const cleaned = LB.cleanName(dom.coName.value);
    if (cleaned.length < 2) { dom.coName.focus(); toast('Name zu kurz.', 'danger'); return; }
    try { localStorage.setItem('casinoLastName', cleaned); } catch(_) {}
    const balance = Bank.snapshot().balance;
    dom.coConfirm.disabled = true; dom.coConfirm.textContent = 'Sende…';
    let ok = false, err = '';
    try { await LB.submit(cleaned, balance); ok = true; } catch(e) { err = e && e.message ? e.message : String(e); }
    Bank.cashOut(); Hist.clear();
    closeOverlay('cashoutOverlay');
    dom.coConfirm.disabled = false; dom.coConfirm.textContent = 'Eintragen';
    if (ok) toast('🎉 Eingetragen mit ' + Bank.fmtShort(balance), 'success');
    else    toast('Cashout ohne Leaderboard (' + err + ')', 'danger');
    refreshHud();
  });

  const FAMILIES = ['neutral','pastel','mint','peach','sky'];
  const THEME_MATRIX = {'neutral:dark':'dark','neutral:light':'light','pastel:light':'pastel','pastel:dark':'pastel-dark','mint:light':'mint','mint:dark':'mint-dark','peach:light':'peach','peach:dark':'peach-dark','sky:light':'sky','sky:dark':'sky-dark'};
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode')||'dark'; curFamily = localStorage.getItem('spyFamily')||'neutral'; } catch(_) {}
  if (!['light','dark'].includes(curMode)) curMode = 'dark';
  if (!FAMILIES.includes(curFamily)) curFamily = 'neutral';
  function applyTheme(mode, family) {
    const key = THEME_MATRIX[family+':'+mode]||'dark';
    document.documentElement.setAttribute('data-theme', key);
    try { localStorage.setItem('spyMode',mode); localStorage.setItem('spyFamily',family); localStorage.setItem('spyTheme',key); } catch(_) {}
    curMode = mode; curFamily = family;
    document.querySelectorAll('#settingsModeToggle button').forEach(b => b.classList.toggle('on', b.dataset.mode===mode));
    document.querySelectorAll('.casino-theme-chip').forEach(b => b.classList.toggle('active', b.dataset.family===family));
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
    if (state.phase === 'playing') { try { Bank.unlockAll(); } catch(_) {} state.phase = 'idle'; }
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    dom.tower.innerHTML = '';
    setControlsRunning(false);
    toast('Neuer Run mit 1.000 €', 'success');
    refreshHud(); renderStatus();
  });

  // ── Toast / Overlay ───────────────────────────────────────────────────────
  function toast(msg, kind) {
    const t = dom.toast;
    t.textContent = msg;
    t.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2400);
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

  // ── Vorschau (vor Spielstart) ──────────────────────────────────────────────
  function buildPreview() {
    dom.tower.innerHTML = '';
    for (let r = 0; r < state.rows; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'tw-row';
      for (let c = 0; c < CFG.cols; c++) {
        const cell = document.createElement('div');
        cell.className = 'tw-cell locked';
        rowEl.appendChild(cell);
      }
      const multEl = document.createElement('div');
      multEl.className = 'tw-row-mult';
      multEl.textContent = `${calcMult(r + 1, state.bombs)}×`;
      rowEl.appendChild(multEl);
      dom.tower.appendChild(rowEl);
    }
  }

  // ── Init ──────────────────────────────────────────────────────────────────
  state.rows  = parseInt(dom.rowsSelect.value,  10) || 9;
  state.bombs = parseInt(dom.bombsSelect.value, 10) || 1;
  writeBet(state.betEur);
  renderStatus();
  buildPreview();
})();
