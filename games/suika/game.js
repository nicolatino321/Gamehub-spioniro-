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
  // Physik orientiert sich am brainplay.com-Suika-Feel:
  //   - spürbarere Gravitation, Früchte "wollen" runter
  //   - wenig Bounce, gute Rollreibung
  //   - Pair-Friction sorgt für realistisches Stapeln statt Rutschen
  //   - Position-Slop verhindert Jittering bei Dauer-Kontakt
  const CFG = {
    fieldW: 420,
    fieldH: 620,
    floorY:  620,
    spawnY:  60,
    // Game-Over-Linie deutlich tiefer (vorher 92 → war kaum unter Spawn).
    // Bei spawnY=60 und Frucht-Radius bis 40 würde Spawn-Frucht sofort
    // unter 92 liegen → triggert beim Drop. Jetzt 130 = klar UNTER der
    // Spawn-Zone und über dem Stapel-Bereich.
    dangerLineY: 130,
    // Karenz zwischen "Frucht über Linie ENTDECKT" und "Game-Over auslösen".
    dangerDwellMs: 1500,
    // Direkt nach einem Drop: diese Frucht zählt für 1500 ms NICHT für
    // Game-Over – Spieler darf hoch werfen ohne sofort zu verlieren.
    dropGracePerBodyMs: 1500,

    physics: {
      // Sehr weiche Gravitation – Früchte fallen ruhig.
      gravity: 0.38,
      airDamp: 0.999,
      // Bounce: kleine hüpfen mehr (Massen-Skalierung in restitutionFor).
      // Nur in 1. Solver-Iteration angewandt damit nichts aufstapelt.
      restitution: 0.16,
      bounceMassExponent: -0.5,
      // Sehr wenig Reibung – Früchte sollen leicht abrutschen UND rollen
      // statt aufeinander zu kleben. Friction bremst Tangential-Speed,
      // aber bei niedrigem Wert läuft Rollen sauber + Stuck-Stacks
      // entspannen sich von selbst.
      wallFriction: 0.4,
      pairFriction: 0.12,
      angularDamp: 0.995,
      // Threshold deutlich niedriger: vorher 0.04 hat selbst leichten
      // Roll-Spin (z.B. beim sanften Abrollen) sofort gestoppt → keine
      // sichtbare Roll-Animation. Jetzt 0.005 erlaubt langsames Rollen.
      angularStopThreshold: 0.005,
      iterations: 12,
      substeps: 3,
      positionSlop: 0,
      sleepVel: 0.015,
      mergeDelayMs: 90,
    },

    drop: {
      // Strikter Cooldown wie gefordert: max. 1 Drop pro Sekunde.
      cooldownMs: 1000,
      spawnWeights: [0.20, 0.25, 0.28, 0.20, 0.07],
    },

    // SVG-Asset-Pfade pro Stufe. Geladen via loadSvgImages().
    assets: [
      './assets/01-grape.svg?v=3',
      './assets/02-cherry.svg?v=3',
      './assets/03-strawberry.svg?v=3',
      './assets/04-mandarine.svg?v=3',
      './assets/05-apple.svg?v=3',
      './assets/06-plum.svg?v=3',
      './assets/07-peach.svg?v=3',
      './assets/08-pineapple.svg?v=3',
      './assets/09-coconut.svg?v=3',
      './assets/10-watermelon.svg?v=3',
    ],
  };

  // ── FRUCHT-DEFINITIONEN (zentrale Collider-Konfiguration) ──────────────
  //
  // visualRadius   = Spielfeld-Halbradius des Frucht-Körpers (= hitRadius).
  //                  Stiel/Blatt liegen optisch OBEN darüber, zählen NICHT
  //                  zur Hitbox.
  //
  // SVG-Geometrie (in ViewBox-Pixel, direkt aus den 10 SVG-Dateien gemessen):
  //   vbox      = ViewBox-Größe (220 oder 240)
  //   bodyR     = Body-Halbradius im SVG (horizontal, in vbox-px)
  //   bodyCy    = vertikale Body-Center-Position im SVG (in vbox-px)
  //   bodyCx    = horizontale Body-Center-Position (immer mittig = vbox/2)
  //
  // Daraus zur Laufzeit:
  //   scale     = visualRadius / bodyR    (wie groß muss das SVG gezeichnet werden)
  //   drawSize  = vbox * scale            (Image-Größe in Spielfeld-px)
  //   offsetY   = (vbox/2 - bodyCy) * scale  (Versatz NACH OBEN, damit der
  //               Body-Mittelpunkt am Physik-Punkt sitzt; Stiel/Blatt
  //               ragen über die Hitbox hinaus aber tragen nicht bei)
  //
  // ── Wie justierst du eine einzelne Frucht? ──
  // Frucht zu klein/groß rendern → `visualRadius` ändern (Hitbox folgt).
  // Bei eigener SVG: bodyR, bodyCy, vbox aus dem <circle>/<ellipse>/<path>
  // direkt ablesen.
  // Werte aus den 10 SVG-Dateien gemessen (alle Body-Shapes sind jetzt
  // runde circles → perfekte Kreis-Hitbox). bodyR ist der Radius im SVG
  // in vbox-px, bodyCy der vertikale Body-Mittelpunkt.
  const FRUITS = [
    { key:'grape',      vbox:220, bodyR: 66, bodyCy:138, visualRadius: 22, popColor:'#9B66E0', scoreMerge:   2 },
    { key:'cherry',     vbox:220, bodyR: 62, bodyCy:140, visualRadius: 28, popColor:'#F0455B', scoreMerge:   4 },
    { key:'strawberry', vbox:220, bodyR: 76, bodyCy:130, visualRadius: 35, popColor:'#F25668', scoreMerge:   8 },
    { key:'mandarine',  vbox:220, bodyR: 78, bodyCy:128, visualRadius: 42, popColor:'#FFA336', scoreMerge:  16 },
    { key:'apple',      vbox:220, bodyR: 78, bodyCy:132, visualRadius: 50, popColor:'#FF584A', scoreMerge:  32 },
    { key:'plum',       vbox:220, bodyR: 76, bodyCy:128, visualRadius: 60, popColor:'#5B48A0', scoreMerge:  64 },
    { key:'peach',      vbox:220, bodyR: 78, bodyCy:132, visualRadius: 72, popColor:'#FF8A85', scoreMerge: 128 },
    { key:'pineapple',  vbox:220, bodyR: 76, bodyCy:138, visualRadius: 85, popColor:'#F2A832', scoreMerge: 256 },
    { key:'coconut',    vbox:220, bodyR: 86, bodyCy:125, visualRadius:100, popColor:'#7E4E28', scoreMerge: 512 },
    { key:'watermelon', vbox:240, bodyR: 86, bodyCy:125, visualRadius:118, popColor:'#4FA85F', scoreMerge:1024 },
  ];
  // hitRadius = visualRadius. Wird in makeBody() automatisch verwendet.
  // → Hitbox === sichtbarer Frucht-Körper, exakt.
  for (const f of FRUITS) {
    f.hitRadius = f.visualRadius;
    // Vorberechnete Render-Parameter (in ViewBox-Verhältnissen):
    //   renderScale: drawSize-Faktor pro visualRadius
    //   renderOffsetY: vertikaler Versatz pro visualRadius (negativ = nach oben)
    f._renderScale   = f.vbox / f.bodyR;          // drawSize = visualR * 2 * scale * (bodyR/vbox)? wir simplifizieren beim Draw
    // Body-Center liegt im SVG um (bodyCy - vbox/2) unter der ViewBox-Mitte.
    // Wir müssen das SVG entsprechend NACH OBEN verschieben, damit der
    // Body-Center am Physik-Origin sitzt. Im drawImage-Aufruf wird das als
    // drawY = -drawSize/2 - offsetY angewandt, daher hier positiv-Wert.
    f._renderOffsetY = (f.bodyCy - f.vbox / 2) / f.bodyR;
  }
  const MAX_FRUIT = FRUITS.length - 1;

  // ── SVG-Loader ──────────────────────────────────────────────────────────
  // Lädt alle 10 SVGs DIREKT als <img>. Robuster Pfad ohne fetch/Regex-
  // Manipulation. Browser cached die SVG → Bitmap nach erstem Raster.
  //
  // Die SVG-internen Drop-Shadows sind sehr dezent (siehe stdDeviation=6,
  // slope=0.35 in den <filter>-Tags). Falls sie später ganz weg sollen:
  // einfach in den SVG-Dateien die `filter="url(#*-drop)"` Attribute auf
  // den <g>-Tags entfernen.
  const FRUIT_IMG = new Array(FRUITS.length).fill(null);
  function loadSvgImages(onAllReady) {
    let done = 0;
    const finish = () => { if (++done === FRUITS.length) onAllReady?.(); };
    CFG.assets.forEach((src, i) => {
      const im = new Image();
      im.onload  = () => { FRUIT_IMG[i] = im; finish(); };
      im.onerror = () => { console.warn('[Suika] SVG load failed:', src); finish(); };
      im.src = src;
    });
  }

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
  // Wird erst nach serverseitig bestätigtem Secret-Entitlement aktiviert.
  // Die Einstellung selbst lebt in index.html; ohne Berechtigung bleibt
  // dieses Flag immer false und es werden keine 67-Markierungen gezeichnet.
  let cosmetic67Enabled = false;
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
  //
  // Wichtig: b.r ist der HITBOX-Radius (kleiner als visueller Radius),
  // damit Stiel/Krone der SVG nicht mit-kollidieren. Visual-Radius
  // separat als b.vr für den Renderer.
  function makeBody(idx, x, y, vx, vy, angle, angularVel, now, mergeCdUntil) {
    const f = FRUITS[idx];
    const r  = f.hitRadius;
    const vr = f.visualRadius;
    const m = r * r;            // Masse ~ Fläche (quadratisch)
    const invM = 1 / m;
    return {
      id: nextBodyId++,
      idx,
      x, y, vx, vy,
      angle, angularVel,
      r,                        // HITBOX-Radius (Physik)
      vr,                       // VISUELLER Radius (Render)
      mass: m,
      invMass: invM,
      invInertia: 2 * invM / (r * r),
      sleepC: 0,
      inContact: false,
      contactCount: 0,
      stuck: false,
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
    // Drop-X innerhalb der Wand-Grenzen halten (visueller Radius + Puffer)
    const margin = f.visualRadius + 2;
    const x = Math.max(margin, Math.min(CFG.fieldW - margin, dropX));
    bodies.push(makeBody(pending.idx, x, CFG.spawnY, 0, 0, (Math.random() - 0.5) * 0.4, 0, now, 0));
    pending = null;
    lastDropAt = now;
    // Pending erscheint erst NACH Cooldown wieder oben – während des
    // Cooldowns ist die Spawn-Zone leer (zeigt visuell den Cooldown an).
    setTimeout(() => { if (running) spawnPending(); }, CFG.drop.cooldownMs);
  }

  // Massenabhängiger Bounce: kleine Früchte hüpfen MEHR als große.
  // Enger Clamp damit nichts wild hüpft (Beere max ~1.6× Basis).
  const REF_MASS = 42 * 42;
  function restitutionFor(b, P) {
    const factor = Math.pow(b.mass / REF_MASS, P.bounceMassExponent);
    const f = Math.max(0.4, Math.min(1.6, factor));
    return P.restitution * f;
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
    b.contactCount++;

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
      // Bounce nur bei spürbarem Aufprall (|vN| > 0.4). Kleine Wackler
      // im Stillstand führen sonst zu Mikro-Hüpfern.
      const e = (Math.abs(vN) > 0.4) ? restitutionFor(b, P) : 0;
      const jN = -(1 + e) * vN / invMassN;
      const ix = jN * nx, iy = jN * ny;
      b.vx += ix * b.invMass;
      b.vy += iy * b.invMass;
      b.angularVel += (rX * iy - rY * ix) * b.invInertia;

      // Tangential-Impuls mit Coulomb-Limit
      // Stuck-Bodies: kein Drehmoment durch Wand-Friction (würde sonst
      // sichtbaren Spin auf eingeklemmte Frucht aufbauen).
      if (!b.stuck) {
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
      }
    } else if (Math.abs(vT) > 1e-4 && !b.stuck) {
      // Liegender Kontakt: nur sanftes tangentiales Bremsen (kein Lift)
      // Stuck-Bodies hier auch überspringen.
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

    // Kontakt-Counter VOR allen Solvern resetten (Wand + Pair). Sonst
    // löscht der Pair-Reset die Wand-Kontakte und Stuck-Erkennung schlägt
    // fehl. Wird in resolveStaticContact und Pair-Solver hochgezählt.
    for (const b of bodies) { b.inContact = false; b.contactCount = 0; }

    // Integrate
    for (const b of bodies) {
      // Body war letzten Substep eingeklemmt: Spin sofort nullen, BEVOR
      // er in dieser Substep durch neue Kontakt-Impulse aufgebaut wird.
      // So bekommt eine eingeklemmte Frucht nie sichtbaren Spin.
      if (b.stuck) b.angularVel = 0;
      b.vy += P.gravity * dt;
      // Größere Früchte bekommen leicht mehr Air-Damping → wirken
      // träger/schwerer. Beere fast 1.0 (kein Damping), Wassermelone
      // ~0.996 pro Substep. So fallen alle gleich schnell, aber Große
      // bewegen sich horizontal weniger zackig.
      const massDamp = 1 - (b.mass / (b.mass + 8000)) * 0.005;
      b.vx *= P.airDamp * massDamp;
      b.vy *= P.airDamp;
      // Angular Damping pro Substep (zeitabhängig).
      // Große Früchte rollen langsamer aus, weil sie mehr "Masse-Trägheit"
      // visualisieren. Skaliert ebenfalls mit Masse.
      const angDampScaled = P.angularDamp - (b.mass / (b.mass + 6000)) * 0.015;
      b.angularVel *= Math.pow(angDampScaled, dt);
      // Spin unter Schwelle hart auf 0 → kein endloses Mikro-Drehen
      if (Math.abs(b.angularVel) < P.angularStopThreshold) b.angularVel = 0;
      // Spin generell deckeln (verhindert spinnende "Tornados" bei
      // ungünstigen Mehrfach-Stößen)
      if (b.angularVel >  6) b.angularVel =  6;
      if (b.angularVel < -6) b.angularVel = -6;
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
    for (let it = 0; it < P.iterations; it++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i], c = bodies[j];
          const dx = c.x - a.x, dy = c.y - a.y;
          const distSq = dx*dx + dy*dy;
          const rSum = a.r + c.r;
          if (distSq >= rSum * rSum) continue;
          const dist = Math.sqrt(distSq) || 0.0001;
          const rawOverlap = rSum - dist;
          const nx = dx / dist, ny = dy / dist;
          // Tangente (senkrecht zur Normale)
          const tx = -ny, ty = nx;

          a.inContact = true;
          c.inContact = true;
          if (it === 0) { a.contactCount++; c.contactCount++; }

          // Volle Überlappungs-Korrektur: Früchte dürfen sich NICHT
          // dauerhaft überlappen. positionSlop=0 + Faktor 1.0 → harte
          // Trennung. Bei zu starkem Jittering: positionSlop minimal
          // erhöhen (z.B. 0.3).
          const overlap = Math.max(0, rawOverlap - P.positionSlop);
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
            // Bounce für die LEICHTERE der beiden Früchte → kleine
            // springen mehr ab als große. WICHTIG: nur in der ERSTEN
            // Solver-Iteration, sonst stapeln sich Bounce-Impulse über
            // mehrere Passes und Früchte schießen weg.
            let e = 0;
            if (it === 0) {
              const eA = restitutionFor(a, P);
              const eC = restitutionFor(c, P);
              e = Math.max(eA, eC);
            }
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
            // Tangential-Impuls ÜBERSPRINGEN wenn einer der Bodies stuck ist
            // (verhindert Zahnrad-Effekt: eingeklemmte Frucht reißt Nachbar
            // mit, und Nachbar gibt Drehmoment zurück → On-the-spot-Spin).
            if (!a.stuck && !c.stuck) {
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
            }
          }
          // Im Ruhekontakt (vRelN >= 0) wird KEIN Tangential-Impuls
          // mehr appliziert. Vorher hat der den Stuck-Stack erzwungen
          // (statisches Halten). Jetzt rutscht die obere Frucht durch
          // Gravity natürlich seitlich ab → rollt sauber.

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

    // Rolling-Friction wurde entfernt: sie hat im Kontakt aktiv den Spin
    // weggebremst, während die Translation blieb → Früchte sind seitlich
    // weggerutscht statt zu rollen. Spin läuft jetzt nur über angularDamp
    // (globaler Luft-Effekt) aus.

    // ── NO-SLIP-FIX (verhindert On-the-spot-Drehen) ─────────────────────
    // Physik-Prinzip: Ein Ball in Kontakt darf nur ROLLEN. Rollen heißt
    // |angularVel| ≈ |v_translation| / r. Wenn der Spin viel größer ist
    // als das Rollen erlauben würde, wäre der Kontaktpunkt im Schlupf –
    // bei einer eingeklemmten Frucht physikalisch unmöglich.
    for (const b of bodies) {
      if (b.contactCount > 0) {
        const transSpd = Math.hypot(b.vx, b.vy);
        // Body bewegt sich kaum: HART auf 0 setzen. Schwelle großzügig
        // (1.5), weil selbst minimales Wackeln visuell sichtbaren Spin
        // erzeugt (Roll-Limit v/r liefert bei v=0.5 schon ~30°/s).
        // Eine WIRKLICH rollende Frucht hat v deutlich > 1.5.
        if (transSpd < 1.5) {
          b.angularVel = 0;
        } else {
          // Rollende Frucht: Spin auf exaktes Roll-Limit clampen.
          const maxSpin = transSpd / b.r;
          if (b.angularVel >  maxSpin) b.angularVel =  maxSpin;
          if (b.angularVel < -maxSpin) b.angularVel = -maxSpin;
        }
      }
      // stuck-Flag bleibt für Tangential-Impuls-Block bei wirklich
      // eingeklemmten Früchten (2+ Kontakte + sehr langsam).
      const slow = Math.hypot(b.vx, b.vy) < 0.6;
      b.stuck = (b.contactCount >= 2 && slow);
    }

    // ── Anti-Stick: hartnäckig überlappende ruhende Früchte trennen ──
    // Wenn nach dem Solver noch echte Überlappung > 0.5 px besteht UND
    // beide Bodies fast bewegungslos sind, gab's einen Stuck-Contact.
    // Wir geben einen sanften Auseinander-Push damit der Stapel sich
    // entspannt und nichts "klebt".
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i], c = bodies[j];
        const dx = c.x - a.x, dy = c.y - a.y;
        const distSq = dx*dx + dy*dy;
        const rSum = a.r + c.r;
        if (distSq >= rSum * rSum) continue;
        const dist = Math.sqrt(distSq) || 0.0001;
        const overlap = rSum - dist;
        if (overlap < 0.5) continue;
        const aSpd = Math.hypot(a.vx, a.vy);
        const cSpd = Math.hypot(c.vx, c.vy);
        if (aSpd > 0.5 || cSpd > 0.5) continue;
        // Beide ruhen + Überlappung > 0.5 px → Stuck. Trennen + Mini-
        // Kick auf den oberen Body (positives dy = c sitzt UNTER a).
        const nx = dx / dist, ny = dy / dist;
        const totalInv = a.invMass + c.invMass;
        const push = overlap * 1.05;
        a.x -= nx * (a.invMass / totalInv) * push;
        a.y -= ny * (a.invMass / totalInv) * push;
        c.x += nx * (c.invMass / totalInv) * push;
        c.y += ny * (c.invMass / totalInv) * push;
        // Mini-Kick damit es nicht direkt wieder klemmt
        a.vx -= nx * 0.15; a.vy -= ny * 0.15;
        c.vx += nx * 0.15; c.vy += ny * 0.15;
      }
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
        emitPopFx(nx, ny, f.popColor);
        if (newIdx === MAX_FRUIT) addScore(1000);
      }
      bodies = bodies.filter(b => !toRemove.has(b.id)).concat(survivors);
    }

    // Reset Merge-Flags
    for (const b of bodies) if (b.mergedFlag) b.mergedFlag = 0;

    // ── Game-Over-Check ─────────────────────────────────────────────────
    // Bedingungen (deutlich lockerer als zuvor):
    //   1) Frucht ist mind. dropGracePerBodyMs alt (frisch gedroppte
    //      zählen NICHT – kein "sofortiges Verlieren beim Werfen").
    //   2) Frucht-Oberkante (y - hitRadius) ist ÜBER der Danger-Linie.
    //   3) Frucht bewegt sich nicht mehr stark nach unten (|vy| < 1.5).
    // Wenn diese Bedingungen 1500 ms am Stück erfüllt → Game-Over.
    // Stapel der oben WACKELT zählt jetzt auch – nicht nur perfekte Ruhe.
    const now = performance.now();
    let anyOverLine = false;
    // Toleranz: Frucht muss DEUTLICH über die Linie ragen, nicht nur
    // hauchdünn drüber. Erst wenn die Frucht-Oberkante 25 % des Radius
    // ÜBER die Linie hinaus geht (= top < dangerLineY - 0.25*r) → zählt
    // als "über der Linie". So verliert man nicht schon wenn die Frucht
    // die Linie gerade so berührt.
    const dangerTol = 0.25;
    for (const b of bodies) {
      if (now - b.createdAt < CFG.dropGracePerBodyMs) continue;
      const top = b.y - b.r;
      if (top >= CFG.dangerLineY - b.r * dangerTol) continue;
      // Lockerer: nicht aktiv nach unten fliegend
      if (Math.abs(b.vy) < 1.5) { anyOverLine = true; break; }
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
      const margin = f.visualRadius + 2;
      const dropClamped = Math.max(margin, Math.min(CFG.fieldW - margin, dropX));
      const px = scaleX(dropClamped);
      const py = scaleY(CFG.spawnY);
      drawFruit(px, py, 0, pending.idx, 0.92);
      // dünne Fall-Linie
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = C.accent;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.moveTo(px, py + scaleR(f.visualRadius));
      ctx.lineTo(px, H - 2);
      ctx.stroke();
      ctx.restore();
    }

    // Bodies
    for (const b of bodies) drawFruit(scaleX(b.x), scaleY(b.y), b.angle, b.idx, 1);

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

    // ── Über-der-Linie-Countdown ─────────────────────────────────────────
    // Wenn der Stapel die Danger-Linie überragt, läuft ein Timer (dangerDwellMs).
    // Er soll deutlich sichtbar sein: groß, rot, mittig, mit pulsierendem Shimmer.
    if (dangerSince && running) {
      const t = performance.now();
      const remaining = Math.max(0, CFG.dangerDwellMs - (t - dangerSince));
      const seconds = (remaining / 1000).toFixed(1);
      const pulse = 0.65 + 0.35 * Math.abs(Math.sin(t / 140));   // 0.30..1.00
      const cx = W / 2, cy = H / 2;
      const fontPx = Math.min(W, H) * 0.32;
      ctx.save();
      ctx.font = `900 ${fontPx}px 'Syne', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Glow / Shimmer
      ctx.shadowColor = '#ff3050';
      ctx.shadowBlur = 36 * pulse;
      ctx.fillStyle = `rgba(255, 60, 90, ${0.45 + 0.45 * pulse})`;
      ctx.fillText(seconds, cx, cy);
      // Klarer Konturen-Pass ohne Schatten für Lesbarkeit
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(2, fontPx * 0.04);
      ctx.strokeStyle = `rgba(255, 240, 240, ${0.55 * pulse})`;
      ctx.strokeText(seconds, cx, cy);
      ctx.restore();
    }
  }

  function draw67Mark(target, x, y, radius, alpha = 1) {
    if (!cosmetic67Enabled) return;
    target.save();
    target.globalAlpha = alpha;
    target.textAlign = 'center';
    target.textBaseline = 'middle';
    target.font = `800 ${Math.max(7, radius * 0.62)}px 'Syne', sans-serif`;
    target.lineWidth = Math.max(1.5, radius * 0.1);
    target.strokeStyle = 'rgba(20,16,28,.72)';
    target.fillStyle = '#fffaf0';
    target.strokeText('67', x, y + radius * 0.08);
    target.fillText('67', x, y + radius * 0.08);
    target.restore();
  }

  // Körperkontur: konstante Breite in CSS-px (× pixelRatio), unabhängig von
  // der Fruchtgröße. Liegt komplett innerhalb des Hitbox-Kreises.
  const OUTLINE_CSS_PX = 2.4;
  const OUTLINE_INK = '#150f2b';
  function drawBodyOutline(target, x, y, radius, alpha = 1) {
    const w = OUTLINE_CSS_PX * pixelRatio;
    if (radius <= w) return;
    target.save();
    target.globalAlpha = alpha;
    target.lineWidth = w;
    target.strokeStyle = OUTLINE_INK;
    target.beginPath();
    target.arc(x, y, radius - w / 2 + 0.25 * pixelRatio, 0, Math.PI * 2);
    target.stroke();
    target.restore();
  }

  function drawFruit(cx, cy, angle, idx, alpha) {
    const f  = FRUITS[idx];
    const img = FRUIT_IMG[idx];
    const visR = scaleR(f.visualRadius);
    if (!img) {
      // Fallback solange SVG noch lädt: einfacher Kreis
      ctx.save();
      ctx.globalAlpha = alpha * 0.6;
      ctx.fillStyle = '#888';
      ctx.beginPath();
      ctx.arc(cx, cy, visR, 0, Math.PI * 2);
      ctx.fill();
      draw67Mark(ctx, cx, cy, visR, alpha);
      ctx.restore();
      return;
    }
    // drawSize: damit der SICHTBARE Frucht-Körper im SVG genau visualRadius
    // × 2 Pixel groß ist (Body-R = visualR → SVG-Skalierung = visualR/bodyR).
    // offsetY: Body-Center im SVG ist nicht in der ViewBox-Mitte (Stiel
    // braucht Platz oben). Wir schieben das SVG NACH OBEN, damit der
    // Body-Mittelpunkt am Physik-Center sitzt.
    const vr = scaleR(f.visualRadius);
    const drawSize = vr * f._renderScale;       // ganzes SVG in Spielfeld-px
    const offsetY  = vr * f._renderOffsetY;     // negativ = nach oben
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    // Innerhalb der Rotation: Body-Center ist (0,0); SVG-Center liegt um
    // offsetY DARUNTER (im rotierten Frame zeigt "unten" relativ). Wir
    // zeichnen das Bild zentriert um (0, +offsetY) (positiv = body-cy
    // > vbox-mitte → SVG nach unten verschoben in rotated frame).
    // Korrektes Vorzeichen: bodyCy > vbox/2 bedeutet Body sitzt UNTERHALB
    // der ViewBox-Mitte. Wir wollen Body am Origin (0,0). Also muss das
    // SVG nach OBEN gezogen werden: drawY = -drawSize/2 - offsetY.
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, -drawSize/2, -drawSize/2 - offsetY, drawSize, drawSize);
    ctx.globalAlpha = 1;
    drawBodyOutline(ctx, 0, 0, vr, alpha);
    draw67Mark(ctx, 0, 0, vr, alpha);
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

    // 10 kleine Früchte im Kreis – SVG-Bilder; Fallback = einfacher Kreis
    const n = FRUITS.length;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(ang) * R;
      const py = cy + Math.sin(ang) * R;
      const f  = FRUITS[i];
      const im = FRUIT_IMG[i];
      if (im) {
        // Wheel-Slot: Körper-Radius = sz. Gleiche Mathematik wie Stage-Render.
        const ds = sz * f._renderScale;
        const oy = sz * f._renderOffsetY;
        ctxW.drawImage(im, px - ds/2, py - ds/2 - oy, ds, ds);
        drawBodyOutline(ctxW, px, py, sz, 1);
        draw67Mark(ctxW, px, py, sz, 1);
      } else {
        ctxW.fillStyle = 'rgba(255,255,255,0.18)';
        ctxW.beginPath();
        ctxW.arc(px, py, sz, 0, Math.PI * 2);
        ctxW.fill();
      }
    }

    // Mitte: nächste Frucht groß
    if (nextIdx != null) {
      const f  = FRUITS[nextIdx];
      const im = FRUIT_IMG[nextIdx];
      const bigSz = Math.min(W, H) * 0.20;
      if (im) {
        const ds = bigSz * f._renderScale;
        const oy = bigSz * f._renderOffsetY;
        ctxW.drawImage(im, cx - ds/2, cy - ds/2 - oy, ds, ds);
        drawBodyOutline(ctxW, cx, cy, bigSz, 1);
        draw67Mark(ctxW, cx, cy, bigSz, 1);
      } else {
        ctxW.fillStyle = 'rgba(255,255,255,0.32)';
        ctxW.beginPath();
        ctxW.arc(cx, cy, bigSz, 0, Math.PI * 2);
        ctxW.fill();
      }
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

  // ── Touch/Mouse: Hold-to-Drag, Release-to-Drop ────────────────────────
  // Desktop:  Maus über Stage = Pending folgt, Click droppt.
  // Mobile:   Finger drücken & halten = Pending folgt dem Finger,
  //           Loslassen droppt. Wischen ohne Loslassen droppt NICHT.
  // pointercancel (z.B. Browser interrupts) droppt NICHT, damit man
  // nicht unfair seine Frucht "verliert".
  canvas.addEventListener('pointerdown', (e) => {
    if (!running) return;
    e.preventDefault();
    pointerDown = true;
    dropX = pointerToFieldX(e);
    try { canvas.setPointerCapture(e.pointerId); } catch(_){}
  });
  canvas.addEventListener('pointermove', (e) => {
    // Auch ohne Druck (Desktop-Hover) Pending bewegen
    dropX = pointerToFieldX(e);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!pointerDown) return;
    pointerDown = false;
    // Beim Loslassen IMMER droppen – auf Desktop und Mobile gleich.
    // Cooldown verhindert Spam (siehe CFG.drop.cooldownMs = 1000).
    dropPending();
  });
  canvas.addEventListener('pointercancel', () => {
    // Z.B. wenn iOS-Safari den Pointer wegnimmt (Notification, App-Switch).
    // Pending behalten, NICHT droppen.
    pointerDown = false;
  });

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

  function set67Enabled(enabled) {
    cosmetic67Enabled = enabled === true;
    draw();
    drawWheel();
  }

  function is67Enabled() {
    return cosmetic67Enabled;
  }

  // ── Init ────────────────────────────────────────────────────────────────
  function init() {
    hudBest.textContent = best.toLocaleString('de-DE');
    fitCanvas();
    sizeWheelCanvas();
    window.addEventListener('resize', () => { fitCanvas(); sizeWheelCanvas(); drawWheel(); });
    // SVGs vorladen, dann spawnen + Loop starten. Render-Loop läuft sowieso
    // ab Start (zeigt Fallback-Kreise bis Bilder fertig sind).
    loadSvgImages(() => { drawWheel(); });
    spawnPending();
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

  return { restart, onThemeChange, set67Enabled, is67Enabled, _bodies: () => bodies, _cfg: CFG, _fruits: FRUITS };
})();
