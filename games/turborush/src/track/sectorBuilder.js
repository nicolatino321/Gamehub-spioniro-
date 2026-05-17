/**
 * sectorBuilder.js – Anker-/Sektor-basierter Track-Generator (v2).
 *
 * Ziel: Strecken sehen aus wie echte Rennstrecken: abwechslungsreich,
 * smooth auf BEIDEN Kurvenseiten, keine monotonen Wellen, keine endlosen
 * Geraden, klare Sektor-Übergänge, markante U-Kurven / Haarnadeln.
 *
 * Pipeline (deterministisch, nur via `rng`):
 *   1) LAYOUT     – wählt Strategie (polygon/stretched/boomerang/sShape/
 *                   dumbbell) und erzeugt n Anker mit klarer Asymmetrie.
 *   2) TANGENTEN  – jeder Anker bekommt eine Eingangs- und Ausgangs-
 *                   Tangente aus dem Anker-Polygon (Tangenten-Glättung
 *                   über Nachbarn). Damit werden Bezier-Pfade an BEIDEN
 *                   Enden glatt → keine kantigen Innen-/Außenseiten.
 *   3) CHARAKTERE – Anker 0 = 'start' (kurze Gerade vor/nach Linie).
 *                   Anker 1..n-1 bekommen Sektor-Charaktere mit
 *                   Rhythmus-Constraints (kein Stakkato, mind. ein
 *                   technischer + ein schneller Sektor, max. Anteil
 *                   Gerade/Tech begrenzt).
 *   4) SPLIT-LONG – sehr lange Sektoren werden geteilt; lange fast/
 *                   straight bekommen einen Flow-Mid-Anker.
 *   5) PFAD       – pro Sektor ein Cubic-Bezier, dessen Kontrolltangenten
 *                   AN BEIDEN ENDEN mit den Ankertangenten ausgerichtet
 *                   sind. Hairpin/Tech sind Spezial-Pfade mit größerer
 *                   Lateral-Wölbung (innerhalb der Tangenten-Schiene).
 *   6) START      – um Anker 0 wird eine kurze klare Gerade gebaut
 *                   (StraightLength aus Difficulty), so dass die
 *                   Start-/Ziellinie sauber im Geraden-Stück liegt.
 *   7) GLÄTTEN    – Laplace-Pass (mild) entfernt Mikro-Knicke. Pre-Check
 *                   gegen min-spacing, mehr Glättung wenn nötig.
 *
 * Determinismus: ausschließlich `rng`-Aufrufe.
 */

import { randRange } from '../core/rng.js';
import { segmentsIntersect } from '../core/math.js';

const SECTOR_CHARS = ['straight', 'fast', 'flow', 'tech', 'hairpin', 'mixed'];

/* ─── Sektor-Charakter-Auswahl mit Rhythmus-Constraints ─────────────── */

// Mapping Bucket → Charaktere. Wird ergänzend zur weights-Logik genutzt:
// Wenn settings.curveConfig vorhanden ist, kombinieren wir Bucket-Gewicht
// MIT den weichen weights, damit difficulty.curveConfig wirklich greift.
const BUCKET_CHARS = {
  easy:   ['fast', 'flow', 'mixed'],
  medium: ['flow', 'tech', 'mixed'],
  hard:   ['tech', 'hairpin'],
};

function pickSectorCharacter(rng, settings, lastChar, beforeLastChar) {
  const w = settings.weights || {};
  const cc = settings.curveConfig || null;
  // Bucket-Multiplikatoren aus curveConfig ableiten. Jeder Charakter kann
  // in mehreren Buckets vorkommen – wir summieren die anteiligen Beiträge.
  const bucketMul = { fast: 1, flow: 1, tech: 1, hairpin: 1, mixed: 1 };
  if (cc) {
    const total = (cc.easy?.weight || 0) + (cc.medium?.weight || 0) + (cc.hard?.weight || 0) || 1;
    const e = (cc.easy?.weight   || 0) / total;
    const m = (cc.medium?.weight || 0) / total;
    const h = (cc.hard?.weight   || 0) / total;
    bucketMul.fast    = 0.4 + e * 2.2;
    bucketMul.flow    = 0.4 + e * 1.4 + m * 1.6;
    bucketMul.mixed   = 0.4 + e * 1.0 + m * 1.0;
    bucketMul.tech    = 0.3 + m * 1.6 + h * 1.6;
    bucketMul.hairpin = 0.2 + h * 2.6;
  }
  const weights = {
    fast:    ((w.straight  || 0.5) * 0.7 + (w.longCurve || 0.4) * 0.9) * bucketMul.fast,
    flow:    ((w.longCurve || 0.4) * 1.4 + (w.curve     || 1.0) * 0.7) * bucketMul.flow,
    tech:    ((w.sCurve    || 0.5) * 1.2 + (w.chicane   || 0.3) * 1.4) * bucketMul.tech,
    hairpin: ((w.hairpin   || 0.2) * 2.0)                              * bucketMul.hairpin,
    mixed:   (0.4 + (w.curve || 1.0) * 0.4)                            * bucketMul.mixed,
  };

  // Kein gleicher Charakter direkt hintereinander
  if (lastChar && weights[lastChar] !== undefined) weights[lastChar] *= 0.20;

  // Nach Hairpin IMMER Erholung
  if (lastChar === 'hairpin') {
    weights.fast    *= 2.8;
    weights.flow    *= 2.4;
    weights.mixed   *= 1.5;
    weights.tech    = 0;
    weights.hairpin = 0;
  }

  // Nach Tech eher Flow/Fast (kein Stakkato)
  if (lastChar === 'tech') {
    weights.flow    *= 1.7;
    weights.fast    *= 1.5;
    weights.tech    *= 0.30;
    weights.hairpin *= 0.55;
  }

  // Nach Fast: bevorzuge Kurven (sonst lange Vollgas-Passage)
  if (lastChar === 'fast') {
    weights.flow    *= 1.5;
    weights.tech    *= 1.3;
    weights.hairpin *= 1.3;
    weights.mixed   *= 1.2;
    weights.fast    *= 0.15;  // hartes Anti-doppel-Gerade
  }

  // Zwei technische Sektoren in Folge → komplett vermeiden
  const lastIsTechy = (lastChar === 'tech' || lastChar === 'hairpin');
  const beforeIsTechy = (beforeLastChar === 'tech' || beforeLastChar === 'hairpin');
  if (lastIsTechy && beforeIsTechy) {
    weights.tech    *= 0.05;
    weights.hairpin *= 0.05;
  }

  // Zwei "fasty" hintereinander → drücken
  const lastIsFasty = (lastChar === 'fast' || lastChar === 'straight');
  const beforeIsFasty = (beforeLastChar === 'fast' || beforeLastChar === 'straight');
  if (lastIsFasty && beforeIsFasty) {
    weights.fast *= 0.05;
  }

  let total = 0;
  const keys = ['fast', 'flow', 'tech', 'hairpin', 'mixed'];
  for (const k of keys) total += Math.max(0, weights[k]);
  if (total <= 0) return 'flow';
  let r = rng() * total;
  for (const k of keys) {
    r -= Math.max(0, weights[k]);
    if (r <= 0) return k;
  }
  return 'flow';
}

