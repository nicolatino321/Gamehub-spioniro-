/**
 * Pferdewette – Sieger-Tipp mit 5 Pferden.
 *
 * Flow:
 *   1. Spieler wählt 1 Pferd aus der Sidebar.
 *   2. Spieler stellt Einsatz ein.
 *   3. "Rennen starten" → lockBet, RNG wählt Sieger gemäß WIN_PROBABILITIES.
 *   4. CSS-Animation auf 5 Lanes: jedes Pferd kriegt eine zufällige
 *      Geschwindigkeitskurve (verschiedene Wendungen während des Rennens),
 *      aber der Sieger wird bereits festgelegt → Animation interpoliert auf
 *      das vorher bestimmte Ergebnis.
 *   5. Settle, Banner zeigt Win/Lose, History-Eintrag.
 *
 * Math (RTP ≈ 95 %):
 *   Quoten:        [2.4, 3.8, 5.2, 8.0, 18.0]
 *   p (Win):       [0.3958, 0.25, 0.1827, 0.11875, 0.05278]
 *   ∑ p ≈ 1.0 (auf 0.00003 genau – Differenz absorbieren wir beim Würfeln).
 *   p_i × q_i ≈ 0.95 für jedes Pferd → faire 95 % RTP unabhängig vom Tipp.
 */
