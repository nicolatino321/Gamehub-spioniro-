/**
 * textures.js – prozedurale Canvas-Texturen (keine Bilddateien).
 * Alles deterministisch (eigener kleiner Zufallsgenerator), damit Strecken auf
 * allen Geräten gleich aussehen.
 */
const T = () => globalThis.THREE;

function prng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTex(c, repeat = true, aniso = 4) {
  const t = new (T().CanvasTexture)(c);
  if (repeat) { t.wrapS = t.wrapT = T().RepeatWrapping; }
  t.anisotropy = aniso;
  return t;
}

const hex = n => '#' + n.toString(16).padStart(6, '0');

function speckle(ctx, w, h, rnd, count, colors, size = [1, 2]) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const s = size[0] + rnd() * (size[1] - size[0]);
    ctx.fillRect(rnd() * w, rnd() * h, s, s);
  }
}

/**
 * Asphalt im Low-Poly-Stil: ruhige Fläche, wenige großflächige Flicken,
 * klare Randlinien und gestrichelte Mittellinie. u quer (0..1), v längs (1 Kachel = 12 m).
 */
export function roadTexture(asphalt = 0x4a4b52, line = 0xf4f1e6, aniso = 8) {
  const W = 256, H = 512, c = canvas(W, H), x = c.getContext('2d');
  const rnd = prng(7);
  x.fillStyle = hex(asphalt); x.fillRect(0, 0, W, H);
  // großflächige, kantige Flicken statt Körnung
  for (let i = 0; i < 4; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.03)';
    const px = W * (0.12 + rnd() * 0.7), py = rnd() * H, w = 30 + rnd() * 60, h = 40 + rnd() * 120;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + w, py + h * 0.2); x.lineTo(px + w * 0.8, py + h); x.lineTo(px - w * 0.15, py + h * 0.7); x.closePath(); x.fill();
  }
  // Fahrspuren (leicht dunkler)
  x.fillStyle = 'rgba(0,0,0,0.05)';
  x.fillRect(W * 0.2, 0, W * 0.1, H); x.fillRect(W * 0.7, 0, W * 0.1, H);
  // Randlinien
  x.fillStyle = hex(line);
  x.fillRect(W * 0.025, 0, W * 0.024, H);
  x.fillRect(W * 0.951, 0, W * 0.024, H);
  // Mittellinie gestrichelt (4 m Strich / 8 m Lücke bei 12 m Kachel)
  x.fillRect(W * 0.491, 0, W * 0.018, H / 3);
  return toTex(c, true, aniso);
}

export function concreteTexture(aniso = 8) {
  const W = 256, H = 256, c = canvas(W, H), x = c.getContext('2d');
  const rnd = prng(11);
  x.fillStyle = '#85858c'; x.fillRect(0, 0, W, H);
  speckle(x, W, H, rnd, 5000, ['rgba(255,255,255,0.07)', 'rgba(0,0,0,0.08)'], [1, 2]);
  x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(0, 1); x.lineTo(W, 1); x.stroke();
  x.fillStyle = '#f4f1e6';
  x.fillRect(W * 0.025, 0, W * 0.022, H); x.fillRect(W * 0.953, 0, W * 0.022, H);
  return toTex(c, true, aniso);
}

export function gravelTexture(base = '#b8a07a') {
  const W = 256, H = 256, c = canvas(W, H), x = c.getContext('2d');
  const rnd = prng(23);
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 3800; i++) {
    const g = 120 + rnd() * 90;
    x.fillStyle = `rgba(${g + 20},${g},${g - 25},${0.35 + rnd() * 0.4})`;
    x.beginPath(); x.arc(rnd() * W, rnd() * H, 0.8 + rnd() * 2.2, 0, Math.PI * 2); x.fill();
  }
  return toTex(c);
}

/** Schanzenfläche: gelb-schwarze Schrägstreifen. */
export function rampTexture() {
  const W = 256, H = 256, c = canvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#f2c230'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#2b2733';
  for (let i = -4; i < 8; i++) {
    x.beginPath();
    x.moveTo(i * 64, H); x.lineTo(i * 64 + 32, H); x.lineTo(i * 64 + 32 + H, 0); x.lineTo(i * 64 + H, 0);
    x.closePath(); x.fill();
  }
  const rnd = prng(5);
  speckle(x, W, H, rnd, 1500, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.08)'], [1, 2]);
  return toTex(c);
}

/** Boost-Feld: leuchtende Pfeile (Chevrons) in Fahrtrichtung (+v). */
export function boostTexture() {
  const W = 128, H = 256, c = canvas(W, H), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#ff7a1a'); g.addColorStop(0.5, '#ffb43a'); g.addColorStop(1, '#ff7a1a');
  x.fillStyle = '#3a1d10'; x.fillRect(0, 0, W, H);
  x.fillStyle = g;
  for (let k = 0; k < 2; k++) {
    const y0 = k * H / 2;
    x.beginPath();
    x.moveTo(W * 0.12, y0 + H * 0.36); x.lineTo(W * 0.5, y0 + H * 0.12); x.lineTo(W * 0.88, y0 + H * 0.36);
    x.lineTo(W * 0.88, y0 + H * 0.48); x.lineTo(W * 0.5, y0 + H * 0.24); x.lineTo(W * 0.12, y0 + H * 0.48);
    x.closePath(); x.fill();
  }
  x.strokeStyle = 'rgba(255,220,150,0.9)'; x.lineWidth = 6; x.strokeRect(3, -10, W - 6, H + 20);
  return toTex(c);
}

