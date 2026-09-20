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
    '[^A-Z0-9]',
    '',
    'g'
  );
  v_key text;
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
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;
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
     or (v_offer.expires_at is not null and v_offer.expires_at <= pg_catalog.now()) then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  if exists (
    select 1 from public.secret_code_redemptions r
    where r.code_id = v_offer.id and r.account_id = v_account.id
  ) then
    raise exception 'Secret-Code wurde mit diesem Konto bereits eingelöst';
  end if;
  if v_offer.redemption_count >= v_offer.max_redemptions then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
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

  insert into public.account_entitlements(
    account_id, entitlement_key, label, reward, source_code_id
  ) values (
    v_account.id, v_key, v_offer.label, v_offer.reward, v_offer.id
  );

  update public.secret_reward_codes
  set redemption_count = redemption_count + 1
  where id = v_offer.id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'entitlement_key', v_key,
    'label', v_offer.label,
    'reward', v_offer.reward
  );
end;
$$;

revoke execute on function public.account_redeem_secret_code(text,text,text) from public;
grant execute on function public.account_redeem_secret_code(text,text,text) to anon, authenticated;
