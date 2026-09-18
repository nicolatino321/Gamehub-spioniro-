/**
 * walls.js – Bandenmesh + Collider-Segmente (v3).
 *
 * Wir bauen eine massive Low-Poly-Wand pro Seite als geschlossener
 * Mantel-Mesh:
 *
 *   - 4 Vertices pro Node (innen-unten, außen-unten, innen-oben, außen-oben)
 *   - Top + Inner + Outer Faces (kein Bottom – nicht sichtbar)
 *   - Innenseite + Außenseite sind durchgehend → wirkt wie ein
 *     "Beton-Block" mit klarer Tiefe.
 *
 * Dicke wurde von 0.30 auf 0.85 erhöht, damit die Wand wirklich
 * massiv aussieht. Material: opaker MeshLambert (kein transparent).
 *
 * Collider-Segmente bleiben pro Node-Übergang ein {ax,az,bx,bz,nx,nz}-
 * Datensatz – Position der inneren Wandkante.
 */

import { offsetNodePoint } from '../nodeGraph.js';
import { getMaterials } from './materials.js';

function THREE() { return globalThis.THREE; }

const WALL_HEIGHT  = 1.3;
const WALL_THICK   = 0.85;   // deutlich dicker als v2 (war 0.30)
const CURB_OUTSET  = 1.5;    // Curb-Breite (siehe curbs.js)
const WALL_GAP     = 0.30;   // Spalt zwischen Curb-Außenkante und Wand-Innenkante
const MIN_LEN      = 0.05;

/**
 * buildSideWallStrip – Mantel-Mesh einer Seite als geschlossener Strip.
 *
 * Vertex-Layout pro Node i:
 *   v0 = innen-unten   (an offInner, y=0)
 *   v1 = außen-unten   (an offOuter, y=0)
 *   v2 = innen-oben    (an offInner, y=H)
 *   v3 = außen-oben    (an offOuter, y=H)
 *
 * Faces:
 *   - Top    (v2,v3) <-> nachbar (v2,v3)
 *   - Inner  (v0,v2) <-> nachbar (v0,v2)  → zur Straße hin
 *   - Outer  (v1,v3) <-> nachbar (v1,v3)  → zur Außenwelt hin
 *   - End-Caps brauchen wir nicht, weil der Loop zyklisch ist
 */
function buildSideWallStrip(T, nodes, side) {
  const H = WALL_HEIGHT;
  const thick = WALL_THICK;
  const offInner = (w) => w * 0.5 + CURB_OUTSET + WALL_GAP;
  const offOuter = (w) => offInner(w) + thick;

  const positions = [];
  const indices   = [];
  const n = nodes.length;

  for (let i = 0; i < n; i++) {
    const nd = nodes[i];
    const inner = offsetNodePoint(nd, side * offInner(nd.width));
    const outer = offsetNodePoint(nd, side * offOuter(nd.width));
    positions.push(inner.x, 0, inner.z);
    positions.push(outer.x, 0, outer.z);
    positions.push(inner.x, H, inner.z);
    positions.push(outer.x, H, outer.z);
  }

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = i * 4;
    const b = j * 4;

    // Top: v2=inner-top, v3=outer-top — CCW from above (+Y normal)
    // Same winding for both sides (DoubleSide material handles visibility)
    indices.push(a + 2, b + 2, b + 3);
    indices.push(a + 2, b + 3, a + 3);

    // Inner face (toward road): v0=inner-bot, v2=inner-top
    // Normal points inward (toward track center) — CCW from track side
    if (side > 0) {
      // right wall: inner face normal points -X (left, toward center)
      indices.push(a, b, a + 2);
      indices.push(b, b + 2, a + 2);
    } else {
      // left wall: inner face normal points +X (right, toward center)
      indices.push(a, a + 2, b);
      indices.push(b, a + 2, b + 2);
    }

    // Outer face: v1=outer-bot, v3=outer-top — Material rendert DoubleSide,
    // daher Winding-Order unwichtig. Wir nutzen die ursprüngliche Variante.
    if (side > 0) {
      indices.push(a + 1, a + 3, b + 1);
      indices.push(b + 1, a + 3, b + 3);
    } else {
      indices.push(a + 1, b + 1, a + 3);
      indices.push(b + 1, b + 3, a + 3);
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new T.Mesh(geo, getMaterials().wall);
}

export function buildWalls(nodes) {
  const T = THREE();
  const vis  = new T.Group();
  const segs = [];

  const offInner = (width) => width * 0.5 + CURB_OUTSET + WALL_GAP;

  // Collider: pro Seite und pro Node-Übergang ein Liniensegment
  for (const side of [-1, 1]) {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const b = nodes[(i + 1) % nodes.length];

      const ia = offsetNodePoint(a, side * offInner(a.width));
      const ib = offsetNodePoint(b, side * offInner(b.width));
      const ldx = ib.x - ia.x, ldz = ib.z - ia.z;
      const cLen = Math.hypot(ldx, ldz);
      if (cLen >= MIN_LEN) {
        // ── Wand-Normale aus dem SEGMENT-VEKTOR selbst berechnen ────────
        // Vorher: Normale aus a.right – das ist NICHT senkrecht zum
        // tatsächlichen Wandsegment, sobald sich a.right und b.right
        // unterscheiden (Kurven). In eckigen Übergängen erzeugte das
        // unsichtbare Stufen + Ping-Pong-Push zwischen zwei Segmenten.
        //
        // Jetzt: perpendicular to (ib-ia), so dass die Normale zur
        // Streckenmitte zeigt. Konsistent für JEDES Segment.
        const tlen = cLen;
        const tx = ldx / tlen, tz = ldz / tlen;
        // Normale zeigt von der Wand zur Strecke-Mitte.
        // Rechte Wand (side=+1): Normale zeigt nach LINKS = (-tz, +tx)
        // Linke  Wand (side=-1): Normale zeigt nach RECHTS = (+tz, -tx)
        const nx = side > 0 ? -tz :  tz;
        const nz = side > 0 ?  tx : -tx;
        const sideName = side > 0 ? 'RightWall' : 'LeftWall';
        segs.push({
          ax: ia.x, az: ia.z, bx: ib.x, bz: ib.z, nx, nz,
          side,
          index: i,
          name: `${sideName}_${String(i + 1).padStart(3, '0')}`,
        });
      }
    }
    // Visuelle Wand: ein einziger massiver Block-Strip pro Seite.
    vis.add(buildSideWallStrip(T, nodes, side));
  }

  // Development-Ansicht: Die roten Linien sind exakt die Kanten, die der
  // Kollisionssolver verwendet. Curbs werden absichtlich nicht markiert,
  // weil sie frei befahrbar sind.
  const debugColliders = new URLSearchParams(globalThis.location?.search || '')
    .get('debugColliders') === '1';
  if (debugColliders) {
    const debugPositions = [];
    for (const seg of segs) {
      debugPositions.push(seg.ax, 0.16, seg.az, seg.bx, 0.16, seg.bz);
    }
    const debugGeo = new T.BufferGeometry();
    debugGeo.setAttribute('position', new T.Float32BufferAttribute(debugPositions, 3));
    const debugMat = new T.LineBasicMaterial({ color: 0xff2020, depthTest: false });
    const debugLines = new T.LineSegments(debugGeo, debugMat);
    debugLines.name = 'CollisionDebug_Walls';
    debugLines.renderOrder = 1000;
    vis.add(debugLines);
  }

  return { vis, segments: segs };
}
