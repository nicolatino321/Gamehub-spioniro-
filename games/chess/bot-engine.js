/**
 * bot-engine.js – Schach-Bots mit einstellbarer Stärke (window.BotEngine bzw. self.BotEngine im Worker, Node: require).
 *
 * Eigener, schneller Suchkern (unabhängig von engine.js, der nur die Regeln fürs Spiel liefert):
 *   • 0x88-Brett, Zug-Erzeugung mit make/unmake, Zobrist-Hash, Transpositionstabelle
 *   • Negamax mit Alpha-Beta, Iterative Deepening, Quiescence, Zugsortierung (TT, MVV-LVA, Killer, History),
 *     Schach-Verlängerung, Null-Move, Late-Move-Reductions, Wiederholungs-/50-Züge-Remis
 *   • Bewertung: Material, Feld-Tabellen (Mittel-/Endspiel), Läuferpaar, Bauernstruktur, Freibauern, offene Linien
 *
 * Stärke wird über die Bot-Konfiguration eingestellt (siehe bots.js): Suchtiefe, Knotenlimit, Bewertungs-Rauschen,
 * Anteil Zufallszüge und ob Schlagabtausch-Suche (Quiescence) benutzt wird. Reproduzierbar mit eigenem Zufallsgenerator.
 *
 * Zugriff von außen (Brett-Koordinaten wie engine.js: [r,c], r=0 oben = Reihe 8):
 *   BotEngine.fromGame(g)                 → Stellung aus einem ChessEngine-Spielstand
 *   BotEngine.fromFen(fen)                → Stellung aus FEN
 *   BotEngine.chooseMove(pos, cfg, rng?)  → { from:[r,c], to:[r,c], promo:'q'|'r'|'b'|'n'|null, score, depth, nodes } | null
 *   BotEngine.legalMoves(pos) · perft(pos, depth) · makeMoveSan … (Tests)
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BotEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
  var PCH = ' pnbrqk';
  var KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33];
  var KINGD = [-17, -16, -15, -1, 1, 15, 16, 17];
  var BISH = [-17, -15, 15, 17];
  var ROOK = [-16, -1, 1, 16];
  var MATE = 30000, INF = 32000;
  var VAL = [0, 100, 320, 330, 500, 900, 0];

  // ── Zufall (reproduzierbar) ──────────────────────────────────────────────
  function mulberry(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function gauss(rng) { var u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  // ── Zobrist ──────────────────────────────────────────────────────────────
  var zr = mulberry(0xC0FFEE);
  var Z_LO = new Int32Array(16 * 128), Z_HI = new Int32Array(16 * 128), ZC_LO = new Int32Array(16), ZC_HI = new Int32Array(16);
  var ZE_LO = new Int32Array(8), ZE_HI = new Int32Array(8);
  var ZS_LO, ZS_HI;
  (function () {
    var r32 = function () { return (zr() * 4294967296) | 0; };
    for (var i = 0; i < Z_LO.length; i++) { Z_LO[i] = r32(); Z_HI[i] = r32() & 0x1FFFFF; }
    for (i = 0; i < 16; i++) { ZC_LO[i] = r32(); ZC_HI[i] = r32() & 0x1FFFFF; }
    for (i = 0; i < 8; i++) { ZE_LO[i] = r32(); ZE_HI[i] = r32() & 0x1FFFFF; }
    ZS_LO = r32(); ZS_HI = r32() & 0x1FFFFF;
  })();

  // ── Feld-Tabellen (aus Sicht Weiß, Index = r*8+c mit r=0 oben) ──────────
  var PST = {
    1: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    2: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    3: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    4: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    5: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    6: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  };
  var KING_EG = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
  // Tabelle je [Figurcode 1..14][Feld 0x88] für schnelle Bewertung
  var PSQ = []; var PSQ_EG_K = [new Int16Array(128), new Int16Array(128)];
  (function () {
    for (var p = 0; p < 15; p++) PSQ.push(new Int16Array(128));
    for (var t = 1; t <= 6; t++) for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
      PSQ[t][r * 16 + c] = PST[t][r * 8 + c];
      PSQ[t + 8][r * 16 + c] = PST[t][(7 - r) * 8 + c];
    }
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) { PSQ_EG_K[0][r * 16 + c] = KING_EG[r * 8 + c]; PSQ_EG_K[1][r * 16 + c] = KING_EG[(7 - r) * 8 + c]; }
  })();
  var PASSED = [0, 0, 5, 12, 24, 45, 80, 0];     // Bonus je Reihe Richtung Umwandlung (1..6)

  // ── Stellung ─────────────────────────────────────────────────────────────
  var MAXSTACK = 1024;
  function Pos() {
    this.b = new Int8Array(128);
    this.side = 0; this.castle = 0; this.ep = -1; this.half = 0; this.full = 1;
    this.ksq = [0, 0]; this.hlo = 0; this.hhi = 0; this.sp = 0;
    this.uCap = new Int8Array(MAXSTACK); this.uCas = new Int8Array(MAXSTACK); this.uEp = new Int16Array(MAXSTACK);
    this.uHalf = new Int16Array(MAXSTACK); this.uLo = new Int32Array(MAXSTACK); this.uHi = new Int32Array(MAXSTACK);
    this.keys = new Float64Array(MAXSTACK + 512); this.nk = 0;
  }
  function keyOf(pos) { return (pos.hhi >>> 0) * 4294967296 + (pos.hlo >>> 0); }
  function rehash(pos) {
    var lo = 0, hi = 0;
    for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) continue; var p = pos.b[sq]; if (p) { lo ^= Z_LO[p * 128 + sq]; hi ^= Z_HI[p * 128 + sq]; } }
    lo ^= ZC_LO[pos.castle]; hi ^= ZC_HI[pos.castle];
    if (pos.ep >= 0) { lo ^= ZE_LO[pos.ep & 7]; hi ^= ZE_HI[pos.ep & 7]; }
    if (pos.side) { lo ^= ZS_LO; hi ^= ZS_HI; }
    pos.hlo = lo; pos.hhi = hi;
  }
  var TYPE_CODE = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
  function fromGame(g) {
    var pos = new Pos();
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
      var p = g.board[r][c];
      if (p) { var code = TYPE_CODE[p.type] | (p.color === 'b' ? 8 : 0); pos.b[r * 16 + c] = code; if (p.type === 'k') pos.ksq[p.color === 'b' ? 1 : 0] = r * 16 + c; }
    }
    pos.side = g.turn === 'b' ? 1 : 0;
    pos.castle = (g.castling.wK ? 1 : 0) | (g.castling.wQ ? 2 : 0) | (g.castling.bK ? 4 : 0) | (g.castling.bQ ? 8 : 0);
    pos.ep = g.ep ? g.ep[0] * 16 + g.ep[1] : -1;
    pos.half = g.halfmove | 0; pos.full = g.fullmove | 0 || 1;
    rehash(pos); pos.keys[0] = keyOf(pos); pos.nk = 1;
    return pos;
  }
  function fromFen(fen) {
    var parts = fen.split(' '), rows = parts[0].split('/'), pos = new Pos();
    for (var r = 0; r < 8; r++) { var c = 0; for (var i = 0; i < rows[r].length; i++) { var ch = rows[r][i]; if (/\d/.test(ch)) { c += +ch; continue; } var lc = ch.toLowerCase(); var code = TYPE_CODE[lc] | (ch === lc ? 8 : 0); pos.b[r * 16 + c] = code; if (lc === 'k') pos.ksq[ch === lc ? 1 : 0] = r * 16 + c; c++; } }
    pos.side = parts[1] === 'b' ? 1 : 0;
    var cs = parts[2] || '-'; pos.castle = (cs.indexOf('K') >= 0 ? 1 : 0) | (cs.indexOf('Q') >= 0 ? 2 : 0) | (cs.indexOf('k') >= 0 ? 4 : 0) | (cs.indexOf('q') >= 0 ? 8 : 0);
    pos.ep = parts[3] && parts[3] !== '-' ? (8 - +parts[3][1]) * 16 + 'abcdefgh'.indexOf(parts[3][0]) : -1;
    pos.half = +(parts[4] || 0); pos.full = +(parts[5] || 1);
    rehash(pos); pos.keys[0] = keyOf(pos); pos.nk = 1;
    return pos;
  }

  // ── Angriffe ─────────────────────────────────────────────────────────────
  function attacked(pos, sq, by) {   // greift Farbe `by` (0/1) das Feld sq an?
    var b = pos.b, i, to, p, d;
    var off = by === 0 ? 16 : -16;      // weißer Bauer steht eine Reihe tiefer (r+1) als das angegriffene Feld
    var pw = by === 0 ? P : P | 8;
    to = sq + off - 1; if (!(to & 0x88) && b[to] === pw) return true;
    to = sq + off + 1; if (!(to & 0x88) && b[to] === pw) return true;
    var kn = by === 0 ? N : N | 8;
    for (i = 0; i < 8; i++) { to = sq + KNIGHT[i]; if (!(to & 0x88) && b[to] === kn) return true; }
    var kg = by === 0 ? K : K | 8;
    for (i = 0; i < 8; i++) { to = sq + KINGD[i]; if (!(to & 0x88) && b[to] === kg) return true; }
    var bs = by === 0 ? B : B | 8, rk = by === 0 ? R : R | 8, qn = by === 0 ? Q : Q | 8;
    for (i = 0; i < 4; i++) { d = BISH[i]; to = sq + d; while (!(to & 0x88)) { p = b[to]; if (p) { if (p === bs || p === qn) return true; break; } to += d; } }
    for (i = 0; i < 4; i++) { d = ROOK[i]; to = sq + d; while (!(to & 0x88)) { p = b[to]; if (p) { if (p === rk || p === qn) return true; break; } to += d; } }
    return false;
  }
  function inCheck(pos) { return attacked(pos, pos.ksq[pos.side], pos.side ^ 1); }

  // ── Zugerzeugung ─────────────────────────────────────────────────────────
  // Zug: from | to<<7 | promo<<14 | flags<<17   (flags: 1 Schlag, 2 En passant, 4 Rochade, 8 Doppelschritt)
  function mv(from, to, promo, fl) { return from | (to << 7) | (promo << 14) | (fl << 17); }
  function gen(pos, list, capsOnly) {
    var n = 0, b = pos.b, side = pos.side, us = side << 3, i, sq, p, t, to, d, cap, r;
    for (var rr = 0; rr < 8; rr++) for (var cc = 0; cc < 8; cc++) {
      sq = rr * 16 + cc; p = b[sq];
      if (!p || (p >> 3) !== side) continue;
      t = p & 7;
      if (t === P) {
        var fwd = side === 0 ? -16 : 16, promoRank = side === 0 ? 1 : 6, startRank = side === 0 ? 6 : 1;
        r = sq >> 4;
        to = sq + fwd;
        if (!(to & 0x88) && !b[to]) {
          if (r === promoRank) { n = addPromo(list, n, sq, to, 0); }
          else if (!capsOnly) { list[n++] = mv(sq, to, 0, 0); if (r === startRank && !b[to + fwd]) list[n++] = mv(sq, to + fwd, 0, 8); }
        }
        for (var s = -1; s <= 1; s += 2) {
          to = sq + fwd + s; if (to & 0x88) continue;
          cap = b[to];
          if (cap && (cap >> 3) !== side) { if (r === promoRank) n = addPromo(list, n, sq, to, 1); else list[n++] = mv(sq, to, 0, 1); }
          else if (to === pos.ep && !cap) list[n++] = mv(sq, to, 0, 3);
        }
      } else if (t === N) {
        for (i = 0; i < 8; i++) { to = sq + KNIGHT[i]; if (to & 0x88) continue; cap = b[to]; if (!cap) { if (!capsOnly) list[n++] = mv(sq, to, 0, 0); } else if ((cap >> 3) !== side) list[n++] = mv(sq, to, 0, 1); }
      } else if (t === K) {
        for (i = 0; i < 8; i++) { to = sq + KINGD[i]; if (to & 0x88) continue; cap = b[to]; if (!cap) { if (!capsOnly) list[n++] = mv(sq, to, 0, 0); } else if ((cap >> 3) !== side) list[n++] = mv(sq, to, 0, 1); }
        if (!capsOnly) {
          var base = side === 0 ? 112 : 0, kBit = side === 0 ? 1 : 4, qBit = side === 0 ? 2 : 8, them = side ^ 1;
          if (sq === base + 4 && !attacked(pos, sq, them)) {
            if ((pos.castle & kBit) && !b[base + 5] && !b[base + 6] && b[base + 7] === (R | us) && !attacked(pos, base + 5, them) && !attacked(pos, base + 6, them)) list[n++] = mv(sq, base + 6, 0, 4);
            if ((pos.castle & qBit) && !b[base + 3] && !b[base + 2] && !b[base + 1] && b[base] === (R | us) && !attacked(pos, base + 3, them) && !attacked(pos, base + 2, them)) list[n++] = mv(sq, base + 2, 0, 4);
          }
        }
      } else {
        var dirs = t === B ? BISH : t === R ? ROOK : null, cnt = t === Q ? 8 : 4;
        for (i = 0; i < cnt; i++) {
          d = t === Q ? (i < 4 ? BISH[i] : ROOK[i - 4]) : dirs[i];
          to = sq + d;
          while (!(to & 0x88)) {
            cap = b[to];
            if (!cap) { if (!capsOnly) list[n++] = mv(sq, to, 0, 0); }
            else { if ((cap >> 3) !== side) list[n++] = mv(sq, to, 0, 1); break; }
            to += d;
          }
        }
      }
    }
    return n;
  }
  function addPromo(list, n, from, to, capFlag) { list[n++] = mv(from, to, Q, capFlag); list[n++] = mv(from, to, N, capFlag); list[n++] = mv(from, to, R, capFlag); list[n++] = mv(from, to, B, capFlag); return n; }

  var CASTLE_MASK = new Int8Array(128).fill(15);
  CASTLE_MASK[112] = 15 & ~2; CASTLE_MASK[119] = 15 & ~1; CASTLE_MASK[116] = 15 & ~3;
  CASTLE_MASK[0] = 15 & ~8; CASTLE_MASK[7] = 15 & ~4; CASTLE_MASK[4] = 15 & ~12;

  // ── Ziehen / Zurücknehmen ────────────────────────────────────────────────
  function make(pos, m) {
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >> 17, b = pos.b, side = pos.side, sp = pos.sp;
    var p = b[from], cap = b[to], lo = pos.hlo, hi = pos.hhi;
    pos.uCap[sp] = cap; pos.uCas[sp] = pos.castle; pos.uEp[sp] = pos.ep; pos.uHalf[sp] = pos.half; pos.uLo[sp] = lo; pos.uHi[sp] = hi;
    pos.sp = sp + 1;
    // Hash: alte Rechte/EP raus
    lo ^= ZC_LO[pos.castle]; hi ^= ZC_HI[pos.castle];
    if (pos.ep >= 0) { lo ^= ZE_LO[pos.ep & 7]; hi ^= ZE_HI[pos.ep & 7]; }
    lo ^= Z_LO[p * 128 + from]; hi ^= Z_HI[p * 128 + from];
    if (cap) { lo ^= Z_LO[cap * 128 + to]; hi ^= Z_HI[cap * 128 + to]; }
    b[from] = 0;
    var placed = promo ? (promo | (side << 3)) : p;
    b[to] = placed;
    lo ^= Z_LO[placed * 128 + to]; hi ^= Z_HI[placed * 128 + to];
    if (fl & 2) {   // En passant: geschlagener Bauer steht hinter dem Zielfeld
      var cs = side === 0 ? to + 16 : to - 16, cp = b[cs];
      pos.uCap[sp] = cp; b[cs] = 0; lo ^= Z_LO[cp * 128 + cs]; hi ^= Z_HI[cp * 128 + cs];
    }
    if (fl & 4) {   // Rochade: Turm mitziehen
      var rf, rt;
      if (to > from) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
      var rook = b[rf]; b[rf] = 0; b[rt] = rook;
      lo ^= Z_LO[rook * 128 + rf] ^ Z_LO[rook * 128 + rt]; hi ^= Z_HI[rook * 128 + rf] ^ Z_HI[rook * 128 + rt];
    }
    if ((p & 7) === K) pos.ksq[side] = to;
    pos.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
    pos.ep = (fl & 8) ? (side === 0 ? to + 16 : to - 16) : -1;
    lo ^= ZC_LO[pos.castle]; hi ^= ZC_HI[pos.castle];
    if (pos.ep >= 0) { lo ^= ZE_LO[pos.ep & 7]; hi ^= ZE_HI[pos.ep & 7]; }
    lo ^= ZS_LO; hi ^= ZS_HI;
    pos.half = ((p & 7) === P || cap || (fl & 2)) ? 0 : pos.half + 1;
    pos.side = side ^ 1; if (side === 1) pos.full++;
    pos.hlo = lo; pos.hhi = hi;
    pos.keys[pos.nk++] = (hi >>> 0) * 4294967296 + (lo >>> 0);
  }
  function unmake(pos, m) {
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >> 17, b = pos.b;
    var sp = --pos.sp; pos.nk--;
    var side = pos.side ^ 1; if (side === 1) pos.full--;
    pos.side = side;
    var placed = b[to], p = promo ? (P | (side << 3)) : placed;
    b[from] = p; b[to] = 0;
    if (fl & 2) { b[side === 0 ? to + 16 : to - 16] = pos.uCap[sp]; }
    else b[to] = pos.uCap[sp];
    if (fl & 4) { var rf, rt; if (to > from) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; } b[rf] = b[rt]; b[rt] = 0; }
    if ((p & 7) === K) pos.ksq[side] = from;
    pos.castle = pos.uCas[sp]; pos.ep = pos.uEp[sp]; pos.half = pos.uHalf[sp]; pos.hlo = pos.uLo[sp]; pos.hhi = pos.uHi[sp];
  }
  function makeNull(pos) {
    var sp = pos.sp; pos.uEp[sp] = pos.ep; pos.uHalf[sp] = pos.half; pos.uLo[sp] = pos.hlo; pos.uHi[sp] = pos.hhi; pos.sp = sp + 1;
    if (pos.ep >= 0) { pos.hlo ^= ZE_LO[pos.ep & 7]; pos.hhi ^= ZE_HI[pos.ep & 7]; }
    pos.ep = -1; pos.hlo ^= ZS_LO; pos.hhi ^= ZS_HI; pos.side ^= 1; pos.half++;
    pos.keys[pos.nk++] = keyOf(pos);
  }
  function unmakeNull(pos) { var sp = --pos.sp; pos.nk--; pos.side ^= 1; pos.ep = pos.uEp[sp]; pos.half = pos.uHalf[sp]; pos.hlo = pos.uLo[sp]; pos.hhi = pos.uHi[sp]; }

  function legalMoves(pos) {
    var list = new Int32Array(256), n = gen(pos, list, false), out = [];
    for (var i = 0; i < n; i++) { make(pos, list[i]); if (!attacked(pos, pos.ksq[(pos.side ^ 1)], pos.side)) out.push(list[i]); unmake(pos, list[i]); }
    return out;
  }
  function perft(pos, depth) {
    if (depth === 0) return 1;
    var list = new Int32Array(256), n = gen(pos, list, false), total = 0;
    for (var i = 0; i < n; i++) {
      make(pos, list[i]);
      if (!attacked(pos, pos.ksq[pos.side ^ 1], pos.side)) total += perft(pos, depth - 1);
      unmake(pos, list[i]);
    }
    return total;
  }

  // ── Bewertung ────────────────────────────────────────────────────────────
  // mode: 'full' (Standard) | 'material' (nur Material, für die schwächsten Bots)
  var EVAL_MODE = 'full';
  function evaluate(pos) {
    var b = pos.b, score = 0, sq, p, t;
    if (EVAL_MODE === 'material') {
      for (sq = 0; sq < 128; sq++) { if (sq & 0x88) continue; p = b[sq]; if (p) { score += (p >> 3) ? -VAL[p & 7] : VAL[p & 7]; } }
      return pos.side ? -score : score;
    }
    var pawnsFile = [new Int8Array(10), new Int8Array(10)], minFile = [[], []];
    var wMat = 0, bMat = 0, wBish = 0, bBish = 0;
    var bpMinR = new Int8Array(10).fill(9), wpMaxR = new Int8Array(10).fill(-1);      // für Freibauern
    var wk = pos.ksq[0], bk = pos.ksq[1];
    var rooks = [];
    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      p = b[sq]; if (!p) continue;
      t = p & 7;
      if (p >> 3) {
        score -= VAL[t] + PSQ[p][sq];
        if (t === P) { pawnsFile[1][(sq & 7) + 1]++; var rr = sq >> 4; if (rr > bpMinR[(sq & 7) + 1] || bpMinR[(sq & 7) + 1] === 9) { /* tiefster schwarzer Bauer = größtes r */ } }
        else if (t !== K) { bMat += VAL[t]; if (t === B) bBish++; if (t === R) rooks.push(sq); }
      } else {
        score += VAL[t] + PSQ[p][sq];
        if (t === P) pawnsFile[0][(sq & 7) + 1]++;
        else if (t !== K) { wMat += VAL[t]; if (t === B) wBish++; if (t === R) rooks.push(sq); }
      }
    }
    // Läuferpaar
    if (wBish >= 2) score += 30; if (bBish >= 2) score -= 30;
    // Bauernstruktur + Freibauern + Türme
    var f, w, bl;
    for (f = 1; f <= 8; f++) {
      w = pawnsFile[0][f]; bl = pawnsFile[1][f];
      if (w > 1) score -= 10 * (w - 1);
      if (bl > 1) score += 10 * (bl - 1);
      if (w && !pawnsFile[0][f - 1] && !pawnsFile[0][f + 1]) score -= 12 * w;
      if (bl && !pawnsFile[1][f - 1] && !pawnsFile[1][f + 1]) score += 12 * bl;
    }
    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      p = b[sq]; if ((p & 7) !== P) continue;
      var file = sq & 7, rank = sq >> 4, pass = true, q2;
      if (!(p >> 3)) {   // weiß: Gegner-Bauern vor mir auf Nachbarlinien?
        for (q2 = rank - 1; q2 >= 0 && pass; q2--) for (var df = -1; df <= 1; df++) { var ff = file + df; if (ff >= 0 && ff < 8 && b[q2 * 16 + ff] === (P | 8)) { pass = false; break; } }
        if (pass) score += PASSED[7 - rank];
      } else {
        for (q2 = rank + 1; q2 < 8 && pass; q2++) for (df = -1; df <= 1; df++) { ff = file + df; if (ff >= 0 && ff < 8 && b[q2 * 16 + ff] === P) { pass = false; break; } }
        if (pass) score -= PASSED[rank];
      }
    }
    for (var i = 0; i < rooks.length; i++) {
      sq = rooks[i]; var side = b[sq] >> 3, fi = (sq & 7) + 1;
      if (!pawnsFile[0][fi] && !pawnsFile[1][fi]) score += side ? -15 : 15;
      else if (!pawnsFile[side][fi]) score += side ? -8 : 8;
    }
    // Königsbewertung: Mittelspiel ↔ Endspiel gleitend
    var nonPawn = wMat + bMat, phase = nonPawn >= 5200 ? 0 : nonPawn <= 1500 ? 1 : (5200 - nonPawn) / 3700;
    if (phase > 0) {
      var kmg = PSQ[K][wk] , keg = PSQ_EG_K[0][wk];
      score += Math.round((keg - kmg) * phase);
      kmg = PSQ[K | 8][bk]; keg = PSQ_EG_K[1][bk];
      score -= Math.round((keg - kmg) * phase);
    }
    score += 8;   // Tempo
    return pos.side ? -score : score;
  }

  // ── Suche ────────────────────────────────────────────────────────────────
  var TT_BITS = 18, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
  var tKey = new Float64Array(TT_SIZE), tScore = new Int32Array(TT_SIZE), tDepth = new Int8Array(TT_SIZE), tFlag = new Int8Array(TT_SIZE), tMove = new Int32Array(TT_SIZE);
  var MAXPLY = 64;
  var moveBuf = []; for (var mb = 0; mb < MAXPLY + 32; mb++) moveBuf.push(new Int32Array(256));
  var scoreBuf = []; for (mb = 0; mb < MAXPLY + 32; mb++) scoreBuf.push(new Int32Array(256));
  var killers = new Int32Array((MAXPLY + 32) * 2), history = new Int32Array(2 * 128 * 128);
  var S = { nodes: 0, maxNodes: 1e9, deadline: 0, abort: false, useQ: true, nullOk: true };

  function ttClear() { tKey.fill(0); }
  function checkAbort() { if ((S.nodes & 2047) === 0 && (S.nodes > S.maxNodes || (S.deadline && Date.now() > S.deadline))) S.abort = true; }
  function isDrawMaterial(pos) {
    var b = pos.b, minors = 0;
    for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } var p = b[sq] & 7; if (p === P || p === R || p === Q) return false; if (p === N || p === B) minors++; }
    return minors <= 1;
  }
  function isRepetition(pos) {
    var n = pos.nk, k = pos.keys[n - 1], lim = Math.max(0, n - 1 - pos.half);
    for (var i = n - 3; i >= lim; i -= 2) if (pos.keys[i] === k) return true;
    return false;
  }
  function orderMoves(pos, list, n, scores, ply, ttMove) {
    var b = pos.b;
    for (var i = 0; i < n; i++) {
      var m = list[i], s;
      if (m === ttMove) s = 10000000;
      else if ((m >> 17) & 3) {   // Schlag / En passant: MVV-LVA
        var victim = (m >> 17) & 2 ? P : b[(m >> 7) & 127] & 7, att = b[m & 127] & 7;
        s = 1000000 + victim * 16 - att + (((m >> 14) & 7) === Q ? 8000 : 0);
      } else if (((m >> 14) & 7) === Q) s = 900000;
      else if (m === killers[ply * 2]) s = 800000;
      else if (m === killers[ply * 2 + 1]) s = 790000;
      else s = history[(pos.side * 128 + (m & 127)) * 128 + ((m >> 7) & 127)];
      scores[i] = s;
    }
  }
  function pick(list, scores, n, i) {
    var best = i;
    for (var j = i + 1; j < n; j++) if (scores[j] > scores[best]) best = j;
    if (best !== i) { var tm = list[i], ts = scores[i]; list[i] = list[best]; scores[i] = scores[best]; list[best] = tm; scores[best] = ts; }
    return list[i];
  }

  function quiesce(pos, alpha, beta, ply) {
    S.nodes++; checkAbort(); if (S.abort) return 0;
    if (ply >= MAXPLY) return evaluate(pos);
    var stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    var list = moveBuf[ply], scores = scoreBuf[ply], n = gen(pos, list, true);
    orderMoves(pos, list, n, scores, ply, 0);
    for (var i = 0; i < n; i++) {
      var m = pick(list, scores, n, i);
      // Delta-Pruning: selbst mit der geschlagenen Figur kein Gewinn möglich
      var cap = (m >> 17) & 2 ? P : pos.b[(m >> 7) & 127] & 7;
      if (stand + VAL[cap] + 200 < alpha && !((m >> 14) & 7)) continue;
      make(pos, m);
      if (attacked(pos, pos.ksq[pos.side ^ 1], pos.side)) { unmake(pos, m); continue; }
      var sc = -quiesce(pos, -beta, -alpha, ply + 1);
      unmake(pos, m);
      if (S.abort) return 0;
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }

  function search(pos, depth, alpha, beta, ply, allowNull) {
    S.nodes++; checkAbort(); if (S.abort) return 0;
    var isRoot = ply === 0;
    if (!isRoot) {
      if (pos.half >= 100 || isRepetition(pos) || isDrawMaterial(pos)) return 0;
      if (ply >= MAXPLY - 1) return evaluate(pos);
      // Mate-Distanz-Pruning
      var mAlpha = -MATE + ply, mBeta = MATE - ply - 1;
      if (alpha < mAlpha) alpha = mAlpha; if (beta > mBeta) beta = mBeta; if (alpha >= beta) return alpha;
    }
    var chk = attacked(pos, pos.ksq[pos.side], pos.side ^ 1);
    if (chk) depth++;
    if (depth <= 0) return S.useQ ? quiesce(pos, alpha, beta, ply) : evaluate(pos);

    var idx = ((pos.hlo ^ (pos.hhi << 7)) >>> 0) & TT_MASK, key = keyOf(pos), ttMove = 0;
    if (tKey[idx] === key) {
      ttMove = tMove[idx];
      if (!isRoot && tDepth[idx] >= depth) {
        var ts = tScore[idx]; if (ts > MATE - 1000) ts -= ply; else if (ts < -MATE + 1000) ts += ply;
        var fl = tFlag[idx];
        if (fl === 0 || (fl === 1 && ts >= beta) || (fl === 2 && ts <= alpha)) return ts;
      }
    }
    // Null-Move
    if (S.nullOk && allowNull && !chk && depth >= 3 && !isRoot && hasPieces(pos)) {
      makeNull(pos);
      var ns = -search(pos, depth - 3, -beta, -beta + 1, ply + 1, false);
      unmakeNull(pos);
      if (S.abort) return 0;
      if (ns >= beta) return ns >= MATE - 1000 ? beta : ns;
    }
    var list = moveBuf[ply], scores = scoreBuf[ply], n = gen(pos, list, false);
    orderMoves(pos, list, n, scores, ply, ttMove);
    var best = -INF, bestMove = 0, legal = 0, origAlpha = alpha, side = pos.side;
    for (var i = 0; i < n; i++) {
      var m = pick(list, scores, n, i);
      make(pos, m);
      if (attacked(pos, pos.ksq[side], side ^ 1)) { unmake(pos, m); continue; }
      legal++;
      var quiet = !((m >> 17) & 3) && !((m >> 14) & 7), sc;
      if (legal === 1) sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      else {
        var red = (quiet && depth >= 3 && legal > 4 && !chk) ? 1 : 0;
        sc = -search(pos, depth - 1 - red, -alpha - 1, -alpha, ply + 1, true);
        if (sc > alpha && (red || sc < beta)) sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      }
      unmake(pos, m);
      if (S.abort) return 0;
      if (sc > best) { best = sc; bestMove = m; if (sc > alpha) { alpha = sc; if (alpha >= beta) { if (quiet) { if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; } history[(side * 128 + (m & 127)) * 128 + ((m >> 7) & 127)] += depth * depth; } break; } } }
    }
    if (!legal) return chk ? -MATE + ply : 0;
    var flag = best >= beta ? 1 : best > origAlpha ? 0 : 2;
    var sv = best; if (sv > MATE - 1000) sv += ply; else if (sv < -MATE + 1000) sv -= ply;
    if (tKey[idx] !== key || tDepth[idx] <= depth) { tKey[idx] = key; tScore[idx] = sv; tDepth[idx] = depth; tFlag[idx] = flag; tMove[idx] = bestMove; }
    return best;
  }
  function hasPieces(pos) {
    var b = pos.b, us = pos.side;
    for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } var p = b[sq]; if (p && (p >> 3) === us) { var t = p & 7; if (t !== P && t !== K) return true; } }
    return false;
  }

  function resetSearch() { killers.fill(0); history.fill(0); }
  function setLimits(o) { S.nodes = 0; S.abort = false; S.maxNodes = o.maxNodes || 1e9; S.deadline = o.timeMs ? Date.now() + o.timeMs : 0; S.useQ = o.useQ !== false; S.nullOk = o.nullOk !== false; EVAL_MODE = o.evalMode || 'full'; }

  // Normale Suche (Iterative Deepening) → bester Zug
  function searchBest(pos, o) {
    setLimits(o); resetSearch(); ttClear();
    var maxDepth = o.depth || 4, best = 0, bestScore = 0, doneDepth = 0;
    var legal = legalMoves(pos);
    if (!legal.length) return null;
    if (legal.length === 1) return { move: legal[0], score: 0, depth: 0, nodes: 0 };
    for (var d = 1; d <= maxDepth; d++) {
      var sc = search(pos, d, -INF, INF, 0, false);
      if (S.abort) break;
      var idx = ((pos.hlo ^ (pos.hhi << 7)) >>> 0) & TT_MASK;
      if (tKey[idx] === keyOf(pos) && tMove[idx]) { best = tMove[idx]; bestScore = sc; doneDepth = d; }
      if (Math.abs(sc) > MATE - 100) break;
    }
    if (!best) best = legal[0];
    return { move: best, score: bestScore, depth: doneDepth, nodes: S.nodes };
  }
  // Alle Wurzelzüge einzeln bewerten (für Rauschen/Variation)
  function rootScores(pos, o, depth) {
    setLimits(o); resetSearch(); ttClear();
    var legal = legalMoves(pos), out = [];
    for (var i = 0; i < legal.length; i++) {
      make(pos, legal[i]);
      var sc = depth <= 1 ? -(S.useQ ? quiesce(pos, -INF, INF, 1) : evaluate(pos)) : -search(pos, depth - 1, -INF, INF, 1, true);
      unmake(pos, legal[i]);
      out.push({ move: legal[i], score: S.abort ? 0 : sc });
      if (S.abort) { for (var j = i + 1; j < legal.length; j++) out.push({ move: legal[j], score: 0 }); break; }
    }
    return out;
  }

  // ── Bot-Wahl ─────────────────────────────────────────────────────────────
  // cfg: { kind:'random'|'weak'|'strong', depth, maxNodes, timeMs, noise, pRandom, useQ, evalMode, varyMoves, varyCp }
  function toResult(pos, m, extra) {
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7;
    var res = { from: [from >> 4, from & 7], to: [to >> 4, to & 7], promo: promo ? PCH[promo] : null };
    if (extra) for (var k in extra) res[k] = extra[k];
    return res;
  }
  function chooseMove(pos, cfg, rng) {
    rng = rng || Math.random;
    var legal = legalMoves(pos);
    if (!legal.length) return null;
    if (cfg.kind === 'random') return toResult(pos, legal[Math.floor(rng() * legal.length)], { depth: 0, nodes: 0 });
    if (cfg.pRandom && rng() < cfg.pRandom) return toResult(pos, legal[Math.floor(rng() * legal.length)], { depth: 0, nodes: 0, random: true });
    var o = { depth: cfg.depth, maxNodes: cfg.maxNodes, timeMs: cfg.timeMs, useQ: cfg.useQ, nullOk: cfg.nullOk, evalMode: cfg.evalMode };
    var inOpening = cfg.varyMoves && pos.full <= cfg.varyMoves;
    if (cfg.kind === 'weak' || inOpening) {
      var sc = rootScores(pos, o, inOpening && cfg.kind !== 'weak' ? Math.min(cfg.depth, 3) : cfg.depth);
      var noise = cfg.noise || 0, bestS = -Infinity, pool = [];
      for (var i = 0; i < sc.length; i++) { sc[i].n = sc[i].score + (noise ? gauss(rng) * noise : 0); if (sc[i].n > bestS) bestS = sc[i].n; }
      if (inOpening && cfg.kind !== 'weak') { var cp = cfg.varyCp || 25; for (i = 0; i < sc.length; i++) if (sc[i].n >= bestS - cp) pool.push(sc[i]); }
      else for (i = 0; i < sc.length; i++) if (sc[i].n === bestS) pool.push(sc[i]);
      var pickd = pool[Math.floor(rng() * pool.length)];
      return toResult(pos, pickd.move, { depth: cfg.depth, nodes: S.nodes, score: pickd.score });
    }
    var r = searchBest(pos, o);
    return r ? toResult(pos, r.move, { depth: r.depth, nodes: r.nodes, score: r.score }) : null;
  }

  // ── Hilfen für Tests / Anwendung ─────────────────────────────────────────
  function applyResult(pos, res) {   // Zug ausführen (für Selbstspiel)
    var from = res.from[0] * 16 + res.from[1], to = res.to[0] * 16 + res.to[1], list = legalMoves(pos);
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if ((m & 127) === from && ((m >> 7) & 127) === to && (((m >> 14) & 7) ? PCH[(m >> 14) & 7] : null) === (res.promo || null)) { make(pos, m); return true; }
    }
    return false;
  }
  function status(pos) {   // 'playing' | 'checkmate' | 'stalemate' | 'draw'
    if (pos.half >= 100) return 'draw';
    if (isDrawMaterial(pos)) return 'draw';
    var n = pos.nk, k = pos.keys[n - 1], cnt = 0;
    for (var i = n - 1; i >= 0; i -= 1) if (pos.keys[i] === k) cnt++;
    if (cnt >= 3) return 'draw';
    return legalMoves(pos).length ? 'playing' : (inCheck(pos) ? 'checkmate' : 'stalemate');
  }

  function materialBalance(pos) {   // Weiß minus Schwarz
    var s = 0;
    for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } var p = pos.b[sq]; if (p) s += (p >> 3) ? -VAL[p & 7] : VAL[p & 7]; }
    return s;
  }

  return {
    materialBalance: materialBalance, fromGame: fromGame, fromFen: fromFen, legalMoves: legalMoves, perft: perft, chooseMove: chooseMove, applyResult: applyResult, status: status,
    evaluate: evaluate, inCheck: inCheck, mulberry: mulberry, searchBest: searchBest, rootScores: rootScores, make: make, unmake: unmake,
    START_FEN: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  };
});