/* ─── Layout-Strategien ─────────────────────────────────────────────── */

const LAYOUT_STRATEGIES = ['polygon', 'stretched', 'boomerang', 'sShape', 'dumbbell'];

function pickLayoutStrategy(rng) {
  const weights = {
    polygon:   1.0,
    stretched: 0.95,
    boomerang: 0.90,
    sShape:    0.95,
    dumbbell:  0.85,
  };
  let total = 0;
  for (const k of LAYOUT_STRATEGIES) total += weights[k];
  let r = rng() * total;
  for (const k of LAYOUT_STRATEGIES) {
    r -= weights[k];
    if (r <= 0) return k;
  }
  return 'polygon';
}

function generateAnchors(rng, sectorCount, baseR, minSpacing) {
  const strategy = pickLayoutStrategy(rng);
  let anchors;
  switch (strategy) {
    case 'stretched': anchors = layoutStretched(rng, sectorCount, baseR); break;
    case 'boomerang': anchors = layoutBoomerang(rng, sectorCount, baseR); break;
    case 'sShape':    anchors = layoutSShape(rng,    sectorCount, baseR); break;
    case 'dumbbell':  anchors = layoutDumbbell(rng,  sectorCount, baseR); break;
    case 'polygon':
    default:          anchors = layoutPolygon(rng,   sectorCount, baseR); break;
  }

  // Rotations-Jitter
  const rot = randRange(rng, 0, Math.PI * 2);
  const cosR = Math.cos(rot), sinR = Math.sin(rot);
  for (const ank of anchors) {
    const x = ank.x * cosR - ank.z * sinR;
    const z = ank.x * sinR + ank.z * cosR;
    ank.x = x; ank.z = z;
  }

  if (minSpacing > 0) enforceAnchorSpacing(anchors, minSpacing);
  for (const a of anchors) a.layout = strategy;
  return anchors;
}

function layoutPolygon(rng, sectorCount, baseR) {
  // Stärkere Asymmetrie. Anchors werden im Polygon zusätzlich nach 2 Achsen
  // verzerrt (cos²-Modulation), damit polygonale Strecken NICHT mehr
  // rund/oval wirken sondern echte Rennstrecken-Asymmetrie haben.
  const minAngleGap = (Math.PI * 2 / sectorCount) * 0.40;
  const maxAngleGap = (Math.PI * 2 / sectorCount) * 1.85;

  const angleGaps = new Array(sectorCount);
  for (let i = 0; i < sectorCount; i++) angleGaps[i] = randRange(rng, minAngleGap, maxAngleGap);
  const sumGaps = angleGaps.reduce((a, b) => a + b, 0);
  for (let i = 0; i < sectorCount; i++) angleGaps[i] *= (Math.PI * 2 / sumGaps);

  const angles = new Array(sectorCount);
  let acc = 0;
  for (let i = 0; i < sectorCount; i++) {
    angles[i] = acc;
    acc += angleGaps[i];
  }

  // Stärkere radiale Streuung
  const rNoises = new Array(sectorCount);
  for (let i = 0; i < sectorCount; i++) rNoises[i] = randRange(rng, 0.50, 1.65);
  const rSum = rNoises.reduce((a, b) => a + b, 0);
  for (let i = 0; i < sectorCount; i++) rNoises[i] *= (sectorCount / rSum);

  // Zwei zufällige Pol-Richtungen, die zusätzlich "Beulen" und "Tals"
  // erzeugen. Damit wirkt kein Polygon mehr wie ein gleichmäßiger Stern.
  const bumpAngle = randRange(rng, 0, Math.PI * 2);
  const bumpStrength = randRange(rng, 0.15, 0.32);

  const anchors = new Array(sectorCount);
  for (let i = 0; i < sectorCount; i++) {
    const a = angles[i];
    const bumpMod = 1.0 + bumpStrength * Math.cos(2 * (a - bumpAngle));
    const r = baseR * rNoises[i] * bumpMod;
    anchors[i] = { x: Math.cos(a) * r, z: Math.sin(a) * r, char: null };
  }

  // Globaler Stretch
  const sx = randRange(rng, 0.65, 1.45);
  const sz = randRange(rng, 0.65, 1.45);
  for (const ank of anchors) { ank.x *= sx; ank.z *= sz; }

  // Shear (leicht), damit weder Strecke noch Hauptachse perfekt orthogonal liegen
  const shear = randRange(rng, -0.15, 0.15);
  for (const ank of anchors) ank.x += ank.z * shear;
  return anchors;
}

function layoutStretched(rng, sectorCount, baseR) {
  const aspect = randRange(rng, 1.7, 2.3);
  const sx = baseR * Math.sqrt(aspect);
  const sz = Math.max(baseR * 0.72, baseR / Math.sqrt(aspect));

  const ts = new Array(sectorCount);
  const gaps = new Array(sectorCount);
  for (let i = 0; i < sectorCount; i++) gaps[i] = randRange(rng, 0.55, 1.55);
  const sumG = gaps.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < sectorCount; i++) {
    ts[i] = acc;
    acc += gaps[i] / sumG;
  }

  const anchors = new Array(sectorCount);
  for (let i = 0; i < sectorCount; i++) {
    const a = ts[i] * Math.PI * 2;
    const rj = randRange(rng, 0.82, 1.20);
    anchors[i] = { x: Math.cos(a) * sx * rj, z: Math.sin(a) * sz * rj, char: null };
  }
  return anchors;
}

