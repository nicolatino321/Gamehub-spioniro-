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
