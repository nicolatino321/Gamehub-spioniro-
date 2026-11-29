-- Migration 2026-11-29: One in a Million – neuer Fragenkatalog nach docs/OIAM_FRAGEN_SYSTEM.md (supabase/schema/86_one_in_a_million.sql)
-- Idempotent und rein additiv: Spalte oiam_questions.pool (daily|frei), Daily nur aus dem Daily-Pool (jede Frage genau einmal, vorher nirgends gespielt),
-- Seltenheit nur aus Bekanntheitsdaten (oiam_recalc ohne Spielerstatistik, keine tägliche Neuberechnung mehr), Tagesrangliste mit Antworten
-- (oiam_daily_board: neue optionale Parameter p_run/p_secret, Antworten erst nach der eigenen Daily), „Zu ungenau“ für Sammelbegriffe
-- (Tabelle private.oiam_vague, oiam_match/oiam_eval liefern 'vague'; alte Website zeigt dafür „Nichts gefunden“). Daily (ab dem nächsten neuen Tag) und Endlos mit 5 statt 7 Fragen. Alte Website funktioniert weiter.
-- Danach supabase/seed/oiam_questions.sql einspielen, dann Website veröffentlichen.
-- Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- =============================================================================
--  ONE IN A MILLION – seltene, aber richtige Antworten bohren tiefer ins Erdinnere
-- =============================================================================
--  Self-contained & idempotent. Aufrufer: games/one-in-a-million/net.js
--  Braucht: accounts + _social_require_account/_social_are_friends/_social_is_blocked (00/05),
--           private.room_code_issue (63). Fragen/Antworten: supabase/seed/oiam_questions.sql
--           (npm run db:oiam). Doku: ONE_IN_A_MILLION.md.
--
--  Grundsätze
--   • Bewertung nur auf dem Server: Normalisierung (private.oiam_norm = norm() in logic.js), Alias-Abgleich,
--     kontrollierte Ähnlichkeitssuche (Levenshtein mit längenabhängiger Grenze, Mehrdeutiges zählt nicht).
--     Antworten und Aliasse liegen im Schema private und sind für Clients nicht lesbar.
--   • Seltenheit (seit 29.11.2026, docs/OIAM_FRAGEN_SYSTEM.md Abschnitt 4): nur aus Bekanntheitsdaten (Wikipedia-Aufrufe,
--     Google Books Ngram) – Rangplatz innerhalb der Frage → Stufe, gesetzt vom Fragen-Seed. Antworten anderer Spieler
--     fließen nicht ein; sie werden nur noch gezählt (Statistik, Prüfliste).
--   • Stände („Epochen“): private.oiam_recalc legt geänderte Stufen (nach einem neuen Seed) als neue Epoche ab. Jede
--     Partie merkt sich beim Start ihre Epoche → dieselbe Bewertungsgrundlage für alle, bis zum Ende.
--   • Daily-Pool: Fragen mit pool = 'daily' kommen nur in der Daily dran, jede genau einmal; vorher erscheinen sie
--     nirgends (Endlos und Räume nehmen nur pool = 'frei' und Daily-Fragen vergangener Tage).
--   • Räume (2–12 Spieler): Zustand nur über oiam_room_*-RPCs, Antworten bis zur Auflösung verborgen
--     (private.oiam_room_answers), zeitgesteuerte Übergänge idempotent in oiam_room_sync (jeder Client ruft es
--     regelmäßig auf). Wer kurz weg ist, bleibt im Spiel (keine Antwort = 0 m), niemand wird automatisch entfernt.
-- =============================================================================

create schema if not exists private;
do $$ begin create extension if not exists fuzzystrmatch with schema extensions; exception when others then null; end $$;

-- ── Fragen (öffentlich lesbar) ────────────────────────────────────────────────
create table if not exists public.oiam_categories (
  key  text primary key check (key ~ '^[a-z]{2,20}$'),
  name text not null,
  sort int not null default 0
);
create table if not exists public.oiam_questions (
  id           int primary key,
  key          text not null unique,
  cat          text not null references public.oiam_categories(key),
  prompt       text not null check (char_length(prompt) between 5 and 200),
  difficulty   smallint not null default 2 check (difficulty between 1 and 3),   -- 1 leicht (viele Antworten) … 3 schwer
  daily_ok     boolean not null default true,
  answer_count int not null default 0,
  active       boolean not null default true,
  fam          text not null default '',          -- Familie: fast gleiche Antwortmengen → höchstens eine je Partie
  kind         text not null default 'sache'      -- name | sache | kombi | wort
);
alter table public.oiam_questions add column if not exists fam text not null default '';
alter table public.oiam_questions add column if not exists kind text not null default 'sache';
-- Pool (29.11.2026): 'daily' = nur für die Daily (jede Frage genau einmal), 'frei' = Endlos und Räume
alter table public.oiam_questions add column if not exists pool text not null default 'frei';
do $$ begin
  alter table public.oiam_questions add constraint oiam_questions_pool_chk check (pool in ('frei', 'daily'));
exception when duplicate_object then null; end $$;
create index if not exists oiam_questions_cat_idx on public.oiam_questions(cat) where active;
alter table public.oiam_categories enable row level security;
alter table public.oiam_questions enable row level security;
drop policy if exists "oiam categories read" on public.oiam_categories;
create policy "oiam categories read" on public.oiam_categories for select to anon, authenticated using (true);
drop policy if exists "oiam questions read" on public.oiam_questions;
create policy "oiam questions read" on public.oiam_questions for select to anon, authenticated using (active);
revoke all on public.oiam_categories, public.oiam_questions from public, anon, authenticated;
grant select on public.oiam_categories to anon, authenticated;
grant select (id, cat, difficulty, active) on public.oiam_questions to anon, authenticated;   -- Fragetexte erst im Spiel

