-- =============================================================================
-- GEOGUESSR ONLINE – Lobbys gegen andere (game_rooms mit game = 'geo')
-- =============================================================================
-- Der Spielstand liegt wie bei 4 Gewinnt vollständig in game_rooms.state und wird von den Clients über
-- game_room_set_state (optimistisches Sperren per Version) fortgeschrieben – siehe games/geo/online.js.
-- Einstellungen je Lobby: Runden (3/5/10), Zeit je Runde, Bewegung, Leben (Battle-Royale: wer am weitesten
-- daneben liegt, verliert ein Leben). Keine Bestenlisten-Wertung, deshalb keine serverseitige Nachrechnung.
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw','stille-post','geo'));

-- Generische Raum-RPCs (55_game_rooms.sql) kennen nur ihre Spiele – hier um 'geo' erweitert (gleicher Rumpf).
create or replace function public.game_room_create(p_game text,p_player_id text,p_player_name text,p_state jsonb default '{}'::jsonb,p_max_players int default 8)
returns table(room_id uuid,room_code text,member_token uuid,version int) language plpgsql security definer set search_path='' as $$
declare rid uuid; v_code text; tok uuid; tries int:=0;
begin
  if p_game not in ('connect4','estimation','party-spy','party-fake','geo') or char_length(trim(p_player_id)) not between 1 and 80 then raise exception 'Ungültige Raumdaten'; end if;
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
  if p_game is null or p_game not in ('connect4','estimation','party-spy','party-fake','geo') then raise exception 'Für dieses Spiel bitte den eigenen Raumbeitritt verwenden.'; end if;
  select * into r from public.game_rooms where code=upper(trim(p_code)) and game=p_game for update;
  if r.id is null then raise exception 'Raum nicht gefunden'; end if;
  select count(*) into n from public.game_room_members where game_room_members.room_id=r.id;
  if n>=r.max_players and not exists(select 1 from public.game_room_members where game_room_members.room_id=r.id and player_id=p_player_id) then raise exception 'Raum ist voll'; end if;
  insert into public.game_room_members(room_id,player_id,player_name) values(r.id,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24))
  on conflict on constraint game_room_members_pkey do update set player_name=excluded.player_name,last_seen=now() returning game_room_members.member_token into tok;
  return query select r.id,r.code,tok,r.version;
end $$;
