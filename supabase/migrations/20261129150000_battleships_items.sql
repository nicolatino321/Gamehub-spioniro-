-- Migration 2026-11-29 (3): Schiffe versenken – Lobby-Start durch den Host und Items (Sonar) online
-- (supabase/schema/20_battleships.sql). Rein ergänzend: neue RPCs battleships_configure/start/sonar, keine Änderung
-- an Tabellen, Rechten oder bestehenden Funktionen. Muss VOR der Website v366 eingespielt sein (der neue Client ruft
-- battleships_start in der Lobby auf). Idempotent.
-- Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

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
