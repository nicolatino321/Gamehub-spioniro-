// Spioniro Rush: Logik-Tests ohne Browser (Formeln, Generator, Fairness, Speicher).
//   node scripts/test-rush.mjs            (schnell, ~20 s)
//   node scripts/test-rush.mjs --long     (mehr Seeds und längere Läufe)
import assert from 'node:assert/strict';
import { MODES, distPoints, minTime, speedAt, scoreOf, multAt, WORLD_LEN, TRANS_HALF, VIEW_AHEAD, POWER_MIN_GAP, laneX } from '../games/rush/js/core/const.js';
import { createGenerator, OB } from '../games/rush/js/core/generator.js';
import { makeTrack, createPlayer, step } from '../games/rush/js/core/sim.js';
import { solvable, findPath } from '../games/rush/js/core/validate.js';
import { createRun } from '../games/rush/js/core/run.js';
import { createBot } from '../games/rush/js/core/bot.js';

const LONG = process.argv.includes('--long');
let n = 0;
const ok = (name) => { n++; console.log('  ✓ ' + name); };

console.log('Formeln');
{
  let brute = 0;
  for (let d = 0; d <= 12000; d++) { assert.equal(distPoints(d), brute, 'distPoints ' + d); brute += multAt(d); }
  ok('distPoints = Summe der Multiplikatoren (0–12.000 m)');
  for (const m of Object.keys(MODES)) {
    let t = 0; const step = 0.25;
    for (let d = 0; d < 9000; d += step) t += step / speedAt(m, d + step / 2);
    const exact = minTime(m, 9000);
    assert.ok(Math.abs(t - exact) / exact < 0.002, `minTime ${m}: ${t} vs ${exact}`);
    for (let d = 100; d < 20000; d += 500) assert.ok(minTime(m, d) > minTime(m, d - 100));
  }
  ok('minTime = ∫ 1/v (numerisch), streng wachsend');
  assert.equal(scoreOf({ dist: 1234.9, coins: 10, boostPts: 7 }), distPoints(1234) + 7 + 50);
  ok('scoreOf');
}

console.log('Löser erkennt unmögliche Abschnitte');
{
  const T = obs => makeTrack('normal', obs);
  const cases = {
    wall: [[OB.block(0, 100), OB.block(1, 100), OB.block(2, 100)], false],
    wagons: [[OB.wagon(0, 100, 15), OB.wagon(1, 100, 15), OB.wagon(2, 100, 15)], false],
    wagonsRamp: [[OB.ramp(1, 100), OB.wagon(0, 100, 15), OB.wagon(1, 100, 15), OB.wagon(2, 100, 15)], true],
    lowAll: [[OB.low(0, 100), OB.low(1, 100), OB.low(2, 100)], true],
    highAll: [[OB.high(0, 100), OB.high(1, 100), OB.high(2, 100)], true],
    lowHighTight: [[0, 1, 2].flatMap(l => [OB.low(l, 100), OB.high(l, 101.5, 'gate')]), false],
    beamLanding: [[0, 1, 2].flatMap(l => [OB.low(l, 100), OB.high(l, 101.5)]), true],   // Balken ist begehbar: drüberspringen und obendrauf landen
    gapAll: [[OB.gap(0, 100), OB.gap(1, 100), OB.gap(2, 100)], true],
    voidAll: [[OB.gap(0, 100, 25), OB.gap(1, 100, 25), OB.gap(2, 100, 25)], false],
    trains: [[OB.train(0, 100, 24, 0.6), OB.train(1, 100, 24, 0.6), OB.block(2, 100)], false],
  };
  for (const [k, [obs, want]] of Object.entries(cases)) assert.equal(solvable(T(obs), 80, 140).ok, want, k);
  ok('10 konstruierte Fälle richtig eingestuft');
}

console.log('Physik');
{
  // Springen und in der Luft rutschen (schneller Fall) darf auf freiem Boden nie tödlich sein
  const T = makeTrack('normal', []);
  for (const sjump of [0, 99]) for (let k = 0; k < 60; k++) {
    const P = createPlayer(100, 1); P.sjump = sjump;
    for (let t = 0; t < 140; t++) { step(P, T, 1 / 60, t === 0 ? 'U' : t === k ? 'D' : null); assert.ok(!P.dead, `Tod ohne Hindernis (Rutschen ${k} Ticks nach dem Sprung, sjump=${sjump}): ${P.dead && P.dead.type}`); }
  }
  ok('Sprung + Rutschen in der Luft: kein Tod auf freiem Boden');
}

