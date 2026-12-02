/* Account-Verwaltung: Filter bleiben bei Aktualisierung erhalten, Details nur nach Admin-Auth.
 * Oben: Aktivität aller Spieler (Tages-Raster wie GitHub + Wochentag × Uhrzeit, admin/activity.js).
 * „Details“ öffnet ein Fenster (api.modal) mit Aktivität der Person, Rolle, Sperren und Löschen. */
window.SpioniroAdminAccounts = (function () {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const roles = { '': 'Spieler', verified: 'Beta-Tester', support: 'Verifiziert', dev: 'Admin / Dev' };
  const date = value => value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value)) : 'Noch nicht erfasst';
  function ago(value) {
    const ms = Date.now() - Date.parse(value);
    if (!Number.isFinite(ms)) return 'Noch nicht erfasst';
    if (ms < 60000) return 'gerade eben';
    if (ms < 3600000) return `vor ${Math.floor(ms / 60000)} Min.`;
    if (ms < 86400000) return `vor ${Math.floor(ms / 3600000)} Std.`;
    return `vor ${Math.floor(ms / 86400000)} Tagen`;
  }
  const banPills = a => [a.ban_name && 'Namensbann', a.ban_leaderboard && 'Bestenlisten-Bann'].filter(Boolean).map(t => ` · ${t}`).join('');
  const presence = a => a.locked ? 'Gesperrt' : !a.is_online ? 'Offline'
    : ({ AWAY: 'Abwesend', IN_GAME: 'Im Spiel', IN_LOBBY: 'In Lobby' }[a.presence_status] || 'Online');
  const money = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(cents || 0) / 100);
  let query = '', filter = 'all', sort = 'seen', selected = '', profile = null, seq = 0, api = null;
  const $ = id => document.getElementById(id);
  const facts = pairs => `<dl class="account-facts">${pairs.map(([k,v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;

  function render(data, actions) {
    api = actions;
    $('view-accounts').innerHTML = `
      <div class="toolbar account-toolbar">
        <input id="accountSearch" aria-label="Account suchen" placeholder="Name oder @Benutzername" value="${esc(query)}">
        <select id="accountFilter" aria-label="Accounts filtern">
          ${[['all','Alle Accounts'],['online','Online'],['offline','Offline'],['locked','Gesperrt'],['banned','Gebannt (irgendeine Art)'],['verified','Beta-Tester'],['support','Verifiziert'],['dev','Admins']].map(([v,l]) => `<option value="${v}"${filter === v ? ' selected' : ''}>${l}</option>`).join('')}
        </select>
        <select id="accountSort" aria-label="Accounts sortieren"><option value="seen"${sort === 'seen' ? ' selected' : ''}>Zuletzt aktiv</option><option value="created"${sort === 'created' ? ' selected' : ''}>Neueste Accounts</option><option value="name"${sort === 'name' ? ' selected' : ''}>Name A–Z</option></select>
        <button class="btn secondary" id="refreshAccounts">Aktualisieren</button>
      </div>
      <p class="note" id="accountCount"></p>
      <p class="error" id="accountLoadError">${esc(data.account_info_error || '')}</p>
      <div class="panel activity-panel" id="activityAll"></div>
      <div class="table-wrap"><table><thead><tr><th>Account</th><th>Rolle</th><th>Status / Spiel</th><th>Letzte Aktivität · Berlin</th><th>Erstellt · Berlin</th><th>Highscores / Guthaben</th><th>Verwaltung</th></tr></thead><tbody id="accountRows"></tbody></table></div>
      <p class="note">Online: Kontakt innerhalb von 90 Sekunden. Aktivitätsphasen und Rollenrechte stehen in den Details. Automatische Aktualisierung alle 15 Sekunden.</p>`;
    const paint = () => paintRows(data);
    $('accountSearch').oninput = e => { query = e.target.value; paint(); };
    $('accountFilter').onchange = e => { filter = e.target.value; paint(); };
    $('accountSort').onchange = e => { sort = e.target.value; paint(); };
    $('refreshAccounts').onclick = actions.reload;
    paint();
    paintActivityAll(data.overview);
  }
  function paintActivityAll(o) {
    const el = $('activityAll'), A = window.SpioniroAdminActivity;
    if (!el) return;
    if (!o || !A) { el.innerHTML = '<p class="note">Aktivität ist erst nach dem Server-Update verfügbar (89_admin_konsole.sql).</p>'; return; }
    el.innerHTML = `<div class="activity-cols"><section><h3>Aktivität aller Spieler · letzte 12 Monate</h3>${A.daysHtml(o.days, { players: true })}</section>
      <section><h3>Wann ist am meisten los?</h3>${A.heatHtml(o.heat, o.heat_weeks, { average: true })}</section></div>`;
  }
  function paintRows(data) {
    const q = query.toLowerCase().trim();
    const rows = (data.accounts || []).filter(a => (!q || `${a.username} ${a.display_name}`.toLowerCase().includes(q)) &&
      (filter === 'all' || (filter === 'online' ? a.is_online : filter === 'offline' ? !a.is_online : filter === 'locked' ? a.locked : filter === 'banned' ? (a.locked || a.ban_name || a.ban_leaderboard) : a.role === filter)));
    rows.sort((a,b) => sort === 'name' ? String(a.display_name || a.username).localeCompare(String(b.display_name || b.username),'de')
      : (Date.parse(b[sort === 'created' ? 'created_at' : 'last_seen_at']) || 0) - (Date.parse(a[sort === 'created' ? 'created_at' : 'last_seen_at']) || 0));
    $('accountCount').textContent = `${rows.length} von ${(data.accounts || []).length} Accounts · Stand: ${date(data.generated_at)}`;
    $('accountRows').innerHTML = rows.map(a => `<tr>
      <td><button type="button" class="account-name" data-account="${esc(a.username)}">${esc(a.display_name || a.username)}</button><br><span class="code meta">@${esc(a.username)}</span></td>
      <td><span class="pill">${esc(roles[a.role || ''] || a.role)}</span></td>
      <td class="${a.locked || a.ban_name || a.ban_leaderboard ? 'banned' : a.is_online ? 'live' : ''}">${esc(presence(a) + banPills(a))}${a.game_id ? `<br><span class="meta">${esc(a.game_id)}${a.lobby_id ? ' · ' + esc(a.lobby_id) : ''}</span>` : ''}</td>
      <td>${esc(date(a.last_seen_at))}<br><span class="meta">${esc(ago(a.last_seen_at))}</span></td>
      <td>${esc(date(a.created_at))}</td><td>${Number(a.highscore_count || 0)} Highscores<br><span class="meta">${esc(money(a.balance_cents))}</span></td>
      <td><button class="btn secondary small" type="button" data-account="${esc(a.username)}">Ansehen</button></td>
    </tr>`).join('') || '<tr><td colspan="7" class="empty">Keine passenden Accounts.</td></tr>';
    $('accountRows').querySelectorAll('[data-account]').forEach(b => b.onclick = () => loadDetail(b.dataset.account));
  }
  async function loadDetail(username) {
    const request = ++seq; selected = username; profile = null;
    if (!$('accountDetail')) api.modal(`<div id="accountDetail" class="account-detail" aria-live="polite"></div>`, closeDetail);
    $('accountDetail').textContent = `Lade @${username} …`;
    try {
      const [result, activity] = await Promise.all([
        api.rpc('admin_console_account_detail', { p_token: api.token, p_target_username: username }),
        api.rpc('admin_console_activity', { p_token: api.token, p_target_username: username }).catch(e => { if (api.handleError(e)) throw e; return null; }),
      ]);
      if (request !== seq || selected !== username || !$('accountDetail')) return;
      if (!result) throw new Error('Accountdetails sind nicht verfügbar.');
      profile = result; profile._activity = activity; paintDetail();
    } catch (e) {
      if (request !== seq) return;
      if (!api.handleError(e)) {
        $('accountDetail').innerHTML = `<p class="error">${esc(e.message)}</p><button class="btn secondary" id="accountDetailClose">Schließen</button>`;
        $('accountDetailClose').onclick = closeDetail;
      }
    }
  }
  function closeDetail() { ++seq; selected = ''; profile = null; api.closeModal(); }
  // ── Sperren & Bann ──────────────────────────────────────────────────────────
  // Drei Arten (Server: schema/77_account_bans.sql): Name sperren (Name wird zu „Player12345“, Account unbenutzbar
  // bis zur Namensänderung), Bestenlisten-Bann (alle Rekorde gelöscht, aus allen Listen ausgeblendet), komplette Sperre.
  const BANS = [
    { kind: 'name', flag: p => p.ban_name, label: 'Name sperren', off: 'Namensbann aufheben', cls: 'danger',
      text: 'Der Name wird zu „Player“ + Zufallszahl. Der Spieler muss einen neuen Namen wählen, sonst kann er den Account nicht benutzen. Beim Aufheben kommt der alte Name zurück.',
      confirmOn: n => `Name von @${n} sperren? Er heißt dann „Player…“ und muss den Namen ändern.`, confirmOff: n => `Namensbann von @${n} aufheben? Der alte Name kommt zurück.` },
    { kind: 'leaderboard', flag: p => p.ban_leaderboard, label: 'Bestenlisten-Bann', off: 'Bestenlisten-Bann aufheben', cls: 'danger',
      text: 'Löscht ALLE Rekorde (Profil, Casino, Suika, Block Boom, 2048, Turbo Rush, Geo, Daily-Ergebnisse …) und blendet den Account in jeder Bestenliste aus. Gelöschte Rekorde kommen nicht zurück.',
      confirmOn: n => `Bestenlisten-Bann für @${n}? ALLE Rekorde werden unwiderruflich gelöscht.`, confirmOff: n => `Bestenlisten-Bann von @${n} aufheben? (Gelöschte Rekorde bleiben gelöscht.)` },
    { kind: 'lock', flag: p => p.locked, label: 'Komplett sperren', off: 'Entsperren', cls: 'danger',
      text: 'Kein Login, kein Speichern, kein Spielen mit dem Account. Der Spieler sieht „Account gesperrt“ mit dem Grund.',
      confirmOn: n => `@${n} komplett sperren?`, confirmOff: n => `@${n} wieder entsperren?` },
  ];
  function banSection(p) {
    if (p.role === 'dev') return '<div class="account-role-editor"><strong>Sperren & Bann</strong><p class="note">Admin-Accounts können nicht gebannt werden.</p></div>';
    const active = BANS.filter(b => b.flag(p));
    return `<div class="account-role-editor account-bans"><strong>Sperren & Bann</strong>
      <p class="note">${active.length ? 'Aktiv: <b class="banned">' + active.map(b => esc(b.label)).join(' · ') + '</b>' + (p.ban_reason ? ' · Grund: „' + esc(p.ban_reason) + '“' : '') + (p.banned_by ? ' · von @' + esc(p.banned_by) + ' am ' + esc(date(p.banned_at)) : '') : 'Kein Bann aktiv.'}</p>
      <label for="banReason">Grund (wird dem Spieler angezeigt, optional)</label>
      <input id="banReason" maxlength="200" placeholder="z. B. Beleidigender Name / Cheating" autocomplete="off">
      <div class="account-ban-list">${BANS.map(b => {
        const on = !!b.flag(p);
        return `<div class="account-ban-row"><button class="btn ${on ? 'secondary' : b.cls}" type="button" data-ban="${b.kind}" data-on="${on ? 0 : 1}">${esc(on ? b.off : b.label)}</button><span class="meta">${esc(b.text)}</span></div>`;
      }).join('')}</div>
      <p class="error" id="banError" role="status"></p></div>`;
  }
  function wireBans(p) {
    document.querySelectorAll('#accountDetail [data-ban]').forEach(btn => btn.onclick = async () => {
      const def = BANS.find(b => b.kind === btn.dataset.ban), on = btn.dataset.on === '1';
      if (!def || !confirm((on ? def.confirmOn : def.confirmOff)(p.username))) return;
      const reason = ($('banReason') && $('banReason').value || '').trim();
      document.querySelectorAll('#accountDetail [data-ban]').forEach(b => { b.disabled = true; });
      $('banError').textContent = '';
      try {
        const res = await api.rpc('admin_console_set_account_ban', { p_token: api.token, p_target_username: p.username, p_kind: def.kind, p_on: on, p_reason: reason || null });
        const del = res && res.deleted ? Object.values(res.deleted).reduce((a, n) => a + Number(n || 0), 0) : 0;
        api.toast(on ? (def.kind === 'leaderboard' ? `Bestenlisten-Bann gesetzt · ${del} Einträge gelöscht` : def.kind === 'name' ? `Name gesperrt → ${res.display_name}` : 'Account gesperrt') : 'Bann aufgehoben');
        await api.reload(); loadDetail(p.username);
      } catch (e) {
        if (!api.handleError(e)) { $('banError').textContent = e.message || 'Bann konnte nicht gesetzt werden.'; document.querySelectorAll('#accountDetail [data-ban]').forEach(b => { b.disabled = false; }); }
      }
    });
  }
  function activitySection(p) {
    const A = window.SpioniroAdminActivity, a = p._activity;
    const phases = (p.activity || []).slice(0, 8).map(h => `<li><b>${esc(date(h.started_at))}</b> bis ${esc(date(h.last_seen_at))}${h.last_game_id ? ' · ' + esc(h.last_game_id) : ''}</li>`).join('');
    if (!A || !a) return `<div class="account-role-editor"><strong>Aktivität</strong><p class="note">Erst nach dem Server-Update verfügbar.</p></div>`;
    return `<div class="activity-cols account-activity"><section><h3>Online in den letzten 12 Monaten</h3>${A.daysHtml(a.days)}</section>
      <section><h3>Wann ist die Person online?</h3>${A.heatHtml(a.heat, a.heat_weeks)}</section></div>
      ${phases ? `<details class="note"><summary>Letzte Sitzungen</summary><ol class="account-timeline">${phases}</ol></details>` : ''}`;
  }
  // Endgültig löschen: Benutzername eintippen (Server prüft dasselbe noch einmal)
  function deleteSection(p) {
    if (p.role === 'dev') return '';
    return `<div class="account-role-editor account-delete"><strong>Account löschen</strong>
      <p class="note">Löscht den Account sofort und endgültig – mit Freunden, Rekorden, Belohnungen und Fortschritt. Das lässt sich nicht rückgängig machen.</p>
      <label for="deleteConfirm">Zur Bestätigung den Benutzernamen eintippen: <b class="code">${esc(p.username)}</b></label>
      <div class="row wrap"><input id="deleteConfirm" class="code grow" autocomplete="off" spellcheck="false"><button class="btn danger" type="button" id="deleteAccount" disabled>Endgültig löschen</button></div>
      <p class="error" id="deleteError" role="status"></p></div>`;
  }
  function wireDelete(p) {
    const input = $('deleteConfirm'), btn = $('deleteAccount');
    if (!input || !btn) return;
    input.oninput = () => { btn.disabled = input.value.trim().toLowerCase() !== p.username; };
    btn.onclick = async () => {
      if (!confirm(`@${p.username} jetzt endgültig löschen?`)) return;
      btn.disabled = true; $('deleteError').textContent = '';
      try {
        await api.rpc('admin_console_delete_account', { p_token: api.token, p_target_username: p.username, p_confirm: input.value.trim() });
        api.toast(`@${p.username} gelöscht`); closeDetail(); await api.reload();
      } catch (e) { if (!api.handleError(e)) { $('deleteError').textContent = e.message || 'Löschen fehlgeschlagen.'; btn.disabled = false; } }
    };
  }
  function paintDetail() {
    const p = profile, hs = Object.entries(p.highscores || {});
    $('accountDetail').innerHTML = `<div class="row wrap"><div class="grow"><h2>${esc(p.display_name || p.username)}</h2><span class="meta code">@${esc(p.username)} · ${esc(presence(p))}</span></div><button class="btn secondary" id="accountDetailRefresh" type="button">Details aktualisieren</button><button class="btn secondary" id="accountDetailClose" type="button">Schließen</button></div>
      ${facts([['Zuletzt aktiv',date(p.last_seen_at)],['Erstellt',date(p.created_at)],['Spiel / Lobby',p.game_id ? p.game_id + (p.lobby_id ? ' / ' + p.lobby_id : '') : 'Kein aktives Spiel'],['Guthaben',money(p.balance_cents)],['Name zuletzt geändert',date(p.last_name_change_at)],['Code zuletzt geändert',date(p.last_code_change_at)],['Profilbild zeichnen',p.can_draw_avatar ? 'Erlaubt' : 'Gesperrt'],['Alpha-Spiele',p.can_access_alpha ? 'Erlaubt' : 'Gesperrt']])}
      ${activitySection(p)}
      <div class="account-role-editor"><label for="accountRole">Rolle vergeben</label><div class="row wrap"><select id="accountRole">${Object.entries(roles).map(([v,l]) => `<option value="${v}"${(p.role || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select><button class="btn" type="button" id="accountRoleSave">Rolle speichern</button>${p.role === 'dev' ? '<span class="meta">Admin-Account vor Sperren geschützt</span>' : ''}</div>
        <p class="note">Beta-Tester: Beta-Spiele, Schach-Analyse und eigene Profilbilder – ohne sichtbares Abzeichen. Verifiziert: zusätzlich blauer Haken neben dem Namen und Alpha-Spiele. Admin / Dev: zusätzlich Verwaltung. Nur Admins können Rollen vergeben.</p><p class="error" id="accountRoleError" role="status"></p></div>
      ${banSection(p)}
      <div class="account-columns">
      <section><h3>Letzte Admin-Änderungen</h3><ol class="account-timeline">${(p.audit || []).map(h => `<li><b>${esc(date(h.created_at))}</b><br>@${esc(h.admin_username)} · ${esc(h.action)}</li>`).join('') || '<li>Keine Änderungen erfasst.</li>'}</ol><details><summary>Highscores (${hs.length})</summary>${facts(hs)}</details></section></div>
      ${deleteSection(p)}`;
    $('accountDetailClose').onclick = closeDetail;
    $('accountDetailRefresh').onclick = () => loadDetail(p.username);
    wireBans(p);
    wireDelete(p);
    $('accountRoleSave').onclick = async () => {
      const role = $('accountRole').value;
      if (role === (p.role || '')) return;
      const button = $('accountRoleSave'); button.disabled = true; $('accountRoleError').textContent = '';
      try {
        await api.rpc('admin_console_set_account_role', { p_token: api.token, p_target_username: p.username, p_role: role || null });
        api.toast('Rolle gespeichert');
        await api.reload(); loadDetail(p.username);
      } catch (e) { if (!api.handleError(e)) $('accountRoleError').textContent = e.message || 'Rolle konnte nicht gespeichert werden.'; }
      finally { if (button.isConnected) button.disabled = false; }
    };
  }
  return { render };
})();
