-- Schätzfragen: „Alleine spielen“ – ein Raum mit state.solo darf mit einem Spieler starten. Idempotent.
create or replace function public.estimation_room_start(p_room_id uuid, p_player_id text, p_member_token uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.estimation_room_member(p_room_id, p_player_id, p_member_token, true);
  if coalesce(r.state->>'phase', 'lobby') not in ('lobby', 'final') then raise exception 'Spiel läuft bereits'; end if;
  -- Solo-Raum (state.solo, vom Client beim Erstellen gesetzt): „Alleine spielen“ braucht keinen zweiten Spieler
  if (select count(*) from public.game_room_members where room_id = p_room_id) < 2 and not coalesce((r.state->>'solo')::boolean, false) then raise exception 'Mindestens 2 Spieler'; end if;
  delete from private.estimation_room_rounds where room_id = p_room_id;
  perform private.estimation_room_write(p_room_id, r.state || jsonb_build_object('phase', 'lobby', 'round', 0, 'scores', '{}'::jsonb));
  return private.estimation_room_advance(p_room_id);
end $$;

notify pgrst, 'reload schema';
