/**
 * game.js – Block Boom: Spielablauf im Browser (Darstellung, Animationen, Speichern, Dialoge).
 * Regeln: logic.js · Steuerung: input.js · Speichern/Abgleich: store.js + net.js · Effekte: fx.js ·
 * Bestenliste/Statistik: leaderboard.js. Backend: supabase/schema/65_blockboom.sql.
 */
(function () {
  'use strict';
  var Logic = window.BlockBoomLogic, Store = window.BlockBoomStore, Fx = window.BlockBoomFx;
  var Input = window.BlockBoomInput, Board = window.BlockBoomBoard, Net = window.BlockBoomNet;
  var SHAPES = Logic.SHAPES;
  var COLORS = ['', '#ffd23f', '#2ee6c9', '#3ddc84', '#ff5fa2', '#3fa7ff', '#ff8f3d', '#9b6bff', '#ff4d5e'];
  var $ = function (id) { return document.getElementById(id); };
  var UI = function () { return window.SpioniroUI || null; };
  var ic = function (n) { return window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('de-DE'); }
  function toast(t, ms) { var u = UI(); if (u && u.toast) u.toast(t, ms); }

  // ── Einstellungen (Sound, Haptik, Animationen) ─────────────────────────────
  var PREF_KEY = 'blockboom:prefs:v1';
  function systemPrefs() {
    var u = UI(), p = (u && u.prefs) || {};
    return { sound: p.sound !== false, haptics: p.haptics !== false, reduced: !!(u && u.reducedMotion && u.reducedMotion()) };
  }
  function readPrefs() {
    var stored = {};
    try { stored = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (_) {}
    return Object.assign(systemPrefs(), stored);
  }
  var prefs = readPrefs();
  function setPref(k, v) {
    var stored = {};
    try { stored = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (_) {}
    stored[k] = v;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(stored)); } catch (_) {}
    prefs = readPrefs();
    applyPrefs();
  }
  function applyPrefs() {
    Fx.setPrefs(prefs);
    document.documentElement.classList.toggle('bb-reduced', !!prefs.reduced);
    ['optSound', 'optHaptics', 'optReduced'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.checked = !!prefs[{ optSound: 'sound', optHaptics: 'haptics', optReduced: 'reduced' }[id]];
    });
  }
  function reduced() { return !!prefs.reduced; }

  // ── Zustand ────────────────────────────────────────────────────────────────
  var owner = null;            // Benutzername (klein) oder null = Gast
  var save = null;             // Speicherstand (Format: store.js)
  var st = null;               // Spielzustand (logic.js)
  var sync = null;
  var lastAction = 0, recordShown = false, bestAtStart = 0;
  var shownScore = 0, scoreRaf = 0;
  var conflictOpen = false, overTimer = 0;
  var cellEls = [], marked = [], M = null;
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
  function localStatsKey() { return 'blockboom:stats:v1:' + (owner || 'guest'); }
  function readLocalStats() {
    try { return Object.assign({ games: 0, total_score: 0, lines: 0, max_combo: 0, perfects: 0, play_ms: 0, best: 0, avg_score: 0 }, JSON.parse(localStorage.getItem(localStatsKey()) || '{}')); }
    catch (_) { return { games: 0, total_score: 0, lines: 0, max_combo: 0, perfects: 0, play_ms: 0, best: 0, avg_score: 0 }; }
  }
  function countFinishedGame() {
    if (!save || save.counted) return;
    save.counted = true;
    var s = readLocalStats();
    s.games++; s.total_score += st.score; s.lines += st.lines; s.max_combo = Math.max(s.max_combo, st.maxCombo);
    s.perfects += st.perfects; s.play_ms += save.playMs || 0; s.best = Math.max(s.best, st.score);
    s.avg_score = Math.round(s.total_score / s.games);
    try { localStorage.setItem(localStatsKey(), JSON.stringify(s)); } catch (_) {}
  }
  function bestKnown() {
    return Math.max(save ? save.best || 0 : 0, save && save.player ? save.player.best || 0 : 0, readLocalStats().best || 0);
  }

  // ── Spielfeld + Ablage aufbauen ────────────────────────────────────────────
  function buildBoard() {
    var b = $('board'), html = '';
    for (var i = 0; i < 64; i++) html += '<div class="bb-cell" role="gridcell" data-i="' + i + '"></div>';
    b.innerHTML = html;
    cellEls = Array.prototype.slice.call(b.children);
    var tray = $('tray'), t = '';
    for (var s = 0; s < 3; s++) t += '<div class="bb-slot" data-slot="' + s + '" role="button" tabindex="-1" aria-label="Block ' + (s + 1) + '"></div>';
    tray.innerHTML = t;
  }
  function pieceHtml(id, cls) {
    var sh = SHAPES[id], html = '<div class="bb-piece' + (cls ? ' ' + cls : '') + '" style="--w:' + sh.w + ';--h:' + sh.h + ';--bc:' + COLORS[sh.color] + '">';
    var filled = {};
    sh.cells.forEach(function (c) { filled[c[0] * 8 + c[1]] = 1; });
    for (var r = 0; r < sh.h; r++) for (var c = 0; c < sh.w; c++) html += filled[r * 8 + c] ? '<i class="blk"></i>' : '<i class="gap"></i>';
    return html + '</div>';
  }
  function renderBoard(skip) {
    for (var i = 0; i < 64; i++) {
      var c = st.board[i], el = cellEls[i];
      if (skip && skip[i]) continue;
      if (el._c === c) continue;
      el._c = c;
      if (c) { el.classList.add('blk'); el.style.setProperty('--bc', COLORS[c]); }
      else { el.classList.remove('blk'); el.style.removeProperty('--bc'); }
    }
  }
  function renderTray(animateNew) {
    var slots = $('tray').children;
    for (var s = 0; s < 3; s++) {
      var el = slots[s], id = st.hand[s];
      if (id < 0) { el.innerHTML = ''; el.classList.add('empty'); el.classList.remove('dim', 'selected'); el.setAttribute('aria-label', 'Leer'); continue; }
      if (el._id !== id || !el.firstChild || animateNew) el.innerHTML = pieceHtml(id, animateNew && !reduced() ? 'enter' : '');
      if (animateNew && el.firstChild) el.firstChild.style.animationDelay = (s * 70) + 'ms';
      el._id = id;
      el.classList.remove('empty');
      var fits = Logic.fitsAnywhere(st.board, id);
      el.classList.toggle('dim', !fits && !st.over);
      el.setAttribute('aria-label', 'Block ' + (s + 1) + ': ' + SHAPES[id].n + ' Felder' + (fits ? '' : ', passt nicht'));
    }
    for (var k = 0; k < 3; k++) if (st.hand[k] < 0) slots[k]._id = -1;
  }
  function trayPieceEl(slot) { return $('tray').children[slot].firstChild || $('tray').children[slot]; }

  // ── Layout (Spielfeld so groß wie möglich, alles sichtbar, kein Scrollen) ──
  function root0() { return $('app').style; }
  function layout() {
    var app = $('app'), top = $('topbar'), hud = $('hud');
    var vw = window.innerWidth, vh = (window.visualViewport ? window.visualViewport.height : window.innerHeight);
    var cs = getComputedStyle(app);
    var padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0, padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    var W = vw - padL - padR, H = vh - padT - padB - top.offsetHeight - 10;
    // Bestenliste nur per Pokal oder am Spielende → zwei Layouts: hochkant/Desktop und Handy quer
    var mode = vw > vh && vh < 560 ? 'land' : (vw >= 900 && vw > vh * 1.15 ? 'wide' : 'port');
    app.setAttribute('data-layout', mode);
    var hudH = hud.offsetHeight || 64, board, trayW = 0;
    if (mode === 'land') {
      var hudW = Math.round(Math.max(120, Math.min(170, W * 0.2)));
      trayW = Math.round(Math.max(130, Math.min(260, W - H - hudW - 40)));
      board = Math.min(H - 6, W - trayW - hudW - 40, 560);
      root0().setProperty('--hud-w', hudW + 'px');
    } else if (mode === 'wide') {
      // Punkte + Rekord links, Combo rechts neben dem Feld (wie bei Suika); Ablage darunter
      var sideW = Math.round(Math.max(150, Math.min(230, W * 0.17)));
      board = Math.min((H - 16 - 48) / 1.3, W - 2 * sideW - 2 * 28, 640);   // 48 px Luft für die optische Mitte (--bb-shift)
      root0().setProperty('--side-w', sideW + 'px');
    } else {
      board = Math.min(W - 16, (H - hudH - 22 - 32) / 1.34, 620);
    }
    board = Math.max(200, Math.floor(board));
    var border = 3;
    var gap = Math.max(2, Math.round(board / 8 * 0.06));
    var pad = Math.max(4, Math.round(board / 8 * 0.16));
    var cell = Math.floor((board - 2 * border - 2 * pad - 7 * gap) / 8);
    var boardPx = cell * 8 + gap * 7 + pad * 2 + border * 2;
    var mini, trayH;
    if (mode === 'land') {
      var slotH = (Math.min(H, boardPx) - 12) / 3;
      mini = Math.max(8, Math.floor(Math.min(cell * 0.55, (trayW - 20) / 5.4, (slotH - 10) / 5.4)));
      trayH = 0;
    } else {
      mini = Math.max(8, Math.floor(Math.min(cell * 0.56, (boardPx / 3 - 14) / 5.4)));
      trayH = Math.ceil(mini * 5 + Math.max(1, Math.round(mini * 0.08)) * 4 + 18);
    }
    var root = app.style;
    root.setProperty('--cell', cell + 'px');
    root.setProperty('--gap', gap + 'px');
    root.setProperty('--pad', pad + 'px');
    root.setProperty('--board', boardPx + 'px');
    root.setProperty('--mini', mini + 'px');
    root.setProperty('--mgap', Math.max(1, Math.round(mini * 0.08)) + 'px');
    root.setProperty('--tray-h', trayH + 'px');
    root.setProperty('--tray-w', trayW + 'px');
    // Optisch mittig: Die Ablage reserviert Platz für 5 Reihen, die Teile sind meist ≤ 3 hoch und sitzen in ihrer Mitte –
    // darunter bleibt Leere, die Gruppe wirkte zu hoch. Um die halbe Leere nach unten schieben, höchstens bis zum freien Rand.
    var group = (mode === 'port' ? hudH + 10 : 0) + boardPx + 10 + trayH;
    var shift = mode === 'land' ? 0 : Math.max(0, Math.min(Math.round((trayH - 2.5 * mini) / 4), Math.floor((H - group) / 2)));
    root.setProperty('--bb-shift', shift + 'px');
    document.documentElement.style.setProperty('--cell', cell + 'px');
    document.documentElement.style.setProperty('--gap', gap + 'px');
    requestAnimationFrame(function () { measure(); Fx.resize(); });
  }
  function measure() {
    if (!cellEls.length) return;
    var a = cellEls[0].getBoundingClientRect(), b = cellEls[1].getBoundingClientRect(), w = $('boardWrap').getBoundingClientRect();
    M = { originX: a.left, originY: a.top, cell: a.width, pitch: b.left - a.left, gap: b.left - a.right, wrapX: w.left, wrapY: w.top };
  }
  function metrics() { if (!M) measure(); return M; }
  function cellCenter(i) {
    var m = metrics();
    return { x: m.originX - m.wrapX + (i % 8) * m.pitch + m.cell / 2, y: m.originY - m.wrapY + Math.floor(i / 8) * m.pitch + m.cell / 2 };
  }

  // ── Vorschau beim Ziehen ───────────────────────────────────────────────────
  function clearPreview() {
    for (var i = 0; i < marked.length; i++) cellEls[marked[i]].classList.remove('pv', 'pv-bad', 'pv-line');
    marked = [];
  }
  function preview(p) {
    clearPreview();
    if (!p || !st) return;
    var id = st.hand[p.slot]; if (id < 0) return;
    var sh = SHAPES[id], color = COLORS[sh.color];
    $('board').style.setProperty('--pvc', color);
    sh.cells.forEach(function (c) {
      var r = p.row + c[0], col = p.col + c[1];
      if (r < 0 || r > 7 || col < 0 || col > 7) return;
      var k = r * 8 + col;
      cellEls[k].classList.add(p.valid ? 'pv' : 'pv-bad'); marked.push(k);
    });
    if (p.valid) {
      var pc = Logic.previewClear(st.board, id, p.row, p.col);
      if (pc) pc.cells.forEach(function (k) { cellEls[k].classList.add('pv-line'); marked.push(k); });
    }
  }

  // ── Zug ausführen ──────────────────────────────────────────────────────────
  function canPlace(slot, row, col) { return !!st && !st.over && st.hand[slot] >= 0 && Logic.canPlace(st.board, st.hand[slot], row, col); }
  function commit(slot, row, col) {
    if (!st || st.over || conflictOpen) return false;
    var move = Logic.encodeMove(slot, row, col);
    var ev = Logic.applyMove(st, move);
    if (!ev.ok) { Fx.sound('invalid'); return false; }
    var now = performance.now();
    if (lastAction) save.playMs = (save.playMs || 0) + Math.min(now - lastAction, 60000);
    lastAction = now;
    save.moves.push(move);
    save.snap = Logic.snapshot(st);
    save.status = st.over ? 'over' : 'active';
    save.updatedAt = Date.now();
    save.best = Math.max(save.best || 0, st.score);
    if (st.over) countFinishedGame();
    persist();
    sync.kick(st.over ? 0 : 350);
    if (Input.selected >= 0 && st.hand[Input.selected] < 0) Input.select(-1);
    try { animateMove(ev); }
    catch (err) {
      // Darstellung darf den Spielstand nie blockieren: Zug ist angewendet + gespeichert → neu zeichnen
      console.warn('[BlockBoom] Animation fehlgeschlagen', err);
      try { renderBoard(); renderTray(ev.newHand); setScore(st.score, true); renderCombo(); checkRecord(); } catch (_) {}
      if (ev.over) { try { gameOverSequence(true); } catch (_) {} }
    }
    return true;
  }

  // ── Animationen ────────────────────────────────────────────────────────────
  var PRAISE = ['', '', 'Great!', 'Amazing!', 'Fantastic!', 'Unglaublich!'];
  function animateMove(ev) {
    renderBoard();
    if (!reduced()) {
      ev.placed.forEach(function (k) {
        if (ev.cleared.indexOf(k) >= 0) return;
        var el = cellEls[k];
        el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      });
    }
    Fx.sound('place'); Fx.haptic('place');
    var center = ev.placed.reduce(function (a, k) { var c = cellCenter(k); a.x += c.x / ev.placed.length; a.y += c.y / ev.placed.length; return a; }, { x: 0, y: 0 });
    if (ev.lines) {
      spawnDebris(ev, center);
      var strength = Math.min(4, ev.lines + Math.max(0, ev.combo - 1));
      Fx.burst(ev.cleared.map(function (k, i) { var c = cellCenter(k); return { x: c.x, y: c.y, color: COLORS[ev.clearedColors[i]] || '#fff', size: metrics().cell }; }), strength);
      var area = ev.cleared.reduce(function (a, k) { var c = cellCenter(k); a.x += c.x / ev.cleared.length; a.y += c.y / ev.cleared.length; return a; }, { x: 0, y: 0 });
      floatText('+' + fmt(ev.points.lines + ev.points.bonus), area.x, area.y, 'pts big');
      if (ev.perfect) banner('Perfect!', '+' + fmt(ev.points.bonus) + ' Bonus', 'perfect');
      else if (ev.combo >= 2) banner('Combo ×' + ev.combo, PRAISE[Math.min(ev.lines, 5)] || '', 'combo c' + Math.min(ev.combo, 8));
      else if (ev.lines >= 2) banner(PRAISE[Math.min(ev.lines, 5)], ev.lines + ' Linien', 'praise');
      if (ev.perfect) Fx.sound('perfect');
      else if (ev.combo >= 2) { Fx.sound('clear', ev.lines); setTimeout(function () { Fx.sound('combo', ev.combo); }, 90); }
      else Fx.sound('clear', ev.lines);
      Fx.haptic(ev.combo >= 2 || ev.lines >= 2 ? 'combo' : 'clear');
      if (!reduced() && (ev.lines >= 3 || ev.combo >= 4 || ev.perfect)) shake();
    } else {
      floatText('+' + ev.points.place, center.x, center.y, 'pts');
    }
    setScore(st.score);
    renderTray(ev.newHand);
    if (ev.newHand && !ev.over) setTimeout(function () { Fx.sound('newhand'); }, 120);
    renderCombo();
    checkRecord();
    if (ev.over) gameOverSequence(true);
  }
  function spawnDebris(ev, center) {
    var layer = $('debris'), m = metrics(), frag = document.createDocumentFragment(), maxDelay = 0;
    ev.cleared.forEach(function (k, i) {
      var c = cellCenter(k);
      var d = document.createElement('i');
      d.className = 'blk bb-deb';
      d.style.setProperty('--bc', COLORS[ev.clearedColors[i]] || '#fff');
      d.style.left = (c.x - m.cell / 2) + 'px'; d.style.top = (c.y - m.cell / 2) + 'px';
      var delay = reduced() ? 0 : Math.round(Math.hypot(c.x - center.x, c.y - center.y) / m.pitch * 26);
      maxDelay = Math.max(maxDelay, delay);
      d.style.animationDelay = delay + 'ms';
      d.style.setProperty('--dx', ((c.x - center.x) / m.pitch * 4).toFixed(1) + 'px');
      d.style.setProperty('--dy', ((c.y - center.y) / m.pitch * 4).toFixed(1) + 'px');
      frag.appendChild(d);
    });
    layer.appendChild(frag);
    var all = Array.prototype.slice.call(layer.children);
    setTimeout(function () { all.forEach(function (d) { if (d.parentNode) d.parentNode.removeChild(d); }); }, maxDelay + 520);
  }
  function floatText(text, x, y, cls) {
    if (reduced() && cls.indexOf('big') < 0) return;
    var el = document.createElement('div');
    el.className = 'bb-float ' + cls;
    el.textContent = text;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    $('floats').appendChild(el);
    setTimeout(function () { el.remove(); }, 1100);
  }
  var bannerTimer = 0;
  function banner(title, sub, cls) {
    var el = $('banner');
    el.className = 'bb-banner ' + (cls || '');
    el.innerHTML = '<b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { el.classList.remove('on'); }, reduced() ? 1100 : 1250);
  }
  function shake() {
    var w = $('boardWrap');
    w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake');
  }
  function setScore(target, instant) {
    var el = $('scoreValue');
    cancelAnimationFrame(scoreRaf);
    if (instant || reduced()) { shownScore = target; el.textContent = fmt(target); renderBest(); return; }
    var from = shownScore, t0 = performance.now(), dur = Math.min(600, 220 + (target - from) * 2);
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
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
    $('hud').classList.toggle('record', !!st && st.score > 0 && st.score >= best && bestAtStart > 0 && st.score > bestAtStart);
  }
  function renderCombo() {
    var card = $('comboCard'), chip = $('comboChip');
    var on = !!st && st.combo >= 1 && !st.over;
    card.classList.toggle('idle', !on);
    card.classList.toggle('hot', on && st.combo >= 3);
    var left = on ? Math.max(0, Logic.COMBO_WINDOW - st.streak) : 0;
    chip.innerHTML = '<span class="bb-combo-ic">' + ic('fire') + '</span><b>' + (on ? '×' + st.combo : '–') + '</b><span class="bb-pips" title="Züge, bis die Combo verfällt">' +
      [0, 1, 2].map(function (i) { return '<i class="' + (i < left ? 'on' : '') + '"></i>'; }).join('') + '</span>';
    chip.setAttribute('aria-label', on ? 'Combo ×' + st.combo + ', noch ' + left + ' Züge' : 'Keine Combo');
    if (on && lastCombo !== st.combo) { card.classList.remove('bump'); void card.offsetWidth; card.classList.add('bump'); }
    lastCombo = on ? st.combo : 0;
  }
  var lastCombo = 0;
  function checkRecord() {
    if (recordShown || !bestAtStart || st.score <= bestAtStart) return;
    recordShown = true;
    banner('Neuer Rekord!', fmt(st.score) + ' Punkte', 'record');
    Fx.sound('record'); Fx.haptic('record');
    var u = UI(); if (u && u.confetti && !reduced()) u.confetti(90);
  }

  // ── Game Over ──────────────────────────────────────────────────────────────
  function gameOverSequence(live) {
    clearTimeout(overTimer);
    Input.cancel();
    renderCombo();
    $('play').classList.add('over');
    var delay = live && !reduced() ? 520 : 0;
    overTimer = setTimeout(function () {
      cellEls.forEach(function (el, i) {
        el.style.transitionDelay = reduced() || !live ? '0ms' : (Math.floor(i / 8) * 55 + (i % 8) * 12) + 'ms';
        el.classList.add('dead');
      });
      Array.prototype.forEach.call($('tray').children, function (s) { s.classList.add('dim'); });
      if (live) { Fx.sound('gameover'); Fx.haptic('gameover'); }
      overTimer = setTimeout(openOver, live && !reduced() ? 900 : 60);
    }, delay);
  }
  function openOver() {
    var best = bestKnown(), isRecord = st.score > 0 && st.score >= best && st.score > bestAtStart;
    $('overScore').textContent = fmt(st.score);
    $('overTitle').textContent = isRecord && bestAtStart > 0 ? 'Neuer Rekord!' : 'Keine Züge mehr';
    $('overCard').classList.toggle('record', isRecord && bestAtStart > 0);
    $('overBest').innerHTML = isRecord
      ? ic('crown') + ' ' + (bestAtStart > 0 ? 'Alter Rekord: ' + fmt(bestAtStart) : 'Dein erster Rekord')
      : ic('crown') + ' Rekord: ' + fmt(best) + ' <span>(noch ' + fmt(best - st.score) + ')</span>';
    renderOverRank();
    openDialog('overDialog');
    if (!lbOver) lbOver = Board.mount($('overBoardList'), { getInfo: boardInfo, onLogin: openLogin, loginNote: false });
    else lbOver.refresh(true);
  }
  function renderOverRank() {
    var el = $('overRank'); if (!el) return;
    if (!owner) { el.innerHTML = '<button type="button" class="bb-link" data-act="login">Anmelden</button>, damit deine Punkte in die Bestenliste kommen.'; return; }
    if (!save.official) { el.textContent = 'Offline-Partie – zählt nicht für die Bestenliste.'; return; }
    if (save.moves.length > (save.synced || 0)) { el.innerHTML = ic('cloud') + ' Wird synchronisiert – der Rang erscheint gleich.'; return; }
    var p = save.player;
    el.innerHTML = p && p.rank ? ic('trophy') + ' Globaler Rang <b>#' + fmt(p.rank) + '</b> von ' + fmt(p.players) : 'Gewertet und gespeichert.';
  }

  // ── Speicherstatus ─────────────────────────────────────────────────────────
  var STATUS = {
    idle: ['', ''], saving: ['refresh', 'Speichert…'], saved: ['check', 'Gespeichert'], offline: ['cloud', 'Offline · lokal gespeichert'],
    guest: ['check', 'Lokal gespeichert'], local: ['check', 'Offline-Partie · lokal gespeichert'], auth: ['warning', 'Anmeldung prüfen · lokal gespeichert'],
    error: ['warning', 'Sync-Fehler · lokal gespeichert'], checking: ['refresh', 'Abgleich…'], conflict: ['warning', 'Konflikt – bitte wählen'],
    memory: ['warning', 'Speicher voll · nur bis zum Schließen'],
  };
  // Speicherstatus bleibt unsichtbar. Erst wenn der Abgleich eine Minute lang nicht klappt,
  // erscheint „Kann nicht synchronisiert werden“. (Die s-…-Klasse bleibt immer gesetzt.)
  var SYNC_GRACE_MS = 60000, problemSince = 0, problemTimer = 0;
  function setSaveStatus(s) {
    var el = $('saveStatus');
    el.className = 'bb-save s-' + s;
    var problem = s === 'offline' || s === 'error' || s === 'auth';
    if (!problem) { problemSince = 0; clearTimeout(problemTimer); problemTimer = 0; }
    if (problem) {
      el.innerHTML = '';
      if (!problemSince) problemSince = Date.now();
      clearTimeout(problemTimer);
      problemTimer = setTimeout(function () {
        if (!problemSince) return;
        el.classList.add('show');
        el.innerHTML = ic('warning') + '<span>Kann nicht synchronisiert werden</span>';
      }, Math.max(0, SYNC_GRACE_MS - (Date.now() - problemSince)));
    } else if (s === 'conflict' || s === 'memory') {
      el.classList.add('show');
      el.innerHTML = ic(STATUS[s][0]) + '<span>' + esc(STATUS[s][1]) + '</span>';
    } else {
      el.innerHTML = '';
    }
    if (s === 'saved' && $('overDialog').classList.contains('on')) renderOverRank();
  }

  // ── Server-Abgleich ────────────────────────────────────────────────────────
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
      // Spielende: Liste neu laden, sobald der Server die Punktzahl bestätigt hat
      if (lbOver && reply.status === 'ok' && save.status === 'over' && $('overDialog').classList.contains('on')) { lbOver.invalidate(); lbOver.refresh(true); }
    }
    if ($('overDialog').classList.contains('on')) renderOverRank();
  }
  function onMismatch(reply) {
    handleReply(reply);
    if (reply && reply.status === 'invalid') {
      // Sollte nie passieren: lokale Zugfolge vom Server abgelehnt → Serverstand übernehmen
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
    if (Input.busy) { setTimeout(fetchServer, 800); return null; }
    var reply;
    try { reply = await Net.state(); }
    catch (e) { setSaveStatus(e.auth ? 'auth' : 'offline'); if (e.offline) sync.kick(4000); return null; }
    if (currentOwner() !== owner || conflictOpen) return null;
    if (Input.busy) { setTimeout(fetchServer, 800); return null; }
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
    catch (e) { console.warn('[BlockBoom] Serverstand nicht abspielbar', e); toast('Online-Spielstand konnte nicht geladen werden.'); return; }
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
    showGame(!same);
    if (announce && !same) toast(st.over ? 'Letzte Partie vom anderen Gerät geladen.' : 'Spielstand vom anderen Gerät geladen – weiter geht’s!', 2600);
    else if (announce) toast('Spielstand aktualisiert.', 1800);
  }

  // ── Konfliktdialog ─────────────────────────────────────────────────────────
  var conflictServer = null;
  function miniBoard(board) {
    var h = '<div class="bb-mini">';
    for (var i = 0; i < 64; i++) h += board[i] ? '<i class="blk" style="--bc:' + COLORS[board[i]] + '"></i>' : '<i></i>';
    return h + '</div>';
  }
  function when(ts) {
    var d = new Date(ts);
    if (isNaN(d)) return '';
    return d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function openConflict(server, reason) {
    if (!server) return;
    var srv;
    try { srv = Logic.replay(server.seed, server.moves || []); } catch (_) { return; }
    conflictOpen = true; conflictServer = server;
    sync.stop();
    Input.cancel();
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
    $('conflictKeepLocal').disabled = false;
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
      showGame(false);
    } finally {
      $('conflictKeepLocal').disabled = false; $('conflictUseServer').disabled = false;
    }
  }

  // ── Partie anzeigen / starten ──────────────────────────────────────────────
  function showGame(fresh) {
    Input.cancel();
    clearTimeout(overTimer);
    closeDialog('overDialog');
    cellEls.forEach(function (el) { el.classList.remove('dead', 'pop', 'pv', 'pv-bad', 'pv-line'); el.style.transitionDelay = ''; el._c = -1; });
    $('debris').innerHTML = ''; $('floats').innerHTML = '';
    Array.prototype.forEach.call($('tray').children, function (s) { s._id = -1; });
    Input.select(-1);
    renderBoard();
    renderTray(fresh);
    bestAtStart = Math.max(bestKnown(), 0);
    if (st.score >= bestAtStart && st.score > 0) bestAtStart = Math.max(bestAtStart, st.score);
    recordShown = false;
    lastAction = 0;
    setScore(st.score, true);
    renderCombo();
    $('play').classList.toggle('over', !!st.over);
    $('unofficialTag').classList.toggle('hidden', !(owner && save && !save.official));
    if (st.over) gameOverSequence(false);
  }
  function restoreFromSave(s) {
    var restored = null;
    try {
      restored = Logic.replay(s.seed, s.moves);
      if (s.snap && !Logic.sameSnapshot(Logic.snapshot(restored), s.snap)) console.info('[BlockBoom] Snapshot weicht ab – Zugliste gilt.');
    } catch (e) {
      console.warn('[BlockBoom] Zugliste beschädigt, Snapshot wird genutzt', e);
      restored = fromSnapshot(s.snap);
      if (restored) s.official = false;
    }
    if (!restored) return false;
    save = s; st = restored;
    save.status = st.over ? 'over' : 'active';
    showGame(false);
    return true;
  }
  function fromSnapshot(sn) {
    if (!sn || typeof sn.board !== 'string' || sn.board.length !== 64) return null;
    var stt = Logic.newGame(1);
    stt.board = sn.board.split('').map(Number); stt.hand = sn.hand.slice(); stt.lastSet = (sn.lastSet || []).slice(); stt.rng = sn.rng;
    ['score', 'combo', 'streak', 'lines', 'maxCombo', 'perfects', 'placed', 'moves', 'over'].forEach(function (k) { stt[k] = sn[k]; });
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
    showGame(true);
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
      st = Logic.newGame(1); save = null; showGame(false);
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
    Input.cancel();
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
    applyPrefs();
    openDialog('menuDialog');
  }
  function openLogin() {
    var A = window.SpioniroAccountUI;
    closeDialog('boardDialog'); closeDialog('overDialog'); closeDialog('menuDialog');
    if (A && A.openLogin) A.openLogin(); else if (A && A.open) A.open();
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
    $('optSound').addEventListener('change', function (e) { setPref('sound', e.target.checked); if (e.target.checked) { Fx.unlock(); Fx.sound('place'); } });
    $('optHaptics').addEventListener('change', function (e) { setPref('haptics', e.target.checked); if (e.target.checked) Fx.haptic('place'); });
    $('optReduced').addEventListener('change', function (e) { setPref('reduced', e.target.checked); });
    document.addEventListener('click', function (e) {
      var close = e.target.closest('[data-close]');
      if (close) { closeDialog(close.getAttribute('data-close')); return; }
      if (e.target.closest('[data-act="login"]')) openLogin();
      var ov = e.target.classList && e.target.classList.contains('bb-overlay') ? e.target : null;
      if (ov && ov.id !== 'conflictDialog') closeDialog(ov.id);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openStack.length) {
        var top = openStack[openStack.length - 1];
        if (top !== 'conflictDialog') { closeDialog(top); e.preventDefault(); }
      }
    });
    document.addEventListener('pointerdown', function () { Fx.unlock(); }, { passive: true });
  }

  // ── Start ──────────────────────────────────────────────────────────────────
  function init() {
    applyPrefs();
    buildBoard();
    Fx.attach($('fxCanvas'));
    sync = Store.createSync({
      getSave: function () { return save && save.gameId && save.gameId !== 'pending' ? save : null; },
      persist: persist,
      onStatus: function (s) { if (!conflictOpen) setSaveStatus(s); },
      onReply: function (reply) { handleReply(reply); },
      onMismatch: onMismatch,
    });
    Input.init({
      app: $('app'), tray: $('tray'), board: $('board'), ghost: $('ghost'),
      getHand: function () { return st ? st.hand : [-1, -1, -1]; },
      isLocked: function () { return !st || st.over || conflictOpen || anyDialog() || !save || save.gameId === 'pending'; },
      keysEnabled: function () { return !!st && !st.over && !anyDialog() && !conflictOpen; },
      metrics: metrics, canPlace: canPlace, preview: preview, commit: commit, trayPieceEl: trayPieceEl,
      renderGhost: function (id) { $('ghostInner').innerHTML = pieceHtml(id, 'ghost'); },
      reduced: reduced,
      onPick: function () { measure(); Fx.sound('pick'); Fx.haptic('pick'); },
      onSelect: function (slot) { Array.prototype.forEach.call($('tray').children, function (el, i) { el.classList.toggle('selected', i === slot); }); $('board').classList.toggle('targeting', slot >= 0); },
      onInvalidDrop: function () { Fx.sound('invalid'); Fx.haptic('invalid'); },
      refreshTray: function () { renderTray(false); },
    });
    bindUi();
    layout();
    var rt = 0;
    var relayout = function () { clearTimeout(rt); rt = setTimeout(function () { layout(); if (st) renderTray(false); }, 80); };
    window.addEventListener('resize', relayout);
    window.addEventListener('orientationchange', relayout);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', relayout);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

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
      if (e.key !== Store.KEY_PREFIX + (owner || 'guest') || !e.newValue || Input.busy) return;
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
    window.BlockBoomGame = {
      get state() { return st; }, get save() { return save; }, commit: commit, newGame: startNewGame,
      fetchServer: fetchServer, layout: layout, metrics: metrics,
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
