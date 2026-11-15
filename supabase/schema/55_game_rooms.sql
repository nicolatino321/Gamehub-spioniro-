-- Extensible multiplayer rooms for Connect Four, Estimation and Party Games.
create schema if not exists private;

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  game text not null check (game in ('connect4','estimation','party-spy','party-fake')),
  host_player_id text not null,
  max_players int not null check (max_players between 2 and 12),
  state jsonb not null default '{}'::jsonb,
  version int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists game_rooms_code_idx on public.game_rooms(code);
create index if not exists game_rooms_updated_idx on public.game_rooms(updated_at desc);

create table if not exists public.game_room_members (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id text not null,
  player_name text not null check (char_length(player_name) between 1 and 24),
  member_token uuid not null default gen_random_uuid(),
  is_host boolean not null default false,
  score int not null default 0,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key(room_id,player_id), unique(room_id,member_token)
);
create index if not exists game_room_members_player_idx on public.game_room_members(player_id);

create table if not exists private.party_secrets (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id text not null,
  round_no int not null,
  role text not null,
  prompt text not null,
  primary key(room_id,player_id,round_no)
);

create table if not exists public.estimation_daily_scores (
  day date not null, player_id text not null, player_name text not null,
  guess numeric not null, answer int not null, difference numeric not null,
  accuracy numeric not null, created_at timestamptz not null default now(),
  primary key(day,player_id)
);
create index if not exists estimation_daily_rank_idx on public.estimation_daily_scores(day,difference,created_at);

alter table public.game_rooms enable row level security;
alter table public.game_room_members enable row level security;
alter table public.estimation_daily_scores enable row level security;
alter table private.party_secrets enable row level security;

drop policy if exists "game rooms read" on public.game_rooms;
create policy "game rooms read" on public.game_rooms for select to anon,authenticated using (true);
drop policy if exists "game members read" on public.game_room_members;
create policy "game members read" on public.game_room_members for select to anon,authenticated using (true);
drop policy if exists "daily scores read" on public.estimation_daily_scores;
create policy "daily scores read" on public.estimation_daily_scores for select to anon,authenticated using (true);

revoke all on public.game_rooms,public.game_room_members,public.estimation_daily_scores from anon,authenticated;
grant select(id,code,game,host_player_id,max_players,state,version,created_at,updated_at) on public.game_rooms to anon,authenticated;
grant select(room_id,player_id,player_name,is_host,score,joined_at,last_seen) on public.game_room_members to anon,authenticated;
grant select(day,player_name,difference,accuracy,created_at) on public.estimation_daily_scores to anon,authenticated;
revoke all on private.party_secrets from public,anon,authenticated;

create or replace function public.game_room_code() returns text language plpgsql volatile set search_path='' as $$
declare chars constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; out text:=''; i int;
begin for i in 1..6 loop out:=out||substr(chars,1+floor(random()*length(chars))::int,1); end loop; return out; end $$;

create or replace function public.game_room_create(p_game text,p_player_id text,p_player_name text,p_state jsonb default '{}'::jsonb,p_max_players int default 8)
returns table(room_id uuid,room_code text,member_token uuid,version int) language plpgsql security definer set search_path='' as $$
declare rid uuid; v_code text; tok uuid; tries int:=0;
begin
  if p_game not in ('connect4','estimation','party-spy','party-fake') or char_length(trim(p_player_id)) not between 1 and 80 then raise exception 'Ungültige Raumdaten'; end if;
  loop tries:=tries+1; v_code:=public.game_room_code(); begin
    insert into public.game_rooms(code,game,host_player_id,max_players,state) values(v_code,p_game,p_player_id,greatest(2,least(12,p_max_players)),coalesce(p_state,'{}')) returning id into rid; exit;
    exception when unique_violation then if tries>12 then raise; end if; end; end loop;
  insert into public.game_room_members(room_id,player_id,player_name,is_host) values(rid,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Host'),24),true) returning game_room_members.member_token into tok;
  return query select rid,v_code,tok,0;
end $$;

create or replace function public.game_room_join(p_game text,p_code text,p_player_id text,p_player_name text)
returns table(room_id uuid,room_code text,member_token uuid,version int) language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; tok uuid; n int;
begin
  -- Secret-role games use their own token-checked joins. Never return their token
  -- through the generic room endpoint.
  if p_game is null or p_game not in ('connect4','estimation','party-spy','party-fake') then raise exception 'Für dieses Spiel bitte den eigenen Raumbeitritt verwenden.'; end if;
  select * into r from public.game_rooms where code=upper(trim(p_code)) and game=p_game for update;
  if r.id is null then raise exception 'Raum nicht gefunden'; end if;
  select count(*) into n from public.game_room_members where game_room_members.room_id=r.id;
  if n>=r.max_players and not exists(select 1 from public.game_room_members where game_room_members.room_id=r.id and player_id=p_player_id) then raise exception 'Raum ist voll'; end if;
  insert into public.game_room_members(room_id,player_id,player_name) values(r.id,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24))
  on conflict on constraint game_room_members_pkey do update set player_name=excluded.player_name,last_seen=now() returning game_room_members.member_token into tok;
  return query select r.id,r.code,tok,r.version;
