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
  const GLASS_MAT = new THREE.MeshLambertMaterial({ color: 0x88bbff, transparent: true, opacity: 0.45 });
  const TRIM_MAT  = new THREE.MeshLambertMaterial({ color: 0x202028 });

  function buildMesh(colorIdx) {
    const col     = COLORS[colorIdx % COLORS.length];
    const bodyMat = new THREE.MeshLambertMaterial({ color: col });
    const root    = new THREE.Group();

    // ── Karosserie: aufgeräumte Low-Poly-Form ──
    // Unterer Body breiter, Hood-Bereich und Heck deutlich getrennt.
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 4.2), bodyMat);
    body.position.y = 0.42; root.add(body);

    // Front-Hood (etwas niedriger als Cabin)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.30, 1.5), bodyMat);
    hood.position.set(0, 0.80, 1.15); root.add(hood);

    // Heck-Deck (symmetrisch zur Hood)
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.30, 1.3), bodyMat);
    trunk.position.set(0, 0.80, -1.30); root.add(trunk);

    // Cabin (Greenhouse), leicht trapezoid via Skalierung
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 2.0), GLASS_MAT);
    cabin.position.set(0, 1.18, -0.05); root.add(cabin);

    // Dach (matt, klar von Glas getrennt)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.10, 1.9), bodyMat);
    roof.position.set(0, 1.50, -0.05); root.add(roof);

    // Untere Seiten-Trim (lässt das Auto am Boden cleaner wirken)
    [-1.10, 1.10].forEach(x => {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.15, 3.6), TRIM_MAT);
      sill.position.set(x, 0.18, 0); root.add(sill);
    });

    // Heckflügel (kleiner, sauberer Doppelpost)
    const sp = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.45), bodyMat);
    sp.position.set(0, 1.25, -1.90); root.add(sp);
    [-0.80, 0.80].forEach(x => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.30, 0.10), TRIM_MAT);
      post.position.set(x, 1.05, -1.90); root.add(post);
    });

    // ── Räder: einheitliche Vorder-/Hinterachse, mit sichtbarer Hub ──
    const wheelGeo  = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 14);
    const hubGeo    = new THREE.CylinderGeometry(0.16, 0.16, 0.40, 8);
    const wheelDefs = [
      { x: -1.05, y: 0.42, z:  1.40, steer: true  },
      { x:  1.05, y: 0.42, z:  1.40, steer: true  },
      { x: -1.05, y: 0.42, z: -1.40, steer: false },
      { x:  1.05, y: 0.42, z: -1.40, steer: false },
    ];
    const wheelMeshes = [], steerPivots = [];
    wheelDefs.forEach(def => {
      const pivot = new THREE.Group();
      pivot.position.set(def.x, def.y, def.z);
      // Reifen
      const wheel = new THREE.Mesh(wheelGeo, WHEEL_MAT);
      wheel.rotation.z = Math.PI / 2;
      pivot.add(wheel);
      // Felgen-Hub (kontrastfarben, macht Rotation gut sichtbar)
      const hub = new THREE.Mesh(hubGeo, HUB_MAT);
      hub.rotation.z = Math.PI / 2;
      wheel.add(hub);                  // Hub teilt Rotation mit Reifen
      root.add(pivot);
      wheelMeshes.push(wheel);
      if (def.steer) steerPivots.push(pivot);
    });

    // Headlights (vorne)
    [[-0.65, 0.42, 2.12], [0.65, 0.42, 2.12]].forEach(([x, y, z]) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.08),
        new THREE.MeshLambertMaterial({ color: 0xfffce0, emissive: 0xfffce0, emissiveIntensity: 0.7 }));
      hl.position.set(x, y, z); root.add(hl);
    });
    // Tail lights (hinten)
    [[-0.65, 0.42, -2.12], [0.65, 0.42, -2.12]].forEach(([x, y, z]) => {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.08),
        new THREE.MeshLambertMaterial({ color: 0xff1010, emissive: 0xff1010, emissiveIntensity: 0.6 }));
      tl.position.set(x, y, z); root.add(tl);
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
