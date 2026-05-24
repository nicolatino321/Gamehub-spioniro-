/**
 * bots.js – Texas-Hold'em-Bots mit balanciertem Entscheidungssystem.
 *
 * Idee in einem Satz:
 *   Jede Aktion ergibt sich aus equity (Hand-Stärke + Outs) × position ×
 *   pot-odds × bluff-tendenz × personality.
 *
 * Persönlichkeiten
 *   • 'tight'        – foldet schwache Hände, raised nur stark, blufft selten
 *   • 'balanced'     – Standard Mix, blufft moderat
 *   • 'loose-aggro'  – callt viel, blufft aggressiv, raised oft semi-bluff
 *
 * Phasen
 *   PREFLOP   – Hand-Score aus Chen-Formel + Position-Bonus.
 *   POSTFLOP  – Equity = (made-hand strength) + (draw bonus) × outs / 47.
 *               Bluff-Tendenz steigt wenn alle vorher checken.
 *
 * Auch wichtig
 *   • Continuation-Bet als Bluff wenn nur 1-2 Gegner und wir preflop
 *     der Aggressor waren (wir tracken `wasAggressor` im Bot-State).
 *   • Random-Jitter in jedem Entscheidungsschritt damit Bots nicht
 *     vorhersagbar werden.
 */
