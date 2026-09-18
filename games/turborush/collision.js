/**
 * Endliche 2D-Wandsegmente fuer Turbo Rush.
 *
 * Die sichtbaren Banden sind eine Polylinie. Ein Kontakt in der Mitte eines
 * Segments wird deshalb als einseitige Linie behandelt (verhindert auch ein
 * Durchtunneln bei hohem Tempo). Ausserhalb der Segmentenden gilt dagegen nur
 * eine runde Endkappe. So kann die mathematische Linie in Kurven nicht
 * unsichtbar ueber ihr sichtbares Ende in die Fahrbahn hineinragen.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TurboCollision = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EPSILON = 1e-8;

  function circleVsWallSegment(px, pz, radius, wall) {
    const dx = wall.bx - wall.ax;
    const dz = wall.bz - wall.az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < EPSILON || radius <= 0) return null;

    const rawT = ((px - wall.ax) * dx + (pz - wall.az) * dz) / lenSq;

    // Auf dem eigentlichen Segment bleibt die Wand einseitig. Dadurch kann
    // ein schnelles Fahrzeug nicht in einem Frame auf die Aussenseite springen.
    if (rawT >= 0 && rawT <= 1) {
      const cx = wall.ax + rawT * dx;
      const cz = wall.az + rawT * dz;
      const signedDistance = (px - cx) * wall.nx + (pz - cz) * wall.nz;
      if (signedDistance >= radius) return null;
      return {
        nx: wall.nx,
        nz: wall.nz,
        push: radius - signedDistance,
        cx,
        cz,
        t: rawT,
        kind: 'face',
      };
    }

    // Vor/nach dem Segment darf nur die echte Endkappe reagieren. Die alte
    // signed-distance-Pruefung wirkte hier wie eine unendlich lange Wand und
    // erzeugte die unsichtbaren Keile an Kurvenstoessen.
    const atStart = rawT < 0;
    const cx = atStart ? wall.ax : wall.bx;
    const cz = atStart ? wall.az : wall.bz;
    const ex = px - cx;
    const ez = pz - cz;
    const distSq = ex * ex + ez * ez;
    if (distSq >= radius * radius) return null;

    const distance = Math.sqrt(distSq);
    let nx = distance > EPSILON ? ex / distance : wall.nx;
    let nz = distance > EPSILON ? ez / distance : wall.nz;

    // Sollte der Mittelpunkt bereits knapp auf der Wand-Aussenseite liegen,
    // immer zur Strecke hin korrigieren statt ihn weiter hinauszuschieben.
    if (nx * wall.nx + nz * wall.nz <= 0) {
      nx = wall.nx;
      nz = wall.nz;
    }

    return {
      nx,
      nz,
      push: radius - distance,
      cx,
      cz,
      t: atStart ? 0 : 1,
      kind: 'cap',
    };
  }

  return { circleVsWallSegment };
});
