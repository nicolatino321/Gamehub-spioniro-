-- Migration 2026-11-23: Feedback von der Startseite (supabase/schema/83_feedback.sql)
-- Idempotent. Einspielen: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- =============================================================================
-- 83_feedback.sql – Feedback von der Startseite (Verbesserungen, Fehler, Sonstiges)
--
-- Anonym: Standardmäßig wird KEINE Identität gespeichert. Nur wenn der Absender „Meinen Namen mitsenden“ wählt
-- (und angemeldet ist), landen Konto-ID und Anzeigename im Eintrag. Zum Schutz vor Spam gibt es eine getrennte,
-- NICHT mit dem Eintrag verknüpfte Tabelle private.feedback_rate (Hash eines zufälligen Geräte-Schlüssels + Zeit,
-- wird nach einem Tag gelöscht).
--
-- Lesen/Verwalten dürfen nur Developer-Konten (role = 'dev'):
--   • Hub (oben links „Feedback“): feedback_list / feedback_set_status / feedback_delete (Benutzername + Code)
--   • Admin-Konsole (Tab „Feedback“): admin_console_feedback_* (Admin-Sitzung, siehe 40_admin_console_and_tournaments.sql)
-- Idempotent.
-- =============================================================================

create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  kind        text not null default 'idea' check (kind in ('idea','bug','other')),
  message     text not null check (char_length(message) between 3 and 2000),
  author_id   uuid references public.accounts(id) on delete set null,
  author_name text check (author_name is null or char_length(author_name) <= 60),
  status      text not null default 'new' check (status in ('new','read','done'))
);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;

create table if not exists private.feedback_rate (
  key_hash   bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists feedback_rate_key_idx on private.feedback_rate (key_hash, created_at desc);
alter table private.feedback_rate enable row level security;
revoke all on private.feedback_rate from public, anon, authenticated;

-- Absenden (jeder, auch ohne Konto). p_username/p_code nur nötig, wenn der Name mitgesendet wird.
create or replace function public.feedback_submit(
  p_message text, p_kind text, p_share_name boolean, p_client text,
  p_username text default null, p_code text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_msg  text := pg_catalog.btrim(coalesce(p_message, ''));
  v_kind text := coalesce(nullif(pg_catalog.btrim(coalesce(p_kind, '')), ''), 'idea');
  v_key  bytea;
  v_acc  public.accounts%rowtype;
  v_id   uuid;
  v_name text;
begin
  if pg_catalog.char_length(v_msg) < 3 then raise exception 'Bitte schreib etwas mehr.'; end if;
  if pg_catalog.char_length(v_msg) > 1000 then raise exception 'Bitte höchstens 1000 Zeichen.'; end if;
  if v_kind not in ('idea','bug','other') then v_kind := 'other'; end if;
  if pg_catalog.char_length(coalesce(p_client, '')) < 16 then raise exception 'Feedback konnte nicht gesendet werden.'; end if;
  v_key := extensions.digest(p_client, 'sha256');
  delete from private.feedback_rate where created_at < pg_catalog.now() - interval '1 day';
  if (select pg_catalog.count(*) from private.feedback_rate where key_hash = v_key and created_at > pg_catalog.now() - interval '1 hour') >= 5 then
    raise exception 'Du hast gerade schon mehrere Nachrichten gesendet. Versuch es später noch einmal.';
  end if;
  if (select pg_catalog.count(*) from private.feedback_rate where created_at > pg_catalog.now() - interval '1 minute') >= 20 then
    raise exception 'Gerade ist viel los – bitte gleich noch einmal versuchen.';
  end if;
  if coalesce(p_share_name, false) then
    v_acc := public._social_require_account(p_username, p_code);
    v_id := v_acc.id;
    v_name := pg_catalog.left(coalesce(nullif(v_acc.display_name, ''), v_acc.username), 60);
  end if;
  insert into private.feedback_rate(key_hash) values (v_key);
  insert into public.feedback(kind, message, author_id, author_name) values (v_kind, v_msg, v_id, v_name);
end;
$$;
revoke execute on function public.feedback_submit(text,text,boolean,text,text,text) from public;
grant execute on function public.feedback_submit(text,text,boolean,text,text,text) to anon, authenticated;

-- gemeinsame Bausteine (nur intern)
create or replace function private.feedback_list_json(p_status text, p_limit integer)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'new_count', (select pg_catalog.count(*) from public.feedback where status = 'new'),
    'total', (select pg_catalog.count(*) from public.feedback),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', f.id, 'created_at', f.created_at, 'kind', f.kind, 'message', f.message,
        'author_name', f.author_name, 'status', f.status) order by f.created_at desc)
      from (select * from public.feedback
             where p_status is null or status = p_status
             order by created_at desc limit greatest(1, least(coalesce(p_limit, 200), 500))) f
    ), '[]'::jsonb));
$$;
revoke execute on function private.feedback_list_json(text,integer) from public, anon, authenticated;

create or replace function private.feedback_set(p_id bigint, p_status text)
returns void language plpgsql set search_path = '' as $$
begin
  if p_status not in ('new','read','done') then raise exception 'Ungültiger Status'; end if;
  update public.feedback set status = p_status where id = p_id;
  if not found then raise exception 'Eintrag nicht gefunden'; end if;
end;
$$;
revoke execute on function private.feedback_set(bigint,text) from public, anon, authenticated;

create or replace function private.feedback_require_dev(p_username text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
end;
$$;
revoke execute on function private.feedback_require_dev(text,text) from public, anon, authenticated;

-- Hub (Developer-Konto): Liste, Status, Löschen
create or replace function public.feedback_list(p_username text, p_code text, p_status text default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.feedback_require_dev(p_username, p_code);
  return private.feedback_list_json(nullif(p_status, ''), p_limit);
end;
$$;
create or replace function public.feedback_set_status(p_username text, p_code text, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.feedback_require_dev(p_username, p_code);
  perform private.feedback_set(p_id, p_status);
end;
$$;
create or replace function public.feedback_delete(p_username text, p_code text, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.feedback_require_dev(p_username, p_code);
  delete from public.feedback where id = p_id;
end;
$$;

-- Admin-Konsole (Admin-Sitzung)
create or replace function public.admin_console_feedback_list(p_token text, p_status text default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return private.feedback_list_json(nullif(p_status, ''), p_limit);
end;
$$;
create or replace function public.admin_console_feedback_set(p_token text, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  perform private.feedback_set(p_id, p_status);
end;
$$;
create or replace function public.admin_console_feedback_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  delete from public.feedback where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.feedback_list(text,text,text,integer)',
    'public.feedback_set_status(text,text,bigint,text)',
    'public.feedback_delete(text,text,bigint)',
    'public.admin_console_feedback_list(text,text,integer)',
    'public.admin_console_feedback_set(text,bigint,text)',
    'public.admin_console_feedback_delete(text,bigint)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
