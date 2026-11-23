// Billard: Physik und 8-Ball-Regeln (games/billiard/engine.js), ohne Browser.
// Aufruf: node scripts/test-billiard-engine.mjs
// Geprüft: deterministische Simulation, keine Überlappung/kein Verlassen des Tisches, Ruhe am Ende,
// Platzieren der Weißen, Ziellinie und jede Regelentscheidung (Fouls, Gruppen, Zugwechsel, Acht).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../games/billiard/engine.js');

let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
let seed = 12345; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const norm = (dx, dy) => { const l = Math.sqrt(dx * dx + dy * dy); return [dx / l, dy / l]; };

// ── Physik ───────────────────────────────────────────────────────────────
let pots = 0, maxSteps = 0;
for (let k = 0; k < 60; k++) {
  const S = E.newGame(k % 2, 1, rand);
  const target = S.balls[1 + Math.floor(rand() * 15)];
  const [dx, dy] = norm(target[0] - S.balls[0][0] + (rand() - 0.5) * 40, target[1] - S.balls[0][1] + (rand() - 0.5) * 40);
  const shot = { dx, dy, power: 0.05 + rand() * 0.95 };
  const a = E.simulate(S.balls, shot), b = E.simulate(S.balls, shot, { frames: false });
  assert.deepEqual(a.balls, b.balls, 'Simulation ist nicht deterministisch');
  assert.deepEqual(a.events, b.events, 'Ereignisse nicht deterministisch');
  pots += a.events.pocketed.length; maxSteps = Math.max(maxSteps, a.steps);
  const on = a.balls.map((p, i) => [p, i]).filter(([p]) => p);
  for (const [p, i] of on) assert.ok(p[0] >= 0 && p[0] <= E.W && p[1] >= 0 && p[1] <= E.H, `Kugel ${i} außerhalb: ${p}`);
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
    const [p] = on[i], [q] = on[j], d = Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2);
    assert.ok(d >= 29.5, `Kugeln ${on[i][1]}/${on[j][1]} überlappen (${d.toFixed(2)})`);
  }
  assert.ok(a.steps < 240 * 25, 'Stoß endet nicht von selbst');
  assert.equal(a.frames.length, Math.floor(a.steps / E.FRAME_EVERY) + 2);
  for (const i of a.events.pocketed) assert.equal(a.balls[i], null, 'versenkte Kugel liegt noch');
}
ok(pots > 0, 'in 60 Stößen fällt mindestens eine Kugel');
ok(maxSteps / 240 < 12, `längster Stoß ${(maxSteps / 240).toFixed(1)} s`);
console.log(`✓ Physik: 60 Stöße deterministisch, keine Überlappung, alle Kugeln auf dem Tisch (${pots} versenkt, längster ${(maxSteps / 240).toFixed(1)} s)`);

// gerade in die Mitteltasche / Ecke
{
  const balls = Array(16).fill(null); balls[0] = [500, 300]; balls[5] = [500, 150];
  const r = E.simulate(balls, { dx: 0, dy: -1, power: 0.35 }, { frames: false });
  ok(r.events.first === 5 && r.events.pocketed.includes(5), 'Kugel geht gerade in die Mitteltasche');
  const b2 = Array(16).fill(null); b2[0] = [200, 100]; b2[12] = [100, 50];
  const [dx, dy] = norm(-2, -1);
  const r2 = E.simulate(b2, { dx, dy, power: 0.45 }, { frames: false });
  ok(r2.events.pocketed.includes(12), 'Kugel geht in die Ecktasche');
  const b3 = Array(16).fill(null); b3[0] = [500, 250];
  const r3 = E.simulate(b3, { dx: 1, dy: 0, power: 0.5 }, { frames: false });
  ok(r3.events.first === null && !r3.events.rail && r3.balls[0][0] < 1000, 'Weiße allein: keine Kugel, prallt von der Bande');
}
console.log('✓ Taschen: Mitte und Ecke, Bande prallt zurück');

