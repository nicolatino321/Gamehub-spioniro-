/* Schach: Spielende-Popup, „Brett ansehen“ und Partieanalyse.
 *
 * Nur für angemeldete Konten mit der Rolle Verifiziert, Supporter oder Dev.
 * Alle anderen sehen weder Knopf noch Popup; dort bleibt der bisherige
 * Ergebnisdialog (onGameEnd liefert dann false).
 *
 * Ablauf nach Spielende:
 *   Popup mit Ergebnis und Kurzauswertung (Profil „quick“)
 *     → Analyse | Revanche | Zur Lobby; × zeigt das Brett
 *   Die ausführliche Analyse (Profil „standard“) startet ausschließlich über
 *   „Analyse“. Gerechnet wird mit Stockfish im Browser (local-analysis.js);
 *   Nur wenn das auf dem Gerät nicht geht, übernimmt bei Dev-/Support-Konten
 *   der Analyseserver (der Server lässt nur diese Rollen zu).
 *   Fertige Berichte bleiben pro Konto im Speicher und werden beim erneuten
 *   Öffnen wiederverwendet. Angezeigt werden nur tatsächlich berechnete Werte.
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const host = window.ChessReviewHost, E = window.ChessEngine, PC = window.ChessPieces;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const toast = msg => window.SpioniroUI?.toast?.(msg);
  const san = s => String(s || '')
    .replace(/^[NBRQK]/, c => ({ N: 'S', B: 'L', R: 'T', Q: 'D', K: 'K' }[c]))
    .replace(/=([NBRQ])/g, (_, c) => '=' + ({ N: 'S', B: 'L', R: 'T', Q: 'D' }[c]));

  // ════════════════════════════════════════════════════════════════════════
  //  ZUGKLASSEN + EIGENE SYMBOLE
  // ════════════════════════════════════════════════════════════════════════
  // Form + Zeichen + Farbe unterscheiden sich, damit die Klassen auch ohne
  // Farbwahrnehmung auseinanderzuhalten sind.
  const KINDS = {
    brilliant: { name: 'Brillant', short: 'Brillant', color: '#2ee6c9', shape: 'diamond', text: '!!' },
    great: { name: 'Großartig', short: 'Großartig', color: '#3fa7ff', shape: 'circle', text: '!' },
    best: { name: 'Bester Zug', short: 'Beste', color: '#3ddc84', shape: 'star' },
    excellent: { name: 'Ausgezeichnet', short: 'Ausgez.', color: '#8be36a', shape: 'circle', glyph: 'thumb' },
    good: { name: 'Gut', short: 'Gut', color: '#b9d97e', shape: 'circle', glyph: 'check' },
    book: { name: 'Buchzug', short: 'Buch', color: '#d9a86c', shape: 'square', glyph: 'book' },
    inaccuracy: { name: 'Ungenauigkeit', short: 'Ungenau', color: '#ffd23f', shape: 'circle', text: '?!' },
    mistake: { name: 'Fehler', short: 'Fehler', color: '#ff8f3d', shape: 'triangle', text: '?' },
    blunder: { name: 'Patzer', short: 'Patzer', color: '#ff4d5e', shape: 'octagon', text: '??' },
    miss: { name: 'Verpasste Chance', short: 'Verpasst', color: '#ff7eb6', shape: 'circle', glyph: 'cross' },
  };
  const KEY_MOMENTS = new Set(['brilliant', 'great', 'mistake', 'blunder', 'miss']);
  const INK = '#150f2b';

  function polygon(points, outer, inner, rotation) {
    const steps = inner == null ? points : points * 2, out = [];
    for (let i = 0; i < steps; i++) {
      const radius = inner == null || i % 2 === 0 ? outer : inner, angle = rotation + i * Math.PI * 2 / steps;
      out.push((12 + radius * Math.sin(angle)).toFixed(2) + ',' + (12 - radius * Math.cos(angle)).toFixed(2));
    }
    return out.join(' ');
  }
  const SHAPES = {
    diamond: '<polygon points="12,0.9 23.1,12 12,23.1 0.9,12" stroke-linejoin="round"/>',
    circle: '<circle cx="12" cy="12" r="10.8"/>',
    star: '<polygon points="' + polygon(5, 11.8, 5.6, 0) + '" stroke-linejoin="round"/>',
    octagon: '<polygon points="' + polygon(8, 11.6, null, Math.PI / 8) + '" stroke-linejoin="round"/>',
    triangle: '<path d="M12 1.4 23 21.4H1Z" stroke-linejoin="round"/>',
    square: '<rect x="1.4" y="1.4" width="21.2" height="21.2" rx="5.5"/>',
  };
  const GLYPHS = {
    check: '<path d="M7 12.6l3.3 3.3L17.2 9" fill="none" stroke="' + INK + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    thumb: '<path d="M6.6 11.2h2.6v7H6.6zM10.4 11l2.3-4.4c.4-.8 1.8-.5 1.8.5v2.7h3c.9 0 1.5.8 1.3 1.6l-1.1 4.8c-.2.6-.7 1-1.3 1h-6z" fill="' + INK + '"/>',
    book: '<path d="M5.6 7c2.2-.9 4.4-.7 6.4.9 2-1.6 4.2-1.8 6.4-.9v10.4c-2.2-.9-4.4-.7-6.4.9-2-1.6-4.2-1.8-6.4-.9zM12 7.9v10.4" fill="none" stroke="' + INK + '" stroke-width="1.8" stroke-linejoin="round"/>',
    cross: '<path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" stroke="' + INK + '" stroke-width="2.7" stroke-linecap="round"/>',
  };
  function icon(kind, size = 18) {
    const k = KINDS[kind];
    if (!k) return '';
    let inner = '';
    if (k.text) {
      const fs = k.text.length > 1 ? 10.5 : 14, y = k.shape === 'triangle' ? 15.2 : 12.4;
      inner = '<text x="12" y="' + y + '" text-anchor="middle" dominant-baseline="central" font-family="Fredoka,Nunito,system-ui,sans-serif" font-weight="800" font-size="' + fs + '" letter-spacing="-.6" fill="' + INK + '">' + k.text + '</text>';
    } else if (k.glyph) inner = GLYPHS[k.glyph];
    return '<svg class="lr-ic" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" focusable="false"><g fill="' + k.color + '" stroke="' + INK + '" stroke-width="1.6">' + SHAPES[k.shape] + '</g>' + inner + '</svg>';
  }

  // ════════════════════════════════════════════════════════════════════════
  //  DOM
  // ════════════════════════════════════════════════════════════════════════
  const boardCol = $('.board-col'), playArea = $('#playArea'), boardShell = $('#boardShell');

  // Spielende-Popup (Aufbau wie bei Chess.com): Ergebnis aus deiner Sicht, Spieler mit
  // Genauigkeit, Schnellanalyse mit Symbolen, Analyse / Revanche / Zur Lobby.
  // Schließen (×, Esc, Klick daneben) zeigt das Brett.
  const endCard = document.createElement('div');
  endCard.id = 'crEnd'; endCard.className = 'cr-end-ov'; endCard.hidden = true;
  endCard.innerHTML = '<section class="cr-end" role="dialog" aria-modal="true" aria-labelledby="leTitle" aria-describedby="leText">' +
    '<button id="leClose" class="le-close" type="button" aria-label="Schließen und Brett ansehen" title="Brett ansehen">×</button>' +
    '<header id="leHead" class="le-head"><span id="leBadge" class="le-badge" aria-hidden="true"></span><h2 id="leTitle"></h2><p id="leText"></p></header>' +
    '<div id="lePlayers" class="le-players"></div>' +
    '<div id="leSummary" class="le-summary" aria-live="polite"></div>' +
    '<div class="le-actions"><button id="leAnalyse" class="btn btn-primary" type="button">Analyse</button>' +
    '<button id="leRematch" class="btn btn-ghost" type="button">Revanche</button>' +
    '<button id="leLobby" class="btn btn-ghost" type="button">Zur Lobby</button></div></section>';
  document.body.append(endCard);

  // „Brett ansehen“: nur Brett + Zugverlauf, gut erreichbar zurück ins Menü
  const viewBar = document.createElement('div');
  viewBar.id = 'crView'; viewBar.className = 'cr-view'; viewBar.hidden = true;
  viewBar.innerHTML = '<button id="lvMenu" class="btn btn-primary" type="button">Zurück ins Menü</button>' +
    '<button id="lvResult" class="btn btn-ghost" type="button">Auswertung</button>';
  boardShell.after(viewBar);

  // Analyse: Kopfzeile, Navigation unter dem Brett, Seitenleiste, Bewertungsbalken
  const bar = document.createElement('div');
  bar.id = 'crReviewBar'; bar.hidden = true;
  bar.innerHTML = '<button id="lrBack" class="btn btn-ghost btn-sm" type="button">← Zurück</button><strong>Analyse</strong><span id="lrEngine" class="lr-engine"></span>';
  playArea.prepend(bar);

  const nav = document.createElement('div');
  nav.id = 'lrNav'; nav.className = 'lr-nav'; nav.hidden = true;
  const arrow = d => '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  nav.innerHTML = '<div class="lr-arrows" role="group" aria-label="Züge durchgehen">' +
    '<button id="lrFirst" type="button" aria-label="Ausgangsstellung" title="Ausgangsstellung (Pos1)">' + arrow('M6 5v14M18 5l-8 7 8 7') + '</button>' +
    '<button id="lrPrev" type="button" aria-label="Vorheriger Zug" title="Vorheriger Zug (←)">' + arrow('M15 5l-7 7 7 7') + '</button>' +
    '<button id="lrNext" type="button" aria-label="Nächster Zug" title="Nächster Zug (→)">' + arrow('M9 5l7 7-7 7') + '</button>' +
    '<button id="lrLast" type="button" aria-label="Letzter Zug" title="Letzter Zug (Ende)">' + arrow('M18 5v14M6 5l8 7-8 7') + '</button>' +
    '<button id="lrFlip" type="button" aria-label="Brett drehen" title="Brett drehen">' + arrow('M7 4v15M4 16l3 3 3-3M17 20V5M14 8l3-3 3 3') + '</button></div>' +
    '<button id="lrMoment" class="btn btn-primary lr-moment" type="button"><span id="lrMomentIcon" class="lr-moment-ic"></span><span>Nächster</span></button>';
  viewBar.after(nav);   // wandert in der Analyse unter die untere Spielerzeile

  const panel = document.createElement('section');
  panel.id = 'crPanel'; panel.className = 'cr-panel'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Partieanalyse');
  panel.innerHTML = '<div id="lrStatus" class="lr-status" aria-live="polite"></div>' +
    '<div id="lrScores" class="lr-scores" hidden></div>' +
    '<article id="lrComment" class="lr-comment" hidden><div class="lr-move-title"><span id="lrSymbol" class="lr-symbol"></span><div class="lr-move-text"><small id="lrLabel"></small><h2 id="lrMove"></h2></div><strong id="lrEval" class="lr-eval" title="Stellungsbewertung aus Sicht von Weiß"></strong></div>' +
    '<p id="lrExplanation"></p></article>' +
    '<div id="lrGraph" class="lr-graph" hidden><svg id="lrChart" viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="Bewertungsverlauf aus Sicht von Weiß"></svg></div>' +
    '<div class="lr-moves-head"><strong>Zugfolge</strong><span id="lrPly"></span></div>' +
    '<div id="lrMoves" class="lr-moves" role="list"></div>' +
    '<details id="lrQuality" class="lr-details" hidden><summary>Zugqualität im Überblick</summary><div id="lrCounts"></div></details>' +
    '<details id="lrMethod" class="lr-details"><summary>Wie werden die Züge bewertet?</summary><p>Stockfish 19 (Lite) bewertet jede Stellung direkt auf deinem Gerät. Die Bezeichnungen orientieren sich an Chess.com, die Bewertung ist aber eine eigene Formel und nicht identisch. Brillant verlangt ein gutes Materialopfer, Großartig einen besonders wichtigen Fund. Die Kurzauswertung rechnet kürzer als die ausführliche Analyse und kann daher abweichen. Werte gelten aus Sicht von Weiß.</p></details>';
  playArea.append(panel);

  const meter = document.createElement('div');
  meter.id = 'lrMeter'; meter.hidden = true;
  meter.innerHTML = '<div id="lrMeterFill"></div><span id="lrMeterLabel"></span>';
  boardShell.append(meter);


  // ════════════════════════════════════════════════════════════════════════
  //  SERVER
  // ════════════════════════════════════════════════════════════════════════
  async function api(path, body) {
    const env = window.ENV || {}, key = env.SUPABASE_PUBLISHABLE_KEY;
    if (!key || !env.SUPABASE_URL) throw Error('Der Analyseserver ist nicht konfiguriert.');
    let response;
    try {
      response = await fetch(env.SUPABASE_URL + '/functions/v1/chess-analysis' + path, {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
    } catch (_) { throw Error('Der Analyseserver ist gerade nicht erreichbar. Bitte erneut versuchen.'); }
    let data;
    try { data = await response.json(); } catch (_) { throw Error('Ungültige Antwort des Analyseservers.'); }
    if (!response.ok) { const error = Error(data?.error || data?.msg || 'Die Anfrage ist fehlgeschlagen.'); error.status = response.status; throw error; }
    return data;
  }
  const creds = () => ({ username: SpioniroAccount.getUsername(), code: SpioniroAccount.getCode() });
  const quote = s => String(s || '').replace(/[\r\n]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  function toPgn(initialFen, names, moves, result = '*') {
    const headers = ['[Event "Spioniro Schach"]', '[White "' + quote(names.w) + '"]', '[Black "' + quote(names.b) + '"]', '[Result "' + result + '"]'];
    if (initialFen !== E.START_FEN) headers.push('[SetUp "1"]', '[FEN "' + quote(initialFen) + '"]');
    let number = Number(initialFen.split(' ')[5]) || 1;
    const tokens = [];
    moves.forEach((move, i) => {
      if (move.color === 'w') tokens.push(number + '.');
      else if (i === 0) tokens.push(number + '...');
      tokens.push(move.san);
      if (move.color === 'b') number++;
    });
    return headers.join('\n') + '\n\n' + tokens.join(' ') + ' ' + result;
  }
  function sourcePgn() {
    const source = host.source();
    if (!source || !source.game.history.length) throw Error('Spiele zuerst ein paar Züge.');
    if (source.freeplay) throw Error('Beende Freeplay. Die Analyse benötigt regelkonforme Züge.');
    const g = source.game;
    const result = ['draw', 'stalemate'].includes(g.status) ? '1/2-1/2' : g.status === 'checkmate' ? (g.winner === 'w' ? '1-0' : '0-1') : '*';
    const pgn = toPgn(source.initialFen, source.names, g.history, result);
    // Für die Analyse im Browser: Partie als Züge statt als PGN-Text
    sources.set(pgn, { initialFen: source.initialFen, names: { ...source.names }, result,
      moves: g.history.map(m => ({ from: m.from, to: m.to, promotion: m.flags?.promotion || null })) });
    while (sources.size > 12) sources.delete(sources.keys().next().value);
    return pgn;
  }
  // Zugfolge der echten Partie (für die Liste, bevor ein Bericht da ist)
  function sourceMoves() {
    const source = host.source();
    if (!source) return [];
    let number = Number(source.initialFen.split(' ')[5]) || 1;
    return source.game.history.map(move => {
      const out = { san: move.san, color: move.color, moveNumber: number };
      if (move.color === 'b') number++;
      return out;
    });
  }

  // ════════════════════════════════════════════════════════════════════════
  //  AUFTRÄGE + ZWISCHENSPEICHER
  // ════════════════════════════════════════════════════════════════════════
  let owner = null, serverAllowed = false;
  const sources = new Map();    // PGN → Partie als Züge (für die Analyse im Browser)
  const cache = new Map();      // Schlüssel → Bericht (nur aktuelles Konto)
  const failures = new Map();   // Schlüssel → Fehlermeldung
  const quickStarted = new Set(); // PGNs, deren Kurzauswertung schon automatisch lief
  let job = null;               // genau ein laufender Auftrag (eine Engine im Browser, ein Serverauftrag pro Konto)

  const keyOf = (pgn, profile) => profile + '\n' + pgn;
  const reportFor = key => cache.get(key) || null;
  const jobFor = key => (job && job.key === key ? job : null);
  function store(key, report) {
    cache.delete(key); cache.set(key, report);
    while (cache.size > 12) cache.delete(cache.keys().next().value);
  }

  async function ensure(pgn, profile) {
    const key = keyOf(pgn, profile);
    if (cache.has(key) || jobFor(key)) return;
    if (job) cancelJob();
    failures.delete(key);
    const src = sources.get(pgn), local = window.ChessLocalAnalysis;
    if (src && local?.supported()) {
      const mine = { key, profile, status: 'starting', done: 0, total: src.moves.length, local: true };
      job = mine; refresh();
      try {
        const report = await local.review(src, profile, {
          cancelled: () => job !== mine,
          progress(done, total) { if (job !== mine) return; mine.status = 'running'; mine.done = done; mine.total = total; refresh(); },
        });
        if (job !== mine) return;
        job = null; store(key, report); refresh();
        return;
      } catch (e) {
        if (job !== mine || e.name === 'AbortError') return;
        job = null;
        console.warn('Analyse im Browser fehlgeschlagen, nutze den Analyseserver:', e);
      }
    }
    if (!serverAllowed) {
      failures.set(key, 'Die Analyse ist in diesem Browser leider nicht möglich. Bitte einen aktuellen Browser verwenden.');
      refresh(); return;
    }
    const mine = { key, profile, status: 'starting', done: 0, total: 0 };
    job = mine; refresh();
    try {
      let value;
      for (let attempt = 0; ; attempt++) {
        try { value = await api('/jobs', { ...creds(), pgn, profile }); break; }
        catch (e) {
          // Ein eben abgebrochener Auftrag kann den Platz kurz noch belegen.
          if (e.status === 409 && attempt < 5 && job === mine) { await wait(800); continue; }
          throw e;
        }
      }
      if (job !== mine) { api('/jobs/' + value.id + '/cancel', { token: value.token }).catch(() => {}); return; }
      mine.id = value.id; mine.token = value.token;
      accept(mine, value);
    } catch (e) {
      if (job === mine) { job = null; failures.set(key, e.message); refresh(); }
    }
  }
  function accept(mine, value) {
    if (job !== mine) return;
    if (value.status === 'done') {
      job = null;
      if (value.report?.schema === 1 && value.report.rows?.length) store(mine.key, value.report);
      else failures.set(mine.key, 'Der Bericht ist unvollständig.');
      refresh(); return;
    }
    if (value.status === 'error' || value.status === 'cancelled') {
      job = null; failures.set(mine.key, value.error || 'Analyse abgebrochen.'); refresh(); return;
    }
    mine.status = value.status; mine.done = value.done || 0; mine.total = value.total || 0; mine.note = '';
    refresh();
    clearTimeout(mine.timer);
    mine.timer = setTimeout(() => poll(mine), document.hidden ? 4000 : 800);
  }
  async function poll(mine) {
    if (job !== mine) return;
    try { accept(mine, await api('/jobs/' + mine.id + '/read', { token: mine.token })); }
    catch (e) {
      if (job !== mine) return;
      if (e.status === 404) { job = null; failures.set(mine.key, e.message); refresh(); return; }
      mine.note = e.message; refresh();
      mine.timer = setTimeout(() => poll(mine), 4000);
    }
  }
  function cancelJob() {
    const old = job;
    if (!old) return;
    job = null; clearTimeout(old.timer);
    if (old.local) { window.ChessLocalAnalysis?.stop(); return; }
    if (old.id) api('/jobs/' + old.id + '/cancel', { token: old.token }).catch(() => {});
  }

  function progressHtml(j) {
    const label = j.profile === 'quick' ? 'Kurzauswertung' : 'Ausführliche Analyse';
    const pct = j.total ? Math.round(j.done / j.total * 100) : 0;
    const info = j.note || (j.local ? (j.status === 'starting' ? 'Stockfish wird auf diesem Gerät gestartet …' : 'Stockfish bewertet jeden Zug auf diesem Gerät.')
      : j.status === 'queued' ? 'Wartet auf den Analyseserver …'
      : j.status === 'starting' ? 'Partie wird an den Server übergeben …'
      : 'Stockfish bewertet jeden Zug auf dem Analyseserver.');
    return '<div class="lr-progress"><div class="lr-progress-head"><span class="lr-spin" aria-hidden="true"></span><strong>' + label + ' läuft …</strong>' +
      '<span>' + (j.total ? j.done + ' / ' + j.total + ' Halbzüge' : '') + '</span></div>' +
      '<progress max="100" value="' + pct + '" aria-label="' + label + ': ' + pct + ' Prozent"></progress><small>' + esc(info) + '</small></div>';
  }
  const accuracy = v => (v == null ? '–' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %');

  // ════════════════════════════════════════════════════════════════════════
  //  ABSCHLUSSANSICHT + „BRETT ANSEHEN“
  // ════════════════════════════════════════════════════════════════════════
  let mode = 'idle';            // idle | end | board | review
  let ending = null;            // { pgn, tone, title, text, winner }
  const SUMMARY_LIST = ['brilliant', 'great', 'best', 'inaccuracy', 'mistake', 'miss', 'blunder'];

  // Ergebnis aus Sicht des Menschen (Bot-Partie) bzw. neutral (zwei Spieler an einem Gerät)
  function describeResult() {
    const src = host.source(), g = src?.game, human = host.human();
    if (!g) return { tone: 'draw', title: 'Partie beendet', text: '', winner: null };
    if (g.status === 'checkmate') {
      const how = g.timeout ? 'durch Zeitüberschreitung' : 'durch Schachmatt';
      if (human) return g.winner === human
        ? { tone: 'win', title: 'Du hast gewonnen!', text: how, winner: g.winner }
        : { tone: 'loss', title: 'Du hast verloren', text: how, winner: g.winner };
      return { tone: 'neutral', title: (src.names[g.winner] || (g.winner === 'w' ? 'Weiß' : 'Schwarz')) + ' gewinnt!', text: how, winner: g.winner };
    }
    if (g.status === 'stalemate') return { tone: 'draw', title: 'Remis', text: 'durch Patt', winner: null };
    const why = g.drawReason === '50' ? 'durch die 50-Züge-Regel' : g.drawReason === 'repetition' ? 'durch dreifache Stellungswiederholung' : 'durch unzureichendes Material';
    return { tone: 'draw', title: 'Remis', text: why, winner: null };
  }

  function onGameEnd() {
    if (!owner) return false;
    let pgn = null;
    try { pgn = sourcePgn(); } catch (_) {}
    ending = { pgn, ...describeResult() };
    if (mode === 'review') return true;            // Analyse läuft schon
    mode = 'end';
    document.body.classList.add('cr-ended');
    viewBar.hidden = true; endCard.hidden = false;
    if (pgn && !reportFor(keyOf(pgn, 'standard')) && !reportFor(keyOf(pgn, 'quick')) &&
        !jobFor(keyOf(pgn, 'standard')) && !jobFor(keyOf(pgn, 'quick')) && !quickStarted.has(pgn)) {
      quickStarted.add(pgn);
      ensure(pgn, 'quick');
    }
    renderEnd();
    syncUnder();
    requestAnimationFrame(() => $('#leAnalyse').focus({ preventScroll: true }));
    return true;
  }
  function hideEndUi() {
    endCard.hidden = viewBar.hidden = true;
    document.body.classList.remove('cr-ended');
    syncUnder();
  }
  function onReset() {
    if (mode === 'review') { unmountReview(); host.release(); }
    hideEndUi();
    mode = 'idle'; ending = null; rv = null;
    if (job) cancelJob();
  }

  const TROPHY = fill => '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M7 3h10v4a5 5 0 0 1-10 0zM7 5H4v1a3 3 0 0 0 3 3M17 5h3v1a3 3 0 0 1-3 3M12 12v4M8 20h8l-1-4H9z" fill="' + fill + '" stroke="#150f2b" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  const FACE = mouth => '<svg viewBox="0 0 24 24" width="30" height="30"><circle cx="12" cy="12" r="9.5" fill="#fff7ea" stroke="#150f2b" stroke-width="1.7"/><path d="M8.5 9.5h.01M15.5 9.5h.01" stroke="#150f2b" stroke-width="2.6" stroke-linecap="round"/><path d="' + mouth + '" fill="none" stroke="#150f2b" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const BADGES = { win: TROPHY('#ffd23f'), neutral: TROPHY('#fff7ea'), loss: FACE('M8 16.5c2.2-2 5.8-2 8 0'), draw: FACE('M8 15.5h8') };

  function playersHtml(report) {
    const src = host.source(), names = report ? { w: report.summary.w.name, b: report.summary.b.name } : (src?.names || { w: 'Weiß', b: 'Schwarz' });
    const player = color => {
      const acc = report?.summary[color]?.accuracy, won = ending.winner === color;
      return '<div class="le-player' + (won ? ' won' : '') + '"><span class="le-av">' + PC.svg(color, 'k') + '</span>' +
        '<span class="le-pname">' + esc(names[color]) + '</span>' +
        '<b class="le-acc" title="Genauigkeit">' + (report && acc != null ? accuracy(acc) : '–') + '</b></div>';
    };
    return player('w') + '<span class="le-vs">vs</span>' + player('b');
  }
  function summaryHtml(report, detailed) {
    const rows = SUMMARY_LIST.map(k => {
      const w = Number(report.summary.w.counts?.[k] || 0), b = Number(report.summary.b.counts?.[k] || 0), m = KINDS[k];
      return '<div class="le-kind" style="--mark:' + m.color + '"><b class="' + (w ? '' : 'zero') + '" aria-label="Weiß: ' + w + '">' + w + '</b>' +
        '<span>' + icon(k, 22) + '<em>' + m.name + '</em></span><b class="' + (b ? '' : 'zero') + '" aria-label="Schwarz: ' + b + '">' + b + '</b></div>';
    }).join('');
    return '<p class="le-sum-title">' + (detailed ? 'Analyse' : 'Schnellanalyse') + '</p><div class="le-kinds">' + rows + '</div>' +
      '<p class="le-foot">' + (detailed ? 'Aus der ausführlichen Analyse' : 'Schnelle Auswertung') + ' · ' + esc(report.engine || 'Stockfish 19') + '</p>';
  }
  function renderEnd() {
    if (mode !== 'end' || !ending) return;
    $('#leHead').className = 'le-head le-' + ending.tone;
    $('#leBadge').innerHTML = BADGES[ending.tone] || '';
    $('#leTitle').textContent = ending.title;
    $('#leText').textContent = ending.text;
    const box = $('#leSummary'), pgn = ending.pgn;
    $('#leAnalyse').disabled = !pgn;
    const std = pgn && keyOf(pgn, 'standard'), quick = pgn && keyOf(pgn, 'quick');
    const report = pgn ? reportFor(std) || reportFor(quick) : null, running = pgn ? jobFor(std) || jobFor(quick) : null;
    $('#lePlayers').innerHTML = playersHtml(report);
    if (!pgn) box.innerHTML = '<p class="le-note">Keine Züge zum Auswerten.</p>';
    else if (report) box.innerHTML = summaryHtml(report, report === reportFor(std));
    else if (running) box.innerHTML = progressHtml(running);
    else box.innerHTML = '<p class="le-note">' + esc(failures.get(quick) || failures.get(std) || 'Noch keine Auswertung vorhanden.') + '</p><button id="leRetry" class="lr-link" type="button">Schnellanalyse starten</button>';
  }
  function viewBoard() {
    if (mode !== 'end') return;
    mode = 'board';
    endCard.hidden = true; viewBar.hidden = false;
    host.viewBoard();
    syncUnder();
    requestAnimationFrame(() => viewBar.scrollIntoView({ block: 'nearest' }));
  }
  function backToResult() {
    if (mode !== 'board') return;
    mode = 'end'; viewBar.hidden = true; endCard.hidden = false;
    host.showPly(null);
    renderEnd(); syncUnder();
  }
  // Auf großen Bildschirmen das Brett um die Leiste darunter verkleinern, damit beides sichtbar ist.
  function syncUnder() {
    playArea.style.setProperty('--cr-under', viewBar.hidden ? '0px' : viewBar.offsetHeight + 12 + 'px');
  }

  // ════════════════════════════════════════════════════════════════════════
  //  ANALYSE
  // ════════════════════════════════════════════════════════════════════════
  let rv = null;   // { key, pgn, moves, ply, listSig, chartSig }
  const pillHomes = [];

  function movePills(on) {
    if (on && !pillHomes.length) {
      for (const id of ['pillTop', 'pillBot']) { const el = $('#' + id), marker = document.createComment(id); el.before(marker); pillHomes.push({ el, marker }); }
      boardShell.before($('#pillTop'));
      boardShell.after($('#pillBot'));
      $('#pillBot').after(nav);
    }
    if (!on) for (const item of pillHomes.splice(0)) item.marker.replaceWith(item.el);
  }
  function mountReview() {
    document.body.classList.add('cr-reviewing');
    movePills(true);
    bar.hidden = panel.hidden = nav.hidden = meter.hidden = false;
  }
  function unmountReview() {
    document.body.classList.remove('cr-reviewing');
    delete document.body.dataset.crLayout;
    movePills(false);
    bar.hidden = panel.hidden = nav.hidden = meter.hidden = true;
    panel.style.height = '';
    playArea.style.removeProperty('--cr-board');
    $('#crArrows')?.remove();
    document.querySelectorAll('.cr-mark').forEach(n => n.remove());
  }
  function openReview(cfg) {
    if (!owner) throw Error('Die Partieanalyse ist nur für verifizierte Konten freigeschaltet.');
    if (mode !== 'review') { host.pause(); hideEndUi(); mountReview(); }
    rv = { ply: 0, listSig: '', chartSig: '', ...cfg };
    mode = 'review';
    window.scrollTo(0, 0);
    fit(); refresh();
  }
  function analyseCurrent() {
    if (!host.over()) return;                      // Analyse nur nach Spielende
    let pgn;
    try { pgn = sourcePgn(); } catch (e) { toast(e.message); return; }
    openReview({ key: keyOf(pgn, 'standard'), pgn, moves: sourceMoves() });
    ensure(pgn, 'standard');
  }
  function closeReview() {
    if (mode !== 'review') return;
    unmountReview();
    rv = null; mode = 'idle';
    // Laufende ausführliche Analyse darf weiterrechnen; sie ersetzt dann die Kurzauswertung.
    host.resume();
    host.showEnd();
  }

  const currentReport = () => (rv ? reportFor(rv.key) : null);
  const rowCount = () => { const r = currentReport(); return r ? r.rows.length : rv ? rv.moves.length : 0; };
  function select(value) {
    if (!rv) return;
    rv.ply = Math.max(0, Math.min(rowCount(), value));
    paint();
  }
  function nextMomentIndex() {
    const report = currentReport();
    if (!report) return -1;
    const after = report.rows.findIndex((row, i) => i + 1 > rv.ply && KEY_MOMENTS.has(row.kind));
    return after >= 0 ? after : report.rows.findIndex(row => KEY_MOMENTS.has(row.kind));
  }

  function evalValue(e) {
    if (e?.winner) return e.winner === 'w' ? 10 : -10;
    if (e?.mate != null) return e.mate > 0 ? 10 : e.mate < 0 ? -10 : 0;
    return Math.max(-10, Math.min(10, (e?.cp || 0) / 100));
  }
  function evalLabel(e) {
    if (e?.winner) return e.winner === 'w' ? '1–0' : '0–1';
    if (e?.mate != null) return (e.mate < 0 ? '−' : '+') + 'M' + Math.abs(e.mate);
    const cp = (e?.cp || 0) / 100;
    return (cp > 0 ? '+' : cp < 0 ? '−' : '') + Math.abs(cp).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  // Kurze Zahl für den schmalen Balken (Seite ergibt sich aus der Position der Zahl)
  function meterLabel(e) {
    if (e?.winner) return e.winner === 'w' ? '1-0' : '0-1';
    if (e?.mate != null) return 'M' + Math.abs(e.mate);
    const v = Math.abs((e?.cp || 0) / 100);
    return v >= 10 ? String(Math.round(v)) : v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  // Materialstand der gezeigten Stellung: geschlagene Figuren + Vorteil in Bauerneinheiten
  function material(board) {
    const START = { q: 1, r: 2, b: 2, n: 2, p: 8 }, have = { w: {}, b: {} }, score = { w: 0, b: 0 };
    for (const line of board) for (const pc of line) {
      if (!pc || pc.type === 'k') continue;
      have[pc.color][pc.type] = (have[pc.color][pc.type] || 0) + 1;
      score[pc.color] += E.VALUE[pc.type];
    }
    const taken = color => {
      const enemy = color === 'w' ? 'b' : 'w', list = [];
      for (const t of Object.keys(START)) for (let i = have[enemy][t] || 0; i < START[t]; i++) list.push(t);
      return list;
    };
    return { w: taken('w'), b: taken('b'), adv: score.w - score.b };
  }
  function paintPills(report) {
    const top = host.flipped() ? 'w' : 'b', bottom = top === 'w' ? 'b' : 'w';
    const names = report ? { w: report.summary.w.name, b: report.summary.b.name } : (host.source()?.names || { w: 'Weiß', b: 'Schwarz' });
    const mat = material(host.view().board);
    for (const [color, pos] of [[top, 'Top'], [bottom, 'Bot']]) {
      $('#name' + pos).textContent = names[color];
      const enemy = color === 'w' ? 'b' : 'w', adv = color === 'w' ? mat.adv : -mat.adv;
      $('#cap' + pos).innerHTML = mat[color].map(t => '<span>' + PC.svg(enemy, t) + '</span>').join('') +
        (adv > 0 ? '<span class="adv" title="Materialvorteil">+' + adv + '</span>' : '');
      const acc = report?.summary[color]?.accuracy;
      const clock = $('#clock' + pos);
      clock.textContent = report && acc != null ? accuracy(acc) : '';
      clock.title = report ? 'Genauigkeit' : '';
    }
  }
  function overlay(row, uci) {
    $('#crArrows')?.remove();
    document.querySelectorAll('.cr-mark').forEach(n => n.remove());
    if (!row) return;
    // Grüner Pfeil für den besseren Zug – ohne Klick, sobald der gespielte Zug nicht der beste war.
    if (row.best?.uci && row.uci !== row.best.uci) {
      const a = host.point(row.best.uci.slice(0, 2)), b = host.point(row.best.uci.slice(2, 4));
      $('#board').insertAdjacentHTML('beforeend', '<svg id="crArrows" viewBox="0 0 800 800" aria-hidden="true"><defs><marker id="crArrowHead" markerWidth="3.5" markerHeight="3.5" refX="2.7" refY="1.75" orient="auto"><path d="M0 0 L3.5 1.75 L0 3.5Z" fill="#3ddc84"/></marker></defs><line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke="#3ddc84" stroke-opacity=".9" stroke-width="15" stroke-linecap="round" marker-end="url(#crArrowHead)"/></svg>');
    }
    if (uci && KINDS[row.kind]) {
      const [r, c] = E.fromSq(uci.slice(2, 4));
      $('#board [data-r="' + r + '"][data-c="' + c + '"]')?.insertAdjacentHTML('beforeend', '<span class="cr-mark" title="' + KINDS[row.kind].name + '">' + icon(row.kind, 40) + '</span>');
    }
  }

  function buildList(report) {
    const sig = report ? 'r:' + rv.key : 'm:' + rv.moves.length;
    if (rv.listSig === sig) return;
    rv.listSig = sig;
    const items = report ? report.rows : rv.moves;
    if (!items.length) {
      $('#lrMoves').innerHTML = '<p class="lr-empty">' + 'Keine Züge vorhanden.' + '</p>';
      return;
    }
    const pairs = new Map();
    items.forEach((item, i) => {
      if (!pairs.has(item.moveNumber)) pairs.set(item.moveNumber, {});
      pairs.get(item.moveNumber)[item.color] = { item, ply: i + 1 };
    });
    const button = entry => {
      if (!entry) return '<span class="lr-mv lr-mv-empty"></span>';
      const { item, ply } = entry, kind = report ? KINDS[item.kind] : null;
      const label = item.moveNumber + (item.color === 'w' ? '. ' : ' … ') + san(item.san) + (kind ? ': ' + kind.name : '');
      return '<button class="lr-mv" type="button" data-ply="' + ply + '" aria-label="' + esc(label) + '"' + (kind ? ' title="' + kind.name + '"' : '') + '>' +
        '<span class="lr-san">' + esc(san(item.san)) + '</span>' + (kind ? icon(item.kind, 18) : '') + '</button>';
    };
    $('#lrMoves').innerHTML = [...pairs].map(([number, pair]) =>
      '<div class="lr-pair" role="listitem"><span class="lr-num">' + number + '.</span>' + button(pair.w) + button(pair.b) + '</div>').join('');
  }
  function buildChart(report) {
    const graph = $('#lrGraph');
    graph.hidden = !report;
    if (!report) { rv.chartSig = ''; return; }
    if (rv.chartSig !== rv.key) {
      rv.chartSig = rv.key;
      const values = [report.rows[0].beforeEvaluation, ...report.rows.map(r => r.evaluation)], n = report.rows.length;
      const pts = values.map((v, i) => (i / n * 600).toFixed(1) + ',' + (50 - evalValue(v) * 4.6).toFixed(1));
      const ticks = report.rows.map((row, i) => KEY_MOMENTS.has(row.kind)
        ? '<line x1="' + ((i + 1) / n * 600).toFixed(1) + '" y1="0" x2="' + ((i + 1) / n * 600).toFixed(1) + '" y2="100" stroke="' + KINDS[row.kind].color + '" stroke-width="2" vector-effect="non-scaling-stroke" opacity=".85"/>' : '').join('');
      $('#lrChart').innerHTML = '<rect width="600" height="100" class="lr-chart-bg"/><polygon class="lr-chart-white" points="0,100 ' + pts.join(' ') + ' 600,100"/>' +
        '<line x1="0" y1="50" x2="600" y2="50" class="lr-chart-mid" vector-effect="non-scaling-stroke"/>' + ticks + '<line id="lrCursor" x1="0" y1="0" x2="0" y2="100" class="lr-chart-cursor" vector-effect="non-scaling-stroke"/>';
    }
    const x = (rv.ply / report.rows.length * 600).toFixed(1);
    $('#lrCursor')?.setAttribute('x1', x); $('#lrCursor')?.setAttribute('x2', x);
  }
  function renderStatus(report) {
    const running = rv && jobFor(rv.key), box = $('#lrStatus');
    $('#lrEngine').textContent = report ? report.engine + ' · ' + (report.profile === 'standard' ? 'ausführlich' : 'schnell') : 'Stockfish 19';
    if (report) { box.innerHTML = ''; return; }
    if (running) { box.innerHTML = progressHtml(running) + '<button id="lrCancel" class="lr-link" type="button">Abbrechen</button>'; return; }
    const error = rv && failures.get(rv.key);
    box.innerHTML = error
      ? '<p class="lr-error" role="alert">' + esc(error) + '</p>' + (rv.pgn ? '<button id="lrRetry" class="lr-link" type="button">Erneut analysieren</button>' : '')
      : '';
  }
  function paint() {
    if (mode !== 'review' || !rv) return;
    const report = currentReport();
    const rows = report ? report.rows : null, total = rowCount();
    if (rv.ply > total) rv.ply = total;
    const row = rows && rv.ply ? rows[rv.ply - 1] : null;

    // Brett
    let uci = null, evaluation = null;
    if (report) {
      uci = row?.uci || null;
      host.position(row?.fen || report.initialFen, uci);
      evaluation = row ? row.evaluation : rows[0].beforeEvaluation;
    } else if (rv.moves.length) host.showPly(rv.ply);
    else host.position(E.START_FEN, null);
    paintPills(report);
    overlay(row, uci);

    // Bewertungsbalken (nur mit berechneter Bewertung)
    meter.classList.toggle('empty', !report);
    if (report) {
      const fill = evaluation?.winner ? (evaluation.winner === 'w' ? 100 : 0) : 50 + evalValue(evaluation) * 4.6;
      const fillEl = $('#lrMeterFill');
      fillEl.style.height = fill + '%';
      fillEl.style.top = host.flipped() ? '0' : 'auto';
      fillEl.style.bottom = host.flipped() ? 'auto' : '0';
      // Zahl gut lesbar am Ende der Seite, die vorne liegt (Weiß: dunkle Schrift auf Hell).
      const label = $('#lrMeterLabel'), whiteAhead = evaluation?.winner ? evaluation.winner === 'w' : evalValue(evaluation) >= 0;
      const atBottom = whiteAhead !== host.flipped();
      label.textContent = meterLabel(evaluation);
      label.classList.toggle('dark-side', !whiteAhead);
      label.style.top = atBottom ? 'auto' : '4px';
      label.style.bottom = atBottom ? '4px' : 'auto';
      meter.title = 'Stellungsbewertung aus Sicht von Weiß: ' + evalLabel(evaluation);
    } else { $('#lrMeterLabel').textContent = ''; meter.title = ''; }

    // Seitenleiste
    renderStatus(report);
    const scores = $('#lrScores');
    scores.hidden = !report;
    if (report) scores.innerHTML = ['w', 'b'].map(c => '<div><i class="le-dot le-dot-' + c + '" aria-hidden="true"></i><span>' + esc(report.summary[c].name) + '</span><b title="Genauigkeit">' + accuracy(report.summary[c].accuracy) + '</b></div>').join('');

    const comment = $('#lrComment');
    comment.hidden = !report;
    if (report) {
      const kind = row ? KINDS[row.kind] || KINDS.best : null;
      comment.style.setProperty('--mark', kind ? kind.color : 'var(--c-muted,#c8bdec)');
      $('#lrSymbol').innerHTML = kind ? icon(row.kind, 40) : '';
      $('#lrLabel').textContent = kind ? kind.name : 'Ausgangsstellung';
      $('#lrMove').textContent = row ? row.moveNumber + (row.color === 'w' ? '. ' : ' … ') + san(row.san) : 'Vor dem ersten Zug';
      $('#lrEval').textContent = evalLabel(evaluation);
      $('#lrExplanation').textContent = row
        ? row.explanation.replace(/\b[NBRQK][a-h1-8]?[a-h1-8]?x?[a-h][1-8](?:=[NBRQ])?[+#]?/g, san)
        : 'Wähle einen Zug in der Zugfolge oder springe mit „Nächster“ zu den wichtigsten Momenten.';
    }
    buildChart(report);
    buildList(report);
    $('#lrPly').textContent = total ? 'Zug ' + rv.ply + ' / ' + total : '';

    const qd = $('#lrQuality');
    qd.hidden = !report;
    if (report && qd.dataset.key !== rv.key) {
      qd.dataset.key = rv.key;
      $('#lrCounts').innerHTML = '<div class="lr-count lr-count-head"><span></span><b>' + esc(report.summary.w.name) + '</b><b>' + esc(report.summary.b.name) + '</b></div>' +
        Object.entries(KINDS).map(([k, m]) => '<div class="lr-count"><span>' + icon(k, 18) + m.name + '</span><b>' + Number(report.summary.w.counts[k] || 0) + '</b><b>' + Number(report.summary.b.counts[k] || 0) + '</b></div>').join('');
    }

    // Auswahl in der Zugfolge
    document.querySelectorAll('#lrMoves [data-ply]').forEach(b => {
      const on = Number(b.dataset.ply) === rv.ply;
      b.classList.toggle('selected', on);
      if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    const sel = $('#lrMoves .selected'), list = $('#lrMoves');
    if (sel) {
      const a = sel.getBoundingClientRect(), b = list.getBoundingClientRect();
      if (a.top < b.top) list.scrollTop += a.top - b.top - 4;
      else if (a.bottom > b.bottom) list.scrollTop += a.bottom - b.bottom + 4;
    } else if (rv.ply === 0) list.scrollTop = 0;

    // Navigation
    $('#lrFirst').disabled = $('#lrPrev').disabled = rv.ply === 0;
    $('#lrNext').disabled = $('#lrLast').disabled = rv.ply >= total;
    const moment = $('#lrMoment'), next = nextMomentIndex();
    moment.disabled = next < 0;
    if (!report) {
      $('#lrMomentIcon').innerHTML = '';
      moment.title = 'Verfügbar, sobald die Analyse fertig ist';
      moment.setAttribute('aria-label', 'Nächster wichtiger Moment – verfügbar, sobald die Analyse fertig ist');
    } else if (next < 0) {
      $('#lrMomentIcon').innerHTML = '';
      moment.title = 'Keine brillanten Züge, Fehler oder Patzer in dieser Partie';
      moment.setAttribute('aria-label', 'Nächster wichtiger Moment – keiner vorhanden');
    } else {
      const target = rows[next], text = KINDS[target.kind].name + ': ' + target.moveNumber + (target.color === 'w' ? '. ' : ' … ') + san(target.san);
      $('#lrMomentIcon').innerHTML = icon(target.kind, 20);
      moment.title = 'Nächster wichtiger Moment – ' + text;
      moment.setAttribute('aria-label', 'Nächster wichtiger Moment: ' + text);
    }
  }

  // Layout: Brettgröße so wählen, dass auf Tablet/Desktop alles ohne Seiten-Scrollen passt.
  function layoutKind() {
    const w = innerWidth, h = innerHeight;
    if (w >= 900 || (w >= 700 && w > h)) return 'side';
    return w >= 700 ? 'stack' : 'phone';
  }
  function fit() {
    if (mode !== 'review') return;
    const kind = layoutKind(), meterW = kind === 'phone' ? 32 : 40, gap = 16, bottomPad = 24;
    document.body.dataset.crLayout = kind;
    panel.style.height = '';
    const width = playArea.parentElement.clientWidth;
    const top = playArea.getBoundingClientRect().top + window.scrollY;
    const chrome = $('#pillTop').offsetHeight + $('#pillBot').offsetHeight + nav.offsetHeight + 3 * 8;
    let size;
    if (kind === 'side') {
      const panelW = Math.round(Math.min(420, Math.max(300, width * 0.32)));
      playArea.style.setProperty('--cr-panel-w', panelW + 'px');
      size = Math.min(innerHeight - top - chrome - bottomPad, width - panelW - gap - meterW, 900);
    } else if (kind === 'stack') {
      const panelMin = 300, barH = bar.offsetHeight + 12;
      size = Math.min(width - meterW, innerHeight - top - barH - chrome - panelMin - gap - bottomPad);
    } else size = width - meterW;
    size = Math.max(232, Math.floor(size / 8) * 8);
    playArea.style.setProperty('--cr-board', size + 'px');
    if (kind !== 'phone') {
      const panelTop = panel.getBoundingClientRect().top + window.scrollY;
      const bottom = kind === 'side' ? boardCol.getBoundingClientRect().bottom + window.scrollY : innerHeight - bottomPad;
      panel.style.height = Math.max(260, Math.round(bottom - panelTop)) + 'px';
    }
  }

  function refresh() {
    if (mode === 'end') renderEnd();
    if (mode === 'review') paint();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  FREIGABE (nur verifizierte Konten: Verifiziert, Supporter, Dev)
  // ════════════════════════════════════════════════════════════════════════
  const ALLOWED = ['verified', 'support', 'dev'];
  function gate() {
    const a = window.SpioniroAccount, role = a?.isLoggedIn?.() ? a.getSnapshot?.()?.role : null;
    const next = ALLOWED.includes(role) ? a.getUserId() : null;
    serverAllowed = ['dev', 'support'].includes(role);
    document.documentElement.classList.toggle('cr-on', !!next);
    if (next === owner) return;
    // Konto gewechselt: Analyseansichten schließen, Berichte des alten Kontos verwerfen.
    const wasActive = mode !== 'idle';
    onReset();
    owner = next;
    cache.clear(); failures.clear(); quickStarted.clear(); sources.clear();
    for (const id of ['lrMoves', 'lrCounts', 'lrExplanation', 'lrScores', 'leSummary']) $('#' + id).replaceChildren();
    // Beendete Partie: neues Konto sieht Popup bzw. ohne Freigabe den bisherigen Dialog.
    if (wasActive) host.showEnd();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  EREIGNISSE
  // ════════════════════════════════════════════════════════════════════════
  $('#leAnalyse').onclick = analyseCurrent;
  $('#leLobby').onclick = $('#lvMenu').onclick = () => host.menu();
  $('#leClose').onclick = viewBoard;
  $('#leRematch').onclick = () => host.rematch();
  endCard.addEventListener('click', e => { if (e.target === endCard) viewBoard(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && mode === 'end' && !endCard.hidden) viewBoard(); });
  $('#lvResult').onclick = backToResult;
  $('#leSummary').addEventListener('click', e => {
    if (e.target.closest('#leRetry') && ending?.pgn) { failures.delete(keyOf(ending.pgn, 'quick')); ensure(ending.pgn, 'quick'); }
  });
  $('#lrBack').onclick = closeReview;
  $('#lrStatus').addEventListener('click', e => {
    if (e.target.closest('#lrCancel') && rv && jobFor(rv.key)) { cancelJob(); failures.set(rv.key, 'Analyse abgebrochen.'); refresh(); }
    if (e.target.closest('#lrRetry') && rv?.pgn) ensure(rv.pgn, 'standard');
  });
  $('#lrFirst').onclick = () => select(0);
  $('#lrPrev').onclick = () => select(rv.ply - 1);
  $('#lrNext').onclick = () => select(rv.ply + 1);
  $('#lrLast').onclick = () => select(rowCount());
  $('#lrFlip').onclick = () => { host.flip(); paint(); };
  $('#lrMoment').onclick = () => { const i = nextMomentIndex(); if (i >= 0) select(i + 1); };
  $('#lrChart').onclick = e => {
    const report = currentReport();
    if (!report) return;
    const r = e.currentTarget.getBoundingClientRect();
    select(Math.round((e.clientX - r.left) / r.width * report.rows.length));
  };
  $('#lrMoves').onclick = e => { const b = e.target.closest('[data-ply]'); if (b) select(Number(b.dataset.ply)); };

  window.ChessReview = {
    onGameEnd, onReset,
    exportPgn: sourcePgn,
    // Für Browser-Tests: Zustand der Ansichten
    state: () => ({
      mode, job: job ? { profile: job.profile, status: job.status } : null,
      cached: [...cache.keys()].map(k => k.split('\n')[0]), ply: rv?.ply ?? null,
      ending: ending?.pgn ? { quick: cache.has(keyOf(ending.pgn, 'quick')), standard: cache.has(keyOf(ending.pgn, 'standard')) } : null,
    }),
  };

  window.addEventListener('chess:state', () => {
    // Jedes Neuzeichnen des Spiels (z. B. nach Größenänderung) setzt die Spielerzeilen
    // auf den Live-Stand zurück; in der Analyse gelten Name/Material/Genauigkeit der gezeigten Stellung.
    if (mode === 'review' && rv) paintPills(currentReport());
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (mode === 'review') { fit(); paint(); } else syncUnder(); }, 80);
  });
  document.addEventListener('keydown', e => {
    if (mode !== 'review' || !rv || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const target = e.key === 'ArrowLeft' ? rv.ply - 1 : e.key === 'ArrowRight' ? rv.ply + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rowCount() : null;
    if (target !== null) { e.preventDefault(); e.stopImmediatePropagation(); select(target); }
  }, true);
  window.SpioniroAccount?.onChange?.(gate);
  gate();
  setTimeout(gate, 0);
})();
