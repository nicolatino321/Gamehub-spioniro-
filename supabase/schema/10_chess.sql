-- =============================================================================
--  SCHACH – Online-Multiplayer
-- =============================================================================
--  Self-contained & idempotent: kann allein ODER als Teil von SETUP_COMPLETE.sql
--  (via scripts/build_setup.mjs) ausgeführt werden. Mehrfach ausführbar.
--
--  Modell (siehe PROJEKT_DOKUMENTATION.md): ein Raum = eine Zeile mit
--  jsonb-`state` + optimistic-locking via `version`. Zwei Spieler, Host = Weiß,
--  Gast = Schwarz. Warteraum (phase 'waiting'→'ready'→'playing').
--  Aufrufer: games/chess/net.js
-- =============================================================================

-- ── Tabelle ──────────────────────────────────────────────────────────────────
create table if not exists chess_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text unique,
  is_public  boolean not null default true,
  state      jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chess_rooms_created_idx on chess_rooms(created_at);

-- ── RLS + Policy (SEC-003) ───────────────────────────────────────────────────
--    Der Client liest nur (Polling + Realtime) und schreibt ausschließlich über
--    die RPCs unten (SECURITY DEFINER, prüfen Mitgliedschaft und Version).
alter table chess_rooms enable row level security;
drop policy if exists "chess_rooms all" on chess_rooms;
do $$ begin
  create policy "chess_rooms read" on chess_rooms
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
revoke insert, update, delete, truncate on chess_rooms from anon, authenticated;

-- ── updated_at-Trigger (set_updated_at kommt aus 00_core.sql; hier zur
--    Sicherheit nochmal, falls diese Datei einzeln ausgeführt wird) ──────────
create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;
do $$ begin
  create trigger trg_chess_updated_at before update on chess_rooms
    for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;

-- Realtime-Publikation
do $$ begin
  alter publication supabase_realtime add table chess_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ── Code-Generator (4 Zeichen, gut lesbar – keine 0/O/1/I) ──────────────────
create or replace function chess_gen_code() returns text as $$
declare
  chars  text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  tries  int := 0;
begin
  loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    exit when not exists (select 1 from chess_rooms r where r.code = v_code);
    tries := tries + 1;
    if tries > 50 then v_code := v_code || floor(random()*9)::text; exit; end if;
  end loop;
  return v_code;
end;
$$ language plpgsql security definer set search_path = public;

-- ── Raum erstellen (Host = Weiß, phase 'waiting') ───────────────────────────
create or replace function chess_create_room(
  p_player_id text, p_player_name text, p_state jsonb, p_is_public boolean default true
) returns table(room_id uuid, room_code text) as $$
declare
  v_code text := chess_gen_code();
  v_id   uuid;
  v_state jsonb;
  v_now  bigint := extract(epoch from now())::bigint;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 262144 then
    raise exception 'Ungültiger Spielstand';
  end if;
  v_state := p_state
    || jsonb_build_object(
         'phase', 'waiting',
         'players', jsonb_build_array(
            jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                               'color', 'w', 'seat', 0, 'lastSeen', v_now)
         )
       );
  insert into chess_rooms(code, is_public, state, version)
  values (v_code, coalesce(p_is_public, true), v_state, 1)
  returning id into v_id;
  return query select v_id, v_code;
end;
$$ language plpgsql security definer set search_path = public;

-- ── Raum beitreten (Gast = Schwarz; Re-Join = reconnect; phase 'ready') ─────
create or replace function chess_join_room(
  p_code text, p_player_id text, p_player_name text
) returns table(room_id uuid) as $$
declare
  v_room   chess_rooms;
  v_state  jsonb;
  v_players jsonb;
  v_count  int;
  v_now    bigint := extract(epoch from now())::bigint;
  v_exists boolean;
begin
  select * into v_room from chess_rooms r where r.code = upper(p_code) limit 1;
  if v_room.id is null then raise exception 'Lobby nicht gefunden'; end if;
  v_state := v_room.state;
  v_players := coalesce(v_state->'players', '[]'::jsonb);
  v_count := jsonb_array_length(v_players);
  select exists(select 1 from jsonb_array_elements(v_players) e where e->>'id' = p_player_id) into v_exists;
  if v_exists then
    v_players := (select jsonb_agg(case when e->>'id' = p_player_id
             then e || jsonb_build_object('lastSeen', v_now) else e end)
      from jsonb_array_elements(v_players) e);
    v_state := jsonb_set(v_state, '{players}', v_players);
    update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
    return query select v_room.id; return;
  end if;
  if v_count >= 2 then raise exception 'Lobby ist voll'; end if;
  v_players := v_players || jsonb_build_array(
     jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                        'color', 'b', 'seat', 1, 'lastSeen', v_now));
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"ready"');
  update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
  return query select v_room.id;
end;
$$ language plpgsql security definer set search_path = public;

-- ── State setzen (optimistic locking) ───────────────────────────────────────
create or replace function chess_set_state(
  p_room_id uuid, p_player_id text, p_expected_version int, p_new_state jsonb
) returns int as $$
declare
  v_room chess_rooms; v_new int; v_is_member boolean;
