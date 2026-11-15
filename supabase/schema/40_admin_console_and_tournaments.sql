-- Dedicated admin console and timed Turbo Rush tournaments.
-- Secrets and session tokens are never stored in plaintext.

create schema if not exists private;

create table if not exists public.admin_console_config (
  id smallint primary key default 1 check (id = 1),
  key_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_by text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_console_sessions (
  token_hash bytea primary key,
  admin_username text not null references public.accounts(username) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists admin_console_sessions_expiry_idx
  on public.admin_console_sessions (expires_at);

create table if not exists public.turborush_tournaments (
  id uuid primary key default extensions.gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 60),
  prize_label text not null check (char_length(prize_label) between 1 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  seed bigint not null check (seed between 0 and 4294967295),
  difficulty integer not null default 2 check (difficulty between 0 and 3),
  track_length integer not null default 1 check (track_length between 0 and 3),
  track_type text not null default 'classic' check (track_type in ('classic','technical','speed')),
  obstacle_count integer not null default 10 check (obstacle_count between 0 and 30),
  laps integer not null default 3 check (laps between 1 and 9),
  status text not null default 'scheduled' check (status in ('scheduled','active','resolved','cancelled')),
  created_by text not null,
  winner_account_id uuid references public.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (ends_at > starts_at),
  check (ends_at <= starts_at + interval '31 days')
);
create index if not exists turborush_tournaments_window_idx
  on public.turborush_tournaments (starts_at, ends_at, status);

create table if not exists public.turborush_tournament_scores (
  tournament_id uuid not null references public.turborush_tournaments(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  time_ms integer not null check (time_ms between 1000 and 3600000),
  ghost_data jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tournament_id, account_id)
);
create index if not exists turborush_tournament_scores_rank_idx
  on public.turborush_tournament_scores (tournament_id, time_ms, updated_at);

create table if not exists public.turborush_race_history (
  id bigint generated always as identity primary key,
  lobby_code text not null,
  race_id text not null,
  seed bigint,
  difficulty integer,
  track_length integer,
  track_type text,
  obstacle_count integer,
  track_version integer,
  track_signature text,
  players jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (lobby_code, race_id)
);
create index if not exists turborush_race_history_started_idx
  on public.turborush_race_history (started_at desc);

alter table public.admin_console_config enable row level security;
alter table public.admin_console_sessions enable row level security;
alter table public.turborush_tournaments enable row level security;
alter table public.turborush_tournament_scores enable row level security;
alter table public.turborush_race_history enable row level security;

revoke all on table public.admin_console_config from anon, authenticated;
revoke all on table public.admin_console_sessions from anon, authenticated;
revoke all on table public.turborush_tournaments from anon, authenticated;
revoke all on table public.turborush_tournament_scores from anon, authenticated;
revoke all on table public.turborush_race_history from anon, authenticated;

create or replace function private.admin_console_actor(p_token text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_admin text;
begin
  if coalesce(pg_catalog.length(p_token), 0) < 32 then
    raise exception 'Admin-Sitzung fehlt';
  end if;
  delete from public.admin_console_sessions where expires_at <= pg_catalog.now();
  select s.admin_username into v_admin
  from public.admin_console_sessions s
  join public.accounts a on a.username = s.admin_username
  where s.token_hash = extensions.digest(p_token, 'sha256')
    and s.expires_at > pg_catalog.now()
    and a.role = 'dev'
    and not coalesce(a.locked, false)
  for update of s;
  if v_admin is null then raise exception 'Admin-Sitzung ist abgelaufen'; end if;
  update public.admin_console_sessions
  set last_used_at = pg_catalog.now(), expires_at = pg_catalog.now() + interval '30 minutes'
  where token_hash = extensions.digest(p_token, 'sha256');
  return v_admin;
end;
$$;
revoke execute on function private.admin_console_actor(text) from public, anon, authenticated;

create or replace function public.admin_console_setup_key(
  p_admin_username text, p_admin_code text, p_new_key text
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin public.accounts%rowtype;
begin
  if pg_catalog.length(coalesce(p_new_key, '')) < 12 or pg_catalog.length(p_new_key) > 128 then
    raise exception 'Admin-Schlüssel muss 12 bis 128 Zeichen lang sein';
  end if;
  if exists (select 1 from public.admin_console_config where id = 1) then
    raise exception 'Admin-Schlüssel ist bereits eingerichtet';
  end if;
  select * into v_admin from public.accounts
    where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found or v_admin.role is distinct from 'dev'
     or v_admin.code_hash is null
     or v_admin.code_hash <> extensions.crypt(pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, ''))), v_admin.code_hash) then
    raise exception 'Keine Berechtigung';
  end if;
  insert into public.admin_console_config(id, key_hash, updated_by)
  values (1, extensions.crypt(p_new_key, extensions.gen_salt('bf', 12)), v_admin.username);
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_admin.username, v_admin.username, 'admin_console:setup_key');
end;
$$;
revoke execute on function public.admin_console_setup_key(text,text,text) from public;
grant execute on function public.admin_console_setup_key(text,text,text) to anon, authenticated;

