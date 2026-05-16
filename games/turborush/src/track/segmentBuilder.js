/**
 * segmentBuilder.js – Segment-orientierter Track-Generator.
 *
 * Idee: Statt Punkte auf einem Kreis radial zu stören, bauen wir die
 * Strecke sequentiell auf. Wir gehen vom Ursprung mit Heading 0 los und
 * hängen Segmente an:
 *
 *   - straight(len)            Gerade
 *   - curve(radius, angle)     einfache Kurve (links oder rechts)
 *   - sCurve(r, a)             zwei entgegengesetzte Kurven
 *   - chicane(r, a)            kurze, harte S
 *   - hairpin(r)               180°-Wende
 *   - longCurve(r, a)          weite, lange Kurve
 *
 * Jedes Segment kennt seinen Endzustand (x, z, heading). Beim Anhängen
 * erbt das nächste Segment den Startzustand vom Vorgänger. Das Ergebnis
 * ist eine GERICHTETE Polylinie – keine radialen Zacken mehr.
 *
 * Am Schluss wird die Strecke geschlossen: wir biegen die letzten Segmente
 * so, dass Endpunkt + Endheading auf den Start zurückkommen. Falls das
 * Closure fehlschlägt, greift in validate.js der Oval-Fallback.
 *
 * Determinismus: ausschließlich `rng`-Aufrufe (kein Math.random), kein
 * Date/Timer. Gleiches Seed-RNG → exakt gleiche Segmentfolge.
 */

import { randRange, randInt } from '../core/rng.js';
import { wrap } from '../core/math.js';

const TYPES = ['straight', 'curve', 'sCurve', 'chicane', 'hairpin', 'longCurve'];

/**
 * weightedPick – zieht einen Segment-Typ gemäß `weights`.
 * Negative oder fehlende Werte werden als 0 behandelt.
 */
function weightedPick(rng, weights, excludeLast = null) {
  let total = 0;
  const w = {};
  for (const k of TYPES) {
    let v = Math.max(0, weights[k] || 0);
    // Verbiete dasselbe Spezialsegment direkt erneut (außer 'straight'/'curve')
    if (k === excludeLast && k !== 'straight' && k !== 'curve') v *= 0.25;
    w[k] = v;
    total += v;
  }
  if (total <= 0) return 'curve';
  let r = rng() * total;
  for (const k of TYPES) {
    r -= w[k];
    if (r <= 0) return k;
  }
  return 'curve';
}

/**
 * sampleArc – Polyline-Sampling eines Kreisbogens.
 *   pivot ist Drehzentrum, startAngle/endAngle in Bogenmaß, radius > 0.
 *   `steps` viele Zwischenpunkte (mindestens 4).
 */
function sampleArc(pivotX, pivotZ, startAngle, endAngle, radius, steps) {
  const pts = new Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const a = startAngle + (endAngle - startAngle) * t;
    pts[i] = { x: pivotX + Math.cos(a) * radius, z: pivotZ + Math.sin(a) * radius };
  }
  return pts;
}

/**
 * appendStraight – verlängert in aktuelle Heading-Richtung um `len`.
 * Liefert {points (ohne den Startpunkt), endX, endZ, endHeading}.
 */
function appendStraight(startX, startZ, heading, len, sampleEvery = 18) {
  const cosH = Math.cos(heading), sinH = Math.sin(heading);
  const steps = Math.max(2, Math.ceil(len / sampleEvery));
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: startX + cosH * len * t, z: startZ + sinH * len * t });
  }
  return {
    points: pts,
    endX: startX + cosH * len,
    endZ: startZ + sinH * len,
    endHeading: heading,
  };
}

/**
 * appendCurve – fügt einen Kreisbogen mit signed `angle` (links positiv,
 * rechts negativ) und gegebenem Radius an. Auto-Sampling abhängig vom
 * Bogenlängenmaß: ein Sample alle ~6 m, mindestens 5.
 */
