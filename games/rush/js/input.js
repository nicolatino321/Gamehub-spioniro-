/**
 * input.js – Tastatur und Wischgesten.
 *
 * Wischen wird schon WÄHREND der Bewegung erkannt (sobald der Finger die Schwelle überschreitet),
 * nicht erst beim Loslassen → keine spürbare Verzögerung. Ein Finger löst höchstens eine Aktion aus;
 * für die nächste Aktion neu ansetzen – oder weiterwischen: nach einer Richtungsänderung um > 90°
 * zählt ein zweiter Wisch im selben Zug (schnelle Kombinationen wie links → springen).
 * Eingaben landen in einer Warteschlange; das Spiel holt sie mit take() ab (Eingabepuffer in sim.js).
 * touch-action: none + preventDefault verhindern Scrollen, Zoomen und Zurück-Gesten auf der Spielfläche.
 */
export function createInput(target, opts = {}) {
  const queue = [];
  let enabled = true;
  const KEYS = { ArrowLeft: 'L', KeyA: 'L', ArrowRight: 'R', KeyD: 'R', ArrowUp: 'U', KeyW: 'U', Space: 'U', ArrowDown: 'D', KeyS: 'D' };
  function push(a) { if (!enabled) return; queue.push({ a, t: performance.now() }); if (queue.length > 4) queue.shift(); if (opts.onAction) opts.onAction(a); }

  function onKey(e) {
    if (e.repeat) { if (KEYS[e.code]) e.preventDefault(); return; }
    const a = KEYS[e.code];
    if (!a) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    if (opts.blocked && opts.blocked()) return;
    e.preventDefault();
    push(a);
  }
  window.addEventListener('keydown', onKey);

  // Wischgesten (Pointer Events: Touch, Stift und Maus)
  let id = null, sx = 0, sy = 0, lx = 0, ly = 0, fired = null, t0 = 0;
  const thr = () => Math.max(18, Math.min(innerWidth, innerHeight) * 0.045);
  function down(e) {
    if (!enabled || id !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    id = e.pointerId; sx = lx = e.clientX; sy = ly = e.clientY; fired = null; t0 = performance.now();
    try { target.setPointerCapture(id); } catch (_) {}
  }
  function move(e) {
    if (e.pointerId !== id) return;
    e.preventDefault();
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const T = thr();
    if (Math.hypot(dx, dy) < T) return;
    const dir = Math.abs(dx) > Math.abs(dy) * 1.05 ? (dx < 0 ? 'L' : 'R') : (dy < 0 ? 'U' : 'D');
    if (fired === null || isOpposite(fired, dir) || (fired !== dir && perpendicular(fired, dir))) {
      push(dir); fired = dir;
      sx = e.clientX; sy = e.clientY;                // neuer Bezugspunkt für den nächsten Wisch im selben Zug
    }
    lx = e.clientX; ly = e.clientY;
  }
  function up(e) {
    if (e.pointerId !== id) return;
    // Sehr schneller kurzer Wisch, der die Schwelle knapp verfehlt hat
    if (fired === null) {
      const dx = e.clientX - sx, dy = e.clientY - sy, dt = performance.now() - t0;
      if (Math.hypot(dx, dy) > thr() * 0.6 && dt < 180) push(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'L' : 'R') : (dy < 0 ? 'U' : 'D'));
      else if (opts.onTap) opts.onTap(e);
    }
    try { target.releasePointerCapture(id); } catch (_) {}
    id = null;
  }
  const isOpposite = (a, b) => (a === 'L' && b === 'R') || (a === 'R' && b === 'L') || (a === 'U' && b === 'D') || (a === 'D' && b === 'U');
  const perpendicular = (a, b) => (/[LR]/.test(a) && /[UD]/.test(b)) || (/[UD]/.test(a) && /[LR]/.test(b));
  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', move, { passive: false });
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  const stopTouch = e => { if (enabled) e.preventDefault(); };
  target.addEventListener('touchmove', stopTouch, { passive: false });
  target.addEventListener('touchstart', stopTouch, { passive: false });

  return {
    /** Nächste Aktion (oder null). Zu alte Eingaben (> 350 ms) verfallen. */
    take() {
      const now = performance.now();
      while (queue.length && now - queue[0].t > 350) queue.shift();
      const q = queue.shift();
      return q ? q.a : null;
    },
    clear() { queue.length = 0; },
    set enabled(v) { enabled = v; if (!v) queue.length = 0; },
    get enabled() { return enabled; },
    dispose() {
      window.removeEventListener('keydown', onKey);
      target.removeEventListener('pointerdown', down); target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up);
      target.removeEventListener('touchmove', stopTouch); target.removeEventListener('touchstart', stopTouch);
    },
  };
}