create or replace function public.admin_console_login(
  p_admin_username text, p_admin_code text, p_key text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.accounts%rowtype;
  v_cfg public.admin_console_config%rowtype;
  v_token text;
begin
  select * into v_cfg from public.admin_console_config where id = 1 for update;
  if not found then return pg_catalog.jsonb_build_object('ok', false, 'setup_required', true, 'message', 'Admin-Schlüssel zuerst einrichten'); end if;
  if v_cfg.locked_until is not null and v_cfg.locked_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Zu viele Versuche. Bitte später erneut versuchen.');
  end if;
  select * into v_admin from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found or v_admin.role is distinct from 'dev' or coalesce(v_admin.locked, false)
     or v_admin.code_hash is null
     or v_admin.code_hash <> extensions.crypt(pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, ''))), v_admin.code_hash)
     or v_cfg.key_hash <> extensions.crypt(coalesce(p_key, ''), v_cfg.key_hash) then
    update public.admin_console_config
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then pg_catalog.now() + interval '10 minutes' else null end
    where id = 1;
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Anmeldung fehlgeschlagen');
  end if;
  update public.admin_console_config set failed_attempts = 0, locked_until = null where id = 1;
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_console_sessions(token_hash, admin_username, expires_at)
  values (extensions.digest(v_token, 'sha256'), v_admin.username, pg_catalog.now() + interval '30 minutes');
  return pg_catalog.jsonb_build_object('ok', true, 'token', v_token, 'expires_in', 1800);
end;
$$;
revoke execute on function public.admin_console_login(text,text,text) from public;
grant execute on function public.admin_console_login(text,text,text) to anon, authenticated;

create or replace function public.admin_console_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.admin_console_sessions
  where token_hash = extensions.digest(coalesce(p_token, ''), 'sha256');
$$;
revoke execute on function public.admin_console_logout(text) from public;
grant execute on function public.admin_console_logout(text) to anon, authenticated;

