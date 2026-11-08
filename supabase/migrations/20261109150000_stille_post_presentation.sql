-- Bilderpost: Einstellung „Präsentationsmodus“ (present). Aus (Standard): Auflösung läuft automatisch durch und endet
-- von selbst. An: Host blättert nur weiter/zurück. Quelle: supabase/schema/64_stille_post.sql. Idempotent.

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
    'voting', private.tel_bool(i->'voting', private.tel_bool(o->'voting', false)),
    'present', private.tel_bool(i->'present', private.tel_bool(o->'present', false)));
end $$;

-- Schritt abschließen: fehlende Beiträge aus Entwürfen übernehmen, sonst überspringen; dann weiter
create or replace function private.tel_finalize(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare k int := coalesce((s->>'step')::int, 0); ord jsonb := coalesce(s->'order', '[]'::jsonb); n int; i int; a text; nm text;
  e private.tel_entries; kind text; steps int := coalesce((s->>'steps')::int, 0); has boolean; rv jsonb; now_ms bigint := private.tel_ms();
begin
  n := jsonb_array_length(ord);
  if n = 0 then return s || jsonb_build_object('phase', 'finished', 'deadline', null); end if;
  kind := case when k % 2 = 1 then 'drawing' else 'text' end;
  for i in 0..n - 1 loop
    a := ord->>((i + k) % n);
    nm := left(coalesce(s#>>array['profiles', a, 'n'], 'Spieler'), 24);
    select * into e from private.tel_entries where room_id = p_room and story = i and step = k;
    if e.room_id is not null and e.status <> 'draft' then continue; end if;
    has := e.room_id is not null and case when kind = 'text' then char_length(coalesce(e.body, '')) > 0
      else jsonb_typeof(e.drawing->'ops') = 'array' and jsonb_array_length(e.drawing->'ops') > 0 end;
    if has then
      update private.tel_entries set status = 'done', auto = true, submitted_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
        where room_id = p_room and story = i and step = k;
    else
      insert into private.tel_entries(room_id, story, step, author, author_name, kind, body, drawing, status, auto, submitted_at)
      values (p_room, i, k, a, nm, kind, case when k = 0 then private.tel_filler() end, null,
              case when k = 0 then 'filler' else 'skipped' end, true, pg_catalog.clock_timestamp())
      on conflict (room_id, story, step) do update set body = excluded.body, drawing = null, status = excluded.status,
        auto = true, submitted_at = excluded.submitted_at, updated_at = pg_catalog.clock_timestamp();
    end if;
  end loop;
  if k + 1 < steps then return private.tel_open_step(s, k + 1); end if;
  -- Alle Schritte gespielt → Auflösung: erste Geschichte, Startsatz sichtbar
  select coalesce(jsonb_agg(case when g = 0 then 1 else 0 end order by g), '[]'::jsonb) into rv from generate_series(0, n - 1) g;
  return (s - 'forced') || jsonb_build_object('phase', 'reveal', 'phaseStart', now_ms, 'deadline', null, 'done', '{}'::jsonb,
    'reveal', jsonb_build_object('story', 0, 'shown', 1, 'view', 'story', 'rv', rv,
      -- Präsentationsmodus: Host blättert; sonst läuft die Auflösung automatisch durch
      'auto', not coalesce((s#>>'{settings,present}')::boolean, false),
      'next', case when coalesce((s#>>'{settings,present}')::boolean, false) then null else now_ms + 5000 end));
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
          s := private.tel_after_reveal(p_room, s);     -- automatisch durchgelaufen → jeder schaut selbst weiter
          continue;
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

-- Präsentationsmodus: Host blättert die gemeinsame Auflösung weiter/zurück (alle sehen denselben Stand)
create or replace function public.tel_reveal(p_room_id uuid, p_player_id text, p_member_token uuid, p_action text, p_story int default null) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  s := r.state;
  if s->>'phase' <> 'reveal' then raise exception 'Gerade läuft keine Auflösung.'; end if;
  -- Nur im Präsentationsmodus, und nur weiter/zurück. Nach dem letzten Beitrag schaut sich jeder die Geschichten selbst an.
  if not coalesce((s#>>'{settings,present}')::boolean, false) then raise exception 'Die Auflösung läuft automatisch.'; end if;
  if p_action not in ('next', 'prev') then raise exception 'Nur weiter oder zurück möglich.'; end if;
  s := private.tel_reveal_apply(s, p_action, null);
  if s ? '_end' then s := private.tel_after_reveal(p_room_id, s - '_end'); end if;
  perform private.tel_write(p_room_id, s);
end $$;
