-- Bilder-Stille-Post (game = 'stille-post') auf game_rooms – serverseitig autoritativ.
--
-- Ablauf (Zustandsautomat in state.phase):
--   lobby → write (Schritt 0: Startsatz) → draw → describe → draw → … → reveal → [vote] → finished
-- Schritt k: 0 = Startsatz, ungerade = Zeichnen, gerade > 0 = Bild beschreiben.
--
-- Zuordnung (deterministisch, nur serverseitig): Beim Start wird die Liste der aktiven Spieler zufällig
-- gemischt (state.order, N Spieler). Geschichte i gehört order[i]; in Schritt k bearbeitet sie
--   order[(i + k) mod N].
-- Jede Phase ist damit eine Permutation (jeder genau eine Aufgabe), niemand ist zweimal hintereinander
-- dran, und bei höchstens N Schritten trägt jeder pro Geschichte höchstens einmal bei.
-- Schritte je Geschichte: Einstellung steps (0 = automatisch = N), immer höchstens N.
--
-- Vertraulichkeit:
--   • Beiträge liegen nur in private.tel_entries. Während des Spiels liefert tel_get_task jedem Spieler
--     ausschließlich seinen aktuellen Auftrag samt dem letzten gültigen Beitrag SEINER Geschichte.
--   • Ganze Geschichten liefert tel_get_story erst ab der Auflösung – und während der Auflösung nur bis
--     zu dem Beitrag, den der Host schon enthüllt hat (state.reveal.rv je Geschichte).
--   • Abgegebene Beiträge sind endgültig (status <> 'draft' wird nie überschrieben).
--   • Stimmen liegen in private.tel_votes; öffentlich ist nur, wer schon abgestimmt hat.
--
-- Zeit, Ausfälle, Übersprungenes (Regel):
--   • Clients speichern laufend Entwürfe (tel_submit p_final=false) und geben bei Ablauf automatisch ab.
--   • Phase endet sofort, wenn alle aktiven Spieler fertig sind – spätestens bei Ablauf der Zeit (+2,5 s Kulanz).
--     Mit Zeitlimit kann niemand die Zeit der anderen verkürzen. Nur ohne Zeitlimit darf der Host eine Frist
--     setzen (tel_force: alle anderen haben dann noch 30 s), damit niemand ewig wartet.
--   • Beim Phasenende wird jeder fehlende Beitrag aus dem Entwurf übernommen; ohne Entwurf wird der
--     Schritt übersprungen (status 'skipped'). Ein fehlender Startsatz wird durch einen Zufallssatz ersetzt
--     (status 'filler') – jede Geschichte hat also immer einen Anfang.
--   • Zeichnen bekommt immer den letzten gültigen SATZ der Geschichte, Beschreiben die letzte gültige
--     ZEICHNUNG. Gibt es noch keine Zeichnung (die einzige wurde übersprungen), bekommt der Beschreiber den
--     letzten Satz und formuliert ihn mit eigenen Worten neu.
--   • Wer geht oder offline ist, behält seinen Platz in der Reihenfolge („freie Zuordnung“): Seine Aufgaben
--     werden übersprungen, die Geschichte selbst läuft weiter und geht nie verloren. Kommt er zurück
--     (gleicher Code), spielt er ab der aktuellen Phase wieder mit. Neue Spieler kommen nur in Lobby/Endstand dazu.
--   • Zeitgesteuerte Übergänge führt tel_sync aus (jeder Client ruft es regelmäßig; idempotent, unter Zeilensperre).
--
-- Auflösung: Standard = läuft automatisch für alle gleichzeitig durch (Zeichnungen 7 s, Sätze 4,5 s, am Ende jeder
-- Geschichte 2,5 s mehr). Einstellung present (Präsentationsmodus): Der Host blättert nur weiter/zurück. Nach dem
-- letzten Beitrag → Abstimmung (falls aktiviert) bzw. Endstand, wo sich jeder alle Geschichten selbst ansieht.
--
-- Mitglieds-Token erzeugt der Client (wie Zeichnen & Raten). Idempotent: mehrfach ausführbar.

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw','stille-post'));

-- ── Tabellen ─────────────────────────────────────────────────────────────────
create table if not exists private.tel_entries (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  story int not null check (story between 0 and 19),
  step int not null check (step between 0 and 19),
  author text not null,
  author_name text not null default '',
  kind text not null check (kind in ('text', 'drawing')),
  body text check (body is null or char_length(body) <= 200),
  drawing jsonb,
  status text not null default 'draft' check (status in ('draft', 'done', 'filler', 'skipped')),
  auto boolean not null default false,          -- bei Zeitablauf/Phasenende vom Server übernommen
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  submitted_at timestamptz,
  primary key (room_id, story, step)
);

