/**
 * engine.js – Texas Hold'em (No Limit) als reine Logik: kein DOM, kein Netz, in Node testbar.
 *
 *   const G = PokerHoldem.create(cfg, [{ id, name, av, bot }])     neues Spiel (Startchips je Platz)
 *   PokerHoldem.startHand(G, rng)                                   nächste Hand: Button, Blinds, Karten
 *   PokerHoldem.legal(G, id)  → { fold, check, call, toCall, minTo, maxTo, raise }
 *   PokerHoldem.act(G, id, { type: 'fold'|'check'|'call'|'raise'|'allin', to }) → true/false
 *   PokerHoldem.publicView(G, forId)                                was ein Spieler sehen darf (ohne Deck/fremde Karten)
 *
 * Ablauf: preflop → flop → turn → river → showdown → done. Sind höchstens noch ein Spieler handlungsfähig
 * (Rest all-in), werden die restlichen Karten aufgedeckt. Geben alle bis auf einen auf, gewinnt er ohne Showdown.
 * Side-Pots entstehen aus den Gesamteinsätzen (auch gefoldete zahlen ein, gewinnen aber nicht).
 * Zu kurze All-ins (kleiner als die Mindesterhöhung) öffnen die Setzrunde nicht neu: Wer schon gehandelt hat,
 * darf dann nur noch mitgehen oder aussteigen.
 *
 * cfg: { start, sb, bb, blindUp (Hände bis zur Erhöhung, 0 = nie), hands (0 = bis einer alles hat) }
 */
