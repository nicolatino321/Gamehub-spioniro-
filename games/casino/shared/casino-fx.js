/**
 * casino-fx.js – gemeinsame Cartoon-Effekte für alle Casino-Spiele.
 *
 * Hängt sich zentral an CasinoBank.settle(bet, payout) (wird von jedem Spiel
 * am Rundenende aufgerufen) und zeigt:
 *   • Gewinn  → Konfetti, „+X €" schwebt hoch, Spielfläche pulsiert, Balance blitzt grün
 *   • Verlust → Spielfläche wackelt, „-X €" schwebt, Balance blitzt rot
 *   • Remis   → „±0" in Orange
 * Außerdem: Zahlen in Kennzahl-Feldern / Balance / Punktestand „hüpfen" bei Änderung.
 *
 * Einbinden NACH bank.js:  <script src="/games/casino/shared/casino-fx.js"></script>
 * Bei „Animationen: Reduziert" (SpioniroUI.reducedMotion / prefers-reduced-motion)
 * passiert nichts außer dem Balance-Blitz-Verzicht – kein Konfetti, kein Wackeln.
 */
(function () {
  'use strict';

  var COLORS = ['#ffd23f', '#ff5fa2', '#3ddc84', '#3fa7ff', '#9b6bff', '#ff8f3d'];
  var STAGE_SEL = '.mn-stage,.pl-stage,.cr-stage,.tw-stage,.ch-stage,.hr-stage,.hl-stage,.dc-stage,.wh-stage,.bj-table,.ro-stage,.ro-wheel-box';

  function reduced() {
    try {
      if (window.SpioniroUI && window.SpioniroUI.reducedMotion) return !!window.SpioniroUI.reducedMotion();
    } catch (_) {}
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  var layer = null;
  function getLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div');
    layer.className = 'cz-fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    return layer;
  }

  function stageEl() { return document.querySelector(STAGE_SEL); }

  function retrigger(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, 700);
  }

  function burst(count, origin) {
    var L = getLayer();
    var ox = origin ? origin.x : window.innerWidth / 2;
    var oy = origin ? origin.y : window.innerHeight * 0.38;
    for (var i = 0; i < count; i++) {
      var p = document.createElement('i');
      p.className = 'cz-confetti' + (i % 3 === 0 ? ' round' : '');
      var ang = Math.random() * Math.PI * 2, dist = 120 + Math.random() * Math.min(window.innerWidth, 520) * 0.55;
      p.style.left = ox + 'px';
      p.style.top = oy + 'px';
      p.style.background = COLORS[i % COLORS.length];
      p.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(0) + 'px');
      p.style.setProperty('--dy', (Math.sin(ang) * dist * 0.8 + 140 + Math.random() * 120).toFixed(0) + 'px');
      p.style.setProperty('--rot', ((Math.random() - 0.5) * 900).toFixed(0) + 'deg');
      p.style.setProperty('--t', (1.0 + Math.random() * 0.8).toFixed(2) + 's');
      L.appendChild(p);
      setTimeout(function (el) { el.remove(); }, 2100, p);
    }
  }

  function floatText(text, kind, origin) {
    var L = getLayer();
    var f = document.createElement('div');
    f.className = 'cz-float' + (kind ? ' ' + kind : '');
    f.textContent = text;
    f.style.left = (origin ? origin.x : window.innerWidth / 2) + 'px';
    f.style.top = (origin ? origin.y : window.innerHeight * 0.42) + 'px';
    L.appendChild(f);
    setTimeout(function () { f.remove(); }, 1600);
  }

  function stageCenter() {
    var s = stageEl();
    if (!s) return null;
    var r = s.getBoundingClientRect();
    if (!r.width) return null;
    return { x: r.left + r.width / 2, y: Math.max(90, r.top + Math.min(r.height * 0.4, 260)) };
  }

  function flashBalance(up) {
    var b = document.getElementById('hudBalance');
    if (!b) return;
    b.classList.remove('flash-up', 'flash-down');
    void b.offsetWidth;
    b.classList.add(up ? 'flash-up' : 'flash-down');
    setTimeout(function () { b.classList.remove('flash-up', 'flash-down'); }, 950);
  }

  function onSettle(bet, payout) {
    if (document.hidden) return;
    var Bank = window.CasinoBank;
    var fmt = Bank && Bank.fmtShort ? Bank.fmtShort : function (c) { return String(Math.round(c / 100)) + ' €'; };
    var delta = payout - bet;
    var origin = stageCenter();
    if (delta > 0) {
      flashBalance(true);
      if (reduced()) return;
      var big = bet > 0 && payout >= bet * 5;
      burst(big ? 70 : 34, origin);
      floatText('+' + fmt(delta), '', origin);
      retrigger(stageEl(), 'cz-winpulse');
    } else if (delta < 0) {
      flashBalance(false);
      if (reduced()) return;
      floatText('-' + fmt(-delta), 'neg', origin);
      retrigger(stageEl(), 'cz-shake');
    } else if (bet > 0) {
      if (reduced()) return;
      floatText('±0', 'push', origin);
    }
  }

  function hookBank() {
    var Bank = window.CasinoBank;
    if (!Bank || Bank.__fxHooked || typeof Bank.settle !== 'function') return !!(Bank && Bank.__fxHooked);
    var orig = Bank.settle;
    try {
      Bank.settle = function (bet, payout) {
        var r = orig.apply(this, arguments);
        try { onSettle(Math.floor(Math.max(0, bet)), Math.floor(Math.max(0, payout))); } catch (_) {}
        return r;
      };
      Bank.__fxHooked = true;
    } catch (_) { return false; }
    return true;
  }

  // ── Zahlen hüpfen bei Änderung ─────────────────────────────────────────────
  var BUMP_SEL = '[class*="-stat-cell"] .val, #hudBalanceValue, .bj-score, .bj-bet-amount, .cr-sum-value, .ro-bet-summary b, .casino-bankpot-value, .hl-mult-display';
  var seen = new WeakMap();
  function bump(el) {
    var now = performance.now();
    var h = seen.get(el) || [];
    h = h.filter(function (t) { return now - t < 1000; });
    h.push(now);
    seen.set(el, h);
    if (h.length > 3) return;                 // Zähler, die laufend ticken (z. B. Multiplikator), nicht hüpfen lassen
    el.classList.remove('cz-bump');
    void el.offsetWidth;
    el.classList.add('cz-bump');
  }
  function watchBumps() {
    if (!window.MutationObserver) return;
    var mo = new MutationObserver(function (list) {
      if (reduced()) return;
      var done = new Set();
      list.forEach(function (m) {
        var n = m.target.nodeType === 3 ? m.target.parentElement : m.target;
        if (!n || !n.closest) return;
        var el = n.matches && n.matches(BUMP_SEL) ? n : n.closest(BUMP_SEL);
        if (el && !done.has(el)) { done.add(el); bump(el); }
      });
    });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
  }

  function init() {
    if (!hookBank()) {
      // bank.js kann nach diesem Skript initialisieren – kurz erneut versuchen
      var tries = 0, t = setInterval(function () { if (hookBank() || ++tries > 40) clearInterval(t); }, 150);
    }
    watchBumps();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();

  window.CasinoFx = { burst: burst, floatText: floatText, shake: function () { retrigger(stageEl(), 'cz-shake'); }, pulse: function () { retrigger(stageEl(), 'cz-winpulse'); } };
})();
