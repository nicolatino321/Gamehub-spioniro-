/**
 * input.js – Block Boom: Steuerung.
 *   • Ziehen (Finger/Maus/Stift, Pointer Events): Block hebt sich an, erscheint auf Touch oberhalb des
 *     Fingers in Spielfeldgröße, Vorschau zeigt Ziel (grün = passt, rot = passt nicht), Loslassen rastet
 *     ein oder der Block springt animiert zurück.
 *   • Antippen + Feld antippen: Block auswählen, dann Zielfeld tippen (Mitte des Blocks).
 *   • Tastatur: 1–3 Block wählen, Pfeile bewegen, Enter/Leertaste setzen, Esc abbrechen.
 * Das Spiel liefert über init(o) Zustand, Maße, Vorschau und Commit; input.js ändert keinen Spielzustand.
 */
window.BlockBoomInput = (function () {
  'use strict';
  var L = window.BlockBoomLogic;
  var o = null, drag = null, raf = 0, snapping = false, selected = -1, cursor = null, hoverPos = null;
  var ghost, ghostInner, settling = null, settleTimer = 0, settleGuard = 0, snapAt = 0;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function shapeOf(slot) { var id = o.getHand()[slot]; return id >= 0 ? L.SHAPES[id] : null; }
  function setGhost(x, y, scale, ms, ease) {
    ghost.style.transition = ms ? 'transform ' + ms + 'ms ' + (ease || 'cubic-bezier(.2,.8,.2,1)') : 'none';
    ghost.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
    if (scale != null) {
      ghostInner.style.transition = ms ? 'transform ' + ms + 'ms cubic-bezier(.34,1.4,.64,1), filter ' + ms + 'ms' : 'none';
      ghostInner.style.transform = 'scale(' + scale.toFixed(3) + ')';
    }
  }
  function hideGhost() {
    ghost.classList.add('hidden');
    ghost.classList.remove('good', 'bad', 'lifted');
    ghost.style.transition = 'none';
  }

  // Rasterposition aus der linken oberen Ecke des Geisterbilds (mit etwas Toleranz am Rand)
  function gridPos(gx, gy, sh) {
    var m = o.metrics();
    var fc = (gx - m.originX) / m.pitch, fr = (gy - m.originY) / m.pitch;
    var col = Math.round(fc), row = Math.round(fr);
    if (col < 0 && fc > -0.62) col = 0;
    if (row < 0 && fr > -0.62) row = 0;
    if (col + sh.w > 8 && fc + sh.w - 8 < 0.62) col = 8 - sh.w;
    if (row + sh.h > 8 && fr + sh.h - 8 < 0.62) row = 8 - sh.h;
    var near = row > -sh.h && row < 8 && col > -sh.w && col < 8;
    return near ? { row: row, col: col } : null;
  }

  // ── Ziehen ─────────────────────────────────────────────────────────────────
  function onDown(e) {
    var slotEl = e.target.closest('[data-slot]');
    if (!slotEl || e.isPrimary === false || e.button !== 0) return;
    // Ein neuer primärer Druck derselben Eingabeart beendet einen verlorenen Vorgänger.
    // Einen tatsächlich noch gehaltenen Block niemals wegen einer Ruhezeit abbrechen.
    if (drag && drag.pointerType === e.pointerType) abortDrag(true);
    unstick(); sweep();
    if (drag || snapping || o.isLocked()) return;
    var slot = +slotEl.getAttribute('data-slot');
    var sh = shapeOf(slot);
    if (!sh) return;
    e.preventDefault();
    var pieceEl = o.trayPieceEl(slot);
    var rect = pieceEl.getBoundingClientRect();
    var m = o.metrics();
    var gw = sh.w * m.cell + (sh.w - 1) * m.gap, gh = sh.h * m.cell + (sh.h - 1) * m.gap;
    var touch = e.pointerType !== 'mouse';
    var fx = clamp((e.clientX - rect.left) / rect.width, 0, 1), fy = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    var d = drag = {
      slot: slot, sh: sh, id: sh.id, pointerId: e.pointerId, pointerType: e.pointerType, el: slotEl, pieceEl: pieceEl,
      x0: e.clientX, y0: e.clientY, t0: performance.now(), tl: performance.now(), x: e.clientX, y: e.clientY,
      offX: touch ? -gw / 2 : -fx * gw,
      offY: touch ? -gh - m.cell * 0.95 : -fy * gh,
      gw: gw, gh: gh, rect: rect, moved: false, pos: null, valid: false, touch: touch,
    };
    // Dokument-Listener sichern Bewegung und Loslassen auch ohne Pointer Capture.
    // Capture-Phase: Ein Overlay darf den Abschluss nicht durch stopPropagation verschlucken.
    document.addEventListener('pointermove', onMove, { capture: true, passive: false });
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
    slotEl.addEventListener('lostpointercapture', onLost);
    try { slotEl.setPointerCapture(e.pointerId); } catch (_) { /* Dokument-Listener bleiben aktiv. */ }
    try {
      // Sofort-Reaktion: Auswahl und Block unter dem Finger im selben Frame – keine Übergangsanimation,
      // kein Zwischenschritt über die Ablageposition (das fühlte sich verzögert an).
      select(slot);
      o.renderGhost(sh.id);
      ghost.classList.remove('hidden', 'good', 'bad');
      pieceEl.classList.add('lifting');
      ghost.classList.add('lifted');
      setGhost(e.clientX + d.offX, e.clientY + d.offY, 1, 0);
      try { o.onPick && o.onPick(slot); } catch (_) {}
    } catch (err) {
      finishDrag(d);
      console.warn('[BlockBoom] Ziehen abgebrochen', err);
    }
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    // Verlorenes pointerup: Hover mit nicht mehr gedrückter Maustaste räumt sofort auf.
    if ((drag.pointerType === 'mouse' || drag.pointerType === 'pen') && e.buttons === 0) { abortDrag(true); return; }
    if (e.cancelable) e.preventDefault();
    var evs = null;
    try { evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; } catch (_) {}
    var last = evs && evs.length ? evs[evs.length - 1] : e;
    drag.x = last.clientX; drag.y = last.clientY; drag.tl = performance.now();
    if (!drag.moved && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 7) { drag.moved = true; select(-1); }   // Ziehen statt Antippen: Auswahl-Rahmen weg
    if (!raf) raf = requestAnimationFrame(function () {
      try { update(); } catch (err) { abortDrag(true); console.warn('[BlockBoom] Ziehen abgebrochen', err); }
    });
  }
  function update() {
    raf = 0;
    if (!drag) return;
    if (o.getHand()[drag.slot] !== drag.id) { abortDrag(true); return; }
    var gx = drag.x + drag.offX, gy = drag.y + drag.offY;
    setGhost(gx, gy, null, 0);
    var pos = gridPos(gx, gy, drag.sh);
    var valid = !!pos && o.canPlace(drag.slot, pos.row, pos.col);
    var changed = !drag.pos !== !pos || (pos && (pos.row !== drag.pos.row || pos.col !== drag.pos.col)) || valid !== drag.valid;
    drag.pos = pos; drag.valid = valid;
    if (changed) {
      o.preview(pos ? { slot: drag.slot, row: pos.row, col: pos.col, valid: valid } : null);
      ghost.classList.toggle('good', valid);
      ghost.classList.toggle('bad', !!pos && !valid);
    }
  }
  function detach(d) {
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onCancel, true);
    d.el.removeEventListener('lostpointercapture', onLost);
    try { d.el.releasePointerCapture(d.pointerId); } catch (_) {}
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (e.cancelable) e.preventDefault();
    var d = drag;
    d.x = e.clientX; d.y = e.clientY;
    if (Math.hypot(d.x - d.x0, d.y - d.y0) > 7) { if (!d.moved && selected >= 0) select(-1); d.moved = true; }
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    try { update(); } catch (_) { abortDrag(true); return; }
    if (drag !== d) return;
    drag = null; detach(d);
    var tap = !d.moved && performance.now() - d.t0 < 380;
    if (tap) { goBack(d, true); select(d.slot); return; }
    if (d.pos && d.valid) { snapTo(d); return; }
    if (d.pos) { try { o.onInvalidDrop && o.onInvalidDrop(); } catch (_) {} }
    goBack(d);
  }
  function onCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    abortDrag(false);
  }
  function onLost(e) {
    if (drag && drag.el.hasPointerCapture && drag.el.hasPointerCapture(e.pointerId)) return;
    if (drag && e.pointerId === drag.pointerId) onCancel(e);
  }
  function finishDrag(d) {
    if (!d || d.finished) return;
    d.finished = true;
    try { d.pieceEl.classList.remove('lifting'); } catch (_) {}
    // Ein verspäteter Abschluss darf keinen neu begonnenen Ziehvorgang aufräumen.
    if ((drag && drag !== d) || (settling && settling !== d)) return;
    if (drag === d) drag = null;
    if (settling === d) settling = null;
    clearTimeout(settleTimer); clearTimeout(settleGuard);
    settleTimer = 0; settleGuard = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    try { detach(d); } catch (_) {}
    try { o.preview(null); } catch (_) {}
    try { hideGhost(); } catch (_) {}
    snapping = false; snapAt = 0;
  }
  function settle(d, ms, commit) {
    settling = d; snapping = true; snapAt = performance.now();
    clearTimeout(settleTimer); clearTimeout(settleGuard);
    settleGuard = setTimeout(function () { if (settling === d) finishDrag(d); }, 1200);
    settleTimer = setTimeout(function () {
      if (settling !== d || d.finished) return;
      try { if (commit) commit(); }
      finally { finishDrag(d); }
    }, ms);
  }
  function abortDrag(immediate) {
    if (drag) {
      var d = drag; drag = null;
      try { detach(d); } catch (_) {}
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (immediate) finishDrag(d); else goBack(d, true);
    }
    if (immediate && settling) finishDrag(settling);
  }
  function snapTo(d) {
    try {
      var m = o.metrics();
      var ms = o.reduced() ? 0 : 85;
      ghost.classList.remove('bad'); ghost.classList.add('good');
      setGhost(m.originX + d.pos.col * m.pitch, m.originY + d.pos.row * m.pitch, 1, ms, 'cubic-bezier(.2,.9,.3,1)');
      settle(d, ms + 5, function () {
        var ok = false;
        try { ok = !o.isLocked() && o.getHand()[d.slot] === d.id && o.commit(d.slot, d.pos.row, d.pos.col); }
        catch (err) { try { console.warn('[BlockBoom] Zug-Darstellung fehlgeschlagen', err); } catch (_) {} ok = true; }
        if (!ok) { try { o.refreshTray && o.refreshTray(); } catch (_) {} }
      });
    } catch (_) { finishDrag(d); }
  }
  function goBack(d, quick) {
    try {
      try { o.preview(null); } catch (_) {}
      var r = d.pieceEl.getBoundingClientRect();
      var ms = o.reduced() ? 0 : quick ? 120 : 230;
      ghost.classList.remove('good', 'bad', 'lifted');
      setGhost(r.left || d.rect.left, r.top || d.rect.top, (r.width || d.rect.width) / d.gw, ms, 'cubic-bezier(.3,1.25,.5,1)');
      settle(d, ms + 10);
    } catch (_) { finishDrag(d); }
  }
  // Notbremse nur für Abschlüsse, nicht für einen bewusst gehaltenen Block.
  function unstick() {
    var now = performance.now();
    if (snapping && snapAt && now - snapAt > 1200 && settling) finishDrag(settling);
  }
  // Aufräumen: nichts darf „in der Hand“ ausgeblendet oder als Geist sichtbar zurückbleiben
  function sweep() {
    if (drag || snapping) return;
    try { document.querySelectorAll('.bb-piece.lifting').forEach(function (el) { el.classList.remove('lifting'); }); } catch (_) {}
    try { if (!ghost.classList.contains('hidden')) hideGhost(); } catch (_) {}
  }

  // ── Antippen + Zielfeld ────────────────────────────────────────────────────
  function select(slot) {
    selected = slot >= 0 && shapeOf(slot) ? slot : -1;
    if (selected < 0) { cursor = null; hoverPos = null; o.preview(null); }
    o.onSelect && o.onSelect(selected);
  }
  function anchorFor(sh, r, c) {
    return { row: clamp(r - Math.floor((sh.h - 1) / 2), 0, 8 - sh.h), col: clamp(c - Math.floor((sh.w - 1) / 2), 0, 8 - sh.w) };
  }
  function cellAt(e) {
    var m = o.metrics();
    var c = Math.floor((e.clientX - m.originX + m.gap / 2) / m.pitch), r = Math.floor((e.clientY - m.originY + m.gap / 2) / m.pitch);
    return r >= 0 && r < 8 && c >= 0 && c < 8 ? { r: r, c: c } : null;
  }
  function onBoardDown(e) {
    unstick(); sweep();
    if (selected < 0 || drag || snapping || o.isLocked()) return;
    var cell = cellAt(e), sh = shapeOf(selected);
    if (!cell || !sh) return;
    e.preventDefault();
    var p = anchorFor(sh, cell.r, cell.c);
    if (o.canPlace(selected, p.row, p.col)) {
      var s = selected;
      select(-1);
      o.commit(s, p.row, p.col);
    } else {
      o.preview({ slot: selected, row: p.row, col: p.col, valid: false });
      o.onInvalidDrop && o.onInvalidDrop();
    }
  }
  function onBoardHover(e) {
    if (selected < 0 || e.pointerType !== 'mouse' || drag) return;
    var cell = cellAt(e), sh = shapeOf(selected);
    if (!cell || !sh) { if (hoverPos) { hoverPos = null; o.preview(null); } return; }
    var p = anchorFor(sh, cell.r, cell.c);
    if (hoverPos && hoverPos.row === p.row && hoverPos.col === p.col) return;
    hoverPos = p;
    o.preview({ slot: selected, row: p.row, col: p.col, valid: o.canPlace(selected, p.row, p.col) });
  }

  // ── Tastatur ───────────────────────────────────────────────────────────────
  function onKey(e) {
    unstick();
    if (e.key === 'Escape' && (drag || snapping)) { abortDrag(true); select(-1); e.preventDefault(); return; }
    if (drag || snapping) return;
    if (!o.keysEnabled() || e.altKey || e.ctrlKey || e.metaKey) return;
    var k = e.key;
    if (k === '1' || k === '2' || k === '3') {
      var s = +k - 1;
      if (shapeOf(s)) { select(selected === s ? -1 : s); if (selected >= 0) { var sh0 = shapeOf(s); cursor = cursor || anchorFor(sh0, 3, 3); showCursor(); } }
      e.preventDefault(); return;
    }
    if (selected < 0) return;
    var sh = shapeOf(selected);
    if (!sh) { select(-1); return; }
    cursor = cursor || anchorFor(sh, 3, 3);
    if (k === 'ArrowLeft') cursor.col--; else if (k === 'ArrowRight') cursor.col++;
    else if (k === 'ArrowUp') cursor.row--; else if (k === 'ArrowDown') cursor.row++;
    else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (o.canPlace(selected, cursor.row, cursor.col)) { var s2 = selected, c2 = cursor; select(-1); o.commit(s2, c2.row, c2.col); }
      else o.onInvalidDrop && o.onInvalidDrop();
      return;
    } else if (k === 'Escape') { select(-1); e.preventDefault(); return; }
    else return;
    e.preventDefault();
    showCursor();
  }
  function showCursor() {
    var sh = shapeOf(selected);
    if (!sh || !cursor) return;
    cursor.row = clamp(cursor.row, 0, 8 - sh.h); cursor.col = clamp(cursor.col, 0, 8 - sh.w);
    o.preview({ slot: selected, row: cursor.row, col: cursor.col, valid: o.canPlace(selected, cursor.row, cursor.col) });
  }

  function init(opts) {
    o = opts;
    ghost = opts.ghost; ghostInner = ghost.firstElementChild || ghost;
    opts.tray.addEventListener('pointerdown', onDown);
    opts.board.addEventListener('pointerdown', onBoardDown);
    opts.board.addEventListener('pointermove', onBoardHover);
    opts.board.addEventListener('pointerleave', function () { if (hoverPos) { hoverPos = null; o.preview(null); } });
    document.addEventListener('keydown', onKey);
    var abort = function () { abortDrag(true); };
    window.addEventListener('blur', abort);
    window.addEventListener('pagehide', abort);
    window.addEventListener('pageshow', abort);
    document.addEventListener('visibilitychange', function () { if (document.hidden) abort(); });
    document.addEventListener('contextmenu', function (e) { if (drag) { e.preventDefault(); abort(); } });
    // Kein Scrollen/Zoomen/Markieren während des Spiels (iOS ignoriert touch-action teilweise)
    ['touchmove', 'gesturestart'].forEach(function (t) {
      opts.app.addEventListener(t, function (e) { if (drag || e.target.closest('.bb-board-wrap, .bb-tray')) e.preventDefault(); }, { passive: false });
    });
  }

  return {
    init: init,
    select: select,
    get selected() { return selected; },
    get busy() { return !!drag || snapping; },
    cancel: function () { abortDrag(true); select(-1); },
  };
})();
