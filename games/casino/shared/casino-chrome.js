/**
 * casino-chrome.js – Gemeinsames Topbar-/Menü-Verhalten für alle Casino-Seiten.
 *
 * Handy-Layout (≤600px):
 *   - Topbar wird entrümpelt: oben bleiben nur Zurück, Titel und die Balance.
 *     Leaderboard, Cashout, Info und ⚙️ Einstellungen verschwinden aus der
 *     Topbar (kein horizontales Scrollen mehr).
 *   - Unten gibt es eine fixierte Aktions-Pille: [💸 Cashout] [☰ Menü].
 *     Cashout ist der erste Knopf.
 *   - Das ☰-Menü (Slide-in von rechts) enthält in dieser Reihenfolge:
 *       Cashout · Leaderboard · Spielregeln · Konto · Design · Run zurücksetzen
 *       · Impressum   und ganz unten eine kleine Online-Pille.
 *   - „Design" öffnet ein EIGENES Overlay (Hell/Dunkel + Farbe); die dafür
 *     nötigen Bedien-Elemente werden aus dem bestehenden #settingsOverlay
 *     herausgelöst und hierher verschoben (ihre Klick-Handler wandern mit).
 *
 * Menü-Einträge lösen die ECHTEN Buttons der Seite aus (deren Handler sind
 * bereits pro Seite gebunden) – keine Logik-Duplizierung. Der ⚙️-Button bleibt
 * im DOM (nur per CSS auf dem Handy versteckt), damit Seiten-Skripte, die
 * dom.btnSettings referenzieren, nicht brechen.
 *
 * Einbinden NACH ui.css und den Seiten-Skripten (am Ende von <body>):
 *   <script src="/games/casino/shared/casino-chrome.js"></script>
 */
