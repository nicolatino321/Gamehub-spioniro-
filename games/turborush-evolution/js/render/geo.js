/**
 * geo.js – kleine Geometrie-Helfer für THREE r128 (ohne BufferGeometryUtils).
 */
const T = () => globalThis.THREE;

/** Baut eine BufferGeometry aus Arrays. */
export function makeGeo(pos, idx, opts = {}) {
  const g = new (T().BufferGeometry)();
  g.setAttribute('position', new (T().Float32BufferAttribute)(pos, 3));
  if (opts.uv) g.setAttribute('uv', new (T().Float32BufferAttribute)(opts.uv, 2));
  if (opts.color) g.setAttribute('color', new (T().Float32BufferAttribute)(opts.color, 3));
  if (opts.normal) g.setAttribute('normal', new (T().Float32BufferAttribute)(opts.normal, 3));
  if (idx) g.setIndex(idx);
  if (!opts.normal) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Fügt mehrere Geometrien (mit optionaler Farbe je Teil) zu einer nicht-indizierten zusammen. */
export function mergeGeos(parts) {
  let count = 0;
  const prepared = parts.map(p => {
    const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone());
    if (p.matrix) g.applyMatrix4(p.matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    count += g.attributes.position.count;
    return { g, color: p.color };
  });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
  let o = 0;
  for (const { g, color } of prepared) {
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    const c = new (T().Color)(color ?? 0xffffff);
    const C = g.attributes.color ? g.attributes.color.array : null;
    for (let i = 0; i < g.attributes.position.count; i++) {
      pos[(o + i) * 3] = P[i * 3]; pos[(o + i) * 3 + 1] = P[i * 3 + 1]; pos[(o + i) * 3 + 2] = P[i * 3 + 2];
      nor[(o + i) * 3] = N[i * 3]; nor[(o + i) * 3 + 1] = N[i * 3 + 1]; nor[(o + i) * 3 + 2] = N[i * 3 + 2];
      col[(o + i) * 3] = C ? C[i * 3] * c.r : c.r; col[(o + i) * 3 + 1] = C ? C[i * 3 + 1] * c.g : c.g; col[(o + i) * 3 + 2] = C ? C[i * 3 + 2] * c.b : c.b;
    }
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new (T().BufferGeometry)();
  out.setAttribute('position', new (T().BufferAttribute)(pos, 3));
  out.setAttribute('normal', new (T().BufferAttribute)(nor, 3));
  out.setAttribute('color', new (T().BufferAttribute)(col, 3));
  out.computeBoundingSphere();
  return out;
}

export function mat4(x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  const m = new (T().Matrix4)();
  const q = new (T().Quaternion)().setFromEuler(new (T().Euler)(rx, ry, rz));
  m.compose(new (T().Vector3)(x, y, z), q, new (T().Vector3)(sx, sy, sz));
  return m;
}

/**
 * Streifen entlang der Strecke: für jeden Knoten eine Querschnittsliste von
 * Punkten [x,y,z] (gleiche Länge je Knoten). closed=true schließt den Ring.
 * vAlong(i) liefert die v-Koordinate; uAcross(k) die u-Koordinate.
 */
export function stripGeo(sections, { closed = true, uAcross = null, vAlong = null, colors = null, flip = false, include = null }) {
  const n = sections.length, m = sections[0].length;
  const pos = [], uv = [], col = [], idx = [];
  const segs = closed ? n : n - 1;
  let vi = 0;
  for (let i = 0; i < segs; i++) {
    if (include && !include(i)) continue;
    const a = sections[i], b = sections[(i + 1) % n];
    const va = vAlong ? vAlong(i, false) : i, vb = vAlong ? vAlong(i, true) : i + 1;
    const base = vi;
    for (let k = 0; k < m; k++) {
      pos.push(a[k][0], a[k][1], a[k][2]);
      uv.push(uAcross ? uAcross(k) : k / (m - 1), va);
      if (colors) { const c = colors(i, k); col.push(c[0], c[1], c[2]); }
    }
    for (let k = 0; k < m; k++) {
      pos.push(b[k][0], b[k][1], b[k][2]);
      uv.push(uAcross ? uAcross(k) : k / (m - 1), vb);
      if (colors) { const c = colors((i + 1) % n, k); col.push(c[0], c[1], c[2]); }
    }
    for (let k = 0; k < m - 1; k++) {
      const a0 = base + k, a1 = base + k + 1, b0 = base + m + k, b1 = base + m + k + 1;
      if (flip) idx.push(a0, a1, b0, a1, b1, b0);
      else idx.push(a0, b0, a1, a1, b0, b1);
    }
    vi += 2 * m;
  }
  if (!pos.length) return null;
  return makeGeo(pos, idx, { uv, color: colors ? col : null });
}

export function hexToRgb(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
