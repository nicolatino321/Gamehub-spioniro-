-- Migration: eigene Profilbilder (selbst gemalt). Inhalt = supabase/schema/58_custom_avatars.sql
-- Ausführen auf dem Pi: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 20261106130000_custom_avatars.sql
-- (idempotent; danach PostgREST-Schema-Reload über das NOTIFY am Ende)

-- =============================================================================
-- EIGENE PROFILBILDER (selbst gemalt, nur mit Account)
-- =============================================================================
-- Speicherung als kleines Bild (WebP/PNG, max. 64 KB, 256×256 im Client) direkt
-- in der Datenbank. Die Auth ist Eigenbau (Benutzername + Code), deshalb
-- schreibt ausschließlich ein credential-geprüfter SECURITY-DEFINER-RPC.
--
-- accounts.avatar erhält einen kurzen Verweis  custom:<account_id>:<version>
-- (avatar_id = NULL). So bleiben Freundeslisten, Lobbys und Realtime-Payloads
-- klein; die Bilddaten lädt der Client einmalig per custom_avatars_get() und
-- cacht sie anhand der Version.
-- =============================================================================

create table if not exists public.account_custom_avatars (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  image bytea not null check (pg_catalog.octet_length(image) between 64 and 65536),
  mime text not null check (mime in ('image/webp', 'image/png')),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default pg_catalog.now()
);
create index if not exists account_custom_avatars_updated_idx
  on public.account_custom_avatars (updated_at desc);

alter table public.account_custom_avatars enable row level security;
revoke all on table public.account_custom_avatars from public, anon, authenticated;
grant select, insert, update, delete on table public.account_custom_avatars to service_role;

