-- Migration 2026-11-28 (6): Levelsystem – Profilrahmen für Listen (supabase/schema/88_progression.sql)
-- Neue RPC public.progress_frames(uuid[]): getragene, freigeschaltete Rahmen von bis zu 100 Konten (Lobbys, Bestenlisten,
-- Freundesliste). Ohne Anmeldung abrufbar, rein kosmetisch. Nur Ergänzung.
-- Idempotent. Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- Getragene Profilrahmen vieler Konten auf einmal (Lobbys, Bestenlisten, Freundesliste). Rein kosmetisch und ohne
-- Anmeldung abrufbar; höchstens 100 IDs je Aufruf; nur Rahmen, die das Konto wirklich freigeschaltet hat. → {"<uuid>": "frame.gold", …}
create or replace function public.progress_frames(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.account_id::text, p.equipped->>'frame'), '{}'::jsonb)
  from private.prog_players p
  where p.account_id = any((coalesce(p_ids, '{}'::uuid[]))[1:100])
    and p.equipped ? 'frame'
    and exists (select 1 from private.prog_unlocks u where u.account_id = p.account_id and u.reward_key = p.equipped->>'frame')
$$;
revoke execute on function public.progress_frames(uuid[]) from public;
grant execute on function public.progress_frames(uuid[]) to anon, authenticated;
