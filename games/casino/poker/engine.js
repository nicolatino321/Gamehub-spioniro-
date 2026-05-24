/**
 * engine.js – Texas Hold'em Engine (Pure JS, kein DOM, kein Netz).
 *
 * Verantwortungen
 *   • Karten-Deck, Shuffling, Austeilen.
 *   • Hand-Evaluator (7 → 5 Karten, Standard-Rangs).
 *   • Round-Lifecycle: preflop → flop → turn → river → showdown.
 *   • Pot inkl. Side-Pots (Allin-fähig).
 *   • Action-Reducer: applyAction(state, action) → newState.
 *
 * Nicht hier
 *   • Netzwerk, Persistierung, Rendering. Reine deterministische Logik.
 *
 * State-Form (analog zur Postgres JSONB):
 *   {
 *     phase: 'waiting'|'preflop'|'flop'|'turn'|'river'|'showdown'|'hand_end',
 *     dealerIdx: 0,
 *     players: [{
 *       id, name, seat, stack, sittingOut, autoFolds, lastSeen,
 *       holeCards:[], inHand:true, hasActed:false, putInRound:0,
 *       allIn:false, totalContrib:0
 *     }],
 *     community: [],
 *     pot: 0,
 *     toActIdx: 0,
 *     currentBet: 0,                 // höchste Bet in aktueller Runde
 *     minRaise: 0,
 *     deckSeed: <Zahl>,              // damit alle Clients dasselbe Deck haben
 *     deckIdx: 0,                    // wieviele Karten schon ausgeteilt
 *     hands: {},                     // playerId → 5-Karten-Bewertung am Showdown
 *     lastWinner: null,
 *     lastAction: null,              // {playerId, type, amount}
 *     turnDeadline: 0,               // epoch-sec, ab wann auto-fold
 *     actionQueue: [],
 *   }
 */
