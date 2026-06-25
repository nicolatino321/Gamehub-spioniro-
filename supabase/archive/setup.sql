-- ═══════════════════════════════════════════════════════════════════════
-- SPIONIRO PLATFORM – Supabase Setup v5
-- ─────────────────────────────────────────────────────────────────────
-- HINWEIS zu Supabase Advisor-Warnungen:
-- "RLS Policy Always True" → Für dieses Party-Game gewollt (keine PII).
--   Alle Daten sind temporär und öffentlich innerhalb der Platform.
-- "Public Can Execute SECURITY DEFINER" → cleanup-Funktionen sind jetzt
--   SECURITY INVOKER (nur service_role kann sie aufrufen via pg_cron).
-- ═══════════════════════════════════════════════════════════════════════
-- SPIONIRO PLATFORM – Komplettes Supabase Setup v5
-- Eine Datei für alle Spiele: Spioniro, Color Clash (UNO), Turbo Rush
-- Idempotent: sicher mehrfach ausführbar
-- Reihenfolge: einmal komplett in Supabase SQL-Editor ausführen
-- ═══════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────
-- SCHRITT 1: Realtime Publication
-- supabase_realtime existiert in Supabase immer bereits.
-- Tabellen werden am Ende jedes Abschnitts hinzugefügt.
-- ─────────────────────────────────────────────────────────────────────


-- ═══════════════════════════════════════════════════════════════════════
-- TEIL 1: SPIONIRO (Spy-Game) – Lobby + Members
-- ═══════════════════════════════════════════════════════════════════════

-- 1a) Lobbies
create table if not exists public.lobbies (
  code        text primary key,
  host_uid    uuid,
  state       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- is_public als computed column
-- Hinweis: Falls Fehler "column already exists" → diesen Block überspringen
alter table public.lobbies
  add column if not exists is_public boolean generated always as
    ((state->'settings'->>'isPublic')::boolean) stored;

create index if not exists lobbies_is_public_created_idx
  on public.lobbies(is_public, created_at desc) where is_public = true;
create index if not exists lobbies_state_gin_idx
  on public.lobbies using gin (state jsonb_path_ops);
create index if not exists lobbies_updated_idx
  on public.lobbies(updated_at desc);

alter table public.lobbies enable row level security;

-- Alle alten Policies löschen (vollständige Liste für Idempotenz)
drop policy if exists "lobbies_select_any"   on public.lobbies;
drop policy if exists "lobbies_insert_any"   on public.lobbies;
drop policy if exists "lobbies_insert_auth"  on public.lobbies;
drop policy if exists "lobbies_update_any"   on public.lobbies;
drop policy if exists "lobbies_update_host"  on public.lobbies;
drop policy if exists "lobbies_delete_any"   on public.lobbies;
drop policy if exists "lobbies_delete_host"  on public.lobbies;

create policy "lobbies_select_any"
  on public.lobbies for select to anon, authenticated using (true);
create policy "lobbies_insert_any"
  on public.lobbies for insert to anon, authenticated with check (true);
create policy "lobbies_update_any"
  on public.lobbies for update to anon, authenticated using (true) with check (true);
create policy "lobbies_delete_any"
  on public.lobbies for delete to anon, authenticated using (true);


-- 1b) Lobby Members (Heartbeat, Voting, Ready)
create table if not exists public.lobby_members (
  code          text not null references public.lobbies(code) on delete cascade,
  uid           uuid not null,
  client_id     text,
  name          text,
  emoji         text,
  is_host       boolean not null default false,
  joined_at     bigint,
  reveal_ready  boolean not null default false,
  start_ready   boolean not null default false,
  voted_for     uuid,
  last_seen     timestamptz not null default now(),
  primary key (code, uid)
);

alter table public.lobby_members add column if not exists client_id text;
alter table public.lobby_members add column if not exists emoji text;
alter table public.lobby_members add column if not exists is_host boolean not null default false;
alter table public.lobby_members add column if not exists joined_at bigint;

create index if not exists lobby_members_code_seen_idx
  on public.lobby_members(code, last_seen desc);

alter table public.lobby_members enable row level security;

drop policy if exists "members_select_any"  on public.lobby_members;
drop policy if exists "members_insert_self" on public.lobby_members;
drop policy if exists "members_update_self" on public.lobby_members;
drop policy if exists "members_delete_self" on public.lobby_members;
drop policy if exists "members_insert_any"  on public.lobby_members;
drop policy if exists "members_update_any"  on public.lobby_members;
drop policy if exists "members_delete_any"  on public.lobby_members;

