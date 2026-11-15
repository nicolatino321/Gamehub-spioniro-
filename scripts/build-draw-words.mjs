#!/usr/bin/env node
/**
 * build-draw-words.mjs – Wortliste für „Zeichnen & Raten“ prüfen und als SQL-Upsert bauen.
 *
 * Quelle der Wahrheit: supabase/seed/draw/words_de.mjs (easy / medium / hard).
 * Prüft: mindestens 3.400 Begriffe, keine Dubletten (auch nicht nach Normalisierung wie
 * im Server: Groß/klein, Umlaute, Leerzeichen, Bindestriche), Alternativen kollidieren
 * nicht mit anderen Begriffen, sinnvolle Längen.
 *
 * Aufruf:
 *   node scripts/build-draw-words.mjs           # prüft + schreibt supabase/seed/draw_words.sql
 *   node scripts/build-draw-words.mjs --check   # prüft nur (CI), Exit 1 bei Fehlern/veralteter SQL
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { norm } = require(join(ROOT, 'games', 'draw', 'logic.js'));
const SRC = join(ROOT, 'supabase', 'seed', 'draw', 'words_de.mjs');
const OUT = join(ROOT, 'supabase', 'seed', 'draw_words.sql');
const MIN_TOTAL = 3400;
const MIN_PER_LEVEL = { easy: 1000, medium: 1000, hard: 600 };
const check = process.argv.includes('--check');

const src = await import(pathToFileURL(SRC).href);
const errors = [];
const entries = [];
const byNorm = new Map();
for (const level of ['easy', 'medium', 'hard']) {
  for (const raw of src[level] || []) {
    const parts = raw.split('|').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
    const [word, ...altsRaw] = parts;
    const n = norm(word);
    if (!word || n.length < 2 || word.length > 32) { errors.push(`${level}: ungültiger Begriff „${raw}“`); continue; }
    if (/[|,;]/.test(word)) errors.push(`${level}: Sonderzeichen in „${word}“`);
    if (byNorm.has(n)) { errors.push(`Dublette: „${word}“ (${level}) = „${byNorm.get(n).word}“ (${byNorm.get(n).level})`); continue; }
    // Alternativen: ohne solche, die nach Normalisierung dem Wort selbst entsprechen
    const seen = new Set([n]);
    const alts = [];
    for (const a of altsRaw) { const an = norm(a); if (an.length >= 2 && !seen.has(an)) { seen.add(an); alts.push(a); } }
    const e = { level, word, alts, n, altNorms: alts.map(norm) };
    byNorm.set(n, e); entries.push(e);
  }
}
// Eine Alternative darf kein eigener Begriff sein (sonst wäre die Lösung mehrdeutig)
for (const e of entries) for (let i = 0; i < e.alts.length; i++) {
  const other = byNorm.get(e.altNorms[i]);
  if (other && other !== e) errors.push(`Alternative „${e.alts[i]}“ von „${e.word}“ ist selbst ein Begriff (${other.level})`);
}
const count = l => entries.filter(e => e.level === l).length;
if (entries.length < MIN_TOTAL) errors.push(`Nur ${entries.length} Begriffe (mindestens ${MIN_TOTAL})`);
for (const [l, min] of Object.entries(MIN_PER_LEVEL)) if (count(l) < min) errors.push(`${l}: nur ${count(l)} Begriffe (mindestens ${min})`);

if (errors.length) { console.error('✗ Wortliste fehlerhaft:\n  ' + errors.join('\n  ')); process.exit(1); }

const q = s => `'${String(s).replace(/'/g, "''")}'`;
const arr = a => (a.length ? `array[${a.map(q).join(',')}]::text[]` : `'{}'::text[]`);
const sql = `-- GENERIERT von scripts/build-draw-words.mjs – nicht von Hand bearbeiten.
-- Quelle: supabase/seed/draw/words_de.mjs · ${entries.length} Begriffe (leicht ${count('easy')}, mittel ${count('medium')}, schwer ${count('hard')})
-- Setzt 62_draw_guess.sql voraus. Idempotent: Upsert + nicht mehr gelistete Begriffe werden deaktiviert.
begin;
insert into private.draw_words(lang, word, difficulty, alts, active) values
${entries.map(e => `  ('de', ${q(e.word)}, ${q(e.level)}, ${arr(e.alts)}, true)`).join(',\n')}
on conflict (lang, word) do update set difficulty = excluded.difficulty, alts = excluded.alts, active = true;
update private.draw_words set active = false
  where lang = 'de' and not (word = any(array[${entries.map(e => q(e.word)).join(',')}]::text[]));
commit;
`;
if (check) {
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== sql) { console.error('✗ supabase/seed/draw_words.sql ist veraltet – node scripts/build-draw-words.mjs ausführen'); process.exit(1); }
  console.log(`✓ Wortliste ok: ${entries.length} Begriffe (leicht ${count('easy')}, mittel ${count('medium')}, schwer ${count('hard')}), SQL aktuell`);
} else {
  writeFileSync(OUT, sql);
  console.log(`✓ ${OUT.replace(ROOT, '.')} geschrieben: ${entries.length} Begriffe (leicht ${count('easy')}, mittel ${count('medium')}, schwer ${count('hard')})`);
}
