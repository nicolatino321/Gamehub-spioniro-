-- =============================================================================
--  SCHIFFE VERSENKEN (Battleships) v2 – sicheres Online-Modell
-- =============================================================================
--  Self-contained & idempotent: allein ODER als Teil von SETUP_COMPLETE.sql
--  (via scripts/build_setup.mjs) ausführbar. Mehrfach ausführbar.
--
--  Sicheres Modell (siehe PROJEKT_DOKUMENTATION.md und games/battleships/net.js):
--  Schiffe liegen in der NICHT lesbaren Spalte `secret`; state enthält nur die
--  öffentliche Sicht. Trefferauswertung serverseitig in battleships_fire.
--  Aufrufer: games/battleships/net.js
-- =============================================================================

-- ── Tabelle (state = öffentlich, secret = Schiffe, NICHT lesbar) ────────────
create table if not exists battleships_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text unique,
  is_public  boolean not null default true,
  state      jsonb not null default '{}'::jsonb,
  secret     jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table battleships_rooms add column if not exists secret jsonb not null default '{}'::jsonb;

-- ── RLS: lesen öffentlich, ABER `secret` für anon NICHT lesbar ──────────────
alter table battleships_rooms enable row level security;
do $$ begin
  create policy "anon select battleships" on battleships_rooms
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
revoke select on battleships_rooms from anon, authenticated;
grant select (id, code, is_public, state, version, created_at, updated_at)
  on battleships_rooms to anon, authenticated;

-- ── updated_at-Trigger (set_updated_at kommt aus 00_core.sql) ───────────────
create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;
do $$ begin
  create trigger trg_battleships_updated_at before update on battleships_rooms
    for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;

-- Realtime-Publikation
do $$ begin
  alter publication supabase_realtime add table battleships_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;

create or replace function _battleships_gen_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_alpha_len constant int := length(v_alphabet);
  v_code text := '';
begin
  for i in 1..4 loop
    v_code := v_code || substr(v_alphabet, 1 + floor(random() * v_alpha_len)::int, 1);
  end loop;
  return v_code;
end$$;

-- Raum anlegen: phase 'lobby', Ersteller = 1. Spieler (ohne Schiffe).
create or replace function battleships_create_room(
  p_is_public boolean, p_player_id text, p_player_name text)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path = public as $$
declare v_code text; v_id uuid; v_attempts int := 0; v_now bigint := extract(epoch from now())::bigint;
begin
  if char_length(coalesce(p_player_name,'')) < 2 then raise exception 'name too short'; end if;
  loop
    v_attempts := v_attempts + 1;
    if v_attempts > 30 then raise exception 'could not generate unique code'; end if;
    v_code := _battleships_gen_code();
    exit when not exists (select 1 from battleships_rooms where code = v_code);
  end loop;
  insert into battleships_rooms (code, is_public, state, secret, version)
  values (v_code, p_is_public,
    jsonb_build_object('phase','lobby',
      'players', jsonb_build_array(jsonb_build_object(
        'id',p_player_id,'name',left(p_player_name,14),'ready',false,
        'shots','[]'::jsonb,'sunk',0,'lastSeen',v_now)),
      'turnIdx',0,'winner',null,'lastShot',null),
    '{}'::jsonb, 1)
  returning id into v_id;
  return query select v_id, v_code;
end$$;

