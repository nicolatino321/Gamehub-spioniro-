/**
 * run.js – ein Lauf von Spioniro Rush ohne Grafik: Spieler, Strecke, Münzen, Power-ups, Punkte,
 * Statistik und Ereignisse. main.js ruft update(dt, aktion) auf und zeichnet den Zustand.
 * Feste Physik-Schrittweite (1/60 s, wie der Löser) → gleiches Verhalten bei 30 und 144 fps.
 */
import { createGenerator } from './generator.js';
import { createPlayer, step } from './sim.js';
import {
  POWER, speedAt, multAt, distPoints, scoreOf, COIN_PTS, P_H, P_H_SLIDE, JET_Y, laneX, VIEW_AHEAD,
} from './const.js';
import { namespaced, irange } from '../../../minigolf/js/core/rng.js';

const FIXED = 1 / 60;                                 // = Schrittweite des Lösers (validate.js)

export function createRun({ seed, mode = 'normal' }) {
  const gen = createGenerator(seed, mode);
  const P = createPlayer(0, 1);
  const boxRng = namespaced(seed, 'box');
  const R = {
    seed, mode, gen, P, t: 0, acc: 0, over: false, crash: null,
    coins: 0, boostPts: 0, powerCount: 0, boxes: 0, boxCoins: 0, meter: 0,
    power: { magnet: 0, boost: 0 },
    sky: [],                                            // Jetpack-Münzen (dynamisch)
    stats: { jumps: 0, slides: 0, lanes: 0, dodged: 0, close: 0, stumbles: 0, shieldSaves: 0, maxMult: 1, worlds: 1, powers: {}, coinStreak: 0, bestStreak: 0, rooftop: 0, cleanDist: 0 },
    cleanFrom: 0,
    ev: [], pick: [],                                   // Ereignisse + eingesammelte Dinge (für Effekte)
    lastWorld: 'city', passIdx: 0, inq: [],
  };
  gen.ensure(VIEW_AHEAD + 60);

  function score() { return scoreOf({ dist: P.d, coins: R.coins, boostPts: R.boostPts }); }

  function collect(list, h) {
    const cy = P.y + h * 0.5;
    const mag = R.power.magnet > 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.d > P.d + (mag ? 11 : 1.3)) break;
      if (c.taken || c.d < P.d - 1.2) continue;
      const near = Math.abs(c.d - P.d) < 0.95 && Math.abs(c.x - P.x) < 0.95 && Math.abs(c.y - cy) < 1.25;
      const pulled = mag && Math.abs(c.y - cy) < 4.5 && c.d > P.d - 1;
      if (near || pulled) {
        c.taken = true; R.coins++;
        R.stats.coinStreak++; if (R.stats.coinStreak > R.stats.bestStreak) R.stats.bestStreak = R.stats.coinStreak;
        R.pick.push({ t: 'coin', c, mag: !near });
      }
    }
  }

  function grab(it) {
    it.taken = true;
    if (it.type === 'box') {
      R.boxes++; const v = 20 + irange(boxRng, 0, 8) * 15; R.boxCoins += v;
      R.pick.push({ t: 'box', c: it, v }); R.ev.push('box');
      return;
    }
    const def = POWER[it.type];
    R.powerCount++;
    R.stats.powers[it.type] = (R.stats.powers[it.type] || 0) + 1;
    if (it.type === 'magnet') R.power.magnet = def.dur;
    else if (it.type === 'boost') R.power.boost = def.dur;
    else if (it.type === 'shield') P.shield = def.dur;
    else if (it.type === 'superjump') P.sjump = def.dur;
    else if (it.type === 'jetpack') { P.jet = def.dur; P.slide = 0; P.ground = false; P.vy = 0; spawnSky(def.dur); }
    R.pick.push({ t: 'power', c: it, type: it.type }); R.ev.push('power:' + it.type);
  }

  function spawnSky(dur) {
    // Münzbahn in der Luft, wechselt gelegentlich die Spur
    const r = namespaced(R.seed, 'sky' + R.powerCount);
    let lane = P.lane, d = P.d + 14;
    const end = P.d + speedAt(mode, P.d) * (dur - 0.6);
    R.sky = R.sky.filter(c => !c.taken && c.d > P.d);
    while (d < end) {
      R.sky.push({ d, x: laneX(lane), y: JET_Y + 0.75, taken: false });
      d += 2.6;
      if (r() < 0.06) lane = Math.max(0, Math.min(2, lane + (r() < 0.5 ? -1 : 1)));
    }
  }

  function tick(dt, act) {
    const prevD = P.d;
    step(P, gen.track, dt, act);
    for (const e of P.ev) {
      R.ev.push(e);
      if (e === 'stumble') { R.stats.stumbles++; R.cleanFrom = P.d; R.stats.coinStreak = 0; }
      else if (e === 'shieldBreak') R.stats.shieldSaves++;
    }
    P.ev.length = 0;
    const clean = P.d - R.cleanFrom; if (clean > R.stats.cleanDist) R.stats.cleanDist = clean;
    if (P.dead) {
      R.over = true; R.crash = P.dead;
      return;
    }
    // Booster: zusätzliche Punkte je vollem Meter (gleich wie distPoints, nur doppelt)
    const m0 = Math.floor(prevD), m1 = Math.floor(P.d);
    for (let m = m0; m < m1; m++) if (R.power.boost > 0) R.boostPts += multAt(m);
    if (R.power.magnet > 0) R.power.magnet = Math.max(0, R.power.magnet - dt);
    if (R.power.boost > 0) R.power.boost = Math.max(0, R.power.boost - dt);
    if (P.shield > 0) { P.shield = Math.max(0, P.shield - dt); }

    const h = P.slide > 0 ? P_H_SLIDE : P_H;
    collect(gen.coins, h);
    if (R.sky.length) { collect(R.sky, h); if (R.sky.length > 120) R.sky = R.sky.filter(c => !c.taken && c.d > P.d - 2); }
    for (const it of gen.items) {
      if (it.d > P.d + 1.2) break;
      if (it.taken || it.d < P.d - 1.2) continue;
      if (Math.abs(it.d - P.d) < 1.05 && Math.abs(it.x - P.x) < 1.0 && Math.abs(it.y - (P.y + h * 0.5)) < 1.4) grab(it);
    }
  }

  function passObstacles() {
    // Gezählt wird jedes Hindernis, das hinter dem Spieler liegt (für Missionen: „weiche aus“)
    const list = gen.obs;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.d0 > P.d) break;
      if (o.passed || o.d1 > P.d - 0.5 || o.kind === 'ramp') continue;
      o.passed = true;
      if (o.broken) continue;
      R.stats.dodged++;
      const dx = Math.abs(P.x - laneX(o.lane));
      if ((o.kind === 'train' || o.kind === 'wagon' || o.kind === 'block') && dx < 2.6 && dx > 1.5 && P.y < 1) { R.stats.close++; R.ev.push('close'); }
      if (o.kind === 'low' && dx < 0.6 && P.y > 0.5) R.ev.push('cleared');
      if (o.kind === 'high' && dx < 0.6 && P.slide > 0) R.ev.push('cleared');
    }
  }

  // Darstellung: zwischen den letzten beiden Physikschritten interpolieren (sonst ruckelt das Bild bei
  // 120/144 Hz oder schwankender Bildrate, weil die Welt nur in 1/60-s-Sprüngen vorrückt)
  const prev = { d: P.d, x: P.x, y: P.y };
  const view = { d: P.d, x: P.x, y: P.y };
  function updateView() {
    if (R.over) { view.d = P.d; view.x = P.x; view.y = P.y; prev.d = P.d; prev.x = P.x; prev.y = P.y; return; }
    const a = Math.max(0, Math.min(1, R.acc / FIXED));
    view.d = prev.d + (P.d - prev.d) * a;
    view.x = prev.x + (P.x - prev.x) * a;
    view.y = prev.y + (P.y - prev.y) * a;
  }

  return {
    R, P, gen, mode, seed, view,
    get score() { return score(); },
    get dist() { return P.d; },
    get speed() { return R.over ? 0 : speedAt(mode, P.d); },
    get mult() { return multAt(P.d); },
    /** Zeitschritt; act = Eingabe dieses Frames (oder null). */
    update(dt, act) {
      if (R.over) { updateView(); return; }
      dt = Math.min(dt, 0.1);
      R.acc += dt; R.t += dt;
      // Eingaben warten in einer kleinen Schlange: je Physikschritt höchstens eine (nichts geht verloren,
      // auch wenn bei 120/144 Hz in einem Bild kein Schritt fällig ist)
      if (act) { R.inq.push(act); if (R.inq.length > 4) R.inq.shift(); }
      while (R.acc >= FIXED && !R.over) {
        let a = R.inq.length ? R.inq.shift() : null;
        if (R.auto) a = R.auto() || a;               // Autopilot (bot.js) im Takt der Physik
        prev.d = P.d; prev.x = P.x; prev.y = P.y;
        tick(FIXED, a);
        R.acc -= FIXED;
      }
      updateView();
      passObstacles();
      const m = multAt(P.d); if (m > R.stats.maxMult) { R.stats.maxMult = m; R.ev.push('mult'); }
      const w = gen.worldAt(P.d).id;
      if (w !== R.lastWorld) { R.lastWorld = w; R.stats.worlds++; R.ev.push('world:' + w); }
      if (P.y > 2.6 && P.ground) R.stats.rooftop += dt;
      if (Math.floor(P.d / 20) !== Math.floor((P.d - 1) / 20)) { gen.ensure(P.d + VIEW_AHEAD + 60); gen.prune(P.d - 30); }
      R.stats.jumps = P.jumps; R.stats.slides = P.slides; R.stats.lanes = P.lanes;
    },
    /** Ergebnis für Server/Statistik. */
    result() {
      return {
        mode, seed, dist: Math.floor(P.d), coins: R.coins, boostPts: R.boostPts, powerCount: R.powerCount,
        score: score(), distPts: distPoints(P.d), coinPts: R.coins * COIN_PTS, boxes: R.boxes, boxCoins: R.boxCoins,
        time: R.t, crash: R.crash && R.crash.type, stats: { ...R.stats },
      };
    },
    takeEvents() { const e = R.ev; R.ev = []; return e; },
    takePicks() { const p = R.pick; R.pick = []; return p; },
  };
}
