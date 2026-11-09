-- Mit der Migration in einer Transaktion ausführen; hinterher immer ROLLBACK.
create function pg_temp.expect_admin_error(p_sql text,p_message text)
returns void language plpgsql as $$
declare v_failed boolean := false;
begin
  begin execute p_sql;
  exception when others then
    v_failed := true;
    assert position(p_message in sqlerrm)>0, 'Unerwarteter Fehler: '||sqlerrm;
  end;
  assert v_failed, 'Unberechtigter Aufruf erfolgreich: '||p_sql;
end;
$$;

do $$
declare
  v_id uuid; v_data jsonb; v_token text := repeat('qa-admin-activity-token-',3); v_user text;
  v_png text := 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFZkAAAAASUVORK5CYII=';
begin
  perform public.account_register('qa_adm_a','QA Admin','A1B2');
  perform public.account_register('qa_adm_s','QA Support','A1B2');
  perform public.account_register('qa_adm_v','QA Verified','A1B2');
  perform public.account_register('qa_adm_p','QA Player','A1B2');
  update public.accounts set role='dev' where username='qa_adm_a';
  perform public.account_admin_set_role('qa_adm_a','A1B2','qa_adm_s','support');
  perform public.account_admin_set_role('qa_adm_a','A1B2','qa_adm_v','verified');
  select id into v_id from public.accounts where username='qa_adm_v';
  assert exists(select 1 from public.user_badges where user_id=v_id and badge_type='verified'), 'Verified-Badge fehlt';
  foreach v_user in array array['qa_adm_s','qa_adm_v','qa_adm_p'] loop
    perform pg_temp.expect_admin_error(format('select public.account_admin_set_role(%L,%L,%L,%L)',v_user,'A1B2','qa_adm_p','verified'),'Keine Berechtigung');
    perform pg_temp.expect_admin_error(format('select public.account_admin_overview(%L,%L)',v_user,'A1B2'),'Keine Berechtigung');
    perform pg_temp.expect_admin_error(format('select public.account_admin_inspect(%L,%L,%L)',v_user,'A1B2','qa_adm_a'),'Keine Berechtigung');
  end loop;
  perform pg_temp.expect_admin_error($q$select public.account_admin_set_role('qa_adm_a','ZZZZ','qa_adm_p','verified')$q$,'wrong code');
  perform public.account_save('qa_adm_p','A1B2','{"role":"dev"}'::jsonb);
  assert (select role is null from public.accounts where username='qa_adm_p'), 'Selbstbeförderung über account_save';
  perform pg_temp.expect_admin_error(format('select public.social_custom_avatar_set(%L,%L,%L)','qa_adm_p','A1B2',v_png),'mindestens die Rolle Verifiziert');
  foreach v_user in array array['qa_adm_s','qa_adm_v','qa_adm_a'] loop
    v_data := public.social_custom_avatar_set(v_user,'A1B2',v_png);
    assert v_data->>'avatar' like 'custom:%', 'Berechtigtes Profilbild abgewiesen';
  end loop;
  perform public.account_admin_set_role('qa_adm_a','A1B2','qa_adm_v',null);
  assert not exists(select 1 from public.user_badges where user_id=v_id and badge_type='verified'), 'Badge nach Entzug geblieben';
  perform pg_temp.expect_admin_error(format('select public.social_custom_avatar_set(%L,%L,%L)','qa_adm_v','A1B2',v_png),'mindestens die Rolle Verifiziert');
  perform public.account_admin_set_role('qa_adm_a','A1B2','qa_adm_v','verified');

  update public.accounts set last_seen_at=now()-interval '20 minutes' where id=v_id;
  update public.accounts set last_seen_at=now()-interval '18 minutes' where id=v_id;
  update public.accounts set last_seen_at=now() where id=v_id;
  v_data := public.account_admin_inspect('qa_adm_a','A1B2','qa_adm_v');
  assert jsonb_array_length(v_data->'activity')=2, 'Heartbeat-Gruppierung/5-Minuten-Pause falsch';
  assert (v_data->>'can_draw_avatar')::boolean, 'Verified darf nicht zeichnen';
  assert not (v_data->>'can_access_alpha')::boolean, 'Verified hat Alpha-Zugang';
  assert not (v_data ? 'code_hash'), 'Code-Hash in Admin-Details';
  assert jsonb_array_length(v_data->'audit')>0, 'Rollenvergabe nicht protokolliert';
  assert (v_data->>'is_online')::boolean, 'Aktiver Account wird offline angezeigt';
  v_data := public.account_admin_overview('qa_adm_a','A1B2');
  assert jsonb_array_length(v_data->'accounts')>=4, 'Accountübersicht fehlt';
  assert not has_table_privilege('anon','private.account_activity','SELECT'), 'Aktivität öffentlich lesbar';
  assert not has_table_privilege('authenticated','private.account_activity','SELECT'), 'Aktivität für beliebige Logins lesbar';
  assert not has_function_privilege('anon','private.admin_account_detail(text)','EXECUTE'), 'Privater Detail-Helper öffentlich';
  assert not has_function_privilege('anon','private.admin_set_account_role(text,text,text)','EXECUTE'), 'Privater Rollen-Helper öffentlich';
  assert not exists(select 1 from pg_proc f join pg_namespace n on n.oid=f.pronamespace
    where n.nspname='public' and f.proname in ('account_admin_overview','account_admin_inspect','admin_console_accounts','admin_console_account_detail','admin_console_set_account_role')
      and (f.proconfig is null or not ('search_path=""'=any(f.proconfig)))), 'Admin-Funktion ohne festen search_path';
  assert (select relrowsecurity from pg_class where oid='private.account_activity'::regclass), 'Aktivität ohne RLS';

  insert into public.admin_console_sessions(token_hash,admin_username,expires_at)
    values(extensions.digest(v_token,'sha256'),'qa_adm_a',now()+interval '30 minutes');
  v_data := public.admin_console_accounts(v_token);
  assert jsonb_array_length(v_data->'accounts')>=4, 'Konsolenübersicht fehlt';
  v_data := public.admin_console_account_detail(v_token,'qa_adm_v');
  assert jsonb_array_length(v_data->'activity')=2, 'Konsolendetails ohne Aktivität';
  perform public.admin_console_set_account_role(v_token,'qa_adm_p','verified');
  assert (select role='verified' from public.accounts where username='qa_adm_p'), 'Konsolenrolle nicht gespeichert';
  perform pg_temp.expect_admin_error($q$select public.admin_console_set_account_role('invalid','qa_adm_p','dev')$q$,'Admin-Sitzung');
  update public.accounts set locked=true where username='qa_adm_a';
  perform pg_temp.expect_admin_error($q$select public.account_admin_overview('qa_adm_a','A1B2')$q$,'account locked');
  perform pg_temp.expect_admin_error($q$select public.account_admin_set_role('qa_adm_a','A1B2','qa_adm_p','dev')$q$,'account locked');
  raise notice 'Admin SQL: Rollenrechte, Avatare, Aktivität, Datenschutz, Token und Audit OK';
end;
$$;
