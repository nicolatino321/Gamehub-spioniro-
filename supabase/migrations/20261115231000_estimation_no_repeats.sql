-- Schätzfragen: raumübergreifende Wiederholungssperre (60 Tage) und Themenwechsel zwischen Runden.
-- Quelle: supabase/schema/60_estimation_questions.sql
begin;
-- Zuletzt gesehene Fragen je Spieler (raumübergreifend): verhindert kurzfristige Wiederholungen,
-- wenn dieselben Leute in einem neuen Raum spielen. Einträge älter als 60 Tage zählen nicht mehr.
create table if not exists private.estimation_seen (
  player_id   text not null,
  question_id text not null references public.estimation_questions(id) on delete cascade,
  seen_at     timestamptz not null default now(),
  primary key (player_id, question_id)
);
alter table private.estimation_seen enable row level security;
revoke all on private.estimation_seen from public, anon, authenticated;

create or replace function private.estimation_room_advance(p_room uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; v_round int; v_qid text; q public.estimation_questions; v_secs int; v_lastcat text;
begin
  select * into r from public.game_rooms where id = p_room for update;
  s := r.state;
  v_round := coalesce((s->>'round')::int, 0);
  if s->>'phase' = 'result' and not coalesce((s->>'endless')::boolean, false) and v_round >= coalesce((s->>'total')::int, 8) then
    return private.estimation_room_write(p_room, s || jsonb_build_object('phase', 'final', 'ready', '{}'::jsonb));
  end if;
  -- Kategorie der vorigen Runde: möglichst nicht zweimal dasselbe Thema hintereinander.
  select q0.category into v_lastcat from private.estimation_room_rounds rr0
    join public.estimation_questions q0 on q0.id = rr0.question_id
    where rr0.room_id = p_room and rr0.round_no = v_round;
  -- 1. Wahl: im Raum ungespielt, von keinem Mitglied in den letzten 60 Tagen gesehen, anderes Thema.
  select x.id into v_qid from public.estimation_questions x
    where x.pool = 'normal' and x.active
      and not exists (select 1 from private.estimation_room_rounds rr where rr.room_id = p_room and rr.question_id = x.id)
      and not exists (select 1 from private.estimation_seen es join public.game_room_members m on m.player_id = es.player_id
                      where m.room_id = p_room and es.question_id = x.id and es.seen_at > now() - interval '60 days')
      and x.category is distinct from v_lastcat
    order by random() limit 1;
  if v_qid is null then   -- 2. Wahl: Themenwechsel aufgeben, Sperren bleiben
    select x.id into v_qid from public.estimation_questions x
      where x.pool = 'normal' and x.active
        and not exists (select 1 from private.estimation_room_rounds rr where rr.room_id = p_room and rr.question_id = x.id)
        and not exists (select 1 from private.estimation_seen es join public.game_room_members m on m.player_id = es.player_id
                        where m.room_id = p_room and es.question_id = x.id and es.seen_at > now() - interval '60 days')
      order by random() limit 1;
  end if;
  if v_qid is null then   -- 3. Wahl: nur im Raum ungespielt; am längsten nicht gesehene Fragen zuerst
    select x.id into v_qid from public.estimation_questions x
      where x.pool = 'normal' and x.active
        and not exists (select 1 from private.estimation_room_rounds rr where rr.room_id = p_room and rr.question_id = x.id)
      order by (select max(es.seen_at) from private.estimation_seen es join public.game_room_members m on m.player_id = es.player_id
                where m.room_id = p_room and es.question_id = x.id) nulls first, random() limit 1;
  end if;
  if v_qid is null then   -- alle Fragen dieses Raums gespielt: Pool neu mischen (weiterhin nur normal)
    select x.id into v_qid from public.estimation_questions x where x.pool = 'normal' and x.active order by random() limit 1;
  end if;
  insert into private.estimation_seen(player_id, question_id, seen_at)
    select m.player_id, v_qid, now() from public.game_room_members m where m.room_id = p_room
    on conflict (player_id, question_id) do update set seen_at = excluded.seen_at;
  if v_qid is null then raise exception 'Keine Schätzfragen verfügbar'; end if;
  select * into q from public.estimation_questions where id = v_qid;
  v_round := v_round + 1;
  insert into private.estimation_room_rounds(room_id, round_no, question_id) values (p_room, v_round, v_qid)
    on conflict (room_id, round_no) do update set question_id = excluded.question_id, started_at = now();
  delete from private.estimation_room_guesses where room_id = p_room and round_no = v_round;
  v_secs := coalesce((s->>'seconds')::int, 0);
  return private.estimation_room_write(p_room, (s - 'result') || jsonb_build_object(
    'phase', 'guess', 'round', v_round, 'question', q.question, 'unit', q.unit, 'category', q.category,
    'units', private.estimation_unit_options(q.unit, q.answer),
    'submitted', '[]'::jsonb, 'ready', '{}'::jsonb,
    'deadline', case when v_secs > 0 then private.estimation_now_ms() + v_secs * 1000 else 0 end));
end $$;
commit;
