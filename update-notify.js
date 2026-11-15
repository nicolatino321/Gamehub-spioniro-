/**
 * update-notify.js – Update-Hinweis für die gesamte Plattform.
 *
 * Ziel: Sobald eine neue Version (= neuer Service Worker) bereitsteht, soll
 * auf JEDER Seite ein Banner erscheinen ("Es gibt ein Update – jetzt
 * aktualisieren"). Das gilt auch, wenn man eine Unterseite (z.B. das Casino
 * oder einen direkten Casino-Link) als Erstes öffnet.
 *
 * Warum hier zentral?
 *   Der Service Worker hat scope "/" und kontrolliert damit alle Seiten.
 *   Bisher haben aber nur einige Seiten (Hub, Spioniro, Uno) den SW per
 *   register() überhaupt registriert – Casino & Co. verließen sich darauf,
 *   dass der Hub vorher besucht wurde. Wer direkt auf einen Casino-Link ging,
 *   bekam nie ein Update geprüft. Dieses Skript:
 *     1. beobachtet den von privacy.js nach Offline-Auswahl registrierten SW,
 *     2. erkennt eine wartende neue Version (updatefound / waiting),
 *     3. zeigt ein Banner und aktiviert beim Klick die neue Version
 *        (postMessage 'SKIP_WAITING') + lädt die Seite neu.
 *
 * Eingebunden via theme-guard.js (das auf allen Seiten liegt), damit nicht
 * 22 HTML-Dateien einzeln angefasst werden müssen.
 */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;
  // Nur einmal initialisieren, auch wenn das Skript versehentlich doppelt lädt.
  if (window.__updateNotifyInit) return;
  window.__updateNotifyInit = true;

  // ---------------------------------------------------------------------------
  // Banner-UI
  // ---------------------------------------------------------------------------
  let bannerEl = null;
  let reloading = false;

  function injectStyle() {
    if (document.getElementById('__update-notify-style')) return;
    const style = document.createElement('style');
    style.id = '__update-notify-style';
    style.textContent = `
      .__update-banner{
        position:fixed;left:50%;top:0;transform:translate(-50%,-120%);
        margin-top:calc(env(safe-area-inset-top,0px) + 10px);
        display:flex;align-items:center;gap:12px;
        max-width:min(560px,calc(100vw - 24px));
        padding:12px 14px 12px 18px;
        background:var(--surface2,#1c1c28);
        color:var(--ink,#ededf5);
        border:1px solid var(--border2,rgba(255,255,255,.18));
        border-radius:16px;
        font-family:'DM Sans',system-ui,sans-serif;
        box-shadow:0 16px 40px rgba(0,0,0,.45);
        z-index:2147483647;
        transition:transform .35s cubic-bezier(.22,1,.36,1),opacity .25s;
        opacity:0;
      }
      .__update-banner.show{transform:translate(-50%,0);opacity:1}
      .__update-banner .__ub-icon{
        flex:0 0 auto;width:30px;height:30px;display:grid;place-items:center;
        border-radius:50%;
        background:color-mix(in srgb, var(--accent,#7c5cfc) 22%, transparent);
        font-size:16px;line-height:1;
      }
      .__update-banner .__ub-text{flex:1 1 auto;min-width:0;line-height:1.3}
      .__update-banner .__ub-title{font-weight:700;font-size:14px}
      .__update-banner .__ub-sub{font-size:12px;color:var(--muted,#7878a0);margin-top:1px}
      .__update-banner .__ub-btn{
        flex:0 0 auto;cursor:pointer;border:0;
        font-family:inherit;font-weight:700;font-size:13px;
        padding:9px 14px;border-radius:10px;
        background:var(--accent,#7c5cfc);color:#fff;
        transition:filter .15s,transform .1s;
      }
      .__update-banner .__ub-btn:hover{filter:brightness(1.08)}
      .__update-banner .__ub-btn:active{transform:scale(.96)}
      .__update-banner .__ub-close{
        flex:0 0 auto;cursor:pointer;border:0;background:transparent;
        color:var(--muted,#7878a0);font-size:20px;line-height:1;
        padding:2px 6px;border-radius:8px;
      }
      .__update-banner .__ub-close:hover{color:var(--ink,#ededf5)}
      @media (max-width:480px){
        .__update-banner{flex-wrap:wrap}
        .__update-banner .__ub-text{flex:1 1 100%;order:1}
        .__update-banner .__ub-icon{order:0}
        .__update-banner .__ub-btn{order:2;flex:1 1 auto}
        .__update-banner .__ub-close{order:3}
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showBanner(onUpdate) {
    if (bannerEl) return; // schon sichtbar
    injectStyle();

    bannerEl = document.createElement('div');
    bannerEl.className = '__update-banner';
    bannerEl.setAttribute('role', 'alert');
    bannerEl.innerHTML = `
      <div class="__ub-icon">✨</div>
      <div class="__ub-text">
        <div class="__ub-title">Neue Version verfügbar</div>
        <div class="__ub-sub">Tippe auf Aktualisieren, um die neueste Version zu laden.</div>
      </div>
      <button type="button" class="__ub-btn">Aktualisieren</button>
      <button type="button" class="__ub-close" aria-label="Schließen">×</button>
    `;

    bannerEl.querySelector('.__ub-btn').addEventListener('click', () => {
      const btn = bannerEl.querySelector('.__ub-btn');
      btn.textContent = 'Lädt…';
      btn.disabled = true;
      onUpdate();
    });
    bannerEl.querySelector('.__ub-close').addEventListener('click', hideBanner);

    document.body.appendChild(bannerEl);
    requestAnimationFrame(() => requestAnimationFrame(() => bannerEl.classList.add('show')));
  }

  function hideBanner() {
    if (!bannerEl) return;
    bannerEl.classList.remove('show');
    const el = bannerEl;
    bannerEl = null;
    setTimeout(() => el.remove(), 400);
  }

  function reloadOnce() {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  }

  // ---------------------------------------------------------------------------
  // Service-Worker-Logik
  // ---------------------------------------------------------------------------
  function listenForWaiting(reg) {
    // Aktiviert die wartende Version und lädt neu, sobald sie übernimmt.
    function activate(worker) {
      if (!worker) return;
      worker.postMessage('SKIP_WAITING');
    }

    // Fall A: Es wartet bereits eine neue Version (Seite wurde frisch geladen,
    // SW war schon "waiting").
    if (reg.waiting && navigator.serviceWorker.controller) {
      showBanner(() => activate(reg.waiting));
    }

    // Fall B: Während die Seite offen ist, kommt eine neue Version dazu.
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        // "installed" + es gibt schon einen Controller = echtes Update
        // (nicht die allererste Installation).
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          showBanner(() => activate(reg.waiting || installing));
        }
      });
    });
  }

  // Die Registrierung gehört privacy.js und erfolgt erst nach Offline-Auswahl.
  const watched = new WeakSet();
  function watch(reg) {
    if (!window.SpioniroPrivacy?.allows('offline') || !reg || watched.has(reg)) return;
    watched.add(reg);
    listenForWaiting(reg);
    reg.update().catch(() => {});
  }
  document.addEventListener('spioniro:offline-ready', event => watch(event.detail));
  document.addEventListener('spioniro:privacy-change', () => {
    if (!window.SpioniroPrivacy?.allows('offline')) hideBanner();
  });
  if (window.SpioniroPrivacy?.allows('offline')) navigator.serviceWorker.getRegistration('/').then(watch).catch(() => {});

  // Wenn der neue SW die Kontrolle übernimmt → einmalig neu laden.
  // Nur bei einem echten Update (es gab schon einen Controller). Bei der
  // allerersten Installation übernimmt der SW per clients.claim() – ein
  // Reload würde neue Besucher mitten in der Benutzung unterbrechen.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && window.SpioniroPrivacy?.allows('offline')) reloadOnce();
  });
})();
