/* Schach: Partieanalyse direkt im Browser (nur verifizierte Konten, siehe review.js).
 *
 * Stockfish 19 Lite (WebAssembly, ein Thread, GPL-3.0 – siehe stockfish/NOTICE.md)
 * läuft in einem Web Worker auf dem Gerät. Bewertungsmodell und Berichtsformat
 * entsprechen server/chess-analysis/analysis.py („Spioniro Review 1“, Schema 1),
 * damit Symbole, Genauigkeit und Texte gleich bleiben.
 *
 * Bewertungsmodell „Spioniro Review 2“ (01.12.2026): Gewinnchance aus Centipawns
 * (Kurve wie Lichess), nicht aus Stockfishs WDL. Das WDL ist für Engine-gegen-Engine
 * kalibriert (+1 Bauer ≈ 50 % Sieg) und machte aus normalen Schwankungen in menschlichen
 * Partien „Patzer“ (z. B. Kasparovs 24.Txd4 gegen Topalov). Bester und gespielter Zug
 * kommen immer aus derselben Stellung mit demselben Budget: Steht der gespielte Zug nicht
 * in den Hauptvarianten, wird er per `searchmoves` gezielt nachgerechnet (wie root_moves
 * auf dem Server) – sonst verglich man zwei verschieden tiefe Suchen.
 *
 * API: window.ChessLocalAnalysis = { supported(), review(src, profile, { progress, cancelled }), stop() }
 *   src = { initialFen, names:{w,b}, moves:[{ from:[r,c], to:[r,c], promotion }], result }
 */
