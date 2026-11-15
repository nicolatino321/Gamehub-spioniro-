-- Move an existing seat to a new device only after verifying account ownership.
-- Existing role/score/host flags and hidden round data stay attached to player_id.
-- Legacy token-only joins keep their original signatures for older clients.
create or replace function public.game_room_enter(
  p_game text,p_room_code text,p_player_id text,p_player_name text,p_avatar text,
  p_member_token uuid,p_username text,p_account_code text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare me public.accounts; r public.game_rooms; result jsonb;
begin
  me:=public._social_require_account(p_username,p_account_code);
  if p_player_id is distinct from (case when p_game='spioniro' then 'account:' else 'u:' end)||me.id::text or p_member_token is null then
    raise exception 'Dieser Platz gehört nicht zu deinem Konto.';
  end if;
  if p_game not in ('spioniro','draw','stille-post','geo') or p_game is null then raise exception 'Unbekanntes Spiel.'; end if;
  select * into r from public.game_rooms where game=p_game and code=upper(trim(p_room_code)) for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;

  -- The room lock serializes simultaneous entries, including pending join requests.
  -- Never disclose the previous device's token or add a second member row.
  update public.game_room_members set member_token=p_member_token
    where room_id=r.id and player_id=p_player_id and member_token<>p_member_token;
  if p_game='spioniro' then
    update private.spy_join_requests set member_token=p_member_token
      where room_id=r.id and player_id=p_player_id and member_token<>p_member_token;
    select to_jsonb(j) into result from public.spy_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  elsif p_game='draw' then
    select to_jsonb(j) into result from public.draw_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  elsif p_game='geo' then
    select to_jsonb(j) into result from public.geo_room_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  else
    select to_jsonb(j) into result from public.tel_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  end if;
  return result;
end $$;
revoke all on function public.game_room_enter(text,text,text,text,text,uuid,text,text) from public;
grant execute on function public.game_room_enter(text,text,text,text,text,uuid,text,text) to anon,authenticated;

notify pgrst,'reload schema';
