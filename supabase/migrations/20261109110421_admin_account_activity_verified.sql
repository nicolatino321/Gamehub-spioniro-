-- Admin-Accountübersicht und Rolle „Verifiziert“.
-- Aktivitätsphasen basieren auf bestätigten Heartbeats, nicht auf exakten Abmeldungen.
-- Frühere Phasen werden nicht erfunden. Die letzten 30 Tage bleiben gespeichert.
alter table public.accounts drop constraint if exists accounts_role_check;
alter table public.accounts add constraint accounts_role_check check (role in ('dev','support','verified'));
alter table public.casino_scores drop constraint if exists casino_scores_role_check;
alter table public.casino_scores add constraint casino_scores_role_check check (role in ('dev','support','verified'));

create table if not exists private.account_activity (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  started_at timestamptz not null,
  last_seen_at timestamptz not null,
  last_game_id text,
  check (last_seen_at >= started_at)
);
create index if not exists account_activity_recent_idx on private.account_activity(account_id, last_seen_at desc);
create index if not exists account_admin_audit_target_idx on public.account_admin_audit(target_username, created_at desc);
alter table private.account_activity enable row level security;
revoke all on private.account_activity from public, anon, authenticated;
revoke all on sequence private.account_activity_id_seq from public, anon, authenticated;

create or replace function private.track_account_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_game text;
begin
  if new.last_seen_at is null or new.last_seen_at is not distinct from old.last_seen_at then return new; end if;
  select p.game_id into v_game from public.presence_sessions p
    where p.user_id = new.id and p.last_seen_at > new.last_seen_at - interval '90 seconds'
    order by p.last_seen_at desc limit 1;
  select h.id into v_id from private.account_activity h
    where h.account_id = new.id and h.last_seen_at >= new.last_seen_at - interval '5 minutes'
    order by h.last_seen_at desc limit 1;
  if v_id is null then
    insert into private.account_activity(account_id, started_at, last_seen_at, last_game_id)
      values (new.id, new.last_seen_at, new.last_seen_at, v_game);
  else
    update private.account_activity set last_seen_at = greatest(last_seen_at, new.last_seen_at),
      last_game_id = coalesce(v_game, last_game_id) where id = v_id;
  end if;
  delete from private.account_activity where account_id = new.id and last_seen_at < now() - interval '30 days';
  return new;
end;
$$;
revoke execute on function private.track_account_activity() from public, anon, authenticated;
drop trigger if exists trg_accounts_activity on public.accounts;
create trigger trg_accounts_activity after update of last_seen_at on public.accounts
  for each row execute function private.track_account_activity();

-- Gemeinsame Rollenvergabe: beide Admin-Oberflächen nutzen dieselbe Prüfung.
create or replace function private.admin_set_account_role(p_actor text, p_target text, p_role text)
returns void language plpgsql set search_path = '' as $$
declare v_role text := nullif(lower(trim(coalesce(p_role,''))), ''); v_target text := lower(trim(p_target));
begin
  if not exists (select 1 from public.accounts a where a.username = p_actor and a.role = 'dev'
      and not coalesce(a.locked,false) and (a.locked_until is null or a.locked_until <= now())) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_role is not null and v_role not in ('dev','support','verified') then raise exception 'Ungültige Rolle'; end if;
  update public.accounts set role = v_role where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  insert into public.account_admin_audit(admin_username, target_username, action)
    values (p_actor, v_target, 'set_role:' || coalesce(v_role,'none'));
end;
$$;
revoke execute on function private.admin_set_account_role(text,text,text) from public, anon, authenticated;

