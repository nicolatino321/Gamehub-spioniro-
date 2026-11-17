/**
 * leaderboard.js – Minesweeper: Bestenlisten und Statistik (Zeilen-Design wie 2048/Block Boom).
 *   const lb = MinesLB.mount(el, { onLogin })   lb.show(board)   board: beginner | intermediate | expert | duel_wins | duel_rate
 *   MinesLB.statsHtml({ loggedIn, server, local, select }) · MinesLB.bindStats(el)
 * Zeiten zählen nur aus gewerteten Einzelspielen (Server prüft jeden Zug), Duell-Listen ab dem ersten Sieg bzw. ab 5 Duellen.
 */
window.MinesLB = (function () {
  'use strict';
  var BOARDS = [
    { id: 'beginner', label: 'Anfänger' }, { id: 'intermediate', label: 'Mittel' }, { id: 'expert', label: 'Experte' },
    { id: 'duel_wins', label: 'Duell-Siege' }, { id: 'duel_rate', label: 'Siegquote' },
  ];
  var PAGE = 25;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var fmt = function (ms) { return window.MinesLogic.formatMs(ms); };
  var num = function (n) { return Math.round(Number(n) || 0).toLocaleString('de-DE'); };
  function loggedIn() { try { var a = window.SpioniroAccount; return !!(a && a.isLoggedIn && a.isLoggedIn()); } catch (_) { return false; } }
  function identity(row) {
    var P = window.SpioniroPlayerIdentity;
    return P && P.render ? P.render(row, { link: true }) : esc(row.display_name || row.username || 'Spieler');
  }
  function value(board, row) {
    if (board === 'duel_wins') return { v: num(row.value), s: num(row.games) + ' Duelle' };
    if (board === 'duel_rate') return { v: String(row.value).replace('.', ',') + ' %', s: num(row.wins) + ' / ' + num(row.games) + ' Duelle' };
    return { v: fmt(row.value) + ' s', s: num(row.wins) + ' Siege' };
  }
  function rowHtml(board, row) {
    var rk = Number(row.rank) || 0, top = rk >= 1 && rk <= 3, v = value(board, row);
    return '<li class="ms-lb-row' + (top ? ' top top' + rk : '') + (row.me ? ' me' : '') + '">' +
      '<span class="ms-rank' + (top ? ' medal' : '') + '">' + rk + '</span>' +
      '<span class="ms-lb-who">' + identity(row) + (row.me ? '<i class="ms-you">Du</i>' : '') + '</span>' +
      '<span class="ms-lb-score"><b>' + esc(v.v) + '</b><small>' + esc(v.s) + '</small></span></li>';
  }

  function mount(el, opts) {
    opts = opts || {};
    var board = 'beginner', scope = 'global', cache = {}, loading = false;
    el.innerHTML = '<div class="ms-lb">' +
      '<div class="ms-lb-tabs" role="tablist" aria-label="Bestenliste">' + BOARDS.map(function (b) { return '<button type="button" role="tab" data-board="' + b.id + '">' + esc(b.label) + '</button>'; }).join('') + '</div>' +
      '<div class="ms-lb-tabs scope" role="tablist" aria-label="Ansicht"><button type="button" role="tab" data-scope="global">Alle</button><button type="button" role="tab" data-scope="friends">Freunde</button></div>' +
      '<div class="ms-lb-body" aria-live="polite"></div></div>';
    var body = el.querySelector('.ms-lb-body');
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-board]'); if (b) { board = b.dataset.board; render(); load(false); return; }
      var s = e.target.closest('[data-scope]'); if (s) { scope = s.dataset.scope; render(); load(false); return; }
      if (e.target.closest('[data-more]')) { load(true); return; }
      if (e.target.closest('[data-login]') && opts.onLogin) opts.onLogin();
    });
    function key() { return board + ':' + scope; }
    function tabs() {
      el.querySelectorAll('[data-board]').forEach(function (b) { var on = b.dataset.board === board; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      el.querySelectorAll('[data-scope]').forEach(function (b) { var on = b.dataset.scope === scope; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    }
    function render(err) {
      tabs();
      if (scope === 'friends' && !loggedIn()) {
        body.innerHTML = '<div class="ms-lb-empty">' + ic('users') + '<span>Melde dich an, um die Zeiten deiner Freunde zu sehen.</span><button type="button" class="btn" data-login>Anmelden</button></div>';
        return;
      }
      var c = cache[key()];
      if (err) { body.innerHTML = '<div class="ms-lb-empty">' + ic('warning') + '<span>' + esc(err) + '</span></div>'; return; }
      if (!c) { body.innerHTML = '<div class="ms-loading"><span></span><span></span><span></span></div>'; return; }
      if (!c.rows.length) {
        body.innerHTML = '<div class="ms-lb-empty">' + ic('trophy') + '<span>' + (board.indexOf('duel') === 0 ? 'Noch keine Duelle gewertet.' : 'Noch keine Zeiten – sei die erste Person in dieser Liste!') + '</span></div>' + note();
        return;
      }
      var inList = c.rows.some(function (r) { return r.me; });
      body.innerHTML = '<ol class="ms-lb-list">' + c.rows.map(function (r) { return rowHtml(board, r); }).join('') + '</ol>' +
        (c.rows.length < c.total ? '<button type="button" class="btn secondary" data-more style="margin-top:10px">Mehr laden</button>' : '') +
        (c.me && !inList ? '<div class="ms-lb-mine"><ol class="ms-lb-list">' + rowHtml(board, c.me) + '</ol></div>' : '') + note();
    }
    function note() {
      if (!loggedIn()) return '<p class="ms-lb-note">Als Gast erscheinst du nicht in der Bestenliste. <button type="button" class="btn btn--sm" data-login>Anmelden</button></p>';
      if (board === 'duel_rate') return '<p class="ms-lb-note">Siegquote ab 5 gespielten Duellen.</p>';
      if (board.indexOf('duel') !== 0) return '<p class="ms-lb-note">Nur gewertete Einzelspiele – jeder Zug wird vom Server geprüft.</p>';
      return '';
    }
    async function load(more) {
      if (scope === 'friends' && !loggedIn()) return;
      var k = key(), c = cache[k];
      if (loading) return;
      if (c && !more && Date.now() - c.at < 30000) { render(); return; }
      if (!window.MinesNet.available()) { render('Bestenliste nicht verfügbar (kein Server konfiguriert).'); return; }
      loading = true;
      if (!more) render();
      try {
        var off = more && c ? c.rows.length : 0;
        var r = await window.MinesNet.leaderboard(board, scope, off, PAGE);
        var rows = more && c ? c.rows.concat(r.rows || []) : (r.rows || []);
        cache[k] = { rows: rows, me: r.me, total: r.total || 0, at: Date.now() };
        loading = false;
        if (k === key()) render();
      } catch (e) {
        loading = false;
        if (k === key()) render(e.offline ? 'Keine Verbindung zur Bestenliste.' : (e.message || 'Bestenliste konnte nicht geladen werden.'));
      }
    }
    return {
      show: function (b) { if (b && BOARDS.some(function (x) { return x.id === b; })) board = b; render(); load(false); },
      invalidate: function () { cache = {}; },
    };
  }

  // ── Statistik ──────────────────────────────────────────────────────────────
  var DIFF_TABS = [{ id: 'beginner', label: 'Anfänger' }, { id: 'intermediate', label: 'Mittel' }, { id: 'expert', label: 'Experte' }, { id: 'custom', label: 'Eigene' }];
  function tile(icon, label, val, sub) {
    return '<div class="ms-stat"><span class="ms-stat-ic">' + ic(icon) + '</span><span class="ms-stat-lbl">' + esc(label) + '</span><b>' + esc(val) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
  }
  function pane(id, info) {
    var s = id !== 'custom' && info.loggedIn ? (info.server && info.server[id]) || {} : null;
    var l = (info.local && info.local[id]) || {};
    var out = '';
    var block = function (x, title, ranked) {
      var games = x.games || 0, wins = x.wins || 0, losses = x.losses || 0;
      var avg = x.avg_ms != null ? x.avg_ms : (wins && x.total_win_ms ? Math.round(x.total_win_ms / wins) : null);
      return (title ? '<h3 class="ms-stats-h">' + esc(title) + '</h3>' : '') + '<div class="ms-stats">' +
        tile('crown', 'Bestzeit', x.best_ms != null ? fmt(x.best_ms) + ' s' : '–', ranked && x.rank ? 'Platz #' + num(x.rank) : '') +
        tile('timer', 'Ø Siegzeit', avg != null ? fmt(avg) + ' s' : '–', '') +
        tile('gamepad', 'Gespielt', num(games), 'Runden') +
        tile('trophy', 'Siege', num(wins), games ? Math.round(wins / games * 100) + ' % Siegquote' : '') +
        tile('bomb', 'Niederlagen', num(losses), '') +
        '</div>';
    };
    if (s) {
      out += block(s, 'Gewertet (Konto)', true);
      var dg = s.duel_games || 0;
      out += '<h3 class="ms-stats-h">Duelle</h3><div class="ms-stats">' +
        tile('users', 'Duelle', num(dg), '') +
        tile('trophy', 'Duell-Siege', num(s.duel_wins), dg ? Math.round((s.duel_wins || 0) / dg * 100) + ' % Siegquote' : '') +
        tile('sad', 'Niederlagen', num(s.duel_losses), (s.duel_draws ? num(s.duel_draws) + ' unentschieden' : '')) +
        tile('bolt', 'Schnellstes Duell', s.duel_best_ms != null ? fmt(s.duel_best_ms) + ' s' : '–', '') + '</div>';
      if (l.games) out += block(l, 'Nicht gewertet (dieses Gerät)', false);
    } else {
      out += block(l, id === 'custom' ? 'Eigene Felder (dieses Gerät)' : (info.loggedIn ? 'Dieses Gerät' : 'Gast-Statistik (dieses Gerät)'), false);
      if (!info.loggedIn) out += '<p class="ms-lb-note">Mit Konto werden deine Runden gewertet und dauerhaft in deinem Konto gespeichert.</p>';
    }
    return out;
  }
  function statsHtml(info) {
    var sel = DIFF_TABS.some(function (t) { return t.id === info.select; }) ? info.select : 'beginner';
    return '<div class="ms-lb-tabs ms-stats-tabs" role="tablist" aria-label="Schwierigkeit">' +
      DIFF_TABS.map(function (t) { return '<button type="button" role="tab" data-stab="' + t.id + '" class="' + (t.id === sel ? 'on' : '') + '" aria-selected="' + (t.id === sel) + '">' + esc(t.label) + '</button>'; }).join('') + '</div>' +
      DIFF_TABS.map(function (t) { return '<div class="ms-stats-pane' + (t.id === sel ? '' : ' hidden') + '" data-spane="' + t.id + '">' + pane(t.id, info) + '</div>'; }).join('');
  }
  function bindStats(el) {
    el.onclick = function (e) {
      var b = e.target.closest('[data-stab]'); if (!b) return;
      el.querySelectorAll('[data-stab]').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
      el.querySelectorAll('[data-spane]').forEach(function (p) { p.classList.toggle('hidden', p.dataset.spane !== b.dataset.stab); });
    };
  }

  return { mount: mount, statsHtml: statsHtml, bindStats: bindStats, BOARDS: BOARDS };
})();