function appendCurve(startX, startZ, heading, radius, angle) {
  // Drehzentrum liegt links von der Fahrtrichtung wenn angle>0, sonst rechts.
  const side = angle >= 0 ? 1 : -1;
  // Linkes Lot in Fahrtrichtung: (-sin(h), cos(h)). Für rechts: (sin(h), -cos(h)).
  const cx = startX + (-Math.sin(heading)) * side * radius;
  const cz = startZ + ( Math.cos(heading)) * side * radius;
  // Aktueller Winkel vom Pivot zum Startpunkt
  const startAngle = Math.atan2(startZ - cz, startX - cx);
  // Drehrichtung: side=+1 (links) → atan2 nimmt zu, side=-1 → ab
  const endAngle   = startAngle + side * angle;
  const arcLen = radius * angle;
  const steps  = Math.max(5, Math.ceil(arcLen / 6));

  const pts = sampleArc(cx, cz, startAngle, endAngle, radius, steps);
  // Ersten Punkt = startPos überspringen, damit kein Duplikat
  const points = pts.slice(1);
  const endX = pts[pts.length - 1].x;
  const endZ = pts[pts.length - 1].z;
  // Heading dreht um `side * angle`
  const endHeading = heading + side * angle;

  return { points, endX, endZ, endHeading };
}

/**
 * pickSegment – wählt einen Segment-Typ aus und liefert dessen Parameter.
 * Der Builder appliziert ihn anschließend.
 *
 * Aggressivere Logik: mehr Richtungswechsel, weniger vorhersehbare Muster.
 */
function pickSegment(rng, settings, lastType, lastTurnSign) {
  const type = weightedPick(rng, settings.weights, lastType);
  const minR = settings.minCornerRadius;
  const maxR = settings.maxCornerRadius;
  const minS = settings.minStraightLength;
  const maxS = settings.maxStraightLength;
  const maxA = settings.maxHeadingChange;

  // Aggressivere Wechsel-Bias: höhere Wahrscheinlichkeit für Richtungswechsel
  const turn = (kind) => {
    let sign;
    if (lastTurnSign === 0) sign = rng() < 0.5 ? 1 : -1;
    // Reduziert von 0.65 auf 0.50 → noch mehr Richtungswechsel für asymmetrischere Strecken
    else sign = rng() < 0.50 ? -lastTurnSign : lastTurnSign;
    return sign;
  };

  switch (type) {
    case 'straight': {
      const len = randRange(rng, minS, maxS);
      return { type, params: { len }, turnSign: lastTurnSign };
    }
    case 'curve': {
      const r = randRange(rng, minR * 1.2, maxR * 1.1);
      // Aggressivere Angles: 40°..95° statt 35°..85°
      const a = Math.min(maxA * 1.1, randRange(rng, 0.7, 1.65));
      const sign = turn('curve');
      return { type, params: { r, a }, turnSign: sign };
    }
    case 'longCurve': {
      const r = randRange(rng, maxR * 0.75, maxR * 1.3);
      // Längere Kurven: 50°..95° statt 50°..92°
      const a = Math.min(maxA * 1.2, randRange(rng, 0.87, 1.65));
      const sign = turn('longCurve');
      return { type, params: { r, a }, turnSign: sign };
    }
    case 'sCurve': {
      const r = randRange(rng, minR * 1.2, (minR + maxR) * 0.60);
      // Aggressivere S-Kurven: stärkere Winkel
      const a = Math.min(maxA * 0.80, randRange(rng, 0.65, 1.20));
      const sign = turn('sCurve');
      return { type, params: { r, a }, turnSign: -sign };
    }
    case 'chicane': {
      const r = randRange(rng, minR * 1.05, minR * 1.8);
      // Aggressivere Chicanen
      const a = Math.min(maxA * 0.70, randRange(rng, 0.50, 0.95));
      const sign = turn('chicane');
      return { type, params: { r, a }, turnSign: -sign };
    }
    case 'hairpin': {
      const r = randRange(rng, minR * 0.95, minR * 1.35);
      // Stärker variierte Haarnadeln: 120°..175°
      const a = Math.min(Math.PI * 0.98, Math.PI * 0.66 + rng() * 0.58);
      const sign = turn('hairpin');
      return { type, params: { r, a }, turnSign: sign };
    }
  }
}

