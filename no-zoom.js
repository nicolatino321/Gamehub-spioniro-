/**
 * no-zoom.js – Doppeltipp- und Pinch-Zoom auf iOS/iPadOS Safari verhindern,
 * OHNE schnelle Taps zu verschlucken.
 *
 * Primärer Schutz ist CSS: `touch-action: manipulation` (global in
 * cartoon.css) – damit gibt es weder Doppeltipp-Zoom noch 300-ms-Verzögerung.
 *
 * Fallback für ältere iPadOS-Versionen: Ein zweiter Tap < 350 ms nach dem
 * ersten wird nicht mehr einfach verworfen (früher: preventDefault → der
 * Klick ging verloren, z. B. jede zweite Taste in Wordle), sondern der
 * Zoom wird verhindert und der Klick direkt auf dem Ziel ausgelöst.
 */
(function () {
  'use strict';
  if (window.__noZoomInit) return;
  window.__noZoomInit = true;

  const TEXT_INPUT = /^(INPUT|TEXTAREA|SELECT)$/;
  let lastTouchEnd = 0;

  document.addEventListener('touchend', function (e) {
    const now = Date.now();
    const quick = now - lastTouchEnd < 350;
    lastTouchEnd = now;
    if (!quick || !e.cancelable || e.touches.length) return;
    const target = e.target;
    if (!target || target.isContentEditable || TEXT_INPUT.test(target.tagName)) return;
    // Bewegter Finger (Scrollen/Wischen) → nichts tun.
    const t = e.changedTouches && e.changedTouches[0];
    if (t) {
      const hit = document.elementFromPoint(t.clientX, t.clientY);
      if (hit && hit !== target && !target.contains(hit) && !hit.contains(target)) return;
    }
    e.preventDefault();
    // Klick nachreichen, damit der Tap nicht verloren geht.
    // Nächstes HTML-Element suchen (SVG-Icons in Buttons haben kein .click()).
    let el = target;
    while (el && !(el instanceof HTMLElement)) el = el.parentNode;
    if (el && typeof el.click === 'function') el.click();
  }, { passive: false });

  // iOS-Pinch-Gesten – nur in Safari vorhanden.
  document.addEventListener('gesturestart',  function (e) { e.preventDefault(); });
  document.addEventListener('gesturechange', function (e) { e.preventDefault(); });
  document.addEventListener('gestureend',    function (e) { e.preventDefault(); });
})();
