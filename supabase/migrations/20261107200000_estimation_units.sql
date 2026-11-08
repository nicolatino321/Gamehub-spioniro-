-- Schätzfragen: Antworteinheiten wählbar (Meter/Kilometer, Gramm/Kilogramm/Tonnen, Tausend/Millionen …).
-- Schätzungen werden serverseitig in die Basiseinheit der Frage umgerechnet und dort gespeichert/bewertet.
--   • private.estimation_unit_options(unit, answer)  passende Einheiten je Frage (jsonb)
--   • private.estimation_to_base(guess, unit, answer, key)  Eingabe → Basiseinheit
--   • estimation_daily_answer / estimation_room_submit bekommen p_unit (optional, leer = Basiseinheit)
--   • Payloads liefern je Frage 'units'; laufende Räume ohne 'units' bleiben in der Basiseinheit nutzbar.
-- Quelle: supabase/schema/60_estimation_questions.sql · idempotent, keine Nutzerdaten werden verändert.

begin;

-- ── Einheiten ────────────────────────────────────────────────────────────────
-- Jede Frage hat eine Basiseinheit (estimation_questions.unit); Antwort und gespeicherte
-- Schätzungen liegen immer in dieser Basiseinheit. Spieler dürfen in jeder passenden Einheit
-- eingeben: der Client schickt Zahl + Einheiten-Schlüssel, die Umrechnung passiert hier.
--   Basiswert = Eingabe × mul / div     (Brüche statt Dezimalfaktoren → exakt, z. B. 1/60)
-- Familien (Länge, Gewicht, Volumen, Zeit, Fläche, Energie) bieten nur Einheiten derselben
-- Größenart an; alle übrigen Zähleinheiten (Menschen, Euro, Blätter …) bieten Tausend/
-- Millionen/Milliarden an. Angeboten wird nur, was zur Größenordnung der Frage passt
-- (Faktor höchstens 10 × Antwort); ist nichts weiter sinnvoll, bleibt die Einheit fest.
create or replace function private.estimation_unit_options(p_unit text, p_answer numeric) returns jsonb
language sql immutable set search_path='' as $$
  with fam(base_unit, k, label, mul, dv) as (values
    ('Millimeter','mm','Millimeter',1::numeric,1::numeric), ('Millimeter','cm','Zentimeter',10,1), ('Millimeter','m','Meter',1000,1),
    ('Meter','cm','Zentimeter',1,100), ('Meter','m','Meter',1,1), ('Meter','km','Kilometer',1000,1),
    ('Kilometer','m','Meter',1,1000), ('Kilometer','km','Kilometer',1,1),
    ('Kilogramm','g','Gramm',1,1000), ('Kilogramm','kg','Kilogramm',1,1), ('Kilogramm','t','Tonnen',1000,1),
    ('Tonnen','kg','Kilogramm',1,1000), ('Tonnen','t','Tonnen',1,1), ('Tonnen','kt','Tausend Tonnen',1000,1), ('Tonnen','mt','Millionen Tonnen',1000000,1),
    ('Milliliter','ml','Milliliter',1,1), ('Milliliter','l','Liter',1000,1),
    ('Liter','ml','Milliliter',1,1000), ('Liter','l','Liter',1,1), ('Liter','m3','Kubikmeter',1000,1),
    ('Kubikmeter','l','Liter',1,1000), ('Kubikmeter','m3','Kubikmeter',1,1), ('Kubikmeter','km3','Kubikkilometer',1000000000,1),
    ('Kubikkilometer','m3','Kubikmeter',1,1000000000), ('Kubikkilometer','km3','Kubikkilometer',1,1),
    ('Sekunden','s','Sekunden',1,1), ('Sekunden','min','Minuten',60,1), ('Sekunden','h','Stunden',3600,1),
    ('Minuten','s','Sekunden',1,60), ('Minuten','min','Minuten',1,1), ('Minuten','h','Stunden',60,1),
    ('Stunden','min','Minuten',1,60), ('Stunden','h','Stunden',1,1), ('Stunden','d','Tage',24,1),
    ('Tage','h','Stunden',1,24), ('Tage','d','Tage',1,1),
    ('Quadratmeter','m2','Quadratmeter',1,1), ('Quadratmeter','ha','Hektar',10000,1), ('Quadratmeter','km2','Quadratkilometer',1000000,1),
    ('Hektar','m2','Quadratmeter',1,10000), ('Hektar','ha','Hektar',1,1), ('Hektar','km2','Quadratkilometer',100,1),
    ('Quadratkilometer','ha','Hektar',1,100), ('Quadratkilometer','km2','Quadratkilometer',1,1),
    ('Wattstunden','wh','Wattstunden',1,1), ('Wattstunden','kwh','Kilowattstunden',1000,1),
    ('Kilowattstunden','wh','Wattstunden',1,1000), ('Kilowattstunden','kwh','Kilowattstunden',1,1), ('Kilowattstunden','mwh','Megawattstunden',1000,1)
  ), cand as (
    select k, label, mul, dv from fam where base_unit = p_unit
    union all
    select s.k, case when s.pre = '' then p_unit else s.pre || ' ' || p_unit end, s.mul, 1::numeric
      from (values ('x1','',1::numeric), ('x1e3','Tausend',1000), ('x1e6','Millionen',1000000), ('x1e9','Milliarden',1000000000)) s(k, pre, mul)
      where not exists (select 1 from fam where base_unit = p_unit)
        and p_unit not in ('Jahre','km/h','Einwohner pro km²','Höhenmeter','Megabyte','Gigabyte')
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', k, 'label', label, 'mul', mul, 'div', dv) order by mul / dv), '[]'::jsonb)
  from cand
  where mul = dv or (mul / dv <= greatest(1, p_answer * 10) and mul / dv * 1000000000 >= p_answer) $$;

-- Eingabe → Basiseinheit. Ohne Schlüssel (ältere Clients) gilt die Basiseinheit selbst.
create or replace function private.estimation_to_base(p_guess numeric, p_unit text, p_answer numeric, p_key text) returns numeric
language plpgsql immutable set search_path='' as $$
declare e jsonb;
begin
  if p_key is null or p_key = '' then return p_guess; end if;
  select x into e from jsonb_array_elements(private.estimation_unit_options(p_unit, p_answer)) x where x->>'key' = p_key;
  if e is null then raise exception 'Ungültige Einheit'; end if;
  return p_guess * (e->>'mul')::numeric / (e->>'div')::numeric;
end $$;

create or replace function private.estimation_daily_payload(p_day date, p_player_key text) returns jsonb
language sql stable security definer set search_path='' as $$
  with s as (select * from public.estimation_daily_supply())
  select jsonb_build_object(
    'day', p_day,
    'status', case when exists (select 1 from public.estimation_daily_plan p where p.day = p_day) then 'ok' else 'empty' end,
    'supply', (select s.status from s),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slot', p.slot, 'question', q.question, 'unit', q.unit, 'category', q.category,
        'units', private.estimation_unit_options(q.unit, q.answer),
        'answered', a.slot is not null,
        'guess', a.guess, 'points', a.points,
        'answer', case when a.slot is not null then q.answer end,
        'solution', case when a.slot is not null then q.solution end,
        'assumptions', case when a.slot is not null then q.assumptions end,
        'sources', case when a.slot is not null then q.sources end
      ) order by p.slot)
      from public.estimation_daily_plan p
      join public.estimation_questions q on q.id = p.question_id
      left join public.estimation_daily_answers a on a.day = p.day and a.slot = p.slot and a.player_key = p_player_key
      where p.day = p_day), '[]'::jsonb),
    'total_points', (select coalesce(sum(a.points), 0) from public.estimation_daily_answers a where a.day = p_day and a.player_key = p_player_key)
  ) $$;

