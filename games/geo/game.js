/**
 * game.js – GeoGuessr: Spielablauf im Browser.
 *   Menü (shared/start-menu.js): Daily (nur mit Account) · Spielen (Einstellungen: Karte, Orte, Runden, Bewegung, Zeit) · Lobby (online.js).
 *   Runde: Kandidat aus dem Plan → Abdeckung prüfen (provider.js) → Panorama → Marker → „Tipp abgeben“ →
 *   Ergebnis (Tipp, Ziel, Linie, Entfernung, Punkte) → nächste Runde → Gesamtübersicht.
 *   Gewertete Partien (mit Account) rechnet der Server (net.js → geo_guess); Gäste spielen lokal (logic.js).
 *   Online-Lobbys nutzen dieselbe Spielfläche über window.__geo.stage (siehe online.js).
 *   Speicherung: localStorage je Benutzer (geo:save:v1:<user|guest>) + Server als Quelle der Wahrheit.
 */
(function () {
  'use strict';
  var Logic = window.GeoLogic, Pool = window.GeoLocations, Net = window.GeoNet, Provider = window.GeoProvider, Board = window.GeoBoard;
  if (!Logic || !Pool || !Provider) return;
  var $ = function (id) { return document.getElementById(String(id).replace(/^#/, '')); };
  var UI = function () { return window.SpioniroUI || null; };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function toast(t, ms) { var u = UI(); if (u && u.toast) u.toast(t, ms); }
  var POOL_BY_ID = {}; Pool.forEach(function (l) { POOL_BY_ID[l.id] = l; });
  var COLORS = ['#ff5fa2', '#3fa7ff', '#ffd23f', '#3ddc84', '#ff8f3d', '#9b6bff', '#2ee6c9', '#ff4d5e'];
  var DAILY_MOVE = true;           // Daily wie freie Partie mit Bewegen (Wunsch 2026-11: nur Orte mit Bewegung)
  var Online = function () { return window.GeoOnline || null; };

  // ── Zustand ────────────────────────────────────────────────────────────────
  var owner = null;                // Benutzername (klein) oder null = Gast
  var store = { free: null, daily: null };
  var game = null;                 // laufende Solo-Partie (Verweis auf store.free / store.daily)
  var solo = Logic.normOptions();  // zuletzt gewählte Einstellungen für „Spielen“
  var soloTimer = 0;
  var provider = null, pano = null, map = null, providerError = null;
  var phase = 'idle';              // idle | loading | guess | result | error
  var guess = null, lastRound = null, submitting = false, roundToken = 0, panoCache = {};
  var FINE = !!(window.matchMedia && window.matchMedia('(hover:hover) and (pointer:fine)').matches);
  var view = 'menu', menu = null, boards = {}, mapSize = 's', hoverT = 0, pinned = false, resultView = null, coverTimer = 0, serverState = null;
  var onlineMode = false, guessLocked = false, lastOnlineRound = null, cdShown = null, lastNextAt = 0;
  var app = $('#app');

  function account() {
    try { var a = window.SpioniroAccount; if (a && a.isLoggedIn && a.isLoggedIn() && a.getUsername()) return { user: a.getUsername(), code: a.getCode() }; } catch (_) {}
    return null;
  }
  function loggedIn() { return !!account(); }
  function currentOwner() { var a = account(); return a ? String(a.user).toLowerCase() : null; }
  function locOf(id) { return POOL_BY_ID[id] || null; }
  function slotOf(g) { return g.mode === 'daily' ? 'daily' : 'free'; }
  // Zufallsstellen (spots.js) erst laden, wenn eine Partie sie braucht
  var spotsLoading = null;
  function ensureSpots() {
    if (spotsLoading) return spotsLoading;
    spotsLoading = new Promise(function (ok, fail) {
      if (window.GeoSpots) { ok(); return; }
      var s = document.createElement('script'); s.src = './spots.js?v=1'; s.onload = ok; s.onerror = function () { spotsLoading = null; fail(new Error('Zufallsstellen nicht ladbar')); };
      document.head.appendChild(s);
    }).then(function () { (window.GeoSpots || []).forEach(function (l) { POOL_BY_ID[l.id] = l; }); });
    return spotsLoading;
  }
  function fullPool() { return window.GeoSpots ? Pool.concat(window.GeoSpots) : Pool; }
  function needsSpots(g) { return g.plan.some(function (p) { return Logic.isSpot(p.id); }); }
  // Zuletzt gesehene Orte (für Partien ohne Server; mit Account merkt sich das zusätzlich die Datenbank)
  var SEEN_KEY = 'geo:seen:v1';
  function loadSeen() { try { var a = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } }
  function rememberSeen(id) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(Logic.addSeen(loadSeen(), id))); } catch (_) {} }

  // ── Speicher ───────────────────────────────────────────────────────────────
  var KEY = function (o) { return 'geo:save:v1:' + (o || 'guest'); };
  var PREF_KEY = 'geo:prefs:v1';
  function loadLocal(o) {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY(o)) || 'null'); } catch (_) {}
    store = { free: Logic.sanitizeGame(raw && raw.free), daily: Logic.sanitizeGame(raw && raw.daily) };
    if (store.daily && store.daily.day !== Logic.berlinDay()) store.daily = null;
    if (store.free && store.free.status === 'abandoned') store.free = null;
    try { var p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); solo = Logic.normOptions(p && p.solo); } catch (_) {}
  }
  function persist() { try { localStorage.setItem(KEY(owner), JSON.stringify({ free: store.free, daily: store.daily })); } catch (_) {} }
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ solo: solo })); } catch (_) {} }

  /** Serverstand übernehmen (Quelle der Wahrheit für gewertete Partien). Lokale Entwürfe (Panorama, Marker) bleiben. */
  function applyServer(res) {
    serverState = res || null;
    if (!res) return;
    var keepDraft = function (srv, loc) {
      if (srv && loc && loc.id === srv.id && loc.rounds.length === srv.rounds.length && loc.current) srv.current = loc.current;
      if (srv && loc && loc.id === srv.id) { srv.skipped = Array.from(new Set((srv.skipped || []).concat(loc.skipped || []))); srv.mm = loc.mm; srv.time = loc.time; }
      return srv;
    };
    store.daily = keepDraft(Logic.fromServer(res.daily), store.daily);
    var free = Logic.fromServer(res.free), mine = store.free;
    // Eine später begonnene lokale Partie (andere Rundenzahl) geht der älteren Serverpartie vor
    var localNewer = !!mine && !mine.official && mine.status === 'active' && !!free && String(mine.started_at) > String(free.started_at);
    if (free) { if (!localNewer) store.free = keepDraft(free, mine); }
    else if (mine && mine.official && mine.status === 'active') store.free = null;
    persist();
  }
  async function refreshServer() {
    if (!loggedIn()) return null;
    try { var res = await Net.state(); applyServer(res); return res; }
    catch (e) { if (e.auth) toast('Anmeldung ungültig.'); return null; }
  }

  // ── Ansichten ──────────────────────────────────────────────────────────────
  function setView(v) {
    view = v; app.setAttribute('data-view', v);
    ['menu', 'lobby', 'game', 'final'].forEach(function (n) { $('#screen' + n[0].toUpperCase() + n.slice(1)).classList.toggle('hidden', v !== n); });
    $('#topMeta').classList.toggle('hidden', v !== 'game');
    $('#ctxGame').classList.toggle('hidden', v === 'menu' || (v !== 'game' && !onlineMode));
    if (v === 'menu' || !onlineMode) { $('#roster').classList.add('hidden'); $('#vsBar').classList.add('hidden'); $('#countdown').classList.add('hidden'); }
    if (v === 'game') setTimeout(function () { if (map) map.resize(); if (pano) pano.resize(); }, 50);
  }
  function syncGuessBtn() {
    var b = $('#btnGuess'); if (phase !== 'guess' || submitting || guessLocked) { if (phase !== 'guess') b.classList.remove('is-go', 'is-place'); return; }
    var go = !!guess; b.classList.toggle('is-go', go); b.classList.toggle('is-place', !go);
    b.innerHTML = go ? ic('target') + ' Tipp abgeben' : ic('pin') + ' Pin auf der Karte setzen';
  }
  function setHover(on) {
    var p = $('#mapPanel'); on = !!on && phase === 'guess' && FINE;
    if (pinned && phase === 'guess') on = true;
    if (p.classList.contains('is-hover') === on && p.classList.contains('is-pinned') === (pinned && phase === 'guess')) return;
    p.classList.toggle('is-hover', on); p.classList.toggle('is-pinned', pinned && phase === 'guess');
    if (map) map.resize();
  }
  function stopSoloTimer() { if (!soloTimer) return; clearInterval(soloTimer); soloTimer = 0; setTimer(null); }
  // Jede Runde beginnt mit kleiner Karte (Handy: zugeklappt); „Festhalten“ bleibt nur mit Maus bestehen
  function smallMap() {
    app.classList.remove('map-open'); setTimeUp(false);
    mapSize = 's'; var p = $('#mapPanel'); p.dataset.size = mapSize; p.classList.remove('is-hover');
    if (!FINE) { pinned = false; p.classList.remove('is-pinned'); $('#mapPin').setAttribute('aria-pressed', 'false'); $('#mapPin').classList.remove('on'); }
  }
  // Zeit um: die Straßenansicht verschwindet, der Pin lässt sich weiter setzen und abgeben
  function setTimeUp(on) {
    if (app.hasAttribute('data-timeup') === on) return;
    app.toggleAttribute('data-timeup', on); $('#timeUp').classList.toggle('hidden', !on);
    if (on) app.classList.add('map-open');
    setTimeout(function () { if (map) map.resize(); }, 300);
  }
  // Zeitlimit je Runde: die Frist liegt in der Partie (Neuladen verlängert sie nicht)
  function startSoloTimer(g, token) {
    stopSoloTimer();
    if (!g.time || !g.current) return;
    if (!g.current.deadline) { g.current.deadline = Date.now() + g.time * 1000; persist(); }
    var step = function () {
      if (token !== roundToken || game !== g || !g.current || phase !== 'guess') return;
      var left = Math.max(0, Math.ceil((g.current.deadline - Date.now()) / 1000));
      setTimer(left, false);
      if (!left) { $('#timerLabel').textContent = 'Zeit um'; setTimeUp(true); }
    };
    soloTimer = setInterval(step, 250); step();
  }
  function setPhase(p) {
    if (p !== 'guess') { stopSoloTimer(); setTimeUp(false); }
    phase = p; app.setAttribute('data-phase', p);
    app.toggleAttribute('data-solo', !onlineMode);   // Solo-Layout (Vollbild, Ergebnisleiste, Übersicht als Seite)
    if (p !== 'result' && p !== 'guess') app.classList.remove('map-open');
    if (p !== 'result') { var dh = $('#duelHead'); if (dh) { dh.hidden = true; dh.innerHTML = ''; } app.removeAttribute('data-res'); }
    var can = p === 'guess' && !!guess && !submitting && !guessLocked;
    $('#btnGuess').disabled = !can;
    $('#resultCard').classList.toggle('hidden', p !== 'result' || onlineMode);
    $('#onlineResult').classList.toggle('hidden', p !== 'result' || !onlineMode);
    $('#mapToggle').classList.toggle('has-guess', !!guess && p === 'guess');
    $('#mapToggle').innerHTML = ic('map') + ' ' + (guess && p === 'guess' && !guessLocked ? 'Karte · Tipp abgeben' : 'Karte');
    syncGuessBtn();
    app.dataset.phase = p; $('#panoStart').classList.toggle('hidden', !(p === 'guess' && app.dataset.move === '1'));
    if (p !== 'guess') { clearTimeout(hoverT); $('#mapPanel').classList.remove('is-hover', 'is-pinned'); }
    setTimeout(function () { if (map) map.resize(); }, 280);
  }
  function showMenu() {
    if (game) persist();
    game = null; guess = null; lastRound = null; roundToken++; onlineMode = false; guessLocked = false;
    if (!$('#summaryDialog').classList.contains('hidden')) closeDialog('summaryDialog');   // Übersichtsseite schließen
    setPhase('idle');
    if (menu) menu.reset();
    setView('menu'); refreshMenu();
  }
  function refreshMenu() {
    if (!menu) return;
    var d = store.daily, lg = loggedIn();
    if (!lg) menu.update('smDaily', { label: 'Daily', sub: 'Nur mit Account', cls: 'sm-accent' });
    else if (!d || !d.rounds.length) menu.update('smDaily', { label: 'Daily', sub: 'Heute · 1 Versuch', cls: 'sm-accent' });
    else if (d.status === 'finished') menu.update('smDaily', { label: 'Daily geschafft', sub: Logic.formatPoints(d.score) + ' Punkte', cls: 'sm-green' });
    else menu.update('smDaily', { label: 'Daily fortsetzen', sub: 'Runde ' + (d.rounds.length + 1) + ' / 5 · ' + Logic.formatPoints(d.score) + ' Punkte', cls: 'sm-accent' });
    menu.update('smLocal', resumable(store.free) ? { label: 'Weiter spielen', sub: progressText(store.free) } : { label: 'Spielen', sub: 'Allein' });
    var attrib = provider ? provider.attribution : (Provider.isMock() ? '' : 'Straßenansicht und Karte: Google Maps Platform');
    $('#menuAttrib').textContent = attrib; $('#gameAttrib').textContent = attrib;
  }
  function resumable(f) { return !!f && f.status === 'active' && (f.rounds.length > 0 || !!f.current); }
  function progressText(f) { return 'Runde ' + (f.total ? Math.min(f.total, f.rounds.length + 1) + ' / ' + f.total : f.rounds.length + 1) + ' · ' + Logic.formatPoints(f.score) + ' Punkte'; }
  // ── Einstellungen vor einer Solo-Partie ────────────────────────────────────
  function renderSetup() {
    document.querySelectorAll('#soloSetup [data-key]').forEach(function (group) {
      group.querySelectorAll('.chip').forEach(function (b) { var on = String(solo[group.dataset.key]) === b.dataset.v; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    });
    var f = store.free, r = $('#setupResume');
    r.classList.toggle('hidden', !resumable(f));
    if (resumable(f)) r.innerHTML = ic('play') + ' <span>Weiter spielen<small>' + esc(progressText(f)) + '</small></span>';
    $('#setupStart').innerHTML = ic(resumable(f) ? 'refresh' : 'play') + (resumable(f) ? ' Neue Partie starten' : ' Partie starten');
    $('#setupNote').textContent = !loggedIn() ? 'Ohne Account wird nichts gewertet.' : solo.total !== 5 ? 'Nur Partien mit 5 Runden zählen für die Bestenliste.' : solo.region === 'eu' ? 'EU-Partien zählen nicht für die Bestenliste.' : 'Zählt für die Bestenliste.';
  }
  function hudSet(o) {
    $('#roundValue').textContent = o.kind === 'online' || !o.rounds ? String(o.round) : o.round + ' / ' + o.rounds;   // online: nur die aktuelle Runde, nie „von wie vielen“
    $('#topMeta').classList.toggle('vs-on', !!o.vs);
    var sv = $('#scoreValue'), txt = Logic.formatPoints(o.score);
    if (sv.textContent !== txt) { sv.textContent = txt; sv.classList.remove('bump'); void sv.offsetWidth; sv.classList.add('bump'); }
    var chip = $('#modeChip'); chip.textContent = o.chip || ''; chip.classList.toggle('hidden', !o.chip); chip.dataset.kind = o.kind; chip.dataset.official = o.official === false ? 'no' : 'yes'; chip.title = o.title || '';
    $('#livesValue').parentElement.classList.toggle('hidden', o.hp == null || !!o.vs);
    if (o.hp != null) { $('#livesValue').textContent = Logic.formatPoints(o.hp); $('#livesValue').parentElement.classList.toggle('low', o.hp <= 1000); }
    $('#multValue').parentElement.classList.toggle('hidden', o.mult == null || !!o.vs);
    if (o.mult != null) $('#multValue').textContent = Logic.formatMult(o.mult);
  }
  function hud() {
    if (!game) return;
    var n = game.rounds.length + (phase === 'result' || game.status === 'finished' ? 0 : 1);
    if (game.total) n = Math.min(game.total, n);
    var tags = [game.region === 'eu' ? 'EU' : '', { random: 'Zufall', mix: 'Gemischt' }[game.kind] || '', { nomove: 'Ohne Bewegen', nmpz: 'NMPZ' }[game.mm] || ''];
    hudSet({ round: n, rounds: game.total, score: game.score, kind: game.mode, official: game.official,
      chip: game.mode === 'daily' ? 'Daily' + (game.official ? '' : ' · ungewertet') : tags.filter(Boolean).join(' · '),
      title: game.official ? 'Wird gewertet' : 'Wird nicht gewertet' });
  }
  function cover(state, text, opts) {
    opts = opts || {};
    clearTimeout(coverTimer);
    var c = $('#cover');
    if (!state) { c.classList.add('hidden'); return; }
    c.classList.remove('hidden'); c.dataset.state = state;
    $('#coverText').textContent = text || '';
    $('#coverActions').classList.toggle('hidden', state !== 'error');
    $('#coverRetry').classList.toggle('hidden', opts.retry === false);
    $('#coverSkip').classList.toggle('hidden', !opts.skip);
  }
  function setTimer(sec, rush) {
    var el = $('#timerValue');
    el.parentElement.classList.toggle('hidden', sec == null);
    if (sec != null) {
      el.innerHTML = String(sec) + '<span class="gg-unit">s</span>'; el.parentElement.classList.toggle('low', sec <= 10 || !!rush); el.parentElement.classList.toggle('rush', !!rush);
      $('#timerLabel').textContent = rush ? 'Letzte Chance' : 'Zeit';
    }
  }

  // ── Anbieter ───────────────────────────────────────────────────────────────
  async function ensureProvider() {
    if (provider) return provider;
    provider = await Provider.get();
    pano = provider.panorama($('#pano'));
    map = provider.map($('#map'));
    map.onClick(onMapClick);
    pano.onStatus(onPanoStatus);
    if (pano.onPov) pano.onPov(setCompass);
    $('#menuAttrib').textContent = provider.attribution; $('#gameAttrib').textContent = provider.attribution;
    return provider;
  }
  // Kompass: der Ring dreht sich gegen die Blickrichtung, das N zeigt immer nach Norden.
  function setCompass(heading) {
    var d = $('#compassDial'); if (!d) return;
    var h = Math.round(Number(heading) || 0);
    d.setAttribute('transform', 'rotate(' + (-h) + ' 32 32)');
    $('#compass').setAttribute('data-heading', String(((h % 360) + 360) % 360));
  }
  window.GeoCompass = { set: setCompass };
  function providerMessage(e) {
    if (e && e.config) return 'Straßenansicht nicht eingerichtet: GOOGLE_MAPS_API_KEY fehlt in env.js.';
    return (e && e.message) || 'Straßenansicht konnte nicht geladen werden.';
  }

  // ── Solo: starten / fortsetzen ─────────────────────────────────────────────
  function localFreeGame(o) {
    var plan = Logic.pickCandidates(fullPool(), Logic.CANDIDATES, null, { region: o.region, kind: o.kind, seen: loadSeen() });
    return Logic.newGame(Object.assign({}, o, { mode: 'free', official: false, plan: plan }));
  }
  var starting = false;
  async function startFree(options) {
    if (starting) return;
    starting = true;
    try {
      var o = Logic.normOptions(options || solo), g = null, old = store.free;
      if (old && old.official && old.id && old.status === 'active') { try { await Net.abandon(old.id); } catch (_) {} }
      // Gewertet (auf dem Server) werden nur Partien mit 5 Runden
      if (loggedIn() && o.total === Logic.ROUNDS) {
        try {
          g = Logic.fromServer(await Net.start(o));
          if (g && (g.region !== o.region || g.kind !== o.kind)) g = null;
          if (g) { g.mm = o.mm; g.time = o.time; }
        } catch (e) { toast(e.offline ? 'Offline – Partie wird nicht gewertet.' : 'Server nicht erreichbar – Partie wird nicht gewertet.', 3200); }
      }
      if (!g) {
        if (o.kind !== 'town') { try { await ensureSpots(); } catch (_) { toast('Zufallsstellen nicht ladbar – bitte noch einmal versuchen.', 3200); return; } }
        g = localFreeGame(o);
      }
      store.free = g; persist();
      enterGame(g);
    } finally { starting = false; }
  }
  async function openDaily() {
    if (!loggedIn()) {
      var ui = window.SpioniroAccountUI;
      if (ui && ui.requireAccount) ui.requireAccount({ title: 'Daily nur mit Account', text: 'Das Daily wird gewertet. Freie Partien gehen auch ohne.', onSuccess: function () { setTimeout(openDaily, 50); } });
      return;
    }
    if (!store.daily) {
      cover('loading', 'Daily wird geladen …'); setView('game');
      var res = await refreshServer();
      if (!res || !store.daily) { showMenu(); toast('Daily nicht erreichbar.'); return; }
    }
    enterGame(store.daily);
  }
  var cacheKey = '';
  function enterGame(g) {
    // Panorama-Cache gilt nur für diese Partie: dieselbe Orts-ID hat in jeder Partie einen anderen Zufallspunkt.
    var key = (g.id || '') + '|' + g.mode + '|' + (g.day || '') + '|' + g.started_at + '|' + g.plan.map(function (p) { return p.id + ':' + p.lat.toFixed(5) + ',' + p.lng.toFixed(5); }).join(';');
    if (key !== cacheKey) { panoCache = {}; cacheKey = key; }
    game = g; guess = null; lastRound = null; onlineMode = false; guessLocked = false;
    setView('game'); hud();
    var go = function () { if (game !== g) return; if (g.status === 'finished') showFinished(g); else startRound(); };
    if (needsSpots(g) && !window.GeoSpots) { setPhase('loading'); cover('loading', 'Lädt …'); ensureSpots().then(go, function () { if (game === g) { showMenu(); toast('Zufallsstellen nicht ladbar.'); } }); }
    else go();
  }
  // Fertige Partie (z. B. „Daily geschafft“ nach Neuladen): Karte erst anlegen, sonst bleibt die Übersicht ohne Karte
  async function showFinished(g) {
    var token = ++roundToken;
    if (!map) {
      setPhase('idle'); cover('loading', 'Karte wird geladen …');
      try { await ensureProvider(); } catch (e) { providerError = e; }
      if (token !== roundToken || game !== g) return;
    }
    cover(null); setPhase('idle'); showSummary();
  }

  // ── Solo-Runde ─────────────────────────────────────────────────────────────
  async function startRound() {
    if (!game) return;
    var token = ++roundToken, g = game;
    submitting = false; guess = null; lastRound = null;
    smallMap(); setPhase('loading'); hud();
    cover('loading', 'Lädt …');
    if (map) { map.clearResult(); map.reset(g.region); }
    try { await ensureProvider(); }
    catch (e) { providerError = e; if (token !== roundToken) return; cover('error', providerMessage(e), { retry: !e.config }); setPhase('error'); return; }
    if (token !== roundToken) return;
    var hit = null, cand = null;
    Logic.extendPlan(g, fullPool(), null, loadSeen());
    if (g.current && g.current.pano && Logic.nextCandidate(g) && Logic.nextCandidate(g).id === g.current.loc) {
      cand = Logic.nextCandidate(g); hit = { pano: g.current.pano, lat: g.current.lat, lng: g.current.lng };
    }
    var revived = false;
    while (!hit) {
      cand = Logic.nextCandidate(g);
      // Alle restlichen Orte ohne Bild? Übersprungene Orte nach der letzten gespielten Runde noch einmal prüfen (oft waren es nur
      // kurze Google-Fehler). Der Server zählt einen Ort erst beim nächsten Tipp als übersprungen – zurücknehmen ist also erlaubt.
      if (!cand && !revived) { revived = true; if (reviveSkipped(g)) continue; }
      if (!cand) { cover('error', 'Gerade findet sich kein weiterer Ort mit Straßenansicht. Prüfe die Verbindung und versuche es erneut.', { retry: true }); setPhase('error'); return; }
      try { hit = panoCache[cand.id] !== undefined ? panoCache[cand.id] : await provider.findPanorama(cand, g.mode === 'daily'); }
      catch (e) { if (token !== roundToken) return; cover('error', providerMessage(e), { retry: true }); setPhase('error'); return; }
      if (token !== roundToken) return;
      panoCache[cand.id] = hit;
      if (!hit) { if (g.skipped.indexOf(cand.id) < 0) g.skipped.push(cand.id); persist(); }
    }
    var same = !!g.current && g.current.loc === cand.id;
    g.current = { loc: cand.id, pano: hit.pano, lat: hit.lat, lng: hit.lng, glat: same ? g.current.glat : null, glng: same ? g.current.glng : null, deadline: same ? g.current.deadline : 0 };
    persist(); rememberSeen(cand.id);
    if (map) map.reset(g.region);                // beim ersten Start entsteht die Karte erst oben
    showPano({ pano: hit.pano, lat: hit.lat, lng: hit.lng, move: g.mode === 'daily' ? DAILY_MOVE : g.mm === 'move' && provider.move !== false, lock: g.mm === 'nmpz',
      pov: { heading: Logic.viewHeading((g.day || g.started_at) + ':' + cand.id), pitch: 0 } }, token);
    if (g.current.glat != null && g.current.glng != null) { guess = { lat: g.current.glat, lng: g.current.glng }; map.setGuess(guess); }
    setPhase('guess'); hud();
    startSoloTimer(g, token);
    prefetchNext(g);
  }
  function showPano(o, token) {
    app.dataset.move = o.move === false ? '0' : '1'; app.dataset.lock = o.lock ? '1' : '0';
    $('#pano').classList.toggle('gg-pano-lock', !!o.lock);
    pano.show(o);
    $('#mapTitle').innerHTML = ic('pin') + ' Wo bist du?';
    map.setGuess(null);
    coverTimer = setTimeout(function () { if (token === roundToken && phase === 'guess') cover(null); }, 2500);
  }
  function onPanoStatus(status) {
    if (phase !== 'guess' && phase !== 'loading') return;
    if (status === 'OK') { cover(null); return; }
    cover('error', 'Straßenbild nicht verfügbar (' + status + ').', { retry: true, skip: !guess && !onlineMode && !(game && game.mode === 'daily') });   // Daily: alle dieselben Orte
    setPhase('error');
  }
  async function prefetchNext(g) {
    var used = {}; g.rounds.forEach(function (r) { used[r.loc] = 1; }); g.skipped.forEach(function (id) { used[id] = 1; }); if (g.current) used[g.current.loc] = 1;
    var next = g.plan.find(function (p) { return !used[p.id] && panoCache[p.id] === undefined; });
    if (!next || !provider) return;
    try { panoCache[next.id] = await provider.findPanorama(next, g.mode === 'daily'); } catch (_) {}
  }
  function reviveSkipped(g) {
    var idx = function (id) { for (var i = 0; i < g.plan.length; i++) if (g.plan[i].id === id) return i; return -1; };
    var last = g.rounds.reduce(function (m, r) { return Math.max(m, idx(r.loc)); }, -1);
    var back = (g.skipped || []).filter(function (id) { return idx(id) > last; });
    if (!back.length) return false;
    g.skipped = g.skipped.filter(function (id) { return back.indexOf(id) < 0; });
    back.forEach(function (id) { delete panoCache[id]; });
    persist();
    return true;
  }
  function retryRound() {
    if (providerError && providerError.config) { toast('Zugangsdaten fehlen (siehe Doku).'); return; }
    providerError = null;
    if (onlineMode) { if (lastOnlineRound) stage.onlineRound(lastOnlineRound); return; }
    if (!game) return;
    if (game.current && phase === 'error' && pano && game.current.pano) panoCache[game.current.loc] = undefined;
    startRound();
  }
  function skipLocation() {
    if (!game || !game.current || guess || onlineMode || game.mode === 'daily') return;
    if (game.skipped.indexOf(game.current.loc) < 0) game.skipped.push(game.current.loc);
    panoCache[game.current.loc] = null; game.current = null; persist();
    startRound();
  }
  function onMapClick(ll) {
    if (phase !== 'guess' || submitting || guessLocked) return;
    if (!onlineMode && !game) return;
    guess = { lat: ll.lat, lng: ll.lng };
    map.setGuess(guess);
    if (!onlineMode && game.current) { game.current.glat = ll.lat; game.current.glng = ll.lng; persist(); }
    $('#btnGuess').disabled = false; syncGuessBtn();
    $('#mapToggle').classList.add('has-guess'); $('#mapToggle').innerHTML = ic('map') + ' Karte · Tipp abgeben';
  }

  // ── Tipp abgeben ───────────────────────────────────────────────────────────
  async function submitGuess() {
    if (phase !== 'guess' || submitting || !guess || guessLocked) return;
    var btn = $('#btnGuess');
    if (onlineMode) {
      submitting = true; btn.disabled = true; btn.innerHTML = ic('hourglass') + ' Senden …';
      var ok = await Online().submit(guess);
      submitting = false;
      if (!ok) { btn.disabled = false; btn.innerHTML = ic('target') + ' Tipp abgeben'; }
      else btn.innerHTML = ic('check') + ' Tipp gesendet';
      return;
    }
    if (!game || !game.current) return;
    var g = game, token = roundToken, loc = locOf(g.current.loc) || { id: g.current.loc, lat: g.current.lat, lng: g.current.lng, name: '', country: '' };
    var myGuess = guess, panoPos = { lat: g.current.lat, lng: g.current.lng };
    submitting = true; btn.disabled = true; btn.innerHTML = ic('hourglass') + ' Wertung …';
    var round = null;
    if (g.official) {
      try {
        var res = await Net.guess({ gameId: g.id, round: g.rounds.length + 1, locationId: loc.id, lat: myGuess.lat, lng: myGuess.lng, panoLat: panoPos.lat, panoLng: panoPos.lng });
        if (token !== roundToken || game !== g) return;
        var srv = Logic.fromServer(res.game);
        srv.mm = g.mm; srv.time = g.time;
        g.rounds = srv.rounds; g.skipped = srv.skipped; g.score = srv.score; g.distance_m = srv.distance_m; g.status = srv.status; g.finished_at = srv.finished_at;
        round = g.rounds[g.rounds.length - 1] || Logic.sanitizeGame({ plan: [loc], rounds: [res.round] }).rounds[0];
        g.current = null;
      } catch (e) {
        if (token !== roundToken || game !== g) return;
        submitting = false; btn.disabled = false; btn.innerHTML = ic('target') + ' Tipp abgeben';
        if (e.auth) toast('Anmeldung ungültig – Tipp nicht gewertet.', 4000);
        else if (/beendet|abgelaufen|bereits/i.test(e.message || '')) { toast('Partie wurde woanders weitergespielt.', 4000); await refreshServer(); game = store[slotOf(g)]; if (game) enterGame(game); else showMenu(); }
        else toast((e.offline ? 'Keine Verbindung' : 'Fehler') + ' – bitte erneut abgeben.', 4000);
        return;
      }
    } else {
      round = Logic.applyGuess(g, loc, myGuess, panoPos);
    }
    submitting = false; persist();
    showResult(round);
  }
  function showResult(round) {
    lastRound = round;
    var loc = locOf(round.loc);
    countTo($('#resultPoints'), round.points, 900, 650);   // erst läuft die Linie zum Ziel, dann zählen die Punkte hoch
    var lab = Logic.pointsLabel(round.points), bar = $('#resultBar');
    $('#resultLabel').textContent = lab.text; $('#resultLabel').className = 'gg-pm-label ' + lab.cls; bar.parentElement.className = 'gg-pm-bar ' + lab.cls;
    bar.style.animation = 'none'; bar.style.setProperty('--w', Math.min(100, Math.round(round.points / 50) / 1) / 1 + '%'); void bar.offsetWidth; bar.style.animation = '';
    $('#resultDist').innerHTML = ic('flag') + '<span>' + esc(Logic.formatDistance(round.dist_m)) + '</span>';
    var name = Logic.placeName(round.name || (loc && loc.name) || ''), country = round.country || (loc && loc.country) || '';
    $('#resultPlace').textContent = name ? name + (country ? ' · ' + country : '') : '–';
    $('#mapTitle').innerHTML = ic('flag') + ' Runde ' + round.n + ': ' + esc(name || 'Ergebnis');
    $('#btnNext').innerHTML = game.status === 'finished' ? ic('trophy') + ' Übersicht' : ic('next') + ' Weiter';
    $('#btnEnd').classList.toggle('hidden', !(game.total === 0 && game.status !== 'finished'));
    setPhase('result'); hud();
    app.classList.add('map-open');
    var g = { lat: round.glat, lng: round.glng }, t = { lat: round.lat, lng: round.lng };
    resultView = { g: g, t: t, items: null };
    $('#dailyBox').classList.add('hidden');
    redrawResult();
    setTimeout(function () { if (phase === 'result' && map) { map.resize(); redrawResult(); } }, 320);
    if (game && game.mode === 'daily' && game.official) loadDailyFriends(round);
    try { var u = UI(); if (u && u.sfx) u.sfx(round.points >= 4000 ? 'win' : 'click'); } catch (_) {}
  }
  function countTo(el, to, dur, delay) {
    var reduce = !!(UI() && UI().reducedMotion && UI().reducedMotion());
    el.dataset.to = String(to);
    if (reduce || !dur) { el.textContent = Logic.formatPoints(to); return; }
    el.textContent = '0';
    var start = 0, token = ++countToken;
    setTimeout(function () {
      (function step(t) { if (token !== countToken) return; if (!start) start = t; var k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3);
        el.textContent = Logic.formatPoints(Math.round(to * e)); if (k < 1) requestAnimationFrame(step); })(performance.now());
    }, delay || 0);
  }
  var countToken = 0;
  // Freie Kartenfläche für den Ausschnitt: Solo-Ergebnisleiste unten bzw. Übersicht rechts/unten nicht verdecken
  function fitPadding(kind) {
    var phone = innerWidth < 760, top = 96;
    if (onlineMode) return 60;
    if (kind === 'summary') return phone ? { top: top, right: 30, left: 30, bottom: Math.round(innerHeight * 0.62) } : { top: top, right: 490, bottom: 40, left: 50 };
    // Mit Freundesliste ist die Ergebnisleiste höher: Ausschnitt darüber halten
    var bar = $('#dailyBox').classList.contains('hidden') ? 0 : document.querySelector('.gg-map-foot').offsetHeight + 40;
    return phone ? { top: top, right: 30, left: 30, bottom: Math.max(260, bar) } : { top: top, right: 60, bottom: Math.max(190, bar), left: 60 };
  }
  function redrawResult() {
    if (!resultView || !map) return;
    if (map.setPadding) map.setPadding(fitPadding('result'));
    if (resultView.items) map.showResultMulti(resultView.items, resultView.t); else map.showResult(resultView.g, resultView.t);
  }
  function initials(name) { return String(name || '?').trim().slice(0, 2).toUpperCase(); }
  // ── Daily: Vergleich mit Freunden ──────────────────────────────────────────
  // Rangliste nach Entfernung (scrollbar, eigene Zeile bleibt sichtbar). Auf der Karte stehen nur du und die
  // FRIEND_PINS Besten; eine Zeile antippen zeigt genau diesen Tipp (nochmal antippen: zurück).
  var FRIEND_PINS = 5;
  function avatarOf(v) { return window.SpioniroUI && window.SpioniroUI.avatar ? window.SpioniroUI.avatar(v || '', '') : ''; }
  function standings(mine, rows) {
    var all = [{ me: true, name: 'Du', dist: mine.dist_m, pts: mine.points, glat: mine.glat, glng: mine.glng, row: null }].concat(rows.map(function (r) {
      var rd = r.round || {};
      return { me: false, name: r.display_name || r.username || '?', dist: rd.dist_m, pts: rd.points, glat: rd.glat, glng: rd.glng, row: r };
    })).sort(function (a, b) { return a.dist - b.dist; });
    var other = 0;
    all.forEach(function (x, i) { x.rank = i + 1; x.color = x.me ? COLORS[0] : COLORS[(other++ % (COLORS.length - 1)) + 1]; });
    return all;
  }
  /** Liste füllen; onShow(sichtbare Einträge) läuft sofort und bei jeder Auswahl. */
  function fillStandings(head, list, all, onShow) {
    var P = window.SpioniroPlayerIdentity, sel = -1;
    var mine = all.filter(function (x) { return x.me; })[0];
    head.innerHTML = '<b>Platz ' + mine.rank + ' von ' + all.length + '</b><small></small>';
    list.innerHTML = all.map(function (x, i) {
      var who = x.me ? '<span class="spi-identity"><span class="spi-avatar">' + myAvatarHtml() + '</span><span class="spi-name">Du</span></span>' : (P && P.render ? P.render(x.row, { link: true }) : esc(x.name));
      return '<li class="' + (x.me ? 'me' : '') + '" data-i="' + i + '" tabindex="0" role="button" aria-pressed="false" style="--pc:' + x.color + '"><span class="gg-rk">' + x.rank + '</span><span class="nm">' + who + '</span><span class="d">' + esc(Logic.formatDistance(x.dist)) + '</span><b>' + Logic.formatPoints(x.pts) + '</b></li>';
    }).join('');
    var show = function () {
      var shown = 0, visible = all.filter(function (x, i) { return x.me || (sel < 0 ? shown++ < FRIEND_PINS : i === sel); });
      list.querySelectorAll('li').forEach(function (li) { var on = Number(li.dataset.i) === sel; li.classList.toggle('is-sel', on); li.setAttribute('aria-pressed', String(on)); });
      head.lastElementChild.textContent = sel >= 0 ? 'Nochmal antippen: zurück' : all.length > FRIEND_PINS + 1 ? 'Karte: du + Top ' + FRIEND_PINS + ' · Zeile antippen' : 'Zeile antippen zum Vergleichen';
      onShow(visible);
    };
    var toggle = function (li) { var i = Number(li.dataset.i); sel = sel === i ? -1 : i; show(); };
    list.onclick = function (e) { var li = e.target.closest('li[data-i]'); if (li) toggle(li); };
    list.onkeydown = function (e) { var li = e.target.closest('li[data-i]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(li); } };
    show();
  }
  // Daily: nach dem eigenen Tipp sehen, wie die Freunde diese Runde schon gespielt haben (der Server liefert erst dann)
  async function loadDailyFriends(round) {
    var g = game, token = roundToken;
    try {
      var res = await Net.dailyRound(round.n);
      if (token !== roundToken || game !== g || phase !== 'result' || lastRound !== round) return;
      var rows = (res && res.rows) || [];
      if (!rows.length) return;
      $('#dailyBox').classList.remove('hidden');
      fillStandings($('#dailyHead'), $('#dailyRank'), standings(round, rows), function (visible) {
        resultView.items = visible.map(function (x) { return { lat: x.glat, lng: x.glng, color: x.color, label: x.me ? 'DU' : initials(x.name), html: x.me ? myAvatarHtml() : avatarOf(x.row && x.row.avatar), me: x.me }; });
        redrawResult();
      });
    } catch (_) {}
  }
  // Endlose Partie beenden → Übersicht
  function endGame() {
    var g = game; if (!g || g.total !== 0 || !g.rounds.length) return;
    g.status = 'finished'; g.finished_at = new Date().toISOString(); g.current = null; persist();
    guess = null; lastRound = null; resultView = null; roundToken++;
    if (map) map.clearResult();
    app.classList.remove('map-open'); setPhase('idle'); showSummary();
  }
  function nextRound() {
    if (phase !== 'result') return;
    lastNextAt = Date.now();
    if (onlineMode) { Online().next(); return; }
    if (!game) return;
    guess = null; lastRound = null; resultView = null;
    $('#dailyBox').classList.add('hidden');
    map.clearResult();
    app.classList.remove('map-open');
    if (game.status === 'finished') { setPhase('idle'); showSummary(); return; }
    startRound();
  }

  // ── Gesamtübersicht (Solo) ─────────────────────────────────────────────────
  function showSummary() {
    var g = game; if (!g) return;
    $('#summaryTitle').innerHTML = ic('flag') + ' ' + (g.mode === 'daily' ? 'Daily geschafft' : 'Partie beendet');
    $('#summaryScore').textContent = Logic.formatPoints(g.score);
    $('#summarySub').textContent = 'von ' + Logic.formatPoints(Logic.MAX_ROUND * (g.total || g.rounds.length)) + ' · ' + Logic.formatDistance(g.distance_m);
    var best = serverState && serverState.best;
    $('#summaryNote').textContent = !g.official ? (!loggedIn() ? 'Nicht gewertet (ohne Account).' : g.total !== 5 ? 'Nicht gewertet (nur 5 Runden zählen).' : 'Nicht gewertet.') : g.mode === 'daily' ? 'Gewertet · morgen gibt es neue Orte.' : g.region === 'eu' ? 'EU-Modus · zählt nicht für die Bestenliste.' : (best && g.score >= best.score ? 'Neuer Rekord!' : '');
    var avHtml = myAvatarHtml();
    $('#summaryLegend').innerHTML = '<span class="lg"><span class="lg-t"><i>1</i></span>Richtiger Ort</span><span class="lg"><span class="lg-g">' + avHtml + '</span>Dein Tipp</span>';
    $('#summaryList').innerHTML = g.rounds.map(function (r) {
      var loc = locOf(r.loc), name = r.name || (loc && loc.name) ? Logic.placeName(r.name || loc.name) : 'Ort', country = r.country || (loc && loc.country) || '';
      return '<li class="gg-summary-row" data-n="' + r.n + '" tabindex="0" role="button" aria-label="Runde ' + r.n + ' auf der Karte zeigen"><span class="n">' + r.n + '</span><span class="place"><b>' + esc(name) + '</b><small>' + esc(country) + '</small></span>' +
        '<span class="pts"><b>' + Logic.formatPoints(r.points) + '</b><small>' + esc(Logic.formatDistance(r.dist_m)) + '</small></span></li>';
    }).join('');
    $('#summaryAgain').innerHTML = ic('play') + (g.mode === 'daily' ? ' Freie Partie' : ' Nochmal');
    $('#summaryAgain').classList.remove('hidden');
    // Nach einem normalen Spiel kein Hub-Knopf (Pfeil oben links reicht); dann ist der Knopf „Nochmal“ kleiner und mittig
    $('#summaryHome').classList.toggle('hidden', g.mode !== 'daily'); document.querySelector('.gg-summary-actions').classList.toggle('single', g.mode !== 'daily');
    showBoard(g.mode === 'daily' ? 'daily' : null);   // Bestenliste nur nach dem Daily (nur Freunde), nie im freien Spiel
    // Kein Pop-up: Übersicht als eigene Seite – Karte mit allen Runden (Tipp ↔ Ziel, nummeriert), daneben/darunter die Wertung
    var el = $('#summaryDialog'); el.classList.add('is-page'); el.setAttribute('aria-modal', 'false'); el.classList.remove('hidden'); requestAnimationFrame(function () { el.classList.add('on'); });
    setView('game'); setPhase('summary'); app.classList.add('map-open'); cover(null);
    var pairs = g.rounds.filter(function (r) { return isFinite(r.glat) && isFinite(r.lat); }).map(function (r) {
      var loc = locOf(r.loc), nm = r.name || (loc && loc.name) || '';
      return { n: r.n, g: { lat: r.glat, lng: r.glng }, t: { lat: r.lat, lng: r.lng }, name: nm ? Logic.placeName(nm) : '', country: r.country || (loc && loc.country) || '',
        distText: Logic.formatDistance(r.dist_m), pointsText: Logic.formatPoints(r.points) + ' / ' + Logic.formatPoints(Logic.MAX_ROUND) };
    });
    var rows = $('#summaryList').querySelectorAll('[data-n]');
    // Daily (gewertet): eine Runde wählen → Tipps der Freunde dazu auf der Karte und in der Liste (Server liefert sie erst nach eigenem Tipp)
    var withFriends = g.mode === 'daily' && g.official && !!g.id, fToken = ++summaryFriendsToken, fCache = {};
    var mark = function (n) {
      rows.forEach(function (li) { li.classList.toggle('is-sel', Number(li.dataset.n) === n); });
      if (withFriends) showSummaryFriends(n, g, fCache, fToken);
    };
    var pick = function (n) { if (!map || !map.focusPair) return; var same = rows.length && $('#summaryList').querySelector('.is-sel[data-n="' + n + '"]'); map.focusPair(same ? 0 : n); };
    rows.forEach(function (li) {
      li.onclick = function () { pick(Number(li.dataset.n)); };
      li.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(Number(li.dataset.n)); } };
    });
    if (map && map.setPadding) map.setPadding(fitPadding('summary'));
    // Marker erst nach dem Rendern der Seite setzen; der zweite Aufruf passt nur den Ausschnitt neu an (keine neuen Marker/Animation)
    if (map && map.showPairs) { map.showPairs(pairs, { html: avHtml, onSelect: mark }); setTimeout(function () { if (phase === 'summary' && map) map.resize(); }, 320); }
  }
  var summaryFriendsToken = 0;
  function clearSummaryFriends() {
    var old = $('#summaryList').querySelector('.gg-summary-friends'); if (old) old.remove();
    if (map && map.clearOthers) map.clearOthers();
  }
  async function showSummaryFriends(n, g, cache, token) {
    clearSummaryFriends();
    if (!n) return;
    var li = $('#summaryList').querySelector('.gg-summary-row[data-n="' + n + '"]'); if (!li) return;
    var box = document.createElement('li'); box.className = 'gg-summary-friends'; box.innerHTML = '<p class="gg-sf-note">Freunde werden geladen …</p>';
    li.insertAdjacentElement('afterend', box);
    var rows = cache[n];
    if (rows) await null;       // erst nach dem Ausschnitt der gewählten Runde zeichnen
    else {
      try { var res = await Net.dailyRound(n); rows = cache[n] = (res && res.rows) || []; }
      catch (e) { rows = null; }
    }
    if (token !== summaryFriendsToken || phase !== 'summary' || game !== g || !box.isConnected) return;
    if (!rows) { box.innerHTML = '<p class="gg-sf-note">Tipps der Freunde gerade nicht erreichbar.</p>'; return; }
    if (!rows.length) { box.innerHTML = '<p class="gg-sf-note">Noch kein Freund hat diese Runde gespielt.</p>'; return; }
    var mine = g.rounds.filter(function (r) { return r.n === n; })[0]; if (!mine) return;
    box.innerHTML = '<p class="gg-rank-head"></p><ol class="gg-online-rank gg-daily-rank"></ol>';
    fillStandings(box.firstElementChild, box.lastElementChild, standings(mine, rows), function (visible) {
      if (!map || !map.showOthers) return;
      var items = visible.filter(function (x) { return !x.me && isFinite(x.glat) && isFinite(x.glng); }).map(function (x) {
        return { lat: x.glat, lng: x.glng, color: x.color, label: x.name, html: avatarOf(x.row.avatar), info: Logic.formatDistance(x.dist) + ' · ' + Logic.formatPoints(x.pts) + ' Punkte' };
      });
      if (items.length) map.showOthers(n, items); else if (map.clearOthers) map.clearOthers();
    });
    try { box.scrollIntoView({ block: 'nearest' }); } catch (_) {}
  }
  // Eigener Avatar als Markup (Konto-Profilbild); ohne Konto der Standard-Avatar bzw. leer → Pin zeigt „Du“
  function myAvatarHtml() {
    var av = ''; try { var snap = window.SpioniroAccount && window.SpioniroAccount.getSnapshot && window.SpioniroAccount.getSnapshot(); av = (snap && snap.avatar) || ''; } catch (_) {}
    try { return window.SpioniroUI && window.SpioniroUI.avatar ? (window.SpioniroUI.avatar(av, '') || '') : ''; } catch (_) { return ''; }
  }

  // ── Online-Spielfläche (für online.js) ─────────────────────────────────────
  var stage = {
    ensureProvider: ensureProvider, hud: hudSet, timer: setTimer,
    showLobby: function () { onlineMode = true; closeDialog('summaryDialog'); closeDialog('settingsDialog'); setPhase('idle'); setView('lobby'); },
    showFinal: function () { onlineMode = true; closeDialog('settingsDialog'); roundToken++; setPhase('idle'); if (map) map.clearResult(); setView('final'); },
    showGame: function () { onlineMode = true; setView('game'); },
    countdown: function (n, round) {
      var cd = $('#countdown'), key = n == null ? null : round + ':' + n;
      if (key === cdShown) return; cdShown = key;
      if (n == null) { cd.classList.add('hidden'); return; }
      $('#countdownNum').textContent = n; $('#countdownRound').textContent = 'Runde ' + round; cd.classList.remove('hidden');
      try { var u = UI(); if (u && u.sfx) u.sfx('click'); } catch (_) {}
    },
    onlineRound: async function (o) {
      lastOnlineRound = o;
      resultView = null; $('#dailyBox').classList.add('hidden');
      onlineMode = true; game = null; guess = null; lastRound = null; submitting = false; guessLocked = !!(o.spectator || o.guessed);
      var token = ++roundToken;
      $('#btnGuess').innerHTML = ic('pin') + ' Pin auf der Karte setzen'; $('#btnGuess').classList.add('is-place'); $('#btnGuess').classList.remove('is-go');
      setView('game'); setPhase('loading'); cover('loading', 'Lädt …');
      hudSet({ round: o.round, rounds: o.rounds, score: o.score, kind: 'online', chip: '' });
      try { await ensureProvider(); } catch (e) { providerError = e; if (token !== roundToken) return; cover('error', providerMessage(e), { retry: !e.config }); setPhase('error'); return; }
      if (token !== roundToken) return;
      map.clearResult(); map.reset(o.region); smallMap();
      showPano({ pano: o.pano, lat: o.lat, lng: o.lng, move: o.move, lock: o.lock }, token);
      setPhase('guess');
    },
    alert: function (on) { var st = $('#stage'); if (st) st.classList.toggle('gg-alert', !!on); },   // roter Rand: ein Gegner hat getippt
    hurt: function (kind) {
      var el = $('#hurt'); el.className = 'gg-hurt'; void el.offsetWidth; el.classList.add(kind === 'hit' ? 'is-hit' : 'is-best');
      var st = $('#stage'); if (kind === 'hit') { st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); }
      try { var u = UI(); if (u && u.buzz && kind === 'hit') u.buzz(); } catch (_) {}
    },
    setGuessLocked: function (on) { guessLocked = !!on; if (phase === 'guess') setPhase('guess'); },
    autoSubmit: function () { if (phase === 'guess' && guess && !guessLocked && !submitting) submitGuess(); },
    onlineReveal: function (items, target, html, title, head) {
      resultView = null;
      $('#onlineResult').innerHTML = html;
      var dh = $('#duelHead'); dh.innerHTML = head || ''; dh.hidden = !head; if (head) app.setAttribute('data-res', 'duel'); else app.removeAttribute('data-res');
      $('#mapTitle').innerHTML = ic('flag') + ' ' + esc(title);
      setPhase('result'); app.classList.add('map-open');
      if (!map) return;
      if (map.setPadding) map.setPadding(60);   // Online: eigene Aufteilung, Standardabstand
      map.showResultMulti(items, target);
      setTimeout(function () { if (phase === 'result' && map) { map.resize(); map.showResultMulti(items, target); } }, 320);
    },
    onlineEnded: function () { onlineMode = false; lastOnlineRound = null; roundToken++; cdShown = null; closeDialog('summaryDialog'); if (map) map.clearResult(); showMenu(); },
  };

  // ── Dialoge ────────────────────────────────────────────────────────────────
  function openDialog(id) {
    var el = $('#' + id); el.classList.remove('hidden'); requestAnimationFrame(function () { el.classList.add('on'); });
    app.inert = true;
    var f = el.querySelector('[data-autofocus]'); if (f) { try { f.focus({ preventScroll: true }); } catch (_) {} }
  }
  function closeDialog(id) {
    var el = $('#' + id); el.classList.remove('on'); el.classList.add('hidden');
    if (id === 'summaryDialog') { el.classList.remove('is-page'); if (phase === 'summary') { if (map) map.clearResult(); setPhase('idle'); app.classList.remove('map-open'); } }
    app.inert = ['settingsDialog', 'summaryDialog'].some(function (n) { var d = $('#' + n); return !d.classList.contains('hidden') && !d.classList.contains('is-page'); });
  }
  // Bestenliste erscheint nur im Daily-Abschluss (Freunde, heute); null = aus (freies Spiel)
  function showBoard(mode) {
    $('#summaryBoardDaily').classList.toggle('hidden', mode !== 'daily');
    if (mode !== 'daily') return;
    var el = $('#summaryBoardDaily');
    if (!boards[mode]) boards[mode] = Board.mount(el, { mode: mode, getInfo: function () { return { loggedIn: loggedIn() }; }, onLogin: login });
    boards[mode].invalidate(); boards[mode].setScope(mode === 'best' ? 'global' : 'daily_friends'); boards[mode].refresh(true);
  }
  function login() { var ui = window.SpioniroAccountUI; try { if (ui && ui.openLogin) ui.openLogin({}); } catch (_) {} }
  function openSettings() {
    var info = '';
    if (onlineMode) info = 'Lobby ' + (Online() ? Online().code() : '') + (Online() && Online().isHost() ? ' · du bist Host' : '') + '.';
    else if (view === 'game' && game) info = game.mode === 'daily' ? 'Daily: ein Versuch, Tipps sind endgültig.' : game.official ? 'Gewertete Partie.' : 'Nicht gewertet.';
    else info = loggedIn() ? '' : 'Ohne Account: nur lokal, nicht gewertet.';
    $('#settingsInfo').textContent = info; $('#settingsNote').textContent = '';
    var daily = view === 'game' && game && game.mode === 'daily';
    $('#setRestart').classList.toggle('hidden', daily || onlineMode); $('#setGiveUp').classList.toggle('hidden', daily || onlineMode);
    var endless = view === 'game' && !onlineMode && !!game && game.total === 0 && game.rounds.length > 0;
    $('#setGiveUp').firstElementChild.textContent = endless ? 'Partie beenden' : 'Aufgeben';
    $('#setGiveUp').lastElementChild.textContent = endless ? 'Zur Übersicht' : 'Ohne Wertung';
    $('#setLeave').classList.toggle('hidden', !onlineMode); $('#setMenu').classList.toggle('hidden', onlineMode);
    openDialog('settingsDialog');
  }
  var confirmBtn = null, confirmTimer = null;
  function resetConfirm() { if (confirmBtn) { confirmBtn.firstElementChild.textContent = confirmBtn.dataset.label; confirmBtn.classList.remove('is-confirm'); confirmBtn = null; } clearTimeout(confirmTimer); }
  function confirmTap(btn, action) {
    if (confirmBtn === btn) { resetConfirm(); action(); return; }
    resetConfirm(); confirmBtn = btn; btn.dataset.label = btn.firstElementChild.textContent; btn.firstElementChild.textContent = 'Wirklich? Nochmal tippen'; btn.classList.add('is-confirm');
    confirmTimer = setTimeout(resetConfirm, 3500);
  }
  async function abandonCurrent() {
    var g = game; if (!g || g.mode === 'daily') return;
    roundToken++;
    if (g.official && g.id) { try { await Net.abandon(g.id); } catch (_) {} }
    g.status = 'abandoned'; if (store[slotOf(g)] === g) store[slotOf(g)] = null; persist();
  }
  async function restart() { var o = game ? Logic.normOptions(game) : solo; closeDialog('settingsDialog'); await abandonCurrent(); game = null; startFree(o); }
  async function giveUp() {
    closeDialog('settingsDialog');
    if (game && game.total === 0 && game.rounds.length) { endGame(); return; }
    await abandonCurrent(); showMenu();
  }
  async function leaveOnline() {
    if (!Online() || !Online().active()) return showMenu();
    var ok = await UI().confirm({ title: view === 'lobby' ? 'Lobby verlassen?' : 'Partie verlassen?', ok: 'Verlassen', cancel: 'Bleiben' });
    if (ok) Online().leave();
  }

  // ── Verdrahtung ────────────────────────────────────────────────────────────
  var ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><g class="sm-bob"><circle cx="110" cy="64" r="48" fill="#3fa7ff"/><path d="M74 44c10-8 24-6 30 4s-2 20 10 26 26 4 30-8M66 70c12-2 22 6 24 16M126 24c-6 8 2 16 12 14s14 8 8 16" fill="none" stroke="#3ddc84" stroke-width="9" stroke-linecap="round"/><path d="M74 44c10-8 24-6 30 4s-2 20 10 26 26 4 30-8M66 70c12-2 22 6 24 16M126 24c-6 8 2 16 12 14s14 8 8 16" fill="none" stroke="#150f2b" stroke-width="2.5" stroke-dasharray="3 5"/><circle cx="110" cy="64" r="48" fill="none"/></g>'
    + '<g class="sm-bob2"><path d="M164 10c-11 0-20 9-20 20 0 15 20 36 20 36s20-21 20-36c0-11-9-20-20-20z" fill="#ff5fa2"/><circle cx="164" cy="30" r="7" fill="#fff7ea"/></g></g></svg>';
  function mountMenu() {
    menu = window.SpioniroStartMenu.mount({
      into: '#menuMount', title: 'GeoGuessr', sub: 'Wo auf der Welt bist du?', art: ART,
      localFirst: true, createLabel: 'Lobby erstellen', createIcon: 'users', codeNumeric: false, codeMax: 6, codePlaceholder: 'Lobby-Code',
      onCreate: function () { Online() && Online().create(); }, onJoin: function (code) { Online() && Online().join(code); }, status: ['#homeStatus'],
      extras: [
        { id: 'smDaily', label: 'Daily', sub: 'Heute · 1 Versuch', icon: 'sun', cls: 'sm-accent', order: -2, onClick: openDaily },
      ],
      localLabel: 'Spielen', localSub: 'Allein', localIcon: 'globe',
      setup: ['#soloSetup'], onLocal: renderSetup, onBack: refreshMenu,
    });
  }
  function wire() {
    $('#btnGuess').addEventListener('click', submitGuess);
    $('#btnNext').addEventListener('click', nextRound);
    $('#btnEnd').addEventListener('click', endGame);
    $('#soloSetup').addEventListener('click', function (e) {
      var b = e.target.closest('.chip'); if (!b) return;
      var key = b.parentNode.dataset.key, change = Object.assign({}, solo);
      change[key] = key === 'total' || key === 'time' ? Number(b.dataset.v) : b.dataset.v;
      solo = Logic.normOptions(change); savePrefs(); renderSetup();
    });
    $('#setupStart').addEventListener('click', function () { startFree(solo); });
    $('#setupResume').addEventListener('click', function () { if (resumable(store.free)) enterGame(store.free); });
    $('#mapToggle').addEventListener('click', function () { if (Date.now() - lastNextAt < 450) return;   // Doppeltipp auf „Weiter“ darf die Karte nicht aufklappen
      app.classList.add('map-open'); setTimeout(function () { map && map.resize(); }, 300); });
    $('#mapClose').addEventListener('click', function () { app.classList.remove('map-open'); });
    var panel = $('#mapPanel');
    panel.addEventListener('pointerenter', function (e) { if (!FINE || e.pointerType === 'touch') return; clearTimeout(hoverT); hoverT = setTimeout(function () { setHover(true); }, 140); });
    panel.addEventListener('pointerleave', function () { clearTimeout(hoverT); hoverT = setTimeout(function () { setHover(false); }, 450); });
    $('#mapPin').addEventListener('click', function () { pinned = !pinned; $('#mapPin').setAttribute('aria-pressed', String(pinned)); $('#mapPin').classList.toggle('on', pinned); setHover(pinned); });
    $('#panoStart').addEventListener('click', function () { if (pano && pano.reset) pano.reset(); });
    $('#mapSize').addEventListener('click', function () { mapSize = mapSize === 's' ? 'm' : mapSize === 'm' ? 'l' : 's'; $('#mapPanel').dataset.size = mapSize; });
    $('#mapPanel').addEventListener('transitionend', function (e) { if (e.target === e.currentTarget && map) map.resize(); });
    $('#coverRetry').addEventListener('click', retryRound);
    $('#coverSkip').addEventListener('click', skipLocation);
    $('#coverMenu').addEventListener('click', function () { if (onlineMode) leaveOnline(); else showMenu(); });
    $('#btnMenu').addEventListener('click', openSettings);
    $('#setMenu').addEventListener('click', function () { closeDialog('settingsDialog'); if (onlineMode) leaveOnline(); else showMenu(); });
    $('#setLeave').addEventListener('click', function () { closeDialog('settingsDialog'); leaveOnline(); });
    $('#setRestart').addEventListener('click', function (e) { confirmTap(e.currentTarget, restart); });
    $('#setGiveUp').addEventListener('click', function (e) { confirmTap(e.currentTarget, giveUp); });
    $('#summaryAgain').addEventListener('click', function () { var o = game && game.mode !== 'daily' ? Logic.normOptions(game) : solo; closeDialog('summaryDialog'); game = null; startFree(o); });
    $('#backLink').addEventListener('click', function (e) { if (Online() && Online().active()) { e.preventDefault(); leaveOnline(); } });
    var closeSummary = function () { if (onlineMode) return; if (game && game.status === 'finished') showMenu(); };
    document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-close'); closeDialog(id); resetConfirm(); if (id === 'summaryDialog') closeSummary(); }); });
    document.querySelectorAll('.gg-overlay').forEach(function (o) { o.addEventListener('click', function (e) { if (e.target === o) { closeDialog(o.id); resetConfirm(); if (o.id === 'summaryDialog') closeSummary(); } }); });
    document.addEventListener('click', function (e) { if (e.target.closest('[data-login]')) login(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { ['summaryDialog', 'settingsDialog'].forEach(function (id) { if (!$('#' + id).classList.contains('hidden')) { closeDialog(id); if (id === 'summaryDialog') closeSummary(); } }); resetConfirm(); return; }
      if (app.inert || view !== 'game' || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input,textarea')) return;
      if (e.key === 'Enter') { if (phase === 'guess' && guess) { e.preventDefault(); submitGuess(); } else if (phase === 'result') { e.preventDefault(); nextRound(); } }
    });
    // Google-Einrichtungsfehler (Abrechnung, Adresse nicht freigegeben, API aus …): im Spiel mit Lösung anzeigen
    window.addEventListener('geo:googleerror', function (e) {
      if (view !== 'game') return;
      var d = e.detail || {};
      providerError = Object.assign(new Error(d.message || 'Google-Fehler'), { config: true });
      cover('error', d.message || 'Google Maps konnte nicht geladen werden.', { retry: false }); setPhase('error');
    });
    document.addEventListener('fullscreenchange', function () { setTimeout(function () { if (map) map.resize(); if (pano) pano.resize(); }, 150); });
    window.addEventListener('resize', function () { if (map) map.resize(); if (pano) pano.resize(); });
    window.addEventListener('pagehide', function () { if (game) persist(); });
    try {
      window.SpioniroAccount && window.SpioniroAccount.onChange && window.SpioniroAccount.onChange(function () {
        var o = currentOwner();
        if (o === owner) { refreshMenu(); return; }
        owner = o; roundToken++; game = null; setPhase('idle');
        loadLocal(owner); if (view !== 'menu' && !onlineMode) setView('menu'); if (menu) menu.reset(); refreshMenu();
        refreshServer().then(refreshMenu);
        Object.keys(boards).forEach(function (k) { boards[k].invalidate(); });
      });
    } catch (_) {}
  }

  async function boot() {
    owner = currentOwner();
    loadLocal(owner); mountMenu(); wire();
    try { window.SpioniroOnlineGate && window.SpioniroOnlineGate.protect('#smCreate, #smJoin', { inputs: '#smCode' }); } catch (_) {}
    $('#mapPanel').dataset.size = mapSize;
    $('#ctxGame').classList.add('hidden');
    setView('menu'); refreshMenu();
    var p = new URLSearchParams(location.search);
    history.replaceState(null, '', location.pathname + (p.get('mock') === '1' ? '?mock=1' : ''));
    window.__geo = { get map() { return map; }, get game() { return game; }, get store() { return store; }, get phase() { return phase; }, get view() { return view; }, get guess() { return guess; }, get provider() { return provider; }, get online() { return onlineMode; }, get locked() { return guessLocked; }, get busy() { return submitting; },
      submit: submitGuess, next: nextRound, resetCache: function () { panoCache = {}; }, setGuess: onMapClick, startFree: startFree, openDaily: openDaily, showMenu: showMenu, refreshServer: refreshServer, Logic: Logic, stage: stage };
    await refreshServer(); refreshMenu();
    var join = p.get('join');
    if (Online()) Online().boot(join);
    if (!join && p.get('daily') === '1' && !(Online() && Online().active())) openDaily();
  }
  boot();
})();
