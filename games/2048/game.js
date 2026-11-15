/**
 * game.js – 2048: Spielablauf im Browser (Darstellung, Animationen, Steuerung, Speichern, Dialoge).
 * Regeln: logic.js · Speichern/Abgleich: store.js + net.js · Bestenliste/Statistik: leaderboard.js.
 * Backend: supabase/schema/76_g2048.sql. Speicher-/Konfliktablauf wie Block Boom (games/blockboom/game.js).
 */
(function () {
  'use strict';
  var Logic = window.G2048Logic, Store = window.G2048Store, Board = window.G2048Board, Net = window.G2048Net;
  var $ = function (id) { return document.getElementById(id); };
  var UI = function () { return window.SpioniroUI || null; };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('de-DE'); }
  function toast(t, ms) { var u = UI(); if (u && u.toast) u.toast(t, ms); }
  function sfx(n) { var u = UI(); try { if (u && u.sfx) u.sfx(n); } catch (_) {} }
  function buzz(p) { var u = UI(); try { if (u && u.buzz) u.buzz(p); } catch (_) {} }
  function reduced() { var u = UI(); return !!(u && u.reducedMotion && u.reducedMotion()); }
  var SLIDE_MS = 110;

  // ── Zustand ────────────────────────────────────────────────────────────────
  var owner = null;            // Benutzername (klein) oder null = Gast
  var save = null;             // Speicherstand (Format: store.js)
  var st = null;               // Spielzustand (logic.js)
  var sync = null;
  var lastAction = 0, recordShown = false, bestAtStart = 0;
  var shownScore = 0, scoreRaf = 0;
  var conflictOpen = false, overTimer = 0;
  var tileEls = [], pending = null;
  var lbOver = null, lbSheet = null;

  function currentOwner() {
    var A = window.SpioniroAccount;
    var u = A && A.getUsername ? A.getUsername() : null, c = A && A.getCode ? A.getCode() : null;
    return u && c ? String(u).toLowerCase() : null;
  }
  function persist() {
    if (!save) return;
    save.updatedAt = save.updatedAt || Date.now();
    if (!Store.write(owner, save)) setSaveStatus('memory');
  }
  var persistQueued = false, persistKick = 0;
  function persistSoon(kickMs) {
    persistKick = kickMs;
    if (persistQueued) return;
    persistQueued = true;
    requestAnimationFrame(function () {
      setTimeout(function () { persistQueued = false; persist(); sync.kick(persistKick); }, 0);
    });
  }
  var STATS0 = { games: 0, total_score: 0, max_tile: 0, wins: 0, merges: 0, play_ms: 0, best: 0, avg_score: 0 };
  function localStatsKey() { return 'g2048:stats:v1:' + (owner || 'guest'); }
  function readLocalStats() {
    try { return Object.assign({}, STATS0, JSON.parse(localStorage.getItem(localStatsKey()) || '{}')); }
    catch (_) { return Object.assign({}, STATS0); }
  }
  function countFinishedGame() {
    if (!save || save.counted) return;
    save.counted = true;
    var s = readLocalStats();
    s.games++; s.total_score += st.score; s.max_tile = Math.max(s.max_tile, st.maxTile); s.merges += st.merges;
    if (st.maxTile >= Logic.WIN_EXP) s.wins++;
    s.play_ms += save.playMs || 0; s.best = Math.max(s.best, st.score);
    s.avg_score = Math.round(s.total_score / s.games);
    try { localStorage.setItem(localStatsKey(), JSON.stringify(s)); } catch (_) {}
  }
  function bestKnown() {
    return Math.max(save ? save.best || 0 : 0, save && save.player ? save.player.best || 0 : 0, readLocalStats().best || 0);
  }

  // ── Kacheln zeichnen ───────────────────────────────────────────────────────
  function makeTile(i, e, cls) {
    var el = document.createElement('div');
    el.className = 'g2-tile t-' + Math.min(e, 17) + (cls ? ' ' + cls : '');
    var v = Logic.tileValue(e), digits = String(v).length;
    el.setAttribute('data-d', digits);
    el.innerHTML = '<span>' + v + '</span>';
    place(el, i);
    $('tiles').appendChild(el);
    return el;
  }
  function place(el, i) { el.style.setProperty('--r', Math.floor(i / 4)); el.style.setProperty('--c', i % 4); }
  function renderAll() {
    finishPending();
    $('tiles').innerHTML = '';
    tileEls = new Array(16);
    for (var i = 0; i < 16; i++) if (st.board[i]) tileEls[i] = makeTile(i, st.board[i], '');
    labelBoard();
  }
  function labelBoard() {
    var vals = st.board.map(function (e) { return e ? Logic.tileValue(e) : '·'; });
    $('board').setAttribute('aria-label', 'Spielfeld 4 × 4: ' + [0, 1, 2, 3].map(function (r) { return vals.slice(r * 4, r * 4 + 4).join(' '); }).join(' | '));
  }
  function finishPending() { if (pending) { var p = pending; pending = null; clearTimeout(p.timer); p.run(); } }

  function animateMove(ev) {
    finishPending();
    var old = tileEls, next = new Array(16), dying = [];
    ev.moves.forEach(function (m) {
      var el = old[m.from]; if (!el) return;
      place(el, m.to);
      if (m.merge) { dying.push(el); el.style.zIndex = '1'; } else next[m.to] = el;
    });
    var ms = reduced() ? 0 : SLIDE_MS;
    var run = function () {
      dying.forEach(function (el) { el.remove(); });
      ev.merged.forEach(function (mg) { next[mg.to] = makeTile(mg.to, mg.e, reduced() ? '' : 'merged'); });
      if (ev.spawn) next[ev.spawn.at] = makeTile(ev.spawn.at, ev.spawn.e, reduced() ? '' : 'new');
      tileEls = next;
      // Darstellung muss exakt dem Zustand entsprechen (Absicherung gegen Abweichungen)
      for (var i = 0; i < 16; i++) {
        var want = st.board[i], el = tileEls[i];
        if ((want && !el) || (!want && el) || (el && !el.classList.contains('t-' + Math.min(want, 17)))) { renderAll(); return; }
      }
      labelBoard();
    };
    if (!ms) { run(); return; }
    pending = { run: run, timer: setTimeout(function () { if (pending && pending.run === run) { pending = null; run(); } }, ms) };
  }

  // ── Zug ausführen ──────────────────────────────────────────────────────────
  function move(dir) {
    if (!st || st.over || conflictOpen || anyDialog() || !save) return false;
    var ev = Logic.applyMove(st, dir);
    if (!ev.ok) { nudge(dir); return false; }
    var now = performance.now();
    if (lastAction) save.playMs = (save.playMs || 0) + Math.min(now - lastAction, 60000);
    lastAction = now;
    save.moves.push(dir);
    save.snap = Logic.snapshot(st);
    save.status = st.over ? 'over' : 'active';
    save.updatedAt = Date.now();
    save.best = Math.max(save.best || 0, st.score);
    if (st.over) countFinishedGame();
    // Speichern und Sync erst nach dem ersten Frame der Animation (auf dem iPad blockierte das den Start der Bewegung);
    // am Spielende sofort. Der Spielstand im Speicher ist sofort aktuell, pagehide/visibilitychange sichern zusätzlich.
    if (st.over) { persist(); sync.kick(0); } else persistSoon(600);
    $('hint').classList.add('gone');
    try {
      animateMove(ev);
      if (ev.merged.length) { sfx('pop'); buzz(ev.merged.length > 1 ? [8, 30, 8] : 8); } else sfx('tick');
      if (ev.gained) gain(ev.gained);
      setScore(st.score);
      if (ev.won) {
        banner('2048!', 'Geschafft – du kannst weiterspielen', 'win');
        sfx('win'); var u = UI(); if (u && u.confetti && !reduced()) u.confetti(120);
      }
      checkRecord();
      if (ev.over) gameOverSequence(true);
    } catch (err) {
      console.warn('[2048] Animation fehlgeschlagen', err);
      try { renderAll(); setScore(st.score, true); } catch (_) {}
      if (ev.over) { try { gameOverSequence(true); } catch (_) {} }
    }
    return true;
  }
  // Zug ohne Wirkung: Feld wackelt kurz in die Richtung
  function nudge(dir) {
    if (reduced() || !st || st.over) return;
    var b = $('board');
    b.setAttribute('data-nudge', String(dir));
    b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge');
  }

  // ── Anzeige: Punkte, Rekord, Banner ────────────────────────────────────────
  function gain(n) {
    var el = $('gain');
    el.textContent = '+' + fmt(n);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  var bannerTimer = 0;
  function banner(title, sub, cls) {
    var el = $('banner');
    el.className = 'g2-banner ' + (cls || '');
    el.innerHTML = '<b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { el.classList.remove('on'); }, 1600);
  }
  function setScore(target, instant) {
    var el = $('scoreValue');
    cancelAnimationFrame(scoreRaf);
    if (instant || reduced()) { shownScore = target; el.textContent = fmt(target); renderBest(); return; }
    var from = shownScore, t0 = performance.now(), dur = Math.min(400, 160 + Math.abs(target - from) / 4);
    if (target > from) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    (function step(now) {
      var k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      shownScore = Math.round(from + (target - from) * e);
      el.textContent = fmt(shownScore);
      if (k < 1) scoreRaf = requestAnimationFrame(step);
    })(t0);
    renderBest();
  }
  function renderBest() {
    var best = Math.max(bestKnown(), st ? st.score : 0);
    $('bestValue').textContent = fmt(best);
    $('hud').classList.toggle('record', !!st && st.score > 0 && bestAtStart > 0 && st.score > bestAtStart);
  }
  function checkRecord() {
    if (recordShown || !bestAtStart || st.score <= bestAtStart) return;
    recordShown = true;
    banner('Neuer Rekord!', fmt(st.score) + ' Punkte', 'record');
    sfx('special'); buzz([10, 40, 10]);
  }

  // ── Spielende ──────────────────────────────────────────────────────────────
  function gameOverSequence(live) {
    clearTimeout(overTimer);
    $('play').classList.add('over');
    if (live) { sfx('lose'); buzz([20, 60, 20]); }
    overTimer = setTimeout(openOver, live && !reduced() ? 900 : 60);
  }
  function openOver() {
    var best = bestKnown(), isRecord = st.score > 0 && st.score >= best && st.score > bestAtStart;
    $('overScore').textContent = fmt(st.score);
    $('overTitle').textContent = isRecord && bestAtStart > 0 ? 'Neuer Rekord!' : st.maxTile >= Logic.WIN_EXP ? 'Starke Partie!' : 'Keine Züge mehr';
    $('overCard').classList.toggle('record', isRecord && bestAtStart > 0);
    $('overBest').innerHTML = '<span class="l1">' + (isRecord
      ? ic('crown') + ' ' + (bestAtStart > 0 ? 'Alter Rekord: ' + fmt(bestAtStart) : 'Dein erster Rekord')
      : ic('crown') + ' Rekord: ' + fmt(best) + ' <span>(noch ' + fmt(best - st.score) + ')</span>') +
      '</span><em class="g2-over-tile">Höchste Kachel <i class="g2-chip t-' + Math.min(st.maxTile, 17) + '">' + fmt(Logic.tileValue(st.maxTile)) + '</i></em>';
    renderOverRank();
    openDialog('overDialog');
    if (!lbOver) lbOver = Board.mount($('overBoardList'), { getInfo: boardInfo, onLogin: openLogin, loginNote: false });
    else lbOver.refresh(true);
  }
  function renderOverRank() {
    var el = $('overRank'); if (!el || !save) return;
    if (!owner) { el.innerHTML = '<button type="button" class="g2-link" data-act="login">Anmelden</button>, damit deine Punkte in die Bestenliste kommen.'; return; }
    if (!save.official) { el.textContent = 'Offline-Partie – zählt nicht für die Bestenliste.'; return; }
    if (save.moves.length > (save.synced || 0)) { el.innerHTML = ic('cloud') + ' Wird synchronisiert – der Rang erscheint gleich.'; return; }
    var p = save.player;
    el.innerHTML = p && p.rank ? ic('trophy') + ' Globaler Rang <b>#' + fmt(p.rank) + '</b> von ' + fmt(p.players) : 'Gewertet und gespeichert.';
  }

  // ── Speicherstatus (bleibt unsichtbar, außer bei dauerhaften Problemen) ────
  var SYNC_GRACE_MS = 60000, problemSince = 0, problemTimer = 0;
  function setSaveStatus(s) {
    var el = $('saveStatus');
    el.className = 'g2-save s-' + s;
    var problem = s === 'offline' || s === 'error' || s === 'auth';
    if (!problem) { problemSince = 0; clearTimeout(problemTimer); problemTimer = 0; }
    if (problem) {
      el.innerHTML = '';
      if (!problemSince) problemSince = Date.now();
      clearTimeout(problemTimer);
      problemTimer = setTimeout(function () {
        if (!problemSince) return;
        el.classList.add('show');
        el.innerHTML = ic('warning') + '<span>Kann nicht synchronisiert werden · lokal gespeichert</span>';
      }, Math.max(0, SYNC_GRACE_MS - (Date.now() - problemSince)));
    } else if (s === 'conflict' || s === 'memory') {
      el.classList.add('show');
      el.innerHTML = ic('warning') + '<span>' + (s === 'conflict' ? 'Konflikt – bitte wählen' : 'Speicher voll · nur bis zum Schließen') + '</span>';
    } else {
      el.innerHTML = '';
    }
    if (s === 'saved' && $('overDialog').classList.contains('on')) renderOverRank();
  }

  // ── Server-Abgleich (wie Block Boom) ───────────────────────────────────────
  function handleReply(reply) {
    if (!reply || !save) return;
    if (reply.player) {
      save.player = reply.player;
      var nid = reply.player.next_game_id;
      save.next = nid && nid !== save.gameId ? { id: nid, seed: Number(reply.player.next_seed) } : null;
      save.best = Math.max(save.best || 0, reply.player.best || 0);
      persist();
      renderBest();
    }
    if (reply.record || save.status === 'over') {
      if (lbSheet) lbSheet.invalidate();
      if (lbOver && reply.status === 'ok' && save.status === 'over' && $('overDialog').classList.contains('on')) { lbOver.invalidate(); lbOver.refresh(true); }
    }
    if ($('overDialog').classList.contains('on')) renderOverRank();
  }
  function onMismatch(reply) {
    handleReply(reply);
    if (reply && reply.status === 'invalid') {
      var g = reply.game && reply.game.moves ? reply.game : reply.current;
      if (g && g.id === save.gameId) { adoptGame(g); toast('Spielstand wurde mit dem Server abgeglichen.'); }
      else { save.official = false; persist(); setSaveStatus('local'); toast('Partie läuft lokal weiter (nicht gewertet).'); }
      return;
    }
    applyReconcile(Store.reconcile(save, reply));
  }
  function applyReconcile(r) {
    switch (r.action) {
      case 'none': if (!save) startNewGame(); break;
      case 'keep':
        if (r.version != null && save.official) save.synced = Math.max(save.synced || 0, r.version);
        persist(); sync.kick(0); break;
      case 'push': save.synced = r.from; persist(); sync.kick(0); break;
      case 'adopt': adoptGame(r.game, true); sync.kick(0); break;
      case 'conflict': openConflict(r.server, r.reason); break;
      case 'orphan':
        save.official = false; persist(); setSaveStatus('local');
        toast('Diese Partie ist online nicht mehr bekannt und läuft lokal weiter.', 3200);
        break;
    }
  }
  async function fetchServer() {
    if (!owner || !Net.creds()) { setSaveStatus(save && save.official === false && owner ? 'local' : 'guest'); return null; }
    if (conflictOpen) return null;
    var reply;
    try { reply = await Net.state(); }
    catch (e) { setSaveStatus(e.auth ? 'auth' : 'offline'); if (e.offline) sync.kick(4000); return null; }
    if (currentOwner() !== owner || conflictOpen) return null;
    if (!save) {
      if (reply.current) { save = blankSave(); adoptGame(reply.current, false); handleReply(reply); }
      else { save = blankSave(); handleReply(reply); startNewGame(); }
      return reply;
    }
    handleReply(reply);
    applyReconcile(Store.reconcile(save, reply));
    return reply;
  }
  function blankSave() {
    return { fmt: Store.FMT, owner: owner, gameId: null, seed: 0, official: false, moves: [], synced: 0, status: 'active', snap: null, best: 0, playMs: 0, startedAt: Date.now(), updatedAt: Date.now(), next: null, outbox: [], player: null };
  }
  function adoptGame(g, announce) {
    var s2;
    try { s2 = Logic.replay(g.seed, g.moves || []); }
    catch (e) { console.warn('[2048] Serverstand nicht abspielbar', e); toast('Online-Spielstand konnte nicht geladen werden.'); return; }
    var prev = save || blankSave();
    var same = prev.gameId === g.id;
    save = {
      fmt: Store.FMT, owner: owner, gameId: g.id, seed: Number(g.seed), official: true, moves: (g.moves || []).slice(),
      synced: (g.moves || []).length, status: s2.over ? 'over' : 'active', snap: Logic.snapshot(s2),
      best: Math.max(prev.best || 0, s2.score, prev.player ? prev.player.best || 0 : 0), playMs: Number(g.play_ms) || 0,
      startedAt: Date.parse(g.started_at) || Date.now(), updatedAt: Date.parse(g.updated_at) || Date.now(),
      next: prev.next && prev.next.id !== g.id ? prev.next : null, outbox: prev.outbox || [], player: prev.player || null,
      counted: s2.over,
    };
    st = s2;
    persist();
    showGame();
    if (announce && !same) toast(st.over ? 'Letzte Partie vom anderen Gerät geladen.' : 'Spielstand vom anderen Gerät geladen – weiter geht’s!', 2600);
    else if (announce) toast('Spielstand aktualisiert.', 1800);
  }

  // ── Konfliktdialog ─────────────────────────────────────────────────────────
  var conflictServer = null;
  function miniBoard(board) {
    var h = '<div class="g2-mini">';
    for (var i = 0; i < 16; i++) h += board[i] ? '<i class="t-' + Math.min(board[i], 17) + '">' + Logic.tileValue(board[i]) + '</i>' : '<i></i>';
    return h + '</div>';
  }
  function when(ts) {
    var d = new Date(ts);
    return isNaN(d) ? '' : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function openConflict(server, reason) {
    if (!server) return;
    var srv;
    try { srv = Logic.replay(server.seed, server.moves || []); } catch (_) { return; }
    conflictOpen = true; conflictServer = server;
    sync.stop();
    finishPending();
    setSaveStatus('conflict');
    var text = {
      diverged: 'Diese Partie wurde auf einem anderen Gerät anders weitergespielt. Welcher Stand soll bleiben?',
      replaced: 'Auf einem anderen Gerät wurde inzwischen eine neue Partie gestartet. Hier gibt es noch ungespeicherte Züge.',
      offline: 'Du hast offline eine neue Partie gespielt. Online gibt es noch eine laufende Partie.',
      unknown: 'Der Spielstand auf diesem Gerät passt nicht zum Online-Stand.',
    }[reason] || 'Lokaler und Online-Spielstand unterscheiden sich.';
    $('conflictText').textContent = text;
    $('conflictLocal').innerHTML = '<h3>' + ic('phone') + ' Dieses Gerät</h3>' + miniBoard(st.board) +
      '<b>' + fmt(st.score) + '</b><small>' + fmt(st.moves) + ' Züge · ' + esc(when(save.updatedAt)) + (st.over ? ' · beendet' : '') + (save.official ? '' : ' · nicht gewertet') + '</small>';
    $('conflictServer').innerHTML = '<h3>' + ic('cloud') + ' Online</h3>' + miniBoard(srv.board) +
      '<b>' + fmt(srv.score) + '</b><small>' + fmt(srv.moves) + ' Züge · ' + esc(when(server.updated_at)) + (srv.over ? ' · beendet' : '') + '</small>';
    openDialog('conflictDialog');
  }
  async function resolveConflict(useLocal) {
    var server = conflictServer;
    $('conflictKeepLocal').disabled = true; $('conflictUseServer').disabled = true;
    try {
      if (!useLocal) {
        adoptGame(server, false);
      } else if (!save.official) {
        save.ignoreServer = server.id + '@' + server.version;
        persist();
      } else {
        try {
          var reply = await Net.sync({ gameId: save.gameId, base: 0, moves: save.moves, playMs: save.playMs, force: true });
          handleReply(reply);
          if (reply.status === 'ok') { save.synced = save.moves.length; persist(); toast('Lokaler Stand gespeichert.'); }
          else if (reply.reason === 'over') { toast('Die Online-Partie ist bereits beendet – sie wird übernommen.', 3000); adoptGame(reply.game || server, false); }
          else { toast('Lokaler Stand konnte nicht gespeichert werden.'); return; }
        } catch (e) {
          toast(e.offline ? 'Offline – bitte später erneut versuchen.' : /rate limit/.test(e.message) ? 'Zu viele Ersetzungen heute.' : 'Speichern fehlgeschlagen.', 3000);
          return;
        }
      }
      conflictOpen = false; conflictServer = null;
      closeDialog('conflictDialog');
      sync.resume();
      showGame();
    } finally {
      $('conflictKeepLocal').disabled = false; $('conflictUseServer').disabled = false;
    }
  }

  // ── Partie anzeigen / starten ──────────────────────────────────────────────
  function showGame() {
    clearTimeout(overTimer);
    closeDialog('overDialog');
    renderAll();
    bestAtStart = Math.max(bestKnown(), 0);
    if (st.score >= bestAtStart && st.score > 0) bestAtStart = Math.max(bestAtStart, st.score);
    recordShown = false;
    lastAction = 0;
    setScore(st.score, true);
    $('play').classList.toggle('over', !!st.over);
    $('hint').classList.toggle('gone', st.moves > 0);
    $('unofficialTag').classList.toggle('hidden', !(owner && save && !save.official));
    if (st.over) gameOverSequence(false);
  }
  function restoreFromSave(s) {
    var restored = null;
    try {
      restored = Logic.replay(s.seed, s.moves);
      if (s.snap && !Logic.sameSnapshot(Logic.snapshot(restored), s.snap)) console.info('[2048] Snapshot weicht ab – Zugliste gilt.');
    } catch (e) {
      console.warn('[2048] Zugliste beschädigt, Snapshot wird genutzt', e);
      restored = fromSnapshot(s.snap);
      if (restored) s.official = false;
    }
    if (!restored) return false;
    save = s; st = restored;
    save.status = st.over ? 'over' : 'active';
    showGame();
    return true;
  }
  function fromSnapshot(sn) {
    if (!sn || !Array.isArray(sn.board) || sn.board.length !== 16) return null;
    var stt = Logic.newGame(1);
    stt.board = sn.board.map(Number); stt.rng = sn.rng;
    ['score', 'moves', 'merges', 'maxTile', 'over'].forEach(function (k) { stt[k] = sn[k]; });
    return stt;
  }
  function startNewGame() {
    var prev = save;
    var outbox = prev && prev.outbox ? prev.outbox.slice() : [];
    if (prev && prev.official && prev.moves.length > (prev.synced || 0)) {
      outbox.push({ gameId: prev.gameId, base: prev.synced || 0, moves: prev.moves.slice(prev.synced || 0), playMs: prev.playMs || 0 });
    }
    var next = owner && prev && prev.next && prev.next.id ? prev.next : null;
    var official = !!next;
    var seed = official ? Number(next.seed) : Logic.randomSeed();
    st = Logic.newGame(seed);
    save = {
      fmt: Store.FMT, owner: owner,
      gameId: official ? next.id : 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      seed: seed, official: official, moves: [], synced: 0, status: 'active', snap: Logic.snapshot(st),
      best: Math.max(bestKnown(), prev ? prev.best || 0 : 0), playMs: 0, startedAt: Date.now(), updatedAt: Date.now(),
      next: null, outbox: outbox, player: prev ? prev.player : null,
      abandonedId: !official && prev && prev.official && prev.status === 'active' ? prev.gameId : (prev && prev.abandonedId) || null,
      dirtyMeta: official,
    };
    persist();
    showGame();
    sync.kick(0);
    if (owner && !official) setSaveStatus('local');
  }
  async function requestNewGame() {
    closeDialog('menuDialog');
    if (st && !st.over && save && save.moves.length > 0) {
      var u = UI();
      var ok = u && u.confirm ? await u.confirm({
        title: 'Neue Partie starten?',
        text: 'Die laufende Partie mit ' + fmt(st.score) + ' Punkten wird beendet und kann nicht fortgesetzt werden. Dein Rekord bleibt erhalten.',
        ok: 'Neue Partie', cancel: 'Weiterspielen', tone: 'primary',
      }) : window.confirm('Neue Partie starten?');
      if (!ok) return;
    }
    if (owner && (!save || !save.next) && Net.creds()) {
      setSaveStatus('checking');
      try {
        var reply = await Promise.race([Net.state(), new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, 3000); })]);
        handleReply(reply);
      } catch (_) {}
    }
    startNewGame();
  }

  // ── Besitzer (Account) laden / wechseln ────────────────────────────────────
  function loadOwner() {
    owner = currentOwner();
    var s = Store.read(owner);
    if (!s && owner) {
      var guest = Store.read(null);
      if (guest && guest.status === 'active' && guest.moves.length) {
        s = Object.assign({}, guest, { owner: owner, official: false, synced: 0, outbox: [], next: null, player: null });
        Store.remove(null);
        Store.write(owner, s);
      }
    }
    save = null; st = null;
    if (s && restoreFromSave(s)) {
      setSaveStatus(owner ? (save.official ? (save.moves.length > (save.synced || 0) ? 'saving' : 'saved') : 'local') : 'guest');
    } else if (!owner) {
      startNewGame();
      setSaveStatus('guest');
    } else {
      // Mit Account ohne lokalen Stand: kurz auf den Server warten (laufende Partie / Seed), sonst lokal starten
      st = Logic.newGame(1); st.board = st.board.map(function () { return 0; }); save = null; showGame();
      $('play').classList.add('loading');
    }
    if (lbOver) lbOver.invalidate();
    if (lbSheet) lbSheet.invalidate();
    if (owner) {
      var me = owner;
      var finish = function () {
        if (currentOwner() !== me) return;
        $('play').classList.remove('loading');
        if (!save) { save = blankSave(); startNewGame(); }
      };
      var fallback = setTimeout(finish, 4500);
      fetchServer().then(function () { clearTimeout(fallback); finish(); sync.kick(0); });
    }
  }

  // ── Dialoge ────────────────────────────────────────────────────────────────
  var openStack = [];
  function openDialog(id) {
    var el = $(id);
    if (el.classList.contains('on')) return;
    el.classList.remove('hidden');
    void el.offsetWidth;
    el.classList.add('on');
    openStack.push(id);
    var f = el.querySelector('[data-autofocus]') || el.querySelector('button');
    if (f) try { f.focus({ preventScroll: true }); } catch (_) {}
  }
  function closeDialog(id) {
    var el = $(id);
    if (!el || !el.classList.contains('on')) return;
    el.classList.remove('on');
    openStack = openStack.filter(function (x) { return x !== id; });
    setTimeout(function () { if (!el.classList.contains('on')) el.classList.add('hidden'); }, 220);
  }
  function anyDialog() { return openStack.length > 0 || !!document.querySelector('.c-confirm.is-on'); }
  function boardInfo() {
    return {
      loggedIn: !!owner, player: owner ? save && save.player : null, local: readLocalStats(),
      current: st && save ? { score: st.score, status: st.over ? 'over' : 'active', official: !!save.official } : null,
    };
  }
  function openBoard() {
    if (!lbSheet) lbSheet = Board.mount($('sheetBoard'), { getInfo: boardInfo, onLogin: openLogin });
    else lbSheet.refresh(false);
    closeDialog('menuDialog'); closeDialog('overDialog');
    openDialog('boardDialog');
  }
  function openStats() {
    closeDialog('menuDialog');
    $('statsBody').innerHTML = Board.statsHtml(boardInfo());
    openDialog('statsDialog');
    if (owner && Net.creds()) Net.state().then(function (r) { handleReply(r); $('statsBody').innerHTML = Board.statsHtml(boardInfo()); }).catch(function () {});
  }
  function openMenu() {
    $('menuResume').classList.toggle('hidden', !st || st.over);
    $('menuInfo').textContent = st ? (st.over ? 'Partie beendet · ' + fmt(st.score) + ' Punkte' : 'Laufende Partie · ' + fmt(st.score) + ' Punkte') : '';
    openDialog('menuDialog');
  }
  function openLogin() {
    var A = window.SpioniroAccountUI;
    closeDialog('boardDialog'); closeDialog('overDialog'); closeDialog('menuDialog');
    if (A && A.openLogin) A.openLogin(); else if (A && A.open) A.open();
  }

  // ── Steuerung: Wischen, Pfeiltasten, WASD ──────────────────────────────────
  var KEYS = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3, W: 0, D: 1, S: 2, A: 3 };
  function bindInput() {
    document.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!(e.key in KEYS) || anyDialog()) return;
      e.preventDefault();
      move(KEYS[e.key]);
    });
    // Wischen: Richtung steht fest, sobald der Finger 26 px weit gezogen hat (reagiert schon während der Geste)
    var start = null;
    var zone = $('play');
    zone.addEventListener('pointerdown', function (e) {
      if (e.button > 0 || anyDialog()) return;
      if (e.target.closest('button, a')) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, done: false };
    });
    zone.addEventListener('pointermove', function (e) {
      if (!start || start.done || e.pointerId !== start.id) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
      start.done = true;
      move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    });
    var end = function (e) { if (start && e.pointerId === start.id) start = null; };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    // Kein Scrollen/Zurück-Wischen auf dem Spielfeld
    zone.addEventListener('touchmove', function (e) { if (start) e.preventDefault(); }, { passive: false });
  }

  function bindUi() {
    $('btnMenu').addEventListener('click', openMenu);
    $('btnBoard').addEventListener('click', openBoard);
    $('menuResume').addEventListener('click', function () { closeDialog('menuDialog'); });
    $('menuNew').addEventListener('click', requestNewGame);
    $('menuBoard').addEventListener('click', openBoard);
    $('menuStats').addEventListener('click', openStats);
    $('overNew').addEventListener('click', function () { closeDialog('overDialog'); startNewGame(); });
    $('overView').addEventListener('click', function () { closeDialog('overDialog'); });
    $('overReopen').addEventListener('click', openOver);
    $('conflictKeepLocal').addEventListener('click', function () { resolveConflict(true); });
    $('conflictUseServer').addEventListener('click', function () { resolveConflict(false); });
    document.addEventListener('click', function (e) {
      var close = e.target.closest('[data-close]');
      if (close) { closeDialog(close.getAttribute('data-close')); return; }
      if (e.target.closest('[data-act="login"]')) openLogin();
      var ov = e.target.classList && e.target.classList.contains('g2-overlay') ? e.target : null;
      if (ov && ov.id !== 'conflictDialog') closeDialog(ov.id);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openStack.length) {
        var top = openStack[openStack.length - 1];
        if (top !== 'conflictDialog') { closeDialog(top); e.preventDefault(); }
      }
    });
  }

  // ── Start ──────────────────────────────────────────────────────────────────
  function init() {
    sync = Store.createSync({
      getSave: function () { return save && save.gameId ? save : null; },
      persist: persist,
      onStatus: function (s) { if (!conflictOpen) setSaveStatus(s); },
      onReply: function (reply) { handleReply(reply); },
      onMismatch: onMismatch,
    });
    bindUi();
    bindInput();
    loadOwner();

    // Seite verlassen / sperren / Tab wechseln: lokal ist schon gespeichert, Server per keepalive
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { persist(); sync.flushOnExit(); lastAction = 0; }
      else if (owner) fetchServer();
    });
    window.addEventListener('pagehide', function () { persist(); sync.flushOnExit(); });
    window.addEventListener('online', function () { sync.resume(); if (owner) fetchServer(); });
    window.addEventListener('offline', function () { if (owner) setSaveStatus('offline'); });
    // Anderer Tab mit demselben Account hat gespeichert → übernehmen
    window.addEventListener('storage', function (e) {
      if (e.key !== Store.KEY_PREFIX + (owner || 'guest') || !e.newValue) return;
      var s; try { s = JSON.parse(e.newValue); } catch (_) { return; }
      if (!s || !save || (s.updatedAt || 0) <= (save.updatedAt || 0)) return;
      if (s.gameId === save.gameId && s.moves.length === save.moves.length) return;
      restoreFromSave(s);
    });
    // Account-Wechsel (Login/Logout)
    var A = window.SpioniroAccount;
    if (A && A.onChange) A.onChange(function () {
      var o = currentOwner();
      if (o === owner) return;
      persist();
      closeDialog('overDialog');
      loadOwner();
    });
    window.G2048Game = {
      get state() { return st; }, get save() { return save; }, move: move, newGame: startNewGame, fetchServer: fetchServer,
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
