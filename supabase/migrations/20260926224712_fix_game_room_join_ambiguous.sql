-- RETURNS TABLE exposes room_id as a PL/pgSQL variable. Naming it in the
-- ON CONFLICT target raises SQLSTATE 42702, so address the PK by name.
create or replace function public.game_room_join(p_game text,p_code text,p_player_id text,p_player_name text)
returns table(room_id uuid,room_code text,member_token uuid,version int)
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; tok uuid; n int;
begin
  select * into r from public.game_rooms where code=upper(trim(p_code)) and game=p_game for update;
  if r.id is null then raise exception 'Raum nicht gefunden'; end if;
  select count(*) into n from public.game_room_members m where m.room_id=r.id;
  if n>=r.max_players and not exists(select 1 from public.game_room_members m where m.room_id=r.id and m.player_id=p_player_id) then raise exception 'Raum ist voll'; end if;
  insert into public.game_room_members(room_id,player_id,player_name)
  values(r.id,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24))
  on conflict on constraint game_room_members_pkey
  do update set player_name=excluded.player_name,last_seen=now()
  returning game_room_members.member_token into tok;
  return query select r.id,r.code,tok,r.version;
end $$;
