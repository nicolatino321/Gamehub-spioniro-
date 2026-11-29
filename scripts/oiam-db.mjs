// One in a Million: eingebettetes Postgres (PGlite) mit nachgebauten Konten + 63_room_codes.sql + 86_one_in_a_million.sql.
// Genutzt von test-oiam-sql.mjs und test-oiam-ui.mjs (dort als Ersatz-Server hinter den RPCs).
// Einmalig: npm i --no-save @electric-sql/pglite
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const ACCOUNTS = [['anna', 'Anna', 'ABCD'], ['ben', 'Ben', 'BBBB'], ['cara', 'Cara', 'CCCC'], ['dana', 'Dana', 'DDDD'],
  ['emil', 'Emil', 'EEEE'], ['fynn', 'Fynn', 'FFFF'], ['dev', 'Dev', 'DEVV']];

// Kleiner Testkatalog: zwei Fragen mit Antworten/Aliassen in bekannter Bekanntheitsreihenfolge
export const FIXTURE = {
  categories: [['laender', 'Länder & Städte'], ['tiere', 'Tiere'], ['essen', 'Essen & Trinken']],
  questions: [
    { id: 1, key: 'land-eu', cat: 'laender', q: 'Nenne ein Land in Europa.', answers: [
      ['Deutschland', ['Germany', 'BRD']], ['Frankreich', ['France']], ['Italien', ['Italy']], ['Spanien', ['Spain']], ['Schweden', ['Sweden']],
      ['Österreich', ['Austria', 'Oesterreich']], ['Polen', ['Poland']], ['Griechenland', ['Greece']], ['Norwegen', ['Norway']], ['Portugal', []],
      ['Slowenien', ['Slovenia']], ['Slowakei', ['Slovakia']], ['Montenegro', []], ['Andorra', []], ['San Marino', []], ['Liechtenstein', []],
      ['Vereinigtes Königreich', ['Großbritannien', 'UK', 'England']], ['Bosnien und Herzegowina', ['Bosnien']], ['Nordmazedonien', ['Mazedonien']], ['Malta', []]],
      jackpot: ['San Marino', 'Eine der ältesten Republiken der Welt, vollständig von Italien umschlossen.'] },
    { id: 2, key: 'hunderasse', cat: 'tiere', q: 'Nenne eine Hunderasse.', answers: [
      ['Labrador Retriever', ['Labrador']], ['Deutscher Schäferhund', ['Schäferhund']], ['Golden Retriever', []], ['Dackel', ['Dachshund', 'Teckel']],
      ['Mops', ['Pug']], ['Pudel', ['Poodle']], ['Chihuahua', []], ['Beagle', []], ['Dalmatiner', ['Dalmatian']], ['Xoloitzcuintle', ['Mexikanischer Nackthund']],
      ['Bergamasker Hirtenhund', []], ['Lagotto Romagnolo', []]] },
    { id: 3, key: 'obst', cat: 'essen', q: 'Nenne eine Obstsorte.', answers: [
      ['Apfel', []], ['Banane', []], ['Erdbeere', []], ['Kirsche', []], ['Birne', []], ['Mango', []], ['Ananas', []], ['Kiwi', []], ['Litschi', []],
      ['Physalis', ['Andenbeere']], ['Kaki', []], ['Durian', []]] },
  ],
};