function layoutBoomerang(rng, sectorCount, baseR) {
  const apexAngle = randRange(rng, Math.PI * 0.68, Math.PI * 0.92);
  const armLen    = baseR * randRange(rng, 1.10, 1.45);
  const apex      = { x: 0, z: -baseR * 0.45 };
  const leftDir   = { x: -Math.sin(apexAngle * 0.5), z:  Math.cos(apexAngle * 0.5) };
  const rightDir  = { x:  Math.sin(apexAngle * 0.5), z:  Math.cos(apexAngle * 0.5) };

  const leftEnd  = { x: apex.x + leftDir.x  * armLen, z: apex.z + leftDir.z  * armLen };
  const rightEnd = { x: apex.x + rightDir.x * armLen, z: apex.z + rightDir.z * armLen };

  const ordered = [];
  ordered.push({ x: leftEnd.x, z: leftEnd.z });
  ordered.push({
    x: apex.x + leftDir.x * armLen * 0.55,
    z: apex.z + leftDir.z * armLen * 0.55,
  });
  ordered.push({ x: apex.x + randRange(rng, -baseR * 0.08, baseR * 0.08),
                 z: apex.z - baseR * 0.25 });
  ordered.push({
    x: apex.x + rightDir.x * armLen * 0.55,
    z: apex.z + rightDir.z * armLen * 0.55,
  });
  ordered.push({ x: rightEnd.x, z: rightEnd.z });
  const outerY = apex.z + baseR * randRange(rng, 1.15, 1.55);
  if (sectorCount >= 6) {
    ordered.push({ x:  baseR * randRange(rng, 0.40, 0.65), z: outerY });
    ordered.push({ x: -baseR * randRange(rng, 0.40, 0.65), z: outerY });
  } else {
    ordered.push({ x: 0, z: outerY });
  }
  return normalizeAnchorCount(ordered, sectorCount, rng);
}

function layoutSShape(rng, sectorCount, baseR) {
  const aspect = randRange(rng, 1.7, 2.4);
  const W = baseR * aspect;
  const H = baseR * 0.95;
  const ordered = [];
  ordered.push({ x: -W * 0.50, z: -H * 0.35 });
  ordered.push({ x:  W * 0.05, z: -H * 0.75 });
  ordered.push({ x:  W * 0.55, z: -H * 0.40 });
  ordered.push({ x:  W * 0.30, z:  H * 0.10 });
  ordered.push({ x:  W * 0.05, z:  H * 0.75 });
  ordered.push({ x: -W * 0.35, z:  H * 0.50 });
  ordered.push({ x: -W * 0.50, z:  H * 0.10 });
  for (const a of ordered) {
    a.x += randRange(rng, -baseR * 0.10, baseR * 0.10);
    a.z += randRange(rng, -baseR * 0.10, baseR * 0.10);
  }
  return normalizeAnchorCount(ordered, sectorCount, rng);
}

function layoutDumbbell(rng, sectorCount, baseR) {
  const D = baseR * randRange(rng, 1.9, 2.5);
  const nodeR = baseR * randRange(rng, 0.60, 0.90);
  const ordered = [];
  ordered.push({ x: -D * 0.5 + nodeR * 0.4,  z: -nodeR * 0.95 });
  ordered.push({ x: -D * 0.5 - nodeR * 0.95, z: -nodeR * 0.10 });
  ordered.push({ x: -D * 0.5 - nodeR * 0.55, z:  nodeR * 0.85 });
  ordered.push({ x:  0,                       z:  nodeR * 0.55 });
  ordered.push({ x:  D * 0.5 - nodeR * 0.55, z:  nodeR * 0.85 });
  ordered.push({ x:  D * 0.5 + nodeR * 0.95, z:  nodeR * 0.10 });
  ordered.push({ x:  D * 0.5 - nodeR * 0.40, z: -nodeR * 0.95 });
  ordered.push({ x:  0,                       z: -nodeR * 0.55 });
  for (const a of ordered) {
    a.x += randRange(rng, -baseR * 0.06, baseR * 0.06);
    a.z += randRange(rng, -baseR * 0.06, baseR * 0.06);
  }
  return normalizeAnchorCount(ordered, sectorCount, rng);
}

function normalizeAnchorCount(list, target, rng) {
  const work = list.map(p => ({ x: p.x, z: p.z, char: null }));
  while (work.length > target) {
    let bestIdx = 1, bestScore = Infinity;
    for (let i = 0; i < work.length; i++) {
      const a = work[(i - 1 + work.length) % work.length];
      const b = work[i];
      const c = work[(i + 1) % work.length];
      const dxab = b.x - a.x, dzab = b.z - a.z;
      const dxbc = c.x - b.x, dzbc = c.z - b.z;
      const lab = Math.hypot(dxab, dzab) || 1e-6;
      const lbc = Math.hypot(dxbc, dzbc) || 1e-6;
      const cos = (dxab * dxbc + dzab * dzbc) / (lab * lbc);
      const score = cos;
      if (score < bestScore || (score === bestScore && rng() < 0.5)) {
        bestScore = score;
        bestIdx = i;
      }
    }
    work.splice(bestIdx, 1);
  }
  while (work.length < target) {
    let bestIdx = 0, bestD = -Infinity;
    for (let i = 0; i < work.length; i++) {
      const a = work[i], b = work[(i + 1) % work.length];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d > bestD) { bestD = d; bestIdx = i; }
    }
    const a = work[bestIdx], b = work[(bestIdx + 1) % work.length];
    work.splice(bestIdx + 1, 0, {
      x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5, char: null,
    });
  }
  return work;
}

function enforceAnchorSpacing(anchors, minSpacing) {
  const n = anchors.length;
  for (let pass = 0; pass < 14; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = anchors[i], b = anchors[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= minSpacing || d < 1e-6) continue;
        const push = (minSpacing - d) * 0.51;
        const ux = dx / d, uz = dz / d;
        a.x -= ux * push; a.z -= uz * push;
        b.x += ux * push; b.z += uz * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/* ─── Anker-Tangenten berechnen ─────────────────────────────────────── */
//
// Jeder Anker bekommt eine "tangent"-Richtung. Diese wird aus der Linie
// zwischen Vorgänger und Nachfolger berechnet (wie Catmull-Rom es macht),
// dann milde mit dem aktuellen Anker-Punkt geglättet, damit der Pfad an
// JEDEM Anker stetig in beide Richtungen läuft. Bezier-Handles werden
// AN BEIDEN ENDEN entlang dieser Tangente platziert → Kurven werden
// auf beiden Seiten gleich smooth (vorher war eine Seite oft kantig).

function computeAnchorTangents(anchors) {
  const n = anchors.length;
  for (let i = 0; i < n; i++) {
    const prev = anchors[(i - 1 + n) % n];
    const next = anchors[(i + 1) % n];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    anchors[i].tx = dx / len;
    anchors[i].tz = dz / len;
  }
}

/* ─── Pfad-Builder (Tangenten-aware) ────────────────────────────────── */

const DENSE_SAMPLES = 8;

/**
 * cubicBezier – evaluiert eine kubische Bezier-Kurve an Parameter t.
 */
function cubicBezier(p0, p1, p2, p3, t) {
  const it = 1 - t;
  const b0 = it * it * it;
  const b1 = 3 * it * it * t;
  const b2 = 3 * it * t * t;
  const b3 = t * t * t;
  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    z: b0 * p0.z + b1 * p1.z + b2 * p2.z + b3 * p3.z,
  };
}

/**
 * sampleBezier – sampelt eine Cubic-Bezier in `count` Punkten (ohne
 * Startpunkt, inkl. Endpunkt). Letzter Punkt wird exakt auf p3 gesetzt.
 */
function sampleBezier(p0, p1, p2, p3, count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / count;
    out[i] = cubicBezier(p0, p1, p2, p3, t);
  }
  out[count - 1] = { x: p3.x, z: p3.z };
  return out;
}

