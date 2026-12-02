/**
 * account-ui.js – Globale Konto-Oberfläche.
 *
 * Profil, Konto und Extras sind Tabs der normalen Einstellungen:
 *   – Hub: #hubOverlay in index.html (über window.SpioniroHubSettings),
 *   – Spiele: gleich aufgebautes Fenster #saSettings (settings.css).
 *
 * Aufruf: SpioniroAccountUI.open()            – angemeldet: Einstellungen/Profil, sonst Login
 *         SpioniroAccountUI.openSettings(tab) – Einstellungen, Tab 'profil' | 'konto' | 'extras'
 *         SpioniroAccountUI.openSocial()      – Tab Profil
 *         SpioniroAccountUI.openSecret()      – Tab Extras (Secret-Codes)
 *         SpioniroAccountUI.openLogin(opts) / openRegister(opts)
 *         SpioniroAccountUI.requireAccount(opts) – Hinweis „Du brauchst einen Account"
 *           opts: { onSuccess, onCancel, title, text } – onSuccess nach erfolgreicher Anmeldung
 *
 * Das kleine .sa-overlay dient nur noch für Login/Registrierung, neuen Code und Dev-Tools.
 * Hängt vom globalen SpioniroAccount + den Cartoon-Tokens (cartoon.css) ab.
 */
