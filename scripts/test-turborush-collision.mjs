import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { circleVsWallSegment } = require('../games/turborush/collision.js');

const wall = {
  ax: 0, az: 0,
  bx: 10, bz: 0,
  nx: 0, nz: 1,
};

const face = circleVsWallSegment(5, 0.5, 1, wall);
assert.equal(face?.kind, 'face');
assert.ok(Math.abs(face.push - 0.5) < 1e-9);

// Regression: Die alte Halbebenen-Pruefung kollidierte hier trotz 2.06 m
// Abstand zum sichtbaren Segmentende (der unsichtbare Kurven-Keil).
assert.equal(circleVsWallSegment(12, 0.5, 1, wall), null);

const cap = circleVsWallSegment(10.5, 0.5, 1, wall);
assert.equal(cap?.kind, 'cap');
assert.ok(cap.push > 0 && cap.push < 1);

// Die Segmentflaeche bleibt einseitig, damit ein schneller Schritt die Wand
// nicht komplett ueberspringen kann.
const crossed = circleVsWallSegment(5, -2, 1, wall);
assert.equal(crossed?.kind, 'face');
assert.ok(Math.abs(crossed.push - 3) < 1e-9);

assert.equal(circleVsWallSegment(5, 1.01, 1, wall), null);

console.log('Turbo Rush collision tests: OK');
