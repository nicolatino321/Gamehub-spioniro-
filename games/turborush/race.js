/**
 * race.js v6
 *
 * Improvements:
 * - race only ends after top 3 finishers (or fewer in small lobbies)
 * - crossing the finish no longer stops the car immediately
 * - live status pill for finish progress
 */
window.RaceManager = (function () {
  'use strict';

  const DEFAULT_TOTAL_LAPS = 3;
  const WP_R       = 34;
  const CHECKPOINT_SIDE_MARGIN = 12;
  const FINISH_SIDE_MARGIN = 10;

  const CAM_BACK   = 12;
  const CAM_HEIGHT = 5.5;
  const CAM_AHEAD  = 7;
  const CAM_FOLLOW = 12.5;
  const CAM_PREDICT_SECONDS = 0.065;

  function create(scene, camera, trackData, playerCar, onFinish, onLocalFinish, options = {}) {
    const trackWaypoints = trackData.waypoints || [];
    const flaggedCheckpoints = trackWaypoints.filter(wp => wp?.flags?.checkpoint || wp?.flags?.startLine);
    // New tracks expose eight deliberate checkpoint gates. Older/custom
    // tracks fall back to their original waypoint list.
    const waypoints = flaggedCheckpoints.length >= 3 ? flaggedCheckpoints : trackWaypoints;
    const NUM_WP = waypoints.length;
    const TOTAL_LAPS = Math.max(1, Number(trackData.laps) || DEFAULT_TOTAL_LAPS);
    const finishLine = window.TurboFinishLine.frame(waypoints[0], waypoints[1]);
    // Curbs gehören zur gültigen Ziellinienbreite; außerhalb davon zählt die
    // Querung nicht. legacyAdapter liefert width nicht pro Waypoint mit.
    const finishRoadWidth = Number(waypoints[0]?.width) || Number(trackData.roadWidth) || 18;
    const finishHalfWidth = Math.max(10, finishRoadWidth * 0.5 + FINISH_SIDE_MARGIN);

    const MM       = 76;
    const mmCanvas = document.getElementById('minimapCanvas');
    const mmCtx    = mmCanvas ? mmCanvas.getContext('2d') : null;

    // Minimap-Punkte aus Waypoints (kein curve-Objekt nötig)
    const mmPts = trackWaypoints.map(wp => ({ x: wp.pos.x, z: wp.pos.z }));

    let mnX = Infinity, mxX = -Infinity, mnZ = Infinity, mxZ = -Infinity;
    mmPts.forEach(p => {
      mnX = Math.min(mnX, p.x); mxX = Math.max(mxX, p.x);
      mnZ = Math.min(mnZ, p.z); mxZ = Math.max(mxZ, p.z);
    });
    const PAD = 40;
    mnX -= PAD; mxX += PAD; mnZ -= PAD; mxZ += PAD;

    function toMM(x, z) {
      return [
        (x - mnX) / (mxX - mnX) * MM,
        (z - mnZ) / (mxZ - mnZ) * MM,
      ];
    }

    const trackers = [];
    let ghostPos = [];
    let active   = false;
    let finishCb = onFinish;
    let targetFinishers = 1;
    let announcedDone = false;
    let finishedRank = 0; // Zähler für Platz-Vergabe bei Zieleinlauf
    const startTimerOnMove = !!options.startTimerOnMove;
    let timerStartNotified = false;

    function addCar(car) {
      trackers.push({
        car,
        lap: 1,
        wpIdx: 0,
        lapStarted: false,
        finished: false,
        finishTime: null,
        announced: false,
        lapTimes: [],       // ms pro Runde
        lapStart: null,     // wann aktuelle Runde begann
        finishArmed: false,
        previousPosition: { x: car.state.x, z: car.state.z },
        initialPosition: { x: car.state.x, z: car.state.z, yaw: car.state.yaw || 0 },
      });
    }

    function ensureMovementTimerStarted() {
      if (!startTimerOnMove || window._raceStartTime || !playerCar || playerCar.state.hasFinished) return;
      const tr = trackers.find(item => item.car === playerCar);
      if (!tr) return;
      const dx = playerCar.state.x - tr.initialPosition.x;
      const dz = playerCar.state.z - tr.initialPosition.z;
      const moved = dx * dx + dz * dz > 0.01 || Math.abs(playerCar.state.speed || 0) > 0.35;
      if (!moved) return;
      window._raceStartTime = performance.now();
      if (!timerStartNotified && typeof options.onTimerStart === 'function') {
        timerStartNotified = true;
        try { options.onTimerStart(); } catch (_) {}
      }
    }

    function tickTracker(tr) {
      if (tr.finished) return;
      const previousPosition = tr.previousPosition;
      const currentPosition = { x: tr.car.state.x, z: tr.car.state.z };
      const crossedFinish = window.TurboFinishLine.crossedForward(
        finishLine,
        previousPosition,
        currentPosition,
        finishHalfWidth,
      );
      tr.previousPosition = currentPosition;

      // Nach dem letzten Wegpunkt wird die Runde erst an der tatsächlichen
      // sichtbaren Linie verbucht. Kein 25-m-Radius und keine Rückwärtsquerung.
      if (tr.finishArmed) {
        // crossedForward prüft die Fahrtrichtung bereits über die tatsächliche
        // Positionsbewegung. Ein zusätzlicher Speed-Check konnte beim Rutschen,
        // Kollidieren oder sehr langsamen Überqueren eine gültige Runde bis zum
        // nächsten Umlauf verzögern.
        if (!crossedFinish) return;
        tr.finishArmed = false;

        const now = performance.now();
        if (tr.lapStart !== null) {
          const lapMs = now - tr.lapStart;
          tr.lapTimes.push(lapMs);
          if (tr.car === playerCar) {
            const secs = (lapMs / 1000).toFixed(2);
            const prev = tr.lapTimes[tr.lapTimes.length - 2];
            let diff = '';
            if (prev != null) {
              const delta = lapMs - prev;
              diff = delta < 0
                ? ` ▼ ${(Math.abs(delta) / 1000).toFixed(2)}s schneller`
                : ` ▲ ${(delta / 1000).toFixed(2)}s langsamer`;
            }
            if (window.showToast) window.showToast(`Runde ${tr.lap}: ${secs}s${diff}`, 3000);
          }
        }

        tr.lapStart = now;
        tr.lap++;
        tr.car.state.lap = tr.lap;
        tr.wpIdx = 1;
        tr.car.state.wpIdx = tr.wpIdx;
        if (tr.lap > TOTAL_LAPS) {
          tr.finished = true;
          tr.finishTime = now;
          tr.car.state.hasFinished = true;
          tr.car.state.finishTime = now;
        }
        return;
      }

      const wp = waypoints[tr.wpIdx];
      const nextWp = waypoints[(tr.wpIdx + 1) % NUM_WP] || wp;
      const checkpointLine = window.TurboFinishLine.frame(wp, nextWp);
      const checkpointHalfWidth = Math.max(
        8,
        (Number(wp.width) || Number(trackData.roadWidth) || 18) * 0.5 + CHECKPOINT_SIDE_MARGIN,
      );
      if (!window.TurboFinishLine.reachedCheckpoint(
        checkpointLine,
        previousPosition,
        currentPosition,
        checkpointHalfWidth,
        WP_R,
      )) return;

      const prevIdx = tr.wpIdx;
      tr.wpIdx = (tr.wpIdx + 1) % NUM_WP;
      tr.car.state.wpIdx = tr.wpIdx;

      if (prevIdx === NUM_WP - 1 && tr.wpIdx === 0) {
        tr.finishArmed = tr.lapStarted;
      } else if (tr.wpIdx === 1) {
        if (!tr.lapStarted) tr.lapStart = performance.now();
        tr.lapStarted = true;
      }
    }

    // ── ZENTRALE POSITIONS-LOGIK ────────────────────────────────────────
    // progressScore liefert eine monoton wachsende Zahl: lap*NUM_WP + wpIdx
    // plus interpoliertem Anteil zwischen vorherigem und nächstem Waypoint.
    // Höher = weiter vorne im Rennen. Funktioniert für eigenes Auto UND
    // Ghosts (sofern tr.car.state.x/z gesetzt – wird im applyInterpolatedGhost
    // gemacht).
    //
    // Fallback wenn Position nicht verfügbar: nur base (lap+wpIdx).
    // Letzter Fallback in compareForRank: Remote-progress (0..1, gesendet
    // vom Owner-Client) – ersetzt das unzuverlässige distanceTravelled.
    function progressScore(tr) {
      const lap   = Math.max(1, tr.lap   || 1);
      const wpIdx = tr.wpIdx || 0;
      const base  = lap * NUM_WP + wpIdx;
      const next  = waypoints[wpIdx];
      const prev  = waypoints[(wpIdx - 1 + NUM_WP) % NUM_WP];
      if (!next || !prev || !tr.car || !tr.car.state) return base;
      const cx = tr.car.state.x, cz = tr.car.state.z;
      // Eigenes Auto vor erstem Spawn / Ghost ohne Position → nur base
      if (cx == null || cz == null) {
        return base + (tr._remoteFrac || 0);
      }
      const sx = prev.pos.x, sz = prev.pos.z;
      const ex = next.pos.x, ez = next.pos.z;
      const dx = ex - sx,    dz = ez - sz;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.0001) return base;
      const px = cx - sx;
      const pz = cz - sz;
      let t = (px * dx + pz * dz) / lenSq;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      return base + t;
    }

    // Vergleich für Ranking – höhere progressScore = besserer Platz.
    // Finished-Cars stehen immer vor unfertigen, nach Finish-Zeit sortiert.
    // Tie-Breaker: Player-ID (deterministisch) statt distanceTravelled
    // (das war bei Ghosts unzuverlässig).
    function compareForRank(a, b) {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      const psA = progressScore(a), psB = progressScore(b);
      if (psA !== psB) return psB - psA;
      // Tie: deterministischer Tie-Breaker damit Reihenfolge auf allen
      // Clients gleich ist (keine Renderreihenfolge-Abhängigkeit)
      const idA = (a.car && a.car.state && a.car.state._mpId) || a.id || '';
      const idB = (b.car && b.car.state && b.car.state._mpId) || b.id || '';
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    }

    function rankAll() {
      const sorted = [...trackers].sort(compareForRank);
      sorted.forEach((tr, i) => { tr.car.state.rank = i + 1; });
    }

    const _camPos  = new THREE.Vector3();
    const _camLook = new THREE.Vector3();

    if (playerCar) {
      _camPos.set(playerCar.state.x, playerCar.state.y + CAM_HEIGHT, playerCar.state.z - CAM_BACK);
      camera.position.copy(_camPos);
    }

    const _camLookCurrent = new THREE.Vector3();
    let _camLookInit = false;
    function updateCamera(dt = 1 / 60, snap = false) {
      if (!playerCar) return;
      const { x, z, y, yaw, speed } = playerCar.state;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      // Predict a very short distance ahead locally. This hides uneven frame
      // spacing without changing physics or letting the camera overshoot turns.
      const predictedDistance = Math.max(-1.2, Math.min(3.2, (speed || 0) * CAM_PREDICT_SECONDS));
      const px = x + fwdX * predictedDistance;
      const pz = z + fwdZ * predictedDistance;

      _camPos.set(px - fwdX * CAM_BACK, y + CAM_HEIGHT, pz - fwdZ * CAM_BACK);
      _camLook.set(px + fwdX * CAM_AHEAD, y + 1.2, pz + fwdZ * CAM_AHEAD);

      // Frame-rate-independent smoothing: same response at 30/60/120 Hz.
      const follow = snap ? 1 : 1 - Math.exp(-CAM_FOLLOW * Math.max(0, dt));
      camera.position.lerp(_camPos, follow);
      if (!_camLookInit) { _camLookCurrent.copy(_camLook); _camLookInit = true; }
      _camLookCurrent.lerp(_camLook, follow);
      camera.lookAt(_camLookCurrent);
    }

    // Liest Theme-Farben aus den CSS-Variablen des Root-Elements. Wird vor
    // jedem Minimap-Draw aufgerufen – so reagiert die Karte sofort auf
    // einen Theme-Wechsel während des Rennens, ohne extra Observer.
    function readThemeColors() {
      const cs = getComputedStyle(document.documentElement);
      const ink   = cs.getPropertyValue('--ink').trim()   || '#ededf5';
      const muted = cs.getPropertyValue('--muted').trim() || '#7878a0';
      const acc   = cs.getPropertyValue('--accent').trim()|| '#7c5cfc';
      const acc2  = cs.getPropertyValue('--accent2').trim()|| '#fc5c8a';
      const surf  = cs.getPropertyValue('--surface').trim()|| '#13131f';
      const isLight = (document.documentElement.getAttribute('data-theme') || 'dark').indexOf('dark') === -1
                  && (document.documentElement.getAttribute('data-theme') || 'dark') !== 'dark';
      return {
        road:   isLight ? muted : 'rgba(255,255,255,0.32)',
        finish: ink,
        flag:   acc2,
        ring:   surf,
        me:     acc,
      };
    }

    function drawMinimap() {
      if (!mmCtx) return;
      // Skaliere Canvas-Auflösung mit aktueller CSS-Größe (für Slider-Größe)
      const cssW = mmCanvas.clientWidth || MM;
      const cssH = mmCanvas.clientHeight || MM;
      if (mmCanvas.width !== cssW)  mmCanvas.width  = cssW;
      if (mmCanvas.height !== cssH) mmCanvas.height = cssH;
      const SX = cssW / MM, SY = cssH / MM;

      const C = readThemeColors();
      mmCtx.clearRect(0, 0, cssW, cssH);

      // Streckenlinie – Theme-Farbe statt hartem Weiß
      mmCtx.beginPath();
      mmPts.forEach((p, i) => {
        const [x, y] = toMM(p.x, p.z);
        const px = x * SX, py = y * SY;
        i === 0 ? mmCtx.moveTo(px, py) : mmCtx.lineTo(px, py);
      });
      mmCtx.closePath();
      mmCtx.strokeStyle = C.road;
      mmCtx.lineWidth = 5;
      mmCtx.stroke();

      // Ziel-Marker: GERADER Strich quer zur Strecke. Theme-aware:
      // Dark = heller Ink-Strich, Light = dunkler Ink-Strich. butt-cap
      // verhindert oval/runde Enden (vorher lineCap:round → wirkte wie
      // gestaucht-rund).
      const wpStart = waypoints[0];
      const wpNext  = waypoints[1] || waypoints[0];
      if (wpStart && wpNext) {
        const tx = wpNext.pos.x - wpStart.pos.x;
        const tz = wpNext.pos.z - wpStart.pos.z;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len, nz = tx / len;
        const halfW = (wpStart.width || 16) * 0.65;
        const ax = wpStart.pos.x + nx * halfW, az = wpStart.pos.z + nz * halfW;
        const bx = wpStart.pos.x - nx * halfW, bz = wpStart.pos.z - nz * halfW;
        const [aX, aY] = toMM(ax, az);
        const [bX, bY] = toMM(bx, bz);
        mmCtx.save();
        mmCtx.lineCap = 'butt';
        mmCtx.strokeStyle = C.finish;
        mmCtx.lineWidth = 4;
        mmCtx.beginPath();
        mmCtx.moveTo(aX * SX, aY * SY);
        mmCtx.lineTo(bX * SX, bY * SY);
        mmCtx.stroke();
        mmCtx.restore();
      }

      // Nur ghosts mit gültiger Farbe rendern. Kein grauer Fallback mehr –
      // sonst entstehen "geisterhafte" Punkte für Spieler ohne korrekte
      // Identität. Wenn colorIdx fehlt → Spieler ist nicht ready, nicht
      // zeichnen.
      function colByIdx(idx) {
        const arr = (window.CarFactory && window.CarFactory.COLORS) || [];
        if (!arr.length || idx == null) return null;
        const c = arr[(idx|0) % arr.length];
        if (typeof c === 'number') return '#' + c.toString(16).padStart(6, '0');
        return null;
      }

      ghostPos.forEach(g => {
        if (g.x == null) return;
        if (g.finished) return;
        if (g.colorIdx == null) return;
        const col = colByIdx(g.colorIdx);
        if (!col) return;
        const [x, y] = toMM(g.x, g.z);
        mmCtx.beginPath();
        mmCtx.arc(x * SX, y * SY, 4, 0, Math.PI * 2);
        mmCtx.fillStyle = col;
        mmCtx.fill();
        mmCtx.strokeStyle = C.ring;
        mmCtx.lineWidth = 1;
        mmCtx.stroke();
      });

      // Eigener Spieler: in EIGENER Farbe, dicker Theme-Ring außenrum
      if (playerCar) {
        const [px, py] = toMM(playerCar.state.x, playerCar.state.z);
        const myCol = colByIdx(playerCar.state.colorIdx) || C.me;
        mmCtx.beginPath();
        mmCtx.arc(px * SX, py * SY, 6, 0, Math.PI * 2);
        mmCtx.fillStyle = myCol;
        mmCtx.fill();
        mmCtx.strokeStyle = C.ring;
        mmCtx.lineWidth = 2;
        mmCtx.stroke();
      }
    }

    function updateHUD() {
      if (!playerCar) return;
      const tr   = trackers.find(t => t.car === playerCar);
      const kmh  = Math.abs(Math.round(playerCar.state.speed * 3.6));
      const lap  = tr ? Math.min(tr.lap, TOTAL_LAPS) : 1;
      const rank = playerCar.state.rank || 1;

      const eS = document.getElementById('hudSpeed');
      const eL = document.getElementById('hudLap');
      const eR = document.getElementById('hudRank');
      const eT = document.getElementById('hudRaceTime');
      if (eS) eS.textContent = kmh;
      if (eL) eL.textContent = `${lap}/${TOTAL_LAPS}`;
      if (eR) eR.textContent = rank;
      if (eT) {
        const start = window._raceStartTime || 0;
        const end = tr?.finished && tr.finishTime ? tr.finishTime : performance.now();
        const elapsedMs = start ? Math.max(0, end - start) : 0;
        const totalTenths = Math.floor(elapsedMs / 100);
        const tenths = totalTenths % 10;
        const totalSeconds = Math.floor(totalTenths / 10);
        const seconds = totalSeconds % 60;
        const minutes = Math.floor(totalSeconds / 60);
        eT.textContent = `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
      }

      // Boost-Anzeige (Speed-System)
      const eTurbo = document.getElementById('hudTurbo');
      if (eTurbo && playerCar.state.boostLevel != null) {
        const pct = Math.round(playerCar.state.boostLevel * 100);
        eTurbo.textContent = pct + '%';
        eTurbo.parentElement.classList.toggle('is-empty', pct <= 5); // leer = Papier, voll = Gelb (Cartoon-HUD)
      }

      // Status-Pill: nur zeigen wenn jemand im Ziel ist und der Spieler noch fährt
      const status = document.getElementById('raceStatus');
      if (status) {
        const finishedCount = trackers.filter(t => t.finished).length;
        if (finishedCount > 0 && !playerCar.state.hasFinished) {
          status.innerHTML = `<div class="status-pill">🏁 ${finishedCount} im Ziel</div>`;
        } else {
          status.innerHTML = '';
        }
      }
    }

    let firstFinishAt = 0;
    const SAFETY_TIMEOUT_MS = 90000;  // 90 s nach erstem Finish → Race forcen
    function start(cars, cb) {
      active = true;
      finishCb = cb;
      announcedDone = false;
      finishedRank = 0;
      firstFinishAt = 0;
      trackers.length = 0;
      cars.forEach(c => addCar(c));
      targetFinishers = Math.max(1, Math.min(3, trackers.length));
    }

    function registerCar(car) {
      // Spät-beigetretener Ghost: zur Trackingliste hinzufügen, falls nicht da
      if (trackers.some(t => t.car === car)) return;
      addCar(car);
      targetFinishers = Math.max(1, Math.min(3, trackers.length));
    }
    function unregisterCar(car) {
      const i = trackers.findIndex(t => t.car === car);
      if (i >= 0) trackers.splice(i, 1);
      targetFinishers = Math.max(1, Math.min(3, trackers.length));
    }

    function resetPlayer(fullRun) {
      const tr = trackers.find(item => item.car === playerCar);
      if (!tr || !playerCar) return;
      const previousLap = tr.lap;
      const previousWp = tr.wpIdx;
      const checkpointIndex = fullRun ? 0 : Math.max(0, previousWp - 1);
      const checkpoint = waypoints[checkpointIndex] || waypoints[0];
      const pose = fullRun
        ? tr.initialPosition
        : {
            x: checkpoint.pos.x,
            z: checkpoint.pos.z,
            yaw: Math.atan2(checkpoint.dir.x, checkpoint.dir.z),
          };

      playerCar.setPos(pose.x, pose.z, pose.yaw || 0);
      tr.lap = fullRun ? 1 : previousLap;
      tr.wpIdx = fullRun ? 0 : checkpointIndex;
      tr.lapStarted = fullRun ? false : tr.lapStarted;
      tr.finished = false;
      tr.finishTime = null;
      tr.announced = false;
      tr.finishArmed = false;
      tr.previousPosition = { x: pose.x, z: pose.z };
      if (fullRun) {
        tr.lapTimes = [];
        tr.lapStart = null;
        playerCar.state.lap = 1;
        playerCar.state.wpIdx = 0;
        window._raceStartTime = 0;
        timerStartNotified = false;
        announcedDone = false;
        finishedRank = 0;
        firstFinishAt = 0;
      } else {
        playerCar.state.lap = tr.lap;
        playerCar.state.wpIdx = tr.wpIdx;
      }
      const timeHud = document.getElementById('hudRaceTime');
      if (fullRun && timeHud) timeHud.textContent = '0:00.0';
      updateCamera(1 / 60, true);
      updateHUD();
    }

    function stop() { active = false; }
    function setGhostPositions(arr) {
      ghostPos = arr || [];
      // Ghost-Tracker mit Remote-Daten füttern: Lap, WP-Index, Progress.
      // WICHTIG: tr.finished wird NICHT mehr aus rp.finished gesetzt!
      // Grund: Ein veralteter Snapshot aus der vorherigen Runde könnte sonst
      // den frischen Tracker direkt in den Finish-State zwingen → Ghost wird
      // sofort unsichtbar in der neuen Runde. Stattdessen führt der lokale
      // Tracker eigenständig Buch (via tickTracker) ODER wir bekommen ein
      // explizites 'finish'-Broadcast-Event mit Zeit (siehe onPlayerFinish).
      ghostPos.forEach(rp => {
        const tr = trackers.find(t => t.car && t.car.state && rp.id &&
                                       t.car.state._mpId === rp.id);
        if (!tr) return;
        if (typeof rp.lap === 'number')      tr.lap   = rp.lap;
        if (typeof rp.wpIdx === 'number')    tr.wpIdx = rp.wpIdx;
        // _remoteFrac: Inter-WP-Anteil (0..1), wird in progressScore als
        // Fallback genutzt wenn x/z-Position noch nicht via Interpolation
        // gesetzt wurde. Damit ist Ranking auch in den ersten Frames sauber.
        if (typeof rp.progress === 'number') tr._remoteFrac = rp.progress;
      });
    }

    // Setzt einen Ghost manuell auf "finished" — wird von game.js gerufen,
    // wenn ein 'finish'-Broadcast für die AKTUELLE Runde eintrifft.
    function markGhostFinished(mpId, finishTimeMs) {
      const tr = trackers.find(t => t.car && t.car.state && t.car.state._mpId === mpId);
      if (!tr || tr.finished) return;
      tr.finished = true;
      tr.finishTime = (typeof finishTimeMs === 'number' && finishTimeMs > 0)
        ? finishTimeMs
        : performance.now();
      tr.car.state.hasFinished = true;
      tr.car.state.finishTime  = tr.finishTime;
    }

    function getResults() {
      const start = window._raceStartTime || 0;
      return [...trackers]
        .sort(compareForRank)  // einheitliches Ranking: lap + wpIdx + Inter-WP-Progress
        .map((tr, i) => {
          let timeStr = '—';
          let timeMs = null;
          if (tr.finished) {
            const dt = (tr.finishTime - start) / 1000;
            // Defensive Anzeige: nie negativ, nie offenkundig falsch (>2h).
            // Wenn die Zeit unplausibel ist, lieber "—" als irreführend.
            if (Number.isFinite(dt) && dt >= 0 && dt < 7200) {
              timeStr = dt.toFixed(2);
              timeMs = Math.round(dt * 1000);
            }
          }
          return {
            rank: i + 1,
            name: tr.car.state.name,
            colorIdx: tr.car.state.colorIdx,
            finished: tr.finished,
            time: timeStr,
            timeMs,
          };
        });
    }

    function update(dt) {
      if (!active) return;
      ensureMovementTimerStarted();
      trackers.forEach(tr => tickTracker(tr));
      rankAll();
      updateCamera(dt);
      drawMinimap();
      updateHUD();

      trackers.forEach(tr => {
        if (tr.finished && !tr.announced) {
          tr.announced = true;
          finishedRank++;
          const rankEmoji = ['🥇','🥈','🥉'][finishedRank - 1] || `${finishedRank}.`;
          const isMe = tr.car === playerCar;
          const name = tr.car.state.name || 'Fahrer';
          if (window.showToast) {
            if (isMe) window.showToast(`${rankEmoji} Du bist im Ziel! Platz ${finishedRank}`, 3500);
            else      window.showToast(`${rankEmoji} ${name} ist im Ziel!`, 3000);
          }
          // SOFORT lokalen Finish nach außen melden, damit der MP-Manager die
          // Zeit ohne Verzögerung broadcasten kann. Vorher wartete onRaceFinished
          // bis ALLE fertig sind → Platz-2-Zeit fehlte in Results.
          if (isMe && typeof onLocalFinish === 'function') {
            const start = window._raceStartTime || 0;
            const timeMs = Math.max(0, (tr.finishTime - start)) | 0;
            try { onLocalFinish(timeMs, finishedRank); } catch (_) {}
          }
          if (!isMe && tr.car.root) {
            // Andere Spieler sehen diesen Ghost nicht mehr
            tr.car.root.visible = false;
          } else if (isMe && playerCar && playerCar.root) {
            // Eigener Spieler: visuell als "Geist" markieren (halbtransparent + weiß-Tint),
            // damit klar ist, dass das Rennen für einen vorbei ist – aber weiterfahren geht.
            playerCar.root.traverse(m => {
              if (m.isMesh && m.material && !m.material._ghostified) {
                m.material = m.material.clone();
                m.material._origOpacity = m.material.opacity ?? 1;
                m.material.transparent = true;
                m.material.opacity = 0.55;
                m.material._ghostified = true;
              }
            });
          }
        }
      });

      // End-Condition: erst wenn ALLE Spieler fertig sind.
      // Safety-Net: 90 s nach dem ersten Finish wird das Rennen erzwungen beendet
      // (verhindert ewiges Warten auf hängende Spieler).
      const finishedCt = trackers.filter(t => t.finished).length;
      if (finishedCt > 0 && firstFinishAt === 0) firstFinishAt = performance.now();
      const allFinished = trackers.length > 0 && trackers.every(t => t.finished);
      const timedOut    = firstFinishAt > 0 && (performance.now() - firstFinishAt) > SAFETY_TIMEOUT_MS;
      if (!announcedDone && (allFinished || timedOut) && finishCb) {
        announcedDone = true;
        const cb = finishCb;
        finishCb = null;
        // Bei Timeout: alle nicht-fertigen als „nicht beendet" markieren
        if (timedOut) trackers.forEach(t => { if (!t.finished) t.finished = false; /* bleibt time = '—' */ });
        setTimeout(() => cb(getResults()), 1100);
      }
    }

    return { start, stop, update, resetPlayer, setGhostPositions, markGhostFinished, getResults, registerCar, unregisterCar };
  }

  function runCountdown(cb, options = {}) {
    const el  = document.getElementById('countdown');
    const num = document.getElementById('countdown-num');
    const timeHud = document.getElementById('hudRaceTime');
    if (timeHud) timeHud.textContent = '0:00.0';
    window._raceStartTime = 0;
    if (!el || !num) {
      if (options.startTimer !== false) window._raceStartTime = performance.now();
      cb();
      return;
    }
    el.style.display = 'flex';
    let count = 3;

    function tick() {
      num.textContent = count > 0 ? String(count) : 'LOS!';
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = 'countPop .6s ease-out';
      if (count === 0) {
        if (options.startTimer !== false) window._raceStartTime = performance.now();
        setTimeout(() => { el.style.display = 'none'; cb(); }, 500);
      } else {
        count--;
        setTimeout(tick, 900);
      }
    }
    tick();
  }

  return { create, runCountdown, TOTAL_LAPS: DEFAULT_TOTAL_LAPS };
})();
