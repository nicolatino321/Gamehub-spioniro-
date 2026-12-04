-- Admins (Rolle dev) besitzen automatisch jede Belohnung: alle Levelsystem-Belohnungen und alle Extras aus Secret-Codes.
-- Nichts wird gespeichert – wer die Rolle verliert, verliert diese Belohnungen wieder. Abwärtskompatibel und idempotent.
-- Wortgleich aus supabase/schema/45, 46, 88 und 89.
begin;

create or replace view private.account_owned_entitlements as
  select e.account_id, e.entitlement_key, e.label, e.reward, e.source_code_id, e.unlocked_at
  from public.account_entitlements e
  union all
  select a.id, c.entitlement_key, c.label, c.reward, c.id, c.created_at
  from public.accounts a
  cross join (
    select distinct on (pg_catalog.lower(pg_catalog.btrim(s.reward->>'entitlement_key')))
      pg_catalog.lower(pg_catalog.btrim(s.reward->>'entitlement_key')) as entitlement_key, s.label, s.reward, s.id, s.created_at
    from public.secret_reward_codes s
    order by 1, s.created_at desc
  ) c
  where a.role = 'dev'
    and c.entitlement_key ~ '^[a-z0-9][a-z0-9._-]{2,79}$'
    and not exists (select 1 from public.account_entitlements e where e.account_id = a.id and e.entitlement_key = c.entitlement_key);

revoke all on private.account_owned_entitlements from public, anon, authenticated;

create or replace function public.account_secret_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'entitlement_key', e.entitlement_key,
        'label', e.label,
        'reward', (e.reward - 'asset_path' - 'asset_url')
          || pg_catalog.jsonb_build_object('has_asset', nullif(e.reward->>'asset_path', '') is not null),
        'unlocked_at', e.unlocked_at
      )
      order by e.unlocked_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from private.account_owned_entitlements e
  where e.account_id = v_account.id;

  return v_result;
end;
$$;

create or replace function public.account_secret_asset_access(
  p_username text,
  p_code text,
  p_entitlement_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_key text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_entitlement_key, '')));
  v_path text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select e.reward->>'asset_path' into v_path
  from private.account_owned_entitlements e
  where e.account_id = v_account.id
    and e.entitlement_key = v_key
    and e.reward->>'kind' in ('background','image_background','image_skin');

  if v_path is null or v_path !~ '^secret/[0-9a-f-]{36}\.(png|jpg|webp)$' then
    raise exception 'Privater Hintergrund nicht verfügbar';
  end if;
  return pg_catalog.jsonb_build_object('bucket', 'secret-rewards', 'path', v_path);
end;
$$;

revoke execute on function public.account_secret_asset_access(text,text,text) from public, anon, authenticated;
grant execute on function public.account_secret_asset_access(text,text,text) to service_role;

create or replace function public.account_reward_avatar_use(p_username text, p_code text, p_entitlement_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; e public.account_entitlements; img private.reward_images; v_ver integer; v_avatar text;
begin
  me := public._social_require_account(p_username, p_code);
  select * into e from private.account_owned_entitlements where account_id = me.id and entitlement_key = lower(btrim(coalesce(p_entitlement_key, '')));
  if not found or e.reward->>'kind' <> 'avatar' then raise exception 'Dieses Profilbild ist nicht freigeschaltet'; end if;
  select * into img from private.reward_images where id = (e.reward->>'image_id')::uuid;
  if not found then raise exception 'Bild nicht gefunden'; end if;
  insert into public.account_custom_avatars as c (account_id, image, mime, version, updated_at)
  values (me.id, img.image, img.mime, 1, now())
  on conflict (account_id) do update set image = excluded.image, mime = excluded.mime, version = c.version + 1, updated_at = now()
  returning version into v_ver;
  v_avatar := 'custom:' || me.id::text || ':' || v_ver::text;
  update public.accounts set avatar = v_avatar, avatar_id = null where id = me.id;
  return v_avatar;
end $$;

create or replace view private.prog_owned as
  select u.account_id, u.reward_key, u.unlocked_at from private.prog_unlocks u
  union all
  select a.id, r.key, null::timestamptz
  from public.accounts a cross join private.prog_rewards r
  where a.role = 'dev' and r.active
    and not exists (select 1 from private.prog_unlocks u where u.account_id = a.id and u.reward_key = r.key);

revoke all on private.prog_owned from public, anon, authenticated;

create or replace function private.prog_equipped(p_account uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from private.prog_players p, jsonb_each_text(p.equipped) e
  where p.account_id = p_account
    and exists (select 1 from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                where u.account_id = p_account and u.reward_key = e.value and r.kind = e.key)
$$;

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
                         from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                         where u.account_id = p_account), '[]'::jsonb),
    'next', coalesce((select jsonb_agg(x order by x->>'kind', x->>'track') from (
        select jsonb_build_object('kind', r.kind, 'track', r.track, 'value', coalesce((v->>r.track)::integer, 0),
                 'threshold', r.threshold, 'label', case when r.kind = 'ball' then null else r.label end,
                 'prev', coalesce((select max(r2.threshold) from private.prog_rewards r2
                                   where r2.active and r2.kind = r.kind and r2.track = r.track and r2.threshold < r.threshold), 0)) x
        from (select distinct on (r.kind, r.track) r.* from private.prog_rewards r
              where r.active and not exists (select 1 from private.prog_owned u where u.account_id = p_account and u.reward_key = r.key)
              order by r.kind, r.track, r.threshold) r) s), '[]'::jsonb),
    -- Alle Belohnungen je Spur der Reihe nach (für die Battle-Pass-Ansicht). Gesperrte Bälle ohne Name und Schlüssel.
    'catalog', coalesce((select jsonb_agg(jsonb_build_object(
          'track', r.track, 'threshold', r.threshold, 'kind', r.kind, 'unlocked', u.reward_key is not null,
          'key', case when r.kind = 'ball' and u.reward_key is null then null else r.key end,
          'label', case when r.kind = 'ball' and u.reward_key is null then null else r.label end)
        order by r.track, r.threshold, r.kind)
      from private.prog_rewards r
      left join private.prog_owned u on u.account_id = p_account and u.reward_key = r.key
      where r.active), '[]'::jsonb));
end $$;

create or replace function public.progress_equip(p_username text, p_code text, p_slot text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; v_key text := nullif(btrim(coalesce(p_key, '')), '');
begin
  me := public._social_require_account(p_username, p_code);
  if p_slot not in ('frame', 'trail', 'cue') then raise exception 'Unbekannter Platz'; end if;
  perform private.prog_ensure(me.id);
  if v_key is not null and not exists (select 1 from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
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

create or replace function public.progress_frames(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.account_id::text, p.equipped->>'frame'), '{}'::jsonb)
  from private.prog_players p
  where p.account_id = any((coalesce(p_ids, '{}'::uuid[]))[1:100])
    and p.equipped ? 'frame'
    and exists (select 1 from private.prog_owned u where u.account_id = p.account_id and u.reward_key = p.equipped->>'frame')
$$;

notify pgrst, 'reload schema';
commit;
