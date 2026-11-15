do $test$
declare
  u text := 'qa_cb_' || substr(md5(clock_timestamp()::text),1,8);
  b text := 'qa_ci_' || substr(md5(clock_timestamp()::text),1,8);
  uid uuid; s jsonb; unused text;
begin
  unused := public.account_register(u,'Bot Sync Test','CB1A');
  unused := public.account_register(b,'Bot Isolation Test','CB2B');
  select id into uid from public.accounts where username=u;
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_a','{}','{"willi":3}');
  assert s->'wins'->>'willi'='3', 'import old victories';
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_b','{}','{"willi":2,"mia":1}');
  assert s->'wins'->>'willi'='3' and s->'wins'->>'mia'='1', 'legacy imports merge without double-counting';
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_a','{"willi":1}','{}');
  assert s->'wins'->>'willi'='4', 'new win adds to legacy';
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_b','{"willi":2}','{}');
  assert s->'wins'->>'willi'='6', 'devices add their own wins';
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_b','{"willi":1}','{}');
  assert s->'wins'->>'willi'='6' and s->'own'->>'willi'='2', 'stale retries cannot erase or duplicate';
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_c','{}','{}');
  assert s->'wins'->>'willi'='6' and s->'own'='{}'::jsonb, 'third device restores wins';
  s := public.chess_bot_progress_sync(b,'CB2B','device_test_a','{}','{}');
  assert s->'wins'='{}'::jsonb, 'account isolation';
  begin
    perform public.chess_bot_progress_sync(u,'ZZZZ','device_test_a','{}','{}');
    raise exception 'TEST: wrong credentials accepted';
  exception when others then if sqlerrm like 'TEST:%' then raise; end if; end;
  begin
    perform public.chess_bot_progress_sync(u,'CB1A','device_test_a','{"unknown":1}','{}');
    raise exception 'TEST: unknown bot accepted';
  exception when others then if sqlerrm like 'TEST:%' then raise; end if; end;
  begin
    perform public.chess_bot_progress_sync(u,'CB1A','device_test_a','{"willi":-1}','{}');
    raise exception 'TEST: negative counter accepted';
  exception when others then if sqlerrm like 'TEST:%' then raise; end if; end;
  execute 'set local role anon';
  s := public.chess_bot_progress_sync(u,'CB1A','device_test_a','{}','{}');
  assert s->'wins'->>'willi'='6', 'API role can access own progress';
  begin
    execute 'select 1 from public.chess_bot_device_wins';
    raise exception 'TEST: direct read accepted';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  assert not has_table_privilege('anon','public.chess_bot_legacy_wins','SELECT'), 'legacy counts private';
  perform public.account_delete(u,'CB1A');
  assert not exists(select from public.chess_bot_device_wins where user_id=uid), 'device counters deleted with account';
  assert not exists(select from public.chess_bot_legacy_wins where user_id=uid), 'legacy wins deleted with account';
end $test$;
