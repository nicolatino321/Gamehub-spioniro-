/**
 * canvas.js – Zeichenfläche und Bildanzeige für „Bilderpost“ (window.TelCanvas).
 *
 *   const pad = TelCanvas.createPad({ canvas, preview, wrap, onChange })
 *     pad.enable(on) · pad.setTool('brush'|'eraser'|'fill') · pad.setColor(hex) · pad.setSize(px)
 *     pad.undo() · pad.redo() · pad.clear() · pad.load(drawing) · pad.drawing() → {ops} · pad.state()
 *   TelCanvas.render(canvas, ops)                    fertige Zeichnung zeichnen
 *   TelCanvas.replay(canvas, ops, { ms, onDone })    Malvorgang als Animation abspielen → stop()
 *
 * Feste interne Auflösung (TelLogic.W × TelLogic.H, Breitformat) → alle Geräte zeichnen pixelgleich, Anzeige skaliert per CSS.
 * Eingabe über Pointer Events (Maus, Finger, Stift) mit zusammengefassten Events für glatte Linien;
 * Handballen-Schutz: solange ein Stift benutzt wird, zählen Finger-Berührungen nicht.
 */
window.TelCanvas = (function () {
  'use strict';
  const L = window.TelLogic;
  const W = L.W, H = L.H;

  // Strich glatt zeichnen (Mittelpunkt-Quadratkurven); n Punkte begrenzt die Animation
  function strokePath(ctx, p, color, width, n) {
    const cnt = Math.min(p.length / 2, n == null ? Infinity : n);
    if (cnt < 1) return;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (cnt === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], width / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    if (cnt === 2) ctx.lineTo(p[2], p[3]);
    else {
      for (let i = 1; i < cnt - 1; i++) {
        const x = p[i * 2], y = p[i * 2 + 1], nx = p[i * 2 + 2], ny = p[i * 2 + 3];
        ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      }
      ctx.lineTo(p[(cnt - 1) * 2], p[(cnt - 1) * 2 + 1]);
    }
    ctx.stroke();
  }

  // Fülleimer: Scanline-Füllung mit Toleranz (gleicht Kantenglättung aus) + 1 px Saum
  function hexRgb(c) { const n = parseInt(String(c).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function floodFill(ctx, x, y, color) {
    x = Math.max(0, Math.min(W - 1, x | 0)); y = Math.max(0, Math.min(H - 1, y | 0));
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const [fr, fg, fb] = hexRgb(color);
    const at = (x + y * W) * 4, tr = d[at], tg = d[at + 1], tb = d[at + 2];
    if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 6) return;
    const TOL = 96, seen = new Uint8Array(W * H);
    const match = i => !seen[i] && Math.abs(d[i * 4] - tr) + Math.abs(d[i * 4 + 1] - tg) + Math.abs(d[i * 4 + 2] - tb) <= TOL;
    const stack = [x, y];
    while (stack.length) {
      const sy = stack.pop(), sx = stack.pop(), row = sy * W;
      if (!match(row + sx)) continue;
      let lx = sx; while (lx > 0 && match(row + lx - 1)) lx--;
      let rx = sx; while (rx < W - 1 && match(row + rx + 1)) rx++;
      for (let i = lx; i <= rx; i++) { const q = row + i; seen[q] = 1; d[q * 4] = fr; d[q * 4 + 1] = fg; d[q * 4 + 2] = fb; d[q * 4 + 3] = 255; }
      for (const ny of [sy - 1, sy + 1]) {
        if (ny < 0 || ny >= H) continue;
        let run = false;
        for (let i = lx; i <= rx; i++) { const ok = match(ny * W + i); if (ok && !run) { stack.push(i, ny); run = true; } else if (!ok) run = false; }
      }
    }
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      const q = yy * W + xx; if (seen[q]) continue;
      if ((xx > 0 && seen[q - 1] === 1) || (xx < W - 1 && seen[q + 1] === 1) || (yy > 0 && seen[q - W] === 1) || (yy < H - 1 && seen[q + W] === 1)) {
        if (Math.abs(d[q * 4] - tr) + Math.abs(d[q * 4 + 1] - tg) + Math.abs(d[q * 4 + 2] - tb) <= TOL * 2.2) { seen[q] = 2; d[q * 4] = fr; d[q * 4 + 1] = fg; d[q * 4 + 2] = fb; d[q * 4 + 3] = 255; }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function ctxOf(canvas) {
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    return canvas.getContext('2d', { willReadFrequently: true });
  }
  function blank(ctx) { ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = L.BG; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  function drawOp(ctx, op) {
    if (op.k === 's') strokePath(ctx, op.p, op.c, op.w);
    else if (op.k === 'f') floodFill(ctx, op.x, op.y, op.c);
    else if (op.k === 'c') blank(ctx);
  }
  function render(canvas, ops) {
    const ctx = ctxOf(canvas); blank(ctx);
    L.visibleOps(ops || []).forEach(op => drawOp(ctx, op));
  }

  // Wiedergabe des Malvorgangs: Striche wachsen Punkt für Punkt, Gesamtdauer ~ms (lange Bilder schneller)
  function replay(canvas, ops, opts) {
    const o = opts || {}, list = L.visibleOps(ops || []);
    const ctx = ctxOf(canvas); blank(ctx);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('c-reduce-motion');
    if (reduce || !list.length) { list.forEach(op => drawOp(ctx, op)); o.onDone?.(); return { stop() {} }; }
    const weight = op => (op.k === 's' ? Math.max(3, op.p.length / 2) : 30);
    const total = list.reduce((a, op) => a + weight(op), 0), dur = Math.max(400, o.ms || 2600);
    // Snapshot der fertigen Aktionen → je Frame nur der laufende Strich neu
    const base = document.createElement('canvas'); base.width = W; base.height = H;
    const bctx = base.getContext('2d', { willReadFrequently: true }); blank(bctx);
    let idx = 0, done = 0, raf = 0, stopped = false, t0 = 0;
    function frame(t) {
      if (stopped) return;
      if (!t0) t0 = t;
      const budget = Math.min(total, (t - t0) / dur * total);
      while (idx < list.length && done + weight(list[idx]) <= budget) { drawOp(bctx, list[idx]); done += weight(list[idx]); idx++; }
      ctx.drawImage(base, 0, 0);
      if (idx < list.length && list[idx].k === 's') {
        const part = Math.floor((budget - done) / weight(list[idx]) * list[idx].p.length / 2);
        if (part >= 1) strokePath(ctx, list[idx].p, list[idx].c, list[idx].w, part);
      }
      if (idx >= list.length) { o.onDone?.(); return; }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return { stop() { if (stopped) return; stopped = true; cancelAnimationFrame(raf); render(canvas, list); } };
  }

  function createPad({ canvas, preview, wrap, onChange }) {
    const ctx = ctxOf(canvas);
    preview.width = W; preview.height = H;
    const pctx = preview.getContext('2d');
    let ops = [], redo = [], enabled = false, active = null, lastPen = 0, raf = 0;
    const tool = { kind: 'brush', color: '#000000', size: 10 };
    const brush = document.createElement('div'); brush.className = 'brush-cursor'; brush.hidden = true; wrap.appendChild(brush);
    const changed = () => { try { onChange?.(); } catch (_) {} };
    const strokeColor = () => (tool.kind === 'eraser' ? L.BG : tool.color);

    function full() { blank(ctx); L.visibleOps(ops).forEach(op => drawOp(ctx, op)); }
    function commit(op) { ops.push(op); redo = []; if (ops.length > L.MAX_OPS) { ops = L.visibleOps(ops).slice(-L.MAX_OPS); full(); } else drawOp(ctx, op); changed(); }

    function toLocal(e) {
      const r = canvas.getBoundingClientRect();
      return [Math.round((e.clientX - r.left) / r.width * W), Math.round((e.clientY - r.top) / r.height * H)];
    }
    function drawLive() { raf = 0; pctx.clearRect(0, 0, W, H); if (active) strokePath(pctx, active.p, active.c, active.w); }
    // Stift-Modus (Apple Pencil u. a.): Sobald ein Stift benutzt wurde, malen Finger/Handballen nicht mehr
    // (bis 3 Minuten ohne Stift). Liegt der Handballen schon auf, bevor der Stift aufsetzt, wird dessen
    // Strich verworfen und der Stift übernimmt – sonst entstehen nur Punkte und der Stift wird ignoriert.
    const PEN_LOCK = 180000;
    function down(e) {
      if (!enabled) return;
      if (e.pointerType === 'pen') {
        lastPen = Date.now();
        if (active && active.type !== 'pen') { active = null; pctx.clearRect(0, 0, W, H); }
      } else if (e.pointerType === 'touch' && Date.now() - lastPen < PEN_LOCK) { e.preventDefault(); return; }
      if (active || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      const [x, y] = toLocal(e);
      if (tool.kind === 'fill') { commit({ k: 'f', x: Math.max(0, Math.min(W - 1, x)), y: Math.max(0, Math.min(H - 1, y)), c: tool.color }); return; }
      active = { id: e.pointerId, type: e.pointerType, p: [x, y], c: strokeColor(), w: tool.size };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      drawLive();
    }
    function move(e) {
      showBrush(e);
      if (!active || e.pointerId !== active.id) return;
      e.preventDefault();
      if (e.pointerType === 'pen') lastPen = Date.now();
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      for (const ev of (list && list.length ? list : [e])) {
        const [x, y] = toLocal(ev), p = active.p;
        if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < 1.5) continue;
        p.push(x, y);
        if (p.length >= L.MAX_POINTS * 2) {   // sehr lange Striche teilen
          const tail = [p[p.length - 2], p[p.length - 1]];
          commit({ k: 's', c: active.c, w: active.w, p: p.slice() });
          active.p = tail;
        }
      }
      if (!raf) raf = requestAnimationFrame(drawLive);
    }
    function up(e) {
      if (!active || (e && e.pointerId !== active.id)) return;
      const a = active; active = null;
      try { canvas.releasePointerCapture(a.id); } catch (_) {}
      pctx.clearRect(0, 0, W, H);
      if (a.p.length >= 2) commit({ k: 's', c: a.c, w: a.w, p: a.p });
    }
    function showBrush(e) {
      if (!enabled || e.pointerType === 'touch' || tool.kind === 'fill') { hideBrush(); return; }
      const r = canvas.getBoundingClientRect(), d = Math.max(4, tool.size * r.width / W);
      brush.style.width = brush.style.height = d + 'px';
      brush.style.left = (e.clientX - r.left) + 'px'; brush.style.top = (e.clientY - r.top) + 'px';
      brush.style.background = tool.kind === 'eraser' ? 'rgba(255,255,255,.6)' : 'transparent';
      brush.hidden = false; wrap.classList.add('has-brush-cursor');
    }
    function hideBrush() { brush.hidden = true; wrap.classList.remove('has-brush-cursor'); }
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    // Strichende nur bei echtem Loslassen/Abbruch – nicht bei „lostpointercapture“: Safari meldet das beim
    // Apple Pencil teils schon direkt nach dem Aufsetzen, dann blieb vom Strich nur ein Punkt übrig.
    // Auf window lauschen, falls der Stift außerhalb der Fläche abgehoben wird.
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', hideBrush);
    // iOS: kein Scrollen/Zoomen/Lupe beim Zeichnen
    ['touchstart', 'touchmove'].forEach(t => canvas.addEventListener(t, e => { if (enabled) e.preventDefault(); }, { passive: false }));
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    blank(ctx);
    return {
      canvas,
      enable(on) { enabled = !!on; if (!on) { up(); hideBrush(); } wrap.classList.toggle('is-drawing', enabled); },
      setTool(k) { tool.kind = k; wrap.classList.toggle('tool-fill', k === 'fill'); },
      setColor(c) { tool.color = L.cleanColor(c); if (tool.kind === 'eraser') tool.kind = 'brush'; },
      setSize(s) { tool.size = s; if (tool.kind === 'fill') tool.kind = 'brush'; },
      tool: () => ({ ...tool }),
      undo() { if (active || !ops.length) return; redo.push(ops.pop()); full(); changed(); },
      redo() { if (active || !redo.length) return; ops.push(redo.pop()); full(); changed(); },
      clear() { if (active || L.isBlank(ops)) return; commit({ k: 'c' }); },
      load(drawing) { ops = L.sanitize(drawing); redo = []; full(); },
      reset() { up(); ops = []; redo = []; blank(ctx); pctx.clearRect(0, 0, W, H); },
      drawing: () => L.pack(ops),
      state: () => ({ canUndo: ops.length > 0, canRedo: redo.length > 0, blank: L.isBlank(ops), count: ops.length }),
      isStroking: () => !!active,
      finish() { up(); },
    };
  }

  return { createPad, render, replay, strokePath, floodFill };
})();
