#!/usr/bin/env node
/**
 * build-estimation-questions.mjs – Schätzfragen-Katalog prüfen und als SQL-Upsert bauen.
 *
 * Quelle der Wahrheit: supabase/seed/estimation/*.mjs (eine Datei je Themenbereich).
 * Jede Frage wird als Fermi-Rechnung aus ihren Annahmen (Faktoren) beschrieben:
 *
 *   ['fq-0001', 'n'|'d', 'Frage?', 'Einheit', [[wert, 'Annahme'], ['/', wert, 'Annahme'], …], 'Bezug', 'A']
 *
 *   Bezug (optional): beginnt mit '✓ ' = in einer Recherche geprüfte Quelle (wird als „Quelle“
 *   ausgegeben); sonst ein Orientierungswert, der ausdrücklich als nicht gesondert geprüft gilt.
 *   Herkunft (optional): 'A' = angepasst nach dem Allen-AI-Fermi-Datensatz (realFP), sonst
 *   „eigenständig entwickelt“. Arbeitsweise: .claude/skills/fermi-fragen/SKILL.md
 *
 *   'n' = normaler Pool (Gegeneinander), 'd' = exklusiv Daily.
 *   Faktoren werden multipliziert; ['/', wert, …] teilt. Antwort = Produkt, auf zwei
 *   signifikante Stellen gerundet. Rechenweg und Annahmen werden daraus erzeugt → keine
 *   Rechenfehler, Einheiten stehen in den Annahmen.
 *
 * Neue Fragen: einfach mit neuer, noch freier ID anhängen. Bestehende Fragen dürfen
 * korrigiert werden (gleiche ID → Upsert aktualisiert, keine Duplikate).
 *
 * Aufruf:
 *   node scripts/build-estimation-questions.mjs           # prüft + schreibt supabase/seed/estimation_questions.sql
 *   node scripts/build-estimation-questions.mjs --check   # prüft nur (CI), Exit 1 bei Fehlern/veralteter SQL
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = join(ROOT, 'supabase', 'seed', 'estimation');
const OUT = join(ROOT, 'supabase', 'seed', 'estimation_questions.sql');
const EXPECTED_TOTAL = 1025;
const EXPECTED_DAILY = 126;
const check = process.argv.includes('--check');

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });
const errors = [];
const fail = (id, msg) => errors.push(`${id}: ${msg}`);

function roundSig(x) {
  if (x >= 100) { const p = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.round(x / p) * p; }
  return Math.round(x);
}
function words(x) {
  const units = [[1e12, 'Billionen'], [1e9, 'Mrd.'], [1e6, 'Mio.']];
  for (const [v, n] of units) if (x >= v) return nf.format(Math.round(x / v * 100) / 100) + ' ' + n;
  return nf.format(x);
}
function normKey(q) { return q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); }
const STOP = new Set('wie viele viel der die das ein eine einen in im am an auf aus bei mit von zu zum zur und oder pro je ist sind hat haben wird werden es man etwa durchschnittlich insgesamt welche welcher deutschland deutschen jahr jahre tag tage einem einer'.split(' '));
function tokens(q) { return new Set(q.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w))); }
function jaccard(a, b) { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); }

const ORIGIN = {
  '': 'Herkunft: eigenständig entwickelt',
  A: 'Herkunft: angepasst nach Allen AI Fermi-Datensatz realFP (Kalyan et al. 2021, „How Much Coffee Was Consumed During EMNLP 2019?“), Zahlen neu geschätzt',
};
function sourceText(id, ref, origin) {
  if (!(origin in ORIGIN)) fail(id, `unbekannte Herkunft ${origin}`);
  const parts = [ORIGIN[origin] || ORIGIN['']];
  if (ref) parts.push(ref.startsWith('✓ ') ? 'Quelle (recherchiert 11/2026): ' + ref.slice(2) : 'Orientierungswert (nicht gesondert geprüft): ' + ref);
  else parts.push('Alle Werte sind Schätzannahmen');
  return parts.join(' · ');
}

const files = readdirSync(SRC_DIR).filter(f => f.endsWith('.mjs')).sort();
const all = [];
for (const f of files) {
  const mod = await import(pathToFileURL(join(SRC_DIR, f)).href);
  const category = mod.CATEGORY;
  if (!category) fail(f, 'CATEGORY fehlt');
  for (const row of mod.QUESTIONS || []) all.push({ row, category, file: f });
}

const out = [];
const ids = new Set(), keys = new Map();
for (const { row, category, file } of all) {
  const [id, pool, question, unit, factors, ref = '', origin = ''] = row;
  const where = id || file;
  if (!/^fq-\d{4}$/.test(id || '')) { fail(where, 'ungültige ID'); continue; }
  if (ids.has(id)) fail(id, 'doppelte ID'); ids.add(id);
  if (!['n', 'd'].includes(pool)) fail(id, 'Pool muss n oder d sein');
  if (typeof question !== 'string' || question.length < 15 || question.length > 300) fail(id, 'Frage zu kurz/lang');
  if (!/\?$/.test(question)) fail(id, 'Frage endet nicht mit „?“');
  if (!unit || unit.length > 40) fail(id, 'Einheit fehlt');
  if (!Array.isArray(factors) || factors.length < 2) { fail(id, 'mindestens zwei Annahmen nötig'); continue; }
  let value = 1; const parts = [], assumptions = [];
  for (const fct of factors) {
    const div = fct[0] === '/';
    const [v, label] = div ? fct.slice(1) : fct;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) { fail(id, `ungültiger Faktor ${JSON.stringify(fct)}`); continue; }
    if (typeof label !== 'string' || label.length < 3) fail(id, `Annahme ohne Beschreibung ${JSON.stringify(fct)}`);
    value = div ? value / v : value * v;
    parts.push((parts.length ? (div ? ' ÷ ' : ' × ') : (div ? '1 ÷ ' : '')) + `${nf.format(v)} (${label})`);
    assumptions.push(`${label}: ${nf.format(v)}`);
  }
  const answer = roundSig(value);
  if (!(answer >= 3)) fail(id, `Antwort zu klein für Ganzzahl-Eingabe (${value})`);
  if (answer > 1e15) fail(id, `Antwort zu groß für die Zifferneingabe (max. 10^15): ${value}`);
  const solution = `${parts.join('')} = ${nf.format(Math.round(value * 1000) / 1000)} ≈ ${words(answer)} ${unit}`;
  const key = normKey(question);
  if (keys.has(key)) fail(id, `doppelte Frage (wie ${keys.get(key)})`); keys.set(key, id);
  out.push({ id, pool: pool === 'd' ? 'daily' : 'normal', category, question, unit, answer, solution,
    assumptions: assumptions.join(' · '), sources: sourceText(id, ref, origin), tok: tokens(question) });
}

// Beinahe-Duplikate (gleiche Kernwörter) melden
for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
  const s = jaccard(out[i].tok, out[j].tok);
  if (s >= 0.8) fail(out[j].id, `zu ähnlich zu ${out[i].id} (${Math.round(s * 100)} %): „${out[j].question}“ ~ „${out[i].question}“`);
}

const daily = out.filter(q => q.pool === 'daily').length;
if (out.length !== EXPECTED_TOTAL) errors.push(`Gesamtzahl ${out.length}, erwartet ${EXPECTED_TOTAL}`);
if (daily !== EXPECTED_DAILY) errors.push(`Daily-Pool ${daily}, erwartet ${EXPECTED_DAILY}`);

if (errors.length) {
  console.error('✗ Schätzfragen fehlerhaft:\n  ' + errors.join('\n  '));
  process.exit(1);
}

const lit = s => "'" + String(s).replace(/'/g, "''") + "'";
out.sort((a, b) => a.id.localeCompare(b.id));
const values = out.map(q => `  (${[lit(q.id), lit(q.pool), lit(q.category), lit(q.question), String(q.answer), lit(q.unit), lit(q.solution), lit(q.assumptions), lit(q.sources)].join(', ')})`).join(',\n');
const sql = `-- GENERIERT von scripts/build-estimation-questions.mjs – nicht von Hand bearbeiten.
-- Quelle: supabase/seed/estimation/*.mjs · ${out.length} Fragen (${out.length - daily} normal, ${daily} Daily).
-- Idempotent: Upsert über die stabile ID. Wiederholte Importe erzeugen keine Duplikate.
-- Bereits verplante Daily-Fragen bleiben im Daily-Pool (Trigger in schema/60_estimation_questions.sql).
begin;
insert into public.estimation_questions (id, pool, category, question, answer, unit, solution, assumptions, sources)
values
${values}
on conflict (id) do update set
  pool = excluded.pool, category = excluded.category, question = excluded.question, answer = excluded.answer,
  unit = excluded.unit, solution = excluded.solution, assumptions = excluded.assumptions, sources = excluded.sources,
  active = true;
-- Neue Daily-Fragen sofort ohne Wiederholung in die Zukunft verplanen.
select public.estimation_daily_plan_ahead() as neu_geplante_tage;
select * from public.estimation_daily_supply();
commit;
`;
if (check) {
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== sql) { console.error('✗ supabase/seed/estimation_questions.sql ist nicht aktuell – npm run db:estimation'); process.exit(1); }
  console.log(`✓ ${out.length} Schätzfragen geprüft (${daily} Daily), SQL aktuell`);
} else {
  writeFileSync(OUT, sql);
  console.log(`✓ ${out.length} Schätzfragen (${out.length - daily} normal, ${daily} Daily) → ${OUT}`);
}
