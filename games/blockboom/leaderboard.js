/**
 * leaderboard.js – Block Boom: Bestenliste (Alle / Freunde) und Statistik-Ansicht.
 *   const lb = BlockBoomBoard.mount(element, { getInfo, onLogin })
 *   lb.refresh(force) · lb.setScope(scope)
 *   BlockBoomBoard.statsHtml(info) – Statistik-Kacheln (auch im Statistik-Dialog)
 * getInfo() liefert { loggedIn, player (Server: best, rank, players, stats), local (Gast-Statistik),
 *   current (laufende Partie: score, status), official }.
 */
window.BlockBoomBoard = (function () {
  'use strict';

  var SCOPES = [
    { id: 'global', label: 'Alle', icon: 'globe' },
    { id: 'friends', label: 'Freunde', icon: 'users' },
  ];
  var PAGE = 25;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('de-DE'); }
  function date(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }
  function duration(ms) {
    var m = Math.round((Number(ms) || 0) / 60000);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    return h + ' h ' + String(m % 60).padStart(2, '0') + ' min';
  }
  function identity(row) {
    var P = window.SpioniroPlayerIdentity;
    return P && P.render ? P.render(row) : esc(row.display_name || row.username || 'Spieler');
  }

  // ── Statistik ──────────────────────────────────────────────────────────────
  function statsHtml(info) {
    var p = info.player || null, s = (p && p.stats) || info.local || {};
    var best = p ? p.best : (info.local && info.local.best) || 0;
    var cur = info.current;
    var tiles = [
      ['crown', 'Highscore', fmt(best), p && p.best_at ? 'am ' + date(p.best_at) : ''],
      ['play', 'Aktuelle Partie', cur && cur.status === 'active' ? fmt(cur.score) : '–', cur && cur.status === 'active' ? (cur.official ? 'wird gewertet' : 'nur lokal') : 'keine laufende Partie'],
      ['gamepad', 'Gespielte Partien', fmt(s.games), ''],
      ['chart', 'Ø Punktzahl', fmt(s.avg_score), ''],
      ['coins', 'Punkte gesamt', fmt(s.total_score), ''],
      ['grid', 'Reihen & Spalten', fmt(s.lines), 'entfernt'],
      ['fire', 'Höchste Combo', s.max_combo ? '×' + s.max_combo : '–', ''],
      ['sparkle', 'Leer geräumt', fmt(s.perfects), 'Perfect Clears'],
      ['timer', 'Spielzeit', duration(s.play_ms), 'aktive Zeit'],
    ];
    if (p && p.rank) tiles.splice(1, 0, ['trophy', 'Globaler Rang', '#' + fmt(p.rank), 'von ' + fmt(p.players)]);
    return '<div class="bb-stats">' + tiles.map(function (t) {
      return '<div class="bb-stat"><span class="bb-stat-ic">' + ic(t[0]) + '</span><span class="bb-stat-lbl">' + esc(t[1]) +
        '</span><b>' + esc(t[2]) + '</b>' + (t[3] ? '<small>' + esc(t[3]) + '</small>' : '') + '</div>';
    }).join('') + '</div>' +
      (info.loggedIn ? '' : '<p class="bb-note">Gast-Statistik auf diesem Gerät. Mit Account werden Statistik und Spielstand dauerhaft gespeichert und geräteübergreifend fortgesetzt.</p>');
  }

  function mount(el, opts) {
    opts = opts || {};
    var scope = 'global';
    var cache = {};                 // scope → { rows, me, total, from, at }
    var loading = false, error = '';

    el.innerHTML =
      '<div class="bb-lb">' +
      '<div class="bb-lb-tabs" role="tablist" aria-label="Bestenliste">' +
      SCOPES.map(function (s) { return '<button type="button" role="tab" data-scope="' + s.id + '" aria-selected="false">' + esc(s.label) + '</button>'; }).join('') +
      '</div><div class="bb-lb-body" aria-live="polite"></div></div>';
    var tabs = el.querySelector('.bb-lb-tabs'), body = el.querySelector('.bb-lb-body');
    tabs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-scope]');
      if (b) setScope(b.getAttribute('data-scope'));
    });
    body.addEventListener('click', function (e) {
      if (e.target.closest('[data-more]')) load(true);
      if (e.target.closest('[data-login]')) opts.onLogin && opts.onLogin();
      if (e.target.closest('[data-retry]')) refresh(true);
    });

    function info() { return opts.getInfo ? opts.getInfo() : {}; }
    function setScope(s) {
      scope = s;
      tabs.querySelectorAll('[data-scope]').forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-scope') === s)); b.classList.toggle('on', b.getAttribute('data-scope') === s); });
      refresh(false);
    }
    function refresh(force) {
      var c = cache[scope];
      if (force || !c || Date.now() - c.at > 30000) load(false); else render();
    }
    async function load(append) {
      var Net = window.BlockBoomNet, s = scope, inf = info();
      if (s === 'friends' && !inf.loggedIn) { render(); return; }
      if (!Net) return;
      loading = true; error = ''; render();
      try {
        var prev = append && cache[s] ? cache[s] : null;
        var res = await Net.leaderboard(s, prev ? prev.rows.length : 0, PAGE);
        cache[s] = { rows: (prev ? prev.rows : []).concat(res.rows || []), me: res.me, total: res.total || 0, from: res.from, at: Date.now() };
      } catch (e) {
        error = e.offline ? 'offline' : 'error';
      }
      loading = false;
      if (scope === s) render();
    }

    function rowHtml(r, pinned) {
      var cls = 'bb-lb-row' + (r.rank <= 3 ? ' top top' + r.rank : '') + (r.me ? ' me' : '') + (pinned ? ' pinned' : '');
      var rank = r.rank <= 3 ? '<span class="bb-rank medal" title="Platz ' + r.rank + '">' + r.rank + '</span>' : '<span class="bb-rank">' + fmt(r.rank) + '</span>';
      var sub = [date(r.at), r.games ? fmt(r.games) + (r.games === 1 ? ' Partie' : ' Partien') : ''].filter(Boolean).join(' · ');
      return '<li class="' + cls + '">' + rank + '<span class="bb-lb-who">' + identity(r) + (r.me ? '<em class="bb-you">Du</em>' : '') +
        '</span><span class="bb-lb-score"><b>' + fmt(r.score) + '</b><small>' + esc(sub) + '</small></span></li>';
    }

    function render() {
      var inf = info(), html = '';
      tabs.querySelectorAll('[data-scope]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-scope') === scope); b.setAttribute('aria-selected', String(b.getAttribute('data-scope') === scope)); });
      if (scope === 'friends' && !inf.loggedIn) {
        body.innerHTML = '<div class="bb-lb-empty">' + ic('users') + '<p>Melde dich an, um dich mit deinen Freunden zu vergleichen.</p><button type="button" class="bb-btn" data-login>Anmelden</button></div>';
        return;
      }
      var c = cache[scope];
      if (!c) {
        body.innerHTML = loading ? '<div class="bb-lb-loading"><span></span><span></span><span></span></div>'
          : error ? '<div class="bb-lb-empty"><p>' + (error === 'offline' ? 'Offline – Bestenliste nicht erreichbar.' : 'Bestenliste konnte nicht geladen werden.') + '</p><button type="button" class="bb-btn secondary" data-retry>Erneut versuchen</button></div>'
          : '';
        return;
      }
      if (!c.rows.length) {
        html += '<div class="bb-lb-empty">' + ic('trophy') + '<p>' + (scope === 'friends' ? 'Noch keine Ergebnisse von dir oder deinen Freunden.' : 'Noch keine Einträge – sei die Nummer 1!') + '</p></div>';
      } else {
        html += '<ol class="bb-lb-list">' + c.rows.map(function (r) { return rowHtml(r, false); }).join('') + '</ol>';
        if (c.rows.length < c.total) html += '<button type="button" class="bb-btn secondary bb-more" data-more' + (loading ? ' disabled' : '') + '>' + (loading ? 'Lädt…' : 'Mehr laden') + '</button>';
      }
      var meVisible = c.me && c.rows.some(function (r) { return r.me; });
      if (c.me && !meVisible) html += '<div class="bb-lb-mine"><ol class="bb-lb-list">' + rowHtml(c.me, true) + '</ol></div>';
      else if (!c.me && inf.loggedIn && c.rows.length) html += '<p class="bb-note bb-lb-mine-note">Spiel eine gewertete Partie, um hier aufzutauchen.</p>';
      else if (!inf.loggedIn && opts.loginNote !== false) html += '<p class="bb-note bb-lb-mine-note"><button type="button" class="bb-link" data-login>Anmelden</button>, damit deine Punkte zählen.</p>';
      body.innerHTML = html;
      var mine = body.querySelector('.bb-lb-row.me:not(.pinned)');
      if (mine && opts.scrollToMe !== false && body.scrollHeight > body.clientHeight) {
        try { mine.scrollIntoView({ block: 'nearest' }); } catch (_) {}
      }
    }

    setScope('global');
    return { refresh: refresh, setScope: setScope, render: render, invalidate: function () { cache = {}; }, get scope() { return scope; } };
  }

  return { mount: mount, statsHtml: statsHtml, fmt: fmt };
})();
