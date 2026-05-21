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
    colsSelect:    $('twCols'),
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
    btnInfo:       $('btnInfo'),
    infoOverlay:   $('infoOverlay'),
    infoClose:     $('infoClose'),
    infoTable:     $('twInfoTable'),
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: 1_000_000,
    targetRTP: 0.95,
    // cols (Breite) und bombs (Bomben pro Reihe) sind einstellbar.
    // Rows ist unendlich – Tower wächst beim Hochklettern endlos weiter.
    PREVIEW_ROWS: 12,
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
  // Pro Reihe: cols Felder, bombs Bomben → P(sichere Reihe) = (cols-bombs)/cols.
  // P_cum(k) = pSafe^k → mult(k) = RTP / P_cum(k).
  function calcMult(level, cols, bombs) {
    if (level <= 0) return 1;
    const safe = Math.max(1, cols - bombs);
    const pSafe = safe / cols;
    const pCum  = Math.pow(pSafe, level);
    return Math.round((CFG.targetRTP / pCum) * 100) / 100;
  }

  // ── State ────────────────────────────────────────────────────────────────
  // rows ist UNENDLICH – der Tower wächst on-demand, sobald der Spieler
  // sich der oberen Render-Grenze nähert. level ist der Sourcecode für die
  // Multiplier-Berechnung und für sein Klettern.
  const state = {
    phase: 'idle',       // 'idle' | 'playing' | 'lost' | 'won'
    betEur: 1,
    betCents: 0,
    cols: 3,             // einstellbar 2..4
    bombs: 1,            // 1..cols-1
    level: 0,            // wie viele Reihen bereits sicher geklettert
    board: [],           // dynamisch wachsendes Array: board[row][col] = true (Mine)
    renderedRows: 0,
  };

  // ── Board-Generierung ────────────────────────────────────────────────────
  function ensureBoardRows(upTo) {
    while (state.board.length < upTo) {
      const row = Array(state.cols).fill(false);
      // bombs zufällige Positionen als Mine setzen (keine Doppelung)
      const positions = Array.from({length: state.cols}, (_, i) => i);
      const b = Math.min(state.bombs, state.cols - 1); // Sicherheitsnetz
      for (let i = 0; i < b; i++) {
        const idx = randomInt(positions.length);
        row[positions[idx]] = true;
        positions.splice(idx, 1);
      }
      state.board.push(row);
    }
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
    if (Bank.isBankrupt(snap) && state.phase !== 'playing') {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        console.info('[Tower Bankrupt] Pleite erkannt (<1 €) – Overlay in 1.2s');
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

  function renderStatus() {
    const m = state.phase === 'playing' && state.level > 0
      ? calcMult(state.level, state.cols, state.bombs)
      : calcMult(1, state.cols, state.bombs);
    dom.multDisplay.textContent = m > 0 ? `${m}×` : '—';
    const pot = state.phase === 'playing'
      ? (state.betCents * (state.level > 0 ? calcMult(state.level, state.cols, state.bombs) : 1)) / 100
      : state.betEur * calcMult(1, state.cols, state.bombs);
    dom.potential.textContent = pot.toLocaleString('de-DE', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
  }

  // ── Tower-Rendering ───────────────────────────────────────────────────────
  // Append-only: bestehende Reihen behalten ihre Klicks/States, neue Reihen
  // werden bei Bedarf nachgeschoben. Damit ist "unendliche" Höhe möglich,
  // ohne den DOM bei jedem Schritt komplett neu zu bauen.
  function buildTower(initialRows) {
    dom.tower.innerHTML = '';
    state.renderedRows = 0;
    appendRowsUpTo(initialRows);
  }

  function appendRowsUpTo(targetRows) {
    for (let r = state.renderedRows; r < targetRows; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'tw-row';
      rowEl.dataset.row = r;

      for (let c = 0; c < state.cols; c++) {
        const cell = document.createElement('div');
        cell.className = 'tw-cell locked';
        cell.dataset.row = r;
        cell.dataset.col = c;
        rowEl.appendChild(cell);
      }

      const multEl = document.createElement('div');
      const m = calcMult(r + 1, state.cols, state.bombs);
      multEl.className = 'tw-row-mult';
      multEl.dataset.row = r;
      multEl.textContent = `${m}×`;
      rowEl.appendChild(multEl);

      dom.tower.appendChild(rowEl);
    }
    state.renderedRows = targetRows;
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
    state.cols  = clampCols(parseInt(dom.colsSelect.value, 10));
    state.bombs = clampBombs(parseInt(dom.bombsSelect.value, 10), state.cols);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }
    state.betCents = cents;
    state.level    = 0;
    state.board    = [];
    ensureBoardRows(CFG.PREVIEW_ROWS);
    state.phase    = 'playing';
    dom.banner.classList.remove('show');
    buildTower(CFG.PREVIEW_ROWS);
    activateRow(0);
    setControlsRunning(true);
    renderStatus();
    console.info('[Tower] Start', { cols: state.cols, bombs: state.bombs, bet: state.betCents });
  }

  function onCellClick(rowIdx, colIdx) {
    if (state.phase !== 'playing') return;
    if (rowIdx !== state.level) return;

    // Sicherheitsnetz: Board kann noch nicht weit genug generiert sein,
    // wenn der Spieler durch einen Klick die nächste Reihe braucht.
    ensureBoardRows(rowIdx + 1);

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

      // Höhe ist unendlich – einfach nächste Reihe aktivieren, ggf. mehr
      // Reihen vor-rendern (Buffer von 6 Reihen über dem aktuellen Level).
      ensureBoardRows(state.level + CFG.PREVIEW_ROWS);
      appendRowsUpTo(state.level + CFG.PREVIEW_ROWS);
      activateRow(state.level);
    }
  }

  function doCashout() {
    if (state.phase !== 'playing' || state.level < 1) return;
    const mult = calcMult(state.level, state.cols, state.bombs);
    const payoutCents = Math.floor(state.betCents * mult);
    Bank.settle(state.betCents, payoutCents);
    const delta = payoutCents - state.betCents;
    Hist.record({ game:'tower', betCents:state.betCents, payoutCents, deltaCents:delta, balanceAfter:Bank.snapshot().balance, result: delta > 0 ? 'win' : 'push' });
    showBanner(`Cashout · ${mult}× · +${(delta/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`, 'gold');
    revealMines(-1, -1);
    state.phase = 'won';
    setControlsRunning(false);
    console.info('[Tower] Cashout', { level: state.level, mult, payout: payoutCents });
    if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
  }

  function clampCols(v) {
    if (!Number.isFinite(v)) return 3;
    return Math.max(2, Math.min(4, v));
  }
  function clampBombs(v, cols) {
    if (!Number.isFinite(v) || v < 1) return 1;
    // Mindestens 1 sicheres Feld muss bleiben, sonst wäre P(safe) = 0.
    return Math.max(1, Math.min(cols - 1, v));
  }

  // Info-Modal-Tabelle befüllen (alle Breite × Bomben-Kombis).
  function renderInfoTable() {
    if (!dom.infoTable) return;
    const rows = [];
    for (let c = 2; c <= 4; c++) {
      for (let b = 1; b < c; b++) {
        const pSafe = (c - b) / c;
        rows.push({
          label: `${c} × ${b}`,
          p: pSafe,
          m1:  calcMult(1,  c, b),
          m5:  calcMult(5,  c, b),
          m10: calcMult(10, c, b),
        });
      }
    }
    dom.infoTable.innerHTML = rows.map(r => `
      <tr style="border-top:1px solid var(--border)">
        <td style="padding:7px 4px;font-weight:700">${r.label}</td>
        <td style="padding:7px 4px;text-align:right">${Math.round(r.p*100)} %</td>
        <td style="padding:7px 4px;text-align:right;color:var(--muted)">${r.m1}×</td>
        <td style="padding:7px 4px;text-align:right">${r.m5}×</td>
        <td style="padding:7px 4px;text-align:right;color:var(--casino-gold);font-weight:700">${r.m10}×</td>
      </tr>
    `).join('');
  }
  // Bomben-Select an die aktuelle Spalten-Anzahl anpassen (max = cols-1).
  function syncBombsOptions() {
    const max = state.cols - 1;
    const cur = clampBombs(parseInt(dom.bombsSelect.value, 10) || 1, state.cols);
    dom.bombsSelect.innerHTML = '';
    for (let b = 1; b <= max; b++) {
      const opt = document.createElement('option');
      opt.value = String(b);
      opt.textContent = String(b);
      if (b === cur) opt.selected = true;
      dom.bombsSelect.appendChild(opt);
    }
    state.bombs = cur;
  }

  function endGame(reason) {
    Bank.settle(state.betCents, 0);
    Hist.record({ game:'tower', betCents:state.betCents, payoutCents:0, deltaCents:-state.betCents, balanceAfter:Bank.snapshot().balance, result:'lose' });
    state.phase = 'lost';
    setControlsRunning(false);
    if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
  }

  function revealMines(skipRow, skipCol) {
    // Nur die bereits gerenderten Reihen interessieren – ungerenderte
    // Bombenpositionen können wir gar nicht im DOM markieren.
    const upTo = Math.min(state.renderedRows, state.board.length);
    for (let r = 0; r < upTo; r++) {
      const row = state.board[r];
      if (!row) continue;
      for (let c = 0; c < state.cols; c++) {
        if (row[c] && !(r === skipRow && c === skipCol)) {
          const cell = dom.tower.querySelector(`.tw-cell[data-row="${r}"][data-col="${c}"]`);
          if (cell && !cell.classList.contains('revealed')) {
            cell.classList.add('revealed', 'mine-end');
            cell.textContent = '💣';
          }
        }
      }
    }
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
    dom.colsSelect.disabled = running;
    dom.bombsSelect.disabled = running;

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
  dom.colsSelect.addEventListener('change', () => {
    state.cols = clampCols(parseInt(dom.colsSelect.value, 10));
    syncBombsOptions();
    renderStatus();
    if (state.phase === 'idle') buildPreview();
  });
  dom.bombsSelect.addEventListener('change', () => {
    state.bombs = clampBombs(parseInt(dom.bombsSelect.value, 10), state.cols);
    renderStatus();
    if (state.phase === 'idle') buildPreview();
  });

  dom.bustRestart.addEventListener('click', () => { Bank.softReset(); closeOverlay('bustOverlay'); refreshHud(); });

  // Info-Modal
  dom.btnInfo.addEventListener('click', () => openOverlay('infoOverlay'));
  dom.infoClose.addEventListener('click', () => closeOverlay('infoOverlay'));
  dom.infoOverlay.addEventListener('click', e => { if (e.target === dom.infoOverlay) closeOverlay('infoOverlay'); });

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
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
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
  // Zeigt die ersten PREVIEW_ROWS Stufen mit ihren Multiplikatoren. Im echten
  // Spiel wachsen weitere Reihen on-demand nach (Höhe ist unendlich).
  function buildPreview() {
    dom.tower.innerHTML = '';
    state.renderedRows = 0;
    for (let r = 0; r < CFG.PREVIEW_ROWS; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'tw-row';
      for (let c = 0; c < state.cols; c++) {
        const cell = document.createElement('div');
        cell.className = 'tw-cell locked';
        rowEl.appendChild(cell);
      }
      const multEl = document.createElement('div');
      multEl.className = 'tw-row-mult';
      multEl.textContent = `${calcMult(r + 1, state.cols, state.bombs)}×`;
      rowEl.appendChild(multEl);
      dom.tower.appendChild(rowEl);
    }
    state.renderedRows = CFG.PREVIEW_ROWS;
  }

  // Online-Counter
  if (window.CasinoOnline) {
    const oc = document.getElementById('onlineCount');
    window.CasinoOnline.start(n => { if (oc) oc.textContent = String(n); });
  }

  // ── Init ──────────────────────────────────────────────────────────────────
  state.cols  = clampCols(parseInt(dom.colsSelect.value, 10));
  syncBombsOptions();
  renderInfoTable();
  writeBet(state.betEur);
  renderStatus();
  buildPreview();
})();