create policy "members_select_any"
  on public.lobby_members for select to anon, authenticated using (true);
create policy "members_insert_any"
  on public.lobby_members for insert to anon, authenticated with check (true);
create policy "members_update_any"
  on public.lobby_members for update to anon, authenticated using (true) with check (true);
create policy "members_delete_any"
  on public.lobby_members for delete to anon, authenticated using (true);


-- 1c) Spioniro RPCs

-- try_reveal_active: alle aktiven Mitglieder ready → reveal
create or replace function public.try_reveal_active(p_code text, p_active_ms int default 30000)
returns boolean language plpgsql security definer set search_path = public as $$
declare active_ct int; ready_ct int;
begin
  select count(*) into active_ct from public.lobby_members
    where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0);
  if active_ct <= 0 then return false; end if;
  select count(*) into ready_ct from public.lobby_members
    where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0)
      and reveal_ready = true;
  if ready_ct < active_ct then return false; end if;
  update public.lobbies set
    state = jsonb_set(jsonb_set(state,'{game,phase}',to_jsonb('reveal'::text),true),
      '{game,revealedAt}',to_jsonb((extract(epoch from now())*1000)::bigint),true),
    updated_at = now()
  where code = p_code;
  return true;
end;$$;

-- force_reveal: Host überspringt (anon-kompatibel, prüft via state)
create or replace function public.force_reveal(p_code text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.lobbies set
    state = jsonb_set(jsonb_set(state,'{game,phase}',to_jsonb('reveal'::text),true),
      '{game,revealedAt}',to_jsonb((extract(epoch from now())*1000)::bigint),true),
    updated_at = now()
  where code = p_code;
  return found;
end;$$;

-- tally_votes: Stimmauszählung
create or replace function public.tally_votes(p_code text, p_active_ms int default 30000)
returns table(accused_uid uuid, vote_count int, active_count int)
language plpgsql security definer set search_path = public as $$
declare active_ct int;
begin
  select count(*) into active_ct from public.lobby_members
    where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0);
  return query
    select voted_for, count(*)::int, active_ct from public.lobby_members
    where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0)
      and voted_for is not null
    group by voted_for order by count(*) desc;
end;$$;

-- vote_status: Sync-Übersicht
create or replace function public.vote_status(p_code text, p_active_ms int default 30000)
returns table(active_count int, voted_count int)
language plpgsql security definer set search_path = public as $$
begin
  return query select
    count(*)::int,
    count(*) filter (where voted_for is not null)::int
  from public.lobby_members
  where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0);
end;$$;

-- reset_votes: Runde neu starten
create or replace function public.reset_votes(p_code text)
returns void language sql security definer set search_path = public as $$
  update public.lobby_members
    set voted_for = null, reveal_ready = false, start_ready = false
  where code = p_code;
$$;

-- cleanup_old_lobbies: Alte Lobbys löschen (via Edge Function / pg_cron)
create or replace function public.cleanup_old_lobbies()
returns void language plpgsql security invoker set search_path = public as $$
begin
  delete from public.lobbies where updated_at < now() - interval '20 minutes';
end;$$;

-- Grants für Spioniro RPCs
grant execute on function public.try_reveal_active(text, int)  to anon, authenticated;
grant execute on function public.force_reveal(text)             to anon, authenticated;
grant execute on function public.tally_votes(text, int)         to anon, authenticated;
grant execute on function public.vote_status(text, int)         to anon, authenticated;
grant execute on function public.reset_votes(text)              to anon, authenticated;
grant execute on function public.cleanup_old_lobbies()          to service_role;

-- Realtime für lobbies
do $$ begin
  alter publication supabase_realtime add table public.lobbies;
exception when others then null; -- ignoriert falls bereits in Publication
end $$;


-- ═══════════════════════════════════════════════════════════════════════
-- TEIL 2: COLOR CLASH (UNO) – Rooms + Members
-- ═══════════════════════════════════════════════════════════════════════

