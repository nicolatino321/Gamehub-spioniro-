/**
 * engine.js – Vollständige Schach-Regel-Engine (Spielehub).
 *
 * Reine Logik, kein DOM. Bietet alles, was für ein echtes Schachspiel nötig ist:
 *   • Brett-Aufbau, Figuren, Zugregeln aller Figuren
 *   • Schach, Schachmatt, Patt, 50-Züge-Regel, dreifache Stellungswiederholung,
 *     totes Material (Remis bei unzureichendem Material)
 *   • Rochade (kurz/lang, mit allen Bedingungen)
 *   • En Passant
 *   • Bauernumwandlung (Promotion)
 *   • Legale Züge (Selbst-Schach wird ausgeschlossen)
 *   • Zugverlauf inkl. geschlagener Figuren
 *
 * Brett-Repräsentation:
 *   board: Array[8][8], Index [r][c] mit r=0 (oben, Reihe 8) … r=7 (unten, Reihe 1)
 *          c=0 (Linie a) … c=7 (Linie h).  Weiß startet unten (r=6,7).
 *   Feld: null oder { type:'p|n|b|r|q|k', color:'w|b' }
 *
 * Eine Stellung (state) ist serialisierbar (für Online-Sync):
 *   {
 *     board, turn:'w|b',
 *     castling:{ wK,wQ,bK,bQ },   // Rochade-Rechte
 *     ep: [r,c] | null,           // En-Passant-Zielfeld
 *     halfmove, fullmove,
 *     history: [ moveRecord, … ], // für Zugverlauf / Undo
 *     status: 'playing|check|checkmate|stalemate|draw',
 *     winner: 'w|b|null',
 *     captured: { w:[...types], b:[...types] }  // geschlagene Figuren je Farbe
 *   }
 */