(function (root) {
  'use strict';

  const SUITS = 'shdc', RANKS = '23456789TJQKA';
  const deck = () => { const d = []; for (const s of SUITS) for (const r of RANKS) d.push(r + s); return d; };
  const rv = r => RANKS.indexOf(r);

  /* ───────── Handbewertung ───────── */
  function evalFive(c) {
    const ranks = c.map(x => rv(x[0])), suits = c.map(x => x[1]);
    const sorted = ranks.slice().sort((a, b) => b - a);
    const cnt = {};
    for (const r of ranks) cnt[r] = (cnt[r] || 0) + 1;
    const groups = Object.keys(cnt).map(r => ({ r: +r, n: cnt[r] })).sort((a, b) => b.n - a.n || b.r - a.r);
    const flush = suits.every(s => s === suits[0]);
    const uniq = Array.from(new Set(sorted));
    let straight = -1;
    if (uniq.length === 5) {
      if (uniq[0] - uniq[4] === 4) straight = uniq[0];
      else if (uniq[0] === 12 && uniq[1] === 3 && uniq[4] === 0) straight = 3;      // A-2-3-4-5
    }
    if (straight >= 0 && flush) return [8, straight];
    if (groups[0].n === 4) return [7, groups[0].r, groups[1].r];
    if (groups[0].n === 3 && groups[1].n === 2) return [6, groups[0].r, groups[1].r];
    if (flush) return [5, ...sorted];
    if (straight >= 0) return [4, straight];
    if (groups[0].n === 3) return [3, groups[0].r, groups[1].r, groups[2].r];
    if (groups[0].n === 2 && groups[1].n === 2) return [2, Math.max(groups[0].r, groups[1].r), Math.min(groups[0].r, groups[1].r), groups[2].r];
    if (groups[0].n === 2) return [1, groups[0].r, ...groups.slice(1).map(g => g.r)];
    return [0, ...sorted];
  }
  function cmp(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }
  /** Beste 5 aus 5–7 Karten → { score, cards } */
  function best(cards) {
    let top = null, topCards = null;
    const n = cards.length;
    for (let a = 0; a < n - 4; a++) for (let b = a + 1; b < n - 3; b++) for (let c = b + 1; c < n - 2; c++) for (let d = c + 1; d < n - 1; d++) for (let e = d + 1; e < n; e++) {
      const five = [cards[a], cards[b], cards[c], cards[d], cards[e]], s = evalFive(five);
      if (!top || cmp(s, top) > 0) { top = s; topCards = five; }
    }
    return { score: top, cards: topCards };
  }
  const RN = ['Zweien', 'Dreien', 'Vieren', 'Fünfen', 'Sechsen', 'Siebenen', 'Achten', 'Neunen', 'Zehnen', 'Buben', 'Damen', 'Könige', 'Asse'];
  const RN1 = ['Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Bube', 'Dame', 'König', 'Ass'];
  /** Deutscher Name einer Bewertung, z. B. „Paar Buben“, „Straße bis König“. */
  function handName(s) {
    if (!s) return '';
    switch (s[0]) {
      case 8: return s[1] === 12 ? 'Royal Flush' : 'Straight Flush bis ' + RN1[s[1]];
      case 7: return 'Vierling ' + RN[s[1]];
      case 6: return 'Full House, ' + RN[s[1]] + ' über ' + RN[s[2]];
      case 5: return 'Flush, ' + RN1[s[1]] + ' hoch';
      case 4: return 'Straße bis ' + RN1[s[1]];
      case 3: return 'Drilling ' + RN[s[1]];
      case 2: return 'Zwei Paare, ' + RN[s[1]] + ' und ' + RN[s[2]];
      case 1: return 'Paar ' + RN[s[1]];
      default: return 'Höchste Karte ' + RN1[s[1]];
    }
  }
  /** Bewertung mit dem, was gerade bekannt ist (2 eigene + 0–5 Tischkarten). */
  function describe(hole, board) {
    const all = (hole || []).concat(board || []);
    if (all.length >= 5) return handName(best(all).score);
    if (hole && hole.length === 2) return hole[0][0] === hole[1][0] ? 'Paar ' + RN[rv(hole[0][0])] : RN1[Math.max(rv(hole[0][0]), rv(hole[1][0]))] + ' hoch';
    return '';
  }

  /* ───────── Spiel ───────── */
  function create(cfg, players) {
    const c = { start: 1000, sb: 5, bb: 10, blindUp: 0, hands: 0, ...cfg };
    return {
      cfg: c, sb: c.sb, bb: c.bb, level: 0,
      seats: players.map(p => ({ id: String(p.id), name: String(p.name || 'Spieler'), av: p.av || '', bot: !!p.bot, lvl: p.lvl || 0, stack: c.start, out: false, away: false })),
      hand: 0, btn: -1, phase: 'idle', board: [], deck: [], hole: {}, p: {}, cur: -1, bet: 0, minRaise: c.bb, pot: 0,
      seq: 0, last: null, results: null, shown: {}, over: false, log: [],
    };
  }
  const seatOf = (G, id) => G.seats.findIndex(s => s.id === id);
  const inHand = (G, s) => !!G.p[s.id];
  const live = (G, s) => inHand(G, s) && !G.p[s.id].fold;                       // noch im Rennen um den Pot
  const canAct = (G, s) => live(G, s) && !G.p[s.id].allin;
  function nextIdx(G, from, pred) {
    const n = G.seats.length;
    for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (pred(G.seats[i], i)) return i; }
    return -1;
  }
  function blindLevel(G) {
    const up = G.cfg.blindUp | 0;
    const lvl = up > 0 ? Math.floor(G.hand / up) : 0;
    if (lvl === G.level && G.hand > 0) return;
    G.level = lvl;
    // Stufen: ×1 · ×1,5 · ×2 · ×3 · ×4 · ×6 … (auf „schöne“ Werte gerundet)
    const mult = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64][Math.min(12, lvl)];
    const nice = v => { const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 1)); return Math.max(1, Math.round(v / p) * p); };
    G.bb = nice(G.cfg.bb * mult); G.sb = Math.max(1, nice(G.cfg.sb * mult));
    if (G.sb >= G.bb) G.sb = Math.max(1, Math.floor(G.bb / 2));
  }
  function post(G, s, amt) {
    const pp = G.p[s.id], a = Math.min(amt, s.stack);
    s.stack -= a; pp.bet += a; pp.total += a; G.pot += a;
    if (s.stack === 0) pp.allin = true;
    return a;
  }
  function log(G, id, text) { G.log.push({ h: G.hand, id, text }); if (G.log.length > 40) G.log.shift(); }

  /** Spiel vorzeitig beenden (z. B. Bot-Match, wenn der Mensch ausgeschieden ist). */
  function finish(G) {
    G.seats.forEach(s => { if (s.stack <= 0 && !s.out) { s.out = true; s.bust = G.hand; } });
    G.over = true; G.phase = 'over'; G.cur = -1; G.seq++;
  }
  function startHand(G, rng) {
    rng = rng || Math.random;
    G.seats.forEach(s => { if (s.stack <= 0 && !s.out) { s.out = true; s.bust = G.hand; } });
    const alive = G.seats.filter(s => !s.out);
    if (alive.length < 2 || (G.cfg.hands > 0 && G.hand >= G.cfg.hands)) { G.over = true; G.phase = 'over'; G.cur = -1; G.seq++; return false; }
    blindLevel(G);
    G.hand++;
    G.phase = 'preflop'; G.board = []; G.hole = {}; G.p = {}; G.results = null; G.shown = {}; G.pot = 0; G.last = null;
    const d = deck();
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = d[i]; d[i] = d[j]; d[j] = t; }
    G.deck = d;
    for (const s of alive) G.p[s.id] = { bet: 0, total: 0, fold: false, allin: false, acted: false, act: '' };
    const ok = (s) => !s.out;
    G.btn = nextIdx(G, G.btn < 0 ? G.seats.length - 1 : G.btn, ok);
    const heads = alive.length === 2;
    const sbI = heads ? G.btn : nextIdx(G, G.btn, ok);
    const bbI = nextIdx(G, sbI, ok);
    G.sbI = sbI; G.bbI = bbI;
    post(G, G.seats[sbI], G.sb); G.p[G.seats[sbI].id].act = 'SB';
    post(G, G.seats[bbI], G.bb); G.p[G.seats[bbI].id].act = 'BB';
    G.bet = G.bb; G.minRaise = G.bb;
    for (let r = 0; r < 2; r++) for (let k = 1; k <= G.seats.length; k++) { const s = G.seats[(G.btn + k) % G.seats.length]; if (G.p[s.id]) (G.hole[s.id] = G.hole[s.id] || []).push(G.deck.pop()); }
    G.cur = nextIdx(G, bbI, s => canAct(G, s));
    G.turnAt = Date.now();
    G.seq++;
    // Blinds können schon alle all-in setzen
    if (G.cur < 0 || roundDone(G)) settle(G);
    return true;
  }

  function legal(G, id) {
    const i = seatOf(G, id), s = G.seats[i];
    if (i < 0 || i !== G.cur || !['preflop', 'flop', 'turn', 'river'].includes(G.phase)) return null;
    const pp = G.p[s.id];
    const toCall = Math.max(0, G.bet - pp.bet);
    const maxTo = pp.bet + s.stack;
    const others = G.seats.some(o => o !== s && canAct(G, o));
    const reopen = !pp.acted;                                     // nach kurzem All-in nur mitgehen/aussteigen
    const minTo = Math.min(maxTo, G.bet + G.minRaise);
    return {
      fold: toCall > 0, check: toCall === 0, call: toCall > 0, toCall: Math.min(toCall, s.stack),
      raise: others && reopen && maxTo > G.bet, minTo, maxTo, bet: G.bet, pot: G.pot,
    };
  }

  function act(G, id, a) {
    const L = legal(G, id);
    if (!L || !a) return false;
    const s = G.seats[G.cur], pp = G.p[s.id];
    let type = a.type;
    if (type === 'allin') { if (L.raise || L.maxTo <= G.bet) type = L.maxTo > G.bet ? 'raise' : 'call'; else type = 'call'; a = { type, to: L.maxTo }; }
    if (type === 'fold') { if (!L.fold) type = 'check'; else { pp.fold = true; pp.act = 'Fold'; log(G, id, 'steigt aus'); } }
    if (type === 'check') { if (!L.check) return false; pp.act = 'Check'; log(G, id, 'checkt'); }
    else if (type === 'call') {
      if (!L.call) { if (!L.check) return false; pp.act = 'Check'; }
      else { const amt = post(G, s, L.toCall); pp.act = pp.allin ? 'All-in' : 'Call'; log(G, id, pp.allin ? 'geht all-in (' + amt + ')' : 'geht mit (' + amt + ')'); }
    } else if (type === 'raise') {
      if (!L.raise) return false;
      let to = Math.floor(Number(a.to) || 0);
      to = Math.max(L.minTo, Math.min(L.maxTo, to));
      if (to <= G.bet) return false;
      const inc = to - G.bet;
      const wasBet = G.bet === 0;
      post(G, s, to - pp.bet);
      if (inc >= G.minRaise) {                                         // volle Erhöhung → alle anderen müssen neu handeln
        G.minRaise = inc;
        for (const o of G.seats) if (o !== s && G.p[o.id] && !G.p[o.id].fold && !G.p[o.id].allin) G.p[o.id].acted = false;
      }
      G.bet = to;
      pp.act = pp.allin ? 'All-in' : wasBet ? 'Bet' : 'Raise';
      log(G, id, pp.allin ? 'geht all-in (' + to + ')' : (wasBet ? 'setzt ' : 'erhöht auf ') + to);
    } else if (type !== 'fold') return false;
    pp.acted = true;
    G.last = { id, act: pp.act, to: pp.bet };
    G.seq++;
    advance(G);
    return true;
  }

  function roundDone(G) {
    const actors = G.seats.filter(s => canAct(G, s));
    return actors.every(s => G.p[s.id].acted && G.p[s.id].bet === G.bet) || (actors.length <= 1 && actors.every(s => G.p[s.id].bet >= G.bet));
  }
  function advance(G) {
    const alive = G.seats.filter(s => live(G, s));
    if (alive.length === 1) { award(G, false); return; }
    if (!roundDone(G)) { G.cur = nextIdx(G, G.cur, s => canAct(G, s) && (!G.p[s.id].acted || G.p[s.id].bet < G.bet)); G.turnAt = Date.now(); return; }
    settle(G);
  }
  /** Setzrunde beenden → nächste Straße oder Showdown. */
  function settle(G) {
    for (const s of G.seats) if (G.p[s.id]) { G.p[s.id].bet = 0; G.p[s.id].acted = false; if (!G.p[s.id].fold && !G.p[s.id].allin) G.p[s.id].act = ''; }
    G.bet = 0; G.minRaise = G.bb;
    const alive = G.seats.filter(s => live(G, s));
    if (alive.length === 1) { award(G, false); return; }
    const deal = n => { G.deck.pop(); for (let k = 0; k < n; k++) G.board.push(G.deck.pop()); };      // Brennkarte + n
    if (G.phase === 'preflop') { G.phase = 'flop'; deal(3); }
    else if (G.phase === 'flop') { G.phase = 'turn'; deal(1); }
    else if (G.phase === 'turn') { G.phase = 'river'; deal(1); }
    else { award(G, true); return; }
    const actors = G.seats.filter(s => canAct(G, s));
    if (actors.length <= 1) { G.cur = -1; G.runout = true; G.seq++; return; }        // Rest wird aufgedeckt (Host ruft runout() mit Pausen)
    G.cur = nextIdx(G, G.btn, s => canAct(G, s));
    G.turnAt = Date.now();
    G.seq++;
  }
  /** Alle all-in: nächste Karte(n) aufdecken (Host ruft das mit kleinen Pausen auf, bis der Showdown erreicht ist). */
  function runout(G) {
    if (!G.runout) return false;
    if (G.phase === 'river') { G.runout = false; award(G, true); return true; }
    settle(G);
    if (G.phase === 'done') G.runout = false;
    return true;
  }

  function award(G, showdown) {
    G.cur = -1; G.runout = false;
    const alive = G.seats.filter(s => live(G, s));
    const res = [];
    if (!showdown || alive.length === 1) {
      const w = alive[0];
      w.stack += G.pot;
      res.push({ id: w.id, win: G.pot, hand: '', pot: 0 });
      log(G, w.id, 'gewinnt ' + G.pot);
    } else {
      const scores = {};
      for (const s of alive) { const b = best(G.hole[s.id].concat(G.board)); scores[s.id] = b; G.shown[s.id] = G.hole[s.id]; }
      const contrib = G.seats.filter(s => G.p[s.id]).map(s => ({ s, t: G.p[s.id].total }));
      const levels = Array.from(new Set(contrib.map(c => c.t).filter(t => t > 0))).sort((a, b) => a - b);
      let prev = 0, carry = 0, potNo = 0;
      const won = {};
      for (const lv of levels) {
        let amt = carry;
        for (const c of contrib) amt += Math.max(0, Math.min(c.t, lv) - prev);
        const elig = alive.filter(s => G.p[s.id].total >= lv);
        prev = lv;
        if (!elig.length) { carry = amt; continue; }
        carry = 0;
        let top = null;
        for (const s of elig) if (!top || cmp(scores[s.id].score, top) > 0) top = scores[s.id].score;
        const winners = elig.filter(s => cmp(scores[s.id].score, top) === 0);
        // Reihenfolge ab links vom Button (bekommt ungerade Restchips)
        winners.sort((a, b) => ((seatOf(G, a.id) - G.btn - 1 + 99 * G.seats.length) % G.seats.length) - ((seatOf(G, b.id) - G.btn - 1 + 99 * G.seats.length) % G.seats.length));
        const share = Math.floor(amt / winners.length);
        let rest = amt - share * winners.length;
        for (const w of winners) { const v = share + (rest-- > 0 ? 1 : 0); w.stack += v; won[w.id] = (won[w.id] || 0) + v; }
        potNo++;
      }
      if (carry) { const w = alive[0]; w.stack += carry; won[w.id] = (won[w.id] || 0) + carry; }
      for (const s of alive) res.push({ id: s.id, win: won[s.id] || 0, hand: handName(scores[s.id].score), best: scores[s.id].cards, score: scores[s.id].score });
      res.sort((a, b) => b.win - a.win);
      for (const r of res) if (r.win) log(G, r.id, 'gewinnt ' + r.win + ' mit ' + r.hand);
      G.pots = potNo;
    }
    G.results = res;
    G.phase = 'done';
    G.seq++;
  }

  /** Spieler weg (Verbindung): sitzt aus, faltet bei seinem Zug automatisch. */
  function timeoutAct(G) {
    const s = G.seats[G.cur]; if (!s) return false;
    const L = legal(G, s.id); if (!L) return false;
    return act(G, s.id, { type: L.check ? 'check' : 'fold' });
  }

  function standings(G) {
    // Chips zuerst; bei Ausgeschiedenen zählt, wer später rausflog
    return G.seats.map(s => ({ id: s.id, name: s.name, av: s.av, bot: s.bot, stack: s.stack, out: s.out || s.stack <= 0, bust: s.bust || 0 }))
      .sort((a, b) => b.stack - a.stack || b.bust - a.bust);
  }

  /** Öffentlicher Stand für einen Spieler: ohne Deck, nur eigene Karten (bzw. aufgedeckte beim Showdown). */
  function publicView(G, forId) {
    const v = {};
    for (const k in G) if (k !== 'deck' && k !== 'hole') v[k] = G[k];
    v.hole = {};
    if (forId && G.hole[forId]) v.hole[forId] = G.hole[forId];
    for (const id in G.shown) v.hole[id] = G.shown[id];
    return JSON.parse(JSON.stringify(v));
  }

  const api = { create, startHand, finish, legal, act, runout, timeoutAct, publicView, standings, best, cmp, handName, describe, evalFive, deck };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PokerHoldem = api;
})(typeof window !== 'undefined' ? window : globalThis);
