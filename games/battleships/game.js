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
    btnCreate: $('btnCreate'), btnJoin: $('btnJoin'), inputCode: $('inputCode'),
    btnRefresh: $('btnRefresh'), pubList: $('pubList'), btnBot: $('btnBot'),

    screenWait: $('screenWait'), waitCode: $('waitCode'), btnCopyCode: $('btnCopyCode'),
    waitPlayers: $('waitPlayers'), waitMsg: $('waitMsg'),
    btnLeaveWait: $('btnLeaveWait'), btnGoPlace: $('btnGoPlace'),

    screenPlace: $('screenPlace'), roomCode: $('roomCode'), placeStatus: $('placeStatus'),
    shipPool: $('shipPool'), placeBoard: $('placeBoard'),
    btnRotate: $('btnRotate'), btnRandom: $('btnRandom'), btnClear: $('btnClearShips'), btnReady: $('btnReady'),

    screenGame: $('screenGame'), gameCode: $('gameCode'), opponentInfo: $('opponentInfo'),
    enemyBoard: $('enemyBoard'), myBoard: $('myBoard'), enemyBadge: $('enemyBadge'),
    myBoardInfo: $('myBoardInfo'), gameStatus: $('gameStatus'), lastAction: $('lastAction'),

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

  // ── ONLINE: Lobby-Liste ─────────────────────────────────────────────
  async function refreshPublicList() {
    if (!N || !N.available()) {
      dom.pubList.innerHTML = '<div class="pub-empty">Online nicht verfügbar.</div>';
      return;
    }
    dom.pubList.innerHTML = '<div class="pub-empty">Lade…</div>';
    let rows;
    try { rows = await N.listPublic(); }
    catch (e) { dom.pubList.innerHTML = '<div class="pub-empty">Fehler: ' + escapeHtml(e.message) + '</div>'; return; }
    if (!rows || !rows.length) {
      dom.pubList.innerHTML = '<div class="pub-empty">Keine offenen Räume. Erstelle einen!</div>';
      return;
    }
    dom.pubList.innerHTML = rows.map(r => `
      <div class="pub-item" data-code="${escapeHtml(r.code)}">
        <div class="code">${escapeHtml(r.code)}</div>
        <div class="info">${r.seats_used}/2 Spieler</div>
      </div>`).join('');
  }
  dom.btnRefresh.addEventListener('click', refreshPublicList);
  const pubListTimer = setInterval(() => { if (!room && mode !== 'local') refreshPublicList(); }, 12000);
  refreshPublicList();

  dom.lobby.addEventListener('click', e => {
    const item = e.target.closest('.pub-item');
    if (item) joinByCode(item.dataset.code);
  });

  dom.btnCreate.addEventListener('click', async () => {
    if (!N || !N.available()) { toast('Online nicht verfügbar', 'danger'); return; }
    try {
      const { roomId, code } = await N.createRoom({ isPublic: true, playerId, playerName });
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
    refreshPublicList();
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

  // ── PLACEMENT ───────────────────────────────────────────────────────
  function renderPlacement() {
    hide(dom.screenWait); hide(dom.screenGame);
    show(dom.screenPlace);
    dom.roomCode.textContent = mode === 'local' ? 'BOT' : room.code;

    const me = mode === 'local' ? null : myPlayer();
    const meReady = mode === 'local' ? false : !!(me && me.ready);

    if (mode === 'online') {
      const opp = opponent();
      if (meReady) dom.placeStatus.textContent = opp && opp.ready ? 'Startet…' : 'Warte auf ' + (opp ? opp.name : 'Gegner') + '…';
      else dom.placeStatus.textContent = 'Platziere deine Flotte.';
    } else {
      dom.placeStatus.textContent = 'Platziere deine Flotte gegen den Computer.';
    }

    if (meReady) {
      dom.shipPool.innerHTML = '<div style="padding:8px;color:var(--muted);font-size:12px;">Du bist bereit ✓ – warte auf Gegner.</div>';
      dom.btnReady.disabled = true; dom.btnReady.textContent = '✓ Bereit';
    } else {
      renderShipPool();
      dom.btnReady.disabled = placement.ships.length !== E.FLEET.length;
      dom.btnReady.textContent = 'Bereit ✓ (' + placement.ships.length + '/' + E.FLEET.length + ')';
    }
    renderPlaceBoard(meReady);
  }

  function renderShipPool() {
    const curDef = E.FLEET[placement.activeIdx];
    if (!curDef || placement.ships.some(s => s.name === curDef.name)) {
      const next = E.FLEET.findIndex(d => !placement.ships.some(s => s.name === d.name));
      placement.activeIdx = next >= 0 ? next : -1;
    }
    dom.shipPool.innerHTML = '';
    E.FLEET.forEach((def, idx) => {
      const placed = placement.ships.some(s => s.name === def.name);
      const active = idx === placement.activeIdx && !placed;
      const chip = document.createElement('div');
      chip.className = 'ship-chip' + (active ? ' active' : '') + (placed ? ' placed' : '');
      const cells = Array(def.length).fill('<span></span>').join('');
      chip.innerHTML = `<span class="len">${cells}</span><span>${escapeHtml(def.name)} (${def.length})</span>`;
      chip.addEventListener('click', () => {
        if (placed) return;
        placement.activeIdx = idx; renderShipPool(); renderPlaceBoard(false);
      });
      dom.shipPool.appendChild(chip);
    });
  }

  let _hoverCell = null;
  function renderPlaceBoard(locked) {
    dom.placeBoard.innerHTML = '';
    dom.placeBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.placeBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    for (let r = 0; r < 10; r++) {
      dom.placeBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        if (placement.ships.some(s => s.cells.some(([sr, sc]) => sr === r && sc === c))) cell.classList.add('ship');
        if (!locked && _hoverCell) {
          const activeDef = E.FLEET[placement.activeIdx];
          if (activeDef && !placement.ships.some(s => s.name === activeDef.name)) {
            const cells = E.shipCells(_hoverCell[0], _hoverCell[1], activeDef.length, placement.orient);
            if (cells && cells.some(([rr, cc]) => rr === r && cc === c)) {
              const valid = E.canPlace(placement.ships, _hoverCell[0], _hoverCell[1], activeDef.length, placement.orient);
              cell.classList.add(valid ? 'preview' : 'preview-bad');
            }
          }
        }
        if (locked) {
          cell.classList.add('disabled');
        } else {
          cell.addEventListener('mouseenter', () => { _hoverCell = [r, c]; renderPlaceBoard(false); });
          cell.addEventListener('mouseleave', () => { _hoverCell = null; renderPlaceBoard(false); });
          cell.addEventListener('click', () => clickPlace(r, c));
        }
        dom.placeBoard.appendChild(cell);
      }
    }
  }

  function clickPlace(r, c) {
    const activeDef = E.FLEET[placement.activeIdx];
    if (!activeDef) return;
    if (placement.ships.some(s => s.name === activeDef.name)) { toast('Schon platziert.', 'danger'); return; }
    if (!E.canPlace(placement.ships, r, c, activeDef.length, placement.orient)) { toast('Passt hier nicht.', 'danger'); return; }
    placement.ships.push({
      name: activeDef.name, length: activeDef.length,
      cells: E.shipCells(r, c, activeDef.length, placement.orient), hits: [], orient: placement.orient,
    });
    const next = E.FLEET.findIndex(d => !placement.ships.some(s => s.name === d.name));
    if (next >= 0) placement.activeIdx = next;
    renderPlacement();
  }

  dom.btnRotate.addEventListener('click', () => {
    placement.orient = placement.orient === 'h' ? 'v' : 'h';
    renderPlaceBoard(false);
    toast('Orientierung: ' + (placement.orient === 'h' ? 'horizontal' : 'vertikal'));
  });
  dom.btnRandom.addEventListener('click', () => {
    placement.ships = E.randomFleet(); placement.activeIdx = E.FLEET.length - 1; renderPlacement();
  });
  dom.btnClear.addEventListener('click', () => {
    placement.ships = []; placement.activeIdx = 0; renderPlacement();
  });
  dom.btnReady.addEventListener('click', async () => {
    if (placement.ships.length !== E.FLEET.length) { toast('Erst alle Schiffe platzieren!', 'danger'); return; }
    if (mode === 'local') { startLocalGame(); return; }
    // Online: Schiffe (nur cells/name) geheim ablegen via place-RPC.
    const ships = placement.ships.map(s => ({ name: s.name, cells: s.cells }));
    try {
      const v = await N.place(room.id, playerId, ships);
      if (room) room.version = v;
      // Eigene Flotte lokal sichern → bei Reload im selben Browser wiederherstellbar.
      try { localStorage.setItem('battleShips:' + room.id, JSON.stringify(placement.ships)); } catch (_) {}
      toast('Bereit ✓', 'success');
      renderPlacement(); // zeigt „warte auf Gegner"
    } catch (e) { toast('Fehler: ' + (e.message || e), 'danger'); }
  });

  // ── SPIEL (online) ──────────────────────────────────────────────────
  function renderGame() {
    localPlacingActive = false;
    hide(dom.screenWait); hide(dom.screenPlace);
    show(dom.screenGame);
    dom.gameCode.textContent = room.code;
    const me = myPlayer(), opp = opponent(), s = room.state;
    if (opp) dom.opponentInfo.textContent = 'Gegner: ' + opp.name;
    const myTurn = s.turnIdx === myIdx();

    dom.enemyBadge.className = 'badge ' + (myTurn ? 'turn' : 'wait');
    dom.enemyBadge.textContent = myTurn ? 'Du bist dran' : 'Warte';
    dom.myBoardInfo.textContent = opp ? (opp.sunk || 0) + '/' + E.FLEET.length + ' meiner Schiffe versenkt' : '';

    dom.gameStatus.className = 'status' + (myTurn ? ' turn' : '');
    dom.gameStatus.textContent = myTurn ? '🎯 Klick auf das Gegner-Feld' : 'Warte – ' + (opp ? opp.name : 'Gegner') + ' ist dran…';

    if (s.lastShot) {
      const who = s.lastShot.shooterId === playerId ? 'Du' : (opp ? opp.name : 'Gegner');
      const res = s.lastShot.hit ? (s.lastShot.sunk ? '🔥 versenkt!' : '💥 Treffer!') : '🌊 daneben';
      dom.lastAction.classList.remove('hidden');
      dom.lastAction.textContent = `${who} → ${coordLabel(s.lastShot.r, s.lastShot.c)}: ${res}`;
    } else dom.lastAction.classList.add('hidden');

    renderEnemyBoardOnline(); renderMyBoardOnline();
  }

  // Gegner-Feld: meine eigenen Schüsse (shots) + ggf. Klick zum Feuern.
  function renderEnemyBoardOnline() {
    dom.enemyBoard.innerHTML = '';
    dom.enemyBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.enemyBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    const me = myPlayer();
    const myShots = (me && me.shots) || [];
    const myTurn = room.state.turnIdx === myIdx();
    for (let r = 0; r < 10; r++) {
      dom.enemyBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div'); cell.className = 'cell';
        const shot = myShots.find(sh => sh.r === r && sh.c === c);
        if (shot) {
          cell.classList.add(shot.hit ? 'hit' : 'miss');
        } else if (myTurn && room.state.phase === 'playing') {
          cell.addEventListener('click', () => fireAt(r, c));
        } else {
          cell.classList.add('disabled');
        }
        dom.enemyBoard.appendChild(cell);
      }
    }
  }

  // Mein Feld: meine Schiffe (kenne ich) + gegnerische Schüsse auf mich.
  function renderMyBoardOnline() {
    dom.myBoard.innerHTML = '';
    dom.myBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.myBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    const opp = opponent();
    const oppShots = (opp && opp.shots) || [];
    const myShips = placement.ships; // kenne ich lokal
    for (let r = 0; r < 10; r++) {
      dom.myBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div'); cell.className = 'cell disabled';
        if (myShips.some(s => s.cells.some(([sr, sc]) => sr === r && sc === c))) cell.classList.add('ship');
        const shot = oppShots.find(sh => sh.r === r && sh.c === c);
        if (shot) cell.classList.add(shot.hit ? 'hit' : 'miss');
        dom.myBoard.appendChild(cell);
      }
    }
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
    const s = room.state;
    const iWon = s.winner === playerId;
    const opp = opponent();
    show(dom.screenGame); hide(dom.screenWait); hide(dom.screenPlace);
    dom.gameStatus.className = 'status ' + (iWon ? 'win' : 'lose');
    dom.gameStatus.textContent = iWon ? '🏆 Du hast gewonnen!' : '💀 Du hast verloren.';
    dom.enemyBadge.className = 'badge wait'; dom.enemyBadge.textContent = 'Ende';
    if (opp) dom.opponentInfo.textContent = 'Gegner: ' + opp.name;
    // reveal: gegnerische Schiffe einzeichnen
    renderEnemyBoardReveal(); renderMyBoardOnline();
    dom.endTitle.textContent = iWon ? '🏆 Gewonnen!' : '💀 Verloren';
    dom.endText.textContent = iWon ? 'Du hast alle Schiffe deines Gegners versenkt!' : 'Dein Gegner hat alle deine Schiffe versenkt.';
    openOverlay(dom.endOverlay);
    if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext({ finished: true });
  }
  function renderEnemyBoardReveal() {
    dom.enemyBoard.innerHTML = '';
    dom.enemyBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.enemyBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    const me = myPlayer(), opp = opponent();
    const myShots = (me && me.shots) || [];
    const reveal = (room.state.reveal && opp) ? (room.state.reveal[opp.id] || []) : [];
    for (let r = 0; r < 10; r++) {
      dom.enemyBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div'); cell.className = 'cell disabled';
        const onShip = reveal.some(s => (s.cells || []).some(([sr, sc]) => sr === r && sc === c));
        if (onShip) cell.classList.add('ship');
        const shot = myShots.find(sh => sh.r === r && sh.c === c);
        if (shot) cell.classList.add(shot.hit ? 'hit' : 'miss');
        dom.enemyBoard.appendChild(cell);
      }
    }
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
    hide(dom.screenPlace); show(dom.screenGame);
    dom.gameCode.textContent = 'BOT';
    dom.opponentInfo.textContent = 'Gegner: Computer';
    renderLocal();
    if (local.turn === 'bot') setTimeout(botMove, 700);
  }

  function renderLocal() {
    if (!local) return;
    const myTurn = local.turn === 'me' && !local.over;
    dom.enemyBadge.className = 'badge ' + (myTurn ? 'turn' : 'wait');
    dom.enemyBadge.textContent = local.over ? 'Ende' : (myTurn ? 'Du bist dran' : 'Computer…');
    const botSunk = local.botShips.filter(s => s.hits.length >= s.length).length;
    dom.myBoardInfo.textContent = local.myShips.filter(s => s.hits.length >= s.length).length + '/' + E.FLEET.length + ' meiner Schiffe versenkt';

    if (local.over) {
      dom.gameStatus.className = 'status ' + (local.winner === 'me' ? 'win' : 'lose');
      dom.gameStatus.textContent = local.winner === 'me' ? '🏆 Du hast gewonnen!' : '💀 Der Computer gewinnt.';
    } else {
      dom.gameStatus.className = 'status' + (myTurn ? ' turn' : '');
      dom.gameStatus.textContent = myTurn ? '🎯 Klick auf das Gegner-Feld' : 'Computer ist dran…';
    }
    renderLocalEnemyBoard(); renderLocalMyBoard();

    if (local.over) {
      dom.endTitle.textContent = local.winner === 'me' ? '🏆 Gewonnen!' : '💀 Verloren';
      dom.endText.textContent = local.winner === 'me' ? 'Du hast die Computer-Flotte versenkt!' : 'Der Computer hat deine Flotte versenkt.';
      openOverlay(dom.endOverlay);
    }
  }

  function renderLocalEnemyBoard() {
    dom.enemyBoard.innerHTML = '';
    dom.enemyBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.enemyBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    const myTurn = local.turn === 'me' && !local.over;
    for (let r = 0; r < 10; r++) {
      dom.enemyBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div'); cell.className = 'cell';
        const shot = local.myShots.find(s => s.r === r && s.c === c);
        const onSunk = local.over && local.botShips.some(s => s.hits.length >= s.length && s.cells.some(([sr, sc]) => sr === r && sc === c));
        if (shot) cell.classList.add(shot.hit ? 'hit' : 'miss');
        else if (local.over && onSunk) cell.classList.add('ship');
        else if (myTurn) cell.addEventListener('click', () => localFire(r, c));
        else cell.classList.add('disabled');
        dom.enemyBoard.appendChild(cell);
      }
    }
  }
  function renderLocalMyBoard() {
    dom.myBoard.innerHTML = '';
    dom.myBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.myBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    for (let r = 0; r < 10; r++) {
      dom.myBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div'); cell.className = 'cell disabled';
        if (local.myShips.some(s => s.cells.some(([sr, sc]) => sr === r && sc === c))) cell.classList.add('ship');
        const shot = local.botShots.find(s => s.r === r && s.c === c);
        if (shot) cell.classList.add(shot.hit ? 'hit' : 'miss');
        dom.myBoard.appendChild(cell);
      }
    }
  }

  function localFire(r, c) {
    if (local.turn !== 'me' || local.over) return;
    if (local.myShots.some(s => s.r === r && s.c === c)) { toast('Schon geschossen.', 'danger'); return; }
    const res = E.fire(local.botShips, r, c);
    local.myShots.push({ r, c, hit: res.hit });
    if (res.allSunk) { local.over = true; local.winner = 'me'; renderLocal(); return; }
    if (!res.hit) { local.turn = 'bot'; renderLocal(); setTimeout(botMove, 700); }
    else renderLocal();
  }

  function botMove() {
    if (!local || local.over || local.turn !== 'bot') return;
    // einfache KI: zufälliges ungeschossenes Feld; nach Treffer Nachbarfelder bevorzugen
    let target = botPickTarget();
    const res = E.fire(local.myShips, target.r, target.c);
    local.botShots.push({ r: target.r, c: target.c, hit: res.hit });
    if (res.allSunk) { local.over = true; local.winner = 'bot'; renderLocal(); return; }
    if (res.hit) { renderLocal(); setTimeout(botMove, 700); } // nochmal dran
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
    setTimeout(() => joinByCode(requestedJoin), 350);
  }
})();
