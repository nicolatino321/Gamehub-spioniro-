-- One in a Million: 120 Eingabezeichen bis zur Normalisierung.

begin;

create or replace function private.oiam_eval(p_question int, p_input text, p_epoch int, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare raw text := left(btrim(coalesce(p_input, '')), 120); m jsonb; a private.oiam_answers; t int;
begin
  m := private.oiam_match(p_question, raw);
  if m->>'how' = 'vague' then
    return jsonb_build_object('raw', raw, 'name', null, 'tier', -1, 'm', 0, 'st', 'vague');
  end if;
  if m->>'id' is null then
    if m->>'how' <> 'empty' then
      insert into private.oiam_unknown(question_id, norm, sample) values (p_question, m->>'norm', raw)
      on conflict (question_id, norm) do update set n = private.oiam_unknown.n + 1, last_at = now();
    end if;
    return jsonb_build_object('raw', raw, 'name', null, 'tier', -1, 'm', 0, 'st', case when m->>'how' = 'empty' then 'empty' else 'wrong' end);
  end if;
  select * into a from private.oiam_answers where id = (m->>'id')::int;
  if m->>'how' = 'suggest' and not coalesce(p_confirm, false) then
    return jsonb_build_object('raw', raw, 'name', a.name, 'tier', -1, 'm', 0, 'st', 'suggest');
  end if;
  t := private.oiam_tier_at(a.id, p_epoch);
  return jsonb_build_object('raw', raw, 'name', a.name, 'aid', a.id, 'tier', t, 'm', private.oiam_meters(t), 'st', 'ok',
    'how', case when m->>'how' = 'suggest' then 'confirmed' else m->>'how' end);
end $$;

create or replace function public.oiam_run_answer(p_run uuid, p_secret uuid, p_idx int, p_answer text, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.oiam_runs; res jsonb; q int; raw text := left(btrim(coalesce(p_answer, '')), 120);
begin
  r := private.oiam_run_get(p_run, p_secret);
  if p_idx < r.idx then
    return jsonb_build_object('result', r.results -> p_idx, 'final', true, 'repeat', true, 'run', private.oiam_run_json(r));
  end if;
  if r.status <> 'active' or p_idx <> r.idx or r.q_opened is null then raise exception 'Diese Frage ist nicht offen.'; end if;
  q := r.questions[r.idx + 1];
  if private.oiam_ms() > r.q_opened + r.time_s * 1000 + 1500 then
    r := private.oiam_run_record(r, jsonb_build_object('raw', coalesce(nullif(raw, ''), r.last_raw), 'name', null, 'aid', null, 'tier', -1, 'm', 0, 'st', 'timeout'));
    return jsonb_build_object('result', r.results -> p_idx, 'final', true, 'repeat', false, 'run', private.oiam_run_json(r));
  end if;
  if private.oiam_ms() < r.q_opened - 300 then raise exception 'Die Uhr läuft noch nicht.'; end if;
  if r.tries >= 30 then
    return jsonb_build_object('result', jsonb_build_object('raw', raw, 'st', 'limit', 'tier', -1, 'm', 0), 'final', false, 'run', private.oiam_run_json(r));
  end if;
  res := private.oiam_eval(q, raw, r.epoch, p_confirm);
  if res->>'st' <> 'ok' then
    update private.oiam_runs set tries = tries + 1, last_raw = case when raw <> '' then raw else last_raw end where id = r.id returning * into r;
    return jsonb_build_object('result', res, 'final', false, 'run', private.oiam_run_json(r));
  end if;
  r := private.oiam_run_record(r, res);
  return jsonb_build_object('result', r.results -> p_idx, 'final', true, 'repeat', false, 'run', private.oiam_run_json(r));
end $$;

create or replace function public.oiam_room_answer(p_room_id uuid, p_token uuid, p_round int, p_answer text, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms; s jsonb; now_ms bigint := private.oiam_ms(); res jsonb; n int; old jsonb; tries int;
  raw text := left(btrim(coalesce(p_answer, '')), 120);
begin
  m := private.oiam_member(p_room_id, p_token);
  select * into r from public.oiam_rooms where id = p_room_id for update;
  s := r.state;
  select x.result into old from private.oiam_room_answers x where x.room_id = r.id and x.round_no = p_round and x.account_id = m.account_id;
  if old is not null then return jsonb_build_object('result', old - 'aid' - 'how', 'final', true, 'repeat', true); end if;
  if s->>'phase' <> 'question' or (s->>'round')::int is distinct from p_round then raise exception 'Diese Runde ist schon vorbei.'; end if;
  if not (coalesce(s->'players', '[]'::jsonb) ? m.account_id::text) then raise exception 'Du schaust in dieser Partie zu.'; end if;
  if now_ms < (s->>'startAt')::bigint - 300 then raise exception 'Die Runde hat noch nicht begonnen.'; end if;
  if now_ms > (s->>'deadline')::bigint + 1500 then raise exception 'Die Zeit ist abgelaufen.'; end if;
  select t.n into tries from private.oiam_room_tries t where t.room_id = r.id and t.round_no = p_round and t.account_id = m.account_id;
  if coalesce(tries, 0) >= 30 then return jsonb_build_object('result', jsonb_build_object('raw', raw, 'st', 'limit', 'tier', -1, 'm', 0), 'final', false); end if;
  res := private.oiam_eval((s#>>'{q,id}')::int, raw, (s->>'epoch')::int, p_confirm);
  if res->>'st' <> 'ok' then
    insert into private.oiam_room_tries(room_id, round_no, account_id, n, last_raw) values (r.id, p_round, m.account_id, 1, raw)
      on conflict (room_id, round_no, account_id) do update set n = private.oiam_room_tries.n + 1,
        last_raw = case when excluded.last_raw <> '' then excluded.last_raw else private.oiam_room_tries.last_raw end;
    return jsonb_build_object('result', res, 'final', false);
  end if;
  insert into private.oiam_room_answers(room_id, round_no, account_id, result) values (r.id, p_round, m.account_id, res) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then s := jsonb_set(s, array['answered', m.account_id::text], 'true'::jsonb, true); end if;
  s := private.oiam_room_advance(r.id, s);
  if s is distinct from r.state then perform private.oiam_room_write(r.id, s); end if;
  return jsonb_build_object('result', res - 'aid' - 'how', 'final', true, 'repeat', n = 0);
end $$;

commit;

