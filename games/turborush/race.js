/**
 * race.js v4
 *
 * Improvements:
 * - race only ends after top 3 finishers (or fewer in small lobbies)
 * - crossing the finish no longer stops the car immediately
 * - live status pill for finish progress
 */
window.RaceManager = (function () {
  'use strict';

  const TOTAL_LAPS = 3;
  const WP_R       = 25;

  const CAM_BACK   = 12;
  const CAM_HEIGHT = 5.5;
  const CAM_AHEAD  = 7;
  const CAM_LERP   = 0.18;  // höher = flüssiger Kamerafolge, kein Zittern

  function create(scene, camera, trackData, playerCar, onFinish) {
    const { waypoints } = trackData;
    const NUM_WP = waypoints.length;

    const MM       = 76;
    const mmCanvas = document.getElementById('minimapCanvas');
    const mmCtx    = mmCanvas ? mmCanvas.getContext('2d') : null;

    // Minimap-Punkte aus Waypoints (kein curve-Objekt nötig)
    const mmPts = waypoints.map(wp => ({ x: wp.pos.x, z: wp.pos.z }));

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
      });
    }

    function tickTracker(tr) {
      if (tr.finished) return;
      const wp = waypoints[tr.wpIdx];
      const dx = tr.car.state.x - wp.pos.x;
      const dz = tr.car.state.z - wp.pos.z;
      if (Math.sqrt(dx * dx + dz * dz) >= WP_R) return;

      const prevIdx = tr.wpIdx;
      tr.wpIdx = (tr.wpIdx + 1) % NUM_WP;

      if (prevIdx === NUM_WP - 1 && tr.wpIdx === 0) {
        if (tr.lapStarted) {
          const now = performance.now();
          // Rundenzeit aufzeichnen
          if (tr.lapStart !== null) {
            const lapMs = now - tr.lapStart;
            tr.lapTimes.push(lapMs);
            // Nur eigenes Auto: Rundenzeit anzeigen
            if (tr.car === playerCar && tr.lapTimes.length > 0) {
              const secs = (lapMs / 1000).toFixed(2);
              const prev = tr.lapTimes[tr.lapTimes.length - 2];
              let diff = '';
              if (prev != null) {
                const delta = lapMs - prev;
                diff = delta < 0
                  ? ` ▼ ${(Math.abs(delta)/1000).toFixed(2)}s schneller`
                  : ` ▲ ${(delta/1000).toFixed(2)}s langsamer`;
              }
              if (window.showToast) window.showToast(`Runde ${tr.lap}: ${secs}s${diff}`, 3000);
            }
          }
          tr.lapStart = now;
          tr.lap++;
          tr.car.state.lap = tr.lap;
          if (tr.lap > TOTAL_LAPS) {
            tr.finished = true;
            tr.finishTime = performance.now();
            tr.car.state.hasFinished = true;
            tr.car.state.finishTime = tr.finishTime;
          }
        } else {
          tr.lapStart = performance.now();
        }
        tr.lapStarted = true;
      } else if (tr.wpIdx === 1) {
        if (!tr.lapStarted) tr.lapStart = performance.now();
        tr.lapStarted = true;
      }
    }

    function rankAll() {
      const sorted = [...trackers].sort((a, b) => {
        if (a.finished && b.finished) return a.finishTime - b.finishTime;
        if (a.finished) return -1;
        if (b.finished) return 1;
        const aScore = a.lap * NUM_WP + a.wpIdx;
        const bScore = b.lap * NUM_WP + b.wpIdx;
        if (aScore !== bScore) return bScore - aScore;
        return b.car.state.distanceTravelled - a.car.state.distanceTravelled;
      });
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
    function updateCamera() {
      if (!playerCar) return;
      const { x, z, y, yaw } = playerCar.state;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);

      _camPos.set(x - fwdX * CAM_BACK, y + CAM_HEIGHT, z - fwdZ * CAM_BACK);
      _camLook.set(x + fwdX * CAM_AHEAD, y + 1.2, z + fwdZ * CAM_AHEAD);

      // Lerp both position and lookAt target → kein Zucken
      camera.position.lerp(_camPos, CAM_LERP);
      if (!_camLookInit) { _camLookCurrent.copy(_camLook); _camLookInit = true; }
      _camLookCurrent.lerp(_camLook, CAM_LERP);
      camera.lookAt(_camLookCurrent);
    }

    function drawMinimap() {
      if (!mmCtx) return;
      mmCtx.clearRect(0, 0, MM, MM);

      mmCtx.beginPath();
      mmPts.forEach((p, i) => {
        const [x, y] = toMM(p.x, p.z);
        i === 0 ? mmCtx.moveTo(x, y) : mmCtx.lineTo(x, y);
      });
      mmCtx.closePath();
      mmCtx.strokeStyle = 'rgba(255,255,255,0.25)';
      mmCtx.lineWidth = 5;
      mmCtx.stroke();

      ghostPos.forEach(g => {
        if (g.x == null) return;
        const [x, y] = toMM(g.x, g.z);
        mmCtx.beginPath();
        mmCtx.arc(x, y, 3, 0, Math.PI * 2);
        mmCtx.fillStyle = '#5cf4fc';
        mmCtx.fill();
      });

      if (playerCar) {
        const [px, py] = toMM(playerCar.state.x, playerCar.state.z);
        mmCtx.beginPath();
        mmCtx.arc(px, py, 5, 0, Math.PI * 2);
        mmCtx.fillStyle = '#fc5c7d';
        mmCtx.fill();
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
      if (eS) eS.textContent = kmh;
      if (eL) eL.textContent = `${lap}/${TOTAL_LAPS}`;
      if (eR) eR.textContent = rank;

      // Boost-Anzeige (Speed-System)
      const eTurbo = document.getElementById('hudTurbo');
      if (eTurbo && playerCar.state.boostLevel != null) {
        const pct = Math.round(playerCar.state.boostLevel * 100);
        eTurbo.textContent = pct + '%';
        eTurbo.parentElement.style.opacity = pct > 5 ? '1' : '0.45';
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

    function start(cars, cb) {
      active = true;
      finishCb = cb;
      announcedDone = false;
      finishedRank = 0;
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

    function stop() { active = false; }
    function setGhostPositions(arr) {
      ghostPos = arr || [];
      // Ghost-Tracker mit Remote-Daten füttern: Lap, WP-Index, Progress, Finished.
      // Damit rankAll() korrekt sortieren kann.
      ghostPos.forEach(rp => {
        const tr = trackers.find(t => t.car && t.car.state && rp.id &&
                                       t.car.state._mpId === rp.id);
        if (!tr) return;
        if (typeof rp.lap === 'number')      tr.lap   = rp.lap;
        if (typeof rp.wpIdx === 'number')    tr.wpIdx = rp.wpIdx;
        if (typeof rp.progress === 'number') tr.car.state.distanceTravelled = rp.progress;
        if (rp.finished && !tr.finished) {
          tr.finished = true;
          tr.finishTime = performance.now();
          tr.car.state.hasFinished = true;
          tr.car.state.finishTime  = tr.finishTime;
        }
      });
    }

    function getResults() {
      const start = window._raceStartTime || 0;
      return [...trackers]
        .sort((a, b) => {
          if (a.finished && b.finished) return a.finishTime - b.finishTime;
          if (a.finished) return -1;
          if (b.finished) return 1;
          return b.car.state.distanceTravelled - a.car.state.distanceTravelled;
        })
        .map((tr, i) => ({
          rank: i + 1,
          name: tr.car.state.name,
          colorIdx: tr.car.state.colorIdx,
          finished: tr.finished,
          time: tr.finished ? ((tr.finishTime - start) / 1000).toFixed(2) : '—',
        }));
    }

    function update(dt) {
      if (!active) return;
      trackers.forEach(tr => tickTracker(tr));
      rankAll();
      updateCamera();
      drawMinimap();
      updateHUD();

      const finishedCount = trackers.filter(t => t.finished).length;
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
          // Gegner-Autos nach Ziel: unsichtbar machen (für lokalen Spieler)
          if (!isMe && tr.car.root) tr.car.root.visible = false;
        }
      });

      // End-Condition: lokaler Spieler ist fertig ODER alle Spieler sind fertig.
      // (Vorher: nach top-3. Das war zu früh bei vielen Spielern, weil andere
      // dann mittendrin abgebrochen wurden.)
      const meTr = trackers.find(t => t.car === playerCar);
      const meFinished = meTr && meTr.finished;
      const allFinished = trackers.length > 0 && trackers.every(t => t.finished);
      if (!announcedDone && (meFinished || allFinished) && finishCb) {
        announcedDone = true;
        const cb = finishCb;
        finishCb = null;
        // Etwas warten, damit der „Du bist im Ziel"-Toast lesbar ist
        setTimeout(() => cb(getResults()), meFinished ? 2200 : 900);
      }
    }

    return { start, stop, update, setGhostPositions, getResults, registerCar, unregisterCar };
  }

  function runCountdown(cb) {
    const el  = document.getElementById('countdown');
    const num = document.getElementById('countdown-num');
    if (!el || !num) { cb(); return; }
    el.style.display = 'flex';
    let count = 3;

    function tick() {
      num.textContent = count > 0 ? String(count) : 'LOS!';
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = 'countPop .6s ease-out';
      if (count === 0) {
        window._raceStartTime = performance.now();
        setTimeout(() => { el.style.display = 'none'; cb(); }, 500);
      } else {
        count--;
        setTimeout(tick, 900);
      }
    }
    tick();
  }

  return { create, runCountdown, TOTAL_LAPS };
})();
