/**
 * online-gate.js – Online-Modi nur mit Account.
 *
 *   SpioniroOnlineGate.protect('#btnOnline, #btnHost', { inputs: '#joinCode' })
 *     Ohne Konto werden die Elemente ausgegraut (bleiben antippbar). Ein Tipp
 *     (oder Enter im Eingabefeld) zeigt „Du brauchst einen Account" mit
 *     Anmelden/Registrieren; nach erfolgreicher Anmeldung wird der ursprüngliche
 *     Klick automatisch wiederholt → es geht direkt dorthin weiter.
 *
 *   SpioniroOnlineGate.run(fn, { invite: true })
 *     Für Einladungslinks (?join=…): mit Konto sofort fn(), sonst erst Hinweis,
 *     nach Anmeldung fn().
 *
 * Offline-Spielen bleibt ohne Konto möglich (nur die registrierten Online-
 * Einstiege sind betroffen). Muss vor dem Spielskript geladen werden; wartet
 * selbst, bis account.js / account-ui.js bereit sind.
 */
window.SpioniroOnlineGate = (function () {
  'use strict';

  const selectors = [];
  const inputSelectors = [];
  let bypass = false;           // true während des Wiederholungs-Klicks nach dem Login
  let bound = false;

  const TEXT = 'Online spielen geht nur mit Konto. Offline kannst du weiterhin ohne Anmeldung spielen.';
  const INVITE_TEXT = 'Du wurdest in eine Online-Lobby eingeladen. Melde dich an oder registriere dich – danach geht es direkt in die Lobby.';

  const t0 = Date.now();
  function acc() { return window.SpioniroAccount; }
  // Gespeicherte Zugangsdaten vorhanden, Login aber (noch) nicht wiederhergestellt?
  function credsPending() {
    const a = acc();
    try { return !!(a && a.getUsername && a.getCode && a.getUsername() && a.getCode() && !a.isLoggedIn()); } catch (_) { return false; }
  }
  // Entscheidung erst, wenn account.js den Login wiederhergestellt hat: Das passiert
  // bei DOMContentLoaded (Cache) bzw. nach dem Server-Login (max. 5 s abwarten).
  function ready() {
    if (!(acc() && typeof acc().isLoggedIn === 'function')) return false;
    if (document.readyState === 'loading') return false;
    if (credsPending() && Date.now() - t0 < 5000) return false;
    return true;
  }
  function loggedIn() { return ready() && !!acc().isLoggedIn(); }
  function sel() { return selectors.join(','); }
  function inSel() { return inputSelectors.join(','); }

  function css() {
    if (document.getElementById('og-css')) return;
    const s = document.createElement('style');
    s.id = 'og-css';
    s.textContent = `
      .og-locked{filter:grayscale(1) saturate(.2);opacity:.55;cursor:not-allowed!important;position:relative}
      .og-locked:hover,.og-locked:active{transform:none!important}
      input.og-locked{cursor:text!important}
      .og-note{display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 0 0;font:800 13px/1.3 var(--c-font,'Nunito',system-ui,sans-serif);color:var(--c-muted,#c8bdec);text-align:center}
      .og-note svg{width:16px;height:16px;flex:0 0 auto}
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  // Ausgrauen/aktivieren je nach Login-Zustand.
  function mark() {
    if (!selectors.length && !inputSelectors.length) return;
    const locked = ready() && !loggedIn();
    const all = [sel(), inSel()].filter(Boolean).join(',');
    document.querySelectorAll(all).forEach(el => {
      el.classList.toggle('og-locked', locked);
      if (locked) {
        el.setAttribute('aria-disabled', 'true');
        if (!el.dataset.ogTitle) el.dataset.ogTitle = el.getAttribute('title') || '';
        el.setAttribute('title', 'Nur mit Account – tippen zum Anmelden');
      } else if (el.dataset.ogTitle !== undefined) {
        el.removeAttribute('aria-disabled');
        if (el.dataset.ogTitle) el.setAttribute('title', el.dataset.ogTitle); else el.removeAttribute('title');
        delete el.dataset.ogTitle;
      }
    });
  }

  function whenReady(fn, tries) {
    if (ready()) { fn(); return; }
    if ((tries || 0) > 100) { fn(); return; }        // nach ~8 s ohne account.js: trotzdem entscheiden
    setTimeout(() => whenReady(fn, (tries || 0) + 1), 80);
  }

  function ask(onSuccess, invite) {
    const ui = window.SpioniroAccountUI;
    const opts = { title: 'Du brauchst einen Account', text: invite ? INVITE_TEXT : TEXT, onSuccess };
    if (ui && typeof ui.requireAccount === 'function') { ui.requireAccount(opts); return; }
    if (ui && typeof ui.openLogin === 'function') { ui.openLogin({ onSuccess }); return; }
    alert('Du brauchst einen Account, um online zu spielen.');
  }

  function retry(el) {
    bypass = true;
    try {
      if (el.matches && el.matches(inSel())) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      } else el.click();
    } finally { bypass = false; }
  }

  function intercept(e, el) {
    e.preventDefault();
    e.stopImmediatePropagation();
    const go = () => {
      if (loggedIn()) { retry(el); return; }
      ask(() => setTimeout(() => { mark(); if (el.isConnected) retry(el); }, 60), false);
    };
    whenReady(go);
  }

  function bind() {
    if (bound) return;
    bound = true;
    css();
    // Capture-Phase: läuft vor den Klick-Handlern des Spiels.
    document.addEventListener('click', e => {
      if (bypass || !selectors.length) return;
      const el = e.target && e.target.closest ? e.target.closest(sel()) : null;
      if (!el || loggedIn()) return;
      intercept(e, el);
    }, true);
    document.addEventListener('keydown', e => {
      if (bypass || e.key !== 'Enter' || !inputSelectors.length) return;
      const el = e.target && e.target.closest ? e.target.closest(inSel()) : null;
      if (!el || loggedIn()) return;
      intercept(e, el);
    }, true);
    // Login-Wechsel → Optik aktualisieren.
    whenReady(() => {
      mark();
      if (acc() && typeof acc().onChange === 'function') acc().onChange(() => setTimeout(mark, 0));
    });
    if (window.MutationObserver) {
      let t = 0;
      new MutationObserver(() => { if (!t) t = setTimeout(() => { t = 0; mark(); }, 120); })
        .observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  function protect(selector, opts) {
    if (selector) String(selector).split(',').map(s => s.trim()).filter(Boolean).forEach(s => { if (!selectors.includes(s)) selectors.push(s); });
    if (opts && opts.inputs) String(opts.inputs).split(',').map(s => s.trim()).filter(Boolean).forEach(s => { if (!inputSelectors.includes(s)) inputSelectors.push(s); });
    bind();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mark, { once: true });
    else mark();
  }

  // Einladungslinks: erst nach Login ausführen.
  function run(fn, opts) {
    whenReady(() => {
      if (loggedIn()) { fn(); return; }
      ask(() => setTimeout(() => { mark(); fn(); }, 60), !opts || opts.invite !== false);
    });
  }

  return { protect, run, isLoggedIn: loggedIn, refresh: mark };
})();