console.log('Generator');
const seeds = LONG ? [1, 2, 3, 77, 4242, 99991, 123456, 7, 8, 9, 10, 11] : [1, 77, 4242, 99991];
const modes = ['easy', 'normal', 'hard'];
{
  // Determinismus
  const a = createGenerator(555, 'normal'), b = createGenerator(555, 'normal');
  a.ensure(3000); b.ensure(3000);
  const sig = g => g.obs.map(o => `${o.kind}${o.lane}${o.d0.toFixed(3)}`).join(',') + '|' + g.coins.length;
  assert.equal(sig(a), sig(b));
  ok('gleicher Seed → gleiche Strecke');

  for (const mode of modes) for (const seed of seeds) {
    const g = createGenerator(seed, mode);
    g.ensure(LONG ? 12000 : 6000);
    const obs = g.obs;
    // keine Hindernisse in Übergangszonen
    for (const o of obs) {
      const B = Math.round((o.d0 + o.d1) / 2 / WORLD_LEN) * WORLD_LEN;
      if (B > 0) assert.ok(o.d1 < B - TRANS_HALF + 1 || o.d0 > B + TRANS_HALF - 1, `Hindernis im Übergang ${mode}/${seed} @${o.d0}`);
    }
    // keine Überschneidung fester Hindernisse in derselben Spur
    for (let l = 0; l < 3; l++) {
      const L = obs.filter(o => o.lane === l && !o.shift && !o.k && o.kind !== 'ramp' && o.kind !== 'gap').sort((p, q) => p.d0 - q.d0);
      for (let i = 1; i < L.length; i++) assert.ok(L[i].d0 >= L[i - 1].d1 - 0.01 || L[i - 1].d1 - L[i].d0 < 0.05, `Überschneidung ${mode}/${seed} Spur ${l} @${L[i].d0}`);
    }
    // Gegenzüge: Spur ist auf der sichtbaren Anfahrt frei
    for (const t of obs.filter(o => o.k)) {
      const reach = t.d0 + t.k * VIEW_AHEAD / (1 + t.k) + t.L;
      const clash = obs.find(o => o !== t && o.lane === t.lane && !o.shift && o.d0 < reach && o.d1 > t.d0 + 0.5);
      assert.ok(!clash, `Gegenverkehr kreuzt Hindernis ${mode}/${seed} @${t.d0} ↔ ${clash && clash.kind}@${clash && clash.d0}`);
    }
    // Power-up-Abstand
    const pw = g.items.filter(i => i.type !== 'box').map(i => i.d);
    for (let i = 1; i < pw.length; i++) assert.ok(pw[i] - pw[i - 1] >= POWER_MIN_GAP, 'Power-up-Abstand');
    assert.equal(g.G.fallbacks, 0, `Ersatzfolgen ${mode}/${seed}`);
  }
  ok(`${modes.length * seeds.length} Strecken: Übergänge frei, keine Überschneidungen, Gegenzüge frei, Power-up-Abstand`);

  // Jeder erzeugte Abschnitt ist von jeder Startspur lösbar (unabhängige Nachprüfung über die fertige Strecke)
  let checked = 0;
  for (const mode of modes) for (const seed of seeds.slice(0, 2)) {
    const g = createGenerator(seed, mode);
    g.ensure(4000);
    const T = makeTrack(mode, g.obs);
    for (const h of g.G.hist) {
      const r = solvable(T, h.from, h.end);
      assert.ok(r.ok, `unlösbar: ${mode}/${seed} ${h.kind} @${h.d.toFixed(1)} ${JSON.stringify(r)}`);
      checked++;
    }
  }
  ok(`${checked} Abschnitte nachgeprüft: lösbar aus jeder Spur, mit normalem und Super-Sprung`);
}

console.log('Autopilot-Läufe (echte Laufschleife, 60 Hz)');
{
  for (const mode of modes) for (const seed of seeds) {
    const run = createRun({ seed, mode });
    const bot = createBot(run);
    const goal = LONG ? 9000 : 3500;
    let t = 0, maxObs = 0, maxCoins = 0;
    while (!run.R.over && run.dist < goal && t < 1200) {
      run.update(1 / 60, null); t += 1 / 60;
      run.takeEvents(); run.takePicks();
      maxObs = Math.max(maxObs, run.gen.obs.length); maxCoins = Math.max(maxCoins, run.gen.coins.length);
    }
    const r = run.result();
    assert.ok(!run.R.over, `Autopilot verunglückt: ${mode}/${seed} bei ${r.dist} m (${r.crash})`);
    assert.ok(maxObs < 140 && maxCoins < 500, `Speicher wächst: obs ${maxObs}, coins ${maxCoins}`);
    // Server-Deckel halten
    assert.ok(r.coins <= Math.floor(r.dist * 0.75) + 100, 'Münzdeckel');
    assert.ok(r.powerCount <= Math.floor(r.dist / 160) + 3, 'Power-up-Deckel');
    assert.ok(r.time >= minTime(mode, r.dist) * 0.96 - 3, 'Mindestzeit');
    assert.equal(r.score, scoreOf({ dist: r.dist, coins: r.coins, boostPts: r.boostPts }), 'Punktzahl reproduzierbar');
  }
  ok(`${modes.length * seeds.length} Läufe ohne Unfall, Listen bleiben klein, Server-Deckel eingehalten`);
}

console.log(`\n${n} Prüfungen bestanden.`);
