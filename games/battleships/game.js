/**
 * game.js – Schiffe versenken (v2).
 *
 * Einheitliches Online/Offline-Muster (siehe Vault „Online-Offline-System"):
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

    screenWait: $('screenWait'), waitCode: $('waitCode'), btnCopyCode: $('btnCopyCode'),
    waitPlayers: $('waitPlayers'), waitMsg: $('waitMsg'),
    btnLeaveWait: $('btnLeaveWait'), btnGoPlace: $('btnGoPlace'),

    screenPlace: $('screenPlace'), roomCode: $('roomCode'), placeStatus: $('placeStatus'),
    shipPool: $('shipPool'), placeBoard: $('placeBoard'), orientLabel: $('orientLabel'),
    btnRotate: $('btnRotate'), btnRandom: $('btnRandom'), btnClear: $('btnClearShips'), btnReady: $('btnReady'),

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
    // Eigene Flotte aus vorherigem Besuch wiederherstellen (Reload während Spiel).
    try {
      const saved = localStorage.getItem('battleShips:' + roomId);
      if (saved) placement.ships = JSON.parse(saved) || [];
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
    if (s.phase === 'lobby') renderWait();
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

    let html = '';
    for (const p of players) {
      const isMe = p.id === playerId;
      const tags = [];
      if (isMe) tags.push('<span class="wp-tag you">Du</span>');
      if (players.indexOf(p) === 0) tags.push('<span class="wp-tag">Host</span>');
      html += `<div class="wp-row">
        <div class="wp-dot" style="background:${isMe ? 'var(--accent)' : 'var(--muted)'}"></div>
        <input class="wp-name-input" data-pid="${escapeHtml(p.id)}" value="${escapeHtml(p.name)}" maxlength="14" ${isMe ? '' : 'disabled'}>
        ${tags.join('')}
      </div>`;
    }
    if (players.length < 2) {
      html += `<div class="wp-row" style="opacity:.55;">
        <div class="wp-dot" style="background:var(--muted)"></div>
        <span style="color:var(--muted);font-weight:600;">Warte auf 2. Spieler…</span>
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

  dom.btnCopyCode.addEventListener('click', () => {
    if (!room) return;
    try { navigator.clipboard.writeText(room.code); toast('Code kopiert', 'success'); } catch (_) {}
  });
  dom.btnLeaveWait.addEventListener('click', async () => {
    if (room) { try { await N.leaveRoom(room.id, playerId); } catch (_) {} }
    cleanupRoom();
  });
  // „Schiffe platzieren →": lokal in placing wechseln (Phase im State bleibt
  // 'lobby', bis beide platziert haben → place-RPC schaltet auf 'playing').
  let localPlacingActive = false;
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
  function orientOf(ship) {
    if (ship.orient) return ship.orient;
    const cs = ship.cells || [];
    return cs.length > 1 && cs[0][0] === cs[1][0] ? 'h' : 'v';
  }
  function segClass(ship, r, c) {
    const o = orientOf(ship);
    const cs = (ship.cells || []).slice().sort((a, b) => (o === 'h' ? a[1] - b[1] : a[0] - b[0]));
    const i = cs.findIndex(([sr, sc]) => sr === r && sc === c);
    if (i === 0) return o === 'h' ? 'seg-l' : 'seg-t';
    if (i === cs.length - 1) return o === 'h' ? 'seg-r' : 'seg-b';
    return 'seg-mid';
  }
  function isSunk(ship, shots) {
    const hits = new Set((shots || []).filter(s => s.hit).map(s => key(s.r, s.c)));
    return (ship.cells || []).every(([r, c]) => hits.has(key(r, c)));
  }

  /**
   * Zeichnet ein Brett. o: { size:'big'|'mini', ships, shots, fresh:Set, target, placing,
   *   preview:{cells,ok}, justPlaced, pickable, onCell(r,c,el) }
   */
  function drawBoard(el, o) {
    const big = o.size === 'big';
    el.className = 'board ' + (big ? 'big' : 'mini') + (o.target ? ' is-target' : '') + (o.placing ? ' placing' : '');
    const shipAt = new Map();
    (o.ships || []).forEach(s => (s.cells || []).forEach(([r, c]) => shipAt.set(key(r, c), s)));
    const shotAt = new Map();
    (o.shots || []).forEach(s => shotAt.set(key(s.r, s.c), s));
    const sunk = new Set();
    (o.ships || []).forEach(s => { if (isSunk(s, o.shots)) (s.cells || []).forEach(([r, c]) => sunk.add(key(r, c))); });
    const prev = new Map();
    if (o.preview) o.preview.cells.forEach(([r, c]) => prev.set(key(r, c), o.preview.ok));
    let h = '';
    if (big) {
      h += '<div class="axis"></div>';
      for (let c = 0; c < 10; c++) h += `<div class="axis">${String.fromCharCode(65 + c)}</div>`;
    }
    for (let r = 0; r < 10; r++) {
      if (big) h += `<div class="axis">${r + 1}</div>`;
      for (let c = 0; c < 10; c++) {
        const k = key(r, c), ship = shipAt.get(k), shot = shotAt.get(k);
        const cls = ['cell'];
        if (ship) cls.push('ship', segClass(ship, r, c));
        if (shot) cls.push(shot.hit ? 'hit' : 'miss');
        if (shot && shot.hit && sunk.has(k)) cls.push('sunk');
        if (prev.has(k)) cls.push(prev.get(k) ? 'preview' : 'preview-bad');
        if (o.fresh && o.fresh.has(k)) cls.push('fresh');
        if (o.target && !shot) cls.push('open');
        if (ship && o.justPlaced && ship.name === o.justPlaced) cls.push('just-placed');
        if (ship && o.pickable) cls.push('pickable');
        h += `<div class="${cls.join(' ')}" data-r="${r}" data-c="${c}"></div>`;
      }
    }
    el.innerHTML = h;
    el.onclick = o.onCell ? (e => {
      const t = e.target.closest('.cell'); if (!t) return;
      o.onCell(Number(t.dataset.r), Number(t.dataset.c), t);
    }) : null;
  }

  // ── PLACEMENT ───────────────────────────────────────────────────────
  let placePreview = null;          // {r,c} – wo die Vorschau steht
  let justPlaced = null;
  let placeLocked = false;

  function renderPlacement() {
    hide(dom.screenWait); hide(dom.screenGame);
    show(dom.screenPlace);
    dom.roomCode.textContent = mode === 'local' ? 'BOT' : room.code;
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
    if (meReady) {
      dom.shipPool.innerHTML = '<div class="bs-hint">Du bist bereit – warte auf den Gegner.</div>';
      dom.btnReady.disabled = true; dom.btnReady.textContent = 'Bereit';
    } else {
      renderShipPool();
      dom.btnReady.disabled = placement.ships.length !== FLEET_N;
      dom.btnReady.textContent = placement.ships.length === FLEET_N ? 'Bereit – los geht’s!' : 'Bereit (' + placement.ships.length + '/' + FLEET_N + ')';
    }
    dom.btnRotate.classList.toggle('is-v', placement.orient === 'v');
    if (dom.orientLabel) dom.orientLabel.textContent = placement.orient === 'h' ? 'waagerecht' : 'senkrecht';
    renderPlaceBoard();
  }

  function activeDef() {
    const d = E.FLEET[placement.activeIdx];
    return d && !placement.ships.some(s => s.name === d.name) ? d : null;
  }
  function selectNextFree() {
    const next = E.FLEET.findIndex(d => !placement.ships.some(s => s.name === d.name));
    placement.activeIdx = next;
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
      chip.setAttribute('aria-label', def.name + ', Länge ' + def.length + (placed ? ', platziert' : ''));
      chip.innerHTML = `<span class="hull">${'<i></i>'.repeat(def.length)}</span><span>${escapeHtml(def.name)}</span>`;
      chip.addEventListener('pointerdown', e => startChipDrag(e, idx));
      dom.shipPool.appendChild(chip);
    });
  }

  function previewFor(r, c) {
    const def = activeDef(); if (!def || r == null) return null;
    const cells = [];
    for (let i = 0; i < def.length; i++) {
      const rr = placement.orient === 'v' ? r + i : r, cc = placement.orient === 'h' ? c + i : c;
      if (rr >= 0 && rr < 10 && cc >= 0 && cc < 10) cells.push([rr, cc]);
    }
    return { cells, ok: E.canPlace(placement.ships, r, c, def.length, placement.orient) };
  }

  function renderPlaceBoard() {
    drawBoard(dom.placeBoard, {
      size: 'big', ships: placement.ships, shots: [], placing: !placeLocked, pickable: !placeLocked,
      preview: placeLocked || !placePreview ? null : previewFor(placePreview.r, placePreview.c),
      justPlaced, onCell: placeLocked ? null : onPlaceCell,
    });
    justPlaced = null;
  }

  function tryPlace(r, c) {
    const def = activeDef();
    if (!def) return false;
    if (!E.canPlace(placement.ships, r, c, def.length, placement.orient)) {
      dom.placeBoard.classList.remove('shake'); void dom.placeBoard.offsetWidth; dom.placeBoard.classList.add('shake');
      toast('Passt hier nicht – drehen oder woanders hin.', 'danger'); sfx('error');
      return false;
    }
    placement.ships.push({ name: def.name, length: def.length, cells: E.shipCells(r, c, def.length, placement.orient), hits: [], orient: placement.orient });
    justPlaced = def.name; placePreview = null;
    sfx('card'); buzz(12);
    selectNextFree();
    renderPlacement();
    return true;
  }

  function onPlaceCell(r, c) {
    if (dragState && dragState.moved) return;          // Drag hat schon platziert
    const hitShip = placement.ships.find(s => s.cells.some(([sr, sc]) => sr === r && sc === c));
    if (hitShip) {                                      // Schiff wieder aufnehmen → neu platzieren
      placement.ships = placement.ships.filter(s => s !== hitShip);
      placement.activeIdx = E.FLEET.findIndex(d => d.name === hitShip.name);
      placement.orient = orientOf(hitShip);
      const first = hitShip.cells.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
      placePreview = { r: first[0], c: first[1] };
      sfx('pop'); toast(hitShip.name + ' aufgenommen – tippe, wo es hin soll.');
      renderPlacement();
      return;
    }
    if (!activeDef()) { toast('Alle Schiffe platziert – tippe eines an, um es zu verschieben.'); return; }
    tryPlace(r, c);
  }

  // Maus: Vorschau beim Überfahren
  dom.placeBoard.addEventListener('pointermove', e => {
    if (placeLocked || e.pointerType !== 'mouse' || dragState) return;
    const t = e.target.closest && e.target.closest('.cell'); if (!t) return;
    const r = Number(t.dataset.r), c = Number(t.dataset.c);
    if (placePreview && placePreview.r === r && placePreview.c === c) return;
    placePreview = { r, c }; renderPlaceBoard();
  });
  dom.placeBoard.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'mouse' || dragState) return;
    placePreview = null; renderPlaceBoard();
  });

  // Ziehen aus der Flotte aufs Feld (Finger + Maus)
  let dragState = null;
  function startChipDrag(e, idx) {
    if (placeLocked) return;
    const def = E.FLEET[idx];
    if (placement.ships.some(s => s.name === def.name)) {   // platziertes Schiff → zum Verschieben aufnehmen
      const ship = placement.ships.find(s => s.name === def.name);
      placement.ships = placement.ships.filter(s => s !== ship);
      placement.orient = orientOf(ship);
    }
    placement.activeIdx = idx;
    renderPlacement();
    dragState = { x: e.clientX, y: e.clientY, moved: false, ghost: null, id: e.pointerId };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd, { once: true });
    window.addEventListener('pointercancel', onDragEnd, { once: true });
  }
  function onDragMove(e) {
    if (!dragState || e.pointerId !== dragState.id) return;
    if (!dragState.moved && Math.hypot(e.clientX - dragState.x, e.clientY - dragState.y) < 8) return;
    const def = activeDef(); if (!def) return;
    if (!dragState.moved) {
      dragState.moved = true;
      const g = document.createElement('div');
      g.className = 'bs-drag-ghost' + (placement.orient === 'v' ? ' v' : '');
      g.innerHTML = '<i></i>'.repeat(def.length);
      document.body.appendChild(g);
      dragState.ghost = g;
    }
    dragState.ghost.style.left = e.clientX + 'px';
    dragState.ghost.style.top = e.clientY + 'px';
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const cell = under && under.closest && under.closest('#placeBoard .cell');
    const next = cell ? { r: Number(cell.dataset.r), c: Number(cell.dataset.c) } : null;
    if ((next && placePreview && next.r === placePreview.r && next.c === placePreview.c) || (!next && !placePreview)) return;
    placePreview = next; renderPlaceBoard();
  }
  function onDragEnd() {
    window.removeEventListener('pointermove', onDragMove);
    const st = dragState;
    if (st && st.ghost) st.ghost.remove();
    if (st && st.moved && placePreview) tryPlace(placePreview.r, placePreview.c);
    else if (st && st.moved) { placePreview = null; renderPlaceBoard(); }
    setTimeout(() => { dragState = null; }, 0);
  }

  function rotate() {
    placement.orient = placement.orient === 'h' ? 'v' : 'h';
    sfx('flip');
    renderPlacement();
  }
  dom.btnRotate.addEventListener('click', rotate);
  document.addEventListener('keydown', e => {
    if ((e.key === 'r' || e.key === 'R') && !dom.screenPlace.classList.contains('hidden') && !/INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) rotate();
  });
  dom.btnRandom.addEventListener('click', () => {
    placement.ships = E.randomFleet().map(s => ({ ...s, orient: orientOf(s) }));
    placement.activeIdx = -1; placePreview = null; sfx('whoosh');
    renderPlacement();
  });
  dom.btnClear.addEventListener('click', () => {
    placement.ships = []; placement.activeIdx = 0; placePreview = null;
    renderPlacement();
  });
  dom.btnReady.addEventListener('click', async () => {
    if (placement.ships.length !== FLEET_N) { toast('Erst alle Schiffe platzieren!', 'danger'); return; }
    if (mode === 'local') { startLocalGame(); return; }
    // Online: Schiffe (nur cells/name) geheim ablegen via place-RPC.
    const ships = placement.ships.map(s => ({ name: s.name, cells: s.cells }));
    try {
      const v = await N.place(room.id, playerId, ships);
      if (room) room.version = v;
      // Eigene Flotte lokal sichern → bei Reload im selben Browser wiederherstellbar.
      try { localStorage.setItem('battleShips:' + room.id, JSON.stringify(placement.ships)); } catch (_) {}
      toast('Bereit!', 'success');
      renderPlacement(); // zeigt „warte auf Gegner"
    } catch (e) { toast('Fehler: ' + (e.message || e), 'danger'); }
  });

  // ── SPIEL: großes Feld = wo gerade gespielt wird, klein = das andere ─
  let bigKind = null, holdUntil = 0, holdTimer = 0, lastShotKey = '', endShown = false;
  const seen = { enemy: new Set(), mine: new Set() };
  function resetBattleView() {
    bigKind = null; holdUntil = 0; clearTimeout(holdTimer); lastShotKey = ''; endShown = false;
    seen.enemy.clear(); seen.mine.clear();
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
        myLeft: FLEET_N - sunkCount(local.myShips), enemyLeft: FLEET_N - sunkCount(local.botShips),
        lastShot: local.lastShot || null, fire: localFire,
      };
    }
    const s = room.state, me = myPlayer(), opp = opponent();
    return {
      over: s.phase === 'won', iWon: s.winner === playerId, myTurn: s.phase === 'playing' && s.turnIdx === myIdx(),
      oppName: opp ? opp.name : 'Gegner', myShips: placement.ships, myShots: (me && me.shots) || [], incoming: (opp && opp.shots) || [],
      enemyReveal: s.phase === 'won' && s.reveal && opp ? (s.reveal[opp.id] || []) : [],
      myLeft: FLEET_N - ((opp && opp.sunk) || 0), enemyLeft: FLEET_N - ((me && me.sunk) || 0),
      lastShot: s.lastShot ? { ...s.lastShot, mine: s.lastShot.shooterId === playerId } : null, fire: fireAt,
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
    const wantBig = m.over ? 'enemy' : (m.myTurn ? 'enemy' : 'mine');
    let showBig = wantBig;
    if (bigKind === null) {
      // Erstes Bild (z. B. nach Reload): nichts nachanimieren
      freshEnemy.clear(); freshMine.clear();
    } else if (bigKind !== wantBig && !m.over) {
      const onCurrent = bigKind === 'enemy' ? freshEnemy.size : freshMine.size;
      if (onCurrent || holdUntil > now) {
        // Erst das Ergebnis des letzten Schusses zeigen, dann die Felder tauschen.
        showBig = bigKind;
        if (!(holdUntil > now)) {
          holdUntil = now + 1150;
          clearTimeout(holdTimer);
          holdTimer = setTimeout(() => { holdUntil = 0; if (dom.screenGame && !dom.screenGame.classList.contains('hidden')) renderBattle(); }, 1150);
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

    const enemyView = { ships: m.enemyReveal, shots: m.myShots, fresh: freshEnemy };
    const mineView = { ships: m.myShips, shots: m.incoming, fresh: freshMine };
    const bigView = showBig === 'enemy' ? enemyView : mineView;
    const miniView = showBig === 'enemy' ? mineView : enemyView;
    const canFire = showBig === 'enemy' && m.myTurn && !m.over && !holding;
    drawBoard(dom.bigBoard, { ...bigView, size: 'big', target: canFire, onCell: canFire ? ((r, c, el) => { if (el.classList.contains('open')) m.fire(r, c); }) : null });
    drawBoard(dom.miniBoard, { ...miniView, size: 'mini', fresh: null });
    dom.bigTitle.textContent = showBig === 'enemy' ? 'Feld von ' + m.oppName : 'Dein Feld';
    dom.miniTitle.textContent = showBig === 'enemy' ? 'Dein Feld' : 'Feld von ' + m.oppName;
    dom.enemyBadge.className = 'badge' + (canFire ? ' turn' : '');
    dom.enemyBadge.textContent = m.over ? 'Ende' : (canFire ? 'Zielen!' : (showBig === 'mine' ? 'Gegner zielt …' : 'Warte …'));

    if (bigKind !== null && bigKind !== showBig) {
      [dom.bigWrap, dom.miniWrap].forEach(w => { w.classList.remove('swap'); void w.offsetWidth; w.classList.add('swap'); });
      sfx('whoosh');
    }
    bigKind = showBig;
    (m.myShots || []).forEach(s => seen.enemy.add(key(s.r, s.c)));
    (m.incoming || []).forEach(s => seen.mine.add(key(s.r, s.c)));

    // Letzter Schuss: Einblendung + Ton
    const ls = m.lastShot;
    const lsKey = ls ? [ls.mine ? 'me' : 'opp', ls.r, ls.c].join(':') : '';
    if (ls && lsKey !== lastShotKey && (freshEnemy.size || freshMine.size)) {
      if (ls.sunk) { burst('Versenkt!', 'sunk'); sfx('special'); buzz([30, 40, 60]); }
      else if (ls.hit) { burst('Treffer!'); sfx('card'); buzz(25); }
      else { sfx('flip'); }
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
      setTimeout(() => openOverlay(dom.endOverlay), 900);
    }
  }

  // ── SPIEL (online) ──────────────────────────────────────────────────
  function renderGame() {
    localPlacingActive = false;
    dom.gameCode.textContent = room.code;
    const opp = opponent();
    if (opp) dom.opponentInfo.textContent = 'Gegner: ' + opp.name;
    renderBattle();
  }

  async function fireAt(r, c) {
    if (!room || room.state.turnIdx !== myIdx()) { toast('Nicht dein Zug', 'danger'); return; }
    try {
      const res = await N.fire(room.id, playerId, r, c);
      if (room) room.version = res.version;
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
    if (opp) dom.opponentInfo.textContent = 'Gegner: ' + opp.name;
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
    placement = { ships: [], activeIdx: 0, orient: 'h' };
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
    dom.gameCode.textContent = 'BOT';
    dom.opponentInfo.textContent = 'Gegner: Computer';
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

  // ── Settings / Navigation ───────────────────────────────────────────
  dom.btnSettings.addEventListener('click', () => openOverlay(dom.settingsOverlay));
  dom.settingsClose.addEventListener('click', () => closeOverlay(dom.settingsOverlay));
  dom.settingsOverlay.addEventListener('click', e => { if (e.target === dom.settingsOverlay) closeOverlay(dom.settingsOverlay); });

  document.getElementById('backBtn').addEventListener('click', async (e) => {
    if (mode === 'online' && room && (room.state.phase === 'playing' || room.state.phase === 'placing')) {
      if (!confirm('Wirklich verlassen? Du gibst das Spiel auf.')) { e.preventDefault(); return; }
      try { await N.leaveRoom(room.id, playerId); } catch (_) {}
    }
  });

  const requestedJoin = new URLSearchParams(location.search).get('join');
  if (requestedJoin) {
    dom.inputCode.value = requestedJoin.toUpperCase();
    const go = () => joinByCode(requestedJoin);
    // Online nur mit Account: Einladungslink erst nach Anmeldung einlösen
    setTimeout(() => { if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.run(go, { invite: true }); else go(); }, 350);
  }
})();
