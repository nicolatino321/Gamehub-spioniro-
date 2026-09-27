-- Private, entitlement-gated background rewards.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'secret-rewards',
  'secret-rewards',
  false,
  5242880,
  array['image/png','image/jpeg','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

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
     or v_account.code_hash <> extensions.crypt(
       pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, ''))),
       v_account.code_hash
     ) then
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
  from public.account_entitlements e
  where e.account_id = v_account.id;

  return v_result;
end;
$$;
revoke execute on function public.account_secret_rewards(text,text) from public;
grant execute on function public.account_secret_rewards(text,text) to anon, authenticated;

create or replace function public.account_redeem_secret_code(
  p_username text,
  p_code text,
  p_secret_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_offer public.secret_reward_codes%rowtype;
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_secret_code, ''))),
    '[^A-Z0-9]', '', 'g'
  );
  v_key text;
  v_safe_reward jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or v_account.code_hash <> extensions.crypt(
       pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, ''))),
       v_account.code_hash
     ) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  select * into v_offer
  from public.secret_reward_codes
  where code_hash = extensions.digest(v_secret, 'sha256')
  for update;

  if not found
     or not v_offer.active
     or v_offer.starts_at > pg_catalog.now()
     or (v_offer.expires_at is not null and v_offer.expires_at <= pg_catalog.now())
     or v_offer.redemption_count >= v_offer.max_redemptions then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;
  if exists (
    select 1 from public.secret_code_redemptions r
    where r.code_id = v_offer.id and r.account_id = v_account.id
  ) then
    raise exception 'Secret-Code wurde mit diesem Konto bereits eingelöst';
  end if;

  v_key := pg_catalog.lower(pg_catalog.btrim(v_offer.reward->>'entitlement_key'));
  if v_key is null or v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Belohnung ist falsch eingerichtet';
  end if;
  if exists (
    select 1 from public.account_entitlements e
    where e.account_id = v_account.id and e.entitlement_key = v_key
  ) then
    raise exception 'Dieses Extra ist bereits freigeschaltet';
  end if;

  insert into public.secret_code_redemptions(code_id, account_id)
  values (v_offer.id, v_account.id);
  insert into public.account_entitlements(account_id, entitlement_key, label, reward, source_code_id)
  values (v_account.id, v_key, v_offer.label, v_offer.reward, v_offer.id);
  update public.secret_reward_codes
  set redemption_count = redemption_count + 1
  where id = v_offer.id;

  v_safe_reward := (v_offer.reward - 'asset_path' - 'asset_url')
    || pg_catalog.jsonb_build_object('has_asset', nullif(v_offer.reward->>'asset_path', '') is not null);
  return pg_catalog.jsonb_build_object(
    'ok', true,
    'entitlement_key', v_key,
    'label', v_offer.label,
    'reward', v_safe_reward
  );
end;
$$;
revoke execute on function public.account_redeem_secret_code(text,text,text) from public;
grant execute on function public.account_redeem_secret_code(text,text,text) to anon, authenticated;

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
     or v_account.code_hash <> extensions.crypt(
       pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, ''))),
       v_account.code_hash
     ) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select e.reward->>'asset_path' into v_path
  from public.account_entitlements e
  where e.account_id = v_account.id
    and e.entitlement_key = v_key
    and e.reward->>'kind' in ('background','image_background','image_skin');

  if v_path is null or v_path !~ '^secret/[0-9a-f-]{36}\.(png|jpg|webp)$' then
    raise exception 'Privater Hintergrund nicht verfügbar';
  end if;
  return pg_catalog.jsonb_build_object('bucket', 'secret-rewards', 'path', v_path);
end;
$$;
revoke execute on function public.account_secret_asset_access(text,text,text) from public;
revoke execute on function public.account_secret_asset_access(text,text,text) from anon, authenticated;
grant execute on function public.account_secret_asset_access(text,text,text) to service_role;