/**
 * buildBezierFromTangents – baut die Kontroll-Handles aus den Anker-
 * Tangenten. `handleScale` steuert wie weit das Handle vom Anker weg
 * liegt (proportional zur Sektor-Distanz). Lateral-Offsets können
 * zusätzlich SENKRECHT zur Anker-Tangente angebracht werden, damit
 * der Schwung in eine bestimmte Richtung getrieben wird.
 */
function buildBezierFromTangents(from, to, opts) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz) || 1;
  const handleScale = opts.handleScale ?? 0.42;
  const lateralFrom = opts.lateralFrom || 0;
  const lateralTo   = opts.lateralTo   || 0;

  // Normale zur Anker-Tangente (perp rechts in XZ: (z,-x))
  const nFromX = from.tz, nFromZ = -from.tx;
  const nToX   = to.tz,   nToZ   = -to.tx;

  const p1 = {
    x: from.x + from.tx * dist * handleScale + nFromX * lateralFrom,
    z: from.z + from.tz * dist * handleScale + nFromZ * lateralFrom,
  };
  const p2 = {
    x: to.x   - to.tx   * dist * handleScale + nToX   * lateralTo,
    z: to.z   - to.tz   * dist * handleScale + nToZ   * lateralTo,
  };
  return { p0: { x: from.x, z: from.z }, p1, p2, p3: { x: to.x, z: to.z } };
}

/**
 * Pro Sektor-Charakter unterschiedliche Bezier-Parameter. Lateral-Offsets
 * sind RELATIV zur direkten Verbindung; eine Seite (rng-bestimmt) wird
 * bevorzugt. Wichtige Eigenschaft: die Handles laufen IMMER entlang der
 * Anker-Tangente → Anschlüsse sind C¹-smooth (kein "eine Seite gedrückt").
 */

function buildStraightPath(rng, from, to, dist) {
  // Möglichst gerade. Handle-Scale klein, Lateral 0. Wird primär für
  // Mid-Anker auf Start-/Zielgerade verwendet.
  const bz = buildBezierFromTangents(from, to, { handleScale: 0.30 });
  return sampleBezier(bz.p0, bz.p1, bz.p2, bz.p3, DENSE_SAMPLES);
}

// Liest den Min/Max-Lateral-Bereich aus settings.curveConfig[bucket]. Fällt
// auf sinnvolle Defaults zurück, wenn keine Config gesetzt ist.
function bucketLateral(settings, bucket, defaultMin, defaultMax) {
  const c = settings && settings.curveConfig && settings.curveConfig[bucket];
  if (!c || typeof c.minLateral !== 'number' || typeof c.maxLateral !== 'number') {
    return { min: defaultMin, max: defaultMax };
  }
  return { min: c.minLateral, max: c.maxLateral };
}

function buildFastPath(rng, from, to, dist, settings) {
  // Sanfte Schwingung. Auf längeren Sektoren stärkerer Sweep (S-artig).
  // Lateral aus curveConfig.easy.
  const longSector = dist > 180;
  const veryLong   = dist > 320;
  const side = rng() < 0.5 ? 1 : -1;
  const e = bucketLateral(settings, 'easy', 0.05, 0.14);
  let lFrom, lTo;
  if (veryLong)      { lFrom =  side * dist * randRange(rng, e.min * 1.4, e.max * 1.6); lTo = -side * dist * randRange(rng, e.min * 0.3, e.max * 0.7); }
  else if (longSector){ lFrom =  side * dist * randRange(rng, e.min, e.max);            lTo =  side * dist * randRange(rng, e.min * 0.6, e.max); }
  else                { lFrom =  side * dist * randRange(rng, e.min * 0.4, e.max * 0.6); lTo =  side * dist * randRange(rng, e.min * 0.3, e.max * 0.4); }
  const bz = buildBezierFromTangents(from, to, {
    handleScale: 0.40, lateralFrom: lFrom, lateralTo: lTo,
  });
  return sampleBezier(bz.p0, bz.p1, bz.p2, bz.p3, DENSE_SAMPLES);
}

function buildFlowPath(rng, from, to, dist, diffMul = 1, settings) {
  // Ein weiter Bogen – Lateral aus medium-Bucket (beide Seiten gleich).
  const side = rng() < 0.5 ? 1 : -1;
  const m = bucketLateral(settings, 'medium', 0.14, 0.26);
  const a1 = randRange(rng, m.min, m.max * 0.85) * diffMul;
  const a2 = randRange(rng, m.min * 1.1, m.max) * diffMul;
  const bz = buildBezierFromTangents(from, to, {
    handleScale: 0.46,
    lateralFrom: side * a1 * dist,
    lateralTo:   side * a2 * dist,
  });
  return sampleBezier(bz.p0, bz.p1, bz.p2, bz.p3, DENSE_SAMPLES);
}

function buildTechPath(rng, from, to, dist, diffMul = 1, settings) {
  // S-Kurve: medium-Bucket, Vorzeichen wechselt.
  const side = rng() < 0.5 ? 1 : -1;
  const m = bucketLateral(settings, 'medium', 0.14, 0.22);
  const a = randRange(rng, m.min, m.max) * diffMul;
  const b = randRange(rng, m.min, m.max) * diffMul;
  const bz = buildBezierFromTangents(from, to, {
    handleScale: 0.46,
    lateralFrom:  side * a * dist,
    lateralTo:   -side * b * dist,
  });
  return sampleBezier(bz.p0, bz.p1, bz.p2, bz.p3, DENSE_SAMPLES);
}

function buildHairpinPath(rng, from, to, dist, diffMul = 1, settings) {
  // Hairpin = U-Kurve, hard-Bucket. Lateral kann groß werden – wird durch
  // Korridor-Check in track/index.js bei Bedarf weichgespült.
  const side = rng() < 0.5 ? 1 : -1;
  const h = bucketLateral(settings, 'hard', 0.30, 0.46);
  const lo = h.min * diffMul, hi = h.max * diffMul;
  const a = randRange(rng, lo, hi) * dist;
  const b = randRange(rng, lo, hi) * dist;
  const bz = buildBezierFromTangents(from, to, {
    handleScale: 0.55,
    lateralFrom: side * a,
    lateralTo:   side * b,
  });
  return sampleBezier(bz.p0, bz.p1, bz.p2, bz.p3, DENSE_SAMPLES);
}

