/**
 * game.js – Solitär (Klondike): Oberfläche, Eingabe, Speichern und Server-Abgleich.
 * Regeln: logic.js (SolitaireLogic) · Server/Speicher: net.js (SolitaireNet) · Menü: games/shared/start-menu.js.
 *
 * Ablauf: Startmenü (Weiterspielen · 1 Karte · 3 Karten · Bestenliste) → Spiel. Jede Aktion wird als Ereignis
 * gespeichert (lokal sofort, mit Konto zusätzlich beim Server). Der Zustand entsteht immer durch Nachspielen der
 * Ereignisse – lokal wie auf dem Server (68_solitaire.sql). Mit Konto zählen nur Partien, die der Server begonnen
 * hat („gewertet“); Gast- und Offline-Partien landen nur in der Statistik auf diesem Gerät.
 */
(function () {
  'use strict';
  const L = window.SolitaireLogic, Net = window.SolitaireNet;
  const UI = window.SpioniroUI || {};
  if (!L || !Net) return;
  const $ = id => document.getElementById(id);
  const ic = n => (window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sfx = n => { try { if (UI.sfx) UI.sfx(n); } catch (_) {} };
  const buzz = p => { try { if (UI.buzz) UI.buzz(p); } catch (_) {} };
  const reduced = () => { try { return !!(UI.reducedMotion && UI.reducedMotion()); } catch (_) { return false; } };
  const fmtTime = ms => { const s = Math.floor((ms || 0) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('de-DE');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const randomSeed = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return 1 + a[0] % 2147483646; };

  const board = $('board'), table = $('table');

  // ── Kartenbilder (eigene SVGs) ─────────────────────────────────────────────
  const SUIT_PATHS = [
    'M12 2.2C9.6 5.6 3.4 9.3 3.4 14a4.4 4.4 0 0 0 7.5 3.1L9.6 21.8h4.8l-1.3-4.7A4.4 4.4 0 0 0 20.6 14c0-4.7-6.2-8.4-8.6-11.8Z',
    'M12 21.2S2.6 15.4 2.6 8.7A5 5 0 0 1 12 6.1a5 5 0 0 1 9.4 2.6c0 6.7-9.4 12.5-9.4 12.5Z',
    'M12 2.6a4.4 4.4 0 0 0-3.5 7.1 4.4 4.4 0 1 0 2.2 7.6l-1.2 4.5h5l-1.2-4.5a4.4 4.4 0 1 0 2.2-7.6A4.4 4.4 0 0 0 12 2.6Z',
    'M12 1.8 20.4 12 12 22.2 3.6 12Z',
  ];
  const suitSvg = (s, cls) => `<svg class="${cls || ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SUIT_PATHS[s]}"/></svg>`;
  const K = '#150f2b';
  function figure(r, s) {
    const pip = `<g transform="translate(14 17) scale(.5)"><path d="${SUIT_PATHS[s]}" fill="#fff7ea"/></g>`;
    let art;
    if (r === 13) art = `<path d="M5 29h30l2.5-17-9.5 7.5L20 7l-8 12.5L2.5 12Z" fill="currentColor" stroke="${K}" stroke-width="2.6" stroke-linejoin="round"/><rect x="5" y="29" width="30" height="6" rx="2" fill="#ffd23f" stroke="${K}" stroke-width="2.6"/><circle cx="20" cy="6.5" r="2.6" fill="#ffd23f" stroke="${K}" stroke-width="2"/>`;
    else if (r === 12) art = `<path d="M5 30c2-11 8-16.5 15-16.5S33 19 35 30Z" fill="currentColor" stroke="${K}" stroke-width="2.6" stroke-linejoin="round"/><rect x="4" y="29" width="32" height="6" rx="3" fill="#ffd23f" stroke="${K}" stroke-width="2.6"/><circle cx="20" cy="9" r="4.2" fill="#ffd23f" stroke="${K}" stroke-width="2.4"/>`;
    else art = `<path d="M6 30c0-9.5 6-15.5 14-15.5S34 20.5 34 30Z" fill="currentColor" stroke="${K}" stroke-width="2.6" stroke-linejoin="round"/><path d="M27 16.5c2.6-7 8-9.6 11-8.6-1.6 5-5.2 8.6-10 10.2" fill="#ffd23f" stroke="${K}" stroke-width="2.4" stroke-linejoin="round"/><rect x="4" y="29" width="32" height="6" rx="3" fill="#fff7ea" stroke="${K}" stroke-width="2.6"/>`;
    return `<svg class="so-fig" viewBox="0 0 40 40" aria-hidden="true">${art}${pip}</svg>`;
  }
  function faceHtml(id) {
    const r = L.rank(id), s = L.suit(id);
    const center = r > 10 ? figure(r, s) : suitSvg(s, r === 1 ? 'so-pip so-ace' : 'so-pip');
    return `<span class="so-idx"><b>${L.RANK_SHORT[r - 1]}</b>${suitSvg(s, 'so-mini')}</span><span class="so-center">${center}</span>`;
  }
  const BACK = '<span class="so-back-art" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M20 5l4.2 9.1 10 1.1-7.4 6.8 2.1 9.8L20 26.9l-8.9 4.9 2.1-9.8-7.4-6.8 10-1.1Z" fill="#ffd23f" stroke="#150f2b" stroke-width="2.6" stroke-linejoin="round"/></svg></span>';

  // ── Zustand ────────────────────────────────────────────────────────────────
  let save = null;          // Spielstand (siehe net.js)
  let st = null;            // aktueller Zustand (aus Ereignissen nachgespielt)
  let history = [];         // frühere Zustände für „Zurück“
  let view = 'menu';        // 'menu' | 'game'
  let busy = false;         // Fertig-legen läuft
  let lastTick = 0, syncTimer = 0, syncing = false, msgTimer = 0, hintTimer = 0;
  let remoteStats = { 1: null, 3: null };
  let menu = null;

  // ── Aufbau: Plätze und 52 Kartenknöpfe ─────────────────────────────────────
  const slots = {};
  function makeSlot(key, cls, label, inner) {
    const el = document.createElement('div');
    el.className = 'so-slot ' + cls; el.dataset.slot = key; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = inner || '';
    board.appendChild(el); slots[key] = el;
    return el;
  }
  makeSlot('stock', 'so-slot--stock', 'Vorrat', ic('refresh'));
  makeSlot('waste', 'so-slot--waste', 'Ablage');
  for (let i = 0; i < 4; i++) makeSlot('f' + i, 'so-slot--found', 'Zielstapel', suitSvg(i));
  for (let i = 0; i < 7; i++) makeSlot('t' + i, 'so-slot--tab', 'Spalte', '<b>K</b>');
  const cards = [];
  for (let id = 0; id < 52; id++) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'so-card'; el.dataset.id = id;
    el.classList.add(L.red(id) ? 'red' : 'black');
    board.appendChild(el); cards.push(el);
  }
  // Klick auf den leeren Vorrat (Ablage zurückholen)
  slots.stock.setAttribute('role', 'button'); slots.stock.removeAttribute('aria-hidden'); slots.stock.tabIndex = 0;
  slots.stock.setAttribute('aria-label', 'Ablage zurück in den Vorrat');

  // ── Maße und Positionen ────────────────────────────────────────────────────
  const lay = { cw: 80, ch: 114, gap: 10, pad: 12, tabY: 140, offs: [] };
  function measure() {
    const W = Math.max(260, table.clientWidth);
    const tools = document.querySelector('.so-tools');
    const below = (tools ? tools.offsetHeight : 50) + 44;
    const top = table.getBoundingClientRect().top + window.scrollY;
    const H = Math.max(220, (window.visualViewport ? window.visualViewport.height : innerHeight) - top - below);
    const pad = Math.max(6, Math.min(16, W * 0.02)), gap = Math.max(4, Math.min(14, W * 0.015));
    let cw = (W - 2 * pad - 6 * gap) / 7;
    cw = Math.min(cw, 112, (H - 2 * pad - gap * 1.6) / (1.42 * 2.9));   // zwei Kartenreihen + Platz für Fächer
    cw = Math.max(34, cw);
    const ch = cw * 1.42;
    Object.assign(lay, { cw, ch, gap, pad, W: 7 * cw + 6 * gap + 2 * pad, H, tabY: pad + ch + gap * 1.6 });
    board.style.setProperty('--cw', cw + 'px');
    board.style.setProperty('--ch', ch + 'px');
    board.style.width = lay.W + 'px';
  }
  const colX = c => lay.pad + c * (lay.cw + lay.gap);
  // Fächerabstände je Spalte: so groß wie möglich, lange Spalten werden zusammengeschoben
  function fanFor(col) {
    const maxH = lay.H - lay.tabY - lay.pad - lay.ch;
    let up = lay.ch * 0.3, down = lay.ch * 0.13;
    const nUp = col.slice(0, -1).filter(c => c.up).length, nDown = col.slice(0, -1).filter(c => !c.up).length;
    const need = nUp * up + nDown * down;
    if (need > maxH && need > 0) {
      const k = maxH / need;
      up = Math.max(lay.ch * 0.17, up * k); down = Math.max(lay.ch * 0.06, down * k);
    }
    return { up, down };
  }
  function positions() {
    const pos = new Array(52);
    const n = st.stock.length;
    st.stock.forEach((id, i) => { pos[id] = { x: colX(0), y: lay.pad, z: 10 + i, up: false, pile: 'stock', top: i === n - 1, hidden: i < n - 2 }; });
    const w = st.waste.length, shown = st.mode === 3 ? 3 : 1;
    st.waste.forEach((id, i) => {
      const k = Math.max(0, i - (w - Math.min(shown, w)));
      pos[id] = { x: colX(1) + k * lay.cw * 0.24, y: lay.pad, z: 100 + i, up: true, pile: 'waste', top: i === w - 1, hidden: i < w - shown - 1, from: { pile: 'waste', index: 0 } };
    });
    st.foundations.forEach((f, fi) => f.forEach((id, i) => {
      pos[id] = { x: colX(3 + fi), y: lay.pad, z: 200 + i, up: true, pile: 'foundation', top: i === f.length - 1, hidden: i < f.length - 2, from: { pile: 'foundation', index: fi } };
    }));
    let bottom = lay.tabY + lay.ch;
    st.tableau.forEach((col, c) => {
      const f = fanFor(col);
      let y = lay.tabY;
      col.forEach((card, k) => {
        pos[card.id] = { x: colX(c), y, z: 300 + k, up: card.up, pile: 'tableau', top: k === col.length - 1, movable: card.up && L.source(st, { pile: 'tableau', index: c, card: k }).length > 0, from: { pile: 'tableau', index: c, card: k } };
        bottom = Math.max(bottom, y + lay.ch);
        y += card.up ? f.up : f.down;
      });
    });
    lay.bottom = bottom;
    return pos;
  }

  // ── Zeichnen ───────────────────────────────────────────────────────────────
  let lastPos = null;
  function render(prev) {
    if (view !== 'game' || !st) return;
    measure();
    const pos = positions();
    board.style.height = Math.ceil(lay.bottom + lay.pad) + 'px';
    const place = (el, x, y) => { el.style.transform = `translate3d(${x}px,${y}px,0)`; };
    place(slots.stock, colX(0), lay.pad); place(slots.waste, colX(1), lay.pad);
    for (let i = 0; i < 4; i++) place(slots['f' + i], colX(3 + i), lay.pad);
    for (let i = 0; i < 7; i++) place(slots['t' + i], colX(i), lay.tabY);
    slots.stock.classList.toggle('is-recycle', !st.stock.length && st.waste.length > 0);
    slots.stock.classList.toggle('is-empty', !st.stock.length && !st.waste.length);
    const animate = !!prev && !reduced();
    pos.forEach((p, id) => {
      const el = cards[id], wasUp = el.classList.contains('up');
      if (wasUp !== p.up || !el.dataset.drawn) {
        el.innerHTML = p.up ? faceHtml(id) : BACK;
        el.dataset.drawn = '1';
        el.classList.toggle('up', p.up);
        if (animate && p.up && !wasUp && p.pile === 'tableau') { el.classList.remove('flip'); void el.offsetWidth; el.classList.add('flip'); }
      }
      const old = lastPos && lastPos[id];
      const moved = !old || old.x !== p.x || old.y !== p.y;
      el.classList.toggle('no-anim', !animate);
      el.style.zIndex = animate && moved ? 600 + p.z : p.z;
      if (animate && moved) setTimeout(() => { if (!el.classList.contains('lift')) el.style.zIndex = (lastPos && lastPos[id] ? lastPos[id].z : p.z); }, 240);
      place(el, p.x, p.y);
      el.classList.toggle('gone', !!p.hidden);
      const usable = p.pile === 'stock' ? p.top : p.pile === 'tableau' ? p.movable : p.top;
      el.disabled = !usable;
      el.tabIndex = usable ? 0 : -1;
      el.dataset.pile = p.pile;
      el.setAttribute('aria-label', !p.up ? (p.pile === 'stock' ? 'Vorrat: ' + st.stock.length + ' Karten, ziehen' : 'Verdeckte Karte') : L.name(id));
    });
    lastPos = pos;
    // HUD
    $('score').textContent = fmt(L.score(st));
    $('moves').textContent = st.moves;
    $('time').textContent = fmtTime(save.elapsed);
    $('modeTag').textContent = st.mode === 1 ? '1 Karte' : '3 Karten';
    $('best').textContent = fmt(bestScore(st.mode));
    $('unofficial').classList.toggle('hidden', !(Net.creds() && !save.official));
    $('btnUndo').disabled = busy || !history.length || st.won;
    $('btnHint').disabled = busy || st.won;
    $('btnFinish').classList.toggle('hidden', busy || st.won || !L.finishPlan(st));
  }
  function bestScore(mode) {
    const local = Net.stats(mode).best, remote = remoteStats[mode] ? remoteStats[mode].best || 0 : 0;
    return Math.max(local, remote);
  }

  // ── Hinweise und Meldungen ─────────────────────────────────────────────────
  function message(text, ms) {
    clearTimeout(msgTimer);
    $('msg').textContent = text || '';
    if (text) msgTimer = setTimeout(() => { $('msg').textContent = ''; }, ms || 3500);
  }
  function clearHint() { clearTimeout(hintTimer); board.querySelectorAll('.hint').forEach(el => el.classList.remove('hint')); }
  function showHint() {
    if (!st || st.won || busy) return;
    clearHint();
    const a = L.hint(st);
    if (!a) { message('Kein sinnvoller Zug mehr. Nimm Züge zurück oder starte eine neue Partie.', 5000); sfx('error'); return; }
    if (a.type === 'draw') {
      (st.stock.length ? cards[st.stock[st.stock.length - 1]] : slots.stock).classList.add('hint');
      message(st.stock.length ? 'Zieh eine Karte vom Vorrat.' : 'Hol die Ablage zurück in den Vorrat.');
    } else {
      const ids = L.source(st, a.from);
      ids.forEach(id => cards[id].classList.add('hint'));
      const target = a.to.pile === 'foundation' ? st.foundations[a.to.index] : st.tableau[a.to.index].map(c => c.id);
      const top = target[target.length - 1];
      (top != null ? cards[top] : slots[(a.to.pile === 'foundation' ? 'f' : 't') + a.to.index]).classList.add('hint');
      message(L.name(ids[0]) + (a.to.pile === 'foundation' ? ' auf den Zielstapel' : top != null ? ' auf ' + L.name(top) : ' in die freie Spalte'));
    }
    sfx('pop');
    hintTimer = setTimeout(clearHint, 3200);
  }

  // ── Aktionen ───────────────────────────────────────────────────────────────
  function act(a, opts) {
    if (!st || st.won || (busy && !(opts && opts.auto))) return false;
    let next;
    if (a.type === 'undo') { next = history.length ? history[history.length - 1] : null; }
    else next = L.apply(st, a);
    if (!next) return false;
    tick();
    if (a.type === 'undo') history.pop(); else history.push(st);
    const prev = st;
    st = next;
    save.events.push(a.type === 'undo' ? { type: 'undo' } : JSON.parse(JSON.stringify(a)));
    clearHint();
    persist(); scheduleSync();
    render(prev);
    if (a.type === 'draw') sfx(prev.stock.length ? 'draw' : 'whoosh');
    else if (a.type === 'undo') sfx('flip');
    else if (a.to.pile === 'foundation') { sfx('pop'); buzz(8); }
    else sfx('card');
    if (st.won) onWin();
    return true;
  }
  function from(el) {
    const id = Number(el.dataset.id), p = lastPos && lastPos[id];
    return p ? p.from : null;
  }
  function tapCard(el) {
    if (busy || !st || st.won) return;
    const id = Number(el.dataset.id), p = lastPos[id];
    if (!p) return;
    if (p.pile === 'stock') { act({ type: 'draw' }); return; }
    const a = L.bestMove(st, p.from);
    if (a) { act(a); return; }
    el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope');
    sfx('error');
  }
  function tapStock() { if (!busy && st && !st.won && !st.stock.length && st.waste.length) act({ type: 'draw' }); }

  // ── Ziehen mit Maus/Finger ─────────────────────────────────────────────────
  let drag = null;
  board.addEventListener('pointerdown', e => {
    if (busy || !st || st.won || view !== 'game' || e.button > 0 || !e.isPrimary) return;
    const el = e.target.closest('.so-card');
    if (!el || el.disabled) {
      if (e.target.closest('.so-slot--stock')) { e.preventDefault(); tapStock(); }
      return;
    }
    e.preventDefault();
    const p = lastPos[Number(el.dataset.id)];
    const ids = p.pile === 'stock' ? [] : L.source(st, p.from);
    drag = { el, p, ids, x: e.clientX, y: e.clientY, pid: e.pointerId, moving: false };
    try { board.setPointerCapture(e.pointerId); } catch (_) {}
  });
  board.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moving) {
      if (Math.hypot(dx, dy) < 7 || !drag.ids.length) return;
      drag.moving = true; clearHint();
      drag.ids.forEach((id, i) => { const el = cards[id]; el.classList.add('lift', 'no-anim'); el.style.zIndex = 900 + i; });
      highlightTargets(true);
    }
    drag.dx = dx; drag.dy = dy;
    drag.ids.forEach(id => { const p = lastPos[id]; cards[id].style.transform = `translate3d(${p.x + dx}px,${p.y + dy}px,0) rotate(${Math.max(-4, Math.min(4, dx / 40))}deg)`; });
  });
  function endDrag(e, cancel) {
    if (!drag || (e && e.pointerId !== drag.pid)) return;
    const d = drag; drag = null;
    highlightTargets(false);
    d.ids.forEach(id => cards[id].classList.remove('lift'));
    if (!d.moving) { if (!cancel) tapCard(d.el); return; }
    const target = cancel ? null : dropTarget(d);
    if (!target || !act({ type: 'move', from: d.p.from, to: target })) {
      d.ids.forEach(id => cards[id].classList.remove('no-anim'));
      render(st);   // zurückgleiten
      if (!cancel) sfx('error');
    }
  }
  board.addEventListener('pointerup', e => endDrag(e, false));
  board.addEventListener('pointercancel', e => endDrag(e, true));
  board.addEventListener('lostpointercapture', e => { if (drag && e.pointerId === drag.pid) endDrag(e, false); });
  board.addEventListener('click', e => {   // Tastatur (Enter/Leertaste auf einem Kartenknopf)
    if (e.detail !== 0) return;
    const el = e.target.closest('.so-card');
    if (el && !el.disabled) tapCard(el); else if (e.target.closest('.so-slot--stock')) tapStock();
  });
  slots.stock.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapStock(); } });
  board.addEventListener('contextmenu', e => e.preventDefault());

  function targetsFor(d) {
    const out = [];
    for (let i = 0; i < 4; i++) out.push({ to: { pile: 'foundation', index: i }, x: colX(3 + i), y: lay.pad, h: lay.ch });
    st.tableau.forEach((col, i) => {
      const lastY = col.length ? lastPos[col[col.length - 1].id].y : lay.tabY;
      out.push({ to: { pile: 'tableau', index: i }, x: colX(i), y: lay.tabY, h: lastY - lay.tabY + lay.ch });
    });
    return out.filter(t => L.canMove(st, d.p.from, t.to));
  }
  function dropTarget(d) {
    const x = d.p.x + d.dx, y = d.p.y + d.dy, w = lay.cw, h = lay.ch;
    let best = null, bestArea = 0;
    for (const t of targetsFor(d)) {
      const ox = Math.max(0, Math.min(x + w, t.x + w) - Math.max(x, t.x) + lay.gap * 0.6);
      const oy = Math.max(0, Math.min(y + h, t.y + t.h) - Math.max(y, t.y) + lay.gap * 0.6);
      const area = ox * oy;
      if (area > bestArea) { bestArea = area; best = t.to; }
    }
    return best;
  }
  function highlightTargets(on) {
    board.querySelectorAll('.drop').forEach(el => el.classList.remove('drop'));
    if (!on || !drag) return;
    for (const t of targetsFor(drag)) {
      const pile = t.to.pile === 'foundation' ? st.foundations[t.to.index] : st.tableau[t.to.index].map(c => c.id);
      const top = pile[pile.length - 1];
      (top != null ? cards[top] : slots[(t.to.pile === 'foundation' ? 'f' : 't') + t.to.index]).classList.add('drop');
    }
  }

  // ── Zeit ───────────────────────────────────────────────────────────────────
  function overlayOpen() { return !!document.querySelector('.so-overlay:not(.hidden)'); }
  function running() { return view === 'game' && st && st.moves > 0 && !st.won && !document.hidden && !overlayOpen(); }
  function tick() {
    const now = performance.now();
    if (running()) save.elapsed += Math.min(now - lastTick, 2000);
    lastTick = now;
    if (view === 'game' && save) $('time').textContent = fmtTime(save.elapsed);
  }
  setInterval(tick, 250);
  setInterval(() => { if (view === 'game' && st && st.moves && !st.won) persist(); }, 5000);

  // ── Speichern und Server ───────────────────────────────────────────────────
  function persist() { if (save) { save.updated = Date.now(); Net.writeSave(save); } }
  function fresh(mode, seed) { return { fmt: 1, id: uuid(), seed: seed || randomSeed(), mode, events: [], elapsed: 0, official: false, synced: 0, updated: Date.now() }; }
  function load(s) {
    const r = L.replay(s.seed, s.mode, s.events);
    if (!L.valid(r.state)) throw new Error('Spielstand unvollständig');
    save = s; st = r.state; history = r.history; lastPos = null;
    persist();
  }
  function adopt(g, note) {
    try {
      const s = { fmt: 1, id: g.id, seed: g.seed, mode: g.mode, events: g.events || [], elapsed: g.elapsed || 0, official: true, synced: (g.events || []).length, updated: Date.now() };
      load(s);
      if (view === 'game') render();
      refreshMenu();
      if (note) message(note);
      return true;
    } catch (_) { return false; }
  }
  function scheduleSync(ms) { clearTimeout(syncTimer); if (save && save.official && Net.creds()) syncTimer = setTimeout(sync, ms || 600); }
  async function sync() {
    if (!save || !save.official || !Net.creds() || syncing || save.synced >= save.events.length) return;
    syncing = true;
    const id = save.id, sent = save.events.length;
    try {
      const r = await Net.server.sync(save);
      if (!save || save.id !== id) return;
      if (r.conflict) { adopt(r.game, 'Spielstand aus deinem Konto geladen.'); return; }
      save.synced = Math.min(save.events.length, (r.game.events || []).length || sent);
      if (st.won && r.game.elapsed) save.elapsed = r.game.elapsed;
      persist();
    } catch (e) {
      if (/solitaire: game|Anmeldung/.test(e.message || '')) { save.official = false; persist(); if (view === 'game') render(); }
      else scheduleSync(4000);
    } finally {
      syncing = false;
      if (save && save.official && save.synced < save.events.length) scheduleSync(800);
    }
  }
  // Beim Start / nach Anmeldung: Server-Partie und lokalen Stand zusammenführen.
  async function reconcile() {
    if (!Net.creds()) return;
    let g;
    try { g = (await Net.server.state()).game; } catch (_) { return; }
    if (!g && save.official) { save.official = false; save.synced = 0; persist(); }
    let serverActive = false;
    if (g) { try { serverActive = !L.replay(g.seed, g.mode, g.events).state.won; } catch (_) { return; } }
    if (g && save.id === g.id) {
      const n = Math.min(save.events.length, g.events.length);
      if (!same(save.events.slice(0, n), g.events.slice(0, n)) || g.events.length > save.events.length) adopt(g);
      else { save.synced = g.events.length; save.official = true; persist(); sync(); }
    } else if (serverActive && (!save.events.length || save.official)) adopt(g);
    else if (!save.events.length && !save.official) {
      // Frische, unberührte Partie: gleich als gewertete Partie vom Server holen
      try { const ng = await Net.server.start(save.mode); if (!save.events.length) adopt(ng); } catch (_) {}
    }
    refreshMenu();
    if (view === 'game') render();
  }
  async function loadRemoteStats(mode) {
    if (!Net.creds()) { remoteStats[mode] = null; return null; }
    try { remoteStats[mode] = await Net.server.stats(mode); } catch (_) {}
    return remoteStats[mode];
  }

  // ── Neue Partie, Sieg ──────────────────────────────────────────────────────
  function isRunning() { return !!(save && st && save.events.length && !st.won); }
  async function newGame(mode, sameCards) {
    if (busy) return false;
    if (isRunning() && !sameCards && view === 'game') {
      const ok = UI.confirm ? await UI.confirm({ title: 'Neue Partie?', text: 'Deine laufende Partie endet und zählt als nicht gewonnen.', ok: 'Neue Partie', cancel: 'Weiterspielen' }) : true;
      if (!ok) return false;
    }
    if (isRunning() && sameCards) {
      const ok = UI.confirm ? await UI.confirm({ title: 'Gleiche Karten neu?', text: 'Du beginnst dieselbe Verteilung von vorn.', ok: 'Neu beginnen', cancel: 'Weiterspielen' }) : true;
      if (!ok) return false;
    }
    if (isRunning()) Net.addResult({ id: save.id, mode: st.mode, won: false, score: L.score(st), elapsed: save.elapsed, moves: st.moves, ended: Date.now() });
    busy = true;
    let next = fresh(mode, sameCards ? save.seed : null);
    if (Net.creds() && (!sameCards || save.official)) {
      try {
        if (save.official && save.synced < save.events.length) await Net.server.sync(save).catch(() => {});
        const g = await Net.server.start(mode, sameCards ? save.id : null);
        if (g && g.id) next = { fmt: 1, id: g.id, seed: g.seed, mode: g.mode, events: [], elapsed: 0, official: true, synced: 0, updated: Date.now() };
      } catch (_) { message('Ohne Verbindung gestartet – diese Partie wird nicht gewertet.', 4500); }
    }
    busy = false;
    load(next);
    refreshMenu();
    return true;
  }
  async function onWin() {
    tick();
    Net.addResult({ id: save.id, mode: st.mode, won: true, score: L.score(st), elapsed: save.elapsed, moves: st.moves, ended: Date.now() });
    persist();
    sfx('win'); buzz([30, 40, 60]);
    if (!reduced()) { board.classList.add('so-won'); try { UI.confetti && UI.confetti(90); } catch (_) {} }
    $('winScore').textContent = fmt(L.score(st));
    $('winLine').textContent = fmtTime(save.elapsed) + ' · ' + st.moves + ' Züge · ' + (st.mode === 1 ? '1 Karte' : '3 Karten');
    $('winRecord').textContent = Net.creds() ? (save.official ? 'Wird gewertet …' : 'Diese Partie wird nicht gewertet.') : 'Melde dich an, damit deine Siege in die Bestenliste kommen.';
    setTimeout(() => openOverlay('winDialog'), reduced() ? 50 : 1100);
    if (save.official && Net.creds()) {
      clearTimeout(syncTimer); await sync();
      try {
        const rows = await Net.server.board(st.mode, 'score');
        const me = Net.owner(), i = rows.findIndex(r => String(r.username).toLowerCase() === me);
        $('winRecord').textContent = i >= 0 ? 'Bestenliste: Platz ' + (i + 1) + ' (' + (st.mode === 1 ? '1 Karte' : '3 Karten') + ')' : 'Sieg gewertet – für die Top 25 fehlt noch etwas.';
      } catch (_) { $('winRecord').textContent = 'Sieg gespeichert – die Bestenliste ist gerade nicht erreichbar.'; }
      loadRemoteStats(st.mode);
    }
  }
  async function finish() {
    const plan = L.finishPlan(st);
    if (!plan || busy) return;
    busy = true; render();
    for (const a of plan) {
      if (view !== 'game' || !act(a, { auto: true })) break;
      await new Promise(r => setTimeout(r, reduced() ? 0 : 90));
    }
    busy = false; render();
  }

  // ── Ansichten, Dialoge, Menü ───────────────────────────────────────────────
  function openOverlay(id) { tick(); const el = $(id); el.classList.remove('hidden'); const f = el.querySelector('.so-btn,button'); if (f) setTimeout(() => f.focus(), 30); }
  function closeOverlay(id) { tick(); $(id).classList.add('hidden'); }
  document.querySelectorAll('.so-overlay').forEach(ov => {
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) closeOverlay(ov.id); });
  });
  function showGame() {
    tick();
    view = 'game';
    $('menu').hidden = true; $('play').hidden = false;
    document.body.classList.add('in-game');
    lastPos = null; lastTick = performance.now();
    render();
    try { window.scrollTo(0, 0); } catch (_) {}
  }
  function showMenu() {
    tick(); persist(); clearHint();
    view = 'menu';
    ['menuDialog', 'winDialog'].forEach(id => $(id).classList.add('hidden'));
    board.classList.remove('so-won');
    $('play').hidden = true; $('menu').hidden = false;
    document.body.classList.remove('in-game');
    if (menu) menu.reset();
    refreshMenu();
  }
  function refreshMenu() {
    if (!menu) return;
    const run = isRunning();
    menu.update('smResume', { hidden: !run, sub: run ? (st.mode === 1 ? '1 Karte' : '3 Karten') + ' · ' + fmtTime(save.elapsed) + ' · ' + fmt(L.score(st)) + ' Punkte' : '' });
    menu.update('smEasy', { cls: run ? '' : 'sm-accent' });
  }
  async function startMode(mode) { if (await newGame(mode, false)) showGame(); }
  const ART = '<svg viewBox="0 0 220 130"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round">'
    + '<g transform="rotate(-14 70 70)"><rect x="40" y="22" width="62" height="88" rx="10" fill="#9b6bff"/><path d="M71 48l6 13 14 2-10 9 3 14-13-7-13 7 3-14-10-9 14-2Z" fill="#ffd23f" stroke-width="3"/></g>'
    + '<g class="sm-bob"><rect x="86" y="18" width="62" height="88" rx="10" fill="#fff7ea"/><text x="96" y="46" font-family="Fredoka,sans-serif" font-weight="700" font-size="24" fill="#150f2b" stroke="none">A</text>'
    + '<path d="M117 50c-5 7-16 12-16 21a8 8 0 0 0 13 6l-2 9h10l-2-9a8 8 0 0 0 13-6c0-9-11-14-16-21Z" fill="#150f2b" stroke="none"/></g>'
    + '<g class="sm-bob2" transform="rotate(12 175 75)"><rect x="146" y="32" width="56" height="80" rx="10" fill="#fff7ea"/><text x="155" y="58" font-family="Fredoka,sans-serif" font-weight="700" font-size="22" fill="#e2364b" stroke="none">K</text>'
    + '<path d="M174 92s-15-9-15-19a8 8 0 0 1 15-4 8 8 0 0 1 15 4c0 10-15 19-15 19Z" fill="#e2364b" stroke="none"/></g></g></svg>';
  function mountMenu() {
    if (!window.SpioniroStartMenu) { showGame(); return; }
    menu = window.SpioniroStartMenu.mount({
      into: '#menu', title: 'Solitär', sub: 'Klondike · alle Karten auf die Zielstapel', art: ART, online: false, noLocal: true,
      extras: [
        { id: 'smResume', label: 'Weiterspielen', sub: '', icon: 'play', cls: 'sm-accent', order: 0, onClick: showGame },
        { id: 'smEasy', label: '1 Karte ziehen', sub: 'Neue Partie · entspannt', icon: 'cards', order: 1, onClick: () => startMode(1) },
        { id: 'smClassic', label: '3 Karten ziehen', sub: 'Neue Partie · klassisch', icon: 'solitaire', order: 2, onClick: () => startMode(3) },
        { id: 'smBoard', label: 'Bestenliste & Statistik', sub: '', icon: 'trophy', order: 3, onClick: () => openBoard() },
      ],
    });
  }

  // ── Bestenliste ────────────────────────────────────────────────────────────
  let boardMode = 1, boardSort = 'score', boardReq = 0;
  async function openBoard(mode) {
    boardMode = mode || (st ? st.mode : 1);
    openOverlay('boardDialog');
    renderBoard();
  }
  function seg(id, attr, val) { $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset[attr] === String(val))); }
  async function renderBoard() {
    const req = ++boardReq, mode = boardMode, sort = boardSort;
    seg('boardMode', 'mode', mode); seg('boardSort', 'sort', sort);
    const statTiles = s => {
      const rate = s.games ? Math.round(s.wins / s.games * 100) + ' %' : '–';
      const tiles = [['trophy', 'Siege', fmt(s.wins)], ['cards', 'Partien', fmt(s.games)], ['chart', 'Quote', rate],
        ['crown', 'Rekord', s.best ? fmt(s.best) : '–'], ['timer', 'Schnellster Sieg', s.fastest != null && isFinite(s.fastest) ? fmtTime(s.fastest) : '–'], ['fire', 'Beste Serie', fmt(s.longest)]];
      return tiles.map(([i, l, v]) => `<div class="so-stat">${ic(i)}<b>${esc(v)}</b><small>${esc(l)}</small></div>`).join('');
    };
    $('stats').innerHTML = statTiles(Net.stats(mode, remoteStats[mode] && remoteStats[mode].results));
    $('boardList').innerHTML = '<li class="so-lb-empty">Bestenliste wird geladen …</li>';
    $('boardNote').textContent = Net.creds() ? 'Nur Siege, die der Server Zug für Zug nachgespielt hat. Pro Spieler zählt der beste Sieg.' : 'Melde dich an, damit deine Siege gewertet werden. Ohne Konto zählt nur die Statistik auf diesem Gerät.';
    loadRemoteStats(mode).then(r => { if (r && req === boardReq) $('stats').innerHTML = statTiles(Net.stats(mode, r.results)); });
    try {
      const rows = await Net.server.board(mode, sort);
      if (req !== boardReq) return;
      const me = Net.owner();
      $('boardList').innerHTML = rows.length ? rows.map((r, i) => {
        const val = sort === 'time' ? fmtTime(r.elapsed) : sort === 'moves' ? fmt(r.moves) + ' Züge' : fmt(r.score);
        const sub = sort === 'score' ? fmtTime(r.elapsed) + ' · ' + r.moves + ' Züge' : fmt(r.score) + ' Punkte';
        return `<li class="so-lb-row${String(r.username).toLowerCase() === me ? ' me' : ''}"><span class="so-lb-rank r${i + 1}">${i + 1}</span><span class="so-lb-name">${esc(r.username)}<small>${esc(sub)}</small></span><b class="so-lb-val">${esc(val)}</b></li>`;
      }).join('') : '<li class="so-lb-empty">Noch keine gewerteten Siege – sei die oder der Erste!</li>';
    } catch (_) { if (req === boardReq) $('boardList').innerHTML = '<li class="so-lb-empty">Bestenliste gerade nicht erreichbar.</li>'; }
  }
  $('boardMode').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) { boardMode = Number(b.dataset.mode); renderBoard(); } });
  $('boardSort').addEventListener('click', e => { const b = e.target.closest('[data-sort]'); if (b) { boardSort = b.dataset.sort; renderBoard(); } });

  // ── Knöpfe und Tasten ──────────────────────────────────────────────────────
  $('btnUndo').addEventListener('click', () => act({ type: 'undo' }));
  $('btnHint').addEventListener('click', showHint);
  $('btnFinish').addEventListener('click', finish);
  $('btnBoard').addEventListener('click', () => openBoard());
  $('btnMenu').addEventListener('click', () => {
    const run = isRunning();
    $('menuInfo').textContent = view === 'game' && st ? (st.mode === 1 ? '1 Karte' : '3 Karten') + ' · ' + fmtTime(save.elapsed) + ' · ' + st.moves + ' Züge' + (save.official ? ' · gewertet' : '') : 'Klondike mit 1 oder 3 Karten.';
    $('mResume').hidden = view !== 'game';
    $('mNew').hidden = $('mRestart').hidden = view !== 'game';
    $('mRestart').disabled = !run;
    $('mHome').hidden = view !== 'game';
    openOverlay('menuDialog');
  });
  $('mResume').addEventListener('click', () => closeOverlay('menuDialog'));
  $('mNew').addEventListener('click', async () => { closeOverlay('menuDialog'); if (await newGame(st.mode, false)) showGame(); });
  $('mRestart').addEventListener('click', async () => { closeOverlay('menuDialog'); if (await newGame(st.mode, true)) showGame(); });
  $('mHome').addEventListener('click', showMenu);
  $('winNew').addEventListener('click', async () => { closeOverlay('winDialog'); board.classList.remove('so-won'); if (await newGame(st.mode, false)) showGame(); });
  $('winView').addEventListener('click', () => closeOverlay('winDialog'));
  $('winHome').addEventListener('click', showMenu);
  // Zurück: im Spiel zum Startmenü (Partie ist gespeichert), im Menü zur Startseite
  $('backLink').addEventListener('click', e => { if (view !== 'game') return; e.preventDefault(); showMenu(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const ov = document.querySelector('.so-overlay:not(.hidden)'); if (ov) { closeOverlay(ov.id); return; } }
    if (view !== 'game' || overlayOpen() || e.target.closest('input,textarea,select')) return;
    const k = e.key.toLowerCase();
    if (k === ' ' && !e.target.closest('button')) { e.preventDefault(); if (st.stock.length || st.waste.length) act({ type: 'draw' }); }
    else if (k === 'z') { e.preventDefault(); act({ type: 'undo' }); }
    else if (k === 'h') showHint();
  });
  document.addEventListener('visibilitychange', () => { tick(); persist(); if (!document.hidden) reconcile(); });
  window.addEventListener('pagehide', () => { tick(); persist(); });
  window.addEventListener('online', () => { scheduleSync(); reconcile(); });
  let resizeRaf = 0;
  const onResize = () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { lastPos = null; render(); }); };
  window.addEventListener('resize', onResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

  // ── Start ──────────────────────────────────────────────────────────────────
  function boot() {
    const s = Net.readSave();
    try { if (s) load(s); else load(fresh(1)); } catch (_) { load(fresh(1)); }
    refreshMenu();
  }
  boot();
  mountMenu();
  refreshMenu();
  lastTick = performance.now();
  reconcile();
  let lastOwner = Net.owner();
  if (window.SpioniroAccount && window.SpioniroAccount.onChange) window.SpioniroAccount.onChange(() => {
    const o = Net.owner(); if (o === lastOwner) return;
    lastOwner = o; remoteStats = { 1: null, 3: null };
    boot(); showMenu(); reconcile();
  });

  // Test-Hook (Playwright)
  window.SolitaireGame = {
    get state() { return st && JSON.parse(JSON.stringify(st)); }, get save() { return save && JSON.parse(JSON.stringify(save)); },
    get view() { return view; }, act, showGame, showMenu, newGame, layout: () => Object.assign({}, lay),
  };
})();