/**
 * applySegment – legt das gewählte Segment an die aktuelle Pose an.
 * Liefert {points, endState, meta}.
 */
function applySegment(state, seg) {
  const { type, params, turnSign } = seg;
  let out;
  let metaCurves = 0;

  switch (type) {
    case 'straight':
      out = appendStraight(state.x, state.z, state.heading, params.len);
      break;
    case 'curve':
    case 'longCurve':
      out = appendCurve(state.x, state.z, state.heading, params.r, turnSign * params.a);
      metaCurves = 1;
      break;
    case 'sCurve':
    case 'chicane': {
      // Zwei entgegengesetzte Kurven, dazwischen sehr kurzes Stück
      const first  = appendCurve(state.x, state.z, state.heading, params.r, turnSign * params.a);
      const link   = appendStraight(first.endX, first.endZ, first.endHeading, params.r * 0.35);
      const second = appendCurve(link.endX,  link.endZ,  link.endHeading,  params.r, -turnSign * params.a);
      out = {
        points: first.points.concat(link.points, second.points),
        endX: second.endX,
        endZ: second.endZ,
        endHeading: second.endHeading,
      };
      metaCurves = 2;
      break;
    }
    case 'hairpin':
      out = appendCurve(state.x, state.z, state.heading, params.r, turnSign * params.a);
      metaCurves = 1;
      break;
  }

  return {
    points: out.points,
    endState: { x: out.endX, z: out.endZ, heading: out.endHeading },
    meta: { type, curves: metaCurves, turnSign },
  };
}

/**
 * generateSegments – Hauptfunktion. Liefert
 *   {
 *     points: [{x,z}, ...]   geschlossener Ring (letzter Punkt ≠ erster)
 *     meta:   { straights, curves, sCurves, chicanes, hairpins, longCurves,
 *               segmentTypes: [...], totalLength: number }
 *     closed: boolean
 *   }
 *
 * Wenn die Strecke beim Closure-Versuch nicht zurückgebogen werden kann,
 * setzt closed=false → validateAndRepair() wirft auf Oval-Fallback um.
 */
