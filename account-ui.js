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
    s.textContent = `
      .sa-overlay{position:fixed;inset:0;background:rgba(0,0,0,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
        z-index:9000;display:none;align-items:center;justify-content:center;
        padding:calc(env(safe-area-inset-top,0px) + 20px) 20px calc(env(safe-area-inset-bottom,0px) + 20px);
        opacity:0;transition:opacity .25s cubic-bezier(.2,.8,.2,1);font-family:'DM Sans',system-ui,sans-serif;}
      .sa-overlay.show{display:flex;}
      .sa-overlay.visible{opacity:1;}
      .sa-box{width:100%;max-width:380px;background:var(--surface-strong,var(--bg,#13131f));color:var(--ink,#ededf5);
        border:1px solid var(--border,rgba(255,255,255,.14));border-radius:20px;padding:22px;
        max-height:calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 40px);
        overflow-y:auto;}
      .sa-box.sa-box-social{max-width:620px;}
      .sa-h{font-family:'Syne',sans-serif;font-weight:800;font-size:20px;margin-bottom:14px;display:flex;align-items:center;gap:8px;}
      .sa-tabs{display:flex;gap:4px;background:var(--surface2,#1c1c28);padding:3px;border-radius:999px;margin-bottom:14px;}
      .sa-tab{flex:1;padding:8px 10px;border:none;background:transparent;border-radius:999px;cursor:pointer;
        font-family:inherit;font-weight:700;font-size:13px;color:var(--muted,#7878a0);}
      .sa-tab.on{background:var(--accent,#7c5cfc);color:#fff;}
      .sa-field{margin-bottom:10px;}
      .sa-label{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted,#7878a0);font-weight:700;margin-bottom:4px;}
      .sa-input{width:100%;padding:11px 14px;background:var(--surface2,#1c1c28);border:1px solid var(--border,rgba(255,255,255,.14));
        border-radius:10px;color:var(--ink,#ededf5);font-family:inherit;font-size:15px;font-weight:600;outline:none;}
      .sa-input:focus{border-color:var(--accent,#7c5cfc);}
      .sa-input.code{text-transform:uppercase;letter-spacing:.3em;font-family:'Syne',sans-serif;font-weight:800;text-align:center;font-size:22px;}
      .sa-row{display:flex;gap:8px;margin-top:14px;}
      .sa-btn{flex:1;padding:12px 16px;border:none;border-radius:10px;cursor:pointer;
        font-family:inherit;font-weight:700;font-size:14px;transition:filter .15s,transform .1s;}
      .sa-btn:hover{filter:brightness(1.08);} .sa-btn:active{transform:scale(.97);}
      .sa-btn:disabled{opacity:.45;cursor:not-allowed;pointer-events:none;}
      .sa-btn-gold{background:linear-gradient(135deg,#f0c860,#b58a2a);color:#1a1408;}
      .sa-btn-ghost{background:var(--surface2,#1c1c28);color:var(--ink,#ededf5);border:1px solid var(--border,rgba(255,255,255,.14));}
      .sa-btn-danger{background:rgba(255,92,125,.15);color:#ff5c7d;border:1px solid rgba(255,92,125,.35);}
      .sa-error{color:#ff5c7d;font-size:12px;margin-top:6px;min-height:16px;font-weight:600;}
      .sa-success{color:#5cf490;font-size:12px;margin-top:6px;min-height:16px;font-weight:600;}
      .sa-info{font-size:12px;color:var(--muted,#7878a0);line-height:1.5;margin-top:6px;}
      .sa-code-display{margin:14px 0;padding:14px;background:var(--surface2,#1c1c28);border-radius:12px;text-align:center;}
      .sa-code-display .v{font-family:'Syne',sans-serif;font-weight:800;font-size:32px;letter-spacing:.4em;color:#f0c860;}
      .sa-secret-input{text-transform:uppercase;letter-spacing:.08em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}
      .sa-reward-list{display:grid;gap:7px;margin-top:10px;}
      .sa-reward-item{display:flex;align-items:center;gap:9px;padding:9px 10px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:10px;background:var(--surface2,#1c1c28);font-size:12px;}
      .sa-reward-item strong{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .sa-reward-item span{color:var(--muted,#7878a0);font-size:10px;text-transform:uppercase;letter-spacing:.06em;}
      .sa-reward-action{flex:0 0 auto;min-height:36px;padding:7px 10px;border:1px solid var(--border,rgba(255,255,255,.14));border-radius:8px;background:var(--surface-strong,var(--bg,#13131f));color:var(--ink,#ededf5);font:inherit;font-size:11px;font-weight:800;cursor:pointer;}
      .sa-reward-action[aria-pressed="true"]{background:var(--accent,#7c5cfc);color:var(--bg,#0a0a0f);}
      .sa-reward-action:disabled{opacity:.5;cursor:not-allowed;}
      .sa-meta-row{display:flex;justify-content:space-between;align-items:center;padding:8px 0;
        border-top:1px solid var(--border,rgba(255,255,255,.08));font-size:13px;}
      .sa-meta-row .k{color:var(--muted,#7878a0);}
      .sa-meta-row .v{font-weight:700;}
      .sa-social-form{display:grid;gap:12px;}
      .sa-social-form label{display:grid;gap:5px;color:var(--muted,#7878a0);font-size:11px;font-weight:700;}
      .sa-social-form textarea,.sa-social-form select{width:100%;padding:10px 12px;background:var(--surface2,#1c1c28);border:1px solid var(--border,rgba(255,255,255,.14));border-radius:10px;color:var(--ink,#ededf5);font:inherit;outline:none;}
      .sa-social-form textarea:focus,.sa-social-form select:focus{border-color:var(--accent,#7c5cfc);}
      .sa-profile-summary{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--border,rgba(255,255,255,.14));border-radius:10px;background:var(--surface2,#1c1c28);}
      .sa-profile-summary-avatar{width:54px;height:54px;display:grid;place-items:center;flex:0 0 auto;border:1px solid var(--border,rgba(255,255,255,.14));border-radius:10px;background:var(--surface-strong,var(--bg,#13131f));font-size:30px;}
      .sa-profile-summary-copy{min-width:0;flex:1;}.sa-profile-summary-copy strong{display:block;font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.sa-profile-summary-copy span{display:block;margin-top:2px;color:var(--muted,#7878a0);font-size:13px;}
      .sa-profile-name-btn{border:0;background:transparent;color:var(--accent,#7c5cfc);font:inherit;font-size:12px;font-weight:700;cursor:pointer;padding:8px;}
      .sa-avatar-picker{border:1px solid var(--border,rgba(255,255,255,.14));border-radius:10px;background:var(--surface2,#1c1c28);overflow:hidden;}
      .sa-avatar-picker summary{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:48px;padding:10px 12px;cursor:pointer;list-style:none;color:var(--ink,#ededf5);font-size:13px;font-weight:800;}
      .sa-avatar-picker summary::-webkit-details-marker{display:none}.sa-avatar-picker summary::after{content:'⌄';margin-left:auto;color:var(--muted,#7878a0);font-size:18px;transition:transform .15s}.sa-avatar-picker[open] summary::after{transform:rotate(180deg)}
      .sa-avatar-picker-current{display:grid;place-items:center;width:30px;height:30px;border-radius:7px;background:var(--surface-strong,var(--bg,#13131f));font-size:20px;}
      .sa-avatar-picker-body{display:grid;gap:10px;padding:0 12px 12px;border-top:1px solid var(--border,rgba(255,255,255,.1));}
      .sa-avatar-categories{display:flex;gap:6px;flex-wrap:wrap;padding:2px 0 4px;}
      .sa-avatar-category{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:36px;padding:6px 9px;border:1px solid var(--border,rgba(255,255,255,.14));border-radius:8px;background:var(--surface2,#1c1c28);color:var(--ink,#ededf5);font:inherit;font-size:12px;font-weight:700;cursor:pointer;}
      .sa-avatar-category span{font-size:16px}
      .sa-avatar-category.on{border-color:var(--accent,#7c5cfc);background:color-mix(in srgb,var(--accent,#7c5cfc) 13%,var(--surface2,#1c1c28));}
      .sa-avatar-grid{display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:7px;max-height:290px;overflow-y:auto;padding:2px;}
      .sa-avatar-choice{aspect-ratio:1;min-width:0;border:1px solid var(--border,rgba(255,255,255,.14));border-radius:8px;background:var(--surface2,#1c1c28);font-size:24px;cursor:pointer;}
      .sa-avatar-choice.on{border-color:var(--accent,#7c5cfc);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent,#7c5cfc) 30%,transparent);}
      @media(max-width:620px){.sa-box.sa-box-social{max-width:420px}.sa-avatar-grid{grid-template-columns:repeat(6,minmax(0,1fr));max-height:260px;}}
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
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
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
    box.classList.remove('sa-box-social');
    box.innerHTML = `
      <div class="sa-h">👤 <span>Account</span></div>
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
    box.innerHTML = `
      <div class="sa-h">🎉 <span>${headline}</span></div>
      <p class="sa-info" style="margin-bottom:8px;">Dein Code — notiere ihn, du brauchst ihn zum Anmelden.</p>
      <div class="sa-code-display"><div class="v">${escapeHtml(code)}</div></div>
      <div class="sa-row">
        <button class="sa-btn sa-btn-gold" id="saCloseOk">Los geht's</button>
      </div>
    `;
    box.querySelector('#saCloseOk').addEventListener('click', close);
  }

  // ── Settings-Screen (eingeloggt) ─────────────────────────────────────
  function renderSettings() {
    const snap = A() && A().getSnapshot();
    const user = (A() && A().getUsername()) || '?';
    const display = (snap && snap.display_name) || user;
    const lastName = snap && snap.last_name_change_at ? new Date(snap.last_name_change_at) : null;
    const lastCode = snap && snap.last_code_change_at ? new Date(snap.last_code_change_at) : null;
    const now = new Date();
    const canChangeName = !lastName || (now - lastName) >= 7*24*3600*1000;
    const canChangeCode = !lastCode || (now - lastCode) >= 7*24*3600*1000;
    const nextNameDate = lastName ? new Date(lastName.getTime() + 7*24*3600*1000) : null;
    const nextCodeDate = lastCode ? new Date(lastCode.getTime() + 7*24*3600*1000) : null;
    const fmtDate = d => d ? d.toLocaleDateString('de-DE') : '—';

    const identity = (A() && A().identityHtml) ? A().identityHtml(snap, { avatar: true }) : escapeHtml(display);
    const badge = (A() && A().badgeHtml) ? A().badgeHtml(snap) : '';
    const isDev = !!(snap && snap.role === 'dev');

    const initialTab = ['konto', 'sozial', 'mehr'].includes(renderSettings._tab) ? renderSettings._tab : 'konto';

    const editName = !!renderSettings._editName;
    const editCode = !!renderSettings._editCode;

    const nameRow = editName ? `
      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Anzeigename ändern</div>
        <input class="sa-input" id="saNewName" value="${escapeHtml(display)}" maxlength="20">
        <div class="sa-info">${canChangeName ? '✅ Änderung jetzt möglich.' : '⏳ Nächste Änderung ab ' + fmtDate(nextNameDate)}</div>
        <div class="sa-error" id="saNameErr"></div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saNameBtn" ${canChangeName ? '' : 'disabled'}>Speichern</button>
          <button class="sa-btn sa-btn-ghost" id="saNameCancel">Abbrechen</button>
        </div>
      </div>` : `
      <div class="sa-meta-row">
        <span class="k">Anzeigename</span>
        <span class="v" style="display:inline-flex;align-items:center;gap:10px;">
          ${escapeHtml(display)}
          <button class="sa-btn-link" id="saEditName" type="button" style="background:none;border:none;color:var(--accent,#7c5cfc);font:inherit;font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline;padding:0;">Ändern</button>
        </span>
      </div>`;

    const codeRow = editCode ? `
      <div class="sa-field" style="margin-top:14px;">
        <div class="sa-label">Code ändern (4 Zeichen, A-Z/0-9)</div>
        <input class="sa-input code" id="saNewCode" maxlength="4" placeholder="••••" ${canChangeCode ? '' : 'disabled'}>
        <div class="sa-info">${canChangeCode ? '✅ Wähle einen Code, den du dir gut merkst.' : '⏳ Nächste Änderung ab ' + fmtDate(nextCodeDate)}</div>
        <div class="sa-error" id="saCodeErr"></div>
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saCodeBtn" ${canChangeCode ? '' : 'disabled'}>Speichern</button>
          <button class="sa-btn sa-btn-ghost" id="saCodeRandBtn" ${canChangeCode ? '' : 'disabled'} title="Zufälligen Code generieren">🎲</button>
          <button class="sa-btn sa-btn-ghost" id="saCodeCancel">Abbrechen</button>
        </div>
      </div>` : `
      <div class="sa-meta-row">
        <span class="k">Code</span>
        <span class="v" style="display:inline-flex;align-items:center;gap:10px;">
          ••••
          <button class="sa-btn-link" id="saEditCode" type="button" style="background:none;border:none;color:var(--accent,#7c5cfc);font:inherit;font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline;padding:0;">Ändern</button>
        </span>
      </div>`;

    const adminRow = !isDev ? '' : `
      <div class="sa-meta-row" style="border-top:1px solid var(--border,rgba(255,255,255,.08));margin-top:18px;padding-top:14px;">
        <span class="k">🛠 Dev-Tools</span>
        <span class="v">
          <button class="sa-btn-link" id="saOpenDev" type="button" style="background:none;border:none;color:var(--accent,#7c5cfc);font:inherit;font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline;padding:0;">Schnellansicht</button>
          <a href="/admin/" style="color:var(--accent,#7c5cfc);font-size:12px;font-weight:700;margin-left:12px;">Große Admin-Konsole</a>
        </span>
      </div>`;

    const kontoBody = `
      <div class="sa-meta-row"><span class="k">Benutzername</span><span class="v">${escapeHtml(user)}</span></div>
      <div class="sa-meta-row"><span class="k">Balance</span><span class="v">${snap ? fmtMoney(snap.balance_cents) : '—'}</span></div>
      ${snap && snap.role ? `<div class="sa-meta-row"><span class="k">Rolle</span><span class="v">${badge} ${escapeHtml(snap.role.toUpperCase())}</span></div>` : ''}
      ${nameRow}
      ${codeRow}
      ${adminRow}

      <div class="sa-row" style="margin-top:24px;">
        <button class="sa-btn sa-btn-ghost" id="saLogout">Abmelden</button>
        <button class="sa-btn sa-btn-danger" id="saDelete">Account löschen</button>
      </div>
    `;

    const secretSection = `
      <div class="sa-field">
        <div class="sa-label">Secret-Code</div>
        <input class="sa-input sa-secret-input" id="saSecretCode" maxlength="39" autocomplete="off" spellcheck="false" placeholder="CODE EINGEBEN">
        <div class="sa-row">
          <button class="sa-btn sa-btn-gold" id="saRedeemSecret">Einlösen</button>
        </div>
        <div class="sa-error" id="saSecretError"></div>
        <div class="sa-success" id="saSecretSuccess"></div>
        <div id="saSecretRewards"></div>
      </div>
    `;

    const mehrBody = `
      ${secretSection}
      <div class="sa-field">
        <div class="sa-label">App</div>
        <div class="sa-row" style="margin-top:0;">
          <button class="sa-btn sa-btn-ghost" id="saRefresh" title="App komplett neu laden (Cache leeren)">↻ Aktualisieren</button>
        </div>
        <div class="sa-info">Lädt die App komplett neu und leert den Cache.</div>
      </div>
      <div class="sa-field" style="margin-top:18px;">
        <div class="sa-label">Rechtliches</div>
        <div class="sa-row" style="margin-top:0;">
          <a class="sa-btn sa-btn-ghost" href="/imprint.html" style="text-decoration:none;text-align:center;">Impressum öffnen</a>
        </div>
      </div>
    `;

    const sozialBody = `
      <div id="saSocialBody">
        <div class="sa-info" style="padding:18px 0;text-align:center;">Sozialprofil wird geladen...</div>
      </div>
    `;

    const box = overlay.querySelector('#saBox');
    box.classList.toggle('sa-box-social', initialTab === 'sozial');
    box.innerHTML = `
      <div class="sa-h"><span>${identity}</span></div>
      <div class="sa-tabs">
        <button class="sa-tab ${initialTab==='konto'?'on':''}" data-tab="konto">Konto</button>
        <button class="sa-tab ${initialTab==='sozial'?'on':''}" data-tab="sozial">Sozial</button>
        <button class="sa-tab ${initialTab==='mehr'?'on':''}" data-tab="mehr">Mehr</button>
      </div>
      <div id="saSettingsBody">${initialTab === 'mehr' ? mehrBody : initialTab === 'sozial' ? sozialBody : kontoBody}</div>
      <div class="sa-row" style="margin-top:14px;">
        <button class="sa-btn sa-btn-ghost" id="saClose">Schließen</button>
      </div>
    `;

    // Tab-Wechsel
    box.querySelectorAll('[data-tab]').forEach(t => t.addEventListener('click', () => {
      renderSettings._tab = t.dataset.tab;
      renderSettings();
    }));
    const on = (id, ev, fn) => { const el = box.querySelector('#' + id); if (el) el.addEventListener(ev, fn); };
    on('saClose', 'click', close);
    on('saLogout', 'click', () => { A().logout(); close(); });
    // Toggle-Knöpfe: zeigen/verbergen die Eingabeformulare
    on('saEditName',  'click', () => { renderSettings._editName  = true;  renderSettings(); });
    on('saNameCancel','click', () => { renderSettings._editName  = false; renderSettings(); });
    on('saEditCode',  'click', () => { renderSettings._editCode  = true;  renderSettings(); });
    on('saCodeCancel','click', () => { renderSettings._editCode  = false; renderSettings(); });
    on('saOpenDev',   'click', openDevPanel);

    if (initialTab === 'sozial') renderSocialSettings(box);
    if (initialTab === 'mehr') renderSecretRewards(box);

    const redeemSecret = async () => {
      const input = box.querySelector('#saSecretCode');
      const button = box.querySelector('#saRedeemSecret');
      const error = box.querySelector('#saSecretError');
      const success = box.querySelector('#saSecretSuccess');
      if (!input || !button || !error || !success) return;
      error.textContent = ''; success.textContent = '';
      button.disabled = true; button.textContent = 'Prüfe…';
      try {
        const result = await A().redeemSecretCode(input.value);
        input.value = '';
        success.textContent = `✓ ${result.label || 'Extra freigeschaltet'}`;
        await renderSecretRewards(box);
      } catch (e) {
        error.textContent = e.message || String(e);
      } finally {
        button.disabled = false; button.textContent = 'Einlösen';
      }
    };
    on('saRedeemSecret', 'click', redeemSecret);
    on('saSecretCode', 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); redeemSecret(); } });

    on('saNameBtn', 'click', async () => {
      const v = box.querySelector('#saNewName').value.trim();
      const err = box.querySelector('#saNameErr'); err.textContent = '';
      try { await A().changeName(v); renderSettings._editName = false; renderSettings(); }
      catch (e) { err.textContent = (e.message || String(e)); }
    });
    on('saCodeBtn', 'click', async () => {
      const v = box.querySelector('#saNewCode').value.trim();
      const err = box.querySelector('#saCodeErr'); err.textContent = '';
      if (!A().isValidCode(A().normalizeCode(v))) {
        err.textContent = 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)';
        return;
      }
      if (!confirm('Neuen Code "' + A().normalizeCode(v) + '" speichern? Der alte Code wird ungültig.')) return;
      try {
        const newCode = await A().changeCode(v);
        renderSettings._editCode = false;
        renderNewCode(newCode, 'Code geändert');
      } catch (e) { err.textContent = (e.message || String(e)); }
    });
    on('saCodeRandBtn', 'click', () => {
      const chars = 'ABCDEFGHIJKLMNPQRSTUVWXYZ23456789';
      let r = '';
      for (let i = 0; i < 4; i++) r += chars[Math.floor(Math.random() * chars.length)];
      box.querySelector('#saNewCode').value = r;
    });
    on('saDelete', 'click', async () => {
      if (!confirm('Account WIRKLICH löschen? Alle Daten (Balance, Highscores, Verlauf) gehen verloren.')) return;
      try { await A().deleteAccount(); close(); }
      catch (e) { alert('Fehler: ' + (e.message || e)); }
    });
    on('saRefresh', 'click', async () => {
      const btn = box.querySelector('#saRefresh');
      btn.disabled = true; btn.textContent = 'Lade neu…';
      // Service-Worker abmelden (falls einer aktiv ist)
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.unregister()));
        }
      } catch (_) {}
      // Alle Caches leeren (Cache API)
      try {
        if (window.caches && caches.keys) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        }
      } catch (_) {}
      // Mit Cache-Bust neu laden, damit auch HTTP-Cache umgangen wird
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
      if (!rewards.length) {
        host.replaceChildren();
        host.hidden = true;
        return;
      }
      host.hidden = false;
      const backgroundApi = window.SpioniroSecretBackground;
      const activeKey = backgroundApi?.getActive?.() || '';
      host.innerHTML = `<div class="sa-reward-list">${rewards.map(item => {
        const reward = item.reward || {};
        const meta = [reward.game && reward.game !== 'global' ? reward.game : '', reward.kind || 'extra'].filter(Boolean).join(' · ');
        const isBackground = reward.has_asset && ['background','image_background','image_skin'].includes(reward.kind);
        const active = activeKey === item.entitlement_key;
        const action = isBackground
          ? `<button class="sa-reward-action" type="button" data-secret-background="${escapeHtml(item.entitlement_key)}" aria-pressed="${active}">${active ? 'Entfernen' : 'Aktivieren'}</button>`
          : '';
        return `<div class="sa-reward-item"><b>✦</b><strong>${escapeHtml(item.label || reward.label || item.entitlement_key)}</strong><span>${escapeHtml(meta)}</span>${action}</div>`;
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

  async function renderSocialSettings(box) {
    const host = box && box.querySelector('#saSocialBody');
    if (!host) return;
    try {
      let social = window.SpioniroSocial;
      for (let i = 0; !social && i < 30; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        social = window.SpioniroSocial;
      }
      if (!social || !social.ProfileService) throw new Error('Sozial-Dienste sind gerade nicht erreichbar.');
      const [profile, avatars] = await Promise.all([
        social.ProfileService.getProfile(),
        social.ProfileService.getAvatars(),
      ]);
      if (!host.isConnected || renderSettings._tab !== 'sozial') return;
      const settings = profile.settings || {};
      const avatarRows = avatars || [];
      const profileAvatar = window.SpioniroPlayerIdentity?.avatarFor
        ? window.SpioniroPlayerIdentity.avatarFor(profile.avatar, profile.user_id || profile.username)
        : (profile.avatar || '👤');
      const legacyAnimals = new Set(['frog','fox','panda','monkey','tiger','octopus','lion','penguin','wolf','unicorn','dragon','bee']);
      const avatarCategory = avatar => {
        const prefix = String(avatar.id || '').split('-')[0];
        if (legacyAnimals.has(avatar.id)) return 'animal';
        if (['ghost','robot','alien'].includes(avatar.id)) return 'object';
        return ['smile','animal','food','sport','travel','people','nature','symbol','object'].includes(prefix) ? prefix : 'object';
      };
      const avatarCategories = [
        ['all', 'Alle', '✦'], ['smile', 'Smileys', '😀'], ['animal', 'Tiere', '🐶'],
        ['food', 'Essen', '🍕'], ['sport', 'Spiele und Sport', '🎮'],
        ['travel', 'Reisen', '🚀'], ['people', 'Menschen', '👋'],
        ['nature', 'Natur', '🌿'], ['symbol', 'Symbole', '❤️'], ['object', 'Objekte', '💎'],
      ];
      const option = (value, label, current) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
      host.innerHTML = `
        <form class="sa-social-form" id="saSocialForm">
          <div class="sa-profile-summary">
            <span class="sa-profile-summary-avatar">${escapeHtml(profileAvatar)}</span>
            <div class="sa-profile-summary-copy"><strong>${escapeHtml(profile.display_name || profile.username)}</strong><span>@${escapeHtml(profile.username)}</span></div>
            <button class="sa-profile-name-btn" id="saSocialEditName" type="button">Name ändern</button>
          </div>
          <details class="sa-avatar-picker">
            <summary><span>Emoji auswählen</span><span class="sa-avatar-picker-current">${escapeHtml(profileAvatar)}</span></summary>
            <div class="sa-avatar-picker-body">
              <input class="sa-input" id="saAvatarSearch" type="search" maxlength="30" placeholder="Emoji suchen" autocomplete="off">
              <div class="sa-avatar-categories">
                ${avatarCategories.map(([id, label, icon]) => `<button class="sa-avatar-category ${id === 'all' ? 'on' : ''}" type="button" data-avatar-category="${id}"><span aria-hidden="true">${icon}</span>${label}</button>`).join('')}
              </div>
              <div class="sa-avatar-grid" data-current="${escapeHtml(profile.avatar_id || '')}"></div>
            </div>
          </details>
          <label>Status<input class="sa-input" name="status_text" maxlength="60" value="${escapeHtml(profile.status_text || '')}" placeholder="Kurzer Status"></label>
          <label>Bio<textarea name="bio" maxlength="160" rows="3" placeholder="Erzähl kurz etwas über dich">${escapeHtml(profile.bio || '')}</textarea></label>
          <label>Freunde dürfen beitreten<select name="default_join_permission">
            ${option('FRIENDS', 'Ja', settings.default_join_permission)}
            ${option('INVITE_ONLY', 'Nur mit Einladung', settings.default_join_permission)}
            ${option('NOBODY', 'Nein', settings.default_join_permission)}
          </select></label>
          <label>Online-Status sichtbar<select name="show_online_status">
            ${option('EVERYONE', 'Alle', settings.show_online_status)}${option('FRIENDS', 'Freunde', settings.show_online_status)}${option('NOBODY', 'Niemand', settings.show_online_status)}
          </select></label>
          <label>Aktuelles Spiel sichtbar<select name="show_current_game">
            ${option('EVERYONE', 'Alle', settings.show_current_game)}${option('FRIENDS', 'Freunde', settings.show_current_game)}${option('NOBODY', 'Niemand', settings.show_current_game)}
          </select></label>
          <label>Profil sichtbar<select name="show_profile">
            ${option('EVERYONE', 'Alle', settings.show_profile)}${option('FRIENDS', 'Freunde', settings.show_profile)}${option('NOBODY', 'Niemand', settings.show_profile)}
          </select></label>
          <div class="sa-error" id="saSocialErr"></div>
          <div class="sa-success" id="saSocialOk"></div>
          <button class="sa-btn sa-btn-gold" type="submit">Speichern</button>
        </form>`;

      const grid = host.querySelector('.sa-avatar-grid');
      const preview = host.querySelector('.sa-profile-summary-avatar');
      const pickerPreview = host.querySelector('.sa-avatar-picker-current');
      const search = host.querySelector('#saAvatarSearch');
      let activeCategory = 'all';
      const renderAvatars = () => {
        const query = (search.value || '').trim().toLocaleLowerCase('de-DE');
        const filtered = avatarRows.filter(avatar =>
          (activeCategory === 'all' || avatarCategory(avatar) === activeCategory) &&
          (!query || `${avatar.name} ${avatar.value}`.toLocaleLowerCase('de-DE').includes(query)));
        grid.innerHTML = filtered.map(avatar => `<button class="sa-avatar-choice ${avatar.id === grid.dataset.current ? 'on' : ''}" type="button" data-avatar-id="${escapeHtml(avatar.id)}" title="${escapeHtml(avatar.name)}" aria-label="${escapeHtml(avatar.name)}">${escapeHtml(avatar.value)}</button>`).join('');
      };
      renderAvatars();
      search.addEventListener('input', renderAvatars);
      host.querySelectorAll('[data-avatar-category]').forEach(button => button.addEventListener('click', () => {
        activeCategory = button.dataset.avatarCategory;
        host.querySelectorAll('[data-avatar-category]').forEach(item => item.classList.toggle('on', item === button));
        renderAvatars();
      }));
      grid.addEventListener('click', event => {
        const button = event.target.closest('[data-avatar-id]');
        if (!button) return;
        grid.dataset.current = button.dataset.avatarId;
        grid.querySelectorAll('button').forEach(item => item.classList.toggle('on', item === button));
        preview.textContent = button.textContent;
        pickerPreview.textContent = button.textContent;
      });
      host.querySelector('#saSocialEditName').addEventListener('click', () => {
        renderSettings._tab = 'konto';
        renderSettings._editName = true;
        renderSettings();
      });
      host.querySelector('#saSocialForm').addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const submit = form.querySelector('[type="submit"]');
        const error = form.querySelector('#saSocialErr');
        const success = form.querySelector('#saSocialOk');
        const data = new FormData(form);
        const patch = {
          status_text: data.get('status_text'), bio: data.get('bio'),
          default_join_permission: data.get('default_join_permission'),
          show_online_status: data.get('show_online_status'),
          show_current_game: data.get('show_current_game'),
          show_profile: data.get('show_profile'),
        };
        if (grid.dataset.current) patch.avatar_id = grid.dataset.current;
        submit.disabled = true; error.textContent = ''; success.textContent = '';
        try {
          await social.ProfileService.updateProfile(patch);
          await A().login(A().getUsername(), A().getCode());
          await social.refresh({ silent: true });
          success.textContent = 'Sozialprofil gespeichert.';
        } catch (err) {
          error.textContent = err.message || String(err);
        } finally {
          submit.disabled = false;
        }
      });
    } catch (error) {
      if (host.isConnected) host.innerHTML = `<div class="sa-error" style="padding:18px 0;">${escapeHtml(error.message || String(error))}</div>`;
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
    if (!unlocked || !_devAuthCode) {
      // Re-Auth-Gate
      box.innerHTML = `
        <div class="sa-h">🛠 <span>Dev-Tools</span></div>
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
      <div class="sa-h">🛠 <span>Dev-Tools</span></div>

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
      <div class="sa-h">🛠 <span>Profil</span></div>
      <div class="sa-info" style="padding:8px 0;">Lade @${escapeHtml(username)} …</div>`;
    let p;
    try {
      p = await A().adminGet(username, _devAuthCode);
    } catch (e) {
      box.innerHTML = `<div class="sa-h">🛠 <span>Profil</span></div>
        <div class="sa-error">${escapeHtml(e.message || String(e))}</div>
        <div class="sa-row"><button class="sa-btn sa-btn-ghost" id="devBack">‹ Zurück</button></div>`;
      box.querySelector('#devBack').addEventListener('click', () => renderDevPanel(true));
      return;
    }
    if (!p) {
      box.innerHTML = `<div class="sa-h">🛠 <span>Profil</span></div>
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
      <div class="sa-h">🛠 <span>${identity}</span></div>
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
