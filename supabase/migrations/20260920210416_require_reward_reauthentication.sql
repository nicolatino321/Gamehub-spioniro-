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

notify pgrst, 'reload schema';
