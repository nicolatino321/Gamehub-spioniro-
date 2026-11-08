-- Bilderpost: Abgabe zurücknehmen („Doch noch ändern“). Quelle: supabase/schema/64_stille_post.sql
-- „Fertig“ zurücknehmen (wie bei Gartic Phone „Bearbeiten“): solange der Schritt läuft und noch nicht alle fertig sind
-- (dann ist die Phase schon weiter), wird die eigene Abgabe wieder zum Entwurf. Kurz vor Ablauf (< 1,5 s) nicht mehr,
-- damit der Client noch automatisch abgeben kann.
create or replace function public.tel_unsubmit(p_room_id uuid, p_player_id text, p_member_token uuid, p_step int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; ord jsonb; n int; pos int; v_story int; e private.tel_entries;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') or (s->>'step')::int is distinct from p_step then
    return jsonb_build_object('result', 'closed');
  end if;
  if (s->>'deadline') is not null and private.tel_ms() >= (s->>'deadline')::bigint - 1500 then
    return jsonb_build_object('result', 'late');
  end if;
  ord := coalesce(s->'order', '[]'::jsonb); n := jsonb_array_length(ord);
  pos := private.tel_pos(ord, p_player_id);
  if pos is null then raise exception 'Du spielst in dieser Partie nicht mit.'; end if;
  v_story := private.tel_story_for(pos, p_step, n);
  update private.tel_entries set status = 'draft', submitted_at = null, updated_at = pg_catalog.clock_timestamp()
    where room_id = p_room_id and story = v_story and step = p_step and author = p_player_id and status = 'done'
    returning * into e;
  if e.room_id is null then return jsonb_build_object('result', 'none'); end if;
  s := s #- array['done', p_player_id];
  perform private.tel_write(p_room_id, s);
  return jsonb_build_object('result', 'reopened', 'text', e.body, 'drawing', e.drawing);
end $$;
revoke execute on function public.tel_unsubmit(uuid, text, uuid, int) from public;
grant execute on function public.tel_unsubmit(uuid, text, uuid, int) to anon, authenticated;
