/**
 * ballskins.js – der Golfball und seine Darstellung.
 *
 *  • Farbige Bälle (einfarbig oder mit Muster), glatt und glänzend – ohne Mulden.
 *    Die „Ballfarbe“ (Index in BALL_SKINS) wird im Profil/Lobby/Netz übertragen. Darum neue Bälle IMMER hinten
 *    anhängen, nie umsortieren. Ring am Boden, Namensschild und Silhouette nehmen die Markierfarbe (mark || base).
 *  • ballImage() zeichnet den Ball als Bild (Lobby/Menüs), golfBaseTexture() liefert die Textur fürs 3D-Modell.
 *  • Texturen sind equirektangulär (512×256): x = Längengrad (Mitte = Vorderseite), y = Breitengrad (oben = Nordpol).
 *    Am Äquator sind 81,5 px = 1 rad in beide Richtungen – dort gezeichnete Kreise bleiben rund.
 *
 * Geheimbälle: secret:true → erscheinen erst nach Eingabe des passenden Geheimcodes (siehe SECRET_CODES).
 *   decal: '/pfad/bild.png' → Bild wird vorne (und kleiner hinten) auf den Ball gedruckt, solange es fehlt,
 *   sieht man nur das Grundmuster.
 */
const THREE = globalThis.THREE;

export const BALL_SKINS = [
  // 0–7: einfarbig (zufällige Vorgabe für neue Spieler)
  { id: 'white', name: 'Klassik', base: 0xfbfaf4, mark: 0xffffff },
  { id: 'yellow', name: 'Sonne', base: 0xffd23f },
  { id: 'red', name: 'Kirsche', base: 0xff5a5f },
  { id: 'blue', name: 'Ozean', base: 0x3fb7ff },
  { id: 'green', name: 'Limette', base: 0x6ee07a },
  { id: 'violet', name: 'Flieder', base: 0xb98cff },
  { id: 'orange', name: 'Mandarine', base: 0xff9a3c },
  { id: 'pink', name: 'Bubblegum', base: 0xff7ac4 },
  // 8–13: Muster (Reihenfolge bleibt wegen der Netz-Indizes erhalten)
  { id: 'stripes', name: 'Streifen', base: 0xffffff, accent: 0xe8403a, pattern: 'stripes', mark: 0xe8403a },
  { id: 'bands', name: 'Bänder', base: 0x2f7fe0, accent: 0xffffff, pattern: 'bands' },
  { id: 'dots', name: 'Punkte', base: 0xffd23f, accent: 0xe8403a, pattern: 'dots' },
  { id: 'check', name: 'Zielflagge', base: 0x25282f, accent: 0xf4f4f4, pattern: 'check', mark: 0xf4f4f4 },
  { id: 'swirl', name: 'Wirbel', base: 0x7a4ee0, accent: 0x7cf0d0, pattern: 'swirl' },
  { id: 'mint', name: 'Minze', base: 0x7cf0d0, accent: 0xffffff, pattern: 'dots' },
  // 14+: Designs
  { id: 'eight', name: 'Billard 8', base: 0x1b1b24, pattern: 'eight', mark: 0x8a8aa0 },
  { id: 'tennis', name: 'Tennisball', base: 0xd8f03c, accent: 0xffffff, pattern: 'tennis' },
  { id: 'melon', name: 'Wassermelone', base: 0x47b04b, accent: 0x1f6b2c, pattern: 'melon' },
  { id: 'rainbow', name: 'Regenbogen', base: 0xff5a5f, pattern: 'rainbow', mark: 0xffd23f },
  { id: 'galaxy', name: 'Galaxie', base: 0x1a1446, accent: 0xb98cff, pattern: 'galaxy', mark: 0xb98cff },
  { id: 'lava', name: 'Lava', base: 0x3a0d0d, accent: 0xff7a1a, pattern: 'lava', mark: 0xff7a1a },
  { id: 'candy', name: 'Zuckerstange', base: 0xffffff, accent: 0xe8304a, pattern: 'candy', mark: 0xe8304a },
  { id: 'ladybug', name: 'Marienkäfer', base: 0xe8303a, accent: 0x15121c, pattern: 'ladybug' },
  { id: 'earth', name: 'Erdball', base: 0x2c7be5, accent: 0x55b85a, pattern: 'earth' },
  { id: 'disco', name: 'Discokugel', base: 0xc9d1de, pattern: 'disco', mark: 0xe6ecf5 },
  { id: 'smiley', name: 'Smiley', base: 0xffd23f, pattern: 'smiley' },
  { id: 'gold', name: 'Gold', base: 0xffc933, accent: 0xfff1a8, pattern: 'gold', secret: true },
  { id: 'secret', name: 'Geheimball', base: 0x1a1446, accent: 0xffd23f, pattern: 'galaxy', mark: 0xffd23f, decal: '/games/minigolf/img/secret-ball.png', secret: true },
];
export const BALL_COLORS = BALL_SKINS.map(s => s.mark != null ? s.mark : s.base);   // Markierfarbe je Index
export const SOLID_COUNT = 8;                                      // die ersten acht sind einfarbig (zufällige Vorgabe)

