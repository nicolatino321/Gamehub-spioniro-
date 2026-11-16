/**
 * game.js v9 – Turbo Rush Main Orchestrator
 * - Neue Spioniro-konforme UI-Navigation
 * - Ruckel-Fix: dt-Cap auf 1/60, Physics entkoppelt von Sync
 * - Zurück-Button vollständig funktional
 */
(function () {
  'use strict';

  const canvas   = document.getElementById('gameCanvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const lowPowerDevice = (Number(navigator.deviceMemory) > 0 && Number(navigator.deviceMemory) <= 4)
    || (Number(navigator.hardwareConcurrency) > 0 && Number(navigator.hardwareConcurrency) <= 4);
  const pixelRatioCap = lowPowerDevice ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(0xd6eeff);
  // Sicherstellen: DoubleSide-Materialien werden nicht durch globales Culling weggekippt.
  // (Three.js setzt sortObjects=true default; das ist OK. WebGL-Culling steuern Materials selbst.)
  renderer.sortObjects = true;

  const scene  = new THREE.Scene();
  // Heller Tagesdunst statt Nachtnebel (Farbe = Horizont, damit Boden und Himmel weich ineinander laufen).
  scene.fog    = new THREE.Fog(0xd6eeff, 170, 640);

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

  // ── Tageslicht ──
  // Himmel/Wiese-Halbkugellicht + warme Sonne + leichtes Aufhelllicht. Keine
  // Schatten (Performance iPad); Lambert-Materialien reagieren direkt darauf.
  if (THREE.HemisphereLight) scene.add(new THREE.HemisphereLight(0xe4f3ff, 0x5c8f4f, 0.5));
  scene.add(new THREE.AmbientLight(0xffffff, THREE.HemisphereLight ? 0.16 : 0.72));
  const sun = new THREE.DirectionalLight(0xfff1d2, 0.72);
  sun.position.set(140, 180, 100);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd9ff, 0.14);
  fill.position.set(-80, 40, -70);
  scene.add(fill);

  // Himmelskuppel mit Farbverlauf (Vertex-Farben, einmalig berechnet). fog:false,
  // sonst färbt der Nebel die Kuppel (Radius 700 > Nebel-Ende) komplett ein.
  const skyGeo = new THREE.SphereGeometry(700, 24, 12);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, fog: false, depthWrite: false, vertexColors: true });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
  function paintSky(top, horizon) {
    const pos = skyGeo.attributes && skyGeo.attributes.position;
    if (!pos || !THREE.Color || !THREE.BufferAttribute) { skyMat.vertexColors = false; skyMat.color.setHex(top); return; }
    const ct = new THREE.Color(top), ch = new THREE.Color(horizon), c = new THREE.Color();
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.pow(Math.min(1, Math.max(0, pos.getY(i) / 700)), 0.55);
      c.copy(ch).lerp(ct, t);
      arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    skyMat.needsUpdate = true;
  }

  // Die Farbwelt der Oberfläche tönt nur den Himmel; die Szene bleibt immer
  // im Tageslicht (die Cartoon-UI nutzt durchgehend die "-dark"-Varianten).
  const SKY_PRESETS = {
    neutral: { top: 0x5fb3ff, horizon: 0xd6eeff },
    pastel:  { top: 0x8ea6ff, horizon: 0xe4e4ff },
    mint:    { top: 0x58c3e0, horizon: 0xd6f3ec },
    peach:   { top: 0x6fb6ff, horizon: 0xffe6d3 },
    sky:     { top: 0x4aa8ff, horizon: 0xd2ecff },
  };
  function applySceneTheme() {
    const theme = document.documentElement.getAttribute('data-theme') || 'dark';
    const family = theme.replace(/-dark$/, '').replace(/^(dark|light)$/, 'neutral');
    const p = SKY_PRESETS[family] || SKY_PRESETS.neutral;
    renderer.setClearColor(p.horizon);
    if (scene.fog) scene.fog.color.setHex(p.horizon);
    paintSky(p.top, p.horizon);
    // Track-Materials (Asphalt/Curbs/Wiese …) ebenfalls neu setzen.
    // window.TrackGen wird in track.js (Modul) gesetzt – beim ersten
    // Aufruf ggf. noch nicht vorhanden, dann silently skippen.
    try { window.TrackGen?.applyThemeToMaterials?.(theme); } catch (_) {}
  }
  applySceneTheme();
  const themeObserver = new MutationObserver(applySceneTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ── State ──
  let playerCar   = null;
  let ghostCars   = {};
  let raceManager = null;
  let trackData   = null;
  let gameMode    = 'solo';
  let playerName  = 'Fahrer';
  let playerAvatar = '';
  let lobbyIntent = 'create';
  let isRacing    = false;
  let inputLocked = true;
  let selectedColorIdx = 0;
  let selectedDifficulty = 1;
  let selectedLength = 1; // 0=Kurz,1=Mittel,2=Lang,3=Sehr Lang
  let timeTrialChallenge = null;
  let timeTrialLeaderboardRows = [];
  let timeTrialGhost = null;
  let timeTrialGhostSamples = [];
  let timeTrialGhostCursor = 0;
  let timeTrialGhostSpawn = null;
  let selectedTimeTrialGhostIndex = -1;
  let timeTrialRunGhost = createEmptyTimeTrialGhost();
  let timeTrialLastSampleAt = -Infinity;
  let timeTrialLastInputMask = -1;
  let timeTrialLeaderboardHideTimer = 0;
  let resetAnimationActive = false;
  let timeTrialMenuChallenges = [];
  let activeTournamentChallenge = null;
  let timeTrialCountdownTimer = 0;
  let timeTrialPendingFlush = null;
  let readyUpdatePending = false;
  let onlineStartPending = false;
  const timeTrialLeaderboardCache = new Map();
  let remoteFinishSeen = new Set();
  const lobbyEmoji = (value, seed) => window.SpioniroPlayerIdentity?.avatarFor
    ? window.SpioniroPlayerIdentity.avatarFor(value, seed)
    : (value || '🙂');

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
  const SCREENS = ['screenHome','screenTimeTrial','screenSoloSetup','screenOnlineMenu','screenLobby','screenResults'];

  function showScreen(id) {
    SCREENS.forEach(s => {
      const el = document.getElementById(s);
      if (el) el.classList.toggle('hidden', s !== id);
    });
    const tb = document.getElementById('topbar');
    if (tb) tb.classList.toggle('hidden', id === '__racing__');
    const raceGear = document.getElementById('btnRaceSettings');
    if (raceGear) raceGear.style.display = (id === '__racing__') ? 'inline-flex' : 'none';
    // "Rennen verlassen"-Button im Settings-Sheet nur während des Rennens zeigen
    const leaveBtn = document.getElementById('btnLeaveRace');
    if (leaveBtn) leaveBtn.style.display = (id === '__racing__') ? 'inline-flex' : 'none';

    // canvas visibility
    canvas.classList.toggle('active', id === '__racing__');
    const hud = document.getElementById('hud');
    if (hud) hud.classList.toggle('active', id === '__racing__');

    if (id !== '__racing__') {
      document.body.classList.remove('racing');
      document.body.classList.remove('time-trial-racing');
    }
    if (id !== 'screenTimeTrial') stopTimeTrialCountdowns();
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
    document.addEventListener('keydown', e => {
      const resetKey = window.TR_KEYS?.reset || 'KeyR';
      if (e.code === resetKey && isRacing && gameMode === 'timeTrial' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!e.repeat) resetCurrentCar();
        e.preventDefault();
        return;
      }
      const m=buildKmap();
      if (!inputLocked && m[e.code]) input[m[e.code]] = true;
    });
    document.addEventListener('keyup',   e => { const m=buildKmap(); if (m[e.code]) input[m[e.code]] = false; });
    [canvas, document.getElementById('controls')].forEach(el => {
      if (!el) return;
      ['touchstart','touchmove','touchend','touchcancel'].forEach(ev =>
        el.addEventListener(ev, e => e.preventDefault(), { passive: false })
      );
    });
  }

  // ── Race core ──
  // Wichtig: Räumt ALLE Race-spezifischen State-Variablen + Three.js-Ressourcen.
  // Wird beim Verlassen, beim Wechsel zur Results-Page und vor jedem neuen
  // Race-Start aufgerufen, damit weder Geometrie noch Hindernisse aus der
  // vorigen Runde übrig bleiben.
  function clearRace() {
    isRacing = false;
    inputLocked = true;
    resetAnimationActive = false;
    if (playerCar) { playerCar.dispose(); playerCar = null; }
    if (timeTrialGhost) { timeTrialGhost.dispose(); timeTrialGhost = null; }
    Object.values(ghostCars).forEach(g => g.dispose());
    ghostCars = {};
    if (trackData) {
      // Bevorzugt: dispose() der Pipeline (gibt Geometrien frei).
      try {
        if (typeof trackData._dispose === 'function') trackData._dispose();
        else if (trackData.group && trackData.group.parent) trackData.group.parent.remove(trackData.group);
      } catch (_) {}
      trackData = null;
    }
    if (raceManager) { raceManager.stop(); raceManager = null; }
    input.left = input.right = input.accel = input.brake = false;
    remoteFinishSeen = new Set();
    timeTrialGhostSamples = [];
    timeTrialGhostCursor = 0;
    timeTrialGhostSpawn = null;
    selectedTimeTrialGhostIndex = -1;
    timeTrialRunGhost = createEmptyTimeTrialGhost();
    timeTrialLastSampleAt = -Infinity;
    timeTrialLastInputMask = -1;
    window._raceStartTime = 0;
    const controls = document.getElementById('controls');
    if (controls) controls.classList.remove('active');
    const ttPanel = document.getElementById('ttRacePanel');
    clearTimeout(timeTrialLeaderboardHideTimer);
    timeTrialLeaderboardHideTimer = 0;
    if (ttPanel) {
      ttPanel.classList.remove('is-leaving');
      ttPanel.hidden = true;
    }
  }

  function startRace(seed, remotePlayers, raceContract = null) {
    if (gameMode === 'multi' && Number.isFinite(raceContract?.trackVersion)) {
      const localVersion = Number(window.TrackGen?.TRACK_VERSION) || 0;
      if (localVersion !== Number(raceContract.trackVersion)) {
        showToast('Streckenversion abweichend – bitte Seite neu laden.');
        inputLocked = true;
        return;
      }
    }
    clearRace();
    document.body.classList.add('racing');
    document.body.classList.toggle('time-trial-racing', gameMode === 'timeTrial');

    // Multi: vor jedem Rundenstart ALLE per-Runde-Felder im MP-Manager löschen
    // (Ghost-Buffer, finished, lap, wpIdx, _lastOut). Sonst sickern alte
    // "finished=true"-States aus der vorherigen Runde durch und der frische
    // Ghost-Car wird sofort unsichtbar gemacht (Bug: "Spieler verschwindet").
    if (gameMode === 'multi' && MultiplayerManager.resetForNewRound) {
      MultiplayerManager.resetForNewRound();
    }

    const diff = selectedDifficulty;
    if (window.TurboConfig && window.TurboConfig.track) {
      window.TurboConfig.track.difficulty = diff;
      window.TurboConfig.track.trackLength = selectedLength;
    }
    trackData = TrackGen.generate(scene, seed, diff);
    if (gameMode === 'timeTrial') trackData.laps = timeTrialChallenge?.laps || 3;
    trackData.trackSignature = TrackGen.signature?.(trackData) || null;
    if (gameMode === 'multi' && raceContract?.trackSignature
        && trackData.trackSignature !== raceContract.trackSignature) {
      console.error('[TurboRush] Track-Signatur stimmt nicht überein.', {
        expected: raceContract.trackSignature,
        actual: trackData.trackSignature,
      });
      clearRace();
      document.body.classList.remove('racing', 'time-trial-racing');
      showScreen('screenLobby');
      showToast('Strecke stimmt nicht überein – Rennen wurde sicher gestoppt.');
      return;
    }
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

    if (gameMode === 'timeTrial') {
      timeTrialGhostSpawn = { segments, obstacles, start: p0, startYaw };
    }

    // Multi: für JEDEN Lobby-Spieler (außer mir) einen frischen Ghost erzeugen,
    // auf eine eindeutige Startposition setzen UND sichtbar machen. Wir nutzen
    // die Lobby-Player-Liste statt remotePlayers (die nur Spieler enthält, die
    // schon Positionen gebroadcasted haben → bei frischem Start = leer).
    let spawnSlot = 1;
    if (gameMode === 'multi' && MultiplayerManager.playerList) {
      const myId = MultiplayerManager.getMyId?.();
      MultiplayerManager.playerList().forEach(p => {
        if (p.isMe || p.id === myId) return;
        const gc = CarFactory.create(scene, p.colorIdx, p.name, segments, obstacles);
        gc.state._mpId = p.id;
        const pi = spawnPos(spawnSlot++);
        gc.setPos(pi.x, pi.z, startYaw);
        gc.root.visible = true;          // explizit sichtbar (Default true, sicher ist sicher)
        ghostCars[p.id] = gc;
      });
    } else {
      (remotePlayers || []).forEach((rp, i) => {
        const gc = CarFactory.create(scene, rp.colorIdx, rp.name, segments, obstacles);
        gc.state._mpId = rp.id;
        const pi = spawnPos(i + 1);
        gc.setPos(pi.x, pi.z, startYaw);
        gc.root.visible = true;
        ghostCars[rp.id] = gc;
      });
    }

    // onLocalFinish: SOFORT beim eigenen Zieleinlauf broadcasten, damit
    // andere Clients die eigene Zeit in ihren Results sehen — auch wenn
    // unser onRaceFinished erst Sekunden später (alle fertig) feuert.
    const sendLocalFinishOnce = (timeMs) => {
      if (gameMode === 'multi' && MultiplayerManager.sendFinish) {
        MultiplayerManager.sendFinish(timeMs | 0);
      }
    };
    raceManager = RaceManager.create(
      scene,
      camera,
      trackData,
      playerCar,
      onRaceFinished,
      sendLocalFinishOnce,
      {
        startTimerOnMove: gameMode === 'timeTrial',
        onTimerStart: () => {
          if (gameMode === 'timeTrial') hideTimeTrialLeaderboard();
        },
      },
    );
    raceManager.start([playerCar, ...Object.values(ghostCars)], onRaceFinished);

    const ctrlEl = document.getElementById('controls');
    if (ctrlEl) {
      const mobile = window.TR_isMobile ? window.TR_isMobile() : ('ontouchstart' in window);
      ctrlEl.style.removeProperty('display');
      ctrlEl.classList.toggle('active', mobile);
    }
    showScreen('__racing__');
    isRacing = true;

    if (gameMode === 'timeTrial') showTimeTrialRaceLeaderboard();

    if (gameMode === 'multi') MultiplayerManager.startSync(playerCar);

    const unlockRace = () => {
      inputLocked = false;
      if (gameMode !== 'timeTrial') showToast('LOS!');
    };
    if (gameMode === 'timeTrial') {
      // Im Time Trial beginnt die Zeit ohnehin erst mit der ersten Bewegung.
      // Deshalb direkt freigeben und den 3-2-1-Countdown komplett überspringen.
      unlockRace();
    } else {
      RaceManager.runCountdown(unlockRace, { startTimer: true });
    }
  }

  function resetCurrentCar() {
    if (gameMode !== 'timeTrial' || !isRacing || !playerCar || !raceManager?.resetPlayer || resetAnimationActive) return;
    resetAnimationActive = true;
    inputLocked = true;
    input.left = input.right = input.accel = input.brake = false;
    const resetManager = raceManager;
    const resetCar = playerCar;
    const flash = document.getElementById('raceResetFlash');
    const animation = flash?.animate
      ? flash.animate(
          [
            { opacity: 0 },
            { opacity: 0.92, offset: 0.42 },
            { opacity: 0.92, offset: 0.56 },
            { opacity: 0 },
          ],
          { duration: 340, easing: 'cubic-bezier(.4,0,.2,1)' },
        )
      : null;

    setTimeout(() => {
      if (!isRacing || raceManager !== resetManager || playerCar !== resetCar || !resetManager?.resetPlayer) return;
      resetManager.resetPlayer(gameMode === 'timeTrial');
      if (gameMode === 'timeTrial') {
        timeTrialRunGhost = createEmptyTimeTrialGhost();
        timeTrialLastSampleAt = -Infinity;
        timeTrialLastInputMask = -1;
        timeTrialGhostCursor = 0;
        positionTimeTrialGhost(0, true);
        showTimeTrialRaceLeaderboard();
      }
    }, 165);

    const finishReset = () => {
      resetAnimationActive = false;
      inputLocked = !isRacing;
    };
    if (animation) animation.finished.then(finishReset).catch(finishReset);
    setTimeout(finishReset, 370);
  }

  function onRaceFinished(results) {
    isRacing = false;
    inputLocked = true;
    if (raceManager) raceManager.stop();
    document.getElementById('controls').classList.remove('active');
    if (gameMode === 'multi') {
      MultiplayerManager.stopSync();
      // Fallback: Wenn der lokale Spieler NICHT ins Ziel kam (Timeout),
      // dann hat sendLocalFinishOnce nie gefeuert – senden wir hier 0
      // damit andere wissen "fertig (DNF)".
      const me = results.find(r => r.name === playerName);
      if (me && !me.finished) {
        MultiplayerManager.sendFinish(0);
      }
    }
    // Kleine Verzögerung, damit Realtime-Finish-Events der anderen Spieler
    // noch ankommen können bevor wir die Result-Liste rendern.
    setTimeout(() => {
      // Frische Ergebnisse erneut holen (race.js getResults nutzt aktualisierte
      // tr.finished / tr.finishTime auch nach onRemoteFinish-Updates).
      const finalResults = raceManager && raceManager.getResults
        ? raceManager.getResults()
        : results;
      renderResults(finalResults);
      showScreen('screenResults');
    }, 350);
  }

  // „Rennen verlassen“ (Zahnrad → Einstellungen): moderne Rückfrage, dann sauber aussteigen.
  //   Mehrspieler: Spieler bleibt im Raum und kehrt in die Lobby zurück; die anderen fahren weiter und
  //   bekommen ein DNF (sendFinish(0)). _lastLaunchedRaceId bleibt gesetzt → dasselbe Rennen startet
  //   nicht erneut, sobald die Lobby sichtbar ist. Solo/Zeitfahren: zurück in das jeweilige Menü.
  let leavingRace = false;
  async function leaveCurrentRace() {
    if (leavingRace) return;
    const multi = gameMode === 'multi';
    leavingRace = true;
    let ok = false;
    try {
      ok = await window.SpioniroUI.confirm({
        title: 'Rennen verlassen?',
        text: multi ? 'Das Rennen läuft für die anderen weiter. Du wartest in der Lobby auf das nächste Rennen.'
          : 'Dieser Lauf wird nicht gewertet.',
        ok: multi ? 'Zur Lobby' : 'Verlassen', cancel: 'Weiterfahren',
      });
    } finally { leavingRace = false; }
    if (!ok || !isRacing && !document.body.classList.contains('racing')) return;   // inzwischen im Ziel → Ergebnis bleibt
    isRacing = false; inputLocked = true;
    if (multi) {
      try { MultiplayerManager.sendFinish(0); } catch (_) {}
      try { MultiplayerManager.stopSync(); } catch (_) {}
      MultiplayerManager.setReady(false);
      resetReadyButton();
      clearRace();
      _navStack = ['home', 'onlineMenu', 'lobby'];
      showScreen('screenLobby');
      renderOnlinePlayers(MultiplayerManager.playerList?.() || []);
      syncSocialTurbo('IN_LOBBY');
      return;
    }
    clearRace();
    if (gameMode === 'timeTrial') { _navStack = ['home', 'timeTrial']; showScreen('screenTimeTrial'); renderTimeTrialScreen(); return; }
    _navStack = ['home', 'soloSetup'];
    showScreen('screenSoloSetup');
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
    // Sichtbarkeit: NUR ausblenden, wenn der Spieler in DIESER aktuellen Runde
    // wirklich finished ist (hasFinished + finishTime gesetzt). Ein simpler
    // "rp.finished=true"-Flag reicht nicht, weil Snapshots aus alten Runden
    // den Wert noch true liefern könnten und den frischen Ghost direkt
    // unsichtbar machen würden.
    positions.forEach(rp => {
      const g = ghostCars[rp.id];
      if (!g) return;
      const finishedNow = !!rp.finished && !!g.state.hasFinished;
      g.root.visible = !finishedNow;
    });
  }

  function applyInterpolatedGhost(rp, dt) {
    const g = ghostCars[rp.id];
    if (!g || rp.x == null) return;
    // Initialisierung: erstes Sample → direkt setzen ohne Lerp
    if (!g.state._netInitialized) {
      g.state.x = rp.x; g.state.z = rp.z; g.state.yaw = rp.yaw || 0;
      g.state._netInitialized = true;
    } else {
      const dx = rp.x - g.state.x;
      const dz = rp.z - g.state.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > 900) {
        // Nur nach einem echten Reconnect/Teleport hart setzen. Normale kurze
        // Netzlücken werden weich aufgeholt und erzeugen keinen sichtbaren Snap.
        g.state.x = rp.x; g.state.z = rp.z; g.state.yaw = rp.yaw || 0;
      } else {
        // Zeitbasierte Glättung fühlt sich bei 30, 60, 120 und 240 FPS gleich an.
        const seconds = Math.max(1 / 240, Math.min(Number(dt) || 1 / 60, 1 / 20));
        const followRate = dist2 > 144 ? 24 : dist2 > 16 ? 19 : 14;
        const k = 1 - Math.exp(-followRate * seconds);
        g.state.x += dx * k;
        g.state.z += dz * k;
        // Yaw shortest-arc lerp
        let dyaw = (rp.yaw || 0) - (g.state.yaw || 0);
        while (dyaw >  Math.PI) dyaw -= 2 * Math.PI;
        while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
        const yawK = 1 - Math.exp(-18 * seconds);
        g.state.yaw = (g.state.yaw || 0) + dyaw * yawK;
      }
    }
    g.root.position.set(g.state.x, 0.4, g.state.z);
    g.root.rotation.y = g.state.yaw;
  }

  // Ghost-Refresh (interpolierte Snapshots) – wird pro Frame aufgerufen.
  // Hier passiert das EINZIGE Schreiben der Position auf das Ghost-Mesh.
  function refreshInterpolatedGhosts(dt) {
    if (gameMode !== 'multi' || !MultiplayerManager.interpolatedRemote) return;
    const snap = MultiplayerManager.interpolatedRemote(Date.now());
    if (!snap) return;
    snap.forEach(rp => applyInterpolatedGhost(rp, dt));
    if (raceManager) raceManager.setGhostPositions(snap);
  }

  function normalizedGhostSamples(value) {
    let data = value;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (_) { return []; }
    }
    if (data && !Array.isArray(data)) {
      if (Array.isArray(data.keyframes)) data = data.keyframes;
      else if (Array.isArray(data.samples)) data = data.samples;
    }
    if (!Array.isArray(data)) return [];
    return data
      .filter(sample => Array.isArray(sample) && sample.length >= 4 && sample.every(Number.isFinite))
      .map(sample => [Math.max(0, +sample[0]), +sample[1], +sample[2], +sample[3]])
      .sort((a, b) => a[0] - b[0]);
  }

  function validTimeTrialGhost(row) {
    return !!row
      && Number(row.seed) === Number(timeTrialChallenge?.seed)
      && normalizedGhostSamples(row.ghost_data).length > 1;
  }

  function createTimeTrialGhost(row) {
    if (timeTrialGhost) {
      timeTrialGhost.dispose();
      timeTrialGhost = null;
    }
    timeTrialGhostSamples = [];
    timeTrialGhostCursor = 0;
    if (!validTimeTrialGhost(row) || !timeTrialGhostSpawn) return;
    const { segments, obstacles, start, startYaw } = timeTrialGhostSpawn;
    timeTrialGhostSamples = normalizedGhostSamples(row.ghost_data);
    const ghostName = `Geist · ${row.display_name || row.username || 'Bestzeit'}`;
    timeTrialGhost = CarFactory.create(scene, 4, ghostName, segments, obstacles);
    timeTrialGhost.state._ttGhost = true;
    timeTrialGhost.setPos(start.x, start.z, startYaw);
    timeTrialGhost.root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.material) return;
      mesh.material = mesh.material.clone();
      mesh.material.transparent = true;
      mesh.material.opacity = Math.min(mesh.material.opacity ?? 1, 0.34);
      mesh.material.depthWrite = false;
    });
    positionTimeTrialGhost(0, true);
  }

  function selectTimeTrialGhost(index) {
    const nextIndex = Number(index);
    if (!Number.isInteger(nextIndex) || !validTimeTrialGhost(timeTrialLeaderboardRows[nextIndex])) return;
    selectedTimeTrialGhostIndex = selectedTimeTrialGhostIndex === nextIndex ? -1 : nextIndex;
    createTimeTrialGhost(selectedTimeTrialGhostIndex >= 0 ? timeTrialLeaderboardRows[selectedTimeTrialGhostIndex] : null);
    showTimeTrialRaceLeaderboard();
  }

  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t
      + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
      + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }

  function positionTimeTrialGhost(elapsedMs, force) {
    if (!timeTrialGhost || timeTrialGhostSamples.length < 2) return;
    const samples = timeTrialGhostSamples;
    const elapsed = Math.max(0, Number(elapsedMs) || 0);
    if (elapsed > samples[samples.length - 1][0] + 800) {
      timeTrialGhost.root.visible = false;
      return;
    }
    timeTrialGhost.root.visible = true;
    if (force || timeTrialGhostCursor >= samples.length - 1 || elapsed < samples[timeTrialGhostCursor][0]) {
      timeTrialGhostCursor = 0;
    }
    while (timeTrialGhostCursor < samples.length - 2 && samples[timeTrialGhostCursor + 1][0] <= elapsed) {
      timeTrialGhostCursor++;
    }
    const a = samples[timeTrialGhostCursor];
    const b = samples[Math.min(timeTrialGhostCursor + 1, samples.length - 1)];
    const before = samples[Math.max(0, timeTrialGhostCursor - 1)];
    const after = samples[Math.min(samples.length - 1, timeTrialGhostCursor + 2)];
    const span = Math.max(1, b[0] - a[0]);
    const k = Math.max(0, Math.min(1, (elapsed - a[0]) / span));
    let yawDelta = b[3] - a[3];
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    // Cubic interpolation removes visible 10/20-Hz steps while sparse
    // correction points keep the ghost exactly on the recorded route.
    const x = catmullRom(before[1], a[1], b[1], after[1], k);
    const z = catmullRom(before[2], a[2], b[2], after[2], k);
    const yaw = a[3] + yawDelta * k;
    timeTrialGhost.state.x = x;
    timeTrialGhost.state.z = z;
    timeTrialGhost.state.yaw = yaw;
    timeTrialGhost.root.position.set(x, 0.4, z);
    timeTrialGhost.root.rotation.y = yaw;
  }

  function createEmptyTimeTrialGhost() {
    return { version: 2, inputs: [], keyframes: [], duration_ms: 0 };
  }

  function timeTrialInputMask() {
    return (input.left ? 1 : 0)
      | (input.right ? 2 : 0)
      | (input.accel ? 4 : 0)
      | (input.brake ? 8 : 0);
  }

  function appendTimeTrialKeyframe(elapsed) {
    if (!playerCar || timeTrialRunGhost.keyframes.length >= 3000) return;
    timeTrialRunGhost.keyframes.push([
      Math.max(0, Math.round(elapsed)),
      +playerCar.state.x.toFixed(2),
      +playerCar.state.z.toFixed(2),
      +playerCar.state.yaw.toFixed(3),
    ]);
  }

  function recordAndReplayTimeTrial(now) {
    if (gameMode !== 'timeTrial' || !playerCar || !raceManager) return;
    const start = window._raceStartTime || 0;
    if (!start) {
      positionTimeTrialGhost(0);
      return;
    }
    const elapsed = Math.max(0, now - start);
    if (!playerCar.state.hasFinished) {
      const mask = timeTrialInputMask();
      if (mask !== timeTrialLastInputMask && timeTrialRunGhost.inputs.length < 20000) {
        timeTrialRunGhost.inputs.push([Math.round(elapsed), mask]);
        timeTrialLastInputMask = mask;
      }
      // Only four numbers every 250 ms. Input changes preserve driving intent;
      // sparse poses correct unavoidable device/frame-rate drift.
      if (elapsed - timeTrialLastSampleAt >= 250) {
        timeTrialLastSampleAt = elapsed;
        appendTimeTrialKeyframe(elapsed);
      }
    }
    positionTimeTrialGhost(elapsed);
  }

  function hideTimeTrialLeaderboard() {
    const panel = document.getElementById('ttRacePanel');
    if (!panel || panel.hidden || panel.classList.contains('is-leaving')) return;
    clearTimeout(timeTrialLeaderboardHideTimer);
    panel.classList.add('is-leaving');
    timeTrialLeaderboardHideTimer = setTimeout(() => {
      panel.hidden = true;
      panel.classList.remove('is-leaving');
      timeTrialLeaderboardHideTimer = 0;
    }, 250);
  }

  function showTimeTrialRaceLeaderboard() {
    const panel = document.getElementById('ttRacePanel');
    const title = document.getElementById('ttRacePanelTitle');
    const body = document.getElementById('ttRaceLeaderboard');
    if (!panel || !body || !timeTrialChallenge) return;
    clearTimeout(timeTrialLeaderboardHideTimer);
    timeTrialLeaderboardHideTimer = 0;
    panel.classList.remove('is-leaving');
    panel.hidden = false;
    if (title) {
      const label = timeTrialChallenge.type === 'tournament'
        ? 'TURNIER'
        : timeTrialChallenge.type === 'weekly'
        ? '7 TAGE'
        : timeTrialChallenge.type === 'three_hour' ? '3 STUNDEN' : 'DAILY';
      title.textContent = `${label} · TOP 10`;
    }
    body.innerHTML = timeTrialLeaderboardHtml(timeTrialLeaderboardRows, true);
  }

  // ── UI Rendering ──
  function timeTrialAvatar(row) {
    const value = row.avatar || '👤';
    return window.SpioniroPlayerIdentity?.avatarHtml
      ? window.SpioniroPlayerIdentity.avatarHtml(value)
      : window.SpioniroAvatars?.svg ? window.SpioniroAvatars.svg(value) : `<span data-avatar>${esc(value)}</span>`;
  }

  function timeTrialLeaderboardHtml(rows, interactive = false) {
    if (!rows || !rows.length) return interactive
      ? '<div class="tt-empty">Noch keine Geist-Zeit für diese Strecke.</div>'
      : '<div class="tt-empty">Noch keine Zeiten.</div>';
    return rows.slice(0, 10).map((row, index) => {
      const name = window.SpioniroPlayerIdentity?.render(row,{avatar:true}) || `${timeTrialAvatar(row)} ${esc(row.display_name || row.username || 'Fahrer')}`;
      const selectable = interactive && validTimeTrialGhost(row);
      const driver = interactive
        ? `<div style="display:flex;align-items:center;gap:6px;min-width:0">${name}<button class="tt-ghost-select${selectedTimeTrialGhostIndex === index ? ' selected' : ''}" type="button" data-tt-ghost-index="${index}"${selectable ? '' : ' disabled'} title="${selectable ? 'Geist anzeigen' : 'Kein Geist verfügbar'}" aria-label="Geist von ${esc(row.display_name || row.username || 'Fahrer')} anzeigen">${window.SpioniroIcons?.svg('ghost') || '◉'}</button></div>`
        : `<strong>${name}</strong>`;
      return `
      <div class="tt-row">
        <span>${esc(row.rank)}.</span>
        ${driver}
        <time>${esc(TurboTimeTrial.formatTime(row.time_ms))}</time>
      </div>`;
    }).join('');
  }

  async function loadTimeTrialLeaderboard(challenge) {
    const id = challenge.type === 'tournament'
      ? 'ttTournamentLeaderboard'
      : challenge.type === 'weekly'
      ? 'ttWeeklyLeaderboard'
      : challenge.type === 'three_hour' ? 'ttThreeHourLeaderboard' : 'ttDailyLeaderboard';
    const target = document.getElementById(id);
    if (!target) return;
    try {
      const rows = challenge.type === 'tournament'
        ? await TurboTimeTrial.tournamentLeaderboard(challenge.tournamentId, 10)
        : await TurboTimeTrial.leaderboard(challenge.type, 10);
      timeTrialLeaderboardCache.set(challenge.cacheKey || challenge.type, rows);
      target.innerHTML = timeTrialLeaderboardHtml(rows);
      return rows;
    } catch (_) {
      target.innerHTML = '<div class="tt-empty">Bestenliste wird mit dem Datenbank-Update aktiviert.</div>';
      return [];
    }
  }

  function drawTimeTrialMap(challenge) {
    const canvasId = challenge.type === 'tournament'
      ? 'ttTournamentMap'
      : challenge.type === 'weekly'
      ? 'ttWeeklyMap'
      : challenge.type === 'three_hour' ? 'ttThreeHourMap' : 'ttDailyMap';
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.TrackGen?.buildTopology) return;

    const topology = window.TrackGen.buildTopology({
      seed: challenge.seed,
      difficulty: challenge.difficulty,
      length: challenge.length,
      type: challenge.trackType,
    });
    const nodes = topology?.graph?.nodes || [];
    if (nodes.length < 3) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = Math.max(260, Math.round(canvas.clientWidth || 440));
    const cssHeight = Math.max(150, Math.round(cssWidth * 0.625));
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(document.documentElement);
    const surface = styles.getPropertyValue('--surface2').trim() || '#13131f';
    const border = styles.getPropertyValue('--border').trim() || '#2b2940';
    const ink = styles.getPropertyValue('--ink').trim() || '#ededf5';
    const accent = styles.getPropertyValue('--accent').trim() || '#7c5cfc';
    const green = styles.getPropertyValue('--green').trim() || '#4ade80';
    ctx.fillStyle = surface;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    nodes.forEach(node => {
      minX = Math.min(minX, node.pos.x); maxX = Math.max(maxX, node.pos.x);
      minZ = Math.min(minZ, node.pos.z); maxZ = Math.max(maxZ, node.pos.z);
    });
    const padding = 26;
    const scale = Math.min(
      (cssWidth - padding * 2) / Math.max(1, maxX - minX),
      (cssHeight - padding * 2) / Math.max(1, maxZ - minZ),
    );
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const px = x => cssWidth * 0.5 + (x - centerX) * scale;
    const py = z => cssHeight * 0.5 + (z - centerZ) * scale;
    const trace = () => {
      ctx.beginPath();
      nodes.forEach((node, index) => {
        if (index) ctx.lineTo(px(node.pos.x), py(node.pos.z));
        else ctx.moveTo(px(node.pos.x), py(node.pos.z));
      });
      ctx.closePath();
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    trace();
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(8, (nodes[0].width || 18) * scale + 5);
    ctx.stroke();
    trace();
    ctx.strokeStyle = '#353945';
    ctx.lineWidth = Math.max(5, (nodes[0].width || 18) * scale);
    ctx.stroke();
    trace();
    ctx.setLineDash([5, 7]);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    const start = nodes.find(node => node.flags?.startLine) || nodes[0];
    const halfRoad = (start.width || 18) * 0.48;
    ctx.beginPath();
    ctx.moveTo(px(start.pos.x - start.right.x * halfRoad), py(start.pos.z - start.right.z * halfRoad));
    ctx.lineTo(px(start.pos.x + start.right.x * halfRoad), py(start.pos.z + start.right.z * halfRoad));
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = green;
    ctx.beginPath();
    ctx.arc(px(start.pos.x), py(start.pos.z), 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function timeTrialPrefix(type) {
    return type === 'tournament' ? 'ttTournament'
      : type === 'weekly' ? 'ttWeekly' : type === 'three_hour' ? 'ttThreeHour' : 'ttDaily';
  }

  function formatChallengeRemaining(milliseconds, prefix = 'Noch') {
    const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    return days ? `${prefix} ${days}T ${clock}` : `${prefix} ${clock}`;
  }

  function stopTimeTrialCountdowns() {
    if (timeTrialCountdownTimer) window.clearInterval(timeTrialCountdownTimer);
    timeTrialCountdownTimer = 0;
  }

  function updateTimeTrialCountdowns() {
    const now = Date.now();
    if (timeTrialMenuChallenges.some(challenge => (
      challenge.isUpcoming ? challenge.startsAt : challenge.endsAt
    ) <= now)) {
      renderTimeTrialScreen();
      return;
    }
    timeTrialMenuChallenges.forEach(challenge => {
      const target = document.getElementById(`${timeTrialPrefix(challenge.type)}Remaining`);
      const deadline = challenge.isUpcoming ? challenge.startsAt : challenge.endsAt;
      if (target) target.textContent = formatChallengeRemaining(
        deadline - now,
        challenge.isUpcoming ? 'Start in' : 'Noch'
      );
    });
  }

  function renderTimeTrialScreen() {
    const daily = TurboTimeTrial.challenge('daily');
    const threeHour = TurboTimeTrial.challenge('three_hour');
    const weekly = TurboTimeTrial.challenge('weekly');
    timeTrialMenuChallenges = [threeHour, daily, weekly];
    document.getElementById('ttDailyKey').textContent = daily.key;
    const threeHourStart = Number(threeHour.key.slice(11, 13));
    const threeHourEnd = (threeHourStart + 3) % 24;
    document.getElementById('ttThreeHourKey').textContent = `${String(threeHourStart).padStart(2, '0')}:00–${String(threeHourEnd).padStart(2, '0')}:00 Berlin`;
    document.getElementById('ttWeeklyKey').textContent = `Woche ab ${weekly.key}`;
    document.getElementById('ttDailySeed').textContent = `#${daily.seed}`;
    document.getElementById('ttThreeHourSeed').textContent = `#${threeHour.seed}`;
    document.getElementById('ttWeeklySeed').textContent = `#${weekly.seed}`;
    document.getElementById('ttDailyDifficulty').textContent = daily.difficultyLabel;
    document.getElementById('ttThreeHourDifficulty').textContent = threeHour.difficultyLabel;
    document.getElementById('ttWeeklyDifficulty').textContent = weekly.difficultyLabel;
    document.getElementById('ttDailyLength').textContent = daily.lengthLabel;
    document.getElementById('ttThreeHourLength').textContent = threeHour.lengthLabel;
    document.getElementById('ttWeeklyLength').textContent = weekly.lengthLabel;
    drawTimeTrialMap(daily);
    drawTimeTrialMap(threeHour);
    drawTimeTrialMap(weekly);
    loadTimeTrialLeaderboard(daily);
    loadTimeTrialLeaderboard(threeHour);
    loadTimeTrialLeaderboard(weekly);
    loadActiveTournament();
    stopTimeTrialCountdowns();
    updateTimeTrialCountdowns();
    timeTrialCountdownTimer = window.setInterval(updateTimeTrialCountdowns, 1000);
    flushPendingTimeTrialRuns();
  }

  async function loadActiveTournament() {
    const card = document.getElementById('ttTournamentCard');
    if (!card || !window.TurboTimeTrial?.activeTournaments) return;
    // Standardzustand ist unsichtbar. Der Server darf entweder das laufende
    // Turnier oder das naechste geplante Turnier einblenden.
    activeTournamentChallenge = null;
    card.hidden = true;
    card.classList.add('hidden');
    card.classList.remove('tt-tournament-upcoming');
    try {
      const rows = await TurboTimeTrial.activeTournaments();
      const now = Date.now();
      const activeRow = rows.find(item => item.status === 'active'
        && Date.parse(item.starts_at) <= now
        && Date.parse(item.ends_at) > now) || null;
      const upcomingRow = rows.find(item => item.status === 'scheduled'
        && Date.parse(item.starts_at) > now
        && Date.parse(item.ends_at) > Date.parse(item.starts_at)) || null;
      const row = activeRow || upcomingRow;
      if (!row) {
        return;
      }
      const isUpcoming = !activeRow;
      const difficultyLabels = ['Leicht', 'Mittel', 'Schwer', 'Extrem'];
      const lengthLabels = ['Kurz', 'Mittellang', 'Lang', 'Extrem lang'];
      activeTournamentChallenge = {
        type: 'tournament', tournamentId: row.id, cacheKey: `tournament:${row.id}`,
        key: row.id, startsAt: Date.parse(row.starts_at), endsAt: Date.parse(row.ends_at),
        isUpcoming, seed: Number(row.seed),
        difficulty: Number(row.difficulty), difficultyLabel: difficultyLabels[row.difficulty] || 'Schwer',
        length: Number(row.track_length), lengthLabel: lengthLabels[row.track_length] || 'Mittellang',
        trackType: row.track_type || 'classic', obstacleCount: Number(row.obstacle_count || 10),
        trackVersion: 16, laps: Number(row.laps || 3), label: row.title || 'Turbo-Rush-Turnier',
      };
      if (!timeTrialMenuChallenges.some(challenge => challenge.type === 'tournament')) {
        timeTrialMenuChallenges.push(activeTournamentChallenge);
      }
      document.getElementById('ttTournamentTitle').textContent = row.title;
      document.getElementById('ttTournamentPrize').textContent = `Gewinn: ${row.prize_label}`;
      document.getElementById('ttTournamentSeed').textContent = `#${row.seed}`;
      document.getElementById('ttTournamentDifficulty').textContent = activeTournamentChallenge.difficultyLabel;
      document.getElementById('ttTournamentLength').textContent = `${activeTournamentChallenge.lengthLabel} · ${activeTournamentChallenge.laps} Runden`;
      const startButton = document.getElementById('btnTournamentStart');
      startButton.disabled = isUpcoming;
      startButton.textContent = isUpcoming ? 'Noch gesperrt' : 'Turnier starten';
      startButton.onclick = isUpcoming ? null : () => startTimeTrial(activeTournamentChallenge);
      card.classList.toggle('tt-tournament-upcoming', isUpcoming);
      card.hidden = false;
      card.classList.remove('hidden');
      if (!isUpcoming) {
        drawTimeTrialMap(activeTournamentChallenge);
        loadTimeTrialLeaderboard(activeTournamentChallenge);
      }
      updateTimeTrialCountdowns();
    } catch (_) {
      activeTournamentChallenge = null;
      card.hidden = true;
      card.classList.add('hidden');
      card.classList.remove('tt-tournament-upcoming');
    }
  }

  function flushPendingTimeTrialRuns() {
    if (timeTrialPendingFlush || !window.TurboTimeTrial?.flushPendingRuns) return timeTrialPendingFlush;
    timeTrialPendingFlush = TurboTimeTrial.flushPendingRuns()
      .then(uploaded => {
        const types = [...new Set((uploaded || []).map(run => run.period_type))];
        types.forEach(type => {
          timeTrialLeaderboardCache.delete(type);
          const current = TurboTimeTrial.challenge(type);
          loadTimeTrialLeaderboard(current);
        });
        if (types.length && window.showToast) showToast('Gespeicherte Time-Trial-Geister wurden hochgeladen.');
        return uploaded;
      })
      .catch(() => [])
      .finally(() => { timeTrialPendingFlush = null; });
    return timeTrialPendingFlush;
  }

  async function startTimeTrial(type) {
    timeTrialChallenge = typeof type === 'object' ? { ...type } : TurboTimeTrial.challenge(type);
    gameMode = 'timeTrial';
    selectedDifficulty = timeTrialChallenge.difficulty;
    selectedLength = timeTrialChallenge.length;
    if (window.TurboConfig?.track) {
      window.TurboConfig.track.difficulty = selectedDifficulty;
      window.TurboConfig.track.trackLength = selectedLength;
      window.TurboConfig.track.trackType = timeTrialChallenge.trackType;
      window.TurboConfig.track.obstacleCount = timeTrialChallenge.obstacleCount;
    }
    playerName = loadName() || window.SpioniroAccount?.getDisplayName?.() || 'Fahrer';
    const leaderboardKey = timeTrialChallenge.cacheKey || timeTrialChallenge.type;
    timeTrialLeaderboardRows = timeTrialLeaderboardCache.get(leaderboardKey) || [];
    if (!timeTrialLeaderboardRows.length) {
      try {
        timeTrialLeaderboardRows = timeTrialChallenge.type === 'tournament'
          ? await TurboTimeTrial.tournamentLeaderboard(timeTrialChallenge.tournamentId, 10)
          : await TurboTimeTrial.leaderboard(timeTrialChallenge.type, 10);
        timeTrialLeaderboardCache.set(leaderboardKey, timeTrialLeaderboardRows);
      } catch (_) {
        timeTrialLeaderboardRows = [];
      }
    }
    startRace(timeTrialChallenge.seed, []);
  }

  async function submitTimeTrialResult(result) {
    const status = document.getElementById('timeTrialResultStatus');
    if (!timeTrialChallenge || !result?.finished) {
      if (status) status.textContent = 'Der Lauf wurde nicht vollständig beendet.';
      return;
    }
    const timeMs = Number.isFinite(result.timeMs)
      ? Math.round(result.timeMs)
      : Math.round(Number(result.time) * 1000);
    if (!Number.isFinite(timeMs) || timeMs <= 0) {
      if (status) status.textContent = 'Die Laufzeit konnte nicht gespeichert werden.';
      return;
    }
    timeTrialRunGhost.duration_ms = timeMs;
    const lastFrame = timeTrialRunGhost.keyframes[timeTrialRunGhost.keyframes.length - 1];
    if (!lastFrame || Math.abs(lastFrame[0] - timeMs) > 20) appendTimeTrialKeyframe(timeMs);
    const finishedChallenge = { ...timeTrialChallenge };
    if (finishedChallenge.type !== 'tournament') {
      TurboTimeTrial.rememberRun?.(
        finishedChallenge.type,
        finishedChallenge.key,
        timeMs,
        timeTrialRunGhost,
      );
    }
    try {
      const saved = finishedChallenge.type === 'tournament'
        ? await TurboTimeTrial.submitTournament(finishedChallenge.tournamentId, timeMs, timeTrialRunGhost)
        : await TurboTimeTrial.submit(finishedChallenge.type, timeMs, timeTrialRunGhost);
      if (finishedChallenge.type !== 'tournament' && saved?.ghost_saved !== false) {
        TurboTimeTrial.forgetRun?.(finishedChallenge.type, finishedChallenge.key, timeMs);
      }
      if (status) status.textContent = saved?.ghost_saved === false
        ? 'Zeit gespeichert. Der Geist wird automatisch nachgereicht.'
        : saved?.saved
          ? `Neue Bestzeit mit Geist: ${TurboTimeTrial.formatTime(saved.best_time_ms)}`
          : `Deine Bestzeit bleibt ${TurboTimeTrial.formatTime(saved?.best_time_ms || timeMs)}`;
      timeTrialLeaderboardCache.delete(finishedChallenge.cacheKey || finishedChallenge.type);
      loadTimeTrialLeaderboard(finishedChallenge);
    } catch (error) {
      const needsLogin = /anmeld/i.test(error?.message || '');
      if (status) status.textContent = finishedChallenge.type === 'tournament'
        ? (needsLogin
          ? 'Bitte anmelden und den Turnierlauf vor Ablauf erneut fahren.'
          : 'Turnierzeit konnte nicht gespeichert werden. Bitte vor Ablauf erneut fahren.')
        : needsLogin
          ? 'Geist lokal gesichert – nach der Anmeldung wird er automatisch hochgeladen.'
          : 'Geist lokal gesichert – Upload wird automatisch erneut versucht.';
    }
  }

  function renderResults(results) {
    const medals = ['1.','2.','3.'];
    const rClass = ['gold','silver','bronze'];
    const backButton = document.getElementById('btnBackToLobby');
    if (backButton) backButton.textContent = gameMode === 'timeTrial'
      ? '← Zurück zu Time Trial'
      : gameMode === 'solo' ? '← Zurück zum Solo-Setup' : '← Zurück zur Lobby';
    document.getElementById('resultsList').innerHTML = results.map((r, i) => `
      <div class="result-item">
        <div class="result-rank ${rClass[i]||''}">${medals[i]||i+1}</div>
        <div style="flex:1;font-weight:600;border-left:3px solid ${COLS[r.colorIdx%6]};padding-left:8px">${window.SpioniroPlayerIdentity?.render(r,{avatar:false})||esc(r.name)}</div>
        <div style="font-size:13px;color:var(--muted);font-family:'Syne',sans-serif">${r.finished ? r.time + 's' : '—'}</div>
      </div>`).join('');
    if (gameMode === 'timeTrial') {
      const title = document.getElementById('resultsTitle');
      if (title) title.textContent = timeTrialChallenge?.label || 'Time Trial';
      document.getElementById('resultsList').insertAdjacentHTML('beforeend',
        '<p id="timeTrialResultStatus" style="margin:14px 4px 0;text-align:center;color:var(--muted);font-size:12px">Bestzeit wird geprüft…</p>');
      submitTimeTrialResult(results[0]);
    } else {
      const title = document.getElementById('resultsTitle');
      if (title) title.textContent = 'Ergebnis';
    }
  }

  const DIFF_LABELS = ['Leicht', 'Mittel', 'Schwer', 'Extrem'];
  const LEN_LABELS  = ['Kurz', 'Mittel', 'Lang', 'Sehr lang'];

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
    // Debug-Log: hilft beim Bug-Reporting (undefined-Spieler, Ready-Sync, …)
    try {
      console.info('[TurboLobby] renderPlayers', list.map(p => ({
        id: (p.id || '').slice(0, 8), name: p.name, ready: p.ready, host: p.host, me: p.isMe,
      })));
    } catch (_) {}
    const COL_MOD = COLS.length;
    const iAmHost = gameMode === 'multi' && MultiplayerManager.isHost();
    el.innerHTML = list.map(p => {
      const col = COLS[p.colorIdx % COL_MOD];
      const clickable = p.isMe
        ? ' data-edit="1" style="cursor:pointer" title="Farbe anpassen"'
        : '';
      const kickBtn = (iAmHost && !p.isMe)
        ? `<button class="btn btn-danger btn-sm" data-kick="${p.id}" style="margin-left:auto;padding:6px 10px;min-height:32px;font-size:12px">Kick</button>`
        : '';
      const offline = p.online === false ? '<span style="font-size:10px;color:var(--muted);font-weight:700;margin-left:6px">offline</span>' : '';
      return `
      <div class="online-player-row"${clickable}>
        <div class="avatar" aria-hidden="true" style="background:${col}22;border-color:${col}">${timeTrialAvatar(p)}</div>
        <div style="flex:1;font-weight:500;font-size:15px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${window.SpioniroPlayerIdentity?.render(p,{avatar:false})||esc(p.name)}${offline}</div>
        ${p.isMe ? '<span class="you-chip">Du</span>' : ''}
        ${p.host ? '<span class="host-chip">Host</span>' : ''}
        ${p.ready && !p.host ? '<span style="font-size:11px;color:var(--green);font-weight:700">Bereit</span>' : ''}
        ${window.SpioniroPlayerIdentity?.friendButton(p)||''}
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
    const rb = document.getElementById('btnReady');
    const isH = gameMode === 'multi' && MultiplayerManager.isHost();
    if (sb) {
      const guests = list.filter(p => !p.host);
      // Host kann starten wenn alle (Nicht-Host-)Spieler bereit sind ODER er solo ist.
      const allReady = guests.length === 0 || guests.every(p => p.ready);
      sb.style.display = isH ? '' : 'none';
      sb.disabled = !allReady || onlineStartPending;
      sb.textContent = onlineStartPending
        ? 'Rennen wird gestartet…'
        : allReady
          ? 'Rennen starten'
          : `Warte auf ${guests.filter(p => !p.ready).length} Spieler`;
    }
    // Host hat NIE einen Bereit-Button (er steuert den Start direkt).
    // Mitspieler bekommen den Ready-Button.
    if (rb) {
      const me = list.find(p => p.isMe);
      const ready = !!me?.ready;
      rb.style.display = isH ? 'none' : '';
      rb.disabled = isH || readyUpdatePending;
      rb.style.opacity = readyUpdatePending ? '0.58' : '1';
      rb.textContent = readyUpdatePending ? 'Wird gespeichert…' : ready ? 'Bereit ✓' : 'Bereit';
      rb.classList.toggle('btn-primary', ready);
      rb.classList.toggle('btn-secondary', !ready);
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
    if (ni) {
      ni.value = playerName || '';
      ni.disabled = hasProfileAccount();
      ni.title = hasProfileAccount() ? 'Der Name kommt aus deinem Profil.' : '';
    }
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
    setTimeout(() => { if (ni && !ni.disabled) ni.focus(); }, 200);
  }
  function closeIdentitySheet() {
    document.getElementById('overlayIdentity')?.classList.add('hidden');
    document.body.classList.remove('overlay-open');
  }
  function saveIdentity() {
    const ni = document.getElementById('identNameInput');
    syncProfileIdentity();
    const newName = hasProfileAccount() ? playerName : ((ni?.value || '').trim().slice(0, 16) || 'Fahrer');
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
      MultiplayerManager.setIdentity({ name: playerName, avatar: playerAvatar, colorIdx: selectedColorIdx });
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

  const leaveWarning = () => window.SpioniroUI.confirm({ title: 'Lobby verlassen?', text: 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.', ok: 'Verlassen', cancel: 'Bleiben' });
  async function navBack() {
    if (isRacing) {
      document.getElementById('exitConfirm').style.display = 'flex';
      return;
    }
    // Online-Lobby aktiv → Warnung bevor verlassen
    const inOnlineLobby = (gameMode === 'multi') &&
                          _navStack && _navStack[_navStack.length - 1] === 'lobby';
    // Wenn Stack leer oder nur 'home' → zurück zum Hub. Bei Online-Lobby
    // erst Bestätigung einholen.
    if (_navStack.length <= 1 && !inOnlineLobby) {
      if (gameMode === 'multi') { MultiplayerManager.leave(); clearSocialTurbo(); }
      window.location.href = '/';
      return;
    }
    if (inOnlineLobby) {
      const proceed = await leaveWarning();
      if (!proceed) return;
      // Wirklich austreten – sonst bleibt man als „nicht bereit“ in der Lobby
      // stehen und blockiert den Rennstart der anderen.
      MultiplayerManager.leave(); clearSocialTurbo();
      gameMode = 'solo';
      _navStack = ['home'];
      showScreen('screenHome');
      return;
    }
    _navStack.pop(); // remove current
    const prev = _navStack[_navStack.length - 1];

    if (!prev || prev === 'home') {
      // Auf Home-Screen: nächster Back geht zum Hub
      showScreen('screenHome');
    } else if (prev === 'soloSetup') {
      showScreen('screenSoloSetup');
    } else if (prev === 'timeTrial') {
      showScreen('screenTimeTrial');
      renderTimeTrialScreen();
    } else if (prev === 'onlineMenu' || prev === 'name') {
      // Online-Auswahl ist Teil der Startseite (Startmenü im UNO-Stil)
      _navStack = ['home'];
      showScreen('screenHome');
    } else if (prev === 'lobby') {
      if (gameMode === 'multi') { MultiplayerManager.leave(); clearSocialTurbo(); }
      _navStack = ['home'];
      showScreen('screenHome');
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
      state.players.forEach(p => {
        if (!p || p.id === MultiplayerManager.getMyId?.()) return;
        if (p.finished && Number(p.finishTime) > 0) {
          onRemoteFinish({ id: p.id, time: Number(p.finishTime), source: 'db' });
        }
      });
    }
    // Race-Start via DB-Flag (Backup für Broadcast).
    // Voraussetzungen für Re-Launch (alle müssen erfüllt sein):
    //   1) gameMode == multi
    //   2) state.started == true UND seed vorhanden
    //   3) wir sind aktuell NICHT im Race
    //   4) Lobby-Screen ist sichtbar (kein Hijack aus Home/Setup/Results)
    //   5) startsAt liegt in der Zukunft ODER nur Sekunden in der Vergangenheit
    //      (verhindert Zombie-Re-Launch alter Races, deren Start lange vorbei ist)
    //   6) raceId ist noch nicht der zuletzt gelaunchte (verhindert doppel-Trigger)
    const lobbyVisible = !document.getElementById('screenLobby')?.classList.contains('hidden');
    if (!state.started || isRacing || gameMode !== 'multi' ||
        typeof state.seed !== 'number' || !lobbyVisible) return;
    const ageMs = state.startsAt ? (Date.now() - state.startsAt) : 0;
    if (ageMs > 15000) return;   // älter als 15 s → Zombie-Race, ignorieren
    if (state.raceId && state.raceId === _lastLaunchedRaceId) return;
    launchMulti(state.seed, state.startsAt || 0, {
      difficulty:    state.difficulty,
      trackLength:   state.trackLength,
      trackType:     state.trackType,
      obstacleCount: state.obstacleCount,
      trackVersion:  state.trackVersion,
      trackSignature: state.trackSignature,
      raceId:        state.raceId,
    });
  }

  function mpCallbacks() {
    return {
      // onRaceStart wird vom MP-Manager mit (seed, startsAt, raceCfg) gerufen.
      // raceCfg enthält difficulty/trackLength/trackType/raceId aus DB+Broadcast.
      onPlayersChange:    renderOnlinePlayers,
      onRaceStart:        (seed, startsAt, raceCfg) => launchMulti(seed, startsAt, raceCfg),
      onPositionUpdate:   applyGhosts,
      onLobbyStateChange: onLobbyStateChange,
      onPlayerFinish:     onRemoteFinish,
      onKicked:           onIWasKicked,
      onLobbyGone:        onLobbyGone
    };
  }

  // Lobby wurde gelöscht/aufgeräumt → klare Meldung statt ewiger Lobby-Anzeige
  function onLobbyGone() {
    showToast('Die Lobby existiert nicht mehr. Erstelle eine neue oder tritt einer anderen bei.', 4200);
    isRacing = false;
    try { clearRace(); } catch (_) {}
    clearSocialTurbo();
    gameMode = 'solo';
    _navStack = ['home'];
    showScreen('screenHome');
  }

  // Lade-/Sperrzustand für Erstellen + Beitreten (verhindert Doppelklicks,
  // zeigt „Verbinde …“ und wird garantiert wieder zurückgesetzt).
  let mpBusy = false;
  function setMpBusy(on, label) {
    mpBusy = on;
    ['btnCreate', 'btnJoinConfirm', 'smCreate', 'smJoin'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (on) {
        if (el.dataset.mpLabel == null) el.dataset.mpLabel = el.innerHTML;
        el.disabled = true;
        el.setAttribute('aria-busy', 'true');
        if ((label === 'join' && /Join/i.test(id)) || (label === 'create' && /Create/i.test(id))) el.textContent = 'Verbinde …';
      } else {
        el.disabled = false;
        el.removeAttribute('aria-busy');
        if (el.dataset.mpLabel != null) { el.innerHTML = el.dataset.mpLabel; delete el.dataset.mpLabel; }
      }
    });
  }

  function onIWasKicked() {
    showToast('Du wurdest vom Host aus der Lobby entfernt');
    // Race ggf. beenden, dann zurück zum Home
    isRacing = false;
    clearRace();
    try { MultiplayerManager.leave(); } catch (_) {}
    clearSocialTurbo();
    gameMode = 'solo';
    _navStack = ['home'];
    showScreen('screenHome');
  }

  function onRemoteFinish(payload) {
    if (!payload || !payload.id) return;
    if (payload.id === MultiplayerManager.getMyId?.()) return;
    if (remoteFinishSeen.has(payload.id)) return;
    // Nur Finishs der AKTUELLEN Runde berücksichtigen. Wir sind nicht im Race
    // → Event ignorieren (kann aus alter Runde stammen).
    if (!isRacing || !raceManager) return;
    // Spieler-Namen aus players-Liste suchen
    const list = MultiplayerManager.playerList();
    const p = list.find(x => x.id === payload.id);
    const name = p ? p.name : 'Spieler';
    remoteFinishSeen.add(payload.id);
    if (window.showToast) window.showToast(`${name} ist im Ziel!`, 3000);
    // Ghost-Tracker authoritativ als finished markieren (mit echter Zeit).
    // Erst DANACH wird der Ghost unsichtbar.
    if (raceManager.markGhostFinished) {
      const ft = (typeof payload.time === 'number' && payload.time > 0)
        ? (window._raceStartTime || performance.now()) + payload.time
        : performance.now();
      raceManager.markGhostFinished(payload.id, ft);
    }
    if (ghostCars[payload.id]) ghostCars[payload.id].root.visible = false;
  }

  function doCreate() {
    if (mpBusy) return;
    if (!MultiplayerManager.init()) {
      showToast('Multiplayer nicht verfügbar – Solo gestartet');
      gameMode = 'solo';
      startRace(Date.now(), []);
      return;
    }
    gameMode = 'multi';
    syncProfileIdentity();
    setMpBusy(true, 'create');
    MultiplayerManager.createLobby(playerName, selectedColorIdx, playerAvatar, mpCallbacks()).then(({ code }) => {
      document.getElementById('lobbyCodeDisplay').textContent = code;
      document.getElementById('btnReady').style.display = 'none';
      document.getElementById('btnStartRace').style.display = '';
      // Initiale Host-Settings in DB schreiben
      MultiplayerManager.setDifficulty(selectedDifficulty);
      MultiplayerManager.setLength(selectedLength);
      _navStack = ['home', 'onlineMenu', 'lobby'];
      showScreen('screenLobby');
      syncSocialTurbo('IN_LOBBY');
    }).catch(e => {
      gameMode = 'solo';
      showToast('Lobby konnte nicht erstellt werden: ' + (e && e.message || 'Unbekannter Fehler'), 4200);
      _navStack = ['home']; showScreen('screenHome');
    }).finally(() => setMpBusy(false));
  }

  // opts.silent: automatischer Wiedereintritt nach Neuladen (Fehler still verwerfen)
  function doJoin(code, opts = {}) {
    if (mpBusy) return;
    if (!MultiplayerManager.init()) { showToast('Multiplayer ist gerade nicht verfügbar.'); return; }
    gameMode = 'multi';
    resetReadyButton();
    syncProfileIdentity();
    setMpBusy(true, 'join');
    if (!opts.silent) showToast('Verbinde mit Lobby …', 1800);
    MultiplayerManager.joinLobby(code, playerName, selectedColorIdx, playerAvatar, mpCallbacks()).then(res => {
      const host = !!(res && res.amHost);
      document.getElementById('lobbyCodeDisplay').textContent = MultiplayerManager.getCode();
      document.getElementById('btnStartRace').style.display = host ? '' : 'none';
      document.getElementById('btnReady').style.display = host ? 'none' : '';
      _navStack = ['home', 'onlineMenu', 'lobby'];
      showScreen('screenLobby');
      syncSocialTurbo('IN_LOBBY');
      if (opts.silent) showToast('Wieder mit der Lobby verbunden ✓', 2200);
      else if (res && res.started) showToast('Gerade läuft ein Rennen – du bist beim nächsten Start dabei.', 3800);
    }).catch(e => {
      gameMode = 'solo';
      if (!opts.silent) showToast('Beitritt fehlgeschlagen: ' + (e && e.message || 'Unbekannter Fehler'), 4500);
      _navStack = ['home']; showScreen('screenHome');
    }).finally(() => setMpBusy(false));
  }

  let _lastLaunchedSeed   = null;
  let _lastLaunchedRaceId = null;
  function launchMulti(seed, startsAt, raceCfg) {
    // Doppel-Launch-Schutz: gleicher raceId ODER gleicher Seed (Fallback).
    if (raceCfg && raceCfg.raceId && raceCfg.raceId === _lastLaunchedRaceId) return;
    if (_lastLaunchedSeed === seed && isRacing) return;
    const resultsVisible = !document.getElementById('screenResults')?.classList.contains('hidden');
    if (resultsVisible) return;
    _lastLaunchedSeed   = seed;
    _lastLaunchedRaceId = (raceCfg && raceCfg.raceId) || null;
    syncSocialTurbo('IN_GAME');

    // Track-Settings aus dem Race-State übernehmen, BEVOR die Map generiert wird.
    // Damit ist garantiert: alle Clients nutzen denselben difficulty/length/type/obstacleCount.
    if (raceCfg && window.TurboConfig?.track) {
      if (typeof raceCfg.difficulty === 'number') {
        selectedDifficulty = raceCfg.difficulty;
        window.TurboConfig.track.difficulty = raceCfg.difficulty;
      }
      if (typeof raceCfg.trackLength === 'number') {
        selectedLength = raceCfg.trackLength;
        window.TurboConfig.track.trackLength = raceCfg.trackLength;
      }
      if (typeof raceCfg.trackType === 'string') {
        window.TurboConfig.track.trackType = raceCfg.trackType;
      }
      if (Number.isFinite(raceCfg.obstacleCount)) {
        window.TurboConfig.track.obstacleCount = raceCfg.obstacleCount;
      }
    }

    // Synchroner Start: Wenn startsAt aus der Lobby kommt, zeige Ladebildschirm
    // bis zu diesem Zeitpunkt, dann startet das Race + Countdown.
    const waitMs = startsAt ? Math.max(0, startsAt - Date.now()) : 0;
    if (waitMs > 200) {
      showStartLoader(waitMs, () => startRace(seed, MultiplayerManager.remotePositions(), raceCfg));
    } else {
      startRace(seed, MultiplayerManager.remotePositions(), raceCfg);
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
    btn.textContent = 'Bereit';
    btn.style.opacity = '1';
    btn.disabled = false;
    readyUpdatePending = false;
    onlineStartPending = false;
    // Host hat keinen Bereit-Button – er steuert den Start direkt.
    // Nur Mitspieler bekommen den Button zurück.
    const iAmHost = gameMode === 'multi' && MultiplayerManager.isHost && MultiplayerManager.isHost();
    btn.style.display = iAmHost ? 'none' : '';
  }

  // ── UI wiring ──
  function wireUI() {
    const resetButton = document.getElementById('btnRaceReset');
    if (resetButton) resetButton.onclick = resetCurrentCar;
    const ttRaceLeaderboard = document.getElementById('ttRaceLeaderboard');
    if (ttRaceLeaderboard) ttRaceLeaderboard.onclick = event => {
      const button = event.target.closest('[data-tt-ghost-index]');
      if (button && !button.disabled) selectTimeTrialGhost(Number(button.dataset.ttGhostIndex));
    };
    // Back button – kontextabhängig
    document.getElementById('backBtn').onclick = () => navBack();

    // Home
    document.getElementById('btnSolo').onclick = () => {
      _navStack = ['home', 'soloSetup'];
      showScreen('screenSoloSetup');
    };
    document.getElementById('btnTimeTrial').onclick = () => {
      gameMode = 'timeTrial';
      _navStack = ['home', 'timeTrial'];
      showScreen('screenTimeTrial');
      renderTimeTrialScreen();
    };
    document.getElementById('btnDailyStart').onclick = () => startTimeTrial('daily');
    document.getElementById('btnThreeHourStart').onclick = () => startTimeTrial('three_hour');
    document.getElementById('btnWeeklyStart').onclick = () => startTimeTrial('weekly');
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
      const code = (document.getElementById('joinCodeInput').value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (code.length !== 6) { showToast('Bitte einen 6-stelligen Lobby-Code eingeben'); return; }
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
    document.getElementById('btnReady').onclick = async () => {
      if (readyUpdatePending) return;
      const me = MultiplayerManager.playerList?.().find(p => p.isMe);
      const nextReady = !me?.ready;
      readyUpdatePending = true;
      renderOnlinePlayers(MultiplayerManager.playerList?.() || []);
      try {
        await MultiplayerManager.setReady(nextReady);
      } catch (error) {
        showToast(error?.message || 'Bereit-Status konnte nicht gespeichert werden.');
      } finally {
        readyUpdatePending = false;
        renderOnlinePlayers(MultiplayerManager.playerList?.() || []);
      }
    };
    document.getElementById('btnStartRace').onclick = async () => {
      if (onlineStartPending) return;
      // MultiplayerManager.startRace schreibt seed + startsAt + raceId + difficulty/length/type
      // in die DB und broadcastet das "go"-Event. Der Host bekommt den Broadcast NICHT
      // (config.broadcast.self=false), startet sich also selbst über das eigene Callback —
      // wir rufen launchMulti hier mit den exakt gleichen Werten direkt auf.
      // raceId wird auf Host-Seite frisch generiert; wir holen sie nach dem DB-Write
      // aus dem aktualisierten lobbyState.
      onlineStartPending = true;
      renderOnlinePlayers(MultiplayerManager.playerList?.() || []);
      try {
        const race = await MultiplayerManager.startRace();
        if (!race || typeof race.seed !== 'number') throw new Error('Ungültiger Rennstart.');
        launchMulti(race.seed, race.startsAt, race);
      } catch (error) {
        onlineStartPending = false;
        renderOnlinePlayers(MultiplayerManager.playerList?.() || []);
        showToast('Start fehlgeschlagen: ' + (error?.message || error));
      }
    };
    // btnLeaveLobby removed from HTML - back button handles leave

    // Results: nur EIN Button — „Zurück zur Lobby"
    document.getElementById('btnBackToLobby').onclick = () => {
      if (gameMode === 'timeTrial') {
        clearRace();
        _navStack = ['home', 'timeTrial'];
        showScreen('screenTimeTrial');
        renderTimeTrialScreen();
        return;
      }
      if (gameMode === 'solo') {
        // Solo: Lobby gibt's nicht → zurück zum Solo-Setup
        clearRace();
        _navStack = ['home', 'soloSetup'];
        showScreen('screenSoloSetup');
        return;
      }
      // Multi: zurück in dieselbe Lobby. Lobby bleibt bestehen.
      // Lokale Race-Marker zurücksetzen, damit beim nächsten Start keine
      // doppelte oder blockierte Initiierung passiert.
      _lastLaunchedSeed   = null;
      _lastLaunchedRaceId = null;
      if (MultiplayerManager.isHost()) {
        // Host räumt den DB-Race-State auf (started=false, seed/raceId/startsAt=null).
        // Das verteilt sich per postgres_changes an alle Clients → keine Zombie-Runde.
        MultiplayerManager.resetLobby();
      } else {
        MultiplayerManager.setReady(false);
      }
      resetReadyButton();
      clearRace();
      _navStack = ['home', 'onlineMenu', 'lobby'];
      showScreen('screenLobby');
      syncSocialTurbo('IN_LOBBY');
    };

    // In-race: Zahnrad öffnet das normale Settings-Sheet. Im Sheet sitzt
    // ein "Rennen verlassen"-Button (nur während des Rennens sichtbar).
    const raceGear = document.getElementById('btnRaceSettings');
    if (raceGear && typeof window.trOpenSettings === 'function') {
      raceGear.onclick = () => window.trOpenSettings();
    } else if (raceGear) {
      // Fallback: Settings über existierenden Klick öffnen
      raceGear.onclick = () => document.getElementById('btnSettings')?.click();
    }
    const leaveBtn = document.getElementById('btnLeaveRace');
    if (leaveBtn) leaveBtn.onclick = () => {
      document.getElementById('overlaySettings').classList.add('hidden');
      document.body.classList.remove('overlay-open');
      leaveCurrentRace();
    };
    // Altes exitConfirm-Overlay: falls noch vorhanden, sicherheitshalber abklemmen
    const oc = document.getElementById('exitConfirm');
    if (oc) oc.style.display = 'none';

    // Lobby code copy
    document.getElementById('lobbyCodeDisplay').onclick = () => {
      const c = document.getElementById('lobbyCodeDisplay').textContent;
      navigator.clipboard?.writeText(c).then(() => showToast('Code kopiert')).catch(() => {});
    };
  }

  // ── Main loop mit FPS-Limit und reduzierter GPU-Last ──
  let lastT = 0;
  let lastRenderedAt = 0;

  function updateLocalPlayerSmooth(dt) {
    if (!playerCar) return;
    const steps = Math.max(1, Math.min(2, Math.ceil(dt / (1 / 60))));
    const step = dt / steps;
    for (let i = 0; i < steps; i++) playerCar.update(step, input);
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) { lastT = now; lastRenderedAt = now; return; }

    const requestedFps = Number(window.TR_FPS_LIMIT);
    const fpsLimit = Number.isFinite(requestedFps) && requestedFps >= 15 && requestedFps <= 240
      ? requestedFps : 60;
    const frameInterval = 1000 / fpsLimit;
    const sinceLastRender = now - lastRenderedAt;
    if (lastRenderedAt && sinceLastRender + 0.5 < frameInterval) return;
    lastRenderedAt = lastRenderedAt
      ? now - (sinceLastRender % frameInterval)
      : now;

    const dt = Math.min((now - lastT) / 1000, 1 / 30); // max 33ms, kein Sprung
    lastT = now;
    if (dt <= 0) return;

    // Außerhalb eines Rennens ist das Canvas unsichtbar. Dort nicht dauerhaft
    // die komplette 3D-Szene rendern – das spart besonders auf Tablets Akku.
    if (!isRacing) return;

    updateLocalPlayerSmooth(dt);
    // Ghost-Autos interpoliert nachziehen (vor raceManager.update, damit Minimap stimmt)
    if (gameMode === 'multi') refreshInterpolatedGhosts(dt);
    if (raceManager) raceManager.update(dt);
    if (gameMode === 'timeTrial') recordAndReplayTimeTrial(now);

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
  function hasProfileAccount() {
    const account = window.SpioniroAccount;
    return !!(account && account.isLoggedIn && account.isLoggedIn());
  }
  function syncProfileIdentity() {
    const account = window.SpioniroAccount;
    if (!hasProfileAccount()) return;
    playerName = ((account.getDisplayName && account.getDisplayName()) || (account.getUsername && account.getUsername()) || 'Fahrer').slice(0, 16);
    playerAvatar = lobbyEmoji((account.getAvatar && account.getAvatar()) || '',(account.getUserId&&account.getUserId())||(account.getUsername&&account.getUsername()));
  }
  function syncSocialTurbo(status) {
    const lobbyCode = MultiplayerManager.getCode && MultiplayerManager.getCode();
    if (!window.SpioniroSocial || !lobbyCode) return;
    const players = MultiplayerManager.playerList ? MultiplayerManager.playerList() : [];
    window.SpioniroSocial.setGameContext({ gameId: 'turborush', lobbyId: lobbyCode, joinUrl: window.SpioniroSocial.buildJoinUrl('turborush', lobbyCode), joinPermission: 'INVITE_ONLY', status: status || 'IN_LOBBY', lateJoin: status !== 'IN_GAME', capacity: 8, size: players.length });
  }
  function clearSocialTurbo() {
    if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext().catch(() => {});
  }
  function saveName(n) { if (!hasProfileAccount()) try { localStorage.setItem('trName', n); } catch (_) {} }
  function loadName() {
    syncProfileIdentity();
    if (hasProfileAccount()) return playerName;
    try { return localStorage.getItem('trName') || ''; } catch (_) { return ''; }
  }

  window.TurboRushIdentitySync = snap => {
    if (!snap) return;
    playerName = (snap.display_name || snap.username || 'Fahrer').slice(0, 16);
    playerAvatar = lobbyEmoji(snap.avatar,snap.user_id||snap.username||MultiplayerManager.getMyId?.());
    if (gameMode === 'multi' && MultiplayerManager.setIdentity) {
      MultiplayerManager.setIdentity({ name: playerName, avatar: playerAvatar, colorIdx: selectedColorIdx });
    }
  };

  function setupColorPickers() {
    buildColorPicker('soloColorPicker');
    buildColorPicker('onlineColorPicker');
  }

  function init() {
    setupInput();
    setupColorPickers();
    setupDiffPicker();
    wireUI();

    if (window.SpioniroAccount?.onChange) {
      window.SpioniroAccount.onChange(snapshot => {
        if (snapshot) flushPendingTimeTrialRuns();
      });
    }

    const n = loadName();
    if (n) playerName = n;
    try {
      const ci = Number(localStorage.getItem('trColorIdx'));
      if (Number.isFinite(ci)) setSelectedColor(ci);
    } catch (_) {}

    setTimeout(() => {
      document.getElementById('loadingScreen').style.display = 'none';
      const requestedJoin = new URLSearchParams(location.search).get('join');
      if (requestedJoin && /^[A-Za-z0-9]{6}$/.test(requestedJoin)) {
        const goJoin = () => {
          document.getElementById('joinCodeInput').value = requestedJoin;
          playerName = loadName() || 'Fahrer';
          _navStack = ['home', 'onlineMenu'];
          showScreen('screenHome');
          doJoin(requestedJoin);
        };
        // Online nur mit Account: ohne Konto erst Startseite + Hinweis, nach Anmeldung direkt in die Lobby.
        if (window.SpioniroOnlineGate && !window.SpioniroOnlineGate.isLoggedIn()) { _navStack = ['home']; showScreen('screenHome'); }
        if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.run(goJoin); else goJoin();
      } else {
        _navStack = ['home'];
        showScreen('screenHome');
        // Neu geladen während einer Online-Lobby → automatisch wieder rein
        const saved = MultiplayerManager.getSavedSession && MultiplayerManager.getSavedSession();
        const loggedIn = !window.SpioniroOnlineGate || window.SpioniroOnlineGate.isLoggedIn();
        if (saved && loggedIn) {
          playerName = loadName() || 'Fahrer';
          doJoin(saved.code, { silent: true });
        }
      }
      requestAnimationFrame(loop);
    }, 400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
