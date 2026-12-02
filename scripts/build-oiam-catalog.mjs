// One in a Million – Fragenkatalog bauen.
//
//   node scripts/build-oiam-catalog.mjs            Katalog aus scripts/oiam/fragen/ + Messwerten bauen → catalog.json, SQL, Steckbriefe
//   node scripts/build-oiam-catalog.mjs --offline  nur SQL aus supabase/seed/oiam/catalog.json neu schreiben
//   node scripts/build-oiam-catalog.mjs --check    prüfen, ob Katalog und SQL zu Fragen und Messung passen (npm run ci:check)
//   node scripts/build-oiam-catalog.mjs --report   zusätzlich Stufenverteilung je Frage ausgeben
//
// Regeln: docs/OIAM_FRAGEN_SYSTEM.md. Eingaben
//   scripts/oiam/fragen/            Fragenpakete (Format im Kopf von index.mjs), vor jedem Build geprüft (validate)
//   supabase/seed/oiam/messung.json Bekanntheit je Antwort (npm run db:oiam-messen: Wikipedia-Aufrufe, Google Books Ngram)
// Ausgaben
//   supabase/seed/oiam/catalog.json   fertiger Katalog (Fragen, Antworten, Schreibweisen, Stufen, Messwerte)
//   supabase/seed/oiam/ids.json       stabile IDs (Fragen- und Antwortnummern bleiben über alle Builds gleich)
//   supabase/seed/oiam_questions.sql  Seed für supabase/schema/86_one_in_a_million.sql
//   docs/OIAM_FRAGEN_KATALOG.md       Steckbrief jeder Frage (generiert)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { FRAGEN, CATEGORIES, MIN_QUESTIONS, DAILY_POOL, DATA_CUTS, buildFrage, validate } from './oiam/fragen/index.mjs';

const require = createRequire(import.meta.url);
const L = require('../games/one-in-a-million/logic.js');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = join(ROOT, 'supabase', 'seed', 'oiam');
const MESSUNG = join(SEED, 'messung.json'), CATALOG_OUT = join(SEED, 'catalog.json'), IDS = join(SEED, 'ids.json');
const SQL_OUT = join(ROOT, 'supabase', 'seed', 'oiam_questions.sql');
const DOC_OUT = join(ROOT, 'docs', 'OIAM_FRAGEN_KATALOG.md');
const args = process.argv.slice(2);
const CHECK = args.includes('--check'), OFFLINE = args.includes('--offline');

const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (_) { return d; } };
const writeJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v) + '\n'); };
function fail(errs) {
  console.error(`✗ One-in-a-Million-Fragen: ${errs.length} Fehler – nichts geschrieben.`);
  for (const e of errs.slice(0, 120)) console.error('  ' + e);
  if (errs.length > 120) console.error(`  … und ${errs.length - 120} weitere`);
  process.exit(1);
}

function build() {
  const M = readJson(MESSUNG, null);
  if (!M) throw new Error('Messwerte fehlen: supabase/seed/oiam/messung.json (npm run db:oiam-messen)');
  const built = FRAGEN.map(def => ({ def, ...buildFrage(def, L, M) }));
  const errs = validate(FRAGEN, built.map(b => ({ key: b.def.key, answers: b.answers, errors: b.errors })), L);
  if (errs.length) fail(errs);
  const questions = built.map(({ def, answers, keys, vague, jackpot, sources }) => ({
    key: def.key, cat: def.cat, fam: def.fam, kind: def.kind, pool: def.pool, q: def.q, basis: 'daten',
    answers, keys, vague, jackpot, sources, gf: def.gf, sb: def.sb || '',
  }));
  return { built: M.stand || new Date().toISOString().slice(0, 10), sources: M.quellen, cuts: DATA_CUTS, questions };
}