-- Beitreten (max. 2; Re-Join aktualisiert nur lastSeen = Heartbeat).
create or replace function battleships_join_room(
  p_code text, p_player_id text, p_player_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_players jsonb; v_new jsonb; v_now bigint := extract(epoch from now())::bigint;
begin
  select * into v_room from battleships_rooms where code = upper(p_code) for update;
  if not found then raise exception 'room not found'; end if;
  v_players := v_room.state->'players';
  if exists (select 1 from jsonb_array_elements(v_players) p where p->>'id'=p_player_id) then
    v_new := jsonb_set(v_room.state,'{players}',
      (select jsonb_agg(case when p->>'id'=p_player_id
        then jsonb_set(p,'{lastSeen}',to_jsonb(v_now)) else p end)
       from jsonb_array_elements(v_players) p));
    update battleships_rooms set state=v_new, version=version+1, updated_at=now() where id=v_room.id;
    return v_room.id;
  end if;
  if jsonb_array_length(v_players) >= 2 then raise exception 'room full'; end if;
  v_new := jsonb_set(v_room.state,'{players}',
    v_players || jsonb_build_array(jsonb_build_object(
      'id',p_player_id,'name',left(p_player_name,14),'ready',false,
      'shots','[]'::jsonb,'sunk',0,'lastSeen',v_now)));
  update battleships_rooms set state=v_new, version=version+1, updated_at=now() where id=v_room.id;
  return v_room.id;
end$$;

-- Namen in der Lobby ändern (eigener Eintrag).
create or replace function battleships_rename(p_room_id uuid, p_player_id text, p_name text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_new jsonb;
begin
  select * into v_room from battleships_rooms where id=p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  v_new := jsonb_set(v_room.state,'{players}',
    (select jsonb_agg(case when p->>'id'=p_player_id
       then jsonb_set(p,'{name}',to_jsonb(left(coalesce(p_name,'Spieler'),14))) else p end)
     from jsonb_array_elements(v_room.state->'players') p));
  update battleships_rooms set state=v_new, version=version+1, updated_at=now() where id=p_room_id;
  return v_room.version+1;
end$$;

-- Eigene Flotte (geheim) ablegen + ready. Beide ready -> phase 'playing'.
create or replace function battleships_place(p_room_id uuid, p_player_id text, p_ships jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_new jsonb; v_secret jsonb; v_cells int := 0; s jsonb;
begin
  select * into v_room from battleships_rooms where id=p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  if not exists (select 1 from jsonb_array_elements(v_room.state->'players') p where p->>'id'=p_player_id) then
    raise exception 'not in room'; end if;
  if jsonb_array_length(p_ships) <> 5 then raise exception 'fleet must have 5 ships'; end if;
  for s in select * from jsonb_array_elements(p_ships) loop
    v_cells := v_cells + jsonb_array_length(s->'cells');
  end loop;
  if v_cells <> 17 then raise exception 'fleet cells must total 17'; end if;
  v_secret := jsonb_set(v_room.secret, array[p_player_id], p_ships);
  v_new := jsonb_set(v_room.state,'{players}',
    (select jsonb_agg(case when p->>'id'=p_player_id
       then jsonb_set(p,'{ready}','true'::jsonb) else p end)
     from jsonb_array_elements(v_room.state->'players') p));
  if (select bool_and((p->>'ready')::boolean) from jsonb_array_elements(v_new->'players') p)
     and jsonb_array_length(v_new->'players') = 2 then
    v_new := jsonb_set(v_new,'{phase}','"playing"');
    v_new := jsonb_set(v_new,'{turnIdx}', to_jsonb(floor(random()*2)::int));
  end if;
  update battleships_rooms set state=v_new, secret=v_secret, version=version+1, updated_at=now() where id=p_room_id;
  return v_room.version+1;
end$$;

-- Schuss: serverseitige Trefferauswertung gegen geheime Gegner-Schiffe.
create or replace function battleships_fire(p_room_id uuid, p_player_id text, p_r int, p_c int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_room battleships_rooms%rowtype; v_state jsonb; v_players jsonb;
  v_me int; v_opp int; v_opp_id text; v_opp_ships jsonb;
  v_hit boolean := false; v_sunk jsonb := null; v_all boolean := false;
  v_shots jsonb; v_now bigint := extract(epoch from now())::bigint;
  ship jsonb; cell jsonb; hitcount int; total_sunk int := 0;
begin
  select * into v_room from battleships_rooms where id=p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  v_state := v_room.state;
  if v_state->>'phase' <> 'playing' then raise exception 'not in playing phase'; end if;
  v_players := v_state->'players';
  select (idx-1) into v_me from jsonb_array_elements(v_players) with ordinality e(p,idx) where p->>'id'=p_player_id;
  if v_me is null then raise exception 'not in room'; end if;
  if (v_state->>'turnIdx')::int <> v_me then raise exception 'not your turn'; end if;
  v_opp := 1 - v_me;
  v_opp_id := v_players->v_opp->>'id';
  v_opp_ships := v_room.secret->v_opp_id;
  if v_opp_ships is null then raise exception 'opponent not ready'; end if;
  v_shots := v_players->v_me->'shots';
  if exists (select 1 from jsonb_array_elements(v_shots) sh
             where (sh->>'r')::int=p_r and (sh->>'c')::int=p_c) then
    raise exception 'already shot';
  end if;
  for ship in select * from jsonb_array_elements(v_opp_ships) loop
    for cell in select * from jsonb_array_elements(ship->'cells') loop
      if (cell->0)::int = p_r and (cell->1)::int = p_c then v_hit := true; end if;
    end loop;
  end loop;
  v_shots := v_shots || jsonb_build_array(jsonb_build_object('r',p_r,'c',p_c,'hit',v_hit));
  v_players := jsonb_set(v_players, array[v_me::text,'shots'], v_shots);
  for ship in select * from jsonb_array_elements(v_opp_ships) loop
    hitcount := 0;
    for cell in select * from jsonb_array_elements(ship->'cells') loop
      if exists (select 1 from jsonb_array_elements(v_shots) sh
                 where (sh->>'r')::int=(cell->0)::int and (sh->>'c')::int=(cell->1)::int and (sh->>'hit')::boolean) then
        hitcount := hitcount + 1;
      end if;
    end loop;
    if hitcount >= jsonb_array_length(ship->'cells') then
      total_sunk := total_sunk + 1;
      if (ship->'cells') @> jsonb_build_array(jsonb_build_array(p_r,p_c)) then v_sunk := ship; end if;
    end if;
  end loop;
  v_players := jsonb_set(v_players, array[v_me::text,'sunk'], to_jsonb(total_sunk));
  v_players := jsonb_set(v_players, array[v_me::text,'lastSeen'], to_jsonb(v_now));
  v_state := jsonb_set(v_state,'{players}', v_players);
  v_state := jsonb_set(v_state,'{lastShot}',
    jsonb_build_object('shooterId',p_player_id,'r',p_r,'c',p_c,'hit',v_hit,'sunk', v_sunk is not null));
  v_all := total_sunk >= 5;
  if v_all then
    v_state := jsonb_set(v_state,'{phase}','"won"');
    v_state := jsonb_set(v_state,'{winner}', to_jsonb(p_player_id));
    v_state := jsonb_set(v_state,'{reveal}', v_room.secret);
  elsif not v_hit then
    v_state := jsonb_set(v_state,'{turnIdx}', to_jsonb(v_opp));
  end if;
  update battleships_rooms set state=v_state, version=version+1, updated_at=now() where id=p_room_id;
  return jsonb_build_object('hit',v_hit,'sunk', v_sunk, 'allSunk', v_all, 'version', v_room.version+1);
end$$;

-- Raum verlassen: letzter löscht; sonst gewinnt der Verbleibende (im Spiel).
create or replace function battleships_leave_room(p_room_id uuid, p_player_id text)
returns void language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_players jsonb; v_new_state jsonb;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then return; end if;
  v_players := (select coalesce(jsonb_agg(p), '[]'::jsonb)
                from jsonb_array_elements(v_room.state->'players') p where p->>'id' <> p_player_id);
  if jsonb_array_length(v_players) = 0 then
    delete from battleships_rooms where id = p_room_id;
  else
    v_new_state := jsonb_set(v_room.state, '{players}', v_players);
    if (v_room.state->>'phase') in ('placing','playing') then
      v_new_state := jsonb_set(v_new_state, '{phase}', '"won"'::jsonb);
      v_new_state := jsonb_set(v_new_state, '{winner}', v_players->0->'id');
    end if;
    update battleships_rooms set state = v_new_state, version = version + 1, updated_at = now() where id = p_room_id;
  end if;
end$$;

-- Offene öffentliche Räume für die Lobby-Liste.
create or replace function battleships_list_public()
returns table(id uuid, code text, seats_used integer, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.code, jsonb_array_length(r.state->'players') as seats_used, r.updated_at
  from battleships_rooms r
  where r.is_public = true
    and r.updated_at > now() - interval '10 minutes'
    and jsonb_array_length(r.state->'players') < 2
  order by r.updated_at desc limit 30;
$$;

-- Verwaiste Räume (>10 min) aufräumen.
create or replace function battleships_cleanup_abandoned() returns integer
language sql security definer set search_path = public as $$
  with deleted as (
    delete from battleships_rooms where updated_at < now() - interval '10 minutes' returning 1
  ) select count(*)::int from deleted;
$$;

grant execute on function _battleships_gen_code()                          to anon, authenticated;
grant execute on function battleships_create_room(boolean, text, text)     to anon, authenticated;
grant execute on function battleships_join_room(text, text, text)          to anon, authenticated;
grant execute on function battleships_rename(uuid, text, text)             to anon, authenticated;
grant execute on function battleships_place(uuid, text, jsonb)             to anon, authenticated;
grant execute on function battleships_fire(uuid, text, int, int)           to anon, authenticated;
grant execute on function battleships_leave_room(uuid, text)               to anon, authenticated;
grant execute on function battleships_list_public()                        to anon, authenticated;
grant execute on function battleships_cleanup_abandoned()                  to anon, authenticated;

-- ── Lobby-Start und Items (Sonar) – ergänzt am 29.11.2026 ───────────────────
--  state.items (bool): vom Host in der Lobby gesetzt. Je Spieler: spent (eingelöste Punkte),
--  sonars [{r,c,n}]. Punkte = versenkte Schiffe − spent; ein Sonar kostet 2 Punkte, keinen Zug.
--  Der Server zählt gegen die geheime Gegnerflotte (`secret`): unbeschossene Schiffsfelder im 3×3-Bereich
--  (gleiche Regel wie localSonar in games/battleships/game.js). Rein ergänzend: alte Clients unberührt.

-- Host stellt Items an/aus (nur in der Lobby, solange niemand platziert hat).
create or replace function battleships_configure(p_room_id uuid, p_player_id text, p_items boolean)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  if (v_room.state->'players'->0->>'id') is distinct from p_player_id then raise exception 'only host'; end if;
  if v_room.state->>'phase' <> 'lobby' then raise exception 'not in lobby'; end if;
  update battleships_rooms set state = jsonb_set(state, '{items}', to_jsonb(coalesce(p_items, false))),
    version = version + 1, updated_at = now() where id = p_room_id;
  return v_room.version + 1;
end$$;

-- Host startet: beide Spieler wechseln gemeinsam zum Aufstellen (phase 'placing').
create or replace function battleships_start(p_room_id uuid, p_player_id text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  if (v_room.state->'players'->0->>'id') is distinct from p_player_id then raise exception 'only host'; end if;
  if v_room.state->>'phase' = 'placing' then return v_room.version; end if;
  if v_room.state->>'phase' <> 'lobby' then raise exception 'not in lobby'; end if;
  if jsonb_array_length(v_room.state->'players') <> 2 then raise exception 'need 2 players'; end if;
  update battleships_rooms set state = jsonb_set(state, '{phase}', '"placing"'),
    version = version + 1, updated_at = now() where id = p_room_id;
  return v_room.version + 1;
end$$;

-- Sonar: zählt unbeschossene Schiffsfelder des Gegners im 3×3-Bereich um (r,c). Kostet 2 Punkte, keinen Zug.
create or replace function battleships_sonar(p_room_id uuid, p_player_id text, p_r int, p_c int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_room battleships_rooms%rowtype; v_state jsonb; v_players jsonb; v_me int; v_opp_ships jsonb;
  v_shots jsonb; v_spent int; v_sunk int; v_n int := 0; ship jsonb; cell jsonb;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  v_state := v_room.state;
  if not coalesce((v_state->>'items')::boolean, false) then raise exception 'items off'; end if;
  if v_state->>'phase' <> 'playing' then raise exception 'not in playing phase'; end if;
  if p_r is null or p_c is null or p_r < 0 or p_r > 9 or p_c < 0 or p_c > 9 then raise exception 'bad cell'; end if;
  v_players := v_state->'players';
  select (idx - 1) into v_me from jsonb_array_elements(v_players) with ordinality e(p, idx) where p->>'id' = p_player_id;
  if v_me is null then raise exception 'not in room'; end if;
  if (v_state->>'turnIdx')::int <> v_me then raise exception 'not your turn'; end if;
  v_spent := coalesce((v_players->v_me->>'spent')::int, 0);
  v_sunk := coalesce((v_players->v_me->>'sunk')::int, 0);
  if v_sunk - v_spent < 2 then raise exception 'not enough points'; end if;
  v_opp_ships := v_room.secret->(v_players->(1 - v_me)->>'id');
  if v_opp_ships is null then raise exception 'opponent not ready'; end if;
  v_shots := coalesce(v_players->v_me->'shots', '[]'::jsonb);
  for ship in select * from jsonb_array_elements(v_opp_ships) loop
    for cell in select * from jsonb_array_elements(ship->'cells') loop
      if abs((cell->>0)::int - p_r) <= 1 and abs((cell->>1)::int - p_c) <= 1
         and not exists (select 1 from jsonb_array_elements(v_shots) sh
                         where (sh->>'r')::int = (cell->>0)::int and (sh->>'c')::int = (cell->>1)::int) then
        v_n := v_n + 1;
      end if;
    end loop;
  end loop;
  v_players := jsonb_set(v_players, array[v_me::text, 'spent'], to_jsonb(v_spent + 2));
  v_players := jsonb_set(v_players, array[v_me::text, 'sonars'],
    coalesce(v_players->v_me->'sonars', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('r', p_r, 'c', p_c, 'n', v_n)));
  update battleships_rooms set state = jsonb_set(v_state, '{players}', v_players),
    version = version + 1, updated_at = now() where id = p_room_id;
  return jsonb_build_object('n', v_n, 'version', v_room.version + 1);
end$$;

grant execute on function battleships_configure(uuid, text, boolean)      to anon, authenticated;
grant execute on function battleships_start(uuid, text)                    to anon, authenticated;
grant execute on function battleships_sonar(uuid, text, int, int)          to anon, authenticated;
