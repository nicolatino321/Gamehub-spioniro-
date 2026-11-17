/**
 * logic.js – Minesweeper: reine Spielregeln (Browser + Node-Tests, keine DOM-Zugriffe).
 * Regeln identisch zu private.mines_apply (supabase/schema/78_minesweeper.sql) – Parität: npm run test:minesweeper-sql.
 *
 *   MinesLogic.DIFFS                    feste Schwierigkeiten (Anfänger, Mittel, Experte)
 *   MinesLogic.custom(w, h, m)          eigene Größe auf gültige Grenzen bringen
 *   MinesLogic.generate(w, h, m, safe, rand) → Uint8Array (1 = Mine); safe + Nachbarn bleiben frei (wenn Platz)
 *   MinesLogic.counts(w, h, mines)      → Int8Array Nachbarminen je Feld
 *   MinesLogic.apply(w, h, mines, rev, action, cell, flags) → { rev, cells: [[i, n]…], hit, revealed, changed }
 *   new MinesLogic.LocalRun({ w, h, m, seed })   lokales (nicht gewertetes) Spiel mit derselben Schnittstelle wie der Server
 *   MinesLogic.formatMs(ms)             „12,34“ · „1:02,34“
 *
 * Felder sind 0-basiert Zeile für Zeile nummeriert: i = y * w + x.
 */
