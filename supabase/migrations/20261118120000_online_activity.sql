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
