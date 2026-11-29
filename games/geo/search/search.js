/**
 * search.js – Geo-Suche (Alpha, nur DevArena): Begriffe in der Straßenansicht finden.
 *
 *   Ablauf: Begriffsliste → große Karte → Ort antippen → Straßenansicht → „Capture“ → Gesuchtes einkreisen →
 *   Begriff wählen → „Fertig“ (Fund wird abgeschickt). Am Ende Abstimmung über jeden Fund, dann Ergebnis.
 *
 *   Fund-Format (cap): { id, by, term, pano, lat, lng, h, p, z, ar, poly:[[x,y]…], t }
 *     Kein Bildschirmfoto (Google-Bedingungen + Browser verbieten das Auslesen des Panoramas): gespeichert werden
 *     Panorama-ID, Blickrichtung (h/p), Zoom (z), Seitenverhältnis (ar) und der Kreis als Punkte (0–1 relativ zum Bild).
 *     Die Fund-Ansicht öffnet dasselbe Panorama gesperrt im selben Seitenverhältnis – so sitzt der Kreis wieder genau.
 *
 *   Solo: alles lokal. Duo: Supabase Realtime (Broadcast + Presence, keine Tabellen). Der Host hält den Spielstand und
 *   verteilt ihn (Ereignis „state“); der Gast schickt nur Absichten (Ereignis „msg“: hello, cap, done, vote, leave) und
 *   wiederholt sie, bis sie im Spielstand ankommen.
 *
 *   Wertung (Abstimmung): Solo prüft man ehrlich selbst (1/0). Duo: beide stimmen ab – beide „Passt“ = 1,
 *   uneinig = ½, beide „Passt nicht“ = 0, nur eine Stimme (anderer weg) = diese Stimme. Gleichstand: früherer letzter Fund gewinnt.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var UI = function () { return window.SpioniroUI || {}; };
  var toast = function (t, ms) { try { UI().toast && UI().toast(t, ms); } catch (_) {} };
  var sfx = function (n) { try { UI().sfx && UI().sfx(n); } catch (_) {} };
  var confetti = function (n) { try { UI().confetti && UI().confetti(n); } catch (_) {} };
  var Terms = window.GeoSearchTerms;
  var params = new URLSearchParams(location.search);

  // ── Speicher ───────────────────────────────────────────────────────────────
  var LS = {
    get: function (k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (_) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  };

  // ── Identität ──────────────────────────────────────────────────────────────
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'x' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  function acc() { try { var a = window.SpioniroAccount; return a && a.isLoggedIn && a.isLoggedIn() ? a : null; } catch (_) { return null; } }
  function myId() {
    var a = acc(), uid = a && a.getUserId && a.getUserId();
    if (uid) return 'u:' + String(uid).slice(0, 72);
    var g = LS.get('sp-geosearch-id', null); if (!g) { g = uuid(); LS.set('sp-geosearch-id', g); }
    return 'g:' + g;
  }
  function myName() { var a = acc(); try { if (a) return String(a.getDisplayName() || a.getUsername() || 'Spieler').slice(0, 24); } catch (_) {} return 'Spieler'; }
  function myAvatar() { try { var s = acc() && acc().getSnapshot(); return String((s && s.avatar) || '').slice(0, 80); } catch (_) { return ''; } }
  function avatarHtml(av, name) {
    var inner = UI().avatar && av ? UI().avatar(av, '') : '<span class="av-fallback">' + esc(String(name || '?').slice(0, 1).toUpperCase()) + '</span>';
    return '<span class="av" aria-hidden="true">' + inner + '</span>';
  }

  // ── Einstellungen ──────────────────────────────────────────────────────────
  var DEF = { count: 6, time: 600, level: 'mixed', source: 'pool', custom: '' };
  var soloCfg = Object.assign({}, DEF, LS.get('sp-geosearch-solo', {}));
  var duoCfg = Object.assign({}, DEF, LS.get('sp-geosearch-duo', {}));
  var LEVEL_DESC = { easy: 'Dinge, die fast überall stehen: Ampel, Bus, Kirche …', mixed: 'Dazu Sachen wie Gelbes Auto, Kuh oder Spielplatz.', hard: 'Mehr Glück nötig: Rollstuhlfahrer, Leuchtturm, Esel …' };
  function makeCustom(onInput) {
    var el = document.createElement('div'); el.className = 'gs-custom'; el.hidden = true;
    el.innerHTML = '<span class="set-label">Eigene Begriffe <small>eine Zeile oder Komma je Begriff</small></span><textarea maxlength="900" spellcheck="false" placeholder="z. B. Gelbes Auto, Rollstuhlfahrer, Kran"></textarea><small></small>';
    var ta = el.querySelector('textarea'), info = el.querySelector('small:last-child');
    ta.addEventListener('input', function () { onInput(ta.value); upd(); });
    function upd() { var n = Terms.parseCustom(ta.value).length; info.textContent = n ? n + ' eigene Begriffe' : 'Noch keine eigenen Begriffe'; }
    return { el: el, set: function (v, editable) { if (document.activeElement !== ta && ta.value !== v) ta.value = v || ''; ta.disabled = !editable; upd(); } };
  }
  function settingDefs(custom) {
    return [
      { key: 'count', label: 'Begriffe', kind: 'chips', options: [[4, '4'], [6, '6'], [8, '8'], [10, '10'], [12, '12']] },
      { key: 'time', label: 'Zeit', kind: 'chips', options: [[300, '5 min'], [600, '10 min'], [900, '15 min'], [1200, '20 min'], [0, '∞']], desc: function (c) { return Number(c.time) ? '' : 'Ohne Zeitlimit: Die Partie endet mit „Ich bin fertig“.'; } },
      { key: 'source', label: 'Begriffe aus', kind: 'chips', options: [['pool', 'Liste'], ['mix', 'Liste + eigene'], ['custom', 'Nur eigene']] },
      { key: 'level', label: 'Schwierigkeit', kind: 'chips', options: [['easy', 'Leicht'], ['mixed', 'Gemischt'], ['hard', 'Schwerer']], visible: function (c) { return c.source !== 'custom'; }, desc: function (c) { return LEVEL_DESC[c.level] || ''; } },
      { kind: 'slot', el: custom.el, visible: function (c) { return c.source !== 'pool'; } },
    ];
  }
  function pickTerms(cfg) { return Terms.pick(Number(cfg.count) || 6, { level: cfg.level, source: cfg.source, custom: cfg.custom, seed: (Math.random() * 4294967296) >>> 0 }); }
  function cfgSummary(c) { return (Number(c.count) || 6) + ' Begriffe · ' + (Number(c.time) ? Math.round(c.time / 60) + ' min' : 'ohne Zeit'); }

  // ── Bildschirme ────────────────────────────────────────────────────────────
  var screen = 'home';
  function showScreen(name) {
    screen = name;
    document.querySelectorAll('.mp-screen').forEach(function (s) { s.hidden = s.dataset.screen !== name; });
  }
  function openModal(id) { $(id).classList.add('is-open'); }
  function closeModal(id) { $(id).classList.remove('is-open'); }
  document.addEventListener('click', function (e) { var c = e.target.closest('[data-close]'); if (c) closeModal(c.getAttribute('data-close')); });

  // ── Anbieter (Google / Mock) ───────────────────────────────────────────────
  var P = null, mapCtl = null, panoCtl = null, coverageOn = true;
  async function provider() {
    if (P) return P;
    P = await window.GeoProvider.get();
    return P;
  }
  async function ensurePlayCtl() {
    await provider();
    if (mapCtl) return;
    mapCtl = P.map($('map'));
    panoCtl = P.panorama($('pano'));
    mapCtl.onClick(onMapClick);
    panoCtl.onStatus(function (s) { if (s !== 'OK' && view === 'pano') { toast('Diese Straßenansicht lädt nicht. Tippe woanders hin.'); setView('map'); } });
    if (mapCtl.setCoverage) mapCtl.setCoverage(coverageOn);
  }
  window.addEventListener('geo:googleerror', function (e) { var d = e.detail || {}; if (d.message) { toast(d.message, 8000); homeStatus(d.message, true); } });

  // ── Spielzustand (beide Modi) ──────────────────────────────────────────────
  // G = { mode: 'solo'|'duo', round, terms, startAt, endsAt, caps: { termId: cap }, finished }
  var G = null, view = 'map', busy = false, hadPano = false;
  var now = function () { return Date.now() + (G && G.mode === 'duo' ? Net.offset : 0); };
  var termLabel = function (id, terms) { var t = (terms || (G && G.terms) || []).filter(function (x) { return x.id === id; })[0]; return t ? t.label : '?'; };
  var myCount = function () { return G ? Object.keys(G.caps).length : 0; };

  function enterPlay() {
    document.body.classList.add('in-game');
    $('play').classList.remove('hidden');
    setView('map');
  }
  function exitPlay() {
    closeCapture();
    closeModal('playMenu');
    document.body.classList.remove('in-game');
    $('play').classList.add('hidden');
    loading(false);
  }
  async function beginGame(g) {
    G = g; view = 'map'; hadPano = false; busy = false;
    enterPlay();
    try { await ensurePlayCtl(); }
    catch (e) { exitPlay(); G = null; showMenu(); homeStatus(errText(e), true); if (g.mode === 'duo') Net.leave(); return; }
    mapCtl.clearResult && mapCtl.clearResult();
    mapCtl.setGuess(null); mapCtl.reset(); mapCtl.resize();
    if (mapCtl.setMarks) mapCtl.setMarks([]);
    $('hudOppWrap').classList.toggle('hidden', g.mode !== 'duo');
    renderTerms(); renderHud();
  }
  function setView(v) {
    view = v;
    $('play').dataset.view = v;
    $('btnBackPano').classList.toggle('hidden', !hadPano);
    if (v === 'map' && mapCtl) {
      mapCtl.resize();
      var cur = panoCtl && panoCtl.view && panoCtl.view();
      if (cur && cur.lat != null) mapCtl.setGuess({ lat: cur.lat, lng: cur.lng });
    }
    if (v === 'pano' && panoCtl) panoCtl.resize();
  }
  function loading(on, text) { $('loading').classList.toggle('hidden', !on); if (text) $('loadingText').textContent = text; }
  var errText = function (e) { return (e && (e.message || e.error_description)) || 'Etwas ist schiefgelaufen.'; };

  async function onMapClick(ll) {
    if (!G || G.finished || busy || capturing || now() < G.startAt) return;
    busy = true; mapCtl.setGuess(ll); loading(true, 'Suche Straßenansicht …');
    try {
      var hit = await P.findPanorama({ lat: ll.lat, lng: ll.lng, clat: ll.lat, clng: ll.lng });
      if (!G) return;
      if (!hit) { toast('Hier gibt es keine Straßenansicht. Zoome näher ran und tippe auf eine blaue Linie.'); sfx('error'); return; }
      openPano(hit);
    } catch (e) { toast(errText(e)); }
    finally { busy = false; loading(false); }
  }
  function openPano(hit, pov, zoom) {
    panoCtl.show({ pano: hit.pano, lat: hit.lat, lng: hit.lng, move: true, pov: pov, zoom: zoom });
    hadPano = true; setView('pano'); sfx('whoosh');
  }
  $('btnToMap').addEventListener('click', function () { setView('map'); });
  $('btnBackPano').addEventListener('click', function () { setView('pano'); });
  $('btnCoverage').addEventListener('click', function () {
    coverageOn = !coverageOn; this.setAttribute('aria-pressed', String(coverageOn));
    if (mapCtl && mapCtl.setCoverage) mapCtl.setCoverage(coverageOn);
  });
  $('btnTerms').addEventListener('click', function () {
    var t = $('terms'), closed = !t.classList.contains('is-closed');
    t.classList.toggle('is-closed', closed); this.setAttribute('aria-expanded', String(!closed));
  });
  if (window.innerWidth < 640) { $('terms').classList.add('is-closed'); $('btnTerms').setAttribute('aria-expanded', 'false'); }

  // ── Begriffe + HUD ─────────────────────────────────────────────────────────
  function oppFound() {
    var out = {};
    if (!G || G.mode !== 'duo' || !Net.st) return out;
    (Net.st.caps || []).forEach(function (c) { if (c.by !== myId()) out[c.term] = 1; });
    return out;
  }
  function renderTerms() {
    if (!G) return;
    var opp = oppFound();
    $('termsList').innerHTML = G.terms.map(function (t, i) {
      var found = !!G.caps[t.id];
      return '<li class="' + (found ? 'is-found' : '') + '"><span class="gs-tick">' + (found ? ic('check') : '<small>' + (i + 1) + '</small>') + '</span>' +
        '<span class="gs-lbl">' + esc(t.label) + '</span>' +
        (opp[t.id] ? '<span class="gs-dot gs-dot--opp" title="Dein Gegner hat das schon"></span>' : '') +
        (found ? '<button type="button" class="gs-goto" data-goto="' + esc(t.id) + '" aria-label="Fund ansehen" title="Fund ansehen">' + ic('eye') + '</button>' : '') + '</li>';
    }).join('');
    $('termsSub').textContent = myCount() + ' von ' + G.terms.length;
    if (mapCtl && mapCtl.setMarks) {
      mapCtl.setMarks(G.terms.map(function (t, i) { var c = G.caps[t.id]; return c && c.lat != null ? { lat: c.lat, lng: c.lng, label: String(i + 1), color: '#3ddc84', title: t.label } : null; }).filter(Boolean));
    }
  }
  $('termsList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-goto]'); if (!b || !G) return;
    var c = G.caps[b.getAttribute('data-goto')]; if (!c) return;
    openPano({ pano: c.pano, lat: c.lat, lng: c.lng }, { heading: c.h, pitch: c.p }, c.z);
  });
  function fmtTime(ms) { var s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function renderHud() {
    if (!G) return;
    var t = now();
    if (t < G.startAt) { loading(true, 'Gleich geht’s los … ' + Math.ceil((G.startAt - t) / 1000)); $('hudTime').textContent = G.endsAt ? fmtTime(G.endsAt - G.startAt) : '∞'; }
    else {
      if (!$('loading').classList.contains('hidden') && /Gleich/.test($('loadingText').textContent)) { loading(false); sfx('reveal'); }
      $('hudTime').textContent = G.endsAt ? fmtTime(G.endsAt - t) : '∞';
    }
    $('hudTime').parentNode.classList.toggle('is-low', !!G.endsAt && G.endsAt - t < 60000 && !G.finished);
    $('hudFound').textContent = myCount() + '/' + G.terms.length;
    if (G.mode === 'duo') $('hudOpp').textContent = Object.keys(oppFound()).length;
    $('mapHintText').textContent = G.finished ? 'Fertig – warte auf deinen Gegner …' : 'Tippe auf eine blaue Linie, um dort in die Straßenansicht zu gehen.';
  }
  setInterval(function () {
    if (!G || $('play').classList.contains('hidden')) return;
    renderHud();
    if (G.endsAt && !G.finished && now() >= G.endsAt) { toast('Die Zeit ist um!'); sfx('lose'); finish(true); }
  }, 250);

  // ── Capture: einkreisen → Begriff → Fertig ─────────────────────────────────
  var capturing = false, drawing = false, stroke = [], capTerm = null, capView = null;
  var canvas = $('draw'), ctx = canvas.getContext('2d');
  function sizeCanvas() {
    var r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * d)); canvas.height = Math.max(1, Math.round(r.height * d));
    ctx.setTransform(d, 0, 0, d, 0, 0); redraw();
  }
  function redraw() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    if (stroke.length < 2) return;
    ctx.beginPath();
    stroke.forEach(function (p, i) { if (i) ctx.lineTo(p[0] * w, p[1] * h); else ctx.moveTo(p[0] * w, p[1] * h); });
    if (!drawing) { ctx.closePath(); ctx.fillStyle = 'rgba(255,210,63,.18)'; ctx.fill(); }
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = '#150f2b'; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5; ctx.stroke();
  }
  function startCapture() {
    if (!G || G.finished || view !== 'pano' || capturing) return;
    capView = panoCtl.view && panoCtl.view();
    if (!capView) { toast('Die Straßenansicht ist noch nicht bereit.'); return; }
    var r = $('pano').getBoundingClientRect(); capView.ar = Math.round(r.width / Math.max(1, r.height) * 1000) / 1000;
    try { document.activeElement && document.activeElement.blur(); } catch (_) {}
    capturing = true; stroke = []; capTerm = null;
    $('play').classList.add('is-capturing');
    canvas.classList.remove('hidden'); $('cap').classList.remove('hidden');
    $('capTitle').textContent = 'Kreise ein, was du gefunden hast';
    sizeCanvas(); renderCapTerms(); updateCapDone(); sfx('pop');
  }
  function closeCapture() {
    capturing = false; drawing = false; stroke = [];
    $('play').classList.remove('is-capturing');
    canvas.classList.add('hidden'); $('cap').classList.add('hidden');
  }
  function renderCapTerms() {
    if (!G) return;
    $('capTerms').innerHTML = G.terms.map(function (t) {
      return '<button type="button" class="chip' + (capTerm === t.id ? ' is-on' : '') + (G.caps[t.id] ? ' is-found' : '') + '" data-term="' + esc(t.id) + '">' + esc(t.label) + '</button>';
    }).join('');
  }
  function updateCapDone() {
    var ok = stroke.length > 2 && !drawing;
    $('capDone').disabled = !(ok && capTerm);
    $('cap').querySelector('.gs-cap-sheet').classList.toggle('is-waiting', !ok);
    $('capTitle').textContent = !ok ? 'Kreise ein, was du gefunden hast' : capTerm ? 'Alles klar? Dann „Fertig“' : 'Was ist das? Wähle den Begriff';
  }
  $('capTerms').addEventListener('click', function (e) {
    var b = e.target.closest('[data-term]'); if (!b) return;
    capTerm = b.getAttribute('data-term'); renderCapTerms(); updateCapDone(); sfx('click');
  });
  var pt = function (e) { var r = canvas.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
  canvas.addEventListener('pointerdown', function (e) {
    if (!capturing) return;
    e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    drawing = true; stroke = [pt(e)]; redraw(); updateCapDone();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drawing) return;
    var p = pt(e), l = stroke[stroke.length - 1], w = canvas.clientWidth, h = canvas.clientHeight;
    if (Math.hypot((p[0] - l[0]) * w, (p[1] - l[1]) * h) >= 3) { stroke.push(p); redraw(); }
  });
  function endStroke() {
    if (!drawing) return;
    drawing = false;
    var w = canvas.clientWidth, h = canvas.clientHeight, xs = stroke.map(function (p) { return p[0] * w; }), ys = stroke.map(function (p) { return p[1] * h; });
    if (stroke.length < 4 || Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys)) < 16) {
      stroke = []; toast('Zieh einen Kreis um das Gesuchte.');
    }
    redraw(); updateCapDone();
  }
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  window.addEventListener('resize', function () { if (capturing) sizeCanvas(); });
  function resample(pts, max) {
    if (pts.length <= max) return pts.slice();
    var out = [], step = (pts.length - 1) / (max - 1);
    for (var i = 0; i < max; i++) out.push(pts[Math.round(i * step)]);
    return out;
  }
  function submitCapture() {
    if (!capturing || !capTerm || stroke.length < 3 || !G) return;
    var r4 = function (v) { return Math.round(v * 10000) / 10000; };
    var cap = {
      id: myId().slice(-12) + '-' + Date.now().toString(36), by: myId(), term: capTerm,
      pano: capView.pano, lat: capView.lat, lng: capView.lng, h: Math.round(capView.heading * 100) / 100, p: Math.round(capView.pitch * 100) / 100,
      z: Math.round((capView.zoom || 1) * 100) / 100, ar: capView.ar, poly: resample(stroke, 40).map(function (p) { return [r4(p[0]), r4(p[1])]; }),
      t: Math.max(0, Math.round(now() - G.startAt)),
    };
    var label = termLabel(capTerm);
    G.caps[capTerm] = cap;
    if (G.mode === 'duo') Net.intent({ t: 'cap', cap: cap });
    closeCapture(); renderTerms(); renderHud();
    toast('„' + label + '“ abgeschickt.'); sfx('special'); confetti(30);
    if (myCount() >= G.terms.length && !G.finished) { toast('Alles gefunden!'); finish(false); }
  }
  $('btnCapture').addEventListener('click', startCapture);
  $('capCancel').addEventListener('click', function () { closeCapture(); });
  $('capRedo').addEventListener('click', function () { stroke = []; drawing = false; redraw(); updateCapDone(); });
  $('capDone').addEventListener('click', submitCapture);
  document.addEventListener('keydown', function (e) {
    if (!G || $('play').classList.contains('hidden') || /INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '')) return;
    if (e.key === 'Escape' && capturing) closeCapture();
    else if ((e.key === 'c' || e.key === 'C') && !capturing && view === 'pano') startCapture();
    else if ((e.key === 'm' || e.key === 'M') && !capturing) setView(view === 'map' ? (hadPano ? 'pano' : 'map') : 'map');
  });

  // ── Ende einer Partie ──────────────────────────────────────────────────────
  // timeUp: Zeit abgelaufen – ein fertig eingekreister Fund mit gewähltem Begriff wird noch abgeschickt
  function finish(timeUp) {
    if (!G || G.finished) return;
    if (capturing && timeUp && capTerm && stroke.length > 2 && !drawing) submitCapture();
    if (!G || G.finished) return;
    G.finished = true; closeCapture(); closeModal('playMenu'); renderHud();
    if (G.mode === 'solo') { exitPlay(); startSoloReview(); }
    else { Net.intent({ t: 'done' }); setView('map'); toast('Fertig! Warte auf deinen Gegner …', 4000); }
  }
  $('btnPlayMenu').addEventListener('click', function () {
    if (!G) return;
    $('playMenuInfo').textContent = G.mode === 'duo' ? 'Duo · Raum ' + (Net.code || '') + '. „Ich bin fertig“ beendet deine Suche, die Abstimmung beginnt, wenn beide fertig sind oder die Zeit um ist.' : 'Solo · ' + myCount() + ' von ' + G.terms.length + ' gefunden.';
    $('pmFinish').classList.toggle('hidden', !!G.finished);
    openModal('playMenu');
  });
  $('pmResume').addEventListener('click', function () { closeModal('playMenu'); });
  $('pmFinish').addEventListener('click', function () { closeModal('playMenu'); finish(false); });
  $('pmQuit').addEventListener('click', function () {
    closeModal('playMenu');
    var duo = G && G.mode === 'duo';
    exitPlay(); G = null;
    if (duo) Net.leave();
    showMenu();
  });

  // ── Fund-Ansicht (Panorama gesperrt + Kreis) ───────────────────────────────
  var shotCtl = {}, shotCur = {};
  async function showShot(wrapId, shotId, cap) {
    shotCur[shotId] = cap;
    var shot = $(shotId);
    if (!shot.firstChild) shot.innerHTML = '<div class="gs-shot-pano"></div><svg class="gs-ring" aria-hidden="true"><path/></svg>';
    layoutShot(wrapId, shotId);
    try { await provider(); } catch (e) { toast(errText(e)); return; }
    if (shotCur[shotId] !== cap) return;
    if (!shotCtl[shotId]) shotCtl[shotId] = P.panorama(shot.querySelector('.gs-shot-pano'));
    shotCtl[shotId].show({ pano: cap.pano, lat: cap.lat, lng: cap.lng, move: false, lock: true, pov: { heading: cap.h, pitch: cap.p }, zoom: cap.z });
    shotCtl[shotId].resize && shotCtl[shotId].resize();
  }
  function layoutShot(wrapId, shotId) {
    var cap = shotCur[shotId], wrap = $(wrapId), shot = $(shotId); if (!cap || !wrap) return;
    var W = wrap.clientWidth, H = wrap.clientHeight, ar = Number(cap.ar) || 1.6;
    var w = Math.max(80, Math.min(W, H * ar)), h = w / ar;
    shot.style.width = Math.round(w) + 'px'; shot.style.height = Math.round(h) + 'px';
    var svg = shot.querySelector('svg'); if (!svg) return;
    svg.setAttribute('viewBox', '0 0 ' + Math.round(w) + ' ' + Math.round(h));
    svg.querySelector('path').setAttribute('d', (cap.poly || []).map(function (p, i) { return (i ? 'L' : 'M') + (p[0] * w).toFixed(1) + ' ' + (p[1] * h).toFixed(1); }).join(' ') + ' Z');
    if (shotCtl[shotId] && shotCtl[shotId].resize) shotCtl[shotId].resize();
  }
  if (window.ResizeObserver) {
    [['voteShotWrap', 'voteShot'], ['albumShotWrap', 'albumShot']].forEach(function (p) { new ResizeObserver(function () { layoutShot(p[0], p[1]); }).observe($(p[0])); });
  }

  // ── Solo: Selbstkontrolle + Ergebnis ───────────────────────────────────────
  var R = null;   // { caps, i, verdict: { capId: 1|0 } }
  function startSoloReview() {
    var caps = G.terms.map(function (t) { return G.caps[t.id]; }).filter(Boolean);
    R = { caps: caps, i: 0, verdict: {} };
    if (!caps.length) { endSolo(); return; }
    showScreen('vote'); renderSoloVote();
  }
  function renderSoloVote() {
    var cap = R.caps[R.i];
    $('voteTitle').textContent = 'Selbstkontrolle';
    $('voteCount').textContent = (R.i + 1) + ' / ' + R.caps.length;
    $('voteTerm').textContent = termLabel(cap.term);
    $('voteBy').innerHTML = 'Dein Fund';
    $('voteQ').textContent = 'Ehrlich: Passt der eingekreiste Fund zum Begriff?';
    $('voteActions').classList.remove('is-voted');
    $('voteActions').querySelectorAll('.c-btn').forEach(function (b) { b.classList.remove('is-picked'); b.disabled = false; });
    $('voteStatus').innerHTML = '';
    showShot('voteShotWrap', 'voteShot', cap);
  }
  function soloVote(ok) {
    var cap = R.caps[R.i]; R.verdict[cap.id] = ok ? 1 : 0; sfx(ok ? 'pop' : 'click');
    $('voteActions').querySelectorAll('.c-btn').forEach(function (b) { b.disabled = true; });
    setTimeout(function () { if (!R) return; R.i++; if (R.i >= R.caps.length) endSolo(); else renderSoloVote(); }, 250);
  }
  function endSolo() {
    var score = 0, last = 0, rows = '', keep = [];
    G.terms.forEach(function (t) {
      var c = G.caps[t.id], v = c ? (R && R.verdict[c.id] != null ? R.verdict[c.id] : 1) : null;
      if (v) { score += v; last = Math.max(last, c.t); keep.push(Object.assign({ label: t.label }, c)); }
      rows += '<tr><td>' + esc(t.label) + '</td><td class="gs-c">' + mark(v) + '</td><td class="gs-c">' + (c ? fmtTime(c.t) : '–') + '</td></tr>';
    });
    albumAdd(keep, 'solo');
    $('endTitle').textContent = score === G.terms.length ? 'Alles gefunden!' : 'Ergebnis';
    $('endScore').innerHTML = '<div class="gs-end-card is-win">' + avatarHtml(myAvatar(), myName()) + '<b>' + score + ' / ' + G.terms.length + '</b><small>' + (score ? 'Letzter Fund nach ' + fmtTime(last) : 'Kein Fund') + '</small></div>';
    $('endTable').innerHTML = '<thead><tr><th scope="col">Begriff</th><th scope="col" class="gs-c">Gültig</th><th scope="col" class="gs-c">Zeit</th></tr></thead><tbody>' + rows + '</tbody>';
    $('endAgain').classList.remove('hidden'); $('endAgain').innerHTML = ic('refresh') + ' Nochmal';
    $('endNote').textContent = '';
    showScreen('end');
    if (score === G.terms.length && score) { confetti(120); sfx('win'); } else sfx('reveal');
    R = null; G.reviewed = true;
  }
  function mark(v) { return v == null ? '<span class="gs-mark mn">–</span>' : v === 1 ? '<span class="gs-mark m1">✓</span>' : v === 0 ? '<span class="gs-mark m0">✗</span>' : '<span class="gs-mark mh">½</span>'; }
  function fmtScore(n) { var i = Math.floor(n); return n - i ? (i ? i : '') + '½' : String(i); }

  $('voteYes').addEventListener('click', function () { if (R) soloVote(true); else if (Net.st) Net.vote(true); });
  $('voteNo').addEventListener('click', function () { if (R) soloVote(false); else if (Net.st) Net.vote(false); });

  function startSolo() {
    var terms = pickTerms(soloCfg);
    if (!terms.length) { soloUi.status('Trag zuerst eigene Begriffe ein.', true); return; }
    var t = Date.now();
    beginGame({ mode: 'solo', round: 1, terms: terms, startAt: t, endsAt: Number(soloCfg.time) ? t + soloCfg.time * 1000 : 0, caps: {}, finished: false });
  }
  $('endAgain').addEventListener('click', function () {
    if (G && G.mode === 'solo') { startSolo(); return; }
    if (Net.isHost) Net.toLobby();
  });
  $('endMenu').addEventListener('click', function () { var duo = G && G.mode === 'duo'; G = null; if (duo || Net.code) Net.leave(); showMenu(); });

  // ── Album (Meine Funde, lokal) ─────────────────────────────────────────────
  var ALBUM = 'sp-geosearch-album';
  function albumAdd(caps, mode) {
    if (!caps.length) return;
    var list = LS.get(ALBUM, []), at = Date.now();
    caps.forEach(function (c) { list.unshift({ label: c.label, pano: c.pano, lat: c.lat, lng: c.lng, h: c.h, p: c.p, z: c.z, ar: c.ar, poly: c.poly, at: at, mode: mode }); });
    LS.set(ALBUM, list.slice(0, 60));
  }
  var albumIdx = -1;
  function openAlbum() {
    showScreen('album'); $('albumView').classList.add('hidden'); albumIdx = -1;
    var list = LS.get(ALBUM, []);
    $('albumList').innerHTML = list.length ? list.map(function (c, i) {
      var d = new Date(c.at);
      return '<li><button type="button" data-album="' + i + '"><b>' + esc(c.label) + '</b><small>' + d.toLocaleDateString('de-DE') + ' · ' + (c.mode === 'duo' ? 'Duo' : 'Solo') + '</small></button></li>';
    }).join('') : '<li class="gs-album-empty">Noch keine Funde. Spiel eine Runde!</li>';
  }
  $('albumList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-album]'); if (!b) return;
    var list = LS.get(ALBUM, []), c = list[Number(b.getAttribute('data-album'))]; if (!c) return;
    albumIdx = Number(b.getAttribute('data-album'));
    $('albumTerm').textContent = c.label; $('albumWhen').textContent = new Date(c.at).toLocaleString('de-DE');
    $('albumView').classList.remove('hidden'); $('albumList').classList.add('hidden');
    showShot('albumShotWrap', 'albumShot', c);
  });
  $('albumClose').addEventListener('click', function () { $('albumView').classList.add('hidden'); $('albumList').classList.remove('hidden'); });
  $('albumDelete').addEventListener('click', function () {
    if (albumIdx < 0) return;
    var list = LS.get(ALBUM, []); list.splice(albumIdx, 1); LS.set(ALBUM, list);
    $('albumList').classList.remove('hidden'); openAlbum();
  });
  $('albumBack').addEventListener('click', function () { $('albumList').classList.remove('hidden'); showMenu(); });

  // ── Duo: Realtime-Raum (Host-autoritativ) ──────────────────────────────────
  var Net = (function () {
    var sb = null, ch = null, presentIds = {}, hostGoneTimer = 0, loop = 0, resendLoop = 0, advanceFor = -1, joinTimer = 0;
    var N = { code: '', isHost: false, st: null, offset: 0, pending: { caps: {}, done: false, vote: null } };

    function client() {
      if (sb) return sb;
      var E = window.ENV || {}, url = E.SUPABASE_URL || window.SUPABASE_URL, key = E.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
      if (!window.supabase || !window.supabase.createClient || !url || !key) throw new Error('Online-Modus ist nicht konfiguriert.');
      sb = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-geosearch-auth' }, realtime: { params: { eventsPerSecond: 20 } } });
      return sb;
    }
    function open(code) {
      return new Promise(function (resolve, reject) {
        var c = client(), done = false;
        var chan = ch = c.channel('geosearch:' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: myId() } } });
        chan.on('broadcast', { event: 'state' }, function (m) { if (ch === chan) onState(m.payload); });
        chan.on('broadcast', { event: 'msg' }, function (m) { if (ch === chan) onMsg(m.payload); });
        chan.on('presence', { event: 'sync' }, function () {
          if (ch !== chan) return;   // Kanal schon verlassen
          presentIds = {}; Object.keys(chan.presenceState() || {}).forEach(function (k) { presentIds[k] = 1; }); onPresence();
        });
        chan.subscribe(function (status) {
          // Presence bei JEDER (Wieder-)Anmeldung melden: nach einem automatischen Rejoin ist die alte Meldung beim Server weg.
          if (status === 'SUBSCRIBED') { chan.track({ n: myName(), at: Date.now() }).catch(function () {}); if (!done) { done = true; resolve(); } }
          else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !done) { done = true; reject(new Error('Verbindung zum Raum fehlgeschlagen.')); }
        });
        setTimeout(function () { if (!done) { done = true; reject(new Error('Verbindung zum Raum fehlgeschlagen (Zeitüberschreitung).')); } }, 10000);
      });
    }
    function send(event, payload) { if (ch) try { ch.send({ type: 'broadcast', event: event, payload: payload }); } catch (_) {} }
    function present(id) { return id === myId() || !!presentIds[id]; }
    function me() { return myId(); }
    function profile() { return { id: me(), name: myName(), av: myAvatar() }; }

    // ── Host ──
    async function create() {
      for (var attempt = 0; attempt < 4; attempt++) {
        var code = String(10000 + Math.floor(Math.random() * 90000));
        await open(code);
        await new Promise(function (r) { setTimeout(r, 700); });
        if (Object.keys(presentIds).some(function (k) { return k !== me(); })) { await close(); continue; }   // Code belegt
        N.code = code; N.isHost = true;
        N.st = { v: 1, code: code, host: me(), phase: 'lobby', round: 0, players: [profile()], kicked: [], cfg: Object.assign({}, duoCfg), terms: [], startAt: 0, endsAt: 0, done: {}, caps: [], votes: {}, vi: 0 };
        bump();
        clearInterval(loop); loop = setInterval(hostTick, 500);
        return;
      }
      throw new Error('Kein freier Raumcode gefunden. Versuch es nochmal.');
    }
    var lastBeat = 0;
    function bump() { N.st.v++; N.st.now = Date.now(); lastBeat = Date.now(); send('state', N.st); apply(); }
    function hostTick() {
      if (!N.isHost || !N.st) return;
      var s = N.st, t = Date.now();
      if (s.phase === 'play') {
        var all = s.players.every(function (p) { return s.done[p.id] || !present(p.id); });
        if (all || (s.endsAt && t >= s.endsAt + 2500)) toVote();
      }
      if (s.phase === 'vote') maybeAdvance();
      if (t - lastBeat > 2500) bump();   // Herzschlag: späte/neu verbundene Gäste holen den Stand
    }
    function hostHandle(m) {
      var s = N.st; if (!s || !m || !m.from) return;
      var inRoom = s.players.some(function (p) { return p.id === m.from; });
      if (m.t === 'hello') {
        if (s.kicked.indexOf(m.from) >= 0) { send('msg', { t: 'reject', to: m.from, reason: 'Du wurdest aus dem Raum entfernt.' }); return; }
        if (inRoom) { s.players.forEach(function (p) { if (p.id === m.from) { p.name = String(m.name || p.name).slice(0, 24); p.av = String(m.av || '').slice(0, 80); } }); bump(); return; }
        if (s.players.length >= 2) { send('msg', { t: 'reject', to: m.from, reason: 'Der Raum ist voll (Duo = 2 Spieler).' }); return; }
        if (s.phase !== 'lobby') { send('msg', { t: 'reject', to: m.from, reason: 'Die Partie läuft schon.' }); return; }
        s.players.push({ id: m.from, name: String(m.name || 'Spieler').slice(0, 24), av: String(m.av || '').slice(0, 80) }); sfx('pop'); bump(); return;
      }
      if (!inRoom) return;
      if (m.t === 'cap' && s.phase === 'play' && m.cap && m.cap.by === m.from && s.terms.some(function (t) { return t.id === m.cap.term; })) {
        if (s.caps.some(function (c) { return c.id === m.cap.id; })) { bump(); return; }
        s.caps = s.caps.filter(function (c) { return !(c.by === m.from && c.term === m.cap.term); });
        s.caps.push(clean(m.cap)); bump(); return;
      }
      if (m.t === 'done' && s.phase === 'play') { s.done[m.from] = true; bump(); return; }
      if (m.t === 'vote' && s.phase === 'vote') {
        var cap = s.caps[s.vi]; if (!cap || cap.id !== m.cap) { bump(); return; }
        s.votes[cap.id] = s.votes[cap.id] || {}; s.votes[cap.id][m.from] = m.ok ? 1 : 0; bump(); return;
      }
      if (m.t === 'leave') {
        if (s.phase === 'lobby' || s.phase === 'end') s.players = s.players.filter(function (p) { return p.id !== m.from; });
        else s.done[m.from] = true;
        bump(); toast('Dein Gegner hat den Raum verlassen.');
      }
    }
    function clean(c) {
      var n = function (v, d) { v = Number(v); return isFinite(v) ? v : d; };
      return { id: String(c.id).slice(0, 40), by: String(c.by).slice(0, 80), term: String(c.term).slice(0, 12), pano: String(c.pano).slice(0, 120), lat: n(c.lat, null), lng: n(c.lng, null),
        h: n(c.h, 0), p: n(c.p, 0), z: n(c.z, 1), ar: Math.max(0.3, Math.min(4, n(c.ar, 1.6))), t: Math.max(0, n(c.t, 0)),
        poly: (Array.isArray(c.poly) ? c.poly : []).slice(0, 48).map(function (p) { return [Math.max(0, Math.min(1, n(p && p[0], 0))), Math.max(0, Math.min(1, n(p && p[1], 0)))]; }) };
    }
    function toVote() {
      var s = N.st, order = {}; s.terms.forEach(function (t, i) { order[t.id] = i; });
      s.caps.sort(function (a, b) { return (order[a.term] - order[b.term]) || (a.by === s.host ? -1 : 1); });
      s.phase = s.caps.length ? 'vote' : 'end'; s.vi = 0; s.votes = {}; advanceFor = -1; bump();
    }
    function maybeAdvance() {
      var s = N.st, cap = s.caps[s.vi]; if (!cap) { s.phase = 'end'; bump(); return; }
      var v = s.votes[cap.id] || {};
      var all = s.players.every(function (p) { return v[p.id] != null || !present(p.id); });
      if (!all || advanceFor === s.vi) return;
      advanceFor = s.vi; var vi = s.vi;
      setTimeout(function () {
        if (!N.st || N.st.phase !== 'vote' || N.st.vi !== vi) return;
        N.st.vi++; if (N.st.vi >= N.st.caps.length) N.st.phase = 'end'; bump();
      }, 2600);
    }
    function start() {
      var s = N.st; if (!N.isHost || !s || s.phase !== 'lobby') return;
      if (s.players.length < 2) { lobbyUi.status('Warte auf einen zweiten Spieler.', true); return; }
      var terms = pickTerms(s.cfg);
      if (!terms.length) { lobbyUi.status('Trag zuerst eigene Begriffe ein.', true); return; }
      s.round++; s.terms = terms; s.caps = []; s.votes = {}; s.done = {}; s.vi = 0;
      s.startAt = Date.now() + 3500; s.endsAt = Number(s.cfg.time) ? s.startAt + s.cfg.time * 1000 : 0;
      s.phase = 'play'; bump();
    }
    function toLobby() { if (!N.isHost || !N.st) return; N.st.phase = 'lobby'; N.st.caps = []; N.st.votes = {}; N.st.done = {}; bump(); }
    function setCfg(k, v) { if (!N.isHost || !N.st) return; N.st.cfg[k] = v; duoCfg = Object.assign({}, N.st.cfg); LS.set('sp-geosearch-duo', duoCfg); bump(); }
    function kick(id) { if (!N.isHost || !N.st || id === me()) return; N.st.players = N.st.players.filter(function (p) { return p.id !== id; }); N.st.kicked.push(id); bump(); }

    // ── Gast ──
    async function join(code) {
      await open(code);
      N.code = code; N.isHost = false;
      return new Promise(function (resolve, reject) {
        var tries = 0;
        var hello = function () { send('msg', Object.assign({ t: 'hello', from: me() }, { name: myName(), av: myAvatar() })); };
        hello();
        clearInterval(joinTimer);
        joinTimer = setInterval(function () {
          if (N.st && N.st.players.some(function (p) { return p.id === me(); })) { clearInterval(joinTimer); resolve(); return; }
          if (N.rejected) { clearInterval(joinTimer); reject(new Error(N.rejected)); return; }
          if (++tries > 8) { clearInterval(joinTimer); reject(new Error(N.st ? 'Beitritt fehlgeschlagen.' : 'Raum nicht gefunden.')); return; }
          hello();
        }, 900);
        clearInterval(resendLoop); resendLoop = setInterval(resend, 2000);
      });
    }
    function intent(m) {
      if (N.isHost) { hostHandle(Object.assign({ from: me() }, m)); return; }
      if (m.t === 'cap') N.pending.caps[m.cap.id] = m.cap;
      if (m.t === 'done') N.pending.done = true;
      if (m.t === 'vote') N.pending.vote = m;
      send('msg', Object.assign({ from: me() }, m));
    }
    function resend() {
      if (N.isHost || !N.st) return;
      Object.keys(N.pending.caps).forEach(function (id) { send('msg', { t: 'cap', from: me(), cap: N.pending.caps[id] }); });
      if (N.pending.done) send('msg', { t: 'done', from: me() });
      if (N.pending.vote) send('msg', Object.assign({ from: me() }, N.pending.vote));
    }
    function onMsg(m) {
      if (!m) return;
      if (m.t === 'reject') { if (m.to === me()) N.rejected = m.reason || 'Beitritt abgelehnt.'; return; }
      if (N.isHost) hostHandle(m);
    }
    function onState(s) {
      if (N.isHost || !s || !s.code || s.code !== N.code) return;
      if (s.closed) { gone('Der Host hat den Raum geschlossen.'); return; }
      if (N.st && N.st.host === s.host && s.v < N.st.v) return;
      N.offset = (s.now || Date.now()) - Date.now();
      var wasIn = N.st && N.st.players.some(function (p) { return p.id === me(); });
      N.st = s;
      // Bestätigte Absichten nicht mehr wiederholen
      (s.caps || []).forEach(function (c) { delete N.pending.caps[c.id]; });
      if (s.phase !== 'play') { N.pending.caps = {}; N.pending.done = false; }
      if (s.done && s.done[me()]) N.pending.done = false;
      if (N.pending.vote) { var vv = (s.votes || {})[N.pending.vote.cap]; if ((vv && vv[me()] != null) || s.phase !== 'vote') N.pending.vote = null; }
      var isIn = s.players.some(function (p) { return p.id === me(); });
      if (wasIn && !isIn) { gone((s.kicked || []).indexOf(me()) >= 0 ? 'Du wurdest aus dem Raum entfernt.' : 'Du bist nicht mehr im Raum.'); return; }
      if (isIn) apply();
    }
    function onPresence() {
      if (!N.st) return;
      if (!N.isHost) {
        clearTimeout(hostGoneTimer);
        if (!presentIds[N.st.host]) hostGoneTimer = setTimeout(function () { if (N.st && !presentIds[N.st.host]) gone('Der Host hat den Raum verlassen.'); }, 9000);
      } else if (N.st.phase === 'lobby') apply();
    }
    function gone(msg) { var had = !!N.code; leave(true); if (had) { exitPlay(); G = null; showMenu(); homeStatus(msg, true); toast(msg, 5000); } }
    async function close() {
      clearInterval(loop); clearInterval(resendLoop); clearInterval(joinTimer); clearTimeout(hostGoneTimer);
      if (ch) { var c = ch; ch = null; try { await c.untrack(); } catch (_) {} try { await client().removeChannel(c); } catch (_) {} }
      presentIds = {};
    }
    function leave(silent) {
      if (N.code && !silent) { if (N.isHost) send('state', { code: N.code, closed: true }); else send('msg', { t: 'leave', from: me() }); }
      close();
      N.code = ''; N.isHost = false; N.st = null; N.rejected = null; N.offset = 0; N.pending = { caps: {}, done: false, vote: null }; albumSaved = 0; shownRound = 0;
    }
    function vote(ok) {
      var s = N.st; if (!s || s.phase !== 'vote') return;
      var cap = s.caps[s.vi]; if (!cap) return;
      var v = s.votes[cap.id] || {};
      if (s.players.every(function (p) { return v[p.id] != null || !present(p.id); })) return;   // schon aufgelöst
      sfx('click'); intent({ t: 'vote', cap: cap.id, ok: !!ok });
      if (!N.isHost) { s.votes[cap.id] = Object.assign({}, v); s.votes[cap.id][me()] = ok ? 1 : 0; renderDuoVote(); }
    }
    Object.assign(N, { create: create, join: join, start: start, toLobby: toLobby, setCfg: setCfg, kick: kick, intent: intent, leave: function () { leave(false); }, vote: vote, present: present });
    return N;
  })();

  // ── Duo: Darstellung je Phase ──────────────────────────────────────────────
  var shownRound = 0, albumSaved = 0, lastPhase = '';
  var duoCustom = makeCustom(function (v) {
    if (!Net.isHost || !Net.st) return;
    clearTimeout(duoCustom.t); duoCustom.t = setTimeout(function () { Net.setCfg('custom', v.slice(0, 900)); }, 350);
  });
  var lobbyUi = window.SpioniroMpLobby.create({
    root: $('lobby'), title: 'Duo-Lobby', gameId: 'geosearch', gameName: 'Geo-Suche', maxPlayers: 2,
    joinUrl: function (c) { return '/games/geo/search/?join=' + encodeURIComponent(c) + (params.get('mock') ? '&mock=1' : ''); },
    settings: settingDefs(duoCustom),
    onChange: function (k, v) { sfx('click'); Net.setCfg(k, v); },
    onStart: function () { sfx('click'); Net.start(); },
    onKick: function (id) { Net.kick(id); },
  });
  function renderLobby() {
    var s = Net.st; if (!s) return;
    var host = Net.isHost;
    duoCustom.set(s.cfg.custom || '', host);
    lobbyUi.render({
      code: s.code, cfg: s.cfg, isHost: host, summary: cfgSummary(s.cfg),
      players: s.players.map(function (p) { return { id: p.id, name: p.name, avatar: p.av, host: p.id === s.host, me: p.id === myId(), off: !Net.present(p.id) }; }),
      startText: 'Suche starten', startDisabled: s.players.length < 2,
      hint: host ? (s.players.length < 2 ? 'Teile den Code mit deinem Gegner.' : 'Alles bereit – starte die Suche.') : 'Warte, bis der Host startet.',
      modeHint: 'Beide bekommen dieselben Begriffe. Am Ende stimmt ihr gemeinsam über jeden Fund ab.',
    });
  }
  function apply() {
    var s = Net.st; if (!s) return;
    var me = myId();
    if (s.phase === 'lobby') {
      if (!$('play').classList.contains('hidden')) exitPlay();
      if (G && G.mode === 'duo') G = null;
      if (screen !== 'lobby') showScreen('lobby');
      renderLobby();
    } else if (s.phase === 'play') {
      if (!G || G.mode !== 'duo' || G.round !== s.round) {
        if (shownRound === s.round) return;
        shownRound = s.round; albumSaved = 0;
        var mine = {}; (s.caps || []).forEach(function (c) { if (c.by === me) mine[c.term] = c; });
        beginGame({ mode: 'duo', round: s.round, terms: s.terms, startAt: s.startAt, endsAt: s.endsAt, caps: mine, finished: !!(s.done && s.done[me]) });
      } else { renderTerms(); renderHud(); }
    } else if (s.phase === 'vote') {
      if (!$('play').classList.contains('hidden')) { exitPlay(); sfx('reveal'); }
      if (G) G.finished = true;
      if (screen !== 'vote') showScreen('vote');
      renderDuoVote();
    } else if (s.phase === 'end') {
      if (!$('play').classList.contains('hidden')) exitPlay();
      if (screen !== 'end' || lastPhase !== 'end') renderDuoEnd();
      else updateDuoEndButtons();
    }
    lastPhase = s.phase;
  }
  function capValue(s, cap) {
    var v = s.votes[cap.id] || {}, vals = Object.keys(v).map(function (k) { return v[k]; });
    if (!vals.length) return 1;
    if (vals.every(function (x) { return x === 1; })) return 1;
    if (vals.every(function (x) { return x === 0; })) return 0;
    return 0.5;
  }
  function playerOf(s, id) { return s.players.filter(function (p) { return p.id === id; })[0] || { id: id, name: 'Spieler', av: '' }; }
  var lastVoteKey = '';
  function renderDuoVote() {
    var s = Net.st, cap = s.caps[s.vi]; if (!cap) return;
    var me = myId(), owner = playerOf(s, cap.by), v = s.votes[cap.id] || {};
    var all = s.players.every(function (p) { return v[p.id] != null || !Net.present(p.id); });
    $('voteTitle').textContent = 'Abstimmung';
    $('voteCount').textContent = (s.vi + 1) + ' / ' + s.caps.length;
    $('voteTerm').textContent = termLabel(cap.term, s.terms);
    $('voteBy').innerHTML = avatarHtml(owner.av, owner.name) + (cap.by === me ? 'Dein Fund' : 'Fund von ' + esc(owner.name)) + ' · nach ' + fmtTime(cap.t);
    $('voteQ').textContent = all ? 'Ergebnis' : 'Passt der eingekreiste Fund zum Begriff?';
    var mine = v[me];
    $('voteActions').classList.toggle('is-voted', mine != null);
    $('voteYes').classList.toggle('is-picked', mine === 1); $('voteNo').classList.toggle('is-picked', mine === 0);
    $('voteYes').disabled = $('voteNo').disabled = all;
    $('voteStatus').innerHTML = s.players.map(function (p) {
      var x = v[p.id], cls = all && x != null ? (x ? ' ok' : ' no') : '';
      var txt = x == null ? (Net.present(p.id) ? 'stimmt ab …' : 'weg') : all ? (x ? 'Passt' : 'Passt nicht') : 'hat abgestimmt';
      return '<span class="gs-voter' + cls + '">' + avatarHtml(p.av, p.name) + esc(p.name) + ': ' + txt + '</span>';
    }).join('') + (all ? (function () { var val = capValue(s, cap); return '<span class="gs-verdict v' + (val === 1 ? '1' : val === 0 ? '0' : 'h') + '">' + (val === 1 ? 'Zählt: 1 Punkt' : val === 0 ? 'Zählt nicht' : 'Uneinig: ½ Punkt') + '</span>'; })() : '');
    var key = s.round + ':' + cap.id;
    if (key !== lastVoteKey) { lastVoteKey = key; showShot('voteShotWrap', 'voteShot', cap); }
  }
  function duoResults(s) {
    var res = {}; s.players.forEach(function (p) { res[p.id] = { p: p, score: 0, last: 0, by: {} }; });
    s.caps.forEach(function (c) {
      var r = res[c.by]; if (!r) return;
      var val = capValue(s, c); r.by[c.term] = { v: val, c: c };
      if (val > 0) { r.score += val; r.last = Math.max(r.last, c.t); }
    });
    var list = Object.keys(res).map(function (k) { return res[k]; });
    list.sort(function (a, b) { return (b.score - a.score) || (a.last - b.last); });
    return list;
  }
  function renderDuoEnd() {
    var s = Net.st, me = myId(), list = duoResults(s);
    var tie = list.length > 1 && list[0].score === list[1].score && list[0].last === list[1].last;
    var winner = !tie && list[0] && list[0].score > 0 ? list[0].p.id : null;
    $('endTitle').textContent = tie ? 'Unentschieden!' : winner === me ? 'Du hast gewonnen!' : winner ? playerOf(s, winner).name + ' gewinnt' : 'Ergebnis';
    $('endScore').innerHTML = list.map(function (r) {
      return '<div class="gs-end-card' + (r.p.id === winner ? ' is-win' : '') + '">' + avatarHtml(r.p.av, r.p.name) + '<span>' + esc(r.p.name) + (r.p.id === me ? ' (du)' : '') + '</span><b>' + fmtScore(r.score) + '</b><small>' + (r.score ? 'letzter Fund ' + fmtTime(r.last) : 'kein Fund') + '</small></div>';
    }).join('');
    var cols = list.map(function (r) { return '<th scope="col" class="gs-c">' + esc(r.p.name) + '</th>'; }).join('');
    $('endTable').innerHTML = '<thead><tr><th scope="col">Begriff</th>' + cols + '</tr></thead><tbody>' + s.terms.map(function (t) {
      return '<tr><td>' + esc(t.label) + '</td>' + list.map(function (r) { var x = r.by[t.id]; return '<td class="gs-c">' + mark(x ? x.v : null) + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody>';
    if (albumSaved !== s.round) {
      albumSaved = s.round;
      var mineR = list.filter(function (r) { return r.p.id === me; })[0];
      if (mineR) albumAdd(Object.keys(mineR.by).filter(function (k) { return mineR.by[k].v > 0; }).map(function (k) { return Object.assign({ label: termLabel(k, s.terms) }, mineR.by[k].c); }), 'duo');
      if (winner === me) { confetti(140); sfx('win'); } else if (winner) sfx('lose'); else sfx('reveal');
    }
    showScreen('end'); updateDuoEndButtons();
  }
  function updateDuoEndButtons() {
    $('endAgain').classList.toggle('hidden', !Net.isHost);
    $('endAgain').innerHTML = ic('refresh') + ' Revanche';
    $('endNote').textContent = Net.isHost ? '„Revanche“ bringt euch zurück in die Lobby.' : 'Warte auf den Host …';
  }

  // ── Menü, Solo-Einstellungen ───────────────────────────────────────────────
  var soloCustom = makeCustom(function (v) { soloCfg.custom = v.slice(0, 900); LS.set('sp-geosearch-solo', soloCfg); renderSolo(); });
  var soloUi = window.SpioniroMpLobby.create({
    root: $('soloSetup'), solo: true, title: 'Solo', gameId: 'geosearch', gameName: 'Geo-Suche',
    settings: settingDefs(soloCustom),
    onChange: function (k, v) { sfx('click'); soloCfg[k] = v; LS.set('sp-geosearch-solo', soloCfg); renderSolo(); },
    onStart: function () { sfx('click'); startSolo(); },
  });
  function renderSolo() {
    soloCustom.set(soloCfg.custom || '', true);
    soloUi.render({ code: '', players: [], cfg: soloCfg, isHost: true, summary: cfgSummary(soloCfg), startText: 'Suche starten', modeHint: 'Am Ende prüfst du jeden Fund ehrlich selbst.' });
  }
  function homeStatus(t, err) { var el = $('homeStatus'); el.textContent = t || ''; el.classList.toggle('error', !!err); }
  var ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">' +
    '<rect x="18" y="20" width="130" height="86" rx="14" fill="#3fa7ff"/><path d="M18 78l34-26 30 22 22-14 44 30v2a14 14 0 0 1-14 14H32a14 14 0 0 1-14-14z" fill="#3ddc84"/>' +
    '<circle cx="118" cy="44" r="10" fill="#ffd23f"/>' +
    '<g class="sm-bob"><circle cx="160" cy="62" r="30" fill="#fff7ea" fill-opacity=".55"/><path d="M182 84l24 24" stroke-width="10"/><path d="M182 84l24 24" stroke="#ff5fa2" stroke-width="5"/></g>' +
    '<ellipse cx="78" cy="62" rx="22" ry="16" fill="none" stroke="#ffd23f" stroke-width="5" stroke-dasharray="7 6"/></g></svg>';
  var startMenu = window.SpioniroStartMenu.mount({
    into: '#menuMount', title: 'Geo-Suche', sub: 'Finde Dinge in der Straßenansicht, kreise sie ein, schick sie ab', art: ART,
    localFirst: true, localLabel: 'Solo', localSub: 'Begriffe & Zeit einstellen', localIcon: 'search',
    createLabel: 'Duo erstellen', createIcon: 'users', codeNumeric: true, codeMax: 5, codePlaceholder: 'Raumcode',
    onLocal: function () { renderSolo(); }, setup: ['#soloSetup'],
    onCreate: createDuo, onJoin: joinDuo, status: ['#homeStatus'],
    extras: [
      { id: 'smAlbum', label: 'Meine Funde', sub: 'Gespeicherte Orte', icon: 'camera', cls: 'sm-accent', onClick: function () { sfx('click'); openAlbum(); } },
      { id: 'smRules', label: 'So geht’s', icon: 'question', cls: 'sm-green', onClick: function () { sfx('click'); openModal('rules'); } },
    ],
  });
  function showMenu() { showScreen('home'); if (startMenu) startMenu.reset(); }
  async function createDuo() {
    var b = $('smCreate'); if (b) b.disabled = true; homeStatus('Raum wird erstellt …');
    try { await Net.create(); homeStatus(''); }
    catch (e) { Net.leave(); homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function joinDuo(code) {
    var b = $('smJoin'); if (b) b.disabled = true; homeStatus('Trete Raum ' + code + ' bei …');
    try { await Net.join(String(code).trim()); homeStatus(''); }
    catch (e) { Net.leave(); homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  $('backLink').addEventListener('click', function (e) {
    if (screen === 'lobby' || screen === 'vote' || screen === 'end') { e.preventDefault(); var duo = !!Net.code; G = null; if (duo) Net.leave(); showMenu(); }
    else if (screen === 'album') { e.preventDefault(); showMenu(); }
  });
  window.addEventListener('beforeunload', function () { if (Net.code) Net.leave(); });

  // ── Start ──────────────────────────────────────────────────────────────────
  $('menuAttrib').textContent = window.GeoProvider.isMock() ? 'Testanbieter (Mock) – keine echten Straßenbilder' : 'Straßenansicht und Karte: Google Maps Platform';
  showMenu(); renderSolo();
  var joinCode = (params.get('join') || '').replace(/\D/g, '').slice(0, 5);
  if (joinCode) {
    // Kurz warten, bis der (Auto-)Login steht – sonst tritt man als „Spieler“ bei
    setTimeout(function () { joinDuo(joinCode); }, acc() ? 0 : 1200);
    try { history.replaceState(null, '', location.pathname + (params.get('mock') ? '?mock=1' : '')); } catch (_) {}
  }
  window.__geoSearch = { net: Net, state: function () { return G; } };   // für Tests
})();
