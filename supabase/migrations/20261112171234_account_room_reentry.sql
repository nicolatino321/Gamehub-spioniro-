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

create or replace function public.draw_join(p_code text, p_player_id text, p_player_name text, p_avatar text, p_member_token uuid)
returns table(room_id uuid, room_code text, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; n int; v_name text; s jsonb; ph text;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name), ''), 'Gast'), 24);
  select * into r from public.game_rooms where code = upper(trim(p_code)) and game = 'draw' for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  perform pg_catalog.set_config('spioniro.draw_rpc', '1', true);
  s := r.state; ph := coalesce(s->>'phase', 'lobby');
  if coalesce(s->'kicked', '[]'::jsonb) ? p_player_id then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.game_room_members gm where gm.room_id = r.id and gm.player_id = p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then
      if p_player_id like 'u:%' or p_player_id like 'account:%' then
        raise exception 'Bitte tritt mit deinem angemeldeten Konto erneut bei.';
      end if;
      if m.last_seen > pg_catalog.now() - interval '30 seconds' then
        raise exception 'Du bist mit diesem Konto schon im Raum (anderes Gerät oder Tab).';
      end if;
      update public.game_room_members gm set member_token = p_member_token where gm.room_id = r.id and gm.player_id = p_player_id;
    end if;
    update public.game_room_members gm set player_name = v_name, last_seen = pg_catalog.now() where gm.room_id = r.id and gm.player_id = p_player_id;
  else
    -- Neue Spieler nur, solange keine Partie läuft (Lobby oder Endstand). Wiedereinstieg bleibt immer möglich.
    if ph not in ('lobby', 'final') then raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.'; end if;
    select count(*) into n from public.game_room_members gm where gm.room_id = r.id;
    if n >= r.max_players then raise exception 'Der Raum ist voll (max. 20 Spieler).'; end if;
    insert into public.game_room_members(room_id, player_id, player_name, member_token) values (r.id, p_player_id, v_name, p_member_token);
  end if;
  s := jsonb_set(s, array['profiles', p_player_id], jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80)), true);
  if ph not in ('lobby', 'final') and not (coalesce(s->'players', '[]'::jsonb) ? p_player_id)
     and not (coalesce(s->'spectators', '[]'::jsonb) ? p_player_id) then
    s := jsonb_set(s, '{spectators}', coalesce(s->'spectators', '[]'::jsonb) || to_jsonb(p_player_id));
  end if;
  perform private.draw_write(r.id, s);
  return query select r.id, r.code,
    case when ph in ('lobby', 'final') or coalesce(s->'players', '[]'::jsonb) ? p_player_id then 'player' else 'spectator' end;
end $$;

create or replace function public.tel_join(p_code text, p_player_id text, p_player_name text, p_avatar text, p_member_token uuid)
returns table(room_id uuid, room_code text, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; n int; v_name text; s jsonb; ph text; in_game boolean;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name), ''), 'Gast'), 24);
  select * into r from public.game_rooms where code = upper(trim(p_code)) and game = 'stille-post' for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  s := r.state; ph := coalesce(s->>'phase', 'lobby');
  in_game := coalesce(s->'order', '[]'::jsonb) ? p_player_id;
  if coalesce(s->'kicked', '[]'::jsonb) ? p_player_id then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.game_room_members gm where gm.room_id = r.id and gm.player_id = p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then
      if p_player_id like 'u:%' or p_player_id like 'account:%' then
        raise exception 'Bitte tritt mit deinem angemeldeten Konto erneut bei.';
      end if;
      if m.last_seen > pg_catalog.now() - interval '30 seconds' then
        raise exception 'Du bist mit diesem Konto schon im Raum (anderes Gerät oder Tab).';
      end if;
      update public.game_room_members gm set member_token = p_member_token where gm.room_id = r.id and gm.player_id = p_player_id;
    end if;
    update public.game_room_members gm set player_name = v_name, last_seen = pg_catalog.now(),
      avatar = nullif(left(coalesce(p_avatar, ''), 80), '') where gm.room_id = r.id and gm.player_id = p_player_id;
  else
    if ph not in ('lobby', 'finished') and not in_game then
      raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.';
    end if;
    select count(*) into n from public.game_room_members gm where gm.room_id = r.id;
    if n >= r.max_players then raise exception 'Der Raum ist voll (max. 20 Spieler).'; end if;
    insert into public.game_room_members(room_id, player_id, player_name, member_token, avatar)
    values (r.id, p_player_id, v_name, p_member_token, nullif(left(coalesce(p_avatar, ''), 80), ''));
  end if;
  s := jsonb_set(s, array['profiles', p_player_id], jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80)), true);
  perform private.tel_write(r.id, s);
  return query select r.id, r.code, case when ph in ('lobby', 'finished') or in_game then 'player' else 'spectator' end;
end $$;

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
  if p_game not in ('spioniro','draw','stille-post') or p_game is null then raise exception 'Unbekanntes Spiel.'; end if;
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
  else
    select to_jsonb(j) into result from public.tel_join(r.code,p_player_id,p_player_name,p_avatar,p_member_token) j;
  end if;
  return result;
end $$;
revoke all on function public.game_room_enter(text,text,text,text,text,uuid,text,text) from public;
grant execute on function public.game_room_enter(text,text,text,text,text,uuid,text,text) to anon,authenticated;

notify pgrst,'reload schema';