function buildMixedPath(rng, from, to, dist, settings) {
  // Sanfte S-Kurve, easy-Bucket.
  const side = rng() < 0.5 ? 1 : -1;
  const e = bucketLateral(settings, 'easy', 0.06, 0.12);
  const a = randRange(rng, e.min, e.max);
  const b = randRange(rng, e.min * 1.1, e.max * 1.2);
  const bz = buildBezierFromTangents(from, to, {
    handleScale: 0.42,
    lateralFrom:  side * a * dist,
    lateralTo:   -side * b * dist,
  });
  return sampleBezier(bz.p0, bz.p1, bz.p2, bz.p3, DENSE_SAMPLES);
}

function fillSectorBetween(rng, from, to, char, sectorMeta, diffMul = 1, settings = null) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz);

  let pathPoints;
  switch (char) {
    case 'straight': pathPoints = buildStraightPath(rng, from, to, dist);                     break;
    case 'fast':     pathPoints = buildFastPath(rng, from, to, dist, settings);               break;
    case 'flow':     pathPoints = buildFlowPath(rng, from, to, dist, diffMul, settings);      break;
    case 'tech':     pathPoints = buildTechPath(rng, from, to, dist, diffMul, settings);      break;
    case 'hairpin':  pathPoints = buildHairpinPath(rng, from, to, dist, diffMul, settings);   break;
    default:         pathPoints = buildMixedPath(rng, from, to, dist, settings);              break;
  }

  sectorMeta.push({ char, length: dist, waypoints: pathPoints.length });
  return pathPoints;
}

/* ─── Smoothing-Helpers ─────────────────────────────────────────────── */

function hasTooClosePair(pts, minSpacing) {
  const n = pts.length;
  const minSq = minSpacing * minSpacing;
  const K = Math.max(6, Math.round(n * 0.18));
  for (let i = 0; i < n; i++) {
    for (let j = i + K; j < n; j++) {
      const cyclicDist = Math.min(j - i, n - (j - i));
      if (cyclicDist < K) continue;
      const dx = pts[i].x - pts[j].x;
      const dz = pts[i].z - pts[j].z;
      if (dx * dx + dz * dz < minSq) return true;
    }
  }
  return false;
}

/**
 * countCorridorCollisions – zählt Paare von Polylinen-Punkten, die zu nah
 * beieinander liegen für getrennte Streckenteile. Wir verwenden hier
 * `corridorWidth` = Asphalt + Curbs + Wände + Sicherheits-Gap, damit
 * sich keine Wände / Curbs zweier Streckenteile überlappen können.
 * Liefert Anzahl Kollisions-Paare (0 = perfekt).
 */
function countCorridorCollisions(pts, corridorWidth) {
  const n = pts.length;
  const minSq = corridorWidth * corridorWidth;
  const K = Math.max(8, Math.round(n * 0.15));
  let count = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + K; j < n; j++) {
      const cyclicDist = Math.min(j - i, n - (j - i));
      if (cyclicDist < K) continue;
      const dx = pts[i].x - pts[j].x;
      const dz = pts[i].z - pts[j].z;
      if (dx * dx + dz * dz < minSq) count++;
    }
  }
  return count;
}

function smoothControlPoints(pts, passes, k) {
  let cur = pts.map(p => ({ x: p.x, z: p.z }));
  const n = cur.length;
  for (let p = 0; p < passes; p++) {
    const next = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n];
      const b = cur[i];
      const c = cur[(i + 1) % n];
      const mx = (a.x + c.x) * 0.5;
      const mz = (a.z + c.z) * 0.5;
      next[i] = { x: b.x + (mx - b.x) * k, z: b.z + (mz - b.z) * k };
    }
    cur = next;
  }
  return cur;
}

/* ─── Anti-Gerade ───────────────────────────────────────────────────── */

/**
 * splitLongStraights – splittet zu lange fast/straight-Sektoren. Sektor 0
 * (Start-Gerade) wird KÜRZER limitiert als andere Sektoren, damit die
 * Startgerade nicht riesig wird. Der eingefügte Mid-Anker bekommt
 * Charakter 'flow' und Tangente aus der Polygonsteigung (wird unten
 * recomputed).
 */
function splitLongStraights(anchors, maxLen, rng) {
  for (let pass = 0; pass < 5; pass++) {
    let inserted = false;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const b = anchors[(i + 1) % anchors.length];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      const char = a.char;
      // Sektor 0 (Start) hat KEINE Toleranz mehr – wird genauso gesplittet.
      // Spezial: Wenn i==0 splitten wir nur EIN MAL, damit die Startgerade
      // klar erhalten bleibt.
      const limit = maxLen;
      if (d > limit && (char === 'fast' || char === 'straight' || char === 'start')) {
        const mid = {
          x: (a.x + b.x) * 0.5 + (rng() - 0.5) * 16,
          z: (a.z + b.z) * 0.5 + (rng() - 0.5) * 16,
          char: 'flow',
          layout: a.layout,
        };
        anchors.splice(i + 1, 0, mid);
        inserted = true;
        break;
      }
    }
    if (!inserted) break;
  }
}

/* ─── Balancing ─────────────────────────────────────────────────────── */

/**
 * antiClusterChars – verteilt markante Sektor-Charaktere gleichmäßig
 * um die Runde, statt sie in einem Cluster zu lassen. Verhindert
 * Muster wie "Anfang einfach, Ende schwer" oder
 * "tech→fast→tech→fast→tech" Stakkato.
 *
 * Strategie:
 *   1) Anker 0 bleibt 'straight' (Startgerade).
 *   2) Wir sammeln alle Sektor-Charaktere (außer straight) und sortieren
 *      sie so, dass markante (hairpin > tech > fast) gleichmäßig über
 *      die inneren Indizes 1..n-1 verteilt werden.
 *   3) Verbleibende Slots werden mit flow/mixed gefüllt.
 *   4) Anti-Wiederholung: kein gleicher Charakter direkt hintereinander
 *      (Tauschen wenn nötig).
 */
