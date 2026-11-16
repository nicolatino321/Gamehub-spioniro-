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
// Ältere iPads/iPhones (iOS < 15.4) kennen crypto.randomUUID nicht – mehrere Spiele brechen sonst
// schon beim Start ab. cartoon.js lädt auf jeder Seite synchron im <head>, daher hier ergänzen.
(function () {
  try {
    const c = window.crypto;
    if (c && typeof c.randomUUID !== 'function' && typeof c.getRandomValues === 'function') {
      c.randomUUID = function () {
        const b = c.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
        const h = Array.from(b, x => (x < 16 ? '0' : '') + x.toString(16)).join('');
        return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
      };
    }
  } catch (_) {}
})();
(function () {
  'use strict';
  if (window.SpioniroUI) return;

  const KEY = 'spCartoonPrefs';
  const DEFAULTS = { motion: 'system', sound: true, volume: 0.6, pattern: true, haptics: true, pencilHints: true };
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
  if (!document.querySelector('link[href*="cartoon.css"]')) ensureLink('/cartoon.css?v=4', 'data-cartoon-css');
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
    const s = document.createElement('script'); s.src = '/icons.js?v=4'; (document.head || root).appendChild(s);
  }

  /* ---------- Übergang Hub → Spiel ----------
     Der Hub legt beim Start eines Spiels Farbe + Namen in sessionStorage ab
     (siehe launch() in index.html). Die Spielseite zeigt dieselbe Fläche sofort
     (noch vor dem ersten Bild) und blendet sie weich aus, sobald die Seite steht –
     so geht die Zoom-Animation des Hubs nahtlos ins Spiel über. */
  (function enterTransition() {
    let info = null;
    try { info = JSON.parse(sessionStorage.getItem('spioniroLaunch') || 'null'); sessionStorage.removeItem('spioniroLaunch'); } catch (_) {}
    if (!info || !info.url || Date.now() - (info.t || 0) > 5000) return;
    try { if (location.pathname.indexOf(new URL(info.url, location.href).pathname) !== 0) return; } catch (_) { return; }
    const reduced = reducedMotion();
    const st = document.createElement('style');
    st.textContent =
      '.c-enter-veil{position:fixed;inset:0;z-index:2147483000;pointer-events:none;display:grid;place-items:center;opacity:1;' +
      'transition:opacity ' + (reduced ? '.15s' : '.5s') + ' cubic-bezier(.4,0,.2,1)}' +
      '.c-enter-veil span{font:700 clamp(34px,8vw,64px) "Fredoka","Nunito",system-ui,sans-serif;color:#fff;white-space:nowrap;' +
      'text-shadow:3px 0 0 #150f2b,-3px 0 0 #150f2b,0 3px 0 #150f2b,0 -3px 0 #150f2b,0 6px 0 #150f2b;' +
      'transition:transform .45s cubic-bezier(.34,1.56,.64,1),opacity .3s ease}' +
      '.c-enter-veil.is-out{opacity:0}' +
      '.c-enter-veil.is-out span{transform:scale(1.18);opacity:0}';
    const veil = document.createElement('div');
    veil.className = 'c-enter-veil';
    veil.setAttribute('aria-hidden', 'true');
    veil.style.background = String(info.bg || '#2b2152').replace(/[;<>{}]/g, '');
    const label = document.createElement('span');
    label.textContent = String(info.name || '').slice(0, 40);
    veil.appendChild(label);
    (document.head || root).appendChild(st);
    root.appendChild(veil);
    let done = false;
    const out = () => {
      if (done) return; done = true;
      requestAnimationFrame(() => requestAnimationFrame(() => veil.classList.add('is-out')));
      setTimeout(() => { veil.remove(); st.remove(); }, 900);
    };
    // Sobald das DOM steht (kurz warten, damit die erste Darstellung fertig ist) –
    // spätestens nach 1,6 s, damit langsame Seiten nicht hängen bleiben.
    const ready = () => setTimeout(out, reduced ? 0 : 140);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
    else ready();
    setTimeout(out, 1600);
  })();

  /* ---------- Kopfleisten der Spiele markieren (.c-bar, siehe cartoon.css) ---------- */
  function markBars() {
    const sel = root.classList.contains('c-legacy') ? '.topbar,.casino-topbar,.sudoku-topbar,header.top' : '.shell>.topbar';
    document.querySelectorAll(sel).forEach(el => {
      if (el.closest('.overlay,.sheet,.c-modal,dialog,.soc-panel,.casino-overlay')) return;
      if (!el.classList.contains('c-bar') && getComputedStyle(el).position === 'static') el.classList.add('c-bar-rel');
      const up = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty('--bar-up', Math.max(0, Math.round(up)) + 'px');
      el.classList.add('c-bar');
      root.classList.add('c-has-bar');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markBars, { once: true });
  else setTimeout(markBars, 0);
  window.addEventListener('resize', () => { clearTimeout(markBars._t); markBars._t = setTimeout(markBars, 150); });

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
  // Gemeinsamer Ausgang: Tiefpass (nimmt die Schärfe) + sanfter Kompressor
  // (keine Lautstärke-Spitzen). Klingt wärmer und „dumpfer“, aber nicht matt.
  let bus = null;
  function out(a) {
    if (bus && bus.context === a) return bus;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.5;
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -22; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
    lp.connect(comp).connect(a.destination);
    bus = lp;
    return bus;
  }
  // Weicher Ton: nur Sinus/Dreieck, sanfter Ein- und Ausklang (keine Klicks).
  function tone(a, t0, freq, dur, type, vol, slideTo) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = type === 'triangle' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out(a));
    o.start(t0); o.stop(t0 + dur + 0.03);
  }
  // Gefiltertes Rauschen (Rascheln/Wusch) im Mitteltonbereich statt grellem Hochpass.
  function noise(a, t0, dur, vol, freq, q) {
    const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const env = i < len * 0.15 ? i / (len * 0.15) : 1 - (i - len * 0.15) / (len * 0.85); d[i] = (Math.random() * 2 - 1) * env; }
    const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq || 900; f.Q.value = q || 0.8;
    s.buffer = buf; g.gain.value = vol;
    s.connect(f).connect(g).connect(out(a)); s.start(t0);
  }
  const SOUNDS = {
    click: (a, t, v) => tone(a, t, 330, 0.07, 'sine', v * 0.32, 250),
    pop: (a, t, v) => tone(a, t, 280, 0.12, 'sine', v * 0.45, 480),
    flip: (a, t, v) => { noise(a, t, 0.07, v * 0.16, 1000); tone(a, t, 380, 0.07, 'triangle', v * 0.13, 520); },
    card: (a, t, v) => { noise(a, t, 0.08, v * 0.2, 750); tone(a, t + 0.015, 170, 0.09, 'sine', v * 0.3, 120); },
    draw: (a, t, v) => { noise(a, t, 0.11, v * 0.14, 1100); tone(a, t, 220, 0.11, 'sine', v * 0.2, 330); },
    whoosh: (a, t, v) => { noise(a, t, 0.34, v * 0.2, 520, 0.6); },
    error: (a, t, v) => { tone(a, t, 220, 0.13, 'triangle', v * 0.13, 200); tone(a, t + 0.13, 165, 0.2, 'triangle', v * 0.13, 150); },
    tick: (a, t, v) => tone(a, t, 620, 0.03, 'sine', v * 0.1),
    special: (a, t, v) => { [392, 494, 587].forEach((f, i) => tone(a, t + i * 0.07, f, 0.18, 'triangle', v * 0.19)); },
    uno: (a, t, v) => { [262, 330, 392, 523].forEach((f, i) => tone(a, t + i * 0.08, f, 0.24, 'triangle', v * 0.16)); },
    win: (a, t, v) => { [392, 494, 587, 784, 587, 784].forEach((f, i) => tone(a, t + i * 0.12, f, 0.3, 'triangle', v * 0.22)); },
    lose: (a, t, v) => { [330, 294, 262, 220].forEach((f, i) => tone(a, t + i * 0.17, f, 0.32, 'sine', v * 0.2)); },
    drum: (a, t, v) => { for (let i = 0; i < 10; i++) tone(a, t + i * 0.09, 95, 0.09, 'sine', v * (0.18 + i * 0.03), 65); },
    reveal: (a, t, v) => { noise(a, t, 0.4, v * 0.14, 420, 0.6); [196, 294, 392].forEach((f, i) => tone(a, t + 0.05 + i * 0.06, f, 0.5, 'triangle', v * 0.12)); },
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

  /* ---------- Warn-/Bestätigungsdialog ----------
   * SpioniroUI.confirm({ title, text, ok: 'Verlassen', cancel: 'Bleiben', tone: 'danger' | 'primary' }) → Promise<boolean>
   * Cartoon-Dialog statt window.confirm; Esc/Außenklick = Abbrechen. */
  let confirmOpen = null;
  function confirmDialog(o) {
    o = o || {};
    if (confirmOpen) return confirmOpen;
    const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const wrap = document.createElement('div');
    wrap.className = 'c-confirm';
    wrap.innerHTML = '<div class="c-confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="cConfirmT"' + (o.text ? ' aria-describedby="cConfirmP"' : '') + '>'
      + '<h2 id="cConfirmT">' + esc(o.title || 'Wirklich?') + '</h2>'
      + (o.text ? '<p id="cConfirmP">' + esc(o.text) + '</p>' : '')
      + '<div class="c-confirm-actions"><button type="button" class="c-btn ' + (o.tone === 'primary' ? 'c-btn--primary' : 'c-btn--red') + '" data-ok>' + esc(o.ok || 'Verlassen') + '</button>'
      + '<button type="button" class="c-btn c-btn--ghost" data-cancel>' + esc(o.cancel || 'Bleiben') + '</button></div></div>';
    const prevFocus = document.activeElement;
    return (confirmOpen = new Promise(resolve => {
      const done = v => {
        document.removeEventListener('keydown', onKey, true);
        wrap.classList.remove('is-on');
        setTimeout(() => wrap.remove(), 180);
        confirmOpen = null;
        try { prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true }); } catch (_) {}
        resolve(v);
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } };
      wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-cancel]')) done(false); else if (e.target.closest('[data-ok]')) done(true); });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(wrap);
      requestAnimationFrame(() => { wrap.classList.add('is-on'); const c = wrap.querySelector('[data-cancel]'); if (c) c.focus({ preventScroll: true }); });
    }));
  }

  /* Klick-Sound für alle Cartoon-Buttons (dezent) */
  document.addEventListener('pointerdown', e => {
    const b = e.target && e.target.closest && e.target.closest('.c-btn,.c-chip,.c-tab,.c-seg button,[data-c-sfx]');
    if (!b || b.disabled) return;
    sfx(b.getAttribute('data-c-sfx') || 'click');
  }, { passive: true });

  window.SpioniroUI = {
    get prefs() { return Object.assign({}, prefs); },
    setPref, reducedMotion, sfx, buzz, confetti, toast, confirm: confirmDialog,
    icon: (n, c) => (window.SpioniroIcons ? window.SpioniroIcons.svg(n, c) : ''),
    avatar: (v, c) => (window.SpioniroAvatars ? window.SpioniroAvatars.svg(v, c) : ''),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  // Rechtslinks stehen im Hub-Footer und in den Konto-Einstellungen.
  ensureLink('/legal.css?v=2', 'data-legal-css');
  // Einheitlicher Seitenrahmen: Zurück oben links, Freunde + Einstellungen oben rechts (nicht im Hub).
  if (!document.querySelector('script[src*="page-chrome.js"]')) {
    ensureLink('/page-chrome.css?v=16', 'data-page-chrome-css');
    const chrome = document.createElement('script'); chrome.src = '/page-chrome.js?v=16';
    (document.head || root).appendChild(chrome);
  }
  // Gemeinsamer, nicht blockierender Stift-Hinweis; merkt Nutzung auch auf der Startseite.
  if (!document.querySelector('script[src*="pencil-hint.js"]')) {
    ensureLink('/pencil-hint.css?v=1', 'data-pencil-hint-css');
    const hint = document.createElement('script'); hint.src = '/pencil-hint.js?v=1';
    (document.head || root).appendChild(hint);
  }
})();
