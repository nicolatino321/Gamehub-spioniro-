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
      .sa-box{width:100%;max-width:380px;background:var(--surface,#13131f);color:var(--ink,#ededf5);
        border:1px solid var(--border,rgba(255,255,255,.14));border-radius:20px;padding:22px;
        max-height:calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 40px);
        overflow-y:auto;}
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
      .sa-meta-row{display:flex;justify-content:space-between;align-items:center;padding:8px 0;
        border-top:1px solid var(--border,rgba(255,255,255,.08));font-size:13px;}
      .sa-meta-row .k{color:var(--muted,#7878a0);}
      .sa-meta-row .v{font-weight:700;}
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
    if (A() && A().isLoggedIn()) renderSettings();
    else renderAuth('login');
    show();
  }
  function openLogin()    { mount(); renderAuth('login');    show(); }
  function openRegister() { mount(); renderAuth('register'); show(); }
  function openSettings() { mount(); renderSettings();       show(); }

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

    const badge = (A() && A().badgeHtml) ? A().badgeHtml(snap && snap.role) : '';
    const isDev = !!(snap && snap.role === 'dev');

    const initialTab = (renderSettings._tab === 'mehr') ? 'mehr' : 'konto';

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
          <button class="sa-btn-link" id="saOpenDev" type="button" style="background:none;border:none;color:var(--accent,#7c5cfc);font:inherit;font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline;padding:0;">Öffnen</button>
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

    const mehrBody = `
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
        <div class="sa-info">Anbieterkennzeichnung gemäß § 5 TMG.</div>
      </div>
    `;

    const box = overlay.querySelector('#saBox');
    box.innerHTML = `
      <div class="sa-h">👤 <span>${escapeHtml(display)}${badge}</span></div>
      <div class="sa-tabs">
        <button class="sa-tab ${initialTab==='konto'?'on':''}" data-tab="konto">Konto</button>
        <button class="sa-tab ${initialTab==='mehr'?'on':''}" data-tab="mehr">Mehr</button>
      </div>
      <div id="saSettingsBody">${initialTab === 'mehr' ? mehrBody : kontoBody}</div>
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
        <div style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:4px;" id="devAccList">
          <div class="sa-info" style="padding:8px;">Lade Accounts…</div>
        </div>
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

    // Account-Liste rendern
    const listEl = box.querySelector('#devAccList');
    const errAcc = box.querySelector('#devAccErr');
    const renderAccounts = async () => {
      errAcc.textContent = '';
      try {
        const rows = await A().adminList(_devAuthCode);
        const now = Date.now();
        listEl.innerHTML = rows.map(r => {
          const lastSeen = r.last_seen_at ? Date.parse(r.last_seen_at) : 0;
          const isOnline = (now - lastSeen) < 5 * 60 * 1000;
          const role = r.role || '';
          return `<div style="display:flex;align-items:center;gap:8px;padding:8px;border-bottom:1px solid var(--border);">
            <span style="width:8px;height:8px;border-radius:50%;background:${isOnline ? '#5cf490' : '#666'};flex-shrink:0;"></span>
            <div style="flex:1;min-width:0;">
              <div style="font-weight:700;font-size:14px;">${escapeHtml(r.display_name)} <span style="color:var(--muted);font-weight:500;font-size:12px;">@${escapeHtml(r.username)}</span></div>
              <div class="sa-info" style="margin-top:0;">${role ? '· ' + role.toUpperCase() : ''}${isOnline ? ' · online' : ''}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;">
              <button class="sa-btn-link" data-role-user="${escapeHtml(r.username)}" data-role-set="support" style="background:rgba(124,92,252,.12);border:1px solid rgba(124,92,252,.3);color:var(--accent,#7c5cfc);font:inherit;font-size:11px;font-weight:700;padding:4px 8px;border-radius:6px;cursor:pointer;">+ Support</button>
              <button class="sa-btn-link" data-role-user="${escapeHtml(r.username)}" data-role-set="" style="background:transparent;border:1px solid var(--border);color:var(--muted);font:inherit;font-size:11px;font-weight:700;padding:4px 8px;border-radius:6px;cursor:pointer;">Keine</button>
            </div>
          </div>`;
        }).join('') || '<div class="sa-info" style="padding:8px;">Keine Accounts.</div>';
        listEl.querySelectorAll('[data-role-set]').forEach(b => b.addEventListener('click', async () => {
          const target = b.dataset.roleUser;
          const role = b.dataset.roleSet || null;
          if (!confirm('Rolle für "' + target + '" auf "' + (role || 'keine') + '" setzen?')) return;
          b.disabled = true;
          try { await A().adminSetRole(target, role, _devAuthCode); await renderAccounts(); }
          catch (e) { errAcc.textContent = e.message || String(e); }
          finally { b.disabled = false; }
        }));
      } catch (e) {
        errAcc.textContent = e.message || String(e);
      }
    };
    renderAccounts();

    box.querySelector('#devClose').addEventListener('click', () => { _devAuthCode = null; close(); });
  }

  function fmtMoney(cents) {
    cents = Math.floor(cents || 0);
    const eu = Math.floor(Math.abs(cents) / 100);
    return (cents < 0 ? '-' : '') + eu.toLocaleString('de-DE') + ' €';
  }
  function escapeHtml(s) {
    return String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  return { open, openLogin, openRegister, openSettings, openDev: openDevPanel, close };
})();
