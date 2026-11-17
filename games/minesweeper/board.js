/**
 * board.js – Minesweeper: Spielfeld-Darstellung und Eingabe.
 *
 *   const b = MinesBoard.create(viewEl, { primary(i, src), secondary(i, src), chord(i, src), canPress(i) })
 *   b.setup(w, h)                    Feld neu aufbauen (alle verdeckt), Ansicht einpassen
 *   b.open(cells, origin)            [[i, zahl], …] aufdecken (Welle ab origin)
 *   b.setFlag(i, on) · b.setPending(i, on) · b.showMines(list, hit, flags, won) · b.markAll(state)
 *   b.isOpen(i) · b.num(i) · b.openedAt(i) · b.isFlag(i)
 *   b.fit() · b.zoom(+1|-1) · b.focusCell(i) · b.relayout()
 *
 * Eingabe:
 *   Maus  – links: primary (beim Loslassen), rechts: secondary (sofort), Mitte / links+rechts / Doppelklick: chord.
 *           Ziehen mit gedrückter linker Taste verschiebt ein vergrößertes Feld (dann kein Klick).
 *   Touch – Tippen: primary, langes Drücken (380 ms): secondary, ein Finger ziehen: verschieben,
 *           zwei Finger: zoomen. Nach dem Zoomen sind Tipps 250 ms gesperrt (keine Fehlklicks).
 *   Strg + Mausrad / Trackpad-Pinch: zoomen; Mausrad: verschieben.
 * Große Felder (Experte) werden auf Hochformat-Displays gedreht dargestellt (30 × 16 → 16 × 30):
 * nur die Anzeige, die Feldnummern bleiben gleich.
 */
