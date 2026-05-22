/**
 * game.js – Chicken Cross
 *
 * Spielprinzip:
 *   • Huhn steht am Bürgersteig (Start-Lane links).
 *   • Vor ihm liegt eine Straße mit 15 Spuren. Auf jeder Spur ist mittig ein
 *     rundes Multiplier-Feld („Mult-Cell").
 *   • Auf das pulsierende Feld der nächsten Spur klicken → Roll: sicher oder Crash.
 *     - Safe: Huhn rückt in diese Spur, Multi-Cell wird grün, nächste Spur pulsiert.
 *     - Crash: Auto fährt durch die Spur, Huhn taumelt weg, Runde ist verloren.
 *   • Cashout in der Sidebar jederzeit ab Spur 1.
 *   • Nach 15 sicheren Spuren = Ziel erreicht, automatischer Max-Cashout.
 *
 * Mathematik:
 *   mult(level, pSafe) = round(RTP / pSafe^level * 100) / 100
 *   Difficulties: easy 0.95, medium 0.85, hard 0.70, daredevil 0.55
 *
 * Multi-Cell ist das einzige Interaktions-Element auf der Spielfläche – es
 * hat dieselbe Aura wie das aktive Tower-Feld (siehe ch-lane.next .ch-mult-cell).
 */