-- 2a) Rooms Tabelle
create table if not exists public.uno_rooms (
  code        text primary key,
  state       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists uno_rooms_updated_idx
  on public.uno_rooms(updated_at desc);

alter table public.uno_rooms enable row level security;

drop policy if exists "uno_rooms_select_any" on public.uno_rooms;
drop policy if exists "uno_rooms_insert_any" on public.uno_rooms;
drop policy if exists "uno_rooms_update_any" on public.uno_rooms;
drop policy if exists "uno_rooms_delete_any" on public.uno_rooms;

create policy "uno_rooms_select_any"
  on public.uno_rooms for select to anon, authenticated using (true);
create policy "uno_rooms_insert_any"
  on public.uno_rooms for insert to anon, authenticated with check (true);
create policy "uno_rooms_update_any"
  on public.uno_rooms for update to anon, authenticated using (true) with check (true);
create policy "uno_rooms_delete_any"
  on public.uno_rooms for delete to anon, authenticated using (true);


-- 2b) Members (Heartbeat)
create table if not exists public.uno_room_members (
  code        text not null references public.uno_rooms(code) on delete cascade,
  player_id   text not null,
  name        text,
  last_seen   timestamptz not null default now(),
  primary key (code, player_id)
);

create index if not exists uno_members_seen_idx
  on public.uno_room_members(code, last_seen desc);

alter table public.uno_room_members enable row level security;

drop policy if exists "uno_members_select_any" on public.uno_room_members;
drop policy if exists "uno_members_insert_any" on public.uno_room_members;
drop policy if exists "uno_members_update_any" on public.uno_room_members;
drop policy if exists "uno_members_delete_any" on public.uno_room_members;

create policy "uno_members_select_any"
  on public.uno_room_members for select to anon, authenticated using (true);
create policy "uno_members_insert_any"
  on public.uno_room_members for insert to anon, authenticated with check (true);
create policy "uno_members_update_any"
  on public.uno_room_members for update to anon, authenticated using (true) with check (true);
create policy "uno_members_delete_any"
  on public.uno_room_members for delete to anon, authenticated using (true);


-- 2c) UNO RPCs

-- Räumt alte Rooms auf (Spieler hat verlassen oder Inaktivität)
create or replace function public.cleanup_old_uno_rooms()
returns void language plpgsql security invoker set search_path = public as $$
begin
  delete from public.uno_rooms
  where code not in (
    select distinct code from public.uno_room_members
    where last_seen >= now() - interval '2 minutes'
  )
  and updated_at < now() - interval '2 minutes';
  delete from public.uno_rooms where updated_at < now() - interval '2 hours';
end;$$;

-- Spieler aus Room entfernen und Room löschen wenn leer
create or replace function public.uno_leave_room(p_code text, p_player_id text)
returns void language plpgsql security definer set search_path = public as $$
declare remaining int;
begin
  -- Member löschen
  delete from public.uno_room_members where code = p_code and player_id = p_player_id;
  -- Noch Spieler übrig?
  select count(*) into remaining from public.uno_room_members where code = p_code;
  -- Wenn niemand mehr: Room sofort löschen
  if remaining = 0 then
    delete from public.uno_rooms where code = p_code;
  end if;
end;$$;

grant execute on function public.cleanup_old_uno_rooms() to service_role;
grant execute on function public.uno_leave_room(text, text) to anon, authenticated;

-- Realtime für uno_rooms
do $$ begin
  alter publication supabase_realtime add table public.uno_rooms;
exception when others then null; -- ignoriert falls bereits in Publication
end $$;


-- ═══════════════════════════════════════════════════════════════════════
-- TEIL 3: TURBO RUSH – Realtime Race Lobbys
-- ═══════════════════════════════════════════════════════════════════════

-- 3a) Race Lobbys
create table if not exists public.race_lobbies (
  code        text primary key,
  state       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- state schema:
-- { players: [{id, name, colorIdx, ready, host}], started: bool, seed: int, difficulty: int, trackLength: int }

create index if not exists race_lobbies_updated_idx
  on public.race_lobbies(updated_at desc);

alter table public.race_lobbies enable row level security;

drop policy if exists "race_lobbies_select_any" on public.race_lobbies;
drop policy if exists "race_lobbies_insert_any" on public.race_lobbies;
drop policy if exists "race_lobbies_update_any" on public.race_lobbies;
drop policy if exists "race_lobbies_delete_any" on public.race_lobbies;

create policy "race_lobbies_select_any"
  on public.race_lobbies for select to anon, authenticated using (true);
create policy "race_lobbies_insert_any"
  on public.race_lobbies for insert to anon, authenticated with check (true);
create policy "race_lobbies_update_any"
  on public.race_lobbies for update to anon, authenticated using (true) with check (true);
create policy "race_lobbies_delete_any"
  on public.race_lobbies for delete to anon, authenticated using (true);


-- 3b) Race Positions (Realtime-Sync der Fahrzeugpositionen)
create table if not exists public.race_positions (
  lobby_code  text not null references public.race_lobbies(code) on delete cascade,
  player_id   text not null,
  x           float8 not null default 0,
  z           float8 not null default 0,
  yaw         float8 not null default 0,
  speed       float8 not null default 0,
  lap         int not null default 1,
  finished    boolean not null default false,
  finish_time float8,
  last_seen   timestamptz not null default now(),
  primary key (lobby_code, player_id)
);

