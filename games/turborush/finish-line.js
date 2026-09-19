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
    if (!(a.side < -0.02 && b.side >= 0)) return false;
    const span = b.side - a.side;
    const t = span > 1e-8 ? Math.max(0, Math.min(1, -a.side / span)) : 1;
    const crossingLateral = a.lateral + (b.lateral - a.lateral) * t;
    return Math.abs(crossingLateral) <= halfWidth;
  }

  function reachedCheckpoint(line, previous, current, halfWidth, radius) {
    if (!line || !previous || !current) return false;
    const moveX = current.x - previous.x;
    const moveZ = current.z - previous.z;
    // Checkpoints count only in track direction. Reversing across one must not
    // accidentally advance the lap state.
    if (moveX * line.tx + moveZ * line.tz <= 0.001) return false;
    if (crossedForward(line, previous, current, halfWidth)) return true;

    // Swept-circle fallback catches a checkpoint even when one slow frame
    // jumps completely across its trigger area.
    const segLen2 = moveX * moveX + moveZ * moveZ;
    const toX = line.x - previous.x;
    const toZ = line.z - previous.z;
    const t = segLen2 > 1e-8 ? Math.max(0, Math.min(1, (toX * moveX + toZ * moveZ) / segLen2)) : 0;
    const nearX = previous.x + moveX * t;
    const nearZ = previous.z + moveZ * t;
    const near = sample(line, nearX, nearZ);
    const triggerRadius = Math.max(4, Number(radius) || 24);
    return near.side * near.side + near.lateral * near.lateral <= triggerRadius * triggerRadius
      && Math.abs(near.lateral) <= halfWidth;
  }

  return { frame, sample, crossedForward, reachedCheckpoint };
});