create table if not exists private.tel_votes (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  voter text not null,
  story int not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_id, voter)
);

alter table private.tel_entries enable row level security;
alter table private.tel_votes enable row level security;
revoke all on private.tel_entries, private.tel_votes from public, anon, authenticated;

-- ── Schutz: Stille-Post-Räume nur über tel_*-RPCs ────────────────────────────
create or replace function private.tel_guard_room() returns trigger language plpgsql set search_path='' as $$
begin
  if ((tg_op = 'INSERT' and new.game = 'stille-post') or (tg_op = 'UPDATE' and old.game = 'stille-post'))
     and coalesce(pg_catalog.current_setting('spioniro.tel_rpc', true), '') <> '1' then
    raise exception 'Stille-Post-Räume nur über tel_*-RPCs';
  end if;
  return new;
end $$;
drop trigger if exists tel_guard_room on public.game_rooms;
create trigger tel_guard_room before insert or update on public.game_rooms
  for each row execute function private.tel_guard_room();

create or replace function private.tel_guard_member() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce(pg_catalog.current_setting('spioniro.tel_rpc', true), '') <> '1'
     and exists (select 1 from public.game_rooms r where r.id = new.room_id and r.game = 'stille-post') then
    raise exception 'Beitritt nur über tel_join';
  end if;
  return new;
end $$;
drop trigger if exists tel_guard_member on public.game_room_members;
create trigger tel_guard_member before insert on public.game_room_members
  for each row execute function private.tel_guard_member();

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
create or replace function private.tel_ms() returns bigint language sql volatile set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

create or replace function private.tel_int(p jsonb, p_default int) returns int language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) in ('number','string') and (p #>> '{}') ~ '^-?[0-9]{1,6}$'
    then (p #>> '{}')::int else p_default end $$;
create or replace function private.tel_bool(p jsonb, p_default boolean) returns boolean language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) = 'boolean' then (p #>> '{}')::boolean else p_default end $$;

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

-- Mitglied prüfen, Raum sperren, Heartbeat. Setzt das RPC-Flag für die Schutz-Trigger.
create or replace function private.tel_member(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'stille-post' for update;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

-- Nur lesen (ohne Sperre): Mitgliedschaft prüfen und Raum liefern
create or replace function private.tel_room_ro(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'stille-post';
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  return r;
end $$;

create or replace function private.tel_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = pg_catalog.now()
  where id = p_room returning version $$;

create or replace function private.tel_is_active(p_room uuid, p_player text, p_secs int default 30) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player
    and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs)) $$;

create or replace function private.tel_active(p_room uuid, p_secs int default 30) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at, m.player_id), '{}') from public.game_room_members m
  where m.room_id = p_room and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs) $$;

-- Host an das früheste aktive Mitglied übergeben, falls der Host weg/inaktiv ist
create or replace function private.tel_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id = p_room;
  if r.id is null or private.tel_is_active(p_room, r.host_player_id, 30) then return; end if;
  select m.player_id into next_host from public.game_room_members m where m.room_id = p_room
    order by (m.last_seen > pg_catalog.now() - interval '30 seconds') desc, m.joined_at, m.player_id limit 1;
  if next_host is null or next_host = r.host_player_id then return; end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  update public.game_room_members set is_host = (player_id = next_host) where room_id = p_room;
  update public.game_rooms set host_player_id = next_host, version = version + 1, updated_at = pg_catalog.now() where id = p_room;
end $$;

