/**
 * casino-chrome.js – Gemeinsames Topbar-/Menü-Verhalten für alle Casino-Seiten.
 *
 * Aufgaben (zentral, damit nicht 15 HTML-Dateien angefasst werden müssen):
 *   1. Account-Button (#btnAccount) aus der Topbar entfernen – Account ist
 *      nur noch über die Einstellungen erreichbar.
 *   2. Auf dem Handy (≤600px) die Topbar entrümpeln: Leaderboard, Cashout,
 *      Info und der Online-Counter wandern in ein ein-/ausfahrbares Menü.
 *      Oben bleiben nur Zurück, Titel und ein Menü-Button → kein
 *      horizontales Scrollen mehr.
 *   3. Die Menü-Einträge lösen die ECHTEN Topbar-Buttons aus (deren Klick-
 *      Handler sind bereits pro Seite gebunden) – keine Logik-Duplizierung.
 *
 * Einbinden NACH ui.css und den Seiten-Skripten (am Ende von <body>):
 *   <script src="../shared/casino-chrome.js"></script>
 */
(function () {
  'use strict';

  function init() {
    const topbar = document.querySelector('.casino-topbar');
    if (!topbar) return;
    const actions = topbar.querySelector('.casino-topbar-actions');
    if (!actions) return;

    // 1. Account-Button raus aus der Topbar (nur noch in Settings)
    const accBtn = document.getElementById('btnAccount');
    if (accBtn && actions.contains(accBtn)) accBtn.remove();

    // Schon mal initialisiert? (z.B. Skript doppelt geladen)
    if (document.querySelector('.casino-menu-btn')) return;

    const settingsBtn = document.getElementById('btnSettings');

    // 2. Menü-Button in die Topbar (vor Settings, damit ⚙️ ganz rechts bleibt)
    const menuBtn = document.createElement('button');
    menuBtn.className = 'casino-menu-btn';
    menuBtn.type = 'button';
    menuBtn.setAttribute('aria-label', 'Menü');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.innerHTML = '<span class="bars"><span></span><span></span><span></span></span>';
    if (settingsBtn && settingsBtn.parentElement === actions) {
      actions.insertBefore(menuBtn, settingsBtn);
    } else {
      actions.appendChild(menuBtn);
    }

    // 3. Menü-Panel + Backdrop bauen
    const backdrop = document.createElement('div');
    backdrop.className = 'casino-menu-backdrop';

    const panel = document.createElement('aside');
    panel.className = 'casino-menu-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Menü');
    panel.innerHTML = `
      <div class="casino-menu-head">
        <span class="title">Menü</span>
        <button type="button" class="close" aria-label="Schließen">×</button>
      </div>
      <div class="casino-menu-body"></div>
    `;
    const body = panel.querySelector('.casino-menu-body');

    // Online-Counter-Eintrag (eigener Mount-Punkt für hub-online.js)
    const onlineRow = document.createElement('div');
    onlineRow.className = 'casino-menu-online';
    onlineRow.innerHTML = `<span class="ico">🟢</span><span>Online</span>
      <span class="casino-menu-spacer"></span>
      <span id="menuOnlinePill"></span>`;
    body.appendChild(onlineRow);

    // Hilfsfunktion: Menü-Item, das beim Klick einen echten Topbar-Button auslöst
    let delayIndex = 1;
    function addItem(sourceId, icon, label, opts) {
      const src = document.getElementById(sourceId);
      if (!src) return; // Button existiert auf dieser Seite nicht → Item weglassen
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'casino-menu-item' + (opts && opts.gold ? ' gold' : '');
      item.style.setProperty('--d', (0.04 + delayIndex * 0.05) + 's');
      delayIndex++;
      item.innerHTML = `<span class="ico">${icon}</span><span>${label}</span>`;
      item.addEventListener('click', () => {
        closeMenu();
        // echten Button nach dem Schließen klicken (Animation nicht blockieren)
        setTimeout(() => src.click(), 60);
      });
      body.appendChild(item);
    }

    addItem('btnCashout', '💸', 'Cashout', { gold: true });
    addItem('btnLeaderboard', '🏆', 'Leaderboard');
    addItem('btnInfo', 'ⓘ', 'Spielregeln');

    document.body.appendChild(backdrop);
    document.body.appendChild(panel);

    // Online-Counter im Menü mounten (gleiche Defensive wie auf den Seiten)
    if (window.HubOnline) {
      const host = document.getElementById('menuOnlinePill');
      if (host && typeof window.HubOnline.mountPill === 'function') {
        window.HubOnline.mountPill('menuOnlinePill');
      } else if (host && typeof window.HubOnline.mount === 'function') {
        host.innerHTML = '<span class="dot"></span><span class="num">—</span>';
        host.classList.add('online-pill');
        window.HubOnline.mount(host.querySelector('.num'));
      }
    }

    // ── Open/Close ──────────────────────────────────────────────────────
    function openMenu() {
      backdrop.classList.add('open');
      panel.classList.add('open');
      menuBtn.classList.add('open');
      menuBtn.setAttribute('aria-expanded', 'true');
    }
    function closeMenu() {
      backdrop.classList.remove('open');
      panel.classList.remove('open');
      menuBtn.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
    }
    function toggleMenu() {
      panel.classList.contains('open') ? closeMenu() : openMenu();
    }

    menuBtn.addEventListener('click', toggleMenu);
    backdrop.addEventListener('click', closeMenu);
    panel.querySelector('.close').addEventListener('click', closeMenu);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
