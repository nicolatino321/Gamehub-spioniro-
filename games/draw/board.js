/**
 * board.js – Zeichenfläche für „Zeichnen & Raten“ (window.DrawBoard).
 *
 *   const board = DrawBoard.create({ canvas, preview, wrap })
 *   board.renderFull(model)            komplette Zeichnung aus dem Op-Modell (DrawLogic) aufbauen
 *   board.renderOp(model, kind)        nur die zuletzt angewandte Op zeichnen ('seg' | 'fill' | 'clear')
 *   board.setPreview(segs)             Vorschau-Ebene (noch nicht bestätigte Segmente) neu zeichnen
 *   board.enableInput({ onStart, onMove, onEnd, onFill, tool }) / disableInput()
 *
 * Feste interne Auflösung (DrawLogic.W × DrawLogic.H) → alle Geräte zeichnen pixelgleich,
 * die Anzeige wird nur per CSS skaliert. Eingabe über Pointer Events (Maus, Finger, Stift),
 * zusammengefasste Events (getCoalescedEvents) für glatte Linien, Handballen-Schutz:
 * Solange ein Stift benutzt wird, werden Finger-Berührungen ignoriert.
 */
window.DrawBoard = (function () {
  'use strict';
  const L = window.DrawLogic;
  const W = L.W, H = L.H;

  // Ein Segment glatt zeichnen (Mittelpunkt-Quadratkurven). Identisch für Haupt- und Vorschauebene.
  function strokeSeg(ctx, pts, color, width) {
    if (!pts || pts.length < 2) return;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const n = pts.length / 2;
    if (n === 1) { ctx.beginPath(); ctx.arc(pts[0], pts[1], width / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    if (n === 2) ctx.lineTo(pts[2], pts[3]);
    else {
      for (let i = 1; i < n - 1; i++) {
        const x = pts[i * 2], y = pts[i * 2 + 1], nx = pts[i * 2 + 2], ny = pts[i * 2 + 3];
        ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      }
      ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
    }
    ctx.stroke();
  }

  // Fülleimer: Scanline-Füllung mit Toleranz (gleicht Kantenglättung aus)
  function hexRgb(c) { const n = parseInt(String(c).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function floodFill(ctx, x, y, color) {
    x = Math.max(0, Math.min(W - 1, x | 0)); y = Math.max(0, Math.min(H - 1, y | 0));
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const [fr, fg, fb] = hexRgb(color);
    const at = (x + y * W) * 4, tr = d[at], tg = d[at + 1], tb = d[at + 2];
    if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 6) return;
    const TOL = 96;
    const seen = new Uint8Array(W * H);
    const match = i => !seen[i] && Math.abs(d[i * 4] - tr) + Math.abs(d[i * 4 + 1] - tg) + Math.abs(d[i * 4 + 2] - tb) <= TOL;
    const stack = [x, y];
    while (stack.length) {
      const sy = stack.pop(), sx = stack.pop();
      let lx = sx; const row = sy * W;
      if (!match(row + lx)) continue;
      while (lx > 0 && match(row + lx - 1)) lx--;
      let rx = sx; while (rx < W - 1 && match(row + rx + 1)) rx++;
      for (let i = lx; i <= rx; i++) {
        const p = row + i; seen[p] = 1; d[p * 4] = fr; d[p * 4 + 1] = fg; d[p * 4 + 2] = fb; d[p * 4 + 3] = 255;
      }
      for (const ny of [sy - 1, sy + 1]) {
        if (ny < 0 || ny >= H) continue;
        let inRun = false;
        for (let i = lx; i <= rx; i++) {
          const ok = match(ny * W + i);
          if (ok && !inRun) { stack.push(i, ny); inRun = true; } else if (!ok) inRun = false;
        }
      }
    }
    // Rand der Füllung um 1 px ausdehnen, damit keine hellen Säume an Linien bleiben
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      const p = yy * W + xx; if (seen[p]) continue;
      if ((xx > 0 && seen[p - 1] === 1) || (xx < W - 1 && seen[p + 1] === 1) || (yy > 0 && seen[p - W] === 1) || (yy < H - 1 && seen[p + W] === 1)) {
        const diff = Math.abs(d[p * 4] - tr) + Math.abs(d[p * 4 + 1] - tg) + Math.abs(d[p * 4 + 2] - tb);
        if (diff <= TOL * 2.2) { seen[p] = 2; d[p * 4] = fr; d[p * 4 + 1] = fg; d[p * 4 + 2] = fb; d[p * 4 + 3] = 255; }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function create({ canvas, preview, wrap }) {
    canvas.width = W; canvas.height = H; preview.width = W; preview.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const pctx = preview.getContext('2d');
    let input = null, active = null, lastPen = 0;
    // Kreis in Pinselgröße am Zeiger (Maus / Stift mit Hover) – auf Touch nicht nötig
    const brush = document.createElement('div'); brush.className = 'brush-cursor'; brush.hidden = true; wrap.appendChild(brush);
    function hideBrush() { brush.hidden = true; wrap.classList.remove('has-brush-cursor'); }
    function showBrush(e) {
      const info = input && input.cursor ? input.cursor() : null;
      if (!info || e.pointerType === 'touch' || info.kind === 'fill') { hideBrush(); return; }
      const r = canvas.getBoundingClientRect(), d = Math.max(4, info.size * r.width / W);
      brush.style.width = brush.style.height = d + 'px';
      brush.style.left = (e.clientX - r.left) + 'px'; brush.style.top = (e.clientY - r.top) + 'px';
      brush.style.background = info.kind === 'eraser' ? 'rgba(255,255,255,.6)' : 'transparent';
      brush.hidden = false; wrap.classList.add('has-brush-cursor');
    }
    canvas.addEventListener('pointermove', showBrush);
    canvas.addEventListener('pointerenter', showBrush);
    canvas.addEventListener('pointerleave', hideBrush);

    function clearMain() { ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = L.BG; ctx.fillRect(0, 0, W, H); ctx.restore(); }
    function drawAction(a) {
      if (a.t === 's') a.segs.forEach(seg => strokeSeg(ctx, seg, a.c, a.w));
      else if (a.t === 'f') floodFill(ctx, a.x, a.y, a.c);
      else if (a.t === 'c') clearMain();
    }
    function renderFull(model) { clearMain(); L.visibleActions(model).forEach(drawAction); }
    function renderOp(model, kind) {
      // 'full' zuerst: nach Rückgängig der ersten Linie ist die Liste leer – dann muss trotzdem neu gezeichnet werden
      if (kind === 'full') { renderFull(model); return; }
      const a = model.actions[model.actions.length - 1];
      if (!a) { renderFull(model); return; }
      if (kind === 'seg' && a.t === 's') strokeSeg(ctx, a.segs[a.segs.length - 1], a.c, a.w);
      else if (kind === 'fill' && a.t === 'f') floodFill(ctx, a.x, a.y, a.c);
      else if (kind === 'clear') clearMain();
      else renderFull(model);
    }
    function setPreview(segs) {
      pctx.clearRect(0, 0, W, H);
      (segs || []).forEach(s => strokeSeg(pctx, s.p, s.c, s.w));
    }

    // ── Eingabe ───────────────────────────────────────────────────────
    function toLocal(e) {
      const r = canvas.getBoundingClientRect();
      return [Math.round(((e.clientX - r.left) / r.width) * W * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * H * 10) / 10];
    }
    function down(e) {
      if (!input) return;
      if (e.pointerType === 'pen') lastPen = Date.now();
      else if (e.pointerType === 'touch' && Date.now() - lastPen < 1500) return;   // Handballen
      if (active || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      const [x, y] = toLocal(e);
      if (input.tool() === 'fill') { input.onFill(x, y); return; }
      active = { id: e.pointerId };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      input.onStart(x, y);
    }
    function move(e) {
      if (!input || !active || e.pointerId !== active.id) return;
      e.preventDefault();
      if (e.pointerType === 'pen') lastPen = Date.now();
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      (list && list.length ? list : [e]).forEach(ev => { const [x, y] = toLocal(ev); input.onMove(x, y); });
    }
    function up(e) {
      if (!active || e.pointerId !== active.id) return;
      active = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      if (input) input.onEnd();
    }
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    // iOS: kein Scrollen/Zoomen/Lupe beim Zeichnen
    ['touchstart', 'touchmove'].forEach(t => canvas.addEventListener(t, e => { if (input) e.preventDefault(); }, { passive: false }));
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    function enableInput(handlers) { input = handlers; wrap.classList.add('is-drawing'); }
    function disableInput() { if (active && input) input.onEnd(); active = null; input = null; wrap.classList.remove('is-drawing'); hideBrush(); }
    function isStroking() { return !!active; }

    clearMain();
    return { renderFull, renderOp, setPreview, enableInput, disableInput, isStroking, clear: clearMain, strokeSegPreview: (pts, c, w) => strokeSeg(pctx, pts, c, w), clearPreview: () => pctx.clearRect(0, 0, W, H), canvas };
  }

  return { create, strokeSeg, floodFill };
})();
