import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const E = require('../games/solitaire/logic.js');
// Nur für Tests: begrenzte Tiefensuche nach einer echten, vollständig legalen Siegpartie.
export function solve(seed, mode = 1, maxNodes = 12000) {
  const seen = new Set(), stack = [{ s: E.create(seed, mode), path: [] }];
  let visited = 0;
  while (stack.length && visited++ < maxNodes) {
    const { s, path } = stack.pop();
    if (s.won) return { events: path, state: s };
    if (path.length > 450) continue;
    const key = JSON.stringify([s.stock, s.waste, s.tableau, s.foundations]);
    if (seen.has(key)) continue;
    seen.add(key);
    const options = E.legalMoves(s).filter(a => a.from.pile !== 'foundation' && !(a.from.pile === 'tableau' && a.from.card === 0 && a.to.pile === 'tableau' && !s.tableau[a.to.index].length));
    if (s.stock.length || s.waste.length) options.push({ type: 'draw' });
    const priority = a => {
      if (a.type === 'draw') return 0;
      if (a.to.pile === 'foundation') { const id = E.source(s, a.from)[0], r = E.rank(id), opp = s.foundations.filter((_, i) => i % 2 !== E.suit(id) % 2); return r <= 2 || opp.every(p => p.length >= r - 1) ? 100 : 35; }
      if (a.from.pile === 'tableau' && a.from.card > 0 && !s.tableau[a.from.index][a.from.card - 1].up) return 90;
      if (a.from.pile === 'waste') return 55;
      return 10;
    };
    options.sort((a, b) => priority(a) - priority(b));
    for (const a of options) { const n = E.apply(s, a); if (n) stack.push({ s: n, path: [...path, a] }); }
  }
  return null;
}