create or replace function public.admin_console_dashboard(p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select pg_catalog.jsonb_build_object(
    'actor', v_actor,
    'generated_at', pg_catalog.now(),
    'stats', pg_catalog.jsonb_build_object(
      'accounts', (select count(*) from public.accounts),
      'online_accounts', (select count(*) from public.accounts where last_seen_at > pg_catalog.now() - interval '5 minutes'),
      'locked_accounts', (select count(*) from public.accounts where coalesce(locked, false)),
      'turbo_lobbies', (select count(*) from public.race_lobbies where updated_at > pg_catalog.now() - interval '2 hours'),
      'color_lobbies', (select count(*) from public.uno_rooms where updated_at > pg_catalog.now() - interval '2 hours'),
      'party_lobbies', (select count(*) from public.lobbies where updated_at > pg_catalog.now() - interval '2 hours')
    ),
    'accounts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'username', a.username, 'display_name', a.display_name, 'role', a.role,
      'locked', coalesce(a.locked, false), 'created_at', a.created_at,
      'last_seen_at', a.last_seen_at, 'balance_cents', a.balance_cents
    ) order by a.last_seen_at desc) from public.accounts a), '[]'::jsonb),
    'race_lobbies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'code', r.code, 'state', r.state, 'created_at', r.created_at, 'updated_at', r.updated_at
    ) order by r.updated_at desc) from public.race_lobbies r where r.updated_at > pg_catalog.now() - interval '2 hours'), '[]'::jsonb),
    'uno_lobbies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'code', u.code, 'state', u.state, 'created_at', u.created_at, 'updated_at', u.updated_at
    ) order by u.updated_at desc) from public.uno_rooms u where u.updated_at > pg_catalog.now() - interval '2 hours'), '[]'::jsonb),
    'party_lobbies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'code', l.code, 'state', l.state, 'created_at', l.created_at, 'updated_at', l.updated_at
    ) order by l.updated_at desc) from public.lobbies l where l.updated_at > pg_catalog.now() - interval '2 hours'), '[]'::jsonb),
    'race_history', coalesce((select pg_catalog.jsonb_agg(to_jsonb(h) order by h.started_at desc)
      from (select * from public.turborush_race_history order by started_at desc limit 100) h), '[]'::jsonb),
    'tournaments', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', t.id, 'title', t.title, 'prize_label', t.prize_label, 'starts_at', t.starts_at,
      'ends_at', t.ends_at, 'seed', t.seed, 'difficulty', t.difficulty,
      'track_length', t.track_length, 'track_type', t.track_type,
      'obstacle_count', t.obstacle_count, 'laps', t.laps, 'status', t.status,
      'created_by', t.created_by, 'winner_account_id', t.winner_account_id,
      'entries', (select count(*) from public.turborush_tournament_scores s where s.tournament_id = t.id)
    ) order by t.created_at desc) from public.turborush_tournaments t), '[]'::jsonb),
    'audit', coalesce((select pg_catalog.jsonb_agg(to_jsonb(x) order by x.created_at desc)
      from (select id, admin_username, target_username, action, created_at
            from public.account_admin_audit order by created_at desc limit 100) x), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function public.admin_console_dashboard(text) from public;
grant execute on function public.admin_console_dashboard(text) to anon, authenticated;

create or replace function public.admin_console_set_account_lock(
  p_token text, p_target_username text, p_locked boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_target text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_target_username, ''))); v_role text;
begin
  v_actor := private.admin_console_actor(p_token);
  select role into v_role from public.accounts where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if coalesce(p_locked, false) and v_role = 'dev' then raise exception 'Dev-Accounts können nicht gesperrt werden'; end if;
  update public.accounts set locked = coalesce(p_locked, false) where username = v_target;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_target, case when coalesce(p_locked, false) then 'console:ban' else 'console:unban' end);
end;
$$;
revoke execute on function public.admin_console_set_account_lock(text,text,boolean) from public;
grant execute on function public.admin_console_set_account_lock(text,text,boolean) to anon, authenticated;

create or replace function public.admin_console_close_lobby(
  p_token text, p_kind text, p_code text
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_kind text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_kind, ''))); v_code text := pg_catalog.btrim(coalesce(p_code, ''));
begin
  v_actor := private.admin_console_actor(p_token);
  if v_kind = 'turborush' then delete from public.race_lobbies where code = v_code;
  elsif v_kind = 'colorclash' then delete from public.uno_rooms where code = v_code;
  elsif v_kind = 'party' then delete from public.lobbies where code = v_code;
  else raise exception 'Unbekannter Lobby-Typ'; end if;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_code, 'console:close_lobby:' || v_kind);
end;
$$;
revoke execute on function public.admin_console_close_lobby(text,text,text) from public;
grant execute on function public.admin_console_close_lobby(text,text,text) to anon, authenticated;

