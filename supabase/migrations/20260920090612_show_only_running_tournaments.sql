create or replace function public.turborush_active_tournaments()
returns table(
  id uuid,
  title text,
  prize_label text,
  starts_at timestamptz,
  ends_at timestamptz,
  seed bigint,
  difficulty integer,
  track_length integer,
  track_type text,
  obstacle_count integer,
  laps integer,
  status text,
  entries bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id,
    t.title,
    t.prize_label,
    t.starts_at,
    t.ends_at,
    t.seed,
    t.difficulty,
    t.track_length,
    t.track_type,
    t.obstacle_count,
    t.laps,
    'active'::text,
    (
      select count(*)
      from public.turborush_tournament_scores s
      where s.tournament_id = t.id
    )
  from public.turborush_tournaments t
  where t.status in ('scheduled', 'active')
    and t.starts_at <= pg_catalog.now()
    and t.ends_at > pg_catalog.now()
  order by t.starts_at;
$$;

revoke execute on function public.turborush_active_tournaments() from public;
grant execute on function public.turborush_active_tournaments() to anon, authenticated;
