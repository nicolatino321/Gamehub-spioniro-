create or replace function public.admin_console_create_secret_code(
  p_token text,
  p_label text,
  p_entitlement_key text,
  p_kind text default 'cosmetic',
  p_game text default 'global',
  p_asset_url text default null,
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
  v_asset text := nullif(pg_catalog.btrim(coalesce(p_asset_url, '')), '');
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_custom_code, ''))),
    '[^A-Z0-9]',
    '',
    'g'
  );
  v_reward jsonb;
begin
  v_actor := private.admin_console_actor(p_token);

  if char_length(v_label) < 2 or char_length(v_label) > 80 then
    raise exception 'Bezeichnung muss 2 bis 80 Zeichen lang sein';
  end if;
  if v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Freischaltungs-Schlüssel ist ungültig';
  end if;
  if v_kind !~ '^[a-z][a-z0-9_-]{1,31}$' then
    raise exception 'Belohnungsart ist ungültig';
  end if;
  if v_game !~ '^[a-z][a-z0-9_-]{1,31}$' then
    raise exception 'Spiel ist ungültig';
  end if;
  if p_max_redemptions is null or p_max_redemptions < 1 or p_max_redemptions > 100000 then
    raise exception 'Nutzungen müssen zwischen 1 und 100000 liegen';
  end if;
  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then
    raise exception 'Ablaufzeit muss in der Zukunft liegen';
  end if;
  if v_asset is not null and (
    char_length(v_asset) > 500 or v_asset !~* '^https://[^[:space:]]+$'
  ) then
    raise exception 'Bild muss eine gültige HTTPS-Adresse sein';
  end if;

  if v_secret = '' then
    v_secret := pg_catalog.upper(
      pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(8), 'hex'), 1, 12)
    );
  end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code muss 8 bis 32 Buchstaben oder Zahlen enthalten';
  end if;

  v_reward := pg_catalog.jsonb_strip_nulls(
    pg_catalog.jsonb_build_object(
      'entitlement_key', v_key,
      'kind', v_kind,
      'game', v_game,
      'label', v_label,
      'asset_url', v_asset
    )
  );

  begin
    insert into public.secret_reward_codes(
      code_hash, code_hint, label, reward, max_redemptions,
      expires_at, created_by
    ) values (
      extensions.digest(v_secret, 'sha256'),
      pg_catalog.right(v_secret, 4),
      v_label,
      v_reward,
      p_max_redemptions,
      p_expires_at,
      v_actor
    )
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
    'reward', v_reward
  );
end;
$$;

revoke execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) from public;
grant execute on function public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text) to anon, authenticated;
