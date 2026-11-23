/**
 * race.js – Rennablauf (rein, Node-testbar): Startaufstellung, Countdown mit
 * Raketenstart, Simulation aller eigenen Autos (Spieler + Bots), Kollisionen,
 * Items, Runden, Platzierungen und Zieleinlauf.
 *
 * „Eigene“ Autos (owned) werden hier simuliert. Fremde Autos (Mehrspieler)
 * bekommen ihren Zustand vom Netzwerk und werden nur für Kollision/Items
 * gelesen.
 */
import { createVehicle, placeOnGrid, stepVehicle, collideCars, addBoost, DT } from './physics/vehicle.js';
import { deriveSpec } from './physics/cars.js';
import { prepareAI, createDriver, driveAI, makePersonality } from './physics/ai.js';
import { createItemSystem } from './items/itemSystem.js';
import { clamp, mulberry32 } from './core/util.js';

export const COUNTDOWN = 3.6;
export const ROCKET_WIN = [-1.1, -0.12];   // Gas-Zeitpunkt (s vor dem Start) für den Raketenstart
const BOT_SKILL = [0.8, 0.88, 0.94, 0.985];

export function gridSlot(track, k) {
  const row = Math.floor(k / 2), side = k % 2 ? 1 : -1;
  const s = track.L - 9 - row * 7.5;
  const f = track.frameAt(s);
  return { s, d: side * f.halfW * 0.36 + (row % 2 ? 0.6 : -0.6) * side };
}

