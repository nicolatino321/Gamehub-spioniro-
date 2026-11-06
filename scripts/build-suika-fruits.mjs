#!/usr/bin/env node
/**
 * build-suika-fruits.mjs – erzeugt die 10 Suika-Frucht-SVGs im Cartoon-Stil
 * (flache Farben, dicke Ink-Kontur, harter Schatten-Halbmond, Glanzpunkt, Gesicht).
 *
 * WICHTIG: Der Fruchtkörper ist exakt der Kreis (cx = vbox/2, cy = bodyCy,
 * r = bodyR) aus FRUITS in games/suika/game.js → Hitbox, Größen, Physik und
 * Punkte bleiben unverändert. Die Kontur sitzt halb innen/halb außen auf dem
 * Kreisrand (wie zuvor der Rand-Schatten). Stiele/Blätter ragen nach oben
 * heraus und zählen – wie bisher – nicht zur Hitbox.
 *
 * Aufruf: node scripts/build-suika-fruits.mjs   (schreibt games/suika/assets/*.svg)
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'games', 'suika', 'assets');
const K = '#150f2b';           // Cartoon-Ink
const SW = 7;                  // Körper-Kontur
const SW2 = 5;                 // Kontur für Stiele/Blätter/Details

// Geometrie MUSS zu FRUITS in game.js passen (vbox, bodyR, bodyCy).
const F = [
  { file: '01-grape.svg',      id: 'grape',  vbox: 220, r: 66, cy: 138, body: '#9b6bff', shade: '#7446e0', blush: '#e3a6ff' },
  { file: '02-cherry.svg',     id: 'cherry', vbox: 220, r: 62, cy: 140, body: '#ff3b55', shade: '#d61f3d', blush: '#ff9ab0' },
  { file: '03-strawberry.svg', id: 'straw',  vbox: 220, r: 76, cy: 130, body: '#ff4d5e', shade: '#dc2f45', blush: '#ffa0ae' },
  { file: '04-mandarine.svg',  id: 'mand',   vbox: 220, r: 78, cy: 128, body: '#ffa52e', shade: '#ec8414', blush: '#ffc98a' },
  { file: '05-apple.svg',      id: 'apple',  vbox: 220, r: 78, cy: 132, body: '#ff5a4a', shade: '#e03a2e', blush: '#ffb0a0' },
  { file: '06-plum.svg',       id: 'plum',   vbox: 220, r: 76, cy: 128, body: '#6a52d9', shade: '#4d37b5', blush: '#b8a6ff' },
  { file: '07-peach.svg',      id: 'peach',  vbox: 220, r: 78, cy: 132, body: '#ffb38f', shade: '#ff8f7a', blush: '#ff7a8a' },
  { file: '08-pineapple.svg',  id: 'pine',   vbox: 220, r: 76, cy: 138, body: '#ffc93c', shade: '#eaa21f', blush: '#ffa96b' },
  { file: '09-coconut.svg',    id: 'coco',   vbox: 220, r: 86, cy: 125, body: '#9a6233', shade: '#784521', blush: '#d99a6c' },
  { file: '10-watermelon.svg', id: 'melon',  vbox: 240, r: 86, cy: 125, body: '#46d37f', shade: '#2fae62', blush: '#ff9ab0' },
];

const leafPath = (x, y, len, ang, w = 0.5) => {
  // Blatt von (x,y) in Richtung ang (Grad), Länge len.
  const a = ang * Math.PI / 180, ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
  const nx = -Math.sin(a) * len * w, ny = Math.cos(a) * len * w;
  const mx = (x + ex) / 2, my = (y + ey) / 2;
  return `M${x.toFixed(1)} ${y.toFixed(1)} Q${(mx + nx).toFixed(1)} ${(my + ny).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)} Q${(mx - nx).toFixed(1)} ${(my - ny).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}Z`;
};
const leaf = (x, y, len, ang, fill = '#3ddc84') =>
  `<path d="${leafPath(x, y, len, ang)}" fill="${fill}" stroke="${K}" stroke-width="${SW2}" stroke-linejoin="round"/>` +
  `<path d="M${x} ${y} L${(x + Math.cos(ang * Math.PI / 180) * len * 0.8).toFixed(1)} ${(y + Math.sin(ang * Math.PI / 180) * len * 0.8).toFixed(1)}" stroke="${K}" stroke-width="2.5" stroke-linecap="round" opacity=".45"/>`;
const stem = (x1, y1, x2, y2, bend = 8) =>
  `<path d="M${x1} ${y1} Q${(x1 + x2) / 2 + bend} ${(y1 + y2) / 2} ${x2} ${y2}" fill="none" stroke="${K}" stroke-width="${SW2 + 6}" stroke-linecap="round"/>` +
  `<path d="M${x1} ${y1} Q${(x1 + x2) / 2 + bend} ${(y1 + y2) / 2} ${x2} ${y2}" fill="none" stroke="#8b5a2b" stroke-width="${SW2}" stroke-linecap="round"/>`;

function face(cx, cy, r, blush) {
  const s = Math.max(0.8, Math.min(1.15, r / 72));
  const ex = 16 * s, ey = cy + 4 * s, my = cy + 22 * s;
  return `<g>` +
    `<ellipse cx="${cx - ex}" cy="${ey}" rx="${6.2 * s}" ry="${7.8 * s}" fill="${K}"/><ellipse cx="${cx + ex}" cy="${ey}" rx="${6.2 * s}" ry="${7.8 * s}" fill="${K}"/>` +
    `<circle cx="${cx - ex + 2 * s}" cy="${ey - 3 * s}" r="${2.3 * s}" fill="#fff"/><circle cx="${cx + ex + 2 * s}" cy="${ey - 3 * s}" r="${2.3 * s}" fill="#fff"/>` +
    `<path d="M${cx - 9 * s} ${my - 2 * s} q${9 * s} ${9 * s} ${18 * s} 0" fill="none" stroke="${K}" stroke-width="${3.6 * s}" stroke-linecap="round"/>` +
    `<ellipse cx="${cx - 27 * s}" cy="${cy + 17 * s}" rx="${8 * s}" ry="${4.4 * s}" fill="${blush}" opacity=".75"/><ellipse cx="${cx + 27 * s}" cy="${cy + 17 * s}" rx="${8 * s}" ry="${4.4 * s}" fill="${blush}" opacity=".75"/>` +
    `</g>`;
}

function fruit(f) {
  const cx = f.vbox / 2, cy = f.cy, r = f.r, id = f.id;
  const clip = `<clipPath id="${id}-c"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`;
  // Harter Schatten-Halbmond unten rechts (Cartoon-Shading) + Glanz oben links.
  const shade = `<g clip-path="url(#${id}-c)"><circle cx="${cx - r * 0.18}" cy="${cy - r * 0.2}" r="${r * 1.02}" fill="none" stroke="${f.shade}" stroke-width="${r * 0.42}" transform="translate(${r * 0.2} ${r * 0.22})"/></g>`;
  const shine = `<ellipse cx="${cx - r * 0.42}" cy="${cy - r * 0.45}" rx="${r * 0.2}" ry="${r * 0.12}" fill="#fff" opacity=".85" transform="rotate(-35 ${cx - r * 0.42} ${cy - r * 0.45})"/>` +
    `<circle cx="${cx - r * 0.18}" cy="${cy - r * 0.62}" r="${r * 0.05}" fill="#fff" opacity=".85"/>`;
  let under = '', detail = '', top = '';
  const topY = cy - r;
  switch (id) {
    case 'grape':
      top = stem(cx, topY + 4, cx + 6, topY - 18, -4) + leaf(cx + 6, topY - 14, 30, -20);
      break;
    case 'cherry':
      // Zweite Kirsche angedeutet hinten links (kleiner, außerhalb der Hitbox nur oben).
      top = `<path d="M${cx} ${topY + 4} Q${cx - 6} ${topY - 36} ${cx + 22} ${topY - 54}" fill="none" stroke="${K}" stroke-width="${SW2 + 6}" stroke-linecap="round"/>` +
        `<path d="M${cx} ${topY + 4} Q${cx - 6} ${topY - 36} ${cx + 22} ${topY - 54}" fill="none" stroke="#6b8f2a" stroke-width="${SW2}" stroke-linecap="round"/>` +
        leaf(cx + 20, topY - 52, 32, 10, '#3ddc84');
      break;
    case 'straw': {
      const seeds = [];
      for (let yy = -0.55; yy <= 0.75; yy += 0.26) for (let xx = -0.75; xx <= 0.75; xx += 0.3) {
        const ox = xx + ((Math.round((yy + 1) * 10) % 2) ? 0.15 : 0);
        if (ox * ox + yy * yy > 0.62) continue;
        if (Math.abs(ox) < 0.36 && yy > -0.1 && yy < 0.42) continue; // Gesicht frei lassen
        seeds.push(`<path d="M${(cx + ox * r).toFixed(1)} ${(cy + yy * r - 4).toFixed(1)} q3 4 0 8 q-3 -4 0 -8z" fill="#ffe27a" stroke="${K}" stroke-width="1.6"/>`);
      }
      detail = `<g clip-path="url(#${id}-c)">${seeds.join('')}</g>`;
      // Grüne Blattkrone (Stern) oben auf dem Körper
      const pts = []; const n = 7, R1 = r * 0.5, R2 = r * 0.2, ky = topY + 10;
      for (let i = 0; i < n * 2; i++) { const a = Math.PI + (i / (n * 2)) * Math.PI; const rr = i % 2 ? R2 : R1; pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(ky + Math.sin(a) * rr * 0.75 + (i % 2 ? 0 : 8)).toFixed(1)}`); }
      top = `<path d="M${pts.join(' L')} L${cx + R1} ${ky + 8} Q${cx} ${ky + 26} ${cx - R1} ${ky + 8}Z" fill="#3ddc84" stroke="${K}" stroke-width="${SW2}" stroke-linejoin="round"/>` + stem(cx, ky - 2, cx + 4, ky - 24, 4);
      break;
    }
    case 'mand': {
      const dots = [];
      for (const [dx, dy] of [[-0.55, -0.2], [0.6, -0.35], [-0.35, 0.6], [0.45, 0.62], [0.1, -0.6], [-0.7, 0.3], [0.72, 0.15]]) dots.push(`<circle cx="${(cx + dx * r).toFixed(1)}" cy="${(cy + dy * r).toFixed(1)}" r="2.6" fill="${f.shade}"/>`);
      detail = `<g clip-path="url(#${id}-c)" opacity=".8">${dots.join('')}</g>`;
      top = `<circle cx="${cx}" cy="${topY + 4}" r="7" fill="#6b8f2a" stroke="${K}" stroke-width="${SW2 - 1}"/>` + leaf(cx + 4, topY + 2, 36, -25);
      break;
    }
    case 'apple':
      // Kerbe oben: leichte Mulde in Körperfarbe mit Ink-Bogen
      detail = `<path d="M${cx - 16} ${topY + 10} Q${cx} ${topY + 22} ${cx + 16} ${topY + 10}" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round" opacity=".35"/>`;
      top = stem(cx, topY + 16, cx - 4, topY - 20, 6) + leaf(cx - 2, topY - 10, 38, -15, '#3ddc84');
      break;
    case 'plum':
      detail = `<path d="M${cx + r * 0.1} ${topY + 6} Q${cx + r * 0.55} ${cy} ${cx + r * 0.12} ${cy + r - 6}" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round" opacity=".28"/>` +
        `<ellipse cx="${cx + r * 0.45}" cy="${cy - r * 0.35}" rx="${r * 0.18}" ry="${r * 0.3}" fill="#fff" opacity=".12"/>`;
      top = stem(cx, topY + 4, cx + 3, topY - 16, 4);
      break;
    case 'peach':
      detail = `<path d="M${cx - r * 0.05} ${topY + 6} Q${cx - r * 0.45} ${cy - r * 0.1} ${cx - r * 0.15} ${cy + r * 0.85}" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round" opacity=".3"/>` +
        `<g clip-path="url(#${id}-c)"><circle cx="${cx + r * 0.55}" cy="${cy + r * 0.45}" r="${r * 0.55}" fill="#ff8a80" opacity=".45"/></g>`;
      top = stem(cx - 2, topY + 6, cx + 2, topY - 12, 3) + leaf(cx + 2, topY - 6, 40, -12) + leaf(cx - 2, topY - 4, 30, 200);
      break;
    case 'pine': {
      const lines = [];
      for (let k = -4; k <= 4; k++) {
        lines.push(`<path d="M${cx + k * 26 - r} ${cy - r} l${2 * r} ${2 * r}" />`, `<path d="M${cx + k * 26 + r} ${cy - r} l${-2 * r} ${2 * r}" />`);
      }
      detail = `<g clip-path="url(#${id}-c)" fill="none" stroke="${f.shade}" stroke-width="5" opacity=".9">${lines.join('')}</g>` +
        `<g clip-path="url(#${id}-c)" fill="${K}" opacity=".25">${[[-.45, -.55], [.05, -.65], [.5, -.45], [-.7, .05], [.72, .1], [-.5, .62], [.5, .62], [0, .82]].map(([dx, dy]) => `<circle cx="${(cx + dx * r).toFixed(1)}" cy="${(cy + dy * r).toFixed(1)}" r="3"/>`).join('')}</g>`;
      const crown = [];
      for (const [a, len] of [[-150, 48], [-125, 60], [-90, 70], [-55, 60], [-30, 48]]) crown.push(`<path d="${leafPath(cx, topY + 14, len, a, 0.32)}" fill="#3ddc84" stroke="${K}" stroke-width="${SW2}" stroke-linejoin="round"/>`);
      top = crown.join('');
      break;
    }
    case 'coco': {
      const fib = [];
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; const x1 = cx + Math.cos(a) * r * 0.62, y1 = cy + Math.sin(a) * r * 0.62; const x2 = cx + Math.cos(a + 0.18) * r * 0.92, y2 = cy + Math.sin(a + 0.18) * r * 0.92; fib.push(`<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`); }
      detail = `<g clip-path="url(#${id}-c)" stroke="#c48a55" stroke-width="3.5" stroke-linecap="round" opacity=".7">${fib.join('')}</g>` +
        `<g fill="#4a2a12" stroke="${K}" stroke-width="2"><circle cx="${cx - 14}" cy="${topY + 22}" r="5"/><circle cx="${cx + 14}" cy="${topY + 22}" r="5"/><circle cx="${cx}" cy="${topY + 34}" r="5"/></g>`;
      break;
    }
    case 'melon': {
      const stripes = [];
      for (const k of [-3, -2, -1, 0, 1, 2, 3]) {
        const x = cx + k * r * 0.3;
        stripes.push(`<path d="M${x.toFixed(1)} ${cy - r - 4} Q${(x + k * 10 + 12).toFixed(1)} ${cy - r * 0.5} ${(x - 6).toFixed(1)} ${cy} T${x.toFixed(1)} ${cy + r + 4}" fill="none" stroke="#1f8f4c" stroke-width="${r * 0.12}" stroke-linecap="round"/>`);
      }
      detail = `<g clip-path="url(#${id}-c)">${stripes.join('')}</g>`;
      top = stem(cx, topY + 4, cx + 6, topY - 12, -6);
      break;
    }
  }
  // Gesicht auf ruhigem Untergrund (Ananas/Melone/Kokos: Gesichtsfeld leicht aufhellen)
  const faceBg = ['pine', 'melon', 'coco'].includes(id) ? `<ellipse cx="${cx}" cy="${cy + r * 0.2}" rx="${r * 0.5}" ry="${r * 0.36}" fill="${f.body}" opacity=".9"/>` : '';
  return `<?xml version="1.0"?>
<svg width="${f.vbox}" height="${f.vbox}" viewBox="0 0 ${f.vbox} ${f.vbox}" xmlns="http://www.w3.org/2000/svg"><defs>${clip}</defs>` +
    `<g stroke-linejoin="round">${under}` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f.body}"/>${shade}${detail}${faceBg}${shine}${face(cx, cy, r, f.blush)}` +
    `<circle cx="${cx}" cy="${cy}" r="${r - SW / 2 + 0.5}" fill="none" stroke="${K}" stroke-width="${SW}"/>` +
    `${top}</g></svg>\n`;
}

for (const f of F) writeFileSync(join(OUT, f.file), fruit(f));
console.log(`✓ ${F.length} Frucht-SVGs geschrieben nach ${OUT}`);
