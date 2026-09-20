-- =============================================================================
-- PERSOENLICHE ADMIN-BELOHNUNGEN
-- =============================================================================

create table if not exists public.account_rewards (
  id uuid primary key default extensions.gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 100),
  description text not null default '' check (char_length(description) <= 500),
  reward_code text check (reward_code is null or char_length(reward_code) between 1 and 200),
  reward_url text check (
    reward_url is null or (
      char_length(reward_url) <= 500
      and reward_url ~* '^https://[^[:space:]]+$'
    )
  ),
  confirmation_count smallint not null default 0 check (confirmation_count between 0 and 2),
  created_by text not null,
  created_at timestamptz not null default pg_catalog.now(),
  first_confirmed_at timestamptz,
  redeemed_at timestamptz,
  check (
    char_length(pg_catalog.btrim(description)) > 0
    or reward_code is not null
    or reward_url is not null
  )
);

create index if not exists account_rewards_pending_idx
  on public.account_rewards (account_id, confirmation_count, created_at desc);

alter table public.account_rewards enable row level security;
revoke all on table public.account_rewards from public, anon, authenticated;
grant select, insert, update, delete on table public.account_rewards to service_role;

create or replace function public.account_pending_rewards(p_username text, p_code text)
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
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id,
        'title', r.title,
        'description', r.description,
        'has_code', r.reward_code is not null,
        'has_url', r.reward_url is not null,
        'confirmation_count', r.confirmation_count,
        'created_at', r.created_at
      ) order by r.created_at desc
    ),
    '[]'::jsonb
  ) into v_result
  from public.account_rewards r
  where r.account_id = v_account.id
    and r.confirmation_count < 2;

  return v_result;
end;
$$;
revoke execute on function public.account_pending_rewards(text,text) from public;
grant execute on function public.account_pending_rewards(text,text) to anon, authenticated;

create or replace function public.account_reveal_reward(
  p_username text,
  p_code text,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_reward_code text;
  v_reward_url text;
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

  select r.reward_code, r.reward_url
  into v_reward_code, v_reward_url
  from public.account_rewards r
  where r.id = p_reward_id
    and r.account_id = v_account.id
    and r.confirmation_count < 2;

  if not found then
    raise exception 'Belohnung nicht gefunden oder bereits bestätigt';
  end if;

  return pg_catalog.jsonb_build_object(
    'reward_code', v_reward_code,
    'reward_url', v_reward_url
  );
end;
$$;
revoke execute on function public.account_reveal_reward(text,text,uuid) from public;
grant execute on function public.account_reveal_reward(text,text,uuid) to anon, authenticated;

create or replace function public.account_confirm_reward(
  p_username text,
  p_code text,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_count smallint;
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

  update public.account_rewards
  set confirmation_count = least(2, confirmation_count + 1),
      first_confirmed_at = case
        when confirmation_count = 0 then pg_catalog.now()
        else first_confirmed_at
      end,
      redeemed_at = case
        when confirmation_count + 1 >= 2 then pg_catalog.now()
        else redeemed_at
      end
  where id = p_reward_id
    and account_id = v_account.id
    and confirmation_count < 2
  returning confirmation_count into v_count;

  if not found then
    raise exception 'Belohnung nicht gefunden oder bereits bestätigt';
  end if;

  return pg_catalog.jsonb_build_object(
    'confirmation_count', v_count,
    'done', v_count >= 2
  );
end;
$$;
revoke execute on function public.account_confirm_reward(text,text,uuid) from public;
grant execute on function public.account_confirm_reward(text,text,uuid) to anon, authenticated;

create or replace function public.admin_console_grant_reward(
  p_token text,
  p_target_username text,
  p_title text,
  p_description text default null,
  p_reward_code text default null,
  p_reward_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_target public.accounts%rowtype;
  v_id uuid;
  v_title text := pg_catalog.btrim(coalesce(p_title, ''));
  v_description text := pg_catalog.btrim(coalesce(p_description, ''));
  v_code text := nullif(pg_catalog.btrim(coalesce(p_reward_code, '')), '');
  v_url text := nullif(pg_catalog.btrim(coalesce(p_reward_url, '')), '');
begin
  v_actor := private.admin_console_actor(p_token);

  select * into v_target
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_target_username, '')));
  if not found then raise exception 'Account nicht gefunden'; end if;

  if char_length(v_title) < 2 or char_length(v_title) > 100 then
    raise exception 'Titel muss 2 bis 100 Zeichen lang sein';
  end if;
  if char_length(v_description) > 500 then
    raise exception 'Beschreibung ist zu lang';
  end if;
  if v_code is not null and char_length(v_code) > 200 then
    raise exception 'Belohnungscode ist zu lang';
  end if;
  if v_url is not null and (
    char_length(v_url) > 500 or v_url !~* '^https://[^[:space:]]+$'
  ) then
    raise exception 'Link muss eine gültige HTTPS-Adresse sein';
  end if;
  if v_description = '' and v_code is null and v_url is null then
    raise exception 'Beschreibung, Code oder Link fehlt';
  end if;

  insert into public.account_rewards(
    account_id, title, description, reward_code, reward_url, created_by
  ) values (
    v_target.id, v_title, v_description, v_code, v_url, v_actor
  ) returning id into v_id;

  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, v_target.username, 'console:grant_reward:' || v_id::text);

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'username', v_target.username,
    'display_name', v_target.display_name,
    'title', v_title
  );
end;
$$;
revoke execute on function public.admin_console_grant_reward(text,text,text,text,text,text) from public;
grant execute on function public.admin_console_grant_reward(text,text,text,text,text,text) to anon, authenticated;

create or replace function public.admin_console_rewards(p_token text)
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
    'rewards', coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', r.id,
          'username', a.username,
          'display_name', a.display_name,
          'title', r.title,
          'has_code', r.reward_code is not null,
          'reward_url', r.reward_url,
          'confirmation_count', r.confirmation_count,
          'created_by', r.created_by,
          'created_at', r.created_at,
          'redeemed_at', r.redeemed_at
        ) order by r.created_at desc
      ),
      '[]'::jsonb
    )
  ) into v_result
  from (
    select * from public.account_rewards order by created_at desc limit 100
  ) r
  join public.accounts a on a.id = r.account_id;

  return v_result;
end;
$$;
revoke execute on function public.admin_console_rewards(text) from public;
grant execute on function public.admin_console_rewards(text) to anon, authenticated;

notify pgrst, 'reload schema';