(function () {
  'use strict';

  const Bank = window.CasinoBank;
  const Hist = window.CasinoHistory;
  const LB   = window.CasinoLeaderboard;

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  // ── Pferde-Definition ──────────────────────────────────────────────────
  const HORSES = [
    { id: 0, emoji: '🐵', name: 'Henry',     odds: 2.4,  p: 0.3958 },
    { id: 1, emoji: '🦄', name: 'Stella',    odds: 3.8,  p: 0.2500 },
    { id: 2, emoji: '🐯', name: 'Donner',    odds: 5.2,  p: 0.1827 },
    { id: 3, emoji: '🦊', name: 'Komet',     odds: 8.0,  p: 0.1188 },
    { id: 4, emoji: '🐺', name: 'Schatten',  odds: 18.0, p: 0.0527 },
  ];

  const $ = id => document.getElementById(id);
  const dom = {
    betInput: $('hrBetInput'),
    betBalance: $('hrBetBalance'),
    btnHalf: $('hrBtnHalf'),
    btnDouble: $('hrBtnDouble'),
    btnMax: $('hrBtnMax'),
    horseList: $('hrHorseList'),
    mult: $('hrMult'),
    potential: $('hrPotential'),
    btnStart: $('hrBtnStart'),
    track: $('hrTrack'),
    banner: $('hrBanner'),
    hudBalance: $('hudBalanceValue'),
    toast: $('toast'),
    infoTable: $('hrInfoTable'),
  };

  let pickedId = 0;            // Default: Favorit
  let running = false;
  let lanes = [];              // DOM-Refs pro Pferd

  // ── Bet-Input-Helfer (identisch zu tower/chicken) ─────────────────────
  function parseEur(s) {
    if (typeof s !== 'string') s = String(s || '');
    s = s.replace(/\s/g, '').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function fmtEurInput(n) {
    return (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
  }
  function readBet() {
    const v = parseEur(dom.betInput.value);
    return Math.max(0.01, Math.min(maxBetEur(), v || 1));
  }
  function writeBet(eur) {
    dom.betInput.value = fmtEurInput(eur);
    refreshStats();
  }
  function maxBetEur() {
    const snap = Bank.snapshot();
    return Math.max(0.01, (snap.balance - snap.lockedBet) / 100);
  }

  // ── HUD-Update ─────────────────────────────────────────────────────────
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtShort(snap.balance);
    dom.betBalance.textContent = 'Max ' + Bank.fmtShort(snap.balance - snap.lockedBet);
  }
  Bank.subscribe(refreshHud);

  function refreshStats() {
    const horse = HORSES[pickedId];
    dom.mult.textContent = horse.odds.toFixed(2) + '×';
    const eur = readBet();
    dom.potential.textContent = (eur * horse.odds).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  // ── Pferd-Auswahl rendern ──────────────────────────────────────────────
  function renderHorsePicks() {
    dom.horseList.innerHTML = HORSES.map(h => `
      <div class="hr-horse-pick${h.id === pickedId ? ' active' : ''}" data-id="${h.id}">
        <span class="ico" data-avatar>${h.emoji}</span>
        <span class="name">${h.name}</span>
        <span class="odds">${h.odds.toFixed(1)}×</span>
      </div>
    `).join('');
    dom.horseList.querySelectorAll('.hr-horse-pick').forEach(el => {
      el.addEventListener('click', () => {
        if (running) return;
        pickedId = parseInt(el.dataset.id, 10);
        renderHorsePicks();
        renderLanes();
        refreshStats();
      });
    });
  }

  // ── Lanes rendern (5 horizontale Bahnen mit Pferden am Startpunkt) ────
  function renderLanes() {
    dom.track.innerHTML = HORSES.map(h => `
      <div class="hr-lane${h.id === pickedId ? ' picked' : ''}" data-id="${h.id}">
        <span class="hr-lane-label"><span>${h.name}</span><span class="odd">${h.odds.toFixed(1)}×</span></span>
        <span class="hr-horse"><span class="hr-horse-inner" data-avatar>${h.emoji}</span></span>
      </div>
    `).join('');
    lanes = HORSES.map(h => ({
      laneEl: dom.track.querySelector(`.hr-lane[data-id="${h.id}"]`),
      horseEl: dom.track.querySelector(`.hr-lane[data-id="${h.id}"] .hr-horse`),
    }));
    // Pferde-Startposition rechts vom Namen-Block setzen
    placeHorsesAtStart();
  }

  // Pferd ist um seine left-Koordinate zentriert (transform translate(-50%)),
  // wir kalkulieren also Mittelpunkte und addieren halbe Pferdebreite als
  // Sicherheitsabstand zu Label bzw. Ziellinie.
  const HORSE_HALF = 22;   // ungefähre halbe Breite des Emoji+padding
  function laneStartX() {
    const trackWidth = dom.track.clientWidth || 600;
    const labelW = Math.min(140, Math.max(96, trackWidth * 0.18));
    return labelW + HORSE_HALF + 4;
  }
  function laneEndX() {
    // Ziellinie sitzt bei right:30px mit Breite 8px → Mittelpunkt right:34px.
    // Pferd-Mitte landet exakt auf der Ziellinie.
    const trackWidth = dom.track.clientWidth || 600;
    return trackWidth - 34;
  }
  function placeHorsesAtStart() {
    const sx = laneStartX();
    lanes.forEach(l => { l.horseEl.style.left = sx.toFixed(1) + 'px'; });
  }

  // ── Info-Tabelle (Quoten + Chancen) ────────────────────────────────────
  function renderInfoTable() {
    dom.infoTable.innerHTML = HORSES.map(h => `
      <tr>
        <td style="padding:6px 4px"><span data-avatar>${h.emoji}</span> ${h.name}</td>
        <td style="text-align:right;padding:6px 4px;font-weight:700;color:var(--casino-gold)">${h.odds.toFixed(2)}×</td>
        <td style="text-align:right;padding:6px 4px">${(h.p * 100).toFixed(1)} %</td>
      </tr>
    `).join('');
  }

  // ── RNG: wähle Sieger gemäß WIN_PROBABILITIES ──────────────────────────
  function pickWinner() {
    const r = Math.random();
    let acc = 0;
    for (let i = 0; i < HORSES.length; i++) {
      acc += HORSES[i].p;
      if (r < acc) return i;
    }
    // Fallback (Rounding-Differenz): Outsider
    return HORSES.length - 1;
  }

  // ── Rennen-Animation ───────────────────────────────────────────────────
  // Wir generieren für jedes Pferd eine Geschwindigkeitskurve und stoppen
  // den Sieger als erstes am Ziel. Ablauf:
  //   • Renndauer ~ 4.5s (etwas Varianz)
  //   • Jedes Pferd kriegt ein "Tempo-Profil" aus mehreren Phasen, damit
  //     die Reihenfolge mehrfach wechselt (spannend!).
  //   • Der Sieger bekommt im letzten Drittel einen Boost, sodass er
  //     verlässlich als Erster überquert.
  /**
   * Rennen-Animation, die "echt" entscheidet:
   *   • Jedes Pferd kriegt eine eigene Ziel-Dauer (in Sekunden).
   *   • Der vorgewählte Sieger bekommt die KÜRZESTE Dauer – garantiert, dass
   *     er als Erster über die Ziellinie kommt.
   *   • Position wird über eine smooth-step Kurve auf t/duration_i berechnet,
   *     ist also monoton steigend und kommt nach duration_i bei distance an.
   *   • Welche horseId zuerst distance erreicht, wird per Race-Logger
   *     festgehalten und am Ende an onDone übergeben – die Animation IST
   *     das Ergebnis. So passt "wer als erster im Ziel ist gewinnt"
   *     deckungsgleich zur Auszahlung.
   */
  function startRace(intendedWinnerId, onDone) {
    const startX = laneStartX();
    const endX = Math.max(startX + 80, laneEndX());
    const distance = endX - startX;
    const startTime = performance.now();

    // Renndauern pro Pferd – Sieger ist kürzer als alle anderen.
    // Wir sortieren zufällig, geben dem Sieger den minimalen Wert, den
    // anderen aufsteigende Werte mit etwas Jitter.
    const baseMin = 3.8;       // Sekunden
    const baseMax = 5.4;       // langsamstes Pferd
    const others = HORSES
      .map((_, i) => i)
      .filter(i => i !== intendedWinnerId)
      .sort(() => Math.random() - 0.5);
    const durations = new Array(HORSES.length);
    durations[intendedWinnerId] = baseMin + Math.random() * 0.15;       // 3.80..3.95s
    // Andere bekommen Werte zwischen baseMin+gap und baseMax mit Jitter,
    // sodass der Sieger ~0.3-1.5s früher fertig ist – sichtbar aber knapp.
    others.forEach((i, k) => {
      const slot = (k + 1) / others.length;             // 0..1
      durations[i] = baseMin + 0.35 + slot * (baseMax - baseMin - 0.35) + (Math.random() - 0.5) * 0.25;
    });

    // Phase + Frequenz für leichte Tempo-Schwankung (visueller Galopp),
    // ohne dass das Pferd je rückwärts geht – wir wenden die Welle nur
    // als zusätzlichen *Vorwärts*-Anteil oben drauf an und re-normieren
    // im letzten Schritt, damit die Ankunftszeit unverändert bleibt.
    const horses = HORSES.map(() => ({
      pos: 0,
      phase: Math.random() * Math.PI * 2,
      freq: 2.4 + Math.random() * 1.6,
      wave: 0.06 + Math.random() * 0.04,    // ±6-10% visueller Speed-Wackler
      finishedAt: null,
    }));

    // smooth-step Easing für eine natürliche Tempo-Kurve
    // (startet langsam an, beschleunigt, kommt sanft am Ende an)
    function ease(x) { return x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x); }

    const finishedOrder = []; // Reihenfolge der Pferde im Ziel
    function frame(now) {
      const elapsed = (now - startTime) / 1000;
      let allDone = true;

      horses.forEach((h, i) => {
        const dur = durations[i];
        // Tempo-Wackler nur visuell: er moduliert die *normierte Zeit*,
        // bleibt aber zeitlich neutral (positiver+negativer Anteil heben
        // sich über das ganze Rennen weg auf, da sin um 0 schwingt).
        const tNorm = Math.min(1, elapsed / dur);
        const visualOffset = Math.sin(h.phase + tNorm * Math.PI * h.freq) * h.wave * (1 - tNorm);
        // Position kombiniert geglättete Grund-Kurve + visuellen Offset,
        // aber NIEMALS unter dem bisherigen pos-Maximum (monoton).
        const raw = distance * (ease(tNorm) + visualOffset);
        h.pos = Math.max(h.pos, Math.min(distance, raw));

        if (h.pos >= distance && h.finishedAt === null) {
          h.finishedAt = elapsed;
          finishedOrder.push(i);
          lanes[i].laneEl.classList.add('finished');
          if (finishedOrder.length === 1) {
            // Erstes Pferd = Sieger – sofort Win-Highlight an
            lanes[i].laneEl.classList.add('winner');
          }
        }
        if (h.pos < distance) allDone = false;

        lanes[i].horseEl.style.left = (startX + h.pos).toFixed(1) + 'px';
      });

      if (!allDone) {
        lanes.forEach(l => l.horseEl.classList.add('running'));
        requestAnimationFrame(frame);
      } else {
        lanes.forEach(l => l.horseEl.classList.remove('running'));
        // Tatsächlicher Sieger = erstes Pferd im Ziel.
        // Per Konstruktion = intendedWinnerId.
        const actualWinner = finishedOrder[0];
        if (typeof onDone === 'function') onDone(actualWinner);
      }
    }
    requestAnimationFrame(frame);
  }

  // ── Rennen starten ─────────────────────────────────────────────────────
  async function startBet() {
    if (running) return;
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { openOverlay('bustOverlay'); return; }
    const eur = readBet();
    const cents = Math.round(eur * 100);
    if (snap.balance - snap.lockedBet < cents) { toast('Nicht genug Guthaben.', 'danger'); return; }
    if (snap.freshFromBust) Hist.clear();
    if (!Bank.lockBet(cents)) { toast('Lock fehlgeschlagen.', 'danger'); return; }

    running = true;
    dom.btnStart.disabled = true;
    dom.btnStart.textContent = 'Rennen läuft…';
    dom.banner.className = 'hr-banner';
    dom.banner.textContent = 'Und los! 🏁';

    const intendedWinnerId = pickWinner();
    const pickedHorse = HORSES[pickedId];

    startRace(intendedWinnerId, (actualWinnerId) => {
      // Auszahlung basiert auf dem PFERD, das tatsächlich als erstes im
      // Ziel war (= sichtbar im Rennen). Per Konstruktion entspricht das
      // dem vorgewählten intendedWinnerId – aber wir verlassen uns hier
      // ausdrücklich auf die Ziel-Reihenfolge, damit "wer zuerst ankommt
      // gewinnt" das einzige relevante Kriterium ist.
      const won = actualWinnerId === pickedId;
      const payoutCents = won ? Math.round(cents * pickedHorse.odds) : 0;
      Bank.settle(cents, payoutCents);

      Hist.record({
        game: 'horses',
        betCents: cents,
        payoutCents,
        deltaCents: payoutCents - cents,
        balanceAfter: Bank.snapshot().balance,
        result: won ? 'win' : 'lose',
      });

      const winnerHorse = HORSES[actualWinnerId];
      if (won) {
        dom.banner.className = 'hr-banner win';
        dom.banner.textContent = `🏆 ${winnerHorse.name} gewinnt! +${Bank.fmtShort(payoutCents - cents)}`;
      } else {
        dom.banner.className = 'hr-banner lose';
        dom.banner.textContent = `${winnerHorse.name} (${winnerHorse.odds.toFixed(1)}×) gewinnt – dein ${pickedHorse.name} verliert.`;
      }

      running = false;
      dom.btnStart.disabled = false;
      dom.btnStart.textContent = 'Nochmal';

      // Lane-Reset für nächstes Rennen
      setTimeout(() => {
        if (running) return;
        lanes.forEach(l => { l.laneEl.classList.remove('winner'); l.laneEl.classList.remove('finished'); });
        placeHorsesAtStart();
      }, 2200);

      // Pleite?
      if (Bank.isBankrupt(Bank.snapshot())) {
        setTimeout(() => openOverlay('bustOverlay'), 1400);
      }
    });
  }

  // ── Bet-Step-Buttons ───────────────────────────────────────────────────
  dom.btnHalf.addEventListener('click', () => { writeBet(Math.max(0.01, readBet() / 2)); });
  dom.btnDouble.addEventListener('click', () => { writeBet(Math.min(maxBetEur(), readBet() * 2)); });
  dom.btnMax.addEventListener('click', () => { writeBet(maxBetEur()); });
  dom.betInput.addEventListener('input', refreshStats);
  dom.betInput.addEventListener('blur', () => writeBet(readBet()));
  dom.btnStart.addEventListener('click', startBet);

  // ── Overlay-Helper ─────────────────────────────────────────────────────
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
    ov.addEventListener('click', e => { if (e.target === ov) closeOverlay(ov.id); });
  });

  // ── Toast ──────────────────────────────────────────────────────────────
  function toast(msg, kind) {
    const t = dom.toast;
    t.textContent = msg;
    t.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // ── Info / Bust / Leaderboard / Cashout / Settings / Reset ─────────────
  document.getElementById('btnInfo').addEventListener('click', () => openOverlay('infoOverlay'));
  document.getElementById('infoClose').addEventListener('click', () => closeOverlay('infoOverlay'));

  document.getElementById('bustRestart').addEventListener('click', () => {
    Bank.softReset();   // zählt BankPot global hoch
    closeOverlay('bustOverlay');
    refreshHud();
  });

  // Leaderboard
  document.getElementById('btnLeaderboard').addEventListener('click', async () => {
    openOverlay('leaderboardOverlay');
    const box = document.getElementById('leaderboardBox');
    box.innerHTML = '<div class="casino-lb-empty">Lade Leaderboard…</div>';
    try {
      const rows = await LB.fetchTop(50);
      if (!rows || !rows.length) {
        box.innerHTML = '<div class="casino-lb-empty">Noch keine Cashouts.</div>';
        return;
      }
      box.innerHTML = rows.map((r, i) => {
        const cls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
        return `<div class="casino-lb-row ${cls}"><div class="casino-lb-pos">${i+1}</div><div class="casino-lb-name">${escapeHtml(r.name)}</div><div class="casino-lb-balance">${Bank.fmtShort(r.balance)}</div></div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = '<div class="casino-lb-empty">Leaderboard gerade nicht erreichbar.</div>';
    }
  });
  document.getElementById('leaderboardClose').addEventListener('click', () => closeOverlay('leaderboardOverlay'));
  function escapeHtml(s) {
    return String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // Cashout
  document.getElementById('btnCashout').addEventListener('click', () => {
    const snap = Bank.snapshot();
    if (Bank.isBankrupt(snap)) { toast('Nichts zum Auszahlen.', 'danger'); return; }
    if (snap.lockedBet > 0) { toast('Du hast noch eine offene Wette.', 'danger'); return; }
    document.getElementById('cashoutAmount').textContent = Bank.fmtShort(snap.balance);
    try { document.getElementById('cashoutName').value = localStorage.getItem('casinoLastName') || ''; } catch(_) {}
    openOverlay('cashoutOverlay');
  });
  document.getElementById('cashoutCancel').addEventListener('click', () => closeOverlay('cashoutOverlay'));
  document.getElementById('cashoutConfirm').addEventListener('click', async () => {
    const nameInput = document.getElementById('cashoutName');
    const cleaned = LB.cleanName(nameInput.value);
    if (cleaned.length < 2) { nameInput.focus(); toast('Name zu kurz.', 'danger'); return; }
    try { localStorage.setItem('casinoLastName', cleaned); } catch(_) {}
    const balance = Bank.snapshot().balance;
    const btn = document.getElementById('cashoutConfirm');
    btn.disabled = true; btn.textContent = 'Sende…';
    let submitOK = false, errorReason = '';
    try { await LB.submit(cleaned, balance); submitOK = true; }
    catch (e) { errorReason = (e && e.message) ? e.message : String(e); }
    Bank.cashOut();
    Hist.clear();
    closeOverlay('cashoutOverlay');
    btn.disabled = false; btn.textContent = 'Eintragen';
    if (submitOK) toast('🎉 Eingetragen mit ' + Bank.fmtShort(balance), 'success');
    else          toast('Cashout ohne Leaderboard-Eintrag (' + errorReason + ')', 'danger');
    refreshHud();
  });

  // ── Settings + Theme (1:1 wie tower) ──────────────────────────────────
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
  document.getElementById('btnSettings').addEventListener('click', () => openOverlay('settingsOverlay'));
  document.getElementById('settingsClose').addEventListener('click', () => closeOverlay('settingsOverlay'));

  document.getElementById('btnResetRun').addEventListener('click', () => {
    document.getElementById('resetBalancePreview').textContent = Bank.fmtShort(Bank.snapshot().balance);
    closeOverlay('settingsOverlay');
    setTimeout(() => openOverlay('resetConfirmOverlay'), 280);
  });
  document.getElementById('resetCancel').addEventListener('click', () => closeOverlay('resetConfirmOverlay'));
  document.getElementById('resetConfirm').addEventListener('click', () => {
    Bank.resetRun();
    Hist.clear();
    closeOverlay('resetConfirmOverlay');
    toast('Neuer Run mit 1.000 €', 'success');
  });

  // ── Boot ──────────────────────────────────────────────────────────────
  renderHorsePicks();
  renderLanes();
  renderInfoTable();
  refreshHud();
  refreshStats();

  // Wenn beim Eintritt schon pleite → Bust-Overlay direkt zeigen
  if (Bank.isBankrupt(Bank.snapshot())) openOverlay('bustOverlay');

  // Online-Counter
  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');

  // Lanes neu berechnen bei Resize (sonst landet endX falsch)
  window.addEventListener('resize', () => {
    if (running) return;
    placeHorsesAtStart();
  });
})();