(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;
  const Online = window.CasinoOnline;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:    $('hudBalanceValue'),
    betBalance:    $('chBetBalance'),
    betInput:      $('chBetInput'),
    btnHalf:       $('chBtnHalf'),
    btnDouble:     $('chBtnDouble'),
    btnMax:        $('chBtnMax'),
    difficulty:    $('chDifficulty'),
    nextMult:      $('chNextMult'),
    potential:     $('chPotential'),
    btnPlay:       $('chBtnPlay'),
    road:          $('chRoad'),
    stage:         $('chStage'),
    banner:        $('chBanner'),
    historyChips:  $('chHistoryChips'),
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
    btnLeaderboard:$('btnLeaderboard'),
    btnCashout:    $('btnCashout'),
    btnInfo:       $('btnInfo'),
    infoOverlay:   $('infoOverlay'),
    infoClose:     $('infoClose'),
    infoTable:     $('chInfoTable'),
    onlineCount:   $('onlineCount'),
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: 1_000_000,
    targetRTP: 0.95,
    MAX_STEPS: 15,
    DIFF: {
      easy:      { pSafe: 0.95, label: 'Easy' },
      medium:    { pSafe: 0.85, label: 'Medium' },
      hard:      { pSafe: 0.70, label: 'Hard' },
      daredevil: { pSafe: 0.55, label: 'Daredevil' },
    },
  };

  // ── Krypto-RNG ───────────────────────────────────────────────────────────
  function randomFloat() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 0xffffffff;
  }

  function calcMult(level, pSafe) {
    if (level <= 0) return 1;
    const pCum = Math.pow(pSafe, level);
    return Math.round((CFG.targetRTP / pCum) * 100) / 100;
  }

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',        // 'idle' | 'playing' | 'resolving' | 'lost' | 'won'
    betEur: 1,
    betCents: 0,
    difficulty: 'medium',
    level: 0,             // 0..MAX_STEPS (aktuelle Position des Huhns)
    pendingStep: false,
    history: [],
  };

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
    renderStats();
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
        console.info('[Chicken Bankrupt] Pleite erkannt (<1 €) – Overlay in 1.2s');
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

  // ── Stats ───────────────────────────────────────────────────────────────
  function pSafe() {
    return (CFG.DIFF[state.difficulty] || CFG.DIFF.medium).pSafe;
  }
  function renderStats() {
    const p = pSafe();
    const nextLvl = state.level + 1;
    const nextMult = calcMult(Math.min(nextLvl, CFG.MAX_STEPS), p);
    if (state.phase === 'playing') {
      dom.nextMult.textContent = nextLvl > CFG.MAX_STEPS ? 'Ziel' : (nextMult + '×');
    } else {
      dom.nextMult.textContent = nextMult + '×';
    }
    let potCents;
    if (state.phase === 'playing' && state.level > 0) {
      potCents = state.betCents * calcMult(state.level, p);
    } else {
      potCents = state.betEur * 100 * calcMult(1, p);
    }
    dom.potential.textContent = (Math.floor(potCents) / 100).toLocaleString('de-DE',
      {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
  }

  function renderInfoTable() {
    if (!dom.infoTable) return;
    const order = ['easy','medium','hard','daredevil'];
    dom.infoTable.innerHTML = order.map(key => {
      const d = CFG.DIFF[key];
      const m1 = calcMult(1, d.pSafe);
      const m15 = calcMult(CFG.MAX_STEPS, d.pSafe);
      return `<tr style="border-top:1px solid var(--border)">
        <td style="padding:7px 4px;font-weight:700">${d.label}</td>
        <td style="padding:7px 4px;text-align:right">${Math.round(d.pSafe*100)} %</td>
        <td style="padding:7px 4px;text-align:right;color:var(--muted)">${m1}×</td>
        <td style="padding:7px 4px;text-align:right;color:var(--casino-gold);font-weight:700">${m15}×</td>
      </tr>`;
    }).join('');
  }

  // ── Road / Lanes rendern ────────────────────────────────────────────────
  // Lane 0 = Start, 1..MAX_STEPS = Straßenspuren mit Multi-Cell, MAX_STEPS+1 = Ziel.
  function buildRoad() {
    dom.road.innerHTML = '';
    const p = pSafe();
    // Start
    const start = document.createElement('div');
    start.className = 'ch-lane start';
    start.dataset.lane = '0';
    start.innerHTML = `<div class="ch-lane-label">Start</div>`;
    dom.road.appendChild(start);

    for (let i = 1; i <= CFG.MAX_STEPS; i++) {
      const lane = document.createElement('div');
      lane.className = 'ch-lane';
      lane.dataset.lane = String(i);
      const mult = calcMult(i, p);
      lane.innerHTML = `
        <div class="ch-lane-stripe"></div>
        <div class="ch-mult-cell" data-mult-lane="${i}">${mult}×</div>
      `;
      dom.road.appendChild(lane);
    }

    // Finish
    const finish = document.createElement('div');
    finish.className = 'ch-lane finish';
    finish.dataset.lane = String(CFG.MAX_STEPS + 1);
    finish.innerHTML = `<div class="ch-lane-label">Ziel</div>`;
    dom.road.appendChild(finish);

    // Huhn als absolutes Element (wir verschieben es via left:%)
    const chicken = document.createElement('div');
    chicken.className = 'ch-chicken';
    chicken.id = 'chChicken';
    chicken.textContent = '🐔';
    dom.road.appendChild(chicken);

    highlightLane(0);
    positionChicken(0);
  }

  // Ein-/Aus-Klassen für alle Spuren setzen (aktuelle, vergangene, nächste).
  function highlightLane(currentIdx) {
    const lanes = dom.road.querySelectorAll('.ch-lane');
    lanes.forEach(lane => {
      const idx = parseInt(lane.dataset.lane, 10);
      lane.classList.remove('next', 'passed');
      if (idx > 0 && idx <= currentIdx) lane.classList.add('passed');
      if (state.phase === 'playing' && idx === currentIdx + 1 && idx <= CFG.MAX_STEPS) {
        lane.classList.add('next');
      }
    });
  }

  // Huhn-Position berechnen: zentral in der aktuellen Lane.
  function positionChicken(laneIdx) {
    const chicken = dom.road.querySelector('#chChicken');
    const lane = dom.road.querySelector(`.ch-lane[data-lane="${laneIdx}"]`);
    if (!chicken || !lane) return;
    // Wir nutzen offsetLeft + offsetWidth/2 für die Mitte der Lane relativ zur Road.
    const targetX = lane.offsetLeft + lane.offsetWidth / 2;
    chicken.style.left = `${targetX}px`;
    // Aktuelle Lane in den Sichtbereich scrollen.
    lane.scrollIntoView({behavior:'smooth', block:'nearest', inline:'center'});
  }

  function spawnCar(laneIdx) {
    return new Promise(resolve => {
      const lane = dom.road.querySelector(`.ch-lane[data-lane="${laneIdx}"]`);
      if (!lane) { resolve(); return; }
      const car = document.createElement('div');
      car.className = 'ch-car';
      car.textContent = '🚗';
      lane.appendChild(car);
      requestAnimationFrame(() => car.classList.add('cross'));
      setTimeout(() => { car.remove(); resolve(); }, 620);
    });
  }

  // ── Banner / Toast ──────────────────────────────────────────────────────
  function showBanner(text, variant) {
    dom.banner.textContent = text;
    dom.banner.className = 'ch-banner show' + (variant === 'danger' ? ' danger' : '');
    clearTimeout(showBanner._t);
    showBanner._t = setTimeout(() => dom.banner.classList.remove('show'), 2400);
  }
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

  // ── Controls-State ──────────────────────────────────────────────────────
  // Wenn playing: Play-Button wird zum Cashout-Button (Sidebar). Multi-Cells
  // sind klickbar (über .ch-lane.next). Diff-Auswahl + Bet-Inputs gesperrt.
  function setPlaying(playing) {
    dom.betInput.disabled = playing;
    dom.btnHalf.disabled = playing;
    dom.btnDouble.disabled = playing;
    dom.btnMax.disabled = playing;
    dom.difficulty.disabled = playing;
    if (playing) {
      dom.btnPlay.textContent = state.pendingStep ? 'Warten...' : (state.level > 0 ? 'Cashout' : 'Cashout (1 Feld nötig)');
      dom.btnPlay.classList.add('ch-btn-cashout');
      dom.btnPlay.disabled = state.pendingStep || state.level < 1;
      dom.btnPlay.onclick = doCashout;
    } else {
      dom.btnPlay.textContent = 'Wetten';
      dom.btnPlay.classList.remove('ch-btn-cashout');
      dom.btnPlay.disabled = false;
      dom.btnPlay.onclick = startGame;
    }
  }

  // ── Game-Flow ───────────────────────────────────────────────────────────
  function startGame() {
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }
    state.betCents = cents;
    state.level = 0;
    state.phase = 'playing';
    state.pendingStep = false;
    dom.banner.classList.remove('show');
    buildRoad();
    highlightLane(0);
    setPlaying(true);
    renderStats();
    console.info('[Chicken] Start', { bet: cents, difficulty: state.difficulty, pSafe: pSafe() });
  }

  async function doStep(laneIdx) {
    if (state.phase !== 'playing') return;
    if (state.pendingStep) return;
    if (laneIdx !== state.level + 1) return; // nur die nächste Lane
    if (laneIdx > CFG.MAX_STEPS) return;

    state.pendingStep = true;
    state.phase = 'resolving';
    setPlaying(true);
    // Multi-Cell der next-Lane sperren während der Animation
    const nextLane = dom.road.querySelector(`.ch-lane[data-lane="${laneIdx}"]`);
    if (nextLane) nextLane.classList.remove('next');

    const p = pSafe();
    const r = randomFloat();
    const safe = r < p;
    console.info('[Chicken] Step', { from: state.level, to: laneIdx, pSafe: p, roll: r.toFixed(4), safe });

    if (safe) {
      state.level = laneIdx;
      positionChicken(state.level);
      // Lane als passed markieren (sobald das Huhn drauf steht)
      if (nextLane) nextLane.classList.add('passed');
      await delay(380);

      if (state.level >= CFG.MAX_STEPS) {
        // Ziel erreicht – Huhn rückt in Finish-Spur und Auto-Cashout
        positionChicken(CFG.MAX_STEPS + 1);
        await delay(380);
        const mult = calcMult(CFG.MAX_STEPS, p);
        const payoutCents = Math.floor(state.betCents * mult);
        Bank.settle(state.betCents, payoutCents);
        Hist.record({
          game:'chicken', betCents: state.betCents, payoutCents,
          deltaCents: payoutCents - state.betCents,
          balanceAfter: Bank.snapshot().balance,
          result: 'win',
        });
        showBanner(`Ziel! ${mult}× · +${((payoutCents - state.betCents)/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`, 'gold');
        pushHistory(mult);
        state.phase = 'won';
        state.pendingStep = false;
        setPlaying(false);
        renderStats();
        console.info('[Chicken] Goal', { mult, payout: payoutCents });
        if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
        return;
      }

      state.phase = 'playing';
      state.pendingStep = false;
      highlightLane(state.level);
      setPlaying(true);
      renderStats();
    } else {
      // Crash: Auto kommt, Huhn taumelt
      const carPromise = spawnCar(laneIdx);
      // Huhn bewegt sich erst auf die getroffene Spur, dann Hit
      positionChicken(laneIdx);
      await delay(200);
      const chicken = dom.road.querySelector('#chChicken');
      if (chicken) chicken.classList.add('hit');
      await carPromise;
      const laneEl = dom.road.querySelector(`.ch-lane[data-lane="${laneIdx}"]`);
      if (laneEl) laneEl.classList.add('crashed');
      await delay(360);

      Bank.settle(state.betCents, 0);
      Hist.record({
        game:'chicken', betCents: state.betCents, payoutCents: 0,
        deltaCents: -state.betCents,
        balanceAfter: Bank.snapshot().balance,
        result: 'lose',
      });
      showBanner('Überfahren! Verloren', 'danger');
      pushHistory(0);
      state.phase = 'lost';
      state.pendingStep = false;
      setPlaying(false);
      renderStats();
      console.info('[Chicken] Crashed', { lane: laneIdx, lostCents: state.betCents });
      if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
    }
  }

  function doCashout() {
    if (state.phase !== 'playing' || state.level < 1) return;
    if (state.pendingStep) {
      toast('Warte, bis die Spur aufgelöst ist.', 'danger');
      return;
    }
    const mult = calcMult(state.level, pSafe());
    const payoutCents = Math.floor(state.betCents * mult);
    Bank.settle(state.betCents, payoutCents);
    const delta = payoutCents - state.betCents;
    Hist.record({
      game:'chicken', betCents: state.betCents, payoutCents,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : 'push',
    });
    showBanner(`Cashout · ${mult}× · +${(delta/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`, 'gold');
    pushHistory(mult);
    state.phase = 'won';
    setPlaying(false);
    // Lane mit dem Huhn als „passed" markieren, alle weiteren wieder neutral
    highlightLane(state.level);
    renderStats();
    console.info('[Chicken] Cashout', { level: state.level, mult, payout: payoutCents });
    if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
  }

  function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ── History-Chips ───────────────────────────────────────────────────────
  function pushHistory(mult) {
    state.history.unshift(mult);
    if (state.history.length > 15) state.history.length = 15;
    renderHistoryChips();
  }
  function renderHistoryChips() {
    if (state.history.length === 0) {
      dom.historyChips.innerHTML = '<span style="color:var(--muted);font-size:12px">Noch keine Runden</span>';
      return;
    }
    dom.historyChips.innerHTML = state.history.map(m => {
      const cls = m === 0 ? 'low' : m >= 5 ? 'high' : 'mid';
      const txt = m === 0 ? '✗' : (m + '×');
      return `<span class="ch-chip ${cls}">${txt}</span>`;
    }).join('');
  }

  // ── Klick-Delegation auf Multi-Cells ────────────────────────────────────
  dom.road.addEventListener('click', e => {
    const cell = e.target.closest('.ch-mult-cell');
    if (!cell) return;
    const idx = parseInt(cell.dataset.multLane, 10);
    if (!Number.isFinite(idx)) return;
    doStep(idx);
  });

  // ── Wires ───────────────────────────────────────────────────────────────
  dom.btnPlay.onclick = startGame;
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => {
    const s = Bank.snapshot();
    writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100))));
  });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur', () => writeBet(readBet()));
  dom.difficulty.addEventListener('change', () => {
    if (state.phase === 'playing') return;
    state.difficulty = dom.difficulty.value in CFG.DIFF ? dom.difficulty.value : 'medium';
    renderStats();
    if (state.phase === 'idle') buildRoad();
  });

  dom.bustRestart.addEventListener('click', () => { Bank.softReset(); closeOverlay('bustOverlay'); refreshHud(); });

  // Info-Modal
  dom.btnInfo.addEventListener('click', () => openOverlay('infoOverlay'));
  dom.infoClose.addEventListener('click', () => closeOverlay('infoOverlay'));
  dom.infoOverlay.addEventListener('click', e => { if (e.target === dom.infoOverlay) closeOverlay('infoOverlay'); });

  // Leaderboard
  dom.btnLeaderboard.addEventListener('click', async () => {
    openOverlay('leaderboardOverlay');
    dom.lbBox.innerHTML = '<div class="casino-lb-empty">Lade…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || rows.length === 0) {
        dom.lbBox.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts.</div>';
        return;
      }
      dom.lbBox.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        const name = String(r.name || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${name}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch(e) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Nicht erreichbar.</div>'; }
  });
  dom.lbClose.addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  dom.lbOverlay.addEventListener('click', e => { if (e.target === dom.lbOverlay) closeOverlay('leaderboardOverlay'); });

  // Cashout (Run-Ende)
  dom.btnCashout.addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || state.phase === 'playing' || state.phase === 'resolving') {
      toast('Beende die Runde zuerst.', 'danger');
      return;
    }
    dom.coAmount.textContent = Bank.fmtShort(snap.balance);
    try { dom.coName.value = localStorage.getItem('casinoLastName') || ''; } catch(_) {}
    openOverlay('cashoutOverlay');
    setTimeout(() => dom.coName.focus(), 320);
  });
  dom.coCancel.addEventListener('click', () => closeOverlay('cashoutOverlay'));
  dom.coOverlay.addEventListener('click', e => { if (e.target === dom.coOverlay) closeOverlay('cashoutOverlay'); });
  dom.coConfirm.addEventListener('click', async () => {
    const snap = Bank.snapshot();
    if (snap.lockedBet > 0 || state.phase === 'playing' || state.phase === 'resolving') {
      closeOverlay('cashoutOverlay');
      toast('Beende die Runde zuerst.', 'danger');
      return;
    }
    const cleaned = LB.cleanName(dom.coName.value);
    if (cleaned.length < 2 && window.SpioniroAccount && !window.SpioniroAccount.get()) {
      const acc = await window.SpioniroAccount.requireLogin('Melde dich an, danach kannst du deinen Casino-Score hochladen.');
      if (!acc) return;
      dom.coName.value = acc.name;
    } else if (cleaned.length < 2) { dom.coName.focus(); toast('Name zu kurz.', 'danger'); return; }
    try { localStorage.setItem('casinoLastName', cleaned); } catch(_) {}
    const balance = snap.balance;
    const cashoutResult = Bank.cashOut();
    if (!cashoutResult) {
      closeOverlay('cashoutOverlay');
      toast('Beende die Runde zuerst.', 'danger');
      return;
    }
    dom.coConfirm.disabled = true;
    dom.coConfirm.textContent = 'Sende…';
    let submitOK = false, err = '';
    try { await LB.submit(cleaned, balance); submitOK = true; }
    catch(e) { console.error('[Cashout submit]', e); err = (e && e.message) ? e.message : String(e); }
    Hist.clear();
    closeOverlay('cashoutOverlay');
    dom.coConfirm.disabled = false;
    dom.coConfirm.textContent = 'Eintragen';
    if (submitOK) toast('Eingetragen mit ' + Bank.fmtShort(balance), 'success');
    else          toast('Cashout ohne Leaderboard (' + err + ')', 'danger');
    refreshHud();
  });

  // ── Settings + Theme ────────────────────────────────────────────────────
  const FAMILIES = ['neutral','pastel','mint','peach','sky'];
  const THEME_MATRIX = {
    'neutral:dark':'dark','neutral:light':'light',
    'pastel:light':'pastel','pastel:dark':'pastel-dark',
    'mint:light':'mint','mint:dark':'mint-dark',
    'peach:light':'peach','peach:dark':'peach-dark',
    'sky:light':'sky','sky:dark':'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode') || 'dark'; curFamily = localStorage.getItem('spyFamily') || 'neutral'; } catch(_) {}
  if (!['light','dark'].includes(curMode)) curMode = 'dark';
  if (!FAMILIES.includes(curFamily)) curFamily = 'neutral';
  function applyTheme(mode, family) {
    const key = THEME_MATRIX[family+':'+mode] || 'dark';
    document.documentElement.setAttribute('data-theme', key);
    try { localStorage.setItem('spyMode', mode); localStorage.setItem('spyFamily', family); localStorage.setItem('spyTheme', key); } catch(_) {}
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
    if (state.phase === 'playing') { try { Bank.unlockAll(); } catch(_) {} state.phase = 'idle'; }
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    state.level = 0;
    state.history = [];
    renderHistoryChips();
    buildRoad();
    setPlaying(false);
    refreshHud();
    renderStats();
    toast('Neuer Run mit 1.000 €', 'success');
  });

  // ── Online-Counter ──────────────────────────────────────────────────────
  if (Online && dom.onlineCount) {
    Online.start(n => {
      dom.onlineCount.textContent = String(n);
    });
  }

  // Bei Resize Huhn-Position neu setzen (Lane-Position ändert sich).
  window.addEventListener('resize', () => {
    if (state.phase === 'playing' || state.phase === 'won' || state.phase === 'lost') {
      positionChicken(state.level);
    } else {
      positionChicken(0);
    }
  });

  // ── Init ────────────────────────────────────────────────────────────────
  state.difficulty = dom.difficulty.value in CFG.DIFF ? dom.difficulty.value : 'medium';
  renderInfoTable();
  writeBet(state.betEur);
  buildRoad();
  setPlaying(false);
  renderStats();
})();
