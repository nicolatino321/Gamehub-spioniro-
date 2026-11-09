/**
 * game.js – Schiffe versenken (v2).
 *
 * Einheitliches Online/Offline-Muster (siehe PROJEKT_DOKUMENTATION.md):
 *   Menü (Online | Lokal) → [online] Warteraum → placing → playing → won.
 *
 * Online: sicheres Modell. Die Schiffe liegen serverseitig in der gesperrten
 * Spalte `secret`; Treffer werden per RPC `battleships_fire` ausgewertet. Der
 * Client kennt die gegnerischen Schiffe NICHT (erst am Spielende via state.reveal).
 *
 * State (öffentlich):
 *   { phase:'lobby'|'placing'|'playing'|'won', turnIdx, winner, lastShot,
 *     players:[{id,name,ready,shots:[{r,c,hit}],sunk,lastSeen}], reveal? }
 *
 * Lokal: gegen einfachen Bot, komplett clientseitig (nutzt BattleEngine.fire).
 */
(function () {
  'use strict';

  const E = window.BattleEngine;
  const N = window.BattleNet;

  window.addEventListener('error', e => { console.error('[Battle]', e.message); });

  if (!E) {
    document.body.innerHTML = '<div style="padding:40px;text-align:center;color:#fff;background:#a00;">Fehler: engine nicht geladen</div>';
    return;
  }

  const $ = id => document.getElementById(id);
  const dom = {
    lobby: $('lobby'),
    onlineBox: $('onlineBox'),
    btnCreate: $('btnCreate'), btnJoin: $('btnJoin'), inputCode: $('inputCode'), btnBot: $('btnBot'),

    screenWait: $('screenWait'), waitCode: $('waitCode'),
    waitPlayers: $('waitPlayers'), waitMsg: $('waitMsg'),
    btnGoPlace: $('btnGoPlace'),

    screenPlace: $('screenPlace'), roomCode: $('roomCode'), placeStatus: $('placeStatus'),
    shipPool: $('shipPool'), placeBoard: $('placeBoard'),
    btnRandom: $('btnRandom'), btnClear: $('btnClearShips'), btnReady: $('btnReady'),

    screenGame: $('screenGame'), gameCode: $('gameCode'), opponentInfo: $('opponentInfo'),
    bigBoard: $('bigBoard'), miniBoard: $('miniBoard'), bigTitle: $('bigTitle'), miniTitle: $('miniTitle'),
    bigWrap: $('bigWrap'), miniWrap: document.querySelector('.bs-mini'), burst: $('burst'),
    myLeft: $('myLeft'), enemyLeft: $('enemyLeft'), enemyBadge: $('enemyBadge'),
    gameStatus: $('gameStatus'), lastAction: $('lastAction'),

    endOverlay: $('endOverlay'), endTitle: $('endTitle'), endText: $('endText'),
    endLeave: $('endLeave'), endRematch: $('endRematch'),
    settingsOverlay: $('settingsOverlay'), settingsClose: $('settingsClose'), btnSettings: $('btnSettings'),
    toast: $('toast'),
  };

  // ── State ───────────────────────────────────────────────────────────
  let mode = null;                 // 'online' | 'local'
  let playerId = ensurePlayerId();
  let playerName = nameFromAccount();
  let room = null;                 // online: { id, code, state, version }
  let unsubRoom = null;
  let hbTimer = null;
  let placement = { ships: [], activeIdx: 0, orient: 'h' };
  let localPlacingActive = false;  // online: Spieler ist (in Phase 'lobby') im Platzier-Bildschirm

  // Lokaler Modus
  let local = null;                // { myShips, botShips, myShots:[], botShots:[], turn:'me'|'bot', over:false }

  function ensurePlayerId() {
    let id;
    try { id = localStorage.getItem('battlePlayerId'); } catch (_) {}
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem('battlePlayerId', id); } catch (_) {}
    }
    return id;
  }
  function nameFromAccount() {
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn && acc.isLoggedIn()) {
      return (acc.getDisplayName && acc.getDisplayName()) || (acc.getUsername && acc.getUsername()) || 'Spieler';
    }
    try { return localStorage.getItem('battleName') || 'Spieler'; } catch (_) { return 'Spieler'; }
  }
  if (window.SpioniroAccount && window.SpioniroAccount.onChange) {
    window.SpioniroAccount.onChange(snap => { if (snap && snap.display_name) playerName = snap.display_name; });
  }

  function toast(msg, kind) {
    dom.toast.textContent = msg;
    dom.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => dom.toast.classList.remove('show'), 2400);
  }
  function openOverlay(el) { el.classList.add('show'); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('visible'))); }
  function closeOverlay(el) { el.classList.remove('visible'); setTimeout(() => { if (!el.classList.contains('visible')) el.classList.remove('show'); }, 280); }
  function escapeHtml(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function makeAxis(text) { const a = document.createElement('div'); a.className = 'axis'; a.textContent = text; return a; }
  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }
  function coordLabel(r, c) { return String.fromCharCode(65 + c) + (r + 1); }

  if (window.HubOnline && window.HubOnline.mountPill) window.HubOnline.mountPill('hubOnlinePill');

  // Online-only (wie UNO): kein Modus-Umschalter mehr. Der Bot läuft über den
  // kleinen 🤖-Button in der Topbar (startLocalSetup).

  dom.btnCreate.addEventListener('click', async () => {
    playerId = window.SpioniroPlayerIdentity?.onlineId(playerId) || playerId;
    if (!N || !N.available()) { toast('Online nicht verfügbar', 'danger'); return; }
    try {
      const { roomId, code } = await N.createRoom({ isPublic: false, playerId, playerName });
      await enterRoom(roomId, code);
    } catch (e) { toast('Fehler: ' + (e.message || e), 'danger'); }
  });
  dom.btnJoin.addEventListener('click', () => {
    const code = (dom.inputCode.value || '').trim().toUpperCase();
    if (code.length < 3) { toast('Code zu kurz', 'danger'); return; }
    joinByCode(code);
  });
  async function joinByCode(code) {
    playerId = window.SpioniroPlayerIdentity?.onlineId(playerId) || playerId;
    if (!N || !N.available()) { toast('Online nicht verfügbar', 'danger'); return; }
    try {
      const { roomId } = await N.joinRoom({ code: (code || '').toUpperCase(), playerId, playerName });
      await enterRoom(roomId, code.toUpperCase());
    } catch (e) { toast('Fehler: ' + (e.message || e), 'danger'); }
  }

  async function enterRoom(roomId, code) {
    mode = 'online';
    const row = await N.fetchRoom(roomId);
    if (!row) { toast('Raum nicht gefunden', 'danger'); return; }
    room = row;
    syncSocialRoom(code);
    resetBattleView();
    placement = { ships: [], activeIdx: 0, orient: 'h' };
    localPlacingActive = false;
    // Eigene Flotte + bekannte Wracks aus vorherigem Besuch wiederherstellen (Reload während Spiel).
    try {
      const saved = localStorage.getItem('battleShips:' + roomId);
      if (saved) placement.ships = JSON.parse(saved) || [];
      const sunk = localStorage.getItem('battleSunk:' + roomId);
      if (sunk) knownSunk = JSON.parse(sunk) || [];
    } catch (_) {}
    hide(dom.lobby);
    if (unsubRoom) unsubRoom();
    unsubRoom = N.subscribeRoom(roomId, onRoomUpdate);
    startHeartbeat();
    render();
  }

  function syncSocialRoom(code) {
    if (!window.SpioniroSocial || !room) return;
    const phase = room.state && room.state.phase;
    window.SpioniroSocial.setGameContext({
      gameId: 'battleships', lobbyId: room.id, matchId: room.id,
      joinUrl: window.SpioniroSocial.buildJoinUrl('battleships', code || room.code),
      status: phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME',
      lateJoin: phase === 'lobby', capacity: 2,
      size: (room.state.players || []).length,
      playerSlot: String(myIdx()),
    });
  }

  function startHeartbeat() {
    stopHeartbeat();
    hbTimer = setInterval(() => { if (room) N.heartbeat(room.id, playerId, playerName); }, 8000);
  }
  function stopHeartbeat() { if (hbTimer) { clearInterval(hbTimer); hbTimer = null; } }

  function onRoomUpdate(newRow) {
    if (!newRow) { toast('Raum geschlossen', 'danger'); cleanupRoom(); return; }
    if (room && newRow.version < room.version) return;
    room = newRow;
    syncSocialRoom(room.code);
    render();
  }

  function cleanupRoom() {
    if (unsubRoom) { unsubRoom(); unsubRoom = null; }
    stopHeartbeat();
    room = null;
    if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext();
    hide(dom.screenWait); hide(dom.screenPlace); hide(dom.screenGame);
    show(dom.lobby);
    closeOverlay(dom.endOverlay);
  }

  // ── RENDER-Dispatcher ───────────────────────────────────────────────
  function render() {
    if (mode === 'local') { renderLocal(); return; }
    if (!room) return;
    const s = room.state;
    if (s.phase === 'lobby') {
      // Platzieren läuft in Phase 'lobby' (Server schaltet erst auf 'playing', wenn beide bereit
      // sind). Heartbeats/Umbenennungen dürfen den Spieler nicht in den Warteraum zurückwerfen.
      const me = myPlayer();
      if ((localPlacingActive || (me && me.ready)) && (s.players || []).length >= 2) renderPlacement();
      else { if ((s.players || []).length < 2) localPlacingActive = false; renderWait(); }
    }
    else if (s.phase === 'placing') renderPlacement();
    else if (s.phase === 'playing') renderGame();
    else if (s.phase === 'won') renderEnd();
  }

  function myPlayer() { return room ? (room.state.players || []).find(p => p.id === playerId) : null; }
  function opponent() { return room ? (room.state.players || []).find(p => p.id !== playerId) : null; }
  function myIdx() { return room ? (room.state.players || []).findIndex(p => p.id === playerId) : -1; }
  const iAmHost = () => myIdx() === 0;

  // ── WARTERAUM ───────────────────────────────────────────────────────
  function renderWait() {
    hide(dom.screenPlace); hide(dom.screenGame);
    show(dom.screenWait);
    dom.waitCode.textContent = room.code;
    const players = room.state.players || [];

    const avatarHtml = () => (window.SpioniroIcons && window.SpioniroIcons.svg ? window.SpioniroIcons.svg('ship') : '');
    let html = '';
    for (const p of players) {
      const isMe = p.id === playerId;
      const tags = [];
      if (isMe) tags.push('<span class="you-chip me">Du</span>');
      if (players.indexOf(p) === 0) tags.push('<span class="you-chip host">Host</span>');
      html += `<div class="player-row">
        <span class="avatar" aria-hidden="true">${avatarHtml()}</span>
        ${isMe ? `<input class="wp-name-input" data-pid="${escapeHtml(p.id)}" value="${escapeHtml(p.name)}" maxlength="14" aria-label="Dein Name">` : `<span class="wp-name-input"${window.SpioniroPlayerIdentity?.profileAttrs(p) || ''}>${escapeHtml(p.name)}</span>`}
        ${tags.join('')}
        ${window.SpioniroPlayerIdentity?.friendButton(p) || ''}
      </div>`;
    }
    if (players.length < 2) {
      html += `<div class="player-row empty">
        <span class="avatar" aria-hidden="true">?</span>
        <span style="color:var(--muted);font-weight:700;">Warte auf 2. Spieler…</span>
      </div>`;
    }
    dom.waitPlayers.innerHTML = html;

    // Eigenes Namensfeld editierbar → rename (debounced bei blur/enter)
    const myInput = dom.waitPlayers.querySelector(`.wp-name-input[data-pid="${CSS.escape(playerId)}"]`);
    if (myInput) {
      const commit = async () => {
        const v = (myInput.value || '').trim().slice(0, 14) || 'Spieler';
        if (v === (myPlayer() && myPlayer().name)) return;
        playerName = v;
        try { localStorage.setItem('battleName', v); } catch (_) {}
        try { await N.rename(room.id, playerId, v); } catch (_) {}
      };
      myInput.addEventListener('blur', commit);
      myInput.addEventListener('keydown', e => { if (e.key === 'Enter') myInput.blur(); });
    }

    const full = players.length >= 2;
    dom.btnGoPlace.disabled = !full;
    dom.waitMsg.textContent = full
      ? 'Beide da! Weiter zum Platzieren.'
      : 'Teile den Code – warte auf den 2. Spieler…';
  }

  dom.waitCode.addEventListener('click', () => {
    if (!room) return;
    try { navigator.clipboard.writeText(room.code).then(() => toast('Code kopiert', 'success')).catch(() => toast('Code: ' + room.code)); } catch (_) { toast('Code: ' + room.code); }
  });
  // „Schiffe platzieren →": lokal in placing wechseln (Phase im State bleibt
  // 'lobby', bis beide platziert haben → place-RPC schaltet auf 'playing').
  dom.btnGoPlace.addEventListener('click', () => {
    if ((room.state.players || []).length < 2) { toast('Warte auf 2. Spieler', 'danger'); return; }
    localPlacingActive = true;
    hide(dom.screenWait);
    renderPlacement();
  });

  // ════════════════════════════════════════════════════════════════════
  //  GEMEINSAME BRETT-DARSTELLUNG (Platzieren, Online, Bot)
  // ════════════════════════════════════════════════════════════════════
  const FLEET_N = E.FLEET.length;
  const sfx = n => { try { window.SpioniroUI && window.SpioniroUI.sfx(n); } catch (_) {} };
  const buzz = p => { try { window.SpioniroUI && window.SpioniroUI.buzz && window.SpioniroUI.buzz(p); } catch (_) {} };
  const key = (r, c) => r + ',' + c;
  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function orientOf(ship) {
    if (ship.orient) return ship.orient;
    const cs = ship.cells || [];
    return cs.length > 1 && cs[0][0] === cs[1][0] ? 'h' : 'v';
  }
  function originOf(ship) {
    return (ship.cells || []).slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])[0] || [0, 0];
  }
  function isSunk(ship, shots) {
    const hits = new Set((shots || []).filter(s => s.hit).map(s => key(s.r, s.c)));
    return (ship.cells || []).every(([r, c]) => hits.has(key(r, c)));
  }

  // ── Schiffsgrafik: ein zusammenhängendes SVG je Schiff (Draufsicht, Bug rechts) ──
  const SHIP_STYLE = {
    'Schlachtschiff':  { hull: '#8e98b4', deck: '#c9d1e6', acc: '#ff4d5e' },
    'Kreuzer':         { hull: '#7d9cc6', deck: '#bcd3f0', acc: '#ffd23f' },
    'Zerstörer':       { hull: '#7fa596', deck: '#c2ddcf', acc: '#ff8f3d' },
    'U-Boot':          { hull: '#4a5b78', deck: '#71869f', acc: '#ffd23f' },
    'Patrouillenboot': { hull: '#c79b5d', deck: '#fff1d6', acc: '#3ddc84' },
  };
  const INK = '#150f2b';
  function turret(x, dir, st) {           // Geschützturm mit Rohr Richtung Bug (dir=1) oder Heck (-1)
    const bx = dir > 0 ? x + 8 : x - 34;
    return `<rect x="${bx}" y="45" width="26" height="10" rx="4" fill="${st.hull}" stroke="${INK}" stroke-width="4"/>` +
      `<circle cx="${x}" cy="50" r="15" fill="${st.deck}" stroke="${INK}" stroke-width="5"/>` +
      `<circle cx="${x}" cy="50" r="5" fill="${INK}" opacity=".35"/>`;
  }
  function shipBody(name, len) {
    const W = len * 100, st = SHIP_STYLE[name] || SHIP_STYLE['Kreuzer'];
    if (name === 'U-Boot') {
      const mid = W / 2;
      return `<path d="M28 50 Q28 20 70 20 H${W - 70} Q${W - 10} 20 ${W - 6} 50 Q${W - 10} 80 ${W - 70} 80 H70 Q28 80 28 50Z" fill="${st.hull}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>` +
        `<path d="M14 40 L34 46 V54 L14 60Z" fill="${st.deck}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>` +
        `<path d="M60 50 H${W - 60}" stroke="${st.deck}" stroke-width="6" stroke-linecap="round" opacity=".7"/>` +
        `<rect x="${mid - 42}" y="36" width="84" height="28" rx="14" fill="${st.deck}" stroke="${INK}" stroke-width="5"/>` +
        `<circle cx="${mid + 18}" cy="50" r="6" fill="${st.acc}" stroke="${INK}" stroke-width="3"/>` +
        `<rect x="${mid - 26}" y="46" width="28" height="8" rx="4" fill="${INK}" opacity=".35"/>`;
    }
    // Rumpf: abgerundetes Heck links, spitzer Bug rechts
    let svg = `<path d="M18 13 H${W - 78} Q${W - 20} 17 ${W - 4} 50 Q${W - 20} 83 ${W - 78} 87 H18 Q6 87 6 75 V25 Q6 13 18 13Z" fill="${st.hull}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>` +
      `<path d="M22 24 H${W - 84} Q${W - 40} 27 ${W - 26} 50 Q${W - 40} 73 ${W - 84} 76 H22Z" fill="${st.deck}" opacity=".95"/>` +
      `<path d="M${W - 64} 38 L${W - 34} 50 L${W - 64} 62" fill="none" stroke="${st.acc}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`;
    if (name === 'Patrouillenboot') {
      svg += `<rect x="40" y="34" width="62" height="32" rx="9" fill="#fff" stroke="${INK}" stroke-width="5"/>` +
        `<rect x="88" y="38" width="10" height="24" rx="3" fill="#7fd3ff" stroke="${INK}" stroke-width="3"/>` +
        `<circle cx="140" cy="50" r="7" fill="${st.acc}" stroke="${INK}" stroke-width="3"/>`;
    } else if (name === 'Zerstörer') {
      svg += turret(W - 105, 1, st) +
        `<rect x="${W / 2 - 50}" y="32" width="86" height="36" rx="9" fill="#fff" stroke="${INK}" stroke-width="5"/>` +
        `<rect x="${W / 2 + 14}" y="38" width="12" height="24" rx="3" fill="#7fd3ff" stroke="${INK}" stroke-width="3"/>` +
        `<circle cx="${W / 2 - 22}" cy="50" r="9" fill="${st.acc}" stroke="${INK}" stroke-width="4"/>` +
        turret(48, -1, st);
    } else if (name === 'Kreuzer') {
      svg += turret(W - 110, 1, st) + turret(W - 160, 1, st) +
        `<rect x="${W / 2 - 64}" y="31" width="104" height="38" rx="10" fill="#fff" stroke="${INK}" stroke-width="5"/>` +
        `<rect x="${W / 2 + 18}" y="37" width="14" height="26" rx="3" fill="#7fd3ff" stroke="${INK}" stroke-width="3"/>` +
        `<rect x="${W / 2 - 46}" y="40" width="30" height="20" rx="8" fill="${st.acc}" stroke="${INK}" stroke-width="4"/>` +
        turret(56, -1, st);
    } else { // Schlachtschiff
      svg += turret(W - 112, 1, st) + turret(W - 164, 1, st) +
        `<rect x="${W / 2 - 80}" y="29" width="140" height="42" rx="11" fill="#fff" stroke="${INK}" stroke-width="5"/>` +
        `<rect x="${W / 2 + 34}" y="36" width="16" height="28" rx="3" fill="#7fd3ff" stroke="${INK}" stroke-width="3"/>` +
        `<rect x="${W / 2 - 60}" y="38" width="28" height="24" rx="9" fill="${st.acc}" stroke="${INK}" stroke-width="4"/>` +
        `<rect x="${W / 2 - 20}" y="38" width="28" height="24" rx="9" fill="${st.acc}" stroke="${INK}" stroke-width="4"/>` +
        turret(104, -1, st) + turret(52, -1, st);
    }
    return svg;
  }
  function shipSvg(name, len, orient) {
    const W = len * 100;
    const body = shipBody(name, len);
    if (orient === 'v') {
      return `<svg viewBox="0 0 100 ${W}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false"><g transform="translate(100 0) rotate(90)">${body}</g></svg>`;
    }
    return `<svg viewBox="0 0 ${W} 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  function gridArea(r, c, h, w, off) { return `grid-area:${r + off}/${c + off}/span ${h}/span ${w}`; }
  function shipArea(ship, off) {
    const [r, c] = originOf(ship), o = orientOf(ship), len = (ship.cells || []).length;
    return o === 'h' ? gridArea(r, c, 1, len, off) : gridArea(r, c, len, 1, off);
  }

  /**
   * Zeichnet ein Brett. Wasser-Zellen, darüber zusammenhängende Schiffe (eigenes
   * SVG pro Schiff, per CSS-Grid über die Zellen gelegt) und darüber die
   * Trefferzeichen. o: { size:'big'|'mini', ships, wrecks, shots, sunkCells:Set,
   *   target, placing, justPlaced, pickable, onCell(r,c,el) }
   */
  function drawBoard(el, o) {
    const big = o.size === 'big', off = big ? 2 : 1;
    el.className = 'board ' + (big ? 'big' : 'mini') + (o.target ? ' is-target' : '') + (o.placing ? ' placing' : '');
    const shipAt = new Map();
    (o.ships || []).forEach(s => (s.cells || []).forEach(([r, c]) => shipAt.set(key(r, c), s)));
    const shotAt = new Map();
    (o.shots || []).forEach(s => shotAt.set(key(s.r, s.c), s));
    const sunk = new Set(o.sunkCells || []);
    (o.ships || []).forEach(s => { if (isSunk(s, o.shots)) (s.cells || []).forEach(([r, c]) => sunk.add(key(r, c))); });
    let h = '';
    if (big) {
      h += '<div class="axis" style="grid-area:1/1"></div>';
      for (let c = 0; c < 10; c++) h += `<div class="axis" style="grid-area:1/${c + 2}">${String.fromCharCode(65 + c)}</div>`;
      for (let r = 0; r < 10; r++) h += `<div class="axis" style="grid-area:${r + 2}/1">${r + 1}</div>`;
    }
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const k = key(r, c), ship = shipAt.get(k), shot = shotAt.get(k);
        const cls = ['cell'];
        if (ship) cls.push('ship');
        if (shot) cls.push(shot.hit ? 'hit' : 'miss');
        if (shot && shot.hit && sunk.has(k)) cls.push('sunk');
        if (o.target && !shot) cls.push('open');
        const label = coordLabel(r, c) + (shot ? (shot.hit ? (sunk.has(k) ? ', versenkt' : ', Treffer') : ', daneben') : '');
        h += `<div class="${cls.join(' ')}" data-r="${r}" data-c="${c}" style="grid-area:${r + off}/${c + off}"${big ? ` role="gridcell" aria-label="${label}"` : ''}></div>`;
      }
    }
    const drawShip = (s, extra) => {
      const len = (s.cells || []).length; if (!len) return '';
      const idx = (o.ships || []).indexOf(s);
      const cls = ['ship-el', orientOf(s) === 'v' ? 'v' : 'h'];
      if (extra) cls.push(extra);
      if (isSunk(s, o.shots)) cls.push('wreck');
      if (o.pickable) cls.push('pickable');
      if (o.justPlaced && s.name === o.justPlaced) cls.push('just-placed');
      return `<div class="${cls.join(' ')}" data-ship="${idx}" data-name="${escapeHtml(s.name)}" style="${shipArea(s, off)}">${shipSvg(s.name, len, orientOf(s))}</div>`;
    };
    (o.ships || []).forEach(s => { h += drawShip(s); });
    (o.wrecks || []).forEach(s => { h += drawShip(s, 'wreck enemy-wreck'); });
    (o.shots || []).forEach(s => {
      const k = key(s.r, s.c);
      const kind = s.hit ? (sunk.has(k) ? 'hit sunk' : 'hit') : 'miss';
      h += `<div class="mark ${kind}" data-r="${s.r}" data-c="${s.c}" style="grid-area:${s.r + off}/${s.c + off}"><i></i></div>`;
    });
    (o.sonars || []).forEach(sn => {
      const r0 = Math.max(0, sn.r - 1), r1 = Math.min(9, sn.r + 1), c0 = Math.max(0, sn.c - 1), c1 = Math.min(9, sn.c + 1);
      h += `<div class="sonar-ping${sn.n ? '' : ' empty'}" style="grid-area:${r0 + off}/${c0 + off}/${r1 + off + 1}/${c1 + off + 1}" aria-hidden="true"><b>${sn.n}</b></div>`;
    });
    if (o.placing) h += `<div class="ship-preview hidden" aria-hidden="true"></div>`;
    el.innerHTML = h;
    el.onclick = o.onCell ? (e => {
      const t = e.target.closest('.cell'); if (!t) return;
      o.onCell(Number(t.dataset.r), Number(t.dataset.c), t);
    }) : null;
  }

  // ── Trefferanimationen (FX-Ebene über dem großen Feld, wird nie neu gerendert) ──
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  let fxLayer = null;
  function ensureFx() {
    if (fxLayer && fxLayer.isConnected) return fxLayer;
    fxLayer = document.createElement('div');
    fxLayer.className = 'bs-fx'; fxLayer.setAttribute('aria-hidden', 'true');
    dom.bigWrap.appendChild(fxLayer);
    return fxLayer;
  }
  function cellBox(board, r, c) {
    const cell = board.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`); if (!cell) return null;
    const a = cell.getBoundingClientRect(), b = ensureFx().getBoundingClientRect();
    return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2, s: a.width };
  }
  function fxNode(cls, x, y, s, vars) {
    const n = document.createElement('div');
    n.className = 'fx ' + cls;
    n.style.left = x + 'px'; n.style.top = y + 'px'; n.style.setProperty('--s', s + 'px');
    if (vars) for (const k in vars) n.style.setProperty(k, vars[k]);
    ensureFx().appendChild(n);
    const kill = () => n.remove();
    n.addEventListener('animationend', e => { if (e.target === n) kill(); });
    setTimeout(kill, 2600);   // Sicherheitsnetz (z. B. Tab im Hintergrund)
    return n;
  }
  function particles(cls, x, y, s, count, spread, extra) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + rand(-0.4, 0.4);
      const dist = s * rand(spread * 0.55, spread);
      fxNode(cls, x, y, s, Object.assign({
        '--dx': Math.cos(ang) * dist + 'px', '--dy': Math.sin(ang) * dist + 'px',
        '--rot': rand(-160, 160) + 'deg', '--delay': rand(0, 0.08).toFixed(2) + 's',
      }, extra ? extra(i) : null));
    }
  }
  function fxMiss(board, r, c) {
    const b = cellBox(board, r, c); if (!b) return;
    const variant = pick(['ripple', 'splash', 'plume']);
    fxNode('ripple', b.x, b.y, b.s, { '--delay': '0s' });
    if (variant !== 'ripple') fxNode('ripple', b.x, b.y, b.s, { '--delay': '.16s' });
    if (variant === 'splash') particles('drop', b.x, b.y, b.s, 6, 0.9);
    if (variant === 'plume') { fxNode('plume', b.x, b.y, b.s); particles('drop', b.x, b.y, b.s, 4, 0.6); }
    if (variant === 'ripple') fxNode('ripple big', b.x, b.y, b.s, { '--delay': '.1s' });
  }
  function fxHit(board, r, c) {
    const b = cellBox(board, r, c); if (!b) return;
    const variant = pick(['fireball', 'sparks', 'smoke']);
    fxNode('flash', b.x, b.y, b.s, { '--rot': rand(0, 90) + 'deg' });
    if (variant === 'fireball') { fxNode('fireball', b.x, b.y, b.s); particles('spark', b.x, b.y, b.s, 5, 1.1); }
    if (variant === 'sparks') particles('spark', b.x, b.y, b.s, 9, 1.4);
    if (variant === 'smoke') {
      fxNode('fireball small', b.x, b.y, b.s);
      for (let i = 0; i < 3; i++) fxNode('smoke', b.x + rand(-0.2, 0.2) * b.s, b.y, b.s, { '--delay': (0.08 + i * 0.12).toFixed(2) + 's', '--dx': rand(-0.4, 0.4) * b.s + 'px' });
    }
  }
  function fxSunk(board, cells) {
    const boxes = cells.map(([r, c]) => cellBox(board, r, c)).filter(Boolean);
    if (!boxes.length) return;
    const cx = boxes.reduce((a, b) => a + b.x, 0) / boxes.length, cy = boxes.reduce((a, b) => a + b.y, 0) / boxes.length;
    const s = boxes[0].s;
    boxes.forEach((b, i) => {
      fxNode('fireball big', b.x, b.y, b.s, { '--delay': (i * 0.09).toFixed(2) + 's' });
      fxNode('smoke', b.x, b.y, b.s, { '--delay': (0.3 + i * 0.09).toFixed(2) + 's', '--dx': rand(-0.3, 0.3) * b.s + 'px' });
    });
    fxNode('shock', cx, cy, s, { '--len': boxes.length });
    particles('debris', cx, cy, s, 10, 1.6 + boxes.length * 0.25, () => ({ '--delay': rand(0.05, 0.2).toFixed(2) + 's' }));
    board.classList.remove('quake'); void board.offsetWidth; board.classList.add('quake');
    setTimeout(() => board.classList.remove('quake'), 700);
  }
  // Zusammenhängende Treffer in einer Linie (Ersatz, falls Wrack-Zellen unbekannt).
  function lineCluster(shots, r, c) {
    const hits = new Set((shots || []).filter(s => s.hit).map(s => key(s.r, s.c)));
    const best = [[r, c]];
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const line = [[r, c]];
      for (const sgn of [1, -1]) for (let i = 1; i < 5; i++) { const rr = r + dr * i * sgn, cc = c + dc * i * sgn; if (!hits.has(key(rr, cc))) break; line.push([rr, cc]); }
      if (line.length > best.length) best.splice(0, best.length, ...line);
    }
    return best;
  }

  // ── PLACEMENT ───────────────────────────────────────────────────────
  let justPlaced = null;
  let placeLocked = false;
  let selectedName = null;          // zuletzt angefasstes Schiff (für Drehen-Knopf / Taste R)
  let drag = null;                  // laufender Zieh-Vorgang
  let renderDeferred = false;       // Online-Update während des Ziehens → nach dem Loslassen rendern

  function renderPlacement() {
    if (drag) { renderDeferred = true; return; }
    hide(dom.screenWait); hide(dom.screenGame);
    show(dom.screenPlace);
    dom.roomCode.textContent = mode === 'local' ? '' : room.code;
    dom.roomCode.parentElement.classList.toggle('is-bot', mode === 'local');
    const me = mode === 'local' ? null : myPlayer();
    const meReady = mode === 'local' ? false : !!(me && me.ready);
    placeLocked = meReady;
    if (mode === 'online') {
      const opp = opponent();
      if (meReady) dom.placeStatus.textContent = opp && opp.ready ? 'Startet…' : 'Warte auf ' + (opp ? opp.name : 'Gegner') + '…';
      else dom.placeStatus.textContent = 'Platziere deine Flotte.';
    } else {
      dom.placeStatus.textContent = 'Platziere deine Flotte gegen den Computer.';
    }
    dom.screenPlace.classList.toggle('is-locked', placeLocked);
    if (meReady) {
      dom.shipPool.innerHTML = '<div class="bs-hint">Aufstellung bestätigt – warte auf den Gegner.</div>';
      dom.btnReady.disabled = true; dom.btnReady.textContent = 'Bereit';
      [dom.btnRandom, dom.btnClear].forEach(b => { b.disabled = true; });
    } else {
      [dom.btnRandom, dom.btnClear].forEach(b => { b.disabled = false; });
      renderShipPool();
      dom.btnReady.disabled = placement.ships.length !== FLEET_N;
      dom.btnReady.textContent = placement.ships.length === FLEET_N ? 'Bereit – los geht’s!' : 'Bereit (' + placement.ships.length + '/' + FLEET_N + ')';
    }
    renderPlaceBoard();
  }

  function activeDef() {
    const d = E.FLEET[placement.activeIdx];
    return d && !placement.ships.some(s => s.name === d.name) ? d : null;
  }
  function selectNextFree() {
    placement.activeIdx = E.FLEET.findIndex(d => !placement.ships.some(s => s.name === d.name));
  }

  function renderShipPool() {
    if (!activeDef()) selectNextFree();
    dom.shipPool.innerHTML = '';
    E.FLEET.forEach((def, idx) => {
      const placed = placement.ships.some(s => s.name === def.name);
      const active = idx === placement.activeIdx && !placed;
      const chip = document.createElement('div');
      chip.className = 'ship-chip' + (active ? ' active' : '') + (placed ? ' placed' : '');
      chip.setAttribute('role', 'button');
      chip.tabIndex = 0;
      chip.dataset.idx = idx;
      chip.setAttribute('aria-label', def.name + ', Länge ' + def.length + (placed ? ', platziert' : ', ziehen oder auswählen'));
      chip.innerHTML = `<span class="hull" style="--len:${def.length}">${shipSvg(def.name, def.length, 'h')}</span><span class="chip-name">${escapeHtml(def.name)}</span><span class="chip-len">${def.length}</span>`;
      chip.addEventListener('pointerdown', e => startDrag(e, { src: 'pool', idx, el: chip }));
      chip.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!placed) { placement.activeIdx = idx; renderPlacement(); } } });
      dom.shipPool.appendChild(chip);
    });
  }

  function renderPlaceBoard() {
    drawBoard(dom.placeBoard, {
      size: 'big', ships: placement.ships, shots: [], placing: !placeLocked, pickable: !placeLocked,
      justPlaced, onCell: placeLocked ? null : onPlaceCell,
    });
    justPlaced = null;
    if (!placeLocked) {
      dom.placeBoard.querySelectorAll('.ship-el').forEach(el => {
        el.addEventListener('pointerdown', e => startDrag(e, { src: 'board', name: el.dataset.name, el }));
      });
    }
  }

  function shake(msg) {
    dom.placeBoard.classList.remove('shake'); void dom.placeBoard.offsetWidth; dom.placeBoard.classList.add('shake');
    if (msg) toast(msg, 'danger');
    sfx('error'); buzz([20, 30, 20]);
  }
  // Gültig = komplett im Feld und ohne Überlappung (Regeln aus engine.js).
  function validAt(r, c, len, orient, ignoreName) {
    const others = placement.ships.filter(s => s.name !== ignoreName);
    return E.canPlace(others, r, c, len, orient);
  }
  function putShip(def, r, c, orient) {
    placement.ships = placement.ships.filter(s => s.name !== def.name);
    placement.ships.push({ name: def.name, length: def.length, cells: E.shipCells(r, c, def.length, orient), hits: [], orient });
  }
  function placedOne(def) {
    justPlaced = def.name; selectedName = def.name;
    sfx('card'); buzz(12);
    selectNextFree();
    renderPlacement();
    maybeCoach();
  }
  function maybeCoach() {
    let seenHint = false;
    try { seenHint = localStorage.getItem('bsPlaceCoach') === '1'; } catch (_) {}
    if (seenHint || placement.ships.length !== 1) return;
    try { localStorage.setItem('bsPlaceCoach', '1'); } catch (_) {}
    setTimeout(() => toast('Tipp: Schiff kurz antippen = drehen · ziehen = verschieben'), 450);
  }

  function tryPlace(r, c) {
    const def = activeDef();
    if (!def) return false;
    if (!validAt(r, c, def.length, placement.orient)) { shake('Passt hier nicht – drehen oder woanders hin.'); return false; }
    putShip(def, r, c, placement.orient);
    placedOne(def);
    return true;
  }

  // Antippen einer freien Zelle: ausgewähltes Schiff aus der Flotte dort ablegen.
  function onPlaceCell(r, c) {
    if (!activeDef()) { toast('Alle Schiffe platziert – antippen dreht, ziehen verschiebt.'); return; }
    tryPlace(r, c);
  }

  // Schiff um 90° um seine Mitte drehen; passt das nicht, wird entlang der neuen
  // Achse die nächstgelegene gültige Lage gesucht. Sonst bleibt alles, wie es war.
  function rotateShip(name) {
    const ship = placement.ships.find(s => s.name === name); if (!ship) return false;
    const len = ship.cells.length, o = orientOf(ship), [r0, c0] = originOf(ship), mid = Math.floor((len - 1) / 2);
    const pr = o === 'h' ? r0 : r0 + mid, pc = o === 'h' ? c0 + mid : c0;     // Drehpunkt = Mitte
    const no = o === 'h' ? 'v' : 'h';
    const base = no === 'v' ? [pr - mid, pc] : [pr, pc - mid];
    const tries = [0];
    for (let d = 1; d < len; d++) tries.push(d, -d);
    for (const d of tries) {
      const r = no === 'v' ? base[0] + d : base[0], c = no === 'h' ? base[1] + d : base[1];
      if (validAt(r, c, len, no, name)) {
        putShip({ name, length: len }, r, c, no);
        selectedName = name; justPlaced = name;
        sfx('flip'); buzz(10);
        renderPlacement();
        return true;
      }
    }
    shake('Drehen nicht möglich – zu wenig Platz.');
    return false;
  }

  // ── Ziehen (Finger + Maus): aus der Flotte oder auf dem Feld ─────────
  const TAP_MS = 380;
  function boardMetrics() {
    const a = dom.placeBoard.querySelector('.cell[data-r="0"][data-c="0"]');
    const z = dom.placeBoard.querySelector('.cell[data-r="9"][data-c="9"]');
    if (!a || !z) return null;
    const ra = a.getBoundingClientRect(), rz = z.getBoundingClientRect();
    return { left: ra.left, top: ra.top, pitchX: (rz.left - ra.left) / 9, pitchY: (rz.top - ra.top) / 9, w: ra.width, h: ra.height };
  }
  function startDrag(e, src) {
    if (placeLocked || drag) return;
    if (e.button != null && e.button !== 0) return;
    let def, orient, grab, origin = null;
    if (src.src === 'board' || (src.src === 'pool' && placement.ships.some(s => s.name === E.FLEET[src.idx].name))) {
      const name = src.src === 'board' ? src.name : E.FLEET[src.idx].name;
      const ship = placement.ships.find(s => s.name === name); if (!ship) return;
      def = { name, length: ship.cells.length };
      orient = orientOf(ship);
      origin = originOf(ship);
      grab = Math.floor((def.length - 1) / 2);
      if (src.src === 'board') {
        const m = boardMetrics();
        if (m) {   // gegriffenes Segment bestimmen → Schiff bleibt beim Ziehen unter dem Finger
          const pr = Math.floor((e.clientY - m.top + (m.pitchY - m.h) / 2) / m.pitchY), pc = Math.floor((e.clientX - m.left + (m.pitchX - m.w) / 2) / m.pitchX);
          grab = Math.max(0, Math.min(def.length - 1, orient === 'h' ? pc - origin[1] : pr - origin[0]));
        }
      }
    } else {
      def = E.FLEET[src.idx];
      orient = placement.orient;
      grab = Math.floor((def.length - 1) / 2);
    }
    if (e.pointerType === 'mouse') e.preventDefault();
    drag = { src: src.src, idx: src.idx, el: src.el, def, orient, grab, origin, x: e.clientX, y: e.clientY, t: performance.now(),
      id: e.pointerId, touch: e.pointerType !== 'mouse', moved: false, ghost: null, target: null };
    try { src.el.setPointerCapture(e.pointerId); } catch (_) {}
    src.el.addEventListener('pointermove', onDragMove);
    src.el.addEventListener('pointerup', onDragEnd);
    src.el.addEventListener('pointercancel', onDragCancel);
    src.el.addEventListener('lostpointercapture', onDragCancel);
    selectedName = origin ? def.name : null;
  }
  function detachDrag() {
    if (!drag) return;
    const el = drag.el;
    el.removeEventListener('pointermove', onDragMove);
    el.removeEventListener('pointerup', onDragEnd);
    el.removeEventListener('pointercancel', onDragCancel);
    el.removeEventListener('lostpointercapture', onDragCancel);
    if (drag.ghost) drag.ghost.remove();
    el.classList.remove('lifting');
    const prev = dom.placeBoard.querySelector('.ship-preview'); if (prev) prev.classList.add('hidden');
  }
  function onDragMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dist = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
    if (!drag.moved) {
      if (dist < (drag.touch ? 10 : 6)) return;
      drag.moved = true;
      const m = boardMetrics();
      const cs = m ? m.w : 30;
      const g = document.createElement('div');
      g.className = 'bs-drag-ghost ' + drag.orient;
      g.style.setProperty('--cell', cs + 'px'); g.style.setProperty('--len', drag.def.length);
      g.innerHTML = shipSvg(drag.def.name, drag.def.length, drag.orient);
      document.body.appendChild(g);
      drag.ghost = g;
      if (drag.src === 'board') drag.el.classList.add('lifting');
      document.body.classList.add('bs-dragging');
      sfx('pop');
    }
    if (e.cancelable) e.preventDefault();
    const m = boardMetrics(); if (!m) return;
    // Ghost: gegriffenes Segment liegt unter dem Zeiger
    const gx = drag.orient === 'h' ? e.clientX - (drag.grab + 0.5) * m.pitchX : e.clientX - m.w / 2;
    const gy = drag.orient === 'v' ? e.clientY - (drag.grab + 0.5) * m.pitchY : e.clientY - m.h / 2;
    drag.ghost.style.transform = `translate(${gx}px,${gy}px)`;
    // Zielzelle: Mittelpunkt des ersten Segments auf das Raster runden
    const fx = gx + m.w / 2, fy = gy + m.h / 2;
    const c = Math.round((fx - m.left - m.w / 2) / m.pitchX), r = Math.round((fy - m.top - m.h / 2) / m.pitchY);
    const len = drag.def.length;
    const endR = drag.orient === 'v' ? r + len - 1 : r, endC = drag.orient === 'h' ? c + len - 1 : c;
    const overBoard = endR >= 0 && r <= 9 && endC >= 0 && c <= 9;   // zumindest teilweise über dem Feld
    const ok = overBoard && validAt(r, c, len, drag.orient, drag.origin ? drag.def.name : null);
    drag.target = overBoard ? { r, c, ok } : null;
    drag.ghost.classList.toggle('bad', !!drag.target && !ok);
    drag.ghost.classList.toggle('good', ok);
    showPreview(drag.target, len, drag.orient);
  }
  function showPreview(t, len, orient) {
    const p = dom.placeBoard.querySelector('.ship-preview'); if (!p) return;
    if (!t) { p.classList.add('hidden'); return; }
    // Vorschau auf das Feld beschneiden, damit sie nie über den Rand ragt
    const r0 = Math.max(0, t.r), c0 = Math.max(0, t.c);
    const r1 = Math.min(9, orient === 'v' ? t.r + len - 1 : t.r), c1 = Math.min(9, orient === 'h' ? t.c + len - 1 : t.c);
    p.style.cssText = gridArea(r0, c0, r1 - r0 + 1, c1 - c0 + 1, 2);
    p.className = 'ship-preview ' + (t.ok ? 'ok' : 'bad');
  }
  // Nach einem Zieh-Vorgang darf das Loslassen keinen Klick auf darunterliegende
  // Elemente auslösen (z. B. Zurück-Knopf in der Kopfleiste).
  // Nur der unmittelbar vom Loslassen erzeugte Klick wird verschluckt: der Browser
  // feuert ihn in derselben Aufgabe wie pointerup, danach ist der Filter wieder weg.
  function swallowNextClick() {
    const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('click', stop, true);
    setTimeout(() => document.removeEventListener('click', stop, true), 0);
  }
  function onDragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    detachDrag();
    drag = null;
    document.body.classList.remove('bs-dragging');
    if (d.moved) swallowNextClick();
    const quick = performance.now() - d.t < TAP_MS;
    if (!d.moved) {
      if (d.src === 'board' && quick) rotateShip(d.def.name);
      else if (d.src === 'pool') {
        const def = E.FLEET[d.idx];
        if (placement.ships.some(s => s.name === def.name)) { selectedName = def.name; flashShip(def.name); }
        else { placement.activeIdx = d.idx; renderPlacement(); }
      }
      if (renderDeferred) { renderDeferred = false; renderPlacement(); }
      return;
    }
    renderDeferred = false;
    if (d.target && d.target.ok) {
      putShip(d.def, d.target.r, d.target.c, d.orient);
      placedOne(d.def);
    } else {
      if (d.target) shake(d.origin ? 'Ungültig – das Schiff bleibt an seinem Platz.' : 'Passt hier nicht.');
      else if (d.origin) toast('Außerhalb des Feldes – das Schiff bleibt an seinem Platz.');
      renderPlacement();
    }
  }
  function onDragCancel(e) {
    if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
    if (e.type === 'lostpointercapture' && !drag.moved) return;   // normales Loslassen folgt per pointerup
    if (drag.moved) swallowNextClick();
    detachDrag();
    drag = null;
    document.body.classList.remove('bs-dragging');
    renderDeferred = false;
    renderPlacement();
  }
  function flashShip(name) {
    const el = dom.placeBoard.querySelector(`.ship-el[data-name="${CSS.escape(name)}"]`); if (!el) return;
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }

  function rotate() {
    if (placeLocked) return;
    if (selectedName && placement.ships.some(s => s.name === selectedName) && !activeDef()) { rotateShip(selectedName); return; }
    placement.orient = placement.orient === 'h' ? 'v' : 'h';
    sfx('flip');
    renderPlacement();
  }
  document.addEventListener('keydown', e => {
    if ((e.key === 'r' || e.key === 'R') && !dom.screenPlace.classList.contains('hidden') && !/INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) rotate();
  });
  dom.btnRandom.addEventListener('click', () => {
    if (placeLocked) return;
    placement.ships = E.randomFleet().map(s => ({ ...s, orient: orientOf(s) }));
    placement.activeIdx = -1; selectedName = null; sfx('whoosh');
    renderPlacement();
  });
  dom.btnClear.addEventListener('click', () => {
    if (placeLocked) return;
    placement.ships = []; placement.activeIdx = 0; selectedName = null;
    renderPlacement();
  });
  dom.btnReady.addEventListener('click', async () => {
    if (placeLocked) return;
    if (placement.ships.length !== FLEET_N) { toast('Erst alle Schiffe platzieren!', 'danger'); return; }
    if (mode === 'local') { placeLocked = true; startLocalGame(); return; }
    // Online: Schiffe (nur cells/name) geheim ablegen via place-RPC.
    const ships = placement.ships.map(s => ({ name: s.name, cells: s.cells }));
    placeLocked = true; dom.btnReady.disabled = true;
    try {
      const v = await N.place(room.id, playerId, ships);
      if (room) room.version = v;
      // Eigene Flotte lokal sichern → bei Reload im selben Browser wiederherstellbar.
      try { localStorage.setItem('battleShips:' + room.id, JSON.stringify(placement.ships)); } catch (_) {}
      toast('Bereit!', 'success');
      const me = myPlayer(); if (me) me.ready = true;
      renderPlacement(); // zeigt „warte auf Gegner"
    } catch (e) { placeLocked = false; dom.btnReady.disabled = false; toast('Fehler: ' + (e.message || e), 'danger'); }
  });

  // ── SPIEL: großes Feld = wo gerade gespielt wird, klein = das andere ─
  let bigKind = null, holdUntil = 0, holdTimer = 0, lastShotKey = '', endShown = false;
  const seen = { enemy: new Set(), mine: new Set() };
  let knownSunk = [];               // online: vom Server gemeldete versenkte Gegnerschiffe (Zellen)
  function resetBattleView() {
    bigKind = null; holdUntil = 0; clearTimeout(holdTimer); lastShotKey = ''; endShown = false;
    seen.enemy.clear(); seen.mine.clear();
    knownSunk = [];
    if (fxLayer) fxLayer.innerHTML = '';
  }
  function freshShots(set, shots) {
    const out = new Set();
    (shots || []).forEach(s => { const k = key(s.r, s.c); if (!set.has(k)) out.add(k); });
    return out;
  }

  function battleModel() {
    if (mode === 'local') {
      const sunkCount = ships => ships.filter(s => s.hits.length >= s.length).length;
      return {
        over: local.over, iWon: local.winner === 'me', myTurn: local.turn === 'me' && !local.over,
        oppName: 'Computer', myShips: local.myShips, myShots: local.myShots, incoming: local.botShots,
        enemyReveal: local.over ? local.botShips : [],
        enemyWrecks: local.over ? [] : local.botShips.filter(s => s.hits.length >= s.length),
        myLeft: FLEET_N - sunkCount(local.myShips), enemyLeft: FLEET_N - sunkCount(local.botShips),
        lastShot: local.lastShot || null, fire: localFire,
        items: true, points: sunkCount(local.botShips) - (local.sonarSpent || 0), sonars: local.sonars || [],
      };
    }
    const s = room.state, me = myPlayer(), opp = opponent();
    const reveal = s.phase === 'won' && s.reveal && opp ? (s.reveal[opp.id] || []) : [];
    return {
      over: s.phase === 'won', iWon: s.winner === playerId, myTurn: s.phase === 'playing' && s.turnIdx === myIdx(),
      oppName: opp ? opp.name : 'Gegner', myShips: placement.ships, myShots: (me && me.shots) || [], incoming: (opp && opp.shots) || [],
      enemyReveal: reveal, enemyWrecks: reveal.length ? [] : knownSunk,
      myLeft: FLEET_N - ((opp && opp.sunk) || 0), enemyLeft: FLEET_N - ((me && me.sunk) || 0),
      lastShot: s.lastShot ? { ...s.lastShot, mine: s.lastShot.shooterId === playerId } : null, fire: fireAt,
      items: false, points: 0, sonars: [],   // Items online: braucht eine serverseitige Sonar-Funktion (Gegnerflotte liegt verborgen auf dem Server)
    };
  }

  function burst(text, cls) {
    const b = dom.burst; if (!b) return;
    b.textContent = text; b.className = 'bs-burst ' + (cls || '');
    void b.offsetWidth; b.classList.add('on');
  }

  function renderBattle() {
    const m = battleModel();
    hide(dom.screenWait); hide(dom.screenPlace); show(dom.screenGame);
    const now = Date.now();
    const freshEnemy = freshShots(seen.enemy, m.myShots), freshMine = freshShots(seen.mine, m.incoming);
    const firstFrame = bigKind === null;
    const wantBig = m.over ? 'enemy' : (m.myTurn ? 'enemy' : 'mine');
    let showBig = wantBig;
    const ls = m.lastShot;
    if (firstFrame) {
      // Erstes Bild (z. B. nach Reload/Resync): nichts nachanimieren
      freshEnemy.clear(); freshMine.clear();
    } else if (bigKind !== wantBig && !m.over) {
      const onCurrent = bigKind === 'enemy' ? freshEnemy.size : freshMine.size;
      if (onCurrent || holdUntil > now) {
        // Erst das Ergebnis des letzten Schusses zeigen, dann die Felder tauschen.
        showBig = bigKind;
        if (!(holdUntil > now)) {
          const wait = ls && ls.sunk ? 1600 : 1150;
          holdUntil = now + wait;
          clearTimeout(holdTimer);
          holdTimer = setTimeout(() => { holdUntil = 0; if (dom.screenGame && !dom.screenGame.classList.contains('hidden')) renderBattle(); }, wait);
        }
      }
    }
    const holding = holdUntil > now;

    // Kopfzeile
    dom.gameStatus.className = 'bs-turn' + (m.over ? (m.iWon ? ' win' : ' lose') : (m.myTurn && !holding ? ' turn' : ''));
    dom.gameStatus.textContent = m.over
      ? (m.iWon ? 'Gewonnen! Alle Schiffe versenkt.' : 'Verloren – deine Flotte ist versenkt.')
      : (m.myTurn ? 'Du bist dran – schieß aufs Feld von ' + m.oppName : m.oppName + ' ist dran …');
    dom.myLeft.textContent = m.myLeft; dom.enemyLeft.textContent = m.enemyLeft;

    const wreckCells = new Set();
    (m.enemyWrecks || []).forEach(s => (s.cells || []).forEach(([r, c]) => wreckCells.add(key(r, c))));
    const enemyView = { ships: m.enemyReveal, wrecks: m.enemyWrecks, sunkCells: wreckCells, shots: m.myShots, sonars: m.sonars };
    const mineView = { ships: m.myShips, shots: m.incoming };
    const bigView = showBig === 'enemy' ? enemyView : mineView;
    const miniView = showBig === 'enemy' ? mineView : enemyView;
    const canFire = showBig === 'enemy' && m.myTurn && !m.over && !holding;
    renderItems(m, canFire);
    if (sonarArmed && canFire) dom.gameStatus.textContent = 'Sonar: tippe die Mitte des Suchgebiets (3×3)';
    drawBoard(dom.bigBoard, { ...bigView, size: 'big', target: canFire, onCell: canFire ? ((r, c, el) => { if (sonarArmed && m.items) { localSonar(r, c); return; } if (el.classList.contains('open')) m.fire(r, c); }) : null });
    dom.bigBoard.classList.toggle('is-sonar', sonarArmed && canFire);
    drawBoard(dom.miniBoard, { ...miniView, size: 'mini' });
    dom.bigTitle.textContent = showBig === 'enemy' ? 'Feld von ' + m.oppName : 'Dein Feld';
    dom.miniTitle.textContent = showBig === 'enemy' ? 'Dein Feld' : 'Feld von ' + m.oppName;
    dom.enemyBadge.className = 'badge' + (canFire ? ' turn' : '');
    dom.enemyBadge.textContent = m.over ? 'Ende' : (canFire ? 'Zielen!' : (showBig === 'mine' ? 'Gegner zielt …' : 'Warte …'));

    const swapped = !firstFrame && bigKind !== showBig;
    if (swapped) {
      [dom.bigWrap, dom.miniWrap].forEach(w => { w.classList.remove('swap'); void w.offsetWidth; w.classList.add('swap'); });
      if (fxLayer) fxLayer.innerHTML = '';
      sfx('whoosh');
    }
    bigKind = showBig;
    // Nur Schüsse auf dem großen Feld gelten als „gesehen“; Schüsse auf dem
    // kleinen Feld werden animiert, sobald es groß wird (außer beim ersten Bild).
    const bigFresh = showBig === 'enemy' ? freshEnemy : freshMine;
    if (firstFrame || m.over || showBig === 'enemy') (m.myShots || []).forEach(s => seen.enemy.add(key(s.r, s.c)));
    if (firstFrame || m.over || showBig === 'mine') (m.incoming || []).forEach(s => seen.mine.add(key(s.r, s.c)));

    // Animationen nur für wirklich neue Schüsse auf dem großen Feld
    if (bigFresh.size && !reduceMotion.matches && !swapped) {
      const shots = showBig === 'enemy' ? m.myShots : m.incoming;
      bigFresh.forEach(k => {
        const s = shots.find(x => key(x.r, x.c) === k); if (!s) return;
        const isLast = ls && ls.r === s.r && ls.c === s.c;
        if (!s.hit) fxMiss(dom.bigBoard, s.r, s.c);
        else if (isLast && ls.sunk) {
          let cells = null;
          const pool = showBig === 'enemy' ? (m.enemyWrecks || []).concat(m.enemyReveal || []) : m.myShips;
          const ship = pool.find(sh => (sh.cells || []).some(([r, c]) => r === s.r && c === s.c));
          cells = ship ? ship.cells : lineCluster(shots, s.r, s.c);
          fxSunk(dom.bigBoard, cells);
        } else fxHit(dom.bigBoard, s.r, s.c);
      });
    } else if (bigFresh.size && swapped) {
      // Feld wurde gerade getauscht: Effekte nach dem Tausch-Übergang abspielen
      const shots = showBig === 'enemy' ? m.myShots : m.incoming;
      const list = [...bigFresh].map(k => shots.find(x => key(x.r, x.c) === k)).filter(Boolean);
      if (!reduceMotion.matches) setTimeout(() => list.forEach(s => {
        if (!s.hit) fxMiss(dom.bigBoard, s.r, s.c);
        else if (ls && ls.sunk && ls.r === s.r && ls.c === s.c) {
          const ship = (showBig === 'mine' ? m.myShips : (m.enemyWrecks || [])).find(sh => (sh.cells || []).some(([r, c]) => r === s.r && c === s.c));
          fxSunk(dom.bigBoard, ship ? ship.cells : lineCluster(shots, s.r, s.c));
        } else fxHit(dom.bigBoard, s.r, s.c);
      }), 420);
    }

    // Letzter Schuss: Einblendung + Ton
    const lsKey = ls ? [ls.mine ? 'me' : 'opp', ls.r, ls.c].join(':') : '';
    if (ls && lsKey !== lastShotKey && !firstFrame && (freshEnemy.size || freshMine.size || bigFresh.size)) {
      if (ls.sunk) { burst('Versenkt!', 'sunk'); sfx('special'); buzz([30, 40, 60]); }
      else if (ls.hit) { burst(pick(['Treffer!', 'Volltreffer!', 'Bumm!']), 'hit'); sfx('card'); buzz(25); }
      else { burst(pick(['Platsch!', 'Daneben', 'Wasser!']), 'miss'); sfx('flip'); }
    }
    lastShotKey = lsKey;
    if (ls) {
      const who = ls.mine ? 'Du' : m.oppName;
      dom.lastAction.classList.remove('hidden');
      dom.lastAction.textContent = `${who} → ${coordLabel(ls.r, ls.c)}: ${ls.sunk ? 'versenkt!' : ls.hit ? 'Treffer!' : 'daneben'}`;
    } else dom.lastAction.classList.add('hidden');

    if (m.over && !endShown) {
      endShown = true;
      dom.endTitle.textContent = m.iWon ? 'Gewonnen!' : 'Verloren';
      dom.endText.textContent = m.iWon
        ? (mode === 'local' ? 'Du hast die Computer-Flotte versenkt!' : 'Du hast alle Schiffe deines Gegners versenkt!')
        : (mode === 'local' ? 'Der Computer hat deine Flotte versenkt.' : 'Dein Gegner hat alle deine Schiffe versenkt.');
      if (m.iWon) { sfx('win'); try { window.SpioniroUI && window.SpioniroUI.confetti(70); } catch (_) {} } else sfx('lose');
      setTimeout(() => openOverlay(dom.endOverlay), firstFrame ? 200 : 1500);
    }
  }

  // ── SPIEL (online) ──────────────────────────────────────────────────
  function renderGame() {
    localPlacingActive = false;
    dom.gameCode.textContent = room.code;
    dom.gameCode.parentElement.classList.remove('is-bot');
    const opp = opponent();
    if (opp) { dom.opponentInfo.textContent = 'Gegner: ' + opp.name; window.SpioniroPlayerIdentity?.decorate(dom.opponentInfo,opp); }
    renderBattle();
  }

  async function fireAt(r, c) {
    if (!room || room.state.turnIdx !== myIdx()) { toast('Nicht dein Zug', 'danger'); return; }
    try {
      const res = await N.fire(room.id, playerId, r, c);
      if (room) room.version = res.version;
      if (res && res.sunk && Array.isArray(res.sunk.cells) && room) {
        const cells = res.sunk.cells.map(x => [Number(x[0]), Number(x[1])]);
        if (!knownSunk.some(s => key(...s.cells[0]) === key(...cells[0]))) {
          knownSunk.push({ name: res.sunk.name || 'Schiff', cells });
          try { localStorage.setItem('battleSunk:' + room.id, JSON.stringify(knownSunk)); } catch (_) {}
          if (!dom.screenGame.classList.contains('hidden')) renderBattle();
        }
      }
      // optimistisch: nächster onRoomUpdate rendert sauber
    } catch (e) {
      if (/already shot/.test(e.message)) toast('Schon geschossen.', 'danger');
      else if (/not your turn/.test(e.message)) toast('Nicht dein Zug', 'danger');
      else if (!/version/.test(e.message || '')) toast('Fehler: ' + (e.message || e), 'danger');
    }
  }

  // ── ENDE (online) ───────────────────────────────────────────────────
  function renderEnd() {
    const opp = opponent();
    dom.gameCode.textContent = room.code;
    dom.gameCode.parentElement.classList.remove('is-bot');
    if (opp) { dom.opponentInfo.textContent = 'Gegner: ' + opp.name; window.SpioniroPlayerIdentity?.decorate(dom.opponentInfo,opp); }
    renderBattle();
    if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext({ finished: true });
  }

  dom.endLeave.addEventListener('click', async () => {
    closeOverlay(dom.endOverlay);
    if (mode === 'online' && room) { try { await N.leaveRoom(room.id, playerId); } catch (_) {} }
    mode = null; local = null;
    cleanupRoom();
  });
  dom.endRematch.addEventListener('click', async () => {
    closeOverlay(dom.endOverlay);
    if (mode === 'local') { startLocalSetup(); return; }
    if (room) { try { await N.leaveRoom(room.id, playerId); } catch (_) {} }
    cleanupRoom();
    setTimeout(() => dom.btnCreate.click(), 200);
  });

  // ════════════════════════════════════════════════════════════════════
  //  LOKALER MODUS (gegen Bot) – komplett clientseitig
  // ════════════════════════════════════════════════════════════════════
  dom.btnBot.addEventListener('click', startLocalSetup);

  function startLocalSetup() {
    if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext();
    mode = 'local'; room = null; local = null;
    placement = { ships: [], activeIdx: 0, orient: 'h' }; placeLocked = false; selectedName = null;
    resetBattleView();
    hide(dom.lobby); hide(dom.screenWait); hide(dom.screenGame);
    closeOverlay(dom.endOverlay);
    renderPlacement();
  }

  function startLocalGame() {
    local = {
      myShips: placement.ships.map(s => ({ name: s.name, length: s.length, cells: s.cells.map(x => x.slice()), hits: [] })),
      botShips: E.randomFleet(),
      myShots: [], botShots: [],
      turn: Math.random() < 0.5 ? 'me' : 'bot',
      over: false, winner: null,
    };
    resetBattleView();
    hide(dom.screenPlace); show(dom.screenGame);
    dom.gameCode.textContent = '';
    dom.gameCode.parentElement.classList.add('is-bot');
    dom.opponentInfo.textContent = 'Gegner: Computer'; window.SpioniroPlayerIdentity?.decorate(dom.opponentInfo,null);
    renderLocal();
    if (local.turn === 'bot') setTimeout(botMove, 1100);
  }

  function renderLocal() {
    if (!local) return;
    renderBattle();
  }

  function localFire(r, c) {
    if (local.turn !== 'me' || local.over) return;
    if (local.myShots.some(s => s.r === r && s.c === c)) { toast('Schon geschossen.', 'danger'); return; }
    const res = E.fire(local.botShips, r, c);
    local.myShots.push({ r, c, hit: res.hit });
    local.lastShot = { r, c, hit: res.hit, sunk: !!res.sunk, mine: true };
    if (res.allSunk) { local.over = true; local.winner = 'me'; renderLocal(); return; }
    if (!res.hit) { local.turn = 'bot'; renderLocal(); setTimeout(botMove, 1900); }
    else renderLocal();
  }

  function botMove() {
    if (!local || local.over || local.turn !== 'bot') return;
    // einfache KI: zufälliges ungeschossenes Feld; nach Treffer Nachbarfelder bevorzugen
    let target = botPickTarget();
    const res = E.fire(local.myShips, target.r, target.c);
    local.botShots.push({ r: target.r, c: target.c, hit: res.hit });
    local.lastShot = { r: target.r, c: target.c, hit: res.hit, sunk: !!res.sunk, mine: false };
    if (res.allSunk) { local.over = true; local.winner = 'bot'; renderLocal(); return; }
    if (res.hit) { renderLocal(); setTimeout(botMove, 1000); } // nochmal dran
    else { local.turn = 'me'; renderLocal(); }
  }
  function botPickTarget() {
    const tried = new Set(local.botShots.map(s => s.r + ',' + s.c));
    // Hunt: offene Nachbarn eines bisherigen Treffers
    const hits = local.botShots.filter(s => s.hit);
    for (const h of hits) {
      for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const r = h.r + dr, c = h.c + dc;
        if (r >= 0 && r < 10 && c >= 0 && c < 10 && !tried.has(r + ',' + c)) return { r, c };
      }
    }
    // sonst zufällig
    let r, c, guard = 0;
    do { r = Math.floor(Math.random() * 10); c = Math.floor(Math.random() * 10); guard++; }
    while (tried.has(r + ',' + c) && guard < 500);
    return { r, c };
  }

  // ── Items (Beispiel): pro versenktem Schiff 1 Punkt · Sonar kostet 2 Punkte ──────────────────────
  // Sonar zeigt, wie viele noch unbeschossene Schiffsfelder im 3×3-Bereich um das getippte Feld liegen. Kostet keinen Zug.
  // Bisher nur gegen den Computer (Flotte liegt im Browser); online bräuchte es eine serverseitige Funktion.
  const SONAR_COST = 2;
  let sonarArmed = false;
  function renderItems(m, canFire) {
    const boxes = document.querySelectorAll('[data-items]');
    boxes.forEach(b => { b.hidden = !m.items; });
    if (!m.items) { sonarArmed = false; return; }
    document.querySelectorAll('.pts-val').forEach(n => { n.textContent = m.points; });
    const usable = !!canFire && m.points >= SONAR_COST;
    if (!usable) sonarArmed = false;
    document.querySelectorAll('.bs-sonar').forEach(btn => {
      btn.disabled = !usable;
      btn.classList.toggle('is-armed', sonarArmed);
      btn.setAttribute('aria-pressed', String(sonarArmed));
    });
  }
  document.querySelectorAll('.bs-sonar').forEach(btn => btn.addEventListener('click', () => {
    sonarArmed = !sonarArmed;
    if (sonarArmed) toast('Sonar bereit – tippe die Mitte des Suchgebiets.');
    renderBattle();
  }));
  function localSonar(r, c) {
    if (!local || local.turn !== 'me' || local.over) return;
    const earned = local.botShips.filter(s => s.hits.length >= s.length).length;
    if (earned - (local.sonarSpent || 0) < SONAR_COST) { sonarArmed = false; renderLocal(); return; }
    let n = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr > 9 || cc < 0 || cc > 9) continue;
      const isShip = local.botShips.some(s => s.cells.some(([a, b]) => a === rr && b === cc));
      if (isShip && !local.myShots.some(x => x.r === rr && x.c === cc)) n++;
    }
    local.sonarSpent = (local.sonarSpent || 0) + SONAR_COST;
    (local.sonars = local.sonars || []).push({ r, c, n });
    sonarArmed = false;
    sfx('flip');
    toast(n ? `Sonar: ${n} Schiffsfeld${n > 1 ? 'er' : ''} im Bereich` : 'Sonar: hier ist nichts', n ? undefined : 'danger');
    renderLocal();
  }

  // ── Passform: Spielfeld so groß wie der Bildschirm es zulässt (kein Scrollen) ──────────────────────
  // Die Höhe über dem Feld ist bekannt (Kopf, Status, HUD); darunter liegen nur noch die Aktionen (gestapeltes Layout) bzw. die Randabstände.
  // Ergebnis steht in --bs-board (px) und wird in index.html als Feldbreite genutzt (Feld ist quadratisch).
  function fitBoards() {
    const root = document.documentElement, vv = window.visualViewport;
    const vh = Math.round((vv && vv.height) || window.innerHeight);
    const inGame = !dom.screenGame.classList.contains('hidden'), inPlace = !dom.screenPlace.classList.contains('hidden');
    const board = inGame ? dom.bigBoard : inPlace ? dom.placeBoard : null;
    if (!board) { root.style.removeProperty('--bs-board'); return; }
    const wrap = document.querySelector('.bs-wrap');
    const pad = parseFloat(getComputedStyle(wrap).paddingBottom) || 16;
    const rect = board.getBoundingClientRect(), y = window.scrollY;
    const visible = el => el && el.offsetParent !== null ? el.getBoundingClientRect().bottom + y : 0;
    let below = pad;
    if (inGame) {
      const la = visible(dom.lastAction);
      if (la) below += la - (rect.bottom + y) + 10;
    } else if (getComputedStyle(board.closest('.bs-place')).display === 'flex') {
      const after = Math.max(visible(document.querySelector('.placement-actions')), visible(dom.btnReady));   // gestapelt: Aktionen + „Bereit“ liegen unter dem Feld
      if (after) below += Math.max(0, after - (rect.bottom + y)) + 10;
    }
    const avail = vh - (rect.top + y) - below;
    const px = Math.max(200, Math.floor(avail)) + 'px';
    if (root.style.getPropertyValue('--bs-board') !== px) root.style.setProperty('--bs-board', px);
  }
  let fitRaf = 0;
  const scheduleFit = () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fitBoards); };
  window.addEventListener('resize', scheduleFit);
  window.addEventListener('orientationchange', () => setTimeout(scheduleFit, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleFit);
  if (window.ResizeObserver) new ResizeObserver(scheduleFit).observe(document.querySelector('.bs-wrap'));
  scheduleFit();

  // ── Settings / Navigation ───────────────────────────────────────────
  dom.btnSettings.addEventListener('click', () => openOverlay(dom.settingsOverlay));
  dom.settingsClose.addEventListener('click', () => closeOverlay(dom.settingsOverlay));
  dom.settingsOverlay.addEventListener('click', e => { if (e.target === dom.settingsOverlay) closeOverlay(dom.settingsOverlay); });

  // Bestätigungsdialog im Spiel-Look (ersetzt Browser-confirm())
  function bsConfirm(title, text, okLabel) {
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'overlay bs-dialog';
      ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
      ov.innerHTML = `<div class="overlay-box"><h3></h3><p></p><div class="overlay-actions">
        <button class="btn btn-secondary" type="button" data-no>Abbrechen</button>
        <button class="btn btn-primary" type="button" data-yes></button></div></div>`;
      ov.querySelector('h3').textContent = title;
      ov.querySelector('p').textContent = text;
      ov.querySelector('[data-yes]').textContent = okLabel || 'OK';
      document.body.appendChild(ov);
      openOverlay(ov);
      const done = v => { document.removeEventListener('keydown', onKey); closeOverlay(ov); setTimeout(() => ov.remove(), 320); resolve(v); };
      const onKey = e => { if (e.key === 'Escape') done(false); };
      document.addEventListener('keydown', onKey);
      ov.querySelector('[data-no]').onclick = () => done(false);
      ov.querySelector('[data-yes]').onclick = () => done(true);
      ov.addEventListener('click', e => { if (e.target === ov) done(false); });
      setTimeout(() => ov.querySelector('[data-yes]').focus(), 50);
    });
  }

  document.getElementById('backBtn').addEventListener('click', async (e) => {
    const inMenu = !dom.lobby.classList.contains('hidden') && dom.screenWait.classList.contains('hidden') &&
      dom.screenPlace.classList.contains('hidden') && dom.screenGame.classList.contains('hidden');
    if (inMenu) return;                           // Startmenü → zurück zum Hub (Link)
    e.preventDefault();
    if (mode === 'online' && room) {
      const running = room.state.phase === 'playing' || room.state.phase === 'placing';
      const over = room.state.phase === 'won';
      if (!over) {
        const ok = await window.SpioniroUI.confirm(running
          ? { title: 'Partie verlassen?', text: 'Wenn du jetzt gehst, gibst du das Spiel auf.', ok: 'Aufgeben', cancel: 'Weiterspielen' }
          : { title: 'Lobby verlassen?', text: 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.', ok: 'Verlassen', cancel: 'Bleiben' });
        if (!ok) return;
      }
      try { await N.leaveRoom(room.id, playerId); } catch (_) {}
      cleanupRoom();
      return;
    }
    const finished = !dom.endOverlay.classList.contains('show') ? false : true;
    if (!dom.screenGame.classList.contains('hidden') && !finished &&
        !(await bsConfirm('Partie abbrechen?', 'Die Runde gegen den Computer wird beendet.', 'Abbrechen'))) return;
    mode = null; local = null;
    cleanupRoom();
  });

  // Test-Hook (Playwright)
  window.__bs = { get local() { return local; }, renderLocal: () => renderLocal() };

  const requestedJoin = new URLSearchParams(location.search).get('join');
  if (requestedJoin) {
    dom.inputCode.value = requestedJoin.toUpperCase();
    const go = () => joinByCode(requestedJoin);
    // Online nur mit Account: Einladungslink erst nach Anmeldung einlösen
    setTimeout(() => { if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.run(go, { invite: true }); else go(); }, 350);
  }
})();
