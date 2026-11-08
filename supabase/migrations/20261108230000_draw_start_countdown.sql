-- Zeichnen & Raten: Countdown (5 s) nach dem Start durch den Host. Das Bereit-System entfällt im Client.
-- startAt = Zeitpunkt, ab dem die Wortwahl läuft; deadline der Wortwahl wird entsprechend verschoben.
create or replace function public.draw_start(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; act text[]; players jsonb; zero jsonb; cc int;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.draw_active(p_room_id, 30);
  if coalesce(array_length(act, 1), 0) < 2 then raise exception 'Mindestens 2 Spieler nötig.'; end if;
  s := r.state;
  if coalesce((s#>>'{settings,customOnly}')::boolean, false) then
    select coalesce(array_length(words, 1), 0) into cc from private.draw_custom where room_id = p_room_id;
    if coalesce(cc, 0) < coalesce((s#>>'{settings,choices}')::int, 3) then
      raise exception 'Für „Nur eigene Wörter“ braucht es mindestens % eigene Wörter.', coalesce((s#>>'{settings,choices}')::int, 3);
    end if;
  end if;
  delete from private.draw_turns where room_id = p_room_id;
  delete from private.draw_used where room_id = p_room_id;
  delete from public.draw_ops where room_id = p_room_id;
  players := to_jsonb(act);
  select coalesce(jsonb_object_agg(x, 0), '{}'::jsonb) into zero from unnest(act) x;
  s := (s - 'last' - 'endReason') || jsonb_build_object('phase', 'lobby', 'players', players, 'spectators', '[]'::jsonb,
    'order', players, 'idx', -1, 'round', 1, 'scores', zero, 'stats', '{}'::jsonb, 'ready', '{}'::jsonb);
  s := private.draw_next_turn(p_room_id, s);
  -- Countdown vor dem ersten Zug: Wortwahl-Frist beginnt erst nach startAt (5 s)
  if s->>'phase' = 'choose' then
    s := s || jsonb_build_object('startAt', (s->>'phaseStart')::bigint + 5000, 'deadline', (s->>'deadline')::bigint + 5000);
  end if;
  perform private.draw_write(p_room_id, s);
  perform private.draw_sync_scores(p_room_id, s);
  insert into public.draw_chat(room_id, turn_no, kind, body) values (p_room_id, coalesce((s->>'turn')::int, 0), 'system', 'start');
end $$;
