#!/usr/bin/env node
/**
 * build-suika-fruits.mjs – dezenter Cartoon-Look für die Suika-Früchte.
 *
 * Grundlage sind die ORIGINAL-Früchte (Git-Stand vor bc2cb54). Es wird nur
 * eine Ink-Kontur um Stiele und Blätter ergänzt. Die Kontur des Fruchtkörpers
 * zeichnet game.js selbst auf dem Canvas – mit konstanter Pixelbreite, damit
 * große und kleine Früchte gleich dicke Ränder haben. Auch die Stiel-Kontur
 * wird pro Frucht so umgerechnet (PART_UNITS · bodyR / visualRadius), dass
 * sie im Spielfeld bei jeder Fruchtgröße gleich breit erscheint. Farben, Glanz, Gesichter und Details bleiben unverändert →
 * die Früchte sehen aus wie vorher; Größen, Physik und Punkte unverändert.
 *
 * Aufruf: node scripts/build-suika-fruits.mjs
 *   (liest die Originale per `git show bc2cb54^:…`, schreibt games/suika/assets/*.svg)
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_REV = 'bc2cb54^';            // letzter Stand mit den Original-Früchten
const K = '#150f2b';                   // Cartoon-Ink
const PART_UNITS = 1.6;                // Stiel/Blatt-Kontur in Spielfeld-Einheiten (≈ CSS-px)

// Geometrie MUSS zu FRUITS in game.js passen: [Datei, vbox, bodyR, bodyCy, visualRadius].
const F = [
  ['01-grape.svg', 220, 66, 138, 22], ['02-cherry.svg', 220, 62, 140, 28], ['03-strawberry.svg', 220, 76, 130, 35],
  ['04-mandarine.svg', 220, 78, 128, 42], ['05-apple.svg', 220, 78, 132, 50], ['06-plum.svg', 220, 76, 128, 60],
  ['07-peach.svg', 220, 78, 132, 72], ['08-pineapple.svg', 220, 76, 138, 85], ['09-coconut.svg', 220, 86, 125, 100],
  ['10-watermelon.svg', 240, 86, 125, 118],
];

for (const [file, , r, , visualRadius] of F) {
  const PART_W = +(PART_UNITS * r / visualRadius).toFixed(2);
  let svg = execFileSync('git', ['show', `${SRC_REV}:games/suika/assets/${file}`], { cwd: ROOT, encoding: 'utf8' });
  // Stiele (stroke-Gradient) bekommen einen Ink-Rand: dunkle, breitere Linie dahinter.
  svg = svg.replace(/<path([^>]*?)stroke="url\(#([a-z]+)-stem\)"([^>]*?)stroke-width="([\d.]+)"([^>]*)><\/path>/g,
    (m, a, id, b, w, c) => `<path${a}stroke="${K}"${b}stroke-width="${(+w + PART_W).toFixed(1)}"${c}></path>` + m);
  // Blätter / Kronen (fill-Gradient *-leaf) bekommen eine Kontur.
  svg = svg.replace(/<path([^>]*?)fill="url\(#([a-z]+)-leaf\)"([^>]*)><\/path>/g,
    (m, a, id, b) => `<path${a}fill="url(#${id}-leaf)" stroke="${K}" stroke-width="${PART_W}" stroke-linejoin="round"${b}></path>`);
  writeFileSync(join(ROOT, 'games', 'suika', 'assets', file), svg);
}
console.log(`✓ ${F.length} Früchte (Original + Stiel-Kontur; Körperkontur via Canvas) geschrieben`);
