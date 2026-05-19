/**
 * no-zoom.js – Doppeltipp + Pinch-Zoom auf iOS Safari hart verhindern.
 *
 * `touch-action: manipulation` + `user-scalable=no` reichen normalerweise,
 * aber iPadOS Safari ignoriert das gelegentlich (vor allem nach iOS 13).
 * Dieser JS-Fallback fängt:
 *   • Doppeltipp-Tap (zweiter touchend < 350 ms nach erstem) → preventDefault
 *   • iOS-Pinch-Gesten (gesturestart) → preventDefault
 *
 * Wird in allen Spiele- und Hub-Pages eingebunden, früh im <head>.
 */
(function () {
  'use strict';

  let lastTouchEnd = 0;
  document.addEventListener('touchend', function (e) {
    const now = Date.now();
    if (now - lastTouchEnd < 350) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  }, { passive: false });

  // iOS-Pinch-Gesten – verfügbar nur in Safari.
  document.addEventListener('gesturestart',  function (e) { e.preventDefault(); });
  document.addEventListener('gesturechange', function (e) { e.preventDefault(); });
  document.addEventListener('gestureend',    function (e) { e.preventDefault(); });
})();