begin
  if p_new_state is null or jsonb_typeof(p_new_state) <> 'object' or octet_length(p_new_state::text) > 262144 then
    raise exception 'Ungültiger Spielstand';
  end if;
  select * into v_room from chess_rooms where id = p_room_id for update;
  if v_room.id is null then raise exception 'Raum existiert nicht'; end if;
  select exists(select 1 from jsonb_array_elements(coalesce(v_room.state->'players','[]'::jsonb)) e
    where e->>'id' = p_player_id) into v_is_member;
  if not v_is_member then raise exception 'Kein Mitglied dieses Raums'; end if;
  if v_room.version <> p_expected_version then
    raise exception 'version mismatch (have %, expected %)', v_room.version, p_expected_version;
  end if;
  v_new := v_room.version + 1;
  update chess_rooms set state = p_new_state, version = v_new where id = p_room_id;
  return v_new;
end;
$$ language plpgsql security definer set search_path = public;

-- ── Heartbeat (lastSeen, ohne version zu erhöhen) ───────────────────────────
create or replace function chess_heartbeat(p_room_id uuid, p_player_id text) returns void as $$
declare
  v_room chess_rooms; v_players jsonb; v_now bigint := extract(epoch from now())::bigint;
begin
  select * into v_room from chess_rooms where id = p_room_id;
  if v_room.id is null then return; end if;
  v_players := (select jsonb_agg(case when e->>'id' = p_player_id
           then e || jsonb_build_object('lastSeen', v_now) else e end)
    from jsonb_array_elements(coalesce(v_room.state->'players','[]'::jsonb)) e);
  if v_players is null then return; end if;
  update chess_rooms set state = jsonb_set(v_room.state, '{players}', v_players) where id = p_room_id;
end;
$$ language plpgsql security definer set search_path = public;

-- ── Raum verlassen (markiert 'left'; letzter löscht den Raum) ───────────────
create or replace function chess_leave_room(p_room_id uuid, p_player_id text) returns void as $$
declare
  v_room chess_rooms; v_players jsonb; v_state jsonb;
begin
  select * into v_room from chess_rooms where id = p_room_id;
  if v_room.id is null then return; end if;
  v_state := v_room.state;
  v_players := (select jsonb_agg(case when e->>'id' = p_player_id
           then e || jsonb_build_object('left', true) else e end)
    from jsonb_array_elements(coalesce(v_state->'players','[]'::jsonb)) e);
  if v_players is null then delete from chess_rooms where id = p_room_id; return; end if;
  if not exists (select 1 from jsonb_array_elements(v_players) e
                 where (e->>'left') is distinct from 'true') then
    delete from chess_rooms where id = p_room_id; return;
  end if;
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"left"');
  update chess_rooms set state = v_state, version = version + 1 where id = p_room_id;
end;
$$ language plpgsql security definer set search_path = public;

-- ── Offene Lobbys (nur wartend, 1 Spieler, Host kürzlich aktiv) ─────────────
create or replace function chess_list_public()
returns table(code text, name text, seats_used int, created_at timestamptz) as $$
  select r.code,
         coalesce((r.state->'players'->0->>'name'), '—') as name,
         jsonb_array_length(coalesce(r.state->'players','[]'::jsonb)) as seats_used,
         r.created_at
  from chess_rooms r
  where r.is_public = true
    and r.state->>'phase' = 'waiting'
    and jsonb_array_length(coalesce(r.state->'players','[]'::jsonb)) = 1
    and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0)
        > extract(epoch from now())::bigint - 30
  order by r.created_at desc limit 30;
$$ language sql stable security definer set search_path = public;

-- ── Aufräumen (alte / verlassene Räume) ─────────────────────────────────────
create or replace function chess_cleanup_abandoned() returns void as $$
declare v_now bigint := extract(epoch from now())::bigint;
begin
  delete from chess_rooms where created_at < now() - interval '6 hours';
  delete from chess_rooms r where r.state->>'phase' = 'waiting'
     and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0) < v_now - 60;
  delete from chess_rooms r where r.state->>'phase' = 'left';
  delete from chess_rooms r where r.created_at < now() - interval '2 minutes'
     and not exists (select 1 from jsonb_array_elements(coalesce(r.state->'players','[]'::jsonb)) e
       where coalesce((e->>'lastSeen')::bigint, 0) > v_now - 120);
end;
$$ language plpgsql security definer set search_path = public;

-- ── Rechte ───────────────────────────────────────────────────────────────────
grant execute on function chess_create_room(text, text, jsonb, boolean) to anon, authenticated;
grant execute on function chess_join_room(text, text, text)             to anon, authenticated;
grant execute on function chess_set_state(uuid, text, int, jsonb)       to anon, authenticated;
grant execute on function chess_heartbeat(uuid, text)                   to anon, authenticated;
grant execute on function chess_leave_room(uuid, text)                  to anon, authenticated;
grant execute on function chess_list_public()                          to anon, authenticated;
grant execute on function chess_cleanup_abandoned()                    to anon, authenticated;
grant execute on function chess_gen_code()                             to anon, authenticated;
