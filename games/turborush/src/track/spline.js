/**
 * spline.js – Geschlossene Catmull-Rom-Kurve in 2D (XZ-Ebene).
 *
 * Three.js-frei. Damit kann der NodeGraph auch in Tests / im CI ohne WebGL
 * laufen, und der Generator bleibt deterministisch und versionsstabil.
 *
 * Wir verwenden den klassischen Centripetal-Catmull-Rom-Variante mit
 * Tension τ = 0.5 (entspricht dem "catmullrom"-Modus in Three.js bei
 * `tension=0.5`). Geschlossen, d. h. die Kontrollpunkte bilden einen Ring.
 */

import {
  vSub, vLen, vNormalize, vDist, wrapIndex,
} from '../core/math.js';

const DEFAULT_TENSION = 0.5;

/**
 * sampleSegment – interpoliert zwischen p1 und p2 mit p0/p3 als Tangenten-
 * Stützpunkten. t in [0,1]. Liefert {x,z}.
 *
 * Standard-Catmull-Rom in Matrix-Form:
 *   q(t) = 0.5 * ((2P1) + (-P0 + P2)t + (2P0 -5P1 +4P2 -P3)t² + (-P0 +3P1 -3P2 +P3)t³)
 * Wir skalieren mit (2τ) statt 0.5 für variable Tension.
 */
function sampleSegment(p0, p1, p2, p3, t, tension = DEFAULT_TENSION) {
  const t2 = t * t;
  const t3 = t2 * t;
  const s = 2 * tension; // 1.0 für tension=0.5 (Standard-CR)
  const c0 = -s * t + 2 * s * t2 - s * t3;
  const c1 = 2 + (s - 6) * t2 + (4 - s) * t3;
  const c2 = s * t + (6 - 2 * s) * t2 + (s - 4) * t3;
  const c3 = -s * t2 + s * t3;
  return {
    x: 0.5 * (c0 * p0.x + c1 * p1.x + c2 * p2.x + c3 * p3.x),
    z: 0.5 * (c0 * p0.z + c1 * p1.z + c2 * p2.z + c3 * p3.z),
  };
}

/**
 * createClosedCatmullRom – erzeugt ein Spline-Objekt mit Hilfsmethoden.
 *
 * points: Array<{x,z}>, mindestens 4 Punkte. Wird zyklisch indiziert.
 */
export function createClosedCatmullRom(points, tension = DEFAULT_TENSION) {
  if (!Array.isArray(points) || points.length < 4) {
    throw new Error('createClosedCatmullRom: mindestens 4 Punkte nötig');
  }
  const n = points.length;
  const cps = points.map(p => ({ x: p.x, z: p.z }));

  /**
   * pointAt(u) – u ∈ [0,1) entlang der gesamten Kurve, gleichmäßig in den
   * Parametern (NICHT in der Bogenlänge – dafür dient resampleByArclength).
   */
  function pointAt(u) {
    const uu = ((u % 1) + 1) % 1;
    const f  = uu * n;
    const i  = Math.floor(f) | 0;
    const t  = f - i;
    const p0 = cps[wrapIndex(i - 1, n)];
    const p1 = cps[wrapIndex(i,     n)];
    const p2 = cps[wrapIndex(i + 1, n)];
    const p3 = cps[wrapIndex(i + 2, n)];
    return sampleSegment(p0, p1, p2, p3, t, tension);
  }

  /**
   * tangentAt(u) – numerische Ableitung über kleinen Vorwärts-Schritt.
   * Liefert einen normalisierten Tangentenvektor in {x,z}.
   */
  function tangentAt(u, eps = 1e-4) {
    const a = pointAt(u - eps);
    const b = pointAt(u + eps);
    return vNormalize(vSub(b, a));
  }

  /**
   * estimateLength – numerische Bogenlänge per uniform-u Sampling.
   * `subdivisions` ist die Anzahl Schritte pro Segment (insgesamt n*subdivisions).
   */
  function estimateLength(subdivisions = 32) {
    const steps = Math.max(8, subdivisions) * n;
    let len = 0;
    let prev = pointAt(0);
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const cur = pointAt(u);
      len += vDist(prev, cur);
      prev = cur;
    }
    return len;
  }

  /**
   * resampleByArclength – erzeugt Punkte mit konstanter Bogenlängen-Distanz.
   *
   * Liefert `{ samples: [{x,z,u,arclength}], totalLength }`. `count` wird
   * automatisch aus `totalLength / spacing` bestimmt, mit Min-/Max-Begrenzung.
   * Geschlossene Kurve: das erste und letzte Sample sind NICHT identisch –
   * der Generator weiß, dass es sich um einen Ring handelt.
   */
  function resampleByArclength(spacing, opts = {}) {
    const minCount = opts.minCount || 32;
    const maxCount = opts.maxCount || 600;
    const subdivisions = opts.subdivisions || 48;

    // 1) Dichte Tabelle der Bogenlängen
    const steps = subdivisions * n;
    const table = new Array(steps + 1);
    table[0] = { u: 0, x: cps[0].x, z: cps[0].z, s: 0 };
    let prev = table[0];
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const p = pointAt(u);
      const s = prev.s + vDist(prev, p);
      table[i] = { u, x: p.x, z: p.z, s };
      prev = table[i];
    }
    const totalLength = table[steps].s;

    // 2) Ziel-Sample-Anzahl
    const ideal = Math.round(totalLength / Math.max(0.5, spacing));
    const count = Math.max(minCount, Math.min(maxCount, ideal));
    const stepLen = totalLength / count;

    // 3) Lineare Suche in der Tabelle (monoton steigend → cursor wandert)
    const samples = new Array(count);
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const target = i * stepLen;
      while (cursor < steps && table[cursor + 1].s < target) cursor++;
      const a = table[cursor];
      const b = table[Math.min(cursor + 1, steps)];
      const segLen = (b.s - a.s) || 1e-9;
      const t = (target - a.s) / segLen;
      samples[i] = {
        x:         a.x + (b.x - a.x) * t,
        z:         a.z + (b.z - a.z) * t,
        u:         a.u + (b.u - a.u) * t,
        arclength: target,
      };
    }
    return { samples, totalLength };
  }

  return {
    n,
    controlPoints: cps,
    pointAt,
    tangentAt,
    estimateLength,
    resampleByArclength,
  };
}
