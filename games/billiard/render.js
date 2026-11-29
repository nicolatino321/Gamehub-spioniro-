/**
 * render.js – Billard-Tisch auf <canvas> im Spioniro-Cartoon-Stil (window.BilliardRender).
 *
 *   const r = BilliardRender.create(canvas, overlay)
 *   r.resize()                       → an Containergröße anpassen; Hochformat dreht den Tisch (Kopfseite unten)
 *   overlay: durchsichtige Ebene über der ganzen Seite – dort liegt der Queue, damit er nie am Tischrand
 *            abgeschnitten wird (nur am Bildschirmrand wird er gekürzt). r.clearOverlay() leert sie.
 *   r.draw(scene)                    → scene = { balls, aim:{dx,dy}|null, power, guide, place:{x,y,ok}|null,
 *                                                kitchen, cueVisible, strike (0..1), highlight:[ids],
 *                                                paths (false = keine Laufrichtungen nach dem Treffer),
 *                                                pulse (0..1, Takt für die Markierung der verschiebbaren Weißen) }
 *   r.toWorld(clientX, clientY)      → Tischkoordinaten (für Zielen/Platzieren)
 *   r.toClient(x, y)                 → Bildschirmpunkt einer Tischkoordinate
 *   r.pxPerUnit()                    → Bildschirmpixel je Tischeinheit
 */
