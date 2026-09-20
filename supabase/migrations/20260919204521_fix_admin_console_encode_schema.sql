-- encode(bytea, text) is built into pg_catalog. pgcrypto's digest and
-- gen_random_bytes remain in the extensions schema on this project.
create or replace function public.admin_console_login(
  p_admin_username text, p_admin_code text, p_key text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.accounts%rowtype;
  v_cfg public.admin_console_config%rowtype;
  v_token text;
begin
  select * into v_cfg from public.admin_console_config where id = 1 for update;
  if not found then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'setup_required', true,
      'message', 'Admin-Schlüssel zuerst einrichten'
    );
  end if;
  if v_cfg.locked_until is not null and v_cfg.locked_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'message', 'Zu viele Versuche. Bitte später erneut versuchen.'
    );
  end if;
  select * into v_admin
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found
     or v_admin.role is distinct from 'dev'
     or coalesce(v_admin.locked, false)
     or v_admin.code_hash is null
     or v_admin.code_hash <> extensions.crypt(
       pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, ''))),
       v_admin.code_hash
     )
     or v_cfg.key_hash <> extensions.crypt(coalesce(p_key, ''), v_cfg.key_hash) then
    update public.admin_console_config
    set failed_attempts = failed_attempts + 1,
        locked_until = case
          when failed_attempts + 1 >= 5 then pg_catalog.now() + interval '10 minutes'
          else null
        end
    where id = 1;
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Anmeldung fehlgeschlagen');
  end if;
  update public.admin_console_config
  set failed_attempts = 0, locked_until = null
  where id = 1;
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_console_sessions(token_hash, admin_username, expires_at)
  values (
    extensions.digest(v_token, 'sha256'),
    v_admin.username,
    pg_catalog.now() + interval '30 minutes'
  );
  return pg_catalog.jsonb_build_object(
    'ok', true,
    'token', v_token,
    'expires_in', 1800
  );
end;
$$;

revoke execute on function public.admin_console_login(text,text,text) from public;
grant execute on function public.admin_console_login(text,text,text) to anon, authenticated;
