/**
 * seed-lab.js – Entwickler-/Testing-Debug-Tool (v3).
 *
 * Funktionsumfang:
 *   - Manuelle Seed-Eingabe + Random-Seed/Random-All
 *   - Diff-Sweep / Length-Sweep / 8× Random Batch
 *   - Top-Down-Vorschau pro Strecke mit Metriken
 *   - Fahrbarer Test-Modus mit dem ECHTEN Spiel-Auto (CarFactory aus
 *     car.js) → gleiche Physik, Steuerung, Drift, Boost, Kollisionen
 *     wie im normalen Spiel.
 *   - 3D-Debug-Marker (Checkpoints, Nodes, Anker, Tangenten-Pfeile,
 *     Curvature-Heatmap, Wand-Linien, Start-Linien-Anzeige) – alle
 *     per Toggle an-/abschaltbar.
 *   - Live-Debug-Panel mit Auto-, Strecken- und Debug-Daten.
 *
 * WICHTIG: NICHTS hier ändert die normale Spielseite. Wir nutzen das
 * globale CarFactory lediglich READ-ONLY (es ist eine Factory, jede
 * create()-Instanz ist isoliert).
 */

import { buildTopology, generateTrack } from './track/index.js';

// ─── DOM ─────────────────────────────────────────────────────────────────
const els = {
  seed:        document.getElementById('seedInput'),
  diff:        document.getElementById('diffInput'),
  len:         document.getElementById('lenInput'),
  type:        document.getElementById('typeInput'),
  obsCount:    document.getElementById('obstacleCountInput'),
  hudMode:     document.getElementById('hudModeInput'),
  grid:        document.getElementById('grid'),
  sidebar:     document.getElementById('sidebar'),
  sbInfo:      document.getElementById('sbInfo'),
  btnGen:      document.getElementById('btnGen'),
  btnRand:     document.getElementById('btnRandom'),
  btnRandAll:  document.getElementById('btnRandomAll'),
  btnBatch:    document.getElementById('btnBatch'),
  btnSweep:    document.getElementById('btnSweep'),
  btnLen:      document.getElementById('btnLen'),
  btnClear:    document.getElementById('btnClear'),
  drive:       document.getElementById('driveOverlay'),
  driveCv:     document.getElementById('driveCanvas'),
  driveExit:   document.getElementById('driveExit'),
  driveHud:    document.getElementById('driveHud'),
  drivePanel:  document.getElementById('drivePanel'),
  tgCheck:     document.getElementById('tgCheckpoints'),
  tgNodes:     document.getElementById('tgNodes'),
  tgAnchors:   document.getElementById('tgAnchors'),
  tgArrows:    document.getElementById('tgArrows'),
  tgHeatmap:   document.getElementById('tgHeatmap'),
  tgWalls:     document.getElementById('tgWalls'),
  tgStartline: document.getElementById('tgStartline'),
  tgSyncGhost: document.getElementById('tgSyncGhost'),
};

// ─── Seed-Helfer ─────────────────────────────────────────────────────────
function parseSeed(str) {
  const s = String(str || '').trim().toLowerCase();
  if (!s) return Math.floor(Math.random() * 0xFFFFFFFF) >>> 0;
  if (s.startsWith('0x')) return (parseInt(s.slice(2), 16) >>> 0) || 0xCAFE1234;
  if (/^[0-9]+$/.test(s)) return (parseInt(s, 10) >>> 0) || 0xCAFE1234;
  if (/^[0-9a-f]+$/.test(s)) return (parseInt(s, 16) >>> 0) || 0xCAFE1234;
  let h = 0x811C9DC5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function randomSeed() {
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] >>> 0;
  }
  return Math.floor(Math.random() * 0xFFFFFFFF) >>> 0;
}

const fmtSeed = (n) => '0x' + (n >>> 0).toString(16).padStart(8, '0');

