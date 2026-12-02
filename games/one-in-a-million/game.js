/**
 * game.js – One in a Million: Menüs, Spielablauf, Räume, Ergebnis (verbindet OiamLogic, OiamWorld, OiamNet).
 *
 * Ablauf einer Frage (Solo wie Mehrspieler, angelehnt an das Referenzspiel):
 *   Fragekarte erscheint an der aktuellen Tiefe → „Die Uhr startet in 3“ → 25 s Antwortzeit. Jeder Versuch geht an den
 *   Server: unbekannt → kurzer Hinweis, weiter tippen; ähnlich → „Meinst du …?“, nochmal Senden bestätigt; gültig → das
 *   Wort sinkt (Strecke = Seltenheit), Kamera folgt, Tiefenanzeige zählt mit → Ergebniskarte → „Tiefer ▼“ (Solo) bzw.
 *   Rundenübersicht (Raum, Server schaltet weiter). Zeit abgelaufen → „Nichts gefunden“, 0 m.
 * Verbindlich ist immer der Server (Tiefe, Timer, Ergebnisse); Animationen lesen nur. Neuladen → weiter am Serverstand.
 */
(function () {
  'use strict';
  const L = window.OiamLogic, N = window.OiamNet;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = t => { try { window.SpioniroUI && window.SpioniroUI.toast(t); } catch (_) { } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const avatar = a => (window.SpioniroUI && window.SpioniroUI.avatar ? window.SpioniroUI.avatar(a || '', '') : '');
  const PCOLORS = ['#ffd23f', '#3fa7ff', '#ff5fa2', '#3ddc84', '#9b6bff', '#ff8f3d', '#2ee6c9', '#ffa3cb', '#c6f36b', '#ff4d5e', '#c8bdec', '#f8e16c'];
  const PREFS_KEY = 'oiam-prefs';
  let prefs = { reduced: null, theme: 'earth' };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch (_) { }
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (_) { } };
  const sysReduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
  const reduced = () => (prefs.reduced == null ? sysReduced() : !!prefs.reduced);

  // ── Zustand ───────────────────────────────────────────────────────────────
  let world = null, meta = null, clockOff = 0, startMenu = null;
  let mode = 'menu';                       // menu | solo | room
  let run = null;                          // Solo-Lauf (Server)
  let q = null;                            // offene Frage { key, prompt, opened, deadline, total, idx, depth }
  let phase = 'idle';                      // idle | preview | answer | busy | sinking | landed
  let pending = null;                      // offener Vorschlag { raw, name }
  let timerRaf = 0, sending = false;
  let room = null, watcher = null, view = null, lobbyUi = null, roundShown = 0, sinkPromise = null, revealShown = 0;
  let starting = false;                    // Start läuft (verhindert, dass das Wiederaufnehmen beim Laden dazwischenfunkt)
  const srvNow = () => Date.now() + clockOff;
  function syncClock(now) { if (now) { const off = now - Date.now(); clockOff = Math.abs(off - clockOff) > 400 ? off : clockOff * 0.7 + off * 0.3; } }

  // ── Bildschirme ───────────────────────────────────────────────────────────
  // name: 'home' | 'lobby' | 'final' (Menüebene) oder null (Spielansicht: Welt, HUD, Antwortfeld)
  function show(name) {
    // Wechsel Menü → Spiel = neues Match oder Wiedereinstieg: Welt leeren, die Spur wird aus dem Serverstand neu gezeichnet
    if (!name && document.body.dataset.mode !== 'play') { world.reset(); roundShown = 0; }
    // Fokus nicht auf einem Knopf des Menüs oder der Kopfzeile hängen lassen (sonst steht der gelbe Fokusrahmen im Spiel)
    if (!name) { const f = document.activeElement; if (f && f !== document.body && f.id !== 'answerInput' && f.blur) f.blur(); }
    document.body.dataset.mode = name ? 'menu' : 'play';
    document.body.classList.toggle('in-game', !name);       // Plattformleiste (page-chrome.js) blendet Zurück/Einstellungen im Spiel aus
    $('scrHome').hidden = name !== 'home'; $('scrLobby').hidden = name !== 'lobby'; $('scrFinal').hidden = name !== 'final';
    $('scrDaily').hidden = name !== 'daily';
    $('hud').hidden = !!name;
    if (name) { setAnswer(false); hideLanded(); $('round').classList.add('hidden'); }
    if (name === 'home' || name === 'lobby') { world.surface(0); world.trail([]); world.setOthers([]); world.setMe(0); }
  }
  function setStatus(t, err) { const el = $('homeStatus'); el.textContent = t || ''; el.classList.toggle('error', !!err); }

  // ── Kopfzeile ─────────────────────────────────────────────────────────────
  function hudDepth(m) {
    const el = $('hudDepth'), t = L.fmtDepth(m);
    if (el.textContent === t) return;
    el.textContent = t;
    if (world && world.busy) return;                         // während der Fahrt zählt die Anzeige nur mit
    const box = el.parentElement; box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
  }
  let stripSig = '';
  function hudRound(idx, total, results) {
    $('hudRound').textContent = idx < total ? `Frage ${idx + 1} von ${total}` : 'Geschafft';
    const cells = Array.from({ length: total }, (_, i) => {
      const r = results && results[i];            // nur abgeschlossene Fragen stehen in results
      if (!r) return { i, cls: i === idx ? 'cur' : '', txt: String(i + 1), tc: '' };
      const t = Number(r.tier), m = Number(r.m) || 0;
      return { i, cls: 'done' + (t < 0 || !m ? ' miss' : '') + (t >= 5 ? ' gold' : ''), txt: m ? '+' + L.fmtNum(m) : '0', tc: t >= 0 ? L.tier(t).color : L.MISS.color, name: t >= 0 ? L.tier(t).name : L.MISS.name };
    });
    const sig = cells.map(c => c.cls + c.txt).join('|');
    if (sig === stripSig) return;
    const before = stripSig.split('|'); stripSig = sig;
    $('hudDots').innerHTML = cells.map((c, k) => `<i class="${c.cls}${before[k] !== undefined && before[k] !== c.cls + c.txt && c.cls.startsWith('done') ? ' pop' : ''}"${c.tc ? ` style="--tc:${c.tc}"` : ''} title="Frage ${c.i + 1}${c.name ? ': ' + esc(c.name) : ''}">${esc(c.txt)}</i>`).join('');
  }


  // ── Antwortfeld, Timer, Hinweise ──────────────────────────────────────────
  function setAnswer(on) { $('answer').classList.toggle('hidden', !on); if (!on) { stopTimer(); msg(''); } }
  function msg(html, kind) { const el = $('answerMsg'); el.innerHTML = html || ''; el.className = 'answer-msg' + (kind ? ' is-' + kind : ''); if (kind === 'reject') { void el.offsetWidth; el.classList.add('shake'); } }
  function lockInput(lock) { $('answerInput').disabled = lock; $('answerSend').disabled = lock; }
  function stopTimer() { cancelAnimationFrame(timerRaf); timerRaf = 0; }
  function startTimer(onEnd) {
    stopTimer();
    const arc = $('timerArc'), num = $('timerNum'), C = 2 * Math.PI * 19, total = q.deadline - q.opened;
    arc.style.strokeDasharray = C;
    let lastS = -1;
    const step = () => {
      const now = srvNow();
      if (now < q.opened) {                 // Ankündigung: Frage steht, Uhr läuft noch nicht
        const s = Math.ceil((q.opened - now) / 1000);
        if (s !== lastS) { lastS = s; world.note(`Die Uhr startet in ${s}`); num.textContent = Math.round(total / 1000); }
        arc.style.strokeDashoffset = 0;
        timerRaf = requestAnimationFrame(step); return;
      }
      if (phase === 'preview') { phase = 'answer'; lockInput(false); world.note('▼ seltene Antworten sinken tiefer ▼'); focusInput(); }
      const left = Math.max(0, q.deadline - now);
      arc.style.strokeDashoffset = C * (1 - left / total);
      const s = Math.ceil(left / 1000);
      if (s !== lastS) { lastS = s; num.textContent = s; $('answerTimer').classList.toggle('urgent', s <= 5); }
      if (left <= 0) { stopTimer(); onEnd(); return; }
      timerRaf = requestAnimationFrame(step);
    };
    timerRaf = requestAnimationFrame(step);
  }
  function focusInput() { const i = $('answerInput'); try { i.focus({ preventScroll: true }); } catch (_) { i.focus(); } }
  // Frage aufbauen und Ankündigung + Timer starten (gemeinsam für Solo und Raum)
  async function openQuestion(o, descendMs, onTimeUp) {
    q = o; pending = null; phase = 'preview';
    hideLanded(); $('round').classList.add('hidden');
    world.setMe(o.depth); hudDepth(o.depth);
    world.question({ kicker: `Frage ${o.idx + 1} von ${o.total}`, prompt: o.prompt, depth: o.depth, note: 'Gleich geht’s los …' });
    const input = $('answerInput'); input.value = ''; lockInput(true); msg('');
    setAnswer(true);
    await world.descend(o.depth, descendMs);
    if (q !== o || phase !== 'preview') return;
    startTimer(onTimeUp);
  }
  // Versuch auswerten (Server-Antwort mit final = false): Hinweis, Feld bleibt aktiv, Timer läuft weiter
  function attemptFeedback(res, text) {
    const r = res || {};
    if (r.st === 'suggest') {
      pending = { raw: text, name: r.name };
      msg(`<span class="sg-from">„${esc(text)}“</span><span class="sg-arrow">→</span><b>„${esc(r.name)}“</b><small>Nochmal senden bestätigt · oder ändern</small>`, 'suggest');
    } else if (r.st === 'vague') {              // Sammelbegriff: passt zu mehreren Antworten – genauer werden
      pending = null; msg(`„${esc(text)}“ ist zu ungenau – welche genau?`, 'vague');
      const i = $('answerInput'); if (!matchMedia('(pointer: coarse)').matches) i.select();
    } else if (r.st === 'limit') {
      pending = null; msg('Zu viele Versuche für diese Frage.', 'reject');
    } else if (r.st === 'empty') {
      pending = null; msg('Tippe zuerst eine Antwort ein.', 'reject');
    } else {
      pending = null; msg(`„${esc(text)}“ kennen wir nicht – versuch etwas anderes`, 'reject');
      const i = $('answerInput'); if (!matchMedia('(pointer: coarse)').matches) i.select();
    }
    focusInput();
  }
  // Ergebnis einer Frage: Wort sinkt (oder „Nichts gefunden“), danach die Ergebniskarte
  async function playResult(r, from, opts) {
    phase = 'sinking'; setAnswer(false);
    const t = Number(r.tier), m = Number(r.m) || 0;
    if (r.st === 'ok' && m > 0) await world.sink({ word: r.name || r.raw, from, tier: t, m });
    else { await world.miss({ word: r.raw, from }); hudDepth(from); }
    phase = 'landed';
    showLanded(r, opts);
  }
  function showLanded(r, opts) {
    const ok = r.st === 'ok' && Number(r.m) > 0, t = ok ? L.tier(Number(r.tier)) : L.MISS;
    const card = $('landed');
    card.style.setProperty('--tc', t.color);
    card.classList.toggle('is-gold', ok && Number(r.tier) === 5);
    card.classList.toggle('is-miss', !ok);
    $('landedTier').textContent = t.name;
    $('landedWord').textContent = ok ? `„${r.name}“` : r.raw ? `„${r.raw}“` : 'Keine Antwort';
    $('landedM').textContent = ok ? `+${L.fmtNum(r.m)} m` : '+0 m';
    $('landedBlurb').textContent = ok ? (r.how === 'confirmed' || (r.raw && L.norm(r.raw) !== L.norm(r.name)) ? `${t.blurb} (Eingabe: „${r.raw}“)` : t.blurb) : r.raw ? 'Diese Antwort haben wir nicht gefunden.' : t.blurb;
    const next = $('landedNext');
    next.classList.toggle('hidden', !opts.next);
    if (opts.next) { next.textContent = opts.nextText || 'Tiefer ▼'; next.onclick = opts.next; }
    $('landedWait').classList.toggle('hidden', !opts.wait);
    $('landedWait').textContent = opts.wait || '';
    card.classList.remove('hidden', 'in'); void card.offsetWidth; card.classList.add('in');
    if (opts.next) setTimeout(() => { if (!card.classList.contains('hidden')) next.focus({ preventScroll: true }); }, 60);
  }
  function hideLanded() { $('landed').classList.add('hidden'); }

  // ── „One in a Million aufdecken“ ──────────────────────────────────────────
  // Nur ganz am Ende: in der Antwortliste des Ergebnisbildschirms, je Frage ein Knopf. Die Antwort liegt erst nach dem
  // Antippen im Browser – der Server gibt sie erst heraus, wenn die Partie beendet ist (oiam_run_jackpot/oiam_room_jackpot).
  // Schlüssel je Frage einer Partie, damit eine aufgedeckte Antwort beim Neuzeichnen der Liste sichtbar bleibt.
  const JP_STORE = 'oiam-jp';
  const jpCache = new Map((() => { try { return JSON.parse(sessionStorage.getItem(JP_STORE) || '[]'); } catch (_) { return []; } })()), jpLoaders = new Map();
  const jpSave = () => { try { sessionStorage.setItem(JP_STORE, JSON.stringify([...jpCache].slice(-60))); } catch (_) { } };
  const JP_BTN = '<i class="jp-gem" aria-hidden="true"></i>One in a Million aufdecken';
  function jpHtml(key) {
    if (!jpCache.has(key)) return `<button type="button" class="btn jp-btn" data-jp="${esc(key)}">${JP_BTN}</button>`;
    const j = jpCache.get(key);
    if (!j) return '<p class="jp-none">Für diese Frage ist noch keine One-in-a-Million-Antwort hinterlegt.</p>';
    const found = Array.isArray(j.found)
      ? (j.found.length ? `Gefunden von: ${j.found.map(id => esc(pName(id))).join(', ')}` : 'Diesmal hat sie niemand gefunden.')
      : (j.found ? 'Genau die hast du gefunden!' : '');
    const why = String(j.reason || '').trim();
    return `<div class="jp-card"><small class="jp-kicker">One in a Million</small><b class="jp-name">${esc(j.name)}</b>${why ? `
      <p class="jp-why">${esc(why)}</p>` : ''}${found ? `<p class="jp-found">${found}</p>` : ''}</div>`;
  }
  function jpSlot(jp) {
    if (!jp) return '';
    jpLoaders.set(jp.key, jp.load);
    return `<div class="jp${jpCache.has(jp.key) ? ' open' : ''}" data-jp-slot="${esc(jp.key)}">${jpHtml(jp.key)}</div>`;
  }
  async function jpReveal(btn) {
    const key = btn.dataset.jp, load = jpLoaders.get(key);
    if (!load || btn.disabled) return;
    btn.disabled = true; btn.textContent = 'Wird aufgedeckt …';
    try {
      jpCache.set(key, (await load()) || null); jpSave();
      document.querySelectorAll('[data-jp-slot]').forEach(el => { if (el.dataset.jpSlot === key) { el.innerHTML = jpHtml(key); el.classList.add('open'); } });
    } catch (e) { btn.disabled = false; btn.innerHTML = JP_BTN; toast(N.friendly(e)); }
  }
  // Solo: Frage idx dieses Laufs · Raum: Runde n (1-basiert) der aktuellen Partie
  const soloJp = (r, idx) => ({ key: `s:${r.id}:${idx}`, load: () => N.runJackpot(r, idx) });
  const roomJp = (n) => { const rm = room, g = Number(st().game) || 0; return { key: `r:${rm.roomId}:${g}:${n}`, load: () => N.roomJackpot(rm, n) }; };

  // ── Solo ──────────────────────────────────────────────────────────────────
  async function loadMeta() {
    if (!N.available()) { setStatus('Offline – das Spiel braucht eine Verbindung zum Server.', true); return; }
    try { meta = await N.meta(); syncClock(meta.now); renderMenuMeta(); }
    catch (e) { setStatus(N.friendly(e), true); }
  }
  function renderMenuMeta() {
    if (!meta || !startMenu) return;
    const d = meta.daily;
    startMenu.update('smDaily', { sub: d && d.status === 'done' ? `Erledigt · ${L.fmtDepth(d.depth)} · zur Rangliste` : d ? `Weiterspielen · Frage ${d.idx + 1} von ${d.total || 5}` : '5 Fragen · heute für alle gleich' });
    if (d && d.status === 'done') prefetchDaily({ id: d.id, secret: d.secret });
    const b = meta.best;
    $('menuBest').textContent = b ? `Rekord Daily ${L.fmtDepth(b.daily)} · Rekord Endlos ${L.fmtDepth(b.unlimited)} · ${L.fmtNum(b.oiam)}× One in a Million` : `${L.fmtNum(meta.questions)} Fragen · mit Konto zählen Rekorde und die Daily-Rangliste.`;
  }
  // Daily-Knopf: schon gespielt → sofort die Tagesrangliste (Lauf aus oiam_meta, kein neuer Spielstart nötig)
  function startDaily() {
    const d = meta && meta.daily;
    if (d && d.status === 'done') return openDaily({ id: d.id, secret: d.secret, day: meta.day, depth: d.depth });
    return startSolo('daily');
  }
  async function startSolo(m) {
    if (!N.available()) { setStatus('Keine Verbindung zum Server.', true); return; }
    if (starting) return;
    starting = true; setStatus('Lade …');
    try { const r = await N.runStart(m); setStatus(''); await enterRun(r); }
    catch (e) { setStatus(N.friendly(e), true); }
    finally { starting = false; }
  }
  async function enterRun(r) {
    run = r; mode = 'solo'; syncClock(r.now);
    // Daily schon gespielt: sofort die Tagesrangliste, ohne Auftauch-Animation (vorher lange Wartezeit)
    if (r.status === 'done' && r.mode === 'daily') { N.forgetRun(); mode = 'menu'; return openDaily(r); }
    if (r.status === 'done') { N.forgetRun(); return finishSolo(); }
    show(null);
    world.trail(trailOf(r.results));
    hudRound(r.idx, r.total, r.results); hudDepth(r.depth);
    if (r.q) return askSolo(r.q, 0);
    await nextSolo(true);
  }
  const trailOf = results => (results || []).map(x => ({ word: x.name || x.raw, d1: x.d1, m: Number(x.m) || 0, tier: Number(x.tier) }));
  async function nextSolo(first) {
    hideLanded();
    let r;
    try { r = await N.runState(run, true); } catch (e) { return failSolo(e); }
    run = Object.assign(run, r); syncClock(r.now);
    if (run.status === 'done') return finishSolo();
    hudRound(run.idx, run.total, run.results);
    askSolo(run.q, first ? 1200 : 2200);
  }
  function askSolo(sq, descendMs) {
    openQuestion({ prompt: sq.prompt, opened: Number(sq.opened), deadline: Number(sq.deadline), idx: run.idx, total: run.total, depth: run.depth }, descendMs, () => timeUpSolo());
  }
  async function submitSolo(text, confirm) {
    const idx = run.idx, before = run.depth;
    let res;
    try { res = await N.runAnswer(run, idx, text, confirm); }
    catch (e) { if (/nicht offen|Uhr läuft/.test(e.message)) return; toast(N.friendly(e)); return; }
    if (!res.final) { attemptFeedback(res.result, text); return; }
    stopTimer();
    run = Object.assign(run, res.run); syncClock(res.run.now);
    hudRound(idx, run.total, run.results);       // bis zum Weiterschalten: beantwortete Frage
    await playResult(res.result, before, soloNext());
  }
  // Ergebniskarte im Solo: weiter bzw. nach der letzten Frage zum Ergebnis (dort lassen sich die Jackpots aufdecken)
  const soloNext = () => run.status === 'done'
    ? { next: () => finishSolo(), nextText: 'Ergebnis ▶' }
    : { next: () => nextSolo(false) };
  async function timeUpSolo() {
    lockInput(true);
    while (sending) await sleep(80);
    if (phase !== 'answer' && phase !== 'preview') return;
    const before = run.depth, idx = run.idx;
    let r;
    for (let i = 0; i < 6; i++) {           // der Server wertet die Frage nach Frist + 1,5 s als „Zeit abgelaufen“
      try { r = await N.runState(run, false); } catch (e) { return failSolo(e); }
      if (r.idx > idx || r.status === 'done') break;
      await sleep(400);
    }
    run = Object.assign(run, r); syncClock(r.now);
    hudRound(idx, run.total, run.results);
    await playResult(run.results[idx] || { st: 'timeout', raw: '' }, before, soloNext());
  }
  function failSolo(e) {
    toast(N.friendly(e));
    showLanded({ st: 'error', raw: '' }, { next: async () => { try { const r = await N.runState(run, false); run = Object.assign(run, r); enterRun(run); } catch (err) { toast(N.friendly(err)); } }, nextText: 'Erneut versuchen' });
    $('landedTier').textContent = 'Keine Verbindung';
  }
  async function finishSolo() {
    mode = 'menu'; stopTimer(); hideLanded(); setAnswer(false);
    N.forgetRun();
    N.addRecent((run.results || []).map(x => Number(x.q)));
    await world.surface(reduced() ? 0 : 1600);
    if (run.mode === 'daily') { dailyCache = null; loadMeta(); return openDaily(run); }   // nach der Daily zuerst die Tagesrangliste
    renderFinal({
      kicker: run.mode === 'daily' ? `Daily · ${fmtDay(run.day)}` : `Endlos · ${run.total} Fragen`,
      depth: run.depth, results: run.results || [], examples: run.examples, appeal: true, daily: run.mode === 'daily', jp: soloJpOf(run),
      record: meta && meta.best ? (run.mode === 'daily' ? meta.best.daily : meta.best.unlimited) : null,
      again: run.mode === 'daily' ? { text: 'Endlos spielen', fn: () => startSolo('unlimited') } : { text: 'Nochmal', fn: () => startSolo('unlimited') },
      share: { daily: run.mode === 'daily', day: run.day, total: run.total },
    });
    loadMeta();
  }
  // „Meine Antworten“ der Daily: die ausführliche Ergebnisansicht (mit Beispielen und „One in a Million aufdecken“)
  async function showMyDaily(r) {
    let full = r;
    if (!full.results || !full.examples) {
      $('dailyMine').disabled = true;
      try { full = Object.assign({}, r, await N.runState(r, false)); full.secret = r.secret; }
      catch (e) { toast(N.friendly(e)); return; }
      finally { $('dailyMine').disabled = false; }
    }
    run = full;
    renderFinal({
      kicker: `Daily · ${fmtDay(full.day)}`, depth: full.depth, results: full.results || [], examples: full.examples, appeal: true, daily: true, jp: soloJpOf(full),
      record: meta && meta.best ? meta.best.daily : null,
      again: { text: 'Endlos spielen', fn: () => startSolo('unlimited') },
      share: { daily: true, day: full.day, total: full.total }, board: () => openDaily(full),
    });
  }
  const soloJpOf = r => i => soloJp(r, i);
  function fmtDay(d) { try { return new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); } catch (_) { return d; } }

  // ── Ergebnis ──────────────────────────────────────────────────────────────
  function chartSvg(results) {
    const n = results.length, w = 320, h = 120, pad = 18, step = (w - pad * 2) / Math.max(1, n - 1 || 1);
    const yOf = m => 12 + (Math.min(1000, m) / 1000) * (h - 30);
    const grid = [250, 500, 750, 1000].map(m => `<line x1="${pad - 8}" x2="${w - pad + 8}" y1="${yOf(m)}" y2="${yOf(m)}" class="g"/>`).join('');
    const bars = results.map((r, i) => {
      const x = n === 1 ? w / 2 : pad + i * step, m = Number(r.m) || 0, c = m ? L.tier(Number(r.tier)).color : L.MISS.color;
      return `<line x1="${x}" x2="${x}" y1="12" y2="${yOf(m)}" class="s" style="stroke:${c}"/><circle cx="${x}" cy="${yOf(m)}" r="${m ? 7 : 5}" style="fill:${c}"/><text x="${x}" y="${h - 2}">${i + 1}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Tiefe je Frage">${grid}<line x1="${pad - 8}" x2="${w - pad + 8}" y1="12" y2="12" class="z"/>${bars}</svg><p class="oiam-chart-cap">Strecke je Frage · tiefer = seltener</p>`;
  }
  function reviewRows(results, examples, appeal, jp) {
    return results.map((r, i) => {
      const ok = r.st === 'ok' && Number(r.m) > 0, t = ok ? L.tier(Number(r.tier)) : L.MISS;
      const ex = (examples && examples[i]) || [];
      const common = ex.filter(e => Number(e.tier) === 0).map(e => esc(e.name)), rare = ex.filter(e => Number(e.tier) >= 4).map(e => `<span style="--tc:${L.tier(Number(e.tier)).color}">${esc(e.name)}</span>`);
      const exHtml = common.length || rare.length ? `<p class="rv-ex">${common.length ? `Naheliegend: ${common.join(', ')}` : ''}${common.length && rare.length ? ' · ' : ''}${rare.length ? `Tief: ${rare.join(', ')}` : ''}</p>` : '';
      const ap = appeal && r.st === 'timeout' && r.raw ? (r.appealed ? '<span class="rv-ap done">Gemeldet</span>' : `<button type="button" class="rv-ap" data-appeal="${i}">„${esc(r.raw)}“ war richtig</button>`) : '';
      return `<li style="--tc:${t.color}"><p class="rv-q">${i + 1}. ${esc(r.prompt || '')}</p>
        <div class="rv-a"><b>${ok ? esc(r.name) : r.raw ? `<s>${esc(r.raw)}</s>` : '—'}</b><span class="rv-t">${esc(t.name)}</span><span class="rv-m">+${L.fmtNum(r.m || 0)} m</span></div>${exHtml}${ap}${jp ? jpSlot(jp(i)) : ''}</li>`;
    }).join('');
  }
  let countupRaf = 0;
  // Levelsystem (progress.js): One-in-a-Million-Partien schalten Profilrahmen frei → neuen Stand holen (meldet Neues)
  // und den Weg zum nächsten Rahmen unter dem Rekord zeigen. Gezählt wird serverseitig.
  function showFrameProgress() {
    const P = window.SpioniroProgress, A = window.SpioniroAccount, el = $('finalProgress');
    if (!el) return;
    el.hidden = true;
    if (!P || !A || !A.isLoggedIn || !A.isLoggedIn()) return;
    P.me(true).then(() => {
      const next = (P.cached() && P.cached().next || []).find(x => x.track === 'oiam_games');
      el.textContent = next ? `${next.label}: ${next.value} von ${next.threshold} Partien` : '';
      el.hidden = !el.textContent;
    }).catch(() => { });
  }
  function renderFinal(o) {
    show('final');
    $('finalKicker').textContent = o.kicker;
    cancelAnimationFrame(countupRaf);
    const t0 = performance.now(), dur = reduced() ? 1 : 1400;
    const step = now => { const p = Math.min(1, (now - t0) / dur); $('finalDepth').textContent = L.fmtDepth(o.depth * L.easeOutCubic(p)); if (p < 1) countupRaf = requestAnimationFrame(step); };
    countupRaf = requestAnimationFrame(step);
    $('finalLayer').textContent = `bis in die ${L.theme(prefs.theme).zone} „${L.layerAt(o.depth, prefs.theme).name}“`;
    $('finalVerdict').textContent = L.verdict(o.depth, o.results.length, prefs.theme);
    const rec = $('finalRecord');
    rec.textContent = o.place ? o.place : o.record == null ? 'Mit Konto werden Rekorde gespeichert.' : o.depth > o.record ? 'Neuer persönlicher Rekord!' : `Dein Rekord: ${L.fmtDepth(o.record)}`;
    rec.classList.toggle('new', !!o.place && /^Platz 1 /.test(o.place) || (o.record != null && o.depth > o.record));
    $('finalChart').innerHTML = chartSvg(o.results);
    $('finalReview').innerHTML = reviewRows(o.results, o.examples, o.appeal, o.jp);
    showFrameProgress();
    $('finalBoard').classList.toggle('hidden', !o.board);
    if (o.board) $('finalBoard').onclick = o.board;
    $('finalRankBox').classList.toggle('hidden', !o.rank);
    if (o.rank) $('finalRank').innerHTML = o.rank;
    const again = $('finalAgain');
    again.classList.toggle('hidden', !o.again);
    if (o.again) { again.textContent = o.again.text; again.disabled = !!o.again.disabled; again.onclick = o.again.fn; }
    $('finalLobby').classList.toggle('hidden', !o.lobby);
    if (o.lobby) $('finalLobby').onclick = o.lobby;
    $('finalShare').onclick = () => share(Object.assign({ depth: o.depth, results: o.results, oiam: o.results.filter(x => Number(x.tier) === 5).length }, o.share));
    try { document.querySelector('#scrFinal').scrollTop = 0; } catch (_) { }
  }
  async function share(o) {
    const text = L.shareText(Object.assign({ url: location.origin + '/games/one-in-a-million/' }, o));
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (_) { return; }
    try { await navigator.clipboard.writeText(text); toast('Ergebnis kopiert.'); } catch (_) { toast('Kopieren nicht möglich.'); }
  }
  // ── Tagesrangliste (Daily) ────────────────────────────────────────────────
  // Erscheint nach der Daily und beim erneuten Antippen von „Daily“. Wie bei Wordle: Medaillen für Platz 1–3, Profilbild
  // und Name, „Du“-Marke, Tiefe rechts. Darunter je Spieler ein Balken aus den Tiefen der sieben Antworten (Farbe = Stufe)
  // und – sobald man selbst fertig ist – die Antworten. Die eigene Zeile ist aufgeklappt (mit Fragen), andere per Antippen.
  // Der Server gibt Antworten erst heraus, wenn die eigene Daily beendet ist (oiam_daily_board, reveal).
  let dailyRun = null, dailyScope = 'all', dailyCache = null, dailyReq = 0;
  const dailyKey = (scope, r) => `${scope}:${r && r.id || ''}:${N.loggedIn() ? 1 : 0}`;
  function prefetchDaily(r) {
    const key = dailyKey('all', r);
    if (dailyCache && dailyCache.key === key && Date.now() - dailyCache.at < 60e3) return dailyCache.p;
    const p = N.board('all', null, r);
    dailyCache = { key, at: Date.now(), p };
    p.catch(() => { if (dailyCache && dailyCache.p === p) dailyCache = null; });
    return p;
  }
  function openDaily(r, scope) {
    dailyRun = r ? { id: r.id, secret: r.secret, day: r.day, depth: r.depth, results: r.results, examples: r.examples, total: r.total, mode: 'daily' } : dailyRun;
    dailyScope = scope || 'all';
    mode = 'menu';
    show('daily');
    $('dailyKicker').textContent = `Daily · ${fmtDay((dailyRun && dailyRun.day) || (meta && meta.day) || '')}`;
    document.querySelectorAll('[data-dboard]').forEach(b => b.classList.toggle('is-on', b.dataset.dboard === dailyScope));
    $('dailyMine').hidden = !dailyRun;
    loadDaily();
    try { document.querySelector('#scrDaily').scrollTop = 0; } catch (_) { }
  }
  async function loadDaily() {
    const req = ++dailyReq, list = $('dailyList');
    const cached = dailyScope === 'all' && dailyCache && dailyCache.key === dailyKey('all', dailyRun) ? dailyCache.p : null;
    if (!list.children.length || list.dataset.scope !== dailyScope) list.innerHTML = '<li class="muted">Lade Rangliste …</li>';
    try {
      const b = await (cached || N.board(dailyScope, null, dailyRun));
      if (req !== dailyReq) return;
      list.dataset.scope = dailyScope;
      renderDaily(b);
    } catch (e) { if (req === dailyReq) list.innerHTML = `<li class="muted">${esc(N.friendly(e))}</li>`; }
  }
  function renderDaily(b) {
    const rows = b.rows || [], prompts = b.prompts || [], max = Math.max(1, ...rows.map(x => Number(x.depth) || 0));
    const me = rows.find(x => x.me);
    const mine = me ? { depth: Number(me.depth) || 0, rank: me.rank } : dailyRun && dailyRun.depth != null ? { depth: Number(dailyRun.depth) || 0, rank: null } : null;
    // Eigene Antworten: aus der Rangliste (Konto) oder aus dem eigenen Lauf (Gast)
    const myAns = me && Array.isArray(me.answers) ? me.answers.map((a, k) => ({ n: a.n, t: Number(a.t), m: Number(a.m) || 0, q: prompts[k] || '' }))
      : dailyRun && Array.isArray(dailyRun.results) ? dailyRun.results.map((r, k) => { const ok = r.st === 'ok' && Number(r.m) > 0; return { n: ok ? r.name : r.raw, t: ok ? Number(r.tier) : -1, m: Number(r.m) || 0, q: r.prompt || prompts[k] || '' }; })
      : [];
    $('dailyHero').hidden = !mine;
    $('dailyTitle').textContent = mine ? 'Tagesergebnis' : 'Tagesrangliste';
    if (mine) {
      $('dailyDepth').textContent = L.fmtDepth(mine.depth);
      const found = myAns.length ? `${myAns.filter(a => a.t >= 0 && a.m > 0).length}/${myAns.length} gefunden` : '';
      const om = myAns.filter(a => a.t === 5).length;
      $('dailySub').textContent = [mine.rank ? `Platz ${mine.rank} von ${b.total}` : '', found, om ? `${om}× One in a Million` : ''].filter(Boolean).join(' · ');
    }
    const tc = t => (t >= 0 ? L.tier(t).color : L.MISS.color);
    $('dailyMineList').innerHTML = myAns.map((a, k) => { const ok = a.t >= 0 && a.m > 0;
      return `<li class="dm-row${ok ? '' : ' miss'}${a.t === 5 ? ' gold' : ''}" style="--tc:${tc(a.t)}"><span class="dm-n">${k + 1}</span>
        <span class="dm-a"><b>${ok ? esc(a.n) : a.n ? `<s>${esc(a.n)}</s>` : '—'}</b><small>${esc(a.q)}</small></span>
        <span class="dm-m"><b>+${L.fmtNum(a.m)} m</b><small>${esc(ok ? L.tier(a.t).name : L.MISS.name)}</small></span></li>`; }).join('');
    $('dailyList').innerHTML = rows.length ? rows.map((x, i) => dailyRow(x, i, max, prompts, b.reveal)).join('')
      : `<li class="muted">${dailyScope === 'friends' ? 'Noch kein Freund hat heute gespielt.' : 'Heute hat noch niemand gespielt.'}</li>`;
    $('dailyNote').textContent = !N.loggedIn() ? 'Mit Konto erscheinst du selbst in der Rangliste.'
      : !b.reveal ? 'Die Antworten der anderen siehst du, sobald du die Daily gespielt hast.' : '';
  }
  function dailyRow(x, i, max, prompts, reveal) {
    const rank = Number(x.rank) || i + 1, medal = rank <= 3, ans = Array.isArray(x.answers) ? x.answers : null;
    const pattern = ans ? ans.map(a => ({ t: Number(a.t), m: Number(a.m) || 0, n: a.n })) : String(x.pattern || '').split('').map(c => ({ t: c === 'x' ? -1 : Number(c), m: c === 'x' ? 0 : L.tier(Number(c)).m }));
    const tc = t => (t >= 0 ? L.tier(t).color : L.MISS.color);
    const bar = `<span class="d-bar" style="--w:${Math.max(2, Math.round((Number(x.depth) || 0) / max * 100))}%" aria-hidden="true">${pattern.map(p => `<i style="--tc:${tc(p.t)};flex-grow:${Math.max(p.m, 0)}"></i>`).join('')}</span>`;
    const who = window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.render
      ? window.SpioniroPlayerIdentity.render({ username: x.username, display_name: x.name, avatar: x.avatar }, { link: true })
      : `<span class="av">${avatar(x.avatar)}</span><span class="nm">${esc(x.name)}</span>`;
    // Antworten der anderen erst nach Antippen (die eigenen stehen schon oben)
    const canOpen = ans && !x.me;
    const detail = canOpen ? `<ol class="d-ans">${ans.map((a, k) => { const t = Number(a.t), ok = t >= 0 && Number(a.m) > 0;
      return `<li style="--tc:${tc(t)}"><span class="d-q">${k + 1}. ${esc(prompts[k] || '')}</span><b>${ok ? esc(a.n) : a.n ? `<s>${esc(a.n)}</s>` : '—'}</b><span class="d-t">${esc(ok ? L.tier(t).name : L.MISS.name)}</span><span class="d-m">+${L.fmtNum(Number(a.m) || 0)} m</span></li>`; }).join('')}</ol>` : '';
    return `<li class="d-row${medal ? ' top top' + rank : ''}${x.me ? ' me' : ''}"${canOpen ? ' data-drow aria-expanded="false"' : ''}>
      <div class="d-main"><span class="d-rank${medal ? ' medal' : ''}">${rank}</span><span class="d-who">${who}${x.me ? '<em class="d-you">Du</em>' : ''}</span>
        <span class="d-score"><b>${L.fmtDepth(x.depth)}</b><small>${Number(x.oiam) ? `${x.oiam}× One in a Million` : `${Number(x.ok) || 0}/${pattern.length || 5} gefunden`}</small></span>${canOpen ? '<span class="d-chev" aria-hidden="true"></span>' : ''}</div>
      ${bar}${detail}</li>`;
  }
  function countdownLoop() {
    if (meta && meta.next) {
      const ms = Math.max(0, meta.next - srvNow()), h = ms / 3600e3 | 0, m = ms / 60e3 % 60 | 0, s = ms / 1000 % 60 | 0;
      $('dailyCountdown').textContent = `Nächste Daily in ${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    setTimeout(countdownLoop, 1000);
  }

  // ── Räume ─────────────────────────────────────────────────────────────────
  const meId = () => view && view.me;
  const st = () => (view && view.state) || {};
  const isHost = () => st().host === meId();
  const profile = id => (st().profiles || {})[id] || {};
  const pColor = id => PCOLORS[Number(profile(id).c) % PCOLORS.length] || PCOLORS[0];
  const pName = id => profile(id).n || ((view && view.members || []).find(m => m.id === id) || {}).name || 'Spieler';
  const depthOf = id => Number((st().depth || {})[id]) || 0;
  async function createRoom() {
    if (starting) return;
    starting = true; setStatus('Lobby wird erstellt …');
    try { const v = await N.roomCreate({ rounds: 7, time: 25 }); setStatus(''); enterRoom(v); }
    catch (e) { setStatus(N.friendly(e), true); }
    finally { starting = false; }
  }
  async function joinRoom(code) {
    if (starting) return;
    starting = true; setStatus('Trete bei …');
    try { const v = await N.roomJoin(code); setStatus(''); enterRoom(v); }
    catch (e) { setStatus(N.friendly(e), true); show('home'); }
    finally { starting = false; }
    try { if (new URLSearchParams(location.search).has('join')) history.replaceState(null, '', location.pathname); } catch (_) { }
  }
  function enterRoom(v) {
    if (watcher) watcher.stop();
    mode = 'room'; room = { roomId: v.room_id, code: v.code, token: v.token };
    view = null; roundShown = 0; revealShown = 0;
    watcher = N.watch(room, onView, ok => $('connNote').classList.toggle('hidden', !!ok));
    onView(v);
  }
  function leaveRoom(text) {
    if (watcher) watcher.stop(); watcher = null;
    const r = room; room = null; view = null; mode = 'menu'; q = null; phase = 'idle';
    if (r && text !== false) N.roomLeave(r); else N.forgetRoom();
    clearSocial(); stopTimer(); show('home');
    if (text) setStatus(text, true);
    loadMeta();
  }
  function onView(v, same) {
    if (!v) { leaveRoom('Du bist nicht mehr in diesem Raum.'); return; }
    if (view && v.version < view.version) return;
    syncClock(v.now);
    view = v;
    if ((st().kicked || []).includes(meId())) { leaveRoom('Der Host hat dich aus dem Raum entfernt.'); return; }
    syncSocial();
    const ph = st().phase;
    if (ph === 'lobby') renderLobby();
    else if (ph === 'question') renderRoomQuestion();
    else if (ph === 'reveal') renderReveal();
    else if (ph === 'final') renderRoomFinal(same);
    renderOthers();
  }
  function ensureLobbyUi() {
    if (lobbyUi) return lobbyUi;
    lobbyUi = window.SpioniroMpLobby.create({
      root: $('lobby'), title: 'Lobby', gameId: 'oiam', gameName: 'One in a Million', maxPlayers: 12,
      joinUrl: code => '/games/one-in-a-million/?join=' + code,
      settings: [
        { key: 'rounds', label: 'Fragen', kind: 'stepper', min: 5, max: 15, step: 1 },
        { key: 'time', label: 'Antwortzeit', kind: 'chips', options: [[15, '15 s'], [25, '25 s'], [40, '40 s']] },
      ],
      onChange: (key, value) => configure({ [key]: value }),
      onStart: () => startRoom(),
      onKick: id => N.roomKick(room, id).then(onView).catch(e => toast(N.friendly(e))),
    });
    return lobbyUi;
  }
  let cfgTimer = 0, cfgPending = {};
  function configure(patch) {
    Object.assign(cfgPending, patch);
    view.state.settings = Object.assign({}, st().settings, patch);
    renderLobby();
    clearTimeout(cfgTimer);
    cfgTimer = setTimeout(async () => { const p = cfgPending; cfgPending = {}; try { onView(await N.roomConfigure(room, p)); } catch (e) { toast(N.friendly(e)); } }, 250);
  }
  async function startRoom() {
    lobbyUi && lobbyUi.status('Starte …');
    try { onView(await N.roomStart(room)); } catch (e) { lobbyUi && lobbyUi.status(N.friendly(e), true); }
  }
  function renderLobby() {
    show('lobby'); stopTimer(); q = null; phase = 'idle'; roundShown = 0; revealShown = 0;
    const ui = ensureLobbyUi(), s = st().settings || {}, members = view.members || [];
    ui.render({
      code: view.code, isHost: isHost(), cfg: s,
      players: members.map(m => ({ id: m.id, uid: m.id, name: m.name, avatar: m.avatar, dot: pColor(m.id), host: st().host === m.id, me: m.id === meId(), off: m.away > 25 })),
      summary: `${s.rounds} Fragen · ${s.time} s`,
      modeHint: 'Alle bekommen dieselben Fragen. Wer am Ende am tiefsten gegraben hat, gewinnt.',
      startText: 'Spiel starten', startDisabled: members.filter(m => m.away <= 25).length < 2,
      note: members.length < 2 ? 'Mindestens 2 Spieler – lade Freunde ein.' : '',
    });
  }
  // Mitspieler auf der Tiefenskala (Tiefe zu Beginn der Runde; neue Antworten bleiben bis zur Auflösung verborgen)
  function renderOthers() {
    const s = st(), players = s.players || [];
    if (mode !== 'room' || s.phase === 'lobby' || !players.length) { world.setOthers([]); $('hudPlace').classList.add('hidden'); return; }
    world.setOthers(players.filter(id => id !== meId()).map(id => ({ id, name: pName(id), color: pColor(id), depth: depthOf(id) })));
    const ranked = players.slice().sort((a, b) => depthOf(b) - depthOf(a));
    const place = ranked.findIndex(id => depthOf(id) === depthOf(meId())) + 1;
    $('hudPlace').classList.toggle('hidden', !players.includes(meId()));
    $('hudPlaceVal').textContent = `${place}/${players.length}`;
  }
  function resultsTrail() {
    const me = meId();
    return (st().results || []).map(r => { const a = r.a[me] || {}; return { word: a.name || a.raw, d1: r.d1[me], m: Number(a.m) || 0, tier: Number(a.tier) }; });
  }
  function renderRoomQuestion() {
    const s = st(), round = Number(s.round), me = meId(), player = (s.players || []).includes(me);
    show(null);
    const results = s.results || [];
    hudRound(round - 1, Number(s.total), results.map(r => r.a[me] || { tier: -1 }));
    if (roundShown !== round) {
      roundShown = round;
      world.trail(resultsTrail());
      const depth = depthOf(me);
      openQuestion({ prompt: s.q.prompt, opened: Number(s.startAt), deadline: Number(s.deadline), idx: round - 1, total: Number(s.total), depth }, round === 1 ? 1200 : 2000, () => timeUpRoom());
      if (!player) { lockInput(true); msg('Du schaust in dieser Partie zu.'); }
      else if (view.mine && view.mine.st === 'ok') {             // nach Neuladen: eigene Antwort steht schon fest
        stopTimer(); setAnswer(false); phase = 'landed';
        world.setMe(depth + Number(view.mine.m)); world.jump(depth + Number(view.mine.m)); hudDepth(depth + Number(view.mine.m));
        showLanded(view.mine, { wait: waitText() });
      }
    } else if (phase === 'landed') $('landedWait').textContent = waitText();
  }
  const waitText = () => { const s = st(), n = (s.players || []).length, a = Object.keys(s.answered || {}).length; return `Warte auf die anderen · ${a}/${n} fertig`; };
  async function submitRoom(text, confirm) {
    const round = Number(st().round), before = depthOf(meId());
    let res;
    try { res = await N.roomAnswer(room, round, text, confirm); }
    catch (e) { if (/vorbei|abgelaufen|nicht begonnen/.test(e.message)) return; toast(N.friendly(e)); return; }
    if (!res.final) { attemptFeedback(res.result, text); return; }
    stopTimer();
    watcher && watcher.now();
    sinkPromise = playResult(res.result, before, { wait: waitText() });
    world.setMe(before + (Number(res.result.m) || 0));
    await sinkPromise; sinkPromise = null;
  }
  function timeUpRoom() { lockInput(true); msg(''); if (phase === 'answer') world.note('Zeit abgelaufen – gleich kommt die Auflösung'); }
  // Auflösung: eigenes Ergebnis (falls noch nicht gezeigt), dann die Rundenübersicht mit allen Antworten
  async function renderReveal() {
    const s = st(), results = s.results || [], res = results[results.length - 1], me = meId();
    if (!res || revealShown === res.n) return;
    revealShown = res.n;
    show(null); stopTimer();
    const mine = res.a[me];
    if (sinkPromise) await sinkPromise;
    else if (phase !== 'landed' && mine && (s.players || []).includes(me)) {
      if (Number(s.revealUntil) - srvNow() > 3000) await playResult(mine, Number(res.d0[me]) || 0, {});
      else { world.jump(Number(res.d1[me]) || 0); showLanded(mine, {}); }
      await sleep(reduced() ? 300 : 1400);
    } else await sleep(reduced() ? 200 : 700);
    if (!view || st().phase !== 'reveal' || revealShown !== res.n) return;
    world.setMe(Number(res.d1[me]) || 0); hudDepth(Number(res.d1[me]) || 0);
    hudRound(res.n - 1, Number(s.total), results.map(r => r.a[me] || { tier: -1 }));
    const players = (s.players || []).slice().sort((a, b) => (Number(res.d1[b]) || 0) - (Number(res.d1[a]) || 0));
    $('roundTitle').textContent = `Frage ${res.n}: ${res.q.prompt}`;
    $('roundList').innerHTML = players.map((id, i) => {
      const a = res.a[id] || {}, ok = a.st === 'ok', t = ok ? L.tier(Number(a.tier)) : L.MISS;
      return `<li class="${id === me ? 'me' : ''}" style="--pc:${pColor(id)};--tc:${t.color}"><span class="rd-rank">${i + 1}.</span><span class="rd-av">${avatar(profile(id).a)}</span>
        <span class="rd-name">${esc(pName(id))}</span><b class="rd-ans">${ok ? esc(a.name) : '—'}</b><span class="rd-tier">${esc(t.name)}</span><span class="rd-m">+${L.fmtNum(a.m || 0)} m</span><span class="rd-total">${L.fmtDepth(res.d1[id])}</span></li>`;
    }).join('');
    hideLanded();
    $('round').classList.remove('hidden');
    renderOthers();
  }
  function renderRoomFinal(same) {
    const s = st(), me = meId(), players = s.players || [];
    if (same && !$('scrFinal').hidden) return renderFinalButtons();
    q = null; phase = 'idle'; stopTimer();
    world.surface(reduced() ? 0 : 1600);
    const results = s.results || [];
    const mine = results.map(r => Object.assign({ prompt: r.q.prompt, q: r.q.id, d0: r.d0[me], d1: r.d1[me] }, r.a[me] || { st: 'timeout', m: 0, tier: -1, raw: '' }));
    const ranked = players.slice().sort((a, b) => depthOf(b) - depthOf(a));
    let rank = 0, lastD = -1;
    const rows = ranked.map((id, i) => {
      if (depthOf(id) !== lastD) { rank = i + 1; lastD = depthOf(id); }
      const om = results.filter(r => Number((r.a[id] || {}).tier) === 5).length;
      return `<li class="${id === me ? 'me' : ''}" style="--pc:${pColor(id)}"><span class="rk">${rank}.</span><span class="av">${avatar(profile(id).a)}</span><span class="nm">${esc(pName(id))}</span>${om ? `<small>${om}× One in a Million</small>` : ''}<b>${L.fmtDepth(depthOf(id))}</b></li>`;
    }).join('');
    const place = ranked.indexOf(me) + 1;
    renderFinal({
      kicker: `Mehrspieler · ${results.length} Fragen`, depth: depthOf(me), results: mine, examples: null, appeal: false, jp: i => roomJp(i + 1),
      place: place ? `Platz ${place} von ${ranked.length}` : 'Zuschauer', rank: rows,
      share: { total: results.length },
    });
    renderFinalButtons();
    N.roomExamples(room).then(ex => { if (view && st().phase === 'final') $('finalReview').innerHTML = reviewRows(mine, ex, false, i => roomJp(i + 1)); }).catch(() => { });
    if (place === 1 && players.length > 1) try { window.SpioniroUI && window.SpioniroUI.confetti && window.SpioniroUI.confetti(60); } catch (_) { }
  }
  function renderFinalButtons() {
    const again = $('finalAgain');
    again.classList.remove('hidden');
    again.textContent = isHost() ? 'Revanche starten' : 'Warte auf den Host …';
    again.disabled = !isHost();
    again.onclick = () => { if (isHost()) startRoom(); };
    $('finalLobby').classList.toggle('hidden', !isHost());
    $('finalLobby').onclick = async () => { try { onView(await N.roomToLobby(room)); } catch (e) { toast(N.friendly(e)); } };
  }
  let socialKey = '';
  function syncSocial() {
    const SS = window.SpioniroSocial;
    if (!SS || !SS.setGameContext || !view) return;
    const ph = st().phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', size = (view.members || []).length, key = [view.code, ph, size].join('|');
    if (key === socialKey) return; socialKey = key;
    try { SS.setGameContext({ gameId: 'oiam', lobbyId: view.code, matchId: view.code, joinUrl: '/games/one-in-a-million/?join=' + view.code, joinPermission: 'INVITE_ONLY', status: ph, lateJoin: ph === 'IN_LOBBY', capacity: 12, size }); } catch (_) { }
  }
  function clearSocial() { socialKey = ''; try { const r = window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext({ finished: true }); r && r.catch && r.catch(() => { }); } catch (_) { } }

  // ── Einstellungen ─────────────────────────────────────────────────────────
  function applyTheme() {
    const th = L.THEMES[prefs.theme] ? prefs.theme : 'earth';
    world.setTheme(th);
    document.body.dataset.theme = th;
    const hero = document.querySelector('#menuMount .sm-hero');
    if (hero) hero.innerHTML = MENU_ART[th];
    document.querySelectorAll('[data-theme-pick]').forEach(b => {
      const on = b.dataset.themePick === th;
      b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on));
    });
  }
  function applyReduced() { world.setReduced(reduced()); document.body.classList.toggle('reduced', reduced()); $('setReduced').setAttribute('aria-checked', String(reduced())); }
  function confirmDlg(text) {
    try { if (window.SpioniroUI && window.SpioniroUI.confirm) return window.SpioniroUI.confirm(text); } catch (_) { }
    return Promise.resolve(window.confirm(text));
  }

  // ── Verkabelung ───────────────────────────────────────────────────────────
  // Titelbild: Querschnitt mit Himmel, Oberfläche, Tiefenskala und Stufenlinien; das Wort sinkt (Fahrspur), ganz unten
  // glänzt ein Edelstein bzw. leuchtet ein Anglerfisch – „One in a Million“. Zwei Fassungen je nach gewählter Welt.
  const ART_DEFS = `<defs><clipPath id="oaClip"><rect x="8" y="8" width="144" height="104" rx="18"/></clipPath>
    <linearGradient id="oaEarth" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a6a43"/><stop offset=".45" stop-color="#b98f5e"/><stop offset=".75" stop-color="#7c6870"/><stop offset="1" stop-color="#4c3442"/></linearGradient>
    <linearGradient id="oaSea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fb3dd"/><stop offset=".5" stop-color="#2478b0"/><stop offset="1" stop-color="#0e2f5c"/></linearGradient>
    <radialGradient id="oaGlow"><stop offset="0" stop-color="#d9fff6"/><stop offset="1" stop-color="#7affdc" stop-opacity="0"/></radialGradient></defs>`;
  const ART_COMMON = `<g stroke-linecap="round"><path d="M136 40v66" stroke="#fff7ea" stroke-opacity=".7" stroke-width="2"/>
      <path d="M131 52h5M133 64h3M131 76h5M133 88h3M131 100h5" stroke="#fff7ea" stroke-opacity=".7" stroke-width="2"/>
      <path d="M22 60h104" stroke="#a9b4c2" stroke-width="2" stroke-dasharray="4 4"/><path d="M22 76h104" stroke="#3fa7ff" stroke-width="2" stroke-dasharray="4 4"/>
      <path d="M22 92h104" stroke="#ffd23f" stroke-width="2.5" stroke-dasharray="4 4"/>
      <path d="M72 42v30" stroke="#fff7ea" stroke-width="3" stroke-dasharray="2 6"/></g>
    <g class="sm-bob"><rect x="44" y="70" width="58" height="20" rx="10" fill="#fff1b8" stroke="#150f2b" stroke-width="3"/>
      <text x="73" y="84.5" text-anchor="middle" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="11" fill="#150f2b">SELTEN</text></g>`;
  const MENU_ART = {
    earth: `<svg viewBox="0 0 160 120" aria-hidden="true">${ART_DEFS}<g clip-path="url(#oaClip)">
      <rect x="8" y="8" width="144" height="104" fill="url(#oaEarth)"/><rect x="8" y="8" width="144" height="30" fill="#8fd0ff"/>
      <circle cx="128" cy="20" r="7" fill="#ffe48a"/><path d="M8 38q36-10 72 0t72 0v4H8z" fill="#9fd77c"/><rect x="8" y="38" width="144" height="5" fill="#6fbf4a"/>
      <path d="M8 58q40 6 72 0t72 2M8 86q44-6 80 0t64-2" stroke="#150f2b" stroke-opacity=".18" stroke-width="2" fill="none"/>
      <g fill="#150f2b" fill-opacity=".18"><ellipse cx="28" cy="70" rx="5" ry="3"/><ellipse cx="114" cy="62" rx="4" ry="2.5"/><ellipse cx="34" cy="100" rx="6" ry="3.5"/></g>
      ${ART_COMMON}
      <g class="sm-bob2"><path d="M73 98l7 6-7 6-7-6z" fill="#ffd23f" stroke="#150f2b" stroke-width="2.5"/><path d="M66 104h14" stroke="#150f2b" stroke-width="1.5"/></g>
      </g><rect x="8" y="8" width="144" height="104" rx="18" fill="none" stroke="#150f2b" stroke-width="4"/><path d="M8 38h144" stroke="#150f2b" stroke-width="3"/></svg>`,
    sea: `<svg viewBox="0 0 160 120" aria-hidden="true">${ART_DEFS}<g clip-path="url(#oaClip)">
      <rect x="8" y="8" width="144" height="104" fill="url(#oaSea)"/><rect x="8" y="8" width="144" height="30" fill="#8fd0ff"/>
      <circle cx="128" cy="20" r="7" fill="#ffe48a"/><path d="M14 38q18-14 30 0z" fill="#f2d58c"/>
      <path d="M20 44l14 50h10L34 44zM96 44l18 54h8L104 44z" fill="#fff" fill-opacity=".1"/>
      <g stroke="#150f2b" stroke-width="2"><path d="M30 54l-6-4v8z" fill="#ffb03f"/><ellipse cx="36" cy="54" rx="7" ry="4.5" fill="#ffb03f"/>
        <path d="M112 66l6-4v8z" fill="#5ee0c8"/><ellipse cx="106" cy="66" rx="7" ry="4.5" fill="#5ee0c8"/></g>
      <g fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="1.5"><circle cx="84" cy="60" r="2.5"/><circle cx="88" cy="50" r="1.8"/><circle cx="82" cy="45" r="1.2"/></g>
      ${ART_COMMON}
      <g class="sm-bob2"><circle cx="86" cy="98" r="10" fill="url(#oaGlow)"/><ellipse cx="72" cy="104" rx="10" ry="7" fill="#2b2440" stroke="#150f2b" stroke-width="2"/>
        <path d="M76 99q6-6 10-1" stroke="#3c3550" stroke-width="1.5" fill="none"/><circle cx="86" cy="98" r="2" fill="#d9fff6"/><circle cx="76" cy="101" r="1.5" fill="#ffd23f"/></g>
      </g><rect x="8" y="8" width="144" height="104" rx="18" fill="none" stroke="#150f2b" stroke-width="4"/>
      <path d="M8 38q9-4 18 0t18 0 18 0 18 0 18 0 18 0 18 0 18 0" stroke="#150f2b" stroke-width="3" fill="none"/></svg>`,
  };
  function bind() {
    startMenu = window.SpioniroStartMenu.mount({
      into: '#menuMount', title: 'One in a Million', art: MENU_ART[prefs.theme] || MENU_ART.earth,
      sub: 'Nenne richtige Antworten, auf die kaum jemand kommt – je seltener, desto tiefer sinkt dein Wort.',
      noLocal: true, createLabel: 'Lobby erstellen', createIcon: 'users', codeNumeric: false, codeMax: 6, codePlaceholder: 'Lobby-Code',
      extras: [
        { id: 'smDaily', label: 'Daily', sub: '5 Fragen · heute für alle gleich', icon: 'calendar', cls: 'sm-accent', order: -2, onClick: () => startDaily() },
        { id: 'smEndless', label: 'Endlos', sub: '5 Fragen, so oft du willst', icon: 'refresh', order: -1, onClick: () => startSolo('unlimited') },
      ],
      onCreate: () => createRoom(), onJoin: code => joinRoom(code), status: ['#homeStatus', '#menuBest'],
    });
    if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.protect('#smCreate, #smJoin', { inputs: '#smCode' });
    $('tierLegend').innerHTML = L.TIERS.map(t => `<li style="--tc:${t.color}"><i></i><b>${esc(t.name)}</b><span>+${L.fmtNum(t.m)} m</span></li>`).join('');
    $('answer').addEventListener('submit', async e => {
      e.preventDefault();
      if (phase !== 'answer' || sending) return;
      const text = $('answerInput').value.trim();
      if (!text) { attemptFeedback({ st: 'empty' }, ''); return; }
      const confirm = !!pending && pending.raw === text;
      sending = true; $('answerSend').disabled = true;
      try { if (mode === 'solo') await submitSolo(text, confirm); else if (mode === 'room') await submitRoom(text, confirm); }
      finally { sending = false; if (phase === 'answer') $('answerSend').disabled = false; }
    });
    // Eingabe geändert → Vorschlag verfällt (keine ungewollte Übernahme)
    $('answerInput').addEventListener('input', () => { if (pending && $('answerInput').value.trim() !== pending.raw) { pending = null; msg(''); } else if (!pending) msg(''); });
    $('backLink').addEventListener('click', e => { if (mode === 'room') { e.preventDefault(); leaveRoom(); } else if (!$('scrFinal').hidden || !$('scrDaily').hidden) { e.preventDefault(); show('home'); } });
    $('btnLeave').onclick = async () => {
      if (mode === 'room') { if (await confirmDlg('Raum verlassen?')) leaveRoom(); return; }
      if (mode === 'solo') { if (!(await confirmDlg('Spiel verlassen? Du kannst es später fortsetzen.'))) return; stopTimer(); mode = 'menu'; q = null; phase = 'idle'; show('home'); loadMeta(); }
    };
    $('finalMenu').onclick = () => { if (mode === 'room') leaveRoom(); else { mode = 'menu'; show('home'); } };
    $('finalReview').addEventListener('click', async e => {
      const b = e.target.closest('[data-appeal]'); if (!b || !run) return;
      b.disabled = true;
      try { await N.appeal(run, Number(b.dataset.appeal)); b.outerHTML = '<span class="rv-ap done">Gemeldet – danke!</span>'; }
      catch (err) { b.disabled = false; toast(N.friendly(err)); }
    });
    document.querySelectorAll('[data-dboard]').forEach(b => b.onclick = () => { if (b.dataset.dboard === 'friends' && !N.loggedIn()) { toast('Melde dich an, um die Ergebnisse deiner Freunde zu sehen.'); return; } openDaily(null, b.dataset.dboard); });
    $('dailyMine').onclick = () => { if (dailyRun) showMyDaily(dailyRun); };
    $('dailyEndless').onclick = () => startSolo('unlimited');
    $('dailyMenu').onclick = () => show('home');
    // Zeile eines anderen Spielers antippen → seine Antworten mit Fragen auf- und zuklappen
    $('dailyList').addEventListener('click', e => {
      if (e.target.closest('[data-profile-id]')) return;
      const row = e.target.closest('[data-drow]'); if (!row) return;
      row.setAttribute('aria-expanded', String(row.classList.toggle('open')));
    });
    document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.jp-btn'); if (b) jpReveal(b); });
    $('btnSettings').onclick = () => { $('settingsDialog').classList.remove('hidden'); $('settingsClose').focus(); };
    $('settingsClose').onclick = () => $('settingsDialog').classList.add('hidden');
    $('settingsDialog').addEventListener('click', e => { if (e.target.id === 'settingsDialog') $('settingsDialog').classList.add('hidden'); });
    $('setReduced').onclick = () => { prefs.reduced = !reduced(); savePrefs(); applyReduced(); };
    document.querySelectorAll('[data-theme-pick]').forEach(b => b.onclick = () => { prefs.theme = b.dataset.themePick; savePrefs(); applyTheme(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') $('settingsDialog').classList.add('hidden');
      // Enter auf der Ergebniskarte = „Tiefer“ (wie die Bestätigung im Referenzspiel)
      if (e.key === 'Enter' && !$('landed').classList.contains('hidden') && !$('landedNext').classList.contains('hidden') && document.activeElement !== $('landedNext')
) { e.preventDefault(); $('landedNext').click(); }
    });
    // Bildschirmtastatur: Antwortfeld über der Tastatur halten
    if (window.visualViewport) {
      const vv = window.visualViewport, upd = () => document.documentElement.style.setProperty('--kb', Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + 'px');
      vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd);
    }
  }

  // ── Start ─────────────────────────────────────────────────────────────────
  async function boot() {
    world = window.OiamWorld.create($('world'), $('wl'), { onDepth: m => hudDepth(m) });
    bind(); applyReduced(); applyTheme();
    show('home');
    countdownLoop();
    await waitAccount();
    await loadMeta();
    if (mode !== 'menu' || starting) return;          // inzwischen gestartet
    const join = new URLSearchParams(location.search).get('join');
    if (join) { const go = () => joinRoom(join); window.SpioniroOnlineGate ? window.SpioniroOnlineGate.run(go, { invite: true }) : go(); return; }
    // Direktlink aus der Daily-Leiste im Hub (/games/one-in-a-million/?daily=1): sofort Daily bzw. Tagesrangliste
    if (new URLSearchParams(location.search).get('daily') === '1') { try { history.replaceState(null, '', location.pathname); } catch (_) { } startDaily(); return; }
    const sr = N.savedRoom();
    if (sr && N.available()) {
      try { const v = await N.roomSync({ roomId: sr.roomId, token: sr.token }); v.token = sr.token; v.room_id = sr.roomId; if (mode === 'menu' && !starting) enterRoom(v); return; }
      catch (_) { N.forgetRoom(); }
    }
    const saved = N.savedRun();
    if (saved && N.available()) {
      try {
        const r = await N.runState(saved, false);
        if (r.status === 'active' && mode === 'menu' && !starting) { r.secret = saved.secret; toast('Dein Spiel geht weiter.'); await enterRun(r); return; }
        if (r.status !== 'active') N.forgetRun();
      } catch (_) { N.forgetRun(); }
    }
  }
  function waitAccount() {
    return new Promise(res => {
      const t0 = Date.now();
      (function poll() { const a = window.SpioniroAccount; if ((a && a.getUsername && (a.getUsername() || Date.now() - t0 > 1500)) || Date.now() - t0 > 3000) return res(); setTimeout(poll, 100); })();
    });
  }
  window.__oiam = { get world() { return world; }, get view() { return view; }, get run() { return run; }, get mode() { return mode; }, get phase() { return phase; }, startSolo, joinRoom };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
