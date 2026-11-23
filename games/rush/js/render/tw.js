/**
 * tw.js – „Tile Writer“: schreibt Low-Poly-Dreiecke mit Vertexfarben direkt in vorab angelegte
 * Float32Arrays. Für Geometrie, die im Lauf ständig neu gebaut wird (Streckenkacheln) – ohne neue
 * Puffer auf der GPU und ohne Speicherwachstum. Gleiche API wie GB aus dem Minigolf (tri/quad/box).
 */
const THREE = globalThis.THREE;
const _c = new THREE.Color();

export function rgb(hex, light = 0) {
  _c.setHex(hex);
  if (light) _c.offsetHSL(0, 0, light);
  return [_c.r, _c.g, _c.b];
}
export function mix(a, b, t) {
  const A = new THREE.Color(a), B = new THREE.Color(b);
  return A.lerp(B, t).getHex();
}

export class TW {
  constructor(capVerts) {
    this.cap = capVerts;
    this.pos = new Float32Array(capVerts * 3);
    this.col = new Float32Array(capVerts * 3);
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pa = new THREE.BufferAttribute(this.pos, 3); this.pa.setUsage(THREE.DynamicDrawUsage);
    this.ca = new THREE.BufferAttribute(this.col, 3); this.ca.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pa);
    g.setAttribute('color', this.ca);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(capVerts * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.geo = g;
  }
  reset() { this.n = 0; }
  v(x, y, z, c) {
    if (this.n >= this.cap) return;
    const i = this.n * 3;
    this.pos[i] = x; this.pos[i + 1] = y; this.pos[i + 2] = z;
    this.col[i] = c[0]; this.col[i + 1] = c[1]; this.col[i + 2] = c[2];
    this.n++;
  }
  tri(a, b, c, col) {
    if (this.n + 3 > this.cap) return;
    this.v(a[0], a[1], a[2], col); this.v(b[0], b[1], b[2], col); this.v(c[0], c[1], c[2], col);
  }
  triV(a, b, c, ca, cb, cc) {
    if (this.n + 3 > this.cap) return;
    this.v(a[0], a[1], a[2], ca); this.v(b[0], b[1], b[2], cb); this.v(c[0], c[1], c[2], cc);
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  quadV(a, b, c, d, ca, cb, cc, cd) { this.triV(a, b, c, ca, cb, cc); this.triV(a, c, d, ca, cc, cd); }
  /** Achsenparalleler Quader (ohne Boden): x0..x1, y0..y1, z0..z1; top: eigene Deckelfarbe. */
  box(x0, x1, y0, y1, z0, z1, col, top) {
    const t = top || col;
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], t);          // oben
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);        // vorne (+z)
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);        // hinten
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);        // links
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col);        // rechts
  }
  commit() {
    const g = this.geo;
    g.setDrawRange(0, this.n);
    // Flächennormalen (harte Facetten) nur für den genutzten Bereich
    const p = this.pos, nr = g.attributes.normal.array;
    for (let i = 0; i < this.n; i += 3) {
      const a = i * 3, b = a + 3, c = a + 6;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let k = 0; k < 9; k += 3) { nr[a + k] = nx; nr[a + k + 1] = ny; nr[a + k + 2] = nz; }
    }
    const upd = (attr) => { attr.updateRange.offset = 0; attr.updateRange.count = this.n * 3; attr.needsUpdate = true; };
    upd(this.pa); upd(this.ca); upd(g.attributes.normal);
  }
}
