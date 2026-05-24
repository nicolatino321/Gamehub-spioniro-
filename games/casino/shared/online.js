/**
 * online.js – Casino-Online-Counter, Wrapper auf den globalen HubOnline.
 *
 * Legacy-API beibehalten, damit bestehende Casino-Game-Scripts ihren
 * Code (CasinoOnline.start(cb)) nicht ändern müssen. Intern delegiert
 * alles an /hub-online.js, sodass Casino und Hub denselben Channel teilen.
 */
window.CasinoOnline = (function () {
  'use strict';
  function start(cb) {
    if (window.HubOnline && typeof window.HubOnline.start === 'function') {
      window.HubOnline.start(cb);
    } else if (typeof cb === 'function') {
      try { cb(1); } catch (_) {}
    }
  }
  function mountPill(elOrId) {
    if (window.HubOnline) window.HubOnline.mountPill(elOrId);
  }
  return { start, mountPill };
})();