(function (root) {
  'use strict';

  var DIFFS = {
    beginner:     { id: 'beginner',     label: 'Anfänger', w: 9,  h: 9,  m: 10, limit: 240 },
    intermediate: { id: 'intermediate', label: 'Mittel',   w: 16, h: 16, m: 40, limit: 600 },
    expert:       { id: 'expert',       label: 'Experte',  w: 30, h: 16, m: 99, limit: 1200 },
  };
  var ORDER = ['beginner', 'intermediate', 'expert'];
  var LIMITS = { wMin: 5, wMax: 50, hMin: 5, hMax: 50, cellsMax: 2000 };

  function clampInt(v, lo, hi, dflt) {
    v = Math.round(Number(v));
    if (!isFinite(v)) v = dflt;
    return Math.max(lo, Math.min(hi, v));
  }
  // Eigene Größe: Breite/Höhe 5–50, höchstens 2.000 Felder, Minen 1 … Felder − 1 (das erste Feld bleibt immer frei)
  function custom(w, h, m) {
    w = clampInt(w, LIMITS.wMin, LIMITS.wMax, 16);
    h = clampInt(h, LIMITS.hMin, LIMITS.hMax, 16);
    while (w * h > LIMITS.cellsMax) { if (w >= h) w--; else h--; }
    var n = w * h;
    m = clampInt(m, 1, n - 1, Math.round(n * 0.16));
    return { id: 'custom', label: 'Eigene', w: w, h: h, m: m, limit: 0 };
  }

  function nbrs(w, h, i) {
    var x = i % w, y = (i - x) / w, out = [];
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      var nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) out.push(ny * w + nx);
    }
    return out;
  }

  // Deterministischer Zufall (mulberry32) – für lokale Spiele und Tests
  function rng(seed) {
    var a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randomSeed() {
    try { var b = new Uint32Array(1); (root.crypto || require('crypto').webcrypto).getRandomValues(b); return b[0]; }
    catch (_) { return Math.floor(Math.random() * 4294967296); }
  }

  function generate(w, h, m, safe, rand) {
    var n = w * h;
    if (!(m >= 1 && m < n)) throw new Error('Ungültige Minenzahl');
    rand = rand || Math.random;
    var ex = {};
    if (safe != null) {
      var around = [safe].concat(nbrs(w, h, safe));
      if (n - around.length < m) around = [safe];
      around.forEach(function (i) { ex[i] = 1; });
    }
    var cand = [];
    for (var i = 0; i < n; i++) if (!ex[i]) cand.push(i);
    var mines = new Uint8Array(n);
    // Teilweises Fisher-Yates: die ersten m Kandidaten werden Minen
    for (var k = 0; k < m; k++) {
      var j = k + Math.floor(rand() * (cand.length - k));
      var t = cand[k]; cand[k] = cand[j]; cand[j] = t;
      mines[cand[k]] = 1;
    }
    return mines;
  }

  function counts(w, h, mines) {
    var n = w * h, c = new Int8Array(n);
    for (var i = 0; i < n; i++) if (mines[i]) nbrs(w, h, i).forEach(function (q) { c[q]++; });
    return c;
  }

  function toFlagSet(flags, rev, n) {
    var set = new Uint8Array(n);
    (flags || []).forEach(function (f) { f = Number(f); if (f >= 0 && f < n && !rev[f]) set[f] = 1; });
    return set;
  }

  // Ein Zug – siehe Kopfkommentar. rev wird nicht verändert (Kopie in der Antwort).
  function apply(w, h, mines, rev, action, cell, flags, cnt) {
    var n = w * h;
    if (!(cell >= 0 && cell < n) || cell !== Math.floor(cell)) throw new Error('Ungültiges Feld');
    cnt = cnt || counts(w, h, mines);
    var r = new Uint8Array(rev), flag = toFlagSet(flags, r, n), targets = [];
    if (action === 'reveal') {
      if (!r[cell] && !flag[cell]) targets = [cell];
    } else if (action === 'chord') {
      if (r[cell] && cnt[cell] > 0) {
        var c = 0;
        nbrs(w, h, cell).forEach(function (q) { if (!r[q]) { if (flag[q]) c++; else targets.push(q); } });
        if (c !== cnt[cell]) targets = [];
      }
    } else throw new Error('Unbekannte Aktion');

    var hit = null, cells = [];
    targets.forEach(function (p) { if (mines[p] && (hit === null || p < hit)) hit = p; });
    if (hit === null) {
      targets.forEach(function (p) {
        var stack = [p];
        while (stack.length) {
          var q = stack.pop();
          if (r[q]) continue;
          r[q] = 1;
          cells.push([q, cnt[q]]);
          if (cnt[q] === 0) nbrs(w, h, q).forEach(function (i) { if (!r[i] && !flag[i] && !mines[i]) stack.push(i); });
        }
      });
    }
    var total = 0;
    for (var i = 0; i < n; i++) total += r[i];
    return { rev: r, cells: cells, hit: hit, revealed: total, changed: hit !== null || cells.length > 0 };
  }

  function mineList(mines) { var out = []; for (var i = 0; i < mines.length; i++) if (mines[i]) out.push(i); return out; }

  // Lokales Spiel (Gast, offline, eigene Größe) – Antworten im selben Format wie public.mines_act
  function LocalRun(o) {
    this.w = o.w; this.h = o.h; this.m = o.m; this.n = o.w * o.h;
    this.rand = rng(o.seed != null ? o.seed : randomSeed());
    this.mines = null; this.cnt = null;
    this.rev = new Uint8Array(this.n);
    this.revealed = 0; this.status = 'ready'; this.hit = null;
    this.safe_total = this.n - this.m;
    if (o.mines) { this.mines = Uint8Array.from(o.mines); this.cnt = counts(this.w, this.h, this.mines); this.status = 'playing'; }
  }
  LocalRun.prototype.act = function (action, cell, flags) {
    if (this.status === 'ready') {
      if (action !== 'reveal') return this.reply([]);
      this.mines = generate(this.w, this.h, this.m, cell, this.rand);
      this.cnt = counts(this.w, this.h, this.mines);
      this.status = 'playing';
    }
    if (this.status !== 'playing') return this.reply([]);
    var res = apply(this.w, this.h, this.mines, this.rev, action, cell, flags, this.cnt);
    this.rev = res.rev; this.revealed = res.revealed;
    if (res.hit !== null) { this.status = 'lost'; this.hit = res.hit; }
    else if (res.revealed >= this.safe_total) this.status = 'won';
    return this.reply(res.cells);
  };
  LocalRun.prototype.reply = function (cells) {
    var over = this.status !== 'ready' && this.status !== 'playing';
    return { status: this.status, cells: cells, hit: this.hit, revealed: this.revealed, safe_total: this.safe_total,
             mines: over ? mineList(this.mines) : null };
  };

  function pad(n, l) { n = String(n); while (n.length < l) n = '0' + n; return n; }
  // 12,34 · 1:02,34 · 1:02:03 (ab einer Stunde ohne Hundertstel)
  function formatMs(ms) {
    ms = Math.max(0, Math.floor(Number(ms) || 0));
    var cs = Math.floor(ms / 10) % 100, s = Math.floor(ms / 1000), m = Math.floor(s / 60), hh = Math.floor(m / 60);
    if (hh > 0) return hh + ':' + pad(m % 60, 2) + ':' + pad(s % 60, 2);
    if (m > 0) return m + ':' + pad(s % 60, 2) + ',' + pad(cs, 2);
    return s + ',' + pad(cs, 2);
  }

  var api = {
    DIFFS: DIFFS, ORDER: ORDER, LIMITS: LIMITS, custom: custom, nbrs: nbrs, rng: rng, randomSeed: randomSeed,
    generate: generate, counts: counts, apply: apply, mineList: mineList, LocalRun: LocalRun, formatMs: formatMs,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MinesLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
