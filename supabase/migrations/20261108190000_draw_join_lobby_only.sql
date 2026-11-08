-- Zeichnen & Raten: Beitritt neuer Spieler nur, solange keine Partie läuft (Wiedereinstieg bleibt möglich).
-- Ersetzt public.draw_join aus 20261108160000_draw_guess.sql; Quelle: supabase/schema/62_draw_guess.sql
-- status: 'player'. Neue Spieler nur in Lobby/Endstand; während der Partie nur Wiedereinstieg bekannter Mitglieder.
-- ('spectator' bleibt als Rückfall für Altbestände, entsteht aber nicht mehr neu.)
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