(function () {
  'use strict';

  // ── Karten ─────────────────────────────────────────────────────────────
  const SUITS = ['s','h','d','c'];          // spades, hearts, diamonds, clubs
  const RANKS = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'];

  function buildDeck() {
    const d = [];
    for (const s of SUITS) for (const r of RANKS) d.push(r + s);
    return d;
  }

  // Deterministischer Shuffle aus Seed – damit alle Clients dasselbe Deck
  // bekommen, ohne dass die Reihenfolge übers Netz muss.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffleSeeded(deck, seed) {
    const rng = mulberry32(seed);
    const a = deck.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ── Hand-Evaluator ────────────────────────────────────────────────────
  // Liefert für 5–7 Karten einen Score-Array, lexikografisch vergleichbar.
  // Höher = besser. Format: [handRank, ...tiebreakers]
  //   handRank: 8=Straight Flush, 7=Quads, 6=FullHouse, 5=Flush, 4=Straight,
  //             3=Trips, 2=TwoPair, 1=Pair, 0=HighCard
  function rankVal(r) { return '23456789TJQKA'.indexOf(r); }

  function evaluate(cards) {
    // cards = ['Ah','Kd',...]; min 5
    if (cards.length < 5) throw new Error('need >= 5 cards');
    let best = null;
    if (cards.length === 5) {
      best = evalFive(cards);
    } else {
      // 6 oder 7: alle 5er-Kombinationen probieren
      const idxs = [];
      const n = cards.length;
      for (let i = 0; i < n - 4; i++)
      for (let j = i + 1; j < n - 3; j++)
      for (let k = j + 1; k < n - 2; k++)
      for (let l = k + 1; l < n - 1; l++)
      for (let m = l + 1; m < n; m++) {
        const s = evalFive([cards[i], cards[j], cards[k], cards[l], cards[m]]);
        if (!best || compareScore(s, best) > 0) best = s;
      }
    }
    return best;
  }

  function evalFive(c) {
    const ranks = c.map(x => rankVal(x[0]));
    const suits = c.map(x => x[1]);
    const sorted = ranks.slice().sort((a, b) => b - a);

    // Counts
    const counts = {};
    for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
    const countEntries = Object.entries(counts)
      .map(([r, n]) => ({ r: +r, n }))
      .sort((a, b) => b.n - a.n || b.r - a.r);
    const isFlush = suits.every(s => s === suits[0]);

    // Straight: bei A-2-3-4-5 (Wheel) gilt A als 1
    let isStraight = false, straightHigh = -1;
    const uniq = Array.from(new Set(sorted)).sort((a, b) => b - a);
    if (uniq.length === 5) {
      if (uniq[0] - uniq[4] === 4) { isStraight = true; straightHigh = uniq[0]; }
      else if (JSON.stringify(uniq) === JSON.stringify([12,3,2,1,0])) {
        // Wheel: A-5-4-3-2 → high = 5
        isStraight = true; straightHigh = 3;
      }
    }

    if (isStraight && isFlush) return [8, straightHigh];
    if (countEntries[0].n === 4) return [7, countEntries[0].r, countEntries[1].r];
    if (countEntries[0].n === 3 && countEntries[1].n === 2) return [6, countEntries[0].r, countEntries[1].r];
    if (isFlush) return [5, ...sorted];
    if (isStraight) return [4, straightHigh];
    if (countEntries[0].n === 3) return [3, countEntries[0].r, countEntries[1].r, countEntries[2].r];
    if (countEntries[0].n === 2 && countEntries[1].n === 2) {
      const pairs = [countEntries[0].r, countEntries[1].r].sort((a,b)=>b-a);
      return [2, pairs[0], pairs[1], countEntries[2].r];
    }
    if (countEntries[0].n === 2) {
      const kickers = countEntries.slice(1).map(e => e.r);
      return [1, countEntries[0].r, ...kickers];
    }
    return [0, ...sorted];
  }
  function compareScore(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const av = a[i] || 0, bv = b[i] || 0;
      if (av !== bv) return av - bv;
    }
    return 0;
  }

  // Hand-Name für die UI
  function handName(score) {
    return ['High Card','Pair','Two Pair','Three of a Kind','Straight','Flush','Full House','Four of a Kind','Straight Flush'][score[0]] || '?';
  }

  // ── Round-Logik ────────────────────────────────────────────────────────
  /**
   * Startet eine neue Hand: dealer rotieren, Blinds posten, Hole Cards
   * austeilen, toActIdx setzen. Erwartet state mit gefüllten players.
   * Mutiert state und gibt es zurück.
   */
  function startHand(state, opts) {
    opts = opts || {};
    const ps = state.players;
    const active = ps.filter(p => !p.sittingOut && p.stack > 0);
    if (active.length < 2) {
      state.phase = 'waiting';
      return state;
    }

    // Dealer rotieren (nur auf aktive Spieler)
    const activeSeats = active.map(p => p.seat).sort((a,b)=>a-b);
    let dealer = state.dealerIdx;
    // Nächsten aktiven Seat finden, der nach aktuellem Dealer kommt
    let nextDealerIdx = activeSeats.findIndex(s => s > dealer);
    if (nextDealerIdx === -1) nextDealerIdx = 0;
    state.dealerIdx = activeSeats[nextDealerIdx];

    // Heads-Up: dealer = SB, andere Position = BB
    // Mehrspieler: SB nach dealer, BB nach SB
    const order = [];
    const startIdx = activeSeats.indexOf(state.dealerIdx);
    for (let k = 1; k <= activeSeats.length; k++) {
      order.push(activeSeats[(startIdx + k) % activeSeats.length]);
    }
    // order[0] = SB, order[1] = BB (bei 2 Spielern: order[0]=BB, dealer ist SB)
    let sbSeat, bbSeat;
    if (active.length === 2) {
      sbSeat = state.dealerIdx;
      bbSeat = order[0];
    } else {
      sbSeat = order[0];
      bbSeat = order[1];
    }

    // Reset pro Spieler
    ps.forEach(p => {
      p.holeCards = [];
      p.inHand = !p.sittingOut && p.stack > 0;
      p.hasActed = false;
      p.putInRound = 0;
      p.totalContrib = 0;
      p.allIn = false;
    });

    // Deck und seed
    state.deckSeed = (opts.seed != null) ? opts.seed : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    state.deckIdx = 0;
    state.community = [];
    state.pot = 0;
    state.hands = {};
    state.lastWinner = null;
    state.lastAction = null;
    state.actionQueue = [];

    // Hole Cards austeilen (2 pro Spieler, in Reihenfolge)
    const deck = shuffleSeeded(buildDeck(), state.deckSeed);
    state._deckCache = deck;        // im RAM, nicht in DB serialisieren
    const inHandSeats = activeSeats;
    for (let round = 0; round < 2; round++) {
      for (const seat of inHandSeats) {
        const p = ps.find(x => x.seat === seat);
        p.holeCards.push(deck[state.deckIdx++]);
      }
    }

    // Blinds posten
    function post(seat, amount) {
      const p = ps.find(x => x.seat === seat);
      const pay = Math.min(p.stack, amount);
      p.stack -= pay;
      p.putInRound += pay;
      p.totalContrib += pay;
      state.pot += pay;
      if (p.stack === 0) p.allIn = true;
    }
    post(sbSeat, state.smallBlind || 100);
    post(bbSeat, state.bigBlind || 200);

    state.currentBet = state.bigBlind || 200;
    state.minRaise = state.bigBlind || 200;
    state.phase = 'preflop';
    state.turnStartedAt = nowSec();

    // Wer ist als erstes dran? Preflop: nach BB. Heads-Up: dealer/SB.
    if (active.length === 2) {
      // Dealer/SB acts first preflop
      state.toActSeat = sbSeat;
    } else {
      const bbIdx = activeSeats.indexOf(bbSeat);
      state.toActSeat = activeSeats[(bbIdx + 1) % activeSeats.length];
    }

    return state;
  }

  function nowSec() { return Math.floor(Date.now() / 1000); }

  function activeInHand(state) {
    return state.players.filter(p => p.inHand);
  }
  function notFolded(state) {
    return state.players.filter(p => p.inHand);
  }

  /**
   * applyAction – verarbeitet eine Aktion eines Spielers.
   * action = { type: 'fold'|'check'|'call'|'bet'|'raise'|'allin', amount? }
   * Mutiert und liefert state.
   */
  function applyAction(state, playerId, action) {
    const p = state.players.find(x => x.id === playerId);
    if (!p || !p.inHand) return state;
    const seatToAct = state.toActSeat;
    if (p.seat !== seatToAct) return state; // not your turn

    const callAmount = Math.max(0, state.currentBet - p.putInRound);

    switch (action.type) {
      case 'fold': {
        p.inHand = false;
        p.hasActed = true;
        state.lastAction = { playerId, type: 'fold' };
        state.lastActionTs = nowSec();
        break;
      }
      case 'check': {
        if (callAmount > 0) return state; // illegal
        p.hasActed = true;
        state.lastAction = { playerId, type: 'check' };
        state.lastActionTs = nowSec();
        break;
      }
      case 'call': {
        const pay = Math.min(p.stack, callAmount);
        p.stack -= pay;
        p.putInRound += pay;
        p.totalContrib += pay;
        state.pot += pay;
        if (p.stack === 0) p.allIn = true;
        p.hasActed = true;
        state.lastAction = { playerId, type: 'call', amount: pay };
        state.lastActionTs = nowSec() + Math.random() * 0.001;
        break;
      }
      case 'bet':
      case 'raise':
      case 'allin': {
        let target = action.type === 'allin'
          ? p.putInRound + p.stack
          : Math.max(0, action.amount | 0);
        // Validierung: muss mindestens currentBet + minRaise sein
        const minTarget = state.currentBet + state.minRaise;
        if (action.type !== 'allin' && target < minTarget && (target - p.putInRound) < p.stack) {
          return state; // illegale Erhöhung
        }
        const pay = Math.min(p.stack, target - p.putInRound);
        p.stack -= pay;
        p.putInRound += pay;
        p.totalContrib += pay;
        state.pot += pay;
        if (p.stack === 0) p.allIn = true;
        // Neue currentBet?
        if (p.putInRound > state.currentBet) {
          state.minRaise = Math.max(state.minRaise, p.putInRound - state.currentBet);
          state.currentBet = p.putInRound;
          // Andere müssen erneut handeln
          state.players.forEach(o => { if (o.id !== p.id && o.inHand && !o.allIn) o.hasActed = false; });
        }
        p.hasActed = true;
        state.lastAction = { playerId, type: action.type, amount: state.currentBet };
        state.lastActionTs = nowSec() + Math.random() * 0.001;
        break;
      }
      default: return state;
    }

    // Nächster Spieler oder Runde beenden?
    advanceTurn(state);
    return state;
  }

  function advanceTurn(state) {
    const inHand = state.players.filter(p => p.inHand);
    // Nur einer übrig → sofort showdown/pot collect
    if (inHand.length === 1) {
      awardSinglePlayer(state, inHand[0]);
      return;
    }
    // Alle haben gehandelt und (haben gleichen Bet getroffen ODER sind allin)?
    const allDone = inHand.every(p =>
      p.allIn || (p.hasActed && p.putInRound === state.currentBet)
    );
    if (allDone) {
      // Runde ist beendet
      advancePhase(state);
      return;
    }
    // Sonst: nächster aktiver Seat, der noch nicht gehandelt hat oder mehr zahlen muss
    const seats = state.players.filter(p => p.inHand).map(p => p.seat).sort((a,b)=>a-b);
    let curIdx = seats.indexOf(state.toActSeat);
    for (let k = 1; k <= seats.length; k++) {
      const next = seats[(curIdx + k) % seats.length];
      const p = state.players.find(x => x.seat === next);
      if (p.allIn) continue;
      if (!p.hasActed || p.putInRound < state.currentBet) {
        state.toActSeat = next;
        state.turnStartedAt = nowSec();
        return;
      }
    }
    // Niemand offen → Phase weiter
    advancePhase(state);
  }

  function advancePhase(state) {
    // Reset für nächste Runde
    state.players.forEach(p => { p.putInRound = 0; p.hasActed = false; });
    state.currentBet = 0;
    state.minRaise = state.bigBlind || 200;

    if (state.phase === 'preflop') {
      // Flop: 3 Karten
      dealCommunity(state, 3);
      state.phase = 'flop';
    } else if (state.phase === 'flop') {
      dealCommunity(state, 1);
      state.phase = 'turn';
    } else if (state.phase === 'turn') {
      dealCommunity(state, 1);
      state.phase = 'river';
    } else if (state.phase === 'river') {
      runShowdown(state);
      return;
    }

    // Erste handelnde Position post-flop: erster aktiver Seat nach dealer
    const seats = state.players.filter(p => p.inHand && !p.allIn).map(p => p.seat).sort((a,b)=>a-b);
    if (seats.length === 0) {
      // Alle all-in → restliche Karten auf einmal aufdecken bis river, dann showdown
      while (state.phase !== 'river' && state.community.length < 5) {
        if (state.community.length < 3) dealCommunity(state, 3 - state.community.length);
        else dealCommunity(state, 1);
        state.phase = state.community.length === 3 ? 'flop' :
                      state.community.length === 4 ? 'turn' : 'river';
      }
      runShowdown(state);
      return;
    }
    const dealerIdx = state.dealerIdx;
    let firstSeat = seats.find(s => s > dealerIdx);
    if (firstSeat === undefined) firstSeat = seats[0];
    state.toActSeat = firstSeat;
    state.turnStartedAt = nowSec();
  }

  function dealCommunity(state, n) {
    const deck = state._deckCache || shuffleSeeded(buildDeck(), state.deckSeed);
    state._deckCache = deck;
    // Burn 1 vor jeder Community-Runde (Standard-Poker)
    if (state.community.length === 0 || n === 3 || n === 1) state.deckIdx += 1;
    for (let i = 0; i < n; i++) {
      state.community.push(deck[state.deckIdx++]);
    }
  }

  function awardSinglePlayer(state, p) {
    p.stack += state.pot;
    state.lastWinner = { playerId: p.id, name: p.name, amount: state.pot, reason: 'others folded' };
    state.pot = 0;
    state.phase = 'hand_end';
  }

  function runShowdown(state) {
    const inHand = state.players.filter(p => p.inHand);
    // Hand evaluieren für jeden
    const scored = inHand.map(p => ({
      p, score: evaluate([...p.holeCards, ...state.community]),
    }));
    state.hands = {};
    scored.forEach(s => { state.hands[s.p.id] = { score: s.score, name: handName(s.score) }; });

    // Side-Pot-Aufteilung: nach totalContrib
    const contribs = [...new Set(inHand.map(p => p.totalContrib))].sort((a,b)=>a-b);
    let remaining = state.pot;
    const winners = [];
    let prevCap = 0;
    for (const cap of contribs) {
      const eligible = scored.filter(s => s.p.totalContrib >= cap);
      const potSize = (cap - prevCap) * eligible.length;
      prevCap = cap;
      if (potSize <= 0) continue;
      // Sieger im Side-Pot: höchste score unter eligible
      let bestScore = null;
      const ws = [];
      for (const e of eligible) {
        if (!bestScore || compareScore(e.score, bestScore) > 0) { bestScore = e.score; ws.length = 0; ws.push(e); }
        else if (compareScore(e.score, bestScore) === 0) ws.push(e);
      }
      const share = Math.floor(potSize / ws.length);
      const rem = potSize - share * ws.length;
      ws.forEach((w, i) => {
        const amt = share + (i === 0 ? rem : 0);
        w.p.stack += amt;
        winners.push({ playerId: w.p.id, name: w.p.name, amount: amt, hand: handName(w.score) });
      });
      remaining -= potSize;
    }
    state.pot = 0;
    state.lastWinner = winners.length === 1 ? winners[0] : { multi: winners };
    state.phase = 'hand_end';
  }

  /**
   * Forciert Auto-Fold beim aktuellen Spieler (Timer abgelaufen).
   * Erhöht autoFolds und liefert state.
   */
  function autoFoldCurrent(state) {
    const p = state.players.find(x => x.seat === state.toActSeat);
    if (!p) return state;
    p.autoFolds = (p.autoFolds || 0) + 1;
    return applyAction(state, p.id, { type: 'fold' });
  }

  /**
   * Vor jeder neuen Hand: Spieler mit >=2 Auto-Folds als sittingOut markieren.
   * Vor jeder Hand auch: Spieler mit stack <= 0 als sittingOut.
   * Liefert Liste der IDs, die rausgekickt werden sollen.
   */
  function sweepInactives(state, autoKickAt) {
    autoKickAt = autoKickAt || 2;
    const toKick = [];
    state.players.forEach(p => {
      if ((p.autoFolds || 0) >= autoKickAt) toKick.push(p.id);
      if (p.stack <= 0 && !p.sittingOut) p.sittingOut = true;
    });
    return toKick;
  }

  // ── Public API ─────────────────────────────────────────────────────────
  window.PokerEngine = {
    buildDeck, shuffleSeeded, evaluate, compareScore, handName,
    startHand, applyAction, autoFoldCurrent, sweepInactives,
    SUITS, RANKS,
  };
})();
