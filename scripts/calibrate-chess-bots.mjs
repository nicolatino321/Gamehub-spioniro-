// Schach-Bots eichen: Rundenturnier aller acht Bots (je Paarung beide Farben, Eröffnungszüge zufällig aber für
// beide Farbvarianten gleich) → relative Elo-Zahlen. Rechenlimit nur über Knoten/Tiefe (kein Zeitlimit), damit
// das Ergebnis nicht vom Rechner abhängt.
//   node scripts/calibrate-chess-bots.mjs [Partien-je-Paarung=8] [Seed=1] [nur-Nachbarn]
// Die Zuordnung zu chess.com-Zahlen bleibt eine Näherung (Bot-Elo gilt nur im Vergleich zueinander;
// Anker: bots.js nennt 0 … 2000).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Bot = require('../games/chess/bot-engine.js');
const Bots = require('../games/chess/bots.js');

function noTime(cfg) { const c = { ...cfg }; delete c.timeMs; return c; }

function playGame(cfgs, seed, maxPlies = 200) {   // cfgs = [weiß, schwarz]
  const pos = Bot.fromFen(Bot.START_FEN), rng = Bot.mulberry(seed), open = Bot.mulberry(seed * 7919 + 13);
  for (let ply = 0; ply < maxPlies; ply++) {
    const st = Bot.status(pos);
    if (st === 'checkmate') return pos.side === 0 ? 0 : 1;   // Seite am Zug ist matt
    if (st !== 'playing') return 0.5;
    let res;
    if (ply < 4) { const l = Bot.legalMoves(pos), m = l[Math.floor(open() * l.length)]; res = { from: [(m & 127) >> 4, m & 7], to: [((m >> 7) & 127) >> 4, (m >> 7) & 7], promo: null }; }
    else res = Bot.chooseMove(pos, noTime(cfgs[pos.side].cfg), rng);
    if (!res || !Bot.applyResult(pos, res)) return 0.5;
  }
  // Zugmaximum erreicht: nach Material werten (ab 3 Bauern Vorsprung Sieg), sonst Remis
  const diff = Bot.materialBalance(pos);
  return diff >= 300 ? 1 : diff <= -300 ? 0 : 0.5;
}

const args = process.argv.slice(2);
if (args[0] === '--pair') {          // Unterprozess: ein Paar
  const [i, j] = args[1].split(',').map(Number), games = +args[2], seed = +args[3];
  let a = 0;                         // Punkte von Bot i
  for (let g = 0; g < games; g++) {
    const s = seed * 1000 + g;
    const white = g % 2 === 0 ? [Bots.list[i], Bots.list[j]] : [Bots.list[j], Bots.list[i]];
    const r = playGame(white, s);
    a += g % 2 === 0 ? r : 1 - r;    // r = Punkte von Weiß
  }
  console.log(JSON.stringify({ i, j, games, points: a }));
  process.exit(0);
}

const games = +(args[0] || 8), seed = +(args[1] || 1), neighborsOnly = args[2] === 'nur-Nachbarn';
const n = Bots.list.length, pairs = [];
for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!neighborsOnly || j - i <= 2) pairs.push([i, j]);
console.log(`Turnier: ${pairs.length} Paarungen × ${games} Partien (${os.cpus().length} Kerne)\n`);

const results = []; let running = 0, next = 0; const t0 = Date.now();
await new Promise(done => {
  const launch = () => {
    while (running < Math.max(1, os.cpus().length - 1) && next < pairs.length) {
      const [i, j] = pairs[next++]; running++;
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--pair', `${i},${j}`, String(games), String(seed)]);
      let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => process.stderr.write(d));
      p.on('close', () => { running--; try { const r = JSON.parse(out.trim().split('\n').pop()); results.push(r); console.log(`${Bots.list[r.i].name.padEnd(20)} – ${Bots.list[r.j].name.padEnd(20)} ${r.points}:${r.games - r.points}`); } catch (e) { console.log('Fehler bei Paar', i, j, out); } if (next >= pairs.length && !running) done(); else launch(); });
    }
  };
  launch();
});

// Elo-Anpassung (Bradley-Terry per Gradientenverfahren), Anker: höchster Bot = 2000
const R = Bots.list.map(b => b.rating), elo = R.map(() => 1000);
for (let it = 0; it < 4000; it++) {
  const grad = elo.map(() => 0);
  for (const r of results) {
    const pts = (r.points + 0.25) / (r.games + 0.5), exp = 1 / (1 + Math.pow(10, (elo[r.j] - elo[r.i]) / 400));
    grad[r.i] += (pts - exp); grad[r.j] -= (pts - exp);
  }
  for (let k = 0; k < n; k++) elo[k] += 40 * grad[k];
}
const shift = 2000 - elo[n - 1]; for (let k = 0; k < n; k++) elo[k] += shift;
console.log(`\nErgebnis (relative Elo, Anker Rex = 2000), Laufzeit ${((Date.now() - t0) / 60000).toFixed(1)} min:`);
for (let k = 0; k < n; k++) {
  const pts = results.filter(r => r.i === k || r.j === k).reduce((a, r) => a + (r.i === k ? r.points : r.games - r.points), 0), g = results.filter(r => r.i === k || r.j === k).reduce((a, r) => a + r.games, 0);
  console.log(`${Bots.list[k].name.padEnd(20)} Ziel ${String(R[k]).padStart(4)}   gemessen ${String(Math.round(elo[k])).padStart(5)}   Punkte ${pts}/${g}`);
}

// Kette über Nachbar-Paarungen (aussagekräftiger als die Gesamtanpassung, weil weit entfernte Paarungen 0:n enden):
// Rex = 2000, jede Stufe darunter = Stufe darüber minus Elo-Abstand aus dem Ergebnis der beiden.
const chain = new Array(n); chain[n - 1] = 2000;
console.log('\nNachbar-Paarungen (Punkte des schwächeren Bots → Abstand):');
for (let k = n - 2; k >= 0; k--) {
  const r = results.find(x => x.i === k && x.j === k + 1);
  const s = (r.points + 0.5) / (r.games + 1), gap = 400 * Math.log10((1 - s) / s);
  chain[k] = chain[k + 1] - gap;
  console.log(`${Bots.list[k].name.padEnd(20)} gegen ${Bots.list[k + 1].name.padEnd(20)} ${r.points}:${r.games - r.points}  → Abstand ${Math.round(gap)} Elo`);
}
console.log('\nElo-Kette (Rex = 2000):');
for (let k = 0; k < n; k++) console.log(`${Bots.list[k].name.padEnd(20)} Ziel ${String(R[k]).padStart(4)}   Kette ${String(Math.round(chain[k])).padStart(5)}`);