window.ChessEngine = (function () {
  'use strict';

  const FILES = 'abcdefgh';
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  // Figurenwerte für „unzureichendes Material" & einfache Heuristik
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  // ── Hilfen ──────────────────────────────────────────────────────────────
  function inBounds(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
  function cloneBoard(b) { return b.map(row => row.map(p => (p ? { type: p.type, color: p.color } : null))); }
  function other(color) { return color === 'w' ? 'b' : 'w'; }
  function sq(r, c) { return FILES[c] + (8 - r); }            // [r,c] → "e4"
  function fromSq(s) { return [8 - parseInt(s[1], 10), FILES.indexOf(s[0])]; }

  // ── Aufbau ──────────────────────────────────────────────────────────────
  function emptyBoard() { return Array.from({ length: 8 }, () => Array(8).fill(null)); }

  function boardFromFen(placement) {
    const b = emptyBoard();
    const rows = placement.split('/');
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (/\d/.test(ch)) { c += parseInt(ch, 10); continue; }
        const color = ch === ch.toUpperCase() ? 'w' : 'b';
        b[r][c] = { type: ch.toLowerCase(), color };
        c++;
      }
    }
    return b;
  }

  function createGame() {
    const [placement, turn, castling, ep] = START_FEN.split(' ');
    return {
      board: boardFromFen(placement),
      turn,
      castling: {
        wK: castling.includes('K'), wQ: castling.includes('Q'),
        bK: castling.includes('k'), bQ: castling.includes('q'),
      },
      ep: ep === '-' ? null : fromSq(ep),
      halfmove: 0,
      fullmove: 1,
      history: [],
      positions: {},          // Stellungs-Zähler für 3-fache Wiederholung
      status: 'playing',
      winner: null,
      captured: { w: [], b: [] },
    };
  }

  // ── Stellung als Schlüssel (für Wiederholung) ────────────────────────────
  function positionKey(g) {
    let k = '';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = g.board[r][c];
      k += p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '.';
    }
    k += '|' + g.turn;
    k += '|' + (g.castling.wK ? 'K' : '') + (g.castling.wQ ? 'Q' : '') + (g.castling.bK ? 'k' : '') + (g.castling.bQ ? 'q' : '');
    k += '|' + (g.ep ? sq(g.ep[0], g.ep[1]) : '-');
    return k;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  ANGRIFFE / SCHACH
  // ════════════════════════════════════════════════════════════════════════
  // Greift `color` das Feld (r,c) an? (Für Schach-Erkennung & Rochade.)
  function isAttacked(board, r, c, color) {
    // Bauern: ein Bauer von `color`, der (r,c) angreift, steht ENTGEGEN seiner
    // Zugrichtung. Weiße Bauern ziehen nach oben (r-1) → ein weißer Bauer, der
    // (r,c) bedroht, steht eine Reihe TIEFER (r+1). Für Schwarz umgekehrt.
    const dir = color === 'w' ? 1 : -1;
    for (const dc of [-1, 1]) {
      const rr = r + dir, cc = c + dc;
      if (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p && p.color === color && p.type === 'p') return true;
      }
    }
    // Springer
    const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
    for (const [dr, dc] of KN) {
      const rr = r + dr, cc = c + dc;
      if (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p && p.color === color && p.type === 'n') return true;
      }
    }
    // König
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p && p.color === color && p.type === 'k') return true;
      }
    }
    // Läufer / Dame (diagonal)
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      let rr = r + dr, cc = c + dc;
      while (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p) {
          if (p.color === color && (p.type === 'b' || p.type === 'q')) return true;
          break;
        }
        rr += dr; cc += dc;
      }
    }
    // Turm / Dame (gerade)
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      let rr = r + dr, cc = c + dc;
      while (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p) {
          if (p.color === color && (p.type === 'r' || p.type === 'q')) return true;
          break;
        }
        rr += dr; cc += dc;
      }
    }
    return false;
  }

  function findKing(board, color) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type === 'k' && p.color === color) return [r, c];
    }
    return null;
  }

  function inCheck(board, color) {
    const k = findKing(board, color);
    if (!k) return false;
    return isAttacked(board, k[0], k[1], other(color));
  }

  // ════════════════════════════════════════════════════════════════════════
  //  PSEUDO-LEGALE ZÜGE (ohne Selbst-Schach-Prüfung)
  // ════════════════════════════════════════════════════════════════════════
  // Liefert Züge: { from:[r,c], to:[r,c], piece, capture:bool, flags:{...} }
  function pseudoMoves(g, r, c) {
    const board = g.board;
    const p = board[r][c];
    if (!p) return [];
    const color = p.color;
    const moves = [];
    const add = (tr, tc, flags = {}) => {
      const t = board[tr][tc];
      moves.push({ from: [r, c], to: [tr, tc], piece: p.type, color, capture: !!t, flags });
    };

    if (p.type === 'p') {
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      const promoRow = color === 'w' ? 0 : 7;
      // 1 vor
      if (inBounds(r + dir, c) && !board[r + dir][c]) {
        if (r + dir === promoRow) for (const pr of ['q', 'r', 'b', 'n']) add(r + dir, c, { promotion: pr });
        else add(r + dir, c, {});
        // 2 vor
        if (r === startRow && !board[r + 2 * dir][c]) add(r + 2 * dir, c, { double: true });
      }
      // schlagen
      for (const dc of [-1, 1]) {
        const tr = r + dir, tc = c + dc;
        if (!inBounds(tr, tc)) continue;
        const t = board[tr][tc];
        if (t && t.color !== color) {
          if (tr === promoRow) for (const pr of ['q', 'r', 'b', 'n']) add(tr, tc, { promotion: pr });
          else add(tr, tc, {});
        } else if (g.ep && g.ep[0] === tr && g.ep[1] === tc) {
          // En Passant
          moves.push({ from: [r, c], to: [tr, tc], piece: 'p', color, capture: true, flags: { enpassant: true } });
        }
      }
      return moves;
    }

    if (p.type === 'n') {
      const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
      for (const [dr, dc] of KN) {
        const tr = r + dr, tc = c + dc;
        if (!inBounds(tr, tc)) continue;
        const t = board[tr][tc];
        if (!t || t.color !== color) add(tr, tc, {});
      }
      return moves;
    }

    if (p.type === 'k') {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const tr = r + dr, tc = c + dc;
        if (!inBounds(tr, tc)) continue;
        const t = board[tr][tc];
        if (!t || t.color !== color) add(tr, tc, {});
      }
      // Rochade
      addCastling(g, r, c, color, moves);
      return moves;
    }

    // Gleitende Figuren
    let dirs = [];
    if (p.type === 'b') dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    else if (p.type === 'r') dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    else if (p.type === 'q') dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      let tr = r + dr, tc = c + dc;
      while (inBounds(tr, tc)) {
        const t = board[tr][tc];
        if (!t) { add(tr, tc, {}); }
        else { if (t.color !== color) add(tr, tc, {}); break; }
        tr += dr; tc += dc;
      }
    }
    return moves;
  }

  // Rochade-Züge (Bedingungen: Rechte vorhanden, Felder frei, König nicht im
  // Schach, läuft nicht durch bedrohte Felder).
  function addCastling(g, r, c, color, moves) {
    const board = g.board;
    const enemy = other(color);
    const homeRow = color === 'w' ? 7 : 0;
    if (r !== homeRow || c !== 4) return;
    if (inCheck(board, color)) return;

    const kingside = color === 'w' ? g.castling.wK : g.castling.bK;
    const queenside = color === 'w' ? g.castling.wQ : g.castling.bQ;

    // Kurze Rochade (König nach g, Turm h→f)
    if (kingside && board[homeRow][7] && board[homeRow][7].type === 'r' && board[homeRow][7].color === color) {
      if (!board[homeRow][5] && !board[homeRow][6]
        && !isAttacked(board, homeRow, 5, enemy) && !isAttacked(board, homeRow, 6, enemy)) {
        moves.push({ from: [r, c], to: [homeRow, 6], piece: 'k', color, capture: false, flags: { castle: 'k' } });
      }
    }
    // Lange Rochade (König nach c, Turm a→d)
    if (queenside && board[homeRow][0] && board[homeRow][0].type === 'r' && board[homeRow][0].color === color) {
      if (!board[homeRow][1] && !board[homeRow][2] && !board[homeRow][3]
        && !isAttacked(board, homeRow, 3, enemy) && !isAttacked(board, homeRow, 2, enemy)) {
        moves.push({ from: [r, c], to: [homeRow, 2], piece: 'k', color, capture: false, flags: { castle: 'q' } });
      }
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  LEGALE ZÜGE (Selbst-Schach ausgeschlossen)
  // ════════════════════════════════════════════════════════════════════════
  // Wendet einen Zug auf eine *Kopie* des Boards an (ohne Status/History) – nur
  // um zu prüfen, ob der eigene König danach im Schach steht.
  function applyToBoard(board, mv, ep) {
    const b = cloneBoard(board);
    const [fr, fc] = mv.from, [tr, tc] = mv.to;
    const piece = b[fr][fc];
    b[tr][tc] = piece;
    b[fr][fc] = null;
    if (mv.flags.enpassant) {
      // geschlagener Bauer steht auf der Reihe des ziehenden Bauern
      b[fr][tc] = null;
    }
    if (mv.flags.promotion) b[tr][tc] = { type: mv.flags.promotion, color: piece.color };
    if (mv.flags.castle) {
      const homeRow = tr;
      if (mv.flags.castle === 'k') { b[homeRow][5] = b[homeRow][7]; b[homeRow][7] = null; }
      else { b[homeRow][3] = b[homeRow][0]; b[homeRow][0] = null; }
    }
    return b;
  }

  function legalMovesFrom(g, r, c) {
    const p = g.board[r][c];
    if (!p || p.color !== g.turn) return [];
    return pseudoMoves(g, r, c).filter(mv => {
      const b = applyToBoard(g.board, mv, g.ep);
      return !inCheck(b, p.color);
    });
  }

  function allLegalMoves(g, color) {
    color = color || g.turn;
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = g.board[r][c];
      if (p && p.color === color) {
        for (const mv of legalMovesFrom(g, r, c)) out.push(mv);
      }
    }
    return out;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  ZUG AUSFÜHREN
  // ════════════════════════════════════════════════════════════════════════
  // promotion: gewünschte Umwandlungsfigur ('q' default), falls der Zug ein
  // Bauer auf die letzte Reihe ist. mv kann ein vollständiges Move-Objekt aus
  // legalMovesFrom sein ODER {from,to,promotion}.
  function findLegalMove(g, from, to, promotion) {
    const list = legalMovesFrom(g, from[0], from[1]);
    return list.find(m =>
      m.to[0] === to[0] && m.to[1] === to[1] &&
      (!m.flags.promotion || m.flags.promotion === (promotion || 'q'))
    ) || null;
  }

  // Führt einen legalen Zug aus und aktualisiert den kompletten Zustand.
  // Gibt das moveRecord zurück oder null bei illegalem Zug.
  function makeMove(g, from, to, promotion) {
    const mv = findLegalMove(g, from, to, promotion);
    if (!mv) return null;
    return applyMove(g, mv);
  }

  function applyMove(g, mv) {
    const board = g.board;
    const [fr, fc] = mv.from, [tr, tc] = mv.to;
    const piece = board[fr][fc];
    const color = piece.color;
    const enemy = other(color);

    // SAN vor Ausführung berechnen (braucht Board-Kontext)
    const san = toSAN(g, mv);

    // Geschlagene Figur erfassen
    let capturedPiece = null;
    if (mv.flags.enpassant) {
      capturedPiece = board[fr][tc];
      board[fr][tc] = null;
    } else if (board[tr][tc]) {
      capturedPiece = board[tr][tc];
    }
    if (capturedPiece) {
      // captured[color] = Figuren, die `color` erbeutet hat
      g.captured[color].push(capturedPiece.type);
    }

    // Figur bewegen
    board[tr][tc] = piece;
    board[fr][fc] = null;
    if (mv.flags.promotion) board[tr][tc] = { type: mv.flags.promotion, color };

    // Rochade: Turm mitziehen
    if (mv.flags.castle) {
      const hr = tr;
      if (mv.flags.castle === 'k') { board[hr][5] = board[hr][7]; board[hr][7] = null; }
      else { board[hr][3] = board[hr][0]; board[hr][0] = null; }
    }

    // Rochade-Rechte aktualisieren
    if (piece.type === 'k') {
      if (color === 'w') { g.castling.wK = false; g.castling.wQ = false; }
      else { g.castling.bK = false; g.castling.bQ = false; }
    }
    if (piece.type === 'r') {
      if (fr === 7 && fc === 0) g.castling.wQ = false;
      if (fr === 7 && fc === 7) g.castling.wK = false;
      if (fr === 0 && fc === 0) g.castling.bQ = false;
      if (fr === 0 && fc === 7) g.castling.bK = false;
    }
    // Wird ein Turm auf seinem Ausgangsfeld geschlagen → Recht erlischt
    if (tr === 7 && tc === 0) g.castling.wQ = false;
    if (tr === 7 && tc === 7) g.castling.wK = false;
    if (tr === 0 && tc === 0) g.castling.bQ = false;
    if (tr === 0 && tc === 7) g.castling.bK = false;

    // En-Passant-Ziel setzen
    g.ep = mv.flags.double ? [(fr + tr) / 2, fc] : null;

    // Halbzug-Zähler (50-Züge-Regel): zurücksetzen bei Bauernzug/Schlag
    if (piece.type === 'p' || capturedPiece) g.halfmove = 0;
    else g.halfmove++;
    if (color === 'b') g.fullmove++;

    // Zug am Brett: Farbe wechseln
    g.turn = enemy;

    // Stellung zählen (für 3-fache Wiederholung)
    const key = positionKey(g);
    g.positions[key] = (g.positions[key] || 0) + 1;

    // Status nach dem Zug bestimmen
    updateStatus(g);

    // Vollständiges SAN-Suffix (+ / #)
    let sanFull = san;
    if (g.status === 'checkmate') sanFull += '#';
    else if (g.status === 'check') sanFull += '+';

    const record = {
      from: mv.from.slice(), to: mv.to.slice(),
      piece: mv.piece, color,
      captured: capturedPiece ? capturedPiece.type : null,
      flags: { ...mv.flags },
      san: sanFull,
      fromSq: sq(fr, fc), toSq: sq(tr, tc),
    };
    g.history.push(record);
    return record;
  }

  function updateStatus(g) {
    const color = g.turn;            // wer ist jetzt am Zug
    const legal = allLegalMoves(g, color);
    const checked = inCheck(g.board, color);
    if (legal.length === 0) {
      if (checked) { g.status = 'checkmate'; g.winner = other(color); }
      else { g.status = 'stalemate'; g.winner = null; }
      return;
    }
    // Remis-Bedingungen
    if (g.halfmove >= 100) { g.status = 'draw'; g.winner = null; g.drawReason = '50'; return; }
    const key = positionKey(g);
    if ((g.positions[key] || 0) >= 3) { g.status = 'draw'; g.winner = null; g.drawReason = 'repetition'; return; }
    if (insufficientMaterial(g.board)) { g.status = 'draw'; g.winner = null; g.drawReason = 'material'; return; }
    g.status = checked ? 'check' : 'playing';
    g.winner = null;
  }

  // Remis bei unzureichendem Material: K-K, K+L-K, K+S-K, K+L-K+L (gleichfarbig)
  function insufficientMaterial(board) {
    const pieces = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== 'k') pieces.push({ ...p, r, c });
    }
    if (pieces.length === 0) return true;                       // K-K
    if (pieces.length === 1 && (pieces[0].type === 'b' || pieces[0].type === 'n')) return true; // K+Leichtfigur
    if (pieces.length === 2 && pieces.every(p => p.type === 'b')) {
      // Beide Läufer auf gleicher Feldfarbe
      const sqColor = p => (p.r + p.c) % 2;
      if (sqColor(pieces[0]) === sqColor(pieces[1])) return true;
    }
    return false;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  SAN (Standard Algebraic Notation) – für den Zugverlauf
  // ════════════════════════════════════════════════════════════════════════
  function toSAN(g, mv) {
    if (mv.flags.castle === 'k') return 'O-O';
    if (mv.flags.castle === 'q') return 'O-O-O';
    const [fr, fc] = mv.from, [tr, tc] = mv.to;
    const piece = mv.piece;
    const capture = mv.capture;
    const dest = sq(tr, tc);

    if (piece === 'p') {
      let s = '';
      if (capture) s += FILES[fc] + 'x';
      s += dest;
      if (mv.flags.promotion) s += '=' + mv.flags.promotion.toUpperCase();
      return s;
    }
    const letter = piece.toUpperCase();
    // Mehrdeutigkeit auflösen: andere gleichartige Figuren, die auch nach (tr,tc) ziehen können
    let needFile = false, needRank = false, ambiguous = false;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (r === fr && c === fc) continue;
      const op = g.board[r][c];
      if (op && op.type === piece && op.color === mv.color) {
        const others = legalMovesFrom(g, r, c);
        if (others.some(m => m.to[0] === tr && m.to[1] === tc)) {
          ambiguous = true;
          if (c === fc) needRank = true; else needFile = true;
        }
      }
    }
    let disamb = '';
    if (ambiguous) {
      if (!needFile && !needRank) disamb = FILES[fc];
      else { if (needFile) disamb += FILES[fc]; if (needRank) disamb += (8 - fr); }
    }
    return letter + disamb + (capture ? 'x' : '') + dest;
  }

  // ── Undo (über History neu aufbauen wäre teuer; wir speichern Snapshots) ──
  // game.js verwaltet Snapshots; die Engine bietet aber auch eine Tiefkopie.
  function snapshot(g) {
    return JSON.parse(JSON.stringify(g));
  }

  // ════════════════════════════════════════════════════════════════════════
  //  ÖFFENTLICHE API
  // ════════════════════════════════════════════════════════════════════════
  return {
    FILES, START_FEN, VALUE,
    createGame, snapshot,
    legalMovesFrom, allLegalMoves, makeMove, findLegalMove, applyMove,
    inCheck, isAttacked, findKing, insufficientMaterial,
    sq, fromSq, other, inBounds,
    positionKey,
  };
})();
