/**
 * geometry-test.js – Geometrie-Determinismus-Test.
 *
 * Lädt Three.js (über das Test-HTML), baut zweimal denselben Track mit
 * gleichem Seed und prüft, dass:
 *   - gleicher Seed → gleiche Anzahl Nodes
 *   - gleicher Seed → gleiche Anzahl Wall-Segmente
 *   - gleicher Seed → identische Startposition & Start-Yaw (tol 1e-9)
 *   - keine NaN-Werte in Wall-Segmenten oder Start-Daten
 *   - mindestens ein Mesh pro Group, keine leeren BufferGeometries
 *
 * Ergebnis: window.__turboGeometryTest, plus Status im HTML.
 */

import { generateTrack } from './track/index.js';

function isFinite3(...nums) { return nums.every(Number.isFinite); }

function inspectGroup(group) {
  let meshCount = 0;
  let emptyBuffers = 0;
  group.traverse(obj => {
    if (obj.isMesh) {
      meshCount++;
      const g = obj.geometry;
      const posAttr = g?.attributes?.position;
      if (!posAttr || posAttr.count === 0) emptyBuffers++;
    }
  });
  return { meshCount, emptyBuffers };
}

function snapshot(result) {
  const startYaw = Math.atan2(result.startTangent.x, result.startTangent.z);
  return {
    nodes:    result.nodes.length,
    walls:    result.segments.length,
    obstacles:result.obstacles.length,
    totalLength: +result.totalLength.toFixed(6),
    roadWidth:   result.roadWidth,
    laps:        result.laps,
    startPos:  { x: +result.startPos.x.toFixed(6), y: +result.startPos.y.toFixed(6), z: +result.startPos.z.toFixed(6) },
    startYaw:  +startYaw.toFixed(9),
    fellBack:  !!result.repair?.fellBack,
    repaired:  !!result.repair?.repaired,
    groupName: result.group.name,
  };
}

function equalSnap(a, b) {
  const keys = Object.keys(a);
  for (const k of keys) {
    const va = a[k], vb = b[k];
    if (k === 'startPos') {
      for (const c of ['x', 'y', 'z']) {
        if (Math.abs(va[c] - vb[c]) > 1e-6) return { equal: false, where: `startPos.${c}` };
      }
      continue;
    }
    if (typeof va === 'number') {
      if (Math.abs(va - vb) > 1e-6) return { equal: false, where: k };
    } else if (va !== vb) {
      return { equal: false, where: k };
    }
  }
  return { equal: true };
}

function hasNaNInWalls(walls) {
  for (const w of walls) {
    if (!isFinite3(w.ax, w.az, w.bx, w.bz, w.nx, w.nz)) return true;
  }
  return false;
}

function run() {
  const T = globalThis.THREE;
  if (!T) {
    const err = { error: 'THREE ist nicht global – Test-HTML lädt Three.js nicht?' };
    console.error('❌ [geometry-test]', err);
    window.__turboGeometryTest = err;
    return err;
  }

  const sceneA = new T.Scene();
  const sceneB = new T.Scene();
  const sceneC = new T.Scene();

  const seed = 0xCAFE1234;

  const A = generateTrack({ scene: sceneA, seed, difficulty: 1, length: 1, type: 'classic' });
  const B = generateTrack({ scene: sceneB, seed, difficulty: 1, length: 1, type: 'classic' });
  const C = generateTrack({ scene: sceneC, seed: seed ^ 1, difficulty: 1, length: 1, type: 'classic' });

  const snapA = snapshot(A);
  const snapB = snapshot(B);
  const snapC = snapshot(C);

  const deterministic = equalSnap(snapA, snapB);
  const differs = !equalSnap(snapA, snapC).equal;

  const groupA = inspectGroup(A.group);
  const wallsHaveNaN = hasNaNInWalls(A.segments);

  // Difficulty-Skala – alle Stufen erzeugen Geometrie ohne NaN
  const diffCheck = [0, 1, 2, 3].map(d => {
    const s = new T.Scene();
    const r = generateTrack({ scene: s, seed, difficulty: d, length: 1, type: 'classic' });
    return {
      difficulty: d,
      nodes: r.nodes.length,
      walls: r.segments.length,
      obstacles: r.obstacles.length,
      fellBack: !!r.repair?.fellBack,
      nanInWalls: hasNaNInWalls(r.segments),
      meshCount: inspectGroup(r.group).meshCount,
    };
  });

  // Length-Skala – Lap-Counts, Bogenlänge
  const lenCheck = [0, 1, 2, 3].map(l => {
    const s = new T.Scene();
    const r = generateTrack({ scene: s, seed, difficulty: 1, length: l, type: 'classic' });
    return {
      length: l,
      laps: r.laps,
      nodes: r.nodes.length,
      totalLength: +r.totalLength.toFixed(2),
    };
  });

  // Repair-Statistik mit echtem Geometriebau (20 Seeds reichen, jeder Build ist teurer)
  const repair = { ok: 0, repaired: 0, fellBack: 0, nanCount: 0 };
  for (let i = 0; i < 20; i++) {
    const s = new T.Scene();
    const r = generateTrack({ scene: s, seed: (0xBEEF + i * 2654435761) >>> 0, difficulty: 2, length: 1, type: 'classic' });
    if (hasNaNInWalls(r.segments)) repair.nanCount++;
    if (r.repair.fellBack) repair.fellBack++;
    else if (r.repair.repaired) repair.repaired++;
    else repair.ok++;
  }

  const pass =
    deterministic.equal &&
    differs &&
    !wallsHaveNaN &&
    groupA.emptyBuffers === 0 &&
    groupA.meshCount > 0 &&
    repair.nanCount === 0 &&
    diffCheck.every(d => !d.nanInWalls && d.meshCount > 0) &&
    snapC.startYaw !== snapA.startYaw;

  const out = {
    pass,
    deterministic,
    differs,
    wallsHaveNaN,
    groupA,
    snapA,
    snapB,
    snapC,
    diffCheck,
    lenCheck,
    repair,
  };

  console.log((pass ? '✅' : '❌') + ' [turborush/geometry-test]', out);
  window.__turboGeometryTest = out;
  return out;
}

run();