// schema: andere Schemadatei (relativ zum Repo), z. B. eine ältere Migration für Upgrade-Tests; seed: 'fixture' | 'full' | 'none'
export async function setupOiamDb({ twice = false, seed = 'fixture', schema = 'supabase/schema/86_one_in_a_million.sql' } = {}) {
  let PGlite, pgcrypto, fuzzystrmatch;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
    ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto'));
    ({ fuzzystrmatch } = await import('@electric-sql/pglite/contrib/fuzzystrmatch'));
  } catch (_) {
    console.error('PGlite fehlt: npm i --no-save @electric-sql/pglite');
    process.exit(1);
  }
  const db = new PGlite({ extensions: { pgcrypto, fuzzystrmatch } });
  await db.exec(`create schema if not exists extensions; create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;
create role anon; create role authenticated;
create table public.accounts (id uuid primary key default gen_random_uuid(), username text unique not null, display_name text not null,
  avatar text not null default '', code_hash text, role text, locked boolean, locked_until timestamptz, ban_name boolean, ban_leaderboard boolean default false);
create table public.test_friends (a uuid, b uuid);
create or replace function public._social_require_account(p_username text, p_code text) returns accounts language plpgsql security definer set search_path = public, extensions as $$
declare v_account accounts%rowtype;
begin
  select * into v_account from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if v_account.code_hash is null or v_account.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v_account.code_hash) then raise exception 'wrong code'; end if;
  return v_account;
end $$;
create or replace function public._social_are_friends(a uuid, b uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.test_friends f where (f.a = $1 and f.b = $2) or (f.a = $2 and f.b = $1)) $$;
create or replace function public._social_is_blocked(a uuid, b uuid) returns boolean language sql stable as $$ select false $$;
insert into public.accounts(username, display_name, avatar, code_hash, role) values
${ACCOUNTS.map(([u, d, c]) => `('${u}', '${d}', '', extensions.crypt('${c}', extensions.gen_salt('bf', 4)), ${u === 'dev' ? "'dev'" : 'null'})`).join(',\n')};`);
  await db.exec(readFileSync(join(ROOT, 'supabase/schema/63_room_codes.sql'), 'utf8'));
  const sql = readFileSync(join(ROOT, schema), 'utf8');
  await db.exec(sql);
  if (twice) await db.exec(sql);   // idempotent
  if (seed === 'fixture') await db.exec(fixtureSql());
  else if (seed === 'full') await db.exec(readFileSync(join(ROOT, 'supabase/seed/oiam_questions.sql'), 'utf8'));
  return db;
}

// Gleiche Aufbereitung wie das Build-Skript (vereinfacht): Rang = Reihenfolge, Aliasse normalisiert
export function fixtureSql() {
  const esc = s => "'" + String(s).replace(/'/g, "''") + "'";
  const L = (globalThis.__oiamLogic ||= (() => { const m = { exports: {} }; new Function('module', 'exports', readFileSync(join(ROOT, 'games/one-in-a-million/logic.js'), 'utf8'))(m, m.exports); return m.exports; })());
  const out = ['begin;'];
  out.push('insert into public.oiam_categories(key, name, sort) values ' + FIXTURE.categories.map(([k, n], i) => `(${esc(k)}, ${esc(n)}, ${i})`).join(', ') + ' on conflict do nothing;');
  let aid = 1;
  for (const q of FIXTURE.questions) {
    out.push(`insert into public.oiam_questions(id, key, cat, fam, kind, prompt, difficulty, daily_ok, answer_count) values (${q.id}, ${esc(q.key)}, ${esc(q.cat)}, ${esc(q.key)}, 'sache', ${esc(q.q)}, 2, true, ${q.answers.length}) on conflict do nothing;`);
    const n = q.answers.length, prior = L.priorTiers(q.answers.map((_, i) => n - i), 'sache');
    q.answers.forEach(([name, aliases], i) => {
      const id = q.id * 1000 + i;
      out.push(`insert into private.oiam_answers(id, question_id, ref, name, pop, views, prior_tier) values (${id}, ${q.id}, ${esc('t:' + name)}, ${esc(name)}, ${(n - i) / 2}, ${(n - i) * 1000}, ${prior[i]}) on conflict do nothing;`);
      for (const k of new Set([name, ...aliases].map(L.norm))) out.push(`insert into private.oiam_aliases(question_id, key, answer_id) values (${q.id}, ${esc(k)}, ${id}) on conflict do nothing;`);
      aid++;
    });
    if (q.jackpot) {      // kuratierte Frage: „One in a Million“-Antwort mit Begründung (wie supabase/seed/oiam_questions.sql)
      const id = q.id * 1000 + q.answers.findIndex(([name]) => name === q.jackpot[0]);
      out.push(`update private.oiam_answers set prior_tier = 5, prior_basis = 'redaktion' where id = ${id};`);
      out.push(`insert into private.oiam_jackpots(question_id, answer_id, reason) values (${q.id}, ${id}, ${esc(q.jackpot[1])}) on conflict (question_id) do update set answer_id = excluded.answer_id, reason = excluded.reason;`);
    }
  }
  out.push('select private.oiam_seed_tiers();', 'commit;');
  return out.join('\n');
}