-- Prüft Format anhand der Magic Bytes (nicht nur des angegebenen MIME-Typs).
create or replace function private.custom_avatar_mime(p_image bytea)
returns text
language sql immutable
set search_path = ''
as $$
  select case
    when pg_catalog.substr(p_image, 1, 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
    when pg_catalog.substr(p_image, 1, 4) = '\x52494646'::bytea
     and pg_catalog.substr(p_image, 9, 4) = '\x57454250'::bytea then 'image/webp'
    else null
  end;
$$;
revoke execute on function private.custom_avatar_mime(bytea) from public, anon, authenticated;

-- Eigenes Profilbild speichern (ersetzt ein vorhandenes).
create or replace function public.social_custom_avatar_set(
  p_username text, p_code text, p_image_base64 text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.accounts%rowtype;
  v_b64 text := pg_catalog.btrim(coalesce(p_image_base64, ''));
  v_image bytea;
  v_mime text;
  v_version integer;
  v_avatar text;
begin
  v_me := public._social_require_account(p_username, p_code);
  -- Data-URL-Präfix tolerieren (data:image/webp;base64,…)
  if v_b64 like 'data:%' then v_b64 := pg_catalog.split_part(v_b64, ',', 2); end if;
  if pg_catalog.length(v_b64) = 0 then raise exception 'Profilbild fehlt'; end if;
  if pg_catalog.length(v_b64) > 90000 then raise exception 'Profilbild ist zu groß (max. 64 KB)'; end if;
  begin
    v_image := pg_catalog.decode(v_b64, 'base64');
  exception when others then
    raise exception 'Profilbild ist ungültig';
  end;
  if pg_catalog.octet_length(v_image) > 65536 then raise exception 'Profilbild ist zu groß (max. 64 KB)'; end if;
  if pg_catalog.octet_length(v_image) < 64 then raise exception 'Profilbild ist ungültig'; end if;
  v_mime := private.custom_avatar_mime(v_image);
  if v_mime is null then raise exception 'Nur WebP- oder PNG-Bilder sind erlaubt'; end if;

  perform public._social_rate_limit_check(v_me.id, 'custom_avatar_set', 20, interval '1 hour');

  insert into public.account_custom_avatars(account_id, image, mime, version, updated_at)
  values (v_me.id, v_image, v_mime, 1, pg_catalog.now())
  on conflict (account_id) do update
    set image = excluded.image,
        mime = excluded.mime,
        version = public.account_custom_avatars.version + 1,
        updated_at = pg_catalog.now()
  returning version into v_version;

  v_avatar := 'custom:' || v_me.id::text || ':' || v_version::text;
  update public.accounts
     set avatar_id = null, avatar = v_avatar, updated_at = pg_catalog.now()
   where id = v_me.id;

  return pg_catalog.jsonb_build_object('avatar', v_avatar, 'version', v_version, 'mime', v_mime);
end;
$$;
revoke execute on function public.social_custom_avatar_set(text,text,text) from public;
grant execute on function public.social_custom_avatar_set(text,text,text) to anon, authenticated;

-- Eigenes Profilbild entfernen → zurück zu einem Standard-Avatar.
create or replace function public.social_custom_avatar_delete(p_username text, p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype; v_avatar text;
begin
  v_me := public._social_require_account(p_username, p_code);
  delete from public.account_custom_avatars where account_id = v_me.id;
  -- Leerer Avatar → Trigger _social_assign_default_avatar setzt einen Standard-Avatar.
  update public.accounts
     set avatar_id = null, avatar = '', updated_at = pg_catalog.now()
   where id = v_me.id and avatar like 'custom:%'
  returning avatar into v_avatar;
  return pg_catalog.jsonb_build_object('avatar', coalesce(v_avatar, v_me.avatar));
end;
$$;
revoke execute on function public.social_custom_avatar_delete(text,text) from public;
grant execute on function public.social_custom_avatar_delete(text,text) to anon, authenticated;

-- Bilder abrufen (öffentlich lesbar wie jeder Avatar; max. 50 IDs pro Aufruf).
create or replace function public.custom_avatars_get(p_ids uuid[])
returns table(account_id uuid, version integer, mime text, data text)
language sql stable security definer set search_path = '' as $$
  select c.account_id, c.version, c.mime, pg_catalog.encode(c.image, 'base64')
  from public.account_custom_avatars c
  join public.accounts a on a.id = c.account_id
  where c.account_id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
    -- nur das aktuell aktive Bild (Nutzer kann zurück zu einem Standard-Avatar wechseln)
    and a.avatar = 'custom:' || c.account_id::text || ':' || c.version::text
    and not coalesce(a.locked, false);
$$;
revoke execute on function public.custom_avatars_get(uuid[]) from public;
grant execute on function public.custom_avatars_get(uuid[]) to anon, authenticated;

-- Admin-Konsole: Liste der eigenen Profilbilder (neueste zuerst, mit Vorschau).
create or replace function public.admin_console_custom_avatars(p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_rows jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'username', a.username,
           'display_name', a.display_name,
           'version', c.version,
           'bytes', pg_catalog.octet_length(c.image),
           'updated_at', c.updated_at,
           'active', a.avatar like 'custom:%',
           'data_url', 'data:' || c.mime || ';base64,' || pg_catalog.encode(c.image, 'base64')
         ) order by c.updated_at desc), '[]'::jsonb)
    into v_rows
  from (select * from public.account_custom_avatars order by updated_at desc limit 200) c
  join public.accounts a on a.id = c.account_id;
  return v_rows;
end;
$$;
revoke execute on function public.admin_console_custom_avatars(text) from public;
grant execute on function public.admin_console_custom_avatars(text) to anon, authenticated;

-- Admin-Konsole: Profilbild eines Accounts löschen (Moderation).
create or replace function public.admin_console_delete_custom_avatar(p_token text, p_target_username text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_target text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_target_username, ''))); v_id uuid;
begin
  v_actor := private.admin_console_actor(p_token);
  select id into v_id from public.accounts where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  delete from public.account_custom_avatars where account_id = v_id;
  update public.accounts set avatar_id = null, avatar = '', updated_at = pg_catalog.now()
   where id = v_id and avatar like 'custom:%';
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_target, 'console:delete_custom_avatar');
end;
$$;
revoke execute on function public.admin_console_delete_custom_avatar(text,text) from public;
grant execute on function public.admin_console_delete_custom_avatar(text,text) to anon, authenticated;

-- account_save darf keinen fremden custom:-Verweis setzen (nur social_custom_avatar_set).
create or replace function private.reject_foreign_custom_avatar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.avatar like 'custom:%'
     and new.avatar is distinct from old.avatar
     and pg_catalog.split_part(new.avatar, ':', 2) <> new.id::text then
    new.avatar := old.avatar;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_accounts_reject_foreign_custom_avatar on public.accounts;
create trigger trg_accounts_reject_foreign_custom_avatar
  before update of avatar on public.accounts
  for each row execute procedure private.reject_foreign_custom_avatar();

notify pgrst, 'reload schema';
