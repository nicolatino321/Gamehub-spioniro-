-- =============================================================================
--  Schach: verwaiste Lobbys zuverlässig entfernen.
--  - chess_list_public zeigt nur Lobbys, deren Host kürzlich aktiv war (Heartbeat).
--  - chess_cleanup_abandoned löscht Wartelobbys ohne aktiven Host, "left"-Räume
--    und laufende Räume ohne jeden Heartbeat.
--  Im Supabase-SQL-Editor ausführen (idempotent).
-- =============================================================================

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
  order by r.created_at desc
  limit 30;
$$ language sql stable;

create or replace function chess_cleanup_abandoned() returns void as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
begin
  delete from chess_rooms where created_at < now() - interval '6 hours';

  delete from chess_rooms r
   where r.state->>'phase' = 'waiting'
     and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0) < v_now - 60;

  delete from chess_rooms r where r.state->>'phase' = 'left';

  delete from chess_rooms r
   where r.created_at < now() - interval '2 minutes'
     and not exists (
       select 1 from jsonb_array_elements(coalesce(r.state->'players','[]'::jsonb)) e
       where coalesce((e->>'lastSeen')::bigint, 0) > v_now - 120
     );
end;
$$ language plpgsql;

grant execute on function chess_list_public()        to anon, authenticated;
grant execute on function chess_cleanup_abandoned()  to anon, authenticated;
