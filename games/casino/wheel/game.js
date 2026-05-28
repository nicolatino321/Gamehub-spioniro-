(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  const $ = id => document.getElementById(id);

  // ── Rad-Definitionen pro Risiko (Gewichte = Anzahl gleich großer Felder) ──
  const RISK_CONFIGS = {
    low: [
      { mult: 0.5, count: 4 },
      { mult: 1,   count: 6 },
      { mult: 1.5, count: 5 },
      { mult: 2,   count: 3 },
      { mult: 3,   count: 2 },
    ],
    medium: [
      { mult: 0.5, count: 7 },
      { mult: 1,   count: 5 },
      { mult: 2,   count: 4 },
      { mult: 5,   count: 3 },
      { mult: 10,  count: 1 },
    ],
    high: [
      { mult: 0,   count: 6 },
      { mult: 0.5, count: 6 },
      { mult: 2,   count: 4 },
      { mult: 5,   count: 2 },
      { mult: 10,  count: 1 },
      { mult: 20,  count: 1 },
    ],
  };

  // Design-Farben aus dem Casino-System — shine → base → dark (Gradient innen→außen)
  // Bei hellen Themes (pastel, mint, peach, sky, light) wird eine weichere Pastel-Palette
  // benutzt, damit das Rad nicht aus dem Layout schreit.
  const LIGHT_THEMES = new Set(['light', 'pastel', 'mint', 'peach', 'sky']);
  function isLightTheme() {
    return LIGHT_THEMES.has(document.documentElement.getAttribute('data-theme') || '');
  }
  function multColorDark(mult) {
    if (mult === 0)   return { shine: '#ff5c7d', base: '#a01838', dark: '#4a0818', fg: '#ffffff' };
    if (mult < 1)     return { shine: '#ffba5a', base: '#b56010', dark: '#5a2a04', fg: '#ffffff' };
    if (mult === 1)   return { shine: '#8a8eb8', base: '#3a3d52', dark: '#1c1e2a', fg: '#ededf5' };
    if (mult <= 1.5)  return { shine: '#5cf490', base: '#1a7040', dark: '#083018', fg: '#ffffff' };
    if (mult <= 2)    return { shine: '#5cf490', base: '#1f6e3e', dark: '#0a3018', fg: '#ffffff' };
    if (mult <= 3)    return { shine: '#a08cfc', base: '#4a2ca0', dark: '#201040', fg: '#ffffff' };
    if (mult <= 5)    return { shine: '#f0c860', base: '#a07018', dark: '#4a2e04', fg: '#1a0800' };
    if (mult <= 10)   return { shine: '#ffba5a', base: '#c07810', dark: '#5a3004', fg: '#1a0800' };
    if (mult <= 20)   return { shine: '#ff5c7d', base: '#780a28', dark: '#300410', fg: '#ffffff' };
    return                   { shine: '#f0c860', base: '#8a5a08', dark: '#2a1400', fg: '#f0c860' };
  }
  function multColorLight(mult) {
    if (mult === 0)   return { shine: '#ffd6e1', base: '#ff9eb5', dark: '#d97090', fg: '#5a1028' };
    if (mult < 1)     return { shine: '#ffe5c4', base: '#ffc285', dark: '#e0995a', fg: '#5a3010' };
    if (mult === 1)   return { shine: '#e8e8f0', base: '#c0c4d6', dark: '#9094a8', fg: '#2a2e40' };
    if (mult <= 1.5)  return { shine: '#d4f5dc', base: '#a0e0b8', dark: '#70b88e', fg: '#0e3a22' };
    if (mult <= 2)    return { shine: '#d4f5dc', base: '#a0e0b8', dark: '#70b88e', fg: '#0e3a22' };
    if (mult <= 3)    return { shine: '#e0d6ff', base: '#bba8f0', dark: '#8d78d0', fg: '#2a1856' };
    if (mult <= 5)    return { shine: '#fff0c4', base: '#f5d680', dark: '#cba84a', fg: '#3a2604' };
    if (mult <= 10)   return { shine: '#ffe5c4', base: '#ffc285', dark: '#e0995a', fg: '#3a2204' };
    if (mult <= 20)   return { shine: '#ffd6e1', base: '#ff9eb5', dark: '#d97090', fg: '#5a1028' };
    return                   { shine: '#fff0c4', base: '#f5d680', dark: '#cba84a', fg: '#3a2604' };
  }
  function multColor(mult) {
    return isLightTheme() ? multColorLight(mult) : multColorDark(mult);
  }

  // Baut das Segment-Array so, dass gleiche Multiplikatoren möglichst
  // gleichmäßig über den Kreis verteilt sind (kein Klumpen gleicher Farben).
  function buildSegments(risk) {
    const cfg = RISK_CONFIGS[risk];
    const total = cfg.reduce((s, c) => s + c.count, 0);

    // Alle Slots als null initialisieren
    const result = new Array(total).fill(null);

    // Häufigste Gruppen zuerst platzieren (Greedy-Interleave)
    const groups = cfg.slice().sort((a, b) => b.count - a.count);

    groups.forEach(({ mult, count }) => {
      // Idealer Abstand zwischen zwei gleichfarbigen Feldern
      const gap = total / count;
      // Zufälliger Startversatz damit es jede Runde anders aussieht
      let start = Math.random() * total;
      for (let k = 0; k < count; k++) {
        let target = Math.round(start + k * gap) % total;
        // Suche nächsten freien Platz (kein gleicher Nachbar bevorzugen)
        let tries = 0;
        while (result[target] !== null && tries < total) {
          target = (target + 1) % total;
          tries++;
        }
        result[target] = mult;
      }
    });

    // Lücken füllen (sollte nie passieren, Sicherheitsnetz)
    let fi = 0;
    for (let i = 0; i < result.length; i++) {
      if (result[i] === null) result[i] = cfg[fi++ % cfg.length].mult;
    }

    return result;
  }

  // ── DOM ────────────────────────────────────────────────────────────────
  const canvas    = $('whCanvas');
  const ctx       = canvas.getContext('2d');
  const banner    = $('whBanner');
  const distEl    = $('whDist');
  const betInput  = $('whBetInput');
  const betBal    = $('whBetBalance');
  const btnSpin   = $('whBtnSpin');
  const riskSel   = $('whRisk');
  const toast     = $('toast');

  let segments = buildSegments('medium');
  let currentAngle = 0;    // aktuelle Rotation in Radiant (Startposition)
  let spinning = false;

  // ── Zeichnen ───────────────────────────────────────────────────────────
  function drawWheel(rotation) {
    const W = canvas.width;
    const H = canvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const r  = cx - 8;
    const n  = segments.length;
    const segArc = (2 * Math.PI) / n;

    ctx.clearRect(0, 0, W, H);

    // ── Segmente ──────────────────────────────────────────────────────────
    for (let i = 0; i < n; i++) {
      const startA = rotation + i * segArc;
      const endA   = startA + segArc;
      const midA   = startA + segArc / 2;
      const mult   = segments[i];
      const col    = multColor(mult);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startA, endA);
      ctx.closePath();

      // Linearer Gradient entlang der Segment-Achse: innen heller, außen dunkler
      const innerX = cx + Math.cos(midA) * r * 0.15;
      const innerY = cy + Math.sin(midA) * r * 0.15;
      const outerX = cx + Math.cos(midA) * r;
      const outerY = cy + Math.sin(midA) * r;
      const grad = ctx.createLinearGradient(innerX, innerY, outerX, outerY);
      grad.addColorStop(0,   col.shine);
      grad.addColorStop(0.5, col.base);
      grad.addColorStop(1,   col.dark);
      ctx.fillStyle = grad;
      ctx.fill();

      // Weiße Trennlinie zwischen Segmenten
      ctx.strokeStyle = 'rgba(255,255,255,.40)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // ── Äußerer Goldring ──────────────────────────────────────────────────
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.strokeStyle = '#f0c860';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Dunkler Schattenrand außen
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.lineWidth = 6;
    ctx.stroke();

    // ── Innerer Dunkelring (Rad-Rand innen) ───────────────────────────────
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.18, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // ── Text ──────────────────────────────────────────────────────────────
    for (let i = 0; i < n; i++) {
      const startA = rotation + i * segArc;
      const midA   = startA + segArc / 2;
      const mult   = segments[i];
      const col    = multColor(mult);
      const textR  = r * 0.68;
      const tx = cx + Math.cos(midA) * textR;
      const ty = cy + Math.sin(midA) * textR;
      // Kurzes Label: "0.5x" statt "x0.5" — spart horizontalen Platz
      const label  = mult % 1 !== 0 ? `${mult}x` : `${mult}x`;
      const fontSize = n <= 10 ? 11 : n <= 16 ? 9 : 8;

      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(midA + Math.PI / 2);
      ctx.font = `800 ${fontSize}px 'Syne', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Dünner dunkler Stroke für Lesbarkeit auf kleiner Schrift
      ctx.strokeStyle = 'rgba(0,0,0,.6)';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, 0, 0);
      ctx.fillStyle = col.fg;
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }

    // ── Hub (Mittelkreis) ─────────────────────────────────────────────────
    const hubR = r * 0.09;
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, 2 * Math.PI);
    const hubGrad = ctx.createRadialGradient(cx - hubR * 0.3, cy - hubR * 0.3, 0, cx, cy, hubR);
    hubGrad.addColorStop(0, '#f0c860');
    hubGrad.addColorStop(0.5, '#b58a2a');
    hubGrad.addColorStop(1, '#6a4a10');
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // ── Balance-Anzeige ───────────────────────────────────────────────────
  const hudEl = $('hudBalanceValue');
  function renderBalance() {
    const snap = Bank.snapshot();
    hudEl.textContent = Bank.fmtShort(snap.balance);
    betBal.textContent = Bank.fmtShort(snap.balance);
  }
  renderBalance();
  Bank.subscribe(renderBalance);

  // ── Bet-Input ─────────────────────────────────────────────────────────
  function parseBet() {
    const raw = betInput.value.replace(',', '.').replace(/[^0-9.]/g, '');
    return Math.max(0, parseFloat(raw) || 0);
  }
  function fmtBet(v) { return v.toFixed(2).replace('.', ','); }

  $('whBtnHalf').addEventListener('click', () => {
    betInput.value = fmtBet(Math.max(0.01, parseBet() / 2));
  });
  $('whBtnDouble').addEventListener('click', () => {
    const snap = Bank.snapshot();
    betInput.value = fmtBet(Math.min(parseBet() * 2, snap.balance / 100));
  });
  $('whBtnMax').addEventListener('click', () => {
    betInput.value = fmtBet(Bank.snapshot().balance / 100);
  });

  // ── Dist-Chips rendern ────────────────────────────────────────────────
  function renderDist() {
    const seen = new Set();
    const sorted = segments.filter(m => { if (seen.has(m)) return false; seen.add(m); return true; }).sort((a, b) => a - b);
    distEl.innerHTML = sorted.map(m => {
      const col = multColor(m);
      const label = m === 0 ? 'x0' : `x${m}`;
      return `<div class="wh-dist-chip" style="background:linear-gradient(135deg,${col.shine},${col.base});color:${col.fg};box-shadow:0 2px 8px ${col.base}88">${label}</div>`;
    }).join('');
  }

  // ── Risiko-Wechsel → neues Rad ────────────────────────────────────────
  riskSel.addEventListener('change', () => {
    if (spinning) return;
    segments = buildSegments(riskSel.value);
    currentAngle = 0;
    drawWheel(currentAngle);
    renderDist();
    banner.classList.remove('show');
    banner.textContent = '—';
  });

  // ── Spin ──────────────────────────────────────────────────────────────
  btnSpin.addEventListener('click', () => {
    if (spinning) return;

    const betEur = parseBet();
    if (betEur <= 0) { showToast('Einsatz eingeben', 'danger'); return; }
    const betCents = Math.round(betEur * 100);
    const snap = Bank.snapshot();
    if (betCents > snap.balance) { showToast('Nicht genug Guthaben', 'danger'); return; }

    const lockedBet = Bank.lockBet(betCents);
    if (!lockedBet) { showToast('Fehler beim Sperren des Einsatzes', 'danger'); return; }

    spinning = true;
    btnSpin.disabled = true;
    banner.classList.remove('show');

    // Zufälliges Ziel-Segment
    const n = segments.length;
    const winIndex = Math.floor(Math.random() * n);
    const arc = (2 * Math.PI) / n;

    // Der Zeiger ist oben (−π/2). Das Segment winIndex soll unter dem Zeiger landen.
    // Mitte des Segments i liegt bei: rotation + i*arc + arc/2
    // Wir wollen: rotation + winIndex*arc + arc/2 = -π/2 + 2πk
    // → rotation_target = -π/2 - winIndex*arc - arc/2
    const minFullTurns = 5;
    const extraTurns   = minFullTurns + Math.floor(Math.random() * 4);
    const baseTarget   = -Math.PI / 2 - winIndex * arc - arc / 2;
    // Normalisiere auf positive Drehung von currentAngle aus
    let target = baseTarget - currentAngle;
    target = ((target % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (target < 0.1) target += 2 * Math.PI;
    target += extraTurns * 2 * Math.PI;

    const totalAngle = target;
    const duration   = 4000 + Math.random() * 1500; // ms
    const startTime  = performance.now();
    const startAngle = currentAngle;

    function easeOut(t) {
      // kubisches Ease-Out
      return 1 - Math.pow(1 - t, 3);
    }

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);
      const eased = easeOut(t);
      const rotation = startAngle + eased * totalAngle;
      drawWheel(rotation);

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        currentAngle = (startAngle + totalAngle) % (2 * Math.PI);
        onSpinDone(winIndex, betCents);
      }
    }

    requestAnimationFrame(frame);
  });

  function onSpinDone(winIndex, betCents) {
    spinning = false;
    btnSpin.disabled = false;

    const mult     = segments[winIndex];
    const payout   = Math.round(betCents * mult);
    const delta    = payout - betCents;

    Bank.settle(betCents, payout);

    const col = multColor(mult);
    const label = mult === 0 ? 'x0 – Verloren!' : mult < 1 ? `x${mult} – Weniger zurück` : mult === 1 ? 'x1 – Kasse!' : `x${mult} – Gewonnen!`;
    banner.textContent = label;
    banner.style.borderColor = col.fg + '99';
    banner.style.color       = col.fg;
    banner.classList.add('show');

    Hist.record({
      game: 'wheel',
      betCents,
      payoutCents: payout,
      deltaCents: delta,
      balanceAfter: Bank.snapshot().balance,
      result: delta > 0 ? 'win' : delta === 0 ? 'push' : 'lose',
    });

    // Neues Rad für nächste Runde (zufällige Mischung)
    segments = buildSegments(riskSel.value);
    setTimeout(() => {
      drawWheel(currentAngle);
      renderDist();
    }, 600);

    if (Bank.isBankrupt(Bank.snapshot())) {
      setTimeout(() => openOverlay('bustOverlay'), 900);
    }
  }

  // ── Toast ──────────────────────────────────────────────────────────────
  let toastTimer = 0;
  function showToast(msg, kind) {
    clearTimeout(toastTimer);
    toast.textContent = msg;
    toast.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
  }

  // ── Overlay-Helper ────────────────────────────────────────────────────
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
    ov.addEventListener('click', e => {
      if (e.target === ov) {
        ov.classList.remove('visible');
        setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280);
        ov.setAttribute('aria-hidden', 'true');
      }
    });
  });

  // ── Standard-Buttons ──────────────────────────────────────────────────
  $('btnInfo').addEventListener('click', () => openOverlay('infoOverlay'));
  $('infoClose').addEventListener('click', () => closeOverlay('infoOverlay'));

  $('bustRestart').addEventListener('click', () => {
    Bank.softReset();
    Hist.clear();
    closeOverlay('bustOverlay');
    renderBalance();
  });

  $('btnSettings').addEventListener('click', () => openOverlay('settingsOverlay'));
  $('settingsClose').addEventListener('click', () => closeOverlay('settingsOverlay'));

  $('btnResetRun').addEventListener('click', () => {
    $('resetBalancePreview').textContent = Bank.fmtShort(Bank.snapshot().balance);
    closeOverlay('settingsOverlay');
    setTimeout(() => openOverlay('resetConfirmOverlay'), 280);
  });
  $('resetCancel').addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  $('resetConfirm').addEventListener('click', () => {
    Bank.resetRun();
    Hist.clear();
    closeOverlay('resetConfirmOverlay');
    showToast('Neuer Run mit 1.000 €', 'success');
  });

  // ── Leaderboard ────────────────────────────────────────────────────────
  $('btnLeaderboard').addEventListener('click', () => {
    openOverlay('leaderboardOverlay');
    loadLeaderboard();
  });
  $('leaderboardClose').addEventListener('click', () => closeOverlay('leaderboardOverlay'));

  async function loadLeaderboard() {
    const box = $('leaderboardBox');
    box.innerHTML = '<div class="casino-lb-empty">Lade Leaderboard…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || rows.length === 0) {
        box.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts. Sei der Erste!</div>';
        return;
      }
      box.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        return `<div class="casino-lb-row ${cls}">
          <div class="casino-lb-pos">${i + 1}</div>
          <div class="casino-lb-name">${LB.renderName(r)}</div>
          <div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div>
        </div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = '<div class="casino-lb-empty">Leaderboard gerade nicht erreichbar.</div>';
    }
  }

  // ── Cashout ───────────────────────────────────────────────────────────
  function renderCashoutAccountState() {
    const acc = window.SpioniroAccount;
    const isIn = acc && acc.isLoggedIn();
    const info = $('cashoutAccountInfo');
    const no = $('cashoutNoAccount');
    const loginBtn = $('cashoutLogin');
    const confirmBtn = $('cashoutConfirm');
    if (isIn) {
      info.style.display = '';
      no.style.display = 'none';
      loginBtn.style.display = 'none';
      confirmBtn.style.display = '';
      const name = acc.getDisplayName() || acc.getUsername();
      const badge = (acc.badgeHtml && acc.badgeRole) ? acc.badgeHtml(acc.badgeRole()) : '';
      $('cashoutAccountName').innerHTML = escHtml(name) + badge;
    } else {
      info.style.display = 'none';
      no.style.display = '';
      loginBtn.style.display = '';
      confirmBtn.style.display = 'none';
    }
  }

  $('btnCashout').addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { showToast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0) { showToast('Noch offene Wetten.', 'danger'); return; }
    $('cashoutAmount').textContent = Bank.fmtShort(snap.balance);
    renderCashoutAccountState();
    openOverlay('cashoutOverlay');
  });
  $('cashoutCancel').addEventListener('click', () => closeOverlay('cashoutOverlay'));
  $('cashoutLogin').addEventListener('click', () => {
    closeOverlay('cashoutOverlay');
    if (window.SpioniroAccountUI) window.SpioniroAccountUI.open();
  });
  $('cashoutConfirm').addEventListener('click', async () => {
    const acc = window.SpioniroAccount;
    if (!acc || !acc.isLoggedIn()) { showToast('Bitte einloggen.', 'danger'); return; }
    const name = acc.getDisplayName() || acc.getUsername();
    const snap = Bank.snapshot();
    const btn = $('cashoutConfirm');
    btn.disabled = true; btn.textContent = 'Sende…';
    let ok = false;
    try { await LB.submit(name, snap.balance); ok = true; } catch (_) {}
    Bank.cashOut();
    Hist.clear();
    closeOverlay('cashoutOverlay');
    btn.disabled = false; btn.textContent = 'Eintragen';
    showToast(ok ? '🎉 Eingetragen mit ' + Bank.fmtShort(snap.balance) : 'Cashout ohne Leaderboard', ok ? 'success' : 'danger');
    try { await loadLeaderboard(); } catch (_) {}
  });
  if (window.SpioniroAccount) window.SpioniroAccount.onChange(renderCashoutAccountState);

  // ── Theme ─────────────────────────────────────────────────────────────
  const THEME_MATRIX = {
    'neutral:dark':'dark','neutral:light':'light',
    'pastel:light':'pastel','pastel:dark':'pastel-dark',
    'mint:light':'mint','mint:dark':'mint-dark',
    'peach:light':'peach','peach:dark':'peach-dark',
    'sky:light':'sky','sky:dark':'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode') || 'dark'; curFamily = localStorage.getItem('spyFamily') || 'neutral'; } catch (_) {}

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

  // ── Online-Pill ───────────────────────────────────────────────────────
  if (window.HubOnline) {
    if (typeof window.HubOnline.mountPill === 'function') {
      window.HubOnline.mountPill('hubOnlinePill');
    }
  }

  // ── Hilfsfunktionen ───────────────────────────────────────────────────
  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ── Init ──────────────────────────────────────────────────────────────
  drawWheel(currentAngle);
  renderDist();
})();
