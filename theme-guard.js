/**
 * theme-guard.js – Hellmodus temporär deaktiviert.
 *
 * Während der Hellmodus überarbeitet wird, soll niemand mehr versehentlich
 * in den Hellmodus wechseln. Der Schalter bleibt sichtbar, ist aber
 * ausgegraut. Klick zeigt einen Hinweis "in Bearbeitung".
 *
 * Was passiert:
 *   1. Falls localStorage 'spyMode' auf 'light' steht → wird auf 'dark'
 *      umgestellt und 'spyTheme' entsprechend angepasst.
 *   2. Alle Buttons mit data-mode="light" werden visuell als deaktiviert
 *      markiert (.theme-disabled). Click wird abgefangen und ein kleiner
 *      Toast/Alert erscheint.
 *   3. MutationObserver fängt Buttons, die später (z.B. dynamisch) ins
 *      DOM kommen.
 *
 * Eingebunden via <script src="/theme-guard.js"></script> – einmal pro Seite.
 */
(function () {
  'use strict';

  // Black-Theme wurde entfernt: wer es aktiviert hatte, fällt automatisch auf
  // das Standard-Theme zurück (vor allen Seiten-Skripten, die spyTheme lesen).
  try {
    if (localStorage.getItem('spyFamily') === 'black' || localStorage.getItem('spyTheme') === 'black') {
      localStorage.setItem('spyFamily', 'neutral');
      localStorage.setItem('spyTheme', 'dark');
      localStorage.setItem('spyMode', 'dark');
    }
    if (document.documentElement.getAttribute('data-theme') === 'black') {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  } catch (_) {}
  window.__SPIONIRO_BLACK_REQUESTED__ = false;

  // Shared, additive platform features. The monochrome theme is global;
  // private background images are rendered only on the homepage.
  try {
    if (!document.querySelector('link[data-platform-features]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = '/platform-features.css?v=4';
      css.setAttribute('data-platform-features', '');
      (document.head || document.documentElement).appendChild(css);
    }
    if (!document.querySelector('script[data-platform-features]')) {
      const js = document.createElement('script');
      js.src = '/platform-features.js?v=3';
      js.defer = true;
      js.setAttribute('data-platform-features', '');
      (document.head || document.documentElement).appendChild(js);
    }
  } catch (_) {}

  // Cartoon-Design-System (Tokens, Komponenten, Sounds, weniger Animationen)
  // global bereitstellen. cartoon.js lädt cartoon.css + Fonts selbst nach.
  try {
    if (!window.SpioniroUI && !document.querySelector('script[data-cartoon]')) {
      const cj = document.createElement('script');
      cj.src = '/cartoon.js?v=16';
      cj.setAttribute('data-cartoon', '');
      (document.head || document.documentElement).appendChild(cj);
    }
  } catch (_) {}

  // Update-Hinweis-Skript auf jeder Seite nachladen. theme-guard.js liegt
  // auf allen Seiten, deshalb ist das der zentrale Ort, um den
  // Update-Banner überall (auch bei Direktaufruf von Casino-Links)
  // verfügbar zu machen, ohne 22 HTML-Dateien anzufassen.
  try {
    if (!document.querySelector('script[data-update-notify]')) {
      var un = document.createElement('script');
      un.src = '/update-notify.js?v=2';
      un.defer = true;
      un.setAttribute('data-update-notify', '');
      (document.head || document.documentElement).appendChild(un);
    }
  } catch (_) {}

  const FAMILY_TO_DARK = {
    'light': 'dark',
    'pastel': 'pastel-dark',
    'mint': 'mint-dark',
    'peach': 'peach-dark',
    'sky': 'sky-dark',
  };

  // 1. Force-Migration: wenn aktuell Hellmodus aktiv ist → auf Dunkel zwingen
  try {
    const mode = localStorage.getItem('spyMode');
    if (mode === 'light') {
      localStorage.setItem('spyMode', 'dark');
      const family = localStorage.getItem('spyFamily') || 'neutral';
      const fallbackDark = family === 'neutral' ? 'dark' : (family + '-dark');
      localStorage.setItem('spyTheme', fallbackDark);
    }
    // Falls spyTheme noch auf eine Hell-Variante zeigt (legacy), auch fixen
    const theme = localStorage.getItem('spyTheme');
    if (theme && FAMILY_TO_DARK[theme]) {
      localStorage.setItem('spyTheme', FAMILY_TO_DARK[theme]);
      localStorage.setItem('spyMode', 'dark');
    }
    // data-theme direkt auf html anwenden, falls Seite es noch nicht tat
    const cur = document.documentElement.getAttribute('data-theme');
    if (cur && FAMILY_TO_DARK[cur]) {
      document.documentElement.setAttribute('data-theme', FAMILY_TO_DARK[cur]);
    }
  } catch (_) {}

  // 2. CSS für deaktivierte Buttons injizieren
  const style = document.createElement('style');
  style.textContent = `
    [data-mode="light"]{
      opacity:.45 !important;
      cursor:not-allowed !important;
      filter:grayscale(60%);
      position:relative;
    }
    [data-mode="light"]:hover,[data-mode="light"]:active{
      background:transparent !important;
      color:inherit !important;
      box-shadow:none !important;
      transform:none !important;
    }
    .__theme-toast{
      position:fixed;left:50%;bottom:24px;transform:translateX(-50%);
      background:#1c1c28;color:#ededf5;border:1px solid rgba(255,255,255,.18);
      padding:12px 18px;border-radius:999px;
      font-family:'DM Sans',system-ui,sans-serif;font-weight:600;font-size:14px;
      box-shadow:0 12px 32px rgba(0,0,0,.4);
      z-index:99999;opacity:0;transition:opacity .2s;pointer-events:none;
      max-width:90vw;text-align:center;
    }
    .__theme-toast.show{opacity:1}
  `;
  document.head.appendChild(style);

  // 3. Toast-Helper (eigener, weil jede Seite ihren eigenen Toast-Style hat)
  let toastEl = null, toastTimer = 0;
  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = '__theme-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    requestAnimationFrame(() => toastEl.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  // 4. Click-Handler delegiert, damit auch nachgeladene Buttons greifen
  document.addEventListener('click', function (e) {
    const btn = e.target && e.target.closest && e.target.closest('[data-mode="light"]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    showToast('Hellmodus ist in Bearbeitung');
  }, true);
})();
