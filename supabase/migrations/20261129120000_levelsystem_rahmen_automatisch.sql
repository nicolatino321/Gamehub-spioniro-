-- Migration 2026-11-29 (1): Levelsystem – Profilrahmen automatisch tragen (supabase/schema/88_progression.sql)
-- private.prog_grant legt den neuesten freigeschalteten Rahmen an, solange das Konto nie selbst gewählt hat.
-- progress_equip speichert „Kein Rahmen“ als frame = '' (bleibt Wahl). Danach: Nachtrag für bestehende Konten.
-- Idempotent. Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- Alles freischalten, was erreicht ist. → Anzahl neuer Freischaltungen
create or replace function private.prog_grant(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v jsonb; n integer;
begin
  if p_account is null then return 0; end if;
  v := private.prog_track_values(p_account);
  insert into private.prog_unlocks(account_id, reward_key)
  select p_account, r.key from private.prog_rewards r
  where r.active and coalesce((v->>r.track)::integer, 0) >= r.threshold
  on conflict do nothing;
  get diagnostics n = row_count;
  -- Rahmen automatisch tragen, solange das Konto nie selbst gewählt hat („Kein Rahmen“ speichert frame = '' und zählt als Wahl)
  update private.prog_players p set equipped = jsonb_set(p.equipped, '{frame}', to_jsonb(best.key)), updated_at = now()
  from (select r.key from private.prog_unlocks u join private.prog_rewards r on r.key = u.reward_key
        where u.account_id = p_account and r.kind = 'frame' order by u.unlocked_at desc, r.threshold desc limit 1) best
  where p.account_id = p_account and not (p.equipped ? 'frame');
  return n;
end $$;

-- Rahmen, Ballspur oder Queue ausrüsten (p_key leer = keiner). Nur Freigeschaltetes.
create or replace function public.progress_equip(p_username text, p_code text, p_slot text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; v_key text := nullif(btrim(coalesce(p_key, '')), '');
begin
  me := public._social_require_account(p_username, p_code);
  if p_slot not in ('frame', 'trail', 'cue') then raise exception 'Unbekannter Platz'; end if;
  perform private.prog_ensure(me.id);
  if v_key is not null and not exists (select 1 from private.prog_unlocks u join private.prog_rewards r on r.key = u.reward_key
                                       where u.account_id = me.id and u.reward_key = v_key and r.kind = p_slot) then
    raise exception 'Noch nicht freigeschaltet';
  end if;
  update private.prog_players
    -- „Kein Rahmen“ bleibt als Wahl gespeichert (frame = ''), damit neue Rahmen nicht automatisch angelegt werden
    set equipped = case when v_key is not null then jsonb_set(equipped, array[p_slot], to_jsonb(v_key))
                        when p_slot = 'frame' then jsonb_set(equipped, '{frame}', '""'::jsonb)
                        else equipped - p_slot end,
        updated_at = now()
  where account_id = me.id;
  return private.prog_self_json(me.id);
end $$;

-- Nachtrag: Konten mit freigeschaltetem Rahmen, die noch nie gewählt haben
select count(private.prog_grant(p.account_id)) as nachgetragen from private.prog_players p
where not (p.equipped ? 'frame')
  and exists (select 1 from private.prog_unlocks u join private.prog_rewards r on r.key = u.reward_key where u.account_id = p.account_id and r.kind = 'frame');
