/**
 * leaderboard.js – 2048: Bestenliste (Alle / Freunde, wie Block Boom) und Statistik-Ansicht.
 * Gleiches Zeilen-Design wie Block Boom; zusätzlich die höchste Kachel der Rekordpartie.
 *   const lb = G2048Board.mount(element, { getInfo, onLogin, loginNote })
 *   lb.refresh(force) · lb.setScope(scope) · lb.invalidate()
 *   G2048Board.statsHtml(info) – Statistik-Kacheln
 * getInfo() liefert { loggedIn, player (Server: best, best_tile, rank, players, stats), local (Gast-Statistik),
 *   current (laufende Partie: score, status, official) }.
 */
window.G2048Board = (function () {
  'use strict';

  var SCOPES = [
    { id: 'global', label: 'Alle' },
    { id: 'friends', label: 'Freunde' },
  ];
  var PAGE = 25;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('de-DE'); }
  function tile(e) { e = Number(e) || 0; return e ? fmt(Math.pow(2, e)) : '–'; }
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
    return P && P.render ? P.render(row, { link: true }) : esc(row.display_name || row.username || 'Spieler');
  }
  // Kleine Kachel in Spielfarbe (Klasse t-<Exponent>, Farben aus style.css)
  function tileChip(e) {
    e = Number(e) || 0;
    if (!e) return '';
    return '<span class="g2-chip t-' + Math.min(e, 17) + '" title="Höchste Kachel">' + tile(e) + '</span>';
  }

  // ── Statistik ──────────────────────────────────────────────────────────────
  function statsHtml(info) {
    var p = info.player || null, s = (p && p.stats) || info.local || {};
    var best = p ? p.best : (info.local && info.local.best) || 0;
    var cur = info.current;
    var tiles = [
      ['crown', 'Highscore', fmt(best), p && p.best_at ? 'am ' + date(p.best_at) : ''],
      ['play', 'Aktuelle Partie', cur && cur.status === 'active' ? fmt(cur.score) : '–', cur && cur.status === 'active' ? (cur.official ? 'wird gewertet' : 'nur lokal') : 'keine laufende Partie'],
      ['sparkle', 'Höchste Kachel', tile(s.max_tile), ''],
      ['trophy', '2048 erreicht', fmt(s.wins), s.wins == 1 ? 'Partie' : 'Partien'],
      ['gamepad', 'Gespielte Partien', fmt(s.games), ''],
      ['chart', 'Ø Punktzahl', fmt(s.avg_score), ''],
      ['coins', 'Punkte gesamt', fmt(s.total_score), ''],
      ['grid', 'Verschmelzungen', fmt(s.merges), ''],
      ['timer', 'Spielzeit', duration(s.play_ms), 'aktive Zeit'],
    ];
    if (p && p.rank) tiles.splice(1, 0, ['trophy', 'Globaler Rang', '#' + fmt(p.rank), 'von ' + fmt(p.players)]);
    return '<div class="g2-stats">' + tiles.map(function (t) {
      return '<div class="g2-stat"><span class="g2-stat-ic">' + ic(t[0]) + '</span><span class="g2-stat-lbl">' + esc(t[1]) +
        '</span><b>' + esc(t[2]) + '</b>' + (t[3] ? '<small>' + esc(t[3]) + '</small>' : '') + '</div>';
    }).join('') + '</div>' +
      (info.loggedIn ? '' : '<p class="g2-note">Gast-Statistik auf diesem Gerät. Mit Account werden Statistik und Spielstand dauerhaft gespeichert und geräteübergreifend fortgesetzt.</p>');
  }

  function mount(el, opts) {
    opts = opts || {};
    var scope = 'global';
    var cache = {};                 // scope → { rows, me, total, from, at }
    var loading = false, error = '';

    el.innerHTML =
      '<div class="g2-lb">' +
      '<div class="g2-lb-tabs" role="tablist" aria-label="Bestenliste">' +
      SCOPES.map(function (s) { return '<button type="button" role="tab" data-scope="' + s.id + '" aria-selected="false">' + esc(s.label) + '</button>'; }).join('') +
      '</div><div class="g2-lb-body" aria-live="polite"></div></div>';
    var tabs = el.querySelector('.g2-lb-tabs'), body = el.querySelector('.g2-lb-body');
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
    function setScope(s) { scope = s; refresh(false); }
    function refresh(force) {
      var c = cache[scope];
      if (force || !c || Date.now() - c.at > 30000) load(false); else render();
    }
    async function load(append) {
      var Net = window.G2048Net, s = scope, inf = info();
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
      var cls = 'g2-lb-row' + (r.rank <= 3 ? ' top top' + r.rank : '') + (r.me ? ' me' : '') + (pinned ? ' pinned' : '');
      var rank = r.rank <= 3 ? '<span class="g2-rank medal" title="Platz ' + r.rank + '">' + r.rank + '</span>' : '<span class="g2-rank">' + fmt(r.rank) + '</span>';
      return '<li class="' + cls + '">' + rank + '<span class="g2-lb-who">' + identity(r) + (r.me ? '<em class="g2-you">Du</em>' : '') +
        '</span><span class="g2-lb-score">' + tileChip(r.tile) + '<b>' + fmt(r.score) + '</b></span></li>';
    }

    function render() {
      var inf = info(), html = '';
      tabs.querySelectorAll('[data-scope]').forEach(function (b) { var on = b.getAttribute('data-scope') === scope; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      if (scope === 'friends' && !inf.loggedIn) {
        body.innerHTML = '<div class="g2-lb-empty">' + ic('users') + '<p>Melde dich an, um dich mit deinen Freunden zu vergleichen.</p><button type="button" class="g2-btn" data-login>Anmelden</button></div>';
        return;
      }
      var c = cache[scope];
      if (!c) {
        body.innerHTML = loading ? '<div class="g2-lb-loading"><span></span><span></span><span></span></div>'
          : error ? '<div class="g2-lb-empty"><p>' + (error === 'offline' ? 'Offline – Bestenliste nicht erreichbar.' : 'Bestenliste konnte nicht geladen werden.') + '</p><button type="button" class="g2-btn secondary" data-retry>Erneut versuchen</button></div>'
          : '';
        return;
      }
      if (!c.rows.length) {
        html += '<div class="g2-lb-empty">' + ic('trophy') + '<p>' + (scope === 'friends' ? 'Noch keine Ergebnisse von dir oder deinen Freunden.' : 'Noch keine Einträge – sei die Nummer 1!') + '</p></div>';
      } else {
        html += '<ol class="g2-lb-list">' + c.rows.map(function (r) { return rowHtml(r, false); }).join('') + '</ol>';
        if (c.rows.length < c.total) html += '<button type="button" class="g2-btn secondary g2-more" data-more' + (loading ? ' disabled' : '') + '>' + (loading ? 'Lädt…' : 'Mehr laden') + '</button>';
      }
      var meVisible = c.me && c.rows.some(function (r) { return r.me; });
      if (c.me && !meVisible) html += '<div class="g2-lb-mine"><ol class="g2-lb-list">' + rowHtml(c.me, true) + '</ol></div>';
      else if (!c.me && inf.loggedIn && c.rows.length) html += '<p class="g2-note">Spiel eine gewertete Partie, um hier aufzutauchen.</p>';
      else if (!inf.loggedIn && opts.loginNote !== false) html += '<p class="g2-note"><button type="button" class="g2-link" data-login>Anmelden</button>, damit deine Punkte zählen.</p>';
      body.innerHTML = html;
      var mine = body.querySelector('.g2-lb-row.me:not(.pinned)');
      if (mine && body.scrollHeight > body.clientHeight) { try { mine.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
    }

    setScope('global');
    return { refresh: refresh, setScope: setScope, render: render, invalidate: function () { cache = {}; }, get scope() { return scope; } };
  }

  return { mount: mount, statsHtml: statsHtml, fmt: fmt };
})();
