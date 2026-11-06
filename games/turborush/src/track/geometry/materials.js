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
 *
 * Theme-Support: Pro Mode (Light/Dark) gibt es ein Palette-Preset.
 * `applyThemeToMaterials()` schreibt die Farben in die bereits
 * existierenden Material-Instanzen – Meshes müssen nicht neu erzeugt
 * werden. game.js hängt das an einen MutationObserver auf `data-theme`.
 *
 * Light-Palette ist bewusst gedämpft (keine grellen Wiesen/Curbs), damit
 * Strecke und Hintergrund visuell zusammenpassen.
 */

function THREE() { return globalThis.THREE; }

let _cache = null;

// Naturgrün-Töne für die Wiese: ähnlich echtem Rasen einer Rennstrecke.
// Im Dark-Mode etwas dunkler/satter (Abendlicht), im Light-Mode tageshell
// aber nicht giftig. Beide Werte sind nah am gleichen H/S, nur Lightness
// unterscheidet sich → fühlt sich konsistent an.
const THEME_PALETTES = {
  dark: {
    road:      0x2e3138,
    curbRed:   0xcc2828,
    curbWhite: 0xeeeeee,
    edgeLine:  0xe0e0e4,
    wall:      0x787c88,
    grass:     0x3e7a3b,  // Rasen-Grün, mittel-satt, leicht dunkler für Nacht-Atmo
    startW:    0xffffff,
    startB:    0x111111,
    arch:      0x18202c,
    archAcc:   0xeeeeee,
  },
  light: {
    road:      0x4a4f5a,  // Asphalt bei Tageslicht
    curbRed:   0xe0423f,
    curbWhite: 0xf6f6f6,
    edgeLine:  0xf0f0f2,
    wall:      0x9ea6b6,
    grass:     0x4e9a45,  // Rasen-Grün, tageshell – natürlich, kein Pastell
    startW:    0xffffff,
    startB:    0x1a1a22,
    arch:      0x3a4762,
    archAcc:   0xf6f6f6,
  },
};

function pickPaletteForTheme(themeAttr) {
  // Die Strecke fährt immer bei Tageslicht – unabhängig vom UI-Theme
  // (die Cartoon-Oberfläche nutzt durchgehend "-dark"-Varianten).
  return THEME_PALETTES.light;
}

export function getMaterials() {
  if (_cache) return _cache;
  const T = THREE();
  if (!T) throw new Error('materials.js: THREE ist nicht global verfügbar');

  const p = pickPaletteForTheme(document.documentElement?.getAttribute?.('data-theme'));

  _cache = {
    // road + curbs sind flache horizontale Triangle-Strips. Damit sie
    // egal welche Vertex-Reihenfolge die Build-Funktion liefert immer
    // von oben sichtbar sind, rendern wir DoubleSide.
    road:      new T.MeshLambertMaterial({ color: p.road,      side: T.DoubleSide }),
    curbRed:   new T.MeshLambertMaterial({ color: p.curbRed,   side: T.DoubleSide }),
    curbWhite: new T.MeshLambertMaterial({ color: p.curbWhite, side: T.DoubleSide }),
    edgeLine:  new T.MeshLambertMaterial({ color: p.edgeLine,  side: T.DoubleSide }),
    wall:      new T.MeshLambertMaterial({ color: p.wall,      side: T.DoubleSide, flatShading: true }),
    // Boden liegt nur 1 cm unter der Straße → Tiefen-Offset, sonst Z-Fighting
    // (Wiese überdeckt je nach Zeichenreihenfolge die Fahrbahn, flimmert auf iPad).
    grass:     new T.MeshLambertMaterial({ color: p.grass, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }),
    startW:    new T.MeshLambertMaterial({ color: p.startW }),
    startB:    new T.MeshLambertMaterial({ color: p.startB }),
    arch:      new T.MeshLambertMaterial({ color: p.arch }),
    archAcc:   new T.MeshLambertMaterial({ color: p.archAcc }),
  };
  return _cache;
}

/**
 * applyThemeToMaterials – schreibt die Farben des Palette-Presets in die
 * existierenden Material-Instanzen. Aufrufer (game.js) ruft das beim
 * Theme-Wechsel auf, damit die laufende Szene sofort die neuen Farben
 * verwendet ohne Mesh-Recreate.
 */
export function applyThemeToMaterials(themeAttr) {
  if (!_cache) return;
  const p = pickPaletteForTheme(themeAttr);
  for (const k of Object.keys(p)) {
    if (_cache[k] && _cache[k].color && typeof _cache[k].color.setHex === 'function') {
      _cache[k].color.setHex(p[k]);
    }
  }
}

export function disposeMaterials() {
  if (!_cache) return;
  Object.values(_cache).forEach(m => m.dispose && m.dispose());
  _cache = null;
}
