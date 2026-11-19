/**
 * race.js – Turbo-Rush-Rennablauf (rein, Node-testbar): Zeitfahren im
 * Trackmania-Stil.
 *
 *  - Alle starten am selben Punkt; andere Fahrer (Online) sind Geister ohne
 *    Kollision – es zählt nur die eigene Zeit.
 *  - Checkpoints gleichmäßig über die Runde verteilt; Ziel = Start/Ziel-Linie.
 *    Fortschritt über v.dist (stetig, kann nicht abgekürzt werden).
 *  - Zwischenzeiten an jedem Checkpoint, Rundenzeiten, Endzeit in ms.
 *  - Zurücksetzen (respawn) an den letzten Checkpoint: stehend, die Uhr läuft weiter.
 *  - Neustart erledigt main.js (neues Rennobjekt, gleiche Welt).
 */
import { createVehicle, placeOnGrid, stepVehicle, DT } from './physics/vehicle.js';
import { deriveSpec } from './physics/cars.js';
import { clamp, wrapS } from './core/util.js';

export const COUNTDOWN = 3.0;
export const START_S_BACK = 9;   // Startpunkt so weit vor der Ziellinie

/** Checkpoint-Positionen (Bogenlänge) innerhalb einer Runde, ohne Ziellinie. */
export function checkpointsFor(track) {
  const count = clamp(Math.round(track.L / 230), 4, 9);
  const list = [];
  for (let k = 1; k < count; k++) list.push(track.L * k / count);
  return list;
}

/** Alle Zielmarken eines Laufs als Distanz (dist) vom Start, inkl. Rundenenden. */
export function raceTargets(track, laps) {
  const cps = checkpointsFor(track);
  const out = [];
  for (let l = 0; l < laps; l++) {
    for (const s of cps) out.push({ dist: l * track.L + s, lap: l, lapEnd: false, s });
    out.push({ dist: (l + 1) * track.L, lap: l, lapEnd: true, s: 0 });
  }
  return out;
}

/**
 * createRace({ track, laps, entrants:[{id,name,color,owned}], localId, fx })
 * entrants mit owned=true werden hier simuliert (nur der lokale Fahrer),
 * die übrigen bekommen ihren Zustand von außen (Netz/Geist).
 */
export function createRace({ track, laps = null, entrants, localId = null, fx = () => {} }) {
  laps = laps || track.laps;
  const targets = raceTargets(track, laps);
  const race = {
    track, laps, targets, t: -COUNTDOWN, phase: 'countdown', DT,
    racers: [], byId: new Map(), localId, cps: checkpointsFor(track),
  };
  for (const e of entrants) {
    const v = createVehicle(track, deriveSpec('racer', track.difficulty), { id: e.id });
    placeOnGrid(v, track.L - START_S_BACK, 0);
    v.dist = -START_S_BACK;
    const r = {
      id: e.id, name: e.name, color: e.color, owned: !!e.owned, human: true, v,
      next: 0, times: [], lapTimes: [], finished: false, finishT: 0, rank: 1, lastTarget: null, respawns: 0,
    };
    race.racers.push(r);
    race.byId.set(r.id, r);
  }
  race.local = localId ? race.byId.get(localId) : null;

  /** Stehend an den letzten Checkpoint (oder an den Start) zurück, Uhr läuft weiter. */
  function respawn(r) {
    const v = r.v;
    const tgt = r.lastTarget;
    const dist = tgt ? tgt.dist : -START_S_BACK;
    const s = wrapS(tgt ? tgt.s : track.L - START_S_BACK, track.L);
    placeOnGrid(v, s, 0);
    v.dist = dist;
    v.lap = Math.max(1, Math.floor(v.dist / track.L) + 1);
    v.invulnT = 0.8;
    r.respawns++;
    fx({ type: 'respawn', racer: r });
  }

  function checkTargets(r) {
    const v = r.v;
    while (r.next < targets.length && v.dist >= targets[r.next].dist) {
      const tg = targets[r.next];
      const time = race.t;
      r.times.push(time);
      r.lastTarget = tg;
      if (tg.lapEnd) {
        const prevEnd = r.lapTimes.reduce((a, b) => a + b, 0);
        r.lapTimes.push(time - prevEnd);
      }
      r.next++;
      if (r.next >= targets.length) {
        r.finished = true; r.finishT = time; v.finishedCoast = true;
        fx({ type: 'finish', racer: r, time });
      } else fx({ type: tg.lapEnd ? 'lap' : 'cp', racer: r, index: r.next - 1, time, lap: tg.lap + 2 });
    }
  }

  race.respawn = id => { const r = race.byId.get(id); if (r && !r.finished && race.phase === 'race') respawn(r); };

  race.step = (dt, input) => {
    race.t += dt;
    if (race.phase === 'countdown') {
      if (race.t >= 0) { race.phase = 'race'; fx({ type: 'go' }); }
      else {
        // Vor dem Start: Autos stehen (Motor darf aufheulen)
        for (const r of race.racers) if (r.owned) { r.v.prev.x = r.v.x; r.v.prev.y = r.v.y; r.v.prev.z = r.v.z; r.v.prev.yaw = r.v.yaw; }
        return;
      }
    }
    for (const r of race.racers) {
      if (!r.owned) continue;
      const inp = input || {};
      if (inp.respawn && !r.finished) { respawn(r); continue; }
      stepVehicle(r.v, { throttle: inp.throttle, steer: inp.steer, analog: inp.analog, drift: false, reset: false }, dt);
      if (!r.finished) checkTargets(r);
    }
    rank();
  };

  /** Platzierung: Ziel vor Strecke; im Ziel nach Zeit, sonst nach Fortschritt. */
  function rank() {
    const list = race.racers.slice().sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished) return a.finishT - b.finishT;
      return b.v.dist - a.v.dist;
    });
    list.forEach((r, k) => { r.rank = k + 1; });
    race.standings = list;
  }

  race.markFinished = (id, time) => {
    const r = race.byId.get(id);
    if (!r || r.finished) return;
    r.finished = true; r.finishT = time;
    rank();
  };

  race.results = () => race.racers.slice().sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return a.finishT - b.finishT;
    return b.v.dist - a.v.dist;
  }).map((r, k) => ({ id: r.id, name: r.name, color: r.color, rank: k + 1, time: r.finished ? r.finishT : null, finished: r.finished }));

  rank();
  return race;
}