// ─── Metriken ────────────────────────────────────────────────────────────
function computeMetrics(topo) {
  const m = topo.segmentMeta || {};
  const nodes = topo.graph.nodes;
  const n = nodes.length;
  const nodeSpacing = topo.settings.nodeSpacing || 8;

  // Bend-Verteilung pro Node (in Grad)
  const bendDeg = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = nodes[(i - 1 + n) % n].pos;
    const b = nodes[i].pos;
    const c = nodes[(i + 1) % n].pos;
    const ax = b.x - a.x, az = b.z - a.z;
    const bx = c.x - b.x, bz = c.z - b.z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la < 1e-6 || lb < 1e-6) { bendDeg[i] = 0; continue; }
    let cos = (ax * bx + az * bz) / (la * lb);
    if (cos > 1) cos = 1; else if (cos < -1) cos = -1;
    bendDeg[i] = Math.acos(cos) * 180 / Math.PI;
  }

  // Längste Gerade (bend < 1.5°)
  let longestStraight = 0, currentStraight = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const segLen = Math.hypot(nodes[j].pos.x - nodes[i].pos.x, nodes[j].pos.z - nodes[i].pos.z);
    if (bendDeg[i] < 1.5) {
      currentStraight += segLen;
      if (currentStraight > longestStraight) longestStraight = currentStraight;
    } else currentStraight = 0;
  }

  // Radien
  let sharpest = 0;
  let radiusSum = 0, radiusCount = 0;
  for (const b of bendDeg) {
    if (b > sharpest) sharpest = b;
    if (b > 2.0) { radiusSum += nodeSpacing / (b * Math.PI / 180); radiusCount++; }
  }
  const sharpestRadius = sharpest > 0.5 ? nodeSpacing / (sharpest * Math.PI / 180) : Infinity;
  const avgRadius = radiusCount > 0 ? radiusSum / radiusCount : 0;

  const cornerNodes = bendDeg.filter(b => b > 1.5).length;
  const tightNodes  = bendDeg.filter(b => b > 8.0).length;
  const flowNodes   = bendDeg.filter(b => b >= 2.0 && b <= 6.0).length;
  const techScore = cornerNodes > 0 ? Math.round(tightNodes / cornerNodes * 100) : 0;
  const flowScore = cornerNodes > 0 ? Math.round(flowNodes  / cornerNodes * 100) : 0;

  // Richtungswechsel (Vorzeichenwechsel in curvature)
  let directionChanges = 0;
  let prevSign = 0;
  for (let i = 0; i < n; i++) {
    const c = nodes[i].curvature;
    const s = c > 1e-4 ? 1 : (c < -1e-4 ? -1 : 0);
    if (s !== 0 && prevSign !== 0 && s !== prevSign) directionChanges++;
    if (s !== 0) prevSign = s;
  }

  // AABB
  let mnX=Infinity,mxX=-Infinity,mnZ=Infinity,mxZ=-Infinity;
  for (const nd of nodes) {
    if (nd.pos.x < mnX) mnX = nd.pos.x;
    if (nd.pos.x > mxX) mxX = nd.pos.x;
    if (nd.pos.z < mnZ) mnZ = nd.pos.z;
    if (nd.pos.z > mxZ) mxZ = nd.pos.z;
  }
  const w = mxX - mnX, h = mxZ - mnZ;
  const aabbAsym = (Math.max(w, h) - Math.min(w, h)) / Math.max(w, h);

  const tot = (m.straights||0) + (m.curves||0) + (m.longCurves||0) +
              (m.sCurves||0) + (m.chicanes||0) + (m.hairpins||0);
  const f = tot > 0 ? [
    (m.straights||0) / tot,
    (m.curves||0)    / tot,
    (m.longCurves||0)/ tot,
    ((m.sCurves||0) + (m.chicanes||0) + (m.hairpins||0)) / tot,
  ] : [0, 0, 0, 0];
  const balanceScore = Math.round((1 - Math.sqrt(f.reduce((s,v)=>s+(v-0.25)**2,0)/4)) * 100);

  const cx = (mnX + mxX) * 0.5, cz = (mnZ + mxZ) * 0.5;
  const radii = topo.anchors ? topo.anchors.map(a => Math.hypot(a.x - cx, a.z - cz)) : [1];
  const rMean = radii.reduce((p,q)=>p+q,0)/radii.length;
  const rStd  = Math.sqrt(radii.reduce((p,q)=>p+(q-rMean)**2,0)/radii.length);
  const radiusCv = rMean > 1e-3 ? rStd / rMean : 0;
  const antiCircleScore = Math.round((aabbAsym * 0.6 + radiusCv * 1.2) * 100);
  const shapeVariationScore = aabbAsym * 0.6 + radiusCv * 1.2;

  return {
    sectorCount: (m.sectorChars || []).length,
    sectorChars: m.sectorChars || null,
    techScore, flowScore, balanceScore, antiCircleScore, aabbAsym,
    avgRadius, sharpestRadius, sharpestBend: sharpest,
    longestStraight, totalLength: m.totalLength || topo.graph.totalLength || 0,
    curves: (m.curves || 0) + (m.longCurves || 0) + (m.sCurves || 0) + (m.chicanes || 0) + (m.hairpins || 0),
    curveCount: (m.curves || 0) + (m.longCurves || 0) + (m.sCurves || 0) + (m.chicanes || 0) + (m.hairpins || 0),
    straights: m.straights || 0,
    hairpins:  m.hairpins  || 0,
    chicanes:  m.chicanes  || 0,
    nodes: n,
    bendDeg,
    directionChanges,
    shapeVariationScore,
    bounds: { w, h },
    layout: topo.anchors?.[0]?.layout || 'unknown',
  };
}

