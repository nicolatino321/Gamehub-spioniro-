/**
 * game.js – Schiffe versenken Online-UI.
 *
 * Phasen
 *   'lobby'    – Spieler wählt Name + erstellt/joint Raum
 *   'placing'  – Beide Spieler platzieren ihre Schiffe, klicken "Bereit"
 *   'playing'  – Abwechselnd schießen
 *   'won'      – Spiel zu Ende
 *
 * State pro Spieler im DB-state.players:
 *   { id, name, ready, ships:[{name,length,cells,hits,orient}], hits:[[r,c]], misses:[[r,c]], lastSeen }
 *   - ships sind die EIGENEN Schiffe (mit Treffern markiert)
 *   - hits/misses sind Schüsse auf den GEGNER
 */
(function () {
  'use strict';

  const E = window.BattleEngine;
  const N = window.BattleNet;

  // Fehler sichtbar machen
  window.addEventListener('error', e => {
    console.error('[Battle]', e.message);
    toast('Fehler: ' + e.message, 'danger');
  });

  if (!E || !N) {
    document.body.innerHTML = '<div style="padding:40px;text-align:center;color:#fff;background:#a00;">Fehler: engine/net nicht geladen</div>';
    return;
  }

  const $ = id => document.getElementById(id);
  const dom = {
    lobby: $('lobby'),
    inputName: $('inputName'),
    inputCode: $('inputCode'),
    btnCreate: $('btnCreate'),
    btnJoin: $('btnJoin'),
    btnRefresh: $('btnRefresh'),
    pubList: $('pubList'),

    screenPlace: $('screenPlace'),
    roomCode: $('roomCode'),
    placeStatus: $('placeStatus'),
    shipPool: $('shipPool'),
    placeBoard: $('placeBoard'),
    btnRotate: $('btnRotate'),
    btnRandom: $('btnRandom'),
    btnClear: $('btnClearShips'),
    btnReady: $('btnReady'),

    screenGame: $('screenGame'),
    gameCode: $('gameCode'),
    opponentInfo: $('opponentInfo'),
    enemyBoard: $('enemyBoard'),
    myBoard: $('myBoard'),
    enemyBadge: $('enemyBadge'),
    myBoardInfo: $('myBoardInfo'),
    gameStatus: $('gameStatus'),
    lastAction: $('lastAction'),

    endOverlay: $('endOverlay'),
    endTitle: $('endTitle'),
    endText: $('endText'),
    endLeave: $('endLeave'),
    endRematch: $('endRematch'),

    settingsOverlay: $('settingsOverlay'),
    settingsClose: $('settingsClose'),
    btnSettings: $('btnSettings'),

    toast: $('toast'),
  };

  let playerId = ensurePlayerId();
  let playerName = (() => { try { return localStorage.getItem('battleName') || ''; } catch (_) { return ''; } })();
  if (playerName) dom.inputName.value = playerName;

  // Account → playerName
  if (window.SpioniroAccount) {
    window.SpioniroAccount.onChange(snap => {
      if (snap && snap.display_name) {
        playerName = snap.display_name;
        dom.inputName.value = playerName;
      }
    });
  }

  let room = null;              // { id, code, state, version }
  let unsubRoom = null;

  // Lokaler Platzierungs-State (vor Bereit)
  let placement = {
    ships: [],          // platzierte Schiffe (gleiches Format wie engine)
    activeIdx: 0,       // welches Schiff aus FLEET wird gerade platziert
    orient: 'h',        // 'h' horizontal, 'v' vertikal
  };

  function ensurePlayerId() {
    let id;
    try { id = localStorage.getItem('battlePlayerId'); } catch (_) {}
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem('battlePlayerId', id); } catch (_) {}
    }
    return id;
  }

  function toast(msg, kind) {
    dom.toast.textContent = msg;
    dom.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => dom.toast.classList.remove('show'), 2400);
  }
  function openOverlay(el) { el.classList.add('show'); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('visible'))); }
  function closeOverlay(el) { el.classList.remove('visible'); setTimeout(() => { if (!el.classList.contains('visible')) el.classList.remove('show'); }, 280); }
  function escapeHtml(s) {
    return String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // Online-Counter
  if (window.HubOnline && window.HubOnline.mountPill) window.HubOnline.mountPill('hubOnlinePill');

  // ── LOBBY ───────────────────────────────────────────────────────────
  function getName() {
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn()) return acc.getDisplayName() || acc.getUsername();
    const n = (dom.inputName.value || '').trim();
    if (n.length < 2) { toast('Name min. 2 Zeichen', 'danger'); dom.inputName.focus(); return null; }
    playerName = n.slice(0, 14);
    try { localStorage.setItem('battleName', playerName); } catch (_) {}
    return playerName;
  }

  async function refreshPublicList() {
    if (!N.init()) {
      dom.pubList.innerHTML = '<div class="pub-empty">Supabase nicht verfügbar.</div>';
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
      </div>
    `).join('');
  }
  dom.btnRefresh.addEventListener('click', refreshPublicList);
  setInterval(refreshPublicList, 12000);
  refreshPublicList();

  dom.lobby.addEventListener('click', e => {
    const item = e.target.closest('.pub-item');
    if (item) promptJoin(item.dataset.code);
  });

  dom.btnCreate.addEventListener('click', async () => {
    const name = getName(); if (!name) return;
    try {
      const { roomId, code } = await N.createRoom({ isPublic: true, playerId, playerName: name });
      await enterRoom(roomId, code);
    } catch (e) { toast('Fehler: ' + e.message, 'danger'); }
  });

  dom.btnJoin.addEventListener('click', () => {
    const code = (dom.inputCode.value || '').trim().toUpperCase();
    if (code.length < 3) { toast('Code zu kurz', 'danger'); return; }
    promptJoin(code);
  });
  async function promptJoin(code) {
    const name = getName(); if (!name) return;
    try {
      const { roomId } = await N.joinRoom({ code, playerId, playerName: name });
      await enterRoom(roomId, code);
    } catch (e) { toast('Fehler: ' + e.message, 'danger'); }
  }

  async function enterRoom(roomId, code) {
    const row = await N.fetchRoom(roomId);
    if (!row) throw new Error('Raum nicht gefunden');
    room = row;
    dom.lobby.classList.add('hidden');
    if (unsubRoom) unsubRoom();
    unsubRoom = N.subscribeRoom(roomId, onRoomUpdate);
    // Eigene Platzierung zurücksetzen (frischer Raum)
    placement = { ships: [], activeIdx: 0, orient: 'h' };
    render();
  }

  function onRoomUpdate(newRow) {
    if (!newRow) { cleanupRoom(); toast('Raum geschlossen', 'danger'); return; }
    if (room && newRow.version <= room.version) return;
    room = newRow;
    render();
  }

  function cleanupRoom() {
    if (unsubRoom) { unsubRoom(); unsubRoom = null; }
    room = null;
    dom.screenPlace.classList.add('hidden');
    dom.screenGame.classList.add('hidden');
    dom.lobby.classList.remove('hidden');
    closeOverlay(dom.endOverlay);
    refreshPublicList();
  }

  // ── RENDER ──────────────────────────────────────────────────────────
  function render() {
    if (!room) return;
    const s = room.state;
    if (s.phase === 'placing') renderPlacement();
    else if (s.phase === 'playing') renderGame();
    else if (s.phase === 'won') renderEnd();
  }

  function myPlayer() { return (room.state.players || []).find(p => p.id === playerId); }
  function opponent() { return (room.state.players || []).find(p => p.id !== playerId); }
  function myIdx() { return (room.state.players || []).findIndex(p => p.id === playerId); }

  // ── PLACEMENT-PHASE ─────────────────────────────────────────────────
  function renderPlacement() {
    dom.screenPlace.classList.remove('hidden');
    dom.screenGame.classList.add('hidden');
    dom.roomCode.textContent = room.code;

    const me = myPlayer();
    const opp = opponent();
    if (opp) {
      const oppReady = opp.ready;
      const meReady = me && me.ready;
      if (meReady && !oppReady) dom.placeStatus.textContent = 'Warte auf ' + opp.name + '…';
      else if (!meReady && oppReady) dom.placeStatus.textContent = opp.name + ' ist bereit. Platziere deine Schiffe!';
      else if (meReady && oppReady) dom.placeStatus.textContent = 'Startet…';
      else dom.placeStatus.textContent = opp.name + ' platziert auch.';
    } else {
      dom.placeStatus.textContent = 'Warte auf 2. Spieler…';
    }

    // Schon bereit (eigene Schiffe sind hochgeladen)?
    const iAmReady = me && me.ready;
    if (iAmReady) {
      // Wir warten – Brett sperren, Pool ausblenden
      dom.shipPool.innerHTML = '<div style="padding:8px;color:var(--muted);font-size:12px;">Du bist bereit ✓ – warte auf Gegner.</div>';
      dom.btnReady.disabled = true;
      dom.btnReady.textContent = '✓ Bereit';
    } else {
      renderShipPool();
      dom.btnReady.disabled = placement.ships.length !== E.FLEET.length;
      dom.btnReady.textContent = 'Bereit ✓ (' + placement.ships.length + '/' + E.FLEET.length + ')';
    }

    renderPlaceBoard();
  }

  function renderShipPool() {
    // Korrigiere activeIdx falls das aktive Schiff schon platziert ist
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
      chip.innerHTML = `<span class="len">${cells}</span><span>${def.name} (${def.length})</span>`;
      chip.addEventListener('click', () => {
        if (placed) return;
        placement.activeIdx = idx;
        renderShipPool();
        renderPlaceBoard();
      });
      dom.shipPool.appendChild(chip);
    });
  }

  let _hoverCell = null;
  function renderPlaceBoard() {
    dom.placeBoard.innerHTML = '';
    // Axis-Header (Top-Left leer + 0-9 oben)
    dom.placeBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.placeBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    for (let r = 0; r < 10; r++) {
      dom.placeBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.dataset.r = r; cell.dataset.c = c;
        // Schiff schon platziert?
        if (placement.ships.some(s => s.cells.some(([sr, sc]) => sr === r && sc === c))) {
          cell.classList.add('ship');
        }
        // Hover-Preview
        if (_hoverCell) {
          const activeDef = E.FLEET[placement.activeIdx];
          if (activeDef && !placement.ships.some(s => s.name === activeDef.name)) {
            const cells = E.shipCells(_hoverCell[0], _hoverCell[1], activeDef.length, placement.orient);
            if (cells && cells.some(([rr, cc]) => rr === r && cc === c)) {
              const valid = E.canPlace(placement.ships, _hoverCell[0], _hoverCell[1], activeDef.length, placement.orient);
              cell.classList.add(valid ? 'preview' : 'preview-bad');
            }
          }
        }
        const me = myPlayer();
        if (me && me.ready) {
          cell.classList.add('disabled');
        } else {
          cell.addEventListener('mouseenter', () => { _hoverCell = [r, c]; renderPlaceBoard(); });
          cell.addEventListener('mouseleave', () => { _hoverCell = null; renderPlaceBoard(); });
          cell.addEventListener('click', () => clickPlace(r, c));
        }
        dom.placeBoard.appendChild(cell);
      }
    }
  }
  function makeAxis(text) {
    const a = document.createElement('div'); a.className = 'axis'; a.textContent = text; return a;
  }

  function clickPlace(r, c) {
    const activeDef = E.FLEET[placement.activeIdx];
    if (!activeDef) return;
    if (placement.ships.some(s => s.name === activeDef.name)) {
      toast('Schon platziert. Wähle ein anderes Schiff.', 'danger');
      return;
    }
    if (!E.canPlace(placement.ships, r, c, activeDef.length, placement.orient)) {
      toast('Hier passt das Schiff nicht hin.', 'danger');
      return;
    }
    placement.ships.push({
      name: activeDef.name,
      length: activeDef.length,
      cells: E.shipCells(r, c, activeDef.length, placement.orient),
      hits: [],
      orient: placement.orient,
    });
    // Nächstes Schiff aktiv
    const next = E.FLEET.findIndex(d => !placement.ships.some(s => s.name === d.name));
    if (next >= 0) placement.activeIdx = next;
    renderPlacement();
  }

  dom.btnRotate.addEventListener('click', () => {
    placement.orient = placement.orient === 'h' ? 'v' : 'h';
    renderPlaceBoard();
    toast('Orientierung: ' + (placement.orient === 'h' ? 'horizontal' : 'vertikal'));
  });
  dom.btnRandom.addEventListener('click', () => {
    placement.ships = E.randomFleet();
    placement.activeIdx = E.FLEET.length - 1;
    renderPlacement();
  });
  dom.btnClear.addEventListener('click', () => {
    placement.ships = [];
    placement.activeIdx = 0;
    renderPlacement();
  });
  dom.btnReady.addEventListener('click', async () => {
    if (placement.ships.length !== E.FLEET.length) {
      toast('Erst alle Schiffe platzieren!', 'danger');
      return;
    }
    // State patchen: meinen ships eintragen + ready=true
    const s = JSON.parse(JSON.stringify(room.state));
    const idx = myIdx();
    if (idx < 0) return;
    s.players[idx].ships = placement.ships;
    s.players[idx].ready = true;
    s.players[idx].lastSeen = Math.floor(Date.now() / 1000);
    // Wenn jetzt beide ready → phase auf 'playing', wer fängt an?
    if (s.players.length === 2 && s.players.every(p => p.ready)) {
      s.phase = 'playing';
      s.turnIdx = Math.floor(Math.random() * 2);
    }
    await push(s);
  });

  // ── PLAY-PHASE ──────────────────────────────────────────────────────
  function renderGame() {
    dom.screenPlace.classList.add('hidden');
    dom.screenGame.classList.remove('hidden');
    dom.gameCode.textContent = room.code;
    const me = myPlayer();
    const opp = opponent();
    if (opp) dom.opponentInfo.textContent = 'Gegner: ' + opp.name;
    const s = room.state;
    const myTurn = s.turnIdx === myIdx();

    dom.enemyBadge.className = 'badge ' + (myTurn ? 'turn' : 'wait');
    dom.enemyBadge.textContent = myTurn ? 'Du bist dran' : 'Warte';
    dom.myBoardInfo.textContent = me ? me.ships.filter(sh => sh.hits.length >= sh.length).length + '/' + E.FLEET.length + ' versenkt' : '';

    dom.gameStatus.className = 'status' + (myTurn ? ' turn' : '');
    dom.gameStatus.textContent = myTurn ? '🎯 Klick auf das Gegner-Feld' : 'Warte – ' + (opp ? opp.name : 'Gegner') + ' ist dran…';

    // Letzter Schuss als Info
    if (s.lastShot) {
      const who = s.lastShot.shooterId === playerId ? 'Du' : (opp ? opp.name : 'Gegner');
      const res = s.lastShot.hit ? (s.lastShot.sunk ? '🔥 versenkt!' : '💥 Treffer!') : '🌊 daneben';
      const coord = String.fromCharCode(65 + s.lastShot.c) + (s.lastShot.r + 1);
      dom.lastAction.classList.remove('hidden');
      dom.lastAction.textContent = `${who} → ${coord}: ${res}`;
    } else {
      dom.lastAction.classList.add('hidden');
    }

    renderEnemyBoard();
    renderMyBoard();
  }

  function renderEnemyBoard() {
    dom.enemyBoard.innerHTML = '';
    dom.enemyBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.enemyBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    const me = myPlayer();
    const myHits = me ? me.hits : [];
    const myMisses = me ? me.misses : [];
    const opp = opponent();
    const myTurn = room.state.turnIdx === myIdx();
    for (let r = 0; r < 10; r++) {
      dom.enemyBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        const isHit = myHits.some(([hr, hc]) => hr === r && hc === c);
        const isMiss = myMisses.some(([hr, hc]) => hr === r && hc === c);
        if (isHit) {
          // Schon getroffen – ggf. ist der Treffer auf einem versenkten Schiff
          const sunk = opp && opp.ships
            ? opp.ships.find(sh => sh.cells.some(([sr, sc]) => sr === r && sc === c) && sh.hits.length >= sh.length)
            : null;
          cell.classList.add(sunk ? 'sunk' : 'hit');
        } else if (isMiss) {
          cell.classList.add('miss');
        } else if (myTurn && room.state.phase === 'playing') {
          cell.addEventListener('click', () => fireAt(r, c));
        } else {
          cell.classList.add('disabled');
        }
        dom.enemyBoard.appendChild(cell);
      }
    }
  }

  function renderMyBoard() {
    dom.myBoard.innerHTML = '';
    dom.myBoard.appendChild(makeAxis(''));
    for (let c = 0; c < 10; c++) dom.myBoard.appendChild(makeAxis(String.fromCharCode(65 + c)));
    const me = myPlayer();
    const opp = opponent();
    const oppHits = opp ? opp.hits : [];
    const oppMisses = opp ? opp.misses : [];
    for (let r = 0; r < 10; r++) {
      dom.myBoard.appendChild(makeAxis(String(r + 1)));
      for (let c = 0; c < 10; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell disabled';
        // Eigenes Schiff?
        const onShip = me && me.ships && me.ships.some(sh => sh.cells.some(([sr, sc]) => sr === r && sc === c));
        if (onShip) cell.classList.add('ship');
        // Gegner hat hier reingeschossen?
        if (oppHits.some(([hr, hc]) => hr === r && hc === c)) {
          const sunk = me && me.ships
            ? me.ships.find(sh => sh.cells.some(([sr, sc]) => sr === r && sc === c) && sh.hits.length >= sh.length)
            : null;
          cell.classList.add(sunk ? 'sunk' : 'hit');
        }
        if (oppMisses.some(([hr, hc]) => hr === r && hc === c)) {
          cell.classList.add('miss');
        }
        dom.myBoard.appendChild(cell);
      }
    }
  }

  async function fireAt(r, c) {
    const s = JSON.parse(JSON.stringify(room.state));
    const meIdx = myIdx();
    const oppIdx = 1 - meIdx;
    const me = s.players[meIdx];
    const opp = s.players[oppIdx];
    if (s.turnIdx !== meIdx) { toast('Nicht dein Zug', 'danger'); return; }
    if (E.alreadyShot(me.hits, me.misses, r, c)) { toast('Schon geschossen.', 'danger'); return; }
    // Schuss auswerten gegen opp.ships (eigene Engine.fire mutiert die)
    const result = E.fire(opp.ships, r, c);
    if (result.hit) {
      me.hits.push([r, c]);
    } else {
      me.misses.push([r, c]);
    }
    s.lastShot = { shooterId: playerId, r, c, hit: result.hit, sunk: !!result.sunk };
    if (result.allSunk) {
      s.phase = 'won';
      s.winner = playerId;
    } else if (!result.hit) {
      // Bei Miss wechselt der Zug. Bei Hit darf der Spieler noch mal.
      s.turnIdx = oppIdx;
    }
    await push(s);
  }

  // ── END-PHASE ───────────────────────────────────────────────────────
  function renderEnd() {
    const s = room.state;
    const iWon = s.winner === playerId;
    dom.gameStatus.className = 'status ' + (iWon ? 'win' : 'lose');
    dom.gameStatus.textContent = iWon ? '🏆 Du hast gewonnen!' : '💀 Du hast verloren.';
    dom.enemyBadge.className = 'badge wait';
    dom.enemyBadge.textContent = 'Ende';
    // Beide Bretter nochmal rendern, damit Schiffe nun voll sichtbar sind
    renderEnemyBoard();
    renderMyBoard();
    dom.endTitle.textContent = iWon ? '🏆 Gewonnen!' : '💀 Verloren';
    dom.endText.textContent = iWon
      ? 'Du hast alle Schiffe deines Gegners versenkt!'
      : 'Dein Gegner hat alle deine Schiffe versenkt.';
    openOverlay(dom.endOverlay);
  }

  dom.endLeave.addEventListener('click', async () => {
    closeOverlay(dom.endOverlay);
    if (room) {
      try { await N.leaveRoom(room.id, playerId); } catch (_) {}
    }
    cleanupRoom();
  });
  dom.endRematch.addEventListener('click', async () => {
    // Neuen Raum erstellen
    closeOverlay(dom.endOverlay);
    if (room) { try { await N.leaveRoom(room.id, playerId); } catch (_) {} }
    cleanupRoom();
    setTimeout(() => dom.btnCreate.click(), 200);
  });

  // ── State-Push ──────────────────────────────────────────────────────
  async function push(newState) {
    if (!room) return;
    try {
      const v = await N.pushState(room.id, playerId, room.version, newState);
      room = { ...room, state: newState, version: v };
      render();
    } catch (e) {
      // Bei version-mismatch: room kommt frisch via subscribe – einfach warten
      if (!/version mismatch/.test(e.message || '')) {
        console.warn('[push]', e);
        toast('Sync-Fehler: ' + e.message, 'danger');
      }
    }
  }

  // ── Settings ────────────────────────────────────────────────────────
  dom.btnSettings.addEventListener('click', () => openOverlay(dom.settingsOverlay));
  dom.settingsClose.addEventListener('click', () => closeOverlay(dom.settingsOverlay));
  dom.settingsOverlay.addEventListener('click', e => { if (e.target === dom.settingsOverlay) closeOverlay(dom.settingsOverlay); });

  // ── Back-Button Confirm wenn im Spiel ───────────────────────────────
  document.getElementById('backBtn').addEventListener('click', async (e) => {
    if (!room) return;
    if (room.state.phase === 'playing' || room.state.phase === 'placing') {
      if (!confirm('Wirklich verlassen? Du gibst das Spiel auf.')) {
        e.preventDefault(); return;
      }
      try { await N.leaveRoom(room.id, playerId); } catch (_) {}
    }
  });

  // beforeunload: leave
  window.addEventListener('beforeunload', () => {
    if (room) { try { N.leaveRoom(room.id, playerId); } catch (_) {} }
  });
})();