window.MinesBoard = (function () {
  'use strict';

  var CS = 34, GAP = 2, PAD = 8;           // Basis-Feldgröße, Abstand, Innenrand (px, wie style.css)
  var LONG_MS = 380, MOVE_TOUCH = 10, MOVE_MOUSE = 6;
  var FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4" stroke="#150f2b" stroke-width="2.6" stroke-linecap="round"/><path d="M8 4.5 18.5 8.6 8 12.8z" fill="#ff4d5e" stroke="#150f2b" stroke-width="2" stroke-linejoin="round"/><path d="M4.5 21h7" stroke="#150f2b" stroke-width="2.6" stroke-linecap="round"/></svg>';
  var MINE = '<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="#150f2b" stroke-width="2.4" stroke-linecap="round"><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M5.3 18.7l2.8-2.8M15.9 8.1l2.8-2.8"/></g><circle cx="12" cy="12" r="6.4" fill="#2a2046" stroke="#150f2b" stroke-width="2"/><circle cx="9.8" cy="9.8" r="1.8" fill="#fff" opacity=".85"/></svg>';

  function create(view, opts) {
    opts = opts || {};
    var stage = view.querySelector('.ms-stage'), grid = view.querySelector('.ms-grid');
    var w = 0, h = 0, n = 0, transpose = false, cols = 0, rows = 0;
    var els = [], open = null, flag = null, openedAt = null;
    var s = 1, tx = 0, ty = 0, bw = 0, bh = 0, userZoomed = false;
    var reduced = function () { try { return !!(window.SpioniroUI && window.SpioniroUI.reducedMotion && window.SpioniroUI.reducedMotion()) || matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
    var coarse = function () { try { return matchMedia('(pointer: coarse)').matches; } catch (_) { return false; } };

    // ── Aufbau ───────────────────────────────────────────────────────────────
    function setup(W, H) {
      w = W; h = H; n = w * h;
      open = new Int8Array(n).fill(-1); flag = new Uint8Array(n); openedAt = new Float64Array(n);
      els = new Array(n);
      grid.textContent = '';
      var frag = document.createDocumentFragment();
      for (var i = 0; i < n; i++) {
        var el = document.createElement('i');
        el.className = 'c';
        el.dataset.i = i;
        els[i] = el;
        frag.appendChild(el);
      }
      grid.appendChild(frag);
      userZoomed = false;
      relayout(true);
    }
    // Anzeige-Reihenfolge (ggf. gedreht) und Größe neu setzen
    function relayout(refit) {
      if (!n) return;
      var vw = view.clientWidth || 320, vh = view.clientHeight || 400;
      var fitN = Math.min(vw / (w * (CS + GAP)), vh / (h * (CS + GAP)));
      var fitT = Math.min(vw / (h * (CS + GAP)), vh / (w * (CS + GAP)));
      var t = w > h && vh > vw * 1.1 && fitT > fitN * 1.15;
      if (t !== transpose || refit || !grid.style.gridTemplateColumns) {
        transpose = t;
        cols = transpose ? h : w; rows = transpose ? w : h;
        grid.style.gridTemplateColumns = 'repeat(' + cols + ', var(--cs))';
        grid.classList.toggle('is-turned', transpose);
        var frag = document.createDocumentFragment();
        for (var dr = 0; dr < rows; dr++) for (var dc = 0; dc < cols; dc++) frag.appendChild(els[transpose ? dc * w + dr : dr * w + dc]);
        grid.appendChild(frag);
        refit = true;
      }
      bw = grid.offsetWidth; bh = grid.offsetHeight;
      if (refit || !userZoomed) fitInitial(); else clamp(), apply();
    }
    function fitScale() {
      var vw = view.clientWidth, vh = view.clientHeight;
      return Math.max(0.05, Math.min((vw - PAD) / bw, (vh - PAD) / bh));
    }
    function maxScale() { return Math.max(fitScale(), 64 / CS); }
    function minScale() { return Math.min(fitScale(), 1); }
    function fitInitial() {
      var f = fitScale(), comfy = (coarse() ? 26 : 18) / CS;
      s = Math.min(f, 1.35);
      if (s < comfy) s = comfy;                 // zu klein zum Tippen → vergrößert, Verschieben nötig
      tx = (view.clientWidth - bw * s) / 2; ty = (view.clientHeight - bh * s) / 2;
      clamp(); apply();
      view.classList.toggle('is-pannable', bw * s > view.clientWidth + 1 || bh * s > view.clientHeight + 1);
    }
    function fit() { userZoomed = false; s = fitScale(); tx = (view.clientWidth - bw * s) / 2; ty = (view.clientHeight - bh * s) / 2; clamp(); apply(true); }
    function clamp() {
      var vw = view.clientWidth, vh = view.clientHeight, sw = bw * s, sh = bh * s, m = 24;
      if (sw <= vw) tx = (vw - sw) / 2; else tx = Math.min(m, Math.max(vw - sw - m, tx));
      if (sh <= vh) ty = (vh - sh) / 2; else ty = Math.min(m, Math.max(vh - sh - m, ty));
    }
    function apply(animate) {
      stage.classList.toggle('is-anim', !!animate && !reduced());
      stage.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) scale(' + s.toFixed(4) + ')';
      view.classList.toggle('is-pannable', bw * s > view.clientWidth + 1 || bh * s > view.clientHeight + 1);
      view.style.setProperty('--zoom', s.toFixed(3));
      if (opts.onZoom) opts.onZoom(s, fitScale());
    }
    function zoomAt(px, py, ns, animate) {
      ns = Math.max(minScale(), Math.min(maxScale(), ns));
      var r = view.getBoundingClientRect(), x = px - r.left, y = py - r.top;
      tx = x - (x - tx) * ns / s; ty = y - (y - ty) * ns / s; s = ns;
      userZoomed = true; clamp(); apply(animate);
    }
    function zoom(dir) {
      var r = view.getBoundingClientRect();
      zoomAt(r.left + r.width / 2, r.top + r.height / 2, s * (dir > 0 ? 1.35 : 1 / 1.35), true);
    }
    // Feld in die Mitte holen (z. B. Startfeld im Duell bei vergrößerter Ansicht)
    function focusCell(i) {
      if (!els[i] || !bw) return;
      var el = els[i], cx = (el.offsetLeft + el.offsetWidth / 2) * s, cy = (el.offsetTop + el.offsetHeight / 2) * s;
      tx = view.clientWidth / 2 - cx; ty = view.clientHeight / 2 - cy; clamp(); apply(true);
    }

    // ── Zustand ──────────────────────────────────────────────────────────────
    function openCells(cells, origin) {
      var anim = !reduced(), ox = 0, oy = 0, now = performance.now();
      if (origin != null) { ox = origin % w; oy = (origin - ox) / w; }
      for (var k = 0; k < cells.length; k++) {
        var i = cells[k][0], v = cells[k][1], el = els[i];
        if (!el || open[i] >= 0) continue;
        open[i] = v; flag[i] = 0; openedAt[i] = now;
        el.className = 'c o n' + v + (anim ? ' rv' : '');
        el.textContent = v > 0 ? String(v) : '';
        if (anim) {
          var x = i % w, y = (i - x) / w, d = origin == null ? 0 : Math.max(Math.abs(x - ox), Math.abs(y - oy));
          el.style.animationDelay = Math.min(d * 16, 320) + 'ms';
        } else el.style.animationDelay = '';
      }
    }
    function setFlag(i, on) {
      if (!els[i] || open[i] >= 0) return;
      flag[i] = on ? 1 : 0;
      els[i].className = 'c' + (on ? ' f' + (reduced() ? '' : ' fl') : '');
      els[i].innerHTML = on ? FLAG : '';
    }
    function setPending(i, on) { if (els[i]) els[i].classList.toggle('pend', !!on); }
    // Spielende: Minen zeigen (verloren) bzw. alle Minen markieren (gewonnen); falsche Flaggen kennzeichnen
    function showMines(list, hit, won) {
      var set = new Uint8Array(n);
      (list || []).forEach(function (i) { set[i] = 1; });
      var anim = !reduced(), order = 0;
      for (var i = 0; i < n; i++) {
        var el = els[i];
        if (set[i]) {
          if (flag[i] || won) { el.className = 'c f ok'; el.innerHTML = FLAG; continue; }
          el.className = 'c mine' + (i === hit ? ' boom' : '') + (anim && i !== hit ? ' mrv' : '');
          el.innerHTML = MINE;
          if (anim && i !== hit) el.style.animationDelay = Math.min(order++ * 12, 600) + 'ms';
        } else if (flag[i]) {
          el.className = 'c f wrong'; el.innerHTML = FLAG;
        }
      }
    }
    function pressClear() { var p = grid.querySelectorAll('.c.p'); for (var k = 0; k < p.length; k++) p[k].classList.remove('p'); }
    function press(i) { pressClear(); if (i != null && open[i] < 0 && !flag[i] && (!opts.canPress || opts.canPress(i))) els[i].classList.add('p'); }
    function pressChord(i) {
      pressClear();
      if (i == null || (opts.canPress && !opts.canPress(i))) return;
      var x = i % w, y = (i - x) / w;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var nx = x + dx, ny = y + dy, q = ny * w + nx;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && open[q] < 0 && !flag[q]) els[q].classList.add('p');
      }
    }

    // ── Eingabe ──────────────────────────────────────────────────────────────
    var pts = new Map(), g = null, lp = 0, blockUntil = 0, lastType = 'mouse';
    var mb = 0, mchord = false, mfired = false;      // Maus: gedrückte Tasten (Bitmaske), Chording aktiv/ausgelöst
    function cellAt(x, y) {
      var el = document.elementFromPoint(x, y);
      el = el && el.closest ? el.closest('.ms-grid .c') : null;
      if (!el || !view.contains(el)) return null;
      var i = Number(el.dataset.i);
      return i >= 0 && i < n ? i : null;
    }
    function cancelLong() { if (lp) { clearTimeout(lp); lp = 0; } }
    function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
    function pinchInfo() {
      var a = Array.from(pts.values());
      return { d: dist(a[0], a[1]), x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 };
    }
    function panTo(e) {
      tx = g.tx + (e.clientX - g.x); ty = g.ty + (e.clientY - g.y);
      clamp(); apply(); view.classList.add('is-panning');
    }

    // Maus: Pointer-Events melden eine zweite gedrückte Taste nur als pointermove → über die Tastenmaske auswerten.
    function mouseEvent(e, kind) {
      var nb = kind === 'move' ? e.buttons : kind === 'down' ? (e.buttons || (1 << [0, 2, 1][e.button] || 1)) : 0;
      if (kind === 'down' && e.button === 1) nb |= 4;
      var pressed = nb & ~mb, released = mb & ~nb, cell = cellAt(e.clientX, e.clientY);
      mb = nb;
      if (pressed) {
        if ((pressed & 4) || (nb & 3) === 3) { mchord = true; mfired = false; cancelLong(); g = { kind: 'chord' }; pressChord(cell); }
        else if (pressed & 2) { if (cell != null && opts.secondary) opts.secondary(cell, 'mouse'); }
        else if (pressed & 1) { g = { kind: 'tap', cell: cell, x: e.clientX, y: e.clientY, tx: tx, ty: ty }; press(cell); }
      }
      if (kind === 'move' && !pressed && !released && g) {
        if (g.kind === 'chord') pressChord(cell);
        else if (g.kind === 'tap') {
          if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > MOVE_MOUSE) { pressClear(); g.kind = 'pan'; }
          else if (cell !== g.cell) { g.cell = cell; press(cell); }
        }
        if (g.kind === 'pan') panTo(e);
      }
      if (released) {
        if (mchord) {
          if (!mfired && kind !== 'cancel' && cell != null && opts.chord) { mfired = true; pressClear(); opts.chord(cell, 'mouse'); }
          if (!nb) { mchord = false; g = null; pressClear(); }
        } else if ((released & 1) && g) {
          pressClear();
          if (g.kind === 'tap' && kind !== 'cancel' && cell != null && opts.primary) opts.primary(cell, 'mouse');
          g = null;
        }
      }
      if (!nb) view.classList.remove('is-panning');
    }

    view.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    view.addEventListener('mousedown', function (e) { if (e.button === 1) e.preventDefault(); });   // keine Autoscroll-Lupe
    view.addEventListener('auxclick', function (e) { e.preventDefault(); });
    view.addEventListener('pointerdown', function (e) {
      if (!n) return;
      lastType = e.pointerType;
      try { view.setPointerCapture(e.pointerId); } catch (_) {}
      if (e.pointerType === 'mouse') { e.preventDefault(); mouseEvent(e, 'down'); return; }
      // Touch / Stift
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      var cell = cellAt(e.clientX, e.clientY);
      if (pts.size === 1) {
        g = { kind: 'tap', cell: cell, x: e.clientX, y: e.clientY, tx: tx, ty: ty, long: false };
        press(cell);
        cancelLong();
        lp = setTimeout(function () {
          lp = 0;
          if (!g || g.kind !== 'tap' || g.cell == null || performance.now() < blockUntil) return;
          g.long = true; pressClear();
          if (opts.secondary) opts.secondary(g.cell, 'long');
        }, LONG_MS);
      } else if (pts.size === 2) {
        cancelLong(); pressClear();
        var p = pinchInfo();
        g = { kind: 'pinch', d0: p.d, s0: s, x: p.x, y: p.y };
      }
    });
    view.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'mouse') { if (mb || e.buttons) mouseEvent(e, 'move'); return; }
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!g) return;
      if (g.kind === 'pinch' && pts.size >= 2) {
        var p = pinchInfo(), ns = Math.max(minScale(), Math.min(maxScale(), g.s0 * p.d / Math.max(1, g.d0)));
        var r = view.getBoundingClientRect(), x = g.x - r.left, y = g.y - r.top;
        // Zoom um den Mittelpunkt der Finger, dazu Verschiebung um dessen Bewegung
        tx = x - (x - tx) * ns / s + (p.x - g.x); ty = y - (y - ty) * ns / s + (p.y - g.y); s = ns;
        g.x = p.x; g.y = p.y; userZoomed = true; clamp(); apply(); return;
      }
      if (g.kind === 'tap' && !g.long && Math.hypot(e.clientX - g.x, e.clientY - g.y) > MOVE_TOUCH) {
        cancelLong(); pressClear(); g.kind = 'pan';
      }
      if (g.kind === 'pan') panTo(e);
    });
    function end(e, cancelled) {
      try { view.releasePointerCapture(e.pointerId); } catch (_) {}
      if (e.pointerType === 'mouse') { if (mb) mouseEvent(e, cancelled ? 'cancel' : 'up'); return; }
      var had = pts.has(e.pointerId);
      pts.delete(e.pointerId);
      if (!had) return;
      view.classList.remove('is-panning');
      cancelLong();
      pressClear();
      if (g && g.kind === 'pinch') {
        blockUntil = performance.now() + 250;
        if (pts.size === 1) { var rest = Array.from(pts.values())[0]; g = { kind: 'pan', x: rest.x, y: rest.y, tx: tx, ty: ty }; }
        else if (!pts.size) g = null;
        return;
      }
      if (!pts.size) {
        if (g && g.kind === 'tap' && !g.long && !cancelled && performance.now() >= blockUntil) {
          var c = cellAt(e.clientX, e.clientY);
          if (c != null && c === g.cell && opts.primary) opts.primary(c, 'touch');
        }
        g = null;
      }
    }
    view.addEventListener('pointerup', function (e) { end(e, false); });
    view.addEventListener('pointercancel', function (e) { end(e, true); });
    view.addEventListener('lostpointercapture', function (e) { if (pts.has(e.pointerId)) end(e, true); });
    view.addEventListener('dblclick', function (e) {
      if (lastType !== 'mouse') return;
      var c = cellAt(e.clientX, e.clientY);
      if (c != null && open[c] > 0 && opts.chord) opts.chord(c, 'dbl');
    });
    view.addEventListener('wheel', function (e) {
      if (!n) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { zoomAt(e.clientX, e.clientY, s * Math.exp(-e.deltaY * 0.01)); return; }
      var k = e.deltaMode === 1 ? 16 : 1;
      tx -= (e.shiftKey ? e.deltaY : e.deltaX) * k; ty -= (e.shiftKey ? 0 : e.deltaY) * k;
      clamp(); apply();
    }, { passive: false });
    // Safari: Gesten-Zoom der Seite abfangen
    ['gesturestart', 'gesturechange'].forEach(function (t) { view.addEventListener(t, function (e) { e.preventDefault(); }); });

    var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(function () { if (n) relayout(false); }) : null;
    if (ro) ro.observe(view); else window.addEventListener('resize', function () { if (n) relayout(false); });

    return {
      setup: setup, relayout: relayout, fit: fit, zoom: zoom, focusCell: focusCell,
      open: openCells, setFlag: setFlag, setPending: setPending, showMines: showMines, pressClear: pressClear,
      isOpen: function (i) { return !!open && open[i] >= 0; },
      num: function (i) { return open ? open[i] : -1; },
      isFlag: function (i) { return !!flag && flag[i] === 1; },
      openedAt: function (i) { return openedAt ? openedAt[i] : 0; },
      nbrs: function (i) { return window.MinesLogic.nbrs(w, h, i); },
      size: function () { return { w: w, h: h, n: n, transposed: transpose }; },
      zoomInfo: function () { return { scale: s, fit: fitScale(), pannable: bw * s > view.clientWidth + 1 || bh * s > view.clientHeight + 1 }; },
    };
  }

  return { create: create, CS: CS };
})();
