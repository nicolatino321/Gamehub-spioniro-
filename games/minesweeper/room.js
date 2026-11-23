/**
 * room.js – Minesweeper: private Räume (Kartenrennen · Minen auf Zeit).
 *
 * Aufbau wie Poker: Supabase Realtime ohne Tabelle (net.js → MinesNet.openRoom). Der Ersteller ist Host und hält den
 * verbindlichen Matchzustand (Phase, Startzeitpunkt, Ende, Punkte, Ergebnis). Alle anderen schicken nur Absichten
 * („mv“ mit laufender Nummer, Kartennummer und Zeitstempel in der Zeit des Hosts) und zeigen den Stand des Hosts.
 *
 *   Phasen:  lobby → loading (alle bauen die Karte aus dem Seed, melden „ready“) → countdown (gemeinsamer Startzeitpunkt)
 *            → play → settling (kurze Nachfrist für Züge, die vor dem Ende gemacht wurden) → end
 *   Zeit:    Alle Uhren richten sich nach der Host-Uhr (Ping/Pong, kleinste Laufzeit gewinnt). Eingaben sind erst ab
 *            startAt möglich und nur bis endAt gültig; der Host prüft den Zeitstempel jedes Zuges.
 *   Züge:    Der Host rechnet jeden Zug mit denselben Regeln (match.js) nach; Clients zeigen ihr Ergebnis sofort an.
 *            Doppelte/verspätete Züge: nur der Zug mit der nächsten Nummer zählt; Züge für eine alte Karte werden
 *            verworfen (Run.move: „stale“). Nach der Nachfrist ändert nichts mehr das Ergebnis.
 *
 *   window.MinesRoom: boot(code), create(), join(code), back(), active(), pagehide()
 */