create or replace function public.account_admin_set_role(p_admin_username text, p_admin_code text, p_target_username text, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  perform private.admin_set_account_role(v_me.username, p_target_username, p_role);
end;
$$;
revoke execute on function public.account_admin_set_role(text,text,text,text) from public;
grant execute on function public.account_admin_set_role(text,text,text,text) to anon, authenticated;

create or replace function public._social_sync_role_badges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role in ('dev','support','verified') then
    insert into public.user_badges(user_id,badge_type) values(new.id,'verified') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='verified';
  end if;
  if new.role = 'dev' then
    insert into public.user_badges(user_id,badge_type) values(new.id,'developer') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='developer';
  end if;
  return new;
end;
$$;
revoke execute on function public._social_sync_role_badges() from public, anon, authenticated;
insert into public.user_badges(user_id,badge_type)
  select id,'verified' from public.accounts where role in ('dev','support','verified') on conflict do nothing;

-- Nur von authentifizierten Admin-RPCs aufgerufen; keine Account-Codes/Hashes im Ergebnis.
create or replace function private.admin_account_summaries(p_username text default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',a.id, 'username',a.username, 'display_name',a.display_name, 'avatar',a.avatar,
    'role',a.role, 'locked',coalesce(a.locked,false) or coalesce(a.locked_until > now(),false), 'locked_until',a.locked_until,
    'created_at',a.created_at, 'last_seen_at',a.last_seen_at,
    'is_online',a.last_seen_at > now() - interval '90 seconds',
    'presence_status',case when a.last_seen_at <= now() - interval '90 seconds' then 'OFFLINE' else coalesce(p.status,'ONLINE') end,
    'game_id',p.game_id, 'lobby_id',p.lobby_id,
    'balance_cents',a.balance_cents,
    'highscore_count',(select count(*) from jsonb_object_keys(coalesce(a.highscores,'{}'::jsonb))),
    'can_draw_avatar',coalesce(a.role in ('dev','support','verified'),false),
    'can_access_alpha',coalesce(a.role in ('dev','support'),false)
  ) order by a.last_seen_at desc, a.username), '[]'::jsonb)
  from public.accounts a
  left join lateral (select s.status,s.game_id,s.lobby_id from public.presence_sessions s
    where s.user_id=a.id and s.last_seen_at > now() - interval '90 seconds'
    order by s.last_seen_at desc limit 1) p on true
  where p_username is null or a.username = lower(trim(p_username));
$$;
revoke execute on function private.admin_account_summaries(text) from public, anon, authenticated;

create or replace function private.admin_account_detail(p_username text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v_account public.accounts%rowtype; v_result jsonb;
begin
  select * into v_account from public.accounts where username = lower(trim(p_username));
  if not found then raise exception 'Account nicht gefunden'; end if;
  v_result := private.admin_account_summaries(p_username)->0;
  return v_result || jsonb_build_object(
    'highscores',v_account.highscores, 'last_name_change_at',v_account.last_name_change_at,
    'last_code_change_at',v_account.last_code_change_at,
    'casino_listed',exists(select 1 from public.casino_scores cs where cs.account_verified
      and (cs.account_id=v_account.id or (cs.account_id is null and cs.account_username=v_account.username))),
    'activity',coalesce((select jsonb_agg(to_jsonb(h) order by h.last_seen_at desc) from (
      select started_at,last_seen_at,last_game_id from private.account_activity
      where account_id=v_account.id and last_seen_at >= now() - interval '30 days'
      order by last_seen_at desc limit 20) h),'[]'::jsonb),
    'audit',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc) from (
      select admin_username,action,created_at from public.account_admin_audit
      where target_username=v_account.username order by created_at desc limit 20) h),'[]'::jsonb)
  );
end;
$$;
revoke execute on function private.admin_account_detail(text) from public, anon, authenticated;

create or replace function public.account_admin_overview(p_admin_username text,p_admin_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username,p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return jsonb_build_object('generated_at',now(),'accounts',private.admin_account_summaries());
end;
$$;
revoke execute on function public.account_admin_overview(text,text) from public;
grant execute on function public.account_admin_overview(text,text) to anon,authenticated;

create or replace function public.account_admin_inspect(p_admin_username text,p_admin_code text,p_target_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username,p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return private.admin_account_detail(p_target_username);
end;
$$;
revoke execute on function public.account_admin_inspect(text,text,text) from public;
grant execute on function public.account_admin_inspect(text,text,text) to anon,authenticated;

create or replace function public.admin_console_accounts(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return jsonb_build_object('generated_at',now(),'accounts',private.admin_account_summaries());
end;
$$;
revoke execute on function public.admin_console_accounts(text) from public;
grant execute on function public.admin_console_accounts(text) to anon,authenticated;

create or replace function public.admin_console_account_detail(p_token text,p_target_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return private.admin_account_detail(p_target_username);
end;
$$;
revoke execute on function public.admin_console_account_detail(text,text) from public;
grant execute on function public.admin_console_account_detail(text,text) to anon,authenticated;

create or replace function public.admin_console_set_account_role(p_token text,p_target_username text,p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);
  perform private.admin_set_account_role(v_actor,p_target_username,p_role);
end;
$$;
revoke execute on function public.admin_console_set_account_role(text,text,text) from public;
grant execute on function public.admin_console_set_account_role(text,text,text) to anon,authenticated;

notify pgrst,'reload schema';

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
  if coalesce(v_me.role,'') not in ('verified','support','dev') then
    raise exception 'Eigene Profilbilder benötigen mindestens die Rolle Verifiziert';
  end if;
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