end $$;

create or replace function public.game_room_set_state(p_room_id uuid,p_player_id text,p_member_token uuid,p_expected_version int,p_state jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare v int;
begin
  if not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) then raise exception 'Kein Raumzugriff'; end if;
  update public.game_rooms set state=coalesce(p_state,'{}'),version=version+1,updated_at=now() where id=p_room_id and version=p_expected_version returning version into v;
  if v is null then raise exception 'STATE_CONFLICT'; end if;
  update public.game_room_members set last_seen=now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  return v;
end $$;

create or replace function public.game_room_heartbeat(p_room_id uuid,p_player_id text,p_member_token uuid) returns void language sql security definer set search_path='' as $$
update public.game_room_members set last_seen=now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token $$;
create or replace function public.game_room_leave(p_room_id uuid,p_player_id text,p_member_token uuid) returns void language sql security definer set search_path='' as $$
delete from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token $$;

create or replace function public.party_start_round(p_room_id uuid,p_player_id text,p_member_token uuid,p_primary text,p_alternate text default null)
returns int language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; special text; next_round int; m record;
begin
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.host_player_id<>p_player_id or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token and is_host) then raise exception 'Nur der Host kann starten'; end if;
  if char_length(trim(p_primary))<2 then raise exception 'Inhalt fehlt'; end if;
  select player_id into special from public.game_room_members where room_id=p_room_id order by random() limit 1;
  next_round:=coalesce((r.state->>'round')::int,0)+1;
  delete from private.party_secrets where room_id=p_room_id and round_no=next_round;
  for m in select player_id from public.game_room_members where room_id=p_room_id loop
    insert into private.party_secrets values(p_room_id,m.player_id,next_round,case when m.player_id=special then 'special' else 'normal' end,
      case when m.player_id=special then coalesce(nullif(trim(p_alternate),''),'Du bist der Spion.') else trim(p_primary) end);
  end loop;
  update public.game_rooms set state=r.state||jsonb_build_object('phase','reveal','round',next_round,'game',r.game,'answers','{}'::jsonb,'votes','{}'::jsonb),version=version+1,updated_at=now() where id=p_room_id;
  return next_round;
end $$;

create or replace function public.party_get_secret(p_room_id uuid,p_player_id text,p_member_token uuid,p_round int)
returns table(role text,prompt text) language sql security definer set search_path='' stable as $$
select s.role,s.prompt from private.party_secrets s join public.game_room_members m on m.room_id=s.room_id and m.player_id=s.player_id
where s.room_id=p_room_id and s.player_id=p_player_id and s.round_no=p_round and m.member_token=p_member_token $$;

create or replace function public.party_finish_round(p_room_id uuid,p_player_id text,p_member_token uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; special text; voter record; caught int:=0; active_count int; scores jsonb;
begin
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.host_player_id<>p_player_id or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token and is_host) then raise exception 'Nur der Host kann auswerten'; end if;
  select player_id into special from private.party_secrets where room_id=p_room_id and round_no=(r.state->>'round')::int and role='special';
  scores:=coalesce(r.state->'scores','{}'::jsonb);
  select count(*) into active_count from public.game_room_members where room_id=p_room_id;
  for voter in select key as player_id,value #>> '{}' as target from jsonb_each(coalesce(r.state->'votes','{}'::jsonb)) loop
    if voter.target=special then caught:=caught+1;scores:=jsonb_set(scores,array[voter.player_id],to_jsonb(coalesce((scores->>voter.player_id)::int,0)+1),true);end if;
  end loop;
  if caught*2<greatest(active_count-1,1) then scores:=jsonb_set(scores,array[special],to_jsonb(coalesce((scores->>special)::int,0)+2),true);end if;
  update public.game_rooms set state=r.state||jsonb_build_object('phase','results','special',special,'scores',scores),version=version+1,updated_at=now() where id=p_room_id;
  update public.game_room_members m set score=coalesce((scores->>m.player_id)::int,0) where m.room_id=p_room_id;
end $$;

