/**
 * ballskins.js – der Golfball und seine Darstellung.
 *
 *  • Farbige Bälle (einfarbig oder mit Muster), glatt und glänzend – ohne Mulden.
 *    Die „Ballfarbe“ (Index in BALL_SKINS) wird im Profil/Lobby/Netz übertragen; Ring am Boden, Namensschild und
 *    Silhouette hinter Wänden nehmen die Hauptfarbe des Balls.
 *  • ballImage() zeichnet den Ball als Bild (Lobby/Menüs), golfBump()/golfBaseTexture() liefern die Texturen fürs 3D-Modell.
 *
 * Freischaltbare Bälle (später, z. B. per Geheimcode):
 *   { id: 'gold', name: 'Gold', base: 0xffc933, secret: true }            → farbiger Golfball
 *   { …, pattern: 'swirl', accent: 0x7cf0d0 }                              → Muster (stripes | bands | dots | check | swirl)
 *   { …, texture: '/games/minigolf/img/ball-gold.png' }                    → eigene Textur (equirektangulär, 256×128)
 *   Ein Eintrag mit secret:true erscheint erst in der Auswahl, wenn unlockSkin('gold') aufgerufen wurde (localStorage 'mgUnlocked').
 */
const THREE = globalThis.THREE;

export const BALL_SKINS = [
  { id: 'white', name: 'Weiß', base: 0xffffff },
  { id: 'yellow', name: 'Gelb', base: 0xffd23f },
  { id: 'red', name: 'Rot', base: 0xff6b6b },
  { id: 'blue', name: 'Blau', base: 0x4dd4ff },
  { id: 'green', name: 'Grün', base: 0x7cf08a },
  { id: 'violet', name: 'Lila', base: 0xc59bff },
  { id: 'orange', name: 'Orange', base: 0xff9f43 },
  { id: 'pink', name: 'Rosa', base: 0xff7ac4 },
  { id: 'stripes', name: 'Streifen', base: 0xffffff, accent: 0xe8403a, pattern: 'stripes' },
  { id: 'bands', name: 'Bänder', base: 0x3a8fe8, accent: 0xffffff, pattern: 'bands' },
  { id: 'dots', name: 'Punkte', base: 0xffd23f, accent: 0xe8403a, pattern: 'dots' },
  { id: 'check', name: 'Karo', base: 0x25282f, accent: 0xf4f4f4, pattern: 'check' },
  { id: 'swirl', name: 'Wirbel', base: 0x7a4ee0, accent: 0x7cf0d0, pattern: 'swirl' },
  { id: 'mint', name: 'Minze', base: 0x7cf0d0, accent: 0xffffff, pattern: 'dots' },
];
export const BALL_COLORS = BALL_SKINS.map(s => s.base);          // Markierfarbe je Index
export const SOLID_COUNT = 8;                                      // die ersten acht sind einfarbig (zufällige Vorgabe)
const skinOf = i => BALL_SKINS[((Number(i) || 0) % BALL_SKINS.length + BALL_SKINS.length) % BALL_SKINS.length];
export const colorCss = i => '#' + skinOf(i).base.toString(16).padStart(6, '0');
export const skinName = i => skinOf(i).name;

/* ───── Freischaltung (für spätere Geheimcodes) ───── */
export function unlockedIds() { try { return JSON.parse(localStorage.getItem('mgUnlocked') || '[]'); } catch (_) { return []; } }
export function unlockSkin(id) { try { const l = unlockedIds(); if (!l.includes(id)) { l.push(id); localStorage.setItem('mgUnlocked', JSON.stringify(l)); } } catch (_) {} }
export const isAvailable = i => { const s = skinOf(i); return !s.secret || unlockedIds().includes(s.id); };
export const availableIndexes = () => BALL_SKINS.map((_, i) => i).filter(isAvailable);

