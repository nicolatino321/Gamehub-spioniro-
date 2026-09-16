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
    balanceBig:    $('dcBalanceBig'),
    betBalance:    $('dcBetBalance'),
    betInput:      $('dcBetInput'),
    btnHalf:       $('dcBtnHalf'),
    btnDouble:     $('dcBtnDouble'),
    btnMax:        $('dcBtnMax'),
    modeUnder:     $('dcModeUnder'),
    modeOver:      $('dcModeOver'),
    dirUnder:      $('dcDirUnder'),
    dirOver:       $('dcDirOver'),
    multDisplay:   $('dcMult'),
    multBig:       $('dcMultBig'),
    potential:     $('dcPotential'),
    btnPlay:       $('dcBtnPlay'),
    slider:        $('dcSlider'),
    sliderThumb:   $('dcSliderThumb'),
    sliderTrack:   $('dcSliderTrack'),
    sliderLabel:   $('dcSliderLabel'),
    chance:        $('dcChance'),
    result:        $('dcResult'),
    resultMarker:  $('dcResultMarker'),
    banner:        $('dcBanner'),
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
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: Number.MAX_SAFE_INTEGER,
    targetRTP: 0.95,
    minChance: 2,     // %
    maxChance: 98,    // %
  };

  // ── Krypto-RNG (gleichverteilte Zahl in [0,1)) ───────────────────────────
  function randomFloat() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 0x100000000;
  }

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',      // 'idle' | 'rolling'
    betEur: 1,
    betCents: 0,
    chance: 50,         // % Trefferwahrscheinlichkeit
    direction: 'under', // 'under' | 'over'
  };

  // ── Multiplier ───────────────────────────────────────────────────────────
  function calcMult(chancePct) {
    const p = Math.max(0.01, chancePct / 100);
    return Math.max(1.01, Math.round((CFG.targetRTP / p) * 100) / 100);
  }

  /**
   * Threshold (0..100) = Slider-Position auf der 0–100-Skala.
   *   Under: Spieler gewinnt wenn roll < threshold  →  threshold == chance
   *   Over:  Spieler gewinnt wenn roll > threshold  →  threshold == 100 - chance
   */
  function threshold() {
    return state.direction === 'under' ? state.chance : (100 - state.chance);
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
    if (dom.balanceBig) dom.balanceBig.textContent = Bank.fmtShort(snap.balance);
    const available = Math.max(0, snap.balance - snap.lockedBet);
    dom.betBalance.textContent = Bank.fmtShort(available);
    if (Bank.isBankrupt(snap) && state.phase !== 'rolling') {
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
  refreshHud();

  // ── Rendering ────────────────────────────────────────────────────────────
  function renderStatus() {
    const m = calcMult(state.chance);
    const mTxt = m.toFixed(2) + '×';
    dom.multDisplay.textContent = mTxt;
    dom.multBig.textContent = mTxt;
    const potCents = Math.floor(state.betEur * 100 * m);
    dom.potential.textContent = (potCents / 100).toLocaleString('de-DE', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
    dom.chance.textContent = state.chance.toFixed(2);

    // Slider visuell positionieren
    const th = threshold();
    document.documentElement.style.setProperty('--threshold', th + '%');
    dom.sliderThumb.style.left = th + '%';

    // Slider-Wert auf threshold synchen, falls von außen geändert
    if (Math.abs(parseFloat(dom.slider.value) - th) > 0.001) {
      dom.slider.value = th;
    }

    // Track-Label
    dom.sliderLabel.textContent = 'Trefferchance';
  }

  function renderDirection() {
    document.body.dataset.mode = state.direction;
    dom.dirUnder.classList.toggle('on', state.direction === 'under');
    dom.dirOver.classList.toggle('on',  state.direction === 'over');
    dom.modeUnder.classList.toggle('on', state.direction === 'under');
    dom.modeOver.classList.toggle('on',  state.direction === 'over');
    renderStatus();
  }

  // ── Spiel-Logik ──────────────────────────────────────────────────────────
  function play() {
    if (state.phase !== 'idle') return;
    const eur = readBet();
    writeBet(eur);
    const cents = Math.round(eur * 100);
    const snap = Bank.snapshot();
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }

    state.betCents = cents;
    state.phase = 'rolling';
    setControlsRunning(true);
    dom.banner.classList.remove('show');
    dom.resultMarker.classList.remove('show');
    dom.result.classList.remove('win', 'lose');
    dom.result.classList.add('rolling');

    // Würfeln
    const roll = randomFloat() * 100;        // 0..100
    const th   = threshold();
    const won  = state.direction === 'under' ? (roll < th) : (roll > th);

    // Rollende Anzeige
    const rollStart = performance.now();
    const ROLL_MS = 900;
    let lastTick = 0;
    function tick(now) {
      const t = now - rollStart;
      if (t >= ROLL_MS) {
        finish(roll, won);
        return;
      }
      if (now - lastTick > 50) {
        const r = randomFloat() * 100;
        dom.result.textContent = r.toFixed(2);
        lastTick = now;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function finish(roll, won) {
    dom.result.classList.remove('rolling');
    dom.result.textContent = roll.toFixed(2);
    dom.result.classList.add(won ? 'win' : 'lose');

    // Marker auf Position der Rollzahl
    dom.resultMarker.style.left = roll + '%';
    dom.resultMarker.classList.add('show');

    const mult = calcMult(state.chance);
    if (won) {
      const payoutCents = Math.floor(state.betCents * mult);
      Bank.settle(state.betCents, payoutCents);
      const delta = payoutCents - state.betCents;
      Hist.record({
        game:'overunder', betCents:state.betCents, payoutCents, deltaCents:delta,
        balanceAfter:Bank.snapshot().balance,
        result: delta > 0 ? 'win' : 'push'
      });
      showBanner(`Gewinn · ${mult.toFixed(2)}× · +${(delta/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`, 'gold');
    } else {
      Bank.settle(state.betCents, 0);
      Hist.record({
        game:'overunder', betCents:state.betCents, payoutCents:0,
        deltaCents:-state.betCents,
        balanceAfter:Bank.snapshot().balance,
        result:'lose'
      });
      showBanner('Daneben! Verloren', 'danger');
    }

    state.phase = 'idle';
    setControlsRunning(false);
    refreshHud();
    if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
  }

  // ── Controls ─────────────────────────────────────────────────────────────
  function setControlsRunning(running) {
    dom.betInput.disabled  = running;
    dom.btnHalf.disabled   = running;
    dom.btnDouble.disabled = running;
    dom.btnMax.disabled    = running;
    dom.slider.disabled    = running;
    dom.dirUnder.disabled  = running;
    dom.dirOver.disabled   = running;
    dom.modeUnder.disabled = running;
    dom.modeOver.disabled  = running;
    dom.btnPlay.disabled   = running;
    dom.btnPlay.textContent = running ? 'Würfelt…' : '▶ Play';
  }

  function showBanner(text, variant) {
    dom.banner.textContent = text;
    dom.banner.className = 'dc-banner show' + (variant === 'danger' ? ' danger' : '');
    setTimeout(() => dom.banner.classList.remove('show'), 2200);
  }

  // ── Slider-Handling ──────────────────────────────────────────────────────
  // Slider-Wert = Threshold-Position (0..100).
  // Under: chance == value          (links Grün, Treffer < value)
  // Over:  chance == 100 - value    (rechts Grün, Treffer > value)
  function onSliderInput() {
    const v = parseFloat(dom.slider.value);
    let chance = state.direction === 'under' ? v : (100 - v);
    chance = Math.max(CFG.minChance, Math.min(CFG.maxChance, chance));
    state.chance = Math.round(chance * 100) / 100;
    // Wenn durch clamp die threshold-Position vom Slider abweicht, gleich nachziehen
    renderStatus();
  }

  function setDirection(dir) {
    if (state.phase === 'rolling') return;
    if (dir !== 'under' && dir !== 'over') return;
    state.direction = dir;
    renderDirection();
  }

  // ── Wires ────────────────────────────────────────────────────────────────
  dom.btnPlay.addEventListener('click', play);
  dom.btnHalf.addEventListener('click', () => writeBet(Math.max(CFG.minBetEur, +(state.betEur / 2).toFixed(2))));
  dom.btnDouble.addEventListener('click', () => writeBet(Math.min(CFG.maxBetEur, +(state.betEur * 2).toFixed(2))));
  dom.btnMax.addEventListener('click', () => {
    const s = Bank.snapshot();
    writeBet(Math.min(CFG.maxBetEur, Math.max(CFG.minBetEur, Math.floor((s.balance - s.lockedBet) / 100))));
  });
  dom.betInput.addEventListener('change', () => writeBet(readBet()));
  dom.betInput.addEventListener('blur',   () => writeBet(readBet()));

  dom.slider.addEventListener('input', onSliderInput);
  dom.slider.addEventListener('change', onSliderInput);

  dom.dirUnder.addEventListener('click',  () => setDirection('under'));
  dom.dirOver.addEventListener('click',   () => setDirection('over'));
  dom.modeUnder.addEventListener('click', () => setDirection('under'));
  dom.modeOver.addEventListener('click',  () => setDirection('over'));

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
        const name = LB.renderName(r);
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${name}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch(e) { dom.lbBox.innerHTML = '<div class="casino-lb-empty">Nicht erreichbar.</div>'; }
  });
  dom.lbClose.addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  dom.lbOverlay.addEventListener('click', e => { if (e.target === dom.lbOverlay) closeOverlay('leaderboardOverlay'); });

  dom.btnCashout.addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || state.phase === 'rolling') { toast('Beende die Runde zuerst.', 'danger'); return; }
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

  // Settings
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
    if (state.phase === 'rolling') { try { Bank.unlockAll(); } catch(_) {} state.phase = 'idle'; }
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    setControlsRunning(false);
    toast('Neuer Run mit 1.000 €', 'success');
    refreshHud(); renderStatus();
  });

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

  // Online-Counter
  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');

  // ── Init ─────────────────────────────────────────────────────────────────
  state.chance = 50;
  state.direction = 'under';
  renderDirection();
  writeBet(state.betEur);
  renderStatus();
})();
