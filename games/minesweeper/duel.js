/**
 * duel.js – Minesweeper online: Matchmaking, privates Duell (Raumcode/Link), Duell-Ablauf, Ergebnis, Revanche.
 * Serverautoritativ (supabase/schema/78_minesweeper.sql): Minen, Start, Fortschritt und Sieger bestimmt der Server.
 * Der Client zeigt nur an und schickt Züge (über die Spielfläche aus game.js).
 *
 *   MinesDuel.openQueue() · createRoom() · joinRoom(code) · giveUp() · back() · boot(joinCode) · pagehide()
 *
 * Ablauf eines Duells: Paarung → Countdown bis start_at (Serverzeit, Versatz aus MinesNet.clock()) → beide bekommen
 * gleichzeitig dasselbe offene Startfeld → mines_match_sync jede Sekunde (+ Realtime-Signal) liefert Gegnerfortschritt,
 * Status und Ergebnis. Neuladen: laufendes Duell (mines_profile.duel) bzw. Raum (localStorage) wird fortgesetzt.
 */
window.MinesDuel = (function () {
  'use strict';
  var L = window.MinesLogic, Net = window.MinesNet;
  var A = function () { return window.MinesApp; };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return A().esc(v); };
  var ROOM_KEY = 'sp-mines-room';
  var ST_LABEL = { playing: 'läuft', won: 'gelöst', lost: 'Mine', forfeit: 'aufgegeben', disconnect: 'getrennt', timeout: 'Zeit um', beaten: 'zu spät' };

  // ── Zustand ────────────────────────────────────────────────────────────────
  var q = { active: false, timer: 0, ui: 0, since: 0, waiting: 0, busy: false };
  var room = null, roomTimer = 0, roomUnwatch = null, roomBusy = false;
  var M = null;               // { run, match, seat, sess, timer, unwatch, cd, lastOk, shownEnd, want, going, prevBest }

  function acc() { return A().acc(); }
  function needAccount(go) {
    if (acc()) return true;
    if (window.SpioniroOnlineGate && window.SpioniroOnlineGate.run) window.SpioniroOnlineGate.run(go, { invite: false });
    else A().toast('Online spielen geht nur mit Konto.');
    return false;
  }
  function diffs() { return L.ORDER.map(function (id) { return L.DIFFS[id]; }); }
  function diffText(id) { var d = L.DIFFS[id]; return d ? d.label + ' · ' + d.w + ' × ' + d.h + ' · ' + d.m + ' Minen' : ''; }
  function social(ctx) {
    var S = window.SpioniroSocial;
    try { if (!S) return; if (ctx) S.setGameContext && S.setGameContext(Object.assign({ gameId: 'minesweeper' }, ctx)).catch(function () {}); else S.clearGameContext && S.clearGameContext({ finished: true }).catch(function () {}); } catch (_) {}
  }

  // ── Matchmaking ────────────────────────────────────────────────────────────
  function renderQueueDiffs() {
    var sel = A().prefs.qdiff || 'beginner';
    $('queueDiffs').innerHTML = diffs().map(function (d) {
      return '<button type="button" class="ms-diff" role="radio" aria-checked="' + (d.id === sel) + '" data-diff="' + d.id + '"><b>' + esc(d.label) +
        '</b><small>' + d.w + ' × ' + d.h + ' · ' + d.m + ' Minen</small><small>' + Math.round(d.limit / 60) + ' min Limit</small></button>';
    }).join('');
  }
  function openQueue() {
    if (!needAccount(openQueue)) return;
    A().homeStatus('');
    A().setView('queue');
    renderQueueDiffs();
    queueUi('idle');
  }
  function queueUi(state, text) {
    var box = $('queueBox');
    box.classList.toggle('is-searching', state === 'search');
    box.classList.toggle('is-found', state === 'found');
    $('queueGo').classList.toggle('hidden', state === 'search' || state === 'found');
    $('queueCancel').classList.toggle('hidden', state !== 'search');
    if (state === 'idle') { $('queueState').textContent = 'Bereit'; $('queueInfo').textContent = text || 'Wähle eine Schwierigkeit und starte die Suche. Beide spielen dasselbe Minenfeld.'; }
    if (state === 'found') { $('queueState').textContent = 'Gegner gefunden!'; $('queueInfo').textContent = 'Das Duell startet gleich …'; }
    if (state === 'error') { $('queueState').textContent = 'Suche unterbrochen'; $('queueInfo').textContent = text || ''; }
    if (state === 'search') queueText();
  }
  function queueText() {
    if (!q.active) return;
    var s = Math.max(0, Math.floor((Date.now() - q.since) / 1000));
    $('queueState').textContent = 'Suche Gegner … ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    var others = Math.max(0, q.waiting - 1);
    $('queueInfo').textContent = (L.DIFFS[A().prefs.qdiff] || {}).label + ' · ' +
      (others > 0 ? others + (others === 1 ? ' weiterer Spieler sucht' : ' weitere Spieler suchen') + ' gerade' : 'Noch niemand sonst in der Warteschlange – bleib dran!');
  }
  function startSearch() {
    if (!needAccount(startSearch)) return;
    q.active = true; q.since = Date.now(); q.waiting = 1;
    queueUi('search');
    clearInterval(q.ui); q.ui = setInterval(queueText, 1000);
    social({ status: 'IN_LOBBY', lateJoin: false });
    pollQueue();
  }
  async function pollQueue() {
    clearTimeout(q.timer);
    if (!q.active || q.busy) return;
    q.busy = true;
    var d = A().prefs.qdiff;
    try {
      var r = await Net.queueJoin(d);
      if (!q.active || d !== A().prefs.qdiff) return;
      if (r.status === 'matched') {
        stopSearch(false);
        queueUi('found'); A().sfx('special'); A().buzz([20, 40, 20]);
        setTimeout(function () { enterMatch(r.run); }, 450);
        return;
      }
      if (r.since) q.since = r.since - Net.clock();
      q.waiting = r.waiting || 1;
      queueText();
    } catch (e) {
      if (e.auth) { stopSearch(true); queueUi('error', e.message); return; }
      $('queueInfo').textContent = e.offline ? 'Verbindung unterbrochen – versuche es weiter …' : (e.message || 'Fehler bei der Suche.');
    } finally { q.busy = false; }
    if (q.active) q.timer = setTimeout(pollQueue, 1500);
  }
  function stopSearch(leave) {
    q.active = false; clearTimeout(q.timer); clearInterval(q.ui);
    if (leave) Net.queueLeave().catch(function () {});
  }
  function cancelSearch() { stopSearch(true); queueUi('idle', 'Suche abgebrochen.'); social(null); }

  // ── Privates Duell: Raum ───────────────────────────────────────────────────
  function saveRoom() { try { if (room) localStorage.setItem(ROOM_KEY, JSON.stringify({ code: room.code, at: Date.now() })); } catch (_) {} }
  function loadRoom() { try { var s = JSON.parse(localStorage.getItem(ROOM_KEY) || 'null'); return s && s.code && Date.now() - s.at < 6 * 3600e3 ? s : null; } catch (_) { return null; } }
  function clearRoom() { try { localStorage.removeItem(ROOM_KEY); } catch (_) {} }
  function joinPath() { return '/games/minesweeper/?join=' + encodeURIComponent(room ? room.code : ''); }
  function shareUrl() { return location.origin + joinPath(); }

  async function createRoom() {
    if (!needAccount(createRoom)) return;
    var b = $('smRoom'); if (b) b.disabled = true;
    A().homeStatus('');
    try { room = await Net.roomCreate(A().prefs.qdiff || 'beginner'); enterRoom(); }
    catch (e) { A().homeStatus(e.message || 'Raum konnte nicht erstellt werden.', true); }
    finally { if (b) b.disabled = false; }
  }
  async function joinRoom(code, silent) {
    if (!needAccount(function () { joinRoom(code); })) return;
    var b = $('smJoin'); if (b) b.disabled = true;
    if (!silent) A().homeStatus('Trete bei …');
    try { room = await Net.roomJoin(code); A().homeStatus(''); enterRoom(); }
    catch (e) {
      if (silent) clearRoom(); else A().homeStatus(/nicht gefunden/i.test(e.message) ? 'Kein Duell mit diesem Code gefunden.' : e.message, true);
    } finally { if (b) b.disabled = false; }
  }
  function enterRoom() {
    saveRoom();
    try { if (new URLSearchParams(location.search).has('join')) history.replaceState(null, '', location.pathname); } catch (_) {}
    $('lobbyPlayers').dataset.sig = '';
    if (!M) A().setView('lobby');
    renderLobby();
    startRoomLoop();
    checkRoomMatch();
  }
  function startRoomLoop() {
    stopRoomLoop();
    roomTimer = setInterval(syncRoom, 2200);
    roomUnwatch = Net.watch('mines_rooms', room.id, function () { setTimeout(syncRoom, 60); });
  }
  function stopRoomLoop() { clearInterval(roomTimer); roomTimer = 0; if (roomUnwatch) roomUnwatch(); roomUnwatch = null; }
  async function syncRoom() {
    if (!room || roomBusy || document.hidden && M) return;
    roomBusy = true;
    try {
      var r = await Net.roomSync(room.id);
      if (!room || r.id !== room.id) return;
      room = r; renderLobby(); checkRoomMatch();
    } catch (e) {
      if (/Kein Zugriff/i.test(e.message)) { leftRoom('Du bist nicht mehr in diesem Raum.'); }
    } finally { roomBusy = false; }
  }
  function checkRoomMatch() {
    if (!room || !room.match || !room.run) return;
    if (room.match.status !== 'running') return;
    if (M && M.run && M.run.id === room.run.id) return;
    if (M && M.going) return;
    enterMatch(room.run);
  }
  function leftRoom(msg) {
    stopRoomLoop(); room = null; clearRoom(); social(null); closeInvite();
    if (!M) { A().setView('menu'); if (msg) A().homeStatus(msg, true); }
  }
  async function leaveRoom() {
    if (!room) { A().setView('menu'); return; }
    var id = room.id;
    leftRoom();
    A().setView('menu');
    try { await Net.roomLeave(id); } catch (_) {}
  }
  function renderLobby() {
    if (!room) return;
    var me = acc() && acc().getUserId ? acc().getUserId() : null, host = room.host, guest = room.guest;
    $('lobbyCode').textContent = room.code;
    $('lobbyCount').textContent = '(' + (guest ? 2 : 1) + '/2)';
    var row = function (p, isHost) {
      if (!p) return '<li class="lp is-empty"><span class="av" aria-hidden="true"></span><span class="lp-name lp-slot">Warte auf Gegner …</span></li>';
      var you = p.id === me;
      return '<li class="lp' + (p.online ? '' : ' is-off') + '">' + A().avatarHtml(p.name, p.avatar) + '<span class="lp-name">' + esc(p.name) + '</span>' +
        (isHost ? '<span class="tag tag--host">Host</span>' : '') + (you ? '<span class="tag tag--me">Du</span>' : '') +
        (p.online ? '' : '<span class="tag tag--wait">offline</span>') + '</li>';
    };
    var html = row(host, true) + row(guest, false);
    var list = $('lobbyPlayers');
    if (list.dataset.sig !== html) { list.innerHTML = html; list.dataset.sig = html; }
    $('lobbyDiffs').innerHTML = diffs().map(function (d) {
      return '<button type="button" class="chip' + (d.id === room.difficulty ? ' is-on' : '') + '" data-d="' + d.id + '"' + (room.is_host ? '' : ' disabled') + '>' + esc(d.label) + '</button>';
    }).join('');
    var d = L.DIFFS[room.difficulty];
    $('setSummary').textContent = d ? d.label : '';
    $('lobbyDiffInfo').textContent = d ? d.w + ' × ' + d.h + ' Felder · ' + d.m + ' Minen · Zeitlimit ' + Math.round(d.limit / 60) + ' Minuten · beide spielen dasselbe Feld' : '';
    $('lobbySettingsNote').classList.toggle('hidden', !!room.is_host);
    var ready = !!(guest && guest.online);
    $('lobbyStart').classList.toggle('hidden', !room.is_host);
    $('lobbyStart').disabled = !ready;
    var busy = room.match && room.match.status === 'running';
    $('lobbyStatus').textContent = busy ? 'Das Duell läuft …' : room.is_host ? (ready ? 'Alles bereit – starte das Duell!' : 'Lade einen Freund ein oder teile den Code.') : 'Warte, bis der Host das Duell startet …';
    social({ lobbyId: room.id, matchId: room.match_id || room.id, joinUrl: joinPath(), status: busy ? 'IN_GAME' : 'IN_LOBBY', lateJoin: !guest, capacity: 2, size: guest ? 2 : 1 });
  }
  async function setRoomDiff(d) {
    if (!room || !room.is_host || room.difficulty === d) return;
    room.difficulty = d; A().prefs.qdiff = d; A().savePrefs(); renderLobby();
    try { room = await Net.roomSet(room.id, d); renderLobby(); } catch (e) { $('lobbyStatus').textContent = e.message; }
  }
  async function startRoom() {
    if (!room) return;
    $('lobbyStart').disabled = true;
    try { room = await Net.roomStart(room.id); renderLobby(); checkRoomMatch(); }
    catch (e) { $('lobbyStatus').textContent = e.message; $('lobbyStatus').classList.add('error'); setTimeout(function () { $('lobbyStatus').classList.remove('error'); }, 2500); }
  }

  // ── Einladen (wie Zeichnen & Raten / GeoGuessr) ────────────────────────────
  function setInviteStatus(m, err) { var el = $('inviteStatus'); el.textContent = m || ''; el.classList.toggle('error', !!err); }
  function inviteRow(f) {
    var name = f.display_name || f.username || 'Freund';
    var av = window.SpioniroUI && window.SpioniroUI.avatar ? window.SpioniroUI.avatar(f.avatar || '', '') : esc(name.slice(0, 1));
    return '<div class="invite-person"><span class="invite-avatar" aria-hidden="true">' + av + '</span><span class="invite-name">' + esc(name) + '</span><button type="button" data-invite-user="' + esc(f.user_id) + '">Einladen</button></div>';
  }
  async function openInvite() {
    if (!room) return;
    $('inviteModal').classList.remove('hidden');
    $('inviteFriendsView').classList.remove('hidden'); $('inviteShareView').classList.add('hidden'); $('inviteShareToggle').textContent = 'Teilen'; setInviteStatus('');
    if (!window.SpioniroSocial) { $('inviteOnline').innerHTML = '<p class="invite-empty">Freundesliste nicht verfügbar – teile den Link.</p>'; $('inviteOffline').innerHTML = ''; return; }
    $('inviteOnline').innerHTML = '<p class="invite-empty">Freunde werden geladen …</p>'; $('inviteOffline').innerHTML = '';
    try {
      var data = await window.SpioniroSocial.FriendService.getFriends();
      var all = (data && data.friends) || data || [];
      var on = all.filter(function (f) { return f.online || f.is_online || /ONLINE|IN_/.test(String(f.status || f.presence && f.presence.status || '')); });
      var off = all.filter(function (f) { return on.indexOf(f) < 0; });
      $('inviteOnline').innerHTML = on.length ? on.map(inviteRow).join('') : '<p class="invite-empty">Gerade ist niemand online.</p>';
      $('inviteOffline').innerHTML = off.length ? off.map(inviteRow).join('') : '<p class="invite-empty">Keine weiteren Freunde.</p>';
    } catch (e) { setInviteStatus(e.message || 'Freunde konnten nicht geladen werden.', true); }
  }
  function closeInvite() { var m = $('inviteModal'); if (m) m.classList.add('hidden'); }
  var qrLoading = null;
  function loadQr() {
    if (window.QRCode) return Promise.resolve();
    return qrLoading || (qrLoading = new Promise(function (ok, fail) { var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'; s.onload = ok; s.onerror = function () { qrLoading = null; fail(); }; document.head.appendChild(s); }));
  }
  async function toggleShare() {
    var sharing = $('inviteShareView').classList.contains('hidden');
    $('inviteShareView').classList.toggle('hidden', !sharing); $('inviteFriendsView').classList.toggle('hidden', sharing);
    $('inviteShareToggle').textContent = sharing ? 'Freunde' : 'Teilen'; $('inviteCopy').textContent = shareUrl(); setInviteStatus('');
    if (!sharing) return;
    var t = $('inviteQr'); t.replaceChildren(); t.textContent = 'QR-Code wird geladen …';
    try { await loadQr(); t.replaceChildren(); new window.QRCode(t, { text: shareUrl(), width: 196, height: 196, correctLevel: window.QRCode.CorrectLevel.M }); }
    catch (_) { t.textContent = 'QR-Code nicht verfügbar – nutze den Link.'; }
  }
  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); setInviteStatus(okMsg); A().sfx('pop'); }
    catch (_) { setInviteStatus('Kopieren nicht verfügbar.', true); }
  }
  async function sendInvite(btn) {
    btn.disabled = true;
    try { await window.SpioniroSocial.InviteService.sendInvite(btn.dataset.inviteUser, { gameId: 'minesweeper', lobbyId: room.id, matchId: room.id, joinUrl: joinPath() }); btn.textContent = 'Gesendet'; }
    catch (e) { btn.disabled = false; setInviteStatus(e.message || 'Einladung fehlgeschlagen.', true); }
  }

  // ── Duell ──────────────────────────────────────────────────────────────────
  function mine() { return M && M.match ? M.match['p' + M.match.seat] : null; }
  function opp() { return M && M.match ? M.match['p' + (3 - M.match.seat)] : null; }
  function saveDuel() { try { if (M && M.run) sessionStorage.setItem('sp-mines-duel', JSON.stringify(M.run)); } catch (_) {} }

  async function enterMatch(run) {
    if (!run || !run.id || !run.token) return;
    if (M && M.run && M.run.id === run.id && !M.going) return;
    stopMatch();
    stopSearch(false);
    M = { run: { id: run.id, token: run.token }, match: null, lastOk: Date.now(), shownEnd: false, want: false, going: false };
    saveDuel();
    var r;
    try { r = await Net.matchSync(M.run, true); }
    catch (e) { A().toast(e.message || 'Duell konnte nicht geladen werden.', 3000); M = null; A().setView(room ? 'lobby' : 'menu'); return; }
    var p = A().loadProfile && A().loadProfile();
    if (p && p.then) p.then(function (pr) { if (M && pr && pr.stats) { var s = pr.stats[r.match.difficulty]; M.prevBest = s ? s.duel_best_ms : null; } });
    M.match = r.match;
    var d = L.DIFFS[r.match.difficulty];
    var started = Net.now() >= r.match.start_at, playing = r.run.status === 'playing' && r.match.status === 'running';
    M.sess = A().begin({
      kind: 'duel', diff: d, engine: A().remoteEngine(M.run), official: true, runRef: M.run,
      cells: started ? r.run.cells : [], started: true, locked: !started || !playing,
      clock: function () { return M && M.match ? Net.now() - M.match.start_at : 0; },
      limitMs: r.match.deadline - r.match.start_at,
      onResult: function (res) { if (res.match) onMatch(res.match, null); },
      onFinish: function (res) { if (M) M.minesShown = !!res.mines; duelBar(); if (res.status === 'won') A().toast('Gelöst! Ergebnis wird ermittelt …', 2000); },
      onError: function (e) { if (/noch nicht begonnen/.test(e.message || '')) return true; return false; },
    });
    if (!playing && r.run.status !== 'playing') A().end(r.run.status, r.run.mines, r.run.hit, M.sess);
    duelBar();
    social(room ? { lobbyId: room.id, matchId: r.match.id, joinUrl: joinPath(), status: 'IN_GAME', lateJoin: false, capacity: 2, size: 2 } : { status: 'IN_GAME', matchId: r.match.id, lateJoin: false });
    M.timer = setInterval(syncMatch, 1000);
    M.unwatch = Net.watch('mines_matches', r.match.id, function () { setTimeout(syncMatch, 40); });
    if (r.match.status === 'done') { M.shownEnd = true; showEnd(); return; }
    if (!started) countdown();
    else if (playing && r.run.cells && r.run.cells.length) { var f = r.run.cells[0][0]; setTimeout(function () { if (A().board.zoomInfo().pannable) A().board.focusCell(f); }, 80); }
  }
  function stopMatch() {
    if (!M) return;
    clearInterval(M.timer); clearInterval(M.cd);
    if (M.unwatch) M.unwatch();
    $('countdown').classList.add('hidden');
    $('duelBar').classList.add('hidden');
    $('connChip').classList.add('hidden');
  }
  function countdown() {
    var box = $('countdown'), me = mine(), o = opp(), last = null;
    box.classList.remove('hidden');
    box.innerHTML = '<div class="ms-cd-box"><div class="ms-cd-vs"><span class="ms-cd-p">' + A().avatarHtml(me.name, me.avatar) + '<span class="ms-cd-name">' + esc(me.name) + '</span></span><b>VS</b>' +
      '<span class="ms-cd-p">' + A().avatarHtml(o.name, o.avatar) + '<span class="ms-cd-name">' + esc(o.name) + '</span></span></div>' +
      '<div class="ms-cd-num" id="cdNum">…</div><div class="ms-cd-sub">' + esc(diffText(M.match.difficulty)) + '</div></div>';
    clearInterval(M.cd);
    var step = function () {
      if (!M || !M.match) return;
      var left = M.match.start_at - Net.now(), n = Math.ceil(left / 1000);
      var el = $('cdNum'); if (!el) return;
      var label = left <= 0 ? 'Los!' : n > 3 ? 'Gleich geht’s los' : String(n);
      if (label !== last) {
        last = label; el.textContent = label; el.classList.toggle('is-text', n > 3);
        el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
        if (n <= 3 && n > 0) A().sfx('tick');
      }
      if (left <= 0) { clearInterval(M.cd); go(); }
    };
    M.cd = setInterval(step, 100); step();
  }
  async function go() {
    var run = M && M.run;
    for (var tries = 0; tries < 6 && M && M.run === run; tries++) {
      try {
        var r = await Net.matchSync(run, true);
        if (!M || M.run !== run) return;
        if (!r.run.cells || !r.run.cells.length) { await new Promise(function (ok) { setTimeout(ok, 250); }); continue; }
        var sess = A().session;
        if (sess !== M.sess) return;
        A().board.open(r.run.cells, r.run.cells[0][0]);
        sess.revealed = r.run.revealed;
        A().sfx('uno'); A().buzz(30);
        setTimeout(function () { $('countdown').classList.add('hidden'); }, 350);
        A().unlock();
        if (A().board.zoomInfo().pannable) A().board.focusCell(r.run.cells[0][0]);
        onMatch(r.match, r);
        return;
      } catch (e) { await new Promise(function (ok) { setTimeout(ok, 400); }); }
    }
  }
  async function syncMatch() {
    if (!M || !M.run || M.busy) return;
    M.busy = true;
    var run = M.run;
    try {
      var r = await Net.matchSync(run, false);
      if (!M || M.run !== run) return;
      M.lastOk = Date.now();
      onMatch(r.match, r);
      if (r.next) goNext(r.next);
    } catch (e) {
      if (/nicht gefunden/i.test(e.message || '')) { stopMatch(); M = null; A().setView(room ? 'lobby' : 'menu'); }
    } finally { if (M) M.busy = false; conn(); }
  }
  function conn() {
    if (!M) return;
    var chip = $('connChip'), off = Date.now() - M.lastOk > 4500, live = M.match && M.match.status === 'running';
    chip.classList.toggle('hidden', !(off && live));
    chip.textContent = 'Verbindung unterbrochen …';
  }
  function onMatch(match, r) {
    if (!M || !match || (M.match && match.id !== M.match.id)) return;
    M.match = match;
    var me = mine(), sess = A().session;
    if (sess && sess === M.sess && (sess.status === 'playing' || sess.status === 'ready') && me.status !== 'playing') {
      A().end(me.status, r && r.run ? r.run.mines : null, r && r.run ? r.run.hit : null, sess);
      if (me.status === 'timeout') A().toast('Zeit abgelaufen!', 2200);
    }
    // Minen für die Ansicht nachladen, wenn die eigene Runde serverseitig beendet wurde
    if (sess && sess === M.sess && me.status !== 'playing' && !M.minesShown && r && r.run && r.run.mines) { M.minesShown = true; A().end(me.status, r.run.mines, r.run.hit, sess); }
    duelBar();
    if (match.status === 'done' && !M.shownEnd) {
      M.shownEnd = true;
      if (!M.minesShown) Net.runState(M.run).then(function (st) { if (M && st.mines && A().session === M.sess) { M.minesShown = true; A().end(st.status, st.mines, st.hit, M.sess); } }).catch(function () {});
      setTimeout(showEnd, me.status === 'won' || me.status === 'lost' ? 1300 : 600);
    } else if (M.shownEnd) endButtons();
  }
  function duelBar() {
    if (!M || !M.match) return;
    var bar = $('duelBar'), m = M.match, me = mine(), o = opp(), sess = A().session;
    var myProg = Math.max(me.progress, sess && sess === M.sess ? sess.revealed : 0);
    var pl = function (p, prog, cls, you) {
      var pc = A().pct(prog, m.safe_total), st = p.status === 'playing' && !p.online && !you ? 'off' : p.status;
      var label = st === 'off' ? 'Verbindung weg' : ST_LABEL[p.status] || '';
      return '<div class="ms-pl ' + cls + '">' + A().avatarHtml(p.name, p.avatar) + '<div class="ms-pl-info"><div class="ms-pl-top"><span class="ms-pl-name">' + esc(you ? 'Du' : p.name) +
        '</span><span class="ms-pl-pct">' + pc + ' %</span></div><div class="ms-bar" role="progressbar" aria-label="Fortschritt ' + esc(you ? 'du' : p.name) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pc + '"><i style="--p:' + pc + '%"></i></div></div>' +
        (st === 'playing' ? '' : '<span class="ms-pl-st ' + st + '">' + esc(label) + '</span>') + '</div>';
    };
    var mid = m.status === 'done' ? 'Ende' : me.status !== 'playing' ? (o.status === 'playing' ? 'Gegner spielt' : 'Auswertung …') : esc((L.DIFFS[m.difficulty] || {}).label || '');
    bar.innerHTML = pl(me, myProg, 'me', true) + '<div class="ms-vs-mid"><b>VS</b><small>' + mid + '</small></div>' + pl(o, o.progress, 'opp', false);
    bar.classList.remove('hidden');
  }

  // ── Ergebnis ───────────────────────────────────────────────────────────────
  function reasonText(m, me, o) {
    var won = m.winner === m.seat, tie = m.winner === 0, on = o.name;
    switch (m.reason) {
      case 'solved': return won ? (o.status === 'lost' ? on + ' ist auf eine Mine getreten – du hast das Feld gelöst!' : 'Du hast das Feld zuerst gelöst!') : on + (me.status === 'lost' ? ' hat das Feld gelöst, du bist auf eine Mine getreten.' : ' war schneller.');
      case 'tie': return 'Exakt gleich schnell – unentschieden!';
      case 'mine': return won ? on + ' ist auf eine Mine getreten, du hast bis zum Zeitlimit durchgehalten.' : 'Du bist auf eine Mine getreten, ' + on + ' hat durchgehalten.';
      case 'draw': return 'Beide auf eine Mine getreten – unentschieden.';
      case 'timeout': return tie ? 'Zeit abgelaufen – gleicher Fortschritt, unentschieden.' : 'Zeit abgelaufen – ' + (won ? 'du hattest' : on + ' hatte') + ' mehr Felder aufgedeckt.';
      case 'forfeit': return won ? on + ' hat aufgegeben.' : 'Du hast aufgegeben.';
      case 'disconnect': return won ? on + ' hat die Verbindung verloren.' : 'Deine Verbindung war zu lange unterbrochen.';
      default: return '';
    }
  }
  function showEnd() {
    if (!M || !M.match) return;
    clearInterval(M.cd);
    var m = M.match, me = mine(), o = opp(), won = m.winner === m.seat, tie = m.winner === 0;
    var side = function (p, you) {
      return { avatar: A().avatarHtml(p.name, p.avatar), name: p.name, me: you,
        pts: p.status === 'won' && p.ms != null ? A().fmt(p.ms) : null, ptsLabel: 's',
        stat: A().pct(p.progress, m.safe_total) + ' % aufgedeckt', tag: tie ? 'Unentschieden' : (m.winner === (you ? m.seat : 3 - m.seat) ? 'Sieg' : 'Niederlage') };
    };
    var W = won || tie ? side(me, true) : side(o, false), Lo = won || tie ? side(o, false) : side(me, true);
    $('endVersus').innerHTML = window.SpioniroVersusEnd ? window.SpioniroVersusEnd.html({ winner: W, loser: Lo, tie: tie }) : '';
    $('endTitle').textContent = tie ? 'Unentschieden' : won ? 'Du gewinnst!' : 'Verloren';
    $('endReason').textContent = reasonText(m, me, o);
    var row = function (p, you) {
      return '<tr class="' + (you ? 'is-me' : '') + '"><td><span class="ft-name">' + A().avatarHtml(p.name, p.avatar) + esc(p.name) + (you ? ' · Du' : '') + '</span></td><td>' +
        (p.status === 'won' && p.ms != null ? A().fmt(p.ms) + ' s' : '–') + '</td><td>' + A().pct(p.progress, m.safe_total) + ' %</td><td>' + esc(ST_LABEL[p.status] || p.status) + '</td></tr>';
    };
    $('endTable').querySelector('tbody').innerHTML = row(me, true) + row(o, false);
    var rec = $('endRecord');
    var newBest = won && me.status === 'won' && me.ms != null && (M.prevBest == null || me.ms < M.prevBest);
    rec.classList.toggle('hidden', !newBest);
    rec.textContent = newBest ? 'Neue persönliche Duell-Bestzeit (' + (L.DIFFS[m.difficulty] || {}).label + '): ' + A().fmt(me.ms) + ' s' : '';
    $('endLobby').innerHTML = A().ic('home') + (room ? ' Zur Lobby' : ' Zum Menü');
    endButtons();
    A().setView('end');
    if (won) { A().sfx('win'); A().confetti(90); } else if (!tie) A().sfx('lose');
    if (room) social({ lobbyId: room.id, matchId: room.id, joinUrl: joinPath(), status: 'IN_LOBBY', lateJoin: false, capacity: 2, size: 2 });
  }
  function endButtons() {
    if (!M || !M.match) return;
    var m = M.match, me = mine(), o = opp(), b = $('endRematch'), st = $('endStatus');
    var gone = o.gone;
    b.disabled = gone || M.want || !!m.next_match_id;
    b.innerHTML = A().ic('refresh') + (M.want ? ' Warte auf ' + esc(o.name) + ' …' : o.rematch ? ' Revanche annehmen' : ' Revanche');
    b.classList.toggle('sm-green', !!o.rematch && !M.want);
    st.textContent = gone ? o.name + ' hat das Duell verlassen.' : o.rematch && !M.want ? o.name + ' möchte eine Revanche!' : M.want ? 'Revanche angefragt …' : '';
    if (o.rematch && !M.want && !M.pinged) { M.pinged = true; A().sfx('pop'); }
  }
  async function rematch() {
    if (!M) return;
    M.want = true; endButtons();
    try {
      var r = await Net.rematch(M.run, true);
      onMatch(r.match, null);
      if (r.next) goNext(r.next); else endButtons();
    } catch (e) { M.want = false; endButtons(); $('endStatus').textContent = e.message || 'Revanche nicht möglich.'; }
  }
  function goNext(next) {
    if (!M || M.going || !next) return;
    M.going = true;
    enterMatch(next);
  }
  // Duell (Ergebnis) verlassen: Gegner sieht „hat das Duell verlassen“
  function leaveMatch(to) {
    var run = M && M.run;
    stopMatch(); M = null;
    try { sessionStorage.removeItem('sp-mines-duel'); } catch (_) {}
    if (run) Net.matchLeave(run).catch(function () {});
    if (to === 'queue') { if (room) leaveRoom(); openQueue(); startSearch(); return; }
    if (room && to !== 'menu') { A().setView('lobby'); renderLobby(); syncRoom(); return; }
    social(null);
    A().setView('menu');
  }
  async function giveUp() {
    if (!M) return;
    var ok = window.SpioniroUI && window.SpioniroUI.confirm ? await window.SpioniroUI.confirm({ title: 'Duell aufgeben?', text: 'Du verlierst diese Runde sofort.', ok: 'Aufgeben', cancel: 'Weiterspielen' }) : true;
    if (!ok || !M) return;
    try { var m = await Net.matchLeave(M.run); onMatch(m, null); syncMatch(); } catch (e) { A().toast(e.message || 'Aufgeben fehlgeschlagen.'); }
  }

  // ── Navigation ─────────────────────────────────────────────────────────────
  async function back() {
    var v = document.getElementById('app').dataset.view;
    if (v === 'queue') { if (q.active) cancelSearch(); A().setView('menu'); return; }
    if (v === 'lobby') {
      if (room && room.guest) {
        var ok = window.SpioniroUI && window.SpioniroUI.confirm ? await window.SpioniroUI.confirm({ title: 'Lobby verlassen?', text: 'Dein Mitspieler bleibt im Raum.', ok: 'Verlassen', cancel: 'Bleiben' }) : true;
        if (!ok) return;
      }
      leaveRoom(); return;
    }
    if (v === 'end') { leaveMatch(room ? 'lobby' : 'menu'); return; }
    if (v === 'play' && M) {
      var me = mine();
      if (M.match && M.match.status === 'done') { showEnd(); return; }
      if (me && me.status === 'playing') { giveUp(); return; }
      var ok2 = window.SpioniroUI && window.SpioniroUI.confirm ? await window.SpioniroUI.confirm({ title: 'Duell verlassen?', text: 'Das Ergebnis wird trotzdem gewertet, sobald dein Gegner fertig ist.', ok: 'Verlassen', cancel: 'Zuschauen' }) : true;
      if (ok2) leaveMatch(room ? 'lobby' : 'menu');
    }
  }
  function pagehide() {
    if (q.active) { try { Net.queueLeave(true).catch(function () {}); } catch (_) {} }
  }
  function boot(joinCode) {
    if (joinCode) {
      var go = function () { joinRoom(joinCode); };
      if (window.SpioniroOnlineGate && window.SpioniroOnlineGate.run) window.SpioniroOnlineGate.run(go, { invite: true }); else go();
      return;
    }
    if (!acc() || !Net.available()) return;
    var saved = loadRoom();
    if (saved) { joinRoom(saved.code, true); return; }
    var p = A().loadProfile();
    if (p && p.then) p.then(function (pr) { if (pr && pr.duel && !M && !room) enterMatch(pr.duel); });
  }

  // ── Bedienelemente ─────────────────────────────────────────────────────────
  function bind() {
    $('queueDiffs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-diff]'); if (!b) return;
      A().prefs.qdiff = b.dataset.diff; A().savePrefs(); renderQueueDiffs();
      if (q.active) { q.since = Date.now(); queueText(); pollQueue(); }
    });
    $('queueGo').addEventListener('click', startSearch);
    $('queueCancel').addEventListener('click', cancelSearch);
    $('queueBack').addEventListener('click', function () { back(); });
    $('lobbyDiffs').addEventListener('click', function (e) { var b = e.target.closest('[data-d]'); if (b && !b.disabled) setRoomDiff(b.dataset.d); });
    $('lobbyStart').addEventListener('click', startRoom);
    $('lobbyLeave').addEventListener('click', function () { back(); });
    $('lobbyCode').addEventListener('click', function () {
      if (!room) return;
      navigator.clipboard && navigator.clipboard.writeText(room.code).then(function () { $('lobbyHint').textContent = 'Code kopiert!'; A().sfx('pop'); setTimeout(function () { $('lobbyHint').textContent = 'Tippe auf den Code, um ihn zu kopieren.'; }, 1800); }).catch(function () {});
    });
    $('endRematch').addEventListener('click', rematch);
    $('endQueue').addEventListener('click', function () { if (M && M.match) A().prefs.qdiff = M.match.difficulty; leaveMatch('queue'); });
    $('endLobby').addEventListener('click', function () { leaveMatch(room ? 'lobby' : 'menu'); });
    $('endView').addEventListener('click', function () { A().setView('play'); A().toast('Zurück zum Ergebnis: Pfeil oben links', 2400); });
    var on = function (id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); };
    on('inviteBtn', openInvite); on('inviteClose', closeInvite); on('inviteShareToggle', toggleShare);
    on('inviteCopy', function () { copyText(shareUrl(), 'Link kopiert.'); }); on('inviteCopyButton', function () { copyText(shareUrl(), 'Link kopiert.'); });
    on('inviteNativeShare', async function () { if (!navigator.share) return copyText(shareUrl(), 'Link kopiert.'); try { await navigator.share({ title: 'Minesweeper-Duell', text: 'Spiel Minesweeper gegen mich!', url: shareUrl() }); } catch (_) {} });
    var modal = $('inviteModal');
    modal.addEventListener('click', function (e) { if (e.target === modal) closeInvite(); var b = e.target.closest('[data-invite-user]'); if (b) sendInvite(b); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeInvite(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { if (M) syncMatch(); if (room) syncRoom(); if (q.active) pollQueue(); } });
    window.addEventListener('online', function () { if (M) syncMatch(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  return { openQueue: openQueue, createRoom: createRoom, joinRoom: joinRoom, giveUp: giveUp, back: back, boot: boot, pagehide: pagehide,
    get state() { return { queue: q.active, room: room, match: M && M.match }; } };
})();
