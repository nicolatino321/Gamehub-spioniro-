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

console.log('Turbo Rush finish-line tests: OK');