create or replace function public.admin_console_create_tournament(
  p_token text, p_title text, p_prize_label text, p_starts_at timestamptz,
  p_ends_at timestamptz, p_difficulty integer default 2, p_track_length integer default 1,
  p_track_type text default 'classic', p_obstacle_count integer default 10, p_laps integer default 3
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_id uuid; v_seed bigint;
begin
  v_actor := private.admin_console_actor(p_token);
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at or p_ends_at > p_starts_at + interval '31 days' then
    raise exception 'Ungültiges Turnier-Zeitfenster';
  end if;
  if p_ends_at <= pg_catalog.now() then raise exception 'Turnierende liegt in der Vergangenheit'; end if;
  v_seed := pg_catalog.floor(pg_catalog.random() * 4294967296)::bigint;
  insert into public.turborush_tournaments(
    title, prize_label, starts_at, ends_at, seed, difficulty, track_length,
    track_type, obstacle_count, laps, status, created_by
  ) values (
    pg_catalog.btrim(p_title), pg_catalog.btrim(p_prize_label), p_starts_at, p_ends_at,
    v_seed, p_difficulty, p_track_length, pg_catalog.lower(pg_catalog.btrim(p_track_type)),
    p_obstacle_count, p_laps,
    case when p_starts_at <= pg_catalog.now() then 'active' else 'scheduled' end, v_actor
  ) returning id into v_id;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_id::text, 'console:create_tournament');
  return v_id;
end;
$$;
revoke execute on function public.admin_console_create_tournament(text,text,text,timestamptz,timestamptz,integer,integer,text,integer,integer) from public;
grant execute on function public.admin_console_create_tournament(text,text,text,timestamptz,timestamptz,integer,integer,text,integer,integer) to anon, authenticated;

create or replace function public.admin_console_resolve_tournament(p_token text, p_tournament_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_t public.turborush_tournaments%rowtype; v_winner uuid; v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select * into v_t from public.turborush_tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Turnier nicht gefunden'; end if;
  if v_t.ends_at > pg_catalog.now() then raise exception 'Turnier läuft noch'; end if;
  -- Bestenlisten-Gebannte und Gesperrte können kein Turnier gewinnen
  select s.account_id into v_winner from public.turborush_tournament_scores s
  join public.accounts a on a.id = s.account_id
  where s.tournament_id = p_tournament_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
  order by s.time_ms, s.updated_at, s.account_id limit 1;
  update public.turborush_tournaments set status = 'resolved', winner_account_id = v_winner, resolved_at = pg_catalog.now()
  where id = p_tournament_id;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, p_tournament_id::text, 'console:resolve_tournament');
  select pg_catalog.jsonb_build_object('winner_account_id', v_winner, 'username', a.username,
    'display_name', a.display_name, 'prize_label', v_t.prize_label) into v_result
  from public.accounts a where a.id = v_winner;
  return coalesce(v_result, pg_catalog.jsonb_build_object('winner_account_id', null, 'prize_label', v_t.prize_label));
end;
$$;
revoke execute on function public.admin_console_resolve_tournament(text,uuid) from public;
grant execute on function public.admin_console_resolve_tournament(text,uuid) to anon, authenticated;

create or replace function public.turborush_active_tournaments()
returns table(id uuid, title text, prize_label text, starts_at timestamptz, ends_at timestamptz,
  seed bigint, difficulty integer, track_length integer, track_type text,
  obstacle_count integer, laps integer, status text, entries bigint)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, t.prize_label, t.starts_at, t.ends_at, t.seed, t.difficulty,
    t.track_length, t.track_type, t.obstacle_count, t.laps,
    case when t.starts_at <= pg_catalog.now() then 'active' else 'scheduled' end,
    (select count(*) from public.turborush_tournament_scores s where s.tournament_id = t.id)
  from public.turborush_tournaments t
  where t.status in ('scheduled','active')
    and t.ends_at > pg_catalog.now()
  order by (t.starts_at <= pg_catalog.now()) desc, t.starts_at;
$$;
revoke execute on function public.turborush_active_tournaments() from public;
grant execute on function public.turborush_active_tournaments() to anon, authenticated;