function antiClusterChars(anchors) {
  const n = anchors.length;
  if (n < 3) return;
  const chars = [];
  for (let i = 1; i < n; i++) chars.push(anchors[i].char);

  // Bucketize nach Wichtigkeit
  const RANK = { hairpin: 5, tech: 4, fast: 3, flow: 2, mixed: 2, straight: 1 };
  const sorted = [...chars].sort((a, b) => RANK[b] - RANK[a]);

  // Ranzeschätig verteilen: nimm in Reihenfolge der Wichtigkeit jeden
  // Charakter und packe ihn auf einen Index, der maximal weit weg von
  // schon belegten markanten Slots ist.
  const out = new Array(chars.length).fill(null);
  const placedMarkant = [];      // Indizes wo bereits hairpin/tech liegen

  for (const c of sorted) {
    if (c === 'hairpin' || c === 'tech') {
      // Suche freien Slot mit max-Min-Distanz zu placedMarkant
      let bestIdx = -1, bestMin = -1;
      for (let i = 0; i < out.length; i++) {
        if (out[i] !== null) continue;
        let minD = Infinity;
        for (const p of placedMarkant) {
          const d = Math.min(Math.abs(i - p), out.length - Math.abs(i - p));
          if (d < minD) minD = d;
        }
        if (minD === Infinity) minD = out.length;
        if (minD > bestMin) { bestMin = minD; bestIdx = i; }
      }
      if (bestIdx >= 0) { out[bestIdx] = c; placedMarkant.push(bestIdx); }
    } else {
      // Andere kommen einfach in den nächsten freien Slot
      for (let i = 0; i < out.length; i++) {
        if (out[i] === null) { out[i] = c; break; }
      }
    }
  }

  // Anti-Wiederholung: 2× gleicher Char direkt hintereinander → mit
  // nächstem unterschiedlichen Nachbarn tauschen.
  for (let i = 0; i < out.length; i++) {
    const next = (i + 1) % out.length;
    if (out[i] === out[next]) {
      for (let off = 2; off < out.length; off++) {
        const cand = (i + off) % out.length;
        if (out[cand] !== out[i] && out[cand] !== out[(cand + 1) % out.length]) {
          const tmp = out[next]; out[next] = out[cand]; out[cand] = tmp;
          break;
        }
      }
    }
  }

  for (let i = 0; i < out.length; i++) {
    anchors[i + 1].char = out[i] || 'flow';
  }
}

function balanceSectorChars(anchors, rng, diffId = 1) {
  const isCurvy   = (c) => c === 'flow' || c === 'tech' || c === 'hairpin' || c === 'mixed';
  const isFasty   = (c) => c === 'straight' || c === 'fast';
  const isTechy   = (c) => c === 'tech' || c === 'hairpin';
  const n = anchors.length;

  const counts = () => {
    let curvy = 0, fasty = 0, techy = 0, fastsum = 0, hairpins = 0;
    for (let i = 1; i < n; i++) {
      const c = anchors[i].char;
      if (isCurvy(c))   curvy++;
      if (isFasty(c))   fasty++;
      if (isTechy(c))   techy++;
      if (isFasty(c))   fastsum++;
      if (c === 'hairpin') hairpins++;
    }
    return { curvy, fasty, techy, fastsum, hairpins, innerN: n - 1 };
  };

  let c = counts();
  // Mind. 1 Kurve
  if (c.curvy === 0) {
    for (let i = 1; i < n; i++) {
      if (isFasty(anchors[i].char)) { anchors[i].char = 'flow'; break; }
    }
  }

  // Pro Difficulty: Obergrenze für Tech+Hairpin und Geraden+Fast
  const maxTechyByDiff   = [0.30, 0.50, 0.65, 0.75][diffId] ?? 0.50;
  const maxFastsumByDiff = [0.70, 0.55, 0.40, 0.30][diffId] ?? 0.55;

  // Max Tech+Hairpin pro Difficulty
  c = counts();
  while (c.techy / Math.max(1, c.innerN) > maxTechyByDiff && c.techy > 0) {
    for (let i = n - 1; i >= 1; i--) {
      if (isTechy(anchors[i].char)) { anchors[i].char = 'flow'; break; }
    }
    c = counts();
  }

  // Max Straight+Fast pro Difficulty
  c = counts();
  while (c.fastsum / Math.max(1, c.innerN) > maxFastsumByDiff && c.fastsum > 1) {
    for (let i = n - 1; i >= 1; i--) {
      if (anchors[i].char === 'fast') { anchors[i].char = 'flow'; break; }
    }
    c = counts();
  }

  // GARANTIERTE HAIRPIN-Mindestanzahl pro Difficulty:
  //   Einfach:   0 (optional)
  //   Mittel:    >= 1 wenn >= 6 Sektoren
  //   Schwer:    >= 1 immer, >= 2 wenn >= 6 Sektoren
  //   Extrem:    >= 2 immer, >= 3 wenn >= 7 Sektoren
  const hairpinMinByDiff = (innerN) => {
    if (diffId <= 0) return 0;
    if (diffId === 1) return innerN >= 6 ? 1 : 0;
    if (diffId === 2) return innerN >= 6 ? 2 : 1;
    // extrem
    return innerN >= 7 ? 3 : 2;
  };

  c = counts();
  const needHairpins = hairpinMinByDiff(c.innerN);
  while (c.hairpins < needHairpins) {
    // Suche zuerst Kandidaten, die "fast", "flow" oder "mixed" sind und die
    // möglichst WEIT von einer existierenden Hairpin entfernt liegen.
    const hairpinPos = [];
    for (let i = 1; i < n; i++) if (anchors[i].char === 'hairpin') hairpinPos.push(i);
    const candidates = [];
    for (let i = 1; i < n; i++) {
      const ch = anchors[i].char;
      if (ch === 'flow' || ch === 'mixed' || ch === 'fast' || ch === 'tech') {
        // Min-Distanz zu existierender Hairpin
        let minDist = Infinity;
        for (const hp of hairpinPos) {
          const d = Math.min(Math.abs(i - hp), n - Math.abs(i - hp));
          if (d < minDist) minDist = d;
        }
        candidates.push({ i, minDist });
      }
    }
    if (candidates.length === 0) break;
    // Sortiere nach Distanz absteigend, deterministisch: bei Gleichstand
    // entscheidet rng().
    candidates.sort((a, b) => (b.minDist - a.minDist) || (rng() - 0.5));
    anchors[candidates[0].i].char = 'hairpin';
    c = counts();
  }

  // Mind. 1 markante Kurve (tech/hairpin) bei Strecken mit >= 5 inneren Sektoren
  c = counts();
  if (c.innerN >= 5 && c.techy === 0) {
    const candidates = [];
    for (let i = 1; i < n; i++) {
      if (anchors[i].char === 'flow' || anchors[i].char === 'mixed' || anchors[i].char === 'fast') {
        candidates.push(i);
      }
    }
    if (candidates.length > 0) {
      const idx = candidates[Math.floor(rng() * candidates.length)];
      anchors[idx].char = rng() < 0.65 ? 'tech' : 'hairpin';
    }
  }
}

/* ─── Shape-Score (Anti-Kreis) ──────────────────────────────────────── */

