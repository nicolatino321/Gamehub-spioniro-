/**
 * game.js – Roulette: animiertes Rad, Tisch-Layout, Bets, Settle.
 *
 * State:
 *   phase     'betting' | 'spinning' | 'over'
 *   bets      Map<betKey, amountCents>
 *               betKey ist 'straight:N' (N=0..36) oder 'red'|'black'|... für Outsides.
 *   activeChip aktuell ausgewählter Chip-Wert (€)
 *   lastNumbers letzte Ergebnisse (max 10)
 *
 * Animation:
 *   Rotor dreht sich N volle Umdrehungen, dann landet die Ball-Position auf
 *   der Pocket-Mitte des Gewinn-Pockets. Ball rotiert gegenläufig.
 */

(function () {
  'use strict';

  const Bank  = window.CasinoBank;
  const Anim  = window.CasinoAnim;
  const Hist  = window.CasinoHistory;
  const LB    = window.CasinoLeaderboard;
  const R     = window.CasinoRoulette;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance:   $('hudBalanceValue'),
    hudBox:       $('hudBalance'),
    rotor:        $('roRotor'),
    ball:         $('roBall'),
    banner:       $('roBanner'),
    lastBar:      $('roLastBar'),
    inside:       $('roInside'),
    chipRow:      $('roChipRow'),
    totalBet:     $('roTotalBet'),
    btnSpin:      $('roBtnSpin'),
    btnClear:     $('roBtnClear'),
    btnUndo:      $('roBtnUndo'),
    toast:        $('toast'),
    bustOverlay:  $('bustOverlay'),
    bustRestart:  $('bustRestart'),
    btnLeaderboard: $('btnLeaderboard'),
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
    chipChoices: [25, 100, 500, 1000, 5000, 10000, 50000],
    minBetEur: 1,
    // Kein künstliches Setzlimit mehr – Spieler kann beliebige Beträge setzen,
    // solange sein Guthaben ausreicht. Die technische Grenze ist
    // Number.MAX_SAFE_INTEGER (Bank.MAX_BALANCE_CENTS = 10^15 Cent).
    maxBetEur: Number.MAX_SAFE_INTEGER,
    spinMs: 4800,
    rotorTurns: 6,        // Basis-Umdrehungen Rotor
    ballTurns: 11,        // Basis-Umdrehungen Ball (gegenläufig)
  };

  const state = {
    phase: 'betting',
    bets: new Map(),
    history: [],           // letzte Bet-Settings für Undo
    activeChip: 5,
    lastNumbers: [],
    rotorOffsetRad: 0,
  };

  // ── Wheel-SVG aufbauen ────────────────────────────────────────────────────
  function buildRotor() {
    const cx = 180, cy = 180, rOut = 160, rIn = 42;
    const N = R.WHEEL_ORDER.length;
    const segAngle = (Math.PI * 2) / N;
    const parts = [];
    R.WHEEL_ORDER.forEach((num, i) => {
      // Pocket i belegt Winkelbereich [i*seg - seg/2, i*seg + seg/2]
      // mit 0 = 12 Uhr (-Math.PI/2).
      const a0 = (i - 0.5) * segAngle - Math.PI / 2;
      const a1 = (i + 0.5) * segAngle - Math.PI / 2;
      const x0o = cx + rOut * Math.cos(a0), y0o = cy + rOut * Math.sin(a0);
      const x1o = cx + rOut * Math.cos(a1), y1o = cy + rOut * Math.sin(a1);
      const x0i = cx + rIn  * Math.cos(a0), y0i = cy + rIn  * Math.sin(a0);
      const x1i = cx + rIn  * Math.cos(a1), y1i = cy + rIn  * Math.sin(a1);
      const color = R.colorOf(num);
      const fill = color === 'red'   ? '#bc1818' :
                   color === 'black' ? '#0e0e14' : '#1f8f48';
      // Pfad: außen → andere außen → innen → andere innen
      const path = `M ${x0o.toFixed(1)} ${y0o.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${x1o.toFixed(1)} ${y1o.toFixed(1)} L ${x1i.toFixed(1)} ${y1i.toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${x0i.toFixed(1)} ${y0i.toFixed(1)} Z`;
      parts.push(`<path d="${path}" fill="${fill}" stroke="#f0c860" stroke-width="0.5" opacity="0.96"/>`);
      // Zahlen-Label: weiter außen + kleiner, damit die Pocket-Farbe dominiert
      const am = i * segAngle - Math.PI / 2;
      const tr = rOut * 0.84;
      const tx = cx + tr * Math.cos(am);
      const ty = cy + tr * Math.sin(am);
      const rot = (am * 180 / Math.PI) + 90;
      parts.push(`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#fff" font-family="Syne, sans-serif" font-weight="800" font-size="8" text-anchor="middle" dominant-baseline="middle" transform="rotate(${rot.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})">${num}</text>`);
    });
    // Frets (Trenner-Striche zum Glanz)
    for (let i = 0; i < N; i++) {
      const a = (i - 0.5) * segAngle - Math.PI / 2;
      const x1 = cx + rIn * Math.cos(a);
      const y1 = cy + rIn * Math.sin(a);
      const x2 = cx + rOut * Math.cos(a);
      const y2 = cy + rOut * Math.sin(a);
      parts.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#f0c860" stroke-width="0.8" opacity="0.6"/>`);
    }
    dom.rotor.innerHTML = parts.join('');
  }

  // ── Tisch-Inside-Bauen ────────────────────────────────────────────────────
  function buildInside() {
    const grid = dom.inside;
    grid.innerHTML = '';
    // 0 nimmt linke Säule, 1-36 ein 3x12 Grid rechts daneben (3. Reihe = 1,2,3,...)
    const zero = document.createElement('div');
    zero.className = 'ro-num green ro-cell-zero';
    zero.dataset.bet = 'straight:0';
    zero.textContent = '0';
    grid.appendChild(zero);

    // Layout 3 rows × 12 cols. Top row (row=1) = 3,6,9,...,36. Bot row (row=3) = 1,4,7,...,34.
    // grid-row 1..3, grid-column 2..13
    for (let col = 0; col < 12; col++) {
      for (let row = 0; row < 3; row++) {
        const num = (col * 3) + (3 - row);
        const el = document.createElement('div');
        el.className = 'ro-num ' + R.colorOf(num);
        el.dataset.bet = 'straight:' + num;
        el.style.gridColumn = String(col + 2);
        el.style.gridRow    = String(row + 1);
        el.textContent = String(num);
        grid.appendChild(el);
      }
    }
    // Column-Bets rechts (col1 = bottom row, col3 = top row)
    [['col1', 3], ['col2', 2], ['col3', 1]].forEach(([id, row]) => {
      const el = document.createElement('div');
      el.className = 'ro-col-bet ' + id;
      el.dataset.bet = id;
      el.style.gridRow = String(row);
      el.textContent = '2:1';
      grid.appendChild(el);
    });
  }

  // ── Chips rendern ─────────────────────────────────────────────────────────
  const CHIP_DENOMS = {
    25:    { cls: 'chip-25',    label: '25' },
    100:   { cls: 'chip-100',   label: '100' },
    500:   { cls: 'chip-500',   label: '500' },
    1000:  { cls: 'chip-1000',  label: '1K' },
    5000:  { cls: 'chip-5000',  label: '5K' },
    10000: { cls: 'chip-10000', label: '10K' },
    50000: { cls: 'chip-50000', label: '50K' },
  };
  function renderChipRow() {
    dom.chipRow.innerHTML = '';
    for (const v of CFG.chipChoices) {
      const denom = CHIP_DENOMS[v];
      if (!denom) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ro-chip-btn' + (v === state.activeChip ? ' active' : '');
      btn.dataset.value = v;
      btn.setAttribute('aria-label', v + ' €');
      btn.innerHTML = `
        <div class="casino-chip ${denom.cls}">
          <div class="casino-chip-inner">
            <div class="casino-chip-edge"></div>
            <div class="casino-chip-face"><span class="casino-chip-label">${denom.label}</span></div>
          </div>
        </div>
        <div class="ro-chip-btn-label">${v}€</div>`;
      btn.addEventListener('click', () => {
        state.activeChip = v;
        document.querySelectorAll('.ro-chip-btn').forEach(b => b.classList.toggle('active', +b.dataset.value === v));
      });
      dom.chipRow.appendChild(btn);
    }
  }

  // ── Bet-Logik ─────────────────────────────────────────────────────────────
  function totalBetCents() {
    let t = 0;
    state.bets.forEach(v => t += v);
    return t;
  }
  function renderTotal() {
    const totalEur = Math.floor(totalBetCents() / 100);
    dom.totalBet.textContent = totalEur.toLocaleString('de-DE');
    refreshHud();
    dom.btnSpin.disabled = totalEur === 0 || state.phase !== 'betting';
    dom.btnClear.disabled = totalEur === 0 || state.phase !== 'betting';
    dom.btnUndo.disabled = state.history.length === 0 || state.phase !== 'betting';
  }
  let _bustTimer = null;
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtNum(snap.balance);
    if (Bank.isBankrupt(snap) && state.phase !== 'spinning') {
      if (!_bustTimer && !dom.bustOverlay.classList.contains('show')) {
        console.info('[Roulette Bankrupt] Pleite erkannt (<1 €) – Overlay in 1.2s');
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

  /** Snapshot der Bets für Undo abspeichern. */
  function pushHistory() {
    state.history.push(new Map(state.bets));
    if (state.history.length > 30) state.history.shift();
  }

  function placeBet(key) {
    if (state.phase !== 'betting') return;
    const snap = Bank.snapshot();
    const addCents = state.activeChip * 100;
    const available = snap.balance - snap.lockedBet - totalBetCents();
    if (addCents > available) { toast('Nicht genug Guthaben.', 'danger'); return; }
    const current = state.bets.get(key) || 0;
    const next = current + addCents;
    // Roulette hat KEIN Field-Limit mehr – Guthaben-Check oben reicht.
    console.info('[Roulette Bet]', { key, addCents, total: next });
    pushHistory();
    state.bets.set(key, next);
    renderBetMarker(key);
    renderTotal();
  }

  function clearAll() {
    if (state.phase !== 'betting' || state.bets.size === 0) return;
    pushHistory();
    state.bets.clear();
    document.querySelectorAll('.ro-bet-marker').forEach(el => el.remove());
    renderTotal();
  }

  function undo() {
    if (state.history.length === 0 || state.phase !== 'betting') return;
    state.bets = state.history.pop();
    document.querySelectorAll('.ro-bet-marker').forEach(el => el.remove());
    state.bets.forEach((amt, key) => renderBetMarker(key));
    renderTotal();
  }

  function renderBetMarker(key) {
    const target = document.querySelector(`[data-bet="${CSS.escape(key)}"]`);
    if (!target) return;
    let marker = target.querySelector('.ro-bet-marker');
    const eur = Math.floor((state.bets.get(key) || 0) / 100);
    if (!marker) {
      marker = document.createElement('div');
      marker.className = 'ro-bet-marker';
      target.appendChild(marker);
    } else {
      // Re-Trigger Animation
      marker.classList.remove('ro-bet-marker');
      void marker.offsetWidth;
      marker.classList.add('ro-bet-marker');
    }
    marker.textContent = eur >= 1000 ? Math.floor(eur / 1000) + 'K' : String(eur);
  }

  // ── Spin-Animation ────────────────────────────────────────────────────────
  function easeInCubic(t) { return t * t * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeOutQuint(t) { return 1 - Math.pow(1 - t, 5); }
  function spinCurve(t) {
    if (t < 0.18) return 0.11 * easeInCubic(t / 0.18);
    if (t < 0.62) return 0.11 + 0.50 * ((t - 0.18) / 0.44);
    return 0.61 + 0.39 * easeOutQuint((t - 0.62) / 0.38);
  }

  async function spin() {
    if (state.phase !== 'betting') return;
    if (totalBetCents() === 0) { toast('Setze zuerst einen Chip.', 'danger'); return; }
    const snap = Bank.snapshot();
    const total = totalBetCents();
    if (snap.balance - snap.lockedBet < total) { toast('Guthaben reicht nicht.', 'danger'); return; }
    // Erster Bet nach Auto-Recovery → alte Historie verwerfen
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(total)) { toast('Lock fehlgeschlagen.', 'danger'); return; }

    state.phase = 'spinning';
    dom.btnSpin.disabled = true;
    dom.btnClear.disabled = true;
    dom.btnUndo.disabled = true;
    dom.banner.classList.remove('show');
    const wheelBox = dom.ball.parentElement;
    // Rad einblenden (ist außerhalb des Spins versteckt)
    const stageEl = document.getElementById('roStage');
    if (stageEl) stageEl.classList.add('spin-active');
    wheelBox.classList.add('spinning');
    // Ball erst beim Spin einblenden – nicht immer permanent oben sichtbar.
    dom.ball.classList.add('visible');

    const winNum = R.spin();
    const angleWin = R.angleOf(winNum); // 0 = 12 Uhr
    const rotorTurns = CFG.rotorTurns + Math.floor(Math.random() * 3);
    const ballTurns = CFG.ballTurns + Math.floor(Math.random() * 4);
    const spinMs = CFG.spinMs + Math.floor(Math.random() * 450);

    // Wir wollen, dass die Pocket-Mitte am Ende OBEN unter dem Pointer ist.
    // Rotor-Winkel(rotorTheta) verschiebt 12-Uhr-Pocket-Position.
    // Wenn die Pocket-Position vor Drehung auf angleWin liegt, muss der Rotor
    // um -angleWin gedreht werden, damit sie oben landet.
    const targetRotor = -angleWin + Math.PI * 2 * rotorTurns;
    const startRotor  = state.rotorOffsetRad % (Math.PI * 2);
    const deltaRotor  = targetRotor - startRotor;

    // Ball läuft gegenläufig (negative Richtung) mit mehr Umdrehungen, landet
    // dann an der Pocket-Position (12 Uhr).
    const ballStart = 0;                       // Startwinkel des Balls (12 Uhr)
    const ballEnd   = -Math.PI * 2 * ballTurns; // gegenläufig

    const wheelHalf = dom.ball.parentElement.getBoundingClientRect().width / 2;
    const rOuter = Math.max(45, wheelHalf * 0.80);   // Ball läuft erst auf äußerem Track
    const rInner = Math.max(35, wheelHalf * 0.62);   // Ende sitzt nahe Pocket-Mitte

    /**
     * Realistischer Ball-Radius: erst kreisen am äußeren Track, dann
     * "fällt" der Ball ab ca. 55% der Spin-Dauer Richtung Pocket-Mitte.
     * Während des Falls werden kleine Bounces simuliert (sinus-modulierte
     * Wackler), die in den letzten 10% komplett ausgedämpft sind.
     */
    function ballRadiusAt(t) {
      if (t < 0.55) return rOuter;
      const fall = (t - 0.55) / 0.45; // 0..1
      const fEase = 1 - Math.pow(1 - fall, 3); // easeOutCubic
      let r = rOuter + (rInner - rOuter) * fEase;
      if (fall < 0.85) {
        // ein paar Bounces beim "Springen über Frets"
        const bounceAmp = 4 * (1 - fall);
        r += Math.sin(fall * Math.PI * 7) * bounceAmp;
      }
      return r;
    }

    /** Kleine Winkel-Jitter (rotation drift wegen Frets/Reibung). */
    function angleJitterAt(t) {
      if (t > 0.95) return 0;
      return Math.sin(t * 38) * (1 - t) * 0.02;
    }

    const t0 = performance.now();
    const dur = spinMs;
    return new Promise((resolve) => {
      function step(now) {
        const t = Math.min(1, (now - t0) / dur);
        const eR = spinCurve(t);
        const eB = spinCurve(t);
        const rotor = startRotor + deltaRotor * eR;
        const ball  = ballStart + (ballEnd - ballStart) * eB + angleJitterAt(t);
        dom.rotor.style.transform = `rotate(${(rotor * 180 / Math.PI).toFixed(2)}deg)`;
        const r = ballRadiusAt(t);
        const bx = Math.sin(ball) * r;
        const by = -Math.cos(ball) * r;
        dom.ball.style.transform = `translate(${bx.toFixed(2)}px, ${by.toFixed(2)}px)`;
        if (t < 1) requestAnimationFrame(step);
        else { state.rotorOffsetRad = rotor; resolve(); }
      }
      requestAnimationFrame(step);
    }).then(() => settle(winNum));
  }

  // ── Settle ────────────────────────────────────────────────────────────────
  async function settle(winNum) {
    let totalPayout = 0;
    const totalCents = totalBetCents();
    state.bets.forEach((amount, key) => {
      const [type, numStr] = key.split(':');
      const betObj = { type, number: numStr !== undefined ? +numStr : undefined, amountCents: amount };
      const payout = R.settleBet(betObj, winNum);
      totalPayout += payout;
    });
    Bank.settle(totalCents, totalPayout);

    const delta = totalPayout - totalCents;
    Hist.record({
      game: 'roulette',
      betCents: totalCents,
      payoutCents: totalPayout,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : (delta === 0 ? 'push' : 'lose'),
    });

    // Result-Banner
    const color = R.colorOf(winNum);
    dom.banner.textContent = `${winNum} · ${color === 'red' ? 'Rot' : color === 'black' ? 'Schwarz' : 'Grün'}`;
    dom.banner.classList.add('show');

    // Last-Numbers-Bar
    state.lastNumbers.unshift(winNum);
    if (state.lastNumbers.length > 12) state.lastNumbers.length = 12;
    renderLastBar();

    // Flash-Highlight des Gewinn-Pockets im Tisch
    const winCell = document.querySelector(`[data-bet="straight:${winNum}"]`);
    if (winCell) {
      winCell.style.transition = 'box-shadow .4s';
      winCell.style.boxShadow = '0 0 0 3px var(--casino-gold), 0 0 28px rgba(240,200,96,.6)';
      setTimeout(() => { winCell.style.boxShadow = ''; }, 2200);
    }

    // Toast mit Nettoergebnis
    if (delta > 0) toast('Gewonnen +' + Math.floor(delta / 100).toLocaleString('de-DE') + ' €', 'success');
    else if (delta < 0) toast('Verloren · ' + Math.floor(Math.abs(delta) / 100).toLocaleString('de-DE') + ' €', 'danger');
    else toast('Push', 'success');

    await Anim.delay(2200);
    dom.banner.classList.remove('show');

    // Pleite-Check (< 1 €)
    if (Bank.isBankrupt(Bank.snapshot())) {
      state.phase = 'over';
      const stageBust = document.getElementById('roStage');
      if (stageBust) stageBust.classList.remove('spin-active');
      dom.ball.classList.remove('visible');
      openOverlay('bustOverlay');
      return;
    }

    // Tisch zurücksetzen für neue Wetten
    state.bets.clear();
    state.history.length = 0;
    document.querySelectorAll('.ro-bet-marker').forEach(el => el.remove());
    state.phase = 'betting';
    dom.ball.parentElement.classList.remove('spinning');
    // Rad wieder verstecken bis zum nächsten Drehen
    const stageEl2 = document.getElementById('roStage');
    if (stageEl2) stageEl2.classList.remove('spin-active');
    dom.ball.classList.remove('visible');
    renderTotal();
  }

  function renderLastBar() {
    dom.lastBar.innerHTML = state.lastNumbers.map(n => {
      const c = R.colorOf(n);
      return `<div class="ro-last-num ${c}">${n}</div>`;
    }).join('');
  }

  // ── UI-Helper ─────────────────────────────────────────────────────────────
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

  // Klick auf Tischfelder (Inside + Outside) → placeBet
  document.body.addEventListener('click', e => {
    const target = e.target.closest('[data-bet]');
    if (!target) return;
    placeBet(target.dataset.bet);
  });

  dom.btnSpin.addEventListener('click', spin);
  dom.btnClear.addEventListener('click', clearAll);
  dom.btnUndo.addEventListener('click', undo);

  // Klick auf das Rad startet ebenfalls den Spin (intuitiver Casino-Move).
  const wheelBox = dom.ball.parentElement;
  wheelBox.addEventListener('click', () => {
    if (state.phase !== 'betting') return;
    if (totalBetCents() === 0) { toast('Setze zuerst einen Chip.', 'danger'); return; }
    spin();
  });

  dom.bustRestart.addEventListener('click', () => {
    Bank.softReset();
    closeOverlay('bustOverlay');
    state.phase = 'betting';
    renderTotal();
  });

  // ── Leaderboard ───────────────────────────────────────────────────────────
  async function openLeaderboard() {
    openOverlay('leaderboardOverlay');
    dom.lbBox.innerHTML = '<div class="casino-lb-empty">Lade Leaderboard…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || rows.length === 0) {
        dom.lbBox.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts. Sei der Erste!</div>';
        return;
      }
      dom.lbBox.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        const name = LB.renderName(r);
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${name}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch (e) {
      console.warn('[Leaderboard]', e);
      dom.lbBox.innerHTML = '<div class="casino-lb-empty">Leaderboard gerade nicht erreichbar.</div>';
    }
  }
  dom.btnLeaderboard.addEventListener('click', openLeaderboard);
  dom.lbClose.addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  dom.lbOverlay.addEventListener('click', e => { if (e.target === dom.lbOverlay) closeOverlay('leaderboardOverlay'); });

  // ── Cashout ───────────────────────────────────────────────────────────────
  dom.btnCashout.addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0 || state.phase === 'spinning') { toast('Spin läuft noch.', 'danger'); return; }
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
    catch (e) { console.error('[Cashout submit]', e); errorReason = (e && e.message) ? e.message : String(e); }
    Bank.cashOut();
    Hist.clear();
    closeOverlay('cashoutOverlay');
    dom.coConfirm.disabled = false;
    dom.coConfirm.textContent = 'Eintragen';
    if (submitOK) toast('🎉 Eingetragen mit ' + Bank.fmtShort(balance), 'success');
    else          toast('Cashout ohne Leaderboard-Eintrag (' + errorReason + ')', 'danger');
    state.phase = 'betting';
    state.bets.clear();
    document.querySelectorAll('.ro-bet-marker').forEach(el => el.remove());
    renderTotal();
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
    Bank.resetRun();
    Hist.clear();
    closeOverlay('resetConfirmOverlay');
    closeOverlay('bustOverlay');
    state.phase = 'betting';
    state.bets.clear();
    state.history.length = 0;
    document.querySelectorAll('.ro-bet-marker').forEach(el => el.remove());
    state.lastNumbers.length = 0;
    renderLastBar();
    renderTotal();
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
      list.innerHTML = '<div class="casino-history-empty">Setze einen Chip und drehe das Rad …</div>';
      return;
    }
    list.innerHTML = entries.map(e => {
      const cls = e.result === 'bj' ? 'bj' : e.result === 'win' ? 'win' : e.result === 'push' ? 'push' : 'lose';
      const tag = e.result === 'bj' ? 'BJ' : e.result === 'win' ? 'Win' : e.result === 'push' ? 'Push' : e.result === 'bust' ? 'Bust' : 'Lose';
      const dEur = Math.floor(e.deltaCents / 100);
      const dCls = dEur > 0 ? 'pos' : dEur < 0 ? 'neg' : '';
      const dStr = (dEur >= 0 ? '+' : '−') + Math.abs(dEur).toLocaleString('de-DE') + ' €';
      const betEur = Math.floor(e.betCents / 100);
      const gm = Hist.meta(e.game);
      return `<div class="casino-history-item ${cls}">
        <span class="h-game" title="${gm.label}">${gm.icon}</span>
        <div class="h-bet">${betEur.toLocaleString('de-DE')} €</div>
        <span class="h-result">${tag}</span>
        <div class="h-delta ${dCls}">${dStr}</div>
      </div>`;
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
    area.setAttribute('fill', accent);
    area.setAttribute('fill-opacity', '0.10');
    area.setAttribute('stroke', 'none');
    svg.appendChild(area);
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', pts);
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', accent);
    line.setAttribute('stroke-width', '2');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line);
  }
  renderHistory();
  Hist.subscribe(renderHistory);

  // ── Init ──────────────────────────────────────────────────────────────────
  buildRotor();
  buildInside();
  renderChipRow();
  renderTotal();
  // Initial: Rotor mit 0 oben (kein Offset)
  dom.rotor.style.transform = 'rotate(0deg)';

  // Online-Counter
  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');
})();