// ─── Top-Down Canvas ─────────────────────────────────────────────────────
function drawTopDown(canvas, topo) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#0a0a0f';
  ctx.fillRect(0, 0, w, h);
  const nodes = topo.graph.nodes;
  let mnX=Infinity,mxX=-Infinity,mnZ=Infinity,mxZ=-Infinity;
  for (const nd of nodes) {
    if (nd.pos.x < mnX) mnX = nd.pos.x;
    if (nd.pos.x > mxX) mxX = nd.pos.x;
    if (nd.pos.z < mnZ) mnZ = nd.pos.z;
    if (nd.pos.z > mxZ) mxZ = nd.pos.z;
  }
  const padScale = 0.84;
  const s = Math.min((w * padScale) / Math.max(1, mxX - mnX), (h * padScale) / Math.max(1, mxZ - mnZ));
  const cx = (mnX + mxX) * 0.5, cz = (mnZ + mxZ) * 0.5;
  const toX = (x) => w * 0.5 + (x - cx) * s;
  const toY = (z) => h * 0.5 + (z - cz) * s;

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
  ctx.strokeStyle = '#7c5cfc'; ctx.lineWidth = 1.2;
  ctx.beginPath();
  nodes.forEach((nd, i) => {
    const X = toX(nd.pos.x), Y = toY(nd.pos.z);
    i === 0 ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y);
  });
  ctx.closePath();
  ctx.stroke();
  for (const nd of nodes) {
    if (!nd.flags.checkpoint) continue;
    ctx.fillStyle = '#5cf4fc';
    ctx.beginPath();
    ctx.arc(toX(nd.pos.x), toY(nd.pos.z), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (topo.anchors) {
    ctx.fillStyle = '#ffb84d';
    topo.anchors.forEach((a, i) => {
      ctx.beginPath();
      ctx.arc(toX(a.x), toY(a.z), 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ededf5';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(String(i), toX(a.x) + 5, toY(a.z) + 3);
      ctx.fillStyle = '#ffb84d';
    });
  }
  const start = nodes.find(nd => nd.flags.startLine);
  if (start) {
    ctx.fillStyle = '#fc5c7d';
    ctx.beginPath(); ctx.arc(toX(start.pos.x), toY(start.pos.z), 5, 0, Math.PI * 2); ctx.fill();
    const tx = start.pos.x + start.tangent.x * 30;
    const tz = start.pos.z + start.tangent.z * 30;
    ctx.strokeStyle = '#fc5c7d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(toX(start.pos.x), toY(start.pos.z)); ctx.lineTo(toX(tx), toY(tz)); ctx.stroke();
  }
}

// ─── Sidebar (Strecken-Details) ──────────────────────────────────────────
function renderSidebar(meta, topo, seed, difficulty, length, type) {
  const fmtR = (r) => isFinite(r) ? r.toFixed(0) + ' m' : '∞';
  const chars = (meta.sectorChars || []).join(' → ');
  const fbWarn = topo.repair.fellBack ? '<div class="kv warn"><span class="k">⚠ Validation</span><span class="v">FELLBACK</span></div>' : '';
  els.sidebar.innerHTML = `
    <div class="sb-h">Strecke (Reproduzierbarkeit)</div>
    <div class="kv"><span class="k">Seed</span><span class="v">${fmtSeed(seed)}</span></div>
    <div class="kv"><span class="k">Difficulty</span><span class="v">${difficulty}</span></div>
    <div class="kv"><span class="k">Length</span><span class="v">${length}</span></div>
    <div class="kv"><span class="k">Type</span><span class="v">${type}</span></div>
    <div class="kv"><span class="k">Obstacle count</span><span class="v">${(globalThis.TurboConfig?.track?.obstacleCount ?? 5)}</span></div>
    <div class="kv"><span class="k">Obstacle seed (ns)</span><span class="v" style="font-size:9px;">${fmtSeed(seed)} + 'decoration'</span></div>
    <div class="kv"><span class="k">Layout</span><span class="v">${meta.layout}</span></div>
    <div class="kv"><span class="k">Total length</span><span class="v">${meta.totalLength.toFixed(0)} m</span></div>
    <div class="kv"><span class="k">Sektoren</span><span class="v">${meta.sectorCount}</span></div>
    <div class="kv"><span class="k">Profile</span><span class="v" style="font-size:9px;">${chars}</span></div>

    <div class="sb-h">Kurven & Geraden</div>
    <div class="kv"><span class="k">Kurven gesamt</span><span class="v">${meta.curveCount}</span></div>
    <div class="kv"><span class="k">Geraden</span><span class="v">${meta.straights}</span></div>
    <div class="kv"><span class="k">Hairpins</span><span class="v">${meta.hairpins}</span></div>
    <div class="kv"><span class="k">Chicanes</span><span class="v">${meta.chicanes}</span></div>
    <div class="kv"><span class="k">Längste Gerade</span><span class="v">${meta.longestStraight.toFixed(0)} m</span></div>
    <div class="kv"><span class="k">Richtungswechsel</span><span class="v">${meta.directionChanges}</span></div>
    <div class="kv"><span class="k">∅ Radius</span><span class="v">${fmtR(meta.avgRadius)}</span></div>
    <div class="kv"><span class="k">Engster Radius</span><span class="v">${fmtR(meta.sharpestRadius)} (${meta.sharpestBend.toFixed(1)}°)</span></div>

    <div class="sb-h">Scores</div>
    <div class="kv"><span class="k">Tech score</span><span class="v">${meta.techScore}%</span></div>
    <div class="kv"><span class="k">Flow score</span><span class="v">${meta.flowScore}%</span></div>
    <div class="kv"><span class="k">Balance score</span><span class="v">${meta.balanceScore}%</span></div>
    <div class="kv"><span class="k">Anti-circle</span><span class="v">${meta.antiCircleScore}</span></div>
    <div class="kv"><span class="k">Shape variation</span><span class="v">${meta.shapeVariationScore.toFixed(2)}</span></div>
    <div class="kv"><span class="k">AABB asym</span><span class="v">${meta.aabbAsym.toFixed(2)}</span></div>
    <div class="kv"><span class="k">Bounds</span><span class="v">${meta.bounds.w.toFixed(0)} × ${meta.bounds.h.toFixed(0)} m</span></div>
    ${fbWarn}

    <div class="sb-h">Aktionen</div>
    <button id="sbCopy" class="secondary" style="width:100%; margin-bottom:6px;">📋 Seed kopieren</button>
    <button id="sbDrive" style="width:100%;">▶ Strecke fahren</button>
  `;

  document.getElementById('sbCopy').onclick = () => {
    navigator.clipboard?.writeText(fmtSeed(seed)).catch(() => {});
  };
  document.getElementById('sbDrive').onclick = () => {
    startDriveMode({ seed, difficulty, length, type });
  };
}

// ─── Karten ──────────────────────────────────────────────────────────────
function buildCard(seed, difficulty, length, type) {
  const topo = buildTopology({ seed, difficulty, length, type });
  const meta = computeMetrics(topo);
  const card = document.createElement('div');
  card.className = 'card';

  const title = document.createElement('div');
  title.className = 'title';
  const obsCt = globalThis.TurboConfig?.track?.obstacleCount ?? 5;
  title.innerHTML = `<span class="seed">${fmtSeed(seed)} · d=${difficulty} L=${length} · ${type} · obs=${obsCt}</span>`
                  + (topo.repair.fellBack ? '<span class="fb">FB</span>' : '');
  card.appendChild(title);

  const cv = document.createElement('canvas');
  cv.className = 'preview'; cv.width = 380; cv.height = 380;
  card.appendChild(cv);
  drawTopDown(cv, topo);

  const chars = (meta.sectorChars || []).join(' → ');
  const fmtR = (r) => isFinite(r) ? r.toFixed(0) + ' m' : '∞';
  const pre = document.createElement('pre');
  pre.textContent = [
    `${meta.layout}  ·  ${meta.sectorCount} sectors  ·  ${meta.totalLength.toFixed(0)} m`,
    `${chars}`,
    `tech / flow / balance: ${meta.techScore}% / ${meta.flowScore}% / ${meta.balanceScore}%`,
    `anti-circle: ${meta.antiCircleScore}    asym: ${meta.aabbAsym.toFixed(2)}`,
    `∅R: ${fmtR(meta.avgRadius)}   tight R: ${fmtR(meta.sharpestRadius)}`,
    `längste Gerade: ${meta.longestStraight.toFixed(0)} m   ·   Richtungswechsel: ${meta.directionChanges}`,
  ].join('\n');
  card.appendChild(pre);

  const actions = document.createElement('div');
  actions.className = 'actions';
  const driveBtn = document.createElement('button');
  driveBtn.textContent = '▶ Fahren';
  driveBtn.onclick = (e) => { e.stopPropagation(); startDriveMode({ seed, difficulty, length, type }); };
  actions.appendChild(driveBtn);
  const useBtn = document.createElement('button');
  useBtn.className = 'secondary';
  useBtn.textContent = 'Übernehmen';
  useBtn.onclick = (e) => {
    e.stopPropagation();
    els.seed.value = fmtSeed(seed);
    els.diff.value = String(difficulty);
    els.len.value  = String(length);
    els.type.value = type;
  };
  actions.appendChild(useBtn);
  const copyBtn = document.createElement('button');
  copyBtn.className = 'secondary';
  copyBtn.textContent = '📋';
  copyBtn.title = 'Seed kopieren';
  copyBtn.onclick = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(fmtSeed(seed)).catch(() => {});
  };
  actions.appendChild(copyBtn);
  card.appendChild(actions);

  card.onclick = () => renderSidebar(meta, topo, seed, difficulty, length, type);
  return card;
}

function readInputs() {
  // obstacleCount wird über TurboConfig.track an die Build-Pipeline propagiert.
  // So bleibt die generateTrack/buildTopology-Signatur unverändert.
  const obs = els.obsCount ? Math.max(0, Math.min(40, +els.obsCount.value | 0)) : 5;
  globalThis.TurboConfig = globalThis.TurboConfig || { track: {} };
  globalThis.TurboConfig.track = globalThis.TurboConfig.track || {};
  globalThis.TurboConfig.track.obstacleCount = obs;
  return {
    seed:          parseSeed(els.seed.value),
    difficulty:    +els.diff.value,
    length:        +els.len.value,
    type:          els.type.value,
    obstacleCount: obs,
  };
}

function addTrack(seed, difficulty, length, type) {
  const card = buildCard(seed, difficulty, length, type);
  els.grid.insertBefore(card, els.grid.firstChild);
}

// Setzt zufällig: Seed, Difficulty, Length, Type
const TYPES = ['classic', 'flowing', 'technical'];   // 'oval' bewusst raus (Sonderfall)
function randomizeAll() {
  const seed = randomSeed();
  const d = Math.floor(Math.random() * 4);     // 0..3
  const L = Math.floor(Math.random() * 4);     // 0..3
  const t = TYPES[Math.floor(Math.random() * TYPES.length)];
  els.seed.value = fmtSeed(seed);
  els.diff.value = String(d);
  els.len.value  = String(L);
  els.type.value = t;
  addTrack(seed, d, L, t);
}

els.btnGen.onclick   = () => { const c = readInputs(); addTrack(c.seed, c.difficulty, c.length, c.type); };
els.btnRand.onclick  = () => {
  const seed = randomSeed();
  els.seed.value = fmtSeed(seed);
  const c = readInputs(); addTrack(c.seed, c.difficulty, c.length, c.type);
};
els.btnRandAll.onclick = () => randomizeAll();
els.btnBatch.onclick = () => {
  const c = readInputs();
  for (let i = 0; i < 8; i++) addTrack(randomSeed(), c.difficulty, c.length, c.type);
};
els.btnSweep.onclick = () => {
  const c = readInputs();
  for (let d = 0; d <= 3; d++) addTrack(c.seed, d, c.length, c.type);
};
els.btnLen.onclick   = () => {
  const c = readInputs();
  for (let L = 0; L <= 3; L++) addTrack(c.seed, c.difficulty, L, c.type);
};
els.btnClear.onclick = () => { els.grid.innerHTML = ''; };

(function initial() {
  const c = readInputs();
  addTrack(c.seed, c.difficulty, c.length, c.type);
})();

// ─────────────────────────────────────────────────────────────────────────
// DRIVE MODE – nutzt die echte Spielphysik aus car.js (window.CarFactory)
// ─────────────────────────────────────────────────────────────────────────

let cachedMeta = null;          // wird in updatePanel() befüllt, bei Track-Wechsel genullt

const drive = {
  active: false,
  topo: null,
  result: null,
  scene: null, camera: null, renderer: null,
  carInstance: null,   // CarFactory-Instanz (mit state, update, setPos, dispose)
  syncGhost: null,
  syncSamples: [],
  lastSyncSampleAt: -Infinity,
  syncPredicted: false,
  syncGap: 0,
  trackSignature: null,
  keys: {},
  camMode: 'chase', // chase, topdown, free
  lapStartedAt: 0, currentLap: 0, lastLapMs: 0, lastNodeIdx: 0, sectorIdx: 0,
  checkpoints: [], checkpointIndex: 0, checkpointHits: 0, lapArmed: false,
  previousPosition: null,
  fpsAvg: 0, lastTs: 0, perfRender: 0, perfPhys: 0,
  cfg: null,
  // Debug-Gruppen (Three.js Groups, einzeln visible-getoggled)
  dbg: {
    checkpoints: null,
    nodes:       null,
    anchors:     null,
    arrows:      null,
    heatmap:     null,
    walls:       null,
    startline:   null,
  },
};

function startDriveMode(cfg) {
  if (drive.active) stopDriveMode();
  drive.active = true;
  drive.cfg = { ...cfg, hudMode: els.hudMode?.value || 'timeTrial' };
  cachedMeta = null;            // Cache invalidieren (neue Strecke)
  els.drive.classList.add('active');

  const T = globalThis.THREE;
  if (!T) {
    alert('Three.js nicht geladen.');
    drive.active = false;
    els.drive.classList.remove('active');
    return;
  }
  if (!window.CarFactory) {
    alert('CarFactory (car.js) nicht verfügbar – seed-lab.html muss car.js laden.');
    drive.active = false;
    els.drive.classList.remove('active');
    return;
  }

  const cv = els.driveCv;
  drive.renderer = new T.WebGLRenderer({ canvas: cv, antialias: true });
  drive.renderer.setSize(cv.clientWidth, cv.clientHeight, false);
  drive.scene = new T.Scene();
  drive.scene.background = new T.Color(0x141826);
  drive.camera = new T.PerspectiveCamera(60, cv.clientWidth / cv.clientHeight, 0.5, 5000);

  // Licht
  drive.scene.add(new T.AmbientLight(0xffffff, 0.55));
  const dir = new T.DirectionalLight(0xffffff, 0.85);
  dir.position.set(120, 200, 80);
  drive.scene.add(dir);

  // Strecke + Topologie
  drive.topo = buildTopology(cfg);
  drive.result = generateTrack({ scene: drive.scene, ...cfg });

  // Auto: nutzt die ECHTE Spielphysik (CarFactory.create)
  // Signatur: create(scene, colorIdx, name, wallSegs, obstacles)
  drive.carInstance = window.CarFactory.create(
    drive.scene, 0, 'TestCar',
    drive.result.segments, drive.result.obstacles,
  );

  // Auto auf Startposition (etwas hinter der Linie, mit Heading aus Tangente)
  const sp = drive.result.startPos;
  const st = drive.result.startTangent;
  const yaw = Math.atan2(st.x, st.z);
  drive.carInstance.setPos(sp.x - st.x * 4, sp.z - st.z * 4, yaw);

  // Verzögerter Online-Geist: dieselbe Glättung/Prediction wie im Spiel.
  // Damit lässt sich insbesondere echtes Rückwärtsfahren direkt vergleichen.
  drive.syncGhost = window.CarFactory.create(drive.scene, 5, 'Sync-Geist', [], []);
  drive.syncGhost.setPos(sp.x - st.x * 4, sp.z - st.z * 4, yaw);
  drive.syncGhost.root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material) return;
    mesh.material = mesh.material.clone();
    mesh.material.transparent = true;
    mesh.material.opacity = Math.min(mesh.material.opacity ?? 1, 0.3);
    mesh.material.depthWrite = false;
  });

  drive.checkpoints = drive.topo.graph.nodes
    .filter(node => node.flags?.checkpoint || node.flags?.startLine)
    .map(node => ({
      pos: node.pos,
      dir: node.tangent,
      right: node.right,
      width: Number(node.width) || drive.result.roadWidth || 18,
      flags: node.flags,
    }));
  drive.checkpointIndex = 0;
  drive.checkpointHits = 0;
  drive.lapArmed = false;
  drive.previousPosition = { x: drive.carInstance.state.x, z: drive.carInstance.state.z };
  drive.syncSamples = [];
  drive.lastSyncSampleAt = -Infinity;
  drive.syncPredicted = false;
  drive.syncGap = 0;
  drive.trackSignature = window.TrackGen?.signature?.(drive.topo) || null;

  // 3D-Debug-Marker bauen
  buildDebugMarkers(T);
  applyToggles();

  drive.lapStartedAt = performance.now();
  drive.currentLap = 0;
  drive.lastLapMs = 0;
  drive.lastNodeIdx = 0;
  drive.fpsAvg = 60;
  drive.lastTs = performance.now();

  window.addEventListener('keydown', driveKeyDown);
  window.addEventListener('keyup',   driveKeyUp);
  window.addEventListener('resize',  driveResize);
  els.driveExit.onclick = stopDriveMode;

  // Toggle-Eventlistener (Live-Update)
  [els.tgCheck, els.tgNodes, els.tgAnchors, els.tgArrows,
   els.tgHeatmap, els.tgWalls, els.tgStartline, els.tgSyncGhost].forEach(cb => {
    cb.onchange = applyToggles;
  });

  driveResize();
  requestAnimationFrame(driveLoop);
}

