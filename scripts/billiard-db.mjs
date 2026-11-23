// Billard: eingebettetes Postgres (PGlite) mit nachgebauten Konten + 63_room_codes.sql + 84_billiard.sql.
// Genutzt von test-billiard-sql.mjs und test-billiard-ui.mjs (dort als Ersatz-Server hinter den RPCs).
// Einmalig: npm i --no-save @electric-sql/pglite
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const ACCOUNTS = [['anna', 'Anna', 'ABCD'], ['ben', 'Ben', 'BBBB'], ['cara', 'Cara', 'CCCC']];

export async function setupBilliardDb({ twice = false } = {}) {
  let PGlite, pgcrypto;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
    ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto'));
  } catch (_) {
    console.error('PGlite fehlt: npm i --no-save @electric-sql/pglite');
    process.exit(1);
  }
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create schema if not exists extensions; create schema if not exists private; create extension if not exists pgcrypto with schema extensions;
create role anon; create role authenticated;
create table public.accounts (id uuid primary key default gen_random_uuid(), username text unique not null, display_name text not null, avatar text not null default '', code_hash text, role text, locked boolean, locked_until timestamptz, ban_name boolean);
create or replace function public._social_require_account(p_username text, p_code text) returns accounts language plpgsql security definer set search_path = public, extensions as $$
declare v_account accounts%rowtype;
begin
  select * into v_account from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if v_account.code_hash is null or v_account.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v_account.code_hash) then raise exception 'wrong code'; end if;
  return v_account;
end $$;
insert into public.accounts(username, display_name, avatar, code_hash) values
${ACCOUNTS.map(([u, d, c], i) => `('${u}', '${d}', '${i ? '' : 'fox'}', extensions.crypt('${c}', extensions.gen_salt('bf', 4)))`).join(',\n')};`);
  await db.exec(readFileSync(join(ROOT, 'supabase/schema/63_room_codes.sql'), 'utf8'));
  const sql = readFileSync(join(ROOT, 'supabase/schema/84_billiard.sql'), 'utf8');
  await db.exec(sql);
  if (twice) await db.exec(sql);   // idempotent
  return db;
}