create or replace function public.party_submit_answer(p_room_id uuid,p_player_id text,p_member_token uuid,p_answer text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if char_length(trim(p_answer)) not between 1 and 160 or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) then raise exception 'Antwort nicht erlaubt'; end if;
  update public.game_rooms set state=jsonb_set(state,array['answers',p_player_id],to_jsonb(trim(p_answer)),true),version=version+1,updated_at=now() where id=p_room_id and game='party-fake' and state->>'phase'='reveal';
end $$;
create or replace function public.party_submit_vote(p_room_id uuid,p_player_id text,p_member_token uuid,p_target_player_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_target_player_id=p_player_id or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token) or not exists(select 1 from public.game_room_members where room_id=p_room_id and player_id=p_target_player_id) then raise exception 'Stimme nicht erlaubt'; end if;
  update public.game_rooms set state=jsonb_set(state,array['votes',p_player_id],to_jsonb(p_target_player_id),true),version=version+1,updated_at=now() where id=p_room_id and state->>'phase'='vote';
end $$;

create or replace function public.estimation_daily_number(p_day date default current_date) returns int language sql stable set search_path='' as $$
select mod(abs(('x'||substr(md5(p_day::text),1,8))::bit(32)::bigint),1001)::int $$;
create or replace function public.estimation_daily_submit(p_player_id text,p_player_name text,p_guess numeric,p_day date default current_date)
returns void language plpgsql security definer set search_path='' as $$
declare a int:=public.estimation_daily_number(p_day); d numeric; acc numeric;
begin d:=abs(p_guess-a);acc:=greatest(0,100-(d/greatest(abs(a),1))*100);
insert into public.estimation_daily_scores(day,player_id,player_name,guess,answer,difference,accuracy) values(p_day,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24),p_guess,a,d,acc)
on conflict(day,player_id) do update set player_name=excluded.player_name,guess=excluded.guess,answer=excluded.answer,difference=excluded.difference,accuracy=excluded.accuracy,created_at=now(); end $$;
create or replace function public.estimation_daily_leaderboard(p_day date default current_date)
returns table(player_name text,difference numeric,accuracy numeric) language sql stable security invoker set search_path='' as $$
select s.player_name,s.difference,s.accuracy from public.estimation_daily_scores s where s.day=p_day order by s.difference,s.created_at limit 50 $$;

revoke execute on function public.game_room_code(),public.game_room_create(text,text,text,jsonb,int),public.game_room_join(text,text,text,text),public.game_room_set_state(uuid,text,uuid,int,jsonb),public.game_room_heartbeat(uuid,text,uuid),public.game_room_leave(uuid,text,uuid),public.party_start_round(uuid,text,uuid,text,text),public.party_get_secret(uuid,text,uuid,int),public.party_finish_round(uuid,text,uuid),public.party_submit_answer(uuid,text,uuid,text),public.party_submit_vote(uuid,text,uuid,text),public.estimation_daily_number(date),public.estimation_daily_submit(text,text,numeric,date),public.estimation_daily_leaderboard(date) from public;
grant execute on function public.game_room_create(text,text,text,jsonb,int),public.game_room_join(text,text,text,text),public.game_room_set_state(uuid,text,uuid,int,jsonb),public.game_room_heartbeat(uuid,text,uuid),public.game_room_leave(uuid,text,uuid),public.party_start_round(uuid,text,uuid,text,text),public.party_get_secret(uuid,text,uuid,int),public.party_finish_round(uuid,text,uuid),public.party_submit_answer(uuid,text,uuid,text),public.party_submit_vote(uuid,text,uuid,text),public.estimation_daily_number(date),public.estimation_daily_submit(text,text,numeric,date),public.estimation_daily_leaderboard(date) to anon,authenticated;

do $$ begin alter publication supabase_realtime add table public.game_rooms; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.game_room_members; exception when duplicate_object then null; end $$;

-- ── Profilbilder je Mitglied (Migration 20261108210000_game_room_avatars.sql) ──
alter table public.game_room_members add column if not exists avatar text;
alter table public.game_room_members drop constraint if exists game_room_members_avatar_len;
alter table public.game_room_members add constraint game_room_members_avatar_len check (avatar is null or char_length(avatar) <= 80);
grant select(avatar) on public.game_room_members to anon, authenticated;

create or replace function public.game_room_set_avatar(p_room_id uuid, p_player_id text, p_member_token uuid, p_avatar text)
returns void language sql security definer set search_path='' as $$
  update public.game_room_members set avatar = nullif(left(trim(coalesce(p_avatar, '')), 80), '')
  where room_id = p_room_id and player_id = p_player_id and member_token = p_member_token
    and avatar is distinct from nullif(left(trim(coalesce(p_avatar, '')), 80), '') $$;
revoke execute on function public.game_room_set_avatar(uuid, text, uuid, text) from public;
grant execute on function public.game_room_set_avatar(uuid, text, uuid, text) to anon, authenticated;