function stopDriveMode() {
  drive.active = false;
  els.drive.classList.remove('active');
  window.removeEventListener('keydown', driveKeyDown);
  window.removeEventListener('keyup',   driveKeyUp);
  window.removeEventListener('resize',  driveResize);
  if (drive.carInstance?.dispose) drive.carInstance.dispose();
  if (drive.syncGhost?.dispose) drive.syncGhost.dispose();
  if (drive.result?.dispose) drive.result.dispose();
  if (drive.renderer) drive.renderer.dispose();
  drive.scene = null; drive.camera = null; drive.renderer = null;
  drive.carInstance = null; drive.syncGhost = null; drive.topo = null; drive.result = null;
  drive.syncSamples = []; drive.checkpoints = []; drive.previousPosition = null;
  drive.syncPredicted = false; drive.syncGap = 0;
  drive.trackSignature = null;
  drive.dbg = { checkpoints:null, nodes:null, anchors:null, arrows:null,
                heatmap:null, walls:null, startline:null };
}

function driveKeyDown(e) {
  drive.keys[e.code] = true;
  if (e.code === 'Escape')  { stopDriveMode(); return; }
  if (e.code === 'KeyR')    { respawnCar(); }
  if (e.code === 'KeyC')    { drive.camMode = nextCamMode(drive.camMode); }
}
function driveKeyUp(e) { drive.keys[e.code] = false; }
function nextCamMode(m) { return m === 'chase' ? 'topdown' : (m === 'topdown' ? 'free' : 'chase'); }