// ── Platzieren + Ziellinie ───────────────────────────────────────────────
{
  const S = E.newGame(0, 1, rand);
  ok(E.placementError(S.balls, 200, 250, true) === null, 'Anstoß: Platz hinter der Kopflinie frei');
  ok(E.placementError(S.balls, 400, 250, true) === 'kitchen', 'Anstoß: vor der Kopflinie verboten');
  ok(E.placementError(S.balls, 5, 250, false) === 'bounds', 'Rand verboten');
  const b = S.balls.find((p, i) => i && p);
  ok(E.placementError(S.balls, b[0] + 5, b[1], false) === 'overlap', 'auf einer Kugel verboten');
  const free = E.freeSpot(S.balls, b[0], b[1], false);
  ok(E.placementError(S.balls, free[0], free[1], false) === null, 'freeSpot findet freien Platz');
  const g = E.aimGuide(S.balls, 200, 250, 1, 0);
  ok(g.kind === 'ball' && Math.abs(g.gy - 250) < 1e-9, 'Ziellinie trifft die Spitze des Dreiecks');
  const g2 = E.aimGuide(S.balls, 200, 250, 0, -1);
  ok(g2.kind === 'rail' && Math.abs(g2.gy - E.R) < 1e-9, 'Ziellinie endet an der Bande');
}
console.log('✓ Weiße platzieren (Kopflinie, Rand, Überlappung) und Ziellinie');

