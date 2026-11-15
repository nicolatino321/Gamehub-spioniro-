/**
 * Schätzfragen – Fragen kommen ausschließlich aus dem eigenen Backend (Supabase-RPCs).
 *
 *  • Daily: jeden Tag (Europe/Berlin) genau drei Fragen, für alle gleich, der Reihe nach.
 *    Fortschritt und Lösungen liegen serverseitig → Neuladen ändert nichts.
 *  • Gegeneinander: Lobby über game_rooms; Runden, Auflösung und Punkte laufen über
 *    estimation_room_*-RPCs. Schätzungen bleiben bis zur gemeinsamen Auflösung privat.
 *  • Einheiten: Zahl + Einheiten-Schlüssel gehen an den Server, der in die Basiseinheit der
 *    Frage umrechnet und bewertet (estimation_unit_options / estimation_to_base).
 *
 * Wertung: 100 Punkte minus 50 je Zehnerpotenz Abweichung (Faktor 2 → 85, Faktor 10 → 50).
 * Reine Eingabe-/Rechenfunktionen: estimation-input.js · Taschenrechner: calculator.js
 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const EI = window.EstimationInput;
  const NF = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 6 });
  const NF2 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
  let pid = (() => { try { return window.SpioniroPlayerIdentity?.getId?.() || localStorage.getItem('sp-est-id') || (localStorage.setItem('sp-est-id', crypto.randomUUID()), localStorage.getItem('sp-est-id')); } catch (_) { return crypto.randomUUID(); } })();
  let mode = 'home';          // 'home' | 'daily' | 'online'
  let daily = null;           // letzter Daily-Stand vom Server
  let online = null;          // { roomId, code, isHost, state, people, version }
  let stop = null, socialSig = '', busy = false, revealAsked = 0, current = 'home', calc = null;
  // Frage-/Einheitenzustand des Antwortfelds
  const q = { baseUnit: '', opts: [], key: '', baseValue: null, derived: false };

  // ── Hilfen ──────────────────────────────────────────────────────────
  const rpc = (name, args) => SpioniroRoomNet.rpc(name, args);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => NF.format(Number(n));
  const finePointer = () => window.matchMedia?.('(hover:hover) and (pointer:fine)').matches;
  const ic = n => window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '';
  const reduceMotion = () => document.documentElement.classList.contains('c-reduce-motion') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const confetti = n => { try { window.SpioniroUI?.confetti?.(n); } catch (_) {} };
  // Zahl hochzählen (ease-out); format(v, fertig) liefert den Text. Bei reduzierter Bewegung sofort der Endwert.
  function countUp(el, to, { ms = 800, delay = 0, format = (v, fin) => String(Math.round(v)) } = {}) {
    if (!el) return;
    const end = Number(to);
    if (!Number.isFinite(end) || reduceMotion() || ms <= 0) { el.textContent = format(end, true); return; }
    const id = el._cu = (el._cu || 0) + 1, t0 = performance.now() + delay;
    el.textContent = format(0, false);
    const step = now => {
      if (el._cu !== id) return;
      const k = Math.min(1, Math.max(0, (now - t0) / ms)), e = 1 - Math.pow(1 - k, 3);
      el.textContent = format(end * e, k >= 1);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function account() {
    try { const a = window.SpioniroAccount; if (a?.getUsername?.() && a?.getCode?.()) return { p_username: a.getUsername(), p_code: a.getCode() }; } catch (_) {}
    return { p_username: null, p_code: null };
  }
  function playerName() {
    try { const a = window.SpioniroAccount; if (a?.isLoggedIn?.()) return (a.getDisplayName() || a.getUsername() || 'Spieler').slice(0, 18); } catch (_) {}
    try { return (localStorage.getItem('spyUsername') || 'Spieler').slice(0, 18); } catch (_) { return 'Spieler'; }
  }
  const playerLabel = p => window.SpioniroPlayerIdentity?.render(p,{avatar:false}) || esc(p.player_name || p.name || 'Spieler');
  const friendAction = p => window.SpioniroPlayerIdentity?.friendButton(p) || '';
  function sfx(n) { try { window.SpioniroUI?.sfx?.(n); } catch (_) {} }
  // Profilbild (Avatar-Key, Emoji oder eigenes Bild „custom:…“) – Darstellung über icons.js
  function myAvatar() { try { const a = window.SpioniroAccount; return a?.isLoggedIn?.() ? String(a.getSnapshot?.()?.avatar || '').slice(0, 80) : ''; } catch (_) { return ''; } }
  function avatarOf(p, cls) {
    const inner = window.SpioniroUI?.avatar ? window.SpioniroUI.avatar(p?.avatar || '', '') : esc(String(p?.player_name || p?.name || '?').slice(0, 1).toUpperCase());
    const link = window.SpioniroPlayerIdentity?.profileAttrs(p) || '';
    return `<span class="${cls || 'est-av'}"${link || ' aria-hidden="true"'}>${inner}</span>`;
  }
  const personOf = id => online?.people.find(p => p.player_id === id) || { player_id: id };
  // Anzeigeeinheit einer Frage: die einzige angebotene Einheit bzw. die Basiseinheit (Server-Werte liegen in der Basiseinheit)
  function dispOf(units, unit) { const o = normalizeUnits(units, unit); return o.length > 1 ? EI.baseOption(o) : o[0]; }
  const inDisp = (v, d) => (v == null || !Number.isFinite(Number(v)) ? null : EI.fromBase(Number(v), d));
  // „Wie viel × daneben“: Faktor zwischen Schätzung und Lösung (immer ≥ 1) und Richtung
  function xInfo(guess, answer) {
    if (!(guess > 0) || !(answer > 0)) return { kind: 'none', num: '–', text: 'keine Schätzung', chip: 'keine Schätzung' };
    const r = guess / answer, f = Math.max(r, 1 / r);
    if (f < 1.005) return { kind: 'hit', num: '1×', text: 'genau richtig', chip: 'genau richtig' };
    const num = NF2.format(f) + '×', text = r < 1 ? 'zu niedrig' : 'zu hoch';
    return { kind: r < 1 ? 'low' : 'high', num, text, chip: num + ' ' + text };
  }
  const xChip = (guess, answer) => { const x = xInfo(guess, answer); return `<em class="xchip" data-kind="${x.kind}">${esc(x.chip)}</em>`; };
  const pointsLabel = p => p >= 99 ? 'Volltreffer' : p >= 85 ? 'Super' : p >= 65 ? 'Gut' : p >= 50 ? 'Geht so' : p >= 25 ? 'Weit weg' : 'Daneben';
  function factorText(guess, answer) {
    if (!(guess > 0) || !(answer > 0)) return 'keine Schätzung';
    const r = guess / answer, f = Math.max(r, 1 / r);
    if (f < 1.005) return 'genau richtig';
    return `${NF2.format(f)}× ${r < 1 ? 'zu niedrig' : 'zu hoch'}`;
  }
  // „1.700 Stunden zu wenig (59 % unter der Lösung)“ – Werte in Anzeigeeinheit
  function missText(guess, answer, label) {
    if (!(guess > 0) || !(answer > 0)) return { head: 'Keine Schätzung', detail: 'Du hast keine Schätzung abgegeben.', kind: 'none' };
    const r = guess / answer, f = Math.max(r, 1 / r);
    if (f < 1.005) return { head: 'Volltreffer!', detail: 'Genau richtig – besser geht es nicht.', kind: 'hit' };
    const low = r < 1, pct = Math.round(Math.abs(guess - answer) / answer * 100);
    return { head: low ? 'Zu wenig geschätzt' : 'Zu viel geschätzt', kind: low ? 'low' : 'high',
      detail: `${NF2.format(Math.abs(answer - guess))} ${label} ${low ? 'zu wenig' : 'zu viel'} · ${pct} % ${low ? 'unter' : 'über'} der Lösung (${NF2.format(f)}× ${low ? 'zu niedrig' : 'zu hoch'})` };
  }

  // ── Ansichten ───────────────────────────────────────────────────────
  const MAIN = ['home', 'onlineLobby', 'play', 'final', 'dailyDone'];
  const OVERLAYS = ['result', 'waiting'];
  function syncInert() {
    const open = ['result', 'waiting', 'inviteModal'].some(n => !$('#' + n).classList.contains('hidden'));
    document.querySelectorAll('#app > section').forEach(el => { el.inert = open; });   // Kopfleiste (Pfeil oben links) bleibt bedienbar
  }
  function show(id) {
    const overlay = OVERLAYS.includes(id);
    if (overlay && calc?.isOpen) calc.close();
    MAIN.forEach(n => $('#' + n).classList.toggle('hidden', !(n === id || (overlay && n === 'play'))));
    OVERLAYS.forEach(n => $('#' + n).classList.toggle('hidden', n !== id));
    syncInert();
    if (!overlay && id !== current) {
      current = id;
      const el = $('#' + id); el.classList.remove('view-in'); void el.offsetWidth; el.classList.add('view-in');
      if (id === 'play') (finePointer() ? $('#guess') : $('#question')).focus({ preventScroll: true });
    }
  }
  function status(text, error = false) { const el = $('#playStatus'); el.textContent = text || ''; el.className = 'status' + (error ? ' error' : ''); }

  // ── Antwortfeld: Einheiten, Eingabe, Umrechnung ─────────────────────
  function normalizeUnits(units, unit) {
    const ok = Array.isArray(units) && units.length && units.every(u => u && u.key && Number(u.mul) > 0 && Number(u.div) > 0);
    const list = ok ? units.map(u => ({ key: String(u.key), label: String(u.label), mul: Number(u.mul), div: Number(u.div) })) : [{ key: 'x1', label: unit || '', mul: 1, div: 1 }];
    return list.sort((a, b) => a.mul / a.div - b.mul / b.div);
  }
  const cur = () => q.opts.find(u => u.key === q.key) || EI.baseOption(q.opts);
  function renderUnits() {
    const multi = q.opts.length > 1;
    $('#unitWrap').classList.toggle('hidden', !multi); $('#unitFixed').classList.toggle('hidden', multi);
    if (multi) $('#unitSelect').innerHTML = q.opts.map(u => `<option value="${esc(u.key)}"${u.key === q.key ? ' selected' : ''}>${esc(u.label)}</option>`).join('');
    else $('#unitFixed').textContent = cur().label;
    updateLabels();
  }
  function updateLabels() {
    $('#answerLabel').textContent = EI.fieldLabel(q.baseUnit, cur());
    $('#unitSelect').setAttribute('aria-label', 'Einheit der Schätzung wählen, aktuell ' + cur().label);
  }
  function setQuestion({ text, unit, units }) {
    q.baseUnit = unit || ''; q.opts = normalizeUnits(units, unit); q.key = EI.baseOption(q.opts).key; q.baseValue = null; q.derived = false;
    const qe = $('#question'); qe.textContent = text || ''; qe.classList.remove('q-in'); void qe.offsetWidth; qe.classList.add('q-in');
    const g = $('#guess'); g.value = ''; g.dataset.len = '';
    clearError(); status(''); renderUnits();
  }
  function setLoading(label, message) {
    $('#roundLabel').textContent = label;
    $('#question').innerHTML = '<span class="skel"></span><span class="skel"></span>';
    q.baseUnit = ''; q.opts = [{ key: 'x1', label: '', mul: 1, div: 1 }]; q.key = 'x1'; q.baseValue = null; q.derived = false;
    $('#guess').value = ''; $('#answerLabel').textContent = 'Deine Schätzung'; $('#unitFixed').textContent = ''; $('#unitWrap').classList.add('hidden'); $('#unitFixed').classList.remove('hidden');
    $('#submitBtn').disabled = true; status(message || '');
  }
  function clearError() { const f = $('#answerField'); f.classList.remove('is-error'); $('#guess').removeAttribute('aria-invalid'); }
  function showError(msg) {
    status(msg, true);
    const f = $('#answerField'); f.classList.remove('is-error'); void f.offsetWidth; f.classList.add('is-error');
    $('#guess').setAttribute('aria-invalid', 'true'); $('#guess').focus({ preventScroll: true });
  }
  function sizeInput() { const n = $('#guess').value.length; $('#guess').dataset.len = n >= 17 ? 'xl' : n >= 12 ? 'l' : ''; }
  function recompute() { const v = EI.parseTyped($('#guess').value); q.baseValue = v == null ? null : EI.toBase(v, cur()); q.derived = false; }

  // Eingabe: Ziffern + ein Komma, Punkte nur als Tausendertrenner (automatisch gesetzt).
  // Ein getippter Punkt gilt als Dezimalkomma; Einfügen erkennt deutsche/englische Schreibweise eindeutig.
  function insertAtCaret(text) {
    const g = $('#guess'); const a = g.selectionStart ?? g.value.length, b = g.selectionEnd ?? a;
    g.setRangeText(text, a, b, 'end'); onGuessInput();
  }
  function onGuessInput(e) {
    const g = $('#guess'); let v = g.value; let caret = g.selectionStart ?? v.length;
    if (e && /^insert/.test(e.inputType || '') && e.data && e.data.includes('.') && v[caret - 1] === '.') { v = v.slice(0, caret - 1) + ',' + v.slice(caret); }
    const sig = (v.slice(0, caret).match(/[\d,]/g) || []).length;
    const stripped = /[^\d.,\s]/.test(v);
    const { text, tooBig } = EI.formatTyping(v);
    if (text !== g.value) {
      g.value = text;
      if (document.activeElement === g) { let n = 0, pos = 0; while (pos < text.length && n < sig) { if (/[\d,]/.test(text[pos])) n++; pos++; } g.setSelectionRange(pos, pos); }
    }
    recompute(); sizeInput(); clearError();
    if (tooBig) status('Die Zahl ist zu groß (höchstens 15 Stellen).', true);
    else if (stripped) status('Bitte nur Ziffern und ein Komma verwenden.', true);
    else status('');
  }
  function onGuessBeforeInput(e) {
    if (e.inputType === 'insertText' && e.data) {
      if (/[^\d,.\s]/.test(e.data)) { e.preventDefault(); showError('Bitte nur Ziffern und ein Komma verwenden.'); return; }
      if (e.data.includes('.')) { e.preventDefault(); insertAtCaret(e.data.replace(/\./g, ',')); }
    } else if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') {
      e.preventDefault();
      const txt = e.dataTransfer?.getData('text') || '';
      const p = EI.parsePasted(txt);
      if (p == null) return showError('Diese Zahl ist nicht eindeutig. Bitte mit Dezimalkomma schreiben, z. B. 1.250,5.');
      insertAtCaret(p);
    }
  }
  function onUnitChange(e) {
    const next = q.opts.find(u => u.key === e.target.value); if (!next) return;
    const prev = cur();
    let t = null;
    if (q.baseValue != null) {
      t = EI.formatNumber(EI.fromBase(q.baseValue, next));
      if (t == null) { e.target.value = prev.key; return showError('Mit dieser Einheit wird die Zahl zu groß.'); }
      $('#guess').value = t; q.derived = true;             // gleicher Wert, andere Schreibweise
    }
    q.key = next.key; updateLabels(); sizeInput(); clearError();
    status(t != null ? `Umgerechnet: ${t} ${next.label}` : '');
  }
  function readGuess() {
    const text = $('#guess').value.trim();
    if (!text) return { error: 'Bitte gib eine Schätzung ein.' };
    let value, unitKey;
    if (q.derived && q.baseValue != null) { value = q.baseValue; unitKey = EI.baseOption(q.opts).key; }   // exakt der eingegebene Wert
    else { value = EI.parseTyped(text); unitKey = q.key; }
    if (value == null || !Number.isFinite(value)) return { error: 'Das ist keine gültige Zahl. Bitte Ziffern und höchstens ein Komma verwenden.' };
    if (value <= 0) return { error: 'Die Schätzung muss größer als 0 sein.' };
    return { value, unitKey };
  }
  // Taschenrechner schreibt sein Ergebnis in die aktuelle Einheit (ohne abzuschicken)
  function applyCalcResult(value) {
    const t = EI.formatNumber(value);
    if (t == null) return 'Das Ergebnis ist zu groß für das Antwortfeld.';
    const g = $('#guess'); g.value = t; recompute(); sizeInput(); clearError();
    status(`Ergebnis übernommen: ${t} ${cur().label}`);
    return '';
  }

  // Lösungsdialog (Daily und Online): alle Werte in der Anzeigeeinheit der Frage
  const missPos = (x, a) => Math.max(0, Math.min(1, (Math.log10(x / a) + 2) / 4)) * 100;   // ±2 Zehnerpotenzen um die Lösung (Mitte = richtig)
  // Kleine Abstandsleiste je Spieler: Mitte = Lösung, gelber Balken = wie weit daneben, Punkt = Schätzung
  function distBar(guess, answer) {
    if (!(guess > 0) || !(answer > 0)) return '';
    const you = missPos(guess, answer), r = guess / answer, hit = Math.max(r, 1 / r) < 1.005;
    return `<span class="est-dist" data-kind="${hit ? 'hit' : r < 1 ? 'low' : 'high'}" style="--l:${Math.min(50, you)}%;--w:${Math.abs(you - 50)}%;--to:${you}%" aria-hidden="true"><i class="est-dist-fill"></i><i class="est-dist-mid"></i><i class="est-dist-dot"></i></span>`;
  }
  function placeMiss(g, a, kind, others) {
    const pos = x => missPos(x, a);
    const you = g > 0 ? pos(g) : 50;
    const root = $('#miss'); root.dataset.kind = kind;
    // Mitspieler als kleine Punkte mit Anfangsbuchstabe auf derselben Skala (nur online)
    const track = $('#missTrack');
    track.querySelectorAll('.miss-other').forEach(n => n.remove());
    (others || []).forEach(o => {
      if (!(o.guess > 0)) return;
      const dot = document.createElement('i');
      dot.className = 'miss-mark miss-other'; dot.style.setProperty('--to', pos(o.guess) + '%');
      dot.title = o.name; dot.innerHTML = `<em>${esc(String(o.name || '?').slice(0, 1).toUpperCase())}</em>`;
      track.appendChild(dot);
    });
    $('#missAns').style.setProperty('--to', '50%');
    $('#missYou').style.setProperty('--to', you + '%');
    const f = $('#missFill'); f.style.setProperty('--l', Math.min(50, you) + '%'); f.style.setProperty('--w', Math.abs(you - 50) + '%');
    $('#missYou').hidden = !(g > 0);
    $('#missLegend').hidden = !(others || []).some(o => o.guess > 0);
    root.classList.remove('play'); void root.offsetWidth; root.classList.add('play');
  }
  function showSolution(o) {
    const d = dispOf(o.units, o.unit), label = d.label || o.unit || '';
    const g = inDisp(o.guess, d), a = inDisp(o.answer, d);
    $('#resultTitle').textContent = o.title;
    $('#yourGuess').textContent = g == null ? 'Keine Schätzung' : fmt(g);
    $('#yourUnit').textContent = g == null ? '' : label;
    $('#answerUnit').textContent = label;
    const m = missText(g, a, label);
    $('#factor').innerHTML = '<span class="pts-num">0</span> Punkte';
    $('#factorDirection').textContent = m.head; $('#missDetail').textContent = m.detail;
    const xi = xInfo(g, a), pts = Math.max(0, Math.min(100, Number(o.points) || 0));
    $('#xOff').dataset.kind = xi.kind; $('#xOffNum').textContent = xi.num; $('#xOffText').textContent = xi.text;
    $('#scoreBar').style.setProperty('--w', pts + '%'); $('#scoreBar').parentElement.dataset.kind = xi.kind;
    $('#scoreLabel').textContent = pointsLabel(pts) + ' · von 100';
    placeMiss(g, a, m.kind, (o.others || []).map(x => ({ name: x.name, guess: inDisp(x.guess, d) })));
    $('#solution').textContent = o.solution || ''; $('#assumptions').textContent = o.assumptions || ''; $('#sources').textContent = o.sources || '';
    $('#explain').open = false; $('#explainSum').textContent = 'Rechenweg anzeigen';
    $('#resultBoard').innerHTML = o.board || '';
    $('#boardTitle').classList.toggle('hidden', !o.board); $('#resultBoard').classList.toggle('hidden', !o.board);
    $('#nextBtn').textContent = o.next; $('#nextBtn').disabled = !!o.nextDisabled;
    $('#stopEndlessBtn').classList.toggle('hidden', !o.showStop);
    // Online verlässt man nur über den Pfeil oben links (mit Warnung)
    $('#backBtn').classList.toggle('hidden', mode === 'online'); $('#closeResult').classList.toggle('hidden', mode === 'online');
    const dlg = document.querySelector('.result-dialog'); dlg.classList.remove('reveal'); void dlg.offsetWidth; dlg.classList.add('reveal');
    show('result'); $('#nextBtn').focus({ preventScroll: true });
    countUp($('#answer'), a, { ms: 950, delay: 150, format: (v, fin) => fin ? fmt(a) : (a >= 100 ? NF.format(Math.round(v)) : NF2.format(v)) });
    countUp($('#factor .pts-num'), o.points, { ms: 900, delay: 450 });
    if (Number(o.points) >= 90) setTimeout(() => confetti(45), 700);
  }

  // ════════════════════════════════════════════════════════════════════
  //  DAILY
  // ════════════════════════════════════════════════════════════════════
  // Beim Öffnen des Menüs im Leerlauf vorladen (wärmt die Verbindung auf; Daily öffnet dann sofort).
  let prefetch = null;
  const dailyArgs = () => ({ p_player_id: pid, ...account() });
  function prefetchDaily() {
    const acc = account().p_username || '';
    prefetch = { acc, at: Date.now(), promise: rpc('estimation_daily_state', dailyArgs()) };
    prefetch.promise.catch(() => { prefetch = null; });
  }
  async function startDaily() {
    mode = 'daily'; show('play');
    $('.side-panel').classList.add('hidden'); $('#players').innerHTML = '';
    $('#dailyDots').classList.add('hidden'); $('#roundTimer').textContent = '';
    setLoading('Daily wird geladen …');
    let fresh = null;
    try {
      fresh = prefetch && prefetch.acc === (account().p_username || '') && Date.now() - prefetch.at < 60000 ? prefetch.promise : null;
      prefetch = null;
      daily = await (fresh || rpc('estimation_daily_state', dailyArgs()));
      renderDaily();
    } catch (e) {
      try { if (!fresh) throw e; daily = await rpc('estimation_daily_state', dailyArgs()); renderDaily(); }   // Vorladen war fehlgeschlagen → einmal frisch versuchen
      catch (e2) { setLoading('Daily'); $('#question').textContent = 'Daily konnte nicht geladen werden.'; status(e2.message || 'Verbindung fehlgeschlagen. Bitte später erneut versuchen.', true); }
    }
  }
  // Stand für die Daily-Kachel auf der Startseite (heute beantwortet?)
  function rememberDaily() { try { if (daily?.status === 'ok') localStorage.setItem('sp-est-daily', JSON.stringify({ day: daily.day, answered: daily.questions.filter(x => x.answered).length, total: daily.questions.length, points: daily.total_points || 0 })); } catch (_) {} }
  function dailyNext() { return (daily?.questions || []).find(x => !x.answered) || null; }
  function renderDaily() {
    rememberDaily();
    if (!daily || daily.status !== 'ok' || !(daily.questions || []).length) {
      setLoading('Daily'); $('#question').textContent = 'Heute sind keine Daily-Fragen verfügbar. Schau morgen wieder vorbei!'; return;
    }
    const nq = dailyNext();
    if (!nq) { renderDailyDone(); return; }
    show('play');
    $('#roundLabel').textContent = `Daily · Frage ${nq.slot} von ${daily.questions.length}`;
    $('#dailyDots').innerHTML = daily.questions.map(x => `<span class="${x.answered ? 'done' : x.slot === nq.slot ? 'now' : ''}"></span>`).join('');
    $('#dailyDots').classList.remove('hidden');
    setQuestion({ text: nq.question, unit: nq.unit, units: nq.units });
    $('#submitBtn').textContent = 'Antwort bestätigen'; $('#submitBtn').disabled = false;
    if (finePointer()) $('#guess').focus({ preventScroll: true });
  }
  async function submitDaily() {
    const nq = dailyNext(); if (!nq || busy) return;
    const g = readGuess(); if (g.error) return showError(g.error);
    busy = true; $('#submitBtn').disabled = true;
    try {
      daily = await rpc('estimation_daily_answer', { p_player_id: pid, p_player_name: playerName(), p_slot: nq.slot, p_guess: g.value, p_unit: g.unitKey, ...account() });
      rememberDaily();
      const done = daily.questions.find(x => x.slot === nq.slot);
      sfx(done.points >= 70 ? 'win' : 'reveal');
      showSolution({
        title: `Daily · Frage ${nq.slot} aufgelöst`, guess: Number(done.guess), answer: Number(done.answer), unit: done.unit, units: done.units,
        points: done.points, solution: done.solution, assumptions: done.assumptions, sources: done.sources,
        next: dailyNext() ? `Weiter zu Frage ${nq.slot + 1}` : 'Tagesergebnis ansehen',
      });
    } catch (e) { showError(e.message || 'Abgabe fehlgeschlagen – bitte erneut versuchen.'); $('#submitBtn').disabled = false; }
    finally { busy = false; }
  }
  // Daily-Bestenliste: nur Du + bestätigte Freunde (wie bei GeoGuessr)
  const identity = row => window.SpioniroPlayerIdentity?.render ? window.SpioniroPlayerIdentity.render(row, { link: true }) : esc(row.display_name || row.username || 'Spieler');
  function friendRow(r, i, pinned) {
    const cls = 'est-lb-row' + (r.rank <= 3 ? ' top top' + r.rank : '') + (r.me ? ' me' : '') + (pinned ? ' pinned' : '');
    const rank = r.rank <= 3 ? `<span class="est-rank medal" title="Platz ${r.rank}">${r.rank}</span>` : `<span class="est-rank">${r.rank}</span>`;
    const per = Array.isArray(r.per) ? r.per.join(' · ') : '';
    return `<li class="${cls}" style="--i:${i}">${rank}<span class="est-lb-who">${identity(r)}${r.me ? '<em class="est-you">Du</em>' : ''}</span><span class="est-lb-score"><b>${r.points}</b><small>${esc(per)}</small></span></li>`;
  }
  const lbLogin = () => `<div class="est-lb-empty">${ic('users')}<p>Melde dich an, um deine Freunde zu sehen.</p><button type="button" class="btn btn--sm" data-login>Anmelden</button></div>`;
  let boardSeq = 0;
  async function loadFriendsBoard() {
    const el = $('#dailyRanking'), seq = ++boardSeq, acc = account();
    if (!acc.p_username) { el.innerHTML = lbLogin(); return; }
    el.innerHTML = '<div class="est-lb-loading"><span></span><span></span><span></span></div>';
    try {
      const res = await rpc('estimation_daily_friends', acc);
      if (seq !== boardSeq) return;
      renderFriends(el, res);
    } catch (_) { if (seq === boardSeq) el.innerHTML = '<div class="est-lb-empty"><p>Bestenliste gerade nicht verfügbar.</p><button type="button" class="btn btn--sm secondary" data-retry>Erneut versuchen</button></div>'; }
  }
  function renderFriends(el, res) {
    {
      if (res.login) { el.innerHTML = lbLogin(); return; }
      const rows = res.rows || [];
      let html = rows.length ? `<ol class="est-lb-list">${rows.map((r, i) => friendRow(r, i, false)).join('')}</ol>` : `<div class="est-lb-empty">${ic('trophy')}<p>Noch keine Ergebnisse von dir oder deinen Freunden.</p></div>`;
      if (res.me && !rows.some(r => r.me)) html += `<ol class="est-lb-list est-lb-mine">${friendRow(res.me, rows.length, true)}</ol>`;
      if (rows.length === 1 && rows[0].me) html += '<p class="est-lb-note">Noch hat keiner deiner Freunde das Daily fertig.</p>';
      el.innerHTML = html;
    }
  }
  async function renderDailyDone() {
    show('dailyDone');
    const dt = Number(daily.total_points) || 0, dmax = daily.questions.length * 100;
    $('#dailyTotal').innerHTML = '<span class="cu">0</span> von ' + dmax + ' Punkten';
    countUp($('#dailyTotal .cu'), dt, { ms: 1100, delay: 250 });
    if (dt >= dmax * 0.8) { sfx('win'); setTimeout(() => confetti(70), 400); }
    $('#dailyList').innerHTML = daily.questions.map((x, i) => `<div class="result-row" style="--i:${i}"><span>${x.slot}.</span><span>${esc(x.question)}<small>Antwort: ${fmt(inDisp(x.answer, dispOf(x.units, x.unit)))} ${esc(dispOf(x.units, x.unit).label)} · deine Schätzung: ${fmt(inDisp(x.guess, dispOf(x.units, x.unit)))}</small></span><div class="row-score"><b>${x.points}</b>${xChip(Number(x.guess), Number(x.answer))}</div></div>`).join('');
    loadFriendsBoard();
  }

  // ════════════════════════════════════════════════════════════════════
  //  GEGENEINANDER (online)
  // ════════════════════════════════════════════════════════════════════
  const token = () => SpioniroRoomNet.token(online?.roomId);
  const roomArgs = () => ({ p_room_id: online.roomId, p_player_id: pid, p_member_token: token() });
  function onlineError(e) { const el = $('#onlineStatus'); el.textContent = e?.message || 'Verbindung fehlgeschlagen'; el.className = 'status error sm-status'; }
  async function create() {
    const b = $('#smCreate');
    try { b.disabled = true; pid = window.SpioniroPlayerIdentity?.onlineId(pid) || pid; const row = await SpioniroRoomNet.create({ game: 'estimation', playerId: pid, playerName: playerName(), state: { phase: 'lobby', round: 0, total: 8, endless: false, seconds: 0, scores: {} }, maxPlayers: 8 }); enter(row, true); }
    catch (e) { onlineError(e); } finally { b.disabled = false; }
  }
  // „Alleine spielen“: privater Ein-Personen-Raum (state.solo), derselbe Ablauf wie online – Fragen, Wertung und Lösungen kommen vom Server
  async function createSolo() {
    const b = $('#smSolo');
    try {
      b.disabled = true; pid = window.SpioniroPlayerIdentity?.onlineId(pid) || pid;
      const row = await SpioniroRoomNet.create({ game: 'estimation', playerId: pid, playerName: playerName(), state: { phase: 'lobby', round: 0, total: 8, endless: false, seconds: 0, scores: {}, solo: true }, maxPlayers: 1 });
      enter(row, true, '', true);
    } catch (e) { onlineError(e); } finally { b.disabled = false; }
  }
  async function join(code) {
    const b = $('#smJoin');
    try { b.disabled = true; pid = window.SpioniroPlayerIdentity?.onlineId(pid) || pid; const row = await SpioniroRoomNet.join({ game: 'estimation', code, playerId: pid, playerName: playerName() }); enter(row, false, code); }
    catch (e) { onlineError(e); } finally { b.disabled = false; }
  }
  function enter(row, isHost, code, solo) {
    mode = 'online';
    online = { roomId: row.room_id || row.id, code: row.room_code || row.code || String(code || '').toUpperCase(), isHost, state: {}, people: [], version: 0, solo: !!solo, history: [] };
    $('#onlineStatus').textContent = '';
    $('#lobbyCode').textContent = online.code;
    $('.side-panel').classList.toggle('hidden', !!solo); $('#dailyDots').classList.add('hidden');
    $('#lobbyTitle').textContent = solo ? 'Alleine spielen' : 'Lobby'; $('#roundsLabel').textContent = solo ? 'Fragen' : 'Runden'; $('#codePanel').classList.toggle('hidden', !!solo); $('#playersPanel').classList.toggle('hidden', !!solo);
    show('onlineLobby'); syncSocial();
    stop = SpioniroRoomNet.subscribe(online.roomId, onSync);
    // Profilbild setzen – darf das Betreten nie blockieren
    try { SpioniroRoomNet.rpc?.('game_room_set_avatar', { p_room_id: online.roomId, p_player_id: pid, p_member_token: SpioniroRoomNet.token?.(online.roomId), p_avatar: myAvatar() })?.catch?.(() => {}); } catch (_) {}
  }
  function syncSocial() {
    if (!online || !window.SpioniroSocial || online.solo) return;
    const phase = online.state.phase || 'lobby', size = online.people.length || 1, sig = online.roomId + '|' + phase + '|' + size;
    if (sig === socialSig) return; socialSig = sig;
    window.SpioniroSocial.setGameContext({ gameId: 'estimation', lobbyId: online.roomId, matchId: online.roomId, joinUrl: joinPath(), status: phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', lateJoin: phase === 'lobby', capacity: 8, size }).catch(() => {});
  }
  function joinPath() { return '/games/estimation/?join=' + encodeURIComponent(online?.code || ''); }
  function shareUrl() { const o = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'https://spioniro.de' : location.origin; return o + joinPath(); }

  function onSync(room, people) {
    if (!online || !room || Number(room.version) < online.version) return;
    const prevPhase = online.state.phase, prevRound = online.state.round;
    online.version = Number(room.version) || 0; online.state = room.state || {}; online.people = people || [];
    const me = online.people.find(p => p.player_id === pid); if (me) online.isHost = !!me.is_host;
    if (online.state.solo) online.solo = true;
    renderPlayers(); syncSocial();
    const s = online.state;
    if (online.pending && Number(s.total) === online.pending.total && !!s.endless === online.pending.endless && (Number(s.seconds) || 0) === online.pending.seconds) online.pending = null;   // Server hat bestätigt
    if (s.phase === 'lobby' || !s.phase) { renderLobby(); show('onlineLobby'); return; }
    if (s.phase === 'guess') {
      if (s.round !== prevRound || prevPhase !== 'guess') { revealAsked = 0; setQuestion({ text: s.question, unit: s.unit, units: s.units }); online.lastQ = { text: s.question, unit: s.unit, units: s.units }; if (Number(s.round) === 1) online.history = []; }
      $('#dailyDots').classList.add('hidden');
      $('#roundLabel').textContent = online.solo
        ? `Frage ${s.round}${s.endless ? ' · Endlos' : ' von ' + s.total} · ${fmt(s.scores?.[pid] || 0)} Punkte`
        : `Runde ${s.round}${s.endless ? ' · Endlos' : ' von ' + s.total}`;
      const done = (s.submitted || []).includes(pid);
      $('#submitBtn').textContent = done ? 'Antwort bestätigt' : 'Antwort bestätigen'; $('#submitBtn').disabled = done;
      renderWaiting(); show(done ? 'waiting' : 'play'); updateTimer();
      return;
    }
    if (s.phase === 'result' && s.result) {
      const r = s.result, mine = (r.guesses || []).find(g => g.player_id === pid), dd = dispOf(s.units, r.unit);
      const ready = s.ready || {};
      const board = (r.guesses || []).map((g, i) => `<div class="result-row${g.player_id === pid ? ' is-me' : ''}${i === 0 ? ' is-first' : ''}" style="--i:${i}"><span>${i + 1}.</span><span>${avatarOf(personOf(g.player_id), 'est-av est-av--row')}${playerLabel({...personOf(g.player_id),name:g.name})}${g.player_id === pid ? ' · Du' : ''}<small>${g.guess == null ? 'keine Schätzung' : fmt(inDisp(g.guess, dd)) + ' ' + esc(dd.label)}</small>${g.guess == null ? '' : distBar(Number(g.guess), Number(r.answer))}</span><div class="row-score"><b>${g.points}</b>${xChip(Number(g.guess), Number(r.answer))}</div></div>`).join('');
      if (prevPhase !== 'result') sfx('reveal');
      if (online.solo && !online.history.some(h => h.round === s.round)) online.history.push({ round: s.round, q: online.lastQ, guess: mine && mine.guess != null ? Number(mine.guess) : null, answer: Number(r.answer), unit: r.unit, points: mine ? mine.points : 0 });
      showSolution({
        title: online.solo ? `Frage ${s.round} aufgelöst` : `Runde ${s.round} aufgelöst`, guess: mine && mine.guess != null ? Number(mine.guess) : null, answer: Number(r.answer), unit: r.unit,
        points: mine ? mine.points : 0, units: s.units, others: (r.guesses || []).filter(g => g.player_id !== pid && g.guess != null).map(g => ({ name: g.name, guess: Number(g.guess) })), solution: r.solution, assumptions: r.assumptions, sources: r.sources, board,
        next: ready[pid] ? (online.solo ? 'Weiter …' : `Warte auf die anderen (${Object.keys(ready).length}/${online.people.length})`) : (!s.endless && s.round >= s.total ? (online.solo ? 'Zum Ergebnis' : 'Zum Endstand') : (online.solo ? 'Nächste Frage' : 'Bereit für die nächste Frage')),
        nextDisabled: !!ready[pid], showStop: !!s.endless && online.isHost,
      });
      // Ist ein Spieler gegangen, kann der Host den Übergang anstoßen (ready ist idempotent).
      if (online.isHost && ready[pid] && online.people.every(p => ready[p.player_id])) rpc('estimation_room_ready', roomArgs()).catch(() => {});
      return;
    }
    if (s.phase === 'final') renderFinal();
  }
  function renderPlayers() {
    if (mode !== 'online' || !online) { $('#players').innerHTML = ''; return; }
    const scores = online.state.scores || {}, prev = online.lastScores || {};
    $('#players').innerHTML = online.people.map(p => `<div class="player">${avatarOf(p)}<span class="player-name">${playerLabel(p)}${p.player_id === pid ? ' · Du' : ''}</span><b${(scores[p.player_id] || 0) > (prev[p.player_id] || 0) ? ' class="bump"' : ''}>${scores[p.player_id] || 0}</b></div>`).join('');
    online.lastScores = { ...scores };
  }
  function renderLobby() {
    // Eigene Host-Änderung bleibt kurz sichtbar, auch wenn noch ein älterer Raumstand eintrifft
    const pend = online.pending && Date.now() - online.pending.at < 2500 ? online.pending : null;
    const s = pend ? { ...online.state, ...pend } : online.state, total = Number(s.total) || 8, endless = !!s.endless, seconds = Number(s.seconds) || 0;
    const lobbySig = JSON.stringify(online.people.map(p => [p.player_id, p.player_name, p.avatar, p.is_host]));
    if ($('#lobbyPlayers').dataset.sig !== lobbySig) $('#lobbyPlayers').dataset.sig = lobbySig, $('#lobbyPlayers').innerHTML = online.people.map(p => `<div class="lobby-player">${avatarOf(p, 'lobby-avatar')}<span class="lobby-player-name">${playerLabel(p)}</span>${p.player_id === pid ? '<small class="host">Du</small>' : ''}${p.is_host ? '<small class="host">Host</small>' : ''}${friendAction(p)}</div>`).join('') || '<div class="notice">Spieler werden geladen …</div>';
    const solo = !!online.solo;
    $('#lobbyTitle').textContent = solo ? 'Alleine spielen' : 'Lobby'; $('#roundsLabel').textContent = solo ? 'Fragen' : 'Runden'; $('#codePanel').classList.toggle('hidden', solo); $('#playersPanel').classList.toggle('hidden', solo);
    document.querySelectorAll('#lobbyRounds .chip').forEach(b => { const on = b.dataset.rounds === (endless ? 'endless' : String(total)); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !online.isHost; });
    document.querySelectorAll('#lobbyTimers .chip').forEach(b => { const on = Number(b.dataset.seconds) === seconds; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !online.isHost; });
    $('#settingsNote').classList.toggle('hidden', online.isHost);
    $('#lobbyStart').classList.toggle('hidden', !online.isHost); $('#lobbyStart').disabled = !solo && online.people.length < 2;
    $('#lobbyStart').textContent = !solo && online.people.length < 2 ? 'Warte auf Mitspieler …' : 'Spiel starten';
    $('#lobbyWait').classList.toggle('hidden', online.isHost);
  }
  function renderWaiting() {
    const sub = online.state.submitted || [];
    $('#readyPlayers').innerHTML = online.people.map(p => `<div class="ready-player"><span class="ready-name">${avatarOf(p)}${playerLabel(p)}</span><b class="${sub.includes(p.player_id) ? 'is-done' : 'is-wait'}">${sub.includes(p.player_id) ? ic('check') + ' abgegeben' : 'schätzt'}</b></div>`).join('');
  }
  function updateTimer() {
    const s = online?.state; const dl = s && s.phase === 'guess' ? Number(s.deadline) || 0 : 0;
    const left = dl ? Math.max(0, Math.ceil((dl - Date.now()) / 1000)) : 0;
    const label = dl ? `Noch ${left} s` : '';
    if ($('#roundTimer').textContent !== label) { $('#roundTimer').textContent = label; $('#waitingTimer').textContent = label; }
    const lowT = !!dl && left <= 10; $('#roundTimer').classList.toggle('is-low', lowT); $('#waitingTimer').classList.toggle('is-low', lowT);
    if (dl && left === 0 && Date.now() - revealAsked > 3000) { revealAsked = Date.now(); rpc('estimation_room_reveal', roomArgs()).catch(() => {}); }
  }
  setInterval(() => { if (mode === 'online' && online && !document.hidden) updateTimer(); }, 500);
  async function submitOnline() {
    if (!online || online.state.phase !== 'guess' || busy) return;
    const g = readGuess(); if (g.error) return showError(g.error);
    busy = true; $('#submitBtn').disabled = true;
    try { await rpc('estimation_room_submit', { ...roomArgs(), p_guess: g.value, p_unit: g.unitKey }); sfx('card'); online.state = { ...online.state, submitted: [...(online.state.submitted || []), pid] }; renderWaiting(); show('waiting'); }
    catch (e) { showError(e.message || 'Bitte noch einmal senden.'); $('#submitBtn').disabled = false; }
    finally { busy = false; }
  }
  async function setLobby(change) {
    if (!online?.isHost || (online.state.phase || 'lobby') !== 'lobby') return;
    const s = { total: Number(online.state.total) || 8, endless: !!online.state.endless, seconds: Number(online.state.seconds) || 0, ...change };
    // sofort sichtbar (optimistisch), der Server bestätigt über den Raum-Sync
    online.pending = { total: s.total, endless: s.endless, seconds: s.seconds, at: Date.now() }; renderLobby();
    try { await rpc('estimation_room_configure', { ...roomArgs(), p_total: s.total, p_endless: s.endless, p_seconds: s.seconds }); }
    catch (e) { $('#lobbyWait').classList.remove('hidden'); $('#lobbyWait').textContent = e.message || 'Einstellung konnte nicht gespeichert werden.'; }
  }
  async function startOnline() {
    if (!online?.isHost) return; $('#lobbyStart').disabled = true;
    try { await rpc('estimation_room_start', roomArgs()); } catch (e) { $('#lobbyWait').classList.remove('hidden'); $('#lobbyWait').textContent = e.message || 'Spiel konnte nicht gestartet werden.'; $('#lobbyStart').disabled = false; }
  }
  let finalKey = '';
  // Endstand für „Alleine spielen“: Gesamtpunkte, Schnitt und jede Frage mit Punkten und ×-Abweichung
  let soloKey = '';
  function renderSoloFinal() {
    const scores = online.state.scores || {}, total = Number(scores[pid]) || 0, hist = online.history || [], n = Math.max(1, Number(online.state.round) || hist.length || 1);
    const avg = Math.round(total / n);
    const key = online.roomId + '|' + n + '|' + total, fresh = key !== soloKey; soloKey = key;
    $('#finalLine').textContent = `${fmt(total)} Punkte in ${n} Frage${n === 1 ? '' : 'n'} · Ø ${avg} pro Frage`;
    $('#finalPodium').innerHTML = ''; $('#finalPodium').dataset.count = '0';
    $('#finalBoard').innerHTML = hist.map((h, i) => {
      const d = h.q ? dispOf(h.q.units, h.q.unit || h.unit) : { label: h.unit || '', mul: 1, div: 1 };
      return `<div class="result-row" style="--i:${i}"><span>${h.round}.</span><span>${esc(h.q ? h.q.text : 'Frage ' + h.round)}<small>deine Schätzung: ${h.guess == null ? 'keine' : fmt(inDisp(h.guess, d)) + ' ' + esc(d.label)} · Lösung: ${fmt(inDisp(h.answer, d))} ${esc(d.label)}</small></span><div class="row-score"><b>${h.points}</b>${xChip(h.guess, h.answer)}</div></div>`;
    }).join('') || '<p class="result-empty">Noch keine Frage beantwortet.</p>';
    $('#finalAgain').textContent = 'Nochmal spielen'; $('#finalAgain').classList.remove('hidden'); $('#finalWait').classList.add('hidden');
    show('final');
    if (fresh) { sfx('win'); if (avg >= 70) setTimeout(() => confetti(avg >= 85 ? 120 : 60), 500); }
  }
  function renderFinal() {
    if (online.solo) return renderSoloFinal();
    $('#finalAgain').textContent = 'Neue Partie';
    const scores = online.state.scores || {};
    const list = online.people.map(p => ({ id: p.player_id, name: p.player_name, avatar: p.avatar, pts: scores[p.player_id] || 0 })).sort((a, b) => b.pts - a.pts || String(a.name).localeCompare(String(b.name)));
    list.forEach((x, i) => { x.rank = i && x.pts === list[i - 1].pts ? list[i - 1].rank : i + 1; });   // gleiche Punkte = gleicher Platz
    const rounds = Number(online.state.round) || 0, key = online.roomId + '|' + rounds + '|' + list.map(x => x.id + ':' + x.pts).join(',');
    const fresh = key !== finalKey; finalKey = key;
    const winners = list.filter(x => x.rank === 1), me = list.find(x => x.id === pid);
    $('#finalLine').textContent = winners.length > 1
      ? 'Gleichstand an der Spitze: ' + winners.map(x => x.name).join(' & ') + ' mit ' + fmt(winners[0].pts) + ' Punkten'
      : (winners[0] ? winners[0].name + ' gewinnt mit ' + fmt(winners[0].pts) + ' Punkten' : '');
    const nm = x => playerLabel({ ...personOf(x.id), name: x.name });
    const medal = ['', 'gold', 'silver', 'bronze'];
    $('#finalPodium').innerHTML = list.slice(0, 3).map(x => `<div class="est-pod est-pod--${x.rank}${x.id === pid ? ' is-me' : ''}" style="--d:${(3 - x.rank) * 0.22}s">${x.rank === 1 ? '<span class="est-crown" aria-hidden="true">' + ic('crown') + '</span>' : ''}${avatarOf(x, 'est-av est-av--pod')}<span class="est-pod-name">${nm(x)}${x.id === pid ? ' · Du' : ''}</span><span class="est-pod-pts"><b class="cu" data-to="${x.pts}">${fresh ? 0 : x.pts}</b> Punkte</span><div class="est-pod-step ${medal[x.rank] || ''}">${x.rank}</div></div>`).join('');
    $('#finalPodium').dataset.count = String(Math.min(3, list.length));
    $('#finalBoard').innerHTML = list.map((x, i) => `<div class="result-row${x.id === pid ? ' is-me' : ''}" style="--i:${i + 3}"><span>${x.rank}.</span><span>${avatarOf(x, 'est-av est-av--row')}${nm(x)}${x.id === pid ? ' · Du' : ''}</span><b>${fmt(x.pts)}</b></div>`).join('');
    $('#finalAgain').classList.toggle('hidden', !online.isHost); $('#finalWait').classList.toggle('hidden', online.isHost);
    show('final');
    if (fresh) {
      document.querySelectorAll('#finalPodium .cu').forEach(el => countUp(el, Number(el.dataset.to), { ms: 1200, delay: 500 }));
      sfx('win'); if (me && me.rank <= 3) setTimeout(() => confetti(me.rank === 1 ? 140 : 70), 650);
    }
  }
  async function leave() {
    const room = online; closeInvite(); stop?.(); stop = null; online = null; mode = 'home'; socialSig = '';
    show('home'); window.SpioniroSocial?.clearGameContext({ finished: true }).catch(() => {});
    if (room) try { await SpioniroRoomNet.leave(room.roomId, pid); } catch (_) {}
  }

  // ── Einladen ────────────────────────────────────────────────────────
  function setInviteStatus(m, err = false) { $('#inviteStatus').textContent = m; $('#inviteStatus').classList.toggle('error', err); }
  function inviteRow(f) {
    const name = String(f.display_name || f.username || 'Spieler');
    const avatar = window.SpioniroPlayerIdentity?.avatarFor?.(f.avatar, f.user_id || f.username) || f.avatar || name.slice(0, 1).toUpperCase();
    return `<div class="invite-person"><span class="invite-avatar" aria-hidden="true">${esc(avatar)}</span><span class="invite-name">${esc(name)}</span><button type="button" data-invite-user="${esc(f.user_id)}">Einladen</button></div>`;
  }
  async function openInvite() {
    if (!online) return;
    $('#inviteModal').classList.remove('hidden'); syncInert();
    $('#inviteFriendsView').classList.remove('hidden'); $('#inviteShareView').classList.add('hidden'); $('#inviteShareToggle').textContent = 'Teilen'; setInviteStatus(''); $('#inviteClose').focus();
    if (!window.SpioniroAccount?.isLoggedIn() || !window.SpioniroSocial) { $('#inviteOnline').innerHTML = '<p class="invite-empty">Melde dich an, um Freunde einzuladen.</p>'; $('#inviteOffline').innerHTML = '<p class="invite-empty">Du kannst den Lobby-Link auch ohne Account teilen.</p>'; return; }
    $('#inviteOnline').innerHTML = '<p class="invite-empty">Freunde werden geladen …</p>'; $('#inviteOffline').innerHTML = '';
    try {
      const data = await window.SpioniroSocial.FriendService.getFriends();
      const friends = (Array.isArray(data) ? data : []).filter(f => f.relationship === 'accepted');
      const on = friends.filter(f => f.presence?.status && f.presence.status !== 'OFFLINE'), off = friends.filter(f => !on.includes(f));
      $('#inviteOnline').innerHTML = on.length ? on.map(inviteRow).join('') : '<p class="invite-empty">Gerade ist niemand online.</p>';
      $('#inviteOffline').innerHTML = off.length ? off.map(inviteRow).join('') : '<p class="invite-empty">Keine weiteren Freunde.</p>';
    } catch (e) { setInviteStatus(e.message || 'Freunde konnten nicht geladen werden.', true); }
  }
  function closeInvite() { $('#inviteModal').classList.add('hidden'); setInviteStatus(''); syncInert(); }
  // QR-Bibliothek erst beim ersten Teilen laden (nicht beim Seitenstart)
  let qrLoading = null;
  function loadQr() {
    if (window.QRCode) return Promise.resolve();
    return qrLoading || (qrLoading = new Promise((ok, fail) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'; s.onload = ok; s.onerror = () => { qrLoading = null; fail(); }; document.head.appendChild(s); }));
  }
  async function toggleShare() {
    const sharing = $('#inviteShareView').classList.contains('hidden');
    $('#inviteShareView').classList.toggle('hidden', !sharing); $('#inviteFriendsView').classList.toggle('hidden', sharing);
    $('#inviteShareToggle').textContent = sharing ? 'Freunde' : 'Teilen'; $('#inviteCopy').textContent = shareUrl(); setInviteStatus('');
    if (sharing) {
      const t = $('#inviteQr'); t.replaceChildren(); t.textContent = 'QR-Code wird geladen …';
      try { await loadQr(); t.replaceChildren(); new window.QRCode(t, { text: shareUrl(), width: 196, height: 196 }); t.setAttribute('data-qr-text', shareUrl()); }
      catch (_) { t.textContent = 'QR-Code nicht verfügbar – nutze den Link.'; }
    }
  }
  async function copyLink() { try { await navigator.clipboard.writeText(shareUrl()); setInviteStatus('Link kopiert.'); } catch (_) { setInviteStatus('Kopieren nicht verfügbar.', true); } }
  async function nativeShare() { if (!navigator.share) return copyLink(); try { await navigator.share({ title: 'Schätzfragen-Lobby', url: shareUrl() }); } catch (_) {} }
  async function sendInvite(btn) {
    if (!online) return; btn.disabled = true;
    try { await window.SpioniroSocial.InviteService.sendInvite(btn.dataset.inviteUser, { gameId: 'estimation', lobbyId: online.roomId, matchId: online.roomId, joinUrl: joinPath() }); btn.textContent = 'Gesendet'; }
    catch (e) { btn.disabled = false; setInviteStatus(e.message || 'Einladung fehlgeschlagen.', true); }
  }

  // ── Startmenü + Verdrahtung ─────────────────────────────────────────
  const DART = '<g transform="translate(72 66)"><path d="M6 -6.5L32 -34" stroke-width="7"/><path d="M6 -6.5L32 -34" stroke-width="3" stroke="#ffd23f"/><path d="M0 0L2.6 -10L9.8 -3.2z" fill="#fff7ea"/><path d="M30 -30.4L43.3 -34.3L38.2 -39.1z" fill="#3fa7ff"/><path d="M28.6 -31.8L31.7 -45.3L36.8 -40.5z" fill="#ff4d5e"/></g>';
  const ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><g class="sm-bob"><circle cx="72" cy="66" r="42" fill="#fff7ea"/><circle cx="72" cy="66" r="30" fill="#ff5fa2"/><circle cx="72" cy="66" r="18" fill="#fff7ea"/><circle cx="72" cy="66" r="7" fill="#ffd23f"/>' + DART + '</g><g class="sm-bob2"><path d="M132 24h62a10 10 0 0 1 10 10v28a10 10 0 0 1-10 10h-36l-14 14V72h-12a10 10 0 0 1-10-10V34a10 10 0 0 1 10-10z" fill="#fff7ea"/><text x="163" y="62" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="34" fill="#ff5fa2" stroke="#150f2b" stroke-width="3" paint-order="stroke" text-anchor="middle">?</text></g></g></svg>';
  function mountMenu() {
    window.SpioniroStartMenu.mount({
      into: '#homeMount', title: 'Schätzfragen', sub: 'Zahlen schätzen · täglich, alleine oder gegeneinander', art: ART,
      localFirst: true, localLabel: 'Daily', localIcon: 'sun', onLocal: startDaily,
      extras: [{ id: 'smSolo', label: 'Solo', icon: 'user', order: -1, onClick: createSolo }],
      createLabel: 'Gegeneinander spielen', createIcon: 'users', onCreate: create,
      onJoin: code => join(code), codeMax: 6, codeNumeric: false, codePlaceholder: '6-stelliger Code', status: ['#onlineStatus'],
    });
  }
  function wire() {
    $('#lobbyCode').onclick = () => navigator.clipboard?.writeText(online?.code || '').then(() => { $('#lobbyHint').textContent = 'Code kopiert'; }).catch(() => {});
    $('#lobbyRounds').onclick = e => { const b = e.target.closest('[data-rounds]'); if (b && !b.disabled) setLobby(b.dataset.rounds === 'endless' ? { endless: true } : { endless: false, total: Number(b.dataset.rounds) }); };
    $('#lobbyTimers').onclick = e => { const b = e.target.closest('[data-seconds]'); if (b && !b.disabled) setLobby({ seconds: Number(b.dataset.seconds) }); };
    $('#lobbyStart').onclick = startOnline;
    $('#submitBtn').onclick = () => (mode === 'online' ? submitOnline() : submitDaily());
    $('#guess').addEventListener('beforeinput', onGuessBeforeInput);
    $('#guess').addEventListener('input', onGuessInput);
    $('#guess').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (!$('#submitBtn').disabled) $('#submitBtn').click(); } });
    $('#unitSelect').addEventListener('change', onUnitChange);
    $('#explainSum').addEventListener('click', () => { $('#explainSum').textContent = $('#explain').open ? 'Rechenweg anzeigen' : 'Rechenweg verbergen'; });   // Klick kommt vor dem Umschalten von <details>
    $('#nextBtn').onclick = () => {
      if (mode === 'online') { $('#nextBtn').disabled = true; rpc('estimation_room_ready', roomArgs()).catch(() => { $('#nextBtn').disabled = false; }); return; }
      renderDaily();
    };
    $('#stopEndlessBtn').onclick = () => { if (online?.isHost) rpc('estimation_room_finish', roomArgs()).catch(() => {}); };
    const backToMenu = () => { mode = 'home'; show('home'); };
    $('#backBtn').onclick = () => { if (mode !== 'online') backToMenu(); };
    $('#closeResult').onclick = () => $('#backBtn').click();
    $('#finalAgain').onclick = () => { if (online?.isHost) rpc('estimation_room_start', roomArgs()).catch(e => { $('#finalBoard').insertAdjacentHTML('beforeend', `<p class="result-empty">${esc(e.message)}</p>`); }); };
    $('#dailyBack').onclick = backToMenu;
    $('#dailyRanking').addEventListener('click', e => { if (e.target.closest('[data-login]')) { try { window.SpioniroAccountUI?.openLogin?.({}); } catch (_) {} } if (e.target.closest('[data-retry]')) loadFriendsBoard(); });
    $('#finalLeave').onclick = () => { if (online) leave(); };
    $('#inviteBtn').onclick = openInvite; $('#inviteClose').onclick = closeInvite; $('#inviteShareToggle').onclick = toggleShare;
    $('#inviteCopy').onclick = copyLink; $('#inviteCopyButton').onclick = copyLink; $('#inviteNativeShare').onclick = nativeShare;
    $('#inviteModal').onclick = e => { if (e.target === $('#inviteModal')) closeInvite(); const b = e.target.closest('[data-invite-user]'); if (b) sendInvite(b); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#inviteModal').classList.contains('hidden')) closeInvite(); });
    // Zurück zum Hub: eine laufende Lobby sauber verlassen
    // Pfeil oben links: auf der Startseite zum Hub; in Lobby/Spiel nur den Raum verlassen (mit Warnung) → Startseite des Spiels
    $('#backLink').addEventListener('click', async e => {
      if (!online) return; e.preventDefault();
      const ok = online.solo
        ? await window.SpioniroUI.confirm({ title: 'Spiel beenden?', text: 'Du kehrst zur Startseite zurück. Deine Punkte dieser Partie gehen verloren.', ok: 'Beenden', cancel: 'Weiterspielen' })
        : await window.SpioniroUI.confirm({ title: 'Lobby verlassen?', text: 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.', ok: 'Verlassen', cancel: 'Bleiben' });
      if (ok && online) leave();
    });
    calc = window.EstimationCalculator.init({
      trigger: $('#calcBtn'), overlay: $('#calcOverlay'), inertTargets: [$('#app')],
      getUnitLabel: () => cur().label || q.baseUnit, onApply: applyCalcResult,
    });
  }

  function boot() {
    mountMenu(); wire();
    const requestedJoin = new URLSearchParams(location.search).get('join');
    if (requestedJoin && /^[A-Z0-9]{6}$/i.test(requestedJoin)) {
      $('#smCode').value = requestedJoin.toUpperCase();
      const go = () => join(requestedJoin.toUpperCase());
      window.SpioniroOnlineGate ? window.SpioniroOnlineGate.run(go, { invite: true }) : go();
    } else if (new URLSearchParams(location.search).get('daily') === '1') startDaily();   // „Daily Schätzfragen“ vom Hub: direkt in die erste offene Frage
    else if ('requestIdleCallback' in window) requestIdleCallback(() => { try { prefetchDaily(); } catch (_) {} }, { timeout: 3000 });
    else setTimeout(() => { try { prefetchDaily(); } catch (_) {} }, 1500);
    window.__estimation = { get mode() { return mode; }, get daily() { return daily; }, get online() { return online; }, get unit() { return { key: q.key, opts: q.opts, baseValue: q.baseValue, derived: q.derived }; },
      // Nur lokal (Tests/Vorschau): Endstand ohne Raum anzeigen
      previewSolution(o) { if (!['localhost', '127.0.0.1'].includes(location.hostname)) return; mode = 'daily'; showSolution(o); },
      previewFriends(res) { if (!['localhost', '127.0.0.1'].includes(location.hostname)) return; show('dailyDone'); renderFriends($('#dailyRanking'), res); },
      previewFinal(people, scores, isHost) { if (!['localhost', '127.0.0.1'].includes(location.hostname)) return; online = { roomId: 'preview-' + Date.now(), code: 'TEST00', isHost: !!isHost, state: { phase: 'final', round: 3, scores }, people, version: 1 }; mode = 'online'; renderFinal(); } };   // für Tests
  }
  boot();
})();