/* ───── Eigene Bälle (Secret-Codes aus der Admin-Konsole, supabase/schema/89_admin_konsole.sql) ─────
 * Ein eigener Ball hat statt einer Listennummer den Schlüssel 'x:<id>' (so sehen ihn auch Mitspieler, die ihn nicht
 * besitzen – die Definition reist im Profil/Match mit). Definition: { id, name, base:'#rrggbb', accent, pattern, image_id }.
 * customSkin(def, decalUrl, owned) meldet ihn an (Aufdruck = Bild-URL bzw. data:-URL) und gibt den Schlüssel zurück. */
const CUSTOM = new Map();
export const isCustom = i => typeof i === 'string' && i.startsWith('x:');
const hexNum = (h, d) => /^#[0-9a-f]{6}$/i.test(String(h || '')) ? parseInt(String(h).slice(1), 16) : d;
const CUSTOM_PATTERNS = ['stripes', 'bands', 'dots', 'check', 'swirl', 'rainbow', 'galaxy', 'lava', 'candy', 'gold'];
export function customSkin(def, decalUrl, owned) {
  if (!def || !/^[a-z0-9]{4,24}$/i.test(String(def.id || ''))) return null;
  const key = 'x:' + def.id, old = CUSTOM.get(key);
  const pattern = CUSTOM_PATTERNS.includes(def.pattern) ? def.pattern : undefined;
  const base = hexNum(def.base, 0xffffff), accent = hexNum(def.accent, 0xffffff);
  const skin = { id: 'x' + def.id, name: String(def.name || 'Eigener Ball').slice(0, 24), base, accent, pattern, mark: pattern ? accent : undefined,
    decal: decalUrl || undefined, custom: true, def: { id: def.id, name: def.name, base: def.base, accent: def.accent, pattern: def.pattern, image_id: def.image_id }, owned: !!(owned || (old && old.owned)) };
  const sameLook = old && old.base === skin.base && old.accent === skin.accent && old.pattern === skin.pattern && old.name === skin.name;
  if (sameLook && old.decal === skin.decal) { old.owned = skin.owned; return key; }
  if (sameLook) {
    // nur der Aufdruck kam dazu (Bild nachgeladen): vorhandene 3D-Textur behalten und neu zeichnen
    old.decal = skin.decal; old.owned = skin.owned;
    DECAL.delete(old.id); BASE_CANVAS.delete(old.id);
    for (const k of [...IMG.keys()]) if (k.startsWith(old.id + '@')) IMG.delete(k);
    const t = BASE.get(old.id); if (t) { t.image = baseCanvas(key); t.needsUpdate = true; }
    listeners.forEach(fn => { try { fn(old.id); } catch (_) {} });
    return key;
  }
  dropSkinCache(skin.id);
  CUSTOM.set(key, skin);
  listeners.forEach(fn => { try { fn(skin.id); } catch (_) {} });
  return key;
}
export const customDef = i => (isCustom(i) && CUSTOM.get(i) ? CUSTOM.get(i).def : null);
const skinOf = i => isCustom(i) ? (CUSTOM.get(i) || BALL_SKINS[0])
  : BALL_SKINS[((Number(i) || 0) % BALL_SKINS.length + BALL_SKINS.length) % BALL_SKINS.length];
export const colorOf = i => { const s = skinOf(i); return s.mark != null ? s.mark : s.base; };
export const colorCss = i => '#' + colorOf(i).toString(16).padStart(6, '0');
export const skinName = i => skinOf(i).name;

/* ───── Geheimcodes ─────
 * Nur SHA-256-Prüfsummen stehen im Code (der Code selbst nicht). Neue Prüfsumme erzeugen:
 *   node -e "console.log(require('crypto').createHash('sha256').update('MEINCODE').digest('hex'))"
 * (Code vorher in Großbuchstaben, ohne Leerzeichen.)
 */
