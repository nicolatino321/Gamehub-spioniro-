/**
 * leaderboard.js – GeoGuessr: Bestenliste (Alle / Freunde / Daily heute) im Zeilen-Design von Block Boom.
 *   const lb = GeoBoard.mount(element, { mode: 'best' | 'daily', getInfo, onLogin })
 *   lb.refresh(force) · lb.setScope(scope) · lb.invalidate()
 * getInfo() liefert { loggedIn }. Zeilen: Platz (Medaille 1–3), Avatar + Name (player-identity.js), Punkte,
 * darunter die Gesamtentfernung (Gleichstand-Regel: weniger Entfernung gewinnt).
 */
window.GeoBoard = (function () {
  'use strict';
  var MODES = {
    best: [{ id: 'global', label: 'Alle' }, { id: 'friends', label: 'Freunde' }],
    daily: [{ id: 'daily_friends', label: 'Freunde · Daily heute' }],
  };
  var isFriends = function (s) { return /friends$/.test(s); };
  var PAGE = 25;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var fmt = function (n) { return window.GeoLogic.formatPoints(n); };
  var dist = function (m) { return window.GeoLogic.formatDistance(m); };
  function identity(row) {
    var P = window.SpioniroPlayerIdentity;
    return P && P.render ? P.render(row, { link: true }) : esc(row.display_name || row.username || 'Spieler');
  }

  function mount(el, opts) {
    opts = opts || {};
    var SCOPES = MODES[opts.mode] || MODES.best;
    var scope = SCOPES[0].id;
    var cache = {};
    var loading = false, error = '';

    el.innerHTML =
      '<div class="gg-lb">' +
      '<div class="gg-lb-tabs" role="tablist" aria-label="Bestenliste">' +
      SCOPES.map(function (s) { return '<button type="button" role="tab" data-scope="' + s.id + '" aria-selected="false">' + esc(s.label) + '</button>'; }).join('') +
      '</div><div class="gg-lb-body" aria-live="polite"></div></div>';
    var tabs = el.querySelector('.gg-lb-tabs'), body = el.querySelector('.gg-lb-body');
    tabs.addEventListener('click', function (e) { var b = e.target.closest('[data-scope]'); if (b) setScope(b.getAttribute('data-scope')); });
    body.addEventListener('click', function (e) {
      if (e.target.closest('[data-more]')) load(true);
      if (e.target.closest('[data-login]')) opts.onLogin && opts.onLogin();
      if (e.target.closest('[data-retry]')) refresh(true);
    });

    function info() { return opts.getInfo ? opts.getInfo() : {}; }
    function setScope(s) {
      scope = s;
      tabs.querySelectorAll('[data-scope]').forEach(function (b) { var on = b.getAttribute('data-scope') === s; b.setAttribute('aria-selected', String(on)); b.classList.toggle('on', on); });
      refresh(false);
    }
    function refresh(force) {
      var c = cache[scope];
      if (force || !c || Date.now() - c.at > 30000) load(false); else render();
    }
    async function load(append) {
      var Net = window.GeoNet, s = scope, inf = info();
      if (isFriends(s) && !inf.loggedIn) { render(); return; }
      if (!Net) return;
      loading = true; error = ''; render();
      try {
        var prev = append && cache[s] ? cache[s] : null;
        var res = await Net.leaderboard(s, prev ? prev.rows.length : 0, PAGE);
        cache[s] = { rows: (prev ? prev.rows : []).concat(res.rows || []), me: res.me, total: res.total || 0, day: res.day, at: Date.now() };
      } catch (e) {
        error = e.offline ? 'offline' : 'error';
      }
      loading = false;
      if (scope === s) render();
    }

    function rowHtml(r, pinned) {
      var cls = 'gg-lb-row' + (r.rank <= 3 ? ' top top' + r.rank : '') + (r.me ? ' me' : '') + (pinned ? ' pinned' : '');
      var rank = r.rank <= 3 ? '<span class="gg-rank medal" title="Platz ' + r.rank + '">' + r.rank + '</span>' : '<span class="gg-rank">' + fmt(r.rank) + '</span>';
      return '<li class="' + cls + '">' + rank + '<span class="gg-lb-who">' + identity(r) + (r.me ? '<em class="gg-you">Du</em>' : '') +
        '</span><span class="gg-lb-score"><b>' + fmt(r.score) + '</b><small>' + esc(dist(r.distance_m)) + '</small></span></li>';
    }

    function render() {
      var inf = info(), html = '';
      tabs.querySelectorAll('[data-scope]').forEach(function (b) { var on = b.getAttribute('data-scope') === scope; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      if (isFriends(scope) && !inf.loggedIn) {
        body.innerHTML = '<div class="gg-lb-empty">' + ic('users') + '<p>Melde dich an, um Freunde zu sehen.</p><button type="button" class="gg-btn" data-login>Anmelden</button></div>';
        return;
      }
      var c = cache[scope];
      if (!c) {
        body.innerHTML = loading ? '<div class="gg-lb-loading"><span></span><span></span><span></span></div>'
          : error ? '<div class="gg-lb-empty"><p>' + (error === 'offline' ? 'Offline – Bestenliste nicht erreichbar.' : 'Bestenliste konnte nicht geladen werden.') + '</p><button type="button" class="gg-btn secondary" data-retry>Erneut versuchen</button></div>'
          : '';
        return;
      }
      if (!c.rows.length) {
        html += '<div class="gg-lb-empty">' + ic('trophy') + '<p>' + (isFriends(scope) ? 'Noch keine Ergebnisse von dir oder deinen Freunden.' : /^daily/.test(scope) ? 'Noch niemand fertig. Sei die Nummer 1!' : 'Noch keine Einträge.') + '</p></div>';
      } else {
        html += '<ol class="gg-lb-list">' + c.rows.map(function (r) { return rowHtml(r, false); }).join('') + '</ol>';
        if (c.rows.length < c.total) html += '<button type="button" class="gg-btn secondary gg-more" data-more' + (loading ? ' disabled' : '') + '>' + (loading ? 'Lädt…' : 'Mehr laden') + '</button>';
      }
      var meVisible = c.me && c.rows.some(function (r) { return r.me; });
      if (c.me && !meVisible) html += '<div class="gg-lb-mine"><ol class="gg-lb-list">' + rowHtml(c.me, true) + '</ol></div>';
      else if (!c.me && inf.loggedIn && c.rows.length) html += '<p class="gg-note gg-lb-mine-note">' + (/^daily/.test(scope) ? 'Spiel das Daily zu Ende, um hier zu erscheinen.' : 'Spiel eine gewertete Partie zu Ende.') + '</p>';
      else if (!inf.loggedIn && opts.loginNote !== false) html += '<p class="gg-note gg-lb-mine-note"><button type="button" class="gg-link" data-login>Anmelden</button> – dann zählen deine Punkte.</p>';
      body.innerHTML = html;
      var mine = body.querySelector('.gg-lb-row.me:not(.pinned)');
      if (mine && opts.scrollToMe !== false && body.scrollHeight > body.clientHeight) { try { mine.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
    }

    setScope(SCOPES[0].id);
    return { refresh: refresh, setScope: setScope, render: render, invalidate: function () { cache = {}; }, get scope() { return scope; } };
  }

  return { mount: mount };
})();