create or replace function public.turborush_tournament_leaderboard(p_tournament_id uuid, p_limit integer default 20)
returns table(rank bigint, user_id uuid, username text, display_name text, avatar text, time_ms integer, ghost_data jsonb)
language sql stable security definer set search_path = '' as $$
  select row_number() over(order by s.time_ms, s.updated_at, s.account_id), a.id, a.username,
    a.display_name, nullif(a.avatar, ''), s.time_ms, s.ghost_data
  from public.turborush_tournament_scores s join public.accounts a on a.id = s.account_id
  where s.tournament_id = p_tournament_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
  order by s.time_ms, s.updated_at, s.account_id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;
revoke execute on function public.turborush_tournament_leaderboard(uuid,integer) from public;
grant execute on function public.turborush_tournament_leaderboard(uuid,integer) to anon, authenticated;

create or replace function public.turborush_tournament_submit(
  p_username text, p_code text, p_tournament_id uuid, p_time_ms integer, p_ghost jsonb default null
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = '' as $$
declare v_account public.accounts%rowtype; v_t public.turborush_tournaments%rowtype; v_saved boolean := false;
begin
  select * into v_t from public.turborush_tournaments where id = p_tournament_id;
  if not found or v_t.status in ('resolved','cancelled') or pg_catalog.now() < v_t.starts_at or pg_catalog.now() >= v_t.ends_at then
    raise exception 'Turnier ist nicht aktiv';
  end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then raise exception 'Ungültige Zeit'; end if;
  if p_ghost is not null and (pg_catalog.jsonb_typeof(p_ghost) is distinct from 'object' or pg_catalog.octet_length(p_ghost::text) > 300000) then
    raise exception 'Ungültige Ghost-Daten';
  end if;
  select * into v_account from public.accounts where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));
  if not found or coalesce(v_account.locked, false) or v_account.code_hash is null
     or v_account.code_hash <> extensions.crypt(pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, ''))), v_account.code_hash) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  insert into public.turborush_tournament_scores(tournament_id, account_id, time_ms, ghost_data)
  values (p_tournament_id, v_account.id, p_time_ms, p_ghost)
  on conflict (tournament_id, account_id) do update set
    time_ms = excluded.time_ms, ghost_data = excluded.ghost_data, updated_at = pg_catalog.now()
  where excluded.time_ms < public.turborush_tournament_scores.time_ms
     or (excluded.time_ms = public.turborush_tournament_scores.time_ms
       and public.turborush_tournament_scores.ghost_data is null and excluded.ghost_data is not null);
  v_saved := found;
  return query select v_saved, s.time_ms from public.turborush_tournament_scores s
    where s.tournament_id = p_tournament_id and s.account_id = v_account.id;
end;
$$;
revoke execute on function public.turborush_tournament_submit(text,text,uuid,integer,jsonb) from public;
grant execute on function public.turborush_tournament_submit(text,text,uuid,integer,jsonb) to anon, authenticated;

create or replace function public.capture_turborush_race_history()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_race_id text;
begin
  if coalesce((new.state->>'started')::boolean, false)
     and not coalesce((old.state->>'started')::boolean, false) then
    v_race_id := coalesce(new.state->>'raceId', extract(epoch from new.updated_at)::text);
    insert into public.turborush_race_history(
      lobby_code, race_id, seed, difficulty, track_length, track_type,
      obstacle_count, track_version, track_signature, players, started_at
    ) values (
      new.code, v_race_id, nullif(new.state->>'seed','')::bigint,
      nullif(new.state->>'difficulty','')::integer, nullif(new.state->>'trackLength','')::integer,
      new.state->>'trackType', nullif(new.state->>'obstacleCount','')::integer,
      nullif(new.state->>'trackVersion','')::integer, new.state->>'trackSignature',
      coalesce(new.state->'players', '[]'::jsonb),
      coalesce(to_timestamp(nullif(new.state->>'startedAt','')::double precision / 1000), new.updated_at)
    ) on conflict (lobby_code, race_id) do nothing;
  end if;
  return new;
exception when invalid_text_representation then
  return new;
end;
$$;
revoke execute on function public.capture_turborush_race_history() from public, anon, authenticated;
drop trigger if exists race_lobbies_capture_history on public.race_lobbies;
create trigger race_lobbies_capture_history after update of state on public.race_lobbies
for each row execute function public.capture_turborush_race_history();