const SECRET_CODES = {
  'bd96eb7d20da877b9531aa44914ae5eed6026dd67d3bf4fec840d8fdcb5d3a69': 'secret',
  'd2f6d93d5bed60b1effa2779a135df142047ca2ef068f4ef9af89981241858db': 'gold',
};
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, '');
async function sha256(t) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}
/** Code prüfen und Ball freischalten. → Index des Balls oder -1 */
export async function redeemCode(code) {
  const n = normCode(code);
  if (n.length < 3 || !(crypto && crypto.subtle)) return -1;
  const id = SECRET_CODES[await sha256(n)];
  if (!id) return -1;
  unlockSkin(id);
  return BALL_SKINS.findIndex(s => s.id === id);
}

/* ───── Freischaltung ───── */
export function unlockedIds() { try { return JSON.parse(localStorage.getItem('mgUnlocked') || '[]'); } catch (_) { return []; } }
export function unlockSkin(id) { try { const l = unlockedIds(); if (!l.includes(id)) { l.push(id); localStorage.setItem('mgUnlocked', JSON.stringify(l)); } } catch (_) {} }
/** Wer welchen Ball hat:
 *   • die acht einfarbigen (0–7) hat jeder von Anfang an,
 *   • Geheimbälle (secret) per Geheimcode (nur auf diesem Gerät),
 *   • Admins haben automatisch alle (Geheimbälle hier, den Rest liefert der Server),
 *   • alle anderen schaltet das Levelsystem frei (Minigolf-Runden online, Level – Server: supabase/schema/88_progression.sql,
 *     Schlüssel 'ball.<id>'). Gesperrte Bälle werden nirgends angezeigt. Ohne Konto: nur die einfarbigen. */
const isAdmin = () => { const A = globalThis.SpioniroAccount; return !!(A && A.isLoggedIn && A.isLoggedIn() && A.getSnapshot && A.getSnapshot()?.role === 'dev'); };
const progressHas = id => { const P = globalThis.SpioniroProgress; return !!(P && P.has && P.has('ball.' + id)); };
export const isAvailable = i => {
  if (isCustom(i)) { const c = CUSTOM.get(i); return !!(c && c.owned); }
  const k = ((Number(i) || 0) % BALL_SKINS.length + BALL_SKINS.length) % BALL_SKINS.length, s = BALL_SKINS[k];
  if (s.secret) return isAdmin() || unlockedIds().includes(s.id);
  return k < SOLID_COUNT || progressHas(s.id);
};
export const availableIndexes = () => BALL_SKINS.map((_, i) => i).filter(isAvailable).concat(Array.from(CUSTOM.keys()).filter(isAvailable));

