/**
 * game.js – Minesweeper: Bildschirme, Einzelspieler und die gemeinsame Spielfläche (auch fürs Duell, duel.js).
 *
 * Einzelspieler:
 *   • gewertet  – mit Konto und Verbindung, Anfänger/Mittel/Experte: jeder Zug läuft über den Server (mines_act),
 *                 die Minen kennt nur der Server. Bestzeiten/Statistik im Konto, Bestenliste.
 *   • lokal     – Gast, offline oder „Eigene“ Größe: gleiche Regeln (logic.js), Statistik auf diesem Gerät.
 * Spielfläche (session): Züge laufen nacheinander durch eine Warteschlange; Flaggen sind rein lokal und werden
 * beim Chording/Aufdecken mitgeschickt. Timer: Einzelspiel ab dem ersten Aufdecken, Duell ab dem gemeinsamen Start.
 *
 *   window.MinesApp – Schnittstelle für duel.js: begin(cfg), setView(view), board, helpers …
 */
(function () {
  'use strict';
  var L = window.MinesLogic, Net = window.MinesNet;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var UI = function () { return window.SpioniroUI; };
  var sfx = function (n) { try { UI() && UI().sfx && UI().sfx(n); } catch (_) {} };
  var buzz = function (p) { try { UI() && UI().buzz && UI().buzz(p); } catch (_) {} };
  var toast = function (t, ms) { try { UI() && UI().toast && UI().toast(t, ms); } catch (_) {} };
  var confetti = function (n) { try { UI() && UI().confetti && UI().confetti(n); } catch (_) {} };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var fmt = function (ms) { return L.formatMs(ms); };
  var pct = function (a, b) { return b > 0 ? Math.floor(a / b * 100) : 0; };
  function avatarHtml(name, avatar, cls) {
    var inner = UI() && UI().avatar && avatar ? UI().avatar(avatar, '') : '<span class="av-fallback">' + esc(String(name || '?').slice(0, 1).toUpperCase()) + '</span>';
    return '<span class="av ' + (cls || '') + '" aria-hidden="true">' + inner + '</span>';
  }
  function acc() { try { var a = window.SpioniroAccount; return a && a.isLoggedIn && a.isLoggedIn() ? a : null; } catch (_) { return null; } }

  var FACES = {
    smile: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="14" cy="16" r="2.6" fill="#150f2b"/><circle cx="26" cy="16" r="2.6" fill="#150f2b"/><path d="M12.5 24q7.5 7 15 0" fill="none" stroke="#150f2b" stroke-width="3" stroke-linecap="round"/></svg>',
    tense: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="14" cy="15.5" r="3" fill="#150f2b"/><circle cx="26" cy="15.5" r="3" fill="#150f2b"/><ellipse cx="20" cy="26.5" rx="3.6" ry="4.2" fill="#150f2b"/></svg>',
    cool: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 14h26v2.5l-2 5.5h-6.5l-2.5-5h-4l-2.5 5H9l-2-5.5z" fill="#150f2b"/><path d="M12.5 26q7.5 6 15 0" fill="none" stroke="#150f2b" stroke-width="3" stroke-linecap="round"/></svg>',
    dead: '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#150f2b" stroke-width="3" stroke-linecap="round"><path d="M10.5 12.5l6 6M16.5 12.5l-6 6M23.5 12.5l6 6M29.5 12.5l-6 6"/></g><path d="M13 29q7-6 14 0" fill="none" stroke="#150f2b" stroke-width="3" stroke-linecap="round"/></svg>',
  };
  var ART = '<svg viewBox="0 0 220 130" aria-hidden="true"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round">' +
    '<rect x="38" y="16" width="144" height="100" rx="16" fill="#2a2150"/>' +
    [0, 1, 2, 3, 4].map(function (c) { return [0, 1, 2].map(function (r) {
      var x = 50 + c * 25, y = 26 + r * 28, open = (r === 2 && c < 3) || (r === 1 && c < 2) || (r === 0 && c === 0);
      return '<rect x="' + x + '" y="' + y + '" width="21" height="24" rx="5" fill="' + (open ? '#f3ecff' : '#7462cf') + '" stroke-width="2.5"/>';
    }).join(''); }).join('') +
    '<text x="85.5" y="71" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="17" fill="#15803d" stroke="none" text-anchor="middle">2</text>' +
    '<text x="110.5" y="99" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="17" fill="#2563eb" stroke="none" text-anchor="middle">1</text>' +
    '<text x="60.5" y="43" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="17" fill="#2563eb" stroke="none" text-anchor="middle">1</text>' +
    '<g class="sm-bob"><path d="M138 30V8" stroke-width="4" stroke-linecap="round"/><path d="M140 9l22 8-22 8z" fill="#ff4d5e"/></g>' +
    '<g class="sm-bob2"><circle cx="176" cy="96" r="20" fill="#2a2046"/><path d="M176 66v8M176 118v8M146 96h8M198 96h8M155 75l6 6M191 111l6 6M155 117l6-6M191 81l6-6" stroke-linecap="round"/><circle cx="169" cy="89" r="5" fill="#fff" stroke="none" opacity=".8"/></g>' +
    '</g></svg>';

  // ── Einstellungen & lokale Statistik ───────────────────────────────────────
  var PREFS = 'sp-mines-prefs-v1', LOCAL = 'sp-mines-local-v1', FLAGS = 'sp-mines-flags:';
  function read(key, dflt) { try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? dflt : v; } catch (_) { return dflt; } }
  function write(key, v) { try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch (_) {} }
  var prefs = Object.assign({ diff: 'beginner', qdiff: 'beginner', custom: { w: 20, h: 12, m: 40 } }, read(PREFS, {}));
  function savePrefs() { write(PREFS, prefs); }
  function localStats() { return read(LOCAL, {}); }
  function addLocal(id, won, ms) {
    var all = localStats(), s = all[id] || { games: 0, wins: 0, losses: 0, best_ms: null, total_win_ms: 0 };
    s.games++;
    var record = false;
    if (won) { s.wins++; s.total_win_ms += ms; if (s.best_ms == null || ms < s.best_ms) { record = true; s.best_ms = ms; } }
    else s.losses++;
    all[id] = s; write(LOCAL, all);
    return record;
  }
  var profile = null;          // Server-Statistik (mines_profile), nur mit Konto
  async function loadProfile() {
    if (!Net.creds() || !Net.available()) { profile = null; return null; }
    try { profile = await Net.profile(); } catch (e) { if (e.auth) profile = null; }
    renderSoloDiffs();
    return profile;
  }
  function serverStat(id) { return profile && profile.stats && profile.stats[id] || null; }
  function bestOf(id) {
    var s = serverStat(id), l = localStats()[id];
    if (acc() && id !== 'custom') return s && s.best_ms != null ? s.best_ms : null;
    return l && l.best_ms != null ? l.best_ms : null;
  }

  // ── Ansichten ──────────────────────────────────────────────────────────────
  var app = $('app'), SCREENS = { menu: 'screenMenu', solo: 'screenSolo', queue: 'screenQueue', lobby: 'screenLobby', play: 'screenPlay', end: 'screenDuelEnd' };
  function setView(v) {
    app.dataset.view = v;
    Object.keys(SCREENS).forEach(function (k) { var el = $(SCREENS[k]); if (el) el.classList.toggle('hidden', k !== v); });
    document.documentElement.classList.toggle('ms-playing', v === 'play');
    if (v === 'play' && S) requestAnimationFrame(function () { board.relayout(false); });
    if (v !== 'play') try { window.scrollTo(0, 0); } catch (_) {}
  }
  function homeStatus(t, err) { var el = $('homeStatus'); if (!el) return; el.textContent = t || ''; el.className = 'status sm-status' + (err ? ' error' : ''); }

  // ── Dialoge ────────────────────────────────────────────────────────────────
  var lastFocus = null;
  function openDialog(id) {
    var el = $(id); if (!el) return;
    lastFocus = document.activeElement;
    el.classList.remove('hidden');
    requestAnimationFrame(function () { el.classList.add('on'); var f = el.querySelector('[data-autofocus]'); if (f) try { f.focus({ preventScroll: true }); } catch (_) {} });
  }
  function closeDialog(id) {
    var el = $(id); if (!el || el.classList.contains('hidden')) return;
    el.classList.remove('on');
    setTimeout(function () { el.classList.add('hidden'); }, 180);
    try { lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true }); } catch (_) {}
  }
  function anyDialog() { return Array.prototype.some.call(document.querySelectorAll('.ms-overlay'), function (d) { return !d.classList.contains('hidden'); }); }

  // ── Spielfläche ────────────────────────────────────────────────────────────
  var S = null;                // laufende Sitzung
  var mode = 'reveal';
  var board = window.MinesBoard.create($('view'), {
    canPress: function () { return canAct(); },
    primary: function (i, src) {
      if (!canAct()) return;
      if (board.isOpen(i)) { if (src !== 'mouse') chord(i, src); return; }
      if (mode === 'flag') toggleFlag(i); else reveal(i);
    },
    secondary: function (i, src) {
      if (!canAct()) return;
      if (src === 'long' && mode === 'flag') { if (!board.isOpen(i)) reveal(i); return; }
      if (!board.isOpen(i)) toggleFlag(i);
    },
    chord: function (i, src) { if (canAct()) chord(i, src); },
    onZoom: function () { zoomButtons(); },
  });
  function canAct() { return !!S && !S.locked && (S.status === 'ready' || S.status === 'playing') && !anyDialog(); }

  function setMode(m) {
    mode = m;
    $('modeReveal').classList.toggle('is-on', m === 'reveal'); $('modeReveal').setAttribute('aria-checked', String(m === 'reveal'));
    $('modeFlag').classList.toggle('is-on', m === 'flag'); $('modeFlag').setAttribute('aria-checked', String(m === 'flag'));
    helpLine();
  }
  function helpLine() {
    var touch = false; try { touch = matchMedia('(pointer: coarse)').matches; } catch (_) {}
    $('helpLine').textContent = touch
      ? (mode === 'flag' ? 'Tippen: Flagge · lange drücken: aufdecken · Zahl antippen: Chording' : 'Tippen: aufdecken · lange drücken: Flagge · Zahl antippen: Chording')
      : (mode === 'flag' ? 'Klick: Flagge · Rechtsklick: Flagge · Doppel-/Mittelklick auf Zahl: Chording' : 'Linksklick: aufdecken · Rechtsklick: Flagge · Doppel-/Mittelklick auf Zahl: Chording');
  }
  function zoomButtons() {
    var z = board.zoomInfo();
    $('zoomFit').disabled = Math.abs(z.scale - z.fit) < 0.01;
  }
  function face(kind) { $('faceIc').innerHTML = FACES[kind] || FACES.smile; }
  function counter() {
    if (!S) return;
    var left = S.diff.m - S.flags.size;
    $('mineCount').textContent = String(left);
    $('mineCount').parentNode.classList.toggle('neg', left < 0);
  }
  function elapsed() {
    if (!S) return 0;
    if (S.clock) return Math.max(0, S.clock());
    if (!S.started) return S.base || 0;
    return (S.base || 0) + (performance.now() - S.t0);
  }
  var raf = 0;
  function tick() {
    raf = 0;
    if (!S) return;
    var running = S.status === 'playing' && (S.started || S.clock) && !S.locked;
    var ms = S.final != null ? S.final : running ? elapsed() : (S.clock && S.locked ? 0 : elapsed());
    $('timeValue').textContent = fmt(ms);
    if (S.limitMs) $('timeValue').parentNode.classList.toggle('is-warn', running && S.limitMs - ms < 30000);
    if (running) raf = requestAnimationFrame(tick);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(tick); }

  function flagKey() { return S && S.runRef ? FLAGS + S.runRef.id : null; }
  function saveFlags() { var k = flagKey(); if (k) try { sessionStorage.setItem(k, JSON.stringify(Array.from(S.flags))); } catch (_) {} }
  function loadFlags() { var k = flagKey(); if (!k) return []; try { return JSON.parse(sessionStorage.getItem(k) || '[]') || []; } catch (_) { return []; } }

  /**
   * Neue Sitzung. cfg: { kind: 'solo'|'duel', diff: {id,label,w,h,m}, engine: { act(action, cell, flags, ms) }, official, runRef,
   *   cells (bereits offen), base (ms bei Wiederaufnahme), started, clock() (Duell: ms seit Start), locked, limitMs,
   *   onResult(res, sess), onFinish(res, sess), focus (Feld zentrieren) }
   */
  function begin(cfg) {
    if (S) S.dead = true;
    closeDialog('soloEnd');
    S = Object.assign({ status: cfg.started ? 'playing' : 'ready', flags: new Set(), queue: [], busy: false, revealed: 0, final: null, dead: false }, cfg);
    S.safe_total = cfg.diff.w * cfg.diff.h - cfg.diff.m;
    board.setup(cfg.diff.w, cfg.diff.h);
    var grid = $('grid');
    grid.classList.remove('is-done', 'is-won', 'is-lost');
    grid.classList.toggle('is-locked', !!cfg.locked);
    loadFlags().forEach(function (i) { S.flags.add(i); board.setFlag(i, true); });
    if (cfg.cells && cfg.cells.length) { board.open(cfg.cells, null); S.revealed = cfg.cells.length; }
    if (S.started && !S.clock) S.t0 = performance.now();
    $('unofficialTag').classList.toggle('hidden', !!cfg.official || cfg.kind === 'duel');
    $('unofficialTag').textContent = cfg.diff.id === 'custom' ? 'eigenes Feld · nicht gewertet' : 'nicht gewertet';
    $('btnFace').disabled = cfg.kind === 'duel';
    $('btnFace').setAttribute('aria-label', cfg.kind === 'duel' ? 'Duell' : 'Neue Runde');
    face('smile'); counter(); setMode('reveal');
    $('timeValue').textContent = fmt(cfg.base || 0);
    setView('play');
    if (cfg.focus != null) setTimeout(function () { if (S && board.zoomInfo().pannable) board.focusCell(cfg.focus); }, 60);
    hintPan();
    kick();
    return S;
  }
  function hintPan() {
    setTimeout(function () {
      var z = board.zoomInfo(), h = $('panHint');
      if (!z.pannable) { h.classList.add('hidden'); return; }
      var touch = false; try { touch = matchMedia('(pointer: coarse)').matches; } catch (_) {}
      h.textContent = touch ? 'Zwei Finger: zoomen · ein Finger: verschieben' : 'Ziehen: verschieben · Strg + Mausrad: zoomen';
      h.classList.remove('hidden'); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = '';
      setTimeout(function () { h.classList.add('hidden'); }, 4600);
    }, 120);
  }
  function unlock() { if (!S) return; S.locked = false; $('grid').classList.remove('is-locked'); kick(); }

  function toggleFlag(i) {
    if (!S || board.isOpen(i)) return;
    var on = !S.flags.has(i);
    if (on) S.flags.add(i); else S.flags.delete(i);
    board.setFlag(i, on);
    sfx(on ? 'pop' : 'click'); buzz(on ? 14 : 6);
    counter(); saveFlags();
  }
  function reveal(i) {
    if (S.flags.has(i) || board.isOpen(i)) return;
    if (S.status === 'ready') { S.status = 'playing'; S.started = true; S.t0 = performance.now(); S.base = 0; kick(); }
    face('tense'); setTimeout(function () { if (S && S.status === 'playing') face('smile'); }, 220);
    enqueue('reveal', i);
  }
  function chord(i, src) {
    var n = board.num(i);
    if (!(n > 0)) return;
    // Schutz vor ungewolltem Chording direkt nach dem Aufdecken (Doppelklick/Doppeltipp auf ein verdecktes Feld)
    if (performance.now() - board.openedAt(i) < 400) return;
    var nb = board.nbrs(i), flags = 0, hidden = 0;
    nb.forEach(function (q) { if (!board.isOpen(q)) { if (S.flags.has(q)) flags++; else hidden++; } });
    if (!hidden) return;
    if (flags !== n) { if (src !== 'mouse') buzz(8); return; }
    enqueue('chord', i);
  }
  function enqueue(action, cell) {
    if (S.queue.some(function (q) { return q.action === action && q.cell === cell; })) return;
    S.queue.push({ action: action, cell: cell, ms: elapsed() });
    if (action === 'reveal') board.setPending(cell, true);
    process();
  }
  async function process() {
    var sess = S;
    if (!sess || sess.busy) return;
    sess.busy = true;
    while (sess.queue.length && !sess.dead && sess.status === 'playing') {
      var q = sess.queue.shift();
      if (q.action === 'reveal' && (board.isOpen(q.cell) || sess.flags.has(q.cell))) { board.setPending(q.cell, false); continue; }
      var res;
      try { res = await sess.engine.act(q.action, q.cell, Array.from(sess.flags), q.ms); }
      catch (e) {
        if (sess.dead) return;
        board.setPending(q.cell, false);
        sess.queue.forEach(function (x) { board.setPending(x.cell, false); });
        sess.queue.length = 0;
        actError(e, sess);
        break;
      }
      if (sess.dead) return;
      board.setPending(q.cell, false);
      applyResult(res, q, sess);
    }
    sess.busy = false;
  }
  function actError(e, sess) {
    sfx('error');
    if (sess.onError && sess.onError(e)) return;
    toast(e.offline ? 'Keine Verbindung – Zug nicht gesendet. Bitte erneut tippen.' : (e.message || 'Zug fehlgeschlagen.'), 3200);
  }
  function applyResult(res, q, sess) {
    var cells = res.cells || [];
    if (cells.length) {
      board.open(cells, q.cell);
      cells.forEach(function (c) { sess.flags.delete(c[0]); });
      sess.revealed = res.revealed != null ? res.revealed : sess.revealed + cells.length;
      sfx(cells.length > 12 ? 'whoosh' : 'flip');
      counter(); saveFlags();
    }
    if (res.revealed != null) sess.revealed = res.revealed;
    if (sess.onResult) sess.onResult(res, sess);
    if (res.status === 'won' || res.status === 'lost') finish(res, q, sess);
    else if (res.status && res.status !== 'playing' && res.status !== 'ready' && sess.kind === 'duel') end(res.status, res.mines, null, sess);
  }
  // Eigene Runde vorbei (gewonnen/Mine). Duell: Ergebnis liefert duel.js.
  function finish(res, q, sess) {
    var won = res.status === 'won';
    sess.status = res.status;
    sess.final = won ? (res.official_ms != null ? res.official_ms : q.ms) : elapsed();
    sess.queue.length = 0;
    tick();
    end(res.status, res.mines, res.hit, sess);
    if (won) { sfx('win'); buzz([20, 40, 20]); } else { sfx('lose'); buzz([60, 40, 90]); }
    if (sess.onFinish) { sess.onFinish(res, sess); return; }
    soloFinished(res, sess);
  }
  // Brett in den Endzustand (auch für Duell-Ende durch Zeit/Aufgabe)
  function end(status, mines, hit, sess) {
    sess = sess || S;
    if (!sess) return;
    if (sess.status === 'playing' || sess.status === 'ready') sess.status = status;
    if (sess.final == null) sess.final = elapsed();
    var won = status === 'won';
    if (mines) board.showMines(mines, hit, won);
    var grid = $('grid');
    grid.classList.add('is-done'); grid.classList.toggle('is-won', won); grid.classList.toggle('is-lost', status === 'lost');
    face(won ? 'cool' : status === 'lost' ? 'dead' : 'smile');
    if (won) { sess.flags = new Set(mines || []); counter(); }
    try { sessionStorage.removeItem(flagKey()); } catch (_) {}
    tick();
  }

  // ── Einzelspieler ──────────────────────────────────────────────────────────
  function diffOf(id) {
    if (id === 'custom') return L.custom(prefs.custom.w, prefs.custom.h, prefs.custom.m);
    return L.DIFFS[id] || L.DIFFS.beginner;
  }
  function localEngine(d) {
    var run = new L.LocalRun({ w: d.w, h: d.h, m: d.m });
    return { act: function (a, c, f) { return Promise.resolve(run.act(a, c, f)); } };
  }
  function remoteEngine(ref) { return { act: function (a, c, f, ms) { return Net.act(ref, a, c, f, ms); } }; }
  var starting = false;
  async function startSolo(id, opts) {
    opts = opts || {};
    if (starting) return;
    var d = diffOf(id);
    if (id !== 'custom') { prefs.diff = id; savePrefs(); }
    var engine = null, ref = null, official = false;
    if (id !== 'custom' && Net.creds() && Net.available() && navigator.onLine !== false) {
      starting = true; $('soloStart').disabled = true;
      try {
        var run = await Net.soloStart(id);
        ref = { id: run.id, token: run.token }; engine = remoteEngine(ref); official = true;
        if (profile) profile.solo = run;
      } catch (e) {
        if (e.auth) toast(e.message, 3200);
        else toast('Server nicht erreichbar – diese Runde wird nicht gewertet.', 3200);
      } finally { starting = false; $('soloStart').disabled = false; }
    }
    if (!engine) engine = localEngine(d);
    begin({ kind: 'solo', diff: d, engine: engine, official: official, runRef: ref });
  }
  async function resumeSolo(run) {
    try {
      var st = await Net.runState(run);
      if (st.status !== 'playing') { if (profile) profile.solo = null; return startSolo(st.difficulty); }
      var d = L.DIFFS[st.difficulty];
      begin({ kind: 'solo', diff: d, engine: remoteEngine(run), official: true, runRef: { id: run.id, token: run.token },
        cells: st.cells, base: st.elapsed_ms, started: true });
      toast('Runde fortgesetzt – die Zeit lief weiter.', 2600);
    } catch (e) { toast(e.message || 'Fortsetzen nicht möglich.', 3000); startSolo(prefs.diff); }
  }
  async function newRound() {
    if (!S || S.kind !== 'solo') return startSolo(prefs.diff);
    if (S.official && S.status === 'playing' && S.revealed > 0) {
      var ok = UI() && UI().confirm ? await UI().confirm({ title: 'Neue Runde?', text: 'Die laufende Runde wird abgebrochen und zählt als verloren.', ok: 'Neue Runde', cancel: 'Weiterspielen' }) : true;
      if (!ok) return;
    }
    startSolo(S.diff.id === 'custom' ? 'custom' : S.diff.id);
  }

  function soloFinished(res, sess) {
    var won = res.status === 'won', id = sess.diff.id, record = false, ms = sess.final;
    if (sess.official) {
      record = !!res.record;
      loadProfile().then(function () { fillSoloEnd(sess, won, ms, record); });
    } else record = addLocal(id, won, won ? ms : 0);
    if (won && (record || sess.official)) setTimeout(function () { confetti(record ? 110 : 60); }, 250);
    fillSoloEnd(sess, won, ms, record);
    setTimeout(function () { if (S === sess) openDialog('soloEnd'); }, won ? 650 : 1100);
  }
  function fillSoloEnd(sess, won, ms, record) {
    var id = sess.diff.id, card = $('soloEndCard');
    card.classList.toggle('lost', !won); card.classList.toggle('record', won && record);
    $('soloEndIc').innerHTML = ic(won ? (record ? 'crown' : 'trophy') : 'bomb');
    $('soloEndTitle').textContent = won ? (record ? 'Neuer Rekord!' : 'Geschafft!') : 'Boom!';
    $('soloEndTime').textContent = won ? fmt(ms) + ' s' : pct(sess.revealed, sess.safe_total) + ' % geschafft';
    var s = sess.official ? serverStat(id) : localStats()[id];
    var best = s && s.best_ms != null ? s.best_ms : null;
    var sub = [];
    sub.push(esc(sess.diff.label) + ' · ' + sess.diff.w + ' × ' + sess.diff.h + ' · ' + sess.diff.m + (sess.diff.m === 1 ? ' Mine' : ' Minen'));
    if (won && !record && best != null) sub.push('Bestzeit: <b>' + fmt(best) + ' s</b>');
    if (!won) sub.push('Zeit: ' + fmt(ms) + ' s');
    if (sess.official && s && s.rank) sub.push('Platz <b>#' + s.rank + '</b> in der Bestenliste');
    if (!sess.official) sub.push(id === 'custom' ? 'Eigenes Feld – nicht gewertet.' : acc() ? 'Ohne Serververbindung gespielt – nicht gewertet.' : 'Als Gast gespielt – melde dich an, damit deine Zeiten in die Bestenliste kommen.');
    $('soloEndSub').innerHTML = sub.join('<br>');
    var games = s ? s.games : 0, wins = s ? s.wins : 0;
    $('soloEndStats').innerHTML = [['Spiele', games], ['Siege', wins], ['Quote', games ? pct(wins, games) + ' %' : '–'], ['Bestzeit', best != null ? fmt(best) : '–']]
      .map(function (x) { return '<div><b>' + esc(x[1]) + '</b><small>' + esc(x[0]) + '</small></div>'; }).join('');
  }

  // Schwierigkeits-Kacheln
  function miniGrid(w, h) {
    var cols = Math.min(6, w), rows = Math.min(6, h), out = '';
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) out += '<i class="' + ((r + c) % 3 === 0 ? 'o' : '') + '"></i>';
    return '<span class="ms-diff-mini" style="grid-template-columns:repeat(' + cols + ',1fr)" aria-hidden="true">' + out + '</span>';
  }
  function diffTile(id, d, sel, withBest) {
    var best = withBest ? bestOf(id) : null;
    return '<button type="button" class="ms-diff" role="radio" aria-checked="' + (sel ? 'true' : 'false') + '" data-diff="' + id + '">' +
      miniGrid(d.w, d.h) + '<b>' + esc(d.label) + '</b><small>' + (id === 'custom' ? 'Größe & Minen frei' : d.w + ' × ' + d.h + ' · ' + d.m + ' Minen') + '</small>' +
      (best != null ? '<span class="ms-diff-best">' + ic('crown') + fmt(best) + '</span>' : '') + '</button>';
  }
  function renderSoloDiffs() {
    var html = L.ORDER.map(function (id) { return diffTile(id, L.DIFFS[id], prefs.diff === id, true); }).join('') +
      diffTile('custom', { label: 'Eigene', w: prefs.custom.w, h: prefs.custom.h, m: prefs.custom.m }, prefs.diff === 'custom', true);
    $('soloDiffs').innerHTML = html;
    $('customPanel').classList.toggle('hidden', prefs.diff !== 'custom');
    $('cW').value = prefs.custom.w; $('cH').value = prefs.custom.h; $('cM').value = prefs.custom.m;
    var note = '', run = profile && profile.solo;
    if (prefs.diff === 'custom') note = '';
    else if (!acc()) note = 'Als Gast spielst du ohne Wertung. Mit Konto zählen deine Zeiten für die Bestenliste.';
    else if (!Net.available()) note = 'Online-Modus nicht verfügbar – Runden werden nicht gewertet.';
    $('soloNote').innerHTML = esc(note);
    if (run && run.status === 'playing') {
      $('soloNote').innerHTML = 'Du hast noch eine laufende Runde (' + esc((L.DIFFS[run.difficulty] || {}).label || '') + '). ' +
        '<button type="button" class="btn btn--sm" id="soloResume">' + ic('play') + 'Fortsetzen</button>';
      $('soloResume').onclick = function () { resumeSolo(run); };
    }
  }
  function readCustom() {
    var c = L.custom($('cW').value, $('cH').value, $('cM').value);
    prefs.custom = { w: c.w, h: c.h, m: c.m }; savePrefs();
    return c;
  }

  // ── Statistik & Bestenliste ────────────────────────────────────────────────
  var lb = null;
  function openBoard(boardId) {
    openDialog('boardDialog');
    if (!lb) lb = window.MinesLB.mount($('boardBody'), { onLogin: function () { closeDialog('boardDialog'); try { window.SpioniroAccountUI && window.SpioniroAccountUI.openLogin && window.SpioniroAccountUI.openLogin(); } catch (_) {} } });
    lb.show(boardId || (S && S.diff && L.DIFFS[S.diff.id] ? S.diff.id : prefs.diff !== 'custom' ? prefs.diff : 'beginner'));
  }
  async function openStats() {
    openDialog('statsDialog');
    $('statsBody').innerHTML = '<div class="ms-loading"><span></span><span></span><span></span></div>';
    if (acc()) await loadProfile();
    $('statsBody').innerHTML = window.MinesLB.statsHtml({ loggedIn: !!acc(), server: profile && profile.stats, local: localStats(),
      select: S && S.diff ? S.diff.id : prefs.diff });
    window.MinesLB.bindStats($('statsBody'));
  }

  // ── Menü-Dialog ────────────────────────────────────────────────────────────
  function openMenu() {
    var v = app.dataset.view, inPlay = v === 'play' && S, duel = inPlay && S.kind === 'duel', live = inPlay && (S.status === 'playing' || S.status === 'ready');
    $('menuResume').classList.toggle('hidden', !inPlay);
    $('menuNew').classList.toggle('hidden', !inPlay || duel);
    $('menuPick').classList.toggle('hidden', duel);
    $('menuGiveUp').classList.toggle('hidden', !(duel && live));
    $('menuInfo').textContent = inPlay ? (S.diff.label + ' · ' + S.diff.w + ' × ' + S.diff.h + ' · ' + S.diff.m + (S.diff.m === 1 ? ' Mine' : ' Minen') + (duel ? ' · Duell' : S.official ? ' · gewertet' : ' · nicht gewertet')) : '';
    openDialog('menuDialog');
  }
  async function goBack() {
    var v = app.dataset.view;
    if (v === 'play' && S && S.kind === 'duel') { if (window.MinesDuel) window.MinesDuel.back(); return; }
    if (v === 'play') { setView('solo'); renderSoloDiffs(); return; }
    if (v === 'solo') { setView('menu'); return; }
    if ((v === 'queue' || v === 'lobby' || v === 'end') && window.MinesDuel) { window.MinesDuel.back(); return; }
    location.href = $('backLink').getAttribute('href') || '/';
  }

  // ── Start ──────────────────────────────────────────────────────────────────
  function init() {
    face('smile'); helpLine();
    var menu = window.SpioniroStartMenu.mount({
      into: '#menuMount', title: 'Minesweeper', sub: 'Felder aufdecken, Minen meiden', art: ART,
      createLabel: 'Gegner suchen', createIcon: 'search', onCreate: function () { window.MinesDuel && window.MinesDuel.openQueue(); },
      localLabel: 'Einzelspieler', localIcon: 'play', localSub: 'Bestzeiten & Bestenliste', onLocal: function () { setView('solo'); renderSoloDiffs(); if (acc() && !profile) loadProfile(); },
      extras: [{ id: 'smRoom', label: 'Privates Duell', sub: 'mit Code oder Link', icon: 'users', cls: 'sm-accent', onClick: function () { window.MinesDuel && window.MinesDuel.createRoom(); } }],
      codeNumeric: false, codeMax: 6, codePlaceholder: 'Duell-Code', onJoin: function (code) { window.MinesDuel && window.MinesDuel.joinRoom(code); },
      status: ['#homeStatus'],
    });
    try { window.SpioniroOnlineGate && window.SpioniroOnlineGate.protect('#smCreate, #smRoom, #smJoin', { inputs: '#smCode' }); } catch (_) {}

    // Einzelspieler-Auswahl
    $('soloDiffs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-diff]'); if (!b) return;
      prefs.diff = b.dataset.diff; savePrefs(); renderSoloDiffs();
      if (prefs.diff === 'custom') setTimeout(function () { try { $('cW').focus(); } catch (_) {} }, 30);
    });
    ['cW', 'cH', 'cM'].forEach(function (id) {
      $(id).addEventListener('change', function () { var c = readCustom(); $('customNote').textContent = c.w + ' × ' + c.h + ' · ' + c.m + (c.m === 1 ? ' Mine (' : ' Minen (') + Math.round(c.m / (c.w * c.h) * 100) + ' %) · zählt nicht für die Bestenlisten.'; renderSoloDiffs(); });
    });
    $('soloStart').addEventListener('click', function () { if (prefs.diff === 'custom') readCustom(); startSolo(prefs.diff); });
    $('soloBoard').addEventListener('click', function () { openBoard(prefs.diff !== 'custom' ? prefs.diff : 'beginner'); });
    $('soloStats').addEventListener('click', openStats);
    document.querySelectorAll('[data-go="menu"]').forEach(function (b) { b.addEventListener('click', function () { setView('menu'); }); });

    // Spielfläche
    $('btnFace').addEventListener('click', function () { if (S && S.kind === 'solo') newRound(); });
    $('modeReveal').addEventListener('click', function () { setMode('reveal'); });
    $('modeFlag').addEventListener('click', function () { setMode('flag'); });
    $('zoomIn').addEventListener('click', function () { board.zoom(1); });
    $('zoomOut').addEventListener('click', function () { board.zoom(-1); });
    $('zoomFit').addEventListener('click', function () { board.fit(); });
    document.addEventListener('keydown', function (e) {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === 'Escape') { var open = document.querySelector('.ms-overlay:not(.hidden)'); if (open) { closeDialog(open.id); e.preventDefault(); } return; }
      if (app.dataset.view !== 'play' || anyDialog()) return;
      if (e.key === 'f' || e.key === 'F') setMode(mode === 'flag' ? 'reveal' : 'flag');
      else if ((e.key === 'n' || e.key === 'F2') && S && S.kind === 'solo') { e.preventDefault(); newRound(); }
      else if (e.key === '+' || e.key === '=') board.zoom(1);
      else if (e.key === '-') board.zoom(-1);
      else if (e.key === '0') board.fit();
    });

    // Dialoge
    document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { closeDialog(b.dataset.close); }); });
    document.querySelectorAll('.ms-overlay').forEach(function (o) { o.addEventListener('click', function (e) { if (e.target === o) closeDialog(o.id); }); });
    $('btnMenu').addEventListener('click', openMenu);
    $('btnBoard').addEventListener('click', function () { openBoard(); });
    $('menuResume').addEventListener('click', function () { closeDialog('menuDialog'); });
    $('menuNew').addEventListener('click', function () { closeDialog('menuDialog'); newRound(); });
    $('menuPick').addEventListener('click', function () { closeDialog('menuDialog'); setView('solo'); renderSoloDiffs(); });
    $('menuGiveUp').addEventListener('click', function () { closeDialog('menuDialog'); window.MinesDuel && window.MinesDuel.giveUp(); });
    $('menuBoard').addEventListener('click', function () { closeDialog('menuDialog'); openBoard(); });
    $('menuStats').addEventListener('click', function () { closeDialog('menuDialog'); openStats(); });
    $('soloEndAgain').addEventListener('click', function () { closeDialog('soloEnd'); if (S) startSolo(S.diff.id === 'custom' ? 'custom' : S.diff.id); });
    $('soloEndView').addEventListener('click', function () { closeDialog('soloEnd'); });
    $('soloEndPick').addEventListener('click', function () { closeDialog('soloEnd'); setView('solo'); renderSoloDiffs(); });
    $('backLink').addEventListener('click', function (e) { if (app.dataset.view !== 'menu') { e.preventDefault(); goBack(); } });

    renderSoloDiffs();
    setView('menu');

    // Konto: Statistik, laufende Partien, Einladungslinks
    var booted = false;
    function boot() {
      if (booted) return; booted = true;
      var joinCode = null;
      try { joinCode = new URLSearchParams(location.search).get('join'); } catch (_) {}
      if (window.MinesDuel) window.MinesDuel.boot(joinCode);
      if (acc()) loadProfile().then(function (p) {
        if (p && p.solo && p.solo.status === 'playing' && app.dataset.view === 'menu') menu.update('smLocal', { sub: 'Laufende Runde fortsetzen' });
      });
    }
    var A = window.SpioniroAccount;
    if (A && A.onChange) A.onChange(function () { profile = null; if (acc()) loadProfile(); else renderSoloDiffs(); });
    // account.js stellt den Login bei DOMContentLoaded bzw. nach dem Server-Login wieder her
    var t0 = Date.now();
    (function wait() {
      var a = window.SpioniroAccount, pending = false;
      try { pending = !!(a && a.getUsername && a.getCode && a.getUsername() && a.getCode() && !a.isLoggedIn()); } catch (_) {}
      if (a && (!pending || Date.now() - t0 > 5000)) boot(); else setTimeout(wait, 150);
    })();

    window.addEventListener('pagehide', function () { if (window.MinesDuel) window.MinesDuel.pagehide(); });
  }

  window.MinesApp = {
    $: $, esc: esc, ic: ic, sfx: sfx, buzz: buzz, toast: toast, confetti: confetti, fmt: fmt, pct: pct, avatarHtml: avatarHtml, acc: acc,
    setView: setView, homeStatus: homeStatus, openDialog: openDialog, closeDialog: closeDialog, openBoard: openBoard,
    begin: begin, unlock: unlock, end: end, kick: kick, remoteEngine: remoteEngine, board: board,
    get session() { return S; }, prefs: prefs, savePrefs: savePrefs, loadProfile: loadProfile,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