window.BilliardRender = (function () {
  'use strict';
  const E = window.BilliardEngine;
  const { W, H, R } = E;
  const RAIL = 44;           // Holzrand + Bande (Tischeinheiten)
  const INK = '#150f2b';
  const COLORS = { 1: '#ffd23f', 2: '#3fa7ff', 3: '#ff4d5e', 4: '#9b6bff', 5: '#ff8f3d', 6: '#3ddc84', 7: '#b5523b', 8: '#231a3d' };
  const colorOf = id => COLORS[id > 8 ? id - 8 : id];

  const CUE_LEN = 390;
  // Queue-Designs (Belohnungen aus dem Levelsystem, Schlüssel 'cue.<id>'): Griff, Ring, Schaft, Spitze
  const CUES = {
    '': ['#5b3a8a', '#fff7ea', '#f2c6a0', '#3fa7ff'],
    wood: ['#4a2412', '#d9b26a', '#c98a4b', '#2f7fe0'],
    neon: ['#1a1446', '#2ee6c9', '#ff5fa2', '#ffd23f'],
    gold: ['#8a5a0a', '#fff3b0', '#ffc933', '#fff7ea'],
  };
  function create(canvas, overlay) {
    const ctx = canvas.getContext('2d'), octx = overlay ? overlay.getContext('2d') : null;
    let cssW = 0, cssH = 0, dpr = 1, portrait = false, scale = 1, ox = 0, oy = 0, inv = null, felt = null, ow = 0, oh = 0;

    function resize() {
      const box = canvas.parentElement.getBoundingClientRect();
      cssW = Math.max(120, Math.floor(box.width)); cssH = Math.max(120, Math.floor(box.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
      canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';
      const tw = W + RAIL * 2, th = H + RAIL * 2;
      portrait = cssH > cssW * 1.05;
      scale = portrait ? Math.min(cssW / th, cssH / tw) : Math.min(cssW / tw, cssH / th);
      const drawW = (portrait ? th : tw) * scale, drawH = (portrait ? tw : th) * scale;
      ox = (cssW - drawW) / 2; oy = (cssH - drawH) / 2;
      // Welt → CSS-Pixel. Hochformat: um 90° gegen den Uhrzeigersinn, Kopfseite (x = 0) unten.
      const m = new DOMMatrix();
      m.translateSelf(ox, oy).scaleSelf(scale, scale);
      if (portrait) m.multiplySelf(new DOMMatrix([0, -1, 1, 0, RAIL, W + RAIL]));
      else m.translateSelf(RAIL, RAIL);
      view = m; inv = m.inverse(); felt = null;
      if (overlay) {
        ow = window.innerWidth; oh = window.innerHeight;
        overlay.width = Math.round(ow * dpr); overlay.height = Math.round(oh * dpr);
        overlay.style.width = ow + 'px'; overlay.style.height = oh + 'px';
      }
    }
    function clearOverlay() { if (octx) { octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, overlay.width, overlay.height); } }
    let view = new DOMMatrix();

    function toWorld(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const p = inv.transformPoint(new DOMPoint(clientX - rect.left, clientY - rect.top));
      return { x: p.x, y: p.y };
    }
    // Tischkoordinaten → Bildschirm (clientX/clientY), z. B. für Tests
    function toClient(x, y) {
      const rect = canvas.getBoundingClientRect(), p = view.transformPoint(new DOMPoint(x, y));
      return { x: rect.left + p.x, y: rect.top + p.y };
    }
    const pxPerUnit = () => scale;
    const isPortrait = () => portrait;

    // ── Tisch ─────────────────────────────────────────────────────────────
    function tablePath(c, x, y, w, h, r) {
      c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    }
    function drawTable(c, kitchen) {
      const lw = 3 / scale;
      // Holzrahmen
      tablePath(c, -RAIL, -RAIL, W + RAIL * 2, H + RAIL * 2, 30);
      c.fillStyle = '#a8673a'; c.fill(); c.lineWidth = lw * 1.4; c.strokeStyle = INK; c.stroke();
      tablePath(c, -RAIL + 7, -RAIL + 7, W + RAIL * 2 - 14, H + RAIL * 2 - 14, 24);
      c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = lw; c.stroke();
      // Diamanten
      c.fillStyle = '#fff7ea';
      for (let i = 1; i < 8; i++) if (i !== 4) for (const yy of [-RAIL / 2, H + RAIL / 2]) dot(c, (W / 8) * i, yy, 4);
      for (let i = 1; i < 4; i++) for (const xx of [-RAIL / 2, W + RAIL / 2]) dot(c, xx, (H / 4) * i, 4);
      // Tuch
      c.save();
      c.beginPath(); c.rect(-14, -14, W + 28, H + 28);
      c.fillStyle = '#1b7a4a'; c.fill();
      const g = c.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62);
      g.addColorStop(0, '#2fb67a'); g.addColorStop(1, '#1f9563');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.restore();
      // Banden (Gummi) als Trapeze zwischen den Taschen
      c.fillStyle = '#167048'; c.strokeStyle = INK; c.lineWidth = lw;
      const cush = 14;
      for (const r of E.RAILS) {
        c.beginPath();
        if (r.axis === 'y') {
          const y0 = r.at, y1 = r.at - cush * r.dir;
          c.moveTo(r.from, y0); c.lineTo(r.to, y0); c.lineTo(r.to + cush * 0.6, y1); c.lineTo(r.from - cush * 0.6, y1);
        } else {
          const x0 = r.at, x1 = r.at - cush * r.dir;
          c.moveTo(x0, r.from); c.lineTo(x0, r.to); c.lineTo(x1, r.to + cush * 0.6); c.lineTo(x1, r.from - cush * 0.6);
        }
        c.closePath(); c.fill(); c.stroke();
      }
      // Taschen
      for (const p of E.POCKETS) {
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        c.fillStyle = INK; c.fill(); c.lineWidth = lw; c.strokeStyle = '#5a3a20'; c.stroke();
      }
      // Kopflinie + Fußpunkt
      c.save();
      c.setLineDash([10, 10]); c.lineWidth = lw * 0.9; c.strokeStyle = kitchen ? 'rgba(255,247,234,.85)' : 'rgba(255,247,234,.22)';
      c.beginPath(); c.moveTo(E.HEAD_X, 0); c.lineTo(E.HEAD_X, H); c.stroke();
      c.restore();
      if (kitchen) { c.fillStyle = 'rgba(255,247,234,.09)'; c.fillRect(0, 0, E.HEAD_X, H); }
      c.fillStyle = 'rgba(255,247,234,.35)'; dot(c, E.FOOT[0], E.FOOT[1], 3.5); dot(c, E.HEAD_X, H / 2, 3.5);
    }
    function dot(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }

    // ── Kugeln ────────────────────────────────────────────────────────────
    function drawBall(c, id, x, y, alpha, glow) {
      const lw = Math.max(1.6 / scale, 2.2 / scale);
      c.save();
      c.globalAlpha = alpha == null ? 1 : alpha;
      // Schatten
      c.fillStyle = 'rgba(8,4,24,.28)'; c.beginPath(); c.ellipse(x + 2.5, y + 3.5, R, R * 0.9, 0, 0, Math.PI * 2); c.fill();
      if (glow) { c.beginPath(); c.arc(x, y, R + 6, 0, Math.PI * 2); c.fillStyle = 'rgba(255,210,63,.45)'; c.fill(); }
      c.beginPath(); c.arc(x, y, R, 0, Math.PI * 2);
      if (id === 0) { c.fillStyle = '#fff7ea'; c.fill(); }
      else if (id > 8) {
        c.fillStyle = '#fff7ea'; c.fill();
        c.save(); c.clip();
        c.fillStyle = colorOf(id);
        if (portrait) c.fillRect(x - R * 0.58, y - R, R * 1.16, R * 2); else c.fillRect(x - R, y - R * 0.58, R * 2, R * 1.16);
        c.restore();
      } else { c.fillStyle = colorOf(id); c.fill(); }
      c.lineWidth = lw; c.strokeStyle = INK; c.stroke();
      if (id > 0) {
        c.beginPath(); c.arc(x, y, R * 0.5, 0, Math.PI * 2); c.fillStyle = '#fff7ea'; c.fill();
        c.save(); c.translate(x, y); if (portrait) c.rotate(Math.PI / 2);
        c.fillStyle = INK; c.font = `800 ${id > 9 ? 11 : 12.5}px Fredoka, Nunito, system-ui, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(id), 0, 0.8);
        c.restore();
      }
      // Glanz
      c.fillStyle = 'rgba(255,255,255,.55)';
      c.beginPath(); c.ellipse(x - R * 0.38, y - R * 0.42, R * 0.26, R * 0.16, -0.6, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    // ── Queue + Ziellinie ─────────────────────────────────────────────────
    function drawCue(c, cx, cy, dx, dy, power, strike, len, skin) {
      const K = CUES[skin] || CUES[''];
      const pull = 8 + power * 70 * (1 - strike);
      len = len || CUE_LEN;
      const sx = cx - dx * (R + pull), sy = cy - dy * (R + pull);       // Spitze
      const ex = sx - dx * len, ey = sy - dy * len;
      const nx = -dy, ny = dx;
      const seg = (t0, t1, w0, w1, fill) => {
        const ax = sx - dx * len * t0, ay = sy - dy * len * t0, bx = sx - dx * len * t1, by = sy - dy * len * t1;
        c.beginPath();
        c.moveTo(ax + nx * w0, ay + ny * w0); c.lineTo(bx + nx * w1, by + ny * w1);
        c.lineTo(bx - nx * w1, by - ny * w1); c.lineTo(ax - nx * w0, ay - ny * w0); c.closePath();
        c.fillStyle = fill; c.fill(); c.lineWidth = 2.2 / scale; c.strokeStyle = INK; c.stroke();
      };
      c.save();
      c.fillStyle = 'rgba(8,4,24,.22)';
      c.beginPath(); c.moveTo(sx + 5, sy + 7); c.lineTo(ex + 5 + nx * 7, ey + 7 + ny * 7); c.lineTo(ex + 5 - nx * 7, ey + 7 - ny * 7); c.closePath(); c.fill();
      seg(0.62, 1, 5.6, 7.6, K[0]);           // Griff
      seg(0.56, 0.62, 5.2, 5.6, K[1]);        // Ring
      seg(0.02, 0.56, 3.2, 5.2, K[2]);        // Schaft
      if (skin === 'neon' || skin === 'gold') seg(0.7, 0.74, 6.2, 6.5, K[1]);   // zweiter Ring
      seg(0, 0.02, 3.2, 3.2, K[3]);           // Kreide-Spitze
      c.restore();
    }
    function drawGuide(c, cx, cy, dx, dy, g, paths) {
      const lw = 2.4 / scale;
      c.save();
      c.lineCap = 'round';
      c.setLineDash([9, 8]); c.lineWidth = lw; c.strokeStyle = 'rgba(255,247,234,.9)';
      c.beginPath(); c.moveTo(cx + dx * R, cy + dy * R); c.lineTo(g.gx, g.gy); c.stroke();
      c.setLineDash([]);
      c.beginPath(); c.arc(g.gx, g.gy, R, 0, Math.PI * 2); c.lineWidth = lw; c.strokeStyle = 'rgba(255,247,234,.95)'; c.stroke();
      if (g.kind === 'ball' && paths) {
        const b = g.obj, o = [g.gx + b[0] * 2 * R, g.gy + b[1] * 2 * R];
        c.strokeStyle = '#ffd23f'; c.lineWidth = lw * 1.3;
        c.beginPath(); c.moveTo(o[0] + b[0] * R, o[1] + b[1] * R); c.lineTo(o[0] + b[0] * (R + 90), o[1] + b[1] * (R + 90)); c.stroke();
        const cl = Math.sqrt(g.cue[0] * g.cue[0] + g.cue[1] * g.cue[1]);
        if (cl > 0.05) {
          c.strokeStyle = 'rgba(255,247,234,.55)'; c.lineWidth = lw;
          c.beginPath(); c.moveTo(g.gx, g.gy); c.lineTo(g.gx + g.cue[0] * 60, g.gy + g.cue[1] * 60); c.stroke();
        }
      }
      c.restore();
    }

    function draw(s) {
      if (!inv) resize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      const m = view;
      ctx.setTransform(m.a * dpr, m.b * dpr, m.c * dpr, m.d * dpr, m.e * dpr, m.f * dpr);
      drawTable(ctx, s.kitchen);
      const balls = s.balls || [];
      const cue = s.place ? [s.place.x, s.place.y] : balls[0];
      if (cue && s.aim && s.guide) drawGuide(ctx, cue[0], cue[1], s.aim.dx, s.aim.dy, s.guide, s.paths !== false);
      for (let i = 1; i < 16; i++) { const b = balls[i]; if (b) drawBall(ctx, i, b[0], b[1], 1, s.highlight && s.highlight.indexOf(i) >= 0); }
      if (s.place) {
        drawBall(ctx, 0, s.place.x, s.place.y, s.place.ok ? 1 : 0.55, false);
        // „Du darfst die Weiße verschieben“: pulsierender Ring
        const k = 0.5 + 0.5 * Math.sin((s.pulse == null ? 0.25 : s.pulse) * Math.PI * 2), col = s.place.ok ? '#ffd23f' : '#ff4d5e';
        ctx.save();
        ctx.beginPath(); ctx.arc(s.place.x, s.place.y, R + 8 + k * 4, 0, Math.PI * 2);
        ctx.fillStyle = s.place.ok ? 'rgba(255,210,63,.22)' : 'rgba(255,77,94,.22)'; ctx.fill();
        ctx.setLineDash([5, 5]); ctx.lineWidth = 2.5 / scale; ctx.strokeStyle = col; ctx.stroke(); ctx.setLineDash([]);
        ctx.restore();
      } else if (balls[0]) drawBall(ctx, 0, balls[0][0], balls[0][1], 1, false);
      clearOverlay();
      if (cue && s.aim && s.cueVisible) {
        if (!octx) { drawCue(ctx, cue[0], cue[1], s.aim.dx, s.aim.dy, s.power || 0, s.strike || 0, 0, s.cueSkin); return; }
        // Queue auf der Seitenebene: gleiche Abbildung wie der Tisch, verschoben um die Lage des Tisch-Canvas
        const r = canvas.getBoundingClientRect();
        const m = new DOMMatrix().translateSelf(r.left, r.top).multiplySelf(view), mi = m.inverse();
        const pts = [[0, 0], [ow, 0], [0, oh], [ow, oh]].map(([x, y]) => mi.transformPoint(new DOMPoint(x, y)));
        const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
        const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
        // Platz hinter der Queue-Spitze bis zum Bildschirmrand
        const pull = 8 + (s.power || 0) * 70 * (1 - (s.strike || 0));
        const tx = cue[0] - s.aim.dx * (R + pull), ty = cue[1] - s.aim.dy * (R + pull), bx = -s.aim.dx, by = -s.aim.dy;
        let room = Infinity;
        if (bx > 1e-9) room = Math.min(room, (maxX - tx) / bx); else if (bx < -1e-9) room = Math.min(room, (minX - tx) / bx);
        if (by > 1e-9) room = Math.min(room, (maxY - ty) / by); else if (by < -1e-9) room = Math.min(room, (minY - ty) / by);
        const len = Math.max(60, Math.min(CUE_LEN, room - 10 / scale));
        octx.setTransform(m.a * dpr, m.b * dpr, m.c * dpr, m.d * dpr, m.e * dpr, m.f * dpr);
        drawCue(octx, cue[0], cue[1], s.aim.dx, s.aim.dy, s.power || 0, s.strike || 0, len, s.cueSkin);
      }
    }

    return { resize, draw, toWorld, toClient, pxPerUnit, isPortrait, clearOverlay };
  }

  function ballSvg(id, size, faded) {
    const c = id === 0 ? '#fff7ea' : colorOf(id), s = size || 18;
    const stripe = id > 8 ? `<clipPath id="bc${id}"><circle cx="10" cy="10" r="8.6"/></clipPath><rect x="0" y="5" width="20" height="10" fill="${c}" clip-path="url(#bc${id})"/>` : '';
    return `<svg class="bb${faded ? ' gone' : ''}" viewBox="0 0 20 20" width="${s}" height="${s}" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="${id > 8 ? '#fff7ea' : c}"/>${stripe}<circle cx="10" cy="10" r="8.6" fill="none" stroke="${INK}" stroke-width="2"/>${id ? `<circle cx="10" cy="10" r="4" fill="#fff7ea"/><text x="10" y="10.6" text-anchor="middle" dominant-baseline="middle" font-size="${id > 9 ? 5 : 6}" font-weight="800" font-family="Fredoka,Nunito,sans-serif" fill="${INK}">${id}</text>` : ''}</svg>`;
  }

  // Große Kugel für die Spielerleiste (lokal statt Profilbild): voll, gestreift oder – bei offenem Tisch – geteilt
  function groupSvg(group, color, size) {
    const s = size || 40, id = 'g' + Math.random().toString(36).slice(2, 8);
    let body;
    if (group === 'solids') body = `<circle cx="20" cy="20" r="17" fill="${color}"/>`;
    else if (group === 'stripes') body = `<circle cx="20" cy="20" r="17" fill="#fff7ea"/><clipPath id="${id}"><circle cx="20" cy="20" r="17"/></clipPath><rect x="0" y="11" width="40" height="18" fill="${color}" clip-path="url(#${id})"/>`;
    else body = `<circle cx="20" cy="20" r="17" fill="#fff7ea"/><clipPath id="${id}"><circle cx="20" cy="20" r="17"/></clipPath><rect x="0" y="20" width="40" height="20" fill="${color}" clip-path="url(#${id})"/>`;
    const mark = group ? `<circle cx="20" cy="20" r="7.5" fill="#fff7ea" stroke="${INK}" stroke-width="2"/><text x="20" y="21" text-anchor="middle" dominant-baseline="middle" font-size="9" font-weight="800" font-family="Fredoka,Nunito,sans-serif" fill="${INK}">${group === 'solids' ? 'V' : 'H'}</text>` : '';
    return `<svg viewBox="0 0 40 40" width="${s}" height="${s}" aria-hidden="true">${body}<circle cx="20" cy="20" r="17" fill="none" stroke="${INK}" stroke-width="3"/>${mark}<ellipse cx="13" cy="12" rx="4.5" ry="2.8" fill="#fff" opacity=".55" transform="rotate(-35 13 12)"/></svg>`;
  }

  return { create, ballSvg, groupSvg, colorOf };
})();
