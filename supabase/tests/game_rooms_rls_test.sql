begin;
select plan(11);

select has_table('public','game_rooms','game_rooms exists');
select has_table('public','game_room_members','game_room_members exists');
select has_table('public','estimation_daily_scores','daily scores exists');
select ok((select relrowsecurity from pg_class where oid='public.game_rooms'::regclass),'game_rooms has RLS');
select ok((select relrowsecurity from pg_class where oid='public.game_room_members'::regclass),'members have RLS');
select ok((select relrowsecurity from pg_class where oid='public.estimation_daily_scores'::regclass),'daily scores have RLS');

set local role anon;
select throws_ok($$select member_token from public.game_room_members$$,'42501',null,'anonymous clients cannot read member tokens');
select throws_ok($$insert into public.game_rooms(code,game,host_player_id,max_players) values('ABC234','connect4','x',2)$$,'42501',null,'direct room inserts are blocked');
select throws_ok($$update public.game_rooms set state='{}'::jsonb$$,'42501',null,'direct room updates are blocked');

reset role;
create temporary table _room_join_case as
  select * from public.game_room_create('estimation','join-test-host','Host','{}'::jsonb,8);
create temporary table _room_join_guest as
  select * from public.game_room_join('estimation',(select room_code from _room_join_case),'join-test-guest','Gast');
select is((select room_code from _room_join_guest),(select room_code from _room_join_case),'guest can join estimation lobby');
select is(
  (select member_token from public.game_room_join('estimation',(select room_code from _room_join_case),'join-test-guest','Gast neu')),
  (select member_token from _room_join_guest),
  'rejoining keeps the member token without an ambiguous room_id'
);
select * from finish();
rollback;