window.SpioniroAccountUI = (function () {
  'use strict';

  let mounted = false;
  let overlay = null;
  const A = () => window.SpioniroAccount;

  function injectCss() {
    if (document.getElementById('sa-ui-css')) return;
    const s = document.createElement('style');
    s.id = 'sa-ui-css';
    // Cartoon-Design (Tokens aus /cartoon.css, mit Fallbacks)
    s.textContent = `
      .sa-overlay{--k:var(--c-ink,#150f2b);position:fixed;inset:0;z-index:9100;display:none;overflow-y:auto;overscroll-behavior:contain;
        background:rgba(12,6,30,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
        padding:calc(env(safe-area-inset-top,0px) + 16px) 16px calc(env(safe-area-inset-bottom,0px) + 16px);
        opacity:0;transition:opacity .25s cubic-bezier(.2,.8,.2,1);font-family:var(--c-font,'Nunito',system-ui,sans-serif);-webkit-user-select:none;user-select:none}
      .sa-overlay.show{display:flex}
      .sa-overlay.visible{opacity:1}
      .sa-box{position:relative;margin:auto;width:100%;max-width:420px;display:flex;flex-direction:column;
        max-height:calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 32px);
        background:var(--c-surface,#3d2f73);color:var(--c-text,#fff7ea);border:4px solid var(--k);border-radius:26px;
        box-shadow:0 8px 0 var(--k),0 24px 48px -16px rgba(8,4,24,.6);padding:20px;overflow-y:auto;
        transform:translateY(16px) scale(.96);transition:transform .45s var(--c-ease-bounce,cubic-bezier(.34,1.56,.64,1))}
      .sa-overlay.visible .sa-box{transform:none}
      .sa-box.sa-box-dev{max-width:680px}
      .dev-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:14px}
      .dev-stat,.dev-fact{padding:10px;border:2px solid var(--k);border-radius:14px;background:var(--c-bg-2,#211a42);min-width:0}
      .dev-stat b{display:block;font:700 24px var(--c-font-display)}
      .dev-stat small,.dev-fact small{display:block;color:var(--c-muted);font-size:12px}
      .dev-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:14px;font-size:13px}
      .dev-fact b{overflow-wrap:anywhere}
      .dev-activity{list-style:none;padding:0;margin:8px 0 16px;display:grid;gap:8px}
      .dev-activity-grid{flex-shrink:0;min-width:0;max-width:100%;box-sizing:border-box;margin:0 0 14px;padding:10px;border:2px solid var(--k);border-radius:14px;background:var(--c-bg-2,#211a42);min-width:0}
      .dev-activity-grid .spa{--spa0:rgba(255,255,255,.09)}
      .dev-activity li{padding:10px;border-left:3px solid var(--c-purple,#9b6bff);background:var(--c-bg-2,#211a42);border-radius:0 10px 10px 0;font-size:12px}
      .dev-acc-row{width:100%;text-align:left;background:transparent;color:inherit;border:0;font:inherit}
      .dev-acc-row:focus-visible{outline:3px solid var(--c-yellow);outline-offset:-3px}
      .sa-h{font-family:var(--c-font-display,'Fredoka',sans-serif);font-weight:700;font-size:24px;margin:0 0 14px;display:flex;align-items:center;gap:10px}
      .sa-h .ic{width:26px;height:26px}
      .sa-tabs{display:flex;gap:6px;padding:5px;border:3px solid var(--k);border-radius:999px;background:var(--c-bg-2,#211a42);margin-bottom:16px}
      .sa-tab{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;padding:0 10px;border:0;border-radius:999px;background:transparent;cursor:pointer;
        color:var(--c-muted,#c8bdec);font:700 15px var(--c-font-display,'Fredoka',sans-serif);transition:background .15s,color .15s;touch-action:manipulation}
      .sa-tab .ic{width:19px;height:19px}
      .sa-tab.on{background:var(--c-accent,#ff5fa2);color:var(--c-accent-ink,#2a0d1f);box-shadow:0 0 0 2.5px var(--k)}
      .sa-field{margin-bottom:12px}
      .sa-label{display:flex;align-items:center;justify-content:space-between;gap:8px;font:700 12px var(--c-font-display,'Fredoka',sans-serif);text-transform:uppercase;letter-spacing:.08em;color:var(--c-muted,#c8bdec);margin:0 2px 6px}
      .sa-label .sa-count{font:800 11px var(--c-font,'Nunito',sans-serif);letter-spacing:0;text-transform:none;opacity:.85}
      .sa-input,.sa-pro textarea{width:100%;min-height:50px;padding:12px 15px;border:3px solid var(--k);border-radius:14px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);
        font:700 16px var(--c-font,'Nunito',sans-serif);box-shadow:inset 0 3px 0 rgba(0,0,0,.08);outline:none;-webkit-user-select:text;user-select:text;-webkit-appearance:none;appearance:none}
      .sa-pro textarea{resize:vertical;min-height:84px;line-height:1.4}
      .sa-input:focus,.sa-pro textarea:focus{box-shadow:inset 0 3px 0 rgba(0,0,0,.08),0 0 0 4px color-mix(in srgb,var(--c-accent,#ff5fa2) 35%,transparent)}
      .sa-input:disabled{opacity:.6}
      .sa-input::placeholder,.sa-pro textarea::placeholder{color:#8a7fa8;opacity:1}
      .sa-input.code{text-transform:uppercase;letter-spacing:.3em;font:700 24px var(--c-font-display,'Fredoka',sans-serif);text-align:center}
      .sa-row{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}
      .sa-btn{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 18px;border:3px solid var(--k);border-radius:999px;cursor:pointer;text-decoration:none;
        font:700 16px var(--c-font-display,'Fredoka',sans-serif);box-shadow:0 4px 0 var(--k);transition:transform .25s var(--c-ease-bounce,ease),box-shadow .25s,opacity .15s;touch-action:manipulation}
      .sa-btn .ic{width:20px;height:20px}
      .sa-btn:active:not(:disabled){transform:translateY(3px);box-shadow:0 1px 0 var(--k);transition-duration:.06s}
      .sa-btn:disabled{opacity:.45;cursor:not-allowed;box-shadow:0 2px 0 var(--k)}
      .sa-btn-gold{background:var(--c-yellow,#ffd23f);color:#3a2600}
      .sa-btn-primary{background:var(--c-accent,#ff5fa2);color:var(--c-accent-ink,#2a0d1f)}
      .sa-btn-ghost{background:var(--c-surface-2,#4c3c8a);color:var(--c-text,#fff7ea)}
      .sa-btn-danger{background:var(--c-red,#ff4d5e);color:var(--k)}
      .sa-btn-link{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;min-height:40px;padding:0 12px;border:2.5px solid var(--k);border-radius:999px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 14px var(--c-font-display,'Fredoka',sans-serif);cursor:pointer;text-decoration:none;box-shadow:0 2px 0 var(--k)}
      @media (hover:hover) and (pointer:fine){.sa-btn:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 6px 0 var(--k)}}
      .sa-msg{display:none;align-items:center;gap:10px;margin-top:10px;padding:11px 14px;border:3px solid var(--k);border-radius:16px;font:700 15px var(--c-font-display,'Fredoka',sans-serif);box-shadow:0 3px 0 var(--k)}
      .sa-msg .ic{width:22px;height:22px;flex:0 0 auto}
      .sa-msg.is-on{display:flex;animation:saPop .4s var(--c-ease-bounce,ease)}
      .sa-msg.ok{background:var(--c-green,#3ddc84);color:#06331c}
      .sa-msg.err{background:var(--c-red,#ff4d5e);color:#fff}
      @keyframes saPop{from{transform:scale(.9);opacity:0}}
      .sa-error{color:#ffb3bd;font-size:13px;margin-top:6px;min-height:0;font-weight:800}
      .sa-error:not(:empty)::before{content:"";display:inline-block;width:8px;height:8px;margin-right:7px;border-radius:50%;background:var(--c-red,#ff4d5e);box-shadow:0 0 0 2px var(--k)}
      .sa-success{color:var(--c-green,#3ddc84);font-size:13px;margin-top:6px;font-weight:800}
      .sa-info{font-size:13px;color:var(--c-muted,#c8bdec);line-height:1.45;margin-top:6px;font-weight:700}
      .sa-code-display{margin:14px 0;padding:16px;border:3px dashed var(--k);border-radius:18px;background:var(--c-yellow,#ffd23f);text-align:center;box-shadow:0 4px 0 var(--k)}
      .sa-code-display .v{font:700 36px var(--c-font-display,'Fredoka',sans-serif);letter-spacing:.35em;color:#3a2600;-webkit-user-select:text;user-select:text}
      .sa-secret-input{text-transform:uppercase;letter-spacing:.08em}
      .sa-reward-list{display:grid;gap:8px;margin-top:10px}
      .sa-reward-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border:2.5px solid var(--k);border-radius:14px;background:var(--c-surface-2,#4c3c8a);font-size:13px;font-weight:700;box-shadow:0 2px 0 var(--k)}
      .sa-reward-item .ic{width:20px;height:20px;color:var(--c-yellow,#ffd23f)}
      .sa-reward-item strong{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .sa-reward-item span{color:var(--c-muted,#c8bdec);font-size:11px;text-transform:uppercase;letter-spacing:.06em}
      .sa-reward-action{flex:0 0 auto;min-height:40px;padding:0 12px;border:2.5px solid var(--k);border-radius:999px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 13px var(--c-font-display,'Fredoka',sans-serif);cursor:pointer}
      .sa-reward-action[aria-pressed="true"]{background:var(--c-accent,#ff5fa2);color:var(--c-accent-ink,#2a0d1f)}
      .sa-reward-action:disabled{opacity:.5;cursor:not-allowed}
      .sa-meta-row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 12px;min-height:52px;padding:8px 14px;margin-bottom:8px;border:2.5px solid var(--k);border-radius:16px;background:var(--c-surface-2,#4c3c8a);font-size:15px;box-shadow:0 2px 0 var(--k)}
      .sa-meta-row .k{color:var(--c-muted,#c8bdec);font-weight:800}
      .sa-meta-row .v{font:700 16px var(--c-font-display,'Fredoka',sans-serif);display:inline-flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;margin-left:auto;min-width:0;overflow-wrap:anywhere;text-align:right}
      .sa-pro{display:grid;gap:14px}
      .sa-section{display:grid;gap:10px;padding:14px;border:3px solid var(--k);border-radius:20px;background:var(--c-bg-2,#211a42)}
      .sa-section>h4{margin:0;font:700 16px var(--c-font-display,'Fredoka',sans-serif);display:flex;align-items:center;gap:8px}
      .sa-section>h4 .ic{width:20px;height:20px;color:var(--c-yellow,#ffd23f)}
      /* Avatar-Auswahl */
      .sa-avatar-picker{border:3px solid var(--k);border-radius:20px;background:var(--c-bg-2,#211a42);overflow:hidden}
      .sa-avatar-picker summary{display:flex;align-items:center;gap:12px;min-height:60px;padding:8px 14px;cursor:pointer;list-style:none;font:700 16px var(--c-font-display,'Fredoka',sans-serif);touch-action:manipulation}
      .sa-avatar-picker summary::-webkit-details-marker{display:none}
      .sa-avatar-picker summary .sa-chev{margin-left:auto;transition:transform .2s}
      .sa-avatar-picker[open] summary .sa-chev{transform:rotate(180deg)}
      .sa-avatar-picker-current{display:grid;place-items:center;width:44px;height:44px;flex:0 0 auto}
      .sa-avatar-picker-current .c-av{width:44px;height:44px;vertical-align:0}
      .sa-avatar-picker-body{padding:4px 14px 14px}
      .sa-avatar-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:10px}
      /* Viele Profilbilder: die Auswahl scrollt für sich, „Speichern“ bleibt sichtbar */
      .sa-box .sa-avatar-grid{max-height:min(54vh,440px);overflow-y:auto;overscroll-behavior:contain;padding:4px 4px 6px;margin:0 -4px;scrollbar-width:thin}
      .sa-avatar-choice{position:relative;display:grid;place-items:center;aspect-ratio:1;min-width:0;min-height:56px;padding:5px;border:3px solid var(--k);border-radius:18px;background:var(--c-surface-2,#4c3c8a);cursor:pointer;box-shadow:0 3px 0 var(--k);transition:transform .2s;touch-action:manipulation}
      .sa-avatar-choice .c-av{width:100%;height:100%;max-width:60px;max-height:60px;vertical-align:0}
      .sa-avatar-choice:active{transform:scale(.94)}
      .sa-avatar-choice.on{background:var(--c-yellow,#ffd23f);box-shadow:0 0 0 3px var(--k),0 3px 0 var(--k)}
      .sa-avatar-choice.on::after{content:"";position:absolute;right:-7px;top:-7px;width:24px;height:24px;border:2.5px solid var(--k);border-radius:50%;background:var(--c-green,#3ddc84) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 12.5l4 4 8-8' fill='none' stroke='%23150f2b' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/16px no-repeat}
      /* Privatsphäre: große Segment-Schalter statt Dropdowns */
      .sa-priv{display:grid;gap:6px}
      .sa-priv>span{font-weight:800;font-size:14px}
      .sa-seg{display:flex;gap:5px;padding:4px;border:2.5px solid var(--k);border-radius:999px;background:var(--c-surface,#3d2f73)}
      .sa-seg label{flex:1;position:relative;display:block}
      .sa-seg input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
      .sa-seg span{display:flex;align-items:center;justify-content:center;min-height:40px;padding:0 6px;border-radius:999px;color:var(--c-muted,#c8bdec);font:700 14px var(--c-font-display,'Fredoka',sans-serif);text-align:center;transition:background .15s,color .15s}
      .sa-seg input:checked+span{background:var(--c-accent,#ff5fa2);color:var(--c-accent-ink,#2a0d1f);box-shadow:0 0 0 2px var(--k)}
      .sa-seg input:focus-visible+span{outline:3px solid var(--c-yellow,#ffd23f);outline-offset:1px}
      /* Speichern-Leiste */
      .sa-savebar{position:sticky;bottom:-18px;margin:4px -18px -18px;padding:12px 18px calc(14px + env(safe-area-inset-bottom,0px));background:color-mix(in srgb,var(--c-surface,#3d2f73) 92%,transparent);border-top:3px solid var(--k);display:grid;gap:0;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
      .sa-dirty{display:none;align-items:center;gap:7px;margin-bottom:8px;color:var(--c-yellow,#ffd23f);font-weight:800;font-size:13px}
      .sa-dirty.is-on{display:flex}
      .sa-dirty::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--c-yellow,#ffd23f);box-shadow:0 0 0 2px var(--k)}
      .sa-savebar .sa-msg{margin:0 0 10px}
      @media(max-width:520px){
        .sa-overlay{padding:calc(env(safe-area-inset-top,0px) + 10px) 10px calc(env(safe-area-inset-bottom,0px) + 10px)}
        .sa-box{padding:16px}
        .sa-tab{font-size:14px;gap:5px;padding:0 6px}
        .sa-avatar-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
        .sa-seg span{font-size:13px}
      }
    `;
    document.head.appendChild(s);
  }

  function mount() {
    if (mounted) return;
    injectCss();
    overlay = document.createElement('div');
    overlay.className = 'sa-overlay';
    overlay.innerHTML = `<div class="sa-box" role="dialog" id="saBox"></div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) cancelAuth(); });
    // Capture: Escape schließt zuerst nur den Dialog, nicht das Einstellungsfenster darunter.
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (overlay.classList.contains('visible')) { e.stopPropagation(); e.preventDefault(); cancelAuth(); }
    }, true);
    mounted = true;
  }

  // ── Öffnen-API ───────────────────────────────────────────────────────
  // Profil/Konto/Extras sind Tabs der normalen Einstellungen (Hub: #hubOverlay,
  // in Spielen ein gleich aufgebautes Fenster). Das kleine .sa-overlay bleibt
  // nur für Anmelden/Registrieren, den neuen Code und die Dev-Tools.
  function open() {
    if (A() && A().isLoggedIn()) openTab('profil');
    else openLogin();
  }
  function openSettings(pane) { openTab(typeof pane === 'string' ? pane : 'profil'); }
  function openSocial() { openTab('profil'); }
  function openSecret() { openTab('extras'); }

  // opts: { onSuccess, onCancel, title, text } – onSuccess läuft nach erfolgreicher
  // Anmeldung bzw. nach Bestätigen des neuen Codes bei der Registrierung.
  let authFlow = null;
  function openLogin(opts)    { startAuth('login', opts); }
  function openRegister(opts) { startAuth('register', opts); }
  function startAuth(tab, opts) {
    mount(); closeSocialPanel();
    authFlow = (opts && typeof opts === 'object') ? opts : null;
    renderAuth(tab);
    show();
  }
  function finishAuth() {
    const flow = authFlow; authFlow = null;
    closeAuth();
    rerenderSettings(true);
    if (flow && typeof flow.onSuccess === 'function') { try { flow.onSuccess(); } catch (e) { console.warn('[AccountUI] onSuccess', e); } }
  }
  function cancelAuth() {
    const flow = authFlow; authFlow = null;
    closeAuth();
    if (flow && typeof flow.onCancel === 'function') { try { flow.onCancel(); } catch (_) {} }
  }

  // Hinweis „Du brauchst einen Account" mit Anmelden/Registrieren (Online-Modi).
  // opts: { title, text, onSuccess, onCancel }
  function requireAccount(opts) {
    opts = opts || {};
    if (A() && A().isLoggedIn()) { if (typeof opts.onSuccess === 'function') opts.onSuccess(); return true; }
    mount(); closeSocialPanel();
    authFlow = opts;
    const box = overlay.querySelector('#saBox');
    box.innerHTML = `
      <div class="sa-h">${icon('lock')}<span>${escapeHtml(opts.title || 'Du brauchst einen Account')}</span></div>
      <p class="sa-info" style="font-size:15px;margin:0 0 6px">${escapeHtml(opts.text || 'Online spielen geht nur mit Konto. Offline kannst du weiterhin ohne Anmeldung spielen.')}</p>
      <div class="sa-row">
        <button class="sa-btn sa-btn-gold" id="saNeedLogin" type="button">${icon('key')}Anmelden</button>
        <button class="sa-btn sa-btn-primary" id="saNeedRegister" type="button">${icon('user')}Registrieren</button>
      </div>
      <div class="sa-row" style="margin-top:10px"><button class="sa-btn sa-btn-ghost" id="saClose" type="button">Später</button></div>`;
    box.querySelector('#saNeedLogin').addEventListener('click', () => renderAuth('login'));
    box.querySelector('#saNeedRegister').addEventListener('click', () => renderAuth('register'));
    box.querySelector('#saClose').addEventListener('click', cancelAuth);
    show();
    return false;
  }

  function closeSocialPanel() {
    if (window.SpioniroSocial && typeof window.SpioniroSocial.close === 'function') {
      window.SpioniroSocial.close(true);
    }
  }

  function show() {
    overlay.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('visible')));
    setTimeout(() => { const f = overlay.querySelector('#saBox input:not([disabled]), #saBox .sa-btn'); f && f.focus({ preventScroll: true }); }, 80);
  }
  function closeAuth() {
    if (!overlay) return;
    overlay.classList.remove('visible');
    setTimeout(() => { if (!overlay.classList.contains('visible')) overlay.classList.remove('show'); }, 280);
  }
  function close() { closeAuth(); closeSettings(true); }

  // ── Auth-Screen: Login + Register als Tabs ──────────────────────────
  function renderAuth(initialTab) {
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-dev');
    box.innerHTML = `
      <div class="sa-h">${icon('user')}<span>Konto</span></div>
      <div class="sa-tabs">
        <button class="sa-tab ${initialTab==='login'?'on':''}" data-tab="login" type="button">Anmelden</button>
        <button class="sa-tab ${initialTab==='register'?'on':''}" data-tab="register" type="button">Registrieren</button>
      </div>
      <div id="saAuthBody"></div>
      <div class="sa-row" style="margin-top:18px;">
        <button class="sa-btn sa-btn-ghost" id="saClose" type="button">Später</button>
      </div>
    `;
    const tabs = box.querySelectorAll('[data-tab]');
    tabs.forEach(t => t.addEventListener('click', () => {
      tabs.forEach(x => x.classList.toggle('on', x === t));
      renderAuthBody(t.dataset.tab);
    }));
    box.querySelector('#saClose').addEventListener('click', cancelAuth);
    renderAuthBody(initialTab);
  }

  function renderAuthBody(tab) {
    const body = overlay.querySelector('#saAuthBody');
    if (tab === 'login') {
      body.innerHTML = `
        <div class="sa-field">
          <div class="sa-label">Benutzername</div>
          <input class="sa-input" id="saLogUser" autocomplete="username" maxlength="16">
        </div>
        <div class="sa-field">
          <div class="sa-label">Code</div>
          <input class="sa-input code" id="saLogCode" autocomplete="off" maxlength="4" inputmode="text" placeholder="····">
        </div>
        <p class="sa-info">Informationen zu deinem Konto und zur Speicherung der Anmeldedaten: <a href="/datenschutz" target="_blank" rel="noopener">Datenschutz (neuer Tab)</a>. Es gelten die <a href="/nutzungsbedingungen" target="_blank" rel="noopener">Spielregeln &amp; Nutzung (neuer Tab)</a>.</p>
        <div class="sa-error" id="saLogErr"></div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saLogBtn" type="button">Anmelden</button>
        </div>
        <div class="sa-info">Probleme beim Login? Melde dich beim Admin.</div>
      `;
      const lastUser = (A() && A().getUsername()) || '';
      body.querySelector('#saLogUser').value = lastUser;
      const submit = async () => {
        const u = body.querySelector('#saLogUser').value;
        const c = body.querySelector('#saLogCode').value;
        const err = body.querySelector('#saLogErr');
        err.textContent = '';
        const btn = body.querySelector('#saLogBtn');
        btn.disabled = true; btn.textContent = 'Anmelden…';
        try {
          await A().login(u, c);
          finishAuth();
        } catch (e) {
          err.textContent = (e.message || String(e));
        } finally {
          btn.disabled = false; btn.textContent = 'Anmelden';
        }
      };
      body.querySelector('#saLogBtn').addEventListener('click', submit);
      body.querySelector('#saLogCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    } else {
      body.innerHTML = `
        <div class="sa-field">
          <div class="sa-label">Benutzername</div>
          <input class="sa-input" id="saRegUser" autocomplete="off" maxlength="16" aria-describedby="saRegUserHint">
          <div class="sa-info" id="saRegUserHint">Mit diesem Benutzernamen kannst du dich später anmelden.</div>
        </div>
        <div class="sa-field">
          <div class="sa-label">Anzeigename</div>
          <input class="sa-input" id="saRegDisplay" autocomplete="off" maxlength="20" aria-describedby="saRegDisplayHint">
          <div class="sa-info" id="saRegDisplayHint">So sehen dich andere Spieler. Du kannst ihn später ändern.</div>
        </div>
        <div class="sa-field">
          <div class="sa-label">Code (4 Zeichen)</div>
          <input class="sa-input code" id="saRegCode" autocomplete="off" maxlength="4" inputmode="text" placeholder="····">
          <div class="sa-info">Merke dir diesen Code — du brauchst ihn zum Anmelden. Für die automatische Anmeldung werden Benutzername und Code in diesem Browser gespeichert. Melde dich auf gemeinsam genutzten Geräten wieder ab.</div>
        </div>
        <p class="sa-info">Dein Anzeigename und Spielergebnisse können für andere sichtbar sein. Verwende möglichst einen Spitznamen. Informationen vor der Registrierung: <a href="/datenschutz" target="_blank" rel="noopener">Datenschutz (neuer Tab)</a>, <a href="/nutzungsbedingungen" target="_blank" rel="noopener">Spielregeln &amp; Nutzung (neuer Tab)</a> und <a href="/impressum" target="_blank" rel="noopener">Impressum (neuer Tab)</a>.</p>
        <label class="sa-legal-check"><input type="checkbox" id="saRegLegal"><span>Ich akzeptiere die <a href="/nutzungsbedingungen" target="_blank" rel="noopener">Spielregeln &amp; Nutzung (neuer Tab)</a> und habe die <a href="/datenschutz" target="_blank" rel="noopener">Datenschutzhinweise (neuer Tab)</a> zur Kenntnis genommen.</span></label>
        <div class="sa-error" id="saRegErr"></div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saRegBtn" type="button">Registrieren</button>
        </div>
      `;
      body.querySelector('#saRegBtn').addEventListener('click', async () => {
        const u = body.querySelector('#saRegUser').value.trim().toLowerCase();
        const d = body.querySelector('#saRegDisplay').value.trim();
        const k = body.querySelector('#saRegCode').value.trim();
        const err = body.querySelector('#saRegErr');
        err.textContent = '';
        if (!body.querySelector('#saRegLegal').checked) {
          err.textContent = 'Bitte akzeptiere die Spielregeln und bestätige die Kenntnisnahme der Datenschutzhinweise.';
          body.querySelector('#saRegLegal').focus();
          return;
        }
        if (!A().isValidCode(A().normalizeCode(k))) {
          err.textContent = 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)';
          return;
        }
        const btn = body.querySelector('#saRegBtn');
        btn.disabled = true; btn.textContent = 'Erstelle…';
        try {
          const code = await A().register(u, d, k);
          renderNewCode(code, 'Account erstellt!', true);
        } catch (e) {
          err.textContent = (e.message || String(e));
          btn.disabled = false; btn.textContent = 'Registrieren';
        }
      });
    }
  }

  function renderNewCode(code, headline, continueFlow) {
    const box = overlay.querySelector('#saBox');
    box.innerHTML = `
      <div class="sa-h">${icon('party')}<span>${headline}</span></div>
      <p class="sa-info" style="margin-bottom:8px;">Dein Code — notiere ihn, du brauchst ihn zum Anmelden.</p>
      <div class="sa-code-display"><div class="v">${escapeHtml(code)}</div></div>
      <div class="sa-row">
        <button class="sa-btn sa-btn-gold" id="saCloseOk" type="button">Los geht's</button>
      </div>
    `;
    box.querySelector('#saCloseOk').addEventListener('click', () => {
      if (continueFlow) finishAuth();
      else { closeAuth(); rerenderSettings(true); }
    });
  }

  // ── Einstellungen: Profil / Konto / Extras ──────────────────────────
  const icon = (n, c) => (window.SpioniroIcons ? window.SpioniroIcons.svg(n, c) : '');
  const avatarSvg = v => (window.SpioniroAvatars ? window.SpioniroAvatars.svg(v) : escapeHtml(v || ''));
  // Avatar inkl. selbst gemaltem Profilbild (icons.js erkennt custom:-Verweise).
  const avatarHtml = v => avatarSvg(v);
  const fmtDateDe = d => d ? d.toLocaleDateString('de-DE') : '—';
  const WEEK = 7 * 24 * 3600 * 1000;
  const PANES = ['spiel', 'profil', 'konto', 'versionen', 'extras'];
  const S = { dirty: false, pane: 'profil', editCode: false, saving: false, gen: 0, logged: null, user: null };
  let gameModal = null;

  function friendlyError(e) {
    const msg = String((e && e.message) || e || '');
    if (/avatar not found/i.test(msg)) return 'Dieser Avatar ist auf dem Server nicht verfügbar. Bitte wähle einen anderen.';
    if (/custom avatars disabled/i.test(msg)) return 'Eigene Profilbilder sind nicht erlaubt – bitte wähle einen Avatar aus der Liste.';
    if (/failed to fetch|network|load failed|timeout/i.test(msg)) return 'Keine Verbindung zum Server. Bitte prüfe dein Internet und versuche es erneut.';
    return msg || 'Unbekannter Fehler.';
  }

  const hub = () => window.SpioniroHubSettings || null;
  function settingsRoot() { const h = hub(); return h ? h.root : gameModal; }
  function settingsOpen() {
    const h = hub(); if (h) return h.isOpen();
    return !!(gameModal && gameModal.classList.contains('is-open'));
  }
  function canLeave() {
    if (!S.dirty) return true;
    if (!confirm('Ungespeicherte Änderungen verwerfen?')) return false;
    S.dirty = false;
    return true;
  }

  function ensureSettingsCss() {
    if (document.querySelector('link[href^="/settings.css"]')) return;   // (Version in der Adresse: ?v=4)
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = '/settings.css?v=6';
    document.head.appendChild(link);
  }

  function headHtml() {
    return `<div class="profile-card">
      <span class="profile-ava-wrap"><span class="profile-ava" data-avatar data-sa-head-ava></span><button class="profile-edit profile-edit-ava" type="button" data-sa-edit="avatar" aria-label="Avatar ändern" title="Avatar ändern" hidden>${icon('pencil')}</button><button class="profile-edit profile-edit-frame" type="button" data-sa-frame aria-label="Profilrahmen ändern" title="Profilrahmen ändern" aria-expanded="false" hidden>${icon('pencil')}</button></span>
      <div><span class="profile-name-row"><strong data-sa-head-name>Gast</strong><button class="profile-edit" type="button" data-sa-edit="name" aria-label="Name ändern" title="Name ändern" hidden>${icon('pencil')}</button></span><span class="profile-user" data-sa-head-user>Nicht angemeldet</span></div>
    </div>`;
  }

  // Einstellungsfenster für Seiten ohne #hubOverlay (alle Spiele).
  function ensureGameModal() {
    if (gameModal) return gameModal;
    injectCss(); ensureSettingsCss();
    const tab = (id, ic, label) => `<button class="c-tab" type="button" role="tab" data-pane="${id}"><i class="c-tab-ico" aria-hidden="true">${icon(ic)}</i>${label}</button>`;
    const el = document.createElement('div');
    el.className = 'c-modal sa-settings';
    el.id = 'saSettings';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `
      <div class="c-modal-box c-panel set-box" role="dialog" aria-modal="true" aria-label="Einstellungen">
        <nav class="set-side" aria-label="Einstellungs-Bereiche" style="--set-tabs:5">
          <h2>Einstellungen</h2>
          ${tab('spiel', 'book', 'Spiel')}${tab('profil', 'user', 'Profil')}${tab('konto', 'lock', 'Konto')}${tab('versionen', 'book', '<span class="set-tab-long">Versionsverlauf</span><span class="set-tab-short">Versionen</span>')}${tab('extras', 'gift', 'Extras')}
          <button class="c-btn c-btn--primary c-btn--sm set-close" type="button" data-sa-close aria-label="Einstellungen schließen"><i class="set-close-x" aria-hidden="true">${icon('close')}</i><span class="set-close-txt">Fertig</span></button>
        </nav>
        <div class="set-main">
          <section class="set-pane" data-pane="spiel">
            <h3 data-sa-game-title>Spiel</h3>
            <div data-sa-host="spiel"></div>
          </section>
          <section class="set-pane" data-pane="profil">
            <h3>Profil</h3>
            ${headHtml()}
            <div data-sa-host="profil"></div>
            <div class="set-actions"><button class="c-btn c-btn--ghost" type="button" data-sa-friends>${icon('users')} Freunde öffnen</button></div>
          </section>
          <section class="set-pane" data-pane="konto">
            <h3>Konto</h3>
            <div data-sa-host="konto"></div>
            <div class="set-actions">
              <button class="c-btn c-btn--ghost" type="button" data-sa-refresh title="App komplett neu laden, Cache leeren">${icon('refresh')} App aktualisieren</button>
              <a class="c-btn c-btn--ghost" href="/impressum">${icon('doc')} Impressum</a>
              <a class="c-btn c-btn--ghost" href="/datenschutz">Datenschutz</a>
              <a class="c-btn c-btn--ghost" href="/kontakt">Kontakt &amp; Melden</a>
            </div>
          </section>
          <section class="set-pane" data-pane="versionen">
            <h3>Versionsverlauf</h3>
            <div data-sa-host="versionen"></div>
          </section>
          <section class="set-pane" data-pane="extras">
            <h3>Extras</h3>
            <div data-sa-host="extras"></div>
          </section>
        </div>
      </div>`;
    document.body.appendChild(el);
    el.querySelectorAll('.set-side [data-pane]').forEach(b => b.addEventListener('click', () => showGamePane(b.dataset.pane)));
    el.querySelector('[data-sa-close]').addEventListener('click', () => closeSettings());
    el.addEventListener('click', e => { if (e.target === el) closeSettings(); });
    el.querySelector('[data-sa-refresh]').addEventListener('click', hardRefresh);
    el.querySelector('[data-sa-friends]').addEventListener('click', () => {
      if (!canLeave()) return;
      closeSettings(true);
      const soc = window.SpioniroSocial;
      if (soc && typeof soc.open === 'function') soc.open();
      else { const l = document.querySelector('.soc-launch'); if (l) l.click(); }
    });
    gameModal = el;
    return el;
  }
  function showGamePane(id, force) {
    if (!PANES.includes(id)) id = 'profil';
    if (!force && id !== S.pane && !canLeave()) return;
    const el = ensureGameModal();
    el.querySelectorAll('.set-side [data-pane]').forEach(b => { const on = b.dataset.pane === id; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); });
    el.querySelectorAll('.set-pane').forEach(p => p.classList.toggle('is-on', p.dataset.pane === id));
    renderPane(id, el);
  }

  function openTab(pane) {
    if (!PANES.includes(pane)) pane = 'profil';
    closeSocialPanel();
    if (overlay && overlay.classList.contains('visible')) closeAuth();
    S.editCode = false;
    const h = hub();
    if (h) { h.open(pane === 'spiel' ? 'profil' : pane); return; }
    const el = ensureGameModal();
    showGamePane(pane, true);
    el.classList.add('is-open');
    el.setAttribute('aria-hidden', 'false');
    if (window.SpioniroUI && window.SpioniroUI.sfx) window.SpioniroUI.sfx('pop');
    setTimeout(() => { const t = el.querySelector('.set-side .c-tab.is-on'); t && t.focus({ preventScroll: true }); }, 60);
  }
  function closeSettings(force) {
    const h = hub();
    if (h) { if (h.isOpen()) { if (force) S.dirty = false; h.close(); } return; }
    if (!gameModal || !gameModal.classList.contains('is-open')) return;
    if (!force && !canLeave()) return;
    S.dirty = false;
    gameModal.classList.remove('is-open');
    gameModal.setAttribute('aria-hidden', 'true');
  }

  // Hub (index.html) meldet Tab-Wechsel per Event; Spiele rufen renderPane direkt.
  document.addEventListener('spioniro:settings-pane', e => {
    const d = e.detail || {};
    if (d.root && PANES.includes(d.pane)) renderPane(d.pane, d.root);
    else if (d.root) { S.pane = d.pane; syncHead(d.root); }
  });
  document.addEventListener('spioniro:settings-close', () => { S.dirty = false; });

  function syncHead(root) {
    root = root || settingsRoot();
    if (!root) return;
    const acc = A();
    const logged = !!(acc && acc.isLoggedIn && acc.isLoggedIn());
    const snap = logged ? (acc.getSnapshot && acc.getSnapshot()) || {} : {};
    const user = logged ? acc.getUsername() : '';
    const name = logged ? ((acc.getDisplayName && acc.getDisplayName()) || user) : 'Gast';
    const ava = root.querySelector('[data-sa-head-ava]');
    const nm = root.querySelector('[data-sa-head-name]');
    const us = root.querySelector('[data-sa-head-user]');
    root.querySelectorAll('[data-sa-edit], [data-sa-frame]').forEach(b => { b.hidden = !logged; });
    if (!logged) root.querySelectorAll('.sp-frame-pick').forEach(n => n.remove());
    if (ava && !S.previewAvatar) ava.innerHTML = logged ? avatarHtml(acc.getAvatar ? acc.getAvatar() : snap.avatar) : avatarSvg('');
    if (nm) nm.textContent = name || 'Gast';
    if (us) us.innerHTML = logged ? '@' + escapeHtml(user) + ' ' + ((acc.badgeHtml && acc.badgeHtml(snap)) || '') : 'Nicht angemeldet';
    syncHeadFrame(root);
  }
  // Levelsystem (progress.js, Server: supabase/schema/88_progression.sql) – erst bei Bedarf nachladen
  function loadProgress() {
    if (window.SpioniroProgress) return Promise.resolve(window.SpioniroProgress);
    if (!loadProgress.p) loadProgress.p = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = '/progress.js?v=6';
      s.onload = () => resolve(window.SpioniroProgress || null);
      s.onerror = () => { loadProgress.p = null; resolve(null); };
      document.head.appendChild(s);
    });
    return loadProgress.p;
  }
  function syncHeadFrame(root) {
    const ava = root && root.querySelector('[data-sa-head-ava]');
    const P = window.SpioniroProgress, acc = A();
    if (!ava || !P) return;
    const logged = !!(acc && acc.isLoggedIn && acc.isLoggedIn());
    // Rahmen um den Bildbereich (das Bild selbst schneidet mit overflow:hidden alles außerhalb ab)
    const target = ava.closest('.profile-ava-wrap') || ava;
    if (target !== ava) P.applyFrame(ava, '');
    P.applyFrame(target, logged ? P.equipped('frame') : '');
  }
  document.addEventListener('spioniro:progress', () => syncHeadFrame(settingsRoot()));
  function setHeadAvatar(html) {
    const root = settingsRoot(); const ava = root && root.querySelector('[data-sa-head-ava]');
    if (ava) ava.innerHTML = html;
  }

  // Versionsverlauf (changelog.js): Daten + Darstellung liegen zentral in /changelog.js und werden erst beim ersten Öffnen nachgeladen
  function renderVersions(host) {
    const show = () => { if (window.SpioniroChangelog) window.SpioniroChangelog.render(host); else host.innerHTML = '<p class="set-hint">Versionsverlauf nicht verfügbar.</p>'; };
    if (window.SpioniroChangelog) { show(); return; }
    host.innerHTML = '<p class="set-hint sa-loading">Versionsverlauf wird geladen …</p>';
    const s = document.createElement('script');
    s.src = '/changelog.js?v=1'; s.onload = show; s.onerror = show;
    document.head.appendChild(s);
  }

  function renderPane(pane, root) {
    S.pane = pane;
    S.gen++;
    S.previewAvatar = false;
    root = root || settingsRoot();
    if (!root) return;
    injectCss();
    syncHead(root);
    const host = root.querySelector(`[data-sa-host="${pane}"]`);
    if (!host) return;
    if (pane === 'spiel') { renderGameTab(host, root); return; }
    if (pane === 'versionen') { renderVersions(host); return; }   // für alle sichtbar, auch ohne Konto
    const logged = !!(A() && A().isLoggedIn && A().isLoggedIn());
    S.logged = logged; S.user = logged ? A().getUsername() : null;
    S.dirty = false;
    if (!logged) { renderGuest(host, pane); return; }
    if (pane === 'profil') renderProfileTab(host, root);
    else if (pane === 'konto') renderAccountTab(host, root);
    else renderExtrasTab(host, root);
  }
  // Nach Login/Logout/Code-Änderung den sichtbaren Tab neu aufbauen.
  function rerenderSettings(force) {
    if (!settingsOpen() || !PANES.includes(S.pane)) return;
    if (!force && S.dirty) return;
    renderPane(S.pane, settingsRoot());
  }

  // Tab „Spiel“: Regeln der aktuellen Seite (page-chrome.js, [data-sp-rules]) + allgemeine Optionen.
  function renderGameTab(host, root) {
    const C = window.SpioniroChrome, UI = window.SpioniroUI;
    const title = root.querySelector('[data-sa-game-title]');
    if (title) title.textContent = (C && C.gameTitle && C.gameTitle()) || 'Spiel';
    const box = document.createElement('div');
    box.innerHTML = (C && C.getRules && C.getRules()) || '';
    // Kopie ohne Bedienelemente und ohne doppelte IDs
    box.querySelectorAll('button, .dlg-head, [data-sp-rules-skip]').forEach(n => n.remove());
    // Dialog-Rahmen der Quelle auflösen (sonst entsteht ein Rahmen im Rahmen)
    box.querySelectorAll('.dialog, .overlay-box, .rules-dialog').forEach(n => n.replaceWith(...n.childNodes));
    box.querySelectorAll('h2').forEach(n => { n.outerHTML = '<h3>' + n.innerHTML + '</h3>'; });
    box.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    const p = UI ? UI.prefs : {};
    const sw = (key, label, hint, on) => `<label class="set-row"><div><strong>${label}</strong>${hint ? `<small class="set-hint">${hint}</small>` : ''}</div><span class="c-switch"><input type="checkbox" data-sa-pref="${key}"${on ? ' checked' : ''}><span class="c-switch-track"></span></span></label>`;
    host.innerHTML = `
      ${box.textContent.trim() ? `<details class="set-rules" open><summary>Spielregeln</summary><div class="set-rules-body"></div></details>` : ''}
      ${sw('sound', 'Töne', '', p.sound !== false)}
      ${sw('haptics', 'Vibration', 'Nur auf Geräten, die das unterstützen.', p.haptics !== false)}
      ${sw('motion', 'Weniger Animationen', '', p.motion === 'reduced')}
      <label class="set-row ph-pref"><div><strong>Apple-Pencil-Hinweis</strong><small class="set-hint">Tastatur-Tipp in Lobbys nach Stiftnutzung auf dem iPad.</small></div><span class="c-switch"><input type="checkbox" data-pencil-hints${p.pencilHints !== false ? ' checked' : ''}><span class="c-switch-track"></span></span></label>`;
    const body = host.querySelector('.set-rules-body');
    if (body) body.append(...box.childNodes);
    host.querySelectorAll('[data-sa-pref]').forEach(input => input.addEventListener('change', () => {
      if (!UI || !UI.setPref) return;
      const k = input.dataset.saPref;
      UI.setPref(k, k === 'motion' ? (input.checked ? 'reduced' : 'system') : input.checked);
    }));
  }

  function renderGuest(host, pane) {
    const text = {
      profil: 'Melde dich an, um dein Profil, deinen Avatar und deine Privatsphäre einzustellen.',
      konto: 'Mit einem Konto spielst du online, sammelst Highscores und behältst dein Casino-Guthaben.',
      extras: 'Melde dich an, um Secret-Codes einzulösen und freigeschaltete Extras zu nutzen.',
    }[pane] || '';
    host.innerHTML = `
      <div class="sa-section">
        <p class="sa-info" style="margin:0;font-size:15px">${text}</p>
        <div class="sa-row" style="margin-top:4px">
          <button class="sa-btn sa-btn-gold" type="button" data-sa-login>${icon('key')}Anmelden</button>
          <button class="sa-btn sa-btn-primary" type="button" data-sa-register>${icon('user')}Registrieren</button>
        </div>
      </div>`;
    host.querySelector('[data-sa-login]').addEventListener('click', () => openLogin());
    host.querySelector('[data-sa-register]').addEventListener('click', () => openRegister());
  }

  // ── Tab "Profil" ─────────────────────────────────────────────────────
  // Hier steht nur noch die Privatsphäre. Avatar und Name werden über die Stifte im Profilkopf geändert (openProfileEdit).
  async function renderProfileTab(host, root) {
    const gen = S.gen;
    host.innerHTML = `<div id="saSocialBody"><div class="sa-info sa-loading">Profil wird geladen …</div></div>`;
    const inner = host.querySelector('#saSocialBody');
    let social = window.SpioniroSocial;
    for (let i = 0; !social && i < 30; i++) { await new Promise(r => setTimeout(r, 100)); social = window.SpioniroSocial; }
    let profile = null;
    try {
      if (!social || !social.ProfileService) throw new Error('Profil-Dienst ist gerade nicht erreichbar.');
      profile = await social.ProfileService.getProfile();
    } catch (e) {
      if (inner.isConnected && gen === S.gen) inner.innerHTML = `<div class="sa-msg err is-on">${icon('warning')}<span>${escapeHtml(friendlyError(e))}</span></div>
        <div class="sa-row"><button class="sa-btn sa-btn-ghost" id="saRetry" type="button">${icon('refresh')}Erneut versuchen</button></div>`;
      const r = inner.querySelector('#saRetry'); if (r) r.onclick = () => renderPane('profil', root);
      return;
    }
    if (!inner.isConnected || gen !== S.gen || S.pane !== 'profil') return;

    const settings = profile.settings || {};
    const seg = (name, value, opts) => `<div class="sa-seg" role="radiogroup">${opts.map(([v, l]) =>
      `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
    const vis = [['EVERYONE', 'Alle'], ['FRIENDS', 'Freunde'], ['NOBODY', 'Niemand']];

    inner.innerHTML = `
      <div id="saProgress" class="sa-progress-tile"></div>
      <form class="sa-pro sa-social-form" id="saSocialForm" novalidate>
        <div class="sa-section">
          <h4>${icon('eye')}Privatsphäre</h4>
          <div class="sa-priv"><span>Profil sichtbar für</span>${seg('show_profile', settings.show_profile || 'EVERYONE', vis)}</div>
          <div class="sa-priv"><span>Online-Status sichtbar für</span>${seg('show_online_status', settings.show_online_status || 'EVERYONE', vis)}</div>
          <div class="sa-priv"><span>Aktuelles Spiel sichtbar für</span>${seg('show_current_game', settings.show_current_game || 'EVERYONE', vis)}</div>
          <div class="sa-priv"><span>Freunde dürfen beitreten</span>${seg('default_join_permission', settings.default_join_permission || 'FRIENDS', [['FRIENDS', 'Ja'], ['INVITE_ONLY', 'Mit Einladung'], ['NOBODY', 'Nein']])}</div>
        </div>
        <div class="sa-savebar">
          <div class="sa-dirty" id="saDirty">Ungespeicherte Änderungen</div>
          <div class="sa-msg" id="saSocialMsg" role="status" aria-live="polite"></div>
          <button class="sa-btn sa-btn-primary" type="submit" id="saSaveProfile" disabled>${icon('check')}Speichern</button>
        </div>
      </form>`;

    loadProgress().then(P => {
      const box = inner.querySelector('#saProgress');
      if (!box) return;
      if (P) P.renderOwn(box); else box.innerHTML = '';
    });
    const form = inner.querySelector('#saSocialForm');
    const saveBtn = form.querySelector('#saSaveProfile');
    const msg = form.querySelector('#saSocialMsg');
    const snapshotForm = () => {
      const d = new FormData(form);
      return JSON.stringify({
        show_profile: d.get('show_profile'), show_online_status: d.get('show_online_status'), show_current_game: d.get('show_current_game'),
        default_join_permission: d.get('default_join_permission'),
      });
    };
    let baseline = snapshotForm();
    const showMsg = (kind, text) => {
      msg.className = 'sa-msg is-on ' + kind;
      msg.innerHTML = icon(kind === 'ok' ? 'check' : 'warning') + '<span></span>';
      msg.querySelector('span').textContent = text;
    };
    const hideMsg = () => { msg.className = 'sa-msg'; msg.textContent = ''; };
    const updateDirty = () => {
      const dirty = snapshotForm() !== baseline;
      S.dirty = dirty;
      saveBtn.disabled = !dirty;
      form.querySelector('#saDirty').classList.toggle('is-on', dirty);
      if (dirty) hideMsg();
    };
    form.addEventListener('input', updateDirty);
    form.addEventListener('change', updateDirty);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saveBtn.disabled) return;
      const d = new FormData(form);
      const before = JSON.parse(baseline);
      const patch = {};
      ['show_profile', 'show_online_status', 'show_current_game', 'default_join_permission'].forEach(k => {
        const v = d.get(k);
        if (v !== before[k]) patch[k] = v;
      });
      saveBtn.disabled = true; saveBtn.innerHTML = icon('hourglass') + 'Speichere …'; hideMsg();
      S.saving = true;
      try {
        if (Object.keys(patch).length) await social.ProfileService.updateProfile(patch);
        try { await social.refresh({ silent: true }); } catch (_) {}
        baseline = snapshotForm();
        S.dirty = false;
        form.querySelector('#saDirty').classList.remove('is-on');
        showMsg('ok', 'Privatsphäre gespeichert.');
        if (window.SpioniroUI) window.SpioniroUI.sfx('win');
        saveBtn.innerHTML = icon('check') + 'Speichern';
        saveBtn.disabled = true;
      } catch (err) {
        showMsg('err', friendlyError(err));
        if (window.SpioniroUI) window.SpioniroUI.sfx('error');
        saveBtn.innerHTML = icon('check') + 'Speichern';
        saveBtn.disabled = false;
      } finally {
        S.saving = false;
      }
    });
  }

  // ── Stifte im Profilkopf: Avatar und Name direkt ändern ──────────────
  async function openProfileEdit(kind) {
    if (!(A() && A().isLoggedIn && A().isLoggedIn())) return;
    if (!canLeave()) return;
    mount();
    authFlow = null;
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-pro', 'sa-box-social', 'sa-box-dev');
    box.innerHTML = `<div class="sa-h">${icon('pencil')}<span>${kind === 'name' ? 'Name ändern' : 'Avatar ändern'}</span></div><div class="sa-info sa-loading">Lädt …</div>`;
    show();
    let social = window.SpioniroSocial;
    for (let i = 0; !social && i < 30; i++) { await new Promise(r => setTimeout(r, 100)); social = window.SpioniroSocial; }
    if (kind === 'name') renderNameEdit(box, social); else await renderAvatarEdit(box, social);
  }
  // Nach dem Speichern: Konto-Stand neu laden, Kopf und Freundesliste aktualisieren, Dialog schließen
  async function finishProfileEdit(social) {
    await A().login(A().getUsername(), A().getCode());
    try { if (social) await social.refresh({ silent: true }); } catch (_) {}
    syncHead();
    closeAuth();
    if (window.SpioniroUI) window.SpioniroUI.sfx('win');
  }
  function renderNameEdit(box, social) {
    const snap = A().getSnapshot() || {};
    const current = (A().getDisplayName && A().getDisplayName()) || A().getUsername();
    const last = snap.last_name_change_at ? new Date(snap.last_name_change_at) : null;
    const can = !last || (Date.now() - last.getTime()) >= WEEK;
    const next = last ? new Date(last.getTime() + WEEK) : null;
    box.innerHTML = `
      <div class="sa-h">${icon('pencil')}<span>Name ändern</span></div>
      <div class="sa-field">
        <div class="sa-label"><span>Anzeigename</span><span class="sa-count" id="peCount"></span></div>
        <input class="sa-input" id="peName" maxlength="20" autocomplete="nickname" value="${escapeHtml(current)}" ${can ? '' : 'disabled'}>
        ${can ? '<div class="sa-info">Du kannst deinen Namen einmal pro Woche ändern.</div>' : `<div class="sa-info">Du kannst deinen Namen ab ${fmtDateDe(next)} wieder ändern.</div>`}
        <div class="sa-error" id="peErr"></div>
      </div>
      <div class="sa-row">
        <button class="sa-btn sa-btn-gold" id="peSave" type="button" ${can ? '' : 'disabled'}>${icon('check')}Speichern</button>
        <button class="sa-btn sa-btn-ghost" id="peCancel" type="button">Abbrechen</button>
      </div>`;
    const input = box.querySelector('#peName'), save = box.querySelector('#peSave'), err = box.querySelector('#peErr'), count = box.querySelector('#peCount');
    const upd = () => { count.textContent = `${input.value.length}/${input.maxLength}`; };
    upd(); input.addEventListener('input', upd);
    box.querySelector('#peCancel').onclick = () => closeAuth();
    const submit = async () => {
      const name = input.value.trim();
      err.textContent = '';
      if (!name) { err.textContent = 'Der Anzeigename darf nicht leer sein.'; return; }
      if (name === current) { closeAuth(); return; }
      save.disabled = true; save.innerHTML = icon('hourglass') + 'Speichere …';
      try { await A().changeName(name); await finishProfileEdit(social); }
      catch (e) { err.textContent = friendlyError(e); save.disabled = false; save.innerHTML = icon('check') + 'Speichern'; if (window.SpioniroUI) window.SpioniroUI.sfx('error'); }
    };
    save.onclick = submit;
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (!save.disabled) submit(); } });
    setTimeout(() => { if (!input.disabled) input.focus({ preventScroll: true }); }, 60);
  }
  async function renderAvatarEdit(box, social) {
    let serverAvatars = [];
    try {
      if (!social || !social.ProfileService) throw new Error('Profil-Dienst ist gerade nicht erreichbar.');
      serverAvatars = await social.ProfileService.getAvatars().catch(() => []);
    } catch (e) {
      box.innerHTML = `<div class="sa-h">${icon('pencil')}<span>Avatar ändern</span></div><div class="sa-msg err is-on">${icon('warning')}<span>${escapeHtml(friendlyError(e))}</span></div>
        <div class="sa-row"><button class="sa-btn sa-btn-ghost" id="peCancel" type="button">Schließen</button></div>`;
      box.querySelector('#peCancel').onclick = () => closeAuth();
      return;
    }
    // SVG-Avatare ↔ DB-Avatar-IDs (Tabelle "avatars"). Nur Avatare anbieten, die der Server kennt.
    const known = new Set((serverAvatars || []).map(a => a.id));
    const choices = (window.SpioniroAvatars ? window.SpioniroAvatars.list : []).filter(a => !known.size || known.has(a.id));
    box.innerHTML = `
      <div class="sa-h">${icon('pencil')}<span>Avatar ändern</span></div>
      ${A()?.canDrawAvatar?.() ? `<div class="sa-row" style="margin:0 0 12px"><button class="sa-btn sa-btn-gold" type="button" id="peDraw">${icon('pencil')}Profilbild selbst malen</button></div>` : '<p class="sa-info">Eigene Profilbilder zeichnen: ab der Rolle Beta-Tester. Die Rolle vergibt ein Admin.</p>'}
      <div class="sa-reward-avatars" hidden></div>
      <div class="sa-avatar-grid" role="listbox" aria-label="Avatar auswählen">
        ${choices.map(a => `<button class="sa-avatar-choice" type="button" role="option" data-avatar-id="${escapeHtml(a.id)}" data-avatar-key="${a.key}" title="${escapeHtml(a.name)}" aria-label="${escapeHtml(a.name)}" aria-selected="false">${avatarSvg(a.key)}</button>`).join('')}
      </div>
      <div class="sa-error" id="peErr"></div>
      <div class="sa-row">
        <button class="sa-btn sa-btn-gold" id="peSave" type="button" disabled>${icon('check')}Speichern</button>
        <button class="sa-btn sa-btn-ghost" id="peCancel" type="button">Abbrechen</button>
      </div>`;
    const grid = box.querySelector('.sa-avatar-grid'), save = box.querySelector('#peSave'), err = box.querySelector('#peErr');
    let pickedId = '';
    // Freigeschaltete Profilbilder aus Secret-Codes (supabase/schema/89_admin_konsole.sql): Antippen übernimmt sofort
    (async () => {
      const host = box.querySelector('.sa-reward-avatars');
      try {
        const list = (await A().getSecretRewards(true) || []).filter(e => e && e.reward && e.reward.kind === 'avatar' && e.reward.image_id);
        if (!list.length || !host.isConnected) return;
        const imgs = await A().rewardImages(list.map(e => e.reward.image_id));
        host.innerHTML = `<div class="sa-label">Deine Belohnungen</div><div class="sa-avatar-grid">${list.map(e => imgs[e.reward.image_id] ? `<button class="sa-avatar-choice" type="button" data-reward-avatar="${escapeHtml(e.entitlement_key)}" title="${escapeHtml(e.label)}" aria-label="${escapeHtml(e.label)}"><img src="${imgs[e.reward.image_id]}" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover"></button>` : '').join('')}</div>`;
        host.hidden = false;
        host.querySelectorAll('[data-reward-avatar]').forEach(b => b.onclick = async () => {
          host.querySelectorAll('button').forEach(x => { x.disabled = true; }); err.textContent = '';
          try { await A().useRewardAvatar(b.dataset.rewardAvatar); await finishProfileEdit(social); }
          catch (e) { err.textContent = friendlyError(e); host.querySelectorAll('button').forEach(x => { x.disabled = false; }); }
        });
      } catch (_) { /* ohne Belohnungen bleibt der Bereich verborgen */ }
    })();
    grid.addEventListener('click', e => {
      const b = e.target.closest('[data-avatar-id]'); if (!b) return;
      pickedId = b.dataset.avatarId;
      grid.querySelectorAll('.sa-avatar-choice').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
      save.disabled = false;
      if (window.SpioniroUI) window.SpioniroUI.sfx('pop');
    });
    box.querySelector('#peCancel').onclick = () => closeAuth();
    save.onclick = async () => {
      if (!pickedId) return;
      err.textContent = '';
      save.disabled = true; save.innerHTML = icon('hourglass') + 'Speichere …';
      try { await social.ProfileService.updateProfile({ avatar_id: pickedId }); await finishProfileEdit(social); }
      catch (e) { err.textContent = friendlyError(e); save.disabled = false; save.innerHTML = icon('check') + 'Speichern'; if (window.SpioniroUI) window.SpioniroUI.sfx('error'); }
    };
    const drawBtn = box.querySelector('#peDraw');
    if (drawBtn) drawBtn.onclick = async () => {
      drawBtn.disabled = true;
      try {
        await loadDrawTool();
        closeAuth();   // das Zeichenwerkzeug liegt über allem – Dialog erst schließen
        window.SpioniroAvatarDraw.open({ onSaved: () => { syncHead(); rerenderSettings(true); try { social.refresh({ silent: true }); } catch (_) {} } });
      } catch (e) { err.textContent = friendlyError(e); drawBtn.disabled = false; }
    };
  }
  // Ein Listener für alle Profilköpfe (Hub-Einstellungen und Spiel-Einstellungen)
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-sa-edit]');
    if (b) { e.preventDefault(); openProfileEdit(b.dataset.saEdit); return; }
    // Zweiter Stift am Profilbild: Profilrahmen direkt unter dem Profilkopf auswählen
    const f = e.target.closest && e.target.closest('[data-sa-frame]');
    if (f) { e.preventDefault(); loadProgress().then(P => { if (P) P.toggleFramePicker(f.closest('.profile-card'), f); }); }
  });

  // ── Tab "Konto" ──────────────────────────────────────────────────────
  function renderAccountTab(body, root) {
    const snap = A() && A().getSnapshot();
    const user = (A() && A().getUsername()) || '?';
    const lastCode = snap && snap.last_code_change_at ? new Date(snap.last_code_change_at) : null;
    const canChangeCode = !lastCode || (Date.now() - lastCode.getTime()) >= WEEK;
    const nextCodeDate = lastCode ? new Date(lastCode.getTime() + WEEK) : null;
    const isDev = !!(snap && snap.role === 'dev');
    const editCode = !!S.editCode;
    const badge = (A() && A().badgeHtml) ? A().badgeHtml(snap) : '';

    body.innerHTML = `
      <div class="sa-meta-row"><span class="k">Benutzername</span><span class="v">@${escapeHtml(user)}</span></div>
      <div class="sa-meta-row"><span class="k">Guthaben</span><span class="v">${icon('coins')}${snap ? fmtMoney(snap.balance_cents) : '—'}</span></div>
      ${snap && snap.role ? `<div class="sa-meta-row"><span class="k">Rolle</span><span class="v">${badge} ${escapeHtml(devRoleName(snap.role))}${snap.role === 'verified' ? ' <small style="opacity:.7;font-weight:700">· nur für dich sichtbar</small>' : ''}</span></div>` : ''}
      ${editCode ? `
      <div class="sa-section">
        <h4>${icon('key')}Code ändern</h4>
        <input class="sa-input code" id="saNewCode" maxlength="4" placeholder="••••" autocomplete="off" ${canChangeCode ? '' : 'disabled'}>
        <div class="sa-info">${canChangeCode ? '4 Zeichen, A–Z oder 0–9. Merke ihn dir gut!' : 'Nächste Änderung ab ' + fmtDateDe(nextCodeDate) + '.'}</div>
        <div class="sa-msg" id="saCodeMsg" role="status"></div>
        <div class="sa-error" id="saCodeErr" hidden></div>
        <div class="sa-row" style="margin-top:4px">
          <button class="sa-btn sa-btn-gold" id="saCodeBtn" type="button" ${canChangeCode ? '' : 'disabled'}>${icon('check')}Speichern</button>
          <button class="sa-btn sa-btn-ghost" id="saCodeRandBtn" type="button" ${canChangeCode ? '' : 'disabled'} title="Zufälligen Code erzeugen" aria-label="Zufälligen Code erzeugen" style="flex:0 0 56px;padding:0">${icon('dice')}</button>
          <button class="sa-btn sa-btn-ghost" id="saCodeCancel" type="button">Abbrechen</button>
        </div>
      </div>` : `
      <div class="sa-meta-row"><span class="k">Code</span><span class="v">••••<button class="sa-btn-link" id="saEditCode" type="button">${icon('pencil')}Ändern</button></span></div>`}
      ${isDev ? `
      <div class="sa-meta-row"><span class="k">${icon('wrench')} Dev-Tools</span><span class="v">
        <button class="sa-btn-link" id="saOpenDev" type="button">Schnellansicht</button>
        <a class="sa-btn-link" href="/admin/">Admin</a></span></div>` : ''}
      <div class="sa-row" style="margin-top:8px">
        <button class="sa-btn sa-btn-ghost" id="saLogout" type="button">${icon('logout')}Abmelden</button>
        <button class="sa-btn sa-btn-danger" id="saDelete" type="button">${icon('trash')}Account löschen</button>
      </div>`;

    const again = () => renderPane('konto', root);
    const on = (id, ev, fn) => { const el = body.querySelector('#' + id); if (el) el.addEventListener(ev, fn); };
    on('saLogout', 'click', () => { A().logout(); S.editCode = false; again(); });
    on('saEditCode', 'click', () => { S.editCode = true; again(); });
    on('saCodeCancel', 'click', () => { S.editCode = false; again(); });
    on('saOpenDev', 'click', openDevPanel);
    on('saCodeRandBtn', 'click', () => {
      const chars = 'ABCDEFGHIJKLMNPQRSTUVWXYZ23456789';
      let r = ''; for (let i = 0; i < 4; i++) r += chars[Math.floor(Math.random() * chars.length)];
      body.querySelector('#saNewCode').value = r;
    });
    on('saCodeBtn', 'click', async () => {
      const v = body.querySelector('#saNewCode').value.trim();
      const m = body.querySelector('#saCodeMsg'), err = body.querySelector('#saCodeErr');
      const fail = t => { m.className = 'sa-msg err is-on'; m.innerHTML = icon('warning') + '<span></span>'; m.querySelector('span').textContent = t; err.textContent = t; };
      if (!A().isValidCode(A().normalizeCode(v))) { fail('Der Code muss aus 4 Zeichen bestehen (A–Z oder 0–9).'); return; }
      if (!confirm('Neuen Code "' + A().normalizeCode(v) + '" speichern? Der alte Code wird ungültig.')) return;
      try {
        const newCode = await A().changeCode(v);
        S.editCode = false;
        mount();
        renderNewCode(newCode, 'Code geändert', false);
        show();
      } catch (e) { fail(friendlyError(e)); }
    });
    on('saDelete', 'click', async () => {
      if (!confirm('Account WIRKLICH löschen? Alle Daten (Guthaben, Highscores, Verlauf) gehen verloren.')) return;
      try { await A().deleteAccount(); again(); }
      catch (e) { alert('Fehler: ' + friendlyError(e)); }
    });
  }

  let drawToolLoading = null;
  function loadDrawTool() {
    if (window.SpioniroAvatarDraw) return Promise.resolve();
    if (!drawToolLoading) drawToolLoading = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = '/avatar-draw.js?v=3';
      sc.onload = () => window.SpioniroAvatarDraw ? resolve() : reject(new Error('Zeichenwerkzeug nicht verfügbar.'));
      sc.onerror = () => { drawToolLoading = null; reject(new Error('Zeichenwerkzeug konnte nicht geladen werden.')); };
      document.head.appendChild(sc);
    });
    return drawToolLoading;
  }

  async function hardRefresh(ev) {
    const btn = ev && ev.currentTarget;
    if (btn) { btn.disabled = true; btn.textContent = 'Lade neu…'; }
    try { if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } } catch (_) {}
    try { if (window.caches && caches.keys) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); } } catch (_) {}
    const url = new URL(location.href);
    url.searchParams.set('_t', String(Date.now()));
    location.replace(url.toString());
  }

  // ── Tab "Extras" ─────────────────────────────────────────────────────
  function renderExtrasTab(body) {
    body.innerHTML = `
      <div class="sa-section">
        <h4>${icon('key')}Secret-Code</h4>
        <input class="sa-input sa-secret-input" id="saSecretCode" maxlength="39" autocomplete="off" spellcheck="false" placeholder="CODE EINGEBEN">
        <button class="sa-btn sa-btn-gold" id="saRedeemSecret" type="button">Einlösen</button>
        <div class="sa-error" id="saSecretError"></div>
        <div class="sa-success" id="saSecretSuccess"></div>
        <div id="saSecretRewards"></div>
      </div>`;
    renderSecretRewards(body);
    const on = (id, ev, fn) => { const el = body.querySelector('#' + id); if (el) el.addEventListener(ev, fn); };
    const redeemSecret = async () => {
      const input = body.querySelector('#saSecretCode');
      const button = body.querySelector('#saRedeemSecret');
      const error = body.querySelector('#saSecretError');
      const success = body.querySelector('#saSecretSuccess');
      error.textContent = ''; success.textContent = '';
      button.disabled = true; button.textContent = 'Prüfe…';
      try {
        const result = await A().redeemSecretCode(input.value);
        input.value = '';
        success.textContent = `✓ ${result.label || 'Extra freigeschaltet'}`;
        if (window.SpioniroUI) window.SpioniroUI.sfx('win');
        await renderSecretRewards(body);
      } catch (e) {
        error.textContent = e.message || String(e);
      } finally {
        button.disabled = false; button.textContent = 'Einlösen';
      }
    };
    on('saRedeemSecret', 'click', redeemSecret);
    on('saSecretCode', 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); redeemSecret(); } });
  }

  async function renderSecretRewards(scope) {
    const host = scope && scope.querySelector('#saSecretRewards');
    if (!host) return;
    try {
      const rewards = await A().getSecretRewards();
      if (!host.isConnected || S.pane !== 'extras') return;
      if (!rewards.length) { host.replaceChildren(); host.hidden = true; return; }
      host.hidden = false;
      const backgroundApi = window.SpioniroSecretBackground;
      const activeKey = backgroundApi?.getActive?.() || '';
      host.innerHTML = `<div class="sa-reward-list">${rewards.map(item => {
        const reward = item.reward || {};
        const meta = [reward.game && reward.game !== 'global' ? reward.game : '', reward.kind || 'extra'].filter(Boolean).join(' · ');
        const isBackground = reward.has_asset && ['background', 'image_background', 'image_skin'].includes(reward.kind);
        const active = activeKey === item.entitlement_key;
        const action = isBackground
          ? `<button class="sa-reward-action" type="button" data-secret-background="${escapeHtml(item.entitlement_key)}" aria-pressed="${active}">${active ? 'Entfernen' : 'Aktivieren'}</button>`
          : '';
        return `<div class="sa-reward-item">${icon('sparkle')}<strong>${escapeHtml(item.label || reward.label || item.entitlement_key)}</strong><span>${escapeHtml(meta)}</span>${action}</div>`;
      }).join('')}</div>`;
      host.querySelectorAll('[data-secret-background]').forEach(button => button.addEventListener('click', async () => {
        if (!backgroundApi) return;
        const isActive = button.getAttribute('aria-pressed') === 'true';
        button.disabled = true;
        try {
          if (isActive) backgroundApi.disable();
          else await backgroundApi.setActive(button.dataset.secretBackground);
          await renderSecretRewards(scope);
        } catch (e) {
          host.insertAdjacentHTML('afterbegin', `<div class="sa-error">${escapeHtml(e.message || String(e))}</div>`);
          button.disabled = false;
        }
      }));
    } catch (e) {
      host.hidden = false;
      host.innerHTML = `<div class="sa-error">${escapeHtml(e.message || String(e))}</div>`;
    }
  }

  // Login-Wechsel (anderes Gerät, Ablauf, Abmelden) → sichtbaren Tab aktualisieren.
  function bindAccountChanges(attempt) {
    const acc = A();
    if (!acc || typeof acc.onChange !== 'function') {
      if ((attempt || 0) < 100) setTimeout(() => bindAccountChanges((attempt || 0) + 1), 100);
      return;
    }
    acc.onChange(() => {
      if (S.saving) return;
      const logged = !!acc.isLoggedIn();
      const user = logged ? acc.getUsername() : null;
      const root = settingsRoot();
      if (root) syncHead(root);
      if (logged !== S.logged || user !== S.user) rerenderSettings(false);
    });
  }
  bindAccountChanges(0);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && gameModal && gameModal.classList.contains('is-open') && !(overlay && overlay.classList.contains('visible'))) closeSettings();
  });
  // ── Dev-Panel (Re-Auth + Account-Liste + Rollen + Realtime-Flag) ────────
  let _devAuthCode = null;   // gemerkt für die laufende Dev-Session
  const devRoleName = role => ({ dev: 'Admin / Dev', support: 'Verifiziert', verified: 'Beta-Tester' }[role] || 'Spieler');
  const devDate = value => value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value)) : 'Noch nicht erfasst';
  const devPresence = p => p.locked ? 'Gesperrt' : p.is_online
    ? ({ IN_GAME: 'Im Spiel', IN_LOBBY: 'In Lobby', AWAY: 'Abwesend' }[p.presence_status] || 'Online') : 'Offline';
  const devFacts = pairs => `<div class="dev-facts">${pairs.map(([k,v]) => `<div class="dev-fact"><small>${escapeHtml(k)}</small><b>${escapeHtml(v)}</b></div>`).join('')}</div>`;
  // Aktivität wie bei GitHub (admin/activity.js, Daten: account_admin_activity) – wird nach dem Öffnen nachgeladen
  function loadActivityModule() {
    if (window.SpioniroAdminActivity) return Promise.resolve(window.SpioniroAdminActivity);
    if (!loadActivityModule.p) loadActivityModule.p = new Promise(resolve => {
      const s = document.createElement('script'); s.src = '/admin/activity.js?v=1';
      s.onload = () => resolve(window.SpioniroAdminActivity || null); s.onerror = () => { loadActivityModule.p = null; resolve(null); };
      document.head.appendChild(s);
    });
    return loadActivityModule.p;
  }
  async function fillDevActivity(host, username) {
    if (!host) return;
    try {
      const [M, a] = await Promise.all([loadActivityModule(), A().adminActivity(username || null, _devAuthCode)]);
      if (!host.isConnected) return;
      if (!M || !a) { host.innerHTML = '<p class="sa-info">Aktivität gerade nicht verfügbar.</p>'; return; }
      host.innerHTML = `<div class="sa-label">${username ? 'Online in den letzten 12 Monaten' : 'Aktivität aller Spieler'}</div>${M.daysHtml(a.days, { players: !username })}
        <div class="sa-label" style="margin-top:12px">${username ? 'Wann ist die Person online?' : 'Wann ist am meisten los?'}</div>${M.heatHtml(a.heat, a.heat_weeks, { average: !username })}`;
      if (!username && a.open_lobbies) {
        const n = Object.values(a.open_lobbies).reduce((x, y) => x + Number(y || 0), 0);
        devOpenLobbies = String(n); const el = document.getElementById('devStatLobbies'); if (el) el.textContent = devOpenLobbies;
      }
    } catch (e) {
      if (host.isConnected) host.innerHTML = `<p class="sa-info">Aktivität erst nach dem Server-Update verfügbar.</p>`;
    }
  }
  let devOpenLobbies = '…';
  function devActivityHtml(p) {
    return `<div class="dev-activity-grid" data-dev-activity="${escapeHtml(p.username)}"><p class="sa-info">Aktivität wird geladen …</p></div>
      <details><summary>Letzte Sitzungen</summary><ul class="dev-activity">${(p.activity || []).map(h => `<li><b>${escapeHtml(devDate(h.started_at))}</b><br>bis ${escapeHtml(devDate(h.last_seen_at))}${h.last_game_id ? `<br>Zuletzt: ${escapeHtml(h.last_game_id)}` : ''}</li>`).join('') || '<li>Noch keine Aktivitätsphase erfasst.</li>'}</ul>
      <details><summary>Letzte Admin-Änderungen</summary><ul class="dev-activity">${(p.audit || []).map(h => `<li>${escapeHtml(devDate(h.created_at))} · @${escapeHtml(h.admin_username)}<br>${escapeHtml(h.action)}</li>`).join('') || '<li>Keine Änderungen erfasst.</li>'}</ul></details>`;
  }
  function openDevPanel() {
    if (A()?.getSnapshot?.()?.role !== 'dev') return;
    mount();
    renderDevPanel(false);
    show();
  }
  function renderDevPanel(unlocked) {
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-pro', 'sa-box-social');
    box.classList.add('sa-box-dev');
    if (!unlocked || !_devAuthCode) {
      // Re-Auth-Gate
      box.innerHTML = `
        <div class="sa-h">${icon('wrench')}<span>Dev-Tools</span></div>
        <p class="sa-info" style="margin-bottom:14px;">Bitte gib zur Sicherheit deinen Account-Code nochmal ein, um die Dev-Tools freizuschalten.</p>
        <div class="sa-field">
          <div class="sa-label">Dein Code</div>
          <input class="sa-input code" id="devReauthCode" maxlength="4" autocomplete="off" placeholder="••••">
          <div class="sa-error" id="devReauthErr"></div>
        </div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="devReauthBtn">Freischalten</button>
          <button class="sa-btn sa-btn-ghost" id="devReauthCancel">Abbrechen</button>
        </div>
      `;
      const input = box.querySelector('#devReauthCode');
      input.focus();
      const submit = async () => {
        const code = (input.value || '').trim();
        const err = box.querySelector('#devReauthErr'); err.textContent = '';
        const btn = box.querySelector('#devReauthBtn');
        if (!A().isValidCode(A().normalizeCode(code))) { err.textContent = 'Code: 4 Zeichen (A-Z / 0-9)'; return; }
        btn.disabled = true; btn.textContent = 'Prüfe…';
        const result = await A().verifyOwnCode(A().normalizeCode(code));
        btn.disabled = false; btn.textContent = 'Freischalten';
        if (!result || !result.ok) {
          err.textContent = (result && result.error) ? result.error : 'Code falsch oder keine Dev-Rolle.';
          return;
        }
        _devAuthCode = A().normalizeCode(code);
        renderDevPanel(true);
      };
      box.querySelector('#devReauthBtn').addEventListener('click', submit);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
      box.querySelector('#devReauthCancel').addEventListener('click', () => { _devAuthCode = null; closeAuth(); });
      return;
    }

    // Freigeschaltetes Dev-Panel
    box.innerHTML = `
      <div class="sa-h">${icon('wrench')}<span>Admin-Schnellansicht</span></div>

      <div class="dev-stats" id="devStats" aria-live="polite"></div>
      <div class="dev-activity-grid" id="devActivityAll"><p class="sa-info">Aktivität wird geladen …</p></div>
      <a class="sa-btn sa-btn-ghost" href="/admin/" style="margin-bottom:14px">Vollständige Admin-Konsole öffnen</a>

      <div class="sa-field">
        <div class="sa-label">Realtime-Status</div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;background:var(--surface2);border-radius:10px;border:1px solid var(--border);">
          <div>
            <div style="font-size:13px;font-weight:700;" id="devRtState">prüfe…</div>
            <div class="sa-info" style="margin-top:2px;">Reiner Indikator – Spiele laufen unabhängig davon normal weiter.</div>
          </div>
          <button class="sa-btn sa-btn-gold" id="devRtToggle" style="flex:0 0 auto;padding:8px 14px;">Umschalten</button>
        </div>
        <div class="sa-error" id="devRtErr"></div>
      </div>

      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Accounts</div>
        <input class="sa-input" id="devAccSearch" placeholder="Suchen (Name oder @user)…" style="margin-bottom:6px;font-size:14px;">
        <div class="sa-row" style="margin:8px 0"><select class="sa-input" id="devAccFilter" aria-label="Accounts filtern"><option value="all">Alle Accounts</option><option value="online">Online</option><option value="offline">Offline</option><option value="locked">Gesperrt</option><option value="verified">Beta-Tester</option><option value="support">Verifiziert</option><option value="dev">Admins</option></select><button class="sa-btn sa-btn-ghost" id="devAccRefresh" type="button">Aktualisieren</button></div>
        <div style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:4px;" id="devAccList">
          <div class="sa-info" style="padding:8px;">Lade Accounts…</div>
        </div>
        <div class="sa-info" id="devAccUpdated" style="margin-top:4px;">Account öffnen für Aktivitätsphasen, Berechtigungen und Verwaltung. Uhrzeiten: Berlin.</div>
        <div class="sa-error" id="devAccErr"></div>
      </div>

      <div class="sa-row" style="margin-top:18px;">
        <button class="sa-btn sa-btn-ghost" id="devClose">Schließen</button>
      </div>
    `;

    // Realtime-Flag rendern (nur Anzeige + manueller Schalter, KEIN Fallback im Spiel)
    const renderRt = async () => {
      const stateEl = box.querySelector('#devRtState');
      try {
        const on = await A().getRealtimeOverloaded(true);
        stateEl.innerHTML = on
          ? '<span style="color:#ff5c7d;">⚠ Überlastet (an)</span>'
          : '<span style="color:#5cf490;">✓ Normal (aus)</span>';
        stateEl.dataset.on = on ? '1' : '0';
      } catch (_) { stateEl.textContent = 'Fehler'; }
    };
    renderRt();
    box.querySelector('#devRtToggle').addEventListener('click', async () => {
      const btn = box.querySelector('#devRtToggle');
      const err = box.querySelector('#devRtErr'); err.textContent = '';
      const stateEl = box.querySelector('#devRtState');
      const isOn = stateEl.dataset.on === '1';
      btn.disabled = true; btn.textContent = 'Schalte…';
      try { await A().adminSetRealtimeOverloaded(!isOn, _devAuthCode); await renderRt(); }
      catch (e) { err.textContent = e.message || String(e); }
      finally { btn.disabled = false; btn.textContent = 'Umschalten'; }
    });

    // Account-Liste rendern. Klick auf eine Zeile öffnet das Profil-Detail.
    const listEl = box.querySelector('#devAccList');
    const errAcc = box.querySelector('#devAccErr');
    let accountRows = [];
    const paintAccounts = () => {
        const q = (box.querySelector('#devAccSearch')?.value || '').toLowerCase().trim();
        const filter = box.querySelector('#devAccFilter').value;
        const filtered = accountRows.filter(r => (!q || `${r.username} ${r.display_name}`.toLowerCase().includes(q)) &&
          (filter === 'all' || (filter === 'online' ? r.is_online : filter === 'offline' ? !r.is_online : filter === 'locked' ? r.locked : r.role === filter)));
        listEl.innerHTML = filtered.map(r => {
          const isOnline = !!r.is_online;
          const role = r.role || '';
          const identity = (A() && A().identityHtml) ? A().identityHtml(r, { avatar: true, showUsername: true, link: false }) : (escapeHtml(r.display_name) + ' <span style="color:var(--muted);font-weight:500;font-size:12px;">@' + escapeHtml(r.username) + '</span>');
          return `<button type="button" class="dev-acc-row" data-open-user="${escapeHtml(r.username)}" style="display:flex;align-items:center;gap:8px;padding:12px 8px;border-bottom:1px solid var(--border);cursor:pointer;">
            <span style="width:8px;height:8px;border-radius:50%;background:${isOnline ? '#5cf490' : '#666'};flex-shrink:0;"></span>
            <div style="flex:1;min-width:0;">
              <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${identity}</div>
              <div class="sa-info" style="margin-top:0;">${escapeHtml(devRoleName(role))} · ${escapeHtml(devPresence(r))}${r.game_id ? ' · ' + escapeHtml(r.game_id) : ''}</div>
              <div class="sa-info" style="margin-top:2px;">Zuletzt aktiv: ${escapeHtml(devDate(r.last_seen_at))}</div>
            </div>
            <span style="color:var(--muted);font-size:18px;flex-shrink:0;">›</span>
          </button>`;
        }).join('') || '<div class="sa-info" style="padding:8px;">Keine Accounts.</div>';
        listEl.querySelectorAll('[data-open-user]').forEach(row => row.addEventListener('click', () => {
          renderDevProfile(row.dataset.openUser);
        }));
    };
    const renderAccounts = async () => {
      errAcc.textContent = '';
      const button = box.querySelector('#devAccRefresh'); button.disabled = true;
      try {
        const overview = await A().adminOverview(_devAuthCode);
        if (!box.querySelector('#devAccList')) return;
        accountRows = overview.accounts || [];
        box.querySelector('#devStats').innerHTML = [['Accounts',accountRows.length],['Online',accountRows.filter(r => r.is_online).length],['Offene Lobbys',devOpenLobbies,'devStatLobbies']].map(([label,n,id]) => `<div class="dev-stat"><b${id ? ` id="${id}"` : ''}>${n}</b><small>${label}</small></div>`).join('');
        box.querySelector('#devAccUpdated').textContent = 'Stand: ' + devDate(overview.generated_at) + ' · Uhrzeiten: Berlin';
        paintAccounts();
      } catch (e) {
        errAcc.textContent = e.message || String(e);
      } finally { button.disabled = false; }
    };
    box.querySelector('#devAccSearch')?.addEventListener('input', paintAccounts);
    box.querySelector('#devAccFilter').addEventListener('change', paintAccounts);
    box.querySelector('#devAccRefresh').addEventListener('click', renderAccounts);
    renderAccounts();
    fillDevActivity(box.querySelector('#devActivityAll'), null);

    box.querySelector('#devClose').addEventListener('click', () => { _devAuthCode = null; closeAuth(); });
  }

  // ── Dev-Profil-Detail: ein einzelnes Konto inspizieren & bearbeiten ─────────
  // Rollen (Dev/Support/Keine), Sperre, Code zurücksetzen, Casino-Balance,
  // Leaderboard-Sichtbarkeit, alle Highscores einzeln bearbeiten/löschen.
  async function renderDevProfile(username) {
    const box = overlay.querySelector('#saBox');
    box.innerHTML = `
      <div class="sa-h">${icon('wrench')}<span>Profil</span></div>
      <div class="sa-info" style="padding:8px 0;">Lade @${escapeHtml(username)} …</div>`;
    let p;
    try {
      p = await A().adminInspect(username, _devAuthCode);
    } catch (e) {
      box.innerHTML = `<div class="sa-h">${icon('wrench')}<span>Profil</span></div>
        <div class="sa-error">${escapeHtml(e.message || String(e))}</div>
        <div class="sa-row"><button class="sa-btn sa-btn-ghost" id="devBack">‹ Zurück</button></div>`;
      box.querySelector('#devBack').addEventListener('click', () => renderDevPanel(true));
      return;
    }
    if (!p) {
      box.innerHTML = `<div class="sa-h">${icon('wrench')}<span>Profil</span></div>
        <div class="sa-error">Account nicht gefunden.</div>
        <div class="sa-row"><button class="sa-btn sa-btn-ghost" id="devBack">‹ Zurück</button></div>`;
      box.querySelector('#devBack').addEventListener('click', () => renderDevPanel(true));
      return;
    }

    const role = p.role || '';
    const locked = !!p.locked;
    const identity = (A() && A().identityHtml) ? A().identityHtml(p, { avatar: true, link: false }) : escapeHtml(p.display_name);
    const badge = (A() && A().badgeHtml) ? A().badgeHtml(p) : '';
    const hs = (p.highscores && typeof p.highscores === 'object') ? p.highscores : {};
    const hsKeys = Object.keys(hs).sort();

    const roleBtn = (val, label, bg, col, br) =>
      `<button class="dev-role-btn" data-set-role="${val}" style="flex:1;background:${role === (val || '') ? bg : 'transparent'};border:1px solid ${br};color:${role === (val || '') ? col : 'var(--muted)'};font:inherit;font-size:12px;font-weight:700;padding:7px 6px;border-radius:8px;cursor:pointer;">${label}</button>`;

    const hsRows = hsKeys.length ? hsKeys.map(g => `
      <div style="display:flex;align-items:center;gap:6px;padding:6px 0;border-top:1px solid var(--border,rgba(255,255,255,.08));">
        <span style="flex:1;font-weight:700;font-size:13px;">${escapeHtml(g)}</span>
        <input class="sa-input dev-hs-input" data-hs-game="${escapeHtml(g)}" value="${Number(hs[g]) || 0}" inputmode="numeric"
          style="width:120px;padding:6px 8px;font-size:13px;text-align:right;">
        <button class="sa-btn-link dev-hs-save" data-hs-game="${escapeHtml(g)}" style="background:rgba(124,92,252,.12);border:1px solid rgba(124,92,252,.3);color:var(--accent,#7c5cfc);font:inherit;font-size:11px;font-weight:700;padding:5px 8px;border-radius:6px;cursor:pointer;">✓</button>
        <button class="sa-btn-link dev-hs-del" data-hs-game="${escapeHtml(g)}" title="Highscore löschen" style="background:transparent;border:1px solid rgba(255,92,125,.35);color:#ff5c7d;font:inherit;font-size:11px;font-weight:700;padding:5px 8px;border-radius:6px;cursor:pointer;">🗑</button>
      </div>`).join('') : '<div class="sa-info" style="padding:6px 0;">Keine Highscores.</div>';

    box.innerHTML = `
      <div class="sa-h">${icon('wrench')}<span>${identity}</span></div>
      <div class="sa-info" style="margin-top:-8px;margin-bottom:10px;">@${escapeHtml(p.username)} · ${escapeHtml(devPresence(p))} · Uhrzeiten: Berlin</div>
      ${devFacts([['Zuletzt aktiv',devDate(p.last_seen_at)],['Erstellt',devDate(p.created_at)],['Aktuelles Spiel',p.game_id || 'Kein aktives Spiel'],['Highscores',hsKeys.length],['Name geändert',devDate(p.last_name_change_at)],['Code geändert',devDate(p.last_code_change_at)],['Profilbild zeichnen',p.can_draw_avatar ? 'Erlaubt' : 'Gesperrt'],['Alpha-Spiele',p.can_access_alpha ? 'Erlaubt' : 'Gesperrt']])}
      ${devActivityHtml(p)}
      <div class="sa-error" id="devPErr"></div>
      <div class="sa-success" id="devPOk"></div>

      <div class="sa-field">
        <div class="sa-label">Rolle / Badge</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${roleBtn('dev', 'Dev', 'rgba(196,126,255,.18)', '#c47eff', 'rgba(196,126,255,.4)')}
          ${roleBtn('support', 'Verifiziert', 'rgba(0,149,246,.18)', '#0095f6', 'rgba(0,149,246,.45)')}
          ${roleBtn('verified', 'Beta-Tester', 'rgba(61,192,136,.18)', '#3dc088', 'rgba(61,192,136,.4)')}
          ${roleBtn('', 'Keine', 'var(--surface2)', 'var(--ink)', 'var(--border)')}
        </div>
        <div class="sa-info">Beta-Tester: Beta-Spiele, Schach-Analyse und eigene Profilbilder – ohne sichtbares Abzeichen (nur man selbst sieht es). Verifiziert: zusätzlich blauer Haken neben dem Namen und Alpha-Spiele. Admin / Dev: zusätzlich Verwaltung. Nur Admins vergeben Rollen.</div>
      </div>

      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Zugang</div>
        <div style="display:flex;gap:6px;">
          <button class="sa-btn ${locked ? 'sa-btn-gold' : 'sa-btn-danger'}" id="devLock" style="flex:1;">${locked ? '🔓 Entsperren' : '🔒 Sperren'}</button>
          <button class="sa-btn sa-btn-ghost" id="devResetCode" style="flex:1;">Code setzen</button>
        </div>
        <div class="sa-info">${locked ? '⛔ Account ist gesperrt – kein Login & kein Speichern möglich.' : 'Account aktiv.'}</div>
      </div>

      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Casino-Balance</div>
        <div style="display:flex;gap:6px;align-items:center;">
          <input class="sa-input" id="devBalEur" inputmode="numeric" value="${Math.floor((Number(p.balance_cents)||0)/100)}" style="flex:1;">
          <span class="sa-info" style="margin:0;">€</span>
          <button class="sa-btn-link" id="devBalSave" style="background:rgba(124,92,252,.12);border:1px solid rgba(124,92,252,.3);color:var(--accent,#7c5cfc);font:inherit;font-size:12px;font-weight:700;padding:8px 12px;border-radius:8px;cursor:pointer;">Setzen</button>
        </div>
      </div>

      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Casino-Leaderboard ${p.casino_listed ? '· <span style="color:#5cf490;">öffentlich gelistet</span>' : '· <span style="color:var(--muted);">nicht gelistet</span>'}</div>
        <div style="display:flex;gap:6px;">
          <button class="sa-btn sa-btn-ghost" id="devCasPub" style="flex:1;">Öffentlich</button>
          <button class="sa-btn sa-btn-ghost" id="devCasPriv" style="flex:1;">Privat</button>
        </div>
        <div class="sa-info">„Öffentlich" listet die aktuelle Balance, „Privat" entfernt den Eintrag aus dem Board.</div>
      </div>

      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Highscores</div>
        <div style="border:1px solid var(--border);border-radius:10px;padding:4px 10px;">${hsRows}</div>
      </div>

      <div class="sa-row" style="margin-top:18px;">
        <button class="sa-btn sa-btn-ghost" id="devBack">‹ Zurück</button>
      </div>`;

    fillDevActivity(box.querySelector('[data-dev-activity]'), p.username);
    const errEl = box.querySelector('#devPErr');
    const okEl = box.querySelector('#devPOk');
    const flash = (msg, ok) => {
      if (ok) { okEl.textContent = msg; errEl.textContent = ''; }
      else { errEl.textContent = msg; okEl.textContent = ''; }
      setTimeout(() => { okEl.textContent = ''; }, 2500);
    };
    const reload = () => renderDevProfile(username);

    box.querySelector('#devBack').addEventListener('click', () => renderDevPanel(true));

    // Rolle setzen
    box.querySelectorAll('[data-set-role]').forEach(b => b.addEventListener('click', async () => {
      const r = b.dataset.setRole || null;
      if (r === (role || '')) return;
      if (!confirm('Rolle für @' + username + ' auf „' + (r || 'keine') + '" setzen?')) return;
      try { await A().adminSetRole(username, r, _devAuthCode); reload(); }
      catch (e) { flash(e.message || String(e)); }
    }));

    // Sperren / Entsperren
    box.querySelector('#devLock').addEventListener('click', async () => {
      const next = !locked;
      if (!confirm(next ? 'Account @' + username + ' sperren? Login & Speichern werden blockiert.'
                        : 'Account @' + username + ' entsperren?')) return;
      try { await A().adminSetLock(username, next, _devAuthCode); reload(); }
      catch (e) { flash(e.message || String(e)); }
    });

    // Code setzen
    box.querySelector('#devResetCode').addEventListener('click', async () => {
      const nc = prompt('Neuen Code für @' + username + ' setzen (4 Zeichen, A-Z / 0-9):', '');
      if (nc == null) return;
      const code = A().normalizeCode(nc);
      if (!A().isValidCode(code)) { flash('Code: 4 Zeichen (A-Z / 0-9)'); return; }
      try { await A().adminSetCode(username, code, _devAuthCode); flash('Code gesetzt: ' + code, true); }
      catch (e) { flash(e.message || String(e)); }
    });

    // Balance setzen
    box.querySelector('#devBalSave').addEventListener('click', async () => {
      const eur = parseInt((box.querySelector('#devBalEur').value || '').replace(/\D/g, ''), 10);
      if (!Number.isFinite(eur) || eur < 0) { flash('Ungültiger Betrag'); return; }
      try { await A().adminSetBalance(username, eur * 100, _devAuthCode); flash('Balance gesetzt', true); }
      catch (e) { flash(e.message || String(e)); }
    });

    // Casino Leaderboard public/private
    box.querySelector('#devCasPub').addEventListener('click', async () => {
      try { await A().adminSetCasino(username, 'public', _devAuthCode); reload(); }
      catch (e) { flash(e.message || String(e)); }
    });
    box.querySelector('#devCasPriv').addEventListener('click', async () => {
      try { await A().adminSetCasino(username, 'private', _devAuthCode); reload(); }
      catch (e) { flash(e.message || String(e)); }
    });

    // Highscores: speichern / löschen
    box.querySelectorAll('.dev-hs-save').forEach(b => b.addEventListener('click', async () => {
      const g = b.dataset.hsGame;
      const inp = box.querySelector('.dev-hs-input[data-hs-game="' + (window.CSS && CSS.escape ? CSS.escape(g) : g) + '"]');
      const val = parseInt((inp.value || '').replace(/\D/g, ''), 10);
      if (!Number.isFinite(val) || val < 0) { flash('Ungültiger Wert'); return; }
      try { await A().adminSetHighscore(username, g, val, _devAuthCode); flash(g + ' gesetzt', true); }
      catch (e) { flash(e.message || String(e)); }
    }));
    box.querySelectorAll('.dev-hs-del').forEach(b => b.addEventListener('click', async () => {
      const g = b.dataset.hsGame;
      if (!confirm('Highscore „' + g + '" für @' + username + ' löschen?')) return;
      try { await A().adminSetHighscore(username, g, null, _devAuthCode); reload(); }
      catch (e) { flash(e.message || String(e)); }
    }));
  }

  function fmtMoney(cents) {
    cents = Math.floor(cents || 0);
    const eu = Math.floor(Math.abs(cents) / 100);
    return (cents < 0 ? '-' : '') + eu.toLocaleString('de-DE') + ' €';
  }
  function escapeHtml(s) {
    return String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function ensureSocialAssets() {
    if (!document.querySelector('link[href^="/social.css"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/social.css?v=15';
      document.head.appendChild(link);
    }
    if (!window.SpioniroSocial && !document.querySelector('script[src^="/social.js"]')) {
      const script = document.createElement('script');
      script.src = '/social.js?v=25';
      document.body.appendChild(script);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureSocialAssets, { once: true });
  } else {
    setTimeout(ensureSocialAssets, 0);
  }
  // Nur auf der Startseite (und in Spielen, die progress.js selbst einbinden): Stand laden → Hinweis auf Neues, Rahmen im Profilkopf
  setTimeout(() => {
    const acc = A();
    if (!hub() || !acc || !acc.isLoggedIn || !acc.isLoggedIn()) return;
    loadProgress().then(P => { if (P) P.me().then(() => syncHeadFrame(settingsRoot())).catch(() => {}); });
  }, 1500);

  return { open, openLogin, openRegister, openSettings, openSocial, openSecret, openTab, requireAccount, openDev: openDevPanel, close, closeSettings, canLeave, syncHead, loadProgress };
})();
