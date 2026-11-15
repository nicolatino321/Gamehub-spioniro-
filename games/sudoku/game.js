/**
 * Sudoku – Daily (für alle dasselbe Rätsel, Zeit der Freunde sichtbar) und Zufallsrätsel.
 *
 *  • Startmenü im UNO-Stil (shared/start-menu.js): Daily, Zufallsrätsel, Weiterspielen.
 *  • Zwei Speicherplätze (Daily, Zufall): Wer die Seite verlässt, macht beim nächsten Mal genau dort weiter.
 *  • Einstellungen (oben rechts): zum Menü, von vorn beginnen, Rätsel aufgeben, Fehler markieren.
 *  • Daily: Seed aus dem Berliner Tag. Die Lösungszeit geht (nur mit Account) an sudoku_daily_submit;
 *    sudoku_daily_friends liefert die Zeiten der bestätigten Freunde.
 */
(function () {
  'use strict';
  const Engine = window.SudokuEngine;
  if (!Engine) return;
  const $ = s => document.querySelector(s);

  const KEY = 'spioniroSudokuStateV2', OLD_KEY = 'spioniroSudokuStateV1', PREF_KEY = 'spioniroSudokuPrefs';
  const DAILY_DIFFICULTY = 'medium';
  const boardEl = $('#board'), timeValue = $('#timeValue'), statusEl = $('#status'), notesBtn = $('#notesBtn'), undoBtn = $('#undoBtn');
  const cells = [];
  let store = { random: null, daily: null };       // gespeicherte Spiele
  let state = null;                                 // laufendes Spiel (Verweis auf store[kind])
  let undoStack = [], timerId = null, selectedDifficulty = 'medium', menu = null, view = 'menu';
  let prefs = { errors: true };
  let cloud = null;

  // ── Hilfen ───────────────────────────────────────────────────────────────────────────
  const PEERS = Array.from({ length: 81 }, (_, i) => {
    const r = Math.floor(i / 9), c = i % 9, out = [];
    for (let j = 0; j < 81; j++) { const rr = Math.floor(j / 9), cc = j % 9; if (j !== i && (rr === r || cc === c || (Math.floor(rr / 3) === Math.floor(r / 3) && Math.floor(cc / 3) === Math.floor(c / 3)))) out.push(j); }
    return out;
  });
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function randomSeed() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', values = new Uint32Array(8);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(values);
    else for (let i = 0; i < values.length; i++) values[i] = Math.floor(Math.random() * 0xffffffff);
    return Array.from(values, v => alphabet[v % alphabet.length]).join('');
  }
  function berlinDay() {
    try { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()); } catch (_) { return new Date().toISOString().slice(0, 10); }
  }
  const formatTime = t => { const s = Math.max(0, Math.floor(t || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const elapsedOf = s => (!s ? 0 : (s.completed || !s.startedAt) ? (s.elapsed || 0) : s.elapsed + Math.floor((Date.now() - s.startedAt) / 1000));
  const filled = s => s.entries.reduce((n, v, i) => n + (!s.puzzle[i] && v ? 1 : 0), 0);
  const emptyCount = s => s.puzzle.reduce((n, v) => n + (v ? 0 : 1), 0);
  function account() {
    try { const a = window.SpioniroAccount; if (a?.getUsername?.() && a?.getCode?.()) return { user: a.getUsername(), code: a.getCode() }; } catch (_) {}
    return null;
  }
  const rpc = (name, args) => window.SpioniroRoomNet.rpc(name, args);

  // ── Speicher ────────────────────────────────────────────────────────────────────────
  function sanitize(saved, kind) {
    if (!saved || typeof saved !== 'object') return null;
    if (![saved.puzzle, saved.solution, saved.entries, saved.notes].every(a => Array.isArray(a) && a.length === 81)) return null;
    if(![saved.puzzle,saved.entries].every(a=>a.every(v=>Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=9)))return null;
    if (!Engine.isValidSolution(saved.solution.map(Number))) return null;
    if(saved.puzzle.some((v,i)=>Number(v)!==0&&(Number(v)!==Number(saved.solution[i])||Number(v)!==Number(saved.entries[i]))))return null;
    const difficulty = Engine.normalizeDifficulty(saved.difficulty);
    return {
      kind, id: String(saved.id || ''), seed: Engine.normalizeSeed(saved.seed), difficulty, difficultyLabel: Engine.profiles[difficulty].label,
      day: kind === 'daily' ? String(saved.day || '') : '', submitted: !!saved.submitted,
      puzzle: saved.puzzle.map(Number), solution: saved.solution.map(Number), entries: saved.entries.map(Number), notes: saved.notes.map(v => Number(v) & 0x1ff),
      elapsed: Math.max(0, Number(saved.elapsed) || 0), selected: Number.isInteger(saved.selected) && saved.selected >= 0 && saved.selected < 81 ? saved.selected : -1,
      noteMode: !!saved.noteMode, completed: !!saved.completed && saved.entries.every((v,i)=>Number(v)===Number(saved.solution[i])), startedAt: 0,
      undo: Array.isArray(saved.undo) ? saved.undo.filter(u=>[u.entries,u.notes].every(a=>Array.isArray(a)&&a.length===81)).slice(-40) : [],
      restart:typeof saved.restart==='string'?saved.restart.slice(0,80):'',
    };
  }
  function loadStore() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY)); } catch (_) {}
    if (!raw) { try { const old = JSON.parse(localStorage.getItem(OLD_KEY)); if (old) raw = { random: old, daily: null }; } catch (_) {} }   // Spielstand der Alpha übernehmen
    store = { random: sanitize(raw && raw.random, 'random'), daily: sanitize(raw && raw.daily, 'daily') };
    if (store.daily && store.daily.day !== berlinDay()) store.daily = null;                    // altes Daily verfällt
    try { prefs = Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY)) || {}); } catch (_) {}
  }
  const ser = s => s && ({ id: s.id, seed: s.seed, difficulty: s.difficulty, day: s.day, submitted: s.submitted, puzzle: s.puzzle, solution: s.solution, entries: s.entries, notes: s.notes, elapsed: elapsedOf(s), selected: s.selected, noteMode: s.noteMode, completed: s.completed, undo:s.undo||[],restart:s.restart||'' });
  function documentState() { if(state)state.undo=undoStack.slice(-40);return {random:ser(store.random),daily:ser(store.daily),prefs:{errors:!!prefs.errors},difficulty:selectedDifficulty}; }
  function persist() {
    if(state)state.undo=undoStack.slice(-40);
    try { localStorage.setItem(KEY, JSON.stringify({ random: ser(store.random), daily: ser(store.daily) })); } catch (_) {}
    cloud?.change(documentState());
  }
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (_) {} cloud?.change(documentState()); }
  function applyDocument(doc) {
    const old=state,kind=old?.kind,playing=view==='game';pauseTimer();
    store={random:sanitize(doc.random,'random'),daily:sanitize(doc.daily,'daily')};
    if(store.daily&&store.daily.day!==berlinDay())store.daily=null;
    prefs={errors:doc.prefs?.errors!==false};selectedDifficulty=Engine.normalizeDifficulty(doc.difficulty);
    state=playing?store[kind]:null;undoStack=state?.undo?.slice()||[];
    if(playing&&state){render();boardEl.classList.toggle('is-done',state.completed);timeValue.textContent=formatTime(state.elapsed);if(state.completed){if(!old?.completed||old.id!==state.id)showComplete();}else if(!document.hidden)startTimer();}
    else if(playing){$('#completeOverlay').classList.add('hidden');syncInert();setView('menu');}
    $('#optErrors').checked=prefs.errors;refreshMenu();
    try{localStorage.setItem(KEY,JSON.stringify({random:ser(store.random),daily:ser(store.daily)}));localStorage.setItem(PREF_KEY,JSON.stringify(prefs));}catch(_){}
  }

  // ── Zeit ────────────────────────────────────────────────────────────────────────────
  function startTimer() {
    clearInterval(timerId);
    if (!state.completed && !state.startedAt) state.startedAt = Date.now();
    timeValue.textContent = formatTime(elapsedOf(state));
    timerId = setInterval(() => { timeValue.textContent = formatTime(elapsedOf(state)); }, 1000);
  }
  function pauseTimer() {
    clearInterval(timerId);
    if (!state || state.completed || !state.startedAt) return;
    state.elapsed = elapsedOf(state); state.startedAt = 0;
    timeValue.textContent = formatTime(state.elapsed);
  }

  // ── Ansichten ───────────────────────────────────────────────────────────────────────
  function setView(v) {
    view = v;
    $('#screenMenu').classList.toggle('hidden', v !== 'menu'); $('#screenGame').classList.toggle('hidden', v !== 'game');
    const el = $(v === 'menu' ? '#screenMenu' : '#screenGame'); el.classList.remove('view-in'); void el.offsetWidth; el.classList.add('view-in');
    $('#ctxGame').classList.toggle('hidden', v !== 'game'); $('#ctxMenu').classList.toggle('hidden', v !== 'menu');
    $('#topMeta').classList.toggle('hidden', v !== 'game'); document.body.classList.toggle('in-game', v === 'game');   // Schwierigkeit + Zeit in der oberen Leiste
  }
  function showMenu() {
    pauseTimer(); persist(); state = null;
    $('#completeOverlay').classList.add('hidden'); syncInert();
    if (menu) menu.reset();
    setView('menu'); refreshMenu();
  }
  function syncInert() { $('#app').inert = ['settingsOverlay', 'completeOverlay'].some(n => !$('#' + n).classList.contains('hidden')); }

  function refreshMenu() {
    if (!menu) return;
    const d = store.daily, r = store.random;
    if (!d) menu.update('smDaily', { label: 'Daily-Rätsel', sub: 'Heute für alle gleich · Mittel', cls: 'sm-accent' });
    else if (d.completed) menu.update('smDaily', { label: 'Daily geschafft', sub: `${formatTime(d.elapsed)} · Ergebnis & Freunde ansehen`, cls: 'sm-green' });
    else menu.update('smDaily', { label: 'Daily fortsetzen', sub: `${formatTime(elapsedOf(d))} · ${filled(d)} von ${emptyCount(d)} Feldern`, cls: 'sm-accent' });
    const showResume = !!r && !r.completed;
    menu.update('smResume', { hidden: !showResume, label: 'Zufallsrätsel fortsetzen', sub: r ? `${r.difficultyLabel} · ${formatTime(elapsedOf(r))} · ${filled(r)} von ${emptyCount(r)} Feldern` : '' });
    menu.update('smLocal', { label: 'Neues Zufallsrätsel', sub: 'Leicht bis Experte', hidden: showResume });   // läuft schon eins, muss es erst beendet/aufgegeben werden
    renderDifficulty();
  }

  // ── Freunde (Daily) ─────────────────────────────────────────────────────────────────
  async function fetchFriends(day) {
    const a = account();
    if (!a) return { login: true };
    try { const rows = await rpc('sudoku_daily_friends', { p_username: a.user, p_code: a.code, p_day: day }); return { rows: Array.isArray(rows) ? rows : [] }; }
    catch (e) { return { error: e.message || 'Freunde konnten nicht geladen werden.' }; }
  }
  function renderFriends(el, res) {
    if (!res) { el.innerHTML = '<p class="friends-note">Wird geladen …</p>'; return; }
    if (res.login) { el.innerHTML = '<p class="friends-note">Mit Account siehst du, wie schnell deine Freunde beim Daily waren – und deine Zeit zählt mit.<br><button type="button" class="btn secondary" data-login>Anmelden</button></p>'; return; }
    if (res.error) { el.innerHTML = `<p class="friends-note">${esc(res.error)}</p>`; return; }
    const rows = res.rows.slice().sort((a,b) => a.seconds-b.seconds || String(a.display_name).localeCompare(String(b.display_name),'de'));
    if (!rows.length) { el.innerHTML = '<p class="friends-note">Heute hat noch niemand das Daily geschafft. Sei der Erste!</p>'; return; }
    el.innerHTML = rows.map((r, i) => `<div class="friend-row${r.is_me ? ' is-me' : ''}"><span class="rank">${i + 1}.</span><span class="nm"${window.SpioniroPlayerIdentity?.profileAttrs(r) || ''}>${esc(r.display_name)}${r.is_me ? ' · Du' : ''}</span><b>${formatTime(r.seconds)}</b><span class="friend-crown" aria-label="${i===0?'Erster Platz':''}">${i===0?'👑':''}</span></div>`).join('')
      + (rows.some(r => r.is_me) ? '' : '<p class="friends-note">Deine Zeit erscheint hier, sobald du das Daily geschafft hast.</p>');
  }
  async function loadCompleteFriends() {
    const s = state;
    if (!s || s.kind !== 'daily' || !s.completed) return;
    renderFriends($('#completeFriends'), null);
    if (!s.submitted) await submitDaily(s);
    const res = await fetchFriends(s.day);
    if (state === s && s.completed) renderFriends($('#completeFriends'), res);
  }
  async function submitDaily(s = state) {
    if (!s || s.kind !== 'daily' || !s.completed || s.submitted) return false;
    const a = account(); if (!a) return false;
    try { await rpc('sudoku_daily_submit', { p_username: a.user, p_code: a.code, p_day: s.day, p_seconds: Math.max(20, s.elapsed) }); s.submitted = true; persist(); return true; }
    catch (_) { return false; }
  }

  // ── Spiel starten / fortsetzen ──────────────────────────────────────────────────────
  function createGame(kind, seed, difficulty, day) {
    const g = Engine.generate(seed, difficulty);
    const s = { kind, id: g.id, seed: g.seed, difficulty: g.difficulty, difficultyLabel: g.difficultyLabel, day: day || '', submitted: false, puzzle: g.puzzle, solution: g.solution,
      entries: g.puzzle.slice(), notes: new Array(81).fill(0), elapsed: 0, selected: g.puzzle.findIndex(v => v === 0), noteMode: false, completed: false, startedAt: 0 };
    store[kind] = s; persist();
    return s;
  }
  function enterGame(s) {
    state = s; undoStack = s.undo?.slice() || [];
    setStatus(s.completed ? 'Geschafft!' : 'Wähle eine Zahl oder aktiviere Notizen.', s.completed ? 'good' : '');
    setView('game'); render();
    if (s.completed) { boardEl.classList.add('is-done'); timeValue.textContent = formatTime(s.elapsed); showComplete(); }
    else { boardEl.classList.remove('is-done'); startTimer(); }
  }
  function startRandom(difficulty) { enterGame(createGame('random', randomSeed(), difficulty)); }
  function openDaily() {
    if (store.daily) return enterGame(store.daily);
    const day = berlinDay();
    enterGame(createGame('daily', 'daily-' + day.replace(/-/g, ''), DAILY_DIFFICULTY, day));
  }
  function resumeRandom() { if (store.random && !store.random.completed) enterGame(store.random); }

  // ── Anzeige ─────────────────────────────────────────────────────────────────────────
  function setStatus(message, type) { statusEl.textContent = message; statusEl.className = 'status' + (type ? ' ' + type : ''); }
  function renderDifficulty() { document.querySelectorAll('[data-difficulty]').forEach(b => b.classList.toggle('active', b.dataset.difficulty === selectedDifficulty)); }
  function buildBoard() {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 81; i++) {
      const c = document.createElement('button'); c.type = 'button'; c.className = 'cell'; c.dataset.index = String(i); c.setAttribute('role', 'gridcell');
      c.addEventListener('click', onCellClick); cells.push(c); frag.appendChild(c);
    }
    boardEl.appendChild(frag);
  }
  function conflictSet() {
    const bad = new Set();
    if (!prefs.errors) return bad;
    for (let i = 0; i < 81; i++) { const v = state.entries[i]; if (v && !state.puzzle[i] && PEERS[i].some(j => state.entries[j] === v)) bad.add(i); }
    return bad;
  }
  function renderNotes(mask) {
    const notes = document.createElement('span'); notes.className = 'notes';
    for (let n = 1; n <= 9; n++) { const el = document.createElement('span'); el.className = 'note'; el.textContent = mask & (1 << (n - 1)) ? String(n) : ''; notes.appendChild(el); }
    return notes;
  }
  function render(popIndex) {
    if (!state) return;
    const sel = state.selected, selRow = sel >= 0 ? Math.floor(sel / 9) : -1, selCol = sel >= 0 ? sel % 9 : -1, selVal = sel >= 0 ? state.entries[sel] : 0;
    const bad = conflictSet(), counts = new Array(10).fill(0);
    cells.forEach((cell, i) => {
      const row = Math.floor(i / 9), col = i % 9, value = state.entries[i];
      if (value) counts[value]++;
      const cls = ['cell'];
      if (state.puzzle[i]) cls.push('given');
      if (sel >= 0 && (row === selRow || col === selCol || (Math.floor(row / 3) === Math.floor(selRow / 3) && Math.floor(col / 3) === Math.floor(selCol / 3)))) cls.push('related');
      if (selVal && value === selVal) cls.push('same');
      if (i === sel) cls.push('selected');
      if (bad.has(i)) cls.push('conflict');
      if (i === popIndex) cls.push('pop');
      cell.className = cls.join(' ');
      cell.replaceChildren();
      if (value) cell.textContent = String(value); else if (state.notes[i]) cell.appendChild(renderNotes(state.notes[i]));
      cell.setAttribute('aria-label', 'Zeile ' + (row + 1) + ', Spalte ' + (col + 1) + (value ? ', ' + value : ', leer') + (state.puzzle[i] ? ', vorgegeben' : ''));
      cell.setAttribute('aria-selected', i === sel ? 'true' : 'false');
    });
    document.querySelectorAll('[data-number]').forEach(b => { b.disabled = state.completed || counts[Number(b.dataset.number)] >= 9; });
    $('#modeLabel').textContent = state.kind === 'daily' ? 'Daily · ' + state.difficultyLabel : state.difficultyLabel;
    $('#modeLabel').dataset.kind = state.kind;
    notesBtn.classList.toggle('active', state.noteMode); notesBtn.setAttribute('aria-pressed', state.noteMode ? 'true' : 'false');
    undoBtn.disabled = undoStack.length === 0 || state.completed;
    $('#eraseBtn').disabled = state.completed;
    $('#showResultsBtn').classList.toggle('hidden', !state.completed);
  }

  // ── Eingabe ─────────────────────────────────────────────────────────────────────────
  function snapshot() { undoStack.push({ entries: state.entries.slice(), notes: state.notes.slice(), selected: state.selected }); if (undoStack.length > 40) undoStack.shift(); }
  function onCellClick(e) {
    if (!state) return;
    state.selected = Number(e.currentTarget.dataset.index);
    setStatus(state.puzzle[state.selected] ? 'Diese Zahl gehört zum Rätsel.' : state.noteMode ? 'Notizmodus ist aktiv.' : 'Wähle eine Zahl.');
    render(); persist();
  }
  function removePeerNotes(index, number) { const bit = 1 << (number - 1); PEERS[index].forEach(p => { state.notes[p] &= ~bit; }); }
  function checkComplete() {
    for (let i = 0; i < 81; i++) if (state.entries[i] !== state.solution[i]) return false;
    state.elapsed = elapsedOf(state); state.completed = true; state.startedAt = 0; clearInterval(timerId);
    timeValue.textContent = formatTime(state.elapsed); boardEl.classList.add('is-done');
    setStatus('Geschafft!', 'good'); persist(); render(); showComplete();
    return true;
  }
  function enterNumber(number) {
    if (!state || state.completed) return;
    const index = state.selected;
    if (index < 0 || state.puzzle[index]) return;
    number = Number(number);
    if (number < 1 || number > 9) return eraseSelected();
    if (state.noteMode && !state.entries[index]) {
      snapshot(); state.notes[index] ^= 1 << (number - 1);
      setStatus('Notiz ' + number + (state.notes[index] & (1 << (number - 1)) ? ' gesetzt.' : ' entfernt.'));
      render();
    } else {
      if (state.entries[index] === number) return;
      snapshot(); state.entries[index] = number; state.notes[index] = 0; removePeerNotes(index, number);
      const clash = prefs.errors && PEERS[index].some(j => state.entries[j] === number);
      setStatus(clash ? 'Diese Zahl steht schon in Reihe, Spalte oder Block.' : 'Zahl gesetzt.', clash ? 'error' : '');
      render(index);
    }
    if (!checkComplete()) persist();
  }
  function eraseSelected() {
    if (!state || state.completed) return;
    const index = state.selected;
    if (index < 0 || state.puzzle[index] || (!state.entries[index] && !state.notes[index])) return;
    snapshot(); state.entries[index] = 0; state.notes[index] = 0; setStatus('Feld gelöscht.'); render(); persist();
  }
  function undo() {
    const prev = undoStack.pop();
    if (!prev || !state || state.completed) return;
    state.entries = prev.entries; state.notes = prev.notes; state.selected = prev.selected; setStatus('Letzte Eingabe zurückgenommen.'); render(); persist();
  }
  function moveSelection(dr, dc) {
    const index = state.selected < 0 ? 0 : state.selected;
    state.selected = ((Math.floor(index / 9) + dr + 9) % 9) * 9 + ((index % 9) + dc + 9) % 9; render(); persist();
  }

  // ── Fertig-Dialog ───────────────────────────────────────────────────────────────────
  async function showComplete() {
    const daily = state.kind === 'daily';
    $('#completeTitle').textContent = daily ? 'Daily-Ergebnis' : 'Rätsel gelöst';
    $('#completeText').textContent = (daily ? 'Mittel' : state.difficultyLabel) + ' in ' + formatTime(state.elapsed);
    $('#completeFriendsBox').classList.toggle('hidden', !daily);
    $('#completePrimary').textContent = daily ? (store.random&&!store.random.completed?'Zufallsrätsel fortsetzen':'Zufallsrätsel starten') : 'Neues Rätsel';
    $('#completePrimary').dataset.act = 'again';
    $('#completeMenuBtn').classList.remove('hidden');
    $('#completeOverlay').classList.remove('hidden'); syncInert(); $('#completePrimary').focus({ preventScroll: true });
    if (!daily) return;
    await loadCompleteFriends();
  }

  // ── Einstellungen ───────────────────────────────────────────────────────────────────
  function openSettings() {
    $('#optErrors').checked = !!prefs.errors; $('#settingsNote').textContent = '';
    $('#settingsOverlay').classList.remove('hidden'); syncInert(); $('#settingsClose').focus({ preventScroll: true });
  }
  function closeSettings() { $('#settingsOverlay').classList.add('hidden'); syncInert(); resetConfirm(); $('#settingsBtn').focus({ preventScroll: true }); }
  // Zerstörerische Knöpfe: erst „Wirklich?“, zweiter Tipp führt aus
  let confirmBtn = null, confirmTimer = null;
  function resetConfirm() { if (confirmBtn) { confirmBtn.firstChild.textContent = confirmBtn.dataset.label; confirmBtn.classList.remove('is-confirm'); confirmBtn = null; } clearTimeout(confirmTimer); }
  function confirmTap(btn, action) {
    if (confirmBtn === btn) { resetConfirm(); action(); return; }
    resetConfirm(); confirmBtn = btn; btn.dataset.label = btn.firstChild.textContent; btn.firstChild.textContent = 'Wirklich? Nochmal tippen'; btn.classList.add('is-confirm');
    confirmTimer = setTimeout(resetConfirm, 3500);
  }
  function restart() {
    const s = state; if (!s) return;
    s.restart=crypto.randomUUID();
    s.entries = s.puzzle.slice(); s.notes = new Array(81).fill(0);
    if (s.kind !== 'daily') { s.elapsed = 0; s.startedAt = 0; }
    s.completed = false; s.submitted = false; s.noteMode = false;
    s.selected = s.puzzle.findIndex(v => v === 0); undoStack = [];
    closeSettings(); boardEl.classList.remove('is-done'); setStatus('Von vorn begonnen.'); render(); persist(); startTimer();
  }
  function giveUp() {
    const kind = state && state.kind; pauseTimer(); if (kind) store[kind] = null; state = null; persist(); closeSettings(); showMenu();
  }
  function clearAll() {
    store = { random: null, daily: null }; persist(); try { localStorage.removeItem(OLD_KEY); } catch (_) {}
    $('#settingsNote').textContent = 'Gespeicherte Spiele gelöscht.'; refreshMenu();
  }

  // ── Verdrahtung ─────────────────────────────────────────────────────────────────────
  const ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><g class="sm-bob"><rect x="62" y="8" width="104" height="104" rx="14" fill="#fff7ea"/><rect x="62" y="8" width="104" height="35" rx="14" fill="#f1e8ff" stroke="none"/><rect x="62" y="77" width="104" height="35" rx="14" fill="#f1e8ff" stroke="none"/><rect x="62" y="8" width="104" height="104" rx="14" fill="none"/><path d="M97 8v104M132 8v104M62 43h104M62 77h104" stroke-width="3"/>'
    + '<text x="79.5" y="33" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="22" fill="#150f2b" stroke="none" text-anchor="middle">5</text><text x="149.5" y="68" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="22" fill="#5b3fd1" stroke="none" text-anchor="middle">3</text><text x="114.5" y="103" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="22" fill="#150f2b" stroke="none" text-anchor="middle">8</text><text x="79.5" y="68" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="22" fill="#5b3fd1" stroke="none" text-anchor="middle">1</text></g>'
    + '<g class="sm-bob2"><circle cx="184" cy="26" r="14" fill="#ffd23f"/><path d="M178 26l4 4 8-8" stroke-width="3.5" fill="none"/></g></g></svg>';
  function mountMenu() {
    menu = window.SpioniroStartMenu.mount({
      into: '#menuMount', title: 'Sudoku', sub: 'Daily für alle · oder ein Zufallsrätsel', art: ART, online: false,
      extras: [
        { id: 'smDaily', label: 'Daily-Rätsel', sub: 'Heute für alle gleich · Mittel', icon: 'sun', cls: 'sm-accent', order: 0, onClick: openDaily },
        { id: 'smResume', label: 'Zufallsrätsel fortsetzen', sub: '', icon: 'play', order: 1, onClick: resumeRandom },
      ],
      localLabel: 'Neues Zufallsrätsel', localSub: 'Leicht bis Experte', localIcon: 'puzzle',
      setup: ['#setupPanel'],
    });
  }
  function wire() {
    $('#difficultyPicker').addEventListener('click', e => { const b = e.target.closest('[data-difficulty]'); if (!b) return; selectedDifficulty = Engine.normalizeDifficulty(b.dataset.difficulty); renderDifficulty(); persist(); });
    $('#startGameBtn').addEventListener('click', () => startRandom(selectedDifficulty));
    $('#numberPad').addEventListener('click', e => { const b = e.target.closest('[data-number]'); if (b) enterNumber(b.dataset.number); });
    $('#eraseBtn').addEventListener('click', eraseSelected); undoBtn.addEventListener('click', undo);
    notesBtn.addEventListener('click', () => { if (!state || state.completed) return; state.noteMode = !state.noteMode; setStatus(state.noteMode ? 'Notizmodus ist aktiv.' : 'Notizmodus ist aus.'); render(); persist(); });
    $('#settingsBtn').addEventListener('click', openSettings); $('#settingsClose').addEventListener('click', closeSettings);
    $('#showResultsBtn').addEventListener('click', () => { if (state?.completed) showComplete(); });
    $('#settingsOverlay').addEventListener('click', e => { if (e.target === $('#settingsOverlay')) closeSettings(); });
    $('#optErrors').addEventListener('change', e => { prefs.errors = e.target.checked; savePrefs(); if (state) render(); });
    $('#setMenu').addEventListener('click', () => { closeSettings(); showMenu(); });
    $('#setRestart').addEventListener('click', e => confirmTap(e.currentTarget, restart));
    $('#setGiveUp').addEventListener('click', e => confirmTap(e.currentTarget, giveUp));
    $('#setClearAll').addEventListener('click', e => confirmTap(e.currentTarget, clearAll));
    $('#closeCompleteBtn').addEventListener('click', () => { $('#completeOverlay').classList.add('hidden'); syncInert(); });
    $('#completeMenuBtn').addEventListener('click', () => { $('#completeOverlay').classList.add('hidden'); showMenu(); });
    $('#completePrimary').addEventListener('click', e => { $('#completeOverlay').classList.add('hidden'); syncInert(); if(state?.kind==='daily'&&store.random&&!store.random.completed)resumeRandom();else if (e.currentTarget.dataset.act === 'again') startRandom(state ? state.difficulty : selectedDifficulty); else showMenu(); });
    document.addEventListener('click', e => { if (e.target.closest('[data-login]')) { const ui = window.SpioniroAccountUI; try { if (ui?.requireAccount) ui.requireAccount({}); else ui?.openLogin?.({}); } catch (_) {} } });
    const leave = () => { if (state) { pauseTimer(); persist(); } };
    window.addEventListener('pagehide', leave); window.addEventListener('beforeunload', leave);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) leave();
      else if (state && !state.completed && view === 'game') startTimer();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (!$('#settingsOverlay').classList.contains('hidden')) closeSettings(); else if (!$('#completeOverlay').classList.contains('hidden')) $('#closeCompleteBtn').click(); return; }
      if (!state || view !== 'game' || e.ctrlKey || e.metaKey || e.altKey || !$('#settingsOverlay').classList.contains('hidden') || !$('#completeOverlay').classList.contains('hidden')) return;
      if (/^[1-9]$/.test(e.key)) { e.preventDefault(); enterNumber(Number(e.key)); return; }
      if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { e.preventDefault(); eraseSelected(); return; }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); notesBtn.click(); return; }
      if (e.key.toLowerCase() === 'z' || e.key === 'u') { e.preventDefault(); undo(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1, 0); } else if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1, 0); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); moveSelection(0, -1); } else if (e.key === 'ArrowRight') { e.preventDefault(); moveSelection(0, 1); }
    });
    // Anmeldung erst nach dem Laden bekannt → Freunde/Menü aktualisieren
    try { window.SpioniroAccount?.onChange?.(() => { if (state?.completed) loadCompleteFriends(); }); } catch (_) {}
  }

  function boot() {
    loadStore(); buildBoard(); mountMenu(); wire();
    const p = new URLSearchParams(location.search);
    if (p.has('difficulty')) selectedDifficulty = Engine.normalizeDifficulty(p.get('difficulty'));
    else if (store.random) selectedDifficulty = store.random.difficulty;
    history.replaceState(null, '', location.pathname);
    $('#ctxGame').classList.add('hidden');
    if (p.get('daily') === '1') openDaily(); else { setView('menu'); refreshMenu(); }
    window.__sudoku = { get state() { return state; }, get store() { return store; }, get view() { return view; } };   // für Tests
    cloud=window.SudokuCloud.mount({defaults:{random:null,daily:null,prefs:{errors:true},difficulty:'medium'},initial:documentState(),capture:documentState,apply:applyDocument,historyMount:'#settingsOverlay .dialog',notice:message=>window.SpioniroUI?.toast?.(message),beforeSwitch:()=>{pauseTimer();persist();state=null;$('#completeOverlay').classList.add('hidden');syncInert();setView('menu');}});
    window.__sudoku.sync=()=>cloud.sync();
  }
  boot();
})();
