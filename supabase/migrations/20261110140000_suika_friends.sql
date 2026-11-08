-- Suika: Freunde-Bestenliste. Quelle: supabase/schema/66_suika_friends.sql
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
