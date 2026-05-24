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
    potential:     $('crPotential'),
    btnPlay:       $('crBtnPlay'),
    die1:          $('crDie1'),
    die2:          $('crDie2'),
    sum:           $('crSum'),
    point:         $('crPoint'),
    phase:         $('crPhase'),
    tries:         $('crTries'),
    rolls:         $('crRolls'),
    banner:        $('crBanner'),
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
    resultCard:    $('crResultCard'),
    resultIcon:    $('crResultIcon'),
    resultTitle:   $('crResultTitle'),
    resultSub:     $('crResultSub'),
    resultDelta:   $('crResultDelta'),
  };

  const CFG = {
    minBetEur: 0.5,
    maxBetEur: 1_000_000,
    MAX_POINT_TRIES: 3,
    MULT_COMEOUT_WIN: 2,   // 7 oder 11 beim ersten Wurf
    MULT_POINT_WIN:   4,   // Zielzahl in Phase 2 wiederholt
    DIE_ROLL_MS: 650,      // Schüttel-Dauer pro Würfel
    DIE_GAP_MS: 280,       // Pause zwischen erstem und zweitem Würfel
  };

  // Pip-Patterns für 1..6 (Slots: tl,tc,tr, ml,mc,mr, bl,bc,br)
  const PIPS = {
    1: ['mc'],
    2: ['tl','br'],
    3: ['tl','mc','br'],
    4: ['tl','tr','bl','br'],
    5: ['tl','tr','mc','bl','br'],
    6: ['tl','tr','ml','mr','bl','br'],
  };

  // ── Krypto-RNG ────────────────────────────────────────────────────────────
  function rollDie() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] % 6) + 1;
  }

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    phase: 'idle',     // 'idle' | 'rolling' | 'point' (zwischen Würfen in Phase 2)
    betEur: 1,
    betCents: 0,
    point: 0,          // 0 = noch keiner / Phase 1
    triesUsed: 0,      // Würfe in Phase 2
    rolls: [],         // {d1,d2,sum,tag}
    busy: false,       // während Würfel-Animation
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
    renderPotential();
  }

  // ── HUD ──────────────────────────────────────────────────────────────────
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    const available = Math.max(0, snap.balance - snap.lockedBet);
    dom.betBalance.textContent = Bank.fmtShort(available);
    if (Bank.isBankrupt(snap) && !state.busy && state.phase === 'idle') {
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
  function renderDie(el, value) {
    el.querySelectorAll('.pip').forEach(p => p.classList.remove('on'));
    const cls = PIPS[value] || [];
    cls.forEach(c => {
      const pip = el.querySelector('.p-' + c);
      if (pip) pip.classList.add('on');
    });
  }

  function renderPotential() {
    const maxCents = Math.floor(state.betEur * 100 * CFG.MULT_POINT_WIN);
    dom.potential.textContent = (maxCents / 100).toLocaleString('de-DE',
      {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
    const bet = state.betEur;
  }

  function renderPhaseUI() {
    if (state.phase === 'idle' && state.point === 0) {
      dom.phase.textContent = 'Start';
      dom.point.textContent = '—';
      dom.tries.textContent = '— / 3';
    } else if (state.point > 0) {
      dom.phase.textContent = 'Punkt';
      dom.point.textContent = String(state.point);
      dom.tries.textContent = `${state.triesUsed} / ${CFG.MAX_POINT_TRIES}`;
    }
  }

  function setResult(state, icon, title, sub, deltaCents) {
    dom.resultCard.dataset.state = state;
    dom.resultIcon.textContent = icon;
    dom.resultTitle.textContent = title;
    dom.resultSub.textContent = sub || '';
    if (deltaCents == null) {
      dom.resultDelta.textContent = '';
    } else {
      const eur = deltaCents / 100;
      const sign = eur > 0 ? '+' : eur < 0 ? '−' : '±';
      dom.resultDelta.textContent = sign + Math.abs(eur).toLocaleString('de-DE',
        {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
    }
  }

  function renderRolls() {
    if (!state.rolls.length) {
      dom.rolls.innerHTML = '<div class="cr-rolls-empty">Noch kein Wurf.</div>';
      return;
    }
    dom.rolls.innerHTML = state.rolls.map((r, i) => {
      const cls = r.tag === 'win' || r.tag === 'hit' ? 'win'
                : r.tag === 'lose' ? 'lose'
                : r.tag === 'point' ? 'point'
                : 'neutral';
      const lbl = r.tag === 'win'   ? 'Win'
                : r.tag === 'hit'   ? 'Hit'
                : r.tag === 'lose'  ? 'Loss'
                : r.tag === 'point' ? 'Punkt'
                : '—';
      return `<div class="cr-roll-row">
        <span>#${i+1} · ${r.d1} + ${r.d2}</span>
        <span class="roll-val">${r.sum}</span>
        <span class="tag ${cls}">${lbl}</span>
      </div>`;
    }).join('');
  }

  // ── Würfel-Animation ──────────────────────────────────────────────────────
  // Würfelt einen einzelnen Würfel: schüttelt für DIE_ROLL_MS ms mit
  // wechselnden Zufalls-Augenzahlen, landet dann auf finalValue und
  // ruft done() auf.
  function animateOneDie(el, finalValue, done) {
    el.classList.remove('land', 'waiting');
    el.classList.add('rolling');
    const start = performance.now();
    let lastTick = 0;
    function tick(now) {
      const t = now - start;
      if (t >= CFG.DIE_ROLL_MS) {
        el.classList.remove('rolling');
        renderDie(el, finalValue);
        // Lande-Bounce
        el.classList.add('land');
        setTimeout(() => el.classList.remove('land'), 350);
        done();
        return;
      }
      if (now - lastTick > 70) {
        renderDie(el, rollDie());
        lastTick = now;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // Beide Würfel nacheinander rollen. Zwischenpause für mehr Spannung.
  function animateRoll(d1, d2, done) {
    dom.sum.textContent = '—';
    dom.sum.classList.remove('win', 'lose', 'point');
    // Würfel 2 wartet (visuell gedimmt) bis Würfel 1 gelandet ist
    dom.die2.classList.add('waiting');
    renderDie(dom.die2, 1);
    animateOneDie(dom.die1, d1, () => {
      // Erste Zahl bereits anzeigen (als „1 + ?“)
      dom.sum.textContent = String(d1) + ' + ?';
      setTimeout(() => {
        dom.die2.classList.remove('waiting');
        animateOneDie(dom.die2, d2, () => {
          dom.sum.textContent = String(d1 + d2);
          done();
        });
      }, CFG.DIE_GAP_MS);
    });
  }

  // ── Spiel-Logik ──────────────────────────────────────────────────────────
  function play() {
    if (state.busy) return;

    if (state.phase === 'idle' && state.point === 0) {
      // Neuer Round-Start – Einsatz locken
      const eur = readBet();
      writeBet(eur);
      const cents = Math.round(eur * 100);
      const snap = Bank.snapshot();
      if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
      if (snap.freshFromBust) Hist.clear();
      if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }

      state.betCents = cents;
      state.point = 0;
      state.triesUsed = 0;
      state.rolls = [];
      renderRolls();
      renderPhaseUI();
      setResult('idle', '🎲', 'Wirf die Würfel…', 'Erster Wurf: 7/11 = Gewinn, 2/3/12 = Loss, Rest = Zielzahl.', null);
      dom.banner.classList.remove('show');
    }

    // Würfeln
    state.busy = true;
    setControlsRunning(true);
    const d1 = rollDie(), d2 = rollDie(), sum = d1 + d2;

    animateRoll(d1, d2, () => {
      if (state.point === 0) {
        resolveComeOut(d1, d2, sum);
      } else {
        resolvePointRoll(d1, d2, sum);
      }
      state.busy = false;
    });
  }

  function resolveComeOut(d1, d2, sum) {
    if (sum === 2 || sum === 3 || sum === 12) {
      // Craps – sofort verloren
      pushRoll(d1, d2, sum, 'lose');
      setResult('lose', '💸', `Craps! Summe ${sum} = Verloren`,
        'Beim ersten Wurf verlieren 2, 3 und 12 sofort.', -state.betCents);
      finishLose();
      dom.sum.classList.add('lose');
      showBanner(`Craps! ${sum} → Verloren`, 'danger');
    } else if (sum === 7 || sum === 11) {
      // Natural – sofort gewonnen mit 2×
      const payout = Math.floor(state.betCents * CFG.MULT_COMEOUT_WIN);
      pushRoll(d1, d2, sum, 'win');
      setResult('win', '🎉', `Natural ${sum}! · 2× Gewinn`,
        `Du hast +${((payout - state.betCents)/100).toLocaleString('de-DE',{minimumFractionDigits:2})} € gewonnen.`,
        payout - state.betCents);
      finishWin(CFG.MULT_COMEOUT_WIN);
      dom.sum.classList.add('win');
      showBanner(`Natural ${sum}! · 2× Gewinn`, 'gold');
    } else {
      // Point gesetzt (4,5,6,8,9,10)
      state.point = sum;
      pushRoll(d1, d2, sum, 'point');
      setResult('point', '🎯', `Zielzahl ${sum} gesetzt`,
        `Wirf nochmal die ${sum} für 4× Gewinn – aber wirf keine 7!`, null);
      dom.sum.classList.add('point');
      renderPhaseUI();
      setControlsRunning(false);
      dom.btnPlay.textContent = '🎲 Punkt würfeln';
    }
  }

  function resolvePointRoll(d1, d2, sum) {
    state.triesUsed++;
    if (sum === state.point) {
      // Hit – 4× Gewinn
      const payout = Math.floor(state.betCents * CFG.MULT_POINT_WIN);
      pushRoll(d1, d2, sum, 'hit');
      setResult('win', '🏆', `Punkt ${sum} getroffen! · 4× Gewinn`,
        `Du hast +${((payout - state.betCents)/100).toLocaleString('de-DE',{minimumFractionDigits:2})} € gewonnen.`,
        payout - state.betCents);
      finishWin(CFG.MULT_POINT_WIN);
      dom.sum.classList.add('win');
      showBanner(`Punkt ${sum} getroffen! · 4× Gewinn`, 'gold');
    } else if (sum === 7) {
      // Seven-Out – verloren
      pushRoll(d1, d2, sum, 'lose');
      setResult('lose', '💸', 'Seven-Out · Verloren',
        'Eine 7 in der Punkt-Phase beendet die Runde sofort.', -state.betCents);
      finishLose();
      dom.sum.classList.add('lose');
      showBanner('Seven-Out → Verloren', 'danger');
    } else {
      // Neutral
      pushRoll(d1, d2, sum, 'neutral');
      renderPhaseUI();
      if (state.triesUsed >= CFG.MAX_POINT_TRIES) {
        // Push – Einsatz zurück
        setResult('push', '🤝', '3 Würfe ohne Treffer · Einsatz zurück',
          `Weder Zielzahl ${state.point} noch eine 7 in 3 Versuchen – Push.`, 0);
        finishPush();
        showBanner('3 Würfe vorbei · Einsatz zurück', 'push');
      } else {
        const left = CFG.MAX_POINT_TRIES - state.triesUsed;
        setResult('point', '🎯', `Daneben (${sum}) · ${left} Versuch${left===1?'':'e'} übrig`,
          `Wirf nochmal die ${state.point} – und vermeide die 7.`, null);
        setControlsRunning(false);
        dom.btnPlay.textContent = `🎲 Punkt würfeln (${left} übrig)`;
      }
    }
  }

  function pushRoll(d1, d2, sum, tag) {
    state.rolls.push({ d1, d2, sum, tag });
    renderRolls();
  }

  function finishWin(mult) {
    const payoutCents = Math.floor(state.betCents * mult);
    Bank.settle(state.betCents, payoutCents);
    const delta = payoutCents - state.betCents;
    Hist.record({
      game:'craps', betCents:state.betCents, payoutCents, deltaCents:delta,
      balanceAfter:Bank.snapshot().balance,
      result: delta > 0 ? 'win' : 'push'
    });
    endRound();
  }

  function finishLose() {
    Bank.settle(state.betCents, 0);
    Hist.record({
      game:'craps', betCents:state.betCents, payoutCents:0,
      deltaCents:-state.betCents,
      balanceAfter:Bank.snapshot().balance,
      result:'lose'
    });
    endRound();
  }

  function finishPush() {
    // Einsatz zurück
    Bank.settle(state.betCents, state.betCents);
    Hist.record({
      game:'craps', betCents:state.betCents, payoutCents:state.betCents,
      deltaCents:0,
      balanceAfter:Bank.snapshot().balance,
      result:'push'
    });
    endRound();
  }

  function endRound() {
    state.phase = 'idle';
    state.point = 0;
    state.triesUsed = 0;
    setControlsRunning(false);
    refreshHud();
    renderPhaseUI();
    if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');
  }

  // ── Controls ─────────────────────────────────────────────────────────────
  function setControlsRunning(running) {
    // running == true → während der Würfel-Animation
    dom.btnPlay.disabled    = running;
    dom.betInput.disabled   = running || state.point > 0;
    dom.btnHalf.disabled    = running || state.point > 0;
    dom.btnDouble.disabled  = running || state.point > 0;
    dom.btnMax.disabled     = running || state.point > 0;
    if (!running) {
      if (state.point === 0) {
        dom.btnPlay.textContent = '▶ Werfen';
      }
    } else {
      dom.btnPlay.textContent = 'Würfelt…';
    }
  }

  function showBanner(text, variant) {
    dom.banner.textContent = text;
    dom.banner.className = 'cr-banner show' + (variant === 'danger' ? ' danger' : variant === 'push' ? ' push' : '');
    setTimeout(() => dom.banner.classList.remove('show'), 2400);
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
    if (snap.lockedBet > 0 || state.busy || state.point > 0) { toast('Beende die Runde zuerst.', 'danger'); return; }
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
    if (state.point > 0 || state.busy) { try { Bank.unlockAll(); } catch(_) {} }
    state.phase = 'idle'; state.point = 0; state.triesUsed = 0; state.rolls = []; state.busy = false;
    Bank.resetRun(); Hist.clear();
    closeOverlay('resetConfirmOverlay');
    setControlsRunning(false);
    renderPhaseUI();
    renderRolls();
    renderDie(dom.die1, 1); renderDie(dom.die2, 1);
    dom.sum.textContent = '—'; dom.sum.classList.remove('win','lose','point');
    setResult('idle', '🎲', 'Bereit zum Wurf', 'Setze deinen Einsatz und klicke „Werfen".', null);
    toast('Neuer Run mit 1.000 €', 'success');
    refreshHud();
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
  renderDie(dom.die1, 1);
  renderDie(dom.die2, 1);
  writeBet(state.betEur);
  renderPhaseUI();
  renderRolls();
})();
