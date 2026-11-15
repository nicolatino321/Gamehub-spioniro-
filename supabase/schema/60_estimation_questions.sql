-- Schätzfragen v2: eigener Fragenkatalog im Backend (keine externe Fragen-API).
--
--   • public.estimation_questions   Katalog mit Antwort, Einheit, Rechenweg, Annahmen, Quellen.
--                                   pool = 'normal' (Gegeneinander) oder 'daily' (nur Daily).
--                                   Für Clients NICHT lesbar – Lösungen nur über RPCs.
--   • public.estimation_daily_plan  Vorausplanung: je Tag (Europe/Berlin) genau 3 Daily-Fragen,
--                                   jede Frage höchstens einmal (unique question_id).
--   • public.estimation_daily_answers  Fortschritt/Ergebnis je Spieler und Tag (serverseitig).
--   • private.estimation_room_*     Online-Runden: gezogene Frage + verborgene Schätzungen.
--
-- Import/Aktualisierung der Fragen: scripts/build-estimation-questions.mjs erzeugt
-- supabase/seed/estimation_questions.sql (Upsert über die stabile ID → keine Duplikate).
-- Vorrat prüfen: select * from public.estimation_daily_supply();
--
-- Idempotent: mehrfach ausführbar.

create schema if not exists private;

