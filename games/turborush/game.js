/**
 * game.js v5 – Turbo Rush Main Orchestrator
 * - Neue Spioniro-konforme UI-Navigation
 * - Ruckel-Fix: dt-Cap auf 1/60, Physics entkoppelt von Sync
 * - Zurück-Button vollständig funktional
 */
(function () {
  'use strict';

  const canvas   = document.getElementById('gameCanvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(0x0e0e20);

  const scene  = new THREE.Scene();
  scene.fog    = new THREE.Fog(0x0e0e20, 140, 520);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 900);
  camera.position.set(0, 8, -15);
  camera.lookAt(0, 0, 0);

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  const sun = new THREE.DirectionalLight(0xfffbe0, 1.0);
  sun.position.set(140, 180, 100);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x5577cc, 0.24);
  fill.position.set(-80, 20, -70);
  scene.add(fill);

  scene.add(new THREE.Mesh(
    new THREE.SphereGeometry(700, 18, 10),
    new THREE.MeshBasicMaterial({ color: 0x101426, side: THREE.BackSide })
  ));

  // ── State ──
  let playerCar   = null;
  let ghostCars   = {};
  let raceManager = null;
  let trackData   = null;
  let gameMode    = 'solo';
  let playerName  = 'Fahrer';
  let lobbyIntent = 'create';
  let isRacing    = false;
  let inputLocked = true;
  let selectedColorIdx = 0;
  let selectedDifficulty = 1;
  let selectedLength = 1; // 0=Kurz,1=Mittel,2=Lang,3=Sehr Lang

  // Navigation stack: 'home' | 'soloSetup' | 'onlineMenu' | 'name' | 'lobby' | 'results'
  let _navStack = [];

  const input = { left: false, right: false, accel: false, brake: false };
  const COLS  = ['#fc5c7d','#5cf4fc','#ffd700','#40c878','#ff8c00','#c47eff'];

  // ── Screen management ──
  const SCREENS = ['screenHome','screenSoloSetup','screenOnlineMenu','screenName','screenLobby','screenResults'];

  function showScreen(id) {
    SCREENS.forEach(s => {
      const el = document.getElementById(s);
      if (el) el.classList.toggle('hidden', s !== id);
    });
    const tb = document.getElementById('topbar');
    if (tb) tb.classList.toggle('hidden', id === '__racing__');
    const raceExit = document.getElementById('btnRaceExit');
    if (raceExit) raceExit.style.display = (id === '__racing__') ? 'inline-flex' : 'none';

    // canvas visibility
    canvas.classList.toggle('active', id === '__racing__');
    const hud = document.getElementById('hud');
    if (hud) hud.classList.toggle('active', id === '__racing__');

    if (id !== '__racing__') {
      document.body.classList.remove('racing');
    }
  }

  // ── Input ──
  function setupInput() {
    const map = { ctrlLeft:'left', ctrlRight:'right', ctrlAccel:'accel', ctrlBrake:'brake' };
    Object.entries(map).forEach(([elId, key]) => {
      const el = document.getElementById(elId);
      if (!el) return;
      const dn = e => { e.preventDefault(); if (!inputLocked) input[key] = true; el.classList.add('pressed'); };
      const up = e => { e.preventDefault(); input[key] = false; el.classList.remove('pressed'); };
      el.addEventListener('pointerdown', dn, { passive: false });
      el.addEventListener('pointerup', up, { passive: false });
      el.addEventListener('pointerleave', up, { passive: false });
      el.addEventListener('pointercancel', up, { passive: false });
    });
    // Build keymap: custom binds from TR_KEYS + permanent WASD fallback
    function buildKmap() {
      const k = window.TR_KEYS || {};
      const m = { KeyA:'left', KeyD:'right', KeyW:'accel', KeyS:'brake' };
      m[k.left  || 'ArrowLeft' ] = 'left';
      m[k.right || 'ArrowRight'] = 'right';
      m[k.accel || 'ArrowUp'  ] = 'accel';
      m[k.brake || 'ArrowDown' ] = 'brake';
      return m;
    }
    document.addEventListener('keydown', e => { const m=buildKmap(); if (!inputLocked && m[e.code]) input[m[e.code]] = true; });
    document.addEventListener('keyup',   e => { const m=buildKmap(); if (m[e.code]) input[m[e.code]] = false; });
    [canvas, document.getElementById('controls')].forEach(el => {
      if (!el) return;
      ['touchstart','touchmove','touchend','touchcancel'].forEach(ev =>
        el.addEventListener(ev, e => e.preventDefault(), { passive: false })
      );
    });
  }

  // ── Race core ──
  function clearRace() {
    isRacing = false;
    inputLocked = true;
    if (playerCar) { playerCar.dispose(); playerCar = null; }
    Object.values(ghostCars).forEach(g => g.dispose());
    ghostCars = {};
    if (trackData) { scene.remove(trackData.group); trackData = null; }
    if (raceManager) { raceManager.stop(); raceManager = null; }
    input.left = input.right = input.accel = input.brake = false;
    const controls = document.getElementById('controls');
    if (controls) controls.classList.remove('active');
  }

  function startRace(seed, remotePlayers) {
    clearRace();
    document.body.classList.add('racing');

    const diff = selectedDifficulty;
    if (window.TurboConfig && window.TurboConfig.track) {
      window.TurboConfig.track.difficulty = diff;
      window.TurboConfig.track.trackLength = selectedLength;
    }
    trackData = TrackGen.generate(scene, seed, diff);
    const { startPos, startDir, startRight, segments, obstacles } = trackData;
    const startYaw = Math.atan2(startDir.x, startDir.z);

    function spawnPos(slotIdx) {
      const off = (slotIdx - 0.5) * 3.8;
      return { x: startPos.x + startRight.x * off, z: startPos.z + startRight.z * off };
    }

    const myColorIdx = gameMode === 'multi' ? MultiplayerManager.getMyColorIdx() : selectedColorIdx;
    playerCar = CarFactory.create(scene, myColorIdx, playerName, segments, obstacles);
    const p0 = spawnPos(0);
    playerCar.setPos(p0.x, p0.z, startYaw);

    (remotePlayers || []).forEach((rp, i) => {
      const gc = CarFactory.create(scene, rp.colorIdx, rp.name, segments, obstacles);
      const pi = spawnPos(i + 1);
      gc.setPos(pi.x, pi.z, startYaw);
      ghostCars[rp.id] = gc;
    });

    raceManager = RaceManager.create(scene, camera, trackData, playerCar, onRaceFinished);
    raceManager.start([playerCar, ...Object.values(ghostCars)], onRaceFinished);

    const ctrlEl = document.getElementById('controls');
    if (ctrlEl) {
      const mobile = window.TR_isMobile ? window.TR_isMobile() : ('ontouchstart' in window);
      ctrlEl.style.removeProperty('display');
      ctrlEl.classList.toggle('active', mobile);
    }
    showScreen('__racing__');
    isRacing = true;

    if (gameMode === 'multi') MultiplayerManager.startSync(playerCar);

    RaceManager.runCountdown(() => {
      inputLocked = false;
      showToast('🏎️ LOS!');
    });
  }

  function onRaceFinished(results) {
    isRacing = false;
    inputLocked = true;
    if (raceManager) raceManager.stop();
    document.getElementById('controls').classList.remove('active');
    if (gameMode === 'multi') {
      MultiplayerManager.stopSync();
      // Finish-Zeit des lokalen Spielers (aus results) an MP-Manager weitergeben
      const me = results.find(r => r.finished && r.name === playerName);
      const t = me ? (parseFloat(me.time) * 1000) | 0 : 0;
      MultiplayerManager.sendFinish(t);
    }
    renderResults(results);
    showScreen('screenResults');
  }

  function leaveCurrentRace() {
    if (gameMode === 'multi') MultiplayerManager.leave();
    clearRace();
    showScreen('screenHome');
    _navStack = [];
  }

  function applyGhosts(positions) {
    // Ghost-Autos für jeden Remote-Spieler sicherstellen (Late-Join-Support).
    if (gameMode === 'multi' && trackData) {
      positions.forEach(rp => {
        if (!ghostCars[rp.id]) {
          const gc = CarFactory.create(scene, rp.colorIdx, rp.name, trackData.segments, trackData.obstacles);
          gc.setPos(rp.x, rp.z, rp.yaw || 0);
          ghostCars[rp.id] = gc;
        }
      });
      // Spieler, die die Lobby verlassen haben, aus der Szene entfernen
      const seen = new Set(positions.map(p => p.id));
      Object.keys(ghostCars).forEach(id => {
        if (!seen.has(id)) { ghostCars[id].dispose(); delete ghostCars[id]; }
      });
    }
    if (raceManager) raceManager.setGhostPositions(positions);
    positions.forEach(rp => {
      const g = ghostCars[rp.id];
      if (g && rp.x != null) {
        // Glatte Bewegung: Position direkt setzen (Interpolation läuft im MP-Manager).
        // Yaw zusätzlich noch leicht lerpen, damit Sprünge zwischen Samples weicher werden.
        g.state.x = rp.x;
        g.state.z = rp.z;
        g.state.yaw = rp.yaw || 0;
        g.root.position.set(rp.x, 0.4, rp.z);
        g.root.rotation.y = rp.yaw || 0;
      }
    });
  }

  // Ghost-Refresh (interpolierte Snapshots) – wird im Render-Loop aufgerufen
  function refreshInterpolatedGhosts() {
    if (gameMode !== 'multi' || !MultiplayerManager.interpolatedRemote) return;
    const snap = MultiplayerManager.interpolatedRemote(Date.now());
    if (snap && snap.length) applyGhosts(snap);
  }

  // ── UI Rendering ──
  function renderResults(results) {
    const medals = ['🥇','🥈','🥉'];
    const rClass = ['gold','silver','bronze'];
    document.getElementById('resultsList').innerHTML = results.map((r, i) => `
      <div class="result-item">
        <div class="result-rank ${rClass[i]||''}">${medals[i]||i+1}</div>
        <div style="flex:1;font-weight:600;border-left:3px solid ${COLS[r.colorIdx%6]};padding-left:8px">${esc(r.name)}</div>
        <div style="font-size:13px;color:var(--muted);font-family:'Syne',sans-serif">${r.finished ? r.time + 's' : '—'}</div>
      </div>`).join('');
  }

  const DIFF_LABELS = ['🟢 Leicht', '🟡 Mittel', '🟠 Schwer', '🔴 Extrem'];
  const LEN_LABELS  = ['🔹 Kurz', '🔷 Mittel', '🔵 Lang', '🌐 Sehr Lang'];

  function renderLobbySettings() {
    const isH = gameMode === 'multi' && MultiplayerManager.isHost();
    // Difficulty chips
    const dc = document.getElementById('lobbyDiffChips');
    if (dc) {
      dc.innerHTML = '';
      DIFF_LABELS.forEach((label, i) => {
        const c = document.createElement('span');
        c.className = 'chip' + (selectedDifficulty === i ? ' active' : '');
        c.textContent = label;
        if (isH) {
          c.onclick = () => {
            selectedDifficulty = i;
            if (window.TurboConfig?.track) window.TurboConfig.track.difficulty = i;
            MultiplayerManager.setDifficulty(i);
            renderLobbySettings();
          };
        } else {
          c.style.cursor = 'default';
          c.style.opacity = selectedDifficulty === i ? '1' : '0.4';
        }
        dc.appendChild(c);
      });
    }
    // Length chips
    const lc = document.getElementById('lobbyLengthChips');
    if (lc) {
      lc.innerHTML = '';
      LEN_LABELS.forEach((label, i) => {
        const c = document.createElement('span');
        c.className = 'chip' + (selectedLength === i ? ' active' : '');
        c.textContent = label;
        if (isH) {
          c.onclick = () => {
            selectedLength = i;
            if (window.TurboConfig?.track) window.TurboConfig.track.trackLength = i;
            MultiplayerManager.setLength(i);
            renderLobbySettings();
          };
        } else {
          c.style.cursor = 'default';
          c.style.opacity = selectedLength === i ? '1' : '0.4';
        }
        lc.appendChild(c);
      });
    }
  }

  function renderOnlinePlayers(list) {
    const el = document.getElementById('onlinePlayerList');
    if (!el) return;
    el.innerHTML = list.map(p => `
      <div class="online-player-row">
        <div class="avatar" style="background:${COLS[p.colorIdx%6]}20;border-color:${COLS[p.colorIdx%6]}50">
          <span style="font-size:18px">🏎️</span>
        </div>
        <div style="flex:1;font-weight:500;font-size:15px">${esc(p.name)}</div>
        ${p.isMe ? '<span class="you-chip">Du</span>' : ''}
        ${p.host ? '<span class="host-chip">Host</span>' : ''}
        ${p.ready && !p.host ? '<span style="font-size:11px;color:var(--green);font-weight:700">✓ Bereit</span>' : ''}
      </div>`).join('');

    renderLobbySettings();

    const sb = document.getElementById('btnStartRace');
    if (sb) {
      const isH = gameMode === 'multi' && MultiplayerManager.isHost();
      const guests = list.filter(p => !p.host);
      // Host kann starten wenn alle (Nicht-Host-)Spieler bereit sind ODER er solo ist.
      const allReady = guests.length === 0 || guests.every(p => p.ready);
      sb.style.display = (isH && allReady) ? '' : 'none';
    }
  }

  // ── Color pickers ──
  function buildColorPicker(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';
    COLS.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.className = 'color-swatch' + (idx === selectedColorIdx ? ' active' : '');
      btn.type = 'button';
      btn.style.setProperty('--swatch', c);
      btn.onclick = () => setSelectedColor(idx);
      el.appendChild(btn);
    });
  }

  function setSelectedColor(idx) {
    selectedColorIdx = ((idx % COLS.length) + COLS.length) % COLS.length;
    document.querySelectorAll('.color-swatch').forEach((btn, i) => btn.classList.toggle('active', i === idx));
    try { localStorage.setItem('trColorIdx', String(idx)); } catch (_) {}
  }

  function setupDiffPicker() {
    document.querySelectorAll('#soloDiffPicker .diff-chip').forEach(btn => {
      btn.onclick = () => {
        selectedDifficulty = Number(btn.dataset.diff);
        document.querySelectorAll('#soloDiffPicker .diff-chip').forEach(b => b.classList.toggle('active', b === btn));
      };
    });
    document.querySelectorAll('#soloLengthPicker .diff-chip').forEach(btn => {
      btn.onclick = () => {
        selectedLength = Number(btn.dataset.len);
        if (window.TurboConfig && window.TurboConfig.track) window.TurboConfig.track.trackLength = selectedLength;
        document.querySelectorAll('#soloLengthPicker .diff-chip').forEach(b => b.classList.toggle('active', b === btn));
      };
    });
  }

  // ── Navigation ──
  function navTo(screen, pushStack = true) {
    if (pushStack) _navStack.push(screen);
    showScreen(screen);
  }

  function navBack() {
    if (isRacing) {
      document.getElementById('exitConfirm').style.display = 'flex';
      return;
    }
    // Wenn Stack leer oder nur 'home' → zurück zum Hub
    if (_navStack.length <= 1) {
      if (gameMode === 'multi') MultiplayerManager.leave();
      window.location.href = '/';
      return;
    }
    _navStack.pop(); // remove current
    const prev = _navStack[_navStack.length - 1];

    if (!prev || prev === 'home') {
      // Auf Home-Screen: nächster Back geht zum Hub
      showScreen('screenHome');
    } else if (prev === 'soloSetup') {
      showScreen('screenSoloSetup');
    } else if (prev === 'onlineMenu') {
      showScreen('screenOnlineMenu');
    } else if (prev === 'name') {
      showScreen('screenName');
    } else if (prev === 'lobby') {
      if (gameMode === 'multi') MultiplayerManager.leave();
      _navStack = ['home', 'onlineMenu'];
      showScreen('screenOnlineMenu');
    } else {
      _navStack = ['home'];
      showScreen('screenHome');
    }
  }

  // ── Multiplayer helpers ──
  function onLobbyStateChange(state) {
    if (!state) return;
    // Guest übernimmt Host-Settings
    if (!MultiplayerManager.isHost()) {
      if (typeof state.difficulty === 'number') selectedDifficulty = state.difficulty;
      if (typeof state.trackLength === 'number') selectedLength = state.trackLength;
      if (window.TurboConfig?.track) {
        window.TurboConfig.track.difficulty = selectedDifficulty;
        window.TurboConfig.track.trackLength = selectedLength;
      }
      renderLobbySettings();
    }
    // Race-Start via DB-Flag (Backup für Broadcast)
    if (state.started && !isRacing && gameMode === 'multi' && typeof state.seed === 'number') {
      launchMulti(state.seed);
    }
  }

  function mpCallbacks() {
    return {
      onPlayersChange:    renderOnlinePlayers,
      onRaceStart:        launchMulti,
      onPositionUpdate:   applyGhosts,
      onLobbyStateChange: onLobbyStateChange
    };
  }

  function doCreate() {
    if (!MultiplayerManager.init()) {
      showToast('Multiplayer nicht verfügbar – Solo gestartet');
      gameMode = 'solo';
      startRace(Date.now(), []);
      return;
    }
    gameMode = 'multi';
    MultiplayerManager.createLobby(playerName, selectedColorIdx, mpCallbacks()).then(({ code }) => {
      document.getElementById('lobbyCodeDisplay').textContent = code;
      document.getElementById('btnReady').style.display = 'none';
      document.getElementById('btnStartRace').style.display = '';
      // Initiale Host-Settings in DB schreiben
      MultiplayerManager.setDifficulty(selectedDifficulty);
      MultiplayerManager.setLength(selectedLength);
      _navStack = ['home', 'onlineMenu', 'name', 'lobby'];
      showScreen('screenLobby');
    }).catch(e => { showToast('Fehler: ' + e.message); showScreen('screenOnlineMenu'); });
  }

  function doJoin(code) {
    if (!MultiplayerManager.init()) { showToast('Multiplayer nicht verfügbar'); return; }
    gameMode = 'multi';
    resetReadyButton();
    MultiplayerManager.joinLobby(code, playerName, selectedColorIdx, mpCallbacks()).then(() => {
      document.getElementById('lobbyCodeDisplay').textContent = MultiplayerManager.getCode();
      document.getElementById('btnStartRace').style.display = 'none';
      document.getElementById('btnReady').style.display = '';
      _navStack = ['home', 'onlineMenu', 'lobby'];
      showScreen('screenLobby');
    }).catch(e => { showToast('Fehler: ' + e.message); showScreen('screenOnlineMenu'); });
  }

  let _lastLaunchedSeed = null;
  function launchMulti(seed) {
    // Doppel-Start verhindern (Broadcast „go" + Postgres-Change kommen kurz nacheinander).
    if (_lastLaunchedSeed === seed && isRacing) return;
    _lastLaunchedSeed = seed;
    startRace(seed, MultiplayerManager.remotePositions());
  }

  function resetReadyButton() {
    const btn = document.getElementById('btnReady');
    if (!btn) return;
    btn.textContent = '✓ Bereit';
    btn.style.opacity = '1';
    btn.style.display = '';
  }

  // ── UI wiring ──
  function wireUI() {
    // Back button – kontextabhängig
    document.getElementById('backBtn').onclick = () => navBack();

    // Home
    document.getElementById('btnSolo').onclick = () => {
      _navStack = ['home', 'soloSetup'];
      showScreen('screenSoloSetup');
    };
    document.getElementById('btnOnline').onclick = () => {
      _navStack = ['home', 'onlineMenu'];
      showScreen('screenOnlineMenu');
    };

    // Solo setup
    document.getElementById('btnSoloStart').onclick = () => {
      playerName = loadName() || 'Fahrer';
      // soloNameInput anzeigen
      const sni = document.getElementById('soloNameInput');
      if (sni) sni.value = playerName;
      gameMode = 'solo';
      startRace(Date.now(), []);
    };

    // Online menu
    document.getElementById('btnCreate').onclick = () => {
      lobbyIntent = 'create';
      document.getElementById('nameCardTitle').textContent = 'Lobby erstellen';
      _navStack = ['home', 'onlineMenu', 'name'];
      showScreen('screenName');
    };
    document.getElementById('btnJoinConfirm').onclick = () => {
      const code = (document.getElementById('joinCodeInput').value || '').replace(/\D/g, '');
      if (code.length !== 6) { showToast('6-stelligen Code eingeben'); return; }
      const savedName = loadName();
      if (savedName) {
        // Name bekannt – direkt joinen
        playerName = savedName;
        doJoin(code);
      } else {
        // Kein Name – erst Name-Screen
        lobbyIntent = 'join';
        document.getElementById('nameCardTitle').textContent = 'Lobby beitreten';
        // Code im joinCodeInput bleibt – wird von doJoin gelesen
        _navStack = ['home', 'onlineMenu', 'name'];
        showScreen('screenName');
      }
    };

    document.getElementById('btnNameConfirm').onclick = () => {
      playerName = document.getElementById('nameInput').value.trim() || 'Fahrer';
      saveName(playerName);
      // soloNameInput auch aktualisieren (read-only Anzeige)
      const sni = document.getElementById('soloNameInput');
      if (sni) sni.value = playerName;
      if (lobbyIntent === 'create') {
        doCreate();
      } else {
        // Join: Code aus joinCodeInput lesen
        const code = (document.getElementById('joinCodeInput')?.value || '').replace(/\D/g, '');
        if (code.length === 6) doJoin(code);
        else { showToast('Code fehlt – bitte nochmal eingeben'); showScreen('screenOnlineMenu'); }
      }
    };

    // Lobby
    document.getElementById('btnReady').onclick = () => {
      MultiplayerManager.setReady(true);
      const btn = document.getElementById('btnReady');
      btn.textContent = '✓ Bereit!';
      btn.style.opacity = '0.5';
    };
    document.getElementById('btnStartRace').onclick = () => {
      // Seed kommt aus der Lobby-DB (vom Host bei Lobby-Erstellung initialisiert).
      // Falls aus irgendeinem Grund nicht vorhanden → neuen erzeugen.
      const state = MultiplayerManager.getLobbyState?.();
      const seed = (state && typeof state.seed === 'number') ? state.seed : Date.now();
      MultiplayerManager.startRace(seed);
      // Host startet sein Race lokal sofort (Guest folgt via onRaceStart-Broadcast).
      launchMulti(seed);
    };
    // btnLeaveLobby removed from HTML - back button handles leave

    // Results
    document.getElementById('btnPlayAgain').onclick = () => {
      if (gameMode === 'solo') startRace(Date.now(), []);
      else {
        _lastLaunchedSeed = null;
        // Host setzt Lobby zurück (started=false, neue Seed beim nächsten Klick auf Start)
        if (MultiplayerManager.isHost()) {
          MultiplayerManager.resetLobby();
        } else {
          MultiplayerManager.setReady(false);
        }
        resetReadyButton();
        _navStack = ['home', 'onlineMenu', 'name', 'lobby'];
        showScreen('screenLobby');
      }
    };
    document.getElementById('btnResultsHome').onclick = () => {
      if (gameMode === 'multi') MultiplayerManager.leave();
      clearRace();
      resetReadyButton();
      _navStack = ['home'];
      showScreen('screenHome');
    };

    // In-race exit
    const exitBtn = document.getElementById('btnRaceExit');
    if (exitBtn) exitBtn.onclick = () => { document.getElementById('exitConfirm').style.display = 'flex'; };
    document.getElementById('exitConfirmCancel').onclick = () => { document.getElementById('exitConfirm').style.display = 'none'; };
    document.getElementById('exitConfirmOk').onclick = () => {
      document.getElementById('exitConfirm').style.display = 'none';
      leaveCurrentRace();
    };

    // Lobby code copy
    document.getElementById('lobbyCodeDisplay').onclick = () => {
      const c = document.getElementById('lobbyCodeDisplay').textContent;
      navigator.clipboard?.writeText(c).then(() => showToast('Code kopiert ✓')).catch(() => {});
    };
  }

  // ── Main loop – einfach, flüssig ──
  // Kein Fixed-Step: sauberes rawDt mit Cap, Kamera lerpt in race.js
  let lastT = 0;

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) { lastT = now; return; }

    const dt = Math.min((now - lastT) / 1000, 1 / 30); // max 33ms, kein Sprung
    lastT = now;
    if (dt <= 0) return;

    if (isRacing) {
      if (playerCar) playerCar.update(dt, input);
      // Ghost-Autos interpoliert nachziehen (vor raceManager.update, damit Minimap stimmt)
      if (gameMode === 'multi') refreshInterpolatedGhosts();
      if (raceManager) raceManager.update(dt);
    }

    renderer.render(scene, camera);
  }

  // ── Helpers ──
  let _tt = null;
  function showToast(msg, ms = 2200) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(_tt);
    _tt = setTimeout(() => el.classList.remove('show'), ms);
  }
  window.showToast = showToast;

  function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function saveName(n) { try { localStorage.setItem('trName', n); } catch (_) {} }
  function loadName() { try { return localStorage.getItem('trName') || ''; } catch (_) { return ''; } }

  function setupColorPickers() {
    buildColorPicker('soloColorPicker');
    buildColorPicker('onlineColorPicker');
  }

  function init() {
    setupInput();
    setupColorPickers();
    setupDiffPicker();
    wireUI();

    const n = loadName();
    if (n) {
      playerName = n;
      // soloNameInput ist read-only – zeigt gespeicherten Namen an
      const sni = document.getElementById('soloNameInput');
      if (sni) sni.value = n || 'Fahrer';
      document.getElementById('nameInput').value = n;
    } else {
      const sni = document.getElementById('soloNameInput');
      if (sni) sni.value = 'Fahrer';
    }
    try {
      const ci = Number(localStorage.getItem('trColorIdx'));
      if (Number.isFinite(ci)) setSelectedColor(ci);
    } catch (_) {}

    ['nameInput'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', () => saveName(el.value));
    });

    setTimeout(() => {
      document.getElementById('loadingScreen').style.display = 'none';
      _navStack = ['home']; // home ist immer der erste Eintrag
      showScreen('screenHome');
      requestAnimationFrame(loop);
    }, 400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
