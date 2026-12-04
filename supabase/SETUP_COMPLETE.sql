-- =============================================================================
-- SETUP_COMPLETE.sql — GENERIERT, nicht von Hand bearbeiten!
-- =============================================================================
-- Komplettes idempotentes Supabase-Setup „zum Umziehen" (kompletter Aufbau in
-- einem Rutsch). Automatisch zusammengebaut aus supabase/schema/ via
--   node scripts/build_setup.mjs
-- Quelle der Wahrheit sind die Einzeldateien (eine pro Bereich/Spiel):
--   • schema/00_core.sql
--   • schema/05_social.sql
--   • schema/10_chess.sql
--   • schema/20_battleships.sql
--   • schema/30_turborush_time_trials.sql
--   • schema/40_admin_console_and_tournaments.sql
--   • schema/45_secret_reward_codes.sql
--   • schema/46_private_secret_backgrounds.sql
--   • schema/50_account_rewards.sql
--   • schema/55_game_rooms.sql
--   • schema/56_wordle_daily.sql
--   • schema/57_estimation_factor_results.sql
--   • schema/58_custom_avatars.sql
--   • schema/59_spioniro_online_rooms.sql
--   • schema/60_estimation_questions.sql
--   • schema/61_sudoku_daily.sql
--   • schema/62_draw_guess.sql
--   • schema/63_room_codes.sql
--   • schema/64_stille_post.sql
--   • schema/65_blockboom.sql
--   • schema/66_suika_friends.sql
--   • schema/67_admin_account_activity.sql
--   • schema/68_solitaire.sql
--   • schema/69_wordle_progress.sql
--   • schema/70_chess_bot_progress.sql
--   • schema/71_account_game_state.sql
--   • schema/72_room_reentry.sql
--   • schema/73_geoguessr.sql
--   • schema/74_geo_rooms.sql
--   • schema/75_more_avatars.sql
--   • schema/76_g2048.sql
--   • schema/77_account_bans.sql
--   • schema/78_minesweeper.sql
--   • schema/79_support_badge.sql
--   • schema/80_online_activity.sql
--   • schema/81_sync_und_aufraeumen.sql
--   • schema/82_rush.sql
--   • schema/83_feedback.sql
--   • schema/84_billiard.sql
--   • schema/85_sicherheit.sql
--   • schema/86_one_in_a_million.sql
--   • schema/87_chat_typing.sql
--   • schema/88_progression.sql
--   • schema/89_admin_konsole.sql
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

-- ── Fehlversuch-Bremse für Konto-Codes (SEC-001) ─────────────────────────────
-- Ein Code hat nur 4 Zeichen (36^4 ≈ 1,7 Mio.). Ohne Bremse ließe er sich über
-- jede RPC mit (username, code) durchprobieren. ALLE Code-Prüfungen laufen
-- deshalb über private.code_matches(hash, code).
--
-- Warum Sequenzen statt einer Zähler-Tabelle: Eine falsche Eingabe endet fast
-- immer mit `raise exception`, und die macht jedes UPDATE in derselben
-- Transaktion rückgängig. nextval()/setval() werden NICHT zurückgerollt – der
-- Zähler überlebt also den Fehler.
--
-- Aufbau: 1024 Sequenzen private.code_fail_0..1023. Der Bucket ergibt sich aus
-- dem bcrypt-Hash (eindeutig je Konto, ändert sich mit jedem neuen Code). Der
-- Sequenzwert kodiert Zeitfenster und Anzahl: fenster * 1e6 + fehlversuche.
-- Grenze: 20 Fehlversuche je 15-Minuten-Fenster, danach wird jede Prüfung für
-- dieses Konto bis zum nächsten Fenster abgelehnt (auch mit richtigem Code,
-- sonst wäre die Sperre wirkungslos). Teilen sich zwei Konten einen Bucket,
-- trifft eine laufende Attacke beide – bewusst in Kauf genommen.
create schema if not exists private;
do $$ begin
  for i in 0..1023 loop
    execute pg_catalog.format('create sequence if not exists private.code_fail_%s as bigint minvalue 0 start with 0', i);
    execute pg_catalog.format('revoke all on sequence private.code_fail_%s from public', i);
  end loop;
end $$;

create or replace function private.code_fail_seq(p_hash text) returns regclass
language sql stable set search_path = '' as $$
  select pg_catalog.format('private.code_fail_%s', pg_catalog.hashtext(p_hash) & 1023)::regclass
$$;

create or replace function private.code_matches(p_hash text, p_code text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  c_limit  constant int := 20;
  v_base   bigint := (pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / 900))::bigint * 1000000;
  v_seq    regclass;
  v_last   bigint;
begin
  if p_hash is null or p_hash = '' then return false; end if;
  v_seq := private.code_fail_seq(p_hash);
  v_last := pg_catalog.pg_sequence_last_value(v_seq);
  if v_last is not null and v_last - v_base >= c_limit then
    raise exception 'Zu viele falsche Codes. Bitte in 15 Minuten erneut versuchen.'
      using errcode = 'P0001', hint = 'too many attempts';
  end if;
  if p_hash = extensions.crypt(coalesce(p_code, ''), p_hash) then return true; end if;
  v_last := pg_catalog.nextval(v_seq);
  if v_last <= v_base then perform pg_catalog.setval(v_seq, v_base + 1); end if;
  return false;
end $$;
revoke all on function private.code_fail_seq(text) from public;
revoke all on function private.code_matches(text, text) from public;

-- ── Bremse für neue Konten (SEC-002) ─────────────────────────────────────────
-- Höchstens 10 neue Konten je Anschluss und Stunde, 60 insgesamt je Stunde.
-- Die IP kommt aus dem Header, den Cloudflare vor api.spioniro.de setzt
-- (cf-connecting-ip, nicht fälschbar). Gespeichert wird nur ein SHA-256-Hash aus
-- IP + Tagesdatum, nach 24 Stunden gelöscht. Scheitert die Registrierung
-- (z. B. Name vergeben), rollt der Eintrag mit zurück und zählt nicht.
create table if not exists private.signup_rate (
  ip_hash    bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists signup_rate_lookup_idx on private.signup_rate (ip_hash, created_at);
revoke all on private.signup_rate from public;

create or replace function private.client_ip() returns text
language plpgsql stable set search_path = '' as $$
declare v_h jsonb;
begin
  begin
    v_h := nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb;
  exception when others then return null;
  end;
  if v_h is null then return null; end if;
  return coalesce(nullif(v_h->>'cf-connecting-ip', ''),
                  nullif(pg_catalog.btrim(pg_catalog.split_part(coalesce(v_h->>'x-forwarded-for', ''), ',', 1)), ''),
                  nullif(v_h->>'x-real-ip', ''));
end $$;

create or replace function private.signup_rate_check() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ip   text := private.client_ip();
  v_hash bytea := '\x00'::bytea;
begin
  delete from private.signup_rate where created_at < pg_catalog.now() - interval '1 day';
  if (select count(*) from private.signup_rate where created_at > pg_catalog.now() - interval '1 hour') >= 60 then
    raise exception 'Gerade werden sehr viele Konten erstellt. Bitte versuche es in einer Stunde erneut.';
  end if;
  if v_ip is not null then
    v_hash := extensions.digest(v_ip || '|' || pg_catalog.to_char(pg_catalog.now() at time zone 'UTC', 'YYYY-MM-DD'), 'sha256');
    if (select count(*) from private.signup_rate r
        where r.ip_hash = v_hash and r.created_at > pg_catalog.now() - interval '1 hour') >= 10 then
      raise exception 'Zu viele neue Konten von diesem Anschluss. Bitte versuche es in einer Stunde erneut.';
    end if;
  end if;
  insert into private.signup_rate(ip_hash) values (v_hash);
end $$;
revoke all on function private.client_ip() from public;
revoke all on function private.signup_rate_check() from public;


-- =============================================================================
-- 3) TABELLEN
-- =============================================================================

-- ── Accounts ────────────────────────────────────────────────────────────────
create table if not exists accounts (
  id                   uuid not null default gen_random_uuid(),
  username             text primary key,
  display_name         text not null,
  avatar               text not null default '',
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
alter table accounts add column if not exists avatar text not null default '';
alter table accounts alter column avatar set default '';
alter table accounts alter column balance_cents set default 100000;
alter table accounts add column if not exists locked boolean not null default false;
-- Bann-System (siehe schema/77_account_bans.sql): locked = komplett gesperrt, ban_name = Name unzulässig
-- (Name wurde zu „Player12345“, Account unbenutzbar bis zur Namensänderung), ban_leaderboard = aus allen
-- Bestenlisten ausgeschlossen (Rekorde gelöscht). ban_reason wird dem Spieler angezeigt.
alter table accounts add column if not exists ban_name boolean not null default false;
alter table accounts add column if not exists ban_name_prev text;
alter table accounts add column if not exists ban_leaderboard boolean not null default false;
alter table accounts add column if not exists ban_reason text;
alter table accounts add column if not exists banned_at timestamptz;
alter table accounts add column if not exists banned_by text;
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
  balance_cents    bigint not null check (balance_cents >= 0 and balance_cents <= 1000000000000000),
  created_at       timestamptz default now(),
  role             text check (role in ('dev','support')),
  account_verified boolean not null default false,
  account_id       uuid,
  account_username text
);
alter table casino_scores add column if not exists account_id uuid;
alter table casino_scores add column if not exists account_username text;
alter table casino_scores alter column balance_cents type bigint;
alter table casino_scores drop constraint if exists casino_scores_balance_cents_check;
alter table casino_scores add constraint casino_scores_balance_cents_check
  check (balance_cents >= 0 and balance_cents <= 1000000000000000);

-- Alte verifizierte Casino-Zeilen hatten teilweise noch keine Account-ID.
-- Eindeutige Anzeigenamen werden einmalig zugeordnet und ihr Bestwert in den
-- Account übernommen. Mehrdeutige Namen bleiben unangetastet im Altbestand.
with unique_display_names as (
  select lower(trim(display_name)) as display_key, min(id::text)::uuid as account_id
  from accounts
  group by lower(trim(display_name))
  having count(*) = 1
), mapped as (
  select a.id as account_id, max(cs.balance_cents) as best_balance
  from casino_scores cs
  join accounts a on a.id = cs.account_id or a.username = cs.account_username
  where cs.account_verified = true
  group by a.id
  union all
  select u.account_id, max(cs.balance_cents)
  from casino_scores cs
  join unique_display_names u on u.display_key = lower(trim(cs.name))
  where cs.account_verified = true and cs.account_id is null and cs.account_username is null
  group by u.account_id
), best_per_account as (
  select account_id, max(best_balance) as best_balance from mapped group by account_id
)
update accounts a
set highscores = jsonb_set(
  coalesce(a.highscores, '{}'::jsonb),
  '{casino}',
  to_jsonb(greatest(coalesce((a.highscores->>'casino')::bigint, 0), b.best_balance)),
  true
)
from best_per_account b
where a.id = b.account_id;

with unique_display_names as (
  select lower(trim(display_name)) as display_key, min(id::text)::uuid as account_id
  from accounts
  group by lower(trim(display_name))
  having count(*) = 1
), candidates as (
  select cs.id,
         coalesce(by_id.id, by_username.id, by_name.account_id) as mapped_account_id,
         row_number() over (
           partition by coalesce(by_id.id, by_username.id, by_name.account_id)
           order by (cs.account_id is not null) desc, cs.balance_cents desc, cs.id asc
         ) as row_number
  from casino_scores cs
  left join accounts by_id on by_id.id = cs.account_id
  left join accounts by_username on cs.account_id is null and by_username.username = cs.account_username
  left join unique_display_names by_name on cs.account_id is null and cs.account_username is null
    and by_name.display_key = lower(trim(cs.name))
  where cs.account_verified = true
)
delete from casino_scores cs
using candidates c
where cs.id = c.id and c.mapped_account_id is not null and c.row_number > 1;

with unique_display_names as (
  select lower(trim(display_name)) as display_key, min(id::text)::uuid as account_id
  from accounts
  group by lower(trim(display_name))
  having count(*) = 1
)
update casino_scores cs
set account_id = a.id,
    account_username = a.username,
    name = left(a.display_name, 14),
    balance_cents = greatest(cs.balance_cents, coalesce((a.highscores->>'casino')::bigint, 0))
from accounts a
left join unique_display_names u on u.account_id = a.id
where cs.account_verified = true
  and (cs.account_id = a.id
    or (cs.account_id is null and cs.account_username = a.username)
    or (cs.account_id is null and cs.account_username is null and u.display_key = lower(trim(cs.name))));

update casino_scores cs
set
  account_id = a.id,
  account_username = a.username,
  name = left(a.display_name, 14)
from accounts a
where cs.account_verified = true
  and (
    cs.account_id = a.id
    or (cs.account_id is null and cs.account_username = a.username)
  );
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
alter table lobby_members add column if not exists client_id text;
alter table lobby_members add column if not exists emoji text;
alter table lobby_members add column if not exists is_host boolean not null default false;
alter table lobby_members add column if not exists joined_at bigint not null default 0;
create index if not exists lobby_members_code_client_idx on lobby_members (code, client_id);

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

-- suika_scores: alte Bestenliste, nur noch lesbar (keine Einträge mehr vom Client).
do $$ begin
  create policy "suika_scores anon select" on suika_scores
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;

-- Multiplayer-Räume (SEC-003): nur LESEN direkt (Polling + Realtime brauchen
-- eine SELECT-Policy). Schreiben ausschließlich über SECURITY-DEFINER-RPCs in
-- schema/85_sicherheit.sql (uno_room_*, race_*), die Code, Größe und Form prüfen.
-- lobbies/lobby_members/poker_rooms nutzt kein Client mehr → keine Policy, kein Zugriff.
do $$ begin
  create policy "uno_rooms read" on uno_rooms for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "uno_room_members read" on uno_room_members for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_lobbies read" on race_lobbies for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_positions read" on race_positions for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
revoke insert, update, delete, truncate on suika_scores, lobbies, lobby_members, uno_rooms,
  uno_room_members, race_lobbies, race_positions, poker_rooms from anon, authenticated;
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
  if length(trim(p_display_name)) > 20 then raise exception 'Anzeigename max. 20 Zeichen'; end if;
  perform private.signup_rate_check();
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
  role text, last_name_change_at timestamptz, last_code_change_at timestamptz,
  ban_name boolean, ban_name_prev text, ban_leaderboard boolean, ban_reason text
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_user text := lower(trim(p_username)); v_code text := upper(trim(p_code)); v_acc record;
begin
  select * into v_acc from accounts where accounts.username = v_user;
  -- Eine Meldung für beide Fälle und gleiche Laufzeit (Dummy-bcrypt): verrät nicht, ob es den Namen gibt.
  if not found then
    perform crypt(coalesce(v_code, ''), gen_salt('bf'));
    raise exception 'Benutzername oder Code falsch';
  end if;
  if not private.code_matches(v_acc.code_hash, v_code) then
    raise exception 'Benutzername oder Code falsch';
  end if;
  -- Gesperrt: erst nach richtigem Code melden (der Grund geht nur an den Besitzer), Grund steht im DETAIL
  if coalesce(v_acc.locked, false) then
    raise exception 'Account gesperrt' using detail = coalesce(v_acc.ban_reason, '');
  end if;
  update accounts set last_seen_at = now() where accounts.username = v_user;
  -- ban_name: Login klappt bewusst, damit der Spieler seinen Namen ändern kann (Rest ist gesperrt)
  return query select v_acc.id, v_acc.username, v_acc.display_name, nullif(v_acc.avatar, ''),
    coalesce(v_acc.balance_cents, 0)::bigint, coalesce(v_acc.highscores, '{}'::jsonb),
    v_acc.role, v_acc.last_name_change_at, v_acc.last_code_change_at,
    coalesce(v_acc.ban_name, false), v_acc.ban_name_prev, coalesce(v_acc.ban_leaderboard, false), v_acc.ban_reason;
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
  if not private.code_matches(v_a.code_hash, v_code) then raise exception 'wrong code'; end if;
  if coalesce(v_a.ban_name, false) then raise exception 'name ban: Bitte zuerst deinen Namen ändern'; end if;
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
  if not private.code_matches(v_a.code_hash, v_code) then raise exception 'wrong code'; end if;
  if coalesce(v_a.ban_name, false) then
    -- Namensbann: keine Wartezeit, aber es muss ein wirklich anderer Name sein (nicht der gebannte,
    -- nicht wieder „Player12345“, nicht derselbe Name mit anderen Ziffern/Zeichen).
    if v_new ~* '^player[0-9]*$'
       or lower(v_new) = lower(v_a.display_name)
       or regexp_replace(lower(v_new), '[^a-zäöüß]', '', 'g') = regexp_replace(lower(coalesce(v_a.ban_name_prev, '')), '[^a-zäöüß]', '', 'g')
       or lower(v_new) = lower(coalesce(v_a.ban_name_prev, '')) then
      raise exception 'Dieser Name ist nicht zulässig – bitte wähle einen anderen Namen.';
    end if;
    update accounts set display_name = v_new, last_name_change_at = now(), ban_name = false, ban_name_prev = null,
      ban_reason = case when coalesce(locked, false) or coalesce(ban_leaderboard, false) then ban_reason else null end
    where username = v_username;
    insert into account_admin_audit (admin_username, target_username, action)
      values ('system', v_username, 'name_ban:erledigt');
  else
    if v_a.last_name_change_at is not null and v_a.last_name_change_at > now() - interval '7 days' then
      raise exception 'name can only be changed every 7 days';
    end if;
    update accounts set display_name = v_new, last_name_change_at = now() where username = v_username;
  end if;
  update casino_scores
  set name = left(v_new, 14)
  where account_verified = true
    and (account_id = v_a.id or account_username = v_a.username);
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
  if v_acc.code_hash is null or not (private.code_matches(v_acc.code_hash, upper(trim(p_code)))) then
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
  if not private.code_matches(v_a.code_hash, v_code) then raise exception 'wrong code'; end if;
  delete from accounts where username = v_username;
end$$;
grant execute on function account_delete(text, text) to anon, authenticated;


drop function if exists account_highscores_top(text, int);
create or replace function account_highscores_top(p_game text, p_limit int default 50)
returns table(user_id uuid, username text, display_name text, avatar text, score bigint, last_seen_at timestamptz, role text)
language sql security definer set search_path = public, extensions as $$
  select a.id, a.username, a.display_name, nullif(a.avatar, ''),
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
    values (v_acc.display_name, least(coalesce(v_acc.balance_cents, 0), 1000000000000000)::bigint, v_acc.role, true, v_acc.id, v_acc.username)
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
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
declare v_acc record; v_name text;
begin
  if p_balance is null or p_balance < 0 or p_balance > 1000000000000000 then raise exception 'Ungültiger Betrag'; end if;
  select * into v_acc from accounts where username = lower(trim(p_username));
  if not found or v_acc.code_hash is null or not (private.code_matches(v_acc.code_hash, upper(trim(p_code)))) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  v_name := left(trim(coalesce(v_acc.display_name, v_acc.username, p_name, '')), 14);
  if length(v_name) < 2 then raise exception 'Name 2-14 Zeichen'; end if;

  update accounts
  set highscores = jsonb_set(
    coalesce(highscores, '{}'::jsonb), '{casino}',
    to_jsonb(greatest(coalesce((highscores->>'casino')::bigint, 0), p_balance)), true
  )
  where id = v_acc.id;

  delete from casino_scores
  where account_verified = true
    and account_id is distinct from v_acc.id
    and account_username = v_acc.username;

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
-- ## QUELLE: schema/05_social.sql
-- #############################################################################

-- =============================================================================
--  ZENTRALE SOCIAL-SCHICHT
-- =============================================================================
--  Die Plattform nutzt eine eigene Account-Anmeldung (Username + 4er-Code) und
--  nicht Supabase Auth. Darum sind alle Social-Tabellen fuer anon/authenticated
--  direkt gesperrt. Ausschliesslich credential-gepruefte RPCs duerfen lesen und
--  schreiben; technische Identitaet ist immer accounts.id.

-- -----------------------------------------------------------------------------
-- Profil, Avatare und Badges
-- -----------------------------------------------------------------------------
create table if not exists avatars (
  id                  text primary key,
  type                text not null check (type in ('emoji', 'image', 'animated')),
  value               text not null,
  name                text not null,
  unlock_requirement  jsonb,
  created_at          timestamptz not null default now()
);

insert into avatars (id, type, value, name) values
  ('frog', 'emoji', '🐸', 'Frosch'),
  ('fox', 'emoji', '🦊', 'Fuchs'),
  ('panda', 'emoji', '🐼', 'Panda'),
  ('monkey', 'emoji', '🐵', 'Affe'),
  ('tiger', 'emoji', '🐯', 'Tiger'),
  ('ghost', 'emoji', '👻', 'Geist'),
  ('robot', 'emoji', '🤖', 'Roboter'),
  ('alien', 'emoji', '👽', 'Alien'),
  ('octopus', 'emoji', '🐙', 'Oktopus'),
  ('lion', 'emoji', '🦁', 'Loewe'),
  ('penguin', 'emoji', '🐧', 'Pinguin'),
  ('wolf', 'emoji', '🐺', 'Wolf'),
  ('unicorn', 'emoji', '🦄', 'Einhorn'),
  ('dragon', 'emoji', '🐲', 'Drache'),
  ('bee', 'emoji', '🐝', 'Biene')
on conflict (id) do update set
  type = excluded.type,
  value = excluded.value,
  name = excluded.name;

-- Breiter, zentral gepflegter Emoji-Katalog. Profilbilder werden nur aus
-- dieser Liste gewählt; freie Texteingabe ist absichtlich nicht vorgesehen.
with catalog(category, emojis) as (values
  ('smile', array['😀','😃','😄','😁','😆','😅','😂','🤣','🙂','🙃','😉','😊','😇','🥰','😘','😋','😛','😜','🤪','🤗','🤭','🤫','🤔','🫡','🤐','😐','😑','😶','😏','😒','🙄','😬','😌','😪','🤤','😴','😷','🤒','🤕','🤠','🥸','🤓','🧐','😕','🫤','😮','😲','🥺','😢','😭','😤','😠','😡','🤯','😳','🥶','🥵','😱','🤗','🫠']::text[]),
  ('animal', array['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🪲','🐞','🦋','🐌','🐛','🐜','🪰','🪱','🦗','🕷️','🦂','🐢','🐍','🦎','🐙','🦑','🦐','🦀','🐡','🐠','🐟','🐬','🐳','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🐘','🦛','🦏','🐪','🦒','🦘','🦬','🦥','🦦','🦫','🦚','🦜','🦢','🦩']::text[]),
  ('food', array['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🥦','🥬','🥒','🌶️','🫑','🌽','🥕','🫒','🧄','🧅','🥔','🍠','🥐','🥯','🍞','🥖','🥨','🧀','🥚','🍳','🧇','🥞','🥓','🥩','🍗','🌭','🍔','🍟','🍕','🌮','🌯','🥙','🧆','🍣','🍜','🍝','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🍫','🍬','🍭','☕','🫖','🥤','🧋','🍺','🍷']::text[]),
  ('sport', array['⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓','🏸','🏒','🏑','🥍','🏏','🪃','🥅','⛳','🪁','🏹','🎣','🥊','🥋','🎽','🛹','🛼','🛷','⛸️','🥌','🎿','🏂','🏋️','🤸','🏄','🏊','🚴','🏆','🥇','🥈','🥉','🎮','🕹️','🎲','🎯','🎳','♟️','🧩']::text[]),
  ('travel', array['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🛻','🚚','🚜','🏍️','🛵','🚲','🛴','🚨','🚠','🚂','🚆','🚇','🚊','✈️','🛩️','🛫','🚀','🛸','🚁','⛵','🚤','🛥️','🚢','⚓','🗺️','🗽','🗼','🏰','🏟️','🎡','🎢','⛲','🏖️','🏝️','🏜️','🏕️','⛰️','🏔️','🌋','🌃','🌅','🌄','🌈','🌊']::text[]),
  ('people', array['👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🫰','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','🫶','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','🧠','👀','👁️','👄','🫦','🧑','👩','👨','🧒','👶','🧙','🧚','🧛','🧜','🧝','🦸','🦹','🥷','👷','🧑‍🚀','🧑‍🎨','🧑‍💻','🧑‍🚒']::text[]),
  ('nature', array['🌱','🌿','☘️','🍀','🎍','🪴','🌵','🌴','🌳','🌲','🪵','🌾','🌷','🌹','🥀','🌺','🌸','🌼','🌻','🪻','🍄','🐚','🪨','🌍','🌎','🌏','🌑','🌒','🌓','🌔','🌕','🌖','🌗','🌘','🌙','🌞','🌝','🌛','🌜','☄️','🌠','🌌','☁️','⛅','⛈️','🌤️','🌦️','🌧️','🌨️','🌪️','🌫️','🌬️','💧','☔','🌊']::text[]),
  ('symbol', array['❤️','🩷','🧡','💛','💚','💙','🩵','💜','🤎','🖤','🩶','🤍','💔','❤️‍🔥','❤️‍🩹','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉️','☯️','☸️','✡️','♾️','⚛️','🆚','💯','‼️','⁉️','❓','❗','⭕','✅','❌','❎','➕','➖','➗','➰','〰️','✔️','☑️','🔘','🔴','🟠','🟡','🟢','🔵','🟣','🟤','⚫','⚪']::text[]),
  ('object', array['⌚','📱','💻','⌨️','🖥️','🖨️','🖱️','📷','📸','🎥','📺','📻','🎙️','🎧','🎤','🎹','🥁','🎷','🎺','🎸','🎻','🪕','🔔','⏰','⌛','💡','🔦','🕯️','🧯','🛒','🎁','🎈','🎉','🎊','🎀','🪄','🔮','🧿','🪬','🎨','🧵','🧶','👑','💍','💎','🔑','🗝️','🛡️','⚔️','🧲','🧪','🔬','🔭','📚','📖','✏️','📝','💰','💳','📦','⚙️','🧸','❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💖','💫','⭐','🌟','✨','⚡','🔥','❄️','☀️','🌙']::text[])
), expanded as (
  select c.category, e.value, e.ordinality
  from catalog c cross join lateral unnest(c.emojis) with ordinality as e(value, ordinality)
)
insert into avatars (id, type, value, name)
select category || '-catalog-' || lpad(ordinality::text, 3, '0'), 'emoji', value, value
from expanded e
where not exists (select 1 from avatars a where a.value = e.value)
on conflict (id) do update set value = excluded.value, name = excluded.name;

insert into avatars (id, type, value, name) values
  ('smile-happy', 'emoji', '😀', 'Fröhlich'),
  ('smile-laugh', 'emoji', '😂', 'Lachen'),
  ('smile-love', 'emoji', '😍', 'Verliebt'),
  ('smile-cool', 'emoji', '😎', 'Cool'),
  ('smile-star', 'emoji', '🤩', 'Begeistert'),
  ('smile-wink', 'emoji', '😉', 'Zwinkern'),
  ('smile-party', 'emoji', '🥳', 'Party'),
  ('smile-think', 'emoji', '🤔', 'Nachdenklich'),
  ('smile-shock', 'emoji', '😱', 'Erschrocken'),
  ('smile-angel', 'emoji', '😇', 'Engel'),
  ('smile-sleep', 'emoji', '😴', 'Müde'),
  ('smile-devil', 'emoji', '😈', 'Frech'),
  ('animal-dog', 'emoji', '🐶', 'Hund'),
  ('animal-cat', 'emoji', '🐱', 'Katze'),
  ('animal-mouse', 'emoji', '🐭', 'Maus'),
  ('animal-rabbit', 'emoji', '🐰', 'Hase'),
  ('animal-bear', 'emoji', '🐻', 'Bär'),
  ('animal-koala', 'emoji', '🐨', 'Koala'),
  ('animal-turtle', 'emoji', '🐢', 'Schildkröte'),
  ('animal-owl', 'emoji', '🦉', 'Eule'),
  ('animal-shark', 'emoji', '🦈', 'Hai'),
  ('animal-dolphin', 'emoji', '🐬', 'Delfin'),
  ('food-pizza', 'emoji', '🍕', 'Pizza'),
  ('food-burger', 'emoji', '🍔', 'Burger'),
  ('food-taco', 'emoji', '🌮', 'Taco'),
  ('food-sushi', 'emoji', '🍣', 'Sushi'),
  ('food-donut', 'emoji', '🍩', 'Donut'),
  ('food-cake', 'emoji', '🎂', 'Torte'),
  ('food-strawberry', 'emoji', '🍓', 'Erdbeere'),
  ('food-banana', 'emoji', '🍌', 'Banane'),
  ('food-watermelon', 'emoji', '🍉', 'Wassermelone'),
  ('food-avocado', 'emoji', '🥑', 'Avocado'),
  ('food-coffee', 'emoji', '☕', 'Kaffee'),
  ('sport-football', 'emoji', '⚽', 'Fußball'),
  ('sport-basketball', 'emoji', '🏀', 'Basketball'),
  ('sport-trophy', 'emoji', '🏆', 'Pokal'),
  ('sport-medal', 'emoji', '🥇', 'Goldmedaille'),
  ('sport-gamepad', 'emoji', '🎮', 'Gamepad'),
  ('sport-target', 'emoji', '🎯', 'Zielscheibe'),
  ('sport-puzzle', 'emoji', '🧩', 'Puzzle'),
  ('sport-chess', 'emoji', '♟️', 'Schach'),
  ('travel-car', 'emoji', '🚗', 'Auto'),
  ('travel-racer', 'emoji', '🏎️', 'Rennwagen'),
  ('travel-rocket', 'emoji', '🚀', 'Rakete'),
  ('travel-plane', 'emoji', '✈️', 'Flugzeug'),
  ('travel-boat', 'emoji', '⛵', 'Segelboot'),
  ('travel-rainbow', 'emoji', '🌈', 'Regenbogen'),
  ('travel-mountain', 'emoji', '🏔️', 'Berg'),
  ('object-fire', 'emoji', '🔥', 'Feuer'),
  ('object-diamond', 'emoji', '💎', 'Diamant'),
  ('object-crown', 'emoji', '👑', 'Krone'),
  ('object-magic', 'emoji', '🪄', 'Zauberstab'),
  ('object-guitar', 'emoji', '🎸', 'Gitarre'),
  ('object-palette', 'emoji', '🎨', 'Farbpalette'),
  ('object-gift', 'emoji', '🎁', 'Geschenk'),
  ('object-lightning', 'emoji', '⚡', 'Blitz'),
  ('object-star', 'emoji', '⭐', 'Stern')
on conflict (id) do update set
  type = excluded.type,
  value = excluded.value,
  name = excluded.name;

alter table accounts add column if not exists avatar_id text;
alter table accounts add column if not exists bio text;
alter table accounts add column if not exists status_text text;
alter table accounts add column if not exists default_join_permission text not null default 'INVITE_ONLY';
alter table accounts add column if not exists show_online_status text not null default 'FRIENDS';
alter table accounts add column if not exists show_current_game text not null default 'FRIENDS';
alter table accounts add column if not exists show_profile text not null default 'EVERYONE';
alter table accounts add column if not exists updated_at timestamptz not null default now();

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_avatar_id_fkey') then
    alter table accounts add constraint accounts_avatar_id_fkey
      foreign key (avatar_id) references avatars(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_join_permission_check') then
    alter table accounts add constraint accounts_join_permission_check
      check (default_join_permission in ('NOBODY', 'FRIENDS', 'INVITE_ONLY'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_show_online_check') then
    alter table accounts add constraint accounts_show_online_check
      check (show_online_status in ('EVERYONE', 'FRIENDS', 'NOBODY'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_show_game_check') then
    alter table accounts add constraint accounts_show_game_check
      check (show_current_game in ('EVERYONE', 'FRIENDS', 'NOBODY'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_show_profile_check') then
    alter table accounts add constraint accounts_show_profile_check
      check (show_profile in ('EVERYONE', 'FRIENDS', 'NOBODY'));
  end if;
end $$;
create index if not exists accounts_avatar_id_idx on accounts (avatar_id);
alter table accounts alter column default_join_permission set default 'INVITE_ONLY';

alter table accounts alter column avatar set default '';
update accounts set avatar = ''
where avatar_id is null and avatar = '🐸';
update accounts a
set avatar_id = av.id
from avatars av
where a.avatar_id is null and nullif(a.avatar, '') is not null and av.value = a.avatar;

create or replace function _social_assign_default_avatar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.avatar_id is null and nullif(trim(coalesce(new.avatar, '')), '') is null then
    select a.id into new.avatar_id
    from avatars a where a.type = 'emoji'
    order by md5(coalesce(new.username, '') || ':' || a.id)
    limit 1;
  end if;
  return new;
end $$;
revoke execute on function _social_assign_default_avatar() from public, anon, authenticated;
drop trigger if exists trg_accounts_default_avatar on accounts;
create trigger trg_accounts_default_avatar
  before insert or update of avatar_id, avatar on accounts
  for each row execute procedure _social_assign_default_avatar();

update accounts a set avatar_id = (
  select av.id from avatars av where av.type = 'emoji'
  order by md5(a.username || ':' || av.id) limit 1
)
where a.avatar_id is null and nullif(trim(coalesce(a.avatar, '')), '') is null;

create table if not exists user_badges (
  user_id     uuid not null references accounts(id) on delete cascade,
  badge_type  text not null check (badge_type in ('verified', 'developer')),
  created_at  timestamptz not null default now(),
  primary key (user_id, badge_type)
);

insert into user_badges (user_id, badge_type)
select id, 'verified' from accounts where role in ('dev', 'support')
on conflict do nothing;
insert into user_badges (user_id, badge_type)
select id, 'developer' from accounts where role = 'dev'
on conflict do nothing;

create or replace function _social_sync_role_badges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('dev', 'support') then
    insert into user_badges (user_id, badge_type) values (new.id, 'verified')
    on conflict do nothing;
  else
    delete from user_badges where user_id = new.id and badge_type = 'verified';
  end if;
  if new.role = 'dev' then
    insert into user_badges (user_id, badge_type) values (new.id, 'developer')
    on conflict do nothing;
  else
    delete from user_badges where user_id = new.id and badge_type = 'developer';
  end if;
  return new;
end $$;
revoke execute on function _social_sync_role_badges() from public, anon, authenticated;
do $$ begin
  create trigger trg_accounts_social_badges
    after insert or update of role on accounts
    for each row execute procedure _social_sync_role_badges();
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Freundschaften, Blockierungen, Presence, Einladungen, Chat und Rejoin
-- -----------------------------------------------------------------------------
create table if not exists friendships (
  id            uuid primary key default gen_random_uuid(),
  requester_id  uuid not null references accounts(id) on delete cascade,
  addressee_id  uuid not null references accounts(id) on delete cascade,
  status        text not null default 'pending'
                check (status in ('pending', 'accepted', 'declined')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index if not exists friendships_pair_uidx
  on friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on friendships (requester_id, status);
create index if not exists friendships_addressee_idx on friendships (addressee_id, status);

create table if not exists user_blocks (
  blocker_id  uuid not null references accounts(id) on delete cascade,
  blocked_id  uuid not null references accounts(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on user_blocks (blocked_id);

create table if not exists presence_sessions (
  user_id          uuid not null references accounts(id) on delete cascade,
  session_id       uuid not null,
  status           text not null default 'ONLINE'
                   check (status in ('ONLINE', 'IN_LOBBY', 'IN_GAME', 'AWAY')),
  game_id          text,
  lobby_id         text,
  match_id         text,
  join_url         text,
  join_permission  text not null default 'INVITE_ONLY'
                   check (join_permission in ('NOBODY', 'FRIENDS', 'INVITE_ONLY')),
  late_join        boolean not null default true,
  lobby_capacity   integer,
  lobby_size       integer,
  last_seen_at     timestamptz not null default now(),
  primary key (user_id, session_id)
);
create index if not exists presence_sessions_active_idx
  on presence_sessions (user_id, last_seen_at desc);
create index if not exists presence_sessions_lobby_idx
  on presence_sessions (game_id, lobby_id)
  where lobby_id is not null;

alter table presence_sessions alter column join_permission set default 'INVITE_ONLY';

create table if not exists game_invites (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references accounts(id) on delete cascade,
  receiver_id  uuid not null references accounts(id) on delete cascade,
  game_id      text not null,
  lobby_id     text,
  match_id     text,
  join_url     text not null,
  status       text not null default 'pending'
               check (status in ('pending', 'accepted', 'declined', 'expired')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '10 minutes'),
  updated_at   timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create index if not exists game_invites_receiver_idx
  on game_invites (receiver_id, status, created_at desc);
create index if not exists game_invites_sender_idx
  on game_invites (sender_id, status, created_at desc);
create unique index if not exists game_invites_pending_uidx
  on game_invites (sender_id, receiver_id, game_id, coalesce(lobby_id, ''))
  where status = 'pending';

create table if not exists messages (
  id           bigint generated always as identity primary key,
  sender_id    uuid not null references accounts(id) on delete cascade,
  receiver_id  uuid not null references accounts(id) on delete cascade,
  text         text,
  ciphertext   text,
  iv           text,
  salt         text,
  sender_key_id text,
  receiver_key_id text,
  encryption_version smallint,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> receiver_id)
);
-- Bestehende Installationen ohne Datenverlust auf E2EE umstellen. Alte
-- Klartextnachrichten werden vom neuen RPC nicht mehr ausgeliefert und durch
-- das bestehende 24-Stunden-Cleanup entfernt. Neue Zeilen enthalten nur noch
-- Ciphertext; die Altspalte bleibt waehrend des Uebergangs nullable bestehen.
alter table messages add column if not exists ciphertext text;
alter table messages add column if not exists iv text;
alter table messages add column if not exists salt text;
alter table messages add column if not exists sender_key_id text;
alter table messages add column if not exists receiver_key_id text;
alter table messages add column if not exists encryption_version smallint;
alter table messages add column if not exists text text;
alter table messages alter column ciphertext drop not null;
alter table messages alter column iv drop not null;
alter table messages alter column salt drop not null;
alter table messages alter column sender_key_id drop not null;
alter table messages alter column receiver_key_id drop not null;
alter table messages alter column encryption_version drop not null;
alter table messages alter column encryption_version drop default;
update messages
set encryption_version = null,
    iv = null,
    salt = null,
    sender_key_id = null,
    receiver_key_id = null
where text is not null and ciphertext is null;
do $$ begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'text'
  ) then
    alter table messages drop constraint if exists messages_text_check;
    alter table messages alter column text drop not null;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'messages_ciphertext_length_check') then
    alter table messages add constraint messages_ciphertext_length_check
      check (char_length(ciphertext) between 23 and 4096);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_iv_format_check') then
    alter table messages add constraint messages_iv_format_check
      check (iv ~ '^[A-Za-z0-9_-]{16}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_salt_format_check') then
    alter table messages add constraint messages_salt_format_check
      check (salt ~ '^[A-Za-z0-9_-]{22}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_key_ids_format_check') then
    alter table messages add constraint messages_key_ids_format_check
      check (sender_key_id ~ '^[A-Za-z0-9_-]{43}$' and receiver_key_id ~ '^[A-Za-z0-9_-]{43}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_encryption_version_check') then
    alter table messages add constraint messages_encryption_version_check
      check (encryption_version = 1);
  end if;
  alter table messages drop constraint if exists messages_payload_check;
  alter table messages add constraint messages_payload_check check (
    (
      text is not null and char_length(text) between 1 and 300
      and ciphertext is null and iv is null and salt is null
      and sender_key_id is null and receiver_key_id is null and encryption_version is null
    ) or (
      text is null and ciphertext is not null and iv is not null and salt is not null
      and sender_key_id is not null and receiver_key_id is not null and encryption_version = 1
    )
  );
end $$;
create index if not exists messages_conversation_idx
  on messages (least(sender_id, receiver_id), greatest(sender_id, receiver_id), created_at desc);
create index if not exists messages_sender_idx on messages (sender_id);
create index if not exists messages_unread_idx
  on messages (receiver_id, created_at desc) where read_at is null;

create table if not exists social_e2ee_public_keys (
  user_id      uuid primary key references accounts(id) on delete cascade,
  key_id       text not null unique check (key_id ~ '^[A-Za-z0-9_-]{43}$'),
  public_key   jsonb not null,
  algorithm    text not null default 'ECDH-P256' check (algorithm = 'ECDH-P256'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references accounts(id) on delete cascade,
  type        text not null check (type in ('friend_request', 'friend_accepted', 'game_invite', 'friend_joined', 'message', 'system')),
  actor_id    uuid references accounts(id) on delete cascade,
  payload     jsonb not null default '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx
  on notifications (user_id, created_at desc) where read_at is null;
create index if not exists notifications_actor_idx on notifications (actor_id);

-- Alte, nie weggeklickte Hinweise (z. B. „Freundschaftsanfrage angenommen“) nicht mehr als ungelesen führen (idempotent)
update notifications set read_at = now()
  where read_at is null and type in ('friend_accepted', 'friend_joined', 'system')
    and created_at < now() - interval '3 days';

create table if not exists active_game_sessions (
  user_id       uuid primary key references accounts(id) on delete cascade,
  game_id       text not null,
  lobby_id      text,
  match_id      text,
  player_slot   text,
  join_url      text not null,
  status        text not null default 'ACTIVE'
                check (status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED', 'LEFT', 'FINISHED')),
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists active_game_sessions_status_idx
  on active_game_sessions (status, last_seen_at desc);

create table if not exists social_rate_limits (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references accounts(id) on delete cascade,
  action      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists social_rate_limits_lookup_idx
  on social_rate_limits (user_id, action, created_at desc);

-- Kein direkter Data-API-Zugriff. Die Anwendung verwendet nur RPCs.
alter table avatars enable row level security;
alter table user_badges enable row level security;
alter table friendships enable row level security;
alter table user_blocks enable row level security;
alter table presence_sessions enable row level security;
alter table game_invites enable row level security;
alter table messages enable row level security;
alter table social_e2ee_public_keys enable row level security;
alter table notifications enable row level security;
alter table active_game_sessions enable row level security;
alter table social_rate_limits enable row level security;

revoke all on avatars, user_badges, friendships, user_blocks, presence_sessions,
  game_invites, messages, social_e2ee_public_keys, notifications, active_game_sessions, social_rate_limits
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Interne Hilfsfunktionen
-- -----------------------------------------------------------------------------
create or replace function _social_require_account(p_username text, p_code text)
returns accounts
language plpgsql security definer set search_path = public, extensions as $$
declare v_account accounts%rowtype;
begin
  select * into v_account
  from accounts
  where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_account.locked, false) then raise exception 'account locked'; end if;
  if v_account.locked_until is not null and v_account.locked_until > now() then
    raise exception 'account locked';
  end if;
  if v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, upper(trim(coalesce(p_code, '')))) then
    raise exception 'wrong code';
  end if;
  -- Namensbann: Account unbenutzbar, bis der Name geändert ist (account_login/account_change_name gehen weiter)
  if coalesce(v_account.ban_name, false) then raise exception 'name ban: Bitte zuerst deinen Namen ändern'; end if;
  return v_account;
end $$;

create or replace function _social_are_friends(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships f
    where f.status = 'accepted'
      and ((f.requester_id = p_a and f.addressee_id = p_b)
        or (f.requester_id = p_b and f.addressee_id = p_a))
  );
$$;

create or replace function _social_is_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create or replace function _social_rate_limit_check(
  p_user_id uuid, p_action text, p_max integer, p_window interval
) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from social_rate_limits where created_at < now() - interval '1 day';
  if (select count(*) from social_rate_limits
      where user_id = p_user_id and action = p_action and created_at > now() - p_window) >= p_max then
    raise exception 'rate limit exceeded';
  end if;
  insert into social_rate_limits (user_id, action) values (p_user_id, p_action);
end $$;

create or replace function _social_presence_json(p_user_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
      'status', p.status,
      'game_id', p.game_id,
      'lobby_id', p.lobby_id,
      'match_id', p.match_id,
      'join_url', p.join_url,
      'join_permission', p.join_permission,
      'late_join', p.late_join,
      'lobby_capacity', p.lobby_capacity,
      'lobby_size', p.lobby_size,
      'last_seen_at', p.last_seen_at
    )
    from presence_sessions p
    where p.user_id = p_user_id and p.last_seen_at > now() - interval '90 seconds'
    order by case p.status when 'IN_GAME' then 1 when 'IN_LOBBY' then 2 when 'ONLINE' then 3 else 4 end,
             p.last_seen_at desc
    limit 1
  ), jsonb_build_object('status', 'OFFLINE'));
$$;

-- Interner Profilwert: echte Rang-1-Platzierungen je Time-Trial-Zyklus.
-- Dynamisches SQL hält 05_social.sql auch beim leeren Neuaufbau ausführbar,
-- bevor die Time-Trial-Tabelle später in 30_turborush_time_trials.sql entsteht.
create or replace function _social_turborush_time_trial_wins(p_account_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_default constant jsonb := jsonb_build_object('daily', 0, 'three_hour', 0, 'weekly', 0);
  v_wins jsonb;
begin
  if pg_catalog.to_regclass('public.turborush_time_trial_scores') is null then
    return v_default;
  end if;

  execute $wins$
    with totals as (
      select s.period_type, count(*)::integer as wins
      from public.turborush_time_trial_scores s
      where s.account_id = $1
        and public.turborush_time_trial_period_end(s.period_type, s.period_key)
              <= pg_catalog.now()
        and not exists (
          select 1
          from public.turborush_time_trial_scores better
          where better.period_type = s.period_type
            and better.period_key = s.period_key
            and better.seed = s.seed
            and (better.time_ms, better.updated_at, better.id)
              < (s.time_ms, s.updated_at, s.id)
        )
      group by s.period_type
    )
    select pg_catalog.jsonb_build_object(
      'daily', coalesce(max(t.wins) filter (where t.period_type = 'daily'), 0),
      'three_hour', coalesce(max(t.wins) filter (where t.period_type = 'three_hour'), 0),
      'weekly', coalesce(max(t.wins) filter (where t.period_type = 'weekly'), 0)
    )
    from totals t
  $wins$ into v_wins using p_account_id;

  return coalesce(v_wins, v_default);
end;
$$;

revoke execute on function _social_require_account(text, text) from public, anon, authenticated;
revoke execute on function _social_are_friends(uuid, uuid) from public, anon, authenticated;
revoke execute on function _social_is_blocked(uuid, uuid) from public, anon, authenticated;
revoke execute on function _social_rate_limit_check(uuid, text, integer, interval) from public, anon, authenticated;
revoke execute on function _social_presence_json(uuid) from public, anon, authenticated;
revoke execute on function _social_turborush_time_trial_wins(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- ProfileService
-- -----------------------------------------------------------------------------
create or replace function social_profile_get(
  p_username text, p_code text, p_target_user_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_target accounts%rowtype;
  v_friend boolean;
  v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_target from accounts where id = coalesce(p_target_user_id, v_me.id);
  if not found then raise exception 'profile not found'; end if;
  v_friend := _social_are_friends(v_me.id, v_target.id);

  if v_target.id <> v_me.id
     and (v_target.show_profile = 'NOBODY'
       or (v_target.show_profile = 'FRIENDS' and not v_friend)) then
    raise exception 'profile is private';
  end if;

  v_presence := _social_presence_json(v_target.id);
  if v_target.id <> v_me.id
     and (v_target.show_online_status = 'NOBODY'
       or (v_target.show_online_status = 'FRIENDS' and not v_friend)) then
    v_presence := jsonb_build_object('status', 'OFFLINE');
  elsif v_target.id <> v_me.id
     and (v_target.show_current_game = 'NOBODY'
       or (v_target.show_current_game = 'FRIENDS' and not v_friend)) then
    v_presence := v_presence - 'game_id' - 'lobby_id' - 'match_id' - 'join_url'
      - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size';
  end if;

  return jsonb_build_object(
    'user_id', v_target.id,
    'username', v_target.username,
    'display_name', v_target.display_name,
    'avatar_id', v_target.avatar_id,
    'avatar', coalesce((select value from avatars where id = v_target.avatar_id), nullif(v_target.avatar, '')),
    'bio', v_target.bio,
    'status_text', v_target.status_text,
    'created_at', v_target.created_at,
    'highscores', coalesce(v_target.highscores, '{}'::jsonb),
    'turborush_time_trial_wins', _social_turborush_time_trial_wins(v_target.id),
    'badges', coalesce((select jsonb_agg(ub.badge_type order by ub.badge_type)
                         from user_badges ub where ub.user_id = v_target.id), '[]'::jsonb),
    'presence', v_presence,
    'is_self', v_target.id = v_me.id,
    'is_friend', v_friend,
    'settings', case when v_target.id = v_me.id then jsonb_build_object(
      'default_join_permission', v_target.default_join_permission,
      'show_online_status', v_target.show_online_status,
      'show_current_game', v_target.show_current_game,
      'show_profile', v_target.show_profile
    ) else null end
  );
end $$;

create or replace function social_profile_update(
  p_username text, p_code text, p_patch jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_avatar avatars%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  if p_patch ? 'avatar' then
    raise exception 'custom avatars disabled';
  elsif p_patch ? 'avatar_id' then
    select * into v_avatar from avatars where id = p_patch->>'avatar_id';
    if not found then raise exception 'avatar not found'; end if;
  end if;

  update accounts set
    avatar_id = case when p_patch ? 'avatar_id' then v_avatar.id else avatar_id end,
    avatar = case when p_patch ? 'avatar_id' then v_avatar.value else avatar end,
    bio = case when p_patch ? 'bio' then nullif(left(trim(p_patch->>'bio'), 160), '') else bio end,
    status_text = case when p_patch ? 'status_text' then nullif(left(trim(p_patch->>'status_text'), 60), '') else status_text end,
    default_join_permission = case when p_patch ? 'default_join_permission'
      then upper(p_patch->>'default_join_permission') else default_join_permission end,
    show_online_status = case when p_patch ? 'show_online_status'
      then upper(p_patch->>'show_online_status') else show_online_status end,
    show_current_game = case when p_patch ? 'show_current_game'
      then upper(p_patch->>'show_current_game') else show_current_game end,
    show_profile = case when p_patch ? 'show_profile'
      then upper(p_patch->>'show_profile') else show_profile end,
    updated_at = now()
  where id = v_me.id;
  return social_profile_get(p_username, p_code, v_me.id);
end $$;

create or replace function social_avatars_get(p_username text, p_code text)
returns table(id text, type text, value text, name text, unlock_requirement jsonb)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _social_require_account(p_username, p_code);
  return query select a.id, a.type, a.value, a.name, a.unlock_requirement
  from avatars a order by a.created_at, a.id;
end $$;

create or replace function social_user_search(p_username text, p_code text, p_query text)
returns table(user_id uuid, username text, display_name text, avatar text, badges text[], friendship_status text)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_q text := left(trim(coalesce(p_query, '')), 30);
begin
  v_me := _social_require_account(p_username, p_code);
  if length(v_q) < 2 then return; end if;
  return query
  select a.id, a.username, a.display_name,
         coalesce(av.value, nullif(a.avatar, '')),
         coalesce(array_agg(distinct ub.badge_type) filter (where ub.badge_type is not null), '{}'::text[]),
         f.status
  from accounts a
  left join avatars av on av.id = a.avatar_id
  left join user_badges ub on ub.user_id = a.id
  left join friendships f on (f.requester_id = v_me.id and f.addressee_id = a.id)
                          or (f.addressee_id = v_me.id and f.requester_id = a.id)
  where a.id <> v_me.id
    and not _social_is_blocked(v_me.id, a.id)
    and (a.username ilike '%' || v_q || '%' or a.display_name ilike '%' || v_q || '%')
  group by a.id, a.username, a.display_name, av.value, a.avatar, f.status
  order by (lower(a.username) = lower(v_q)) desc, a.username
  limit 20;
end $$;

-- -----------------------------------------------------------------------------
-- FriendService
-- -----------------------------------------------------------------------------
create or replace function social_friends_get(p_username text, p_code text)
returns table(
  friendship_id uuid, user_id uuid, username text, display_name text, avatar text,
  badges text[], relationship text, direction text, presence jsonb, last_seen_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  return query
  select f.id, a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[]),
         f.status,
         case when f.requester_id = v_me.id then 'outgoing' else 'incoming' end,
         case
           when a.show_online_status = 'NOBODY' then jsonb_build_object('status', 'OFFLINE')
           when a.show_online_status = 'FRIENDS' and f.status <> 'accepted' then jsonb_build_object('status', 'OFFLINE')
           when a.show_current_game = 'NOBODY' then _social_presence_json(a.id) - 'game_id' - 'lobby_id' - 'match_id' - 'join_url' - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size'
           when a.show_current_game = 'FRIENDS' and f.status <> 'accepted' then _social_presence_json(a.id) - 'game_id' - 'lobby_id' - 'match_id' - 'join_url' - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size'
           else _social_presence_json(a.id)
         end,
         a.last_seen_at
  from friendships f
  join accounts a on a.id = case when f.requester_id = v_me.id then f.addressee_id else f.requester_id end
  left join avatars av on av.id = a.avatar_id
  where (f.requester_id = v_me.id or f.addressee_id = v_me.id)
    and not _social_is_blocked(v_me.id, a.id)
    and f.status in ('pending', 'accepted')
  order by case when f.status = 'accepted' then 0 else 1 end,
           case (_social_presence_json(a.id)->>'status') when 'IN_GAME' then 0 when 'IN_LOBBY' then 1 when 'ONLINE' then 2 when 'AWAY' then 3 else 4 end,
           lower(a.display_name);
end $$;

create or replace function social_friend_request(
  p_username text, p_code text, p_target_user_id uuid
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_existing friendships%rowtype; v_id uuid;
begin
  v_me := _social_require_account(p_username, p_code);
  if p_target_user_id is null or p_target_user_id = v_me.id then raise exception 'cannot add yourself'; end if;
  if not exists (select 1 from accounts where id = p_target_user_id) then raise exception 'account not found'; end if;
  if _social_is_blocked(v_me.id, p_target_user_id) then raise exception 'interaction blocked'; end if;
  perform _social_rate_limit_check(v_me.id, 'friend_request', 10, interval '1 hour');

  select * into v_existing from friendships
  where (requester_id = v_me.id and addressee_id = p_target_user_id)
     or (requester_id = p_target_user_id and addressee_id = v_me.id)
  for update;

  if found and v_existing.status = 'accepted' then raise exception 'already friends'; end if;
  if found and v_existing.status = 'pending' and v_existing.requester_id = p_target_user_id then
    update friendships set status = 'accepted', updated_at = now() where id = v_existing.id;
    -- Die eigene offene Anfrage-Mitteilung ist damit erledigt → löschen, damit sie nicht erneut aufpoppt
    delete from notifications where user_id = v_me.id and type = 'friend_request'
      and payload->>'friendship_id' = v_existing.id::text;
    delete from notifications where user_id = p_target_user_id and type = 'friend_accepted'
      and actor_id = v_me.id and read_at is null;   -- keine doppelten „angenommen“-Mitteilungen
    insert into notifications (user_id, type, actor_id)
      values (p_target_user_id, 'friend_accepted', v_me.id);
    return v_existing.id;
  end if;
  if found and v_existing.status = 'pending' then return v_existing.id; end if;

  if found then
    update friendships set requester_id = v_me.id, addressee_id = p_target_user_id,
      status = 'pending', created_at = now(), updated_at = now()
    where id = v_existing.id returning id into v_id;
  else
    insert into friendships (requester_id, addressee_id)
      values (v_me.id, p_target_user_id) returning id into v_id;
  end if;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_target_user_id, 'friend_request', v_me.id, jsonb_build_object('friendship_id', v_id));
  return v_id;
end $$;

create or replace function social_friend_respond(
  p_username text, p_code text, p_friendship_id uuid, p_accept boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_friendship friendships%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_friendship from friendships where id = p_friendship_id for update;
  if not found or v_friendship.addressee_id <> v_me.id or v_friendship.status <> 'pending' then
    raise exception 'request not found';
  end if;
  if _social_is_blocked(v_me.id, v_friendship.requester_id) then raise exception 'interaction blocked'; end if;
  update friendships set status = case when p_accept then 'accepted' else 'declined' end,
    updated_at = now() where id = p_friendship_id;
  -- Beantwortete Anfrage: Mitteilung löschen, damit sie später (z. B. bei einer Einladung) nicht erneut erscheint
  delete from notifications where user_id = v_me.id and type = 'friend_request'
    and payload->>'friendship_id' = p_friendship_id::text;
  if p_accept then
    delete from notifications where user_id = v_friendship.requester_id and type = 'friend_accepted'
      and actor_id = v_me.id and read_at is null;   -- keine doppelten „angenommen“-Mitteilungen
    insert into notifications (user_id, type, actor_id)
      values (v_friendship.requester_id, 'friend_accepted', v_me.id);
  end if;
end $$;

-- Mitteilungen zu bereits beantworteten oder zurückgezogenen Freundschaftsanfragen entfernen (idempotent)
delete from notifications n where n.type = 'friend_request'
  and not exists (select 1 from friendships f where f.id::text = n.payload->>'friendship_id' and f.status = 'pending');

create or replace function social_friend_cancel(
  p_username text, p_code text, p_friendship_id uuid
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_friendship friendships%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_friendship from friendships where id = p_friendship_id for update;
  if not found or v_friendship.requester_id <> v_me.id or v_friendship.status <> 'pending' then
    raise exception 'request not found';
  end if;

  delete from notifications
  where user_id = v_friendship.addressee_id
    and actor_id = v_me.id
    and type = 'friend_request'
    and payload->>'friendship_id' = p_friendship_id::text;
  delete from friendships where id = p_friendship_id;
end $$;

create or replace function social_friend_remove(
  p_username text, p_code text, p_friend_user_id uuid
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  delete from friendships
  where (requester_id = v_me.id and addressee_id = p_friend_user_id)
     or (requester_id = p_friend_user_id and addressee_id = v_me.id);
end $$;

create or replace function social_block_user(
  p_username text, p_code text, p_target_user_id uuid, p_block boolean default true
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  if p_target_user_id = v_me.id then raise exception 'cannot block yourself'; end if;
  if p_block then
    insert into user_blocks (blocker_id, blocked_id) values (v_me.id, p_target_user_id)
    on conflict do nothing;
    delete from friendships
    where (requester_id = v_me.id and addressee_id = p_target_user_id)
       or (requester_id = p_target_user_id and addressee_id = v_me.id);
  else
    delete from user_blocks where blocker_id = v_me.id and blocked_id = p_target_user_id;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- PresenceService, LobbyJoinService und RejoinService
-- -----------------------------------------------------------------------------
create or replace function social_presence_heartbeat(
  p_username text, p_code text, p_session_id uuid, p_status text,
  p_game_id text default null, p_lobby_id text default null, p_match_id text default null,
  p_join_url text default null, p_join_permission text default null,
  p_late_join boolean default true, p_lobby_capacity integer default null,
  p_lobby_size integer default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_status text := upper(coalesce(p_status, 'ONLINE')); v_permission text;
begin
  v_me := _social_require_account(p_username, p_code);
  if v_status not in ('ONLINE', 'IN_LOBBY', 'IN_GAME', 'AWAY') then raise exception 'invalid presence status'; end if;
  v_permission := upper(coalesce(p_join_permission, v_me.default_join_permission, 'INVITE_ONLY'));
  if v_permission not in ('NOBODY', 'FRIENDS', 'INVITE_ONLY') then raise exception 'invalid join permission'; end if;

  insert into presence_sessions (
    user_id, session_id, status, game_id, lobby_id, match_id, join_url,
    join_permission, late_join, lobby_capacity, lobby_size, last_seen_at
  ) values (
    v_me.id, p_session_id, v_status, nullif(p_game_id, ''), nullif(p_lobby_id, ''),
    nullif(p_match_id, ''), nullif(p_join_url, ''), v_permission, coalesce(p_late_join, true),
    p_lobby_capacity, p_lobby_size, now()
  ) on conflict (user_id, session_id) do update set
    status = excluded.status, game_id = excluded.game_id, lobby_id = excluded.lobby_id,
    match_id = excluded.match_id, join_url = excluded.join_url,
    join_permission = excluded.join_permission, late_join = excluded.late_join,
    lobby_capacity = excluded.lobby_capacity, lobby_size = excluded.lobby_size,
    last_seen_at = now();

  update accounts set last_seen_at = now() where id = v_me.id;
  delete from presence_sessions where last_seen_at < now() - interval '1 day';

  if v_status in ('IN_LOBBY', 'IN_GAME') and p_game_id is not null and p_join_url is not null then
    insert into active_game_sessions (
      user_id, game_id, lobby_id, match_id, join_url, status, last_seen_at, updated_at
    ) values (
      v_me.id, p_game_id, p_lobby_id, p_match_id, p_join_url,
      case when v_status = 'IN_GAME' then 'ACTIVE' else 'RECONNECTING' end, now(), now()
    ) on conflict (user_id) do update set
      game_id = excluded.game_id, lobby_id = excluded.lobby_id, match_id = excluded.match_id,
      join_url = excluded.join_url, status = excluded.status,
      last_seen_at = now(), updated_at = now();

    update game_invites gi set status = 'expired', updated_at = now()
    where gi.sender_id = v_me.id and gi.status = 'pending'
      and (
        gi.game_id <> p_game_id
        or coalesce(gi.lobby_id, '') <> coalesce(p_lobby_id, '')
        or (v_status = 'IN_GAME' and coalesce(p_late_join, true) = false)
      );
  else
    update game_invites gi set status = 'expired', updated_at = now()
    where gi.sender_id = v_me.id and gi.status = 'pending';
  end if;
end $$;

create or replace function social_presence_stop(
  p_username text, p_code text, p_session_id uuid
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  delete from presence_sessions where user_id = v_me.id and session_id = p_session_id;
end $$;

create or replace function social_join_friend(
  p_username text, p_code text, p_friend_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  v_presence := _social_presence_json(p_friend_user_id);
  if coalesce(v_presence->>'status', 'OFFLINE') not in ('IN_LOBBY', 'IN_GAME') then raise exception 'friend not in game'; end if;
  if v_presence->>'join_permission' <> 'FRIENDS' then raise exception 'join not allowed'; end if;
  if coalesce((v_presence->>'late_join')::boolean, true) = false and v_presence->>'status' = 'IN_GAME' then
    raise exception 'game already started';
  end if;
  if (v_presence->>'lobby_capacity') is not null and (v_presence->>'lobby_size') is not null
     and (v_presence->>'lobby_size')::integer >= (v_presence->>'lobby_capacity')::integer then
    raise exception 'lobby full';
  end if;
  if nullif(v_presence->>'join_url', '') is null then raise exception 'lobby no longer exists'; end if;
  if not private.social_lobby_exists(v_presence->>'game_id', v_presence->>'lobby_id') then
    raise exception 'lobby no longer exists';
  end if;
  return v_presence;
end $$;

create or replace function social_active_session_get(p_username text, p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_session active_game_sessions%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_session
  from active_game_sessions
  where user_id = v_me.id and status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED');

  if not found then return 'null'::jsonb; end if;
  if v_session.lobby_id is null
     or not private.social_lobby_exists(v_session.game_id, v_session.lobby_id)   -- Raum gelöscht → kein „Laufendes Spiel“
     or not exists (
    select 1
    from presence_sessions p
    where p.user_id <> v_me.id
      and p.game_id = v_session.game_id
      and p.lobby_id = v_session.lobby_id
      and p.status in ('IN_LOBBY', 'IN_GAME')
      and p.last_seen_at > now() - interval '90 seconds'
  ) then
    update active_game_sessions
    set status = 'FINISHED', updated_at = now()
    where user_id = v_me.id;
    return 'null'::jsonb;
  end if;

  return to_jsonb(v_session);
end $$;

create or replace function social_active_session_leave(p_username text, p_code text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  update active_game_sessions set status = 'LEFT', updated_at = now() where user_id = v_me.id;
  update game_invites set status = 'expired', updated_at = now()
  where sender_id = v_me.id and status = 'pending';
end $$;

create or replace function social_active_session_finish(p_username text, p_code text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  update active_game_sessions set status = 'FINISHED', updated_at = now() where user_id = v_me.id;
  update game_invites set status = 'expired', updated_at = now()
  where sender_id = v_me.id and status = 'pending';
end $$;

-- -----------------------------------------------------------------------------
-- InviteService
-- -----------------------------------------------------------------------------
create or replace function social_invite_send(
  p_username text, p_code text, p_receiver_id uuid, p_game_id text,
  p_lobby_id text, p_match_id text, p_join_url text
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_id uuid; v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_receiver_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_receiver_id) then raise exception 'interaction blocked'; end if;
  if nullif(trim(p_game_id), '') is null or nullif(trim(p_join_url), '') is null then raise exception 'invalid invite'; end if;
  v_presence := _social_presence_json(v_me.id);
  if coalesce(v_presence->>'status', 'OFFLINE') not in ('IN_LOBBY', 'IN_GAME')
     or coalesce(v_presence->>'game_id', '') <> p_game_id
     or coalesce(v_presence->>'lobby_id', '') <> coalesce(p_lobby_id, '') then
    raise exception 'lobby no longer exists';
  end if;
  if v_presence->>'status' = 'IN_GAME' and coalesce((v_presence->>'late_join')::boolean, true) = false then
    raise exception 'game already started';
  end if;
  if exists (
    select 1 from game_invites
    where sender_id = v_me.id and receiver_id = p_receiver_id
      and status = 'declined' and updated_at > now() - interval '10 seconds'
  ) then
    raise exception 'invite cooldown';
  end if;
  perform _social_rate_limit_check(v_me.id, 'game_invite', 15, interval '10 minutes');

  update game_invites set status = 'expired', updated_at = now()
  where status = 'pending' and expires_at <= now();
  select id into v_id from game_invites
  where sender_id = v_me.id and receiver_id = p_receiver_id and game_id = p_game_id
    and coalesce(lobby_id, '') = coalesce(p_lobby_id, '') and status = 'pending'
  limit 1;
  if v_id is not null then return v_id; end if;

  insert into game_invites (sender_id, receiver_id, game_id, lobby_id, match_id, join_url)
    values (v_me.id, p_receiver_id, left(p_game_id, 40), left(p_lobby_id, 100),
            left(p_match_id, 100), left(p_join_url, 500)) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'game_invite', v_me.id,
            jsonb_build_object('invite_id', v_id, 'game_id', p_game_id));
  return v_id;
end $$;

create or replace function social_invites_get(p_username text, p_code text)
returns table(
  invite_id uuid, sender_id uuid, username text, display_name text, avatar text,
  badges text[], game_id text, lobby_id text, match_id text, join_url text,
  created_at timestamptz, expires_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  update game_invites gi set status = 'expired', updated_at = now()
    where gi.receiver_id = v_me.id and gi.status = 'pending'
      and (
        gi.expires_at <= now()
        or not exists (
          select 1 from active_game_sessions s
          where s.user_id = gi.sender_id
            and s.status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED')
            and s.game_id = gi.game_id
            and coalesce(s.lobby_id, '') = coalesce(gi.lobby_id, '')
            and s.last_seen_at > now() - interval '90 seconds'
        )
      );
  return query
  select gi.id, a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[]),
         gi.game_id, gi.lobby_id, gi.match_id, gi.join_url, gi.created_at, gi.expires_at
  from game_invites gi
  join accounts a on a.id = gi.sender_id
  left join avatars av on av.id = a.avatar_id
  where gi.receiver_id = v_me.id and gi.status = 'pending' and gi.expires_at > now()
  order by gi.created_at desc;
end $$;

create or replace function social_invite_respond(
  p_username text, p_code text, p_invite_id uuid, p_accept boolean
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_invite game_invites%rowtype; v_session active_game_sessions%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_invite from game_invites where id = p_invite_id for update;
  if not found or v_invite.receiver_id <> v_me.id or v_invite.status <> 'pending' then
    raise exception 'invite not found';
  end if;
  if v_invite.expires_at <= now() then
    update game_invites set status = 'expired', updated_at = now() where id = p_invite_id;
    raise exception 'invite expired';
  end if;
  if _social_is_blocked(v_me.id, v_invite.sender_id) then raise exception 'interaction blocked'; end if;
  if p_accept then
    select * into v_session from active_game_sessions s
    where s.user_id = v_invite.sender_id
      and s.status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED')
      and s.game_id = v_invite.game_id
      and coalesce(s.lobby_id, '') = coalesce(v_invite.lobby_id, '')
      and s.last_seen_at > now() - interval '90 seconds';
    if not found or not private.social_lobby_exists(v_invite.game_id, v_invite.lobby_id) then
      update game_invites set status = 'expired', updated_at = now() where id = p_invite_id;
      raise exception 'invite expired';
    end if;
  end if;
  update game_invites set status = case when p_accept then 'accepted' else 'declined' end,
    updated_at = now() where id = p_invite_id;
  if not p_accept then return null; end if;
  return jsonb_build_object('game_id', v_invite.game_id, 'lobby_id', v_invite.lobby_id,
    'match_id', v_invite.match_id, 'join_url', v_invite.join_url);
end $$;

-- -----------------------------------------------------------------------------
-- ChatService und NotificationService
-- -----------------------------------------------------------------------------
create or replace function _social_cleanup_expired_messages()
returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from notifications where type = 'message' and created_at <= now() - interval '24 hours';
  delete from messages where created_at <= now() - interval '24 hours';
end $$;
revoke execute on function _social_cleanup_expired_messages() from public, anon, authenticated;

create or replace function social_e2ee_key_register(
  p_username text, p_code text, p_key_id text, p_public_key jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_existing social_e2ee_public_keys%rowtype;
  v_clean_key jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if coalesce(p_key_id, '') !~ '^[A-Za-z0-9_-]{43}$'
     or jsonb_typeof(p_public_key) <> 'object'
     or p_public_key->>'kty' <> 'EC'
     or p_public_key->>'crv' <> 'P-256'
     or coalesce(p_public_key->>'x', '') !~ '^[A-Za-z0-9_-]{43}$'
     or coalesce(p_public_key->>'y', '') !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid e2ee public key';
  end if;
  v_clean_key := jsonb_build_object(
    'kty', 'EC', 'crv', 'P-256',
    'x', p_public_key->>'x', 'y', p_public_key->>'y'
  );
  select * into v_existing from social_e2ee_public_keys where user_id = v_me.id for update;
  if found and (v_existing.key_id <> p_key_id or v_existing.public_key <> v_clean_key) then
    -- Ein neuer Browser darf den Schluessel erst ersetzen, wenn keine noch
    -- gueltige Nachricht mehr mit dem alten Schluessel existiert.
    if exists (
      select 1 from messages m
      where (m.sender_id = v_me.id or m.receiver_id = v_me.id)
        and m.created_at > now() - interval '24 hours'
    ) then
      raise exception 'e2ee key already registered';
    end if;
    update social_e2ee_public_keys
    set key_id = p_key_id, public_key = v_clean_key, updated_at = now()
    where user_id = v_me.id;
  elsif not found then
    insert into social_e2ee_public_keys (user_id, key_id, public_key)
    values (v_me.id, p_key_id, v_clean_key);
  end if;
  return jsonb_build_object('key_id', p_key_id, 'public_key', v_clean_key, 'algorithm', 'ECDH-P256');
end $$;

create or replace function social_e2ee_keys_get(
  p_username text, p_code text, p_friend_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  return jsonb_build_object(
    'own', (
      select jsonb_build_object('key_id', k.key_id, 'public_key', k.public_key, 'algorithm', k.algorithm)
      from social_e2ee_public_keys k where k.user_id = v_me.id
    ),
    'friend', (
      select jsonb_build_object('key_id', k.key_id, 'public_key', k.public_key, 'algorithm', k.algorithm)
      from social_e2ee_public_keys k where k.user_id = p_friend_user_id
    )
  );
end $$;

create or replace function social_message_send(
  p_username text, p_code text, p_receiver_id uuid, p_text text
) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_text text := trim(coalesce(p_text, '')); v_id bigint;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  if not _social_are_friends(v_me.id, p_receiver_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_receiver_id) then raise exception 'interaction blocked'; end if;
  if length(v_text) < 1 or length(v_text) > 300 then raise exception 'message must be 1-300 chars'; end if;
  perform _social_rate_limit_check(v_me.id, 'message', 30, interval '1 minute');
  insert into messages (sender_id, receiver_id, text)
    values (v_me.id, p_receiver_id, v_text) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'message', v_me.id, jsonb_build_object('message_id', v_id));
  return v_id;
end $$;

create or replace function social_message_send_encrypted(
  p_username text, p_code text, p_receiver_id uuid,
  p_ciphertext text, p_iv text, p_salt text,
  p_sender_key_id text, p_receiver_key_id text,
  p_encryption_version smallint default 1
) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_id bigint;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  if not _social_are_friends(v_me.id, p_receiver_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_receiver_id) then raise exception 'interaction blocked'; end if;
  if p_encryption_version <> 1
     or coalesce(p_ciphertext, '') !~ '^[A-Za-z0-9_-]{23,4096}$'
     or coalesce(p_iv, '') !~ '^[A-Za-z0-9_-]{16}$'
     or coalesce(p_salt, '') !~ '^[A-Za-z0-9_-]{22}$'
     or coalesce(p_sender_key_id, '') !~ '^[A-Za-z0-9_-]{43}$'
     or coalesce(p_receiver_key_id, '') !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid encrypted message';
  end if;
  if not exists (
    select 1 from social_e2ee_public_keys k
    where k.user_id = v_me.id and k.key_id = p_sender_key_id
  ) or not exists (
    select 1 from social_e2ee_public_keys k
    where k.user_id = p_receiver_id and k.key_id = p_receiver_key_id
  ) then
    raise exception 'e2ee key mismatch';
  end if;
  perform _social_rate_limit_check(v_me.id, 'message', 30, interval '1 minute');
  insert into messages (
    sender_id, receiver_id, ciphertext, iv, salt,
    sender_key_id, receiver_key_id, encryption_version
  ) values (
    v_me.id, p_receiver_id, p_ciphertext, p_iv, p_salt,
    p_sender_key_id, p_receiver_key_id, p_encryption_version
  ) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'message', v_me.id, jsonb_build_object('message_id', v_id));
  return v_id;
end $$;

drop function if exists social_messages_get(text, text, uuid, bigint);
create or replace function social_messages_get(
  p_username text, p_code text, p_friend_user_id uuid, p_before_id bigint default null
) returns table(
  id bigint, sender_id uuid, receiver_id uuid,
  text text, ciphertext text, iv text, salt text,
  sender_key_id text, receiver_key_id text, encryption_version smallint,
  created_at timestamptz, read_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  return query
  with recent as (
    select m.* from messages m
    where ((m.sender_id = v_me.id and m.receiver_id = p_friend_user_id)
      or (m.sender_id = p_friend_user_id and m.receiver_id = v_me.id))
      and m.created_at > now() - interval '24 hours'
      and (p_before_id is null or m.id < p_before_id)
    order by m.id desc limit 100
  )
  select r.id, r.sender_id, r.receiver_id,
         r.text, r.ciphertext, r.iv, r.salt,
         r.sender_key_id, r.receiver_key_id, r.encryption_version,
         r.created_at, r.read_at
  from recent r order by r.id;
end $$;

create or replace function social_messages_mark_read(
  p_username text, p_code text, p_friend_user_id uuid
) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_count integer;
begin
  v_me := _social_require_account(p_username, p_code);
  update messages set read_at = now()
  where receiver_id = v_me.id and sender_id = p_friend_user_id and read_at is null
    and created_at > now() - interval '24 hours';
  get diagnostics v_count = row_count;
  update notifications set read_at = now()
  where user_id = v_me.id and actor_id = p_friend_user_id
    and type = 'message' and read_at is null;
  return v_count;
end $$;

create or replace function social_notifications_get(p_username text, p_code text, p_limit integer default 50)
returns table(
  id bigint, type text, actor_id uuid, actor_name text, actor_avatar text,
  actor_badges text[], payload jsonb, read_at timestamptz, created_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  return query
  select n.id, n.type, n.actor_id, a.display_name, coalesce(av.value, a.avatar),
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[]),
         n.payload, n.read_at, n.created_at
  from notifications n
  left join accounts a on a.id = n.actor_id
  left join avatars av on av.id = a.avatar_id
  where n.user_id = v_me.id
    and n.read_at is null
    and (n.type <> 'message' or n.created_at > now() - interval '24 hours')
    -- Reine Hinweise („Freundschaft angenommen“ …) verfallen nach 3 Tagen, auch wenn sie nie weggeklickt wurden
    and (n.type not in ('friend_accepted', 'friend_joined', 'system') or n.created_at > now() - interval '3 days')
  order by n.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
end $$;

create or replace function social_notifications_mark_read(
  p_username text, p_code text, p_notification_id bigint default null
) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_count integer;
begin
  v_me := _social_require_account(p_username, p_code);
  update notifications set read_at = now()
  where user_id = v_me.id and read_at is null
    and (p_notification_id is null or id = p_notification_id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Leaderboards laden die aktuelle Identitaet dynamisch ueber user_id.
drop function if exists account_highscores_top(text, int);
create or replace function account_highscores_top(p_game text, p_limit int default 50)
returns table(
  user_id uuid, username text, display_name text, avatar text, score bigint,
  last_seen_at timestamptz, role text, badges text[]
)
language sql security definer set search_path = public, extensions as $$
  select a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         (a.highscores->>p_game)::bigint, a.last_seen_at, a.role,
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[])
  from accounts a
  left join avatars av on av.id = a.avatar_id
  where a.highscores ? p_game and (a.highscores->>p_game)::bigint > 0
  order by (a.highscores->>p_game)::bigint desc
  limit greatest(1, least(p_limit, 100));
$$;

-- Nur die oeffentlichen, credential-geprueften Endpunkte freigeben.
revoke execute on function social_profile_get(text, text, uuid) from public;
revoke execute on function social_profile_update(text, text, jsonb) from public;
revoke execute on function social_avatars_get(text, text) from public;
revoke execute on function social_user_search(text, text, text) from public;
revoke execute on function social_friends_get(text, text) from public;
revoke execute on function social_friend_request(text, text, uuid) from public;
revoke execute on function social_friend_respond(text, text, uuid, boolean) from public;
revoke execute on function social_friend_cancel(text, text, uuid) from public;
revoke execute on function social_friend_remove(text, text, uuid) from public;
revoke execute on function social_block_user(text, text, uuid, boolean) from public;
revoke execute on function social_presence_heartbeat(text, text, uuid, text, text, text, text, text, text, boolean, integer, integer) from public;
revoke execute on function social_presence_stop(text, text, uuid) from public;
revoke execute on function social_join_friend(text, text, uuid) from public;
revoke execute on function social_active_session_get(text, text) from public;
revoke execute on function social_active_session_leave(text, text) from public;
revoke execute on function social_active_session_finish(text, text) from public;
revoke execute on function social_invite_send(text, text, uuid, text, text, text, text) from public;
revoke execute on function social_invites_get(text, text) from public;
revoke execute on function social_invite_respond(text, text, uuid, boolean) from public;
revoke execute on function social_e2ee_key_register(text, text, text, jsonb) from public;
revoke execute on function social_e2ee_keys_get(text, text, uuid) from public;
revoke execute on function social_message_send(text, text, uuid, text) from public;
revoke execute on function social_message_send_encrypted(text, text, uuid, text, text, text, text, text, smallint) from public;
revoke execute on function social_messages_get(text, text, uuid, bigint) from public;
revoke execute on function social_messages_mark_read(text, text, uuid) from public;
revoke execute on function social_notifications_get(text, text, integer) from public;
revoke execute on function social_notifications_mark_read(text, text, bigint) from public;

grant execute on function social_profile_get(text, text, uuid) to anon, authenticated;
grant execute on function social_profile_update(text, text, jsonb) to anon, authenticated;
grant execute on function social_avatars_get(text, text) to anon, authenticated;
grant execute on function social_user_search(text, text, text) to anon, authenticated;
grant execute on function social_friends_get(text, text) to anon, authenticated;
grant execute on function social_friend_request(text, text, uuid) to anon, authenticated;
grant execute on function social_friend_respond(text, text, uuid, boolean) to anon, authenticated;
grant execute on function social_friend_cancel(text, text, uuid) to anon, authenticated;
grant execute on function social_friend_remove(text, text, uuid) to anon, authenticated;
grant execute on function social_block_user(text, text, uuid, boolean) to anon, authenticated;
grant execute on function social_presence_heartbeat(text, text, uuid, text, text, text, text, text, text, boolean, integer, integer) to anon, authenticated;
grant execute on function social_presence_stop(text, text, uuid) to anon, authenticated;
grant execute on function social_join_friend(text, text, uuid) to anon, authenticated;
grant execute on function social_active_session_get(text, text) to anon, authenticated;
grant execute on function social_active_session_leave(text, text) to anon, authenticated;
grant execute on function social_active_session_finish(text, text) to anon, authenticated;
grant execute on function social_invite_send(text, text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function social_invites_get(text, text) to anon, authenticated;
grant execute on function social_invite_respond(text, text, uuid, boolean) to anon, authenticated;
grant execute on function social_e2ee_key_register(text, text, text, jsonb) to anon, authenticated;
grant execute on function social_e2ee_keys_get(text, text, uuid) to anon, authenticated;
grant execute on function social_message_send(text, text, uuid, text) to anon, authenticated;
grant execute on function social_message_send_encrypted(text, text, uuid, text, text, text, text, text, smallint) to anon, authenticated;
grant execute on function social_messages_get(text, text, uuid, bigint) to anon, authenticated;
grant execute on function social_messages_mark_read(text, text, uuid) to anon, authenticated;
grant execute on function social_notifications_get(text, text, integer) to anon, authenticated;
grant execute on function social_notifications_mark_read(text, text, bigint) to anon, authenticated;
grant execute on function account_highscores_top(text, int) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/10_chess.sql
-- #############################################################################

-- =============================================================================
--  SCHACH – Online-Multiplayer
-- =============================================================================
--  Self-contained & idempotent: kann allein ODER als Teil von SETUP_COMPLETE.sql
--  (via scripts/build_setup.mjs) ausgeführt werden. Mehrfach ausführbar.
--
--  Modell (siehe PROJEKT_DOKUMENTATION.md): ein Raum = eine Zeile mit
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

-- ── RLS + Policy (SEC-003) ───────────────────────────────────────────────────
--    Der Client liest nur (Polling + Realtime) und schreibt ausschließlich über
--    die RPCs unten (SECURITY DEFINER, prüfen Mitgliedschaft und Version).
alter table chess_rooms enable row level security;
drop policy if exists "chess_rooms all" on chess_rooms;
do $$ begin
  create policy "chess_rooms read" on chess_rooms
    for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
revoke insert, update, delete, truncate on chess_rooms from anon, authenticated;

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
$$ language plpgsql security definer set search_path = public;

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
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 262144 then
    raise exception 'Ungültiger Spielstand';
  end if;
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
$$ language plpgsql security definer set search_path = public;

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
$$ language plpgsql security definer set search_path = public;

-- ── State setzen (optimistic locking) ───────────────────────────────────────
create or replace function chess_set_state(
  p_room_id uuid, p_player_id text, p_expected_version int, p_new_state jsonb
) returns int as $$
declare
  v_room chess_rooms; v_new int; v_is_member boolean;
begin
  if p_new_state is null or jsonb_typeof(p_new_state) <> 'object' or octet_length(p_new_state::text) > 262144 then
    raise exception 'Ungültiger Spielstand';
  end if;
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
$$ language plpgsql security definer set search_path = public;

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
$$ language plpgsql security definer set search_path = public;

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
$$ language plpgsql security definer set search_path = public;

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
$$ language sql stable security definer set search_path = public;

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
$$ language plpgsql security definer set search_path = public;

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
--  Sicheres Modell (siehe PROJEKT_DOKUMENTATION.md und games/battleships/net.js):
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

-- ── Lobby-Start und Items (Sonar) – ergänzt am 29.11.2026 ───────────────────
--  state.items (bool): vom Host in der Lobby gesetzt. Je Spieler: spent (eingelöste Punkte),
--  sonars [{r,c,n}]. Punkte = versenkte Schiffe − spent; ein Sonar kostet 2 Punkte, keinen Zug.
--  Der Server zählt gegen die geheime Gegnerflotte (`secret`): unbeschossene Schiffsfelder im 3×3-Bereich
--  (gleiche Regel wie localSonar in games/battleships/game.js). Rein ergänzend: alte Clients unberührt.

-- Host stellt Items an/aus (nur in der Lobby, solange niemand platziert hat).
create or replace function battleships_configure(p_room_id uuid, p_player_id text, p_items boolean)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  if (v_room.state->'players'->0->>'id') is distinct from p_player_id then raise exception 'only host'; end if;
  if v_room.state->>'phase' <> 'lobby' then raise exception 'not in lobby'; end if;
  update battleships_rooms set state = jsonb_set(state, '{items}', to_jsonb(coalesce(p_items, false))),
    version = version + 1, updated_at = now() where id = p_room_id;
  return v_room.version + 1;
end$$;

-- Host startet: beide Spieler wechseln gemeinsam zum Aufstellen (phase 'placing').
create or replace function battleships_start(p_room_id uuid, p_player_id text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_room battleships_rooms%rowtype;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  if (v_room.state->'players'->0->>'id') is distinct from p_player_id then raise exception 'only host'; end if;
  if v_room.state->>'phase' = 'placing' then return v_room.version; end if;
  if v_room.state->>'phase' <> 'lobby' then raise exception 'not in lobby'; end if;
  if jsonb_array_length(v_room.state->'players') <> 2 then raise exception 'need 2 players'; end if;
  update battleships_rooms set state = jsonb_set(state, '{phase}', '"placing"'),
    version = version + 1, updated_at = now() where id = p_room_id;
  return v_room.version + 1;
end$$;

-- Sonar: zählt unbeschossene Schiffsfelder des Gegners im 3×3-Bereich um (r,c). Kostet 2 Punkte, keinen Zug.
create or replace function battleships_sonar(p_room_id uuid, p_player_id text, p_r int, p_c int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_room battleships_rooms%rowtype; v_state jsonb; v_players jsonb; v_me int; v_opp_ships jsonb;
  v_shots jsonb; v_spent int; v_sunk int; v_n int := 0; ship jsonb; cell jsonb;
begin
  select * into v_room from battleships_rooms where id = p_room_id for update;
  if not found then raise exception 'room not found'; end if;
  v_state := v_room.state;
  if not coalesce((v_state->>'items')::boolean, false) then raise exception 'items off'; end if;
  if v_state->>'phase' <> 'playing' then raise exception 'not in playing phase'; end if;
  if p_r is null or p_c is null or p_r < 0 or p_r > 9 or p_c < 0 or p_c > 9 then raise exception 'bad cell'; end if;
  v_players := v_state->'players';
  select (idx - 1) into v_me from jsonb_array_elements(v_players) with ordinality e(p, idx) where p->>'id' = p_player_id;
  if v_me is null then raise exception 'not in room'; end if;
  if (v_state->>'turnIdx')::int <> v_me then raise exception 'not your turn'; end if;
  v_spent := coalesce((v_players->v_me->>'spent')::int, 0);
  v_sunk := coalesce((v_players->v_me->>'sunk')::int, 0);
  if v_sunk - v_spent < 2 then raise exception 'not enough points'; end if;
  v_opp_ships := v_room.secret->(v_players->(1 - v_me)->>'id');
  if v_opp_ships is null then raise exception 'opponent not ready'; end if;
  v_shots := coalesce(v_players->v_me->'shots', '[]'::jsonb);
  for ship in select * from jsonb_array_elements(v_opp_ships) loop
    for cell in select * from jsonb_array_elements(ship->'cells') loop
      if abs((cell->>0)::int - p_r) <= 1 and abs((cell->>1)::int - p_c) <= 1
         and not exists (select 1 from jsonb_array_elements(v_shots) sh
                         where (sh->>'r')::int = (cell->>0)::int and (sh->>'c')::int = (cell->>1)::int) then
        v_n := v_n + 1;
      end if;
    end loop;
  end loop;
  v_players := jsonb_set(v_players, array[v_me::text, 'spent'], to_jsonb(v_spent + 2));
  v_players := jsonb_set(v_players, array[v_me::text, 'sonars'],
    coalesce(v_players->v_me->'sonars', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('r', p_r, 'c', p_c, 'n', v_n)));
  update battleships_rooms set state = jsonb_set(v_state, '{players}', v_players),
    version = version + 1, updated_at = now() where id = p_room_id;
  return jsonb_build_object('n', v_n, 'version', v_room.version + 1);
end$$;

grant execute on function battleships_configure(uuid, text, boolean)      to anon, authenticated;
grant execute on function battleships_start(uuid, text)                    to anon, authenticated;
grant execute on function battleships_sonar(uuid, text, int, int)          to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/30_turborush_time_trials.sql
-- #############################################################################

-- =============================================================================
-- Turbo Rush Time Trials: tägliche/3-stündliche/7-tägige Challenge + Bestzeiten
-- =============================================================================

create table if not exists turborush_time_trial_scores (
  id             bigint generated always as identity primary key,
  period_type    text not null check (period_type in ('daily', 'three_hour', 'weekly')),
  period_key     text not null,
  seed           bigint not null check (seed between 0 and 4294967295),
  account_id     uuid not null references accounts(id) on delete cascade,
  time_ms        integer not null check (time_ms between 1000 and 3600000),
  ghost_data     jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint turborush_time_trial_scores_period_account_key
    unique (period_type, period_key, account_id)
);

alter table turborush_time_trial_scores add column if not exists ghost_data jsonb;

-- Alte RPCs zuerst entfernen, da sich period_key von date zu text ändert.
drop function if exists turborush_time_trial_leaderboard(text, integer);
drop function if exists turborush_time_trial_submit(text, text, text, integer);
drop function if exists turborush_time_trial_submit(text, text, text, integer, jsonb);
drop function if exists turborush_time_trial_seed(text, date);
drop function if exists turborush_time_trial_seed(text, text);
drop function if exists turborush_time_trial_period_key(text);

alter table turborush_time_trial_scores
  drop constraint if exists turborush_time_trial_scores_period_type_check;
alter table turborush_time_trial_scores
  alter column period_key type text using period_key::text;
alter table turborush_time_trial_scores
  add constraint turborush_time_trial_scores_period_type_check
  check (period_type in ('daily', 'three_hour', 'weekly')) not valid;
alter table turborush_time_trial_scores
  validate constraint turborush_time_trial_scores_period_type_check;

drop index if exists turborush_time_trial_scores_leaderboard_idx;
create index if not exists turborush_time_trial_scores_leaderboard_idx
  on turborush_time_trial_scores (period_type, period_key, seed, time_ms, updated_at, id);
create index if not exists turborush_time_trial_scores_account_period_idx
  on turborush_time_trial_scores (account_id, period_type, period_key);

alter table turborush_time_trial_scores enable row level security;
revoke all on table turborush_time_trial_scores from anon, authenticated;

-- Berliner Tagesdatum, Beginn des lokalen 3-Stunden-Fensters oder Wochen-Montag.
-- Die IANA-Zeitzone berücksichtigt Sommer- und Winterzeit automatisch.
create or replace function turborush_time_trial_period_key(p_period_type text)
returns text
language sql stable security invoker set search_path = '' as $$
  with berlin_clock as (
    select now() at time zone 'Europe/Berlin' as local_now
  )
  select case lower(trim(p_period_type))
    when 'daily' then to_char(local_now::date, 'YYYY-MM-DD')
    when 'three_hour' then to_char(
      date_bin(interval '3 hours', local_now, timestamp '2000-01-01'),
      'YYYY-MM-DD"T"HH24:MI'
    )
    when 'weekly' then to_char(date_trunc('week', local_now)::date, 'YYYY-MM-DD')
    else null
  end
  from berlin_clock;
$$;

-- Absolutes Ende einer Challenge. Alte UTC-3-Stunden-Keys mit Z bleiben
-- auswertbar; neue Perioden folgen der Berliner Wanduhr.
create or replace function turborush_time_trial_period_end(
  p_period_type text,
  p_period_key text
) returns timestamptz
language plpgsql immutable security invoker set search_path = '' as $$
declare
  v_period text := pg_catalog.lower(pg_catalog.btrim(p_period_type));
begin
  if v_period = 'daily' and p_period_key ~ '^\d{4}-\d{2}-\d{2}$' then
    return ((p_period_key::date + 1)::timestamp at time zone 'Europe/Berlin');
  elsif v_period = 'weekly' and p_period_key ~ '^\d{4}-\d{2}-\d{2}$' then
    return ((p_period_key::date + 7)::timestamp at time zone 'Europe/Berlin');
  elsif v_period = 'three_hour'
        and p_period_key ~ '^\d{4}-\d{2}-\d{2}T\d{2}:00Z$' then
    return p_period_key::timestamptz + interval '3 hours';
  elsif v_period = 'three_hour'
        and p_period_key ~ '^\d{4}-\d{2}-\d{2}T\d{2}:00$' then
    return ((p_period_key::timestamp + interval '3 hours') at time zone 'Europe/Berlin');
  end if;
  return null;
exception when others then
  return null;
end;
$$;

revoke execute on function turborush_time_trial_period_end(text, text) from public, anon, authenticated;

-- FNV-1a über einen reinen ASCII-Challenge-Key; entspricht time-trial.js.
-- v2 trennt die neuen Drei-Runden-Zeiten von früheren Ein-Runden-Zeiten.
create or replace function turborush_time_trial_seed(p_period_type text, p_period_key text)
returns bigint
language plpgsql immutable security invoker set search_path = '' as $$
declare
  v_text text := 'turborush:v2:' || lower(trim(p_period_type)) || ':' || p_period_key::text;
  v_hash bigint := 2166136261;
  v_i integer;
begin
  for v_i in 1..length(v_text) loop
    v_hash := ((v_hash # ascii(substr(v_text, v_i, 1))) * 16777619) & 4294967295;
  end loop;
  return v_hash;
end;
$$;

create or replace function turborush_time_trial_submit(
  p_username text,
  p_code text,
  p_period_type text,
  p_time_ms integer,
  p_ghost jsonb default null
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_account accounts%rowtype;
  v_period text := lower(trim(coalesce(p_period_type, '')));
  v_key text;
  v_seed bigint;
  v_saved boolean := false;
begin
  if v_period not in ('daily', 'three_hour', 'weekly') then raise exception 'invalid period type'; end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then
    raise exception 'invalid time';
  end if;
  if p_ghost is not null and (
       jsonb_typeof(p_ghost) is distinct from 'object'
       or case p_ghost->>'version'
            when '1' then
              jsonb_typeof(p_ghost->'samples') is distinct from 'array'
              or jsonb_array_length(p_ghost->'samples') < 2
              or jsonb_array_length(p_ghost->'samples') > 6000
            when '2' then
              jsonb_typeof(p_ghost->'inputs') is distinct from 'array'
              or jsonb_typeof(p_ghost->'keyframes') is distinct from 'array'
              or jsonb_array_length(p_ghost->'inputs') > 20000
              or jsonb_array_length(p_ghost->'keyframes') < 2
              or jsonb_array_length(p_ghost->'keyframes') > 3000
              or coalesce((p_ghost->>'duration_ms')::integer, 0) < 1000
            else true
          end
       or octet_length(p_ghost::text) > 300000
     ) then
    raise exception 'invalid ghost data';
  end if;

  select * into v_account from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_account.locked, false) then raise exception 'account locked'; end if;
  if v_account.locked_until is not null and v_account.locked_until > now() then
    raise exception 'account locked';
  end if;
  if v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, upper(trim(coalesce(p_code, '')))) then
    raise exception 'wrong code';
  end if;

  v_key := turborush_time_trial_period_key(v_period);
  v_seed := turborush_time_trial_seed(v_period, v_key);

  insert into turborush_time_trial_scores (period_type, period_key, seed, account_id, time_ms, ghost_data)
  values (v_period, v_key, v_seed, v_account.id, p_time_ms, p_ghost)
  on conflict (period_type, period_key, account_id) do update
    set time_ms = excluded.time_ms,
        seed = excluded.seed,
        ghost_data = excluded.ghost_data,
        updated_at = now()
    where excluded.seed <> turborush_time_trial_scores.seed
       or excluded.time_ms < turborush_time_trial_scores.time_ms
       or (
         excluded.time_ms = turborush_time_trial_scores.time_ms
         and turborush_time_trial_scores.ghost_data is null
         and excluded.ghost_data is not null
       );
  v_saved := found;

  return query
    select v_saved, s.time_ms
    from turborush_time_trial_scores s
    where s.period_type = v_period
      and s.period_key = v_key
      and s.account_id = v_account.id;
end;
$$;

revoke execute on function turborush_time_trial_submit(text, text, text, integer, jsonb) from public;
grant execute on function turborush_time_trial_submit(text, text, text, integer, jsonb) to anon, authenticated;

create or replace function turborush_time_trial_leaderboard(
  p_period_type text,
  p_limit integer default 20
) returns table(
  rank bigint,
  period_key text,
  seed bigint,
  user_id uuid,
  username text,
  display_name text,
  avatar text,
  time_ms integer,
  ghost_data jsonb
)
language sql stable security definer set search_path = public, extensions as $$
  with current_challenge as (
    select lower(trim(p_period_type)) as period_type,
           turborush_time_trial_period_key(p_period_type) as period_key,
           turborush_time_trial_seed(
             p_period_type,
             turborush_time_trial_period_key(p_period_type)
           ) as seed
  ), ranked as (
    select row_number() over (order by s.time_ms, s.updated_at, s.id) as rank,
           s.period_key, s.seed, a.id as user_id, a.username, a.display_name,
           coalesce(av.value, nullif(a.avatar, '')) as avatar, s.time_ms, s.ghost_data
    from turborush_time_trial_scores s
    join accounts a on a.id = s.account_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
    left join avatars av on av.id = a.avatar_id
    join current_challenge c
      on c.period_type = s.period_type and c.period_key = s.period_key and c.seed = s.seed
  )
  select r.rank, r.period_key, r.seed, r.user_id, r.username,
         r.display_name, r.avatar, r.time_ms, r.ghost_data
  from ranked r
  order by r.rank
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke execute on function turborush_time_trial_leaderboard(text, integer) from public;
grant execute on function turborush_time_trial_leaderboard(text, integer) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/40_admin_console_and_tournaments.sql
-- #############################################################################

-- Dedicated admin console and timed Turbo Rush tournaments.
-- Secrets and session tokens are never stored in plaintext.

create schema if not exists private;

create table if not exists public.admin_console_config (
  id smallint primary key default 1 check (id = 1),
  key_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_by text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_console_sessions (
  token_hash bytea primary key,
  admin_username text not null references public.accounts(username) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists admin_console_sessions_expiry_idx
  on public.admin_console_sessions (expires_at);

create table if not exists public.turborush_tournaments (
  id uuid primary key default extensions.gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 60),
  prize_label text not null check (char_length(prize_label) between 1 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  seed bigint not null check (seed between 0 and 4294967295),
  difficulty integer not null default 2 check (difficulty between 0 and 3),
  track_length integer not null default 1 check (track_length between 0 and 3),
  track_type text not null default 'classic' check (track_type in ('classic','technical','speed')),
  obstacle_count integer not null default 10 check (obstacle_count between 0 and 30),
  laps integer not null default 3 check (laps between 1 and 9),
  status text not null default 'scheduled' check (status in ('scheduled','active','resolved','cancelled')),
  created_by text not null,
  winner_account_id uuid references public.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (ends_at > starts_at),
  check (ends_at <= starts_at + interval '31 days')
);
create index if not exists turborush_tournaments_window_idx
  on public.turborush_tournaments (starts_at, ends_at, status);

create table if not exists public.turborush_tournament_scores (
  tournament_id uuid not null references public.turborush_tournaments(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  time_ms integer not null check (time_ms between 1000 and 3600000),
  ghost_data jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tournament_id, account_id)
);
create index if not exists turborush_tournament_scores_rank_idx
  on public.turborush_tournament_scores (tournament_id, time_ms, updated_at);

create table if not exists public.turborush_race_history (
  id bigint generated always as identity primary key,
  lobby_code text not null,
  race_id text not null,
  seed bigint,
  difficulty integer,
  track_length integer,
  track_type text,
  obstacle_count integer,
  track_version integer,
  track_signature text,
  players jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (lobby_code, race_id)
);
create index if not exists turborush_race_history_started_idx
  on public.turborush_race_history (started_at desc);

alter table public.admin_console_config enable row level security;
alter table public.admin_console_sessions enable row level security;
alter table public.turborush_tournaments enable row level security;
alter table public.turborush_tournament_scores enable row level security;
alter table public.turborush_race_history enable row level security;

revoke all on table public.admin_console_config from anon, authenticated;
revoke all on table public.admin_console_sessions from anon, authenticated;
revoke all on table public.turborush_tournaments from anon, authenticated;
revoke all on table public.turborush_tournament_scores from anon, authenticated;
revoke all on table public.turborush_race_history from anon, authenticated;

create or replace function private.admin_console_actor(p_token text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_admin text;
begin
  if coalesce(pg_catalog.length(p_token), 0) < 32 then
    raise exception 'Admin-Sitzung fehlt';
  end if;
  delete from public.admin_console_sessions where expires_at <= pg_catalog.now();
  select s.admin_username into v_admin
  from public.admin_console_sessions s
  join public.accounts a on a.username = s.admin_username
  where s.token_hash = extensions.digest(p_token, 'sha256')
    and s.expires_at > pg_catalog.now()
    and a.role = 'dev'
    and not coalesce(a.locked, false)
  for update of s;
  if v_admin is null then raise exception 'Admin-Sitzung ist abgelaufen'; end if;
  update public.admin_console_sessions
  set last_used_at = pg_catalog.now(), expires_at = pg_catalog.now() + interval '30 minutes'
  where token_hash = extensions.digest(p_token, 'sha256');
  return v_admin;
end;
$$;
revoke execute on function private.admin_console_actor(text) from public, anon, authenticated;

create or replace function public.admin_console_setup_key(
  p_admin_username text, p_admin_code text, p_new_key text
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin public.accounts%rowtype;
begin
  if pg_catalog.length(coalesce(p_new_key, '')) < 12 or pg_catalog.length(p_new_key) > 128 then
    raise exception 'Admin-Schlüssel muss 12 bis 128 Zeichen lang sein';
  end if;
  if exists (select 1 from public.admin_console_config where id = 1) then
    raise exception 'Admin-Schlüssel ist bereits eingerichtet';
  end if;
  select * into v_admin from public.accounts
    where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found or v_admin.role is distinct from 'dev'
     or v_admin.code_hash is null
     or not private.code_matches(v_admin.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, '')))) then
    raise exception 'Keine Berechtigung';
  end if;
  insert into public.admin_console_config(id, key_hash, updated_by)
  values (1, extensions.crypt(p_new_key, extensions.gen_salt('bf', 12)), v_admin.username);
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_admin.username, v_admin.username, 'admin_console:setup_key');
end;
$$;
revoke execute on function public.admin_console_setup_key(text,text,text) from public;
grant execute on function public.admin_console_setup_key(text,text,text) to anon, authenticated;

create or replace function public.admin_console_login(
  p_admin_username text, p_admin_code text, p_key text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.accounts%rowtype;
  v_cfg public.admin_console_config%rowtype;
  v_token text;
begin
  select * into v_cfg from public.admin_console_config where id = 1 for update;
  if not found then return pg_catalog.jsonb_build_object('ok', false, 'setup_required', true, 'message', 'Admin-Schlüssel zuerst einrichten'); end if;
  if v_cfg.locked_until is not null and v_cfg.locked_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Zu viele Versuche. Bitte später erneut versuchen.');
  end if;
  select * into v_admin from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found or v_admin.role is distinct from 'dev' or coalesce(v_admin.locked, false)
     or v_admin.code_hash is null
     or not private.code_matches(v_admin.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, ''))))
     or v_cfg.key_hash <> extensions.crypt(coalesce(p_key, ''), v_cfg.key_hash) then
    update public.admin_console_config
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then pg_catalog.now() + interval '10 minutes' else null end
    where id = 1;
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Anmeldung fehlgeschlagen');
  end if;
  update public.admin_console_config set failed_attempts = 0, locked_until = null where id = 1;
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_console_sessions(token_hash, admin_username, expires_at)
  values (extensions.digest(v_token, 'sha256'), v_admin.username, pg_catalog.now() + interval '30 minutes');
  return pg_catalog.jsonb_build_object('ok', true, 'token', v_token, 'expires_in', 1800);
end;
$$;
revoke execute on function public.admin_console_login(text,text,text) from public;
grant execute on function public.admin_console_login(text,text,text) to anon, authenticated;

create or replace function public.admin_console_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.admin_console_sessions
  where token_hash = extensions.digest(coalesce(p_token, ''), 'sha256');
$$;
revoke execute on function public.admin_console_logout(text) from public;
grant execute on function public.admin_console_logout(text) to anon, authenticated;

create or replace function public.admin_console_dashboard(p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select pg_catalog.jsonb_build_object(
    'actor', v_actor,
    'generated_at', pg_catalog.now(),
    'stats', pg_catalog.jsonb_build_object(
      'accounts', (select count(*) from public.accounts),
      'online_accounts', (select count(*) from public.accounts where last_seen_at > pg_catalog.now() - interval '5 minutes'),
      'locked_accounts', (select count(*) from public.accounts where coalesce(locked, false)),
      'turbo_lobbies', (select count(*) from public.race_lobbies where updated_at > pg_catalog.now() - interval '2 hours'),
      'color_lobbies', (select count(*) from public.uno_rooms where updated_at > pg_catalog.now() - interval '2 hours'),
      'party_lobbies', (select count(*) from public.lobbies where updated_at > pg_catalog.now() - interval '2 hours')
    ),
    'accounts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'username', a.username, 'display_name', a.display_name, 'role', a.role,
      'locked', coalesce(a.locked, false), 'created_at', a.created_at,
      'last_seen_at', a.last_seen_at, 'balance_cents', a.balance_cents
    ) order by a.last_seen_at desc) from public.accounts a), '[]'::jsonb),
    'race_lobbies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'code', r.code, 'state', r.state, 'created_at', r.created_at, 'updated_at', r.updated_at
    ) order by r.updated_at desc) from public.race_lobbies r where r.updated_at > pg_catalog.now() - interval '2 hours'), '[]'::jsonb),
    'uno_lobbies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'code', u.code, 'state', u.state, 'created_at', u.created_at, 'updated_at', u.updated_at
    ) order by u.updated_at desc) from public.uno_rooms u where u.updated_at > pg_catalog.now() - interval '2 hours'), '[]'::jsonb),
    'party_lobbies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'code', l.code, 'state', l.state, 'created_at', l.created_at, 'updated_at', l.updated_at
    ) order by l.updated_at desc) from public.lobbies l where l.updated_at > pg_catalog.now() - interval '2 hours'), '[]'::jsonb),
    'race_history', coalesce((select pg_catalog.jsonb_agg(to_jsonb(h) order by h.started_at desc)
      from (select * from public.turborush_race_history order by started_at desc limit 100) h), '[]'::jsonb),
    'tournaments', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', t.id, 'title', t.title, 'prize_label', t.prize_label, 'starts_at', t.starts_at,
      'ends_at', t.ends_at, 'seed', t.seed, 'difficulty', t.difficulty,
      'track_length', t.track_length, 'track_type', t.track_type,
      'obstacle_count', t.obstacle_count, 'laps', t.laps, 'status', t.status,
      'created_by', t.created_by, 'winner_account_id', t.winner_account_id,
      'entries', (select count(*) from public.turborush_tournament_scores s where s.tournament_id = t.id)
    ) order by t.created_at desc) from public.turborush_tournaments t), '[]'::jsonb),
    'audit', coalesce((select pg_catalog.jsonb_agg(to_jsonb(x) order by x.created_at desc)
      from (select id, admin_username, target_username, action, created_at
            from public.account_admin_audit order by created_at desc limit 100) x), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function public.admin_console_dashboard(text) from public;
grant execute on function public.admin_console_dashboard(text) to anon, authenticated;

create or replace function public.admin_console_set_account_lock(
  p_token text, p_target_username text, p_locked boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_target text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_target_username, ''))); v_role text;
begin
  v_actor := private.admin_console_actor(p_token);
  select role into v_role from public.accounts where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if coalesce(p_locked, false) and v_role = 'dev' then raise exception 'Dev-Accounts können nicht gesperrt werden'; end if;
  update public.accounts set locked = coalesce(p_locked, false) where username = v_target;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_target, case when coalesce(p_locked, false) then 'console:ban' else 'console:unban' end);
end;
$$;
revoke execute on function public.admin_console_set_account_lock(text,text,boolean) from public;
grant execute on function public.admin_console_set_account_lock(text,text,boolean) to anon, authenticated;

create or replace function public.admin_console_close_lobby(
  p_token text, p_kind text, p_code text
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_kind text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_kind, ''))); v_code text := pg_catalog.btrim(coalesce(p_code, ''));
begin
  v_actor := private.admin_console_actor(p_token);
  if v_kind = 'turborush' then delete from public.race_lobbies where code = v_code;
  elsif v_kind = 'colorclash' then delete from public.uno_rooms where code = v_code;
  elsif v_kind = 'party' then delete from public.lobbies where code = v_code;
  else raise exception 'Unbekannter Lobby-Typ'; end if;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_code, 'console:close_lobby:' || v_kind);
end;
$$;
revoke execute on function public.admin_console_close_lobby(text,text,text) from public;
grant execute on function public.admin_console_close_lobby(text,text,text) to anon, authenticated;

create or replace function public.admin_console_create_tournament(
  p_token text, p_title text, p_prize_label text, p_starts_at timestamptz,
  p_ends_at timestamptz, p_difficulty integer default 2, p_track_length integer default 1,
  p_track_type text default 'classic', p_obstacle_count integer default 10, p_laps integer default 3
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_id uuid; v_seed bigint;
begin
  v_actor := private.admin_console_actor(p_token);
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at or p_ends_at > p_starts_at + interval '31 days' then
    raise exception 'Ungültiges Turnier-Zeitfenster';
  end if;
  if p_ends_at <= pg_catalog.now() then raise exception 'Turnierende liegt in der Vergangenheit'; end if;
  v_seed := pg_catalog.floor(pg_catalog.random() * 4294967296)::bigint;
  insert into public.turborush_tournaments(
    title, prize_label, starts_at, ends_at, seed, difficulty, track_length,
    track_type, obstacle_count, laps, status, created_by
  ) values (
    pg_catalog.btrim(p_title), pg_catalog.btrim(p_prize_label), p_starts_at, p_ends_at,
    v_seed, p_difficulty, p_track_length, pg_catalog.lower(pg_catalog.btrim(p_track_type)),
    p_obstacle_count, p_laps,
    case when p_starts_at <= pg_catalog.now() then 'active' else 'scheduled' end, v_actor
  ) returning id into v_id;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_id::text, 'console:create_tournament');
  return v_id;
end;
$$;
revoke execute on function public.admin_console_create_tournament(text,text,text,timestamptz,timestamptz,integer,integer,text,integer,integer) from public;
grant execute on function public.admin_console_create_tournament(text,text,text,timestamptz,timestamptz,integer,integer,text,integer,integer) to anon, authenticated;

create or replace function public.admin_console_resolve_tournament(p_token text, p_tournament_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_t public.turborush_tournaments%rowtype; v_winner uuid; v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select * into v_t from public.turborush_tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Turnier nicht gefunden'; end if;
  if v_t.ends_at > pg_catalog.now() then raise exception 'Turnier läuft noch'; end if;
  -- Bestenlisten-Gebannte und Gesperrte können kein Turnier gewinnen
  select s.account_id into v_winner from public.turborush_tournament_scores s
  join public.accounts a on a.id = s.account_id
  where s.tournament_id = p_tournament_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
  order by s.time_ms, s.updated_at, s.account_id limit 1;
  update public.turborush_tournaments set status = 'resolved', winner_account_id = v_winner, resolved_at = pg_catalog.now()
  where id = p_tournament_id;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, p_tournament_id::text, 'console:resolve_tournament');
  select pg_catalog.jsonb_build_object('winner_account_id', v_winner, 'username', a.username,
    'display_name', a.display_name, 'prize_label', v_t.prize_label) into v_result
  from public.accounts a where a.id = v_winner;
  return coalesce(v_result, pg_catalog.jsonb_build_object('winner_account_id', null, 'prize_label', v_t.prize_label));
end;
$$;
revoke execute on function public.admin_console_resolve_tournament(text,uuid) from public;
grant execute on function public.admin_console_resolve_tournament(text,uuid) to anon, authenticated;

create or replace function public.turborush_active_tournaments()
returns table(id uuid, title text, prize_label text, starts_at timestamptz, ends_at timestamptz,
  seed bigint, difficulty integer, track_length integer, track_type text,
  obstacle_count integer, laps integer, status text, entries bigint)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, t.prize_label, t.starts_at, t.ends_at, t.seed, t.difficulty,
    t.track_length, t.track_type, t.obstacle_count, t.laps,
    case when t.starts_at <= pg_catalog.now() then 'active' else 'scheduled' end,
    (select count(*) from public.turborush_tournament_scores s where s.tournament_id = t.id)
  from public.turborush_tournaments t
  where t.status in ('scheduled','active')
    and t.ends_at > pg_catalog.now()
  order by (t.starts_at <= pg_catalog.now()) desc, t.starts_at;
$$;
revoke execute on function public.turborush_active_tournaments() from public;
grant execute on function public.turborush_active_tournaments() to anon, authenticated;

create or replace function public.turborush_tournament_leaderboard(p_tournament_id uuid, p_limit integer default 20)
returns table(rank bigint, user_id uuid, username text, display_name text, avatar text, time_ms integer, ghost_data jsonb)
language sql stable security definer set search_path = '' as $$
  select row_number() over(order by s.time_ms, s.updated_at, s.account_id), a.id, a.username,
    a.display_name, nullif(a.avatar, ''), s.time_ms, s.ghost_data
  from public.turborush_tournament_scores s join public.accounts a on a.id = s.account_id
  where s.tournament_id = p_tournament_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
  order by s.time_ms, s.updated_at, s.account_id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;
revoke execute on function public.turborush_tournament_leaderboard(uuid,integer) from public;
grant execute on function public.turborush_tournament_leaderboard(uuid,integer) to anon, authenticated;

create or replace function public.turborush_tournament_submit(
  p_username text, p_code text, p_tournament_id uuid, p_time_ms integer, p_ghost jsonb default null
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = '' as $$
declare v_account public.accounts%rowtype; v_t public.turborush_tournaments%rowtype; v_saved boolean := false;
begin
  select * into v_t from public.turborush_tournaments where id = p_tournament_id;
  if not found or v_t.status in ('resolved','cancelled') or pg_catalog.now() < v_t.starts_at or pg_catalog.now() >= v_t.ends_at then
    raise exception 'Turnier ist nicht aktiv';
  end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then raise exception 'Ungültige Zeit'; end if;
  if p_ghost is not null and (pg_catalog.jsonb_typeof(p_ghost) is distinct from 'object' or pg_catalog.octet_length(p_ghost::text) > 300000) then
    raise exception 'Ungültige Ghost-Daten';
  end if;
  select * into v_account from public.accounts where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));
  if not found or coalesce(v_account.locked, false) or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  insert into public.turborush_tournament_scores(tournament_id, account_id, time_ms, ghost_data)
  values (p_tournament_id, v_account.id, p_time_ms, p_ghost)
  on conflict (tournament_id, account_id) do update set
    time_ms = excluded.time_ms, ghost_data = excluded.ghost_data, updated_at = pg_catalog.now()
  where excluded.time_ms < public.turborush_tournament_scores.time_ms
     or (excluded.time_ms = public.turborush_tournament_scores.time_ms
       and public.turborush_tournament_scores.ghost_data is null and excluded.ghost_data is not null);
  v_saved := found;
  return query select v_saved, s.time_ms from public.turborush_tournament_scores s
    where s.tournament_id = p_tournament_id and s.account_id = v_account.id;
end;
$$;
revoke execute on function public.turborush_tournament_submit(text,text,uuid,integer,jsonb) from public;
grant execute on function public.turborush_tournament_submit(text,text,uuid,integer,jsonb) to anon, authenticated;

create or replace function public.capture_turborush_race_history()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_race_id text;
begin
  if coalesce((new.state->>'started')::boolean, false)
     and not coalesce((old.state->>'started')::boolean, false) then
    v_race_id := coalesce(new.state->>'raceId', extract(epoch from new.updated_at)::text);
    insert into public.turborush_race_history(
      lobby_code, race_id, seed, difficulty, track_length, track_type,
      obstacle_count, track_version, track_signature, players, started_at
    ) values (
      new.code, v_race_id, nullif(new.state->>'seed','')::bigint,
      nullif(new.state->>'difficulty','')::integer, nullif(new.state->>'trackLength','')::integer,
      new.state->>'trackType', nullif(new.state->>'obstacleCount','')::integer,
      nullif(new.state->>'trackVersion','')::integer, new.state->>'trackSignature',
      coalesce(new.state->'players', '[]'::jsonb),
      coalesce(to_timestamp(nullif(new.state->>'startedAt','')::double precision / 1000), new.updated_at)
    ) on conflict (lobby_code, race_id) do nothing;
  end if;
  return new;
exception when invalid_text_representation then
  return new;
end;
$$;
revoke execute on function public.capture_turborush_race_history() from public, anon, authenticated;
drop trigger if exists race_lobbies_capture_history on public.race_lobbies;
create trigger race_lobbies_capture_history after update of state on public.race_lobbies
for each row execute function public.capture_turborush_race_history();


-- #############################################################################
-- ## QUELLE: schema/45_secret_reward_codes.sql
-- #############################################################################

-- =============================================================================
-- SECRET-CODES UND EXKLUSIVE KONTO-EXTRAS
-- =============================================================================

create table if not exists public.secret_reward_codes (
  id uuid primary key default extensions.gen_random_uuid(),
  code_hash bytea not null unique,
  code_hint text not null check (char_length(code_hint) between 2 and 8),
  label text not null check (char_length(label) between 2 and 80),
  reward jsonb not null check (pg_catalog.jsonb_typeof(reward) = 'object' and reward ? 'entitlement_key'),
  max_redemptions integer not null default 1 check (max_redemptions between 1 and 100000),
  redemption_count integer not null default 0 check (redemption_count >= 0 and redemption_count <= max_redemptions),
  starts_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz,
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default pg_catalog.now(),
  check (expires_at is null or expires_at > starts_at)
);
create index if not exists secret_reward_codes_active_window_idx
  on public.secret_reward_codes (active, starts_at, expires_at);

create table if not exists public.account_entitlements (
  account_id uuid not null references public.accounts(id) on delete cascade,
  entitlement_key text not null check (entitlement_key ~ '^[a-z0-9][a-z0-9._-]{2,79}$'),
  label text not null check (char_length(label) between 2 and 80),
  reward jsonb not null check (pg_catalog.jsonb_typeof(reward) = 'object'),
  source_code_id uuid references public.secret_reward_codes(id) on delete set null,
  unlocked_at timestamptz not null default pg_catalog.now(),
  primary key (account_id, entitlement_key)
);
create index if not exists account_entitlements_unlocked_idx
  on public.account_entitlements (account_id, unlocked_at desc);
create index if not exists account_entitlements_source_code_idx
  on public.account_entitlements (source_code_id);

create table if not exists public.secret_code_redemptions (
  code_id uuid not null references public.secret_reward_codes(id) on delete restrict,
  account_id uuid not null references public.accounts(id) on delete cascade,
  redeemed_at timestamptz not null default pg_catalog.now(),
  primary key (code_id, account_id)
);
create index if not exists secret_code_redemptions_account_idx
  on public.secret_code_redemptions (account_id, redeemed_at desc);

alter table public.secret_reward_codes enable row level security;
alter table public.account_entitlements enable row level security;
alter table public.secret_code_redemptions enable row level security;

revoke all on table public.secret_reward_codes from public, anon, authenticated;
revoke all on table public.account_entitlements from public, anon, authenticated;
revoke all on table public.secret_code_redemptions from public, anon, authenticated;
grant select, insert, update, delete on table public.secret_reward_codes to service_role;
grant select, insert, update, delete on table public.account_entitlements to service_role;
grant select, insert, update, delete on table public.secret_code_redemptions to service_role;

-- Was ein Konto besitzt: eingelöste Extras – Admins (Rolle dev) zusätzlich automatisch jedes Extra aus jedem
-- Secret-Code (bei gleichem Schlüssel zählt der neueste Code). Ohne Admin-Rolle fällt das sofort wieder weg.
create schema if not exists private;
create or replace view private.account_owned_entitlements as
  select e.account_id, e.entitlement_key, e.label, e.reward, e.source_code_id, e.unlocked_at
  from public.account_entitlements e
  union all
  select a.id, c.entitlement_key, c.label, c.reward, c.id, c.created_at
  from public.accounts a
  cross join (
    select distinct on (pg_catalog.lower(pg_catalog.btrim(s.reward->>'entitlement_key')))
      pg_catalog.lower(pg_catalog.btrim(s.reward->>'entitlement_key')) as entitlement_key, s.label, s.reward, s.id, s.created_at
    from public.secret_reward_codes s
    order by 1, s.created_at desc
  ) c
  where a.role = 'dev'
    and c.entitlement_key ~ '^[a-z0-9][a-z0-9._-]{2,79}$'
    and not exists (select 1 from public.account_entitlements e where e.account_id = a.id and e.entitlement_key = c.entitlement_key);
revoke all on private.account_owned_entitlements from public, anon, authenticated;

create or replace function public.account_secret_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'entitlement_key', e.entitlement_key,
        'label', e.label,
        'reward', e.reward,
        'unlocked_at', e.unlocked_at
      )
      order by e.unlocked_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.account_entitlements e
  where e.account_id = v_account.id;

  return v_result;
end;
$$;
revoke execute on function public.account_secret_rewards(text,text) from public;
grant execute on function public.account_secret_rewards(text,text) to anon, authenticated;

create or replace function public.account_redeem_secret_code(
  p_username text,
  p_code text,
  p_secret_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_offer public.secret_reward_codes%rowtype;
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_secret_code, ''))),
    '[^A-Z0-9]',
    '',
    'g'
  );
  v_key text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  select * into v_offer
  from public.secret_reward_codes
  where code_hash = extensions.digest(v_secret, 'sha256')
  for update;

  if not found
     or not v_offer.active
     or v_offer.starts_at > pg_catalog.now()
     or (v_offer.expires_at is not null and v_offer.expires_at <= pg_catalog.now()) then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  if exists (
    select 1 from public.secret_code_redemptions r
    where r.code_id = v_offer.id and r.account_id = v_account.id
  ) then
    raise exception 'Secret-Code wurde mit diesem Konto bereits eingelöst';
  end if;
  if v_offer.redemption_count >= v_offer.max_redemptions then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  v_key := pg_catalog.lower(pg_catalog.btrim(v_offer.reward->>'entitlement_key'));
  if v_key is null or v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Belohnung ist falsch eingerichtet';
  end if;
  if exists (
    select 1 from public.account_entitlements e
    where e.account_id = v_account.id and e.entitlement_key = v_key
  ) then
    raise exception 'Dieses Extra ist bereits freigeschaltet';
  end if;

  insert into public.secret_code_redemptions(code_id, account_id)
  values (v_offer.id, v_account.id);

  insert into public.account_entitlements(
    account_id, entitlement_key, label, reward, source_code_id
  ) values (
    v_account.id, v_key, v_offer.label, v_offer.reward, v_offer.id
  );

  update public.secret_reward_codes
  set redemption_count = redemption_count + 1
  where id = v_offer.id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'entitlement_key', v_key,
    'label', v_offer.label,
    'reward', v_offer.reward
  );
end;
$$;
revoke execute on function public.account_redeem_secret_code(text,text,text) from public;
grant execute on function public.account_redeem_secret_code(text,text,text) to anon, authenticated;

create or replace function public.admin_console_secret_codes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);

  select pg_catalog.jsonb_build_object(
    'actor', v_actor,
    'codes', coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', c.id,
            'code_hint', c.code_hint,
            'label', c.label,
            'reward', c.reward,
            'max_redemptions', c.max_redemptions,
            'redemption_count', c.redemption_count,
            'starts_at', c.starts_at,
            'expires_at', c.expires_at,
            'active', c.active,
            'created_by', c.created_by,
            'created_at', c.created_at
          )
          order by c.created_at desc
        )
        from public.secret_reward_codes c
      ),
      '[]'::jsonb
    )
  ) into v_result;

  return v_result;
end;
$$;
revoke execute on function public.admin_console_secret_codes(text) from public;
grant execute on function public.admin_console_secret_codes(text) to anon, authenticated;

-- PostgreSQL erlaubt das Umbenennen eines Eingabeparameters nicht per
-- CREATE OR REPLACE. Das nachfolgende private-backgrounds-Modul verwendet
-- fuer dieselbe Signatur p_asset_path; deshalb die alte RPC bei wiederholtem
-- Ausfuehren des Komplett-Setups zuerst gezielt entfernen.
drop function if exists public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text);
create function public.admin_console_create_secret_code(
  p_token text,
  p_label text,
  p_entitlement_key text,
  p_kind text default 'cosmetic',
  p_game text default 'global',
  p_asset_url text default null,
  p_max_redemptions integer default 1,
  p_expires_at timestamptz default null,
  p_custom_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_id uuid;
  v_label text := pg_catalog.btrim(coalesce(p_label, ''));
  v_key text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_entitlement_key, '')));
  v_kind text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_kind, 'cosmetic')));
  v_game text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_game, 'global')));
  v_asset text := nullif(pg_catalog.btrim(coalesce(p_asset_url, '')), '');
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_custom_code, ''))),
    '[^A-Z0-9]',
    '',
    'g'
  );
  v_reward jsonb;
begin
  v_actor := private.admin_console_actor(p_token);

  if char_length(v_label) < 2 or char_length(v_label) > 80 then
    raise exception 'Bezeichnung muss 2 bis 80 Zeichen lang sein';
  end if;
  if v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Freischaltungs-Schlüssel ist ungültig';
  end if;
  if v_kind !~ '^[a-z][a-z0-9_-]{1,31}$' then
    raise exception 'Belohnungsart ist ungültig';
  end if;
  if v_game !~ '^[a-z][a-z0-9_-]{1,31}$' then
    raise exception 'Spiel ist ungültig';
  end if;
  if p_max_redemptions is null or p_max_redemptions < 1 or p_max_redemptions > 100000 then
    raise exception 'Nutzungen müssen zwischen 1 und 100000 liegen';
  end if;
  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then
    raise exception 'Ablaufzeit muss in der Zukunft liegen';
  end if;
  if v_asset is not null and (
    char_length(v_asset) > 500 or v_asset !~* '^https://[^[:space:]]+$'
  ) then
    raise exception 'Bild muss eine gültige HTTPS-Adresse sein';
  end if;

  if v_secret = '' then
    v_secret := pg_catalog.upper(
      pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(8), 'hex'), 1, 12)
    );
  end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code muss 8 bis 32 Buchstaben oder Zahlen enthalten';
  end if;

  v_reward := pg_catalog.jsonb_strip_nulls(
    pg_catalog.jsonb_build_object(
      'entitlement_key', v_key,
      'kind', v_kind,
      'game', v_game,
      'label', v_label,
      'asset_url', v_asset
    )
  );

  begin
    insert into public.secret_reward_codes(
      code_hash, code_hint, label, reward, max_redemptions,
      expires_at, created_by
    ) values (
      extensions.digest(v_secret, 'sha256'),
      pg_catalog.right(v_secret, 4),
      v_label,
      v_reward,
      p_max_redemptions,
      p_expires_at,
      v_actor
    )
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Dieser Secret-Code existiert bereits';
  end;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, 'secret-code:' || v_id::text, 'console:create_secret_code');

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'secret_code', v_secret,
    'label', v_label,
    'reward', v_reward
  );
end;
$$;
revoke execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) from public;
grant execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) to anon, authenticated;

create or replace function public.admin_console_set_secret_code_active(
  p_token text,
  p_code_id uuid,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);

  update public.secret_reward_codes
  set active = coalesce(p_active, false)
  where id = p_code_id;
  if not found then raise exception 'Secret-Code nicht gefunden'; end if;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (
    v_actor,
    'secret-code:' || p_code_id::text,
    case when coalesce(p_active, false)
      then 'console:activate_secret_code'
      else 'console:deactivate_secret_code'
    end
  );
end;
$$;
revoke execute on function public.admin_console_set_secret_code_active(text,uuid,boolean) from public;
grant execute on function public.admin_console_set_secret_code_active(text,uuid,boolean) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/46_private_secret_backgrounds.sql
-- #############################################################################

-- Private, entitlement-gated background rewards.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'secret-rewards',
  'secret-rewards',
  false,
  5242880,
  array['image/png','image/jpeg','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.account_secret_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'entitlement_key', e.entitlement_key,
        'label', e.label,
        'reward', (e.reward - 'asset_path' - 'asset_url')
          || pg_catalog.jsonb_build_object('has_asset', nullif(e.reward->>'asset_path', '') is not null),
        'unlocked_at', e.unlocked_at
      )
      order by e.unlocked_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from private.account_owned_entitlements e
  where e.account_id = v_account.id;

  return v_result;
end;
$$;
revoke execute on function public.account_secret_rewards(text,text) from public;
grant execute on function public.account_secret_rewards(text,text) to anon, authenticated;

create or replace function public.account_redeem_secret_code(
  p_username text,
  p_code text,
  p_secret_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_offer public.secret_reward_codes%rowtype;
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_secret_code, ''))),
    '[^A-Z0-9]', '', 'g'
  );
  v_key text;
  v_safe_reward jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  select * into v_offer
  from public.secret_reward_codes
  where code_hash = extensions.digest(v_secret, 'sha256')
  for update;

  if not found
     or not v_offer.active
     or v_offer.starts_at > pg_catalog.now()
     or (v_offer.expires_at is not null and v_offer.expires_at <= pg_catalog.now())
     or v_offer.redemption_count >= v_offer.max_redemptions then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;
  if exists (
    select 1 from public.secret_code_redemptions r
    where r.code_id = v_offer.id and r.account_id = v_account.id
  ) then
    raise exception 'Secret-Code wurde mit diesem Konto bereits eingelöst';
  end if;

  v_key := pg_catalog.lower(pg_catalog.btrim(v_offer.reward->>'entitlement_key'));
  if v_key is null or v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Belohnung ist falsch eingerichtet';
  end if;
  if exists (
    select 1 from public.account_entitlements e
    where e.account_id = v_account.id and e.entitlement_key = v_key
  ) then
    raise exception 'Dieses Extra ist bereits freigeschaltet';
  end if;

  insert into public.secret_code_redemptions(code_id, account_id)
  values (v_offer.id, v_account.id);
  insert into public.account_entitlements(account_id, entitlement_key, label, reward, source_code_id)
  values (v_account.id, v_key, v_offer.label, v_offer.reward, v_offer.id);
  update public.secret_reward_codes
  set redemption_count = redemption_count + 1
  where id = v_offer.id;

  v_safe_reward := (v_offer.reward - 'asset_path' - 'asset_url')
    || pg_catalog.jsonb_build_object('has_asset', nullif(v_offer.reward->>'asset_path', '') is not null);
  return pg_catalog.jsonb_build_object(
    'ok', true,
    'entitlement_key', v_key,
    'label', v_offer.label,
    'reward', v_safe_reward
  );
end;
$$;
revoke execute on function public.account_redeem_secret_code(text,text,text) from public;
grant execute on function public.account_redeem_secret_code(text,text,text) to anon, authenticated;

create or replace function public.account_secret_asset_access(
  p_username text,
  p_code text,
  p_entitlement_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_key text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_entitlement_key, '')));
  v_path text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select e.reward->>'asset_path' into v_path
  from private.account_owned_entitlements e
  where e.account_id = v_account.id
    and e.entitlement_key = v_key
    and e.reward->>'kind' in ('background','image_background','image_skin');

  if v_path is null or v_path !~ '^secret/[0-9a-f-]{36}\.(png|jpg|webp)$' then
    raise exception 'Privater Hintergrund nicht verfügbar';
  end if;
  return pg_catalog.jsonb_build_object('bucket', 'secret-rewards', 'path', v_path);
end;
$$;
revoke execute on function public.account_secret_asset_access(text,text,text) from public;
revoke execute on function public.account_secret_asset_access(text,text,text) from anon, authenticated;
grant execute on function public.account_secret_asset_access(text,text,text) to service_role;

create or replace function public.admin_console_secret_codes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select pg_catalog.jsonb_build_object(
    'actor', v_actor,
    'codes', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', c.id,
          'code_hint', c.code_hint,
          'label', c.label,
          'reward', (c.reward - 'asset_path' - 'asset_url')
            || pg_catalog.jsonb_build_object('has_asset', nullif(c.reward->>'asset_path', '') is not null),
          'max_redemptions', c.max_redemptions,
          'redemption_count', c.redemption_count,
          'starts_at', c.starts_at,
          'expires_at', c.expires_at,
          'active', c.active,
          'created_by', c.created_by,
          'created_at', c.created_at
        ) order by c.created_at desc
      )
      from public.secret_reward_codes c
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function public.admin_console_secret_codes(text) from public;
grant execute on function public.admin_console_secret_codes(text) to anon, authenticated;

drop function if exists public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text);
create function public.admin_console_create_secret_code(
  p_token text,
  p_label text,
  p_entitlement_key text,
  p_kind text default 'cosmetic',
  p_game text default 'global',
  p_asset_path text default null,
  p_max_redemptions integer default 1,
  p_expires_at timestamptz default null,
  p_custom_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_id uuid;
  v_label text := pg_catalog.btrim(coalesce(p_label, ''));
  v_key text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_entitlement_key, '')));
  v_kind text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_kind, 'cosmetic')));
  v_game text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_game, 'global')));
  v_asset text := nullif(pg_catalog.btrim(coalesce(p_asset_path, '')), '');
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_custom_code, ''))),
    '[^A-Z0-9]', '', 'g'
  );
  v_reward jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  if char_length(v_label) < 2 or char_length(v_label) > 80 then raise exception 'Bezeichnung muss 2 bis 80 Zeichen lang sein'; end if;
  if v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then raise exception 'Freischaltungs-Schlüssel ist ungültig'; end if;
  if v_kind !~ '^[a-z][a-z0-9_-]{1,31}$' then raise exception 'Belohnungsart ist ungültig'; end if;
  if v_game !~ '^[a-z][a-z0-9_-]{1,31}$' then raise exception 'Spiel ist ungültig'; end if;
  if p_max_redemptions is null or p_max_redemptions < 1 or p_max_redemptions > 100000 then raise exception 'Nutzungen müssen zwischen 1 und 100000 liegen'; end if;
  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then raise exception 'Ablaufzeit muss in der Zukunft liegen'; end if;
  if v_asset is not null and v_asset !~ '^secret/[0-9a-f-]{36}\.(png|jpg|webp)$' then raise exception 'Privater Bildpfad ist ungültig'; end if;
  if v_kind in ('background','image_background','image_skin') and v_asset is null then raise exception 'Für diese Belohnung fehlt das private Bild'; end if;

  if v_secret = '' then
    v_secret := pg_catalog.upper(pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(8), 'hex'), 1, 12));
  end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then raise exception 'Secret-Code muss 8 bis 32 Buchstaben oder Zahlen enthalten'; end if;

  v_reward := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'entitlement_key', v_key,
    'kind', v_kind,
    'game', v_game,
    'label', v_label,
    'asset_path', v_asset
  ));
  begin
    insert into public.secret_reward_codes(code_hash, code_hint, label, reward, max_redemptions, expires_at, created_by)
    values (extensions.digest(v_secret, 'sha256'), pg_catalog.right(v_secret, 4), v_label, v_reward, p_max_redemptions, p_expires_at, v_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Dieser Secret-Code existiert bereits';
  end;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, 'secret-code:' || v_id::text, 'console:create_secret_code');

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'secret_code', v_secret,
    'label', v_label,
    'reward', (v_reward - 'asset_path') || pg_catalog.jsonb_build_object('has_asset', v_asset is not null)
  );
end;
$$;
revoke execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) from public;
grant execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/50_account_rewards.sql
-- #############################################################################

-- =============================================================================
-- PERSOENLICHE ADMIN-BELOHNUNGEN
-- =============================================================================

create table if not exists public.account_rewards (
  id uuid primary key default extensions.gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 100),
  description text not null default '' check (char_length(description) <= 500),
  reward_code text check (reward_code is null or char_length(reward_code) between 1 and 200),
  reward_url text check (
    reward_url is null or (
      char_length(reward_url) <= 500
      and reward_url ~* '^https://[^[:space:]]+$'
    )
  ),
  confirmation_count smallint not null default 0 check (confirmation_count between 0 and 2),
  created_by text not null,
  created_at timestamptz not null default pg_catalog.now(),
  first_confirmed_at timestamptz,
  redeemed_at timestamptz,
  check (
    char_length(pg_catalog.btrim(description)) > 0
    or reward_code is not null
    or reward_url is not null
  )
);

create index if not exists account_rewards_pending_idx
  on public.account_rewards (account_id, confirmation_count, created_at desc);

alter table public.account_rewards enable row level security;
revoke all on table public.account_rewards from public, anon, authenticated;
grant select, insert, update, delete on table public.account_rewards to service_role;

create or replace function public.account_pending_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id,
        'title', r.title,
        'description', r.description,
        'has_code', r.reward_code is not null,
        'has_url', r.reward_url is not null,
        'confirmation_count', r.confirmation_count,
        'created_at', r.created_at
      ) order by r.created_at desc
    ),
    '[]'::jsonb
  ) into v_result
  from public.account_rewards r
  where r.account_id = v_account.id
    and r.confirmation_count < 2;

  return v_result;
end;
$$;
revoke execute on function public.account_pending_rewards(text,text) from public;
grant execute on function public.account_pending_rewards(text,text) to anon, authenticated;

create or replace function public.account_reveal_reward(
  p_username text,
  p_code text,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_reward_code text;
  v_reward_url text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select r.reward_code, r.reward_url
  into v_reward_code, v_reward_url
  from public.account_rewards r
  where r.id = p_reward_id
    and r.account_id = v_account.id
    and r.confirmation_count < 2;

  if not found then
    raise exception 'Belohnung nicht gefunden oder bereits bestätigt';
  end if;

  return pg_catalog.jsonb_build_object(
    'reward_code', v_reward_code,
    'reward_url', v_reward_url
  );
end;
$$;
revoke execute on function public.account_reveal_reward(text,text,uuid) from public;
grant execute on function public.account_reveal_reward(text,text,uuid) to anon, authenticated;

create or replace function public.account_confirm_reward(
  p_username text,
  p_code text,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_count smallint;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  update public.account_rewards
  set confirmation_count = least(2, confirmation_count + 1),
      first_confirmed_at = case
        when confirmation_count = 0 then pg_catalog.now()
        else first_confirmed_at
      end,
      redeemed_at = case
        when confirmation_count + 1 >= 2 then pg_catalog.now()
        else redeemed_at
      end
  where id = p_reward_id
    and account_id = v_account.id
    and confirmation_count < 2
  returning confirmation_count into v_count;

  if not found then
    raise exception 'Belohnung nicht gefunden oder bereits bestätigt';
  end if;

  return pg_catalog.jsonb_build_object(
    'confirmation_count', v_count,
    'done', v_count >= 2
  );
end;
$$;
revoke execute on function public.account_confirm_reward(text,text,uuid) from public;
grant execute on function public.account_confirm_reward(text,text,uuid) to anon, authenticated;

create or replace function public.admin_console_grant_reward(
  p_token text,
  p_target_username text,
  p_title text,
  p_description text default null,
  p_reward_code text default null,
  p_reward_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_target public.accounts%rowtype;
  v_id uuid;
  v_title text := pg_catalog.btrim(coalesce(p_title, ''));
  v_description text := pg_catalog.btrim(coalesce(p_description, ''));
  v_code text := nullif(pg_catalog.btrim(coalesce(p_reward_code, '')), '');
  v_url text := nullif(pg_catalog.btrim(coalesce(p_reward_url, '')), '');
begin
  v_actor := private.admin_console_actor(p_token);

  select * into v_target
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_target_username, '')));
  if not found then raise exception 'Account nicht gefunden'; end if;

  if char_length(v_title) < 2 or char_length(v_title) > 100 then
    raise exception 'Titel muss 2 bis 100 Zeichen lang sein';
  end if;
  if char_length(v_description) > 500 then
    raise exception 'Beschreibung ist zu lang';
  end if;
  if v_code is not null and char_length(v_code) > 200 then
    raise exception 'Belohnungscode ist zu lang';
  end if;
  if v_url is not null and (
    char_length(v_url) > 500 or v_url !~* '^https://[^[:space:]]+$'
  ) then
    raise exception 'Link muss eine gültige HTTPS-Adresse sein';
  end if;
  if v_description = '' and v_code is null and v_url is null then
    raise exception 'Beschreibung, Code oder Link fehlt';
  end if;

  insert into public.account_rewards(
    account_id, title, description, reward_code, reward_url, created_by
  ) values (
    v_target.id, v_title, v_description, v_code, v_url, v_actor
  ) returning id into v_id;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_target.username, 'console:grant_reward:' || v_id::text);

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'username', v_target.username,
    'display_name', v_target.display_name,
    'title', v_title
  );
end;
$$;
revoke execute on function public.admin_console_grant_reward(text,text,text,text,text,text) from public;
grant execute on function public.admin_console_grant_reward(text,text,text,text,text,text) to anon, authenticated;

create or replace function public.admin_console_rewards(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);

  select pg_catalog.jsonb_build_object(
    'actor', v_actor,
    'rewards', coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', r.id,
          'username', a.username,
          'display_name', a.display_name,
          'title', r.title,
          'has_code', r.reward_code is not null,
          'reward_url', r.reward_url,
          'confirmation_count', r.confirmation_count,
          'created_by', r.created_by,
          'created_at', r.created_at,
          'redeemed_at', r.redeemed_at
        ) order by r.created_at desc
      ),
      '[]'::jsonb
    )
  ) into v_result
  from (
    select * from public.account_rewards order by created_at desc limit 100
  ) r
  join public.accounts a on a.id = r.account_id;

  return v_result;
end;
$$;
revoke execute on function public.admin_console_rewards(text) from public;
grant execute on function public.admin_console_rewards(text) to anon, authenticated;

notify pgrst, 'reload schema';


-- #############################################################################
-- ## QUELLE: schema/55_game_rooms.sql
-- #############################################################################

-- Extensible multiplayer rooms for Connect Four, Estimation and Party Games.
create schema if not exists private;

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  game text not null check (game in ('connect4','estimation','party-spy','party-fake')),
  host_player_id text not null,
  max_players int not null check (max_players between 2 and 12),
  state jsonb not null default '{}'::jsonb,
  version int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists game_rooms_code_idx on public.game_rooms(code);
create index if not exists game_rooms_updated_idx on public.game_rooms(updated_at desc);

create table if not exists public.game_room_members (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id text not null,
  player_name text not null check (char_length(player_name) between 1 and 24),
  member_token uuid not null default gen_random_uuid(),
  is_host boolean not null default false,
  score int not null default 0,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key(room_id,player_id), unique(room_id,member_token)
);
create index if not exists game_room_members_player_idx on public.game_room_members(player_id);

create table if not exists private.party_secrets (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id text not null,
  round_no int not null,
  role text not null,
  prompt text not null,
  primary key(room_id,player_id,round_no)
);

create table if not exists public.estimation_daily_scores (
  day date not null, player_id text not null, player_name text not null,
  guess numeric not null, answer int not null, difference numeric not null,
  accuracy numeric not null, created_at timestamptz not null default now(),
  primary key(day,player_id)
);
create index if not exists estimation_daily_rank_idx on public.estimation_daily_scores(day,difference,created_at);

alter table public.game_rooms enable row level security;
alter table public.game_room_members enable row level security;
alter table public.estimation_daily_scores enable row level security;
alter table private.party_secrets enable row level security;

drop policy if exists "game rooms read" on public.game_rooms;
create policy "game rooms read" on public.game_rooms for select to anon,authenticated using (true);
drop policy if exists "game members read" on public.game_room_members;
create policy "game members read" on public.game_room_members for select to anon,authenticated using (true);
drop policy if exists "daily scores read" on public.estimation_daily_scores;
create policy "daily scores read" on public.estimation_daily_scores for select to anon,authenticated using (true);

revoke all on public.game_rooms,public.game_room_members,public.estimation_daily_scores from anon,authenticated;
grant select(id,code,game,host_player_id,max_players,state,version,created_at,updated_at) on public.game_rooms to anon,authenticated;
grant select(room_id,player_id,player_name,is_host,score,joined_at,last_seen) on public.game_room_members to anon,authenticated;
grant select(day,player_name,difference,accuracy,created_at) on public.estimation_daily_scores to anon,authenticated;
revoke all on private.party_secrets from public,anon,authenticated;

create or replace function public.game_room_code() returns text language plpgsql volatile set search_path='' as $$
declare chars constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; out text:=''; i int;
begin for i in 1..6 loop out:=out||substr(chars,1+floor(random()*length(chars))::int,1); end loop; return out; end $$;

create or replace function public.game_room_create(p_game text,p_player_id text,p_player_name text,p_state jsonb default '{}'::jsonb,p_max_players int default 8)
returns table(room_id uuid,room_code text,member_token uuid,version int) language plpgsql security definer set search_path='' as $$
declare rid uuid; v_code text; tok uuid; tries int:=0;
begin
  if p_game not in ('connect4','estimation','party-spy','party-fake') or char_length(trim(p_player_id)) not between 1 and 80 then raise exception 'Ungültige Raumdaten'; end if;
  loop tries:=tries+1; v_code:=public.game_room_code(); begin
    insert into public.game_rooms(code,game,host_player_id,max_players,state) values(v_code,p_game,p_player_id,greatest(2,least(12,p_max_players)),coalesce(p_state,'{}')) returning id into rid; exit;
    exception when unique_violation then if tries>12 then raise; end if; end; end loop;
  insert into public.game_room_members(room_id,player_id,player_name,is_host) values(rid,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Host'),24),true) returning game_room_members.member_token into tok;
  return query select rid,v_code,tok,0;
end $$;

create or replace function public.game_room_join(p_game text,p_code text,p_player_id text,p_player_name text)
returns table(room_id uuid,room_code text,member_token uuid,version int) language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; tok uuid; n int;
begin
  -- Secret-role games use their own token-checked joins. Never return their token
  -- through the generic room endpoint.
  if p_game is null or p_game not in ('connect4','estimation','party-spy','party-fake') then raise exception 'Für dieses Spiel bitte den eigenen Raumbeitritt verwenden.'; end if;
  select * into r from public.game_rooms where code=upper(trim(p_code)) and game=p_game for update;
  if r.id is null then raise exception 'Raum nicht gefunden'; end if;
  select count(*) into n from public.game_room_members where game_room_members.room_id=r.id;
  if n>=r.max_players and not exists(select 1 from public.game_room_members where game_room_members.room_id=r.id and player_id=p_player_id) then raise exception 'Raum ist voll'; end if;
  insert into public.game_room_members(room_id,player_id,player_name) values(r.id,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24))
  on conflict on constraint game_room_members_pkey do update set player_name=excluded.player_name,last_seen=now() returning game_room_members.member_token into tok;
  return query select r.id,r.code,tok,r.version;
end $$;

create or replace function public.game_room_set_state(p_room_id uuid,p_player_id text,p_member_token uuid,p_expected_version int,p_state jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare v int;
begin
  if not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) then raise exception 'Kein Raumzugriff'; end if;
  update public.game_rooms set state=coalesce(p_state,'{}'),version=version+1,updated_at=now() where id=p_room_id and version=p_expected_version returning version into v;
  if v is null then raise exception 'STATE_CONFLICT'; end if;
  update public.game_room_members set last_seen=now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  return v;
end $$;

create or replace function public.game_room_heartbeat(p_room_id uuid,p_player_id text,p_member_token uuid) returns void language sql security definer set search_path='' as $$
update public.game_room_members set last_seen=now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token $$;
create or replace function public.game_room_leave(p_room_id uuid,p_player_id text,p_member_token uuid) returns void language sql security definer set search_path='' as $$
delete from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token $$;

create or replace function public.party_start_round(p_room_id uuid,p_player_id text,p_member_token uuid,p_primary text,p_alternate text default null)
returns int language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; special text; next_round int; m record;
begin
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.host_player_id<>p_player_id or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token and is_host) then raise exception 'Nur der Host kann starten'; end if;
  if char_length(trim(p_primary))<2 then raise exception 'Inhalt fehlt'; end if;
  select player_id into special from public.game_room_members where room_id=p_room_id order by random() limit 1;
  next_round:=coalesce((r.state->>'round')::int,0)+1;
  delete from private.party_secrets where room_id=p_room_id and round_no=next_round;
  for m in select player_id from public.game_room_members where room_id=p_room_id loop
    insert into private.party_secrets values(p_room_id,m.player_id,next_round,case when m.player_id=special then 'special' else 'normal' end,
      case when m.player_id=special then coalesce(nullif(trim(p_alternate),''),'Du bist der Spion.') else trim(p_primary) end);
  end loop;
  update public.game_rooms set state=r.state||jsonb_build_object('phase','reveal','round',next_round,'game',r.game,'answers','{}'::jsonb,'votes','{}'::jsonb),version=version+1,updated_at=now() where id=p_room_id;
  return next_round;
end $$;

create or replace function public.party_get_secret(p_room_id uuid,p_player_id text,p_member_token uuid,p_round int)
returns table(role text,prompt text) language sql security definer set search_path='' stable as $$
select s.role,s.prompt from private.party_secrets s join public.game_room_members m on m.room_id=s.room_id and m.player_id=s.player_id
where s.room_id=p_room_id and s.player_id=p_player_id and s.round_no=p_round and m.member_token=p_member_token $$;

create or replace function public.party_finish_round(p_room_id uuid,p_player_id text,p_member_token uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; special text; voter record; caught int:=0; active_count int; scores jsonb;
begin
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.host_player_id<>p_player_id or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token and is_host) then raise exception 'Nur der Host kann auswerten'; end if;
  select player_id into special from private.party_secrets where room_id=p_room_id and round_no=(r.state->>'round')::int and role='special';
  scores:=coalesce(r.state->'scores','{}'::jsonb);
  select count(*) into active_count from public.game_room_members where room_id=p_room_id;
  for voter in select key as player_id,value #>> '{}' as target from jsonb_each(coalesce(r.state->'votes','{}'::jsonb)) loop
    if voter.target=special then caught:=caught+1;scores:=jsonb_set(scores,array[voter.player_id],to_jsonb(coalesce((scores->>voter.player_id)::int,0)+1),true);end if;
  end loop;
  if caught*2<greatest(active_count-1,1) then scores:=jsonb_set(scores,array[special],to_jsonb(coalesce((scores->>special)::int,0)+2),true);end if;
  update public.game_rooms set state=r.state||jsonb_build_object('phase','results','special',special,'scores',scores),version=version+1,updated_at=now() where id=p_room_id;
  update public.game_room_members m set score=coalesce((scores->>m.player_id)::int,0) where m.room_id=p_room_id;
end $$;

create or replace function public.party_submit_answer(p_room_id uuid,p_player_id text,p_member_token uuid,p_answer text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if char_length(trim(p_answer)) not between 1 and 160 or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) then raise exception 'Antwort nicht erlaubt'; end if;
  update public.game_rooms set state=jsonb_set(state,array['answers',p_player_id],to_jsonb(trim(p_answer)),true),version=version+1,updated_at=now() where id=p_room_id and game='party-fake' and state->>'phase'='reveal';
end $$;
create or replace function public.party_submit_vote(p_room_id uuid,p_player_id text,p_member_token uuid,p_target_player_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_target_player_id=p_player_id or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_target_player_id) then raise exception 'Stimme nicht erlaubt'; end if;
  update public.game_rooms set state=jsonb_set(state,array['votes',p_player_id],to_jsonb(p_target_player_id),true),version=version+1,updated_at=now() where id=p_room_id and state->>'phase'='vote';
end $$;

create or replace function public.estimation_daily_number(p_day date default current_date) returns int language sql stable set search_path='' as $$
select mod(abs(('x'||substr(md5(p_day::text),1,8))::bit(32)::bigint),1001)::int $$;
create or replace function public.estimation_daily_submit(p_player_id text,p_player_name text,p_guess numeric,p_day date default current_date)
returns void language plpgsql security definer set search_path='' as $$
declare a int:=public.estimation_daily_number(p_day); d numeric; acc numeric;
begin d:=abs(p_guess-a);acc:=greatest(0,100-(d/greatest(abs(a),1))*100);
insert into public.estimation_daily_scores(day,player_id,player_name,guess,answer,difference,accuracy) values(p_day,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24),p_guess,a,d,acc)
on conflict(day,player_id) do update set player_name=excluded.player_name,guess=excluded.guess,answer=excluded.answer,difference=excluded.difference,accuracy=excluded.accuracy,created_at=now(); end $$;
create or replace function public.estimation_daily_leaderboard(p_day date default current_date)
returns table(player_name text,difference numeric,accuracy numeric) language sql stable security invoker set search_path='' as $$
select s.player_name,s.difference,s.accuracy from public.estimation_daily_scores s where s.day=p_day order by s.difference,s.created_at limit 50 $$;

revoke execute on function public.game_room_code(),public.game_room_create(text,text,text,jsonb,int),public.game_room_join(text,text,text,text),public.game_room_set_state(uuid,text,uuid,int,jsonb),public.game_room_heartbeat(uuid,text,uuid),public.game_room_leave(uuid,text,uuid),public.party_start_round(uuid,text,uuid,text,text),public.party_get_secret(uuid,text,uuid,int),public.party_finish_round(uuid,text,uuid),public.party_submit_answer(uuid,text,uuid,text),public.party_submit_vote(uuid,text,uuid,text),public.estimation_daily_number(date),public.estimation_daily_submit(text,text,numeric,date),public.estimation_daily_leaderboard(date) from public;
grant execute on function public.game_room_create(text,text,text,jsonb,int),public.game_room_join(text,text,text,text),public.game_room_set_state(uuid,text,uuid,int,jsonb),public.game_room_heartbeat(uuid,text,uuid),public.game_room_leave(uuid,text,uuid),public.party_start_round(uuid,text,uuid,text,text),public.party_get_secret(uuid,text,uuid,int),public.party_finish_round(uuid,text,uuid),public.party_submit_answer(uuid,text,uuid,text),public.party_submit_vote(uuid,text,uuid,text),public.estimation_daily_number(date),public.estimation_daily_submit(text,text,numeric,date),public.estimation_daily_leaderboard(date) to anon,authenticated;

do $$ begin alter publication supabase_realtime add table public.game_rooms; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.game_room_members; exception when duplicate_object then null; end $$;

-- ── Profilbilder je Mitglied (Migration 20261108210000_game_room_avatars.sql) ──
alter table public.game_room_members add column if not exists avatar text;
alter table public.game_room_members drop constraint if exists game_room_members_avatar_len;
alter table public.game_room_members add constraint game_room_members_avatar_len check (avatar is null or char_length(avatar) <= 80);
grant select(avatar) on public.game_room_members to anon, authenticated;

create or replace function public.game_room_set_avatar(p_room_id uuid, p_player_id text, p_member_token uuid, p_avatar text)
returns void language sql security definer set search_path='' as $$
  update public.game_room_members set avatar = nullif(left(trim(coalesce(p_avatar, '')), 80), '')
  where room_id = p_room_id and player_id = p_player_id and member_token = p_member_token
    and avatar is distinct from nullif(left(trim(coalesce(p_avatar, '')), 80), '') $$;
revoke execute on function public.game_room_set_avatar(uuid, text, uuid, text) from public;
grant execute on function public.game_room_set_avatar(uuid, text, uuid, text) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/56_wordle_daily.sql
-- #############################################################################

-- Wordle Daily results visible only to the player and accepted friends.
create table if not exists public.wordle_daily_results (
  user_id uuid not null references public.accounts(id) on delete cascade,
  day date not null,
  language text not null check (language in ('de','en')),
  attempts integer not null check (attempts between 1 and 7),
  solved boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,day,language)
);

create index if not exists wordle_daily_results_day_idx
  on public.wordle_daily_results(day,language,solved,attempts);

alter table public.wordle_daily_results enable row level security;
revoke all on public.wordle_daily_results from public,anon,authenticated;

create or replace function public.wordle_daily_submit(
  p_username text,
  p_code text,
  p_day date,
  p_language text,
  p_attempts integer,
  p_solved boolean
) returns void
language plpgsql
security definer
set search_path=public,extensions
as $$
declare
  v_me public.accounts%rowtype;
  v_attempts integer;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language not in ('de','en') then raise exception 'invalid language'; end if;
  if p_day <> current_date then raise exception 'daily result must be for today'; end if;
  v_attempts := case when p_solved then greatest(1,least(coalesce(p_attempts,7),6)) else 7 end;

  insert into public.wordle_daily_results(user_id,day,language,attempts,solved)
  values(v_me.id,p_day,p_language,v_attempts,p_solved)
  on conflict(user_id,day,language) do nothing;
end
$$;

drop function if exists public.wordle_daily_friends(text,text,date,text);
create or replace function public.wordle_daily_friends(
  p_username text,
  p_code text,
  p_day date,
  p_language text
) returns table(display_name text,attempts integer,solved boolean,is_me boolean,user_id uuid,username text,avatar text)
language plpgsql
security definer
set search_path=public,extensions
as $$
declare
  v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language not in ('de','en') then raise exception 'invalid language'; end if;
  return query
  select a.display_name,r.attempts,r.solved,(r.user_id=v_me.id),a.id,a.username,coalesce(av.value,nullif(a.avatar,''))
  from public.wordle_daily_results r
  join public.accounts a on a.id=r.user_id
  left join public.avatars av on av.id=a.avatar_id
  where r.day=p_day
    and r.language=p_language
    and (
      r.user_id=v_me.id
      or exists(
        select 1 from public.friendships f
        where f.status='accepted'
          and ((f.requester_id=v_me.id and f.addressee_id=r.user_id)
            or (f.addressee_id=v_me.id and f.requester_id=r.user_id))
      )
    )
    and not public._social_is_blocked(v_me.id,r.user_id)
    and (a.id=v_me.id or not coalesce(a.ban_leaderboard,false))
  order by (r.user_id=v_me.id) desc,r.solved desc,r.attempts,a.display_name;
end
$$;

revoke execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) from public;
revoke execute on function public.wordle_daily_friends(text,text,date,text) from public;
grant execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) to anon,authenticated;
grant execute on function public.wordle_daily_friends(text,text,date,text) to anon,authenticated;

create or replace function public.estimation_daily_submit_v2(
  p_player_id text,
  p_player_name text,
  p_guess numeric,
  p_answer numeric,
  p_source_id text,
  p_day date default current_date
) returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  v_difference numeric;
  v_accuracy numeric;
begin
  if p_guess is null or p_answer is null then raise exception 'guess and answer required'; end if;
  if p_source_id is null or p_source_id not like 'wiki:%' then raise exception 'invalid source'; end if;
  v_difference:=abs(p_guess-p_answer);
  v_accuracy:=greatest(0,100-(v_difference/greatest(abs(p_answer),1)*100));
  insert into public.estimation_daily_scores(day,player_id,player_name,guess,answer,difference,accuracy)
  values(p_day,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24),p_guess,p_answer,v_difference,v_accuracy)
  on conflict(day,player_id) do update set
    player_name=excluded.player_name,
    guess=excluded.guess,
    answer=excluded.answer,
    difference=excluded.difference,
    accuracy=excluded.accuracy,
    created_at=now();
end
$$;

revoke execute on function public.estimation_daily_submit_v2(text,text,numeric,numeric,text,date) from public;
grant execute on function public.estimation_daily_submit_v2(text,text,numeric,numeric,text,date) to anon,authenticated;


-- #############################################################################
-- ## QUELLE: schema/57_estimation_factor_results.sql
-- #############################################################################

-- See migration 20260926214707_estimation_factor_results.sql.
create or replace function public.estimation_daily_submit_v2(
  p_player_id text, p_player_name text, p_guess numeric, p_answer numeric,
  p_source_id text, p_day date default current_date
) returns void language plpgsql security definer set search_path='' as $$
declare v_difference numeric; v_accuracy numeric;
begin
  if p_guess is null or p_guess<0 or p_answer is null or p_answer<=0 then raise exception 'guess and answer must be positive'; end if;
  if p_source_id is null or p_source_id not like 'wiki:%' then raise exception 'invalid source'; end if;
  v_difference:=abs(p_guess-p_answer);
  v_accuracy:=greatest(0,100-(v_difference/p_answer*100));
  insert into public.estimation_daily_scores(day,player_id,player_name,guess,answer,difference,accuracy)
  values(p_day,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24),p_guess,p_answer,v_difference,v_accuracy)
  on conflict(day,player_id) do nothing;
end $$;

create or replace function public.estimation_daily_leaderboard_v2(
  p_day date default current_date, p_player_id text default ''
) returns table(player_name text, guess numeric, answer numeric, factor numeric, distance numeric, is_me boolean)
language sql stable security definer set search_path='' as $$
  select s.player_name,s.guess,s.answer::numeric,
    s.guess/nullif(s.answer,0),
    case when s.guess>0 and s.answer>0 then abs(ln(s.guess/s.answer)) else null end,
    s.player_id=p_player_id
  from public.estimation_daily_scores s
  where s.day=p_day
    and p_player_id<>''
    and exists(select 1 from public.estimation_daily_scores mine where mine.day=p_day and mine.player_id=p_player_id)
  order by case when s.guess>0 and s.answer>0 then abs(ln(s.guess/s.answer)) else null end nulls last,s.created_at
  limit 500
$$;

revoke execute on function public.estimation_daily_leaderboard_v2(date,text) from public;
grant execute on function public.estimation_daily_leaderboard_v2(date,text) to anon,authenticated;


-- #############################################################################
-- ## QUELLE: schema/58_custom_avatars.sql
-- #############################################################################

-- =============================================================================
-- EIGENE PROFILBILDER (selbst gemalt, nur mit Account)
-- =============================================================================
-- Speicherung als kleines Bild (WebP/PNG, max. 64 KB, 256×256 im Client) direkt
-- in der Datenbank. Die Auth ist Eigenbau (Benutzername + Code), deshalb
-- schreibt ausschließlich ein credential-geprüfter SECURITY-DEFINER-RPC.
--
-- accounts.avatar erhält einen kurzen Verweis  custom:<account_id>:<version>
-- (avatar_id = NULL). So bleiben Freundeslisten, Lobbys und Realtime-Payloads
-- klein; die Bilddaten lädt der Client einmalig per custom_avatars_get() und
-- cacht sie anhand der Version.
-- =============================================================================

create table if not exists public.account_custom_avatars (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  image bytea not null check (pg_catalog.octet_length(image) between 64 and 65536),
  mime text not null check (mime in ('image/webp', 'image/png')),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default pg_catalog.now()
);
create index if not exists account_custom_avatars_updated_idx
  on public.account_custom_avatars (updated_at desc);

alter table public.account_custom_avatars enable row level security;
revoke all on table public.account_custom_avatars from public, anon, authenticated;
grant select, insert, update, delete on table public.account_custom_avatars to service_role;

-- Prüft Format anhand der Magic Bytes (nicht nur des angegebenen MIME-Typs).
create or replace function private.custom_avatar_mime(p_image bytea)
returns text
language sql immutable
set search_path = ''
as $$
  select case
    when pg_catalog.substr(p_image, 1, 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
    when pg_catalog.substr(p_image, 1, 4) = '\x52494646'::bytea
     and pg_catalog.substr(p_image, 9, 4) = '\x57454250'::bytea then 'image/webp'
    else null
  end;
$$;
revoke execute on function private.custom_avatar_mime(bytea) from public, anon, authenticated;

-- Eigenes Profilbild speichern (ersetzt ein vorhandenes).
create or replace function public.social_custom_avatar_set(
  p_username text, p_code text, p_image_base64 text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.accounts%rowtype;
  v_b64 text := pg_catalog.btrim(coalesce(p_image_base64, ''));
  v_image bytea;
  v_mime text;
  v_version integer;
  v_avatar text;
begin
  v_me := public._social_require_account(p_username, p_code);
  if coalesce(v_me.role,'') not in ('verified','support','dev') then
    raise exception 'Eigene Profilbilder benötigen mindestens die Rolle Verifiziert';
  end if;
  -- Data-URL-Präfix tolerieren (data:image/webp;base64,…)
  if v_b64 like 'data:%' then v_b64 := pg_catalog.split_part(v_b64, ',', 2); end if;
  if pg_catalog.length(v_b64) = 0 then raise exception 'Profilbild fehlt'; end if;
  if pg_catalog.length(v_b64) > 90000 then raise exception 'Profilbild ist zu groß (max. 64 KB)'; end if;
  begin
    v_image := pg_catalog.decode(v_b64, 'base64');
  exception when others then
    raise exception 'Profilbild ist ungültig';
  end;
  if pg_catalog.octet_length(v_image) > 65536 then raise exception 'Profilbild ist zu groß (max. 64 KB)'; end if;
  if pg_catalog.octet_length(v_image) < 64 then raise exception 'Profilbild ist ungültig'; end if;
  v_mime := private.custom_avatar_mime(v_image);
  if v_mime is null then raise exception 'Nur WebP- oder PNG-Bilder sind erlaubt'; end if;

  perform public._social_rate_limit_check(v_me.id, 'custom_avatar_set', 20, interval '1 hour');

  insert into public.account_custom_avatars(account_id, image, mime, version, updated_at)
  values (v_me.id, v_image, v_mime, 1, pg_catalog.now())
  on conflict (account_id) do update
    set image = excluded.image,
        mime = excluded.mime,
        version = public.account_custom_avatars.version + 1,
        updated_at = pg_catalog.now()
  returning version into v_version;

  v_avatar := 'custom:' || v_me.id::text || ':' || v_version::text;
  update public.accounts
     set avatar_id = null, avatar = v_avatar, updated_at = pg_catalog.now()
   where id = v_me.id;

  return pg_catalog.jsonb_build_object('avatar', v_avatar, 'version', v_version, 'mime', v_mime);
end;
$$;
revoke execute on function public.social_custom_avatar_set(text,text,text) from public;
grant execute on function public.social_custom_avatar_set(text,text,text) to anon, authenticated;

-- Eigenes Profilbild entfernen → zurück zu einem Standard-Avatar.
create or replace function public.social_custom_avatar_delete(p_username text, p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype; v_avatar text;
begin
  v_me := public._social_require_account(p_username, p_code);
  delete from public.account_custom_avatars where account_id = v_me.id;
  -- Leerer Avatar → Trigger _social_assign_default_avatar setzt einen Standard-Avatar.
  update public.accounts
     set avatar_id = null, avatar = '', updated_at = pg_catalog.now()
   where id = v_me.id and avatar like 'custom:%'
  returning avatar into v_avatar;
  return pg_catalog.jsonb_build_object('avatar', coalesce(v_avatar, v_me.avatar));
end;
$$;
revoke execute on function public.social_custom_avatar_delete(text,text) from public;
grant execute on function public.social_custom_avatar_delete(text,text) to anon, authenticated;

-- Bilder abrufen (öffentlich lesbar wie jeder Avatar; max. 50 IDs pro Aufruf).
create or replace function public.custom_avatars_get(p_ids uuid[])
returns table(account_id uuid, version integer, mime text, data text)
language sql stable security definer set search_path = '' as $$
  select c.account_id, c.version, c.mime, pg_catalog.encode(c.image, 'base64')
  from public.account_custom_avatars c
  join public.accounts a on a.id = c.account_id
  where c.account_id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
    -- nur das aktuell aktive Bild (Nutzer kann zurück zu einem Standard-Avatar wechseln)
    and a.avatar = 'custom:' || c.account_id::text || ':' || c.version::text
    and not coalesce(a.locked, false);
$$;
revoke execute on function public.custom_avatars_get(uuid[]) from public;
grant execute on function public.custom_avatars_get(uuid[]) to anon, authenticated;

-- Admin-Konsole: Liste der eigenen Profilbilder (neueste zuerst, mit Vorschau).
create or replace function public.admin_console_custom_avatars(p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_rows jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'username', a.username,
           'display_name', a.display_name,
           'version', c.version,
           'bytes', pg_catalog.octet_length(c.image),
           'updated_at', c.updated_at,
           'active', a.avatar like 'custom:%',
           'data_url', 'data:' || c.mime || ';base64,' || pg_catalog.encode(c.image, 'base64')
         ) order by c.updated_at desc), '[]'::jsonb)
    into v_rows
  from (select * from public.account_custom_avatars order by updated_at desc limit 200) c
  join public.accounts a on a.id = c.account_id;
  return v_rows;
end;
$$;
revoke execute on function public.admin_console_custom_avatars(text) from public;
grant execute on function public.admin_console_custom_avatars(text) to anon, authenticated;

-- Admin-Konsole: Profilbild eines Accounts löschen (Moderation).
create or replace function public.admin_console_delete_custom_avatar(p_token text, p_target_username text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_target text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_target_username, ''))); v_id uuid;
begin
  v_actor := private.admin_console_actor(p_token);
  select id into v_id from public.accounts where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  delete from public.account_custom_avatars where account_id = v_id;
  update public.accounts set avatar_id = null, avatar = '', updated_at = pg_catalog.now()
   where id = v_id and avatar like 'custom:%';
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_target, 'console:delete_custom_avatar');
end;
$$;
revoke execute on function public.admin_console_delete_custom_avatar(text,text) from public;
grant execute on function public.admin_console_delete_custom_avatar(text,text) to anon, authenticated;

-- account_save darf keinen fremden custom:-Verweis setzen (nur social_custom_avatar_set).
create or replace function private.reject_foreign_custom_avatar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.avatar like 'custom:%'
     and new.avatar is distinct from old.avatar
     and pg_catalog.split_part(new.avatar, ':', 2) <> new.id::text then
    new.avatar := old.avatar;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_accounts_reject_foreign_custom_avatar on public.accounts;
create trigger trg_accounts_reject_foreign_custom_avatar
  before update of avatar on public.accounts
  for each row execute procedure private.reject_foreign_custom_avatar();

notify pgrst, 'reload schema';


-- #############################################################################
-- ## QUELLE: schema/59_spioniro_online_rooms.sql
-- #############################################################################

-- Spion-Online auf game_rooms (ersetzt die alten lobbies/lobby_members-Zugriffe,
-- die anonyme Supabase-Anmeldung und nicht mehr vorhandene RPCs brauchten).
--
-- Vertraulichkeit: Wort und Spione zieht der SERVER zufällig. Sie liegen nur in
-- private.spy_rounds; jeder Spieler bekommt über spy_get_role ausschließlich
-- seine eigene Rolle (Prüfung über sein geheimes Mitglieds-Token). Erst nach
-- Rundenende landet die Auflösung im öffentlichen Raum-State.
--
-- Token: Der Client erzeugt sein Mitglieds-Token selbst und behält es lokal.
-- Ein erneuter Beitritt mit gleicher Spieler-ID klappt nur mit demselben Token
-- (anders als game_room_join, das bestehende Tokens herausgibt).
--
-- Idempotent: mehrfach ausführbar.

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw'));   -- 'draw': 62_draw_guess.sql

create table if not exists private.spy_rounds(
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  round_no int not null,
  category text not null,
  word text not null,
  hint text,
  spies text[] not null,
  created_at timestamptz not null default now(),
  primary key(room_id, round_no)
);
alter table private.spy_rounds enable row level security;
revoke all on private.spy_rounds from public, anon, authenticated;

create table if not exists private.spy_join_requests(
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id text not null,
  player_name text not null,
  emoji text,
  member_token uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  primary key(room_id, player_id)
);
alter table private.spy_join_requests enable row level security;
revoke all on private.spy_join_requests from public, anon, authenticated;

-- ── Hilfsfunktionen (nicht öffentlich aufrufbar) ─────────────────────────────
create or replace function private.spy_now_ms() returns bigint language sql stable set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint $$;

create or replace function private.spy_is_member(p_room uuid, p_player text, p_token uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.game_room_members m
    where m.room_id=p_room and m.player_id=p_player and m.member_token=p_token) $$;

create or replace function private.spy_is_host(p_room uuid, p_player text, p_token uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.game_rooms r join public.game_room_members m on m.room_id=r.id
    where r.id=p_room and r.game='spioniro' and r.host_player_id=p_player and m.player_id=p_player and m.member_token=p_token) $$;

-- aktive Mitglieder (Heartbeat in den letzten 45 s)
create or replace function private.spy_active(p_room uuid) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at), '{}') from public.game_room_members m
  where m.room_id=p_room and m.last_seen > pg_catalog.now() - interval '45 seconds' $$;

create or replace function private.spy_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare cats jsonb; mins text;
begin
  p_in := coalesce(p_in,'{}'::jsonb); p_old := coalesce(p_old,'{}'::jsonb);
  cats := case when jsonb_typeof(p_in->'cats')='array' then p_in->'cats' else coalesce(p_old->'cats','[]'::jsonb) end;
  if jsonb_array_length(cats) > 60 then raise exception 'Zu viele Kategorien'; end if;
  mins := coalesce(p_in->>'minutes', p_old->>'minutes', '4');
  if mins !~ '^([0-9]{1,2}(\.[0-9])?|∞)$' then mins := '4'; end if;
  return jsonb_build_object(
    'cats', cats,
    'spyCount', greatest(1, least(5, coalesce((p_in->>'spyCount')::int, (p_old->>'spyCount')::int, 1))),
    'minutes', mins,
    'hint', coalesce((p_in->>'hint')::boolean, (p_old->>'hint')::boolean, true),
    'voting', coalesce((p_in->>'voting')::boolean, (p_old->>'voting')::boolean, true),
    'joinLocked', coalesce((p_in->>'joinLocked')::boolean, (p_old->>'joinLocked')::boolean, true));
end $$;

-- Runde auflösen: Lösung wird öffentlich
create or replace function private.spy_reveal(p_room uuid, p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s private.spy_rounds;
begin
  select * into r from public.game_rooms where id=p_room for update;
  select * into s from private.spy_rounds where room_id=p_room and round_no=coalesce((r.state->>'round')::int,0);
  update public.game_rooms set state = r.state || jsonb_build_object(
      'phase','reveal','outcome',p_outcome,
      'reveal', case when s.room_id is null then null else jsonb_build_object('category',s.category,'word',s.word,'spies',to_jsonb(s.spies)) end),
    version=version+1, updated_at=pg_catalog.now() where id=p_room;
end $$;

-- Laufende Runde → Abstimmung bzw. direkt Auflösung
create or replace function private.spy_advance(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id=p_room for update;
  if r.state->>'phase' <> 'running' then return; end if;
  if coalesce((r.state#>>'{settings,voting}')::boolean,true) then
    update public.game_rooms set state = r.state || jsonb_build_object('phase','voting','votes','{}'::jsonb),
      version=version+1, updated_at=pg_catalog.now() where id=p_room;
  else
    perform private.spy_reveal(p_room, null);
  end if;
end $$;

-- Abstimmung auswerten (Gleichstand/keine Stimmen → kein Konsens = Spieler-Sieg, wie offline)
create or replace function private.spy_close_vote(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s private.spy_rounds; leader text; top int; ties int;
begin
  select * into r from public.game_rooms where id=p_room for update;
  if r.state->>'phase' <> 'voting' then return; end if;
  select * into s from private.spy_rounds where room_id=p_room and round_no=coalesce((r.state->>'round')::int,0);
  select t.target, t.n into leader, top from (
    select v.value #>> '{}' as target, count(*)::int as n from jsonb_each(coalesce(r.state->'votes','{}'::jsonb)) v group by 1) t
    order by t.n desc limit 1;
  if leader is not null then
    select count(*) into ties from (
      select v.value #>> '{}' as target, count(*)::int as n from jsonb_each(coalesce(r.state->'votes','{}'::jsonb)) v group by 1) t where t.n=top;
    if ties > 1 then leader := null; end if;
  end if;
  if leader is null then perform private.spy_reveal(p_room, 'players-win'); return; end if;
  if s.room_id is null or not (leader = any(s.spies)) then perform private.spy_reveal(p_room, 'spy-wins-wrong'); return; end if;
  update public.game_rooms set state = r.state || jsonb_build_object('phase','guess','accused',leader),
    version=version+1, updated_at=pg_catalog.now() where id=p_room;
end $$;

-- Host neu bestimmen (frühestes aktives Mitglied), leeren Raum löschen
create or replace function private.spy_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id=p_room for update;
  if r.id is null then return; end if;
  if not exists(select 1 from public.game_room_members where room_id=p_room) then
    delete from public.game_rooms where id=p_room; return;
  end if;
  if exists(select 1 from public.game_room_members where room_id=p_room and player_id=r.host_player_id
            and last_seen > pg_catalog.now() - interval '45 seconds') then return; end if;
  select player_id into next_host from public.game_room_members where room_id=p_room
    order by (last_seen > pg_catalog.now() - interval '45 seconds') desc, joined_at limit 1;
  update public.game_room_members set is_host=(player_id=next_host) where room_id=p_room;
  update public.game_rooms set host_player_id=next_host, version=version+1, updated_at=pg_catalog.now() where id=p_room;
end $$;

-- ── Öffentliche RPCs ─────────────────────────────────────────────────────────
create or replace function public.spy_create(p_player_id text, p_player_name text, p_emoji text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text, version int)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id,''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  loop tries := tries+1; v_code := public.game_room_code(); begin
    insert into public.game_rooms(code,game,host_player_id,max_players,state)
    values(v_code,'spioniro',p_player_id,12,jsonb_build_object('v',1,'phase','lobby','round',0,
      'settings',private.spy_settings(p_settings),'profiles',jsonb_build_object(p_player_id,left(coalesce(p_emoji,''),64)),'requests','{}'::jsonb))
    returning id into rid; exit;
    exception when unique_violation then if tries > 12 then raise; end if; end; end loop;
  insert into public.game_room_members(room_id,player_id,player_name,is_host,member_token)
  values(rid,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Host'),24),true,p_member_token);
  return query select rid, v_code, 0;
end $$;

-- status: 'joined' | 'pending' (Host muss bestätigen). Fehler mit verständlicher Meldung.
create or replace function public.spy_join(p_code text, p_player_id text, p_player_name text, p_emoji text, p_member_token uuid)
returns table(room_id uuid, room_code text, version int, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; q private.spy_join_requests; n int; v_name text;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id,''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name),''),'Gast'),24);
  select * into r from public.game_rooms where code=upper(trim(p_code)) and game='spioniro' for update;
  if r.id is null then raise exception 'Keine Lobby mit diesem Code gefunden.'; end if;
  select * into m from public.game_room_members gm where gm.room_id=r.id and gm.player_id=p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then raise exception 'Du bist mit diesem Konto schon in der Lobby (anderes Gerät oder Tab).'; end if;
    update public.game_room_members gm set player_name=v_name, last_seen=pg_catalog.now() where gm.room_id=r.id and gm.player_id=p_player_id;
    update public.game_rooms set state=jsonb_set(state,array['profiles',p_player_id],to_jsonb(left(coalesce(p_emoji,''),64)),true) where id=r.id;
    return query select r.id, r.code, r.version, 'joined'::text; return;
  end if;
  select * into q from private.spy_join_requests jr where jr.room_id=r.id and jr.player_id=p_player_id;
  if q.room_id is not null and q.member_token <> p_member_token then raise exception 'Für dieses Konto läuft bereits eine Beitrittsanfrage.'; end if;
  if q.status = 'rejected' then
    delete from private.spy_join_requests jr where jr.room_id=r.id and jr.player_id=p_player_id;
    update public.game_rooms set state=state #- array['requests',p_player_id], version=version+1, updated_at=pg_catalog.now() where id=r.id;
    raise exception 'Der Host hat deine Anfrage abgelehnt.';
  end if;
  if r.state->>'phase' <> 'lobby' and coalesce(q.status,'') <> 'accepted' then raise exception 'Die Runde läuft gerade. Versuche es gleich nach der Runde noch einmal.'; end if;
  select count(*) into n from public.game_room_members gm where gm.room_id=r.id;
  if n >= r.max_players then raise exception 'Die Lobby ist voll (max. 12 Spieler).'; end if;
  if coalesce((r.state#>>'{settings,joinLocked}')::boolean,true) and coalesce(q.status,'') <> 'accepted' then
    insert into private.spy_join_requests(room_id,player_id,player_name,emoji,member_token)
    values(r.id,p_player_id,v_name,left(coalesce(p_emoji,''),64),p_member_token)
    on conflict on constraint spy_join_requests_pkey do update set player_name=excluded.player_name, emoji=excluded.emoji;
    if not (coalesce(r.state->'requests','{}'::jsonb) ? p_player_id) then
      update public.game_rooms set state=jsonb_set(coalesce(state,'{}'::jsonb) || jsonb_build_object('requests',coalesce(state->'requests','{}'::jsonb)),
        array['requests',p_player_id], jsonb_build_object('name',v_name,'emoji',left(coalesce(p_emoji,''),64),'at',private.spy_now_ms()), true),
        version=version+1, updated_at=pg_catalog.now() where id=r.id;
    end if;
    return query select r.id, r.code, r.version, 'pending'::text; return;
  end if;
  insert into public.game_room_members(room_id,player_id,player_name,member_token) values(r.id,p_player_id,v_name,p_member_token);
  delete from private.spy_join_requests jr where jr.room_id=r.id and jr.player_id=p_player_id;
  update public.game_rooms set state=jsonb_set(state #- array['requests',p_player_id],array['profiles',p_player_id],to_jsonb(left(coalesce(p_emoji,''),64)),true),
    version=version+1, updated_at=pg_catalog.now() where id=r.id returning game_rooms.version into r.version;
  return query select r.id, r.code, r.version, 'joined'::text;
end $$;

-- Beitrittsanfrage abbrechen (Spieler) – ohne Token-Mitgliedschaft möglich
create or replace function public.spy_cancel_request(p_code text, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  select id into rid from public.game_rooms where code=upper(trim(p_code)) and game='spioniro';
  if rid is null then return; end if;
  delete from private.spy_join_requests where room_id=rid and player_id=p_player_id and member_token=p_member_token;
  if found then update public.game_rooms set state=state #- array['requests',p_player_id], version=version+1, updated_at=pg_catalog.now() where id=rid; end if;
end $$;

create or replace function public.spy_answer_request(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text, p_accept boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann Anfragen beantworten.'; end if;
  update private.spy_join_requests set status=case when p_accept then 'accepted' else 'rejected' end
    where room_id=p_room_id and player_id=p_target and status='pending';
  update public.game_rooms set state=state #- array['requests',p_target], version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
end $$;

create or replace function public.spy_heartbeat(p_room_id uuid, p_player_id text, p_member_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  if not found then return false; end if;
  -- lange Verschwundene entfernen, Host ggf. neu bestimmen
  delete from public.game_room_members where room_id=p_room_id and last_seen < pg_catalog.now() - interval '10 minutes';
  perform private.spy_fix_host(p_room_id);
  return true;
end $$;

create or replace function public.spy_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  delete from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  if not found then return; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.host_player_id = p_player_id then
    update public.game_rooms set host_player_id='' where id=p_room_id;
  end if;
  update public.game_rooms set state=(state #- array['ready',p_player_id]) #- array['votes',p_player_id], version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
  perform private.spy_fix_host(p_room_id);
end $$;

create or replace function public.spy_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann Spieler entfernen.'; end if;
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id=p_room_id and player_id=p_target;
  delete from private.spy_join_requests where room_id=p_room_id and player_id=p_target;
  update public.game_rooms set state=(state #- array['ready',p_target]) #- array['votes',p_target], version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
end $$;

create or replace function public.spy_update_settings(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare v int;
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann Einstellungen ändern.'; end if;
  update public.game_rooms set state=state || jsonb_build_object('settings',private.spy_settings(p_settings,state->'settings')),
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id returning game_rooms.version into v;
  return v;
end $$;

-- p_candidates: [{"c":Kategorie,"w":Wort,"h":Hinweis}] aus den gewählten Kategorien
create or replace function public.spy_start_round(p_room_id uuid, p_player_id text, p_member_token uuid, p_candidates jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; pick jsonb; active text[]; n int; k int; spies text[]; next_round int; roster jsonb;
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann die Runde starten.'; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.state->>'phase' not in ('lobby','reveal') then raise exception 'Die Runde läuft bereits.'; end if;
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id;
  active := private.spy_active(p_room_id); n := coalesce(array_length(active,1),0);
  if n < 2 then raise exception 'Mindestens 2 verbundene Spieler nötig.'; end if;
  if jsonb_typeof(p_candidates) <> 'array' or jsonb_array_length(p_candidates) = 0 then raise exception 'Mindestens eine Kategorie mit Wörtern wählen.'; end if;
  if jsonb_array_length(p_candidates) > 6000 then raise exception 'Zu viele Wörter.'; end if;
  pick := p_candidates -> floor(random()*jsonb_array_length(p_candidates))::int;
  if char_length(trim(coalesce(pick->>'w',''))) not between 1 and 80 then raise exception 'Ungültiges Wort in der Liste.'; end if;
  k := greatest(1, least(coalesce((r.state#>>'{settings,spyCount}')::int,1), n-1));
  select array_agg(x) into spies from (select x from unnest(active) x order by random() limit k) t;
  next_round := coalesce((r.state->>'round')::int,0)+1;
  insert into private.spy_rounds(room_id,round_no,category,word,hint,spies)
  values(p_room_id,next_round,left(coalesce(pick->>'c','?'),60),left(pick->>'w',80),left(coalesce(nullif(pick->>'h',''),pick->>'c'),60),spies)
  on conflict on constraint spy_rounds_pkey do update set category=excluded.category, word=excluded.word, hint=excluded.hint, spies=excluded.spies;
  delete from private.spy_rounds where room_id=p_room_id and round_no < next_round-1;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.player_id,'name',m.player_name) order by m.joined_at),'[]'::jsonb) into roster
    from public.game_room_members m where m.room_id=p_room_id and m.player_id = any(active);
  update public.game_rooms set state = r.state || jsonb_build_object(
      'phase','running','round',next_round,'startedAt',private.spy_now_ms(),'roster',roster,
      'ready','{}'::jsonb,'votes','{}'::jsonb,'accused',null,'outcome',null,'reveal',null),
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
  return next_round;
end $$;

-- Eigene Rolle: Spion sieht nur (optional) den Hinweis, alle anderen das Wort
create or replace function public.spy_get_role(p_room_id uuid, p_player_id text, p_member_token uuid)
returns table(round_no int, role text, word text, hint text, category text)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; s private.spy_rounds;
begin
  if not private.spy_is_member(p_room_id,p_player_id,p_member_token) then raise exception 'Kein Zugriff auf diese Lobby.'; end if;
  select * into r from public.game_rooms where id=p_room_id;
  select * into s from private.spy_rounds sr where sr.room_id=p_room_id and sr.round_no=coalesce((r.state->>'round')::int,0);
  if s.room_id is null then return; end if;
  if not exists(select 1 from jsonb_array_elements(coalesce(r.state->'roster','[]'::jsonb)) e where e->>'id'=p_player_id) then return; end if;
  if p_player_id = any(s.spies) then
    return query select s.round_no, 'spy'::text, null::text,
      case when coalesce((r.state#>>'{settings,hint}')::boolean,true) then s.hint else null end, null::text;
  else
    return query select s.round_no, 'player'::text, s.word, null::text, s.category;
  end if;
end $$;

create or replace function public.spy_set_ready(p_room_id uuid, p_player_id text, p_member_token uuid, p_ready boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; active text[]; missing int;
begin
  if not private.spy_is_member(p_room_id,p_player_id,p_member_token) then raise exception 'Kein Zugriff auf diese Lobby.'; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.state->>'phase' <> 'running' then return; end if;
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id;
  update public.game_rooms set state = case when p_ready then jsonb_set(state,array['ready',p_player_id],'true'::jsonb,true) else state #- array['ready',p_player_id] end,
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id returning * into r;
  active := private.spy_active(p_room_id);
  select count(*) into missing from jsonb_array_elements(coalesce(r.state->'roster','[]'::jsonb)) e
    where (e->>'id') = any(active) and not coalesce((r.state->'ready'->>(e->>'id'))::boolean,false);
  if missing = 0 then perform private.spy_advance(p_room_id); end if;
end $$;

-- Host: laufende Runde beenden bzw. Abstimmung schließen
create or replace function public.spy_skip(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare ph text;
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann das.'; end if;
  select state->>'phase' into ph from public.game_rooms where id=p_room_id;
  if ph = 'running' then perform private.spy_advance(p_room_id);
  elsif ph = 'voting' then perform private.spy_close_vote(p_room_id); end if;
end $$;

create or replace function public.spy_vote(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; active text[]; missing int;
begin
  if not private.spy_is_member(p_room_id,p_player_id,p_member_token) then raise exception 'Kein Zugriff auf diese Lobby.'; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.state->>'phase' <> 'voting' then raise exception 'Die Abstimmung ist schon vorbei.'; end if;
  if p_target = p_player_id then raise exception 'Du kannst nicht für dich selbst stimmen.'; end if;
  if not exists(select 1 from jsonb_array_elements(r.state->'roster') e where e->>'id'=p_player_id)
     or not exists(select 1 from jsonb_array_elements(r.state->'roster') e where e->>'id'=p_target) then
    raise exception 'Ungültige Stimme.'; end if;
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id;
  update public.game_rooms set state=jsonb_set(state,array['votes',p_player_id],to_jsonb(p_target),true),
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id returning * into r;
  active := private.spy_active(p_room_id);
  select count(*) into missing from jsonb_array_elements(r.state->'roster') e
    where (e->>'id') = any(active) and not (coalesce(r.state->'votes','{}'::jsonb) ? (e->>'id'));
  if missing = 0 then perform private.spy_close_vote(p_room_id); end if;
end $$;

-- Host: hat der enttarnte Spion das Wort erraten?
create or replace function public.spy_set_outcome(p_room_id uuid, p_player_id text, p_member_token uuid, p_spy_guessed boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host entscheidet das.'; end if;
  if (select state->>'phase' from public.game_rooms where id=p_room_id) <> 'guess' then return; end if;
  perform private.spy_reveal(p_room_id, case when p_spy_guessed then 'spy-wins-guess' else 'players-win' end);
end $$;

revoke all on function private.spy_now_ms(), private.spy_is_member(uuid,text,uuid), private.spy_is_host(uuid,text,uuid),
  private.spy_active(uuid), private.spy_settings(jsonb,jsonb), private.spy_reveal(uuid,text), private.spy_advance(uuid),
  private.spy_close_vote(uuid), private.spy_fix_host(uuid) from public, anon, authenticated;

revoke all on function public.spy_create(text,text,text,uuid,jsonb), public.spy_join(text,text,text,text,uuid),
  public.spy_cancel_request(text,text,uuid), public.spy_answer_request(uuid,text,uuid,text,boolean),
  public.spy_heartbeat(uuid,text,uuid), public.spy_leave(uuid,text,uuid), public.spy_kick(uuid,text,uuid,text),
  public.spy_update_settings(uuid,text,uuid,jsonb), public.spy_start_round(uuid,text,uuid,jsonb),
  public.spy_get_role(uuid,text,uuid), public.spy_set_ready(uuid,text,uuid,boolean), public.spy_skip(uuid,text,uuid),
  public.spy_vote(uuid,text,uuid,text), public.spy_set_outcome(uuid,text,uuid,boolean) from public;
grant execute on function public.spy_create(text,text,text,uuid,jsonb), public.spy_join(text,text,text,text,uuid),
  public.spy_cancel_request(text,text,uuid), public.spy_answer_request(uuid,text,uuid,text,boolean),
  public.spy_heartbeat(uuid,text,uuid), public.spy_leave(uuid,text,uuid), public.spy_kick(uuid,text,uuid,text),
  public.spy_update_settings(uuid,text,uuid,jsonb), public.spy_start_round(uuid,text,uuid,jsonb),
  public.spy_get_role(uuid,text,uuid), public.spy_set_ready(uuid,text,uuid,boolean), public.spy_skip(uuid,text,uuid),
  public.spy_vote(uuid,text,uuid,text), public.spy_set_outcome(uuid,text,uuid,boolean) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/60_estimation_questions.sql
-- #############################################################################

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


-- #############################################################################
-- ## QUELLE: schema/61_sudoku_daily.sql
-- #############################################################################

-- Sudoku Daily: gleiche Karte für alle (Seed aus dem Tag, Europe/Berlin); die Lösungszeit sehen nur
-- der Spieler selbst und seine bestätigten Freunde (wie wordle_daily_*). Nur mit Account.
--
--   • public.sudoku_daily_results   Zeit je Tag und Account (erstes Ergebnis zählt)
--   • sudoku_daily_submit           Zeit melden (heute oder gestern – wer kurz vor Mitternacht startet)
--   • sudoku_daily_friends          Zeiten der Freunde + eigene Zeit für einen Tag
--
-- Idempotent: mehrfach ausführbar.

create table if not exists public.sudoku_daily_results (
  day        date not null,
  user_id    uuid not null references public.accounts(id) on delete cascade,
  seconds    integer not null check (seconds between 20 and 86400),
  created_at timestamptz not null default now(),
  primary key (day, user_id)
);
create index if not exists sudoku_daily_results_day_idx on public.sudoku_daily_results(day, seconds);

alter table public.sudoku_daily_results enable row level security;
revoke all on public.sudoku_daily_results from public, anon, authenticated;

create or replace function public.sudoku_daily_submit(p_username text, p_code text, p_day date, p_seconds integer)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_day is null or p_day not in (v_today, v_today - 1) then raise exception 'Daily-Ergebnis nur für heute'; end if;
  if p_seconds is null or p_seconds < 20 then raise exception 'Ungültige Zeit'; end if;
  insert into public.sudoku_daily_results(day, user_id, seconds)
    values (p_day, v_me.id, least(p_seconds, 86400))
    on conflict (day, user_id) do nothing;      -- erste Zeit des Tages bleibt
end $$;

drop function if exists public.sudoku_daily_friends(text,text,date);
create or replace function public.sudoku_daily_friends(p_username text, p_code text, p_day date)
returns table(display_name text, seconds integer, is_me boolean,user_id uuid)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return query
  select a.display_name, r.seconds, (r.user_id = v_me.id),a.id
  from public.sudoku_daily_results r
  join public.accounts a on a.id = r.user_id
  where r.day = p_day
    and (
      r.user_id = v_me.id
      or exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and ((f.requester_id = v_me.id and f.addressee_id = r.user_id)
            or (f.addressee_id = v_me.id and f.requester_id = r.user_id))
      )
    )
    and not public._social_is_blocked(v_me.id, r.user_id)
    and (a.id = v_me.id or not coalesce(a.ban_leaderboard, false))
  order by r.seconds, a.display_name;
end $$;

revoke execute on function public.sudoku_daily_submit(text, text, date, integer) from public;
revoke execute on function public.sudoku_daily_friends(text, text, date) from public;
grant execute on function public.sudoku_daily_submit(text, text, date, integer) to anon, authenticated;
grant execute on function public.sudoku_daily_friends(text, text, date) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/62_draw_guess.sql
-- #############################################################################

-- Zeichnen & Raten (game = 'draw') auf game_rooms – serverseitig autoritativ.
--
-- Ablauf je Zug: choose (Zeichner wählt aus Vorschlägen, 10 s) → draw (Zeichenzeit) → turnEnd (7 s
-- Auflösung) → nächster Zeichner. Eine Runde = jeder Spieler zeichnet einmal. Danach final.
--
-- Vertraulichkeit/Autorität:
--   • Wortvorschläge, gewähltes Wort und Alternativen liegen nur in private.draw_turns.
--     Der Zeichner erhält sie über draw_get_secret (Token-Prüfung), alle anderen nur die Maske.
--   • Antworten prüft draw_guess (Normalisierung, Synonyme, „Fast richtig!“). Punkte, Reihenfolge
--     (Eingang unter Zeilensperre) und Doppelwertungen (PK auf draw_guesses) entscheidet der Server.
--   • Zeichen-Ops darf nur der aktuelle Zeichner im laufenden Zug schreiben (draw_ops_add).
--   • Zeitgesteuerte Übergänge (Auto-Wahl, Hinweise, Zeitablauf, Zeichner weg) führt draw_sync aus,
--     das jeder Client regelmäßig aufruft (idempotent, unter Zeilensperre).
--   • Ein Trigger sperrt Draw-Räume für die generischen RPCs (game_room_set_state/-join).
--
-- Mitglieds-Token erzeugt der Client selbst (wie Spion-Online): Wiederbeitritt nur mit demselben
-- Token – außer die alte Sitzung ist seit über 30 s inaktiv (Gerätewechsel nach Absturz).
-- Wortliste: supabase/seed/draw_words.sql (generiert aus supabase/seed/draw/words_de.mjs).
-- Idempotent: mehrfach ausführbar.

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw'));
alter table public.game_rooms drop constraint if exists game_rooms_max_players_check;
alter table public.game_rooms add constraint game_rooms_max_players_check check (max_players between 2 and 20);

-- ── Tabellen ─────────────────────────────────────────────────────────────────
create table if not exists private.draw_words (
  id serial primary key,
  lang text not null default 'de',
  word text not null,
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  alts text[] not null default '{}',
  active boolean not null default true,
  unique (lang, word)
);

create table if not exists private.draw_turns (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  turn_no int not null,
  drawer text not null,
  choices jsonb not null default '[]'::jsonb,
  word text,
  alts text[] not null default '{}',
  revealed int[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (room_id, turn_no)
);

create table if not exists private.draw_guesses (
  room_id uuid not null,
  turn_no int not null,
  player_id text not null,
  place int not null,
  points int not null,
  secs numeric not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_id, turn_no, player_id),
  unique (room_id, turn_no, place),
  foreign key (room_id, turn_no) references private.draw_turns(room_id, turn_no) on delete cascade
);

create table if not exists private.draw_used (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  norm text not null,
  primary key (room_id, norm)
);

create table if not exists private.draw_custom (
  room_id uuid primary key references public.game_rooms(id) on delete cascade,
  words text[] not null default '{}'
);

-- Zeichen-Ops (öffentlich lesbar: Zeichnungen sind nicht geheim). Schreiben nur über draw_ops_add.
create table if not exists public.draw_ops (
  seq bigint generated always as identity primary key,
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  turn_no int not null,
  op jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists draw_ops_room_turn_idx on public.draw_ops(room_id, turn_no, seq);

-- Chat/Rateversuche. vis='solved': nur für Zeichner + Spieler, die schon erraten haben (über RPC).
create table if not exists public.draw_chat (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  turn_no int not null default 0,
  player_id text,
  player_name text not null default '',
  kind text not null check (kind in ('chat','guess','correct','system')),
  body text not null default '',
  vis text not null default 'all' check (vis in ('all','solved')),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists draw_chat_room_idx on public.draw_chat(room_id, id);
create index if not exists draw_chat_player_idx on public.draw_chat(room_id, player_id, created_at desc);

alter table private.draw_words enable row level security;
alter table private.draw_turns enable row level security;
alter table private.draw_guesses enable row level security;
alter table private.draw_used enable row level security;
alter table private.draw_custom enable row level security;
alter table public.draw_ops enable row level security;
alter table public.draw_chat enable row level security;
revoke all on private.draw_words, private.draw_turns, private.draw_guesses, private.draw_used, private.draw_custom from public, anon, authenticated;

drop policy if exists "draw ops read" on public.draw_ops;
create policy "draw ops read" on public.draw_ops for select to anon, authenticated using (true);
drop policy if exists "draw chat read" on public.draw_chat;
create policy "draw chat read" on public.draw_chat for select to anon, authenticated using (vis = 'all');
revoke all on public.draw_ops, public.draw_chat from anon, authenticated;
grant select (seq, room_id, turn_no, op, created_at) on public.draw_ops to anon, authenticated;
grant select (id, room_id, turn_no, player_id, player_name, kind, body, vis, created_at) on public.draw_chat to anon, authenticated;

-- ── Schutz: Draw-Räume nur über draw_*-RPCs ──────────────────────────────────
create or replace function private.draw_guard_room() returns trigger language plpgsql set search_path='' as $$
begin
  if ((tg_op = 'INSERT' and new.game = 'draw') or (tg_op = 'UPDATE' and old.game = 'draw'))
     and coalesce(pg_catalog.current_setting('spioniro.draw_rpc', true), '') <> '1' then
    raise exception 'Zeichnen-&-Raten-Räume nur über draw_*-RPCs';
  end if;
  return new;
end $$;
drop trigger if exists draw_guard_room on public.game_rooms;
create trigger draw_guard_room before insert or update on public.game_rooms
  for each row execute function private.draw_guard_room();

create or replace function private.draw_guard_member() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce(pg_catalog.current_setting('spioniro.draw_rpc', true), '') <> '1'
     and exists (select 1 from public.game_rooms r where r.id = new.room_id and r.game = 'draw') then
    raise exception 'Beitritt nur über draw_join';
  end if;
  return new;
end $$;
drop trigger if exists draw_guard_member on public.game_room_members;
create trigger draw_guard_member before insert on public.game_room_members
  for each row execute function private.draw_guard_member();

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
create or replace function private.draw_ms() returns bigint language sql volatile set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

-- Antwort-Normalisierung (identisch zu games/draw/logic.js → norm)
create or replace function private.draw_norm(p text) returns text language sql immutable set search_path='' as $$
  select pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.translate(
    pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      coalesce(p, ''), 'Ä', 'ae'), 'Ö', 'oe'), 'Ü', 'ue'), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss'),
    'ÀÁÂÃÅàáâãåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕòóôõÙÚÛùúûÇçÑñ', 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOooooUUUuuuCcNn')), '[^a-z0-9]', '', 'g') $$;

-- Editierabstand mit Buchstabendrehern (Damerau, „optimal string alignment“) – identisch zu logic.js
create or replace function private.draw_lev(a text, b text) returns int language plpgsql immutable set search_path='' as $$
declare la int := char_length(a); lb int := char_length(b); pp int[]; prev int[]; cur int[]; i int; j int; v int;
begin
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;
  if la > 40 or lb > 40 then return 99; end if;
  prev := array(select pg_catalog.generate_series(0, lb));
  for i in 1..la loop
    cur := array[i];
    for j in 1..lb loop
      v := least(prev[j + 1] + 1, cur[j] + 1, prev[j] + case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end);
      if i > 1 and j > 1 and substr(a, i, 1) = substr(b, j - 1, 1) and substr(a, i - 1, 1) = substr(b, j, 1) then
        v := least(v, pp[j - 1] + 1);
      end if;
      cur := cur || v;
    end loop;
    pp := prev; prev := cur;
  end loop;
  return prev[lb + 1];
end $$;

-- Maske: '_' für verdeckte Buchstaben, Leerzeichen/Bindestriche bleiben sichtbar
create or replace function private.draw_mask(p_word text, p_rev int[]) returns text language plpgsql immutable set search_path='' as $$
declare ch text[] := pg_catalog.regexp_split_to_array(coalesce(p_word, ''), ''); o text := ''; i int;
begin
  for i in 1..coalesce(array_length(ch, 1), 0) loop
    if ch[i] ~ '^[ .''/&-]$' or i = any(coalesce(p_rev, '{}')) then o := o || ch[i]; else o := o || '_'; end if;
  end loop;
  return o;
end $$;

create or replace function private.draw_int(p jsonb, p_default int) returns int language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) in ('number','string') and (p #>> '{}') ~ '^-?[0-9]{1,6}$'
    then (p #>> '{}')::int else p_default end $$;
create or replace function private.draw_bool(p jsonb, p_default boolean) returns boolean language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) = 'boolean' then (p #>> '{}')::boolean else p_default end $$;

create or replace function private.draw_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare t int; o jsonb := coalesce(p_old, '{}'::jsonb); i jsonb := coalesce(p_in, '{}'::jsonb);
begin
  t := private.draw_int(i->'drawTime', private.draw_int(o->'drawTime', 80));
  if t not in (30, 60, 80, 90, 120) then t := private.draw_int(o->'drawTime', 80); end if;   -- ungültig → bisheriger Wert
  if t not in (30, 60, 80, 90, 120) then t := 80; end if;
  return jsonb_build_object(
    'rounds', greatest(1, least(10, private.draw_int(i->'rounds', private.draw_int(o->'rounds', 3)))),
    'drawTime', t,
    'choices', greatest(2, least(5, private.draw_int(i->'choices', private.draw_int(o->'choices', 3)))),
    'lang', 'de',
    'hints', private.draw_bool(i->'hints', private.draw_bool(o->'hints', true)),
    'customOnly', private.draw_bool(i->'customOnly', private.draw_bool(o->'customOnly', false)),
    'customCount', private.draw_int(o->'customCount', 0));
end $$;

-- Mitglied prüfen, Raum sperren, Heartbeat. Setzt das RPC-Flag für die Schutz-Trigger.
create or replace function private.draw_member(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'draw' for update;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  perform pg_catalog.set_config('spioniro.draw_rpc', '1', true);
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

create or replace function private.draw_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = pg_catalog.now()
  where id = p_room returning version $$;

create or replace function private.draw_is_active(p_room uuid, p_player text, p_secs int default 30) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player
    and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs)) $$;

-- Aktive Mitglieder in Beitrittsreihenfolge
create or replace function private.draw_active(p_room uuid, p_secs int default 30) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at, m.player_id), '{}') from public.game_room_members m
  where m.room_id = p_room and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs) $$;

-- Spieler, die im laufenden Zug noch raten können (aktiv, Teilnehmer, nicht Zeichner, noch nicht erraten)
create or replace function private.draw_pending(p_room uuid, s jsonb) returns int
language sql stable security definer set search_path='' as $$
  select count(*)::int from public.game_room_members m
  where m.room_id = p_room and m.player_id <> coalesce(s->>'drawer', '')
    and coalesce(s->'players', '[]'::jsonb) ? m.player_id
    and not (coalesce(s->'guessed', '{}'::jsonb) ? m.player_id)
    and m.last_seen > pg_catalog.now() - interval '30 seconds' $$;

create or replace function private.draw_add_score(s jsonb, p_player text, p_points int) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_set(s, array['scores', p_player], to_jsonb(coalesce((s#>>array['scores', p_player])::int, 0) + p_points), true) $$;

create or replace function private.draw_add_stat(s jsonb, p_player text, p_key text, p_value numeric) returns jsonb
language plpgsql immutable set search_path='' as $$
begin
  if not (coalesce(s->'stats', '{}'::jsonb) ? p_player) then
    s := jsonb_set(s, array['stats', p_player], '{}'::jsonb, true);
  end if;
  return jsonb_set(s, array['stats', p_player, p_key], to_jsonb(coalesce((s#>>array['stats', p_player, p_key])::numeric, 0) + p_value), true);
end $$;

-- Punkte in game_room_members spiegeln (für Übersichten/Social)
create or replace function private.draw_sync_scores(p_room uuid, s jsonb) returns void
language sql security definer set search_path='' as $$
  update public.game_room_members m set score = coalesce((s#>>array['scores', m.player_id])::int, 0)
  where m.room_id = p_room and m.score is distinct from coalesce((s#>>array['scores', m.player_id])::int, 0) $$;

-- Host an das früheste aktive Mitglied übergeben, falls der Host weg/inaktiv ist
create or replace function private.draw_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id = p_room;
  if r.id is null or private.draw_is_active(p_room, r.host_player_id, 30) then return; end if;
  select m.player_id into next_host from public.game_room_members m where m.room_id = p_room
    order by (m.last_seen > pg_catalog.now() - interval '30 seconds') desc, m.joined_at, m.player_id limit 1;
  if next_host is null or next_host = r.host_player_id then return; end if;
  update public.game_room_members set is_host = (player_id = next_host) where room_id = p_room;
  update public.game_rooms set host_player_id = next_host, version = version + 1, updated_at = pg_catalog.now() where id = p_room;
end $$;

-- Wortvorschläge ziehen: je Platz abwechselnd leicht/mittel/schwer, ohne Wiederholung im Raum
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

-- Zug beenden → Auflösung (turnEnd, 7 s). Punkte wurden schon beim Raten vergeben.
create or replace function private.draw_end_turn(p_room uuid, s jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t private.draw_turns; v_turn int := coalesce((s->>'turn')::int, 0); dr text := s->>'drawer'; gl jsonb; n int; open_n int; now_ms bigint := private.draw_ms(); g record;
begin
  select * into t from private.draw_turns where room_id = p_room and turn_no = v_turn;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.player_id, 'points', x.points, 'secs', x.secs, 'place', x.place) order by x.place), '[]'::jsonb), count(*)
    into gl, n from private.draw_guesses x where x.room_id = p_room and x.turn_no = v_turn;
  -- Statistik: Ratende (Anzahl, Zeit) und Zeichner (Erfolgsquote = Treffer / mögliche Rater)
  if s->>'phase' = 'draw' and dr is not null then
    for g in select x.player_id, x.secs from private.draw_guesses x where x.room_id = p_room and x.turn_no = v_turn loop
      s := private.draw_add_stat(s, g.player_id, 'guessed', 1);
      s := private.draw_add_stat(s, g.player_id, 'guessMs', round(g.secs * 1000));
    end loop;
    open_n := private.draw_pending(p_room, s);
    s := private.draw_add_stat(s, dr, 'drew', 1);
    s := private.draw_add_stat(s, dr, 'hits', n);
    s := private.draw_add_stat(s, dr, 'possible', n + open_n);
  end if;
  return (s - 'mask' - 'hintTimes' - 'choiceCount') || jsonb_build_object(
    'phase', 'turnEnd', 'phaseStart', now_ms,
    'deadline', now_ms + case when t.word is null then 4000 else 7000 end,
    'last', jsonb_build_object('turn', v_turn, 'word', t.word, 'drawer', dr, 'guessers', gl,
      'drawerPoints', coalesce((s->>'drawerPts')::int, 0), 'reason', p_reason));
end $$;

-- Gewähltes Wort festlegen → Zeichenphase
create or replace function private.draw_start_draw(p_room uuid, s jsonb, p_idx int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t private.draw_turns; c jsonb; w text; total bigint; now_ms bigint := private.draw_ms(); hints jsonb := '[]'::jsonb;
begin
  select * into t from private.draw_turns where room_id = p_room and turn_no = (s->>'turn')::int;
  c := t.choices -> greatest(0, least(jsonb_array_length(t.choices) - 1, p_idx));
  w := c->>'w';
  update private.draw_turns set word = w, alts = coalesce(array(select jsonb_array_elements_text(c->'alts')), '{}'), revealed = '{}'
    where room_id = p_room and turn_no = t.turn_no;
  insert into private.draw_used(room_id, norm) values (p_room, private.draw_norm(w)) on conflict do nothing;
  total := coalesce((s#>>'{settings,drawTime}')::int, 80) * 1000;
  if coalesce((s#>>'{settings,hints}')::boolean, true) then
    hints := jsonb_build_array(now_ms + total / 2, now_ms + total * 3 / 4);
  end if;
  return (s - 'choiceCount') || jsonb_build_object('phase', 'draw', 'phaseStart', now_ms, 'deadline', now_ms + total,
    'drawTime', total / 1000, 'mask', private.draw_mask(w, '{}'), 'hintTimes', hints, 'hints', 0,
    'difficulty', c->>'d');
end $$;

-- Nächsten Zug beginnen (inkl. Rundenwechsel, Zuschauer steigen zur neuen Runde ein, Partieende)
create or replace function private.draw_next_turn(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare act text[]; ord jsonb := coalesce(s->'order', '[]'::jsonb); idx int := coalesce((s->>'idx')::int, -1);
  rnd int := greatest(1, coalesce((s->>'round')::int, 1)); rounds int := coalesce((s#>>'{settings,rounds}')::int, 3);
  cand text; tno int; ch jsonb; guard int := 0; players jsonb; now_ms bigint := private.draw_ms();
begin
  act := private.draw_active(p_room, 30);
  loop
    guard := guard + 1;
    if guard > 60 then return s || jsonb_build_object('phase', 'final', 'endReason', 'stuck', 'phaseStart', now_ms); end if;
    idx := idx + 1;
    if idx >= jsonb_array_length(ord) then
      if jsonb_array_length(ord) > 0 then rnd := rnd + 1; end if;
      if rnd > rounds then
        return s || jsonb_build_object('phase', 'final', 'endReason', 'done', 'phaseStart', now_ms, 'round', rounds);
      end if;
      -- Zuschauer werden zu Beginn der neuen Runde Mitspieler
      select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into players from (
        select x, min(o) o from (
          select value #>> '{}' x, ordinality o from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) with ordinality
          union all
          select value #>> '{}', 1000 + ordinality from jsonb_array_elements(coalesce(s->'spectators', '[]'::jsonb)) with ordinality
        ) u where exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = u.x)
        group by x) q;
      s := s || jsonb_build_object('players', players, 'spectators', '[]'::jsonb);
      select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb) into ord
        from jsonb_array_elements(players) with ordinality where (value #>> '{}') = any(act);
      if jsonb_array_length(ord) < 2 then
        return s || jsonb_build_object('phase', 'final', 'endReason', 'players', 'phaseStart', now_ms);
      end if;
      idx := 0;
    end if;
    cand := ord ->> idx;
    exit when cand = any(act);
  end loop;
  tno := coalesce((s->>'turn')::int, 0) + 1;
  ch := private.draw_pick(p_room, coalesce((s#>>'{settings,choices}')::int, 3), coalesce((s#>>'{settings,customOnly}')::boolean, false));
  insert into private.draw_turns(room_id, turn_no, drawer, choices) values (p_room, tno, cand, ch)
    on conflict (room_id, turn_no) do update set drawer = excluded.drawer, choices = excluded.choices, word = null, alts = '{}', revealed = '{}';
  return (s - 'mask' - 'hintTimes' - 'last' - 'difficulty') || jsonb_build_object(
    'phase', 'choose', 'round', rnd, 'order', ord, 'idx', idx, 'turn', tno, 'drawer', cand,
    'phaseStart', now_ms, 'deadline', now_ms + 10000, 'choiceCount', jsonb_array_length(ch),
    'guessed', '{}'::jsonb, 'drawerPts', 0, 'bonus', false, 'schat', 0);
end $$;

-- Zeitgesteuerte Übergänge. Muss unter Zeilensperre des Raums laufen; liefert den neuen State.
create or replace function private.draw_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare now_ms bigint := private.draw_ms(); ph text := s->>'phase'; dr text := s->>'drawer'; t private.draw_turns;
  hint_at jsonb; shown int; cand int[]; pos int; i int; ch text[]; guard int := 0;
begin
  loop
    guard := guard + 1; exit when guard > 8;
    ph := s->>'phase'; dr := s->>'drawer'; now_ms := private.draw_ms();
    if ph = 'choose' then
      if not private.draw_is_active(p_room, dr, 20) then s := private.draw_end_turn(p_room, s, 'drawerLeft'); continue; end if;
      if now_ms >= (s->>'deadline')::bigint then s := private.draw_start_draw(p_room, s, floor(random() * coalesce((s->>'choiceCount')::int, 1))::int); continue; end if;
      exit;
    elsif ph = 'draw' then
      if not private.draw_is_active(p_room, dr, 20) then s := private.draw_end_turn(p_room, s, 'drawerLeft'); continue; end if;
      if now_ms >= (s->>'deadline')::bigint then s := private.draw_end_turn(p_room, s, 'time'); continue; end if;
      if private.draw_pending(p_room, s) = 0 then
        -- Alle verbliebenen Rater haben es (z. B. nach Abgang eines Spielers) → Bonus, falls noch nicht vergeben
        if jsonb_typeof(s->'guessed') = 'object' and (select count(*) from jsonb_object_keys(s->'guessed')) > 0 and not coalesce((s->>'bonus')::boolean, false) then
          s := private.draw_add_score(s, dr, 100);
          s := s || jsonb_build_object('bonus', true, 'drawerPts', coalesce((s->>'drawerPts')::int, 0) + 100);
          s := private.draw_end_turn(p_room, s, 'all');
        else
          s := private.draw_end_turn(p_room, s, case when jsonb_typeof(s->'guessed') = 'object' and (select count(*) from jsonb_object_keys(s->'guessed')) > 0 then 'all' else 'empty' end);
        end if;
        continue;
      end if;
      -- Hinweise: bei 50 % und 75 % der Zeit je einen Buchstaben aufdecken
      shown := coalesce((s->>'hints')::int, 0);
      hint_at := coalesce(s->'hintTimes', '[]'::jsonb);
      if shown < jsonb_array_length(hint_at) and now_ms >= (hint_at->>shown)::bigint then
        select * into t from private.draw_turns where room_id = p_room and turn_no = (s->>'turn')::int;
        ch := pg_catalog.regexp_split_to_array(coalesce(t.word, ''), '');
        cand := '{}';
        for i in 1..coalesce(array_length(ch, 1), 0) loop
          if ch[i] !~ '^[ .''/&-]$' and not (i = any(t.revealed)) then cand := cand || i; end if;
        end loop;
        -- sehr kurze Wörter: mindestens zwei Buchstaben bleiben verdeckt
        if coalesce(array_length(cand, 1), 0) > 2 then
          pos := cand[1 + floor(random() * array_length(cand, 1))::int];
          update private.draw_turns set revealed = revealed || pos where room_id = p_room and turn_no = t.turn_no;
          s := s || jsonb_build_object('mask', private.draw_mask(t.word, t.revealed || pos));
        end if;
        s := s || jsonb_build_object('hints', shown + 1);
        continue;
      end if;
      exit;
    elsif ph = 'turnEnd' then
      if now_ms >= (s->>'deadline')::bigint then s := private.draw_next_turn(p_room, s); continue; end if;
      exit;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

-- ── Öffentliche RPCs ─────────────────────────────────────────────────────────
create or replace function public.draw_create(p_player_id text, p_player_name text, p_avatar text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0; v_name text := left(coalesce(nullif(trim(p_player_name), ''), 'Host'), 24);
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  perform pg_catalog.set_config('spioniro.draw_rpc', '1', true);
  -- Aufräumen: verwaiste Räume (6 h ohne Änderung, niemand mehr da)
  delete from public.game_rooms g where g.game = 'draw' and g.updated_at < pg_catalog.now() - interval '6 hours'
    and not exists (select 1 from public.game_room_members m where m.room_id = g.id and m.last_seen > pg_catalog.now() - interval '10 minutes');
  loop
    tries := tries + 1; v_code := public.game_room_code();
    begin
      insert into public.game_rooms(code, game, host_player_id, max_players, state)
      values (v_code, 'draw', p_player_id, 20, jsonb_build_object('v', 1, 'phase', 'lobby', 'round', 0, 'turn', 0,
        'settings', private.draw_settings(p_settings),
        'profiles', jsonb_build_object(p_player_id, jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80))),
        'ready', '{}'::jsonb, 'scores', '{}'::jsonb, 'stats', '{}'::jsonb,
        'players', '[]'::jsonb, 'spectators', '[]'::jsonb, 'kicked', '[]'::jsonb))
      returning id into rid;
      exit;
    exception when unique_violation then if tries > 12 then raise; end if;
    end;
  end loop;
  insert into public.game_room_members(room_id, player_id, player_name, is_host, member_token)
  values (rid, p_player_id, v_name, true, p_member_token);
  return query select rid, v_code;
end $$;

-- status: 'player'. Neue Spieler nur in Lobby/Endstand; während der Partie nur Wiedereinstieg bekannter Mitglieder.
-- ('spectator' bleibt als Rückfall für Altbestände, entsteht aber nicht mehr neu.)
create or replace function public.draw_join(p_code text, p_player_id text, p_player_name text, p_avatar text, p_member_token uuid)
returns table(room_id uuid, room_code text, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; n int; v_name text; s jsonb; ph text;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name), ''), 'Gast'), 24);
  select * into r from public.game_rooms where code = upper(trim(p_code)) and game = 'draw' for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  perform pg_catalog.set_config('spioniro.draw_rpc', '1', true);
  s := r.state; ph := coalesce(s->>'phase', 'lobby');
  if coalesce(s->'kicked', '[]'::jsonb) ? p_player_id then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.game_room_members gm where gm.room_id = r.id and gm.player_id = p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then
      if p_player_id like 'u:%' or p_player_id like 'account:%' then
        raise exception 'Bitte tritt mit deinem angemeldeten Konto erneut bei.';
      end if;
      if m.last_seen > pg_catalog.now() - interval '30 seconds' then
        raise exception 'Du bist mit diesem Konto schon im Raum (anderes Gerät oder Tab).';
      end if;
      update public.game_room_members gm set member_token = p_member_token where gm.room_id = r.id and gm.player_id = p_player_id;
    end if;
    update public.game_room_members gm set player_name = v_name, last_seen = pg_catalog.now() where gm.room_id = r.id and gm.player_id = p_player_id;
  else
    -- Neue Spieler nur, solange keine Partie läuft (Lobby oder Endstand). Wiedereinstieg bleibt immer möglich.
    if ph not in ('lobby', 'final') then raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.'; end if;
    select count(*) into n from public.game_room_members gm where gm.room_id = r.id;
    if n >= r.max_players then raise exception 'Der Raum ist voll (max. 20 Spieler).'; end if;
    insert into public.game_room_members(room_id, player_id, player_name, member_token) values (r.id, p_player_id, v_name, p_member_token);
  end if;
  s := jsonb_set(s, array['profiles', p_player_id], jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80)), true);
  if ph not in ('lobby', 'final') and not (coalesce(s->'players', '[]'::jsonb) ? p_player_id)
     and not (coalesce(s->'spectators', '[]'::jsonb) ? p_player_id) then
    s := jsonb_set(s, '{spectators}', coalesce(s->'spectators', '[]'::jsonb) || to_jsonb(p_player_id));
  end if;
  perform private.draw_write(r.id, s);
  return query select r.id, r.code,
    case when ph in ('lobby', 'final') or coalesce(s->'players', '[]'::jsonb) ? p_player_id then 'player' else 'spectator' end;
end $$;

-- Heartbeat + zeitgesteuerte Übergänge. Liefert die Serverzeit (Uhrenabgleich).
create or replace function public.draw_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  s := private.draw_advance(p_room_id, r.state);
  if s is distinct from r.state then perform private.draw_write(p_room_id, s); perform private.draw_sync_scores(p_room_id, s); end if;
  perform private.draw_fix_host(p_room_id);
  return jsonb_build_object('now', private.draw_ms());
end $$;

create or replace function public.draw_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  delete from public.game_room_members where room_id = p_room_id and player_id = p_player_id;
  if not exists (select 1 from public.game_room_members where room_id = p_room_id) then
    delete from public.game_rooms where id = p_room_id; return;
  end if;
  s := r.state #- array['ready', p_player_id];
  s := jsonb_set(s, '{spectators}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'spectators', '[]'::jsonb)) v where v #>> '{}' <> p_player_id), '[]'::jsonb));
  if s->>'phase' in ('lobby', 'final') then
    s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_player_id), '[]'::jsonb));
  end if;
  if s->>'phase' in ('choose', 'draw') and s->>'drawer' = p_player_id then s := private.draw_end_turn(p_room_id, s, 'drawerLeft'); end if;
  s := private.draw_advance(p_room_id, s);
  perform private.draw_write(p_room_id, s);
  if r.host_player_id = p_player_id then
    update public.game_room_members set is_host = false where room_id = p_room_id;
    perform private.draw_fix_host(p_room_id);
  end if;
end $$;

create or replace function public.draw_ready(p_room_id uuid, p_player_id text, p_member_token uuid, p_ready boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' not in ('lobby', 'final') then return; end if;
  perform private.draw_write(p_room_id, jsonb_set(r.state, array['ready', p_player_id], to_jsonb(coalesce(p_ready, false)), true));
end $$;

create or replace function private.draw_need_host(r public.game_rooms, p_player text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if r.host_player_id <> p_player then raise exception 'Nur der Host kann das.'; end if;
end $$;

create or replace function public.draw_configure(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  perform private.draw_write(p_room_id, jsonb_set(r.state, '{settings}', private.draw_settings(p_settings, r.state->'settings')));
end $$;

-- Eigene Wörter (Komma, Semikolon oder Zeilenumbruch getrennt). Liefert die Anzahl übernommener Wörter.
create or replace function public.draw_set_custom(p_room_id uuid, p_player_id text, p_member_token uuid, p_words text) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; ws text[];
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Eigene Wörter nur vor dem Spiel.'; end if;
  if char_length(coalesce(p_words, '')) > 12000 then raise exception 'Zu viele eigene Wörter.'; end if;
  -- trimmen, Länge prüfen, Dubletten (nach Normalisierung) entfernen, Reihenfolge der Eingabe behalten
  select coalesce(array_agg(d.w order by d.p), '{}') into ws from (
    select distinct on (private.draw_norm(a.w)) a.w, a.p from (
      select pg_catalog.regexp_replace(trim(x), '\s+', ' ', 'g') as w, pos as p
      from unnest(pg_catalog.regexp_split_to_array(coalesce(p_words, ''), '[,;\n\r]+')) with ordinality as t(x, pos)
    ) a where char_length(a.w) between 2 and 32 and char_length(private.draw_norm(a.w)) >= 2
    order by private.draw_norm(a.w), a.p) d;
  ws := ws[1:300];
  insert into private.draw_custom(room_id, words) values (p_room_id, ws)
    on conflict (room_id) do update set words = excluded.words;
  perform private.draw_write(p_room_id, jsonb_set(r.state, '{settings,customCount}', to_jsonb(coalesce(array_length(ws, 1), 0))));
  return coalesce(array_length(ws, 1), 0);
end $$;

create or replace function public.draw_get_custom(p_room_id uuid, p_player_id text, p_member_token uuid) returns text
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  return coalesce((select array_to_string(words, ', ') from private.draw_custom where room_id = p_room_id), '');
end $$;

create or replace function public.draw_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id = p_room_id and player_id = p_target;
  s := r.state #- array['ready', p_target];
  s := jsonb_set(s, '{kicked}', coalesce(s->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_target), '[]'::jsonb));
  s := jsonb_set(s, '{spectators}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'spectators', '[]'::jsonb)) v where v #>> '{}' <> p_target), '[]'::jsonb));
  if s->>'phase' in ('choose', 'draw') and s->>'drawer' = p_target then s := private.draw_end_turn(p_room_id, s, 'drawerLeft'); end if;
  s := private.draw_advance(p_room_id, s);
  perform private.draw_write(p_room_id, s);
end $$;

-- Partie starten (aus Lobby oder nach dem Endstand: „Noch einmal spielen“)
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

-- Zurück in die Lobby (nach dem Endstand), z. B. um Einstellungen zu ändern
create or replace function public.draw_to_lobby(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' <> 'final' then return; end if;
  perform private.draw_write(p_room_id, (r.state - 'last') || jsonb_build_object('phase', 'lobby', 'ready', '{}'::jsonb));
end $$;

-- Geheimnisse nur für den Zeichner: Vorschläge (choose) bzw. Wort (draw)
create or replace function public.draw_get_secret(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; t private.draw_turns; v_turn int;
begin
  select * into r from public.game_rooms where id = p_room_id and game = 'draw';
  if r.id is null or not exists (select 1 from public.game_room_members m where m.room_id = p_room_id and m.player_id = p_player_id and m.member_token = p_member_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  v_turn := coalesce((r.state->>'turn')::int, 0);
  if r.state->>'drawer' is distinct from p_player_id or r.state->>'phase' not in ('choose', 'draw') then
    return jsonb_build_object('turn', v_turn);
  end if;
  select * into t from private.draw_turns where room_id = p_room_id and turn_no = v_turn;
  if r.state->>'phase' = 'choose' then
    return jsonb_build_object('turn', v_turn, 'choices',
      coalesce((select jsonb_agg(jsonb_build_object('w', c->>'w', 'd', c->>'d') order by o) from jsonb_array_elements(t.choices) with ordinality as x(c, o)), '[]'::jsonb));
  end if;
  return jsonb_build_object('turn', v_turn, 'word', t.word);
end $$;

create or replace function public.draw_choose(p_room_id uuid, p_player_id text, p_member_token uuid, p_turn int, p_index int) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' <> 'choose' or s->>'drawer' <> p_player_id or (s->>'turn')::int <> p_turn then
    raise exception 'Gerade ist keine Wortwahl möglich.';
  end if;
  if p_index is null or p_index < 0 or p_index >= coalesce((s->>'choiceCount')::int, 0) then raise exception 'Ungültige Auswahl.'; end if;
  s := private.draw_start_draw(p_room_id, s, p_index);
  perform private.draw_write(p_room_id, s);
end $$;

-- Zeichen-Ops anhängen (nur aktueller Zeichner, laufender Zug, knappe Kulanz nach Zugende)
create or replace function public.draw_ops_add(p_room_id uuid, p_player_id text, p_member_token uuid, p_turn int, p_ops jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare s jsonb; n int; now_ms bigint := private.draw_ms();
begin
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) = 0 then return 0; end if;
  if jsonb_array_length(p_ops) > 80 or char_length(p_ops::text) > 48000 then raise exception 'Zu viele Zeichendaten auf einmal.'; end if;
  select g.state into s from public.game_rooms g
    join public.game_room_members m on m.room_id = g.id and m.player_id = p_player_id and m.member_token = p_member_token
    where g.id = p_room_id and g.game = 'draw';
  if s is null then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  if s->>'drawer' is distinct from p_player_id or (s->>'turn')::int is distinct from p_turn
     or not (s->>'phase' = 'draw' or (s->>'phase' = 'turnEnd' and now_ms < (s->>'phaseStart')::bigint + 2000)) then
    raise exception 'Du bist gerade nicht am Zeichnen.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_ops) e
             where jsonb_typeof(e) <> 'object' or coalesce(e->>'k', '') not in ('s', 'f', 'u', 'r', 'c')) then
    raise exception 'Ungültige Zeichendaten.';
  end if;
  insert into public.draw_ops(room_id, turn_no, op)
    select p_room_id, p_turn, e from jsonb_array_elements(p_ops) with ordinality as x(e, o) order by o;
  get diagnostics n = row_count;
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room_id and player_id = p_player_id;
  return n;
end $$;

-- Raten/Chatten. result: correct | close | wrong | chat | solvedChat | spectator | blocked | already | slow | late | empty
create or replace function public.draw_guess(p_room_id uuid, p_player_id text, p_member_token uuid, p_text text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; s0 jsonb; msg text; nm text; nw text; t private.draw_turns; ok boolean; near boolean;
  v_turn int; dr text; v_place int; v_pts int; rem numeric; total numeric; now_ms bigint; v_name text; res jsonb;
begin
  msg := left(trim(pg_catalog.regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 100);
  if msg = '' then return jsonb_build_object('result', 'empty'); end if;
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  if exists (select 1 from public.draw_chat c where c.room_id = p_room_id and c.player_id = p_player_id
             and c.created_at > pg_catalog.clock_timestamp() - interval '350 milliseconds') then
    return jsonb_build_object('result', 'slow');
  end if;
  s0 := r.state;
  s := private.draw_advance(p_room_id, r.state);   -- abgelaufene Zeiten zuerst anwenden
  v_turn := coalesce((s->>'turn')::int, 0); dr := s->>'drawer';
  v_name := coalesce(s#>>array['profiles', p_player_id, 'n'], (select player_name from public.game_room_members where room_id = p_room_id and player_id = p_player_id), 'Spieler');

  if s->>'phase' <> 'draw' then
    if s->>'phase' = 'choose' and dr = p_player_id then
      res := jsonb_build_object('result', 'blocked');
    elsif (s0->>'phase') = 'draw' then
      res := jsonb_build_object('result', 'late');      -- Zeit war schon um
    else
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'chat', msg);
      res := jsonb_build_object('result', 'chat');
    end if;
  elsif dr = p_player_id then
    res := jsonb_build_object('result', 'blocked');    -- Zeichner rät nicht mit
  else
    select * into t from private.draw_turns where room_id = p_room_id and turn_no = v_turn;
    nm := private.draw_norm(msg); nw := private.draw_norm(t.word);
    ok := nm <> '' and (nm = nw or exists (select 1 from unnest(t.alts) a where private.draw_norm(a) = nm));
    near := not ok and nm <> '' and (
      private.draw_lev(nm, nw) <= case when char_length(nw) >= 8 then 2 when char_length(nw) >= 4 then 1 else 0 end
      or (char_length(nw) >= 4 and position(nw in nm) > 0)
      or exists (select 1 from unnest(t.alts) a where private.draw_lev(nm, private.draw_norm(a)) <= case when char_length(private.draw_norm(a)) >= 8 then 2 when char_length(private.draw_norm(a)) >= 4 then 1 else 0 end));
    if not (coalesce(s->'players', '[]'::jsonb) ? p_player_id) then
      -- Zuschauer: dürfen chatten, aber nichts verraten und nicht punkten
      if ok or near then res := jsonb_build_object('result', 'spectator');
      else
        insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'guess', msg);
        res := jsonb_build_object('result', 'wrong');
      end if;
    elsif coalesce(s->'guessed', '{}'::jsonb) ? p_player_id then
      -- Schon erraten: Nachrichten sehen nur Zeichner und andere, die es schon haben
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body, vis) values (p_room_id, v_turn, p_player_id, v_name, 'chat', msg, 'solved');
      s := s || jsonb_build_object('schat', coalesce((s->>'schat')::int, 0) + 1);
      res := jsonb_build_object('result', 'solvedChat');
    elsif ok then
      now_ms := private.draw_ms();
      total := greatest(1, coalesce((s->>'drawTime')::numeric, (s#>>'{settings,drawTime}')::numeric, 80));
      rem := greatest(0, least(total, ((s->>'deadline')::bigint - now_ms) / 1000.0));
      select count(*) + 1 into v_place from private.draw_guesses where room_id = p_room_id and turn_no = v_turn;
      v_pts := round((100 + 400 * (rem / total)) * greatest(0.55, 1 - 0.06 * (v_place - 1)));
      insert into private.draw_guesses(room_id, turn_no, player_id, place, points, secs)
        values (p_room_id, v_turn, p_player_id, v_place, v_pts, round(total - rem, 2))
        on conflict do nothing;
      if not found then return jsonb_build_object('result', 'already'); end if;
      s := jsonb_set(s, array['guessed', p_player_id], jsonb_build_object('place', v_place, 'points', v_pts, 'secs', round(total - rem, 1)), true);
      s := private.draw_add_score(s, p_player_id, v_pts);
      s := private.draw_add_score(s, dr, 50);
      s := s || jsonb_build_object('drawerPts', coalesce((s->>'drawerPts')::int, 0) + 50);
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'correct', '');
      if private.draw_pending(p_room_id, s) = 0 then
        s := private.draw_add_score(s, dr, 100);
        s := s || jsonb_build_object('bonus', true, 'drawerPts', coalesce((s->>'drawerPts')::int, 0) + 100);
        s := private.draw_end_turn(p_room_id, s, 'all');
      end if;
      res := jsonb_build_object('result', 'correct', 'points', v_pts, 'place', v_place);
    elsif near then
      res := jsonb_build_object('result', 'close');     -- nur für den Ratenden sichtbar
    else
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'guess', msg);
      res := jsonb_build_object('result', 'wrong');
    end if;
  end if;
  if s is distinct from s0 then perform private.draw_write(p_room_id, s); perform private.draw_sync_scores(p_room_id, s); end if;
  return res;
end $$;

-- Nachrichten von Spielern, die schon erraten haben (nur für Zeichner und andere „Wissende“)
create or replace function public.draw_solved_chat(p_room_id uuid, p_player_id text, p_member_token uuid, p_after bigint default 0)
returns table(id bigint, turn_no int, player_id text, player_name text, body text, created_at timestamptz)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; v_turn int;
begin
  select * into r from public.game_rooms g where g.id = p_room_id and g.game = 'draw';
  if r.id is null or not exists (select 1 from public.game_room_members m where m.room_id = p_room_id and m.player_id = p_player_id and m.member_token = p_member_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  v_turn := coalesce((r.state->>'turn')::int, 0);
  return query select c.id, c.turn_no, c.player_id, c.player_name, c.body, c.created_at from public.draw_chat c
    where c.room_id = p_room_id and c.vis = 'solved' and c.id > coalesce(p_after, 0)
      and (c.turn_no < v_turn or r.state->>'phase' in ('turnEnd', 'final', 'lobby')
           or r.state->>'drawer' = p_player_id or coalesce(r.state->'guessed', '{}'::jsonb) ? p_player_id)
    order by c.id limit 200;
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function
  private.draw_guard_room(), private.draw_guard_member(), private.draw_ms(), private.draw_norm(text), private.draw_lev(text, text),
  private.draw_mask(text, int[]), private.draw_int(jsonb, int), private.draw_bool(jsonb, boolean), private.draw_settings(jsonb, jsonb),
  private.draw_member(uuid, text, uuid), private.draw_write(uuid, jsonb), private.draw_is_active(uuid, text, int),
  private.draw_active(uuid, int), private.draw_pending(uuid, jsonb), private.draw_add_score(jsonb, text, int),
  private.draw_add_stat(jsonb, text, text, numeric), private.draw_sync_scores(uuid, jsonb), private.draw_fix_host(uuid),
  private.draw_pick(uuid, int, boolean), private.draw_end_turn(uuid, jsonb, text), private.draw_start_draw(uuid, jsonb, int),
  private.draw_next_turn(uuid, jsonb), private.draw_advance(uuid, jsonb), private.draw_need_host(public.game_rooms, text)
  from public, anon, authenticated;
revoke execute on function
  public.draw_create(text, text, text, uuid, jsonb), public.draw_join(text, text, text, text, uuid), public.draw_sync(uuid, text, uuid),
  public.draw_leave(uuid, text, uuid), public.draw_ready(uuid, text, uuid, boolean), public.draw_configure(uuid, text, uuid, jsonb),
  public.draw_set_custom(uuid, text, uuid, text), public.draw_get_custom(uuid, text, uuid), public.draw_kick(uuid, text, uuid, text),
  public.draw_start(uuid, text, uuid), public.draw_to_lobby(uuid, text, uuid), public.draw_get_secret(uuid, text, uuid),
  public.draw_choose(uuid, text, uuid, int, int), public.draw_ops_add(uuid, text, uuid, int, jsonb), public.draw_guess(uuid, text, uuid, text),
  public.draw_solved_chat(uuid, text, uuid, bigint)
  from public;
grant execute on function
  public.draw_create(text, text, text, uuid, jsonb), public.draw_join(text, text, text, text, uuid), public.draw_sync(uuid, text, uuid),
  public.draw_leave(uuid, text, uuid), public.draw_ready(uuid, text, uuid, boolean), public.draw_configure(uuid, text, uuid, jsonb),
  public.draw_set_custom(uuid, text, uuid, text), public.draw_get_custom(uuid, text, uuid), public.draw_kick(uuid, text, uuid, text),
  public.draw_start(uuid, text, uuid), public.draw_to_lobby(uuid, text, uuid), public.draw_get_secret(uuid, text, uuid),
  public.draw_choose(uuid, text, uuid, int, int), public.draw_ops_add(uuid, text, uuid, int, jsonb), public.draw_guess(uuid, text, uuid, text),
  public.draw_solved_chat(uuid, text, uuid, bigint)
  to anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.draw_ops; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.draw_chat; exception when duplicate_object then null; end $$;


-- #############################################################################
-- ## QUELLE: schema/63_room_codes.sql
-- #############################################################################

-- Raumcodes für alle Spiele: immer 6 Zeichen (A–Z ohne I/O, Ziffern 2–9), zufällig und NIE doppelt.
--
-- private.room_codes merkt sich jeden jemals vergebenen Code (wird nie geleert). Ein Code kann deshalb
-- auch nach dem Löschen seines Raums nicht erneut vergeben werden – Einladungslinks/QR-Codes alter
-- Räume führen nie in einen fremden neuen Raum. Vorrat: 32^6 ≈ 1,07 Mrd. Codes.
--
--   • Server-Spiele (game_rooms: Schätzfragen, 4 Gewinnt, Spion, Zeichnen & Raten, Party; Schach;
--     Schiffe versenken) erzeugen Codes über ihre bisherigen Generatorfunktionen – diese ziehen jetzt
--     aus dem Register (gleiche Signaturen, gleiche Aufrufer).
--   • Spiele, deren Browser den Raum selbst anlegt (UNO, Memory, Turbo Rush), holen den Code über
--     public.room_code_new(p_game) statt ihn per Math.random zu würfeln.
--
-- Ersetzt game_room_code (55), chess_gen_code (10) und _battleships_gen_code (20). Idempotent.

create schema if not exists private;

create table if not exists private.room_codes (
  code text primary key check (code ~ '^[A-Z2-9]{6}$'),
  game text not null,
  created_at timestamptz not null default now()
);
alter table private.room_codes enable row level security;
revoke all on private.room_codes from public, anon, authenticated;

-- Bereits existierende Codes übernehmen, damit kein neuer Code einem bestehenden Raum gleicht
do $$
declare t record;
begin
  for t in select * from (values ('game_rooms','code','game_rooms'), ('chess_rooms','code','chess'), ('battleships_rooms','code','battleships'),
                                 ('uno_rooms','code','uno'), ('race_lobbies','code','turborush'), ('poker_rooms','code','poker'), ('lobbies','code','spioniro-alt')) v(tbl, col, game)
  loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('insert into private.room_codes(code, game) select distinct upper(%I), %L from public.%I where upper(%I) ~ ''^[A-Z2-9]{6}$'' on conflict do nothing',
                     t.col, t.game, t.tbl, t.col);
    end if;
  end loop;
end $$;

create or replace function private.room_code_issue(p_game text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int; tries int := 0; b bytea;
begin
  loop
    tries := tries + 1;
    b := extensions.gen_random_bytes(6); c := '';
    for i in 0..5 loop c := c || substr(chars, 1 + (get_byte(b, i) % 32), 1); end loop;   -- 256 % 32 = 0 → gleichverteilt
    insert into private.room_codes(code, game) values (c, left(coalesce(nullif(trim(p_game), ''), '?'), 24)) on conflict do nothing;
    if found then return c; end if;
    if tries > 60 then raise exception 'Kein freier Raumcode gefunden – bitte erneut versuchen.'; end if;
  end loop;
end $$;

-- Für Spiele, deren Browser den Raum selbst anlegt
create or replace function public.room_code_new(p_game text) returns text
language plpgsql volatile security definer set search_path='' as $$
begin
  if p_game not in ('memory', 'uno', 'turborush') then raise exception 'Unbekanntes Spiel'; end if;
  return private.room_code_issue(p_game);
end $$;

-- Bestehende Generatoren auf das Register umstellen (Signaturen unverändert)
create or replace function public.game_room_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('game_rooms') $$;

create or replace function public.chess_gen_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('chess') $$;

create or replace function public._battleships_gen_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('battleships') $$;

revoke execute on function private.room_code_issue(text) from public, anon, authenticated;
revoke execute on function public.game_room_code(), public._battleships_gen_code(), public.room_code_new(text), public.chess_gen_code() from public, anon, authenticated;
grant execute on function public.room_code_new(text) to anon, authenticated;
-- chess_create_room läuft ohne security definer und ruft chess_gen_code als Aufrufer auf
grant execute on function public.chess_gen_code() to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/64_stille_post.sql
-- #############################################################################

-- Bilder-Stille-Post (game = 'stille-post') auf game_rooms – serverseitig autoritativ.
--
-- Ablauf (Zustandsautomat in state.phase):
--   lobby → write (Schritt 0: Startsatz) → draw → describe → draw → … → reveal → [vote] → finished
-- Schritt k: 0 = Startsatz, ungerade = Zeichnen, gerade > 0 = Bild beschreiben.
--
-- Zuordnung (deterministisch, nur serverseitig): Beim Start wird die Liste der aktiven Spieler zufällig
-- gemischt (state.order, N Spieler). Geschichte i gehört order[i]; in Schritt k bearbeitet sie
--   order[(i + k) mod N].
-- Jede Phase ist damit eine Permutation (jeder genau eine Aufgabe), niemand ist zweimal hintereinander
-- dran, und bei höchstens N Schritten trägt jeder pro Geschichte höchstens einmal bei.
-- Schritte je Geschichte: Einstellung steps (0 = automatisch = N), immer höchstens N.
--
-- Vertraulichkeit:
--   • Beiträge liegen nur in private.tel_entries. Während des Spiels liefert tel_get_task jedem Spieler
--     ausschließlich seinen aktuellen Auftrag samt dem letzten gültigen Beitrag SEINER Geschichte.
--   • Ganze Geschichten liefert tel_get_story erst ab der Auflösung – und während der Auflösung nur bis
--     zu dem Beitrag, den der Host schon enthüllt hat (state.reveal.rv je Geschichte).
--   • Abgegebene Beiträge sind endgültig (status <> 'draft' wird nie überschrieben).
--   • Stimmen liegen in private.tel_votes; öffentlich ist nur, wer schon abgestimmt hat.
--
-- Zeit, Ausfälle, Übersprungenes (Regel):
--   • Clients speichern laufend Entwürfe (tel_submit p_final=false) und geben bei Ablauf automatisch ab.
--   • Phase endet sofort, wenn alle aktiven Spieler fertig sind – spätestens bei Ablauf der Zeit (+2,5 s Kulanz).
--     Mit Zeitlimit kann niemand die Zeit der anderen verkürzen. Nur ohne Zeitlimit darf der Host eine Frist
--     setzen (tel_force: alle anderen haben dann noch 30 s), damit niemand ewig wartet.
--   • Beim Phasenende wird jeder fehlende Beitrag aus dem Entwurf übernommen; ohne Entwurf wird der
--     Schritt übersprungen (status 'skipped'). Ein fehlender Startsatz wird durch einen Zufallssatz ersetzt
--     (status 'filler') – jede Geschichte hat also immer einen Anfang.
--   • Zeichnen bekommt immer den letzten gültigen SATZ der Geschichte, Beschreiben die letzte gültige
--     ZEICHNUNG. Gibt es noch keine Zeichnung (die einzige wurde übersprungen), bekommt der Beschreiber den
--     letzten Satz und formuliert ihn mit eigenen Worten neu.
--   • Wer geht oder offline ist, behält seinen Platz in der Reihenfolge („freie Zuordnung“): Seine Aufgaben
--     werden übersprungen, die Geschichte selbst läuft weiter und geht nie verloren. Kommt er zurück
--     (gleicher Code), spielt er ab der aktuellen Phase wieder mit. Neue Spieler kommen nur in Lobby/Endstand dazu.
--   • Zeitgesteuerte Übergänge führt tel_sync aus (jeder Client ruft es regelmäßig; idempotent, unter Zeilensperre).
--
-- Auflösung: Standard = läuft automatisch für alle gleichzeitig durch (Zeichnungen 7 s, Sätze 4,5 s, am Ende jeder
-- Geschichte 2,5 s mehr). Einstellung present (Präsentationsmodus): Der Host blättert nur weiter/zurück. Nach dem
-- letzten Beitrag → Abstimmung (falls aktiviert) bzw. Endstand, wo sich jeder alle Geschichten selbst ansieht.
--
-- Mitglieds-Token erzeugt der Client (wie Zeichnen & Raten). Idempotent: mehrfach ausführbar.

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw','stille-post'));

-- ── Tabellen ─────────────────────────────────────────────────────────────────
create table if not exists private.tel_entries (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  story int not null check (story between 0 and 19),
  step int not null check (step between 0 and 19),
  author text not null,
  author_name text not null default '',
  kind text not null check (kind in ('text', 'drawing')),
  body text check (body is null or char_length(body) <= 200),
  drawing jsonb,
  status text not null default 'draft' check (status in ('draft', 'done', 'filler', 'skipped')),
  auto boolean not null default false,          -- bei Zeitablauf/Phasenende vom Server übernommen
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  submitted_at timestamptz,
  primary key (room_id, story, step)
);

create table if not exists private.tel_votes (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  voter text not null,
  story int not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_id, voter)
);

alter table private.tel_entries enable row level security;
alter table private.tel_votes enable row level security;
revoke all on private.tel_entries, private.tel_votes from public, anon, authenticated;

-- ── Schutz: Stille-Post-Räume nur über tel_*-RPCs ────────────────────────────
create or replace function private.tel_guard_room() returns trigger language plpgsql set search_path='' as $$
begin
  if ((tg_op = 'INSERT' and new.game = 'stille-post') or (tg_op = 'UPDATE' and old.game = 'stille-post'))
     and coalesce(pg_catalog.current_setting('spioniro.tel_rpc', true), '') <> '1' then
    raise exception 'Stille-Post-Räume nur über tel_*-RPCs';
  end if;
  return new;
end $$;
drop trigger if exists tel_guard_room on public.game_rooms;
create trigger tel_guard_room before insert or update on public.game_rooms
  for each row execute function private.tel_guard_room();

create or replace function private.tel_guard_member() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce(pg_catalog.current_setting('spioniro.tel_rpc', true), '') <> '1'
     and exists (select 1 from public.game_rooms r where r.id = new.room_id and r.game = 'stille-post') then
    raise exception 'Beitritt nur über tel_join';
  end if;
  return new;
end $$;
drop trigger if exists tel_guard_member on public.game_room_members;
create trigger tel_guard_member before insert on public.game_room_members
  for each row execute function private.tel_guard_member();

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
create or replace function private.tel_ms() returns bigint language sql volatile set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

create or replace function private.tel_int(p jsonb, p_default int) returns int language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) in ('number','string') and (p #>> '{}') ~ '^-?[0-9]{1,6}$'
    then (p #>> '{}')::int else p_default end $$;
create or replace function private.tel_bool(p jsonb, p_default boolean) returns boolean language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) = 'boolean' then (p #>> '{}')::boolean else p_default end $$;

-- Einstellungen normalisieren (ungültige Werte → bisheriger Wert → Standard). Spiegel: games/stille-post/logic.js
create or replace function private.tel_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare i jsonb := coalesce(p_in, '{}'::jsonb); o jsonb := coalesce(p_old, '{}'::jsonb); tt int; dt int; st int;
begin
  tt := private.tel_int(i->'textTime', private.tel_int(o->'textTime', 60));
  if tt not in (30, 45, 60, 90) then tt := private.tel_int(o->'textTime', 60); end if;
  if tt not in (30, 45, 60, 90) then tt := 60; end if;
  dt := private.tel_int(i->'drawTime', private.tel_int(o->'drawTime', 120));
  if dt not in (60, 90, 120, 180) then dt := private.tel_int(o->'drawTime', 120); end if;
  if dt not in (60, 90, 120, 180) then dt := 120; end if;
  st := private.tel_int(i->'steps', private.tel_int(o->'steps', 0));
  if st <> 0 then st := greatest(2, least(20, st)); end if;
  return jsonb_build_object('textTime', tt, 'drawTime', dt,
    'noTimer', private.tel_bool(i->'noTimer', private.tel_bool(o->'noTimer', false)),
    'steps', st,
    'voting', private.tel_bool(i->'voting', private.tel_bool(o->'voting', false)),
    'present', private.tel_bool(i->'present', private.tel_bool(o->'present', false)));
end $$;

-- Mitglied prüfen, Raum sperren, Heartbeat. Setzt das RPC-Flag für die Schutz-Trigger.
create or replace function private.tel_member(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'stille-post' for update;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

-- Nur lesen (ohne Sperre): Mitgliedschaft prüfen und Raum liefern
create or replace function private.tel_room_ro(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'stille-post';
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  return r;
end $$;

create or replace function private.tel_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = pg_catalog.now()
  where id = p_room returning version $$;

create or replace function private.tel_is_active(p_room uuid, p_player text, p_secs int default 30) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player
    and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs)) $$;

create or replace function private.tel_active(p_room uuid, p_secs int default 30) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at, m.player_id), '{}') from public.game_room_members m
  where m.room_id = p_room and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs) $$;

-- Host an das früheste aktive Mitglied übergeben, falls der Host weg/inaktiv ist
create or replace function private.tel_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id = p_room;
  if r.id is null or private.tel_is_active(p_room, r.host_player_id, 30) then return; end if;
  select m.player_id into next_host from public.game_room_members m where m.room_id = p_room
    order by (m.last_seen > pg_catalog.now() - interval '30 seconds') desc, m.joined_at, m.player_id limit 1;
  if next_host is null or next_host = r.host_player_id then return; end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  update public.game_room_members set is_host = (player_id = next_host) where room_id = p_room;
  update public.game_rooms set host_player_id = next_host, version = version + 1, updated_at = pg_catalog.now() where id = p_room;
end $$;

create or replace function private.tel_need_host(r public.game_rooms, p_player text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if r.host_player_id <> p_player then raise exception 'Nur der Host kann das.'; end if;
end $$;

-- Art eines Schritts: 0 = Startsatz, ungerade = Zeichnen, gerade = Beschreiben
create or replace function private.tel_kind(p_step int) returns text language sql immutable set search_path='' as $$
  select case when p_step = 0 then 'write' when p_step % 2 = 1 then 'draw' else 'describe' end $$;

-- Position (0-basiert) eines Spielers in der Reihenfolge, NULL = spielt nicht mit
create or replace function private.tel_pos(p_order jsonb, p_player text) returns int language sql immutable set search_path='' as $$
  select (o - 1)::int from jsonb_array_elements_text(coalesce(p_order, '[]'::jsonb)) with ordinality t(v, o) where v = p_player limit 1 $$;

-- Geschichte, die Spieler an Position p_pos in Schritt p_step bearbeitet (Umkehrung von order[(i + k) mod N])
create or replace function private.tel_story_for(p_pos int, p_step int, p_n int) returns int language sql immutable set search_path='' as $$
  select (((p_pos - p_step) % p_n) + p_n) % p_n $$;

-- Zufallssatz für fehlende Startsätze
create or replace function private.tel_filler() returns text language sql volatile set search_path='' as $$
  select a[1 + floor(random() * array_length(a, 1))::int] from (select array[
    'Ein Pinguin fährt mit einem Motorrad zum Mond.',
    'Oma tanzt mit einem Dinosaurier im Supermarkt.',
    'Ein Hund frisst eine Wolke aus Zuckerwatte.',
    'Ein Elefant versteckt sich hinter einer Laterne.',
    'Ein Schneemann sonnt sich am Strand.',
    'Eine Giraffe spielt Basketball gegen drei Hühner.',
    'Ein Roboter backt einen riesigen Geburtstagskuchen.',
    'Ein Pirat verliert sein Holzbein im Freizeitpark.',
    'Eine Katze fliegt mit einem Regenschirm über die Stadt.',
    'Ein Bär putzt sich mit einem Besen die Zähne.',
    'Ein Kaktus umarmt einen Luftballon.',
    'Ein Astronaut angelt im Swimmingpool nach Sternen.',
    'Ein Krokodil liest der Klasse eine Gutenachtgeschichte vor.',
    'Zwei Schnecken veranstalten ein Wettrennen auf der Autobahn.',
    'Ein Zauberer zieht eine Kuh aus seinem Hut.',
    'Ein Vampir trinkt Ketchup aus einer Kaffeetasse.',
    'Eine Ente fährt Skateboard in der Bibliothek.',
    'Ein Drache brät Würstchen auf einem Geburtstag.',
    'Ein Fisch macht Yoga auf einem Fahrrad.',
    'Ein Lehrer reitet auf einem Staubsauger durch den Flur.'] a) x $$;

-- Phase für Schritt p_step öffnen
create or replace function private.tel_open_step(s jsonb, p_step int) returns jsonb
language plpgsql volatile set search_path='' as $$
declare k text := private.tel_kind(p_step); secs int; now_ms bigint := private.tel_ms();
begin
  secs := case when k = 'draw' then coalesce((s#>>'{settings,drawTime}')::int, 120) else coalesce((s#>>'{settings,textTime}')::int, 60) end;
  return (s - 'forced' - 'startAt') || jsonb_build_object('phase', k, 'step', p_step, 'phaseStart', now_ms, 'secs', secs,
    'deadline', case when coalesce((s#>>'{settings,noTimer}')::boolean, false) then null else now_ms + secs * 1000 end,
    'done', '{}'::jsonb);
end $$;

-- Sind alle aktiven Mitspieler (in der Reihenfolge) mit dem aktuellen Schritt fertig?
create or replace function private.tel_all_done(p_room uuid, s jsonb) returns boolean
language sql stable security definer set search_path='' as $$
  select count(*) > 0 and bool_and(coalesce(s->'done', '{}'::jsonb) ? m.player_id)
  from public.game_room_members m
  where m.room_id = p_room and coalesce(s->'order', '[]'::jsonb) ? m.player_id
    and m.last_seen > pg_catalog.now() - interval '30 seconds' $$;

create or replace function private.tel_all_voted(p_room uuid, s jsonb) returns boolean
language sql stable security definer set search_path='' as $$
  select count(*) > 0 and bool_and(coalesce(s->'voted', '{}'::jsonb) ? m.player_id)
  from public.game_room_members m
  where m.room_id = p_room and coalesce(s->'order', '[]'::jsonb) ? m.player_id
    and m.last_seen > pg_catalog.now() - interval '30 seconds' $$;

-- Auflösung beenden → Abstimmung (falls aktiviert) oder Endstand
create or replace function private.tel_after_reveal(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n int := jsonb_array_length(coalesce(s->'order', '[]'::jsonb)); steps int := coalesce((s->>'steps')::int, 0); rv jsonb;
begin
  select coalesce(jsonb_agg(steps), '[]'::jsonb) into rv from generate_series(1, n);
  s := jsonb_set(s, '{reveal}', coalesce(s->'reveal', '{}'::jsonb) || jsonb_build_object('rv', rv, 'auto', false, 'next', null, 'view', 'overview'));
  if coalesce((s#>>'{settings,voting}')::boolean, false) then
    delete from private.tel_votes where room_id = p_room;
    return (s - 'result') || jsonb_build_object('phase', 'vote', 'phaseStart', private.tel_ms(), 'deadline', null, 'voted', '{}'::jsonb);
  end if;
  return (s - 'result') || jsonb_build_object('phase', 'finished', 'phaseStart', private.tel_ms(), 'deadline', null);
end $$;

-- Abstimmung auswerten → Endstand mit „Lustigste Geschichte“ (bei Gleichstand mehrere)
create or replace function private.tel_close_vote(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare counts jsonb; winners jsonb; total int;
begin
  select coalesce(jsonb_object_agg(x.story::text, x.c), '{}'::jsonb), coalesce(sum(x.c), 0)::int into counts, total
    from (select v.story, count(*)::int c from private.tel_votes v where v.room_id = p_room group by v.story) x;
  select coalesce(jsonb_agg(x.story order by x.story), '[]'::jsonb) into winners
    from (select v.story, count(*)::int c from private.tel_votes v where v.room_id = p_room group by v.story) x
    where x.c = (select max(c) from (select count(*)::int c from private.tel_votes v where v.room_id = p_room group by v.story) y);
  return s || jsonb_build_object('phase', 'finished', 'phaseStart', private.tel_ms(), 'deadline', null,
    'result', jsonb_build_object('counts', counts, 'winners', winners, 'votes', total));
end $$;

-- Schritt abschließen: fehlende Beiträge aus Entwürfen übernehmen, sonst überspringen; dann weiter
create or replace function private.tel_finalize(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare k int := coalesce((s->>'step')::int, 0); ord jsonb := coalesce(s->'order', '[]'::jsonb); n int; i int; a text; nm text;
  e private.tel_entries; kind text; steps int := coalesce((s->>'steps')::int, 0); has boolean; rv jsonb; now_ms bigint := private.tel_ms();
begin
  n := jsonb_array_length(ord);
  if n = 0 then return s || jsonb_build_object('phase', 'finished', 'deadline', null); end if;
  kind := case when k % 2 = 1 then 'drawing' else 'text' end;
  for i in 0..n - 1 loop
    a := ord->>((i + k) % n);
    nm := left(coalesce(s#>>array['profiles', a, 'n'], 'Spieler'), 24);
    select * into e from private.tel_entries where room_id = p_room and story = i and step = k;
    if e.room_id is not null and e.status <> 'draft' then continue; end if;
    has := e.room_id is not null and case when kind = 'text' then char_length(coalesce(e.body, '')) > 0
      else jsonb_typeof(e.drawing->'ops') = 'array' and jsonb_array_length(e.drawing->'ops') > 0 end;
    if has then
      update private.tel_entries set status = 'done', auto = true, submitted_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
        where room_id = p_room and story = i and step = k;
    else
      insert into private.tel_entries(room_id, story, step, author, author_name, kind, body, drawing, status, auto, submitted_at)
      values (p_room, i, k, a, nm, kind, case when k = 0 then private.tel_filler() end, null,
              case when k = 0 then 'filler' else 'skipped' end, true, pg_catalog.clock_timestamp())
      on conflict (room_id, story, step) do update set body = excluded.body, drawing = null, status = excluded.status,
        auto = true, submitted_at = excluded.submitted_at, updated_at = pg_catalog.clock_timestamp();
    end if;
  end loop;
  if k + 1 < steps then return private.tel_open_step(s, k + 1); end if;
  -- Alle Schritte gespielt → Auflösung: erste Geschichte, Startsatz sichtbar
  select coalesce(jsonb_agg(case when g = 0 then 1 else 0 end order by g), '[]'::jsonb) into rv from generate_series(0, n - 1) g;
  return (s - 'forced') || jsonb_build_object('phase', 'reveal', 'phaseStart', now_ms, 'deadline', null, 'done', '{}'::jsonb,
    'reveal', jsonb_build_object('story', 0, 'shown', 1, 'view', 'story', 'rv', rv,
      -- Präsentationsmodus: Host blättert; sonst läuft die Auflösung automatisch durch
      'auto', not coalesce((s#>>'{settings,present}')::boolean, false),
      'next', case when coalesce((s#>>'{settings,present}')::boolean, false) then null else now_ms + 5000 end));
end $$;

-- Auflösung steuern (rein): next | prev | all | nextStory | prevStory | story | overview | auto
-- Rückgabe = neuer State; Schlüssel '_end' = Ende der Auflösung erreicht (Aufrufer schließt ab).
create or replace function private.tel_reveal_apply(s jsonb, p_action text, p_story int default null) returns jsonb
language plpgsql volatile set search_path='' as $$
declare r jsonb := coalesce(s->'reveal', '{}'::jsonb); n int := jsonb_array_length(coalesce(s->'order', '[]'::jsonb));
  steps int := coalesce((s->>'steps')::int, 1); st int; sh int; rv jsonb; fin boolean := false; view text := 'story'; now_ms bigint := private.tel_ms();
begin
  st := greatest(0, least(n - 1, coalesce((r->>'story')::int, 0)));
  sh := greatest(1, least(steps, coalesce((r->>'shown')::int, 1)));
  rv := coalesce(r->'rv', '[]'::jsonb);
  if p_action = 'next' then
    if r->>'view' = 'overview' then null;                     -- aus der Übersicht zurück zur aktuellen Geschichte
    elsif sh < steps then sh := sh + 1;
    elsif st < n - 1 then st := st + 1; sh := greatest(1, coalesce((rv->>st)::int, 0));
    else fin := true; end if;
  elsif p_action = 'prev' then
    if r->>'view' = 'overview' then null;
    elsif sh > 1 then sh := sh - 1;
    elsif st > 0 then st := st - 1; sh := greatest(1, coalesce((rv->>st)::int, 1)); end if;
  elsif p_action = 'all' then sh := steps;
  elsif p_action = 'nextStory' then
    if st < n - 1 then st := st + 1; sh := greatest(1, coalesce((rv->>st)::int, 0)); else fin := true; end if;
  elsif p_action = 'prevStory' then
    if st > 0 then st := st - 1; sh := greatest(1, coalesce((rv->>st)::int, 0)); end if;
  elsif p_action = 'story' then
    st := greatest(0, least(n - 1, coalesce(p_story, st))); sh := greatest(1, coalesce((rv->>st)::int, 0));
  elsif p_action = 'overview' then view := 'overview';
  elsif p_action = 'auto' then
    return jsonb_set(s, '{reveal}', r || jsonb_build_object('auto', not coalesce((r->>'auto')::boolean, false), 'next', now_ms + 1800, 'view', 'story'));
  else
    raise exception 'Unbekannte Aktion.';
  end if;
  if jsonb_array_length(rv) > st then
    rv := jsonb_set(rv, array[st::text], to_jsonb(greatest(coalesce((rv->>st)::int, 0), sh)));
  end if;
  r := r || jsonb_build_object('story', st, 'shown', sh, 'rv', rv, 'view', view, 'at', now_ms);
  if view = 'overview' or fin then r := r || jsonb_build_object('auto', false); end if;
  s := jsonb_set(s, '{reveal}', r);
  if fin then s := s || jsonb_build_object('_end', true); end if;
  return s;
end $$;

-- Zeitgesteuerte Übergänge. Muss unter Zeilensperre des Raums laufen; liefert den neuen State.
create or replace function private.tel_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ph text; now_ms bigint; dl bigint; guard int := 0; r jsonb; n int; steps int; nxt bigint;
begin
  loop
    guard := guard + 1; exit when guard > 25;
    ph := s->>'phase'; now_ms := private.tel_ms();
    if ph in ('write', 'draw', 'describe') then
      dl := (s->>'deadline')::bigint;
      -- Alle aktiven Spieler fertig → sofort weiter
      if private.tel_all_done(p_room, s) then s := private.tel_finalize(p_room, s); continue; end if;
      if dl is not null and now_ms >= dl + 2500 then s := private.tel_finalize(p_room, s); continue; end if;
      exit;
    elsif ph = 'reveal' then
      r := coalesce(s->'reveal', '{}'::jsonb);
      if coalesce((r->>'auto')::boolean, false) and (r->>'next') is not null and now_ms >= (r->>'next')::bigint then
        n := jsonb_array_length(coalesce(s->'order', '[]'::jsonb)); steps := coalesce((s->>'steps')::int, 1);
        if coalesce((r->>'story')::int, 0) >= n - 1 and coalesce((r->>'shown')::int, 1) >= steps then
          s := private.tel_after_reveal(p_room, s);     -- automatisch durchgelaufen → jeder schaut selbst weiter
          continue;
        else
          s := private.tel_reveal_apply(s, 'next', null);
          r := s->'reveal';
          -- Zeichnungen (ungerade Schritte) länger zeigen; nach einer fertigen Geschichte kurz durchatmen
          nxt := now_ms + case when ((r->>'shown')::int - 1) % 2 = 1 then 7000 else 4500 end
                        + case when (r->>'shown')::int >= steps then 2500 else 0 end;
          s := jsonb_set(s, '{reveal}', r || jsonb_build_object('auto', true, 'next', nxt));
        end if;
      end if;
      exit;
    elsif ph = 'vote' then
      if private.tel_all_voted(p_room, s) then s := private.tel_close_vote(p_room, s); continue; end if;
      exit;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

-- ── Öffentliche RPCs ─────────────────────────────────────────────────────────
create or replace function public.tel_create(p_player_id text, p_player_name text, p_avatar text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0; v_name text := left(coalesce(nullif(trim(p_player_name), ''), 'Host'), 24);
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  -- Aufräumen: verwaiste Räume (6 h ohne Änderung, niemand mehr da)
  delete from public.game_rooms g where g.game = 'stille-post' and g.updated_at < pg_catalog.now() - interval '6 hours'
    and not exists (select 1 from public.game_room_members m where m.room_id = g.id and m.last_seen > pg_catalog.now() - interval '10 minutes');
  loop
    tries := tries + 1; v_code := public.game_room_code();
    begin
      insert into public.game_rooms(code, game, host_player_id, max_players, state)
      values (v_code, 'stille-post', p_player_id, 20, jsonb_build_object('v', 1, 'phase', 'lobby', 'step', 0, 'steps', 0,
        'settings', private.tel_settings(p_settings),
        'profiles', jsonb_build_object(p_player_id, jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80))),
        'ready', '{}'::jsonb, 'order', '[]'::jsonb, 'done', '{}'::jsonb, 'kicked', '[]'::jsonb))
      returning id into rid;
      exit;
    exception when unique_violation then if tries > 12 then raise; end if;
    end;
  end loop;
  insert into public.game_room_members(room_id, player_id, player_name, is_host, member_token, avatar)
  values (rid, p_player_id, v_name, true, p_member_token, nullif(left(coalesce(p_avatar, ''), 80), ''));
  return query select rid, v_code;
end $$;

-- status: 'player' | 'spectator'. Neue Spieler nur in Lobby/Endstand; Mitspieler der laufenden Partie
-- dürfen jederzeit zurück (auch nach „Verlassen“ – ihr Platz in der Reihenfolge bleibt).
create or replace function public.tel_join(p_code text, p_player_id text, p_player_name text, p_avatar text, p_member_token uuid)
returns table(room_id uuid, room_code text, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; n int; v_name text; s jsonb; ph text; in_game boolean;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name), ''), 'Gast'), 24);
  select * into r from public.game_rooms where code = upper(trim(p_code)) and game = 'stille-post' for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  s := r.state; ph := coalesce(s->>'phase', 'lobby');
  in_game := coalesce(s->'order', '[]'::jsonb) ? p_player_id;
  if coalesce(s->'kicked', '[]'::jsonb) ? p_player_id then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.game_room_members gm where gm.room_id = r.id and gm.player_id = p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then
      if p_player_id like 'u:%' or p_player_id like 'account:%' then
        raise exception 'Bitte tritt mit deinem angemeldeten Konto erneut bei.';
      end if;
      if m.last_seen > pg_catalog.now() - interval '30 seconds' then
        raise exception 'Du bist mit diesem Konto schon im Raum (anderes Gerät oder Tab).';
      end if;
      update public.game_room_members gm set member_token = p_member_token where gm.room_id = r.id and gm.player_id = p_player_id;
    end if;
    update public.game_room_members gm set player_name = v_name, last_seen = pg_catalog.now(),
      avatar = nullif(left(coalesce(p_avatar, ''), 80), '') where gm.room_id = r.id and gm.player_id = p_player_id;
  else
    if ph not in ('lobby', 'finished') and not in_game then
      raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.';
    end if;
    select count(*) into n from public.game_room_members gm where gm.room_id = r.id;
    if n >= r.max_players then raise exception 'Der Raum ist voll (max. 20 Spieler).'; end if;
    insert into public.game_room_members(room_id, player_id, player_name, member_token, avatar)
    values (r.id, p_player_id, v_name, p_member_token, nullif(left(coalesce(p_avatar, ''), 80), ''));
  end if;
  s := jsonb_set(s, array['profiles', p_player_id], jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80)), true);
  perform private.tel_write(r.id, s);
  return query select r.id, r.code, case when ph in ('lobby', 'finished') or in_game then 'player' else 'spectator' end;
end $$;

-- Heartbeat + zeitgesteuerte Übergänge. Liefert die Serverzeit (Uhrenabgleich).
create or replace function public.tel_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := private.tel_advance(p_room_id, r.state);
  if s is distinct from r.state then perform private.tel_write(p_room_id, s); end if;
  perform private.tel_fix_host(p_room_id);
  return jsonb_build_object('now', private.tel_ms());
end $$;

create or replace function public.tel_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  delete from public.game_room_members where room_id = p_room_id and player_id = p_player_id;
  if not exists (select 1 from public.game_room_members where room_id = p_room_id) then
    delete from public.game_rooms where id = p_room_id; return;
  end if;
  s := r.state #- array['ready', p_player_id];
  s := private.tel_advance(p_room_id, s);    -- z. B. warten jetzt alle nur noch auf den Gehenden
  perform private.tel_write(p_room_id, s);
  if r.host_player_id = p_player_id then
    update public.game_room_members set is_host = false where room_id = p_room_id;
    perform private.tel_fix_host(p_room_id);
  end if;
end $$;

create or replace function public.tel_ready(p_room_id uuid, p_player_id text, p_member_token uuid, p_ready boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' not in ('lobby', 'finished') then return; end if;
  perform private.tel_write(p_room_id, jsonb_set(r.state, array['ready', p_player_id], to_jsonb(coalesce(p_ready, false)), true));
end $$;

create or replace function public.tel_configure(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'finished') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  perform private.tel_write(p_room_id, jsonb_set(r.state, '{settings}', private.tel_settings(p_settings, r.state->'settings')));
end $$;

create or replace function public.tel_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id = p_room_id and player_id = p_target;
  s := r.state #- array['ready', p_target];
  s := jsonb_set(s, '{kicked}', coalesce(s->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  s := private.tel_advance(p_room_id, s);
  perform private.tel_write(p_room_id, s);
end $$;

-- Partie starten (aus Lobby oder Endstand): Reihenfolge mischen, Schrittzahl festlegen, Startsatz-Phase
create or replace function public.tel_start(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; act text[]; ord jsonb; n int; st int; steps int;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'finished') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.tel_active(p_room_id, 30);
  n := coalesce(array_length(act, 1), 0);
  if n < 3 then raise exception 'Mindestens 3 Spieler nötig.'; end if;
  if n > 20 then raise exception 'Höchstens 20 Spieler.'; end if;
  select jsonb_agg(x order by random()) into ord from unnest(act) x;
  st := coalesce((r.state#>>'{settings,steps}')::int, 0);
  steps := case when st = 0 then n else least(n, st) end;
  delete from private.tel_entries where room_id = p_room_id;
  delete from private.tel_votes where room_id = p_room_id;
  s := (r.state - 'reveal' - 'result' - 'voted' - '_end') || jsonb_build_object('order', ord, 'steps', steps, 'ready', '{}'::jsonb,
    'round', coalesce((r.state->>'round')::int, 0) + 1);
  s := private.tel_open_step(s, 0);
  -- 3 s Countdown vor dem ersten Schritt
  s := s || jsonb_build_object('startAt', (s->>'phaseStart')::bigint + 3000,
    'deadline', case when s->>'deadline' is null then null else (s->>'deadline')::bigint + 3000 end);
  perform private.tel_write(p_room_id, s);
end $$;

create or replace function public.tel_to_lobby(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' <> 'finished' then return; end if;
  perform private.tel_write(p_room_id, r.state || jsonb_build_object('phase', 'lobby', 'ready', '{}'::jsonb));
end $$;

-- Aktueller Auftrag des Spielers + ausschließlich der letzte gültige Beitrag seiner Geschichte
create or replace function public.tel_get_task(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; k int; ord jsonb; n int; pos int; v_story int; kind text;
  prev private.tel_entries; mine private.tel_entries; res jsonb; rephrase boolean := false;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') then return jsonb_build_object('phase', s->>'phase'); end if;
  k := (s->>'step')::int; ord := coalesce(s->'order', '[]'::jsonb); n := jsonb_array_length(ord);
  pos := private.tel_pos(ord, p_player_id);
  if pos is null or n = 0 then return jsonb_build_object('phase', s->>'phase', 'step', k, 'spectator', true); end if;
  v_story := private.tel_story_for(pos, k, n);
  kind := private.tel_kind(k);
  select * into mine from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step = k;
  res := jsonb_build_object('phase', s->>'phase', 'step', k, 'story', v_story, 'kind', kind,
    'submitted', mine.room_id is not null and mine.status <> 'draft');
  if mine.room_id is not null and mine.status = 'draft' then
    res := res || jsonb_build_object('draft', case when mine.kind = 'text' then to_jsonb(mine.body) else mine.drawing end);
  end if;
  if k > 0 then
    if kind = 'draw' then
      select * into prev from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step < k
        and e.kind = 'text' and e.status in ('done', 'filler') order by e.step desc limit 1;
    else
      select * into prev from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step < k
        and e.kind = 'drawing' and e.status = 'done' order by e.step desc limit 1;
      if prev.room_id is null then
        rephrase := true;
        select * into prev from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step < k
          and e.kind = 'text' and e.status in ('done', 'filler') order by e.step desc limit 1;
      end if;
    end if;
    res := res || jsonb_build_object('prompt', jsonb_build_object('kind', prev.kind, 'text', prev.body, 'drawing', prev.drawing, 'rephrase', rephrase));
  end if;
  return res;
end $$;

-- Beitrag speichern (p_final=false: Entwurf, jederzeit überschreibbar) oder endgültig abgeben (p_final=true).
-- result: done | saved | already (schon abgegeben) | closed (Schritt schon vorbei)
create or replace function public.tel_submit(p_room_id uuid, p_player_id text, p_member_token uuid, p_step int,
  p_text text default null, p_drawing jsonb default null, p_final boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; k int; ord jsonb; n int; pos int; v_story int; kind text; e private.tel_entries;
  txt text; nm text; drw jsonb := null; v_status text;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') or (s->>'step')::int is distinct from p_step then
    return jsonb_build_object('result', 'closed');
  end if;
  k := p_step; ord := coalesce(s->'order', '[]'::jsonb); n := jsonb_array_length(ord);
  pos := private.tel_pos(ord, p_player_id);
  if pos is null then raise exception 'Du spielst in dieser Partie nicht mit.'; end if;
  v_story := private.tel_story_for(pos, k, n);
  kind := case when k % 2 = 1 then 'drawing' else 'text' end;
  select * into e from private.tel_entries where room_id = p_room_id and story = v_story and step = k for update;
  if e.room_id is not null and e.status <> 'draft' then return jsonb_build_object('result', 'already'); end if;
  if kind = 'text' then
    txt := left(trim(pg_catalog.regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 200);
    if p_final and txt = '' then raise exception 'Schreib zuerst einen Satz.'; end if;
  else
    drw := coalesce(p_drawing, '{"ops":[]}'::jsonb);
    if jsonb_typeof(drw) <> 'object' or jsonb_typeof(drw->'ops') is distinct from 'array' then raise exception 'Ungültige Zeichnung.'; end if;
    if char_length(drw::text) > 450000 or jsonb_array_length(drw->'ops') > 4000 then raise exception 'Die Zeichnung ist zu groß.'; end if;
    if exists (select 1 from jsonb_array_elements(drw->'ops') o where jsonb_typeof(o) <> 'object' or coalesce(o->>'k', '') not in ('s', 'f', 'c')) then
      raise exception 'Ungültige Zeichnung.';
    end if;
    drw := jsonb_build_object('v', 1, 'ops', drw->'ops');
    if p_final and jsonb_array_length(drw->'ops') = 0 then raise exception 'Zeichne zuerst etwas.'; end if;
  end if;
  nm := left(coalesce(s#>>array['profiles', p_player_id, 'n'], 'Spieler'), 24);
  v_status := case when p_final then 'done' else 'draft' end;
  insert into private.tel_entries(room_id, story, step, author, author_name, kind, body, drawing, status, submitted_at)
  values (p_room_id, v_story, k, p_player_id, nm, case when kind = 'text' then 'text' else 'drawing' end,
          case when kind = 'text' then txt end, drw, v_status, case when p_final then pg_catalog.clock_timestamp() end)
  on conflict (room_id, story, step) do update set author = excluded.author, author_name = excluded.author_name,
    body = excluded.body, drawing = excluded.drawing, status = excluded.status, submitted_at = excluded.submitted_at,
    updated_at = pg_catalog.clock_timestamp();
  if p_final then
    s := jsonb_set(s, array['done', p_player_id], 'true'::jsonb, true);
    s := private.tel_advance(p_room_id, s);
    perform private.tel_write(p_room_id, s);
    return jsonb_build_object('result', 'done');
  end if;
  return jsonb_build_object('result', 'saved');
end $$;

-- „Fertig“ zurücknehmen (wie bei Gartic Phone „Bearbeiten“): solange der Schritt läuft und noch nicht alle fertig sind
-- (dann ist die Phase schon weiter), wird die eigene Abgabe wieder zum Entwurf. Kurz vor Ablauf (< 1,5 s) nicht mehr,
-- damit der Client noch automatisch abgeben kann.
create or replace function public.tel_unsubmit(p_room_id uuid, p_player_id text, p_member_token uuid, p_step int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; ord jsonb; n int; pos int; v_story int; e private.tel_entries;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') or (s->>'step')::int is distinct from p_step then
    return jsonb_build_object('result', 'closed');
  end if;
  if (s->>'deadline') is not null and private.tel_ms() >= (s->>'deadline')::bigint - 1500 then
    return jsonb_build_object('result', 'late');
  end if;
  ord := coalesce(s->'order', '[]'::jsonb); n := jsonb_array_length(ord);
  pos := private.tel_pos(ord, p_player_id);
  if pos is null then raise exception 'Du spielst in dieser Partie nicht mit.'; end if;
  v_story := private.tel_story_for(pos, p_step, n);
  update private.tel_entries set status = 'draft', submitted_at = null, updated_at = pg_catalog.clock_timestamp()
    where room_id = p_room_id and story = v_story and step = p_step and author = p_player_id and status = 'done'
    returning * into e;
  if e.room_id is null then return jsonb_build_object('result', 'none'); end if;
  s := s #- array['done', p_player_id];
  perform private.tel_write(p_room_id, s);
  return jsonb_build_object('result', 'reopened', 'text', e.body, 'drawing', e.drawing);
end $$;
revoke execute on function public.tel_unsubmit(uuid, text, uuid, int) from public;
grant execute on function public.tel_unsubmit(uuid, text, uuid, int) to anon, authenticated;

-- Host, nur ohne Zeitlimit: Frist setzen – alle, die noch nicht fertig sind, haben 30 s, dann wird automatisch abgegeben.
-- Mit Zeitlimit gibt es das nicht: niemand soll den anderen Zeit wegnehmen können.
create or replace function public.tel_force(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; now_ms bigint := private.tel_ms(); target bigint;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') then return; end if;
  if not coalesce((s#>>'{settings,noTimer}')::boolean, false) then
    raise exception 'Mit Zeitlimit endet die Runde von selbst – sobald alle fertig sind oder die Zeit abläuft.';
  end if;
  target := now_ms + 30000;
  if (s->>'deadline') is not null and (s->>'deadline')::bigint <= target then return; end if;
  s := (s - 'startAt') || jsonb_build_object('deadline', target, 'forced', true);
  perform private.tel_write(p_room_id, s);
end $$;

-- Präsentationsmodus: Host blättert die gemeinsame Auflösung weiter/zurück (alle sehen denselben Stand)
create or replace function public.tel_reveal(p_room_id uuid, p_player_id text, p_member_token uuid, p_action text, p_story int default null) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  s := r.state;
  if s->>'phase' <> 'reveal' then raise exception 'Gerade läuft keine Auflösung.'; end if;
  -- Nur im Präsentationsmodus, und nur weiter/zurück. Nach dem letzten Beitrag schaut sich jeder die Geschichten selbst an.
  if not coalesce((s#>>'{settings,present}')::boolean, false) then raise exception 'Die Auflösung läuft automatisch.'; end if;
  if p_action not in ('next', 'prev') then raise exception 'Nur weiter oder zurück möglich.'; end if;
  s := private.tel_reveal_apply(s, p_action, null);
  if s ? '_end' then s := private.tel_after_reveal(p_room_id, s - '_end'); end if;
  perform private.tel_write(p_room_id, s);
end $$;

-- Eine Geschichte (ab Schritt p_from) – erst ab der Auflösung und nur so weit, wie schon enthüllt
create or replace function public.tel_get_story(p_room_id uuid, p_player_id text, p_member_token uuid, p_story int, p_from int default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; lim int; ph text;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  s := r.state; ph := s->>'phase';
  if ph not in ('reveal', 'vote', 'finished') then raise exception 'Die Geschichten werden erst bei der Auflösung gezeigt.'; end if;
  if p_story is null or p_story < 0 or p_story >= jsonb_array_length(coalesce(s->'order', '[]'::jsonb)) then raise exception 'Unbekannte Geschichte.'; end if;
  lim := case when ph = 'reveal' then coalesce((s#>>array['reveal', 'rv', p_story::text])::int, 0) else coalesce((s->>'steps')::int, 0) end;
  return jsonb_build_object('story', p_story, 'upto', lim, 'entries', coalesce((
    select jsonb_agg(jsonb_build_object('step', e.step, 'author', e.author, 'name', e.author_name, 'kind', e.kind,
      'text', e.body, 'drawing', e.drawing, 'status', e.status, 'auto', e.auto, 'at', e.submitted_at) order by e.step)
    from private.tel_entries e where e.room_id = p_room_id and e.story = p_story and e.step >= greatest(0, coalesce(p_from, 0))
      and e.step < lim and e.status <> 'draft'), '[]'::jsonb));
end $$;

-- Lieblingsgeschichte wählen (eine Stimme, bis zum Ende änderbar, nicht die eigene)
create or replace function public.tel_vote(p_room_id uuid, p_player_id text, p_member_token uuid, p_story int) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; ord jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := r.state; ord := coalesce(s->'order', '[]'::jsonb);
  if s->>'phase' <> 'vote' then raise exception 'Gerade läuft keine Abstimmung.'; end if;
  if not ord ? p_player_id then raise exception 'Nur Mitspieler können abstimmen.'; end if;
  if p_story is null or p_story < 0 or p_story >= jsonb_array_length(ord) then raise exception 'Unbekannte Geschichte.'; end if;
  if ord->>p_story = p_player_id then raise exception 'Deine eigene Geschichte kannst du nicht wählen.'; end if;
  insert into private.tel_votes(room_id, voter, story) values (p_room_id, p_player_id, p_story)
    on conflict (room_id, voter) do update set story = excluded.story, created_at = pg_catalog.clock_timestamp();
  s := jsonb_set(s, array['voted', p_player_id], 'true'::jsonb, true);
  s := private.tel_advance(p_room_id, s);
  perform private.tel_write(p_room_id, s);
end $$;

create or replace function public.tel_end_vote(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' <> 'vote' then return; end if;
  perform private.tel_write(p_room_id, private.tel_close_vote(p_room_id, r.state));
end $$;

-- Eigene Stimme (für die Anzeige nach Neuladen)
create or replace function public.tel_my_vote(p_room_id uuid, p_player_id text, p_member_token uuid) returns int
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  return (select v.story from private.tel_votes v where v.room_id = p_room_id and v.voter = p_player_id);
end $$;

-- Kurzfassung aller Geschichten (Übersicht, Abstimmung, Endstand): erster und letzter Satz, ohne Zeichnungen.
-- Während der Auflösung nur, soweit schon enthüllt.
create or replace function public.tel_story_heads(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; ph text; n int; steps int;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  s := r.state; ph := s->>'phase';
  if ph not in ('reveal', 'vote', 'finished') then raise exception 'Die Geschichten werden erst bei der Auflösung gezeigt.'; end if;
  n := jsonb_array_length(coalesce(s->'order', '[]'::jsonb)); steps := coalesce((s->>'steps')::int, 0);
  return coalesce((select jsonb_agg(jsonb_build_object('story', x.g, 'owner', s->'order'->>x.g, 'upto', x.lim,
      'first', (select e.body from private.tel_entries e where e.room_id = p_room_id and e.story = x.g and e.step = 0 and x.lim > 0),
      'last', (select jsonb_build_object('step', e.step, 'text', e.body, 'name', e.author_name) from private.tel_entries e
               where e.room_id = p_room_id and e.story = x.g and e.step > 0 and e.step < x.lim and e.kind = 'text' and e.status = 'done'
               order by e.step desc limit 1),
      'drawings', (select count(*) from private.tel_entries e where e.room_id = p_room_id and e.story = x.g and e.step < x.lim and e.kind = 'drawing' and e.status = 'done'),
      'skipped', (select count(*) from private.tel_entries e where e.room_id = p_room_id and e.story = x.g and e.step < x.lim and e.status = 'skipped'))
    order by x.g)
    from (select g, case when ph = 'reveal' then coalesce((s#>>array['reveal', 'rv', g::text])::int, 0) else steps end lim
          from generate_series(0, n - 1) g) x), '[]'::jsonb);
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function
  private.tel_guard_room(), private.tel_guard_member(), private.tel_ms(), private.tel_int(jsonb, int), private.tel_bool(jsonb, boolean),
  private.tel_settings(jsonb, jsonb), private.tel_member(uuid, text, uuid), private.tel_room_ro(uuid, text, uuid),
  private.tel_write(uuid, jsonb), private.tel_is_active(uuid, text, int), private.tel_active(uuid, int), private.tel_fix_host(uuid),
  private.tel_need_host(public.game_rooms, text), private.tel_kind(int), private.tel_pos(jsonb, text), private.tel_story_for(int, int, int),
  private.tel_filler(), private.tel_open_step(jsonb, int), private.tel_all_done(uuid, jsonb), private.tel_all_voted(uuid, jsonb),
  private.tel_after_reveal(uuid, jsonb), private.tel_close_vote(uuid, jsonb), private.tel_finalize(uuid, jsonb),
  private.tel_reveal_apply(jsonb, text, int), private.tel_advance(uuid, jsonb)
  from public, anon, authenticated;
revoke execute on function
  public.tel_create(text, text, text, uuid, jsonb), public.tel_join(text, text, text, text, uuid), public.tel_sync(uuid, text, uuid),
  public.tel_leave(uuid, text, uuid), public.tel_ready(uuid, text, uuid, boolean), public.tel_configure(uuid, text, uuid, jsonb),
  public.tel_kick(uuid, text, uuid, text), public.tel_start(uuid, text, uuid), public.tel_to_lobby(uuid, text, uuid),
  public.tel_get_task(uuid, text, uuid), public.tel_submit(uuid, text, uuid, int, text, jsonb, boolean), public.tel_force(uuid, text, uuid),
  public.tel_reveal(uuid, text, uuid, text, int), public.tel_get_story(uuid, text, uuid, int, int), public.tel_vote(uuid, text, uuid, int),
  public.tel_end_vote(uuid, text, uuid), public.tel_my_vote(uuid, text, uuid), public.tel_story_heads(uuid, text, uuid)
  from public;
grant execute on function
  public.tel_create(text, text, text, uuid, jsonb), public.tel_join(text, text, text, text, uuid), public.tel_sync(uuid, text, uuid),
  public.tel_leave(uuid, text, uuid), public.tel_ready(uuid, text, uuid, boolean), public.tel_configure(uuid, text, uuid, jsonb),
  public.tel_kick(uuid, text, uuid, text), public.tel_start(uuid, text, uuid), public.tel_to_lobby(uuid, text, uuid),
  public.tel_get_task(uuid, text, uuid), public.tel_submit(uuid, text, uuid, int, text, jsonb, boolean), public.tel_force(uuid, text, uuid),
  public.tel_reveal(uuid, text, uuid, text, int), public.tel_get_story(uuid, text, uuid, int, int), public.tel_vote(uuid, text, uuid, int),
  public.tel_end_vote(uuid, text, uuid), public.tel_my_vote(uuid, text, uuid), public.tel_story_heads(uuid, text, uuid)
  to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/65_blockboom.sql
-- #############################################################################

-- =============================================================================
-- BLOCK BOOM – Block-Puzzle 8×8 mit serverseitig nachgerechneten Punktzahlen
-- =============================================================================
-- Ablauf (Details: PROJEKT_DOKUMENTATION.md → „Block Boom“):
--   • Der Server vergibt je Spieler den Seed der nächsten Partie (blockboom_players.next_seed /
--     next_game_id). Der Client kennt ihn vorab und kann eine neue Partie sofort (auch offline) starten.
--   • Der Client schickt nur Züge (smallint: Slot*64 + Zeile*8 + Spalte). private.blockboom_run
--     spielt sie mit denselben Regeln wie games/blockboom/logic.js nach: Blockfolge, Platzierung,
--     Linien, Combo, Punkte, Game Over. Eine Punktzahl kann der Client nicht senden.
--   • Version = Anzahl angewendeter Züge. blockboom_sync ist idempotent: doppelte oder verspätete
--     Anfragen mit bereits bekannten Zügen ändern nichts. Abweichende Zugfolgen (zweites Gerät)
--     werden nicht überschrieben, sondern als Konflikt mit dem Serverstand beantwortet.
--   • Nur bestätigte Züge zählen für Rekorde und Bestenlisten (Global, Freunde, Woche, Monat).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   private.blockboom_shapes    Formen (IDs, Bitmasken, Gewichte je Schwierigkeitsstufe)
--   public.blockboom_players    je Account: Rekord, Seed/ID der nächsten Partie
--   public.blockboom_games      aktive + abgeschlossene Partien inkl. Zugliste und geprüftem Zustand
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

-- ── Formen (müssen exakt zu SHAPES in games/blockboom/logic.js passen) ───────────
-- mask: Bit (Zeile*8 + Spalte) bei Ursprung (0,0). weights[1..5] = Gewicht in Stufe 0..4.
create table if not exists private.blockboom_shapes (
  id      smallint primary key,
  key     text not null unique,
  w       smallint not null check (w between 1 and 8),
  h       smallint not null check (h between 1 and 8),
  cells   smallint not null check (cells between 1 and 64),
  mask    bigint not null,
  cls     text not null,
  weights integer[] not null check (array_length(weights, 1) = 5)
);
revoke all on table private.blockboom_shapes from public, anon, authenticated;

insert into private.blockboom_shapes (id, key, w, h, cells, mask, cls, weights) values
  (0, 'dot', 1, 1, 1, 1, 'tiny', array[12,10,9,8,7]),
  (1, 'i2h', 2, 1, 2, 3, 'tiny', array[12,10,9,8,7]),
  (2, 'i2v', 1, 2, 2, 257, 'tiny', array[12,10,9,8,7]),
  (3, 'i3h', 3, 1, 3, 7, 'small', array[11,10,9,8,8]),
  (4, 'i3v', 1, 3, 3, 65793, 'small', array[11,10,9,8,8]),
  (5, 'c3a', 2, 2, 3, 259, 'small', array[11,10,9,8,8]),
  (6, 'c3b', 2, 2, 3, 515, 'small', array[11,10,9,8,8]),
  (7, 'c3c', 2, 2, 3, 769, 'small', array[11,10,9,8,8]),
  (8, 'c3d', 2, 2, 3, 770, 'small', array[11,10,9,8,8]),
  (9, 'i4h', 4, 1, 4, 15, 'medium', array[7,7,8,8,8]),
  (10, 'i4v', 1, 4, 4, 16843009, 'medium', array[7,7,8,8,8]),
  (11, 'o2', 2, 2, 4, 771, 'medium', array[7,7,8,8,8]),
  (12, 'l4a', 2, 3, 4, 196865, 'medium', array[7,7,8,8,8]),
  (13, 'l4b', 3, 2, 4, 263, 'medium', array[7,7,8,8,8]),
  (14, 'l4c', 2, 3, 4, 131587, 'medium', array[7,7,8,8,8]),
  (15, 'l4d', 3, 2, 4, 1796, 'medium', array[7,7,8,8,8]),
  (16, 'j4a', 2, 3, 4, 197122, 'medium', array[7,7,8,8,8]),
  (17, 'j4b', 3, 2, 4, 1793, 'medium', array[7,7,8,8,8]),
  (18, 'j4c', 2, 3, 4, 65795, 'medium', array[7,7,8,8,8]),
  (19, 'j4d', 3, 2, 4, 1031, 'medium', array[7,7,8,8,8]),
  (20, 't4a', 3, 2, 4, 519, 'medium', array[7,7,8,8,8]),
  (21, 't4b', 3, 2, 4, 1794, 'medium', array[7,7,8,8,8]),
  (22, 't4c', 2, 3, 4, 66305, 'medium', array[7,7,8,8,8]),
  (23, 't4d', 2, 3, 4, 131842, 'medium', array[7,7,8,8,8]),
  (24, 's4h', 3, 2, 4, 774, 'twist', array[3,4,5,6,6]),
  (25, 's4v', 2, 3, 4, 131841, 'twist', array[3,4,5,6,6]),
  (26, 'z4h', 3, 2, 4, 1539, 'twist', array[3,4,5,6,6]),
  (27, 'z4v', 2, 3, 4, 66306, 'twist', array[3,4,5,6,6]),
  (28, 'i5h', 5, 1, 5, 31, 'large', array[4,5,6,6,7]),
  (29, 'i5v', 1, 5, 5, 4311810305, 'large', array[4,5,6,6,7]),
  (30, 'c5a', 3, 3, 5, 65799, 'large', array[4,5,6,6,7]),
  (31, 'c5b', 3, 3, 5, 263175, 'large', array[4,5,6,6,7]),
  (32, 'c5c', 3, 3, 5, 459009, 'large', array[4,5,6,6,7]),
  (33, 'c5d', 3, 3, 5, 459780, 'large', array[4,5,6,6,7]),
  (34, 'r6h', 3, 2, 6, 1799, 'huge', array[2,3,4,5,6]),
  (35, 'r6v', 2, 3, 6, 197379, 'huge', array[2,3,4,5,6]),
  (36, 'o3', 3, 3, 9, 460551, 'huge', array[2,3,4,5,6])
on conflict (id) do update set
  key = excluded.key, w = excluded.w, h = excluded.h, cells = excluded.cells,
  mask = excluded.mask, cls = excluded.cls, weights = excluded.weights;
delete from private.blockboom_shapes where id > 36;

-- ── Hilfsfunktionen der Engine ─────────────────────────────────────────────────
create or replace function private.blockboom_new_seed()
returns bigint language sql volatile set search_path = '' as $$
  select 1 + pg_catalog.floor(pg_catalog.random() * 2147483646)::bigint
$$;

-- Passt eine Form (Bitmaske am Ursprung) irgendwo auf das Feld?
create or replace function private.blockboom_fits(p_board bigint, p_mask bigint, p_w integer, p_h integer)
returns boolean language plpgsql immutable set search_path = '' as $$
declare r integer; c integer;
begin
  for r in 0 .. 8 - p_h loop
    for c in 0 .. 8 - p_w loop
      if ((p_mask << (r * 8 + c)) & p_board) = 0 then return true; end if;
    end loop;
  end loop;
  return false;
end $$;

-- Spielt Züge ab (p_state = null → neue Partie aus p_seed). Ergebnis: geprüfter Zustand als jsonb.
-- Ungültiger Zug → Ausnahme „blockboom: …“. Regeln identisch zu games/blockboom/logic.js:
--   Platzierung 1 Punkt je Quadrat; Linien 10·n² × Combo-Stufe; Combo +1 je Löschung (max. 8),
--   zurück auf 0 nach 3 Zügen ohne Löschung; leeres Feld nach Löschung +300.
--   Neue Dreiergruppe: gewichtete Auswahl je Stufe (Punkte ≥ 1500/4000/8000/15000), Wiederholung →
--   einmal neu ziehen, Stufe 0–1 mind. 2 passende Formen (ab Versuch 8: eine), nach 16 Versuchen
--   ersetzt eine zufällige passende Form Platz 1.
create or replace function private.blockboom_run(p_seed bigint, p_state jsonb, p_moves smallint[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  c_m constant bigint := 2147483647;
  v_mask bigint[]; v_w integer[]; v_h integer[]; v_n integer[]; v_wt integer[];
  v_tot integer[] := array[0, 0, 0, 0, 0];
  v_k integer;
  v_board bigint; v_hand integer[]; v_last integer[]; v_rng bigint;
  v_score integer; v_combo integer; v_streak integer; v_lines integer; v_maxc integer;
  v_perf integer; v_placed integer; v_moves integer; v_over boolean;
  v_i integer := 0;
  v_total integer := coalesce(pg_catalog.array_length(p_moves, 1), 0);
  v_m integer; v_slot integer; v_pos integer; v_row integer; v_col integer; v_id integer;
  v_pm bigint; v_clear bigint; v_cnt integer; v_rm bigint; v_cm bigint; v_mult integer; v_pts integer;
  v_level integer; v_need integer; v_att integer; v_new integer[]; v_fit integer; v_ok boolean;
  v_r integer; v_acc integer; v_list integer[]; v_any boolean; v_x integer; v_y integer; v_s integer;
begin
  select pg_catalog.array_agg(s.mask order by s.id), pg_catalog.array_agg(s.w::integer order by s.id),
         pg_catalog.array_agg(s.h::integer order by s.id), pg_catalog.array_agg(s.cells::integer order by s.id)
    into v_mask, v_w, v_h, v_n
    from private.blockboom_shapes s;
  v_k := pg_catalog.array_length(v_mask, 1);
  select pg_catalog.array_agg(s.weights[l + 1] order by l, s.id) into v_wt
    from private.blockboom_shapes s cross join pg_catalog.generate_series(0, 4) l;
  for v_x in 0 .. 4 loop
    v_acc := 0;
    for v_s in 1 .. v_k loop v_acc := v_acc + v_wt[v_x * v_k + v_s]; end loop;
    v_tot[v_x + 1] := v_acc;
  end loop;

  if p_state is null then
    v_rng := (abs(coalesce(p_seed, 0)) % 2147483646) + 1;
    v_board := 0; v_hand := array[-1, -1, -1]; v_last := '{}';
    v_score := 0; v_combo := 0; v_streak := 0; v_lines := 0; v_maxc := 0;
    v_perf := 0; v_placed := 0; v_moves := 0; v_over := false;
  else
    v_board := (p_state->>'board')::bigint;
    v_hand := array(select t.e::integer from pg_catalog.jsonb_array_elements_text(p_state->'hand') with ordinality t(e, i) order by t.i);
    v_last := array(select t.e::integer from pg_catalog.jsonb_array_elements_text(p_state->'lastSet') with ordinality t(e, i) order by t.i);
    v_rng := (p_state->>'rng')::bigint;
    v_score := (p_state->>'score')::integer; v_combo := (p_state->>'combo')::integer;
    v_streak := (p_state->>'streak')::integer; v_lines := (p_state->>'lines')::integer;
    v_maxc := (p_state->>'maxCombo')::integer; v_perf := (p_state->>'perfects')::integer;
    v_placed := (p_state->>'placed')::integer; v_moves := (p_state->>'moves')::integer;
    v_over := (p_state->>'over')::boolean;
  end if;

  loop
    -- Hand auffüllen + Game Over prüfen (nach jedem Zug und zu Beginn)
    if not v_over then
      if v_hand[1] < 0 and v_hand[2] < 0 and v_hand[3] < 0 then
        v_level := case when v_score >= 15000 then 4 when v_score >= 8000 then 3
                        when v_score >= 4000 then 2 when v_score >= 1500 then 1 else 0 end;
        v_need := case when v_level <= 1 then 2 else 1 end;
        v_ok := false;
        for v_att in 0 .. 15 loop
          v_new := '{}';
          for v_x in 1 .. 3 loop
            for v_y in 1 .. 2 loop
              v_rng := (v_rng * 48271) % c_m;
              v_r := ((v_rng - 1) * v_tot[v_level + 1]) / (c_m - 1);
              v_acc := 0; v_id := v_k - 1;
              for v_s in 0 .. v_k - 1 loop
                v_acc := v_acc + v_wt[v_level * v_k + v_s + 1];
                if v_r < v_acc then v_id := v_s; exit; end if;
              end loop;
              exit when v_y = 2 or not (v_id = any(v_last) or v_id = any(v_new));
            end loop;
            v_new := v_new || v_id;
          end loop;
          v_fit := 0;
          for v_x in 1 .. 3 loop
            if private.blockboom_fits(v_board, v_mask[v_new[v_x] + 1], v_w[v_new[v_x] + 1], v_h[v_new[v_x] + 1]) then
              v_fit := v_fit + 1;
            end if;
          end loop;
          if v_fit >= (case when v_att < 8 then v_need else 1 end) then v_ok := true; exit; end if;
        end loop;
        if not v_ok then
          v_list := '{}';
          for v_s in 0 .. v_k - 1 loop
            if private.blockboom_fits(v_board, v_mask[v_s + 1], v_w[v_s + 1], v_h[v_s + 1]) then v_list := v_list || v_s; end if;
          end loop;
          if coalesce(pg_catalog.array_length(v_list, 1), 0) > 0 then
            v_rng := (v_rng * 48271) % c_m;
            v_r := ((v_rng - 1) * pg_catalog.array_length(v_list, 1)) / (c_m - 1);
            v_new[1] := v_list[v_r + 1];
          end if;
        end if;
        v_last := v_new; v_hand := v_new;
      end if;
      v_any := false;
      for v_x in 1 .. 3 loop
        if v_hand[v_x] >= 0 and private.blockboom_fits(v_board, v_mask[v_hand[v_x] + 1], v_w[v_hand[v_x] + 1], v_h[v_hand[v_x] + 1]) then
          v_any := true; exit;
        end if;
      end loop;
      if not v_any then v_over := true; end if;
    end if;

    exit when v_i >= v_total;
    v_i := v_i + 1;
    v_m := p_moves[v_i];
    if v_over then raise exception 'blockboom: Zug % nach Spielende', v_i; end if;
    if v_m is null or v_m < 0 or v_m >= 192 then raise exception 'blockboom: Zug % hat ein ungültiges Format', v_i; end if;
    v_slot := v_m / 64; v_pos := v_m % 64; v_row := v_pos / 8; v_col := v_pos % 8;
    v_id := v_hand[v_slot + 1];
    if v_id < 0 then raise exception 'blockboom: Zug % nutzt einen leeren Platz', v_i; end if;
    if v_row + v_h[v_id + 1] > 8 or v_col + v_w[v_id + 1] > 8 then raise exception 'blockboom: Zug % liegt außerhalb', v_i; end if;
    v_pm := v_mask[v_id + 1] << v_pos;
    if (v_pm & v_board) <> 0 then raise exception 'blockboom: Zug % überdeckt belegte Felder', v_i; end if;
    v_board := v_board | v_pm;
    v_placed := v_placed + v_n[v_id + 1];

    v_clear := 0; v_cnt := 0;
    for v_x in 0 .. 7 loop
      v_rm := 255::bigint << (v_x * 8);
      if (v_board & v_rm) = v_rm then v_clear := v_clear | v_rm; v_cnt := v_cnt + 1; end if;
      v_cm := 72340172838076673::bigint << v_x;
      if (v_board & v_cm) = v_cm then v_clear := v_clear | v_cm; v_cnt := v_cnt + 1; end if;
    end loop;
    v_board := v_board & (~v_clear);

    if v_cnt > 0 then
      v_combo := least(v_combo + 1, 8); v_streak := 0; v_mult := v_combo;
    else
      v_streak := v_streak + 1;
      if v_streak >= 3 then v_combo := 0; end if;
      v_mult := 0;
    end if;
    if v_combo > v_maxc then v_maxc := v_combo; end if;
    v_pts := v_n[v_id + 1] + (case when v_cnt > 0 then 10 * v_cnt * v_cnt * v_mult else 0 end);
    if v_cnt > 0 and v_board = 0 then v_pts := v_pts + 300; v_perf := v_perf + 1; end if;
    v_lines := v_lines + v_cnt;
    v_score := v_score + v_pts;
    v_moves := v_moves + 1;
    v_hand[v_slot + 1] := -1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'v', 1, 'board', v_board::text, 'hand', pg_catalog.to_jsonb(v_hand), 'lastSet', pg_catalog.to_jsonb(v_last),
    'rng', v_rng, 'score', v_score, 'combo', v_combo, 'streak', v_streak, 'lines', v_lines,
    'maxCombo', v_maxc, 'perfects', v_perf, 'placed', v_placed, 'moves', v_moves, 'over', v_over);
end $$;

-- ── Tabellen ───────────────────────────────────────────────────────────────────
create table if not exists public.blockboom_players (
  user_id      uuid primary key references public.accounts(id) on delete cascade,
  best_score   integer not null default 0 check (best_score >= 0),
  best_at      timestamptz,
  best_game_id uuid,
  next_game_id uuid not null default pg_catalog.gen_random_uuid(),
  next_seed    bigint not null default private.blockboom_new_seed(),
  created_at   timestamptz not null default pg_catalog.now(),
  updated_at   timestamptz not null default pg_catalog.now()
);
create index if not exists blockboom_players_best_idx on public.blockboom_players (best_score desc, best_at);

create table if not exists public.blockboom_games (
  id         uuid primary key,
  user_id    uuid not null references public.accounts(id) on delete cascade,
  seed       bigint not null,
  rules      smallint not null default 1,
  status     text not null default 'active' check (status in ('active', 'over', 'abandoned')),
  version    integer not null default 0 check (version >= 0),
  moves      smallint[] not null default '{}',
  state      jsonb not null,
  score      integer not null default 0,
  lines      integer not null default 0,
  max_combo  smallint not null default 0,
  perfects   integer not null default 0,
  play_ms    bigint not null default 0,
  validated  boolean not null default true,      -- jede gespeicherte Zugfolge ist vom Server nachgerechnet
  forced     smallint not null default 0,        -- wie oft per Konfliktauflösung ersetzt
  started_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  score_at   timestamptz not null default pg_catalog.now(),   -- Zeitpunkt der letzten Punktänderung (Woche/Monat)
  ended_at   timestamptz
);
create unique index if not exists blockboom_games_one_active on public.blockboom_games (user_id) where status = 'active';
create index if not exists blockboom_games_user_idx on public.blockboom_games (user_id, updated_at desc);
create index if not exists blockboom_games_period_idx on public.blockboom_games (score_at, score desc) where version > 0;

alter table public.blockboom_players enable row level security;
alter table public.blockboom_games enable row level security;
revoke all on table public.blockboom_players from public, anon, authenticated;
revoke all on table public.blockboom_games from public, anon, authenticated;

-- ── JSON-Bausteine ─────────────────────────────────────────────────────────────
create or replace function private.blockboom_game_json(p_id uuid, p_with_moves boolean)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'seed', g.seed, 'status', g.status, 'version', g.version, 'score', g.score,
    'lines', g.lines, 'max_combo', g.max_combo, 'perfects', g.perfects, 'play_ms', g.play_ms,
    'started_at', g.started_at, 'updated_at', g.updated_at, 'ended_at', g.ended_at,
    'moves', case when p_with_moves then pg_catalog.to_jsonb(g.moves) end)
  from public.blockboom_games g where g.id = p_id
$$;

create or replace function private.blockboom_player_json(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'best', p.best_score, 'best_at', p.best_at,
    'next_game_id', p.next_game_id, 'next_seed', p.next_seed,
    'rank', case when p.best_score > 0 then 1 + (
      select pg_catalog.count(*) from public.blockboom_players o join public.accounts a on a.id = o.user_id
      where o.best_score > p.best_score and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)) end,
    'players', (select pg_catalog.count(*) from public.blockboom_players o join public.accounts a on a.id = o.user_id
                where o.best_score > 0 and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)),
    'stats', (
      select pg_catalog.jsonb_build_object(
        'games', pg_catalog.count(*) filter (where g.status <> 'active' and g.version > 0),
        'avg_score', coalesce(pg_catalog.round(pg_catalog.avg(g.score) filter (where g.status <> 'active' and g.version > 0)), 0),
        'total_score', coalesce(pg_catalog.sum(g.score), 0),
        'lines', coalesce(pg_catalog.sum(g.lines), 0),
        'max_combo', coalesce(pg_catalog.max(g.max_combo), 0),
        'perfects', coalesce(pg_catalog.sum(g.perfects), 0),
        'play_ms', coalesce(pg_catalog.sum(g.play_ms), 0),
        'moves', coalesce(pg_catalog.sum(g.version), 0))
      from public.blockboom_games g where g.user_id = p.user_id))
  from public.blockboom_players p where p.user_id = p_user
$$;

create or replace function private.blockboom_reply(p_user uuid, p_status text, p_reason text, p_game_id uuid,
  p_with_moves boolean, p_record boolean default false)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v_cur uuid;
begin
  select g.id into v_cur from public.blockboom_games g where g.user_id = p_user and g.status = 'active';
  if v_cur is null then
    select g.id into v_cur from public.blockboom_games g where g.user_id = p_user order by g.updated_at desc limit 1;
  end if;
  return pg_catalog.jsonb_build_object(
    'status', p_status, 'reason', p_reason, 'record', p_record,
    'game', case when p_game_id is not null then private.blockboom_game_json(p_game_id, p_with_moves) end,
    'current', case when v_cur is not null then private.blockboom_game_json(v_cur, p_with_moves or v_cur is distinct from p_game_id) end,
    'player', private.blockboom_player_json(p_user),
    'server_time', pg_catalog.now());
end $$;

create or replace function private.blockboom_row_json(p_user uuid, p_rank bigint, p_score integer, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'at', p_at, 'me', a.id = p_me,
    'games', (select pg_catalog.count(*) from public.blockboom_games g where g.user_id = a.id and g.version > 0))
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.blockboom_new_seed() from public, anon, authenticated;
revoke execute on function private.blockboom_fits(bigint, bigint, integer, integer) from public, anon, authenticated;
revoke execute on function private.blockboom_run(bigint, jsonb, smallint[]) from public, anon, authenticated;
revoke execute on function private.blockboom_game_json(uuid, boolean) from public, anon, authenticated;
revoke execute on function private.blockboom_player_json(uuid) from public, anon, authenticated;
revoke execute on function private.blockboom_reply(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function private.blockboom_row_json(uuid, bigint, integer, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden ───────────────────────────────────────────────────────────
-- Liefert die aktive (sonst letzte) Partie mit Zugliste, Rekord, Rang, Statistik und Seed der nächsten Partie.
create or replace function public.blockboom_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  insert into public.blockboom_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  return private.blockboom_reply(v_me.id, 'ok', null, null, true);
end $$;

-- ── RPC: Züge synchronisieren ──────────────────────────────────────────────────
-- p_base   = Version, die der Client für den Server annimmt; p_moves = alle Züge ab p_base.
-- p_play_ms = gesamte aktive Spielzeit dieser Partie laut Client (nur Statistik, gedeckelt).
-- p_force  = Konfliktauflösung „lokalen Stand behalten“: p_base = 0 und vollständige Zugliste.
-- Antwort status: ok | mismatch (Serverstand weicht ab, Client gleicht ab) | invalid (Zug regelwidrig).
create or replace function public.blockboom_sync(
  p_username text, p_code text, p_game_id uuid, p_base integer, p_moves smallint[],
  p_play_ms bigint default 0, p_force boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_p public.blockboom_players%rowtype;
  v_g public.blockboom_games%rowtype;
  v_moves smallint[] := coalesce(p_moves, '{}');
  v_len integer := coalesce(array_length(p_moves, 1), 0);
  v_base integer := coalesce(p_base, 0);
  v_overlap integer; v_new smallint[]; v_all smallint[]; v_state jsonb; v_status text; v_score integer;
  v_record boolean := false; v_seed bigint; v_err text;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_game_id is null then raise exception 'blockboom: Partie fehlt'; end if;
  if v_len > 5000 then raise exception 'blockboom: zu viele Züge in einer Anfrage'; end if;
  if v_base < 0 then raise exception 'blockboom: ungültige Version'; end if;

  insert into public.blockboom_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  -- Zeilensperre je Spieler: gleichzeitige Anfragen (zwei Tabs/Geräte, Wiederholungen) laufen nacheinander.
  select * into v_p from public.blockboom_players where user_id = v_me.id for update;
  select * into v_g from public.blockboom_games where id = p_game_id for update;
  if found and v_g.user_id <> v_me.id then raise exception 'blockboom: unbekannte Partie'; end if;

  if not found then
    -- Neue Partie: nur mit der vom Server vergebenen ID/Seed
    if p_game_id <> v_p.next_game_id then
      return private.blockboom_reply(v_me.id, 'mismatch', 'unknown', null, true);
    end if;
    if v_base <> 0 then
      return private.blockboom_reply(v_me.id, 'mismatch', 'ahead', null, true);
    end if;
    v_seed := v_p.next_seed;
    begin
      v_state := private.blockboom_run(v_seed, null, v_moves);
    exception when raise_exception then
      if sqlerrm like 'blockboom:%' then return private.blockboom_reply(v_me.id, 'invalid', sqlerrm, null, true); end if;
      raise;
    end;
    update public.blockboom_games set status = 'abandoned', ended_at = now(), updated_at = now()
      where user_id = v_me.id and status = 'active';
    v_score := (v_state->>'score')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    insert into public.blockboom_games (id, user_id, seed, status, version, moves, state, score, lines, max_combo, perfects,
                                        play_ms, ended_at)
    values (p_game_id, v_me.id, v_seed, v_status, v_len, v_moves, v_state, v_score, (v_state->>'lines')::integer,
            (v_state->>'maxCombo')::smallint, (v_state->>'perfects')::integer,
            least(greatest(coalesce(p_play_ms, 0), 0), v_len::bigint * 300000),
            case when v_status = 'over' then now() end);
    update public.blockboom_players set next_game_id = gen_random_uuid(), next_seed = private.blockboom_new_seed(), updated_at = now()
      where user_id = v_me.id;
  else
    if p_force then
      -- Konfliktauflösung: vollständige Zugliste ersetzt den Serverstand (nicht bei beendeten Partien).
      if v_g.status = 'over' then
        return private.blockboom_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      if v_base <> 0 then raise exception 'blockboom: Ersetzen braucht die vollständige Zugliste'; end if;
      perform public._social_rate_limit_check(v_me.id, 'blockboom_force', 10, interval '1 day');
      begin
        v_state := private.blockboom_run(v_g.seed, null, v_moves);
      exception when raise_exception then
        if sqlerrm like 'blockboom:%' then return private.blockboom_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      update public.blockboom_games set status = 'abandoned', ended_at = now(), updated_at = now()
        where user_id = v_me.id and status = 'active' and id <> v_g.id;
      v_all := v_moves;
      update public.blockboom_games set forced = least(forced + 1, 32000) where id = v_g.id;
    else
      if v_g.status = 'abandoned' then
        return private.blockboom_reply(v_me.id, 'mismatch', 'replaced', v_g.id, true);
      end if;
      if v_base > v_g.version then
        return private.blockboom_reply(v_me.id, 'mismatch', 'ahead', v_g.id, true);
      end if;
      v_overlap := v_g.version - v_base;
      if v_overlap > 0 and (v_len < v_overlap or v_g.moves[v_base + 1 : v_g.version] is distinct from v_moves[1 : v_overlap]) then
        return private.blockboom_reply(v_me.id, 'mismatch',
          case when v_len <= v_overlap and v_g.moves[v_base + 1 : v_base + v_len] = v_moves then 'behind' else 'diverged' end,
          v_g.id, true);
      end if;
      v_new := v_moves[v_overlap + 1 : v_len];
      if coalesce(array_length(v_new, 1), 0) = 0 then
        update public.blockboom_games
          set play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), version::bigint * 300000))
          where id = v_g.id;
        return private.blockboom_reply(v_me.id, 'ok', null, v_g.id, false);
      end if;
      if v_g.status = 'over' then
        return private.blockboom_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      begin
        v_state := private.blockboom_run(v_g.seed, v_g.state, v_new);
      exception when raise_exception then
        if sqlerrm like 'blockboom:%' then return private.blockboom_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      v_all := v_g.moves[1 : v_g.version] || v_new;
    end if;

    v_score := (v_state->>'score')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    update public.blockboom_games set
      status = v_status,
      version = coalesce(array_length(v_all, 1), 0),
      moves = v_all,
      state = v_state,
      score = v_score,
      lines = (v_state->>'lines')::integer,
      max_combo = (v_state->>'maxCombo')::smallint,
      perfects = (v_state->>'perfects')::integer,
      play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), coalesce(array_length(v_all, 1), 0)::bigint * 300000)),
      updated_at = now(),
      score_at = case when v_score <> score then now() else score_at end,
      ended_at = case when v_status = 'over' then coalesce(ended_at, now()) else null end
    where id = v_g.id;
  end if;

  -- Rekord (nur aus nachgerechneten Zügen) + Profil-Highscore
  if v_score > v_p.best_score then
    update public.blockboom_players set best_score = v_score, best_at = now(), best_game_id = p_game_id, updated_at = now()
      where user_id = v_me.id;
    update public.accounts
      set highscores = jsonb_set(coalesce(highscores, '{}'::jsonb), '{blockboom}', to_jsonb(v_score))
      where id = v_me.id and coalesce((highscores->>'blockboom')::bigint, 0) < v_score;
    v_record := true;
  end if;

  return private.blockboom_reply(v_me.id, 'ok', null, p_game_id, false, v_record);
end $$;

-- ── RPC: Bestenliste ───────────────────────────────────────────────────────────
-- p_scope: global (Rekorde) | friends (Rekorde von mir + bestätigten Freunden) | week | month
-- (beste Partie im laufenden Kalender-Zeitraum, Europe/Berlin). Ohne Login: global/week/month ohne „me“.
create or replace function public.blockboom_leaderboard(
  p_username text, p_code text, p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_local timestamp := now() at time zone 'Europe/Berlin';
  v_from timestamptz;
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then
    v_me := (public._social_require_account(p_username, p_code)).id;
  end if;
  if v_scope not in ('global', 'friends', 'week', 'month') then raise exception 'blockboom: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'blockboom: Anmeldung nötig'; end if;
  v_from := case v_scope
    when 'week' then date_trunc('week', v_local) at time zone 'Europe/Berlin'
    when 'month' then date_trunc('month', v_local) at time zone 'Europe/Berlin' end;

  with scores as (
    select p.user_id, p.best_score as score, p.best_at as at
    from public.blockboom_players p
    where v_scope in ('global', 'friends') and p.best_score > 0
      and (v_scope = 'global' or p.user_id = v_me
           or (public._social_are_friends(v_me, p.user_id) and not public._social_is_blocked(v_me, p.user_id)))
    union all
    select x.user_id, x.score, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.score_at as at
      from public.blockboom_games g
      where v_scope in ('week', 'month') and g.version > 0 and g.score > 0 and g.score_at >= v_from
      order by g.user_id, g.score desc, g.score_at asc
    ) x
  ), ranked as (
    select s.user_id, s.score, s.at,
           rank() over (order by s.score desc) as rnk,
           row_number() over (order by s.score desc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
  )
  select
    (select coalesce(jsonb_agg(private.blockboom_row_json(r.user_id, r.rnk, r.score, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.blockboom_row_json(r.user_id, r.rnk, r.score, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'from', v_from);
end $$;

-- ── RPC: eigene beste Partien (Ansicht „Persönlich“) ──────────────────────────
create or replace function public.blockboom_history(p_username text, p_code text, p_limit integer default 10)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'score', g.score, 'lines', g.lines, 'max_combo', g.max_combo,
             'perfects', g.perfects, 'moves', g.version, 'status', g.status, 'started_at', g.started_at,
             'score_at', g.score_at, 'ended_at', g.ended_at) order by g.score desc, g.score_at)
    from (select * from public.blockboom_games
          where user_id = v_me.id and version > 0
          order by score desc, score_at limit least(greatest(coalesce(p_limit, 10), 1), 50)) g
  ), '[]'::jsonb);
end $$;

revoke execute on function public.blockboom_state(text, text) from public;
revoke execute on function public.blockboom_sync(text, text, uuid, integer, smallint[], bigint, boolean) from public;
revoke execute on function public.blockboom_leaderboard(text, text, text, integer, integer) from public;
revoke execute on function public.blockboom_history(text, text, integer) from public;
grant execute on function public.blockboom_state(text, text) to anon, authenticated;
grant execute on function public.blockboom_sync(text, text, uuid, integer, smallint[], bigint, boolean) to anon, authenticated;
grant execute on function public.blockboom_leaderboard(text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.blockboom_history(text, text, integer) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/66_suika_friends.sql
-- #############################################################################

-- Suika: Freunde-Bestenliste. Die Rekorde liegen wie bisher in accounts.highscores->>'suika'
-- (Eintrag über account_save, das den höheren Wert behält). Diese Funktion liefert nur den eigenen Rekord
-- und die Rekorde bestätigter Freunde (ohne Blockierte), absteigend sortiert. Spalten wie account_highscores_top.
--
-- Idempotent: mehrfach ausführbar.

create or replace function public.suika_friends_top(p_username text, p_code text, p_limit integer default 50)
returns table(user_id uuid, username text, display_name text, avatar text, score bigint,
              last_seen_at timestamptz, role text, badges text[])
language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return query
  select a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         (a.highscores->>'suika')::bigint, a.last_seen_at, a.role,
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from public.user_badges ub where ub.user_id = a.id), '{}'::text[])
  from public.accounts a
  left join public.avatars av on av.id = a.avatar_id
  where coalesce(a.highscores->>'suika', '') ~ '^[0-9]{1,15}$'
    and (a.highscores->>'suika')::bigint > 0
    and not coalesce(a.locked, false)
    and (a.id = v_me.id
         or (public._social_are_friends(v_me.id, a.id) and not public._social_is_blocked(v_me.id, a.id)))
  order by (a.highscores->>'suika')::bigint desc, a.display_name
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;

revoke execute on function public.suika_friends_top(text, text, integer) from public;
grant execute on function public.suika_friends_top(text, text, integer) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/67_admin_account_activity.sql
-- #############################################################################

-- Admin-Accountübersicht und Rolle „Verifiziert“.
-- Aktivitätsphasen basieren auf bestätigten Heartbeats, nicht auf exakten Abmeldungen.
-- Frühere Phasen werden nicht erfunden. Die letzten 30 Tage bleiben gespeichert.
alter table public.accounts drop constraint if exists accounts_role_check;
alter table public.accounts add constraint accounts_role_check check (role in ('dev','support','verified'));
alter table public.casino_scores drop constraint if exists casino_scores_role_check;
alter table public.casino_scores add constraint casino_scores_role_check check (role in ('dev','support','verified'));

create table if not exists private.account_activity (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  started_at timestamptz not null,
  last_seen_at timestamptz not null,
  last_game_id text,
  check (last_seen_at >= started_at)
);
create index if not exists account_activity_recent_idx on private.account_activity(account_id, last_seen_at desc);
create index if not exists account_admin_audit_target_idx on public.account_admin_audit(target_username, created_at desc);
alter table private.account_activity enable row level security;
revoke all on private.account_activity from public, anon, authenticated;
revoke all on sequence private.account_activity_id_seq from public, anon, authenticated;

create or replace function private.track_account_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_game text;
begin
  if new.last_seen_at is null or new.last_seen_at is not distinct from old.last_seen_at then return new; end if;
  select p.game_id into v_game from public.presence_sessions p
    where p.user_id = new.id and p.last_seen_at > new.last_seen_at - interval '90 seconds'
    order by p.last_seen_at desc limit 1;
  select h.id into v_id from private.account_activity h
    where h.account_id = new.id and h.last_seen_at >= new.last_seen_at - interval '5 minutes'
    order by h.last_seen_at desc limit 1;
  if v_id is null then
    insert into private.account_activity(account_id, started_at, last_seen_at, last_game_id)
      values (new.id, new.last_seen_at, new.last_seen_at, v_game);
  else
    update private.account_activity set last_seen_at = greatest(last_seen_at, new.last_seen_at),
      last_game_id = coalesce(v_game, last_game_id) where id = v_id;
  end if;
  delete from private.account_activity where account_id = new.id and last_seen_at < now() - interval '30 days';
  return new;
end;
$$;
revoke execute on function private.track_account_activity() from public, anon, authenticated;
drop trigger if exists trg_accounts_activity on public.accounts;
create trigger trg_accounts_activity after update of last_seen_at on public.accounts
  for each row execute function private.track_account_activity();

-- Gemeinsame Rollenvergabe: beide Admin-Oberflächen nutzen dieselbe Prüfung.
create or replace function private.admin_set_account_role(p_actor text, p_target text, p_role text)
returns void language plpgsql set search_path = '' as $$
declare v_role text := nullif(lower(trim(coalesce(p_role,''))), ''); v_target text := lower(trim(p_target));
begin
  if not exists (select 1 from public.accounts a where a.username = p_actor and a.role = 'dev'
      and not coalesce(a.locked,false) and (a.locked_until is null or a.locked_until <= now())) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_role is not null and v_role not in ('dev','support','verified') then raise exception 'Ungültige Rolle'; end if;
  update public.accounts set role = v_role where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  insert into public.account_admin_audit(admin_username, target_username, action)
    values (p_actor, v_target, 'set_role:' || coalesce(v_role,'none'));
end;
$$;
revoke execute on function private.admin_set_account_role(text,text,text) from public, anon, authenticated;

create or replace function public.account_admin_set_role(p_admin_username text, p_admin_code text, p_target_username text, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  perform private.admin_set_account_role(v_me.username, p_target_username, p_role);
end;
$$;
revoke execute on function public.account_admin_set_role(text,text,text,text) from public;
grant execute on function public.account_admin_set_role(text,text,text,text) to anon, authenticated;

create or replace function public._social_sync_role_badges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role in ('dev','support','verified') then
    insert into public.user_badges(user_id,badge_type) values(new.id,'verified') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='verified';
  end if;
  if new.role = 'dev' then
    insert into public.user_badges(user_id,badge_type) values(new.id,'developer') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='developer';
  end if;
  return new;
end;
$$;
revoke execute on function public._social_sync_role_badges() from public, anon, authenticated;
insert into public.user_badges(user_id,badge_type)
  select id,'verified' from public.accounts where role in ('dev','support','verified') on conflict do nothing;

-- Nur von authentifizierten Admin-RPCs aufgerufen; keine Account-Codes/Hashes im Ergebnis.
create or replace function private.admin_account_summaries(p_username text default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',a.id, 'username',a.username, 'display_name',a.display_name, 'avatar',a.avatar,
    'role',a.role, 'locked',coalesce(a.locked,false) or coalesce(a.locked_until > now(),false), 'locked_until',a.locked_until,
    'ban_name',coalesce(a.ban_name,false), 'ban_leaderboard',coalesce(a.ban_leaderboard,false), 'ban_reason',a.ban_reason,
    'banned_at',a.banned_at, 'banned_by',a.banned_by,
    'created_at',a.created_at, 'last_seen_at',a.last_seen_at,
    'is_online',a.last_seen_at > now() - interval '90 seconds',
    'presence_status',case when a.last_seen_at <= now() - interval '90 seconds' then 'OFFLINE' else coalesce(p.status,'ONLINE') end,
    'game_id',p.game_id, 'lobby_id',p.lobby_id,
    'balance_cents',a.balance_cents,
    'highscore_count',(select count(*) from jsonb_object_keys(coalesce(a.highscores,'{}'::jsonb))),
    'can_draw_avatar',coalesce(a.role in ('dev','support','verified'),false),
    'can_access_alpha',coalesce(a.role in ('dev','support'),false)
  ) order by a.last_seen_at desc, a.username), '[]'::jsonb)
  from public.accounts a
  left join lateral (select s.status,s.game_id,s.lobby_id from public.presence_sessions s
    where s.user_id=a.id and s.last_seen_at > now() - interval '90 seconds'
    order by s.last_seen_at desc limit 1) p on true
  where p_username is null or a.username = lower(trim(p_username));
$$;
revoke execute on function private.admin_account_summaries(text) from public, anon, authenticated;

create or replace function private.admin_account_detail(p_username text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v_account public.accounts%rowtype; v_result jsonb;
begin
  select * into v_account from public.accounts where username = lower(trim(p_username));
  if not found then raise exception 'Account nicht gefunden'; end if;
  v_result := private.admin_account_summaries(p_username)->0;
  return v_result || jsonb_build_object(
    'highscores',v_account.highscores, 'last_name_change_at',v_account.last_name_change_at,
    'last_code_change_at',v_account.last_code_change_at,
    'casino_listed',exists(select 1 from public.casino_scores cs where cs.account_verified
      and (cs.account_id=v_account.id or (cs.account_id is null and cs.account_username=v_account.username))),
    'activity',coalesce((select jsonb_agg(to_jsonb(h) order by h.last_seen_at desc) from (
      select started_at,last_seen_at,last_game_id from private.account_activity
      where account_id=v_account.id and last_seen_at >= now() - interval '30 days'
      order by last_seen_at desc limit 20) h),'[]'::jsonb),
    'audit',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc) from (
      select admin_username,action,created_at from public.account_admin_audit
      where target_username=v_account.username order by created_at desc limit 20) h),'[]'::jsonb)
  );
end;
$$;
revoke execute on function private.admin_account_detail(text) from public, anon, authenticated;

create or replace function public.account_admin_overview(p_admin_username text,p_admin_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username,p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return jsonb_build_object('generated_at',now(),'accounts',private.admin_account_summaries());
end;
$$;
revoke execute on function public.account_admin_overview(text,text) from public;
grant execute on function public.account_admin_overview(text,text) to anon,authenticated;

create or replace function public.account_admin_inspect(p_admin_username text,p_admin_code text,p_target_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username,p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return private.admin_account_detail(p_target_username);
end;
$$;
revoke execute on function public.account_admin_inspect(text,text,text) from public;
grant execute on function public.account_admin_inspect(text,text,text) to anon,authenticated;

create or replace function public.admin_console_accounts(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return jsonb_build_object('generated_at',now(),'accounts',private.admin_account_summaries());
end;
$$;
revoke execute on function public.admin_console_accounts(text) from public;
grant execute on function public.admin_console_accounts(text) to anon,authenticated;

create or replace function public.admin_console_account_detail(p_token text,p_target_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return private.admin_account_detail(p_target_username);
end;
$$;
revoke execute on function public.admin_console_account_detail(text,text) from public;
grant execute on function public.admin_console_account_detail(text,text) to anon,authenticated;

create or replace function public.admin_console_set_account_role(p_token text,p_target_username text,p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);
  perform private.admin_set_account_role(v_actor,p_target_username,p_role);
end;
$$;
revoke execute on function public.admin_console_set_account_role(text,text,text) from public;
grant execute on function public.admin_console_set_account_role(text,text,text) to anon,authenticated;

notify pgrst,'reload schema';


-- #############################################################################
-- ## QUELLE: schema/68_solitaire.sql
-- #############################################################################

-- Solitär: dieselben Klondike-Regeln wie games/solitaire/engine.js.
-- Clientwerte für Karten, Punktzahl und Sieg werden niemals übernommen.
create schema if not exists private;

create or replace function private.solitaire_create(p_seed bigint, p_mode integer)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare deck integer[]; rng bigint := p_seed; i integer; j integer; t integer; c integer; n integer := 52; cols jsonb := '[]'; col jsonb;
begin
  if p_seed is null or p_seed < 1 or p_seed >= 2147483647 or p_mode is null or p_mode not in (1,3) then raise exception 'solitaire: seed/mode'; end if;
  select array_agg(x) into deck from generate_series(0,51) x;
  for i in reverse 52..2 loop
    rng := (rng * 48271) % 2147483647;
    j := floor(rng::numeric / 2147483647 * i)::integer + 1;
    t := deck[i]; deck[i] := deck[j]; deck[j] := t;
  end loop;
  for c in 0..6 loop
    col := '[]';
    for i in 0..c loop col := col || jsonb_build_array(jsonb_build_object('id',deck[n],'up',i=c)); n := n-1; end loop;
    cols := cols || jsonb_build_array(col);
  end loop;
  return jsonb_build_object('seed',p_seed,'mode',p_mode,'stock',to_jsonb(deck[1:24]),'waste','[]'::jsonb,'tableau',cols,'foundations','[[],[],[],[]]'::jsonb,'revealed','[]'::jsonb,'moves',0,'passes',0,'won',false);
end $$;

create or replace function private.solitaire_source(s jsonb, f jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare p text := f->>'pile'; ix integer := (f->>'index')::integer; k integer := (f->>'card')::integer; col jsonb; result jsonb := '[]'; c jsonb; prev integer; id integer;
begin
  if ix is null or jsonb_typeof(f->'index') <> 'number' or (f->>'index') !~ '^[0-9]+$' then return result; end if;
  if p='waste' and ix=0 and jsonb_array_length(s->'waste')>0 then return jsonb_build_array(s->'waste'->-1); end if;
  if p='foundation' and ix between 0 and 3 and jsonb_array_length(s->'foundations'->ix)>0 then return jsonb_build_array(s->'foundations'->ix->-1); end if;
  if p<>'tableau' or ix not between 0 and 6 or k is null or k<0 or jsonb_typeof(f->'card') <> 'number' or (f->>'card') !~ '^[0-9]+$' then return result; end if;
  col := s->'tableau'->ix;
  if k>=jsonb_array_length(col) then return result; end if;
  for c in select value from jsonb_array_elements(col) with ordinality a(value,ord) where ord>k order by ord loop
    id := (c->>'id')::integer;
    if not (c->>'up')::boolean or (prev is not null and (prev%13 <> id%13+1 or (prev/13)%2=(id/13)%2)) then return '[]'::jsonb; end if;
    result := result || jsonb_build_array(id); prev := id;
  end loop;
  return result;
end $$;

create or replace function private.solitaire_apply(s jsonb, a jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare f jsonb := a->'from'; t jsonb := a->'to'; cards jsonb; fp text := f->>'pile'; tp text := t->>'pile'; fi integer := (f->>'index')::integer; ti integer := (t->>'index')::integer; k integer := (f->>'card')::integer;
  stock jsonb := s->'stock'; waste jsonb := s->'waste'; cols jsonb := s->'tableau'; goals jsonb := s->'foundations'; revealed jsonb := s->'revealed'; col jsonb; dst jsonb; id integer; dest integer; i integer; n integer; passes integer := (s->>'passes')::integer;
begin
  if coalesce((s->>'won')::boolean,true) then raise exception 'solitaire: finished'; end if;
  if a->>'type'='draw' then
    if jsonb_array_length(stock)>0 then
      for i in 1..least((s->>'mode')::integer,jsonb_array_length(stock)) loop waste := waste || jsonb_build_array(stock->-1); stock := stock - (jsonb_array_length(stock)-1); end loop;
    elsif jsonb_array_length(waste)>0 then
      select jsonb_agg(value order by ord desc) into stock from jsonb_array_elements(waste) with ordinality a(value,ord); waste := '[]'; passes := passes+1;
    else raise exception 'solitaire: empty stock'; end if;
  elsif a->>'type'='move' then
    cards := private.solitaire_source(s,f); n := jsonb_array_length(cards); id := (cards->>0)::integer;
    if n=0 or ti is null or jsonb_typeof(t->'index') <> 'number' or (t->>'index') !~ '^[0-9]+$' or (fp=tp and fi=ti) then raise exception 'solitaire: source'; end if;
    if tp='foundation' and ti between 0 and 3 then
      if n<>1 or id/13<>ti or id%13<>jsonb_array_length(goals->ti) then raise exception 'solitaire: foundation'; end if;
      goals := jsonb_set(goals,array[ti::text],(goals->ti)||jsonb_build_array(id));
    elsif tp='tableau' and ti between 0 and 6 then
      dst := cols->ti; dest := (dst->-1->>'id')::integer;
      if (jsonb_array_length(dst)=0 and id%13<>12) or (jsonb_array_length(dst)>0 and (not (dst->-1->>'up')::boolean or dest%13<>id%13+1 or (dest/13)%2=(id/13)%2)) then raise exception 'solitaire: tableau'; end if;
      for i in 0..n-1 loop dst := dst || jsonb_build_array(jsonb_build_object('id',(cards->>i)::integer,'up',true)); end loop;
      cols := jsonb_set(cols,array[ti::text],dst);
    else raise exception 'solitaire: destination'; end if;
    if fp='waste' then waste := waste - (jsonb_array_length(waste)-1);
    elsif fp='foundation' then goals := jsonb_set(goals,array[fi::text],(goals->fi) - (jsonb_array_length(goals->fi)-1));
    elsif fp='tableau' then
      select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into col from jsonb_array_elements(cols->fi) with ordinality x(value,ord) where ord<=k;
      n := jsonb_array_length(col);
      if n>0 and not (col->-1->>'up')::boolean then
        id := (col->-1->>'id')::integer; col := jsonb_set(col,array[(n-1)::text,'up'],'true');
        if not revealed @> jsonb_build_array(id) then revealed := revealed || jsonb_build_array(id); end if;
      end if;
      cols := jsonb_set(cols,array[fi::text],col);
    else raise exception 'solitaire: source pile'; end if;
  else raise exception 'solitaire: action'; end if;
  return s || jsonb_build_object('stock',stock,'waste',waste,'tableau',cols,'foundations',goals,'revealed',revealed,'passes',passes,'moves',(s->>'moves')::integer+1,'won',(select sum(jsonb_array_length(value))=52 from jsonb_array_elements(goals)));
end $$;

create or replace function private.solitaire_run(p_seed bigint, p_mode integer, p_events jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare s jsonb := private.solitaire_create(p_seed,p_mode); history jsonb[] := '{}'; a jsonb; n integer;
begin
  if jsonb_typeof(p_events)<>'array' or jsonb_array_length(p_events)>12000 then raise exception 'solitaire: events'; end if;
  for a in select value from jsonb_array_elements(p_events) loop
    if a->>'type'='undo' then
      n := cardinality(history);
      if n=0 or (s->>'won')::boolean then raise exception 'solitaire: undo'; end if;
      s := history[n]; history := history[1:n-1];
    else history := array_append(history,s); s := private.solitaire_apply(s,a); end if;
  end loop;
  return s;
end $$;

create table if not exists public.solitaire_games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts(id) on delete cascade,
  seed bigint not null check(seed>0 and seed<2147483647), mode integer not null check(mode in (1,3)),
  events jsonb not null default '[]', state jsonb not null,
  elapsed bigint not null default 0 check(elapsed>=0), paused boolean not null default false,
  status text not null default 'active' check(status in ('active','won','abandoned')),
  score integer not null default 0, moves integer not null default 0,
  started_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.solitaire_games enable row level security;
revoke all on public.solitaire_games from public, anon, authenticated;
create index if not exists solitaire_games_user_idx on public.solitaire_games(user_id,updated_at desc);
create index if not exists solitaire_games_score_idx on public.solitaire_games(mode,score desc) where status='won';
create index if not exists solitaire_games_time_idx on public.solitaire_games(mode,elapsed) where status='won';
create index if not exists solitaire_games_moves_idx on public.solitaire_games(mode,moves) where status='won';

create or replace function private.solitaire_json(g public.solitaire_games)
returns jsonb language sql stable set search_path = '' as $$
  select case when g.id is null then null else jsonb_build_object('fmt',1,'id',g.id,'seed',g.seed,'mode',g.mode,'events',g.events,'elapsed',g.elapsed,'paused',g.paused,'official',true,'synced',jsonb_array_length(g.events),'updated',extract(epoch from g.updated_at)*1000) end
$$;

create or replace function public.solitaire_state(p_username text,p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; g public.solitaire_games;
begin
  me := public._social_require_account(p_username,p_code);
  select * into g from public.solitaire_games where user_id=me.id order by (status='active') desc,updated_at desc,id limit 1;
  return jsonb_build_object('game',private.solitaire_json(g));
end $$;

create or replace function public.solitaire_new(p_username text,p_code text,p_mode integer,p_restart uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; g public.solitaire_games; v_seed bigint;
begin
  me := public._social_require_account(p_username,p_code);
  perform 1 from public.accounts where id=me.id for update;
  if p_mode is null or p_mode not in (1,3) then raise exception 'solitaire: mode'; end if;
  if p_restart is not null then select seed into v_seed from public.solitaire_games where id=p_restart and user_id=me.id; if not found then raise exception 'solitaire: restart'; end if;
  else v_seed := 1+floor(random()*2147483646)::bigint; end if;
  update public.solitaire_games set status='abandoned' where user_id=me.id and status='active';
  insert into public.solitaire_games(user_id,seed,mode,state) values(me.id,v_seed,p_mode,private.solitaire_create(v_seed,p_mode)) returning * into g;
  return private.solitaire_json(g);
end $$;

create or replace function public.solitaire_sync(p_username text,p_code text,p_id uuid,p_base integer,p_events jsonb,p_elapsed bigint default 0,p_paused boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; g public.solitaire_games; s jsonb; combined jsonb; i integer; known integer; incoming integer;
begin
  me := public._social_require_account(p_username,p_code);
  perform 1 from public.accounts where id=me.id for update;
  select * into g from public.solitaire_games where id=p_id and user_id=me.id for update;
  if not found then raise exception 'solitaire: game'; end if;
  if p_base is null or p_base<0 or p_events is null or jsonb_typeof(p_events)<>'array' then raise exception 'solitaire: sync'; end if;
  known := jsonb_array_length(g.events); incoming := jsonb_array_length(p_events);
  if incoming>12000 then raise exception 'solitaire: too many events'; end if;
  if g.status='abandoned' then
    select * into g from public.solitaire_games where user_id=me.id order by (status='active') desc,updated_at desc,id limit 1;
    return jsonb_build_object('conflict',true,'game',private.solitaire_json(g));
  end if;
  if p_base>known then return jsonb_build_object('conflict',true,'game',private.solitaire_json(g)); end if;
  for i in 0..least(incoming,known-p_base)-1 loop
    if g.events->(p_base+i) <> p_events->i then return jsonb_build_object('conflict',true,'game',private.solitaire_json(g)); end if;
  end loop;
  if p_base+incoming<known then return jsonb_build_object('conflict',true,'game',private.solitaire_json(g)); end if;
  if g.status='won' and p_base+incoming=known then return jsonb_build_object('conflict',false,'game',private.solitaire_json(g)); end if;
  select g.events || coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into combined from jsonb_array_elements(p_events) with ordinality x(value,ord) where ord>known-p_base;
  s := private.solitaire_run(g.seed,g.mode,combined);
  -- Die Zeit ist mindestens die bisherige Zeit und die serverseitig beobachtete aktive Zeit.
  -- Offline/Tab-Abwesenheit: maximal 15 s pro unbeobachtetem Intervall anrechnen.
  update public.solitaire_games set events=combined,state=s,
    elapsed=case when g.status='won' then g.elapsed else greatest(g.elapsed,least(coalesce(p_elapsed,0),31536000000),g.elapsed + case when g.paused or known=0 then 0 else least(15000,greatest(0,extract(epoch from (clock_timestamp()-g.updated_at))*1000))::bigint end, jsonb_array_length(combined)*80) end,
    paused=coalesce(p_paused,false),score=jsonb_array_length(s->'revealed')*5+(select sum(jsonb_array_length(value))*10 from jsonb_array_elements(s->'foundations'))+case when (s->>'won')::boolean then 500 else 0 end,
    moves=(s->>'moves')::integer,status=case when (s->>'won')::boolean then 'won' else 'active' end,updated_at=clock_timestamp()
    where id=g.id returning * into g;
  return jsonb_build_object('conflict',false,'game',private.solitaire_json(g));
end $$;

create or replace function public.solitaire_leaderboard(p_mode integer default 1,p_sort text default 'score',p_username text default null,p_code text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r)-'user_id'),'[]'::jsonb) from (
    select q.username,q.score,q.elapsed,q.moves from (
      select distinct on (g.user_id) g.user_id,a.username,g.score,g.elapsed,g.moves
      from public.solitaire_games g join public.accounts a on a.id=g.user_id where g.mode=p_mode and g.status='won' and not coalesce(a.ban_leaderboard,false) and not coalesce(a.locked,false)
      order by g.user_id,case when p_sort='time' then g.elapsed when p_sort='moves' then g.moves else -g.score end,g.elapsed,g.moves
    ) q order by case when p_sort='time' then q.elapsed when p_sort='moves' then q.moves else -q.score end,q.elapsed,q.username limit 25
  ) r
$$;

create or replace function public.solitaire_stats(p_username text,p_code text,p_mode integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; result jsonb; row record; streak integer:=0; longest integer:=0;
begin
  me := public._social_require_account(p_username,p_code);
  for row in select status from public.solitaire_games where user_id=me.id and mode=p_mode and status<>'active' order by started_at,id loop
    streak := case when row.status='won' then streak+1 else 0 end; longest:=greatest(longest,streak);
  end loop;
  select jsonb_build_object('games',count(*),'wins',count(*) filter(where status='won'),'best',coalesce(max(score) filter(where status='won'),0),'fastest',min(elapsed) filter(where status='won'),'average',coalesce(avg(elapsed),0),'streak',streak,'longest',longest,
    'results',coalesce(jsonb_agg(jsonb_build_object('id',id,'mode',mode,'won',status='won','active',status='active','score',score,'elapsed',elapsed,'ended',extract(epoch from started_at)*1000) order by started_at,id),'[]'::jsonb)) into result from public.solitaire_games where user_id=me.id and mode=p_mode;
  return result;
end $$;

revoke all on function private.solitaire_create(bigint,integer) from public,anon,authenticated;
revoke all on function private.solitaire_source(jsonb,jsonb) from public,anon,authenticated;
revoke all on function private.solitaire_apply(jsonb,jsonb) from public,anon,authenticated;
revoke all on function private.solitaire_run(bigint,integer,jsonb) from public,anon,authenticated;
revoke all on function private.solitaire_json(public.solitaire_games) from public,anon,authenticated;
revoke all on function public.solitaire_state(text,text) from public;
revoke all on function public.solitaire_new(text,text,integer,uuid) from public;
revoke all on function public.solitaire_sync(text,text,uuid,integer,jsonb,bigint,boolean) from public;
revoke all on function public.solitaire_leaderboard(integer,text,text,text) from public;
revoke all on function public.solitaire_stats(text,text,integer) from public;
grant execute on function public.solitaire_state(text,text), public.solitaire_new(text,text,integer,uuid), public.solitaire_sync(text,text,uuid,integer,jsonb,bigint,boolean), public.solitaire_leaderboard(integer,text,text,text), public.solitaire_stats(text,text,integer) to anon,authenticated;


-- #############################################################################
-- ## QUELLE: schema/69_wordle_progress.sql
-- #############################################################################

-- Own-account Wordle words. Access follows the existing custom account/code authentication.
-- No direct Data API access: the RPC checks credentials before reading or locking a row.
create table if not exists public.wordle_daily_progress (
  user_id uuid not null references public.accounts(id) on delete cascade,
  day date not null,
  language text not null check (language in ('de','en')),
  state jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, day, language)
);
alter table public.wordle_daily_progress enable row level security;
revoke all on public.wordle_daily_progress from public, anon, authenticated;

create or replace function public.wordle_daily_sync(
  p_username text, p_code text, p_day date, p_language text, p_state jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me public.accounts%rowtype;
  v_old jsonb;
  v_state jsonb;
  v_guesses jsonb;
  v_count integer;
  v_solved boolean;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_language is null or p_language not in ('de','en') then raise exception 'invalid language'; end if;
  if p_day is null or p_day not in (v_today, v_today-1) then raise exception 'invalid day'; end if;
  if p_state is null then
    select state into v_old from public.wordle_daily_progress where user_id=v_me.id and day=p_day and language=p_language;
    return v_old;
  end if;
  if pg_catalog.jsonb_typeof(p_state) <> 'object' or pg_catalog.octet_length(p_state::text)>2048
    or coalesce(p_state->>'answer','') !~ '^[A-Z]{5}$'
    or p_state->>'sourceVersion' is distinct from '2'
    or pg_catalog.jsonb_typeof(p_state->'guesses') is distinct from 'array' then raise exception 'invalid state'; end if;
  v_guesses := p_state->'guesses';
  v_count := pg_catalog.jsonb_array_length(v_guesses);
  if v_count>6 or exists(select 1 from pg_catalog.jsonb_array_elements(v_guesses) g where pg_catalog.jsonb_typeof(g) <> 'string' or (g #>> '{}') !~ '^[A-Z]{5}$')
    or exists(select 1 from pg_catalog.jsonb_array_elements_text(v_guesses) with ordinality g(word,n) where word=p_state->>'answer' and n<v_count)
    then raise exception 'invalid guesses'; end if;
  v_solved := coalesce(v_guesses->>(v_count-1)=p_state->>'answer',false);
  v_state := pg_catalog.jsonb_build_object('sourceVersion',2,'answer',p_state->>'answer','guesses',v_guesses,'ended',v_solved or v_count=6,'solved',v_solved);

  -- Import an old local board only when it matches the already submitted first result.
  if exists(select 1 from public.wordle_daily_results where user_id=v_me.id and day=p_day and language=p_language
      and (not (v_solved or v_count=6) or solved<>v_solved or attempts<>case when v_solved then v_count else 7 end))
    and not exists(select 1 from public.wordle_daily_progress where user_id=v_me.id and day=p_day and language=p_language) then return null; end if;
  insert into public.wordle_daily_progress(user_id,day,language,state) values(v_me.id,p_day,p_language,v_state)
    on conflict(user_id,day,language) do nothing;
  select state into v_old from public.wordle_daily_progress where user_id=v_me.id and day=p_day and language=p_language for update;
  -- Only append to the same history. A stale device cannot erase words or restart a completed day.
  if not (v_old->>'ended')::boolean and v_old->>'answer'=v_state->>'answer'
    and pg_catalog.jsonb_array_length(v_old->'guesses')<=v_count
    and not exists(select 1 from pg_catalog.jsonb_array_elements(v_old->'guesses') with ordinality g(word,n) where word is distinct from v_guesses->(n::integer-1)) then
    update public.wordle_daily_progress set state=v_state,updated_at=pg_catalog.now() where user_id=v_me.id and day=p_day and language=p_language;
    v_old := v_state;
  end if;
  if (v_old->>'ended')::boolean then
    insert into public.wordle_daily_results(user_id,day,language,attempts,solved)
      values(v_me.id,p_day,p_language,case when (v_old->>'solved')::boolean then pg_catalog.jsonb_array_length(v_old->'guesses') else 7 end,(v_old->>'solved')::boolean)
      on conflict(user_id,day,language) do nothing;
  end if;
  return v_old;
end $$;
revoke all on function public.wordle_daily_sync(text,text,date,text,jsonb) from public;
grant execute on function public.wordle_daily_sync(text,text,date,text,jsonb) to anon,authenticated;

-- Keep the legacy submission endpoint aligned with the browser's Berlin day.
create or replace function public.wordle_daily_submit(p_username text,p_code text,p_day date,p_language text,p_attempts integer,p_solved boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_me public.accounts%rowtype; v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language is null or p_language not in ('de','en') then raise exception 'invalid language'; end if;
  if p_day is null or p_day not in (v_today,v_today-1) then raise exception 'invalid day'; end if;
  if p_solved is null or p_attempts is null or p_attempts not between 1 and 7 then raise exception 'invalid result'; end if;
  insert into public.wordle_daily_results(user_id,day,language,attempts,solved)
    values(v_me.id,p_day,p_language,case when p_solved then least(p_attempts,6) else 7 end,p_solved)
    on conflict(user_id,day,language) do nothing;
end $$;
revoke all on function public.wordle_daily_submit(text,text,date,text,integer,boolean) from public;
grant execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) to anon,authenticated;


-- #############################################################################
-- ## QUELLE: schema/70_chess_bot_progress.sql
-- #############################################################################

-- Custom account authentication is checked by the only public RPC. No direct table access.
create table if not exists public.chess_bot_legacy_wins (
  user_id uuid not null references public.accounts(id) on delete cascade,
  bot_id text not null check (bot_id in ('willi','sven','mia','otto','lena','kurt','paula','rex')),
  wins integer not null check (wins between 0 and 1000000),
  primary key (user_id,bot_id)
);
create table if not exists public.chess_bot_device_wins (
  user_id uuid not null references public.accounts(id) on delete cascade,
  device_id text not null check (device_id ~ '^[a-zA-Z0-9_-]{8,80}$'),
  bot_id text not null check (bot_id in ('willi','sven','mia','otto','lena','kurt','paula','rex')),
  wins integer not null check (wins between 0 and 1000000),
  primary key (user_id,device_id,bot_id)
);
alter table public.chess_bot_legacy_wins enable row level security;
alter table public.chess_bot_device_wins enable row level security;
revoke all on public.chess_bot_legacy_wins,public.chess_bot_device_wins from public,anon,authenticated;

create or replace function public.chess_bot_progress_sync(
  p_username text,p_code text,p_device_id text,p_counts jsonb default '{}',p_legacy jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_me public.accounts%rowtype; v_input jsonb; v_row record;
  v_wins jsonb; v_own jsonb; v_legacy jsonb;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_device_id is null or p_device_id !~ '^[a-zA-Z0-9_-]{8,80}$' then raise exception 'invalid device'; end if;
  foreach v_input in array array[p_counts,p_legacy] loop
    if v_input is null or pg_catalog.jsonb_typeof(v_input)<>'object' or pg_catalog.octet_length(v_input::text)>1024 then raise exception 'invalid counters'; end if;
    for v_row in select * from pg_catalog.jsonb_each(v_input) loop
      if v_row.key not in ('willi','sven','mia','otto','lena','kurt','paula','rex')
        or pg_catalog.jsonb_typeof(v_row.value)<>'number' or v_row.value::text !~ '^[0-9]{1,7}$' then raise exception 'invalid counter'; end if;
      if (v_row.value::text)::integer>1000000 then raise exception 'invalid counter'; end if;
    end loop;
  end loop;
  -- Historical browser-only counts have no event IDs: import their maximum once,
  -- rather than repeatedly adding them on every device. New wins use per-device counters.
  insert into public.chess_bot_legacy_wins(user_id,bot_id,wins)
    select v_me.id,key,value::integer from pg_catalog.jsonb_each_text(p_legacy)
    on conflict(user_id,bot_id) do update set wins=greatest(chess_bot_legacy_wins.wins,excluded.wins);
  insert into public.chess_bot_device_wins(user_id,device_id,bot_id,wins)
    select v_me.id,p_device_id,key,value::integer from pg_catalog.jsonb_each_text(p_counts)
    on conflict(user_id,device_id,bot_id) do update set wins=greatest(chess_bot_device_wins.wins,excluded.wins);
  select coalesce(pg_catalog.jsonb_object_agg(bot_id,total),'{}'::jsonb) into v_wins from (
    select bot_id,sum(wins)::bigint as total from (
      select bot_id,wins from public.chess_bot_legacy_wins where user_id=v_me.id
      union all select bot_id,wins from public.chess_bot_device_wins where user_id=v_me.id
    ) counters group by bot_id
  ) totals;
  select coalesce(pg_catalog.jsonb_object_agg(bot_id,wins),'{}'::jsonb) into v_own from public.chess_bot_device_wins where user_id=v_me.id and device_id=p_device_id;
  select coalesce(pg_catalog.jsonb_object_agg(bot_id,wins),'{}'::jsonb) into v_legacy from public.chess_bot_legacy_wins where user_id=v_me.id;
  return pg_catalog.jsonb_build_object('wins',v_wins,'own',v_own,'legacy',v_legacy);
end $$;
revoke all on function public.chess_bot_progress_sync(text,text,text,jsonb,jsonb) from public;
grant execute on function public.chess_bot_progress_sync(text,text,text,jsonb,jsonb) to anon,authenticated;


-- #############################################################################
-- ## QUELLE: schema/71_account_game_state.sql
-- #############################################################################

-- Full Sudoku boards, personal Imposter libraries and Skyward Defense progress. Only the credential-checked RPC is exposed.
create table if not exists public.account_game_states (
  user_id uuid not null references public.accounts(id) on delete cascade,
  game text not null check (game in ('sudoku','spioniro','skyward')),
  revision bigint not null default 0 check (revision>=0),
  state jsonb,
  updated_at timestamptz not null default now(),
  primary key(user_id,game)
);
-- Bestehende Datenbanken: erlaubte Spiele erweitern (idempotent)
do $$ begin
  alter table public.account_game_states drop constraint if exists account_game_states_game_check;
  alter table public.account_game_states add constraint account_game_states_game_check check (game in ('sudoku','spioniro','skyward'));
end $$;
alter table public.account_game_states enable row level security;
revoke all on public.account_game_states from public,anon,authenticated;

create or replace function private.account_game_state_valid(p_game text,p_state jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare s jsonb; r record; a jsonb; n integer; i integer;
begin
  if p_state is null or pg_catalog.jsonb_typeof(p_state)<>'object' or pg_catalog.octet_length(p_state::text)>524288 then return false; end if;
  if p_game='sudoku' then
    if exists(select from pg_catalog.jsonb_object_keys(p_state) k where k not in ('daily','random','prefs','difficulty')) then return false; end if;
    if pg_catalog.jsonb_typeof(p_state->'prefs') is distinct from 'object' or pg_catalog.jsonb_typeof(p_state->'prefs'->'errors') is distinct from 'boolean' then return false; end if;
    if p_state->>'difficulty' is null or p_state->>'difficulty' not in ('easy','medium','hard','expert') then return false; end if;
    foreach s in array array[p_state->'daily',p_state->'random'] loop
      if s is null or s='null'::jsonb then continue; end if;
      if pg_catalog.jsonb_typeof(s)<>'object' or coalesce(s->>'id','')='' or length(s->>'id')>80
        or coalesce(s->>'seed','') !~ '^[a-zA-Z0-9_-]{1,32}$' or s->>'difficulty' is null or s->>'difficulty' not in ('easy','medium','hard','expert')
        or coalesce(s->>'elapsed','') !~ '^[0-9]{1,8}$' or (s->>'elapsed')::integer>31536000 then return false; end if;
      foreach a in array array[s->'entries',s->'puzzle',s->'solution',s->'notes'] loop
        if pg_catalog.jsonb_typeof(a) is distinct from 'array' then return false; end if;
        if pg_catalog.jsonb_array_length(a)<>81 then return false; end if;
      end loop;
      for i in 0..80 loop
        if coalesce(s->'entries'->>i,'') !~ '^[0-9]$' or coalesce(s->'puzzle'->>i,'') !~ '^[0-9]$'
          or coalesce(s->'solution'->>i,'') !~ '^[1-9]$' or coalesce(s->'notes'->>i,'') !~ '^[0-9]{1,3}$' then return false; end if;
        if (s->'notes'->>i)::integer>511 then return false; end if;
        if s->'puzzle'->>i<>'0' and (s->'entries'->>i is distinct from s->'puzzle'->>i or s->'puzzle'->>i is distinct from s->'solution'->>i) then return false; end if;
      end loop;
      if s->'completed'='true'::jsonb and s->'entries'<>s->'solution' then return false; end if;
      if s ? 'undo' and (pg_catalog.jsonb_typeof(s->'undo')<>'array' or pg_catalog.jsonb_array_length(s->'undo')>40) then return false; end if;
    end loop;
  elsif p_game='spioniro' then
    if exists(select from pg_catalog.jsonb_object_keys(p_state) k where k not in ('categories','selectedCats','players','spyCount','minutes','hint','voting','spyPresets','timePresets')) then return false; end if;
    if pg_catalog.jsonb_typeof(p_state->'categories') is distinct from 'object' then return false; end if;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'categories') loop
      n:=n+1;if n>300 or length(r.key) not between 1 and 100 or pg_catalog.jsonb_typeof(r.value)<>'array' then return false; end if;
      if pg_catalog.jsonb_array_length(r.value)>10000 or exists(select from pg_catalog.jsonb_array_elements(r.value) w where pg_catalog.jsonb_typeof(w)<>'string' or length(w #>> '{}') not between 1 and 160) then return false; end if;
    end loop;
    foreach a in array array[p_state->'selectedCats',p_state->'players',p_state->'spyPresets',p_state->'timePresets'] loop
      if pg_catalog.jsonb_typeof(a) is distinct from 'array' then return false; end if;
      if pg_catalog.jsonb_array_length(a)>300 then return false; end if;
    end loop;
    if exists(select from pg_catalog.jsonb_array_elements(p_state->'players') w where pg_catalog.jsonb_typeof(w)<>'string' or length(w #>> '{}') not between 1 and 80) then return false; end if;
    if coalesce(p_state->>'spyCount','') !~ '^[0-9]{1,2}$' or (p_state->>'spyCount')::integer not between 1 and 10
      or pg_catalog.jsonb_typeof(p_state->'hint') is distinct from 'boolean' or pg_catalog.jsonb_typeof(p_state->'voting') is distinct from 'boolean' then return false; end if;
    if p_state->>'minutes' is null or not (p_state->>'minutes'='∞' or (p_state->>'minutes' ~ '^[0-9]{1,3}$' and (p_state->>'minutes')::integer between 1 and 120)) then return false; end if;
  elsif p_game='skyward' then
    -- Skyward Defense: Kartenmedaillen, Erfolge, Zähler, Skins, Optionen (games/skyward-defense/js/progress.js)
    if pg_catalog.octet_length(p_state::text)>65536 then return false; end if;
    if exists(select from pg_catalog.jsonb_object_keys(p_state) k where k not in ('v','maps','ach','stats','skins','prefs')) then return false; end if;
    if pg_catalog.jsonb_typeof(p_state->'maps') is distinct from 'object' or pg_catalog.jsonb_typeof(p_state->'ach') is distinct from 'object'
      or pg_catalog.jsonb_typeof(p_state->'stats') is distinct from 'object' or pg_catalog.jsonb_typeof(p_state->'skins') is distinct from 'object'
      or pg_catalog.jsonb_typeof(p_state->'prefs') is distinct from 'object' then return false; end if;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'maps') loop
      n:=n+1; if n>20 or r.key !~ '^[a-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value)<>'object' then return false; end if;
      if exists(select from pg_catalog.jsonb_object_keys(r.value) k where k not in ('easy','normal','hard','extreme','endless','chal')) then return false; end if;
      if exists(select from pg_catalog.jsonb_each(r.value) e where e.key<>'chal' and (pg_catalog.jsonb_typeof(e.value)<>'number' or (e.value)::numeric<0 or (e.value)::numeric>100000)) then return false; end if;
      if r.value ? 'chal' and (pg_catalog.jsonb_typeof(r.value->'chal')<>'array' or pg_catalog.jsonb_array_length(r.value->'chal')>8
        or exists(select from pg_catalog.jsonb_array_elements(r.value->'chal') c where pg_catalog.jsonb_typeof(c)<>'string' or length(c #>> '{}')>16)) then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'ach') loop
      n:=n+1; if n>64 or r.key !~ '^[A-Za-z0-9]{1,24}$' or pg_catalog.jsonb_typeof(r.value)<>'number' then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'stats') loop
      n:=n+1; if n>32 or r.key !~ '^[A-Za-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value)<>'number' or (r.value)::numeric<0 or (r.value)::numeric>1000000000000 then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'skins') loop
      n:=n+1; if n>16 or r.key !~ '^[a-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value)<>'string' or length(r.value #>> '{}')>16 then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'prefs') loop
      n:=n+1; if n>16 or r.key !~ '^[A-Za-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value) not in ('number','boolean','string')
        or (pg_catalog.jsonb_typeof(r.value)='string' and length(r.value #>> '{}')>12) then return false; end if;
    end loop;
  else return false; end if;
  return true;
exception when others then return false;
end $$;
revoke all on function private.account_game_state_valid(text,jsonb) from public,anon,authenticated;

create or replace function public.account_game_state_sync(p_username text,p_code text,p_game text,p_revision bigint default null,p_state jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_me public.accounts%rowtype; v_row public.account_game_states%rowtype;
begin
  v_me:=public._social_require_account(p_username,p_code);
  if p_game is null or p_game not in ('sudoku','spioniro','skyward') then raise exception 'invalid game'; end if;
  if p_state is null then
    select * into v_row from public.account_game_states where user_id=v_me.id and game=p_game;
    return pg_catalog.jsonb_build_object('state',v_row.state,'revision',coalesce(v_row.revision,0),'conflict',false);
  end if;
  if p_revision is null or p_revision<0 or not private.account_game_state_valid(p_game,p_state) then raise exception 'invalid game state'; end if;
  insert into public.account_game_states(user_id,game) values(v_me.id,p_game) on conflict(user_id,game) do nothing;
  select * into v_row from public.account_game_states where user_id=v_me.id and game=p_game for update;
  if v_row.revision<>p_revision then
    return pg_catalog.jsonb_build_object('state',v_row.state,'revision',v_row.revision,'conflict',true);
  end if;
  update public.account_game_states set state=p_state,revision=revision+1,updated_at=pg_catalog.now() where user_id=v_me.id and game=p_game returning * into v_row;
  return pg_catalog.jsonb_build_object('state',v_row.state,'revision',v_row.revision,'conflict',false);
end $$;
revoke all on function public.account_game_state_sync(text,text,text,bigint,jsonb) from public;
grant execute on function public.account_game_state_sync(text,text,text,bigint,jsonb) to anon,authenticated;


-- #############################################################################
-- ## QUELLE: schema/72_room_reentry.sql
-- #############################################################################

-- Move an existing seat to a new device only after verifying account ownership.
-- Existing role/score/host flags and hidden round data stay attached to player_id.
-- Legacy token-only joins keep their original signatures for older clients.
create or replace function public.game_room_enter(
  p_game text,p_room_code text,p_player_id text,p_player_name text,p_avatar text,
  p_member_token uuid,p_username text,p_account_code text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare me public.accounts; r public.game_rooms; result jsonb;
begin
  me:=public._social_require_account(p_username,p_account_code);
  if p_player_id is distinct from (case when p_game='spioniro' then 'account:' else 'u:' end)||me.id::text or p_member_token is null then
    raise exception 'Dieser Platz gehört nicht zu deinem Konto.';
  end if;
  if p_game not in ('spioniro','draw','stille-post','geo') or p_game is null then raise exception 'Unbekanntes Spiel.'; end if;
  select * into r from public.game_rooms where game=p_game and code=upper(trim(p_room_code)) for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;

  -- The room lock serializes simultaneous entries, including pending join requests.
  -- Never disclose the previous device's token or add a second member row.
  update public.game_room_members set member_token=p_member_token
    where room_id=r.id and player_id=p_player_id and member_token<>p_member_token;
  if p_game='spioniro' then
    update private.spy_join_requests set member_token=p_member_token
      where room_id=r.id and player_id=p_player_id and member_token<>p_member_token;
    select to_jsonb(j) into result from public.spy_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  elsif p_game='draw' then
    select to_jsonb(j) into result from public.draw_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  elsif p_game='geo' then
    select to_jsonb(j) into result from public.geo_room_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  else
    select to_jsonb(j) into result from public.tel_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  end if;
  return result;
end $$;
revoke all on function public.game_room_enter(text,text,text,text,text,uuid,text,text) from public;
grant execute on function public.game_room_enter(text,text,text,text,text,uuid,text,text) to anon,authenticated;

notify pgrst,'reload schema';


-- #############################################################################
-- ## QUELLE: schema/73_geoguessr.sql
-- #############################################################################

-- =============================================================================
-- GEOGUESSR – Straßenansicht ansehen, Ort auf der Weltkarte tippen (5 Runden, max. 25.000 Punkte)
-- =============================================================================
-- Ablauf (Details: PROJEKT_DOKUMENTATION.md → „GeoGuessr“):
--   • Ortspool public.geo_locations (Seed: supabase/seed/geo_locations.sql aus games/geo/locations.js).
--   • Jede gewertete Partie (free/daily) legt der Server an und vergibt 10 Kandidaten in fester
--     Reihenfolge (plan). Der Client prüft je Kandidat die Street-View-Abdeckung und spielt die ersten
--     fünf verfügbaren; übersprungene Kandidaten merkt der Server (skipped), die Reihenfolge ist bindend.
--   • Daily: ein Plan je Tag (Europe/Berlin) für alle (geo_daily_plans), genau eine Partie je Account
--     und Tag (Unique-Index). Tipps sind endgültig, Fortschritt liegt serverseitig.
--   • geo_guess rechnet Entfernung (Haversine) und Punkte (5000 · e^(−km/1500), ≤ 25 m = 5000) selbst
--     aus – der Client sendet nur seinen Tipp. Formel identisch zu games/geo/logic.js.
--   • Bestenliste: beste abgeschlossene Partie je Account (global / Freunde) und Daily des Tages.
--     Gleiche Punkte → geringere Gesamtentfernung gewinnt; gleich + gleich → gleicher Rang (rank()).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   public.geo_locations     Ortspool (id, name, country, region, lat, lng, active)
--   public.geo_daily_plans   Kandidatenliste je Tag
--   public.geo_games         Partien (plan, rounds als JSON, Punkte, Entfernung, Status, Karte world/eu, Ortsart)
--   Ortsart (geo_locations.kind): 'town' = Städtenähe (Zufallsversatz 1–35 km), 'random' = gewürfelte, geprüfte Stelle
--   (games/geo/spots.js, ohne Versatz). Partien: town · random · mix (70 % Zufall). Daily und Lobby: nur 'town'.
--   private.geo_seen         zuletzt gesehene Orte je Spieler (Solo + Lobby) – gegen Wiederholungen
--
-- Auswahl (private.geo_pick_plan): je Land ein Ort, den die Spieler zuletzt nicht gesehen haben; Länder mit
-- vielen Orten häufiger (Gewicht √Anzahl), gerade gespielte seltener. EU-Modus: nur die 27 EU-Staaten,
-- zählt nicht für Rekord und „Alle“-/Freunde-Bestenliste.
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

create table if not exists public.geo_locations (
  id      integer primary key,
  name    text not null,
  country text not null,
  region  text not null,
  lat     double precision not null check (lat between -90 and 90),
  lng     double precision not null check (lng between -180 and 180),
  active  boolean not null default true
);
alter table public.geo_locations add column if not exists kind text not null default 'town';
alter table public.geo_locations drop constraint if exists geo_locations_kind_check;
alter table public.geo_locations add constraint geo_locations_kind_check check (kind in ('town', 'random'));
alter table public.geo_locations enable row level security;
revoke all on public.geo_locations from public, anon, authenticated;

create table if not exists public.geo_daily_plans (
  day          date primary key,
  location_ids integer[] not null,
  created_at   timestamptz not null default now()
);
alter table public.geo_daily_plans enable row level security;
revoke all on public.geo_daily_plans from public, anon, authenticated;

create table if not exists public.geo_games (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.accounts(id) on delete cascade,
  mode        text not null check (mode in ('free', 'daily')),
  day         date,
  plan        integer[] not null,
  rounds      jsonb not null default '[]'::jsonb,
  skipped     integer[] not null default '{}'::integer[],
  score       integer not null default 0 check (score between 0 and 25000),
  distance_m  double precision not null default 0,
  status      text not null default 'active' check (status in ('active', 'finished', 'abandoned')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  updated_at  timestamptz not null default now(),
  constraint geo_games_daily_day check ((mode = 'daily') = (day is not null))
);
create unique index if not exists geo_games_daily_once on public.geo_games(user_id, day) where mode = 'daily';
create index if not exists geo_games_user_idx on public.geo_games(user_id, status, started_at desc);
create index if not exists geo_games_best_idx on public.geo_games(user_id, score desc, distance_m) where status = 'finished';
create index if not exists geo_games_daily_idx on public.geo_games(day, score desc, distance_m) where mode = 'daily' and status = 'finished';
alter table public.geo_games enable row level security;
revoke all on public.geo_games from public, anon, authenticated;
alter table public.geo_games add column if not exists region text not null default 'world';
alter table public.geo_games drop constraint if exists geo_games_region_check;
alter table public.geo_games add constraint geo_games_region_check check (region in ('world', 'eu'));
alter table public.geo_games add column if not exists kind text not null default 'town';
alter table public.geo_games drop constraint if exists geo_games_kind_check;
alter table public.geo_games add constraint geo_games_kind_check check (kind in ('town', 'random', 'mix'));

-- Zuletzt gesehene Orte; player_key wie die Spieler-ID der Lobby ('u:<Account>' bzw. 'g:<Gast>')
create table if not exists private.geo_seen (
  player_key  text not null,
  location_id integer not null,
  at          timestamptz not null default now(),
  primary key (player_key, location_id)
);
create index if not exists geo_seen_recent_idx on private.geo_seen(player_key, at desc);
revoke all on private.geo_seen from public, anon, authenticated;
insert into private.geo_seen(player_key, location_id, at)
  select 'u:' || g.user_id::text, (e.r ->> 'loc')::integer, max(g.updated_at)
  from public.geo_games g cross join lateral pg_catalog.jsonb_array_elements(g.rounds) e(r)
  where g.updated_at > pg_catalog.now() - interval '120 days'
  group by 1, 2
on conflict do nothing;

-- ── Rechnen (identisch zu games/geo/logic.js) ─────────────────────────────────
create or replace function private.geo_distance_m(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371.0088 * 1000 * pg_catalog.atan2(pg_catalog.sqrt(a), pg_catalog.sqrt(1 - a)) from (
    select pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_lat2 - p_lat1) / 2), 2)
         + pg_catalog.cos(pg_catalog.radians(p_lat1)) * pg_catalog.cos(pg_catalog.radians(p_lat2))
         * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_lng2 - p_lng1) / 2), 2) as a
  ) x
$$;

create or replace function private.geo_points(p_dist_m double precision)
returns integer language sql immutable set search_path = '' as $$
  select case when p_dist_m <= 25 then 5000
              else least(5000, greatest(0, pg_catalog.round(5000 * pg_catalog.exp(-(p_dist_m / 1000) / 1500))::integer)) end
$$;

create or replace function private.geo_plan_json(p_ids integer[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', l.lat, 'lng', l.lng) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
$$;

-- Zufallsversatz um einen Pool-Ort (identisch zu GeoLogic.offsetPoint): 1–35 km (Kleinstaaten weniger, private.geo_max_km),
-- flächengleich, Richtung 0–360°. Deterministisch aus p_seed → Daily für alle gleich, jede freie Partie eigene Punkte.
create or replace function private.geo_max_km(p_country text)
returns double precision language sql immutable set search_path = '' as $$
  select (case p_country
    when 'Monaco' then 2
    when 'Macau' then 3
    when 'Andorra' then 5
    when 'Malta' then 8
    when 'Hongkong' then 8
    when 'Singapur' then 8
    when 'Luxemburg' then 10
    when 'Brunei' then 10
    when 'Israel' then 15
    when 'Montenegro' then 15
    when 'Katar' then 20
    when 'Zypern' then 20
    when 'Slowenien' then 20
    when 'Puerto Rico' then 25
    when 'Ruanda' then 25
    when 'Belgien' then 25
    else 35 end)::double precision
$$;

create or replace function private.geo_offset(p_seed text, p_lat double precision, p_lng double precision, p_max_km double precision)
returns double precision[] language plpgsql immutable set search_path = '' as $$
declare
  h text := pg_catalog.md5(p_seed);
  u1 double precision := ('x' || pg_catalog.substr(h, 1, 7))::bit(28)::integer / 268435455.0;
  u2 double precision := ('x' || pg_catalog.substr(h, 8, 7))::bit(28)::integer / 268435455.0;
  hi double precision := least(35, coalesce(p_max_km, 35));
  lo double precision := least(1, hi / 4);
  d double precision := (lo + pg_catalog.sqrt(u1) * (hi - lo)) / 6371.0088;
  b double precision := 2 * pg_catalog.pi() * u2;
  la1 double precision := pg_catalog.radians(p_lat); lo1 double precision := pg_catalog.radians(p_lng);
  la2 double precision; lo2 double precision;
begin
  la2 := pg_catalog.asin(pg_catalog.sin(la1) * pg_catalog.cos(d) + pg_catalog.cos(la1) * pg_catalog.sin(d) * pg_catalog.cos(b));
  lo2 := lo1 + pg_catalog.atan2(pg_catalog.sin(b) * pg_catalog.sin(d) * pg_catalog.cos(la1), pg_catalog.cos(d) - pg_catalog.sin(la1) * pg_catalog.sin(la2));
  return array[pg_catalog.degrees(la2), ((pg_catalog.degrees(lo2) + 540)::numeric % 360)::double precision - 180];
end $$;

-- Seed einer Partie: Daily = Tag (alle gleich), freie Partie = Partie-ID
create or replace function private.geo_game_seed(p_mode text, p_day date, p_id uuid)
returns text language sql immutable set search_path = '' as $$
  select case when p_mode = 'daily' then 'daily:' || p_day::text else 'game:' || p_id::text end
$$;

-- Plan mit Zufallspunkten. Abwärtskompatibel: lat/lng = Pool-Ort wie früher (ältere Clients suchen dort),
-- olat/olng = Zufallspunkt, alt = zwei Ersatzpunkte (neue Clients, GeoLogic.normalizePlan)
create or replace function private.geo_plan_json_seeded(p_ids integer[], p_seed text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', l.lat, 'lng', l.lng,
           'olat', case when l.kind = 'random' then l.lat else o2.p[1] end, 'olng', case when l.kind = 'random' then l.lng else o2.p[2] end,
           'alt', case when l.kind = 'random' then '[]'::jsonb else pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(o2.b), pg_catalog.to_jsonb(o2.c)) end) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
  cross join lateral (select private.geo_offset(p_seed || ':' || l.id::text, l.lat, l.lng, private.geo_max_km(l.country)) as p,
                             private.geo_offset(p_seed || ':' || l.id::text || ':b', l.lat, l.lng, private.geo_max_km(l.country) * 0.6) as b,
                             private.geo_offset(p_seed || ':' || l.id::text || ':c', l.lat, l.lng, private.geo_max_km(l.country) * 0.3) as c) o2
$$;

create or replace function private.geo_game_json(g public.geo_games)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'mode', g.mode, 'region', g.region, 'kind', g.kind, 'day', g.day, 'plan', private.geo_plan_json_seeded(g.plan, private.geo_game_seed(g.mode, g.day, g.id)), 'rounds', g.rounds,
    'skipped', pg_catalog.to_jsonb(g.skipped), 'score', g.score, 'distance_m', pg_catalog.round(g.distance_m::numeric)::integer,
    'status', g.status, 'started_at', g.started_at, 'finished_at', g.finished_at)
$$;

-- EU-Modus: die 27 Mitgliedstaaten (= GeoLogic.EU_COUNTRIES)
create or replace function private.geo_is_eu(p_country text)
returns boolean language sql immutable set search_path = '' as $$
  select p_country in ('Belgien', 'Bulgarien', 'Dänemark', 'Deutschland', 'Estland', 'Finnland', 'Frankreich', 'Griechenland', 'Irland', 'Italien', 'Kroatien', 'Lettland', 'Litauen', 'Luxemburg', 'Malta', 'Niederlande', 'Österreich', 'Polen', 'Portugal', 'Rumänien', 'Schweden', 'Slowakei', 'Slowenien', 'Spanien', 'Tschechien', 'Ungarn', 'Zypern')
$$;

-- Tagesplan: 20 Kandidaten aus 20 Ländern, möglichst ohne die Orte der letzten 45 Tage; Reihenfolge aus md5(Tag) –
-- einmal gespeichert, danach fix.
create or replace function private.geo_daily_plan(p_day date)
returns integer[] language plpgsql set search_path = '' as $$
declare v_ids integer[];
begin
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  if v_ids is not null then return v_ids; end if;
  v_ids := array(
    with used as (
      select distinct u.id from public.geo_daily_plans d cross join lateral pg_catalog.unnest(d.location_ids) u(id)
      where d.day < p_day and d.day >= p_day - 45
    ), per_country as (
      select distinct on (l.country) l.id, l.country, (u.id is not null) as old,
             pg_catalog.count(*) over (partition by l.country) as total
      from public.geo_locations l left join used u on u.id = l.id
      where l.active and l.kind = 'town'
      order by l.country, (u.id is not null), pg_catalog.md5(p_day::text || ':' || l.id::text)
    )
    select c.id from per_country c
    order by c.old, -pg_catalog.ln((('x' || pg_catalog.substr(pg_catalog.md5(p_day::text || ':' || c.country), 1, 7))::bit(28)::integer + 1) / 268435457.0::double precision)
                    / pg_catalog.sqrt(c.total::double precision)
    limit 20);
  if coalesce(pg_catalog.array_length(v_ids, 1), 0) < 5 then raise exception 'geo: zu wenige Orte im Pool'; end if;
  insert into public.geo_daily_plans(day, location_ids) values (p_day, v_ids) on conflict (day) do nothing;
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  return v_ids;
end $$;

-- Zufallsplan: p_n Orte aus verschiedenen Ländern, abgestimmt auf das, was die Spieler zuletzt gesehen haben
drop function if exists private.geo_random_plan();
drop function if exists private.geo_pick_plan(text[], text, integer[], integer);
create or replace function private.geo_pick_plan(p_players text[], p_region text, p_exclude integer[], p_n integer, p_kind text default 'town')
returns integer[] language sql volatile set search_path = '' as $$
  with seen as (
    select s.location_id as id, pg_catalog.max(s.at) as at from private.geo_seen s
    where s.player_key = any(p_players) group by s.location_id
    order by pg_catalog.max(s.at) desc limit 200
  ), recent as (
    select l.country, pg_catalog.count(*) as n from (select id from seen order by at desc limit 10) x
    join public.geo_locations l on l.id = x.id group by l.country
  ), pool as (
    select l.id, l.country, l.kind, s.at, pg_catalog.count(*) over (partition by l.country) as total,
           pg_catalog.count(*) over (partition by l.country, l.kind) as same_kind
    from public.geo_locations l left join seen s on s.id = l.id
    where l.active and (p_region is distinct from 'eu' or private.geo_is_eu(l.country))
      and (p_kind = 'mix' or l.kind = case when p_kind = 'random' then 'random' else 'town' end)
      and not (l.id = any(coalesce(p_exclude, '{}'::integer[])))
  ), per_country as (
    -- gemischt: je Land zu 70 % eine Zufallsstelle, zu 30 % ein Stadtort
    select distinct on (p.country) p.id, p.country, p.at, p.total
    from pool p
    order by p.country, p.at asc nulls first,
      -pg_catalog.ln(1 - pg_catalog.random()) / ((case when p_kind <> 'mix' then 1.0 when p.kind = 'random' then 0.7 else 0.3 end) / p.same_kind)
  )
  select array(
    select c.id from per_country c left join recent r on r.country = c.country
    order by (c.at is not null), -pg_catalog.ln(1 - pg_catalog.random()) / (pg_catalog.sqrt(c.total::double precision) / (1 + coalesce(r.n, 0)))
    limit p_n)
$$;

-- Jede gewertete Runde als gesehen merken
create or replace function private.geo_remember_rounds()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.jsonb_array_length(new.rounds) > pg_catalog.jsonb_array_length(old.rounds) then
    insert into private.geo_seen(player_key, location_id, at)
    values ('u:' || new.user_id::text, (new.rounds -> (pg_catalog.jsonb_array_length(new.rounds) - 1) ->> 'loc')::integer, pg_catalog.now())
    on conflict (player_key, location_id) do update set at = excluded.at;
  end if;
  return new;
end $$;
drop trigger if exists geo_remember_rounds on public.geo_games;
create trigger geo_remember_rounds after update of rounds on public.geo_games
  for each row execute function private.geo_remember_rounds();

create or replace function private.geo_row_json(p_user uuid, p_rank bigint, p_score integer, p_distance double precision, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'distance_m', pg_catalog.round(p_distance::numeric)::integer, 'at', p_at, 'me', a.id = p_me)
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.geo_distance_m(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function private.geo_points(double precision) from public, anon, authenticated;
revoke execute on function private.geo_plan_json(integer[]) from public, anon, authenticated;
revoke execute on function private.geo_offset(text, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function private.geo_max_km(text) from public, anon, authenticated;
revoke execute on function private.geo_game_seed(text, date, uuid) from public, anon, authenticated;
revoke execute on function private.geo_plan_json_seeded(integer[], text) from public, anon, authenticated;
revoke execute on function private.geo_game_json(public.geo_games) from public, anon, authenticated;
revoke execute on function private.geo_daily_plan(date) from public, anon, authenticated;
revoke execute on function private.geo_is_eu(text) from public, anon, authenticated;
revoke execute on function private.geo_pick_plan(text[], text, integer[], integer, text) from public, anon, authenticated;
revoke execute on function private.geo_remember_rounds() from public, anon, authenticated;
revoke execute on function private.geo_row_json(uuid, bigint, integer, double precision, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden (legt die Daily-Partie des Tages an, liefert laufende freie Partie + Rekord) ──
create or replace function public.geo_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_daily public.geo_games%rowtype; v_free public.geo_games%rowtype; v_best jsonb;
begin
  v_me := public._social_require_account(p_username, p_code);
  insert into public.geo_games(user_id, mode, day, plan) values (v_me.id, 'daily', v_today, private.geo_daily_plan(v_today))
    on conflict (user_id, day) where mode = 'daily' do nothing;
  select * into v_daily from public.geo_games where user_id = v_me.id and mode = 'daily' and day = v_today;
  select * into v_free from public.geo_games where user_id = v_me.id and mode = 'free' and status = 'active' order by started_at desc limit 1;
  select jsonb_build_object('score', g.score, 'distance_m', round(g.distance_m::numeric)::integer, 'at', g.finished_at) into v_best
    from public.geo_games g where g.user_id = v_me.id and g.status = 'finished' and g.region = 'world' order by g.score desc, g.distance_m asc, g.finished_at asc limit 1;
  return jsonb_build_object('day', v_today, 'daily', private.geo_game_json(v_daily),
    'free', case when v_free.id is null then null else private.geo_game_json(v_free) end, 'best', v_best);
end $$;

-- ── RPC: neue freie Partie (bricht eine laufende freie Partie ab) ─────────────
drop function if exists public.geo_game_start(text, text);
drop function if exists public.geo_game_start(text, text, text);
create or replace function public.geo_game_start(p_username text, p_code text, p_region text default 'world', p_kind text default 'town')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_g public.geo_games%rowtype; v_region text := case when p_region = 'eu' then 'eu' else 'world' end;
  v_kind text := case when p_kind in ('random', 'mix') then p_kind else 'town' end;
begin
  v_me := public._social_require_account(p_username, p_code);
  update public.geo_games set status = 'abandoned', updated_at = now() where user_id = v_me.id and mode = 'free' and status = 'active';
  insert into public.geo_games(user_id, mode, region, kind, plan)
    values (v_me.id, 'free', v_region, v_kind, private.geo_pick_plan(array['u:' || v_me.id::text], v_region, '{}'::integer[], 20, v_kind)) returning * into v_g;
  if coalesce(array_length(v_g.plan, 1), 0) < 5 then raise exception 'geo: zu wenige Orte im Pool'; end if;
  return private.geo_game_json(v_g);
end $$;

-- ── RPC: freie Partie abbrechen (Daily-Partien lassen sich nicht abbrechen) ────
create or replace function public.geo_game_abandon(p_username text, p_code text, p_game_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_n integer;
begin
  v_me := public._social_require_account(p_username, p_code);
  update public.geo_games set status = 'abandoned', updated_at = now()
    where id = p_game_id and user_id = v_me.id and mode = 'free' and status = 'active';
  get diagnostics v_n = row_count;
  return jsonb_build_object('status', case when v_n > 0 then 'ok' else 'noop' end);
end $$;

-- ── RPC: Tipp abgeben ─────────────────────────────────────────────────────────
-- p_round = Rundennummer (1–5), p_location_id = gespielter Kandidat, p_lat/p_lng = Tipp,
-- p_pano_lat/p_pano_lng = gefundene Panorama-Position (zählt nur, wenn ≤ 1,5 km vom Ort entfernt).
-- Idempotent: dieselbe Runde mit demselben Ort noch einmal → unverändertes Ergebnis.
create or replace function public.geo_guess(
  p_username text, p_code text, p_game_id uuid, p_round integer, p_location_id integer,
  p_lat double precision, p_lng double precision, p_pano_lat double precision default null, p_pano_lng double precision default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype; v_g public.geo_games%rowtype; v_loc public.geo_locations%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_n integer; v_idx integer; v_last integer := 0; v_i integer; v_existing jsonb;
  v_tlat double precision; v_tlng double precision; v_dist double precision; v_points integer; v_round jsonb; v_skip integer[] := '{}';
  v_off double precision[]; v_alt_b double precision[]; v_alt_c double precision[]; v_seed text;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into v_g from public.geo_games where id = p_game_id and user_id = v_me.id for update;
  if not found then raise exception 'geo: Partie nicht gefunden'; end if;
  v_n := jsonb_array_length(v_g.rounds);
  if p_round is null or p_round < 1 or p_round > 5 then raise exception 'geo: ungültige Runde'; end if;
  if p_round <= v_n then
    v_existing := v_g.rounds -> (p_round - 1);
    if (v_existing ->> 'loc')::integer = p_location_id then
      return jsonb_build_object('status', 'ok', 'repeat', true, 'round', v_existing, 'game', private.geo_game_json(v_g));
    end if;
    raise exception 'geo: Runde bereits abgegeben';
  end if;
  if v_g.status <> 'active' then raise exception 'geo: Partie ist beendet'; end if;
  if v_g.mode = 'daily' and v_g.day not in (v_today, v_today - 1) then raise exception 'geo: Daily abgelaufen'; end if;
  if p_round <> v_n + 1 then raise exception 'geo: falsche Runde'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'geo: ungültiger Tipp'; end if;
  v_idx := array_position(v_g.plan, p_location_id);
  if v_idx is null then raise exception 'geo: Ort gehört nicht zur Partie'; end if;
  for v_i in 1..coalesce(array_length(v_g.plan, 1), 0) loop
    if v_g.plan[v_i] = any(v_g.skipped) or exists (select 1 from jsonb_array_elements(v_g.rounds) r where (r ->> 'loc')::integer = v_g.plan[v_i]) then v_last := v_i; end if;
  end loop;
  if v_idx <= v_last then raise exception 'geo: Reihenfolge der Orte verletzt'; end if;
  for v_i in (v_last + 1)..(v_idx - 1) loop v_skip := v_skip || v_g.plan[v_i]; end loop;   -- übersprungene Kandidaten (keine Abdeckung)
  select * into v_loc from public.geo_locations where id = p_location_id;
  if not found then raise exception 'geo: Ort unbekannt'; end if;
  -- Ziel = gefundenes Panorama, wenn es ≤ 6,5 km am Zufallspunkt dieser Partie (Suchradius 6 km) oder ≤ 1,5 km am Pool-Ort (Rückfall) liegt
  v_seed := private.geo_game_seed(v_g.mode, v_g.day, v_g.id) || ':' || v_loc.id::text;
  v_off := private.geo_offset(v_seed, v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country));
  v_alt_b := private.geo_offset(v_seed || ':b', v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country) * 0.6);
  v_alt_c := private.geo_offset(v_seed || ':c', v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country) * 0.3);
  if v_loc.kind = 'random' then v_off := array[v_loc.lat, v_loc.lng]; v_alt_b := v_off; v_alt_c := v_off; end if;
  v_tlat := v_off[1]; v_tlng := v_off[2];
  if p_pano_lat is not null and p_pano_lng is not null and p_pano_lat between -90 and 90 and p_pano_lng between -180 and 180
     and (private.geo_distance_m(v_off[1], v_off[2], p_pano_lat, p_pano_lng) <= 6500
          or private.geo_distance_m(v_alt_b[1], v_alt_b[2], p_pano_lat, p_pano_lng) <= 6500
          or private.geo_distance_m(v_alt_c[1], v_alt_c[2], p_pano_lat, p_pano_lng) <= 6500
          or private.geo_distance_m(v_loc.lat, v_loc.lng, p_pano_lat, p_pano_lng) <= 1500) then
    v_tlat := p_pano_lat; v_tlng := p_pano_lng;
  end if;
  v_dist := private.geo_distance_m(v_tlat, v_tlng, p_lat, p_lng);
  v_points := private.geo_points(v_dist);
  v_round := jsonb_build_object('n', v_n + 1, 'loc', v_loc.id, 'lat', v_tlat, 'lng', v_tlng, 'glat', p_lat, 'glng', p_lng,
    'dist_m', round(v_dist::numeric)::integer, 'points', v_points, 'at', now(), 'name', v_loc.name, 'country', v_loc.country);
  update public.geo_games set
    rounds = rounds || v_round, skipped = skipped || v_skip, score = score + v_points, distance_m = distance_m + round(v_dist::numeric),
    status = case when v_n + 1 >= 5 then 'finished' else 'active' end, finished_at = case when v_n + 1 >= 5 then now() else null end, updated_at = now()
    where id = v_g.id returning * into v_g;
  return jsonb_build_object('status', 'ok', 'repeat', false, 'round', v_round, 'game', private.geo_game_json(v_g));
end $$;

-- ── RPC: Bestenliste (global = beste Partie je Account, friends = eigene + bestätigte Freunde,
--    daily = Daily heute, daily_friends = Daily heute nur Freunde + ich) ──
create or replace function public.geo_leaderboard(
  p_username text, p_code text, p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_scope not in ('global', 'friends', 'daily', 'daily_friends') then raise exception 'geo: unbekannte Ansicht'; end if;
  if v_scope in ('friends', 'daily_friends') and v_me is null then raise exception 'geo: Anmeldung nötig'; end if;

  with scores as (
    select x.user_id, x.score, x.distance_m, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.distance_m, g.finished_at as at
      from public.geo_games g
      where v_scope in ('global', 'friends') and g.status = 'finished' and g.region = 'world'
        and (v_scope = 'global' or g.user_id = v_me
             or (public._social_are_friends(v_me, g.user_id) and not public._social_is_blocked(v_me, g.user_id)))
      order by g.user_id, g.score desc, g.distance_m asc, g.finished_at asc
    ) x
    union all
    select g.user_id, g.score, g.distance_m, g.finished_at
      from public.geo_games g
      where v_scope in ('daily', 'daily_friends') and g.mode = 'daily' and g.day = v_today and g.status = 'finished'
        and (v_scope = 'daily' or g.user_id = v_me
             or (public._social_are_friends(v_me, g.user_id) and not public._social_is_blocked(v_me, g.user_id)))
  ), ranked as (
    select s.user_id, s.score, s.distance_m, s.at,
           rank() over (order by s.score desc, s.distance_m asc) as rnk,
           row_number() over (order by s.score desc, s.distance_m asc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
  )
  select
    (select coalesce(jsonb_agg(private.geo_row_json(r.user_id, r.rnk, r.score, r.distance_m, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.geo_row_json(r.user_id, r.rnk, r.score, r.distance_m, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'day', v_today);
end $$;

revoke execute on function public.geo_state(text, text) from public;
revoke execute on function public.geo_game_start(text, text, text, text) from public;
revoke execute on function public.geo_game_abandon(text, text, uuid) from public;
revoke execute on function public.geo_guess(text, text, uuid, integer, integer, double precision, double precision, double precision, double precision) from public;
revoke execute on function public.geo_leaderboard(text, text, text, integer, integer) from public;
grant execute on function public.geo_state(text, text) to anon, authenticated;
grant execute on function public.geo_game_start(text, text, text, text) to anon, authenticated;
grant execute on function public.geo_game_abandon(text, text, uuid) to anon, authenticated;
grant execute on function public.geo_guess(text, text, uuid, integer, integer, double precision, double precision, double precision, double precision) to anon, authenticated;
grant execute on function public.geo_leaderboard(text, text, text, integer, integer) to anon, authenticated;

-- ── RPC: Daily – Ergebnisse der Freunde für eine Runde ────────────────────────
-- Erst nach dem eigenen Tipp dieser Runde (kein Spoiler). Liefert bestätigte, nicht blockierte Freunde, die diese
-- Runde des heutigen Dailys schon gespielt haben (Tipp, Entfernung, Punkte), nächste zuerst.
create or replace function public.geo_daily_round(p_username text, p_code text, p_round integer)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_mine public.geo_games%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_round is null or p_round not between 1 and 5 then raise exception 'geo: ungültige Runde'; end if;
  select * into v_mine from public.geo_games where user_id = v_me.id and mode = 'daily' and day = v_today;
  if not found or jsonb_array_length(v_mine.rounds) < p_round then raise exception 'geo: erst nach deinem Tipp'; end if;
  return jsonb_build_object('round', p_round, 'rows', coalesce((
    select jsonb_agg(private.geo_row_json(g.user_id, null, g.score, g.distance_m, g.updated_at, v_me.id)
                     || jsonb_build_object('round', g.rounds -> (p_round - 1))
                     order by (g.rounds -> (p_round - 1) ->> 'dist_m')::integer, g.user_id)
    from public.geo_games g join public.accounts a on a.id = g.user_id
    where g.mode = 'daily' and g.day = v_today and g.user_id <> v_me.id and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      and jsonb_array_length(g.rounds) >= p_round
      and public._social_are_friends(v_me.id, g.user_id) and not public._social_is_blocked(v_me.id, g.user_id)
  ), '[]'::jsonb));
end $$;

revoke execute on function public.geo_daily_round(text, text, integer) from public;
grant execute on function public.geo_daily_round(text, text, integer) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/74_geo_rooms.sql
-- #############################################################################

-- =============================================================================
-- GEOGUESSR ONLINE – Lobbys gegen andere (game_rooms mit game = 'geo'), serverseitig autoritativ
-- =============================================================================
-- Gleiches System wie Zeichnen & Raten (62_draw_guess.sql): Raumcode, Host, Einstellungen, Countdown,
-- Kick, Host-Übergabe, Wiedereintritt, Zuschauer (ausgeschiedene Spieler). Ablauf je Runde:
--   round  (Countdown bis startAt, dann Tippen bis deadline oder bis alle aktiven Spieler getippt haben)
--   → reveal (Auflösung aller Tipps, nach 7 s geht es automatisch weiter) → nächste Runde … → final.
--
-- Vertraulichkeit/Autorität:
--   • Der Plan (Orte, Panorama, Zielkoordinate) liegt nur in private.geo_room_plan. Im Raumzustand steht nur
--     die Panorama-ID der laufenden Runde; Ort, Land und Koordinate kommen erst mit der Auflösung.
--   • Tipps liegen bis zur Auflösung nur in private.geo_room_guesses – niemand sieht die Tipps der anderen.
--   • Entfernung und Punkte rechnet der Server (private.geo_distance_m / geo_points aus 73_geoguessr.sql).
--   • Zeitgesteuerte Übergänge führt geo_room_sync aus (jeder Client ruft es regelmäßig auf, idempotent).
--   • Ein Trigger sperrt Geo-Räume für die generischen RPCs (game_room_set_state/-join/-create).
--   • Der Host prüft die Street-View-Abdeckung im Browser (Server kennt keinen Google-Zugang) und übergibt
--     den Plan an geo_room_start; die Kandidaten wählt der Server (geo_room_candidates, 12 verschiedene Länder).
--
-- Modi (wie bei GeoGuessr-Duellen):
--   • Punkte: feste Rundenzahl, Summe der Rundenpunkte entscheidet.
--   • Duell (Leben/HP): jede Seite startet mit 3.000/6.000/10.000 Leben. Nach jeder Runde verlieren alle, die nicht
--     den besten Tipp hatten, Leben = (bester Rundenwert − eigener Wert) × Multiplikator. Der Multiplikator steigt
--     alle zwei Runden um 0,5 (Runde 1–2 ×1, 3–4 ×1,5, 5–6 ×2 …). Bei 0 Leben scheidet die Seite aus; es gewinnt die
--     letzte Seite, nach der Maximalzahl Runden die mit den meisten Leben.
--   • Teams (optional, 2 Teams Rot/Blau): Ein Team zählt mit dem besten Tipp seiner Mitglieder und teilt sich die Leben.
--   • Eile-Timer (optional): Nach dem ersten Tipp bleiben den anderen höchstens rushSec Sekunden (5–120).
--   • Einstellungen wie GeoGuessr: Bewegung (move/nomove/nmpz), Leben 1.000–50.000, Rundenzeit, Zeit nach dem ersten Tipp,
--     Schadensmultiplikator (off/slow/fast/rapid), individuelle Multiplikatoren (nur der Rundensieger erhöht seinen eigenen)
--     und Rundenlimit; im Duell 0 = unbegrenzt (bis eine Seite 0 Leben hat, Plan wird per geo_room_extend nachgelegt, max. 50).
--   • Karte: Welt oder Europäische Union (settings.region). Kandidaten meiden, was die Spieler im Raum zuletzt
--     gesehen haben (private.geo_seen) und was im Raum schon geplant war (private.geo_room_used, auch bei Revanchen).
-- Keine Bestenlisten-Wertung (nur Freundesrunden).
--
-- Setzt 62_draw_guess.sql (private.draw_int/draw_bool), 63_room_codes.sql und 73_geoguessr.sql voraus.
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw','stille-post','geo'));

-- ── Tabellen (kein Zugriff von außen) ─────────────────────────────────────────
create table if not exists private.geo_room_plan (
  room_id     uuid not null references public.game_rooms(id) on delete cascade,
  round_no    integer not null,
  location_id integer not null,
  pano        text not null,
  tlat        double precision not null,
  tlng        double precision not null,
  primary key (room_id, round_no)
);
create table if not exists private.geo_room_guesses (
  room_id   uuid not null references public.game_rooms(id) on delete cascade,
  round_no  integer not null,
  player_id text not null,
  lat       double precision not null,
  lng       double precision not null,
  at        timestamptz not null default now(),
  primary key (room_id, round_no, player_id)
);
revoke all on private.geo_room_plan, private.geo_room_guesses from public, anon, authenticated;
-- Schon einmal geplante Orte eines Raums (privat: die IDs würden den Ort verraten)
create table if not exists private.geo_room_used (
  room_id     uuid not null references public.game_rooms(id) on delete cascade,
  location_id integer not null,
  primary key (room_id, location_id)
);
revoke all on private.geo_room_used from public, anon, authenticated;

-- ── Schutz-Trigger: Geo-Räume nur über geo_room_*-RPCs ────────────────────────
create or replace function private.geo_guard_room() returns trigger language plpgsql set search_path='' as $$
begin
  if ((tg_op = 'INSERT' and new.game = 'geo') or (tg_op = 'UPDATE' and old.game = 'geo'))
     and coalesce(pg_catalog.current_setting('spioniro.geo_rpc', true), '') <> '1' then
    raise exception 'GeoGuessr-Räume nur über geo_room_*-RPCs';
  end if;
  return new;
end $$;
drop trigger if exists geo_guard_room on public.game_rooms;
create trigger geo_guard_room before insert or update on public.game_rooms
  for each row execute function private.geo_guard_room();

create or replace function private.geo_guard_member() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce(pg_catalog.current_setting('spioniro.geo_rpc', true), '') <> '1'
     and exists (select 1 from public.game_rooms r where r.id = new.room_id and r.game = 'geo') then
    raise exception 'Beitritt nur über geo_room_join';
  end if;
  return new;
end $$;
drop trigger if exists geo_guard_member on public.game_room_members;
create trigger geo_guard_member before insert on public.game_room_members
  for each row execute function private.geo_guard_member();

-- ── Hilfsfunktionen ───────────────────────────────────────────────────────────
create or replace function private.geo_ms() returns bigint language sql volatile set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

create or replace function private.geo_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare t int; hp int; o jsonb := coalesce(p_old, '{}'::jsonb); i jsonb := coalesce(p_in, '{}'::jsonb);
  m text; tm int; rd int; mm text; rs int; mu text; rg text;
begin
  -- Karte: world oder eu (nur Europäische Union)
  rg := coalesce(nullif(i->>'region', ''), o->>'region', 'world');
  if rg not in ('world', 'eu') then rg := coalesce(nullif(o->>'region', ''), 'world'); end if;
  if rg not in ('world', 'eu') then rg := 'world'; end if;
  -- Standard (ab 15.11.2026): Duell, unbegrenzte Runden, keine Rundenzeit (Eile-Timer nach dem ersten Tipp bleibt)
  m := coalesce(nullif(i->>'mode', ''), o->>'mode', 'duel');
  if m not in ('points', 'duel') then m := coalesce(nullif(o->>'mode', ''), 'duel'); end if;
  if m not in ('points', 'duel') then m := 'duel'; end if;
  t := private.draw_int(i->'time', private.draw_int(o->'time', case when m = 'duel' then 0 else 60 end));
  if t <> 0 and t not between 10 and 600 then t := private.draw_int(o->'time', 60); end if;
  if t <> 0 and t not between 10 and 600 then t := 60; end if;
  hp := private.draw_int(i->'hp', private.draw_int(o->'hp', 6000));
  if hp not between 1000 and 50000 then hp := private.draw_int(o->'hp', 6000); end if;
  if hp not between 1000 and 50000 then hp := 6000; end if;
  tm := private.draw_int(i->'teams', private.draw_int(o->'teams', 0));
  if tm not in (0, 2) then tm := private.draw_int(o->'teams', 0); end if;
  if tm not in (0, 2) then tm := 0; end if;
  -- Runden: 3–10; 0 = unbegrenzt (nur im Duell: gespielt wird, bis eine Seite 0 Leben hat)
  rd := private.draw_int(i->'rounds', private.draw_int(o->'rounds', case when m = 'duel' then 0 else 5 end));
  if rd = 0 and m = 'duel' then rd := 0; else rd := greatest(3, least(10, case when rd = 0 then 5 else rd end)); end if;
  -- Bewegung wie bei GeoGuessr: move (Bewegen, Drehen, Zoomen), nomove (nur Drehen und Zoomen), nmpz (alles gesperrt)
  mm := nullif(i->>'mm', '');
  if mm not in ('move', 'nomove', 'nmpz') then mm := null; end if;
  mm := coalesce(mm,
    case when i ? 'move' then (case when private.draw_bool(i->'move', true) then 'move' else 'nomove' end) end,
    nullif(o->>'mm', ''),
    case when o ? 'move' then (case when private.draw_bool(o->'move', true) then 'move' else 'nomove' end) end, 'move');
  if mm not in ('move', 'nomove', 'nmpz') then mm := 'move'; end if;
  -- Zeit nach dem ersten Tipp in Sekunden (0 = aus)
  rs := case
    when i ? 'rushSec' then private.draw_int(i->'rushSec', 15)
    when i ? 'rush' then (case when private.draw_bool(i->'rush', true) then coalesce(nullif(private.draw_int(o->'rushSec', 15), 0), 15) else 0 end)
    when o ? 'rushSec' then private.draw_int(o->'rushSec', 15)
    when o ? 'rush' then (case when private.draw_bool(o->'rush', true) then 15 else 0 end)
    else 15 end;
  if rs <> 0 and rs not between 5 and 120 then rs := 15; end if;
  -- Schadensmultiplikator: off ×1 fest, slow +0,5 alle 2 Runden, fast +0,5 je Runde, rapid +1 je Runde
  mu := coalesce(nullif(i->>'multMode', ''), o->>'multMode', 'slow');
  if mu not in ('off', 'slow', 'fast', 'rapid') then mu := coalesce(nullif(o->>'multMode', ''), 'slow'); end if;
  if mu not in ('off', 'slow', 'fast', 'rapid') then mu := 'slow'; end if;
  return jsonb_build_object(
    'region', rg, 'rounds', rd, 'time', t,
    'move', mm = 'move', 'mm', mm,
    'mode', m, 'hp', hp, 'teams', tm,
    'rush', rs > 0, 'rushSec', rs,
    'multMode', mu, 'indiv', private.draw_bool(i->'indiv', private.draw_bool(o->'indiv', false)));
end $$;

-- Mitglied prüfen, Raum sperren, Heartbeat. Setzt das RPC-Flag für die Schutz-Trigger.
create or replace function private.geo_member(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'geo' for update;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  perform pg_catalog.set_config('spioniro.geo_rpc', '1', true);
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

create or replace function private.geo_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = pg_catalog.now()
  where id = p_room returning version $$;

create or replace function private.geo_is_active(p_room uuid, p_player text, p_secs int default 30) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player
    and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs)) $$;

create or replace function private.geo_active(p_room uuid, p_secs int default 30) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at, m.player_id), '{}') from public.game_room_members m
  where m.room_id = p_room and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs) $$;

-- Mitspieler der laufenden Partie, die noch nicht ausgeschieden sind (Reihenfolge wie beim Start)
create or replace function private.geo_alive(s jsonb) returns text[]
language sql immutable set search_path='' as $$
  select coalesce(array_agg(t.p #>> '{}' order by t.ord), '{}')
  from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) with ordinality as t(p, ord)
  where not (coalesce(s->'out', '{}'::jsonb) ? (t.p #>> '{}')) $$;

-- „Seite“ eines Spielers: bei Teams 'T0'/'T1', sonst die Spieler-ID
create or replace function private.geo_unit(s jsonb, p_player text) returns text
language sql immutable set search_path='' as $$
  select case when coalesce((s#>>'{settings,teams}')::int, 0) = 2 then 'T' || coalesce(s#>>array['teams', p_player], '0') else p_player end $$;

-- Seiten, die noch mindestens einen Spieler im Spiel haben
create or replace function private.geo_alive_units(s jsonb) returns text[]
language sql immutable set search_path='' as $$
  select coalesce(array_agg(distinct private.geo_unit(s, p)), '{}') from unnest(private.geo_alive(s)) p $$;

-- Schadensmultiplikator je Runde (wie GeoGuessr-Duelle): 1, 1, 1,5, 1,5, 2, 2, 2,5 …
drop function if exists private.geo_mult(int);
create or replace function private.geo_mult(p_round int, p_mode text default 'slow') returns numeric
language sql immutable set search_path='' as $$
  select case coalesce(p_mode, 'slow')
    when 'off' then 1::numeric
    when 'fast' then 1 + 0.5 * (greatest(p_round, 1) - 1)
    when 'rapid' then 1 + 1.0 * (greatest(p_round, 1) - 1)
    else 1 + 0.5 * ((greatest(p_round, 1) - 1) / 2) end $$;
-- Zuwachs des eigenen Multiplikators je gewonnener Runde (individuelle Multiplikatoren)
create or replace function private.geo_mult_step(p_mode text) returns numeric
language sql immutable set search_path='' as $$
  select case coalesce(p_mode, 'slow') when 'off' then 0::numeric when 'rapid' then 1::numeric else 0.5 end $$;

-- Teamzuordnung: Mitglieder ohne gültiges Team kommen ins kleinere Team
create or replace function private.geo_fill_teams(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tm jsonb := coalesce(s->'teams', '{}'::jsonb); v_p text; n0 int := 0; n1 int := 0; tv text;
begin
  for v_p in select m.player_id from public.game_room_members m where m.room_id = p_room order by m.joined_at, m.player_id loop
    tv := tm->>v_p;
    if tv = '0' then n0 := n0 + 1; elsif tv = '1' then n1 := n1 + 1; end if;
  end loop;
  for v_p in select m.player_id from public.game_room_members m where m.room_id = p_room order by m.joined_at, m.player_id loop
    if coalesce(tm->>v_p, '') not in ('0', '1') then
      if n0 <= n1 then tm := tm || jsonb_build_object(v_p, 0); n0 := n0 + 1; else tm := tm || jsonb_build_object(v_p, 1); n1 := n1 + 1; end if;
    end if;
  end loop;
  return jsonb_set(s, '{teams}', tm);
end $$;

create or replace function private.geo_sync_scores(p_room uuid, s jsonb) returns void
language sql security definer set search_path='' as $$
  update public.game_room_members m set score = coalesce((s#>>array['scores', m.player_id])::int, 0)
  where m.room_id = p_room and m.score is distinct from coalesce((s#>>array['scores', m.player_id])::int, 0) $$;

create or replace function private.geo_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id = p_room;
  if r.id is null or private.geo_is_active(p_room, r.host_player_id, 30) then return; end if;
  select m.player_id into next_host from public.game_room_members m where m.room_id = p_room
    order by (m.last_seen > pg_catalog.now() - interval '30 seconds') desc, m.joined_at, m.player_id limit 1;
  if next_host is null or next_host = r.host_player_id then return; end if;
  update public.game_room_members set is_host = (player_id = next_host) where room_id = p_room;
  update public.game_rooms set host_player_id = next_host, version = version + 1, updated_at = pg_catalog.now() where id = p_room;
end $$;

create or replace function private.geo_need_host(r public.game_rooms, p_player text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if r.host_player_id <> p_player then raise exception 'Nur der Host kann das.'; end if;
end $$;

-- Runde n beginnen: Countdown (p_lead_ms), danach Tippzeit. Der Raumzustand enthält nur die Panorama-ID.
create or replace function private.geo_start_round(p_room uuid, s jsonb, p_n int, p_lead_ms int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare pl private.geo_room_plan; now_ms bigint := private.geo_ms(); t int := coalesce((s#>>'{settings,time}')::int, 0); st bigint;
begin
  select * into pl from private.geo_room_plan where room_id = p_room and round_no = p_n;
  if pl.room_id is null then raise exception 'Plan unvollständig.'; end if;
  -- Ort für alle im Raum als gesehen merken
  insert into private.geo_seen(player_key, location_id, at)
    select m.player_id, pl.location_id, pg_catalog.now() from public.game_room_members m where m.room_id = p_room
    on conflict (player_key, location_id) do update set at = excluded.at;
  st := now_ms + p_lead_ms;
  return s || jsonb_build_object('phase', 'round', 'round', p_n, 'pano', pl.pano, 'guessed', '{}'::jsonb, 'rush', false,
    'mult', private.geo_mult(p_n, s#>>'{settings,multMode}'),
    'phaseStart', now_ms, 'startAt', st, 'deadline', case when t > 0 then st + t * 1000 else 0 end);
end $$;

-- Runde auswerten: Entfernungen und Punkte, Leben, Auflösung (ab jetzt sind Ort und Tipps öffentlich)
create or replace function private.geo_resolve(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rn int := (s->>'round')::int; pl private.geo_room_plan; loc public.geo_locations; alive text[]; v_pid text; v_u text; au text[];
  g private.geo_room_guesses; d double precision; pts int; plr jsonb := '{}'::jsonb; upts jsonb := '{}'::jsonb; unitsj jsonb := '{}'::jsonb;
  duel boolean := coalesce(s#>>'{settings,mode}', 'points') = 'duel'; mult numeric := coalesce((s->>'mult')::numeric, 1);
  indiv boolean := coalesce(s#>>'{settings,mode}', 'points') = 'duel' and coalesce((s#>>'{settings,indiv}')::boolean, false);
  step numeric := private.geo_mult_step(s#>>'{settings,multMode}');
  best int := 0; up int; dmg int; hp_old int; hp_new int; removed jsonb := '[]'::jsonb;
begin
  select * into pl from private.geo_room_plan where room_id = p_room and round_no = rn;
  select * into loc from public.geo_locations where id = pl.location_id;
  alive := private.geo_alive(s);
  au := private.geo_alive_units(s);
  foreach v_pid in array alive loop
    select * into g from private.geo_room_guesses where room_id = p_room and round_no = rn and player_id = v_pid;
    if g.room_id is not null then
      d := pg_catalog.round(private.geo_distance_m(pl.tlat, pl.tlng, g.lat, g.lng));
      pts := private.geo_points(d);
      plr := plr || jsonb_build_object(v_pid, jsonb_build_object('lat', g.lat, 'lng', g.lng, 'dist', d::bigint, 'pts', pts));
    else
      d := 20015000; pts := 0;
      plr := plr || jsonb_build_object(v_pid, jsonb_build_object('lat', null, 'lng', null, 'dist', d::bigint, 'pts', 0));
    end if;
    s := jsonb_set(s, array['scores', v_pid], to_jsonb(coalesce((s#>>array['scores', v_pid])::int, 0) + pts), true);
    s := jsonb_set(s, array['dist', v_pid], to_jsonb(coalesce((s#>>array['dist', v_pid])::bigint, 0) + d::bigint), true);
    v_u := private.geo_unit(s, v_pid);
    upts := jsonb_set(upts, array[v_u], to_jsonb(greatest(coalesce((upts->>v_u)::int, 0), pts)), true);   -- Team zählt mit dem besten Tipp
  end loop;
  foreach v_u in array au loop best := greatest(best, coalesce((upts->>v_u)::int, 0)); end loop;
  -- Individuelle Multiplikatoren: Schaden richtet sich nach dem eigenen Multiplikator des Rundensiegers
  if indiv then
    mult := 1;
    foreach v_u in array au loop
      if best > 0 and coalesce((upts->>v_u)::int, 0) = best then mult := greatest(mult, coalesce((s#>>array['umult', v_u])::numeric, 1)); end if;
    end loop;
  end if;
  foreach v_u in array au loop
    up := coalesce((upts->>v_u)::int, 0);
    s := jsonb_set(s, array['uscore', v_u], to_jsonb(coalesce((s#>>array['uscore', v_u])::int, 0) + up), true);
    if duel then
      dmg := pg_catalog.round((best - up) * mult)::int;
      hp_old := coalesce((s#>>array['hp', v_u])::int, 0);
      hp_new := greatest(0, hp_old - dmg);
      s := jsonb_set(s, array['hp', v_u], to_jsonb(hp_new), true);
      unitsj := unitsj || jsonb_build_object(v_u, jsonb_build_object('pts', up, 'dmg', dmg, 'hp0', hp_old, 'hp', hp_new, 'best', up = best and best > 0));
      if hp_new = 0 then
        foreach v_pid in array alive loop
          if private.geo_unit(s, v_pid) = v_u then s := jsonb_set(s, array['out', v_pid], 'true'::jsonb, true); end if;
        end loop;
        removed := removed || to_jsonb(v_u);
      end if;
    else
      unitsj := unitsj || jsonb_build_object(v_u, jsonb_build_object('pts', up, 'best', up = best and best > 0));
    end if;
  end loop;
  -- Nur der Gewinner der Runde (bei Gleichstand alle Besten) erhöht seinen eigenen Multiplikator
  if indiv and best > 0 then
    foreach v_u in array au loop
      if coalesce((upts->>v_u)::int, 0) = best then
        s := jsonb_set(s, array['umult', v_u], to_jsonb(coalesce((s#>>array['umult', v_u])::numeric, 1) + step), true);
      end if;
    end loop;
  end if;
  if indiv then
    foreach v_u in array au loop
      unitsj := jsonb_set(unitsj, array[v_u, 'um'], to_jsonb(coalesce((s#>>array['umult', v_u])::numeric, 1)), true);
    end loop;
  end if;
  s := jsonb_set(s, '{results}', coalesce(s->'results', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'n', rn, 'loc', loc.id, 'name', loc.name, 'country', loc.country, 'lat', pl.tlat, 'lng', pl.tlng, 'players', plr,
    'units', unitsj, 'best', best, 'mult', mult, 'ko', removed)));
  return (s - 'pano') || jsonb_build_object('phase', 'reveal', 'deadline', private.geo_ms() + 7000);
end $$;

create or replace function private.geo_over(s jsonb) returns boolean
language sql immutable set search_path='' as $$
  select (coalesce((s->>'total')::int, 0) > 0 and (s->>'round')::int >= (s->>'total')::int)
      or (s->>'round')::int >= coalesce((s->>'planned')::int, (s->>'total')::int, (s#>>'{settings,rounds}')::int)
      or coalesce(array_length(private.geo_alive_units(s), 1), 0) <= 1 $$;

-- Nach der Auflösung: Endstand oder nächste Runde (Countdown 3 s)
create or replace function private.geo_after_reveal(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if private.geo_over(s) then return s || jsonb_build_object('phase', 'final', 'deadline', 0); end if;
  return private.geo_start_round(p_room, s, (s->>'round')::int + 1, 3000);
end $$;

-- Plan-Einträge [{id, pano, lat, lng}] als Runden p_first … einfügen (Ort aus dem Pool, kein Ort doppelt;
-- Koordinate vom Host zählt nur, wenn ≤ 42 km vom Pool-Ort entfernt: Zufallspunkt 1–35 km + Suchradius 6 km)
create or replace function private.geo_plan_add(p_room uuid, p_first int, p_plan jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare i int; item jsonb; loc public.geo_locations; seen int[]; v_pano text; plat double precision; plng double precision; tl double precision; tg double precision;
  n int := jsonb_array_length(p_plan);
begin
  select coalesce(array_agg(location_id), '{}') into seen from private.geo_room_plan where room_id = p_room;
  for i in 0 .. n - 1 loop
    item := p_plan -> i;
    select * into loc from public.geo_locations where id = private.draw_int(item->'id', -1) and active;
    if loc.id is null then raise exception 'Unbekannter Ort im Plan.'; end if;
    if loc.id = any(seen) then raise exception 'Doppelter Ort im Plan.'; end if;
    seen := seen || loc.id;
    v_pano := item->>'pano';
    if v_pano is null or v_pano !~ '^[A-Za-z0-9_.,:-]{4,255}$' then raise exception 'Ungültiges Panorama im Plan.'; end if;
    plat := case when jsonb_typeof(item->'lat') = 'number' then (item->>'lat')::double precision end;
    plng := case when jsonb_typeof(item->'lng') = 'number' then (item->>'lng')::double precision end;
    tl := loc.lat; tg := loc.lng;
    -- Kandidaten liegen 1–35 km um den Pool-Ort (private.geo_offset) + bis 6 km Suchradius → ≤ 42 km
    if plat between -90 and 90 and plng between -180 and 180 and private.geo_distance_m(loc.lat, loc.lng, plat, plng) <= 42000 then
      tl := plat; tg := plng;
    end if;
    insert into private.geo_room_plan(room_id, round_no, location_id, pano, tlat, tlng) values (p_room, p_first + i, loc.id, v_pano, tl, tg);
    insert into private.geo_room_used(room_id, location_id) values (p_room, loc.id) on conflict do nothing;
  end loop;
  return n;
end $$;

-- Zeitgesteuerte Übergänge (idempotent, unter Zeilensperre aufgerufen)
create or replace function private.geo_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare now_ms bigint; ph text; guard int := 0; pend int; act int; dl bigint;
begin
  loop
    guard := guard + 1; exit when guard > 6;
    ph := s->>'phase'; now_ms := private.geo_ms();
    if ph = 'round' then
      dl := coalesce((s->>'deadline')::bigint, 0);
      if dl > 0 and now_ms >= dl then s := private.geo_resolve(p_room, s); continue; end if;
      if now_ms >= (s->>'startAt')::bigint then
        select count(*) filter (where not (coalesce(s->'guessed', '{}'::jsonb) ? m.player_id)), count(*) into pend, act
          from public.game_room_members m
          where m.room_id = p_room and m.player_id = any(private.geo_alive(s))
            and m.last_seen > pg_catalog.now() - interval '30 seconds';
        if act > 0 and pend = 0 then s := private.geo_resolve(p_room, s); continue; end if;
      end if;
      exit;
    elsif ph = 'reveal' then
      if now_ms >= (s->>'deadline')::bigint then s := private.geo_after_reveal(p_room, s); continue; end if;
      exit;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

-- ── Öffentliche RPCs ──────────────────────────────────────────────────────────
create or replace function public.geo_room_create(p_player_id text, p_player_name text, p_avatar text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0; v_name text := left(coalesce(nullif(trim(p_player_name), ''), 'Host'), 24);
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  perform pg_catalog.set_config('spioniro.geo_rpc', '1', true);
  delete from private.geo_seen where at < pg_catalog.now() - interval '120 days';
  delete from public.game_rooms g where g.game = 'geo' and g.updated_at < pg_catalog.now() - interval '6 hours'
    and not exists (select 1 from public.game_room_members m where m.room_id = g.id and m.last_seen > pg_catalog.now() - interval '10 minutes');
  loop
    tries := tries + 1; v_code := public.game_room_code();
    begin
      insert into public.game_rooms(code, game, host_player_id, max_players, state)
      values (v_code, 'geo', p_player_id, 8, jsonb_build_object('v', 1, 'phase', 'lobby', 'round', 0, 'total', 0,
        'settings', private.geo_settings(p_settings),
        'profiles', jsonb_build_object(p_player_id, jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80))),
        'scores', '{}'::jsonb, 'dist', '{}'::jsonb, 'uscore', '{}'::jsonb, 'hp', '{}'::jsonb, 'units', '[]'::jsonb, 'teams', '{}'::jsonb, 'mult', 1, 'rush', false,
        'out', '{}'::jsonb, 'guessed', '{}'::jsonb,
        'results', '[]'::jsonb, 'players', '[]'::jsonb, 'spectators', '[]'::jsonb, 'kicked', '[]'::jsonb))
      returning id into rid;
      exit;
    exception when unique_violation then if tries > 12 then raise; end if;
    end;
  end loop;
  insert into public.game_room_members(room_id, player_id, player_name, is_host, member_token)
  values (rid, p_player_id, v_name, true, p_member_token);
  return query select rid, v_code;
end $$;

-- status: 'player' | 'spectator'. Neue Spieler nur in Lobby/Endstand; während der Partie nur Wiedereinstieg.
create or replace function public.geo_room_join(p_code text, p_player_id text, p_player_name text, p_avatar text, p_member_token uuid)
returns table(room_id uuid, room_code text, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; n int; v_name text; s jsonb; ph text;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name), ''), 'Gast'), 24);
  select * into r from public.game_rooms where code = upper(trim(p_code)) and game = 'geo' for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  perform pg_catalog.set_config('spioniro.geo_rpc', '1', true);
  s := r.state; ph := coalesce(s->>'phase', 'lobby');
  if coalesce(s->'kicked', '[]'::jsonb) ? p_player_id then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.game_room_members gm where gm.room_id = r.id and gm.player_id = p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then
      if p_player_id like 'u:%' or p_player_id like 'account:%' then
        raise exception 'Bitte tritt mit deinem angemeldeten Konto erneut bei.';
      end if;
      if m.last_seen > pg_catalog.now() - interval '30 seconds' then
        raise exception 'Du bist mit diesem Konto schon im Raum (anderes Gerät oder Tab).';
      end if;
      update public.game_room_members gm set member_token = p_member_token where gm.room_id = r.id and gm.player_id = p_player_id;
    end if;
    update public.game_room_members gm set player_name = v_name, last_seen = pg_catalog.now() where gm.room_id = r.id and gm.player_id = p_player_id;
  else
    if ph not in ('lobby', 'final') then raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.'; end if;
    select count(*) into n from public.game_room_members gm where gm.room_id = r.id;
    if n >= r.max_players then raise exception 'Der Raum ist voll (max. 8 Spieler).'; end if;
    insert into public.game_room_members(room_id, player_id, player_name, member_token) values (r.id, p_player_id, v_name, p_member_token);
  end if;
  s := jsonb_set(s, array['profiles', p_player_id], jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80)), true);
  if ph in ('lobby', 'final') then s := private.geo_fill_teams(r.id, s); end if;
  perform private.geo_write(r.id, s);
  return query select r.id, r.code,
    case when ph in ('lobby', 'final') or coalesce(s->'players', '[]'::jsonb) ? p_player_id then 'player' else 'spectator' end;
end $$;

-- Heartbeat + zeitgesteuerte Übergänge. Liefert die Serverzeit (Uhrenabgleich).
create or replace function public.geo_room_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  s := private.geo_advance(p_room_id, r.state);
  if s is distinct from r.state then perform private.geo_write(p_room_id, s); perform private.geo_sync_scores(p_room_id, s); end if;
  perform private.geo_fix_host(p_room_id);
  return jsonb_build_object('now', private.geo_ms());
end $$;

create or replace function public.geo_room_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  delete from public.game_room_members where room_id = p_room_id and player_id = p_player_id;
  if not exists (select 1 from public.game_room_members where room_id = p_room_id) then
    delete from public.game_rooms where id = p_room_id; return;
  end if;
  s := r.state;
  if s->>'phase' in ('lobby', 'final') then
    s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_player_id), '[]'::jsonb));
  elsif coalesce(s->'players', '[]'::jsonb) ? p_player_id then
    s := jsonb_set(s, array['out', p_player_id], 'true'::jsonb, true);        -- wer geht, zählt nicht mehr mit
  end if;
  s := private.geo_advance(p_room_id, s);
  perform private.geo_write(p_room_id, s);
  if r.host_player_id = p_player_id then
    update public.game_room_members set is_host = false where room_id = p_room_id;
    perform private.geo_fix_host(p_room_id);
  end if;
end $$;

create or replace function public.geo_room_configure(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  s := jsonb_set(r.state, '{settings}', private.geo_settings(p_settings, r.state->'settings'));
  if (s#>>'{settings,teams}')::int = 2 then s := private.geo_fill_teams(p_room_id, s); end if;
  perform private.geo_write(p_room_id, s);
end $$;

create or replace function public.geo_room_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id = p_room_id and player_id = p_target;
  s := jsonb_set(r.state, '{kicked}', coalesce(r.state->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  if s->>'phase' in ('lobby', 'final') then
    s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_target), '[]'::jsonb));
  elsif coalesce(s->'players', '[]'::jsonb) ? p_target then
    s := jsonb_set(s, array['out', p_target], 'true'::jsonb, true);
  end if;
  s := private.geo_advance(p_room_id, s);
  perform private.geo_write(p_room_id, s);
end $$;

-- Kandidaten für den Plan (nur Host, nur vor dem Spiel): 12 Orte aus verschiedenen Ländern der gewählten Karte
-- (private.geo_pick_plan: nichts, was die Spieler zuletzt gesehen haben oder im Raum schon dran war).
-- Der Host prüft im Browser die Street-View-Abdeckung und übergibt die ersten verfügbaren an geo_room_start.
create or replace function public.geo_room_candidates(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; running boolean; v_players text[]; v_region text; v_used integer[]; v_ids integer[];
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  running := r.state->>'phase' in ('round', 'reveal');
  if r.state->>'phase' not in ('lobby', 'final') and not (running and coalesce((r.state#>>'{settings,rounds}')::int, 5) = 0) then
    raise exception 'Die Partie läuft bereits.';
  end if;
  v_region := coalesce(r.state#>>'{settings,region}', 'world');
  v_players := array(select m.player_id from public.game_room_members m where m.room_id = p_room_id);
  v_used := array(select u.location_id from private.geo_room_used u where u.room_id = p_room_id
                  union select pl.location_id from private.geo_room_plan pl where pl.room_id = p_room_id);
  v_ids := private.geo_pick_plan(v_players, v_region, v_used, 12);
  -- Sehr lange Räume: alles schon geplant → nur noch die laufende Partie ausschließen
  if coalesce(array_length(v_ids, 1), 0) < 8 then
    v_ids := private.geo_pick_plan(v_players, v_region,
      case when running then array(select pl.location_id from private.geo_room_plan pl where pl.room_id = p_room_id) else '{}'::integer[] end, 12);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'lat', x.lat, 'lng', x.lng, 'olat', x.p[1], 'olng', x.p[2],
             'alt', jsonb_build_array(to_jsonb(x.b), to_jsonb(x.c))) order by x.ord)
    from (select l.id, l.lat, l.lng, o.ord,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, l.lat, l.lng, private.geo_max_km(l.country)) as p,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, l.lat, l.lng, private.geo_max_km(l.country) * 0.6) as b,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, l.lat, l.lng, private.geo_max_km(l.country) * 0.3) as c
          from unnest(v_ids) with ordinality as o(id, ord)
          join public.geo_locations l on l.id = o.id) x), '[]'::jsonb);
end $$;

-- Host: Plan einer unbegrenzten Partie nachlegen (max. 8 Orte je Aufruf, insgesamt höchstens 50 Runden)
create or replace function public.geo_room_extend(p_room_id uuid, p_player_id text, p_member_token uuid, p_plan jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; n int; planned int;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  s := r.state;
  if s->>'phase' not in ('round', 'reveal') or coalesce((s#>>'{settings,rounds}')::int, 5) <> 0 then raise exception 'Keine Verlängerung nötig.'; end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'array' then raise exception 'Ungültiger Plan.'; end if;
  n := jsonb_array_length(p_plan); planned := coalesce((s->>'planned')::int, 0);
  if n < 1 or n > 8 or planned + n > 50 then raise exception 'Ungültiger Plan.'; end if;
  perform private.geo_plan_add(p_room_id, planned + 1, p_plan);
  perform private.geo_write(p_room_id, s || jsonb_build_object('planned', planned + n));
end $$;

-- Partie starten (aus Lobby oder nach dem Endstand). p_plan = [{id, pano, lat, lng}] – id aus dem Ortspool,
-- pano/lat/lng vom Host geprüft (Koordinate zählt nur, wenn ≤ 1,5 km vom Ort entfernt).
create or replace function public.geo_room_start(p_room_id uuid, p_player_id text, p_member_token uuid, p_plan jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; act text[]; n int; rcfg int; rmax int; zero jsonb; hpj jsonb := '{}'::jsonb; umj jsonb;
  teams boolean; duel boolean; tm jsonb := '{}'::jsonb; v_p text; tv text; n0 int := 0; n1 int := 0; units jsonb; zerou jsonb; hp int; u text;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.geo_active(p_room_id, 30);
  if coalesce(array_length(act, 1), 0) < 2 then raise exception 'Mindestens 2 Spieler nötig.'; end if;
  teams := (r.state#>>'{settings,teams}')::int = 2; duel := r.state#>>'{settings,mode}' = 'duel';
  rcfg := coalesce((r.state#>>'{settings,rounds}')::int, 5);
  s := r.state;
  if teams then
    s := private.geo_fill_teams(p_room_id, s);
    foreach v_p in array act loop
      tv := s#>>array['teams', v_p];
      tm := tm || jsonb_build_object(v_p, tv::int);
      if tv = '0' then n0 := n0 + 1; else n1 := n1 + 1; end if;
    end loop;
    if n0 < 1 or n1 < 1 then raise exception 'Jedes Team braucht mindestens einen Spieler.'; end if;
  end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'array' then raise exception 'Ungültiger Plan.'; end if;
  n := jsonb_array_length(p_plan);
  rmax := case when rcfg = 0 then 10 else rcfg end;
  if n < 3 or n > rmax then raise exception 'Ungültiger Plan.'; end if;
  delete from private.geo_room_plan where room_id = p_room_id;
  delete from private.geo_room_guesses where room_id = p_room_id;
  perform private.geo_plan_add(p_room_id, 1, p_plan);
  select coalesce(jsonb_object_agg(x, 0), '{}'::jsonb) into zero from unnest(act) x;
  units := case when teams then '["T0","T1"]'::jsonb else to_jsonb(act) end;
  select coalesce(jsonb_object_agg(x #>> '{}', 0), '{}'::jsonb) into zerou from jsonb_array_elements(units) x;
  select coalesce(jsonb_object_agg(x #>> '{}', 1), '{}'::jsonb) into umj from jsonb_array_elements(units) x;
  if duel then
    hp := (s#>>'{settings,hp}')::int;
    select coalesce(jsonb_object_agg(x #>> '{}', hp), '{}'::jsonb) into hpj from jsonb_array_elements(units) x;
  end if;
  s := (s - 'pano') || jsonb_build_object('players', to_jsonb(act), 'spectators', '[]'::jsonb, 'scores', zero, 'dist', zero,
    'uscore', zerou, 'hp', hpj, 'units', units, 'teams', case when teams then tm else coalesce(s->'teams', '{}'::jsonb) end,
    'out', '{}'::jsonb, 'guessed', '{}'::jsonb, 'results', '[]'::jsonb, 'total', case when rcfg = 0 then 0 else n end, 'planned', n,
    'umult', umj, 'round', 0, 'rush', false, 'mult', 1);
  s := private.geo_start_round(p_room_id, s, 1, 5000);
  perform private.geo_write(p_room_id, s);
  perform private.geo_sync_scores(p_room_id, s);
end $$;

-- Tipp abgeben (endgültig). Erst ab dem Ende des Countdowns, bis zur Frist (+1,5 s Kulanz).
create or replace function public.geo_room_guess(p_room_id uuid, p_player_id text, p_member_token uuid, p_round int, p_lat double precision, p_lng double precision) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; now_ms bigint; dl bigint; n int; dl2 bigint; rs int;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  s := r.state; now_ms := private.geo_ms();
  rs := coalesce((s#>>'{settings,rushSec}')::int, case when coalesce((s#>>'{settings,rush}')::boolean, false) then 15 else 0 end);
  if s->>'phase' <> 'round' or (s->>'round')::int is distinct from p_round then raise exception 'Diese Runde ist schon vorbei.'; end if;
  if not (coalesce(s->'players', '[]'::jsonb) ? p_player_id) or (coalesce(s->'out', '{}'::jsonb) ? p_player_id) then raise exception 'Du schaust in dieser Partie zu.'; end if;
  if now_ms < (s->>'startAt')::bigint - 300 then raise exception 'Die Runde hat noch nicht begonnen.'; end if;
  dl := coalesce((s->>'deadline')::bigint, 0);
  if dl > 0 and now_ms > dl + 1500 then raise exception 'Die Zeit ist abgelaufen.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Ungültiger Tipp.'; end if;
  insert into private.geo_room_guesses(room_id, round_no, player_id, lat, lng) values (p_room_id, p_round, p_player_id, p_lat, p_lng)
    on conflict (room_id, round_no, player_id) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    s := jsonb_set(s, array['guessed', p_player_id], 'true'::jsonb, true);
    -- Eile-Timer: nach dem ersten Tipp bleiben den anderen höchstens rushSec Sekunden (nur bei mindestens zwei Seiten)
    if rs > 0 and not coalesce((s->>'rush')::boolean, false)
       and coalesce(array_length(private.geo_alive_units(s), 1), 0) >= 2 then
      dl2 := now_ms + rs * 1000;
      if dl = 0 or dl2 < dl then s := s || jsonb_build_object('deadline', dl2); end if;
      s := s || jsonb_build_object('rush', true, 'rushAt', now_ms);
    end if;
  end if;
  s := private.geo_advance(p_room_id, s);
  if s is distinct from r.state then perform private.geo_write(p_room_id, s); perform private.geo_sync_scores(p_room_id, s); end if;
  return jsonb_build_object('status', 'ok', 'repeat', n = 0);
end $$;

-- Host: Auflösung überspringen (nächste Runde bzw. Endstand)
create or replace function public.geo_room_next(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' <> 'reveal' then return; end if;
  s := private.geo_after_reveal(p_room_id, r.state);
  perform private.geo_write(p_room_id, s);
end $$;

-- Zurück in die Lobby (nach dem Endstand), z. B. um Einstellungen zu ändern
create or replace function public.geo_room_to_lobby(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' <> 'final' then return; end if;
  perform private.geo_write(p_room_id, (r.state - 'pano') || jsonb_build_object('phase', 'lobby', 'round', 0, 'guessed', '{}'::jsonb));
end $$;

-- Team wechseln (nur Lobby/Endstand): man selbst, der Host auch andere
create or replace function public.geo_room_team(p_room_id uuid, p_player_id text, p_member_token uuid, p_team int, p_target text default null) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; v_t text := coalesce(nullif(p_target, ''), p_player_id);
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Teams ändern geht nur vor dem Spiel.'; end if;
  if v_t <> p_player_id then perform private.geo_need_host(r, p_player_id); end if;
  if p_team not in (0, 1) then raise exception 'Ungültiges Team.'; end if;
  if not exists (select 1 from public.game_room_members m where m.room_id = p_room_id and m.player_id = v_t) then raise exception 'Spieler nicht im Raum.'; end if;
  perform private.geo_write(p_room_id, jsonb_set(r.state, array['teams', v_t], to_jsonb(p_team), true));
end $$;

-- Host: Teams zufällig und ausgeglichen verteilen
create or replace function public.geo_room_shuffle(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; tm jsonb := '{}'::jsonb; v_p text; k int := 0; flip int := floor(random() * 2)::int;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Teams mischen geht nur vor dem Spiel.'; end if;
  for v_p in select m.player_id from public.game_room_members m where m.room_id = p_room_id order by pg_catalog.random() loop
    tm := tm || jsonb_build_object(v_p, (k + flip) % 2); k := k + 1;
  end loop;
  perform private.geo_write(p_room_id, jsonb_set(r.state, '{teams}', tm));
end $$;

-- ── Rechte ────────────────────────────────────────────────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' and p.proname like 'geo_%' loop
    execute 'revoke execute on function ' || f.sig || ' from public, anon, authenticated';
  end loop;
end $$;
revoke all on function public.geo_room_create(text, text, text, uuid, jsonb) from public;
revoke all on function public.geo_room_join(text, text, text, text, uuid) from public;
revoke all on function public.geo_room_sync(uuid, text, uuid) from public;
revoke all on function public.geo_room_leave(uuid, text, uuid) from public;
revoke all on function public.geo_room_configure(uuid, text, uuid, jsonb) from public;
revoke all on function public.geo_room_kick(uuid, text, uuid, text) from public;
revoke all on function public.geo_room_candidates(uuid, text, uuid) from public;
revoke all on function public.geo_room_start(uuid, text, uuid, jsonb) from public;
revoke all on function public.geo_room_extend(uuid, text, uuid, jsonb) from public;
revoke all on function public.geo_room_guess(uuid, text, uuid, int, double precision, double precision) from public;
revoke all on function public.geo_room_next(uuid, text, uuid) from public;
revoke all on function public.geo_room_to_lobby(uuid, text, uuid) from public;
revoke all on function public.geo_room_team(uuid, text, uuid, int, text) from public;
revoke all on function public.geo_room_shuffle(uuid, text, uuid) from public;
grant execute on function public.geo_room_create(text, text, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_join(text, text, text, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_sync(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_leave(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_configure(uuid, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_kick(uuid, text, uuid, text) to anon, authenticated;
grant execute on function public.geo_room_candidates(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_start(uuid, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_extend(uuid, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_guess(uuid, text, uuid, int, double precision, double precision) to anon, authenticated;
grant execute on function public.geo_room_next(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_to_lobby(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_team(uuid, text, uuid, int, text) to anon, authenticated;
grant execute on function public.geo_room_shuffle(uuid, text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';


-- #############################################################################
-- ## QUELLE: schema/75_more_avatars.sql
-- #############################################################################

-- =============================================================================
-- WEITERE PROFILBILDER (Tiere, Figuren, Essen, Natur) – Auswahl im Profil
-- =============================================================================
-- Die Zeichnungen liegen in icons.js (window.SpioniroAvatars). Der Server akzeptiert beim Profil-Update nur IDs aus der
-- Tabelle avatars (social_update_profile → "avatar not found"), deshalb stehen die neuen IDs hier mit ihrem Stellvertreter-Emoji.
-- Bereits vorhandene IDs bleiben unverändert. Setzt 05_social.sql voraus. Idempotent.
-- =============================================================================

insert into public.avatars (id, type, value, name) values
  ('animal-cow', 'emoji', '🐮', 'Kuh'),
  ('animal-pig', 'emoji', '🐷', 'Schwein'),
  ('animal-horse', 'emoji', '🐴', 'Pferd'),
  ('animal-chicken', 'emoji', '🐔', 'Huhn'),
  ('animal-chick', 'emoji', '🐥', 'Küken'),
  ('animal-duck', 'emoji', '🦆', 'Ente'),
  ('animal-sheep', 'emoji', '🐑', 'Schaf'),
  ('animal-hedgehog', 'emoji', '🦔', 'Igel'),
  ('animal-giraffe', 'emoji', '🦒', 'Giraffe'),
  ('animal-elephant', 'emoji', '🐘', 'Elefant'),
  ('animal-zebra', 'emoji', '🦓', 'Zebra'),
  ('animal-sloth', 'emoji', '🦥', 'Faultier'),
  ('animal-hamster', 'emoji', '🐹', 'Hamster'),
  ('animal-raccoon', 'emoji', '🦝', 'Waschbär'),
  ('animal-hippo', 'emoji', '🦛', 'Nilpferd'),
  ('animal-rhino', 'emoji', '🦏', 'Nashorn'),
  ('animal-boar', 'emoji', '🐗', 'Wildschwein'),
  ('animal-deer', 'emoji', '🦌', 'Hirsch'),
  ('animal-parrot', 'emoji', '🦜', 'Papagei'),
  ('animal-flamingo', 'emoji', '🦩', 'Flamingo'),
  ('animal-whale', 'emoji', '🐳', 'Wal'),
  ('animal-crab', 'emoji', '🦀', 'Krabbe'),
  ('animal-ladybug', 'emoji', '🐞', 'Marienkäfer'),
  ('animal-butterfly', 'emoji', '🦋', 'Schmetterling'),
  ('animal-snake', 'emoji', '🐍', 'Schlange'),
  ('animal-trex', 'emoji', '🦖', 'Dino'),
  ('char-wizard', 'emoji', '🧙', 'Zauberer'),
  ('char-ninja', 'emoji', '🥷', 'Ninja'),
  ('char-astronaut', 'emoji', '🧑‍🚀', 'Astronaut'),
  ('char-vampire', 'emoji', '🧛', 'Vampir'),
  ('char-zombie', 'emoji', '🧟', 'Zombie'),
  ('char-pirate', 'emoji', '🏴‍☠', 'Pirat'),
  ('char-knight', 'emoji', '🛡', 'Ritter'),
  ('char-clown', 'emoji', '🤡', 'Clown'),
  ('char-mermaid', 'emoji', '🧜', 'Meerjungfrau'),
  ('food-pizza', 'emoji', '🍕', 'Pizza'),
  ('food-burger', 'emoji', '🍔', 'Burger'),
  ('food-donut', 'emoji', '🍩', 'Donut'),
  ('food-cupcake', 'emoji', '🧁', 'Cupcake'),
  ('food-icecream', 'emoji', '🍦', 'Eis'),
  ('food-watermelon', 'emoji', '🍉', 'Wassermelone'),
  ('food-strawberry', 'emoji', '🍓', 'Erdbeere'),
  ('food-cookie', 'emoji', '🍪', 'Keks'),
  ('food-avocado', 'emoji', '🥑', 'Avocado'),
  ('food-taco', 'emoji', '🌮', 'Taco'),
  ('food-cherry', 'emoji', '🍒', 'Kirschen'),
  ('food-mushroom', 'emoji', '🍄', 'Pilz'),
  ('nature-sun', 'emoji', '☀', 'Sonne'),
  ('nature-moon', 'emoji', '🌙', 'Mond'),
  ('nature-cloud', 'emoji', '☁', 'Wolke'),
  ('travel-rainbow', 'emoji', '🌈', 'Regenbogen'),
  ('object-fire', 'emoji', '🔥', 'Feuer'),
  ('object-lightning', 'emoji', '⚡', 'Blitz'),
  ('object-diamond', 'emoji', '💎', 'Diamant'),
  ('object-crown', 'emoji', '👑', 'Krone'),
  ('nature-cactus', 'emoji', '🌵', 'Kaktus'),
  ('nature-flower', 'emoji', '🌸', 'Blume'),
  ('nature-snowman', 'emoji', '⛄', 'Schneemann'),
  ('nature-pumpkin', 'emoji', '🎃', 'Kürbis'),
  ('animal-dolphin', 'emoji', '🐬', 'Delfin'),
  ('animal-shark', 'emoji', '🦈', 'Hai'),
  ('animal-turtle', 'emoji', '🐢', 'Schildkröte')
on conflict (id) do nothing;

notify pgrst, 'reload schema';


-- #############################################################################
-- ## QUELLE: schema/76_g2048.sql
-- #############################################################################

-- =============================================================================
-- 2048 – Schiebe-Puzzle 4×4 mit serverseitig nachgerechneten Punktzahlen
-- =============================================================================
-- Gleiches Bestenlisten-System wie Block Boom (65_blockboom.sql):
--   • Der Server vergibt je Spieler den Seed der nächsten Partie (g2048_players.next_seed /
--     next_game_id). Der Client kennt ihn vorab und kann sofort (auch offline) starten.
--   • Der Client schickt nur Züge (smallint: 0 = hoch, 1 = rechts, 2 = runter, 3 = links).
--     private.g2048_run spielt sie mit denselben Regeln wie games/2048/logic.js nach:
--     Schieben, Verschmelzen, Punkte, neue Kachel (MINSTD-Zufall), Spielende.
--     Eine Punktzahl kann der Client nicht senden.
--   • Version = Anzahl angewendeter Züge. g2048_sync ist idempotent; abweichende Zugfolgen
--     (zweites Gerät) werden nicht überschrieben, sondern als Konflikt beantwortet.
--   • Nur bestätigte Züge zählen für Rekorde und Bestenlisten (Global, Freunde, Woche, Monat).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   public.g2048_players   je Account: Rekord, Seed/ID der nächsten Partie
--   public.g2048_games     aktive + abgeschlossene Partien inkl. Zugliste und geprüftem Zustand
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

-- ── Engine ─────────────────────────────────────────────────────────────────────
create or replace function private.g2048_new_seed()
returns bigint language sql volatile set search_path = '' as $$
  select 1 + pg_catalog.floor(pg_catalog.random() * 2147483646)::bigint
$$;

-- Spielt Züge ab (p_state = null → neue Partie aus p_seed). Ergebnis: geprüfter Zustand als jsonb.
-- Ungültiger Zug → Ausnahme „g2048: …“. Regeln identisch zu games/2048/logic.js:
--   Feld = 16 Exponenten (0 leer), Zeile für Zeile. Linien in Bewegungsrichtung, [1] am Zielrand.
--   Gleiche Nachbarn verschmelzen einmal; Punkte = Wert der neuen Kachel. Zug ohne Änderung ist ungültig.
--   Neue Kachel: k-tes freies Feld mit k = Zufall(freie Felder), Wert 4 bei Zufall(10) = 0, sonst 2.
create or replace function private.g2048_run(p_seed bigint, p_state jsonb, p_moves smallint[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  c_m constant bigint := 2147483647;
  v_b integer[]; v_n integer[]; v_rng bigint;
  v_score bigint; v_moves integer; v_merges integer; v_max integer; v_over boolean;
  v_i integer := 0;
  v_total integer := coalesce(pg_catalog.array_length(p_moves, 1), 0);
  v_dir integer; v_line integer; v_j integer; v_t integer; v_pos integer; v_e integer;
  v_idx integer[]; v_vals integer[]; v_cnt integer; v_free integer; v_k integer; v_changed boolean;
  v_spawned integer;
begin
  if p_state is null then
    v_rng := (abs(coalesce(p_seed, 0)) % 2147483646) + 1;
    v_b := array_fill(0, array[16]);
    v_score := 0; v_moves := 0; v_merges := 0; v_max := 0; v_over := false;
    v_spawned := 0;
  else
    v_b := array(select t.e::integer from pg_catalog.jsonb_array_elements_text(p_state->'board') with ordinality t(e, i) order by t.i);
    v_rng := (p_state->>'rng')::bigint;
    v_score := (p_state->>'score')::bigint; v_moves := (p_state->>'moves')::integer;
    v_merges := (p_state->>'merges')::integer; v_max := (p_state->>'maxTile')::integer;
    v_over := (p_state->>'over')::boolean;
    v_spawned := 2;
  end if;

  loop
    -- Zu Beginn zwei Kacheln, danach eine je gültigem Zug (v_spawned < 0 = Zug angewendet, Kachel fehlt)
    while v_spawned < 2 or v_spawned = -1 loop
      v_free := 0;
      for v_j in 1 .. 16 loop if v_b[v_j] = 0 then v_free := v_free + 1; end if; end loop;
      exit when v_free = 0;
      v_rng := (v_rng * 48271) % c_m;
      v_k := ((v_rng - 1) * v_free) / (c_m - 1);
      for v_j in 1 .. 16 loop
        if v_b[v_j] = 0 then
          if v_k = 0 then
            v_rng := (v_rng * 48271) % c_m;
            v_e := case when ((v_rng - 1) * 10) / (c_m - 1) = 0 then 2 else 1 end;
            v_b[v_j] := v_e;
            if v_e > v_max then v_max := v_e; end if;
            exit;
          end if;
          v_k := v_k - 1;
        end if;
      end loop;
      if v_spawned = -1 then v_spawned := 2; else v_spawned := v_spawned + 1; end if;
    end loop;

    -- Spielende: kein freies Feld und keine gleichen Nachbarn
    if not v_over then
      v_over := true;
      for v_j in 0 .. 15 loop
        if v_b[v_j + 1] = 0
           or (v_j % 4 < 3 and v_b[v_j + 1] = v_b[v_j + 2])
           or (v_j < 12 and v_b[v_j + 1] = v_b[v_j + 5]) then
          v_over := false; exit;
        end if;
      end loop;
    end if;

    exit when v_i >= v_total;
    v_i := v_i + 1;
    v_dir := p_moves[v_i];
    if v_over then raise exception 'g2048: Zug % nach Spielende', v_i; end if;
    if v_dir is null or v_dir < 0 or v_dir > 3 then raise exception 'g2048: Zug % hat ein ungültiges Format', v_i; end if;

    v_n := v_b;
    for v_line in 0 .. 3 loop
      v_idx := '{}';
      for v_j in 0 .. 3 loop
        v_idx := v_idx || (case v_dir when 0 then v_j * 4 + v_line
                                      when 1 then v_line * 4 + (3 - v_j)
                                      when 2 then (3 - v_j) * 4 + v_line
                                      else v_line * 4 + v_j end);
      end loop;
      v_vals := '{}';
      for v_j in 1 .. 4 loop
        if v_b[v_idx[v_j] + 1] <> 0 then v_vals := v_vals || v_b[v_idx[v_j] + 1]; end if;
      end loop;
      v_cnt := coalesce(pg_catalog.array_length(v_vals, 1), 0);
      v_pos := 1; v_t := 1;
      while v_t <= v_cnt loop
        if v_t < v_cnt and v_vals[v_t] = v_vals[v_t + 1] then
          v_e := v_vals[v_t] + 1;
          v_n[v_idx[v_pos] + 1] := v_e;
          v_score := v_score + (1::bigint << v_e);
          v_merges := v_merges + 1;
          if v_e > v_max then v_max := v_e; end if;
          v_t := v_t + 2;
        else
          v_n[v_idx[v_pos] + 1] := v_vals[v_t];
          v_t := v_t + 1;
        end if;
        v_pos := v_pos + 1;
      end loop;
      while v_pos <= 4 loop v_n[v_idx[v_pos] + 1] := 0; v_pos := v_pos + 1; end loop;
    end loop;

    v_changed := v_n is distinct from v_b;
    if not v_changed then raise exception 'g2048: Zug % verschiebt nichts', v_i; end if;
    v_b := v_n;
    v_moves := v_moves + 1;
    v_spawned := -1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'v', 1, 'board', pg_catalog.to_jsonb(v_b), 'rng', v_rng, 'score', v_score, 'moves', v_moves,
    'merges', v_merges, 'maxTile', v_max, 'over', v_over);
end $$;

-- ── Tabellen ───────────────────────────────────────────────────────────────────
create table if not exists public.g2048_players (
  user_id      uuid primary key references public.accounts(id) on delete cascade,
  best_score   integer not null default 0 check (best_score >= 0),
  best_tile    smallint not null default 0,
  best_at      timestamptz,
  best_game_id uuid,
  next_game_id uuid not null default pg_catalog.gen_random_uuid(),
  next_seed    bigint not null default private.g2048_new_seed(),
  created_at   timestamptz not null default pg_catalog.now(),
  updated_at   timestamptz not null default pg_catalog.now()
);
create index if not exists g2048_players_best_idx on public.g2048_players (best_score desc, best_at);

create table if not exists public.g2048_games (
  id         uuid primary key,
  user_id    uuid not null references public.accounts(id) on delete cascade,
  seed       bigint not null,
  rules      smallint not null default 1,
  status     text not null default 'active' check (status in ('active', 'over', 'abandoned')),
  version    integer not null default 0 check (version >= 0),
  moves      smallint[] not null default '{}',
  state      jsonb not null,
  score      integer not null default 0,
  max_tile   smallint not null default 0,
  merges     integer not null default 0,
  play_ms    bigint not null default 0,
  validated  boolean not null default true,      -- jede gespeicherte Zugfolge ist vom Server nachgerechnet
  forced     smallint not null default 0,        -- wie oft per Konfliktauflösung ersetzt
  started_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  score_at   timestamptz not null default pg_catalog.now(),   -- Zeitpunkt der letzten Punktänderung (Woche/Monat)
  ended_at   timestamptz
);
create unique index if not exists g2048_games_one_active on public.g2048_games (user_id) where status = 'active';
create index if not exists g2048_games_user_idx on public.g2048_games (user_id, updated_at desc);
create index if not exists g2048_games_period_idx on public.g2048_games (score_at, score desc) where version > 0;

alter table public.g2048_players enable row level security;
alter table public.g2048_games enable row level security;
revoke all on table public.g2048_players from public, anon, authenticated;
revoke all on table public.g2048_games from public, anon, authenticated;

-- ── JSON-Bausteine ─────────────────────────────────────────────────────────────
create or replace function private.g2048_game_json(p_id uuid, p_with_moves boolean)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'seed', g.seed, 'status', g.status, 'version', g.version, 'score', g.score,
    'max_tile', g.max_tile, 'merges', g.merges, 'play_ms', g.play_ms,
    'started_at', g.started_at, 'updated_at', g.updated_at, 'ended_at', g.ended_at,
    'moves', case when p_with_moves then pg_catalog.to_jsonb(g.moves) end)
  from public.g2048_games g where g.id = p_id
$$;

create or replace function private.g2048_player_json(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'best', p.best_score, 'best_tile', p.best_tile, 'best_at', p.best_at,
    'next_game_id', p.next_game_id, 'next_seed', p.next_seed,
    'rank', case when p.best_score > 0 then 1 + (
      select pg_catalog.count(*) from public.g2048_players o join public.accounts a on a.id = o.user_id
      where o.best_score > p.best_score and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)) end,
    'players', (select pg_catalog.count(*) from public.g2048_players o join public.accounts a on a.id = o.user_id
                where o.best_score > 0 and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)),
    'stats', (
      select pg_catalog.jsonb_build_object(
        'games', pg_catalog.count(*) filter (where g.status <> 'active' and g.version > 0),
        'avg_score', coalesce(pg_catalog.round(pg_catalog.avg(g.score) filter (where g.status <> 'active' and g.version > 0)), 0),
        'total_score', coalesce(pg_catalog.sum(g.score), 0),
        'max_tile', coalesce(pg_catalog.max(g.max_tile), 0),
        'wins', pg_catalog.count(*) filter (where g.max_tile >= 11),
        'merges', coalesce(pg_catalog.sum(g.merges), 0),
        'play_ms', coalesce(pg_catalog.sum(g.play_ms), 0),
        'moves', coalesce(pg_catalog.sum(g.version), 0))
      from public.g2048_games g where g.user_id = p.user_id))
  from public.g2048_players p where p.user_id = p_user
$$;

create or replace function private.g2048_reply(p_user uuid, p_status text, p_reason text, p_game_id uuid,
  p_with_moves boolean, p_record boolean default false)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v_cur uuid;
begin
  select g.id into v_cur from public.g2048_games g where g.user_id = p_user and g.status = 'active';
  if v_cur is null then
    select g.id into v_cur from public.g2048_games g where g.user_id = p_user order by g.updated_at desc limit 1;
  end if;
  return pg_catalog.jsonb_build_object(
    'status', p_status, 'reason', p_reason, 'record', p_record,
    'game', case when p_game_id is not null then private.g2048_game_json(p_game_id, p_with_moves) end,
    'current', case when v_cur is not null then private.g2048_game_json(v_cur, p_with_moves or v_cur is distinct from p_game_id) end,
    'player', private.g2048_player_json(p_user),
    'server_time', pg_catalog.now());
end $$;

create or replace function private.g2048_row_json(p_user uuid, p_rank bigint, p_score integer, p_tile integer, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'tile', p_tile, 'at', p_at, 'me', a.id = p_me,
    'games', (select pg_catalog.count(*) from public.g2048_games g where g.user_id = a.id and g.version > 0))
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.g2048_new_seed() from public, anon, authenticated;
revoke execute on function private.g2048_run(bigint, jsonb, smallint[]) from public, anon, authenticated;
revoke execute on function private.g2048_game_json(uuid, boolean) from public, anon, authenticated;
revoke execute on function private.g2048_player_json(uuid) from public, anon, authenticated;
revoke execute on function private.g2048_reply(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function private.g2048_row_json(uuid, bigint, integer, integer, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden ───────────────────────────────────────────────────────────
create or replace function public.g2048_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  insert into public.g2048_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  return private.g2048_reply(v_me.id, 'ok', null, null, true);
end $$;

-- ── RPC: Züge synchronisieren ──────────────────────────────────────────────────
-- p_base   = Version, die der Client für den Server annimmt; p_moves = alle Züge ab p_base.
-- p_play_ms = gesamte aktive Spielzeit dieser Partie laut Client (nur Statistik, gedeckelt).
-- p_force  = Konfliktauflösung „lokalen Stand behalten“: p_base = 0 und vollständige Zugliste.
-- Antwort status: ok | mismatch (Serverstand weicht ab, Client gleicht ab) | invalid (Zug regelwidrig).
create or replace function public.g2048_sync(
  p_username text, p_code text, p_game_id uuid, p_base integer, p_moves smallint[],
  p_play_ms bigint default 0, p_force boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_p public.g2048_players%rowtype;
  v_g public.g2048_games%rowtype;
  v_moves smallint[] := coalesce(p_moves, '{}');
  v_len integer := coalesce(array_length(p_moves, 1), 0);
  v_base integer := coalesce(p_base, 0);
  v_overlap integer; v_new smallint[]; v_all smallint[]; v_state jsonb; v_status text; v_score integer; v_tile integer;
  v_record boolean := false; v_seed bigint;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_game_id is null then raise exception 'g2048: Partie fehlt'; end if;
  if v_len > 5000 then raise exception 'g2048: zu viele Züge in einer Anfrage'; end if;
  if v_base < 0 then raise exception 'g2048: ungültige Version'; end if;

  insert into public.g2048_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  -- Zeilensperre je Spieler: gleichzeitige Anfragen (zwei Tabs/Geräte, Wiederholungen) laufen nacheinander.
  select * into v_p from public.g2048_players where user_id = v_me.id for update;
  select * into v_g from public.g2048_games where id = p_game_id for update;
  if found and v_g.user_id <> v_me.id then raise exception 'g2048: unbekannte Partie'; end if;

  if not found then
    -- Neue Partie: nur mit der vom Server vergebenen ID/Seed
    if p_game_id <> v_p.next_game_id then
      return private.g2048_reply(v_me.id, 'mismatch', 'unknown', null, true);
    end if;
    if v_base <> 0 then
      return private.g2048_reply(v_me.id, 'mismatch', 'ahead', null, true);
    end if;
    v_seed := v_p.next_seed;
    begin
      v_state := private.g2048_run(v_seed, null, v_moves);
    exception when raise_exception then
      if sqlerrm like 'g2048:%' then return private.g2048_reply(v_me.id, 'invalid', sqlerrm, null, true); end if;
      raise;
    end;
    update public.g2048_games set status = 'abandoned', ended_at = now(), updated_at = now()
      where user_id = v_me.id and status = 'active';
    v_score := (v_state->>'score')::integer;
    v_tile := (v_state->>'maxTile')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    insert into public.g2048_games (id, user_id, seed, status, version, moves, state, score, max_tile, merges, play_ms, ended_at)
    values (p_game_id, v_me.id, v_seed, v_status, v_len, v_moves, v_state, v_score, v_tile, (v_state->>'merges')::integer,
            least(greatest(coalesce(p_play_ms, 0), 0), v_len::bigint * 300000),
            case when v_status = 'over' then now() end);
    update public.g2048_players set next_game_id = gen_random_uuid(), next_seed = private.g2048_new_seed(), updated_at = now()
      where user_id = v_me.id;
  else
    if p_force then
      -- Konfliktauflösung: vollständige Zugliste ersetzt den Serverstand (nicht bei beendeten Partien).
      if v_g.status = 'over' then
        return private.g2048_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      if v_base <> 0 then raise exception 'g2048: Ersetzen braucht die vollständige Zugliste'; end if;
      perform public._social_rate_limit_check(v_me.id, 'g2048_force', 10, interval '1 day');
      begin
        v_state := private.g2048_run(v_g.seed, null, v_moves);
      exception when raise_exception then
        if sqlerrm like 'g2048:%' then return private.g2048_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      update public.g2048_games set status = 'abandoned', ended_at = now(), updated_at = now()
        where user_id = v_me.id and status = 'active' and id <> v_g.id;
      v_all := v_moves;
      update public.g2048_games set forced = least(forced + 1, 32000) where id = v_g.id;
    else
      if v_g.status = 'abandoned' then
        return private.g2048_reply(v_me.id, 'mismatch', 'replaced', v_g.id, true);
      end if;
      if v_base > v_g.version then
        return private.g2048_reply(v_me.id, 'mismatch', 'ahead', v_g.id, true);
      end if;
      v_overlap := v_g.version - v_base;
      if v_overlap > 0 and (v_len < v_overlap or v_g.moves[v_base + 1 : v_g.version] is distinct from v_moves[1 : v_overlap]) then
        return private.g2048_reply(v_me.id, 'mismatch',
          case when v_len <= v_overlap and v_g.moves[v_base + 1 : v_base + v_len] = v_moves then 'behind' else 'diverged' end,
          v_g.id, true);
      end if;
      v_new := v_moves[v_overlap + 1 : v_len];
      if coalesce(array_length(v_new, 1), 0) = 0 then
        update public.g2048_games
          set play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), version::bigint * 300000))
          where id = v_g.id;
        return private.g2048_reply(v_me.id, 'ok', null, v_g.id, false);
      end if;
      if v_g.status = 'over' then
        return private.g2048_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      begin
        v_state := private.g2048_run(v_g.seed, v_g.state, v_new);
      exception when raise_exception then
        if sqlerrm like 'g2048:%' then return private.g2048_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      v_all := v_g.moves[1 : v_g.version] || v_new;
    end if;

    v_score := (v_state->>'score')::integer;
    v_tile := (v_state->>'maxTile')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    update public.g2048_games set
      status = v_status,
      version = coalesce(array_length(v_all, 1), 0),
      moves = v_all,
      state = v_state,
      score = v_score,
      max_tile = v_tile,
      merges = (v_state->>'merges')::integer,
      play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), coalesce(array_length(v_all, 1), 0)::bigint * 300000)),
      updated_at = now(),
      score_at = case when v_score <> score then now() else score_at end,
      ended_at = case when v_status = 'over' then coalesce(ended_at, now()) else null end
    where id = v_g.id;
  end if;

  -- Rekord (nur aus nachgerechneten Zügen) + Profil-Highscore
  if v_score > v_p.best_score then
    update public.g2048_players set best_score = v_score, best_tile = v_tile, best_at = now(), best_game_id = p_game_id, updated_at = now()
      where user_id = v_me.id;
    update public.accounts
      set highscores = jsonb_set(coalesce(highscores, '{}'::jsonb), '{g2048}', to_jsonb(v_score))
      where id = v_me.id and coalesce((highscores->>'g2048')::bigint, 0) < v_score;
    v_record := true;
  end if;

  return private.g2048_reply(v_me.id, 'ok', null, p_game_id, false, v_record);
end $$;

-- ── RPC: Bestenliste ───────────────────────────────────────────────────────────
-- p_scope: global (Rekorde) | friends (Rekorde von mir + bestätigten Freunden) | week | month
-- (beste Partie im laufenden Kalender-Zeitraum, Europe/Berlin). Ohne Login: global/week/month ohne „me“.
create or replace function public.g2048_leaderboard(
  p_username text, p_code text, p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_local timestamp := now() at time zone 'Europe/Berlin';
  v_from timestamptz;
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then
    v_me := (public._social_require_account(p_username, p_code)).id;
  end if;
  if v_scope not in ('global', 'friends', 'week', 'month') then raise exception 'g2048: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'g2048: Anmeldung nötig'; end if;
  v_from := case v_scope
    when 'week' then date_trunc('week', v_local) at time zone 'Europe/Berlin'
    when 'month' then date_trunc('month', v_local) at time zone 'Europe/Berlin' end;

  with scores as (
    select p.user_id, p.best_score as score, p.best_tile::integer as tile, p.best_at as at
    from public.g2048_players p
    where v_scope in ('global', 'friends') and p.best_score > 0
      and (v_scope = 'global' or p.user_id = v_me
           or (public._social_are_friends(v_me, p.user_id) and not public._social_is_blocked(v_me, p.user_id)))
    union all
    select x.user_id, x.score, x.tile, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.max_tile::integer as tile, g.score_at as at
      from public.g2048_games g
      where v_scope in ('week', 'month') and g.version > 0 and g.score > 0 and g.score_at >= v_from
      order by g.user_id, g.score desc, g.score_at asc
    ) x
  ), ranked as (
    select s.user_id, s.score, s.tile, s.at,
           rank() over (order by s.score desc) as rnk,
           row_number() over (order by s.score desc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
  )
  select
    (select coalesce(jsonb_agg(private.g2048_row_json(r.user_id, r.rnk, r.score, r.tile, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.g2048_row_json(r.user_id, r.rnk, r.score, r.tile, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'from', v_from);
end $$;

-- ── RPC: eigene beste Partien ──────────────────────────────────────────────────
create or replace function public.g2048_history(p_username text, p_code text, p_limit integer default 10)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'score', g.score, 'max_tile', g.max_tile, 'merges', g.merges,
             'moves', g.version, 'status', g.status, 'started_at', g.started_at,
             'score_at', g.score_at, 'ended_at', g.ended_at) order by g.score desc, g.score_at)
    from (select * from public.g2048_games
          where user_id = v_me.id and version > 0
          order by score desc, score_at limit least(greatest(coalesce(p_limit, 10), 1), 50)) g
  ), '[]'::jsonb);
end $$;

revoke execute on function public.g2048_state(text, text) from public;
revoke execute on function public.g2048_sync(text, text, uuid, integer, smallint[], bigint, boolean) from public;
revoke execute on function public.g2048_leaderboard(text, text, text, integer, integer) from public;
revoke execute on function public.g2048_history(text, text, integer) from public;
grant execute on function public.g2048_state(text, text) to anon, authenticated;
grant execute on function public.g2048_sync(text, text, uuid, integer, smallint[], bigint, boolean) to anon, authenticated;
grant execute on function public.g2048_leaderboard(text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.g2048_history(text, text, integer) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/77_account_bans.sql
-- #############################################################################

-- =============================================================================
-- BANN-SYSTEM – Namensbann, Bestenlisten-Bann, komplette Sperre
-- =============================================================================
-- Drei Arten (accounts.locked / ban_name / ban_leaderboard, Spalten in schema/00_core.sql):
--   • lock         komplett gesperrt: Login und alle RPCs scheitern („Account gesperrt“, Grund im DETAIL).
--   • name         Name unzulässig: display_name wird zu „Player“ + 5 Zufallsziffern, der alte Name steht in
--                  ban_name_prev. Der Spieler kann sich noch anmelden, aber sonst nichts nutzen
--                  (_social_require_account / account_save lehnen ab), bis er über account_change_name einen
--                  anderen Namen wählt (ohne 7-Tage-Wartezeit; nicht der alte, nicht „Player…“, nicht ähnlich).
--                  Hebt der Admin den Bann auf, kommt der alte Name zurück.
--   • leaderboard  Bestenlisten-Bann: alle Rekorde werden gelöscht (private.purge_account_records) und der
--                  Account taucht in keiner Bestenliste mehr auf. accounts.highscores bleibt leer (Trigger).
--                  Spielen bleibt möglich, neue Ergebnisse zählen nicht.
-- Dev-Accounts können nicht gebannt werden. Jede Aktion landet in account_admin_audit.
-- Bedienung: Admin-Konsole (admin_console_set_account_ban) und Admin-Code-Variante (account_admin_set_ban).
--
-- Die Bestenlisten selbst filtern über accounts.ban_leaderboard (Blockboom, 2048, Geo, Schätzfragen, Wordle,
-- Sudoku, Solitär, Turbo Rush, Minesweeper, Spioniro Rush, Turnier-Gewinner); Rekorde im Profil/Casino/Suika laufen über accounts.highscores.
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

-- ── Zufallsname für den Namensbann ─────────────────────────────────────────────
create or replace function private.ban_alias_name()
returns text language sql volatile set search_path = '' as $$
  select 'Player' || (10000 + floor(random() * 90000))::integer::text
$$;

-- ── Bestenlisten-Bann: Profil-Rekorde bleiben leer ────────────────────────────
create or replace function private.accounts_lb_ban_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.ban_leaderboard, false) and new.highscores is distinct from '{}'::jsonb then
    new.highscores := '{}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists accounts_lb_ban_guard on public.accounts;
create trigger accounts_lb_ban_guard before update on public.accounts
  for each row execute function private.accounts_lb_ban_guard();

-- ── Name an den Stellen aktualisieren, die ihn kopiert speichern ───────────────
create or replace function private.ban_sync_display_name(p_id uuid, p_username text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.casino_scores set name = left(p_name, 14)
    where account_verified = true and (account_id = p_id or account_username = p_username);
  update public.estimation_daily_answers set player_name = left(p_name, 24) where account_id = p_id;
end $$;

-- ── Alle Rekorde eines Accounts löschen ────────────────────────────────────────
-- Laufende Partien bleiben (sonst bricht der Spielstand weg); sie zählen nicht mehr, weil die Bestenlisten
-- Bestenlisten-Gebannte ausblenden. Ergebnis: Anzahl gelöschter Einträge je Bereich.
create or replace function private.purge_account_records(p_id uuid, p_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'::jsonb; n bigint;
begin
  update public.accounts set highscores = '{}'::jsonb where id = p_id;
  delete from public.casino_scores where account_verified = true and (account_id = p_id or account_username = p_username);
  get diagnostics n = row_count; r := r || jsonb_build_object('casino', n);
  delete from public.turborush_time_trial_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turborush_zeiten', n);
  delete from public.turborush_tournament_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turniere', n);
  update public.blockboom_players set best_score = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_rekord', n);
  delete from public.blockboom_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_partien', n);
  update public.g2048_players set best_score = 0, best_tile = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_rekord', n);
  delete from public.g2048_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_partien', n);
  delete from public.geo_games where user_id = p_id and status = 'finished';
  get diagnostics n = row_count; r := r || jsonb_build_object('geo', n);
  delete from public.solitaire_games where user_id = p_id and status = 'won';
  get diagnostics n = row_count; r := r || jsonb_build_object('solitaer', n);
  delete from public.estimation_daily_answers where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('schaetzfragen_daily', n);
  delete from public.wordle_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('wordle_daily', n);
  delete from public.sudoku_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('sudoku_daily', n);
  -- Minesweeper (78_minesweeper.sql): Bestzeiten und Duell-Bilanz. Tabelle wird erst dort angelegt → dynamisch.
  if pg_catalog.to_regclass('public.mines_stats') is not null then
    execute 'delete from public.mines_stats where user_id = $1' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('minesweeper', n);
  end if;
  -- Spioniro Rush (82_rush.sql): Rekorde und gewertete Läufe. Tabellen erst dort → dynamisch.
  if pg_catalog.to_regclass('public.rush_best') is not null then
    execute 'delete from public.rush_best where user_id = $1' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('rush_rekorde', n);
    execute 'delete from public.rush_runs where user_id = $1 and status = ''done''' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('rush_laeufe', n);
  end if;
  return r;
end $$;

-- ── Kern: Bann setzen oder aufheben ────────────────────────────────────────────
-- p_kind: lock | name | leaderboard · p_on: true = bannen, false = aufheben · p_reason: optional (max. 200 Zeichen),
-- wird dem Spieler angezeigt. Wird nur von den Admin-RPCs unten aufgerufen.
create or replace function private.admin_set_ban(p_actor text, p_target text, p_kind text, p_on boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.accounts%rowtype;
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_on boolean := coalesce(p_on, false);
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_alias text;
  v_deleted jsonb := '{}'::jsonb;
  v_name text;
begin
  if v_kind not in ('lock', 'name', 'leaderboard') then raise exception 'Unbekannte Bann-Art'; end if;
  select * into v_t from public.accounts where username = lower(btrim(coalesce(p_target, ''))) for update;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_on and v_t.role = 'dev' then raise exception 'Dev-Accounts können nicht gebannt werden'; end if;

  if v_kind = 'lock' then
    update public.accounts set
      locked = v_on,
      ban_reason = case when v_on then coalesce(v_reason, ban_reason)
                        when ban_name or ban_leaderboard then ban_reason else null end,
      banned_at = case when v_on then now() else banned_at end,
      banned_by = case when v_on then p_actor else banned_by end
    where id = v_t.id;

  elsif v_kind = 'name' then
    if v_on and not coalesce(v_t.ban_name, false) then
      v_alias := private.ban_alias_name();
      update public.accounts set
        ban_name = true, ban_name_prev = display_name, display_name = v_alias,
        ban_reason = coalesce(v_reason, ban_reason), banned_at = now(), banned_by = p_actor
      where id = v_t.id;
      perform private.ban_sync_display_name(v_t.id, v_t.username, v_alias);
    elsif v_on then
      update public.accounts set ban_reason = coalesce(v_reason, ban_reason) where id = v_t.id;   -- schon gebannt: nur Grund
    elsif coalesce(v_t.ban_name, false) then
      -- Aufheben: der alte Name kommt zurück
      v_name := coalesce(nullif(v_t.ban_name_prev, ''), v_t.display_name);
      update public.accounts set
        display_name = v_name, ban_name = false, ban_name_prev = null,
        ban_reason = case when locked or ban_leaderboard then ban_reason else null end
      where id = v_t.id;
      perform private.ban_sync_display_name(v_t.id, v_t.username, v_name);
    end if;

  else
    if v_on then
      update public.accounts set
        ban_leaderboard = true, ban_reason = coalesce(v_reason, ban_reason), banned_at = now(), banned_by = p_actor
      where id = v_t.id;
      v_deleted := private.purge_account_records(v_t.id, v_t.username);
    else
      update public.accounts set
        ban_leaderboard = false,
        ban_reason = case when locked or ban_name then ban_reason else null end
      where id = v_t.id;
    end if;
  end if;

  insert into public.account_admin_audit (admin_username, target_username, action)
  values (p_actor, v_t.username,
          (case when v_on then 'ban:' else 'unban:' end) || v_kind || coalesce(' – ' || left(v_reason, 80), ''));

  select * into v_t from public.accounts where id = v_t.id;
  return jsonb_build_object('ok', true, 'kind', v_kind, 'on', v_on, 'deleted', v_deleted,
    'display_name', v_t.display_name, 'locked', coalesce(v_t.locked, false),
    'ban_name', coalesce(v_t.ban_name, false), 'ban_leaderboard', coalesce(v_t.ban_leaderboard, false));
end $$;

-- ── RPC: Admin-Konsole (Sitzungstoken) ─────────────────────────────────────────
create or replace function public.admin_console_set_account_ban(
  p_token text, p_target_username text, p_kind text, p_on boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);
  return private.admin_set_ban(v_actor, p_target_username, p_kind, p_on, p_reason);
end $$;

-- ── RPC: Dev-Account mit Account-Code (wie account_admin_set_lock) ─────────────
create or replace function public.account_admin_set_ban(
  p_admin_username text, p_admin_code text, p_target_username text, p_kind text, p_on boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return private.admin_set_ban(v_me.username, p_target_username, p_kind, p_on, p_reason);
end $$;

revoke execute on function private.ban_alias_name() from public, anon, authenticated;
revoke execute on function private.accounts_lb_ban_guard() from public, anon, authenticated;
revoke execute on function private.ban_sync_display_name(uuid, text, text) from public, anon, authenticated;
revoke execute on function private.purge_account_records(uuid, text) from public, anon, authenticated;
revoke execute on function private.admin_set_ban(text, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.admin_console_set_account_ban(text, text, text, boolean, text) from public;
revoke execute on function public.account_admin_set_ban(text, text, text, text, boolean, text) from public;
grant execute on function public.admin_console_set_account_ban(text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.account_admin_set_ban(text, text, text, text, boolean, text) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/78_minesweeper.sql
-- #############################################################################

-- =============================================================================
-- MINESWEEPER – Einzelspieler (gewertet), Duell per Matchmaking, privates Duell mit Raumcode
-- =============================================================================
-- Serverautoritativ: Die Minen eines gewerteten Spiels kennt nur der Server (private.mines_runs).
-- Jeder Zug (Aufdecken, Chording) läuft über public.mines_act; der Server rechnet Flood-Fill und Zahlen
-- (private.mines_apply, Regeln identisch zu games/minesweeper/logic.js) und schickt nur die neu
-- aufgedeckten Felder zurück. Die Minenliste kommt erst, wenn die Runde für diesen Spieler vorbei ist.
--
--   • Einzelspieler: Die Minen werden beim ersten Aufdecken gelegt – das Feld und seine Nachbarn bleiben frei.
--     Zeit: vom ersten bis zum letzten Klick. Der Client misst millisekundengenau; der Server misst mit
--     und akzeptiert die Client-Zeit nur innerhalb von ±500 ms seiner eigenen Messung (mines_clamp_ms).
--   • Duell: beide Spieler bekommen dieselbe, serverseitig erzeugte Minenanordnung mit demselben,
--     garantiert leeren Startfeld (wird für beide automatisch aufgedeckt). Start für beide zum Zeitpunkt
--     start_at (Countdown), Zeit ab start_at. Ergebnis ermittelt private.mines_settle:
--       – Wer zuerst löst, gewinnt. Fast gleichzeitige Lösungen: Gewinner steht erst fest, wenn der andere
--         die Zeit des ersten nicht mehr unterbieten kann (Toleranzfenster), gleiche Zeit = Unentschieden.
--       – Mine = diese Runde verloren; der andere spielt weiter. Beide Minen = Unentschieden.
--       – Aufgeben / Verbindung länger als 40 s weg = verloren (der andere gewinnt sofort).
--       – Zeitlimit (4 / 10 / 20 min): wer noch lebt, schlägt den, der auf eine Mine getreten ist;
--         leben beide noch, entscheidet der Fortschritt (aufgedeckte sichere Felder).
--   • Matchmaking: Warteschlange je Schwierigkeit (public.mines_queue), Paarung unter Advisory-Lock.
--   • Privates Duell: Raum mit Code (private.room_code_issue, 63_room_codes.sql), Host wählt die Schwierigkeit.
--   • Revanche: beide stimmen zu → neues Match mit denselben Spielern (mines_rematch).
--   • Bestenlisten: beste Zeit je Schwierigkeit (nur gewertete Einzelspiele), Duell-Siege, Duell-Siegquote.
--
-- Spielzüge authentifizieren sich über run_id + token (einmalig per Konto-Login ausgegeben) – kein bcrypt je Klick.
-- Benutzerdefinierte Felder und Gäste spielen nur lokal (nicht gewertet).
--
-- Setzt 05_social.sql (_social_require_account, Freunde) und 63_room_codes.sql voraus. Idempotent.
-- =============================================================================

create schema if not exists private;

-- ── Tabellen ───────────────────────────────────────────────────────────────────
create table if not exists public.mines_matches (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid,
  difficulty   text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  w            integer not null, h integer not null, m integer not null,
  safe_total   integer not null,
  opening      integer not null,
  p1           uuid not null references public.accounts(id) on delete cascade,
  p2           uuid not null references public.accounts(id) on delete cascade,
  p1_name      text not null, p2_name text not null,
  p1_avatar    text not null default '', p2_avatar text not null default '',
  start_at     timestamptz not null,
  deadline     timestamptz not null,
  status       text not null default 'running' check (status in ('running', 'done')),
  p1_status    text not null default 'playing' check (p1_status in ('playing', 'won', 'lost', 'forfeit', 'disconnect', 'timeout', 'beaten')),
  p2_status    text not null default 'playing' check (p2_status in ('playing', 'won', 'lost', 'forfeit', 'disconnect', 'timeout', 'beaten')),
  p1_progress  integer not null default 0, p2_progress integer not null default 0,
  p1_ms        integer, p2_ms integer,
  p1_seen      timestamptz not null default now(), p2_seen timestamptz not null default now(),
  p1_rematch   boolean not null default false, p2_rematch boolean not null default false,
  p1_gone      boolean not null default false, p2_gone boolean not null default false,
  winner       smallint check (winner in (0, 1, 2)),
  reason       text,
  next_match_id uuid,
  ended_at     timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 0
);
create index if not exists mines_matches_p1_idx on public.mines_matches (p1, created_at desc);
create index if not exists mines_matches_p2_idx on public.mines_matches (p2, created_at desc);

create table if not exists public.mines_rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  host        uuid not null references public.accounts(id) on delete cascade,
  guest       uuid references public.accounts(id) on delete set null,
  host_name   text not null, guest_name text,
  host_avatar text not null default '', guest_avatar text not null default '',
  difficulty  text not null default 'beginner' check (difficulty in ('beginner', 'intermediate', 'expert')),
  match_id    uuid,
  host_seen   timestamptz not null default now(), guest_seen timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 0
);

create table if not exists public.mines_queue (
  user_id    uuid primary key references public.accounts(id) on delete cascade,
  difficulty text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  joined_at  timestamptz not null default now(),
  seen_at    timestamptz not null default now()
);

create table if not exists public.mines_stats (
  user_id      uuid not null references public.accounts(id) on delete cascade,
  difficulty   text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  games        integer not null default 0,
  wins         integer not null default 0,
  losses       integer not null default 0,
  best_ms      integer,
  best_at      timestamptz,
  total_win_ms bigint not null default 0,
  duel_games   integer not null default 0,
  duel_wins    integer not null default 0,
  duel_losses  integer not null default 0,
  duel_draws   integer not null default 0,
  duel_best_ms integer,
  updated_at   timestamptz not null default now(),
  primary key (user_id, difficulty)
);
create index if not exists mines_stats_best_idx on public.mines_stats (difficulty, best_ms, best_at) where best_ms is not null;

create table if not exists private.mines_runs (
  id          uuid primary key default gen_random_uuid(),
  token       uuid not null default gen_random_uuid(),
  user_id     uuid not null references public.accounts(id) on delete cascade,
  kind        text not null check (kind in ('solo', 'duel')),
  match_id    uuid references public.mines_matches(id) on delete cascade,
  seat        smallint,
  difficulty  text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  w           integer not null, h integer not null, m integer not null,
  mines       text,                    -- '0'/'1' je Feld (Zeile für Zeile), null bis zum ersten Klick (Einzelspieler)
  rev         text not null,           -- '0'/'1' je Feld: aufgedeckt
  safe_total  integer not null,
  revealed    integer not null default 0,
  actions     integer not null default 0,
  status      text not null default 'ready' check (status in ('ready', 'playing', 'won', 'lost', 'abandoned', 'forfeit', 'disconnect', 'timeout', 'beaten')),
  started_at  timestamptz,
  ended_at    timestamptz,
  client_ms   integer,
  official_ms integer,
  hit         integer,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists mines_runs_user_idx on private.mines_runs (user_id, kind, status);
create index if not exists mines_runs_match_idx on private.mines_runs (match_id);

alter table public.mines_matches enable row level security;
alter table public.mines_rooms enable row level security;
alter table public.mines_queue enable row level security;
alter table public.mines_stats enable row level security;
alter table private.mines_runs enable row level security;

-- Matches und Räume enthalten keine Geheimnisse (Minen liegen in private.mines_runs): lesbar für Realtime.
drop policy if exists "mines matches read" on public.mines_matches;
create policy "mines matches read" on public.mines_matches for select to anon, authenticated using (true);
drop policy if exists "mines rooms read" on public.mines_rooms;
create policy "mines rooms read" on public.mines_rooms for select to anon, authenticated using (true);
revoke all on public.mines_matches, public.mines_rooms, public.mines_queue, public.mines_stats from public, anon, authenticated;
grant select on public.mines_matches, public.mines_rooms to anon, authenticated;
revoke all on private.mines_runs from public, anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.mines_matches; exception when duplicate_object or undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.mines_rooms; exception when duplicate_object or undefined_object then null; end $$;

-- ── Engine ─────────────────────────────────────────────────────────────────────
-- Feste Schwierigkeiten: [Breite, Höhe, Minen, Zeitlimit im Duell in Sekunden]
create or replace function private.mines_cfg(p_d text) returns integer[]
language sql immutable set search_path = '' as $$
  select case p_d when 'beginner' then array[9, 9, 10, 240]
                  when 'intermediate' then array[16, 16, 40, 600]
                  when 'expert' then array[30, 16, 99, 1200] end
$$;

create or replace function private.mines_now_ms() returns bigint
language sql volatile set search_path = '' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

create or replace function private.mines_ms(p_from timestamptz, p_to timestamptz) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, round(extract(epoch from (p_to - p_from)) * 1000))::integer
$$;

-- Nachbarn eines Feldes (0-basiert, Zeile für Zeile)
create or replace function private.mines_nbrs(p_w integer, p_h integer, p_i integer) returns integer[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(((p_i / p_w) + dy) * p_w + (p_i % p_w) + dx order by dy, dx), '{}')
  from generate_series(-1, 1) dy, generate_series(-1, 1) dx
  where (dx <> 0 or dy <> 0)
    and (p_i % p_w) + dx between 0 and p_w - 1
    and (p_i / p_w) + dy between 0 and p_h - 1
$$;

-- Minen zufällig legen: p_safe und (wenn genug Platz) seine Nachbarn bleiben frei → das Startfeld ist eine 0.
create or replace function private.mines_place(p_w integer, p_h integer, p_m integer, p_safe integer) returns text
language plpgsql volatile set search_path = '' as $$
declare n integer := p_w * p_h; v_ex integer[]; v_out text;
begin
  if p_m < 1 or p_m >= n then raise exception 'mines: ungültige Minenzahl'; end if;
  v_ex := case when p_safe is null then '{}'::integer[] else array[p_safe] || private.mines_nbrs(p_w, p_h, p_safe) end;
  if n - coalesce(array_length(v_ex, 1), 0) < p_m then v_ex := array[p_safe]; end if;
  select string_agg(case when c.i is null then '0' else '1' end, '' order by g.i) into v_out
  from generate_series(0, n - 1) g(i)
  left join (select s.i from generate_series(0, n - 1) s(i) where not (s.i = any(v_ex)) order by random() limit p_m) c on c.i = g.i;
  return v_out;
end $$;

-- ── Ohne Raten ─────────────────────────────────────────────────────────────────
-- Arrays hier mit Untergrenze 0 (Feldindex = Arrayindex). Nachbartabelle: 8 Einträge je Feld, -1 = keiner (nur am Ende).
create or replace function private.mines_nbtable(p_w integer, p_h integer) returns integer[]
language plpgsql immutable set search_path = '' as $$
declare n integer := p_w * p_h; v integer[] := array_fill(-1, array[n * 8], array[0]); i integer; k integer; x integer; y integer; dx integer; dy integer;
begin
  for i in 0 .. n - 1 loop
    x := i % p_w; y := i / p_w; k := 0;
    for dy in -1 .. 1 loop for dx in -1 .. 1 loop
      if (dx <> 0 or dy <> 0) and x + dx between 0 and p_w - 1 and y + dy between 0 and p_h - 1 then
        v[i * 8 + k] := (y + dy) * p_w + x + dx; k := k + 1;
      end if;
    end loop; end loop;
  end loop;
  return v;
end $$;

-- Logik-Löser, gleiche Regeln wie MinesLogic.solve (games/minesweeper/logic.js):
--   1. Zahl − erkannte Minen = 0 → verdeckte Nachbarn sicher; = Zahl verdeckter Nachbarn → alles Minen
--   2. Paarregel: zwei offene Zahlen (Abstand ≤ 2) mit gemeinsamen verdeckten Feldern → Aussage über die Felder von b außerhalb von a
--   3. Gesamtzahl der Minen
-- p_st: 0 verdeckt, 1 offen, 2 als Mine erkannt (wird fortgeschrieben). p_queue: zu prüfende offene Felder,
-- p_reveal: Feld, das zuerst geöffnet wird (Startfeld) oder null. p_ok: alle sicheren Felder offen (ohne Raten).
create or replace function private.mines_solve(p_w integer, p_h integer, p_m integer, p_mines smallint[], p_cnt smallint[],
  p_nb integer[], p_queue integer[], p_reveal integer, inout p_st smallint[], out p_ok boolean)
language plpgsql immutable set search_path = '' as $$
declare
  n integer := p_w * p_h; q integer[]; qt integer := 0; fl integer[]; ft integer := 0; v_open integer := 0; v_known integer := 0;
  i integer; k integer; c integer; r integer; u integer; f integer; ua integer; fa integer; ub integer; fb integer;
  v_both integer; v_only integer; ra integer; rb integer; ax integer; ay integer; bx integer; b integer;
  v_prog boolean; v_mine boolean; v_safe boolean; v_unk integer;
begin
  q := array_fill(0, array[18 * n + coalesce(array_length(p_queue, 1), 0) + 16], array[0]);
  fl := array_fill(0, array[9 * n + 16], array[0]);
  foreach i in array coalesce(p_queue, '{}') loop q[qt] := i; qt := qt + 1; end loop;
  if p_reveal is not null then fl[0] := p_reveal; ft := 1; end if;
  for i in 0 .. n - 1 loop
    if p_st[i] = 1 then v_open := v_open + 1; elsif p_st[i] = 2 then v_known := v_known + 1; end if;
  end loop;
  loop
    -- Öffnen (Flood-Fill); jede neu offene Zahl und ihre offenen Nachbarn kommen in die Warteschlange
    while ft > 0 loop
      ft := ft - 1; c := fl[ft];
      continue when p_st[c] <> 0;
      if p_mines[c] = 1 then raise exception 'mines: Löser öffnet Mine'; end if;
      p_st[c] := 1; v_open := v_open + 1; q[qt] := c; qt := qt + 1;
      for k in 0 .. 7 loop
        r := p_nb[c * 8 + k]; exit when r < 0;
        if p_st[r] = 1 then q[qt] := r; qt := qt + 1;
        elsif p_st[r] = 0 and p_cnt[c] = 0 then fl[ft] := r; ft := ft + 1; end if;
      end loop;
    end loop;
    -- 1. Einzelregel (je Eintrag; sichere Felder werden oben geöffnet)
    if qt > 0 then
      qt := qt - 1; i := q[qt];
      continue when p_st[i] <> 1 or p_cnt[i] = 0;
      u := 0; f := 0;
      for k in 0 .. 7 loop
        c := p_nb[i * 8 + k]; exit when c < 0;
        if p_st[c] = 0 then u := u + 1; elsif p_st[c] = 2 then f := f + 1; end if;
      end loop;
      continue when u = 0;
      if p_cnt[i] - f = 0 then
        for k in 0 .. 7 loop c := p_nb[i * 8 + k]; exit when c < 0; if p_st[c] = 0 then fl[ft] := c; ft := ft + 1; end if; end loop;
      elsif p_cnt[i] - f = u then
        for k in 0 .. 7 loop
          c := p_nb[i * 8 + k]; exit when c < 0;
          if p_st[c] = 0 then
            p_st[c] := 2; v_known := v_known + 1;
            for b in 0 .. 7 loop r := p_nb[c * 8 + b]; exit when r < 0; if p_st[r] = 1 then q[qt] := r; qt := qt + 1; end if; end loop;
          end if;
        end loop;
      end if;
      continue;
    end if;
    if v_open = n - p_m then p_ok := true; return; end if;
    -- 2. Paarregel
    v_prog := false;
    <<la>> for a in 0 .. n - 1 loop
      continue la when p_st[a] <> 1 or p_cnt[a] = 0;
      ax := a % p_w; ay := a / p_w;
      for dy in -2 .. 2 loop
        continue when ay + dy < 0 or ay + dy >= p_h;
        <<lb>> for dx in -2 .. 2 loop
          bx := ax + dx;
          continue lb when (dx = 0 and dy = 0) or bx < 0 or bx >= p_w;
          b := (ay + dy) * p_w + bx;
          continue lb when p_st[b] <> 1 or p_cnt[b] = 0;
          ua := 0; fa := 0;
          for k in 0 .. 7 loop
            c := p_nb[a * 8 + k]; exit when c < 0;
            if p_st[c] = 0 then ua := ua + 1; elsif p_st[c] = 2 then fa := fa + 1; end if;
          end loop;
          continue la when ua = 0;
          ub := 0; fb := 0; v_both := 0;
          for k in 0 .. 7 loop
            c := p_nb[b * 8 + k]; exit when c < 0;
            if p_st[c] = 0 then
              ub := ub + 1;
              if abs(c % p_w - ax) <= 1 and abs(c / p_w - ay) <= 1 then v_both := v_both + 1; end if;
            elsif p_st[c] = 2 then fb := fb + 1; end if;
          end loop;
          v_only := ub - v_both;
          continue lb when v_both = 0 or v_only = 0;
          ra := p_cnt[a] - fa; rb := p_cnt[b] - fb;
          v_mine := rb - least(ra, v_both) = v_only;
          v_safe := rb = greatest(0, ra - (ua - v_both));
          continue lb when not v_mine and not v_safe;
          for k in 0 .. 7 loop
            c := p_nb[b * 8 + k]; exit when c < 0;
            continue when p_st[c] <> 0 or (abs(c % p_w - ax) <= 1 and abs(c / p_w - ay) <= 1);
            if v_mine then
              p_st[c] := 2; v_known := v_known + 1;
              for i in 0 .. 7 loop r := p_nb[c * 8 + i]; exit when r < 0; if p_st[r] = 1 then q[qt] := r; qt := qt + 1; end if; end loop;
            else
              -- sofort öffnen (wie MinesLogic.solve), damit die nächsten Paare den neuen Stand sehen
              fl[ft] := c; ft := ft + 1;
              while ft > 0 loop
                ft := ft - 1; i := fl[ft];
                continue when p_st[i] <> 0;
                if p_mines[i] = 1 then raise exception 'mines: Löser öffnet Mine'; end if;
                p_st[i] := 1; v_open := v_open + 1; q[qt] := i; qt := qt + 1;
                for f in 0 .. 7 loop
                  r := p_nb[i * 8 + f]; exit when r < 0;
                  if p_st[r] = 1 then q[qt] := r; qt := qt + 1;
                  elsif p_st[r] = 0 and p_cnt[i] = 0 then fl[ft] := r; ft := ft + 1; end if;
                end loop;
              end loop;
            end if;
          end loop;
          v_prog := true;
        end loop;
      end loop;
    end loop;
    continue when v_prog;
    -- 3. Gesamtzahl der Minen
    if v_known = p_m then
      for i in 0 .. n - 1 loop if p_st[i] = 0 then fl[ft] := i; ft := ft + 1; end if; end loop;
      continue;
    end if;
    v_unk := 0;
    for i in 0 .. n - 1 loop if p_st[i] = 0 then v_unk := v_unk + 1; end if; end loop;
    p_ok := p_m - v_known = v_unk;
    return;
  end loop;
end $$;

-- Minenkette ('0'/'1') → Array mit Untergrenze 0 und Zahlen
create or replace function private.mines_bits(p_mines text) returns smallint[]
language plpgsql immutable set search_path = '' as $$
declare n integer := char_length(p_mines); v smallint[] := array_fill(0::smallint, array[n], array[0]); i integer;
begin
  for i in 0 .. n - 1 loop if substr(p_mines, i + 1, 1) = '1' then v[i] := 1; end if; end loop;
  return v;
end $$;
create or replace function private.mines_counts(p_mines smallint[], p_nb integer[]) returns smallint[]
language plpgsql immutable set search_path = '' as $$
declare n integer := array_length(p_mines, 1); v smallint[] := array_fill(0::smallint, array[n], array[0]); i integer; k integer; c integer;
begin
  for i in 0 .. n - 1 loop
    continue when p_mines[i] = 0;
    for k in 0 .. 7 loop c := p_nb[i * 8 + k]; exit when c < 0; v[c] := v[c] + 1; end loop;
  end loop;
  return v;
end $$;

-- Ist das Feld vom Startfeld aus ohne Raten lösbar? (= MinesLogic.solvable)
create or replace function private.mines_solvable(p_w integer, p_h integer, p_m integer, p_mines text, p_start integer) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_mines smallint[] := private.mines_bits(p_mines); v_nb integer[] := private.mines_nbtable(p_w, p_h); r record;
begin
  if v_mines[p_start] = 1 then return false; end if;
  select * into r from private.mines_solve(p_w, p_h, p_m, v_mines, private.mines_counts(v_mines, v_nb), v_nb, '{}', p_start,
                                            array_fill(0::smallint, array[p_w * p_h], array[0]));
  return r.p_ok;
end $$;

-- Minen legen, vom Startfeld p_safe aus ohne Raten lösbar (Ablauf wie MinesLogic.generateNoGuess):
-- zufällig legen und lösen; steckt der Löser fest, eine Mine am Rand des offenen Bereichs auf ein verdecktes Innenfeld
-- umlegen und weiterlösen. Gelöst nach Umlegen → frische Prüfung vom Start. Kein Innenfeld frei → neu würfeln.
create or replace function private.mines_generate(p_w integer, p_h integer, p_m integer, p_safe integer) returns text
language plpgsql volatile set search_path = '' as $$
declare
  n integer := p_w * p_h; v_txt text; v_mines smallint[]; v_cnt smallint[]; v_nb integer[]; v_st smallint[]; v_ex boolean[];
  v_queue integer[] := '{}'; v_reveal integer; v_resumed boolean := false; v_front integer[]; v_inner integer[]; nf integer; ni integer;
  v_adj boolean; r record; i integer; k integer; c integer; d integer; q integer; step integer;
begin
  v_txt := private.mines_place(p_w, p_h, p_m, p_safe);
  if p_safe is null then return v_txt; end if;
  v_nb := private.mines_nbtable(p_w, p_h);
  v_mines := private.mines_bits(v_txt);
  v_ex := array_fill(false, array[n], array[0]);
  v_ex[p_safe] := true;
  for k in 0 .. 7 loop c := v_nb[p_safe * 8 + k]; exit when c < 0; if v_mines[c] = 0 then v_ex[c] := true; end if; end loop;
  v_cnt := private.mines_counts(v_mines, v_nb);
  v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe;
  v_front := array_fill(0, array[n], array[0]); v_inner := array_fill(0, array[n], array[0]);
  for step in 1 .. 400 loop
    select * into r from private.mines_solve(p_w, p_h, p_m, v_mines, v_cnt, v_nb, v_queue, v_reveal, v_st);
    v_st := r.p_st; v_queue := '{}'; v_reveal := null;
    if r.p_ok then
      if not v_resumed then
        return array_to_string(array(select v_mines[g] from generate_series(0, n - 1) g order by g), '');
      end if;
      -- frische Gegenprüfung vom Startfeld
      v_cnt := private.mines_counts(v_mines, v_nb);
      v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe; v_resumed := false;
      continue;
    end if;
    nf := 0; ni := 0;
    for i in 0 .. n - 1 loop
      continue when v_st[i] <> 0 or v_ex[i];
      v_adj := false;
      for k in 0 .. 7 loop q := v_nb[i * 8 + k]; exit when q < 0; if v_st[q] = 1 then v_adj := true; exit; end if; end loop;
      if v_adj then
        if v_mines[i] = 1 then v_front[nf] := i; nf := nf + 1; end if;
      elsif v_mines[i] = 0 then v_inner[ni] := i; ni := ni + 1; end if;
    end loop;
    if nf = 0 or ni = 0 then
      v_mines := private.mines_bits(private.mines_place(p_w, p_h, p_m, p_safe));
      v_cnt := private.mines_counts(v_mines, v_nb);
      v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe; v_resumed := false;
      continue;
    end if;
    c := v_front[floor(random() * nf)::integer]; d := v_inner[floor(random() * ni)::integer];
    v_mines[c] := 0; v_mines[d] := 1;
    for k in 0 .. 7 loop
      q := v_nb[c * 8 + k];
      if q >= 0 then v_cnt[q] := v_cnt[q] - 1; if v_st[q] = 1 then v_queue := v_queue || q; end if; end if;
      q := v_nb[d * 8 + k];
      if q >= 0 then v_cnt[q] := v_cnt[q] + 1; end if;
    end loop;
    v_resumed := true;
  end loop;
  -- (nur bei sehr dichten Feldern denkbar) letzter Stand, Startbereich bleibt frei
  return array_to_string(array(select v_mines[g] from generate_series(0, n - 1) g order by g), '');
end $$;

-- Ein Zug. p_action: reveal | chord. p_flags: Flaggen des Spielers (nur fürs Chording und damit Flood-Fill
-- geflaggte Felder auslässt). Ergebnis: { rev, cells: [[feld, zahl], …], hit, revealed, changed }.
-- Regeln identisch zu MinesLogic.apply (games/minesweeper/logic.js):
--   reveal: verdecktes, ungeflaggtes Feld; Mine → hit; sonst Flood-Fill (0-Felder öffnen ihre Nachbarn,
--           geflaggte Felder bleiben zu).
--   chord:  aufgedeckte Zahl, deren Flaggen-Nachbarn genau der Zahl entsprechen → alle anderen verdeckten
--           Nachbarn werden aufgedeckt (Mine darunter → hit, kleinster Index).
create or replace function private.mines_apply(p_w integer, p_h integer, p_mines text, p_rev text,
  p_action text, p_cell integer, p_flags integer[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  n integer := p_w * p_h;
  v_mine boolean[]; v_rev boolean[]; v_flag boolean[]; v_cnt integer[];
  v_ci integer[] := '{}'; v_cn integer[] := '{}';
  v_hit integer; v_targets integer[] := '{}'; v_stack integer[]; v_len integer;
  i integer; p integer; q integer; x integer; y integer; nx integer; ny integer; c integer; f integer; v_total integer;
begin
  if p_cell is null or p_cell < 0 or p_cell >= n then raise exception 'mines: ungültiges Feld'; end if;
  if char_length(p_mines) <> n or char_length(p_rev) <> n then raise exception 'mines: Feld beschädigt'; end if;
  v_mine := array(select substr(p_mines, g, 1) = '1' from generate_series(1, n) g order by g);
  v_rev := array(select substr(p_rev, g, 1) = '1' from generate_series(1, n) g order by g);
  v_flag := array_fill(false, array[n]);
  foreach f in array coalesce(p_flags, '{}'::integer[]) loop
    if f between 0 and n - 1 and not v_rev[f + 1] then v_flag[f + 1] := true; end if;
  end loop;
  v_cnt := array_fill(0, array[n]);
  for i in 0 .. n - 1 loop
    if v_mine[i + 1] then
      x := i % p_w; y := i / p_w;
      for dy in -1 .. 1 loop for dx in -1 .. 1 loop
        nx := x + dx; ny := y + dy;
        if (dx <> 0 or dy <> 0) and nx between 0 and p_w - 1 and ny between 0 and p_h - 1 then
          v_cnt[ny * p_w + nx + 1] := v_cnt[ny * p_w + nx + 1] + 1;
        end if;
      end loop; end loop;
    end if;
  end loop;

  if p_action = 'reveal' then
    if not v_rev[p_cell + 1] and not v_flag[p_cell + 1] then v_targets := array[p_cell]; end if;
  elsif p_action = 'chord' then
    if v_rev[p_cell + 1] and v_cnt[p_cell + 1] > 0 then
      c := 0;
      x := p_cell % p_w; y := p_cell / p_w;
      for dy in -1 .. 1 loop for dx in -1 .. 1 loop
        nx := x + dx; ny := y + dy;
        if (dx <> 0 or dy <> 0) and nx between 0 and p_w - 1 and ny between 0 and p_h - 1 then
          q := ny * p_w + nx;
          if not v_rev[q + 1] then
            if v_flag[q + 1] then c := c + 1; else v_targets := v_targets || q; end if;
          end if;
        end if;
      end loop; end loop;
      if c <> v_cnt[p_cell + 1] then v_targets := '{}'; end if;
    end if;
  else
    raise exception 'mines: unbekannte Aktion';
  end if;

  foreach p in array v_targets loop
    if v_mine[p + 1] then v_hit := case when v_hit is null then p else least(v_hit, p) end; end if;
  end loop;

  if v_hit is null then
    foreach p in array v_targets loop
      v_stack := array[p];
      loop
        v_len := coalesce(array_length(v_stack, 1), 0);
        exit when v_len = 0;
        q := v_stack[v_len];
        v_stack := v_stack[1:v_len - 1];
        continue when v_rev[q + 1];
        v_rev[q + 1] := true;
        v_ci := v_ci || q; v_cn := v_cn || v_cnt[q + 1];
        if v_cnt[q + 1] = 0 then
          x := q % p_w; y := q / p_w;
          for dy in -1 .. 1 loop for dx in -1 .. 1 loop
            nx := x + dx; ny := y + dy;
            if (dx <> 0 or dy <> 0) and nx between 0 and p_w - 1 and ny between 0 and p_h - 1 then
              i := ny * p_w + nx;
              if not v_rev[i + 1] and not v_flag[i + 1] and not v_mine[i + 1] then v_stack := v_stack || i; end if;
            end if;
          end loop; end loop;
        end if;
      end loop;
    end loop;
  end if;

  select count(*) into v_total from unnest(v_rev) r where r;
  return jsonb_build_object(
    'rev', array_to_string(array(select case when v_rev[g] then '1' else '0' end from generate_series(1, n) g order by g), ''),
    'cells', coalesce((select jsonb_agg(jsonb_build_array(v_ci[k], v_cn[k]) order by k) from generate_subscripts(v_ci, 1) k), '[]'::jsonb),
    'hit', v_hit,
    'revealed', v_total,
    'changed', v_hit is not null or coalesce(array_length(v_ci, 1), 0) > 0);
end $$;

-- Alle aufgedeckten Felder mit Zahl (für Wiederaufnahme nach Neuladen)
create or replace function private.mines_cells(p_w integer, p_h integer, p_mines text, p_rev text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.i,
           (select count(*) from unnest(private.mines_nbrs(p_w, p_h, g.i)) q where substr(p_mines, q + 1, 1) = '1')) order by g.i), '[]'::jsonb)
  from generate_series(0, p_w * p_h - 1) g(i)
  where substr(p_rev, g.i + 1, 1) = '1'
$$;

create or replace function private.mines_list(p_mines text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(g.i - 1 order by g.i), '[]'::jsonb)
  from generate_series(1, char_length(coalesce(p_mines, ''))) g(i) where substr(p_mines, g.i, 1) = '1'
$$;

-- Client-Zeit nur innerhalb ±500 ms der Servermessung (Netzlaufzeit), sonst Serverzeit.
create or replace function private.mines_clamp_ms(p_server integer, p_client integer) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, greatest(p_server - 500, least(p_server + 500, coalesce(p_client, p_server))))
$$;

create or replace function private.mines_who(p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', left(coalesce(nullif(trim(a.display_name), ''), a.username), 24),
                            'avatar', left(coalesce(av.value, nullif(a.avatar, ''), ''), 80))
  from public.accounts a left join public.avatars av on av.id = a.avatar_id where a.id = p_user
$$;

-- ── JSON ───────────────────────────────────────────────────────────────────────
create or replace function private.mines_run_json(p_id uuid, p_full boolean) returns jsonb
language plpgsql stable set search_path = '' as $$
declare r private.mines_runs; v_started boolean; v_over boolean;
begin
  select * into r from private.mines_runs where id = p_id;
  if not found then return null; end if;
  v_started := r.started_at is not null and r.started_at <= pg_catalog.clock_timestamp();
  v_over := r.status not in ('ready', 'playing');
  return jsonb_build_object(
    'id', r.id, 'token', r.token, 'kind', r.kind, 'difficulty', r.difficulty, 'w', r.w, 'h', r.h, 'm', r.m,
    'status', r.status, 'revealed', r.revealed, 'safe_total', r.safe_total, 'official_ms', r.official_ms, 'hit', r.hit,
    'match_id', r.match_id, 'seat', r.seat,
    'elapsed_ms', case when v_started then private.mines_ms(r.started_at, coalesce(r.ended_at, pg_catalog.clock_timestamp())) else 0 end,
    'cells', case when p_full and v_started and r.mines is not null then private.mines_cells(r.w, r.h, r.mines, r.rev) else '[]'::jsonb end,
    'mines', case when v_over and r.mines is not null then private.mines_list(r.mines) end,
    'now', private.mines_now_ms());
end $$;

create or replace function private.mines_match_json(p_id uuid, p_seat smallint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', mt.id, 'room_id', mt.room_id, 'difficulty', mt.difficulty, 'w', mt.w, 'h', mt.h, 'm', mt.m,
    'safe_total', mt.safe_total, 'status', mt.status, 'winner', mt.winner, 'reason', mt.reason,
    'start_at', (extract(epoch from mt.start_at) * 1000)::bigint,
    'deadline', (extract(epoch from mt.deadline) * 1000)::bigint,
    'next_match_id', mt.next_match_id, 'seat', p_seat, 'version', mt.version,
    'p1', jsonb_build_object('id', mt.p1, 'name', mt.p1_name, 'avatar', mt.p1_avatar, 'status', mt.p1_status,
           'progress', mt.p1_progress, 'ms', mt.p1_ms, 'online', mt.p1_seen > pg_catalog.clock_timestamp() - interval '12 seconds',
           'rematch', mt.p1_rematch, 'gone', mt.p1_gone),
    'p2', jsonb_build_object('id', mt.p2, 'name', mt.p2_name, 'avatar', mt.p2_avatar, 'status', mt.p2_status,
           'progress', mt.p2_progress, 'ms', mt.p2_ms, 'online', mt.p2_seen > pg_catalog.clock_timestamp() - interval '12 seconds',
           'rematch', mt.p2_rematch, 'gone', mt.p2_gone),
    'now', private.mines_now_ms())
  from public.mines_matches mt where mt.id = p_id
$$;

create or replace function private.mines_room_json(p_id uuid, p_me uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'difficulty', r.difficulty, 'match_id', r.match_id, 'version', r.version,
    'is_host', r.host = p_me,
    'host', jsonb_build_object('id', r.host, 'name', r.host_name, 'avatar', r.host_avatar,
            'online', r.host_seen > pg_catalog.clock_timestamp() - interval '15 seconds'),
    'guest', case when r.guest is not null then jsonb_build_object('id', r.guest, 'name', r.guest_name, 'avatar', r.guest_avatar,
            'online', r.guest_seen > pg_catalog.clock_timestamp() - interval '15 seconds') end,
    'match', case when r.match_id is not null then (
      select jsonb_build_object('id', mt.id, 'status', mt.status, 'next_match_id', mt.next_match_id)
      from public.mines_matches mt where mt.id = r.match_id) end,
    'run', (select jsonb_build_object('id', x.id, 'token', x.token) from private.mines_runs x
            where x.match_id = r.match_id and x.user_id = p_me),
    'now', private.mines_now_ms())
  from public.mines_rooms r where r.id = p_id
$$;

-- ── Statistik ──────────────────────────────────────────────────────────────────
-- Einzelspiel beendet: true = neuer persönlicher Rekord
create or replace function private.mines_solo_stats(p_user uuid, p_d text, p_won boolean, p_ms integer) returns boolean
language plpgsql set search_path = '' as $$
declare v_best integer;
begin
  insert into public.mines_stats (user_id, difficulty) values (p_user, p_d) on conflict do nothing;
  select best_ms into v_best from public.mines_stats where user_id = p_user and difficulty = p_d for update;
  update public.mines_stats set
    games = games + 1,
    wins = wins + case when p_won then 1 else 0 end,
    losses = losses + case when p_won then 0 else 1 end,
    total_win_ms = total_win_ms + case when p_won then p_ms else 0 end,
    best_ms = case when p_won and (best_ms is null or p_ms < best_ms) then p_ms else best_ms end,
    best_at = case when p_won and (best_ms is null or p_ms < best_ms) then pg_catalog.now() else best_at end,
    updated_at = pg_catalog.now()
  where user_id = p_user and difficulty = p_d;
  return p_won and (v_best is null or p_ms < v_best);
end $$;

create or replace function private.mines_duel_stats(p_match uuid) returns void
language plpgsql set search_path = '' as $$
declare mt public.mines_matches; s integer; u uuid; won boolean; ms integer;
begin
  select * into mt from public.mines_matches where id = p_match;
  for s in 1 .. 2 loop
    u := case when s = 1 then mt.p1 else mt.p2 end;
    ms := case when s = 1 then mt.p1_ms else mt.p2_ms end;
    won := mt.winner = s and (case when s = 1 then mt.p1_status else mt.p2_status end) = 'won';
    insert into public.mines_stats (user_id, difficulty) values (u, mt.difficulty) on conflict do nothing;
    update public.mines_stats set
      duel_games = duel_games + 1,
      duel_wins = duel_wins + case when mt.winner = s then 1 else 0 end,
      duel_losses = duel_losses + case when mt.winner is not null and mt.winner not in (0, s) then 1 else 0 end,
      duel_draws = duel_draws + case when mt.winner = 0 then 1 else 0 end,
      duel_best_ms = case when won and (duel_best_ms is null or ms < duel_best_ms) then ms else duel_best_ms end,
      updated_at = pg_catalog.now()
    where user_id = u and difficulty = mt.difficulty;
  end loop;
end $$;

-- ── Duell: Match anlegen ───────────────────────────────────────────────────────
create or replace function private.mines_new_match(p_a uuid, p_b uuid, p_d text, p_room uuid) returns uuid
language plpgsql volatile set search_path = '' as $$
declare
  v_cfg integer[] := private.mines_cfg(p_d); w integer; h integer; m integer; n integer;
  v_open integer; v_mines text; v_start timestamptz; v_apply jsonb; v_id uuid; wa jsonb; wb jsonb;
begin
  if v_cfg is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  if p_a = p_b then raise exception 'mines: Gegner fehlt'; end if;
  w := v_cfg[1]; h := v_cfg[2]; m := v_cfg[3]; n := w * h;
  -- Startfeld nicht am Rand (größere Anfangsfläche), Nachbarn minenfrei → garantiert eine 0
  v_open := (1 + floor(random() * (h - 2)))::integer * w + (1 + floor(random() * (w - 2)))::integer;
  v_mines := private.mines_generate(w, h, m, v_open);
  v_apply := private.mines_apply(w, h, v_mines, repeat('0', n), 'reveal', v_open, '{}');
  v_start := pg_catalog.clock_timestamp() + interval '6 seconds';
  wa := private.mines_who(p_a); wb := private.mines_who(p_b);
  insert into public.mines_matches (room_id, difficulty, w, h, m, safe_total, opening, p1, p2, p1_name, p2_name, p1_avatar, p2_avatar,
    start_at, deadline, p1_progress, p2_progress, p1_seen, p2_seen)
  values (p_room, p_d, w, h, m, n - m, v_open, p_a, p_b, wa->>'name', wb->>'name', coalesce(wa->>'avatar', ''), coalesce(wb->>'avatar', ''),
    v_start, v_start + make_interval(secs => v_cfg[4]), (v_apply->>'revealed')::integer, (v_apply->>'revealed')::integer,
    pg_catalog.now(), pg_catalog.now())
  returning id into v_id;
  insert into private.mines_runs (user_id, kind, match_id, seat, difficulty, w, h, m, mines, rev, safe_total, revealed, status, started_at)
  values (p_a, 'duel', v_id, 1, p_d, w, h, m, v_mines, v_apply->>'rev', n - m, (v_apply->>'revealed')::integer, 'playing', v_start),
         (p_b, 'duel', v_id, 2, p_d, w, h, m, v_mines, v_apply->>'rev', n - m, (v_apply->>'revealed')::integer, 'playing', v_start);
  return v_id;
end $$;

-- ── Duell: Ergebnis ermitteln (idempotent, Aufrufer hält die Zeilensperre) ─────
create or replace function private.mines_settle(p_match uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare
  mt public.mines_matches; v_now timestamptz := pg_catalog.clock_timestamp(); v_el integer;
  s1 text; s2 text; v_win smallint; v_reason text; v_done boolean := false; k1 integer; k2 integer;
begin
  select * into mt from public.mines_matches where id = p_match for update;
  if not found or mt.status = 'done' then return; end if;
  v_el := private.mines_ms(mt.start_at, v_now);
  s1 := mt.p1_status; s2 := mt.p2_status;
  -- Vor dem Start zählt nur Aufgeben (Herzschläge kommen erst mit dem Spiel)
  if v_now >= mt.start_at then
    if s1 = 'playing' and mt.p1_seen < v_now - interval '40 seconds' then s1 := 'disconnect'; end if;
    if s2 = 'playing' and mt.p2_seen < v_now - interval '40 seconds' then s2 := 'disconnect'; end if;
  end if;
  if v_now >= mt.deadline then
    if s1 = 'playing' then s1 := 'timeout'; end if;
    if s2 = 'playing' then s2 := 'timeout'; end if;
  end if;

  if s1 = 'won' and s2 = 'won' then
    v_done := true;
    v_win := case when mt.p1_ms < mt.p2_ms then 1 when mt.p2_ms < mt.p1_ms then 2 else 0 end;
    v_reason := case when v_win = 0 then 'tie' else 'solved' end;
  elsif s1 = 'won' and (s2 <> 'playing' or v_el > mt.p1_ms + 600) then
    if s2 = 'playing' then s2 := 'beaten'; end if;
    v_done := true; v_win := 1; v_reason := 'solved';
  elsif s2 = 'won' and (s1 <> 'playing' or v_el > mt.p2_ms + 600) then
    if s1 = 'playing' then s1 := 'beaten'; end if;
    v_done := true; v_win := 2; v_reason := 'solved';
  elsif s1 in ('forfeit', 'disconnect') and s2 = 'playing' then
    v_done := true; v_win := 2; v_reason := s1;
  elsif s2 in ('forfeit', 'disconnect') and s1 = 'playing' then
    v_done := true; v_win := 1; v_reason := s2;
  elsif s1 not in ('playing', 'won') and s2 not in ('playing', 'won') then
    v_done := true;
    k1 := case when s1 = 'timeout' then 1 else 0 end; k2 := case when s2 = 'timeout' then 1 else 0 end;
    if k1 = 1 and k2 = 1 then
      v_win := case when mt.p1_progress > mt.p2_progress then 1 when mt.p2_progress > mt.p1_progress then 2 else 0 end;
      v_reason := 'timeout';
    elsif k1 <> k2 then
      v_win := case when k1 > k2 then 1 else 2 end;
      v_reason := case when (case when k1 > k2 then s2 else s1 end) in ('forfeit', 'disconnect') then (case when k1 > k2 then s2 else s1 end) else 'mine' end;
    else
      v_win := 0; v_reason := 'draw';
    end if;
  end if;

  if s1 is distinct from mt.p1_status or s2 is distinct from mt.p2_status or v_done then
    update public.mines_matches set
      p1_status = s1, p2_status = s2,
      status = case when v_done then 'done' else status end,
      winner = case when v_done then v_win else winner end,
      reason = case when v_done then v_reason else reason end,
      ended_at = case when v_done then v_now else ended_at end,
      version = version + 1, updated_at = v_now
    where id = p_match;
    update private.mines_runs r set
      status = case when r.seat = 1 then s1 else s2 end,
      ended_at = coalesce(r.ended_at, v_now), updated_at = v_now
    where r.match_id = p_match and r.status = 'playing' and (case when r.seat = 1 then s1 else s2 end) <> 'playing';
    if v_done then perform private.mines_duel_stats(p_match); end if;
  end if;
end $$;

revoke execute on function private.mines_cfg(text), private.mines_now_ms(), private.mines_ms(timestamptz, timestamptz),
  private.mines_nbrs(integer, integer, integer), private.mines_generate(integer, integer, integer, integer),
  private.mines_place(integer, integer, integer, integer), private.mines_nbtable(integer, integer),
  private.mines_solve(integer, integer, integer, smallint[], smallint[], integer[], integer[], integer, smallint[]),
  private.mines_bits(text), private.mines_counts(smallint[], integer[]), private.mines_solvable(integer, integer, integer, text, integer),
  private.mines_apply(integer, integer, text, text, text, integer, integer[]), private.mines_cells(integer, integer, text, text),
  private.mines_list(text), private.mines_clamp_ms(integer, integer), private.mines_who(uuid), private.mines_run_json(uuid, boolean),
  private.mines_match_json(uuid, smallint), private.mines_room_json(uuid, uuid), private.mines_solo_stats(uuid, text, boolean, integer),
  private.mines_duel_stats(uuid), private.mines_new_match(uuid, uuid, text, uuid), private.mines_settle(uuid)
  from public, anon, authenticated;

-- ── RPC: Profil (Statistik, laufende Partien) ──────────────────────────────────
create or replace function public.mines_profile(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_solo uuid; v_duel uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  select id into v_solo from private.mines_runs where user_id = v_me.id and kind = 'solo' and status in ('ready', 'playing')
    order by created_at desc limit 1;
  select r.id into v_duel from private.mines_runs r join public.mines_matches mt on mt.id = r.match_id
    where r.user_id = v_me.id and r.kind = 'duel' and r.status = 'playing' and mt.status = 'running' and not
      (case when r.seat = 1 then mt.p1_gone else mt.p2_gone end)
    order by r.created_at desc limit 1;
  return jsonb_build_object(
    'stats', coalesce((select jsonb_object_agg(s.difficulty, jsonb_build_object(
        'games', s.games, 'wins', s.wins, 'losses', s.losses, 'best_ms', s.best_ms, 'best_at', s.best_at,
        'avg_ms', case when s.wins > 0 then round(s.total_win_ms::numeric / s.wins) end,
        'duel_games', s.duel_games, 'duel_wins', s.duel_wins, 'duel_losses', s.duel_losses, 'duel_draws', s.duel_draws,
        'duel_best_ms', s.duel_best_ms,
        'rank', case when s.best_ms is not null then 1 + (select count(*) from public.mines_stats o join public.accounts a on a.id = o.user_id
                  where o.difficulty = s.difficulty and o.best_ms < s.best_ms and not a.locked and not coalesce(a.ban_leaderboard, false)) end))
      from public.mines_stats s where s.user_id = v_me.id), '{}'::jsonb),
    'solo', case when v_solo is not null then private.mines_run_json(v_solo, false) end,
    'duel', case when v_duel is not null then private.mines_run_json(v_duel, false) end,
    'now', private.mines_now_ms());
end $$;

-- ── RPC: Einzelspiel starten (gewertet) ────────────────────────────────────────
-- Eine laufende Partie wird abgebrochen; wurde darin schon aufgedeckt, zählt sie als verloren (wie bei Windows).
create or replace function public.mines_solo_start(p_username text, p_code text, p_difficulty text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_cfg integer[] := private.mines_cfg(p_difficulty); r record; v_id uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  if v_cfg is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  for r in select id, difficulty, status from private.mines_runs
           where user_id = v_me.id and kind = 'solo' and status in ('ready', 'playing') for update loop
    update private.mines_runs set status = 'abandoned', ended_at = pg_catalog.now(), updated_at = pg_catalog.now() where id = r.id;
    if r.status = 'playing' then perform private.mines_solo_stats(v_me.id, r.difficulty, false, null); end if;
  end loop;
  -- Aufräumen: beendete Einzelspiele nach 7 Tagen (die Statistik steht in mines_stats)
  delete from private.mines_runs where user_id = v_me.id and kind = 'solo' and status not in ('ready', 'playing')
    and updated_at < pg_catalog.now() - interval '7 days';
  insert into private.mines_runs (user_id, kind, difficulty, w, h, m, rev, safe_total, status)
  values (v_me.id, 'solo', p_difficulty, v_cfg[1], v_cfg[2], v_cfg[3], repeat('0', v_cfg[1] * v_cfg[2]), v_cfg[1] * v_cfg[2] - v_cfg[3], 'ready')
  returning id into v_id;
  return private.mines_run_json(v_id, false);
end $$;

-- ── RPC: Spielstand einer Partie (Wiederaufnahme) ──────────────────────────────
create or replace function public.mines_run_state(p_run_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token;
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  if r.kind = 'duel' then perform private.mines_settle(r.match_id); end if;
  return private.mines_run_json(r.id, true) || jsonb_build_object('match',
    case when r.kind = 'duel' then private.mines_match_json(r.match_id, r.seat) end);
end $$;

-- ── RPC: Zug ───────────────────────────────────────────────────────────────────
-- p_action: reveal | chord · p_cell: Feldindex · p_flags: Flaggen des Spielers · p_client_ms: Spielzeit laut Client
-- (Einzelspiel: seit dem ersten Klick; Duell: seit start_at). Antwort: Lauf-JSON + cells/hit + ggf. Match.
create or replace function public.mines_act(p_run_id uuid, p_token uuid, p_action text, p_cell integer,
  p_flags integer[] default '{}', p_client_ms integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r private.mines_runs; mt public.mines_matches; v_now timestamptz; v_res jsonb; v_status text; v_server integer;
  v_ms integer; v_record boolean := false; v_hit integer; v_cells jsonb := '[]'::jsonb; v_match_id uuid;
begin
  if coalesce(array_length(p_flags, 1), 0) > 2000 then raise exception 'mines: zu viele Flaggen'; end if;
  -- Sperrreihenfolge: erst Match, dann Lauf (wie mines_settle) – keine Verklemmung zwischen den beiden Spielern
  select match_id into v_match_id from private.mines_runs where id = p_run_id and token = p_token;
  if v_match_id is not null then
    select * into mt from public.mines_matches where id = v_match_id for update;
  end if;
  select * into r from private.mines_runs where id = p_run_id and token = p_token for update;
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  v_now := pg_catalog.clock_timestamp();

  if r.kind = 'duel' then
    perform private.mines_settle(r.match_id);
    select * into r from private.mines_runs where id = p_run_id;
    select * into mt from public.mines_matches where id = r.match_id;
    if v_now < mt.start_at then raise exception 'mines: Das Duell hat noch nicht begonnen'; end if;
    if r.status <> 'playing' or mt.status <> 'running' then
      return private.mines_run_json(r.id, false) || jsonb_build_object('cells', '[]'::jsonb, 'match', private.mines_match_json(mt.id, r.seat));
    end if;
    update public.mines_matches set
      p1_seen = case when r.seat = 1 then v_now else p1_seen end,
      p2_seen = case when r.seat = 2 then v_now else p2_seen end
    where id = mt.id;
  else
    if r.status = 'ready' then
      if p_action <> 'reveal' then return private.mines_run_json(r.id, false) || jsonb_build_object('cells', '[]'::jsonb); end if;
      r.mines := private.mines_generate(r.w, r.h, r.m, p_cell);
      r.started_at := v_now; r.status := 'playing';
      update private.mines_runs set mines = r.mines, started_at = v_now, status = 'playing' where id = r.id;
    elsif r.status <> 'playing' then
      return private.mines_run_json(r.id, false) || jsonb_build_object('cells', '[]'::jsonb);
    end if;
  end if;

  v_res := private.mines_apply(r.w, r.h, r.mines, r.rev, p_action, p_cell, p_flags);
  v_hit := (v_res->>'hit')::integer;
  v_cells := v_res->'cells';
  v_status := case when v_hit is not null then 'lost'
                   when (v_res->>'revealed')::integer >= r.safe_total then 'won' else 'playing' end;
  if v_status <> 'playing' then
    v_server := private.mines_ms(r.started_at, v_now);
    v_ms := private.mines_clamp_ms(v_server, p_client_ms);
  end if;
  update private.mines_runs set
    rev = v_res->>'rev', revealed = (v_res->>'revealed')::integer, actions = actions + 1,
    status = v_status, hit = v_hit,
    ended_at = case when v_status <> 'playing' then v_now end,
    client_ms = case when v_status = 'won' then p_client_ms end,
    official_ms = case when v_status = 'won' then v_ms end,
    updated_at = v_now
  where id = r.id;

  if r.kind = 'solo' then
    if v_status <> 'playing' then v_record := private.mines_solo_stats(r.user_id, r.difficulty, v_status = 'won', v_ms); end if;
    return private.mines_run_json(r.id, false) || jsonb_build_object('cells', v_cells, 'record', v_record,
      'best_ms', (select best_ms from public.mines_stats where user_id = r.user_id and difficulty = r.difficulty));
  end if;

  update public.mines_matches set
    p1_progress = case when r.seat = 1 then (v_res->>'revealed')::integer else p1_progress end,
    p2_progress = case when r.seat = 2 then (v_res->>'revealed')::integer else p2_progress end,
    p1_status = case when r.seat = 1 then v_status else p1_status end,
    p2_status = case when r.seat = 2 then v_status else p2_status end,
    p1_ms = case when r.seat = 1 and v_status = 'won' then v_ms else p1_ms end,
    p2_ms = case when r.seat = 2 and v_status = 'won' then v_ms else p2_ms end,
    version = version + 1, updated_at = v_now
  where id = r.match_id;
  perform private.mines_settle(r.match_id);
  return private.mines_run_json(r.id, false) || jsonb_build_object('cells', v_cells, 'match', private.mines_match_json(r.match_id, r.seat));
end $$;

-- ── RPC: Duell-Abgleich (Herzschlag, Ergebnis, Gegnerfortschritt) ──────────────
create or replace function public.mines_match_sync(p_run_id uuid, p_token uuid, p_full boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs; mt public.mines_matches; v_next jsonb;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token and kind = 'duel';
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  select * into mt from public.mines_matches where id = r.match_id for update;
  if mt.status = 'running' and not (case when r.seat = 1 then mt.p1_gone else mt.p2_gone end) then
    update public.mines_matches set
      p1_seen = case when r.seat = 1 then pg_catalog.clock_timestamp() else p1_seen end,
      p2_seen = case when r.seat = 2 then pg_catalog.clock_timestamp() else p2_seen end
    where id = mt.id;
  end if;
  perform private.mines_settle(mt.id);
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.next_match_id is not null then
    select jsonb_build_object('id', x.id, 'token', x.token) into v_next from private.mines_runs x
      where x.match_id = mt.next_match_id and x.user_id = r.user_id;
  end if;
  return jsonb_build_object('match', private.mines_match_json(mt.id, r.seat), 'run', private.mines_run_json(r.id, p_full), 'next', v_next);
end $$;

-- Spielt man noch: aufgeben (man bleibt fürs Ergebnis/eine Revanche da).
-- Ist die eigene Runde schon vorbei: Duell verlassen → der Gegner sieht „hat das Duell verlassen“, keine Revanche.
create or replace function public.mines_match_leave(p_run_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs; mt public.mines_matches;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token and kind = 'duel';
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  select * into mt from public.mines_matches where id = r.match_id for update;
  perform private.mines_settle(mt.id);
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.status = 'running' and (case when r.seat = 1 then mt.p1_status else mt.p2_status end) = 'playing' then
    update public.mines_matches set
      p1_status = case when r.seat = 1 then 'forfeit' else p1_status end,
      p2_status = case when r.seat = 2 then 'forfeit' else p2_status end,
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = mt.id;
    update private.mines_runs set status = 'forfeit', ended_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp() where id = r.id;
    perform private.mines_settle(mt.id);
  else
    update public.mines_matches set
      p1_gone = case when r.seat = 1 then true else p1_gone end, p1_rematch = case when r.seat = 1 then false else p1_rematch end,
      p2_gone = case when r.seat = 2 then true else p2_gone end, p2_rematch = case when r.seat = 2 then false else p2_rematch end,
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = mt.id;
  end if;
  return private.mines_match_json(mt.id, r.seat);
end $$;

-- Revanche: beide wollen → neues Match (gleiche Spieler, gleiche Schwierigkeit, gleicher Raum)
create or replace function public.mines_rematch(p_run_id uuid, p_token uuid, p_want boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs; mt public.mines_matches; v_new uuid; v_next jsonb;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token and kind = 'duel';
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  select * into mt from public.mines_matches where id = r.match_id for update;
  perform private.mines_settle(mt.id);
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.status <> 'done' then raise exception 'mines: Das Duell läuft noch'; end if;
  if mt.next_match_id is null then
    if coalesce(p_want, true) and (case when r.seat = 1 then mt.p2_gone else mt.p1_gone end) then
      raise exception 'mines: Dein Gegner hat das Duell verlassen';
    end if;
    update public.mines_matches set
      p1_rematch = case when r.seat = 1 then coalesce(p_want, true) else p1_rematch end,
      p2_rematch = case when r.seat = 2 then coalesce(p_want, true) else p2_rematch end,
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = mt.id returning * into mt;
    if mt.p1_rematch and mt.p2_rematch then
      -- Seiten tauschen: wer vorher Spieler 2 war, steht jetzt links
      v_new := private.mines_new_match(mt.p2, mt.p1, mt.difficulty, mt.room_id);
      update public.mines_matches set next_match_id = v_new, version = version + 1 where id = mt.id;
      if mt.room_id is not null then
        update public.mines_rooms set match_id = v_new, version = version + 1, updated_at = pg_catalog.now() where id = mt.room_id;
      end if;
    end if;
  end if;
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.next_match_id is not null then
    select jsonb_build_object('id', x.id, 'token', x.token) into v_next from private.mines_runs x
      where x.match_id = mt.next_match_id and x.user_id = r.user_id;
  end if;
  return jsonb_build_object('match', private.mines_match_json(mt.id, r.seat), 'next', v_next);
end $$;

-- ── RPC: Matchmaking ───────────────────────────────────────────────────────────
-- Wird während der Suche alle ~1,5 s aufgerufen (Herzschlag). Antwort: waiting | matched (+ run).
create or replace function public.mines_queue_join(p_username text, p_code text, p_difficulty text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_run uuid; v_opp uuid; v_mid uuid; v_q public.mines_queue;
begin
  v_me := public._social_require_account(p_username, p_code);
  if private.mines_cfg(p_difficulty) is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spioniro:mines_queue'));
  delete from public.mines_queue where seen_at < pg_catalog.now() - interval '15 seconds';
  -- Aufräumen: alte Matches (Statistik steht in mines_stats)
  delete from public.mines_matches where id in (select id from public.mines_matches where created_at < pg_catalog.now() - interval '7 days' limit 200);

  -- Schon gepaart (vom Gegner) oder laufendes Duell nach Neuladen?
  select r.id into v_run from private.mines_runs r join public.mines_matches mt on mt.id = r.match_id
    where r.user_id = v_me.id and r.kind = 'duel' and r.status = 'playing' and mt.status = 'running' and mt.room_id is null
      and not (case when r.seat = 1 then mt.p1_gone else mt.p2_gone end)
    order by r.created_at desc limit 1;
  if v_run is not null then
    delete from public.mines_queue where user_id = v_me.id;
    return jsonb_build_object('status', 'matched', 'run', private.mines_run_json(v_run, false), 'now', private.mines_now_ms());
  end if;

  select q.user_id into v_opp from public.mines_queue q join public.accounts a on a.id = q.user_id
    where q.difficulty = p_difficulty and q.user_id <> v_me.id and not a.locked
      and not public._social_is_blocked(v_me.id, q.user_id)
    order by q.joined_at limit 1;
  if v_opp is not null then
    delete from public.mines_queue where user_id in (v_me.id, v_opp);
    v_mid := private.mines_new_match(v_opp, v_me.id, p_difficulty, null);
    select id into v_run from private.mines_runs where match_id = v_mid and user_id = v_me.id;
    return jsonb_build_object('status', 'matched', 'run', private.mines_run_json(v_run, false), 'now', private.mines_now_ms());
  end if;

  insert into public.mines_queue as q (user_id, difficulty) values (v_me.id, p_difficulty)
  on conflict (user_id) do update set
    seen_at = pg_catalog.now(),
    joined_at = case when q.difficulty = excluded.difficulty then q.joined_at else pg_catalog.now() end,
    difficulty = excluded.difficulty
  returning * into v_q;
  return jsonb_build_object('status', 'waiting',
    'since', (extract(epoch from v_q.joined_at) * 1000)::bigint,
    'waiting', (select count(*) from public.mines_queue where difficulty = p_difficulty),
    'queues', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (select difficulty d, count(*) n from public.mines_queue group by difficulty) x),
    'now', private.mines_now_ms());
end $$;

create or replace function public.mines_queue_leave(p_username text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts;
begin
  v_me := public._social_require_account(p_username, p_code);
  delete from public.mines_queue where user_id = v_me.id;
end $$;

-- ── RPC: Privates Duell (Raum mit Code) ────────────────────────────────────────
create or replace function public.mines_room_create(p_username text, p_code text, p_difficulty text default 'beginner')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_who jsonb; v_id uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  if private.mines_cfg(p_difficulty) is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  delete from public.mines_rooms where updated_at < pg_catalog.now() - interval '12 hours';
  v_who := private.mines_who(v_me.id);
  insert into public.mines_rooms (code, host, host_name, host_avatar, difficulty)
  values (private.room_code_issue('minesweeper'), v_me.id, v_who->>'name', coalesce(v_who->>'avatar', ''), p_difficulty)
  returning id into v_id;
  return private.mines_room_json(v_id, v_me.id);
end $$;

create or replace function public.mines_room_join(p_username text, p_code text, p_room_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_who jsonb; rm public.mines_rooms; v_busy boolean;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where code = upper(trim(coalesce(p_room_code, ''))) for update;
  if not found then raise exception 'Raum nicht gefunden'; end if;
  v_who := private.mines_who(v_me.id);
  if rm.host = v_me.id then
    update public.mines_rooms set host_seen = pg_catalog.now(), host_name = v_who->>'name', host_avatar = coalesce(v_who->>'avatar', ''),
      version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  elsif rm.guest = v_me.id then
    update public.mines_rooms set guest_seen = pg_catalog.now(), guest_name = v_who->>'name', guest_avatar = coalesce(v_who->>'avatar', ''),
      version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  else
    select exists (select 1 from public.mines_matches mt where mt.id = rm.match_id and mt.status = 'running') into v_busy;
    if rm.guest is not null and (v_busy or rm.guest_seen > pg_catalog.now() - interval '30 seconds') then raise exception 'Raum ist voll'; end if;
    if public._social_is_blocked(rm.host, v_me.id) then raise exception 'Raum nicht gefunden'; end if;
    update public.mines_rooms set guest = v_me.id, guest_name = v_who->>'name', guest_avatar = coalesce(v_who->>'avatar', ''),
      guest_seen = pg_catalog.now(), version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  end if;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

-- Herzschlag in der Lobby; übergibt den Host, wenn er länger als 45 s weg ist, und entfernt verschwundene Gäste.
create or replace function public.mines_room_sync(p_username text, p_code text, p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms; v_busy boolean;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found or (rm.host <> v_me.id and rm.guest is distinct from v_me.id) then raise exception 'Kein Zugriff auf diesen Raum'; end if;
  if rm.host = v_me.id then update public.mines_rooms set host_seen = pg_catalog.now() where id = rm.id;
  else update public.mines_rooms set guest_seen = pg_catalog.now() where id = rm.id; end if;
  select * into rm from public.mines_rooms where id = p_room_id;
  select exists (select 1 from public.mines_matches mt where mt.id = rm.match_id and mt.status = 'running') into v_busy;
  if not v_busy then
    if rm.guest = v_me.id and rm.host_seen < pg_catalog.now() - interval '45 seconds' then
      update public.mines_rooms set host = guest, host_name = guest_name, host_avatar = guest_avatar, host_seen = guest_seen,
        guest = null, guest_name = null, guest_avatar = '', guest_seen = null, version = version + 1, updated_at = pg_catalog.now()
      where id = rm.id;
    elsif rm.host = v_me.id and rm.guest is not null and rm.guest_seen < pg_catalog.now() - interval '45 seconds' then
      update public.mines_rooms set guest = null, guest_name = null, guest_avatar = '', guest_seen = null,
        version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
    end if;
  end if;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

create or replace function public.mines_room_set(p_username text, p_code text, p_room_id uuid, p_difficulty text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms;
begin
  v_me := public._social_require_account(p_username, p_code);
  if private.mines_cfg(p_difficulty) is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found or rm.host <> v_me.id then raise exception 'Nur der Host ändert die Einstellungen'; end if;
  update public.mines_rooms set difficulty = p_difficulty, host_seen = pg_catalog.now(), version = version + 1, updated_at = pg_catalog.now()
    where id = rm.id;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

create or replace function public.mines_room_start(p_username text, p_code text, p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms; v_mid uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found or rm.host <> v_me.id then raise exception 'Nur der Host startet das Duell'; end if;
  if rm.guest is null or rm.guest_seen < pg_catalog.now() - interval '20 seconds' then raise exception 'Warte auf deinen Gegner'; end if;
  if exists (select 1 from public.mines_matches mt where mt.id = rm.match_id and mt.status = 'running') then
    return private.mines_room_json(rm.id, v_me.id);
  end if;
  v_mid := private.mines_new_match(rm.host, rm.guest, rm.difficulty, rm.id);
  update public.mines_rooms set match_id = v_mid, host_seen = pg_catalog.now(), version = version + 1, updated_at = pg_catalog.now()
    where id = rm.id;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

create or replace function public.mines_room_leave(p_username text, p_code text, p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms; v_run private.mines_runs;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found then return; end if;
  if rm.match_id is not null then
    select * into v_run from private.mines_runs where match_id = rm.match_id and user_id = v_me.id;
    if found then
      perform public.mines_match_leave(v_run.id, v_run.token);       -- ggf. aufgeben
      update public.mines_matches set                                 -- und den Raum/das Duell endgültig verlassen
        p1_gone = case when p1 = v_me.id then true else p1_gone end, p1_rematch = case when p1 = v_me.id then false else p1_rematch end,
        p2_gone = case when p2 = v_me.id then true else p2_gone end, p2_rematch = case when p2 = v_me.id then false else p2_rematch end,
        version = version + 1, updated_at = pg_catalog.clock_timestamp()
      where id = rm.match_id;
    end if;
  end if;
  if rm.guest = v_me.id then
    update public.mines_rooms set guest = null, guest_name = null, guest_avatar = '', guest_seen = null,
      version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  elsif rm.host = v_me.id then
    if rm.guest is null then delete from public.mines_rooms where id = rm.id;
    else
      update public.mines_rooms set host = guest, host_name = guest_name, host_avatar = guest_avatar, host_seen = coalesce(guest_seen, pg_catalog.now()),
        guest = null, guest_name = null, guest_avatar = '', guest_seen = null, version = version + 1, updated_at = pg_catalog.now()
      where id = rm.id;
    end if;
  end if;
end $$;

-- ── RPC: Bestenliste ───────────────────────────────────────────────────────────
-- p_board: beginner | intermediate | expert (beste Zeit, nur gewertete Einzelspiele) | duel_wins | duel_rate (ab 5 Duellen)
-- p_scope: global | friends
create or replace function public.mines_leaderboard(p_username text, p_code text, p_board text default 'beginner',
  p_scope text default 'global', p_limit integer default 25, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid; v_board text := lower(coalesce(p_board, 'beginner')); v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_board not in ('beginner', 'intermediate', 'expert', 'duel_wins', 'duel_rate') then raise exception 'mines: unbekannte Bestenliste'; end if;
  if v_scope not in ('global', 'friends') then raise exception 'mines: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'mines: Anmeldung nötig'; end if;

  with base as (
    select s.user_id, s.best_ms::numeric as val, s.best_at as at, s.games, s.wins
      from public.mines_stats s where v_board in ('beginner', 'intermediate', 'expert') and s.difficulty = v_board and s.best_ms is not null
    union all
    select s.user_id,
           case when v_board = 'duel_wins' then sum(s.duel_wins)::numeric else round(sum(s.duel_wins)::numeric * 100 / nullif(sum(s.duel_games), 0), 1) end,
           max(s.updated_at), sum(s.duel_games)::integer, sum(s.duel_wins)::integer
      from public.mines_stats s where v_board in ('duel_wins', 'duel_rate')
      group by s.user_id
      having (v_board = 'duel_wins' and sum(s.duel_wins) > 0) or (v_board = 'duel_rate' and sum(s.duel_games) >= 5)
  ), ranked as (
    select b.*,
      rank() over (order by case when v_board in ('beginner', 'intermediate', 'expert') then b.val else -b.val end) as rnk,
      row_number() over (order by case when v_board in ('beginner', 'intermediate', 'expert') then b.val else -b.val end, b.wins desc, b.at asc, b.user_id) as pos
    from base b join public.accounts a on a.id = b.user_id
    where not a.locked and not coalesce(a.ban_leaderboard, false)
      and (v_scope = 'global' or b.user_id = v_me
           or (public._social_are_friends(v_me, b.user_id) and not public._social_is_blocked(v_me, b.user_id)))
  ), out_rows as (
    select r.pos, r.user_id, jsonb_build_object('rank', r.rnk, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
      'avatar', coalesce(av.value, nullif(a.avatar, '')),
      'badges', coalesce((select jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
      'value', r.val, 'games', r.games, 'wins', r.wins, 'at', r.at, 'me', a.id = v_me) as j
    from ranked r join public.accounts a on a.id = r.user_id left join public.avatars av on av.id = a.avatar_id
  )
  select (select coalesce(jsonb_agg(j order by pos), '[]'::jsonb) from out_rows where pos > v_offset and pos <= v_offset + v_limit),
         (select j from out_rows where user_id = v_me),
         (select count(*)::integer from out_rows)
    into v_rows, v_mine, v_total;
  return jsonb_build_object('board', v_board, 'scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit);
end $$;

revoke execute on function public.mines_profile(text, text), public.mines_solo_start(text, text, text), public.mines_run_state(uuid, uuid),
  public.mines_act(uuid, uuid, text, integer, integer[], integer), public.mines_match_sync(uuid, uuid, boolean),
  public.mines_match_leave(uuid, uuid), public.mines_rematch(uuid, uuid, boolean), public.mines_queue_join(text, text, text),
  public.mines_queue_leave(text, text), public.mines_room_create(text, text, text), public.mines_room_join(text, text, text),
  public.mines_room_sync(text, text, uuid), public.mines_room_set(text, text, uuid, text), public.mines_room_start(text, text, uuid),
  public.mines_room_leave(text, text, uuid), public.mines_leaderboard(text, text, text, text, integer, integer)
  from public;
grant execute on function public.mines_profile(text, text), public.mines_solo_start(text, text, text), public.mines_run_state(uuid, uuid),
  public.mines_act(uuid, uuid, text, integer, integer[], integer), public.mines_match_sync(uuid, uuid, boolean),
  public.mines_match_leave(uuid, uuid), public.mines_rematch(uuid, uuid, boolean), public.mines_queue_join(text, text, text),
  public.mines_queue_leave(text, text), public.mines_room_create(text, text, text), public.mines_room_join(text, text, text),
  public.mines_room_sync(text, text, uuid), public.mines_room_set(text, text, uuid, text), public.mines_room_start(text, text, uuid),
  public.mines_room_leave(text, text, uuid), public.mines_leaderboard(text, text, text, text, integer, integer)
  to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/79_support_badge.sql
-- #############################################################################

-- =============================================================================
-- 79_support_badge.sql — Abzeichen-Markierung „support“
--
-- Das grüne Verifiziert-Häkchen erscheint außerhalb des Profils (Bestenlisten,
-- Lobbys, Freundeslisten …) nur noch für Support- und Dev-Konten. Bestenlisten
-- liefern aber nur `user_badges`, keine Rolle. Damit der Client Support-Konten
-- von reinen Verifizierten unterscheiden kann, bekommen sie zusätzlich die
-- Markierung `support` (wird selbst nicht als Abzeichen gezeichnet, siehe
-- player-identity.js).
--
-- Idempotent; ersetzt den Trigger-Body aus 67_admin_account_activity.sql.
-- =============================================================================

alter table public.user_badges drop constraint if exists user_badges_badge_type_check;
alter table public.user_badges add constraint user_badges_badge_type_check
  check (badge_type in ('verified', 'developer', 'support'));

create or replace function public._social_sync_role_badges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role in ('dev','support','verified') then
    insert into public.user_badges(user_id,badge_type) values(new.id,'verified') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='verified';
  end if;
  if new.role = 'support' then
    insert into public.user_badges(user_id,badge_type) values(new.id,'support') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='support';
  end if;
  if new.role = 'dev' then
    insert into public.user_badges(user_id,badge_type) values(new.id,'developer') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='developer';
  end if;
  return new;
end;
$$;
revoke execute on function public._social_sync_role_badges() from public, anon, authenticated;

insert into public.user_badges(user_id,badge_type)
  select id,'support' from public.accounts where role = 'support' on conflict do nothing;


-- #############################################################################
-- ## QUELLE: schema/80_online_activity.sql
-- #############################################################################

-- =============================================================================
-- 80_online_activity.sql — Online-Aktivität (nur Summen, keine Namen)
--
-- Liefert für das Freunde-Panel eine Aktivitätsübersicht nach Uhrzeiten:
-- je Stunde die höchste Zahl gleichzeitig aktiver, angemeldeter Spieler
-- (5-Minuten-Raster über die bestätigten Aktivitätsphasen aus
-- private.account_activity, siehe 67_admin_account_activity.sql).
--
-- Datensparsam und ehrlich:
--   • Keine neue Erfassung, keine Namen, keine Account-IDs im Ergebnis.
--   • Nur Zeiträume ab der ersten erfassten Aktivität („first_hour“); davor
--     werden keine Werte erfunden (die Phasen werden 30 Tage aufbewahrt).
--   • Gäste ohne Konto tauchen nicht auf (sie senden keinen Heartbeat).
--
-- Rückgabe (jsonb):
--   now          Unix-Sekunden des Abrufs
--   first_hour   Beginn der ersten erfassten Stunde (null = noch nichts erfasst)
--   hours        [{t: Stundenbeginn (Unix-Sekunden), n: Spitze gleichzeitig Aktiver}, …]
--                letzte 7 Tage, nur Stunden ab first_hour
--   online_now   angemeldete Spieler mit Kontakt in den letzten 90 Sekunden
--
-- Idempotent.
-- =============================================================================

create or replace function public.online_activity_overview()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with first_seen as (
    select date_trunc('hour', min(started_at)) as t from private.account_activity
  ), slots as (
    select s as s0, s + interval '5 minutes' as s1
    from generate_series(date_trunc('hour', now()) - interval '167 hours', now(), interval '5 minutes') s
  ), conc as (
    select sl.s0, count(distinct a.account_id)::int as n
    from slots sl
    left join private.account_activity a on a.started_at < sl.s1 and a.last_seen_at >= sl.s0
    group by sl.s0
  ), per_hour as (
    select date_trunc('hour', c.s0) as hr, max(c.n) as peak
    from conc c
    group by 1
  )
  select jsonb_build_object(
    'now', extract(epoch from now())::bigint,
    'first_hour', (select extract(epoch from t)::bigint from first_seen),
    'hours', coalesce((
      select jsonb_agg(jsonb_build_object('t', extract(epoch from p.hr)::bigint, 'n', p.peak) order by p.hr)
      from per_hour p
      where p.hr >= (select t from first_seen)
    ), '[]'::jsonb),
    'online_now', (select count(*)::int from public.accounts a where a.last_seen_at > now() - interval '90 seconds')
  );
$$;

revoke execute on function public.online_activity_overview() from public;
grant execute on function public.online_activity_overview() to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/81_sync_und_aufraeumen.sql
-- #############################################################################

-- =============================================================================
-- 81_sync_und_aufraeumen.sql — Sync ohne Warteschlange, Raum-Prüfung, Aufräumen
--
-- Hintergrund (20.11.2026): Bei vielen gleichzeitigen Spielern liefen die REST-Aufrufe in
-- Timeouts (500/504, PGRST003). Jeder *_sync-Aufruf sperrte die Raumzeile (FOR UPDATE) und
-- schrieb last_seen; alle Spieler eines Raums standen dadurch hintereinander an, und der
-- kleine Verbindungspool von PostgREST lief voll.
--
--  1) private.room_sync_try: Mitgliedschaft ohne Sperre prüfen, last_seen höchstens alle 8 s
--     schreiben, Raumzeile nur mit FOR UPDATE SKIP LOCKED nehmen. Ist sie gerade belegt,
--     schaltet dieser Aufruf nichts fort (der Halter erledigt es, sonst der nächste Poll).
--     draw_sync, tel_sync und geo_room_sync nutzen das; die Spiellogik bleibt unverändert.
--  2) private.social_lobby_exists: „Laufendes Spiel gefunden“ und Einladungen nur noch, wenn
--     der Raum wirklich noch existiert (05_social.sql ruft das auf).
--  3) private.housekeeping(): löscht verwaiste Räume und beendet verwaiste Sitzungen. Es gibt
--     kein pg_cron; der Aufruf läuft per Cron auf dem Pi (siehe docs, Abschnitt Betrieb).
-- Idempotent.
-- =============================================================================

create or replace function private.room_sync_try(p_game text, p_flag text, p_room uuid, p_player text, p_token uuid)
returns public.game_rooms
language plpgsql security definer set search_path = '' as $$
declare r public.game_rooms; seen timestamptz; ok boolean := false;
begin
  select * into r from public.game_rooms where id = p_room and game = p_game;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is not null then
    select true, m.last_seen into ok, seen from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token;
  end if;
  if not coalesce(ok, false) then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  perform pg_catalog.set_config(p_flag, '1', true);
  if seen is null or seen < pg_catalog.now() - interval '8 seconds' then
    update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  end if;
  -- Fortschalten nur mit freier Raumzeile (r.id ist leer, wenn sie belegt oder gelöscht ist)
  select * into r from public.game_rooms where id = p_room and game = p_game for update skip locked;
  return r;
end $$;
revoke all on function private.room_sync_try(text, text, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.draw_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.room_sync_try('draw', 'spioniro.draw_rpc', p_room_id, p_player_id, p_member_token);
  if r.id is not null then
    s := private.draw_advance(p_room_id, r.state);
    if s is distinct from r.state then perform private.draw_write(p_room_id, s); perform private.draw_sync_scores(p_room_id, s); end if;
    perform private.draw_fix_host(p_room_id);
  end if;
  return jsonb_build_object('now', private.draw_ms());
end $$;

create or replace function public.tel_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.room_sync_try('stille-post', 'spioniro.tel_rpc', p_room_id, p_player_id, p_member_token);
  if r.id is not null then
    s := private.tel_advance(p_room_id, r.state);
    if s is distinct from r.state then perform private.tel_write(p_room_id, s); end if;
    perform private.tel_fix_host(p_room_id);
  end if;
  return jsonb_build_object('now', private.tel_ms());
end $$;

create or replace function public.geo_room_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.room_sync_try('geo', 'spioniro.geo_rpc', p_room_id, p_player_id, p_member_token);
  if r.id is not null then
    s := private.geo_advance(p_room_id, r.state);
    if s is distinct from r.state then perform private.geo_write(p_room_id, s); perform private.geo_sync_scores(p_room_id, s); end if;
    perform private.geo_fix_host(p_room_id);
  end if;
  return jsonb_build_object('now', private.geo_ms());
end $$;

-- Existiert der Raum zu einer Lobby-ID noch? Unbekannte Spiele gelten als vorhanden (kein Fehlalarm).
create or replace function private.social_lobby_exists(p_game text, p_lobby text) returns boolean
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if p_lobby is null or p_game is null then return true; end if;
  if p_game in ('draw', 'estimation', 'geo', 'stille-post', 'connect4') then
    return exists (select 1 from game_rooms r where r.id::text = p_lobby);
  elsif p_game = 'spioniro' then
    return exists (select 1 from game_rooms r where r.game = 'spioniro' and r.code = upper(p_lobby));
  elsif p_game = 'chess' then
    return exists (select 1 from chess_rooms r where r.id::text = p_lobby);
  elsif p_game = 'battleships' then
    return exists (select 1 from battleships_rooms r where r.id::text = p_lobby);
  elsif p_game = 'turborush' then
    return exists (select 1 from race_lobbies r where r.code = upper(p_lobby));
  elsif p_game = 'uno' then
    return exists (select 1 from uno_rooms r where r.code = upper(p_lobby));
  end if;
  return true;
end $$;
revoke all on function private.social_lobby_exists(text, text) from public, anon, authenticated;

-- Aufräumen: verwaiste Räume (länger als 6 h weder geschrieben noch ein Mitglied gesehen),
-- verwaiste Sitzungen (seit 10 Min. kein Lebenszeichen) und die alten Raum-Aufräumer.
create or replace function private.housekeeping() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_rooms int; v_sessions int; v_presence int; v_old jsonb;
begin
  with d as (
    delete from game_rooms g
    where g.updated_at < now() - interval '6 hours'
      and not exists (select 1 from game_room_members m where m.room_id = g.id and m.last_seen > now() - interval '6 hours')
    returning 1) select count(*)::int into v_rooms from d;
  with u as (
    update active_game_sessions set status = 'FINISHED', updated_at = now()
    where status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED') and last_seen_at < now() - interval '10 minutes'
    returning 1) select count(*)::int into v_sessions from u;
  with d as (delete from presence_sessions where last_seen_at < now() - interval '1 hour' returning 1)
    select count(*)::int into v_presence from d;
  v_old := cleanup_old_rooms();
  perform chess_cleanup_abandoned();
  perform battleships_cleanup_abandoned();
  return jsonb_build_object('game_rooms', v_rooms, 'sessions', v_sessions, 'presence', v_presence, 'alt', v_old);
end $$;
revoke all on function private.housekeeping() from public, anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/82_rush.sql
-- #############################################################################

-- =============================================================================
-- Spioniro Rush – 3D-Endlosläufer: gewertete Läufe, Bestenlisten, Konto-Fortschritt
-- =============================================================================
-- Ein Endlosläufer lässt sich nicht Zug um Zug nachrechnen (Echtzeit-3D-Physik). Stattdessen:
--   • rush_start vergibt eine Lauf-ID und merkt sich die SERVERZEIT des Starts.
--   • rush_finish erhält nur Bausteine: Distanz, Münzen, Booster-Punkte, Anzahl Power-ups.
--     Die Punktzahl rechnet der Server selbst (private.rush_score, identisch zu
--     games/rush/js/core/const.js → scoreOf) und vergleicht sie mit der des Clients.
--   • Plausibilität: Die Distanz muss zur verstrichenen Serverzeit passen (Tempo hängt nur von der
--     Distanz ab → Mindestzeit private.rush_min_time), Münzen/Power-ups/Booster sind nach oben
--     gedeckelt (Streckengenerator legt höchstens so viele aus). Jede Lauf-ID zählt genau einmal.
--   • Abgelehnte Läufe werden mit Grund gespeichert (status = 'rejected'), zählen aber nirgends.
--   • Bestenlisten je Modus (easy/normal/hard): Alle, Freunde, Woche; Tagesstrecke (daily): Heute, Freunde.
--   • Fortschritt (Missionen, Erfolge, Figuren …) liegt als JSON am Konto (rein kosmetisch, ≤ 32 KB).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   public.rush_runs     alle Läufe (aktiv / gewertet / abgelehnt / abgebrochen)
--   public.rush_best     Rekord je Konto und Modus (ohne Tagesstrecke)
--   public.rush_players  Konto-Fortschritt (JSON)
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

create table if not exists public.rush_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.accounts(id) on delete cascade,
  mode        text not null check (mode in ('easy', 'normal', 'hard', 'daily')),
  day         date not null default ((pg_catalog.now() at time zone 'Europe/Berlin')::date),
  status      text not null default 'active' check (status in ('active', 'done', 'rejected', 'abandoned')),
  started_at  timestamptz not null default pg_catalog.now(),
  ended_at    timestamptz,
  score       integer not null default 0,
  dist        integer not null default 0,
  coins       integer not null default 0,
  boost_pts   integer not null default 0,
  powers      integer not null default 0,
  play_ms     integer not null default 0,
  stats       jsonb,
  reason      text
);
create index if not exists rush_runs_user_idx on public.rush_runs (user_id, started_at desc);
create index if not exists rush_runs_done_idx on public.rush_runs (mode, day, score desc) where status = 'done';
create index if not exists rush_runs_week_idx on public.rush_runs (mode, ended_at, score desc) where status = 'done';

create table if not exists public.rush_best (
  user_id  uuid not null references public.accounts(id) on delete cascade,
  mode     text not null check (mode in ('easy', 'normal', 'hard')),
  score    integer not null default 0,
  dist     integer not null default 0,
  coins    integer not null default 0,
  run_id   uuid,
  at       timestamptz not null default pg_catalog.now(),
  primary key (user_id, mode)
);
create index if not exists rush_best_rank_idx on public.rush_best (mode, score desc);

create table if not exists public.rush_players (
  user_id    uuid primary key references public.accounts(id) on delete cascade,
  progress   jsonb,
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.rush_runs enable row level security;
alter table public.rush_best enable row level security;
alter table public.rush_players enable row level security;
revoke all on table public.rush_runs from public, anon, authenticated;
revoke all on table public.rush_best from public, anon, authenticated;
revoke all on table public.rush_players from public, anon, authenticated;

-- ── Formeln (identisch zu games/rush/js/core/const.js) ──────────────────────────
-- Tempo v(d) = min(vmax, v0 + (vmax − v0)·d/dcap) → Mindestzeit = ∫ dd / v(d)
create or replace function private.rush_mode_params(p_mode text, out v0 float8, out vmax float8, out dcap float8)
language sql immutable set search_path = '' as $$
  select case p_mode when 'easy' then 9 when 'hard' then 15 else 11 end::float8,
         case p_mode when 'easy' then 20 when 'hard' then 31 else 26 end::float8,
         case p_mode when 'easy' then 6000 when 'hard' then 5000 else 7000 end::float8
$$;

create or replace function private.rush_min_time(p_mode text, p_dist float8)
returns float8 language plpgsql immutable set search_path = '' as $$
declare v record; a float8;
begin
  select * into v from private.rush_mode_params(p_mode);
  a := (v.vmax - v.v0) / v.dcap;
  if p_dist <= v.dcap then return pg_catalog.ln((v.v0 + a * p_dist) / v.v0) / a; end if;
  return pg_catalog.ln(v.vmax / v.v0) / a + (p_dist - v.dcap) / v.vmax;
end $$;

-- Laufpunkte: Multiplikator 1 + ⌊d/500⌋ (max. 8) je vollem Meter
create or replace function private.rush_dist_points(p_dist integer)
returns bigint language sql immutable set search_path = '' as $$
  select case
    when d < 3500 then 500::bigint * (d / 500) * (d / 500 + 1) / 2 + (d - 500 * (d / 500))::bigint * (d / 500 + 1)
    else 14000::bigint + (d - 3500)::bigint * 8
  end
  from (select greatest(0, coalesce(p_dist, 0)) as d) x
$$;

create or replace function private.rush_score(p_dist integer, p_coins integer, p_boost integer)
returns bigint language sql immutable set search_path = '' as $$
  select private.rush_dist_points(p_dist) + greatest(0, coalesce(p_boost, 0)) + greatest(0, coalesce(p_coins, 0))::bigint * 5
$$;

-- Prüfung eines Laufs → null (in Ordnung) oder Grund. p_boosts = Anzahl eingesammelter ×2-Booster (Teil von p_powers):
-- Booster-Punkte höchstens so viele, wie die teuersten Meter bringen, die in boosts × 12 s beim Endtempo machbar sind.
drop function if exists private.rush_check(text, float8, integer, integer, integer, integer, integer, integer);
create or replace function private.rush_check(p_mode text, p_elapsed float8, p_dist integer, p_coins integer,
  p_boost integer, p_powers integer, p_boosts integer, p_score integer, p_play_ms integer)
returns text language plpgsql immutable set search_path = '' as $$
declare v record; t_min float8; v_end float8; v_bm integer;
begin
  select * into v from private.rush_mode_params(p_mode);
  if p_dist is null or p_dist < 0 or p_dist > 500000 then return 'Distanz ungültig'; end if;
  if p_coins is null or p_coins < 0 or p_coins > pg_catalog.floor(p_dist * 0.75) + 100 then return 'zu viele Münzen'; end if;
  if p_powers is null or p_powers < 0 or p_powers > p_dist / 160 + 3 then return 'zu viele Power-ups'; end if;
  if p_boosts is null or p_boosts < 0 or p_boosts > p_powers then return 'Booster-Anzahl unplausibel'; end if;
  v_end := least(v.vmax, v.v0 + (v.vmax - v.v0) * p_dist / v.dcap);
  v_bm := least(p_dist, pg_catalog.ceil(p_boosts * 12 * v_end)::integer + 2);
  if p_boost is null or p_boost < 0 or p_boost > private.rush_dist_points(p_dist) - private.rush_dist_points(p_dist - v_bm) then return 'Booster-Punkte unplausibel'; end if;
  t_min := private.rush_min_time(p_mode, p_dist);
  if p_elapsed < t_min * 0.96 - 3 then return 'zu schnell für die Strecke'; end if;
  if p_play_ms is null or p_play_ms < (t_min * 960 - 3000) then return 'Spielzeit zu kurz'; end if;
  if p_play_ms > p_elapsed * 1000 + 15000 then return 'Spielzeit länger als der Lauf'; end if;
  if p_score is distinct from private.rush_score(p_dist, p_coins, p_boost)::integer then return 'Punktzahl stimmt nicht'; end if;
  return null;
end $$;

create or replace function private.rush_row_json(p_user uuid, p_rank bigint, p_score integer, p_dist integer, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'dist', p_dist, 'at', p_at, 'me', a.id = p_me)
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.rush_mode_params(text) from public, anon, authenticated;
revoke execute on function private.rush_min_time(text, float8) from public, anon, authenticated;
revoke execute on function private.rush_dist_points(integer) from public, anon, authenticated;
revoke execute on function private.rush_score(integer, integer, integer) from public, anon, authenticated;
revoke execute on function private.rush_check(text, float8, integer, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
revoke execute on function private.rush_row_json(uuid, bigint, integer, integer, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden (Rekorde + Fortschritt) ────────────────────────────────────
create or replace function public.rush_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_day date := (now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username, p_code);
  return jsonb_build_object(
    'best', coalesce((select jsonb_object_agg(b.mode, jsonb_build_object('score', b.score, 'dist', b.dist, 'coins', b.coins, 'at', b.at)) from public.rush_best b where b.user_id = v_me.id), '{}'::jsonb)
      || coalesce((select jsonb_build_object('daily', jsonb_build_object('score', r.score, 'dist', r.dist, 'coins', r.coins, 'at', r.ended_at, 'day', r.day))
                   from public.rush_runs r where r.user_id = v_me.id and r.mode = 'daily' and r.day = v_day and r.status = 'done'
                   order by r.score desc limit 1), '{}'::jsonb),
    'progress', (select p.progress from public.rush_players p where p.user_id = v_me.id),
    'server_time', now());
end $$;

-- ── RPC: Lauf starten ───────────────────────────────────────────────────────────
create or replace function public.rush_start(p_username text, p_code text, p_mode text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_id uuid; v_recent integer;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_mode is null or p_mode not in ('easy', 'normal', 'hard', 'daily') then raise exception 'rush: unbekannter Modus'; end if;
  -- Schutz vor Massenanfragen: höchstens 30 Starts in 10 Minuten
  select count(*) into v_recent from public.rush_runs where user_id = v_me.id and started_at > now() - interval '10 minutes';
  if v_recent >= 30 then raise exception 'rush: zu viele Läufe – kurz warten'; end if;
  -- Offene Läufe gelten als abgebrochen (ein Konto, ein aktiver Lauf)
  update public.rush_runs set status = 'abandoned', ended_at = now() where user_id = v_me.id and status = 'active';
  insert into public.rush_runs (user_id, mode) values (v_me.id, p_mode) returning id into v_id;
  return jsonb_build_object('run_id', v_id, 'server_time', now());
end $$;

-- ── RPC: Lauf abschließen ───────────────────────────────────────────────────────
drop function if exists public.rush_finish(text, text, uuid, integer, integer, integer, integer, integer, integer, jsonb);
create or replace function public.rush_finish(
  p_username text, p_code text, p_run_id uuid, p_dist integer, p_coins integer, p_boost_pts integer,
  p_powers integer, p_boosts integer, p_score integer, p_play_ms integer, p_stats jsonb default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype; v_run public.rush_runs%rowtype; v_reason text; v_elapsed float8;
  v_prev integer; v_record boolean := false; v_best integer; v_rank bigint; v_players bigint;
  v_banned boolean;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into v_run from public.rush_runs where id = p_run_id for update;
  if not found or v_run.user_id <> v_me.id then raise exception 'rush: unbekannter Lauf'; end if;
  if v_run.status <> 'active' then
    return jsonb_build_object('status', case when v_run.status = 'done' then 'ok' else 'rejected' end, 'reason', coalesce(v_run.reason, 'Lauf bereits abgeschlossen'), 'duplicate', true);
  end if;
  v_elapsed := extract(epoch from now() - v_run.started_at);
  if v_elapsed > 8 * 3600 then v_reason := 'Lauf zu alt'; end if;
  if v_reason is null then
    v_reason := private.rush_check(v_run.mode, v_elapsed, p_dist, p_coins, p_boost_pts, p_powers, p_boosts, p_score, p_play_ms);
  end if;
  update public.rush_runs set
    status = case when v_reason is null then 'done' else 'rejected' end, ended_at = now(), reason = v_reason,
    score = least(greatest(coalesce(p_score, 0), 0), 2000000000), dist = greatest(coalesce(p_dist, 0), 0), coins = greatest(coalesce(p_coins, 0), 0),
    boost_pts = greatest(coalesce(p_boost_pts, 0), 0), powers = greatest(coalesce(p_powers, 0), 0), play_ms = greatest(coalesce(p_play_ms, 0), 0),
    stats = case when p_stats is not null and pg_catalog.octet_length(p_stats::text) < 4000 then p_stats end
  where id = v_run.id;
  if v_reason is not null then
    return jsonb_build_object('status', 'rejected', 'reason', v_reason);
  end if;
  v_banned := coalesce(v_me.ban_leaderboard, false);

  if v_run.mode <> 'daily' then
    select score into v_prev from public.rush_best where user_id = v_me.id and mode = v_run.mode for update;
    if not v_banned and (v_prev is null or p_score > v_prev) then
      insert into public.rush_best (user_id, mode, score, dist, coins, run_id, at)
      values (v_me.id, v_run.mode, p_score, p_dist, p_coins, v_run.id, now())
      on conflict (user_id, mode) do update set score = excluded.score, dist = excluded.dist, coins = excluded.coins, run_id = excluded.run_id, at = excluded.at;
      v_record := true;
      if v_run.mode = 'normal' then
        update public.accounts set highscores = coalesce(highscores, '{}'::jsonb) || jsonb_build_object('rush', p_score)
          where id = v_me.id and coalesce((highscores->>'rush')::bigint, 0) < p_score;
      end if;
    end if;
    select b.score into v_best from public.rush_best b where b.user_id = v_me.id and b.mode = v_run.mode;
    select 1 + count(*) into v_rank from public.rush_best b join public.accounts a on a.id = b.user_id
      where b.mode = v_run.mode and b.score > coalesce(v_best, 0) and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false);
    select count(*) into v_players from public.rush_best b join public.accounts a on a.id = b.user_id
      where b.mode = v_run.mode and b.score > 0 and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false);
  else
    select max(r.score) into v_prev from public.rush_runs r where r.user_id = v_me.id and r.mode = 'daily' and r.day = v_run.day and r.status = 'done' and r.id <> v_run.id;
    v_record := not v_banned and (v_prev is null or p_score > v_prev);
    v_best := greatest(coalesce(v_prev, 0), p_score);
    with best as (
      select r.user_id, max(r.score) as score from public.rush_runs r join public.accounts a on a.id = r.user_id
      where r.mode = 'daily' and r.day = v_run.day and r.status = 'done' and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      group by r.user_id)
    select 1 + count(*) filter (where score > v_best), count(*) into v_rank, v_players from best;
  end if;
  if v_banned then v_rank := null; end if;
  return jsonb_build_object('status', 'ok', 'record', v_record, 'best', v_best, 'rank', v_rank, 'players', v_players, 'score', p_score);
end $$;

-- ── RPC: Bestenliste ────────────────────────────────────────────────────────────
-- p_mode: easy | normal | hard | daily · p_scope: global | friends | week (Tagesstrecke: global = heute)
create or replace function public.rush_leaderboard(
  p_username text, p_code text, p_mode text default 'normal', p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_mode text := lower(coalesce(p_mode, 'normal'));
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_day date := (now() at time zone 'Europe/Berlin')::date;
  v_from timestamptz := date_trunc('week', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_mode not in ('easy', 'normal', 'hard', 'daily') then raise exception 'rush: unbekannter Modus'; end if;
  if v_scope not in ('global', 'friends', 'week') then raise exception 'rush: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'rush: Anmeldung nötig'; end if;
  if v_mode = 'daily' and v_scope = 'week' then v_scope := 'global'; end if;

  with scores as (
    -- Rekorde (Alle/Freunde, normale Modi)
    select b.user_id, b.score, b.dist, b.at from public.rush_best b
    where v_mode <> 'daily' and v_scope in ('global', 'friends') and b.mode = v_mode and b.score > 0
    union all
    -- Beste Läufe der Woche bzw. des Tages
    select x.user_id, x.score, x.dist, x.at from (
      select distinct on (r.user_id) r.user_id, r.score, r.dist, r.ended_at as at
      from public.rush_runs r
      where r.status = 'done' and r.mode = v_mode and r.score > 0
        and ((v_mode = 'daily' and r.day = v_day) or (v_mode <> 'daily' and v_scope = 'week' and r.ended_at >= v_from))
      order by r.user_id, r.score desc, r.ended_at asc
    ) x
  ), filtered as (
    select s.* from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      and (v_scope <> 'friends' or s.user_id = v_me
           or (public._social_are_friends(v_me, s.user_id) and not public._social_is_blocked(v_me, s.user_id)))
  ), ranked as (
    select f.*, rank() over (order by f.score desc) as rnk, row_number() over (order by f.score desc, f.at asc, f.user_id) as pos from filtered f
  )
  select
    (select coalesce(jsonb_agg(private.rush_row_json(r.user_id, r.rnk, r.score, r.dist, r.at, v_me) order by r.pos), '[]'::jsonb) from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.rush_row_json(r.user_id, r.rnk, r.score, r.dist, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;
  return jsonb_build_object('mode', v_mode, 'scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total, 'offset', v_offset, 'limit', v_limit);
end $$;

-- ── RPC: Fortschritt speichern (kosmetisch, ohne Einfluss auf Bestenlisten) ─────
create or replace function public.rush_progress_save(p_username text, p_code text, p_progress jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_progress is null or jsonb_typeof(p_progress) <> 'object' or octet_length(p_progress::text) > 32768 then raise exception 'rush: Fortschritt ungültig'; end if;
  insert into public.rush_players (user_id, progress, updated_at) values (v_me.id, p_progress, now())
  on conflict (user_id) do update set progress = excluded.progress, updated_at = now();
  return jsonb_build_object('ok', true, 'updated_at', now());
end $$;

revoke execute on function public.rush_state(text, text) from public;
revoke execute on function public.rush_start(text, text, text) from public;
revoke execute on function public.rush_finish(text, text, uuid, integer, integer, integer, integer, integer, integer, integer, jsonb) from public;
revoke execute on function public.rush_leaderboard(text, text, text, text, integer, integer) from public;
revoke execute on function public.rush_progress_save(text, text, jsonb) from public;
grant execute on function public.rush_state(text, text) to anon, authenticated;
grant execute on function public.rush_start(text, text, text) to anon, authenticated;
grant execute on function public.rush_finish(text, text, uuid, integer, integer, integer, integer, integer, integer, integer, jsonb) to anon, authenticated;
grant execute on function public.rush_leaderboard(text, text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.rush_progress_save(text, text, jsonb) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/83_feedback.sql
-- #############################################################################

-- =============================================================================
-- 83_feedback.sql – Feedback von der Startseite (Verbesserungen, Fehler, Sonstiges)
--
-- Anonym: Standardmäßig wird KEINE Identität gespeichert. Nur wenn der Absender „Meinen Namen mitsenden“ wählt
-- (und angemeldet ist), landen Konto-ID und Anzeigename im Eintrag. Zum Schutz vor Spam gibt es eine getrennte,
-- NICHT mit dem Eintrag verknüpfte Tabelle private.feedback_rate (Hash eines zufälligen Geräte-Schlüssels + Zeit,
-- wird nach einem Tag gelöscht).
--
-- Lesen/Verwalten dürfen nur Developer-Konten (role = 'dev'):
--   • Hub (oben links „Feedback“): feedback_list / feedback_set_status / feedback_delete (Benutzername + Code)
--   • Admin-Konsole (Tab „Feedback“): admin_console_feedback_* (Admin-Sitzung, siehe 40_admin_console_and_tournaments.sql)
-- Idempotent.
-- =============================================================================

create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  kind        text not null default 'idea' check (kind in ('idea','bug','other')),
  message     text not null check (char_length(message) between 3 and 2000),
  author_id   uuid references public.accounts(id) on delete set null,
  author_name text check (author_name is null or char_length(author_name) <= 60),
  status      text not null default 'new' check (status in ('new','read','done'))
);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;

create table if not exists private.feedback_rate (
  key_hash   bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists feedback_rate_key_idx on private.feedback_rate (key_hash, created_at desc);
alter table private.feedback_rate enable row level security;
revoke all on private.feedback_rate from public, anon, authenticated;

-- Absenden (jeder, auch ohne Konto). p_username/p_code nur nötig, wenn der Name mitgesendet wird.
create or replace function public.feedback_submit(
  p_message text, p_kind text, p_share_name boolean, p_client text,
  p_username text default null, p_code text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_msg  text := pg_catalog.btrim(coalesce(p_message, ''));
  v_kind text := coalesce(nullif(pg_catalog.btrim(coalesce(p_kind, '')), ''), 'idea');
  v_key  bytea;
  v_acc  public.accounts%rowtype;
  v_id   uuid;
  v_name text;
begin
  if pg_catalog.char_length(v_msg) < 3 then raise exception 'Bitte schreib etwas mehr.'; end if;
  if pg_catalog.char_length(v_msg) > 1000 then raise exception 'Bitte höchstens 1000 Zeichen.'; end if;
  if v_kind not in ('idea','bug','other') then v_kind := 'other'; end if;
  if pg_catalog.char_length(coalesce(p_client, '')) < 16 then raise exception 'Feedback konnte nicht gesendet werden.'; end if;
  v_key := extensions.digest(p_client, 'sha256');
  delete from private.feedback_rate where created_at < pg_catalog.now() - interval '1 day';
  if (select pg_catalog.count(*) from private.feedback_rate where key_hash = v_key and created_at > pg_catalog.now() - interval '1 hour') >= 5 then
    raise exception 'Du hast gerade schon mehrere Nachrichten gesendet. Versuch es später noch einmal.';
  end if;
  if (select pg_catalog.count(*) from private.feedback_rate where created_at > pg_catalog.now() - interval '1 minute') >= 20 then
    raise exception 'Gerade ist viel los – bitte gleich noch einmal versuchen.';
  end if;
  if coalesce(p_share_name, false) then
    v_acc := public._social_require_account(p_username, p_code);
    v_id := v_acc.id;
    v_name := pg_catalog.left(coalesce(nullif(v_acc.display_name, ''), v_acc.username), 60);
  end if;
  insert into private.feedback_rate(key_hash) values (v_key);
  insert into public.feedback(kind, message, author_id, author_name) values (v_kind, v_msg, v_id, v_name);
end;
$$;
revoke execute on function public.feedback_submit(text,text,boolean,text,text,text) from public;
grant execute on function public.feedback_submit(text,text,boolean,text,text,text) to anon, authenticated;

-- gemeinsame Bausteine (nur intern)
create or replace function private.feedback_list_json(p_status text, p_limit integer)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'new_count', (select pg_catalog.count(*) from public.feedback where status = 'new'),
    'total', (select pg_catalog.count(*) from public.feedback),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', f.id, 'created_at', f.created_at, 'kind', f.kind, 'message', f.message,
        'author_name', f.author_name, 'status', f.status) order by f.created_at desc)
      from (select * from public.feedback
             where p_status is null or status = p_status
             order by created_at desc limit greatest(1, least(coalesce(p_limit, 200), 500))) f
    ), '[]'::jsonb));
$$;
revoke execute on function private.feedback_list_json(text,integer) from public, anon, authenticated;

create or replace function private.feedback_set(p_id bigint, p_status text)
returns void language plpgsql set search_path = '' as $$
begin
  if p_status not in ('new','read','done') then raise exception 'Ungültiger Status'; end if;
  update public.feedback set status = p_status where id = p_id;
  if not found then raise exception 'Eintrag nicht gefunden'; end if;
end;
$$;
revoke execute on function private.feedback_set(bigint,text) from public, anon, authenticated;

create or replace function private.feedback_require_dev(p_username text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
end;
$$;
revoke execute on function private.feedback_require_dev(text,text) from public, anon, authenticated;

-- Hub (Developer-Konto): Liste, Status, Löschen
create or replace function public.feedback_list(p_username text, p_code text, p_status text default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.feedback_require_dev(p_username, p_code);
  return private.feedback_list_json(nullif(p_status, ''), p_limit);
end;
$$;
create or replace function public.feedback_set_status(p_username text, p_code text, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.feedback_require_dev(p_username, p_code);
  perform private.feedback_set(p_id, p_status);
end;
$$;
create or replace function public.feedback_delete(p_username text, p_code text, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.feedback_require_dev(p_username, p_code);
  delete from public.feedback where id = p_id;
end;
$$;

-- Admin-Konsole (Admin-Sitzung)
create or replace function public.admin_console_feedback_list(p_token text, p_status text default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return private.feedback_list_json(nullif(p_status, ''), p_limit);
end;
$$;
create or replace function public.admin_console_feedback_set(p_token text, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  perform private.feedback_set(p_id, p_status);
end;
$$;
create or replace function public.admin_console_feedback_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  delete from public.feedback where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.feedback_list(text,text,text,integer)',
    'public.feedback_set_status(text,text,bigint,text)',
    'public.feedback_delete(text,text,bigint)',
    'public.admin_console_feedback_list(text,text,integer)',
    'public.admin_console_feedback_set(text,bigint,text)',
    'public.admin_console_feedback_delete(text,bigint)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;


-- #############################################################################
-- ## QUELLE: schema/84_billiard.sql
-- #############################################################################

-- =============================================================================
--  BILLARD (8-Ball) – private Online-Räume für 2 Spieler
-- =============================================================================
--  Self-contained & idempotent. Aufrufer: games/billiard/net.js
--  Braucht: accounts + _social_require_account (00/05), private.room_code_issue (63).
--
--  Ablauf eines Stoßes (serverautoritativ für Zug, Stoßannahme und Regeln):
--    1. billiard_shoot   – nur wer am Zug ist, genau ein Stoß je shotNo; prüft Richtung,
--                          Stärke und (bei Ball in der Hand) den Platz der Weißen.
--                          Der Stoß liegt danach als state.pending im Raum.
--    2. Beide Geräte rechnen den Stoß mit games/billiard/engine.js (deterministisch) nach.
--    3. billiard_settle  – ein Mitglied meldet Endlage + Ereignisse (erste berührte Kugel,
--                          Bande, versenkte Kugeln). Der Server prüft die Endlage auf
--                          Plausibilität (keine Rückkehr versenkter Kugeln, versenkt = Liste,
--                          alles auf dem Tisch, keine Überlappung) und wertet die Regeln selbst
--                          aus (private.billiard_rules = evaluate() in engine.js, Parität:
--                          npm run test:billiard-sql). Nur das erste gültige Ergebnis zählt.
--  Die Physik selbst rechnet der Server nicht nach (zu teuer für Postgres); die Endlage
--  kommt von einem Mitglied des Raums.
--
--  Spielstand state (öffentlich lesbar, enthält nichts Geheimes):
--    { phase:'lobby'|'playing'|'over', balls:[16× [x,y]|null], turn, groups:[g0,g1],
--      ballInHand, isBreak, shotNo, winner, last, breaker, round, pending, lastShot, rematch,
--      opts:{guide, firstHit} }   (Einstellungen des Gastgebers in der Lobby, billiard_configure)
-- =============================================================================

create schema if not exists private;

create table if not exists public.billiard_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  state      jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists billiard_rooms_updated_idx on public.billiard_rooms(updated_at);

create table if not exists public.billiard_members (
  room_id      uuid not null references public.billiard_rooms(id) on delete cascade,
  seat         smallint not null check (seat in (0, 1)),
  account_id   uuid not null,
  player_name  text not null check (char_length(player_name) between 1 and 24),
  avatar       text check (avatar is null or char_length(avatar) <= 80),
  member_token uuid not null default gen_random_uuid(),
  joined_at    timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  primary key (room_id, seat),
  unique (room_id, account_id)
);
create index if not exists billiard_members_account_idx on public.billiard_members(account_id);

-- Räume: lesbar (nur für Realtime-Benachrichtigungen), Schreiben nur per RPC.
-- Mitglieder (mit Token): gar nicht direkt lesbar, nur über billiard_sync.
alter table public.billiard_rooms enable row level security;
alter table public.billiard_members enable row level security;
drop policy if exists "billiard rooms read" on public.billiard_rooms;
create policy "billiard rooms read" on public.billiard_rooms for select to anon, authenticated using (true);
revoke all on public.billiard_rooms, public.billiard_members from public, anon, authenticated;
grant select (id, code, state, version, updated_at) on public.billiard_rooms to anon, authenticated;

do $$ begin
  alter publication supabase_realtime add table public.billiard_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ── Hilfsfunktionen ─────────────────────────────────────────────────────────
create or replace function private.billiard_group(p_id int) returns text
language sql immutable set search_path = '' as $$
  select case when p_id = 8 then 'eight' when p_id < 8 then 'solids' else 'stripes' end $$;

-- Neues Dreieck: Acht in der Mitte, hinten je eine Volle und eine Halbe, Rest zufällig.
-- Geometrie wie rackPositions() in engine.js (W 1000, H 500, R 15, Fußpunkt 750/250).
create or replace function private.billiard_new_game(p_breaker int, p_round int) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  solids int[] := array(select g from generate_series(1, 7) g order by random());
  stripes int[] := array(select g from generate_series(9, 15) g order by random());
  rest int[]; ord int[] := array_fill(0, array[15]); balls jsonb[] := array_fill(null::jsonb, array[16]);
  d float8 := 2 * 15 + 0.05; dx float8; spot int := 0; k int := 1; rw int; i int;
begin
  dx := d * sqrt(3::float8) / 2;
  if random() < 0.5 then ord[11] := solids[7]; ord[15] := stripes[7];
  else ord[11] := stripes[7]; ord[15] := solids[7]; end if;
  ord[5] := 8;
  rest := array(select x from unnest(solids[1:6] || stripes[1:6]) x order by random());
  for spot in 1..15 loop
    if ord[spot] = 0 then ord[spot] := rest[k]; k := k + 1; end if;
  end loop;
  spot := 1;
  for rw in 0..4 loop
    for i in 0..rw loop
      balls[ord[spot] + 1] := jsonb_build_array(750 + rw * dx, 250 + (i - rw / 2.0::float8) * d);
      spot := spot + 1;
    end loop;
  end loop;
  balls[1] := jsonb_build_array(200, 250);
  return jsonb_build_object(
    'phase', 'playing', 'balls', to_jsonb(balls), 'turn', p_breaker, 'groups', jsonb_build_array(null, null),
    'ballInHand', true, 'isBreak', true, 'shotNo', 0, 'winner', null, 'last', null,
    'breaker', p_breaker, 'round', p_round, 'pending', null, 'lastShot', null, 'rematch', jsonb_build_array(false, false));
end $$;

-- Einstellungen säubern: nur guide/firstHit als Wahrheitswerte (Standard: beide an)
create or replace function private.billiard_opts(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'guide', case when jsonb_typeof(p->'guide') = 'boolean' then (p->>'guide')::boolean else true end,
    'firstHit', case when jsonb_typeof(p->'firstHit') = 'boolean' then (p->>'firstHit')::boolean else true end) $$;

-- Darf die Weiße bei (x, y) liegen? (= placementError() in engine.js)
create or replace function private.billiard_place_ok(p_balls jsonb, p_x float8, p_y float8, p_kitchen boolean) returns boolean
language plpgsql immutable set search_path = '' as $$
declare i int; b jsonb;
begin
  if p_x is null or p_y is null or p_x = 'NaN'::float8 or p_y = 'NaN'::float8 then return false; end if;
  if p_x < 15 or p_x > 1000 - 15 or p_y < 15 or p_y > 500 - 15 then return false; end if;
  if p_kitchen and p_x > 250 then return false; end if;
  for i in 1..15 loop
    b := p_balls -> i;
    if jsonb_typeof(b) = 'array' and
       ((b->>0)::float8 - p_x) * ((b->>0)::float8 - p_x) + ((b->>1)::float8 - p_y) * ((b->>1)::float8 - p_y) < 30 * 30 then
      return false;
    end if;
  end loop;
  return true;
end $$;

-- Regeln eines Stoßes (= evaluate() in engine.js). s = Stand vor dem Stoß, e = {first, rail, pocketed}.
create or replace function private.billiard_rules(s jsonb, e jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  me int := (s->>'turn')::int;
  opp int := 1 - (s->>'turn')::int;
  grp text[] := array[s->'groups'->>0, s->'groups'->>1];
  my_g text;
  is_break boolean := coalesce((s->>'isBreak')::boolean, false);
  first_id int := case when jsonb_typeof(e->'first') = 'number' then (e->>'first')::int end;
  rail boolean := coalesce((e->>'rail')::boolean, false);
  first_rule boolean := coalesce((s->'opts'->>'firstHit')::boolean, true);   -- aus: jede Kugel darf zuerst berührt werden
  potted jsonb; scratch boolean; eight boolean; on_eight boolean := false;
  foul text; code text; winner int; first_obj int; cont boolean; group_set boolean := false; cnt int; last jsonb;
begin
  my_g := grp[me + 1];
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into potted
    from jsonb_array_elements(coalesce(e->'pocketed', '[]'::jsonb)) with ordinality t(x, o) where (x #>> '{}')::int <> 0;
  scratch := exists (select 1 from jsonb_array_elements(coalesce(e->'pocketed', '[]'::jsonb)) x where (x #>> '{}')::int = 0);
  eight := exists (select 1 from jsonb_array_elements(potted) x where (x #>> '{}')::int = 8);
  if my_g is not null then
    select count(*) into cnt from generate_series(1, 15) i
      where jsonb_typeof(s->'balls'->i) = 'array' and private.billiard_group(i) = my_g;
    on_eight := cnt = 0;
  end if;

  if scratch then foul := 'scratch';
  elsif first_id is null then foul := 'no_hit';
  elsif first_rule and not is_break and on_eight and first_id <> 8 then foul := 'wrong_first';
  elsif first_rule and not is_break and not on_eight and my_g is not null and private.billiard_group(first_id) <> my_g then foul := 'wrong_first';
  elsif first_rule and not is_break and my_g is null and first_id = 8 then foul := 'wrong_first';
  elsif not rail and jsonb_array_length(potted) = 0 then foul := 'no_rail';
  end if;

  if eight then
    if is_break then winner := case when scratch then opp else me end; code := case when scratch then 'break_eight_scratch' else 'break_eight' end;
    elsif on_eight and foul is null then winner := me; code := 'eight_win';
    else winner := opp; code := case when foul is not null then 'eight_foul' else 'eight_early' end;
    end if;
    last := jsonb_build_object('seat', me, 'code', code, 'foul', foul is not null, 'potted', potted, 'first', first_id, 'groupSet', false);
    return jsonb_build_object('turn', me, 'groups', to_jsonb(grp), 'ballInHand', false, 'winner', winner, 'phase', 'over', 'last', last);
  end if;

  if my_g is null and not is_break and foul is null then
    select (x #>> '{}')::int into first_obj from jsonb_array_elements(potted) with ordinality t(x, o)
      where (x #>> '{}')::int <> 8 order by o limit 1;
    if first_obj is not null then
      grp[me + 1] := private.billiard_group(first_obj);
      grp[opp + 1] := case when grp[me + 1] = 'solids' then 'stripes' else 'solids' end;
      group_set := true;
    end if;
  end if;

  if foul is not null then
    last := jsonb_build_object('seat', me, 'code', foul, 'foul', true, 'potted', potted, 'first', first_id, 'groupSet', group_set);
    return jsonb_build_object('turn', opp, 'groups', to_jsonb(grp), 'ballInHand', true, 'winner', null, 'phase', 'playing', 'last', last);
  end if;

  if is_break then cont := jsonb_array_length(potted) > 0;
  else cont := grp[me + 1] is not null and exists (select 1 from jsonb_array_elements(potted) x where private.billiard_group((x #>> '{}')::int) = grp[me + 1]);
  end if;
  code := case when cont then (case when is_break then 'break_pot' else 'pot' end)
               when jsonb_array_length(potted) > 0 then 'opp_pot' else 'no_pot' end;
  last := jsonb_build_object('seat', me, 'code', code, 'foul', false, 'potted', potted, 'first', first_id, 'groupSet', group_set);
  return jsonb_build_object('turn', case when cont then me else opp end, 'groups', to_jsonb(grp), 'ballInHand', false,
                            'winner', null, 'phase', 'playing', 'last', last);
end $$;

-- Sitzplatz zum Token (sonst Fehler)
create or replace function private.billiard_seat(p_room_id uuid, p_token uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare s int;
begin
  select seat into s from public.billiard_members where room_id = p_room_id and member_token = p_token;
  if s is null then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  return s;
end $$;

-- Antwort an den Client: Raum, Stand, eigener Platz, Mitspieler (mit Sekunden seit dem letzten Lebenszeichen)
create or replace function private.billiard_view(p_room_id uuid, p_seat int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('room_id', r.id, 'code', r.code, 'version', r.version, 'state', r.state, 'seat', p_seat,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('seat', m.seat, 'name', m.player_name, 'avatar', m.avatar,
                  'account_id', m.account_id, 'away', floor(extract(epoch from now() - m.last_seen))::int) order by m.seat), '[]'::jsonb)
                from public.billiard_members m where m.room_id = r.id))
  from public.billiard_rooms r where r.id = p_room_id $$;

create or replace function private.billiard_touch(p_room_id uuid, p_state jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.billiard_rooms set state = p_state, version = version + 1, updated_at = now() where id = p_room_id $$;

-- ── RPCs ────────────────────────────────────────────────────────────────────
create or replace function public.billiard_create(p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; rid uuid; tok uuid;
begin
  me := public._social_require_account(p_username, p_code);
  delete from public.billiard_rooms where updated_at < now() - interval '12 hours';   -- verwaiste Räume
  insert into public.billiard_rooms(code, state)
    values (private.room_code_issue('billiard'), jsonb_build_object('phase', 'lobby', 'round', 0, 'breaker', 1, 'opts', private.billiard_opts('{}'::jsonb)))
    returning id into rid;
  insert into public.billiard_members(room_id, seat, account_id, player_name, avatar)
    values (rid, 0, me.id, left(coalesce(nullif(trim(me.display_name), ''), 'Spieler'), 24), nullif(left(coalesce(me.avatar, ''), 80), ''))
    returning member_token into tok;
  return private.billiard_view(rid, 0) || jsonb_build_object('token', tok);
end $$;

-- Beitreten per Code. Wer schon im Raum sitzt (gleiches Konto), kommt auf seinen Platz zurück –
-- auch von einem anderen Gerät.
create or replace function public.billiard_join(p_room_code text, p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r public.billiard_rooms; m public.billiard_members; s int; tok uuid;
begin
  me := public._social_require_account(p_username, p_code);
  select * into r from public.billiard_rooms where code = upper(trim(coalesce(p_room_code, ''))) for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  select * into m from public.billiard_members where room_id = r.id and account_id = me.id;
  if m.room_id is not null then
    update public.billiard_members set last_seen = now() where room_id = r.id and seat = m.seat;
    return private.billiard_view(r.id, m.seat) || jsonb_build_object('token', m.member_token);
  end if;
  if (select count(*) from public.billiard_members where room_id = r.id) >= 2 then
    raise exception 'Der Raum ist schon voll.';
  end if;
  s := case when exists (select 1 from public.billiard_members where room_id = r.id and seat = 0) then 1 else 0 end;
  insert into public.billiard_members(room_id, seat, account_id, player_name, avatar)
    values (r.id, s, me.id, left(coalesce(nullif(trim(me.display_name), ''), 'Spieler'), 24), nullif(left(coalesce(me.avatar, ''), 80), ''))
    returning member_token into tok;
  perform private.billiard_touch(r.id, r.state);
  return private.billiard_view(r.id, s) || jsonb_build_object('token', tok);
end $$;

-- Stand holen + Lebenszeichen (höchstens alle 3 s geschrieben)
create or replace function public.billiard_sync(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token);
begin
  update public.billiard_members set last_seen = now()
    where room_id = p_room_id and seat = s and last_seen < now() - interval '3 seconds';
  return private.billiard_view(p_room_id, s);
end $$;

create or replace function public.billiard_start(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  if s <> 0 then raise exception 'Nur wer den Raum erstellt hat, kann die Partie starten.'; end if;
  if r.state->>'phase' <> 'lobby' then raise exception 'Die Partie läuft schon.'; end if;
  if (select count(*) from public.billiard_members where room_id = p_room_id) < 2 then
    raise exception 'Warte, bis dein Mitspieler da ist.';
  end if;
  perform private.billiard_touch(p_room_id, private.billiard_new_game(0, 1) || jsonb_build_object('opts', private.billiard_opts(r.state->'opts')));
  return private.billiard_view(p_room_id, s);
end $$;

-- Einstellungen in der Lobby (nur Gastgeber): Laufrichtung zeigen, eigene Kugel zuerst treffen
create or replace function public.billiard_configure(p_room_id uuid, p_token uuid, p_opts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  if s <> 0 then raise exception 'Nur wer den Raum erstellt hat, kann die Einstellungen ändern.'; end if;
  if r.state->>'phase' <> 'lobby' then raise exception 'Die Partie läuft schon.'; end if;
  perform private.billiard_touch(p_room_id, r.state || jsonb_build_object('opts', private.billiard_opts(p_opts)));
  return private.billiard_view(p_room_id, s);
end $$;

-- Revanche: beide stimmen zu → neues Dreieck, der andere Spieler stößt an.
create or replace function public.billiard_rematch(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms; v jsonb; nb int;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  if r.state->>'phase' <> 'over' then raise exception 'Die Partie ist noch nicht vorbei.'; end if;
  if (select count(*) from public.billiard_members where room_id = p_room_id) < 2 then
    raise exception 'Dein Mitspieler hat den Raum verlassen.';
  end if;
  v := coalesce(r.state->'rematch', jsonb_build_array(false, false));
  if jsonb_typeof(v) <> 'array' then v := jsonb_build_array(false, false); end if;
  v := jsonb_set(v, array[s::text], 'true'::jsonb);
  if coalesce((v->>0)::boolean, false) and coalesce((v->>1)::boolean, false) then
    nb := 1 - coalesce((r.state->>'breaker')::int, 1);
    perform private.billiard_touch(p_room_id, private.billiard_new_game(nb, coalesce((r.state->>'round')::int, 1) + 1)
      || jsonb_build_object('opts', private.billiard_opts(r.state->'opts')));
  else
    perform private.billiard_touch(p_room_id, jsonb_set(r.state, '{rematch}', v));
  end if;
  return private.billiard_view(p_room_id, s);
end $$;

-- Stoß abgeben: Zug, Stoßnummer, Richtung, Stärke und ggf. Platz der Weißen prüfen.
create or replace function public.billiard_shoot(
  p_room_id uuid, p_token uuid, p_shot_no int, p_dx float8, p_dy float8, p_power float8, p_cue_x float8, p_cue_y float8
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms; st jsonb; cue jsonb;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  st := r.state;
  if st->>'phase' <> 'playing' then raise exception 'Die Partie läuft gerade nicht.'; end if;
  if jsonb_typeof(st->'pending') = 'object' then raise exception 'Die Kugeln rollen noch.'; end if;
  if (st->>'turn')::int <> s then raise exception 'Du bist nicht am Zug.'; end if;
  if p_shot_no is distinct from (st->>'shotNo')::int then raise exception 'Dieser Stoß wurde schon gespielt.'; end if;
  if p_dx is null or p_dy is null or p_dx = 'NaN'::float8 or p_dy = 'NaN'::float8
     or abs(p_dx * p_dx + p_dy * p_dy - 1) > 1e-6 then raise exception 'Ungültige Stoßrichtung.'; end if;
  if p_power is null or p_power = 'NaN'::float8 or p_power < 0.01 or p_power > 1 then raise exception 'Ungültige Stoßstärke.'; end if;
  if coalesce((st->>'ballInHand')::boolean, false) then
    if not private.billiard_place_ok(st->'balls', p_cue_x, p_cue_y, coalesce((st->>'isBreak')::boolean, false)) then
      raise exception 'Die Weiße kann dort nicht liegen.';
    end if;
    st := jsonb_set(st, '{balls,0}', jsonb_build_array(p_cue_x, p_cue_y));
  else
    cue := st->'balls'->0;
    if jsonb_typeof(cue) <> 'array' then raise exception 'Die Weiße liegt nicht auf dem Tisch.'; end if;
  end if;
  st := st || jsonb_build_object('ballInHand', false,
    'pending', jsonb_build_object('no', p_shot_no, 'seat', s, 'dx', p_dx, 'dy', p_dy, 'power', p_power));
  perform private.billiard_touch(p_room_id, st);
  return private.billiard_view(p_room_id, s);
end $$;

-- Ergebnis eines Stoßes melden (jedes Mitglied; das erste gültige zählt).
create or replace function public.billiard_settle(p_room_id uuid, p_token uuid, p_shot_no int, p_balls jsonb, p_events jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms; st jsonb; pend jsonb; before jsonb;
  pocketed jsonb; ev jsonb; rules jsonb; first_id int; nb jsonb; ob jsonb; i int; j int; px float8; py float8;
  xs float8[] := array_fill(null::float8, array[16]); ys float8[] := array_fill(null::float8, array[16]);
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  st := r.state; pend := st->'pending';
  if jsonb_typeof(pend) is distinct from 'object' then
    if coalesce((st->>'shotNo')::int, 0) > p_shot_no then return private.billiard_view(p_room_id, s); end if;   -- schon ausgewertet
    raise exception 'Es rollt gerade kein Stoß.';
  end if;
  if (pend->>'no')::int is distinct from p_shot_no then raise exception 'Das Ergebnis gehört zu einem anderen Stoß.'; end if;
  if jsonb_typeof(p_balls) is distinct from 'array' or jsonb_array_length(p_balls) <> 16 then raise exception 'Ungültige Kugelliste.'; end if;
  if jsonb_typeof(p_events) is distinct from 'object' or jsonb_typeof(p_events->'pocketed') is distinct from 'array'
     or jsonb_typeof(p_events->'rail') is distinct from 'boolean' then raise exception 'Ungültige Ereignisse.'; end if;
  before := st->'balls';

  -- versenkte Kugeln: ganze Zahlen 0–15, keine doppelt, vorher auf dem Tisch
  if exists (select 1 from jsonb_array_elements(p_events->'pocketed') x
             where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not in (0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15)) then
    raise exception 'Ungültige versenkte Kugel.';
  end if;
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into pocketed
    from jsonb_array_elements(p_events->'pocketed') with ordinality t(x, o);
  if (select count(distinct (x #>> '{}')::int) from jsonb_array_elements(pocketed) x) <> jsonb_array_length(pocketed) then
    raise exception 'Kugel doppelt versenkt.';
  end if;

  for i in 0..15 loop
    nb := p_balls->i; ob := before->i;
    if jsonb_typeof(nb) = 'null' then
      if jsonb_typeof(ob) = 'array' and not pocketed @> to_jsonb(i) then raise exception 'Kugel % fehlt ohne Tasche.', i; end if;
    elsif jsonb_typeof(nb) = 'array' and jsonb_array_length(nb) = 2
          and jsonb_typeof(nb->0) = 'number' and jsonb_typeof(nb->1) = 'number' then
      if jsonb_typeof(ob) is distinct from 'array' then raise exception 'Versenkte Kugel % kann nicht zurückkommen.', i; end if;
      if pocketed @> to_jsonb(i) then raise exception 'Kugel % ist versenkt und liegt trotzdem.', i; end if;
      px := (nb->>0)::float8; py := (nb->>1)::float8;
      -- ganze Fläche: In einer Taschenöffnung darf eine Kugel auch näher als R am Rand liegen bleiben
      if px is null or py is null or px < 0 or px > 1000 or py < 0 or py > 500 then raise exception 'Kugel % liegt außerhalb des Tisches.', i; end if;
      xs[i + 1] := px; ys[i + 1] := py;
    else
      raise exception 'Ungültige Kugelposition.';
    end if;
  end loop;
  -- jede versenkte Kugel muss vorher gelegen haben und jetzt fehlen
  if exists (select 1 from jsonb_array_elements(pocketed) x
             where jsonb_typeof(before->((x #>> '{}')::int)) is distinct from 'array') then
    raise exception 'Diese Kugel war schon versenkt.';
  end if;
  for i in 1..16 loop
    if xs[i] is null then continue; end if;
    for j in i + 1..16 loop
      if xs[j] is not null and (xs[i] - xs[j]) * (xs[i] - xs[j]) + (ys[i] - ys[j]) * (ys[i] - ys[j]) < 29.5 * 29.5 then
        raise exception 'Kugeln überlappen.';
      end if;
    end loop;
  end loop;

  if jsonb_typeof(p_events->'first') = 'number' then
    first_id := (p_events->>'first')::int;
    if first_id < 1 or first_id > 15 or jsonb_typeof(before->first_id) is distinct from 'array' then raise exception 'Ungültige erste Kugel.'; end if;
  elsif jsonb_typeof(p_events->'first') is distinct from 'null' and p_events ? 'first' then
    raise exception 'Ungültige erste Kugel.';
  end if;

  ev := jsonb_build_object('first', first_id, 'rail', (p_events->>'rail')::boolean, 'pocketed', pocketed);
  rules := private.billiard_rules(st, ev);
  st := st || rules || jsonb_build_object('balls', p_balls, 'isBreak', false, 'shotNo', (st->>'shotNo')::int + 1,
    'pending', null, 'lastShot', pend || jsonb_build_object('before', before));
  if rules->>'phase' = 'over' then st := st || jsonb_build_object('rematch', jsonb_build_array(false, false)); end if;
  perform private.billiard_touch(p_room_id, st);
  return private.billiard_view(p_room_id, s);
end $$;

-- Raum verlassen. Während der Partie heißt das Aufgeben; in der Lobby rückt der Gast auf Platz 1.
create or replace function public.billiard_leave(p_room_id uuid, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s int; r public.billiard_rooms; st jsonb;
begin
  select seat into s from public.billiard_members where room_id = p_room_id and member_token = p_token;
  if s is null then return; end if;
  select * into r from public.billiard_rooms where id = p_room_id for update;
  st := r.state;
  if st->>'phase' = 'playing' then
    st := st || jsonb_build_object('phase', 'over', 'winner', 1 - s, 'pending', null, 'rematch', jsonb_build_array(false, false),
      'last', jsonb_build_object('seat', s, 'code', 'left', 'foul', false, 'potted', '[]'::jsonb, 'first', null, 'groupSet', false));
  end if;
  delete from public.billiard_members where room_id = p_room_id and seat = s;
  if not exists (select 1 from public.billiard_members where room_id = p_room_id) then
    delete from public.billiard_rooms where id = p_room_id;
    return;
  end if;
  if st->>'phase' = 'lobby' and s = 0 then
    update public.billiard_members set seat = 0 where room_id = p_room_id and seat = 1;
  end if;
  perform private.billiard_touch(p_room_id, st);
end $$;

revoke all on function private.billiard_opts(jsonb), private.billiard_group(int), private.billiard_new_game(int, int), private.billiard_place_ok(jsonb, float8, float8, boolean),
  private.billiard_rules(jsonb, jsonb), private.billiard_seat(uuid, uuid), private.billiard_view(uuid, int), private.billiard_touch(uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.billiard_create(text, text), public.billiard_join(text, text, text), public.billiard_sync(uuid, uuid),
  public.billiard_start(uuid, uuid), public.billiard_rematch(uuid, uuid), public.billiard_configure(uuid, uuid, jsonb),
  public.billiard_shoot(uuid, uuid, int, float8, float8, float8, float8, float8),
  public.billiard_settle(uuid, uuid, int, jsonb, jsonb), public.billiard_leave(uuid, uuid) from public;
grant execute on function public.billiard_create(text, text), public.billiard_join(text, text, text), public.billiard_sync(uuid, uuid),
  public.billiard_start(uuid, uuid), public.billiard_rematch(uuid, uuid), public.billiard_configure(uuid, uuid, jsonb),
  public.billiard_shoot(uuid, uuid, int, float8, float8, float8, float8, float8),
  public.billiard_settle(uuid, uuid, int, jsonb, jsonb), public.billiard_leave(uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';


-- #############################################################################
-- ## QUELLE: schema/85_sicherheit.sql
-- #############################################################################

-- =============================================================================
-- 85_sicherheit — Schreibzugriffe auf alte Multiplayer-Tabellen nur noch per RPC
-- =============================================================================
-- SEC-003 (Sicherheitsprüfung 24.11.2026, docs/SEO_UND_SICHERHEIT.md):
-- uno_rooms, uno_room_members, race_lobbies, race_positions, chess_rooms und
-- suika_scores hatten Policies „for all … using (true)“. Mit dem öffentlichen
-- Anon-Key konnte jeder ALLE Räume mit einer einzigen Anfrage ändern oder löschen
-- (z. B. DELETE ohne Filter) oder beliebig große Daten ablegen.
--
-- Jetzt:
--   • Lesen bleibt erlaubt (Polling + Realtime brauchen eine SELECT-Policy;
--     Policies stehen in 00_core.sql bzw. 10_chess.sql).
--   • Schreiben nur über die RPCs unten: immer genau EIN Raum (Code nötig),
--     Form und Größe werden geprüft, Positionen nur für Mitglieder der Lobby.
--   • lobbies, lobby_members, poker_rooms nutzt kein Client mehr → kein Zugriff.
--
-- Bewusstes Restrisiko (siehe Doku): UNO und Turbo Rush bleiben clientseitig
-- autoritativ. Wer einen Raumcode kennt, kann den Zustand dieses einen Raums
-- weiterhin verändern. Die serverseitige Variante (Tokens wie bei Billard/Draw)
-- ist als Folgeaufgabe notiert.
--
-- Idempotent, einzeln ausführbar. Aufrufer: games/uno/index.html,
-- games/turborush/multiplayer.js.
-- =============================================================================

-- ── 1) Alte offene Policies entfernen (Bestands-Datenbanken) ─────────────────
drop policy if exists "lobbies all"          on public.lobbies;
drop policy if exists "lobby_members all"    on public.lobby_members;
drop policy if exists "poker_rooms all"      on public.poker_rooms;
drop policy if exists "uno_rooms all"        on public.uno_rooms;
drop policy if exists "uno_room_members all" on public.uno_room_members;
drop policy if exists "race_lobbies all"     on public.race_lobbies;
drop policy if exists "race_positions all"   on public.race_positions;
drop policy if exists "chess_rooms all"      on public.chess_rooms;
drop policy if exists "suika_scores anon insert" on public.suika_scores;

-- Lese-Policies (falls 00_core/10_chess auf dieser DB noch in alter Fassung liefen)
do $$ begin
  create policy "uno_rooms read" on public.uno_rooms for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "uno_room_members read" on public.uno_room_members for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_lobbies read" on public.race_lobbies for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_positions read" on public.race_positions for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chess_rooms read" on public.chess_rooms for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;

revoke insert, update, delete, truncate on public.suika_scores, public.lobbies, public.lobby_members,
  public.uno_rooms, public.uno_room_members, public.race_lobbies, public.race_positions,
  public.poker_rooms, public.chess_rooms from anon, authenticated;
revoke select on public.lobbies, public.lobby_members, public.poker_rooms from anon, authenticated;

-- ── 2) Gemeinsame Prüfungen ──────────────────────────────────────────────────
create or replace function private.room_code_ok(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_code ~ '^[A-Z0-9]{4,8}$', false)
$$;

create or replace function private.room_state_ok(p_state jsonb, p_max int) returns boolean
language sql immutable set search_path = '' as $$
  select p_state is not null
     and pg_catalog.jsonb_typeof(p_state) = 'object'
     and pg_catalog.octet_length(p_state::text) <= p_max
$$;

create or replace function private.state_has_player(p_state jsonb, p_player_id text) returns boolean
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p_state->'players') = 'array'
     and exists (select 1 from pg_catalog.jsonb_array_elements(p_state->'players') e where e->>'id' = p_player_id)
$$;

revoke all on function private.room_code_ok(text) from public;
revoke all on function private.room_state_ok(jsonb, int) from public;
revoke all on function private.state_has_player(jsonb, text) from public;

-- ── 3) UNO (Color Clash) ─────────────────────────────────────────────────────
create or replace function public.uno_room_create(p_code text, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 262144) then raise exception 'Ungültiger Spielstand'; end if;
  -- insert statt upsert: nie einen bestehenden Raum überschreiben
  insert into public.uno_rooms(code, state, updated_at) values (p_code, p_state, pg_catalog.now());
end $$;

create or replace function public.uno_room_save(p_code text, p_state jsonb)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz;
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 262144) then raise exception 'Ungültiger Spielstand'; end if;
  update public.uno_rooms set state = p_state, updated_at = pg_catalog.clock_timestamp()
  where code = p_code returning updated_at into v_at;
  if v_at is null then raise exception 'Lobby nicht gefunden'; end if;
  return v_at;
end $$;

create or replace function public.uno_room_seen(p_code text, p_player_id text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) or coalesce(pg_catalog.length(p_player_id), 0) not between 1 and 80 then return; end if;
  if not exists (select 1 from public.uno_rooms r where r.code = p_code) then return; end if;
  insert into public.uno_room_members(code, player_id, name, last_seen)
  values (p_code, p_player_id, pg_catalog.left(coalesce(p_name, ''), 18), pg_catalog.now())
  on conflict (code, player_id) do update set name = excluded.name, last_seen = excluded.last_seen;
end $$;

-- Ersetzt die alte Archiv-Fassung: Mitglied austragen. Vor dem Start wird der
-- Spieler auch aus der Lobby-Liste entfernt; ein laufendes Spiel bleibt
-- unangetastet (Zugreihenfolge), dort markieren die Clients „getrennt“.
-- Leere Räume werden gelöscht.
create or replace function public.uno_leave_room(p_code text, p_player_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_state jsonb; v_players jsonb;
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.uno_room_members where code = p_code and player_id = p_player_id;
  select state into v_state from public.uno_rooms where code = p_code for update;
  if not found then return; end if;
  if coalesce((v_state->'lobby'->>'started')::boolean, false) then
    if not exists (select 1 from public.uno_room_members m where m.code = p_code) then
      delete from public.uno_rooms where code = p_code;
    end if;
    return;
  end if;
  if pg_catalog.jsonb_typeof(v_state->'players') = 'array' then
    select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_players
    from pg_catalog.jsonb_array_elements(v_state->'players') e where e->>'id' is distinct from p_player_id;
    if pg_catalog.jsonb_array_length(v_players) = 0
       or not exists (select 1 from pg_catalog.jsonb_array_elements(v_players) e where coalesce((e->>'isBot')::boolean, false) = false) then
      delete from public.uno_rooms where code = p_code;
      return;
    end if;
    update public.uno_rooms set state = pg_catalog.jsonb_set(v_state, '{players}', v_players), updated_at = pg_catalog.clock_timestamp()
    where code = p_code;
  end if;
end $$;

-- ── 4) Turbo Rush ────────────────────────────────────────────────────────────
create or replace function public.race_lobby_create(p_code text, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 65536) then raise exception 'Ungültiger Lobby-Zustand'; end if;
  insert into public.race_lobbies(code, state) values (p_code, p_state);
end $$;

-- Optimistic Concurrency wie bisher im Client: nur schreiben, wenn updated_at
-- noch dem gelesenen Stand entspricht. Keine Zeile zurück = jemand war schneller.
create or replace function public.race_lobby_update(p_code text, p_state jsonb, p_expected timestamptz)
returns table(state jsonb, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 65536) then raise exception 'Ungültiger Lobby-Zustand'; end if;
  return query
    with u as (
      update public.race_lobbies r set state = p_state, updated_at = pg_catalog.clock_timestamp()
      where r.code = p_code and r.updated_at = p_expected
      returning r.state as s, r.updated_at as t
    )
    select u.s, u.t from u;
end $$;

create or replace function public.race_lobby_delete_if_empty(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.race_lobbies r
  where r.code = p_code
    and (pg_catalog.jsonb_typeof(r.state->'players') is distinct from 'array'
         or pg_catalog.jsonb_array_length(r.state->'players') = 0);
end $$;

create or replace function public.race_position_upsert(
  p_code text, p_player_id text, p_x double precision, p_z double precision, p_yaw double precision,
  p_speed double precision, p_lap integer, p_finished boolean, p_finish_time double precision
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  -- nur Mitglieder der Lobby; Zahlen müssen endlich und plausibel sein
  if not exists (select 1 from public.race_lobbies r where r.code = p_code and private.state_has_player(r.state, p_player_id)) then return; end if;
  if p_x is null or p_z is null or pg_catalog.abs(p_x) > 1e6 or pg_catalog.abs(p_z) > 1e6
     or p_x = 'NaN' or p_z = 'NaN' or coalesce(p_lap, 1) not between 0 and 100 then return; end if;
  insert into public.race_positions(lobby_code, player_id, x, z, yaw, speed, lap, finished, finish_time, last_seen)
  values (p_code, p_player_id, p_x, p_z, coalesce(p_yaw, 0), coalesce(p_speed, 0), coalesce(p_lap, 1),
          coalesce(p_finished, false), p_finish_time, pg_catalog.now())
  on conflict (lobby_code, player_id) do update set
    x = excluded.x, z = excluded.z, yaw = excluded.yaw, speed = excluded.speed, lap = excluded.lap,
    finished = excluded.finished, finish_time = excluded.finish_time, last_seen = excluded.last_seen;
end $$;

-- p_player_id null = alle Positionen der Lobby (Host setzt nach dem Rennen zurück)
create or replace function public.race_position_delete(p_code text, p_player_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.race_positions
  where lobby_code = p_code and (p_player_id is null or player_id = p_player_id);
end $$;

-- ── 5) Rechte ────────────────────────────────────────────────────────────────
revoke all on function public.uno_room_create(text, jsonb) from public;
revoke all on function public.uno_room_save(text, jsonb) from public;
revoke all on function public.uno_room_seen(text, text, text) from public;
revoke all on function public.uno_leave_room(text, text) from public;
revoke all on function public.race_lobby_create(text, jsonb) from public;
revoke all on function public.race_lobby_update(text, jsonb, timestamptz) from public;
revoke all on function public.race_lobby_delete_if_empty(text) from public;
revoke all on function public.race_position_upsert(text, text, double precision, double precision, double precision, double precision, integer, boolean, double precision) from public;
revoke all on function public.race_position_delete(text, text) from public;

grant execute on function public.uno_room_create(text, jsonb) to anon, authenticated;
grant execute on function public.uno_room_save(text, jsonb) to anon, authenticated;
grant execute on function public.uno_room_seen(text, text, text) to anon, authenticated;
grant execute on function public.uno_leave_room(text, text) to anon, authenticated;
grant execute on function public.race_lobby_create(text, jsonb) to anon, authenticated;
grant execute on function public.race_lobby_update(text, jsonb, timestamptz) to anon, authenticated;
grant execute on function public.race_lobby_delete_if_empty(text) to anon, authenticated;
grant execute on function public.race_position_upsert(text, text, double precision, double precision, double precision, double precision, integer, boolean, double precision) to anon, authenticated;
grant execute on function public.race_position_delete(text, text) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/86_one_in_a_million.sql
-- #############################################################################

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


-- #############################################################################
-- ## QUELLE: schema/87_chat_typing.sql
-- #############################################################################

-- =============================================================================
-- 87_chat_typing — „tippt gerade …“ und Lesebestätigungen im Freunde-Chat
-- =============================================================================
-- Lesebestätigungen nutzen das vorhandene messages.read_at (gesetzt von social_messages_mark_read).
--
-- „tippt gerade“: bewusst NICHT über den gemeinsamen Realtime-Kanal 'spioniro-social' – dort lesen alle angemeldeten
-- Clients mit, wer wem schreibt. Stattdessen ein privater Status je (Schreibender, Empfänger) mit kurzer Lebensdauer,
-- den nur der jeweilige Freund abfragen kann.
--
-- social_chat_poll ersetzt im Client die Abfrage social_messages_get im 2-s-Takt des offenen Chats und meldet dabei
-- zugleich den eigenen Tippstatus: eine Kontoprüfung (bcrypt) je Abfrage statt zwei. social_messages_get bleibt
-- unverändert bestehen (ältere Clients). Rein additiv.
-- =============================================================================

create schema if not exists private;

create table if not exists private.chat_typing (
  user_id  uuid not null,                  -- schreibt gerade
  peer_id  uuid not null,                  -- an diesen Freund
  until_at timestamptz not null,           -- gilt bis (kurz, wird beim Tippen erneuert)
  primary key (user_id, peer_id)
);
revoke all on private.chat_typing from public, anon, authenticated;

create or replace function public.social_chat_poll(
  p_username text, p_code text, p_friend_user_id uuid, p_typing boolean default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_msgs jsonb; v_peer boolean;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;

  -- eigener Status: true = tippt (6 s gültig, wird beim Weitertippen erneuert), false = fertig/abgeschickt, null = unverändert
  if p_typing is true then
    insert into private.chat_typing(user_id, peer_id, until_at) values (v_me.id, p_friend_user_id, now() + interval '6 seconds')
    on conflict (user_id, peer_id) do update set until_at = excluded.until_at;
  elsif p_typing is false then
    delete from private.chat_typing where user_id = v_me.id and peer_id = p_friend_user_id;
  end if;

  select exists (select 1 from private.chat_typing t
                 where t.user_id = p_friend_user_id and t.peer_id = v_me.id and t.until_at > now())
    into v_peer;

  -- dieselbe Auswahl wie social_messages_get (letzte 100 der 24 h), ohne zweite Kontoprüfung
  perform _social_cleanup_expired_messages();
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'sender_id', r.sender_id, 'receiver_id', r.receiver_id, 'text', r.text, 'ciphertext', r.ciphertext,
           'created_at', r.created_at, 'read_at', r.read_at) order by r.id), '[]'::jsonb) into v_msgs
  from (select m.* from messages m
        where ((m.sender_id = v_me.id and m.receiver_id = p_friend_user_id)
            or (m.sender_id = p_friend_user_id and m.receiver_id = v_me.id))
          and m.created_at > now() - interval '24 hours'
        order by m.id desc limit 100) r;

  return jsonb_build_object('messages', v_msgs, 'peer_typing', v_peer);
end $$;

revoke execute on function public.social_chat_poll(text, text, uuid, boolean) from public;
grant execute on function public.social_chat_poll(text, text, uuid, boolean) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/88_progression.sql
-- #############################################################################

-- =============================================================================
-- LEVELSYSTEM: XP, DAILY-STREAKS UND KOSMETISCHE BELOHNUNGEN (spielübergreifend)
-- =============================================================================
-- XP gibt es nur serverseitig:
--   • Daily abgeschlossen: 40 XP, einmal je Spiel und Tag (auch Sa/So). Quelle: Trigger auf den Ergebnis-Tabellen
--     der Dailies (Schätzfragen, Wordle, Sudoku, GeoGuessr, One in a Million).
--   • Neue persönliche Bestleistung auf einer öffentlichen, serverseitig nachgerechneten Bestenliste: 25 XP,
--     höchstens einmal je Bestenliste und Tag (Block Boom, 2048; weitere in private.prog_boards freischaltbar).
--     Private Bestenlisten, Freundeslisten, Räume und Lobbys geben keine Rekord-XP.
--   Doppelte Vergabe verhindert der Primärschlüssel von private.prog_events (Konto, Art, Bezug).
-- Streak: zählt Werktage (Mo–Fr, Europe/Berlin; Feiertage sind normale Werktage) mit mindestens einer Daily.
--   Sie verfällt, wenn seit der letzten Werktags-Daily mehr als 48 Stunden Werktagszeit vergangen sind –
--   Samstag und Sonntag zählen dabei nicht mit (Fr 20 Uhr gespielt → Frist bis Di 20 Uhr).
-- Belohnungen (private.prog_rewards) werden freigeschaltet über: Level, beste Streak, Minigolf-Runden,
--   Billard-Partien und One-in-a-Million-Partien. Freigeschaltetes steht in private.prog_unlocks (bleibt für immer).
-- Minigolf-Runden zählen nur online mit mindestens 2 Konten, alle Bahnen gespielt, Mindestdauer, ≤ 30 je Tag
--   (minigolf_round_start/finish). Billard-Partien zählen, wenn eine Online-Partie regulär mit der Acht endet
--   (nicht durch Verlassen) und mindestens 8 Stöße hatte.
-- Alle Trigger fangen eigene Fehler ab: Ein Fehler im Levelsystem verhindert nie das Speichern eines Spiels.
-- Clients: progress_me, progress_profile, progress_equip, minigolf_round_start, minigolf_round_finish.

create schema if not exists private;

-- ── Tabellen ─────────────────────────────────────────────────────────────────
create table if not exists private.prog_players (
  account_id  uuid primary key references public.accounts(id) on delete cascade,
  xp          integer not null default 0 check (xp >= 0),
  streak      integer not null default 0 check (streak >= 0),
  streak_best integer not null default 0 check (streak_best >= 0),
  streak_day  date,                 -- letzter Werktag, der für die Streak gezählt hat
  streak_at   timestamptz,          -- Zeitpunkt der letzten Werktags-Daily (Beginn der 48-h-Frist)
  counters    jsonb not null default '{}'::jsonb,   -- minigolf_rounds, billiard_games
  equipped    jsonb not null default '{}'::jsonb,   -- {frame, trail, cue}: Schlüssel aus prog_unlocks
  updated_at  timestamptz not null default now()
);

create table if not exists private.prog_events (
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z_:]{3,40}$'),   -- daily · record · count:<zähler>
  ref        text not null check (char_length(ref) between 1 and 120),
  xp         integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (account_id, kind, ref)
);
create index if not exists prog_events_recent_idx on private.prog_events (account_id, created_at desc);

create table if not exists private.prog_rewards (
  key       text primary key check (key ~ '^(ball|trail|cue|frame)\.[a-z0-9_]{2,30}$'),
  kind      text not null check (kind in ('ball', 'trail', 'cue', 'frame')),
  track     text not null check (track in ('level', 'streak_best', 'minigolf_rounds', 'billiard_games', 'oiam_games')),
  threshold integer not null check (threshold >= 1),
  label     text not null check (char_length(label) between 2 and 40),
  active    boolean not null default true
);

create table if not exists private.prog_unlocks (
  account_id  uuid not null references public.accounts(id) on delete cascade,
  reward_key  text not null references private.prog_rewards(key) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (account_id, reward_key)
);

-- Was ein Konto besitzt: Freigeschaltetes – Admins (Rolle dev) zusätzlich automatisch jede aktive Belohnung.
-- Nicht gespeichert: ohne Admin-Rolle fällt das sofort wieder weg. Nur zum Lesen; vergeben wird in prog_unlocks.
create or replace view private.prog_owned as
  select u.account_id, u.reward_key, u.unlocked_at from private.prog_unlocks u
  union all
  select a.id, r.key, null::timestamptz
  from public.accounts a cross join private.prog_rewards r
  where a.role = 'dev' and r.active
    and not exists (select 1 from private.prog_unlocks u where u.account_id = a.id and u.reward_key = r.key);
revoke all on private.prog_owned from public;
do $$ begin
  revoke all on private.prog_owned from anon, authenticated;
exception when undefined_object then null; end $$;

-- Öffentliche Bestenlisten, die Rekord-XP geben (nur serverseitig nachgerechnete, für alle offene Listen)
create table if not exists private.prog_boards (
  board   text primary key,
  label   text not null,
  enabled boolean not null default false
);

-- Minigolf: wer hat welche Online-Runde begonnen/beendet
create table if not exists private.prog_mg_rounds (
  match_key   text not null check (match_key ~ '^[A-Za-z0-9:_-]{6,80}$'),
  account_id  uuid not null references public.accounts(id) on delete cascade,
  holes       smallint not null check (holes in (3, 6, 9, 18)),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  counted     boolean not null default false,
  primary key (match_key, account_id)
);
create index if not exists prog_mg_rounds_account_idx on private.prog_mg_rounds (account_id, started_at desc);

alter table private.prog_players enable row level security;
alter table private.prog_events enable row level security;
alter table private.prog_rewards enable row level security;
alter table private.prog_unlocks enable row level security;
alter table private.prog_boards enable row level security;
alter table private.prog_mg_rounds enable row level security;
revoke all on private.prog_players, private.prog_events, private.prog_rewards, private.prog_unlocks,
  private.prog_boards, private.prog_mg_rounds from public;
do $$ begin
  revoke all on private.prog_players, private.prog_events, private.prog_rewards, private.prog_unlocks,
    private.prog_boards, private.prog_mg_rounds from anon, authenticated;
exception when undefined_object then null; end $$;

-- ── Katalog ──────────────────────────────────────────────────────────────────
-- Bälle: Schlüssel = id in games/minigolf/js/render/ballskins.js. Die acht einfarbigen Bälle hat jeder von Anfang an.
insert into private.prog_rewards(key, kind, track, threshold, label) values
  ('ball.stripes',  'ball',  'minigolf_rounds',   1, 'Streifen'),
  ('ball.dots',     'ball',  'minigolf_rounds',   3, 'Punkte'),
  ('ball.check',    'ball',  'minigolf_rounds',   5, 'Zielflagge'),
  ('ball.tennis',   'ball',  'minigolf_rounds',  10, 'Tennisball'),
  ('ball.bands',    'ball',  'minigolf_rounds',  15, 'Bänder'),
  ('ball.melon',    'ball',  'minigolf_rounds',  20, 'Wassermelone'),
  ('ball.eight',    'ball',  'minigolf_rounds',  25, 'Billard 8'),
  ('ball.swirl',    'ball',  'minigolf_rounds',  30, 'Wirbel'),
  ('ball.lava',     'ball',  'minigolf_rounds',  40, 'Lava'),
  ('ball.galaxy',   'ball',  'minigolf_rounds',  50, 'Galaxie'),
  ('ball.disco',    'ball',  'minigolf_rounds',  75, 'Discokugel'),
  ('ball.rainbow',  'ball',  'minigolf_rounds', 100, 'Regenbogen'),
  ('ball.mint',     'ball',  'level',             2, 'Minze'),
  ('ball.smiley',   'ball',  'level',             4, 'Smiley'),
  ('ball.ladybug',  'ball',  'level',             8, 'Marienkäfer'),
  ('ball.candy',    'ball',  'level',            12, 'Zuckerstange'),
  ('ball.earth',    'ball',  'level',            20, 'Erdball'),
  ('trail.spark',   'trail', 'level',             5, 'Funkenflug'),
  ('trail.rainbow', 'trail', 'level',            15, 'Regenbogenspur'),
  ('trail.stardust','trail', 'level',            30, 'Sternenstaub'),
  ('cue.wood',      'cue',   'billiard_games',   10, 'Edelholz-Queue'),
  ('cue.neon',      'cue',   'billiard_games',   25, 'Neon-Queue'),
  ('cue.gold',      'cue',   'billiard_games',   50, 'Gold-Queue'),
  ('frame.bronze',  'frame', 'streak_best',       5, 'Bronze-Rahmen'),
  ('frame.silver',  'frame', 'streak_best',      20, 'Silber-Rahmen'),
  ('frame.gold',    'frame', 'streak_best',      50, 'Gold-Rahmen'),
  ('frame.rare',    'frame', 'oiam_games',       10, 'Selten-Rahmen'),
  ('frame.rarity',  'frame', 'oiam_games',       25, 'Raritäten-Rahmen'),
  ('frame.million', 'frame', 'oiam_games',       50, 'Eins-zu-einer-Million-Rahmen')
on conflict (key) do update set kind = excluded.kind, track = excluded.track, threshold = excluded.threshold, label = excluded.label;

insert into private.prog_boards(board, label, enabled) values
  ('blockboom', 'Block Boom', true),
  ('g2048', '2048', true),
  ('solitaire', 'Solitär', false),       -- noch „in Bearbeitung“
  ('rush', 'Spioniro Rush', false),       -- Beta (DevArena)
  ('minesweeper', 'Minesweeper', false)  -- Beta
on conflict (board) do update set label = excluded.label;

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
-- XP für den Aufstieg von Level L nach L+1: 100 + 25·(L−1). Level 5 ≈ 550 XP, 15 ≈ 3.675 XP, 30 ≈ 13.050 XP.
create or replace function private.prog_level(p_xp integer, out level integer, out xp_from integer, out xp_to integer)
language plpgsql immutable set search_path = '' as $$
declare step integer;
begin
  level := 1; xp_from := 0; step := 100;
  while p_xp >= xp_from + step and level < 500 loop
    xp_from := xp_from + step; level := level + 1; step := 100 + 25 * (level - 1);
  end loop;
  xp_to := xp_from + step;
end $$;

-- Sekunden Werktagszeit (Mo–Fr, Europe/Berlin) zwischen a und b
create or replace function private.prog_weekday_secs(a timestamptz, b timestamptz) returns double precision
language plpgsql stable set search_path = '' as $$
declare d date; d_end date; ds timestamptz; de timestamptz; lo timestamptz; hi timestamptz; s double precision := 0;
begin
  if a is null or b is null or b <= a then return 0; end if;
  d := (a at time zone 'Europe/Berlin')::date;
  d_end := (b at time zone 'Europe/Berlin')::date;
  if d_end - d > 21 then return 1e9; end if;
  while d <= d_end loop
    if extract(isodow from d) < 6 then
      ds := d::timestamp at time zone 'Europe/Berlin';
      de := (d + 1)::timestamp at time zone 'Europe/Berlin';
      lo := greatest(a, ds); hi := least(b, de);
      if hi > lo then s := s + extract(epoch from hi - lo); end if;
    end if;
    d := d + 1;
  end loop;
  return s;
end $$;

-- Zeitpunkt, an dem nach a genau p_secs Sekunden Werktagszeit vergangen sind (Ende der Streak-Frist)
create or replace function private.prog_weekday_deadline(a timestamptz, p_secs double precision default 172800)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare d date; ds timestamptz; de timestamptz; lo timestamptz; avail double precision; rem double precision := p_secs; i integer := 0;
begin
  if a is null then return null; end if;
  d := (a at time zone 'Europe/Berlin')::date;
  while i < 30 loop
    ds := d::timestamp at time zone 'Europe/Berlin';
    de := (d + 1)::timestamp at time zone 'Europe/Berlin';
    if extract(isodow from d) < 6 then
      lo := greatest(a, ds);
      avail := greatest(0, extract(epoch from de - lo));
      if avail >= rem then return lo + rem * interval '1 second'; end if;
      rem := rem - avail;
    end if;
    d := d + 1; i := i + 1;
  end loop;
  return null;
end $$;

create or replace function private.prog_streak_now(p private.prog_players) returns integer
language sql stable set search_path = '' as $$
  select case when p.streak_at is null or private.prog_weekday_secs(p.streak_at, now()) > 172800 then 0 else p.streak end
$$;

create or replace function private.prog_ensure(p_account uuid) returns void
language sql security definer set search_path = '' as $$
  insert into private.prog_players(account_id) values (p_account) on conflict do nothing
$$;

-- Stand je Spur (für Freischaltungen und Fortschrittsanzeige)
create or replace function private.prog_track_values(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p private.prog_players; v_oiam integer := 0;
begin
  select * into p from private.prog_players where account_id = p_account;
  begin
    select coalesce(games, 0) into v_oiam from private.oiam_players where account_id = p_account;
  exception when undefined_table then v_oiam := 0;
  end;
  return jsonb_build_object(
    'level', (private.prog_level(coalesce(p.xp, 0))).level,
    'streak_best', coalesce(p.streak_best, 0),
    'minigolf_rounds', coalesce((p.counters->>'minigolf_rounds')::integer, 0),
    'billiard_games', coalesce((p.counters->>'billiard_games')::integer, 0),
    'oiam_games', coalesce(v_oiam, 0));
end $$;

-- Alles freischalten, was erreicht ist. → Anzahl neuer Freischaltungen
create or replace function private.prog_grant(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v jsonb; n integer;
begin
  if p_account is null then return 0; end if;
  v := private.prog_track_values(p_account);
  insert into private.prog_unlocks(account_id, reward_key)
  select p_account, r.key from private.prog_rewards r
  where r.active and coalesce((v->>r.track)::integer, 0) >= r.threshold
  on conflict do nothing;
  get diagnostics n = row_count;
  -- Rahmen automatisch tragen, solange das Konto nie selbst gewählt hat („Kein Rahmen“ speichert frame = '' und zählt als Wahl)
  update private.prog_players p set equipped = jsonb_set(p.equipped, '{frame}', to_jsonb(best.key)), updated_at = now()
  from (select r.key from private.prog_unlocks u join private.prog_rewards r on r.key = u.reward_key
        where u.account_id = p_account and r.kind = 'frame' order by u.unlocked_at desc, r.threshold desc limit 1) best
  where p.account_id = p_account and not (p.equipped ? 'frame');
  return n;
end $$;

-- Daily abgeschlossen (einmal je Spiel und Tag): XP + Streak
-- p_now nur für Tests (sonst now())
drop function if exists private.prog_daily(uuid, text, date);
create or replace function private.prog_daily(p_account uuid, p_game text, p_day date, p_now timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz := coalesce(p_now, now()); v_today date := (coalesce(p_now, now()) at time zone 'Europe/Berlin')::date; p private.prog_players;
begin
  if p_account is null or p_game is null then return; end if;
  insert into private.prog_events(account_id, kind, ref, xp)
  values (p_account, 'daily', p_game || ':' || coalesce(p_day, v_today)::text, 40)
  on conflict do nothing;
  if not found then return; end if;
  perform private.prog_ensure(p_account);
  select * into p from private.prog_players where account_id = p_account for update;
  p.xp := p.xp + 40;
  if extract(isodow from v_today) < 6 then
    if p.streak_day is distinct from v_today then
      if p.streak_at is not null and p.streak > 0 and private.prog_weekday_secs(p.streak_at, v_now) <= 172800 then
        p.streak := p.streak + 1;
      else
        p.streak := 1;
      end if;
      p.streak_day := v_today;
    end if;
    p.streak_at := v_now;                       -- Frist läuft ab der letzten Werktags-Daily
    p.streak_best := greatest(p.streak_best, p.streak);
  end if;
  update private.prog_players set xp = p.xp, streak = p.streak, streak_best = p.streak_best,
    streak_day = p.streak_day, streak_at = p.streak_at, updated_at = v_now
  where account_id = p_account;
  perform private.prog_grant(p_account);
end $$;

-- Neue persönliche Bestleistung auf einer freigeschalteten öffentlichen Bestenliste (höchstens 1× je Liste und Tag)
create or replace function private.prog_record(p_account uuid, p_board text, p_old numeric, p_new numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_banned boolean;
begin
  if p_account is null or p_new is null or p_new <= coalesce(p_old, 0) then return; end if;
  if not exists (select 1 from private.prog_boards b where b.board = p_board and b.enabled) then return; end if;
  select coalesce(a.ban_leaderboard, false) or coalesce(a.locked, false) into v_banned from public.accounts a where a.id = p_account;
  if coalesce(v_banned, true) then return; end if;
  insert into private.prog_events(account_id, kind, ref, xp)
  values (p_account, 'record', p_board || ':' || (now() at time zone 'Europe/Berlin')::date::text, 25)
  on conflict do nothing;
  if not found then return; end if;
  perform private.prog_ensure(p_account);
  update private.prog_players set xp = xp + 25, updated_at = now() where account_id = p_account;
  perform private.prog_grant(p_account);
end $$;

-- Zähler (Minigolf-Runden, Billard-Partien) um 1 erhöhen – je Bezug (Partie) nur einmal
create or replace function private.prog_count(p_account uuid, p_counter text, p_ref text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_account is null then return false; end if;
  insert into private.prog_events(account_id, kind, ref) values (p_account, 'count:' || p_counter, p_ref) on conflict do nothing;
  if not found then return false; end if;
  perform private.prog_ensure(p_account);
  update private.prog_players
    set counters = jsonb_set(counters, array[p_counter], to_jsonb(coalesce((counters->>p_counter)::integer, 0) + 1)), updated_at = now()
  where account_id = p_account;
  perform private.prog_grant(p_account);
  return true;
end $$;

-- Ausgerüstete Gegenstände, die (noch) freigeschaltet sind
create or replace function private.prog_equipped(p_account uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from private.prog_players p, jsonb_each_text(p.equipped) e
  where p.account_id = p_account
    and exists (select 1 from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                where u.account_id = p_account and u.reward_key = e.value and r.kind = e.key)
$$;

-- Öffentlicher Teil (für das eigene und fremde Profile)
create or replace function private.prog_public_json(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p private.prog_players; lv record;
begin
  select * into p from private.prog_players where account_id = p_account;
  select * into lv from private.prog_level(coalesce(p.xp, 0));
  return jsonb_build_object(
    'level', lv.level, 'xp', coalesce(p.xp, 0), 'xp_from', lv.xp_from, 'xp_to', lv.xp_to,
    'streak', case when p.account_id is null then 0 else private.prog_streak_now(p) end,
    'streak_best', coalesce(p.streak_best, 0),
    'frame', private.prog_equipped(p_account)->>'frame');
end $$;

-- Eigener Stand: Freischaltungen, Ausrüstung und Fortschritt zur nächsten Belohnung je Spur.
-- Noch nicht freigeschaltete Bälle werden nicht verraten (nur „noch N Runden“ bzw. „ab Level N“).
create or replace function private.prog_self_json(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p private.prog_players; v jsonb; base jsonb; today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select * into p from private.prog_players where account_id = p_account;
  v := private.prog_track_values(p_account);
  base := private.prog_public_json(p_account);
  return base || jsonb_build_object(
    'streak_until', case when (base->>'streak')::integer > 0 then private.prog_weekday_deadline(p.streak_at) end,
    'streak_today', p.streak_day = today,
    'weekend', extract(isodow from today) >= 6,
    'dailies_today', coalesce((select jsonb_agg(split_part(e.ref, ':', 1) order by e.created_at) from private.prog_events e
                               where e.account_id = p_account and e.kind = 'daily' and e.ref like '%:' || today::text), '[]'::jsonb),
    'counters', v,
    'equipped', private.prog_equipped(p_account),
    'unlocks', coalesce((select jsonb_agg(jsonb_build_object('key', r.key, 'kind', r.kind, 'label', r.label, 'at', u.unlocked_at)
                                          order by r.kind, r.threshold)
                         from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                         where u.account_id = p_account), '[]'::jsonb),
    'next', coalesce((select jsonb_agg(x order by x->>'kind', x->>'track') from (
        select jsonb_build_object('kind', r.kind, 'track', r.track, 'value', coalesce((v->>r.track)::integer, 0),
                 'threshold', r.threshold, 'label', case when r.kind = 'ball' then null else r.label end,
                 'prev', coalesce((select max(r2.threshold) from private.prog_rewards r2
                                   where r2.active and r2.kind = r.kind and r2.track = r.track and r2.threshold < r.threshold), 0)) x
        from (select distinct on (r.kind, r.track) r.* from private.prog_rewards r
              where r.active and not exists (select 1 from private.prog_owned u where u.account_id = p_account and u.reward_key = r.key)
              order by r.kind, r.track, r.threshold) r) s), '[]'::jsonb),
    -- Alle Belohnungen je Spur der Reihe nach (für die Battle-Pass-Ansicht). Gesperrte Bälle ohne Name und Schlüssel.
    'catalog', coalesce((select jsonb_agg(jsonb_build_object(
          'track', r.track, 'threshold', r.threshold, 'kind', r.kind, 'unlocked', u.reward_key is not null,
          'key', case when r.kind = 'ball' and u.reward_key is null then null else r.key end,
          'label', case when r.kind = 'ball' and u.reward_key is null then null else r.label end)
        order by r.track, r.threshold, r.kind)
      from private.prog_rewards r
      left join private.prog_owned u on u.account_id = p_account and u.reward_key = r.key
      where r.active), '[]'::jsonb));
end $$;

-- ── Trigger auf den Spiel-Tabellen ───────────────────────────────────────────
create or replace function private.prog_trg_daily() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_account uuid; v_day date;
begin
  begin
    if TG_TABLE_NAME = 'estimation_daily_answers' then v_account := new.account_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'wordle_daily_results' then v_account := new.user_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'sudoku_daily_results' then v_account := new.user_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'geo_games' then v_account := new.user_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'oiam_runs' then v_account := new.account_id; v_day := new.day;
    end if;
    perform private.prog_daily(v_account, TG_ARGV[0], v_day);
  exception when others then
    raise warning 'Levelsystem (Daily %): %', TG_ARGV[0], sqlerrm;
  end;
  return null;
end $$;

create or replace function private.prog_trg_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old integer := 0;
begin
  begin
    if TG_OP = 'UPDATE' then v_old := old.best_score; end if;
    perform private.prog_record(new.user_id, TG_ARGV[0], v_old, new.best_score);
  exception when others then
    raise warning 'Levelsystem (Rekord %): %', TG_ARGV[0], sqlerrm;
  end;
  return null;
end $$;

create or replace function private.prog_trg_oiam_players() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.prog_ensure(new.account_id);
    perform private.prog_grant(new.account_id);
  exception when others then
    raise warning 'Levelsystem (One in a Million): %', sqlerrm;
  end;
  return null;
end $$;

-- Billard: Online-Partie regulär beendet (Acht gefallen, nicht verlassen, ≥ 8 Stöße) → beide Konten +1
create or replace function private.prog_trg_billiard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  begin
    if coalesce(new.state->'last'->>'code', '') <> 'left' and coalesce((new.state->>'shotNo')::integer, 0) >= 8 then
      for m in select account_id from public.billiard_members where room_id = new.id loop
        perform private.prog_count(m.account_id, 'billiard_games', new.id::text || ':' || coalesce(new.state->>'round', '0'));
      end loop;
    end if;
  exception when others then
    raise warning 'Levelsystem (Billard): %', sqlerrm;
  end;
  return null;
end $$;

do $$
begin
  if to_regclass('public.estimation_daily_answers') is not null then
    drop trigger if exists prog_daily on public.estimation_daily_answers;
    create trigger prog_daily after insert on public.estimation_daily_answers
      for each row when (new.slot = 3 and new.account_id is not null) execute function private.prog_trg_daily('estimation');
  end if;
  if to_regclass('public.wordle_daily_results') is not null then
    drop trigger if exists prog_daily on public.wordle_daily_results;
    create trigger prog_daily after insert on public.wordle_daily_results
      for each row execute function private.prog_trg_daily('wordle');
  end if;
  if to_regclass('public.sudoku_daily_results') is not null then
    drop trigger if exists prog_daily on public.sudoku_daily_results;
    create trigger prog_daily after insert on public.sudoku_daily_results
      for each row execute function private.prog_trg_daily('sudoku');
  end if;
  if to_regclass('public.geo_games') is not null then
    drop trigger if exists prog_daily on public.geo_games;
    create trigger prog_daily after update on public.geo_games
      for each row when (new.mode = 'daily' and new.status = 'finished' and old.status is distinct from 'finished')
      execute function private.prog_trg_daily('geo');
  end if;
  if to_regclass('private.oiam_runs') is not null then
    drop trigger if exists prog_daily on private.oiam_runs;
    create trigger prog_daily after update on private.oiam_runs
      for each row when (new.mode = 'daily' and new.status = 'done' and old.status is distinct from 'done' and new.account_id is not null)
      execute function private.prog_trg_daily('oiam');
  end if;
  if to_regclass('private.oiam_players') is not null then
    drop trigger if exists prog_unlocks on private.oiam_players;
    create trigger prog_unlocks after insert or update of games on private.oiam_players
      for each row execute function private.prog_trg_oiam_players();
  end if;
  if to_regclass('public.blockboom_players') is not null then
    drop trigger if exists prog_record on public.blockboom_players;
    create trigger prog_record after insert or update of best_score on public.blockboom_players
      for each row when (new.best_score > 0) execute function private.prog_trg_record('blockboom');
  end if;
  if to_regclass('public.g2048_players') is not null then
    drop trigger if exists prog_record on public.g2048_players;
    create trigger prog_record after insert or update of best_score on public.g2048_players
      for each row when (new.best_score > 0) execute function private.prog_trg_record('g2048');
  end if;
  if to_regclass('public.billiard_rooms') is not null then
    drop trigger if exists prog_billiard on public.billiard_rooms;
    create trigger prog_billiard after update on public.billiard_rooms
      for each row when (old.state->>'phase' = 'playing' and new.state->>'phase' = 'over')
      execute function private.prog_trg_billiard();
  end if;
end $$;

-- ── RPCs ─────────────────────────────────────────────────────────────────────
create or replace function public.progress_me(p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  perform private.prog_ensure(me.id);
  perform private.prog_grant(me.id);          -- z. B. One-in-a-Million-Partien von vor dem Levelsystem
  return private.prog_self_json(me.id);
end $$;

-- Fremdes Profil: gleiche Sichtbarkeit wie social_profile_get
create or replace function public.progress_profile(p_username text, p_code text, p_target_user_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; t public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  select * into t from public.accounts where id = coalesce(p_target_user_id, me.id);
  if not found then raise exception 'profile not found'; end if;
  if t.id <> me.id and (t.show_profile = 'NOBODY' or (t.show_profile = 'FRIENDS' and not public._social_are_friends(me.id, t.id))) then
    raise exception 'profile is private';
  end if;
  return private.prog_public_json(t.id) || jsonb_build_object('user_id', t.id);
end $$;

-- Rahmen, Ballspur oder Queue ausrüsten (p_key leer = keiner). Nur Freigeschaltetes.
create or replace function public.progress_equip(p_username text, p_code text, p_slot text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; v_key text := nullif(btrim(coalesce(p_key, '')), '');
begin
  me := public._social_require_account(p_username, p_code);
  if p_slot not in ('frame', 'trail', 'cue') then raise exception 'Unbekannter Platz'; end if;
  perform private.prog_ensure(me.id);
  if v_key is not null and not exists (select 1 from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                                       where u.account_id = me.id and u.reward_key = v_key and r.kind = p_slot) then
    raise exception 'Noch nicht freigeschaltet';
  end if;
  update private.prog_players
    -- „Kein Rahmen“ bleibt als Wahl gespeichert (frame = ''), damit neue Rahmen nicht automatisch angelegt werden
    set equipped = case when v_key is not null then jsonb_set(equipped, array[p_slot], to_jsonb(v_key))
                        when p_slot = 'frame' then jsonb_set(equipped, '{frame}', '""'::jsonb)
                        else equipped - p_slot end,
        updated_at = now()
  where account_id = me.id;
  return private.prog_self_json(me.id);
end $$;

-- Getragene Profilrahmen vieler Konten auf einmal (Lobbys, Bestenlisten, Freundesliste). Rein kosmetisch und ohne
-- Anmeldung abrufbar; höchstens 100 IDs je Aufruf; nur Rahmen, die das Konto wirklich freigeschaltet hat. → {"<uuid>": "frame.gold", …}
create or replace function public.progress_frames(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.account_id::text, p.equipped->>'frame'), '{}'::jsonb)
  from private.prog_players p
  where p.account_id = any((coalesce(p_ids, '{}'::uuid[]))[1:100])
    and p.equipped ? 'frame'
    and exists (select 1 from private.prog_owned u where u.account_id = p.account_id and u.reward_key = p.equipped->>'frame')
$$;

-- Minigolf: Online-Runde begonnen (jedes Konto meldet sich selbst; der erste Start zählt)
-- p_info (optional): Seed, Einstellungen, Spieler der Runde → Lobby-Archiv der Admin-Konsole (89_admin_konsole.sql)
drop function if exists public.minigolf_round_start(text, text, text, integer);
create or replace function public.minigolf_round_start(p_username text, p_code text, p_match text, p_holes integer, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  if p_match is null or p_match !~ '^[A-Za-z0-9:_-]{6,80}$' then raise exception 'Ungültige Runde'; end if;
  if p_holes is null or p_holes not in (3, 6, 9, 18) then raise exception 'Ungültige Bahnanzahl'; end if;
  if (select count(*) from private.prog_mg_rounds r where r.account_id = me.id and r.started_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('ok', false, 'reason', 'rate');
  end if;
  insert into private.prog_mg_rounds(match_key, account_id, holes) values (p_match, me.id, p_holes) on conflict do nothing;
  begin
    if to_regprocedure('private.lobby_archive_put(text,text,text,jsonb,jsonb)') is not null and pg_column_size(coalesce(p_info, '{}'::jsonb)) < 20000 then
      perform private.lobby_archive_put('minigolf', p_match, split_part(p_match, ':', 1),
        jsonb_build_object('state', jsonb_build_object('phase', 'playing', 'holes', p_holes) || coalesce(p_info, '{}'::jsonb)),
        coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.display_name) order by r.started_at)
                  from private.prog_mg_rounds r join public.accounts a on a.id = r.account_id where r.match_key = p_match), '[]'::jsonb));
    end if;
  exception when others then raise warning 'Lobby-Archiv (Minigolf): %', sqlerrm;
  end;
  return jsonb_build_object('ok', true);
end $$;

-- Minigolf: Runde regulär beendet. Zählt nur, wenn ≥ 2 Konten dieselbe Runde begonnen haben, die Mindestdauer
-- (15 s je Bahn) erreicht ist und heute noch keine 30 Runden gezählt wurden. → {counted, reason, progress}
create or replace function public.minigolf_round_finish(p_username text, p_code text, p_match text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r private.prog_mg_rounds; v_others integer; v_today integer; v_reason text := null;
begin
  me := public._social_require_account(p_username, p_code);
  select * into r from private.prog_mg_rounds where match_key = p_match and account_id = me.id for update;
  if not found then v_reason := 'not_started';
  elsif r.finished_at is not null then v_reason := case when r.counted then 'already' else 'done' end;
  else
    update private.prog_mg_rounds set finished_at = now() where match_key = r.match_key and account_id = me.id;
    select count(*) into v_others from private.prog_mg_rounds o
      where o.match_key = r.match_key and o.account_id <> me.id and abs(extract(epoch from o.started_at - r.started_at)) < 300;
    select count(*) into v_today from private.prog_mg_rounds o
      where o.account_id = me.id and o.counted and o.finished_at >= (date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin');
    if v_others < 1 then v_reason := 'solo';
    elsif now() - r.started_at < r.holes * interval '15 seconds' then v_reason := 'too_fast';
    elsif v_today >= 30 then v_reason := 'daily_limit';
    else
      update private.prog_mg_rounds set counted = true where match_key = r.match_key and account_id = me.id;
      perform private.prog_count(me.id, 'minigolf_rounds', r.match_key);
    end if;
  end if;
  return jsonb_build_object('counted', v_reason is null, 'reason', v_reason, 'progress', private.prog_self_json(me.id));
end $$;

-- Aufräumen: Minigolf-Startmeldungen älter als 30 Tage
create or replace function private.prog_cleanup() returns void
language sql security definer set search_path = '' as $$
  delete from private.prog_mg_rounds where started_at < now() - interval '30 days'
$$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function private.prog_level(integer), private.prog_weekday_secs(timestamptz, timestamptz),
  private.prog_weekday_deadline(timestamptz, double precision), private.prog_streak_now(private.prog_players),
  private.prog_ensure(uuid), private.prog_track_values(uuid), private.prog_grant(uuid), private.prog_daily(uuid, text, date, timestamptz),
  private.prog_record(uuid, text, numeric, numeric), private.prog_count(uuid, text, text), private.prog_equipped(uuid),
  private.prog_public_json(uuid), private.prog_self_json(uuid), private.prog_cleanup() from public;
revoke execute on function public.progress_frames(uuid[]) from public;
grant execute on function public.progress_frames(uuid[]) to anon, authenticated;
revoke execute on function public.progress_me(text, text), public.progress_profile(text, text, uuid),
  public.progress_equip(text, text, text, text), public.minigolf_round_start(text, text, text, integer, jsonb),
  public.minigolf_round_finish(text, text, text) from public;
grant execute on function public.progress_me(text, text), public.progress_profile(text, text, uuid),
  public.progress_equip(text, text, text, text), public.minigolf_round_start(text, text, text, integer, jsonb),
  public.minigolf_round_finish(text, text, text) to anon, authenticated;


-- #############################################################################
-- ## QUELLE: schema/89_admin_konsole.sql
-- #############################################################################

-- =============================================================================
-- ADMIN-KONSOLE v2: Aktivität wie bei GitHub, Lobby-Archiv, Konten löschen, Secret-Codes für Ball-Skins/Profilbilder
-- =============================================================================
-- 1. Aktivität: private.account_activity_daily speichert je Konto und Berliner Tag die Online-Sekunden je Stunde
--    (int[24]). Gefüllt aus dem Heartbeat (accounts.last_seen_at, Lücken bis 5 Minuten zählen als online), 400 Tage.
--    Einmaliger Nachtrag aus private.account_activity (letzte 30 Tage), nur wenn die Tabelle noch leer ist.
-- 2. Lobby-Archiv: private.lobby_archive hält von jeder Lobby aller Raum-Tabellen den letzten Stand (ohne Tokens/
--    Geheimnisse) und die Mitglieder, 30 Tage lang. Trigger auf den Raum-Tabellen (höchstens alle 15 s je Raum oder bei
--    Phasenwechsel), Löschen eines Raums setzt closed_at. Minigolf meldet sich über minigolf_round_start (88).
-- 3. admin_console_delete_account: Konto endgültig löschen (Benutzername zur Bestätigung, keine Dev-Konten, Protokoll).
-- 4. Secret-Codes mit Bild: private.reward_images (PNG/WebP, max. 96 KB), admin_console_create_reward_code für
--    'ball_skin' (Farben, Muster, optional Bild als Aufdruck) und 'avatar' (eigenes Profilbild).
--    Spieler: reward_images_get (öffentlich, Aufdrucke/Profilbilder sieht jeder), account_reward_avatar_use.
-- Alle Admin-RPCs prüfen die Admin-Sitzung (private.admin_console_actor); Schnellansicht: Dev-Code (account_admin_*).

create schema if not exists private;

-- ── 1. Aktivität je Tag und Stunde ───────────────────────────────────────────
create table if not exists private.account_activity_daily (
  account_id uuid not null references public.accounts(id) on delete cascade,
  day        date not null,
  secs       integer[] not null default array_fill(0, array[24]),
  primary key (account_id, day)
);
create index if not exists account_activity_daily_day_idx on private.account_activity_daily(day);
alter table private.account_activity_daily enable row level security;
revoke all on private.account_activity_daily from public;
do $$ begin revoke all on private.account_activity_daily from anon, authenticated; exception when undefined_object then null; end $$;

-- Sekunden zwischen p_from und p_to auf Berliner Tage/Stunden verteilen
create or replace function private.activity_add(p_account uuid, p_from timestamptz, p_to timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := p_from; loc timestamp; d date; h integer; nxt timestamptz; s integer;
begin
  if p_account is null or p_from is null or p_to is null or p_to <= p_from then return; end if;
  while t < p_to loop
    loc := t at time zone 'Europe/Berlin';
    d := loc::date; h := extract(hour from loc)::integer;
    nxt := least(p_to, (date_trunc('hour', loc) + interval '1 hour') at time zone 'Europe/Berlin');
    if nxt <= t then nxt := least(p_to, t + interval '1 hour'); end if;   -- Zeitumstellung
    s := greatest(0, round(extract(epoch from nxt - t)))::integer;
    insert into private.account_activity_daily(account_id, day) values (p_account, d) on conflict do nothing;
    update private.account_activity_daily set secs[h + 1] = least(3600, secs[h + 1] + s) where account_id = p_account and day = d;
    t := nxt;
  end loop;
end $$;

-- Heartbeat-Trigger (aus 67_admin_account_activity.sql) + Tages-/Stundenzähler
create or replace function private.track_account_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_game text;
begin
  if new.last_seen_at is null or new.last_seen_at is not distinct from old.last_seen_at then return new; end if;
  select p.game_id into v_game from public.presence_sessions p
    where p.user_id = new.id and p.last_seen_at > new.last_seen_at - interval '90 seconds'
    order by p.last_seen_at desc limit 1;
  select h.id into v_id from private.account_activity h
    where h.account_id = new.id and h.last_seen_at >= new.last_seen_at - interval '5 minutes'
    order by h.last_seen_at desc limit 1;
  if v_id is null then
    insert into private.account_activity(account_id, started_at, last_seen_at, last_game_id)
      values (new.id, new.last_seen_at, new.last_seen_at, v_game);
  else
    update private.account_activity set last_seen_at = greatest(last_seen_at, new.last_seen_at),
      last_game_id = coalesce(v_game, last_game_id) where id = v_id;
  end if;
  delete from private.account_activity where account_id = new.id and last_seen_at < now() - interval '30 days';
  -- Zähler: Lücken bis 5 Minuten gelten als durchgehend online
  begin
    if old.last_seen_at is not null and new.last_seen_at > old.last_seen_at
       and new.last_seen_at - old.last_seen_at <= interval '5 minutes' then
      perform private.activity_add(new.id, old.last_seen_at, new.last_seen_at);
    end if;
    if random() < 0.002 then delete from private.account_activity_daily where day < current_date - 400; end if;
  exception when others then raise warning 'Aktivitätszähler: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke execute on function private.track_account_activity() from public, anon, authenticated;

-- Einmaliger Nachtrag aus den Aktivitätsphasen der letzten 30 Tage
do $$
declare r record;
begin
  if to_regclass('private.account_activity') is null or exists (select 1 from private.account_activity_daily) then return; end if;
  for r in select account_id, started_at, last_seen_at from private.account_activity loop
    perform private.activity_add(r.account_id, r.started_at, r.last_seen_at);
  end loop;
end $$;

-- Tages-Raster: Minuten (m) und Spieler (n, nur gesamt) je Tag der letzten p_days Tage (nur Tage mit Aktivität)
create or replace function private.activity_days(p_account uuid, p_days integer default 371) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('d', x.day, 'm', x.m, 'n', x.n) order by x.day), '[]'::jsonb)
  from (
    select d.day, round(sum((select sum(v) from unnest(d.secs) v)) / 60.0)::integer as m, count(distinct d.account_id)::integer as n
    from private.account_activity_daily d
    where d.day >= (now() at time zone 'Europe/Berlin')::date - (least(greatest(coalesce(p_days, 371), 7), 400) - 1)
      and (p_account is null or d.account_id = p_account)
    group by d.day
  ) x where x.m > 0
$$;

-- Wochentag × Uhrzeit (Mo = 0) der letzten p_weeks Wochen: Minuten je Feld
create or replace function private.activity_heat(p_account uuid, p_weeks integer default 8) returns jsonb
language sql stable security definer set search_path = '' as $$
  with cells as (
    select (extract(isodow from d.day)::integer - 1) as wd, (h.i - 1)::integer as hr, sum(h.v) as s
    from private.account_activity_daily d, unnest(d.secs) with ordinality h(v, i)
    where d.day > (now() at time zone 'Europe/Berlin')::date - 7 * least(greatest(coalesce(p_weeks, 8), 1), 52)
      and (p_account is null or d.account_id = p_account)
    group by 1, 2
  )
  select jsonb_agg((select jsonb_agg(coalesce(round((select c.s from cells c where c.wd = w and c.hr = hh) / 60.0), 0) order by hh)
                    from generate_series(0, 23) hh) order by w)
  from generate_series(0, 6) w
$$;

-- ── 2. Lobby-Archiv ──────────────────────────────────────────────────────────
create table if not exists private.lobby_archive (
  game       text not null check (char_length(game) between 2 and 40),
  ref        text not null check (char_length(ref) between 1 and 100),
  code       text,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  closed_at  timestamptz,
  snapshot   jsonb not null default '{}'::jsonb,
  members    jsonb not null default '[]'::jsonb,
  primary key (game, ref)
);
create index if not exists lobby_archive_recent_idx on private.lobby_archive(last_seen desc);
alter table private.lobby_archive enable row level security;
revoke all on private.lobby_archive from public;
do $$ begin revoke all on private.lobby_archive from anon, authenticated; exception when undefined_object then null; end $$;

-- Eintrag anlegen/aktualisieren (höchstens alle 15 s je Lobby, sofort bei Phasenwechsel). Zu große Stände werden gekürzt.
create or replace function private.lobby_archive_put(p_game text, p_ref text, p_code text, p_snapshot jsonb, p_members jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare snap jsonb := coalesce(p_snapshot, '{}'::jsonb);
begin
  if p_game is null or p_ref is null then return; end if;
  if pg_column_size(snap) > 200000 then
    snap := jsonb_build_object('gekuerzt', true, 'groesse', pg_column_size(snap), 'code', snap->'code', 'created_at', snap->'created_at',
                               'state', jsonb_build_object('phase', snap#>'{state,phase}', 'seed', snap#>'{state,seed}', 'settings', snap#>'{state,settings}'));
  end if;
  insert into private.lobby_archive as a (game, ref, code, snapshot, members)
  values (left(p_game, 40), left(p_ref, 100), left(p_code, 20), snap, coalesce(p_members, '[]'::jsonb))
  on conflict (game, ref) do update set last_seen = now(), closed_at = null, code = coalesce(excluded.code, a.code),
    snapshot = excluded.snapshot, members = case when excluded.members = '[]'::jsonb then a.members else excluded.members end
  where a.last_seen < now() - interval '15 seconds' or a.closed_at is not null
     or (a.snapshot#>>'{state,phase}') is distinct from (excluded.snapshot#>>'{state,phase}');
  if random() < 0.01 then delete from private.lobby_archive where last_seen < now() - interval '30 days'; end if;
end $$;

-- Mitglieder eines Raums (ohne Tokens)
create or replace function private.lobby_members(p_table text, p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_room is null then return '[]'::jsonb; end if;
  if p_table = 'game_rooms' and to_regclass('public.game_room_members') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.player_id, 'name', m.player_name, 'host', m.is_host, 'score', m.score, 'last_seen', m.last_seen) order by m.joined_at), '[]') into r
    from public.game_room_members m where m.room_id = p_room;
  elsif p_table = 'oiam_rooms' and to_regclass('public.oiam_members') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.account_id, 'name', m.player_name, 'last_seen', m.last_seen) order by m.joined_at), '[]') into r
    from public.oiam_members m where m.room_id = p_room;
  elsif p_table = 'billiard_rooms' and to_regclass('public.billiard_members') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.account_id, 'name', m.player_name, 'seat', m.seat, 'last_seen', m.last_seen) order by m.seat), '[]') into r
    from public.billiard_members m where m.room_id = p_room;
  end if;
  return coalesce(r, '[]'::jsonb);
end $$;

-- Ein Trigger für alle Raum-Tabellen. TG_ARGV[0] = Spiel ('*' = Spalte game)
create or replace function private.lobby_archive_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_game text := TG_ARGV[0]; v_ref text; v_room uuid;
begin
  begin
    if TG_OP = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
    if v_game = '*' then v_game := coalesce(r->>'game', 'room'); end if;
    v_ref := coalesce(r->>'id', r->>'code');
    if TG_OP = 'DELETE' then
      update private.lobby_archive a set closed_at = now() where a.game = v_game and a.ref = v_ref;
      return null;
    end if;
    -- gedrosselt: nichts tun (auch keine Mitglieder-Abfrage), solange kürzlich gespeichert und Phase gleich
    if exists (select 1 from private.lobby_archive a where a.game = v_game and a.ref = v_ref and a.closed_at is null
               and a.last_seen > now() - interval '15 seconds' and (a.snapshot#>>'{state,phase}') is not distinct from (r#>>'{state,phase}')) then
      return null;
    end if;
    begin v_room := (r->>'id')::uuid; exception when others then v_room := null; end;
    perform private.lobby_archive_put(v_game, v_ref, r->>'code',
      r - 'secret' - 'member_token' - 'token' - 'code_hash' - 'host_token',
      private.lobby_members(TG_TABLE_NAME, v_room));
  exception when others then
    raise warning 'Lobby-Archiv (%): %', TG_TABLE_NAME, sqlerrm;
  end;
  return null;
end $$;

do $$
declare t record;
begin
  for t in select * from (values ('race_lobbies', 'turborush'), ('uno_rooms', 'uno'), ('lobbies', 'spioniro'), ('game_rooms', '*'),
                                 ('chess_rooms', 'chess'), ('battleships_rooms', 'battleships'), ('billiard_rooms', 'billiard'),
                                 ('oiam_rooms', 'oiam'), ('poker_rooms', 'poker'), ('mines_rooms', 'minesweeper')) v(tbl, game) loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('drop trigger if exists lobby_archive on public.%I', t.tbl);
      execute format('create trigger lobby_archive after insert or update or delete on public.%I for each row execute function private.lobby_archive_trg(%L)', t.tbl, t.game);
    end if;
  end loop;
end $$;

-- Offene Lobbys je Spiel (in den letzten 15 Minuten aktiv, nicht geschlossen)
create or replace function private.lobby_open_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(game, n), '{}'::jsonb) from (
    select game, count(*)::integer n from private.lobby_archive
    where closed_at is null and last_seen > now() - interval '15 minutes' group by game) x
$$;

-- ── 3./4. Bilder für Belohnungen ─────────────────────────────────────────────
create table if not exists private.reward_images (
  id         uuid primary key default gen_random_uuid(),
  image      bytea not null check (octet_length(image) between 64 and 98304),
  mime       text not null check (mime in ('image/png', 'image/webp')),
  created_by text not null,
  created_at timestamptz not null default now()
);
alter table private.reward_images enable row level security;
revoke all on private.reward_images from public;
do $$ begin revoke all on private.reward_images from anon, authenticated; exception when undefined_object then null; end $$;

-- Belohnungs-Profilbilder (bis 96 KB) werden nach public.account_custom_avatars kopiert: deren Grenze
-- (58_custom_avatars.sql: 64 KB) passend anheben. Selbst gemalte Bilder begrenzt social_custom_avatar_set weiter auf 64 KB.
alter table public.account_custom_avatars drop constraint if exists account_custom_avatars_image_check;
alter table public.account_custom_avatars add constraint account_custom_avatars_image_check
  check (pg_catalog.octet_length(image) between 64 and 98304);

-- Öffentlich: Aufdrucke von Ball-Skins und Belohnungs-Profilbilder sieht jeder Mitspieler (max. 20 je Aufruf)
create or replace function public.reward_images_get(p_ids uuid[]) returns table(id uuid, mime text, data text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.mime, encode(i.image, 'base64') from private.reward_images i
  where i.id = any((coalesce(p_ids, '{}'::uuid[]))[1:20])
$$;

-- ── Admin-RPCs ───────────────────────────────────────────────────────────────
-- Überblick: offene Lobbys je Spiel, Aktivität gesamt (Tages-Raster + Wochentag × Uhrzeit)
create or replace function public.admin_console_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return jsonb_build_object('open_lobbies', private.lobby_open_counts(), 'days', private.activity_days(null, 371),
                            'heat', private.activity_heat(null, 8), 'heat_weeks', 8,
                            'online_now', (select count(*) from public.accounts where last_seen_at > now() - interval '5 minutes'));
end $$;

-- Aktivität eines Kontos
create or replace function public.admin_console_activity(p_token text, p_target_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.admin_console_actor(p_token);
  select id into v_id from public.accounts where username = lower(btrim(coalesce(p_target_username, '')));
  if v_id is null then raise exception 'Account nicht gefunden'; end if;
  return jsonb_build_object('days', private.activity_days(v_id, 371), 'heat', private.activity_heat(v_id, 8), 'heat_weeks', 8);
end $$;

-- Lobbys (offen + Archiv), optional je Spiel; Liste ohne vollständigen Stand
create or replace function public.admin_console_lobbies(p_token text, p_game text default null, p_limit integer default 300) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'game', a.game, 'ref', a.ref, 'code', a.code, 'first_seen', a.first_seen, 'last_seen', a.last_seen, 'closed_at', a.closed_at,
      'open', a.closed_at is null and a.last_seen > now() - interval '15 minutes',
      'phase', coalesce(a.snapshot#>>'{state,phase}', a.snapshot#>>'{state,status}', a.snapshot->>'status'),
      'seed', coalesce(a.snapshot#>>'{state,seed}', a.snapshot#>>'{state,settings,seed}', a.snapshot#>>'{info,seed}', a.snapshot->>'seed'),
      'players', case when jsonb_array_length(a.members) > 0 then a.members
                      when jsonb_typeof(a.snapshot#>'{state,players}') = 'array' then a.snapshot#>'{state,players}' else '[]'::jsonb end
    ) order by (a.closed_at is null and a.last_seen > now() - interval '15 minutes') desc, a.last_seen desc)
    from (select * from private.lobby_archive where p_game is null or game = p_game
          order by last_seen desc limit least(greatest(coalesce(p_limit, 300), 1), 1000)) a), '[]'::jsonb);
end $$;

create or replace function public.admin_console_lobby(p_token text, p_game text, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.lobby_archive;
begin
  perform private.admin_console_actor(p_token);
  select * into r from private.lobby_archive where game = p_game and ref = p_ref;
  if not found then raise exception 'Lobby nicht gefunden'; end if;
  return to_jsonb(r) || jsonb_build_object('open', r.closed_at is null and r.last_seen > now() - interval '15 minutes');
end $$;

-- Konto endgültig löschen (wie account_delete, aber durch einen Admin). p_confirm = Benutzername.
create or replace function public.admin_console_delete_account(p_token text, p_target_username text, p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_target text := lower(btrim(coalesce(p_target_username, ''))); v_role text;
begin
  v_actor := private.admin_console_actor(p_token);
  if lower(btrim(coalesce(p_confirm, ''))) <> v_target or v_target = '' then raise exception 'Bestätigung stimmt nicht mit dem Benutzernamen überein'; end if;
  select role into v_role from public.accounts where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_role = 'dev' then raise exception 'Admin-Accounts können nicht gelöscht werden'; end if;
  if v_target = v_actor then raise exception 'Den eigenen Account bitte selbst löschen'; end if;
  insert into public.account_admin_audit(admin_username, target_username, action) values (v_actor, v_target, 'Account gelöscht');
  delete from public.accounts where username = v_target;
end $$;

-- Secret-Code mit eigenem Ball-Skin oder Profilbild. p_reward: bei 'ball_skin' {name, base, accent, pattern} (#rrggbb).
-- p_image_base64: PNG/WebP (Aufdruck bzw. Profilbild), Pflicht bei 'avatar'.
create or replace function public.admin_console_create_reward_code(
  p_token text, p_label text, p_entitlement_key text, p_kind text, p_reward jsonb, p_image_base64 text,
  p_max_redemptions integer default 1, p_expires_at timestamptz default null, p_custom_code text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor text; v_label text := btrim(coalesce(p_label, '')); v_key text := lower(btrim(coalesce(p_entitlement_key, '')));
  v_kind text := lower(btrim(coalesce(p_kind, ''))); v_secret text := regexp_replace(upper(btrim(coalesce(p_custom_code, ''))), '[^A-Z0-9]', '', 'g');
  v_b64 text := btrim(coalesce(p_image_base64, '')); v_img bytea; v_mime text; v_img_id uuid; v_reward jsonb; v_skin jsonb;
  v_pattern text;
begin
  v_actor := private.admin_console_actor(p_token);
  if v_kind not in ('ball_skin', 'avatar') then raise exception 'Belohnungsart ist ungültig'; end if;
  if char_length(v_label) < 2 or char_length(v_label) > 80 then raise exception 'Bezeichnung muss 2 bis 80 Zeichen lang sein'; end if;
  if v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then raise exception 'Freischaltungs-Schlüssel ist ungültig'; end if;
  if p_max_redemptions is null or p_max_redemptions < 1 or p_max_redemptions > 100000 then raise exception 'Nutzungen müssen zwischen 1 und 100000 liegen'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'Ablaufzeit muss in der Zukunft liegen'; end if;
  if v_b64 <> '' then
    v_b64 := regexp_replace(v_b64, '^data:[^,]*,', '');
    begin v_img := decode(v_b64, 'base64'); exception when others then raise exception 'Bild ist ungültig'; end;
    v_mime := case when substr(v_img, 1, 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
                   when substr(v_img, 1, 4) = '\x52494646'::bytea and substr(v_img, 9, 4) = '\x57454250'::bytea then 'image/webp' end;
    if v_mime is null then raise exception 'Bild muss PNG oder WebP sein'; end if;
    if octet_length(v_img) > 98304 then raise exception 'Bild ist zu groß (höchstens 96 KB)'; end if;
    insert into private.reward_images(image, mime, created_by) values (v_img, v_mime, v_actor) returning id into v_img_id;
  elsif v_kind = 'avatar' then
    raise exception 'Bitte ein Profilbild auswählen';
  end if;
  if v_kind = 'ball_skin' then
    v_pattern := coalesce(nullif(p_reward->>'pattern', ''), 'solid');
    if v_pattern not in ('solid', 'stripes', 'bands', 'dots', 'check', 'swirl', 'rainbow', 'galaxy', 'lava', 'candy', 'gold') then raise exception 'Muster ist ungültig'; end if;
    if coalesce(p_reward->>'base', '') !~ '^#[0-9a-fA-F]{6}$' or coalesce(p_reward->>'accent', '#ffffff') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Farben bitte als #rrggbb'; end if;
    v_skin := jsonb_strip_nulls(jsonb_build_object('id', substr(md5(v_key), 1, 10), 'name', left(coalesce(nullif(btrim(p_reward->>'name'), ''), v_label), 24),
      'base', lower(p_reward->>'base'), 'accent', lower(coalesce(p_reward->>'accent', '#ffffff')), 'pattern', v_pattern, 'image_id', v_img_id));
    v_reward := jsonb_build_object('entitlement_key', v_key, 'kind', 'ball_skin', 'game', 'minigolf', 'label', v_label, 'skin', v_skin);
  else
    v_reward := jsonb_build_object('entitlement_key', v_key, 'kind', 'avatar', 'game', 'global', 'label', v_label, 'image_id', v_img_id);
  end if;
  if v_secret = '' then v_secret := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 12)); end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then raise exception 'Secret-Code muss 8 bis 32 Buchstaben oder Zahlen enthalten'; end if;
  begin
    insert into public.secret_reward_codes(code_hash, code_hint, label, reward, max_redemptions, expires_at, created_by)
    values (extensions.digest(v_secret, 'sha256'), right(v_secret, 4), v_label, v_reward, p_max_redemptions, p_expires_at, v_actor);
  exception when unique_violation then raise exception 'Diesen Secret-Code gibt es schon';
  end;
  insert into public.account_admin_audit(admin_username, target_username, action) values (v_actor, '-', 'Secret-Code erstellt: ' || v_label);
  return jsonb_build_object('secret_code', v_secret, 'label', v_label, 'reward', v_reward);
end $$;

-- Spieler: freigeschaltetes Belohnungs-Profilbild als eigenes Profilbild verwenden
create or replace function public.account_reward_avatar_use(p_username text, p_code text, p_entitlement_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; e public.account_entitlements; img private.reward_images; v_ver integer; v_avatar text;
begin
  me := public._social_require_account(p_username, p_code);
  select * into e from private.account_owned_entitlements where account_id = me.id and entitlement_key = lower(btrim(coalesce(p_entitlement_key, '')));
  if not found or e.reward->>'kind' <> 'avatar' then raise exception 'Dieses Profilbild ist nicht freigeschaltet'; end if;
  select * into img from private.reward_images where id = (e.reward->>'image_id')::uuid;
  if not found then raise exception 'Bild nicht gefunden'; end if;
  insert into public.account_custom_avatars as c (account_id, image, mime, version, updated_at)
  values (me.id, img.image, img.mime, 1, now())
  on conflict (account_id) do update set image = excluded.image, mime = excluded.mime, version = c.version + 1, updated_at = now()
  returning version into v_ver;
  v_avatar := 'custom:' || me.id::text || ':' || v_ver::text;
  update public.accounts set avatar = v_avatar, avatar_id = null where id = me.id;
  return v_avatar;
end $$;

-- Schnellansicht (Dev-Code statt Admin-Sitzung)
create or replace function public.account_admin_activity(p_admin_username text, p_admin_code text, p_target_username text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_id uuid;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if nullif(btrim(coalesce(p_target_username, '')), '') is null then
    return jsonb_build_object('open_lobbies', private.lobby_open_counts(), 'days', private.activity_days(null, 371), 'heat', private.activity_heat(null, 8), 'heat_weeks', 8);
  end if;
  select id into v_id from public.accounts where username = lower(btrim(p_target_username));
  if v_id is null then raise exception 'Account nicht gefunden'; end if;
  return jsonb_build_object('days', private.activity_days(v_id, 371), 'heat', private.activity_heat(v_id, 8), 'heat_weeks', 8);
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function private.activity_add(uuid, timestamptz, timestamptz), private.activity_days(uuid, integer),
  private.activity_heat(uuid, integer), private.lobby_archive_put(text, text, text, jsonb, jsonb), private.lobby_members(text, uuid),
  private.lobby_archive_trg(), private.lobby_open_counts() from public;
revoke execute on function public.reward_images_get(uuid[]), public.admin_console_overview(text), public.admin_console_activity(text, text),
  public.admin_console_lobbies(text, text, integer), public.admin_console_lobby(text, text, text),
  public.admin_console_delete_account(text, text, text),
  public.admin_console_create_reward_code(text, text, text, text, jsonb, text, integer, timestamptz, text),
  public.account_reward_avatar_use(text, text, text), public.account_admin_activity(text, text, text) from public;
grant execute on function public.reward_images_get(uuid[]), public.admin_console_overview(text), public.admin_console_activity(text, text),
  public.admin_console_lobbies(text, text, integer), public.admin_console_lobby(text, text, text),
  public.admin_console_delete_account(text, text, text),
  public.admin_console_create_reward_code(text, text, text, text, jsonb, text, integer, timestamptz, text),
  public.account_reward_avatar_use(text, text, text), public.account_admin_activity(text, text, text) to anon, authenticated;
