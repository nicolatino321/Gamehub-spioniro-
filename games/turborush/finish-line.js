/** Reine Start-/Ziellinien-Geometrie, im Browser und in Node testbar. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TurboFinishLine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function frame(start, next) {
    if (!start || !start.pos) return null;
    const dir = start.dir || (next && next.pos ? {
      x: next.pos.x - start.pos.x,
      z: next.pos.z - start.pos.z,
    } : null);
    if (!dir) return null;
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-8) return null;
    const tx = dir.x / len;
    const tz = dir.z / len;
    return { x: start.pos.x, z: start.pos.z, tx, tz, nx: -tz, nz: tx };
  }

  function sample(line, x, z) {
    const dx = x - line.x;
    const dz = z - line.z;
    return {
      side: dx * line.tx + dz * line.tz,
      lateral: dx * line.nx + dz * line.nz,
    };
  }

  function crossedForward(line, previous, current, halfWidth) {
    if (!line || !previous || !current) return false;
    const a = sample(line, previous.x, previous.z);
    const b = sample(line, current.x, current.z);
    return a.side < -0.02 && b.side >= 0 && Math.abs(b.lateral) <= halfWidth;
  }

  return { frame, sample, crossedForward };
});
