-- =============================================================================
-- SETUP_COMPLETE.sql — GENERIERT, nicht von Hand bearbeiten!
-- =============================================================================
-- Komplettes idempotentes Supabase-Setup „zum Umziehen" (kompletter Aufbau in
-- einem Rutsch). Automatisch zusammengebaut aus supabase/schema/ via
--   node scripts/build_setup.mjs
-- Quelle der Wahrheit sind die Einzeldateien (eine pro Bereich/Spiel):
--   • schema/00_core.sql
--   • schema/10_chess.sql
--   • schema/20_battleships.sql
--
-- Änderungen IMMER in den Einzeldateien machen, dann neu bauen. So bleibt
-- diese Datei automatisch aktuell (siehe supabase/schema/README.md).
-- =============================================================================

-- #############################################################################
-- ## QUELLE: schema/00_core.sql
-- #############################################################################

-- =============================================================================
-- 00_core — Spielehub / Spioniro: BASIS-Setup (alles außer Schach/Battleships)
-- =============================================================================
-- Teil der modularen schema/-Struktur (siehe schema/README.md). Enthält
-- Accounts, Casino, Suika, Spioniro-Lobbys, UNO, TurboRush, Poker, system_flags
-- sowie deren RLS/Triggers/RPCs + Cleanup. Spiel-spezifische Schemata liegen in
-- eigenen Dateien: schema/10_chess.sql, schema/20_battleships.sql.
--
-- Idempotent (CREATE IF NOT EXISTS / CREATE OR REPLACE), mehrfach ausführbar.
-- Die komplette `SETUP_COMPLETE.sql` wird per scripts/build_setup.mjs aus
-- schema/*.sql (in Reihenfolge) generiert — diese Datei NICHT als Ganzes
-- nach Hand pflegen, sondern die Einzeldateien.
--
-- Reihenfolge:
--   1. Extensions
--   2. Helper-Funktionen
--   3. Tabellen
--   4. RLS + Policies
--   5. Triggers
--   6. Account-RPCs
--   7. Admin-/Dev-RPCs (Code-Reset, Rolle setzen, Account-Liste, Realtime-Flag)
--   8. Casino-RPCs (Score-Submit verifiziert, Bankpot)
--   9. Multiplayer-RPCs (Spioniro, UNO, TurboRush, Poker, Battleships)
--  10. Cleanup-Jobs
--  11. Erstkonfiguration (Rollen vergeben)
-- =============================================================================


-- =============================================================================
-- 1) EXTENSIONS
-- =============================================================================
create extension if not exists pgcrypto;


-- =============================================================================
-- 2) HELPER-FUNKTIONEN
-- =============================================================================
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end$$;

create or replace function _account_gen_code() returns text
language plpgsql as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_alpha_len constant int := length(v_alphabet);
  v_code text := '';
begin
  for i in 1..4 loop
    v_code := v_code || substr(v_alphabet, 1 + floor(random() * v_alpha_len)::int, 1);
  end loop;
  return v_code;
end$$;


-- =============================================================================
-- 3) TABELLEN
-- =============================================================================

-- ── Accounts ────────────────────────────────────────────────────────────────
create table if not exists accounts (
  id                   uuid not null default gen_random_uuid(),
  username             text primary key,
  display_name         text not null,
  avatar               text not null default '🐸',
  code_hash            text not null,
  balance_cents        bigint not null default 100000,
  casino_history       jsonb not null default '[]'::jsonb,
  casino_bankpot       bigint not null default 0,
  spioniro_words       jsonb not null default '[]'::jsonb,
  highscores           jsonb not null default '{}'::jsonb,
  settings             jsonb not null default '{}'::jsonb,
  failed_attempts      int not null default 0,
  locked               boolean not null default false,
  locked_until         timestamptz,
  last_name_change_at  timestamptz,
  last_code_change_at  timestamptz,
  created_at           timestamptz not null default now(),
  last_seen_at         timestamptz not null default now(),
  role                 text check (role in ('dev','support'))
);
alter table accounts add column if not exists id uuid not null default gen_random_uuid();
alter table accounts add column if not exists avatar text not null default '🐸';
alter table accounts add column if not exists locked boolean not null default false;
create unique index if not exists accounts_id_uidx on accounts (id);

create table if not exists account_admin_audit (
  id              bigint generated always as identity primary key,
  admin_username  text not null,
  target_username text not null,
  action          text not null default 'set_code',
  created_at      timestamptz not null default now()
);

-- ── Casino ─────────────────────────────────────────────────────────────────
create table if not exists casino_scores (
  id               bigint generated by default as identity primary key,
  name             text not null check (char_length(name) between 2 and 14),
  balance_cents    bigint not null check (balance_cents >= 0 and balance_cents <= 10000000000),
  created_at       timestamptz default now(),
  role             text check (role in ('dev','support')),
  account_verified boolean not null default false,
  account_id       uuid,
  account_username text
);
alter table casino_scores add column if not exists account_id uuid;
alter table casino_scores add column if not exists account_username text;
alter table casino_scores alter column balance_cents type bigint;
create unique index if not exists casino_scores_account_id_uidx
  on casino_scores (account_id)
  where account_id is not null and account_verified = true;
create unique index if not exists casino_scores_account_username_uidx
  on casino_scores (account_username)
  where account_username is not null and account_verified = true;

create table if not exists casino_bankpot (
  id         int primary key,
  cents      numeric not null default 0 check (cents >= 0),
  updated_at timestamptz default now()
);
insert into casino_bankpot (id, cents) values (1, 0) on conflict (id) do nothing;

-- ── Suika ──────────────────────────────────────────────────────────────────
create table if not exists suika_scores (
  id         bigint primary key generated by default as identity,
  name       text not null check (char_length(name) between 1 and 14),
  score      int  not null check (score >= 0 and score <= 50000000),
  created_at timestamptz not null default now()
);

-- ── Spioniro ───────────────────────────────────────────────────────────────
create table if not exists lobbies (
  code        text primary key,
  state       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  host_uid    uuid,
  created_at  timestamptz not null default now(),
  is_public   boolean generated always as (((state -> 'settings'::text) ->> 'isPublic'::text)::boolean) stored
);

create table if not exists lobby_members (
  code          text not null references lobbies(code) on delete cascade,
  uid           uuid not null,
  name          text,
  reveal_ready  boolean not null default false,
  last_seen     timestamptz not null default now(),
  start_ready   boolean not null default false,
  voted_for     uuid,
  primary key (code, uid)
);

-- ── UNO ────────────────────────────────────────────────────────────────────
create table if not exists uno_rooms (
  code       text primary key,
  state      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists uno_room_members (
  code       text not null references uno_rooms(code) on delete cascade,
  player_id  text not null,
  name       text,
  last_seen  timestamptz not null default now(),
  primary key (code, player_id)
);

-- ── TurboRush ──────────────────────────────────────────────────────────────
create table if not exists race_lobbies (
  code       text primary key,
  state      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists race_positions (
  lobby_code  text not null references race_lobbies(code) on delete cascade,
  player_id   text not null,
  x           double precision not null default 0,
  z           double precision not null default 0,
  yaw         double precision not null default 0,
  speed       double precision not null default 0,
  lap         int  not null default 1,
  finished    boolean not null default false,
  finish_time double precision,
  last_seen   timestamptz not null default now(),
  primary key (lobby_code, player_id)
);

-- ── Poker ──────────────────────────────────────────────────────────────────
create table if not exists poker_rooms (
  id           uuid primary key default gen_random_uuid(),
  code         text unique,
  table_type   text not null check (table_type in ('low','high','private')),
  is_public    boolean not null default true,
  max_seats    int not null default 6 check (max_seats between 2 and 6),
  small_blind  int not null,
  big_blind    int not null,
  min_buyin    int not null,
  state        jsonb not null default '{}'::jsonb,
  version      int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Hinweis: Spiel-spezifische Tabellen (chess_rooms, battleships_rooms) liegen in
-- den Einzeldateien schema/10_chess.sql bzw. schema/20_battleships.sql.

-- ── System-Flags (z.B. Realtime-Overload-Schalter) ─────────────────────────
create table if not exists system_flags (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into system_flags (key, value) values
  ('realtime_overloaded', jsonb_build_object('on', false))
on conflict (key) do nothing;


-- =============================================================================
-- 4) RLS + POLICIES
-- =============================================================================

alter table accounts                enable row level security;
alter table account_admin_audit     enable row level security;
alter table casino_scores           enable row level security;
alter table casino_bankpot          enable row level security;
alter table suika_scores            enable row level security;
alter table lobbies                 enable row level security;
alter table lobby_members           enable row level security;
alter table uno_rooms               enable row level security;
alter table uno_room_members        enable row level security;
alter table race_lobbies            enable row level security;
alter table race_positions          enable row level security;
alter table poker_rooms             enable row level security;
alter table system_flags            enable row level security;
-- battleships_rooms: RLS in schema/20_battleships.sql (eigene Spalten-Grants).

-- accounts + audit: KEINE Policies → kein direkter Zugriff (alles via RPC).

-- casino_scores: lesen öffentlich, Schreiben NUR via RPC.
do $$ begin
  create policy "casino_scores anon select" on casino_scores
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;

-- casino_bankpot: lesen öffentlich, Schreiben via RPC.
do $$ begin
  create policy "casino_bankpot anon select" on casino_bankpot
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;

-- suika_scores: legacy lesen + schreiben für alle.
do $$ begin
  create policy "suika_scores anon select" on suika_scores
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "suika_scores anon insert" on suika_scores
    for insert to anon, authenticated with check (true);
exception when duplicate_object then null; end $$;

-- Multiplayer-Räume: alles erlaubt (laufen über client + RPC).
do $$ begin
  create policy "lobbies all" on lobbies for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "lobby_members all" on lobby_members for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "uno_rooms all" on uno_rooms for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "uno_room_members all" on uno_room_members for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_lobbies all" on race_lobbies for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_positions all" on race_positions for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "poker_rooms all" on poker_rooms for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;
-- battleships_rooms: Policy + Spalten-Grants in schema/20_battleships.sql.

-- system_flags: lesen öffentlich (Klienten müssen Flag lesen), schreiben via RPC.
do $$ begin
  create policy "system_flags anon select" on system_flags
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;


-- =============================================================================
-- 5) TRIGGERS
-- =============================================================================
do $$ begin
  create trigger trg_lobbies_updated_at      before update on lobbies         for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;
do $$ begin
  create trigger trg_uno_rooms_updated_at    before update on uno_rooms       for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;
do $$ begin
  create trigger trg_race_lobbies_updated_at before update on race_lobbies    for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;
do $$ begin
  create trigger trg_poker_rooms_updated_at  before update on poker_rooms    for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;
-- trg_battleships_updated_at: in schema/20_battleships.sql.


-- =============================================================================
-- 6) ACCOUNT-RPCs
-- =============================================================================

create or replace function account_register(
  p_username text, p_display_name text, p_code text default null
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_user text; v_code text; v_hash text;
begin
  v_user := lower(trim(p_username));
  if v_user is null or length(v_user) < 2 then raise exception 'Benutzername mind. 2 Zeichen'; end if;
  if v_user !~ '^[a-z0-9_-]{2,16}$' then raise exception 'Benutzername darf nur a-z, 0-9, _ und - enthalten'; end if;
  if p_display_name is null or length(trim(p_display_name)) < 2 then raise exception 'Anzeigename mind. 2 Zeichen'; end if;
  if p_code is not null and length(trim(p_code)) > 0 then
    v_code := upper(trim(p_code));
    if v_code !~ '^[A-Z0-9]{4}$' then raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)'; end if;
  else
    v_code := _account_gen_code();
  end if;
  v_hash := crypt(v_code, gen_salt('bf'));
  insert into accounts (username, display_name, code_hash, balance_cents)
  values (v_user, trim(p_display_name), v_hash, 100000) on conflict (username) do nothing;
  if not found then raise exception 'Benutzername schon vergeben'; end if;
  return v_code;
end$$;
grant execute on function account_register(text, text, text) to anon, authenticated;


drop function if exists account_login(text, text);
create or replace function account_login(p_username text, p_code text)
returns table (
  user_id uuid, username text, display_name text, avatar text, balance_cents bigint, highscores jsonb,
  role text, last_name_change_at timestamptz, last_code_change_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_user text := lower(trim(p_username)); v_code text := upper(trim(p_code)); v_acc record;
begin
  select * into v_acc from accounts where accounts.username = v_user;
  if not found then raise exception 'Benutzername unbekannt'; end if;
  if coalesce(v_acc.locked, false) then raise exception 'Account gesperrt'; end if;
  if v_acc.code_hash is null or not (v_acc.code_hash = crypt(v_code, v_acc.code_hash)) then
    raise exception 'Code falsch';
  end if;
  update accounts set last_seen_at = now() where accounts.username = v_user;
  return query select v_acc.id, v_acc.username, v_acc.display_name, coalesce(v_acc.avatar, '🐸'),
    coalesce(v_acc.balance_cents, 0)::bigint, coalesce(v_acc.highscores, '{}'::jsonb),
    v_acc.role, v_acc.last_name_change_at, v_acc.last_code_change_at;
end$$;
grant execute on function account_login(text, text) to anon, authenticated;


create or replace function account_save(p_username text, p_code text, p_patch jsonb)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_a accounts%rowtype;
  v_new_highscores jsonb;
  v_key text; v_new_val bigint; v_cur_val bigint;
begin
  select * into v_a from accounts where username = v_username for update;
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_a.locked, false) then raise exception 'account locked'; end if;
  if v_a.locked_until is not null and v_a.locked_until > now() then raise exception 'account locked'; end if;
  if v_a.code_hash <> crypt(v_code, v_a.code_hash) then raise exception 'wrong code'; end if;
  v_new_highscores := coalesce(v_a.highscores, '{}'::jsonb);
  if p_patch ? 'highscores' and jsonb_typeof(p_patch->'highscores') = 'object' then
    for v_key in select * from jsonb_object_keys(p_patch->'highscores') loop
      v_new_val := (p_patch->'highscores'->>v_key)::bigint;
      v_cur_val := coalesce((v_new_highscores->>v_key)::bigint, 0);
      if v_new_val > v_cur_val then
        v_new_highscores := jsonb_set(v_new_highscores, ARRAY[v_key], to_jsonb(v_new_val));
      end if;
    end loop;
  end if;
  update accounts set
    balance_cents  = coalesce((p_patch->>'balance_cents')::bigint, balance_cents),
    casino_history = coalesce(p_patch->'casino_history', casino_history),
    casino_bankpot = coalesce((p_patch->>'casino_bankpot')::bigint, casino_bankpot),
    spioniro_words = coalesce(p_patch->'spioniro_words', spioniro_words),
    avatar         = coalesce(nullif(trim(p_patch->>'avatar'), ''), avatar),
    highscores     = v_new_highscores,
    settings       = coalesce(p_patch->'settings', settings),
    last_seen_at   = now()
  where username = v_username;
end$$;
grant execute on function account_save(text, text, jsonb) to anon, authenticated;


create or replace function account_change_name(p_username text, p_code text, p_new_display text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_a accounts%rowtype;
  v_username text := lower(trim(coalesce(p_username, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_new text := trim(coalesce(p_new_display, ''));
begin
  if length(v_new) < 2 or length(v_new) > 20 then raise exception 'display_name must be 2-20 chars'; end if;
  select * into v_a from accounts where username = v_username for update;
  if not found then raise exception 'account not found'; end if;
  if v_a.code_hash <> crypt(v_code, v_a.code_hash) then raise exception 'wrong code'; end if;
  if v_a.last_name_change_at is not null and v_a.last_name_change_at > now() - interval '7 days' then
    raise exception 'name can only be changed every 7 days';
  end if;
  update accounts set display_name = v_new, last_name_change_at = now() where username = v_username;
end$$;
grant execute on function account_change_name(text, text, text) to anon, authenticated;


create or replace function account_change_code(p_username text, p_code text, p_new_code text default null)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user text := lower(trim(p_username));
  v_acc record;
  v_now timestamptz := now();
  v_min_age interval := interval '7 days';
  v_new_code text; v_new_hash text;
begin
  select * into v_acc from accounts where username = v_user;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_acc.code_hash is null or not (v_acc.code_hash = crypt(upper(trim(p_code)), v_acc.code_hash)) then
    raise exception 'Code falsch';
  end if;
  if v_acc.last_code_change_at is not null and v_acc.last_code_change_at > v_now - v_min_age then
    raise exception 'Code kann erst ab % wieder geändert werden',
      to_char(v_acc.last_code_change_at + v_min_age, 'DD.MM.YYYY');
  end if;
  if p_new_code is not null and length(trim(p_new_code)) > 0 then
    v_new_code := upper(trim(p_new_code));
    if v_new_code !~ '^[A-Z0-9]{4}$' then raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)'; end if;
  else
    v_new_code := _account_gen_code();
  end if;
  v_new_hash := crypt(v_new_code, gen_salt('bf'));
  update accounts set code_hash = v_new_hash, last_code_change_at = v_now where username = v_user;
  return v_new_code;
end$$;
grant execute on function account_change_code(text, text, text) to anon, authenticated;


create or replace function account_delete(p_username text, p_code text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_a accounts%rowtype;
  v_username text := lower(trim(coalesce(p_username, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
begin
  select * into v_a from accounts where username = v_username for update;
  if not found then return; end if;
  if v_a.code_hash <> crypt(v_code, v_a.code_hash) then raise exception 'wrong code'; end if;
  delete from accounts where username = v_username;
end$$;
grant execute on function account_delete(text, text) to anon, authenticated;


drop function if exists account_highscores_top(text, int);
create or replace function account_highscores_top(p_game text, p_limit int default 50)
returns table(user_id uuid, username text, display_name text, avatar text, score bigint, last_seen_at timestamptz, role text)
language sql security definer set search_path = public, extensions as $$
  select a.id, a.username, a.display_name, coalesce(a.avatar, '🐸'),
         (a.highscores->>p_game)::bigint as score, a.last_seen_at, a.role
  from accounts a
  where a.highscores ? p_game and (a.highscores->>p_game)::bigint > 0
  order by (a.highscores->>p_game)::bigint desc
  limit greatest(1, least(p_limit, 100));
$$;
grant execute on function account_highscores_top(text, int) to anon, authenticated;


-- =============================================================================
-- 7) ADMIN/DEV-RPCs (Re-Auth via eigenen Code, Rolle muss 'dev' sein)
-- =============================================================================

create or replace function account_admin_set_code(
  p_admin_username text, p_admin_code text, p_target_username text, p_new_code text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
  v_code text := upper(trim(p_new_code));
  v_hash text;
begin
  select * into v_admin from accounts where accounts.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if v_code !~ '^[A-Z0-9]{4}$' then raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  v_hash := crypt(v_code, gen_salt('bf'));
  update accounts set code_hash = v_hash, last_code_change_at = now() where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_code');
end$$;
grant execute on function account_admin_set_code(text, text, text, text) to anon, authenticated;


create or replace function account_admin_set_role(
  p_admin_username text, p_admin_code text, p_target_username text, p_role text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_role text := nullif(lower(trim(coalesce(p_role, ''))), '');
  v_target text := lower(trim(p_target_username));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if v_role is not null and v_role not in ('dev','support') then raise exception 'Rolle muss dev, support oder leer sein'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  update accounts set role = v_role where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_role:' || coalesce(v_role, 'none'));
end$$;
grant execute on function account_admin_set_role(text, text, text, text) to anon, authenticated;


drop function if exists account_admin_list(text, text);
create or replace function account_admin_list(p_admin_username text, p_admin_code text)
returns table (username text, display_name text, role text, locked boolean, last_seen_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin record;
begin
  select * into v_admin from accounts a where a.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return query
    select a.username, a.display_name, a.role, coalesce(a.locked, false), a.last_seen_at, a.created_at
    from accounts a
    order by (a.last_seen_at > now() - interval '5 minutes') desc, a.last_seen_at desc;
end$$;
grant execute on function account_admin_list(text, text) to anon, authenticated;


create or replace function account_admin_get(
  p_admin_username text, p_admin_code text, p_target_username text
) returns table (
  username text, display_name text, role text, locked boolean,
  balance_cents bigint, highscores jsonb,
  created_at timestamptz, last_seen_at timestamptz,
  last_name_change_at timestamptz, last_code_change_at timestamptz,
  casino_listed boolean, casino_listed_balance bigint
)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
begin
  select * into v_admin from accounts a where a.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return query
    select a.username, a.display_name, a.role, coalesce(a.locked, false),
           coalesce(a.balance_cents, 0)::bigint, coalesce(a.highscores, '{}'::jsonb),
           a.created_at, a.last_seen_at, a.last_name_change_at, a.last_code_change_at,
           (cs.account_id is not null or cs.account_username is not null) as casino_listed,
           coalesce(cs.balance_cents, 0)::bigint as casino_listed_balance
    from accounts a
    left join casino_scores cs
      on cs.account_verified = true
     and ((cs.account_id is not null and cs.account_id = a.id)
       or (cs.account_id is null and cs.account_username = a.username))
    where a.username = v_target;
end$$;
grant execute on function account_admin_get(text, text, text) to anon, authenticated;


create or replace function account_admin_set_highscore(
  p_admin_username text, p_admin_code text, p_target_username text,
  p_game text, p_score bigint
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
  v_game text := trim(coalesce(p_game, ''));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if v_game = '' then raise exception 'Spiel fehlt'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  if p_score is null or p_score < 0 then
    update accounts set highscores = coalesce(highscores, '{}'::jsonb) - v_game where username = v_target;
  else
    update accounts
      set highscores = jsonb_set(coalesce(highscores, '{}'::jsonb), array[v_game], to_jsonb(p_score), true)
      where username = v_target;
  end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_highscore:' || v_game);
end$$;
grant execute on function account_admin_set_highscore(text, text, text, text, bigint) to anon, authenticated;


create or replace function account_admin_set_balance(
  p_admin_username text, p_admin_code text, p_target_username text, p_balance bigint
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if p_balance is null or p_balance < 0 then raise exception 'Ungültiger Betrag'; end if;
  update accounts set balance_cents = p_balance where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_balance');
end$$;
grant execute on function account_admin_set_balance(text, text, text, bigint) to anon, authenticated;


create or replace function account_admin_set_casino(
  p_admin_username text, p_admin_code text, p_target_username text, p_action text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_acc record;
  v_target text := lower(trim(p_target_username));
  v_action text := lower(trim(coalesce(p_action, '')));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  select * into v_acc from accounts where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  if v_action = 'delete' or v_action = 'private' then
    delete from casino_scores
    where account_verified = true and (account_id = v_acc.id or account_username = v_acc.username);
  elsif v_action = 'public' then
    insert into casino_scores (name, balance_cents, role, account_verified, account_id, account_username)
    values (v_acc.display_name, least(coalesce(v_acc.balance_cents, 0), 10000000000)::bigint, v_acc.role, true, v_acc.id, v_acc.username)
    on conflict (account_id) where account_id is not null and account_verified = true
    do update set
      name = excluded.name,
      balance_cents = excluded.balance_cents,
      role = excluded.role,
      account_username = excluded.account_username,
      created_at = now();
  else
    raise exception 'Ungültige Aktion';
  end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'casino:' || v_action);
end$$;
grant execute on function account_admin_set_casino(text, text, text, text) to anon, authenticated;


create or replace function account_admin_set_lock(
  p_admin_username text, p_admin_code text, p_target_username text, p_locked boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
  v_target_role text;
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  select role into v_target_role from accounts where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  if coalesce(p_locked, false) and v_target_role = 'dev' then
    raise exception 'Dev-Accounts können nicht gesperrt werden';
  end if;
  update accounts set locked = coalesce(p_locked, false) where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, case when coalesce(p_locked,false) then 'lock' else 'unlock' end);
end$$;
grant execute on function account_admin_set_lock(text, text, text, boolean) to anon, authenticated;


create or replace function admin_set_realtime_overloaded(
  p_admin_username text, p_admin_code text, p_on boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin record;
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  insert into system_flags (key, value, updated_by, updated_at)
    values ('realtime_overloaded', jsonb_build_object('on', coalesce(p_on, false)), v_admin.username, now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end$$;
grant execute on function admin_set_realtime_overloaded(text, text, boolean) to anon, authenticated;


-- =============================================================================
-- 8) CASINO-RPCs
-- =============================================================================

drop function if exists casino_score_submit_verified(text, integer, text, text);
drop function if exists casino_score_submit_verified(text, bigint, text, text);
create or replace function casino_score_submit_verified(
  p_name text, p_balance bigint, p_username text, p_code text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_acc record; v_name text := trim(coalesce(p_name, ''));
begin
  if length(v_name) < 2 or length(v_name) > 14 then raise exception 'Name 2-14 Zeichen'; end if;
  if p_balance is null or p_balance < 0 or p_balance > 10000000000 then raise exception 'Ungültiger Betrag'; end if;
  select * into v_acc from accounts where username = lower(trim(p_username));
  if not found or v_acc.code_hash is null or not (v_acc.code_hash = crypt(upper(trim(p_code)), v_acc.code_hash)) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  insert into casino_scores (name, balance_cents, role, account_verified, account_id, account_username)
  values (v_name, p_balance, v_acc.role, true, v_acc.id, v_acc.username)
  on conflict (account_id) where account_id is not null and account_verified = true
  do update set
    name = excluded.name,
    balance_cents = greatest(casino_scores.balance_cents, excluded.balance_cents),
    role = excluded.role,
    account_username = excluded.account_username,
    created_at = case
      when excluded.balance_cents > casino_scores.balance_cents then now()
      else casino_scores.created_at
    end;
end$$;
grant execute on function casino_score_submit_verified(text, bigint, text, text) to anon, authenticated;


create or replace function increment_bankpot(delta_cents integer) returns numeric
language plpgsql security definer set search_path = public, extensions as $$
declare v_new numeric;
begin
  if delta_cents is null or delta_cents <= 0 or delta_cents > 1000000 then raise exception 'invalid delta'; end if;
  update casino_bankpot set cents = cents + delta_cents, updated_at = now() where id = 1 returning cents into v_new;
  return v_new;
end$$;
grant execute on function increment_bankpot(integer) to anon, authenticated;


-- =============================================================================
-- 9) CLEANUP-JOBS
-- =============================================================================

-- Hinweis: battleships_rooms wird über battleships_cleanup_abandoned()
-- (schema/20_battleships.sql) aufgeräumt, daher hier NICHT referenziert.
create or replace function cleanup_old_rooms() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_cutoff timestamptz := now() - interval '2 hours';
        v_uno int; v_race int; v_lobby int;
begin
  with d as (delete from uno_rooms        where created_at < v_cutoff returning 1) select count(*)::int into v_uno   from d;
  with d as (delete from race_lobbies     where created_at < v_cutoff returning 1) select count(*)::int into v_race  from d;
  with d as (delete from lobbies          where created_at < v_cutoff returning 1) select count(*)::int into v_lobby from d;
  return jsonb_build_object('uno_rooms', v_uno, 'race_lobbies', v_race, 'lobbies', v_lobby);
end$$;
grant execute on function cleanup_old_rooms() to anon, authenticated;


create or replace function cleanup_old_uno_rooms() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from uno_rooms where code not in (
    select distinct code from uno_room_members where last_seen >= now() - interval '2 minutes'
  ) and updated_at < now() - interval '2 minutes';
  delete from uno_rooms where updated_at < now() - interval '2 hours';
end$$;

create or replace function cleanup_old_race_lobbies() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from race_lobbies where (state->>'started')::boolean = true and updated_at < now() - interval '30 minutes';
  delete from race_lobbies where updated_at < now() - interval '1 hour';
end$$;

create or replace function cleanup_old_lobbies() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from lobbies where updated_at < now() - interval '20 minutes';
end$$;

create or replace function cleanup_old_suika_scores() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from suika_scores where created_at < (now() - interval '365 days') and score < 500;
end$$;


-- =============================================================================
-- 10) ERSTKONFIGURATION
-- =============================================================================
-- Damit das Dev-Panel im Frontend funktioniert, muss MINDESTENS EIN Account
-- per Hand die Rolle 'dev' bekommen. Danach kann der Dev andere Nutzer per
-- account_admin_set_role zu 'support' oder 'dev' machen.
--
--   update accounts set role = 'dev' where username = 'nico';
--
-- Rolle wegnehmen:
--   update accounts set role = null where username = 'irgendwer';
--
-- Audit-Log einsehen (nur direkt in Supabase, anon hat keinen Zugriff):
--   select * from account_admin_audit order by created_at desc limit 100;
-- =============================================================================


-- #############################################################################
-- ## QUELLE: schema/10_chess.sql
-- #############################################################################

-- =============================================================================
--  SCHACH – Online-Multiplayer
-- =============================================================================
--  Self-contained & idempotent: kann allein ODER als Teil von SETUP_COMPLETE.sql
--  (via scripts/build_setup.mjs) ausgeführt werden. Mehrfach ausführbar.
--
--  Modell (siehe Vault [[Online-Offline-System]]): ein Raum = eine Zeile mit
--  jsonb-`state` + optimistic-locking via `version`. Zwei Spieler, Host = Weiß,
--  Gast = Schwarz. Warteraum (phase 'waiting'→'ready'→'playing').
--  Aufrufer: games/chess/net.js
-- =============================================================================

-- ── Tabelle ──────────────────────────────────────────────────────────────────
create table if not exists chess_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text unique,
  is_public  boolean not null default true,
  state      jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chess_rooms_created_idx on chess_rooms(created_at);

-- ── RLS + Policy (Zugriff über Client + RPC) ────────────────────────────────
alter table chess_rooms enable row level security;
do $$ begin
  create policy "chess_rooms all" on chess_rooms
    for all to anon, authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;

-- ── updated_at-Trigger (set_updated_at kommt aus 00_core.sql; hier zur
--    Sicherheit nochmal, falls diese Datei einzeln ausgeführt wird) ──────────
create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;
do $$ begin
  create trigger trg_chess_updated_at before update on chess_rooms
    for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;

-- Realtime-Publikation
do $$ begin
  alter publication supabase_realtime add table chess_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ── Code-Generator (4 Zeichen, gut lesbar – keine 0/O/1/I) ──────────────────
create or replace function chess_gen_code() returns text as $$
declare
  chars  text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  tries  int := 0;
begin
  loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    exit when not exists (select 1 from chess_rooms r where r.code = v_code);
    tries := tries + 1;
    if tries > 50 then v_code := v_code || floor(random()*9)::text; exit; end if;
  end loop;
  return v_code;
end;
$$ language plpgsql;

-- ── Raum erstellen (Host = Weiß, phase 'waiting') ───────────────────────────
create or replace function chess_create_room(
  p_player_id text, p_player_name text, p_state jsonb, p_is_public boolean default true
) returns table(room_id uuid, room_code text) as $$
declare
  v_code text := chess_gen_code();
  v_id   uuid;
  v_state jsonb;
  v_now  bigint := extract(epoch from now())::bigint;
begin
  v_state := p_state
    || jsonb_build_object(
         'phase', 'waiting',
         'players', jsonb_build_array(
            jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                               'color', 'w', 'seat', 0, 'lastSeen', v_now)
         )
       );
  insert into chess_rooms(code, is_public, state, version)
  values (v_code, coalesce(p_is_public, true), v_state, 1)
  returning id into v_id;
  return query select v_id, v_code;
end;
$$ language plpgsql;

-- ── Raum beitreten (Gast = Schwarz; Re-Join = reconnect; phase 'ready') ─────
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
  if v_room.id is null then raise exception 'Lobby nicht gefunden'; end if;
  v_state := v_room.state;
  v_players := coalesce(v_state->'players', '[]'::jsonb);
  v_count := jsonb_array_length(v_players);
  select exists(select 1 from jsonb_array_elements(v_players) e where e->>'id' = p_player_id) into v_exists;
  if v_exists then
    v_players := (select jsonb_agg(case when e->>'id' = p_player_id
             then e || jsonb_build_object('lastSeen', v_now) else e end)
      from jsonb_array_elements(v_players) e);
    v_state := jsonb_set(v_state, '{players}', v_players);
    update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
    return query select v_room.id; return;
  end if;
  if v_count >= 2 then raise exception 'Lobby ist voll'; end if;
  v_players := v_players || jsonb_build_array(
     jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                        'color', 'b', 'seat', 1, 'lastSeen', v_now));
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"ready"');
  update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
  return query select v_room.id;
end;
$$ language plpgsql;

-- ── State setzen (optimistic locking) ───────────────────────────────────────
create or replace function chess_set_state(
  p_room_id uuid, p_player_id text, p_expected_version int, p_new_state jsonb
) returns int as $$
declare
  v_room chess_rooms; v_new int; v_is_member boolean;
begin
  select * into v_room from chess_rooms where id = p_room_id for update;
  if v_room.id is null then raise exception 'Raum existiert nicht'; end if;
  select exists(select 1 from jsonb_array_elements(coalesce(v_room.state->'players','[]'::jsonb)) e
    where e->>'id' = p_player_id) into v_is_member;
  if not v_is_member then raise exception 'Kein Mitglied dieses Raums'; end if;
  if v_room.version <> p_expected_version then
    raise exception 'version mismatch (have %, expected %)', v_room.version, p_expected_version;
  end if;
  v_new := v_room.version + 1;
  update chess_rooms set state = p_new_state, version = v_new where id = p_room_id;
  return v_new;
end;
$$ language plpgsql;

-- ── Heartbeat (lastSeen, ohne version zu erhöhen) ───────────────────────────
create or replace function chess_heartbeat(p_room_id uuid, p_player_id text) returns void as $$
declare
  v_room chess_rooms; v_players jsonb; v_now bigint := extract(epoch from now())::bigint;
begin
  select * into v_room from chess_rooms where id = p_room_id;
  if v_room.id is null then return; end if;
  v_players := (select jsonb_agg(case when e->>'id' = p_player_id
           then e || jsonb_build_object('lastSeen', v_now) else e end)
    from jsonb_array_elements(coalesce(v_room.state->'players','[]'::jsonb)) e);
  if v_players is null then return; end if;
  update chess_rooms set state = jsonb_set(v_room.state, '{players}', v_players) where id = p_room_id;
end;
$$ language plpgsql;

-- ── Raum verlassen (markiert 'left'; letzter löscht den Raum) ───────────────
create or replace function chess_leave_room(p_room_id uuid, p_player_id text) returns void as $$
declare
  v_room chess_rooms; v_players jsonb; v_state jsonb;
begin
  select * into v_room from chess_rooms where id = p_room_id;
  if v_room.id is null then return; end if;
  v_state := v_room.state;
  v_players := (select jsonb_agg(case when e->>'id' = p_player_id
           then e || jsonb_build_object('left', true) else e end)
    from jsonb_array_elements(coalesce(v_state->'players','[]'::jsonb)) e);
  if v_players is null then delete from chess_rooms where id = p_room_id; return; end if;
  if not exists (select 1 from jsonb_array_elements(v_players) e
                 where (e->>'left') is distinct from 'true') then
    delete from chess_rooms where id = p_room_id; return;
  end if;
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"left"');
  update chess_rooms set state = v_state, version = version + 1 where id = p_room_id;
end;
$$ language plpgsql;

-- ── Offene Lobbys (nur wartend, 1 Spieler, Host kürzlich aktiv) ─────────────
create or replace function chess_list_public()
returns table(code text, name text, seats_used int, created_at timestamptz) as $$
  select r.code,
         coalesce((r.state->'players'->0->>'name'), '—') as name,
         jsonb_array_length(coalesce(r.state->'players','[]'::jsonb)) as seats_used,
         r.created_at
  from chess_rooms r
  where r.is_public = true
    and r.state->>'phase' = 'waiting'
    and jsonb_array_length(coalesce(r.state->'players','[]'::jsonb)) = 1
    and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0)
        > extract(epoch from now())::bigint - 30
  order by r.created_at desc limit 30;
$$ language sql stable;

-- ── Aufräumen (alte / verlassene Räume) ─────────────────────────────────────
create or replace function chess_cleanup_abandoned() returns void as $$
declare v_now bigint := extract(epoch from now())::bigint;
begin
  delete from chess_rooms where created_at < now() - interval '6 hours';
  delete from chess_rooms r where r.state->>'phase' = 'waiting'
     and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0) < v_now - 60;
  delete from chess_rooms r where r.state->>'phase' = 'left';
  delete from chess_rooms r where r.created_at < now() - interval '2 minutes'
     and not exists (select 1 from jsonb_array_elements(coalesce(r.state->'players','[]'::jsonb)) e
       where coalesce((e->>'lastSeen')::bigint, 0) > v_now - 120);
end;
$$ language plpgsql;

-- ── Rechte ───────────────────────────────────────────────────────────────────
grant execute on function chess_create_room(text, text, jsonb, boolean) to anon, authenticated;
grant execute on function chess_join_room(text, text, text)             to anon, authenticated;
grant execute on function chess_set_state(uuid, text, int, jsonb)       to anon, authenticated;
grant execute on function chess_heartbeat(uuid, text)                   to anon, authenticated;
grant execute on function chess_leave_room(uuid, text)                  to anon, authenticated;
grant execute on function chess_list_public()                          to anon, authenticated;
grant execute on function chess_cleanup_abandoned()                    to anon, authenticated;
grant execute on function chess_gen_code()                             to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/20_battleships.sql
-- #############################################################################

-- =============================================================================
--  SCHIFFE VERSENKEN (Battleships) v2 – sicheres Online-Modell
-- =============================================================================
--  Self-contained & idempotent: allein ODER als Teil von SETUP_COMPLETE.sql
--  (via scripts/build_setup.mjs) ausführbar. Mehrfach ausführbar.
--
--  Sicheres Modell (siehe Vault [[Online-Offline-System]] + [[Battleships]]):
--  Schiffe liegen in der NICHT lesbaren Spalte `secret`; state enthält nur die
--  öffentliche Sicht. Trefferauswertung serverseitig in battleships_fire.
--  Aufrufer: games/battleships/net.js
-- =============================================================================

-- ── Tabelle (state = öffentlich, secret = Schiffe, NICHT lesbar) ────────────
create table if not exists battleships_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text unique,
  is_public  boolean not null default true,
  state      jsonb not null default '{}'::jsonb,
  secret     jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table battleships_rooms add column if not exists secret jsonb not null default '{}'::jsonb;

-- ── RLS: lesen öffentlich, ABER `secret` für anon NICHT lesbar ──────────────
alter table battleships_rooms enable row level security;
do $$ begin
  create policy "anon select battleships" on battleships_rooms
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
revoke select on battleships_rooms from anon, authenticated;
grant select (id, code, is_public, state, version, created_at, updated_at)
  on battleships_rooms to anon, authenticated;

-- ── updated_at-Trigger (set_updated_at kommt aus 00_core.sql) ───────────────
create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;
do $$ begin
  create trigger trg_battleships_updated_at before update on battleships_rooms
    for each row execute procedure set_updated_at();
exception when duplicate_object then null; end $$;

-- Realtime-Publikation
do $$ begin
  alter publication supabase_realtime add table battleships_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;

create or replace function _battleships_gen_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_alpha_len constant int := length(v_alphabet);
  v_code text := '';
begin
  for i in 1..4 loop
    v_code := v_code || substr(v_alphabet, 1 + floor(random() * v_alpha_len)::int, 1);
  end loop;
  return v_code;
end$$;

-- Raum anlegen: phase 'lobby', Ersteller = 1. Spieler (ohne Schiffe).
create or replace function battleships_create_room(
  p_is_public boolean, p_player_id text, p_player_name text)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path = public as $$
declare v_code text; v_id uuid; v_attempts int := 0; v_now bigint := extract(epoch from now())::bigint;
begin
  if char_length(coalesce(p_player_name,'')) < 2 then raise exception 'name too short'; end if;
  loop
    v_attempts := v_attempts + 1;
    if v_attempts > 30 then raise exception 'could not generate unique code'; end if;
    v_code := _battleships_gen_code();
    exit when not exists (select 1 from battleships_rooms where code = v_code);
  end loop;
  insert into battleships_rooms (code, is_public, state, secret, version)
  values (v_code, p_is_public,
    jsonb_build_object('phase','lobby',
      'players', jsonb_build_array(jsonb_build_object(
        'id',p_player_id,'name',left(p_player_name,14),'ready',false,
        'shots','[]'::jsonb,'sunk',0,'lastSeen',v_now)),
      'turnIdx',0,'winner',null,'lastShot',null),
    '{}'::jsonb, 1)
  returning id into v_id;
  return query select v_id, v_code;
end$$;

-- Beitreten (max. 2; Re-Join aktualisiert nur lastSeen = Heartbeat).
create or replace function battleships_join_room(
  p_code text, p_player_id text, p_player_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_players jsonb; v_new jsonb; v_now bigint := extract(epoch from now())::bigint;
begin
  select * into v_room from battleships_rooms where code = upper(p_code) for update;
  if not found then raise exception 'room not found'; end if;
  v_players := v_room.state->'players';
  if exists (select 1 from jsonb_array_elements(v_players) p where p->>'id'=p_player_id) then
    v_new := jsonb_set(v_room.state,'{players}',
      (select jsonb_agg(case when p->>'id'=p_player_id
        then jsonb_set(p,'{lastSeen}',to_jsonb(v_now)) else p end)
       from jsonb_array_elements(v_players) p));
    update battleships_rooms set state=v_new, version=version+1, updated_at=now() where id=v_room.id;
    return v_room.id;
  end if;
  if jsonb_array_length(v_players) >= 2 then raise exception 'room full'; end if;
  v_new := jsonb_set(v_room.state,'{players}',
    v_players || jsonb_build_array(jsonb_build_object(
      'id',p_player_id,'name',left(p_player_name,14),'ready',false,
      'shots','[]'::jsonb,'sunk',0,'lastSeen',v_now)));
  update battleships_rooms set state=v_new, version=version+1, updated_at=now() where id=v_room.id;
  return v_room.id;
end$$;

-- Namen in der Lobby ändern (eigener Eintrag).
create or replace function battleships_rename(p_room_id uuid, p_player_id text, p_name text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_new jsonb;
begin
  select * into v_room from battleships_rooms where id=p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  v_new := jsonb_set(v_room.state,'{players}',
    (select jsonb_agg(case when p->>'id'=p_player_id
       then jsonb_set(p,'{name}',to_jsonb(left(coalesce(p_name,'Spieler'),14))) else p end)
     from jsonb_array_elements(v_room.state->'players') p));
  update battleships_rooms set state=v_new, version=version+1, updated_at=now() where id=p_room_id;
  return v_room.version+1;
end$$;

-- Eigene Flotte (geheim) ablegen + ready. Beide ready -> phase 'playing'.
create or replace function battleships_place(p_room_id uuid, p_player_id text, p_ships jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_new jsonb; v_secret jsonb; v_cells int := 0; s jsonb;
begin
  select * into v_room from battleships_rooms where id=p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  if not exists (select 1 from jsonb_array_elements(v_room.state->'players') p where p->>'id'=p_player_id) then
    raise exception 'not in room'; end if;
  if jsonb_array_length(p_ships) <> 5 then raise exception 'fleet must have 5 ships'; end if;
  for s in select * from jsonb_array_elements(p_ships) loop
    v_cells := v_cells + jsonb_array_length(s->'cells');
  end loop;
  if v_cells <> 17 then raise exception 'fleet cells must total 17'; end if;
  v_secret := jsonb_set(v_room.secret, array[p_player_id], p_ships);
  v_new := jsonb_set(v_room.state,'{players}',
    (select jsonb_agg(case when p->>'id'=p_player_id
       then jsonb_set(p,'{ready}','true'::jsonb) else p end)
     from jsonb_array_elements(v_room.state->'players') p));
  if (select bool_and((p->>'ready')::boolean) from jsonb_array_elements(v_new->'players') p)
     and jsonb_array_length(v_new->'players') = 2 then
    v_new := jsonb_set(v_new,'{phase}','"playing"');
    v_new := jsonb_set(v_new,'{turnIdx}', to_jsonb(floor(random()*2)::int));
  end if;
  update battleships_rooms set state=v_new, secret=v_secret, version=version+1, updated_at=now() where id=p_room_id;
  return v_room.version+1;
end$$;

-- Schuss: serverseitige Trefferauswertung gegen geheime Gegner-Schiffe.
create or replace function battleships_fire(p_room_id uuid, p_player_id text, p_r int, p_c int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_room battleships_rooms%rowtype; v_state jsonb; v_players jsonb;
  v_me int; v_opp int; v_opp_id text; v_opp_ships jsonb;
  v_hit boolean := false; v_sunk jsonb := null; v_all boolean := false;
  v_shots jsonb; v_now bigint := extract(epoch from now())::bigint;
  ship jsonb; cell jsonb; hitcount int; total_sunk int := 0;
begin
  select * into v_room from battleships_rooms where id=p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  v_state := v_room.state;
  if v_state->>'phase' <> 'playing' then raise exception 'not in playing phase'; end if;
  v_players := v_state->'players';
  select (idx-1) into v_me from jsonb_array_elements(v_players) with ordinality e(p,idx) where p->>'id'=p_player_id;
  if v_me is null then raise exception 'not in room'; end if;
  if (v_state->>'turnIdx')::int <> v_me then raise exception 'not your turn'; end if;
  v_opp := 1 - v_me;
  v_opp_id := v_players->v_opp->>'id';
  v_opp_ships := v_room.secret->v_opp_id;
  if v_opp_ships is null then raise exception 'opponent not ready'; end if;
  v_shots := v_players->v_me->'shots';
  if exists (select 1 from jsonb_array_elements(v_shots) sh
             where (sh->>'r')::int=p_r and (sh->>'c')::int=p_c) then
    raise exception 'already shot';
  end if;
  for ship in select * from jsonb_array_elements(v_opp_ships) loop
    for cell in select * from jsonb_array_elements(ship->'cells') loop
      if (cell->0)::int = p_r and (cell->1)::int = p_c then v_hit := true; end if;
    end loop;
  end loop;
  v_shots := v_shots || jsonb_build_array(jsonb_build_object('r',p_r,'c',p_c,'hit',v_hit));
  v_players := jsonb_set(v_players, array[v_me::text,'shots'], v_shots);
  for ship in select * from jsonb_array_elements(v_opp_ships) loop
    hitcount := 0;
    for cell in select * from jsonb_array_elements(ship->'cells') loop
      if exists (select 1 from jsonb_array_elements(v_shots) sh
                 where (sh->>'r')::int=(cell->0)::int and (sh->>'c')::int=(cell->1)::int and (sh->>'hit')::boolean) then
        hitcount := hitcount + 1;
      end if;
    end loop;
    if hitcount >= jsonb_array_length(ship->'cells') then
      total_sunk := total_sunk + 1;
      if (ship->'cells') @> jsonb_build_array(jsonb_build_array(p_r,p_c)) then v_sunk := ship; end if;
    end if;
  end loop;
  v_players := jsonb_set(v_players, array[v_me::text,'sunk'], to_jsonb(total_sunk));
  v_players := jsonb_set(v_players, array[v_me::text,'lastSeen'], to_jsonb(v_now));
  v_state := jsonb_set(v_state,'{players}', v_players);
  v_state := jsonb_set(v_state,'{lastShot}',
    jsonb_build_object('shooterId',p_player_id,'r',p_r,'c',p_c,'hit',v_hit,'sunk', v_sunk is not null));
  v_all := total_sunk >= 5;
  if v_all then
    v_state := jsonb_set(v_state,'{phase}','"won"');
    v_state := jsonb_set(v_state,'{winner}', to_jsonb(p_player_id));
    v_state := jsonb_set(v_state,'{reveal}', v_room.secret);
  elsif not v_hit then
    v_state := jsonb_set(v_state,'{turnIdx}', to_jsonb(v_opp));
  end if;
  update battleships_rooms set state=v_state, version=version+1, updated_at=now() where id=p_room_id;
  return jsonb_build_object('hit',v_hit,'sunk', v_sunk, 'allSunk', v_all, 'version', v_room.version+1);
end$$;

-- Raum verlassen: letzter löscht; sonst gewinnt der Verbleibende (im Spiel).
create or replace function battleships_leave_room(p_room_id uuid, p_player_id text)
returns void language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype; v_players jsonb; v_new_state jsonb;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then return; end if;
  v_players := (select coalesce(jsonb_agg(p), '[]'::jsonb)
                from jsonb_array_elements(v_room.state->'players') p where p->>'id' <> p_player_id);
  if jsonb_array_length(v_players) = 0 then
    delete from battleships_rooms where id = p_room_id;
  else
    v_new_state := jsonb_set(v_room.state, '{players}', v_players);
    if (v_room.state->>'phase') in ('placing','playing') then
      v_new_state := jsonb_set(v_new_state, '{phase}', '"won"'::jsonb);
      v_new_state := jsonb_set(v_new_state, '{winner}', v_players->0->'id');
    end if;
    update battleships_rooms set state = v_new_state, version = version + 1, updated_at = now() where id = p_room_id;
  end if;
end$$;

-- Offene öffentliche Räume für die Lobby-Liste.
create or replace function battleships_list_public()
returns table(id uuid, code text, seats_used integer, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.code, jsonb_array_length(r.state->'players') as seats_used, r.updated_at
  from battleships_rooms r
  where r.is_public = true
    and r.updated_at > now() - interval '10 minutes'
    and jsonb_array_length(r.state->'players') < 2
  order by r.updated_at desc limit 30;
$$;

-- Verwaiste Räume (>10 min) aufräumen.
create or replace function battleships_cleanup_abandoned() returns integer
language sql security definer set search_path = public as $$
  with deleted as (
    delete from battleships_rooms where updated_at < now() - interval '10 minutes' returning 1
  ) select count(*)::int from deleted;
$$;

grant execute on function _battleships_gen_code()                          to anon, authenticated;
grant execute on function battleships_create_room(boolean, text, text)     to anon, authenticated;
grant execute on function battleships_join_room(text, text, text)          to anon, authenticated;
grant execute on function battleships_rename(uuid, text, text)             to anon, authenticated;
grant execute on function battleships_place(uuid, text, jsonb)             to anon, authenticated;
grant execute on function battleships_fire(uuid, text, int, int)           to anon, authenticated;
grant execute on function battleships_leave_room(uuid, text)               to anon, authenticated;
grant execute on function battleships_list_public()                        to anon, authenticated;
grant execute on function battleships_cleanup_abandoned()                  to anon, authenticated;