function shapeVariationScore(anchors) {
  if (!anchors || anchors.length < 3) return 0;

  let mnX = Infinity, mxX = -Infinity, mnZ = Infinity, mxZ = -Infinity;
  let sumX = 0, sumZ = 0;
  for (const a of anchors) {
    if (a.x < mnX) mnX = a.x;
    if (a.x > mxX) mxX = a.x;
    if (a.z < mnZ) mnZ = a.z;
    if (a.z > mxZ) mxZ = a.z;
    sumX += a.x; sumZ += a.z;
  }
  const w = mxX - mnX, h = mxZ - mnZ;
  const aabbAsym = (Math.max(w, h) - Math.min(w, h)) / Math.max(w, h);

  const cx = sumX / anchors.length, cz = sumZ / anchors.length;
  const radii = anchors.map(a => Math.hypot(a.x - cx, a.z - cz));
  const rMean = radii.reduce((p, q) => p + q, 0) / radii.length;
  const rStd  = Math.sqrt(radii.reduce((p, q) => p + (q - rMean) ** 2, 0) / radii.length);
  const radiusCv = rMean > 1e-3 ? rStd / rMean : 0;

  return aabbAsym * 0.6 + radiusCv * 1.2;
}

/* ─── Start-/Zielgerade explizit aufbauen ───────────────────────────── */
//
// Wir wollen einen klaren "Start-Bereich": kurze Gerade VOR und NACH der
// Startlinie (Anker 0). Dazu schieben wir zwei Hilfsanker ein:
//   anker[N-1] (Vorgänger) → ankerStartIn → anker0 (Linie) → ankerStartOut → anker[1]
// ankerStartIn und ankerStartOut liegen auf der Tangente des Anker-0,
// in einem definierten Abstand `straightLen`. Die Tangente des Anker 0
// ist dabei stabil aus seinen Original-Nachbarn berechnet.

function injectStartStraight(anchors, straightLen) {
  if (!anchors[0].tx || !anchors[0].tz) return; // sicherheits-fallback
  const a0 = anchors[0];
  const tx = a0.tx, tz = a0.tz;
  // Halb vor, halb nach der Linie (geringer Versatz, damit Linie mittig)
  const dBefore = straightLen * 0.45;
  const dAfter  = straightLen * 0.55;

  const before = {
    x: a0.x - tx * dBefore, z: a0.z - tz * dBefore,
    char: 'straight', layout: a0.layout,
    tx, tz,
  };
  const after = {
    x: a0.x + tx * dAfter, z: a0.z + tz * dAfter,
    char: 'straight', layout: a0.layout,
    tx, tz,
  };

  // Wir ändern Anker 0 ebenfalls in 'straight', damit er Teil der Geraden
  // ist (er sitzt auf der Linie).
  a0.char = 'straight';
  a0.tx = tx; a0.tz = tz; // belassen
  // Vor a0 einen Anker einfügen (am Ende der Liste, weil Liste zyklisch ist)
  anchors.push(before);
  // Nach a0 (Index 1) einen Anker einfügen
  anchors.splice(1, 0, after);
}

/* ─── Haupt-Generator ───────────────────────────────────────────────── */

/**
 * hasSelfIntersection – schneller Test auf echte Self-Intersection in
 * der geschlossenen Polyline. Endpunkte (geteilte Knotenpunkte) werden
 * via eps-Toleranz im segmentsIntersect ausgeschlossen.
 */