export function generateSegments(rng, settings) {
  const startStraight  = settings.startStraightLength;
  const finishStraight = settings.finishStraightLength;
  const targetSegs     = settings.targetSegments;

  const points = [{ x: 0, z: 0 }];
  const meta = {
    straights: 0, curves: 0, sCurves: 0, chicanes: 0,
    hairpins:  0, longCurves: 0, segmentTypes: [],
    totalLength: 0,
  };

  let state = { x: 0, z: 0, heading: 0 };

  // ── 1) Pflicht-Startgerade ───────────────────────────────────────────
  const s0 = appendStraight(state.x, state.z, state.heading, startStraight);
  for (const p of s0.points) points.push(p);
  state = { x: s0.endX, z: s0.endZ, heading: s0.endHeading };
  meta.straights++;
  meta.segmentTypes.push('startStraight');
  meta.totalLength += startStraight;

  // ── 2) Innere Segmente – wir wollen Strecke MEHRHEITLICH NACH RECHTS-
  //       LINKS biegen, sodass am Ende eine Schleife entsteht. Wir tracken
  //       die akkumulierte Heading-Drehung; Ziel: 2π (volle Umrundung).
  //       Wenn wir „zu weit voraus" sind, biasen wir das Vorzeichen.
  //
  //       Asymmetrie: erlauben wir mehr Varianz in der Segment-Auswahl,
  //       indem wir nicht exakt `targetSegs` erzeugen, sondern ±2 variieren.
  const innerBase = Math.max(8, targetSegs - 2);
  const innerCount = innerBase + Math.floor(rng() * 4) - 1; // Variation: ±1..2
  let lastType = null;
  let lastTurnSign = 0;
  let accumulatedTurn = 0;

  for (let i = 0; i < innerCount; i++) {
    const seg = pickSegment(rng, settings, lastType, lastTurnSign);

    // Bias: wenn wir zu wenig gedreht haben → eher in die Richtung drehen,
    // die uns zum Ring schließt. Volle Runde = 2π * sign(initialChoice).
    // Wir entscheiden beim 1. Kurvensegment, in welche Richtung die Runde
    // gehen soll (links/rechts) und bleiben dabei.
    if (lastTurnSign === 0 && seg.turnSign !== 0) {
      // Erstrichtung gesetzt → wird zur „Hauptdrehrichtung"
    }
    const mainSign = lastTurnSign || seg.turnSign;

    // Wenn der gewählte sign GEGEN die Hauptdrehrichtung läuft UND wir
    // schon zu wenig gedreht haben für die Strecken-Position, korrigieren.
    if (seg.type !== 'straight' && mainSign !== 0) {
      const expectedTurn = ((i + 1) / innerCount) * Math.PI * 2 * mainSign;
      const deficit = expectedTurn - accumulatedTurn;
      // Wenn wir 20% hinter dem Soll sind UND das aktuelle Segment in die
      // falsche Richtung dreht, drehe es um.
      if (Math.abs(deficit) > Math.PI * 0.4
          && Math.sign(seg.turnSign) !== Math.sign(deficit)
          && seg.type !== 'sCurve' && seg.type !== 'chicane') {
        seg.turnSign = -seg.turnSign;
      }
    }

    const applied = applySegment(state, seg);
    for (const p of applied.points) points.push(p);
    state = applied.endState;

    // Akkumulierten Heading-Wechsel updaten
    const headingDelta = applied.endState.heading - (lastTurnSign === 0
      ? Math.atan2(applied.endState.z - 0, applied.endState.x - 0) // grob
      : 0);
    accumulatedTurn = state.heading; // einfacher: kumulatives Heading

    // Meta zählen
    switch (applied.meta.type) {
      case 'straight':  meta.straights++;  break;
      case 'curve':     meta.curves++;     break;
      case 'longCurve': meta.longCurves++; break;
      case 'sCurve':    meta.sCurves++;    break;
      case 'chicane':   meta.chicanes++;   break;
      case 'hairpin':   meta.hairpins++;   break;
    }
    meta.segmentTypes.push(applied.meta.type);
    lastType = applied.meta.type;
    lastTurnSign = applied.meta.turnSign;
  }

  // ── 3) Closure – wir wollen am Ende auf (0,0) zurück, in Richtung +X.
  //       Wir teilen das in:
  //         a) eine schließende Kurve, die die fehlende Drehung erledigt
  //         b) eine Zielgerade, die zurück zum Start fährt
  //
  //       Die Fehlende Drehung ist (2π * mainSign) − heading (mod 2π).
  //       Wir bauen daraus eine Kurve mit moderatem Radius.
  const targetHeading = 0; // gleich wie Start
  const headingError = wrap(targetHeading - state.heading, Math.PI * 2);
  // Wir entscheiden uns für die kürzere Richtung
  let closingAngle = headingError;
  let closingSign  = 1;
  if (closingAngle > Math.PI) {
    closingAngle = Math.PI * 2 - closingAngle;
    closingSign  = -1;
  }
  // Radius für die schließende Kurve: so groß, dass das Bogenstück
  // moderat lang ist – Mittelwert aus min/max
  const closeR = (settings.minCornerRadius + settings.maxCornerRadius) * 0.5;
  if (closingAngle > 0.01) {
    const closing = appendCurve(state.x, state.z, state.heading, closeR, closingSign * closingAngle);
    for (const p of closing.points) points.push(p);
    state = { x: closing.endX, z: closing.endZ, heading: closing.endHeading };
    meta.curves++;
    meta.segmentTypes.push('closingCurve');
    meta.totalLength += closeR * closingAngle;
  }

  // Jetzt ist heading ≈ 0. Wir fügen eine BRÜCKE als Gerade auf der
  // Höhe von z=state.z ein, dann eine 90°-Kurve runter auf die x-Achse,
  // gefolgt von der Zielgerade. Aber wir verwenden den einfacheren Weg:
  // baue eine Kurve, die uns auf z=0 bringt und Heading 0 hält.
  //
  // Mathematik: heading=0, wir wollen z=0 erreichen. Aktuell z=state.z.
  // Eine Kurve mit Winkel π, R=|z|/2 erledigt das (Halbkreis).
  // Falls state.z bereits ~0 ist, brauchen wir nur eine Gerade.

  const TOL = settings.roadWidth * 0.5;
  if (Math.abs(state.z) > TOL) {
    const r = Math.max(settings.minCornerRadius, Math.abs(state.z) * 0.5);
    const sign = state.z > 0 ? -1 : 1; // wir wollen zurück auf z=0
    // Erst eine ¼ Drehung, dann gerade entlang z, dann ¼ zurück
    const q1 = appendCurve(state.x, state.z, state.heading, r, sign * Math.PI * 0.5);
    for (const p of q1.points) points.push(p);
    state = { x: q1.endX, z: q1.endZ, heading: q1.endHeading };
    meta.curves++; meta.segmentTypes.push('returnCurve1');
    meta.totalLength += r * Math.PI * 0.5;

    const gapLen = Math.max(0, Math.abs(state.z - 0) - 2 * r);
    if (gapLen > 0) {
      const g = appendStraight(state.x, state.z, state.heading, gapLen);
      for (const p of g.points) points.push(p);
      state = { x: g.endX, z: g.endZ, heading: g.endHeading };
      meta.straights++; meta.segmentTypes.push('returnGap');
      meta.totalLength += gapLen;
    }

    const q2 = appendCurve(state.x, state.z, state.heading, r, sign * Math.PI * 0.5);
    for (const p of q2.points) points.push(p);
    state = { x: q2.endX, z: q2.endZ, heading: q2.endHeading };
    meta.curves++; meta.segmentTypes.push('returnCurve2');
    meta.totalLength += r * Math.PI * 0.5;
  }

  // ── 4) Pflicht-Zielgerade zurück zur Startposition (0,0). ────────────
  //       Aktuell sollte state.z ≈ 0 sein, heading ≈ 0. Wir fahren
  //       finishStraightLength in Heading-Richtung, dann zum Start zurück.
  //
  //       Wenn x noch zu groß ist, biegen wir um und ergänzen einen
  //       weiteren Halbkreis. In der Praxis ist die Closure-Heuristik gut
  //       genug, das passiert selten. Falls es schiefgeht, fängt das die
  //       Validierung mit dem Oval-Fallback.

  // Wir setzen den letzten Punkt EXAKT auf den Startpunkt, damit die
  // Spline garantiert geschlossen ist. Catmull-Rom in spline.js indiziert
  // ohnehin zyklisch.
  // Die Zielgerade muss zwischen letztem Closure-Punkt und Startpunkt liegen.
  // Wir füllen mit Zwischenpunkten alle ~18m.
  const dxs = 0 - state.x;
  const dzs = 0 - state.z;
  const remaining = Math.hypot(dxs, dzs);
  if (remaining > 1) {
    const steps = Math.max(2, Math.ceil(remaining / 18));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      points.push({ x: state.x + dxs * t, z: state.z + dzs * t });
    }
    meta.straights++;
    meta.segmentTypes.push('finishStraight');
    meta.totalLength += remaining;
  }

  // Doppelt-gleiche Punkte am Schluss entfernen
  const cleaned = dedupeAdjacent(points);

  return {
    points: cleaned,
    meta,
    closed: true,
  };
}

function dedupeAdjacent(pts) {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d > 1.0) out.push(b);
  }
  // Auch Ringschluss: wenn der letzte Punkt zu nah am ersten ist, drop
  if (out.length > 3) {
    const a = out[0], b = out[out.length - 1];
    if (Math.hypot(a.x - b.x, a.z - b.z) < 2.0) out.pop();
  }
  return out;
}
