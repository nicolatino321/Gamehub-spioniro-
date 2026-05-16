/**
 * curbs.js – Rot/weiße Curbs an beiden Streckenrändern + Edge-Linien (v3).
 *
 * Lückenloser Aufbau mit Resampling: wir laufen die gesamte Strecken-
 * Arclength in festen Stripe-Schritten ab und legen pro Stripe-Segment
 * EIN Quad. Farbe wechselt deterministisch über den Segment-Index
 * (gerade=rot, ungerade=weiß). Beide Seiten in Phase. Vorteil ggü.
 * Node-basierter Quadgenerierung:
 *
 *   - keine Mid-Arc-Sample-Drift: Segmente starten/enden exakt auf
 *     ganzzahligen Vielfachen von STRIPE_M, sodass Lücken oder
 *     einfarbige Flächen unmöglich werden.
 *   - die letzte Stripe wird sauber auf die Total-Arclength geklemmt,
 *     sodass der Loop perfekt geschlossen ist (kein „Sprung").
 *
 * Edge-Linien sind durchgehend (eine Stripe pro Seite, immer aktiv).
 */

import { offsetNodePoint } from '../nodeGraph.js';
import { getMaterials } from './materials.js';

function THREE() { return globalThis.THREE; }

const CURB_WIDTH    = 1.5;
const CURB_HEIGHT   = 0.08;
const CURB_STRIPE_M = 4.0;   // Streifen-Periode in Metern
const EDGE_WIDTH    = 0.12;

/**
 * Liefert die Total-Arclength (Loop) aus dem Node-Array.
 */
function totalArclength(nodes) {
  let total = 0;
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    const a = nodes[i].pos;
    const b = nodes[(i + 1) % n].pos;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

/**
 * sampleAtArc – interpoliert Position, Tangente, Right und Width an
 * gegebener Arclength `s` (modulo total). Liefert ein "virtuelles"
 * Node-Objekt, das die Curbs-Geometrie wie ein echter Node nutzen kann.
 */
function sampleAtArc(nodes, total, s) {
  const n = nodes.length;
  // s in [0, total)
  let target = ((s % total) + total) % total;
  // Linear nach passendem Segment suchen. Da wir sequentiell von 0
  // bis total mit konstantem Schritt iterieren, ist linearer Suchaufwand
  // in der Praxis O(1) amortisiert über den gesamten Build.
  // Aber wir kennen den Suchstart hier nicht → linear ist okay.
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    const segLen = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
    if (target <= segLen) {
      const t = segLen > 1e-6 ? target / segLen : 0;
      const omt = 1 - t;
      const pos = {
        x: a.pos.x * omt + b.pos.x * t,
        z: a.pos.z * omt + b.pos.z * t,
      };
      const right = {
        x: a.right.x * omt + b.right.x * t,
        z: a.right.z * omt + b.right.z * t,
      };
      const rl = Math.hypot(right.x, right.z) || 1;
      right.x /= rl; right.z /= rl;
      const width = a.width * omt + b.width * t;
      return { pos, right, width };
    }
    target -= segLen;
  }
  // Fallback: letzter Node
  const last = nodes[n - 1];
  return { pos: { x: last.pos.x, z: last.pos.z }, right: { x: last.right.x, z: last.right.z }, width: last.width };
}

function vNode(s) { return offsetNodePoint(s, 0); }

/**
 * buildArcStrip – legt entlang der Strecke Quads in festen Stripe-Breiten
 * ab. `mask(idx)` bekommt den ganzzahligen Stripe-Index und entscheidet,
 * ob das Quad geschrieben wird. Quad-Ränder liegen GENAU auf den
 * Stripe-Grenzen → benachbarte rote+weiße Stripes haben gemeinsame
 * Vertices (keine FP-Lücken, kein Überlapp).
 *
 * @param innerOffset (sample) → Abstand nach innen (relativ Mittellinie)
 * @param outerOffset (sample) → Abstand nach außen
 */
