/**
 * cartoon.js – gemeinsame Laufzeit des Cartoon-Design-Systems.
 *
 *   window.SpioniroUI.prefs            – aktuelle Einstellungen (Kopie)
 *   window.SpioniroUI.setPref(k, v)    – Einstellung speichern + anwenden
 *   window.SpioniroUI.reducedMotion()  – true, wenn weniger Animationen gewünscht
 *   window.SpioniroUI.sfx(name)        – kurzer Soundeffekt (WebAudio, ohne Dateien)
 *   window.SpioniroUI.confetti(n)      – Konfetti-Regen
 *   window.SpioniroUI.toast(text)      – kleiner Hinweis unten
 *   window.SpioniroUI.onChange(fn)     – fn(prefs) bei Änderungen
 *
 * Wird über theme-guard.js auf jeder Seite nachgeladen und lädt selbst
 * cartoon.css + Google Fonts (Fredoka/Nunito), falls noch nicht vorhanden.
 */
(function () {
  'use strict';
  if (window.SpioniroUI) return;

  const KEY = 'spCartoonPrefs';
  const DEFAULTS = { motion: 'system', sound: true, volume: 0.6, pattern: true, haptics: true };
  const root = document.documentElement;
  const listeners = new Set();

  function load() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (_) { return Object.assign({}, DEFAULTS); }
  }
  let prefs = load();

  const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reducedMotion() {
    if (prefs.motion === 'reduced') return true;
    if (prefs.motion === 'full') return false;
    return !!(mq && mq.matches);
  }
  function apply() {
    root.classList.toggle('c-reduce-motion', prefs.motion === 'reduced');
    root.classList.toggle('c-full-motion', prefs.motion === 'full');
    root.classList.toggle('c-no-pattern', !prefs.pattern);
  }
  function setPref(k, v) {
    prefs[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (_) {}
    apply();
    listeners.forEach(fn => { try { fn(Object.assign({}, prefs)); } catch (_) {} });
  }
  apply();
  if (mq && mq.addEventListener) mq.addEventListener('change', apply);
  window.addEventListener('storage', e => { if (e.key === KEY) { prefs = load(); apply(); } });

  /* CSS + Fonts sicherstellen */
  function ensureLink(href, attr) {
    if (document.querySelector('link[' + attr + ']')) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href; l.setAttribute(attr, '');
    (document.head || document.documentElement).appendChild(l);
  }
  // Schriften sind selbst gehostet (@font-face in cartoon.css) – keine Google-Fonts mehr.
  if (!document.querySelector('link[href*="cartoon.css"]')) ensureLink('/cartoon.css?v=2', 'data-cartoon-css');
  // Seiten mit eigenem Cartoon-Layout markieren <html data-c-native>. Alle anderen
  // bekommen die Design-Brücke (cartoon-legacy.css), die alte Komponenten umstylt.
  if (!root.hasAttribute('data-c-native')) {
    root.classList.add('c-legacy');
    if (!document.querySelector('link[href*="cartoon-legacy.css"]')) ensureLink('/cartoon-legacy.css?v=1', 'data-cartoon-legacy');
  }
  // Doppeltipp-/Pinch-Zoom-Schutz (iOS) auf JEDER Seite – ohne schnelle Taps zu verschlucken
  // Erst nach dem Parsen prüfen, ob die Seite no-zoom.js schon selbst einbindet.
  const ensureNoZoom = () => {
    if (window.__noZoomInit || document.querySelector('script[src*="no-zoom.js"]')) return;
    const z = document.createElement('script'); z.src = '/no-zoom.js?v=2'; (document.head || root).appendChild(z);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureNoZoom, { once: true });
  else ensureNoZoom();
  // Eigene SVG-Icons/Avatare + Emoji-Ersetzer
  if (!window.SpioniroIcons && !document.querySelector('script[src*="icons.js"]')) {
    const s = document.createElement('script'); s.src = '/icons.js?v=1'; (document.head || root).appendChild(s);
  }

  /* ---------- Sound (synthetisch, keine Dateien nötig) ---------- */
  let ctx = null;
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (_) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function tone(a, t0, freq, dur, type, vol, slideTo) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(a, t0, dur, vol, hp) {
    const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = hp || 1200;
    s.buffer = buf; g.gain.value = vol;
    s.connect(f).connect(g).connect(a.destination); s.start(t0);
  }
  const SOUNDS = {
    click: (a, t, v) => tone(a, t, 520, 0.07, 'triangle', v * 0.5, 380),
    pop: (a, t, v) => tone(a, t, 380, 0.12, 'sine', v * 0.7, 900),
    flip: (a, t, v) => { noise(a, t, 0.07, v * 0.25, 2200); tone(a, t, 700, 0.06, 'triangle', v * 0.25, 1100); },
    card: (a, t, v) => { noise(a, t, 0.09, v * 0.35, 1600); tone(a, t + 0.02, 240, 0.08, 'sine', v * 0.35, 160); },
    draw: (a, t, v) => { noise(a, t, 0.12, v * 0.22, 3000); tone(a, t, 300, 0.12, 'sine', v * 0.25, 600); },
    whoosh: (a, t, v) => { noise(a, t, 0.32, v * 0.3, 700); },
    error: (a, t, v) => { tone(a, t, 220, 0.12, 'square', v * 0.18); tone(a, t + 0.12, 160, 0.18, 'square', v * 0.18); },
    tick: (a, t, v) => tone(a, t, 1200, 0.03, 'square', v * 0.12),
    special: (a, t, v) => { [523, 659, 784].forEach((f, i) => tone(a, t + i * 0.06, f, 0.14, 'triangle', v * 0.35)); },
    uno: (a, t, v) => { [392, 523, 659, 784, 1046].forEach((f, i) => tone(a, t + i * 0.07, f, 0.22, 'square', v * 0.18)); },
    win: (a, t, v) => { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(a, t + i * 0.11, f, 0.26, 'triangle', v * 0.4)); },
    lose: (a, t, v) => { [392, 349, 311, 262].forEach((f, i) => tone(a, t + i * 0.16, f, 0.3, 'triangle', v * 0.35)); },
    drum: (a, t, v) => { for (let i = 0; i < 10; i++) tone(a, t + i * 0.09, 110, 0.08, 'sine', v * (0.25 + i * 0.05), 70); },
    reveal: (a, t, v) => { noise(a, t, 0.4, v * 0.25, 500); [262, 392, 523].forEach((f, i) => tone(a, t + 0.05 + i * 0.05, f, 0.5, 'sawtooth', v * 0.12)); },
  };
  function sfx(name) {
    if (!prefs.sound) return;
    const fn = SOUNDS[name]; if (!fn) return;
    const a = audio(); if (!a) return;
    try { fn(a, a.currentTime + 0.005, Math.max(0, Math.min(1, Number(prefs.volume) || 0))); } catch (_) {}
  }
  function buzz(pattern) {
    if (!prefs.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(pattern || 12); } catch (_) {}
  }

  /* ---------- Konfetti ---------- */
  const COLORS = ['#ff5fa2', '#ffd23f', '#3ddc84', '#3fa7ff', '#9b6bff', '#ff8f3d', '#2ee6c9'];
  function confetti(count) {
    if (reducedMotion() || !document.body) return;
    const layer = document.createElement('div');
    layer.className = 'c-confetti-layer';
    const n = Math.min(count || 70, 140);
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.left = (Math.random() * 100) + 'vw';
      p.style.background = COLORS[i % COLORS.length];
      p.style.setProperty('--dx', ((Math.random() - 0.5) * 30) + 'vw');
      p.style.setProperty('--rot', ((Math.random() - 0.5) * 1440) + 'deg');
      p.style.setProperty('--dur', (1.8 + Math.random() * 1.6) + 's');
      p.style.animationDelay = (Math.random() * 0.5) + 's';
      if (i % 3 === 0) p.style.borderRadius = '50%';
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 4200);
  }

  /* ---------- Toast ---------- */
  let toastEl = null, toastTimer = 0;
  function toast(text, ms) {
    if (!document.body) return;
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'c-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = text;
    requestAnimationFrame(() => toastEl.classList.add('is-on'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), ms || 2200);
  }

  /* Klick-Sound für alle Cartoon-Buttons (dezent) */
  document.addEventListener('pointerdown', e => {
    const b = e.target && e.target.closest && e.target.closest('.c-btn,.c-chip,.c-tab,.c-seg button,[data-c-sfx]');
    if (!b || b.disabled) return;
    sfx(b.getAttribute('data-c-sfx') || 'click');
  }, { passive: true });

  window.SpioniroUI = {
    get prefs() { return Object.assign({}, prefs); },
    setPref, reducedMotion, sfx, buzz, confetti, toast,
    icon: (n, c) => (window.SpioniroIcons ? window.SpioniroIcons.svg(n, c) : ''),
    avatar: (v, c) => (window.SpioniroAvatars ? window.SpioniroAvatars.svg(v, c) : ''),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
})();
