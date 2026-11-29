-- Migration 2026-11-28 (5): Levelsystem – Belohnungskatalog für die Battle-Pass-Ansicht (supabase/schema/88_progression.sql)
-- private.prog_self_json (progress_me, progress_equip, minigolf_round_finish) liefert zusätzlich 'catalog': alle aktiven
-- Belohnungen je Spur der Reihe nach; gesperrte Minigolf-Bälle ohne Name/Schlüssel. Nur Ergänzung, keine Rechteänderung.
-- Idempotent. Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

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
                         from private.prog_unlocks u join private.prog_rewards r on r.key = u.reward_key
                         where u.account_id = p_account), '[]'::jsonb),
    'next', coalesce((select jsonb_agg(x order by x->>'kind', x->>'track') from (
        select jsonb_build_object('kind', r.kind, 'track', r.track, 'value', coalesce((v->>r.track)::integer, 0),
                 'threshold', r.threshold, 'label', case when r.kind = 'ball' then null else r.label end,
                 'prev', coalesce((select max(r2.threshold) from private.prog_rewards r2
                                   where r2.active and r2.kind = r.kind and r2.track = r.track and r2.threshold < r.threshold), 0)) x
        from (select distinct on (r.kind, r.track) r.* from private.prog_rewards r
              where r.active and not exists (select 1 from private.prog_unlocks u where u.account_id = p_account and u.reward_key = r.key)
              order by r.kind, r.track, r.threshold) r) s), '[]'::jsonb),
    -- Alle Belohnungen je Spur der Reihe nach (für die Battle-Pass-Ansicht). Gesperrte Bälle ohne Name und Schlüssel.
    'catalog', coalesce((select jsonb_agg(jsonb_build_object(
          'track', r.track, 'threshold', r.threshold, 'kind', r.kind, 'unlocked', u.reward_key is not null,
          'key', case when r.kind = 'ball' and u.reward_key is null then null else r.key end,
          'label', case when r.kind = 'ball' and u.reward_key is null then null else r.label end)
        order by r.track, r.threshold, r.kind)
      from private.prog_rewards r
      left join private.prog_unlocks u on u.account_id = p_account and u.reward_key = r.key
      where r.active), '[]'::jsonb));
end $$;
