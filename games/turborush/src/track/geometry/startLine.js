/**
 * startLine.js – Schachbrett-Start-/Ziellinie plus optionaler Torbogen.
 *
 * Position aus Node 0 (Flag `startLine`). Yaw aus Tangent von Node 0.
 */

import { offsetNodePoint } from '../nodeGraph.js';
import { getMaterials } from './materials.js';

function THREE() { return globalThis.THREE; }

export function buildStartLine(nodes) {
  const T = THREE();
  const M = getMaterials();
  const group = new T.Group();
  const start = nodes.find(nd => nd.flags.startLine) || nodes[0];
  const yaw = Math.atan2(start.tangent.x, start.tangent.z);

  const rW = start.width;
  const tiles = 12;
  const tw = rW / tiles;

  for (let i = 0; i < tiles; i++) {
    const m = new T.Mesh(
      new T.BoxGeometry(tw - 0.04, 0.06, 4.8),
      i % 2 === 0 ? M.startW : M.startB,
    );
    const p = offsetNodePoint(start, (i - tiles / 2 + 0.5) * tw);
    m.position.set(p.x, 0.04, p.z);
    m.rotation.y = yaw;
    group.add(m);
  }

  return group;
}

export function buildStartArch(nodes) {
  const T = THREE();
  const M = getMaterials();
  const group = new T.Group();
  const start = nodes.find(nd => nd.flags.startLine) || nodes[0];
  const yaw = Math.atan2(start.tangent.x, start.tangent.z);

  // Bogen 2m hinter Start (in Fahrtrichtung)
  const baseX = start.pos.x + start.tangent.x * 2;
  const baseZ = start.pos.z + start.tangent.z * 2;
  const rW = start.width;

  for (const side of [-1, 1]) {
    const post = new T.Mesh(new T.BoxGeometry(1.1, 6.2, 1.1), M.arch);
    const px = baseX + start.right.x * side * (rW / 2 + 1.5);
    const pz = baseZ + start.right.z * side * (rW / 2 + 1.5);
    post.position.set(px, 3.1, pz);
    post.rotation.y = yaw;
    group.add(post);
  }

  const top = new T.Mesh(new T.BoxGeometry(rW + 3.2, 1.05, 1.35), M.arch);
  top.position.set(baseX, 5.8, baseZ);
  top.rotation.y = yaw;
  group.add(top);

  const bar = new T.Mesh(new T.BoxGeometry(rW + 1.6, 0.22, 0.2), M.archAcc);
  bar.position.set(baseX, 5.98, baseZ);
  bar.rotation.y = yaw;
  group.add(bar);

  return group;
}