-- ── Katalog ──────────────────────────────────────────────────────────────────
create table if not exists public.estimation_questions (
  id          text primary key check (id ~ '^fq-[0-9]{4}$'),
  pool        text not null check (pool in ('normal','daily')),
  category    text not null check (char_length(category) between 2 and 40),
  question    text not null check (char_length(question) between 15 and 300),
  answer      numeric not null check (answer > 0),
  unit        text not null check (char_length(unit) between 1 and 40),
  solution    text not null check (char_length(solution) >= 10),
  assumptions text not null check (char_length(assumptions) >= 5),
  sources     text not null default '',
  active      boolean not null default true,
  question_key text generated always as (lower(regexp_replace(question, '[^[:alnum:]]+', '', 'g'))) stored,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists estimation_questions_question_key_idx on public.estimation_questions(question_key);
create index if not exists estimation_questions_pool_idx on public.estimation_questions(pool, active);

create table if not exists public.estimation_daily_plan (
  day         date not null,
  slot        smallint not null check (slot between 1 and 3),
  question_id text not null unique references public.estimation_questions(id),
  planned_at  timestamptz not null default now(),
  primary key (day, slot)
);

create table if not exists public.estimation_daily_answers (
  day         date not null,
  slot        smallint not null check (slot between 1 and 3),
  player_key  text not null check (char_length(player_key) between 3 and 100),
  account_id  uuid references public.accounts(id) on delete set null,
  player_name text not null check (char_length(player_name) between 1 and 24),
  guess       numeric not null check (guess >= 0),
  points      int not null check (points between 0 and 100),
  created_at  timestamptz not null default now(),
  primary key (day, player_key, slot)
);
create index if not exists estimation_daily_answers_rank_idx on public.estimation_daily_answers(day, account_id);

create table if not exists private.estimation_room_rounds (
  room_id     uuid not null references public.game_rooms(id) on delete cascade,
  round_no    int not null,
  question_id text not null references public.estimation_questions(id),
  started_at  timestamptz not null default now(),
  primary key (room_id, round_no)
);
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
create table if not exists private.estimation_room_guesses (
  room_id   uuid not null,
  round_no  int not null,
  player_id text not null,
  guess     numeric not null check (guess >= 0),
  created_at timestamptz not null default now(),
  primary key (room_id, round_no, player_id),
  foreign key (room_id, round_no) references private.estimation_room_rounds(room_id, round_no) on delete cascade
);

alter table public.estimation_questions enable row level security;
alter table public.estimation_daily_plan enable row level security;
alter table public.estimation_daily_answers enable row level security;
alter table private.estimation_room_rounds enable row level security;
alter table private.estimation_room_guesses enable row level security;
revoke all on public.estimation_questions, public.estimation_daily_plan, public.estimation_daily_answers from public, anon, authenticated;
revoke all on private.estimation_room_rounds, private.estimation_room_guesses from public, anon, authenticated;

-- Eine schon verplante oder in Räumen gespielte Daily-Frage darf nicht in den normalen Pool wandern.
create or replace function private.estimation_questions_guard() returns trigger
language plpgsql set search_path='' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and old.pool = 'daily' and new.pool = 'normal'
     and exists (select 1 from public.estimation_daily_plan p where p.question_id = old.id) then
    raise exception 'Frage % ist bereits für Daily verplant und bleibt im Daily-Pool', old.id;
  end if;
  if tg_op = 'UPDATE' and old.pool = 'normal' and new.pool = 'daily'
     and exists (select 1 from private.estimation_room_rounds r where r.question_id = old.id) then
    raise exception 'Frage % wurde schon in normalen Runden gespielt und kann nicht exklusiv Daily werden', old.id;
  end if;
  return new;
end $$;
drop trigger if exists estimation_questions_guard on public.estimation_questions;
create trigger estimation_questions_guard before update on public.estimation_questions
  for each row execute function private.estimation_questions_guard();

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
-- Tageswechsel einheitlich nach Europe/Berlin (nie nach Client-Uhr).
create or replace function public.estimation_berlin_today() returns date
language sql stable set search_path='' as $$ select (pg_catalog.now() at time zone 'Europe/Berlin')::date $$;

-- Punkte: 100 minus 50 je Zehnerpotenz Abweichung (Faktor 2 → 85, Faktor 10 → 50, ab Faktor 100 → 0).
create or replace function public.estimation_points(p_guess numeric, p_answer numeric) returns int
language sql immutable set search_path='' as $$
  select case when p_guess is null or p_guess <= 0 or p_answer is null or p_answer <= 0 then 0
    else greatest(0, least(100, round(100 - 50 * abs(log(p_guess / p_answer)))))::int end $$;

-- ── Einheiten ────────────────────────────────────────────────────────────────
-- Jede Frage hat eine Basiseinheit (estimation_questions.unit); Antwort und gespeicherte
-- Schätzungen liegen immer in dieser Basiseinheit. Der Client schickt Zahl + Einheiten-
-- Schlüssel, die Umrechnung passiert hier:   Basiswert = Eingabe × mul / div
-- (Brüche statt Dezimalfaktoren → exakt, z. B. 1/60).
--   • Normalfall: genau EINE Einheit (die der Frage) – keine Tausend/Millionen/Milliarden-Auswahl.
--   • Echt andere Einheiten gibt es nur in Größenfamilien (Länge, Gewicht, Volumen, Fläche, Energie).
--   • Zeit (Sekunden/Minuten/Stunden): immer Stunden; nur wenn die Antwort unter einer Stunde
--     liegt, Minuten, und unter einer Minute Sekunden – abhängig von der Frage.
--   • Größenfamilien bieten nur Einheiten an, die zur Größenordnung passen (Faktor höchstens
--     10 × Antwort); ist nichts weiter sinnvoll, bleibt die Einheit fest.
create or replace function private.estimation_unit_options(p_unit text, p_answer numeric) returns jsonb
language sql immutable set search_path='' as $$
  with fam(base_unit, k, label, mul, dv) as (values
    ('Millimeter','mm','Millimeter',1::numeric,1::numeric), ('Millimeter','cm','Zentimeter',10,1), ('Millimeter','m','Meter',1000,1),
    ('Meter','m','Meter',1,1), ('Meter','km','Kilometer',1000,1),
    ('Kilometer','m','Meter',1,1000), ('Kilometer','km','Kilometer',1,1),
    ('Kilogramm','g','Gramm',1,1000), ('Kilogramm','kg','Kilogramm',1,1), ('Kilogramm','t','Tonnen',1000,1),
    ('Tonnen','kg','Kilogramm',1,1000), ('Tonnen','t','Tonnen',1,1),
    ('Milliliter','ml','Milliliter',1,1), ('Milliliter','l','Liter',1000,1),
    ('Liter','ml','Milliliter',1,1000), ('Liter','l','Liter',1,1), ('Liter','m3','Kubikmeter',1000,1),
    ('Kubikmeter','l','Liter',1,1000), ('Kubikmeter','m3','Kubikmeter',1,1), ('Kubikmeter','km3','Kubikkilometer',1000000000,1),
    ('Kubikkilometer','m3','Kubikmeter',1,1000000000), ('Kubikkilometer','km3','Kubikkilometer',1,1),
    ('Quadratmeter','m2','Quadratmeter',1,1), ('Quadratmeter','ha','Hektar',10000,1), ('Quadratmeter','km2','Quadratkilometer',1000000,1),
    ('Hektar','m2','Quadratmeter',1,10000), ('Hektar','ha','Hektar',1,1), ('Hektar','km2','Quadratkilometer',100,1),
    ('Quadratkilometer','ha','Hektar',1,100), ('Quadratkilometer','km2','Quadratkilometer',1,1),
    ('Wattstunden','wh','Wattstunden',1,1), ('Wattstunden','kwh','Kilowattstunden',1000,1),
    ('Kilowattstunden','wh','Wattstunden',1,1000), ('Kilowattstunden','kwh','Kilowattstunden',1,1), ('Kilowattstunden','mwh','Megawattstunden',1000,1)
  ), tm(base_unit, k, label, mul, dv) as (values
    ('Sekunden','s','Sekunden',1::numeric,1::numeric), ('Sekunden','min','Minuten',60,1), ('Sekunden','h','Stunden',3600,1),
    ('Minuten','s','Sekunden',1,60), ('Minuten','min','Minuten',1,1), ('Minuten','h','Stunden',60,1),
    ('Stunden','s','Sekunden',1,3600), ('Stunden','min','Minuten',1,60), ('Stunden','h','Stunden',1,1)
  ), cand as (
    select k, label, mul, dv from fam
      where base_unit = p_unit
        and (mul = dv or (mul / dv <= greatest(1, p_answer * 10) and mul / dv * 1000000000 >= p_answer))
    union all
    select k, label, mul, dv from tm
      where base_unit = p_unit
        and k = (case when p_answer * (case p_unit when 'Sekunden' then 1 when 'Minuten' then 60 else 3600 end) >= 3600 then 'h'
                      when p_answer * (case p_unit when 'Sekunden' then 1 when 'Minuten' then 60 else 3600 end) >= 60 then 'min'
                      else 's' end)
    union all
    select 'x1', p_unit, 1::numeric, 1::numeric
      where not exists (select 1 from fam where base_unit = p_unit) and not exists (select 1 from tm where base_unit = p_unit)
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', k, 'label', label, 'mul', mul, 'div', dv) order by mul / dv), '[]'::jsonb)
  from cand $$;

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

create or replace function private.estimation_now_ms() returns bigint language sql stable set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

-- Optionales Konto zu einem Spieler (für Bestenliste & geräteübergreifenden Fortschritt).
create or replace function private.estimation_account(p_username text, p_code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if coalesce(trim(p_username), '') = '' or coalesce(trim(p_code), '') = '' then return null; end if;
  begin
    select (public._social_require_account(p_username, p_code)).id into v_id;
  exception when others then
    return null;            -- falsche/abgelaufene Anmeldung → als Gast weiterspielen
  end;
  return v_id;
end $$;

-- ── Daily-Planung ────────────────────────────────────────────────────────────
-- Verplant alle noch freien Daily-Fragen lückenlos ab heute bzw. ab dem letzten geplanten
-- Tag – je Tag genau 3, jede Frage nur einmal. Bereits geplante Tage bleiben unverändert.
-- Reihenfolge stabil-zufällig (md5), damit Neuimporte die Planung nicht umwerfen.
create or replace function public.estimation_daily_plan_ahead() returns int
language plpgsql security definer set search_path='' as $$
declare
  v_start date;
  v_day date;
  v_free text[];
  v_days int := 0;
  i int := 1;
begin
  perform pg_catalog.pg_advisory_xact_lock(hashtext('estimation_daily_plan'));
  select greatest(public.estimation_berlin_today(), coalesce(max(day) + 1, public.estimation_berlin_today()))
    into v_start from public.estimation_daily_plan;
  select coalesce(array_agg(q.id order by md5(q.id || ':spioniro-daily')), '{}') into v_free
    from public.estimation_questions q
    where q.pool = 'daily' and q.active
      and not exists (select 1 from public.estimation_daily_plan p where p.question_id = q.id);
  v_day := v_start;
  while i + 2 <= coalesce(array_length(v_free, 1), 0) loop
    insert into public.estimation_daily_plan(day, slot, question_id)
      values (v_day, 1, v_free[i]), (v_day, 2, v_free[i + 1]), (v_day, 3, v_free[i + 2]);
    v_days := v_days + 1; v_day := v_day + 1; i := i + 3;
  end loop;
  return v_days;
end $$;

-- Vorratsstatus (im Backend sichtbar, auch für Admin/Studio): ab 7 verbleibenden Tagen „knapp“.
create or replace function public.estimation_daily_supply()
returns table(today date, planned_until date, days_left int, unplanned_questions int, status text)
language sql stable security definer set search_path='' as $$
  with t as (select public.estimation_berlin_today() as d),
       p as (select max(day) as until from public.estimation_daily_plan),
       f as (select count(*)::int as n from public.estimation_questions q
             where q.pool = 'daily' and q.active
               and not exists (select 1 from public.estimation_daily_plan x where x.question_id = q.id))
  select t.d, p.until,
         greatest(0, coalesce(p.until - t.d + 1, 0))::int,
         f.n,
         case when coalesce(p.until - t.d + 1, 0) + f.n / 3 <= 0 then 'leer'
              when coalesce(p.until - t.d + 1, 0) + f.n / 3 <= 7 then 'knapp'
              else 'ok' end
  from t, p, f $$;

create or replace view public.estimation_daily_supply_status with (security_invoker = true) as
  select * from public.estimation_daily_supply();
revoke all on public.estimation_daily_supply_status from public, anon, authenticated;

-- ── Daily für Spieler ────────────────────────────────────────────────────────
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

create or replace function private.estimation_player_key(p_player_id text, p_account uuid) returns text
language plpgsql immutable set search_path='' as $$
begin
  if p_account is not null then return 'acc:' || p_account::text; end if;
  if char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spieler-ID'; end if;
  return 'pid:' || trim(p_player_id);
end $$;

create or replace function public.estimation_daily_state(p_player_id text, p_username text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_day date := public.estimation_berlin_today(); v_acc uuid; v_key text;
begin
  if not exists (select 1 from public.estimation_daily_plan where day = v_day) then
    perform public.estimation_daily_plan_ahead();   -- füllt nur aus dem Daily-Pool, nie aus dem normalen
  end if;
  v_acc := private.estimation_account(p_username, p_code);
  v_key := private.estimation_player_key(p_player_id, v_acc);
  return private.estimation_daily_payload(v_day, v_key);
end $$;

-- Schätzung abgeben: nur heute, nur in Reihenfolge, jede Frage einmal (Wiederholung = keine Änderung).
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

-- Tagesbestenliste: nur Spieler mit Account, die alle drei Fragen beantwortet haben.
create or replace function public.estimation_daily_ranking(p_player_id text default '', p_username text default null, p_code text default null)
returns table(rank int, player_name text, points int, is_me boolean)
language plpgsql stable security definer set search_path='' as $$
declare v_day date := public.estimation_berlin_today(); v_acc uuid;
begin
  v_acc := private.estimation_account(p_username, p_code);
  return query
    select (row_number() over (order by sum(a.points) desc, max(a.created_at)))::int,
           max(a.player_name), sum(a.points)::int, (a.account_id = v_acc)
    from public.estimation_daily_answers a
    where a.day = v_day and a.account_id is not null
      and not exists (select 1 from public.accounts b where b.id = a.account_id and (coalesce(b.ban_leaderboard, false) or coalesce(b.locked, false)))
    group by a.account_id
    having count(*) = 3
    order by sum(a.points) desc, max(a.created_at)
    limit 50;
end $$;

-- Tagesbestenliste nur mit Freunden (und mir): wie die Geo-Daily-Bestenliste. Nur Spieler mit Account, die alle drei Fragen beantwortet haben.
-- Ohne gültige Anmeldung kommt { login: true } zurück (Freunde gibt es nur mit Account).
create or replace function private.estimation_friend_row(p_user uuid, p_rank bigint, p_points int, p_per jsonb, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'points', p_points, 'per', p_per, 'at', p_at, 'me', a.id = p_me)
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

create or replace function public.estimation_daily_friends(p_username text default null, p_code text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_day date := public.estimation_berlin_today(); v_me uuid; v_rows jsonb; v_mine jsonb; v_total int;
begin
  v_me := private.estimation_account(p_username, p_code);
  if v_me is null then
    return pg_catalog.jsonb_build_object('login', true, 'rows', '[]'::jsonb, 'me', null, 'total', 0, 'day', v_day);
  end if;
  with s as (
    select a.account_id as uid, sum(a.points)::int as pts, max(a.created_at) as at, pg_catalog.jsonb_agg(a.points order by a.slot) as per
    from public.estimation_daily_answers a
    where a.day = v_day and a.account_id is not null
      and (a.account_id = v_me or (public._social_are_friends(v_me, a.account_id) and not public._social_is_blocked(v_me, a.account_id)))
    group by a.account_id
    having count(*) = 3
  ), r as (
    select s.*, rank() over (order by s.pts desc) as rnk, row_number() over (order by s.pts desc, s.at, s.uid) as pos
    from s join public.accounts ac on ac.id = s.uid
    where not coalesce(ac.locked, false) and (s.uid = v_me or not coalesce(ac.ban_leaderboard, false))
  )
  select
    (select coalesce(pg_catalog.jsonb_agg(private.estimation_friend_row(r.uid, r.rnk, r.pts, r.per, r.at, v_me) order by r.pos), '[]'::jsonb) from r where r.pos <= 50),
    (select private.estimation_friend_row(r.uid, r.rnk, r.pts, r.per, r.at, v_me) from r where r.uid = v_me),
    (select count(*)::int from r)
  into v_rows, v_mine, v_total;
  return pg_catalog.jsonb_build_object('login', false, 'rows', v_rows, 'me', v_mine, 'total', v_total, 'day', v_day);
end $$;

revoke execute on function private.estimation_friend_row(uuid, bigint, int, jsonb, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.estimation_daily_friends(text, text) from public;
grant execute on function public.estimation_daily_friends(text, text) to anon, authenticated;

-- ── Gegeneinander (Online-Räume) ─────────────────────────────────────────────
create or replace function private.estimation_room_member(p_room uuid, p_player text, p_token uuid, p_need_host boolean default false)
returns public.game_rooms language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room for update;
  if not found or r.game <> 'estimation' then raise exception 'Raum nicht gefunden'; end if;
  if not exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Raumzugriff';
  end if;
  if p_need_host and not exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player and m.is_host) then
    raise exception 'Nur der Host kann das';
  end if;
  update public.game_room_members set last_seen = now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

create or replace function private.estimation_room_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = now() where id = p_room returning version $$;

-- Nächste Frage (nur normaler Pool, nie Daily) oder Endstand.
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

-- Auflösung: Schätzungen + Lösung erst jetzt in den öffentlichen State.
create or replace function private.estimation_room_resolve(p_room uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; q public.estimation_questions; v_round int; v_rows jsonb; v_scores jsonb;
begin
  select * into r from public.game_rooms where id = p_room for update;
  s := r.state;
  if s->>'phase' <> 'guess' then return r.version; end if;
  v_round := (s->>'round')::int;
  select x.* into q from private.estimation_room_rounds rr join public.estimation_questions x on x.id = rr.question_id
    where rr.room_id = p_room and rr.round_no = v_round;
  select coalesce(jsonb_agg(jsonb_build_object('player_id', m.player_id, 'name', m.player_name, 'guess', g.guess,
           'points', public.estimation_points(g.guess, q.answer)) order by public.estimation_points(g.guess, q.answer) desc, m.joined_at), '[]'::jsonb)
    into v_rows
    from public.game_room_members m
    left join private.estimation_room_guesses g on g.room_id = p_room and g.round_no = v_round and g.player_id = m.player_id
    where m.room_id = p_room;
  v_scores := coalesce(s->'scores', '{}'::jsonb);
  select v_scores || coalesce(jsonb_object_agg(e->>'player_id', coalesce((v_scores->>(e->>'player_id'))::int, 0) + (e->>'points')::int), '{}'::jsonb)
    into v_scores from jsonb_array_elements(v_rows) e;
  return private.estimation_room_write(p_room, s || jsonb_build_object(
    'phase', 'result', 'ready', '{}'::jsonb, 'deadline', 0, 'scores', v_scores,
    'result', jsonb_build_object('answer', q.answer, 'unit', q.unit, 'solution', q.solution,
      'assumptions', q.assumptions, 'sources', q.sources, 'guesses', v_rows)));
end $$;

create or replace function public.estimation_room_configure(p_room_id uuid, p_player_id text, p_member_token uuid,
  p_total int, p_endless boolean, p_seconds int) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.estimation_room_member(p_room_id, p_player_id, p_member_token, true);
  if coalesce(r.state->>'phase', 'lobby') <> 'lobby' then raise exception 'Nur in der Lobby änderbar'; end if;
  return private.estimation_room_write(p_room_id, r.state || jsonb_build_object(
    'total', greatest(1, least(50, coalesce(p_total, 8))), 'endless', coalesce(p_endless, false),
    'seconds', case when p_seconds in (0, 30, 60, 90, 120) then p_seconds else 0 end));
end $$;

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

-- Auflösen: nur nach Ablauf der Zeit (kein Überspringen durch den Host); sind alle fertig, löst estimation_room_submit automatisch auf.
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

-- Bereit für die nächste Frage; sind alle bereit, geht es automatisch weiter (kein Host nötig).
create or replace function public.estimation_room_ready(p_room_id uuid, p_player_id text, p_member_token uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; v_ready jsonb; v_all boolean;
begin
  r := private.estimation_room_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' <> 'result' then return r.version; end if;
  v_ready := coalesce(r.state->'ready', '{}'::jsonb) || jsonb_build_object(p_player_id, true);
  perform private.estimation_room_write(p_room_id, r.state || jsonb_build_object('ready', v_ready));
  select bool_and(v_ready ? m.player_id) into v_all from public.game_room_members m where m.room_id = p_room_id;
  if coalesce(v_all, false) then return private.estimation_room_advance(p_room_id); end if;
  return (select version from public.game_rooms where id = p_room_id);
end $$;

-- Host beendet ein Endlos-Spiel nach einer Auflösung.
create or replace function public.estimation_room_finish(p_room_id uuid, p_player_id text, p_member_token uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.estimation_room_member(p_room_id, p_player_id, p_member_token, true);
  if r.state->>'phase' <> 'result' then return r.version; end if;
  return private.estimation_room_write(p_room_id, r.state || jsonb_build_object('phase', 'final', 'ready', '{}'::jsonb));
end $$;

-- Schätzfragen-Räume laufen nur noch über die estimation_room_*-RPCs: der freie
-- State-Schreibzugriff wird für sie gesperrt (sonst ließen sich Schätzungen/Punkte fälschen).
-- Ersetzt die Definition aus 55_game_rooms.sql (gleiche Signatur und Rechte).
create or replace function public.game_room_set_state(p_room_id uuid,p_player_id text,p_member_token uuid,p_expected_version int,p_state jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare v int;
begin
  if not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) then raise exception 'Kein Raumzugriff'; end if;
  if exists(select 1 from public.game_rooms where id=p_room_id and game='estimation') then raise exception 'Schätzfragen-Räume nur über estimation_room_*'; end if;
  update public.game_rooms set state=coalesce(p_state,'{}'),version=version+1,updated_at=now() where id=p_room_id and version=p_expected_version returning version into v;
  if v is null then raise exception 'STATE_CONFLICT'; end if;
  update public.game_room_members set last_seen=now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  return v;
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function
  public.estimation_daily_plan_ahead(), public.estimation_daily_supply(),
  private.estimation_account(text, text), private.estimation_daily_payload(date, text),
  private.estimation_player_key(text, uuid), private.estimation_room_member(uuid, text, uuid, boolean),
  private.estimation_room_write(uuid, jsonb), private.estimation_room_advance(uuid), private.estimation_room_resolve(uuid),
  private.estimation_questions_guard(), private.estimation_now_ms(),
  private.estimation_unit_options(text, numeric), private.estimation_to_base(numeric, text, numeric, text)
  from public, anon, authenticated;
revoke execute on function
  public.estimation_daily_state(text, text, text), public.estimation_daily_answer(text, text, int, numeric, text, text, text),
  public.estimation_daily_ranking(text, text, text),
  public.estimation_room_configure(uuid, text, uuid, int, boolean, int), public.estimation_room_start(uuid, text, uuid),
  public.estimation_room_submit(uuid, text, uuid, numeric, text), public.estimation_room_reveal(uuid, text, uuid),
  public.estimation_room_ready(uuid, text, uuid), public.estimation_room_finish(uuid, text, uuid)
  from public;
grant execute on function
  public.estimation_berlin_today(), public.estimation_points(numeric, numeric),
  public.estimation_daily_state(text, text, text), public.estimation_daily_answer(text, text, int, numeric, text, text, text),
  public.estimation_daily_ranking(text, text, text),
  public.estimation_room_configure(uuid, text, uuid, int, boolean, int), public.estimation_room_start(uuid, text, uuid),
  public.estimation_room_submit(uuid, text, uuid, numeric, text), public.estimation_room_reveal(uuid, text, uuid),
  public.estimation_room_ready(uuid, text, uuid), public.estimation_room_finish(uuid, text, uuid)
  to anon, authenticated;
