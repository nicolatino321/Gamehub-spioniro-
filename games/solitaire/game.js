(function () {
  'use strict';
  const E = window.SolitaireEngine, Store = window.SolitaireStore, Net = window.SolitaireNet, UI = window.SpioniroUI;
  const $ = id => document.getElementById(id), board = $('board'), cardLayer = $('cards');
  const icons = n => window.SpioniroIcons?.svg(n) || '';
  const fmtTime = ms => { const s = Math.floor(ms / 1000); return (Math.floor(s / 60)).toString().padStart(2, '0') + ':' + (s % 60).toString().padStart(2, '0'); };
  const names = ['Pik', 'Herz', 'Kreuz', 'Karo'], ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K'];
  const paths = ['M12 2C9 7 2 10 3 15c1 4 6 4 9 0-1 5-4 7-4 7h8s-3-2-4-7c3 4 8 4 9 0C22 10 15 7 12 2Z', 'M12 21S2 15 2 8c0-6 8-7 10-1 2-6 10-5 10 1 0 7-10 13-10 13Z', 'M12 3a4 4 0 0 0-3 7c-6-3-10 6-5 8 3 2 6 0 8-3-1 5-4 7-4 7h8s-3-2-4-7c2 3 5 5 8 3 5-2 1-11-5-8a4 4 0 0 0-3-7Z', 'M12 1 22 12 12 23 2 12Z'];
  const pip = s => '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="' + paths[s] + '"/></svg>';
  function royal(r, s) {
    const crown = r === 13 ? '<path d="m14 25-3-17 10 7 9-12 9 12 10-7-3 17Z" fill="#d9ad48"/>' : r === 12 ? '<path d="m13 25 4-16 13 7L43 9l4 16Z" fill="#d9ad48"/><circle cx="30" cy="7" r="4" fill="#edbd53"/>' : '<path d="M13 26Q12 5 37 8l10 14-15-4-19 8Z" fill="currentColor"/><path d="M40 15Q57-1 50 0Q37 0 37 13" fill="#d9ad48"/>';
    return '<svg class="royal" viewBox="0 0 60 90" aria-hidden="true"><rect x="2" y="2" width="56" height="86" rx="25" fill="currentColor" opacity=".07"/><path d="M8 87V68q2-15 22-16 20 1 22 16v19Z" fill="currentColor"/><path d="m19 59 11 14 11-14-3 28H22Z" fill="#d9ad48"/><rect x="24" y="42" width="12" height="17" rx="4" fill="#e5bb9a"/><ellipse cx="30" cy="35" rx="16" ry="20" fill="#efc9a5"/><path d="M14 30q-2 12 4 20l-7 9Q6 38 14 23m32 7q2 12-4 20l7 9q5-21-3-36" fill="#45314e"/>' + crown + '<path d="M23 34h2m10 0h2" stroke="#33243d" stroke-width="2.5" stroke-linecap="round"/><path d="M26 43q4 3 8 0" fill="none" stroke="#ab6a61" stroke-width="1.8" stroke-linecap="round"/>' + (r === 13 ? '<path d="M19 43q11 21 22 0l-3 18-8 7-8-7Z" fill="#45314e"/>' : '') + '<g transform="translate(24 73) scale(.5)"><path d="' + paths[s] + '" fill="#fff7ea"/></g></svg>';
  }
  function face(id) {
    const r = E.rank(id), s = E.suit(id), corner = '<span class="corner">' + ranks[r - 1] + pip(s) + '</span>', bottom = corner.replace('corner', 'corner bottom');
    let center;
    if (r === 1) center = '<span class="ace">' + pip(s) + '</span>';
    else if (r > 10) center = royal(r, s);
    else center = '<span class="pip-field">' + Array.from({ length: r }, (_, i) => pip(s).replace('<svg', '<svg class="' + (r % 2 && i === r - 1 ? 'single' : '') + '"')).join('') + '</span>';
    return corner + center + bottom;
  }
  function back() { return '<span class="back-emblem"><svg viewBox="0 0 60 70" aria-hidden="true"><path d="m30 2 27 33-27 33L3 35Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M30 15C23 26 12 31 16 40c3 6 10 4 14-1-1 8-6 13-6 13h12s-5-5-6-13c4 5 11 7 14 1 4-9-7-14-14-25Z" fill="currentColor"/></svg></span>'; }
  function currentOwner() { return Net.creds()?.p_username.toLowerCase() || null; }
  let owner = currentOwner(), save, st, history = [], selected = null, drag = null, busy = false, syncBusy = false, syncTimer = 0, epoch = 0, lastTick = performance.now(), statsMode = 1, cloudCandidate = null, conflictSource = 'server';
  const nodes = new Map(), slots = [], layout = { cw: 100, ch: 140, gap: 10, start: 180, step: 28, down: 15 };
  let liveAnimations = [], hintTimer = 0, confirming = false;
  function message(text) { $('message').textContent = text; }
  function seed() { const a = new Uint32Array(1); crypto.getRandomValues(a); return 1 + a[0] % 2147483646; }
  function localSave(mode, initialSeed) { return { fmt: 1, id: crypto.randomUUID(), seed: initialSeed || seed(), mode, events: [], elapsed: 0, paused: false, official: false, synced: 0, updated: Date.now() }; }
  function persist() {
    if (!save) return;
    save.updated = Date.now();
    const ok = Store.write(owner, save);
    $('saveStatus').textContent = !ok ? 'Speicher voll – bitte Seite geöffnet lassen' : save.official ? 'Lokal gesichert · Synchronisierung …' : owner ? 'Lokal gespeichert · freie Partie' : 'Lokal gespeichert';
  }
  function restore(s) {
    const replay = E.replay(s.seed, s.mode, s.events);
    if (!E.valid(replay.state)) throw new Error('Unvollständiges Kartendeck');
    save = s; st = replay.state; history = replay.history; selected = null; lastTick = performance.now();
    render(); persist();
  }
  function loadLocal() {
    try { const s = Store.read(owner); if (s) { restore(s); return; } } catch (_) {
      try { localStorage.setItem(Store.key(owner) + ':recovery:' + Date.now(), localStorage.getItem(Store.key(owner))); } catch (_) {}
      message('Der beschädigte Spielstand wurde für die Wiederherstellung gesichert.');
    }
    restore(localSave(1));
  }
  function makeSlots() {
    const parent = $('slots');
    function slot(pile, index, label, content) {
      const el = document.createElement('button'); el.className = 'sol-slot ' + pile;
      el.dataset.pile = pile; el.dataset.index = index; el.setAttribute('aria-label', label);
      el.innerHTML = content || ''; parent.appendChild(el); slots.push(el);
    }
    slot('stock', 0, 'Karten nachziehen oder Vorrat erneut durchlaufen', icons('refresh'));
    slot('waste', 0, 'Ablagestapel', '<span class="slot-label">ABLAGE</span>');
    for (let i = 0; i < 4; i++) slot('foundation', i, names[i] + '-Zielstapel', pip(i) + '<span class="slot-label">' + names[i].toUpperCase() + '</span>');
    for (let i = 0; i < 7; i++) slot('tableau', i, 'Spielspalte ' + (i + 1), '<span aria-hidden="true">K</span>');
    for (let id = 0; id < 52; id++) {
      const el = document.createElement('button'); el.className = 'sol-card'; el.dataset.id = id; el.type = 'button'; cardLayer.appendChild(el); nodes.set(id, el);
    }
  }
  function measure() {
    const w = board.clientWidth, small = w < 600, landscape = innerHeight < 540 && innerWidth > innerHeight;
    layout.gap = small ? 5 : 15;
    layout.cw = Math.min(112, (w - layout.gap * 6) / 7);
    if (landscape) layout.cw = Math.min(layout.cw, 65);
    layout.ch = layout.cw * 1.42;
    layout.pitch = (w - layout.cw) / 6;
    layout.start = layout.ch + (small ? 27 : 38);
    const units = Math.max(1, ...st.tableau.map(p => p.reduce((n, c, i) => n + (i === p.length - 1 ? 0 : c.up ? 1 : .52), 0)));
    const available = Math.max(145, innerHeight - board.getBoundingClientRect().top - (landscape ? 88 : 160) - layout.start - layout.ch);
    layout.step = Math.max(small ? 19 : 23, Math.min(small ? 27 : 33, available / units));
    layout.down = Math.max(10, layout.step * .52);
    board.style.setProperty('--cw', layout.cw + 'px'); board.style.setProperty('--ch', layout.ch + 'px');
  }
  function positions() {
    const pos = new Map(), { cw, ch, pitch, start, step, down } = layout;
    st.stock.forEach((id, i) => pos.set(id, { x: Math.min(i, 2) * .6, y: -Math.min(i, 2) * .5, z: i, up: false, pile: 'stock', index: 0, accessible: i === st.stock.length - 1, buried: i < st.stock.length - 3 }));
    st.waste.forEach((id, i) => {
      const visible = Math.min(3, st.waste.length), offset = Math.max(0, i - st.waste.length + visible);
      pos.set(id, { x: pitch + offset * cw * .21, y: 0, z: 60 + i, up: true, pile: 'waste', index: 0, accessible: i === st.waste.length - 1, buried: i < st.waste.length - 3 });
    });
    st.foundations.forEach((p, index) => p.forEach((id, i) => pos.set(id, { x: pitch * (index + 3), y: 0, z: i, up: true, pile: 'foundation', index, accessible: i === p.length - 1, buried: i < p.length - 1 })));
    let maxY = start + ch;
    st.tableau.forEach((col, index) => { let y = start; col.forEach((c, card) => { pos.set(c.id, { x: pitch * index, y, z: 100 + card, up: c.up, pile: 'tableau', index, card, accessible: c.up, covered: c.up && card < col.length - 1 }); maxY = Math.max(maxY, y + ch); y += c.up ? step : down; }); });
    board.style.height = Math.max(maxY + 5, start + ch + (innerHeight < 540 ? 20 : 135)) + 'px';
    return pos;
  }
  function reduced() { return UI?.reducedMotion(); }
  function render(animate = false, previous = null) {
    liveAnimations.forEach(a => a.cancel()); liveAnimations = [];
    const old = new Map(); if (animate && !reduced()) nodes.forEach((el, id) => old.set(id, el.getBoundingClientRect()));
    measure(); const pos = positions();
    slots.forEach(el => {
      const p = el.dataset.pile, i = +el.dataset.index, col = p === 'stock' ? 0 : p === 'waste' ? 1 : p === 'foundation' ? i + 3 : i;
      el.style.left = col * layout.pitch + 'px'; el.style.top = (p === 'tableau' ? layout.start : 0) + 'px';
      el.disabled = p === 'waste' || p === 'stock' && !st.stock.length && !st.waste.length;
      el.classList.toggle('can-drop', !!selected && E.canMove(st, selected, { pile: p, index: i }));
    });
    pos.forEach((p, id) => {
      const el = nodes.get(id), wasBack = el.classList.contains('back-card'), backCard = !p.up;
      if (!el.dataset.ready || wasBack !== backCard) { el.innerHTML = backCard ? back() : face(id); el.dataset.ready = '1'; }
      el.className = 'sol-card' + (backCard ? ' back-card' : E.red(id) ? ' red' : '');
      el.classList.toggle('covered', !!p.covered);
      el.classList.toggle('buried', !!p.buried);
      el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.zIndex = p.z;
      el.dataset.pile = p.pile; el.dataset.index = p.index; el.dataset.card = p.card ?? '';
      el.disabled = !p.accessible;
      el.tabIndex = el.disabled ? -1 : 0;
      el.setAttribute('aria-label', backCard ? p.pile === 'stock' ? 'Vorrat: ' + st.stock.length + ' Karten. Nachziehen' : 'Verdeckte Karte' : names[E.suit(id)] + ' ' + ranks[E.rank(id) - 1]);
      el.setAttribute('aria-pressed', String(!!selected && E.source(st, selected).includes(id)));
      if (selected && E.source(st, selected).includes(id)) el.classList.add('selected');
      if (old.has(id)) {
        const a = old.get(id), b = el.getBoundingClientRect(), flipped = wasBack && !backCard;
        const origin = { transform: 'translate(' + (a.x - b.x) + 'px,' + (a.y - b.y) + 'px)' + (flipped ? ' rotateY(85deg)' : '') };
        if (a.x !== b.x || a.y !== b.y || flipped) liveAnimations.push(el.animate([origin, { transform: 'none' }], { duration: flipped ? 220 : 180, easing: 'cubic-bezier(.2,.8,.2,1)' }));
      }
    });
    $('score').textContent = E.score(st); $('moves').textContent = st.moves; $('time').textContent = fmtTime(save.elapsed);
    $('modeBadge').textContent = st.mode === 1 ? '1 Karte' : '3 Karten';
    $('passes').textContent = 'Durchlauf ' + (st.passes + 1) + ' · unbegrenzt';
    $('undoBtn').disabled = !history.length || st.won || busy;
    $('hintBtn').disabled = st.won || busy;
    $('finishBtn').hidden = busy || !E.finishPlan(st);
    board.classList.toggle('is-paused', !!save.paused || !!document.querySelector('dialog[open]'));
    if (previous && previous.revealed.length < st.revealed.length) UI?.sfx('flip');
  }
  function tick() {
    const now = performance.now(), diff = now - lastTick; lastTick = now;
    if (save && st.moves > 0 && !st.won && !save.paused && !confirming && !document.hidden && !document.querySelector('dialog[open]')) save.elapsed += Math.min(diff, 2000);
    $('time').textContent = fmtTime(save.elapsed);
  }
  function act(a, allowBusy = false) {
    if ((busy && !allowBusy) || confirming || save.paused || document.querySelector('dialog[open]') || document.hidden || save.events.length >= 12000) return false;
    tick(); const prev = st;
    if (a.type === 'undo') { if (!history.length || st.won) return false; st = history.pop(); }
    else { const next = E.apply(st, a); if (!next) return false; history.push(st); st = next; }
    save.events.push(E.clone(a)); selected = null;
    clearHints(); render(true, prev); persist(); scheduleSync();
    UI?.sfx(a.type === 'draw' ? 'draw' : 'card');
    if (st.won) win();
    return true;
  }
  function win() {
    Store.result(owner, save, st, E);
    $('winScore').textContent = E.score(st) + ' Punkte';
    $('winSummary').textContent = fmtTime(save.elapsed) + ' · ' + st.moves + ' Züge · ' + (st.mode === 1 ? 'Einfach (1 Karte)' : 'Klassisch (3 Karten)');
    const stats = Store.stats(owner, st.mode);
    $('winRecord').textContent = 'Dein persönlicher Rekord: ' + stats.best + ' Punkte';
    UI?.sfx('win'); if (!reduced()) UI?.confetti(65);
    openDialog('winDialog');
  }
  function fromEl(el) { return { pile: el.dataset.pile, index: +el.dataset.index, ...(el.dataset.pile === 'tableau' ? { card: +el.dataset.card } : {}) }; }
  function auto(from, foundationOnly = false) {
    let options = E.legalMoves(st).filter(a => JSON.stringify(a.from) === JSON.stringify(from));
    if (foundationOnly) options = options.filter(a => a.to.pile === 'foundation');
    options.sort((a, b) => (b.to.pile === 'foundation') - (a.to.pile === 'foundation'));
    // Einen König nicht ohne Nutzen zwischen zwei leeren Spalten hin- und herschieben.
    options = options.filter(a => !(from.pile === 'tableau' && from.card === 0 && a.to.pile === 'tableau' && !st.tableau[a.to.index].length));
    return options.length ? act(options[0]) : false;
  }
  function tap(el) {
    if (busy || save.paused) return;
    if (el.dataset.pile === 'stock') { act({ type: 'draw' }); return; }
    const to = { pile: el.dataset.pile, index: +el.dataset.index };
    if (selected && E.canMove(st, selected, to)) { act({ type: 'move', from: selected, to }); return; }
    if (!el.classList.contains('sol-card') || el.disabled) { selected = null; render(); return; }
    const from = fromEl(el);
    if (selected && JSON.stringify(selected) === JSON.stringify(from)) { selected = null; render(); return; }
    if (auto(from)) return;
    selected = from; render(); message('Karte ausgewählt. Tippe auf einen passenden Ablageplatz.');
  }
  function clearHints() { clearTimeout(hintTimer); document.querySelectorAll('.is-hint').forEach(el => el.classList.remove('is-hint')); }
  function showHint() {
    clearHints(); const a = E.hint(st);
    if (!a) { message('Aktuell kein sinnvoller Zug mehr. Du kannst Züge zurücknehmen oder eine neue Partie starten.'); return; }
    if (a.type === 'draw') { slots[0].classList.add('is-hint'); message(st.stock.length ? 'Ziehe weitere Karten vom Vorrat.' : 'Drehe die Ablage um und durchlaufe den Vorrat erneut.'); }
    else {
      const id = E.source(st, a.from)[0]; nodes.get(id).classList.add('is-hint');
      slots.find(el => el.dataset.pile === a.to.pile && +el.dataset.index === a.to.index)?.classList.add('is-hint');
      message(names[E.suit(id)] + ' ' + ranks[E.rank(id) - 1] + ' → ' + (a.to.pile === 'foundation' ? names[a.to.index] + '-Zielstapel' : 'Spalte ' + (a.to.index + 1)));
    }
    hintTimer = setTimeout(clearHints, 4000);
  }
  function cancelDrag() {
    if (!drag) return;
    drag.ghost?.remove(); nodes.forEach(el => el.classList.remove('dragging')); slots.forEach(el => el.classList.remove('can-drop'));
    try { board.releasePointerCapture(drag.pointer); } catch (_) {} drag = null;
  }
  board.addEventListener('pointerdown', e => {
    if (busy || save.paused || !e.isPrimary || e.button !== 0 || document.querySelector('dialog[open]')) return;
    const el = e.target.closest('.sol-card,.sol-slot'); if (!el || el.disabled) return;
    e.preventDefault(); tick(); liveAnimations.forEach(a => a.cancel());
    drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, el, from: fromEl(el), moving: false };
    board.setPointerCapture(e.pointerId);
  });
  board.addEventListener('pointermove', e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    e.preventDefault();
    if (!drag.moving && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 7) {
      const cards = E.source(st, drag.from); if (!cards.length || drag.from.pile === 'stock') return;
      drag.moving = true; selected = drag.from;
      const rect = drag.el.getBoundingClientRect(); drag.offsetX = drag.x - rect.x; drag.offsetY = drag.y - rect.y;
      const ghost = document.createElement('div'); ghost.className = 'sol-ghost';
      ghost.style.setProperty('--cw', layout.cw + 'px'); ghost.style.setProperty('--ch', layout.ch + 'px');
      cards.forEach((id, i) => { const copy = nodes.get(id).cloneNode(true); copy.removeAttribute('id'); copy.style.left = '0'; copy.style.top = i * layout.step + 'px'; copy.style.zIndex = i; copy.classList.remove('selected', 'is-hint'); ghost.appendChild(copy); nodes.get(id).classList.add('dragging'); });
      document.body.appendChild(ghost); drag.ghost = ghost;
      slots.forEach(el => el.classList.toggle('can-drop', E.canMove(st, drag.from, { pile: el.dataset.pile, index: +el.dataset.index })));
    }
    if (drag.ghost) drag.ghost.style.transform = 'translate3d(' + (e.clientX - drag.offsetX) + 'px,' + (e.clientY - drag.offsetY - 5) + 'px,0) rotate(2deg)';
  });
  board.addEventListener('pointerup', e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const d = drag;
    let target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sol-card,.sol-slot');
    if (d.moving && target && E.source(st, d.from).includes(+target.dataset.id)) target = null;
    cancelDrag();
    if (!d.moving) tap(d.el);
    else if (!target || !act({ type: 'move', from: d.from, to: { pile: target.dataset.pile, index: +target.dataset.index } })) { selected = null; render(); message('Hier passt die Karte nicht. Versuche eine andere Spalte.'); }
  });
  board.addEventListener('pointercancel', () => { cancelDrag(); selected = null; render(); });
  board.addEventListener('lostpointercapture', () => { if (drag) { cancelDrag(); render(); } });
  board.addEventListener('click', e => { if (e.detail === 0) { const el = e.target.closest('.sol-card,.sol-slot'); if (el) tap(el); } });
  board.addEventListener('dblclick', e => { const el = e.target.closest('.sol-card'); if (el && !el.disabled && !save.paused) auto(fromEl(el), true); });
  board.addEventListener('contextmenu', e => e.preventDefault());
  function openDialog(id) { tick(); cancelDrag(); selected = null; $(id).showModal(); render(); persist(); }
  function closeDialog(el) { el.close(); lastTick = performance.now(); render(); }
  document.querySelectorAll('[data-close]').forEach(el => el.onclick = () => closeDialog(el.closest('dialog')));
  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('cancel', e => { e.preventDefault(); if (d.id === 'conflictDialog') return; if (d.id === 'pauseDialog') resume(); else closeDialog(d); });
    d.addEventListener('close', () => { lastTick = performance.now(); render(); });
  });
  function pause() { if (!save.paused) { tick(); save.paused = true; } if (!$('pauseDialog').open) openDialog('pauseDialog'); scheduleSync(); }
  function resume() { save.paused = false; closeDialog($('pauseDialog')); persist(); scheduleSync(); }
  async function newGame(mode = st.mode, restart = false) {
    if (busy || confirming) return;
    const previousDialog = document.querySelector('dialog[open]');
    if (previousDialog) closeDialog(previousDialog);
    if (save.events.length && !st.won) {
      tick(); confirming = true;
      const ok = await UI.confirm({ title: restart ? 'Verteilung neu starten?' : 'Neue Partie?', text: restart ? 'Du beginnst dieselbe Kartenverteilung von vorn. Dein aktueller Fortschritt wird ersetzt.' : 'Deine laufende Partie wird beendet und durch eine neue ersetzt.', ok: restart ? 'Neu starten' : 'Neue Partie', cancel: 'Weiterspielen' });
      confirming = false; lastTick = performance.now();
      if (!ok) { if (previousDialog) openDialog(previousDialog.id); return; }
    }
    tick(); busy = true; epoch++; cancelDrag();
    const old = save, oldState = st, oldOwner = owner, oldEpoch = epoch;
    let next = localSave(mode, restart ? old.seed : null);
    try {
      if (Net.creds() && (!restart || old.official)) {
        if (old.official) await Net.sync(E.clone(old));
        next = await Net.start(mode, restart ? old.id : null);
      }
    } catch (_) { message('Ohne Verbindung gestartet. Diese Partie wird lokal gespeichert.'); }
    if (epoch !== oldEpoch || owner !== oldOwner) { busy = false; return; }
    if (old.events.length) Store.result(owner, old, oldState, E);
    document.querySelectorAll('dialog[open]').forEach(d => d.close()); busy = false;
    restore(next); message(restart ? 'Gleiche Karten, neuer Anfang. Viel Erfolg!' : 'Neue Karten, neue Möglichkeiten. Viel Erfolg!');
  }
  function scheduleSync() { clearTimeout(syncTimer); if (save.official) syncTimer = setTimeout(sync, 650); }
  function askConflict(remote, source = 'server') {
    if ($('conflictDialog').open) return;
    cloudCandidate = remote; conflictSource = source;
    openDialog('conflictDialog');
  }
  async function sync() {
    if (!save.official || !Net.creds() || syncBusy || $('conflictDialog').open) return;
    syncBusy = true;
    const pending = E.clone(save), token = epoch, account = owner;
    try {
      const reply = await Net.sync(pending);
      if (token !== epoch || account !== owner || pending.id !== save.id) return;
      if (reply.conflict) { askConflict(reply.game); return; }
      save.synced = Math.max(save.synced || 0, reply.game.events.length);
      if (!st.won) save.elapsed = Math.max(save.elapsed, reply.game.elapsed);
      Store.write(owner, save); $('saveStatus').textContent = 'Lokal & im Konto gespeichert';
      if (save.events.length > save.synced) scheduleSync();
    } catch (_) { if (token === epoch) $('saveStatus').textContent = 'Lokal gespeichert · Online-Abgleich ausstehend'; }
    finally { syncBusy = false; }
  }
  async function reconcile() {
    if (!Net.creds()) return;
    const token = epoch, startId = save.id;
    try {
      const reply = await Net.state(); if (token !== epoch || save.id !== startId) return;
      const remote = reply.game, relation = Store.relation(save, remote);
      if (relation === 'conflict') askConflict(remote);
      else if (relation === 'remote') {
        if (save.id === remote.id && save.events.length === remote.events.length) {
          save.synced = remote.events.length; save.elapsed = Math.max(save.elapsed, remote.elapsed); persist(); sync();
        } else { restore(remote); if (save.paused) pause(); }
      }
      else if (save.official) sync();
      else if (!save.events.length) {
        const next = await Net.start(st.mode); if (token === epoch && save.id === startId && !save.events.length) restore(next);
        else message('Deine lokale Partie bleibt erhalten. Online-Spiel ist über „Neues Spiel“ verfügbar.');
      }
    } catch (_) { $('saveStatus').textContent = 'Lokal gespeichert · Online-Abgleich ausstehend'; }
  }
  $('useCloud').onclick = () => {
    try {
      const candidate = cloudCandidate; E.replay(candidate.seed, candidate.mode, candidate.events);
      localStorage.setItem(Store.key(owner) + ':backup:' + save.id + ':' + Date.now(), JSON.stringify(save));
      epoch++; closeDialog($('conflictDialog')); restore(candidate); cloudCandidate = null;
      if (save.paused) pause();
    } catch (_) { message('Der Online-Stand konnte nicht geladen werden. Dein lokaler Stand bleibt erhalten.'); }
  };
  $('keepLocal').onclick = () => {
    // Bewahre den abweichenden Verlauf als freie Partie, damit der Serverstand bestehen bleibt.
    localStorage.setItem(Store.key(owner) + ':backup:' + cloudCandidate.id + ':' + Date.now(), JSON.stringify(cloudCandidate));
    if (conflictSource === 'server') { save.official = false; save.synced = 0; }
    else { save.id = crypto.randomUUID(); save.official = false; save.synced = 0; }
    epoch++; cloudCandidate = null; closeDialog($('conflictDialog')); persist();
    message('Lokale Partie fortgesetzt. Beide bisherigen Spielstände sind zusätzlich lokal gesichert.');
  };
  async function showStats(mode) {
    statsMode = mode;
    document.querySelectorAll('[data-stats-mode]').forEach(el => el.classList.toggle('is-on', +el.dataset.statsMode === mode));
    const active = save.events.length && !st.won ? { id: save.id, mode: st.mode, won: false, active: true, score: E.score(st), elapsed: save.elapsed, ended: Date.now() } : null;
    let s = Store.stats(owner, mode, localStorage, [], active); renderStats(s);
    const account = owner;
    if (Net.creds()) try { const online = await Net.stats(mode); if (statsMode === mode && owner === account) { s = Store.stats(owner, mode, localStorage, online.results || [], active); renderStats(s); } } catch (_) {}
    loadBoard();
  }
  function renderStats(s) {
    const values = [['Partien', s.games], ['Gewonnen', s.wins], ['Gewinnquote', (s.games ? Math.round(s.wins / s.games * 100) : 0) + ' %'], ['Rekord', s.best], ['Schnellster Sieg', s.fastest == null ? '–' : fmtTime(s.fastest)], ['Ø Spieldauer', fmtTime(s.average || 0)], ['Gewinnserie', s.streak], ['Längste Serie', s.longest]];
    $('statsBody').replaceChildren(...values.map(([label, value]) => { const el = document.createElement('div'); el.className = 'sol-stat'; const b = document.createElement('b'), span = document.createElement('span'); b.textContent = value; span.textContent = label; el.append(span, b); return el; }));
  }
  let boardRequest = 0;
  async function loadBoard() {
    const request = ++boardRequest; $('leaderboard').textContent = 'Bestenliste wird geladen …';
    try {
      const rows = await Net.board(statsMode, $('boardSort').value); if (request !== boardRequest) return;
      $('leaderboard').replaceChildren();
      if (!rows.length) $('leaderboard').textContent = 'Noch keine gewonnenen Partien. Sei der Erste!';
      rows.forEach((row, i) => { const el = document.createElement('div'); el.className = 'sol-lb-row'; const rank = document.createElement('b'), name = document.createElement('span'), value = document.createElement('b'), meta = document.createElement('small'); rank.textContent = i + 1; name.textContent = row.username; value.textContent = $('boardSort').value === 'time' ? fmtTime(row.elapsed) : $('boardSort').value === 'moves' ? row.moves + ' Züge' : row.score + ' Pkt.'; meta.textContent = fmtTime(row.elapsed); el.append(rank, name, value, meta); $('leaderboard').appendChild(el); });
    } catch (_) { if (request === boardRequest) $('leaderboard').textContent = 'Bestenliste derzeit nicht erreichbar. Deine Partie wird lokal gespeichert.'; }
  }
  $('newBtn').onclick = () => newGame(); $('winNew').onclick = () => newGame(); $('restartBtn').onclick = () => newGame(st.mode, true);
  $('undoBtn').onclick = () => act({ type: 'undo' }); $('hintBtn').onclick = showHint;
  $('pauseBtn').onclick = pause; $('resumeBtn').onclick = resume;
  $('settingsBtn').onclick = () => { document.querySelectorAll('[data-mode]').forEach(el => el.classList.toggle('is-on', +el.dataset.mode === st.mode)); $('soundOpt').checked = UI.prefs.sound; $('motionOpt').checked = reduced(); openDialog('settingsDialog'); };
  document.querySelectorAll('[data-mode]').forEach(el => el.onclick = () => { if (+el.dataset.mode !== st.mode) newGame(+el.dataset.mode); });
  $('soundOpt').onchange = e => UI.setPref('sound', e.target.checked);
  $('motionOpt').onchange = e => { UI.setPref('motion', e.target.checked ? 'reduced' : 'system'); render(); };
  $('statsBtn').onclick = () => { openDialog('statsDialog'); showStats(st.mode); };
  document.querySelectorAll('[data-stats-mode]').forEach(el => el.onclick = () => showStats(+el.dataset.statsMode)); $('boardSort').onchange = loadBoard;
  $('finishBtn').onclick = async () => {
    const plan = E.finishPlan(st); if (!plan || busy) return; busy = true; const token = epoch; render();
    try { for (const a of plan) { if (token !== epoch || save.paused || document.hidden || document.querySelector('dialog[open]')) break; if (!act(a, true)) break; await new Promise(resolve => setTimeout(resolve, reduced() ? 0 : 110)); } }
    finally { busy = false; render(); }
  };
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,select,textarea') || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); act({ type: 'undo' }); }
    else if (e.key.toLowerCase() === 'h') showHint();
    else if (e.key.toLowerCase() === 'n') act({ type: 'draw' });
    else if (e.key === 'Escape') { selected = null; pause(); }
  });
  document.addEventListener('visibilitychange', () => { tick(); cancelDrag(); persist(); if (document.hidden && !st.won) pause(); else reconcile(); });
  window.addEventListener('pagehide', () => { tick(); persist(); });
  window.addEventListener('online', reconcile);
  window.addEventListener('storage', e => {
    if (e.key !== Store.key(owner) || !e.newValue) return;
    try { const remote = JSON.parse(e.newValue); if (Store.relation(save, remote) === 'conflict') askConflict(remote, 'tab'); else if (remote.events.length > save.events.length) { epoch++; restore(remote); } } catch (_) {}
  });
  window.addEventListener('resize', () => { cancelDrag(); render(); });
  makeSlots(); loadLocal(); if (save.paused && !st.won) pause();
  setInterval(tick, 500); setInterval(() => { if (!document.querySelector('dialog[open]')) { tick(); persist(); scheduleSync(); } }, 5000);
  window.SpioniroAccount?.onChange(() => { const nextOwner = currentOwner(); if (owner === nextOwner) return; tick(); persist(); epoch++; owner = nextOwner; cancelDrag(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); loadLocal(); if (save.paused) pause(); reconcile(); });
  reconcile();
  window.SolitaireGame = { get state() { return E.clone(st); }, get save() { return E.clone(save); }, act, get layout() { return { ...layout }; } };
})();
