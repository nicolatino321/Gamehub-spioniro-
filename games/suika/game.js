/**
 * Suika – Merge-Physics Spiel.
 *
 * Eigene 2D-Physik mit Rotation:
 *   - Kreise (Position, Linear-Geschwindigkeit, Drehwinkel, Drehgeschwindigkeit)
 *   - Masse skaliert quadratisch mit Radius (m ~ r²) → große Früchte schieben
 *     kleine spürbar zur Seite, kleine rollen leicht weg.
 *   - Semi-implizite Euler-Integration mit Substeps für Stabilität.
 *   - Pair-Collision: massengewichtete Position-Separation + Restitution +
 *     tangentialer Reibungs-Impuls, der echte Rotation erzeugt (Rollen).
 *   - Wand-/Boden-Kollisionen erzeugen ebenfalls Spin.
 *   - Merge: zwei gleich indizierte Früchte verschmelzen verzögert
 *     (mergeDelayMs) zur nächstgrößeren Frucht.
 *
 * Steuerung:
 *   - Pointer (Maus/Touch) bewegt die "Drop-Position" oben
 *   - Loslassen / Tap auf Stage = aktuelle Frucht abwerfen
 *   - Kurzer Cooldown verhindert Spam
 *
 * Theme: liest CSS-Variablen aus :root – Light/Dark + Familien-Themes
 * funktionieren automatisch. Render passt sich pro Frame an.
 */

