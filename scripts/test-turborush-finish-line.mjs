import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { frame, crossedForward, reachedCheckpoint } = require('../games/turborush/finish-line.js');

const start = { pos: { x: 0, z: 0 }, dir: { x: 0, z: 1 } };
const line = frame(start, null);

assert.equal(crossedForward(line, { x: 0, z: -1 }, { x: 0, z: 1 }, 10), true);
assert.equal(crossedForward(line, { x: 0, z: 1 }, { x: 0, z: -1 }, 10), false);
assert.equal(crossedForward(line, { x: 11, z: -1 }, { x: 11, z: 1 }, 10), false);
assert.equal(crossedForward(line, { x: 0, z: -20 }, { x: 0, z: -15 }, 10), false);
assert.equal(crossedForward(line, { x: 20, z: -2 }, { x: 0, z: 2 }, 10), true, 'Lateralwert muss am Schnittpunkt geprüft werden');

assert.equal(reachedCheckpoint(line, { x: 0, z: -40 }, { x: 0, z: 40 }, 14, 26), true, 'Großer Frame-Sprung darf Checkpoint nicht überspringen');
assert.equal(reachedCheckpoint(line, { x: 0, z: 4 }, { x: 0, z: -4 }, 14, 26), false, 'Rückwärts darf Checkpoint nicht zählen');
assert.equal(reachedCheckpoint(line, { x: 20, z: -4 }, { x: 20, z: 4 }, 14, 26), false, 'Außerhalb der breiten Checkpoint-Fläche darf nicht zählen');

// Integrationstest für die echte Rundenlogik: Alle Tore werden bewusst am
// äußeren Fahrbahnrand (18 m seitlich) und mit einem kurzzeitig auf 0 gesetzten
// Speed überquert. Nach exakt drei physischen Runden muss das Rennen beendet
// sein; die dritte Runde darf nicht erst beim vierten Umlauf zählen.
globalThis.window = globalThis;
globalThis.document = { getElementById: () => null, documentElement: {} };
class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { return this.set(v.x, v.y, v.z); }
  lerp(v, t) {
    this.x += (v.x - this.x) * t;
    this.y += (v.y - this.y) * t;
    this.z += (v.z - this.z) * t;
    return this;
  }
}
globalThis.THREE = { Vector3 };
require('../games/turborush/race.js');

const waypoints = [0, 100, 200, 300].map(z => ({
  pos: { x: 0, z },
  dir: { x: 0, z: 1 },
  width: 18,
  flags: { checkpoint: true, startLine: z === 0 },
}));
const car = {
  state: {
    x: 18, y: 0.4, z: -1, yaw: 0, speed: 0,
    name: 'Randfahrer', colorIdx: 0, lap: 1, wpIdx: 0, rank: 1,
    hasFinished: false, finishTime: null,
  },
  root: { visible: true, traverse() {} },
};
const camera = { position: new Vector3(), lookAt() {} };
const race = globalThis.RaceManager.create(
  {}, camera, { waypoints, roadWidth: 18, laps: 3 }, car, null, null,
);
race.start([car], null);

function moveTo(z) {
  car.state.z = z;
  race.update(1 / 60);
}

// Starttor aktiviert Runde 1.
moveTo(1);
for (let lap = 1; lap <= 3; lap++) {
  for (const checkpointZ of [100, 200, 300]) {
    moveTo(checkpointZ - 1);
    moveTo(checkpointZ + 1);
  }
  moveTo(-1);
  moveTo(1);
  if (lap < 3) assert.equal(car.state.hasFinished, false, `Runde ${lap} beendet das Rennen zu früh`);
}
assert.equal(car.state.hasFinished, true, 'Dritte Runde muss beim dritten Zieleinlauf zählen');
assert.equal(race.getResults()[0].finished, true);

console.log('Turbo Rush finish-line tests: OK');
