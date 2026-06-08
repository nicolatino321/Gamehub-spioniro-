-- =============================================================================
--  Schach: Lobby öffentlich/privat. Erweitert chess_create_room um is_public.
--  Privat (is_public=false) → erscheint NICHT in chess_list_public (nur per Code).
--  Im Supabase-SQL-Editor ausführen (idempotent).
-- =============================================================================

-- Alte 3-arg-Variante entfernen (falls vorhanden), damit es keine Mehrdeutigkeit
-- zwischen 3- und 4-arg gibt.
drop function if exists chess_create_room(text, text, jsonb);

create or replace function chess_create_room(
  p_player_id text, p_player_name text, p_state jsonb, p_is_public boolean default true
) returns table(room_id uuid, room_code text) as $$
declare
  v_code text := chess_gen_code();
  v_id   uuid;
  v_state jsonb;
  v_now  bigint := extract(epoch from now())::bigint;
begin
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
$$ language plpgsql;

grant execute on function chess_create_room(text, text, jsonb, boolean) to anon, authenticated;
