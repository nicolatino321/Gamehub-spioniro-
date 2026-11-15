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
