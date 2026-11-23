/**
 * feedback.js – Feedback-Knopf oben links auf der Startseite.
 *
 * Jeder kann kurz aufschreiben, was besser werden soll oder was noch einen Fehler hat. Das Feedback ist standardmäßig
 * ANONYM (es wird weder Name noch Konto gespeichert); wer möchte, schaltet „Meinen Namen mitsenden“ ein.
 * Developer-Konten (Admin) sehen im selben Fenster zusätzlich den Reiter „Eingegangen“ (neu/alle, gelesen, erledigt,
 * löschen); der Knopf zeigt ihnen die Zahl neuer Nachrichten. Dieselbe Liste gibt es in der Admin-Konsole (Tab „Feedback“).
 *
 *   Backend: supabase/schema/83_feedback.sql (feedback_submit / feedback_list / feedback_set_status / feedback_delete).
 *   Aufruf: <button id="hubFeedbackBtn"> auf der Seite genügt – feedback.js verdrahtet ihn selbst.
 *   window.SpioniroFeedback: open(), refreshCount()
 */
(function () {
  'use strict';
  if (window.SpioniroFeedback) return;
  var MAX = 1000;
  var KINDS = [['idea', 'Idee'], ['bug', 'Fehler'], ['other', 'Sonstiges']];
  var KIND_LABEL = { idea: 'Idee', bug: 'Fehler', other: 'Sonstiges' };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var icon = function (n) { return window.SpioniroIcons && window.SpioniroIcons.svg ? window.SpioniroIcons.svg(n) : ''; };
  var sfx = function (n) { try { window.SpioniroUI && window.SpioniroUI.sfx(n); } catch (_) {} };

  // ── Server ─────────────────────────────────────────────────────────────────
  function cfg() { var e = window.ENV || {}; return { url: e.SUPABASE_URL || window.SUPABASE_URL, key: e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY }; }
  async function rpc(name, args) {
    var c = cfg();
    if (!c.url || !c.key) throw new Error('Feedback ist gerade nicht erreichbar.');
    if (navigator.onLine === false) throw new Error('Keine Internetverbindung.');
    var res;
    try {
      res = await fetch(c.url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    } catch (_) { throw new Error('Keine Verbindung zum Server.'); }
    var text = await res.text().catch(function () { return ''; }), body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!res.ok) {
      var m = String((body && body.message) || '');
      if (res.status === 404 || /could not find the function|schema cache/i.test(m)) throw new Error('Feedback ist noch nicht eingerichtet – bitte später noch einmal versuchen.');
      if (/wrong code|account not found|account locked|name ban/i.test(m)) throw new Error('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
      throw new Error(m.replace(/^.*?:\s*(?=[A-ZÄÖÜ])/, '') || 'Das hat nicht geklappt.');
    }
    return body;
  }
  // Zufälliger Geräte-Schlüssel nur für die Spam-Bremse (der Server speichert nur einen Hash, ohne Bezug zum Eintrag).
  function clientKey() {
    var k = ''; try { k = localStorage.getItem('sp-feedback-client') || ''; } catch (_) {}
    if (k.length < 16) {
      var a = new Uint8Array(16); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.floor(Math.random() * 256); });
      k = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      try { localStorage.setItem('sp-feedback-client', k); } catch (_) {}
    }
    return k;
  }
  // ── Konto ──────────────────────────────────────────────────────────────────
  function acct() { return window.SpioniroAccount; }
  function loggedIn() { try { var a = acct(); return !!(a && a.isLoggedIn && a.isLoggedIn()); } catch (_) { return false; } }
  function isAdmin() { try { var a = acct(); return loggedIn() && a.getSnapshot && a.getSnapshot() && a.getSnapshot().role === 'dev'; } catch (_) { return false; } }
  function creds() { var a = acct(); return { p_username: a.getUsername(), p_code: a.getCode() }; }

  // ── Oberfläche ─────────────────────────────────────────────────────────────
  var css = '.fb-box{width:min(520px,calc(100vw - 24px));max-height:min(92dvh,720px);display:flex;flex-direction:column;gap:10px;overflow:hidden;padding:16px}' +
    '.fb-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.fb-head h2{margin:0;font:700 24px var(--c-font-display,Fredoka,sans-serif)}' +
    '.fb-x{width:40px;height:40px;border:3px solid var(--c-ink,#150f2b);border-radius:50%;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 22px/1 var(--c-font-display,sans-serif);cursor:pointer}' +
    '.fb-tabs{display:flex;gap:6px;padding:4px;border:3px solid var(--c-ink,#150f2b);border-radius:999px;background:var(--c-bg-2,#2a2150)}' +
    '.fb-tabs[hidden]{display:none}.fb-tabs button{flex:1;min-height:38px;border:0;border-radius:999px;background:transparent;color:var(--c-muted,#c8bdec);font:700 15px var(--c-font-display,sans-serif);cursor:pointer}' +
    '.fb-tabs button.on{background:var(--c-accent,#ff5fa2);color:var(--c-accent-ink,#2a0d1f);box-shadow:0 0 0 2.5px var(--c-ink,#150f2b)}' +
    '.fb-tabs b{display:inline-block;min-width:20px;margin-left:4px;padding:0 6px;border-radius:999px;background:#ff5a5f;color:#fff;font-size:12px;line-height:20px}.fb-tabs b:empty{display:none}' +
    '.fb-pane{display:flex;flex-direction:column;gap:10px;min-height:0;overflow:auto;overscroll-behavior:contain}.fb-pane[hidden]{display:none}' +
    '.fb-lead{margin:0;font-weight:800;color:var(--c-text,#fff7ea);line-height:1.4}' +
    '.fb-kinds{display:flex;gap:6px;flex-wrap:wrap}.fb-chip{min-height:40px;padding:0 14px;border:3px solid var(--c-ink,#150f2b);border-radius:999px;background:var(--c-surface-2,#4a3a86);color:var(--c-text,#fff7ea);font:700 14px var(--c-font-display,sans-serif);cursor:pointer;box-shadow:0 3px 0 var(--c-ink,#150f2b)}' +
    '.fb-chip.on{background:var(--c-yellow,#ffd23f);color:#3a2600}' +
    '.fb-text{width:100%;min-height:130px;max-height:36dvh;resize:vertical;padding:12px 14px;border:3px solid var(--c-ink,#150f2b);border-radius:16px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 16px/1.4 var(--c-font,Nunito,sans-serif);box-shadow:inset 0 3px 0 rgba(0,0,0,.08)}' +
    '.fb-meta{display:flex;justify-content:space-between;gap:10px;color:var(--c-muted,#c8bdec);font:800 12px var(--c-font,sans-serif)}' +
    '.fb-share{display:flex;align-items:center;gap:10px;padding:10px 12px;border:3px solid var(--c-ink,#150f2b);border-radius:16px;background:var(--c-surface-2,#4a3a86);font-weight:800;cursor:pointer}' +
    '.fb-share input{width:22px;height:22px;accent-color:var(--c-yellow,#ffd23f);flex:none}.fb-share.off{opacity:.6;cursor:default}.fb-share small{display:block;color:var(--c-muted,#c8bdec);font-size:12px;font-weight:700;line-height:1.3}' +
    '.fb-privacy{margin:0;color:var(--c-muted,#c8bdec);font-size:12.5px;font-weight:700;line-height:1.4}' +
    '.fb-msg{min-height:20px;margin:0;text-align:center;font-weight:800}.fb-msg.ok{color:var(--c-green,#3ddc84)}.fb-msg.err{color:var(--c-red,#ff5a5f)}' +
    '.fb-filter{display:flex;gap:6px;align-items:center}.fb-filter .grow{flex:1}.fb-item{display:grid;gap:6px;padding:10px 12px;border:3px solid var(--c-ink,#150f2b);border-radius:16px;background:var(--c-surface-2,#4a3a86)}' +
    '.fb-item.new{box-shadow:0 0 0 3px var(--c-yellow,#ffd23f)}.fb-item.done{opacity:.6}' +
    '.fb-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font:800 12px var(--c-font,sans-serif);color:var(--c-muted,#c8bdec)}' +
    '.fb-tag{padding:1px 9px;border:2px solid var(--c-ink,#150f2b);border-radius:999px;background:#fff7ea;color:#24183f;font:700 12px var(--c-font-display,sans-serif)}.fb-tag.bug{background:#ff5a5f;color:#fff}.fb-tag.idea{background:#ffd23f;color:#3a2600}' +
    '.fb-who{margin-left:auto;font-weight:800}.fb-who.anon{font-style:italic}' +
    '.fb-body{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-weight:700;line-height:1.45;color:var(--c-text,#fff7ea)}' +
    '.fb-acts{display:flex;gap:6px;flex-wrap:wrap}.fb-act{min-height:34px;padding:0 12px;border:2.5px solid var(--c-ink,#150f2b);border-radius:999px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 13px var(--c-font-display,sans-serif);cursor:pointer}.fb-act.del{background:#ff5a5f;color:#fff}' +
    '.fb-empty{padding:26px 10px;text-align:center;color:var(--c-muted,#c8bdec);font-weight:800}' +
    '#hubFeedbackBtn .fb-badge{position:absolute;right:-6px;top:-8px;min-width:22px;height:22px;padding:0 6px;border:2.5px solid var(--c-ink,#150f2b);border-radius:999px;background:#ff5a5f;color:#fff;font:700 12px/17px var(--c-font-display,sans-serif);text-align:center}#hubFeedbackBtn .fb-badge[hidden]{display:none}' +
    '@media (prefers-reduced-motion:reduce){.fb-box{animation:none}}';
  function ensureCss() { if ($('#fb-css')) return; var s = document.createElement('style'); s.id = 'fb-css'; s.textContent = css; document.head.appendChild(s); }

  var modal = null, kind = 'idea', busy = false, tab = 'write', filter = 'new', btn = null, lastFocus = null;
  function build() {
    if (modal) return;
    ensureCss();
    modal = document.createElement('div');
    modal.className = 'c-modal fb-modal'; modal.id = 'fbModal';
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-labelledby', 'fbTitle');
    modal.innerHTML =
      '<div class="c-modal-box c-panel fb-box">' +
        '<div class="fb-head"><h2 id="fbTitle">Feedback</h2><button type="button" class="fb-x" data-fb="close" aria-label="Schließen">×</button></div>' +
        '<div class="fb-tabs" role="tablist" hidden><button type="button" role="tab" class="on" data-fb-tab="write">Schreiben</button><button type="button" role="tab" data-fb-tab="inbox">Eingegangen <b id="fbNew"></b></button></div>' +
        '<section class="fb-pane" data-pane="write">' +
          '<p class="fb-lead">Was soll besser werden? Oder was hat noch einen Fehler? Schreib einfach los.</p>' +
          '<div class="fb-kinds" role="radiogroup" aria-label="Art des Feedbacks">' + KINDS.map(function (k) { return '<button type="button" class="fb-chip' + (k[0] === 'idea' ? ' on' : '') + '" role="radio" aria-checked="' + (k[0] === 'idea') + '" data-kind="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
          '<textarea class="fb-text" id="fbText" maxlength="' + MAX + '" placeholder="Dein Feedback …" aria-label="Dein Feedback"></textarea>' +
          '<div class="fb-meta"><span id="fbCount">0 / ' + MAX + '</span></div>' +
          '<label class="fb-share" id="fbShare"><input type="checkbox" id="fbShareBox"><span>Meinen Namen mitsenden<small id="fbShareNote"></small></span></label>' +
          '<p class="fb-privacy">Dein Feedback ist anonym: Es wird kein Name und kein Konto gespeichert – außer du schaltest „Meinen Namen mitsenden“ ein.</p>' +
          '<button type="button" class="c-btn c-btn--primary c-btn--block" id="fbSend" data-fb="send">Senden</button>' +
          '<p class="fb-msg" id="fbMsg" role="status" aria-live="polite"></p>' +
        '</section>' +
        '<section class="fb-pane" data-pane="inbox" hidden>' +
          '<div class="fb-filter"><button type="button" class="fb-chip on" data-filter="new">Neu</button><button type="button" class="fb-chip" data-filter="all">Alle</button><span class="grow"></span><button type="button" class="fb-act" data-fb="refresh">Aktualisieren</button></div>' +
          '<div id="fbList" aria-live="polite"></div>' +
        '</section>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', onClick);
    modal.addEventListener('input', function (e) { if (e.target.id === 'fbText') { $('#fbCount').textContent = e.target.value.length + ' / ' + MAX; msg(''); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal.classList.contains('is-open')) close(); });
  }
  function msg(t, cls) { var m = $('#fbMsg'); if (m) { m.textContent = t || ''; m.className = 'fb-msg' + (cls ? ' ' + cls : ''); } }
  function syncForm() {
    var li = loggedIn(), box = $('#fbShareBox'), lab = $('#fbShare');
    box.disabled = !li; if (!li) box.checked = false;
    lab.classList.toggle('off', !li);
    $('#fbShareNote').textContent = li ? 'Sonst bleibst du anonym.' : 'Dafür musst du angemeldet sein – ohne Anmeldung ist es immer anonym.';
    var admin = isAdmin();
    $('.fb-tabs', modal).hidden = !admin;
    if (!admin && tab !== 'write') setTab('write');
  }
  function setTab(t) {
    tab = t;
    modal.querySelectorAll('[data-fb-tab]').forEach(function (b) { var on = b.dataset.fbTab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    modal.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = p.dataset.pane !== t; });
    if (t === 'inbox') loadInbox();
  }
  function open() {
    build(); syncForm();
    lastFocus = document.activeElement;
    modal.classList.add('is-open');
    sfx('click');
    setTimeout(function () { var f = $('#fbText'); if (f && tab === 'write') try { f.focus({ preventScroll: true }); } catch (_) {} }, 80);
    if (isAdmin()) refreshCount();
  }
  function close() { if (!modal) return; modal.classList.remove('is-open'); try { lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true }); } catch (_) {} }

  function onClick(e) {
    if (e.target === modal) { close(); return; }
    var t = e.target.closest('[data-fb],[data-fb-tab],[data-kind],[data-filter],[data-act]');
    if (!t) return;
    if (t.dataset.fb === 'close') close();
    else if (t.dataset.fb === 'send') send();
    else if (t.dataset.fb === 'refresh') loadInbox();
    else if (t.dataset.fbTab) setTab(t.dataset.fbTab);
    else if (t.dataset.kind) { kind = t.dataset.kind; modal.querySelectorAll('[data-kind]').forEach(function (b) { var on = b === t; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); }
    else if (t.dataset.filter) { filter = t.dataset.filter; modal.querySelectorAll('[data-filter]').forEach(function (b) { b.classList.toggle('on', b === t); }); loadInbox(); }
    else if (t.dataset.act) act(t.dataset.act, Number(t.dataset.id));
  }

  async function send() {
    if (busy) return;
    var text = ($('#fbText').value || '').trim(), share = $('#fbShareBox').checked && loggedIn();
    if (text.length < 3) { msg('Schreib bitte etwas mehr.', 'err'); return; }
    busy = true; $('#fbSend').disabled = true; msg('Wird gesendet …');
    try {
      var args = { p_message: text, p_kind: kind, p_share_name: share, p_client: clientKey() };
      if (share) Object.assign(args, creds());
      await rpc('feedback_submit', args);
      $('#fbText').value = ''; $('#fbCount').textContent = '0 / ' + MAX;
      msg('Danke! Dein Feedback ist angekommen' + (share ? ' – mit deinem Namen.' : ' – anonym.'), 'ok');
      sfx('win');
      if (isAdmin()) refreshCount();
    } catch (e) { msg(e.message || 'Das hat nicht geklappt.', 'err'); sfx('error'); }
    busy = false; $('#fbSend').disabled = false;
  }

  // ── Eingegangen (nur Developer-Konten) ──
  var fmtDate = function (d) { try { return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }).format(new Date(d)); } catch (_) { return ''; } };
  function setCount(n) {
    var b = $('#fbNew'); if (b) b.textContent = n > 0 ? String(n) : '';
    var badge = btn && btn.querySelector('.fb-badge');
    if (badge) { badge.textContent = n > 99 ? '99+' : String(n); badge.hidden = !(n > 0); }
  }
  async function refreshCount() {
    if (!isAdmin()) { setCount(0); return; }
    try { var r = await rpc('feedback_list', Object.assign({ p_status: 'new', p_limit: 1 }, creds())); setCount(Number(r && r.new_count) || 0); } catch (_) {}
  }
  async function loadInbox() {
    var host = $('#fbList'); if (!host) return;
    if (!isAdmin()) { host.innerHTML = '<p class="fb-empty">Nur für Admins.</p>'; return; }
    host.innerHTML = '<p class="fb-empty">Wird geladen …</p>';
    try {
      var r = await rpc('feedback_list', Object.assign({ p_status: filter === 'new' ? 'new' : null, p_limit: 200 }, creds()));
      setCount(Number(r.new_count) || 0);
      var items = r.items || [];
      host.innerHTML = items.length ? items.map(function (i) {
        return '<article class="fb-item ' + esc(i.status) + '"><div class="fb-top"><span class="fb-tag ' + esc(i.kind) + '">' + esc(KIND_LABEL[i.kind] || i.kind) + '</span><span>' + esc(fmtDate(i.created_at)) + '</span>' +
          '<span class="fb-who' + (i.author_name ? '' : ' anon') + '">' + (i.author_name ? esc(i.author_name) : 'Anonym') + '</span></div>' +
          '<p class="fb-body">' + esc(i.message) + '</p>' +
          '<div class="fb-acts">' + (i.status !== 'read' ? '<button type="button" class="fb-act" data-act="read" data-id="' + i.id + '">Gelesen</button>' : '') +
          (i.status !== 'done' ? '<button type="button" class="fb-act" data-act="done" data-id="' + i.id + '">Erledigt</button>' : '') +
          (i.status !== 'new' ? '<button type="button" class="fb-act" data-act="new" data-id="' + i.id + '">Wieder neu</button>' : '') +
          '<button type="button" class="fb-act del" data-act="delete" data-id="' + i.id + '">Löschen</button></div></article>';
      }).join('') : '<p class="fb-empty">' + (filter === 'new' ? 'Keine neuen Nachrichten.' : 'Noch kein Feedback eingegangen.') + '</p>';
    } catch (e) { host.innerHTML = '<p class="fb-empty">' + esc(e.message || 'Konnte nicht geladen werden.') + '</p>'; }
  }
  async function act(a, id) {
    try {
      if (a === 'delete') {
        var ok = window.SpioniroUI && window.SpioniroUI.confirm ? await window.SpioniroUI.confirm({ title: 'Löschen?', text: 'Diese Nachricht wird endgültig gelöscht.', ok: 'Löschen', cancel: 'Abbrechen' }) : confirm('Diese Nachricht endgültig löschen?');
        if (!ok) return;
        await rpc('feedback_delete', Object.assign({ p_id: id }, creds()));
      } else await rpc('feedback_set_status', Object.assign({ p_id: id, p_status: a }, creds()));
      loadInbox();
    } catch (e) { var host = $('#fbList'); if (host) host.insertAdjacentHTML('afterbegin', '<p class="fb-msg err">' + esc(e.message || 'Fehlgeschlagen.') + '</p>'); }
  }

  // ── Knopf auf der Seite ──
  function bind() {
    btn = document.getElementById('hubFeedbackBtn');
    if (!btn || btn.dataset.fbBound) return;
    btn.dataset.fbBound = '1';
    if (!btn.querySelector('.fb-badge')) btn.insertAdjacentHTML('beforeend', '<span class="fb-badge" hidden aria-hidden="true">0</span>');
    ensureCss();
    btn.addEventListener('click', open);
    // Admin: Zahl neuer Nachrichten am Knopf, sobald das Konto geladen ist
    var tries = 0, iv = setInterval(function () {
      tries++;
      if (acct() && acct().onChange) { clearInterval(iv); acct().onChange(function () { refreshCount(); }); refreshCount(); }
      else if (tries > 60) clearInterval(iv);
    }, 250);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  window.SpioniroFeedback = { open: open, refreshCount: refreshCount };
})();