function respawnCar() {
  if (!drive.result || !drive.carInstance) return;
  const sp = drive.result.startPos;
  const st = drive.result.startTangent;
  const yaw = Math.atan2(st.x, st.z);
  drive.carInstance.setPos(sp.x - st.x * 4, sp.z - st.z * 4, yaw);
  drive.syncGhost?.setPos(sp.x - st.x * 4, sp.z - st.z * 4, yaw);
  drive.checkpointIndex = 0;
  drive.checkpointHits = 0;
  drive.lapArmed = false;
  drive.currentLap = 0;
  drive.lastLapMs = 0;
  drive.lapStartedAt = performance.now();
  drive.previousPosition = { x: drive.carInstance.state.x, z: drive.carInstance.state.z };
  drive.syncSamples = [];
  drive.lastSyncSampleAt = -Infinity;
  drive.syncPredicted = false;
  drive.syncGap = 0;
}

function driveResize() {
  if (!drive.renderer || !drive.camera) return;
  const cv = els.driveCv;
  const r = cv.getBoundingClientRect();
  drive.renderer.setSize(r.width, r.height, false);
  drive.camera.aspect = r.width / r.height;
  drive.camera.updateProjectionMatrix();
}

function driveLoop(ts) {
  if (!drive.active) return;
  const dt = Math.min(0.05, (ts - drive.lastTs) / 1000);
  drive.lastTs = ts;
  drive.fpsAvg = drive.fpsAvg * 0.93 + (1 / Math.max(dt, 1e-3)) * 0.07;

  // Input für car.js: { accel, brake, left, right, boost }
  const k = drive.keys;
  const input = {
    accel: !!(k.KeyW || k.ArrowUp),
    brake: !!(k.KeyS || k.ArrowDown),
    left:  !!(k.KeyA || k.ArrowLeft),
    right: !!(k.KeyD || k.ArrowRight),
    boost: !!(k.Space),
  };

  const tPhys0 = performance.now();
  drive.carInstance.update(dt, input);
  const tPhys1 = performance.now();
  drive.perfPhys = drive.perfPhys * 0.93 + (tPhys1 - tPhys0) * 0.07;

  updateLapAndSector();
  updateSyncGhost(ts);
  updateCamera();

  const tRen0 = performance.now();
  drive.renderer.render(drive.scene, drive.camera);
  const tRen1 = performance.now();
  drive.perfRender = drive.perfRender * 0.93 + (tRen1 - tRen0) * 0.07;

  updateHud();
  updatePanel();

  requestAnimationFrame(driveLoop);
}

