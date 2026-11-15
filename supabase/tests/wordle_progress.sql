-- Test accounts and all game data are rolled back by the caller.
do $test$
declare
  u text := 'qa_wds_' || substr(md5(clock_timestamp()::text),1,8);
  b text := 'qa_wdb_' || substr(md5(clock_timestamp()::text),1,8);
  uid uuid; bid uuid; today date := (now() at time zone 'Europe/Berlin')::date;
  s jsonb; unused text;
begin
  unused := public.account_register(u,'Wordle Sync Test','AB12');
  unused := public.account_register(b,'Wordle Isolation Test','CD34');
  select id into uid from public.accounts where username=u;
  select id into bid from public.accounts where username=b;
  s := public.wordle_daily_sync(u,'AB12',today,'de','{"sourceVersion":2,"answer":"APFEL","guesses":["BLUME"]}');
  assert s->'guesses'='["BLUME"]'::jsonb, 'save first word';
  s := public.wordle_daily_sync(u,'AB12',today,'de',null);
  assert s->'guesses'='["BLUME"]'::jsonb, 'restore words on second device';
  assert public.wordle_daily_sync(b,'CD34',today,'de',null) is null, 'account isolation';
  s := public.wordle_daily_sync(u,'AB12',today,'de','{"sourceVersion":2,"answer":"APFEL","guesses":[]}');
  assert s->'guesses'='["BLUME"]'::jsonb, 'stale state must not erase';
  s := public.wordle_daily_sync(u,'AB12',today,'de','{"sourceVersion":2,"answer":"APFEL","guesses":["TISCH"]}');
  assert s->'guesses'='["BLUME"]'::jsonb, 'conflicting branch must not overwrite';
  s := public.wordle_daily_sync(u,'AB12',today,'de','{"sourceVersion":2,"answer":"APFEL","guesses":["BLUME","APFEL"]}');
  assert (s->>'ended')::boolean and (s->>'solved')::boolean, 'finish';
  assert (select attempts=2 from public.wordle_daily_results where user_id=uid and day=today and language='de'), 'first result saved';
  perform public.wordle_daily_submit(u,'AB12',today,'de',1,true);
  assert (select attempts=2 from public.wordle_daily_results where user_id=uid and day=today and language='de'), 'legacy endpoint cannot replace first result';
  begin
    perform public.wordle_daily_sync(u,'ZZZZ',today,'de',null);
    raise exception 'TEST: wrong credentials accepted';
  exception when others then if sqlerrm like 'TEST:%' then raise; end if; end;
  assert not has_table_privilege('anon','public.wordle_daily_progress','SELECT'), 'no direct access';
  execute 'set local role anon';
  s := public.wordle_daily_sync(u,'AB12',today,'de',null);
  assert s->'guesses'='["BLUME","APFEL"]'::jsonb, 'RPC works for API role with own credentials';
  begin
    execute 'select 1 from public.wordle_daily_progress';
    raise exception 'TEST: direct table access accepted';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  perform public.account_delete(u,'AB12');
  assert not exists(select from public.accounts where id=uid), 'account deleted';
  assert not exists(select from public.wordle_daily_progress where user_id=uid), 'words cascade-deleted';
  assert not exists(select from public.wordle_daily_results where user_id=uid), 'result cascade-deleted';
  assert exists(select from public.accounts where id=bid), 'other account untouched';
end $test$;
