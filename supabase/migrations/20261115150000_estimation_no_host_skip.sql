-- Schätzfragen: der Host kann die Runde nicht mehr vorzeitig auflösen (nur nach Ablauf der Zeit; sind alle fertig, löst estimation_room_submit selbst auf).
-- Idempotent.
create or replace function public.estimation_room_reveal(p_room_id uuid, p_player_id text, p_member_token uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; v_dead bigint; v_host boolean;
begin
  r := private.estimation_room_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' <> 'guess' then return r.version; end if;
  v_dead := coalesce((r.state->>'deadline')::bigint, 0);
  select m.is_host into v_host from public.game_room_members m where m.room_id = p_room_id and m.player_id = p_player_id;
  -- Niemand (auch nicht der Host) löst vorzeitig auf: erst wenn alle geschätzt haben (dann löst submit selbst auf) oder die Zeit abgelaufen ist
  if v_dead = 0 or private.estimation_now_ms() < v_dead then raise exception 'Noch nicht alle haben geschätzt'; end if;
  return private.estimation_room_resolve(p_room_id);
end $$;

notify pgrst, 'reload schema';
