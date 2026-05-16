/**
 * track-preview.js – Top-Down-Debug-Vorschau.
 *
 * Rendert eine Liste von Tracks (verschiedene Seeds & Settings) als
 * 2D-Canvas-Strecken. Zeigt pro Track die Segment-Statistiken aus
 * `segmentMeta`. Three.js wird NICHT geladen, weil wir nur den NodeGraph
 * brauchen.
 */

import { buildTopology } from './track/index.js';

function drawTrack(canvas, topo, opts = {}) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#13131f';
  ctx.fillRect(0, 0, w, h);

  const nodes = topo.graph.nodes;
  // AABB
  let mnX = Infinity, mxX = -Infinity, mnZ = Infinity, mxZ = -Infinity;
  for (const nd of nodes) {
    if (nd.pos.x < mnX) mnX = nd.pos.x;
    if (nd.pos.x > mxX) mxX = nd.pos.x;
    if (nd.pos.z < mnZ) mnZ = nd.pos.z;
    if (nd.pos.z > mxZ) mxZ = nd.pos.z;
  }
  const padScale = 0.85;
  const sx = (w * padScale) / Math.max(1, mxX - mnX);
  const sz = (h * padScale) / Math.max(1, mxZ - mnZ);
  const s = Math.min(sx, sz);
  const cx = (mnX + mxX) * 0.5;
  const cz = (mnZ + mxZ) * 0.5;
  const toX = (x) => w * 0.5 + (x - cx) * s;
  const toY = (z) => h * 0.5 + (z - cz) * s;

  // Straße
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#2e3138';
  ctx.lineWidth   = Math.max(2, (nodes[0]?.width || 18) * s);
  ctx.beginPath();
  nodes.forEach((nd, i) => {
    const X = toX(nd.pos.x), Y = toY(nd.pos.z);
    i === 0 ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y);
  });
  ctx.closePath();
  ctx.stroke();

  // Mittellinie (dünn)
  ctx.strokeStyle = '#7c5cfc';
  ctx.lineWidth   = 1.2;
  ctx.beginPath();
  nodes.forEach((nd, i) => {
    const X = toX(nd.pos.x), Y = toY(nd.pos.z);
    i === 0 ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y);
  });
  ctx.closePath();
  ctx.stroke();

  // Checkpoints
  for (const nd of nodes) {
    if (!nd.flags.checkpoint) continue;
    ctx.fillStyle = '#5cf4fc';
    ctx.beginPath();
    ctx.arc(toX(nd.pos.x), toY(nd.pos.z), 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Start
  const start = nodes.find(nd => nd.flags.startLine);
  if (start) {
    ctx.fillStyle = '#fc5c7d';
    ctx.beginPath();
    ctx.arc(toX(start.pos.x), toY(start.pos.z), 5, 0, Math.PI * 2);
    ctx.fill();
    // Pfeil in Tangentenrichtung
    const tx = start.pos.x + start.tangent.x * 30;
    const tz = start.pos.z + start.tangent.z * 30;
    ctx.strokeStyle = '#fc5c7d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toX(start.pos.x), toY(start.pos.z));
    ctx.lineTo(toX(tx),          toY(tz));
    ctx.stroke();
  }

  if (opts.label) {
    ctx.fillStyle = '#ededf5';
    ctx.font = '12px ui-monospace, Menlo, monospace';
    ctx.fillText(opts.label, 8, 16);
  }
}

/**
 * computeMetrics – leitet aus dem NodeGraph alle Anzeige-Metriken ab.
 * Reine Geometrie-Auswertung, hängt NICHT vom Generator-Typ ab (sector vs.
 * segment), sodass beide Pfade vergleichbare Werte produzieren.
 */
function computeMetrics(topo) {
  const m = topo.segmentMeta || {};
  const nodes = topo.graph.nodes;
  const n = nodes.length;

  // Bend pro Node (rad): Winkel zwischen ein- und ausgehender Tangente.
  // straight ≈ 0, gerade Strecke; nahe π wäre 180°-Knick.
  const bends = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = nodes[(i - 1 + n) % n];
    const b = nodes[i];
    const c = nodes[(i + 1) % n];
    const ax = b.pos.x - a.pos.x, az = b.pos.z - a.pos.z;
    const bx = c.pos.x - b.pos.x, bz = c.pos.z - b.pos.z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la < 1e-6 || lb < 1e-6) { bends[i] = 0; continue; }
    let cos = (ax * bx + az * bz) / (la * lb);
    if (cos > 1) cos = 1; else if (cos < -1) cos = -1;
    bends[i] = Math.acos(cos);
  }

  // Heading-Varianz: Streuung der Tangenten-Winkel (in Grad).
  // Bei reinem Oval ist diese Varianz NICHT viel anders als bei Rundkurs;
  // wichtiger ist die *bend*-Varianz, die uns sagt, ob es Kurven UND Geraden
  // gibt (≠ konstante Krümmung).
  const bendDeg = bends.map(b => b * 180 / Math.PI);
  const bendMean = bendDeg.reduce((a, b) => a + b, 0) / n;
  const bendVar = Math.sqrt(bendDeg.reduce((s, v) => s + (v - bendMean) ** 2, 0) / n);

  // Geraden-Detektion: zusammenhängende Nodes mit bend < 1.0°
  // Längste Gerade = max akkumulierte Bogenlänge solcher Folgen.
  let longestStraight = 0, currentStraight = 0;
  for (let i = 0; i < n; i++) {
    const segLen = i < n - 1
      ? Math.hypot(nodes[i + 1].pos.x - nodes[i].pos.x, nodes[i + 1].pos.z - nodes[i].pos.z)
      : Math.hypot(nodes[0].pos.x - nodes[i].pos.x, nodes[0].pos.z - nodes[i].pos.z);
    if (bendDeg[i] < 1.5) {
      currentStraight += segLen;
      if (currentStraight > longestStraight) longestStraight = currentStraight;
    } else {
      currentStraight = 0;
    }
  }

  // Schärfste Kurve: max bend (in Grad). Approximierter Radius = nodeSpacing/bend.
  let sharpest = 0;
  for (const b of bendDeg) if (b > sharpest) sharpest = b;
  const nodeSpacing = topo.settings.nodeSpacing || 8;
  const sharpestRadius = sharpest > 0.5
    ? (nodeSpacing / (sharpest * Math.PI / 180)).toFixed(0)
    : '∞';

  // Mittlerer Kurvenradius: über alle Nodes mit bend > 2°
  let radiusSum = 0, radiusCount = 0;
  for (const b of bendDeg) {
    if (b > 2.0) {
      radiusSum += nodeSpacing / (b * Math.PI / 180);
      radiusCount++;
    }
  }
  const avgRadius = radiusCount > 0 ? (radiusSum / radiusCount).toFixed(0) : '–';

  // Technicality-Score (0..100):
  //   Anteil der Nodes mit bend > 8° (enge Stelle) im Verhältnis zu allen
  //   Nodes mit bend > 1.5° (= alle Nicht-Gerade-Nodes).
  const cornerNodes = bendDeg.filter(b => b > 1.5).length;
  const tightNodes = bendDeg.filter(b => b > 8.0).length;
  const techScore = cornerNodes > 0 ? Math.round((tightNodes / cornerNodes) * 100) : 0;

  // Flow-Score (0..100):
  //   Anteil der Nodes mit moderatem Bend (2°..6°) – fließende Kurven.
  //   Hoher Flow = lange Sweeps. Inverses Tech: kann beides hoch sein, dann
  //   ist die Strecke eben „abwechslungsreich“.
  const flowNodes = bendDeg.filter(b => b >= 2.0 && b <= 6.0).length;
  const flowScore = cornerNodes > 0 ? Math.round((flowNodes / cornerNodes) * 100) : 0;

  // Asymmetrie-Score: Wie unrund ist die AABB?
  // (max(w,h) - min(w,h)) / max(w,h). 0 = quadratisch, ~0.5 = klassisches Oval.
  let mnX = Infinity, mxX = -Infinity, mnZ = Infinity, mxZ = -Infinity;
  for (const nd of nodes) {
    if (nd.pos.x < mnX) mnX = nd.pos.x;
    if (nd.pos.x > mxX) mxX = nd.pos.x;
    if (nd.pos.z < mnZ) mnZ = nd.pos.z;
    if (nd.pos.z > mxZ) mxZ = nd.pos.z;
  }
  const w = mxX - mnX, h = mxZ - mnZ;
  const aabbAsym = (Math.max(w, h) - Math.min(w, h)) / Math.max(w, h);

  // Sektor-Count: aus sectorChars wenn vorhanden, sonst aus segmentTypes
  const sectorCount = (m.sectorChars && m.sectorChars.length)
    || (m.segmentTypes && m.segmentTypes.length)
    || 0;

  return {
    sectorCount,
    sectorChars: m.sectorChars || null,
    techScore,
    flowScore,
    aabbAsym,
    bendVar,
    avgRadius,
    sharpestRadius,
    sharpestBend: sharpest.toFixed(1),
    longestStraight: longestStraight.toFixed(0),
    totalLength: (m.totalLength || topo.graph.totalLength || 0).toFixed(0),
  };
}

