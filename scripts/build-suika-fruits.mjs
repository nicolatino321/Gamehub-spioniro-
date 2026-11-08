#!/usr/bin/env node
/**
 * build-suika-fruits.mjs – erzeugt die zehn Suika-Früchte im Cartoon-Stil der Plattform.
 *
 * Stil: flache, kräftige Farben mit Cel-Schatten (dunklere Sichel unten rechts), weißer Glanzpunkt,
 * Tinten-Kontur (#150f2b) an Stielen/Blättern und ein einheitliches Gesicht. Die Kontur des Fruchtkörpers
 * zeichnet game.js selbst mit konstanter Pixelbreite auf das Canvas (drawBodyOutline).
 *
 * Die Geometrie MUSS zu FRUITS in game.js passen (vbox, bodyR, bodyCy, visualRadius): Der Körper ist immer ein
 * Kreis mit Radius bodyR um (vbox/2, bodyCy), Stiele/Blätter ragen darüber hinaus. So bleiben Hitboxen, Größen
 * und Physik unverändert. Breiten von Stielen/Konturen werden aus „CSS-Pixeln im Spiel“ in SVG-Einheiten
 * umgerechnet (u = 0,9 · visualRadius / bodyR), damit kleine und große Früchte gleich dicke Linien haben.
 *
 * Aufruf: node scripts/build-suika-fruits.mjs   → schreibt games/suika/assets/*.svg
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const K = '#150f2b';                       // Cartoon-Ink
const n = x => +x.toFixed(2);

// ── Bausteine ────────────────────────────────────────────────────────────────
// Seed-Zufall für Texturen (immer dasselbe Ergebnis)
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function leaf(x, y, len, ang, T, c = {}) {
  const light = c.light || '#5be685', dark = c.dark || '#2cb862', h = len * (c.slim || 0.44);
  const upper = `M0 0 C${n(len * .25)} ${n(-h)} ${n(len * .75)} ${n(-h * .95)} ${n(len)} 0Z`;
  const lower = `M0 0 C${n(len * .25)} ${n(h)} ${n(len * .75)} ${n(h * .95)} ${n(len)} 0Z`;
  const full = `M0 0 C${n(len * .25)} ${n(-h)} ${n(len * .75)} ${n(-h * .95)} ${n(len)} 0 C${n(len * .75)} ${n(h * .95)} ${n(len * .25)} ${n(h)} 0 0Z`;
  return `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(ang)})"><path d="${lower}" fill="${dark}"/><path d="${upper}" fill="${light}"/>` +
    `<path d="M${n(len * .1)} 0 L${n(len * .72)} 0" stroke="${dark}" stroke-width="${n(T * .5)}" stroke-linecap="round" fill="none"/>` +
    `<path d="${full}" fill="none" stroke="${K}" stroke-width="${n(T)}" stroke-linejoin="round"/></g>`;
}
// Zwei Blätter, die direkt oben auf der Frucht sitzen (ohne Stiel)
function crown(cx, y, r, T, lenL, lenR, aL = -146, aR = -36, c) {
  return leaf(cx - .02 * r, y, r * lenL, aL, T, c) + leaf(cx + .02 * r, y, r * lenR, aR, T, c);
}
function stem(d, w, T, color = '#b0703c') {
  return `<path d="${d}" fill="none" stroke="${K}" stroke-width="${n(w + 2 * T)}" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(w)}" stroke-linecap="round"/>`;
}
function face(cx, cy, r, fs = 1) {
  const e = r * 0.25, ex = r * 0.075 * fs, ey = r * 0.1 * fs, g = r * 0.03 * fs;
  const mw = r * 0.12 * fs, my = cy + r * 0.17 * fs;
  return `<g>` +
    `<ellipse cx="${n(cx - e)}" cy="${n(cy - r * .02)}" rx="${n(ex)}" ry="${n(ey)}" fill="${K}"/>` +
    `<ellipse cx="${n(cx + e)}" cy="${n(cy - r * .02)}" rx="${n(ex)}" ry="${n(ey)}" fill="${K}"/>` +
    `<circle cx="${n(cx - e + ex * .35)}" cy="${n(cy - r * .02 - ey * .35)}" r="${n(g)}" fill="#fff"/>` +
    `<circle cx="${n(cx + e + ex * .35)}" cy="${n(cy - r * .02 - ey * .35)}" r="${n(g)}" fill="#fff"/>` +
    `<path d="M${n(cx - mw)} ${n(my)} Q${n(cx)} ${n(my + mw * 2.1)} ${n(cx + mw)} ${n(my)}Z" fill="${K}" stroke="${K}" stroke-width="${n(r * .012)}" stroke-linejoin="round"/>` +
    `<ellipse cx="${n(cx)}" cy="${n(my + mw * 1.15)}" rx="${n(mw * .5)}" ry="${n(mw * .3)}" fill="#ff7a96"/>` +
    `<ellipse cx="${n(cx - r * .42 * fs)}" cy="${n(cy + r * .17 * fs)}" rx="${n(r * .105 * fs)}" ry="${n(r * .058 * fs)}" fill="#ff6f91" opacity=".6"/>` +
    `<ellipse cx="${n(cx + r * .42 * fs)}" cy="${n(cy + r * .17 * fs)}" rx="${n(r * .105 * fs)}" ry="${n(r * .058 * fs)}" fill="#ff6f91" opacity=".6"/></g>`;
}
function gloss(cx, cy, r) {
  return `<ellipse cx="${n(cx - r * .42)}" cy="${n(cy - r * .46)}" rx="${n(r * .22)}" ry="${n(r * .115)}" fill="#fff" opacity=".95" transform="rotate(-42 ${n(cx - r * .42)} ${n(cy - r * .46)})"/>` +
    `<circle cx="${n(cx - r * .66)}" cy="${n(cy - r * .2)}" r="${n(r * .045)}" fill="#fff" opacity=".95"/>`;
}

// ── Früchte ──────────────────────────────────────────────────────────────────
// file, vbox, r (= bodyR), cy (= bodyCy), vr (= visualRadius) · MÜSSEN zu FRUITS in game.js passen.
const FRUITS = [
  { file: '01-grape.svg',      vbox: 220, r: 66, cy: 138, vr: 22,  base: '#b784ff', dark: '#7a45d8', fs: 1.4 },
  { file: '02-cherry.svg',     vbox: 220, r: 62, cy: 140, vr: 28,  base: '#ff3f6c', dark: '#c4154c', fs: 1.3 },
  { file: '03-strawberry.svg', vbox: 220, r: 76, cy: 130, vr: 35,  base: '#ff5b76', dark: '#d62d5a', fs: 1.15 },
  { file: '04-mandarine.svg',  vbox: 220, r: 78, cy: 128, vr: 42,  base: '#ffa31f', dark: '#ee640c', fs: 1.1 },
  { file: '05-apple.svg',      vbox: 220, r: 78, cy: 132, vr: 50,  base: '#95e45c', dark: '#52b53a', fs: 1.05 },
  { file: '06-plum.svg',       vbox: 220, r: 76, cy: 128, vr: 60,  base: '#6f60e6', dark: '#3f2eb0', fs: 1 },
  { file: '07-peach.svg',      vbox: 220, r: 78, cy: 132, vr: 72,  base: '#ffbd94', dark: '#ff7d85', fs: 1 },
  { file: '08-pineapple.svg',  vbox: 220, r: 76, cy: 138, vr: 85,  base: '#ffd740', dark: '#f0a21a', fs: 1 },
  { file: '09-coconut.svg',    vbox: 220, r: 86, cy: 125, vr: 100, base: '#bd7a42', dark: '#7b4521', fs: 1 },
  { file: '10-watermelon.svg', vbox: 240, r: 86, cy: 125, vr: 118, base: '#58df8c', dark: '#25a55b', fs: 1 },
];

function build(f, i) {
  const cx = f.vbox / 2, cy = f.cy, r = f.r, top = cy - r;
  const u = 0.9 * f.vr / r;                       // CSS-Pixel pro SVG-Einheit im Spiel
  const T = 2.5 / u;                              // Tinten-Kontur an Stielen/Blättern
  const stemW = (4.2 + f.vr * 0.035) / u;
  const R = rng(1000 + i * 77);
  let extra = '', parts = '', under = '', defsExtra = '';

  // Muster (liegen im Körper, vor dem Gesicht)
  const faceZone = (x, y) => Math.abs(x) < 0.52 && y > -0.2 && y < 0.5;
  const scatter = (count, draw, minDist = 0.16) => {
    const pts = []; let guard = 0;
    while (pts.length < count && guard++ < 800) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 0.9, x = Math.cos(a) * d, y = Math.sin(a) * d;
      if (faceZone(x, y)) continue;
      if (pts.some(p => Math.hypot(p[0] - x, p[1] - y) < minDist)) continue;
      pts.push([x, y]);
    }
    return pts.map(p => draw(cx + p[0] * r, cy + p[1] * r, p)).join('');
  };

  switch (i) {
    case 0: { // Traube
      parts = crown(cx, top + .05 * r, r, T, .5, .6);
      extra = `<circle cx="${n(cx + .5 * r)}" cy="${n(cy + .45 * r)}" r="${n(r * .055)}" fill="#fff" opacity=".35"/>`;
      break;
    }
    case 1: { // Kirsche
      under = `<ellipse cx="${n(cx)}" cy="${n(top + .07 * r)}" rx="${n(r * .13)}" ry="${n(r * .05)}" fill="${f.dark}"/>`;
      parts = crown(cx, top + .05 * r, r, T, .5, .6, -150, -32);
      break;
    }
    case 2: { // Erdbeere: Samen + Blätterkrone
      extra = scatter(13, (x, y, p) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(r * .04)}" ry="${n(r * .065)}" fill="#ffe680" transform="rotate(${n(p[0] * 40)} ${n(x)} ${n(y)})"/>`, 0.2);
      parts = [-165, -128, -90, -52, -15].map((a, k) => leaf(cx, top + .08 * r, r * (k === 2 ? .7 : k % 2 ? .66 : .58), a, T, { slim: .38 })).join('') +
        stem(`M${n(cx)} ${n(top + .07 * r)} L${n(cx + .01 * r)} ${n(top - .015 * r)}`, stemW * .7, T * .9, '#4fc86a');
      break;
    }
    case 3: { // Mandarine: Poren, Stielansatz, Blatt
      extra = scatter(26, (x, y) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * .014)}" fill="#d9540a" opacity=".5"/>`, 0.13);
      under = `<ellipse cx="${n(cx)}" cy="${n(top + .05 * r)}" rx="${n(r * .16)}" ry="${n(r * .055)}" fill="#d9540a" opacity=".7"/>`;
      parts = crown(cx, top + .05 * r, r, T, .4, .55, -152, -32);
      break;
    }
    case 4: { // Apfel (grün)
      under = `<ellipse cx="${n(cx)}" cy="${n(top + .06 * r)}" rx="${n(r * .2)}" ry="${n(r * .06)}" fill="${f.dark}"/>`;
      parts = crown(cx, top + .06 * r, r, T, .46, .56, -150, -34);
      break;
    }
    case 5: { // Pflaume: Naht + Wachsglanz
      extra = `<path d="M${n(cx)} ${n(top + .08 * r)} C${n(cx + .16 * r)} ${n(cy - .5 * r)} ${n(cx + .16 * r)} ${n(cy + .4 * r)} ${n(cx + .02 * r)} ${n(cy + .88 * r)}" fill="none" stroke="${f.dark}" stroke-width="${n(r * .035)}" stroke-linecap="round" opacity=".7"/>`;
      parts = crown(cx, top + .05 * r, r, T, .46, .56, -148, -34);
      break;
    }
    case 6: { // Pfirsich: Wange + Naht
      defsExtra = '<radialGradient id="cheek"><stop offset="0" stop-color="#ff7f93" stop-opacity=".75"/><stop offset=".6" stop-color="#ff7f93" stop-opacity=".35"/><stop offset="1" stop-color="#ff7f93" stop-opacity="0"/></radialGradient>';
      extra = `<ellipse cx="${n(cx + .5 * r)}" cy="${n(cy - .2 * r)}" rx="${n(r * .62)}" ry="${n(r * .78)}" fill="url(#cheek)" transform="rotate(25 ${n(cx + .5 * r)} ${n(cy - .2 * r)})"/>` +
        `<path d="M${n(cx)} ${n(top + .08 * r)} C${n(cx + .14 * r)} ${n(cy - .5 * r)} ${n(cx + .14 * r)} ${n(cy + .4 * r)} ${n(cx + .01 * r)} ${n(cy + .88 * r)}" fill="none" stroke="${f.dark}" stroke-width="${n(r * .03)}" stroke-linecap="round" opacity=".55"/>`;
      parts = crown(cx, top + .05 * r, r, T, .5, .56, -158, -24);
      break;
    }
    case 7: { // Ananas: Rautenmuster + Blätterkrone
      let g = '';
      for (let k = -8; k <= 8; k++) {
        const s = k * r * .3;
        g += `<path d="M${n(cx + s - r * 2)} ${n(cy - r * 2)} L${n(cx + s + r * 2)} ${n(cy + r * 2)}M${n(cx + s + r * 2)} ${n(cy - r * 2)} L${n(cx + s - r * 2)} ${n(cy + r * 2)}" />`;
      }
      extra = `<g stroke="#cf8410" stroke-width="${n(r * .028)}" opacity=".6" fill="none">${g}</g>`;
      parts = [-172, -8, -150, -30, -128, -52, -108, -72, -90].map((a, k) => {
        const len = r * (k < 2 ? .5 : k < 4 ? .6 : k < 6 ? .68 : k < 8 ? .74 : .8);
        return leaf(cx, top + .06 * r, len, a, T, k % 2 ? { slim: .24, light: '#5be685', dark: '#25a85b' } : { slim: .24, light: '#43d97a', dark: '#1f9a55' });
      }).join('');
      break;
    }
    case 8: { // Kokosnuss: Fasern + Spross
      extra = scatter(34, (x, y, p) => `<path d="M${n(x)} ${n(y)} q${n(r * .05)} ${n(r * .04)} ${n(r * .02)} ${n(r * .11)}" fill="none" stroke="#6a3a1a" stroke-width="${n(r * .02)}" stroke-linecap="round" opacity=".55" transform="rotate(${n(p[0] * 50)} ${n(x)} ${n(y)})"/>`, 0.14);
      parts = leaf(cx, top + .04 * r, r * .4, -150, T) + leaf(cx, top + .04 * r, r * .44, -30, T) + leaf(cx, top + .04 * r, r * .38, -90, T);
      break;
    }
    case 9: { // Wassermelone: Streifen
      let s = '';
      for (const xo of [-.98, -.62, .62, .98]) {
        s += `<path d="M${n(cx + xo * r * .72)} ${n(cy - r * 1.05)} C${n(cx + xo * r * 1.2)} ${n(cy - r * .4)} ${n(cx + xo * r * 1.2)} ${n(cy + r * .4)} ${n(cx + xo * r * .72)} ${n(cy + r * 1.05)}" fill="none" stroke="#168043" stroke-width="${n(r * .17)}" stroke-linecap="round" opacity=".85"/>`;
      }
      extra = s;
      parts = crown(cx, top + .05 * r, r, T, .4, .5, -156, -28);
      break;
    }
  }

  const clipId = 'b';
  return `<?xml version="1.0"?>\n<svg width="${f.vbox}" height="${f.vbox}" viewBox="0 0 ${f.vbox} ${f.vbox}" xmlns="http://www.w3.org/2000/svg">` +
    `<defs><clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>${defsExtra}</defs>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f.dark}"/>` +
    `<g clip-path="url(#${clipId})"><circle cx="${n(cx - r * .1)}" cy="${n(cy - r * .12)}" r="${r}" fill="${f.base}"/>${extra}</g>` +
    under + gloss(cx, cy, r) + face(cx, cy, r, f.fs) + parts + `</svg>\n`;
}

FRUITS.forEach((f, i) => writeFileSync(join(ROOT, 'games', 'suika', 'assets', f.file), build(f, i)));
console.log(`✓ ${FRUITS.length} Früchte im Cartoon-Stil geschrieben (games/suika/assets)`);
