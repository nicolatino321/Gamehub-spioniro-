/**
 * engine.js – Billard (8-Ball): Physik, Regeln und Tischgeometrie.
 *
 * Gemeinsam genutzt von Lokal- und Online-Modus (window.BilliardEngine) und von den Node-Tests
 * (module.exports). Die Regeln (evaluate) rechnet der Server in supabase/schema/84_billiard.sql
 * 1:1 nach – Parität prüft `npm run test:billiard-sql`.
 *
 * Deterministisch: Die Simulation nutzt nur + − × ÷ und Math.sqrt (IEEE-genau in jedem Browser),
 * feste Schrittweite und feste Reihenfolge. Zwei Geräte rechnen aus demselben Stand und Stoß
 * dasselbe Ergebnis.
 *
 * Koordinaten: Spielfläche (Bandenkante zu Bandenkante) 1000 × 500, Ursprung oben links.
 * Kugelradius 15. Kugeln: 0 = Weiße, 1–7 = Volle, 8 = Acht, 9–15 = Halbe. Position [x, y] oder null (versenkt).
 *
 * Spielstand (lokal und online gleich aufgebaut):
 *   { phase:'playing'|'over', balls:[16], turn:0|1, groups:[g0,g1] ('solids'|'stripes'|null),
 *     ballInHand, isBreak, shotNo, winner:null|0|1, last:{…}|null, breaker, round,
 *     opts:{ guide, firstHit } }   guide = Laufrichtung der getroffenen Kugel zeigen, firstHit = eigene Kugel zuerst treffen
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BilliardEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const W = 1000, H = 500, R = 15;
  const CORNER = 38;          // Bandenlücke an den Ecktaschen (je Bande, ab der Ecke)
  const SIDE = 27;            // halbe Öffnung der Mitteltaschen
  const DT = 1 / 240;         // feste Schrittweite (s)
  const FRAME_EVERY = 4;      // alle 4 Schritte ein Bild → 60 fps
  const MAX_STEPS = 240 * 25; // Notbremse: spätestens nach 25 s steht alles
  const VMIN = 80, VMAX = 3000;   // 3000 · DT = 12,5 Einheiten je Schritt < R → kein Durchtunneln
  const FRICTION = 75, DRAG = 0.22, STOP = 3;
  const E_BALL = 0.97, E_RAIL = 0.78;
  const GAP = 0.05;           // Luft zwischen den Kugeln im Dreieck
  const HEAD_X = W * 0.25;    // Kopflinie: Anstoß nur links davon
  const FOOT = [W * 0.75, H / 2];
  const CUE_START = [W * 0.2, H / 2];
  const DEFAULT_OPTS = { guide: true, firstHit: true };
  const cleanOpts = o => ({ guide: !(o && o.guide === false), firstHit: !(o && o.firstHit === false) });

  // Bandenstücke (Linie, von, bis) und Taschenkanten (Knöchel)
  const RAILS = [
    { axis: 'y', at: 0, from: CORNER, to: W / 2 - SIDE, dir: 1 },
    { axis: 'y', at: 0, from: W / 2 + SIDE, to: W - CORNER, dir: 1 },
    { axis: 'y', at: H, from: CORNER, to: W / 2 - SIDE, dir: -1 },
    { axis: 'y', at: H, from: W / 2 + SIDE, to: W - CORNER, dir: -1 },
    { axis: 'x', at: 0, from: CORNER, to: H - CORNER, dir: 1 },
    { axis: 'x', at: W, from: CORNER, to: H - CORNER, dir: -1 },
  ];
  const KNUCKLES = [
    [CORNER, 0], [W / 2 - SIDE, 0], [W / 2 + SIDE, 0], [W - CORNER, 0],
    [CORNER, H], [W / 2 - SIDE, H], [W / 2 + SIDE, H], [W - CORNER, H],
    [0, CORNER], [0, H - CORNER], [W, CORNER], [W, H - CORNER],
  ];
  // Taschen zum Zeichnen (Mittelpunkt, Radius)
  const POCKETS = [
    { x: -4, y: -4, r: 30 }, { x: W / 2, y: -11, r: 26 }, { x: W + 4, y: -4, r: 30 },
    { x: -4, y: H + 4, r: 30 }, { x: W / 2, y: H + 11, r: 26 }, { x: W + 4, y: H + 4, r: 30 },
  ];

  const groupOf = id => (id === 8 ? 'eight' : id < 8 ? 'solids' : 'stripes');
  const other = g => (g === 'solids' ? 'stripes' : 'solids');
  const speedFor = p => VMIN + (VMAX - VMIN) * p * Math.sqrt(p);   // fein dosierbar bei wenig Kraft

  function inPocket(x, y) {
    if (x < 0 || x > W || y < 0 || y > H) return true;
    const cut = CORNER - 0.85 * R;                       // Mittelpunkt deutlich hinter der Taschenöffnung
    if (x + y < cut || (W - x) + y < cut || x + (H - y) < cut || (W - x) + (H - y) < cut) return true;
    const side = R * 0.35;
    if (x > W / 2 - SIDE && x < W / 2 + SIDE && (y < side || y > H - side)) return true;
    return false;
  }

  // ── Aufstellen ──────────────────────────────────────────────────────────
  // order[spot] = Kugel; Spot 4 = Mitte (Acht), 10/14 = hintere Ecken (eine Volle, eine Halbe)
  function rackPositions(order) {
    const d = 2 * R + GAP, dx = d * Math.sqrt(3) / 2, balls = new Array(16).fill(null);
    let spot = 0;
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i <= row; i++) {
        balls[order[spot]] = [FOOT[0] + row * dx, FOOT[1] + (i - row / 2) * d];
        spot++;
      }
    }
    balls[0] = [CUE_START[0], CUE_START[1]];
    return balls;
  }
  function randomOrder(rand) {
    rand = rand || Math.random;
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7]), stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
    const cornerSolidLeft = rand() < 0.5;
    const back = cornerSolidLeft ? [solids.pop(), stripes.pop()] : [stripes.pop(), solids.pop()];
    const rest = shuffle(solids.concat(stripes));
    const order = new Array(15);
    order[4] = 8; order[10] = back[0]; order[14] = back[1];
    for (let s = 0; s < 15; s++) if (order[s] == null) order[s] = rest.pop();
    return order;
  }
  function newGame(breaker, round, rand, opts) {
    return {
      phase: 'playing', balls: rackPositions(randomOrder(rand)), turn: breaker || 0, groups: [null, null],
      ballInHand: true, isBreak: true, shotNo: 0, winner: null, last: null, breaker: breaker || 0, round: round || 1,
      opts: cleanOpts(opts),
    };
  }

  // ── Weiße platzieren ────────────────────────────────────────────────────
  function placementError(balls, x, y, kitchen) {
    if (!(isFinite(x) && isFinite(y))) return 'invalid';
    if (x < R || x > W - R || y < R || y > H - R) return 'bounds';
    if (kitchen && x > HEAD_X) return 'kitchen';
    for (let i = 1; i < 16; i++) {
      const b = balls[i]; if (!b) continue;
      const dx = b[0] - x, dy = b[1] - y;
      if (dx * dx + dy * dy < (2 * R) * (2 * R)) return 'overlap';
    }
    return null;
  }
  // Nächster freier Platz (für den Vorschlag nach einem Foul)
  function freeSpot(balls, x, y, kitchen) {
    if (!placementError(balls, x, y, kitchen)) return [x, y];
    for (let r = 4; r < 600; r += 4) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (!placementError(balls, px, py, kitchen)) return [px, py];
      }
    }
    return [CUE_START[0], CUE_START[1]];
  }

  // ── Simulation ──────────────────────────────────────────────────────────
  // shot = { dx, dy, power } (Richtung normiert). Liefert Endstand, Ereignisse und Bilder (60 fps).
  function simulate(startBalls, shot, opts) {
    opts = opts || {};
    const n = 16, x = new Float64Array(n), y = new Float64Array(n), vx = new Float64Array(n), vy = new Float64Array(n), on = new Array(n);
    for (let i = 0; i < n; i++) { const b = startBalls[i]; on[i] = !!b; if (b) { x[i] = b[0]; y[i] = b[1]; } }
    const v0 = speedFor(shot.power);
    vx[0] = shot.dx * v0; vy[0] = shot.dy * v0;
    const ev = { first: null, rail: false, pocketed: [] };
    const sounds = [];
    const frames = opts.frames === false ? null : [];
    const snap = () => { const f = new Float32Array(n * 2); for (let i = 0; i < n; i++) { if (on[i]) { f[i * 2] = x[i]; f[i * 2 + 1] = y[i]; } else { f[i * 2] = NaN; f[i * 2 + 1] = NaN; } } return f; };
    if (frames) frames.push(snap());
    const R2 = 4 * R * R;
    let step = 0, moving = true;
    for (; step < MAX_STEPS && moving; step++) {
      const frameNo = Math.floor(step / FRAME_EVERY);
      for (let i = 0; i < n; i++) if (on[i]) { x[i] += vx[i] * DT; y[i] += vy[i] * DT; }
      // Kugel gegen Kugel
      for (let i = 0; i < n; i++) {
        if (!on[i]) continue;
        for (let j = i + 1; j < n; j++) {
          if (!on[j]) continue;
          const dx = x[j] - x[i], dy = y[j] - y[i], d2 = dx * dx + dy * dy;
          if (d2 >= R2 || d2 === 0) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = (2 * R - d) / 2;
          x[i] -= nx * push; y[i] -= ny * push; x[j] += nx * push; y[j] += ny * push;
          const vn = (vx[i] - vx[j]) * nx + (vy[i] - vy[j]) * ny;
          if (vn <= 0) continue;
          const imp = vn * (1 + E_BALL) / 2;
          vx[i] -= imp * nx; vy[i] -= imp * ny; vx[j] += imp * nx; vy[j] += imp * ny;
          if (i === 0 && ev.first === null) ev.first = j;
          sounds.push({ f: frameNo, k: 'ball', s: vn });
        }
      }
      // Banden und Taschenkanten
      for (let i = 0; i < n; i++) {
        if (!on[i]) continue;
        let hit = 0;
        for (let k = 0; k < RAILS.length; k++) {
          const r = RAILS[k];
          if (r.axis === 'y') {
            if (x[i] < r.from || x[i] > r.to) continue;
            if (r.dir > 0 && y[i] < R) { y[i] = R; if (vy[i] < 0) { hit = -vy[i]; vy[i] = -vy[i] * E_RAIL; } }
            else if (r.dir < 0 && y[i] > H - R) { y[i] = H - R; if (vy[i] > 0) { hit = vy[i]; vy[i] = -vy[i] * E_RAIL; } }
          } else {
            if (y[i] < r.from || y[i] > r.to) continue;
            if (r.dir > 0 && x[i] < R) { x[i] = R; if (vx[i] < 0) { hit = -vx[i]; vx[i] = -vx[i] * E_RAIL; } }
            else if (r.dir < 0 && x[i] > W - R) { x[i] = W - R; if (vx[i] > 0) { hit = vx[i]; vx[i] = -vx[i] * E_RAIL; } }
          }
        }
        for (let k = 0; k < KNUCKLES.length; k++) {
          const p = KNUCKLES[k], dx = x[i] - p[0], dy = y[i] - p[1], d2 = dx * dx + dy * dy;
          if (d2 >= R * R || d2 === 0) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
          x[i] = p[0] + nx * R; y[i] = p[1] + ny * R;
          const vn = vx[i] * nx + vy[i] * ny;
          if (vn < 0) { vx[i] -= (1 + E_RAIL) * vn * nx; vy[i] -= (1 + E_RAIL) * vn * ny; hit = -vn; }
        }
        if (hit > 0) {
          if (ev.first !== null) ev.rail = true;
          sounds.push({ f: frameNo, k: 'rail', s: hit });
        }
        if (inPocket(x[i], y[i])) {
          on[i] = false; vx[i] = 0; vy[i] = 0;
          ev.pocketed.push(i);
          sounds.push({ f: frameNo, k: 'pocket', s: 1, b: i });
        }
      }
      // Rollreibung
      moving = false;
      for (let i = 0; i < n; i++) {
        if (!on[i]) continue;
        const s2 = vx[i] * vx[i] + vy[i] * vy[i];
        if (s2 === 0) continue;
        const s = Math.sqrt(s2), ns = s - (FRICTION + DRAG * s) * DT;
        if (ns <= STOP) { vx[i] = 0; vy[i] = 0; continue; }
        const f = ns / s; vx[i] *= f; vy[i] *= f; moving = true;
      }
      if (frames && (step + 1) % FRAME_EVERY === 0) frames.push(snap());
    }
    if (frames) frames.push(snap());
    const balls = new Array(n);
    for (let i = 0; i < n; i++) balls[i] = on[i] ? [x[i], y[i]] : null;
    return { balls, events: ev, frames, sounds, steps: step };
  }

  // ── Regeln ──────────────────────────────────────────────────────────────
  // Bewertet einen Stoß. S = Stand vor dem Stoß, E = { first, rail, pocketed:[…] }.
  // Rückgabe: Teile des neuen Stands (turn, groups, ballInHand, winner, phase, last).
  // Muss mit private.billiard_rules (84_billiard.sql) übereinstimmen.
  function evaluate(S, E) {
    const me = S.turn, opp = 1 - me;
    const groups = [S.groups[0] || null, S.groups[1] || null];
    const myG = groups[me];
    const pocketed = E.pocketed || [];
    const potted = pocketed.filter(i => i !== 0);
    const scratch = pocketed.indexOf(0) >= 0;
    const eight = potted.indexOf(8) >= 0;
    const left = g => { let c = 0; for (let i = 1; i < 16; i++) if (S.balls[i] && groupOf(i) === g) c++; return c; };
    const onEight = !!myG && left(myG) === 0;
    const first = E.first == null ? null : E.first;
    const firstRule = !(S.opts && S.opts.firstHit === false);   // abschaltbar: dann darf jede Kugel zuerst berührt werden

    let foul = null;
    if (scratch) foul = 'scratch';
    else if (first === null) foul = 'no_hit';
    else if (firstRule && !S.isBreak && onEight && first !== 8) foul = 'wrong_first';
    else if (firstRule && !S.isBreak && !onEight && myG && groupOf(first) !== myG) foul = 'wrong_first';
    else if (firstRule && !S.isBreak && !myG && first === 8) foul = 'wrong_first';
    else if (!E.rail && potted.length === 0) foul = 'no_rail';

    const last = { seat: me, code: '', foul: !!foul, potted: potted.slice(), first, groupSet: false };
    if (eight) {
      let winner, code;
      if (S.isBreak) { winner = scratch ? opp : me; code = scratch ? 'break_eight_scratch' : 'break_eight'; }
      else if (onEight && !foul) { winner = me; code = 'eight_win'; }
      else { winner = opp; code = foul ? 'eight_foul' : 'eight_early'; }
      last.code = code;
      return { turn: me, groups, ballInHand: false, winner, phase: 'over', last };
    }
    if (!myG && !S.isBreak && !foul) {
      const firstObj = potted.find(i => i !== 8);
      if (firstObj != null) { groups[me] = groupOf(firstObj); groups[opp] = other(groups[me]); last.groupSet = true; }
    }
    if (foul) {
      last.code = foul;
      return { turn: opp, groups, ballInHand: true, winner: null, phase: 'playing', last };
    }
    const g = groups[me];
    const cont = S.isBreak ? potted.length > 0 : (!!g && potted.some(i => groupOf(i) === g));
    last.code = cont ? (S.isBreak ? 'break_pot' : 'pot') : (potted.length ? 'opp_pot' : 'no_pot');
    return { turn: cont ? me : opp, groups, ballInHand: false, winner: null, phase: 'playing', last };
  }

  // Lokal: Ergebnis der Simulation auf den Stand anwenden (online macht das der Server)
  function applyShot(S, sim) {
    const res = evaluate(S, sim.events);
    return Object.assign({}, S, res, { balls: sim.balls.map(b => (b ? [b[0], b[1]] : null)), isBreak: false, shotNo: S.shotNo + 1 });
  }

  // Wie viele Kugeln der Gruppe liegen noch?
  function remaining(balls, g) { let c = 0; for (let i = 1; i < 16; i++) if (balls[i] && groupOf(i) === g) c++; return c; }

  // ── Ziellinie ───────────────────────────────────────────────────────────
  // Strahl von der Weißen: erste Kugel (Geisterkugel + Laufrichtungen) oder Bande.
  function aimGuide(balls, cx, cy, dx, dy) {
    let best = Infinity, hit = -1;
    for (let i = 1; i < 16; i++) {
      const b = balls[i]; if (!b) continue;
      const ox = cx - b[0], oy = cy - b[1];
      const bq = ox * dx + oy * dy, c = ox * ox + oy * oy - 4 * R * R;
      const disc = bq * bq - c;
      if (disc < 0) continue;
      const t = -bq - Math.sqrt(disc);
      if (t > 0 && t < best) { best = t; hit = i; }
    }
    let tRail = Infinity;
    if (dx > 0) tRail = Math.min(tRail, (W - R - cx) / dx); else if (dx < 0) tRail = Math.min(tRail, (R - cx) / dx);
    if (dy > 0) tRail = Math.min(tRail, (H - R - cy) / dy); else if (dy < 0) tRail = Math.min(tRail, (R - cy) / dy);
    if (hit >= 0 && best <= tRail) {
      const gx = cx + dx * best, gy = cy + dy * best, b = balls[hit];
      const nx = (b[0] - gx) / (2 * R), ny = (b[1] - gy) / (2 * R), dot = dx * nx + dy * ny;
      return { kind: 'ball', ball: hit, t: best, gx, gy, obj: [nx, ny], cue: [dx - dot * nx, dy - dot * ny] };
    }
    const t = Math.max(0, tRail);
    return { kind: 'rail', t, gx: cx + dx * t, gy: cy + dy * t };
  }

  return {
    W, H, R, CORNER, SIDE, DT, FRAME_EVERY, HEAD_X, FOOT, CUE_START, RAILS, KNUCKLES, POCKETS, VMAX, DEFAULT_OPTS, cleanOpts,
    groupOf, other, speedFor, inPocket, rackPositions, randomOrder, newGame, placementError, freeSpot,
    simulate, evaluate, applyShot, remaining, aimGuide,
  };
});