function fmtMeta(topo) {
  const m = topo.segmentMeta;
  if (!m) return '(no segment meta)';
  const mt = computeMetrics(topo);

  const chars = mt.sectorChars
    ? mt.sectorChars.join(' → ')
    : (m.segmentTypes || []).slice(0, 6).join(' → ');

  const fallback = topo.repair.fellBack ? '  [FALLBACK→OVAL]' : '';

  return [
    `sectors:    ${mt.sectorCount}${fallback}`,
    `chars:      ${chars}`,
    `tech / flow: ${mt.techScore}% / ${mt.flowScore}%`,
    `asym(AABB): ${mt.aabbAsym.toFixed(2)}    bendVar: ${mt.bendVar.toFixed(1)}°`,
    `avg R: ${mt.avgRadius} m   tight R: ${mt.sharpestRadius} m (${mt.sharpestBend}°)`,
    `longest straight: ${mt.longestStraight} m`,
    `total length:     ${mt.totalLength} m`,
  ].join('\n');
}

function summary(topo) {
  const mt = computeMetrics(topo);
  return {
    type:        topo.settings.trackType.id,
    difficulty:  topo.settings.difficulty.id,
    length:      topo.settings.length.id,
    nodes:       topo.graph.nodes.length,
    totalLength: +(+mt.totalLength).toFixed(2),
    laps:        topo.settings.laps,
    repaired:    topo.repair.repaired,
    fellBack:    topo.repair.fellBack,
    fellBackReason: topo.repair.fellBackReason || null,
    worstBend:   topo.repair.worstBend ? +topo.repair.worstBend.toFixed(3) : null,
    segments:    topo.segmentMeta || null,
    sectorCount: mt.sectorCount,
    sectorChars: mt.sectorChars,
    techScore:   mt.techScore,
    flowScore:   mt.flowScore,
    aabbAsym:    +mt.aabbAsym.toFixed(2),
    bendVar:     +mt.bendVar.toFixed(1),
    avgRadius:   mt.avgRadius,
    sharpestRadius: mt.sharpestRadius,
    longestStraight: +mt.longestStraight,
  };
}

