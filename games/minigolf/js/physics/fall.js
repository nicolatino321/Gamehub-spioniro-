/**
 * fall.js – echte Schwerkraft nach dem Verlassen der Bahn und im Loch (nur Darstellung, keine Wertung).
 *
 *  • Absturz/Wasser: Der Ball fällt mit derselben Schwerkraft G weiter, prallt auf dem Gelände ab (gedämpft)
 *    oder taucht ins Wasser ein und sinkt. Kein Ausblenden mehr – erst der Rücksetz-Moment räumt auf.
 *  • Loch: Der Ball rollt über den Rand, wird von der Lochkante nach innen gelenkt (Kugel auf Kreisrand),
 *    fällt in den Schacht, prallt von der Wand und vom Boden ab und bleibt unten liegen.
 */
import { R, CUP_R, G } from '../core/const.js';

export const CUP_DEPTH = 0.26;
const SUB = 1 / 240;

/** Absturz: Zustand wird direkt am Ball (b) fortgeschrieben. ground(x,z) = Geländehöhe, water = Wasserhöhe. */
export function stepFall(f, b, dt, ground, water, ev) {
  f.t += dt;
  for (let t = 0; t < dt; t += SUB) {
    const h = Math.min(SUB, dt - t);
    if (f.sunk) { b.vy = Math.max(b.vy - 3 * h, -1.4); b.vx *= 1 - 3 * h; b.vz *= 1 - 3 * h; b.y += b.vy * h; b.x += b.vx * h; b.z += b.vz * h; continue; }
    b.vy -= G * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    const g = ground(b.x, b.z);
    if (b.y - R <= Math.max(g, water - 0.02) && b.vy < 0) {
      if (g < water - 0.02) {                 // Wasser: eintauchen, abbremsen, sinken
        f.sunk = true; b.vx *= 0.35; b.vz *= 0.35; b.vy = Math.max(b.vy * 0.25, -1.2);
        ev && ev({ t: 'splash', x: b.x, y: water, z: b.z, v: -b.vy });
      } else {                                // Gelände: abprallen, rollen, liegen bleiben
        b.y = g + R;
        const v = -b.vy;
        b.vy = v > 1.1 ? v * 0.32 : 0; b.vx *= 0.7; b.vz *= 0.7;
        if (v > 1.1) ev && ev({ t: 'thud', x: b.x, y: b.y, z: b.z, v });
        else { b.vx *= 0.85; b.vz *= 0.85; if (Math.abs(b.vx) + Math.abs(b.vz) < 0.15) f.still = (f.still || 0) + h; }
      }
    }
  }
}

/** Loch-Schacht: Start an der aktuellen Ballposition/-geschwindigkeit. */
export function createDrop(cup, x, y, z, vx, vz) {
  return { cup, x, y, z, vx, vz, vy: 0, t: 0, inShaft: false, rest: false, bounced: 0 };
}
export function stepDrop(d, dt, ev) {
  d.t += dt;
  const c = d.cup, inner = CUP_R - R, floorY = c.h - CUP_DEPTH + R;
  for (let t = 0; t < dt; t += SUB) {
    const h = Math.min(SUB, dt - t);
    if (d.rest) break;
    let dx = d.x - c.x, dz = d.z - c.z, dist = Math.hypot(dx, dz) || 1e-6;
    const nx = dx / dist, nz = dz / dist;
    if (!d.inShaft) {
      // Auf der Fläche/Lochkante: Kugel auf Kreisrand. Mitte noch innerhalb von inner → fällt hinein.
      if (dist > inner) {
        const dd = dist - CUP_R;
        const rim = dist < CUP_R + R ? c.h + Math.sqrt(Math.max(0, R * R - dd * dd)) : c.h + R;
        // Neigung der Kante zieht den Ball zur Lochmitte
        const slope = dist < CUP_R ? Math.min(2.5, -dd / Math.sqrt(Math.max(1e-4, R * R - dd * dd))) : 0;
        if (slope > 0) { d.vx -= nx * G * slope * 0.55 * h; d.vz -= nz * G * slope * 0.55 * h; }
        d.vx *= 1 - 0.8 * h; d.vz *= 1 - 0.8 * h;
        d.x += d.vx * h; d.z += d.vz * h;
        d.y = Math.max(rim, d.y + d.vy * h); d.vy = 0;
        if (d.y <= c.h + R * 0.02 + 1e-3 && dist < CUP_R) { d.inShaft = true; }
        if (dist > CUP_R + R * 2) { /* weit weg: einfach liegen lassen */ }
        continue;
      }
      d.inShaft = true;
    }
    // Im Schacht: freier Fall, Wand und Boden dämpfen
    d.vy -= G * h;
    d.x += d.vx * h; d.z += d.vz * h; d.y += d.vy * h;
    dx = d.x - c.x; dz = d.z - c.z; dist = Math.hypot(dx, dz) || 1e-6;
    if (dist > inner && d.y < c.h + R * 0.3) {
      const wx = dx / dist, wz = dz / dist;
      d.x = c.x + wx * inner; d.z = c.z + wz * inner;
      const vn = d.vx * wx + d.vz * wz;
      if (vn > 0) { d.vx -= (1 + 0.35) * vn * wx; d.vz -= (1 + 0.35) * vn * wz; ev && ev({ t: 'cupwall', v: vn }); }
    }
    if (d.y <= floorY) {
      d.y = floorY;
      const v = -d.vy;
      if (v > 0.9 && d.bounced < 3) { d.vy = v * 0.28; d.bounced++; d.vx *= 0.7; d.vz *= 0.7; ev && ev({ t: 'cupfloor', v }); }
      else { d.vy = 0; d.vx *= 0.8; d.vz *= 0.8; if (Math.abs(d.vx) + Math.abs(d.vz) < 0.05) d.rest = true; }
    }
  }
  return d;
}