(function () {
  'use strict';

  function init() {
    const topbar = document.querySelector('.casino-topbar');
    if (!topbar) return;
    const actions = topbar.querySelector('.casino-topbar-actions');
    if (!actions) return;

    // Account-Button raus aus der Topbar (Account ist nur noch im Menü)
    const accBtn = document.getElementById('btnAccount');
    if (accBtn && actions.contains(accBtn)) accBtn.remove();

    // Spiel immer oben (Handy): In allen Spielen ist die Sidebar (Einsatz) das
    // erste, das Spiel (*-main) das zweite Kind von *-layout. Per order drehen
    // wir das auf dem Handy um, sodass das Spiel oben steht und der Einsatz
    // direkt darunter sichtbar bleibt. Generisch über Klassen-Suffixe, damit
    // es für jedes Spiel greift (auch ohne spielspezifisches CSS).
    setupGameOnTop();

    // Schon initialisiert? (Skript doppelt geladen)
    if (document.querySelector('.casino-menu-panel')) return;

    // ── Menü-Panel + Backdrop ───────────────────────────────────────────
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
      <div class="casino-menu-foot"></div>
    `;
    const body = panel.querySelector('.casino-menu-body');
    const foot = panel.querySelector('.casino-menu-foot');

    let delayIndex = 0;

    // Menü-Item, das beim Klick einen echten Button (per id) auslöst
    function addItem(sourceId, icon, label, opts) {
      const src = document.getElementById(sourceId);
      if (!src) return null; // Button existiert auf dieser Seite nicht → weglassen
      return addAction(icon, label, () => src.click(), opts);
    }

    // Menü-Item mit eigener Aktion
    function addAction(icon, label, fn, opts) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'casino-menu-item' + (opts && opts.gold ? ' gold' : '') + (opts && opts.danger ? ' danger' : '');
      item.style.setProperty('--d', (0.04 + delayIndex * 0.045) + 's');
      delayIndex++;
      item.innerHTML = `<span class="ico">${icon}</span><span>${label}</span>`;
      item.addEventListener('click', () => {
        closeMenu();
        setTimeout(fn, 60); // erst Schließen-Animation, dann Aktion
      });
      body.appendChild(item);
      return item;
    }

    // 1. Cashout (gold, erster Eintrag)
    addItem('btnCashout', '💸', 'Cashout', { gold: true });
    // 2. Leaderboard
    addItem('btnLeaderboard', '🏆', 'Leaderboard');
    // 3. Spielregeln (nur wo vorhanden)
    addItem('btnInfo', 'ⓘ', 'Spielregeln');
    // 4. Konto
    if (window.SpioniroAccountUI && typeof window.SpioniroAccountUI.open === 'function') {
      addAction('👤', 'Konto', () => window.SpioniroAccountUI.open());
    }
    // 5. Design (eigenes Overlay) – Controls nur auf dem Handy aus dem
    //    Settings-Overlay herauslösen (Desktop-Settings bleibt unangetastet,
    //    da das Menü ohnehin handy-only ist).
    const isPhone = window.matchMedia('(max-width: 600px)').matches;
    const designOverlay = isPhone ? buildDesignOverlay() : null;
    if (designOverlay) {
      addAction('🎨', 'Design', () => openOverlayEl(designOverlay));
    }
    // 6. Run zurücksetzen
    addItem('btnResetRun', '↻', 'Run zurücksetzen', { danger: true });
    // 7. Impressum
    addAction('📄', 'Impressum', () => { window.location.href = '/imprint.html'; });

    // Online-Pille ganz unten (klein)
    const onlineRow = document.createElement('div');
    onlineRow.className = 'casino-menu-online-pill';
    onlineRow.innerHTML = `<span id="menuOnlinePill" class="online-pill"><span class="dot"></span><span class="num">—</span></span>`;
    foot.appendChild(onlineRow);

    document.body.appendChild(backdrop);
    document.body.appendChild(panel);

    // ── Menü-Button (☰) oben in die Topbar ──────────────────────────────
    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'casino-icon-btn casino-menu-btn';
    menuBtn.setAttribute('aria-label', 'Menü');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.innerHTML = '<span class="bars"><span></span><span></span><span></span></span>';
    actions.appendChild(menuBtn); // ganz rechts in der Topbar
    const dockMenu = menuBtn;      // gemeinsamer Name für Open/Close unten

    // ── Untere fixierte Leiste: [kleiner Cashout] ........ [Balance] ────
    // Durchgehend sichtbar. Balance wird aus der Topbar hierher verschoben
    // (Live-Update läuft per #hudBalanceValue weiter). Oben fällt die Balance
    // damit weg.
    const dock = document.createElement('div');
    dock.className = 'casino-dock';

    const dockCashout = document.createElement('button');
    dockCashout.type = 'button';
    dockCashout.className = 'casino-dock-cashout';
    dockCashout.setAttribute('aria-label', 'Cashout');
    dockCashout.innerHTML = '<span class="ico">💸</span>';
    const cashSrc = document.getElementById('btnCashout');
    if (cashSrc) {
      dockCashout.addEventListener('click', () => cashSrc.click());
    } else {
      dockCashout.style.visibility = 'hidden';
    }
    dock.appendChild(dockCashout);

    const dockSpacer = document.createElement('span');
    dockSpacer.className = 'casino-dock-spacer';
    dock.appendChild(dockSpacer);

    // Balance-Element aus der Topbar holen und ins Dock verschieben
    const hudBalance = document.getElementById('hudBalance');
    if (hudBalance) {
      dock.appendChild(hudBalance);   // verschiebt (kein Klon) → Live-Update bleibt
    }
    document.body.appendChild(dock);

    // Online-Counter im Menü mounten
    if (window.HubOnline) {
      const host = document.getElementById('menuOnlinePill');
      if (host && typeof window.HubOnline.mount === 'function') {
        window.HubOnline.mount(host.querySelector('.num'));
      } else if (host && typeof window.HubOnline.mountPill === 'function') {
        window.HubOnline.mountPill('menuOnlinePill');
      }
    }

    // ── Open/Close ──────────────────────────────────────────────────────
    function openMenu() {
      backdrop.classList.add('open');
      panel.classList.add('open');
      dockMenu.classList.add('open');
      dockMenu.setAttribute('aria-expanded', 'true');
    }
    function closeMenu() {
      backdrop.classList.remove('open');
      panel.classList.remove('open');
      dockMenu.classList.remove('open');
      dockMenu.setAttribute('aria-expanded', 'false');
    }
    function toggleMenu() {
      panel.classList.contains('open') ? closeMenu() : openMenu();
    }

    dockMenu.addEventListener('click', toggleMenu);
    backdrop.addEventListener('click', closeMenu);
    panel.querySelector('.close').addEventListener('click', closeMenu);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

    // ── Generischer Overlay-Open (für das Design-Overlay) ───────────────
    function openOverlayEl(ov) {
      ov.classList.add('show');
      requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('visible')));
      ov.setAttribute('aria-hidden', 'false');
    }
    function closeOverlayEl(ov) {
      ov.classList.remove('visible');
      setTimeout(() => { if (!ov.classList.contains('visible')) ov.classList.remove('show'); }, 280);
      ov.setAttribute('aria-hidden', 'true');
    }

    // ── Design-Overlay aus den bestehenden Theme-Controls bauen ─────────
    function buildDesignOverlay() {
      const settings = document.getElementById('settingsOverlay');
      if (!settings) return null;
      // Die relevanten Theme-Controls aus dem Settings-Overlay holen
      const modeToggle = settings.querySelector('#settingsModeToggle');
      const themeChips = settings.querySelector('.casino-theme-chips');
      if (!modeToggle && !themeChips) return null;

      const ov = document.createElement('div');
      ov.className = 'casino-overlay';
      ov.id = 'designOverlay';
      ov.setAttribute('aria-hidden', 'true');
      ov.innerHTML = `
        <div class="casino-overlay-box" role="dialog" aria-label="Design">
          <h3>🎨 Design</h3>
          <div class="casino-settings-label">Modus</div>
          <div class="__design-mode-slot"></div>
          <div class="casino-settings-label">Farbe</div>
          <div class="__design-color-slot"></div>
          <div class="casino-overlay-actions">
            <button class="casino-btn casino-btn-ghost" id="designClose">Schließen</button>
          </div>
        </div>
      `;
      document.body.appendChild(ov);
      // Vorhandene Controls (mit ihren Handlern) hineinverschieben
      if (modeToggle) ov.querySelector('.__design-mode-slot').appendChild(modeToggle);
      if (themeChips) ov.querySelector('.__design-color-slot').appendChild(themeChips);

      ov.querySelector('#designClose').addEventListener('click', () => closeOverlayEl(ov));
      ov.addEventListener('click', (e) => { if (e.target === ov) closeOverlayEl(ov); });
      return ov;
    }

    // ── Spiel oben auf dem Handy ────────────────────────────────────────
    function setupGameOnTop() {
      // Finde *-layout und dessen *-sidebar / *-main (Klassen enden so)
      const layout = document.querySelector('[class$="-layout"], [class*="-layout "]');
      if (!layout) return;
      const sidebar = layout.querySelector('[class$="-sidebar"], [class*="-sidebar "]');
      const main = layout.querySelector('[class$="-main"], [class*="-main "]');
      if (!sidebar || !main) return;

      const mq = window.matchMedia('(max-width: 600px)');
      function apply() {
        if (mq.matches) {
          main.style.order = '0';
          sidebar.style.order = '1';
        } else {
          main.style.order = '';
          sidebar.style.order = '';
        }
      }
      apply();
      // matchMedia-Change (Rotation / Resize)
      if (mq.addEventListener) mq.addEventListener('change', apply);
      else if (mq.addListener) mq.addListener(apply);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
