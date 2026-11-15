-- Zeichnen & Raten: weniger Wiederholungen je Raum (Vorschläge zählen als verbraucht, Sperre bleibt über Neustarts).
-- Quelle: supabase/schema/62_draw_guess.sql
begin;
create or replace function private.draw_pick(p_room uuid, p_n int, p_custom_only boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare res jsonb := '[]'::jsonb; picked text[] := '{}'; custom text[]; lvl text; w text; a text[]; d text; i int;
begin
  select c.words into custom from private.draw_custom c where c.room_id = p_room;
  custom := coalesce(custom, '{}');
  for i in 0..p_n - 1 loop
    w := null; a := '{}'; lvl := (array['easy','medium','hard'])[(i % 3) + 1]; d := lvl;
    if array_length(custom, 1) > 0 and (p_custom_only or random() < 0.34) then
      select x into w from unnest(custom) x
        where not (private.draw_norm(x) = any(picked))
          and not exists (select 1 from private.draw_used u where u.room_id = p_room and u.norm = private.draw_norm(x))
        order by random() limit 1;
      if w is null and p_custom_only then   -- eigene Wörter aufgebraucht → Wiederholung erlauben
        select x into w from unnest(custom) x where not (private.draw_norm(x) = any(picked)) order by random() limit 1;
      end if;
      if w is not null then d := 'custom'; end if;
    end if;
    if w is null and not p_custom_only then
      select dw.word, dw.alts into w, a from private.draw_words dw
        where dw.lang = 'de' and dw.active and dw.difficulty = lvl
          and not (private.draw_norm(dw.word) = any(picked))
          and not exists (select 1 from private.draw_used u where u.room_id = p_room and u.norm = private.draw_norm(dw.word))
        order by random() limit 1;
      if w is null then
        select dw.word, dw.alts, dw.difficulty into w, a, d from private.draw_words dw
          where dw.lang = 'de' and dw.active and not (private.draw_norm(dw.word) = any(picked))
          order by random() limit 1;
      end if;
    end if;
    if w is not null then
      picked := picked || private.draw_norm(w);
      res := res || jsonb_build_array(jsonb_build_object('w', w, 'd', d, 'alts', to_jsonb(coalesce(a, '{}'))));
      -- Auch nicht gewählte Vorschläge aus der Wortliste gelten als verbraucht → kaum Wiederholungen
      -- im Raum (eigene Wörter bleiben im Topf, bis sie gezeichnet wurden).
      if d <> 'custom' then
        insert into private.draw_used(room_id, norm) values (p_room, private.draw_norm(w)) on conflict do nothing;
      end if;
    end if;
  end loop;
  return res;
end $$;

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
  -- private.draw_used bleibt über Neustarts erhalten: In einer Spielsitzung (selber Raum) wiederholen
  -- sich Begriffe erst, wenn der Vorrat einer Schwierigkeit aufgebraucht ist.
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
commit;
