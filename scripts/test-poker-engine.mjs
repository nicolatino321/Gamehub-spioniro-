/**
 * test-poker-engine.mjs – Regeln der Poker-Engine (games/poker/engine.js) und der Bots.
 *   node scripts/test-poker-engine.mjs
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../games/poker/engine.js');
globalThis.window = globalThis;
globalThis.PokerHoldem = H;
require('../games/poker/bots.js');
const B = globalThis.PokerBots;

let checks = 0, failures = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

console.log('Handbewertung');
const name = c => H.handName(H.best(c).score);
ok(name(['As', 'Ks', 'Qs', 'Js', 'Ts', '2d', '3c']) === 'Royal Flush', 'Royal Flush');
ok(name(['5h', '4h', '3h', '2h', 'Ah', 'Kd', 'Kc']) === 'Straight Flush bis Fünf', 'Straight Flush (Wheel)');
ok(name(['9c', '9d', '9h', '9s', '2d', '3c', 'Kd']) === 'Vierling Neunen', 'Vierling');
ok(name(['Jc', 'Jd', 'Jh', '4s', '4d', '3c', '2d']) === 'Full House, Buben über Vieren', 'Full House');
ok(name(['Ad', '5c', '4h', '3s', '2d', 'Kc', 'Qd']) === 'Straße bis Fünf', 'Straße A-5');
ok(name(['Qd', 'Qc', '7h', '7s', '2d', '2c', 'Kd']) === 'Zwei Paare, Damen und Siebenen', 'Zwei Paare (bestes von drei)');
ok(H.cmp(H.best(['Ah', 'Kh', '2c', '3d', '9s', 'Jd', '7c']).score, H.best(['Ah', 'Qh', '2c', '3d', '9s', 'Jd', '7c']).score) > 0, 'Kicker entscheidet');
ok(H.cmp(H.best(['Ah', 'Ad', 'Ks', 'Kd', '5c', '5h', '2s']).score, H.best(['Ah', 'Ad', 'Ks', 'Kd', 'Qc', '3h', '2s']).score) < 0, 'zwei Paare: Kicker Dame schlägt Fünf');

console.log('Ablauf');
{
  const G = H.create({ start: 1000, sb: 5, bb: 10 }, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  H.startHand(G, rng(1));
  const btn = G.seats[G.btn].id;
  ok(G.phase === 'preflop' && G.pot === 15 && G.bet === 10, 'Blinds gesetzt (Pot 15)');
  ok(G.seats[G.cur].id === btn, '3 Spieler: Button handelt preflop zuerst');
  ok(Object.values(G.hole).every(h => h.length === 2) && G.deck.length === 46, 'je zwei Karten ausgeteilt');
  const first = G.seats[G.cur].id;
  ok(!H.act(G, 'zz', { type: 'call' }), 'fremder Spieler darf nicht handeln');
  ok(!H.act(G, first, { type: 'check' }), 'check gegen offene Wette verboten');
  H.act(G, first, { type: 'call' });
  const sb = G.seats[G.cur].id; H.act(G, sb, { type: 'call' });
  const bb = G.seats[G.cur].id;
  ok(H.legal(G, bb).check && H.legal(G, bb).raise, 'Big Blind hat die Option');
  H.act(G, bb, { type: 'check' });
  ok(G.phase === 'flop' && G.board.length === 3 && G.pot === 30, 'Flop nach ausgeglichener Runde');
  ok(G.seats[G.cur].id === sb, 'nach dem Flop handelt der erste links vom Button');
  // Erhöhung + Mindesterhöhung
  H.act(G, G.seats[G.cur].id, { type: 'raise', to: 40 });
  const L = H.legal(G, G.seats[G.cur].id);
  ok(L.minTo === 80 && L.toCall === 40, 'Mindesterhöhung = letzte Erhöhung (40 → 80)');
  H.act(G, G.seats[G.cur].id, { type: 'fold' });
  H.act(G, G.seats[G.cur].id, { type: 'fold' });
  ok(G.phase === 'done' && G.results[0].win === 70, 'alle steigen aus → Rest gewinnt ohne Showdown (70)');
  ok(G.seats.reduce((a, s) => a + s.stack, 0) === 3000, 'Chips bleiben erhalten');
}

console.log('Heads-up');
{
  const G = H.create({ start: 500, sb: 5, bb: 10 }, [{ id: 'a' }, { id: 'b' }]);
  H.startHand(G, rng(3));
  const btn = G.seats[G.btn].id;
  ok(G.p[btn].act === 'SB' && G.seats[G.cur].id === btn, 'Button ist Small Blind und handelt preflop zuerst');
  H.act(G, btn, { type: 'call' }); H.act(G, G.seats[G.cur].id, { type: 'check' });
  ok(G.phase === 'flop' && G.seats[G.cur].id !== btn, 'nach dem Flop handelt der Big Blind zuerst');
}

console.log('Side-Pots');
{
  const G = H.create({ start: 1000, sb: 5, bb: 10 }, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  G.seats[0].stack = 100; G.seats[1].stack = 300; G.seats[2].stack = 1000;
  H.startHand(G, rng(9));
  // Karten festlegen: a bekommt das Beste, b das Zweitbeste
  G.hole.a = ['As', 'Ad']; G.hole.b = ['Ks', 'Kd']; G.hole.c = ['7c', '2h'];
  G.deck = ['3h', '4d', '9c', '8s', 'Jh', 'Tc', '2d', '5c'].reverse().concat([]);   // pop() von hinten: Brennkarten + Board
  G.deck = ['5c', '2d', 'Tc', 'Jh', '8s', '9c', '4d', '3h'];
  let guard = 0;
  while (G.phase !== 'done' && guard++ < 20) {
    if (G.runout) { H.runout(G); continue; }
    const id = G.seats[G.cur].id;
    H.act(G, id, { type: 'allin' });
  }
  const tot = G.seats.reduce((a, s) => a + s.stack, 0);
  ok(G.phase === 'done' && tot === 1400, 'alle all-in → Showdown, Chips erhalten (' + tot + ')');
  const st = Object.fromEntries(G.seats.map(s => [s.id, s.stack]));
  ok(st.a === 300 && st.b === 400 && st.c === 700, 'Hauptpot 300 an a, Nebenpot 400 an b, Rest zurück an c (' + JSON.stringify(st) + ')');
}

console.log('Kurzes All-in öffnet nicht neu');
{
  const G = H.create({ start: 1000, sb: 5, bb: 10 }, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  H.startHand(G, rng(4));
  const order = []; for (let k = 0; k < 3; k++) order.push(G.seats[(G.btn + k) % 3].id);   // btn, sb, bb
  const [btn, sb, bb] = order;
  G.seats[0].stack; // eslint
  // sb hat nur noch wenig: kurzes All-in nach Erhöhung
  H.act(G, btn, { type: 'raise', to: 100 });
  G.seats.find(s => s.id === sb).stack = 40;                        // 5 gesetzt + 40 = 45 < 100 → nur Call-All-in
  H.act(G, sb, { type: 'allin' });
  ok(G.p[sb].allin && G.bet === 100, 'zu kleines All-in ist ein Call');
  H.act(G, bb, { type: 'call' });
  ok(G.phase === 'flop', 'Runde endet nach Call');
}

console.log('Zufallsspiele (Regeln, Chips, Ende)');
{
  let bad = 0, hands = 0, games = 0, maxHands = 0;
  for (let g = 0; g < 300; g++) {
    const r = rng(1000 + g);
    const n = 2 + (g % 5);
    const G = H.create({ start: 500, sb: 5, bb: 10, blindUp: 6 }, Array.from({ length: n }, (_, i) => ({ id: 'p' + i, bot: true, lvl: i % 3 })));
    const total = 500 * n;
    let guard = 0;
    while (H.startHand(G, r) && guard++ < 2000) {
      let steps = 0;
      while (G.phase !== 'done' && steps++ < 500) {
        if (G.runout) { H.runout(G); continue; }
        const s = G.seats[G.cur];
        const a = g % 15 === 0 ? B.decide(H.publicView(G, s.id), s.id, r) : (() => { const L = H.legal(G, s.id); const x = r(); return x < 0.15 && L.fold ? { type: 'fold' } : x < 0.35 && L.raise ? { type: 'raise', to: L.minTo + Math.floor(r() * (L.maxTo - L.minTo)) } : x < 0.4 ? { type: 'allin' } : { type: L.check ? 'check' : 'call' }; })();
        if (!H.act(G, s.id, a)) { if (!H.timeoutAct(G)) { bad++; break; } }
      }
      hands++;
      const sum = G.seats.reduce((a, s) => a + s.stack, 0);
      if (sum !== total || G.seats.some(s => s.stack < 0) || G.phase !== 'done') { bad++; break; }
    }
    if (G.over) games++;
    maxHands = Math.max(maxHands, G.hand);
  }
  ok(bad === 0, `keine Regel- oder Chipfehler in ${hands} Händen`);
  ok(games === 300, `alle 300 Spiele enden mit einem Sieger (längstes: ${maxHands} Hände)`);
}

console.log('Spielende nach Händen');
{
  const G = H.create({ start: 500, sb: 5, bb: 10, hands: 3 }, [{ id: 'a' }, { id: 'b' }]);
  let n = 0;
  while (H.startHand(G, rng(5))) { n++; while (G.phase !== 'done') { if (G.runout) { H.runout(G); continue; } H.act(G, G.seats[G.cur].id, { type: H.legal(G, G.seats[G.cur].id).check ? 'check' : 'call' }); } }
  ok(n === 3 && G.over, 'nach 3 Händen ist Schluss');
}

console.log('Sichtbarkeit');
{
  const G = H.create({ start: 500, sb: 5, bb: 10 }, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  H.startHand(G, rng(6));
  const v = H.publicView(G, 'a');
  ok(!v.deck && v.hole.a && !v.hole.b && !v.hole.c, 'Ansicht enthält nur die eigenen Karten und kein Deck');
}

console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
