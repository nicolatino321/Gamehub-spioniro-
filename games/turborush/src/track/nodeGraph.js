/**
 * nodeGraph.js – Topologie der Strecke als Liste von Nodes.
 *
 * Ein NodeGraph beschreibt die Strecke unabhängig von Three.js. Er ist das
 * "single source of truth" für:
 *   - Checkpoint-/Lap-Tracking (race/progress.js)
 *   - Wand-Collider-Erzeugung (track/geometry/walls.js)
 *   - Multiplayer-Sync (Position → nearestNodeIdx)
 *   - Minimap und Decoration-Platzierung
 *
 * Node-Schema:
 *   {
 *     id:        int,                     // 0..n-1
 *     pos:       {x,z},                   // Welt-Koordinate (XZ, y=0)
 *     tangent:   {x,z},                   // normalisiert
 *     right:     {x,z},                   // perp(tangent), zeigt nach rechts
 *     arclength: number,                  // kumulativ vom Start (Node 0 = 0)
 *     width:     number,                  // lokale Straßenbreite
 *     curvature: number,                  // signed (≈ 1/Radius, links positiv)
 *     banking:   number,                  // 0..1, optional (mountain etc.)
 *     flags:     { startLine, finishLine, checkpoint }
 *   }
 *
 * Der Graph ist ZYKLISCH: nach `nodes[n-1]` kommt `nodes[0]`. Die
 * `arclength` des letzten Nodes ist daher KLEINER als `totalLength`; die
 * Distanz vom letzten zum ersten Node ist `totalLength - nodes[n-1].arclength`.
 */

import {
  vSub, vScale, vNormalize, vPerpRight, vAdd, vLenSq, wrapIndex,
} from '../core/math.js';

/**
 * buildNodeGraph – konsumiert das Resampling-Ergebnis aus spline.js und
 * setzt Tangenten, Right-Vektoren, Bogenlänge, Krümmung und Flags.
 *
 * @param {{samples: Array, totalLength: number}} resampled
 * @param {object}   settings  Settings aus config.resolveTrackSettings(...)
 * @param {object}  [opts]
 * @param {number}  [opts.checkpoints=8]  Anzahl Checkpoint-Flags pro Lap
 *                                        (gleichverteilt nach Bogenlänge)
 */
export function buildNodeGraph(resampled, settings, opts = {}) {
  const { samples, totalLength } = resampled;
  const n = samples.length;
  if (n < 8) throw new Error('buildNodeGraph: zu wenige Samples');

  const width = settings.roadWidth;
  const checkpointCount = Math.max(2, opts.checkpoints || 8);

  // 1) Basis-Felder
  const nodes = new Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    nodes[i] = {
      id:        i,
      pos:       { x: s.x, z: s.z },
      tangent:   { x: 0, z: 1 },
      right:     { x: 1, z: 0 },
      arclength: s.arclength,
      width,
      curvature: 0,
      banking:   0,
      flags:     { startLine: false, finishLine: false, checkpoint: false },
    };
  }

  // 2) Tangenten via Central Differences (zyklisch). Normalisiert.
  for (let i = 0; i < n; i++) {
    const prev = nodes[wrapIndex(i - 1, n)].pos;
    const next = nodes[wrapIndex(i + 1, n)].pos;
    const t = vNormalize(vSub(next, prev));
    nodes[i].tangent = t;
    nodes[i].right   = vPerpRight(t);
  }

  // 3) Krümmung – signed. Wir nutzen den Winkel zwischen zwei aufeinander
  //    folgenden Tangenten und teilen durch die Bogenlänge zwischen ihnen.
  for (let i = 0; i < n; i++) {
    const t0 = nodes[wrapIndex(i - 1, n)].tangent;
    const t1 = nodes[wrapIndex(i + 1, n)].tangent;
    // signed angle (z-cross-Komponente in XZ-Ebene)
    const sinA = t0.x * t1.z - t0.z * t1.x;
    const cosA = t0.x * t1.x + t0.z * t1.z;
    const angle = Math.atan2(sinA, cosA);
    const arc0 = nodes[wrapIndex(i - 1, n)].arclength;
    const arc1 = nodes[wrapIndex(i + 1, n)].arclength;
    let ds = arc1 - arc0;
    if (ds <= 0) ds += totalLength; // Wrap-Fall
    nodes[i].curvature = angle / Math.max(1e-3, ds);
  }

  // 4) Start- und Ziel-Flag auf Node 0
  nodes[0].flags.startLine  = true;
  nodes[0].flags.finishLine = true;

  // 5) Checkpoints gleichverteilt
  for (let c = 0; c < checkpointCount; c++) {
    const targetArc = (c / checkpointCount) * totalLength;
    const idx = findNearestNodeByArclength(nodes, targetArc, totalLength);
    nodes[idx].flags.checkpoint = true;
  }

  return {
    nodes,
    totalLength,
    settings,
    checkpoints: nodes.filter(nd => nd.flags.checkpoint).map(nd => nd.id),

    /**
     * getNearestNodeIdx(x, z, hint?) – findet den nächsten Node zu (x,z).
     * Wenn `hint` (letzter bekannter Node-Index) gegeben ist, wird nur in
     * einem lokalen Fenster gesucht – O(window) statt O(n). Damit ist die
     * Funktion auch in der inneren Render-/Sync-Schleife günstig.
     */
    getNearestNodeIdx(x, z, hint = null, window = 8) {
      const arr = nodes;
      if (hint == null) {
        let best = 0, bestD = Infinity;
        for (let i = 0; i < arr.length; i++) {
          const d = vLenSq(vSub({ x, z }, arr[i].pos));
          if (d < bestD) { bestD = d; best = i; }
        }
        return best;
      }
      let best = hint, bestD = Infinity;
      for (let off = -window; off <= window; off++) {
        const i = wrapIndex(hint + off, arr.length);
        const d = vLenSq(vSub({ x, z }, arr[i].pos));
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    },

    /**
     * getProgress(x, z, hint?) – liefert `0..1` entlang der Bogenlänge.
     * Projektion des Punkts auf das nächste Knotenpaar.
     */
    getProgress(x, z, hint = null) {
      const idx = this.getNearestNodeIdx(x, z, hint);
      const a = nodes[idx].pos;
      const b = nodes[wrapIndex(idx + 1, nodes.length)].pos;
      const ab = vSub(b, a);
      const ap = vSub({ x, z }, a);
      const lenSq = ab.x * ab.x + ab.z * ab.z;
      let t = lenSq > 1e-9 ? (ap.x * ab.x + ap.z * ab.z) / lenSq : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const arcA = nodes[idx].arclength;
      let arcB = nodes[wrapIndex(idx + 1, nodes.length)].arclength;
      if (arcB <= arcA) arcB += totalLength;
      const arc = arcA + (arcB - arcA) * t;
      return (arc % totalLength) / totalLength;
    },
  };
}

function findNearestNodeByArclength(nodes, targetArc, totalLength) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    let d = Math.abs(nodes[i].arclength - targetArc);
    if (d > totalLength * 0.5) d = totalLength - d;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/**
 * offsetNodePoint – Hilfsfunktion für Geometrie-Builder. Gibt einen Punkt
 * im seitlichen Abstand `offset` vom Node zurück (positiv = rechts).
 */
export function offsetNodePoint(node, offset) {
  return vAdd(node.pos, vScale(node.right, offset));
}