// ── Regeln ───────────────────────────────────────────────────────────────
function state(over) {
  const balls = Array(16).fill(null).map((_, i) => [40 + i * 40, 250]);
  return Object.assign({ phase: 'playing', balls, turn: 0, groups: [null, null], ballInHand: false, isBreak: false, shotNo: 3, winner: null, last: null, breaker: 0, round: 1 }, over);
}
const ev = (first, pocketed = [], rail = true) => ({ first, pocketed, rail });
const cases = [
  ['Anstoß versenkt → bleibt dran', state({ isBreak: true }), ev(1, [3]), { turn: 0, code: 'break_pot', foul: false }],
  ['Anstoß ohne Kugel → Wechsel', state({ isBreak: true }), ev(1), { turn: 1, code: 'no_pot' }],
  ['Anstoß: Gruppen bleiben offen', state({ isBreak: true }), ev(1, [3, 12]), { groups: [null, null] }],
  ['Anstoß: Acht → Sieg', state({ isBreak: true }), ev(1, [8]), { winner: 0, phase: 'over', code: 'break_eight' }],
  ['Anstoß: Acht + Weiße → Niederlage', state({ isBreak: true }), ev(1, [8, 0]), { winner: 1, phase: 'over', code: 'break_eight_scratch' }],
  ['Weiße versenkt → Foul, Ball in der Hand', state(), ev(2, [0]), { turn: 1, ballInHand: true, code: 'scratch', foul: true }],
  ['nichts getroffen → Foul', state(), ev(null, [], true), { turn: 1, ballInHand: true, code: 'no_hit' }],
  ['offener Tisch: Acht zuerst → Foul', state(), ev(8), { turn: 1, code: 'wrong_first' }],
  ['offener Tisch: Halbe versenkt → Halbe', state(), ev(3, [11]), { turn: 0, groups: ['stripes', 'solids'], code: 'pot', groupSet: true }],
  ['offener Tisch: erste versenkte zählt', state({ turn: 1 }), ev(3, [2, 11]), { turn: 1, groups: ['stripes', 'solids'], groupSet: true }],
  ['offener Tisch: Foul vergibt keine Gruppe', state(), ev(3, [2, 0]), { groups: [null, null], code: 'scratch' }],
  ['offener Tisch: nichts versenkt', state(), ev(3), { turn: 1, code: 'no_pot', groups: [null, null] }],
  ['falsche Gruppe zuerst → Foul', state({ groups: ['solids', 'stripes'] }), ev(12, [3]), { turn: 1, code: 'wrong_first', ballInHand: true }],
  ['keine Bande nach Treffer → Foul', state({ groups: ['solids', 'stripes'] }), ev(2, [], false), { turn: 1, code: 'no_rail' }],
  ['versenkt ohne Bande ist ok', state({ groups: ['solids', 'stripes'] }), ev(2, [2], false), { turn: 0, code: 'pot' }],
  ['nur gegnerische versenkt → Wechsel', state({ groups: ['solids', 'stripes'] }), ev(2, [12]), { turn: 1, code: 'opp_pot', foul: false }],
  ['eigene + gegnerische → bleibt dran', state({ groups: ['solids', 'stripes'] }), ev(2, [12, 3]), { turn: 0, code: 'pot' }],
  ['Acht zu früh → Niederlage', state({ groups: ['solids', 'stripes'] }), ev(2, [8]), { winner: 1, code: 'eight_early', phase: 'over' }],
];
{
  const cleared = state({ groups: ['solids', 'stripes'] }); for (let i = 1; i <= 7; i++) cleared.balls[i] = null;
  cases.push(['auf der Acht: Acht versenkt → Sieg', cleared, ev(8, [8]), { winner: 0, code: 'eight_win' }]);
  cases.push(['auf der Acht: Acht + Weiße → Niederlage', cleared, ev(8, [8, 0]), { winner: 1, code: 'eight_foul' }]);
  cases.push(['auf der Acht: andere Kugel zuerst → Foul', cleared, ev(12), { turn: 1, code: 'wrong_first' }]);
  cases.push(['auf der Acht: andere zuerst, Acht fällt → Niederlage', cleared, ev(12, [8]), { winner: 1, code: 'eight_foul' }]);
  cases.push(['auf der Acht: Acht verfehlt → Wechsel', cleared, ev(8), { turn: 1, code: 'no_pot' }]);
  const last = state({ groups: ['solids', 'stripes'] }); for (let i = 1; i <= 6; i++) last.balls[i] = null;
  cases.push(['letzte eigene + Acht im selben Stoß → Niederlage', last, ev(7, [7, 8]), { winner: 1, code: 'eight_early' }]);
  // Einstellung „Eigene Kugel zuerst treffen“ aus
  const free = { opts: { guide: true, firstHit: false } };
  cases.push(['Regel aus: fremde Kugel zuerst ist kein Foul', state({ groups: ['solids', 'stripes'], ...free }), ev(12, [3]), { turn: 0, code: 'pot', foul: false }]);
  cases.push(['Regel aus: offener Tisch, 8 zuerst ist kein Foul', state(free), ev(8), { turn: 1, code: 'no_pot', foul: false }]);
  const clearedFree = state({ groups: ['solids', 'stripes'], ...free }); for (let i = 1; i <= 7; i++) clearedFree.balls[i] = null;
  cases.push(['Regel aus: auf der 8 über eine andere Kugel → Sieg', clearedFree, ev(12, [8]), { winner: 0, code: 'eight_win' }]);
  cases.push(['Regel aus: Weiße versenkt bleibt Foul', state(free), ev(3, [0]), { code: 'scratch', foul: true }]);
}
for (const [name, S, e, want] of cases) {
  const r = E.evaluate(S, e);
  const got = { turn: r.turn, groups: r.groups, ballInHand: r.ballInHand, winner: r.winner, phase: r.phase, code: r.last.code, foul: r.last.foul, groupSet: r.last.groupSet };
  for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${name}: ${k} = ${JSON.stringify(got[k])}, erwartet ${JSON.stringify(v)}`);
  n++;
}
ok(E.newGame(0, 1, rand).opts.firstHit === true && E.newGame(0, 1, rand, { firstHit: false, guide: false }).opts.guide === false, 'newGame übernimmt Einstellungen (Standard: beide an)');
// applyShot: Weiße weg, Stoßzähler, Anstoß vorbei
{
  const S = state({ isBreak: true });
  const next = E.applyShot(S, { balls: S.balls.map((b, i) => (i === 0 ? null : b)), events: ev(1, [0]) });
  ok(next.balls[0] === null && next.ballInHand && next.turn === 1 && !next.isBreak && next.shotNo === 4, 'applyShot übernimmt Lage, Zähler und Anstoß-Ende');
}
console.log(`✓ Regeln: ${cases.length} Fälle (Anstoß, Fouls, Gruppen, Zugwechsel, Acht)`);
console.log(`Billard-Engine: ${n} Prüfungen bestanden.`);