create or replace function private.tel_need_host(r public.game_rooms, p_player text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if r.host_player_id <> p_player then raise exception 'Nur der Host kann das.'; end if;
end $$;

-- Art eines Schritts: 0 = Startsatz, ungerade = Zeichnen, gerade = Beschreiben
create or replace function private.tel_kind(p_step int) returns text language sql immutable set search_path='' as $$
  select case when p_step = 0 then 'write' when p_step % 2 = 1 then 'draw' else 'describe' end $$;

-- Position (0-basiert) eines Spielers in der Reihenfolge, NULL = spielt nicht mit
create or replace function private.tel_pos(p_order jsonb, p_player text) returns int language sql immutable set search_path='' as $$
  select (o - 1)::int from jsonb_array_elements_text(coalesce(p_order, '[]'::jsonb)) with ordinality t(v, o) where v = p_player limit 1 $$;

-- Geschichte, die Spieler an Position p_pos in Schritt p_step bearbeitet (Umkehrung von order[(i + k) mod N])
create or replace function private.tel_story_for(p_pos int, p_step int, p_n int) returns int language sql immutable set search_path='' as $$
  select (((p_pos - p_step) % p_n) + p_n) % p_n $$;

-- Zufallssatz für fehlende Startsätze
create or replace function private.tel_filler() returns text language sql volatile set search_path='' as $$
  select a[1 + floor(random() * array_length(a, 1))::int] from (select array[
    'Ein Pinguin fährt mit einem Motorrad zum Mond.',
    'Oma tanzt mit einem Dinosaurier im Supermarkt.',
    'Ein Hund frisst eine Wolke aus Zuckerwatte.',
    'Ein Elefant versteckt sich hinter einer Laterne.',
    'Ein Schneemann sonnt sich am Strand.',
    'Eine Giraffe spielt Basketball gegen drei Hühner.',
    'Ein Roboter backt einen riesigen Geburtstagskuchen.',
    'Ein Pirat verliert sein Holzbein im Freizeitpark.',
    'Eine Katze fliegt mit einem Regenschirm über die Stadt.',
    'Ein Bär putzt sich mit einem Besen die Zähne.',
    'Ein Kaktus umarmt einen Luftballon.',
    'Ein Astronaut angelt im Swimmingpool nach Sternen.',
    'Ein Krokodil liest der Klasse eine Gutenachtgeschichte vor.',
    'Zwei Schnecken veranstalten ein Wettrennen auf der Autobahn.',
    'Ein Zauberer zieht eine Kuh aus seinem Hut.',
    'Ein Vampir trinkt Ketchup aus einer Kaffeetasse.',
    'Eine Ente fährt Skateboard in der Bibliothek.',
    'Ein Drache brät Würstchen auf einem Geburtstag.',
    'Ein Fisch macht Yoga auf einem Fahrrad.',
    'Ein Lehrer reitet auf einem Staubsauger durch den Flur.'] a) x $$;

-- Phase für Schritt p_step öffnen
create or replace function private.tel_open_step(s jsonb, p_step int) returns jsonb
language plpgsql volatile set search_path='' as $$
declare k text := private.tel_kind(p_step); secs int; now_ms bigint := private.tel_ms();
begin
  secs := case when k = 'draw' then coalesce((s#>>'{settings,drawTime}')::int, 120) else coalesce((s#>>'{settings,textTime}')::int, 60) end;
  return (s - 'forced' - 'startAt') || jsonb_build_object('phase', k, 'step', p_step, 'phaseStart', now_ms, 'secs', secs,
    'deadline', case when coalesce((s#>>'{settings,noTimer}')::boolean, false) then null else now_ms + secs * 1000 end,
    'done', '{}'::jsonb);
end $$;

-- Sind alle aktiven Mitspieler (in der Reihenfolge) mit dem aktuellen Schritt fertig?
create or replace function private.tel_all_done(p_room uuid, s jsonb) returns boolean
language sql stable security definer set search_path='' as $$
  select count(*) > 0 and bool_and(coalesce(s->'done', '{}'::jsonb) ? m.player_id)
  from public.game_room_members m
  where m.room_id = p_room and coalesce(s->'order', '[]'::jsonb) ? m.player_id
    and m.last_seen > pg_catalog.now() - interval '30 seconds' $$;

create or replace function private.tel_all_voted(p_room uuid, s jsonb) returns boolean
language sql stable security definer set search_path='' as $$
  select count(*) > 0 and bool_and(coalesce(s->'voted', '{}'::jsonb) ? m.player_id)
  from public.game_room_members m
  where m.room_id = p_room and coalesce(s->'order', '[]'::jsonb) ? m.player_id
    and m.last_seen > pg_catalog.now() - interval '30 seconds' $$;

-- Auflösung beenden → Abstimmung (falls aktiviert) oder Endstand
create or replace function private.tel_after_reveal(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n int := jsonb_array_length(coalesce(s->'order', '[]'::jsonb)); steps int := coalesce((s->>'steps')::int, 0); rv jsonb;
begin
  select coalesce(jsonb_agg(steps), '[]'::jsonb) into rv from generate_series(1, n);
  s := jsonb_set(s, '{reveal}', coalesce(s->'reveal', '{}'::jsonb) || jsonb_build_object('rv', rv, 'auto', false, 'next', null, 'view', 'overview'));
  if coalesce((s#>>'{settings,voting}')::boolean, false) then
    delete from private.tel_votes where room_id = p_room;
    return (s - 'result') || jsonb_build_object('phase', 'vote', 'phaseStart', private.tel_ms(), 'deadline', null, 'voted', '{}'::jsonb);
  end if;
  return (s - 'result') || jsonb_build_object('phase', 'finished', 'phaseStart', private.tel_ms(), 'deadline', null);
end $$;

-- Abstimmung auswerten → Endstand mit „Lustigste Geschichte“ (bei Gleichstand mehrere)
create or replace function private.tel_close_vote(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare counts jsonb; winners jsonb; total int;
begin
  select coalesce(jsonb_object_agg(x.story::text, x.c), '{}'::jsonb), coalesce(sum(x.c), 0)::int into counts, total
    from (select v.story, count(*)::int c from private.tel_votes v where v.room_id = p_room group by v.story) x;
  select coalesce(jsonb_agg(x.story order by x.story), '[]'::jsonb) into winners
    from (select v.story, count(*)::int c from private.tel_votes v where v.room_id = p_room group by v.story) x
    where x.c = (select max(c) from (select count(*)::int c from private.tel_votes v where v.room_id = p_room group by v.story) y);
  return s || jsonb_build_object('phase', 'finished', 'phaseStart', private.tel_ms(), 'deadline', null,
    'result', jsonb_build_object('counts', counts, 'winners', winners, 'votes', total));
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

-- Auflösung steuern (rein): next | prev | all | nextStory | prevStory | story | overview | auto
-- Rückgabe = neuer State; Schlüssel '_end' = Ende der Auflösung erreicht (Aufrufer schließt ab).
create or replace function private.tel_reveal_apply(s jsonb, p_action text, p_story int default null) returns jsonb
language plpgsql volatile set search_path='' as $$
declare r jsonb := coalesce(s->'reveal', '{}'::jsonb); n int := jsonb_array_length(coalesce(s->'order', '[]'::jsonb));
  steps int := coalesce((s->>'steps')::int, 1); st int; sh int; rv jsonb; fin boolean := false; view text := 'story'; now_ms bigint := private.tel_ms();
begin
  st := greatest(0, least(n - 1, coalesce((r->>'story')::int, 0)));
  sh := greatest(1, least(steps, coalesce((r->>'shown')::int, 1)));
  rv := coalesce(r->'rv', '[]'::jsonb);
  if p_action = 'next' then
    if r->>'view' = 'overview' then null;                     -- aus der Übersicht zurück zur aktuellen Geschichte
    elsif sh < steps then sh := sh + 1;
    elsif st < n - 1 then st := st + 1; sh := greatest(1, coalesce((rv->>st)::int, 0));
    else fin := true; end if;
  elsif p_action = 'prev' then
    if r->>'view' = 'overview' then null;
    elsif sh > 1 then sh := sh - 1;
    elsif st > 0 then st := st - 1; sh := greatest(1, coalesce((rv->>st)::int, 1)); end if;
  elsif p_action = 'all' then sh := steps;
  elsif p_action = 'nextStory' then
    if st < n - 1 then st := st + 1; sh := greatest(1, coalesce((rv->>st)::int, 0)); else fin := true; end if;
  elsif p_action = 'prevStory' then
    if st > 0 then st := st - 1; sh := greatest(1, coalesce((rv->>st)::int, 0)); end if;
  elsif p_action = 'story' then
    st := greatest(0, least(n - 1, coalesce(p_story, st))); sh := greatest(1, coalesce((rv->>st)::int, 0));
  elsif p_action = 'overview' then view := 'overview';
  elsif p_action = 'auto' then
    return jsonb_set(s, '{reveal}', r || jsonb_build_object('auto', not coalesce((r->>'auto')::boolean, false), 'next', now_ms + 1800, 'view', 'story'));
  else
    raise exception 'Unbekannte Aktion.';
  end if;
  if jsonb_array_length(rv) > st then
    rv := jsonb_set(rv, array[st::text], to_jsonb(greatest(coalesce((rv->>st)::int, 0), sh)));
  end if;
  r := r || jsonb_build_object('story', st, 'shown', sh, 'rv', rv, 'view', view, 'at', now_ms);
  if view = 'overview' or fin then r := r || jsonb_build_object('auto', false); end if;
  s := jsonb_set(s, '{reveal}', r);
  if fin then s := s || jsonb_build_object('_end', true); end if;
  return s;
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

-- ── Öffentliche RPCs ─────────────────────────────────────────────────────────
create or replace function public.tel_create(p_player_id text, p_player_name text, p_avatar text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0; v_name text := left(coalesce(nullif(trim(p_player_name), ''), 'Host'), 24);
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  perform pg_catalog.set_config('spioniro.tel_rpc', '1', true);
  -- Aufräumen: verwaiste Räume (6 h ohne Änderung, niemand mehr da)
  delete from public.game_rooms g where g.game = 'stille-post' and g.updated_at < pg_catalog.now() - interval '6 hours'
    and not exists (select 1 from public.game_room_members m where m.room_id = g.id and m.last_seen > pg_catalog.now() - interval '10 minutes');
  loop
    tries := tries + 1; v_code := public.game_room_code();
    begin
      insert into public.game_rooms(code, game, host_player_id, max_players, state)
      values (v_code, 'stille-post', p_player_id, 20, jsonb_build_object('v', 1, 'phase', 'lobby', 'step', 0, 'steps', 0,
        'settings', private.tel_settings(p_settings),
        'profiles', jsonb_build_object(p_player_id, jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80))),
        'ready', '{}'::jsonb, 'order', '[]'::jsonb, 'done', '{}'::jsonb, 'kicked', '[]'::jsonb))
      returning id into rid;
      exit;
    exception when unique_violation then if tries > 12 then raise; end if;
    end;
  end loop;
  insert into public.game_room_members(room_id, player_id, player_name, is_host, member_token, avatar)
  values (rid, p_player_id, v_name, true, p_member_token, nullif(left(coalesce(p_avatar, ''), 80), ''));
  return query select rid, v_code;
end $$;

-- status: 'player' | 'spectator'. Neue Spieler nur in Lobby/Endstand; Mitspieler der laufenden Partie
-- dürfen jederzeit zurück (auch nach „Verlassen“ – ihr Platz in der Reihenfolge bleibt).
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

-- Heartbeat + zeitgesteuerte Übergänge. Liefert die Serverzeit (Uhrenabgleich).
create or replace function public.tel_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := private.tel_advance(p_room_id, r.state);
  if s is distinct from r.state then perform private.tel_write(p_room_id, s); end if;
  perform private.tel_fix_host(p_room_id);
  return jsonb_build_object('now', private.tel_ms());
end $$;

create or replace function public.tel_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  delete from public.game_room_members where room_id = p_room_id and player_id = p_player_id;
  if not exists (select 1 from public.game_room_members where room_id = p_room_id) then
    delete from public.game_rooms where id = p_room_id; return;
  end if;
  s := r.state #- array['ready', p_player_id];
  s := private.tel_advance(p_room_id, s);    -- z. B. warten jetzt alle nur noch auf den Gehenden
  perform private.tel_write(p_room_id, s);
  if r.host_player_id = p_player_id then
    update public.game_room_members set is_host = false where room_id = p_room_id;
    perform private.tel_fix_host(p_room_id);
  end if;
end $$;

create or replace function public.tel_ready(p_room_id uuid, p_player_id text, p_member_token uuid, p_ready boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' not in ('lobby', 'finished') then return; end if;
  perform private.tel_write(p_room_id, jsonb_set(r.state, array['ready', p_player_id], to_jsonb(coalesce(p_ready, false)), true));
end $$;

create or replace function public.tel_configure(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'finished') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  perform private.tel_write(p_room_id, jsonb_set(r.state, '{settings}', private.tel_settings(p_settings, r.state->'settings')));
end $$;

create or replace function public.tel_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id = p_room_id and player_id = p_target;
  s := r.state #- array['ready', p_target];
  s := jsonb_set(s, '{kicked}', coalesce(s->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  s := private.tel_advance(p_room_id, s);
  perform private.tel_write(p_room_id, s);
end $$;

-- Partie starten (aus Lobby oder Endstand): Reihenfolge mischen, Schrittzahl festlegen, Startsatz-Phase
create or replace function public.tel_start(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; act text[]; ord jsonb; n int; st int; steps int;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'finished') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.tel_active(p_room_id, 30);
  n := coalesce(array_length(act, 1), 0);
  if n < 3 then raise exception 'Mindestens 3 Spieler nötig.'; end if;
  if n > 20 then raise exception 'Höchstens 20 Spieler.'; end if;
  select jsonb_agg(x order by random()) into ord from unnest(act) x;
  st := coalesce((r.state#>>'{settings,steps}')::int, 0);
  steps := case when st = 0 then n else least(n, st) end;
  delete from private.tel_entries where room_id = p_room_id;
  delete from private.tel_votes where room_id = p_room_id;
  s := (r.state - 'reveal' - 'result' - 'voted' - '_end') || jsonb_build_object('order', ord, 'steps', steps, 'ready', '{}'::jsonb,
    'round', coalesce((r.state->>'round')::int, 0) + 1);
  s := private.tel_open_step(s, 0);
  -- 3 s Countdown vor dem ersten Schritt
  s := s || jsonb_build_object('startAt', (s->>'phaseStart')::bigint + 3000,
    'deadline', case when s->>'deadline' is null then null else (s->>'deadline')::bigint + 3000 end);
  perform private.tel_write(p_room_id, s);
end $$;

create or replace function public.tel_to_lobby(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' <> 'finished' then return; end if;
  perform private.tel_write(p_room_id, r.state || jsonb_build_object('phase', 'lobby', 'ready', '{}'::jsonb));
end $$;

-- Aktueller Auftrag des Spielers + ausschließlich der letzte gültige Beitrag seiner Geschichte
create or replace function public.tel_get_task(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; k int; ord jsonb; n int; pos int; v_story int; kind text;
  prev private.tel_entries; mine private.tel_entries; res jsonb; rephrase boolean := false;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') then return jsonb_build_object('phase', s->>'phase'); end if;
  k := (s->>'step')::int; ord := coalesce(s->'order', '[]'::jsonb); n := jsonb_array_length(ord);
  pos := private.tel_pos(ord, p_player_id);
  if pos is null or n = 0 then return jsonb_build_object('phase', s->>'phase', 'step', k, 'spectator', true); end if;
  v_story := private.tel_story_for(pos, k, n);
  kind := private.tel_kind(k);
  select * into mine from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step = k;
  res := jsonb_build_object('phase', s->>'phase', 'step', k, 'story', v_story, 'kind', kind,
    'submitted', mine.room_id is not null and mine.status <> 'draft');
  if mine.room_id is not null and mine.status = 'draft' then
    res := res || jsonb_build_object('draft', case when mine.kind = 'text' then to_jsonb(mine.body) else mine.drawing end);
  end if;
  if k > 0 then
    if kind = 'draw' then
      select * into prev from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step < k
        and e.kind = 'text' and e.status in ('done', 'filler') order by e.step desc limit 1;
    else
      select * into prev from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step < k
        and e.kind = 'drawing' and e.status = 'done' order by e.step desc limit 1;
      if prev.room_id is null then
        rephrase := true;
        select * into prev from private.tel_entries e where e.room_id = p_room_id and e.story = v_story and e.step < k
          and e.kind = 'text' and e.status in ('done', 'filler') order by e.step desc limit 1;
      end if;
    end if;
    res := res || jsonb_build_object('prompt', jsonb_build_object('kind', prev.kind, 'text', prev.body, 'drawing', prev.drawing, 'rephrase', rephrase));
  end if;
  return res;
end $$;

-- Beitrag speichern (p_final=false: Entwurf, jederzeit überschreibbar) oder endgültig abgeben (p_final=true).
-- result: done | saved | already (schon abgegeben) | closed (Schritt schon vorbei)
create or replace function public.tel_submit(p_room_id uuid, p_player_id text, p_member_token uuid, p_step int,
  p_text text default null, p_drawing jsonb default null, p_final boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; k int; ord jsonb; n int; pos int; v_story int; kind text; e private.tel_entries;
  txt text; nm text; drw jsonb := null; v_status text;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' not in ('write', 'draw', 'describe') or (s->>'step')::int is distinct from p_step then
    return jsonb_build_object('result', 'closed');
  end if;
  k := p_step; ord := coalesce(s->'order', '[]'::jsonb); n := jsonb_array_length(ord);
  pos := private.tel_pos(ord, p_player_id);
  if pos is null then raise exception 'Du spielst in dieser Partie nicht mit.'; end if;
  v_story := private.tel_story_for(pos, k, n);
  kind := case when k % 2 = 1 then 'drawing' else 'text' end;
  select * into e from private.tel_entries where room_id = p_room_id and story = v_story and step = k for update;
  if e.room_id is not null and e.status <> 'draft' then return jsonb_build_object('result', 'already'); end if;
  if kind = 'text' then
    txt := left(trim(pg_catalog.regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 200);
    if p_final and txt = '' then raise exception 'Schreib zuerst einen Satz.'; end if;
  else
    drw := coalesce(p_drawing, '{"ops":[]}'::jsonb);
    if jsonb_typeof(drw) <> 'object' or jsonb_typeof(drw->'ops') is distinct from 'array' then raise exception 'Ungültige Zeichnung.'; end if;
    if char_length(drw::text) > 450000 or jsonb_array_length(drw->'ops') > 4000 then raise exception 'Die Zeichnung ist zu groß.'; end if;
    if exists (select 1 from jsonb_array_elements(drw->'ops') o where jsonb_typeof(o) <> 'object' or coalesce(o->>'k', '') not in ('s', 'f', 'c')) then
      raise exception 'Ungültige Zeichnung.';
    end if;
    drw := jsonb_build_object('v', 1, 'ops', drw->'ops');
    if p_final and jsonb_array_length(drw->'ops') = 0 then raise exception 'Zeichne zuerst etwas.'; end if;
  end if;
  nm := left(coalesce(s#>>array['profiles', p_player_id, 'n'], 'Spieler'), 24);
  v_status := case when p_final then 'done' else 'draft' end;
  insert into private.tel_entries(room_id, story, step, author, author_name, kind, body, drawing, status, submitted_at)
  values (p_room_id, v_story, k, p_player_id, nm, case when kind = 'text' then 'text' else 'drawing' end,
          case when kind = 'text' then txt end, drw, v_status, case when p_final then pg_catalog.clock_timestamp() end)
  on conflict (room_id, story, step) do update set author = excluded.author, author_name = excluded.author_name,
    body = excluded.body, drawing = excluded.drawing, status = excluded.status, submitted_at = excluded.submitted_at,
    updated_at = pg_catalog.clock_timestamp();
  if p_final then
    s := jsonb_set(s, array['done', p_player_id], 'true'::jsonb, true);
    s := private.tel_advance(p_room_id, s);
    perform private.tel_write(p_room_id, s);
    return jsonb_build_object('result', 'done');
  end if;
  return jsonb_build_object('result', 'saved');
end $$;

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

-- Eine Geschichte (ab Schritt p_from) – erst ab der Auflösung und nur so weit, wie schon enthüllt
create or replace function public.tel_get_story(p_room_id uuid, p_player_id text, p_member_token uuid, p_story int, p_from int default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; lim int; ph text;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  s := r.state; ph := s->>'phase';
  if ph not in ('reveal', 'vote', 'finished') then raise exception 'Die Geschichten werden erst bei der Auflösung gezeigt.'; end if;
  if p_story is null or p_story < 0 or p_story >= jsonb_array_length(coalesce(s->'order', '[]'::jsonb)) then raise exception 'Unbekannte Geschichte.'; end if;
  lim := case when ph = 'reveal' then coalesce((s#>>array['reveal', 'rv', p_story::text])::int, 0) else coalesce((s->>'steps')::int, 0) end;
  return jsonb_build_object('story', p_story, 'upto', lim, 'entries', coalesce((
    select jsonb_agg(jsonb_build_object('step', e.step, 'author', e.author, 'name', e.author_name, 'kind', e.kind,
      'text', e.body, 'drawing', e.drawing, 'status', e.status, 'auto', e.auto, 'at', e.submitted_at) order by e.step)
    from private.tel_entries e where e.room_id = p_room_id and e.story = p_story and e.step >= greatest(0, coalesce(p_from, 0))
      and e.step < lim and e.status <> 'draft'), '[]'::jsonb));
end $$;

-- Lieblingsgeschichte wählen (eine Stimme, bis zum Ende änderbar, nicht die eigene)
create or replace function public.tel_vote(p_room_id uuid, p_player_id text, p_member_token uuid, p_story int) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; ord jsonb;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  s := r.state; ord := coalesce(s->'order', '[]'::jsonb);
  if s->>'phase' <> 'vote' then raise exception 'Gerade läuft keine Abstimmung.'; end if;
  if not ord ? p_player_id then raise exception 'Nur Mitspieler können abstimmen.'; end if;
  if p_story is null or p_story < 0 or p_story >= jsonb_array_length(ord) then raise exception 'Unbekannte Geschichte.'; end if;
  if ord->>p_story = p_player_id then raise exception 'Deine eigene Geschichte kannst du nicht wählen.'; end if;
  insert into private.tel_votes(room_id, voter, story) values (p_room_id, p_player_id, p_story)
    on conflict (room_id, voter) do update set story = excluded.story, created_at = pg_catalog.clock_timestamp();
  s := jsonb_set(s, array['voted', p_player_id], 'true'::jsonb, true);
  s := private.tel_advance(p_room_id, s);
  perform private.tel_write(p_room_id, s);
end $$;

create or replace function public.tel_end_vote(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_member(p_room_id, p_player_id, p_member_token);
  perform private.tel_need_host(r, p_player_id);
  if r.state->>'phase' <> 'vote' then return; end if;
  perform private.tel_write(p_room_id, private.tel_close_vote(p_room_id, r.state));
end $$;

-- Eigene Stimme (für die Anzeige nach Neuladen)
create or replace function public.tel_my_vote(p_room_id uuid, p_player_id text, p_member_token uuid) returns int
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  return (select v.story from private.tel_votes v where v.room_id = p_room_id and v.voter = p_player_id);
end $$;

-- Kurzfassung aller Geschichten (Übersicht, Abstimmung, Endstand): erster und letzter Satz, ohne Zeichnungen.
-- Während der Auflösung nur, soweit schon enthüllt.
create or replace function public.tel_story_heads(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; ph text; n int; steps int;
begin
  r := private.tel_room_ro(p_room_id, p_player_id, p_member_token);
  s := r.state; ph := s->>'phase';
  if ph not in ('reveal', 'vote', 'finished') then raise exception 'Die Geschichten werden erst bei der Auflösung gezeigt.'; end if;
  n := jsonb_array_length(coalesce(s->'order', '[]'::jsonb)); steps := coalesce((s->>'steps')::int, 0);
  return coalesce((select jsonb_agg(jsonb_build_object('story', x.g, 'owner', s->'order'->>x.g, 'upto', x.lim,
      'first', (select e.body from private.tel_entries e where e.room_id = p_room_id and e.story = x.g and e.step = 0 and x.lim > 0),
      'last', (select jsonb_build_object('step', e.step, 'text', e.body, 'name', e.author_name) from private.tel_entries e
               where e.room_id = p_room_id and e.story = x.g and e.step > 0 and e.step < x.lim and e.kind = 'text' and e.status = 'done'
               order by e.step desc limit 1),
      'drawings', (select count(*) from private.tel_entries e where e.room_id = p_room_id and e.story = x.g and e.step < x.lim and e.kind = 'drawing' and e.status = 'done'),
      'skipped', (select count(*) from private.tel_entries e where e.room_id = p_room_id and e.story = x.g and e.step < x.lim and e.status = 'skipped'))
    order by x.g)
    from (select g, case when ph = 'reveal' then coalesce((s#>>array['reveal', 'rv', g::text])::int, 0) else steps end lim
          from generate_series(0, n - 1) g) x), '[]'::jsonb);
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function
  private.tel_guard_room(), private.tel_guard_member(), private.tel_ms(), private.tel_int(jsonb, int), private.tel_bool(jsonb, boolean),
  private.tel_settings(jsonb, jsonb), private.tel_member(uuid, text, uuid), private.tel_room_ro(uuid, text, uuid),
  private.tel_write(uuid, jsonb), private.tel_is_active(uuid, text, int), private.tel_active(uuid, int), private.tel_fix_host(uuid),
  private.tel_need_host(public.game_rooms, text), private.tel_kind(int), private.tel_pos(jsonb, text), private.tel_story_for(int, int, int),
  private.tel_filler(), private.tel_open_step(jsonb, int), private.tel_all_done(uuid, jsonb), private.tel_all_voted(uuid, jsonb),
  private.tel_after_reveal(uuid, jsonb), private.tel_close_vote(uuid, jsonb), private.tel_finalize(uuid, jsonb),
  private.tel_reveal_apply(jsonb, text, int), private.tel_advance(uuid, jsonb)
  from public, anon, authenticated;
revoke execute on function
  public.tel_create(text, text, text, uuid, jsonb), public.tel_join(text, text, text, text, uuid), public.tel_sync(uuid, text, uuid),
  public.tel_leave(uuid, text, uuid), public.tel_ready(uuid, text, uuid, boolean), public.tel_configure(uuid, text, uuid, jsonb),
  public.tel_kick(uuid, text, uuid, text), public.tel_start(uuid, text, uuid), public.tel_to_lobby(uuid, text, uuid),
  public.tel_get_task(uuid, text, uuid), public.tel_submit(uuid, text, uuid, int, text, jsonb, boolean), public.tel_force(uuid, text, uuid),
  public.tel_reveal(uuid, text, uuid, text, int), public.tel_get_story(uuid, text, uuid, int, int), public.tel_vote(uuid, text, uuid, int),
  public.tel_end_vote(uuid, text, uuid), public.tel_my_vote(uuid, text, uuid), public.tel_story_heads(uuid, text, uuid)
  from public;
grant execute on function
  public.tel_create(text, text, text, uuid, jsonb), public.tel_join(text, text, text, text, uuid), public.tel_sync(uuid, text, uuid),
  public.tel_leave(uuid, text, uuid), public.tel_ready(uuid, text, uuid, boolean), public.tel_configure(uuid, text, uuid, jsonb),
  public.tel_kick(uuid, text, uuid, text), public.tel_start(uuid, text, uuid), public.tel_to_lobby(uuid, text, uuid),
  public.tel_get_task(uuid, text, uuid), public.tel_submit(uuid, text, uuid, int, text, jsonb, boolean), public.tel_force(uuid, text, uuid),
  public.tel_reveal(uuid, text, uuid, text, int), public.tel_get_story(uuid, text, uuid, int, int), public.tel_vote(uuid, text, uuid, int),
  public.tel_end_vote(uuid, text, uuid), public.tel_my_vote(uuid, text, uuid), public.tel_story_heads(uuid, text, uuid)
  to anon, authenticated;
