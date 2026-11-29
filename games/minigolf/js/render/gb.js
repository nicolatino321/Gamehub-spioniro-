/**
 * gb.js – kleiner Geometrie-Baukasten für den Low-Poly-Look.
 * Alles wird als nicht-indizierte Dreiecke mit Vertexfarben gesammelt; computeVertexNormals()
 * ergibt dann Flächennormalen (harte Facetten). Viele Teile → eine Geometrie → wenige Draw Calls.
 */
const THREE = globalThis.THREE;
const _c = new THREE.Color();

export function colorOf(hex, tint = 0, light = 0) {
  _c.setHex(hex);
  if (tint) _c.offsetHSL(0, 0, tint);
  if (light) _c.multiplyScalar(1 + light);
  return [_c.r, _c.g, _c.b];
}

export class GB {
  constructor() { this.p = []; this.c = []; }
  get count() { return this.p.length / 3; }
  tri(a, b, c, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    const [r, g, bl] = Array.isArray(col) ? col : colorOf(col);
    this.c.push(r, g, bl, r, g, bl, r, g, bl);
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  /** Dreieck mit eigener Farbe je Ecke (weicher Farbverlauf, z. B. Böschung → Gelände). */
  triV(a, b, c, ca, cb, cc) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.c.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
  }
  quadV(a, b, c, d, ca, cb, cc, cd) { this.triV(a, b, c, ca, cb, cc); this.triV(a, c, d, ca, cc, cd); }
  /** Senkrechtes Prisma über einem Polygon (x,z). top: Farbe oder Funktion(i) für Facetten. */
  prism(poly, y0, y1, side, top, opts = {}) {
    const n = poly.length;
    let cx = 0, cz = 0; for (const p of poly) { cx += p[0]; cz += p[1]; } cx /= n; cz /= n;
    const peak = opts.peak || 0;
    // Umlaufrichtung des Polygons bestimmt, welche Seite „vorne“ ist – sonst stehen die Flächen von innen nach außen
    let area = 0;
    for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
    const flip = area > 0;
    for (let i = 0; i < n; i++) {
      const p = poly[i], q = poly[(i + 1) % n];
      const yt0 = typeof y1 === 'function' ? y1(i) : y1, yt1 = typeof y1 === 'function' ? y1((i + 1) % n) : y1;
      const sc = typeof side === 'function' ? side(i) : Array.isArray(side) && Array.isArray(side[0]) ? side[i % side.length] : side;
      if (flip) this.quad([q[0], y0, q[1]], [p[0], y0, p[1]], [p[0], yt0, p[1]], [q[0], yt1, q[1]], sc);
      else this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], yt1, q[1]], [p[0], yt0, p[1]], sc);
      if (top != null) {
        const tc = typeof top === 'function' ? top(i) : top;
        const ym = (typeof y1 === 'function' ? avgTop(y1, n) : y1) + peak;
        if (flip) this.tri([q[0], yt1, q[1]], [p[0], yt0, p[1]], [cx, ym, cz], tc);
        else this.tri([p[0], yt0, p[1]], [q[0], yt1, q[1]], [cx, ym, cz], tc);
      }
    }
  }
  cyl(cx, cz, y0, y1, r, seg, side, top, r1 = r) {
    const pts = [];
    for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; pts.push([Math.cos(a), Math.sin(a)]); }
    for (let i = 0; i < seg; i++) {
      const a = pts[i], b = pts[(i + 1) % seg];
      // Außenseite zeigt nach außen (Umlaufrichtung beachtet)
      this.quad([cx + b[0] * r, y0, cz + b[1] * r], [cx + a[0] * r, y0, cz + a[1] * r], [cx + a[0] * r1, y1, cz + a[1] * r1], [cx + b[0] * r1, y1, cz + b[1] * r1], side);
      if (top != null && r1 > 0.001) this.tri([cx + b[0] * r1, y1, cz + b[1] * r1], [cx + a[0] * r1, y1, cz + a[1] * r1], [cx, y1, cz], top);
    }
  }
  /** Quader: Mittelpunkt, Halbmaße, Drehung um y. */
  box(cx, cy, cz, hx, hy, hz, rot, col, topCol) {
    const c = Math.cos(rot || 0), s = Math.sin(rot || 0);
    const P = (x, z) => [cx + x * c - z * s, cz + x * s + z * c];
    const poly = [P(-hx, -hz), P(hx, -hz), P(hx, hz), P(-hx, hz)];
    this.prism(poly, cy - hy, cy + hy, col, topCol || col);
    // Boden
    this.quad([poly[0][0], cy - hy, poly[0][1]], [poly[1][0], cy - hy, poly[1][1]], [poly[2][0], cy - hy, poly[2][1]], [poly[3][0], cy - hy, poly[3][1]], col);
  }
  /** Fügt eine THREE-Geometrie mit Matrix und Farbe hinzu (z. B. Ikosaeder). */
  add(geom, matrix, col, jitter = 0) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      const tri = [];
      for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, i + k); if (matrix) v.applyMatrix4(matrix); tri.push([v.x, v.y, v.z]); }
      const cc = typeof col === 'function' ? col(i / 3, tri) : jitter ? colorOf(col, (hash(i) - 0.5) * jitter) : col;
      this.tri(tri[0], tri[1], tri[2], cc);
    }
    if (g !== geom) g.dispose();
  }
  /** smooth: Normalen gleicher Ecken mitteln (weich schattiert, z. B. die Spielfläche in Steilkurven und auf Hügeln). */
  build(smooth = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    if (smooth) {
      const P = this.p, nA = g.attributes.normal, acc = new Map(), key = i => Math.round(P[i * 3] * 500) + ',' + Math.round(P[i * 3 + 1] * 500) + ',' + Math.round(P[i * 3 + 2] * 500);
      for (let i = 0; i < nA.count; i++) {
        let nx = nA.getX(i), ny = nA.getY(i), nz = nA.getZ(i);
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }      // Fläche ist doppelseitig: Normalen nach oben ausrichten
        const k = key(i), q = acc.get(k);
        if (q) { q[0] += nx; q[1] += ny; q[2] += nz; } else acc.set(k, [nx, ny, nz]);
      }
      // Zurückschreiben mit der ursprünglichen Richtung (doppelseitiges Material dreht Rückseiten-Normalen im Shader selbst um)
      for (let i = 0; i < nA.count; i++) { const q = acc.get(key(i)), l = (Math.hypot(q[0], q[1], q[2]) || 1) * (nA.getY(i) < 0 ? -1 : 1); nA.setXYZ(i, q[0] / l, q[1] / l, q[2] / l); }
      nA.needsUpdate = true;
    }
    g.computeBoundingSphere();
    return g;
  }
}
function avgTop(f, n) { let s = 0; for (let i = 0; i < n; i++) s += f(i); return s / n; }
export function hash(i) { let x = Math.imul(i ^ 0x9E3779B9, 0x85EBCA6B); x ^= x >>> 13; x = Math.imul(x, 0xC2B2AE35); x ^= x >>> 16; return (x >>> 0) / 4294967296; }

/** Ikosaeder mit leicht verschobenen Ecken (Felsen, Baumkronen). */
export function lumpy(radius, detail, amount, seed) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.attributes.position;
  const map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = pos.getX(i).toFixed(3) + ',' + pos.getY(i).toFixed(3) + ',' + pos.getZ(i).toFixed(3);
    let f = map.get(key);
    if (f == null) { f = 1 + (hash(seed * 131 + map.size) - 0.5) * amount; map.set(key, f); }
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
  }
  return g;
}
