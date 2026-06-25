-- =============================================================================
--  Schach: Warteraum mit Host-Start (wie Memory).
--  Beim Beitritt geht die Lobby in phase='ready' (statt direkt 'playing').
--  Erst wenn der Host „Spiel starten" drückt, setzt der Client phase='playing'.
--  Im Supabase-SQL-Editor ausführen (idempotent).
-- =============================================================================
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
  if v_room.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;

  v_state := v_room.state;
  v_players := coalesce(v_state->'players', '[]'::jsonb);
  v_count := jsonb_array_length(v_players);

  select exists(
    select 1 from jsonb_array_elements(v_players) e where e->>'id' = p_player_id
  ) into v_exists;

  if v_exists then
    v_players := (
      select jsonb_agg(
        case when e->>'id' = p_player_id
             then e || jsonb_build_object('lastSeen', v_now)
             else e end)
      from jsonb_array_elements(v_players) e
    );
    v_state := jsonb_set(v_state, '{players}', v_players);
    update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
    return query select v_room.id;
    return;
  end if;

  if v_count >= 2 then
    raise exception 'Lobby ist voll';
  end if;

  v_players := v_players || jsonb_build_array(
     jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                        'color', 'b', 'seat', 1, 'lastSeen', v_now)
  );
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"ready"');

  update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
  return query select v_room.id;
end;
$$ language plpgsql;

grant execute on function chess_join_room(text, text, text) to anon, authenticated;
