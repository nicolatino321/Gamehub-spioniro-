#!/usr/bin/env node
/**
 * build_setup.mjs — baut supabase/SETUP_COMPLETE.sql aus den modularen
 * Einzeldateien in supabase/schema/ zusammen.
 *
 * Die Einzeldateien sind die Quelle der Wahrheit (eine pro Bereich/Spiel,
 * jeweils idempotent + self-contained). SETUP_COMPLETE.sql ist das generierte
 * Komplett-Skript „zum Umziehen" (kompletter DB-Aufbau in einem Rutsch).
 *
 * Reihenfolge = alphabetisch nach Dateiname → Prefix mit Nummern steuern:
 *   00_core.sql, 10_chess.sql, 20_battleships.sql, ...
 *
 * Aufruf:
 *   node scripts/build_setup.mjs           # baut SETUP_COMPLETE.sql
 *   node scripts/build_setup.mjs --check   # baut in den Speicher, vergleicht;
 *                                           # Exit 1 wenn SETUP_COMPLETE.sql
 *                                           # nicht aktuell ist (für CI).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SCHEMA_DIR = join(ROOT, 'supabase', 'schema');
const OUT_FILE = join(ROOT, 'supabase', 'SETUP_COMPLETE.sql');

function buildHeader(files) {
  const list = files.map(f => `--   • schema/${f}`).join('\n');
  return [
    '-- =============================================================================',
    '-- SETUP_COMPLETE.sql — GENERIERT, nicht von Hand bearbeiten!',
    '-- =============================================================================',
    '-- Komplettes idempotentes Supabase-Setup „zum Umziehen" (kompletter Aufbau in',
    '-- einem Rutsch). Automatisch zusammengebaut aus supabase/schema/ via',
    '--   node scripts/build_setup.mjs',
    '-- Quelle der Wahrheit sind die Einzeldateien (eine pro Bereich/Spiel):',
    list,
    '--',
    '-- Änderungen IMMER in den Einzeldateien machen, dann neu bauen. So bleibt',
    '-- diese Datei automatisch aktuell (siehe supabase/schema/README.md).',
    '-- =============================================================================',
    '', '',
  ].join('\n');
}

function build() {
  const files = readdirSync(SCHEMA_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();
  if (!files.length) {
    console.error('Keine .sql-Dateien in supabase/schema/ gefunden.');
    process.exit(1);
  }
  const parts = [buildHeader(files)];
  for (const f of files) {
    const body = readFileSync(join(SCHEMA_DIR, f), 'utf8').replace(/\r\n/g, '\n').trimEnd();
    parts.push(
      `-- #############################################################################\n` +
      `-- ## QUELLE: schema/${f}\n` +
      `-- #############################################################################\n\n` +
      body + '\n\n\n'
    );
  }
  return parts.join('') .replace(/\n{4,}/g, '\n\n\n').trimEnd() + '\n';
}

const out = build();

if (process.argv.includes('--check')) {
  let current = '';
  try { current = readFileSync(OUT_FILE, 'utf8').replace(/\r\n/g, '\n'); } catch (_) {}
  if (current.trimEnd() !== out.trimEnd()) {
    console.error('✗ SETUP_COMPLETE.sql ist NICHT aktuell. Bitte `node scripts/build_setup.mjs` ausführen.');
    process.exit(1);
  }
  console.log('✓ SETUP_COMPLETE.sql ist aktuell.');
} else {
  writeFileSync(OUT_FILE, out, 'utf8');
  const files = readdirSync(SCHEMA_DIR).filter(f => f.endsWith('.sql')).sort();
  console.log(`✓ SETUP_COMPLETE.sql gebaut aus ${files.length} Dateien:`);
  files.forEach(f => console.log(`   - schema/${f}`));
}
