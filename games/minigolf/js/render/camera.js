/**
 * camera.js – Orbit-Kamera mit weichem Folgen.
 *  • Ball-Modus: Ziel = Ball (gedämpft), Abstand wächst leicht mit der Geschwindigkeit.
 *  • Übersicht: ganze Bahn von oben-schräg.
 *  • Frei: Ziel lässt sich entlang der Bahn verschieben.
 * Gegen Clipping: Kamera bleibt über Gelände und Bahn; unter Überführungen/in Tunneln flacher und näher.
 */
const THREE = globalThis.THREE;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createCamera(aspect) {
  const camera = new THREE.PerspectiveCamera(52, aspect, 0.05, 900);
  const st = {
    mode: 'ball', target: new THREE.Vector3(), want: new THREE.Vector3(),
    yaw: 0, pitch: 0.62, dist: 5.2, yawW: 0, pitchW: 0.62, distW: 5.2,
    manualT: -10, autoT: -10, overview: null, low: false,
  };
  const pos = new THREE.Vector3(), look = new THREE.Vector3();
  function setTarget(p, now) { st.want.set(p.x, p.y, p.z); if (now) st.target.copy(st.want); }
  function behind(dx, dz, now) {
    st.yawW = Math.atan2(-dx, -dz);
    if (now) st.yaw = st.yawW; else st.autoT = performance.now();
  }
  function rotate(dyaw, dpitch) {
    st.yawW += dyaw; st.pitchW = clamp(st.pitchW + dpitch, 0.12, 1.42); st.manualT = performance.now();
  }
  /** Schwung nach einem Wisch (rad/s); läuft in update() weich aus. stop() hält sofort an (neuer Fingerdruck). */
  let spinY = 0, spinP = 0;
  function spin(vy, vp) { spinY = clamp(vy, -9, 9); spinP = clamp(vp, -4, 4); }
  function stop() { spinY = spinP = 0; }
  function zoom(f) { st.distW = clamp(st.distW * f, 1.4, st.mode === 'overview' ? 80 : 26); st.manualT = performance.now(); }
  function setMode(mode, bounds) {
    // Karte und Ballkamera haben getrennte Neigung/Entfernung: Wer die Karte ganz flach kippt oder weit herauszoomt,
    // findet beim Zurückwechseln die Ballkamera so vor, wie er sie verlassen hat.
    if (mode === 'overview' && st.mode !== 'overview') st.ballSave = { pitchW: st.pitchW, distW: st.distW };
    const back = mode === 'ball' && st.mode === 'overview' && st.ballSave;
    st.mode = mode;
    if (back) { st.pitchW = st.ballSave.pitchW; st.distW = st.ballSave.distW; st.ballSave = null; st.liftS = 0; st.pullS = 1; }
    if (mode === 'overview' && bounds) {
      const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
      const ext = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
      st.want.set(cx, bounds.maxH, cz);           // Oberkante der Bahn: hohe Bahnteile am Zielpunkt zwingen die Kamera nicht steil nach oben
      st.distW = ext * 0.95 + 4; st.pitchW = 0.95;
    } else if (mode === 'ball') { st.distW = Math.min(st.distW, 8); if (st.pitchW > 1.1) st.pitchW = 0.62; }
  }
  function reset() { st.pitchW = 0.62; st.distW = 5.2; st.manualT = -10; }
  function pan(dx, dz) { st.want.x += dx; st.want.z += dz; st.target.x += dx; st.target.z += dz; }

  /** dt: Sekunden; speed: Ballgeschwindigkeit; ground(x,z) → Mindesthöhe; covered: Ball unter etwas. */
  function update(dt, speed = 0, ground, covered = false) {
    // Ziel klebt am Ball (kein Nachziehen mehr); nur Drehen/Zoomen werden minimal geglättet
    if (st.mode === 'ball') { st.target.x = st.want.x; st.target.z = st.want.z; st.target.y += (st.want.y - st.target.y) * (1 - Math.exp(-dt * 9)); }   // Höhe weich (kein Wippen bei Sprüngen)
    else st.target.lerp(st.want, 1 - Math.exp(-dt * 14));
    if (spinY || spinP) {
      rotate(spinY * dt, spinP * dt);
      const k = Math.exp(-dt * 4.5);
      spinY *= k; spinP *= k;
      if (Math.abs(spinY) < 0.05 && Math.abs(spinP) < 0.05) spinY = spinP = 0;
    }
    // Drehen per Hand sofort; automatisches Ausrichten hinter den Ball langsam und sanft
    const nowMs = performance.now();
    const rate = nowMs - st.manualT < 400 ? 18 : nowMs - st.autoT < 1800 ? 3.2 : 12;
    let dYaw = st.yawW - st.yaw; dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    st.yaw += dYaw * (1 - Math.exp(-dt * rate));
    st.pitch += (st.pitchW - st.pitch) * (1 - Math.exp(-dt * rate));
    const extra = st.mode === 'ball' ? Math.min(1.6, speed * 0.14) : 0;
    // Hochformat: etwas weiter weg, damit links/rechts genug Bahn sichtbar bleibt
    const portrait = camera.aspect < 1 ? Math.min(1.6, 1 / camera.aspect * 0.8) : 1;
    let wantD = (st.distW + extra) * (st.mode === 'ball' ? Math.max(1, portrait) : 1);
    st.dist += (wantD - st.dist) * (1 - Math.exp(-dt * 14));
    look.copy(st.target); look.y += 0.15;
    // Gelände im Weg (Hügel, Böschung, höher gelegene Bahnteile): erst näher an den Ball rücken, dann – nur wenn nötig – steiler
    // blicken. Beides geometrisch aus dem Sichtstrahl berechnet und weich nachgeführt, damit die Kamera nie springt.
    // (Früher wurde die Kamera um Fehlhöhe / Anteil des Strahls angehoben: Direkt neben dem Ball wurde aus 0,2 zu wenig Höhe
    //  ein Sprung von mehreren Einheiten – die Kamera ließ sich kaum flach stellen und zuckte auf hügeligen Bahnen.)
    let needP = st.pitch, needD = st.dist;
    if (ground) {
      const sx = Math.sin(st.yaw), sz = Math.cos(st.yaw);
      // Bahn direkt am Ziel blendet aus (wir schauen ja darauf); Karte: nur der äußere Teil des Strahls zählt
      const r0 = st.mode === 'ball' ? 0.7 : 0.35 * st.dist * Math.cos(st.pitch);
      // nötiger Höhenwinkel, damit der Strahl bis zur waagrechten Entfernung H überall 0,3 über dem Boden bleibt
      const angleFor = H => {
        let a = -1, first = null;
        for (let d = r0; d <= H + 0.3; d += 0.4) {
          const g = ground(look.x + sx * d, look.z + sz * d) + 0.3;
          const ai = Math.atan2(g - look.y, Math.max(0.2, d));
          if (ai > a) a = ai;
          if (first == null && ai > st.pitch + 0.01) first = d;
        }
        return { a, first };
      };
      let r = angleFor(st.dist * Math.cos(st.pitch));
      if (r.a > st.pitch && st.mode === 'ball' && r.first != null) {
        needD = Math.max(1.6, Math.min(st.dist, (r.first - 0.25) / Math.cos(st.pitch)));
        r = angleFor(needD * Math.cos(st.pitch));
      }
      needP = Math.min(1.42, Math.max(st.pitch, r.a));
    }
    // weich: schnell ausweichen, langsam zurück (kein Pumpen über kleine Bodenwellen)
    const lift = needP - st.pitch, pull = needD / Math.max(0.01, st.dist);
    st.liftS = (st.liftS || 0) + (lift - (st.liftS || 0)) * (1 - Math.exp(-dt * (lift > (st.liftS || 0) ? 10 : 2.5)));
    st.pullS = (st.pullS == null ? 1 : st.pullS) + (pull - (st.pullS == null ? 1 : st.pullS)) * (1 - Math.exp(-dt * (pull < (st.pullS == null ? 1 : st.pullS) ? 10 : 2.5)));
    const P = Math.min(1.42, st.pitch + st.liftS), Dd = st.dist * st.pullS;
    const cp = Math.cos(P), sp = Math.sin(P);
    pos.set(look.x + Math.sin(st.yaw) * cp * Dd, look.y + sp * Dd, look.z + Math.cos(st.yaw) * cp * Dd);
    // Sicherheitsnetz: die Kamera selbst nie im Boden (z. B. während die Glättung noch nachzieht)
    if (ground) { const g = ground(pos.x, pos.z) + 0.25; if (pos.y < g) pos.y = g; }
    camera.position.copy(pos);
    camera.lookAt(look);
  }
  return { camera, st, setTarget, behind, rotate, spin, stop, zoom, setMode, reset, pan, update };
}
