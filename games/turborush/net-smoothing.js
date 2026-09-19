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

  function velocityBetween(a, b) {
    if (!a || !b || b.t <= a.t) return null;
    const seconds = (b.t - a.t) / 1000;
    return { x: (b.x - a.x) / seconds, z: (b.z - a.z) / seconds };
  }

  function clampVelocity(velocity, maxSpeed = 75) {
    const magnitude = Math.hypot(velocity.x, velocity.z);
    if (magnitude <= maxSpeed || magnitude === 0) return velocity;
    const scale = maxSpeed / magnitude;
    return { x: velocity.x * scale, z: velocity.z * scale };
  }

  function hermite(a, b, velocityA, velocityB, t) {
    const seconds = Math.max(0.001, (b.t - a.t) / 1000);
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return {
      x: h00 * a.x + h10 * velocityA.x * seconds + h01 * b.x + h11 * velocityB.x * seconds,
      z: h00 * a.z + h10 * velocityA.z * seconds + h01 * b.z + h11 * velocityB.z * seconds,
    };
  }

  function sample(buffer, targetTime, predictMs = 140) {
    if (!Array.isArray(buffer) || !buffer.length) return null;
    const target = Number(targetTime) || 0;
    let aIndex = 0;
    let bIndex = buffer.length - 1;
    let a = buffer[aIndex];
    let b = buffer[bIndex];
    for (let i = 0; i < buffer.length - 1; i++) {
      if (buffer[i].t <= target && buffer[i + 1].t >= target) {
        aIndex = i;
        bIndex = i + 1;
        a = buffer[i];
        b = buffer[i + 1];
        break;
      }
    }

    if (target > b.t) {
      const previous = buffer.length > 1 ? buffer[buffer.length - 2] : null;
      const beforePrevious = buffer.length > 2 ? buffer[buffer.length - 3] : null;
      const ahead = Math.min(Math.max(0, predictMs), target - b.t) / 1000;
      // Signed speed is essential here: a reversing car moves opposite to yaw.
      let velocity = {
        x: Math.sin(b.yaw || 0) * (Number(b.speed) || 0),
        z: Math.cos(b.yaw || 0) * (Number(b.speed) || 0),
      };
      const recentVelocity = velocityBetween(previous, b);
      if (recentVelocity) {
        velocity = recentVelocity;
        const olderVelocity = velocityBetween(beforePrevious, previous);
        if (olderVelocity) {
          velocity = {
            x: recentVelocity.x * 0.72 + olderVelocity.x * 0.28,
            z: recentVelocity.z * 0.72 + olderVelocity.z * 0.28,
          };
        }
      }
      velocity = clampVelocity(velocity);
      let predictedYaw = b.yaw || 0;
      if (previous && b.t > previous.t) {
        let yawDelta = predictedYaw - (previous.yaw || 0);
        while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
        while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
        const yawRate = clamp(yawDelta / ((b.t - previous.t) / 1000), -4, 4);
        predictedYaw += yawRate * ahead;
      }
      return {
        x: b.x + velocity.x * ahead,
        z: b.z + velocity.z * ahead,
        yaw: predictedYaw,
        predicted: true,
      };
    }

    if (a === b || b.t === a.t) return { x: b.x, z: b.z, yaw: b.yaw || 0, predicted: false };
    if (target < a.t) return { x: a.x, z: a.z, yaw: a.yaw || 0, predicted: false };
    const k = clamp((target - a.t) / (b.t - a.t), 0, 1);
    const previous = buffer[Math.max(0, aIndex - 1)];
    const next = buffer[Math.min(buffer.length - 1, bIndex + 1)];
    const velocityA = clampVelocity(velocityBetween(previous, b) || velocityBetween(a, b) || { x: 0, z: 0 });
    const velocityB = clampVelocity(velocityBetween(a, next) || velocityBetween(a, b) || { x: 0, z: 0 });
    const position = hermite(a, b, velocityA, velocityB, k);
    return {
      x: position.x,
      z: position.z,
      yaw: lerpAngle(a.yaw, b.yaw, smoothstep(k)),
      predicted: false,
    };
  }

  return { sample, lerpAngle };
});
