/**
 * input.js – Zeiger-Eingabe mit klaren Zuständen, damit Schlag und Kamera sich nie in die Quere kommen:
 *   idle → aim    (Finger/Maus beginnt im Schlagbereich um den eigenen Ball, Ball liegt still)
 *   idle → orbit  (ein Finger/linke Maus außerhalb, oder rechte Maustaste) → Kamera drehen
 *   2 Finger      → pinch (Zoom) + gemeinsames Ziehen (Kamera neigen/drehen)
 * Während „aim“ zählt nur der Zielfinger; ein zweiter Finger bricht den Schlag ab.
 */
export function createInput(el, h) {
  const pts = new Map();
  let mode = 'idle', aimId = null, pinch = null, last = null, moved = 0;
  let trail = [];                 // letzte Bewegungen beim Drehen (Zeit, Position) → Schwung beim Loslassen
  const pos = e => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture && el.setPointerCapture(e.pointerId);
    const p = pos(e);
    pts.set(e.pointerId, p);
    e.preventDefault();
    h.down && h.down();           // laufenden Schwung anhalten
    trail = [];
    if (pts.size === 2) {
      if (mode === 'aim') h.aimCancel();
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      mode = 'pinch';
      return;
    }
    if (pts.size > 2) return;
    moved = 0; last = p;
    if (e.button === 2 || e.button === 1) { mode = 'orbit'; return; }
    const zone = h.aimZone();
    if (zone && Math.hypot(p.x - zone.x, p.y - zone.y) <= zone.r) {
      mode = 'aim'; aimId = e.pointerId;
      h.aimStart(p);
    } else mode = 'orbit';
  }, { passive: false });

  el.addEventListener('pointermove', e => {
    const p = pos(e);
    if (!pts.has(e.pointerId)) { h.hover && h.hover(p); return; }
    pts.set(e.pointerId, p);
    e.preventDefault();
    if (mode === 'aim' && e.pointerId === aimId) { h.aimMove(p); return; }
    if (mode === 'orbit' && last) {
      const dx = p.x - last.x, dy = p.y - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      h.orbit(dx, dy, e.pointerType);
      last = p;
      const t = performance.now();
      trail.push({ t, x: p.x, y: p.y });
      while (trail.length > 2 && t - trail[0].t > 90) trail.shift();
      return;
    }
    if (mode === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      // Zwei Finger: Zoom (Abstand) und Kippen (gemeinsames Hoch/Runter). Seitliches Mitziehen dreht NICHT – das macht ein Finger;
      // sonst verdreht sich die Kamera beim Zoomen unabsichtlich.
      if (pinch.d > 10 && d > 10) h.zoom(pinch.d / d);
      const dyc = cy - pinch.cy;
      if (Math.abs(dyc) > 0.5) h.orbit(0, dyc * 0.8, 'touch');
      pinch = { d, cx, cy };
    }
  }, { passive: false });

  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (mode === 'aim' && e.pointerId === aimId) { h.aimEnd(e.type === 'pointercancel'); mode = 'idle'; aimId = null; return; }
    if (mode === 'orbit' && moved < 6 && h.tap) h.tap(pos(e), e.pointerType);
    // Schwung: nur wenn der Finger beim Loslassen noch in Bewegung war (nicht erst angehalten und dann gehoben)
    if (mode === 'orbit' && moved >= 6 && h.fling && trail.length >= 2 && performance.now() - trail[trail.length - 1].t < 110) {
      const a = trail[0], b = trail[trail.length - 1], dt = Math.max(16, b.t - a.t) / 1000;
      h.fling((b.x - a.x) / dt, (b.y - a.y) / dt, e.pointerType);
    }
    trail = [];
    if (pts.size === 0) { mode = 'idle'; pinch = null; }
    else if (mode === 'pinch' && pts.size === 1) { mode = 'orbit'; last = [...pts.values()][0]; }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => { e.preventDefault(); h.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  // Seite darf während des Spiels nicht scrollen/zoomen
  el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

  return {
    get mode() { return mode; },
    cancel() { if (mode === 'aim') h.aimCancel(); mode = 'idle'; aimId = null; pts.clear(); },
  };
}