function updateLapAndSector() {
  const s = drive.carInstance.state;
  const idx = drive.topo.graph.getNearestNodeIdx(s.x, s.z, drive.lastNodeIdx);
  drive.lastNodeIdx = idx;
  const totalNodes = drive.topo.graph.nodes.length;
  const sectorCount = (drive.topo.anchors || []).length || 1;
  drive.sectorIdx = Math.floor(idx / (totalNodes / sectorCount)) % sectorCount;

  const current = { x: s.x, z: s.z };
  const previous = drive.previousPosition || current;
  drive.previousPosition = current;
  if (!drive.checkpoints.length || !window.TurboFinishLine) return;

  const finish = drive.checkpoints[0];
  const finishNext = drive.checkpoints[1] || finish;
  const finishLine = window.TurboFinishLine.frame(finish, finishNext);
  if (drive.lapArmed) {
    const crossed = window.TurboFinishLine.crossedForward(
      finishLine,
      previous,
      current,
      Math.max(8, finish.width * 0.5 + 6),
    );
    if (crossed && s.speed > 0.5) {
      const now = performance.now();
      drive.lastLapMs = Math.max(0, now - drive.lapStartedAt);
      drive.currentLap++;
      drive.lapStartedAt = now;
      drive.lapArmed = false;
      drive.checkpointIndex = Math.min(1, drive.checkpoints.length - 1);
    }
    return;
  }

  const expected = drive.checkpoints[drive.checkpointIndex];
  const next = drive.checkpoints[(drive.checkpointIndex + 1) % drive.checkpoints.length] || expected;
  const gate = window.TurboFinishLine.frame(expected, next);
  const reached = window.TurboFinishLine.reachedCheckpoint(
    gate,
    previous,
    current,
    Math.max(8, expected.width * 0.5 + 6),
    26,
  );
  if (!reached) return;

  const hitIndex = drive.checkpointIndex;
  drive.checkpointHits++;
  drive.checkpointIndex = (drive.checkpointIndex + 1) % drive.checkpoints.length;
  if (hitIndex === 0 && drive.checkpointHits === 1) {
    drive.lapStartedAt = performance.now();
  }
  if (hitIndex === drive.checkpoints.length - 1) drive.lapArmed = true;
}

// Simuliert exakt den 15-Hz-Positionsstrom des Online-Modus. Wichtig: speed
// bleibt vorzeichenbehaftet, damit der Geist beim Rückwärtsfahren ebenfalls
// rückwärts extrapoliert wird und nicht stehen bleibt.
function updateSyncGhost(ts) {
  if (!drive.syncGhost || !drive.carInstance || !window.TurboNetSmoothing) return;
  const s = drive.carInstance.state;
  if (ts - drive.lastSyncSampleAt >= 1000 / 15) {
    drive.lastSyncSampleAt = ts;
    drive.syncSamples.push({
      t: ts,
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      speed: s.speed,
    });
    while (drive.syncSamples.length > 24) drive.syncSamples.shift();
  }
  const pose = window.TurboNetSmoothing.sample(drive.syncSamples, ts - 100, 140);
  if (!pose) return;
  drive.syncPredicted = !!pose.predicted;
  drive.syncGap = Math.hypot(pose.x - s.x, pose.z - s.z);
  drive.syncGhost.state.x = pose.x;
  drive.syncGhost.state.z = pose.z;
  drive.syncGhost.state.yaw = pose.yaw;
  drive.syncGhost.root.position.set(pose.x, 0.4, pose.z);
  drive.syncGhost.root.rotation.y = pose.yaw;
}

function updateCamera() {
  const s = drive.carInstance.state;
  const cam = drive.camera;
  if (drive.camMode === 'chase') {
    const back = 8, up = 5;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    cam.position.set(s.x - fx * back, up, s.z - fz * back);
    cam.up.set(0, 1, 0);
    cam.lookAt(s.x + fx * 6, 1, s.z + fz * 6);
  } else if (drive.camMode === 'topdown') {
    cam.position.set(s.x, 90, s.z);
    cam.up.set(0, 0, -1);
    cam.lookAt(s.x, 0, s.z);
  } else {
    cam.position.set(s.x + 60, 45, s.z + 60);
    cam.up.set(0, 1, 0);
    cam.lookAt(s.x, 0, s.z);
  }
  if (drive.camMode !== 'topdown') cam.up.set(0, 1, 0);
}

// ─── 3D-Debug-Marker ─────────────────────────────────────────────────────