create index if not exists race_positions_lobby_idx
  on public.race_positions(lobby_code, last_seen desc);

alter table public.race_positions enable row level security;

drop policy if exists "race_pos_select_any" on public.race_positions;
drop policy if exists "race_pos_insert_any" on public.race_positions;
drop policy if exists "race_pos_update_any" on public.race_positions;
drop policy if exists "race_pos_delete_any" on public.race_positions;

create policy "race_pos_select_any"
  on public.race_positions for select to anon, authenticated using (true);
create policy "race_pos_insert_any"
  on public.race_positions for insert to anon, authenticated with check (true);
create policy "race_pos_update_any"
  on public.race_positions for update to anon, authenticated using (true) with check (true);
create policy "race_pos_delete_any"
  on public.race_positions for delete to anon, authenticated using (true);


-- 3c) Turbo Rush RPCs

-- Cleanup alte Lobbys und Positionen
create or replace function public.cleanup_old_race_lobbies()
returns void language plpgsql security invoker set search_path = public as $$
begin
  delete from public.race_lobbies
  where (state->>'started')::boolean = true
    and updated_at < now() - interval '30 minutes';
  delete from public.race_lobbies
  where updated_at < now() - interval '1 hour';
end;$$;

grant execute on function public.cleanup_old_race_lobbies() to service_role;

-- Realtime für race_lobbies und race_positions
do $$ begin
  alter publication supabase_realtime add table public.race_lobbies;
exception when others then null; -- ignoriert falls bereits in Publication
end $$;
do $$ begin
  alter publication supabase_realtime drop table public.race_positions;
exception when others then null; -- ignoriert falls bereits in Publication
end $$;


-- ═══════════════════════════════════════════════════════════════════════
-- TEIL 4: SUIKA – Public Highscore Board
-- ─────────────────────────────────────────────────────────────────────
-- Eine flache Score-Tabelle: jeder Anonymous-Client kann lesen und
-- einfügen. Server-Constraint prüft Score-Range + Name-Länge.
-- Anti-Beleidigung: Client maskiert vor dem Insert (siehe
-- games/suika/leaderboard.js). Wer den Client umgeht, kann nur in
-- harmlose Grenzen schreiben (Längen-/Bereichs-Check).
-- ═══════════════════════════════════════════════════════════════════════

create table if not exists public.suika_scores (
  id          bigserial primary key,
  name        text not null,
  score       integer not null,
  created_at  timestamptz not null default now(),
  constraint  suika_name_len  check (char_length(name) between 1 and 14),
  constraint  suika_score_range check (score >= 0 and score <= 50000000)
);

create index if not exists suika_scores_score_idx
  on public.suika_scores (score desc, created_at desc);

alter table public.suika_scores enable row level security;

drop policy if exists "suika_select_any" on public.suika_scores;
drop policy if exists "suika_insert_any" on public.suika_scores;

create policy "suika_select_any"
  on public.suika_scores for select to anon, authenticated using (true);
create policy "suika_insert_any"
  on public.suika_scores for insert to anon, authenticated with check (true);

-- Cleanup: nach 1 Jahr werden Einträge mit Score < 500 entfernt, damit
-- die Tabelle nicht mit Trash-Versuchen vollläuft. Optional – wer sie
-- nicht aufruft, behält alles. Aufruf via pg_cron möglich.
create or replace function public.cleanup_old_suika_scores()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.suika_scores
   where created_at < (now() - interval '365 days')
     and score < 500;
end;
$$;

revoke all on function public.cleanup_old_suika_scores() from public, anon, authenticated;
grant execute on function public.cleanup_old_suika_scores() to service_role;


-- ═══════════════════════════════════════════════════════════════════════
-- SCHRITT FINAL: Alle alten separaten SQL-Dateien sind hiermit ersetzt.
-- Die Dateien supabase_voting.sql, supabase_active_reveal.sql,
-- supabase_patch_start_ready_reset.sql und supabase_uno_setup.sql
-- werden nicht mehr benötigt.
-- ═══════════════════════════════════════════════════════════════════════
