/**
 * car.js v6
 *
 * Fixes vs v5:
 * - Smooth steering: steerAmount lerps with capped lerp-factor → no jitter
 * - Counter-steering no longer causes overcorrection (direction change resets hold gradually)
 * - Wall collision: speed reduced + direction preserved (no spinning)
 * - Boost charges ~3× faster; off-road / wall contact penalise it
 * - Camera: driven by race.js (smooth lerp), car.js does not touch camera directly
 * - tiltZ: gentle, capped, no oscillation
 */
window.CarFactory = (function () {
  'use strict';

  const COLORS = [
    0xe53935, 0xfb8c00, 0xfdd835, 0x43a047, 0x26c6da, 0x1e88e5,
    0x5e35b1, 0xe91e63, 0x6d4c41, 0xffffff, 0x212121, 0xbdbdbd
  ];

  // Read from global config if available
  const CFG = (window.TurboConfig && window.TurboConfig.car) || {};

  const ACCEL        = CFG.accel         ?? 40;
  const DECEL        = CFG.decel         ?? 78;
  const DRAG         = CFG.drag          ?? 10;
  const BASE_MAX_SPD = CFG.baseMaxSpeed  ?? 58;
  const BOOST_MAX    = CFG.boostMax      ?? 28;
  const MAX_REV      = CFG.maxReverse    ?? 14;

  const BOOST_RATE       = CFG.boostRate      ?? 0.055;
  // Boost only partially reduced on contact — light touch = small loss
  const BOOST_DECAY_WALL = CFG.boostDecayWall ?? 0.12;  // was 0.45
  const BOOST_DECAY_COLL = CFG.boostDecayColl ?? 0.10;  // was 0.28

  const TURN_MAX   = CFG.turnMax  ?? 1.85;
  const TURN_MIN   = CFG.turnMin  ?? 0.90;
  // Abgerundete Chassis-Hitbox. Radius 1.04 = 94.5 % der sichtbaren
  // Karosserie-Halbbreite (1.10 m). Mittelpunkt-Abstand 1.06 + Radius 1.04
  // ergibt exakt die sichtbare Halb-Laenge von 2.10 m.
  const CAR_R       = CFG.carRadius      ?? 1.04;
  const CAR_HALF_L  = CFG.carHalfLength  ?? 1.06;
  const HITBOX_Z    = [-CAR_HALF_L, -CAR_HALF_L * 0.5, 0, CAR_HALF_L * 0.5, CAR_HALF_L];
  const DEBUG_COLLIDERS = new URLSearchParams(window.location.search).get('debugColliders') === '1';
  // Obstacle-Hitbox auf VISUELLER Größe. Vorher 0.72 → Auto fuhr optisch
  // durch den Reifenstapel hindurch. 1.00 = exakt sichtbar.
  const OBS_R_SHRINK = 1.00;

  // Smooth steer – sanfter Ramp-on um „erster Frame"-Ruckler zu vermeiden.
  // Vorher 7.0 → spürbarer Sprung beim Lenk-Beginn. 5.5 = weicherer Einsatz.
  const STEER_LERP_ON  = CFG.steerLerpOn  ?? 5.5;
  const STEER_LERP_OFF = CFG.steerLerpOff ?? 12.0;
  const MAX_STEER      = 1.0;

  // Drift (light, arcade feel)
  const DRIFT_IN   = 0.65;  // needs a bit longer hold before drift kicks in
  const DRIFT_FULL = 1.20;
  const MAX_SLIP   = 0.15;  // less sideways slide = more precision
  const SKID_LIMIT = 70;

  const WHEEL_MAT = new THREE.MeshLambertMaterial({ color: 0x14141c });
  const HUB_MAT   = new THREE.MeshLambertMaterial({ color: 0xd8d8e0 });
  const TRIM_MAT  = new THREE.MeshLambertMaterial({ color: 0x202028 });

  const HELMET_MAT = new THREE.MeshLambertMaterial({ color: 0xffd23f });
  const VISOR_MAT  = new THREE.MeshLambertMaterial({ color: 0x1b1630 });
  const NUM_MAT    = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const RAIN_MAT   = new THREE.MeshLambertMaterial({ color: 0xff2a2a, emissive: 0xff1010, emissiveIntensity: 0.7 });

  // Geometrien einmalig (geteilt von allen Autos – spart Speicher/Frame-Time auf dem iPad).
  let GEO = null;
  function geo() {
    if (GEO) return GEO;
    const nose = new THREE.ConeGeometry(0.46, 1.5, 4);   // spitze, flache Nase (+z = vorne)
    nose.rotateY(Math.PI / 4); nose.rotateX(Math.PI / 2); nose.scale(1, 0.55, 1);
    GEO = {
      floor:   new THREE.BoxGeometry(1.15, 0.14, 3.7),
      tub:     new THREE.BoxGeometry(0.98, 0.44, 2.5),
      nose,
      pod:     new THREE.BoxGeometry(0.5, 0.36, 1.55),
      engine:  new THREE.BoxGeometry(0.56, 0.42, 1.15),
      intake:  new THREE.BoxGeometry(0.34, 0.26, 0.34),
      helmet:  new THREE.SphereGeometry(0.27, 14, 10),
      visor:   new THREE.BoxGeometry(0.4, 0.11, 0.2),
      halo:    new THREE.BoxGeometry(0.62, 0.06, 0.06),
      haloPost:new THREE.BoxGeometry(0.06, 0.3, 0.06),
      fWing:   new THREE.BoxGeometry(2.1, 0.07, 0.52),
      fPlate:  new THREE.BoxGeometry(0.06, 0.24, 0.56),
      rWing:   new THREE.BoxGeometry(1.86, 0.09, 0.5),
      rWing2:  new THREE.BoxGeometry(1.86, 0.07, 0.3),
      rPlate:  new THREE.BoxGeometry(0.07, 0.58, 0.62),
      pylon:   new THREE.BoxGeometry(0.12, 0.5, 0.14),
      num:     new THREE.CircleGeometry(0.2, 16),
      rain:    new THREE.BoxGeometry(0.26, 0.12, 0.06),
      wheel:   new THREE.CylinderGeometry(0.46, 0.46, 0.46, 16),
      hub:     new THREE.CylinderGeometry(0.22, 0.22, 0.5, 12),
      spoke:   new THREE.BoxGeometry(0.4, 0.52, 0.07),
    };
    return GEO;
  }

  // Formel-Rennwagen im Cartoon-Stil. Außenmaße wie zuvor (Breite 2,2 m,
  // Länge 4,2 m), Radpositionen unverändert → Hitbox/Physik/Netzwerk gleich.
  function buildMesh(colorIdx) {
    const col     = COLORS[colorIdx % COLORS.length];
    const bodyMat = new THREE.MeshLambertMaterial({ color: col });
    const root    = new THREE.Group();
    const G = geo();
    const add = (g, m, x, y, z, ry) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); if (ry) o.rotation.y = ry; root.add(o); return o; };

    // Unterboden + Monocoque + Nase
    add(G.floor, TRIM_MAT, 0, 0.26, -0.05);
    add(G.tub, bodyMat, 0, 0.52, -0.15);
    add(G.nose, bodyMat, 0, 0.5, 1.4);
    // Seitenkästen mit Startnummer-Feld
    [-1, 1].forEach(sx => {
      add(G.pod, bodyMat, sx * 0.72, 0.47, -0.3);
      const n = add(G.num, NUM_MAT, sx * 0.975, 0.5, -0.3, sx * Math.PI / 2);
      n.position.x += sx * 0.002;
    });
    // Motorabdeckung + Airbox über dem Fahrer
    add(G.engine, bodyMat, 0, 0.88, -0.95);
    add(G.intake, TRIM_MAT, 0, 1.2, -0.42);
    // Fahrerhelm im Cockpit + Visier + Halo
    add(G.helmet, HELMET_MAT, 0, 0.98, 0.12);
    add(G.visor, VISOR_MAT, 0, 1.0, 0.33);
    add(G.halo, TRIM_MAT, 0, 1.24, 0.12);
    add(G.haloPost, TRIM_MAT, 0, 1.08, 0.5);
    // Frontflügel mit Endplatten
    add(G.fWing, bodyMat, 0, 0.2, 1.88);
    [-1.03, 1.03].forEach(x => add(G.fPlate, TRIM_MAT, x, 0.28, 1.88));
    // Heckflügel (zwei Elemente) mit Endplatten und Mittelstütze
    add(G.rWing, bodyMat, 0, 1.3, -1.9);
    add(G.rWing2, TRIM_MAT, 0, 1.1, -1.98);
    [-0.95, 0.95].forEach(x => add(G.rPlate, TRIM_MAT, x, 1.12, -1.9));
    add(G.pylon, TRIM_MAT, 0, 0.98, -1.75);
    // Regenlicht hinten
    add(G.rain, RAIN_MAT, 0, 0.42, -2.08);

    // ── Räder: breite Rennreifen, gleiche Achspositionen wie zuvor ──
    const wheelDefs = [
      { x: -1.05, y: 0.46, z:  1.40, steer: true  },
      { x:  1.05, y: 0.46, z:  1.40, steer: true  },
      { x: -1.05, y: 0.46, z: -1.40, steer: false },
      { x:  1.05, y: 0.46, z: -1.40, steer: false },
    ];
    const wheelMeshes = [], steerPivots = [];
    wheelDefs.forEach(def => {
      const pivot = new THREE.Group();
      pivot.position.set(def.x, def.y, def.z);
      const wheel = new THREE.Mesh(G.wheel, WHEEL_MAT);
      wheel.rotation.z = Math.PI / 2;
      pivot.add(wheel);
      // Felge (kontrastfarben, macht Rotation gut sichtbar)
      const hub = new THREE.Mesh(G.hub, HUB_MAT);
      wheel.add(hub);                  // Hub teilt Rotation mit Reifen
      wheel.add(new THREE.Mesh(G.spoke, TRIM_MAT)); // Speiche: Drehung sichtbar
      root.add(pivot);
      wheelMeshes.push(wheel);
      if (def.steer) steerPivots.push(pivot);
    });

    return { root, wheelMeshes, steerPivots,
      rearAnchors: [new THREE.Vector3(-1.05, 0.05, -1.40), new THREE.Vector3(1.05, 0.05, -1.40)] };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function create(scene, colorIdx, name, wallSegs, obstacles) {
    colorIdx = (colorIdx || 0) % COLORS.length;
    const { root, wheelMeshes, steerPivots, rearAnchors } = buildMesh(colorIdx);
    scene.add(root);

    const skidGroup  = new THREE.Group();
    scene.add(skidGroup);
    const skidMarks  = [];

    if (DEBUG_COLLIDERS) {
      const debugMat = new THREE.MeshBasicMaterial({
        color: 0x2488ff,
        transparent: true,
        opacity: 0.30,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      });
      HITBOX_Z.forEach(z => {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(CAR_R, 28), debugMat);
        disc.name = 'CollisionDebug_Car';
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(0, 0.12, z);
        disc.renderOrder = 1001;
        root.add(disc);
      });
    }

    const state = {
      x: 0, z: 0, y: 0.4, yaw: 0,
      speed: 0, rank: 1, lap: 1, wpIdx: 0,
      distanceTravelled: 0,
      hasFinished: false, finishTime: null,
      colorIdx, name: name || 'Fahrer',
      boostLevel: 0,
    };

    let wheelRot     = 0;
    let steerAmount  = 0;   // -1..1, smooth
    let visualSteerAmount = 0; // Vorderräder folgen der Eingabe, auch rückwärts
    let driftAmount  = 0;
    let slipAngle    = 0;
    let skidTimer    = 0;
    let steerHold    = 0;   // seconds key held in same direction
    let lastDebugCollisionAt = -Infinity;

    // ── Skid marks ───────────────────────────────────────────────────────
    function spawnSkidMark(localAnchor, moveYaw) {
      const world = localAnchor.clone().applyMatrix4(root.matrixWorld);
      const mat   = new THREE.MeshBasicMaterial({ color: 0x0f1013, transparent: true, opacity: 0.38 });
      const mark  = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.01, 1.2), mat);
      mark.position.set(world.x, 0.02, world.z);
      mark.rotation.y = moveYaw;
      skidGroup.add(mark);
      skidMarks.push({ mesh: mark, life: 0.9 });
      while (skidMarks.length > SKID_LIMIT) {
        const old = skidMarks.shift();
        skidGroup.remove(old.mesh);
        old.mesh.material.dispose(); old.mesh.geometry.dispose();
      }
    }

    function updateSkids(dt, moveYaw) {
      for (let i = skidMarks.length - 1; i >= 0; i--) {
        const mark = skidMarks[i];
        mark.life -= dt;
        if (mark.life <= 0) {
          skidGroup.remove(mark.mesh);
          mark.mesh.material.dispose(); mark.mesh.geometry.dispose();
          skidMarks.splice(i, 1);
          continue;
        }
        mark.mesh.material.opacity = Math.max(0, Math.min(0.38, mark.life * 0.40));
      }
      const shouldSkid = Math.abs(state.speed) > 14 && driftAmount > 0.15 && Math.abs(steerAmount) > 0.18;
      if (!shouldSkid) { skidTimer = 0; return; }
      skidTimer += dt;
      if (skidTimer < 0.06) return;
      skidTimer = 0;
      rearAnchors.forEach(a => spawnSkidMark(a, moveYaw));
    }

    // ── Physics update ────────────────────────────────────────────────────
    function update(dt, inp) {
      if (dt <= 0) return;
      dt = Math.min(dt, 1/30); // safety cap

      const MAX_SPD = BASE_MAX_SPD + state.boostLevel * BOOST_MAX;

      // ── Speed ──
      if (inp.accel && !inp.brake) {
        state.speed = Math.min(state.speed + ACCEL * dt, MAX_SPD);
        state.boostLevel = Math.min(1, state.boostLevel + BOOST_RATE * dt);
      } else if (inp.brake && !inp.accel) {
        if (state.speed > 0.5) state.speed = Math.max(state.speed - DECEL * dt, 0);
        else                   state.speed = Math.max(state.speed - ACCEL * 0.6 * dt, -MAX_REV);
      } else {
        if (state.speed > 0) state.speed = Math.max(state.speed - DRAG * dt, 0);
        else if (state.speed < 0) state.speed = Math.min(state.speed + DRAG * dt, 0);
      }

      const absSpd = Math.abs(state.speed);

      // ── Steering (smooth lerp, no jitter) ──
      let visualSteerTarget = 0;
      if (inp.left  && !inp.right) visualSteerTarget =  1;
      if (inp.right && !inp.left)  visualSteerTarget = -1;
      let steerTarget = visualSteerTarget;
      if (state.speed < -0.5) steerTarget = -steerTarget;

      // Track how long in same direction (for drift trigger)
      if (steerTarget !== 0 && Math.sign(steerTarget) === Math.sign(steerAmount || steerTarget)) {
        steerHold += dt;
      } else {
        steerHold = 0;
      }

      // Smooth lerp: ramp on/off separately
      const lerpFactor = steerTarget !== 0 ? STEER_LERP_ON : STEER_LERP_OFF;
      steerAmount += (steerTarget - steerAmount) * Math.min(1, lerpFactor * dt);
      steerAmount  = clamp(steerAmount, -MAX_STEER, MAX_STEER);
      const visualLerp = visualSteerTarget !== 0 ? STEER_LERP_ON : STEER_LERP_OFF;
      visualSteerAmount += (visualSteerTarget - visualSteerAmount) * Math.min(1, visualLerp * dt);
      visualSteerAmount = clamp(visualSteerAmount, -MAX_STEER, MAX_STEER);

      // ── Turning rate ── (peaks at medium speed, tapers off at very high speed)
      const canTurn = absSpd > 0.45;
      if (canTurn) {
        const speedFrac = Math.min(absSpd / 26, 1);
        const turnCurve = speedFrac < 0.5 ? speedFrac * 2 : 1.0 - (speedFrac - 0.5) * 0.3;
        const turnRate  = TURN_MIN + (TURN_MAX - TURN_MIN) * turnCurve;
        // Sanfte Anstiegs-Dämpfung: für kleine steerAmount (Lerp-Anlauf) den Effekt
        // zusätzlich reduzieren. Vermeidet den ersten-Frame-Knick beim Lenkbeginn.
        const steerDamp = Math.abs(steerAmount) < 0.15
          ? (Math.abs(steerAmount) / 0.15) * 0.7 + 0.3
          : 1.0;
        state.yaw += steerAmount * turnRate * steerDamp * dt;
      }

      // ── Drift ── (cleaner, less random slide)
      const driftSpeedF = clamp((absSpd - 14) / 20, 0, 1);  // needs more speed to drift
      const driftTarget = (steerTarget !== 0 && state.speed > 0 && steerHold > DRIFT_IN)
        ? clamp((steerHold - DRIFT_IN) / (DRIFT_FULL - DRIFT_IN), 0, 1) * driftSpeedF
        : 0;
      driftAmount += (driftTarget - driftAmount) * Math.min(1, 4.0 * dt);

      const slipTarget = Math.sign(steerAmount) * MAX_SLIP * driftAmount;
      // Faster snap-back to zero when releasing = less lingering slide
      const slipLerp   = driftAmount > 0.02 ? 4.0 : 14.0;
      slipAngle += (slipTarget - slipAngle) * Math.min(1, slipLerp * dt);

      // ── Movement ──
      const moveYaw = state.yaw - slipAngle;
      const moveX   = Math.sin(moveYaw);
      const moveZ   = Math.cos(moveYaw);
      let   newX    = state.x + moveX * state.speed * dt;
      let   newZ    = state.z + moveZ * state.speed * dt;

      // ── Multi-Punkt-Hitbox: abgerundetes Chassis entlang Fahrzeug-Yaw ──
      // Fahrtrichtungsvektor (Forward): sin(yaw)/cos(yaw)
      const fwdX = Math.sin(state.yaw), fwdZ = Math.cos(state.yaw);
      const hitPoints = HITBOX_Z.map((offset, index) => ({
        ox: fwdX * offset,
        oz: fwdZ * offset,
        r: CAR_R,
        index,
      }));

      // ── Wall collisions (2-Pass-Solver) ────────────────────────────────
      // Pass 1: nur Position korrigieren (alle Segmente + alle 3 Hitpoints)
      //         → bei Stack-Overlap (eckige Kurve, zwei Wände gleichzeitig)
      //           wird beide Pushes appliziert ohne Speed-Verlust zwischen
      //           den Iterationen → kein Ping-Pong.
      // Pass 2: nur SPEED-Verlust + Boost-Drain einmalig pro Frame, mit
      //         dem TIEFSTEN Eindringtiefe-Stoß. Damit gibt es nicht
      //         mehrere mini-Brems-Impulse pro Touch entlang einer Wand.
      let deepestImpact = null;  // {velDotN: number}
      if (wallSegs) {
        const maxR = CAR_R + CAR_HALF_L;
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < wallSegs.length; i++) {
            const w = wallSegs[i];
            if (newX < Math.min(w.ax,w.bx)-maxR || newX > Math.max(w.ax,w.bx)+maxR) continue;
            if (newZ < Math.min(w.az,w.bz)-maxR || newZ > Math.max(w.az,w.bz)+maxR) continue;
            for (let hp = 0; hp < hitPoints.length; hp++) {
              const HP = hitPoints[hp];
              const px = newX + HP.ox, pz = newZ + HP.oz;
              const contact = window.TurboCollision.circleVsWallSegment(px, pz, HP.r, w);
              if (contact) {
                newX += contact.nx * contact.push;
                newZ += contact.nz * contact.push;
                // Im ersten Pass: tiefsten Stoß für Speed-Berechnung merken
                if (pass === 0) {
                  const velDotN = (moveX*state.speed)*contact.nx + (moveZ*state.speed)*contact.nz;
                  if (!deepestImpact || velDotN < deepestImpact.velDotN) {
                    deepestImpact = {
                      velDotN,
                      wx: contact.nx,
                      wz: contact.nz,
                      wall: w,
                      point: { x: contact.cx, z: contact.cz },
                      hitboxIndex: HP.index,
                      kind: contact.kind,
                    };
                  }
                }
              }
            }
          }
        }
      }

      // ── Speed/Boost-Auswirkung NUR EINMAL pro Frame, mit dem
      //    tiefsten echten Stoß. Plus HYSTERESE: nur wenn velDotN
      //    spürbar negativ ist (≤ -0.6), nicht bei jedem Mikro-Touch.
      //    Damit verschwindet das "Auto-vibriert-beim-Lenken"-Gefühl.
      if (deepestImpact && deepestImpact.velDotN < -0.6) {
        const w = deepestImpact;
        const tanX = moveX*state.speed - w.wx*w.velDotN;
        const tanZ = moveZ*state.speed - w.wz*w.velDotN;
        const tanSpd = Math.hypot(tanX, tanZ);
        const totalSpd = Math.max(0.001, Math.abs(state.speed));
        const impactRatio = Math.min(1, Math.abs(w.velDotN) / totalSpd);
        const keepFactor = 1 - (0.02 + impactRatio * 0.23);
        state.speed = Math.sign(state.speed) * (tanSpd * keepFactor);
        const impactFrac = Math.min(1, Math.abs(w.velDotN) / 20);
        state.boostLevel = Math.max(0, state.boostLevel - BOOST_DECAY_WALL * impactFrac);
        driftAmount *= 0.95; slipAngle *= 0.92;

        if (DEBUG_COLLIDERS) {
          const now = performance.now();
          if (now - lastDebugCollisionAt >= 250) {
            lastDebugCollisionAt = now;
            console.debug('[Turbo Rush collision]', {
              vehicle: name || 'Fahrer',
              vehiclePosition: { x: state.x, z: state.z },
              collider: w.wall?.name || 'WallSegment',
              hitboxPoint: w.hitboxIndex,
              contactType: w.kind,
              collisionPoint: w.point,
              normal: { x: w.wx, z: w.wz },
            });
          }
        }
      }

      // ── Obstacle collisions (alle Chassis-Punkte gegen jedes Hindernis) ──
      if (obstacles) {
        for (let i = 0; i < obstacles.length; i++) {
          const o = obstacles[i];
          for (let hp = 0; hp < hitPoints.length; hp++) {
            const HP = hitPoints[hp];
            const px = newX + HP.ox, pz = newZ + HP.oz;
            const dx = px-o.x, dz = pz-o.z;
            const minDist = HP.r + o.radius * OBS_R_SHRINK;
            const distSq  = dx*dx+dz*dz;
            if (distSq >= minDist*minDist) continue;
            const dist = Math.sqrt(distSq) || 0.0001;
            const nx = dx/dist, nz = dz/dist;
            newX += nx*(minDist-dist)*0.90;
            newZ += nz*(minDist-dist)*0.90;
            const impactDepth = clamp((minDist - dist) / minDist, 0, 1);
            state.speed *= (1 - impactDepth * 0.35);
            const impactFrac = Math.min(1, impactDepth * 1.5);
            state.boostLevel = Math.max(0, state.boostLevel - BOOST_DECAY_COLL * impactFrac);
            driftAmount *= 0.85; slipAngle *= 0.80;
          }
        }
      }

      state.x = newX; state.z = newZ; state.y = 0.4;

      root.position.set(state.x, state.y, state.z);
      root.rotation.y = state.yaw;
      // Das ganze Root-Objekt bleibt aufrecht. Die frühere Z-Rotation hob bei
      // kurzen Touch-Lenktipps Räder und Karosserie sichtbar vom Boden ab.
      root.rotation.z = 0;
      root.updateMatrixWorld(true);

      // Wheel spin & steer pivot
      // Vorzeichen so gewählt, dass bei Vorwärtsfahrt die obere Seite der
      // Räder NACH HINTEN wandert (= optisch korrekte Vorwärtsrotation).
      // Drehung wird in der lokalen X-Achse des Rades angewendet; nach
      // dem rotation.z = π/2 verschiebt rotation.x den Z-Punkt in Richtung
      // -Y bei positivem Winkel. Wir wollen das genau umgekehrt → minus.
      wheelRot -= state.speed * dt * 0.44;
      wheelMeshes.forEach(w => { w.rotation.x = wheelRot; });
      steerPivots.forEach(p => { p.rotation.y = visualSteerAmount * 0.40; });

      updateSkids(dt, moveYaw);
      state.distanceTravelled += Math.abs(state.speed) * dt;
    }

    function setPos(x, z, yaw) {
      state.x=x; state.z=z; state.y=0.4; state.yaw=yaw;
      state.speed=0; state.hasFinished=false; state.finishTime=null; state.boostLevel=0;
      state.lap=1; state.wpIdx=0; state.rank=1; state.distanceTravelled=0;
      steerAmount=0; visualSteerAmount=0; driftAmount=0; slipAngle=0; steerHold=0;
      // Sichtbarkeit/Materialien explizit zurücksetzen — bei wiederverwendeten
      // Car-Objekten konnte sonst ein 'ghostified'-Material aus der vorigen
      // Runde übrig bleiben.
      root.visible = true;
      root.traverse(m => {
        if (m.isMesh && m.material && m.material._ghostified) {
          if (m.material._origOpacity != null) m.material.opacity = m.material._origOpacity;
          else m.material.opacity = 1;
          m.material._ghostified = false;
        }
      });
      root.position.set(x, 0.4, z);
      root.rotation.y=yaw; root.rotation.z=0;
      root.updateMatrixWorld(true);
    }

    function setVisible(v) { root.visible = v; }
    function dispose() {
      scene.remove(root);
      skidMarks.forEach(m => { m.mesh.material.dispose(); m.mesh.geometry.dispose(); });
      scene.remove(skidGroup);
    }

    return { root, state, update, setPos, setVisible, dispose };
  }

  return { create, COLORS };
})();
