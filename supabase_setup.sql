-- ═══════════════════════════════════════════════════════════
-- Spioniro Platform – Supabase Setup (run in SQL Editor)
-- Run this entire file once to set up all required tables.
-- ═══════════════════════════════════════════════════════════

-- 1) Lobbies table
create table if not exists public.lobbies (
  code       text primary key,
  host_uid   uuid,
  state      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-delete lobbies older than 10 minutes (via pg_cron or manual cleanup)
-- Alternatively, set up a Supabase Edge Function to run periodic cleanup.

-- ── v3 additions: isPublic computed column + performance indexes ──
-- Safe to run multiple times (idempotent).

-- Computed column so is_public is always in sync with the JSON state
alter table public.lobbies
  add column if not exists is_public boolean generated always as
    ((state->'settings'->>'isPublic')::boolean) stored;

-- Partial index for fast public lobby listing
create index if not exists lobbies_is_public_created_idx
  on public.lobbies(is_public, created_at desc)
  where is_public = true;

-- GIN index keeps jsonb path queries fast at scale
create index if not exists lobbies_state_gin_idx
  on public.lobbies using gin (state jsonb_path_ops);


alter table public.lobbies enable row level security;

drop policy if exists "lobbies_select_any"  on public.lobbies;
drop policy if exists "lobbies_insert_auth" on public.lobbies;
drop policy if exists "lobbies_update_host" on public.lobbies;

create policy "lobbies_select_any"
  on public.lobbies for select to anon, authenticated using (true);

create policy "lobbies_insert_auth"
  on public.lobbies for insert to authenticated
  with check (host_uid = auth.uid());

create policy "lobbies_update_host"
  on public.lobbies for update to authenticated
  using (host_uid = auth.uid())
  with check (host_uid = auth.uid());

-- 2) Lobby members table (heartbeat + voting)
create table if not exists public.lobby_members (
  code         text not null references public.lobbies(code) on delete cascade,
  uid          uuid not null,
  name         text,
  reveal_ready boolean not null default false,
  start_ready  boolean not null default false,
  last_seen    timestamptz not null default now(),
  primary key (code, uid)
);

create index if not exists lobby_members_code_seen_idx
  on public.lobby_members(code, last_seen desc);

alter table public.lobby_members enable row level security;

drop policy if exists "members_select_any"   on public.lobby_members;
drop policy if exists "members_insert_self"  on public.lobby_members;
drop policy if exists "members_update_self"  on public.lobby_members;

create policy "members_select_any"
  on public.lobby_members for select to anon, authenticated using (true);

create policy "members_insert_self"
  on public.lobby_members for insert to authenticated
  with check (uid = auth.uid());

create policy "members_update_self"
  on public.lobby_members for update to authenticated
  using (uid = auth.uid()) with check (uid = auth.uid());

-- 3) try_reveal_active: all active members voted → reveal
create or replace function public.try_reveal_active(p_code text, p_active_ms int default 30000)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare active_ct int; ready_ct int;
begin
  select count(*) into active_ct from public.lobby_members
  where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0);
  if active_ct <= 0 then return false; end if;

  select count(*) into ready_ct from public.lobby_members
  where code = p_code and last_seen >= now() - make_interval(secs => p_active_ms/1000.0) and reveal_ready = true;
  if ready_ct < active_ct then return false; end if;

  update public.lobbies set
    state = jsonb_set(jsonb_set(state, '{game,phase}', to_jsonb('reveal'::text), true),
      '{game,revealedAt}', to_jsonb((extract(epoch from now())*1000)::bigint), true),
    updated_at = now()
  where code = p_code;
  return true;
end;$$;

-- 4) force_reveal: host can skip directly
create or replace function public.force_reveal(p_code text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare host uuid;
begin
  select host_uid into host from public.lobbies where code = p_code;
  if host is null or auth.uid() is null or auth.uid() <> host then return false; end if;
  update public.lobbies set
    state = jsonb_set(jsonb_set(state, '{game,phase}', to_jsonb('reveal'::text), true),
      '{game,revealedAt}', to_jsonb((extract(epoch from now())*1000)::bigint), true),
    updated_at = now()
  where code = p_code;
  return true;
end;$$;

-- 5) cleanup_old_lobbies: call from Edge Function or pg_cron
create or replace function public.cleanup_old_lobbies()
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from public.lobbies where created_at < now() - interval '15 minutes';
end;$$;

-- Grants
revoke all on function public.try_reveal_active(text, int) from public;
revoke all on function public.force_reveal(text) from public;
revoke all on function public.cleanup_old_lobbies() from public;
grant execute on function public.try_reveal_active(text, int) to authenticated;
grant execute on function public.force_reveal(text) to authenticated;
grant execute on function public.cleanup_old_lobbies() to service_role;
