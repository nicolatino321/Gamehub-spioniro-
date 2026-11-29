/**
 * world.js – One in a Million: vertikale 2D-Spielwelt (window.OiamWorld). Bewusst schlicht: Himmel, Erdoberfläche,
 * Erdschichten mit fließenden Farbübergängen, wenige Steinchen, Tiefenskala rechts, Tiefenmarken am Rand.
 *
 * Ebenen: <canvas> (Hintergrund, Skala, Spielermarken) + DOM-Weltebene (Fragekarte, Stufenlinien, das eingegebene Wort,
 * gelandete Antworten). Die DOM-Ebene wird per translate3d verschoben – Kamera und Wort bewegen sich so ohne Neuaufbau.
 * Maßstab: ppm Pixel je Meter (abhängig von der Bildschirmhöhe). Die Kamera zeigt die Tiefe `cam` auf Höhe ANCHOR.
 *
 *   const w = OiamWorld.create(canvas, layerEl, { onDepth(m) })
 *   w.question({ prompt, round, total, depth, note })  Fragekarte an der aktuellen Tiefe (vorherige verblasst)
 *   w.descend(depth, ms)                              Kamera fährt zur Frage an Tiefe `depth` (Promise)
 *   w.sink({ word, from, tier, m })                   Wort sinkt um m Meter, Kamera folgt, Stufenlinien (Promise)
 *   w.miss({ word, from })                            nichts gewertet: Wort verblasst an Ort und Stelle (Promise)
 *   w.reset()                                         Weltebene leeren (neues Match, Menü)
 *   w.setTheme('earth' | 'sea')                       Erdinneres oder Unterwasser-Design (nur Darstellung)
 *   w.trail(list) · w.setMe(depth) · w.setOthers([{ id, name, color, depth }]) · w.jump(depth) · w.surface(ms)
 */
