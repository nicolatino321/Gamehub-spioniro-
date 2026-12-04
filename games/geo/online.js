/**
 * online.js – GeoGuessr: Lobby gegen andere (2–8 Spieler) – gleiches System wie Zeichnen & Raten (games/draw/game.js).
 *   Server-autoritativ (supabase/schema/74_geo_rooms.sql): Raumcode, Host (+ automatische Übergabe), Einstellungen,
 *   Einladen (Freunde, Link, QR), Kick, Countdown, Wiedereintritt, Endstand mit Podium.
 *   Modi wie bei GeoGuessr: „Punkte“ (feste Rundenzahl) und „Duell“ (Leben/HP: Schaden = Differenz zum besten Tipp ×
 *   Multiplikator, steigt alle 2 Runden), optional 2 Teams (bester Tipp des Teams zählt, gemeinsame Leben) und Eile-Timer
 *   (nach dem ersten Tipp bleiben den anderen 15 s). Tipps und Ziel liegen bis zur Auflösung privat auf dem Server.
 *
 *   GeoOnline.create() · join(code, keep) · boot(joinCode) · leave() · active() · submit(guess) · next() · again() · code()
 *   Die Spielfläche kommt aus game.js (window.__geo.stage).
 */
window.GeoOnline = (function () {
  'use strict';
  var Logic = window.GeoLogic;
  var $ = function (id) { return document.getElementById(String(id).replace(/^#/, '')); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var sfx = function (n) { try { window.SpioniroUI && window.SpioniroUI.sfx && window.SpioniroUI.sfx(n); } catch (_) {} };
  var confetti = function (n) { try { window.SpioniroUI && window.SpioniroUI.confetti && window.SpioniroUI.confetti(n); } catch (_) {} };
  var toast = function (t) { try { window.SpioniroUI && window.SpioniroUI.toast && window.SpioniroUI.toast(t); } catch (_) {} };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var stage = function () { return window.__geo && window.__geo.stage; };
  var fmt = function (n) { return Logic.formatPoints(n); };
  var COLORS = ['#ff5fa2', '#3fa7ff', '#ffd23f', '#3ddc84', '#ff8f3d', '#9b6bff', '#2ee6c9', '#ff4d5e'];
  var TEAM_COL = ['#ff4d5e', '#3fa7ff'], TEAM_NAME = ['Team Rot', 'Team Blau'], TEAM_SHORT = ['Rot', 'Blau'];
  var SKEY = 'sp-geo-session';

  // ── Zustand ────────────────────────────────────────────────────────────────
  var sb = null, channel = null, chanOk = false, chanRetry = 0;
  var room = null;                 // { id, code, pid, token, name, avatar }
  var st = {}, ver = -1, hostId = null, members = [], membersAt = 0;
  var offset = 0, bestRtt = Infinity, lastDueSync = 0, loops = [];
  var shown = { round: 0, phase: '' }, lobbyKnown = null, kickArmed = null, settingsPending = null, cfgTimer = 0, socialSig = '', finalShown = 0;
  var guessedKey = 0, startBusy = false, nextBusy = false, unlockedKey = 0;

  // ── Hilfen ─────────────────────────────────────────────────────────────────
  var now = function () { return Date.now() + offset; };
  var me = function () { return room && room.pid; };
  var one = function (r) { return Array.isArray(r) ? r[0] : r; };
  var errText = function (e) { return (e && (e.message || e.error_description || e.details)) || 'Verbindung fehlgeschlagen.'; };
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.from(b, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function acc() { try { var a = window.SpioniroAccount; return a && a.isLoggedIn && a.isLoggedIn() ? a : null; } catch (_) { return null; } }
  function myId() {
    var a = acc(), uid = a && a.getUserId && a.getUserId();
    if (uid) return 'u:' + String(uid).slice(0, 72);
    try { var g = localStorage.getItem('sp-geo-id'); if (!g) { g = uuid(); localStorage.setItem('sp-geo-id', g); } return 'g:' + g; } catch (_) { return 'g:' + uuid(); }
  }
  function myName() {
    var a = acc(); try { if (a) return String(a.getDisplayName() || a.getUsername() || 'Spieler').slice(0, 24); } catch (_) {}
    return 'Spieler';
  }
  function myAvatar() { try { var s = acc() && acc().getSnapshot && acc().getSnapshot(); return String((s && s.avatar) || '').slice(0, 80); } catch (_) { return ''; } }
  var prof = function (id) { return (st.profiles && st.profiles[id]) || {}; };
  var nameOf = function (id) { var m = members.find(function (x) { return x.player_id === id; }); return prof(id).n || (m && m.player_name) || 'Spieler'; };
  var profileAttrs = function (id) { return (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.profileAttrs({ id: id })) || ''; };
  var friendAction = function (id) { return (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.friendButton({ id: id })) || ''; };
  function avatar(id, cls) {
    var a = prof(id).a, n = nameOf(id);
    var inner = window.SpioniroUI && window.SpioniroUI.avatar ? window.SpioniroUI.avatar(a || '', '') : '<span class="av-fallback">' + esc(n.slice(0, 1).toUpperCase()) + '</span>';
    var link = profileAttrs(id);
    return '<span class="av ' + (cls || '') + '"' + (link || ' aria-hidden="true"') + '>' + inner + '</span>';
  }
  var isHost = function () { return !!room && hostId === me(); };
  var online = function (id) { var m = members.find(function (x) { return x.player_id === id; }); return !!m && now() - Date.parse(m.last_seen) < 35000; };
  var settings = function () { return st.settings || {}; };
  var players = function () { return st.players || []; };
  var isOut = function (id) { return !!(st.out && st.out[id]); };
  var inGame = function () { return st.phase === 'round' || st.phase === 'reveal'; };
  var spectator = function () { return inGame() && (players().indexOf(me()) < 0 || isOut(me())); };
  var initials = function (id) { return String(nameOf(id)).trim().slice(0, 2).toUpperCase(); };
  var pct = function (v, max) { return Math.max(0, Math.min(100, max > 0 ? Math.round(v / max * 1000) / 10 : 0)); };

  // ── Seiten (Einzelspieler oder Team), Leben ────────────────────────────────
  var teamsOn = function () { return Number(settings().teams) === 2; };
  var duel = function () { return settings().mode === 'duel'; };
  var teamOf = function (id) { var t = Number((st.teams || {})[id]); return t === 1 ? 1 : 0; };
  var unitOf = function (id) { return teamsOn() ? 'T' + teamOf(id) : id; };
  var isTeamUnit = function (u) { return teamsOn() && /^T[01]$/.test(u); };
  var unitName = function (u) { return isTeamUnit(u) ? TEAM_NAME[Number(u[1])] : nameOf(u); };
  var unitColor = function (u) { return isTeamUnit(u) ? TEAM_COL[Number(u[1])] : colorOf(u); };
  var unitMembers = function (u) { return players().filter(function (p) { return unitOf(p) === u; }); };
  var hpOf = function (u) { return Number((st.hp || {})[u]) || 0; };
  var myUnit = function () { return unitOf(me()); };
  var maxHp = function () { return Number(settings().hp) || 6000; };
  // Rundenlimit: 0 = unbegrenzt (Duell: bis eine Seite 0 Leben hat)
  var totalRounds = function () { return Number(st.total) > 0 ? Number(st.total) : Number(settings().rounds) > 0 ? Number(settings().rounds) : 0; };
  var roundsLabel = function () { var n = totalRounds(); return n > 0 ? n : '∞'; };
  var moveMode = function () { var s = settings(); return s.mm || (s.move === false ? 'nomove' : 'move'); };
  var indivOn = function () { return duel() && !!settings().indiv; };
  var unitMult = function (u) { return Number((st.umult || {})[u]) || 1; };
  function colorOf(id) {
    if (teamsOn() && (st.teams || {})[id] != null) return TEAM_COL[teamOf(id)];
    var i = players().indexOf(id); if (i < 0) i = members.findIndex(function (m) { return m.player_id === id; });
    return COLORS[(i < 0 ? 0 : i) % COLORS.length];
  }
  function unitAvatar(u) {
    if (isTeamUnit(u)) return '<span class="av-stack">' + unitMembers(u).slice(0, 3).map(function (p) { return avatar(p); }).join('') + '</span>';
    return avatar(u);
  }
  // Avatar (Emoji/Bild) für Kartenmarker
  function avatarInner(id) {
    var a = prof(id).a;
    return window.SpioniroUI && window.SpioniroUI.avatar && a !== undefined ? window.SpioniroUI.avatar(a || '', '') : '<b>' + esc(nameOf(id).slice(0, 1).toUpperCase()) + '</b>';
  }
  function hpBar(hp, hp0, cls) {
    var max = maxHp(), lvl = Logic.hpLevel(hp, max);
    return '<div class="gg-hp ' + lvl + ' ' + (cls || '') + '" style="--hp1:' + pct(hp, max) + '%;--hp0:' + pct(hp0 == null ? hp : hp0, max) + '%"><i class="chunk"></i><i class="bar"></i><span class="num">' + fmt(hp) + '</span></div>';
  }
  function meterHtml(pts) {
    var lab = Logic.pointsLabel(pts);
    return '<div class="gg-pm"><div class="gg-pm-head"><b class="gg-pm-num">' + fmt(pts) + '</b><span class="gg-pm-of">von 5.000</span><em class="gg-pm-label ' + lab.cls + '">' + lab.text + '</em></div><div class="gg-pm-bar ' + lab.cls + '"><i style="--w:' + pct(pts, 5000) + '%"></i></div></div>';
  }
  function liveUnits() { return (st.units || []).filter(function (u) { return unitMembers(u).some(function (p) { return !isOut(p); }); }); }

  // ── Netz ───────────────────────────────────────────────────────────────────
  function client() {
    if (sb) return sb;
    var E = window.ENV || {}, url = E.SUPABASE_URL || window.SUPABASE_URL, key = E.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!window.supabase || !window.supabase.createClient || !url || !key) throw new Error('Online-Modus ist nicht konfiguriert.');
    sb = window.supabase.createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-geo-auth' },
      realtime: { params: { eventsPerSecond: 10 } },
    });
    return sb;
  }
  async function rpc(name, args) { var r = await client().rpc(name, args); if (r.error) throw r.error; return r.data; }
  var args = function (extra) { return Object.assign({ p_room_id: room.id, p_player_id: room.pid, p_member_token: room.token }, extra || {}); };

  function saveSession() { try { localStorage.setItem(SKEY, JSON.stringify(Object.assign({}, room, { at: Date.now() }))); } catch (_) {} }
  function loadSession() { try { var s = JSON.parse(localStorage.getItem(SKEY) || 'null'); return s && s.id && s.token && Date.now() - s.at < 12 * 3600e3 ? s : null; } catch (_) { return null; } }
  function clearSession() { try { localStorage.removeItem(SKEY); } catch (_) {} }

  async function syncNow() {
    if (!room) return;
    var t0 = Date.now();
    try {
      var r = await rpc('geo_room_sync', args());
      var rtt = Date.now() - t0;
      if (r && r.now && rtt <= bestRtt + 40) { offset = r.now + rtt / 2 - Date.now(); bestRtt = Math.min(bestRtt, rtt); }
      bestRtt += 4;
    } catch (e) { handleAccessError(e); }
  }
  function handleAccessError(e) {
    var m = errText(e);
    if (/Kein Zugriff/.test(m)) { if ((st.kicked || []).indexOf(me()) >= 0) kicked(); else goneHome('Diese Raumsitzung ist beendet. Wenn du auf einem anderen Gerät weitergespielt hast, ist der Raum dort aktiv.'); return true; }
    if (/Raum nicht gefunden/.test(m)) { goneHome('Der Raum existiert nicht mehr.'); return true; }
    return false;
  }
  async function pullRoom() {
    if (!room) return;
    try {
      var r = await client().from('game_rooms').select('id,code,host_player_id,state,version').eq('id', room.id).maybeSingle();
      if (r.error) return;
      if (!r.data) { goneHome('Der Raum existiert nicht mehr.'); return; }
      onRoom(r.data);
    } catch (_) {}
  }
  async function pullMembers() {
    if (!room) return;
    try {
      var r = await client().from('game_room_members').select('player_id,player_name,is_host,last_seen').eq('room_id', room.id).order('joined_at');
      if (r.error || !room) return;
      members = r.data || []; membersAt = Date.now();
      if (!members.some(function (m) { return m.player_id === me(); }) && (st.kicked || []).indexOf(me()) >= 0) { kicked(); return; }
      renderAll();
    } catch (_) {}
  }
  function connect() {
    if (!room) return;
    var c = client();
    if (channel) { try { c.removeChannel(channel); } catch (_) {} channel = null; }
    var id = room.id;
    channel = c.channel('geo:' + id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + id }, function (p) { onRoom(p.new); })
      .subscribe(function (status) {
        if (!room || room.id !== id) return;
        chanOk = status === 'SUBSCRIBED';
        if (chanOk) { chanRetry = 0; pullRoom(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          chanRetry = Math.min(chanRetry + 1, 6);
          setTimeout(function () { if (room && room.id === id && !chanOk) connect(); }, 1000 * chanRetry);
        }
      });
  }

  // ── Raum betreten / verlassen ──────────────────────────────────────────────
  function homeStatus(t, err) { var el = $('homeStatus'); if (!el) return; el.textContent = t || ''; el.className = 'status sm-status' + (err ? ' error' : ''); }
  async function create() {
    var b = $('smCreate'); if (b) b.disabled = true; homeStatus('');
    try {
      var pid = myId(), token = uuid(), name = myName(), av = myAvatar();
      var r = one(await rpc('geo_room_create', { p_player_id: pid, p_player_name: name, p_avatar: av, p_member_token: token, p_settings: {} }));
      await enter({ id: r.room_id, code: r.room_code, pid: pid, token: token, name: name, avatar: av });
    } catch (e) { homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function join(code, keep) {
    var b = $('smJoin'); if (b) b.disabled = true; homeStatus(keep ? 'Verbinde wieder …' : '');
    try {
      code = String(code || '').trim().toUpperCase();
      var s = loadSession(), pid = (keep && keep.pid) || myId();
      var token = (keep && keep.token) || (s && s.code === code && s.pid === pid ? s.token : uuid());
      var name = !acc() && keep && keep.name ? keep.name : myName(), av = !acc() && keep ? keep.avatar || '' : myAvatar();
      var r = one(await window.SpioniroRoomSession.join(rpc, 'geo', { p_code: code, p_player_id: pid, p_player_name: name, p_avatar: av, p_member_token: token }));
      await enter({ id: r.room_id, code: r.room_code, pid: pid, token: token, name: name, avatar: av });
      homeStatus('');
    } catch (e) { if (keep) clearSession(); homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function enter(r) {
    cleanup();
    room = r; saveSession(); st = {}; ver = -1; hostId = null; members = []; lobbyKnown = null; finalShown = 0; guessedKey = 0; settingsPending = null;
    shown = { round: 0, phase: '' }; unlockedKey = 0;
    var pl = $('lobbyPlayers'); if (pl) pl.dataset.sig = '';
    $('lobbyCode').textContent = r.code;
    try { if (new URLSearchParams(location.search).has('join')) history.replaceState(null, '', location.pathname + (window.GeoProvider && window.GeoProvider.isMock() ? '?mock=1' : '')); } catch (_) {}
    connect();
    await Promise.all([syncNow(), pullMembers()]);
    await pullRoom();
    loops.push(setInterval(syncNow, 4000));
    loops.push(setInterval(tick, 250));
    var n = 0;
    loops.push(setInterval(function () {
      if (!room || document.hidden) return;
      n++;
      if (!chanOk || n % 4 === 0) pullRoom();
      if (n % 3 === 0) pullMembers();
    }, 1250));
  }
  function cleanup() {
    loops.forEach(clearInterval); loops = [];
    if (channel && sb) { try { sb.removeChannel(channel); } catch (_) {} }
    channel = null; chanOk = false;
    closeInvite();
  }
  function goneHome(text) {
    cleanup(); room = null; st = {}; clearSession(); lobbyKnown = null; shown = { round: 0, phase: '' };
    try { window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext({ finished: true }).catch(function () {}); } catch (_) {}
    socialSig = '';
    stage().onlineEnded();
    homeStatus(text, !!text);
  }
  function kicked() { goneHome('Der Host hat dich aus dem Raum entfernt.'); }
  async function leave() {
    var r = room; if (!r) return;
    goneHome(''); homeStatus('');
    try { await client().rpc('geo_room_leave', { p_room_id: r.id, p_player_id: r.pid, p_member_token: r.token }); } catch (_) {}
  }

  // ── Raumzustand ────────────────────────────────────────────────────────────
  function onRoom(row) {
    if (!room || !row || row.id !== room.id || Number(row.version) <= ver) return;
    if (!row.state || typeof row.state !== 'object') { pullRoom(); return; }
    var prev = st;
    ver = Number(row.version); hostId = row.host_player_id; st = row.state || {};
    if ((st.kicked || []).indexOf(me()) >= 0) { kicked(); return; }
    if (Date.now() - membersAt > 600 || Object.keys(st.profiles || {}).length !== Object.keys((prev && prev.profiles) || {}).length) pullMembers();
    renderAll();
  }

  // ── Anzeige ────────────────────────────────────────────────────────────────
  function renderAll() {
    if (!room || ver < 0) return;
    var ph = st.phase || 'lobby', S = stage();
    syncSocial();
    if (ph !== 'round') S.alert(false);
    if (ph === 'lobby') {
      if (shown.phase !== 'lobby') { shown = { round: 0, phase: 'lobby' }; S.showLobby(); }
      renderLobby(); return;
    }
    if (ph === 'final') {
      if (shown.phase !== 'final') { shown.phase = 'final'; S.showFinal(); }
      renderFinal(); return;
    }
    if (shown.phase === '' || shown.phase === 'lobby' || shown.phase === 'final') { S.showGame(); }
    if (ph === 'round') {
      if (shown.key !== st.startAt || shown.phase !== 'round') {
        shown.round = st.round; shown.key = st.startAt; shown.phase = 'round';
        S.onlineRound({ pano: st.pano, region: settings().region, move: moveMode() === 'move', lock: moveMode() === 'nmpz', round: st.round, rounds: roundsLabel(), score: (st.scores || {})[me()] || 0,
          spectator: spectator(), guessed: !!(st.guessed || {})[me()] || guessedKey === st.startAt });
      }
      renderRoundState();
    } else if (ph === 'reveal') {
      if (shown.phase !== 'reveal' || shown.key !== st.startAt) { shown.phase = 'reveal'; shown.round = st.round; shown.key = st.startAt; renderReveal(); }
    }
    renderHud(); renderRoster();
    tick();                              // Countdown sofort zeigen (nicht erst im nächsten 250-ms-Takt)
    maybeExtend();
  }
  function renderHud() {
    var d = duel(), mu = myUnit();
    // Kein Raumcode im Spiel; nur die Teamfarbe, wenn mit Teams gespielt wird
    var chip = [settings().region === 'eu' ? 'EU' : '', teamsOn() && players().indexOf(me()) >= 0 ? TEAM_NAME[teamOf(me())] : ''].filter(Boolean).join(' · '), tr = totalRounds();
    stage().hud({ round: Math.max(1, st.round || 1), rounds: '', score: (st.scores || {})[me()] || 0,
      chip: chip, kind: 'online', hp: d && players().indexOf(me()) >= 0 ? hpOf(mu) : null, mult: d ? (indivOn() ? unitMult(mu) : (st.mult || 1)) : null, vs: d && (st.units || []).length === 2 });
  }
  function renderRoundState() {
    var al = players().filter(function (id) { return !isOut(id); });
    var box = $('onlineWait'), mine = !!(st.guessed || {})[me()] || guessedKey === st.startAt;
    // Roter Rand, sobald ein Gegner getippt hat und du noch nicht: man erkennt sofort, dass die Zeit läuft
    var oppGuessed = al.some(function (id) { return id !== me() && !!(st.guessed || {})[id]; });
    stage().alert(oppGuessed && !mine && !spectator() && now() >= (st.startAt || 0));
    // Kein „x / y getippt“ mehr unter der Karte
    if (spectator()) { box.innerHTML = '<p>' + (isOut(me()) ? 'Ausgeschieden · du schaust zu' : 'Zuschauer') + '</p>'; box.classList.remove('hidden'); stage().setGuessLocked(true); }
    else if (mine) { box.innerHTML = '<p>' + ic('check') + ' Tipp gesendet</p>'; box.classList.remove('hidden'); stage().setGuessLocked(true); }
    else if (now() < (st.startAt || 0)) { box.classList.add('hidden'); stage().setGuessLocked(true); }
    else { box.classList.add('hidden'); stage().setGuessLocked(false); }
  }

  // Spielerleiste: Leben (Duell) bzw. Punkte, Haken bei „getippt“; bei Teams nach Teams gruppiert
  function memberChip(id) {
    var g = st.phase === 'round' && (st.guessed || {})[id];
    return '<span class="rs-mem' + (isOut(id) ? ' is-out' : '') + (online(id) || id === me() ? '' : ' is-off') + (id === me() ? ' is-me' : '') + '">' + avatar(id) + '<span class="rs-name">' + esc(nameOf(id)) + '</span>' + (g ? '<span class="rs-ok" title="getippt">' + ic('check') + '</span>' : '') + '</span>';
  }
  // Leben-Leiste oben in der Mitte wie bei GeoGuessr-Duellen: du links, Gegner (Team) rechts, Mitte = Runde + Schadensfaktor
  function vsSide(u, right) {
    var g = st.phase === 'round', mem = unitMembers(u);
    var faces = mem.map(function (p) { var ok = g && (st.guessed || {})[p]; return '<span class="vs-face' + (ok ? ' ok' : '') + (isOut(p) ? ' out' : '') + '">' + avatar(p) + (ok ? '<i>' + ic('check') + '</i>' : '') + '</span>'; }).join('');
    return '<div class="vs-side' + (right ? ' right' : '') + (u === myUnit() ? ' me' : '') + (hpOf(u) <= 0 ? ' ko' : '') + '" style="--pc:' + unitColor(u) + '"><div class="vs-faces">' + faces + '</div><div class="vs-main"><span class="vs-name">' + esc(unitName(u)) + '</span>' + hpBar(hpOf(u), null, 'big') + '</div>' + (indivOn() ? '<b class="vs-um" title="Eigener Multiplikator">' + Logic.formatMult(unitMult(u)) + '</b>' : '') + '</div>';
  }
  function renderVs() {
    var el = $('vsBar'); if (!el) return false;
    var us = st.units || [];
    if (!(duel() && us.length === 2 && (st.phase === 'round' || st.phase === 'reveal'))) { el.classList.add('hidden'); el.dataset.sig = ''; return false; }
    var mine = us.indexOf(myUnit()) >= 0 ? myUnit() : us[0], other = us[0] === mine ? us[1] : us[0];
    var html = vsSide(mine, false) + '<div class="vs-mid"><small>Runde</small><b>' + (st.round || 1) + '</b>' + (indivOn() ? '' : '<span class="gg-mult-badge" title="Schaden pro Differenzpunkt">' + Logic.formatMult(st.mult || 1) + '</span>') + '</div>' + vsSide(other, true);
    if (el.dataset.sig !== html) { el.innerHTML = html; el.dataset.sig = html; }
    el.classList.remove('hidden');
    return true;
  }
  function renderRoster() {
    var el = $('roster'); if (!el) return;
    if (renderVs()) { el.classList.add('hidden'); return; }
    var d = duel(), html = '';
    if (teamsOn()) {
      html = (st.units || []).map(function (u) {
        var dead = d && hpOf(u) <= 0;
        return '<li class="rs-unit' + (dead ? ' is-out' : '') + (u === myUnit() ? ' is-me' : '') + '" style="--pc:' + unitColor(u) + '"><div class="rs-unit-head"><span class="rs-unit-name">' + esc(unitName(u)) + '</span>' +
          (d ? hpBar(hpOf(u), null, 'mini') : '<span class="rs-pts">' + fmt((st.uscore || {})[u] || 0) + '</span>') + '</div><div class="rs-mems">' + unitMembers(u).map(memberChip).join('') + '</div></li>';
      }).join('');
    } else {
      var list = players().slice().sort(function (a, b) { return (isOut(a) - isOut(b)) || (d ? hpOf(b) - hpOf(a) : 0) || (((st.scores || {})[b] || 0) - ((st.scores || {})[a] || 0)); });
      html = list.map(function (id) {
        var g = st.phase === 'round' && (st.guessed || {})[id];
        return '<li class="rs-row' + (id === me() ? ' is-me' : '') + (isOut(id) ? ' is-out' : '') + (online(id) || id === me() ? '' : ' is-off') + '" style="--pc:' + colorOf(id) + '">' + avatar(id) +
          '<span class="rs-main"><span class="rs-name">' + esc(nameOf(id)) + '</span>' + (d ? hpBar(hpOf(id), null, 'mini') : '') + '</span>' +
          (d ? '' : '<span class="rs-pts">' + fmt((st.scores || {})[id] || 0) + '</span>') + (g ? '<span class="rs-ok" title="getippt">' + ic('check') + '</span>' : '') + '</li>';
      }).join('');
    }
    if (el.dataset.sig !== html) { el.innerHTML = html; el.dataset.sig = html; }
    el.classList.remove('hidden');
  }

  // Auflösung: Ort, deine Punkte (groß), Schaden (Duell), alle Tipps
  function damageHtml(res) {
    if (!duel()) return '';
    var us = Object.keys(res.units).sort(function (a, b) { return res.units[b].pts - res.units[a].pts; });
    return '<div class="gg-dmg"><div class="gg-dmg-head"><span>Schaden</span><span class="gg-mult-badge" title="' + (indivOn() ? 'Multiplikator des Rundensiegers' : 'Schaden pro Differenzpunkt') + '">' + Logic.formatMult(res.mult || 1) + '</span></div><ul>' + us.map(function (u) {
      var x = res.units[u], ko = x.hp <= 0;
      return '<li class="' + (u === myUnit() ? 'me ' : '') + (ko ? 'ko ' : '') + (x.best ? 'best' : '') + '" style="--pc:' + unitColor(u) + '">' + unitAvatar(u) + '<span class="nm">' + esc(unitName(u)) + '</span>' + hpBar(x.hp, x.hp0) +
        (indivOn() && x.um != null ? '<span class="um" title="Eigener Multiplikator">' + Logic.formatMult(x.um) + '</span>' : '') + '<b class="dmg ' + (x.dmg > 0 ? 'hit' : x.best ? 'best' : '') + '">' + (ko ? 'KO' : x.dmg > 0 ? '−' + fmt(x.dmg) : x.best ? 'Bester Tipp' : '0') + '</b></li>';
    }).join('') + '</ul></div>';
  }
  // ── Ergebnis eines Duells als Vollseite: links du, rechts der Gegner, der Schaden fliegt in den Getroffenen ──
  function duelPair(res) {
    var us = (st.units || []).filter(function (u) { return res.units[u]; });
    if (us.length < 2) return null;
    var mine = us.indexOf(myUnit()) >= 0 ? myUnit() : us[0];
    var others = us.filter(function (u) { return u !== mine; });
    others.sort(function (a, b) { return (res.units[b].dmg > 0 ? 1 : 0) - (res.units[a].dmg > 0 ? 1 : 0) || (res.units[b].best ? 1 : 0) - (res.units[a].best ? 1 : 0) || hpOf(b) - hpOf(a); });
    return { mine: mine, other: others[0], count: us.length };
  }
  function duelHeadHtml(res, pr) {
    function side(u, right) {
      var x = res.units[u], ko = x.hp <= 0, note = ko ? 'KO' : x.dmg > 0 ? '−' + fmt(x.dmg) : x.best ? 'Bester Tipp' : '';
      // „hold“: Leben bleiben auf dem alten Stand, bis der Schaden einschlägt (playDuel)
      return '<div class="gd-side hold' + (right ? ' right' : '') + (u === pr.mine ? ' me' : '') + (ko ? ' ko' : '') + '" data-u="' + esc(u) + '">' +
        '<div class="gd-av">' + unitAvatar(u) + '</div><div class="gd-name">' + esc(unitName(u)) + '</div>' + hpBar(x.hp, x.hp0, 'big') +
        '<div class="gd-pts"><b class="gd-pts-num">' + fmt(x.pts) + '</b><small>Punkte</small></div><b class="gd-note' + (x.dmg > 0 ? ' is-dmg' : '') + '">' + note + '</b></div>';
    }
    return '<div class="gd-wrap">' + side(pr.mine, false) + '<div class="gd-mid"><small>Runde</small><b>' + res.n + '</b>' + (indivOn() ? '' : '<span class="gg-mult-badge" title="Schaden pro Differenzpunkt">' + Logic.formatMult(res.mult || 1) + '</span>') + '<span class="gd-next gg-next-note">' + (isLast() ? 'Ergebnis' : 'Weiter') + ' in <span id="revealLeft"></span></span><div class="gd-clash" aria-live="polite"></div></div>' + side(pr.other, true) + '</div>';
  }
  // Duell-Auflösung wie bei GeoGuessr, in dieser Reihenfolge:
  //   1. Karte: die Linien beider Tipps laufen in den Zielpunkt (provider.js, ca. 0,9 s, nach 320 ms neu eingepasst)
  //   2. Bei beiden Seiten zählen die Punkte hoch
  //   3. Beide Punktzahlen fliegen in die Mitte und prallen zusammen → dort entsteht der Schaden (Differenz × Multiplikator)
  //   4. Der Schaden fliegt aus der Mitte in den Verlierer: Treffer, Wackeln, Leben laufen herunter
  //   3b. Erst steht die Differenz da, dann knallt der Multiplikator drauf (Zahl zählt auf das Produkt), dann wird sie zum Minus-Schaden
  var DUEL_T = { pts: 1300, merge: 2000, mult: 700, neg: 750, fly: 600 };
  function countUp(el, to, dur) {
    if (!el) return;
    if (!dur) { el.textContent = fmt(to); return; }
    var t0 = performance.now();
    (function step(t) { var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); })(t0);
  }
  function playDuel(res, pr) {
    var head = $('duelHead'), reduced = !!(window.SpioniroUI && window.SpioniroUI.reducedMotion && window.SpioniroUI.reducedMotion());
    var sides = {}; head.querySelectorAll('.gd-side').forEach(function (el) { sides[el.dataset.u] = el; });
    var pair = [pr.mine, pr.other], loser = pair.filter(function (u) { return res.units[u].dmg > 0; })[0];
    var winner = loser && pair.filter(function (u) { return u !== loser; })[0];
    var mid = head.querySelector('.gd-mid'), clash = head.querySelector('.gd-clash');
    var later = function (ms, fn) { setTimeout(function () { if (mid && mid.isConnected) fn(); }, ms); };   // neue Runde → alte Animation verwerfen
    if (!sides[pr.mine] || !sides[pr.other]) { Object.keys(sides).forEach(function (u) { sides[u].classList.add('is-shown'); sides[u].classList.remove('hold'); }); return; }
    pair.forEach(function (u) {
      var x = res.units[u], n = sides[u].querySelector('.gd-pts-num'), h = sides[u].querySelector('.gg-hp .num');
      if (n) n.textContent = '0';
      if (h) h.textContent = fmt(x.hp0 == null ? x.hp : x.hp0);   // vor dem Treffer der alte Lebensstand
    });
    var showPts = function (dur) {
      pair.forEach(function (u) { sides[u].classList.add('pts-in'); countUp(sides[u].querySelector('.gd-pts-num'), res.units[u].pts, dur); });
    };
    var clashText = function () {
      if (!loser) return '<strong class="tie">Gleichstand</strong><small>kein Schaden</small>';
      var wp = res.units[winner].pts, lp = res.units[loser].pts, dmg = res.units[loser].dmg, diff = wp - lp;
      var m = diff > 0 ? Math.round(dmg / diff * 2) / 2 : 1;
      return '<strong class="gd-num neg">−' + fmt(dmg) + '</strong><small>(' + fmt(wp) + ' − ' + fmt(lp) + ') ' + Logic.formatMult(m) + '</small>';
    };
    var settle = function () { pair.forEach(function (u) { sides[u].classList.add('is-shown'); sides[u].classList.remove('hold'); }); };
    var hit = function () {
      settle();
      sides[loser].classList.add('is-hit');
      if (loser === pr.mine) stage().hurt('hit'); else if (winner === pr.mine) stage().hurt('best');
      sfx('click');
      var x = res.units[loser], num = sides[loser].querySelector('.gg-hp .num'), t0 = performance.now(), dur = 900;
      (function step(t) { var k = Math.min(1, (t - t0) / dur); if (num) num.textContent = fmt(Math.round(x.hp0 + (x.hp - x.hp0) * k)); if (k < 1 && head.isConnected) requestAnimationFrame(step); })(t0);
      var fl = document.createElement('b'); fl.className = 'gd-float'; fl.textContent = '−' + fmt(x.dmg); sides[loser].appendChild(fl); setTimeout(function () { fl.remove(); }, 1500);
      setTimeout(function () { if (sides[loser]) sides[loser].classList.remove('is-hit'); }, 900);
    };
    if (reduced || !mid || !clash) {
      showPts(0); if (clash) { clash.innerHTML = clashText(); clash.classList.add('on'); }
      if (loser) hit(); else settle();
      return;
    }
    later(DUEL_T.pts, function () { showPts(700); });
    later(DUEL_T.merge, function () {
      var hr = head.getBoundingClientRect(), c = clash.getBoundingClientRect();
      var cx = c.left + c.width / 2 - hr.left, cy = c.top + c.height / 2 - hr.top, done = 0;
      pair.forEach(function (u) {
        var r = sides[u].querySelector('.gd-pts-num').getBoundingClientRect();
        var fx = r.left + r.width / 2 - hr.left, fy = r.top + r.height / 2 - hr.top;
        var chip = document.createElement('div'); chip.className = 'gd-chip' + (u === winner ? ' win' : u === loser ? ' lose' : '');
        chip.textContent = fmt(res.units[u].pts); chip.style.left = fx + 'px'; chip.style.top = fy + 'px'; head.appendChild(chip);
        sides[u].classList.add('pts-sent');
        var to = 'translate(calc(-50% + ' + (cx - fx) + 'px),calc(-50% + ' + (cy - fy) + 'px))';
        chip.animate([
          { transform: 'translate(-50%,-50%) scale(1)' },
          { transform: to + ' scale(.75)', offset: .8 },
          { transform: to + ' scale(.25)', opacity: 0 }
        ], { duration: 560, easing: 'cubic-bezier(.55,0,.75,.6)', fill: 'both' }).onfinish = function () {
          chip.remove();
          if (++done < 2) return;
          // Zusammenprall: in der Mitte steht zuerst die Differenz
          if (!loser) { clash.innerHTML = clashText(); clash.classList.add('on'); sfx('win'); later(400, settle); return; }
          var wp = res.units[winner].pts, lp = res.units[loser].pts, dmg = res.units[loser].dmg, diff = wp - lp;
          var m = diff > 0 ? Math.round(dmg / diff * 2) / 2 : 1;
          clash.innerHTML = '<strong class="gd-num">' + fmt(diff) + '</strong><small>' + fmt(wp) + ' − ' + fmt(lp) + '</small>';
          clash.classList.add('on'); sfx('click');
          // Multiplikator wird draufgehauen, die Zahl zählt auf das Produkt hoch
          later(DUEL_T.mult, function () {
            var slam = document.createElement('span'); slam.className = 'gd-slam'; slam.textContent = Logic.formatMult(m); clash.appendChild(slam);
            clash.classList.remove('jolt'); void clash.offsetWidth; clash.classList.add('jolt'); sfx('click');
            var num = clash.querySelector('.gd-num'), t0 = performance.now();
            (function step(t) { var k = Math.min(1, (t - t0) / 420); if (num) num.textContent = fmt(Math.round(diff + (dmg - diff) * k)); if (k < 1 && num && num.isConnected) requestAnimationFrame(step); })(t0);
          });
          // … und wird zum Schaden
          later(DUEL_T.mult + DUEL_T.neg, function () {
            var num = clash.querySelector('.gd-num'), sm = clash.querySelector('small');
            if (num) { num.textContent = '−' + fmt(dmg); num.classList.add('neg'); }
            if (sm) sm.textContent = fmt(diff) + ' ' + Logic.formatMult(m) + ' = Schaden';
          });
          later(DUEL_T.mult + DUEL_T.neg + DUEL_T.fly, function () {
            var b = sides[loser].querySelector('.gd-av').getBoundingClientRect(), hr2 = head.getBoundingClientRect(), c2 = clash.getBoundingClientRect();
            var sx = c2.left + c2.width / 2 - hr2.left, sy = c2.top + c2.height / 2 - hr2.top, tx = b.left + b.width / 2 - hr2.left, ty = b.top + b.height / 2 - hr2.top;
            var fly = document.createElement('div'); fly.className = 'gd-fly'; fly.textContent = '−' + fmt(res.units[loser].dmg); fly.style.left = sx + 'px'; fly.style.top = sy + 'px'; head.appendChild(fly);
            clash.classList.add('sent');
            fly.animate([
              { transform: 'translate(-50%,-50%) scale(1.15)', opacity: 1 },
              { transform: 'translate(calc(-50% + ' + (tx - sx) + 'px),calc(-50% + ' + (ty - sy) + 'px)) scale(1.5)', opacity: 1 }
            ], { duration: 520, easing: 'cubic-bezier(.55,0,.85,.45)', fill: 'both' }).onfinish = function () { fly.remove(); hit(); };
          });
        };
      });
    });
  }
  function renderReveal() {
    var res = (st.results || [])[(st.results || []).length - 1]; if (!res) return;
    var ids = Object.keys(res.players);
    var items = ids.filter(function (id) { return res.players[id].lat != null; }).map(function (id) { return { lat: res.players[id].lat, lng: res.players[id].lng, color: colorOf(id), label: initials(id), html: avatarInner(id), me: id === me() }; });
    var rows = ids.map(function (id) { return Object.assign({ pid: id }, res.players[id]); }).sort(function (a, b) { return b.pts - a.pts || a.dist - b.dist; });
    var mine = res.players[me()], tm = teamsOn(), unitPts = mine ? (res.units[myUnit()] || {}).pts : null;
    var pr = duel() ? duelPair(res) : null;
    var head = mine
      ? meterHtml(mine.pts) + '<div class="gg-res-sub">' + (mine.lat == null ? 'Kein Tipp' : esc(Logic.formatDistance(mine.dist)) + ' daneben') + (tm && unitPts != null && unitPts !== mine.pts ? ' · <b>Team zählt mit ' + fmt(unitPts) + '</b>' : tm ? ' · <b>Dein Tipp zählt fürs Team</b>' : '') + '</div>'
      : '<div class="gg-res-sub">Du schaust zu</div>';
    var html = '<div class="gg-online-res">' +
      '<div class="gg-res-me">' + head + '</div>' +
      '<div class="gg-online-place">' + ic('flag') + ' ' + esc(Logic.placeName(res.name || '')) + (res.country ? ' · ' + esc(res.country) : '') + '</div>' +
      (pr && pr.count === 2 ? '' : damageHtml(res)) +
      '<ol class="gg-online-rank">' + rows.map(function (r) {
        var u = unitOf(r.pid), counts = tm && (res.units[u] || {}).pts === r.pts && r.pts > 0;
        return '<li class="' + (r.pid === me() ? 'me' : '') + (counts ? ' counts' : '') + '" style="--pc:' + colorOf(r.pid) + '">' + avatar(r.pid) + '<span class="nm">' + esc(nameOf(r.pid)) + '</span><span class="d">' + (r.lat == null ? '–' : esc(Logic.formatDistance(r.dist))) + '</span>' +
          '<span class="gg-mini" title="' + fmt(r.pts) + ' von 5.000"><i style="--w:' + pct(r.pts, 5000) + '%"></i></span><b>' + fmt(r.pts) + '</b></li>';
      }).join('') + '</ol>' +
      (pr && pr.count === 2 ? '' : '<p class="gg-note gg-next-note">' + (isLast() ? 'Ergebnis' : 'Weiter') + ' in <span id="revealLeft"></span></p>') + '</div>';
    stage().onlineReveal(items, { lat: res.lat, lng: res.lng }, html, 'Runde ' + res.n + ': ' + Logic.placeName(res.name || ''), pr ? duelHeadHtml(res, pr) : '');
    // Schadensanzeige: Treffer / bester Tipp deiner Seite
    var mu = res.units[myUnit()];
    if (pr) playDuel(res, pr);                                              // Treffer-Animation (löst bei Treffer selbst das Wackeln aus)
    else if (mu && duel()) { if (mu.dmg > 0) stage().hurt('hit'); else if (mu.best) stage().hurt('best'); }
    sfx(mine && mine.pts >= 4000 ? 'win' : 'click');
  }
  function isLast() { var pl = Number(st.planned) || totalRounds(); return (pl > 0 && st.round >= pl) || liveUnits().length <= 1; }

  // ── Lobby ──────────────────────────────────────────────────────────────────
  function shownSettings() {
    var p = settingsPending && Date.now() - settingsPending.at < 2500 ? settingsPending.v : null;
    var s = Object.assign({ rounds: 0, time: 0, move: true, mm: 'move', mode: 'duel', hp: 6000, teams: 0, rush: true, rushSec: 15, multMode: 'slow', indiv: false, region: 'world' }, settings(), p || {});
    if (!s.mm) s.mm = s.move === false ? 'nomove' : 'move';
    if (s.rushSec == null) s.rushSec = s.rush ? 15 : 0;
    return s;
  }
  function lobbyTeamCounts(list) {
    var c = [0, 0]; list.forEach(function (m) { if (m.player_id === me() || online(m.player_id)) c[teamOf(m.player_id)]++; }); return c;
  }
  function renderLobby() {
    var host = isHost(), s = shownSettings(), meId = me(), tm = Number(s.teams) === 2;
    var list = members.length ? members : [{ player_id: meId, player_name: myName(), last_seen: new Date().toISOString() }];
    var view = tm ? list.slice().sort(function (a, b) { return teamOf(a.player_id) - teamOf(b.player_id); }) : list;
    $('lobbyCount').textContent = '(' + list.length + '/8)';
    var html = view.map(function (m) {
      var id = m.player_id, h = id === hostId, t = teamOf(id);
      var tags = (id === meId ? '<span class="tag tag--me">Du</span>' : '') + (h ? '<span class="tag tag--host">Host</span>' : '');
      var team = tm ? '<button type="button" class="team-pick" data-team="' + t + '" data-team-pid="' + esc(id) + '"' + (id === meId || host ? '' : ' disabled') + ' aria-label="' + TEAM_NAME[t] + ' – wechseln">' + TEAM_SHORT[t] + '</button>' : '';
      var kick = host && id !== meId ? '<button type="button" class="kick' + (kickArmed === id ? ' is-confirm' : '') + '" data-kick="' + esc(id) + '" aria-label="' + esc(nameOf(id)) + ' entfernen">' + (kickArmed === id ? 'Entfernen?' : '✕') + '</button>' : '';
      var isNew = lobbyKnown && !lobbyKnown.has(id);
      return '<li class="lp' + (tm ? ' lp--t' + t : '') + (online(id) || id === meId ? '' : ' is-off') + (isNew ? ' is-new' : '') + '">' + avatar(id) + '<span class="lp-name"' + profileAttrs(id) + '>' + esc(nameOf(id)) + '</span>' + tags + team + friendAction(id) + kick + '</li>';
    }).join('');
    var ul = $('lobbyPlayers');
    var sig = JSON.stringify([view.map(function (m) { return [m.player_id, nameOf(m.player_id), prof(m.player_id).a, m.player_id === meId || online(m.player_id), teamOf(m.player_id)]; }), hostId, kickArmed, tm, host]);
    if (ul.dataset.sig !== sig) { ul.innerHTML = html; ul.dataset.sig = sig; lobbyKnown = new Set(list.map(function (m) { return m.player_id; })); }
    $('shuffleBtn').classList.toggle('hidden', !(host && tm));
    // Einstellungen
    var d = s.mode === 'duel';
    $('valRounds').textContent = s.rounds === 0 ? '∞' : s.rounds; $('lblRounds').textContent = d ? 'Rundenlimit' : 'Runden';
    document.querySelectorAll('#lobby [data-step]').forEach(function (b) {
      var dir = Number(b.dataset.dir), v = s[b.dataset.step];
      b.disabled = !host || (v === 0 ? dir > 0 : (dir < 0 ? v <= 3 : (v >= 10 && !d)));
    });
    var chipSet = function (sel, attr, val) { document.querySelectorAll(sel + ' .chip').forEach(function (b) { var on = String(b.getAttribute(attr)) === String(val); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !host; }); };
    chipSet('#regionChips', 'data-region', s.region);
    chipSet('#modeChips', 'data-mode', s.mode); chipSet('#hpChips', 'data-hp', s.hp); chipSet('#teamChips', 'data-teams', s.teams); chipSet('#timeChips', 'data-time', s.time);
    chipSet('#rushChips', 'data-rush', s.rushSec); chipSet('#moveChips', 'data-mm', s.mm); chipSet('#multChips', 'data-mult', s.multMode);
    $('teamsRow').classList.toggle('hidden', d); $('timeRow').classList.toggle('hidden', d);   // Teams und Rundenzeit nur im Punktemodus
    $('setSummary').textContent = (s.region === 'eu' ? 'EU · ' : '') + (d ? 'Duell' : 'Punkte') + ' · ' + (s.rounds === 0 ? '∞ Runden' : s.rounds + ' Runden') + (d ? ' · ' + fmt(s.hp) + ' Leben' : (s.time ? ' · ' + s.time + ' s' : '') + (tm ? ' · 2 Teams' : '')) + ' · ' + ({ move: 'Bewegen', nomove: 'Ohne Bewegen', nmpz: 'NMPZ' }[s.mm] || '');
    $('hpRow').classList.toggle('hidden', !d); $('multRow').classList.toggle('hidden', !d); $('indivRow').classList.toggle('hidden', !d); $('multHint').classList.toggle('hidden', !d);
    var sw = function (id, on) { var el = $(id); el.setAttribute('aria-checked', String(!!on)); el.disabled = !host; };
    sw('setIndiv', s.indiv);
    $('moveHint').textContent = { move: 'Herumlaufen, drehen und zoomen.', nomove: 'Nur drehen und zoomen.', nmpz: 'Alles gesperrt: kein Laufen, Drehen oder Zoomen.' }[s.mm] || '';
    var step = Logic.multStep(s.multMode);
    $('multHint').textContent = s.indiv
      ? (step > 0 ? 'Jeder hat einen eigenen Multiplikator (Start ×1), der nur beim Rundensieg um +' + String(step).replace('.', ',') + ' steigt. Der Schaden nutzt den Multiplikator des Siegers.' : 'Der Schaden bleibt immer ×1.')
      : ({ off: 'Der Schaden bleibt immer ×1.', slow: 'Steigt alle 2 Runden um 0,5 (×1, ×1, ×1,5, ×1,5, ×2 …).', fast: 'Steigt jede Runde um 0,5 (×1, ×1,5, ×2 …).', rapid: 'Steigt jede Runde um 1 (×1, ×2, ×3 …).' }[s.multMode] || '');
    $('modeHint').textContent = d
      ? 'Duell: Wer schlechter tippt als der Beste, verliert Leben (Punktedifferenz × Schadensmultiplikator). Bei 0 scheidet man aus' + (s.rounds === 0 ? '; gespielt wird, bis jemand 0 Leben hat.' : '.') + (tm ? ' Im Team zählt der beste Tipp, die Leben teilt ihr euch.' : '')
      : 'Punkte: Wer nach allen Runden die meisten Punkte hat, gewinnt.' + (tm ? ' Im Team zählt der beste Tipp.' : '');
    $('lobbySettingsNote').classList.toggle('hidden', host);
    var active = list.filter(function (m) { return m.player_id === meId || online(m.player_id); }).length, tc = lobbyTeamCounts(list);
    var needTeams = tm && (tc[0] < 1 || tc[1] < 1);
    var start = $('startBtn'); start.classList.toggle('hidden', !host);
    if (!startBusy) { start.disabled = active < 2 || needTeams; start.textContent = active < 2 ? 'Warte auf Mitspieler …' : needTeams ? 'Jedes Team braucht Spieler' : 'Spiel starten'; }
    var ls = $('lobbyStatus');
    if (!ls.classList.contains('error') && !startBusy) ls.textContent = host ? '' : 'Der Host startet das Spiel.';
  }
  function lobbyStatus(t) { var ls = $('lobbyStatus'); ls.classList.remove('error'); ls.textContent = t; }
  function lobbyError(t) { var ls = $('lobbyStatus'); ls.textContent = t; ls.classList.add('error'); clearTimeout(lobbyError.t); lobbyError.t = setTimeout(function () { ls.classList.remove('error'); renderLobby(); }, 4500); }
  function configure(change) {
    if (!isHost() || !room) return;
    var base = shownSettings();
    var nv = Object.assign({}, base, change);
    // Duell: unbegrenzte Runden, keine Teams, keine Rundenzeit (nur im Punktemodus einstellbar)
    if (change.mode === 'duel' && base.mode !== 'duel') { nv.rounds = 0; nv.teams = 0; nv.time = 0; }
    if (nv.mode !== 'duel') {
      if (Number(nv.rounds) === 0) nv.rounds = 5;                              // ∞ gibt es nur im Duell (wie auf dem Server)
      if (change.mode === 'points' && Number(nv.time) === 0) nv.time = 60;
    }
    settingsPending = { v: nv, at: Date.now() }; renderLobby();
    clearTimeout(cfgTimer);
    cfgTimer = setTimeout(function () {
      var v = settingsPending.v;
      rpc('geo_room_configure', args({ p_settings: { rounds: v.rounds, time: v.time, mm: v.mm, mode: v.mode, hp: v.hp, teams: v.teams, rushSec: v.rushSec, multMode: v.multMode, indiv: !!v.indiv, region: v.region } })).catch(function (e) { lobbyError(errText(e)); });
    }, 180);
  }
  async function setTeam(pid, team) { try { await rpc('geo_room_team', args({ p_team: team, p_target: pid })); pullRoom(); } catch (e) { lobbyError(errText(e)); } }
  async function shuffleTeams() { try { await rpc('geo_room_shuffle', args()); pullRoom(); } catch (e) { lobbyError(errText(e)); } }
  // Host: Kandidaten holen, Street-View-Abdeckung im Browser prüfen, Plan an den Server geben
  async function startGame() {
    if (!isHost() || startBusy) return;
    startBusy = true;
    var b = $('startBtn'), b2 = $('againBtn'); b.disabled = true; if (b2) b2.disabled = true; lobbyStatus('Orte werden geprüft …');
    try {
      var provider = await stage().ensureProvider();
      var cands = ((await rpc('geo_room_candidates', args())) || []).map(Logic.normalizePlanItem), want = shownSettings().rounds || 8, plan = [];
      for (var i = 0; i < cands.length && plan.length < want; i++) {
        var hit = await provider.findPanorama(cands[i]);
        if (hit) plan.push({ id: cands[i].id, pano: hit.pano, lat: hit.lat, lng: hit.lng });
      }
      var ge = window.GeoProvider && window.GeoProvider.lastError && window.GeoProvider.lastError();
      if (plan.length < 3 && ge) throw Object.assign(new Error(ge.message), { google: true });
      if (plan.length < 3) throw new Error('Zu wenige Orte mit Straßenansicht – bitte noch einmal versuchen.');
      await rpc('geo_room_start', args({ p_plan: plan }));
      lobbyStatus('');
    } catch (e) { lobbyError(e.google ? e.message : e.config ? 'Die Straßenansicht ist nicht eingerichtet (Google-Maps-Schlüssel fehlt).' : errText(e)); if (b2) { var fw = $('finalWait'); fw.textContent = errText(e); fw.classList.remove('hidden'); } }
    finally { startBusy = false; b.disabled = false; if (b2) b2.disabled = false; renderLobby(); }
  }
  // Unbegrenzte Partie: der Host prüft rechtzeitig neue Orte und legt sie nach (sonst endet die Partie, wenn der Plan leer ist)
  var extending = false, extendTry = 0;
  async function maybeExtend() {
    if (extending || !room || !isHost() || Number(settings().rounds) !== 0 || settings().mode !== 'duel') return;
    if (st.phase !== 'round' && st.phase !== 'reveal') return;
    var planned = Number(st.planned) || 0;
    if (planned >= 50 || planned - (st.round || 0) > 4 || Date.now() - extendTry < 6000) return;
    extending = true; extendTry = Date.now();
    var id = room.id;
    try {
      var provider = await stage().ensureProvider();
      var cands = ((await rpc('geo_room_candidates', args())) || []).map(Logic.normalizePlanItem), plan = [];
      for (var i = 0; i < cands.length && plan.length < 6; i++) {
        var hit = await provider.findPanorama(cands[i]);
        if (hit) plan.push({ id: cands[i].id, pano: hit.pano, lat: hit.lat, lng: hit.lng });
      }
      if (plan.length && room && room.id === id && (st.phase === 'round' || st.phase === 'reveal')) await rpc('geo_room_extend', args({ p_plan: plan }));
    } catch (_) { /* nächster Versuch nach 6 s */ }
    finally { extending = false; if (room) pullRoom(); }
  }
  async function kick(id) {
    if (kickArmed !== id) { kickArmed = id; renderLobby(); setTimeout(function () { if (kickArmed === id) { kickArmed = null; renderLobby(); } }, 3500); return; }
    kickArmed = null;
    try { await rpc('geo_room_kick', args({ p_target: id })); pullMembers(); } catch (e) { lobbyError(errText(e)); }
  }

  // ── Runde ──────────────────────────────────────────────────────────────────
  async function submit(g) {
    if (!room || st.phase !== 'round' || spectator()) return false;
    var round = st.round, key = st.startAt;
    try {
      await rpc('geo_room_guess', args({ p_round: round, p_lat: g.lat, p_lng: g.lng }));
      guessedKey = key; pullRoom(); renderRoundState();
      return true;
    } catch (e) {
      var m = errText(e);
      if (/schon vorbei|abgelaufen/.test(m)) { toast('Die Runde ist schon vorbei.'); pullRoom(); syncNow(); }
      else toast(m);
      return false;
    }
  }
  async function next() {
    if (!isHost() || st.phase !== 'reveal' || nextBusy) return;
    nextBusy = true;
    try { await rpc('geo_room_next', args()); pullRoom(); } catch (e) { toast(errText(e)); }
    finally { nextBusy = false; }
  }
  async function toLobby() { try { await rpc('geo_room_to_lobby', args()); pullRoom(); } catch (e) { toast(errText(e)); } }

  // Takt (250 ms): Countdown, Frist (inkl. Eile-Timer), Auflösungs-Countdown, fällige Übergänge sofort anstoßen
  function tick() {
    if (!room) return;
    maybeExtend();
    var S = stage(), n = now(), due = 0;
    if (st.phase === 'round') {
      var left = (st.startAt || 0) - n;
      S.countdown(left > 0 ? Math.ceil(left / 1000) : null, st.round);
      if (left <= 0 && unlockedKey !== st.startAt) { unlockedKey = st.startAt; renderRoundState(); }
      if (left <= 0 && st.deadline > 0) {
        var sec = Math.max(0, Math.ceil((st.deadline - n) / 1000));
        S.timer(sec, !!st.rush);
        if (sec === 0) S.autoSubmit();
        if (n > st.deadline + 300) due = 1;
      } else S.timer(null);
    } else if (st.phase === 'reveal') {
      S.countdown(null); S.timer(null);
      var rl = Math.max(0, Math.ceil(((st.deadline || 0) - n) / 1000)), el = $('revealLeft'); if (el) el.textContent = rl + ' s';
      if (n > (st.deadline || 0) + 300) due = 1;
    } else { S.countdown(null); S.timer(null); }
    if (due && Date.now() - lastDueSync > 1500) { lastDueSync = Date.now(); syncNow().then(pullRoom); }
  }

  // ── Endstand ───────────────────────────────────────────────────────────────
  function unitRanking() {
    var d = duel(), ko = {};
    (st.results || []).forEach(function (r) { (r.ko || []).forEach(function (u) { ko[u] = r.n; }); });
    var dist = function (u) { return unitMembers(u).reduce(function (a, p) { return a + ((st.dist || {})[p] || 0); }, 0); };
    return (st.units || []).map(function (u, i) { return { u: u, hp: hpOf(u), alive: !d || hpOf(u) > 0, ko: ko[u] || 999, pts: (st.uscore || {})[u] || 0, dist: dist(u), i: i }; })
      .sort(function (a, b) {
        if (d) return ((b.alive ? 1 : 0) - (a.alive ? 1 : 0)) || (a.alive ? (b.hp - a.hp) : (b.ko - a.ko)) || (b.pts - a.pts) || (a.i - b.i);
        return (b.pts - a.pts) || (a.dist - b.dist) || (a.i - b.i);
      });
  }
  function renderFinal() {
    var ur = unitRanking(), meId = me(), d = duel(), tm = teamsOn();
    var sig = JSON.stringify([ur, hostId, (st.results || []).length, Object.keys(st.profiles || {}).length]);
    if (finalShown && $('final').dataset.sig === sig) { buttonsFinal(); return; }
    $('final').dataset.sig = sig;
    var top = ur.slice(0, 3);
    // 1 gegen 1 im Duell: eigener Endstand – links der Sieger (springt, Krone), rechts der Verlierer (weint)
    var vs1 = d && !tm && ur.length === 2;
    $('podium').classList.toggle('hidden', vs1); $('duelFinal').classList.toggle('hidden', !vs1);
    $('finalTable').closest('.final-table-wrap').classList.toggle('hidden', vs1);
    $('finalTitle').textContent = 'Endstand';
    if (vs1) {
      var w = ur[0], l = ur[1], tie = w.alive && l.alive && w.hp === l.hp && w.pts === l.pts;
      var inGameMe = players().indexOf(meId) >= 0;
      $('finalTitle').textContent = tie ? 'Unentschieden' : !inGameMe ? unitName(w.u) + ' gewinnt' : w.u === meId ? 'Du hast gewonnen!' : 'Knapp daneben!';
      // Punkte direkt unter dem Namen (Wunsch 2026-11: keine Tabelle mehr im 1 gegen 1)
      // Gemeinsame Komponente (games/shared/versus-end.js): Punkte direkt unter dem Namen, keine Tabelle
      var vsData = function (x, won) {
        var dist = (st.dist || {})[x.u] || 0;
        return { avatar: avatar(x.u), name: unitName(x.u), me: x.u === meId, attrs: profileAttrs(x.u), pts: fmt(x.pts),
          stat: (x.alive ? fmt(x.hp) + ' Leben' : 'KO') + ' · ' + Logic.formatDistance(dist) + ' daneben',
          tag: tie ? 'Unentschieden' : won ? 'Sieg' : x.alive ? 'Niederlage' : 'KO' };
      };
      $('duelFinal').innerHTML = window.SpioniroVersusEnd.html({ winner: vsData(w, true), loser: vsData(l, false), tie: tie });
    }
    $('podium').innerHTML = vs1 ? '' : top.map(function (x, i) {
      return '<div class="pod pod--' + (i + 1) + '">' + unitAvatar(x.u) + '<span class="pod-name"' + (isTeamUnit(x.u) ? '' : profileAttrs(x.u)) + '>' + esc(unitName(x.u)) + '</span><span class="pod-pts">' + (d ? (x.alive ? fmt(x.hp) + ' Leben' : 'KO') : fmt(x.pts) + ' Punkte') + '</span><div class="pod-step">' + (i + 1) + '</div></div>';
    }).join('');
    var rankOf = {}; ur.forEach(function (x, i) { rankOf[x.u] = i + 1; });
    $('teamWrap').classList.toggle('hidden', !tm);
    if (tm) {
      $('teamTable').querySelector('tbody').innerHTML = ur.map(function (x, i) {
        return '<tr class="' + (x.u === myUnit() ? 'is-me' : '') + '" style="--pc:' + unitColor(x.u) + '"><td>' + (i + 1) + '</td><td><span class="ft-name">' + unitAvatar(x.u) + esc(unitName(x.u)) + ' <small>' + unitMembers(x.u).map(function (p) { return esc(nameOf(p)); }).join(', ') + '</small></span></td><td>' + fmt(x.pts) + '</td><td>' + (d ? (x.alive ? fmt(x.hp) : 'KO') : '–') + '</td></tr>';
      }).join('');
    }
    var prs = players().map(function (p, i) { return { id: p, u: unitOf(p), pts: (st.scores || {})[p] || 0, dist: (st.dist || {})[p] || 0, i: i }; })
      .sort(function (a, b) { return (rankOf[a.u] - rankOf[b.u]) || (b.pts - a.pts) || (a.dist - b.dist) || (a.i - b.i); });
    var rank = 0, lastKey = null;
    $('finalTable').querySelector('tbody').innerHTML = prs.map(function (p, i) {
      var key = (tm ? rankOf[p.u] : '') + ':' + p.pts + ':' + p.dist; if (key !== lastKey) { rank = i + 1; lastKey = key; }
      var best = (st.results || []).reduce(function (m, r) { var x = r.players[p.id]; return x ? Math.max(m, x.pts) : m; }, 0);
      var hp = hpOf(p.u);
      return '<tr class="' + (p.id === meId ? 'is-me' : '') + '"><td>' + rank + '</td><td><span class="ft-name"' + profileAttrs(p.id) + '>' + avatar(p.id) + esc(nameOf(p.id)) + '</span></td><td>' + fmt(p.pts) + '</td><td>' + esc(Logic.formatDistance(p.dist)) + '</td><td>' + fmt(best) + '</td><td>' + (d ? (hp > 0 ? fmt(hp) : 'KO') : '–') + '</td></tr>';
    }).join('');
    if (!finalShown) {
      finalShown = Date.now(); sfx('win');
      if (top[0] && unitMembers(top[0].u).indexOf(meId) >= 0) confetti(120);
    }
    buttonsFinal();
  }
  function buttonsFinal() {
    var host = isHost();
    $('againBtn').classList.toggle('hidden', !host); $('toLobbyBtn').classList.toggle('hidden', !host); $('finalWait').classList.toggle('hidden', host);
  }

  // ── Social / Einladen (wie Zeichnen & Raten) ───────────────────────────────
  var joinPath = function () { return '/games/geo/?join=' + encodeURIComponent(room ? room.code : ''); };
  var shareUrl = function () { return (['localhost', '127.0.0.1'].indexOf(location.hostname) >= 0 ? 'https://spioniro.de' : location.origin) + joinPath(); };
  function syncSocial() {
    if (!room || !window.SpioniroSocial || !window.SpioniroSocial.setGameContext) return;
    var phase = st.phase || 'lobby', size = members.length || 1, sig = room.id + '|' + phase + '|' + size;
    if (sig === socialSig) return; socialSig = sig;
    window.SpioniroSocial.setGameContext({ gameId: 'geo', lobbyId: room.id, matchId: room.id, joinUrl: joinPath(), status: phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', lateJoin: phase === 'lobby' || phase === 'final', capacity: 8, size: size }).catch(function () {});
  }
  function setInviteStatus(m, err) { var el = $('inviteStatus'); el.textContent = m; el.classList.toggle('error', !!err); }
  function inviteRow(f) {
    var name = String(f.display_name || f.username || 'Spieler');
    var av = window.SpioniroUI && window.SpioniroUI.avatar ? window.SpioniroUI.avatar(f.avatar || '', '') : esc(name.slice(0, 1));
    return '<div class="invite-person"><span class="invite-avatar" aria-hidden="true">' + av + '</span><span class="invite-name">' + esc(name) + '</span><button type="button" data-invite-user="' + esc(f.user_id) + '">Einladen</button></div>';
  }
  async function openInvite() {
    if (!room) return;
    $('inviteModal').classList.remove('hidden');
    $('inviteFriendsView').classList.remove('hidden'); $('inviteShareView').classList.add('hidden'); $('inviteShareToggle').textContent = 'Teilen'; setInviteStatus(''); $('inviteClose').focus();
    if (!acc() || !window.SpioniroSocial) { $('inviteOnline').innerHTML = '<p class="invite-empty">Melde dich an, um Freunde einzuladen.</p>'; $('inviteOffline').innerHTML = '<p class="invite-empty">Den Link kannst du auch ohne Account teilen.</p>'; return; }
    $('inviteOnline').innerHTML = '<p class="invite-empty">Freunde werden geladen …</p>'; $('inviteOffline').innerHTML = '';
    try {
      var data = await window.SpioniroSocial.FriendService.getFriends();
      var friends = (Array.isArray(data) ? data : []).filter(function (f) { return f.relationship === 'accepted'; });
      var on = friends.filter(function (f) { return f.presence && f.presence.status && f.presence.status !== 'OFFLINE'; }), off = friends.filter(function (f) { return on.indexOf(f) < 0; });
      $('inviteOnline').innerHTML = on.length ? on.map(inviteRow).join('') : '<p class="invite-empty">Gerade ist niemand online.</p>';
      $('inviteOffline').innerHTML = off.length ? off.map(inviteRow).join('') : '<p class="invite-empty">Keine weiteren Freunde.</p>';
    } catch (e) { setInviteStatus(errText(e), true); }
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
    if (sharing) {
      var t = $('inviteQr'); t.replaceChildren(); t.textContent = 'QR-Code wird geladen …';
      try { await loadQr(); t.replaceChildren(); new window.QRCode(t, { text: shareUrl(), width: 196, height: 196 }); } catch (_) { t.textContent = 'QR-Code nicht verfügbar – nutze den Link.'; }
    }
  }
  async function copyText(text, okMsg, target) {
    try { await navigator.clipboard.writeText(text); if (target) target.textContent = okMsg; else setInviteStatus(okMsg); sfx('pop'); }
    catch (_) { if (target) target.textContent = 'Kopieren nicht verfügbar.'; else setInviteStatus('Kopieren nicht verfügbar.', true); }
  }
  async function sendInvite(btn) {
    if (!room) return; btn.disabled = true;
    try { await window.SpioniroSocial.InviteService.sendInvite(btn.dataset.inviteUser, { gameId: 'geo', lobbyId: room.id, matchId: room.id, joinUrl: joinPath() }); btn.textContent = 'Gesendet'; }
    catch (e) { btn.disabled = false; setInviteStatus(errText(e), true); }
  }

  function wire() {
    var q = function (id, fn) { var el = $(id); if (el) el.onclick = fn; };
    q('lobbyCode', function () { copyText(room ? room.code : '', 'Code kopiert', $('lobbyHint')); });
    q('inviteBtn', openInvite); q('inviteClose', closeInvite); q('inviteShareToggle', toggleShare);
    q('inviteCopy', function () { copyText(shareUrl(), 'Link kopiert.'); }); q('inviteCopyButton', function () { copyText(shareUrl(), 'Link kopiert.'); });
    q('inviteNativeShare', async function () { if (!navigator.share) return copyText(shareUrl(), 'Link kopiert.'); try { await navigator.share({ title: 'GeoGuessr', text: 'Komm in meine Lobby!', url: shareUrl() }); } catch (_) {} });
    var modal = $('inviteModal');
    if (modal) modal.onclick = function (e) { if (e.target === modal) closeInvite(); var b = e.target.closest('[data-invite-user]'); if (b) sendInvite(b); };
    document.querySelectorAll('#lobby [data-step]').forEach(function (b) {
      b.addEventListener('click', function () {
        var s = shownSettings(), dir = Number(b.dataset.dir), v = s.rounds, n;
        if (v === 0) n = dir < 0 ? 10 : 0;                                    // ∞ → 10
        else if (v >= 10 && dir > 0) n = s.mode === 'duel' ? 0 : 10;          // 10 → ∞ (nur im Duell)
        else n = Math.max(3, Math.min(10, v + dir));
        configure({ rounds: n });
      });
    });
    var chips = function (id, attr, key, num) { var el = $(id); if (el) el.onclick = function (e) { var b = e.target.closest('[' + attr + ']'); if (!b || b.disabled) return; var o = {}; o[key] = num ? Number(b.getAttribute(attr)) : b.getAttribute(attr); configure(o); }; };
    chips('timeChips', 'data-time', 'time', true); chips('modeChips', 'data-mode', 'mode', false); chips('hpChips', 'data-hp', 'hp', true); chips('teamChips', 'data-teams', 'teams', true);
    chips('regionChips', 'data-region', 'region', false);
    chips('rushChips', 'data-rush', 'rushSec', true); chips('moveChips', 'data-mm', 'mm', false); chips('multChips', 'data-mult', 'multMode', false);
    q('setIndiv', function () { configure({ indiv: !shownSettings().indiv }); });
    q('shuffleBtn', shuffleTeams); q('startBtn', startGame);
    document.addEventListener('click', function (e) {
      var k = e.target.closest('[data-kick]'); if (k) { e.preventDefault(); kick(k.dataset.kick); return; }
      var t = e.target.closest('[data-team-pid]'); if (t && !t.disabled) { e.preventDefault(); setTeam(t.dataset.teamPid, 1 - Number(t.dataset.team)); }
    });
    q('againBtn', startGame); q('toLobbyBtn', toLobby);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeInvite(); });
  }

  // Beim Start: Einladungslink (?join=CODE) oder gespeicherte Sitzung (Wiedereintritt nach Neuladen)
  function boot(joinCode) {
    wire();
    var code = String(joinCode || '').toUpperCase(), sess = loadSession();
    if (/^[A-Z2-9]{6}$/.test(code)) {
      var sm = $('smCode'); if (sm) sm.value = code;
      if (sess && sess.code === code) join(code, sess);
      else { var go = function () { join(code); }; if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.run(go, { invite: true }); else go(); }
    } else if (sess) join(sess.code, sess);
  }

  return { create: create, join: join, boot: boot, leave: leave, submit: submit, next: next, again: startGame,
    active: function () { return !!room; }, state: function () { return st; }, code: function () { return room ? room.code : ''; },
    isHost: isHost, spectator: spectator, pid: me, now: now, unitOf: unitOf };
})();