-- Ältere Signatur (ohne Einheit) entfällt; p_unit ist optional (leer = Basiseinheit der Frage).
drop function if exists public.estimation_daily_answer(text, text, int, numeric, text, text);
create or replace function public.estimation_daily_answer(
  p_player_id text, p_player_name text, p_slot int, p_guess numeric,
  p_username text default null, p_code text default null, p_unit text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_day date := public.estimation_berlin_today();
  v_acc uuid; v_key text; v_answer numeric; v_base text; v_next int; v_name text; v_guess numeric;
begin
  if p_guess is null or p_guess < 0 or p_guess > 1e18 then raise exception 'Ungültige Schätzung'; end if;
  v_acc := private.estimation_account(p_username, p_code);
  v_key := private.estimation_player_key(p_player_id, v_acc);
  select q.answer, q.unit into v_answer, v_base from public.estimation_daily_plan p
    join public.estimation_questions q on q.id = p.question_id
    where p.day = v_day and p.slot = p_slot;
  if v_answer is null then raise exception 'Heute gibt es keine Daily-Frage %', p_slot; end if;
  v_guess := private.estimation_to_base(p_guess, v_base, v_answer, p_unit);   -- einheitliche Basiseinheit
  if v_guess > 1e18 then raise exception 'Ungültige Schätzung'; end if;
  if not exists (select 1 from public.estimation_daily_answers a where a.day = v_day and a.player_key = v_key and a.slot = p_slot) then
    select coalesce(min(p.slot), 4) into v_next from public.estimation_daily_plan p
      where p.day = v_day and not exists (select 1 from public.estimation_daily_answers a where a.day = v_day and a.player_key = v_key and a.slot = p.slot);
    if p_slot <> v_next then raise exception 'Bitte die Fragen der Reihe nach beantworten'; end if;
    if v_acc is not null then select a.display_name into v_name from public.accounts a where a.id = v_acc; end if;
    insert into public.estimation_daily_answers(day, slot, player_key, account_id, player_name, guess, points)
      values (v_day, p_slot, v_key, v_acc, left(coalesce(nullif(trim(v_name), ''), nullif(trim(p_player_name), ''), 'Gast'), 24),
              v_guess, public.estimation_points(v_guess, v_answer))
      on conflict do nothing;
  end if;
  return private.estimation_daily_payload(v_day, v_key);
end $$;

create or replace function private.estimation_room_advance(p_room uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; v_round int; v_qid text; q public.estimation_questions; v_secs int;
begin
  select * into r from public.game_rooms where id = p_room for update;
  s := r.state;
  v_round := coalesce((s->>'round')::int, 0);
  if s->>'phase' = 'result' and not coalesce((s->>'endless')::boolean, false) and v_round >= coalesce((s->>'total')::int, 8) then
    return private.estimation_room_write(p_room, s || jsonb_build_object('phase', 'final', 'ready', '{}'::jsonb));
  end if;
  select x.id into v_qid from public.estimation_questions x
    where x.pool = 'normal' and x.active
      and not exists (select 1 from private.estimation_room_rounds rr where rr.room_id = p_room and rr.question_id = x.id)
    order by random() limit 1;
  if v_qid is null then   -- alle Fragen dieses Raums gespielt: Pool neu mischen (weiterhin nur normal)
    select x.id into v_qid from public.estimation_questions x where x.pool = 'normal' and x.active order by random() limit 1;
  end if;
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

drop function if exists public.estimation_room_submit(uuid, text, uuid, numeric);
create or replace function public.estimation_room_submit(p_room_id uuid, p_player_id text, p_member_token uuid, p_guess numeric, p_unit text default null) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; v_round int; v_dead bigint; v_sub jsonb; v_members int; q public.estimation_questions; v_guess numeric;
begin
  r := private.estimation_room_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' <> 'guess' then raise exception 'Gerade wird nicht geschätzt'; end if;
  if p_guess is null or p_guess < 0 or p_guess > 1e18 then raise exception 'Ungültige Schätzung'; end if;
  v_dead := coalesce((r.state->>'deadline')::bigint, 0);
  if v_dead > 0 and private.estimation_now_ms() > v_dead + 1500 then raise exception 'Die Zeit ist abgelaufen'; end if;
  v_round := (r.state->>'round')::int;
  select x.* into q from private.estimation_room_rounds rr join public.estimation_questions x on x.id = rr.question_id
    where rr.room_id = p_room_id and rr.round_no = v_round;
  v_guess := private.estimation_to_base(p_guess, q.unit, q.answer, p_unit);   -- einheitliche Basiseinheit
  if v_guess > 1e18 then raise exception 'Ungültige Schätzung'; end if;
  insert into private.estimation_room_guesses(room_id, round_no, player_id, guess) values (p_room_id, v_round, p_player_id, v_guess)
    on conflict do nothing;
  select coalesce(jsonb_agg(g.player_id order by g.created_at), '[]'::jsonb) into v_sub
    from private.estimation_room_guesses g where g.room_id = p_room_id and g.round_no = v_round;
  perform private.estimation_room_write(p_room_id, r.state || jsonb_build_object('submitted', v_sub));
  select count(*) into v_members from public.game_room_members where room_id = p_room_id;
  if jsonb_array_length(v_sub) >= v_members then return private.estimation_room_resolve(p_room_id); end if;
  return (select version from public.game_rooms where id = p_room_id);
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function
  private.estimation_unit_options(text, numeric), private.estimation_to_base(numeric, text, numeric, text)
  from public, anon, authenticated;
revoke execute on function
  public.estimation_daily_answer(text, text, int, numeric, text, text, text), public.estimation_room_submit(uuid, text, uuid, numeric, text)
  from public;
grant execute on function
  public.estimation_daily_answer(text, text, int, numeric, text, text, text), public.estimation_room_submit(uuid, text, uuid, numeric, text)
  to anon, authenticated;

notify pgrst, 'reload schema';

commit;
