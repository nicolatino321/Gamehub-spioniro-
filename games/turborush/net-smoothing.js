/** Pure position interpolation/prediction shared by multiplayer and Seed Lab. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TurboNetSmoothing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const smoothstep = value => value * value * (3 - 2 * value);

  function lerpAngle(a, b, t) {
    let delta = (b || 0) - (a || 0);
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return (a || 0) + delta * t;
  }

  function sample(buffer, targetTime, predictMs = 140) {
    if (!Array.isArray(buffer) || !buffer.length) return null;
    const target = Number(targetTime) || 0;
    let a = buffer[0];
    let b = buffer[buffer.length - 1];
    for (let i = 0; i < buffer.length - 1; i++) {
      if (buffer[i].t <= target && buffer[i + 1].t >= target) {
        a = buffer[i];
        b = buffer[i + 1];
        break;
      }
    }

    if (target > b.t) {
      const previous = buffer.length > 1 ? buffer[buffer.length - 2] : null;
      const ahead = Math.min(Math.max(0, predictMs), target - b.t) / 1000;
      // Signed speed is essential here: a reversing car moves opposite to yaw.
      let vx = Math.sin(b.yaw || 0) * (Number(b.speed) || 0);
      let vz = Math.cos(b.yaw || 0) * (Number(b.speed) || 0);
      if (previous && b.t > previous.t) {
        const sampleDt = (b.t - previous.t) / 1000;
        vx = (b.x - previous.x) / sampleDt;
        vz = (b.z - previous.z) / sampleDt;
        const magnitude = Math.hypot(vx, vz);
        if (magnitude > 75) {
          const scale = 75 / magnitude;
          vx *= scale;
          vz *= scale;
        }
      }
      return { x: b.x + vx * ahead, z: b.z + vz * ahead, yaw: b.yaw || 0, predicted: true };
    }

    if (a === b || b.t === a.t) return { x: b.x, z: b.z, yaw: b.yaw || 0, predicted: false };
    if (target < a.t) return { x: a.x, z: a.z, yaw: a.yaw || 0, predicted: false };
    const k = smoothstep(clamp((target - a.t) / (b.t - a.t), 0, 1));
    return {
      x: a.x + (b.x - a.x) * k,
      z: a.z + (b.z - a.z) * k,
      yaw: lerpAngle(a.yaw, b.yaw, k),
      predicted: false,
    };
  }

  return { sample, lerpAngle };
});
