/* ============================================================================
 * Skyward Defense – Renderer (Canvas 2D)
 * ----------------------------------------------------------------------------
 * Liest den Simulationszustand und zeichnet: vorgerenderte Kartenebenen
 * (Himmel, Inseln, Strecke, wenige Details), tiefensortierte Türme und
 * Gegner, Geschosse, Effekte (Partikel-Pool), Reichweiten und Vorschau.
 *
 * Skalierung: Der spielbare Bereich (R.play) wird immer vollständig in die
 * Zeichenfläche eingepasst und zentriert – ohne Zoom. Der dekorative Hintergrund
 * (Himmel, Wolken) füllt den Rest bzw. wird je nach Bildschirmformat abgeschnitten.
 * ========================================================================== */
(function (root) {
  'use strict';
  const A = root.SkyArt, S = root.SkySim, MP = root.SkyMaps, EN = root.SkyEnemies, TW = root.SkyTowers;
  const W = MP.W, H = MP.H, TAU = Math.PI * 2;

  function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function create(canvas, opts) {
    opts = opts || {};
    const ctx = canvas.getContext('2d');
    const R = {
      canvas, ctx, scale: 1, ox: 0, oy: 0, dpr: 1, cssW: 1, cssH: 1, play: null,
      quality: 'high', reduced: false, shake: 0, map: null, routes: [], layers: null, layerK: 0,
      now: 0, coreHurt: 0, pad: { l: 0, r: 0, t: 0, b: 0 }
    };
    if (opts.fixed) { R.cssW = opts.fixed.w; R.cssH = opts.fixed.h; }
    const fx = [];
    const POOL = [];
    const MAX_FX = 650;
    const EX = 90;   // Randzugabe der Kartenebene (Inselränder über die Weltgrenze hinaus)

    /* ---------------------------------------------------------- Ansicht */
    function resize() {
      if (opts.fixed) { R.cssW = opts.fixed.w; R.cssH = opts.fixed.h; R.dpr = 1; view(); return; }
      const rect = canvas.getBoundingClientRect();
      R.cssW = Math.max(1, rect.width); R.cssH = Math.max(1, rect.height);
      R.dpr = Math.min(2, root.devicePixelRatio || 1);
      canvas.width = Math.round(R.cssW * R.dpr); canvas.height = Math.round(R.cssH * R.dpr);
      view();
    }
    /* Verfügbare Fläche abzüglich überlagernder Leisten (pad) */
    function avail() { return { w: Math.max(50, R.cssW - R.pad.l - R.pad.r), h: Math.max(50, R.cssH - R.pad.t - R.pad.b) }; }
    /* Der spielbare Bereich (R.play: alle Inseln, Wege, Festung, Portale) wird immer vollständig und so groß wie möglich in die
       verfügbare Fläche eingepasst. Alles außerhalb (Himmel, Wolken, Inselränder) ist nur Dekoration und darf je nach
       Bildschirmformat sichtbar werden oder seitlich/oben/unten abgeschnitten sein – ohne Zoom, ohne Scrollen. */
    function view() {
      const a = avail(), P = R.play || { x0: 0, y0: 0, x1: W, y1: H };
      const pw = P.x1 - P.x0, ph = P.y1 - P.y0;
      if (opts.cover) {
        R.scale = Math.max(R.cssW / W, R.cssH / H);
        R.ox = (R.cssW - W * R.scale) / 2; R.oy = (R.cssH - H * R.scale) / 2;
      } else {
        R.scale = Math.min(a.w / pw, a.h / ph);
        R.ox = R.pad.l + (a.w - pw * R.scale) / 2 - P.x0 * R.scale;
        R.oy = R.pad.t + (a.h - ph * R.scale) / 2 - P.y0 * R.scale;
      }
      const k = Math.min(2.6, R.scale * R.dpr);
      A.setScale(Math.max(1, k * 1.1));
      if (R.map && (!R.layers || Math.abs(k - R.layerK) / R.layerK > 0.2)) scheduleLayers(k);
    }
    /* Kleinstes Rechteck, das alles Spielrelevante enthält (plus Rand) */
    function playRect(map, routes) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      const add = (x, y, rx, ry) => { x0 = Math.min(x0, x - rx); x1 = Math.max(x1, x + rx); y0 = Math.min(y0, y - (ry == null ? rx : ry)); y1 = Math.max(y1, y + (ry == null ? rx : ry)); };
      for (const i of map.islands) {
        if (i.dock) add(i.x, i.y + 16, i.w / 2 + 10, i.h / 2 + 30);
        else add(i.x, i.y + i.ry * 0.25, i.rx * 1.1 + 8, i.ry * 1.1 + i.ry * 0.25 + 14);
      }
      for (const r of routes) { const px = Math.max(16, Math.min(W - 16, r.xs[0] < 0 ? 22 : r.xs[0])), py = Math.max(16, Math.min(H - 16, r.ys[0])); add(px, py, 34, 40); }
      add(map.core[0], map.core[1], 64, 70);
      for (const p of map.pads) add(p.x, p.y, 30, 30);
      for (const d of map.deco) if (d.block) add(d.x, d.y, d.block + 10);
      const pad = 12;
      return { x0: Math.max(0, x0 - pad), y0: Math.max(0, y0 - pad), x1: Math.min(W, x1 + pad), y1: Math.min(H, y1 + pad) };
    }
    function setPad(p) { R.pad = Object.assign({ l: 0, r: 0, t: 0, b: 0 }, p); view(); }
    let layerTimer = 0;
    function scheduleLayers(k) {
      if (!R.layers) { buildLayers(k); return; }
      clearTimeout(layerTimer); layerTimer = setTimeout(() => buildLayers(Math.min(2.6, R.scale * R.dpr)), 160);
    }
    function toWorld(cx, cy) { return { x: (cx - R.ox) / R.scale, y: (cy - R.oy) / R.scale }; }
    function toScreen(x, y) { return { x: x * R.scale + R.ox, y: y * R.scale + R.oy }; }

    /* ---------------------------------------------------------- Kartenebenen */
    const clouds = [], snow = [];
    function setMap(map, routes) {
      R.map = map; R.routes = routes; R.layers = null; R.play = playRect(map, routes); R._skyG = null;
      clouds.length = 0;
      const rnd = seeded(map.id.length * 977 + 13);
      for (let i = 0; i < 6; i++) clouds.push({ x: rnd() * (W + 400) - 200, y: 40 + rnd() * (H - 60), s: 0.6 + rnd() * 1.1, v: 5 + rnd() * 8, a: 0.25 + rnd() * 0.3 });
      snow.length = 0;
      if (map.theme.kind === 'snow') for (let i = 0; i < 50; i++) snow.push({ x: rnd() * W, y: rnd() * H, v: 12 + rnd() * 20, s: 0.8 + rnd() * 1.6, ph: rnd() * TAU });
      view();
      buildLayers(Math.min(2.6, R.scale * R.dpr));
    }
    function islandPts(isl, n) {
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU, w = S.islandWobble(isl, a);
        pts.push([isl.x + Math.cos(a) * isl.rx * w, isl.y + Math.sin(a) * isl.ry * w]);
      }
      return pts;
    }
    function pathPoly(g, pts) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); }

    function buildLayers(k) {
      const map = R.map; if (!map || typeof document === 'undefined') return;
      k = Math.max(0.6, k);
      R.layerK = k;
      const mk = () => { const c = document.createElement('canvas'); c.width = Math.round((W + 2 * EX) * k); c.height = Math.round((H + 2 * EX) * k); const g = c.getContext('2d'); g.scale(k, k); g.translate(EX, EX); return [c, g]; };
      const [bg, gb] = mk(), [fg, gf] = mk();
      const th = map.theme;
      // Himmel
      const sky = gb.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, th.sky[0]); sky.addColorStop(0.75, th.sky[1]); sky.addColorStop(1, th.horizon);
      gb.fillStyle = sky; gb.fillRect(-EX, -EX, W + 2 * EX, H + 2 * EX);
      const rnd = seeded(map.id.length * 131 + 7);
      for (let i = 0; i < 22; i++) {
        const x = rnd() * (W + 2 * EX) - EX, y = H - 30 + rnd() * 60, r = 50 + rnd() * 80;
        gb.fillStyle = A.rgba(th.kind === 'storm' ? '#8d90b8' : '#ffffff', th.kind === 'storm' ? 0.3 : 0.5);
        gb.beginPath(); gb.arc(x, y, r, 0, TAU); gb.fill();
      }
      // Wasserfälle (statisch, fallen hinter den Inseln in den Himmel)
      for (const d of map.deco) if (d.t === 'waterfall' || d.t === 'icefall') {
        const ice = d.t === 'icefall';
        const gr = gb.createLinearGradient(0, d.y, 0, d.y + 150);
        gr.addColorStop(0, ice ? 'rgba(220,240,255,.95)' : 'rgba(190,230,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        gb.fillStyle = gr; gb.fillRect(d.x - 9, d.y, 18, 150);
      }
      // Inseln: Unterseite
      const isls = map.islands;
      for (const isl of isls) {
        if (isl.dock) continue;
        const pts = islandPts(isl, 72);
        const depth = isl.ry * 0.7 + 26;
        gf.beginPath();
        const lower = pts.filter((p, i) => i <= 36);
        gf.moveTo(lower[0][0], lower[0][1]);
        for (const p of lower) gf.lineTo(p[0], p[1]);
        const r2 = seeded(isl.seed * 31 + 5);
        for (let i = 36; i >= 0; i -= 2) {
          const a = i / 72 * TAU, f = Math.sin(a), jag = (r2() - 0.5) * 14;
          gf.lineTo(isl.x + Math.cos(a) * isl.rx * (0.95 - 0.55 * f), isl.y + Math.sin(a) * isl.ry * 0.9 + f * depth + jag * f);
        }
        gf.closePath();
        const cg = gf.createLinearGradient(0, isl.y, 0, isl.y + isl.ry + depth);
        cg.addColorStop(0, th.cliff); cg.addColorStop(1, th.cliffDark);
        gf.fillStyle = cg; gf.fill();
        gf.lineWidth = 2.5; gf.strokeStyle = A.INK; gf.stroke();
      }
      // Inseln: Oberfläche (ruhige Fläche, wenig Textur)
      for (const isl of isls) {
        if (isl.dock) continue;
        const pts = islandPts(isl, 72);
        gf.save(); gf.translate(0, 7); pathPoly(gf, pts); gf.fillStyle = th.grassDark; gf.fill(); gf.lineWidth = 2.5; gf.strokeStyle = A.INK; gf.stroke(); gf.restore();
        pathPoly(gf, pts);
        const sg = gf.createRadialGradient(isl.x - isl.rx * 0.3, isl.y - isl.ry * 0.4, 10, isl.x, isl.y, Math.max(isl.rx, isl.ry) * 1.1);
        sg.addColorStop(0, A.lt(th.grass, 0.14)); sg.addColorStop(1, th.grass);
        gf.fillStyle = sg; gf.fill(); gf.lineWidth = 2.5; gf.strokeStyle = A.INK; gf.stroke();
        gf.save(); pathPoly(gf, pts); gf.clip();
        const r3 = seeded(isl.seed * 7 + 1);
        const n = Math.round(isl.rx * isl.ry / 900);
        for (let i = 0; i < n; i++) {
          const a = r3() * TAU, rr = Math.sqrt(r3()) * 0.9;
          const x = isl.x + Math.cos(a) * isl.rx * rr, y = isl.y + Math.sin(a) * isl.ry * rr;
          gf.fillStyle = A.rgba(th.kind === 'snow' ? '#ffffff' : A.dk(th.grass, 0.18), th.kind === 'snow' ? 0.6 : 0.35);
          gf.beginPath(); gf.ellipse(x, y, 4 + r3() * 6, 2 + r3() * 3, 0, 0, TAU); gf.fill();
        }
        gf.restore();
      }
      // Holzstege (Docks)
      for (const d of isls) {
        if (!d.dock) continue;
        for (const x of [d.x - d.w / 2 + 10, d.x + d.w / 2 - 10]) A.box(gf, x - 4, d.y, 8, d.h / 2 + 34, 2, '#7c5233', 2);
        A.box(gf, d.x - d.w / 2, d.y - d.h / 2 + 6, d.w, d.h, 6, '#7c5233', 2.5);
        A.box(gf, d.x - d.w / 2, d.y - d.h / 2, d.w, d.h, 6, '#c08a58', 2.5);
        gf.strokeStyle = A.rgba(A.INK, 0.3); gf.lineWidth = 1.2;
        for (let x = d.x - d.w / 2 + 14; x < d.x + d.w / 2; x += 14) { gf.beginPath(); gf.moveTo(x, d.y - d.h / 2 + 3); gf.lineTo(x, d.y + d.h / 2 - 3); gf.stroke(); }
      }
      // Sockel mit Bonus
      for (const p of map.pads) {
        A.ell(gf, p.x, p.y + 3, 24, 11, p.kind === 'crystal' ? '#8a5ad1' : '#4a536b', 2);
        A.ell(gf, p.x, p.y, 24, 11, p.kind === 'crystal' ? '#c48bff' : '#7d8aa3', 2);
        A.ell(gf, p.x, p.y, 16, 7, p.kind === 'crystal' ? '#f3e0ff' : '#bff3ff', 1.4);
      }
      // Strecke: ein klarer, durchgehender Weg. Über offenem Himmel als Holzbrücke.
      const isOver = (x, y) => { for (const isl of isls) if (S.islandDepth(isl, x, y) > -4) return true; return false; };
      const strokeRoute = (r, w, col) => {
        gf.strokeStyle = col; gf.lineWidth = w; gf.lineJoin = 'round'; gf.lineCap = 'round';
        gf.beginPath(); gf.moveTo(r.xs[0], r.ys[0]); for (let i = 1; i < r.n; i++) gf.lineTo(r.xs[i], r.ys[i]); gf.stroke();
      };
      for (const r of R.routes) { gf.save(); gf.translate(0, 5); strokeRoute(r, MP.PATH_W + 10, A.rgba('#000000', 0.16)); gf.restore(); }
      for (const r of R.routes) strokeRoute(r, MP.PATH_W + 8, A.INK);
      for (const r of R.routes) strokeRoute(r, MP.PATH_W + 3, th.pathEdge);
      for (const r of R.routes) strokeRoute(r, MP.PATH_W - 6, th.path);
      // Brückenplanken über Himmelslücken
      for (const r of R.routes) {
        for (let i = 2; i < r.n - 2; i += 2) {
          const x = r.xs[i], y = r.ys[i];
          if (x < -10 || x > W + 10 || isOver(x, y)) continue;
          const a = Math.atan2(r.ys[i + 1] - r.ys[i - 1], r.xs[i + 1] - r.xs[i - 1]);
          gf.save(); gf.translate(x, y); gf.rotate(a);
          gf.fillStyle = (i / 2) % 2 ? '#b07a4a' : '#c08a58';
          gf.fillRect(-7.5, -MP.PATH_W / 2 + 2, 15, MP.PATH_W - 4);
          gf.strokeStyle = A.rgba(A.INK, 0.35); gf.lineWidth = 1; gf.strokeRect(-7.5, -MP.PATH_W / 2 + 2, 15, MP.PATH_W - 4);
          gf.restore();
        }
        for (const side of [-1, 1]) {
          gf.strokeStyle = '#6b4532'; gf.lineWidth = 3; gf.beginPath(); let on = false;
          for (let i = 1; i < r.n; i++) {
            const x = r.xs[i], y = r.ys[i];
            const sky = !(x < -10 || x > W + 10 || isOver(x, y));
            const a = Math.atan2(r.ys[i] - r.ys[i - 1], r.xs[i] - r.xs[i - 1]);
            const px = x - Math.sin(a) * side * (MP.PATH_W / 2 + 1), py = y + Math.cos(a) * side * (MP.PATH_W / 2 + 1);
            if (sky) { if (!on) { gf.moveTo(px, py); on = true; } else gf.lineTo(px, py); } else on = false;
          }
          gf.stroke();
        }
      }
      // Wenige Details
      const decos = map.deco.slice().sort((a, b) => a.y - b.y);
      for (const d of decos) if (d.t !== 'waterfall' && d.t !== 'icefall' && d.t !== 'crystal') A.drawDeco(gf, d, 0);
      // eine einzige Kartenebene (spart ein Vollbild-Zeichnen pro Bild)
      gb.setTransform(1, 0, 0, 1, 0, 0); gb.drawImage(fg, 0, 0);
      R.layers = { base: bg, k };
    }

    /* ---------------------------------------------------------- Effekte */
    function spawn(o) {
      if (fx.length >= MAX_FX * (R.quality === 'low' ? 0.45 : 1)) return null;
      const p = POOL.pop() || {};
      for (const k in p) delete p[k];
      Object.assign(p, o); p.age = 0;
      fx.push(p);
      return p;
    }
    function ring(x, y, r, color, life, w) { spawn({ k: 'ring', x, y, r0: r * 0.25, r1: r, color, life: life || 0.35, w: w || 3 }); }
    function flash(x, y, r, color, life) { spawn({ k: 'flash', x, y, r, color, life: life || 0.18 }); }
    function sparks(x, y, n, color, speed, life) {
      if (R.quality === 'low') n = Math.ceil(n / 2);
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = (0.4 + Math.random()) * (speed || 90); spawn({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, color, life: (life || 0.4) * (0.6 + Math.random() * 0.6), s: 1.6 + Math.random() * 2 }); }
    }
    function shards(x, y, n, color) {
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = 50 + Math.random() * 90; spawn({ k: 'shard', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, color, life: 0.35 + Math.random() * 0.2, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 14, s: 2.4 + Math.random() * 2 }); }
    }
    function smoke(x, y, n, color, s) { for (let i = 0; i < n; i++) spawn({ k: 'smoke', x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 30, vy: -10 - Math.random() * 20, color: color || '#5a5168', life: 0.6 + Math.random() * 0.4, s: (s || 6) * (0.7 + Math.random() * 0.6) }); }
    function text(x, y, str, color, size) { spawn({ k: 'text', x, y, str, color: color || '#ffd23f', life: 0.9, s: size || 13 }); }
    function bolt(pts, color, life, w) {
      const jag = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
        const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / 14));
        for (let j = 0; j < n; j++) { const t = j / n; jag.push([x1 + (x2 - x1) * t + (j ? (Math.random() - 0.5) * 12 : 0), y1 + (y2 - y1) * t + (j ? (Math.random() - 0.5) * 12 : 0)]); }
      }
      jag.push(pts[pts.length - 1]);
      spawn({ k: 'bolt', pts: jag, color: color || '#7fe3ff', life: life || 0.2, w: w || 2.5 });
    }
    function shakeIt(v) { if (!R.reduced) R.shake = Math.min(10, R.shake + v); }

    let popBudget = 0;
    function consume(ev) {
      switch (ev.k) {
        case 'shot': {
          const t = ev.t;
          if (ev.unit) { flash(ev.x, ev.y - 8, 7, '#ffd23f', 0.07); break; }
          if (t.type === 'kanone') { const x = t.x + 12 + Math.cos(t.aim) * 24, y = t.y - 14 + Math.sin(t.aim) * 24; flash(x, y, 14, '#ffb02e', 0.1); smoke(x, y, 2, '#9aa3b5', 6); shakeIt(0.4); }
          else if (t.type === 'minigun') { const x = t.x + Math.cos(t.aim) * 30, y = t.y - 26 + Math.sin(t.aim) * 30; flash(x, y, 8, t.paths.a >= 3 ? '#7fe3ff' : '#ffd23f', 0.05); }
          else if (t.type === 'moerser') { const x = t.x + 14 * t.face, y = t.y - 40; flash(x, y, 12, '#ffb02e', 0.1); smoke(x, y, 3, '#9aa3b5', 7); shakeIt(0.5); }
          else if (t.type === 'sniper') { flash(t.x + Math.cos(t.aim) * 34 * (t.face), t.y - 19, 9, '#fff3a0', 0.06); }
          break;
        }
        case 'snipe': { const t = ev.t; spawn({ k: 'line', x1: t.x + t.face * 30, y1: t.y - 20, x2: ev.x, y2: ev.y, color: '#fff3a0', life: 0.08, w: 1.6 }); sparks(ev.x, ev.y, 3, '#fff3a0', 80, 0.2); break; }
        case 'hit': if (R.quality !== 'low' && Math.random() < 0.5) sparks(ev.x, ev.y, 2, ev.kind === 'beam' ? '#bff3ff' : '#ffe9a0', 60, 0.2); break;
        case 'pop': {
          if (popBudget <= 0) break;
          popBudget--;
          const col = (EN.ENEMIES[ev.from] && EN.ENEMIES[ev.from].color) || '#ffffff';
          shards(ev.x, ev.y, R.quality === 'low' ? 2 : ev.split ? 6 : 4, col);
          if (!ev.to && popBudget > 4) flash(ev.x, ev.y, 10, '#ffffff', 0.08);
          break;
        }
        case 'immune': if (R.quality !== 'low') spawn({ k: 'immune', x: ev.x, y: ev.y, life: 0.5 }); break;
        case 'boom': {
          const col = ev.kind === 'fire' || ev.kind === 'arrowPhoenix' ? '#ff6b2d' : ev.kind === 'potion' ? '#9be15d' : ev.kind === 'sticky' ? '#ff8f3d' : ev.kind === 'spear' ? '#f4e2b0' : '#ffb02e';
          flash(ev.x, ev.y, ev.r * 1.25, col, 0.18);
          ring(ev.x, ev.y, ev.r, ev.kind === 'potion' ? '#d6ffb0' : '#ffe2a0', 0.28, ev.kind === 'cluster' ? 2 : 3);
          if (ev.kind !== 'cluster' && ev.kind !== 'potion' && ev.kind !== 'spear' && R.quality !== 'low') { smoke(ev.x, ev.y, 2, '#6b6378', ev.r * 0.18); sparks(ev.x, ev.y, 4, col, 110); }
          if (ev.kind === 'big') shakeIt(1.5);
          break;
        }
        case 'chain': bolt(ev.pts, ev.kind === 'bolt' ? '#ffe14d' : '#d9a8ff', 0.2, 2.2); break;
        case 'strike': {
          if (ev.kind === 'ghost') { spawn({ k: 'ghost', x: ev.x, y: ev.y, life: 0.5 }); flash(ev.x, ev.y, 22, '#bff3ff', 0.2); }
          else if (ev.kind === 'strike') { spawn({ k: 'line', x1: ev.x + 140, y1: ev.y - 300, x2: ev.x, y2: ev.y, color: '#fff3a0', life: 0.12, w: 3 }); flash(ev.x, ev.y, 30, '#ffb02e', 0.2); ring(ev.x, ev.y, 34, '#fff3a0', 0.3, 3); }
          else { bolt([[ev.x + (Math.random() - 0.5) * 40, ev.y - 260], [ev.x, ev.y]], '#ffe14d', 0.25, 3.5); flash(ev.x, ev.y, 26, '#7fe3ff', 0.2); }
          break;
        }
        case 'zap': spawn({ k: 'line', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, color: '#e6e9f0', life: 0.1, w: 1.4 }); break;
        case 'kill': if (ev.boss) { smoke(ev.x, ev.y, 10, '#3a3346', 12); shards(ev.x, ev.y, 18, '#c0c6d6'); ring(ev.x, ev.y, 120, '#ffd23f', 0.6, 5); flash(ev.x, ev.y, 120, '#ffb02e', 0.4); shakeIt(9); } break;
        case 'leak': R.coreHurt = 0.6; flash(R.map.core[0], R.map.core[1] - 30, 60, '#ff4d5e', 0.3); shakeIt(ev.leak >= 50 ? 8 : 2); break;
        case 'pulse': ring(ev.t.x, ev.t.y - 8, ev.r, '#e6fbff', 0.4, 4); flash(ev.t.x, ev.t.y - 8, ev.r * 0.8, '#bff3ff', 0.2); break;
        case 'regrow': if (R.quality !== 'low') ring(ev.x, ev.y, 18, '#3ddc84', 0.3, 2); break;
        case 'shrink': spawn({ k: 'line', x1: ev.from.x, y1: ev.from.y - 30, x2: ev.x, y2: ev.y, color: '#ff5fa2', life: 0.25, w: 2 }); ring(ev.x, ev.y, 22, '#ff5fa2', 0.4, 3); break;
        case 'tornado': spawn({ k: 'tornado', x: ev.x, y: ev.y, life: 0.8 }); break;
        case 'flame': spawn({ k: 'flame', x1: ev.t.x + ev.t.face * 14, y1: ev.t.y - 30, x2: ev.x, y2: ev.y, life: 0.16 }); break;
        case 'brew': spawn({ k: 'line', x1: ev.from.x, y1: ev.from.y - 30, x2: ev.to.x, y2: ev.to.y - 30, color: '#ff5fa2', life: 0.3, w: 2 }); ring(ev.to.x, ev.to.y - 20, 26, '#ff5fa2', 0.4, 3); break;
        case 'sack': text(ev.t.x, ev.t.y - 50, '+' + ev.amt, '#ffd23f', 14); for (let i = 0; i < 5; i++) spawn({ k: 'coin', x: ev.t.x, y: ev.t.y - 30, vx: (Math.random() - 0.5) * 80, vy: -110 - Math.random() * 60, life: 0.6 }); break;
        case 'phase': ring(ev.x, ev.y, 160, '#ff4dd2', 0.7, 6); flash(ev.x, ev.y, 100, '#ff8ff0', 0.4); shakeIt(6); break;
        case 'place': ring(ev.t.x, ev.t.y, 34, '#ffffff', 0.4, 3); smoke(ev.t.x, ev.t.y, 4, '#d9d2c0', 6); break;
        case 'upgrade': ring(ev.t.x, ev.t.y - 10, 42, A.PATH_COL[ev.p], 0.5, 4); for (let i = 0; i < 10; i++) spawn({ k: 'star', x: ev.t.x + (Math.random() - 0.5) * 40, y: ev.t.y - 10 - Math.random() * 40, vy: -40 - Math.random() * 40, color: A.PATH_COL[ev.p], life: 0.7 }); break;
        case 'sell': for (let i = 0; i < 8; i++) spawn({ k: 'coin', x: ev.t.x, y: ev.t.y - 10, vx: (Math.random() - 0.5) * 120, vy: -120 - Math.random() * 80, life: 0.7 }); text(ev.t.x, ev.t.y - 40, '+' + ev.v, '#ffd23f', 15); break;
        case 'build': smoke(ev.x, ev.y, 3, '#d9d2c0', 5); ring(ev.x, ev.y, 18, '#ffd23f', 0.3, 2); break;
        case 'poof': smoke(ev.x, ev.y, 3, '#9aa3b5', 5); break;
        case 'level': { const t = ev.t; ring(t.x, t.y - 20, 60, '#ffd23f', 0.6, 5); flash(t.x, t.y - 22, 54, '#fff3a0', 0.35); text(t.x, t.y - 78, 'Level ' + ev.lv + '!', '#ffd23f', 17); for (let i = 0; i < 12; i++) spawn({ k: 'star', x: t.x + (Math.random() - 0.5) * 50, y: t.y - 20 - Math.random() * 40, vy: -50 - Math.random() * 40, life: 0.8 }); break; }
        case 'ability': ring(ev.t.x, ev.t.y - 20, 90, '#ffffff', 0.5, 5); flash(ev.t.x, ev.t.y - 20, 70, '#fff3a0', 0.3); if (ev.id === 'freezeAll' || ev.id === 'timestop') flash(W / 2, H / 2, 900, '#bff3ff', 0.6); if (ev.id === 'rebirth') { flash(W / 2, H / 2, 1000, '#ffb02e', 0.6); shakeIt(5); } if (ev.id === 'slowAll') flash(W / 2, H / 2, 900, '#e6e07a', 0.5); break;
      }
    }

    function stepFx(dt) {
      for (let i = fx.length - 1; i >= 0; i--) {
        const p = fx[i];
        p.age += dt;
        if (p.age >= p.life) { fx[i] = fx[fx.length - 1]; fx.pop(); POOL.push(p); continue; }
        if (p.vx != null) { p.x += p.vx * dt; p.y += p.vy * dt; }
        if (p.k === 'spark' || p.k === 'shard' || p.k === 'coin') p.vy += 260 * dt;
        if (p.k === 'smoke') { p.vx *= 0.96; p.vy *= 0.97; }
        if (p.k === 'shard') p.rot += p.vr * dt;
        if (p.k === 'star') p.y += p.vy * dt;
        if (p.k === 'text') p.y -= 26 * dt;
      }
    }
    function pl(g, pts) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke(); }
    function th0x() { return R.map.theme; }
    /* Wolken außerhalb der Karte: füllen den Dekorbereich, wenn der Bildschirm breiter/höher als der Spielbereich ist */
    const farClouds = [];
    function drawFarClouds(g, th) {
      if (!farClouds.length || farClouds.map !== R.map.id) {
        farClouds.length = 0; farClouds.map = R.map.id;
        const rnd = seeded(R.map.id.length * 4099 + 31);
        for (let i = 0; i < 44; i++) farClouds.push({ x: -1500 + rnd() * (W + 3000), y: -1100 + rnd() * (H + 2200), s: 0.7 + rnd() * 1.4, v: 3 + rnd() * 6, a: 0.28 + rnd() * 0.3 });
      }
      const storm = th.kind === 'storm';
      g.fillStyle = storm ? '#8d90b8' : '#ffffff';
      for (const c of farClouds) {
        const x = ((c.x + R.now * c.v + 1500) % (W + 3000)) - 1500;
        if (x > -EX && x < W + EX && c.y > -EX && c.y < H + EX) continue;   // innerhalb der Karte übernimmt das Kartenbild
        g.globalAlpha = c.a * (storm ? 0.7 : 1);
        g.beginPath(); g.ellipse(x, c.y, 70 * c.s, 24 * c.s, 0, 0, TAU); g.ellipse(x - 38 * c.s, c.y + 6 * c.s, 44 * c.s, 18 * c.s, 0, 0, TAU); g.ellipse(x + 42 * c.s, c.y + 7 * c.s, 48 * c.s, 17 * c.s, 0, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    }
    function drawFx(g) {
      for (const p of fx) {
        const t = p.age / p.life, a = 1 - t;
        switch (p.k) {
          case 'ring': g.globalAlpha = a; g.strokeStyle = p.color; g.lineWidth = p.w * a + 0.5; g.beginPath(); g.arc(p.x, p.y, p.r0 + (p.r1 - p.r0) * Math.sqrt(t), 0, TAU); g.stroke(); break;
          case 'flash': g.globalAlpha = a * 0.9; A.glow(g, p.x, p.y, p.r * (0.6 + t * 0.6), p.color, 0.85); break;
          case 'spark': g.globalAlpha = a; g.fillStyle = p.color; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); break;
          case 'shard': g.globalAlpha = a; g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.color; g.beginPath(); g.moveTo(-p.s, -p.s * 0.6); g.lineTo(p.s, 0); g.lineTo(-p.s * 0.4, p.s * 0.8); g.closePath(); g.fill(); g.strokeStyle = A.INK; g.lineWidth = 0.8; g.stroke(); g.restore(); break;
          case 'smoke': g.globalAlpha = a * 0.5; g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.s * (1 + t), 0, TAU); g.fill(); break;
          case 'coin': g.globalAlpha = a; A.ell(g, p.x, p.y, 3.6, 3.6, '#ffd23f', 1); break;
          case 'star': g.globalAlpha = a; A.sparkle(g, p.x, p.y, 3.8, p.color); break;
          case 'text': g.globalAlpha = Math.min(1, a * 1.6); g.font = `800 ${p.s}px Fredoka, Nunito, system-ui, sans-serif`; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = A.INK; g.strokeText(p.str, p.x, p.y); g.fillStyle = p.color; g.fillText(p.str, p.x, p.y); break;
          case 'bolt': g.strokeStyle = p.color; g.lineWidth = p.w + 3; g.globalAlpha = a * 0.4; pl(g, p.pts); g.globalAlpha = a; g.strokeStyle = '#ffffff'; g.lineWidth = p.w * 0.6; pl(g, p.pts); break;
          case 'line': g.globalAlpha = a; g.strokeStyle = p.color; g.lineWidth = p.w; g.beginPath(); g.moveTo(p.x1, p.y1); g.lineTo(p.x2, p.y2); g.stroke(); break;
          case 'immune': g.globalAlpha = a; g.save(); g.translate(p.x, p.y - t * 10); A.poly(g, [0, -6, 5, -4, 4, 2, 0, 6, -4, 2, -5, -4], '#c0c6d6', 1.2); g.restore(); break;
          case 'tornado': g.globalAlpha = a * 0.8; g.strokeStyle = '#ffffff'; g.lineWidth = 2; for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(p.x, p.y - i * 9, 22 - i * 4, 6 - i, R.now * 6 + i, 0, Math.PI * 1.6); g.stroke(); } break;
          case 'flame': {
            const dx = p.x2 - p.x1, dy = p.y2 - p.y1, L = Math.hypot(dx, dy) || 1;
            for (let i = 0; i < 5; i++) { const f = (i + 1) / 5; g.globalAlpha = a * (1 - f * 0.4); A.glow(g, p.x1 + dx * f, p.y1 + dy * f, 6 + f * 12, i % 2 ? '#ffd23f' : '#ff6b2d', 0.85); }
            break;
          }
          case 'ghost': g.globalAlpha = a; g.save(); g.translate(p.x, p.y - 20 + t * 20); A.ell(g, 0, 0, 7, 9, '#e6f4ff', 1.2); g.restore(); break;
        }
      }
      g.globalAlpha = 1;
    }

    /* ---------------------------------------------------------- Gegner */
    function drawEnemy(g, e) {
      const frame = Math.floor(R.now * 16 + e.id) % 2;
      const key = A.enemyKey(e);
      const x = e.x, y = e.y - (e.boss ? 0 : 4);
      if (e.camo) g.globalAlpha = 0.62 + Math.sin(R.now * 5 + e.id) * 0.08;
      if (e.boss) {
        const crack = e.hp / e.maxHp < 0.25 ? 3 : e.hp / e.maxHp < 0.5 ? 2 : e.hp / e.maxHp < 0.75 ? 1 : 0;
        const spr = A.enemySprite(e.type, key, frame, crack);
        g.save(); g.translate(x, y); g.rotate(e.a);
        if (Math.cos(e.a) < 0) g.scale(1, -1);
        A.blit(g, spr, 0, 0);
        if (e.hitFlash > 0 && R.quality !== 'low') { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(0.4, e.hitFlash * 5); A.blit(g, spr, 0, 0); g.globalCompositeOperation = 'source-over'; }
        g.restore();
        g.globalAlpha = 1;
        // Lebensleiste
        const w = Math.max(40, e.r * 2), bx = x - w / 2, by = y - e.r - 18;
        g.fillStyle = 'rgba(21,15,43,.85)'; g.fillRect(bx - 1, by - 1, w + 2, 6);
        g.fillStyle = e.hp / e.maxHp > 0.5 ? '#3ddc84' : e.hp / e.maxHp > 0.25 ? '#ffd23f' : '#ff4d5e';
        g.fillRect(bx, by, w * Math.max(0, e.hp / e.maxHp), 4);
        if (e.invuln > 0) { g.globalAlpha = 0.5; g.strokeStyle = '#ff8ff0'; g.lineWidth = 3; g.beginPath(); g.ellipse(x, y, e.r + 22, e.r + 8, e.a, 0, TAU); g.stroke(); g.globalAlpha = 1; }
      } else {
        const crack = e.type === 'stein' ? (e.hp / e.maxHp < 0.3 ? 3 : e.hp / e.maxHp < 0.6 ? 2 : e.hp / e.maxHp < 0.9 ? 1 : 0) : 0;
        const spr = A.enemySprite(e.type, key, frame, crack);
        const bob = Math.sin(R.now * 6 + e.id) * 1.5;
        A.blit(g, spr, x, y + bob);
        if (e.hitFlash > 0 && R.quality !== 'low') { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(0.5, e.hitFlash * 6); A.blit(g, spr, x, y + bob); g.restore(); }
      }
      g.globalAlpha = 1;
      const r = e.r;
      if (e.frozenT > 0) { g.globalAlpha = 0.5; A.ell(g, x, y, r + 3, r + 3, '#d8f6ff', 1.2); g.globalAlpha = 0.9; A.poly(g, [x - r * 0.6, y - r * 0.4, x - r * 0.2, y - r * 0.9, x, y - r * 0.4], '#ffffff', 0); g.globalAlpha = 1; }
      else if (e.slowT > 0 && e.slowPct > 0.05) { g.globalAlpha = 0.85; for (let i = 0; i < 2; i++) { const a = R.now * 2 + i * 3.1; A.sparkle(g, x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3) * 0.6, 2.6, '#e6fbff'); } g.globalAlpha = 1; }
      if (e.burnT > 0) for (let i = 0; i < 2; i++) A.glow(g, x + (i ? 4 : -4), y - r * 0.6 - ((R.now * 30 + i * 7) % 10), 5, '#ff8f3d', 0.9);
      if (e.stunT > 0) for (let i = 0; i < 3; i++) { const a = R.now * 6 + i * 2.1; A.star(g, x + Math.cos(a) * 9, y - r - 8 + Math.sin(a) * 3, 2.4, '#ffd23f'); }
      if (e.brittleT > 0 && R.quality !== 'low') { g.strokeStyle = 'rgba(191,243,255,.9)'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, r + 2, 0, TAU); g.stroke(); }
    }

    /* ---------------------------------------------------------- Bild */
    function frame(api, dt, ui) {
      const sim = api.sim;
      R.now += dt;
      popBudget = R.quality === 'low' ? 6 : 18;
      stepFx(dt);
      if (R.coreHurt > 0) R.coreHurt -= dt;
      const g = ctx;
      g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
      let sx = 0, sy = 0;
      if (R.shake > 0) { sx = (Math.random() - 0.5) * R.shake; sy = (Math.random() - 0.5) * R.shake; R.shake = Math.max(0, R.shake - dt * 30); }
      const mx = R.ox + sx, my = R.oy + sy;
      g.translate(mx, my); g.scale(R.scale, R.scale);
      // Himmel in Weltkoordinaten über die gesamte Fläche (nahtlos zum Kartenbild), darüber ziehende Wolken im Dekorbereich
      if (R.map) {
        const th0 = R.map.theme;
        if (!R._skyG) { const lg = g.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, th0.sky[0]); lg.addColorStop(0.75, th0.sky[1]); lg.addColorStop(1, th0.horizon); R._skyG = lg; }
        g.fillStyle = R._skyG;
      } else g.fillStyle = '#7cc8ff';
      g.fillRect(-3000, -3000, W + 6000, H + 6000);
      if (R.map && R.map.theme && !R.reduced) drawFarClouds(g, th0x());
      if (!R.layers) return;
      g.drawImage(R.layers.base, -EX, -EX, W + 2 * EX, H + 2 * EX);
      const th = R.map.theme;
      for (const d of R.map.deco) if (d.t === 'crystal') A.drawDeco(g, d, R.now);
      // Portale an den Streckenanfängen
      const starts = new Set();
      for (const r of R.routes) { const key = Math.round(r.ys[0]) + ':' + Math.round(r.xs[0]); if (starts.has(key)) continue; starts.add(key); g.save(); g.translate(Math.max(16, Math.min(W - 16, r.xs[0] < 0 ? 22 : r.xs[0])), Math.max(16, Math.min(H - 16, r.ys[0] < 0 ? 22 : r.ys[0]))); A.drawPortal(g, R.now); g.restore(); }

      // Feld-Effekte: Feuer, Eis, Wurzeln, Kleber
      for (const p of sim.patches) {
        const k = p.kind, fade = Math.min(1, p.t / 0.5);
        g.globalAlpha = fade * 0.55;
        A.ell(g, p.x, p.y, p.r, p.r * 0.7, k === 'fire' ? '#ff8f3d' : k === 'vine' ? '#4e9a3a' : k === 'glue' ? '#e6d86a' : '#cdefff', 0);
        if (k === 'fire') { for (let i = 0; i < 3; i++) A.glow(g, p.x + (i - 1) * p.r * 0.5, p.y - ((R.now * 25 + i * 9) % 14), 8, '#ffd23f', 0.8); }
        else if (k === 'vine') {
          g.globalAlpha = fade * 0.95;
          for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + p.x, rr = p.r * (0.25 + (i % 3) * 0.22), x = p.x + Math.cos(a) * rr, y = p.y + Math.sin(a) * rr * 0.7, sw = Math.sin(R.now * 3 + i) * 2; A.poly(g, [x - 2, y + 2, x + sw, y - 9 - (i % 2) * 3, x + 2, y + 2], '#5cbf6a', 1); }
        } else if (k === 'glue') {
          g.globalAlpha = fade * 0.9;
          for (let i = 0; i < 4; i++) { const a = i * 1.7 + p.y, rr = p.r * 0.5, bob = Math.abs(Math.sin(R.now * 2 + i)) * 3; A.ell(g, p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr * 0.6 - bob, 3, 3, '#f7ecA0', 0.8); }
        }
        g.globalAlpha = 1;
      }
      for (const t of sim.towers) if (t.stats.blizzard) { g.globalAlpha = 0.14; A.ell(g, t.x, t.y, t.eff.range, t.eff.range, '#e6fbff', 0); g.globalAlpha = 1; }
      // Stachelfallen
      for (const u of sim.units) if (u.kind === 'spikes') { g.save(); g.translate(u.x, u.y); A.drawSpikes(g, u.sk, u.pierce / u.max); g.restore(); }
      // Effektbereiche (Auren) aller Verstärker – sichtbar beim Platzieren und wenn ein Turm gewählt ist
      const selT = ui && ui.selected && sim.towers.includes(ui.selected) ? ui.selected : null;
      if (ui && (ui.ghost || selT)) for (const t of sim.towers) if (hasAura(t.stats)) drawAura(g, t.x, t.y, t.stats.brew ? t.eff.range : t.stats.range, t === selT);
      // Streukegel der Minigun
      for (const t of sim.towers) if (t.stats.behavior === 'gatling') drawCone(g, t, t === selT || (ui && ui.aiming === t), ui && ui.aiming === t ? ui.aimCursor : null);
      // Reichweite der Auswahl
      if (selT) {
        const s = selT;
        if (!hasAura(s.stats) && !(s.stats.behavior === 'mortar' && !s.stats.autoAim)) drawRange(g, s.x, s.y, s.eff.range, true);
        if (hasAura(s.stats)) for (const o of sim.towers) if (o !== s && Math.hypot(o.x - s.x, o.y - s.y) <= (s.stats.brew ? s.eff.range : s.stats.range)) drawBuffMark(g, o.x, o.y);
      }
      // Mörser: Zielmarken am Boden (Reichweite = ganze Karte)
      for (const t of sim.towers) if (t.stats.behavior === 'mortar' && !t.stats.autoAim) drawMortarMark(g, t, t === selT || (ui && ui.aiming === t), ui && ui.aiming === t ? ui.aimCursor : null);
      // Schatten
      g.fillStyle = 'rgba(20,12,40,.2)';
      for (const e of sim.enemies) { if (!e.alive) continue; g.beginPath(); g.ellipse(e.x + (e.boss ? 10 : 0), e.y + (e.boss ? e.r * 0.9 : e.r * 0.7), e.r * (e.boss ? 1.3 : 0.85), e.r * 0.3, 0, 0, TAU); g.fill(); }
      // Tiefensortiert: Türme, Bodengegner, Geschütze, Festung
      const list = [];
      for (const t of sim.towers) list.push({ y: t.y, k: 0, o: t });
      for (const e of sim.enemies) if (e.alive && !e.boss) list.push({ y: e.y, k: 1, o: e });
      for (const u of sim.units) if (u.kind === 'sentry') list.push({ y: u.y, k: 2, o: u });
      list.push({ y: R.map.core[1], k: 3 });
      list.sort((a, b) => a.y - b.y);
      for (const it of list) {
        if (it.k === 0) {
          const t = it.o;
          if (t.buffs.overdrive > 0 || t.buffs.frenzy > 0) A.glow(g, t.x, t.y - 20, 34, '#ff8f3d', 0.35);
          if (t.brew && t.brew.until > sim.t) A.glow(g, t.x, t.y - 20, 30, '#ff5fa2', 0.3);
          const hero = TW.TOWERS[t.type].hero;
          A.drawTower(g, t.type, t.paths, { x: t.x, y: t.y, aim: t.aim, face: t.face, recoil: t.recoil, t: R.now, seed: t.id, scale: hero ? 1.12 : 0 });
          if (hero) drawHeroBadge(g, t, sim);
          if (ui && ui.selected === t) { g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.setLineDash([6, 5]); g.lineDashOffset = -R.now * 20; g.beginPath(); g.ellipse(t.x, t.y + 1, 28, 13, 0, 0, TAU); g.stroke(); g.setLineDash([]); }
          if (t.stats.ability && t.abilityCd <= 0) { A.glow(g, t.x + 18, t.y - 58, 9 + Math.sin(R.now * 5) * 2, '#ffd23f', 0.8); A.star(g, t.x + 18, t.y - 58, 5, '#ffffff'); }
        } else if (it.k === 1) drawEnemy(g, it.o);
        else if (it.k === 2) { const u = it.o; g.save(); g.translate(u.x, u.y); A.drawSentry(g, u.owner.stats.sentry && u.owner.stats.sentry.kind, u.aim, u.life / u.max); g.restore(); }
        else { g.save(); g.translate(R.map.core[0], R.map.core[1]); A.drawCore(g, R.now, R.coreHurt); g.restore(); }
      }
      // Zeppeline über allem anderen (folgen trotzdem exakt der Strecke)
      for (const e of sim.enemies) if (e.alive && e.boss) drawEnemy(g, e);
      for (const u of sim.units) if (u.kind === 'phoenix') { g.save(); g.translate(u.x, u.y); A.drawPhoenix(g, R.now, u.owner.paths.b >= 5); g.restore(); }
      // Feste Strahlen: durchgehend sichtbar, solange der Turm feuert
      let nBeams = 0;
      for (const t of sim.towers) if (t.beamFx && t.beamFx.until > sim.t) { drawBeam(g, t, sim.t); nBeams++; }
      R.beamsDrawn = nBeams;
      // Landemarkierung der Mörser-Granaten
      for (const p of sim.projs) if (p.lob && p.arc && !p.target) { g.globalAlpha = 0.55; g.strokeStyle = '#ff6b2d'; g.lineWidth = 2; g.setLineDash([6, 5]); g.beginPath(); g.ellipse(p.tx, p.ty, p.splash * 0.9, p.splash * 0.6, 0, 0, TAU); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
      // Geschosse
      for (const p of sim.projs) {
        let y = p.y;
        if (p.lob) { const L = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1, done = Math.min(1, p.dist / L); y -= Math.sin(done * Math.PI) * (p.arc || Math.min(50, L * 0.28)); }
        g.save(); g.translate(p.x, y); g.rotate(Math.atan2(p.vy, p.vx)); A.drawProj(g, p, R.now); g.restore();
      }
      drawFx(g);
      // Wetter
      if (th.kind === 'storm' && !R.reduced) {
        R._bolt = (R._bolt || 4) - dt;
        if (R._bolt <= 0) { R._bolt = 5 + Math.random() * 6; R._flash = 0.2; }
        if (R._flash > 0) { R._flash -= dt; g.fillStyle = `rgba(230,220,255,${R._flash * 0.4})`; g.fillRect(0, 0, W, H); }
      }
      if (snow.length) {
        g.fillStyle = '#ffffff';
        for (const s of snow) {
          s.y += s.v * dt; s.x += Math.sin(R.now + s.ph) * 10 * dt; if (s.y > H + 5) { s.y = -5; s.x = Math.random() * W; }
          g.globalAlpha = 0.75; g.beginPath(); g.arc(s.x, s.y, s.s, 0, TAU); g.fill();
        }
        g.globalAlpha = 1;
      }
      // Platzierungs-Vorschau
      if (ui && ui.ghost) {
        const gh = ui.ghost;
        if (gh.aura && gh.ok) {
          drawAura(g, gh.x, gh.y, gh.range, true);
          for (const o of sim.towers) if (Math.hypot(o.x - gh.x, o.y - gh.y) <= gh.range) drawBuffMark(g, o.x, o.y);
        } else drawRange(g, gh.x, gh.y, gh.range, gh.ok);
        if (gh.recv > 0 && gh.ok) drawBuffMark(g, gh.x, gh.y);
        g.globalAlpha = 0.8;
        A.drawTower(g, gh.type, { a: 0, b: 0, c: 0 }, { x: gh.x, y: gh.y, aim: -0.3, face: 1, t: R.now });
        g.globalAlpha = 1;
        if (!gh.ok) { g.strokeStyle = '#ff4d5e'; g.lineWidth = 3; g.beginPath(); g.moveTo(gh.x - 10, gh.y - 10); g.lineTo(gh.x + 10, gh.y + 10); g.moveTo(gh.x + 10, gh.y - 10); g.lineTo(gh.x - 10, gh.y + 10); g.stroke(); }
      }
    }

    /* Effektbereich eines Verstärkers: grüne Fläche mit gestricheltem Rand */
    function drawAura(g, x, y, r, strong) {
      g.save();
      g.fillStyle = strong ? 'rgba(93,255,176,.16)' : 'rgba(93,255,176,.08)';
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      g.strokeStyle = strong ? 'rgba(93,255,176,.95)' : 'rgba(93,255,176,.6)';
      g.lineWidth = strong ? 2.6 : 2; g.setLineDash([9, 7]); g.lineDashOffset = -R.now * 16;
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
      g.restore();
    }
    /* Markierung „bekommt einen Effekt“ über dem Turm */
    function drawBuffMark(g, x, y) {
      g.save();
      g.strokeStyle = 'rgba(93,255,176,.9)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(x, y + 1, 27, 12.5, 0, 0, TAU); g.stroke();
      const b = Math.sin(R.now * 5) * 2;
      A.poly(g, [x - 6, y - 62 + b, x, y - 70 + b, x + 6, y - 62 + b], '#3ddc84', 1.4);
      A.poly(g, [x - 6, y - 70 + b, x, y - 78 + b, x + 6, y - 70 + b], '#7dffb8', 1.2);
      g.restore();
    }
    /* Minigun: Streukegel. Die Kugeln fliegen unbegrenzt weit; der Kegel zeigt, wie sich ihre Streuung mit der Entfernung vergrößert.
       Mit Zielautomatik gibt es keine feste Richtung und damit keinen Kegel. */
    function drawCone(g, t, strong, cursor) {
      if (t.stats.autoAim) return;
      const ox = t.x, oy = t.y - 22;
      let ang = t.aimAng == null ? t.aim : t.aimAng;
      if (cursor) ang = Math.atan2(cursor.y - oy, cursor.x - ox);
      const sp = Math.max(0.004, t.stats.spread || 0), L = 1700, line = t.stats.line;
      const mx = ox + Math.cos(ang) * 26, my = oy + Math.sin(ang) * 26;
      g.save();
      const gr = g.createLinearGradient(mx, my, mx + Math.cos(ang) * L, my + Math.sin(ang) * L);
      const a0 = strong ? 0.3 : 0.12;
      gr.addColorStop(0, `rgba(255,210,63,${a0})`); gr.addColorStop(0.5, `rgba(255,210,63,${a0 * 0.45})`); gr.addColorStop(1, `rgba(255,210,63,${a0 * 0.12})`);
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(mx, my);
      if (line) { const nx = -Math.sin(ang) * 6, ny = Math.cos(ang) * 6; g.lineTo(mx + Math.cos(ang) * L + nx, my + Math.sin(ang) * L + ny); g.lineTo(mx + Math.cos(ang) * L - nx, my + Math.sin(ang) * L - ny); }
      else { g.lineTo(mx + Math.cos(ang - sp) * L, my + Math.sin(ang - sp) * L); g.lineTo(mx + Math.cos(ang + sp) * L, my + Math.sin(ang + sp) * L); }
      g.closePath(); g.fill();
      g.strokeStyle = strong ? 'rgba(255,232,130,.9)' : 'rgba(255,232,130,.35)'; g.lineWidth = strong ? 1.8 : 1.2; g.setLineDash([10, 8]); g.lineDashOffset = -R.now * 40;
      g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + Math.cos(ang) * L, my + Math.sin(ang) * L); g.stroke();
      if (!line) { g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + Math.cos(ang - sp) * L, my + Math.sin(ang - sp) * L); g.moveTo(mx, my); g.lineTo(mx + Math.cos(ang + sp) * L, my + Math.sin(ang + sp) * L); g.stroke(); }
      g.setLineDash([]);
      // Griff: Zielpunkt zum Ziehen/Antippen
      const d = cursor ? Math.min(900, Math.hypot(cursor.x - ox, cursor.y - oy)) : 110;
      const cx = ox + Math.cos(ang) * d, cy = oy + Math.sin(ang) * d, rr = 9 + (cursor ? Math.sin(R.now * 8) * 1.5 : 0);
      g.globalAlpha = strong ? 1 : 0.55; g.strokeStyle = '#ffe14d'; g.lineWidth = 2.2; g.lineCap = 'round';
      g.beginPath(); g.arc(cx, cy, rr, 0, TAU); g.moveTo(cx - rr - 5, cy); g.lineTo(cx - 3, cy); g.moveTo(cx + 3, cy); g.lineTo(cx + rr + 5, cy); g.moveTo(cx, cy - rr - 5); g.lineTo(cx, cy - 3); g.moveTo(cx, cy + 3); g.lineTo(cx, cy + rr + 5); g.stroke();
      g.restore();
    }

    /* Level-Plakette und Erfahrungsring des Helden */
    function drawHeroBadge(g, t, sim) {
      const h = sim.hero; if (!h) return;
      const XP = TW.HERO_XP, lv = h.level, a = XP[lv - 1] || 0, b = XP[lv] || a + 1;
      const f = lv >= XP.length ? 1 : Math.max(0, Math.min(1, (h.xp - a) / (b - a)));
      const x = t.x - 22, y = t.y - 6;
      g.save();
      g.beginPath(); g.arc(x, y, 11, 0, TAU); g.fillStyle = '#2b1f4a'; g.fill();
      g.beginPath(); g.arc(x, y, 11, -Math.PI / 2, -Math.PI / 2 + TAU * f); g.strokeStyle = '#ffd23f'; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(x, y, 11, 0, TAU); g.strokeStyle = A.INK; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#ffffff'; g.font = '800 11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(lv), x, y + 0.5);
      g.restore();
    }
    /* Fester Strahl: stabile, durchgehende Linie (kein Zufall, kein Flackern). Beim Dauerfeuer folgt sie live der Schussrichtung. */
    function drawBeam(g, t, now) {
      const b = t.beamFx, sun = b.kind === 'sun';
      let x1 = b.x1, y1 = b.y1, x2 = b.x2, y2 = b.y2;
      if (t.stats.behavior === 'gatling' && t.aimAng != null) {
        const a = t.aimAng, c = Math.cos(a), sn = Math.sin(a);
        x1 = t.x + c * 26; y1 = t.y - 22 + sn * 26;
        // bis zum Rand der Spielfläche (so weit reicht der Strahl tatsächlich)
        let k = 4000;
        if (c > 1e-6) k = Math.min(k, (W + 40 - x1) / c); else if (c < -1e-6) k = Math.min(k, (-40 - x1) / c);
        if (sn > 1e-6) k = Math.min(k, (H + 40 - y1) / sn); else if (sn < -1e-6) k = Math.min(k, (-40 - y1) / sn);
        x2 = x1 + c * Math.max(0, k); y2 = y1 + sn * Math.max(0, k);
      }
      const fade = Math.min(1, Math.max(0, (b.until - now) / 0.05));
      const w = (sun ? 9 : 5.5) * (1 + Math.sin(R.now * 5) * 0.04);
      const col = sun ? '#ffd23f' : '#7fe3ff';
      g.save(); g.lineCap = 'round';
      g.globalAlpha = 0.28 * fade; g.strokeStyle = col; g.lineWidth = w * 2.6; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      g.globalAlpha = 0.85 * fade; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      g.globalAlpha = fade; g.strokeStyle = '#ffffff'; g.lineWidth = w * 0.42; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      g.globalAlpha = 0.9 * fade; A.glow(g, x1, y1, w * 2.6, col, 0.9);
      g.restore();
    }
    /* Mörser-Zielpunkt: Ring in Explosionsgröße, Fadenkreuz; ausgewählt zusätzlich die Flugbahn-Andeutung */
    function drawMortarMark(g, t, strong, cursor) {
      const T = t.mTarget; if (!T && !cursor) return;
      const rad = (t.stats.splash || 48), pul = 1 + Math.sin(R.now * 4) * 0.05;
      g.save();
      if (T) {
        g.globalAlpha = strong ? 1 : 0.5;
        if (strong) { g.strokeStyle = 'rgba(255,107,45,.55)'; g.lineWidth = 2; g.setLineDash([4, 8]); g.lineDashOffset = -R.now * 30; g.beginPath(); g.moveTo(t.x, t.y - 30); g.quadraticCurveTo((t.x + T.x) / 2, Math.min(t.y, T.y) - 150, T.x, T.y); g.stroke(); g.setLineDash([]); }
        g.fillStyle = 'rgba(255,107,45,.16)'; g.strokeStyle = '#ff6b2d'; g.lineWidth = strong ? 3 : 2;
        g.beginPath(); g.ellipse(T.x, T.y, rad * pul, rad * 0.66 * pul, 0, 0, TAU); g.fill(); g.setLineDash([8, 6]); g.lineDashOffset = -R.now * 16; g.stroke(); g.setLineDash([]);
        g.strokeStyle = '#ffffff'; g.lineWidth = 2.2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(T.x - 11, T.y); g.lineTo(T.x - 3, T.y); g.moveTo(T.x + 3, T.y); g.lineTo(T.x + 11, T.y); g.moveTo(T.x, T.y - 9); g.lineTo(T.x, T.y - 3); g.moveTo(T.x, T.y + 3); g.lineTo(T.x, T.y + 9); g.stroke();
        g.beginPath(); g.arc(T.x, T.y, 2, 0, TAU); g.fillStyle = '#ff6b2d'; g.fill();
        if (strong) { g.fillStyle = '#ffffff'; g.font = '800 11px system-ui, sans-serif'; g.textAlign = 'center'; g.strokeStyle = A.INK; g.lineWidth = 3; g.strokeText('Ziel', T.x, T.y - rad * 0.66 - 6); g.fillText('Ziel', T.x, T.y - rad * 0.66 - 6); }
      }
      if (cursor) {
        const ok = Math.hypot(cursor.x - t.x, cursor.y - (t.y - 30)) >= (t.stats.minRange || 0) && cursor.x >= 0 && cursor.y >= 0 && cursor.x <= W && cursor.y <= H;
        g.globalAlpha = 0.9; g.strokeStyle = ok ? '#ffe14d' : '#ff4d5e'; g.lineWidth = 2.5; g.setLineDash([6, 5]);
        g.beginPath(); g.ellipse(cursor.x, cursor.y, rad, rad * 0.66, 0, 0, TAU); g.stroke(); g.setLineDash([]);
        g.beginPath(); g.moveTo(cursor.x - 8, cursor.y); g.lineTo(cursor.x + 8, cursor.y); g.moveTo(cursor.x, cursor.y - 8); g.lineTo(cursor.x, cursor.y + 8); g.stroke();
      }
      g.restore();
    }
    function drawRange(g, x, y, r, ok) {
      g.save();
      g.fillStyle = ok ? 'rgba(255,255,255,.14)' : 'rgba(255,77,94,.16)';
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      g.strokeStyle = ok ? 'rgba(255,255,255,.85)' : 'rgba(255,77,94,.9)';
      g.lineWidth = 2.2; g.setLineDash([8, 6]); g.lineDashOffset = -R.now * 18; g.stroke();
      g.setLineDash([]);
      g.restore();
    }
    function hasAura(s) { return s.auraRate || s.auraRange || s.auraPierce || s.auraDmg || s.auraCamo || s.auraIron || s.auraDark || s.auraWhite || s.auraDiscount || s.auraCash || s.brew; }

    R.resize = resize; R.setMap = setMap; R.frame = frame; R.consume = consume; R.toWorld = toWorld; R.toScreen = toScreen;
    R.view = view; R.setPad = setPad; R.hasAura = hasAura; R.fx = fx;
    /* Genau das Kartenbild (ohne Randzugabe) für Vorschaubilder */
    R.drawBase = (g, w, h) => { if (R.layers) { const k = R.layers.k; g.drawImage(R.layers.base, EX * k, EX * k, W * k, H * k, 0, 0, w, h); } };
    return R;
  }

  root.SkyRender = { create };
})(typeof window !== 'undefined' ? window : globalThis);
