import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { frame, crossedForward } = require('../games/turborush/finish-line.js');

const start = { pos: { x: 0, z: 0 }, dir: { x: 0, z: 1 } };
const line = frame(start, null);

assert.equal(crossedForward(line, { x: 0, z: -1 }, { x: 0, z: 1 }, 10), true);
assert.equal(crossedForward(line, { x: 0, z: 1 }, { x: 0, z: -1 }, 10), false);
assert.equal(crossedForward(line, { x: 11, z: -1 }, { x: 11, z: 1 }, 10), false);
assert.equal(crossedForward(line, { x: 0, z: -20 }, { x: 0, z: -15 }, 10), false);

console.log('Turbo Rush finish-line tests: OK');