window.SuikaGame = (function(){
  'use strict';

  // ── Konfiguration (zentral, leicht zu tunen) ────────────────────────────
  const CFG = {
    // Logische (virtuelle) Spielfeld-Maße. Schmaler & höher (420×620), so
    // wie auf dem Referenzbild. Aspect ≈ 0.68 → moderates Hochformat.
    fieldW: 420,
    fieldH: 620,
    floorY:  620,
    spawnY:  60,
    dangerLineY: 92,
    dangerDwellMs: 1200,

    physics: {
      // Realistischere Gravitation – nicht so windstill wie zuvor. Trotzdem
      // weicher als ein echter Stein, damit Merge-Reaktion noch fair ist.
      gravity: 0.55,
      airDamp: 0.997,
      restitution: 0.04,       // sehr wenig Bounce
      wallFriction: 0.78,       // tangentialer Speed-Verlust an Wänden
      // Coulomb-Friction-Koeffizient zwischen Bodies. Wirkt auf die ECHTE
      // Kontaktpunkt-Geschwindigkeit (v_rel + ω×r), nicht nur auf lineare
      // v_rel – dadurch entsteht echtes Rollen und keine Endlos-Rotation.
      pairFriction: 0.45,
      // Rolling-Friction: zusätzliches Spin-Dämpfungsmoment SOLANGE ein
      // Kontakt besteht. Bremst Spin gegen 0 wenn Körper liegt, ohne
      // Translations-Bewegung zu beeinflussen. Höher = stoppt schneller.
      rollingFriction: 0.06,
      angularDamp: 0.985,
      iterations: 6,            // Pair-Solver-Iterationen pro Substep
      substeps: 3,              // physik substeps pro Frame
      sleepVel: 0.015,
      mergeDelayMs: 100,
    },

    drop: {
      cooldownMs: 360,
      // Spawn-Verteilung (gewichtete Indizes 0..4). Kleine Früchte werden
      // SELTENER, mittlere häufiger. Damit hat das Brett mehr Substanz und
      // man kann Beeren nicht mehr trivial wegschieben.
      spawnWeights: [0.18, 0.22, 0.28, 0.22, 0.10],
    },
  };

  // Frucht-Definitionen – Index = "Reife-Stufe". Beim Merge erhöht sich der
  // Index um 1. Radius UND Masse wachsen mit; Masse skaliert m ~ r² damit
  // große Früchte spürbar dominieren.
  const FRUITS = [
    { emoji: '🫐', radius: 14, color: '#4f6bdd', scoreMerge: 2 },
    { emoji: '🍓', radius: 19, color: '#e34c5b', scoreMerge: 4 },
    { emoji: '🍇', radius: 25, color: '#7c43c7', scoreMerge: 8 },
    { emoji: '🍊', radius: 32, color: '#f08a2c', scoreMerge: 16 },
    { emoji: '🍎', radius: 40, color: '#d62a3a', scoreMerge: 32 },
    { emoji: '🍐', radius: 48, color: '#9bcf3d', scoreMerge: 64 },
    { emoji: '🍑', radius: 56, color: '#ff8c7a', scoreMerge: 128 },
    { emoji: '🍍', radius: 66, color: '#e7c64a', scoreMerge: 256 },
    { emoji: '🥥', radius: 78, color: '#9a6e3f', scoreMerge: 512 },
    { emoji: '🍈', radius: 92, color: '#cfe06a', scoreMerge: 1024 },
    { emoji: '🍉', radius:110, color: '#3aaf5b', scoreMerge: 2048 },
  ];
  const MAX_FRUIT = FRUITS.length - 1;

  // ── DOM ─────────────────────────────────────────────────────────────────
  const canvas = document.getElementById('stage');
  const ctx    = canvas.getContext('2d');
  const hudScore = document.getElementById('hudScore');
  const hudBest  = document.getElementById('hudBest');
  const wheelEl  = document.getElementById('nextWheel');

  // ── State ───────────────────────────────────────────────────────────────
  let bodies = [];
  let nextBodyId = 1;
  let dropX = CFG.fieldW * 0.5;
  let pending = null;
  let nextIdx = null;
  let lastDropAt = 0;
  let score = 0;
  let best = readBest();
  let running = true;
  let dangerSince = 0;
  let lastFrameMs = performance.now();
  let pixelRatio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

  // ── Canvas-Resize: virtuelles Koordinatensystem = CFG.fieldW × CFG.fieldH ─
  function fitCanvas() {
    const cssW = canvas.clientWidth;
    if (!cssW) return;
    const cssH = cssW * (CFG.fieldH / CFG.fieldW);
    const w = Math.round(cssW * pixelRatio);
    const h = Math.round(cssH * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  // ── Score / Storage ─────────────────────────────────────────────────────
  function readBest() {
    try { return parseInt(localStorage.getItem('suikaBest') || '0', 10) || 0; }
    catch(_) { return 0; }
  }
  function writeBest(v) {
    try { localStorage.setItem('suikaBest', String(v|0)); } catch(_){}
  }
  function addScore(n) {
    score += n;
    hudScore.textContent = score.toLocaleString('de-DE');
    if (score > best) {
      best = score;
      hudBest.textContent  = best.toLocaleString('de-DE');
      writeBest(best);
    }
  }

  // ── Body-Konstruktor ────────────────────────────────────────────────────
  // Trägheitsmoment einer Vollkreisscheibe: I = (1/2) m r²
  // → invInertia = 2 / (m r²) = 2 · invMass / r²
  function makeBody(idx, x, y, vx, vy, angle, angularVel, now, mergeCdUntil) {
    const f = FRUITS[idx];
    const r = f.radius;
    const m = r * r;            // Masse ~ Fläche
    const invM = 1 / m;
    return {
      id: nextBodyId++,
      idx,
      x, y, vx, vy,
      angle, angularVel,
      r,
      mass: m,
      invMass: invM,
      invInertia: 2 * invM / (r * r),
      sleepC: 0,
      inContact: false,         // wird im Solver gesetzt; für Rolling-Friction
      createdAt: now,
      mergeCooldownUntil: mergeCdUntil || 0,
      mergedFlag: 0,
    };
  }

  // ── Spawn / Drop ────────────────────────────────────────────────────────
  function pickSpawnIdx() {
    const r = Math.random();
    const w = CFG.drop.spawnWeights;
    let acc = 0;
    for (let i = 0; i < w.length; i++) {
      acc += w[i];
      if (r < acc) return i;
    }
    return w.length - 1;
  }
  function spawnPending() {
    if (pending) return;
    pending = { idx: nextIdx == null ? pickSpawnIdx() : nextIdx };
    nextIdx = pickSpawnIdx();
    drawWheel();
  }

  function dropPending() {
    if (!pending || !running) return;
    const now = performance.now();
    if (now - lastDropAt < CFG.drop.cooldownMs) return;
    const f = FRUITS[pending.idx];
    const x = Math.max(f.radius + 2, Math.min(CFG.fieldW - f.radius - 2, dropX));
    const r = f.radius;
    bodies.push(makeBody(pending.idx, x, CFG.spawnY, 0, 0, (Math.random() - 0.5) * 0.4, 0, now, 0));
    pending = null;
    lastDropAt = now;
    setTimeout(() => { if (running) spawnPending(); }, 120);
  }

  // Statisches Kontakt-Resolver (Wand/Boden). nx/ny zeigt VOM Kontaktpunkt
  // INS Body-Zentrum (also normal des "Statischen Kollisionsgegners" der
  // unendliche Masse hat). Korrigiert Position, Normalimpuls + Coulomb-
  // Friction-Impuls am Kontaktpunkt. Erzeugt Spin nur bei tatsächlichem
  // Schlupf, nicht im Dauerruhekontakt.
  function resolveStaticContact(b, hit, nx, ny, P) {
    if (!hit) return;
    // Position-Korrektur
    if (nx === 1)  b.x = b.r;
    if (nx === -1) b.x = CFG.fieldW - b.r;
    if (ny === -1) b.y = CFG.floorY - b.r;
    b.inContact = true;

    // Kontaktpunkt relativ zum Zentrum (gegenüber von normal)
    const rX = -nx * b.r, rY = -ny * b.r;
    // Tangente
    const tx = -ny, ty = nx;
    // Kontaktpunkt-Geschwindigkeit: v + ω × r
    const vpX = b.vx - b.angularVel * rY;
    const vpY = b.vy + b.angularVel * rX;
    const vN = vpX * nx + vpY * ny;
    const vT = vpX * tx + vpY * ty;

    // Normal-Impuls nur wenn sich Körper in die Wand bewegt
    if (vN < 0) {
      const rN = rX * ny - rY * nx;
      const invMassN = b.invMass + rN * rN * b.invInertia;
      const jN = -(1 + P.restitution) * vN / invMassN;
      const ix = jN * nx, iy = jN * ny;
      b.vx += ix * b.invMass;
      b.vy += iy * b.invMass;
      b.angularVel += (rX * iy - rY * ix) * b.invInertia;

      // Tangential-Impuls mit Coulomb-Limit
      const rT = rX * ty - rY * tx;
      const invMassT = b.invMass + rT * rT * b.invInertia;
      let jT = -vT / invMassT;
      const maxFr = Math.abs(jN) * (1 - P.wallFriction) * 6;
      if (jT >  maxFr) jT =  maxFr;
      if (jT < -maxFr) jT = -maxFr;
      const fx_ = jT * tx, fy_ = jT * ty;
      b.vx += fx_ * b.invMass;
      b.vy += fy_ * b.invMass;
      b.angularVel += (rX * fy_ - rY * fx_) * b.invInertia;
    } else if (Math.abs(vT) > 1e-4) {
      // Liegender Kontakt: nur sanftes tangentiales Bremsen (kein Lift)
      const rT = rX * ty - rY * tx;
      const invMassT = b.invMass + rT * rT * b.invInertia;
      const jT = -vT / invMassT * 0.30;
      const fx_ = jT * tx, fy_ = jT * ty;
      b.vx += fx_ * b.invMass;
      b.vy += fy_ * b.invMass;
      b.angularVel += (rX * fy_ - rY * fx_) * b.invInertia;
    }
  }

  // ── Physik ──────────────────────────────────────────────────────────────
  function physicsStep(dt) {
    const P = CFG.physics;

    // Integrate
    for (const b of bodies) {
      b.vy += P.gravity * dt;
      b.vx *= P.airDamp;
      b.vy *= P.airDamp;
      b.angularVel *= P.angularDamp;
      b.x  += b.vx * dt;
      b.y  += b.vy * dt;
      b.angle += b.angularVel * dt;

      // Wand/Boden-Kollision per echter Kontaktpunkt-Friction. Damit
      // entsteht beim Aufprall Spin, aber liegende Früchte drehen sich
      // nicht von selbst. Wand-Normale zeigt vom Kontakt zum Body-Zentrum.
      resolveStaticContact(b, b.x - b.r < 0,           1, 0,  P);  // links
      resolveStaticContact(b, b.x + b.r > CFG.fieldW, -1, 0,  P);  // rechts
      resolveStaticContact(b, b.y + b.r > CFG.floorY,  0,-1,  P);  // boden

      // Sleeping-Heuristik
      if (Math.hypot(b.vx, b.vy) < P.sleepVel && Math.abs(b.angularVel) < 0.02) b.sleepC++;
      else b.sleepC = 0;
    }

    // ── Pair-Collisions mit echter Kontaktpunkt-Physik ──────────────────
    // Wichtig (Endlos-Spin-Fix): Tangential-Impuls wirkt auf die ECHTE
    // Kontaktpunkt-Geschwindigkeit (v_lin + ω × r_perp). Nur so wird
    // Spin abgebremst wenn die Körper relativ ruhen → kein Endlos-Spin
    // mehr zwischen sich berührenden Früchten. Drehmoment-Beitrag korrekt
    // über das Trägheitsmoment einer Vollkreisscheibe (invInertia).
    for (const b of bodies) b.inContact = false;

    for (let it = 0; it < P.iterations; it++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i], c = bodies[j];
          const dx = c.x - a.x, dy = c.y - a.y;
          const distSq = dx*dx + dy*dy;
          const rSum = a.r + c.r;
          if (distSq >= rSum * rSum) continue;
          const dist = Math.sqrt(distSq) || 0.0001;
          const overlap = rSum - dist;
          const nx = dx / dist, ny = dy / dist;
          // Tangente (senkrecht zur Normale)
          const tx = -ny, ty = nx;

          a.inContact = true;
          c.inContact = true;

          // Positions-Korrektur, massengewichtet
          const totalInv = a.invMass + c.invMass;
          a.x -= nx * (a.invMass / totalInv) * overlap;
          a.y -= ny * (a.invMass / totalInv) * overlap;
          c.x += nx * (c.invMass / totalInv) * overlap;
          c.y += ny * (c.invMass / totalInv) * overlap;

          // Kontaktpunkte relativ zu den Zentren
          // r_a zeigt von A-Mittelpunkt zum Kontakt = +nx*a.r
          // r_c zeigt von C-Mittelpunkt zum Kontakt = -nx*c.r
          const raX =  nx * a.r,  raY =  ny * a.r;
          const rcX = -nx * c.r,  rcY = -ny * c.r;

          // Kontaktpunkt-Geschwindigkeiten: v + ω × r (2D: ω × r = (-ω·ry, ω·rx))
          const vaX = a.vx - a.angularVel * raY;
          const vaY = a.vy + a.angularVel * raX;
          const vcX = c.vx - c.angularVel * rcY;
          const vcY = c.vy + c.angularVel * rcX;
          const vRelX = vcX - vaX;
          const vRelY = vcY - vaY;
          const vRelN = vRelX * nx + vRelY * ny;
          const vRelT = vRelX * tx + vRelY * ty;

          // ── Normal-Impuls (nur wenn sich Körper annähern) ─────────────
          if (vRelN < 0) {
            const e = P.restitution;
            // effektive Masse entlang Normale: 1/(invMa + invMc + (raN)²/Ia + (rcN)²/Ic)
            // raN = ra × n  in 2D = raX*ny - raY*nx
            const raN = raX * ny - raY * nx;
            const rcN = rcX * ny - rcY * nx;
            const invMassN = a.invMass + c.invMass
                           + raN * raN * a.invInertia
                           + rcN * rcN * c.invInertia;
            const jN = -(1 + e) * vRelN / invMassN;
            const ix = jN * nx, iy = jN * ny;
            a.vx -= ix * a.invMass; a.vy -= iy * a.invMass;
            c.vx += ix * c.invMass; c.vy += iy * c.invMass;
            a.angularVel -= (raX * iy - raY * ix) * a.invInertia;
            c.angularVel += (rcX * iy - rcY * ix) * c.invInertia;

            // ── Tangential-Impuls (Coulomb-Friction auf Kontaktpunkt) ───
            const raT = raX * ty - raY * tx;
            const rcT = rcX * ty - rcY * tx;
            const invMassT = a.invMass + c.invMass
                           + raT * raT * a.invInertia
                           + rcT * rcT * c.invInertia;
            let jT = -vRelT / invMassT;
            const maxFr = Math.abs(jN) * P.pairFriction;
            if (jT >  maxFr) jT =  maxFr;
            if (jT < -maxFr) jT = -maxFr;
            const fx_ = jT * tx, fy_ = jT * ty;
            a.vx -= fx_ * a.invMass; a.vy -= fy_ * a.invMass;
            c.vx += fx_ * c.invMass; c.vy += fy_ * c.invMass;
            a.angularVel -= (raX * fy_ - raY * fx_) * a.invInertia;
            c.angularVel += (rcX * fy_ - rcY * fx_) * c.invInertia;
          } else {
            // Ruhe-Kontakt (keine Annäherung): Friction-Impuls trotzdem
            // anwenden, aber begrenzt – das ist die KLASSISCHE Stelle wo
            // ohne korrekte Behandlung Endlos-Spin entsteht. Wir gleichen
            // Tangential-Speed direkt aus, gewichtet vorsichtig.
            if (Math.abs(vRelT) > 1e-4) {
              const raT = raX * ty - raY * tx;
              const rcT = rcX * ty - rcY * tx;
              const invMassT = a.invMass + c.invMass
                             + raT * raT * a.invInertia
                             + rcT * rcT * c.invInertia;
              const jT = -vRelT / invMassT * 0.35;
              const fx_ = jT * tx, fy_ = jT * ty;
              a.vx -= fx_ * a.invMass; a.vy -= fy_ * a.invMass;
              c.vx += fx_ * c.invMass; c.vy += fy_ * c.invMass;
              a.angularVel -= (raX * fy_ - raY * fx_) * a.invInertia;
              c.angularVel += (rcX * fy_ - rcY * fx_) * c.invInertia;
            }
          }

          // Merge-Markierung wenn gleiche Stufe + außerhalb Cooldown
          if (a.idx === c.idx && a.idx < MAX_FRUIT) {
            const now = performance.now();
            if (now >= a.mergeCooldownUntil && now >= c.mergeCooldownUntil &&
                !a.mergedFlag && !c.mergedFlag) {
              a.mergedFlag = c.id;
              c.mergedFlag = a.id;
            }
          }
        }
      }
    }

    // ── Rolling-Friction ────────────────────────────────────────────────
    // Solange ein Körper in Kontakt ist, wird ein zusätzliches
    // Spin-Dämpfungsmoment angelegt. Stoppt rotierende Früchte sauber
    // wenn sie liegen, beeinflusst Translation NICHT. Verhindert das
    // endlose Drehen ohne sichtbare Ursache.
    const rfDecay = Math.pow(1 - P.rollingFriction, dt);
    for (const b of bodies) {
      if (b.inContact) b.angularVel *= rfDecay;
    }

    // Merge-Pass: zusammenfassen
    if (bodies.some(b => b.mergedFlag)) {
      const toRemove = new Set();
      const survivors = [];
      const handled = new Set();
      for (const b of bodies) {
        if (handled.has(b.id)) continue;
        if (!b.mergedFlag) continue;
        const partner = bodies.find(o => o.id === b.mergedFlag);
        if (!partner) { b.mergedFlag = 0; continue; }
        handled.add(b.id); handled.add(partner.id);
        toRemove.add(b.id); toRemove.add(partner.id);
        const newIdx = Math.min(MAX_FRUIT, b.idx + 1);
        const f = FRUITS[newIdx];
        const nx = (b.x + partner.x) * 0.5;
        const ny = (b.y + partner.y) * 0.5;
        const nvx = (b.vx + partner.vx) * 0.5;
        const nvy = (b.vy + partner.vy) * 0.5 - 1.0;
        const nAng = (b.angle + partner.angle) * 0.5;
        const nAv  = (b.angularVel + partner.angularVel) * 0.5;
        const now = performance.now();
        survivors.push(makeBody(newIdx, nx, ny, nvx, nvy, nAng, nAv, now, now + CFG.physics.mergeDelayMs));
        addScore(f.scoreMerge);
        emitPopFx(nx, ny, f.color);
        if (newIdx === MAX_FRUIT) addScore(1000);
      }
      bodies = bodies.filter(b => !toRemove.has(b.id)).concat(survivors);
    }

    // Reset Merge-Flags
    for (const b of bodies) if (b.mergedFlag) b.mergedFlag = 0;

    // Game-Over-Check
    const now = performance.now();
    let anyOverLine = false;
    for (const b of bodies) {
      if (now - b.createdAt < 700) continue;
      if (b.y - b.r < CFG.dangerLineY) {
        if (b.sleepC > 6 || Math.abs(b.vy) < 0.4) { anyOverLine = true; break; }
      }
    }
    if (anyOverLine) {
      if (!dangerSince) dangerSince = now;
      if (now - dangerSince > CFG.dangerDwellMs) triggerGameOver();
    } else {
      dangerSince = 0;
    }
  }

  function triggerGameOver() {
    if (!running) return;
    running = false;
    pending = null;
    const fin = score | 0;
    window.dispatchEvent(new CustomEvent('suika:gameover', { detail: { score: fin } }));
  }

  // ── Pop-FX (kurze Partikel) ─────────────────────────────────────────────
  const fx = [];
  function emitPopFx(x, y, color) {
    for (let i = 0; i < 10; i++) {
      fx.push({
        x, y,
        vx: (Math.random() - 0.5) * 6,
        vy: (Math.random() - 0.8) * 5,
        r:  2 + Math.random() * 2.5,
        color,
        age: 0,
        life: 28 + Math.random() * 10,
      });
    }
  }
  function stepFx() {
    for (const p of fx) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.25;
      p.age++;
    }
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].age > fx[i].life) fx.splice(i, 1);
  }

  // ── Theme + Render ──────────────────────────────────────────────────────
  function readThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    return {
      surface:  (cs.getPropertyValue('--surface').trim()  || '#13131f'),
      surface2: (cs.getPropertyValue('--surface2').trim() || '#1c1c28'),
      border:   (cs.getPropertyValue('--border2').trim()  || 'rgba(255,255,255,.14)'),
      ink:      (cs.getPropertyValue('--ink').trim()      || '#ededf5'),
      muted:    (cs.getPropertyValue('--muted').trim()    || '#7878a0'),
      accent:   (cs.getPropertyValue('--accent').trim()   || '#7c5cfc'),
      accent2:  (cs.getPropertyValue('--accent2').trim()  || '#fc5c7d'),
    };
  }

  function scaleX(x) { return x * (canvas.width  / CFG.fieldW); }
  function scaleY(y) { return y * (canvas.height / CFG.fieldH); }
  function scaleR(r) { return r * (canvas.width  / CFG.fieldW); }

  function draw() {
    fitCanvas();
    const W = canvas.width, H = canvas.height;
    const C = readThemeColors();

    // Transparent ausschneiden – HTML-Container hat schon Glas/Holz-Look
    ctx.clearRect(0, 0, W, H);

    // Innenraum dezent abdunkeln/aufhellen (Glas-Tint)
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, 0, W, H);

    // Danger-Linie
    const dy = scaleY(CFG.dangerLineY);
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = C.accent2;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.5;
    ctx.moveTo(0, dy); ctx.lineTo(W, dy);
    ctx.stroke();
    ctx.restore();

    // Pending-Frucht hängend (dreht sich nicht – ist ja noch nicht gefallen)
    if (pending && running) {
      const f = FRUITS[pending.idx];
      const px = scaleX(Math.max(f.radius + 2, Math.min(CFG.fieldW - f.radius - 2, dropX)));
      const py = scaleY(CFG.spawnY);
      drawFruit(px, py, 0, f, 0.92);
      // dünne Fall-Linie
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = C.accent;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.moveTo(px, py + scaleR(f.radius));
      ctx.lineTo(px, H - 2);
      ctx.stroke();
      ctx.restore();
    }

    // Bodies
    for (const b of bodies) drawFruit(scaleX(b.x), scaleY(b.y), b.angle, FRUITS[b.idx], 1);

    // FX
    for (const p of fx) {
      const a = Math.max(0, 1 - p.age / p.life);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(scaleX(p.x), scaleY(p.y), scaleR(p.r), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFruit(cx, cy, angle, f, alpha) {
    const r = scaleR(f.radius);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;

    // Schatten unter der Frucht (im Welt-Raum, nicht rotiert)
    ctx.save();
    ctx.rotate(-angle);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(r * 0.05, r * 0.22, r * 0.95, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Frucht-Kugel mit Radial-Gradient
    const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    grad.addColorStop(0,    mix(f.color, '#ffffff', 0.45));
    grad.addColorStop(0.55, f.color);
    grad.addColorStop(1,    mix(f.color, '#000000', 0.30));
    ctx.beginPath();
    ctx.fillStyle = grad;
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Glanzpunkt – dreht sich mit
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.arc(-r * 0.35, -r * 0.4, r * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // Emoji-Sticker – rotiert mit der Frucht (suika-typischer Look)
    const fz = Math.round(r * 1.15);
    ctx.font = fz + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla","EmojiOne Color",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // dezenter Outline-Schatten damit Emoji auf hellen Themes lesbar bleibt
    ctx.shadowColor = 'rgba(0,0,0,0.25)';
    ctx.shadowBlur  = 2;
    ctx.fillText(f.emoji, 0, 0);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  function mix(hexA, hexB, t) {
    const a = parseHex(hexA), b = parseHex(hexB);
    const r = Math.round(a.r * (1 - t) + b.r * t);
    const g = Math.round(a.g * (1 - t) + b.g * t);
    const bl= Math.round(a.b * (1 - t) + b.b * t);
    return '#' + [r,g,bl].map(v => v.toString(16).padStart(2,'0')).join('');
  }
  function parseHex(h) {
    const s = h.replace('#','');
    return { r: parseInt(s.slice(0,2),16), g: parseInt(s.slice(2,4),16), b: parseInt(s.slice(4,6),16) };
  }

  // ── Next-Wheel (oben rechts) ────────────────────────────────────────────
  // Zeigt 11 Früchte im Kreis + die NÄCHSTE groß in der Mitte.
  function drawWheel() {
    if (!wheelEl) return;
    const ctxW = wheelEl.getContext('2d');
    const W = wheelEl.width, H = wheelEl.height;
    const cx = W * 0.5, cy = H * 0.5;
    // Bahnradius so dass äußere Früchte + ihr eigener Radius KOMPLETT
    // innerhalb des runden Container-Canvas liegen (keine Abschneider).
    const sz = Math.min(W, H) * 0.11;
    const R  = Math.min(W, H) * 0.5 - sz - 4;
    ctxW.clearRect(0, 0, W, H);

    // 11 kleine Früchte im Kreis
    const n = FRUITS.length;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(ang) * R;
      const py = cy + Math.sin(ang) * R;
      const f = FRUITS[i];
      // Kreis hinter Emoji
      ctxW.beginPath();
      const g = ctxW.createRadialGradient(px - sz * 0.3, py - sz * 0.4, sz * 0.1, px, py, sz);
      g.addColorStop(0, mix(f.color, '#ffffff', 0.4));
      g.addColorStop(1, mix(f.color, '#000000', 0.2));
      ctxW.fillStyle = g;
      ctxW.arc(px, py, sz, 0, Math.PI * 2);
      ctxW.fill();
      ctxW.font = Math.round(sz * 1.2) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla","EmojiOne Color",serif';
      ctxW.textAlign = 'center'; ctxW.textBaseline = 'middle';
      ctxW.fillText(f.emoji, px, py);
    }

    // Mitte: nächste Frucht groß
    if (nextIdx != null) {
      const f = FRUITS[nextIdx];
      const sz = Math.min(W, H) * 0.22;
      const g = ctxW.createRadialGradient(cx - sz * 0.3, cy - sz * 0.4, sz * 0.1, cx, cy, sz);
      g.addColorStop(0, mix(f.color, '#ffffff', 0.45));
      g.addColorStop(1, mix(f.color, '#000000', 0.25));
      ctxW.beginPath();
      ctxW.fillStyle = g;
      ctxW.arc(cx, cy, sz, 0, Math.PI * 2);
      ctxW.fill();
      ctxW.font = Math.round(sz * 1.3) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla","EmojiOne Color",serif';
      ctxW.textAlign = 'center'; ctxW.textBaseline = 'middle';
      ctxW.fillText(f.emoji, cx, cy);
    }
  }

  // ── Main loop ───────────────────────────────────────────────────────────
  function loop() {
    const now = performance.now();
    let dt = (now - lastFrameMs) / (1000 / 60);
    if (dt > 3) dt = 3;
    lastFrameMs = now;
    if (running) {
      const sub = CFG.physics.substeps;
      for (let i = 0; i < sub; i++) physicsStep(dt / sub);
      stepFx();
    }
    draw();
    requestAnimationFrame(loop);
  }

  // ── Input ───────────────────────────────────────────────────────────────
  function pointerToFieldX(ev) {
    const rect = canvas.getBoundingClientRect();
    const cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    const ratio = cx / rect.width;
    return Math.max(0, Math.min(CFG.fieldW, ratio * CFG.fieldW));
  }
  let pointerDown = false;
  let pointerMovedDist = 0;
  let lastPointerX = 0;

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pointerDown = true;
    pointerMovedDist = 0;
    lastPointerX = e.clientX;
    dropX = pointerToFieldX(e);
    try { canvas.setPointerCapture(e.pointerId); } catch(_){}
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointerDown) {
      dropX = pointerToFieldX(e);
      return;
    }
    pointerMovedDist += Math.abs(e.clientX - lastPointerX);
    lastPointerX = e.clientX;
    dropX = pointerToFieldX(e);
  });
  function pointerEnd(e) {
    if (!pointerDown) return;
    pointerDown = false;
    const isTouchLike = (e.pointerType === 'touch') || ('ontouchstart' in window);
    if (!isTouchLike || pointerMovedDist < 18) dropPending();
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);

  window.addEventListener('keydown', (e) => {
    if (!running) return;
    if (e.code === 'ArrowLeft')  { dropX -= 24; e.preventDefault(); }
    else if (e.code === 'ArrowRight') { dropX += 24; e.preventDefault(); }
    else if (e.code === 'Space')      { dropPending(); e.preventDefault(); }
    dropX = Math.max(0, Math.min(CFG.fieldW, dropX));
  });

  // ── Public API ──────────────────────────────────────────────────────────
  function restart() {
    bodies = [];
    nextBodyId = 1;
    pending = null;
    nextIdx = null;
    lastDropAt = 0;
    score = 0;
    dangerSince = 0;
    running = true;
    fx.length = 0;
    hudScore.textContent = '0';
    hudBest.textContent  = best.toLocaleString('de-DE');
    spawnPending();
  }

  function onThemeChange() {
    if (!running) draw();
    drawWheel();
  }

  // ── Init ────────────────────────────────────────────────────────────────
  function init() {
    hudBest.textContent = best.toLocaleString('de-DE');
    spawnPending();
    fitCanvas();
    // Wheel-Canvas auch initial einmal aufs Display-Format einstellen
    sizeWheelCanvas();
    drawWheel();
    window.addEventListener('resize', () => { fitCanvas(); sizeWheelCanvas(); drawWheel(); });
    requestAnimationFrame(loop);
  }

  function sizeWheelCanvas() {
    if (!wheelEl) return;
    const cssW = wheelEl.clientWidth || 120;
    const cssH = wheelEl.clientHeight || 120;
    const w = Math.round(cssW * pixelRatio);
    const h = Math.round(cssH * pixelRatio);
    if (wheelEl.width !== w || wheelEl.height !== h) {
      wheelEl.width = w;
      wheelEl.height = h;
    }
  }

  init();

  return { restart, onThemeChange, _bodies: () => bodies, _cfg: CFG, _fruits: FRUITS };
})();
