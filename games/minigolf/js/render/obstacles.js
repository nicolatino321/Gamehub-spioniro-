/**
 * obstacles.js – Modelle der beweglichen Hindernisse. update(t) ruft dieselbe Zustandsfunktion
 * (d.eval) wie die Physik auf → was man sieht, ist exakt das, woran der Ball abprallt.
 */
import { GB, colorOf } from './gb.js';

const THREE = globalThis.THREE;
const mat = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const colorHex = (hex, t = 0) => { const c = new THREE.Color(hex); if (t) c.offsetHSL(0, 0, t); return c.getHex(); };

/** Neigung der Bodenebene (gx, gz = Steigung in x bzw. z) als Drehung: lokale Y-Achse = Flächennormale. */
function tiltQ(gx, gz) {
  const nrm = new THREE.Vector3(-(gx || 0), 1, -(gz || 0)).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
}
function basis(n, t) {
  // X = quer (n), Y = oben, Z = −t (rechtshändig)
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(n[0], 0, n[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-t[0], 0, -t[1]));
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function buildObstacles(C, B) {
  const group = new THREE.Group();
  const items = [];
  const stat = new GB();
  for (const d of C.dyn) {
    if (d.t === 'windmill') {
      const n = [d.nx, d.nz], t = [d.tx, d.tz];
      const w = d.w, hl = d.hl, H = d.h;
      // Haus: Steinsockel, Putzwände mit Holzrahmen, Sturz über der Durchfahrt, Walmdach mit Firstbalken, Fenster und Achse zum Rotor
      const local = (a, b) => [d.x + d.tx * a + d.nx * b, d.z + d.tz * a + d.nz * b];
      const rect = (a0, a1, b0, b1) => [local(a0, b0), local(a1, b0), local(a1, b1), local(a0, b1)];
      const wallC = colorOf(0xf4e6c8), plinthC = colorOf(B.rock, 0.08), plinthT = colorOf(B.rock, 0.16), timber = colorOf(B.wood, -0.22), timberT = colorOf(B.wood, -0.1);
      const roofA = colorOf(B.accent, -0.16), roofB = colorOf(B.accent, -0.24), roofC = colorOf(B.accent, -0.2);
      const bo = w / 2 + 0.12, yL = H + 0.5, yE = H + 1.2, yR = H + 1.78;
      for (const side of [1, -1]) {
        const o = side * d.open / 2, ob = side * bo;
        const poly = [local(-hl, o), local(hl, o), local(hl, ob), local(-hl, ob)];
        const pr = side > 0 ? poly : poly.slice().reverse();
        stat.prism(pr, d.hLow - 0.06, H + 0.22, plinthC, plinthT);              // (Sockel bis zum tiefsten Bodenpunkt unter dem Haus)                    // Steinsockel
        // Putzwand innen leicht hinter Sockel/Holzrahmen (o + 0.012) → keine deckungsgleichen Flächen (Z-Fighting in der Durchfahrt)
        const oi = o + side * 0.012;
        const poly2 = [local(-hl + 0.01, oi), local(hl - 0.01, oi), local(hl - 0.01, ob - 0.01 * side), local(-hl + 0.01, ob - 0.01 * side)];
        stat.prism(side > 0 ? poly2 : poly2.slice().reverse(), H + 0.2, yL + 0.02, wallC, null);   // Putzwand
        // Holzrahmen: Eckpfosten außen, Pfosten an der Durchfahrt
        for (const [a0, a1, b0, b1] of [[-hl - 0.015, -hl + 0.05, ob - side * 0.06, ob + side * 0.005], [hl - 0.05, hl + 0.015, ob - side * 0.06, ob + side * 0.005], [-hl - 0.015, hl + 0.015, o - side * 0.006, o + side * 0.06]]) {
          const q = rect(a0, a1, b0, b1); stat.prism(side > 0 ? q : q.slice().reverse(), H + 0.22, yL + 0.02, timber, timberT);
        }
      }
      const full = rect(-hl, hl, -bo, bo);
      stat.prism(full, yL, yE, wallC, null);                                          // Obergeschoss über der Durchfahrt
      const beamBottom = rect(-hl - 0.02, hl + 0.02, -bo - 0.01, bo + 0.01);
      stat.prism(beamBottom, yL - 0.08, yL + 0.04, timber, timberT);                  // Sturzbalken
      stat.quad([beamBottom[0][0], yL - 0.08, beamBottom[0][1]], [beamBottom[3][0], yL - 0.08, beamBottom[3][1]], [beamBottom[2][0], yL - 0.08, beamBottom[2][1]], [beamBottom[1][0], yL - 0.08, beamBottom[1][1]], colorOf(0x6b5a48));
      for (const a of [-hl - 0.012, hl + 0.012]) {                                    // Querbänder (Fachwerk) vorn und hinten
        const q = rect(a - 0.012, a + 0.012, -bo, bo); stat.prism(q, yE - 0.1, yE, timber, timberT);
      }
      // Walmdach mit leichtem Überstand
      const ea = hl + 0.16, eb = bo + 0.14, rb = bo - 0.28;
      const E00 = local(-ea, -eb), E10 = local(ea, -eb), E11 = local(ea, eb), E01 = local(-ea, eb), RA = local(0, -rb), RB = local(0, rb);
      const V = (p, y) => [p[0], y, p[1]];
      stat.quad(V(E00, yE), V(E01, yE), V(RB, yR), V(RA, yR), roofA);                // Vorderseite
      stat.quad(V(E11, yE), V(E10, yE), V(RA, yR), V(RB, yR), roofB);                // Rückseite
      stat.tri(V(E10, yE), V(E00, yE), V(RA, yR), roofC);                            // Walm links
      stat.tri(V(E01, yE), V(E11, yE), V(RB, yR), roofC);                            // Walm rechts
      stat.quad(V(E00, yE), V(E10, yE), V(E10, yE - 0.07), V(E00, yE - 0.07), timber);   // Traufbretter
      stat.quad(V(E10, yE), V(E11, yE), V(E11, yE - 0.07), V(E10, yE - 0.07), timber);
      stat.quad(V(E11, yE), V(E01, yE), V(E01, yE - 0.07), V(E11, yE - 0.07), timber);
      stat.quad(V(E01, yE), V(E00, yE), V(E00, yE - 0.07), V(E01, yE - 0.07), timber);
      const ridge = rect(-0.03, 0.03, -rb, rb); stat.prism(ridge, yR - 0.04, yR + 0.02, timber, timberT);   // Firstbalken
      // Fenster vorn (Rahmen + Scheibe) und eine Luke hinten
      for (const [a, sg] of [[-hl, -1], [hl, 1]]) {
        const fr = rect(a - 0.025 * (sg > 0 ? 0 : 1) , a + 0.025 * (sg > 0 ? 1 : 0), -0.2, 0.2); stat.prism(fr, yL + 0.14, yL + 0.5, timber, timberT);
        const q0 = local(a + sg * 0.03, 0.15), q1 = local(a + sg * 0.03, -0.15);
        stat.quad([q0[0], yL + 0.2, q0[1]], [q1[0], yL + 0.2, q1[1]], [q1[0], yL + 0.44, q1[1]], [q0[0], yL + 0.44, q0[1]], sg < 0 ? 0x7cc4ec : 0x4f8fb8);
      }
      // Achse vom Dach zur Rotornabe + Lagerblock
      const ax = rect(-0.46, -hl + 0.06, -0.035, 0.035); stat.prism(ax, d.hubY - 0.035, d.hubY + 0.035, timber, timberT);
      const bear = rect(-hl - 0.07, -hl + 0.03, -0.1, 0.1); stat.prism(bear, d.hubY - 0.12, d.hubY + 0.12, timber, timberT);
      // Rotor
      const trim = colorOf(B.wood, -0.05);
      const hub = new THREE.Group();
      hub.position.set(d.hubX, d.hubY, d.hubZ);
      hub.quaternion.copy(basis(n, t));
      const rotor = new THREE.Group(); hub.add(rotor);
      const g = new GB();
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2;
        const m = new THREE.Matrix4().makeRotationZ(a);
        const bg = new GB();
        bg.box(0, -d.Lb / 2 - 0.08, 0, 0.025, d.Lb / 2, 0.024 + k * 0.0015, 0, trim);
        bg.box(d.bw / 2 - 0.03, -d.Lb / 2 - 0.12, 0, d.bw / 2 - 0.02, d.Lb / 2 - 0.08, 0.011 + k * 0.0012, 0, colorOf(0xfdf8ee, k % 2 ? -0.06 : 0));
        const geo = bg.build(); geo.applyMatrix4(m);
        const pos = geo.attributes.position, col = geo.attributes.color;
        for (let i = 0; i < pos.count; i += 3) g.tri([pos.getX(i), pos.getY(i), pos.getZ(i)], [pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)], [pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)], [col.getX(i), col.getY(i), col.getZ(i)]);
        geo.dispose();
      }
      g.cyl(0, 0, -0.08, 0.08, 0.09, 8, trim, trim);
      const rm = new THREE.Mesh(g.build(), mat());
      rm.rotation.x = Math.PI / 2; // Zylinderachse in Rotorachse drehen
      const holder = new THREE.Group(); holder.add(rm); rm.rotation.x = 0;
      rotor.add(holder);
      rm.castShadow = true;
      group.add(hub);
      items.push({ d, update: () => { rotor.rotation.z = d.angle; } });
    } else if (d.t === 'spinner') {
      stat.cyl(d.x, d.z, d.h - 0.02, d.h + 0.3, 0.1, 8, colorOf(B.rock, -0.08), colorOf(B.rock, 0.08));
      const g = new GB();
      g.box(0, 0.09, 0, d.half, 0.085, 0.05, 0, colorOf(B.wood, -0.04), colorOf(B.wood, 0.07));
      g.box(d.half - 0.1, 0.09, 0, 0.07, 0.092, 0.054, 0, colorOf(B.accent, -0.05));
      g.box(-d.half + 0.1, 0.09, 0, 0.07, 0.092, 0.054, 0, colorOf(B.accent, -0.05));
      const m = new THREE.Mesh(g.build(), mat());
      // Arm dreht sich in der Bodenebene (auf Schrägen gekippt, sonst stäke er auf einer Seite im Boden)
      const tilt = new THREE.Group(); tilt.position.set(d.x, d.h, d.z); tilt.quaternion.copy(tiltQ(d.gx, d.gz));
      tilt.add(m); m.castShadow = true; group.add(tilt);
      stat.cyl(d.x, d.z, d.h + 0.3, d.h + 0.36, 0.06, 8, colorOf(B.rock, -0.2), colorOf(B.rock, -0.2));
      items.push({ d, update: () => { m.rotation.y = -d.angle; } });
    } else if (d.t === 'pendulum') {
      // Echtes Pendel: das Seil hat eine feste Länge L, die Kugel schwingt auf einem Kreisbogen
      // (tiefster Punkt in der Mitte der Bahn, an den Umkehrpunkten hebt sie sich leicht an).
      const hw = d.w / 2 + 0.22, L = Math.max(2.0, d.amp * 2.4), top = d.h + d.r + L;
      const ang = Math.atan2(d.nz, d.nx);
      for (const sd of [1, -1]) {
        stat.box(d.x + d.nx * hw * sd, (d.h + top) / 2, d.z + d.nz * hw * sd, 0.065, (top - d.h) / 2, 0.065, ang, colorOf(B.wood, -0.1), colorOf(B.wood, 0.02));
        stat.cyl(d.x + d.nx * hw * sd, d.z + d.nz * hw * sd, d.h - 0.02, d.h + 0.16, 0.13, 7, colorOf(B.rock, -0.1), colorOf(B.rock, 0.05));
      }
      stat.box(d.x, top + 0.02, d.z, hw + 0.08, 0.06, 0.07, ang, colorOf(B.wood, -0.04), colorOf(B.wood, 0.06));
      stat.box(d.x, top - 0.07, d.z, 0.05, 0.05, 0.05, ang, colorOf(B.rock, -0.25));          // Aufhängung
      const bob = new THREE.Mesh(new THREE.IcosahedronGeometry(d.r, 1), new THREE.MeshLambertMaterial({ color: colorHex(B.rock, -0.14), flatShading: true }));
      bob.castShadow = true; group.add(bob);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5), new THREE.MeshLambertMaterial({ color: 0x4a4a4a }));
      group.add(rod);
      const pivY = top - 0.08;
      const pv = new THREE.Vector3(d.x, pivY, d.z), bp = new THREE.Vector3(), mid = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
      items.push({ d, update: () => {
        const c = d.circ[0], u = Math.max(-L * 0.95, Math.min(L * 0.95, d.u));
        bp.set(c.x, pivY - Math.sqrt(Math.max(0.01, L * L - u * u)) + 0.08, c.z);      // Kreisbogen um den Aufhängepunkt
        bob.position.copy(bp);
        mid.addVectors(pv, bp).multiplyScalar(0.5);
        rod.position.copy(mid);
        dir.subVectors(pv, bp); const len = dir.length(); dir.normalize();
        rod.scale.set(1, len, 1); rod.quaternion.setFromUnitVectors(up, dir);
        bob.rotation.set(0, 0, u * 0.6);
      } });
    } else if (d.t === 'slider') {
      const n = [d.nx, d.nz], t = [d.tx, d.tz];
      // Führungsschiene
      for (const off of [-0.17, 0.17]) {
        const a = [d.x + d.tx * off + d.nx * (d.w / 2), d.z + d.tz * off + d.nz * (d.w / 2)], b = [d.x + d.tx * off - d.nx * (d.w / 2), d.z + d.tz * off - d.nz * (d.w / 2)];
        stat.quad([a[0] - d.tx * 0.025, d.h + 0.006, a[1] - d.tz * 0.025], [b[0] - d.tx * 0.025, d.h + 0.006, b[1] - d.tz * 0.025], [b[0] + d.tx * 0.025, d.h + 0.006, b[1] + d.tz * 0.025], [a[0] + d.tx * 0.025, d.h + 0.006, a[1] + d.tz * 0.025], colorOf(B.rock, -0.3));
      }
      const g = new GB();
      g.box(0, 0.16, 0, d.len / 2, 0.16, d.ls / 2, 0, colorOf(B.wood, -0.06), colorOf(B.wood, 0.08));
      g.box(0, 0.12, 0, d.len / 2 + 0.005, 0.035, d.ls / 2 + 0.005, 0, colorOf(B.accent, -0.05));
      const m = new THREE.Mesh(g.build(), mat());
      m.quaternion.copy(basis(n, t)); m.castShadow = true; group.add(m);
      items.push({ d, update: () => { m.position.set(d.x + d.nx * d.u, d.h, d.z + d.nz * d.u); } });
    } else if (d.t === 'gate') {
      const n = [d.nx, d.nz], t = [d.tx, d.tz];
      const hw = d.w / 2 + 0.16;
      for (const sd of [1, -1]) {
        stat.box(d.x + d.nx * hw * sd, d.h + 0.55, d.z + d.nz * hw * sd, 0.08, 0.55, 0.08, Math.atan2(d.nz, d.nx), colorOf(B.wood, -0.1), colorOf(B.wood, 0.04));
        stat.cyl(d.x + d.nx * hw * sd, d.z + d.nz * hw * sd, d.h - 0.02, d.h + 0.14, 0.14, 7, colorOf(B.rock, -0.1), colorOf(B.rock, 0.05));
      }
      stat.box(d.x, d.h + 1.12, d.z, hw + 0.08, 0.06, 0.08, Math.atan2(d.nz, d.nx), colorOf(B.wood, -0.06), colorOf(B.wood, 0.05));
      const g = new GB();
      g.box(0, 0.18, 0, d.w / 2 + 0.1, 0.18, 0.07, 0, colorOf(B.wood, 0.03), colorOf(B.wood, 0.1));
      for (let k = -2; k <= 2; k += 2) g.box(k * d.w / 5, 0.18, 0, 0.07, 0.181, 0.074, 0, colorOf(B.accent, -0.03));
      const m = new THREE.Mesh(g.build(), mat());
      m.quaternion.copy(basis(n, t)); m.castShadow = true; group.add(m);
      items.push({ d, update: () => { m.position.set(d.x, d.h - 0.02 + d.lift, d.z); } });
    } else if (d.t === 'orbiter') {
      // Karussell: ein Holzarm dreht sich hoch über dem Boden, die Steinkugeln hängen an Seilen darunter
      const armY = d.h + 0.78, post = d.h + 0.74;
      const g = new GB();
      g.box(d.rad / 2, armY - d.h, 0, d.rad / 2 + 0.04, 0.035, 0.04, 0, colorOf(B.wood, -0.04), colorOf(B.wood, 0.07));
      if (d.n > 1) g.box(-d.rad / 2, armY - d.h, 0, d.rad / 2 + 0.04, 0.035, 0.04, 0, colorOf(B.wood, -0.04), colorOf(B.wood, 0.07));
      const arm = new THREE.Mesh(g.build(), mat());
      // Arm parallel zur Bodenebene; die Kugeln laufen auf dem Boden (Höhe je Position aus derselben Ebene)
      const tilt = new THREE.Group(); tilt.position.set(d.x, d.h, d.z); tilt.quaternion.copy(tiltQ(d.gx, d.gz));
      tilt.add(arm); arm.castShadow = true; group.add(tilt);
      stat.cyl(d.x, d.z, d.h - 0.02, post, 0.07, 8, colorOf(B.wood, -0.14), colorOf(B.wood, -0.04));
      stat.cyl(d.x, d.z, d.h - 0.02, d.h + 0.2, 0.13, 8, colorOf(B.rock, -0.1), colorOf(B.rock, 0.05));
      stat.cyl(d.x, d.z, post, post + 0.07, 0.1, 8, colorOf(B.rock, -0.2), colorOf(B.rock, -0.1));
      const balls = [], ropes = [];
      const ropeMat = new THREE.MeshLambertMaterial({ color: 0x4a4a4a });
      for (let k = 0; k < d.n; k++) {
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry(d.r, 1), new THREE.MeshLambertMaterial({ color: colorHex(B.rock, k ? -0.04 : -0.14), flatShading: true }));
        b.castShadow = true; group.add(b); balls.push(b);
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5), ropeMat); group.add(rope); ropes.push(rope);
      }
      items.push({ d, update: () => {
        arm.rotation.y = -d.angle;
        d.circ.forEach((c, k) => {
          const hc = d.hAt ? d.hAt(c.x, c.z) : d.h, by = hc + d.r;
          balls[k].position.set(c.x, by, c.z); balls[k].rotation.y = d.angle;
          const len = armY + (hc - d.h) - by - d.r * 0.6;
          ropes[k].position.set(c.x, by + d.r * 0.6 + len / 2, c.z); ropes[k].scale.set(1, len, 1);
        });
      } });
    } else if (d.t === 'mover') {
      const g = new GB();
      g.box(0, -0.06, 0, d.len / 2, 0.06, d.halfL, 0, colorOf(B.wood, 0.03), colorOf(B.wood, 0.08));
      for (let k = -2; k <= 2; k++) g.box(0, 0.002, k * d.halfL / 2.5, d.len / 2, 0.004, 0.012, 0, colorOf(B.wood, -0.15));
      const m = new THREE.Mesh(g.build(), mat());
      m.quaternion.copy(basis([d.nx, d.nz], [d.tx, d.tz]));
      const tilt = Math.atan2(d.hb - d.ha, 2 * d.halfL);
      m.rotateX(tilt);
      m.castShadow = true; m.receiveShadow = true; group.add(m);
      items.push({ d, update: () => { const f = d.floors[0]; m.position.set(f.cx, (d.ha + d.hb) / 2, f.cz); } });
    }
  }
  if (stat.count) { const sm = new THREE.Mesh(stat.build(), mat()); sm.castShadow = true; sm.receiveShadow = true; group.add(sm); }
  return { group, update(t) { C.dynAt(t); for (const it of items) it.update(); } };
}
