/* Nur auf yountis.de (auf allen anderen Domains passiert hier nichts): Dieselbe Website mit
 * Yountis-Titel, -Icon und -Beschreibung im Browser. Steht in privacy.js, weil diese Datei auf
 * jeder öffentlichen Seite früh im <head> lädt. Startseite „/“ von yountis.de: /yountis.
 */
(function () {
  'use strict';
  if (!/^(www\.)?yountis\.de$/.test(location.hostname)) return;
  // Jeder neue Besuch beginnt auf der Lernseite: Spioniro-Seiten sind nur offen, wenn man in
  // diesem Tab über das Zahnrad gekommen ist (yt_spiele) und sich innerhalb von yountis.de bewegt.
  // Direkt eingegebene oder von außen geöffnete Adressen gehen zur Lernseite; das Ziel bleibt
  // gemerkt (yt_ziel), damit z. B. Einladungslinks nach dem Zahnrad im richtigen Raum landen.
  try {
    const internal = document.referrer.indexOf(location.origin + '/') === 0;
    if (!internal || sessionStorage.getItem('yt_spiele') !== '1') {
      sessionStorage.removeItem('yt_spiele');
      sessionStorage.setItem('yt_ziel', location.pathname + location.search + location.hash);
      document.documentElement.style.visibility = 'hidden';
      location.replace('/');
      return;
    }
  } catch (_) {} // ohne sessionStorage keine Sperre, sonst wären die Spiele unerreichbar
  // Der Hub wird unter /spiele ausgeliefert; Adresszeile und Skripte sollen „/“ sehen.
  if (location.pathname === '/spiele') history.replaceState(history.state, '', '/' + location.search + location.hash);
  const TITLE = 'Yountis – Lernkarten erstellen und üben';
  const META = {
    'description': 'Yountis Lernportal: Lernkarten für die Schule erstellen, in Stapeln sammeln und üben.',
    'application-name': 'Yountis',
    'apple-mobile-web-app-title': 'Yountis',
    'theme-color': '#1d4f91',
  };
  const ICONS = [
    ['link[rel~="icon"][sizes="32x32"], link[rel~="icon"][sizes="16x16"], link[rel="shortcut icon"]', '/yountis/favicon-32.png'],
    ['link[rel="icon"]:not([sizes]), link[rel="mask-icon"]', '/yountis/favicon.svg'],
    ['link[rel="apple-touch-icon"]', '/yountis/apple-touch-icon.png'],
  ];
  const set = (element, name, value) => { if (element.getAttribute(name) !== value) element.setAttribute(name, value); };
  function disguise() {
    const head = document.head;
    head.querySelectorAll(':scope > title').forEach(title => { if (title.textContent !== TITLE) title.textContent = TITLE; });
    head.querySelectorAll('meta[name]').forEach(meta => { const value = META[meta.getAttribute('name')]; if (value) set(meta, 'content', value); });
    ICONS.forEach(([selector, href]) => head.querySelectorAll(selector).forEach(link => {
      set(link, 'href', href);
      if (href.endsWith('.png')) set(link, 'type', 'image/png');
    }));
    head.querySelectorAll('link[rel="canonical"]').forEach(link => link.remove());
  }
  new MutationObserver(disguise).observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['content', 'href'] });
  disguise();
})();
/* Kein Cookie-Fenster. Optionale Funktionen bleiben deaktiviert.
 * Entfernt frühere Freigaben und Offline-Dateien, ohne Konten oder Spielstände zu löschen.
 */
(function () {
  'use strict';
  if (window.SpioniroPrivacy) return;
  window.SpioniroPrivacy = Object.freeze({ allows: () => false });
  function clearChoice() { try { localStorage.removeItem('spioniroPrivacyChoice'); } catch (_) {} }
  function disableOfflinePermission() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('spioniro-privacy', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('choices');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('choices', 'readwrite');
        tx.objectStore('choices').put({ offline: false, until: 0 }, 'offline');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }
  async function cleanup() {
    clearChoice();
    document.dispatchEvent(new CustomEvent('spioniro:privacy-change', { detail: { onlineCounter: false, offline: false } }));
    try { await disableOfflinePermission(); } catch (_) {}
    try {
      if ('serviceWorker' in navigator) for (const registration of await navigator.serviceWorker.getRegistrations()) {
        const workers = [registration.active, registration.waiting, registration.installing].filter(Boolean);
        if (!workers.some(worker => new URL(worker.scriptURL).origin === location.origin && new URL(worker.scriptURL).pathname === '/sw.js')) continue;
        workers.forEach(worker => worker.postMessage('PRIVACY_DISABLE_OFFLINE'));
        await registration.unregister();
      }
    } catch (_) {}
    try { if (window.caches) await Promise.all((await caches.keys()).filter(key => key.startsWith('spy-platform-')).map(key => caches.delete(key))); } catch (_) {}
  }
  clearChoice();
  window.addEventListener('storage', event => { if (event.key === 'spioniroPrivacyChoice' || event.key === null) cleanup(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cleanup, { once: true }); else cleanup();
})();