create or replace function public.admin_console_secret_codes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select pg_catalog.jsonb_build_object(
    'actor', v_actor,
    'codes', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', c.id,
          'code_hint', c.code_hint,
          'label', c.label,
          'reward', (c.reward - 'asset_path' - 'asset_url')
            || pg_catalog.jsonb_build_object('has_asset', nullif(c.reward->>'asset_path', '') is not null),
          'max_redemptions', c.max_redemptions,
          'redemption_count', c.redemption_count,
          'starts_at', c.starts_at,
          'expires_at', c.expires_at,
          'active', c.active,
          'created_by', c.created_by,
          'created_at', c.created_at
        ) order by c.created_at desc
      )
      from public.secret_reward_codes c
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function public.admin_console_secret_codes(text) from public;
grant execute on function public.admin_console_secret_codes(text) to anon, authenticated;

drop function if exists public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text);
create function public.admin_console_create_secret_code(
  p_token text,
  p_label text,
  p_entitlement_key text,
  p_kind text default 'cosmetic',
  p_game text default 'global',
  p_asset_path text default null,
  p_max_redemptions integer default 1,
  p_expires_at timestamptz default null,
  p_custom_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_id uuid;
  v_label text := pg_catalog.btrim(coalesce(p_label, ''));
  v_key text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_entitlement_key, '')));
  v_kind text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_kind, 'cosmetic')));
  v_game text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_game, 'global')));
  v_asset text := nullif(pg_catalog.btrim(coalesce(p_asset_path, '')), '');
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_custom_code, ''))),
    '[^A-Z0-9]', '', 'g'
  );
  v_reward jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  if char_length(v_label) < 2 or char_length(v_label) > 80 then raise exception 'Bezeichnung muss 2 bis 80 Zeichen lang sein'; end if;
  if v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then raise exception 'Freischaltungs-Schlüssel ist ungültig'; end if;
  if v_kind !~ '^[a-z][a-z0-9_-]{1,31}$' then raise exception 'Belohnungsart ist ungültig'; end if;
  if v_game !~ '^[a-z][a-z0-9_-]{1,31}$' then raise exception 'Spiel ist ungültig'; end if;
  if p_max_redemptions is null or p_max_redemptions < 1 or p_max_redemptions > 100000 then raise exception 'Nutzungen müssen zwischen 1 und 100000 liegen'; end if;
  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then raise exception 'Ablaufzeit muss in der Zukunft liegen'; end if;
  if v_asset is not null and v_asset !~ '^secret/[0-9a-f-]{36}\.(png|jpg|webp)$' then raise exception 'Privater Bildpfad ist ungültig'; end if;
  if v_kind in ('background','image_background','image_skin') and v_asset is null then raise exception 'Für diese Belohnung fehlt das private Bild'; end if;

  if v_secret = '' then
    v_secret := pg_catalog.upper(pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(8), 'hex'), 1, 12));
  end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then raise exception 'Secret-Code muss 8 bis 32 Buchstaben oder Zahlen enthalten'; end if;

  v_reward := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'entitlement_key', v_key,
    'kind', v_kind,
    'game', v_game,
    'label', v_label,
    'asset_path', v_asset
  ));
  begin
    insert into public.secret_reward_codes(code_hash, code_hint, label, reward, max_redemptions, expires_at, created_by)
    values (extensions.digest(v_secret, 'sha256'), pg_catalog.right(v_secret, 4), v_label, v_reward, p_max_redemptions, p_expires_at, v_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Dieser Secret-Code existiert bereits';
  end;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, 'secret-code:' || v_id::text, 'console:create_secret_code');

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'secret_code', v_secret,
    'label', v_label,
    'reward', (v_reward - 'asset_path') || pg_catalog.jsonb_build_object('has_asset', v_asset is not null)
  );
end;
$$;
revoke execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) from public;
grant execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) to anon, authenticated;