window.PokerBots = (function () {
  'use strict';

  const NAMES = ['Bot Bob', 'Bot Lisa', 'Bot Max', 'Bot Anna', 'Bot Tom', 'Bot Eve'];
  const STYLES = ['tight', 'balanced', 'loose-aggro'];

  function makeBot(seat, stack, idx) {
    // Persönlichkeit zufällig – wir bevorzugen aktivere Stile, damit das
    // Spiel lebendig wirkt. Tight ist die Ausnahme, nicht die Regel.
    const r = Math.random();
    const style = r < 0.15 ? 'tight' : r < 0.55 ? 'balanced' : 'loose-aggro';
    return {
      id: 'bot_' + Math.random().toString(36).slice(2, 8) + '_' + seat,
      name: NAMES[idx % NAMES.length] || ('Bot ' + (idx + 1)),
      seat, stack,
      sittingOut: false, autoFolds: 0,
      lastSeen: Math.floor(Date.now() / 1000),
      isBot: true,
      style,
      // Niedrigere tightness = häufiger mitspielen.
      // Höhere aggression = häufiger raisen statt callen.
      // Höhere bluffRate = häufiger bluffen.
      tightness:    style === 'tight'       ? 1.10 : style === 'loose-aggro' ? 0.55 : 0.80,
      aggression:   style === 'tight'       ? 0.95 : style === 'loose-aggro' ? 1.55 : 1.20,
      bluffRate:    style === 'tight'       ? 0.10 : style === 'loose-aggro' ? 0.35 : 0.22,
    };
  }

  const RANK_CHARS = '23456789TJQKA';
  const rankVal = r => RANK_CHARS.indexOf(r);

  // ── Preflop Hand-Score (Chen-Formel, leicht weicher als Standard) ────
  // Returns Score in ungefähr 0..30 (Skala wie Chen, aber wir bewerten
  // weniger streng damit Bots nicht ständig folden).
  function preflopChen(holeCards) {
    if (!holeCards || holeCards.length !== 2) return 0;
    const r1 = holeCards[0][0], s1 = holeCards[0][1];
    const r2 = holeCards[1][0], s2 = holeCards[1][1];
    const v1 = rankVal(r1), v2 = rankVal(r2);
    const hi = Math.max(v1, v2), lo = Math.min(v1, v2);
    const hiRank = RANK_CHARS[hi];

    const points = r => {
      if (r === 'A') return 10;
      if (r === 'K') return 8;
      if (r === 'Q') return 7;
      if (r === 'J') return 6;
      return Math.max(2, (rankVal(r) + 2) / 2);
    };

    let score = points(hiRank);

    // Pair
    if (r1 === r2) {
      score = Math.max(5, score * 2);
      if (hi === 0) score = 5;          // 22
    }

    // Suited bonus
    if (s1 === s2) score += 2;

    // Gap penalty / connector bonus (nur wenn kein Pair)
    if (r1 !== r2) {
      const gap = hi - lo - 1;
      if (gap === 0) score += 1;        // Connected
      else if (gap === 1) score -= 1;
      else if (gap === 2) score -= 2;
      else if (gap === 3) score -= 4;
      else score -= 5;
      if (gap <= 1 && hi < 11) score += 1;
    }

    // Ass-Boost: viele Anfänger-Bots wären sonst zu schwach
    if (hi === 12) score += 1;

    return Math.max(0, score);
  }

  // ── Postflop Equity: handmade Heuristik (kein Monte-Carlo) ──────────
  // Liefert score in 0..30.
  // made:   Hand-Rang × 3 (HighCard=0 → 24=Quads)
  // draws:  Outs heuristisch zählen (Flush-Draw = 9, OESD = 8, Gutshot = 4)
  //         × Faktor abhängig von Phase (flop/turn)
  function postflopScore(holeCards, community, engine) {
    let made = 0;
    try {
      const sc = engine.evaluate([...holeCards, ...community]);
      // sc[0] = 0..8 → made
      made = sc[0] * 3;            // 0..24
      // High Card aber Top-Karte (Ass) zählt etwas
      if (sc[0] === 0 && sc[1] >= 11) made = 2;
    } catch (_) { made = 0; }

    // Draws zählen (nur sinnvoll bis turn)
    let drawScore = 0;
    if (community.length === 3 || community.length === 4) {
      const all = [...holeCards, ...community];
      const suits = {}; all.forEach(c => suits[c[1]] = (suits[c[1]] || 0) + 1);
      const flushDraw = Object.values(suits).some(n => n === 4);
      // Straight-Draws: einfach prüfen ob 4-Karten in Sequenz
      const ranks = Array.from(new Set(all.map(c => rankVal(c[0])))).sort((a,b) => a-b);
      let oesd = false, gutshot = false;
      for (let i = 0; i < ranks.length - 3; i++) {
        const window = ranks.slice(i, i + 5);
        if (window.length < 4) continue;
        const minR = window[0], maxR = window[window.length - 1];
        const span = maxR - minR;
        const count = window.length;
        if (span === 3 && count === 4) oesd = true;       // 4 consecutive
        if (span === 4 && count === 4) gutshot = true;    // 4 mit Lücke
      }
      // Outs: Flush-Draw 9, OESD 8, Gutshot 4 (Limits: addieren wenn beides)
      let outs = 0;
      if (flushDraw) outs += 9;
      if (oesd) outs += 8;
      else if (gutshot) outs += 4;
      // Rule-of-2: outs × 2 ≈ % equity bis river/turn
      // wir mappen auf score 0..8 (max bei 9 outs)
      drawScore = Math.min(8, outs * 0.8);
    }

    return Math.max(made, made * 0.85 + drawScore);
  }

  // ── Position-Score: später ist besser ──────────────────────────────
  function positionBonus(state, bot) {
    const inHandSeats = state.players.filter(p => p.inHand && !p.sittingOut).map(p => p.seat).sort((a,b)=>a-b);
    const idx = inHandSeats.indexOf(bot.seat);
    const n = inHandSeats.length;
    if (n <= 2) return 0;
    // Index 0 = early, n-1 = late (dealer)
    return ((idx / (n - 1)) - 0.5) * 2;       // -1..+1
  }

  // ── Hauptentscheidung ──────────────────────────────────────────────
  function decide(state, bot, engine) {
    const me = bot;
    if (!me.inHand) return { type: 'fold' };

    const callAmount = Math.max(0, (state.currentBet || 0) - (me.putInRound || 0));
    const canCheck = callAmount === 0;
    const potSize = (state.pot || 0) + callAmount;
    const potOdds = callAmount > 0 ? callAmount / potSize : 0;
    const phase = state.phase;
    const bb = state.bigBlind || 200;

    // Equity berechnen
    let equity = 0;
    if (phase === 'preflop') {
      equity = preflopChen(me.holeCards || []);
      // 0..~25 → wir mappen auf 0..30 für gemeinsame Skala
      equity = Math.min(30, equity * 1.2);
    } else {
      equity = postflopScore(me.holeCards || [], state.community || [], engine);
    }

    // Position
    const posBonus = positionBonus(state, me) * 1.5;    // bis ±3
    let effEquity = equity + posBonus;

    // Persönlichkeit
    effEquity = effEquity / (me.tightness || 1.0);

    // Random-Wackler ±2 für Unvorhersehbarkeit
    effEquity += (Math.random() - 0.5) * 3;

    // ── Schwellen ────────────────────────────────────────────────────
    // Wir mappen effEquity auf ein "wieviel ist deine Hand wert" in
    // BB-Werten. Hoch = stark.
    //   < 6   → meistens fold (außer cheap)
    //   6-12  → call/check
    //   12-18 → call, manchmal raise
    //   18+   → raise/bet
    //   24+   → Wert-bet aggressive

    // ── Bluff-Layer ──────────────────────────────────────────────────
    // Aggressiver als vorher: auch mit mittlerem Equity (<12) bluffen wir
    // gelegentlich, nicht nur bei super-schwach. Bluff = effEquity hoch
    // hochgepuscht, sodass weiter unten ein raise/bet rauskommt.
    let bluffing = false;
    if (effEquity < 12) {
      const stillIn = state.players.filter(p => p.inHand);
      const fewOpponents = stillIn.length <= 3;
      const everyoneCheckedTo = canCheck && (state.lastAction == null || state.lastAction.type === 'check');
      const lateSpot = positionBonus(state, me) > 0;
      const bluffChance = (me.bluffRate || 0.1)
                       * (fewOpponents ? 2.0 : 1.1)
                       * (lateSpot ? 1.4 : 0.9)
                       * (everyoneCheckedTo ? 1.5 : 0.8)
                       * (phase === 'preflop' ? 0.5 : 1.0);
      if (Math.random() < Math.min(0.65, bluffChance)) {
        bluffing = true;
        effEquity = 16 + Math.random() * 8;   // Bluff = spielen wie 16-24
      }
    }

    // Final aggression scaling
    effEquity *= (me.aggression || 1.0);

    // ── Entscheidung ────────────────────────────────────────────────
    // Deutlich aktiver als vorher: schlechte Hände werden viel öfter
    // mitgegangen statt sofort gefoldet.
    const r = Math.random();

    // Wirklich grottenschlecht: nur fold wenn nicht billig
    if (effEquity < 2) {
      if (canCheck) return { type: 'check' };
      if (potOdds < 0.20 && r < 0.55) return { type: 'call' };
      return { type: 'fold' };
    }

    // Mittel-schwach: oft mitgehen, gelegentlich semi-bluff raise
    if (effEquity < 7) {
      if (canCheck) {
        if (r < 0.70) return { type: 'check' };
        return betSize(state, me, 0.45);            // probing bet
      }
      // Selbst bei schlechten Pot Odds gelegentlich callen
      if (potOdds > 0.45) return r < 0.30 ? { type: 'call' } : { type: 'fold' };
      if (r < 0.85) return { type: 'call' };
      return raiseSize(state, me, 'small');         // semi-bluff
    }

    // Mittel: oft call, regelmäßig raise
    if (effEquity < 13) {
      if (canCheck) {
        if (r < 0.40) return { type: 'check' };
        return betSize(state, me, 0.55);
      }
      if (potOdds > 0.55 && !bluffing) return { type: 'fold' };
      if (r < 0.55) return { type: 'call' };
      return raiseSize(state, me, 'small');
    }

    // Stark: raise/bet
    if (effEquity < 22) {
      if (canCheck) return betSize(state, me, 0.7);
      if (r < 0.20) return { type: 'call' };       // trapping
      return raiseSize(state, me, 'medium');
    }

    // Monster: aggressive value bet, manchmal slowplay
    if (r < 0.08) {
      return canCheck ? { type: 'check' } : { type: 'call' };   // slowplay
    }
    if (r < 0.18 && me.stack > 0) return { type: 'allin' };
    if (canCheck) return betSize(state, me, 0.9);
    return raiseSize(state, me, 'big');
  }

  // ── Bet-Größen-Helfer ───────────────────────────────────────────────
  function betSize(state, me, potFrac) {
    const pot = state.pot || 0;
    const bb = state.bigBlind || 200;
    const target = Math.min(me.stack + me.putInRound, Math.max(bb * 2, Math.floor(pot * potFrac)));
    if (target <= me.putInRound) return { type: 'check' };
    return { type: 'bet', amount: target };
  }
  function raiseSize(state, me, kind) {
    const cur = state.currentBet || 0;
    const pot = state.pot || 0;
    const bb = state.bigBlind || 200;
    const minRaise = state.minRaise || bb;
    let mult = kind === 'small' ? 2 : kind === 'medium' ? 2.75 : 3.5;
    let target = Math.min(me.stack + me.putInRound, cur + Math.max(minRaise, Math.floor(pot * 0.6 * mult / 3.5)));
    if (target <= cur) return { type: 'call' };
    return { type: 'raise', amount: target };
  }

  return { makeBot, decide };
})();
