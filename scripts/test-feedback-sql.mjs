// Feedback-SQL (supabase/schema/83_feedback.sql) gegen ein eingebettetes Postgres (PGlite) mit nachgebauten Konten/Admin-Sitzungen.
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-feedback-sql.mjs
// Geprüft: anonym speichern, Name nur auf Wunsch, Spam-Bremse, Lesen nur für Dev, Status/Löschen, Admin-Konsole, idempotent.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
import { readFileSync } from 'node:fs';
const db = new PGlite({ extensions: { pgcrypto } });
const sql = readFileSync(join(ROOT, 'supabase/schema/83_feedback.sql'), 'utf8');
const f40 = readFileSync(join(ROOT, 'supabase/schema/40_admin_console_and_tournaments.sql'), 'utf8');
const actor = f40.slice(f40.indexOf('create or replace function private.admin_console_actor'), f40.indexOf('revoke execute on function private.admin_console_actor'));
await db.exec(`create schema if not exists extensions; create schema if not exists private; create extension if not exists pgcrypto with schema extensions;
create role anon; create role authenticated;
create table public.accounts (id uuid primary key default gen_random_uuid(), username text unique not null, display_name text not null, code_hash text, role text, locked boolean, locked_until timestamptz, ban_name boolean);
create table public.admin_console_sessions (token_hash bytea primary key, admin_username text, expires_at timestamptz, last_used_at timestamptz);
create or replace function _social_require_account(p_username text, p_code text) returns accounts language plpgsql security definer set search_path = public, extensions as $$
declare v_account accounts%rowtype;
begin
  select * into v_account from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if v_account.code_hash is null or v_account.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v_account.code_hash) then raise exception 'wrong code'; end if;
  return v_account;
end $$;
${actor}
insert into public.accounts(username, display_name, code_hash, role) values
 ('anna','Anna', extensions.crypt('ABCD', extensions.gen_salt('bf')), null),
 ('boss','Boss', extensions.crypt('WXYZ', extensions.gen_salt('bf')), 'dev');
insert into public.admin_console_sessions values (extensions.digest('t'||repeat('x',40),'sha256'),'boss', now()+interval '1 hour', now());
`);
await db.exec(sql); await db.exec(sql);   // zweimal: idempotent
let n = 0; const ok = (c, m) => { n++; console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) process.exitCode = 1; };
const err = async q => { try { await db.query(q); return null; } catch (e) { return e.message; } };
const C = "'client-key-0123456789'";
ok(await err(`select public.feedback_submit('Mehr Spiele bitte', 'idea', false, ${C})`) === null, 'anonym absenden');
let r = (await db.query('select * from public.feedback')).rows[0];
ok(r.author_id === null && r.author_name === null && r.kind === 'idea' && r.status === 'new', 'anonym: keine Identität gespeichert');
ok((await err(`select public.feedback_submit('Hi', 'idea', false, ${C})`)).includes('mehr'), 'zu kurz abgelehnt');
ok((await err(`select public.feedback_submit('Name teilen ohne Konto', 'bug', true, ${C})`)).includes('account not found'), 'Name teilen ohne Konto: Fehler');
ok((await err(`select public.feedback_submit('Falscher Code hier', 'bug', true, ${C}, 'anna', 'NOPE')`)).includes('wrong code'), 'falscher Code: Fehler');
ok(await err(`select public.feedback_submit('Mit Namen: Poker lahmt', 'bug', true, ${C}, 'anna', 'abcd')`) === null, 'mit Namen absenden');
r = (await db.query(`select * from public.feedback where message like 'Mit Namen%'`)).rows[0];
ok(r.author_name === 'Anna' && r.author_id, 'Name wird gespeichert, wenn gewählt');
ok(await err(`select public.feedback_submit('Eins mehr zum Test', 'zzz', false, ${C})`) === null && (await db.query(`select kind from public.feedback where message like 'Eins mehr%'`)).rows[0].kind === 'other', 'unbekannte Art wird „other“');
await db.query(`select public.feedback_submit('Vierte Nachricht ok', 'idea', false, ${C})`);
await db.query(`select public.feedback_submit('Fünfte Nachricht ok', 'idea', false, ${C})`);
ok((await err(`select public.feedback_submit('Sechste Nachricht stop', 'idea', false, ${C})`)).includes('mehrere'), 'Rate-Limit: 6. Nachricht pro Stunde und Gerät abgelehnt');
ok(await err(`select public.feedback_submit('Anderes Gerät funktioniert', 'idea', false, 'andere-client-key-9999')`) === null, 'anderes Gerät ist nicht betroffen');
ok((await db.query('select count(*)::int c from private.feedback_rate')).rows[0].c === 6, 'Rate-Tabelle zählt, ohne Verweis auf Einträge');
ok((await err(`select public.feedback_list('anna','ABCD')`)).includes('Keine Berechtigung'), 'Liste: normale Konten dürfen nicht lesen');
ok((await err(`select public.feedback_list('boss','nope')`)).includes('wrong code'), 'Liste: falscher Code');
const list = (await db.query(`select public.feedback_list('boss','wxyz') j`)).rows[0].j;
ok(list.total === 6 && list.new_count === 6 && list.items.length === 6, 'Liste für Dev: 6 Einträge, neueste zuerst');
ok(list.items.every(i => !('author_id' in i)), 'Liste enthält keine Konto-IDs');
ok(list.items.some(i => i.author_name === 'Anna') && list.items.filter(i => i.author_name === null).length === 5, 'Name nur beim einen Eintrag, sonst anonym');
const id = list.items[0].id;
ok(await err(`select public.feedback_set_status('boss','WXYZ', ${id}, 'read')`) === null, 'Status setzen');
ok((await db.query(`select public.feedback_list('boss','WXYZ','new') j`)).rows[0].j.items.length === 5, 'Filter „neu“ blendet Gelesene aus');
ok((await err(`select public.feedback_set_status('boss','WXYZ', ${id}, 'kaputt')`)).includes('Ungültig'), 'ungültiger Status');
ok((await err(`select public.feedback_delete('anna','ABCD', ${id})`)).includes('Keine Berechtigung'), 'Löschen nur für Dev');
ok(await err(`select public.feedback_delete('boss','WXYZ', ${id})`) === null && (await db.query('select count(*)::int c from public.feedback')).rows[0].c === 5, 'Löschen');
const tok = "'t'||repeat('x',40)";
const al = (await db.query(`select public.admin_console_feedback_list(${tok}) j`)).rows[0].j;
ok(al.total === 5, 'Admin-Konsole: Liste mit Sitzung');
ok((await err(`select public.admin_console_feedback_list('kurz')`)).includes('Admin-Sitzung'), 'Admin-Konsole: ohne gültige Sitzung abgelehnt');
ok(await err(`select public.admin_console_feedback_set(${tok}, ${al.items[0].id}, 'done')`) === null, 'Admin-Konsole: Status');
ok(await err(`select public.admin_console_feedback_delete(${tok}, ${al.items[0].id})`) === null, 'Admin-Konsole: Löschen');
console.log(n + ' Prüfungen');
