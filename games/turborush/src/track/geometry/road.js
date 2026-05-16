/**
 * road.js – Straßenoberfläche als IndexedTriangleStrip entlang des NodeGraphs.
 *
 * Zwei Vertices pro Node (links/rechts der Mittellinie), Triangles je
 * Node-Paar. Der letzte Node schließt zurück zu Node 0 (zyklische Strecke).
 */

import { offsetNodePoint } from '../nodeGraph.js';
import { getMaterials } from './materials.js';

function THREE() { return globalThis.THREE; }

export function buildRoad(nodes) {
  const T = THREE();
  const verts = [];
  const idx   = [];

  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    const halfW = nd.width * 0.5;
    const left  = offsetNodePoint(nd, -halfW);
    const right = offsetNodePoint(nd,  halfW);
    // y minimal über 0, damit Z-Fighting mit dem Boden vermieden wird
    verts.push(left.x, 0.01, left.z, right.x, 0.01, right.z);
  }

  for (let i = 0; i < nodes.length; i++) {
    const i2 = (i + 1) % nodes.length;
    const a = i  * 2,  b = a + 1;
    const c = i2 * 2,  d = c + 1;
    // zwei Dreiecke pro Segment, CCW von oben gesehen
    idx.push(a, c, b, b, c, d);
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new T.Mesh(geo, getMaterials().road);
}
