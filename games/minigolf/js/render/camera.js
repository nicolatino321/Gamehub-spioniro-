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
    st.mode = mode;
    if (mode === 'overview' && bounds) {
      const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
      const ext = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
      st.want.set(cx, (bounds.minH + bounds.maxH) / 2, cz);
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
    let wantD = (st.distW + extra) * (st.mode === 'ball' ? Math.max(1, portrait) : 1), wantP = st.pitch;
    st.dist += (wantD - st.dist) * (1 - Math.exp(-dt * 14));
    const cp = Math.cos(wantP), sp = Math.sin(wantP);
    pos.set(st.target.x + Math.sin(st.yaw) * cp * st.dist, st.target.y + sp * st.dist, st.target.z + Math.cos(st.yaw) * cp * st.dist);
    if (ground) {
      // entlang des Sichtstrahls nicht unter das Gelände (dicht abgetastet: auch schmale Hügel und Kanten seitlich der Bahn zählen)
      const n = clamp(Math.ceil(st.dist / 0.45), 8, 48);
      for (let i = 1; i <= n; i++) {
        const f = i / n;
        const x = st.target.x + (pos.x - st.target.x) * f, z = st.target.z + (pos.z - st.target.z) * f, y = st.target.y + (pos.y - st.target.y) * f;
        const g = ground(x, z) + 0.35;
        if (y < g) pos.y += (g - y) / f;
      }
    }
    camera.position.copy(pos);
    look.copy(st.target); look.y += 0.15;
    camera.lookAt(look);
  }
  return { camera, st, setTarget, behind, rotate, spin, stop, zoom, setMode, reset, pan, update };
}
