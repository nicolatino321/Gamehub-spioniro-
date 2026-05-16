/**
 * materials.js – Zentrales Material-Set für Track-Geometrie.
 *
 * Three.js ist global verfügbar (CDN via index.html). Wir importieren es
 * NICHT als Modul, sondern greifen über `globalThis.THREE` zu, damit das
 * gesamte src/-System weiterhin ohne Bundler arbeitet.
 *
 * Alle Materials werden hier einmalig instanziiert und sind shared. Das
 * spart Speicher und Frame-Time auf Mobile gegenüber pro-Mesh neuen
 * Materials.
 */

function THREE() { return globalThis.THREE; }

let _cache = null;

export function getMaterials() {
  if (_cache) return _cache;
  const T = THREE();
  if (!T) throw new Error('materials.js: THREE ist nicht global verfügbar');

  _cache = {
    // road + curbs sind flache horizontale Triangle-Strips. Damit sie
    // egal welche Vertex-Reihenfolge die Build-Funktion liefert immer
    // von oben sichtbar sind, rendern wir DoubleSide. Performance-
    // Impact ist minimal (flache Flächen, eine Box-Layer).
    road:      new T.MeshLambertMaterial({ color: 0x2e3138, side: T.DoubleSide }),
    curbRed:   new T.MeshLambertMaterial({ color: 0xcc2828, side: T.DoubleSide }),
    curbWhite: new T.MeshLambertMaterial({ color: 0xeeeeee, side: T.DoubleSide }),
    edgeLine:  new T.MeshLambertMaterial({ color: 0xe0e0e4, side: T.DoubleSide }),
    // Wand: DoubleSide damit beide Seiten gerendert werden – egal wie das
    // Winding nach Build kommt. Das ist die robusteste Variante für Netlify.
    wall:      new T.MeshLambertMaterial({ color: 0x787c88, side: T.DoubleSide, flatShading: true }),
    grass:     new T.MeshLambertMaterial({ color: 0x3a7640 }),
    startW:    new T.MeshLambertMaterial({ color: 0xffffff }),
    startB:    new T.MeshLambertMaterial({ color: 0x111111 }),
    arch:      new T.MeshLambertMaterial({ color: 0x18202c }),
    archAcc:   new T.MeshLambertMaterial({ color: 0xeeeeee }),
  };
  return _cache;
}

/**
 * disposeMaterials – wird beim Track-Wechsel NICHT zwingend benötigt
 * (Materials sind shared), aber als Hook vorhanden falls später dynamische
 * Themes pro Track gewünscht sind.
 */
export function disposeMaterials() {
  if (!_cache) return;
  Object.values(_cache).forEach(m => m.dispose && m.dispose());
  _cache = null;
}
