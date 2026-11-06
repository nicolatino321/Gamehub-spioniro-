/**
 * account-ui.js – Globales Account-Overlay (Login/Register/Settings).
 *
 * Aufruf: SpioniroAccountUI.open()           – öffnet den State je nach Login
 *         SpioniroAccountUI.openLogin()      – direkt Login-Form
 *         SpioniroAccountUI.openSettings()   – direkt Settings-Form
 *
 * Erstellt das Overlay einmalig per Lazy-Init beim ersten open().
 * Benutzt die Themes-Variablen aus dem Hub, kein eigenes Layout-CSS.
 *
 * Hängt vom globalen SpioniroAccount + den Theme-Variablen ab.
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
      .sa-overlay{--k:var(--c-ink,#150f2b);position:fixed;inset:0;z-index:9000;display:none;overflow-y:auto;overscroll-behavior:contain;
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
      .sa-box.sa-box-pro{max-width:580px;padding:0;overflow:hidden}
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
      .sa-btn-danger{background:var(--c-red,#ff4d5e);color:#fff}
      .sa-btn-link{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 12px;border:2.5px solid var(--k);border-radius:999px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 14px var(--c-font-display,'Fredoka',sans-serif);cursor:pointer;text-decoration:none;box-shadow:0 2px 0 var(--k)}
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
      .sa-meta-row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:52px;padding:8px 14px;margin-bottom:8px;border:2.5px solid var(--k);border-radius:16px;background:var(--c-surface-2,#4c3c8a);font-size:15px;box-shadow:0 2px 0 var(--k)}
      .sa-meta-row .k{color:var(--c-muted,#c8bdec);font-weight:800}
      .sa-meta-row .v{font:700 16px var(--c-font-display,'Fredoka',sans-serif);display:inline-flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere;text-align:right}
      /* Kopf der Profilansicht */
      .sa-pro-head{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:22px 20px 16px;text-align:center;
        background:linear-gradient(160deg,color-mix(in srgb,var(--c-accent,#ff5fa2) 55%,var(--c-surface,#3d2f73)),var(--c-surface,#3d2f73) 85%);border-bottom:3px solid var(--k)}
      .sa-pro-ava{width:92px;height:92px;border:4px solid var(--k);border-radius:50%;background:var(--c-paper,#fff7ea);box-shadow:0 5px 0 var(--k);overflow:hidden}
      .sa-pro-ava .c-av{width:100%;height:100%;display:block;vertical-align:0}
      .sa-pro-name{font:700 26px/1.1 var(--c-font-display,'Fredoka',sans-serif);overflow-wrap:anywhere;margin-top:6px}
      .sa-pro-user{display:inline-flex;align-items:center;gap:6px;color:var(--c-muted,#c8bdec);font-weight:800;font-size:14px}
      .sa-x{position:absolute;top:12px;right:12px;display:grid;place-items:center;width:44px;height:44px;border:3px solid var(--k);border-radius:14px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);cursor:pointer;box-shadow:0 3px 0 var(--k)}
      .sa-x .ic{width:22px;height:22px}
      .sa-x:active{transform:translateY(2px);box-shadow:0 1px 0 var(--k)}
      .sa-pro-tabs{padding:14px 18px 0}
      .sa-pro-tabs .sa-tabs{margin:0}
      .sa-pro-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:16px 18px 18px;-webkit-overflow-scrolling:touch}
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
        .sa-box.sa-box-pro{padding:0}
        .sa-pro-body{padding:14px 14px 16px}.sa-savebar{margin:4px -14px -16px;padding-inline:14px;bottom:-16px}
        .sa-pro-tabs{padding:12px 14px 0}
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
    const tryClose = () => {
      if (renderSettings._dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
      renderSettings._dirty = false; close();
    };
    overlay.addEventListener('click', e => { if (e.target === overlay) tryClose(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('visible')) tryClose(); });
    mounted = true;
  }

  function open() {
    mount();
    closeSocialPanel();
    if (A() && A().isLoggedIn()) renderSettings();
    else renderAuth('login');
    show();
  }
  function openLogin()    { mount(); closeSocialPanel(); renderAuth('login');    show(); }
  function openRegister() { mount(); closeSocialPanel(); renderAuth('register'); show(); }
  function openSettings() { mount(); closeSocialPanel(); renderSettings();       show(); }

  function closeSocialPanel() {
    if (window.SpioniroSocial && typeof window.SpioniroSocial.close === 'function') {
      window.SpioniroSocial.close(true);
    }
  }

  function show() {
    overlay.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('visible')));
  }
  function close() {
    overlay.classList.remove('visible');
    setTimeout(() => { if (!overlay.classList.contains('visible')) overlay.classList.remove('show'); }, 280);
  }

  // ── Auth-Screen: Login + Register als Tabs ──────────────────────────
  function renderAuth(initialTab) {
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-social', 'sa-box-pro');
    box.innerHTML = `
      <div class="sa-h">${icon('user')}<span>Konto</span></div>
      <div class="sa-tabs">
        <button class="sa-tab ${initialTab==='login'?'on':''}" data-tab="login">Anmelden</button>
        <button class="sa-tab ${initialTab==='register'?'on':''}" data-tab="register">Registrieren</button>
      </div>
      <div id="saAuthBody"></div>
      <div class="sa-row" style="margin-top:18px;">
        <button class="sa-btn sa-btn-ghost" id="saClose">Später</button>
      </div>
    `;
    const tabs = box.querySelectorAll('[data-tab]');
    tabs.forEach(t => t.addEventListener('click', () => {
      tabs.forEach(x => x.classList.toggle('on', x === t));
      renderAuthBody(t.dataset.tab);
    }));
    box.querySelector('#saClose').addEventListener('click', close);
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
        <div class="sa-error" id="saLogErr"></div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saLogBtn">Anmelden</button>
        </div>
        <div class="sa-info">Probleme beim Login? Melde dich beim Admin.</div>
      `;
      const lastUser = (A() && A().getUsername()) || '';
      body.querySelector('#saLogUser').value = lastUser;
      body.querySelector('#saLogBtn').addEventListener('click', async () => {
        const u = body.querySelector('#saLogUser').value;
        const c = body.querySelector('#saLogCode').value;
        const err = body.querySelector('#saLogErr');
        err.textContent = '';
        const btn = body.querySelector('#saLogBtn');
        btn.disabled = true; btn.textContent = 'Anmelden…';
        try {
          await A().login(u, c);
          close();
        } catch (e) {
          err.textContent = (e.message || String(e));
        } finally {
          btn.disabled = false; btn.textContent = 'Anmelden';
        }
      });
    } else {
      body.innerHTML = `
        <div class="sa-field">
          <div class="sa-label">Benutzername</div>
          <input class="sa-input" id="saRegUser" autocomplete="off" maxlength="16" placeholder="z. B. henry">
        </div>
        <div class="sa-field">
          <div class="sa-label">Anzeigename</div>
          <input class="sa-input" id="saRegDisplay" autocomplete="off" maxlength="20" placeholder="Henry">
        </div>
        <div class="sa-field">
          <div class="sa-label">Code (4 Zeichen)</div>
          <input class="sa-input code" id="saRegCode" autocomplete="off" maxlength="4" inputmode="text" placeholder="····">
          <div class="sa-info">Merke dir diesen Code — du brauchst ihn zum Anmelden.</div>
        </div>
        <div class="sa-error" id="saRegErr"></div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saRegBtn">Registrieren</button>
        </div>
      `;
      body.querySelector('#saRegBtn').addEventListener('click', async () => {
        const u = body.querySelector('#saRegUser').value.trim().toLowerCase();
        const d = body.querySelector('#saRegDisplay').value.trim();
        const k = body.querySelector('#saRegCode').value.trim();
        const err = body.querySelector('#saRegErr');
        err.textContent = '';
        if (!A().isValidCode(A().normalizeCode(k))) {
          err.textContent = 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)';
          return;
        }
        const btn = body.querySelector('#saRegBtn');
        btn.disabled = true; btn.textContent = 'Erstelle…';
        try {
          const code = await A().register(u, d, k);
          renderNewCode(code, 'Account erstellt!');
        } catch (e) {
          err.textContent = (e.message || String(e));
          btn.disabled = false; btn.textContent = 'Account erstellen';
        }
      });
    }
  }

  function renderNewCode(code, headline) {
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-pro', 'sa-box-social');
    box.innerHTML = `
      <div class="sa-h">${icon('party')}<span>${headline}</span></div>
      <p class="sa-info" style="margin-bottom:8px;">Dein Code — notiere ihn, du brauchst ihn zum Anmelden.</p>
      <div class="sa-code-display"><div class="v">${escapeHtml(code)}</div></div>
      <div class="sa-row">
        <button class="sa-btn sa-btn-gold" id="saCloseOk">Los geht's</button>
      </div>
    `;
    box.querySelector('#saCloseOk').addEventListener('click', close);
  }

  // ── Profil & Einstellungen (eingeloggt) ─────────────────────────────
  // Tabs: "sozial" = Profil (Avatar, Name, Status, Bio, Privatsphäre),
  //       "konto"  = Zugangsdaten/Konto, "mehr" = Extras (Secret-Codes, App).
  const icon = (n, c) => (window.SpioniroIcons ? window.SpioniroIcons.svg(n, c) : '');
  const avatarSvg = v => (window.SpioniroAvatars ? window.SpioniroAvatars.svg(v) : escapeHtml(v || ''));
  const fmtDateDe = d => d ? d.toLocaleDateString('de-DE') : '—';
  const WEEK = 7 * 24 * 3600 * 1000;

  function friendlyError(e) {
    const msg = String((e && e.message) || e || '');
    if (/avatar not found/i.test(msg)) return 'Dieser Avatar ist auf dem Server nicht verfügbar. Bitte wähle einen anderen.';
    if (/custom avatars disabled/i.test(msg)) return 'Eigene Profilbilder sind nicht erlaubt – bitte wähle einen Avatar aus der Liste.';
    if (/failed to fetch|network|load failed|timeout/i.test(msg)) return 'Keine Verbindung zum Server. Bitte prüfe dein Internet und versuche es erneut.';
    return msg || 'Unbekannter Fehler.';
  }

  function renderSettings() {
    const snap = A() && A().getSnapshot();
    const user = (A() && A().getUsername()) || '?';
    const display = (snap && snap.display_name) || user;
    const avatar = (A() && A().getAvatar && A().getAvatar()) || (snap && snap.avatar) || '';
    const badge = (A() && A().badgeHtml) ? A().badgeHtml(snap) : '';
    const tab = ['konto', 'sozial', 'mehr'].includes(renderSettings._tab) ? renderSettings._tab : 'sozial';

    const box = overlay.querySelector('#saBox');
    box.classList.add('sa-box-pro');
    box.classList.remove('sa-box-social');
    box.innerHTML = `
      <div class="sa-pro-head">
        <button class="sa-x" id="saClose" type="button" aria-label="Schließen">${icon('close')}</button>
        <div class="sa-pro-ava" id="saHeadAva">${avatarSvg(avatar)}</div>
        <div class="sa-pro-name" id="saHeadName">${escapeHtml(display)}</div>
        <div class="sa-pro-user">@${escapeHtml(user)} ${badge}</div>
      </div>
      <div class="sa-pro-tabs">
        <div class="sa-tabs" role="tablist">
          <button class="sa-tab ${tab === 'sozial' ? 'on' : ''}" data-tab="sozial" role="tab" aria-selected="${tab === 'sozial'}">${icon('user')}Profil</button>
          <button class="sa-tab ${tab === 'konto' ? 'on' : ''}" data-tab="konto" role="tab" aria-selected="${tab === 'konto'}">${icon('lock')}Konto</button>
          <button class="sa-tab ${tab === 'mehr' ? 'on' : ''}" data-tab="mehr" role="tab" aria-selected="${tab === 'mehr'}">${icon('gift')}Extras</button>
        </div>
      </div>
      <div class="sa-pro-body" id="saSettingsBody"></div>`;

    box.querySelectorAll('[data-tab]').forEach(t => t.addEventListener('click', () => {
      if (renderSettings._dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
      renderSettings._dirty = false;
      renderSettings._tab = t.dataset.tab;
      renderSettings();
    }));
    box.querySelector('#saClose').addEventListener('click', () => {
      if (renderSettings._dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
      renderSettings._dirty = false;
      close();
    });

    const body = box.querySelector('#saSettingsBody');
    if (tab === 'sozial') renderProfileTab(body, box);
    else if (tab === 'konto') renderAccountTab(body, snap, user);
    else renderExtrasTab(body, box);
  }

  // ── Tab "Profil" ─────────────────────────────────────────────────────
  async function renderProfileTab(body, box) {
    renderSettings._dirty = false;
    body.innerHTML = `<div id="saSocialBody"><div class="sa-info" style="padding:24px 0;text-align:center">Profil wird geladen …</div></div>`;
    const host = body.querySelector('#saSocialBody');
    let social = window.SpioniroSocial;
    for (let i = 0; !social && i < 30; i++) { await new Promise(r => setTimeout(r, 100)); social = window.SpioniroSocial; }
    let profile = null, serverAvatars = [];
    try {
      if (!social || !social.ProfileService) throw new Error('Profil-Dienst ist gerade nicht erreichbar.');
      [profile, serverAvatars] = await Promise.all([social.ProfileService.getProfile(), social.ProfileService.getAvatars().catch(() => [])]);
    } catch (e) {
      if (host.isConnected) host.innerHTML = `<div class="sa-msg err is-on">${icon('warning')}<span>${escapeHtml(friendlyError(e))}</span></div>
        <div class="sa-row"><button class="sa-btn sa-btn-ghost" id="saRetry" type="button">${icon('refresh')}Erneut versuchen</button></div>`;
      const r = host.querySelector('#saRetry'); if (r) r.onclick = () => renderProfileTab(body, box);
      return;
    }
    if (!host.isConnected || renderSettings._tab && renderSettings._tab !== 'sozial') return;

    const snap = A().getSnapshot() || {};
    const settings = profile.settings || {};
    const display = profile.display_name || snap.display_name || profile.username;
    const lastName = snap.last_name_change_at ? new Date(snap.last_name_change_at) : null;
    const canChangeName = !lastName || (Date.now() - lastName.getTime()) >= WEEK;
    const nextNameDate = lastName ? new Date(lastName.getTime() + WEEK) : null;

    // SVG-Avatare ↔ DB-Avatar-IDs (Tabelle "avatars"). Nur Avatare anbieten, die der Server kennt.
    const known = new Set((serverAvatars || []).map(a => a.id));
    const choices = (window.SpioniroAvatars ? window.SpioniroAvatars.list : []).filter(a => !known.size || known.has(a.id));
    const currentKey = window.SpioniroAvatars ? window.SpioniroAvatars.keyFor(profile.avatar) : '';

    const seg = (name, value, opts) => `<div class="sa-seg" role="radiogroup">${opts.map(([v, l]) =>
      `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
    const vis = [['EVERYONE', 'Alle'], ['FRIENDS', 'Freunde'], ['NOBODY', 'Niemand']];

    host.innerHTML = `
      <form class="sa-pro sa-social-form" id="saSocialForm" novalidate>
        <details class="sa-avatar-picker">
          <summary><span class="sa-avatar-picker-current">${avatarSvg(profile.avatar)}</span><span>Avatar ändern</span><span class="sa-chev">${icon('chev')}</span></summary>
          <div class="sa-avatar-picker-body">
            <div class="sa-avatar-grid" role="listbox" aria-label="Avatar auswählen">
              ${choices.map(a => `<button class="sa-avatar-choice" type="button" role="option" data-avatar-id="${escapeHtml(a.id)}" data-avatar-key="${a.key}" title="${escapeHtml(a.name)}" aria-label="${escapeHtml(a.name)}" aria-selected="false">${avatarSvg(a.key)}</button>`).join('')}
            </div>
          </div>
        </details>
        <div class="sa-section">
          <h4>${icon('pencil')}Über dich</h4>
          <div>
            <div class="sa-label"><span>Anzeigename</span><span class="sa-count" data-count-for="display_name"></span></div>
            <input class="sa-input" name="display_name" maxlength="20" autocomplete="nickname" value="${escapeHtml(display)}" ${canChangeName ? '' : 'disabled'}>
            ${canChangeName ? '' : `<div class="sa-info">Du kannst deinen Namen ab ${fmtDateDe(nextNameDate)} wieder ändern.</div>`}
          </div>
          <div>
            <div class="sa-label"><span>Status</span><span class="sa-count" data-count-for="status_text"></span></div>
            <input class="sa-input" name="status_text" maxlength="60" value="${escapeHtml(profile.status_text || '')}" placeholder="Was machst du gerade?">
          </div>
          <div>
            <div class="sa-label"><span>Bio</span><span class="sa-count" data-count-for="bio"></span></div>
            <textarea name="bio" maxlength="160" rows="3" placeholder="Erzähl kurz etwas über dich">${escapeHtml(profile.bio || '')}</textarea>
          </div>
        </div>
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

    const form = host.querySelector('#saSocialForm');
    const grid = host.querySelector('.sa-avatar-grid');
    const saveBtn = form.querySelector('#saSaveProfile');
    const msg = form.querySelector('#saSocialMsg');
    let pickedId = '';
    let pickedKey = currentKey;
    const snapshotForm = () => {
      const d = new FormData(form);
      return JSON.stringify({
        display_name: String(d.get('display_name') ?? display).trim(), status_text: String(d.get('status_text') || '').trim(), bio: String(d.get('bio') || '').trim(),
        show_profile: d.get('show_profile'), show_online_status: d.get('show_online_status'), show_current_game: d.get('show_current_game'),
        default_join_permission: d.get('default_join_permission'), avatar: pickedId,
      });
    };
    let baseline = snapshotForm();
    const showMsg = (kind, text) => {
      msg.className = 'sa-msg is-on ' + kind;
      msg.innerHTML = icon(kind === 'ok' ? 'check' : 'warning') + '<span></span>';
      msg.querySelector('span').textContent = text;
    };
    const hideMsg = () => { msg.className = 'sa-msg'; msg.textContent = ''; };
    const updateCounts = () => form.querySelectorAll('[data-count-for]').forEach(el => {
      const f = form.elements[el.dataset.countFor]; if (f) el.textContent = `${f.value.length}/${f.maxLength}`;
    });
    const updateDirty = () => {
      const dirty = snapshotForm() !== baseline;
      renderSettings._dirty = dirty;
      saveBtn.disabled = !dirty;
      form.querySelector('#saDirty').classList.toggle('is-on', dirty);
      if (dirty) hideMsg();
    };
    updateCounts();
    form.addEventListener('input', () => { updateCounts(); updateDirty(); });
    form.addEventListener('change', updateDirty);

    grid.addEventListener('click', e => {
      const b = e.target.closest('[data-avatar-id]'); if (!b) return;
      pickedId = b.dataset.avatarId; pickedKey = b.dataset.avatarKey;
      grid.querySelectorAll('.sa-avatar-choice').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
      host.querySelector('.sa-avatar-picker-current').innerHTML = avatarSvg(pickedKey);
      box.querySelector('#saHeadAva').innerHTML = avatarSvg(pickedKey);
      if (window.SpioniroUI) { window.SpioniroUI.sfx('pop'); }
      updateDirty();
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saveBtn.disabled) return;
      const d = new FormData(form);
      const newName = String(d.get('display_name') ?? '').trim();
      const nameChanged = canChangeName && newName && newName !== display;
      if (canChangeName && !newName) { showMsg('err', 'Der Anzeigename darf nicht leer sein.'); return; }
      const before = JSON.parse(baseline);
      const patch = {};
      ['status_text', 'bio', 'show_profile', 'show_online_status', 'show_current_game', 'default_join_permission'].forEach(k => {
        const v = k === 'status_text' || k === 'bio' ? String(d.get(k) || '').trim() : d.get(k);
        if (v !== before[k]) patch[k] = v;
      });
      if (pickedId) patch.avatar_id = pickedId;
      saveBtn.disabled = true; saveBtn.innerHTML = icon('hourglass') + 'Speichere …'; hideMsg();
      try {
        if (nameChanged) await A().changeName(newName);
        if (Object.keys(patch).length) await social.ProfileService.updateProfile(patch);
        await A().login(A().getUsername(), A().getCode());
        try { await social.refresh({ silent: true }); } catch (_) {}
        pickedId = '';
        baseline = snapshotForm();
        renderSettings._dirty = false;
        form.querySelector('#saDirty').classList.remove('is-on');
        showMsg('ok', 'Profil gespeichert.');
        if (nameChanged) box.querySelector('#saHeadName').textContent = newName;
        if (window.SpioniroUI) window.SpioniroUI.sfx('win');
        saveBtn.innerHTML = icon('check') + 'Speichern';
        saveBtn.disabled = true;
      } catch (err) {
        showMsg('err', friendlyError(err));
        if (window.SpioniroUI) window.SpioniroUI.sfx('error');
        saveBtn.innerHTML = icon('check') + 'Speichern';
        saveBtn.disabled = false;
      }
    });
  }

  // ── Tab "Konto" ──────────────────────────────────────────────────────
  function renderAccountTab(body, snap, user) {
    const lastCode = snap && snap.last_code_change_at ? new Date(snap.last_code_change_at) : null;
    const canChangeCode = !lastCode || (Date.now() - lastCode.getTime()) >= WEEK;
    const nextCodeDate = lastCode ? new Date(lastCode.getTime() + WEEK) : null;
    const isDev = !!(snap && snap.role === 'dev');
    const editCode = !!renderSettings._editCode;
    const badge = (A() && A().badgeHtml) ? A().badgeHtml(snap) : '';

    body.innerHTML = `
      <div class="sa-meta-row"><span class="k">Benutzername</span><span class="v">@${escapeHtml(user)}</span></div>
      <div class="sa-meta-row"><span class="k">Guthaben</span><span class="v">${icon('coins')}${snap ? fmtMoney(snap.balance_cents) : '—'}</span></div>
      ${snap && snap.role ? `<div class="sa-meta-row"><span class="k">Rolle</span><span class="v">${badge} ${escapeHtml(snap.role.toUpperCase())}</span></div>` : ''}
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
      <div class="sa-row" style="margin-top:18px">
        <button class="sa-btn sa-btn-ghost" id="saLogout" type="button">${icon('logout')}Abmelden</button>
        <button class="sa-btn sa-btn-danger" id="saDelete" type="button">${icon('trash')}Account löschen</button>
      </div>`;

    const on = (id, ev, fn) => { const el = body.querySelector('#' + id); if (el) el.addEventListener(ev, fn); };
    on('saLogout', 'click', () => { A().logout(); close(); });
    on('saEditCode', 'click', () => { renderSettings._editCode = true; renderSettings(); });
    on('saCodeCancel', 'click', () => { renderSettings._editCode = false; renderSettings(); });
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
        renderSettings._editCode = false;
        box_newCode(newCode);
      } catch (e) { fail(friendlyError(e)); }
    });
    on('saDelete', 'click', async () => {
      if (!confirm('Account WIRKLICH löschen? Alle Daten (Guthaben, Highscores, Verlauf) gehen verloren.')) return;
      try { await A().deleteAccount(); close(); }
      catch (e) { alert('Fehler: ' + friendlyError(e)); }
    });
  }
  function box_newCode(code) {
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-pro');
    renderNewCode(code, 'Code geändert');
  }

  // ── Tab "Extras" ─────────────────────────────────────────────────────
  function renderExtrasTab(body, box) {
    body.innerHTML = `
      <div class="sa-section">
        <h4>${icon('key')}Secret-Code</h4>
        <input class="sa-input sa-secret-input" id="saSecretCode" maxlength="39" autocomplete="off" spellcheck="false" placeholder="CODE EINGEBEN">
        <button class="sa-btn sa-btn-gold" id="saRedeemSecret" type="button">Einlösen</button>
        <div class="sa-error" id="saSecretError"></div>
        <div class="sa-success" id="saSecretSuccess"></div>
        <div id="saSecretRewards"></div>
      </div>
      <div class="sa-row">
        <button class="sa-btn sa-btn-ghost" id="saRefresh" type="button" title="App komplett neu laden (Cache leeren)">${icon('refresh')}App aktualisieren</button>
        <a class="sa-btn sa-btn-ghost" href="/imprint.html">${icon('doc')}Impressum</a>
      </div>`;
    renderSecretRewards(box);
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
        await renderSecretRewards(box);
      } catch (e) {
        error.textContent = e.message || String(e);
      } finally {
        button.disabled = false; button.textContent = 'Einlösen';
      }
    };
    on('saRedeemSecret', 'click', redeemSecret);
    on('saSecretCode', 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); redeemSecret(); } });
    on('saRefresh', 'click', async () => {
      const btn = body.querySelector('#saRefresh');
      btn.disabled = true; btn.textContent = 'Lade neu…';
      try { if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } } catch (_) {}
      try { if (window.caches && caches.keys) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); } } catch (_) {}
      const url = new URL(location.href);
      url.searchParams.set('_t', String(Date.now()));
      location.replace(url.toString());
    });
  }

  async function renderSecretRewards(box) {
    const host = box && box.querySelector('#saSecretRewards');
    if (!host) return;
    try {
      const rewards = await A().getSecretRewards();
      if (!host.isConnected || renderSettings._tab !== 'mehr') return;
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
          await renderSecretRewards(box);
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

  // ── Dev-Panel (Re-Auth + Account-Liste + Rollen + Realtime-Flag) ────────
  let _devAuthCode = null;   // gemerkt für die laufende Dev-Session
  function openDevPanel() {
    mount();
    renderDevPanel(false);
    show();
  }
  function renderDevPanel(unlocked) {
    const box = overlay.querySelector('#saBox');
    box.classList.remove('sa-box-pro', 'sa-box-social');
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
      box.querySelector('#devReauthCancel').addEventListener('click', () => { _devAuthCode = null; close(); });
      return;
    }

    // Freigeschaltetes Dev-Panel
    box.innerHTML = `
      <div class="sa-h">${icon('wrench')}<span>Dev-Tools</span></div>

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
        <div style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:4px;" id="devAccList">
          <div class="sa-info" style="padding:8px;">Lade Accounts…</div>
        </div>
        <div class="sa-info" style="margin-top:4px;">Tippe auf einen Account, um Scores, Rolle, Sperre & Code zu bearbeiten.</div>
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
    const renderAccounts = async () => {
      errAcc.textContent = '';
      try {
        const rows = await A().adminList(_devAuthCode);
        const now = Date.now();
        const q = (box.querySelector('#devAccSearch')?.value || '').toLowerCase().trim();
        const filtered = !q ? rows : rows.filter(r =>
          (r.username || '').toLowerCase().includes(q) ||
          (r.display_name || '').toLowerCase().includes(q));
        listEl.innerHTML = filtered.map(r => {
          const lastSeen = r.last_seen_at ? Date.parse(r.last_seen_at) : 0;
          const isOnline = (now - lastSeen) < 5 * 60 * 1000;
          const role = r.role || '';
          const locked = !!r.locked;
          const identity = (A() && A().identityHtml) ? A().identityHtml(r, { avatar: true, showUsername: true }) : (escapeHtml(r.display_name) + ' <span style="color:var(--muted);font-weight:500;font-size:12px;">@' + escapeHtml(r.username) + '</span>');
          return `<div class="dev-acc-row" data-open-user="${escapeHtml(r.username)}" style="display:flex;align-items:center;gap:8px;padding:9px 8px;border-bottom:1px solid var(--border);cursor:pointer;">
            <span style="width:8px;height:8px;border-radius:50%;background:${isOnline ? '#5cf490' : '#666'};flex-shrink:0;"></span>
            <div style="flex:1;min-width:0;">
              <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${identity}</div>
              <div class="sa-info" style="margin-top:0;">${role ? '· ' + role.toUpperCase() : ''}${isOnline ? ' · online' : ''}${locked ? ' · <span style="color:#ff5c7d;font-weight:700;">🔒 gesperrt</span>' : ''}</div>
            </div>
            <span style="color:var(--muted);font-size:18px;flex-shrink:0;">›</span>
          </div>`;
        }).join('') || '<div class="sa-info" style="padding:8px;">Keine Accounts.</div>';
        listEl.querySelectorAll('[data-open-user]').forEach(row => row.addEventListener('click', () => {
          renderDevProfile(row.dataset.openUser);
        }));
      } catch (e) {
        errAcc.textContent = e.message || String(e);
      }
    };
    box.querySelector('#devAccSearch')?.addEventListener('input', () => { renderAccounts(); });
    renderAccounts();

    box.querySelector('#devClose').addEventListener('click', () => { _devAuthCode = null; close(); });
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
      p = await A().adminGet(username, _devAuthCode);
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
    const identity = (A() && A().identityHtml) ? A().identityHtml(p, { avatar: true }) : escapeHtml(p.display_name);
    const badge = (A() && A().badgeHtml) ? A().badgeHtml(p) : '';
    const hs = (p.highscores && typeof p.highscores === 'object') ? p.highscores : {};
    const hsKeys = Object.keys(hs).sort();
    const fmtD = s => s ? new Date(s).toLocaleDateString('de-DE') : '—';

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
      <div class="sa-info" style="margin-top:-8px;margin-bottom:10px;">@${escapeHtml(p.username)} · erstellt ${fmtD(p.created_at)} · zuletzt ${fmtD(p.last_seen_at)}</div>
      <div class="sa-error" id="devPErr"></div>
      <div class="sa-success" id="devPOk"></div>

      <div class="sa-field">
        <div class="sa-label">Rolle / Badge</div>
        <div style="display:flex;gap:6px;">
          ${roleBtn('dev', 'Dev', 'rgba(196,126,255,.18)', '#c47eff', 'rgba(196,126,255,.4)')}
          ${roleBtn('support', 'Support', 'rgba(61,192,136,.18)', '#3dc088', 'rgba(61,192,136,.4)')}
          ${roleBtn('', 'Keine', 'var(--surface2)', 'var(--ink)', 'var(--border)')}
        </div>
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
      link.href = '/social.css?v=7';
      document.head.appendChild(link);
    }
    if (!window.SpioniroSocial && !document.querySelector('script[src^="/social.js"]')) {
      const script = document.createElement('script');
      script.src = '/social.js?v=10';
      document.body.appendChild(script);
    }
  }

  function openSocial() {
    renderSettings._tab = 'sozial';
    openSettings();
  }

  function openSecret() {
    renderSettings._tab = 'mehr';
    mount();
    closeSocialPanel();
    if (A() && A().isLoggedIn()) renderSettings();
    else renderAuth('login');
    show();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureSocialAssets, { once: true });
  } else {
    setTimeout(ensureSocialAssets, 0);
  }

  return { open, openLogin, openRegister, openSettings, openSocial, openSecret, openDev: openDevPanel, close };
})();
