#!/usr/bin/env node
/**
 * build-suika-fruits.mjs – dezenter Cartoon-Look für die Suika-Früchte.
 *
 * Grundlage sind die ORIGINAL-Früchte (Git-Stand vor bc2cb54). Es wird nur
 * eine Ink-Kontur ergänzt: um den Fruchtkörper (exakt auf dem Kreis aus
 * FRUITS in games/suika/game.js: vbox/bodyR/bodyCy) sowie um Stiele und
 * Blätter. Farben, Glanz, Gesichter und Details bleiben unverändert →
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
const BODY_W = 6;                      // Körperkontur (halb innen/halb außen)
const PART_W = 3.5;                    // Kontur für Stiele/Blätter

// Geometrie MUSS zu FRUITS in game.js passen.
const F = [
  ['01-grape.svg', 220, 66, 138], ['02-cherry.svg', 220, 62, 140], ['03-strawberry.svg', 220, 76, 130],
  ['04-mandarine.svg', 220, 78, 128], ['05-apple.svg', 220, 78, 132], ['06-plum.svg', 220, 76, 128],
  ['07-peach.svg', 220, 78, 132], ['08-pineapple.svg', 220, 76, 138], ['09-coconut.svg', 220, 86, 125],
  ['10-watermelon.svg', 240, 86, 125],
];

for (const [file, vbox, r, cy] of F) {
  let svg = execFileSync('git', ['show', `${SRC_REV}:games/suika/assets/${file}`], { cwd: ROOT, encoding: 'utf8' });
  // Stiele (stroke-Gradient) bekommen einen Ink-Rand: dunkle, breitere Linie dahinter.
  svg = svg.replace(/<path([^>]*?)stroke="url\(#([a-z]+)-stem\)"([^>]*?)stroke-width="([\d.]+)"([^>]*)><\/path>/g,
    (m, a, id, b, w, c) => `<path${a}stroke="${K}"${b}stroke-width="${(+w + PART_W).toFixed(1)}"${c}></path>` + m);
  // Blätter / Kronen (fill-Gradient *-leaf) bekommen eine Kontur.
  svg = svg.replace(/<path([^>]*?)fill="url\(#([a-z]+)-leaf\)"([^>]*)><\/path>/g,
    (m, a, id, b) => `<path${a}fill="url(#${id}-leaf)" stroke="${K}" stroke-width="${PART_W}" stroke-linejoin="round"${b}></path>`);
  // Körperkontur exakt auf dem Hitbox-Kreis, vor dem Stiel/Blatt-Bereich (= Ende der ersten Gruppe).
  const ring = `<circle cx="${vbox / 2}" cy="${cy}" r="${r - BODY_W / 2 + 0.5}" fill="none" stroke="${K}" stroke-width="${BODY_W}" data-cartoon-outline="1"></circle>`;
  const idx = svg.indexOf('</g></g>');                 // Ende Gesicht + Ende Körpergruppe
  svg = idx >= 0 ? svg.slice(0, idx + 4) + ring + svg.slice(idx + 4) : svg.replace('</svg>', ring + '</svg>');
  writeFileSync(join(ROOT, 'games', 'suika', 'assets', file), svg);
}
console.log(`✓ ${F.length} Früchte (Original + Cartoon-Kontur) geschrieben`);
