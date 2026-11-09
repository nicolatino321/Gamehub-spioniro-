/* iPad-Stiftnutzung erkennen, keine Aussage über Bluetooth-Verbindung oder Kritzeln-Status. */
(function () {
  'use strict';
  if (window.SpioniroPencilHint) return;
  const UI = window.SpioniroUI;
  const USED = 'spioniro:pen-used:v1', DISMISSED = 'spioniro:pen-hint-dismissed:v1';
  const SCREENS = {
    memory: ['screenLobby', 'screenWaiting'],
    uno: ['screen-setup', 'screen-lobby'],
    spioniro: ['screen-setup', 'screen-lobby'],
    chess: ['menu', 'waitOverlay'],
    draw: ['home', 'lobby'],
    'stille-post': ['home', 'lobby'],
    estimation: ['home', 'onlineLobby'],
    'connect-four': ['menu', 'lobby'],
    battleships: ['lobby', 'screenWait'],
    turborush: ['screenHome', 'screenOnlineMenu', 'screenLobby'],
    quoridor: ['menu', 'lobby'],
  };
  function read(key) { try { return sessionStorage.getItem(key) === '1'; } catch (_) { return false; } }
  function write(key, on) { try { if (on) sessionStorage.setItem(key, '1'); else sessionStorage.removeItem(key); } catch (_) {} }
  function isIPad() { return /iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; }
  const ipad = isIPad();
  let used = read(USED), dismissed = read(DISMISSED), enabled = UI?.prefs.pencilHints !== false;
  let card = null, frame = 0, ready = false, roots = [], observer = null;
  const path = location.pathname.match(/^\/games\/([^/]+)\//);
  const game = path ? path[1] : '';
  function visible(el) {
    if (!el || !el.isConnected || !el.getClientRects().length || el.closest('[hidden],.hidden,.sm-hidden,[aria-hidden="true"]')) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    // Die Schach-Wartelobby liegt als Overlay schon unsichtbar im DOM.
    return el.id !== 'waitOverlay' || el.classList.contains('show') || el.classList.contains('on');
  }
  function lobby() {
    if (!game || !roots.length || window.SpioniroSocial?.getGameContext?.()?.status === 'IN_GAME') return false;
    return roots.some(visible);
  }
  function blocked() {
    return Array.from(document.querySelectorAll('dialog[open],.c-modal.is-open,#betaGuardOverlay')).some(visible);
  }
  function dismiss() {
    dismissed = true; write(DISMISSED, true); update();
  }
  function build() {
    if (card) return card;
    const el = document.createElement('aside');
    el.id = 'pencilHint'; el.className = 'ph-card'; el.hidden = true;
    el.setAttribute('aria-labelledby', 'pencilHintTitle');
    el.innerHTML = `
      <button class="ph-close" type="button" data-ph-close aria-label="Stift-Hinweis schließen">×</button>
      <div class="ph-head"><span class="ph-icon" aria-hidden="true">${UI?.icon('pencil') || ''}</span><div><span class="ph-eyebrow">TIPP FÜRS IPAD</span><h2 id="pencilHintTitle">Tastatur-Tipp für deinen Stift</h2></div></div>
      <p role="status" aria-live="polite">Du hast einen Stift verwendet. Wir empfehlen, auf dem iPad <strong>„Kritzeln“ auszuschalten</strong>. Sonst erscheint beim Antippen von Textfeldern die Bildschirmtastatur eventuell nicht wie gewohnt.</p>
      <div class="ph-actions"><button class="ph-how" type="button" aria-expanded="false" aria-controls="pencilHintHelp">So geht’s <span aria-hidden="true">↓</span></button><button class="ph-done" type="button" data-ph-close>Verstanden</button></div>
      <div class="ph-help" id="pencilHintHelp" hidden>
        <div class="ph-demo" aria-hidden="true"><span class="ph-demo-gear">${UI?.icon('gear') || ''}</span><div><b>Apple Pencil</b><span>Kritzeln</span></div><span class="ph-demo-switch"><i></i></span><svg class="ph-demo-pen" viewBox="0 0 24 48"><path d="M9 3h6v33l-3 9-3-9Z" fill="#fff7ea" stroke="#150f2b" stroke-width="2"/><path d="M9 31h6M11 41h2" stroke="#150f2b" stroke-width="2"/></svg></div>
        <ol><li>Öffne die <strong>iPad-Einstellungen</strong>.</li><li>Wähle <strong>Apple Pencil</strong>.</li><li>Schalte <strong>„Kritzeln“</strong> aus und kehre zum Spiel zurück.</li></ol>
        <a href="https://support.apple.com/de-de/guide/ipad/ipad355ab2a7/ipados" target="_blank" rel="noopener noreferrer">Anleitung von Apple öffnen ↗</a>
        <small>Die Animation zeigt die Schritte. Deine iPad-Einstellungen ändert sie nicht.</small>
      </div>`;
    el.querySelectorAll('[data-ph-close]').forEach(b => b.addEventListener('click', dismiss));
    el.querySelector('.ph-how').addEventListener('click', e => {
      const button = e.currentTarget, open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      el.querySelector('.ph-help').hidden = !open;
      el.classList.toggle('ph-explaining', open);
    });
    document.body.appendChild(el); card = el;
    return el;
  }
  function syncSettings() {
    document.querySelectorAll('input[data-pencil-hints]').forEach(el => { el.checked = enabled; });
  }
  function update() {
    frame = 0;
    if (!ready) return;
    syncSettings();
    const show = ipad && used && enabled && !dismissed && !document.hidden && lobby() && !blocked();
    if (show) {
      const el = build();
      if (el.hidden) { el.hidden = false; el.classList.add('ph-visible'); }
    } else if (card && !card.hidden) { card.hidden = true; card.classList.remove('ph-visible'); }
  }
  function schedule() { if (ready && !frame) frame = requestAnimationFrame(update); }
  function detect() {
    if (!ipad || used) return;
    used = true; write(USED, true); schedule();
  }
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') detect(); }, { capture: true, passive: true });
  document.addEventListener('touchstart', e => {
    if (Array.from(e.changedTouches || []).some(t => t.touchType === 'stylus')) detect();
  }, { capture: true, passive: true });
  document.addEventListener('change', e => {
    if (e.target.matches('input[data-pencil-hints]')) UI?.setPref('pencilHints', e.target.checked);
  });
  UI?.onChange(p => {
    const next = p.pencilHints !== false;
    if (!enabled && next) { dismissed = false; write(DISMISSED, false); }
    enabled = next; schedule();
  });
  window.addEventListener('storage', e => {
    if (e.key === 'spCartoonPrefs') { enabled = UI?.prefs.pencilHints !== false; schedule(); }
  });
  function observe(el) {
    if (el) observer.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open'] });
  }
  function start() {
    if (ready) return;
    ready = true;
    roots = (SCREENS[game] || []).map(id => document.getElementById(id)).filter(Boolean);
    observer = new MutationObserver(schedule);
    const watched = new Set();
    roots.forEach(el => { for (let p = el; p; p = p.parentElement) watched.add(p); });
    watched.forEach(observe);
    document.querySelectorAll('dialog,.c-modal,#betaGuardOverlay').forEach(observe);
    // Nur direkte Body-Kinder: keine Überwachung laufender Zeichnungen oder Kartenanimationen.
    new MutationObserver(records => {
      for (const r of records) for (const el of r.addedNodes) {
        if (el.nodeType === 1 && el.matches('dialog,.c-modal,#betaGuardOverlay')) { observe(el); syncSettings(); schedule(); }
      }
    }).observe(document.body, { childList: true });
    window.SpioniroSocial?.on('context', schedule);
    document.addEventListener('spioniro:settings-pane', schedule);
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('pageshow', schedule);
    update();
  }
  window.SpioniroPencilHint = { refresh: schedule };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
