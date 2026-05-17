/**
 * Suika – Merge-Physics Spiel.
 *
 * Eigene minimale 2D-Physik:
 *   - Kreise mit Gravitation
 *   - Position-Verlet-Schritte mit klemmender Wand-/Floor-Collision
 *   - Pairweise Circle-Circle-Korrektur (Separation + leichte Restitution)
 *   - Merge-Pass nach Collision: zwei gleich indizierte Früchte verschmelzen
 *     verzögert (mergeDelayMs) zur nächstgrößeren
 *
 * Steuerung:
 *   - Pointer (Maus/Touch) bewegt die "Drop-Position" oben
 *   - Loslassen (Click/Touch-end) wirft die aktuelle Frucht ab
 *   - Erst nach einem kurzen Cooldown ist die nächste Frucht verfügbar
 *
 * Theme: liest CSS-Variablen aus :root – passt sich Light/Dark automatisch
 * an, neu zeichnen wird via onThemeChange ausgelöst.
 *
 * Performance: requestAnimationFrame Loop mit festen Physik-Schritten
 * (60 Hz Sub-Steps). Funktioniert flüssig auf Handy ab Mittelklasse.
 */

window.SuikaGame = (function(){
  'use strict';

  // ── Konfiguration (zentral, leicht zu tunen) ────────────────────────────
  const CFG = {
    // Logische (virtuelle) Spielfeld-Maße. Canvas wird per CSS skaliert.
    fieldW: 500,
    fieldH: 700,
    wallThickness: 0,         // visuell durch Container, logisch 0
    floorY:  700,
    spawnY:  60,              // Y-Position, an der neue Früchte hängen
    dangerLineY: 90,          // Linie über der ein Stapel "Game-Over zählt"
    dangerDwellMs: 1100,      // wie lange muss eine Frucht über der Linie liegen?

    physics: {
      gravity: 0.42,          // px / Step² (moderate Gravitation, weicheres Fallen)
      airDamp: 0.998,
      restitution: 0.05,
      friction: 0.92,         // tangential bei Wand-Kollision
      iterations: 5,          // Pair-Collision-Iterationen pro Frame
      substeps: 2,            // Physik-Substeps pro Frame (Stabilität)
      sleepVel: 0.012,
      sleepFrames: 24,
      mergeDelayMs: 110,
    },

    drop: {
      cooldownMs: 380,        // Zeit zwischen zwei Drops (etwas Atem)
      maxSpawnIndex: 4,       // welche Früchte können neu spawnen? (0..4)
    },
  };

  // Frucht-Definitionen – Index = "Reife-Stufe". Beim Merge erhöht sich
  // der Index um 1. Stufe 0 ist die kleinste, MAX die größte.
  const FRUITS = [
    { emoji: '🫐', radius: 16, color: '#4f6bdd', name: 'Blueberry',  scoreMerge: 2  },
    { emoji: '🍓', radius: 22, color: '#e34c5b', name: 'Erdbeere',   scoreMerge: 4  },
    { emoji: '🍇', radius: 30, color: '#7c43c7', name: 'Traube',     scoreMerge: 8  },
    { emoji: '🍊', radius: 38, color: '#f08a2c', name: 'Orange',     scoreMerge: 16 },
    { emoji: '🍎', radius: 46, color: '#d62a3a', name: 'Apfel',      scoreMerge: 32 },
    { emoji: '🍐', radius: 54, color: '#9bcf3d', name: 'Birne',      scoreMerge: 64 },
    { emoji: '🍑', radius: 64, color: '#ff8c7a', name: 'Pfirsich',   scoreMerge: 128 },
    { emoji: '🍍', radius: 76, color: '#e7c64a', name: 'Ananas',     scoreMerge: 256 },
    { emoji: '🥥', radius: 90, color: '#9a6e3f', name: 'Kokos',      scoreMerge: 512 },
    { emoji: '🍈', radius: 108,color: '#cfe06a', name: 'Honigmelone',scoreMerge: 1024 },
    { emoji: '🍉', radius: 128,color: '#3aaf5b', name: 'Wassermelone',scoreMerge: 2048 },
  ];
  const MAX_FRUIT = FRUITS.length - 1;

  // ── DOM ─────────────────────────────────────────────────────────────────
  const canvas = document.getElementById('stage');
  const ctx    = canvas.getContext('2d');
  const hudScore = document.getElementById('hudScore');
  const hudBest  = document.getElementById('hudBest');
  const nextEl   = document.getElementById('nextFruit');

  // ── State ───────────────────────────────────────────────────────────────
  let bodies = [];          // {x,y,vx,vy,r,idx,id,sleepC,mergedFlag,createdAt}
  let nextBodyId = 1;
  let dropX = CFG.fieldW * 0.5;
  let pending = null;       // die hängende Frucht ganz oben {idx}
  let nextIdx = null;       // Vorschau "Next"
  let lastDropAt = 0;
  let score = 0;
  let best = readBest();
  let running = true;       // false = Game Over
  let dangerSince = 0;      // Zeitstempel ab dem ein Body kontinuierlich über Linie liegt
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

  function scaleToCanvas(x) {
    return x * (canvas.width / CFG.fieldW);
  }
  function unscaleFromCanvas(px) {
    return px * (CFG.fieldW / canvas.width);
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

  // ── Spawn / Drop ────────────────────────────────────────────────────────
  function pickSpawnIdx() {
    // Frühe Früchte wahrscheinlicher, max ist CFG.drop.maxSpawnIndex
    const r = Math.random();
    if (r < 0.45) return 0;
    if (r < 0.78) return 1;
    if (r < 0.92) return 2;
    if (r < 0.98) return 3;
    return Math.min(CFG.drop.maxSpawnIndex, 4);
  }
  function spawnPending() {
    if (pending) return;
    pending = { idx: nextIdx == null ? pickSpawnIdx() : nextIdx };
    nextIdx = pickSpawnIdx();
    nextEl.textContent = FRUITS[nextIdx].emoji;
  }

  function dropPending() {
    if (!pending || !running) return;
    const now = performance.now();
    if (now - lastDropAt < CFG.drop.cooldownMs) return;
    const f = FRUITS[pending.idx];
    // Drop-X innerhalb Wand-Grenzen halten
    const x = Math.max(f.radius + 2, Math.min(CFG.fieldW - f.radius - 2, dropX));
    bodies.push({
      id: nextBodyId++,
      idx: pending.idx,
      x, y: CFG.spawnY,
      vx: 0, vy: 0,
      r: f.radius,
      sleepC: 0,
      createdAt: now,
      mergeCooldownUntil: 0,
    });
    pending = null;
    lastDropAt = now;
    // Nach kurzem Atemschnauf das nächste Pending zeigen
    setTimeout(() => { if (running) spawnPending(); }, 120);
  }

  // ── Physik ──────────────────────────────────────────────────────────────
  function physicsStep(dt) {
    const P = CFG.physics;
    // Integrate
    for (const b of bodies) {
      b.vy += P.gravity * dt;
      b.vx *= P.airDamp;
      b.vy *= P.airDamp;
      b.x  += b.vx * dt;
      b.y  += b.vy * dt;

      // Wand-Kollision (links/rechts)
      if (b.x - b.r < 0) {
        b.x = b.r;
        b.vx = -b.vx * P.restitution;
        b.vy *= P.friction;
      } else if (b.x + b.r > CFG.fieldW) {
        b.x = CFG.fieldW - b.r;
        b.vx = -b.vx * P.restitution;
        b.vy *= P.friction;
      }
      // Boden
      if (b.y + b.r > CFG.floorY) {
        b.y = CFG.floorY - b.r;
        b.vy = -b.vy * P.restitution;
        b.vx *= P.friction;
      }
      // Sleeping-Heuristik
      if (Math.hypot(b.vx, b.vy) < P.sleepVel) b.sleepC++;
      else b.sleepC = 0;
    }

    // Pair-Collisions + Merge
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

          // Positions-Korrektur (gleichmäßig auf beide)
          a.x -= nx * overlap * 0.5;
          a.y -= ny * overlap * 0.5;
          c.x += nx * overlap * 0.5;
          c.y += ny * overlap * 0.5;

          // Geschwindigkeits-Korrektur entlang der Normalen
          const vRelN = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (vRelN < 0) {
            const e = P.restitution;
            const jImp = -(1 + e) * vRelN * 0.5;
            const ix = jImp * nx, iy = jImp * ny;
            a.vx -= ix; a.vy -= iy;
            c.vx += ix; c.vy += iy;
          }

          // Merge wenn gleicher Index UND beide nicht schon im Merge-Cooldown
          if (a.idx === c.idx && a.idx < MAX_FRUIT) {
            const now = performance.now();
            if (now >= a.mergeCooldownUntil && now >= c.mergeCooldownUntil) {
              // Markiere für Merge nach diesem Pass (mid-iteration splice ist riskant)
              if (!a.mergedFlag && !c.mergedFlag) {
                a.mergedFlag = c.id;
                c.mergedFlag = a.id;
              }
            }
          }
        }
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
        // Neue Frucht entsteht am Mittelpunkt mit gemittelter Geschwindigkeit
        const newIdx = Math.min(MAX_FRUIT, b.idx + 1);
        const f = FRUITS[newIdx];
        const nx = (b.x + partner.x) * 0.5;
        const ny = (b.y + partner.y) * 0.5;
        const nvx = (b.vx + partner.vx) * 0.5;
        const nvy = (b.vy + partner.vy) * 0.5 - 1.5; // leichter Pop nach oben
        const now = performance.now();
        survivors.push({
          id: nextBodyId++,
          idx: newIdx,
          x: nx, y: ny,
          vx: nvx, vy: nvy,
          r: f.radius,
          sleepC: 0,
          createdAt: now,
          mergeCooldownUntil: now + CFG.physics.mergeDelayMs,
        });
        addScore(f.scoreMerge);
        emitPopFx(nx, ny, f.color);
        // Bonus für Wassermelone
        if (newIdx === MAX_FRUIT) addScore(1000);
      }
      // Bodies entfernen + Survivors einfügen
      bodies = bodies.filter(b => !toRemove.has(b.id)).concat(survivors);
    }

    // Mergedflag zurücksetzen falls etwas übrig blieb
    for (const b of bodies) if (b.mergedFlag) b.mergedFlag = 0;

    // Game-Over-Check: Body, der über Danger-Linie liegt UND praktisch schläft
    const now = performance.now();
    let anyOverLine = false;
    for (const b of bodies) {
      if (now - b.createdAt < 700) continue; // Spawn-Karenz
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
  const fx = []; // {x,y,r,color,age,life}
  function emitPopFx(x, y, color) {
    for (let i = 0; i < 8; i++) {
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

  // ── Render ──────────────────────────────────────────────────────────────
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

  function draw() {
    fitCanvas();
    const W = canvas.width, H = canvas.height;
    const C = readThemeColors();

    // Hintergrund (im Container ist schon var(--surface)); leichter Gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, C.surface);
    bgGrad.addColorStop(1, C.surface2);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Innenrahmen mit Rundung simulieren (border-radius des Canvas-Wrappers reicht visuell)
    // Subtile Grid-Linien
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= 5; gx++) {
      const x = (gx / 5) * W;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }

    // Danger-Linie
    const dy = scaleY(CFG.dangerLineY);
    ctx.beginPath();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = C.accent2;
    ctx.lineWidth = 1.5;
    ctx.moveTo(0, dy); ctx.lineTo(W, dy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pending-Frucht hängend
    if (pending && running) {
      const f = FRUITS[pending.idx];
      const px = scaleX(Math.max(f.radius + 2, Math.min(CFG.fieldW - f.radius - 2, dropX)));
      const py = scaleY(CFG.spawnY);
      drawFruit(px, py, f, 0.85);
      // Fall-Linie
      ctx.beginPath();
      ctx.strokeStyle = C.accent;
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.moveTo(px, py + f.radius * (W / CFG.fieldW));
      ctx.lineTo(px, H - 4);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Bodies
    for (const b of bodies) drawFruit(scaleX(b.x), scaleY(b.y), FRUITS[b.idx], 1);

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

  function scaleX(x) { return x * (canvas.width  / CFG.fieldW); }
  function scaleY(y) { return y * (canvas.height / CFG.fieldH); }
  function scaleR(r) { return r * (canvas.width  / CFG.fieldW); }

  function drawFruit(cx, cy, f, alpha) {
    const r = scaleR(f.radius);
    // Schatten
    ctx.beginPath();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.arc(cx + r * 0.08, cy + r * 0.18, r, 0, Math.PI * 2);
    ctx.fill();
    // Frucht-Kugel
    const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    grad.addColorStop(0, mix(f.color, '#ffffff', 0.45));
    grad.addColorStop(0.55, f.color);
    grad.addColorStop(1, mix(f.color, '#000000', 0.30));
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.fillStyle = grad;
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    // Glanzpunkt
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.arc(cx - r * 0.35, cy - r * 0.4, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    // Emoji-Sticker drauf (für Wiedererkennbarkeit)
    ctx.font = (Math.round(r * 1.1)) + 'px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.globalAlpha = alpha * 0.95;
    ctx.fillText(f.emoji, cx, cy);
    ctx.globalAlpha = 1;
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

  // ── Main loop ───────────────────────────────────────────────────────────
  function loop() {
    const now = performance.now();
    let dt = (now - lastFrameMs) / (1000 / 60);  // Schritte á 1/60 s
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
      // Auch ohne Druck (Maus auf Desktop): hover bewegt die Pending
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
    // Touch-Geräte: kurzer Tipp = Drop. Längeres Wischen = nur Positionieren.
    // Desktop-Maus: jeder Click endet mit Drop.
    const isTouchLike = (e.pointerType === 'touch') || ('ontouchstart' in window);
    if (!isTouchLike || pointerMovedDist < 18) dropPending();
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);

  // Desktop-Tastatur: Pfeile links/rechts + Space zum Drop
  window.addEventListener('keydown', (e) => {
    if (!running) return;
    if (e.code === 'ArrowLeft')  { dropX -= 28; e.preventDefault(); }
    else if (e.code === 'ArrowRight') { dropX += 28; e.preventDefault(); }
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
    // Nichts spezielles: draw liest CSS-Variablen pro Frame.
    // Hier nur einmal forcen, falls Spiel gerade pausiert.
    if (!running) draw();
  }

  // ── Init ────────────────────────────────────────────────────────────────
  function init() {
    hudBest.textContent = best.toLocaleString('de-DE');
    spawnPending();
    nextEl.textContent = FRUITS[nextIdx || 0].emoji;
    fitCanvas();
    window.addEventListener('resize', fitCanvas);
    requestAnimationFrame(loop);
  }

  init();

  return { restart, onThemeChange, _bodies: () => bodies, _cfg: CFG, _fruits: FRUITS };
})();
