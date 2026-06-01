/**
 * game.js – UI, Rendering und Eingabe für Mauerlauf (Quoridor).
 *
 * Wand-Platzierung (Touch & Maus identisch):
 *   - Eigenes Werkzeug „Bewegen" vs. „Wand" → kein versehentliches Setzen.
 *   - Beim Aktivieren des Wand-Werkzeugs erscheint eine Vorschau-Wand sowie
 *     die Steuerleiste [⟳ Drehen] [Zurück] [Wand setzen ✓].
 *   - Tippen/Ziehen auf dem Brett VERSCHIEBT nur die Vorschau (snappt zum
 *     nächsten Kreuzungspunkt). Es wird NIE durch Tippen platziert.
 *   - Der Drehen-Knopf schaltet zwischen horizontal/vertikal.
 *   - Erst der Bestätigen-Knopf platziert die Wand.
 *   - Wände werden in der Farbe des Spielers gezeichnet, der sie gesetzt hat.
 *   - Es gibt KEIN Wand-Limit.
 */
(function () {
  'use strict';

  const E = window.QuoridorEngine;
  const Bot = window.QuoridorBot;
  const $ = id => document.getElementById(id);

  // ── DOM ────────────────────────────────────────────────────────────────
  const dom = {
    menu: $('menu'), game: $('game'),
    modeSeg: $('modeSeg'), diffSeg: $('diffSeg'), botRow: $('botRow'),
    startBtn: $('startBtn'),
    canvas: $('board'),
    pill0: $('pill0'), pill1: $('pill1'),
    name0: $('name0'), name1: $('name1'),
    hint: $('hint'),
    toolMove: $('toolMove'), toolWall: $('toolWall'),
    wallbar: $('wallbar'), rotateWall: $('rotateWall'), confirmWall: $('confirmWall'), cancelWall: $('cancelWall'),
    winOverlay: $('winOverlay'), winEmoji: $('winEmoji'), winTitle: $('winTitle'), winText: $('winText'),
    rematchBtn: $('rematchBtn'), toMenuBtn: $('toMenuBtn'),
  };
  const ctx = dom.canvas.getContext('2d');

  // ── Einstellungen / Spielzustand ─────────────────────────────────────────
  const cfg = { mode: 'local', diff: 'normal' };
  let g = null;
  let tool = 'move';                 // 'move' | 'wall'
  let preview = null;                // { orient, r, c, valid, reason } | null
  let previewOrient = 'h';           // aktuelle Wand-Ausrichtung (per Drehen-Knopf)
  let legalSet = new Set();          // legale Zielfelder des aktuellen Spielers
  let dpr = 1, px = 0, geom = null;  // Render-Geometrie
  let animPawn = null;               // sanfte Figur-Bewegung
  let busy = false;                  // Bot rechnet / Animation läuft

  const REASON_TEXT = {
    outside: 'Wand liegt außerhalb des Feldes.',
    occupied: 'Hier liegt schon eine Wand.',
    overlap: 'Wand würde sich mit einer anderen überschneiden.',
    cross: 'Wand würde eine andere kreuzen.',
    traps: 'Das würde den Weg komplett versperren.',
  };

  // ════════════════════════════════════════════════════════════════════════
  //  GEOMETRIE
  // ════════════════════════════════════════════════════════════════════════
  function computeGeom() {
    const N = g.N;
    const rect = dom.canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    px = rect.width;
    dom.canvas.width = Math.round(rect.width * dpr);
    dom.canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = px * 0.012;
    const inner = px - pad * 2;
    // Felder + Wandspalten: N Felder, (N-1) Wand-Lücken. Wand-Lücke ~ 22% Feldgröße.
    const gap = inner / (N + (N - 1) * 0.22);
    const cell = gap;
    const wgap = gap * 0.22;
    geom = { N, pad, cell, wgap, origin: pad };
  }
  // Pixel-Position der linken oberen Ecke von Feld (r,c)
  function cellXY(r, c) {
    const step = geom.cell + geom.wgap;
    return { x: geom.origin + c * step, y: geom.origin + r * step };
  }
  function cellCenter(r, c) {
    const p = cellXY(r, c);
    return { x: p.x + geom.cell / 2, y: p.y + geom.cell / 2 };
  }

  // ════════════════════════════════════════════════════════════════════════
  //  RENDERING
  // ════════════════════════════════════════════════════════════════════════
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function draw() {
    if (!geom) computeGeom();
    const N = g.N, step = geom.cell + geom.wgap;
    ctx.clearRect(0, 0, px, px);

    const colCell = cssVar('--cell');
    const colEdge = cssVar('--cell-edge');
    const colP0 = cssVar('--p0'), colP1 = cssVar('--p1');
    const colWall = cssVar('--wall');
    const colOk = cssVar('--wall-ok'), colBad = cssVar('--wall-bad');
    const colGoal0 = cssVar('--goal0'), colGoal1 = cssVar('--goal1');

    // Zielzonen dezent einfärben (oberste & unterste Reihe).
    for (let c = 0; c < N; c++) {
      const top = cellXY(0, c), bot = cellXY(N - 1, c);
      ctx.fillStyle = colGoal1; roundRect(top.x, top.y, geom.cell, geom.cell, geom.cell * 0.18); ctx.fill();
      ctx.fillStyle = colGoal0; roundRect(bot.x, bot.y, geom.cell, geom.cell, geom.cell * 0.18); ctx.fill();
    }
    // Felder
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if ((r === 0 || r === N - 1)) continue; // Zielzonen schon gefüllt
        const p = cellXY(r, c);
        ctx.fillStyle = colCell;
        roundRect(p.x, p.y, geom.cell, geom.cell, geom.cell * 0.18); ctx.fill();
        ctx.strokeStyle = colEdge; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    // Innenfelder der Zielzonen kontur
    for (let c = 0; c < N; c++) {
      [0, N - 1].forEach(r => {
        const p = cellXY(r, c);
        ctx.strokeStyle = colEdge; ctx.lineWidth = 1;
        roundRect(p.x, p.y, geom.cell, geom.cell, geom.cell * 0.18); ctx.stroke();
      });
    }

    // Legale Zielfelder hervorheben (nur im Bewegen-Modus & wenn Mensch dran)
    if (tool === 'move' && isHumanTurn() && !busy) {
      legalSet.forEach(kk => {
        const [r, c] = kk.split(',').map(Number);
        const ctr = cellCenter(r, c);
        const col = g.turn === 0 ? colP0 : colP1;
        ctx.fillStyle = withAlpha(col, 0.22);
        ctx.beginPath(); ctx.arc(ctr.x, ctr.y, geom.cell * 0.30, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = withAlpha(col, 0.7); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(ctr.x, ctr.y, geom.cell * 0.30, 0, Math.PI * 2); ctx.stroke();
      });
    }

    // Gesetzte Wände – in der Farbe des Spielers, der sie gesetzt hat.
    // (Map: forEach liefert (owner, "r,c").)
    g.hWalls.forEach((owner, kk) => {
      const [r, c] = kk.split(',').map(Number);
      drawWall('h', r, c, owner === 0 ? colP0 : colP1, 1);
    });
    g.vWalls.forEach((owner, kk) => {
      const [r, c] = kk.split(',').map(Number);
      drawWall('v', r, c, owner === 0 ? colP0 : colP1, 1);
    });

    // Wand-Vorschau – leuchtet grün (gültig) bzw. rot (ungültig). Bei gültiger
    // Vorschau zusätzlich ein Kern in der Spielerfarbe, damit klar ist, wem sie
    // gehören wird.
    if (preview) {
      const glow = preview.valid ? colOk : colBad;
      drawWall(preview.orient, preview.r, preview.c, glow, preview.valid ? 0.9 : 0.7, true);
      if (preview.valid) {
        const own = g.turn === 0 ? colP0 : colP1;
        drawWall(preview.orient, preview.r, preview.c, own, 0.55, false, 0.5);
      }
    }

    // Figuren
    drawPawn(0, colP0);
    drawPawn(1, colP1);
  }

  function drawWall(orient, r, c, color, alpha, glow, shrink) {
    const t = geom.wgap * (shrink || 1); // Dicke (optional dünner)
    const full = geom.wgap;
    let x, y, w, h;
    if (orient === 'h') {
      // unter Feld (r,c) und (r,c+1), in der Wandlücke unter Zeile r
      const p = cellXY(r, c);
      x = p.x;
      y = p.y + geom.cell + (full - t) / 2;
      w = geom.cell * 2 + geom.wgap;
      h = t;
    } else {
      const p = cellXY(r, c);
      x = p.x + geom.cell + (full - t) / 2;
      y = p.y;
      w = t;
      h = geom.cell * 2 + geom.wgap;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    if (glow) {
      ctx.shadowColor = color; ctx.shadowBlur = 12;
    }
    roundRect(x, y, w, h, t * 0.5); ctx.fill();
    ctx.restore();
  }

  function drawPawn(idx, color) {
    const p = g.players[idx];
    let cx, cy;
    if (animPawn && animPawn.idx === idx) {
      cx = animPawn.x; cy = animPawn.y;
    } else {
      const ctr = cellCenter(p.r, p.c); cx = ctr.x; cy = ctr.y;
    }
    const rad = geom.cell * 0.34;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = geom.cell * 0.12; ctx.shadowOffsetY = geom.cell * 0.05;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // Ring beim aktiven Spieler
    if (g.turn === idx && g.winner === null) {
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(2, geom.cell * 0.05);
      ctx.beginPath(); ctx.arc(cx, cy, rad + geom.cell * 0.08, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function withAlpha(col, a) {
    // col ist hex (#rrggbb) oder rgb – wir machen rgba daraus.
    const c = col.replace('#', '');
    if (c.length === 6) {
      const n = parseInt(c, 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
    return col;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  EINGABE
  // ════════════════════════════════════════════════════════════════════════
  function pointerPos(ev) {
    const rect = dom.canvas.getBoundingClientRect();
    const cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    const cy = (ev.touches ? ev.touches[0].clientY : ev.clientY) - rect.top;
    return { x: cx, y: cy };
  }

  // Pixel → nächstes Feld (r,c)
  function pixelToCell(x, y) {
    const step = geom.cell + geom.wgap;
    const c = Math.floor((x - geom.origin) / step);
    const r = Math.floor((y - geom.origin) / step);
    return { r: clamp(r, 0, geom.N - 1), c: clamp(c, 0, geom.N - 1) };
  }

  // Pixel → Wand-Anker (r,c). Snappt zum nächsten Kreuzungspunkt. Die
  // Orientierung wird NICHT aus dem Pixel abgeleitet, sondern über den
  // Drehen-Knopf gesteuert (previewOrient).
  function pixelToAnchor(x, y) {
    const N = geom.N, step = geom.cell + geom.wgap;
    const bc = clamp(Math.round((x - geom.origin - geom.cell - geom.wgap / 2) / step), 0, N - 2);
    const br = clamp(Math.round((y - geom.origin - geom.cell - geom.wgap / 2) / step), 0, N - 2);
    return { r: br, c: bc };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // Aktualisiert die Vorschau an Anker (r,c) mit der aktuellen previewOrient.
  function setPreviewAt(r, c) {
    const reason = E.wallReason(g, previewOrient, r, c);
    preview = { orient: previewOrient, r, c, valid: reason === null, reason };
    if (preview.valid) {
      setHint('Position passt – mit „Wand setzen ✓" bestätigen.', false);
    } else {
      setHint(REASON_TEXT[reason] || 'Hier nicht möglich.', true);
    }
    dom.confirmWall.disabled = !preview.valid;
    draw();
  }

  // Startvorschau in der Brettmitte (beim Aktivieren des Wand-Werkzeugs).
  function initWallPreview() {
    const mid = Math.floor((geom.N - 1) / 2);
    setPreviewAt(mid, mid);
  }

  function onPointerDown(ev) {
    if (g.winner !== null || busy || !isHumanTurn()) return;
    ev.preventDefault();
    const { x, y } = pointerPos(ev);

    if (tool === 'move') {
      const { r, c } = pixelToCell(x, y);
      if (legalSet.has(r + ',' + c)) doMove(r, c);
      else flashHint('Dieses Feld ist nicht erreichbar.');
      return;
    }

    // Wand-Modus: Tippen verschiebt die Vorschau (kein Setzen!). Tippt man
    // erneut auf DIESELBE Position, dreht sich die Wand (intuitiv & robust –
    // funktioniert auch, falls der Drehen-Knopf mal nicht getroffen wird).
    const a = pixelToAnchor(x, y);
    if (preview && preview.r === a.r && preview.c === a.c) {
      rotatePreview();
    } else {
      setPreviewAt(a.r, a.c);
    }
  }

  function onPointerMove(ev) {
    if (g.winner !== null || busy || !isHumanTurn() || tool !== 'wall') return;
    if (ev.buttons === 0 && !ev.touches) return; // nur bei gedrücktem Zeiger ziehen
    ev.preventDefault();
    const { x, y } = pointerPos(ev);
    const a = pixelToAnchor(x, y);
    setPreviewAt(a.r, a.c);
  }

  // Wand drehen (h ↔ v) – behält die Position bei.
  function rotatePreview() {
    if (tool !== 'wall' || !preview) return;
    previewOrient = previewOrient === 'h' ? 'v' : 'h';
    setPreviewAt(preview.r, preview.c);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  AKTIONEN
  // ════════════════════════════════════════════════════════════════════════
  function doMove(r, c) {
    const idx = g.turn;
    const from = cellCenter(g.players[idx].r, g.players[idx].c);
    const ok = E.applyMove(g, r, c);
    if (!ok) return;
    const to = cellCenter(r, c);
    legalSet = new Set();   // während der Animation keine weiteren Treffer
    busy = true;
    animatePawn(idx, from, to, () => {
      busy = false;
      afterAction();
    });
  }

  function commitWall() {
    if (!preview || !preview.valid) return;
    const ok = E.applyWall(g, preview.orient, preview.r, preview.c);
    if (!ok) { flashHint('Diese Wand ist doch nicht gültig.'); return; }
    preview = null;
    dom.wallbar.classList.add('hide');
    setTool('move');
    afterAction();
  }

  function afterAction() {
    syncHud();
    if (g.winner !== null) { draw(); showWin(); return; }
    recomputeLegal();
    refreshToolAvail();
    draw();
    maybeBotTurn();
    updateHintForTurn();
  }

  // ── Bot ───────────────────────────────────────────────────────────────────
  function isHumanTurn() {
    if (cfg.mode === 'local') return true;
    return g.turn === 0; // im Bot-Modus ist Mensch immer P0 (unten)
  }
  function maybeBotTurn() {
    if (cfg.mode !== 'bot' || g.turn !== 1 || g.winner !== null) return;
    busy = true;
    setHint('🤖 Computer überlegt …', false);
    draw();
    setTimeout(() => {
      const a = Bot.chooseAction(g, { level: cfg.diff });
      if (a.type === 'move') {
        const from = cellCenter(g.players[1].r, g.players[1].c);
        E.applyMove(g, a.r, a.c);
        const to = cellCenter(a.r, a.c);
        animatePawn(1, from, to, () => { busy = false; postBot(); });
      } else {
        E.applyWall(g, a.orient, a.r, a.c);
        busy = false; postBot();
      }
    }, 380);
  }
  function postBot() {
    syncHud();
    if (g.winner !== null) { draw(); showWin(); return; }
    recomputeLegal();
    refreshToolAvail();
    draw();
    updateHintForTurn();
  }

  // ── Animation ──────────────────────────────────────────────────────────────
  function animatePawn(idx, from, to, done) {
    const dur = 180;
    const t0 = performance.now();
    function frame(now) {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      animPawn = { idx, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      draw();
      if (k < 1) requestAnimationFrame(frame);
      else { animPawn = null; draw(); done && done(); }
    }
    requestAnimationFrame(frame);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  HUD / HINWEISE
  // ════════════════════════════════════════════════════════════════════════
  function syncHud() {
    dom.pill0.classList.toggle('active', g.turn === 0 && g.winner === null);
    dom.pill1.classList.toggle('active', g.turn === 1 && g.winner === null);
  }
  function recomputeLegal() {
    legalSet = new Set();
    if (!isHumanTurn()) return;
    E.legalMoves(g, g.turn).forEach(m => legalSet.add(m.r + ',' + m.c));
  }
  function setHint(txt, bad) {
    dom.hint.innerHTML = txt;
    dom.hint.classList.toggle('bad', !!bad);
  }
  let flashTimer = 0;
  function flashHint(txt) {
    setHint(txt, true);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(updateHintForTurn, 1600);
  }
  function updateHintForTurn() {
    if (g.winner !== null) return;
    if (!isHumanTurn()) { setHint('🤖 Computer ist am Zug …', false); return; }
    const who = g.turn === 0 ? 'Türkis' : 'Rot';
    if (tool === 'move') setHint(`<b>${who}</b> – tippe ein leuchtendes Feld zum Ziehen.`, false);
    else setHint(`<b>${who}</b> – Wand tippen zum Verschieben, nochmal tippen oder ⟳ zum Drehen.`, false);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  WERKZEUG-WECHSEL
  // ════════════════════════════════════════════════════════════════════════
  function setTool(t) {
    tool = t;
    dom.toolMove.classList.toggle('on', t === 'move');
    dom.toolWall.classList.toggle('on', t === 'wall');
    preview = null;
    if (t === 'wall') {
      dom.wallbar.classList.remove('hide');
      recomputeLegal();
      initWallPreview();   // zeigt sofort eine Vorschau in der Mitte
    } else {
      dom.wallbar.classList.add('hide');
      recomputeLegal();
      draw();
    }
    updateHintForTurn();
  }
  function refreshToolAvail() {
    dom.toolWall.disabled = !isHumanTurn();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  SPIEL-START / ENDE
  // ════════════════════════════════════════════════════════════════════════
  function startGame() {
    g = E.createGame();
    tool = 'move'; preview = null; previewOrient = 'h'; busy = false; animPawn = null;
    dom.name0.textContent = 'Türkis';
    dom.name1.textContent = cfg.mode === 'bot' ? 'Computer' : 'Rot';
    dom.menu.style.display = 'none';
    dom.game.classList.add('on');
    dom.wallbar.classList.add('hide');
    setTool('move');
    requestAnimationFrame(() => { computeGeom(); recomputeLegal(); syncHud(); refreshToolAvail(); draw(); updateHintForTurn(); });
  }
  function backToMenu() {
    dom.game.classList.remove('on');
    dom.menu.style.display = '';
    hide(dom.winOverlay);
  }
  function showWin() {
    const w = g.winner;
    const human = cfg.mode === 'bot';
    const isP0 = w === 0;
    dom.winEmoji.textContent = (human && !isP0) ? '🤖' : '🏆';
    if (human) {
      dom.winTitle.textContent = isP0 ? 'Du gewinnst!' : 'Computer gewinnt';
      dom.winText.textContent = isP0
        ? 'Du hast die obere Seite zuerst erreicht.'
        : 'Der Computer war schneller auf der anderen Seite.';
    } else {
      const who = isP0 ? 'Türkis' : 'Rot';
      dom.winTitle.textContent = `${who} gewinnt!`;
      dom.winText.textContent = `${who} hat die gegenüberliegende Seite zuerst erreicht.`;
    }
    show(dom.winOverlay);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  THEME (wie im restlichen Hub)
  // ════════════════════════════════════════════════════════════════════════
  const FAMILIES = ['neutral', 'pastel', 'mint', 'peach', 'sky'];
  const MATRIX = {
    'neutral:dark': 'dark', 'neutral:light': 'light',
    'pastel:light': 'pastel', 'pastel:dark': 'pastel-dark',
    'mint:light': 'mint', 'mint:dark': 'mint-dark',
    'peach:light': 'peach', 'peach:dark': 'peach-dark',
    'sky:light': 'sky', 'sky:dark': 'sky-dark',
  };
  let curMode = 'dark', curFamily = 'neutral';
  try { curMode = localStorage.getItem('spyMode') || 'dark'; curFamily = localStorage.getItem('spyFamily') || 'neutral'; } catch (_) {}
  if (!['light', 'dark'].includes(curMode)) curMode = 'dark';
  if (!FAMILIES.includes(curFamily)) curFamily = 'neutral';
  function applyTheme(mode, family) {
    const key = MATRIX[family + ':' + mode] || 'dark';
    document.documentElement.setAttribute('data-theme', key);
    try { localStorage.setItem('spyMode', mode); localStorage.setItem('spyFamily', family); localStorage.setItem('spyTheme', key); } catch (_) {}
    curMode = mode; curFamily = family;
    document.querySelectorAll('#modeToggle button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    document.querySelectorAll('#themeChips .chip').forEach(b => b.classList.toggle('active', b.dataset.family === family));
    if (g && dom.game.classList.contains('on')) draw();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  OVERLAY-HELFER
  // ════════════════════════════════════════════════════════════════════════
  function show(el) { el.classList.add('show'); }
  function hide(el) { el.classList.remove('show'); }

  // ════════════════════════════════════════════════════════════════════════
  //  EVENT-WIRING
  // ════════════════════════════════════════════════════════════════════════
  function wire() {
    // Modus / Schwierigkeit
    dom.modeSeg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      cfg.mode = b.dataset.mode;
      dom.modeSeg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      dom.botRow.style.display = cfg.mode === 'bot' ? '' : 'none';
    }));
    dom.diffSeg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      cfg.diff = b.dataset.diff;
      dom.diffSeg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    }));
    dom.botRow.style.display = 'none';

    dom.startBtn.addEventListener('click', startGame);
    dom.rematchBtn.addEventListener('click', () => { hide(dom.winOverlay); startGame(); });
    dom.toMenuBtn.addEventListener('click', backToMenu);

    // Werkzeuge
    dom.toolMove.addEventListener('click', () => setTool('move'));
    dom.toolWall.addEventListener('click', () => {
      if (dom.toolWall.disabled) return;
      setTool('wall');
    });
    // Drehen: auf pointerup reagieren (deckt Maus + Touch zuverlässig ab) und
    // Doppel-Auslösung verhindern.
    const onRotate = (ev) => { ev.preventDefault(); ev.stopPropagation(); rotatePreview(); };
    if (window.PointerEvent) {
      dom.rotateWall.addEventListener('pointerup', onRotate);
    } else {
      dom.rotateWall.addEventListener('click', onRotate);
      dom.rotateWall.addEventListener('touchend', onRotate);
    }
    dom.confirmWall.addEventListener('click', commitWall);
    dom.cancelWall.addEventListener('click', () => setTool('move'));

    // Canvas-Eingabe (Touch + Maus)
    dom.canvas.addEventListener('mousedown', onPointerDown);
    dom.canvas.addEventListener('mousemove', onPointerMove);
    dom.canvas.addEventListener('touchstart', onPointerDown, { passive: false });
    dom.canvas.addEventListener('touchmove', onPointerMove, { passive: false });

    // Overlays
    $('settingsBtn').addEventListener('click', () => show($('settingsOverlay')));
    $('settingsClose').addEventListener('click', () => hide($('settingsOverlay')));
    $('rulesBtn').addEventListener('click', () => show($('rulesOverlay')));
    $('rulesClose').addEventListener('click', () => hide($('rulesOverlay')));
    [$('settingsOverlay'), $('rulesOverlay'), dom.winOverlay].forEach(ov => {
      ov.addEventListener('click', e => { if (e.target === ov && ov !== dom.winOverlay) hide(ov); });
    });
    document.querySelectorAll('#modeToggle button').forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.mode, curFamily)));
    document.querySelectorAll('#themeChips .chip').forEach(b => b.addEventListener('click', () => applyTheme(curMode, b.dataset.family)));

    // Resize
    let rT = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rT);
      rT = setTimeout(() => { if (g && dom.game.classList.contains('on')) { geom = null; computeGeom(); draw(); } }, 120);
    });
  }

  // ── Init ────────────────────────────────────────────────────────────────
  applyTheme(curMode, curFamily);
  wire();
})();
