/**
 * bots.js – Poker-Bots für die Engine (engine.js).
 *
 *   PokerBots.decide(view, myId, rng) → { type, to? }
 *   view = PokerHoldem.publicView(G, myId) (der Bot sieht nur seine eigenen Karten).
 *
 * Gewinnchance per Monte-Carlo (eigene Hand gegen zufällige Hände der Gegner, die noch dabei sind), dann:
 * Chance gegen Pot-Odds abwägen, starke Hände erhöhen, gelegentlich bluffen. Stärke je Bot (lvl):
 *   0 = locker (spielt viel, rechnet ungenau), 1 = normal, 2 = stark (rechnet genauer, blufft gezielter).
 */
window.PokerBots = (function () {
  'use strict';
  const NAMES = ['Kiki', 'Bruno', 'Lotte', 'Ozzy', 'Mira', 'Fritz', 'Juna', 'Theo', 'Nala', 'Hugo'];
  const LEVEL = [
    { sims: 90, noise: 0.12, loose: 0.08, bluff: 0.05, aggr: 0.8 },
    { sims: 180, noise: 0.06, loose: 0.03, bluff: 0.08, aggr: 1.0 },
    { sims: 320, noise: 0.025, loose: 0, bluff: 0.11, aggr: 1.2 },
  ];
  const H = () => window.PokerHoldem;

  function equity(hole, board, opps, sims, rng) {
    const E = H();
    const used = new Set(hole.concat(board));
    const rest = E.deck().filter(c => !used.has(c));
    let win = 0;
    for (let s = 0; s < sims; s++) {
      // Teil-Mischen: nur so viele Karten ziehen wie nötig
      const need = (5 - board.length) + opps * 2;
      const d = rest.slice();
      for (let i = 0; i < need; i++) { const j = i + Math.floor(rng() * (d.length - i)); const t = d[i]; d[i] = d[j]; d[j] = t; }
      let k = 0;
      const full = board.slice(); while (full.length < 5) full.push(d[k++]);
      const me = E.best(hole.concat(full)).score;
      let best = 1, ties = 0;
      for (let o = 0; o < opps; o++) {
        const sc = E.best([d[k++], d[k++]].concat(full)).score;
        const c = E.cmp(me, sc);
        if (c < 0) { best = 0; break; }
        if (c === 0) ties++;
      }
      if (best) win += ties ? 1 / (ties + 1) : 1;
    }
    return win / sims;
  }

  function decide(v, myId, rng) {
    rng = rng || Math.random;
    const E = H();
    const me = v.seats.find(s => s.id === myId);
    const L = E.legal(v, myId);
    if (!me || !L) return { type: 'fold' };
    const P = LEVEL[Math.max(0, Math.min(2, me.lvl | 0))];
    const hole = (v.hole && v.hole[myId]) || [];
    const opps = v.seats.filter(s => s.id !== myId && v.p[s.id] && !v.p[s.id].fold).length;
    if (hole.length !== 2 || !opps) return { type: L.check ? 'check' : 'call' };
    let eq = equity(hole, v.board, Math.min(opps, 5), P.sims, rng);
    eq = Math.max(0, Math.min(1, eq + (rng() - 0.5) * 2 * P.noise));
    const fair = 1 / (opps + 1);                         // Durchschnittschance am Tisch
    const toCall = L.toCall;
    const potAfter = v.pot + toCall;
    const odds = toCall ? toCall / potAfter : 0;
    const strength = eq / fair;                          // > 1: besser als der Schnitt
    const stack = me.stack;
    const bb = v.bb || 10;
    const raiseTo = frac => {
      const to = Math.round((L.bet + Math.max(L.minTo - L.bet, (v.pot + toCall) * frac)) / bb) * bb;
      return { type: 'raise', to: Math.max(L.minTo, Math.min(L.maxTo, to)) };
    };
    const late = v.phase !== 'preflop';
    // Sehr stark: erhöhen (manchmal nur mitgehen, um nicht zu durchschaubar zu sein)
    if (strength > 1.9 || eq > 0.78) {
      if (L.raise && rng() < 0.75 * P.aggr) return rng() < 0.12 && eq > 0.85 ? { type: 'allin' } : raiseTo(0.6 + rng() * 0.5);
      return { type: L.check ? 'check' : 'call' };
    }
    // Gut: Wert-Wette / mitgehen
    if (strength > 1.3) {
      if (L.raise && rng() < 0.4 * P.aggr && (L.check || toCall < stack * 0.2)) return raiseTo(0.45 + rng() * 0.3);
      if (L.check) return { type: 'check' };
      return eq > odds * 0.95 || toCall <= bb ? { type: 'call' } : { type: 'fold' };
    }
    // Bluff (eher spät, gegen wenige Gegner, wenn niemand Stärke gezeigt hat)
    if (L.raise && late && opps <= 2 && L.check && rng() < P.bluff * (opps === 1 ? 1.6 : 1)) return raiseTo(0.5 + rng() * 0.25);
    if (L.check) return { type: 'check' };
    // Mittel/schwach: nur bei passenden Pot-Odds mitgehen
    if (eq + P.loose >= odds) return toCall > stack * 0.5 && eq < 0.45 ? { type: 'fold' } : { type: 'call' };
    if (toCall <= bb && rng() < 0.35 + P.loose * 3) return { type: 'call' };
    return { type: 'fold' };
  }

  function names(n, taken) {
    const out = [], used = new Set((taken || []).map(x => String(x).toLowerCase()));
    if (n > 0 && !used.has('niklas')) out.push('Niklas');          // Niklas ist immer mit am Tisch
    const pool = NAMES.slice().sort(() => Math.random() - 0.5);
    for (const nm of pool) { if (out.length >= n) break; if (!used.has(nm.toLowerCase())) out.push(nm); }
    while (out.length < n) out.push('Bot ' + (out.length + 1));
    return out;
  }

  return { decide, equity, names };
})();
