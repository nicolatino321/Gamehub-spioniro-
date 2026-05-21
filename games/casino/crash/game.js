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
    betBalance:    $('crBetBalance'),
    betInput:      $('crBetInput'),
    btnHalf:       $('crBtnHalf'),
    btnDouble:     $('crBtnDouble'),
    btnMax:        $('crBtnMax'),
    autoCashEnabled: $('crAutoCashEnabled'),
    autoCashAt:    $('crAutoCashAt'),
    multStat:      $('crMultStat'),
    potential:     $('crPotential'),
    btnBet:        $('crBtnBet'),
    stage:         $('crStage'),
    canvas:        $('crCanvas'),
    multDisplay:   $('crMultDisplay'),
    rocket:        $('crRocket'),
    statusLabel:   $('crStatusLabel'),
    historyChips:  $('crHistoryChips'),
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
    tickMs: 50,           // Animations-Intervall
    countdownMs: 3000,    // Wartezeit vor Start
  };

  // ── Crash-Punkt generieren (exponentiell, RTP-konform) ──────────────────
  // P(crash ≤ x) = 1 - RTP/x  für x ≥ 1
  // Inverse: x = RTP / (1 - U)  mit U ∈ [0,1)
  function generateCrashPoint() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const u = arr[0] / 0x100000000;
    if (u >= CFG.targetRTP) return 1.00; // instant crash (Haus-Edge)
    const raw = CFG.targetRTP / (1 - u);
    return Math.max(1.00, Math.round(raw * 100) / 100);
  }

  // ── State ──────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',        // 'idle' | 'countdown' | 'flying' | 'crashed'
    betEur: 1,
    betCents: 0,
    crashAt: 1,
    currentMult: 1,
    betPlaced: false,
    cashedOut: false,
    autoCashAt: 2,
    startTime: 0,
    animFrame: null,
    countdownTimer: null,
    crashHistory: [],     // letzte 20 Crashpunkte
  };

  // ── Bet-Input ───────────────────────────────────────────────────────────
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
    updatePotential();
  }
  function readAutoCash() {
    const t = String(dom.autoCashAt.value||'').trim().replace(',','.').replace('×','');
    const n = parseFloat(t);
    return isFinite(n) && n >= 1.01 ? Math.round(n * 100) / 100 : 2;
  }

  // ── HUD ─────────────────────────────────────────────────────────────────
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    const available = Math.max(0, snap.balance - snap.lockedBet);
    dom.betBalance.textContent = Bank.fmtShort(available);
    if (Bank.isBankrupt(snap) && state.phase !== 'flying' && state.phase !== 'countdown') {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        console.info('[Crash Bankrupt] Pleite erkannt (<1 €) – Overlay in 1.5s');
        _bustTimer = setTimeout(() => {
          _bustTimer = null;
          if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
        }, 1500);
      }
    } else if (_bustTimer) {
      clearTimeout(_bustTimer); _bustTimer = null;
    }
  }
  Bank.subscribe(refreshHud);
  refreshHud();

  function updatePotential() {
    const m = state.phase === 'flying' ? state.currentMult : 1;
    const pot = state.betEur * Math.max(1, m);
    dom.multStat.textContent = m > 1 ? `${m.toFixed(2)}×` : '—';
    dom.potential.textContent = pot.toLocaleString('de-DE', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
  }

  // ── Canvas / Render ─────────────────────────────────────────────────────
  const ctx = dom.canvas.getContext('2d');
  const points = [];  // {t, m} für die Kurve

  function resizeCanvas() {
    const r = dom.stage.getBoundingClientRect();
    dom.canvas.width  = r.width  * devicePixelRatio;
    dom.canvas.height = r.height * devicePixelRatio;
    dom.canvas.style.width  = r.width  + 'px';
    dom.canvas.style.height = r.height + 'px';
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  }

  function getComputedColor(varName) {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  }

  function drawFrame() {
    const W = dom.canvas.width  / devicePixelRatio;
    const H = dom.canvas.height / devicePixelRatio;
    ctx.clearRect(0, 0, W, H);

    if (points.length < 2) return;

    const pad = { left: 48, right: 20, top: 20, bottom: 36 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top  - pad.bottom;

    // Achsen
    const minM = 0.75;
    const maxM = Math.max(2, state.currentMult * 1.15, 3);
    const maxT = Math.max(points[points.length-1].t + 0.5, 4);

    function toX(t) { return pad.left + (t / maxT) * plotW; }
    function toY(m) { return pad.top + plotH - ((m - minM) / (maxM - minM)) * plotH; }

    const crashed = state.phase === 'crashed';
    const cashed  = state.cashedOut;
    const lineColor = crashed ? getComputedColor('--casino-danger')
                    : cashed  ? getComputedColor('--casino-success')
                    :           getComputedColor('--casino-gold');

    // Analytisch glatte Kurve zeichnen: m(t) = exp(0.1*t)
    const lastT = points[points.length-1].t;
    const lastM = points[points.length-1].m;
    const STEPS = 80;

    // Fläche unter Kurve
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(minM));
    for (let i = 0; i <= STEPS; i++) {
      const t = (i / STEPS) * lastT;
      const m = 0.75 * Math.exp(0.1 * t);
      ctx.lineTo(toX(t), toY(m));
    }
    ctx.lineTo(toX(lastT), toY(minM));
    ctx.closePath();
    ctx.fillStyle = lineColor.replace(')', ', 0.08)').replace('rgb', 'rgba');
    ctx.fill();

    // Kurve (glatt)
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(0.75));
    for (let i = 1; i <= STEPS; i++) {
      const t = (i / STEPS) * lastT;
      const m = 0.75 * Math.exp(0.1 * t);
      ctx.lineTo(toX(t), toY(m));
    }
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Rakete positionieren am Kurven-Ende
    if (!crashed) {
      const rx = toX(lastT);
      const ry = toY(lastM);
      // Tangente: dm/dt = 0.1*exp(0.1*t) → in Canvas-Koordinaten umrechnen
      const dmdt = 0.075 * Math.exp(0.1 * lastT);
      // dx/dt in Canvas-Pixeln, dy/dt in Canvas-Pixeln (Y ist invertiert)
      const dxdt = plotW / maxT;
      const dydt = -plotH / (maxM - minM) * dmdt;
      // Emoji 🚀 zeigt diagonal nach rechts-oben (45° = -π/4 von "oben")
      // Wir wollen Rakete in Tangentenrichtung. Tangentenwinkel:
      const tangentAngle = Math.atan2(dydt, dxdt); // im Canvas-Koordinatensystem
      // Emoji-Basis-Orientierung: 🚀 zeigt nach rechts-oben (-45° vom rechten Horizont).
      // Wir wollen es so rotieren dass es entlang der Tangente zeigt:
      const angle = tangentAngle + Math.PI / 4;
      dom.rocket.style.left = (rx - 20) + 'px';
      dom.rocket.style.top  = (ry - 20) + 'px';
      dom.rocket.style.transform = `rotate(${angle}rad)`;
      dom.rocket.style.display = 'block';
    } else {
      dom.rocket.style.display = 'none';
    }

    // Y-Achse Beschriftung
    ctx.fillStyle = getComputedColor('--muted');
    ctx.font = '10px DM Sans, sans-serif';
    ctx.textAlign = 'right';
    const ticks = [1, Math.round((maxM+1)/2*10)/10, Math.round(maxM*10)/10];
    if (state.currentMult < 1) ticks.unshift(0.75);
    for (const t of ticks) {
      const y = toY(t);
      ctx.fillText(t.toFixed(2)+'×', pad.left - 4, y + 3);
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      ctx.moveTo(pad.left, y); ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
    }
  }

  // ── Animationsschleife ──────────────────────────────────────────────────
  function tick() {
    if (state.phase !== 'flying') return;
    const elapsed = (Date.now() - state.startTime) / 1000;
    // Multiplier startet bei 0.75 und wächst exponentiell: m(t) = 0.75 * e^(0.1 * t)
    const raw = 0.75 * Math.exp(0.1 * elapsed);
    state.currentMult = Math.round(raw * 100) / 100;

    points.push({ t: elapsed, m: state.currentMult });
    if (points.length > 300) points.shift();

    drawFrame();
    dom.multDisplay.textContent = state.currentMult.toFixed(2) + '×';
    updatePotential();
    updateBetButton();

    // Auto-Cashout
    if (state.betPlaced && !state.cashedOut && dom.autoCashEnabled.checked) {
      if (state.currentMult >= state.autoCashAt) {
        doCashout();
        return;
      }
    }

    // Crash prüfen
    if (state.currentMult >= state.crashAt) {
      doCrash();
      return;
    }

    state.animFrame = requestAnimationFrame(tick);
  }

  // ── Spielphasen ─────────────────────────────────────────────────────────
  function startCountdown() {
    state.phase = 'countdown';
    state.crashAt = generateCrashPoint();
    state.currentMult = 0.75;
    state.cashedOut = false;
    // NICHT betPlaced zurücksetzen — wenn placeBet() das gesetzt hat,
    // soll der Einsatz bestehen bleiben bis zum nächsten Crash.
    points.length = 0;
    dom.multDisplay.textContent = '0.75×';
    dom.multDisplay.className = 'cr-mult-display';
    dom.rocket.style.display = 'none';
    setStatus('Startet gleich…', false);
    setControlsEnabled(true);

    let remaining = Math.ceil(CFG.countdownMs / 1000);
    dom.statusLabel.textContent = `Startet in ${remaining}s`;
    state.countdownTimer = setInterval(() => {
      remaining--;
      if (remaining > 0) {
        dom.statusLabel.textContent = `Startet in ${remaining}s`;
      } else {
        clearInterval(state.countdownTimer);
        startFlight();
      }
    }, 1000);
  }

  function startFlight() {
    state.phase = 'flying';
    state.startTime = Date.now();
    points.push({ t: 0, m: 0.75 });
    dom.rocket.style.display = 'block';
    setStatus('🚀 Fliegt…', false);
    setControlsEnabled(false);
    resizeCanvas();
    state.animFrame = requestAnimationFrame(tick);
    updateBetButton();
  }

  function doCrash() {
    cancelAnimationFrame(state.animFrame);
    state.phase = 'crashed';
    dom.multDisplay.textContent = state.crashAt.toFixed(2) + '×';
    dom.multDisplay.className = 'cr-mult-display crashed';
    setStatus(`💥 Crash bei ${state.crashAt.toFixed(2)}×`, true);

    if (state.betPlaced && !state.cashedOut) {
      Bank.settle(state.betCents, 0);
      Hist.record({ game:'crash', betCents:state.betCents, payoutCents:0, deltaCents:-state.betCents, balanceAfter:Bank.snapshot().balance, result:'lose' });
      toast(`Crash bei ${state.crashAt.toFixed(2)}× – Einsatz verloren`, 'danger');
    }

    addToHistory(state.crashAt, false);
    state.betPlaced = false;
    state.cashedOut = false;
    updateBetButton();
    setControlsEnabled(false);

    // Nach 1.5s Anzeige zurücksetzen und neue Wette ermöglichen
    setTimeout(() => {
      if (state.phase !== 'crashed') return;
      state.phase = 'idle';
      points.length = 0;
      dom.multDisplay.textContent = '1.00×';
      dom.multDisplay.className = 'cr-mult-display';
      dom.rocket.style.display = 'none';
      setStatus('Bereit für neue Wette', false);
      updateBetButton();
      setControlsEnabled(true);
      drawFrame();
    }, 1500);

    if (Bank.isBankrupt(Bank.snapshot())) { openOverlay('bustOverlay'); return; }
  }

  function doCashout() {
    if (!state.betPlaced || state.cashedOut || state.phase !== 'flying') return;
    state.cashedOut = true;
    const mult = state.currentMult;
    const payoutCents = Math.floor(state.betCents * mult);
    Bank.settle(state.betCents, payoutCents);
    const delta = payoutCents - state.betCents;
    Hist.record({ game:'crash', betCents:state.betCents, payoutCents, deltaCents:delta, balanceAfter:Bank.snapshot().balance, result:'win' });
    dom.multDisplay.className = 'cr-mult-display cashed';
    toast(`Cashout bei ${mult.toFixed(2)}× – +${(delta/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`, 'success');
    updateBetButton();
  }

  function placeBet() {
    if (state.phase === 'flying') {
      if (state.betPlaced && !state.cashedOut) { doCashout(); return; }
      toast('Warte bis die Runde vorbei ist', 'danger');
      return;
    }
    if (state.phase === 'crashed') {
      toast('Warte bis die Runde vorbei ist', 'danger');
      return;
    }
    if (state.phase !== 'countdown' && state.phase !== 'idle') return;
    if (state.betPlaced || state._placing) { return; }
    state._placing = true;
    dom.btnBet.disabled = true;
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) {
      state._placing = false; toast('Nicht genug Guthaben.', 'danger'); updateBetButton(); return;
    }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) {
      state._placing = false; toast('Lock fehlgeschlagen.', 'danger'); updateBetButton(); return;
    }
    state.betCents = cents;
    state.betPlaced = true;
    state._placing = false;
    state.autoCashAt = readAutoCash();
    toast('Einsatz gesetzt ✓', 'success');
    updateBetButton();

    if (state.phase === 'idle') startCountdown();
  }

  // ── Button-Zustand ───────────────────────────────────────────────────────
  function updateBetButton() {
    if (state.phase === 'flying' && state.betPlaced && !state.cashedOut) {
      dom.btnBet.textContent = 'Cashout';
      dom.btnBet.className = 'cr-btn-primary cr-btn-cashout';
      dom.btnBet.disabled = false;
      dom.btnBet.onclick = doCashout;
    } else if (state.phase === 'flying' && !state.betPlaced) {
      dom.btnBet.textContent = 'Warte auf nächste Runde…';
      dom.btnBet.className = 'cr-btn-primary';
      dom.btnBet.disabled = true;
      dom.btnBet.onclick = placeBet;
    } else if (state.phase === 'crashed') {
      dom.btnBet.textContent = 'Warte auf nächste Runde…';
      dom.btnBet.className = 'cr-btn-primary';
      dom.btnBet.disabled = true;
      dom.btnBet.onclick = placeBet;
    } else {
      dom.btnBet.textContent = state.betPlaced && state.phase === 'countdown' ? 'Einsatz gesetzt ✓' : 'Wetten';
      dom.btnBet.className = 'cr-btn-primary';
      dom.btnBet.disabled = state.betPlaced && state.phase === 'countdown';
      dom.btnBet.onclick = placeBet;
    }
  }

  function setControlsEnabled(enabled) {
    dom.betInput.disabled    = !enabled || (state.betPlaced && state.phase === 'countdown');
    dom.btnHalf.disabled     = !enabled || (state.betPlaced && state.phase === 'countdown');
    dom.btnDouble.disabled   = !enabled || (state.betPlaced && state.phase === 'countdown');
    dom.btnMax.disabled      = !enabled || (state.betPlaced && state.phase === 'countdown');
  }

  function setStatus(text, danger) {
    dom.statusLabel.textContent = text;
    dom.statusLabel.style.color = danger ? 'var(--casino-danger)' : '';
  }

  // ── History-Chips ────────────────────────────────────────────────────────
  function addToHistory(mult, _cashed) {
    state.crashHistory.unshift(mult);
    if (state.crashHistory.length > 20) state.crashHistory.pop();
    renderHistory();
  }

  function renderHistory() {
    if (state.crashHistory.length === 0) {
      dom.historyChips.innerHTML = '<span style="color:var(--muted);font-size:12px">Noch keine Runden</span>';
      return;
    }
    dom.historyChips.innerHTML = state.crashHistory.map(m => {
      const cls = m < 1.5 ? 'low' : m < 3 ? 'mid' : 'high';
      return `<span class="cr-chip ${cls}">${m.toFixed(2)}×</span>`;
    }).join('');
  }

  // ── Toast / Overlay ──────────────────────────────────────────────────────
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

  // ── Wires ────────────────────────────────────────────────────────────────
  dom.btnBet.onclick = placeBet;
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => { const s = Bank.snapshot(); writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100)))); });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur', () => writeBet(readBet()));
  dom.autoCashEnabled.addEventListener('change', () => {
    dom.autoCashAt.disabled = !dom.autoCashEnabled.checked;
  });

  dom.bustRestart.addEventListener('click', () => { Bank.softReset(); closeOverlay('bustOverlay'); refreshHud(); });

  // Info-Modal
  const infoBtn = document.getElementById('btnInfo');
  const infoOv  = document.getElementById('infoOverlay');
  const infoCls = document.getElementById('infoClose');
  if (infoBtn && infoOv && infoCls) {
    infoBtn.addEventListener('click', () => openOverlay('infoOverlay'));
    infoCls.addEventListener('click', () => closeOverlay('infoOverlay'));
    infoOv.addEventListener('click', e => { if (e.target === infoOv) closeOverlay('infoOverlay'); });
  }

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
    if (snap.lockedBet > 0 || state.betPlaced) { toast('Beende die Runde zuerst.', 'danger'); return; }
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
  document.getElementById('resetCancel').addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  document.getElementById('resetConfirm').addEventListener('click', () => {
    if (state.betPlaced) { try { Bank.unlockAll(); } catch(_) {} state.betPlaced = false; }
    cancelAnimationFrame(state.animFrame); clearInterval(state.countdownTimer);
    state.phase = 'idle';
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    toast('Neuer Run mit 1.000 €', 'success');
    updateBetButton(); refreshHud();
    startCountdown();
  });

  // ── Resize ───────────────────────────────────────────────────────────────
  window.addEventListener('resize', () => { resizeCanvas(); drawFrame(); });

  // ── Init ─────────────────────────────────────────────────────────────────
  resizeCanvas();
  writeBet(state.betEur);
  updateBetButton();
  startCountdown();

  if (window.CasinoOnline) {
    const oc = document.getElementById('onlineCount');
    window.CasinoOnline.start(n => { if (oc) oc.textContent = String(n); });
  }
})();
