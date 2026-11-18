/* ============================================================================
 * Skyward Defense – Prozedurale Vektorgrafik (Canvas 2D)
 * ----------------------------------------------------------------------------
 * Stilisierte Cartoon-Figuren im Plattform-Stil (Tinten-Kontur, Verlaufs-
 * schattierung, Glanzlichter). Die Wolkenwacht besteht aus Affen mit eigener
 * Kleidung, Ausrüstung und Waffe; Upgrades verändern das Aussehen sichtbar
 * (Ausrüstung je Pfad ab Stufe 3, goldene Meister-Variante auf Stufe 5).
 * Die Rußflotte: Schichtkapseln (Farbe = Stufe) und Zeppeline.
 * Statische Teile werden als Sprites gecacht, Waffenarme/Rotoren pro Bild.
 * Lokale Koordinaten: Ursprung = Bodenmitte, y nach unten.
 * ========================================================================== */
(function (root) {
  'use strict';
  const INK = '#1d1433';
  const TAU = Math.PI * 2;

  /* ---------------------------------------------------------- Farben */
  function hex(c) {
    if (c[0] !== '#') return [128, 128, 128];
    const n = c.length === 4 ? c.slice(1).split('').map(x => x + x).join('') : c.slice(1, 7);
    return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
  }
  function mix(a, b, t) {
    const A = hex(a), B = hex(b);
    const r = A.map((v, i) => Math.round(v + (B[i] - v) * t));
    return '#' + r.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  const lt = (c, t) => mix(c, '#ffffff', t);
  const dk = (c, t) => mix(c, '#140c24', t);
  const rgba = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };

  /* ---------------------------------------------------------- Pinsel */
  function ink(g, w) { g.lineWidth = w || 2; g.strokeStyle = INK; g.lineJoin = 'round'; g.lineCap = 'round'; }
  function grad(g, x, y, r, base) {
    const gr = g.createRadialGradient(x - r * 0.4, y - r * 0.5, r * 0.1, x, y, r * 1.25);
    gr.addColorStop(0, lt(base, 0.35)); gr.addColorStop(0.55, base); gr.addColorStop(1, dk(base, 0.3));
    return gr;
  }
  function ell(g, x, y, rx, ry, fill, w, rot) {
    g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (w !== 0) { ink(g, w); g.stroke(); }
  }
  function blob(g, x, y, rx, ry, base, w, rot) { ell(g, x, y, rx, ry, grad(g, x, y, Math.max(rx, ry), base), w, rot); }
  function rr(g, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function box(g, x, y, w, h, r, base, lw) {
    rr(g, x, y, w, h, r);
    const gr = g.createLinearGradient(x, y, x + w * 0.3, y + h);
    gr.addColorStop(0, lt(base, 0.25)); gr.addColorStop(1, dk(base, 0.25));
    g.fillStyle = gr; g.fill(); if (lw !== 0) { ink(g, lw); g.stroke(); }
  }
  function poly(g, pts, fill, w) {
    g.beginPath(); g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (w !== 0) { ink(g, w); g.stroke(); }
  }
  function line(g, x1, y1, x2, y2, col, w) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function inkLine(g, x1, y1, x2, y2, col, w) { line(g, x1, y1, x2, y2, INK, w + 2.4); line(g, x1, y1, x2, y2, col, w); }
  function shine(g, x, y, rx, ry, a) { g.save(); g.globalAlpha = a || 0.45; ell(g, x, y, rx, ry, '#ffffff', 0, -0.5); g.restore(); }
  function eye(g, x, y, r, look) {
    ell(g, x, y, r, r * 1.15, '#ffffff', 1.3);
    ell(g, x + (look || 0.35) * r * 0.42, y + r * 0.12, r * 0.62, r * 0.72, INK, 0);
    ell(g, x + (look || 0.35) * r * 0.42 - r * 0.24, y - r * 0.22, r * 0.22, r * 0.22, '#ffffff', 0);
  }
  function glow(g, x, y, r, color, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rgba(color, a == null ? 0.8 : a)); gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  function star(g, x, y, r, c) {
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
    g.closePath(); g.fillStyle = c; g.fill();
  }
  function sparkle(g, x, y, r, c) {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr2 = i % 2 ? r * 0.3 : r; g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
    g.closePath(); g.fillStyle = c; g.fill();
  }
  function rivets(g, pts, r, c) { for (let i = 0; i < pts.length; i += 2) ell(g, pts[i], pts[i + 1], r || 0.9, r || 0.9, c || '#f4e2b0', 0); }

  /* ---------------------------------------------------------- Sprite-Cache */
  /* Alle Sprites liegen in wenigen großen Atlasseiten (gemeinsame Texturen statt
     hunderter kleiner Canvas-Elemente) – deutlich weniger Grafikkarten-Arbeit. */
  let SCALE = 2;
  const cache = new Map();
  const PAGE = 1024, MAX_PAGES = 14;
  let pages = [], cur = null;
  function resetAtlas() { cache.clear(); pages = []; cur = null; }
  function setScale(s) {
    const n = Math.max(1, Math.min(4, Math.round(s * 4) / 4));
    if (n !== SCALE) { SCALE = n; if (cache.size > 600 || pages.length > MAX_PAGES / 2) resetAtlas(); }
  }
  function alloc(w, h) {
    if (w > PAGE || h > PAGE) return null;
    if (cur && cur.x + w > PAGE) { cur.y += cur.rowH + 2; cur.x = 0; cur.rowH = 0; }
    if (!cur || cur.y + h > PAGE) {
      if (pages.length >= MAX_PAGES) resetAtlas();
      const cv = document.createElement('canvas'); cv.width = PAGE; cv.height = PAGE;
      cur = { cv, g: cv.getContext('2d'), x: 0, y: 0, rowH: 0 };
      pages.push(cur);
    }
    const r = { cv: cur.cv, g: cur.g, sx: cur.x, sy: cur.y };
    cur.x += w + 2; cur.rowH = Math.max(cur.rowH, h);
    return r;
  }
  /* Zeichnet in eine Arbeitsfläche, schneidet auf den sichtbaren Inhalt zu und legt
     das Ergebnis in den Atlas (weniger transparente Fläche = weniger Zeichenarbeit). */
  let scratch = null, sg = null;
  function sprite(key, w, h, ox, oy, draw) {
    key += '@' + SCALE;
    let c = cache.get(key);
    if (c) return c;
    if (typeof document === 'undefined') return null;
    const pw = Math.ceil(w * SCALE), ph = Math.ceil(h * SCALE);
    if (!scratch || scratch.width < pw || scratch.height < ph) {
      scratch = document.createElement('canvas'); scratch.width = Math.max(pw, scratch ? scratch.width : 0); scratch.height = Math.max(ph, scratch ? scratch.height : 0);
      sg = scratch.getContext('2d', { willReadFrequently: true });
    }
    sg.setTransform(1, 0, 0, 1, 0, 0); sg.clearRect(0, 0, pw, ph);
    sg.save(); sg.scale(SCALE, SCALE); sg.translate(ox, oy); draw(sg); sg.restore();
    let x0 = pw, y0 = ph, x1 = -1, y1 = -1;
    const d = sg.getImageData(0, 0, pw, ph).data;
    for (let y = 0; y < ph; y++) {
      let row = y * pw * 4 + 3;
      for (let x = 0; x < pw; x++, row += 4) if (d[row] > 3) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    }
    if (x1 < 0) { c = { empty: true }; cache.set(key, c); return c; }
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(pw - 1, x1 + 1); y1 = Math.min(ph - 1, y1 + 1);
    const tw = x1 - x0 + 1, th = y1 - y0 + 1;
    let slot = alloc(tw, th);
    if (!slot) { const cv = document.createElement('canvas'); cv.width = tw; cv.height = th; slot = { cv, g: cv.getContext('2d'), sx: 0, sy: 0 }; }
    slot.g.drawImage(scratch, x0, y0, tw, th, slot.sx, slot.sy, tw, th);
    c = { cv: slot.cv, sx: slot.sx, sy: slot.sy, sw: tw, sh: th, w: tw / SCALE, h: th / SCALE, ox: ox - x0 / SCALE, oy: oy - y0 / SCALE };
    cache.set(key, c);
    return c;
  }
  function blit(ctx, s, x, y, sc) {
    if (!s || s.empty) return;
    sc = sc || 1;
    ctx.drawImage(s.cv, s.sx, s.sy, s.sw, s.sh, x - s.ox * sc, y - s.oy * sc, s.w * sc, s.h * sc);
  }

  /* ---------------------------------------------------------- Sockel */
  const PATH_COL = { a: '#ff7a3d', b: '#2ee6c9', c: '#b36bff' };
  const GOLD = '#ffd23f';

  /* ========================================================== AFFEN ===== */
  /* Grundfigur (Blick nach rechts, ¾-Ansicht). c = Palette, o = Optionen */
  function monkeyBack(g, c, o) {
    // Schwanz mit Locke
    g.save();
    g.lineCap = 'round';
    const tailPath = () => { g.beginPath(); g.moveTo(-6, -9); g.bezierCurveTo(-22, -6, -26, -26, -16, -30); g.bezierCurveTo(-9, -33, -8, -24, -13, -24); };
    tailPath(); g.strokeStyle = INK; g.lineWidth = 6.2; g.stroke();
    tailPath(); g.strokeStyle = c.fur; g.lineWidth = 3.6; g.stroke();
    g.restore();
    if (o.back) o.back(g);
  }
  function monkeyBody(g, c, o) {
    // Füße
    ell(g, -6, -2.5, 5, 3.2, c.furDk, 1.6); ell(g, 6.5, -2.5, 5, 3.2, c.furDk, 1.6);
    ell(g, -5, -2.8, 2.6, 1.6, c.skin, 0); ell(g, 7.5, -2.8, 2.6, 1.6, c.skin, 0);
    // Rumpf
    blob(g, 0, -15, 10.5, 12, c.fur, 2);
    ell(g, 1, -13.5, 6.5, 7.5, c.skin, 0);
    if (o.outfit) { g.save(); g.beginPath(); g.ellipse(0, -15, 10.5, 12, 0, 0, TAU); g.clip(); o.outfit(g); g.restore(); ell(g, 0, -15, 10.5, 12, null, 2); }
    // linker Arm (hinten) – ruht am Körper
    if (!o.noLeftArm) { blob(g, -9.5, -15, 3.6, 6.5, c.fur, 1.6, 0.35); ell(g, -11, -9.5, 3, 2.6, c.skin, 1.3); }
  }
  function monkeyHead(g, c, o) {
    const hy = -35;
    // Ohren
    ell(g, -12.5, hy - 1, 5.4, 5.6, c.fur, 1.8); ell(g, -12.3, hy - 1, 3, 3.3, c.skin, 0);
    ell(g, 13.5, hy - 1.5, 5.2, 5.4, c.fur, 1.8); ell(g, 13.3, hy - 1.5, 2.9, 3.1, c.skin, 0);
    // Kopf
    blob(g, 0.5, hy, 12.8, 12, c.fur, 2);
    // Gesichtsmaske (herzförmig)
    g.beginPath();
    g.ellipse(-2.8, hy - 1.5, 5.4, 5.6, 0, 0, TAU);
    g.ellipse(6.2, hy - 1.5, 5.4, 5.6, 0, 0, TAU);
    g.fillStyle = c.skin; g.fill();
    g.beginPath(); g.ellipse(2.2, hy + 4.6, 8.4, 5.6, 0, 0, TAU); g.fill();
    // Augen
    if (o.eyes) o.eyes(g, hy);
    else { eye(g, -2.4, hy - 2, 2.7, 0.5); eye(g, 6.4, hy - 2, 2.6, 0.5); }
    // Nase & Mund
    ell(g, 1.6, hy + 2.8, 0.9, 0.7, dk(c.skin, 0.55), 0); ell(g, 4.2, hy + 2.8, 0.9, 0.7, dk(c.skin, 0.55), 0);
    g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath();
    if (o.mouth === 'grin') { g.moveTo(-1, hy + 5.4); g.quadraticCurveTo(3, hy + 9.5, 7.5, hy + 5.2); g.fillStyle = '#7a2a3a'; g.fill(); }
    else if (o.mouth === 'focus') { g.moveTo(0.5, hy + 6.4); g.lineTo(5.5, hy + 6); }
    else { g.moveTo(0, hy + 5.5); g.quadraticCurveTo(3, hy + 8, 6.5, hy + 5.3); }
    g.stroke();
    // Stirnfell
    g.save(); g.globalAlpha = 0.35; ell(g, 2, hy - 9, 5, 2, lt(c.fur, 0.3), 0); g.restore();
    shine(g, -5, hy - 7, 3.2, 1.8, 0.35);
    if (o.hat) o.hat(g, hy);
  }
  function arm(g, c, len) {
    // Arm entlang +x mit Hand am Ende
    g.save();
    inkLine(g, 0, 0, len, 0, c.fur, 4.6);
    ell(g, len + 1, 0, 3.2, 3, c.skin, 1.3);
    g.restore();
  }

  /* ---------- Paletten ---------- */
  const PAL = {
    speer:     { fur: '#a8693a', furDk: '#6e3f1f', skin: '#f5d1a0', o1: '#4f9a3a', o2: '#e8c35a', band: '#e8473a' },
    bogen:     { fur: '#c98c52', furDk: '#86552a', skin: '#fbe0bd', o1: '#3f7d4f', o2: '#8a5a3a', band: '#2f5a3a' },
    ninja:     { fur: '#6d4a37', furDk: '#3f281c', skin: '#e9c49a', o1: '#283052', o2: '#e8473a', band: '#1f2440' },
    sniper:    { fur: '#8a6a48', furDk: '#5a4228', skin: '#f0cfa2', o1: '#6b7f3a', o2: '#4a5a2a', band: '#3f4a26' },
    kanone:    { fur: '#7a5232', furDk: '#4a2f1a', skin: '#f0c99a', o1: '#b8402f', o2: '#ffd23f', band: '#2a3b70' },
    minigun:   { fur: '#9a6a40', furDk: '#5e3d22', skin: '#f3d3a8', o1: '#5a6278', o2: '#ffb02e', band: '#3a3f55' },
    magier:    { fur: '#9a8068', furDk: '#5e4a3a', skin: '#f6dcc0', o1: '#6b4fd1', o2: '#ffd76a', band: '#4a3596' },
    alchemist: { fur: '#b07850', furDk: '#6e4628', skin: '#f8dcc0', o1: '#8a5a3a', o2: '#9be15d', band: '#f4efe6' },
    frost:     { fur: '#eef2fa', furDk: '#b9c4d8', skin: '#ff9f8f', o1: '#3f8fe0', o2: '#e6fbff', band: '#3f8fe0' },
    ingenieur: { fur: '#b3743f', furDk: '#764622', skin: '#f6d6ac', o1: '#ff8f3d', o2: '#3a3f55', band: '#ffd23f' },
    handel:    { fur: '#c99a5a', furDk: '#8a6430', skin: '#fde2bd', o1: '#2f8a5a', o2: '#ffd23f', band: '#7a2a3a' }
  };

  /* ---------- Kleidungsbausteine ---------- */
  const tunic = (col, belt) => g => { g.fillStyle = col; g.fillRect(-12, -24, 24, 22); g.fillStyle = dk(col, 0.25); g.fillRect(-12, -10, 24, 3); if (belt) { g.fillStyle = belt; g.fillRect(-2, -11, 4, 5); } };
  const vest = (col, trim) => g => { g.fillStyle = col; g.beginPath(); g.moveTo(-12, -26); g.lineTo(-1, -26); g.lineTo(1, -4); g.lineTo(-12, -4); g.fill(); g.beginPath(); g.moveTo(4, -26); g.lineTo(12, -26); g.lineTo(12, -4); g.lineTo(5, -4); g.fill(); if (trim) { g.fillStyle = trim; for (const y of [-20, -14, -8]) g.fillRect(4.5, y, 1.8, 1.8); } };
  const robe = (col, trim) => g => { g.fillStyle = col; g.fillRect(-12, -26, 24, 26); g.fillStyle = trim; g.fillRect(0, -26, 2.2, 26); g.fillRect(-12, -6, 24, 2); };
  const gi = (col, sash) => g => { g.fillStyle = col; g.fillRect(-12, -26, 24, 26); g.strokeStyle = lt(col, 0.25); g.lineWidth = 2; g.beginPath(); g.moveTo(-6, -26); g.lineTo(3, -14); g.stroke(); g.fillStyle = sash; g.fillRect(-12, -12, 24, 3.6); };
  const jacket = (col, trim) => g => { g.fillStyle = col; g.fillRect(-12, -26, 24, 26); g.fillStyle = trim; for (const y of [-21, -16, -11]) { g.fillRect(-1.5, y, 2.4, 2.4); g.fillRect(4, y, 2.4, 2.4); } g.fillRect(-12, -6, 24, 2); };
  const overall = (col, under) => g => { g.fillStyle = under; g.fillRect(-12, -26, 24, 26); g.fillStyle = col; g.fillRect(-7, -20, 14, 20); g.fillRect(-12, -10, 24, 10); g.fillStyle = dk(col, 0.3); g.fillRect(-6, -20, 2, 10); g.fillRect(4, -20, 2, 10); };
  const apron = (col, under) => g => { g.fillStyle = under; g.fillRect(-12, -26, 24, 26); g.fillStyle = col; g.fillRect(-7, -22, 15, 22); g.fillStyle = dk(col, 0.25); g.fillRect(-2, -14, 6, 4); };

  /* ---------- Hüte ---------- */
  function headband(col, tails) { return (g, hy) => { g.fillStyle = col; rr(g, -12, hy - 8.5, 25.5, 4.4, 2); g.fill(); ink(g, 1.5); g.stroke(); if (tails) { poly(g, [-11, hy - 7, -19, hy - 3, -17, hy - 9], col, 1.4); poly(g, [-11, hy - 6, -18, hy + 1, -14, hy - 4], col, 1.4); } }; }
  function hood(col) { return (g, hy) => { g.beginPath(); g.ellipse(0.5, hy - 2, 14.5, 14, 0, Math.PI * 1.02, TAU * 0.99); g.lineTo(13, hy + 2); g.quadraticCurveTo(14, hy - 6, 9, hy - 9); g.quadraticCurveTo(1, hy - 12, -7, hy - 9); g.quadraticCurveTo(-13, hy - 5, -13, hy + 3); g.closePath(); g.fillStyle = col; g.fill(); ink(g, 1.8); g.stroke(); poly(g, [-12, hy - 6, -20, hy + 4, -12, hy + 2], dk(col, 0.15), 1.5); }; }
  function helmet(col, rim) { return (g, hy) => { g.beginPath(); g.ellipse(0.5, hy - 5, 13.5, 10, 0, Math.PI, TAU); g.closePath(); g.fillStyle = grad(g, 0, hy - 9, 12, col); g.fill(); ink(g, 1.8); g.stroke(); g.fillStyle = rim || dk(col, 0.25); rr(g, -14, hy - 6.5, 29, 3.4, 1.7); g.fill(); ink(g, 1.4); g.stroke(); }; }
  function wizard(col, starCol) { return (g, hy) => { poly(g, [-13, hy - 7, 15, hy - 7, 6, hy - 22, 9, hy - 33, -2, hy - 21], col, 1.8); g.fillStyle = dk(col, 0.25); rr(g, -15, hy - 9, 32, 4, 2); g.fill(); ink(g, 1.4); g.stroke(); star(g, 2, hy - 15, 2.6, starCol); star(g, 8.5, hy - 28, 1.6, starCol); }; }
  function cap(col, brim) { return (g, hy) => { g.beginPath(); g.ellipse(0.5, hy - 6, 13, 8, 0, Math.PI, TAU); g.closePath(); g.fillStyle = grad(g, 0, hy - 9, 12, col); g.fill(); ink(g, 1.8); g.stroke(); g.fillStyle = brim || dk(col, 0.2); g.beginPath(); g.ellipse(9, hy - 6, 9, 2.6, -0.1, 0, TAU); g.fill(); ink(g, 1.4); g.stroke(); }; }
  function knit(col, pom) { return (g, hy) => { g.beginPath(); g.ellipse(0.5, hy - 5, 13.5, 11, 0, Math.PI, TAU); g.closePath(); g.fillStyle = grad(g, 0, hy - 9, 12, col); g.fill(); ink(g, 1.8); g.stroke(); g.fillStyle = lt(col, 0.3); rr(g, -13.5, hy - 7, 28, 4, 2); g.fill(); ink(g, 1.3); g.stroke(); ell(g, 0.5, hy - 16.5, 3.6, 3.4, pom, 1.4); }; }
  function shako(col, plume) { return (g, hy) => { box(g, -9, hy - 26, 19, 19, 2, col, 1.8); g.fillStyle = GOLD; g.fillRect(-9, hy - 12, 19, 2.6); box(g, -11, hy - 9, 23, 3.6, 1.5, '#1d1433', 1.4); star(g, 0.5, hy - 19, 3, GOLD); poly(g, [0, hy - 26, -3, hy - 36, 3, hy - 38, 4, hy - 27], plume, 1.4); }; }
  function tophat(col, ribbon) { return (g, hy) => { box(g, -8, hy - 26, 17, 17, 2, col, 1.8); g.fillStyle = ribbon; g.fillRect(-8, hy - 14, 17, 3); box(g, -13, hy - 10, 27, 3.6, 1.8, col, 1.5); }; }
  function hardhat(col) { return (g, hy) => { g.beginPath(); g.ellipse(0.5, hy - 6, 13, 9, 0, Math.PI, TAU); g.closePath(); g.fillStyle = grad(g, 0, hy - 10, 12, col); g.fill(); ink(g, 1.8); g.stroke(); box(g, -15, hy - 7.5, 31, 3.4, 1.6, col, 1.4); g.fillStyle = dk(col, 0.2); g.fillRect(-0.5, hy - 14, 2.4, 7); }; }
  function goggles(lens, strap) { return (g, hy) => { g.fillStyle = strap; g.fillRect(-12, hy - 9, 26, 2.6); ell(g, -1.5, hy - 8.5, 3.8, 3.2, '#c79c63', 1.3); ell(g, -1.5, hy - 8.5, 2.4, 2, lens, 0); ell(g, 7, hy - 8.5, 3.8, 3.2, '#c79c63', 1.3); ell(g, 7, hy - 8.5, 2.4, 2, lens, 0); }; }
  function crown(col) { return (g, hy) => { poly(g, [-7, hy - 10, -6, hy - 18, -2.5, hy - 13, 1, hy - 20, 4.5, hy - 13, 8, hy - 18, 9, hy - 10], col, 1.4); ell(g, 1, hy - 15, 1.3, 1.3, '#ff4d5e', 0); }; }
  const both = (...fs) => (g, hy) => { for (const f of fs) if (f) f(g, hy); };

  /* ---------- Rückenteile ---------- */
  const quiver = (col, n, tip) => g => { g.save(); g.translate(-9, -20); g.rotate(-0.5); box(g, -3.5, -9, 7, 16, 2, col, 1.5); for (let i = 0; i < n; i++) { const x = -2 + i * 2; inkLine(g, x, -9, x, -15, '#e8d6b0', 1.2); poly(g, [x - 1.6, -15, x, -19, x + 1.6, -15], tip || '#c0c6d6', 1); } g.restore(); };
  const spearsBack = (tip) => g => { g.save(); g.translate(-7, -18); for (let i = 0; i < 2; i++) { g.save(); g.rotate(-0.45 + i * 0.25); inkLine(g, 0, 8, 0, -22, '#9a643d', 1.6); poly(g, [-2, -22, 0, -29, 2, -22], tip, 1.2); g.restore(); } g.restore(); };
  const cape = (col) => g => { poly(g, [-8, -27, 8, -27, 13, -2, -15, -1], col, 1.8); };
  const pack = (col) => g => { box(g, -16, -27, 10, 15, 3, col, 1.6); };
  const antenna = () => g => { box(g, -16, -27, 10, 14, 3, '#5a6278', 1.6); inkLine(g, -12, -27, -14, -42, '#9aa3b5', 1.2); ell(g, -14, -43, 2.2, 2.2, '#ff4d5e', 1.2); };
  const banner = (col) => g => { inkLine(g, -10, -4, -10, -48, '#8a5a3a', 1.6); poly(g, [-10, -48, 4, -45, -10, -38], col, 1.5); star(g, -6, -44, 1.6, GOLD); };

  /* ========================================================== TURMDEFINITIONEN */
  /* Jede Einheit: look(vis) → {outfit, hat, back, eyes, mouth}, weapon(g, vis, c, recoil, t),
     pivot = Schulter, extra(g, vis, c, t) = bewegte Zusatzteile */
  const TD = {};

  TD.speer = {
    look(v, c) {
      const gold = v.a >= 5 || v.b >= 5 || v.c >= 5;
      return {
        outfit: tunic(v.b >= 3 ? '#2f7d6a' : c.o1, gold ? GOLD : c.o2),
        hat: both(headband(v.b >= 5 ? GOLD : c.band, v.b >= 3), v.c >= 2 ? (g, hy) => { poly(g, [12, hy - 8, 20, hy - 22, 16, hy - 8], v.c >= 5 ? GOLD : '#ffffff', 1.3); } : null, v.c >= 5 ? crown(GOLD) : null),
        back: v.b >= 3 ? spearsBack(v.a >= 3 ? '#4a536b' : '#d9dfe9') : (v.c >= 4 ? cape('#c43c3c') : null),
        mouth: 'grin'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil) {
      const pull = -6 * recoil;
      g.translate(pull, 0);
      arm(g, c, 7);
      const tip = v.a >= 5 ? GOLD : v.a >= 4 ? '#7fe3ff' : v.a >= 3 ? '#4a536b' : '#d9dfe9';
      inkLine(g, -14, 0, 24, 0, v.a >= 5 ? '#f4e2b0' : '#9a643d', 2);
      poly(g, [24, -3.6, 33, 0, 24, 3.6], tip, 1.3);
      if (v.a >= 2) poly(g, [24, -3.6, 20, -5.5, 22, 0, 20, 5.5, 24, 3.6], lt(tip, 0.2), 1.1);
      if (v.a >= 4) glow(g, 28, 0, 7, v.a >= 5 ? GOLD : '#7fe3ff', 0.7);
      if (v.c >= 4) { g.strokeStyle = '#c0c6d6'; g.lineWidth = 1.2; for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(-4 + i * 4, 0, 1.6, 2.6, 0, 0, TAU); g.stroke(); } }
    }
  };
  TD.bogen = {
    look(v, c) {
      return {
        outfit: tunic(v.b >= 5 ? '#2a4fa0' : c.o1, c.o2),
        hat: both(hood(v.a >= 5 ? '#c4362a' : v.b >= 3 ? '#2b6a5a' : c.band), v.c >= 5 ? crown(GOLD) : null),
        back: both(quiver('#8a5a3a', v.b >= 2 ? 4 : 3, v.a >= 2 ? '#ff8f3d' : '#c0c6d6'), v.b >= 5 ? cape('#2a4fa0') : null),
        eyes: v.c >= 2 ? (g, hy) => { eye(g, -2.4, hy - 2, 2.7, 0.5); ell(g, 6.4, hy - 2, 3.4, 3.4, v.c >= 5 ? GOLD : '#c79c63', 1.4); ell(g, 6.4, hy - 2, 2.4, 2.4, '#bff3ff', 0); ell(g, 6.9, hy - 1.6, 1, 1, INK, 0); } : null,
        mouth: 'focus'
      };
    },
    pivot: [7, -21],
    weapon(g, v, c, recoil) {
      arm(g, c, 7);
      const bowCol = v.a >= 5 ? '#e8473a' : v.b >= 5 ? '#c0c6d6' : '#8a5a3a';
      g.save(); g.translate(10, 0);
      g.beginPath(); g.moveTo(0, -15); g.quadraticCurveTo(10, 0, 0, 15);
      g.strokeStyle = INK; g.lineWidth = 5; g.stroke(); g.strokeStyle = bowCol; g.lineWidth = 3; g.stroke();
      const pull = 5 * (1 - recoil);
      g.strokeStyle = '#f4efe6'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -15); g.lineTo(-pull, 0); g.lineTo(0, 15); g.stroke();
      if (v.b >= 2) { g.beginPath(); g.moveTo(1, -13); g.lineTo(-pull + 1, 0); g.lineTo(1, 13); g.stroke(); }
      if (recoil < 0.6) { inkLine(g, -pull, 0, 14, 0, '#e8d6b0', 1.2); poly(g, [14, -2, 18, 0, 14, 2], v.a >= 2 ? '#ff8f3d' : '#c0c6d6', 1); if (v.a >= 2) glow(g, 16, 0, 6, '#ff8f3d', 0.7); }
      if (v.a >= 5) glow(g, 4, 0, 14, '#ff8f3d', 0.35);
      g.restore();
    }
  };
  TD.ninja = {
    look(v, c) {
      return {
        outfit: gi(v.a >= 5 ? '#1d1433' : c.o1, v.a >= 5 ? GOLD : c.o2),
        hat: (g, hy) => {
          // Maske: Kopf bedeckt bis auf Augenschlitz
          g.save(); g.beginPath(); g.ellipse(0.5, hy, 13.2, 12.4, 0, 0, TAU); g.clip();
          g.fillStyle = v.c >= 5 ? '#2a1f4a' : c.band; g.fillRect(-15, hy - 15, 30, 9); g.fillRect(-15, hy + 2, 30, 14);
          g.restore();
          ell(g, 0.5, hy, 13, 12.2, null, 2);
          poly(g, [-12, hy - 9, -21, hy - 6, -19, hy - 12], c.o2, 1.4); poly(g, [-12, hy - 8, -20, hy - 1, -16, hy - 7], c.o2, 1.4);
          if (v.c >= 3) { g.save(); g.globalAlpha = 0.9; g.beginPath(); g.arc(1, hy - 11, 3, 0.6, 5.2); g.strokeStyle = '#fff3a0'; g.lineWidth = 1.6; g.stroke(); g.restore(); }
        },
        back: v.b >= 3 ? g => { for (const x of [-9, -4]) { ell(g, x, -7, 3.2, 3.2, '#3a3346', 1.3); line(g, x + 1, -10, x + 2, -12, '#ffb02e', 1.2); } } : null,
        eyes: (g, hy) => { eye(g, -2.4, hy - 2, 2.5, 0.6); eye(g, 6.4, hy - 2, 2.4, 0.6); g.strokeStyle = INK; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-5, hy - 5.5); g.lineTo(0, hy - 4.6); g.moveTo(4, hy - 4.6); g.lineTo(9, hy - 5.5); g.stroke(); },
        mouth: 'focus'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil, t) {
      const swing = recoil * 0.9;
      g.rotate(-swing);
      arm(g, c, 8);
      g.save(); g.translate(12, 0); g.rotate(t * 8);
      const col = v.a >= 5 ? GOLD : '#c0c6d6';
      poly(g, [0, -6, 1.6, -1.6, 6, 0, 1.6, 1.6, 0, 6, -1.6, 1.6, -6, 0, -1.6, -1.6], col, 1.2);
      ell(g, 0, 0, 1.2, 1.2, INK, 0);
      g.restore();
    },
    extra(g, v, c, t) {
      if (v.c >= 4) { g.save(); g.globalAlpha = 0.28; g.translate(-14, 2); g.scale(0.85, 0.85); g.fillStyle = '#4a3596'; g.beginPath(); g.ellipse(0, -16, 10, 12, 0, 0, TAU); g.ellipse(0, -36, 12, 11, 0, 0, TAU); g.fill(); g.restore(); }
      if (v.a >= 5) glow(g, 0, -24, 26 + Math.sin(t * 3) * 3, '#b36bff', 0.25);
    }
  };
  TD.sniper = {
    look(v, c) {
      return {
        outfit: g => { vest(c.o1, '#c79c63')(g); g.fillStyle = c.o2; for (const [x, y] of [[-8, -20], [6, -12], [-3, -8], [8, -22]]) { g.beginPath(); g.ellipse(x, y, 3, 2, 0.5, 0, TAU); g.fill(); } if (v.c >= 3) { g.fillStyle = '#c79c63'; g.save(); g.rotate(0.6); g.fillRect(-14, -14, 30, 3); g.restore(); } },
        hat: both(v.a >= 5 ? helmet(GOLD) : cap(c.band, dk(c.band, 0.2)), v.b >= 1 ? goggles('#7dff9a', '#2b2f3a') : null),
        back: v.c >= 4 ? g => { box(g, -17, -16, 10, 9, 2, '#6b7f3a', 1.5); g.fillStyle = GOLD; g.fillRect(-14, -13, 4, 3); } : null,
        mouth: 'focus'
      };
    },
    pivot: [6, -19],
    weapon(g, v, c, recoil) {
      g.translate(-4 * recoil, 0);
      arm(g, c, 5);
      const big = v.a >= 3;
      const col = v.a >= 5 ? GOLD : '#4a536b';
      box(g, -6, -3, 14, 6, 2, '#8a5a3a', 1.4);
      box(g, 4, -2.2, big ? 34 : 28, big ? 4.4 : 3.6, 1.5, col, 1.3);
      box(g, 8, -6.5, 10, 3.4, 1.5, '#2b2f3a', 1.2);
      if (v.b >= 1) ell(g, 18, -4.8, 1.5, 1.5, '#7dff9a', 0);
      if (big) box(g, 34, -3.2, 5, 6.4, 1, dk(col, 0.2), 1.2);
    }
  };
  TD.kanone = {
    look(v, c) {
      return {
        outfit: jacket(v.a >= 5 ? '#7a1f2a' : c.o1, c.o2),
        hat: both(v.a >= 5 ? helmet(GOLD, '#b98a1f') : helmet('#c79c63', '#8d6427'), v.c >= 2 ? goggles('#ff8f3d', '#3a3346') : null),
        back: null, mouth: 'grin', noLeftArm: false
      };
    },
    pivot: [12, -14],
    weapon(g, v, c, recoil) {
      // Die Kanone dreht sich, Bruno steht dahinter
      g.translate(-5 * recoil, 0);
      const col = v.a >= 5 ? GOLD : v.c >= 2 ? '#5a3a3a' : '#3a3f55';
      if (v.a >= 3) {
        box(g, -10, -6, 34, 12, 4, v.a >= 5 ? GOLD : '#5a6278', 1.8);
        for (let i = 0; i < 2; i++) ell(g, 24, -3 + i * 6, 2.6, 2.6, '#2b2f3a', 1.2);
        g.fillStyle = '#ff4d5e'; g.fillRect(4, -6, 3, 12);
      } else if (v.b >= 3) {
        box(g, -8, -7, 26, 14, 5, col, 1.8);
        for (const y of [-4, 0, 4]) ell(g, 19, y, 2.2, 2.2, '#140c24', 1);
      } else {
        box(g, -8, -6, 28, 12, 5, col, 1.8);
        ell(g, 20, 0, 4.2, 5.6, dk(col, 0.25), 1.6); ell(g, 20.5, 0, 2.4, 3.6, '#140c24', 0);
        g.fillStyle = GOLD; g.fillRect(4, -6, 2.4, 12);
      }
      if (v.c >= 4) glow(g, 22, 0, 8, '#ff6b2d', 0.6);
    },
    extra(g, v) {
      // Lafette mit Rädern (statisch hinter dem Rohr gezeichnet im Body)
    }
  };
  TD.minigun = {
    look(v, c) {
      return {
        outfit: overall('#3a3f55', '#ffb02e'),
        hat: both(cap('#3a3f55', '#2b2f3a'), goggles(v.c >= 3 ? '#ff8f3d' : '#7fe3ff', '#2b2f3a')),
        back: null, mouth: 'grin'
      };
    },
    pivot: [0, -26],
    weapon(g, v, c, recoil, t) {
      const laser = v.a >= 3, sun = v.a >= 5;
      const body = sun ? GOLD : '#5a6278';
      box(g, -12, -9, 22, 18, 5, body, 2);
      rivets(g, [-8, -6, -8, 6, 4, -6, 4, 6]);
      if (laser) {
        box(g, 8, -5, 22, 10, 3, sun ? '#ffe9a0' : '#9aa3b5', 1.6);
        ell(g, 30, 0, 3.6, 5, sun ? '#fff3a0' : '#7fe3ff', 1.4);
        glow(g, 31, 0, 8 + recoil * 6, sun ? '#ffd23f' : '#7fe3ff', 0.7);
      } else {
        const spin = t * 30 * (0.3 + recoil);
        for (let i = 0; i < 3; i++) { const yy = Math.sin(spin + i * 2.1) * 3.4; box(g, 8, yy - 1.6, 22, 3.2, 1.2, v.c >= 3 ? '#c4362a' : '#2b2f3a', 1.1); }
        box(g, 26, -5, 4, 10, 1.5, '#9aa3b5', 1.3);
      }
      if (v.b >= 3) { box(g, -10, -16, 14, 7, 2, '#c4362a', 1.4); for (const x of [-7, -3, 1]) ell(g, x, -12.5, 1.4, 1.4, '#ffd23f', 0); }
    },
    extra(g, v, c, t) {
      // Zielautomatik: kleine Radarschüssel auf dem Rücken
      if (v.c >= 2) {
        inkLine(g, -14, -26, -14, -36, '#5a6278', 1.8);
        g.save(); g.translate(-14, -38); g.rotate(Math.sin(t / 0.233 * TAU / 2) * 0.5);
        g.beginPath(); g.ellipse(0, 0, 8, 3.4, 0, 0, TAU); g.fillStyle = '#c0c6d6'; g.fill(); ink(g, 1.3); g.stroke();
        inkLine(g, 0, 0, 5, -5, '#5a6278', 1.2); ell(g, 5.4, -5.4, 1.5, 1.5, '#ff4d5e', 0.8);
        g.restore();
      }
      // Dampfwolken
      if (v.c >= 3) { g.save(); g.globalAlpha = 0.5; const o = (t * 20) % 12; ell(g, -18, -46 - o, 4 + o * 0.3, 3 + o * 0.25, '#e6e6f0', 0); g.restore(); }
    }
  };
  TD.magier = {
    look(v, c) {
      const fire = v.b >= 2, light = v.c >= 3, gold = v.a >= 5;
      const robeCol = gold ? '#4a3596' : fire ? '#a8322a' : light ? '#2a5aa8' : c.o1;
      return {
        outfit: robe(robeCol, gold ? GOLD : c.o2),
        hat: wizard(robeCol, gold ? '#fff3a0' : c.o2),
        back: v.c >= 5 ? g => { g.save(); g.globalAlpha = 0.5; ell(g, -16, -34, 4, 6, '#bff3ff', 0); ell(g, 16, -50, 3.4, 5, '#bff3ff', 0); g.restore(); } : null,
        eyes: null,
        mouth: 'smile'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil, t) {
      g.rotate(-0.15 - recoil * 0.4);
      arm(g, c, 7);
      inkLine(g, 11, 14, 11, -16, v.a >= 5 ? GOLD : '#8a5a3a', 1.8);
      const orb = v.b >= 2 ? '#ff8f3d' : v.c >= 3 ? '#7fe3ff' : v.a >= 5 ? '#fff3a0' : '#d9a8ff';
      glow(g, 11, -20, 9 + recoil * 6 + (v.a >= 3 ? 3 : 0), orb, 0.75);
      ell(g, 11, -20, 4.2, 4.2, orb, 1.4);
      shine(g, 9.8, -21.5, 1.4, 1, 0.8);
      if (v.c >= 3) { g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.beginPath(); g.moveTo(8, -22); g.lineTo(11, -19); g.lineTo(10, -21); g.lineTo(14, -17); g.stroke(); }
    },
    extra(g, v, c, t) {
      if (v.a >= 3) for (let i = 0; i < (v.a >= 5 ? 4 : 2); i++) { const a = t * 1.6 + i * TAU / (v.a >= 5 ? 4 : 2); star(g, Math.cos(a) * 18, -30 + Math.sin(a) * 6, 2.4, v.a >= 5 ? GOLD : '#d9a8ff'); }
    }
  };
  TD.alchemist = {
    look(v, c) {
      return {
        outfit: apron(v.c >= 5 ? '#b98a1f' : c.o1, c.band),
        hat: both(goggles(v.a >= 3 ? '#9be15d' : '#bff3ff', '#5a3d2a'), (g, hy) => { ell(g, -7, hy - 10, 5, 4.4, c.furDk, 1.5); }),
        back: v.b >= 3 ? g => { for (const [x, col] of [[-15, '#ff5fa2'], [-10, '#7fe3ff']]) { box(g, x - 2.5, -16, 5, 8, 2, col, 1.2); box(g, x - 1.2, -19, 2.4, 3, 0.8, '#c0c6d6', 1); } } : (v.c >= 3 ? g => { ell(g, -14, -6, 5, 4, '#c79c63', 1.4); ell(g, -14, -9, 2.5, 1.6, GOLD, 1); } : null),
        mouth: 'grin'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil, t) {
      g.rotate(-0.4 - recoil * 0.8);
      arm(g, c, 7);
      const liquid = v.a >= 3 ? '#9be15d' : v.b >= 2 ? '#ff5fa2' : v.c >= 5 ? GOLD : '#7fdc6a';
      const big = v.a >= 3 ? 1.3 : 1;
      g.save(); g.translate(13, -2); g.scale(big, big);
      ell(g, 0, 0, 5, 5.4, rgba('#e6fbff', 0.9), 1.4);
      g.save(); g.beginPath(); g.ellipse(0, 0, 4.6, 5, 0, 0, TAU); g.clip(); g.fillStyle = liquid; g.fillRect(-6, -1, 12, 8); g.restore();
      box(g, -1.6, -9, 3.2, 4.6, 1, '#c0c6d6', 1.1);
      ell(g, -1.4, -1.5, 1.2, 1, '#ffffff', 0);
      g.restore();
      const b = (t * 2) % 1;
      g.save(); g.globalAlpha = 1 - b; ell(g, 13, -12 - b * 8, 1.4 + b, 1.4 + b, liquid, 0); g.restore();
    },
    extra(g, v, c, t) {
      if (v.b >= 1) { box(g, 13, -9, 12, 8, 3, '#3a3346', 1.5); g.save(); g.globalAlpha = 0.6; ell(g, 19, -11 - ((t * 10) % 6), 3, 2, '#ff5fa2', 0); g.restore(); }
    }
  };
  TD.frost = {
    look(v, c) {
      return {
        outfit: g => { g.fillStyle = c.fur; g.fillRect(-12, -26, 24, 26); g.fillStyle = v.a >= 5 ? '#bff3ff' : c.o1; rr(g, -11, -26, 22, 6, 3); g.fill(); g.fillRect(4, -22, 5, 12); },
        hat: both(knit(v.b >= 5 ? '#2a4fa0' : c.o1, '#ffffff'), v.a >= 3 ? (g, hy) => { for (let i = -1; i <= 1; i++) poly(g, [i * 6 - 2, hy - 14, i * 6, hy - 22 - (i ? 0 : 4), i * 6 + 2, hy - 14], '#bff3ff', 1.2); } : null),
        back: null, mouth: 'smile'
      };
    },
    pivot: [6, -20],
    weapon(g, v, c, recoil, t) {
      g.rotate(-0.2 - recoil * 0.5);
      arm(g, c, 7);
      if (v.c >= 3) inkLine(g, 11, 12, 11, -10, '#bff3ff', 1.6);
      g.save(); g.translate(12, -12); g.rotate(t * 1.4);
      glow(g, 0, 0, 10 + recoil * 8, '#bff3ff', 0.7);
      poly(g, [0, -7, 2, -2, 7, 0, 2, 2, 0, 7, -2, 2, -7, 0, -2, -2], '#e6fbff', 1.3);
      g.restore();
    },
    extra(g, v, c, t) {
      const n = v.b >= 3 ? 6 : 3;
      for (let i = 0; i < n; i++) { const a = t * 0.9 + i * TAU / n; sparkle(g, Math.cos(a) * 22, -14 + Math.sin(a) * 8, 2.2, '#ffffff'); }
      if (v.a >= 5 || v.b >= 5) glow(g, 0, -20, 30, '#bff3ff', 0.25);
    }
  };
  TD.ingenieur = {
    look(v, c) {
      return {
        outfit: overall(v.c >= 5 ? '#b98a1f' : c.o1, '#f4efe6'),
        hat: both(hardhat(v.c >= 5 ? GOLD : c.band), goggles('#7fe3ff', '#3a3346')),
        back: v.c >= 1 ? antenna() : (v.a >= 1 ? g => { g.save(); g.translate(-12, -18); g.rotate(-0.6); box(g, -1.6, -10, 3.2, 14, 1, '#9aa3b5', 1.2); ell(g, 0, -11, 3.4, 3, '#9aa3b5', 1.2); g.restore(); } : null),
        mouth: 'grin'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil) {
      g.translate(-3 * recoil, 0);
      arm(g, c, 6);
      box(g, 4, -4, 16, 8, 2.5, v.b >= 2 ? '#3a3f55' : '#ff8f3d', 1.5);
      box(g, 18, -2, 6, 4, 1, '#9aa3b5', 1.2);
      box(g, 7, 3, 4, 6, 1, '#3a3f55', 1.2);
    },
    extra(g, v) {
      if (v.b >= 3) { box(g, 12, -8, 12, 8, 2, '#8a5a3a', 1.4); for (const x of [15, 18, 21]) poly(g, [x - 1.5, -8, x, -12, x + 1.5, -8], '#c0c6d6', 0.8); }
    }
  };
  /* Affenzelt: ein echtes Zelt (kein Affe mit Instrument). Ausbauten je Pfad: A = Lagerfeuer & Kochtopf, B = Laterne,
     Schmiedefeuer & Fahnen, C = Kisten, Fässer & Schatztruhe. Animiert (Fahne, Feuer) über TD.zelt.extra. */
  /* ========================================================== NEUE FIGUREN, HELDEN, GEBÄUDE ===== */
  PAL.bumerang = { fur: '#b9794a', furDk: '#7a4a28', skin: '#f8d9ad', o1: '#d9a441', o2: '#7a4a28', band: '#2f8a7a' };
  PAL.moerser  = { fur: '#8a5a3a', furDk: '#523216', skin: '#f1cfa0', o1: '#4d6b3a', o2: '#c9a24a', band: '#2c3a24' };
  PAL.druide   = { fur: '#7e9a4e', furDk: '#4a5e2a', skin: '#f3dcb0', o1: '#3f8a5a', o2: '#d9f2a0', band: '#2e6b3e' };
  PAL.kleber   = { fur: '#a35f45', furDk: '#6b3a2a', skin: '#f6d3b3', o1: '#e8a31c', o2: '#7e57c2', band: '#e8a31c' };
  PAL.hero_pyra = { fur: '#d98a4a', furDk: '#9a5428', skin: '#ffe0b8', o1: '#e8473a', o2: '#ffd23f', band: '#ff8f3d' };
  PAL.hero_tonk = { fur: '#9a7a5a', furDk: '#5e4630', skin: '#f3d9b0', o1: '#b8862f', o2: '#3f8fe0', band: '#7a5a1f' };

  /* Stufe eines Helden aus dem Level (paths.a = Level − 1): 0 = Level 1–3, 1 = 4–6, 2 = 7–9, 3 = Level 10 */
  const heroStage = v => (v.a >= 9 ? 3 : v.a >= 6 ? 2 : v.a >= 3 ? 1 : 0);

  /* Zahnrad (Tonk, Bumerang-Säge, Geschosse) */
  function gearShape(g, x, y, r, teeth, rot, col, hole) {
    g.save(); g.translate(x, y); g.rotate(rot || 0);
    g.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = i / teeth * TAU, a1 = (i + 0.28) / teeth * TAU, a2 = (i + 0.5) / teeth * TAU, a3 = (i + 0.78) / teeth * TAU;
      const ro = r, ri = r * 0.76;
      g.lineTo(Math.cos(a0) * ri, Math.sin(a0) * ri); g.lineTo(Math.cos(a1) * ro, Math.sin(a1) * ro);
      g.lineTo(Math.cos(a2) * ro, Math.sin(a2) * ro); g.lineTo(Math.cos(a3) * ri, Math.sin(a3) * ri);
    }
    g.closePath(); g.fillStyle = col; g.fill(); ink(g, 1.2); g.stroke();
    ell(g, 0, 0, r * 0.34, r * 0.34, hole || '#3a3346', 1);
    g.restore();
  }
  /* Bumerang in Wurfhaltung/Flug; kind bestimmt Aussehen (Holz, Stahl/Säge, Feuer, Gold) */
  function boomShape(g, kind, sz, spin) {
    g.save(); g.rotate(spin || 0); g.scale(sz, sz);
    if (kind === 'boomFire') glow(g, 0, 0, 13, '#ff8f3d', 0.75);
    if (kind === 'boomGold') glow(g, 0, 0, 12, GOLD, 0.6);
    if (kind === 'boomSaw') {
      gearShape(g, 0, 0, 7.5, 10, 0, '#c0c6d6', '#5a6278');
    } else {
      const col = kind === 'boomGold' ? GOLD : kind === 'boomFire' ? '#d9692a' : kind === 'boomSteel' ? '#9aa3b5' : '#c9915a';
      poly(g, [-7, -6, -3.4, -7.4, 7.2, 0, -3.4, 7.4, -7, 6, 2, 0], col, 1.3);
      line(g, -5.5, -4.8, 4.6, -0.4, lt(col, 0.4), 1);
    }
    g.restore();
  }
  /* Ausbau-Zeichen auf der Brust: je Pfad ein Edelstein (Größe = Stufe), ab Stufe 3 Schulterstück, Stufe 5 goldene Funken */
  function evolve(g, v) {
    const top = Math.max(v.a, v.b, v.c);
    if (!top) return;
    const gems = [['a', -5.5, -10.5], ['b', 0, -7.5], ['c', 5.5, -10.5]];
    for (const [p, x, y] of gems) {
      const lv = v[p];
      if (!lv) continue;
      const r = 1.7 + lv * 0.32;
      ell(g, x, y, r, r * 0.86, PATH_COL[p], 1.1);
      ell(g, x - r * 0.3, y - r * 0.32, r * 0.34, r * 0.3, '#ffffff', 0);
    }
    if (top >= 3) {
      const main = v.a >= v.b && v.a >= v.c ? 'a' : v.b >= v.c ? 'b' : 'c';
      g.save(); g.translate(8.5, -24.5);
      g.beginPath(); g.ellipse(0, 0, 5.4, 3.2, -0.4, Math.PI, TAU); g.closePath(); g.fillStyle = top >= 5 ? GOLD : PATH_COL[main]; g.fill(); ink(g, 1.2); g.stroke();
      g.restore();
    }
    if (top >= 5) { g.save(); g.globalAlpha = 0.85; sparkle(g, -12, -30, 2.6, '#fffbe0'); sparkle(g, 13, -4, 2.2, '#fffbe0'); g.restore(); }
  }

  /* ---------- Bumerangwerfer Kori ---------- */
  TD.bumerang = {
    look(v, c) {
      const kind = v.b >= 5 ? 'boomGold' : v.b >= 4 ? 'boomFire' : v.b >= 3 ? 'boomSaw' : v.b >= 2 ? 'boomSteel' : 'boom';
      return {
        outfit: tunic(v.a >= 3 ? '#2f7d6a' : c.o1, v.b >= 5 ? GOLD : c.o2),
        hat: both(headband(v.c >= 5 ? GOLD : c.band, v.a >= 2), (g, hy) => { poly(g, [10, hy - 8, 16, hy - 20 - Math.min(6, v.a * 2), 14, hy - 8], v.a >= 4 ? '#ff5fa2' : '#ffffff', 1.2); }, v.c >= 3 ? goggles('#7fe3ff', '#2b2f3a') : null),
        back: v.c >= 2 ? g => { g.save(); g.translate(-8, -22); const n = v.c >= 5 ? 3 : v.c >= 4 ? 2 : 1; for (let i = 0; i < n; i++) { g.save(); g.translate(-i * 3, i * 2); g.rotate(-0.7 + i * 0.35); boomShape(g, kind === 'boom' ? 'boom' : kind, 0.8, 0); g.restore(); } g.restore(); } : null,
        mouth: 'grin'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil) {
      const kind = v.b >= 5 ? 'boomGold' : v.b >= 4 ? 'boomFire' : v.b >= 3 ? 'boomSaw' : v.b >= 2 ? 'boomSteel' : 'boom';
      g.rotate(-0.5 * recoil);
      arm(g, c, 7);
      if (recoil < 0.45) { g.save(); g.translate(13, -3); boomShape(g, kind, 1.05, -0.4); g.restore(); }
    },
    extra() {}
  };

  /* ---------- Mörserschützin Pippa ---------- */
  TD.moerser = {
    look(v, c) {
      return {
        outfit: jacket(v.a >= 5 ? '#7a1f2a' : c.o1, c.o2),
        hat: both(v.a >= 5 ? helmet(GOLD, '#b98a1f') : helmet('#6b7f3a', '#4a5a2a'), v.c >= 2 ? goggles('#7fe3ff', '#2b2f3a') : null),
        back: null, mouth: 'focus'
      };
    },
    pivot: [10, -12],
    weapon(g, v, c, recoil) {
      // Rohr, schräg nach oben; Rückstoß schiebt es zurück
      g.translate(-5 * recoil, 0);
      const col = v.a >= 5 ? GOLD : v.a >= 3 ? '#5a6278' : '#3a3f55';
      const tubes = v.c >= 4 ? [-5, 5] : [0];
      for (const y of tubes) {
        box(g, -8, y - 5.4, 30, 10.8, 3, col, 1.8);
        ell(g, 22, y, 3.4, 5.8, dk(col, 0.25), 1.5); ell(g, 22.6, y, 1.9, 3.8, '#140c24', 0);
        g.fillStyle = v.a >= 3 ? '#ffd23f' : '#8d6427'; g.fillRect(6, y - 5.4, 2.6, 10.8); g.fillRect(14, y - 5.4, 2.2, 10.8);
      }
      if (v.b >= 3) glow(g, 23, 0, 8 + recoil * 8, '#ff8f3d', 0.7);
      if (v.c >= 2) { box(g, 2, -12, 11, 4.4, 1.5, '#9aa3b5', 1.2); ell(g, 13, -9.8, 1.8, 1.8, '#7fe3ff', 0.8); }
    },
    extra(g, v) {
      // Munitionskisten und Granaten neben dem Mörser
      box(g, 8, -8, 14, 10, 1.5, '#7a5a34', 1.4);
      for (const x of [11, 15, 19]) ell(g, x, -9.6, 1.9, 2.2, v.b >= 2 ? '#ff8f3d' : '#c0c6d6', 1);
      if (v.b >= 2) { box(g, 16, -16, 9, 8, 1.5, '#5a3a3a', 1.2); }
    }
  };

  /* ---------- Dornendruidin Flora ---------- */
  TD.druide = {
    look(v, c) {
      return {
        outfit: robe(v.c >= 3 ? '#2f7d6a' : c.o1, v.a >= 5 ? GOLD : c.o2),
        hat: both((g, hy) => {
          // Blätterkranz, wächst mit den Wurzel-Upgrades
          const n = 3 + v.b; for (let i = 0; i < n; i++) { const a = Math.PI * (1.05 + i / Math.max(1, n - 1) * 0.9); g.save(); g.translate(0.5 + Math.cos(a) * 12, hy - 4 + Math.sin(a) * 11); g.rotate(a + 1.6); ell(g, 0, -3, 2.6, 4.6, v.b >= 5 ? GOLD : '#5cbf6a', 1.1); g.restore(); }
          if (v.c >= 2) for (const x of [-6, 4, 11]) ell(g, x, hy - 14 + Math.abs(x) * 0.15, 2.3, 2.3, v.c >= 4 ? '#ff5fa2' : '#ffd23f', 1);
        }),
        back: v.c >= 3 ? cape('#2f7d4a') : null, mouth: 'smile'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil) {
      g.rotate(-0.25 * recoil);
      arm(g, c, 7);
      // Dornenstab
      inkLine(g, 4, 6, 26, -8, '#7a5a34', 2.4);
      const n = 2 + Math.min(4, v.a);
      for (let i = 0; i < n; i++) { const t = 0.3 + i / n * 0.7, x = 4 + 22 * t, y = 6 - 14 * t; poly(g, [x - 1, y, x + 1.2, y - 6, x + 2.6, y + 0.6], v.a >= 5 ? GOLD : '#9be15d', 0.9); }
      ell(g, 26, -8, 4.2, 4.2, v.a >= 5 ? '#fff3a0' : '#5cbf6a', 1.3); glow(g, 26, -8, 6 + recoil * 5, '#9be15d', 0.55);
    },
    extra(g, v, c, t) {
      if (v.c >= 2) { const ph = t * TAU / 2; for (let i = 0; i < 3; i++) { const a = ph + i * TAU / 3; ell(g, Math.cos(a) * 20, -24 + Math.sin(a) * 6, 2, 1.4, v.c >= 4 ? '#ff9ac8' : '#fff3a0', 0.6); } }
    }
  };

  /* ---------- Klebeschleuder Gummo ---------- */
  TD.kleber = {
    look(v, c) {
      const tank = v.b >= 3 ? '#7fe36a' : v.a >= 3 ? '#9be15d' : '#e8c35a';
      return {
        outfit: overall(c.o2, c.o1),
        hat: both(hardhat(v.c >= 5 ? GOLD : '#ffb02e'), goggles(v.c >= 2 ? '#9be15d' : '#7fe3ff', '#2b2f3a')),
        back: g => { box(g, -17, -30, 10, 18 + Math.min(6, v.b * 2), 4, tank, 1.6); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(-15, -28, 2, 12); inkLine(g, -10, -22, -3, -18, '#5a6278', 2); if (v.a >= 4) ell(g, -12, -34, 3, 2, '#c7e86b', 1); },
        mouth: 'grin'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil) {
      g.translate(-3 * recoil, 0);
      arm(g, c, 7);
      const glue = v.a >= 4 ? '#7fe36a' : v.a >= 3 ? '#c7e86b' : '#f2e08a';
      box(g, 6, -4, 16, 8, 2.5, '#5a6278', 1.6);
      box(g, 20, -2.5, 9, 5, 1.5, v.b >= 2 ? '#7e57c2' : '#9aa3b5', 1.4);
      ell(g, 29, 0, 2.4, 2.6, glue, 1.1);
      if (v.b >= 2) { box(g, 8, -9, 8, 5, 1.5, '#9aa3b5', 1.2); }
      glow(g, 29, 0, 4 + recoil * 5, glue, 0.7);
    },
    extra(g, v, c, t) {
      // Tropfender Kleber am Lauf
      const ph = (t % 1.2) / 1.2, glue = v.a >= 4 ? '#7fe36a' : '#e6d86a';
      ell(g, 18, -12 + ph * 8, 1.8, 2.4 + ph, glue, 0.9);
    }
  };

  /* ---------- Held Pyra: Phönixflüglerin ---------- */
  TD.hero_pyra = {
    look(v, c) {
      const st = heroStage(v);
      return {
        outfit: vest(st >= 3 ? '#b98a1f' : '#e8473a', GOLD),
        hat: (g, hy) => {
          // Flammenkamm, wächst mit dem Level
          const cols = st >= 3 ? ['#ffd23f', '#fff3a0'] : ['#ff5a1f', '#ffd23f'];
          const h = 9 + st * 5;
          for (const [x, k] of [[-5, 0.7], [1, 1], [7, 0.75]]) poly(g, [x - 3, hy - 9, x, hy - 9 - h * k, x + 3.4, hy - 9], cols[0], 1.2);
          poly(g, [-1.5, hy - 9, 1, hy - 9 - h * 0.6, 3.4, hy - 9], cols[1], 0.8);
          if (st >= 3) { g.save(); g.beginPath(); g.ellipse(0.5, hy - 17, 14, 4, 0, 0, TAU); g.strokeStyle = GOLD; g.lineWidth = 2; g.stroke(); g.restore(); }
        },
        back: st >= 1 ? g => {
          // Flügel hinter dem Körper
          const f = st >= 3 ? ['#ffd23f', '#fff3a0'] : st >= 2 ? ['#ff5a1f', '#ffc83a'] : ['#ff8f3d', '#ffd23f'];
          const n = 3 + st;
          g.save(); g.translate(-7, -22);
          for (let k = 0; k < n; k++) {
            const a = -1.9 - k * 0.32, L = 18 + st * 4 - k * 1.5;
            poly(g, [0, 0, Math.cos(a - 0.2) * L, Math.sin(a - 0.2) * L, Math.cos(a + 0.14) * L * 0.95, Math.sin(a + 0.14) * L * 0.95], k % 2 ? f[1] : f[0], 1.3);
          }
          g.restore();
        } : null,
        mouth: 'grin'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil, t) {
      const st = heroStage(v);
      g.rotate(-0.3 * recoil);
      arm(g, c, 7);
      const r = 4 + st * 1.2 + recoil * 1.5;
      glow(g, 14, 0, r + 6, st >= 3 ? '#ffd23f' : '#ff8f3d', 0.7);
      ell(g, 14, 0, r, r, st >= 3 ? '#fff3a0' : '#ffb02e', 1.2); ell(g, 14, 0, r * 0.5, r * 0.5, '#ffffff', 0);
    },
    extra(g, v, c, t) {
      const st = heroStage(v);
      if (st >= 2) {
        const ph = t * TAU / 1.0;
        for (let i = 0; i < 4; i++) { const a = ph + i * TAU / 4; glow(g, -14 + Math.cos(a) * 3, -34 + Math.sin(a * 2) * 6 - i * 3, 5, '#ffd23f', 0.5); }
      }
      if (st >= 3) glow(g, 0, -24, 28 + Math.sin(t * TAU) * 2, '#ffd23f', 0.22);
    }
  };

  /* ---------- Held Tonk: Uhrwerk-Meister ---------- */
  TD.hero_tonk = {
    look(v, c) {
      const st = heroStage(v);
      return {
        outfit: overall(st >= 3 ? '#d9a830' : '#b8862f', '#7a5a1f'),
        hat: both(tophat(st >= 2 ? '#2b2f3a' : '#5a3a1f', st >= 3 ? GOLD : '#c79c63'), goggles(st >= 1 ? '#7fe3ff' : '#c0c6d6', '#2b2f3a')),
        back: g => {
          box(g, -17, -32, 12, 20, 3, '#8d6427', 1.6);
          if (st >= 1) { inkLine(g, -11, -32, -11, -44, '#9aa3b5', 1.2); ell(g, -11, -45, 2, 2, st >= 2 ? '#ff4d5e' : '#7fe3ff', 1); }
        },
        eyes: (g, hy) => { eye(g, -2.4, hy - 2, 2.9, 0.3); eye(g, 6.4, hy - 2, 2.8, 0.3); },
        mouth: 'smile'
      };
    },
    pivot: [7, -20],
    weapon(g, v, c, recoil, t) {
      const st = heroStage(v);
      g.translate(-3 * recoil, 0);
      arm(g, c, 7);
      box(g, 6, -4.5, 18, 9, 3, '#b8862f', 1.6);
      box(g, 22, -3.2, 8, 6.4, 1.5, '#7a5a1f', 1.4);
      ell(g, 30, 0, 2.6, 3.2, '#7fe3ff', 1.1);
      gearShape(g, 14, -7, 3.6, 8, t * 3, '#d9a441');
      glow(g, 30, 0, 5 + recoil * 6 + st * 1.5, '#7fe3ff', 0.75);
    },
    extra(g, v, c, t) {
      const st = heroStage(v), ph = t / 1.2 * (TAU / 8) * 2;
      gearShape(g, -13, -22, 6.5, 8, ph, '#d9a441');
      if (st >= 1) gearShape(g, -7, -31, 4.4, 8, -ph * 1.5, '#c79c63');
      if (st >= 2) { gearShape(g, -19, -13, 3.6, 8, ph * 2, '#e8c35a'); }
      if (st >= 3) {
        g.save(); g.translate(0, -48); g.globalAlpha = 0.9; g.beginPath(); g.ellipse(0, 0, 15, 5, 0, 0, TAU); g.strokeStyle = GOLD; g.lineWidth = 2; g.stroke();
        for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; line(g, Math.cos(a) * 13, Math.sin(a) * 4.2, Math.cos(a) * 15, Math.sin(a) * 5, GOLD, 1.2); }
        g.restore();
        glow(g, 0, -24, 26 + Math.sin(t / 1.2 * TAU) * 2, '#7fe3ff', 0.2);
      }
      if (st >= 2) { glow(g, -11, -45, 6 + Math.sin(t / 1.2 * TAU * 2) * 1.5, '#ff4d5e', 0.5); }
    }
  };

  /* ========================================================== ZELT & BANK ===== */
  function tentBody(g, v) {
    const top = Math.max(v.a, v.b, v.c), gold = top >= 5;
    const c1 = v.b >= 5 ? '#2a4fa0' : v.a >= 5 ? '#c4362a' : '#e8473a', c2 = '#fff1dc';
    g.save(); g.globalAlpha = 0.16; ell(g, 0, 7, 42, 7, '#140c24', 0); g.restore();
    // Halteseile mit Heringen
    for (const sx of [-1, 1]) {
      inkLine(g, sx * 27, -24, sx * 45, 6, '#c79c63', 1.1);
      poly(g, [sx * 45 - 2, 6, sx * 45 + 2, 6, sx * 45, 10], '#8a5a3a', 1);
    }
    // Wände mit Streifen
    const walls = () => { g.beginPath(); g.moveTo(-25, -24); g.lineTo(25, -24); g.lineTo(27, 4); g.quadraticCurveTo(0, 11, -27, 4); g.closePath(); };
    walls(); g.fillStyle = c2; g.fill();
    g.save(); walls(); g.clip();
    for (let i = 0; i < 8; i += 2) { g.fillStyle = c1; g.fillRect(-27 + i * 6.8, -26, 6.8, 42); }
    g.fillStyle = 'rgba(20,12,36,.14)'; g.fillRect(8, -26, 22, 42);
    g.restore(); walls(); ink(g, 2.2); g.stroke();
    // Eingang mit Mama Bongo im Kopftuch
    g.beginPath(); g.moveTo(-9.5, 5); g.lineTo(-9.5, -8); g.quadraticCurveTo(0, -23, 9.5, -8); g.lineTo(9.5, 5); g.closePath(); g.fillStyle = '#2b1f3a'; g.fill(); ink(g, 1.6); g.stroke();
    blob(g, 0, -6, 6.8, 6.4, '#a8693a', 1.5);
    ell(g, -6.6, -7.6, 2.2, 2.4, '#a8693a', 1.2); ell(g, 6.6, -7.6, 2.2, 2.4, '#a8693a', 1.2);
    ell(g, 0, -4.4, 4.8, 3.9, '#f5d1a0', 0);
    g.beginPath(); g.ellipse(0, -10.4, 7.4, 3.6, 0, Math.PI, TAU); g.fillStyle = v.c >= 3 ? '#3fa7ff' : '#ffd23f'; g.fill(); ink(g, 1.2); g.stroke();
    eye(g, -2.2, -7.4, 1.8, 0.4); eye(g, 2.4, -7.4, 1.8, 0.4);
    ell(g, 0.1, -3.8, 0.9, 0.7, dk('#f5d1a0', 0.55), 0);
    g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(-1.6, -2); g.quadraticCurveTo(0.1, -0.6, 1.9, -2); g.stroke();
    // Zeltklappen
    poly(g, [-9.5, 5, -8.5, -8, -4.5, -12, -15, 5], c1, 1.4);
    poly(g, [9.5, 5, 8.5, -8, 4.5, -12, 15, 5], c1, 1.4);
    // Dach (Kegel) mit Streifen
    const roof = () => { g.beginPath(); g.moveTo(-33, -22); g.quadraticCurveTo(-19, -34, 0, -58); g.quadraticCurveTo(19, -34, 33, -22); g.closePath(); };
    roof(); g.fillStyle = c2; g.fill();
    g.save(); roof(); g.clip();
    for (let i = 0; i < 8; i += 2) { g.beginPath(); g.moveTo(0, -58); g.lineTo(-33 + i * 8.25, -20); g.lineTo(-33 + (i + 1) * 8.25, -20); g.closePath(); g.fillStyle = c1; g.fill(); }
    g.beginPath(); g.moveTo(0, -58); g.lineTo(33, -20); g.lineTo(11, -20); g.closePath(); g.fillStyle = 'rgba(20,12,36,.18)'; g.fill();
    g.restore(); roof(); ink(g, 2.2); g.stroke();
    if (gold) { roof(); g.strokeStyle = GOLD; g.lineWidth = 1.5; g.stroke(); }
    // Zackenborte
    for (let i = 0; i < 8; i++) { const x = -33 + i * 8.25; g.beginPath(); g.moveTo(x, -22); g.quadraticCurveTo(x + 4.1, -13, x + 8.25, -22); g.closePath(); g.fillStyle = i % 2 ? c2 : c1; g.fill(); ink(g, 1.2); g.stroke(); }
    // Mast
    inkLine(g, 0, -58, 0, -72, '#8a5a3a', 1.8);
    ell(g, 0, -73, 2.8, 2.8, gold ? GOLD : '#c0c6d6', 1.2);
    // Lichterkette (Wachposten ab Stufe 2)
    if (v.b >= 2) {
      g.save(); g.beginPath(); g.moveTo(-31, -20); g.quadraticCurveTo(0, -8, 31, -20); g.strokeStyle = INK; g.lineWidth = 1; g.stroke();
      for (let i = 0; i < 7; i++) { const u = (i + 0.5) / 7, x = -31 + 62 * u, y = -20 + 12 * 4 * u * (1 - u) * 0.5 + 3; ell(g, x, y, 1.6, 1.9, ['#ffd23f', '#ff5fa2', '#7fe3ff'][i % 3], 0.8); }
      g.restore();
    }
    // Ausbauten
    if (v.a >= 1) { // Feuerstelle vorn links
      ell(g, -30, 9, 8, 3.4, '#6f6a80', 1.4);
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; ell(g, -30 + Math.cos(a) * 6.6, 9 + Math.sin(a) * 2.6, 1.8, 1.4, '#9a93ad', 1); }
      inkLine(g, -34, 9, -26, 7, '#6b4532', 2); inkLine(g, -34, 7, -26, 10, '#8a5a3a', 2);
    }
    if (v.a >= 2) { // Kochtopf
      inkLine(g, -36, 9, -36, -3, '#6b4532', 1.2); inkLine(g, -24, 9, -24, -3, '#6b4532', 1.2); inkLine(g, -36, -3, -24, -3, '#6b4532', 1.2);
      blob(g, -30, 0, 5, 4, '#4a4a5a', 1.4);
    }
    if (v.a >= 3) { ell(g, -12, 13, 6, 2.6, '#8a5a3a', 1.2); ell(g, 8, 14, 6, 2.6, '#8a5a3a', 1.2); }   // Sitzstämme
    if (v.b >= 2) { inkLine(g, 36, 8, 36, -20, '#8a5a3a', 1.6); box(g, 33, -28, 6, 9, 1.5, '#ffd23f', 1.3); }   // Laterne
    if (v.b >= 3) poly(g, [20, 12, 23, 7, 34, 7, 36, 9, 30, 10, 32, 13], '#4a536b', 1.4);   // Amboss
    if (v.b >= 4) { inkLine(g, -41, 5, -41, -24, '#8a5a3a', 1.4); poly(g, [-41, -24, -31, -21, -41, -17], gold ? GOLD : '#3fa7ff', 1.3); }
    if (v.c >= 1) { box(g, 19, -2, 12, 10, 1.5, '#c08a58', 1.5); box(g, 23, -9, 9, 8, 1.5, '#a8743f', 1.4); }
    if (v.c >= 3) { ell(g, 40, 5, 4, 5, '#8a5a3a', 1.4); ell(g, 40, 2, 4, 1.8, '#a8743f', 1); }
    if (v.c >= 4) { ell(g, 2, 13, 5, 4.2, '#c79c63', 1.4); poly(g, [0, 10, 2, 7, 4, 10], '#c79c63', 1.2); ell(g, 2, 13, 1.8, 1.8, GOLD, 0.8); }
    if (v.c >= 5) { box(g, 10, 9, 12, 8, 2, GOLD, 1.5); box(g, 10, 9, 12, 3, 1.5, lt(GOLD, 0.4), 1); }
  }
  TD.zelt = {
    /* Animierte Teile: Fahne, Feuer, Laternenlicht (Periode 1,6 s) */
    extra(g, v, c, t) {
      const ph = t * TAU / 1.6, gold = Math.max(v.a, v.b, v.c) >= 5;
      const f = Math.sin(ph) * 2;
      poly(g, [1, -72, 17 + f, -68 + Math.sin(ph * 2) * 1.5, 1, -63], gold ? GOLD : (v.b >= 5 ? '#fff1dc' : '#3fa7ff'), 1.3);
      star(g, 7, -67.5, 2, '#ffffff');
      if (v.a >= 1) {
        const h = 8 + Math.sin(ph * 3) * 1.8 + (v.a >= 4 ? 3 : 0);
        glow(g, -30, 6, 14 + Math.sin(ph * 2) * 2, '#ff8f3d', 0.5);
        poly(g, [-34, 8, -32, 8 - h * 0.7, -30, 8 - h, -28, 8 - h * 0.6, -26, 8], '#ff6b2d', 1.1);
        poly(g, [-32, 8, -30, 8 - h * 0.55, -28, 8], '#ffd23f', 0);
        if (v.a >= 2) { g.save(); g.globalAlpha = 0.5 - ((ph * 1.5 / TAU) % 1) * 0.4; ell(g, -30 + Math.sin(ph * 2) * 2, -10 - ((ph * 1.5 / TAU) % 1) * 10, 3, 2.4, '#e6e6f0', 0); g.restore(); }
      }
      if (v.b >= 2) glow(g, 36, -24, 9 + Math.sin(ph * 2) * 1.5, '#ffd23f', 0.6);
    }
  };

  /* Handelsposten: Marktstand → Laden → Kontor → (Großbank, Stufe b ≥ 4) Bankgebäude → goldene Reservebank */
  function handelBody(g, v) {
    const lvl = v.b, big = lvl >= 4, gold = lvl >= 5;
    g.save(); g.globalAlpha = 0.16; ell(g, 0, 8, big ? 44 : 38, 7, '#140c24', 0); g.restore();
    if (!big) {
      const shop = lvl >= 2, two = lvl >= 3;
      const bw = shop ? 42 : 36, bh = two ? 46 : shop ? 32 : 18, wall = two ? '#d9b98a' : '#c08a58', y0 = 6 - bh;
      box(g, -bw / 2, y0, bw, bh, 2, wall, 1.8);
      g.save(); g.beginPath(); g.rect(-bw / 2 + 1, y0 + 1, bw - 2, bh - 2); g.clip();
      for (let y = y0 + 6; y < 6; y += 6) { g.strokeStyle = 'rgba(60,30,10,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-bw / 2, y); g.lineTo(bw / 2, y); g.stroke(); }
      g.restore();
      if (shop) {
        poly(g, [-bw / 2 - 5, y0 + 1, 0, y0 - 17, bw / 2 + 5, y0 + 1], '#b5472f', 1.8);
        for (let i = -3; i <= 3; i++) line(g, i * 6, y0 - 15 + Math.abs(i) * 2.4, i * 6.6, y0, 'rgba(255,255,255,.16)', 1.2);
        box(g, -7, y0 + 8, 14, 17, 2, '#5a3a24', 1.5);   // Tür
        box(g, -bw / 2 + 4, y0 + 9, 9, 8, 1.2, '#bfe8ff', 1.3); box(g, bw / 2 - 13, y0 + 9, 9, 8, 1.2, '#bfe8ff', 1.3);
        if (two) { box(g, -bw / 2 + 4, y0 + 22, 9, 8, 1.2, '#bfe8ff', 1.3); box(g, bw / 2 - 13, y0 + 22, 9, 8, 1.2, '#bfe8ff', 1.3); ell(g, 0, y0 - 5, 3.2, 3.2, GOLD, 1.2); }
      } else {
        // Marktstand mit gestreifter Markise
        for (let i = 0; i < 6; i++) poly(g, [-18 + i * 6, y0 - 1, -18 + (i + 1) * 6, y0 - 1, -19 + (i + 1) * 6.4, y0 + 8, -19 + i * 6.4, y0 + 8], i % 2 ? '#fff1dc' : '#2f8a5a', 1.1);
        for (const x of [-17, 17]) inkLine(g, x, y0 + 8, x, 6, '#8a5a3a', 2);
        for (const [x, col] of [[-9, '#ff8f3d'], [-3, '#ffd23f'], [3, '#9be15d'], [9, '#ff5fa2']]) ell(g, x, y0 + 12, 2.8, 2.5, col, 1);
      }
      // Goldie hinter dem Tresen
      const gy = shop ? y0 + 19 : y0 + 11;
      if (!shop) { blob(g, 0, gy - 3, 6.4, 6, '#c99a5a', 1.5); ell(g, 0, gy - 1.4, 4.6, 3.8, '#fde2bd', 0); eye(g, -2, gy - 4, 1.7, 0.4); eye(g, 2.4, gy - 4, 1.7, 0.4); g.beginPath(); g.ellipse(0.4, gy - 8, 6.5, 3.2, 0, Math.PI, TAU); g.fillStyle = '#2f8a5a'; g.fill(); ink(g, 1.1); g.stroke(); }
      box(g, -bw / 2 - 1, 0, bw + 2, 7, 2, '#8a5a3a', 1.6);
      if (lvl >= 1) { ell(g, -bw / 2 - 9, 2, 5.6, 4.4, '#ff9ac8', 1.3); ell(g, -bw / 2 - 6.4, -1.6, 1.7, 2.1, '#ff9ac8', 1); ell(g, -bw / 2 - 11.5, 1, 1.4, 1.1, '#e8749e', 0.8); line(g, -bw / 2 - 9.4, -1.8, -bw / 2 - 8, -1.8, INK, 1.2); }   // Spardose
      // Schild mit Münze
      inkLine(g, bw / 2 + 5, 6, bw / 2 + 5, y0 - 2, '#8a5a3a', 1.6);
      box(g, bw / 2 + 1, y0 - 8, 10, 9, 2, '#fff1dc', 1.3); ell(g, bw / 2 + 6, y0 - 3.5, 3, 3, GOLD, 1.1);
      if (two) { box(g, -bw / 2 - 12, -12, 10, 18, 2, '#5a6278', 1.5); ell(g, -bw / 2 - 7, -3, 3, 3, '#c0c6d6', 1.1); }   // Tresor
    } else {
      // Bankgebäude
      const st = '#efe9da', stDk = '#c9c3b2';
      for (let i = 0; i < 3; i++) box(g, -34 + i * 3, 5 - i * 2.6, 68 - i * 6, 3.4, 1, i % 2 ? stDk : '#e2dccb', 1.3);   // Stufen
      box(g, -28, -34, 56, 36, 1.5, st, 1.9);
      box(g, -28, -34, 56, 4, 1, stDk, 1.3);
      for (const x of [-22, -8, 8, 22]) { box(g, x - 3.2, -31, 6.4, 33, 1.4, '#fbf7ec', 1.4); box(g, x - 4.6, -32.5, 9.2, 3.4, 1, stDk, 1.1); box(g, x - 4.6, 0, 9.2, 3, 1, stDk, 1.1); }
      // Giebel
      poly(g, [-33, -35, 0, -54, 33, -35], st, 1.9);
      poly(g, [-26, -37, 0, -50, 26, -37], '#e4ddc9', 1.2);
      ell(g, 0, -42, 6.4, 6.4, gold ? GOLD : '#c79c63', 1.5); ell(g, 0, -42, 4.2, 4.2, lt(gold ? GOLD : '#c79c63', 0.4), 0);
      g.fillStyle = INK; g.font = 'bold 6px sans-serif'; g.textAlign = 'center'; g.fillText('$', 0, -39.8);
      // Fries mit Schrift
      box(g, -30, -37, 60, 5, 1, gold ? '#6a4a12' : '#5a6278', 1.3);
      g.fillStyle = gold ? GOLD : '#ffe9a0'; g.font = 'bold 4.6px sans-serif'; g.textAlign = 'center'; g.fillText('BANK', 0, -33);
      // Tresortür im Eingang
      g.beginPath(); g.moveTo(-9, 2); g.lineTo(-9, -14); g.quadraticCurveTo(0, -24, 9, -14); g.lineTo(9, 2); g.closePath(); g.fillStyle = '#2b2f3a'; g.fill(); ink(g, 1.6); g.stroke();
      ell(g, 0, -9, 7.6, 7.6, gold ? GOLD : '#9aa3b5', 1.6); ell(g, 0, -9, 5, 5, gold ? '#fff3a0' : '#c0c6d6', 1);
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI; line(g, Math.cos(a) * 4.4, -9 + Math.sin(a) * 4.4, -Math.cos(a) * 4.4, -9 - Math.sin(a) * 4.4, INK, 1.3); }
      ell(g, 0, -9, 1.6, 1.6, GOLD, 0.8);
      // Fenster mit Gittern
      for (const x of [-15, 15]) { box(g, x - 3.6, -22, 7.2, 12, 1.2, '#bfe8ff', 1.3); for (const k of [-1.2, 1.2]) line(g, x + k, -22, x + k, -10, INK, 0.9); }
      if (gold) {
        // goldene Kuppel und Fahnen
        g.beginPath(); g.ellipse(0, -54, 12, 11, 0, Math.PI, TAU); g.closePath(); g.fillStyle = GOLD; g.fill(); ink(g, 1.6); g.stroke();
        shine(g, -4, -60, 4, 2.4, 0.6);
        inkLine(g, 0, -65, 0, -73, '#8a5a3a', 1.6); poly(g, [0, -73, 10, -70, 0, -67], '#ff4d5e', 1.2);
        for (const x of [-27, 27]) { box(g, x - 3, -44, 6, 9, 1, GOLD, 1.3); ell(g, x, -46, 3.4, 3, GOLD, 1.2); }
      } else {
        ell(g, 0, -58, 4.6, 4.6, GOLD, 1.5); inkLine(g, 0, -54, 0, -53, INK, 1);
      }
    }
    // Pfad A „Ernte“: Säcke, Kisten und Wagen neben dem Gebäude
    const side = big ? 38 : 31;
    if (v.a >= 1) { ell(g, -side, 4, 6, 5.4, '#c79c63', 1.4); poly(g, [-side - 2, 0, -side, -4, -side + 2, 0], '#c79c63', 1.2); }
    if (v.a >= 2) { box(g, -side - 14, -4, 12, 10, 1.5, '#a8743f', 1.5); ell(g, -side - 8, -4.6, 3, 1.6, '#ffd23f', 0.8); }
    if (v.a >= 3) { ell(g, side, 5, 6, 5.4, '#c79c63', 1.4); ell(g, side + 10, 5, 5, 4.6, '#c79c63', 1.4); }
    if (v.a >= 4) { box(g, side + 12, -6, 14, 10, 1.5, '#8a5a3a', 1.5); ell(g, side + 15, 6.4, 3.2, 3.2, '#6b4532', 1.2); ell(g, side + 24, 6.4, 3.2, 3.2, '#6b4532', 1.2); }
    if (v.a >= 5) { for (let i = 0; i < 3; i++) ell(g, side + 14 + i * 4, -9 - i, 2.6, 2.6, GOLD, 0.9); }
    // Pfad C „Markt“: Wimpelketten
    if (v.c >= 2) { g.save(); g.beginPath(); g.moveTo(-34, big ? -30 : -18); g.quadraticCurveTo(0, big ? -22 : -8, 34, big ? -30 : -18); g.strokeStyle = INK; g.lineWidth = 1; g.stroke(); for (let i = 0; i < 6; i++) { const u = (i + 0.5) / 6; poly(g, [-34 + 68 * u - 2.4, (big ? -30 : -18) + (big ? 8 : 10) * 4 * u * (1 - u) * 0.5, -34 + 68 * u + 2.4, (big ? -30 : -18) + (big ? 8 : 10) * 4 * u * (1 - u) * 0.5, -34 + 68 * u, (big ? -30 : -18) + (big ? 8 : 10) * 4 * u * (1 - u) * 0.5 + 6], ['#ff5fa2', '#ffd23f', '#3fa7ff'][i % 3], 0.8); } g.restore(); }
    if (v.c >= 4) { inkLine(g, -side - 4, 6, -side - 4, -26, '#8a5a3a', 1.6); poly(g, [-side - 4, -26, -side + 8, -22, -side - 4, -18], gold ? GOLD : '#2f8a5a', 1.3); }
  }
  TD.handel = {
    extra(g, v, c, t) {
      // Fliegende Münzen über dem Gebäude, Fähnchen
      const ph = (t % 3.14) / 3.14, big = v.b >= 4, top = big ? -60 : v.b >= 2 ? -34 : -24;
      for (let i = 0; i < 2; i++) { const u = (ph + i * 0.5) % 1; g.save(); g.globalAlpha = Math.sin(u * Math.PI); ell(g, (i ? 9 : -8) + Math.sin(u * TAU) * 2, top - u * 14, 2.8, 2.8, GOLD, 1); g.restore(); }
    }
  };

  /* Sturmelementar: Wolkenwesen statt Affe */
  function sturmBody(g, v, t) {
    const gold = v.a >= 5 || v.b >= 5 || v.c >= 5;
    const col = gold ? '#f1ecff' : v.a >= 3 ? '#9fb2f0' : '#bccbff';
    const y = -34 + Math.sin(t * 2) * 2;
    if (v.b >= 3) { g.save(); g.globalAlpha = 0.45; g.strokeStyle = '#e6f4ff'; g.lineWidth = 2; for (let i = 0; i < 2; i++) { g.beginPath(); g.ellipse(0, y + 14, 20 - i * 5, 6 - i, t * (2 + i), 0, Math.PI * 1.5); g.stroke(); } g.restore(); }
    glow(g, 0, y, 32, gold ? '#ffd23f' : '#7fe3ff', 0.25);
    for (const [dx, dy, r] of [[-11, 4, 9], [11, 4, 9], [0, 7, 10], [-7, -6, 10], [7, -7, 11], [0, -1, 13]]) ell(g, dx, y + dy, r, r * 0.9, col, 0);
    g.save(); g.beginPath(); for (const [dx, dy, r] of [[-11, 4, 9], [11, 4, 9], [0, 7, 10], [-7, -6, 10], [7, -7, 11], [0, -1, 13]]) g.ellipse(dx, y + dy, r, r * 0.9, 0, 0, TAU); g.restore();
    for (const [dx, dy, r] of [[-11, 4, 9], [11, 4, 9], [0, 7, 10], [-7, -6, 10], [7, -7, 11]]) { g.beginPath(); g.ellipse(dx, y + dy, r, r * 0.9, 0, 0, TAU); ink(g, 1.6); g.stroke(); }
    for (const [dx, dy, r] of [[-11, 4, 9], [11, 4, 9], [0, 7, 10], [-7, -6, 10], [7, -7, 11], [0, -1, 13]]) ell(g, dx, y + dy, r - 1.2, r * 0.9 - 1.2, col, 0);
    shine(g, -6, y - 9, 5, 2.4, 0.5);
    // Gesicht
    const ey = v.c >= 3 ? '#fff3a0' : '#ffe14d';
    glow(g, -4, y - 1, 5, ey, 0.8); glow(g, 5, y - 1, 5, ey, 0.8);
    ell(g, -4, y - 1, 2.2, 2.8, ey, 1.2); ell(g, 5, y - 1, 2.2, 2.8, ey, 1.2);
    g.strokeStyle = INK; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-3, y + 5); g.quadraticCurveTo(0.5, y + 7.5, 4, y + 5); g.stroke();
    if (v.c >= 3 || gold) { for (let i = -2; i <= 2; i++) { const a = -Math.PI / 2 + i * 0.35; inkLine(g, Math.cos(a) * 13, y - 8 + Math.sin(a) * 6, Math.cos(a) * 18, y - 8 + Math.sin(a) * 11, gold ? GOLD : '#ffe14d', 1.4); } }
    // Blitze unten
    const k = Math.floor(t * 12) % 3;
    g.strokeStyle = '#ffe14d'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-4 + k, y + 14); g.lineTo(-1, y + 20); g.lineTo(-4, y + 22); g.lineTo(0, y + 29); g.stroke();
    ell(g, 0, -1, 9, 3.4, 'rgba(0,0,0,.18)', 0);
  }

  /* ---------------------------------------------------------- Turm-API */
  function visKey(paths) { return (paths.a | 0) + '' + (paths.b | 0) + (paths.c | 0); }
  const CAT_OF = {};
  function catOf(type) { if (!CAT_OF[type] && root.SkyTowers) CAT_OF[type] = root.SkyTowers.TOWERS[type].cat; return CAT_OF[type]; }

  function towerSprite(type, paths, fr) {
    const d0 = TD[type];
    const withExtra = d0 && d0.extra && type !== 'kanone' && fr;
    const key = 't:' + type + ':' + visKey(paths) + (withExtra ? ':' + fr.f : '');
    return sprite(key, 96, 104, 48, 80, g => {
      if (type === 'sturm') return;
      if (type === 'zelt') { tentBody(g, paths); if (withExtra) d0.extra(g, paths, null, fr.tq); return; }
      if (type === 'handel') { handelBody(g, paths); if (withExtra) d0.extra(g, paths, null, fr.tq); return; }
      const c = PAL[type], d = TD[type], L = d.look(paths, c), hero = catOf(type) === 'hero';
      if (type === 'kanone') {
        // Lafette
        box(g, -4, -11, 30, 9, 3, '#8a5a3a', 1.8);
        for (const x of [2, 22]) { ell(g, x, -3, 6, 6, '#6b4532', 1.8); ell(g, x, -3, 2, 2, GOLD, 1); }
        g.save(); g.translate(-10, 0); g.scale(0.92, 0.92);
        monkeyBack(g, c, L); monkeyBody(g, c, L); evolve(g, paths); monkeyHead(g, c, L);
        g.restore();
        return;
      }
      if (type === 'moerser') {
        // Bodenplatte mit Granaten, Pippa dahinter
        box(g, -6, -5, 34, 6, 2, paths.a >= 5 ? '#d9a830' : '#5a6278', 1.6);
        g.save(); g.translate(-12, -2); g.scale(0.9, 0.9); monkeyBack(g, c, L); monkeyBody(g, c, L); evolve(g, paths); monkeyHead(g, c, L); g.restore();
        if (withExtra) d.extra(g, paths, c, fr.tq);
        return;
      }
      if (type === 'minigun') {
        // Lafette mit Affe dahinter
        g.save(); g.translate(-12, -6); g.scale(0.8, 0.8); monkeyBack(g, c, L); monkeyBody(g, c, L); evolve(g, paths); monkeyHead(g, c, L); g.restore();
        box(g, -8, -22, 26, 22, 6, paths.a >= 5 ? '#d9a830' : '#8a5a3a', 2);
        rivets(g, [-4, -18, 14, -18, -4, -4, 14, -4]);
        box(g, 10, -32, 5, 12, 1.5, '#5a6278', 1.4);
        if (withExtra) d.extra(g, paths, c, fr.tq);
        return;
      }
      monkeyBack(g, c, L); monkeyBody(g, c, L); if (!hero) evolve(g, paths); monkeyHead(g, c, L);
      if (withExtra) d.extra(g, paths, c, fr.tq);
    });
  }
  /* Animierte Teile werden als Bildfolgen gecacht (Periode P, Anzahl Bilder N) */
  const ANIM = { ninja: [0.196, 6], minigun: [0.233, 6], alchemist: [0.5, 6], frost: [1.12, 8], zelt: [1.6, 8], handel: [3.14, 10], magier: [3.93, 12], sturm: [3.14, 16], druide: [2, 8], kleber: [1.2, 8], hero_pyra: [1, 8], hero_tonk: [1.2, 12] };
  function animFrame(type, t) {
    const A = ANIM[type];
    if (!A) return { f: 0, tq: 0.7 };
    const f = Math.floor(((t % A[0]) + A[0]) % A[0] / A[0] * A[1]);
    return { f, tq: f / A[1] * A[0] + 7 * A[0] };
  }
  function weaponSprite(type, paths, rec, fr) {
    const d = TD[type], c = PAL[type];
    return sprite('w:' + type + ':' + visKey(paths) + ':' + rec + ':' + fr.f, 116, 104, 46, 58, g => d.weapon(g, paths, c, rec, fr.tq));
  }
  function extraSprite(type, paths, fr) {
    const d = TD[type], c = PAL[type];
    return sprite('x:' + type + ':' + visKey(paths) + ':' + fr.f, 96, 104, 48, 80, g => d.extra(g, paths, c, fr.tq));
  }
  /* Turm zeichnen. o: {x, y, aim, face, recoil, t, seed, scale} */
  function drawTower(ctx, type, paths, o) {
    const face = o.face < 0 ? -1 : 1;
    const t = o.t || 0;
    const fr = animFrame(type, t + (o.seed || 0) * 0.37);
    const breathe = 1 + Math.sin(t * 2.4 + (o.seed || 0)) * 0.018;
    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.scale) ctx.scale(o.scale, o.scale);
    const s = towerSprite(type, paths, type === 'sturm' ? null : fr);
    if (type === 'sturm') {
      if (s) blit(ctx, s, 0, 0);
      const ss = sprite('s:' + visKey(paths) + ':' + fr.f, 96, 110, 48, 90, g => sturmBody(g, paths, fr.tq));
      blit(ctx, ss, 0, 0);
      ctx.restore();
      return;
    }
    if (type === 'zelt' || type === 'handel') { if (s) blit(ctx, s, 0, 0); ctx.restore(); return; }
    const d = TD[type];
    ctx.save();
    if (face < 0 && type !== 'kanone' && type !== 'minigun') ctx.scale(-1, 1);
    ctx.scale(1, breathe); ctx.translate(0, (1 - breathe) * 10);
    if (s) blit(ctx, s, 0, 0);
    ctx.restore();
    // Waffe / bewegter Arm (zur Zielrichtung gedreht)
    const pv = d.pivot;
    ctx.save();
    const free = type === 'kanone' || type === 'minigun';
    ctx.translate(free ? pv[0] : pv[0] * face, pv[1]);
    let a = o.aim == null ? 0 : o.aim;
    if (!free) {
      const base = face > 0 ? 0 : Math.PI;
      let dd = Math.atan2(Math.sin(a - base), Math.cos(a - base));
      dd = Math.max(-1.2, Math.min(1.2, dd));
      a = base + dd;
    }
    if (type === 'frost' || type === 'magier' || type === 'alchemist' || type === 'ninja') a = face > 0 ? 0 : Math.PI;
    if (type === 'moerser') a = face > 0 ? -1.05 : -Math.PI + 1.05;
    ctx.rotate(a);
    if (Math.cos(a) < 0) ctx.scale(1, -1);
    const rec = (o.recoil || 0) > 0.45 ? 1 : 0;
    blit(ctx, weaponSprite(type, paths, rec, fr), 0, 0);
    ctx.restore();
    ctx.restore();
  }

  /* Porträt für Shop/Menüs → Data-URL */
  const portraits = new Map();
  const CAT_BG = { basis: '#7fe0a2', militaer: '#ffb47a', magie: '#c8a2ff', support: '#8fc8ff', hero: '#ffe08a' };
  function portrait(type, paths, size, plain) {
    size = size || 160;
    const p = paths || { a: 0, b: 0, c: 0 };
    const key = type + visKey(p) + size + (plain ? 'p' : '');
    if (portraits.has(key)) return portraits.get(key);
    if (typeof document === 'undefined') return '';
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d');
    const k = size / 100;
    g.scale(k, k);
    if (!plain) {
      const col = CAT_BG[catOf(type)] || '#c8bdec';
      const bg = g.createRadialGradient(50, 38, 5, 50, 50, 72);
      bg.addColorStop(0, lt(col, 0.45)); bg.addColorStop(1, dk(col, 0.15));
      g.fillStyle = bg; g.fillRect(0, 0, 100, 100);
      g.save(); g.globalAlpha = 0.22; for (let i = 0; i < 6; i++) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(12 + i * 17, 92 - (i % 2) * 8, 15, 0, TAU); g.fill(); } g.restore();
    }
    const saveScale = SCALE; SCALE = Math.max(2, k * 2.2);
    const aim = type === 'kanone' || type === 'minigun' ? -0.25 : 0.1;
    drawTower(g, type, p, { x: type === 'kanone' ? 44 : 50, y: type === 'zelt' ? 84 : type === 'handel' ? 82 : 93, aim, face: 1, t: 0.7, scale: type === 'sturm' ? 1.45 : type === 'zelt' ? 1.05 : type === 'handel' ? 1.15 : catOf(type) === 'hero' ? 1.3 : 1.55 });
    SCALE = saveScale;
    const url = cv.toDataURL('image/png');
    portraits.set(key, url);
    return url;
  }

  /* ========================================================== GEGNER ==== */
  const LAYER_LOOK = {
    rot:     { c: '#ff4b4b' }, blau: { c: '#3f8cff' }, gruen: { c: '#3ddc5a' }, gelb: { c: '#ffd23f' }, rosa: { c: '#ff7ac8' },
    schwarz: { c: '#2b2738', eye: '#b36bff' }, weiss: { c: '#f4f7ff', eye: '#3fa7ff' }, eisen: { c: '#8b93a6' },
    sturm: { c: '#5b5f7a' }, prisma: { c: '#c86bff' }, stein: { c: '#c0773e' }
  };
  function capsule(g, type, mods, frame, crack) {
    const E = root.SkyEnemies.ENEMIES[type];
    const r = E.r;
    const L = LAYER_LOOK[type];
    // Propeller oben
    line(g, 0, -r + 1, 0, -r - 4, INK, 1.6);
    const pw = [r * 0.9, r * 0.35][frame % 2];
    ell(g, 0, -r - 4.5, pw, 1.6, '#c0c6d6', 1.1);
    // Hülle
    if (type === 'prisma') {
      const cols = ['#ff4b4b', '#ff9f3d', '#ffd23f', '#3ddc5a', '#3f8cff', '#9b6bff'];
      for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, -Math.PI / 2 + i * TAU / 6, -Math.PI / 2 + (i + 1) * TAU / 6); g.closePath(); g.fillStyle = cols[i]; g.fill(); }
      const gl = g.createRadialGradient(-r * 0.4, -r * 0.5, 1, 0, 0, r * 1.2); gl.addColorStop(0, 'rgba(255,255,255,.55)'); gl.addColorStop(0.6, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(20,12,36,.3)');
      g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      ell(g, 0, 0, r, r, null, 2);
    } else {
      blob(g, 0, 0, r, r, L.c, 2);
    }
    if (type === 'sturm') {
      g.save(); g.beginPath(); g.arc(0, 0, r - 1, 0, TAU); g.clip();
      g.fillStyle = '#f4f7ff';
      for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * 7 - 3, -r); g.lineTo(i * 7 + 1, -r); g.lineTo(i * 7 + 5, r); g.lineTo(i * 7 + 1, r); g.closePath(); g.fill(); }
      g.restore();
      g.strokeStyle = '#ffe14d'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-3, -r + 3); g.lineTo(1, -2); g.lineTo(-2, 0); g.lineTo(3, r - 3); g.stroke();
      ell(g, 0, 0, r, r, null, 2);
    }
    if (type === 'weiss') { for (let i = 0; i < 6; i++) { const a = i * TAU / 6; poly(g, [Math.cos(a) * r, Math.sin(a) * r, Math.cos(a + 0.18) * (r + 3.5), Math.sin(a + 0.18) * (r + 3.5), Math.cos(a + 0.36) * r, Math.sin(a + 0.36) * r], '#dff4ff', 1); } }
    if (type === 'schwarz') glow(g, 0, 0, r * 1.4, '#7a4ad1', 0.25);
    if (type === 'eisen') {
      g.strokeStyle = rgba(INK, 0.45); g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-r, -2); g.lineTo(r, -2); g.moveTo(-r + 2, 4); g.lineTo(r - 2, 4); g.moveTo(-3, -r); g.lineTo(-3, r); g.stroke();
      rivets(g, [-r + 3, -2, r - 3, -2, -3, -r + 3, -3, r - 3, 5, 4, -8, 4], 1.1, '#e6e9f0');
    }
    if (type === 'stein') {
      g.fillStyle = rgba('#7a4a22', 0.5); for (const [x, y] of [[-5, -6], [6, 4], [-3, 7], [7, -6]]) { g.beginPath(); g.arc(x, y, 1.6, 0, TAU); g.fill(); }
      if (crack > 0) { g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-r + 3, -4); g.lineTo(-4, -1); g.lineTo(-6, 5); if (crack > 1) { g.moveTo(4, -r + 2); g.lineTo(2, -4); g.lineTo(8, 2); } if (crack > 2) { g.moveTo(-1, r - 2); g.lineTo(2, 4); g.lineTo(r - 3, 6); } g.stroke(); }
    }
    // Äquatorband mit Visier
    if (type !== 'prisma' && type !== 'sturm') {
      g.save(); g.beginPath(); g.arc(0, 0, r - 0.8, 0, TAU); g.clip();
      g.fillStyle = rgba(INK, 0.55); g.fillRect(-r, 1.2, r * 2, 2.6);
      g.restore();
    }
    // Augen (Visier)
    const eyeCol = L.eye || '#fff3a0';
    box(g, -r * 0.55, -r * 0.42, r * 1.1, r * 0.5, r * 0.25, '#1d1433', 1.1);
    ell(g, -r * 0.22, -r * 0.17, r * 0.14, r * 0.14, eyeCol, 0); ell(g, r * 0.24, -r * 0.17, r * 0.14, r * 0.14, eyeCol, 0);
    shine(g, -r * 0.45, -r * 0.62, r * 0.35, r * 0.18, 0.55);
    // Eigenschaften
    if (mods.indexOf('f') >= 0) {
      g.strokeStyle = '#4a536b'; g.lineWidth = 2.6;
      g.beginPath(); g.arc(0, 0, r - 1.3, -0.5, 0.5); g.stroke(); g.beginPath(); g.arc(0, 0, r - 1.3, Math.PI - 0.5, Math.PI + 0.5); g.stroke();
      rivets(g, [r - 2, 0, -r + 2, 0, (r - 2) * 0.88, -(r - 2) * 0.47, -(r - 2) * 0.88, (r - 2) * 0.47], 1.2, '#e6e9f0');
    }
    if (mods.indexOf('r') >= 0) {
      g.save(); g.translate(r * 0.62, r * 0.55);
      ell(g, 0, 0, 4.4, 4.4, '#3ddc84', 1.2);
      g.fillStyle = '#ffffff'; g.fillRect(-2.6, -0.8, 5.2, 1.6); g.fillRect(-0.8, -2.6, 1.6, 5.2);
      g.restore();
      poly(g, [0, -r - 1, -4, -r - 6, 1, -r - 3], '#3ddc84', 1);
    }
    if (mods.indexOf('c') >= 0) {
      g.save(); g.beginPath(); g.arc(0, 0, r - 1, 0, TAU); g.clip();
      g.globalAlpha = 0.8;
      for (const [x, y, s, col] of [[-5, -6, 5, '#3f6a2a'], [5, 3, 6, '#6b5a2a'], [-6, 6, 4.6, '#2f5a2a'], [6, -7, 4, '#7a8a3a'], [0, 9, 3.6, '#4f3a1a']]) { g.fillStyle = col; g.beginPath(); g.ellipse(x * r / 12, y * r / 12, s * r / 12, s * 0.7 * r / 12, x * 0.1, 0, TAU); g.fill(); }
      g.restore();
    }
  }

  const BOSS_LOOK = {
    zepp:     { hull: '#3a3f5c', stripe: '#e8473a', L: 64, H: 30 },
    kreuzer:  { hull: '#9c2f3a', stripe: '#3a3346', L: 84, H: 40 },
    jaeger:   { hull: '#4b2f6e', stripe: '#c86bff', L: 60, H: 24 },
    koloss:   { hull: '#2f5b4a', stripe: '#ffd23f', L: 112, H: 54 },
    schmiede: { hull: '#5a3a2a', stripe: '#ff8f3d', L: 128, H: 66 }
  };
  function bossShape(g, type, mods, frame, dmgLv) {
    const B = BOSS_LOOK[type];
    const L = B.L, H = B.H;
    const fort = mods.indexOf('f') >= 0;
    // Leitwerk hinten
    poly(g, [-L / 2 + 6, 0, -L / 2 - 10, -H * 0.55, -L / 2 - 6, 0, -L / 2 - 10, H * 0.55], dk(B.hull, 0.2), 1.8);
    poly(g, [-L / 2 + 4, -2, -L / 2 - 8, 0, -L / 2 + 4, 2], B.stripe, 1.2);
    // Rumpf
    g.beginPath(); g.ellipse(0, 0, L / 2, H / 2, 0, 0, TAU);
    const gr = g.createLinearGradient(0, -H / 2, 0, H / 2); gr.addColorStop(0, lt(B.hull, 0.3)); gr.addColorStop(0.5, B.hull); gr.addColorStop(1, dk(B.hull, 0.35));
    g.fillStyle = gr; g.fill(); ink(g, 2.4); g.stroke();
    g.save(); g.beginPath(); g.ellipse(0, 0, L / 2 - 1, H / 2 - 1, 0, 0, TAU); g.clip();
    g.fillStyle = B.stripe; g.fillRect(-L * 0.15, -H / 2, L * 0.07, H); g.fillRect(L * 0.12, -H / 2, L * 0.07, H);
    g.strokeStyle = rgba(INK, 0.3); g.lineWidth = 1.2; for (let i = -2; i <= 2; i++) { g.beginPath(); g.ellipse(0, i * H * 0.16, L / 2, H * 0.06, 0, 0, TAU); g.stroke(); }
    if (type === 'jaeger') { g.globalAlpha = 0.35; for (let i = 0; i < 5; i++) { g.fillStyle = '#7a5aa8'; g.beginPath(); g.ellipse(-L * 0.3 + i * L * 0.15, (i % 2 ? 1 : -1) * H * 0.15, 6, 4, 0, 0, TAU); g.fill(); } g.globalAlpha = 1; }
    if (dmgLv > 0) { g.strokeStyle = INK; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-L * 0.3, -H * 0.3); g.lineTo(-L * 0.2, -H * 0.05); g.lineTo(-L * 0.26, H * 0.12); if (dmgLv > 1) { g.moveTo(L * 0.2, H * 0.3); g.lineTo(L * 0.1, H * 0.08); g.lineTo(L * 0.18, -H * 0.1); } if (dmgLv > 2) { g.moveTo(0, -H * 0.4); g.lineTo(-L * 0.04, 0); } g.stroke(); }
    g.restore();
    shine(g, -L * 0.15, -H * 0.28, L * 0.25, H * 0.08, 0.4);
    // Panzerplatten (verstärkt)
    if (fort) { for (const x of [-L * 0.32, 0, L * 0.32]) { box(g, x - 4, -H / 2 - 2, 8, H + 4, 3, '#6b7385', 1.4); rivets(g, [x, -H / 2 + 2, x, H / 2 - 2], 1.2, '#e6e9f0'); } }
    // Bug mit Auge
    ell(g, L / 2 - H * 0.28, -H * 0.06, H * 0.2, H * 0.17, '#1d1433', 1.6);
    glow(g, L / 2 - H * 0.26, -H * 0.06, H * 0.26, '#ff4d5e', 0.75);
    ell(g, L / 2 - H * 0.24, -H * 0.06, H * 0.08, H * 0.08, '#ffd0d0', 0);
    // Gondel & Propeller
    box(g, -L * 0.18, H / 2 - 4, L * 0.3, H * 0.22, 3, '#3a3346', 1.6);
    for (const s of [-1, 1]) {
      const py = s * (H / 2 + 2);
      box(g, -L * 0.42, py - 3, 10, 6, 2, '#5a6278', 1.3);
      const pw = [7, 2.5][frame % 2];
      ell(g, -L * 0.42 - 2, py, 1.8, pw, '#c0c6d6', 1);
    }
    if (type === 'schmiede') {
      for (const x of [-L * 0.2, 0, L * 0.2]) { box(g, x - 5, -H / 2 - 16, 10, 18, 2, '#3a3346', 1.6); glow(g, x, -H / 2 - 18, 8, '#ff8f3d', 0.6); }
      ell(g, 0, 0, H * 0.22, H * 0.22, '#ff8f3d', 1.8); ell(g, 0, 0, H * 0.12, H * 0.12, '#fff3a0', 0);
    }
    if (type === 'koloss') { for (const x of [-L * 0.25, L * 0.05]) box(g, x - 5, -H / 2 - 8, 14, 9, 3, '#ffd23f', 1.4); }
  }

  function enemyKey(e) { return (e.camo ? 'c' : '') + (e.regen ? 'r' : '') + (e.fortEff ? 'f' : ''); }
  function enemySprite(type, mods, frame, crack) {
    const E = root.SkyEnemies.ENEMIES[type];
    if (E.boss) {
      const B = BOSS_LOOK[type];
      const w = B.L + 40, h = B.H + 50;
      return sprite('b:' + type + mods + frame + ':' + crack, w, h, w / 2, h / 2, g => bossShape(g, type, mods, frame, crack));
    }
    const r = E.r, s = (r + 10) * 2;
    return sprite('e:' + type + mods + frame + ':' + crack, s, s + 6, s / 2, s / 2 + 4, g => capsule(g, type, mods, frame, crack));
  }
  function enemyPortrait(type, size, mods) {
    size = size || 64; mods = mods || '';
    const key = 'ep:' + type + size + mods;
    if (portraits.has(key)) return portraits.get(key);
    if (typeof document === 'undefined') return '';
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d');
    const E = root.SkyEnemies.ENEMIES[type];
    const ext = E.boss ? BOSS_LOOK[type].L + 26 : (E.r + 8) * 2.1;
    const k = size / ext;
    g.translate(size / 2, size / 2 + (E.boss ? 0 : 2)); g.scale(k, k);
    if (E.boss) bossShape(g, type, mods, 0, 0); else capsule(g, type, mods, 0, 0);
    const url = cv.toDataURL('image/png');
    portraits.set(key, url);
    return url;
  }

  /* ========================================================== EINHEITEN == */
  function drawSentry(g, kind, aim, life) {
    const col = kind === 'boom' ? '#c4362a' : kind === 'mega' ? GOLD : kind === 'heavy' ? '#5a6278' : '#ffb02e';
    ell(g, 0, 2, 10, 4.4, '#5a6278', 1.6);
    g.strokeStyle = INK; g.lineWidth = 1.6; for (const x of [-7, 0, 7]) { g.beginPath(); g.moveTo(0, -4); g.lineTo(x, 3); g.stroke(); }
    g.save(); g.translate(0, -7); g.rotate(aim || 0);
    box(g, -4, -3.4, kind === 'boom' ? 13 : 15, 6.8, 2, col, 1.5);
    g.restore();
    blob(g, 0, -7, 5.4, 4.6, '#9aa3b5', 1.6);
    ell(g, 1.5, -8, 1.4, 1.4, '#7fe3ff', 0);
    if (life != null && life < 0.25) { g.save(); g.globalAlpha = 0.6; ell(g, 0, -14, 3, 2, '#6b6378', 0); g.restore(); }
  }
  function drawSpikes(g, kind, frac) {
    const col = kind === 'mega' ? GOLD : kind === 'mine' ? '#c4362a' : '#c0c6d6';
    const n = Math.max(2, Math.round(7 * frac));
    ell(g, 0, 1, 11, 4.4, 'rgba(0,0,0,.2)', 0);
    if (kind !== 'spikes') { blob(g, 0, -2, 7, 4, '#3a3346', 1.4); ell(g, 0, -4, 2, 1.4, col, 0); }
    for (let i = 0; i < n; i++) { const a = i * TAU / 7, x = Math.cos(a) * 7, y = Math.sin(a) * 3; poly(g, [x - 2, y, x, y - 7, x + 2, y], col, 1); }
  }
  function drawPhoenix(g, t, big) {
    const s = big ? 1.3 : 1;
    g.save(); g.scale(s, s);
    glow(g, 0, 0, 22, '#ff8f3d', 0.55);
    const f = Math.sin(t * 14) * 6;
    poly(g, [0, 0, -18, -8 - f, -12, 0, -18, 6 + f], '#ff6b2d', 1.4);
    poly(g, [0, 0, 18, -8 - f, 12, 0, 18, 6 + f], '#ff6b2d', 1.4);
    blob(g, 0, 0, 6, 8, '#ffb02e', 1.6);
    ell(g, 0, -7, 4, 4, '#ffd23f', 1.4); ell(g, 1.2, -7.5, 1, 1, INK, 0);
    poly(g, [-2, 7, 0, 16, 2, 7], '#ff4d5e', 1.1);
    g.restore();
  }

  /* ========================================================== KULISSE ==== */
  const DECO = {
    tree(g) { ell(g, 0, 2, 12, 4.4, 'rgba(0,0,0,.18)', 0); box(g, -3, -14, 6, 15, 2, '#8a5a3a', 1.6); blob(g, 0, -22, 13, 11, '#4fae4c', 2); blob(g, -6, -26, 8, 7, '#6fca5c', 1.6); blob(g, 6, -28, 7, 6, '#7fd36a', 1.6); shine(g, -4, -30, 4, 2, 0.35); },
    pine(g) { ell(g, 0, 2, 10, 3.6, 'rgba(0,0,0,.15)', 0); box(g, -2, -8, 4, 9, 1, '#6b4532', 1.4); poly(g, [0, -36, 11, -16, 6, -16, 13, -4, -13, -4, -6, -16, -11, -16], '#3f7f6b', 1.8); poly(g, [0, -36, 5, -26, -5, -26], '#ffffff', 1.2); poly(g, [-9, -16, 9, -16, 7, -13, -7, -13], '#f4f8ff', 0); },
    flowers(g) { for (const [x, y, c] of [[-6, 0, '#ff5fa2'], [2, -3, '#ffd23f'], [7, 2, '#ffffff'], [-1, 4, '#9b6bff']]) { ell(g, x, y, 2.4, 2, c, 1); ell(g, x, y, 0.9, 0.9, '#ffb02e', 0); } },
    rock(g) { ell(g, 0, 2, 13, 4, 'rgba(0,0,0,.18)', 0); poly(g, [-12, 2, -9, -8, -2, -12, 8, -9, 12, 2], '#9a93ad', 1.8); poly(g, [-9, -8, -2, -12, 0, -4, -6, -2], '#c4bdd6', 0); },
    icerock(g) { ell(g, 0, 2, 13, 4, 'rgba(0,0,0,.15)', 0); poly(g, [-12, 2, -8, -10, 0, -16, 9, -9, 12, 2], '#bcd8f5', 1.8); poly(g, [-8, -10, 0, -16, 1, -4], '#ffffff', 0); },
    crystal(g, s, t) { glow(g, 0, -14, 22 + Math.sin((t || 0) * 2) * 3, '#d07dff', 0.3); poly(g, [-8, 2, -10, -16, -4, -30, 2, -14, 0, 2], '#c48bff', 1.8); poly(g, [0, 2, 3, -22, 8, -32, 12, -14, 9, 2], '#7fe3ff', 1.8); poly(g, [-4, -30, -2, -18, -6, -14], '#f3e0ff', 0); },
    waterfall() { /* animiert im Renderer */ },
    icefall() { /* animiert im Renderer */ }
  };
  function drawDeco(g, d, t) {
    const f = DECO[d.t]; if (!f) return;
    g.save(); g.translate(d.x, d.y); const s = d.s || 1; g.scale(s, s); f(g, s, t); g.restore();
  }
  /* Festung (Ziel) */
  function drawCore(g, t, hurt) {
    ell(g, 0, 4, 34, 12, 'rgba(0,0,0,.22)', 0);
    box(g, -26, -22, 52, 26, 4, '#e9e1f7', 2.2);
    for (let i = -24; i <= 18; i += 9) box(g, i, -28, 6, 7, 1, '#e9e1f7', 1.6);
    box(g, -8, -10, 16, 14, 7, '#8a5a3a', 1.6);
    box(g, -14, -54, 28, 34, 4, '#f6f0ff', 2.2);
    poly(g, [-17, -54, 0, -76, 17, -54], '#3fa7ff', 2.2);
    const pulse = 0.5 + Math.sin(t * 2.4) * 0.5;
    const col = hurt > 0 ? '#ff4d5e' : '#ffd23f';
    glow(g, 0, -40, 26 + pulse * 6, col, 0.55);
    poly(g, [0, -50, 6, -40, 0, -30, -6, -40], col, 1.6); poly(g, [0, -50, 2, -40, 0, -30], '#ffffff', 0);
    poly(g, [0, -76, 0, -90, 12, -86, 0, -82], '#ff5fa2', 1.4);
    g.strokeStyle = INK; g.lineWidth = 1.4; g.beginPath(); g.moveTo(0, -76); g.lineTo(0, -91); g.stroke();
  }
  /* Portal der Rußflotte (Startpunkt der Strecke) */
  function drawPortal(g, t) {
    g.save();
    for (let i = 0; i < 3; i++) {
      g.rotate(t * (1.2 + i * 0.4));
      g.beginPath(); g.ellipse(0, 0, 26 - i * 7, 18 - i * 5, 0, 0, TAU * 0.78);
      g.strokeStyle = i % 2 ? '#ff6b3d' : '#3a3346'; g.lineWidth = 5 - i; g.stroke();
    }
    g.restore();
    glow(g, 0, 0, 30, '#ff4d5e', 0.45);
  }

  /* ========================================================== PROJEKTILE == */
  function drawProj(g, p, t) {
    switch (p.kind) {
      case 'spear': case 'spearIron': case 'spearStorm': case 'spearSky': {
        const tip = p.kind === 'spearSky' ? GOLD : p.kind === 'spearStorm' ? '#7fe3ff' : p.kind === 'spearIron' ? '#4a536b' : '#d9dfe9';
        if (p.kind !== 'spear' && p.kind !== 'spearIron') glow(g, 4, 0, 10, tip, 0.6);
        inkLine(g, -14, 0, 6, 0, p.kind === 'spearSky' ? '#f4e2b0' : '#9a643d', 1.8);
        poly(g, [6, -3, 13, 0, 6, 3], tip, 1.1);
        break;
      }
      case 'arrow': case 'arrowFire': case 'arrowPhoenix': {
        const fire = p.kind !== 'arrow';
        if (fire) glow(g, 4, 0, p.kind === 'arrowPhoenix' ? 14 : 8, '#ff8f3d', 0.75);
        inkLine(g, -10, 0, 6, 0, '#e8d6b0', 1.1);
        poly(g, [6, -2.2, 10, 0, 6, 2.2], fire ? '#ffb02e' : '#c0c6d6', 1);
        poly(g, [-10, 0, -13, -3, -8, 0, -13, 3], '#ff5fa2', 0.8);
        break;
      }
      case 'shuriken': g.save(); g.rotate(t * 20); poly(g, [0, -5, 1.4, -1.4, 5, 0, 1.4, 1.4, 0, 5, -1.4, 1.4, -5, 0, -1.4, -1.4], '#c0c6d6', 1); g.restore(); break;
      case 'nail': box(g, -4, -1.2, 8, 2.4, 1, '#c0c6d6', 0.9); break;
      case 'boomerang': case 'boomSaw': case 'boomFire': case 'boomGold': case 'boomSteel': boomShape(g, p.kind, 1.15, t * 16); break;
      case 'thorn': poly(g, [-5, -1.6, 6, 0, -5, 1.6], '#7fd36a', 0.9); line(g, -5, 0, 1, 0, '#3f8a5a', 1); break;
      case 'glue': { const w = 1 + Math.sin(t * 20 + p.x) * 0.12; ell(g, 0, 0, 5 * w, 4.4 / w, '#e6d86a', 1.2); ell(g, -1.4, -1.4, 1.6, 1.2, '#ffffff', 0); ell(g, -6, 0.6, 2, 1.6, '#e6d86a', 0.8); break; }
      case 'gearBolt': gearShape(g, 0, 0, 4.6, 8, t * 14, '#d9a441'); glow(g, 0, 0, 7, '#7fe3ff', 0.4); break;
      case 'pellet': inkLine(g, -3, 0, 3, 0, '#ffd23f', 1.4); break;
      case 'laser': line(g, -10, 0, 6, 0, '#7fe3ff', 4); line(g, -10, 0, 6, 0, '#ffffff', 1.6); break;
      case 'orb': case 'orbGold': { const c = p.kind === 'orbGold' ? GOLD : '#d9a8ff'; glow(g, 0, 0, 9, c, 0.8); ell(g, 0, 0, 3.6, 3.6, '#ffffff', 1); break; }
      case 'fireball': glow(g, 0, 0, 10, '#ff8f3d', 0.85); ell(g, 0, 0, 4, 4, '#ffd23f', 1); break;
      case 'potion': g.save(); g.rotate(t * 10); ell(g, 0, 0, 4.4, 4.8, '#9be15d', 1.3); box(g, -1.4, -7, 2.8, 3, 0.8, '#c0c6d6', 1); g.restore(); break;
      case 'rocket': g.save(); g.globalAlpha = 0.5; ell(g, -9, 0, 5, 2.6, '#c0c6d6', 0); g.restore(); box(g, -5, -2, 10, 4, 2, '#ff4d5e', 1.1); glow(g, -6, 0, 5, '#ffb02e', 0.8); break;
      case 'rivet': box(g, -3, -1.6, 6, 3.2, 1, '#c0c6d6', 1); break;
      case 'shell': ell(g, 0, 0, 3.6, 3.6, '#3a3346', 1.2); break;
      case 'bomb': default: ell(g, 0, 0, 4.6, 4.6, '#3a3346', 1.4); ell(g, 2.6, -2.6, 1.6, 1.6, '#ffb02e', 0);
    }
  }

  /* ========================================================== ICONS ======= */
  /* Upgrade-Symbole: Glyphe auf Pfadfarbe, Stufe als Punkte */
  const GLYPH = {
    timer(g) { ell(g, 0, 1, 8, 8, '#ffffff', 1.6); inkLine(g, 0, 1, 0, -5, INK, 1.6); inkLine(g, 0, 1, 4, 3, INK, 1.6); inkLine(g, -2, -9, 2, -9, INK, 2); },
    spear(g) { inkLine(g, -8, 8, 6, -6, '#f4e2b0', 2); poly(g, [6, -6, 9, -9, 4, -9], '#ffffff', 1.2); poly(g, [4, -10, 10, -10, 10, -4], '#ffffff', 1.2); },
    blade(g) { poly(g, [-2, 9, -2, -6, 0, -10, 2, -6, 2, 9], '#ffffff', 1.4); inkLine(g, -5, 4, 5, 4, '#ffd23f', 1.6); },
    armor(g) { poly(g, [0, -9, 8, -6, 7, 3, 0, 9, -7, 3, -8, -6], '#c0c6d6', 1.5); g.strokeStyle = INK; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-3, -6); g.lineTo(1, -1); g.lineTo(-2, 2); g.lineTo(2, 7); g.stroke(); },
    storm(g) { poly(g, [2, -10, -6, 1, -1, 1, -3, 10, 6, -2, 1, -2], '#ffe14d', 1.4); },
    bolt(g) { poly(g, [2, -10, -6, 1, -1, 1, -3, 10, 6, -2, 1, -2], '#7fe3ff', 1.4); },
    crown(g) { poly(g, [-9, 6, -9, -5, -4, 0, 0, -8, 4, 0, 9, -5, 9, 6], '#ffd23f', 1.5); ell(g, 0, 2, 1.6, 1.6, '#ff4d5e', 0); },
    speed(g) { for (const x of [-6, 0]) poly(g, [x - 2, -7, x + 5, 0, x - 2, 7, x + 1, 0], '#ffffff', 1.3); },
    hands(g) { ell(g, -3, 1, 5, 6, '#f5d1a0', 1.4); ell(g, 4, -1, 5, 6, '#f5d1a0', 1.4); },
    fan(g) { for (const a of [-0.6, 0, 0.6]) { g.save(); g.rotate(a); inkLine(g, 0, 8, 0, -6, '#f4e2b0', 1.4); poly(g, [-2, -6, 0, -10, 2, -6], '#ffffff', 1); g.restore(); } },
    rain(g) { for (const x of [-6, 0, 6]) { inkLine(g, x, -9, x - 2, 4, '#f4e2b0', 1.2); poly(g, [x - 4, 4, x - 2, 9, x, 4], '#ffffff', 1); } },
    swords(g) { for (const a of [-0.7, 0.7]) { g.save(); g.rotate(a); poly(g, [-1.5, 8, -1.5, -7, 0, -10, 1.5, -7, 1.5, 8], '#ffffff', 1.2); inkLine(g, -4, 5, 4, 5, '#ffd23f', 1.2); g.restore(); } },
    range(g) { for (const r of [3, 6, 9]) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.strokeStyle = '#ffffff'; g.lineWidth = 1.6; g.stroke(); } ell(g, 0, 0, 1.6, 1.6, '#ffffff', 0); },
    eye(g) { g.beginPath(); g.moveTo(-10, 0); g.quadraticCurveTo(0, -9, 10, 0); g.quadraticCurveTo(0, 9, -10, 0); g.fillStyle = '#ffffff'; g.fill(); ink(g, 1.4); g.stroke(); ell(g, 0, 0, 3.6, 3.6, '#2ee6c9', 1.2); ell(g, 0, 0, 1.4, 1.4, INK, 0); },
    pierce(g) { inkLine(g, -10, 0, 8, 0, '#ffffff', 1.6); poly(g, [8, -3, 11, 0, 8, 3], '#ffffff', 1); for (const x of [-4, 2]) ell(g, x, 0, 3, 4.5, 'rgba(255,75,75,.8)', 1.2); },
    chain(g) { for (const [x, y] of [[-5, 3], [0, -1], [5, -5]]) { g.beginPath(); g.ellipse(x, y, 4, 2.6, -0.7, 0, TAU); g.strokeStyle = INK; g.lineWidth = 3.4; g.stroke(); g.strokeStyle = '#c0c6d6'; g.lineWidth = 1.6; g.stroke(); } },
    fire(g) { poly(g, [0, -10, 6, -2, 4, 7, 0, 9, -4, 7, -6, -2, -2, -4], '#ff6b2d', 1.4); poly(g, [0, -3, 3, 2, 0, 7, -3, 2], '#ffd23f', 0); },
    flame(g) { poly(g, [-6, 9, -8, -1, -3, -10, 0, -3, 3, -9, 8, 0, 6, 9], '#ff8f3d', 1.4); poly(g, [-3, 9, -2, 2, 0, 5, 2, 1, 3, 9], '#ffd23f', 0); },
    phoenix(g) { poly(g, [0, 3, -10, -6, -5, 2, -9, 8, 0, 6, 9, 8, 5, 2, 10, -6], '#ff6b2d', 1.3); ell(g, 0, -3, 3.4, 3.4, '#ffd23f', 1.2); },
    arrow(g) { inkLine(g, -9, 9, 6, -6, '#e8d6b0', 1.4); poly(g, [5, -9, 10, -10, 9, -5], '#c0c6d6', 1.2); poly(g, [-9, 9, -10, 4, -7, 7, -4, 10], '#ff5fa2', 1); },
    bow(g) { g.beginPath(); g.moveTo(-3, -10); g.quadraticCurveTo(9, 0, -3, 10); g.strokeStyle = INK; g.lineWidth = 4; g.stroke(); g.strokeStyle = '#c98c52'; g.lineWidth = 2.2; g.stroke(); line(g, -3, -10, -3, 10, '#ffffff', 1); inkLine(g, -6, 0, 8, 0, '#e8d6b0', 1); },
    target(g) { for (const [r, c] of [[9, '#ffffff'], [6, '#ff4d5e'], [3, '#ffffff']]) ell(g, 0, 0, r, r, c, 1.2); ell(g, 0, 0, 1.2, 1.2, '#ff4d5e', 0); },
    shuriken(g) { poly(g, [0, -10, 2.5, -2.5, 10, 0, 2.5, 2.5, 0, 10, -2.5, 2.5, -10, 0, -2.5, -2.5], '#c0c6d6', 1.4); ell(g, 0, 0, 1.6, 1.6, INK, 0); },
    smoke(g) { for (const [x, y, r] of [[-4, 2, 5], [3, 0, 6], [0, -5, 4.5]]) ell(g, x, y, r, r, '#d9d2e6', 1.3); },
    bomb(g) { ell(g, -1, 2, 7, 7, '#3a3346', 1.5); inkLine(g, 3, -4, 6, -8, '#c79c63', 1.2); sparkle(g, 7, -9, 3, '#ffd23f'); shine(g, -3, -1, 2, 1.4, 0.6); },
    cluster(g) { for (const [x, y] of [[-5, -4], [5, -4], [0, 4], [-6, 5], [6, 5]]) ell(g, x, y, 3, 3, '#3a3346', 1.1); },
    rocket(g) { g.save(); g.rotate(-0.8); box(g, -8, -3, 14, 6, 3, '#ff4d5e', 1.3); poly(g, [6, -3, 10, 0, 6, 3], '#ffffff', 1); glow(g, -10, 0, 5, '#ffb02e', 0.9); g.restore(); },
    shock(g) { ell(g, 0, 0, 8, 8, null, 0); for (let i = 0; i < 3; i++) { const a = i * TAU / 3; sparkle(g, Math.cos(a) * 5, Math.sin(a) * 5, 4, '#ffe14d'); } },
    lens(g) { ell(g, -1, -1, 6, 6, 'rgba(191,243,255,.8)', 1.6); inkLine(g, 4, 4, 9, 9, '#8a5a3a', 1.8); },
    laser(g) { line(g, -10, 0, 10, 0, '#7fe3ff', 5); line(g, -10, 0, 10, 0, '#ffffff', 2); },
    beam(g) { line(g, -10, 6, 10, -6, '#ffd23f', 6); line(g, -10, 6, 10, -6, '#ffffff', 2.4); },
    gear(g) { g.save(); for (let i = 0; i < 8; i++) { g.rotate(TAU / 8); box(g, -2, -10, 4, 4, 1, '#c0c6d6', 1); } g.restore(); ell(g, 0, 0, 7, 7, '#c0c6d6', 1.4); ell(g, 0, 0, 2.6, 2.6, '#5a6278', 1.1); },
    turret(g) { ell(g, 0, 6, 7, 3, '#5a6278', 1.3); box(g, -5, -4, 10, 9, 3, '#9aa3b5', 1.3); box(g, 2, -3, 9, 4, 1, '#ffb02e', 1.1); },
    nail(g) { poly(g, [-8, -2, 6, -1, 10, 0, 6, 1, -8, 2], '#c0c6d6', 1.2); box(g, -10, -4, 3, 8, 1, '#9aa3b5', 1); },
    spikes(g) { for (const x of [-7, -2, 3, 8]) poly(g, [x - 3, 6, x, -6, x + 3, 6], '#c0c6d6', 1.1); },
    mine(g) { ell(g, 0, 2, 9, 5, '#3a3346', 1.4); ell(g, 0, -1, 3, 2, '#ff4d5e', 1); for (const x of [-6, 6]) poly(g, [x - 2, 0, x, -5, x + 2, 0], '#c0c6d6', 1); },
    wrench(g) { g.save(); g.rotate(-0.8); box(g, -2, -3, 4, 14, 1.5, '#c0c6d6', 1.2); g.beginPath(); g.arc(0, -6, 5, 0, TAU); g.fillStyle = '#c0c6d6'; g.fill(); ink(g, 1.2); g.stroke(); g.fillStyle = '#5a6278'; g.fillRect(-1.6, -12, 3.2, 6); g.restore(); },
    radar(g) { g.beginPath(); g.ellipse(0, 0, 9, 4, -0.5, 0, Math.PI); g.fillStyle = '#c0c6d6'; g.fill(); ink(g, 1.3); g.stroke(); inkLine(g, 0, 0, 3, -8, '#c0c6d6', 1); ell(g, 3, -9, 1.6, 1.6, '#ff4d5e', 1); },
    ice(g) { poly(g, [0, -10, 4, -2, 10, 0, 4, 2, 0, 10, -4, 2, -10, 0, -4, -2], '#e6fbff', 1.3); },
    snow(g) { for (let i = 0; i < 3; i++) { g.save(); g.rotate(i * Math.PI / 3); inkLine(g, 0, -9, 0, 9, '#ffffff', 1.6); g.restore(); } ell(g, 0, 0, 2, 2, '#bff3ff', 1); },
    potion(g) { ell(g, 0, 3, 6.5, 6.5, '#ff5fa2', 1.4); box(g, -2, -8, 4, 6, 1, '#c0c6d6', 1.1); shine(g, -2, 1, 2, 1.4, 0.7); },
    flask(g) { poly(g, [-2, -9, 2, -9, 2, -3, 8, 8, -8, 8, -2, -3], '#9be15d', 1.4); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(-2, -9, 4, 5); },
    acid(g) { for (const [x, y, r] of [[-3, 3, 5], [4, 0, 4], [0, -6, 3]]) ell(g, x, y, r, r, '#9be15d', 1.2); },
    coin(g) { ell(g, 0, 0, 8, 8, '#ffd23f', 1.5); ell(g, 0, 0, 5, 5, '#ffe9a0', 0); g.fillStyle = '#b98a1f'; g.font = 'bold 9px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, 0.5); },
    bag(g) { ell(g, 0, 3, 8, 7, '#c79c63', 1.5); poly(g, [-4, -4, 0, -9, 4, -4], '#c79c63', 1.3); g.fillStyle = '#5a3d2a'; g.font = 'bold 8px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, 3.5); },
    bank(g) { poly(g, [-10, -3, 0, -10, 10, -3], '#ffffff', 1.3); for (const x of [-7, -2, 3, 8]) box(g, x - 1.5, -3, 3, 9, 0.5, '#ffffff', 1); box(g, -10, 6, 20, 3, 0.5, '#ffffff', 1); },
    chart(g) { for (const [x, h] of [[-7, 6], [-2, 10], [3, 14]]) box(g, x - 2, 8 - h, 4, h, 1, '#ffffff', 1.1); inkLine(g, -8, -1, 8, -9, '#ffd23f', 1.4); },
    gem(g) { poly(g, [-7, -3, -3, -8, 3, -8, 7, -3, 0, 9], '#7fe3ff', 1.4); poly(g, [-7, -3, 7, -3, 0, 9], '#bff3ff', 0); },
    drum(g) { ell(g, 0, 4, 9, 4, '#c4362a', 1.4); g.fillStyle = '#c4362a'; g.fillRect(-9, -3, 18, 7); ell(g, 0, -3, 9, 4, '#f4efe6', 1.4); inkLine(g, -6, -10, 0, -4, '#f4efe6', 1); },
    flag(g) { inkLine(g, -6, 10, -6, -10, '#8a5a3a', 1.4); poly(g, [-6, -10, 9, -6, -6, -1], '#e8473a', 1.3); },
    shield(g) { poly(g, [0, -10, 8, -6, 7, 3, 0, 10, -7, 3, -8, -6], '#3fa7ff', 1.5); star(g, 0, 0, 3.6, '#ffd23f'); },
    wind(g) { for (const [y, l] of [[-5, 14], [0, 18], [5, 12]]) { g.beginPath(); g.moveTo(-9, y); g.lineTo(-9 + l * 0.8, y); g.quadraticCurveTo(-9 + l, y, -9 + l, y - 3); g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.stroke(); } },
    tornado(g) { for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(i * 1.2, -7 + i * 5, 9 - i * 2, 2.6, 0, 0, TAU); g.strokeStyle = '#ffffff'; g.lineWidth = 1.8; g.stroke(); } },
    cloud(g) { for (const [x, y, r] of [[-5, 2, 5], [3, 2, 5.5], [0, -3, 5]]) ell(g, x, y, r, r, '#e6f4ff', 0); ell(g, 0, 1, 10, 6, null, 1.3); },
    moon(g) { g.beginPath(); g.arc(0, 0, 8, 0.6, TAU - 0.6); g.arc(4, 0, 6, TAU - 0.9, 0.9, true); g.fillStyle = '#fff3a0'; g.fill(); ink(g, 1.3); g.stroke(); },
    ghost(g) { g.beginPath(); g.arc(0, -2, 7, Math.PI, 0); g.lineTo(7, 8); g.lineTo(3, 5); g.lineTo(0, 8); g.lineTo(-3, 5); g.lineTo(-7, 8); g.closePath(); g.fillStyle = '#e6f4ff'; g.fill(); ink(g, 1.3); g.stroke(); ell(g, -2.5, -2, 1.3, 1.6, INK, 0); ell(g, 2.5, -2, 1.3, 1.6, INK, 0); },
    clone(g) { g.save(); g.globalAlpha = 0.5; ell(g, -3, 0, 6, 8, '#4a3596', 0); g.restore(); ell(g, 3, 0, 6, 8, '#283052', 1.3); ell(g, 4, -2, 3, 1.2, '#ffffff', 0); },
    dragon(g) { poly(g, [-9, 4, -2, -6, 5, -6, 10, -1, 4, 0, 6, 5, -2, 2], '#3ddc84', 1.3); poly(g, [10, -1, 14, -3, 14, 1], '#ff8f3d', 0); ell(g, 3, -4, 1, 1, INK, 0); },
    sparkle(g) { sparkle(g, 0, 0, 9, '#ffffff'); sparkle(g, 6, -6, 3, '#ffd23f'); },
    star(g) { star(g, 0, 0, 9, '#ffffff'); },
    users(g) { ell(g, -4, -2, 3.4, 3.4, '#ffffff', 1.2); ell(g, 4, -3, 3.4, 3.4, '#ffffff', 1.2); ell(g, -4, 6, 6, 3.6, '#ffffff', 1.2); ell(g, 4, 5, 6, 3.6, '#ffffff', 1.2); },
    leaf(g) { g.beginPath(); g.moveTo(-8, 8); g.quadraticCurveTo(-8, -8, 8, -8); g.quadraticCurveTo(8, 8, -8, 8); g.fillStyle = '#ffffff'; g.fill(); ink(g, 1.3); g.stroke(); }
  };
  const icons = new Map();
  function upgradeIcon(key, color, level, size) {
    size = size || 64;
    const ck = key + color + level + size;
    if (icons.has(ck)) return icons.get(ck);
    if (typeof document === 'undefined') return '';
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d');
    g.scale(size / 32, size / 32); g.translate(16, 16);
    const gr = g.createRadialGradient(-4, -5, 2, 0, 0, 16);
    gr.addColorStop(0, lt(color, 0.35)); gr.addColorStop(1, dk(color, 0.25));
    g.beginPath(); g.arc(0, 0, 14.5, 0, TAU); g.fillStyle = gr; g.fill(); ink(g, 1.6); g.stroke();
    g.save(); g.translate(0, -1); g.scale(0.92, 0.92); (GLYPH[key] || GLYPH.star)(g); g.restore();
    if (level) { for (let i = 0; i < level; i++) { const a = Math.PI / 2 + (i - (level - 1) / 2) * 0.32; ell(g, Math.cos(a) * 12.6, Math.sin(a) * 12.6, 1.6, 1.6, level >= 5 ? GOLD : '#ffffff', 0.8); } }
    const url = cv.toDataURL('image/png');
    icons.set(ck, url);
    return url;
  }

  const api = {
    setScale, sprite, blit, drawTower, portrait, enemySprite, enemyPortrait, enemyKey, upgradeIcon,
    drawSentry, drawSpikes, drawPhoenix, drawDeco, drawCore, drawPortal, drawProj, DECO,
    glow, ell, blob, box, poly, star, sparkle, grad, rr, mix, lt, dk, rgba, line, INK, PATH_COL, GOLD, BOSS_LOOK, heroStage, gearShape, boomShape
  };
  root.SkyArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
