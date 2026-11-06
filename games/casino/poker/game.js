/**
 * game.js – Texas Hold'em Online (Lobby + Tisch + Host-Loop).
 *
 * Architektur
 *   • Net (Supabase) hält roomState in der DB. Realtime pushed Changes.
 *   • Host = erster Spieler in players[]. Nur er treibt die Engine, ruft
 *     poker_set_state(...) auf und sorgt für Hand-Lifecycle.
 *   • Andere Spieler senden ihre Aktion via poker_player_action(...) in
 *     die actionQueue im State. Host arbeitet sie ab.
 *   • Auto-Kick: 20s pro Zug. Wenn der Spieler nicht agiert, foldet der
 *     Host für ihn. Bei 2 Auto-Folds in Folge entfernt der Host ihn.
 *   • Buy-In wird aus Bank (Casino-Balance) gelockt + beim Verlassen
 *     wieder gutgeschrieben.
 */
(function () {
  'use strict';

  // ── Globaler Error-Catcher: zeigt Fehler statt stiller Stop ────────────
  function showFatal(msg) {
    const el = document.getElementById('pkStatus');
    if (el) {
      el.style.display = '';
      el.classList.add('error');
      el.textContent = msg;
    }
    console.error('[Poker]', msg);
  }
  window.addEventListener('error', e => {
    showFatal('Fehler: ' + (e.message || 'unbekannt') + (e.filename ? ' (' + e.filename + ':' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', e => {
    showFatal('Async-Fehler: ' + (e.reason && e.reason.message || e.reason || 'unbekannt'));
  });

  const Bank   = window.CasinoBank;
  const Engine = window.PokerEngine;
  const Net    = window.PokerNet;

  if (!Bank)   { showFatal('CasinoBank nicht geladen (bank.js fehlt?)'); return; }
  if (!Engine) { showFatal('PokerEngine nicht geladen (engine.js fehlt?)'); return; }
  if (!Net)    { showFatal('PokerNet nicht geladen (net.js fehlt?)'); return; }
  if (!Net.init()) {
    showFatal('Supabase nicht verfügbar – prüfe Internetverbindung oder Adblocker für unpkg.com.');
    return;
  }

  Bank.init();
  if (Bank.snapshot().lockedBet > 0) Bank.unlockAll();

  // ── DOM ────────────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const dom = {
    hudBalance: $('hudBalanceValue'),
    toast: $('toast'),
    // Lobby
    lobby: $('pkLobby'),
    chooseLow: $('pkChooseLow'),
    chooseHigh: $('pkChooseHigh'),
    btnCreate: $('pkBtnCreate'),
    btnPlayBots: $('pkBtnPlayBots'),
    inputCode: $('pkInputCode'),
    btnJoinCode: $('pkBtnJoinCode'),
    inputName: $('pkInputName'),
    status: $('pkStatus'),
    // Tisch
    table: $('pkTable'),
    timer: $('pkTimer'),
    infoCode: $('pkInfoCode'),
    inviteBtn: $('pkInviteBtn'),
    infoPot: $('pkInfoPot'),
    infoPhase: $('pkInfoPhase'),
    community: $('pkCommunity'),
    seats: $('pkSeats'),
    myHand: $('pkMyHand'),
    msg: $('pkMsg'),
    actions: $('pkActions'),
    btnLeave: $('pkBtnLeave'),
    // Buy-in
    buyinTitle: $('buyinTitle'),
    buyinInput: $('buyinInput'),
    buyinCancel: $('buyinCancel'),
    buyinConfirm: $('buyinConfirm'),
  };

  // ── Lokale State ───────────────────────────────────────────────────────
  let chosenType = 'low';     // 'low' | 'high'
  let pendingCreate = null;
  let playerId = ensurePlayerId();
  let playerName = (() => { try { return localStorage.getItem('pokerName') || ''; } catch (_) { return ''; } })();
  let room = null;            // {id, code, state, version}
  let unsubRoom = null;
  let hostLoopTimer = 0;
  let myStackAtTable = 0;     // was wir am Tisch hatten, für die Rückgabe an Bank
  let myLastSeenStack = 0;    // diff für Bank-Sync

  function ensurePlayerId() {
    let id = null;
    try { id = localStorage.getItem('pokerPlayerId'); } catch (_) {}
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem('pokerPlayerId', id); } catch (_) {}
    }
    return id;
  }

  if (playerName) dom.inputName.value = playerName;

  // ── HUD-Update ─────────────────────────────────────────────────────────
  function refreshHud() {
    const snap = Bank.snapshot();
    dom.hudBalance.textContent = Bank.fmtShort(snap.balance);
  }
  Bank.subscribe(refreshHud);
  refreshHud();

  // Online-Counter – defensiv: ältere Cache-Versionen von hub-online.js
  // kannten kein mountPill, daher Funktions-Check + Fallback auf mount(elementID).
  if (window.HubOnline) {
    if (typeof window.HubOnline.mountPill === 'function') {
      window.HubOnline.mountPill('hubOnlinePill');
    } else if (typeof window.HubOnline.mount === 'function') {
      // Alter API-Stand: schreibt nur die Zahl in ein Element
      const host = document.getElementById('hubOnlinePill');
      if (host) {
        host.innerHTML = '<span class="dot"></span><span class="num">—</span>';
        host.classList.add('online-pill');
        window.HubOnline.mount(host.querySelector('.num'));
      }
    }
  }

  // ── Toast & Overlay ────────────────────────────────────────────────────
  function toast(msg, kind) {
    dom.toast.textContent = msg;
    dom.toast.className = 'casino-toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => dom.toast.classList.remove('show'), 2400);
  }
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

  // ── Karten-Render via cards.js (echte SVG-Karten wie bei Blackjack) ──
  // Engine-Format: 'As', 'Th', '2c', ... (Rank+Suit, 1 oder 2 Zeichen Rank).
  // cards.js-Format: { suit:'S'|'H'|'D'|'C', rank:'A'|'2'..'10'|'J'|'Q'|'K' }.
  function engineToCard(eng) {
    if (!eng || typeof eng !== 'string') return null;
    const suit = eng.slice(-1).toUpperCase();
    let rank = eng.slice(0, -1).toUpperCase();
    if (rank === 'T') rank = '10';
    return { suit, rank };
  }
  function mkCardEl(eng, faceUp) {
    if (!window.CasinoCards) return document.createElement('div');
    const card = engineToCard(eng);
    return window.CasinoCards.mountCard(card, { faceUp: faceUp !== false });
  }
  function mkCardBack() {
    if (!window.CasinoCards) return document.createElement('div');
    return window.CasinoCards.mountCard(null, { faceUp: false });
  }
  /**
   * mkCardAnimated – Karte wird zuerst face-down gemountet, sliding rein,
   * und nach (delay + 0.35s) per addClass('face-up') geflippt.
   * Vermeidet den Doppel-Flip-Bug (Karte wird sichtbar, dann nochmal animiert).
   */
  function mkCardAnimated(eng, delaySec) {
    if (!window.CasinoCards) return document.createElement('div');
    const card = engineToCard(eng);
    const el = window.CasinoCards.mountCard(card, { faceUp: false });
    el.classList.add('pk-card-dealt');
    el.style.setProperty('--d', (delaySec || 0) + 's');
    // Flip nach Slide-In: Slide ist 0.45s, wir flippen kurz davor (so dass
    // der Reveal nahtlos ans Slide-Ende anschließt)
    setTimeout(() => {
      window.CasinoCards.flipCard(el, true);
    }, ((delaySec || 0) * 1000) + 350);
    return el;
  }

  // ── Lobby-Logik ────────────────────────────────────────────────────────
  function setChosenType(type) {
    chosenType = type;
    dom.chooseLow.classList.toggle('active', type === 'low');
    dom.chooseHigh.classList.toggle('active', type === 'high');
  }
  // Event-Delegation auf der ganzen Lobby – fehlertolerant, fängt auch
  // dynamisch eingefügte Elemente. Anstatt einzelner addEventListener calls,
  // die fehlschlagen wenn nur einer der referenzierten DOMs null ist.
  if (dom.lobby) {
    dom.lobby.addEventListener('click', (e) => {
      const target = e.target;
      if (!target) return;
      // Tisch-Typ wählen
      const tableCard = target.closest('.pk-table-card');
      if (tableCard) {
        const type = tableCard.dataset.type;
        if (type === 'high') {
          const snap = Bank.snapshot();
          if (snap.balance < 10_000_000) {
            toast('Highroller benötigt 100.000 € Casino-Balance.', 'danger');
            return;
          }
        }
        setChosenType(type);
        return;
      }
    });
  }

  function getName() {
    const n = (dom.inputName.value || '').trim();
    if (n.length < 2) { toast('Name min. 2 Zeichen', 'danger'); dom.inputName.focus(); return null; }
    playerName = n.slice(0, 14);
    try { localStorage.setItem('pokerName', playerName); } catch (_) {}
    return playerName;
  }

  // Bot-Auswahl-Dialog (nur noch für Bots, da Buy-In = ganze Balance ist)
  function openBuyIn(action) {
    pendingCreate = action;
    if (action.mode === 'bots') {
      dom.buyinTitle.textContent = '🤖 Solo gegen Bots';
    } else if (action.mode === 'join') {
      dom.buyinTitle.textContent = `Tisch ${action.code} beitreten`;
    } else {
      dom.buyinTitle.textContent = action.type === 'high' ? 'Highroller-Tisch erstellen' : 'Niedrigtisch erstellen';
    }
    // Stack-Preview = aktuelle Casino-Balance
    const snap = Bank.snapshot();
    const stack = Math.max(0, snap.balance - snap.lockedBet);
    const stackEl = document.getElementById('buyinBalanceValue');
    if (stackEl) stackEl.textContent = Bank.fmtShort(stack);
    // Bot-Auswahl ein-/ausblenden
    const botsBlock = document.getElementById('buyinBots');
    if (botsBlock) botsBlock.style.display = action.mode === 'bots' ? '' : 'none';
    if (action.mode === 'bots' && !action.botCount) action.botCount = 3;
    highlightBotCount(action.botCount || 0);
    openOverlay('buyinOverlay');
  }

  function highlightBotCount(n) {
    document.querySelectorAll('#buyinBotsRow [data-bots]').forEach(b => {
      b.classList.toggle('casino-btn-gold', parseInt(b.dataset.bots, 10) === n);
      b.classList.toggle('casino-btn-ghost', parseInt(b.dataset.bots, 10) !== n);
    });
  }
  document.querySelectorAll('#buyinBotsRow [data-bots]').forEach(b => {
    b.addEventListener('click', () => {
      const n = parseInt(b.dataset.bots, 10);
      if (pendingCreate) pendingCreate.botCount = n;
      highlightBotCount(n);
    });
  });

  dom.buyinCancel.addEventListener('click', () => { pendingCreate = null; closeOverlay('buyinOverlay'); });
  dom.buyinConfirm.addEventListener('click', async () => {
    if (!pendingCreate) return;
    const name = getName(); if (!name) return;
    // Buy-In = komplette verfügbare Casino-Balance.
    const snap = Bank.snapshot();
    const cents = snap.balance - snap.lockedBet;
    // Minimum: mindestens 10 BB (200€ Niedrigtisch / 2000€ Highroller)
    const minRequired = (pendingCreate.type === 'high') ? 200000 : 20000; // 20BB
    if (cents < minRequired) {
      toast('Mindestens ' + Bank.fmtShort(minRequired) + ' Balance für diesen Tisch nötig', 'danger');
      return;
    }
    if (pendingCreate.type === 'high' && snap.balance < 10_000_000) {
      toast('Highroller benötigt 100.000 € Casino-Balance.', 'danger'); return;
    }

    dom.buyinConfirm.disabled = true;
    dom.buyinConfirm.textContent = '…';
    try {
      if (!Bank.lockBet(cents)) throw new Error('Lock fehlgeschlagen');
      myStackAtTable = cents;
      myLastSeenStack = cents;

      if (pendingCreate.mode === 'create') {
        const { roomId, code } = await Net.createRoom({
          type: pendingCreate.type,
          isPublic: pendingCreate.isPublic,
          playerId, playerName: name, buyinCents: cents,
        });
        await enterRoom(roomId, code);
      } else if (pendingCreate.mode === 'join') {
        const { roomId } = await Net.joinRoom({
          code: pendingCreate.code, playerId, playerName: name, buyinCents: cents,
        });
        await enterRoom(roomId, pendingCreate.code);
      } else if (pendingCreate.mode === 'bots') {
        enterBotRoom(name, cents, pendingCreate.type, pendingCreate.botCount || 3);
      }
      closeOverlay('buyinOverlay');
      pendingCreate = null;
    } catch (e) {
      console.error(e);
      // Buy-In zurück (Lock auflösen)
      Bank.unlockBet(cents);
      myStackAtTable = 0;
      toast('Fehler: ' + (e.message || e), 'danger');
    } finally {
      dom.buyinConfirm.disabled = false;
      dom.buyinConfirm.textContent = 'Bestätigen';
    }
  });

  // Aktionen-Buttons: Event-Delegation via id-Check auf dem schon
  // registrierten Lobby-Listener wäre möglich, aber direkte Bindings
  // sind hier sicher (Element existiert garantiert im neuen HTML).
  if (dom.btnCreate) dom.btnCreate.addEventListener('click', () => {
    if (!getName()) return;
    openBuyIn({ mode: 'create', type: chosenType, isPublic: false });
  });
  if (dom.btnPlayBots) dom.btnPlayBots.addEventListener('click', () => {
    if (!getName()) return;
    openBuyIn({ mode: 'bots', type: chosenType });
  });
  if (dom.btnJoinCode) dom.btnJoinCode.addEventListener('click', () => {
    const code = (dom.inputCode.value || '').trim().toUpperCase();
    if (code.length < 3) { toast('Code zu kurz', 'danger'); return; }
    promptJoin(code);
  });
  function promptJoin(code) {
    if (!getName()) return;
    openBuyIn({ mode: 'join', type: chosenType, code });
  }
  const sharedJoinCode = new URLSearchParams(location.search).get('join');
  if (sharedJoinCode && /^[A-Z0-9]{3,6}$/.test(sharedJoinCode.toUpperCase())) {
    dom.inputCode.value = sharedJoinCode.toUpperCase();
    // Online nur mit Account: ohne Konto erst Hinweis, nach Anmeldung weiter zum Beitritt.
    const goJoin = () => { if (playerName) promptJoin(dom.inputCode.value); else dom.inputName.focus(); };
    if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.run(goJoin); else goJoin();
  }

  let socialRoomSignature = '';
  function syncSocialPoker() {
    if (!room || room.local || !window.SpioniroSocial) { dom.inviteBtn.hidden = true; return; }
    const code = room.code || dom.infoCode.textContent.trim();
    const size = (room.state?.players || []).length;
    const signature = room.id + '|' + code + '|' + size;
    dom.inviteBtn.hidden = false;
    if (signature === socialRoomSignature) return;
    socialRoomSignature = signature;
    window.SpioniroSocial.setGameContext({ gameId: 'poker', lobbyId: room.id, matchId: room.id, joinUrl: window.SpioniroSocial.buildJoinUrl('poker', code), status: 'IN_LOBBY', lateJoin: true, capacity: room.max_seats || 6, size }).catch(() => {});
  }
  dom.inviteBtn.addEventListener('click', () => window.SpioniroSocial?.openLobbyInvite(dom.inviteBtn));

  // ── Bot-Lobby: lokaler Solo-Raum, kein Net ────────────────────────────
  function enterBotRoom(name, cents, tableType, botCount) {
    dom.inviteBtn.hidden = true;
    const small = (tableType === 'high') ? 5000 : 1000;
    const big   = (tableType === 'high') ? 10000 : 2000;
    const players = [{
      id: playerId, name, seat: 0, stack: cents,
      sittingOut: false, autoFolds: 0, lastSeen: Math.floor(Date.now()/1000),
    }];
    // Bots auf Sitze 1..botCount setzen, jeweils mit gleichem Buy-In
    for (let i = 1; i <= botCount; i++) {
      players.push(window.PokerBots.makeBot(i, cents, i - 1));
    }
    room = {
      id: 'local',
      local: true,
      code: 'BOTS',
      max_seats: 6,
      small_blind: small,
      big_blind: big,
      min_buyin: cents,
      version: 1,
      state: {
        phase: 'waiting',
        dealerIdx: 0,
        players,
        smallBlind: small,
        bigBlind: big,
        pot: 0,
        community: [],
        hands: {},
        lastWinner: null,
      },
    };
    dom.lobby.classList.add('casino-hidden');
    dom.table.classList.remove('casino-hidden');
    dom.infoCode.textContent = '🤖 SOLO';
    render();
    startHostLoop();   // Host-Tick wickelt auch Bot-Aktionen ab
  }

  // ── Tisch betreten ────────────────────────────────────────────────────
  async function enterRoom(roomId, code) {
    const initial = await Net.fetchRoom(roomId);
    if (!initial) throw new Error('Raum nicht gefunden');
    room = initial;
    room.code = code || room.code;
    // smallBlind/bigBlind in state injezieren (kommen sonst nur aus den Tabellen-Spalten)
    if (room.state && room.state.smallBlind == null) room.state.smallBlind = room.small_blind;
    if (room.state && room.state.bigBlind == null) room.state.bigBlind = room.big_blind;
    dom.lobby.classList.add('casino-hidden');
    dom.table.classList.remove('casino-hidden');
    dom.infoCode.textContent = code || initial.code;
    syncSocialPoker();

    // Realtime-Subscription
    if (unsubRoom) unsubRoom();
    unsubRoom = Net.subscribeRoom(roomId, onRoomUpdate);

    render();
    startHostLoop();

    // Wenn genug Spieler da: erste Hand starten (sofern wir Host sind)
    maybeStartHand();
  }

  function onRoomUpdate(newRow) {
    if (!newRow) {
      cleanupRoom();
      toast('Tisch geschlossen', 'danger');
      return;
    }
    if (room && newRow.version <= room.version) return;
    room = newRow;
    syncSocialPoker();
    if (room.state && room.state.smallBlind == null) room.state.smallBlind = room.small_blind;
    if (room.state && room.state.bigBlind == null) room.state.bigBlind = room.big_blind;
    render();
    maybeStartHand();
  }

  // ── Host-Loop: alle 1s prüft der Host den Tisch (Timer, Queue) ───────
  function startHostLoop() {
    clearInterval(hostLoopTimer);
    hostLoopTimer = setInterval(hostTick, 1000);
  }
  function stopHostLoop() {
    clearInterval(hostLoopTimer);
    hostLoopTimer = 0;
  }
  function isHost() {
    if (!room) return false;
    if (room.local) return true;        // Solo-Modus: ich bin immer Host
    const ps = room.state.players || [];
    return ps.length > 0 && ps[0].id === playerId;
  }

  // Bot-Aktion zwischen Frames: kleine Denkpause für Realismus
  let lastBotActionAt = 0;

  async function hostTick() {
    if (!isHost() || !room) return;
    const s = JSON.parse(JSON.stringify(room.state));
    // smallBlind/bigBlind aus dem room übernehmen (Engine braucht das im state)
    if (s.smallBlind == null) s.smallBlind = room.small_blind;
    if (s.bigBlind == null) s.bigBlind = room.big_blind;
    let changed = false;

    // 1. Pending Aktionen abarbeiten
    const queue = s.actionQueue || [];
    if (queue.length > 0) {
      for (const q of queue) {
        if (q.action && q.action.type === 'ready') {
          // Meta-Aktion: Spieler signalisiert "Bereit für nächste Runde"
          s.readyIds = s.readyIds || [];
          if (!s.readyIds.includes(q.playerId)) s.readyIds.push(q.playerId);
        } else {
          Engine.applyAction(s, q.playerId, q.action);
        }
      }
      s.actionQueue = [];
      changed = true;
    }

    // 1b. Wenn der aktuelle Spieler ein Bot ist → Bot agieren lassen.
    //     Mit kleiner Denkpause (1-2.5s) für realistisches Spielgefühl.
    if (['preflop','flop','turn','river'].includes(s.phase) && window.PokerBots) {
      const toAct = s.players.find(p => p.seat === s.toActSeat);
      if (toAct && toAct.isBot && toAct.inHand) {
        const now = Date.now();
        if (now - lastBotActionAt >= 1200 + Math.random() * 1300) {
          const action = window.PokerBots.decide(s, toAct, Engine);
          Engine.applyAction(s, toAct.id, action);
          lastBotActionAt = now;
          changed = true;
        }
      }
    }

    // 2. Auto-Fold-Timer prüfen (nur für ECHTE Spieler im ONLINE-Modus).
    //    Im Bot-Solo: nie auto-folden, der Spieler will in Ruhe denken.
    if (!room.local
        && ['preflop','flop','turn','river'].includes(s.phase)
        && s.turnStartedAt) {
      const toAct = s.players.find(p => p.seat === s.toActSeat);
      if (toAct && !toAct.isBot) {
        const now = Math.floor(Date.now() / 1000);
        if (now - s.turnStartedAt >= 20) {
          Engine.autoFoldCurrent(s);
          changed = true;
        }
      }
    }

    // 3. Hand zu Ende → warten bis alle echten Spieler "Bereit" geklickt haben
    //    (oder Timeout 30s als Notfall, damit ein abwesender Spieler die
    //     Runde nicht ewig blockiert).
    if (s.phase === 'hand_end') {
      if (!s._handEndAt) {
        s._handEndAt = Math.floor(Date.now() / 1000);
        s.readyIds = [];
        changed = true;
      } else {
        const elapsed = Math.floor(Date.now() / 1000) - s._handEndAt;
        const realPlayers = s.players.filter(p => !p.isBot && p.stack > 0);
        const ready = new Set(s.readyIds || []);
        const allReady = realPlayers.every(p => ready.has(p.id));
        const timeout = elapsed >= 30;
        const aloneOrSolo = realPlayers.length <= 0;
        if (allReady || timeout || aloneOrSolo) {
          const toKick = Engine.sweepInactives(s, 2).filter(id => {
            const p = s.players.find(x => x.id === id);
            return p && !p.isBot;
          });
          if (toKick.length > 0) {
            s.players = s.players.filter(p => !toKick.includes(p.id));
          }
          if (s.players.filter(p => p.stack > 0).length >= 2) {
            delete s._handEndAt;
            s.readyIds = [];
            Engine.startHand(s, {});
            changed = true;
          } else {
            s.phase = 'waiting';
            delete s._handEndAt;
            s.readyIds = [];
            changed = true;
          }
        }
      }
    }

    // 4. Waiting → genug Spieler → Hand starten
    if (s.phase === 'waiting' && s.players.filter(p => !p.sittingOut && p.stack > 0).length >= 2) {
      Engine.startHand(s, {});
      changed = true;
    }

    if (!changed) return;

    if (room.local) {
      // Lokaler Bot-Raum: direkt setzen, kein Net
      room.state = s;
      room.version += 1;
      render();
    } else {
      try {
        const v = await Net.pushState(room.id, playerId, room.version, s);
        room = { ...room, state: s, version: v };
        render();
      } catch (e) {
        if (!/version mismatch/.test(e.message || '')) console.warn('[host] push fail', e);
      }
    }
  }

  function maybeStartHand() {
    // Wird durch hostTick getrieben – hier nur ein Sofort-Trigger wenn 2.
    // Spieler joint und Host nicht in Hand ist.
    if (!isHost()) return;
    if (!room) return;
    if (room.state.phase === 'waiting' &&
        room.state.players.filter(p => !p.sittingOut && p.stack > 0).length >= 2) {
      hostTick();
    }
  }

  // ── Lokale Aktion senden ──────────────────────────────────────────────
  async function sendAction(action) {
    if (!room) return;
    try {
      if (room.local) {
        // Bot-Modus: nur lokal mutieren, kein Net
        const s = JSON.parse(JSON.stringify(room.state));
        if (s.smallBlind == null) s.smallBlind = room.small_blind;
        if (s.bigBlind == null) s.bigBlind = room.big_blind;
        if (action && action.type === 'ready') {
          s.readyIds = s.readyIds || [];
          if (!s.readyIds.includes(playerId)) s.readyIds.push(playerId);
        } else {
          Engine.applyAction(s, playerId, action);
        }
        room.state = s;
        room.version += 1;
        render();
      } else if (isHost()) {
        const s = JSON.parse(JSON.stringify(room.state));
        if (action && action.type === 'ready') {
          s.readyIds = s.readyIds || [];
          if (!s.readyIds.includes(playerId)) s.readyIds.push(playerId);
        } else {
          Engine.applyAction(s, playerId, action);
        }
        const v = await Net.pushState(room.id, playerId, room.version, s);
        room = { ...room, state: s, version: v };
        render();
      } else {
        await Net.playerAction(room.id, playerId, action);
      }
    } catch (e) {
      console.warn('[action]', e);
      toast(e.message || String(e), 'danger');
    }
  }

  // ── Tisch verlassen ───────────────────────────────────────────────────
  async function leaveRoom() {
    if (!room) { backToLobby(); return; }
    const me = (room.state.players || []).find(p => p.id === playerId);
    const currentStack = me ? me.stack : 0;
    Bank.settle(myStackAtTable, currentStack);
    myStackAtTable = 0;
    if (!room.local) {
      try { await Net.leaveRoom(room.id, playerId); } catch (_) {}
    }
    cleanupRoom();
  }

  // ── Bestätigungsdialog beim Verlassen ────────────────────────────────
  function confirmLeave() {
    if (!room) { backToLobby(); return; }
    const me = (room.state.players || []).find(p => p.id === playerId);
    const stack = me ? me.stack : myStackAtTable;
    const preview = document.getElementById('leaveStackPreview');
    if (preview) preview.textContent = Bank.fmtShort(stack);
    openOverlay('leaveConfirmOverlay');
  }
  if (dom.btnLeave) dom.btnLeave.addEventListener('click', confirmLeave);
  const lc = document.getElementById('leaveConfirm');
  const lcc = document.getElementById('leaveCancel');
  if (lc)  lc.addEventListener('click', () => { closeOverlay('leaveConfirmOverlay'); leaveRoom(); });
  if (lcc) lcc.addEventListener('click', () => closeOverlay('leaveConfirmOverlay'));

  // Top-Back-Button: in der Lobby normales Verhalten (Link zum Casino),
  // im Tisch aber confirm + leaveRoom + dann erst navigieren.
  const backBtn = document.getElementById('pkBackBtn');
  if (backBtn) {
    backBtn.addEventListener('click', (e) => {
      if (!room) return;        // keine Lobby aktiv → normalen Link folgen
      e.preventDefault();
      const me = (room.state.players || []).find(p => p.id === playerId);
      const stack = me ? me.stack : myStackAtTable;
      const preview = document.getElementById('leaveStackPreview');
      if (preview) preview.textContent = Bank.fmtShort(stack);
      // Confirm-Dialog mit Auto-Navigation nach OK
      _afterLeaveNavTo = backBtn.getAttribute('href') || '../';
      openOverlay('leaveConfirmOverlay');
    });
  }
  // Wenn Confirm den Tisch verlässt: ggf. zur ursprünglichen Ziel-URL navigieren
  let _afterLeaveNavTo = null;
  if (lc) {
    lc.addEventListener('click', () => {
      if (_afterLeaveNavTo) {
        const url = _afterLeaveNavTo;
        _afterLeaveNavTo = null;
        // leaveRoom läuft schon (oberer Handler), wir geben ihm einen Moment
        setTimeout(() => { window.location.href = url; }, 250);
      }
    });
  }
  if (lcc) lcc.addEventListener('click', () => { _afterLeaveNavTo = null; });

  function cleanupRoom() {
    if (unsubRoom) { unsubRoom(); unsubRoom = null; }
    stopHostLoop();
    room = null;
    socialRoomSignature = '';
    dom.inviteBtn.hidden = true;
    window.SpioniroSocial?.clearGameContext({ finished: true }).catch(() => {});
    backToLobby();
  }
  function backToLobby() {
    dom.table.classList.add('casino-hidden');
    dom.lobby.classList.remove('casino-hidden');
  }

  // beforeunload: best-effort leave
  window.addEventListener('beforeunload', () => {
    if (room) {
      const me = (room.state.players || []).find(p => p.id === playerId);
      const currentStack = me ? me.stack : 0;
      Bank.settle(myStackAtTable, currentStack);
      if (!room.local) {
        try { Net.leaveRoom(room.id, playerId); } catch (_) {}
      }
    }
  });

  // ── AFK-Auto-Close: 60s ohne Aktion oder Tab unsichtbar → Verlassen ──
  const AFK_TIMEOUT_MS = 60_000;
  let lastActivityAt = Date.now();
  function markActivity() { lastActivityAt = Date.now(); }
  ['click','keydown','touchstart','pointerdown'].forEach(ev =>
    document.addEventListener(ev, markActivity, { passive: true }));

  setInterval(() => {
    if (!room) return;
    const now = Date.now();
    // Tab unsichtbar zählt als AFK – starten den Timer wenn man weg ist.
    // visibilityState 'visible' = OK, 'hidden' = wird nach 60s gekickt
    let afkTime = now - lastActivityAt;
    if (document.visibilityState === 'hidden') {
      afkTime = Math.max(afkTime, now - lastActivityAt);
    }
    if (afkTime >= AFK_TIMEOUT_MS) {
      console.info('[Poker] AFK detected → leaving room');
      // Stille Verlassen (kein Confirm – User ist eh weg)
      leaveRoom();
      toast('Wegen Inaktivität (60s) vom Tisch entfernt', 'danger');
    }
  }, 5000);

  // ── Render ─────────────────────────────────────────────────────────────
  let _lastPhase = null;
  let _lastSeenActionTs = null;

  // Hilfsfunktion: Mittelpunkt eines Elements relativ zum Fly-Layer
  function centerInLayer(el, layer) {
    if (!el || !layer) return null;
    const r = el.getBoundingClientRect();
    const l = layer.getBoundingClientRect();
    return { x: r.left - l.left + r.width / 2, y: r.top - l.top + r.height / 2 };
  }

  // Chips von Spieler-Sitz zum Pot fliegen lassen (bei Bet/Call/Raise/Allin)
  function animateChipFlight(actorPlayerId) {
    if (!actorPlayerId) return;
    const layer = document.getElementById('pkFlyLayer'); if (!layer) return;
    const seatEl = dom.seats && dom.seats.querySelector('.pk-seat[data-seat="' + (
      (room.state.players.find(x => x.id === actorPlayerId) || {}).seat
    ) + '"]');
    const potEl = document.querySelector('.pk-pot-center');
    if (!seatEl || !potEl) return;
    const from = centerInLayer(seatEl, layer);
    const to = centerInLayer(potEl, layer);
    if (!from || !to) return;
    // 3 Chips mit kleinem Stagger
    for (let i = 0; i < 3; i++) {
      const chip = document.createElement('div');
      chip.className = 'pk-fly-chip';
      chip.style.left = (from.x - 11) + 'px';
      chip.style.top  = (from.y - 11) + 'px';
      chip.style.setProperty('--dx', (to.x - from.x) + 'px');
      chip.style.setProperty('--dy', (to.y - from.y) + 'px');
      chip.style.animationDelay = (i * 0.08) + 's';
      layer.appendChild(chip);
      setTimeout(() => { try { chip.remove(); } catch (_) {} }, 1100 + i * 80);
    }
  }

  // Chips vom Pot zum Gewinner-Sitz fliegen lassen (am Hand-Ende)
  function animateChipsToWinner(winnerPlayerId) {
    if (!winnerPlayerId) return;
    const layer = document.getElementById('pkFlyLayer'); if (!layer) return;
    const winner = (room.state.players || []).find(p => p.id === winnerPlayerId);
    if (!winner) return;
    const seatEl = dom.seats && dom.seats.querySelector('.pk-seat[data-seat="' + winner.seat + '"]');
    const potEl = document.querySelector('.pk-pot-center');
    if (!seatEl || !potEl) return;
    const from = centerInLayer(potEl, layer);
    const to = centerInLayer(seatEl, layer);
    if (!from || !to) return;
    // 8 Chips mit Stagger – größerer "Schwarm"
    for (let i = 0; i < 8; i++) {
      const chip = document.createElement('div');
      chip.className = 'pk-fly-chip win';
      // leichte Streuung im Start damit es nach "Stapel" aussieht
      const sx = (Math.random() - 0.5) * 12;
      const sy = (Math.random() - 0.5) * 12;
      chip.style.left = (from.x - 14 + sx) + 'px';
      chip.style.top  = (from.y - 14 + sy) + 'px';
      chip.style.setProperty('--dx', (to.x - from.x) + 'px');
      chip.style.setProperty('--dy', (to.y - from.y) + 'px');
      chip.style.animationDelay = (i * 0.05) + 's';
      layer.appendChild(chip);
      setTimeout(() => { try { chip.remove(); } catch (_) {} }, 1300 + i * 50);
    }
  }

  function render() {
    if (!room) return;
    const s = room.state;
    dom.infoCode.textContent = room.code;
    dom.infoPot.textContent = Bank.fmtShort(s.pot || 0);
    dom.infoPhase.textContent = phaseLabel(s.phase);

    // Pot-Win-Glow am Hand-Ende + Chip-Animation Pot → Gewinner
    const pot = document.querySelector('.pk-pot-center');
    if (pot) {
      if (s.phase === 'hand_end' && _lastPhase !== 'hand_end') {
        pot.classList.add('winning');
        setTimeout(() => pot.classList.remove('winning'), 2500);
        // Chips zum Gewinner schicken (mit kurzer Verzögerung damit man
        // erst die Karten/Result sieht)
        if (s.lastWinner) {
          const winnerId = s.lastWinner.playerId
                        || (s.lastWinner.multi && s.lastWinner.multi[0] && s.lastWinner.multi[0].playerId);
          if (winnerId) setTimeout(() => animateChipsToWinner(winnerId), 350);
        }
      }
    }
    _lastPhase = s.phase;

    // Chip-Flying bei Bet/Call/Raise
    if (s.lastAction && _lastSeenActionTs !== s.lastActionTs) {
      _lastSeenActionTs = s.lastActionTs;
      if (['call','bet','raise','allin'].includes(s.lastAction.type)) {
        animateChipFlight(s.lastAction.playerId);
      }
    }

    // Stack-Diff zur Bank syncen, damit HUD live aktualisiert wird
    const me = (s.players || []).find(p => p.id === playerId);
    if (me) {
      const diff = me.stack - myLastSeenStack;
      if (diff !== 0) {
        // Wir wollen die Bank-Balance nicht hier ändern – das passiert
        // erst beim leaveRoom. Aber HUD zeigt nur snapshot.balance.
        // Den "im Spiel"-Wert zeige ich daher zusätzlich am Sitz.
        myLastSeenStack = me.stack;
      }
    }

    // Community
    renderCommunity(s.community || []);
    // Seats
    renderSeats(s);
    // My hand
    renderMyHand(me);
    // Actions
    renderActions(s, me);
    // Msg
    renderMsg(s);
    // Timer
    renderTimer(s, me);
  }

  function phaseLabel(p) {
    return ({ waiting:'Warten', preflop:'Preflop', flop:'Flop', turn:'Turn', river:'River',
              showdown:'Showdown', hand_end:'Hand zu Ende' })[p] || p;
  }

  let _lastCommunityLen = 0;
  function renderCommunity(community) {
    const newLen = community.length;
    const animateFrom = newLen > _lastCommunityLen ? _lastCommunityLen : -1;
    dom.community.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      if (community[i]) {
        // Karten an Index < animateFrom sind ALT – direkt face-up
        // Karten an Index >= animateFrom sind NEU – animiert
        const el = (animateFrom >= 0 && i >= animateFrom)
          ? mkCardAnimated(community[i], (i - animateFrom) * 0.15)
          : mkCardEl(community[i], true);
        dom.community.appendChild(el);
      } else {
        const slot = document.createElement('div');
        slot.className = 'card-slot';
        dom.community.appendChild(slot);
      }
    }
    _lastCommunityLen = newLen;
  }

  // Tracker damit Karten an Sitzen nur einmal pro Hand animiert werden
  let _animatedHandSeed = null;
  function renderSeats(s) {
    const players = s.players || [];
    const maxSeats = room.max_seats || 6;
    const animateThisRender = (s.deckSeed && s.deckSeed !== _animatedHandSeed && s.phase === 'preflop');
    if (animateThisRender) _animatedHandSeed = s.deckSeed;
    dom.seats.innerHTML = '';

    // ── Dynamische Kreis-Verteilung ─────────────────────────────────────
    // Nur anwesende Spieler werden gerendert. Eigener Sitz immer "unten Mitte"
    // (Winkel 90°), andere im Uhrzeigersinn gleichmäßig auf dem Kreis verteilt.
    // Bei 2 Spielern: ich unten, Gegner oben. Bei 6: alle 60° auseinander.
    const present = players.slice().sort((a, b) => a.seat - b.seat);
    const me = present.find(p => p.id === playerId);
    const meSeatNum = me ? me.seat : 0;
    // Ordnung: ab mir im Uhrzeigersinn (also nächst-höhere seats)
    function uiIdx(realSeat) {
      return (realSeat - meSeatNum + maxSeats) % maxSeats;
    }
    // Sortiert nach uiIdx → [me, next, next, ...]
    const ordered = present.slice().sort((a, b) => uiIdx(a.seat) - uiIdx(b.seat));
    const N = ordered.length;

    // Winkel pro UI-Position: position 0 (ich) bei 90° (unten),
    // weitere im Uhrzeigersinn (in Math = -Winkel-Schritt, weil CSS-Y nach unten geht).
    // Wir gehen aber "von unten" → "links" → "oben" → "rechts" zurück nach unten.
    // Konkret: angle_i = 90° + i * (360°/N), modulo 360°.
    function angleFor(uiPosIdx) {
      // Winkel in Grad: 90° = unten in CSS (sin(90°)=1 → y nach unten)
      return 90 + (uiPosIdx * 360 / N);
    }

    for (let i = 0; i < N; i++) {
      const p = ordered[i];
      const el = document.createElement('div');
      el.className = 'pk-seat';
      el.dataset.seat = String(p.seat);
      if (p.id === playerId) el.classList.add('me');
      if (p.inHand === false && ['preflop','flop','turn','river'].includes(s.phase)) {
        el.classList.add('folded');
      }
      const isToAct = s.toActSeat === p.seat && ['preflop','flop','turn','river'].includes(s.phase);
      if (isToAct) el.classList.add('toact');

      // Position auf Kreis. Radius leicht > 50% damit Sitze gerade am Rand
      // sitzen (Sitz-Mitte liegt auf der Felt-Kante).
      const ang = angleFor(i) * Math.PI / 180;
      const radius = 50;  // 50% = Felt-Rand
      const xPct = 50 + radius * Math.cos(ang);
      const yPct = 50 + radius * Math.sin(ang);
      el.style.left = xPct + '%';
      el.style.top = yPct + '%';
      // Position-Tag: Dealer
      let posTag = '';
      const dIdx = s.dealerIdx;
      if (p.seat === dIdx) posTag = '<span class="pos btn">D</span>';
      // SB/BB nur in laufender Hand sinnvoll – wir tag'en aber generell die Positionen.
      // Letzte Action des Spielers
      let actTag = '';
      if (s.lastAction && s.lastAction.playerId === p.id) {
        const lbl = ({ fold:'FOLD', check:'CHECK', call:'CALL', bet:'BET', raise:'RAISE', allin:'ALL-IN' })[s.lastAction.type] || s.lastAction.type.toUpperCase();
        actTag = `<div class="pk-seat-action-tag show ${s.lastAction.type === 'fold' ? 'fold' : ''}">${lbl}</div>`;
      }
      // Hole-Cards: nur sich selbst sichtbar (face-up), andere face-down,
      // beim Showdown alle face-up.
      const showFaceUp = (p.id === playerId) || (s.phase === 'hand_end' && p.inHand);
      const cards = (p.holeCards || []);
      const handLabel = (s.hands && s.hands[p.id] && s.phase === 'hand_end') ? `<div style="font-size:10px;color:#5cf490;">${s.hands[p.id].name}</div>` : '';
      el.innerHTML = `
        ${actTag}
        <div class="pk-seat-head">${posTag}<span>${escapeHtml(p.name)}</span></div>
        <div class="pk-seat-stack">${Bank.fmtShort(p.stack)}</div>
        ${p.putInRound > 0 ? `<div class="pk-seat-bet">Bet ${Bank.fmtShort(p.putInRound)}</div>` : ''}
        ${handLabel}
        <div class="pk-seat-cards"></div>
      `;
      const cardsHost = el.querySelector('.pk-seat-cards');
      cards.forEach((c, ci) => {
        let cardEl;
        if (animateThisRender) {
          if (showFaceUp) {
            cardEl = mkCardAnimated(c, i * 0.10 + ci * 0.18);
          } else {
            cardEl = mkCardBack();
            cardEl.classList.add('pk-card-dealt');
            cardEl.style.setProperty('--d', (i * 0.10 + ci * 0.18) + 's');
          }
        } else {
          cardEl = showFaceUp ? mkCardEl(c, true) : mkCardBack();
        }
        cardsHost.appendChild(cardEl);
      });
      // Winner-Highlight am Hand-Ende
      if (s.phase === 'hand_end' && s.lastWinner) {
        const winnerId = s.lastWinner.playerId
                       || (s.lastWinner.multi && s.lastWinner.multi[0] && s.lastWinner.multi[0].playerId);
        if (p.id === winnerId) el.classList.add('winner');
      }
      dom.seats.appendChild(el);
    }
  }

  let _lastMyHandLen = 0;
  function renderMyHand(me) {
    const cur = (me && me.holeCards) ? me.holeCards.length : 0;
    const shouldAnimate = cur > 0 && _lastMyHandLen === 0;
    dom.myHand.innerHTML = '';
    if (!me || !me.holeCards || me.holeCards.length === 0) {
      const placeholder = document.createElement('div');
      placeholder.className = 'pk-myhand-empty';
      placeholder.textContent = room.state.players.length < 2 ? 'Warte auf weitere Spieler…' : '';
      dom.myHand.appendChild(placeholder);
      _lastMyHandLen = 0;
      return;
    }
    me.holeCards.forEach((c, i) => {
      const el = shouldAnimate
        ? mkCardAnimated(c, i * 0.18 + 0.3)     // nach den anderen
        : mkCardEl(c, true);
      dom.myHand.appendChild(el);
    });
    _lastMyHandLen = cur;
  }

  function renderActions(s, me) {
    dom.actions.innerHTML = '';
    if (!me) return;

    // Hand zu Ende: "Bereit für nächste Runde"-Button
    if (s.phase === 'hand_end') {
      const isReady = (s.readyIds || []).includes(me.id);
      const realPlayers = s.players.filter(p => !p.isBot && p.stack > 0);
      const readyCount  = (s.readyIds || []).filter(id => realPlayers.some(p => p.id === id)).length;
      const totalCount  = realPlayers.length;
      if (isReady) {
        const wait = document.createElement('div');
        wait.style.cssText = 'flex:1;text-align:center;padding:14px;color:#5cf490;font-weight:700;font-family:"Syne",sans-serif;';
        wait.textContent = `✓ Bereit (${readyCount}/${totalCount})`;
        dom.actions.appendChild(wait);
      } else {
        const b = btn('raise', `Bereit für nächste Runde (${readyCount}/${totalCount})`, () => sendAction({ type: 'ready' }));
        dom.actions.appendChild(b);
      }
      return;
    }

    if (!me.inHand) return;
    if (!['preflop','flop','turn','river'].includes(s.phase)) { _pendingBetCents = null; return; }
    if (s.toActSeat !== me.seat) { _pendingBetCents = null; return; }

    const callAmount = Math.max(0, (s.currentBet || 0) - (me.putInRound || 0));
    const canCheck = callAmount === 0;
    const canCall = callAmount > 0 && me.stack > 0;
    const minRaiseTarget = (s.currentBet || 0) + (s.minRaise || (s.bigBlind || 200));
    const maxRaiseTarget = me.putInRound + me.stack;
    const canRaise = me.stack > callAmount;

    // Fold
    const bFold = btn('fold', 'Fold', () => sendAction({ type: 'fold' }));
    dom.actions.appendChild(bFold);
    // Check / Call
    if (canCheck) {
      dom.actions.appendChild(btn('check', 'Check', () => sendAction({ type: 'check' })));
    } else if (canCall) {
      dom.actions.appendChild(btn('call', 'Call ' + Bank.fmtShort(callAmount), () => sendAction({ type: 'call' })));
    }
    // Raise/Bet mit Chips (klick zum Stapeln) statt Slider
    if (canRaise) {
      const minTarget = Math.min(minRaiseTarget, maxRaiseTarget);
      const maxTarget = maxRaiseTarget;
      // _pendingBetCents = wieviel zusätzlich zur Call-Pflicht wir reinpacken
      // (visualisiert die Chip-Stapelhöhe). Initial = minRaise - currentBet
      if (_pendingBetCents == null) _pendingBetCents = minTarget;
      // Klammern auf [min, max] – falls Spieler einen Chip mehr stapelt als möglich
      if (_pendingBetCents < minTarget) _pendingBetCents = minTarget;
      if (_pendingBetCents > maxTarget) _pendingBetCents = maxTarget;

      const wrap = document.createElement('div');
      wrap.className = 'pk-chip-bet';
      wrap.innerHTML = `
        <div class="pk-chip-bet-display">
          <span class="lbl">Du setzt</span>
          <span class="val" id="pkBetVal">${Bank.fmtShort(_pendingBetCents)}</span>
        </div>
        <div class="pk-chip-row" id="pkChipRow"></div>
        <div class="pk-chip-actions">
          <button class="pk-chip-clear" id="pkBetClear">Zurück</button>
          <button class="pk-chip-preset" data-q="pot">Pot</button>
          <button class="pk-chip-preset" data-q="max">Max</button>
        </div>
      `;
      const valEl = wrap.querySelector('#pkBetVal');
      const chipRow = wrap.querySelector('#pkChipRow');

      // Chips: relevante Denominationen je nach BB skalieren. Nutzt CasinoChips
      // (gleiche Optik wie Blackjack/Roulette). EUR-Werte korrespondieren mit
      // CasinoChips.DENOMS: [25, 100, 500, 1000, 5000, 10000, 50000] EUR.
      const bb = s.bigBlind || 200;
      const denomsCents = bb >= 5000
        ? [10000, 50000, 100000, 500000, 1000000, 5000000]   // Highroller: 100/500/1k/5k/10k/50k €
        : [2500, 10000, 50000, 100000, 500000, 1000000];     // Niedrig: 25/100/500/1k/5k/10k €
      denomsCents.forEach(c => {
        const eur = Math.floor(c / 100);
        // chips.js DENOMS sind in EUR, wir suchen das passende Objekt
        const denom = window.CasinoChips
          ? (window.CasinoChips.DENOMS
              ? window.CasinoChips.DENOMS.find(d => d.v === eur)
              : null)
          : null;
        const btnWrap = document.createElement('button');
        btnWrap.className = 'pk-chip-btn';
        btnWrap.setAttribute('aria-label', formatChipLabel(eur));
        if (denom && window.CasinoChips.mountChip) {
          btnWrap.appendChild(window.CasinoChips.mountChip(denom));
        } else {
          // Fallback wenn chips.js nicht da: einfacher Kreis
          btnWrap.textContent = formatChipLabel(eur);
          btnWrap.style.cssText = 'width:50px;height:50px;border-radius:50%;background:#f0c860;color:#000;font-weight:800;';
        }
        btnWrap.addEventListener('click', () => {
          _pendingBetCents = Math.min(maxTarget, _pendingBetCents + c);
          valEl.textContent = Bank.fmtShort(_pendingBetCents);
        });
        chipRow.appendChild(btnWrap);
      });

      wrap.querySelector('#pkBetClear').addEventListener('click', () => {
        _pendingBetCents = minTarget;
        valEl.textContent = Bank.fmtShort(_pendingBetCents);
      });
      wrap.querySelectorAll('.pk-chip-preset').forEach(p => p.addEventListener('click', () => {
        if (p.dataset.q === 'pot') _pendingBetCents = Math.min(maxTarget, Math.max(minTarget, (s.pot || 0) + s.currentBet));
        else if (p.dataset.q === 'max') _pendingBetCents = maxTarget;
        valEl.textContent = Bank.fmtShort(_pendingBetCents);
      }));

      const raiseBtn = btn('raise', s.currentBet > 0 ? 'Raise' : 'Bet', () => {
        sendAction({ type: s.currentBet > 0 ? 'raise' : 'bet', amount: _pendingBetCents });
        _pendingBetCents = null;     // Reset für nächste Runde
      });
      dom.actions.appendChild(raiseBtn);
      dom.actions.appendChild(btn('allin', 'All-In', () => {
        sendAction({ type: 'allin' });
        _pendingBetCents = null;
      }));
      dom.actions.appendChild(wrap);
    } else if (canCall) {
      dom.actions.appendChild(btn('allin', 'All-In', () => sendAction({ type: 'allin' })));
    }
  }

  // _pendingBetCents bleibt über Re-Renders erhalten (Spieler stapelt Chips
  // schrittweise). Reset wenn der Spieler nicht mehr am Zug ist.
  let _pendingBetCents = null;

  function formatChipLabel(eur) {
    if (eur >= 1000) return (eur / 1000) + 'K';
    return String(eur);
  }

  function btn(cls, label, onClick) {
    const b = document.createElement('button');
    b.className = 'pk-action ' + cls;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  function renderMsg(s) {
    dom.msg.className = 'pk-msg';
    if (s.phase === 'waiting') {
      dom.msg.textContent = `Warte auf Spieler… (${s.players.length}/2 min)`;
      return;
    }
    if (s.phase === 'hand_end') {
      if (s.lastWinner) {
        if (s.lastWinner.multi) {
          const names = s.lastWinner.multi.map(w => `${w.name} (${Bank.fmtShort(w.amount)})`).join(', ');
          dom.msg.textContent = 'Split: ' + names;
        } else {
          const isMe = s.lastWinner.playerId === playerId;
          dom.msg.className = 'pk-msg ' + (isMe ? 'win' : 'lose');
          dom.msg.textContent = `${s.lastWinner.name} gewinnt ${Bank.fmtShort(s.lastWinner.amount)}${s.lastWinner.hand ? ' mit ' + s.lastWinner.hand : ''}`;
        }
      }
      return;
    }
    dom.msg.textContent = '';
  }

  function renderTimer(s, me) {
    if (dom.timer) dom.timer.classList.add('hidden');
    document.querySelectorAll('.pk-seat-timer').forEach(el => el.remove());
    // Im Bot-Modus: kein Timer (kein Auto-Fold-Druck, du spielst alleine)
    if (room && room.local) return;
    if (!['preflop','flop','turn','river'].includes(s.phase)) return;
    const seatEl = dom.seats && dom.seats.querySelector('.pk-seat[data-seat="' + s.toActSeat + '"]');
    if (!seatEl) return;
    const elapsed = Math.floor(Date.now() / 1000) - (s.turnStartedAt || 0);
    const remaining = Math.max(0, 20 - elapsed);
    const badge = document.createElement('div');
    badge.className = 'pk-seat-timer' + (remaining <= 5 ? ' danger' : remaining <= 10 ? ' warn' : '');
    badge.textContent = String(remaining);
    seatEl.appendChild(badge);
  }
  // Timer-Tick lokal (sonst friert die Zahl ein)
  setInterval(() => { if (room) renderTimer(room.state, (room.state.players || []).find(p => p.id === playerId)); }, 1000);

  function escapeHtml(s) {
    return String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ── Info & Settings ────────────────────────────────────────────────────
  function bindClick(id, fn) {
    const el = $(id);
    if (el) el.addEventListener('click', fn);
  }
  bindClick('btnInfo',      () => openOverlay('infoOverlay'));
  bindClick('infoClose',    () => closeOverlay('infoOverlay'));
  bindClick('btnSettings',  () => openOverlay('settingsOverlay'));
  bindClick('settingsClose',() => closeOverlay('settingsOverlay'));
  bindClick('bustRestart',  () => { Bank.softReset(); closeOverlay('bustOverlay'); refreshHud(); });

  // Theme (analog zu anderen Casino-Spielen)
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

  // ── Boot ──────────────────────────────────────────────────────────────
  setChosenType('low');
})();
