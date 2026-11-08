/**
 * casino-chrome.js – Gemeinsames Topbar-/Menü-Verhalten für alle Casino-Seiten.
 *
 * Format (Layout) – vom Nutzer in den Einstellungen wählbar:
 *   - "auto"    : Handy-Layout automatisch ab ≤600px (Default).
 *   - "desktop" : immer Normal-Format (Topbar mit Balance, kein unteres Dock) –
 *                 auch auf schmalen Geräten.
 *   - "mobile"  : immer Handy-Format (☰ Menü + unteres Balance-Dock) – auch auf
 *                 breiten Geräten wie dem iPad.
 *   Gespeichert als localStorage["spyLayout"] und als data-layout auf <html>.
 *
 * Handy-Format:
 *   - Topbar wird entrümpelt: oben bleiben nur Zurück, Titel und das ☰ Menü.
 *     Leaderboard, Cashout, Info und ⚙️ Einstellungen verschwinden aus der
 *     Topbar (kein horizontales Scrollen mehr).
 *   - Die Balance wandert in eine fixierte untere Aktions-Pille:
 *     [💸 Cashout] ........ [💰 Balance].
 *   - Das ☰-Menü (Slide-in von rechts) enthält in dieser Reihenfolge:
 *       Cashout · Leaderboard · Spielregeln · Konto · Einstellungen
 *       · Run zurücksetzen · Impressum   und unten eine kleine Online-Pille.
 *   - „Einstellungen" öffnet dasselbe #settingsOverlay wie Desktop-⚙️
 *     (Modus · Farbe · Format · Run) – ein einziger Ort, kein Klonen nötig.
 *
 * Normal-Format (Desktop/iPad):
 *   - Topbar bleibt vollständig inklusive der Balance.
 *   - Kein unteres Dock, kein ☰ Menü.
 *
 * Die Balance (#hudBalance) wird je nach effektivem Format zwischen Topbar und
 * Dock verschoben – ohne Klon, damit das Live-Update über #hudBalanceValue
 * weiterläuft. Bei Format-Wechsel / Resize wird neu einsortiert.
 *
 * Menü-Einträge lösen die ECHTEN Buttons der Seite aus (deren Handler sind
 * bereits pro Seite gebunden) – keine Logik-Duplizierung.
 *
 * Einbinden NACH ui.css und den Seiten-Skripten (am Ende von <body>):
 *   <script src="/games/casino/shared/casino-chrome.js"></script>
 */
