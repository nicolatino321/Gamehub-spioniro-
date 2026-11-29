/**
 * match.js – Minesweeper: Regeln der privaten Mehrspieler-Räume (Browser + Node-Tests, keine DOM-Zugriffe).
 * Host und Clients rechnen mit denselben Funktionen: Der Host ist verbindlich, die Clients zeigen sofort ihr Ergebnis.
 *
 *   MinesMatch.GOALS · MinesMatch.LIMITS (Zeitlimits in Sekunden, höchstens 5 Minuten) · MinesMatch.DIFF_IDS
 *   MinesMatch.makeCard(seed, diffId, n)        → Karte n (0, 1, 2 …) aus Match-Seed + Schwierigkeit + Kartennummer;
 *                                                  für alle gleich: gleiche Minen, gleicher aufgedeckter Startbereich;
 *                                                  ohne Raten lösbar (MinesLogic.generateNoGuess)
 *   new MinesMatch.Run({ seed, diff, goal })     → Spielstand EINES Spielers
 *       run.move({ card, a: 'reveal'|'flag'|'chord', c: Feld, fl: [Flaggen] })  → { ok, ev, … }
 *       run.finalScore() · run.progress() · run.card · run.pts · run.total · run.status
 *   MinesMatch.results(players, goal, opts)      → gemeinsames Endergebnis (Rangliste, Sieger, Unentschieden)
 *
 * Kartenrennen ('race'): eine Karte. Wer zuerst alle sicheren Felder öffnet, gewinnt. Mine = ausgeschieden.
 *   Flaggen sind nur Merkhilfen des Spielers (lokal), nur beim Chording werden sie mitgeschickt.
 * Minen auf Zeit ('time'): fortlaufende Kartenfolge. „Markieren“ bestätigt sofort: Mine = +1 Punkt (nur einmal je Mine),
 *   sicheres Feld = Fehler. Aufdecken einer Mine = Fehler. Fehler: Punkte der Karte verfallen, nächste Karte. Alle Minen
 *   einer Karte bestätigt = gelöst: Punkte wandern in den Gesamtstand, nächste Karte. Zeitablauf: Punkte der laufenden
 *   Karte zählen noch (ein Fehler hätte sie schon verworfen).
 */