function buildArcStrip(T, nodes, total, stripeLen, innerOffset, outerOffset, mask, y) {
  const stripes = Math.max(4, Math.round(total / stripeLen));
  const step = total / stripes;

  // Pre-sample alle Stripe-Ränder (Position+Right+Width)
  const samples = new Array(stripes + 1);
  for (let i = 0; i <= stripes; i++) {
    samples[i] = sampleAtArc(nodes, total, i * step);
  }
  // Letztes Sample = erstes Sample (geschlossene Loop)
  samples[stripes] = samples[0];

  const positions = [];
  const indices   = [];
  let vIndex = 0;

  for (let i = 0; i < stripes; i++) {
    if (!mask(i)) continue;
    const a = samples[i];
    const b = samples[i + 1];
    const ai = { x: a.pos.x + a.right.x * innerOffset(a), z: a.pos.z + a.right.z * innerOffset(a) };
    const ao = { x: a.pos.x + a.right.x * outerOffset(a), z: a.pos.z + a.right.z * outerOffset(a) };
    const bi = { x: b.pos.x + b.right.x * innerOffset(b), z: b.pos.z + b.right.z * innerOffset(b) };
    const bo = { x: b.pos.x + b.right.x * outerOffset(b), z: b.pos.z + b.right.z * outerOffset(b) };
    positions.push(
      ai.x, y, ai.z,
      ao.x, y, ao.z,
      bi.x, y, bi.z,
      bo.x, y, bo.z,
    );
    indices.push(vIndex, vIndex + 2, vIndex + 1, vIndex + 1, vIndex + 2, vIndex + 3);
    vIndex += 4;
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildCurbs(nodes, opts = {}) {
  const T = THREE();
  const M = getMaterials();
  const group = new T.Group();
  const total = totalArclength(nodes);

  // Curb-Bänder
  const curbInner = (side) => (s) => side * (s.width * 0.5 + 0.02);
  const curbOuter = (side) => (s) => side * (s.width * 0.5 + CURB_WIDTH + 0.02);

  // Beide Seiten in Phase: gerade Stripe-Indizes = rot, ungerade = weiß.
  // Bei ungerader Gesamtanzahl von Stripes würde die "Naht" am
  // Schließpunkt nicht passen → wir runden auf gerade.
  const stripes = Math.max(4, Math.round(total / CURB_STRIPE_M));
  const evenStripes = (stripes % 2 === 0) ? stripes : stripes + 1;
  const stripeLen = total / evenStripes;
  const maskRed   = (idx) => idx % 2 === 0;
  const maskWhite = (idx) => idx % 2 !== 0;

  for (const side of [-1, 1]) {
    const inner = curbInner(side);
    const outer = curbOuter(side);
    const redGeo   = buildArcStrip(T, nodes, total, stripeLen, inner, outer, maskRed,   CURB_HEIGHT);
    const whiteGeo = buildArcStrip(T, nodes, total, stripeLen, inner, outer, maskWhite, CURB_HEIGHT);
    group.add(new T.Mesh(redGeo,   M.curbRed));
    group.add(new T.Mesh(whiteGeo, M.curbWhite));
  }

  // Edge-Linien (durchgehende weiße Innenkante des Asphalts)
  if (opts.edgeLines !== false) {
    const edgeInner = (side) => (s) => side * (s.width * 0.5 - 0.55);
    const edgeOuter = (side) => (s) => side * (s.width * 0.5 - 0.55 + EDGE_WIDTH);
    const alwaysOn = () => true;
    // Edge-Linie als eine durchgehende Stripe – nutzen die gleiche
    // Sample-Pipeline für korrekte zyklische Schließung.
    const edgeStripes = Math.max(48, Math.round(total / 2.5));
    const edgeStep = total / edgeStripes;
    for (const side of [-1, 1]) {
      const geo = buildArcStrip(T, nodes, total, edgeStep, edgeInner(side), edgeOuter(side), alwaysOn, 0.025);
      group.add(new T.Mesh(geo, M.edgeLine));
    }
  }

  return group;
}
