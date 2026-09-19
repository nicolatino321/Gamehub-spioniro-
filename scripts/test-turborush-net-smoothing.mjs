import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sample } = require('../games/turborush/net-smoothing.js');

const reverseSingle = sample([{ t: 1000, x: 0, z: 0, yaw: 0, speed: -10 }], 1100, 140);
assert.ok(reverseSingle.z < -0.9, 'Signed speed muss einen Rückwärtsfahrer entgegen der Blickrichtung vorhersagen');

const reverseSamples = [
  { t: 1000, x: 0, z: 0, yaw: 0, speed: -10 },
  { t: 1100, x: 0, z: -1, yaw: 0, speed: -10 },
];
const reversePredicted = sample(reverseSamples, 1200, 140);
assert.ok(reversePredicted.z < -1.9, 'Positionsdelta muss auch rückwärts extrapoliert werden');

const interpolated = sample(reverseSamples, 1050, 140);
assert.ok(interpolated.z < -0.4 && interpolated.z > -0.6, 'Rückwärtsbewegung muss zwischen Samples geglättet werden');

const forward = sample([{ t: 1000, x: 0, z: 0, yaw: 0, speed: 10 }], 1100, 140);
assert.ok(forward.z > 0.9, 'Vorwärts-Prediction darf nicht regressieren');

const steady = [
  { t: 1000, x: 0, z: 0, yaw: 0, speed: 10 },
  { t: 1100, x: 1, z: 0, yaw: 0.1, speed: 10 },
  { t: 1200, x: 2, z: 0, yaw: 0.2, speed: 10 },
  { t: 1300, x: 3, z: 0, yaw: 0.3, speed: 10 },
];
const beforeBoundary = sample(steady, 1190, 140);
const atBoundary = sample(steady, 1200, 140);
const afterBoundary = sample(steady, 1210, 140);
assert.ok(atBoundary.x - beforeBoundary.x > 0.07, 'Interpolation darf vor einem Netzwerksample nicht künstlich abbremsen');
assert.ok(afterBoundary.x - atBoundary.x > 0.07, 'Interpolation darf nach einem Netzwerksample nicht künstlich neu anfahren');

const turningPrediction = sample(steady.slice(0, 3), 1300, 140);
assert.ok(turningPrediction.yaw > 0.27, 'Prediction muss die aktuelle Drehbewegung weich fortsetzen');

console.log('Turbo Rush net-smoothing tests: OK');