function buildCard(container, label, topo) {
  const card = document.createElement('div');
  card.className = 'card';
  const cv = document.createElement('canvas');
  cv.width = 360; cv.height = 360;
  card.appendChild(cv);

  const pre = document.createElement('pre');
  pre.textContent = fmtMeta(topo);
  card.appendChild(pre);

  drawTrack(cv, topo, { label });
  container.appendChild(card);
}

function getSeeds() {
  // Wenn ?random=... in der URL steht, würfeln wir 6 frische Seeds.
  // Sonst die Default-Seeds (deterministische Reproduzierbarkeit).
  const url = new URL(window.location.href);
  if (url.searchParams.has('random')) {
    const out = [];
    for (let i = 0; i < 6; i++) {
      if (globalThis.crypto && globalThis.crypto.getRandomValues) {
        const buf = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buf);
        out.push(buf[0] >>> 0);
      } else {
        out.push(Math.floor(Math.random() * 0xFFFFFFFF) >>> 0);
      }
    }
    return out;
  }
  return [0xCAFE1234, 0x1234ABCD, 0xDEADBEEF, 0x42424242, 0x99999999, 0xACE0FACE];
}

function run() {
  const root = document.getElementById('grid');
  if (!root) {
    console.error('track-preview: #grid fehlt');
    return;
  }

  const seeds = getSeeds();
  const diffs = [0, 1, 2, 3];

  const summaries = [];
  for (const d of diffs) {
    for (const seed of seeds) {
      const topo = buildTopology({ seed, difficulty: d, length: 1, type: 'classic' });
      buildCard(root, `seed=${seed.toString(16)} diff=${d}`, topo);
      summaries.push(summary(topo));
    }
  }

  // Bonus-Reihe: track-types
  const div = document.createElement('h2');
  div.textContent = 'Track-Types (gleicher Seed)';
  root.appendChild(div);
  for (const t of ['classic', 'flowing', 'technical', 'oval']) {
    const topo = buildTopology({ seed: 0xCAFE1234, difficulty: 1, length: 1, type: t });
    buildCard(root, `type=${t}`, topo);
    summaries.push(summary(topo));
  }

  // Bonus-Reihe: length-Skala
  const div2 = document.createElement('h2');
  div2.textContent = 'Length-Skala (gleicher Seed)';
  root.appendChild(div2);
  for (const L of [0, 1, 2, 3]) {
    const topo = buildTopology({ seed: 0x42424242, difficulty: 2, length: L, type: 'classic' });
    buildCard(root, `length=${L}`, topo);
    summaries.push(summary(topo));
  }

  window.__trackPreview = summaries;
  console.log('[track-preview] generated', summaries.length, 'tracks. window.__trackPreview enthält Stats.');
}

run();