/* ───── Muster ───── */
const hex = n => '#' + n.toString(16).padStart(6, '0');
function rnd(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Kreis, der auf der Kugel rund aussieht (horizontal mit 1/cos(Breite) gestreckt), wird über die Naht gespiegelt. */
function blob(x, W, H, u, v, r) {
  const lat = (0.5 - v / H) * Math.PI, sx = 1 / Math.max(0.18, Math.cos(lat));
  for (const off of [0, -W, W]) { x.beginPath(); x.ellipse(u + off, v, r * sx, r, 0, 0, 7); x.fill(); }
}
function drawPattern(x, s, W, H) {
  const A = hex(s.accent || 0xffffff);
  x.fillStyle = hex(s.base); x.fillRect(0, 0, W, H);
  x.fillStyle = A; x.strokeStyle = A;
  const p = s.pattern;
  if (p === 'stripes') { for (let i = 0; i < 8; i += 2) x.fillRect(i * W / 8, 0, W / 8, H); }
  else if (p === 'bands') { x.fillRect(0, H * 0.3, W, H * 0.14); x.fillRect(0, H * 0.56, W, H * 0.14); }
  else if (p === 'dots') { for (let r = 0; r < 5; r++) for (let c = 0; c < 10; c++) blob(x, W, H, (c + (r % 2 ? 0.5 : 0)) * W / 10, (r + 0.5) * H / 5, H / 13); }
  else if (p === 'check') { for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) if ((r + c) & 1) x.fillRect(c * W / 8, r * H / 4, W / 8, H / 4); }
  else if (p === 'swirl') { x.lineWidth = H / 9; for (let k = 0; k < 3; k++) { x.beginPath(); for (let i = 0; i <= 64; i++) { const t = i / 64, px = t * W, py = H * (k + 0.5) / 3 + Math.sin(t * Math.PI * 4 + k * 1.3) * H / 11; i ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke(); } }
  else if (p === 'eight') {
    // schwarze Billardkugel mit weißem Kreis und „8“ vorne
    x.fillStyle = '#fff'; blob(x, W, H, W / 2, H / 2, 46);
    x.fillStyle = '#1b1b24'; x.font = '700 62px Fredoka, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('8', W / 2, H / 2 + 3);
    x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(0, 0, W, H * 0.12);
  }
  else if (p === 'tennis') {
    // Filzkugel mit geschwungener weißer Naht
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#e6f75a'); g.addColorStop(1, '#bfdc2a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.lineWidth = 9; x.strokeStyle = '#fbfff0'; x.lineCap = 'round';
    x.beginPath(); for (let i = 0; i <= 128; i++) { const t = i / 128, px = t * W, py = H / 2 + Math.sin(t * Math.PI * 4) * H * 0.3; i ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke();
  }
  else if (p === 'melon') {
    for (let i = 0; i < 12; i++) { x.beginPath(); const cx = (i + 0.5) * W / 12; x.moveTo(cx, 0); for (let k = 0; k <= 16; k++) { const y = k / 16 * H; x.lineTo(cx + Math.sin(k * 1.3 + i) * 6, y); } x.lineWidth = 15; x.stroke(); }
    x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(0, 0, W, H * 0.06);
  }
  else if (p === 'rainbow') {
    const C = ['#ff5a5f', '#ff9a3c', '#ffd23f', '#6ee07a', '#3fb7ff', '#6c63ff', '#b98cff'];
    C.forEach((c, i) => { x.fillStyle = c; x.fillRect(0, i * H / C.length, W, H / C.length + 1); });
  }
  else if (p === 'galaxy') {
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#120d36'); g.addColorStop(0.5, '#3b1d72'); g.addColorStop(1, '#0d2a5c'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const r = rnd(7);
    for (let i = 0; i < 9; i++) { x.fillStyle = `rgba(${150 + r() * 100 | 0},${80 + r() * 90 | 0},255,.16)`; blob(x, W, H, r() * W, H * (0.2 + r() * 0.6), 20 + r() * 34); }
    for (let i = 0; i < 160; i++) { x.fillStyle = r() < 0.15 ? hex(s.accent || 0xffffff) : '#fff'; const sz = r() < 0.1 ? 2.6 : 1.3; x.fillRect(r() * W, r() * H, sz, sz); }
  }
  else if (p === 'lava') {
    const r = rnd(11);
    x.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      x.strokeStyle = i % 3 ? '#ff7a1a' : '#ffd23f'; x.lineWidth = 3 + r() * 5;
      let px = r() * W, py = r() * H; x.beginPath(); x.moveTo(px, py);
      for (let k = 0; k < 5; k++) { px += (r() - 0.5) * 70; py += (r() - 0.5) * 40; x.lineTo(px, py); }
      x.stroke();
    }
    x.fillStyle = 'rgba(255,140,40,.25)'; for (let i = 0; i < 10; i++) blob(x, W, H, r() * W, H * (0.25 + r() * 0.5), 10 + r() * 18);
  }
  else if (p === 'candy') {
    x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
    for (let i = -8; i < 24; i++) { x.beginPath(); const o = i * 44; x.moveTo(o, 0); x.lineTo(o + 22, 0); x.lineTo(o + 22 - H * 0.7, H); x.lineTo(o - H * 0.7, H); x.closePath(); x.fill(); }
    x.restore();
  }
  else if (p === 'ladybug') {
    // Kopf (schwarz) vorne oben, roter Panzer mit Mittelnaht und Punkten
    x.fillStyle = A; x.fillRect(W * 0.5 - 2, 0, 4, H);
    x.fillRect(0, 0, W, H * 0.12);
    const pts = [[0.36, 0.35], [0.64, 0.35], [0.3, 0.62], [0.7, 0.62], [0.44, 0.8], [0.56, 0.8], [0.08, 0.5], [0.92, 0.5], [0.2, 0.3], [0.8, 0.3]];
    for (const [u, v] of pts) blob(x, W, H, u * W, v * H, 15);
  }
  else if (p === 'earth') {
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#e8f6ff'); g.addColorStop(0.1, '#2c7be5'); g.addColorStop(0.9, '#2c7be5'); g.addColorStop(1, '#e8f6ff'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const r = rnd(3);
    for (let c = 0; c < 8; c++) {
      const cu = r() * W, cv = H * (0.25 + r() * 0.5);
      for (let k = 0; k < 9; k++) { x.fillStyle = k % 4 ? '#55b85a' : '#3c9a46'; blob(x, W, H, cu + (r() - 0.5) * 70, cv + (r() - 0.5) * 50, 10 + r() * 16); }
    }
    x.fillStyle = 'rgba(255,255,255,.55)'; for (let i = 0; i < 14; i++) blob(x, W, H, r() * W, H * (0.15 + r() * 0.7), 4 + r() * 7);
  }
  else if (p === 'disco') {
    const r = rnd(5), cw = W / 32, ch = H / 16;
    for (let j = 0; j < 16; j++) for (let i = 0; i < 32; i++) { const l = 150 + r() * 100 | 0; x.fillStyle = r() < 0.06 ? ['#ff7ac4', '#3fb7ff', '#ffd23f'][i % 3] : `rgb(${l},${l + 4 > 255 ? 255 : l + 4},${Math.min(255, l + 14)})`; x.fillRect(i * cw + 1, j * ch + 1, cw - 2, ch - 2); }
  }
  else if (p === 'smiley') {
    x.fillStyle = '#2b1d00';
    blob(x, W, H, W / 2 - 24, H / 2 - 16, 8); blob(x, W, H, W / 2 + 24, H / 2 - 16, 8);
    x.lineWidth = 7; x.strokeStyle = '#2b1d00'; x.lineCap = 'round'; x.beginPath(); x.arc(W / 2, H / 2 - 2, 34, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
    x.fillStyle = 'rgba(255,120,80,.35)'; blob(x, W, H, W / 2 - 44, H / 2 + 8, 9); blob(x, W, H, W / 2 + 44, H / 2 + 8, 9);
  }
  else if (p === 'gold') {
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#fff1a8'); g.addColorStop(0.35, '#ffc933'); g.addColorStop(0.7, '#d99a12'); g.addColorStop(1, '#ffe27a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 6; i++) x.fillRect(i * W / 6, 0, 6, H);
  }
}

/* ───── Aufdruck (Bild) für Geheimbälle ───── */
const DECAL = new Map();          // id → Image (geladen) | 'loading' | 'missing'
const listeners = new Set();
/** Zwischengespeicherte Bilder/Texturen eines Balls verwerfen (eigener Ball geändert) */
function dropSkinCache(id) {
  DECAL.delete(id); BASE_CANVAS.delete(id);
  for (const k of [...IMG.keys()]) if (k.startsWith(id + '@')) IMG.delete(k);
  BASE.delete(id);   // laufende 3D-Bälle behalten ihre Textur bis zur nächsten Bahn
}
/** Wird aufgerufen, wenn ein Ball-Bild fertig geladen ist (Menübilder neu zeichnen). */
export function onSkinsChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }
// Neuer Stand vom Levelsystem (z. B. Ball nach einer Runde freigeschaltet) → Auswahl neu zeichnen
if (typeof document !== 'undefined') document.addEventListener('spioniro:progress', () => { for (const fn of listeners) { try { fn(); } catch (_) {} } });
function loadDecal(s) {
  if (!s.decal || DECAL.has(s.id)) return;
  DECAL.set(s.id, 'loading');
  const img = new Image();
  img.onload = () => {
    DECAL.set(s.id, img);
    BASE_CANVAS.delete(s.id);
    for (const k of [...IMG.keys()]) if (k.startsWith(s.id + '@')) IMG.delete(k);
    const t = BASE.get(s.id);
    if (t && t.image) { const c = baseCanvas(s.custom ? 'x:' + s.def.id : BALL_SKINS.indexOf(s)); t.image = c; t.needsUpdate = true; }
    listeners.forEach(fn => { try { fn(s.id); } catch (_) {} });
  };
  img.onerror = () => DECAL.set(s.id, 'missing');
  img.src = s.decal;
}
function drawDecal(x, img, W, H) {
  // vorne groß (≈ 110° breit), hinten klein – auf dem Äquator bleibt das Bild unverzerrt
  const draw = (cx, size) => {
    const k = Math.min(size / img.width, size / img.height), w = img.width * k, h = img.height * k;
    x.save(); x.beginPath(); x.ellipse(cx, H / 2, w / 2 + 2, h / 2 + 2, 0, 0, 7); x.clip();
    x.drawImage(img, cx - w / 2, H / 2 - h / 2, w, h); x.restore();
  };
  draw(W / 2, 156);
  draw(0, 84); draw(W, 84);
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
  loadDecal(s);
  const d = DECAL.get(s.id);
  if (d && typeof d === 'object') drawDecal(x, d, 512, 256);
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
  const yaw = 0, pitch = 0, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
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
  ctx.lineWidth = S * 0.05; ctx.strokeStyle = '#150f2b';
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - ctx.lineWidth / 2, 0, 7); ctx.stroke();
  const url = out.toDataURL('image/png');
  IMG.set(key, url);
  return url;
}