(function () {
  'use strict';
  var M = window.MinesMatch, Net = window.MinesNet, L = window.MinesLogic;
  var A = function () { return window.MinesApp; };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var GRACE = 2500;            // Nachfrist nach Ablauf: Züge mit Zeitstempel vor dem Ende werden noch angenommen
  var COUNTDOWN = 3500;        // ms vom „alle bereit“ bis zum gemeinsamen Start
  var LOAD_TIMEOUT = 20000;    // so lange wartet der Host auf langsam ladende Mitspieler
  var MAX_PLAYERS = 8;
  var CFG_KEY = 'sp-mines-room-cfg-v1';

  var OPT = {
    diff: [['beginner', 'Anfänger'], ['intermediate', 'Mittel'], ['expert', 'Experte']],
    limit: [[60, '1 Min.'], [120, '2 Min.'], [180, '3 Min.'], [240, '4 Min.'], [300, '5 Min.']],
    goal: [['race', 'Kartenrennen'], ['time', 'Minen auf Zeit']],
  };
  function readCfg() {
    var c = { diff: 'beginner', limit: 180, goal: 'race' };
    try { Object.assign(c, JSON.parse(localStorage.getItem(CFG_KEY) || '{}')); } catch (_) {}
    if (!L.DIFFS[c.diff]) c.diff = 'beginner';
    if (M.LIMITS.indexOf(Number(c.limit)) < 0) c.limit = 180;
    if (!M.GOALS[c.goal]) c.goal = 'race';
    c.limit = Number(c.limit);
    return c;
  }
  var cfg = readCfg();
  // Räume sind noch nicht freigegeben: Schalter für Entwicklung/Tests (?rooms=1 oder localStorage sp-mines-rooms = 1).
  var ENABLED = false;
  try { ENABLED = /[?&]rooms=1(&|$)/.test(location.search) || localStorage.getItem('sp-mines-rooms') === '1'; } catch (_) {}

  // ── Identität ──────────────────────────────────────────────────────────────
  var myId = (function () { var id = ''; try { id = sessionStorage.getItem('msRoomId') || ''; } catch (_) {} if (!id) { id = 'p' + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('msRoomId', id); } catch (_) {} } return id; })();
  function acct() { return window.SpioniroAccount; }
  function myName() { var a = acct(); var n = a && a.getDisplayName && a.getDisplayName(); return String(n || 'Spieler').slice(0, 16); }
  function myAvatar() { var a = acct(); return (a && a.getAvatar && a.getAvatar()) || ''; }
  var rand32 = function () { var a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; };

  // ── Zustand ────────────────────────────────────────────────────────────────
  var mode = 'none';         // 'host' | 'guest'
  var ch = null;             // Realtime-Kanal
  var ST = null;             // verbindlicher Matchzustand (Host: eigener, Gast: empfangen)
  var offset = 0, bestRtt = Infinity, haveClock = false;   // Gast: Versatz zur Host-Uhr
  var runs = {};             // Host: id → Run
  var winnerId = null;       // Host: Kartenrennen – wer zuerst gelöst hat
  var run = null;            // eigener Spielstand (Host: dieselbe Instanz wie runs[myId])
  var loadedSeed = null, endShownFor = null, readySent = false;
  var outbox = [], seq = 0;  // Gast: noch nicht bestätigte Züge
  var localFlags = new Set();
  var timers = { tick: 0, beat: 0, resend: 0, ping: 0, presence: 0 };
  var raf = 0, lastCount = null, goShown = false, flashT = 0;
  var testDelay = 0, testLimit = 0;   // nur Tests: verzögertes Laden · kürzeres Zeitlimit

  var hostNow = function () { return Date.now() + (mode === 'guest' ? offset : 0); };
  var pl = function (id) { return ST && ST.players.find(function (p) { return p.id === id; }); };
  function active() { return mode !== 'none'; }
  function inMatch() { return !!ST && ST.phase !== 'lobby'; }

  /* ═════════ Kanal & Zustand verteilen ═════════ */
  var pubT = 0, pubTimer = 0;
  function bump(force) {
    if (mode !== 'host' || !ST || !ch) return;
    var t = Date.now();
    if (!force && t - pubT < 180) { if (!pubTimer) pubTimer = setTimeout(function () { pubTimer = 0; bump(true); }, 200 - (t - pubT)); return; }
    clearTimeout(pubTimer); pubTimer = 0;
    pubT = t; ST.v++; ST.now = t;
    ch.send('state', ST);
    syncView();
  }
  function stopTimers() { Object.keys(timers).forEach(function (k) { clearInterval(timers[k]); clearTimeout(timers[k]); timers[k] = 0; }); clearTimeout(pubTimer); pubTimer = 0; cancelAnimationFrame(raf); raf = 0; }

  async function leave(silent) {
    var c = ch; ch = null;
    if (c && !silent) {
      if (mode === 'host') c.send('state', { code: c.code, closed: true });
      else if (mode === 'guest') c.send('msg', { t: 'leave', from: myId });
    }
    stopTimers();
    if (c) { try { await c.close(); } catch (_) {} }
    mode = 'none'; ST = null; run = null; runs = {}; winnerId = null; loadedSeed = null; endShownFor = null; outbox = []; seq = 0;
    haveClock = false; offset = 0; bestRtt = Infinity; lastPhaseSeen = '';
    teardown();
    try { window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext(); } catch (_) {}
    try { history.replaceState(null, '', location.pathname); } catch (_) {}
  }
  function toMenu(msg, err) {
    leave(true).then(function () { A().setView('menu'); A().homeStatus(msg || '', !!err); if (msg) A().toast(msg, 4200); });
  }

  /* ═════════ Raum erstellen / beitreten ═════════ */
  async function create() {
    if (!ENABLED) { soon(); return; }
    if (mode !== 'none') return;
    if (!Net.available()) { A().homeStatus('Online-Modus ist hier nicht verfügbar.', true); return; }
    A().homeStatus('Raum wird erstellt …');
    try {
      for (var attempt = 0; attempt < 4; attempt++) {
        var code = String(10000 + Math.floor(Math.random() * 90000));
        ch = await Net.openRoom(code, myId, { onMsg: hostHandle, onPresence: onPresence });
        await new Promise(function (r) { setTimeout(r, 700); });
        if (ch.others().length) { await ch.close(); ch = null; continue; }      // Code schon belegt
        mode = 'host';
        ST = { v: 1, now: Date.now(), code: code, host: myId, phase: 'lobby', cfg: Object.assign({}, cfg), players: [pub({ id: myId, name: myName(), av: myAvatar() })], kicked: [], seed: 0, startAt: 0, endAt: 0, loadBy: 0, result: null };
        timers.tick = setInterval(hostTick, 100);
        timers.beat = setInterval(function () { if (mode === 'host' && Date.now() - pubT > 2500) bump(true); }, 1000);
        A().homeStatus('');
        try { history.replaceState(null, '', '?join=' + code); } catch (_) {}
        bump(true); syncSocial();
        return;
      }
      throw new Error('Kein freier Raumcode gefunden. Versuch es nochmal.');
    } catch (e) { mode = 'none'; if (ch) { ch.close(); ch = null; } A().homeStatus(e.message || 'Raum konnte nicht erstellt werden.', true); }
  }
  var pub = function (p) { return Object.assign({ ready: false, ack: 0, st: 'playing', card: 0, pts: 0, total: 0, cards: 0, errors: 0, prog: 0, absent: false }, p); };

  async function join(code) {
    if (!ENABLED) { soon(); return; }
    code = String(code || '').replace(/\D/g, '');
    if (mode !== 'none') return;
    if (code.length !== 5) { A().homeStatus('Bitte den 5-stelligen Raumcode eingeben.', true); return; }
    if (!Net.available()) { A().homeStatus('Online-Modus ist hier nicht verfügbar.', true); return; }
    A().homeStatus('Raum wird gesucht …');
    try {
      mode = 'guest'; ST = null;
      var rejected = '';
      ch = await Net.openRoom(code, myId, {
        onState: function (s) { onGuestState(s, code); },
        onMsg: function (m) { guestHandle(m); if (m && m.t === 'reject' && m.to === myId) rejected = m.reason || 'Beitritt abgelehnt.'; },
        onPresence: onPresence,
      });
      var hello = function () { if (ch) ch.send('msg', { t: 'hello', from: myId, name: myName(), av: myAvatar() }); };
      hello();
      await new Promise(function (resolve, reject) {
        var n = 0;
        var iv = setInterval(function () {
          if (rejected) { clearInterval(iv); reject(new Error(rejected)); return; }
          if (ST && pl(myId)) { clearInterval(iv); resolve(); return; }
          if (++n > 9) { clearInterval(iv); reject(new Error(ST ? 'Beitritt fehlgeschlagen.' : 'Raum nicht gefunden.')); return; }
          hello();
        }, 900);
      });
      A().homeStatus('');
      timers.resend = setInterval(resend, 1000);
      timers.ping = setInterval(ping, 4000); ping();
      try { history.replaceState(null, '', '?join=' + code); } catch (_) {}
      syncView(); syncSocial();
    } catch (e) {
      await leave(true);
      A().homeStatus(e.message || 'Beitritt fehlgeschlagen.', true);
    }
  }
  function onPresence() {
    if (mode === 'host' && ST) { if (ST.phase === 'lobby') renderLobby(); renderBar(); }
    else if (mode === 'guest' && ST) {
      clearTimeout(timers.presence);
      if (ch && !ch.present(ST.host)) timers.presence = setTimeout(function () { if (mode === 'guest' && ST && ch && !ch.present(ST.host)) toMenu('Der Host hat den Raum verlassen.', true); }, 9000);
    }
  }
  function syncSocial() {
    var S = window.SpioniroSocial;
    if (!S || !S.setGameContext || !ST || !ch) return;
    try { S.setGameContext({ gameId: 'minesweeper', lobbyId: ST.code, matchId: ST.code, joinUrl: '/games/minesweeper/?join=' + ST.code, joinPermission: 'INVITE_ONLY', status: ST.phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', lateJoin: false, capacity: MAX_PLAYERS, size: ST.players.length }).catch(function () {}); } catch (_) {}
  }

  /* ═════════ Host ═════════ */
  function hostHandle(m) {
    if (mode !== 'host' || !ST || !m || !m.t) return;
    var from = m.from, inRoom = !!pl(from);
    if (m.t === 'ping') { ch.send('msg', { t: 'pong', to: from, c: m.c, h: Date.now() }); return; }
    if (m.t === 'hello') {
      if (ST.kicked.indexOf(from) >= 0) { ch.send('msg', { t: 'reject', to: from, reason: 'Du wurdest aus dem Raum entfernt.' }); return; }
      var name = String(m.name || 'Spieler').slice(0, 16), av = String(m.av || '').slice(0, 80);
      if (inRoom) { var p0 = pl(from); p0.name = name; p0.av = av; bump(true); return; }
      if (ST.phase !== 'lobby') { ch.send('msg', { t: 'reject', to: from, reason: 'In diesem Raum läuft schon ein Match.' }); return; }
      if (ST.players.length >= MAX_PLAYERS) { ch.send('msg', { t: 'reject', to: from, reason: 'Der Raum ist voll (' + MAX_PLAYERS + ' Spieler).' }); return; }
      ST.players.push(pub({ id: from, name: name, av: av }));
      A().sfx('pop'); bump(true); syncSocial();
      return;
    }
    if (!inRoom) return;
    if (m.t === 'ready') { var p = pl(from); if (p && m.seed === ST.seed && ST.phase === 'loading') { p.ready = true; bump(true); } return; }
    if (m.t === 'mv') { hostAccept(from, m); return; }
    if (m.t === 'leave') {
      if (ST.phase === 'lobby') { ST.players = ST.players.filter(function (q) { return q.id !== from; }); bump(true); syncSocial(); }
      else { var q = pl(from); if (q) { q.off = true; if (ST.phase === 'loading' && !q.ready) q.absent = true; } bump(true); }
    }
  }
  function lobbyPresent() { return ST.players.filter(function (p) { return p.id === myId || (ch && ch.present(p.id)); }); }
  function startMatch() {
    if (mode !== 'host' || !ST || (ST.phase !== 'lobby' && ST.phase !== 'end')) return;
    var here = lobbyPresent();
    if (here.length < 2) { lobbyUi.status('Mindestens 2 Spieler – lade Freunde per Code oder Link ein.', true); return; }
    lobbyUi.status('');
    ST.players = here.map(function (p) { return pub({ id: p.id, name: p.name, av: p.av }); });
    ST.seed = rand32(); ST.result = null; ST.startAt = 0; ST.endAt = 0; winnerId = null; runs = {}; endShownFor = null;
    Object.assign(cfg, ST.cfg);
    ST.players.forEach(function (p) { runs[p.id] = new M.Run({ seed: ST.seed, diff: ST.cfg.diff, goal: ST.cfg.goal }); });
    ST.limitSec = testLimit || ST.cfg.limit;
    ST.phase = 'loading'; ST.loadBy = Date.now() + LOAD_TIMEOUT;
    bump(true); syncSocial();
  }
  function toLobby() {
    if (mode !== 'host' || !ST) return;
    ST.phase = 'lobby'; ST.result = null; ST.startAt = ST.endAt = 0; runs = {}; winnerId = null;
    ST.players = ST.players.filter(function (p) { return p.id === myId || (ch && ch.present(p.id)); }).map(function (p) { return pub({ id: p.id, name: p.name, av: p.av }); });
    bump(true); syncSocial();
  }
  function hostTick() {
    if (mode !== 'host' || !ST) return;
    var t = Date.now(), ph = ST.phase;
    if (ph === 'loading') {
      ST.players.forEach(function (p) { if (!p.ready && p.id !== myId && ch && !ch.present(p.id) && t - (ST.loadBy - LOAD_TIMEOUT) > 3000) p.absent = true; });
      var live = ST.players.filter(function (p) { return !p.absent; });
      var all = live.every(function (p) { return p.ready; }), late = t > ST.loadBy;
      if (all || late) {
        live.forEach(function (p) { if (!p.ready) p.absent = true; });
        live = ST.players.filter(function (p) { return !p.absent; });
        if (live.length < 2) { ST.phase = 'lobby'; ST.players.forEach(function (p) { p.absent = false; p.ready = false; }); bump(true); lobbyUi.status('Zu wenige Spieler haben die Karte geladen.', true); return; }
        ST.phase = 'countdown'; ST.startAt = t + COUNTDOWN; ST.endAt = ST.startAt + ST.limitSec * 1000;
        bump(true);
      }
    } else if (ph === 'countdown') {
      if (t >= ST.startAt) { ST.phase = 'play'; bump(true); }
    } else if (ph === 'play') {
      if (t >= ST.endAt) { ST.phase = 'settling'; bump(true); }
    } else if (ph === 'settling') {
      if (t >= ST.endAt + GRACE) finalize(ST.cfg.goal === 'race' ? 'Zeit abgelaufen – niemand hat die Karte gelöst.' : 'Die Zeit ist abgelaufen.');
    }
  }
  /** Zug eines Spielers annehmen (verbindlich). Gibt das Ergebnis von Run.move zurück (für die eigenen Züge des Hosts). */
  function hostAccept(from, m) {
    var p = pl(from), r = runs[from];
    if (!p || !r || p.absent || !ST) return null;
    if (ST.phase !== 'countdown' && ST.phase !== 'play' && ST.phase !== 'settling') return null;
    if (m.seq !== (p.ack || 0) + 1) return null;                         // doppelt (≤ ack) oder Lücke (der Absender wiederholt)
    p.ack = m.seq;                                                      // verarbeitet → der Absender hört auf zu wiederholen
    var ct = Number(m.ct) || 0;
    if (!(ct >= ST.startAt - 40 && ct <= ST.endAt)) { bump(); return { ok: false, ev: 'time' }; }       // vor dem Start / nach dem Ende
    if (Date.now() > ST.endAt + GRACE) return { ok: false, ev: 'time' };
    var res = r.move(m);
    p.card = r.card; p.pts = r.pts; p.total = r.total; p.cards = r.cards; p.errors = r.errors; p.prog = r.progress(); p.st = r.status;
    if (ST.cfg.goal === 'race') {
      if (r.status === 'won' && !winnerId) { winnerId = from; finalize(esc(p.name) + ' hat alle sicheren Felder aufgedeckt.'); return res; }
      var alive = ST.players.filter(function (q) { return !q.absent && q.st === 'playing'; });
      if (!alive.length && !winnerId) { finalize('Alle sind ausgeschieden.'); return res; }
    }
    bump();
    return res;
  }
  function finalize(reason) {
    if (!ST || ST.phase === 'end') return;
    var list = ST.players.map(function (p) { return { id: p.id, name: p.name, av: p.av, run: runs[p.id], absent: p.absent }; });
    ST.result = M.results(list, ST.cfg.goal, { winnerId: winnerId, reason: reason });
    ST.phase = 'end';
    bump(true);
  }

  /* ═════════ Gast ═════════ */
  function onGuestState(s, code) {
    if (mode !== 'guest' || !s || s.code !== code) return;
    if (s.closed) { toMenu('Der Host hat den Raum geschlossen.', true); return; }
    if (ST && ST.host === s.host && s.v < ST.v) return;
    if (!haveClock) offset = (s.now || Date.now()) - Date.now();       // grob, bis der erste Ping beantwortet ist
    var wasIn = ST && !!pl(myId);
    ST = s;
    if (wasIn && !pl(myId)) { toMenu(s.kicked && s.kicked.indexOf(myId) >= 0 ? 'Du wurdest aus dem Raum entfernt.' : 'Du bist nicht mehr im Raum.', true); return; }
    // bestätigte Züge aus dem Postausgang nehmen
    var me = pl(myId);
    if (me) outbox = outbox.filter(function (x) { return x.seq > (me.ack || 0); });
    if (pl(myId)) syncView();
  }
  function guestHandle(m) {
    if (!m || m.to !== myId) return;
    if (m.t === 'pong' && m.c) {
      var rtt = Date.now() - m.c;
      if (rtt < 0 || rtt > 5000) return;
      if (rtt <= bestRtt + 30) { offset = m.h + rtt / 2 - Date.now(); bestRtt = Math.min(bestRtt, rtt); haveClock = true; }
      bestRtt += 3;      // alte Bestwerte verfallen langsam
    }
  }
  function ping() { if (ch && mode === 'guest') ch.send('msg', { t: 'ping', from: myId, c: Date.now() }); }
  function resend() {
    if (mode !== 'guest' || !ch) return;
    outbox.slice(0, 40).forEach(function (m) { ch.send('msg', m); });
    if (ST && ST.phase === 'loading' && run && loadedSeed === ST.seed && readySent) { var me = pl(myId); if (me && !me.ready) ch.send('msg', { t: 'ready', from: myId, seed: ST.seed }); }
  }

  /* ═════════ Ansichten ═════════ */
  var lastPhaseSeen = '';
  function syncView() {
    if (!ST || mode === 'none') return;
    var ph = ST.phase;
    if (ph === 'lobby') {
      if (lastPhaseSeen !== 'lobby') { run = null; loadedSeed = null; endShownFor = null; outbox = []; seq = 0; A().setController(null); A().setView('lobby'); }
      lastPhaseSeen = 'lobby'; renderLobby(); return;
    }
    lastPhaseSeen = ph;
    if (ph === 'loading' || ph === 'countdown' || ph === 'play' || ph === 'settling') {
      if (loadedSeed !== ST.seed) startLoading();
      renderBar();
      if (!raf) raf = requestAnimationFrame(tick);
      return;
    }
    if (ph === 'end') { if (endShownFor !== ST.seed) { endShownFor = ST.seed; showEnd(); } else renderEnd(); }
  }

  // ── Lobby ──
  var lobbyUi = window.SpioniroMpLobby.create({
    root: $('lobby'), title: 'Privater Raum', gameId: 'minesweeper', gameName: 'Minesweeper', maxPlayers: MAX_PLAYERS,
    joinUrl: function (c) { return '/games/minesweeper/?join=' + encodeURIComponent(c); },
    settings: [
      { key: 'goal', label: 'Spielziel', kind: 'chips', options: OPT.goal, desc: function (c) { return (M.GOALS[c.goal] || M.GOALS.race).win; } },
      { key: 'diff', label: 'Schwierigkeit', kind: 'chips', options: OPT.diff, desc: function (c) { var d = L.DIFFS[c.diff] || L.DIFFS.beginner; return d.w + ' × ' + d.h + ' Felder, ' + d.m + ' Minen'; } },
      { key: 'limit', label: 'Zeitlimit', kind: 'chips', options: OPT.limit, desc: function () { return 'Höchstens 5 Minuten. Die Zeit läuft ab dem gemeinsamen Start.'; } },
    ],
    onChange: function (k, v) {
      if (mode !== 'host' || !ST || ST.phase !== 'lobby') return;
      A().sfx('click'); ST.cfg[k] = v; Object.assign(cfg, ST.cfg);
      try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (_) {}
      bump(true);
    },
    onStart: function () { A().sfx('click'); startMatch(); },
    onKick: function (id) { if (mode !== 'host' || !ST || id === myId) return; ST.players = ST.players.filter(function (p) { return p.id !== id; }); ST.kicked.push(id); bump(true); syncSocial(); },
  });
  var lobbySig = '';
  function renderLobby() {
    if (!ST) return;
    var host = mode === 'host';
    var players = ST.players.map(function (p) { return { id: p.id, name: p.name, avatar: p.av, host: p.id === ST.host, me: p.id === myId, off: ch ? !ch.present(p.id) : false }; });
    var sig = JSON.stringify([players, ST.cfg, host, ST.code]);
    if (sig === lobbySig) return;
    lobbySig = sig;
    var g = M.GOALS[ST.cfg.goal] || M.GOALS.race, d = L.DIFFS[ST.cfg.diff] || L.DIFFS.beginner;
    var n = ST.players.length;
    lobbyUi.render({
      code: ST.code, isHost: host, cfg: ST.cfg, players: players,
      summary: g.label + ' · ' + d.label + ' · ' + Math.round(ST.cfg.limit / 60) + ' Min.',
      startText: 'Match starten', startDisabled: n < 2,
      modeHint: n < 2 ? 'Mindestens 2 Spieler – teile den Code oder Link mit deinen Freunden.' : n + ' Spieler im Raum',
    });
  }

  // ── Match laden ──
  function startLoading() {
    loadedSeed = ST.seed; readySent = false; endShownFor = null; goShown = false; lastCount = null; outbox = []; seq = 0; localFlags = new Set();
    run = mode === 'host' ? runs[myId] : new M.Run({ seed: ST.seed, diff: ST.cfg.diff, goal: ST.cfg.goal });
    var app = A();
    app.setController(ctl);
    app.setMode('reveal');
    app.setView('play');
    setupChrome();
    renderCard();
    var seed = ST.seed;
    setTimeout(function () {
      if (!ST || ST.seed !== seed || !ch) return;
      if (mode === 'host') { var me = pl(myId); if (me) { me.ready = true; bump(true); } }
      else { readySent = true; ch.send('msg', { t: 'ready', from: myId, seed: seed }); }
    }, 250 + testDelay);
  }
  /** Spielfläche wieder auf Einzelspieler zurückstellen (Beschriftungen, Leisten). */
  function teardown() {
    var app = A(); if (!app) return;
    app.setController(null);
    var f = $('modeFlag').querySelector('span'); if (f) f.textContent = 'Flagge';
    $('btnFace').classList.remove('hidden');
    $('hud').classList.remove('is-room');
    $('roomBar').classList.add('hidden'); $('roomInfo').classList.add('hidden');
    $('countdown').classList.add('hidden'); $('countdown').__h = null;
    $('timeValue').parentNode.classList.remove('is-warn');
    $('mineCount').parentNode.title = 'Minen ohne Flagge';
    app.setHelp(null);
    barSig = '';
  }
  function setupChrome() {
    var app = A(), time = ST.cfg.goal === 'time';
    $('modeFlag').querySelector('span').textContent = time ? 'Mine markieren' : 'Flagge';
    $('modeReveal').querySelector('span').textContent = 'Aufdecken';
    app.setHelp(helpText());
    $('btnFace').classList.add('hidden');
    $('hud').classList.add('is-room');
    $('roomBar').classList.remove('hidden');
    $('roomInfo').classList.remove('hidden');
    $('unofficialTag').classList.add('hidden');
    $('timeValue').parentNode.classList.remove('is-warn');
    $('mineCount').parentNode.title = time ? 'Minen auf dieser Karte, noch nicht markiert' : 'Minen ohne Flagge';
  }
  function helpText() {
    var touch = false; try { touch = matchMedia('(pointer: coarse)').matches; } catch (_) {}
    if (!ST) return '';
    if (ST.cfg.goal === 'time') return touch ? 'Modus oben wählen: „Aufdecken“ öffnet ein Feld · „Mine markieren“ bestätigt eine Mine. Falsch markiert oder Mine aufgedeckt = Fehler.' : 'Linksklick: aufdecken · Rechtsklick: Mine markieren (oder oben den Modus wählen). Falsch markiert oder Mine aufgedeckt = Fehler.';
    return touch ? 'Tippen: aufdecken (oder Flagge im Flaggen-Modus) · lange drücken: Flagge · Zahl antippen: Chording' : 'Linksklick: aufdecken · Rechtsklick: Flagge · Doppel-/Mittelklick auf Zahl: Chording';
  }
  function renderCard() {
    if (!run) return;
    var c = run.c, b = A().board;
    b.setup(c.w, c.h);
    var grid = $('grid');
    grid.classList.remove('is-done', 'is-won', 'is-lost');
    b.open(c.open, null);
    run.flagList().forEach(function (i) { b.setFlag(i, true); });
    localFlags = new Set();
    counter(); renderBar();
    setTimeout(function () { if (run && b.zoomInfo().pannable) b.focusCell(c.start); }, 60);
  }
  function counter() {
    if (!run) return;
    var left = ST && ST.cfg.goal === 'time' ? run.c.m - run.pts : run.c.m - localFlags.size;
    $('mineCount').textContent = String(left);
    $('mineCount').parentNode.classList.toggle('neg', left < 0);
  }

  // ── Zeit, Countdown, Sperre ──
  var pad2 = function (n) { return n < 10 ? '0' + n : String(n); };
  function fmtRem(ms) { var s = Math.ceil(Math.max(0, ms) / 1000); return Math.floor(s / 60) + ':' + pad2(s % 60); }
  function inputOpen() {
    if (!ST || !run || run.status !== 'playing') return false;
    if (ST.phase !== 'countdown' && ST.phase !== 'play') return false;
    var t = hostNow();
    return ST.startAt > 0 && t >= ST.startAt && t < ST.endAt;
  }
  function cdBox(html, cls) {
    var box = $('countdown');
    box.classList.remove('hidden');
    if (box.__h !== html) { box.__h = html; box.innerHTML = '<div class="ms-cd-box">' + html + '</div>'; }
    box.className = 'ms-countdown' + (cls ? ' ' + cls : '');
  }
  function tick() {
    raf = 0;
    if (!ST || !inMatch() || ST.phase === 'end' || !run) return;
    var t = hostNow(), box = $('countdown');
    var limitMs = (ST.limitSec || ST.cfg.limit) * 1000;
    if (ST.phase === 'loading') {
      var live = ST.players.filter(function (p) { return !p.absent; }), rdy = live.filter(function (p) { return p.ready; }).length;
      cdBox('<div class="ms-cd-num is-text">Karte wird geladen …</div><div class="ms-cd-sub">' + rdy + ' von ' + live.length + ' bereit</div>' + goalLine());
    } else if (ST.startAt && t < ST.startAt) {
      var n = Math.min(3, Math.ceil((ST.startAt - t) / 1000));
      if (n !== lastCount) { lastCount = n; A().sfx('tick'); A().buzz(8); }
      cdBox('<div class="ms-cd-sub">Alle starten gleich</div><div class="ms-cd-num tick">' + n + '</div>' + goalLine());
    } else if (ST.startAt && t >= ST.startAt && t < ST.endAt) {
      if (!goShown) { goShown = true; A().sfx('whoosh'); A().buzz([20, 30, 20]); cdBox('<div class="ms-cd-num is-text tick">Los!</div>', 'is-go'); clearTimeout(flashT); flashT = setTimeout(function () { box.classList.add('hidden'); }, 650); }
    } else if (ST.startAt && t >= ST.endAt) {
      if (run.status === 'playing' || ST.cfg.goal === 'time') cdBox('<div class="ms-cd-num is-text">Zeit ist um</div><div class="ms-cd-sub">Ergebnis wird ermittelt …</div>');
    }
    var rem = ST.startAt ? (t < ST.startAt ? limitMs : ST.endAt - t) : limitMs;
    $('timeValue').textContent = fmtRem(rem);
    $('timeValue').parentNode.classList.toggle('is-warn', ST.startAt && t >= ST.startAt && rem < 15000);
    var open = inputOpen();
    var grid = $('grid');
    if (grid.classList.contains('is-locked') === open) grid.classList.toggle('is-locked', !open);
    raf = requestAnimationFrame(tick);
  }
  function goalLine() {
    var g = M.GOALS[ST.cfg.goal], d = L.DIFFS[ST.cfg.diff];
    return '<div class="ms-cd-goal"><b>' + esc(g.label) + '</b> · ' + esc(d.label) + ' · ' + Math.round(ST.cfg.limit / 60) + ' Min.<br>' + esc(g.win) + '</div>';
  }

  // ── Spielerleiste ──
  var barSig = '';
  function renderBar() {
    if (!ST || !inMatch()) return;
    var time = ST.cfg.goal === 'time';
    var order = ST.players.slice().sort(function (a, b) { return (b.id === myId) - (a.id === myId); });
    var html = order.map(function (p) {
      var me = p.id === myId, r = me && run ? run : null;
      var pts = r ? r.pts : p.pts, total = r ? r.total : p.total, prog = r ? r.progress() : p.prog, st = r ? r.status : p.st;
      var val, sub = '';
      if (time) { val = total + (st === 'playing' ? pts : 0); sub = st === 'playing' && pts ? '+' + pts + ' Karte' : ''; }
      else { val = (st === 'won' ? 100 : prog) + ' %'; }
      var badge = '';
      if (p.absent) badge = '<i class="ms-rp-b off">weg</i>';
      else if (!time && st === 'won') badge = '<i class="ms-rp-b won">gelöst</i>';
      else if (!time && st === 'dead') badge = '<i class="ms-rp-b dead">Mine</i>';
      else if (ST.phase === 'loading' && !p.ready) badge = '<i class="ms-rp-b off">lädt</i>';
      return '<div class="ms-rp' + (me ? ' me' : '') + (st === 'dead' || p.absent ? ' out' : '') + '">' + A().avatarHtml(p.name, p.av) + '<span class="ms-rp-name">' + esc(me ? 'Du' : p.name) + '</span>' +
        '<span class="ms-rp-val"><b>' + esc(val) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' + badge + '</div>';
    }).join('');
    var info = '';
    if (run) {
      if (time) info = 'Karte ' + (run.card + 1) + ' · ' + run.pts + ' von ' + run.c.m + ' Minen bestätigt · Gesamt ' + run.total + (run.total === 1 ? ' Punkt' : ' Punkte');
      else info = run.status === 'dead' ? 'Mine ausgelöst – du bist ausgeschieden. Schau den anderen zu.' : run.status === 'won' ? 'Gelöst! Warte auf das Ergebnis …' : 'Decke alle sicheren Felder auf – wer zuerst fertig ist, gewinnt.';
    }
    var sig = html + '|' + info + '|' + (flashMsg || '');
    if (sig === barSig) return;
    barSig = sig;
    $('roomBar').innerHTML = html;
    var el = $('roomInfo');
    el.textContent = flashMsg || info;
    el.className = 'ms-roominfo' + (flashKind ? ' ' + flashKind : '');
  }
  var flashMsg = '', flashKind = '', flashTm = 0;
  function flash(msg, kind, ms) {
    flashMsg = msg; flashKind = kind || '';
    clearTimeout(flashTm); flashTm = setTimeout(function () { flashMsg = ''; flashKind = ''; barSig = ''; renderBar(); }, ms || 2600);
    barSig = ''; renderBar();
  }

  /* ═════════ Eingabe ═════════ */
  var ctl = {
    canPress: function () { return inputOpen() && !A().anyDialog(); },
    primary: function (i, src) {
      if (!ctl.canPress()) return;
      if (A().board.isOpen(i)) { if (src !== 'mouse') chord(i, src); return; }
      if (A().getMode() === 'flag') mark(i, src); else reveal(i);
    },
    secondary: function (i, src) {
      if (!ctl.canPress()) return;
      var time = ST.cfg.goal === 'time';
      if (src === 'long') {
        if (time) return;      // Minen auf Zeit: Markieren bestätigt sofort – per Touch nur über den Modus-Schalter, nie aus Versehen
        if (A().getMode() === 'flag') { if (!A().board.isOpen(i)) reveal(i); return; }
      }
      if (!A().board.isOpen(i)) mark(i, src);
    },
    chord: function (i, src) { if (ctl.canPress()) chord(i, src); },
  };
  function reveal(i) {
    if (A().board.isOpen(i)) return;
    if (ST.cfg.goal === 'race' && localFlags.has(i)) return;
    if (run.flagged[i]) return;
    move('reveal', i);
  }
  function mark(i) {
    var b = A().board;
    if (b.isOpen(i)) return;
    if (ST.cfg.goal === 'time') { if (run.flagged[i]) return; move('flag', i); return; }      // bestätigt sofort
    var on = !localFlags.has(i);
    if (on) localFlags.add(i); else localFlags.delete(i);
    b.setFlag(i, on); A().sfx(on ? 'pop' : 'click'); A().buzz(on ? 14 : 6); counter();
  }
  function chord(i, src) {
    var b = A().board, n = b.num(i);
    if (!(n > 0)) return;
    if (performance.now() - b.openedAt(i) < 400) return;
    var flags = 0, hidden = 0, time = ST.cfg.goal === 'time';
    b.nbrs(i).forEach(function (q) { if (!b.isOpen(q)) { if (time ? run.flagged[q] : localFlags.has(q)) flags++; else hidden++; } });
    if (!hidden) return;
    if (flags !== n) { if (src !== 'mouse') A().buzz(8); return; }
    move('chord', i, time ? null : Array.from(localFlags));
  }
  function move(a, c, fl) {
    if (!inputOpen()) return;
    var mv = { from: myId, card: run.card, a: a, c: c, ct: Math.round(hostNow()) };
    if (fl) mv.fl = fl;
    var res;
    if (mode === 'host') { mv.seq = (pl(myId).ack || 0) + 1; res = hostAccept(myId, mv); }
    else {
      res = run.move(mv);
      if (res && res.ok && res.ev !== 'noop') { mv.seq = ++seq; mv.t = 'mv'; outbox.push(mv); ch && ch.send('msg', mv); }
    }
    if (res) afterMove(res, c);
  }
  function afterMove(res, c) {
    var b = A().board;
    switch (res.ev) {
      case 'open': case 'won':
        b.open(res.cells, c); localFlags.forEach(function (i) { if (b.isOpen(i)) localFlags.delete(i); });
        A().sfx(res.cells.length > 12 ? 'whoosh' : 'flip');
        if (res.ev === 'won') { win(); }
        break;
      case 'confirm':
        b.setFlag(c, true); A().sfx('pop'); A().buzz(16);
        break;
      case 'dead':
        lose(res.cell);
        break;
      case 'solved':
        A().sfx('win'); A().buzz([15, 25, 15]); renderCard();
        flash('Karte geschafft: +' + res.gained + ' Punkte gesichert · weiter mit Karte ' + (run.card + 1), 'good', 2600);
        break;
      case 'error':
        A().sfx('lose'); A().buzz([50, 30, 80]); shake(); renderCard();
        flash((res.kind === 'flag' ? 'Falsch markiert' : 'Mine aufgedeckt') + (res.lost ? ' – ' + res.lost + ' Punkte dieser Karte verfallen' : '') + ' · neue Karte', 'bad', 3000);
        break;
      default: break;
    }
    counter(); renderBar();
  }
  function win() {
    var grid = $('grid'); grid.classList.add('is-done', 'is-won');
    A().sfx('win'); A().confetti(60); A().face('cool');
  }
  function lose(hit) {
    var grid = $('grid'); grid.classList.add('is-done', 'is-lost');
    A().board.showMines(L.mineList(run.c.mines), hit, false);
    A().sfx('lose'); A().buzz([60, 40, 90]); A().face('dead'); shake();
  }
  function shake() { var v = $('view'); v.classList.remove('ms-shake'); void v.offsetWidth; v.classList.add('ms-shake'); }

  /* ═════════ Ergebnis ═════════ */
  function showEnd() {
    A().setController(null); outbox = [];
    $('countdown').classList.add('hidden');
    A().setView('end');
    renderEnd();
    var r = ST.result, me = r && r.rows.find(function (x) { return x.id === myId; });
    var won = r && r.winnerIds.indexOf(myId) >= 0;
    if (won) { A().sfx('win'); A().confetti(120); } else if (r && r.tie) A().sfx('special'); else A().sfx(me && me.status === 'dead' ? 'lose' : 'reveal');
  }
  function renderEnd() {
    var r = ST.result; if (!r) return;
    var win = r.winnerIds.length ? ST.players.find(function (p) { return p.id === r.winnerIds[0]; }) || r.rows.find(function (x) { return x.id === r.winnerIds[0]; }) : null;
    var title;
    if (r.tie) title = 'Unentschieden!';
    else if (win) title = win.id === myId ? 'Du hast gewonnen!' : win.name + ' gewinnt!';
    else title = 'Niemand gewinnt';
    $('endTitle').textContent = title;
    $('endReason').innerHTML = r.reason || '';
    var time = r.goal === 'time', top = r.rows.length ? r.rows[0].score : 0;
    $('endList').innerHTML = r.rows.map(function (x) {
      var isWin = r.winnerIds.indexOf(x.id) >= 0 || (r.tie && x.rank === 1);
      var line;
      if (time) line = x.cards + (x.cards === 1 ? ' Karte' : ' Karten') + ' geschafft · ' + x.errors + (x.errors === 1 ? ' Fehler' : ' Fehler');
      else line = x.status === 'won' ? 'Alle sicheren Felder aufgedeckt' : x.status === 'dead' ? 'Mine ausgelöst · ' + x.prog + ' % offen' : x.absent ? 'nicht dabei' : x.prog + ' % offen';
      var val = time ? '<b>' + x.score + '</b><small>' + (x.score === 1 ? 'Punkt' : 'Punkte') + '</small>' : (x.status === 'won' ? '<b>★</b><small>gelöst</small>' : '<b>' + x.prog + ' %</b><small>offen</small>');
      return '<li class="ms-res' + (isWin ? ' win' : '') + (x.id === myId ? ' me' : '') + '"><span class="ms-res-rank">' + x.rank + '</span>' + A().avatarHtml(x.name, x.av) +
        '<span class="ms-res-main"><b>' + esc(x.id === myId ? x.name + ' (Du)' : x.name) + '</b><small>' + esc(line) + '</small></span><span class="ms-res-val">' + val + '</span></li>';
    }).join('');
    var host = mode === 'host';
    $('endRematch').classList.toggle('hidden', !host);
    $('endLobby').classList.toggle('hidden', !host);
    $('endStatus').textContent = host ? '' : 'Warte, bis der Host eine neue Runde startet.';
  }

  /* ═════════ Schnittstelle ═════════ */
  async function back() {
    var ui = window.SpioniroUI;
    if (inMatch() && ST.phase !== 'end' && ST.phase !== 'lobby' && ui && ui.confirm) {
      var ok = await ui.confirm({ title: 'Match verlassen?', text: mode === 'host' ? 'Du bist Host – das Match endet dann für alle.' : 'Du verlässt das laufende Match.', ok: 'Verlassen', cancel: 'Weiterspielen' });
      if (!ok) return;
    }
    await leave(false);
    A().setView('menu'); A().homeStatus('');
  }
  var SOON = 'Räume mit Freunden sind noch nicht fertig – bald dabei. Solo geht schon.';
  function soon() { A().homeStatus(SOON, false); A().toast(SOON, 3200); }
  function boot(code) {
    if (code && /^\d{5}$/.test(code)) {
      if (!ENABLED) { soon(); return; }
      var go = function () { join(code); };
      if (window.SpioniroOnlineGate && window.SpioniroOnlineGate.run) window.SpioniroOnlineGate.run(go, { invite: true }); else go();
    }
  }
  function wire() {
    $('endRematch').addEventListener('click', function () { startMatch(); });
    $('endLobby').addEventListener('click', function () { toLobby(); });
    $('endLeave').addEventListener('click', function () { back(); });
    $('menuLeaveRoom').addEventListener('click', function () { A().closeDialog('menuDialog'); back(); });
    window.addEventListener('resize', function () { if (active() && inMatch()) A().setHelp(helpText()); });
  }
  window.MinesRoom = {
    enabled: ENABLED, soon: soon, boot: boot, create: create, join: join, back: back, active: active, wire: wire, helpText: helpText, teardown: teardown,
    inPlay: function () { return active() && inMatch() && ST.phase !== 'end'; },
    pagehide: function () { if (ch && mode !== 'none') { if (mode === 'host') ch.send('state', { code: ch.code, closed: true }); else ch.send('msg', { t: 'leave', from: myId }); } },
    debug: {
      get ST() { return ST; }, get mode() { return mode; }, get run() { return run; }, myId: myId, hostNow: hostNow,
      setLoadDelay: function (ms) { testDelay = ms; },
      setLimit: function (sec) { testLimit = sec; },
      move: function (a, c, fl) { move(a, c, fl); },
      sendRaw: function (m) { if (ch) ch.send('msg', m); },
      get seq() { return seq; },
    },
  };
})();
