do $test$
declare u text:='qa_ps_'||substr(md5(clock_timestamp()::text),1,8); b text:='qa_pi_'||substr(md5(clock_timestamp()::text),1,8);
  uid uuid; doc jsonb:=current_setting('test.sudoku')::jsonb; spy jsonb:=current_setting('test.spioniro')::jsonb; r jsonb; unused text;
begin
  unused:=public.account_register(u,'Personal Sync Test','PS1A');unused:=public.account_register(b,'Personal Isolation','PS2B');
  select id into uid from public.accounts where username=u;
  r:=public.account_game_state_sync(u,'PS1A','sudoku');assert r->'state'='null'::jsonb and r->>'revision'='0','empty initial state';
  r:=public.account_game_state_sync(u,'PS1A','sudoku',0,doc);assert r->>'revision'='1' and not (r->>'conflict')::boolean,'first board saved';
  r:=public.account_game_state_sync(u,'PS1A','sudoku',0,jsonb_set(doc,'{prefs,errors}','false'));assert (r->>'conflict')::boolean and r->'state'=doc,'stale write cannot overwrite';
  r:=public.account_game_state_sync(u,'PS1A','sudoku',1,jsonb_set(doc,'{prefs,errors}','false'));assert r->>'revision'='2','matched revision writes';
  r:=public.account_game_state_sync(b,'PS2B','sudoku');assert r->'state'='null'::jsonb,'account isolation';
  r:=public.account_game_state_sync(u,'PS1A','spioniro',0,spy);assert r->'state'=spy,'word library and infinity time saved';
  begin perform public.account_game_state_sync(u,'ZZZZ','sudoku');raise exception 'TEST: invalid code accepted';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
  begin perform public.account_game_state_sync(u,'PS1A','other');raise exception 'TEST: invalid game accepted';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
  begin perform public.account_game_state_sync(u,'PS1A','sudoku',2,jsonb_set(doc,'{daily,entries}','[1,2]'));raise exception 'TEST: invalid board accepted';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
  begin perform public.account_game_state_sync(u,'PS1A','sudoku',2,jsonb_set(doc,'{daily,completed}','true'));raise exception 'TEST: false completion accepted';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
  begin perform public.account_game_state_sync(u,'PS1A','spioniro',1,jsonb_set(spy,'{players}','[{}]'));raise exception 'TEST: invalid player accepted';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
  assert not has_table_privilege('anon','public.account_game_states','SELECT'),'no direct access';
  assert not has_function_privilege('anon','private.account_game_state_valid(text,jsonb)','EXECUTE'),'validator private';
  execute 'set local role anon';r:=public.account_game_state_sync(u,'PS1A','sudoku');assert r->>'revision'='2','API role reads own data';
  begin execute 'select * from public.account_game_states';raise exception 'TEST: direct read accepted';exception when insufficient_privilege then null;end;
  execute 'reset role';perform public.account_delete(u,'PS1A');assert not exists(select from public.account_game_states where user_id=uid),'account deletion cascades';
end $test$;