/** Start/Ziel: Schachbrett. */
export function checkerTexture() {
  const c = canvas(128, 32), x = c.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
    x.fillStyle = (i + j) % 2 ? '#1d1b22' : '#f6f4ee';
    x.fillRect(i * 8, j * 8, 8, 8);
  }
  const t = toTex(c);
  t.magFilter = T().NearestFilter;
  return t;
}

/** Curbs: rot/weiße Blöcke. */
export function curbTexture() {
  const c = canvas(64, 128), x = c.getContext('2d');
  x.fillStyle = '#f2efe8'; x.fillRect(0, 0, 64, 128);
  x.fillStyle = '#d6453b'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, 62, 64, 3); x.fillRect(0, 126, 64, 2);
  return toTex(c);
}

/** Banner-Schrift für das Startportal. */
export function bannerTexture(text, bg = '#211a42', fg = '#ffd23f') {
  const c = canvas(1024, 128), x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 1024, 128);
  x.fillStyle = fg;
  x.font = '700 78px Fredoka, Nunito, system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 512, 68);
  x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(0, 0, 1024, 8); x.fillRect(0, 120, 1024, 8);
  const t = toTex(c, false);
  return t;
}

/** Partikelform im Low-Poly-Stil: Sechseck (Staub/Rauch) mit leicht hellerer Mitte. */
export function hexTexture(size = 64) {
  const c = canvas(size, size), x = c.getContext('2d');
  const r = size * 0.46, m = size / 2;
  x.beginPath();
  for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; x[k ? 'lineTo' : 'moveTo'](m + Math.cos(a) * r, m + Math.sin(a) * r); }
  x.closePath();
  x.fillStyle = 'rgba(255,255,255,0.78)'; x.fill();
  x.beginPath();
  for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; x[k ? 'lineTo' : 'moveTo'](m + Math.cos(a) * r * 0.55, m + Math.sin(a) * r * 0.55 - r * 0.12); }
  x.closePath();
  x.fillStyle = 'rgba(255,255,255,1)'; x.fill();
  return toTex(c, false);
}

/** Partikelform: Raute (Funken). */
export function diamondTexture(size = 64) {
  const c = canvas(size, size), x = c.getContext('2d');
  const m = size / 2;
  x.beginPath(); x.moveTo(m, 2); x.lineTo(size - 10, m); x.lineTo(m, size - 2); x.lineTo(10, m); x.closePath();
  x.fillStyle = 'rgba(255,255,255,0.85)'; x.fill();
  x.beginPath(); x.moveTo(m, 14); x.lineTo(size - 20, m); x.lineTo(m, size - 14); x.lineTo(20, m); x.closePath();
  x.fillStyle = '#ffffff'; x.fill();
  return toTex(c, false);
}

/** Kurvenschild: weiße Pfeile auf Rot. */
export function chevronTexture() {
  const c = canvas(128, 64), x = c.getContext('2d');
  x.fillStyle = '#d13d35'; x.fillRect(0, 0, 128, 64);
  x.fillStyle = '#ffffff';
  for (let k = 0; k < 2; k++) {
    const o = 22 + k * 48;
    x.beginPath(); x.moveTo(o, 10); x.lineTo(o + 26, 32); x.lineTo(o, 54); x.lineTo(o + 12, 54); x.lineTo(o + 38, 32); x.lineTo(o + 12, 10); x.closePath(); x.fill();
  }
  return toTex(c, false);
}

/** Namensschild für Gegner. */
export function nameTagTexture(name, color = '#ffd23f') {
  const c = canvas(256, 64), x = c.getContext('2d');
  x.font = '700 30px Nunito, Fredoka, system-ui, sans-serif';
  const w = Math.min(244, x.measureText(name).width + 34);
  x.fillStyle = 'rgba(21,15,43,0.78)';
  const r = 18, x0 = 128 - w / 2;
  x.beginPath(); x.moveTo(x0 + r, 8); x.lineTo(x0 + w - r, 8); x.quadraticCurveTo(x0 + w, 8, x0 + w, 8 + r); x.lineTo(x0 + w, 56 - r); x.quadraticCurveTo(x0 + w, 56, x0 + w - r, 56); x.lineTo(x0 + r, 56); x.quadraticCurveTo(x0, 56, x0, 56 - r); x.lineTo(x0, 8 + r); x.quadraticCurveTo(x0, 8, x0 + r, 8); x.fill();
  x.fillStyle = color; x.beginPath(); x.arc(x0 + 16, 32, 6, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#fff7ea'; x.textAlign = 'left'; x.textBaseline = 'middle';
  x.fillText(name, x0 + 28, 33, w - 36);
  return toTex(c, false);
}
