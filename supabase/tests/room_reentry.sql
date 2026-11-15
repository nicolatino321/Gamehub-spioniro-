do $test$
#variable_conflict use_variable
declare
  name_a text:='qa_re_'||substr(md5(clock_timestamp()::text),1,10);
  name_b text:='qa_rb_'||substr(md5(clock_timestamp()::text),1,10);
  uid uuid; other_uid uuid; game text; pid text; peer text; rid uuid; code text;
  old_token uuid; new_token uuid; third_token uuid; res jsonb; unused text; before_state jsonb;
begin
  unused:=public.account_register(name_a,'Reentry Test','RE1A');
  unused:=public.account_register(name_b,'Reentry Other','RE2B');
  select id into uid from public.accounts where username=name_a;
  select id into other_uid from public.accounts where username=name_b;
  foreach game in array array['spioniro','draw','stille-post'] loop
    old_token:=extensions.gen_random_uuid();new_token:=extensions.gen_random_uuid();third_token:=extensions.gen_random_uuid();
    pid:=(case when game='spioniro' then 'account:' else 'u:' end)||uid::text;
    peer:=(case when game='spioniro' then 'account:' else 'u:' end)||other_uid::text;
    if game='spioniro' then
      select j.room_id,j.room_code into rid,code from public.spy_create(pid,'Host','',old_token,'{"joinLocked":false}') j;
    elsif game='draw' then
      select j.room_id,j.room_code into rid,code from public.draw_create(pid,'Host','',old_token,'{}') j;
    else
      select j.room_id,j.room_code into rid,code from public.tel_create(pid,'Host','',old_token,'{}') j;
    end if;
    update public.game_room_members set score=37 where room_id=rid and player_id=pid;
    -- Even a full room in an active round must allow its current member back in.
    update public.game_rooms set max_players=2,state=state||jsonb_build_object(
      'phase',case when game='spioniro' then 'running' when game='draw' then 'draw' else 'play' end,
      'players',jsonb_build_array(pid),'order',jsonb_build_array(pid),'round',1,
      'roster',jsonb_build_array(jsonb_build_object('id',pid),jsonb_build_object('id',peer)),
      'scores',jsonb_build_object(pid,37),'savedMarker','keep-me') where id=rid;
    insert into public.game_room_members(room_id,player_id,player_name,member_token) values(rid,peer,'Peer',extensions.gen_random_uuid());
    select state into before_state from public.game_rooms where id=rid;
    begin
      perform public.game_room_join(game,code,pid,'Intruder');raise exception 'TEST: generic join exposed token';
    exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    if game<>'spioniro' then
      update public.game_room_members set last_seen=now()-interval '1 minute' where room_id=rid and player_id=pid;
      begin
        if game='draw' then perform public.draw_join(code,pid,'Intruder','',new_token);
        else perform public.tel_join(code,pid,'Intruder','',new_token);end if;
        raise exception 'TEST: stale account seat taken without credentials';
      exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    end if;
    if game='spioniro' then
      insert into private.spy_rounds(room_id,round_no,category,word,spies) values(rid,1,'Test','APFEL',array[peer]);
    end if;
    begin
      perform public.game_room_enter(game,code,pid,'Intruder','',new_token,name_b,'RE2B');
      raise exception 'TEST: another account took the seat';
    exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    begin
      perform public.game_room_enter(game,code,pid,'Intruder','',new_token,name_a,'ZZZZ');
      raise exception 'TEST: invalid credentials took the seat';
    exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    assert (select member_token=old_token from public.game_room_members where room_id=rid and player_id=pid),'failed takeover changed token';
    execute 'set local role anon';
    res:=public.game_room_enter(game,code,pid,'Host','',new_token,name_a,'RE1A');
    execute 'reset role';
    assert res->>'room_id'=rid::text,'same room restored through API role';
    assert (select count(*)=2 from public.game_room_members where room_id=rid),'no duplicate seat';
    assert (select member_token=new_token and score=37 and is_host from public.game_room_members where room_id=rid and player_id=pid),'token rotated, score and host kept';
    assert (select state->>'savedMarker'='keep-me' and state->'scores'=before_state->'scores' and host_player_id=pid from public.game_rooms where id=rid),'round data unchanged';
    if game='spioniro' then
      assert not public.spy_heartbeat(rid,pid,old_token),'old device heartbeat rejected';
      perform public.spy_leave(rid,pid,old_token);
      assert (select word='APFEL' from public.spy_get_role(rid,pid,new_token)),'own hidden role restored';
      begin perform public.spy_get_role(rid,pid,old_token);raise exception 'TEST: old token reads role';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    elsif game='draw' then
      begin perform public.draw_sync(rid,pid,old_token);raise exception 'TEST: old token syncs';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    else
      begin perform public.tel_sync(rid,pid,old_token);raise exception 'TEST: old token syncs';exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
    end if;
    -- A repeated entry is idempotent. A later device can take over again.
    res:=public.game_room_enter(game,code,pid,'Host','',new_token,name_a,'RE1A');
    res:=public.game_room_enter(game,code,pid,'Host','',third_token,name_a,'RE1A');
    assert (select member_token=third_token from public.game_room_members where room_id=rid and player_id=pid),'third device restored';
  end loop;

  -- Pending Spioniro approval moves with the account, without bypassing the host.
  old_token:=extensions.gen_random_uuid();new_token:=extensions.gen_random_uuid();
  pid:='account:'||uid::text;peer:='account:'||other_uid::text;
  select j.room_id,j.room_code into rid,code from public.spy_create(peer,'Host','',extensions.gen_random_uuid(),'{}') j;
  res:=public.game_room_enter('spioniro',code,pid,'Guest','',old_token,name_a,'RE1A');
  assert res->>'status'='pending','locked lobby still requires approval';
  res:=public.game_room_enter('spioniro',code,pid,'Guest','',new_token,name_a,'RE1A');
  assert res->>'status'='pending','device change does not approve request';
  perform public.spy_cancel_request(code,pid,old_token);
  assert (select count(*)=1 from private.spy_join_requests where room_id=rid and player_id=pid and member_token=new_token),'old device cannot cancel new request';
  assert not exists(select from public.game_room_members where room_id=rid and player_id=pid),'pending member not inserted';
end $test$;