function buildDebugMarkers(T) {
  const nodes = drive.topo.graph.nodes;
  const anchors = drive.topo.anchors || [];

  // Checkpoints (große Säulen)
  const cpGroup = new T.Group();
  const cpMat = new T.MeshBasicMaterial({ color: 0x5cf4fc, transparent: true, opacity: 0.75 });
  const cpGeo = new T.CylinderGeometry(1.4, 1.4, 8, 16);
  for (const nd of nodes) {
    if (!nd.flags.checkpoint || nd.flags.startLine) continue;
    const m = new T.Mesh(cpGeo, cpMat);
    m.position.set(nd.pos.x, 4, nd.pos.z);
    cpGroup.add(m);
  }
  drive.scene.add(cpGroup);
  drive.dbg.checkpoints = cpGroup;

  // Node-Punkte (kleine Kugeln)
  const nGroup = new T.Group();
  const nMat = new T.MeshBasicMaterial({ color: 0x7c5cfc });
  const nGeo = new T.SphereGeometry(0.25, 6, 6);
  for (const nd of nodes) {
    const m = new T.Mesh(nGeo, nMat);
    m.position.set(nd.pos.x, 0.7, nd.pos.z);
    nGroup.add(m);
  }
  drive.scene.add(nGroup);
  drive.dbg.nodes = nGroup;

  // Anker (orange Pylonen)
  const aGroup = new T.Group();
  const aMat = new T.MeshBasicMaterial({ color: 0xffb84d });
  const aGeo = new T.ConeGeometry(0.9, 4, 8);
  anchors.forEach((a) => {
    const m = new T.Mesh(aGeo, aMat);
    m.position.set(a.x, 2, a.z);
    aGroup.add(m);
  });
  drive.scene.add(aGroup);
  drive.dbg.anchors = aGroup;

  // Fahrtrichtungs-Pfeile alle ~12 Nodes
  const arrGroup = new T.Group();
  const arrMat = new T.MeshBasicMaterial({ color: 0xfc5c7d });
  const arrShaftGeo = new T.BoxGeometry(0.3, 0.05, 3);
  const arrHeadGeo  = new T.ConeGeometry(0.7, 1.2, 8);
  for (let i = 0; i < nodes.length; i += 12) {
    const nd = nodes[i];
    const yaw = Math.atan2(nd.tangent.x, nd.tangent.z);
    const shaft = new T.Mesh(arrShaftGeo, arrMat);
    shaft.position.set(nd.pos.x, 0.6, nd.pos.z);
    shaft.rotation.y = yaw;
    const head = new T.Mesh(arrHeadGeo, arrMat);
    head.position.set(
      nd.pos.x + nd.tangent.x * 1.8,
      0.6,
      nd.pos.z + nd.tangent.z * 1.8,
    );
    head.rotation.x = -Math.PI / 2;
    head.rotation.z = -yaw;
    arrGroup.add(shaft);
    arrGroup.add(head);
  }
  drive.scene.add(arrGroup);
  drive.dbg.arrows = arrGroup;

  // Curvature-Heatmap als Quad-Streifen auf der Straße. Farbskala
  // grün (geringe Krümmung) → rot (hohe Krümmung). Liegt minimal
  // über der Straße.
  const hmGroup = new T.Group();
  const hmGeo = new T.BufferGeometry();
  const positions = [];
  const colors = [];
  const halfW = nodes[0].width * 0.5;
  const meta = computeMetrics(drive.topo);
  // Per-node bendDeg [0..180] mit 12° als "voll rot"-Schwelle.
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    const bd = meta.bendDeg[i];
    const tNorm = Math.min(1, bd / 12);
    // Grün→Gelb→Rot
    const r = tNorm;
    const g = 1 - tNorm * 0.7;
    const blu = 0;
    const al = offsetXZ(a, -halfW);
    const ar = offsetXZ(a,  halfW);
    const bl = offsetXZ(b, -halfW);
    const br = offsetXZ(b,  halfW);
    positions.push(al.x, 0.04, al.z, ar.x, 0.04, ar.z, bl.x, 0.04, bl.z, br.x, 0.04, br.z);
    for (let k = 0; k < 4; k++) colors.push(r, g, blu);
  }
  const indices = [];
  for (let i = 0; i < nodes.length; i++) {
    const base = i * 4;
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  hmGeo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  hmGeo.setAttribute('color',    new T.Float32BufferAttribute(colors, 3));
  hmGeo.setIndex(indices);
  const hmMat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45 });
  hmGroup.add(new T.Mesh(hmGeo, hmMat));
  drive.scene.add(hmGroup);
  drive.dbg.heatmap = hmGroup;

  // Wand-Collider-Linien (gelb)
  const wGroup = new T.Group();
  const wMat = new T.LineBasicMaterial({ color: 0xfff066 });
  for (const seg of drive.result.segments) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute([
      seg.ax, 1.5, seg.az,
      seg.bx, 1.5, seg.bz,
    ], 3));
    wGroup.add(new T.Line(geo, wMat));
  }
  drive.scene.add(wGroup);
  drive.dbg.walls = wGroup;

  // Start-/Ziellinie hervorheben (pinker Strahl in den Himmel)
  const slGroup = new T.Group();
  const start = nodes.find(nd => nd.flags.startLine) || nodes[0];
  const slMat = new T.MeshBasicMaterial({ color: 0xfc5c7d, transparent: true, opacity: 0.55 });
  const slGeo = new T.BoxGeometry(start.width + 2, 14, 0.6);
  const slMesh = new T.Mesh(slGeo, slMat);
  slMesh.position.set(start.pos.x, 7, start.pos.z);
  slMesh.rotation.y = Math.atan2(start.tangent.x, start.tangent.z);
  slGroup.add(slMesh);
  drive.scene.add(slGroup);
  drive.dbg.startline = slGroup;
}

function offsetXZ(nd, off) {
  return { x: nd.pos.x + nd.right.x * off, z: nd.pos.z + nd.right.z * off };
}

function applyToggles() {
  if (drive.dbg.checkpoints) drive.dbg.checkpoints.visible = !!els.tgCheck.checked;
  if (drive.dbg.nodes)       drive.dbg.nodes.visible       = !!els.tgNodes.checked;
  if (drive.dbg.anchors)     drive.dbg.anchors.visible     = !!els.tgAnchors.checked;
  if (drive.dbg.arrows)      drive.dbg.arrows.visible      = !!els.tgArrows.checked;
  if (drive.dbg.heatmap)     drive.dbg.heatmap.visible     = !!els.tgHeatmap.checked;
  if (drive.dbg.walls)       drive.dbg.walls.visible       = !!els.tgWalls.checked;
  if (drive.dbg.startline)   drive.dbg.startline.visible   = !!els.tgStartline.checked;
  if (drive.syncGhost?.root) drive.syncGhost.root.visible = !!els.tgSyncGhost.checked;
}