(function () {
  'use strict';

  const E = window.ChessEngine;
  const ENGINE_URL = new URL('stockfish/stockfish-19-lite-single.js', document.currentScript.src).href;
  const ENGINE_NAME = 'Stockfish 19 Lite';
  // Knotenbudget statt fester Zeit: schnelle Geräte sind früher fertig, langsame begrenzt movetime.
  // (Server: 60 000 / 180 000 Knoten.)
  const PROFILES = { quick: { movetime: 100, nodes: 40000, depth: 16 }, standard: { movetime: 350, nodes: 150000, depth: 22 } };
  const LABELS = {
    brilliant: 'Brillant', great: 'Großartig', best: 'Bester Zug', excellent: 'Ausgezeichnet', good: 'Gut',
    book: 'Buchzug', inaccuracy: 'Ungenauigkeit', mistake: 'Fehler', blunder: 'Patzer', miss: 'Verpasste Chance',
  };
  // Kleines, selbst gepflegtes Eröffnungsrepertoire (identisch mit dem Server).
  const OPENINGS = {
    'Spanische Partie': 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7',
    'Italienische Partie': 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3',
    'Zweispringerspiel': 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5',
    'Schottische Partie': 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4',
    'Russische Verteidigung': 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4',
    'Sizilianische Verteidigung': 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3',
    'Französische Verteidigung': 'e4 e6 d4 d5 Nc3 Nf6',
    'Caro-Kann-Verteidigung': 'e4 c6 d4 d5 Nc3 dxe4 Nxe4',
    'Damengambit': 'd4 d5 c4 e6 Nc3 Nf6 Nf3 Be7',
    'Slawische Verteidigung': 'd4 d5 c4 c6 Nf3 Nf6 Nc3',
    'Indische Verteidigung': 'd4 Nf6 c4 e6 Nc3 Bb4',
    'Königsindische Verteidigung': 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6',
    'Englische Eröffnung': 'c4 e5 Nc3 Nf6 Nf3 Nc6',
    'Réti-Eröffnung': 'Nf3 d5 c4',
  };
  const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  // ════════════════════════════════════════════════════════════════════════
  //  STELLUNGEN (über die vorhandene Regel-Engine)
  // ════════════════════════════════════════════════════════════════════════
  function gameFromFen(fen) {
    const [placement, turn, rights = '-', ep = '-', half, full] = fen.split(' ');
    const g = E.createGame();
    g.board = placement.split('/').map(rank => {
      const out = [];
      for (const c of rank) {
        if (/[1-8]/.test(c)) for (let n = 0; n < Number(c); n++) out.push(null);
        else out.push({ type: c.toLowerCase(), color: c === c.toUpperCase() ? 'w' : 'b' });
      }
      return out;
    });
    g.turn = turn;
    g.castling = { wK: rights.includes('K'), wQ: rights.includes('Q'), bK: rights.includes('k'), bQ: rights.includes('q') };
    g.ep = ep !== '-' ? E.fromSq(ep) : null;
    g.halfmove = Number(half) || 0; g.fullmove = Number(full) || 1;
    return g;
  }
  function fenOf(g) {
    const placement = g.board.map(row => {
      let s = '', empty = 0;
      for (const p of row) {
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        s += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
      return s + (empty || '');
    }).join('/');
    const c = g.castling, rights = (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '') || '-';
    return placement + ' ' + g.turn + ' ' + rights + ' ' + (g.ep ? E.sq(g.ep[0], g.ep[1]) : '-') + ' ' + g.halfmove + ' ' + g.fullmove;
  }
  const clone = g => E.snapshot(g);
  const uciOf = rec => E.sq(rec.from[0], rec.from[1]) + E.sq(rec.to[0], rec.to[1]) + (rec.flags?.promotion || rec.promotion || '');
  // Findet einen UCI-Zug in der Stellung; null, wenn er nicht legal ist.
  function legal(g, uci) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci || '')) return null;
    const from = E.fromSq(uci.slice(0, 2)), to = E.fromSq(uci.slice(2, 4)), promo = uci[4] || null;
    const mv = E.findLegalMove(g, from, to, promo);
    return mv && (!mv.flags.promotion || mv.flags.promotion === (promo || 'q')) ? mv : null;
  }
  function push(g, uci) {
    const mv = legal(g, uci);
    return mv ? E.applyMove(g, mv) : null;
  }
  const over = g => ['checkmate', 'stalemate', 'draw'].includes(g.status);
  const outcomeWinner = g => (g.status === 'checkmate' ? g.winner : null);

  // ════════════════════════════════════════════════════════════════════════
  //  STOCKFISH-WORKER
  // ════════════════════════════════════════════════════════════════════════
  let worker = null, ready = null, broken = false, listener = null;
  function send(cmd) { worker.postMessage(cmd); }
  function boot() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      try { worker = new Worker(ENGINE_URL); } catch (e) { reject(e); return; }
      const timer = setTimeout(() => reject(Error('Stockfish konnte nicht geladen werden.')), 30000);
      let step = 0;
      worker.onerror = e => { clearTimeout(timer); reject(Error(e.message || 'Stockfish konnte nicht geladen werden.')); };
      worker.onmessage = ev => {
        const line = String(ev.data);
        if (listener) { listener(line); return; }
        if (step === 0 && line === 'uciok') {
          step = 1;
          send('setoption name UCI_ShowWDL value true');
          send('setoption name Hash value 32');
          send('isready');
        } else if (step === 1 && line === 'readyok') { step = 2; clearTimeout(timer); resolve(); }
      };
      send('uci');
    }).catch(e => {
      broken = true;
      try { worker?.terminate(); } catch (_) {}
      worker = null;
      throw e;
    });
    return ready;
  }
  function command(cmd, until) {
    return new Promise(resolve => {
      listener = line => { if (until(line)) { listener = null; resolve(line); } };
      send(cmd);
    });
  }
  // Eine Suche: liefert die Hauptvarianten (MultiPV) mit Bewertung und WDL aus Sicht der Seite am Zug.
  async function search(position, multipv, limits, only) {
    send('setoption name MultiPV value ' + multipv);
    send(position);
    const lines = [];
    const watchdog = setTimeout(() => send('stop'), limits.movetime * 20 + 5000);
    await new Promise(resolve => {
      listener = line => {
        if (line.startsWith('bestmove')) { listener = null; resolve(); return; }
        if (!line.startsWith('info ') || !/ pv /.test(line) || / (upper|lower)bound/.test(line)) return;
        const t = line.split(' '), get = k => { const i = t.indexOf(k); return i < 0 ? null : t[i + 1]; };
        const idx = Number(get('multipv') || 1) - 1, si = t.indexOf('score');
        if (si < 0) return;
        const score = t[si + 1] === 'mate' ? { mate: Number(t[si + 2]) } : { cp: Number(t[si + 2]) };
        const wi = t.indexOf('wdl');
        lines[idx] = {
          score, depth: Number(get('depth') || 0),
          wdl: wi < 0 ? null : [Number(t[wi + 1]), Number(t[wi + 2]), Number(t[wi + 3])],
          pv: t.slice(t.indexOf('pv') + 1),
        };
      };
      send('go depth ' + limits.depth + ' nodes ' + limits.nodes + ' movetime ' + limits.movetime + (only ? ' searchmoves ' + only : ''));
    });
    clearTimeout(watchdog);
    return lines.filter(Boolean);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  BEWERTUNG (wie analysis.py)
  // ════════════════════════════════════════════════════════════════════════
  // Gewinnchance 0…1 aus Sicht von `pov` – Kurve wie Lichess (aus Partien von Menschen ermittelt):
  // +1 Bauer ≈ 59 %, +2 ≈ 68 %, +3 ≈ 75 %, +5 ≈ 86 %. Matt = 1 bzw. 0. Bewusst nicht Stockfishs WDL (s. o.).
  function winChance(score) {
    if (score.mate != null) return score.mate > 0 ? 1 : 0;
    const cp = Math.min(1000, Math.max(-1000, Number(score.cp) || 0));
    return 1 / (1 + Math.exp(-0.00368208 * cp));
  }
  function expectation(info, sideToMove, pov) {
    const e = winChance(info.score);
    return sideToMove === pov ? e : 1 - e;
  }
  // Bewertung aus Sicht von Weiß für den Bericht.
  function evalJson(score, sideToMove, after) {
    if (after && over(after)) {
      const winner = outcomeWinner(after);
      return { cp: winner ? null : 0, mate: winner ? 0 : null, winner };
    }
    const sign = sideToMove === 'w' ? 1 : -1;
    return { cp: score.cp != null ? score.cp * sign : null, mate: score.mate != null ? score.mate * sign : null, winner: null };
  }
  function material(board, color) {
    let sum = 0;
    for (const row of board) for (const p of row) if (p) sum += PIECE_VALUE[p.type] * (p.color === color ? 1 : -1);
    return sum;
  }
  // Vorsichtig: Die Enginevariante nimmt tatsächlich ein Opfer von mindestens einer Leichtfigur an.
  function isSacrifice(g, move, pv) {
    if (pv.length < 2 || pv[0] !== move) return false;
    const color = g.turn, before = material(g.board, color), copy = clone(g);
    if (!push(copy, move)) return false;
    const reply = legal(copy, pv[1]);
    if (!reply || !reply.capture) return false;
    const [tr, tc] = reply.to, victim = reply.flags.enpassant ? copy.board[reply.from[0]][tc] : copy.board[tr][tc];
    if (!victim || victim.color !== color || PIECE_VALUE[victim.type] < 3) return false;
    E.applyMove(copy, reply);
    if (pv.length > 2) push(copy, pv[2]);
    return before - material(copy.board, color) >= 2;
  }
  function classify({ loss, isBest, forced, book, sacrifice, bestPoints, playedPoints, secondPoints, opponentLoss }) {
    if (forced) return 'best';
    if (book && loss < 0.02) return 'book';
    if (loss <= 0.005 && sacrifice && playedPoints >= 0.4 && bestPoints < 0.95) return 'brilliant';
    if (isBest && secondPoints != null && bestPoints >= 0.4 && bestPoints - secondPoints >= 0.15) return 'great';
    if (opponentLoss >= 0.10 && bestPoints >= 0.65 && playedPoints < 0.60 && loss >= 0.10) return 'miss';
    if (isBest) return 'best';
    if (loss < 0.02) return 'excellent';
    if (loss < 0.05) return 'good';
    if (loss < 0.10) return 'inaccuracy';
    if (loss < 0.20) return 'mistake';
    return 'blunder';
  }
  function lineJson(g, moves, limit = 8) {
    const copy = clone(g), line = [];
    for (const uci of moves.slice(0, limit)) {
      const rec = push(copy, uci);
      if (!rec) break;
      line.push({ uci, san: rec.san, fen: fenOf(copy) });
    }
    return line;
  }
  function explain(kind, forced, opening, bestSan, after, playerMate) {
    if (after.status === 'checkmate') return 'Du setzt den gegnerischen König schachmatt.';
    if (forced) return 'Du hattest hier nur einen legalen Zug.';
    if (kind === 'book') return 'Bekannter Eröffnungszug: ' + opening + '.';
    if (playerMate != null && playerMate < 0) return 'Nach diesem Zug kann dein Gegner Matt erzwingen. Besser war ' + bestSan + '.';
    return {
      brilliant: 'Ein starkes Materialopfer: In der Enginevariante gibst du Material ab und behältst genügend Gegenwert.',
      great: 'Ein wichtiger Fund: Die zweitbeste untersuchte Möglichkeit ist deutlich schwächer.',
      best: 'Du hast den besten Zug der Analyse gefunden.',
      excellent: 'Sehr nah am besten Zug. Die Alternative ' + bestSan + ' ist etwas genauer.',
      good: 'Ein guter Zug mit einem kleinen Zugeständnis. Genauer war ' + bestSan + '.',
      inaccuracy: 'Du gibst deinem Gegner zusätzliche Chancen. Besser war ' + bestSan + '.',
      mistake: 'Dieser Zug verschlechtert deine Stellung deutlich. Besser war ' + bestSan + '.',
      blunder: 'Ein schwerer Fehler: Du gibst einen großen Teil deiner Chancen ab. Besser war ' + bestSan + '.',
      miss: 'Du nutzt den vorherigen Fehler deines Gegners nicht aus. Die Chance war ' + bestSan + '.',
    }[kind];
  }
  const abort = () => Object.assign(Error('Analyse abgebrochen.'), { name: 'AbortError' });

  // ════════════════════════════════════════════════════════════════════════
  //  ANALYSE EINER PARTIE
  // ════════════════════════════════════════════════════════════════════════
  async function run(src, profile, { progress = () => {}, cancelled = () => false } = {}) {
    const limits = PROFILES[profile];
    if (!limits) throw Error('Unbekannte Analysestufe.');
    if (!src?.moves?.length || src.moves.length > 300) throw Error('Bitte eine Partie mit 1 bis 300 Halbzügen analysieren.');
    const started = performance.now();
    await boot();
    if (cancelled()) throw abort();

    // Stellungen der Partie vorbereiten
    const games = [gameFromFen(src.initialFen)], moves = [], records = [];
    for (const m of src.moves) {
      const g = clone(games[games.length - 1]), uci = uciOf(m), rec = push(g, uci);
      if (!rec) throw Error('Die Partie enthält einen ungültigen Zug.');
      moves.push(uci); records.push(rec); games.push(g);
    }
    const total = moves.length;
    send('ucinewgame');
    await command('isready', line => line === 'readyok');

    // Jede Stellung vor einem Zug durchsuchen (zwei Hauptvarianten). Steht der gespielte Zug nicht darin,
    // wird er in derselben Stellung mit demselben Budget nachgerechnet (searchmoves).
    const results = [], playedInfo = [];
    for (let i = 0; i < total; i++) {
      if (cancelled()) throw abort();
      const g = games[i];
      const count = E.allLegalMoves(g, g.turn).length;
      const position = 'position fen ' + src.initialFen + (i ? ' moves ' + moves.slice(0, i).join(' ') : '');
      const top = await search(position, Math.min(2, count), limits);
      results.push(top);
      let own = top.find(info => info.pv[0] === moves[i]) || null;
      if (!own && count > 1 && !over(games[i + 1])) {
        if (cancelled()) throw abort();
        own = (await search(position, 1, limits, moves[i]))[0] || null;
        if (own && own.pv[0] !== moves[i]) own = null;
      }
      playedInfo.push(own);
      progress(i + 1, total);
    }
    if (cancelled()) throw abort();

    // Züge bewerten
    const rows = [], sans = [], startFen = src.initialFen === E.START_FEN;
    for (let i = 0; i < total; i++) {
      const board = games[i], after = games[i + 1], color = board.turn, move = moves[i];
      const top = results[i] || [];
      if (!top.length) throw Error('Stockfish hat keine Bewertung geliefert.');
      const best = top[0], bestMove = best.pv[0];
      const count = E.allLegalMoves(board, color).length, forced = count === 1;
      const bestPoints = expectation(best, color, color);
      // Gespielter Zug: aus den Hauptvarianten oder der gezielten Nachrechnung in derselben Stellung
      let played = playedInfo[i], playedScore, playedSide = color, playedPoints;
      if (played) {
        playedScore = played.score;
        playedPoints = expectation(played, color, color);
      } else {
        played = { score: best.score, wdl: null, pv: [move], depth: 0 };   // Partieende (unten überschrieben) oder Einzelzug
        playedScore = played.score; playedPoints = bestPoints;
      }
      if (over(after)) playedPoints = outcomeWinner(after) ? Number(outcomeWinner(after) === color) : 0.5;
      const loss = Math.max(0, bestPoints - playedPoints);
      const san = records[i].san;
      const bestCopy = clone(board), bestRec = push(bestCopy, bestMove);
      const bestSan = bestRec ? bestRec.san : bestMove;
      sans.push(san.replace(/[+#]$/, ''));
      const opening = startFen ? Object.keys(OPENINGS).find(name => {
        const line = OPENINGS[name].split(' ');
        return sans.length <= line.length && sans.every((s, k) => s === line[k]);
      }) || '' : '';
      const kind = classify({
        loss, isBest: move === bestMove || after.status === 'checkmate', forced, book: !!opening,
        sacrifice: isSacrifice(board, move, played.pv), bestPoints, playedPoints,
        secondPoints: top.length > 1 ? expectation(top[1], color, color) : null,
        opponentLoss: rows.length ? rows[rows.length - 1].loss : 0,
      });
      // Mattzähler aus Sicht des Ziehenden (wie python-chess: Matt in N inkl. des gespielten Zugs → N−1)
      const evaluation = evalJson(playedScore, playedSide, after);
      if (playedSide === color && evaluation.mate && (evaluation.mate > 0) === (color === 'w')) {
        evaluation.mate = Math.sign(evaluation.mate) * Math.max(0, Math.abs(evaluation.mate) - 1);
      }
      const playerMate = playedScore.mate != null ? (playedSide === color ? playedScore.mate : -playedScore.mate) : null;
      rows.push({
        ply: i + 1, moveNumber: board.fullmove, color, san, uci: move,
        beforeFen: fenOf(board), fen: fenOf(after), kind, label: LABELS[kind],
        best: { san: bestSan, uci: bestMove, line: lineJson(board, best.pv) },
        evaluation, beforeEvaluation: evalJson(best.score, color),
        loss: Math.round(loss * 1e5) / 1e5, depth: played.depth || 0, forced,
        explanation: explain(kind, forced, opening, bestSan, after, playerMate),
      });
    }
    const summary = {};
    for (const color of ['w', 'b']) {
      const own = rows.filter(r => r.color === color), graded = own.filter(r => !r.forced), counts = {};
      for (const r of own) counts[r.kind] = (counts[r.kind] || 0) + 1;
      summary[color] = {
        name: src.names?.[color] || (color === 'w' ? 'Weiß' : 'Schwarz'),
        accuracy: graded.length ? Math.round(graded.reduce((s, r) => s + 100 * Math.exp(-4 * r.loss), 0) / graded.length * 10) / 10 : null,
        counts,
      };
    }
    return {
      schema: 1, engine: ENGINE_NAME, model: 'Spioniro Review 2 (Gewinnchance)', local: true,
      profile, initialFen: src.initialFen, result: src.result || '*', rows, summary,
      seconds: Math.round((performance.now() - started) / 100) / 10,
    };
  }

  // Aufträge nacheinander, weil es nur eine Engine gibt.
  let chain = Promise.resolve();
  window.ChessLocalAnalysis = {
    supported: () => !broken && typeof Worker === 'function' && typeof WebAssembly === 'object',
    review(src, profile, opts) {
      const next = chain.then(() => run(src, profile, opts));
      chain = next.catch(() => {});
      return next;
    },
    // Laufende Suche sofort beenden (der Auftrag bricht dann über `cancelled` ab).
    stop() { if (worker && listener) send('stop'); },
  };
})();