(function () {
  'use strict';

  const LAYOUT_KEY = 'spyLayout';
  const VALID_LAYOUTS = ['auto', 'desktop', 'mobile'];
  const phoneMq = window.matchMedia('(max-width: 600px)');
  const FORMAT_HINTS = {
    auto: 'Passt sich automatisch an die Bildschirmbreite an.',
    desktop: 'Immer die große Ansicht mit Balance oben – auch auf dem iPad.',
    mobile: 'Immer die Handy-Ansicht mit Menü und Balance-Leiste unten.',
  };
  const CONTROL_EMOJI_RE = /\p{Extended_Pictographic}\uFE0F?/gu;
  const CONTROL_FALLBACKS = {
    btnInfo: 'i',
    btnLeaderboard: '🏆',
    btnCashout: 'Cashout',
    btnAccount: '@',
    btnSettings: '⋯',
  };

  function stripControlEmojis() {
    // Beim Pferderennen bleiben die Emojis auf ausdrücklichen Wunsch erhalten.
    if (/\/games\/casino\/horses\/?$/i.test(location.pathname)) return;
    const cleanButton = button => {
      // Die Cashout-Karte nennt „Leaderboard“ nur im Text – sie darf nicht zum 🏆-Knopf werden
      const isLeaderboard = button.id === 'btnLeaderboard' || (button.id !== 'btnCashoutCard' && /leaderboard/i.test(button.textContent || ''));
      if (isLeaderboard) {
        const icon = button.querySelector('.ico');
        if (icon) {
          if (icon.textContent.trim() !== '🏆') icon.textContent = '🏆';
        } else if (!button.textContent.includes('🏆')) {
          button.textContent = '🏆';
        }
        return;
      }
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(node => {
        const clean = node.nodeValue.replace(CONTROL_EMOJI_RE, '').replace(/\s{2,}/g, ' ');
        if (clean !== node.nodeValue) node.nodeValue = clean;
      });
      if (!button.textContent.trim()) {
        button.textContent = CONTROL_FALLBACKS[button.id]
          || (button.classList.contains('casino-dock-cashout') ? '$' : button.getAttribute('aria-label') || 'Aktion');
      }
    };
    document.querySelectorAll('button').forEach(cleanButton);
    const observer = new MutationObserver(records => {
      records.forEach(record => {
        const button = record.target.nodeType === Node.ELEMENT_NODE
          ? record.target.closest && record.target.closest('button')
          : record.target.parentElement && record.target.parentElement.closest('button');
        if (button) cleanButton(button);
        record.addedNodes.forEach(node => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (node.matches('button')) cleanButton(node);
          node.querySelectorAll && node.querySelectorAll('button').forEach(cleanButton);
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function getLayoutPref() {
    let v = 'auto';
    try { v = localStorage.getItem(LAYOUT_KEY) || 'auto'; } catch (_) {}
    return VALID_LAYOUTS.includes(v) ? v : 'auto';
  }
  function setLayoutPref(v) {
    if (!VALID_LAYOUTS.includes(v)) v = 'auto';
    try { localStorage.setItem(LAYOUT_KEY, v); } catch (_) {}
    document.documentElement.setAttribute('data-layout', v);
  }
  // Ist das Handy-Format gerade effektiv aktiv?
  function isPhoneEffective() {
    const pref = getLayoutPref();
    if (pref === 'mobile') return true;
    if (pref === 'desktop') return false;
    return phoneMq.matches; // auto
  }

  // data-layout früh setzen (CSS richtet sich danach)
  document.documentElement.setAttribute('data-layout', getLayoutPref());

  function init() {
    stripControlEmojis();
    const topbar = document.querySelector('.casino-topbar');
    if (!topbar) return;
    const actions = topbar.querySelector('.casino-topbar-actions');
    if (!actions) return;

    // Account-Button raus aus der Topbar (Account ist nur noch im Menü)
    const accBtn = document.getElementById('btnAccount');
    if (accBtn && actions.contains(accBtn)) accBtn.remove();

    // Spiel oben im Handy-Format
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
    if (window.SpioniroAccountUI && typeof window.SpioniroAccountUI.openSecret === 'function') {
      addAction('⌾', 'Secret · Neu', () => window.SpioniroAccountUI.openSecret());
    }
    // 5. Einstellungen – öffnet im Handy-Format dasselbe #settingsOverlay wie
    //    Desktop-⚙️ (Modus · Farbe · Format · Run). Ein einziger Ort für alle
    //    Einstellungen, daher kein Verschieben/Klonen von Controls nötig.
    addItem('btnSettings', '⚙️', 'Einstellungen');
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

    // ── Format-Auswahl ins #settingsOverlay einbauen (Desktop-Pfad) ─────
    // (Der Handy-Pfad bekommt die gleiche Sektion lazy ins Design-Overlay,
    //  siehe ensureDesignOverlay.)
    const settingsBox = document.querySelector('#settingsOverlay .casino-overlay-box');
    if (settingsBox) buildFormatSetting(settingsBox);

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

    document.body.appendChild(dock);

    // ── Balance je nach Format zwischen Topbar und Dock verschieben ─────
    const hudBalance = document.getElementById('hudBalance');
    // Marker, wo die Balance in der Topbar ursprünglich stand, damit wir sie
    // exakt dorthin zurücksetzen können (vor #btnAccount/#btnSettings).
    let hudHomeAnchor = null;
    if (hudBalance && hudBalance.parentNode) {
      hudHomeAnchor = document.createComment('hud-balance-home');
      hudBalance.parentNode.insertBefore(hudHomeAnchor, hudBalance);
    }
    function placeBalance() {
      if (!hudBalance) return;
      if (isPhoneEffective()) {
        if (hudBalance.parentNode !== dock) dock.appendChild(hudBalance);
      } else if (hudHomeAnchor && hudHomeAnchor.parentNode) {
        if (hudBalance.parentNode !== hudHomeAnchor.parentNode || hudBalance.previousSibling !== hudHomeAnchor) {
          hudHomeAnchor.parentNode.insertBefore(hudBalance, hudHomeAnchor.nextSibling);
        }
      }
    }
    placeBalance();
    // Auf Format-Wechsel (Einstellungen) und Breitenänderung reagieren
    window.addEventListener('spy-layout-change', () => { placeBalance(); applyGameOnTop(); });
    if (phoneMq.addEventListener) phoneMq.addEventListener('change', () => { placeBalance(); applyGameOnTop(); });
    else if (phoneMq.addListener) phoneMq.addListener(() => { placeBalance(); applyGameOnTop(); });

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

    // ── Format-Auswahl als Sektion in einen Overlay-Container bauen ─────
    function buildFormatSetting(box) {
      if (!box || box.querySelector('.casino-format-setting')) return;

      const wrap = document.createElement('div');
      wrap.className = 'casino-format-setting';
      wrap.innerHTML = `
        <div class="casino-settings-label">Format</div>
        <div class="casino-layout-toggle" role="group" aria-label="Format wählen">
          <button type="button" data-layout="auto"><span>🪄</span><span>Automatisch</span></button>
          <button type="button" data-layout="desktop"><span>🖥️</span><span>Normal</span></button>
          <button type="button" data-layout="mobile"><span>📱</span><span>Handy</span></button>
        </div>
        <div class="casino-layout-hint"></div>
      `;
      // Vor die Schließen-Actions einsetzen (robust über alle Spiele).
      const actionsRow = box.querySelector('.casino-overlay-actions');
      if (actionsRow) box.insertBefore(wrap, actionsRow);
      else box.appendChild(wrap);

      const hint = wrap.querySelector('.casino-layout-hint');
      const btns = wrap.querySelectorAll('.casino-layout-toggle button');
      function reflect() {
        const cur = getLayoutPref();
        btns.forEach(b => b.classList.toggle('on', b.dataset.layout === cur));
        if (hint) hint.textContent = FORMAT_HINTS[cur] || '';
      }
      btns.forEach(b => b.addEventListener('click', () => {
        setLayoutPref(b.dataset.layout);
        window.dispatchEvent(new CustomEvent('spy-layout-change'));
      }));
      // Alle Instanzen synchron halten
      window.addEventListener('spy-layout-change', reflect);
      reflect();
    }

    applyGameOnTop();
  }

  // ── Spiel oben im Handy-Format ──────────────────────────────────────────
  // „Spiel oben": In allen Spielen ist die Sidebar (Einsatz) das erste, das
  // Spiel (*-main) das zweite Kind von *-layout. Im Handy-Format drehen wir
  // das per order um, damit das Spiel oben steht. Generisch über Klassen-
  // Suffixe, damit es für jedes Spiel greift.
  function applyGameOnTop() {
    const layout = document.querySelector('[class$="-layout"], [class*="-layout "]');
    if (!layout) return;
    const sidebar = layout.querySelector('[class$="-sidebar"], [class*="-sidebar "]');
    const main = layout.querySelector('[class$="-main"], [class*="-main "]');
    if (!sidebar || !main) return;
    if (isPhoneEffective()) {
      main.style.order = '0';
      sidebar.style.order = '1';
    } else {
      main.style.order = '';
      sidebar.style.order = '';
    }
  }
  // Alias für die ursprüngliche Aufrufstelle im init
  function setupGameOnTop() { applyGameOnTop(); }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