// ─── HUD (links oben) ─ Auto-Daten ───────────────────────────────────────
function updateHud() {
  const s = drive.carInstance.state;
  const topo = drive.topo;
  const speedKmh = Math.abs(s.speed) * 3.6;
  const progress = topo.graph.getProgress(s.x, s.z, drive.lastNodeIdx);

  // Offtrack über Lat-Distanz zur Mittellinie
  const nodes = topo.graph.nodes;
  const near = nodes[drive.lastNodeIdx];
  const dxN = s.x - near.pos.x;
  const dzN = s.z - near.pos.z;
  const lat = dxN * near.right.x + dzN * near.right.z;
  const offtrack = Math.max(0, Math.abs(lat) - near.width * 0.5);

  const offWarn = offtrack > 0.5 ? ' warn' : '';
  const boostPct = Math.round((s.boostLevel || 0) * 100);

  const lap = Math.min(drive.currentLap + 1, topo.settings.laps);
  const elapsedMs = Math.max(0, performance.now() - drive.lapStartedAt);
  const fmtTime = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${Math.floor(ms / 100) % 10}`;
  const modeRows = drive.cfg.hudMode === 'timeTrial'
    ? `<div class="row"><span>Timer</span><span>${fmtTime(elapsedMs)}</span></div>
       <div class="row"><span>Speed</span><span>${speedKmh.toFixed(0)} km/h</span></div>
       <div class="row"><span>Boost</span><span>${boostPct}%</span></div>`
    : `<div class="row"><span>Platzierung</span><span>1.</span></div>`;

  els.driveHud.innerHTML = `
    <div class="sec">HUD · ${drive.cfg.hudMode}</div>
    ${modeRows}
    <div class="row"><span>Runde</span><span>${lap} / ${topo.settings.laps}</span></div>
    <div class="sec">Checkpoint-Test</div>
    <div class="row"><span>Nächster</span><span>${drive.checkpointIndex + 1} / ${drive.checkpoints.length}</span></div>
    <div class="row"><span>Treffer</span><span>${drive.checkpointHits}</span></div>
    <div class="row"><span>Letzte Runde</span><span>${drive.lastLapMs ? fmtTime(drive.lastLapMs) : '–'}</span></div>
    <div class="sec">Online-Sync</div>
    <div class="row"><span>Richtung</span><span>${s.speed < -0.1 ? 'rückwärts' : s.speed > 0.1 ? 'vorwärts' : 'steht'}</span></div>
    <div class="row"><span>Geist-Abstand</span><span>${drive.syncGap.toFixed(2)} m</span></div>
    <div class="row"><span>Prediction</span><span>${drive.syncPredicted ? 'aktiv' : 'Interpolation'}</span></div>
    <div class="sec">Diagnose</div>
    <div class="row"><span>Progress</span><span>${(progress * 100).toFixed(0)}%</span></div>
    <div class="row"><span>Node</span><span>${drive.lastNodeIdx}</span></div>
    <div class="row"><span>Sector</span><span>${drive.sectorIdx}</span></div>
    <div class="row${offWarn}"><span>Offtrack</span><span>${offtrack > 0.5 ? '✗ '+offtrack.toFixed(1)+'m' : '✓'}</span></div>
    <div class="row"><span>Cam</span><span>${drive.camMode}</span></div>
  `;
}

// ─── Debug-Panel (rechts oben) ─ Strecken-/Debug-Daten ───────────────────
function updatePanel() {
  if (!cachedMeta) cachedMeta = computeMetrics(drive.topo);
  const m = cachedMeta;
  const fmtR = (r) => isFinite(r) ? r.toFixed(0) + ' m' : '∞';
  const fb = drive.topo.repair.fellBack ? ' ⚠FB' : '';

  els.drivePanel.innerHTML = `
    <div class="sec">Strecke</div>
    <div class="row"><span>Seed</span><span>${fmtSeed(drive.topo.seed)}</span></div>
    <div class="row"><span>Signatur</span><span>${drive.trackSignature || '–'}</span></div>
    <div class="row"><span>Track-Version</span><span>${window.TrackGen?.TRACK_VERSION || '–'}</span></div>
    <div class="row"><span>Diff/Len/Type</span><span>${drive.cfg.difficulty} / ${drive.cfg.length} / ${drive.cfg.type}</span></div>
    <div class="row"><span>Layout</span><span>${m.layout}${fb}</span></div>
    <div class="row"><span>Total length</span><span>${m.totalLength.toFixed(0)} m</span></div>
    <div class="row"><span>Sektoren</span><span>${m.sectorCount}</span></div>

    <div class="sec">Geometrie</div>
    <div class="row"><span>Kurven</span><span>${m.curveCount}</span></div>
    <div class="row"><span>Geraden</span><span>${m.straights}</span></div>
    <div class="row"><span>Hairpins</span><span>${m.hairpins}</span></div>
    <div class="row"><span>S-Kurven</span><span>${m.chicanes}</span></div>
    <div class="row"><span>Längste Gerade</span><span>${m.longestStraight.toFixed(0)} m</span></div>
    <div class="row"><span>Richtungswechsel</span><span>${m.directionChanges}</span></div>
    <div class="row"><span>∅ Radius</span><span>${fmtR(m.avgRadius)}</span></div>
    <div class="row"><span>Engster Radius</span><span>${fmtR(m.sharpestRadius)}</span></div>

    <div class="sec">Scores</div>
    <div class="row"><span>Tech</span><span>${m.techScore}%</span></div>
    <div class="row"><span>Flow</span><span>${m.flowScore}%</span></div>
    <div class="row"><span>Balance</span><span>${m.balanceScore}%</span></div>
    <div class="row"><span>Anti-circle</span><span>${m.antiCircleScore}</span></div>
    <div class="row"><span>Shape variation</span><span>${m.shapeVariationScore.toFixed(2)}</span></div>

    <div class="sec">Render / Debug</div>
    <div class="row"><span>FPS</span><span>${drive.fpsAvg.toFixed(0)}</span></div>
    <div class="row"><span>Render</span><span>${drive.perfRender.toFixed(1)} ms</span></div>
    <div class="row"><span>Physics</span><span>${drive.perfPhys.toFixed(2)} ms</span></div>
    <div class="row"><span>Nodes</span><span>${m.nodes}</span></div>
    <div class="row"><span>Walls</span><span>${drive.result.segments.length}</span></div>
    <div class="row"><span>Obstacles</span><span>${drive.result.obstacles?.length || 0}</span></div>
  `;
}

// Export für Tests/Debug
window.__seedLab = { buildTopology, generateTrack, drive, computeMetrics };
console.log('[seed-lab] bereit. CarFactory verfügbar:', !!window.CarFactory);