// ── IDs und SQL ─────────────────────────────────────────────────────────────
function assignIds(cat, ids, create) {
  for (const q of cat.questions) {
    if (!ids.q[q.key]) { if (!create) return false; ids.q[q.key] = ids.nextQ++; }
    q.id = ids.q[q.key];
    for (const a of q.answers) {
      const k = q.key + '|' + a.ref;
      if (!ids.a[k]) { if (!create) return false; ids.a[k] = ids.nextA++; }
      a.id = ids.a[k];
    }
  }
  return true;
}
const sq = s => "'" + String(s).replace(/'/g, "''") + "'";
function toSql(cat) {
  const out = [];
  const nA = cat.questions.reduce((a, q) => a + q.answers.length, 0);
  out.push('-- GENERIERT von scripts/build-oiam-catalog.mjs – nicht von Hand ändern.');
  out.push(`-- Stand: ${cat.built} · ${cat.questions.length} Fragen (${cat.questions.filter(q => q.pool === 'daily').length} nur für die Daily) · ${nA} Antworten.`);
  out.push('-- Regeln: docs/OIAM_FRAGEN_SYSTEM.md · Seltenheit aus Wikipedia-Aufrufen und Google Books Ngram (supabase/seed/oiam/messung.json).');
  out.push('-- Setzt supabase/schema/86_one_in_a_million.sql voraus. Idempotent; alle übrigen Fragen werden abgeschaltet (Statistik bleibt).');
  out.push('begin;');
  // Vorab-Prüfung: Fragen-ID und Schlüssel müssen zur Datenbank passen (stabile IDs aus ids.json). Sonst bricht der Import
  // ab, bevor etwas geändert wird – eine vorhandene Frage wird nie von einer anderen überschrieben.
  out.push(`do $$ begin
  if exists (select 1 from (values ${cat.questions.map(q => `(${q.id},${sq(q.key)})`).join(',')}) v(id, key)
             join public.oiam_questions q on q.id = v.id or q.key = v.key where q.id <> v.id or q.key <> v.key) then
    raise exception 'One in a Million: Fragen-IDs passen nicht zur Datenbank (ids.json) – Import abgebrochen, nichts geändert.';
  end if;
end $$;`);
  out.push('insert into public.oiam_categories(key, name, sort) values');
  out.push(CATEGORIES.map(([k, n], i) => `(${sq(k)}, ${sq(n)}, ${i})`).join(',\n') + '\non conflict (key) do update set name = excluded.name, sort = excluded.sort;');
  out.push('update public.oiam_questions set active = false;');
  for (const q of cat.questions) {
    const refId = new Map(q.answers.map(a => [a.ref, a.id]));
    out.push(`insert into public.oiam_questions(id, key, cat, fam, kind, prompt, difficulty, daily_ok, answer_count, active, pool) values (${q.id}, ${sq(q.key)}, ${sq(q.cat)}, ${sq(q.fam)}, ${sq(q.kind)}, ${sq(q.q)}, 2, ${q.pool === 'daily'}, ${q.answers.length}, true, ${sq(q.pool)})
on conflict (id) do update set key = excluded.key, cat = excluded.cat, fam = excluded.fam, kind = excluded.kind, prompt = excluded.prompt, daily_ok = excluded.daily_ok, answer_count = excluded.answer_count, active = true, pool = excluded.pool;`);
    out.push(`update private.oiam_answers set active = false where question_id = ${q.id} and source = 'seed';`);
    for (let i = 0; i < q.answers.length; i += 500) {
      out.push('insert into private.oiam_answers(id, question_id, ref, name, pop, views, prior_tier, active, source, prior_basis) values');
      out.push(q.answers.slice(i, i + 500).map(a => `(${a.id},${q.id},${sq(a.ref)},${sq(a.name)},${a.pop},${Math.round(a.views || 0)},${a.prior},true,'seed','bekanntheit')`).join(',\n'));
      out.push('on conflict (id) do update set name = excluded.name, pop = excluded.pop, views = excluded.views, prior_tier = excluded.prior_tier, prior_basis = excluded.prior_basis, tier_override = null, active = true;');
    }
    out.push(`delete from private.oiam_aliases where question_id = ${q.id} and source = 'seed';`);
    const keys = q.keys.map(([k, ref]) => [k, refId.get(ref)]).filter(([, id]) => id);
    for (let i = 0; i < keys.length; i += 1000) {
      out.push('insert into private.oiam_aliases(question_id, key, answer_id, source) values');
      out.push(keys.slice(i, i + 1000).map(([k, id]) => `(${q.id},${sq(k)},${id},'seed')`).join(',\n'));
      out.push('on conflict (question_id, key) do nothing;');
    }
    out.push(`delete from private.oiam_vague where question_id = ${q.id} and source = 'seed';`);
    if ((q.vague || []).length) out.push('insert into private.oiam_vague(question_id, key, source) values ' + q.vague.map(k => `(${q.id},${sq(k)},'seed')`).join(',') + ' on conflict do nothing;');
    out.push(`insert into private.oiam_jackpots(question_id, answer_id, reason, basis) values (${q.id}, ${refId.get(q.jackpot.ref)}, ${sq(q.jackpot.reason)}, 'redaktion')
on conflict (question_id) do update set answer_id = excluded.answer_id, reason = excluded.reason, basis = excluded.basis;`);
    out.push(`delete from private.oiam_sources where question_id = ${q.id};`);
    if (q.sources.length) out.push('insert into private.oiam_sources(question_id, n, label, url) values ' + q.sources.map((s, i) => `(${q.id},${i + 1},${sq(s.label)},${s.url ? sq(s.url) : 'null'})`).join(',') + ';');
  }
  // Nach-Prüfung (vor commit, sonst wird alles zurückgerollt)
  out.push(`do $$ begin
  if exists (select 1 from private.oiam_aliases al join private.oiam_answers a on a.id = al.answer_id where a.question_id <> al.question_id) then
    raise exception 'One in a Million: Schreibweise zeigt auf die Antwort einer anderen Frage – Import abgebrochen.';
  end if;
  if exists (select 1 from public.oiam_questions q left join private.oiam_jackpots j on j.question_id = q.id
             left join private.oiam_answers a on a.id = j.answer_id and a.question_id = q.id where q.active and (a.id is null or not a.active)) then
    raise exception 'One in a Million: aktive Frage ohne gültige One-in-a-Million-Antwort – Import abgebrochen.';
  end if;
end $$;`);
  out.push('select private.oiam_seed_tiers();');
  out.push('commit;');
  return out.join('\n') + '\n';
}

// ── Steckbriefe (System Abschnitt 7), generiert ─────────────────────────────
const TIER_NAME = { 0: 'Naheliegend', 2: 'Solide', 3: 'Selten', 4: 'Tiefgang', 5: 'One in a Million' };
function toDoc(cat) {
  const out = [];
  const nA = cat.questions.reduce((a, q) => a + q.answers.length, 0);
  out.push('# One in a Million – Steckbriefe aller Fragen');
  out.push('');
  out.push(`GENERIERT von \`scripts/build-oiam-catalog.mjs\` – nicht von Hand ändern (Quelle: \`scripts/oiam/fragen/\`).`, '');
  out.push(`Stand der Messung: ${cat.built} · ${cat.questions.length} Fragen, davon ${cat.questions.filter(q => q.pool === 'daily').length} nur für die Daily · ${nA} Antworten.`, '');
  out.push(`Regeln: [OIAM_FRAGEN_SYSTEM.md](OIAM_FRAGEN_SYSTEM.md) · Protokoll: [OIAM_FRAGEN_PROTOKOLL.md](OIAM_FRAGEN_PROTOKOLL.md)`);
  out.push('');
  out.push('Kopf/Mittelfeld/Nische = die bekanntesten, mittleren und seltensten Antworten **laut Messung**. Seltenheit: Typ `name` nach');
  out.push('Wikipedia-Aufrufen (deutsche Wikipedia, Median der Tagesaufrufe, 60 Tage), Typ `sache` nach dem Durchschnitt der Rangplätze aus');
  out.push(`Wikipedia-Aufrufen und Google Books Ngram (Deutsch). Stufen nach Rangplatz: ${DATA_CUTS.map(c => Math.round(c * 100) + ' %').join(' / ')}.`);
  out.push('K1–K8 sind für jede Frage geprüft (redaktionell; maschinell: Größe, Begriffe im Fragetext, Dubletten, Jackpot laut Daten selten).');
  out.push('');
  for (const [ck, cn] of CATEGORIES) {
    const qs = cat.questions.filter(q => q.cat === ck);
    if (!qs.length) continue;
    out.push(`## ${cn} (${qs.length})`);
    out.push('');
    for (const q of qs) {
      const by = q.answers.slice().sort((a, b) => a.pos - b.pos);
      const n = by.length, mid = Math.floor(n / 2);
      const names = arr => arr.map(a => a.name).join(', ');
      const jp = q.answers.find(a => a.ref === q.jackpot.ref);
      const noVal = q.answers.filter(a => a.views == null && a.ngram == null).length;
      const dist = [0, 2, 3, 4, 5].map(t => `${TIER_NAME[t]} ${q.answers.filter(a => a.prior === t).length}`).join(' · ');
      out.push(`### ${q.key} – „${q.q}“`);
      out.push(`${q.pool === 'daily' ? '**Daily-Pool**' : 'Endlos/Räume'} · Typ ${q.kind} · Familie ${q.fam} · ${n} Antworten`);
      out.push(`- Kopf: ${names(by.slice(0, 3))}`);
      out.push(`- Mittelfeld: ${names(by.slice(Math.max(0, mid - 1), mid + 2))}`);
      out.push(`- Nische: ${names(by.slice(-5))}`);
      out.push(`- Jackpot: ${jp.name} – „${q.jackpot.reason}“ (Rangplatz ${Math.round(jp.pos * 100)} %)`);
      out.push(`- Stufen: ${dist}${noVal ? ` · ohne Messwert: ${noVal}` : ''}`);
      out.push(`- Quellen: ${q.sources.map(s => s.url ? `[${s.label}](${s.url})` : s.label).join(' · ')}`);
      out.push(`- Grenzfälle: ${q.gf}`);
      if (q.sb) out.push(`- Sammelbegriffe: ${q.sb}`);
      out.push('');
    }
  }
  return out.join('\n');
}

function stats(cat) {
  const byCat = {}, byKind = {};
  for (const q of cat.questions) { byCat[q.cat] = (byCat[q.cat] || 0) + 1; byKind[q.kind] = (byKind[q.kind] || 0) + 1; }
  return `je Bereich: ${Object.entries(byCat).map(([c, n]) => `${c} ${n}`).join(', ')} · je Typ: ${Object.entries(byKind).map(([c, n]) => `${c} ${n}`).join(', ')}`;
}
const strip = q => JSON.stringify({ ...q, id: undefined, answers: q.answers.map(a => ({ ...a, id: undefined })) });

function main() {
  if (CHECK || OFFLINE) {
    const cat = readJson(CATALOG_OUT, null);
    if (!cat) { console.error('Katalog fehlt: supabase/seed/oiam/catalog.json – npm run db:oiam'); process.exit(1); }
    const ids = readJson(IDS, null);
    if (!ids || !assignIds(cat, ids, false)) { console.error('supabase/seed/oiam/ids.json passt nicht zum Katalog – npm run db:oiam'); process.exit(1); }
    if (CHECK) {
      const fresh = build();
      const a = new Map(fresh.questions.map(q => [q.key, strip(q)]));
      if (cat.questions.length !== a.size || cat.questions.some(q => a.get(q.key) !== strip(q))) {
        console.error('Fragen (scripts/oiam/fragen/) oder Messung sind neuer als der Katalog – npm run db:oiam'); process.exit(1);
      }
      if (!existsSync(DOC_OUT) || readFileSync(DOC_OUT, 'utf8') !== toDoc(cat)) { console.error('docs/OIAM_FRAGEN_KATALOG.md ist veraltet – npm run db:oiam'); process.exit(1); }
    }
    const want = toSql(cat);
    if (OFFLINE) { writeFileSync(SQL_OUT, want); console.log('✓ SQL neu geschrieben'); return; }
    if (want !== (existsSync(SQL_OUT) ? readFileSync(SQL_OUT, 'utf8') : '')) { console.error('supabase/seed/oiam_questions.sql ist veraltet – npm run db:oiam-offline'); process.exit(1); }
    if (cat.questions.length < MIN_QUESTIONS) { console.error(`Zu wenige Fragen im Katalog: ${cat.questions.length} (mindestens ${MIN_QUESTIONS})`); process.exit(1); }
    const daily = cat.questions.filter(q => q.pool === 'daily').length;
    if (daily < DAILY_POOL) { console.error(`Zu wenige Daily-Fragen: ${daily} (mindestens ${DAILY_POOL})`); process.exit(1); }
    console.log(`✓ One in a Million: ${cat.questions.length} Fragen (${daily} Daily-Pool), ${cat.questions.reduce((s, q) => s + q.answers.length, 0)} Antworten, SQL und Steckbriefe aktuell`);
    return;
  }
  const cat = build();
  const ids = readJson(IDS, { q: {}, a: {}, nextQ: 1, nextA: 1 });
  assignIds(cat, ids, true);
  writeJson(IDS, ids);
  writeJson(CATALOG_OUT, { ...cat, questions: cat.questions.map(q => JSON.parse(strip(q))) });
  writeFileSync(SQL_OUT, toSql(cat));
  writeFileSync(DOC_OUT, toDoc(cat));
  const nA = cat.questions.reduce((a, q) => a + q.answers.length, 0);
  console.log(`✓ ${cat.questions.length} Fragen (${cat.questions.filter(q => q.pool === 'daily').length} Daily-Pool), ${nA} Antworten → ${SQL_OUT}`);
  console.log('  ' + stats(cat));
  if (args.includes('--report')) for (const q of cat.questions) {
    const by = q.answers.slice().sort((a, b) => a.pos - b.pos), nv = q.answers.filter(a => a.views == null && a.ngram == null).length;
    console.log(`${q.key.padEnd(30)} ${String(q.answers.length).padStart(4)} ohne:${String(nv).padStart(3)}  0:${by.slice(0, 3).map(a => a.name).join('/')} | ende:${by.slice(-3).map(a => a.name).join('/')} | jp:${q.answers.find(a => a.ref === q.jackpot.ref).name}`);
  }
}
main();
