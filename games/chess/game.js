/**
 * game.js – UI, Rendering, Eingabe und Spielfluss für Schach.
 *
 * Modi:
 *   'local'  – beide Farben am selben Gerät. Brett dreht sich (optional) je
 *              nach Zug; Undo/Neustart frei verfügbar.
 *   'online' – Lobby über ChessNet. Farben werden beim Start ausgelost. Nur
 *              der Spieler am Zug darf ziehen; Züge werden live übertragen.
 *
 * Der vollständige Spielzustand (Brett, Rochade, EP, Verlauf …) kommt aus
 * ChessEngine. Im Online-Modus wird genau dieser Engine-State (g) als jsonb in
 * der DB gespeichert und bei beiden Spielern identisch wiederhergestellt.
 */
(function () {
  'use strict';

  const E = window.ChessEngine;
  const P = window.ChessPieces;
  const NET = window.ChessNet;
  const $ = id => document.getElementById(id);

  if (!E || !P) {
    document.body.innerHTML = '<div style="padding:40px;text-align:center;color:#fff;background:#a00;">Fehler: engine/pieces nicht geladen</div>';
    return;
  }

  // ── DOM ────────────────────────────────────────────────────────────────
  const dom = {
    menu: $('menu'), game: $('game'),
    modeSeg: $('modeSeg'), localBox: $('localBox'), onlineBox: $('onlineBox'),
    startLocalBtn: $('startLocalBtn'),
    inputCode: $('inputCode'),
    btnCreate: $('btnCreate'), btnJoin: $('btnJoin'),
    boardShell: $('boardShell'), board: $('board'),
    pillTop: $('pillTop'), pillBot: $('pillBot'),
    nameTop: $('nameTop'), nameBot: $('nameBot'), tagTop: $('tagTop'), tagBot: $('tagBot'),
    avTop: $('avTop'), avBot: $('avBot'),
    capTop: $('capTop'), capBot: $('capBot'),
    clockTop: $('clockTop'), clockBot: $('clockBot'),
    status: $('status'),
    controls: $('controls'), undoBtn: $('undoBtn'), flipBtn: $('flipBtn'), restartBtn: $('restartBtn'),
    freeplayBar: $('freeplayBar'), freeplaySettings: $('freeplaySettings'), fpPalette: $('fpPalette'),
    moveHistoryCard: $('moveHistoryCard'), moveHistoryToggle: $('moveHistoryToggle'),
    movesBody: $('movesBody'), moveCount: $('moveCount'), movePrev: $('movePrev'), moveNext: $('moveNext'), moveLive: $('moveLive'),
    netBar: $('netBar'), connDot: $('connDot'),
    endOverlay: $('endOverlay'), endEmoji: $('endEmoji'), endTitle: $('endTitle'), endText: $('endText'),
    endReview: $('endReview'), endRematch: $('endRematch'), endMenu: $('endMenu'),
    promoOverlay: $('promoOverlay'), promoGrid: $('promoGrid'),
    waitOverlay: $('waitOverlay'), waitCode: $('waitCode'),
    waitPlayers: $('waitPlayers'), waitStart: $('waitStart'), waitMsg: $('waitMsg'),
    waitPresets: $('waitPresets'), waitTimeWrap: $('waitTimeWrap'),
    discOverlay: $('discOverlay'), discTitle: $('discTitle'), discText: $('discText'),
    discNew: $('discNew'), discMenu: $('discMenu'),
    dragLayer: $('dragLayer'), toast: $('toast'),
  };

  // ── Zustand ──────────────────────────────────────────────────────────────
  const NAMES = { w: 'Weiß', b: 'Schwarz' };
  let mode = 'local';            // 'local' | 'online'
  let g = null;                  // Engine-State
  let flipped = false;           // Brett aus Sicht von Schwarz?
  let selected = null;           // [r,c] der aktuell gewählten Figur
  let legalForSel = [];          // legale Züge der gewählten Figur
  let lastMove = null;           // { from:[r,c], to:[r,c] } – Hervorhebung
  let historyViewPly = null;      // null = live, Zahl = Stellung nach so vielen Halbzügen
  let myColor = null;            // im Online-Modus: 'w' | 'b'; lokal null
  let busy = false;              // während Promotion-Auswahl o. Ä. sperren

  // Spielernamen (lokal) + gewählte Bedenkzeit (Minuten, 0 = unbegrenzt)
  let names = { w: 'Weiß', b: 'Schwarz' };
  let timeMin = 0;               // gewählte Zeit pro Seite in Minuten
  let incSec = 0;                // Inkrement (Bonus-Sekunden pro Zug)

  // Freeplay (freies Brett): active, ob Regeln gelten, aktuelles Setz-Werkzeug
  let freeplay = { active: false, rules: false, tool: null }; // tool: {color,type} | 'erase' | null(=ziehen)
  // Schachuhr (lokal): Restzeit je Farbe in ms, Tick-Timer
  let clock = { w: 0, b: 0, running: false, last: 0 };
  let clockTimer = 0;

  // Online
  let room = null;               // { id, code, state, version }
  let unsubRoom = null;
  let hbTimer = 0;               // Heartbeat-Sender
  let watchTimer = 0;            // Gegner-Offline-Beobachter
  let oppOffline = false;
  let turnReminderTimer = 0;
  let turnReminderKey = '';
  let turnReminderHandledKey = '';
  let playerId = ensurePlayerId();
  let playerName = readName();

  // Bot-Partie: null oder { def (aus bots.js), human:'w|b', color:'w|b' (Farbe des Bots), thinking, token }
  let botGame = null;
  let savedLocalTime = null;     // lokale Bedenkzeit, solange eine Bot-Partie (ohne Uhr) läuft
  let endingKey = '', endingTimer = 0, endingGeneration = 0;
  let endingReviewed = false, mateAnimating = false;
  // Partieanalyse (review.js, nur verifizierte Konten): schreibgeschützte Ansicht neben der echten Partie.
  let reviewPaused = false, reviewView = null, reviewClockWasRunning = false, reviewInitialFen = E.START_FEN;

  // Promotion-Callback (wird gesetzt, während die Auswahl offen ist)
  let pendingPromo = null;       // { from, to, resolve }

  // ════════════════════════════════════════════════════════════════════════
  //  HELFER
  // ════════════════════════════════════════════════════════════════════════
  function ensurePlayerId() {
    let id;
    try { id = localStorage.getItem('chessPlayerId'); } catch (_) {}
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem('chessPlayerId', id); } catch (_) {}
    }
    return id;
  }
  function readName() {
    try { return localStorage.getItem('chessName') || ''; } catch (_) { return ''; }
  }
  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function toast(msg, kind) {
    dom.toast.textContent = msg;
    dom.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => dom.toast.classList.remove('show'), 2200);
  }
  function show(el) { el.classList.add('show'); }
  function hide(el) { el.classList.remove('show'); }

  function clearTurnReminder() {
    clearTimeout(turnReminderTimer);
    turnReminderTimer = 0;
    turnReminderKey = '';
  }
  function currentTurnReminderKey() {
    return room && g ? `${room.id}:${g.history.length}:${g.turn}` : '';
  }
  function acknowledgeTurnReminder() {
    if (mode !== 'online' || !g || g.turn !== myColor) return;
    turnReminderHandledKey = currentTurnReminderKey();
    clearTurnReminder();
  }
  function syncTurnReminder(over) {
    const shouldWait = mode === 'online' && room?.state?.phase === 'playing' && !over && !oppOffline && g.turn === myColor;
    if (!shouldWait) { clearTurnReminder(); return; }
    const key = currentTurnReminderKey();
    if (!key || key === turnReminderHandledKey || (key === turnReminderKey && turnReminderTimer)) return;
    clearTurnReminder();
    turnReminderKey = key;
    turnReminderTimer = window.setTimeout(() => {
      turnReminderTimer = 0;
      if (currentTurnReminderKey() !== key || mode !== 'online' || g.turn !== myColor) return;
      turnReminderHandledKey = key;
      toast('Du bist dran', 'success');
    }, 10000);
  }

  // Brett-Koordinate → Bildschirm-Reihe/Spalte unter Berücksichtigung der Drehung
  function viewRC(r, c) { return flipped ? [7 - r, 7 - c] : [r, c]; }
  // umgekehrt
  function modelRC(vr, vc) { return flipped ? [7 - vr, 7 - vc] : [vr, vc]; }

  // ════════════════════════════════════════════════════════════════════════
  //  BRETT BAUEN / RENDERN
  // ════════════════════════════════════════════════════════════════════════
  let cells = [];   // cells[vr][vc] = DOM-Element der Bildschirmposition

  function buildBoard() {
    dom.board.innerHTML = '';
    cells = Array.from({ length: 8 }, () => Array(8));
    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const [r, c] = modelRC(vr, vc);
        const sqEl = document.createElement('div');
        sqEl.className = 'sqr ' + ((r + c) % 2 === 0 ? 'lt' : 'dk');
        sqEl.dataset.r = r; sqEl.dataset.c = c;
        // Koordinaten am Rand (a–h unten, 1–8 links)
        if (vc === 0) {
          const rk = document.createElement('span');
          rk.className = 'coord rank'; rk.textContent = String(8 - r);
          sqEl.appendChild(rk);
        }
        if (vr === 7) {
          const fl = document.createElement('span');
          fl.className = 'coord file'; fl.textContent = E.FILES[c];
          sqEl.appendChild(fl);
        }
        cells[vr][vc] = sqEl;
        dom.board.appendChild(sqEl);
      }
    }
  }

  // Sanftes Gleiten der zuletzt gezogenen Figur (Wunsch 2026-11): nur wenn genau ein Zug dazukam (Klick, Bot, Online-
  // Gegner, Vorspulen); nicht nach Ziehen per Maus/Finger (Figur liegt schon am Ziel), nicht bei „Bewegung reduzieren“.
  let animPrevLen = -1, animPrevMoves = [], skipNextAnim = false;
  const reduceMotion = () => document.documentElement.classList.contains('c-reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  function glide(fromRC, toRC) {
    const [fr, fc] = viewRC(fromRC[0], fromRC[1]), [tr, tc] = viewRC(toRC[0], toRC[1]);
    const a = cells[fr][fc].getBoundingClientRect(), b = cells[tr][tc].getBoundingClientRect(), pc = cells[tr][tc].querySelector('.piece');
    if (!pc || !pc.animate) return;
    const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) return;
    cells[tr][tc].style.zIndex = '5';
    const an = pc.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'translate(0,0)' }],
      { duration: Math.min(320, 170 + Math.hypot(dx, dy) * 0.12), easing: 'cubic-bezier(.25,.8,.25,1)' });
    an.onfinish = an.oncancel = () => { cells[tr][tc].style.zIndex = ''; };
  }
  function render() {
    if (!g) return;
    const boardGame = reviewView?.game || (historyViewPly === null ? g : gameFromHistory(g.history.slice(0, historyViewPly)));
    const shownHistory = boardGame.history || [];
    const shownRecord = shownHistory.length ? shownHistory[shownHistory.length - 1] : null;
    const shownLastMove = reviewView ? reviewView.lastMove : historyViewPly === null
      ? lastMove
      : (shownRecord ? { from: shownRecord.from, to: shownRecord.to } : null);
    const checkColor = (boardGame.status === 'check' || boardGame.status === 'checkmate') ? boardGame.turn : null;
    const kingPos = checkColor ? E.findKing(boardGame.board, checkColor) : null;

    for (let vr = 0; vr < 8; vr++) for (let vc = 0; vc < 8; vc++) {
      const [r, c] = modelRC(vr, vc);
      const el = cells[vr][vc];
      // Klassen zurücksetzen (Basis behalten)
      el.className = 'sqr ' + ((r + c) % 2 === 0 ? 'lt' : 'dk');
      // letzte-Zug-Markierung
      if (shownLastMove && ((shownLastMove.from[0] === r && shownLastMove.from[1] === c) || (shownLastMove.to[0] === r && shownLastMove.to[1] === c))) {
        el.classList.add('last');
      }
      // Auswahl
      if (historyViewPly === null && selected && selected[0] === r && selected[1] === c) el.classList.add('sel');
      // König im Schach
      if (kingPos && kingPos[0] === r && kingPos[1] === c) el.classList.add('check');

      // Inhalt neu (Figur + ggf. Zughinweis)
      // Vorhandene Figur/Hinweise entfernen, Koordinaten erhalten
      Array.from(el.querySelectorAll('.hint-dot,.hint-ring')).forEach(n => n.remove());
      const piece = boardGame.board[r][c];
      const key = piece ? piece.color + piece.type : '';
      const old = el.querySelector('.piece');
      if (old && old.dataset.k === key) { /* gleiche Figur bleibt stehen – spart das Neuzeichnen (Ruckeln am Handy) */ }
      else {
        if (old) old.remove();
        if (piece) {
          const pc = document.createElement('div');
          pc.className = 'piece';
          pc.dataset.k = key;
          pc.innerHTML = P.svg(piece.color, piece.type);
          el.appendChild(pc);
        }
      }
    }

    // Gleiten der zuletzt gezogenen Figur (bei Rochade auch der Turm)
    const animLen = shownHistory.length, same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
    const isPrefix = shownHistory.every((h, i) => i >= animPrevMoves.length || (same(h.from, animPrevMoves[i].from) && same(h.to, animPrevMoves[i].to)));
    if (!skipNextAnim && !reduceMotion() && isPrefix) {
      if (shownLastMove && animLen === animPrevLen + 1) {
        // Vorwärts: Figur gleitet vom Start- zum Zielfeld (Rochade: Turm mit)
        glide(shownLastMove.from, shownLastMove.to);
        const moved = boardGame.board[shownLastMove.to[0]][shownLastMove.to[1]];
        if (moved && moved.type === 'k' && Math.abs(shownLastMove.to[1] - shownLastMove.from[1]) === 2) {
          const r0 = shownLastMove.to[0], right = shownLastMove.to[1] > shownLastMove.from[1];
          glide([r0, right ? 7 : 0], [r0, right ? shownLastMove.to[1] - 1 : shownLastMove.to[1] + 1]);
        }
      } else if (animLen < animPrevLen && animPrevLen - animLen <= 2 && animPrevMoves.length === animPrevLen) {
        // Zurück (Zug zurücknehmen, in der Zugliste zurückblättern): Figur gleitet vom Ziel- zurück zum Startfeld
        for (let i = animPrevLen - 1; i >= animLen; i--) {
          const m = animPrevMoves[i];
          glide(m.to, m.from);
          const king = boardGame.board[m.from[0]][m.from[1]];
          if (king && king.type === 'k' && Math.abs(m.to[1] - m.from[1]) === 2) {
            const r0 = m.from[0], right = m.to[1] > m.from[1];
            glide([r0, right ? m.to[1] - 1 : m.to[1] + 1], [r0, right ? 7 : 0]);
          }
        }
      }
    }
    animPrevLen = animLen; animPrevMoves = shownHistory.map(h => ({ from: h.from, to: h.to })); skipNextAnim = false;

    // Zughinweise der gewählten Figur
    if (historyViewPly === null && selected) {
      for (const mv of legalForSel) {
        const [tr, tc] = mv.to;
        const [vr, vc] = viewRC(tr, tc);
        const el = cells[vr][vc];
        const hint = document.createElement('div');
        hint.className = mv.capture ? 'hint-ring' : 'hint-dot';
        el.appendChild(hint);
      }
    }

    renderHud();
    renderMoves();
    if (freeplay.active) syncFreeplayUI();
    if (reviewPaused) { dom.pillTop.classList.remove('active', 'thinking'); dom.pillBot.classList.remove('active', 'thinking'); dom.status.textContent = 'Partieanalyse'; }
    window.dispatchEvent(new Event('chess:state'));
  }

  // ════════════════════════════════════════════════════════════════════════
  //  HUD (Pillen oben/unten, Status, geschlagene Figuren)
  // ════════════════════════════════════════════════════════════════════════
  function renderHud() {
    // Welche Farbe ist unten? Lokal: flipped entscheidet. Online: meine Farbe.
    const bottomColor = (mode === 'online' && myColor) ? myColor : (flipped ? 'b' : 'w');
    const topColor = E.other(bottomColor);

    const over = g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw';
    dom.nameBot.textContent = playerLabel(bottomColor);
    dom.nameTop.textContent = playerLabel(topColor);
    const identityFor = color => mode === 'online' ? (room?.state?.players || []).find(p => p.color === color)
      : botGame && color === botGame.human ? window.SpioniroAccount?.getSnapshot?.() : null;
    window.SpioniroPlayerIdentity?.decorate(dom.nameBot, identityFor(bottomColor));
    window.SpioniroPlayerIdentity?.decorate(dom.nameTop, identityFor(topColor));
    window.SpioniroPlayerIdentity?.decorate(dom.avBot, identityFor(bottomColor));
    window.SpioniroPlayerIdentity?.decorate(dom.avTop, identityFor(topColor));
    setAvatar(dom.avBot, bottomColor);
    setAvatar(dom.avTop, topColor);

    dom.pillBot.classList.toggle('active', g.turn === bottomColor && !over);
    dom.pillTop.classList.toggle('active', g.turn === topColor && !over);
    dom.pillTop.classList.toggle('thinking', !!(botGame && botGame.thinking));
    // „Am Zug"-Schild auf der Pille (gegen Bot: „Du" / „Denkt …")
    const tagFor = c => botGame ? (c === botGame.human ? 'Du bist dran' : 'Denkt …') : 'Am Zug';
    dom.tagBot.textContent = tagFor(bottomColor);
    dom.tagTop.textContent = tagFor(topColor);

    // Geschlagene Figuren + Materialvorteil
    renderCaptured(dom.capBot, bottomColor);
    renderCaptured(dom.capTop, topColor);

    // Uhren je nach Brettausrichtung
    renderClock(dom.clockBot, bottomColor);
    renderClock(dom.clockTop, topColor);

    // Status-Zeile
    let txt = '', cls = 'status turn';
    if (g.status === 'checkmate') {
      txt = `Schachmatt – <b>${botGame ? (g.winner === botGame.human ? 'Du' : botGame.def.name) : NAMES[g.winner]}</b> ${botGame && g.winner === botGame.human ? 'gewinnst' : 'gewinnt'}.`; cls = 'status check';
    } else if (g.status === 'stalemate') {
      txt = 'Patt – Remis (unentschieden).';
    } else if (g.status === 'draw') {
      const why = g.drawReason === '50' ? '50-Züge-Regel' : g.drawReason === 'repetition' ? 'Stellungswiederholung' : 'unzureichendes Material';
      txt = `Remis (${why}).`;
    } else if (g.status === 'check') {
      txt = botGame ? (g.turn === botGame.human ? '<b>Du</b> stehst im Schach!' : `<b>${botGame.def.name}</b> steht im Schach!`) : `<b>${NAMES[g.turn]}</b> steht im Schach!`; cls = 'status check';
    } else if (botGame) {
      txt = '';   // „Du bist dran" / „Denkt …" steht im Schild der leuchtenden Pille
    } else {
      txt = '';   // Wer dran ist, zeigt allein die leuchtende Pille (Status-Zeile nur bei Schach/Matt/Remis)
    }
    dom.status.className = cls;
    dom.status.innerHTML = txt;
    syncTurnReminder(over);
  }

  function setAvatar(el, color) {
    if (botGame && color === botGame.color) { el.innerHTML = window.ChessBots.face(botGame.def.id); el.classList.add('has-face'); }
    else { el.textContent = P.glyph(color, 'k'); el.classList.remove('has-face'); }
  }

  function playerLabel(color) {
    if (botGame) return color === botGame.color ? `${botGame.def.name} · ≈ ${botGame.def.rating}` : names[color];
    if (mode === 'online' && room) {
      const pl = (room.state.players || []).find(p => p.color === color);
      return pl ? pl.name : NAMES[color];
    }
    return names[color] || NAMES[color];
  }

  // ── Schachuhr ─────────────────────────────────────────────────────────────
  function fmtClock(ms) {
    if (ms <= 0) return '0:00';
    const t = Math.ceil(ms / 1000);
    const m = Math.floor(t / 60), s = t % 60;
    if (m >= 1) return m + ':' + String(s).padStart(2, '0');
    // unter 1 Minute: Zehntelsekunden anzeigen
    const tenths = Math.floor((ms % 1000) / 100);
    return '0:' + String(s).padStart(2, '0') + '.' + tenths;
  }
  function renderClock(el, color) {
    if (timeMin === 0) {            // unbegrenzt → ∞
      el.textContent = '∞';
      el.classList.add('infinite'); el.classList.remove('low');
      return;
    }
    el.classList.remove('infinite');
    el.textContent = fmtClock(clock[color]);
    el.classList.toggle('low', clock[color] <= 10000 && clock[color] > 0);
  }
  function startClock() {
    stopClockTimer();
    if (timeMin === 0) return;
    clock.running = true; clock.last = performance.now();
    clockTimer = setInterval(clockTick, 100);
  }
  function stopClockTimer() { if (clockTimer) { clearInterval(clockTimer); clockTimer = 0; } clock.running = false; }
  function clockTick() {
    if (!clock.running || !g) return;
    const over = g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw';
    if (over) { stopClockTimer(); return; }
    const now = performance.now();
    const dt = now - clock.last; clock.last = now;
    const side = g.turn;
    clock[side] -= dt;
    if (clock[side] <= 0) {
      clock[side] = 0;
      stopClockTimer();
      onFlagFall(side);
      return;
    }
    // nur die Uhren neu zeichnen (kein voller Re-Render)
    renderClock(dom.clockBot, (mode === 'online' && myColor) ? myColor : (flipped ? 'b' : 'w'));
    renderClock(dom.clockTop, E.other((mode === 'online' && myColor) ? myColor : (flipped ? 'b' : 'w')));
  }
  function onFlagFall(side) {
    // Zeit abgelaufen → andere Seite gewinnt (lokal). g.status künstlich setzen.
    g.status = 'checkmate'; g.winner = E.other(side); g.timeout = true;
    render();
    showEnd();
  }

  // captured[color] enthält die Typen, die `color` geschlagen hat.
  function renderCaptured(el, color) {
    const list = (g.captured[color] || []).slice().sort((a, b) => E.VALUE[b] - E.VALUE[a]);
    const enemy = E.other(color);
    el.innerHTML = list.map(t => `<span>${P.svg(enemy, t)}</span>`).join('');
    // Materialvorteil
    const myScore = (g.captured[color] || []).reduce((s, t) => s + E.VALUE[t], 0);
    const oppScore = (g.captured[enemy] || []).reduce((s, t) => s + E.VALUE[t], 0);
    const diff = myScore - oppScore;
    if (diff > 0) el.innerHTML += `<span class="adv">+${diff}</span>`;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  ZUGVERLAUF
  // ════════════════════════════════════════════════════════════════════════
  function renderMoves() {
    const h = g.history;
    const capturedNames = { p: 'Bauer', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame', k: 'König' };
    const moveHtml = (record, ply) => {
      if (!record) return '<button type="button" class="mv" disabled></button>';
      const captured = record.captured;
      const value = captured ? (E.VALUE[captured] || 0) : 0;
      const capture = captured
        ? `<small class="mv-capture" aria-label="${capturedNames[captured] || 'Figur'} geschlagen, ${value} Punkte">${P.svg(E.other(record.color), captured)}<b>+${value}</b></small>`
        : '';
      return `<button type="button" data-ply="${ply}" class="mv${shownPly === ply ? ' cur' : ''}"><span class="mv-san">${record.san}</span>${capture}</button>`;
    };
    const shownPly = historyViewPly === null ? h.length : historyViewPly;
    dom.moveCount.textContent = h.length ? Math.ceil(h.length / 2) + ' Züge' : '';
    dom.movePrev.disabled = !h.length || shownPly === 0;
    dom.moveNext.disabled = !h.length || shownPly === h.length;
    dom.moveLive.disabled = !h.length || historyViewPly === null;
    if (!h.length) {
      dom.movesBody.innerHTML = '<div class="moves-empty">Noch keine Züge.</div>';
      return;
    }
    let html = '';
    for (let i = 0; i < h.length; i += 2) {
      const num = i / 2 + 1;
      const w = h[i], b = h[i + 1];
      html += `<div class="mn">${num}</div>`;
      html += moveHtml(w, i + 1);
      html += moveHtml(b, i + 2);
    }
    dom.movesBody.innerHTML = html;
    if (historyViewPly === null) {
      dom.movesBody.scrollTop = dom.movesBody.scrollHeight;
    } else {
      const active = dom.movesBody.querySelector('.mv.cur');
      if (active) {
        const top = active.offsetTop;
        const bottom = top + active.offsetHeight;
        if (top < dom.movesBody.scrollTop) dom.movesBody.scrollTop = top;
        else if (bottom > dom.movesBody.scrollTop + dom.movesBody.clientHeight) {
          dom.movesBody.scrollTop = bottom - dom.movesBody.clientHeight;
        }
      }
    }
  }

  function showHistoryPly(ply) {
    if (!g || !g.history.length) return;
    const nextPly = Math.max(0, Math.min(g.history.length, ply));
    historyViewPly = nextPly === g.history.length ? null : nextPly;
    selected = null;
    legalForSel = [];
    render();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  EINGABE (Klick + Drag)
  // ════════════════════════════════════════════════════════════════════════
  function canIMove() {
    if (busy) return false;
    if (g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw') return false;
    if (botGame) return !botGame.thinking && g.turn === botGame.human;   // gegen Bot: nur ich, wenn ich dran bin
    if (mode === 'online') {
      if (oppOffline) return false;
      return myColor === g.turn;
    }
    return true; // lokal: beide Farben
  }

  // Welches Modell-Feld liegt unter Pixel (clientX,clientY)?
  function cellFromPoint(x, y) {
    const rect = dom.board.getBoundingClientRect();
    const size = rect.width / 8;
    let vc = Math.floor((x - rect.left) / size);
    let vr = Math.floor((y - rect.top) / size);
    if (vr < 0 || vr > 7 || vc < 0 || vc > 7) return null;
    return modelRC(vr, vc);
  }

  // Darf ich eine Figur dieser Farbe bewegen? (lokal: die am Zug; online: meine)
  function isMyPiece(piece) {
    if (!piece || piece.color !== g.turn) return false;
    if (botGame) return piece.color === botGame.human;
    if (mode === 'online') return piece.color === myColor;
    return true;
  }

  function selectSquare(r, c) {
    const piece = g.board[r][c];
    if (isMyPiece(piece)) {
      selected = [r, c];
      legalForSel = E.legalMovesFrom(g, r, c);
      render();
      return true;
    }
    return false;
  }

  function trySelectOrMove(r, c) {
    if (!canIMove()) return;
    const piece = g.board[r][c];

    if (selected) {
      // Auf legales Ziel geklickt?
      const mv = legalForSel.find(m => m.to[0] === r && m.to[1] === c);
      if (mv) { commitMove(selected, [r, c]); return; }
      // Auf andere eigene Figur → umwählen
      if (isMyPiece(piece)) { selectSquare(r, c); return; }
      // Sonst Auswahl aufheben
      selected = null; legalForSel = []; render();
      return;
    }
    // Noch nichts gewählt → Figur wählen
    if (isMyPiece(piece)) selectSquare(r, c);
  }

  // ── Drag & Drop ────────────────────────────────────────────────────────
  let drag = null; // { from:[r,c], el, fromCell, ghost }

  // Nach einem Touch feuert der Browser ein synthetisches mousedown auf
  // dasselbe Feld. Das würde onPointerDown ein zweites Mal auslösen und z.B.
  // die gerade gesetzte Auswahl sofort wieder aufheben („grundlos abgewählt").
  // Wir merken uns den letzten Touch und ignorieren das Geister-mousedown.
  let lastTouchAt = 0;
  function onPointerDown(ev) {
    if (busy) return;
    acknowledgeTurnReminder();
    if (historyViewPly !== null) {
      historyViewPly = null;
      selected = null;
      legalForSel = [];
      render();
      return;
    }
    const isTouch = !!ev.touches;
    if (isTouch) lastTouchAt = Date.now();
    else if (Date.now() - lastTouchAt < 700) return;   // synthetisches Maus-Event nach Touch → ignorieren
    const pt = ev.touches ? ev.touches[0] : ev;
    const rc = cellFromPoint(pt.clientX, pt.clientY);
    if (!rc) return;
    const [r, c] = rc;

    // ── FREEPLAY ──────────────────────────────────────────────────────────
    if (freeplay.active) {
      // Setz-Werkzeug aktiv → platzieren / radieren (kein Drag)
      if (freeplay.tool) {
        ev.preventDefault();
        if (freeplay.tool === 'erase') g.board[r][c] = null;
        else g.board[r][c] = { color: freeplay.tool.color, type: freeplay.tool.type };
        // Sonderstatus zurücksetzen (Brett wurde verändert)
        g.status = 'playing'; g.winner = null;
        selected = null; legalForSel = [];
        render();
        return;
      }
      // Zieh-Modus: bei Regeln-AUS jede Figur frei greifen
      if (!freeplay.rules) {
        const piece = g.board[r][c];
        if (piece) {
          ev.preventDefault();
          selected = [r, c]; legalForSel = [];
          render();
          startDrag(r, c, pt.clientX, pt.clientY);
        }
        return;
      }
      // Regeln-AN im Freeplay → ganz normaler Zug-Pfad unten
    }

    if (!canIMove()) return;
    const piece = g.board[r][c];

    // Klick auf legales Ziel der bereits gewählten Figur → Zug (kein Drag)
    if (selected) {
      const mv = legalForSel.find(m => m.to[0] === r && m.to[1] === c);
      if (mv) { ev.preventDefault(); commitMove(selected, [r, c]); return; }
    }

    if (isMyPiece(piece)) {
      ev.preventDefault();
      // Auswahl setzen + Drag vorbereiten
      selected = [r, c];
      legalForSel = E.legalMovesFrom(g, r, c);
      render();
      startDrag(r, c, pt.clientX, pt.clientY);
    } else {
      // Klick ins Leere / Gegnerfigur → ggf. Auswahl aufheben
      trySelectOrMove(r, c);
    }
  }

  function startDrag(r, c, x, y) {
    const [vr, vc] = viewRC(r, c);
    const fromCell = cells[vr][vc];
    const pieceEl = fromCell.querySelector('.piece');
    if (!pieceEl) return;
    fromCell.classList.add('drag');
    const rect = dom.board.getBoundingClientRect();
    const size = rect.width / 8;
    const ghost = document.createElement('div');
    ghost.className = 'piece';
    ghost.style.width = size + 'px';
    ghost.style.height = size + 'px';
    ghost.innerHTML = pieceEl.innerHTML;
    dom.dragLayer.appendChild(ghost);
    drag = { from: [r, c], fromCell, ghost, size };
    moveGhost(x, y);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    window.addEventListener('touchmove', onPointerMove, { passive: false });
    window.addEventListener('touchend', onPointerUp);
    // touchcancel: das OS bricht den Touch ab (z.B. bei Long-Press-Callout,
    // eingehendem Anruf, System-Geste). Ohne diesen Handler bliebe der Ghost
    // hängen und die nächste Berührung würde die Auswahl „grundlos" aufheben.
    window.addEventListener('touchcancel', onPointerCancel);
  }
  function moveGhost(x, y) {
    if (!drag) return;
    // transform statt left/top → GPU-Compositing, kein Layout-Reflow pro
    // Move-Event. Das beseitigt das Zittern beim Ziehen. translateZ(0) erzwingt
    // eine eigene Compositing-Schicht; -50%/-50% zentriert die Figur am Finger.
    drag.ghost.style.transform =
      'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)';
  }
  function onPointerMove(ev) {
    if (!drag) return;
    ev.preventDefault();
    const pt = ev.touches ? ev.touches[0] : ev;
    moveGhost(pt.clientX, pt.clientY);
  }
  function onPointerUp(ev) {
    if (!drag) return;
    const pt = ev.changedTouches ? ev.changedTouches[0] : ev;
    const rc = cellFromPoint(pt.clientX, pt.clientY);
    const from = drag.from;            // Quelle merken, BEVOR endDrag drag=null setzt
    const droppedSame = rc && rc[0] === from[0] && rc[1] === from[1];
    endDrag();

    // Freeplay ohne Regeln: Figur einfach aufs Zielfeld setzen (kein Legalitäts-Check)
    if (freeplay.active && !freeplay.rules) {
      if (rc && !droppedSame) {
        g.board[rc[0]][rc[1]] = g.board[from[0]][from[1]];
        g.board[from[0]][from[1]] = null;
        g.status = 'playing'; g.winner = null;
      }
      selected = null; legalForSel = [];
      render();
      return;
    }

    if (rc && !droppedSame) {
      const mv = legalForSel.find(m => m.to[0] === rc[0] && m.to[1] === rc[1]);
      if (mv) { skipNextAnim = true; commitMove(from, rc); return; }
    }
    // Kein Ziel oder auf Startfeld losgelassen (= Tap): Auswahl bleibt sichtbar,
    // sodass per Tippen aufs Ziel gezogen werden kann. Auswahl wieder herstellen.
    selected = from;
    render();
  }
  // touchcancel: Drag sauber beenden, aber die Auswahl der Figur BEHALTEN.
  // So bleibt die Figur nach einem abgebrochenen Touch (Long-Press-Callout etc.)
  // weiterhin angewählt, statt scheinbar grundlos abgewählt zu werden.
  function onPointerCancel() {
    if (!drag) return;
    const from = drag.from;
    endDrag();
    selected = from;
    render();
  }
  function endDrag() {
    if (!drag) return;
    drag.fromCell.classList.remove('drag');
    if (drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
    window.removeEventListener('mousemove', onPointerMove);
    window.removeEventListener('mouseup', onPointerUp);
    window.removeEventListener('touchmove', onPointerMove);
    window.removeEventListener('touchend', onPointerUp);
    window.removeEventListener('touchcancel', onPointerCancel);
    drag = null;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  ZUG AUSFÜHREN (lokal + online)
  // ════════════════════════════════════════════════════════════════════════
  async function commitMove(from, to, forcedPromo) {
    if (reviewPaused) return;
    if (!from) return;
    historyViewPly = null;
    // Promotion nötig?
    const moves = E.legalMovesFrom(g, from[0], from[1]).filter(m => m.to[0] === to[0] && m.to[1] === to[1]);
    if (!moves.length) { selected = null; legalForSel = []; render(); return; }
    let promo = null;
    if (moves.some(m => m.flags.promotion)) {
      promo = forcedPromo || await askPromotion(g.turn);
      if (!promo) { selected = null; legalForSel = []; render(); return; } // abgebrochen
    }

    const rec = E.makeMove(g, from, to, promo);
    if (!rec) { selected = null; legalForSel = []; render(); return; }

    lastMove = { from: rec.from, to: rec.to };
    selected = null; legalForSel = [];

    // Inkrement: der Spieler, der gerade gezogen hat (jetzt = Gegenseite von
    // g.turn), bekommt die Bonus-Sekunden gutgeschrieben – aber nur, wenn die
    // Uhr schon lief (nicht „vor dem allerersten Zug") und Zeit aktiv ist.
    const justMoved = E.other(g.turn);
    if (timeMin > 0 && incSec > 0 && clock.running) {
      clock[justMoved] += incSec * 1000;
    }

    if (mode === 'online') {
      // Online: Uhr läuft clientseitig (ohne perfekte Server-Sync). Inkrement
      // ist bereits oben gutgeschrieben; danach State hochladen.
      if (timeMin > 0 && !clock.running) startClock();
      else clock.last = performance.now();
      render();
      await pushOnline();
      if (g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw') stopClockTimer();
    } else {
      // lokal: Uhr läuft jetzt für die andere Seite weiter. Beim allerersten
      // Zug die Uhr starten (vorher läuft sie nicht – „Weiß zieht zuerst").
      if (timeMin > 0 && !clock.running) startClock();
      else clock.last = performance.now(); // Drift zurücksetzen beim Seitenwechsel
      render();
      checkEnd();
      if (g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw') stopClockTimer();
      else maybeBotMove();
    }
  }

  function checkEnd() {
    if (g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw') {
      showEnd();
    } else if (endingKey) {
      resetEnding();
    }
  }

  // ── Promotion-Auswahl ────────────────────────────────────────────────────
  function askPromotion(color) {
    return new Promise(resolve => {
      busy = true;
      dom.promoGrid.innerHTML = '';
      ['q', 'r', 'b', 'n'].forEach(t => {
        const b = document.createElement('button');
        b.innerHTML = P.svg(color, t);
        b.addEventListener('click', () => {
          hide(dom.promoOverlay); busy = false; resolve(t);
        });
        dom.promoGrid.appendChild(b);
      });
      show(dom.promoOverlay);
    });
  }

  // ════════════════════════════════════════════════════════════════════════
  //  UNDO / DREHEN / NEUSTART
  // ════════════════════════════════════════════════════════════════════════
  // Undo über kompletten Neuaufbau aus der History (robust für alle Sonderzüge).
  function undo() {
    if (mode === 'online') { toast('Im Online-Spiel kein Zurück.', 'danger'); return; }
    if (!g.history.length) return;
    resetEnding();
    const hist = g.history.slice(0, -1);
    rebuildFromHistory(hist);
    historyViewPly = null;
    selected = null; legalForSel = [];
    lastMove = hist.length ? { from: hist[hist.length - 1].from, to: hist[hist.length - 1].to } : null;
    // Spiel war evtl. beendet (z. B. nach Zeit) → Uhr wieder freigeben.
    if (timeMin > 0) clock.last = performance.now();
    render();
  }

  function rebuildFromHistory(hist) {
    g = gameFromHistory(hist);
  }

  function gameFromHistory(hist) {
    const fresh = E.createGame();
    for (const rec of hist) {
      E.makeMove(fresh, rec.from, rec.to, rec.flags && rec.flags.promotion ? rec.flags.promotion : null);
    }
    return fresh;
  }

  function flip() {
    flipped = !flipped;
    buildBoard();
    render();
  }

  function restart() {
    if (mode === 'online') {
      // Online: neues Spiel = neue Lobby
      newOnlineGame();
      return;
    }
    if (botGame) { startLocal({ bot: botGame.def, human: botGame.human }); return; }
    startLocal();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  END-OVERLAY
  // ════════════════════════════════════════════════════════════════════════
  function resetEnding() {
    ++endingGeneration; clearTimeout(endingTimer); endingTimer = 0;
    endingKey = ''; endingReviewed = false; mateAnimating = false;
    dom.boardShell.classList.remove('mate-celebration');
    $('mateBanner')?.remove();
    $('showResult').classList.add('hidden');
    hide(dom.endOverlay);
    window.ChessReview?.onReset?.();
  }

  function showEnd() {
    const key = JSON.stringify([room?.id || 'local', g.status, g.winner, !!g.timeout, g.history.length, g.board]);
    if (endingKey === key) return;
    resetEnding(); endingKey = key;
    if (botGame && g.status === 'checkmate' && g.winner === botGame.human) rememberBotWin(botGame.def.id, botGame.owner);
    if (g.status !== 'checkmate' || g.timeout) { presentEnd(); return; }
    mateAnimating = true;
    const reduced = document.documentElement.classList.contains('c-reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const banner = document.createElement('div'); banner.id = 'mateBanner'; banner.className = 'mate-banner';
    banner.setAttribute('role', 'status'); banner.textContent = 'Schachmatt!';
    dom.boardShell.appendChild(banner);
    dom.boardShell.classList.add('mate-celebration');
    const king = E.findKing(g.board, g.turn);
    if (king) dom.board.querySelector(`[data-r="${king[0]}"][data-c="${king[1]}"]`)?.classList.add('mated-king');
    const generation = endingGeneration;
    endingTimer = setTimeout(() => {
      if (generation !== endingGeneration || endingReviewed || !dom.game.classList.contains('on')) return;
      mateAnimating = false; dom.boardShell.classList.remove('mate-celebration'); banner.remove();
      presentEnd();
    }, reduced ? 250 : 1450);
  }

  function presentEnd() {
    $('showResult').classList.add('hidden');
    let emoji = '🏆', title = '', text = '';
    if (g.status === 'checkmate') {
      const w = g.winner;
      if (botGame) {
        const iWon = w === botGame.human;
        emoji = iWon ? '🏆' : '💀';
        title = iWon ? 'Schachmatt – du gewinnst!' : 'Schachmatt – verloren';
        text = iWon ? `Du hast ${botGame.def.name} mattgesetzt.` : `${botGame.def.name} hat dich mattgesetzt.`;
      } else if (mode === 'online' && myColor) {
        const iWon = w === myColor;
        emoji = iWon ? '🏆' : '💀';
        title = iWon ? 'Schachmatt – du gewinnst!' : 'Schachmatt – verloren';
        text = iWon ? `Du hast ${playerLabel(E.other(myColor))} mattgesetzt.` : `${playerLabel(w)} hat dich mattgesetzt.`;
      } else {
        title = 'Schachmatt!';
        text = `${NAMES[w]} gewinnt.`;
      }
    } else if (g.status === 'stalemate') {
      emoji = '🤝'; title = 'Patt!'; text = 'Keine legalen Züge, kein Schach – Remis.';
    } else if (g.status === 'draw') {
      emoji = '🤝'; title = 'Remis';
      const why = g.drawReason === '50' ? 'der 50-Züge-Regel' : g.drawReason === 'repetition' ? 'dreifacher Stellungswiederholung' : 'unzureichenden Materials';
      text = `Unentschieden wegen ${why}.`;
    }
    dom.endEmoji.textContent = emoji;
    dom.endTitle.textContent = title;
    dom.endText.textContent = text;
    // Verifizierte Konten: Spielende-Popup mit Schnellanalyse statt Dialog (review.js).
    if (window.ChessReview?.onGameEnd?.({ title, text })) return;
    show(dom.endOverlay);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  SPIEL-START: LOKAL
  // ════════════════════════════════════════════════════════════════════════
  function startLocal(opts) {
    reviewPaused = false; reviewView = null; reviewInitialFen = E.START_FEN; document.body.classList.remove('cr-reviewing');
    resetEnding();
    const bg = opts && opts.bot ? opts : null;    // (Klick-Ereignisse haben kein .bot)
    clearTurnReminder();
    mode = 'local';
    if (botGame) botGame.token++;               // laufende Bot-Berechnung verwerfen
    botGame = bg ? { def: bg.bot, human: bg.human, owner: window.ChessBotProgress.owner(), color: E.other(bg.human), thinking: false, token: (botGame ? botGame.token : 0) + 1 } : null;
    g = E.createGame();
    flipped = !!bg && bg.human === 'b';
    selected = null; legalForSel = []; lastMove = null; historyViewPly = null; myColor = null;
    busy = false; oppOffline = false;
    teardownOnline();
    // Lokal ohne Namenseingabe: Weiß/Schwarz
    names = bg ? { [bg.human]: humanDisplayName(), [E.other(bg.human)]: bg.bot.name } : { w: NAMES.w, b: NAMES.b };
    if (bg) { if (!savedLocalTime) savedLocalTime = { timeMin, incSec }; timeMin = 0; incSec = 0; }   // Bot-Partien ohne Uhr
    else if (savedLocalTime) { timeMin = savedLocalTime.timeMin; incSec = savedLocalTime.incSec; savedLocalTime = null; }
    if (!bg) try {
      localStorage.setItem('chessTimeMin', String(timeMin));
      localStorage.setItem('chessIncSec', String(incSec));
    } catch (_) {}
    // Uhr initialisieren
    stopClockTimer();
    clock = { w: timeMin * 60000, b: timeMin * 60000, running: false, last: 0 };
    freeplay.active = false;
    dom.freeplayBar.classList.add('hidden');
    dom.menu.classList.remove('on');
    dom.game.classList.add('on');
    dom.netBar?.classList.add('hidden');
    // Offline ohne Steuer-Buttons – neues Spiel nur übers Menü (← Hub).
    dom.controls.style.display = 'none';
    hide(dom.endOverlay);
    buildBoard();
    render();
    maybeBotMove();                             // Mensch spielt Schwarz → der Bot eröffnet
  }

  // ════════════════════════════════════════════════════════════════════════
  //  BOTS (Gegner mit Gesicht, gerechnet im Web Worker)
  // ════════════════════════════════════════════════════════════════════════
  function humanDisplayName() {
    try { const A = window.SpioniroAccount; if (A && A.isLoggedIn && A.isLoggedIn() && A.getDisplayName) return String(A.getDisplayName()).slice(0, 14); } catch (_) {}
    return 'Du';
  }
  let botWorker = null, botReq = 0; const botPending = new Map();
  function loadScript(src) { return new Promise((ok, fail) => { const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = fail; document.head.appendChild(t); }); }
  function snapshotForBot(game) {
    return { board: game.board, turn: game.turn, castling: game.castling, ep: game.ep, halfmove: game.halfmove, fullmove: game.fullmove };
  }
  async function requestBotMove(game, cfg) {
    const id = ++botReq, payload = { id, game: snapshotForBot(game), cfg };
    if (window.Worker && !botWorker && botWorker !== false) {
      try {
        botWorker = new Worker('./bot-worker.js?v=1');
        botWorker.onmessage = e => { const p = botPending.get(e.data.id); if (p) { botPending.delete(e.data.id); e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.move); } };
        botWorker.onerror = () => { botWorker = false; botPending.forEach(p => p.reject(new Error('worker'))); botPending.clear(); };
      } catch (_) { botWorker = false; }
    }
    if (botWorker) {
      try { return await new Promise((resolve, reject) => { botPending.set(id, { resolve, reject }); botWorker.postMessage(payload); }); }
      catch (_) { /* Fallback unten */ }
    }
    if (!window.BotEngine) await loadScript('./bot-engine.js?v=1');
    await new Promise(r => setTimeout(r, 30));
    return window.BotEngine.chooseMove(window.BotEngine.fromGame(payload.game), cfg, Math.random);
  }
  function maybeBotMove() {
    if (reviewPaused) return;
    if (!botGame || botGame.thinking || freeplay.active) return;
    if (g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw') return;
    if (g.turn !== botGame.color) return;
    const bg = botGame, token = bg.token, t0 = performance.now();
    bg.thinking = true;
    renderHud();
    // Kleine Denkpause, damit Antworten nicht „aus dem Nichts“ springen (schwache Bots wirken sonst hektisch)
    const minWait = bg.def.rating <= 800 ? 450 + Math.random() * 450 : 350;
    requestBotMove(g, bg.def.cfg).then(res => {
      setTimeout(() => {
        if (botGame !== bg || bg.token !== token) return;     // Partie wurde inzwischen beendet/neu gestartet
        bg.thinking = false;
        if (!res) { renderHud(); return; }
        commitMove(res.from, res.to, res.promo);
      }, Math.max(0, minWait - (performance.now() - t0)));
    }).catch(() => { if (botGame === bg && bg.token === token) { bg.thinking = false; toast('Der Bot konnte nicht ziehen.', 'danger'); renderHud(); } });
  }
  function rememberBotWin(id, owner) {
    window.ChessBotProgress.record(id, owner);
  }
  function botWins() { return window.ChessBotProgress.wins(); }

  // Bot-Auswahl (Dialog mit allen acht Bots)
  let pick = { id: 'otto', color: 'w' };
  try { const sv = JSON.parse(localStorage.getItem('chessBotPick') || 'null'); if (sv && window.ChessBots.get(sv.id)) pick = { id: sv.id, color: ['w', 'b', 'r'].includes(sv.color) ? sv.color : 'w' }; } catch (_) {}
  function renderBotPicker() {
    const wins = botWins();
    $('botGrid').innerHTML = window.ChessBots.list.map(b => `<button type="button" class="bot-card${b.id === pick.id ? ' on' : ''}" data-bot="${b.id}" aria-pressed="${b.id === pick.id}">` +
      `<span class="bot-av">${window.ChessBots.face(b.id)}</span><span class="bot-name">${escapeHtml(b.name)}</span>` +
      `<span class="bot-rating" title="Ungefähre Spielstärke wie bei chess.com">≈ ${b.rating}</span>` +
      `<span class="bot-tag">${escapeHtml(b.tagline)}</span>${wins[b.id] ? `<span class="bot-won" title="Besiegt (${wins[b.id]}×)">✓ besiegt</span>` : ''}</button>`).join('');
    const d = window.ChessBots.get(pick.id);
    $('botIntro').innerHTML = `<b>${escapeHtml(d.name)}</b> · ca. ${d.rating} – ${escapeHtml(d.intro)}`;
    document.querySelectorAll('#botColor .chip').forEach(c => c.classList.toggle('active', c.dataset.color === pick.color));
  }
  function openBotPicker() { renderBotPicker(); show($('botOverlay')); window.ChessBotProgress.sync(); }
  function startBotFromPicker() {
    try { localStorage.setItem('chessBotPick', JSON.stringify(pick)); } catch (_) {}
    const human = pick.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pick.color;
    hide($('botOverlay'));
    startLocal({ bot: window.ChessBots.get(pick.id), human });
  }

  // ════════════════════════════════════════════════════════════════════════
  //  FREEPLAY (freies Brett)
  // ════════════════════════════════════════════════════════════════════════
  function startFreeplay() {
    resetEnding();
    if (dom.game.classList.contains('on') && !freeplay.active) {
      toast('Freeplay ist während einer laufenden Partie nicht verfügbar.');
      return;
    }
    clearTurnReminder();
    hide($('settingsOverlay'));
    mode = 'local';
    g = E.createGame();           // Grundstellung als Start
    flipped = false;
    selected = null; legalForSel = []; lastMove = null; historyViewPly = null; myColor = null;
    busy = false; oppOffline = false;
    teardownOnline();
    stopClockTimer(); timeMin = 0;
    names = { w: 'Weiß', b: 'Schwarz' };
    clock = { w: 0, b: 0, running: false, last: 0 };
    freeplay = { active: true, rules: false, tool: null };
    dom.menu.classList.remove('on');
    dom.game.classList.add('on');
    dom.netBar?.classList.add('hidden');
    dom.controls.style.display = 'none';
    dom.freeplayBar.classList.remove('hidden');
    hide(dom.endOverlay);
    buildPalette();
    syncFreeplayUI();
    buildBoard();
    render();
  }

  function exitFreeplay() {
    freeplay.active = false;
    dom.freeplayBar.classList.add('hidden');
    backToMenu();
  }

  // Palette: Weiß-Reihe + Schwarz-Reihe + Radierer
  function buildPalette() {
    const types = ['k', 'q', 'r', 'b', 'n', 'p'];
    let html = '';
    for (const color of ['w', 'b']) {
      for (const type of types) {
        html += `<button class="fp-pc" type="button" data-color="${color}" data-type="${type}">${P.svg(color, type)}</button>`;
      }
    }
    html += `<button class="fp-pc erase" type="button" data-erase="1" title="Radieren">⌫</button>`;
    dom.fpPalette.innerHTML = html;
    dom.fpPalette.querySelectorAll('.fp-pc').forEach(btn => btn.addEventListener('click', () => {
      const erase = btn.dataset.erase === '1';
      const newTool = erase ? 'erase' : { color: btn.dataset.color, type: btn.dataset.type };
      // Toggle: nochmal aufs aktive Werkzeug → Zieh-Modus
      const same = (freeplay.tool === 'erase' && erase) ||
        (freeplay.tool && freeplay.tool !== 'erase' && !erase &&
         freeplay.tool.color === btn.dataset.color && freeplay.tool.type === btn.dataset.type);
      freeplay.tool = same ? null : newTool;
      selected = null; legalForSel = [];
      syncFreeplayUI();
      render();
    }));
  }

  function syncFreeplayUI() {
    // aktives Palette-Item markieren
    dom.fpPalette.querySelectorAll('.fp-pc').forEach(btn => {
      const erase = btn.dataset.erase === '1';
      const active = freeplay.tool && (
        (freeplay.tool === 'erase' && erase) ||
        (freeplay.tool !== 'erase' && !erase && freeplay.tool.color === btn.dataset.color && freeplay.tool.type === btn.dataset.type)
      );
      btn.classList.toggle('active', !!active);
    });
    $('fpRulesToggle').dataset.on = freeplay.rules ? '1' : '0';
    $('fpRulesToggle').textContent = 'Regeln: ' + (freeplay.rules ? 'an' : 'aus');
    $('fpTurnBtn').textContent = 'Am Zug: ' + NAMES[g.turn];
  }

  function freeplayClear() {
    g = E.createGame();
    g.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    g.status = 'playing'; g.winner = null;
    selected = null; legalForSel = []; lastMove = null;
    syncFreeplayUI(); render();
  }
  function freeplayReset() {
    g = E.createGame();
    selected = null; legalForSel = []; lastMove = null;
    syncFreeplayUI(); render();
  }
  function freeplayToggleRules() {
    freeplay.rules = !freeplay.rules;
    freeplay.tool = null;          // beim Regeln-Wechsel ins Zieh-Werkzeug
    // Bei Regeln-AN: Status frisch bewerten (Schach/Matt aus aktueller Stellung)
    if (freeplay.rules) recomputeStatus();
    selected = null; legalForSel = [];
    syncFreeplayUI(); render();
    if (freeplay.rules) checkEnd();
  }
  function freeplaySwitchTurn() {
    g.turn = E.other(g.turn);
    g.ep = null;                   // En-Passant-Recht erlischt beim manuellen Wechsel
    if (freeplay.rules) recomputeStatus();
    selected = null; legalForSel = [];
    syncFreeplayUI(); render();
  }
  // Status der aktuellen (frei aufgebauten) Stellung neu bestimmen.
  function recomputeStatus() {
    const legal = E.allLegalMoves(g, g.turn);
    const checked = E.inCheck(g.board, g.turn);
    if (legal.length === 0) {
      if (checked) { g.status = 'checkmate'; g.winner = E.other(g.turn); }
      else { g.status = 'stalemate'; g.winner = null; }
    } else {
      g.status = checked ? 'check' : 'playing'; g.winner = null;
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  SPIEL-START: ONLINE
  // ════════════════════════════════════════════════════════════════════════
  // Name kommt aus dem Account (Anzeigename → Username); Gäste = „Spieler".
  // Kein Vorab-Eingabefeld mehr — umbenannt wird erst in der Lobby.
  function getName() {
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn && acc.isLoggedIn()) {
      return (acc.getDisplayName && acc.getDisplayName()) || (acc.getUsername && acc.getUsername()) || 'Spieler';
    }
    return (playerName || 'Spieler').slice(0, 14);
  }

  async function createOnline() {
    playerId = window.SpioniroPlayerIdentity?.onlineId(playerId) || playerId;
    if (!NET || !NET.available()) { toast('Online nicht verfügbar', 'danger'); return; }
    const name = getName(); if (!name) return;
    try {
      const base = E.createGame();              // frische Startstellung als Basis-State
      const { roomId, code } = await NET.createRoom({ playerId, playerName: name, initialState: base, isPublic: false });
      myColor = 'w';
      await enterRoom(roomId, code, true);
    } catch (e) { toast('Fehler: ' + (e.message || e), 'danger'); }
  }

  async function joinOnline(code) {
    playerId = window.SpioniroPlayerIdentity?.onlineId(playerId) || playerId;
    if (!NET || !NET.available()) { toast('Online nicht verfügbar', 'danger'); return; }
    const name = getName(); if (!name) return;
    code = (code || '').trim().toUpperCase();
    if (code.length < 3) { toast('Code zu kurz', 'danger'); return; }
    try {
      const { roomId } = await NET.joinRoom({ code, playerId, playerName: name });
      // Farbe aus dem Raum lesen (wir sind i. d. R. Schwarz)
      await enterRoom(roomId, code, false);
    } catch (e) { toast('Fehler: ' + (e.message || e), 'danger'); }
  }

  async function enterRoom(roomId, code, isHost) {
    resetEnding();
    mode = 'online';
    const row = await NET.fetchRoom(roomId);
    if (!row) { toast('Raum nicht gefunden', 'danger'); return; }
    room = row;
    syncSocialRoom(code);
    // meine Farbe ermitteln
    const me = (room.state.players || []).find(p => p.id === playerId);
    myColor = me ? me.color : (isHost ? 'w' : 'b');
    flipped = myColor === 'b';
    selected = null; legalForSel = []; lastMove = null; historyViewPly = null; busy = false; oppOffline = false;
    // Online vorerst ohne Uhr → ∞ anzeigen
    stopClockTimer(); timeMin = 0; names = { w: 'Weiß', b: 'Schwarz' };

    // Engine-State aus DB übernehmen
    adoptState(room.state);

    dom.menu.classList.remove('on');
    dom.game.classList.add('on');
    dom.netBar?.classList.remove('hidden');
    // Online: keine Steuerleiste (kein Undo/Drehen/Neues Spiel). Neues Spiel
    // läuft über das End-Overlay bzw. ← Hub.
    dom.controls.style.display = 'none';
    hide(dom.endOverlay);
    buildBoard();
    render();

    if (unsubRoom) unsubRoom();
    unsubRoom = NET.subscribeRoom(roomId, onRoomUpdate);

    // Heartbeat + Offline-Watcher
    startHeartbeat();
    startOppWatch();

    // Warte-Overlay falls noch allein
    updateWaitOverlay();
  }

  function syncSocialRoom(code) {
    if (!window.SpioniroSocial || !room) return;
    const phase = room.state && room.state.phase;
    window.SpioniroSocial.setGameContext({
      gameId: 'chess', lobbyId: room.id, matchId: room.id,
      joinUrl: window.SpioniroSocial.buildJoinUrl('chess', code || room.code),
      status: phase === 'waiting' ? 'IN_LOBBY' : 'IN_GAME',
      lateJoin: phase === 'waiting', capacity: 2,
      size: (room.state.players || []).filter(p => !p.left).length,
      playerSlot: myColor,
    });
  }

  // Übernimmt den (engine-kompatiblen) State aus der DB in `g`. Die DB-State
  // enthält zusätzlich players/phase – die kopieren wir in room.state, nicht in g.
  function adoptState(dbState) {
    // g ist genau die Engine-Struktur; players/phase ignorieren wir für g.
    const { players, phase, ...engineState } = dbState;
    // Falls noch kein echter Spielstand (frisch erstellt) – Engine-Defaults sichern
    g = JSON.parse(JSON.stringify(engineState));
    if (!g.board) g = E.createGame();
    if (!g.captured) g.captured = { w: [], b: [] };
    if (!g.positions) g.positions = {};
    if (!g.history) g.history = [];
    lastMove = g.history.length ? { from: g.history[g.history.length - 1].from, to: g.history[g.history.length - 1].to } : null;
  }

  function hasSamePosition(dbState) {
    if (!g || !dbState || !dbState.board) return false;
    return dbState.turn === g.turn &&
      dbState.status === g.status &&
      JSON.stringify(dbState.board) === JSON.stringify(g.board) &&
      JSON.stringify(dbState.castling || null) === JSON.stringify(g.castling || null) &&
      JSON.stringify(dbState.enPassant || null) === JSON.stringify(g.enPassant || null) &&
      (dbState.history || []).length === (g.history || []).length;
  }

  function onRoomUpdate(newRow) {
    if (!newRow) {
      if (endingKey) return;
      // Raum gelöscht (Gegner hat verlassen & Cleanup)
      if (mode === 'online') showDisconnect('Der Raum wurde geschlossen.');
      return;
    }
    if (room && newRow.version < room.version) return;
    // Eigener Zug ist noch unterwegs (oder gleiche Version, aber kürzere Zugliste): der veraltete Stand würde die Figur
    // zurückspringen lassen – ignorieren, der bestätigte Stand kommt gleich.
    {
      const remoteLen = (newRow.state && newRow.state.history ? newRow.state.history.length : 0), localLen = g && g.history ? g.history.length : 0;
      if (g && localLen > remoteLen && (pushingMove || (room && newRow.version === room.version)) && room && newRow.state && newRow.state.phase === 'playing') return;
    }
    const prevPhase = room ? room.state.phase : null;
    const positionChanged = !hasSamePosition(newRow.state);
    room = newRow;
    syncSocialRoom(room.code);

    // Gegner hat verlassen?
    const opp = (room.state.players || []).find(p => p.id !== playerId);
    if (endingKey && (room.state.phase === 'left' || (opp && opp.left))) return;
    if ((room.state.phase === 'left' || (opp && opp.left)) && !endingKey && !['checkmate','stalemate','draw'].includes(g?.status)) {
      showDisconnect(`${opp ? opp.name : 'Dein Gegner'} hat das Spiel verlassen.`);
      return;
    }

    // Meine Farbe aus dem aktuellen State übernehmen – wichtig, weil der Host
    // sie beim Spielstart zufällig auslost (kann sich gegenüber dem Beitritt
    // ändern). Beim Wechsel Brett neu aufbauen, damit die Sicht stimmt.
    const meNow = (room.state.players || []).find(p => p.id === playerId);
    if (meNow && meNow.color && meNow.color !== myColor) {
      myColor = meNow.color;
      flipped = myColor === 'b';
      buildBoard();
    }
    // Zeit/Inkrement beim Übergang in die laufende Partie übernehmen.
    if (prevPhase !== 'playing' && room.state.phase === 'playing') {
      applyOnlineTimeFromState();
    }

    // State übernehmen + rendern
    adoptState(room.state);
    if (positionChanged) {
      historyViewPly = null;
      selected = null;
      legalForSel = [];
    }
    if (!mateAnimating || positionChanged) render();
    updateWaitOverlay(prevPhase);
    checkEnd();
    oppOffline = false;
    dom.netBar?.classList.remove('disconnected');
    dom.connDot?.classList.remove('off');
  }

  let pushingMove = false;
  async function pushOnline() {
    if (!room) return;
    pushingMove = true;
    // players/phase erhalten, Engine-State drüberlegen
    const merged = Object.assign({}, room.state, JSON.parse(JSON.stringify(g)));
    merged.players = room.state.players;
    merged.phase = (g.status === 'checkmate' || g.status === 'stalemate' || g.status === 'draw') ? 'over' : 'playing';
    try {
      const v = await NET.pushState(room.id, playerId, room.version, merged);
      room = { ...room, state: merged, version: v };
      pushingMove = false;
      checkEnd();
    } catch (e) {
      pushingMove = false;
      if (/version mismatch/.test(e.message || '')) {
        // Gegner war schneller – frischen Stand abwarten (kommt via subscribe)
        toast('Stand wird synchronisiert…');
      } else {
        toast('Sync-Fehler: ' + (e.message || e), 'danger');
      }
    }
  }

  // ── Warteraum (Lobby mit Settings, Host startet – wie Memory) ─────────────
  // Host = Spieler auf seat 0 (stabil, unabhängig von der ausgelosten Farbe).
  // Fallback auf Farbe 'w' für ganz frische Räume ohne seat-Info.
  const iAmHost = () => {
    const me = room && (room.state.players || []).find(p => p.id === playerId);
    if (me && me.seat != null) return me.seat === 0;
    return myColor === 'w';
  };

  function updateWaitOverlay(prevPhase) {
    const phase = room ? room.state.phase : null;
    const players = room ? (room.state.players || []) : [];
    const inLobby = phase === 'waiting' || phase === 'ready';

    if (!inLobby) {
      hide(dom.waitOverlay);
      if ((prevPhase === 'waiting' || prevPhase === 'ready') && phase === 'playing') {
        // Spiel wurde gestartet → Zeit aus dem State übernehmen, Uhr stellen
        applyOnlineTimeFromState();
        toast('Los geht\'s!', 'success');
      }
      return;
    }

    // Lobby anzeigen + füllen
    dom.waitCode.textContent = room ? room.code : '####';
    renderWaitPlayers(players);

    // Schnellwahl: Zeit und Inkrement werden gemeinsam gesetzt.
    const stTime = (room.state.timeMin | 0) || 0;
    const stInc = (room.state.incSec | 0) || 0;
    dom.waitPresets.querySelectorAll('.preset').forEach(p => p.classList.toggle('active',
      parseInt(p.dataset.min, 10) === stTime && parseInt(p.dataset.inc, 10) === stInc));
    dom.waitPresets.classList.toggle('locked', !iAmHost());

    // Start-Button nur für Host, wenn beide da sind
    const full = players.length >= 2;
    if (iAmHost()) {
      dom.waitStart.style.display = full ? '' : 'none';
      dom.waitMsg.textContent = full ? '' : 'Teile den Code – warte auf den 2. Spieler…';
    } else {
      dom.waitStart.style.display = 'none';
      dom.waitMsg.textContent = full ? 'Warte auf den Host…' : 'Warte auf weitere Spieler…';
    }
    show(dom.waitOverlay);
  }

  function renderWaitPlayers(players) {
    let html = '';
    for (const p of players.slice(0, 2)) {
      html += `<div class="player-row">
        <span class="wp-name"${window.SpioniroPlayerIdentity?.profileAttrs(p) || ''}>${escapeHtml(p.name)}</span>
        ${window.SpioniroPlayerIdentity?.friendButton(p) || ''}
      </div>`;
    }
    if (players.length < 2) {
      html += `<div class="player-row" style="opacity:.6;">
        <span class="wp-name" style="color:var(--muted);">Warte auf 2. Spieler…</span>
      </div>`;
    }
    dom.waitPlayers.innerHTML = html;
  }

  // Host wählt ein Schnellzeit-Preset; beide Werte werden atomar synchronisiert.
  async function setLobbyPreset(min, sec) {
    if (!iAmHost() || !room) return;
    const merged = Object.assign({}, room.state, { timeMin: min, incSec: sec });
    try {
      const v = await NET.pushState(room.id, playerId, room.version, merged);
      room = { ...room, state: merged, version: v };
      updateWaitOverlay(room.state.phase);
    } catch (_) { /* version race → kommt per subscribe */ }
  }

  // Host startet das Spiel: Farben zufällig auslosen + phase=playing + Zeit fixieren.
  async function startOnlineGame() {
    if (!iAmHost() || !room) return;
    const players = (room.state.players || []).slice();
    if (players.length < 2) { toast('Warte auf 2. Spieler', 'danger'); return; }
    const min = (room.state.timeMin | 0) || 0;
    const inc = (room.state.incSec | 0) || 0;

    // Farben IMMER zufällig zuweisen (kein Picker). Wir mischen, welcher der
    // beiden Spieler Weiß bekommt; der Rest erbt Schwarz. Beide Clients lesen
    // ihre Farbe danach aus players[].color (s. enterRoom/onRoomUpdate).
    const whiteIdx = Math.random() < 0.5 ? 0 : 1;
    const recolored = players.map((p, i) => ({ ...p, color: i === whiteIdx ? 'w' : 'b' }));

    const merged = Object.assign({}, room.state, {
      players: recolored,
      phase: 'playing', timeMin: min, incSec: inc,
      clockW: min * 60000, clockB: min * 60000, clockUpdated: Date.now(),
    });
    try {
      const v = await NET.pushState(room.id, playerId, room.version, merged);
      room = { ...room, state: merged, version: v };
      // eigene Farbe nach dem Auslosen neu bestimmen
      const me = recolored.find(p => p.id === playerId);
      if (me) { myColor = me.color; flipped = myColor === 'b'; }
      applyOnlineTimeFromState();
      buildBoard();
      hide(dom.waitOverlay);
    } catch (e) { toast('Konnte nicht starten: ' + (e.message || e), 'danger'); }
  }

  // Übernimmt die im Raum gespeicherte Zeit in die lokale Uhr-Anzeige.
  function applyOnlineTimeFromState() {
    if (!room) return;
    timeMin = (room.state.timeMin | 0) || 0;
    incSec = (room.state.incSec | 0) || 0;
    clock = {
      w: (room.state.clockW != null ? room.state.clockW : timeMin * 60000),
      b: (room.state.clockB != null ? room.state.clockB : timeMin * 60000),
      running: false, last: 0,
    };
    render();
  }

  // ── Heartbeat + Gegner-Offline-Erkennung ──────────────────────────────────
  function startHeartbeat() {
    stopHeartbeat();
    const tick = () => { if (room) NET.heartbeat(room.id, playerId); };
    tick();
    hbTimer = setInterval(tick, 5000);
  }
  function stopHeartbeat() { if (hbTimer) { clearInterval(hbTimer); hbTimer = 0; } }

  function startOppWatch() {
    stopOppWatch();
    watchTimer = setInterval(() => {
      if (!room) return;
      // Im Lobby/Warteraum (waiting/ready) keine Offline-Meldung – erst im Spiel.
      if (room.state.phase === 'waiting' || room.state.phase === 'ready') return;
      const opp = (room.state.players || []).find(p => p.id !== playerId);
      if (!opp) return;
      const now = Math.floor(Date.now() / 1000);
      const seen = opp.lastSeen || 0;
      const gone = now - seen > 45;   // Kurze Netzunterbrechungen nicht als offline anzeigen.
      if (gone && !oppOffline) {
        oppOffline = true;
        dom.netBar?.classList.add('disconnected');
        dom.connDot?.classList.add('off');
        toast('⚠️ Gegner scheint offline…', 'danger');
        render();
      } else if (!gone && oppOffline) {
        oppOffline = false;
        dom.netBar?.classList.remove('disconnected');
        dom.connDot?.classList.remove('off');
        render();
      }
    }, 4000);
  }
  function stopOppWatch() { if (watchTimer) { clearInterval(watchTimer); watchTimer = 0; } }

  function showDisconnect(text) {
    dom.discText.textContent = text || 'Dein Gegner ist nicht mehr erreichbar.';
    show(dom.discOverlay);
    hide(dom.waitOverlay);
  }

  function teardownOnline() {
    clearTurnReminder();
    if (unsubRoom) { unsubRoom(); unsubRoom = null; }
    stopHeartbeat(); stopOppWatch();
    room = null; oppOffline = false;
  }

  async function leaveOnline() {
    if (room) { try { await NET.leaveRoom(room.id, playerId); } catch (_) {} }
    if (window.SpioniroSocial) await window.SpioniroSocial.clearGameContext();
    teardownOnline();
  }

  async function newOnlineGame() {
    await leaveOnline();
    hide(dom.discOverlay); hide(dom.endOverlay); hide(dom.waitOverlay);
    // Direkt neue Lobby erstellen
    await createOnline();
  }

  function backToMenu() {
    resetEnding();
    stopClockTimer();
    if (botGame) { botGame.token++; botGame = null; }
    if (window.SpioniroSocial && room) {
      window.SpioniroSocial.clearGameContext({ finished: ['over', 'left'].includes(room.state.phase) });
    }
    teardownOnline();
    dom.game.classList.remove('on');
    dom.menu.classList.add('on');
    hide(dom.endOverlay); hide(dom.discOverlay); hide(dom.waitOverlay);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  THEME
  // ════════════════════════════════════════════════════════════════════════
  const FAMILIES = ['neutral', 'pastel', 'mint', 'peach', 'sky'];
  const MATRIX = {
    'neutral:dark': 'dark', 'neutral:light': 'light',
    'pastel:light': 'pastel', 'pastel:dark': 'pastel-dark',
    'mint:light': 'mint', 'mint:dark': 'mint-dark',
    'peach:light': 'peach', 'peach:dark': 'peach-dark',
    'sky:light': 'sky', 'sky:dark': 'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode') || 'dark'; curFamily = localStorage.getItem('spyFamily') || 'neutral'; } catch (_) {}
  if (!['light', 'dark'].includes(curMode)) curMode = 'dark';
  if (!FAMILIES.includes(curFamily)) curFamily = 'neutral';
  function applyTheme(m, f) {
    const key = MATRIX[f + ':' + m] || 'dark';
    document.documentElement.setAttribute('data-theme', key);
    try { localStorage.setItem('spyMode', m); localStorage.setItem('spyFamily', f); localStorage.setItem('spyTheme', key); } catch (_) {}
    curMode = m; curFamily = f;
    document.querySelectorAll('#modeToggle button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    document.querySelectorAll('#themeChips .chip').forEach(b => b.classList.toggle('active', b.dataset.family === f));
    if (g) render();
  }

  // ── Brett- & Figuren-Stil (eigenständig, im localStorage gespeichert) ──────
  const BOARDS = ['neutral', 'wood', 'green', 'blue', 'gray'];
  const PIECES = ['classic', 'wood', 'neo', 'ice', 'candy', 'toon'];
  let curBoard = 'neutral', curPieces = 'classic';
  try { curBoard = localStorage.getItem('chessBoard') || 'neutral'; curPieces = localStorage.getItem('chessPieces') || 'classic'; } catch (_) {}
  if (!BOARDS.includes(curBoard)) curBoard = 'neutral';
  if (!PIECES.includes(curPieces)) curPieces = 'classic';

  function applyBoardStyle(b) {
    curBoard = BOARDS.includes(b) ? b : 'neutral';
    dom.boardShell.setAttribute('data-board', curBoard);
    try { localStorage.setItem('chessBoard', curBoard); } catch (_) {}
    document.querySelectorAll('#boardChips .chip').forEach(el => el.classList.toggle('active', el.dataset.board === curBoard));
  }
  function applyPieceStyle(p) {
    curPieces = PIECES.includes(p) ? p : 'classic';
    // Attribut auf <html>, damit auch die schwebende Drag-Figur (#dragLayer,
    // außerhalb von .board-shell) die Figuren-Farbvariablen erbt.
    document.documentElement.setAttribute('data-pieces', curPieces);
    dom.boardShell.setAttribute('data-pieces', curPieces);
    try { localStorage.setItem('chessPieces', curPieces); } catch (_) {}
    document.querySelectorAll('#pieceChips .chip').forEach(el => el.classList.toggle('active', el.dataset.pieces === curPieces));
  }

  let moveHistoryVisible = true;
  try { moveHistoryVisible = localStorage.getItem('chessMoveHistoryVisible') !== '0'; } catch (_) {}
  function applyMoveHistoryVisibility(visible) {
    moveHistoryVisible = visible !== false;
    dom.moveHistoryCard.classList.toggle('moves-list-hidden', !moveHistoryVisible);
    dom.moveHistoryToggle.checked = moveHistoryVisible;
    try { localStorage.setItem('chessMoveHistoryVisible', moveHistoryVisible ? '1' : '0'); } catch (_) {}
  }

  // ════════════════════════════════════════════════════════════════════════
  //  PARTIEANALYSE-SCHNITTSTELLE (review.js)
  // ════════════════════════════════════════════════════════════════════════
  // Die echte Partie `g` wird nie durch eine Analysestellung ersetzt.
  function reviewFenGame(fen) {
    const [placement, turn, rights, ep, half, full] = fen.split(' '), view = E.createGame();
    view.board = placement.split('/').map(rank => { const out = []; for (const c of rank) { if (/[1-8]/.test(c)) for (let n = 0; n < Number(c); n++) out.push(null); else out.push({ type: c.toLowerCase(), color: c === c.toUpperCase() ? 'w' : 'b' }); } return out; });
    view.turn = turn; view.castling = { wK: rights.includes('K'), wQ: rights.includes('Q'), bK: rights.includes('k'), bQ: rights.includes('q') };
    view.ep = ep && ep !== '-' ? E.fromSq(ep) : null; view.halfmove = Number(half) || 0; view.fullmove = Number(full) || 1;
    const checked = E.inCheck(view.board, turn), legal = E.allLegalMoves(view, turn);
    view.status = legal.length ? (checked ? 'check' : 'playing') : (checked ? 'checkmate' : 'stalemate');
    view.winner = view.status === 'checkmate' ? E.other(turn) : null;
    return view;
  }
  const isOver = () => !!g && ['checkmate', 'stalemate', 'draw'].includes(g.status);
  window.ChessReviewHost = {
    source: () => (g && (dom.game.classList.contains('on') || reviewPaused)
      ? { game: E.snapshot(g), initialFen: reviewInitialFen, names: { w: playerLabel('w'), b: playerLabel('b') }, freeplay: freeplay.active }
      : null),
    pause() {
      if (!g || freeplay.active) throw Error('Die Analyse benötigt eine regelkonforme Partie.');
      if (reviewPaused) return;
      reviewClockWasRunning = clock.running; stopClockTimer(); clearTurnReminder();
      if (botGame) { botGame.token++; botGame.thinking = false; }
      endingReviewed = true; clearTimeout(endingTimer); historyViewPly = null;
      hide(dom.endOverlay); hide(dom.discOverlay); hide(dom.waitOverlay);
      dom.menu.classList.remove('on'); dom.game.classList.add('on');
      $('showResult').classList.add('hidden');
      reviewPaused = true; selected = null; legalForSel = [];
      dom.boardShell.classList.remove('mate-celebration'); $('mateBanner')?.remove(); render();
    },
    position(fen, uci) {
      const last = uci ? { from: E.fromSq(uci.slice(0, 2)), to: E.fromSq(uci.slice(2, 4)) } : null;
      reviewView = { game: reviewFenGame(fen), lastMove: last }; render();
    },
    resume() {
      reviewView = null; reviewPaused = false; document.body.classList.remove('cr-reviewing');
      if (g) { render(); if (reviewClockWasRunning && ['playing', 'check'].includes(g.status)) startClock(); maybeBotMove(); }
      reviewClockWasRunning = false;
    },
    flip() { flipped = !flipped; buildBoard(); render(); return flipped; },
    flipped: () => flipped,
    // Gespielte Stellung nach `ply` Halbzügen anzeigen (null = Live-Stellung), ohne `g` zu verändern.
    showPly(ply) {
      if (!g) return;
      if (ply == null) { reviewView = null; render(); return; }
      const hist = g.history.slice(0, Math.max(0, Math.min(g.history.length, ply))), last = hist[hist.length - 1];
      reviewView = { game: gameFromHistory(hist), lastMove: last ? { from: last.from, to: last.to } : null }; render();
    },
    over: isOver,
    view: () => (reviewView ? reviewView.game : g),
    human: () => (botGame ? botGame.human : mode === 'online' ? myColor : null),
    rematch: () => restart(),
    menu: () => backToMenu(),
    // Analyse verlassen, ohne Uhr/Bot fortzusetzen (z. B. neue Partie, Menü, Abmelden).
    release() { reviewPaused = false; reviewView = null; reviewClockWasRunning = false; document.body.classList.remove('cr-reviewing'); if (g) render(); },
    showEnd: () => { if (isOver()) presentEnd(); },
    // „Brett ansehen“: beendete Partie ohne Dialog betrachten, Zugliste bleibt bedienbar.
    viewBoard() {
      endingReviewed = true; clearTimeout(endingTimer); historyViewPly = null; mateAnimating = false;
      dom.boardShell.classList.remove('mate-celebration'); $('mateBanner')?.remove(); hide(dom.endOverlay); render();
    },
    point(square) { const [r, c] = E.fromSq(square), [vr, vc] = viewRC(r, c); return { x: vc * 100 + 50, y: vr * 100 + 50 }; },
  };

  // Kleine Schnittstelle für Browser-Tests (scripts/test-chess-bots-ui.mjs)
  window.ChessUI = {
    snapshot: () => (g ? { plies: g.history.length, turn: g.turn, status: g.status, bot: botGame ? botGame.def.id : null, thinking: !!(botGame && botGame.thinking), flipped } : null),
    backToMenu: () => backToMenu(),
    move: (from, to) => commitMove(from, to),
    setPosition(fen) {   // Stellung setzen (nur Figuren, Seite am Zug, Rochaderechte)
      reviewInitialFen = fen;
      const [placement, turn, castling] = fen.split(' ');
      const ng = E.createGame();
      ng.board = placement.split('/').map(row => { const out = []; for (const ch of row) { if (ch >= '0' && ch <= '9') for (let i = 0; i < +ch; i++) out.push(null); else out.push({ type: ch.toLowerCase(), color: ch === ch.toLowerCase() ? 'b' : 'w' }); } return out; });
      ng.turn = turn; ng.castling = { wK: (castling || '').includes('K'), wQ: (castling || '').includes('Q'), bK: (castling || '').includes('k'), bQ: (castling || '').includes('q') };
      g = ng; selected = null; legalForSel = []; lastMove = null; render(); maybeBotMove();
    },
  };

  // ════════════════════════════════════════════════════════════════════════
  //  EVENT-WIRING
  // ════════════════════════════════════════════════════════════════════════
  function wire() {
    // Modus-Umschalter im Menü (große Memory-Kacheln Lokal / Online)
    dom.modeSeg.querySelectorAll('.mode-tile').forEach(b => b.addEventListener('click', () => {
      const m = b.dataset.mode;
      dom.modeSeg.querySelectorAll('.mode-tile').forEach(x => x.classList.toggle('active', x === b));
      dom.localBox.classList.toggle('hidden', m !== 'local');
      dom.onlineBox.classList.toggle('hidden', m !== 'online');
      // Der große „Runde starten"-Button gehört nur zum Lokal-Modus.
      dom.startLocalBtn.style.display = m === 'local' ? '' : 'none';
    }));

    dom.startLocalBtn.addEventListener('click', () => startLocal());

    // Bot-Auswahl
    $('botGrid').addEventListener('click', e => { const c = e.target.closest('[data-bot]'); if (!c) return; pick.id = c.dataset.bot; renderBotPicker(); });
    document.querySelectorAll('#botColor .chip').forEach(c => c.addEventListener('click', () => { pick.color = c.dataset.color; renderBotPicker(); }));
    $('botStart').addEventListener('click', startBotFromPicker);
    $('botClose').addEventListener('click', () => hide($('botOverlay')));
    $('botOverlay').addEventListener('click', e => { if (e.target.id === 'botOverlay') hide($('botOverlay')); });
    window.ChessOpenBotPicker = openBotPicker;

    // Zeit + Inkrement in der UI spiegeln und das passende Preset markieren.
    function syncTimeUI() {
      document.querySelectorAll('#timeChips .chip').forEach(x =>
        x.classList.toggle('active', (parseInt(x.dataset.time, 10) || 0) === timeMin));
      document.querySelectorAll('#incChips .chip').forEach(x =>
        x.classList.toggle('active', (parseInt(x.dataset.inc, 10) || 0) === incSec));
      document.querySelectorAll('#timePresets .preset').forEach(p =>
        p.classList.toggle('active',
          (parseInt(p.dataset.min, 10) || 0) === timeMin &&
          (parseInt(p.dataset.inc, 10) || 0) === incSec));
    }

    // Bedenkzeit-Chips (Gesamtzeit pro Seite)
    document.querySelectorAll('#timeChips .chip').forEach(c => c.addEventListener('click', () => {
      timeMin = parseInt(c.dataset.time, 10) || 0;
      syncTimeUI();
    }));
    // Inkrement-Chips (Bonus-Sekunden pro Zug)
    document.querySelectorAll('#incChips .chip').forEach(c => c.addEventListener('click', () => {
      incSec = parseInt(c.dataset.inc, 10) || 0;
      syncTimeUI();
    }));
    // Schnellwahl-Presets (setzen Zeit + Inkrement zugleich)
    document.querySelectorAll('#timePresets .preset').forEach(p => p.addEventListener('click', () => {
      timeMin = parseInt(p.dataset.min, 10) || 0;
      incSec = parseInt(p.dataset.inc, 10) || 0;
      syncTimeUI();
    }));
    // Geladene Werte (aus localStorage, s. Init) in der UI spiegeln.
    syncTimeUI();

    // Online
    dom.btnCreate.addEventListener('click', createOnline);
    dom.btnJoin.addEventListener('click', () => joinOnline(dom.inputCode.value));
    dom.inputCode.addEventListener('keydown', e => { if (e.key === 'Enter') joinOnline(dom.inputCode.value); });

    const requestedJoin = new URLSearchParams(location.search).get('join');
    if (requestedJoin) {
      dom.inputCode.value = requestedJoin.toUpperCase();
      // Online nur mit Account: ohne Konto erst Hinweis, nach Anmeldung direkt in die Partie.
      setTimeout(() => window.SpioniroOnlineGate ? window.SpioniroOnlineGate.run(() => joinOnline(requestedJoin)) : joinOnline(requestedJoin), 350);
    }

    // Board-Eingabe
    dom.board.addEventListener('mousedown', onPointerDown);
    dom.board.addEventListener('touchstart', onPointerDown, { passive: false });
    // Long-Press-Kontextmenü auf dem Brett unterdrücken (Desktop-Rechtsklick +
    // mobiles Halten). Sonst öffnet sich nach ~0,5–1 s das native Menü und der
    // Touch wird gecancelt → Figur scheint „grundlos" abgewählt.
    dom.board.addEventListener('contextmenu', e => e.preventDefault());

    // Steuerung
    dom.undoBtn.addEventListener('click', undo);
    dom.flipBtn.addEventListener('click', flip);
    dom.restartBtn.addEventListener('click', restart);
    dom.movePrev.addEventListener('click', () => {
      const shownPly = historyViewPly === null ? g.history.length : historyViewPly;
      showHistoryPly(shownPly - 1);
    });
    dom.moveNext.addEventListener('click', () => {
      const shownPly = historyViewPly === null ? g.history.length : historyViewPly;
      showHistoryPly(shownPly + 1);
    });
    dom.moveLive.addEventListener('click', () => showHistoryPly(g.history.length));
    dom.movesBody.addEventListener('click', e => {
      const move = e.target.closest('[data-ply]');
      if (move) showHistoryPly(parseInt(move.dataset.ply, 10));
    });

    // Freeplay
    $('freeplayBtn').addEventListener('click', startFreeplay);
    $('fpRulesToggle').addEventListener('click', freeplayToggleRules);
    $('fpTurnBtn').addEventListener('click', freeplaySwitchTurn);
    $('fpClearBtn').addEventListener('click', freeplayClear);
    $('fpStartBtn').addEventListener('click', freeplayReset);
    $('fpExitBtn').addEventListener('click', exitFreeplay);

    // Lobby-Code kopieren
    const copyCode = (codeText) => {
      try { navigator.clipboard.writeText(codeText); toast('Code kopiert: ' + codeText, 'success'); }
      catch (_) { toast('Code: ' + codeText); }
    };
    dom.waitCode.addEventListener('click', () => room && copyCode(room.code));

    // End-Overlay
    dom.endReview.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      endingReviewed = true;
      clearTimeout(endingTimer);
      historyViewPly = null;
      hide(dom.endOverlay);
      hide(dom.discOverlay); hide(dom.waitOverlay);
      dom.menu.classList.remove('on'); dom.game.classList.add('on');
      $('showResult').classList.remove('hidden');
      render();
    });
    $('showResult').addEventListener('click', presentEnd);
    dom.endRematch.addEventListener('click', () => { hide(dom.endOverlay); restart(); });
    dom.endMenu.addEventListener('click', backToMenu);

    // Warteraum: Spiel starten und Schnellzeit wählen (verlassen nur über den Pfeil oben links).
    dom.waitStart.addEventListener('click', startOnlineGame);
    dom.waitPresets.querySelectorAll('.preset').forEach(p => p.addEventListener('click', () =>
      setLobbyPreset(parseInt(p.dataset.min, 10) || 0, parseInt(p.dataset.inc, 10) || 0)));

    // Disconnect
    dom.discNew.addEventListener('click', newOnlineGame);
    dom.discMenu.addEventListener('click', backToMenu);

    // Settings / Rules
    $('settingsBtn').addEventListener('click', () => {
      dom.freeplaySettings.hidden = dom.game.classList.contains('on');
      show($('settingsOverlay'));
    });
    $('settingsClose').addEventListener('click', () => hide($('settingsOverlay')));
    $('rulesBtn')?.addEventListener('click', () => show($('rulesOverlay')));
    $('rulesClose').addEventListener('click', () => hide($('rulesOverlay')));
    [$('settingsOverlay'), $('rulesOverlay')].forEach(ov =>
      ov.addEventListener('click', e => { if (e.target === ov) hide(ov); }));
    document.querySelectorAll('#modeToggle button').forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.mode, curFamily)));
    document.querySelectorAll('#themeChips .chip').forEach(b => b.addEventListener('click', () => applyTheme(curMode, b.dataset.family)));
    document.querySelectorAll('#boardChips .chip').forEach(b => b.addEventListener('click', () => applyBoardStyle(b.dataset.board)));
    // Comic-Satz hat eigene Formen → Brett neu zeichnen (Farbsätze wirken schon über CSS-Variablen)
    document.querySelectorAll('#pieceChips .chip').forEach(b => b.addEventListener('click', () => { applyPieceStyle(b.dataset.pieces); try { render(); } catch (_) {} }));
    dom.moveHistoryToggle.addEventListener('change', () => applyMoveHistoryVisibility(dom.moveHistoryToggle.checked));
    // Settings-Tabs umschalten
    document.querySelectorAll('#setTabs .set-tab').forEach(tab => tab.addEventListener('click', () => {
      const t = tab.dataset.tab;
      document.querySelectorAll('#setTabs .set-tab').forEach(x => x.classList.toggle('active', x === tab));
      document.querySelectorAll('#settingsOverlay .set-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === t));
    }));

    // Back-Button: online → Bestätigung + leave
    // Pfeil oben links: Startseite → Hub; Warteraum/Online-Partie → nur den Raum verlassen (mit Warnung) → Startseite des Spiels
    $('backBtn').addEventListener('click', async e => {
      const waiting = dom.waitOverlay.classList.contains('show');
      const playing = mode === 'online' && room && dom.game.classList.contains('on');
      if (!waiting && !playing) { if (dom.game.classList.contains('on')) { e.preventDefault(); backToMenu(); } return; }
      e.preventDefault();
      const finished = playing && (room.state.phase === 'over' || room.state.phase === 'left');
      if (!finished) {
        const ok = await window.SpioniroUI.confirm({ title: waiting ? 'Lobby verlassen?' : 'Partie verlassen?', text: waiting ? 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.' : 'Wenn du jetzt gehst, gibst du die Partie auf.', ok: 'Verlassen', cancel: waiting ? 'Bleiben' : 'Weiterspielen' });
        if (!ok) return;
      }
      leaveOnline(); backToMenu();
    });

    // Resize: Drag-Ghost nichts; Board ist responsive via CSS. Nur Re-render.
    let rT = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rT);
      rT = setTimeout(() => { if (g && dom.game.classList.contains('on')) render(); }, 150);
    });

    // Reload oder Tab-Schliessen beendet den Raum nicht. Der Heartbeat laeuft
    // aus und der zentrale Rejoin fuehrt spaeter in dieselbe Partie zurueck.
  }

  // ── Account → Name vorbefüllen ───────────────────────────────────────────
  if (window.SpioniroAccount && window.SpioniroAccount.onChange) {
    window.SpioniroAccount.onChange(snap => {
      if (snap && snap.display_name) { playerName = snap.display_name; }
    });
  }
  // Online-Counter-Pille
  if (window.HubOnline && window.HubOnline.mountPill) window.HubOnline.mountPill('hubOnlinePill');

  // ── Init ──────────────────────────────────────────────────────────────────
  // Gespeicherte Bedenkzeit laden
  try {
    const tm = parseInt(localStorage.getItem('chessTimeMin') || '0', 10);
    if (Number.isFinite(tm) && tm >= 0) timeMin = tm;
    const ic = parseInt(localStorage.getItem('chessIncSec') || '0', 10);
    if (Number.isFinite(ic) && ic >= 0) incSec = ic;
    // UI-Spiegelung übernimmt syncTimeUI() am Ende von wire().
  } catch (_) {}
  applyTheme(curMode, curFamily);
  applyBoardStyle(curBoard);
  applyPieceStyle(curPieces);
  applyMoveHistoryVisibility(moveHistoryVisible);
  window.ChessBotProgress.onChange(() => { if ($('botOverlay').classList.contains('show')) renderBotPicker(); });
  wire();
})();