function hasSelfIntersection(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsIntersect(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * buildPolylineFromAnchors – baut die geschlossene Polyline aus den
 * fertig konfigurierten Ankern (mit Tangenten und Charakteren).
 */
function buildPolylineFromAnchors(rng, anchors, curveMul, settings = null) {
  const points = [{ x: anchors[0].x, z: anchors[0].z }];
  const sectorMeta = [];
  const N = anchors.length;
  for (let i = 0; i < N; i++) {
    const from = anchors[i];
    const to   = anchors[(i + 1) % N];
    const segPts = fillSectorBetween(rng, from, to, from.char, sectorMeta, curveMul, settings);
    for (const p of segPts) points.push(p);
  }
  if (points.length > 1) {
    const a = points[0], b = points[points.length - 1];
    if (Math.hypot(a.x - b.x, a.z - b.z) < 2.0) points.pop();
  }
  return { points, sectorMeta };
}

/**
 * tryGenerateAnchorSet – ein einzelner Versuch, ein Anker-Set zu bauen.
 * Wird vom Haupt-Generator mehrfach mit unterschiedlichen Seeds
 * aufgerufen, falls Überschneidungen auftreten.
 */
function tryGenerateAnchorSet(rng, settings, sectorCount, baseR, minAnchorSpacing, diffId) {
  let anchors = generateAnchors(rng, sectorCount, baseR, minAnchorSpacing);
  let score = shapeVariationScore(anchors);
  let attempts = 1;
  let antiCircleRerolls = 0;
  while (score < 0.22 && attempts < 5) {
    const candidate = generateAnchors(rng, sectorCount, baseR, minAnchorSpacing);
    const cScore = shapeVariationScore(candidate);
    attempts++;
    antiCircleRerolls++;
    if (cScore > score) { anchors = candidate; score = cScore; }
  }
  if (anchors[0]) {
    anchors[0].shapeScore = score;
    anchors[0].antiCircleRerolls = antiCircleRerolls;
  }

  anchors[0].char = 'straight';
  let lastChar = 'straight';
  let beforeLastChar = null;
  for (let i = 1; i < sectorCount; i++) {
    anchors[i].char = pickSectorCharacter(rng, settings, lastChar, beforeLastChar);
    beforeLastChar = lastChar;
    lastChar = anchors[i].char;
  }

  balanceSectorChars(anchors, rng, diffId);
  // Markante Sektoren gleichmäßig um die Runde verteilen (gegen
  // "Anfang easy → Ende schwer" und gegen Stakkato-Wiederholungen).
  antiClusterChars(anchors);

  // Anti-Gerade je Difficulty
  const straightLimitByDiff = [1.6, 1.4, 1.2, 1.0][diffId] ?? 1.4;
  const maxStraightLen = baseR * straightLimitByDiff;
  splitLongStraights(anchors, maxStraightLen, rng);

  computeAnchorTangents(anchors);

  const wantedStraight = settings.startStraightLength || 75;
  const startLen = Math.min(wantedStraight, baseR * 0.55);
  injectStartStraight(anchors, startLen);

  computeAnchorTangents(anchors);

  return anchors;
}

export function generateSectorTrack(rng, settings) {
  const diffId = settings.difficulty?.id ?? 1;
  const target = settings.targetSegments || 16;
  const minSec = 4 + diffId;
  const maxSec = 5 + diffId * 2;
  const desiredFromTarget = Math.round(3 + target / 5);
  const sectorCount = Math.max(minSec, Math.min(Math.max(maxSec, desiredFromTarget), 14));

  // KORRIDOR-BREITE: das ist der echte Außenmaß-zu-Außenmaß-Abstand, den
  // zwei getrennte Streckenteile NIE unterschreiten dürfen, sonst überlappen
  // sich Curbs und Wände. Wir nehmen großzügig:
  //   roadWidth + 2×(Curb 1.5 + WallGap 0.3 + Wall 0.85) + Sicherheits-Puffer
  // Curbs/Walls werden anderswo fest gebaut, Puffer = 4m extra Sichtraum.
  const roadW = settings.roadWidth || 18;
  const corridorWidth = roadW + 2 * (1.5 + 0.3 + 0.85) + 4;

  // baseR: hängt jetzt vom Korridor ab. Wir brauchen genug Platz für
  // sectorCount Korridore + Bezier-Schwung dazwischen. Faustformel:
  // Umfang ~ sectorCount × avgSectorLen; avgSectorLen >= 3 × corridorWidth
  // damit die Strecke nicht in sich selbst klemmt.
  const lengthScale = ((settings.startStraightLength || 75) / 75) * 0.85 + 0.15;
  const minBaseR = corridorWidth * 1.6 + sectorCount * corridorWidth * 0.55;
  const baseR = Math.max(minBaseR, (settings.baseRadius || 140) * 0.92) * lengthScale;

  // Anker-Spacing: muss MEHR sein als reine Korridorbreite, damit auch
  // S-Kurven zwischen zwei Ankern Platz haben (das Bezier schwingt aus).
  const minAnchorSpacing = corridorWidth * 1.8;
  const curveMul = 0.80 + diffId * 0.18;

  // Mindestabstand zwischen NICHT-benachbarten Polylinen-Punkten:
  // = Korridorbreite (zwei Streckenteile dürfen sich nicht annähern).
  const minPtSpacing = corridorWidth;

  let bestAnchors = null;
  let bestPoints  = null;
  let bestMeta    = null;
  let bestScore   = -Infinity;
  let overlapTries = 0;

  for (let attempt = 0; attempt < 8; attempt++) {
    const spacingBoost = 1.0 + Math.max(0, attempt - 1) * 0.20;
    const tryAnchors = tryGenerateAnchorSet(
      rng, settings, sectorCount, baseR, minAnchorSpacing * spacingBoost, diffId,
    );
    const { points, sectorMeta } = buildPolylineFromAnchors(rng, tryAnchors, curveMul, settings);

    // 4 starke Glättungs-Pässe direkt nach dem Bauen → Übergänge werden
    // weich, Mikro-Knicke verschwinden.
    let smoothed = smoothControlPoints(points, 4, 0.20);
    for (let extra = 0; extra < 10; extra++) {
      const c = countCorridorCollisions(smoothed, minPtSpacing);
      if (c === 0 && !hasSelfIntersection(smoothed)) break;
      smoothed = smoothControlPoints(smoothed, 1, 0.24);
    }

    const intersects = hasSelfIntersection(smoothed);
    const collisions = countCorridorCollisions(smoothed, minPtSpacing);

    let score = -collisions * 0.1;
    if (intersects) score -= 100;

    if (score > bestScore) {
      bestScore = score;
      bestAnchors = tryAnchors;
      bestPoints  = smoothed;
      bestMeta    = sectorMeta;
    }
    if (!intersects && collisions === 0) break;
    overlapTries++;
  }

  // Aggressives Smoothing falls noch Probleme da sind.
  if (hasSelfIntersection(bestPoints) || countCorridorCollisions(bestPoints, minPtSpacing) > 0) {
    for (let extra = 0; extra < 20; extra++) {
      bestPoints = smoothControlPoints(bestPoints, 1, 0.30);
      const ok = !hasSelfIntersection(bestPoints)
              && countCorridorCollisions(bestPoints, minPtSpacing) === 0;
      if (ok) break;
    }
  }

  // Letzter Notnagel: alle Sektoren auf flow setzen und neu bauen.
  if (hasSelfIntersection(bestPoints)) {
    for (let i = 1; i < bestAnchors.length; i++) {
      if (bestAnchors[i].char !== 'straight') bestAnchors[i].char = 'flow';
    }
    computeAnchorTangents(bestAnchors);
    const rebuilt = buildPolylineFromAnchors(rng, bestAnchors, 0.7, settings);
    bestPoints = smoothControlPoints(rebuilt.points, 5, 0.24);
    bestMeta = rebuilt.sectorMeta;
  }

  if (bestAnchors[0]) bestAnchors[0].overlapRetries = overlapTries;

  const meta = buildSegmentMetaFromSectors(bestMeta, bestPoints);
  return { points: bestPoints, meta, sectors: bestMeta, anchors: bestAnchors };
}

function buildSegmentMetaFromSectors(sectors, points) {
  const meta = {
    straights: 0, curves: 0, sCurves: 0, chicanes: 0,
    hairpins: 0, longCurves: 0, segmentTypes: [],
    totalLength: 0,
    sectorChars: [],
    longestStraight: 0,
    directionChanges: 0,
  };

  for (const s of sectors) {
    meta.sectorChars.push(s.char);
    switch (s.char) {
      case 'straight': meta.straights += 1; meta.segmentTypes.push('straight'); break;
      case 'fast':     meta.straights++; meta.longCurves++; meta.segmentTypes.push('fast');    break;
      case 'flow':     meta.curves++;    meta.longCurves++; meta.segmentTypes.push('flow');    break;
      case 'tech':     meta.sCurves++;   meta.chicanes++;   meta.segmentTypes.push('tech');    break;
      case 'hairpin':  meta.hairpins++;  meta.straights++;  meta.segmentTypes.push('hairpin'); break;
      default:         meta.curves += 2;                    meta.segmentTypes.push('mixed');   break;
    }
  }

  // Längste fortlaufende Gerade (sehr grobes Maß: aufeinander folgende
  // straight/fast Sektoren werden addiert)
  let runLen = 0;
  for (let i = 0; i < sectors.length; i++) {
    const s = sectors[i];
    if (s.char === 'straight' || s.char === 'fast') {
      runLen += s.length;
      if (runLen > meta.longestStraight) meta.longestStraight = runLen;
    } else {
      runLen = 0;
    }
  }

  // Richtungswechsel grob: Anzahl 'tech' + 'hairpin'-Übergänge
  for (const s of sectors) {
    if (s.char === 'tech' || s.char === 'hairpin') meta.directionChanges++;
  }

  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  meta.totalLength = total;

  return meta;
}
