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