window.OiamWorld = (function () {
  'use strict';
  const L = window.OiamLogic;
  const INK = '#150f2b';
  const ANCHOR = 0.42;          // Kamera-Tiefe auf 42 % der Bildschirmhöhe (das Wort steht leicht über der Mitte)
  const START = 12;             // das Wort erscheint 12 m unter der aktuellen Tiefe, direkt unter der Fragekarte
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rgb = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a == null ? 1 : a})`;
  const RGB = { earth: L.LAYERS.map(l => hex(l.color)), sea: L.SEA_LAYERS.map(l => hex(l.color)) };

  // Farbe einer Tiefe: innerhalb jeder Schicht/Zone weicher Übergang zur nächsten über die letzten 40 %
  function earthAt(d, th) {
    const ls = L.theme(th).layers, cols = RGB[L.theme(th).key];
    const i = L.layerIndex(Math.max(0, d), th), next = ls[i + 1];
    let c = cols[i];
    if (next) {
      const top = ls[i].top, span = next.top - top, t = (d - (top + span * 0.6)) / (span * 0.4);
      if (t > 0) c = mixRgb(c, cols[i + 1], Math.min(1, t));
    }
    return c;
  }
  const FISH_COL = ['#ffb03f', '#ff6b6b', '#ffd23f', '#5ee0c8', '#ff8fc8', '#9fe870'];
  function seeded(n) { let x = (n * 2654435761) >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

  function create(canvas, layer, opts) {
    opts = opts || {};
    const g = canvas.getContext('2d');
    const inner = document.createElement('div');
    inner.className = 'wl-in';
    layer.appendChild(inner);
    let W = 0, H = 0, dpr = 1, ppm = 2;
    let cam = -140, camTarget = -140, camLock = null;   // Tiefe auf Ankerhöhe; camLock: Funktion → feste Kamera (Wortfahrt)
    let me = 0, others = [], reduced = false, raf = 0, last = 0, tween = null, shake = 0, th = 'earth';
    const clouds = [0.12, 0.46, 0.78].map((x, i) => ({ x, y: 150 + i * 46, s: 0.8 + i * 0.25, v: 5 + i * 2 }));

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = canvas.clientWidth || window.innerWidth; H = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ppm = Math.max(1.3, Math.min(2.2, H / 400));
      inner.style.setProperty('--ppm', ppm);
      layer.querySelectorAll('[data-d]').forEach(el => { if (el.classList.contains('wq')) el.dataset.off = -(el.offsetHeight + 14); place(el); });
    }
    const yOf = d => H * ANCHOR + (d - cam) * ppm;
    function place(el) { el.style.top = (Number(el.dataset.d) * ppm + Number(el.dataset.off || 0)) + 'px'; }
    function add(cls, d, html, off) {
      const el = document.createElement('div');
      el.className = cls; el.dataset.d = d; if (off) el.dataset.off = off;
      el.innerHTML = html; place(el); inner.appendChild(el);
      return el;
    }

    // ── Zeichnen ──────────────────────────────────────────────────────────────
    function draw(t) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (th === 'sea') return drawSea(reduced ? 0 : t);
      const y0 = yOf(0);
      // Himmel
      if (y0 > 0) {
        const sky = g.createLinearGradient(0, Math.min(0, y0 - 520), 0, y0);
        sky.addColorStop(0, '#8fd0ff'); sky.addColorStop(1, '#e8f7ff');
        g.fillStyle = sky; g.fillRect(0, 0, W, Math.min(H, y0));
        g.fillStyle = '#ffe48a'; g.beginPath(); g.arc(W * 0.84, y0 - 250, 30, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,228,138,.25)'; g.beginPath(); g.arc(W * 0.84, y0 - 250, 46, 0, 7); g.fill();
        g.fillStyle = '#ffffff';
        for (const c of clouds) {
          const x = ((c.x * W + (reduced ? 0 : t * c.v)) % (W + 200)) - 100, y = y0 - 330 + c.y;
          g.beginPath(); g.ellipse(x, y, 46 * c.s, 15 * c.s, 0, 0, 7); g.ellipse(x - 22 * c.s, y + 3, 26 * c.s, 12 * c.s, 0, 0, 7); g.ellipse(x + 18 * c.s, y - 8 * c.s, 26 * c.s, 15 * c.s, 0, 0, 7); g.fill();
        }
        // sanfte Hügel am Horizont
        g.fillStyle = '#9fd77c';
        g.beginPath(); g.moveTo(0, y0);
        for (let x = 0; x <= W + 40; x += 40) g.lineTo(x, y0 - 26 - 16 * Math.sin(x / 180) - 10 * Math.sin(x / 67 + 1));
        g.lineTo(W, y0); g.closePath(); g.fill();
      }
      // Erde: Verlauf über den sichtbaren Bereich
      const top = Math.max(0, y0);
      if (top < H) {
        const dTop = cam + (top - H * ANCHOR) / ppm, dBot = cam + (H - H * ANCHOR) / ppm;
        const grad = g.createLinearGradient(0, top, 0, H);
        for (let k = 0; k <= 8; k++) { const d = dTop + (dBot - dTop) * k / 8; grad.addColorStop(k / 8, rgb(earthAt(d, th))); }
        g.fillStyle = grad; g.fillRect(0, top, W, H - top);
        drawStrata(dTop, dBot);
        // Gras und Oberkante (Cartoon-Kontur wie im Rest der Plattform)
        if (y0 > -20 && y0 < H) {
          g.fillStyle = '#6fbf4a'; g.fillRect(0, y0, W, 12);
          g.fillStyle = INK; g.fillRect(0, y0 - 1.5, W, 3);
          g.fillStyle = 'rgba(21,15,43,.25)'; g.fillRect(0, y0 + 12, W, 2);
        }
        drawLabels(dTop, dBot);
      }
      // Mit zunehmender Tiefe etwas dunkler (keine Effekte, nur Stimmung)
      const dark = Math.max(0, Math.min(0.42, cam / 16000));
      if (dark > 0.01) { g.fillStyle = `rgba(12,8,24,${dark})`; g.fillRect(0, 0, W, H); }
      drawRuler();
    }
    // ── Unterwasser-Design: Himmel, Wellen, Lichtstrahlen, Meeresschnee, Fische, Quallen, Anglerfische, Blasen ──
    function drawSea(t) {
      const y0 = yOf(0);
      if (y0 > 0) {
        const sky = g.createLinearGradient(0, Math.min(0, y0 - 520), 0, y0);
        sky.addColorStop(0, '#8fd0ff'); sky.addColorStop(1, '#e8f7ff');
        g.fillStyle = sky; g.fillRect(0, 0, W, Math.min(H, y0));
        g.fillStyle = '#ffe48a'; g.beginPath(); g.arc(W * 0.84, y0 - 250, 30, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,228,138,.25)'; g.beginPath(); g.arc(W * 0.84, y0 - 250, 46, 0, 7); g.fill();
        g.fillStyle = '#ffffff';
        for (const c of clouds) {
          const x = ((c.x * W + t * c.v) % (W + 200)) - 100, y = y0 - 330 + c.y;
          g.beginPath(); g.ellipse(x, y, 46 * c.s, 15 * c.s, 0, 0, 7); g.ellipse(x - 22 * c.s, y + 3, 26 * c.s, 12 * c.s, 0, 0, 7); g.ellipse(x + 18 * c.s, y - 8 * c.s, 26 * c.s, 15 * c.s, 0, 0, 7); g.fill();
        }
        // kleine Insel mit Palme am Horizont
        const ix = W * 0.16;
        g.fillStyle = '#f2d58c'; g.beginPath(); g.ellipse(ix, y0 - 2, 70, 16, 0, Math.PI, 0); g.fill();
        g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke();
        g.strokeStyle = '#8a5a34'; g.lineWidth = 5; g.beginPath(); g.moveTo(ix + 8, y0 - 14); g.quadraticCurveTo(ix + 2, y0 - 50, ix + 14, y0 - 78); g.stroke();
        g.fillStyle = '#4fb34a';
        for (const a of [-2.6, -1.9, -1.1, -0.4]) { g.beginPath(); g.ellipse(ix + 14 + Math.cos(a) * 18, y0 - 78 + Math.sin(a) * 8 + 6, 22, 6, a + 1.57 * 0.5, 0, 7); g.fill(); }
      }
      const top = Math.max(0, y0);
      if (top < H) {
        const dTop = cam + (top - H * ANCHOR) / ppm, dBot = cam + (H - H * ANCHOR) / ppm;
        const grad = g.createLinearGradient(0, top, 0, H);
        for (let k = 0; k <= 8; k++) { const d = dTop + (dBot - dTop) * k / 8; grad.addColorStop(k / 8, rgb(earthAt(d, 'sea'))); }
        g.fillStyle = grad; g.fillRect(0, top, W, H - top);
        // Lichtstrahlen von der Oberfläche (verblassen bis 350 m)
        const ray = Math.max(0, 1 - Math.max(0, dTop) / 350);
        if (ray > 0.02) {
          g.fillStyle = `rgba(255,255,255,${(0.1 * ray).toFixed(3)})`;
          for (let i = 0; i < 5; i++) {
            const x = W * (0.1 + i * 0.2) + Math.sin(t * 0.4 + i * 1.7) * 26, w = 34 + (i % 3) * 18;
            g.beginPath(); g.moveTo(x, top); g.lineTo(x + w, top); g.lineTo(x + w + 160, top + H * 0.9); g.lineTo(x + 70, top + H * 0.9); g.closePath(); g.fill();
          }
        }
        // Meeresschnee: langsam sinkende Teilchen
        const cell = 90;
        g.fillStyle = 'rgba(235,248,255,.32)';
        for (let k = Math.max(0, Math.floor(dTop / cell) - 1); k * cell <= dBot + cell; k++) {
          const r = seeded(k * 5 + 17);
          for (let i = 0; i < 7; i++) {
            const x = r() * W, d = k * cell + ((r() * cell + t * 2.2) % cell), sz = 1 + r() * 1.6;
            g.beginPath(); g.arc(x + Math.sin(t * 0.7 + i) * 3, yOf(d), sz, 0, 7); g.fill();
          }
        }
        // Tiefe macht dunkler (wie im Erd-Design) – vor den Lebewesen, damit Leuchtköder hell bleiben
        const dark = Math.max(0, Math.min(0.42, cam / 16000));
        if (dark > 0.01) { g.fillStyle = `rgba(4,10,28,${dark})`; g.fillRect(0, top, W, H - top); }
        drawCreatures(dTop, dBot, t);
        // Wasseroberfläche mit Wellen
        if (y0 > -30 && y0 < H + 10) {
          g.fillStyle = 'rgba(255,255,255,.35)';
          g.beginPath(); g.moveTo(0, y0 + 10);
          for (let x = 0; x <= W + 20; x += 20) g.lineTo(x, y0 + Math.sin(x / 38 + t * 1.6) * 4 + 3);
          g.lineTo(W, y0 + 10); g.closePath(); g.fill();
          g.strokeStyle = INK; g.lineWidth = 3; g.beginPath();
          for (let x = 0; x <= W + 20; x += 20) { const yy = y0 + Math.sin(x / 38 + t * 1.6) * 4 - 1; if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy); }
          g.stroke();
          // Boot schaukelt an der Oberfläche
          const bx = W * 0.62, by = y0 + Math.sin(bx / 38 + t * 1.6) * 4 - 4, rot = Math.cos(bx / 38 + t * 1.6) * 0.08;
          g.save(); g.translate(bx, by); g.rotate(rot);
          g.fillStyle = '#ff5fa2'; g.strokeStyle = INK; g.lineWidth = 2.5;
          g.beginPath(); g.moveTo(-30, -10); g.lineTo(30, -10); g.lineTo(20, 4); g.lineTo(-20, 4); g.closePath(); g.fill(); g.stroke();
          g.beginPath(); g.moveTo(0, -10); g.lineTo(0, -44); g.stroke();
          g.fillStyle = '#fff7ea'; g.beginPath(); g.moveTo(2, -42); g.lineTo(24, -14); g.lineTo(2, -14); g.closePath(); g.fill(); g.stroke();
          g.restore();
        }
        drawLabels(dTop, dBot);
        drawBubbles(top, t);
      }
      drawRuler();
    }
    function fishShape(x, y, sz, dir, col) {
      g.save(); g.translate(x, y); g.scale(dir * sz, sz);
      g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 2 / sz;
      g.beginPath(); g.moveTo(-11, 0); g.lineTo(-21, -8); g.lineTo(-19, 0); g.lineTo(-21, 8); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(0, 0, 14, 8.5, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(2, -3, 7, 2.5, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(7, -2, 2.6, 0, 7); g.fill();
      g.fillStyle = INK; g.beginPath(); g.arc(7.6, -2, 1.3, 0, 7); g.fill();
      g.restore();
    }
    function jelly(x, y, sz, t, ph) {
      g.save(); g.translate(x, y); g.scale(sz, sz);
      const pulse = 1 + Math.sin(t * 2 + ph) * 0.08;
      g.strokeStyle = 'rgba(255,190,235,.7)'; g.lineWidth = 2 / sz;
      for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * 4, 2); for (let k = 1; k <= 5; k++) g.lineTo(i * 4 + Math.sin(t * 2.4 + ph + k + i) * 2.5, 2 + k * 6); g.stroke(); }
      g.fillStyle = 'rgba(255,150,220,.55)'; g.strokeStyle = 'rgba(255,220,245,.9)';
      g.beginPath(); g.ellipse(0, 0, 13 * pulse, 11 / pulse, 0, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    function angler(x, y, sz, dir, t, ph) {
      g.save(); g.translate(x, y); g.scale(dir * sz, sz);
      // Leuchtköder
      const lx = 22, ly = -20 + Math.sin(t * 2 + ph) * 2;
      const glow = g.createRadialGradient(lx, ly, 0, lx, ly, 18);
      glow.addColorStop(0, 'rgba(180,255,240,.95)'); glow.addColorStop(1, 'rgba(120,255,220,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(lx, ly, 18, 0, 7); g.fill();
      g.strokeStyle = '#3c3550'; g.lineWidth = 2 / sz; g.beginPath(); g.moveTo(6, -12); g.quadraticCurveTo(16, -26, lx, ly); g.stroke();
      g.fillStyle = '#d9fff6'; g.beginPath(); g.arc(lx, ly, 3, 0, 7); g.fill();
      g.fillStyle = '#2b2440'; g.strokeStyle = INK; g.lineWidth = 2 / sz;
      g.beginPath(); g.moveTo(-16, 0); g.lineTo(-28, -9); g.lineTo(-28, 9); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(0, 0, 18, 14, 0, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = '#e8e2f5'; g.lineWidth = 1.5 / sz; g.beginPath(); g.moveTo(8, 6); for (let k = 0; k < 4; k++) { g.lineTo(10 + k * 2, 9 - (k % 2) * 4); } g.stroke();
      g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(8, -5, 2.4, 0, 7); g.fill();
      g.restore();
    }
    function drawCreatures(dTop, dBot, t) {
      const cell = 160, span = W + 200;
      for (let k = Math.max(0, Math.floor(dTop / cell) - 1); k * cell <= dBot + cell; k++) {
        const r = seeded(k * 13 + 5), n = 1 + Math.floor(r() * 2);
        for (let i = 0; i < n; i++) {
          const d = k * cell + 30 + r() * (cell - 40), dir = r() < 0.5 ? -1 : 1, v = 14 + r() * 26, ph = r() * span, kind = r();
          const x = (((ph + dir * t * v) % span) + span) % span - 100, y = yOf(d) + Math.sin(t * 1.2 + ph) * 5;
          if (y < -60 || y > H + 60) continue;
          if (d < 600 && kind < 0.75) {                         // Schwarm bunter Fische
            const m = 3 + Math.floor(r() * 4), col = FISH_COL[Math.floor(r() * FISH_COL.length)];
            for (let j = 0; j < m; j++) fishShape(x - dir * j * 26 + (j % 2) * 6, y + ((j * 37) % 23) - 11, 0.62 + (j % 3) * 0.08, dir, col);
          } else if (d < 2200 && kind < 0.85) jelly(x, y + Math.sin(t * 0.8 + ph) * 8, 1 + r() * 0.5, t, ph);
          else if (d >= 900) angler(x, y, 0.9 + r() * 0.5, dir, t, ph);
          else fishShape(x, y, 1.2 + r() * 0.5, dir, FISH_COL[Math.floor(r() * FISH_COL.length)]);
        }
      }
    }
    function drawBubbles(top, t) {
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5;
      for (let i = 0; i < 16; i++) {
        const r = seeded(i + 99), sp = 22 + r() * 40, x0 = r() * W, sz = 2 + r() * 4;
        const y = H + 20 - ((t * sp + r() * H) % (H + 40));
        if (y < top + 8) continue;
        g.beginPath(); g.arc(x0 + Math.sin(t * 2 + i) * 6, y, sz, 0, 7); g.stroke();
      }
    }
    function drawStrata(dTop, dBot) {
      const step = 140;
      for (let k = Math.max(1, Math.floor(dTop / step)); k * step <= dBot + step; k++) {
        const r = seeded(k + 11), y = yOf(k * step + r() * 40), amp = 3 + r() * 5, ph = r() * 6;
        g.strokeStyle = `rgba(21,15,43,${0.1 + r() * 0.06})`; g.lineWidth = 2;
        g.beginPath();
        for (let x = -10; x <= W + 20; x += 24) { const yy = y + Math.sin(x / 90 + ph) * amp + Math.sin(x / 37 + ph * 2) * amp * 0.35; if (x < 0) g.moveTo(x, yy); else g.lineTo(x, yy); }
        g.stroke();
      }
      // einige Steinchen je 100 m (fest platziert, damit die Bewegung erkennbar ist)
      const cell = 100;
      for (let k = Math.max(0, Math.floor(dTop / cell)); k * cell <= dBot; k++) {
        const r = seeded(k * 7 + 3), n = 3 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          const x = r() * W, y = yOf(k * cell + r() * cell), s = 3 + r() * 7;
          g.fillStyle = 'rgba(21,15,43,.16)'; g.beginPath(); g.ellipse(x, y, s * 1.4, s, r() * 3, 0, 7); g.fill();
          g.fillStyle = 'rgba(255,247,234,.10)'; g.beginPath(); g.ellipse(x - s * 0.3, y - s * 0.35, s * 0.6, s * 0.35, 0, 0, 7); g.fill();
        }
      }
    }
    function drawLabels(dTop, dBot) {
      g.font = `700 ${W < 560 ? 11 : 12}px Nunito, system-ui, sans-serif`;
      g.textBaseline = 'middle';
      const T = L.theme(th);
      for (let i = 1; i < T.layers.length; i++) {
        const l = T.layers[i];
        if (l.top < dTop - 50 || l.top > dBot + 50) continue;
        const y = yOf(l.top);
        g.fillStyle = 'rgba(255,247,234,.55)'; g.textAlign = 'left';
        g.fillText('── ' + l.name.toUpperCase(), 14, y - 9);          // Schicht über, Vergleichstiefe unter der Linie (keine Überlappung)
      }
      const right = W - 74;
      g.textAlign = 'right';
      for (const f of T.facts) {
        if (f.d < dTop - 50 || f.d > dBot + 50) continue;
        const y = yOf(f.d);
        g.fillStyle = 'rgba(255,247,234,.6)';
        const txt = W < 560 ? f.t.replace(/ – .*$/, '') : f.t;
        g.fillText(txt + ' ──', right, y + 9);
      }
    }
    function drawRuler() {
      const x = W - 16, y0 = Math.max(0, yOf(0));
      if (y0 >= H) return;
      g.strokeStyle = 'rgba(255,247,234,.5)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x, H); g.stroke();
      const dTop = cam + (y0 - H * ANCHOR) / ppm, dBot = cam + (H - H * ANCHOR) / ppm;
      const labelEvery = ppm * 100 < 120 ? 200 : 100;
      g.font = '700 11px Nunito, system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
      for (let d = Math.max(0, Math.floor(dTop / 10) * 10); d <= dBot; d += 10) {
        const y = yOf(d), big = d % 100 === 0, mid = d % 50 === 0;
        g.strokeStyle = 'rgba(255,247,234,.5)';
        g.beginPath(); g.moveTo(x - (big ? 12 : mid ? 8 : 4), y); g.lineTo(x, y); g.stroke();
        if (d % labelEvery === 0) { g.fillStyle = 'rgba(255,247,234,.85)'; g.fillText(L.fmtNum(d) + ' m', x - 16, y); }
      }
      // Mitspieler (Farbe + Anfangsbuchstabe) und die eigene Marke
      for (const o of others) {
        const y = yOf(o.depth);
        if (y < -12 || y > H + 12) continue;
        g.fillStyle = o.color; g.strokeStyle = INK; g.lineWidth = 2;
        g.beginPath(); g.arc(x - 30, y, 9, 0, 7); g.fill(); g.stroke();
        g.fillStyle = INK; g.font = '800 10px Nunito, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText(String(o.name || '?').slice(0, 1).toUpperCase(), x - 30, y + 0.5);
      }
      const y = yOf(me);
      if (y > -12 && y < H + 12) {
        g.fillStyle = '#ff5fa2'; g.strokeStyle = INK; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x + 2, y); g.lineTo(x + 12, y - 7); g.lineTo(x + 12, y + 7); g.closePath(); g.fill(); g.stroke();
        g.font = '800 11px Nunito, system-ui, sans-serif'; g.textAlign = 'right'; g.fillStyle = '#ffd1e6';
        if (!others.length) g.fillText('DU', x - 70, y);
      }
    }

    // ── Kamera und Schleife ───────────────────────────────────────────────────
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      if (tween) {
        const p = Math.min(1, (now - tween.t0) / tween.ms);
        tween.fn(tween.ease(p));
        if (p >= 1) { const done = tween.done; tween = null; done && done(); }
      }
      if (camLock) camTarget = camLock();
      const k = camLock ? 14 : 6;
      cam += (camTarget - cam) * (1 - Math.exp(-k * dt));
      if (Math.abs(camTarget - cam) < 0.02) cam = camTarget;
      shake = shake > 0.05 ? shake * Math.exp(-5 * dt) : 0;          // Kamerawackeln nach seltenen Landungen
      const sx = shake ? Math.sin(now / 23) * shake : 0, sy = shake ? Math.cos(now / 31) * shake * 0.6 : 0;
      inner.style.transform = `translate3d(${sx.toFixed(2)}px,${(H * ANCHOR - cam * ppm + sy).toFixed(2)}px,0)`;
      draw(now / 1000);
    }
    function animate(ms, ease, fn) {
      return new Promise(res => {
        if (tween && tween.done) { const d = tween.done; tween.fn(1); tween = null; d(); }
        tween = { t0: performance.now(), ms: Math.max(1, ms), ease, fn, done: res };
      });
    }

    // ── Spielelemente ─────────────────────────────────────────────────────────
    let card = null, lines = [], trailEls = [];
    // Kamera-Ruhelage zur Frage an Tiefe d: Die Karte steht über d (wie ein Schild) und soll knapp unter der Kopfzeile
    // beginnen; das Wort startet direkt darunter.
    function focusOf(d) {
      const ch = card ? card.offsetHeight + 14 : 160, want = Math.max(ch + 128, H * 0.3);   // Platz für Kopfzeile + Fragenstreifen
      return d + (H * ANCHOR - want) / ppm;
    }
    function question(q) {
      if (card) { const old = card; old.classList.add('gone'); setTimeout(() => old.remove(), 600); }
      clearLines();
      inner.querySelectorAll('.ww').forEach(dropChip);         // Wort der vorigen Frage weg – es bleibt nur die Randspur
      card = add('wq', q.depth, `<div class="wq-card"><p class="wq-kicker">${esc(q.kicker || '')}</p><h2 class="wq-prompt">${esc(q.prompt)}</h2>
        <p class="wq-hint">${esc(q.note || '▼ seltene Antworten sinken tiefer ▼')}</p></div>`);
      card.dataset.off = -(card.offsetHeight + 14); place(card);
      return card;
    }
    function note(text) { if (card) card.querySelector('.wq-hint').textContent = text; }
    function clearLines() { lines.forEach(l => { l.el.classList.add('gone'); setTimeout(() => l.el.remove(), 600); }); lines = []; }
    function descend(depth, ms) {
      camLock = null;
      const from = cam, to = focusOf(depth);
      if (reduced || ms === 0) { camTarget = cam = to; return Promise.resolve(); }
      return animate(ms || 2200, L.easeInOutCubic, p => { camTarget = cam = from + (to - from) * p; });
    }
    function jump(depth) { camLock = null; camTarget = cam = focusOf(depth); }
    function surface(ms) {
      camLock = null; clearLines(); if (card) { card.remove(); card = null; }
      inner.querySelectorAll('.ww').forEach(dropChip);           // gelandete Wörter gehören nicht ins Menü
      const from = cam, to = -140;
      if (reduced || !ms) { camTarget = cam = to; return Promise.resolve(); }
      return animate(ms, L.easeOutCubic, p => { camTarget = cam = from + (to - from) * p; });
    }
    function tierLines(from) {
      clearLines();
      L.TIERS.forEach((t, i) => {
        const el = add('wt', from + t.m, `<span class="wt-tag"><i></i>${esc(t.name)} · ${L.fmtNum(t.m)} m</span>`);
        el.style.setProperty('--tc', t.color);
        el.style.transitionDelay = (reduced ? 0 : i * 90) + 'ms';
        requestAnimationFrame(() => el.classList.add('in'));
        lines.push({ el, d: from + t.m, tier: i });
      });
    }
    // Das eingegebene Wort sinkt. Dauer/Easing je Stufe (logic.js SINK_MS), Kamera hält das Wort im Bild.
    function sink(o) {
      const tier = L.tier(o.tier), from = o.from, to = from + o.m, start = from + START;
      tierLines(from);
      const chip = add('ww', start, `<span>${esc(o.word)}</span>`);
      chip.style.setProperty('--tc', tier.color);
      chip.classList.toggle('gold', o.tier === 5);
      let d = start;
      camLock = () => d + 30;
      const ms = reduced ? 900 : L.sinkMs(o.tier), ease = o.tier === 0 ? L.easeInOutSine : L.easeInOutCubic;
      return animate(ms, ease, p => {
        d = start + (to - start) * p;
        chip.dataset.d = d; place(chip);
        const wob = reduced ? 0 : Math.sin(p * 16) * (1 - p) * 12;
        chip.style.transform = `translate(calc(-50% + ${wob.toFixed(1)}px),-50%) rotate(${(wob * 0.3).toFixed(1)}deg)`;
        opts.onDepth && opts.onDepth(from + o.m * p);
        for (const l of lines) if (!l.passed && d >= l.d - 2) { l.passed = true; l.el.classList.add('passed'); }
      }).then(() => {
        camLock = null; camTarget = to + 30;
        chip.style.transform = 'translate(-50%,-50%)';
        chip.classList.add('ww-landed');
        const hit = lines.find(l => l.tier === o.tier);
        if (hit) hit.el.classList.add('hit');
        burst(to, o.tier);
        opts.onDepth && opts.onDepth(to);
        return chip;
      });
    }
    // Nichts gewertet: der letzte Versuch (falls vorhanden) zeigt sich kurz und verblasst – keine Bewegung nach unten
    function miss(o) {
      clearLines();
      if (!o.word) return new Promise(r => setTimeout(r, reduced ? 200 : 600));
      const chip = add('ww miss', o.from + START, `<span>${esc(o.word)}</span>`);
      chip.style.setProperty('--tc', L.MISS.color);
      return new Promise(r => setTimeout(() => { chip.classList.add('gone'); setTimeout(() => { chip.remove(); r(); }, 500); }, reduced ? 300 : 900));
    }
    // Gelandete Antworten der Partie bleiben als kleine Marken am Rand stehen (Spur der bisherigen Antworten)
    function trail(list) {
      trailEls.forEach(e => e.remove()); trailEls = [];
      for (const x of list || []) {
        if (!(x.m > 0)) continue;
        const el = add('wtr', x.d1, `<i></i><span>${esc(x.word)}</span>`);
        el.style.setProperty('--tc', L.tier(x.tier).color);
        trailEls.push(el);
      }
    }
    // Landung: Ring + Partikel in Stufenfarbe, ab „Selten“ Wackeln, bei One in a Million zusätzlich Lichtblitz und Gold
    function burst(d, t) {
      if (reduced) return;
      const tier = L.tier(t), n = 6 + t * 3;
      let html = '<b class="wb-ring"></b>';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, r = 50 + t * 14 + Math.random() * 40;
        html += `<i style="--x:${(Math.cos(a) * r * 1.6).toFixed(0)}px;--y:${(Math.sin(a) * r).toFixed(0)}px;--s:${(0.6 + Math.random() * 0.8).toFixed(2)};animation-delay:${(Math.random() * 90).toFixed(0)}ms"></i>`;
      }
      const el = add('wb' + (t >= 5 ? ' gold' : ''), d, html);
      el.style.setProperty('--tc', tier.color);
      setTimeout(() => el.remove(), 1400);
      if (t >= 3) shake = 3 + (t - 3) * 3;
      if (t >= 5) { const f = document.createElement('div'); f.className = 'wflash'; layer.appendChild(f); setTimeout(() => f.remove(), 900); }
    }
    // Neues Match / zurück ins Menü: alles aus der Weltebene entfernen (Fragekarte, Linien, Spur, gelandete Wörter)
    function reset() {
      if (tween) { const d = tween.done; tween = null; d && d(); }   // laufende Fahrt beenden (wartende Abläufe nicht hängen lassen)
      camLock = null; card = null; lines = []; trailEls = []; shake = 0;
      inner.textContent = '';
      layer.querySelectorAll('.wflash').forEach(e => e.remove());
      camTarget = cam = -140;
    }
    function dropChip(chip) { if (chip) { chip.classList.add('gone'); setTimeout(() => chip.remove(), 500); } }

    resize();
    window.addEventListener('resize', resize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
    raf = requestAnimationFrame(frame);
    return {
      question, note, descend, jump, surface, sink, miss, trail, dropChip, clearLines, reset,
      setMe(d) { me = Math.max(0, Number(d) || 0); }, setOthers(list) { others = list || []; },
      setReduced(v) { reduced = !!v; layer.classList.toggle('reduced', reduced); },
      setTheme(k) { th = L.THEMES[k] ? k : 'earth'; layer.dataset.theme = th; }, get theme() { return th; },
      get cam() { return cam; }, get ppm() { return ppm; }, get busy() { return !!tween || !!camLock; },
      resize, stop() { cancelAnimationFrame(raf); },
    };
  }

  return { create };
})();
