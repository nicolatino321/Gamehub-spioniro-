/**
 * engine.js – Schiffe versenken Engine.
 *
 * Spielfeld: 10x10. Koordinaten als Tupel [row, col] (0-indexiert).
 * Schiffe: { length:int, cells:[[r,c],...], hits:[] }.
 * Klassische Flotte: 5/4/3/3/2.
 */
window.BattleEngine = (function () {
  'use strict';

  const BOARD = 10;
  const FLEET = [
    { name: 'Schlachtschiff', length: 5 },
    { name: 'Kreuzer',        length: 4 },
    { name: 'Zerstörer',      length: 3 },
    { name: 'U-Boot',         length: 3 },
    { name: 'Patrouillenboot', length: 2 },
  ];

  /** Prüft ob ein Schiff der gegebenen Länge an (r,c) mit Orientierung
   *  ('h' oder 'v') platziert werden kann ohne andere Schiffe zu überlappen
   *  und ohne über den Rand zu gehen. */
  function canPlace(ships, r, c, length, orient) {
    const cells = shipCells(r, c, length, orient);
    if (!cells) return false;
    // Keine Überlappung
    for (const [rr, cc] of cells) {
      for (const ship of ships) {
        for (const [sr, sc] of ship.cells) {
          if (sr === rr && sc === cc) return false;
        }
      }
    }
    return true;
  }

  function shipCells(r, c, length, orient) {
    const cells = [];
    for (let i = 0; i < length; i++) {
      const rr = orient === 'v' ? r + i : r;
      const cc = orient === 'h' ? c + i : c;
      if (rr < 0 || rr >= BOARD || cc < 0 || cc >= BOARD) return null;
      cells.push([rr, cc]);
    }
    return cells;
  }

  /** Erstellt eine zufällige Flotte. Idiotensicher: nutzt nur canPlace. */
  function randomFleet() {
    const ships = [];
    for (const def of FLEET) {
      let attempts = 0;
      while (attempts < 1000) {
        attempts++;
        const orient = Math.random() < 0.5 ? 'h' : 'v';
        const maxR = orient === 'v' ? BOARD - def.length : BOARD - 1;
        const maxC = orient === 'h' ? BOARD - def.length : BOARD - 1;
        const r = Math.floor(Math.random() * (maxR + 1));
        const c = Math.floor(Math.random() * (maxC + 1));
        if (canPlace(ships, r, c, def.length, orient)) {
          ships.push({
            name: def.name,
            length: def.length,
            cells: shipCells(r, c, def.length, orient),
            hits: [],
            orient,
          });
          break;
        }
      }
    }
    return ships;
  }

  /** Liefert {hit:boolean, sunk:Ship|null, allSunk:boolean} für einen Schuss
   *  auf das gegnerische Board. */
  function fire(targetShips, r, c) {
    for (const ship of targetShips) {
      for (const [sr, sc] of ship.cells) {
        if (sr === r && sc === c) {
          // Hit – wenn nicht schon bekannt
          if (!ship.hits.some(([hr, hc]) => hr === r && hc === c)) {
            ship.hits.push([r, c]);
          }
          const sunk = ship.hits.length >= ship.length ? ship : null;
          const allSunk = targetShips.every(s => s.hits.length >= s.length);
          return { hit: true, sunk, allSunk };
        }
      }
    }
    return { hit: false, sunk: null, allSunk: false };
  }

  /** Liefert true wenn (r,c) eine Zelle ist, an die schon geschossen wurde. */
  function alreadyShot(hits, misses, r, c) {
    return hits.some(([hr, hc]) => hr === r && hc === c)
        || misses.some(([mr, mc]) => mr === r && mc === c);
  }

  return { BOARD, FLEET, canPlace, shipCells, randomFleet, fire, alreadyShot };
})();