/* ───── Muster/Textur für freischaltbare Bälle (optional) ───── */
const hex = n => '#' + n.toString(16).padStart(6, '0');
function drawPattern(x, s, W, H) {
  x.fillStyle = hex(s.base); x.fillRect(0, 0, W, H);
  x.fillStyle = hex(s.accent || 0xffffff);
  if (s.pattern === 'stripes') { for (let i = 0; i < 8; i += 2) x.fillRect(i * W / 8, 0, W / 8, H); }
  else if (s.pattern === 'bands') { x.fillRect(0, H * 0.3, W, H * 0.14); x.fillRect(0, H * 0.56, W, H * 0.14); }
  else if (s.pattern === 'dots') { for (let r = 0; r < 5; r++) for (let c = 0; c < 10; c++) { x.beginPath(); x.ellipse((c + (r % 2 ? 0.5 : 0)) * W / 10, (r + 0.5) * H / 5, H / 11 / Math.max(0.55, Math.sin(Math.PI * (r + 0.5) / 5)), H / 11, 0, 0, 7); x.fill(); } }
  else if (s.pattern === 'check') { for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) if ((r + c) & 1) x.fillRect(c * W / 8, r * H / 4, W / 8, H / 4); }
  else if (s.pattern === 'swirl') { x.lineWidth = H / 9; x.strokeStyle = hex(s.accent || 0xffffff); for (let k = 0; k < 3; k++) { x.beginPath(); for (let i = 0; i <= 64; i++) { const t = i / 64, px = t * W, py = H * (k + 0.5) / 3 + Math.sin(t * Math.PI * 4 + k * 1.3) * H / 11; i ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke(); } }
}
const BASE = new Map(), BASE_CANVAS = new Map();
/** Farb-/Musterbild (512×256) eines Balls. */
function baseCanvas(i) {
  const s = skinOf(i);
  let c = BASE_CANVAS.get(s.id);
  if (c) return c;
  c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (s.pattern) drawPattern(x, s, 512, 256); else { x.fillStyle = hex(s.base); x.fillRect(0, 0, 512, 256); }
  BASE_CANVAS.set(s.id, c);
  return c;
}
/** Dreh-Textur für das 3D-Modell (Farbe/Muster; bei eigener Bilddatei diese). */
export function golfBaseTexture(i) {
  const s = skinOf(i);
  let t = BASE.get(s.id);
  if (!t) {
    t = s.texture ? new THREE.TextureLoader().load(s.texture) : new THREE.CanvasTexture(baseCanvas(i));
    t.anisotropy = 8; BASE.set(s.id, t);
  }
  return t;
}
export const golfBaseColor = 0xf6f6f1;

/* ───── 2D-Bild des Balls (Lobby/Menüs): beleuchtete Kugel mit Glanzpunkt ───── */
const IMG = new Map();
export function ballImage(i, px = 64) {
  const s = skinOf(i), key = s.id + '@' + px;
  if (IMG.has(key)) return IMG.get(key);
  const S = px * 2;
  const out = document.createElement('canvas'); out.width = out.height = S;
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(S, S);
  const tex = baseCanvas(i).getContext('2d').getImageData(0, 0, 512, 256).data;
  const L = (() => { const v = [-0.5, 0.62, 0.62], l = Math.hypot(...v); return v.map(a => a / l); })();
  const yaw = -0.7, pitch = 0.3, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = (x + 0.5) / S * 2 - 1, ny = 1 - (y + 0.5) / S * 2, r2 = nx * nx + ny * ny;
    if (r2 > 1) continue;
    const nz = Math.sqrt(1 - r2), o = (y * S + x) * 4;
    const y1 = ny * cp - nz * sp, z1 = ny * sp + nz * cp, x2 = nx * cy + z1 * sy, z2 = -nx * sy + z1 * cy;
    const lon = Math.atan2(x2, z2), lat = Math.asin(Math.max(-1, Math.min(1, y1)));
    const ti = (Math.min(255, Math.max(0, ((Math.PI / 2 - lat) / Math.PI * 256) | 0)) * 512 + Math.min(511, Math.max(0, ((lon + Math.PI) / (2 * Math.PI) * 512) | 0))) * 4, ink = [tex[ti], tex[ti + 1], tex[ti + 2]];
    const d = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const shade = 0.5 + 0.55 * d;
    const hx = L[0], hy = L[1], hz = L[2] + 1, hl = Math.hypot(hx, hy, hz);
    const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 42) * 0.5;
    const rim = Math.pow(1 - nz, 3) * 0.15;
    const k = shade - rim;
    img.data[o] = Math.min(255, ink[0] * k + spec * 255);
    img.data[o + 1] = Math.min(255, ink[1] * k + spec * 255);
    img.data[o + 2] = Math.min(255, ink[2] * k + spec * 255);
    img.data[o + 3] = 255 * Math.min(1, (1 - r2) * S * 0.5 + 0.1);
  }
  ctx.putImageData(img, 0, 0);
  // Rand: dünne dunkle Kontur, darin die Markierfarbe des Spielers
  ctx.lineWidth = S * 0.05; ctx.strokeStyle = '#150f2b';
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - ctx.lineWidth / 2, 0, 7); ctx.stroke();
  const url = out.toDataURL('image/png');
  IMG.set(key, url);
  return url;
}
