/**
 * fx.js – Block Boom: Sound (synthetisch, WebAudio), Haptik (navigator.vibrate) und Partikel (Canvas).
 *   BlockBoomFx.sound(name, level) · haptic(name) · burst(canvas, items) · unlock()
 * Einstellungen kommen vom Spiel (prefs: { sound, haptics, reduced }).
 * Mobile Browser: Audio startet erst nach der ersten Berührung (unlock), iOS Safari kennt keine Vibration.
 */
window.BlockBoomFx = (function () {
  'use strict';

  var prefs = { sound: true, haptics: true, reduced: false };
  function setPrefs(p) { Object.assign(prefs, p || {}); }

  // ── Sound ──────────────────────────────────────────────────────────────────
  // Robust gegen: Kontext noch „suspended“/„interrupted“ (iOS, Tab-Wechsel), Töne auf eingefrorener Uhr,
  // abgebrochene Töne durch einzelne Fehler und knackende/abgeschnittene Enden.
  var ctx = null, bus = null, unlocked = false, pending = [];
  function volume() {
    try { var v = window.SpioniroUI && window.SpioniroUI.prefs && window.SpioniroUI.prefs.volume; return v == null ? 0.6 : Math.max(0, Math.min(1, +v)); } catch (_) { return 0.6; }
  }
  function makeCtx() {
    if (ctx && ctx.state !== 'closed') return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (_) { try { ctx = new AC(); } catch (__) { ctx = null; return null; } }
    bus = null; unlocked = false;
    try { ctx.onstatechange = function () { if (ctx && ctx.state === 'running') flush(); }; } catch (_) {}
    return ctx;
  }
  function makeBus() {
    if (bus || !ctx) return;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3600;
    var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    var gain = ctx.createGain(); gain.gain.value = volume();
    lp.connect(comp); comp.connect(gain); gain.connect(ctx.destination);
    bus = { input: lp, gain: gain };
  }
  // Kontext sicher in den Zustand „running“ bringen (muss in einer Nutzer-Geste starten, kann später nachziehen)
  function wake() {
    if (!makeCtx()) return null;
    var p = null;
    if (ctx.state !== 'running') { try { p = ctx.resume(); } catch (_) {} }
    if (!unlocked) {
      // iOS: einmal einen stillen Puffer anspielen, damit der Ausgang wirklich offen ist
      try {
        var b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
        src.buffer = b; src.connect(ctx.destination); src.start(0); unlocked = true;
      } catch (_) {}
    }
    makeBus();
    return p;
  }
  function flush() {
    var q = pending; pending = [];
    q.forEach(function (it) { if (Date.now() - it.at < 600) play(it.name, it.level); });
  }
  function unlock() { if (prefs.sound) wake(); }
  function tone(t0, freq, dur, type, vol, slideTo) {
    try {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      var attack = Math.min(0.012, dur * 0.25), v = Math.max(0.0002, vol);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(v, t0 + attack);
      g.gain.setValueAtTime(v, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(bus.input);
      o.start(t0); o.stop(t0 + dur + 0.08);       // genug Auslauf, damit nichts abgeschnitten klingt
    } catch (_) {}
  }
  function thump(t0, vol) {
    try {
      var len = Math.floor(ctx.sampleRate * 0.06), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = vol;
      s.buffer = buf; s.connect(f); f.connect(g); g.connect(bus.input); s.start(t0);
    } catch (_) {}
  }
  var NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1567.98];
  var SOUNDS = {
    pick: function (t) { tone(t, 420, 0.06, 'sine', 0.12, 560); },
    place: function (t) { thump(t, 0.35); tone(t, 196, 0.09, 'triangle', 0.22, 150); },
    invalid: function (t) { tone(t, 200, 0.1, 'triangle', 0.12, 170); },
    clear: function (t, lv) {
      var n = Math.max(1, lv || 1);
      for (var i = 0; i < Math.min(n + 1, 5); i++) tone(t + i * 0.045, NOTES[i + Math.min(n - 1, 3)], 0.22, 'triangle', 0.14);
      tone(t, 1600, 0.25, 'sine', 0.04, 2400);
    },
    combo: function (t, lv) {
      var base = Math.min(lv || 2, 8);
      for (var i = 0; i < 3; i++) tone(t + i * 0.06, NOTES[Math.min(base + i - 1, NOTES.length - 1)] * 1.0, 0.2, 'triangle', 0.13);
    },
    perfect: function (t) { [0, 2, 4, 5, 7].forEach(function (k, i) { tone(t + i * 0.07, NOTES[k] || 1568, 0.32, 'triangle', 0.15); }); },
    record: function (t) { [392, 523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone(t + i * 0.09, f, 0.36, 'triangle', 0.16); }); },
    gameover: function (t) { [392, 349.23, 311.13, 261.63].forEach(function (f, i) { tone(t + i * 0.16, f, 0.34, 'sine', 0.17); }); },
    newhand: function (t) { tone(t, 660, 0.07, 'sine', 0.07, 880); tone(t + 0.05, 880, 0.08, 'sine', 0.06, 990); },
  };
  function play(name, level) {
    if (!ctx || !bus) return;
    try { bus.gain.gain.value = volume(); } catch (_) {}
    var t = ctx.currentTime + 0.01;
    try { SOUNDS[name](t, level); } catch (_) {}
  }
  function sound(name, level) {
    if (!prefs.sound || !SOUNDS[name]) return;
    var p = wake();
    if (!ctx) return;
    if (ctx.state === 'running') { play(name, level); return; }
    // Noch nicht bereit (iOS / Tab wieder offen): kurz vormerken und abspielen, sobald der Kontext läuft
    pending.push({ name: name, level: level, at: Date.now() });
    if (pending.length > 8) pending.shift();
    if (p && p.then) p.then(flush, function () {});
  }
  // Nach Tab-Wechsel / Rückkehr aus dem Hintergrund Audio wieder öffnen
  document.addEventListener('visibilitychange', function () { if (!document.hidden && prefs.sound && ctx && ctx.state !== 'running') { try { ctx.resume(); } catch (_) {} } });
  window.addEventListener('pageshow', function () { if (prefs.sound && ctx && ctx.state !== 'running') { try { ctx.resume(); } catch (_) {} } });
  ['pointerdown', 'touchend', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { if (prefs.sound && (!ctx || ctx.state !== 'running')) wake(); }, { passive: true, capture: true }); });

  // ── Haptik ─────────────────────────────────────────────────────────────────
  var PATTERNS = { pick: 8, place: 14, invalid: [12, 40, 12], clear: [18, 30, 24], combo: [20, 30, 20, 30, 28], record: [30, 40, 30, 40, 60], gameover: [60, 60, 90] };
  function haptic(name) {
    if (!prefs.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(PATTERNS[name] || 10); } catch (_) {}
  }

  // ── Partikel (Canvas über dem Spielfeld) ───────────────────────────────────
  var parts = [], raf = 0, cv = null, c2d = null, dpr = 1, off = { x: 0, y: 0 };
  function attach(canvas) { cv = canvas; c2d = canvas.getContext('2d'); resize(); }
  function resize() {
    if (!cv) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    var r = cv.getBoundingClientRect(), pr = cv.parentNode.getBoundingClientRect();
    off.x = pr.left - r.left; off.y = pr.top - r.top;      // Canvas ragt über das Feld hinaus
    cv.width = Math.max(1, Math.round(r.width * dpr));
    cv.height = Math.max(1, Math.round(r.height * dpr));
  }
  // items: [{ x, y, color, size }] in CSS-Pixeln relativ zum Canvas
  function burst(items, strength) {
    if (!cv || prefs.reduced) return;
    var per = strength > 2 ? 7 : strength > 1 ? 6 : 5;
    var max = 360 - parts.length;
    for (var i = 0; i < items.length && max > 0; i++) {
      var it = items[i];
      for (var k = 0; k < per && max > 0; k++, max--) {
        var a = Math.random() * Math.PI * 2, sp = (1.4 + Math.random() * 3.2) * (1 + 0.15 * (strength || 1));
        parts.push({
          x: off.x + it.x + (Math.random() - 0.5) * it.size * 0.6, y: off.y + it.y + (Math.random() - 0.5) * it.size * 0.6,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.8, life: 0, ttl: 34 + Math.random() * 26,
          s: it.size * (0.12 + Math.random() * 0.16), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
          color: it.color, sq: Math.random() < 0.7,
        });
      }
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  var last = 0;
  function tick(now) {
    var dt = last ? Math.min(2.5, (now - last) / 16.67) : 1; last = now;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    c2d.clearRect(0, 0, cv.width / dpr, cv.height / dpr);
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.16 * dt; p.vx *= Math.pow(0.985, dt); p.rot += p.vr * dt;
      if (p.life >= p.ttl) { parts.splice(i, 1); continue; }
      var k = 1 - p.life / p.ttl;
      c2d.globalAlpha = Math.min(1, k * 1.4);
      c2d.fillStyle = p.color;
      if (p.sq) {
        c2d.save(); c2d.translate(p.x, p.y); c2d.rotate(p.rot);
        c2d.fillRect(-p.s / 2, -p.s / 2, p.s, p.s); c2d.restore();
      } else {
        c2d.beginPath(); c2d.arc(p.x, p.y, p.s * 0.45, 0, 6.283); c2d.fill();
      }
    }
    c2d.globalAlpha = 1;
    if (parts.length) raf = requestAnimationFrame(tick);
    else { raf = 0; last = 0; c2d.clearRect(0, 0, cv.width, cv.height); }
  }

  return { setPrefs: setPrefs, sound: sound, haptic: haptic, unlock: unlock, attach: attach, resize: resize, burst: burst, get prefs() { return Object.assign({}, prefs); } };
})();
