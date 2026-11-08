-- Bilder-Stille-Post: Sobald alle fertig sind, geht es immer sofort weiter (Einstellung „early“ entfällt).
-- Mit Zeitlimit kann der Host die Phase nicht mehr verkürzen; ohne Zeitlimit setzt tel_force eine 30-s-Frist.
-- Quelle: supabase/schema/64_stille_post.sql. Idempotent.

-- Einstellungen normalisieren (ungültige Werte → bisheriger Wert → Standard). Spiegel: games/stille-post/logic.js
create or replace function private.tel_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare i jsonb := coalesce(p_in, '{}'::jsonb); o jsonb := coalesce(p_old, '{}'::jsonb); tt int; dt int; st int;
begin
  tt := private.tel_int(i->'textTime', private.tel_int(o->'textTime', 60));
  if tt not in (30, 45, 60, 90) then tt := private.tel_int(o->'textTime', 60); end if;
  if tt not in (30, 45, 60, 90) then tt := 60; end if;
  dt := private.tel_int(i->'drawTime', private.tel_int(o->'drawTime', 120));
  if dt not in (60, 90, 120, 180) then dt := private.tel_int(o->'drawTime', 120); end if;
  if dt not in (60, 90, 120, 180) then dt := 120; end if;
  st := private.tel_int(i->'steps', private.tel_int(o->'steps', 0));
  if st <> 0 then st := greatest(2, least(20, st)); end if;
  return jsonb_build_object('textTime', tt, 'drawTime', dt,
    'noTimer', private.tel_bool(i->'noTimer', private.tel_bool(o->'noTimer', false)),
    'steps', st,
    'voting', private.tel_bool(i->'voting', private.tel_bool(o->'voting', false)));
end $$;

-- Zeitgesteuerte Übergänge. Muss unter Zeilensperre des Raums laufen; liefert den neuen State.
create or replace function private.tel_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ph text; now_ms bigint; dl bigint; guard int := 0; r jsonb; n int; steps int; nxt bigint;
begin
  loop
    guard := guard + 1; exit when guard > 25;
    ph := s->>'phase'; now_ms := private.tel_ms();
    if ph in ('write', 'draw', 'describe') then
      dl := (s->>'deadline')::bigint;
      -- Alle aktiven Spieler fertig → sofort weiter
      if private.tel_all_done(p_room, s) then s := private.tel_finalize(p_room, s); continue; end if;
      if dl is not null and now_ms >= dl + 2500 then s := private.tel_finalize(p_room, s); continue; end if;
      exit;
    elsif ph = 'reveal' then
      r := coalesce(s->'reveal', '{}'::jsonb);
      if coalesce((r->>'auto')::boolean, false) and (r->>'next') is not null and now_ms >= (r->>'next')::bigint then
        n := jsonb_array_length(coalesce(s->'order', '[]'::jsonb)); steps := coalesce((s->>'steps')::int, 1);
        if coalesce((r->>'story')::int, 0) >= n - 1 and coalesce((r->>'shown')::int, 1) >= steps then
          s := jsonb_set(s, '{reveal,auto}', 'false'::jsonb);     -- Diashow endet nach der letzten Geschichte
        else
          s := private.tel_reveal_apply(s, 'next', null);
          r := s->'reveal';
          -- Zeichnungen (ungerade Schritte) länger zeigen; nach einer fertigen Geschichte kurz durchatmen
          nxt := now_ms + case when ((r->>'shown')::int - 1) % 2 = 1 then 7000 else 4500 end
                        + case when (r->>'shown')::int >= steps then 2500 else 0 end;
          s := jsonb_set(s, '{reveal}', r || jsonb_build_object('auto', true, 'next', nxt));
        end if;
      end if;
      exit;
    elsif ph = 'vote' then
      if private.tel_all_voted(p_room, s) then s := private.tel_close_vote(p_room, s); continue; end if;
      exit;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

-- Host, nur ohne Zeitlimit: Frist setzen – alle, die noch nicht fertig sind, haben 30 s, dann wird automatisch abgegeben.
-- Mit Zeitlimit gibt es das nicht: niemand soll den anderen Zeit wegnehmen können.
create or replace function public.tel_force(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; now_ms bigint := private.tel_ms(); target bigint;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') then return; end if;
  if not coalesce((s#>>'{settings,noTimer}')::boolean, false) then
    raise exception 'Mit Zeitlimit endet die Runde von selbst – sobald alle fertig sind oder die Zeit abläuft.';
  end if;
  target := now_ms + 30000;
  if (s->>'deadline') is not null and (s->>'deadline')::bigint <= target then return; end if;
  s := (s - 'startAt') || jsonb_build_object('deadline', target, 'forced', true);
  perform private.tel_write(p_room_id, s);
end $$;
