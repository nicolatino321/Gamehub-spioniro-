-- =============================================================================
-- SECRET-CODES UND EXKLUSIVE KONTO-EXTRAS
-- =============================================================================

create table if not exists public.secret_reward_codes (
  id uuid primary key default extensions.gen_random_uuid(),
  code_hash bytea not null unique,
  code_hint text not null check (char_length(code_hint) between 2 and 8),
  label text not null check (char_length(label) between 2 and 80),
  reward jsonb not null check (pg_catalog.jsonb_typeof(reward) = 'object' and reward ? 'entitlement_key'),
  max_redemptions integer not null default 1 check (max_redemptions between 1 and 100000),
  redemption_count integer not null default 0 check (redemption_count >= 0 and redemption_count <= max_redemptions),
  starts_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz,
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default pg_catalog.now(),
  check (expires_at is null or expires_at > starts_at)
);
create index if not exists secret_reward_codes_active_window_idx
  on public.secret_reward_codes (active, starts_at, expires_at);

create table if not exists public.account_entitlements (
  account_id uuid not null references public.accounts(id) on delete cascade,
  entitlement_key text not null check (entitlement_key ~ '^[a-z0-9][a-z0-9._-]{2,79}$'),
  label text not null check (char_length(label) between 2 and 80),
  reward jsonb not null check (pg_catalog.jsonb_typeof(reward) = 'object'),
  source_code_id uuid references public.secret_reward_codes(id) on delete set null,
  unlocked_at timestamptz not null default pg_catalog.now(),
  primary key (account_id, entitlement_key)
);
create index if not exists account_entitlements_unlocked_idx
  on public.account_entitlements (account_id, unlocked_at desc);
create index if not exists account_entitlements_source_code_idx
  on public.account_entitlements (source_code_id);

create table if not exists public.secret_code_redemptions (
  code_id uuid not null references public.secret_reward_codes(id) on delete restrict,
  account_id uuid not null references public.accounts(id) on delete cascade,
  redeemed_at timestamptz not null default pg_catalog.now(),
  primary key (code_id, account_id)
);
create index if not exists secret_code_redemptions_account_idx
  on public.secret_code_redemptions (account_id, redeemed_at desc);

alter table public.secret_reward_codes enable row level security;
alter table public.account_entitlements enable row level security;
alter table public.secret_code_redemptions enable row level security;

revoke all on table public.secret_reward_codes from public, anon, authenticated;
revoke all on table public.account_entitlements from public, anon, authenticated;
revoke all on table public.secret_code_redemptions from public, anon, authenticated;
grant select, insert, update, delete on table public.secret_reward_codes to service_role;
grant select, insert, update, delete on table public.account_entitlements to service_role;
grant select, insert, update, delete on table public.secret_code_redemptions to service_role;

-- Was ein Konto besitzt: eingelöste Extras – Admins (Rolle dev) zusätzlich automatisch jedes Extra aus jedem
-- Secret-Code (bei gleichem Schlüssel zählt der neueste Code). Ohne Admin-Rolle fällt das sofort wieder weg.
create schema if not exists private;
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
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'entitlement_key', e.entitlement_key,
        'label', e.label,
        'reward', e.reward,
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
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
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
    'codes', coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', c.id,
            'code_hint', c.code_hint,
            'label', c.label,
            'reward', c.reward,
            'max_redemptions', c.max_redemptions,
            'redemption_count', c.redemption_count,
            'starts_at', c.starts_at,
            'expires_at', c.expires_at,
            'active', c.active,
            'created_by', c.created_by,
            'created_at', c.created_at
          )
          order by c.created_at desc
        )
        from public.secret_reward_codes c
      ),
      '[]'::jsonb
    )
  ) into v_result;

  return v_result;
end;
$$;
revoke execute on function public.admin_console_secret_codes(text) from public;
grant execute on function public.admin_console_secret_codes(text) to anon, authenticated;

-- PostgreSQL erlaubt das Umbenennen eines Eingabeparameters nicht per
-- CREATE OR REPLACE. Das nachfolgende private-backgrounds-Modul verwendet
-- fuer dieselbe Signatur p_asset_path; deshalb die alte RPC bei wiederholtem
-- Ausfuehren des Komplett-Setups zuerst gezielt entfernen.
drop function if exists public.admin_console_create_secret_code(text,text,text,text,text,text,integer,timestamptz,text);
create function public.admin_console_create_secret_code(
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

create or replace function public.admin_console_set_secret_code_active(
  p_token text,
  p_code_id uuid,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);

  update public.secret_reward_codes
  set active = coalesce(p_active, false)
  where id = p_code_id;
  if not found then raise exception 'Secret-Code nicht gefunden'; end if;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (
    v_actor,
    'secret-code:' || p_code_id::text,
    case when coalesce(p_active, false)
      then 'console:activate_secret_code'
      else 'console:deactivate_secret_code'
    end
  );
end;
$$;
revoke execute on function public.admin_console_set_secret_code_active(text,uuid,boolean) from public;
grant execute on function public.admin_console_set_secret_code_active(text,uuid,boolean) to anon, authenticated;