(function (root) {
  'use strict';
  var L = root.MinesLogic || (typeof require === 'function' ? require('./logic.js') : null);

  var GOALS = {
    race: { id: 'race', label: 'Kartenrennen', win: 'Wer zuerst alle sicheren Felder öffnet, gewinnt – eine Mine scheidet aus.' },
    time: { id: 'time', label: 'Minen auf Zeit', win: 'Wer am Ende die meisten bestätigten Minen hat, gewinnt – Fehler kosten die Punkte der Karte.' },
  };
  var LIMITS = [60, 120, 180, 240, 300];
  var DIFF_IDS = ['beginner', 'intermediate', 'expert'];

  function hash32(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
    return h >>> 0;
  }
  var cache = {};
  function makeCard(seed, diffId, n) {
    var key = seed + '|' + diffId + '|' + n;
    if (cache[key]) return cache[key];
    var d = L.DIFFS[diffId];
    if (!d) throw new Error('Unbekannte Schwierigkeit');
    var total = d.w * d.h, start = Math.floor(d.h / 2) * d.w + Math.floor(d.w / 2);
    var mines = L.generateNoGuess(d.w, d.h, d.m, start, L.rng(hash32(key)));
    var cnt = L.counts(d.w, d.h, mines);
    var first = L.apply(d.w, d.h, mines, new Uint8Array(total), 'reveal', start, [], cnt);
    var card = { n: n, diffId: diffId, w: d.w, h: d.h, m: d.m, total: total, safe_total: total - d.m, start: start, mines: mines, cnt: cnt, open: first.cells };
    var keys = Object.keys(cache); if (keys.length > 40) delete cache[keys[0]];
    cache[key] = card;
    return card;
  }

  function Run(o) {
    this.seed = o.seed; this.diff = o.diff; this.goal = o.goal === 'time' ? 'time' : 'race';
    this.total = 0; this.cards = 0; this.errors = 0; this.status = 'playing'; this.hit = null;
    this.load(0);
  }
  Run.prototype.load = function (n) {
    var c = makeCard(this.seed, this.diff, n);
    this.card = n; this.c = c; this.n = c.total;
    this.rev = new Uint8Array(c.total); this.flagged = new Uint8Array(c.total);
    this.pts = 0; this.opened = 0;
    for (var i = 0; i < c.open.length; i++) this.rev[c.open[i][0]] = 1;
    this.opened = c.open.length;
  };
  Run.prototype.flagList = function () { var out = []; for (var i = 0; i < this.n; i++) if (this.flagged[i]) out.push(i); return out; };
  Run.prototype.fail = function (kind, cell) {
    var lost = this.pts;
    this.errors++;
    var from = this.card;
    this.load(this.card + 1);
    return { ok: true, ev: 'error', kind: kind, cell: cell, lost: lost, next: true, from: from };
  };
  Run.prototype.solved = function () {
    var gained = this.pts, from = this.card;
    this.total += gained; this.cards++;
    this.load(this.card + 1);
    return { ok: true, ev: 'solved', gained: gained, next: true, from: from };
  };
  Run.prototype.move = function (mv) {
    if (this.status !== 'playing') return { ok: false, ev: 'over' };
    if (!mv || mv.card !== this.card) return { ok: false, ev: 'stale' };
    var c = mv.c, a = mv.a, c0 = this.c;
    if (!(c >= 0 && c < this.n) || c !== Math.floor(c)) return { ok: false, ev: 'bad' };
    if (a === 'flag') {
      if (this.goal !== 'time') return { ok: true, ev: 'noop' };
      if (this.rev[c] || this.flagged[c]) return { ok: true, ev: 'noop' };          // dieselbe Mine zählt nur einmal
      if (c0.mines[c]) {
        this.flagged[c] = 1; this.pts++;
        if (this.pts >= c0.m) return this.solved();
        return { ok: true, ev: 'confirm', cell: c, pts: this.pts };
      }
      return this.fail('flag', c);
    }
    if (a !== 'reveal' && a !== 'chord') return { ok: false, ev: 'bad' };
    var flags;
    if (this.goal === 'time') flags = this.flagList();
    else flags = (mv.fl || []).filter(function (f) { return f >= 0 && f < this.n && f === Math.floor(f); }, this).slice(0, this.n);
    if (a === 'reveal' && this.flagged[c]) return { ok: true, ev: 'noop' };
    var res = L.apply(c0.w, c0.h, c0.mines, this.rev, a, c, flags, c0.cnt);
    if (res.hit !== null) {
      if (this.goal === 'time') return this.fail('mine', res.hit);
      this.status = 'dead'; this.hit = res.hit;
      return { ok: true, ev: 'dead', cell: res.hit };
    }
    if (!res.changed) return { ok: true, ev: 'noop' };
    this.rev = res.rev; this.opened = res.revealed;
    if (this.goal === 'race' && this.opened >= c0.safe_total) { this.status = 'won'; return { ok: true, ev: 'won', cells: res.cells, cell: c }; }
    return { ok: true, ev: 'open', cells: res.cells, cell: c };
  };
  Run.prototype.finalScore = function () { return this.total + (this.status === 'playing' ? this.pts : 0); };
  Run.prototype.progress = function () { return this.c.safe_total ? Math.min(100, Math.floor(this.opened / this.c.safe_total * 100)) : 0; };

  /**
   * Endergebnis. players: [{ id, name, av, run, absent }]; opts: { winnerId (Kartenrennen: wer zuerst gelöst hat), reason }.
   * Rückgabe: { goal, winnerIds, tie, rows: [{ id, name, av, rank, score, cards, errors, status, prog }], reason }
   */
  function results(players, goal, opts) {
    opts = opts || {};
    var rows = players.map(function (p) {
      var r = p.run;
      return {
        id: p.id, name: p.name, av: p.av || '', absent: !!p.absent,
        status: p.absent ? 'absent' : r ? (goal === 'race' ? r.status : 'done') : 'absent',
        score: r ? (goal === 'time' ? r.finalScore() : (r.status === 'won' ? 1 : 0)) : 0,
        cards: r ? r.cards : 0, errors: r ? r.errors : 0, prog: r && goal === 'race' ? (r.status === 'won' ? 100 : r.progress()) : 0,
        card: r ? r.card : 0, pts: r ? r.pts : 0, total: r ? r.total : 0,
      };
    });
    var winnerIds = [], tie = false;
    if (goal === 'race') {
      if (opts.winnerId) winnerIds = [opts.winnerId];
      rows.sort(function (a, b) {
        var w = (b.id === opts.winnerId) - (a.id === opts.winnerId); if (w) return w;
        var d = (a.status === 'dead') - (b.status === 'dead'); if (d) return d;       // Ausgeschiedene nach hinten
        return b.prog - a.prog;
      });
      var rank = 0;
      rows.forEach(function (r, i) {
        if (i === 0) rank = 1;
        else {
          var p = rows[i - 1];
          var same = r.id !== opts.winnerId && p.id !== opts.winnerId && r.status === p.status && r.prog === p.prog;
          if (!same) rank = i + 1;
        }
        r.rank = rank;
      });
    } else {
      rows.sort(function (a, b) { return b.score - a.score; });
      rows.forEach(function (r, i) { r.rank = i === 0 ? 1 : (r.score === rows[i - 1].score ? rows[i - 1].rank : i + 1); });
      var top = rows.length ? rows[0].score : 0;
      var best = rows.filter(function (r) { return r.score === top; });
      if (best.length === 1) winnerIds = [best[0].id]; else if (best.length > 1) tie = true;
    }
    return { goal: goal, winnerIds: winnerIds, tie: tie, rows: rows, reason: opts.reason || '' };
  }

  var api = { GOALS: GOALS, LIMITS: LIMITS, DIFF_IDS: DIFF_IDS, makeCard: makeCard, Run: Run, results: results, hash32: hash32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MinesMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