-- ── Antworten, Aliasse, Statistik (geheim) ───────────────────────────────────
create table if not exists private.oiam_answers (
  id            int primary key,
  question_id   int not null references public.oiam_questions(id) on delete cascade,
  ref           text not null,                 -- Wikidata-ID, poke:<nr> oder list:<name>
  name          text not null,
  pop           real not null default 0,        -- Bekanntheitsindex (log10 Aufrufe + ½·log10 Sitelinks)
  views         int not null default 0,         -- Monatsmittel Aufrufe de.wikipedia
  prior_tier    smallint not null check (prior_tier between 0 and 5),
  tier_override smallint check (tier_override between 0 and 5),   -- redaktionell gesetzt (Prüfliste)
  active        boolean not null default true,
  source        text not null default 'seed' check (source in ('seed', 'review')),
  unique (question_id, ref)
);
create index if not exists oiam_answers_q_idx on private.oiam_answers(question_id) where active;
create table if not exists private.oiam_aliases (
  question_id int not null,
  key         text not null check (key ~ '^[a-z0-9]{1,60}$'),
  answer_id   int not null references private.oiam_answers(id) on delete cascade,
  source      text not null default 'seed' check (source in ('seed', 'review')),
  primary key (question_id, key)
);
create index if not exists oiam_aliases_len_idx on private.oiam_aliases(question_id, (char_length(key)));
-- Kuratierte Fragen (scripts/oiam/kuratiert/, Stand 28.11.2026): Seltenheit je Antwort redaktionell geschätzt
-- (prior_basis = 'redaktion'; Wikidata-/Wortfragen: 'bekanntheit'), je Frage genau eine „One in a Million“-Antwort
-- mit kurzer Begründung (private.oiam_jackpots, erst nach Abschluss der Frage abrufbar) und Quellen. Rein additiv:
-- ältere Fragen ohne Eintrag funktionieren unverändert.
alter table private.oiam_answers add column if not exists prior_basis text not null default 'bekanntheit';
do $$ begin
  alter table private.oiam_answers add constraint oiam_answers_prior_basis_chk check (prior_basis in ('bekanntheit', 'redaktion'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table private.oiam_answers add constraint oiam_answers_id_question_key unique (id, question_id);
exception when duplicate_table or duplicate_object then null; end $$;
create table if not exists private.oiam_jackpots (
  question_id int primary key references public.oiam_questions(id) on delete cascade,
  answer_id   int not null,
  reason      text not null check (char_length(reason) between 10 and 240),
  basis       text not null default 'redaktion' check (basis in ('redaktion', 'spieldaten')),
  foreign key (answer_id, question_id) references private.oiam_answers(id, question_id) on delete cascade   -- Antwort gehört zur Frage
);
create table if not exists private.oiam_sources (
  question_id int not null references public.oiam_questions(id) on delete cascade,
  n           smallint not null,
  label       text not null check (char_length(label) between 3 and 200),
  url         text check (url is null or url ~ '^https://'),
  primary key (question_id, n)
);
-- Sammelbegriffe (29.11.2026, System Regel 5a): Eingaben, die zu mehreren Antworten passen („Spider-Man“, „Borussia“).
-- Sie werden nicht gewertet, sondern mit „Zu ungenau“ beantwortet – nur diese Liste, nie bei falschen Eingaben.
create table if not exists private.oiam_vague (
  question_id int not null references public.oiam_questions(id) on delete cascade,
  key         text not null check (key ~ '^[a-z0-9]{2,60}$'),
  source      text not null default 'seed' check (source in ('seed', 'review')),
  primary key (question_id, key)
);
create table if not exists private.oiam_config (key text primary key, value jsonb not null);
insert into private.oiam_config(key, value) values
  ('meters', '[100, 150, 300, 600, 850, 1000]'::jsonb),   -- Tiefe je Stufe: Naheliegend, Zu clever, Solide, Selten, Tiefgang, One in a Million
  ('epoch', '1'::jsonb),
  ('recalc_at', '0'::jsonb)
on conflict (key) do nothing;
update private.oiam_config set value = '[100, 150, 300, 600, 850, 1000]'::jsonb where key = 'meters' and value = '[100, 250, 450, 650, 850, 1000]'::jsonb;

-- Je Konto zählt die erste gültige Antwort je Frage (Manipulationsschutz: Wiederholen verschiebt nichts)
create table if not exists private.oiam_picks (
  question_id int not null, account_id uuid not null, answer_id int not null, at timestamptz not null default now(),
  primary key (question_id, account_id)
);
create table if not exists private.oiam_counts (question_id int not null, answer_id int not null, n int not null default 0, primary key (question_id, answer_id));
create table if not exists private.oiam_qtotals (question_id int primary key, n int not null default 0);
create table if not exists private.oiam_tiers (answer_id int not null, epoch int not null, tier smallint not null, primary key (answer_id, epoch));
-- Unbekannte Antworten (Prüfliste für die Redaktion) und Einsprüche
create table if not exists private.oiam_unknown (
  question_id int not null, norm text not null, sample text not null, n int not null default 1, appeals int not null default 0,
  status text not null default 'open' check (status in ('open', 'accepted', 'rejected')),
  first_at timestamptz not null default now(), last_at timestamptz not null default now(),
  primary key (question_id, norm)
);

-- ── Daily und Solo-Läufe ──────────────────────────────────────────────────────
create table if not exists private.oiam_daily (day date primary key, questions int[] not null, epoch int not null, created_at timestamptz not null default now());
create table if not exists private.oiam_runs (
  id          uuid primary key default gen_random_uuid(),
  secret      uuid not null default gen_random_uuid(),
  account_id  uuid,
  mode        text not null check (mode in ('daily', 'unlimited')),
  day         date,
  settings    jsonb not null default '{}'::jsonb,
  questions   int[] not null,
  epoch       int not null,
  idx         int not null default 0,
  q_opened    bigint,                           -- Serverzeit (ms), zu der die aktuelle Frage geöffnet wurde
  time_s      int not null default 30,
  depth       int not null default 0,
  results     jsonb not null default '[]'::jsonb,
  status      text not null default 'active' check (status in ('active', 'done')),
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  tries       int not null default 0,               -- Versuche zur aktuellen Frage (ungültige zählen, beenden aber nichts)
  last_raw    text not null default ''              -- letzter Versuch (wird bei Zeitablauf angezeigt)
);
alter table private.oiam_runs add column if not exists tries int not null default 0;
alter table private.oiam_runs add column if not exists last_raw text not null default '';
create unique index if not exists oiam_runs_daily_uidx on private.oiam_runs(account_id, day) where mode = 'daily' and account_id is not null;
create index if not exists oiam_runs_day_idx on private.oiam_runs(day, depth desc) where mode = 'daily' and status = 'done';
create table if not exists private.oiam_players (
  account_id     uuid primary key,
  best_daily     int not null default 0,
  best_unlimited int not null default 0,
  best_by_count  jsonb not null default '{}'::jsonb,
  games          int not null default 0,
  correct        int not null default 0,
  oiam           int not null default 0,
  recent         int[] not null default '{}',
  updated_at     timestamptz not null default now()
);

-- ── Räume ─────────────────────────────────────────────────────────────────────
create table if not exists public.oiam_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  state      jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  is_public  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists oiam_rooms_updated_idx on public.oiam_rooms(updated_at);
create table if not exists public.oiam_members (
  room_id      uuid not null references public.oiam_rooms(id) on delete cascade,
  account_id   uuid not null,
  player_name  text not null check (char_length(player_name) between 1 and 24),
  avatar       text check (avatar is null or char_length(avatar) <= 80),
  color        smallint not null default 0 check (color between 0 and 11),
  member_token uuid not null default gen_random_uuid(),
  joined_at    timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  primary key (room_id, account_id)
);
create index if not exists oiam_members_token_idx on public.oiam_members(member_token);
create table if not exists private.oiam_room_plan (room_id uuid not null references public.oiam_rooms(id) on delete cascade, round_no int not null, question_id int not null, primary key (room_id, round_no));
create table if not exists private.oiam_room_answers (
  room_id uuid not null references public.oiam_rooms(id) on delete cascade, round_no int not null, account_id uuid not null,
  result jsonb not null, at timestamptz not null default now(),
  primary key (room_id, round_no, account_id)
);
-- Versuche je Runde und Spieler (Begrenzung, letzter Versuch für die Anzeige bei Zeitablauf)
create table if not exists private.oiam_room_tries (
  room_id uuid not null references public.oiam_rooms(id) on delete cascade, round_no int not null, account_id uuid not null,
  n int not null default 0, last_raw text not null default '',
  primary key (room_id, round_no, account_id)
);
-- Räume: Zustand lesbar (Realtime-Weckruf), Schreiben nur per RPC. Mitglieder (Token) gar nicht direkt lesbar.
alter table public.oiam_rooms enable row level security;
alter table public.oiam_members enable row level security;
drop policy if exists "oiam rooms read" on public.oiam_rooms;
create policy "oiam rooms read" on public.oiam_rooms for select to anon, authenticated using (true);
revoke all on public.oiam_rooms, public.oiam_members from public, anon, authenticated;
grant select (id, code, state, version, updated_at) on public.oiam_rooms to anon, authenticated;
do $$ begin
  alter publication supabase_realtime add table public.oiam_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;
revoke all on private.oiam_answers, private.oiam_aliases, private.oiam_config, private.oiam_picks, private.oiam_counts, private.oiam_qtotals,
  private.oiam_tiers, private.oiam_unknown, private.oiam_daily, private.oiam_runs, private.oiam_players, private.oiam_room_plan,
  private.oiam_room_answers, private.oiam_room_tries, private.oiam_jackpots, private.oiam_sources, private.oiam_vague from public, anon, authenticated;

-- Frühere Fassungen (andere Parameterlisten) entfernen, damit keine Überladungen zurückbleiben
drop function if exists private.oiam_eval(int, text, int);
drop function if exists private.oiam_pick_questions(jsonb, int, int[]);
drop function if exists public.oiam_run_answer(uuid, uuid, int, text);
drop function if exists public.oiam_room_answer(uuid, uuid, int, text);
drop function if exists public.oiam_room_list();

-- ── Normalisierung und Abgleich (= games/one-in-a-million/logic.js) ──────────
create or replace function private.oiam_norm(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare s text := left(coalesce(p, ''), 120);
begin
  s := replace(replace(s, 'ß', 'ss'), 'ẞ', 'ss');
  s := replace(replace(s, 'Æ', 'ae'), 'æ', 'ae');
  s := replace(replace(s, 'Œ', 'oe'), 'œ', 'oe');
  s := translate(s,
    'ÄÖÜäöüÀÁÂÃÅĀĂĄàáâãåāăąÇĆČçćčĎĐďđÈÉÊËĒĖĘĚèéêëēėęěĞğÌÍÎÏĪĮİìíîïīįıŁĽĹłľĺÑŃŇñńňÒÓÔÕØŌŐòóôõøōőŔŘŕřŚŠŞȘśšşșŤŢȚťţțÙÚÛŮŪŰŲùúûůūűųÝŸýÿŹŽŻźžż',
    'AOUaouAAAAAAAAaaaaaaaaCCCcccDDddEEEEEEEEeeeeeeeeGgIIIIIIIiiiiiiiLLLlllNNNnnnOOOOOOOoooooooRRrrSSSSssssTTTtttUUUUUUUuuuuuuuYYyyZZZzzz');
  s := translate(s, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
  s := regexp_replace(s, '[\t\n\v\f\r   -​  　]+', ' ', 'g');
  s := btrim(s, ' ');
  s := regexp_replace(s, '^(der|die|das|the|la|le|les|el|il|los|las) +', '');
  return regexp_replace(s, '[^a-z0-9]', '', 'g');
end $$;

create or replace function private.oiam_norm_alt(p text) returns text
language sql immutable set search_path = '' as $$ select replace(replace(replace(p, 'ae', 'a'), 'oe', 'o'), 'ue', 'u') $$;

-- Erlaubter Abstand für einen Rechtschreibvorschlag (= fuzzyMax in logic.js); kurze Eingaben bekommen keinen Vorschlag
create or replace function private.oiam_fuzzy_max(p_len int) returns int
language sql immutable set search_path = '' as $$ select case when p_len <= 3 then 0 when p_len <= 6 then 1 when p_len <= 10 then 2 else 3 end $$;

-- Abstand mit Vertauschung zweier Nachbarbuchstaben („Optimal String Alignment“, = dist in logic.js), mit Obergrenze
create or replace function private.oiam_dist(a text, b text, mx int) returns int
language plpgsql immutable set search_path = '' as $$
declare la int := char_length(a); lb int := char_length(b); pp int[]; prev int[]; cur int[]; i int; j int; c int; rowmin int;
begin
  if a = b then return 0; end if;
  if abs(la - lb) > mx then return mx + 1; end if;
  if la = 0 then return least(lb, mx + 1); end if;
  if lb = 0 then return least(la, mx + 1); end if;
  prev := array(select generate_series(0, lb));
  for i in 1..la loop
    cur := array[i]; rowmin := i;
    for j in 1..lb loop
      c := least(prev[j + 1] + 1, cur[j] + 1, prev[j] + case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end);
      if i > 1 and j > 1 and substr(a, i, 1) = substr(b, j - 1, 1) and substr(a, i - 1, 1) = substr(b, j, 1) then c := least(c, pp[j - 1] + 1); end if;
      cur := cur || c;
      if c < rowmin then rowmin := c; end if;
    end loop;
    if rowmin > mx then return mx + 1; end if;
    pp := prev; prev := cur;
  end loop;
  return least(prev[lb + 1], mx + 1);
end $$;

-- Levenshtein mit Obergrenze: fuzzystrmatch, sonst eigene Umsetzung (gleiches Ergebnis für Abstände ≤ Grenze)
create or replace function private.oiam_lev_plain(a text, b text, mx int) returns int
language plpgsql immutable set search_path = '' as $$
declare la int := char_length(a); lb int := char_length(b); prev int[]; cur int[]; i int; j int; c int; rowmin int;
begin
  if a = b then return 0; end if;
  if abs(la - lb) > mx then return mx + 1; end if;
  if la = 0 then return least(lb, mx + 1); end if;
  if lb = 0 then return least(la, mx + 1); end if;
  prev := array(select generate_series(0, lb));
  for i in 1..la loop
    cur := array[i]; rowmin := i;
    for j in 1..lb loop
      c := least(prev[j + 1] + 1, cur[j] + 1, prev[j] + case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end);
      cur := cur || c;
      if c < rowmin then rowmin := c; end if;
    end loop;
    if rowmin > mx then return mx + 1; end if;
    prev := cur;
  end loop;
  return least(prev[lb + 1], mx + 1);
end $$;
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'extensions' and p.proname = 'levenshtein_less_equal') then
    execute $f$create or replace function private.oiam_lev(a text, b text, mx int) returns int language sql immutable set search_path = '' as
      $b$ select least(extensions.levenshtein_less_equal(a, b, mx), mx + 1) $b$ $f$;
  else
    execute $f$create or replace function private.oiam_lev(a text, b text, mx int) returns int language sql immutable set search_path = '' as
      $b$ select private.oiam_lev_plain(a, b, mx) $b$ $f$;
  end if;
end $$;

-- Abgleich: exakt → Umlaut-Umschreibung → Vorschlag („Meinst du …?“, = matchAnswer in logic.js).
-- Ein Vorschlag wird nie automatisch gewertet; ab Abstand 2 muss der erste Buchstabe stimmen; gleich nahe Kandidaten →
-- die bekannteste Antwort. Vorauswahl über levenshtein_less_equal (C), genauer Abstand mit Vertauschung nur für wenige.
create or replace function private.oiam_match(p_question int, p_input text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare n text := private.oiam_norm(p_input); alt text; mx int; aid int; best int;
begin
  if n = '' then return jsonb_build_object('id', null, 'how', 'empty', 'norm', n); end if;
  select al.answer_id into aid from private.oiam_aliases al join private.oiam_answers a on a.id = al.answer_id and a.active
    where al.question_id = p_question and al.key = n;
  if aid is not null then return jsonb_build_object('id', aid, 'how', 'exact', 'dist', 0, 'norm', n); end if;
  alt := private.oiam_norm_alt(n);
  if alt <> n then
    select al.answer_id into aid from private.oiam_aliases al join private.oiam_answers a on a.id = al.answer_id and a.active
      where al.question_id = p_question and al.key = alt;
    if aid is not null then return jsonb_build_object('id', aid, 'how', 'alt', 'dist', 0, 'norm', n); end if;
  end if;
  -- Sammelbegriff (passt zu mehreren Antworten) → „Zu ungenau“, nicht gewertet; vor der Tippfehler-Suche
  if exists (select 1 from private.oiam_vague v where v.question_id = p_question and v.key in (n, alt)) then
    return jsonb_build_object('id', null, 'how', 'vague', 'norm', n);
  end if;
  mx := private.oiam_fuzzy_max(char_length(n));
  if mx = 0 then return jsonb_build_object('id', null, 'how', 'none', 'norm', n); end if;
  with pre as materialized (
    select al.answer_id, al.key from private.oiam_aliases al
    where al.question_id = p_question and char_length(al.key) >= 4
      and char_length(al.key) between char_length(n) - mx and char_length(n) + mx
      and private.oiam_lev(n, al.key, mx + 1) <= mx + 1
  ), c as materialized (
    select pre.answer_id, a.pop, private.oiam_dist(n, pre.key, mx) as d, left(pre.key, 1) = left(n, 1) as same1
    from pre join private.oiam_answers a on a.id = pre.answer_id and a.active
  )
  select c.answer_id, c.d into aid, best from c
    where c.d <= mx and (c.d <= 1 or c.same1)
    order by c.d, c.pop desc, c.answer_id limit 1;
  if aid is null then return jsonb_build_object('id', null, 'how', 'none', 'norm', n); end if;
  return jsonb_build_object('id', aid, 'how', 'suggest', 'dist', best, 'norm', n);
end $$;

-- ── Seltenheitsmodell (= priorTier/shareTier/blendTier in logic.js) ──────────
-- Stufen: 0 Naheliegend · 1 Zu clever · 2 Solide · 3 Selten · 4 Tiefgang · 5 One in a Million.
-- Seltenheitsachse ohne „Zu clever“: Rang 0…4 ↔ Stufe 0, 2, 3, 4, 5.
create or replace function private.oiam_tier_rank(p_tier int) returns int
language sql immutable set search_path = '' as $$ select case when p_tier <= 1 then 0 else p_tier - 1 end $$;
create or replace function private.oiam_rank_tier(p_rank int) returns smallint
language sql immutable set search_path = '' as $$ select (case when p_rank <= 0 then 0 else least(p_rank, 4) + 1 end)::smallint $$;
-- Beobachteter Anteil → Stufe (Spieldesign-Schwellen: ≥ 8 % / 2,5 % / 0,8 % / 0,2 %)
create or replace function private.oiam_share_tier(p_count int, p_total int) returns int
language plpgsql immutable set search_path = '' as $$
declare s numeric;
begin
  if p_total <= 0 then return 5; end if;
  s := p_count::numeric / p_total;
  return case when s >= 0.08 then 0 when s >= 0.025 then 2 when s >= 0.008 then 3 when s >= 0.002 then 4 else 5 end;
end $$;
-- Mischung Vorab/Statistik. „Zu clever“: vorab als selten eingeschätzt, tatsächlich aber oft genannt (ab 60 Antworten).
-- Seit 29.11.2026 NICHT mehr in der Bewertung benutzt (Seltenheit nur aus Bekanntheitsdaten); bleibt für Auswertungen.
create or replace function private.oiam_blend_tier(p_prior int, p_count int, p_total int) returns smallint
language plpgsql immutable set search_path = '' as $$
declare lam numeric; v numeric; seen int;
begin
  if p_total <= 0 then return p_prior; end if;
  seen := private.oiam_share_tier(p_count, p_total);
  if p_total >= 60 and private.oiam_tier_rank(p_prior) >= 2 and private.oiam_tier_rank(seen) <= 1 then return 1; end if;
  lam := p_total::numeric / (p_total + 150);
  v := (1 - lam) * private.oiam_tier_rank(p_prior) + lam * private.oiam_tier_rank(seen);
  return private.oiam_rank_tier(greatest(0, least(4, round(v + 0.000000001)))::int);
end $$;
create or replace function private.oiam_epoch() returns int
language sql stable security definer set search_path = '' as $$ select coalesce((select (value #>> '{}')::int from private.oiam_config where key = 'epoch'), 1) $$;
create or replace function private.oiam_meters(p_tier int) returns int
language sql stable security definer set search_path = '' as $$
  select case when p_tier between 0 and 5 then coalesce((select (value ->> p_tier)::int from private.oiam_config where key = 'meters'), 0) else 0 end $$;
-- Stufe einer Antwort zum Stand p_epoch (neuester Eintrag ≤ Epoche)
create or replace function private.oiam_tier_at(p_answer int, p_epoch int) returns smallint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select t.tier from private.oiam_tiers t where t.answer_id = p_answer and t.epoch <= p_epoch order by t.epoch desc limit 1),
    (select coalesce(a.tier_override, a.prior_tier) from private.oiam_answers a where a.id = p_answer)) $$;

-- Neuberechnung: geänderte Stufen als neue Epoche. Laufende Partien behalten ihre Epoche. Stufe = redaktionelle
-- Korrektur oder Vorab-Stufe aus den Bekanntheitsdaten – keine Spielerstatistik (seit 29.11.2026). Läuft nur noch nach
-- einem Fragen-Seed (private.oiam_seed_tiers), nicht mehr täglich.
create or replace function private.oiam_recalc() returns int
language plpgsql security definer set search_path = '' as $$
declare e int := private.oiam_epoch(); n int;
begin
  insert into private.oiam_tiers(answer_id, epoch, tier)
  select x.id, e + 1, x.nt from (
    select a.id, coalesce(a.tier_override, a.prior_tier) as nt,
           (select tt.tier from private.oiam_tiers tt where tt.answer_id = a.id and tt.epoch <= e order by tt.epoch desc limit 1) as ot
    from private.oiam_answers a
    where a.active) x
  where x.ot is distinct from x.nt;
  get diagnostics n = row_count;
  if n > 0 then update private.oiam_config set value = to_jsonb(e + 1) where key = 'epoch'; end if;
  update private.oiam_config set value = to_jsonb((extract(epoch from now()) * 1000)::bigint) where key = 'recalc_at';
  return n;
end $$;
create or replace function private.oiam_seed_tiers() returns int
language sql security definer set search_path = '' as $$ select private.oiam_recalc() $$;

create or replace function private.oiam_ms() returns bigint language sql volatile set search_path = '' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;
create or replace function private.oiam_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Berlin')::date $$;

-- Antwortversuch bewerten (zum Stand p_epoch). Ergebnis st:
--   'ok'      gültig → gewertet (exakt, Umlaut-Umschreibung oder bestätigter Vorschlag)
--   'suggest' ähnlich einer gültigen Antwort → Vorschlag 'name', nichts gewertet; erneutes Absenden mit p_confirm wertet ihn
--   'vague'   Sammelbegriff, passt zu mehreren Antworten („Zu ungenau“), nichts gewertet, nicht in der Prüfliste
--   'wrong'   unbekannt (landet in der Prüfliste) · 'empty' leer
create or replace function private.oiam_eval(p_question int, p_input text, p_epoch int, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare raw text := left(btrim(coalesce(p_input, '')), 60); m jsonb; a private.oiam_answers; t int;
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

-- Statistik: erste gültige Antwort eines Kontos je Frage
create or replace function private.oiam_pick(p_question int, p_account uuid, p_answer int) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_account is null or p_answer is null then return; end if;
  insert into private.oiam_picks(question_id, account_id, answer_id) values (p_question, p_account, p_answer) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return; end if;
  insert into private.oiam_counts(question_id, answer_id, n) values (p_question, p_answer, 1)
    on conflict (question_id, answer_id) do update set n = private.oiam_counts.n + 1;
  insert into private.oiam_qtotals(question_id, n) values (p_question, 1)
    on conflict (question_id) do update set n = private.oiam_qtotals.n + 1;
end $$;

-- Beispiele für den Ergebnisbildschirm (zum Stand p_epoch): zwei naheliegende und drei seltene (Tiefgang/One in a Million),
-- die jeweils bekanntesten. Erst nach der Partie abrufbar.
create or replace function private.oiam_examples(p_question int, p_epoch int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', y.name, 'tier', y.t) order by y.g, y.pop desc), '[]'::jsonb) from (
    (select x.name, x.pop, x.t, 0 as g from (
      select a.name, a.pop, private.oiam_tier_at(a.id, p_epoch) as t from private.oiam_answers a
      where a.question_id = p_question and a.active order by a.pop desc, a.id limit 12) x
     where x.t = 0 order by x.pop desc limit 2)
    union all
    (select x.name, x.pop, x.t, 1 as g from (
      select a.name, a.pop, private.oiam_tier_at(a.id, p_epoch) as t from private.oiam_answers a
      where a.question_id = p_question and a.active and a.prior_tier >= 3
      order by a.pop desc, a.id limit 80) x
     where x.t >= 4 order by x.pop desc limit 3)) y $$;

-- „One in a Million aufdecken“: die One-in-a-Million-Antwort einer Frage mit Begründung (zum Stand p_epoch). Aufrufer
-- prüfen, dass die Partie beendet ist – vorher verlässt die Antwort den Server nicht.
--   basis 'redaktion'   Antwort und Begründung redaktionell gewählt (private.oiam_jackpots; seit 28.11.2026 jede Frage).
--                       tier_basis: Seltenheit der Antwort redaktionell geschätzt ('redaktion') oder aus Bekanntheitsdaten.
--   basis 'automatisch' Rückfallebene für eine Frage ohne Eintrag: die bekannteste Antwort, die zum Stand der Partie
--                       die höchste Stufe hat (Bekanntheitsdaten + Spielerstatistik), ohne Erklärung
create or replace function private.oiam_jackpot(p_question int, p_epoch int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare j private.oiam_jackpots; a private.oiam_answers; aid int; nm text;
begin
  select * into j from private.oiam_jackpots where question_id = p_question;
  if j.question_id is not null then
    select * into a from private.oiam_answers where id = j.answer_id and question_id = p_question;
    if a.id is not null then
      return jsonb_build_object('name', a.name, 'reason', j.reason, 'basis', j.basis, 'tier_basis', a.prior_basis,
        'tier', private.oiam_tier_at(a.id, p_epoch));
    end if;
  end if;
  select x.id, x.name into aid, nm from (
    select aa.id, aa.name, aa.pop, private.oiam_tier_at(aa.id, p_epoch) as t from private.oiam_answers aa
    where aa.question_id = p_question and aa.active and aa.prior_tier >= 4 order by aa.pop desc, aa.id limit 200) x
  where x.t = 5 order by x.pop desc, x.id limit 1;
  if aid is null then return null; end if;
  return jsonb_build_object('name', nm, 'basis', 'automatisch', 'tier', 5);   -- ohne Erklärung
end $$;

-- ── Partie zusammenstellen ────────────────────────────────────────────────────
-- Nicht einfach zufällig: Kandidaten in (gesäter) Zufallsreihenfolge, dann je Position die erste Frage, die alle Regeln
-- erfüllt. Regeln (Stufe 0 = alle, jede weitere Stufe lockert eine Regel, falls sonst nichts mehr passt):
--   • jede Familie höchstens einmal je Partie (fast gleiche Antwortmengen, z. B. „Land in Europa“/„Land in Asien“)
--   • je Themenbereich höchstens eine Frage (Wörter: zwei; ab 11 Fragen je eine mehr), nie zwei Fragen desselben
--     Bereichs oder zwei Wortfragen direkt hintereinander
--   • keine Familie aus den zuletzt gespielten Fragen (p_avoid, neueste zuerst: Familien der letzten 14 Fragen)
--   • keine kürzlich gespielte Frage (ganz p_avoid)
-- Stufe 1 erlaubt kürzlich gespielte Familien, Stufe 2 kürzlich gespielte Fragen, Stufe 3 einen Bereich mehr, Stufe 4 alles.
-- Pool (gilt auf jeder Stufe): 'daily' = nur Daily-Fragen, die noch nie in einer Daily vorkamen; 'frei' = freie Fragen
-- und Daily-Fragen, deren Tag vorbei ist (vorher erscheint eine Daily-Frage nirgends).
drop function if exists private.oiam_compose(int, int[], text);
create or replace function private.oiam_compose(p_n int, p_avoid int[], p_seed text, p_pool text default 'frei') returns int[]
language plpgsql volatile security definer set search_path = '' as $$
declare
  avoid int[] := coalesce(p_avoid, '{}'); recent_fams text[]; used_fams text[] := '{}'; qs int[] := '{}';
  cat_n jsonb := '{}'::jsonb; prev_cat text := ''; prev_kind text := ''; lvl int; cap int; pick record; pos int;
  seed text := coalesce(p_seed, random()::text); daily_used int[]; daily_past int[]; today date := private.oiam_today();
begin
  select coalesce(array_agg(distinct u.q), '{}') into daily_used from private.oiam_daily d, unnest(d.questions) u(q);
  select coalesce(array_agg(distinct u.q), '{}') into daily_past from private.oiam_daily d, unnest(d.questions) u(q) where d.day < today;
  select coalesce(array_agg(distinct q.fam), '{}') into recent_fams from public.oiam_questions q where q.id = any(avoid[1:14]) and q.fam <> '';
  for pos in 1..p_n loop
    pick := null;
    for lvl in 0..4 loop
      cap := case when p_n > 10 then 2 else 1 end + case when lvl >= 3 then 1 else 0 end;
      select c.id, c.cat, c.fam, c.kind into pick from public.oiam_questions c
      where c.active and c.answer_count >= 10 and not (c.id = any(qs))
        and (case when p_pool = 'daily' then c.pool = 'daily' and not (c.id = any(daily_used))
                  else c.pool = 'frei' or c.id = any(daily_past) end)
        and (lvl >= 4 or not (c.fam = any(used_fams)))
        and (lvl >= 1 or not (c.fam = any(recent_fams)))
        and (lvl >= 2 or not (c.id = any(avoid)))
        and (lvl >= 4 or coalesce((cat_n->>c.cat)::int, 0) < cap + case when c.cat = 'sprache' then 1 else 0 end)
        and (lvl >= 4 or (c.cat <> prev_cat and not (c.kind = 'wort' and prev_kind = 'wort')))
      order by md5(seed || ':' || c.id) limit 1;
      exit when pick.id is not null;
    end loop;
    exit when pick.id is null;
    qs := qs || pick.id;
    used_fams := used_fams || pick.fam;
    cat_n := jsonb_set(cat_n, array[pick.cat], to_jsonb(coalesce((cat_n->>pick.cat)::int, 0) + 1), true);
    prev_cat := pick.cat; prev_kind := pick.kind;
  end loop;
  return qs;
end $$;

-- ── Daily ─────────────────────────────────────────────────────────────────────
-- 5 Fragen (seit 29.11.2026, vorher 7), für alle gleich, einmal je Tag festgelegt: aus dem Daily-Pool, jede Frage genau einmal und vorher nirgends
-- gespielt; keine Familie von gestern. Ist der Pool erschöpft, wird mit freien Fragen aufgefüllt (keine der letzten
-- 60 Tage). Keine Neuberechnung der Seltenheit mehr beim ersten Abruf (Stufen ändern sich nur mit einem neuen Seed).
create or replace function private.oiam_daily_for(p_day date) returns private.oiam_daily
language plpgsql security definer set search_path = '' as $$
declare d private.oiam_daily; qs int[]; recent int[]; n int;
begin
  select * into d from private.oiam_daily where day = p_day;
  if d.day is not null then return d; end if;
  select coalesce(array_agg(x.q order by x.day desc, x.o), '{}') into recent
    from (select dd.day, u.q, u.o from private.oiam_daily dd, unnest(dd.questions) with ordinality u(q, o) where dd.day between p_day - 60 and p_day - 1) x;
  qs := private.oiam_compose(5, recent, 'daily:' || p_day::text, 'daily');
  n := coalesce(array_length(qs, 1), 0);
  if n < 5 then qs := qs || private.oiam_compose(5 - n, recent || qs, 'daily:' || p_day::text, 'frei'); end if;
  if coalesce(array_length(qs, 1), 0) < 1 then raise exception 'Noch keine Fragen eingespielt.'; end if;
  insert into private.oiam_daily(day, questions, epoch) values (p_day, qs, private.oiam_epoch()) on conflict (day) do nothing;
  select * into d from private.oiam_daily where day = p_day;
  return d;
end $$;

-- ── Solo-Läufe ────────────────────────────────────────────────────────────────
-- 25 Sekunden je Frage; Endlos und Daily je 5 Fragen (seit 29.11.2026, vorher 7).
create or replace function private.oiam_settings(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select '{"count":5,"time":25}'::jsonb $$;
-- Zuletzt gespielte Fragen von Gästen (aus dem Browser, nur Zahlen, höchstens 60) – neueste zuerst
create or replace function private.oiam_client_recent(p jsonb) returns int[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x.v::int order by x.o), '{}') from jsonb_array_elements_text(case when jsonb_typeof(p->'recent') = 'array' then p->'recent' else '[]'::jsonb end)
    with ordinality x(v, o) where x.v ~ '^[0-9]{1,9}$' and x.o <= 60 $$;

create or replace function private.oiam_run_json(r private.oiam_runs, p_with_secret boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q public.oiam_questions; total int := coalesce(array_length(r.questions, 1), 0); cur jsonb := null; ex jsonb := '[]'::jsonb; i int;
begin
  if r.status = 'active' and r.q_opened is not null and r.idx < total then
    select * into q from public.oiam_questions where id = r.questions[r.idx + 1];
    cur := jsonb_build_object('id', q.id, 'prompt', q.prompt, 'cat', q.cat, 'opened', r.q_opened, 'deadline', r.q_opened + r.time_s * 1000);
  end if;
  if r.status = 'done' then
    for i in 1..total loop
      ex := ex || jsonb_build_array(private.oiam_examples(r.questions[i], r.epoch));
    end loop;
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'secret', case when p_with_secret then r.secret end, 'mode', r.mode, 'day', r.day, 'settings', r.settings,
    'total', total, 'idx', r.idx, 'depth', r.depth, 'status', r.status, 'time', r.time_s, 'q', cur,
    'results', r.results, 'examples', case when r.status = 'done' then ex end, 'now', private.oiam_ms(),
    'ranked', r.mode = 'daily' and r.account_id is not null));
end $$;

-- Abgelaufene Frage als „Zeit abgelaufen“ werten (Tab geschlossen, Neuladen nach der Frist …)
create or replace function private.oiam_run_expire(r private.oiam_runs) returns private.oiam_runs
language plpgsql security definer set search_path = '' as $$
declare q public.oiam_questions;
begin
  while r.status = 'active' and r.q_opened is not null and private.oiam_ms() > r.q_opened + r.time_s * 1000 + 1500 loop
    select * into q from public.oiam_questions where id = r.questions[r.idx + 1];
    r := private.oiam_run_record(r, jsonb_build_object('raw', r.last_raw, 'name', null, 'aid', null, 'tier', -1, 'm', 0, 'st', 'timeout'));
  end loop;
  return r;
end $$;

-- Ergebnis eintragen, nächste Frage (noch nicht geöffnet), am Ende abschließen
create or replace function private.oiam_run_record(r private.oiam_runs, res jsonb) returns private.oiam_runs
language plpgsql security definer set search_path = '' as $$
declare q public.oiam_questions; total int := array_length(r.questions, 1); d0 int := r.depth; ok int; om int; p private.oiam_players;
begin
  select * into q from public.oiam_questions where id = r.questions[r.idx + 1];
  res := res || jsonb_build_object('i', r.idx, 'q', q.id, 'prompt', q.prompt, 'cat', q.cat, 'd0', d0, 'd1', d0 + coalesce((res->>'m')::int, 0));
  if res->>'st' = 'ok' then perform private.oiam_pick(q.id, r.account_id, (res->>'aid')::int); end if;
  update private.oiam_runs set results = results || jsonb_build_array(res - 'aid'), depth = depth + coalesce((res->>'m')::int, 0),
    idx = idx + 1, q_opened = null, tries = 0, last_raw = '',
    status = case when idx + 1 >= total then 'done' else 'active' end,
    finished_at = case when idx + 1 >= total then now() end
  where id = r.id returning * into r;
  if r.status = 'done' and r.account_id is not null then
    select count(*) filter (where x->>'st' = 'ok'), count(*) filter (where (x->>'tier')::int = 5) into ok, om from jsonb_array_elements(r.results) x;
    insert into private.oiam_players(account_id) values (r.account_id) on conflict do nothing;
    update private.oiam_players set games = games + 1, correct = correct + ok, oiam = oiam + om,
      best_daily = case when r.mode = 'daily' then greatest(best_daily, r.depth) else best_daily end,
      best_unlimited = case when r.mode = 'unlimited' then greatest(best_unlimited, r.depth) else best_unlimited end,
      best_by_count = case when r.mode = 'unlimited' then jsonb_set(best_by_count, array[total::text],
        to_jsonb(greatest(coalesce((best_by_count->>total::text)::int, 0), r.depth))) else best_by_count end,
      recent = (r.questions || recent)[1:150], updated_at = now()
    where account_id = r.account_id;
  end if;
  return r;
end $$;

create or replace function private.oiam_account(p_username text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  if p_username is null or btrim(p_username) = '' then return null; end if;
  me := public._social_require_account(p_username, p_code);
  return me.id;
end $$;

create or replace function private.oiam_run_get(p_run uuid, p_secret uuid) returns private.oiam_runs
language plpgsql security definer set search_path = '' as $$
declare r private.oiam_runs;
begin
  select * into r from private.oiam_runs where id = p_run and secret = p_secret for update;
  if r.id is null then raise exception 'Spiel nicht gefunden.'; end if;
  return r;
end $$;

-- ── Öffentliche RPCs: Solo ────────────────────────────────────────────────────
-- Überblick: Kategorien (mit Anzahl), Meter je Stufe, Daily-Status, persönliche Rekorde, Serverzeit
create or replace function public.oiam_meta(p_username text default null, p_code text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid; pl private.oiam_players; dr private.oiam_runs; today date := private.oiam_today();
begin
  me := private.oiam_account(p_username, p_code);
  if me is not null then
    select * into pl from private.oiam_players where account_id = me;
    select * into dr from private.oiam_runs where account_id = me and mode = 'daily' and day = today;
  end if;
  return jsonb_build_object(
    'now', private.oiam_ms(), 'day', today,
    'next', (extract(epoch from ((today + 1)::timestamp at time zone 'Europe/Berlin')) * 1000)::bigint,
    'meters', (select value from private.oiam_config where key = 'meters'),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'n',
        (select count(*) from public.oiam_questions q where q.cat = c.key and q.active)) order by c.sort), '[]'::jsonb) from public.oiam_categories c),
    'questions', (select count(*) from public.oiam_questions where active),
    'best', case when me is null then null else jsonb_build_object('daily', coalesce(pl.best_daily, 0), 'unlimited', coalesce(pl.best_unlimited, 0),
        'byCount', coalesce(pl.best_by_count, '{}'::jsonb), 'games', coalesce(pl.games, 0), 'oiam', coalesce(pl.oiam, 0)) end,
    'daily', case when dr.id is null then null else jsonb_build_object('id', dr.id, 'secret', dr.secret, 'status', dr.status, 'depth', dr.depth, 'idx', dr.idx, 'total', coalesce(array_length(dr.questions, 1), 5)) end);
end $$;

-- Neues Spiel. Daily mit Konto: genau ein gewerteter Versuch (bestehender Lauf wird fortgesetzt).
create or replace function public.oiam_run_start(p_username text, p_code text, p_mode text, p_settings jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid; r private.oiam_runs; d private.oiam_daily; s jsonb; qs int[]; avoid int[];
begin
  me := private.oiam_account(p_username, p_code);
  delete from private.oiam_runs where account_id is null and created_at < now() - interval '2 days';
  if p_mode = 'daily' then
    d := private.oiam_daily_for(private.oiam_today());
    if me is not null then
      select * into r from private.oiam_runs where account_id = me and mode = 'daily' and day = d.day;
      if r.id is not null then return private.oiam_run_json(r, true); end if;
    end if;
    insert into private.oiam_runs(account_id, mode, day, settings, questions, epoch, time_s)
      values (me, 'daily', d.day, private.oiam_settings(null), d.questions, d.epoch, 25)
      on conflict do nothing returning * into r;
    if r.id is null then select * into r from private.oiam_runs where account_id = me and mode = 'daily' and day = d.day; end if;
    return private.oiam_run_json(r, true);
  elsif p_mode = 'unlimited' then
    s := private.oiam_settings(p_settings);
    if me is not null then select recent into avoid from private.oiam_players where account_id = me; end if;
    avoid := coalesce(avoid, '{}') || private.oiam_client_recent(p_settings);
    qs := private.oiam_compose((s->>'count')::int, avoid, null);
    if coalesce(array_length(qs, 1), 0) < 1 then raise exception 'Keine passenden Fragen gefunden.'; end if;
    s := jsonb_set(s, '{count}', to_jsonb(array_length(qs, 1)));
    insert into private.oiam_runs(account_id, mode, settings, questions, epoch, time_s)
      values (me, 'unlimited', s, qs, private.oiam_epoch(), (s->>'time')::int) returning * into r;
    return private.oiam_run_json(r, true);
  end if;
  raise exception 'Unbekannter Modus.';
end $$;

-- Zustand abrufen; p_open = true öffnet die aktuelle Frage: Fragetext sofort, Uhr startet 3 s später (Ankündigung wie beim
-- Referenzspiel). Der Timer läuft serverseitig – Neuladen setzt ihn nicht zurück.
create or replace function public.oiam_run_state(p_run uuid, p_secret uuid, p_open boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.oiam_runs;
begin
  r := private.oiam_run_get(p_run, p_secret);
  r := private.oiam_run_expire(r);
  if p_open and r.status = 'active' and r.q_opened is null then
    update private.oiam_runs set q_opened = private.oiam_ms() + 3000 where id = r.id returning * into r;
  end if;
  return private.oiam_run_json(r);
end $$;

-- Antwortversuch. Ungültige Versuche und Vorschläge beenden die Frage nicht (final = false, Timer läuft weiter);
-- erst eine gültige Antwort (oder der Zeitablauf) wird verbindlich gespeichert (final = true).
-- p_confirm = true bestätigt den Vorschlag zur selben Eingabe. Wiederholung einer schon gewerteten Frage (Netzfehler,
-- Doppelklick) liefert das gespeicherte Ergebnis. Höchstens 30 Versuche je Frage (Schutz vor automatischem Durchprobieren).
create or replace function public.oiam_run_answer(p_run uuid, p_secret uuid, p_idx int, p_answer text, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.oiam_runs; res jsonb; q int; raw text := left(btrim(coalesce(p_answer, '')), 60);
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

-- Einspruch zum letzten nicht erkannten Versuch: „Meine Antwort war richtig“ → landet mit Gewicht in der Prüfliste
-- (keine nachträgliche Wertung)
create or replace function public.oiam_appeal(p_run uuid, p_secret uuid, p_idx int) returns void
language plpgsql security definer set search_path = '' as $$
declare r private.oiam_runs; x jsonb;
begin
  select * into r from private.oiam_runs where id = p_run and secret = p_secret;
  if r.id is null then raise exception 'Spiel nicht gefunden.'; end if;
  x := r.results -> p_idx;
  if x is null or x->>'st' <> 'timeout' or coalesce(x->>'raw', '') = '' or coalesce((x->>'appealed')::boolean, false) then return; end if;
  update private.oiam_unknown set appeals = appeals + 1 where question_id = (x->>'q')::int and norm = private.oiam_norm(x->>'raw');
  update private.oiam_runs set results = jsonb_set(results, array[p_idx::text, 'appealed'], 'true'::jsonb) where id = r.id;
end $$;

-- „One in a Million aufdecken“ (Solo): erst am Ende, wenn alle Fragen des Laufs abgeschlossen sind (Lauf „done“) –
-- auch für Fragen, die niemand gefunden hat. found = die eigene Antwort war genau diese.
create or replace function public.oiam_run_jackpot(p_run uuid, p_secret uuid, p_idx int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.oiam_runs; x jsonb; j jsonb;
begin
  r := private.oiam_run_get(p_run, p_secret);
  r := private.oiam_run_expire(r);
  if r.status <> 'done' then raise exception 'Die One-in-a-Million-Antworten gibt es erst am Ende der Partie.'; end if;
  x := case when p_idx >= 0 then r.results -> p_idx end;
  if x is null then raise exception 'Diese Frage gehört nicht zur Partie.'; end if;
  j := private.oiam_jackpot((x->>'q')::int, r.epoch);
  if j is null then return null; end if;
  return j || jsonb_build_object('idx', p_idx, 'found', x->>'st' = 'ok' and private.oiam_norm(x->>'name') = private.oiam_norm(j->>'name'));
end $$;

-- Daily-Rangliste (alle oder Freunde) für einen Tag. Wer die Daily dieses Tages beendet hat (Konto – oder als Gast mit
-- Lauf + Geheimnis) bzw. bei vergangenen Tagen, bekommt zusätzlich die Fragen und die Antworten aller Spieler
-- (reveal = true). Vorher nur Tiefe und Stufenmuster – niemand kann sich Antworten abschauen.
drop function if exists public.oiam_daily_board(text, text, date, text, int);
create or replace function public.oiam_daily_board(p_username text default null, p_code text default null, p_day date default null,
  p_scope text default 'all', p_limit int default 50, p_run uuid default null, p_secret uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid; d date := coalesce(p_day, private.oiam_today()); lim int := greatest(1, least(coalesce(p_limit, 50), 100));
  rows jsonb; mine jsonb; total int; reveal boolean; prompts jsonb := null; dq private.oiam_daily;
begin
  me := private.oiam_account(p_username, p_code);
  if p_scope = 'friends' and me is null then raise exception 'Anmeldung nötig.'; end if;
  reveal := d < private.oiam_today()
    or (me is not null and exists (select 1 from private.oiam_runs r where r.account_id = me and r.mode = 'daily' and r.day = d and r.status = 'done'))
    or (p_run is not null and exists (select 1 from private.oiam_runs r where r.id = p_run and r.secret = p_secret and r.mode = 'daily' and r.day = d and r.status = 'done'));
  if reveal then
    select * into dq from private.oiam_daily where day = d;
    if dq.day is not null then
      select coalesce(jsonb_agg(q.prompt order by u.o), '[]'::jsonb) into prompts
        from unnest(dq.questions) with ordinality u(id, o) join public.oiam_questions q on q.id = u.id;
    end if;
  end if;
  with x as (
    select r.account_id, r.depth, r.finished_at, r.results,
      (select count(*) from jsonb_array_elements(r.results) e where (e->>'tier')::int = 5) as om,
      (select count(*) from jsonb_array_elements(r.results) e where e->>'st' = 'ok') as ok,
      (select string_agg(case when (e->>'tier')::int >= 0 then (e->>'tier') else 'x' end, '' order by (e->>'i')::int) from jsonb_array_elements(r.results) e) as pattern
    from private.oiam_runs r join public.accounts a on a.id = r.account_id
    where r.mode = 'daily' and r.day = d and r.status = 'done'
      and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      and (p_scope <> 'friends' or r.account_id = me or (public._social_are_friends(me, r.account_id) and not public._social_is_blocked(me, r.account_id)))
  ), ranked as (
    select x.*, rank() over (order by x.depth desc) as rnk, row_number() over (order by x.depth desc, x.finished_at, x.account_id) as pos from x
  )
  select (select coalesce(jsonb_agg(jsonb_build_object('rank', r.rnk, 'name', a.display_name, 'username', a.username, 'avatar', a.avatar,
            'depth', r.depth, 'oiam', r.om, 'ok', r.ok, 'pattern', r.pattern, 'me', r.account_id = me,
            'answers', case when reveal then (select coalesce(jsonb_agg(jsonb_build_object(
                'n', case when e->>'st' = 'ok' then e->>'name' else nullif(e->>'raw', '') end,
                't', (e->>'tier')::int, 'm', coalesce((e->>'m')::int, 0)) order by (e->>'i')::int), '[]'::jsonb)
              from jsonb_array_elements(r.results) e) end) order by r.pos), '[]'::jsonb)
          from ranked r join public.accounts a on a.id = r.account_id where r.pos <= lim or r.account_id = me),
         (select jsonb_build_object('rank', r.rnk, 'depth', r.depth) from ranked r where r.account_id = me),
         (select count(*) from ranked)
    into rows, mine, total;
  return jsonb_build_object('day', d, 'rows', rows, 'me', mine, 'total', total, 'reveal', reveal, 'prompts', prompts);
end $$;

-- ── Prüfliste (nur Dev-Konten) ────────────────────────────────────────────────
create or replace function private.oiam_need_dev(p_username text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  if me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return me.id;
end $$;
create or replace function public.oiam_review_list(p_username text, p_code text, p_limit int default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.oiam_need_dev(p_username, p_code);
  return (select coalesce(jsonb_agg(jsonb_build_object('q', u.question_id, 'prompt', q.prompt, 'norm', u.norm, 'sample', u.sample, 'n', u.n,
      'appeals', u.appeals, 'last', u.last_at) order by u.appeals desc, u.n desc), '[]'::jsonb)
    from (select * from private.oiam_unknown where status = 'open' order by appeals desc, n desc limit greatest(1, least(p_limit, 500))) u
    join public.oiam_questions q on q.id = u.question_id);
end $$;
-- p_action: 'alias' (als Schreibweise von p_answer_id), 'new' (neue gültige Antwort p_name mit Stufe p_tier), 'reject'
create or replace function public.oiam_review_resolve(p_username text, p_code text, p_question int, p_norm text, p_action text,
  p_answer_id int default null, p_name text default null, p_tier int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare nid int; k text := private.oiam_norm(p_norm);
begin
  perform private.oiam_need_dev(p_username, p_code);
  if p_action = 'alias' then
    if not exists (select 1 from private.oiam_answers where id = p_answer_id and question_id = p_question) then raise exception 'Antwort gehört nicht zur Frage.'; end if;
    insert into private.oiam_aliases(question_id, key, answer_id, source) values (p_question, k, p_answer_id, 'review') on conflict (question_id, key) do update set answer_id = excluded.answer_id, source = 'review';
  elsif p_action = 'new' then
    if p_name is null or char_length(btrim(p_name)) not between 1 and 70 or coalesce(p_tier, -1) not between 0 and 5 then raise exception 'Name und Stufe 0–5 angeben.'; end if;
    select greatest(coalesce(max(id), 0), 100000000) + 1 into nid from private.oiam_answers;
    insert into private.oiam_answers(id, question_id, ref, name, pop, views, prior_tier, tier_override, source)
      values (nid, p_question, 'review:' || k, btrim(p_name), 0, 0, p_tier, p_tier, 'review');
    insert into private.oiam_aliases(question_id, key, answer_id, source) values (p_question, k, nid, 'review') on conflict (question_id, key) do update set answer_id = excluded.answer_id, source = 'review';
    update public.oiam_questions set answer_count = answer_count + 1 where id = p_question;
  elsif p_action <> 'reject' then raise exception 'Unbekannte Aktion.';
  end if;
  update private.oiam_unknown set status = case when p_action = 'reject' then 'rejected' else 'accepted' end where question_id = p_question and norm = k;
end $$;

-- ── Räume ─────────────────────────────────────────────────────────────────────
create or replace function private.oiam_room_settings(p jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i jsonb := coalesce(p_old, '{}'::jsonb) || coalesce(p, '{}'::jsonb); n int; t int;
begin
  -- Nur was das Spiel braucht: Anzahl Fragen (Standard 7 wie im Solo) und Antwortzeit (Standard 25 s)
  n := case when jsonb_typeof(i->'rounds') = 'number' then (i->>'rounds')::int else 7 end;
  if n not between 5 and 15 then n := 7; end if;
  t := case when jsonb_typeof(i->'time') = 'number' then (i->>'time')::int else 25 end;
  if t not in (15, 25, 40) then t := 25; end if;
  return jsonb_build_object('rounds', n, 'time', t);
end $$;

create or replace function private.oiam_member(p_room uuid, p_token uuid) returns public.oiam_members
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members;
begin
  select * into m from public.oiam_members where room_id = p_room and member_token = p_token;
  if m.room_id is null then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  if m.last_seen < now() - interval '4 seconds' then
    update public.oiam_members set last_seen = now() where room_id = p_room and account_id = m.account_id;
  end if;
  return m;
end $$;

create or replace function private.oiam_room_write(p_room uuid, s jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.oiam_rooms set state = s, version = version + 1, updated_at = now()
  where id = p_room $$;

create or replace function private.oiam_active(p_room uuid, p_secs int default 20) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.account_id::text order by m.joined_at), '{}') from public.oiam_members m
  where m.room_id = p_room and m.last_seen > now() - make_interval(secs => p_secs) $$;

-- Ansicht für einen Client: Zustand + Mitglieder (Abwesenheit in Sekunden) + Serverzeit
create or replace function private.oiam_room_view(p_room uuid, p_me uuid, p_token uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('room_id', r.id, 'code', r.code, 'version', r.version, 'state', r.state, 'me', p_me::text, 'token', p_token,
    'now', private.oiam_ms(),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.account_id::text, 'name', m.player_name, 'avatar', m.avatar, 'color', m.color,
        'away', extract(epoch from now() - m.last_seen)::int) order by m.joined_at), '[]'::jsonb) from public.oiam_members m where m.room_id = r.id),
    'mine', (select x.result - 'aid' - 'how' from private.oiam_room_answers x where x.room_id = r.id and x.account_id = p_me and x.round_no = coalesce((r.state->>'round')::int, 0)
             and r.state->>'phase' = 'question')))
  from public.oiam_rooms r where r.id = p_room $$;

create or replace function private.oiam_fix_host(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nh text;
begin
  if exists (select 1 from public.oiam_members m where m.room_id = p_room and m.account_id::text = s->>'host' and m.last_seen > now() - interval '30 seconds') then return s; end if;
  select m.account_id::text into nh from public.oiam_members m where m.room_id = p_room
    order by (m.last_seen > now() - interval '30 seconds') desc, m.joined_at limit 1;
  if nh is null or nh = s->>'host' then return s; end if;
  return jsonb_set(s, '{host}', to_jsonb(nh));
end $$;

-- Runde n eröffnen: kurzer Vorlauf (Frage wird angekündigt), dann Antwortzeit
create or replace function private.oiam_room_round(p_room uuid, s jsonb, p_n int, p_lead int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.oiam_questions; st bigint := private.oiam_ms() + p_lead;
begin
  select qq.* into q from private.oiam_room_plan pl join public.oiam_questions qq on qq.id = pl.question_id where pl.room_id = p_room and pl.round_no = p_n;
  if q.id is null then raise exception 'Plan unvollständig.'; end if;
  return s || jsonb_build_object('phase', 'question', 'round', p_n, 'q', jsonb_build_object('id', q.id, 'prompt', q.prompt, 'cat', q.cat),
    'answered', '{}'::jsonb, 'startAt', st, 'deadline', st + (s #>> '{settings,time}')::int * 1000, 'revealUntil', 0);
end $$;

-- Runde auswerten: verborgene Antworten aufdecken, Tiefen fortschreiben. Dauer der Auflösung = Animationszeit.
create or replace function private.oiam_room_resolve(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare rn int := (s->>'round')::int; pid text; res jsonb; a jsonb := '{}'::jsonb; d0 jsonb := coalesce(s->'depth', '{}'::jsonb); d1 jsonb := d0;
  mt int := -1; dur int;
begin
  for pid in select jsonb_array_elements_text(coalesce(s->'players', '[]'::jsonb)) loop
    select x.result into res from private.oiam_room_answers x where x.room_id = p_room and x.round_no = rn and x.account_id::text = pid;
    if res is null then
      res := jsonb_build_object('raw', coalesce((select t.last_raw from private.oiam_room_tries t where t.room_id = p_room and t.round_no = rn and t.account_id::text = pid), ''),
        'name', null, 'tier', -1, 'm', 0, 'st', 'timeout');
    end if;
    if res->>'st' = 'ok' then perform private.oiam_pick((s#>>'{q,id}')::int, pid::uuid, (res->>'aid')::int); end if;
    a := a || jsonb_build_object(pid, res - 'aid' - 'how');
    d1 := jsonb_set(d1, array[pid], to_jsonb(coalesce((d0->>pid)::int, 0) + coalesce((res->>'m')::int, 0)), true);
    mt := greatest(mt, coalesce((res->>'tier')::int, -1));
  end loop;
  -- Wer zuletzt geantwortet hat, sieht noch sein Wort sinken (höchstens SINK_MAX = 4,6 s in logic.js), danach die Rundenübersicht
  dur := 4600 + 4400;
  return s || jsonb_build_object('phase', 'reveal', 'depth', d1, 'revealUntil', private.oiam_ms() + dur,
    'results', coalesce(s->'results', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('n', rn, 'q', s->'q', 'a', a, 'd0', d0, 'd1', d1)));
end $$;

create or replace function private.oiam_room_finish(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid text; dep int; ok int; om int; plan int[];
begin
  select coalesce(array_agg(pl.question_id order by pl.round_no), '{}') into plan from private.oiam_room_plan pl where pl.room_id = p_room;
  for pid in select jsonb_array_elements_text(coalesce(s->'players', '[]'::jsonb)) loop
    dep := coalesce((s#>>array['depth', pid])::int, 0);
    select count(*) filter (where x.value #>> array['a', pid, 'st'] = 'ok'), count(*) filter (where (x.value #>> array['a', pid, 'tier'])::int = 5)
      into ok, om from jsonb_array_elements(coalesce(s->'results', '[]'::jsonb)) x;
    insert into private.oiam_players(account_id) values (pid::uuid) on conflict do nothing;
    update private.oiam_players set games = games + 1, correct = correct + ok, oiam = oiam + om, recent = (plan || recent)[1:150], updated_at = now() where account_id = pid::uuid;
  end loop;
  return s || jsonb_build_object('phase', 'final', 'finishedAt', private.oiam_ms());
end $$;

-- Zeitgesteuerte Übergänge (idempotent, unter Zeilensperre)
create or replace function private.oiam_room_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare guard int := 0; now_ms bigint; pend int; act int;
begin
  loop
    guard := guard + 1; exit when guard > 4;
    now_ms := private.oiam_ms();
    if s->>'phase' = 'question' then
      if now_ms >= (s->>'deadline')::bigint + 1500 then s := private.oiam_room_resolve(p_room, s); continue; end if;
      if now_ms >= (s->>'startAt')::bigint then
        select count(*) filter (where not (coalesce(s->'answered', '{}'::jsonb) ? p)), count(*) into pend, act
          from unnest(private.oiam_active(p_room, 20)) p where coalesce(s->'players', '[]'::jsonb) ? p;
        if act > 0 and pend = 0 then s := private.oiam_room_resolve(p_room, s); continue; end if;
      end if;
      exit;
    elsif s->>'phase' = 'reveal' then
      if now_ms < (s->>'revealUntil')::bigint then exit; end if;
      if (s->>'round')::int >= (s->>'total')::int then s := private.oiam_room_finish(p_room, s); exit; end if;
      s := private.oiam_room_round(p_room, s, (s->>'round')::int + 1, 3000);
      continue;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

create or replace function private.oiam_room_profile(p_me public.accounts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('n', left(coalesce(nullif(btrim(p_me.display_name), ''), p_me.username), 24), 'a', left(coalesce(p_me.avatar, ''), 80)) $$;

create or replace function public.oiam_room_create(p_username text, p_code text, p_settings jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; rid uuid; tok uuid := gen_random_uuid(); s jsonb;
begin
  me := public._social_require_account(p_username, p_code);
  delete from public.oiam_rooms g where g.updated_at < now() - interval '6 hours'
    and not exists (select 1 from public.oiam_members m where m.room_id = g.id and m.last_seen > now() - interval '10 minutes');
  s := jsonb_build_object('phase', 'lobby', 'round', 0, 'total', 0, 'host', me.id::text, 'settings', private.oiam_room_settings(p_settings),
    'profiles', jsonb_build_object(me.id::text, private.oiam_room_profile(me) || '{"c":0}'::jsonb), 'players', '[]'::jsonb,
    'depth', '{}'::jsonb, 'results', '[]'::jsonb, 'answered', '{}'::jsonb, 'kicked', '[]'::jsonb, 'game', 0);
  insert into public.oiam_rooms(code, state) values (private.room_code_issue('oiam'), s) returning id into rid;
  insert into public.oiam_members(room_id, account_id, player_name, avatar, color, member_token)
    values (rid, me.id, (private.oiam_room_profile(me))->>'n', (private.oiam_room_profile(me))->>'a', 0, tok);
  return private.oiam_room_view(rid, me.id, tok);
end $$;

-- Beitreten: neue Spieler in Lobby/Endstand; wer schon Mitglied ist (gleiches Konto), kommt jederzeit zurück.
create or replace function public.oiam_room_join(p_room_code text, p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r public.oiam_rooms; m public.oiam_members; n int; col int; s jsonb;
begin
  me := public._social_require_account(p_username, p_code);
  select * into r from public.oiam_rooms where code = upper(btrim(coalesce(p_room_code, ''))) for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  s := r.state;
  if coalesce(s->'kicked', '[]'::jsonb) ? me.id::text then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.oiam_members where room_id = r.id and account_id = me.id;
  if m.room_id is not null then
    update public.oiam_members set last_seen = now() where room_id = r.id and account_id = me.id;
    return private.oiam_room_view(r.id, me.id, m.member_token);
  end if;
  if s->>'phase' not in ('lobby', 'final') then raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.'; end if;
  select count(*) into n from public.oiam_members where room_id = r.id;
  if n >= 12 then raise exception 'Der Raum ist voll (max. 12 Spieler).'; end if;
  select min(c) into col from generate_series(0, 11) c where c not in (select color from public.oiam_members where room_id = r.id);
  insert into public.oiam_members(room_id, account_id, player_name, avatar, color) values (r.id, me.id, (private.oiam_room_profile(me))->>'n', (private.oiam_room_profile(me))->>'a', coalesce(col, 0))
    returning * into m;
  s := jsonb_set(s, array['profiles', me.id::text], private.oiam_room_profile(me) || jsonb_build_object('c', coalesce(col, 0)), true);
  perform private.oiam_room_write(r.id, s);
  return private.oiam_room_view(r.id, me.id, m.member_token);
end $$;

create or replace function public.oiam_room_sync(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms; s jsonb;
begin
  m := private.oiam_member(p_room_id, p_token);
  select * into r from public.oiam_rooms where id = p_room_id for update skip locked;
  if r.id is not null then
    s := private.oiam_fix_host(r.id, private.oiam_room_advance(r.id, r.state));
    if s is distinct from r.state then perform private.oiam_room_write(r.id, s); end if;
  end if;
  return private.oiam_room_view(p_room_id, m.account_id);
end $$;

create or replace function private.oiam_room_lock(p_room uuid, p_token uuid, p_host boolean) returns public.oiam_rooms
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms;
begin
  m := private.oiam_member(p_room, p_token);
  select * into r from public.oiam_rooms where id = p_room for update;
  if p_host and r.state->>'host' <> m.account_id::text then raise exception 'Nur der Host kann das.'; end if;
  return r;
end $$;

create or replace function public.oiam_room_configure(p_room_id uuid, p_token uuid, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.oiam_rooms; m public.oiam_members;
begin
  r := private.oiam_room_lock(p_room_id, p_token, true);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  perform private.oiam_room_write(r.id, jsonb_set(r.state, '{settings}', private.oiam_room_settings(p_settings, r.state->'settings')));
  m := private.oiam_member(p_room_id, p_token);
  return private.oiam_room_view(r.id, m.account_id);
end $$;

-- Start (auch Revanche aus dem Endstand): alle gerade aktiven Mitglieder spielen mit, alle starten bei 0 m
create or replace function public.oiam_room_start(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.oiam_rooms; m public.oiam_members; act text[]; qs int[]; s jsonb; avoid int[]; i int;
begin
  r := private.oiam_room_lock(p_room_id, p_token, true);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.oiam_active(r.id, 30);
  if coalesce(array_length(act, 1), 0) < 2 then raise exception 'Mindestens 2 Spieler nötig.'; end if;
  -- Zuletzt gespielte Fragen: vorige Partie in diesem Raum zuerst, dann die Verläufe aller Mitspieler
  select coalesce(array_agg(pl.question_id order by pl.round_no desc), '{}') into avoid from private.oiam_room_plan pl where pl.room_id = r.id;
  select avoid || coalesce(array_agg(x.q order by x.o), '{}') into avoid
    from (select u.q, u.o from private.oiam_players p, unnest(p.recent[1:40]) with ordinality u(q, o) where p.account_id::text = any(act)) x;
  qs := private.oiam_compose((r.state#>>'{settings,rounds}')::int, avoid, null);
  if coalesce(array_length(qs, 1), 0) < 3 then raise exception 'Noch keine Fragen eingespielt.'; end if;
  delete from private.oiam_room_tries where room_id = r.id;
  delete from private.oiam_room_plan where room_id = r.id;
  delete from private.oiam_room_answers where room_id = r.id;
  for i in 1..array_length(qs, 1) loop insert into private.oiam_room_plan(room_id, round_no, question_id) values (r.id, i, qs[i]); end loop;
  s := r.state || jsonb_build_object('players', to_jsonb(act), 'total', array_length(qs, 1), 'epoch', private.oiam_epoch(),
    'depth', (select jsonb_object_agg(x, 0) from unnest(act) x), 'results', '[]'::jsonb, 'game', coalesce((r.state->>'game')::int, 0) + 1);
  s := private.oiam_room_round(r.id, s, 1, 3500);
  perform private.oiam_room_write(r.id, s);
  m := private.oiam_member(p_room_id, p_token);
  return private.oiam_room_view(r.id, m.account_id);
end $$;

-- Antwortversuch im Raum. Wie im Solo: ungültige Versuche und Vorschläge beenden nichts, die erste gültige Antwort wird
-- verbindlich gespeichert (genau eine je Runde, Wiederholungen liefern sie unverändert). Das eigene Ergebnis geht sofort an
-- den Spieler (eigene Wortanimation); für die anderen bleibt es bis zur Auflösung verborgen.
create or replace function public.oiam_room_answer(p_room_id uuid, p_token uuid, p_round int, p_answer text, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms; s jsonb; now_ms bigint := private.oiam_ms(); res jsonb; n int; old jsonb; tries int;
  raw text := left(btrim(coalesce(p_answer, '')), 60);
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

create or replace function public.oiam_room_kick(p_room_id uuid, p_token uuid, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.oiam_rooms; m public.oiam_members; s jsonb;
begin
  r := private.oiam_room_lock(p_room_id, p_token, true);
  m := private.oiam_member(p_room_id, p_token);
  if p_target = m.account_id::text then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.oiam_members where room_id = r.id and account_id::text = p_target;
  s := jsonb_set(r.state, '{kicked}', coalesce(r.state->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  perform private.oiam_room_write(r.id, private.oiam_room_advance(r.id, s));
  return private.oiam_room_view(r.id, m.account_id);
end $$;

create or replace function public.oiam_room_leave(p_room_id uuid, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms;
begin
  m := private.oiam_member(p_room_id, p_token);
  select * into r from public.oiam_rooms where id = p_room_id for update;
  delete from public.oiam_members where room_id = r.id and account_id = m.account_id;
  if not exists (select 1 from public.oiam_members where room_id = r.id) then delete from public.oiam_rooms where id = r.id; return; end if;
  perform private.oiam_room_write(r.id, private.oiam_fix_host(r.id, private.oiam_room_advance(r.id, r.state)));
end $$;

create or replace function public.oiam_room_to_lobby(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.oiam_rooms; m public.oiam_members;
begin
  r := private.oiam_room_lock(p_room_id, p_token, true);
  m := private.oiam_member(p_room_id, p_token);
  if r.state->>'phase' = 'final' then
    perform private.oiam_room_write(r.id, (r.state - 'q') || jsonb_build_object('phase', 'lobby', 'round', 0, 'answered', '{}'::jsonb));
  end if;
  return private.oiam_room_view(r.id, m.account_id);
end $$;

-- Seltene Beispielantworten je Runde – erst im Endstand (vorher würde es Antworten verraten)
create or replace function public.oiam_room_examples(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms;
begin
  m := private.oiam_member(p_room_id, p_token);
  select * into r from public.oiam_rooms where id = p_room_id;
  if r.state->>'phase' <> 'final' then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(private.oiam_examples(pl.question_id, (r.state->>'epoch')::int) order by pl.round_no), '[]'::jsonb)
          from private.oiam_room_plan pl where pl.room_id = r.id);
end $$;

-- „One in a Million aufdecken“ (Raum): erst im Endstand, wenn alle Runden aufgelöst sind, für jedes Mitglied.
-- found = Spieler-IDs, die genau diese Antwort gegeben haben.
create or replace function public.oiam_room_jackpot(p_room_id uuid, p_token uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.oiam_members; r public.oiam_rooms; x jsonb; j jsonb;
begin
  m := private.oiam_member(p_room_id, p_token);
  select * into r from public.oiam_rooms where id = p_room_id;
  if r.state->>'phase' <> 'final' then raise exception 'Die One-in-a-Million-Antworten gibt es erst am Ende der Partie.'; end if;
  select e into x from jsonb_array_elements(coalesce(r.state->'results', '[]'::jsonb)) e where (e->>'n')::int = p_round limit 1;
  if x is null then raise exception 'Diese Runde gehört nicht zur Partie.'; end if;
  j := private.oiam_jackpot((x #>> '{q,id}')::int, coalesce((r.state->>'epoch')::int, private.oiam_epoch()));
  if j is null then return null; end if;
  return j || jsonb_build_object('round', p_round, 'found', (select coalesce(jsonb_agg(e.key order by e.key), '[]'::jsonb)
    from jsonb_each(coalesce(x->'a', '{}'::jsonb)) e where e.value->>'st' = 'ok' and private.oiam_norm(e.value->>'name') = private.oiam_norm(j->>'name')));
end $$;

-- ── Rechte ────────────────────────────────────────────────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' and p.proname like 'oiam_%' loop
    execute 'revoke execute on function ' || f.sig || ' from public, anon, authenticated';
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'oiam_%' loop
    execute 'revoke all on function ' || f.sig || ' from public';
    execute 'grant execute on function ' || f.sig || ' to anon, authenticated';
  end loop;
end $$;

notify pgrst, 'reload schema';
