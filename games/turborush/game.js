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
  // Sicherstellen: DoubleSide-Materialien werden nicht durch globales Culling weggekippt.
  // (Three.js setzt sortObjects=true default; das ist OK. WebGL-Culling steuern Materials selbst.)
  renderer.sortObjects = true;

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
  // 12 Farben, klar unterschiedlich (Hue-Wheel + Schwarz/Weiß).
  // Keine zwei benachbarten Hues mit ähnlicher Helligkeit.
  const COLS  = [
    '#e53935', // Rot
    '#fb8c00', // Orange
    '#fdd835', // Gelb
    '#43a047', // Grün
    '#26c6da', // Cyan
    '#1e88e5', // Blau
    '#5e35b1', // Violett
    '#e91e63', // Pink
    '#6d4c41', // Braun
    '#ffffff', // Weiß
    '#212121', // Schwarz
    '#bdbdbd', // Hellgrau
  ];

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
  // Touch-stabile Implementierung: pro Button wird genau eine pointerId verfolgt.
  // Andere Pointer (z.B. zweiter Finger über den Button) werden ignoriert.
  // pointerleave triggert NICHT mehr up — das war die Hauptquelle des „Anfangs-Rucklers"
  // auf iOS (kurzes Verlassen der Hitbox beim ersten Touch).
  function setupInput() {
    const map = { ctrlLeft:'left', ctrlRight:'right', ctrlAccel:'accel', ctrlBrake:'brake' };
    Object.entries(map).forEach(([elId, key]) => {
      const el = document.getElementById(elId);
      if (!el) return;
      let activePointer = null;
      const press = () => { if (!inputLocked) input[key] = true; el.classList.add('pressed'); };
      const release = () => { input[key] = false; el.classList.remove('pressed'); activePointer = null; };

      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (activePointer !== null) return;
        activePointer = e.pointerId;
        // Pointer capture: sorgt dafür, dass alle weiteren Events bis pointerup an
        // diesem Element ankommen — auch wenn der Finger den Button verlässt.
        // Damit kann „aus der Hitbox gleiten" das Lenken NICHT mehr abrupt beenden.
        try { el.setPointerCapture(e.pointerId); } catch (_) {}
        press();
      }, { passive: false });

      el.addEventListener('pointerup', e => {
        if (e.pointerId !== activePointer) return;
        e.preventDefault();
        try { el.releasePointerCapture(e.pointerId); } catch (_) {}
        release();
      }, { passive: false });

      el.addEventListener('pointercancel', e => {
        if (e.pointerId !== activePointer) return;
        release();
      }, { passive: false });

      // KEIN pointerleave-Handler! Dank setPointerCapture brauchen wir das nicht,
      // und iOS Safari triggert ihn manchmal kurz nach pointerdown fälschlich.

      // Mouse-Fallback für ältere Browser ohne Pointer Events (Desktop)
      el.addEventListener('mousedown', e => {
        if (window.PointerEvent) return;   // moderne Browser nutzen pointerdown
        e.preventDefault(); press();
      });
      el.addEventListener('mouseup', e => {
        if (window.PointerEvent) return;
        e.preventDefault(); release();
      });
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
    if (gameMode === 'multi') playerCar.state._mpId = MultiplayerManager.getMyId?.() || '_me';
    const p0 = spawnPos(0);
    playerCar.setPos(p0.x, p0.z, startYaw);

    (remotePlayers || []).forEach((rp, i) => {
      const gc = CarFactory.create(scene, rp.colorIdx, rp.name, segments, obstacles);
      gc.state._mpId = rp.id;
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
    const wasMulti = gameMode === 'multi';
    gameMode = 'solo';                  // sofort umstellen → kein launchMulti mehr
    _lastLaunchedSeed = null;
    if (wasMulti) MultiplayerManager.leave();
    clearRace();
    showScreen('screenHome');
    _navStack = ['home'];
  }

  // Ghost-Lifecycle: nur bei Lobby-State-Änderungen, NICHT pro Frame.
  // Wird von onLobbyStateChange + applyGhosts (falls noch nicht da) aufgerufen.
  function ensureGhostCar(id, colorIdx, name) {
    if (!trackData || ghostCars[id]) return;
    const gc = CarFactory.create(scene, colorIdx, name, trackData.segments, trackData.obstacles);
    gc.state._mpId = id;   // Verknüpfung für Ranking
    ghostCars[id] = gc;
    // Spawn an einer Default-Position, wird beim ersten Update überschrieben
    if (trackData.startPos) gc.setPos(trackData.startPos.x, trackData.startPos.z, 0);
    // Ghost-Tracker neu registrieren, falls Race schon läuft
    if (raceManager && raceManager.registerCar) raceManager.registerCar(gc);
  }
  function removeGhostCar(id) {
    if (!ghostCars[id]) return;
    if (raceManager && raceManager.unregisterCar) raceManager.unregisterCar(ghostCars[id]);
    ghostCars[id].dispose();
    delete ghostCars[id];
  }

  // applyGhosts handelt NUR Metadaten/Lifecycle. Position/Yaw werden ausschließlich
  // im Render-Loop via refreshInterpolatedGhosts gesetzt — damit gibt es keine zwei
  // konkurrierenden Schreibwege, die sich gegenseitig überschreiben (Rubberbanding).
  function applyGhosts(positions) {
    if (gameMode === 'multi' && trackData) {
      positions.forEach(rp => {
        if (!ghostCars[rp.id]) ensureGhostCar(rp.id, rp.colorIdx, rp.name);
      });
    }
    if (raceManager) raceManager.setGhostPositions(positions);
    // Sichtbarkeit (finished) und Identity-Metadaten aktualisieren — Position NICHT hier
    positions.forEach(rp => {
      const g = ghostCars[rp.id];
      if (!g) return;
      const finished = !!rp.finished;
      if (g.root.visible === finished) g.root.visible = !finished;
    });
  }

  function applyInterpolatedGhost(rp) {
    const g = ghostCars[rp.id];
    if (!g || rp.x == null) return;
    // Großer Sprung (Lap-Reset, sehr langer Lag) → direkt setzen, keine sichtbare Lerp.
    const dx = rp.x - g.state.x;
    const dz = rp.z - g.state.z;
    const dist2 = dx * dx + dz * dz;
    if (dist2 > 144) {
      // > 12 m Distanz → harter Snap
      g.state.x = rp.x; g.state.z = rp.z; g.state.yaw = rp.yaw || 0;
    } else {
      g.state.x = rp.x;
      g.state.z = rp.z;
      // Yaw wrap-safe: direkt setzen — Quelle ist bereits geglättet (lerpAngle in MP)
      g.state.yaw = rp.yaw || 0;
    }
    g.root.position.set(g.state.x, 0.4, g.state.z);
    g.root.rotation.y = g.state.yaw;
  }

  // Ghost-Refresh (interpolierte Snapshots) – wird pro Frame aufgerufen.
  // Hier passiert das EINZIGE Schreiben der Position auf das Ghost-Mesh.
  function refreshInterpolatedGhosts() {
    if (gameMode !== 'multi' || !MultiplayerManager.interpolatedRemote) return;
    const snap = MultiplayerManager.interpolatedRemote(Date.now());
    if (!snap) return;
    snap.forEach(rp => applyInterpolatedGhost(rp));
    if (raceManager) raceManager.setGhostPositions(snap);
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
    const COL_MOD = COLS.length;
    const iAmHost = gameMode === 'multi' && MultiplayerManager.isHost();
    el.innerHTML = list.map(p => {
      const col = COLS[p.colorIdx % COL_MOD];
      const clickable = p.isMe ? ' data-edit="1" style="cursor:pointer"' : '';
      const kickBtn = (iAmHost && !p.isMe)
        ? `<button class="btn btn-danger btn-sm" data-kick="${p.id}" style="margin-left:auto;padding:6px 10px;min-height:32px;font-size:12px">Kick</button>`
        : '';
      const offline = p.online === false ? '<span style="font-size:10px;color:var(--muted);font-weight:700;margin-left:6px">offline</span>' : '';
      return `
      <div class="online-player-row"${clickable}>
        <div class="avatar" style="background:${col}20;border-color:${col}50">
          <span style="font-size:18px">🏎️</span>
        </div>
        <div style="flex:1;font-weight:500;font-size:15px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}${offline}</div>
        ${p.isMe ? '<span class="you-chip">Du ✎</span>' : ''}
        ${p.host ? '<span class="host-chip">Host</span>' : ''}
        ${p.ready && !p.host ? '<span style="font-size:11px;color:var(--green);font-weight:700">✓ Bereit</span>' : ''}
        ${kickBtn}
      </div>`;
    }).join('');
    // Click auf eigene Row → Identity-Sheet öffnen
    el.querySelectorAll('[data-edit="1"]').forEach(row => {
      row.onclick = (e) => {
        // Kick-Button-Klick nicht als Row-Klick interpretieren
        if (e.target && e.target.matches('[data-kick]')) return;
        openIdentitySheet();
      };
    });
    // Kick-Buttons
    el.querySelectorAll('[data-kick]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const pid = btn.getAttribute('data-kick');
        if (!pid) return;
        if (confirm('Diesen Spieler aus der Lobby entfernen?')) {
          MultiplayerManager.kickPlayer(pid);
        }
      };
    });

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

  // ── Identity-Sheet (Name + Farbe in Lobby) ──
  function openIdentitySheet() {
    const ov = document.getElementById('overlayIdentity');
    if (!ov) return;
    const ni = document.getElementById('identNameInput');
    if (ni) ni.value = playerName || '';
    // Belegte Farben aus Lobby-State holen (außer eigene)
    const lobbyState = MultiplayerManager.getLobbyState?.();
    const myId = MultiplayerManager.getMyId?.();
    const taken = new Set();
    if (lobbyState && Array.isArray(lobbyState.players)) {
      lobbyState.players.forEach(p => { if (p.id !== myId) taken.add(p.colorIdx); });
    }
    const cp = document.getElementById('identColorPicker');
    if (cp) {
      cp.innerHTML = '';
      COLS.forEach((c, idx) => {
        const btn = document.createElement('button');
        const isTaken = taken.has(idx) && idx !== selectedColorIdx;
        btn.className = 'color-swatch' + (idx === selectedColorIdx ? ' active' : '') + (isTaken ? ' taken' : '');
        btn.type = 'button';
        btn.style.setProperty('--swatch', c);
        if (isTaken) {
          btn.style.opacity = '0.32';
          btn.style.cursor = 'not-allowed';
          btn.title = 'Bereits vergeben';
          btn.disabled = true;
        }
        btn.onclick = () => {
          if (isTaken) return;
          selectedColorIdx = idx;
          cp.querySelectorAll('.color-swatch').forEach((b, i) => b.classList.toggle('active', i === idx));
        };
        cp.appendChild(btn);
      });
    }
    ov.classList.remove('hidden');
    document.body.classList.add('overlay-open');
    setTimeout(() => { if (ni) ni.focus(); }, 200);
  }
  function closeIdentitySheet() {
    document.getElementById('overlayIdentity')?.classList.add('hidden');
    document.body.classList.remove('overlay-open');
  }
  function saveIdentity() {
    const ni = document.getElementById('identNameInput');
    const newName = (ni?.value || '').trim().slice(0, 16) || 'Fahrer';
    playerName = newName;
    saveName(playerName);
    // Farb-Kollisionsschutz: falls jemand inzwischen die gewählte Farbe genommen hat,
    // automatisch auf eine freie Farbe umschalten.
    if (gameMode === 'multi') {
      const lobby = MultiplayerManager.getLobbyState?.();
      const myId  = MultiplayerManager.getMyId?.();
      if (lobby && Array.isArray(lobby.players)) {
        const taken = new Set();
        lobby.players.forEach(p => { if (p.id !== myId) taken.add(p.colorIdx); });
        if (taken.has(selectedColorIdx)) {
          for (let i = 0; i < COLS.length; i++) if (!taken.has(i)) { selectedColorIdx = i; break; }
          showToast('Farbe war vergeben – andere gewählt');
        }
      }
    }
    if (gameMode === 'multi' && MultiplayerManager.setIdentity) {
      MultiplayerManager.setIdentity({ name: playerName, colorIdx: selectedColorIdx });
    }
    closeIdentitySheet();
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
    // Geister-Spieler aus der Szene räumen: alle Ghost-Cars, deren ID nicht
    // mehr in state.players ist, werden entfernt.
    if (isRacing && state.players) {
      const validIds = new Set(state.players.map(p => p.id));
      Object.keys(ghostCars).forEach(id => {
        if (!validIds.has(id)) removeGhostCar(id);
      });
    }
    // Race-Start via DB-Flag (Backup für Broadcast).
    // WICHTIG: nur triggern, wenn ich aktuell auf dem Lobby-Screen bin —
    // sonst springt der Spieler aus Home/Setup/Results in ein neues Race.
    const lobbyVisible = !document.getElementById('screenLobby')?.classList.contains('hidden');
    if (state.started && !isRacing && gameMode === 'multi' &&
        typeof state.seed === 'number' && lobbyVisible) {
      launchMulti(state.seed, state.startsAt || 0);
    }
  }

  function mpCallbacks() {
    return {
      onPlayersChange:    renderOnlinePlayers,
      onRaceStart:        launchMulti,
      onPositionUpdate:   applyGhosts,
      onLobbyStateChange: onLobbyStateChange,
      onPlayerFinish:     onRemoteFinish,
      onKicked:           onIWasKicked
    };
  }

  function onIWasKicked() {
    showToast('Du wurdest vom Host aus der Lobby entfernt');
    // Race ggf. beenden, dann zurück zum Home
    isRacing = false;
    clearRace();
    try { MultiplayerManager.leave(); } catch (_) {}
    gameMode = 'solo';
    _navStack = ['home'];
    showScreen('screenHome');
  }

  function onRemoteFinish(payload) {
    if (!payload || !payload.id) return;
    if (payload.id === MultiplayerManager.getMyId?.()) return;
    // Spieler-Namen aus players-Liste suchen
    const list = MultiplayerManager.playerList();
    const p = list.find(x => x.id === payload.id);
    const name = p ? p.name : 'Spieler';
    if (window.showToast) window.showToast(`🏁 ${name} ist im Ziel!`, 3000);
    // Ghost-Auto ausblenden (Sichtbarkeit kommt auch über applyGhosts, aber direkt)
    if (ghostCars[payload.id]) ghostCars[payload.id].root.visible = false;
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
      _navStack = ['home', 'onlineMenu', 'lobby'];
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
  function launchMulti(seed, startsAt) {
    if (_lastLaunchedSeed === seed && isRacing) return;
    const resultsVisible = !document.getElementById('screenResults')?.classList.contains('hidden');
    if (resultsVisible) return;
    _lastLaunchedSeed = seed;
    // Synchroner Start: Wenn startsAt aus der Lobby kommt, zeige Ladebildschirm
    // bis zu diesem Zeitpunkt, dann startet das Race + Countdown.
    const waitMs = startsAt ? Math.max(0, startsAt - Date.now()) : 0;
    if (waitMs > 200) {
      showStartLoader(waitMs, () => startRace(seed, MultiplayerManager.remotePositions()));
    } else {
      startRace(seed, MultiplayerManager.remotePositions());
    }
  }

  // Ladebildschirm bis startsAt: zeigt Countdown der noch verbleibenden Sekunden.
  function showStartLoader(waitMs, done) {
    const el = document.getElementById('countdown');
    const num = document.getElementById('countdown-num');
    if (!el || !num) { setTimeout(done, waitMs); return; }
    el.style.display = 'flex';
    const t0 = Date.now();
    function tick() {
      const left = Math.max(0, waitMs - (Date.now() - t0));
      if (left < 30) { el.style.display = 'none'; done(); return; }
      num.textContent = 'Lädt…';
      num.style.fontSize = '54px';
      requestAnimationFrame(tick);
    }
    tick();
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

    // Online menu – direkt in die Lobby, Name kann dort geändert werden
    document.getElementById('btnCreate').onclick = () => {
      playerName = loadName() || 'Fahrer';
      doCreate();
    };
    document.getElementById('btnJoinConfirm').onclick = () => {
      const code = (document.getElementById('joinCodeInput').value || '').replace(/\D/g, '');
      if (code.length !== 6) { showToast('6-stelligen Code eingeben'); return; }
      playerName = loadName() || 'Fahrer';
      doJoin(code);
    };

    // Identity-Sheet: Save + Close
    const idSave = document.getElementById('btnIdentitySave');
    if (idSave) idSave.onclick = () => saveIdentity();
    const idOv = document.getElementById('overlayIdentity');
    if (idOv) idOv.addEventListener('click', e => {
      if (e.target.id === 'overlayIdentity') saveIdentity();   // tap außen = save (Name lokal, kein Verlust)
    });
    // Enter im Name-Input → save
    const idNameI = document.getElementById('identNameInput');
    if (idNameI) idNameI.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); saveIdentity(); }
    });

    // Lobby
    document.getElementById('btnReady').onclick = () => {
      MultiplayerManager.setReady(true);
      const btn = document.getElementById('btnReady');
      btn.textContent = '✓ Bereit!';
      btn.style.opacity = '0.5';
    };
    document.getElementById('btnStartRace').onclick = () => {
      const state = MultiplayerManager.getLobbyState?.();
      const seed = (state && typeof state.seed === 'number') ? state.seed : Date.now();
      // MultiplayerManager.startRace schreibt seed + startsAt in DB und broadcastet.
      // Der Host wartet anschließend ebenfalls bis startsAt (synchroner Start).
      MultiplayerManager.startRace(seed);
      const startsAt = Date.now() + 4500;
      launchMulti(seed, startsAt);
    };
    // btnLeaveLobby removed from HTML - back button handles leave

    // Results: nur EIN Button — „Zurück zur Lobby"
    document.getElementById('btnBackToLobby').onclick = () => {
      if (gameMode === 'solo') {
        // Solo: Lobby gibt's nicht → zurück zum Solo-Setup
        clearRace();
        _navStack = ['home', 'soloSetup'];
        showScreen('screenSoloSetup');
        return;
      }
      // Multi: zurück in dieselbe Lobby. Lobby bleibt bestehen.
      _lastLaunchedSeed = null;
      if (MultiplayerManager.isHost()) {
        MultiplayerManager.resetLobby();
      } else {
        MultiplayerManager.setReady(false);
      }
      resetReadyButton();
      clearRace();
      _navStack = ['home', 'onlineMenu', 'lobby'];
      showScreen('screenLobby');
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