export function createRace({ track, entrants, itemsMode = 'normal', seed = 1, emit = () => {}, fx = () => {}, localId = null, laps = null }) {
  const rng = mulberry32(seed ^ 0x5bd1e995);
  const plan = prepareAI(track);
  const race = {
    track, plan, laps: laps || track.laps, t: -COUNTDOWN, phase: 'countdown',
    racers: [], byId: new Map(), localId, finishOrder: 0, firstFinishT: null,
    rocket: { pressedAt: null, result: null },
  };
  race.items = createItemSystem(track, { mode: itemsMode, rng, emit, fx });

  entrants.forEach((e, k) => {
    const v = createVehicle(track, deriveSpec(e.type, track.difficulty), { id: e.id });
    const slot = gridSlot(track, k);
    placeOnGrid(v, slot.s, slot.d);
    const r = {
      id: e.id, name: e.name, type: e.type, color: e.color, bot: !!e.bot, human: !e.bot,
      owned: !!e.owned, v, rank: k + 1, finished: false, finishT: 0, item: null, itemHeld: 0,
      slot: k, lapShown: 1, avatar: e.avatar || '',
    };
    if (r.bot && r.owned) {
      const base = BOT_SKILL[track.difficulty] ?? 0.9;
      const skill = clamp(base + (rng() - 0.5) * 0.08 - k * 0.004, 0.7, 1);
      const drng = mulberry32(seed + k * 977);
      const personality = makePersonality(drng, k);
      r.driver = createDriver(track, plan, v, { skill, rng: drng, personality });
      r.style = personality.style;
      // Höchsttempo streut je Fahrer leicht (manche stark auf der Geraden, andere in Kurven)
      v.speedMul = (0.955 + skill * 0.045) * (0.985 + drng() * 0.03);
    }
    race.racers.push(r);
    race.byId.set(r.id, r);
  });
  race.local = localId ? race.byId.get(localId) : null;

  function rubberBand() {
    // Bots bleiben in Reichweite der Menschen, ohne dass Können bedeutungslos wird
    let ref = null;
    for (const r of race.racers) if (r.human && !r.finished && (!ref || r.v.dist > ref.v.dist)) ref = r;
    if (!ref) return;
    const strength = [1.3, 1, 0.75, 0.5][track.difficulty] ?? 1;
    for (const r of race.racers) {
      if (!r.bot || !r.owned) continue;
      const gap = r.v.dist - ref.v.dist;
      let m = 1;
      if (gap > 50) m = 1 - Math.min(0.07, (gap - 50) / 900) * strength;
      else if (gap < -70) m = 1 + Math.min(0.06, (-gap - 70) / 1100) * strength;
      r.v.rubber += (m - r.v.rubber) * 0.02;
    }
  }

  function updateRanks() {
    const list = race.racers.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishT - b.finishT;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.v.dist - a.v.dist;
    });
    list.forEach((r, i) => { r.rank = i + 1; });
    race.standings = list;
  }

  function finishRacer(r, time) {
    if (r.finished) return;
    r.finished = true; r.finishT = time; r.v.finished = true;
    race.finishOrder++;
    if (race.firstFinishT == null) race.firstFinishT = time;
    // Nach dem Ziel übernimmt der Autopilot (Ehrenrunde)
    if (r.owned) {
      if (!r.driver) r.driver = createDriver(track, plan, r.v, { skill: 0.85, rng: mulberry32(seed + 31) });
      r.v.speedMul = 0.8;
      r.item = null;
    }
    fx({ type: 'finish', racer: r, time });
    if (r.owned) emit('finish', { id: r.id, time });
  }
  race.markFinished = (id, time) => { const r = race.byId.get(id); if (r) finishRacer(r, time); updateRanks(); };

  const worldForAI = { cars: [], hazards: [] };

  race.step = function (dt, input) {
    // Countdown
    if (race.phase === 'countdown') {
      race.t += dt;
      // Raketenstart: zählt nur echtes Gasgeben (Auto-Gas am Handy würde sonst schon beim ersten Bild „Frühstart“ auslösen)
      const gasOn = input ? (input.rocketGas != null ? !!input.rocketGas : input.throttle > 0.5) : false;
      if (gasOn && race.rocket.pressedAt == null) race.rocket.pressedAt = race.t;
      if (!gasOn && race.rocket.pressedAt != null && race.t < -0.1) race.rocket.pressedAt = null;
      if (race.t >= 0) {
        race.phase = 'race';
        const pa = race.rocket.pressedAt;
        if (race.local) {
          // Fenster = solange die „1“ zu sehen ist (t ∈ (−1, 0]), mit etwas Spielraum vorne; Gas schon bei „3“ gehalten = Frühstart
          if (pa != null && pa >= ROCKET_WIN[0] && pa <= ROCKET_WIN[1]) { addBoost(race.local.v, 0.38, 1.3, 'rocket'); race.rocket.result = 'rocket'; }
          else if (pa != null && pa < -1.9) { race.local.v.spinT = 0.9; race.local.v.spinDur = 0; race.rocket.result = 'stall'; fx({ type: 'stall' }); }
          else if (pa != null) race.rocket.result = pa < ROCKET_WIN[0] ? 'early' : 'late';
        }
        for (const r of race.racers) if (r.bot && r.owned && rng() < (r.driver?.p?.rocket ?? 0.45)) addBoost(r.v, 0.3, 0.9, 'rocket');
        fx({ type: 'go' });
      }
      return;
    }
    race.t += dt;
    worldForAI.cars = race.racers.map(r => r.v);
    worldForAI.hazards = race.items.hazardsFor();

    for (const r of race.racers) {
      if (!r.owned) continue;
      let inp;
      if (r.driver && (r.bot || r.finished)) {
        inp = driveAI(r.driver, dt, worldForAI);
        if (r.bot && !r.finished) race.items.botThink(race, r, r.driver, dt);
      } else {
        inp = input || {};
        if (inp.useItem && r.item) race.items.useItem(race, r, !!inp.itemBack);
      }
      stepVehicle(r.v, inp, dt);
      if (!r.finished && r.v.dist >= race.laps * track.L) finishRacer(r, race.t);
      if (r.v.lap > r.lapShown && !r.finished) { r.lapShown = r.v.lap; fx({ type: 'lap', racer: r, lap: r.v.lap }); }
    }
    // Kollisionen Auto ↔ Auto
    const rs = race.racers;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.owned && b.owned) collideCars(a.v, b.v);
        else if (a.owned) collideCars(a.v, b.v, true);
        else if (b.owned) collideCars(b.v, a.v, true);
      }
    }
    race.items.step(dt, race);
    rubberBand();
    updateRanks();
  };

  /** Platzierungen für den Ergebnisbildschirm (unfertige Autos: Zeit geschätzt). */
  race.results = function () {
    updateRanks();
    return race.standings.map(r => {
      let time = r.finishT, est = false;
      if (!r.finished) {
        const left = race.laps * track.L - r.v.dist;
        const avg = Math.max(12, r.v.dist / Math.max(1, race.t));
        time = race.t + left / avg; est = true;
      }
      return { id: r.id, name: r.name, type: r.type, color: r.color, bot: r.bot, rank: r.rank, time, est, avatar: r.avatar };
    }).sort((a, b) => a.time - b.time).map((x, i) => ({ ...x, rank: i + 1 }));
  };

  updateRanks();
  race.DT = DT;
  return race;
}
