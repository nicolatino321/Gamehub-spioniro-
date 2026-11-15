-- Zeichnen & Raten (game = 'draw') auf game_rooms – serverseitig autoritativ.
--
-- Ablauf je Zug: choose (Zeichner wählt aus Vorschlägen, 10 s) → draw (Zeichenzeit) → turnEnd (7 s
-- Auflösung) → nächster Zeichner. Eine Runde = jeder Spieler zeichnet einmal. Danach final.
--
-- Vertraulichkeit/Autorität:
--   • Wortvorschläge, gewähltes Wort und Alternativen liegen nur in private.draw_turns.
--     Der Zeichner erhält sie über draw_get_secret (Token-Prüfung), alle anderen nur die Maske.
--   • Antworten prüft draw_guess (Normalisierung, Synonyme, „Fast richtig!“). Punkte, Reihenfolge
--     (Eingang unter Zeilensperre) und Doppelwertungen (PK auf draw_guesses) entscheidet der Server.
--   • Zeichen-Ops darf nur der aktuelle Zeichner im laufenden Zug schreiben (draw_ops_add).
--   • Zeitgesteuerte Übergänge (Auto-Wahl, Hinweise, Zeitablauf, Zeichner weg) führt draw_sync aus,
--     das jeder Client regelmäßig aufruft (idempotent, unter Zeilensperre).
--   • Ein Trigger sperrt Draw-Räume für die generischen RPCs (game_room_set_state/-join).
--
-- Mitglieds-Token erzeugt der Client selbst (wie Spion-Online): Wiederbeitritt nur mit demselben
-- Token – außer die alte Sitzung ist seit über 30 s inaktiv (Gerätewechsel nach Absturz).
-- Wortliste: supabase/seed/draw_words.sql (generiert aus supabase/seed/draw/words_de.mjs).
-- Idempotent: mehrfach ausführbar.

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw'));
alter table public.game_rooms drop constraint if exists game_rooms_max_players_check;
alter table public.game_rooms add constraint game_rooms_max_players_check check (max_players between 2 and 20);

-- ── Tabellen ─────────────────────────────────────────────────────────────────
create table if not exists private.draw_words (
  id serial primary key,
  lang text not null default 'de',
  word text not null,
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  alts text[] not null default '{}',
  active boolean not null default true,
  unique (lang, word)
);

create table if not exists private.draw_turns (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  turn_no int not null,
  drawer text not null,
  choices jsonb not null default '[]'::jsonb,
  word text,
  alts text[] not null default '{}',
  revealed int[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (room_id, turn_no)
);

create table if not exists private.draw_guesses (
  room_id uuid not null,
  turn_no int not null,
  player_id text not null,
  place int not null,
  points int not null,
  secs numeric not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_id, turn_no, player_id),
  unique (room_id, turn_no, place),
  foreign key (room_id, turn_no) references private.draw_turns(room_id, turn_no) on delete cascade
);

create table if not exists private.draw_used (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  norm text not null,
  primary key (room_id, norm)
);

create table if not exists private.draw_custom (
  room_id uuid primary key references public.game_rooms(id) on delete cascade,
  words text[] not null default '{}'
);

-- Zeichen-Ops (öffentlich lesbar: Zeichnungen sind nicht geheim). Schreiben nur über draw_ops_add.
create table if not exists public.draw_ops (
  seq bigint generated always as identity primary key,
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  turn_no int not null,
  op jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists draw_ops_room_turn_idx on public.draw_ops(room_id, turn_no, seq);

-- Chat/Rateversuche. vis='solved': nur für Zeichner + Spieler, die schon erraten haben (über RPC).
create table if not exists public.draw_chat (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  turn_no int not null default 0,
  player_id text,
  player_name text not null default '',
  kind text not null check (kind in ('chat','guess','correct','system')),
  body text not null default '',
  vis text not null default 'all' check (vis in ('all','solved')),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists draw_chat_room_idx on public.draw_chat(room_id, id);
create index if not exists draw_chat_player_idx on public.draw_chat(room_id, player_id, created_at desc);

alter table private.draw_words enable row level security;
alter table private.draw_turns enable row level security;
alter table private.draw_guesses enable row level security;
alter table private.draw_used enable row level security;
alter table private.draw_custom enable row level security;
alter table public.draw_ops enable row level security;
alter table public.draw_chat enable row level security;
revoke all on private.draw_words, private.draw_turns, private.draw_guesses, private.draw_used, private.draw_custom from public, anon, authenticated;

drop policy if exists "draw ops read" on public.draw_ops;
create policy "draw ops read" on public.draw_ops for select to anon, authenticated using (true);
drop policy if exists "draw chat read" on public.draw_chat;
create policy "draw chat read" on public.draw_chat for select to anon, authenticated using (vis = 'all');
revoke all on public.draw_ops, public.draw_chat from anon, authenticated;
grant select (seq, room_id, turn_no, op, created_at) on public.draw_ops to anon, authenticated;
grant select (id, room_id, turn_no, player_id, player_name, kind, body, vis, created_at) on public.draw_chat to anon, authenticated;

-- ── Schutz: Draw-Räume nur über draw_*-RPCs ──────────────────────────────────
create or replace function private.draw_guard_room() returns trigger language plpgsql set search_path='' as $$
begin
  if ((tg_op = 'INSERT' and new.game = 'draw') or (tg_op = 'UPDATE' and old.game = 'draw'))
     and coalesce(pg_catalog.current_setting('spioniro.draw_rpc', true), '') <> '1' then
    raise exception 'Zeichnen-&-Raten-Räume nur über draw_*-RPCs';
  end if;
  return new;
end $$;
drop trigger if exists draw_guard_room on public.game_rooms;
create trigger draw_guard_room before insert or update on public.game_rooms
  for each row execute function private.draw_guard_room();

create or replace function private.draw_guard_member() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce(pg_catalog.current_setting('spioniro.draw_rpc', true), '') <> '1'
     and exists (select 1 from public.game_rooms r where r.id = new.room_id and r.game = 'draw') then
    raise exception 'Beitritt nur über draw_join';
  end if;
  return new;
end $$;
drop trigger if exists draw_guard_member on public.game_room_members;
create trigger draw_guard_member before insert on public.game_room_members
  for each row execute function private.draw_guard_member();

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
create or replace function private.draw_ms() returns bigint language sql volatile set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

-- Antwort-Normalisierung (identisch zu games/draw/logic.js → norm)
create or replace function private.draw_norm(p text) returns text language sql immutable set search_path='' as $$
  select pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.translate(
    pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      coalesce(p, ''), 'Ä', 'ae'), 'Ö', 'oe'), 'Ü', 'ue'), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss'),
    'ÀÁÂÃÅàáâãåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕòóôõÙÚÛùúûÇçÑñ', 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOooooUUUuuuCcNn')), '[^a-z0-9]', '', 'g') $$;

-- Editierabstand mit Buchstabendrehern (Damerau, „optimal string alignment“) – identisch zu logic.js
create or replace function private.draw_lev(a text, b text) returns int language plpgsql immutable set search_path='' as $$
declare la int := char_length(a); lb int := char_length(b); pp int[]; prev int[]; cur int[]; i int; j int; v int;
begin
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;
  if la > 40 or lb > 40 then return 99; end if;
  prev := array(select pg_catalog.generate_series(0, lb));
  for i in 1..la loop
    cur := array[i];
    for j in 1..lb loop
      v := least(prev[j + 1] + 1, cur[j] + 1, prev[j] + case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end);
      if i > 1 and j > 1 and substr(a, i, 1) = substr(b, j - 1, 1) and substr(a, i - 1, 1) = substr(b, j, 1) then
        v := least(v, pp[j - 1] + 1);
      end if;
      cur := cur || v;
    end loop;
    pp := prev; prev := cur;
  end loop;
  return prev[lb + 1];
end $$;

-- Maske: '_' für verdeckte Buchstaben, Leerzeichen/Bindestriche bleiben sichtbar
create or replace function private.draw_mask(p_word text, p_rev int[]) returns text language plpgsql immutable set search_path='' as $$
declare ch text[] := pg_catalog.regexp_split_to_array(coalesce(p_word, ''), ''); o text := ''; i int;
begin
  for i in 1..coalesce(array_length(ch, 1), 0) loop
    if ch[i] ~ '^[ .''/&-]$' or i = any(coalesce(p_rev, '{}')) then o := o || ch[i]; else o := o || '_'; end if;
  end loop;
  return o;
end $$;

create or replace function private.draw_int(p jsonb, p_default int) returns int language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) in ('number','string') and (p #>> '{}') ~ '^-?[0-9]{1,6}$'
    then (p #>> '{}')::int else p_default end $$;
create or replace function private.draw_bool(p jsonb, p_default boolean) returns boolean language sql immutable set search_path='' as $$
  select case when p is not null and jsonb_typeof(p) = 'boolean' then (p #>> '{}')::boolean else p_default end $$;

create or replace function private.draw_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare t int; o jsonb := coalesce(p_old, '{}'::jsonb); i jsonb := coalesce(p_in, '{}'::jsonb);
begin
  t := private.draw_int(i->'drawTime', private.draw_int(o->'drawTime', 80));
  if t not in (30, 60, 80, 90, 120) then t := private.draw_int(o->'drawTime', 80); end if;   -- ungültig → bisheriger Wert
  if t not in (30, 60, 80, 90, 120) then t := 80; end if;
  return jsonb_build_object(
    'rounds', greatest(1, least(10, private.draw_int(i->'rounds', private.draw_int(o->'rounds', 3)))),
    'drawTime', t,
    'choices', greatest(2, least(5, private.draw_int(i->'choices', private.draw_int(o->'choices', 3)))),
    'lang', 'de',
    'hints', private.draw_bool(i->'hints', private.draw_bool(o->'hints', true)),
    'customOnly', private.draw_bool(i->'customOnly', private.draw_bool(o->'customOnly', false)),
    'customCount', private.draw_int(o->'customCount', 0));
end $$;

-- Mitglied prüfen, Raum sperren, Heartbeat. Setzt das RPC-Flag für die Schutz-Trigger.
create or replace function private.draw_member(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'draw' for update;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  perform pg_catalog.set_config('spioniro.draw_rpc', '1', true);
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

create or replace function private.draw_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = pg_catalog.now()
  where id = p_room returning version $$;

create or replace function private.draw_is_active(p_room uuid, p_player text, p_secs int default 30) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player
    and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs)) $$;

-- Aktive Mitglieder in Beitrittsreihenfolge
create or replace function private.draw_active(p_room uuid, p_secs int default 30) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at, m.player_id), '{}') from public.game_room_members m
  where m.room_id = p_room and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs) $$;

-- Spieler, die im laufenden Zug noch raten können (aktiv, Teilnehmer, nicht Zeichner, noch nicht erraten)
create or replace function private.draw_pending(p_room uuid, s jsonb) returns int
language sql stable security definer set search_path='' as $$
  select count(*)::int from public.game_room_members m
  where m.room_id = p_room and m.player_id <> coalesce(s->>'drawer', '')
    and coalesce(s->'players', '[]'::jsonb) ? m.player_id
    and not (coalesce(s->'guessed', '{}'::jsonb) ? m.player_id)
    and m.last_seen > pg_catalog.now() - interval '30 seconds' $$;

create or replace function private.draw_add_score(s jsonb, p_player text, p_points int) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_set(s, array['scores', p_player], to_jsonb(coalesce((s#>>array['scores', p_player])::int, 0) + p_points), true) $$;

create or replace function private.draw_add_stat(s jsonb, p_player text, p_key text, p_value numeric) returns jsonb
language plpgsql immutable set search_path='' as $$
begin
  if not (coalesce(s->'stats', '{}'::jsonb) ? p_player) then
    s := jsonb_set(s, array['stats', p_player], '{}'::jsonb, true);
  end if;
  return jsonb_set(s, array['stats', p_player, p_key], to_jsonb(coalesce((s#>>array['stats', p_player, p_key])::numeric, 0) + p_value), true);
end $$;

-- Punkte in game_room_members spiegeln (für Übersichten/Social)
create or replace function private.draw_sync_scores(p_room uuid, s jsonb) returns void
language sql security definer set search_path='' as $$
  update public.game_room_members m set score = coalesce((s#>>array['scores', m.player_id])::int, 0)
  where m.room_id = p_room and m.score is distinct from coalesce((s#>>array['scores', m.player_id])::int, 0) $$;

-- Host an das früheste aktive Mitglied übergeben, falls der Host weg/inaktiv ist
create or replace function private.draw_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id = p_room;
  if r.id is null or private.draw_is_active(p_room, r.host_player_id, 30) then return; end if;
  select m.player_id into next_host from public.game_room_members m where m.room_id = p_room
    order by (m.last_seen > pg_catalog.now() - interval '30 seconds') desc, m.joined_at, m.player_id limit 1;
  if next_host is null or next_host = r.host_player_id then return; end if;
  update public.game_room_members set is_host = (player_id = next_host) where room_id = p_room;
  update public.game_rooms set host_player_id = next_host, version = version + 1, updated_at = pg_catalog.now() where id = p_room;
end $$;

-- Wortvorschläge ziehen: je Platz abwechselnd leicht/mittel/schwer, ohne Wiederholung im Raum
create or replace function private.draw_pick(p_room uuid, p_n int, p_custom_only boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare res jsonb := '[]'::jsonb; picked text[] := '{}'; custom text[]; lvl text; w text; a text[]; d text; i int;
begin
  select c.words into custom from private.draw_custom c where c.room_id = p_room;
  custom := coalesce(custom, '{}');
  for i in 0..p_n - 1 loop
    w := null; a := '{}'; lvl := (array['easy','medium','hard'])[(i % 3) + 1]; d := lvl;
    if array_length(custom, 1) > 0 and (p_custom_only or random() < 0.34) then
      select x into w from unnest(custom) x
        where not (private.draw_norm(x) = any(picked))
          and not exists (select 1 from private.draw_used u where u.room_id = p_room and u.norm = private.draw_norm(x))
        order by random() limit 1;
      if w is null and p_custom_only then   -- eigene Wörter aufgebraucht → Wiederholung erlauben
        select x into w from unnest(custom) x where not (private.draw_norm(x) = any(picked)) order by random() limit 1;
      end if;
      if w is not null then d := 'custom'; end if;
    end if;
    if w is null and not p_custom_only then
      select dw.word, dw.alts into w, a from private.draw_words dw
        where dw.lang = 'de' and dw.active and dw.difficulty = lvl
          and not (private.draw_norm(dw.word) = any(picked))
          and not exists (select 1 from private.draw_used u where u.room_id = p_room and u.norm = private.draw_norm(dw.word))
        order by random() limit 1;
      if w is null then
        select dw.word, dw.alts, dw.difficulty into w, a, d from private.draw_words dw
          where dw.lang = 'de' and dw.active and not (private.draw_norm(dw.word) = any(picked))
          order by random() limit 1;
      end if;
    end if;
    if w is not null then
      picked := picked || private.draw_norm(w);
      res := res || jsonb_build_array(jsonb_build_object('w', w, 'd', d, 'alts', to_jsonb(coalesce(a, '{}'))));
      -- Auch nicht gewählte Vorschläge aus der Wortliste gelten als verbraucht → kaum Wiederholungen
      -- im Raum (eigene Wörter bleiben im Topf, bis sie gezeichnet wurden).
      if d <> 'custom' then
        insert into private.draw_used(room_id, norm) values (p_room, private.draw_norm(w)) on conflict do nothing;
      end if;
    end if;
  end loop;
  return res;
end $$;

-- Zug beenden → Auflösung (turnEnd, 7 s). Punkte wurden schon beim Raten vergeben.
create or replace function private.draw_end_turn(p_room uuid, s jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t private.draw_turns; v_turn int := coalesce((s->>'turn')::int, 0); dr text := s->>'drawer'; gl jsonb; n int; open_n int; now_ms bigint := private.draw_ms(); g record;
begin
  select * into t from private.draw_turns where room_id = p_room and turn_no = v_turn;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.player_id, 'points', x.points, 'secs', x.secs, 'place', x.place) order by x.place), '[]'::jsonb), count(*)
    into gl, n from private.draw_guesses x where x.room_id = p_room and x.turn_no = v_turn;
  -- Statistik: Ratende (Anzahl, Zeit) und Zeichner (Erfolgsquote = Treffer / mögliche Rater)
  if s->>'phase' = 'draw' and dr is not null then
    for g in select x.player_id, x.secs from private.draw_guesses x where x.room_id = p_room and x.turn_no = v_turn loop
      s := private.draw_add_stat(s, g.player_id, 'guessed', 1);
      s := private.draw_add_stat(s, g.player_id, 'guessMs', round(g.secs * 1000));
    end loop;
    open_n := private.draw_pending(p_room, s);
    s := private.draw_add_stat(s, dr, 'drew', 1);
    s := private.draw_add_stat(s, dr, 'hits', n);
    s := private.draw_add_stat(s, dr, 'possible', n + open_n);
  end if;
  return (s - 'mask' - 'hintTimes' - 'choiceCount') || jsonb_build_object(
    'phase', 'turnEnd', 'phaseStart', now_ms,
    'deadline', now_ms + case when t.word is null then 4000 else 7000 end,
    'last', jsonb_build_object('turn', v_turn, 'word', t.word, 'drawer', dr, 'guessers', gl,
      'drawerPoints', coalesce((s->>'drawerPts')::int, 0), 'reason', p_reason));
end $$;

-- Gewähltes Wort festlegen → Zeichenphase
create or replace function private.draw_start_draw(p_room uuid, s jsonb, p_idx int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t private.draw_turns; c jsonb; w text; total bigint; now_ms bigint := private.draw_ms(); hints jsonb := '[]'::jsonb;
begin
  select * into t from private.draw_turns where room_id = p_room and turn_no = (s->>'turn')::int;
  c := t.choices -> greatest(0, least(jsonb_array_length(t.choices) - 1, p_idx));
  w := c->>'w';
  update private.draw_turns set word = w, alts = coalesce(array(select jsonb_array_elements_text(c->'alts')), '{}'), revealed = '{}'
    where room_id = p_room and turn_no = t.turn_no;
  insert into private.draw_used(room_id, norm) values (p_room, private.draw_norm(w)) on conflict do nothing;
  total := coalesce((s#>>'{settings,drawTime}')::int, 80) * 1000;
  if coalesce((s#>>'{settings,hints}')::boolean, true) then
    hints := jsonb_build_array(now_ms + total / 2, now_ms + total * 3 / 4);
  end if;
  return (s - 'choiceCount') || jsonb_build_object('phase', 'draw', 'phaseStart', now_ms, 'deadline', now_ms + total,
    'drawTime', total / 1000, 'mask', private.draw_mask(w, '{}'), 'hintTimes', hints, 'hints', 0,
    'difficulty', c->>'d');
end $$;

-- Nächsten Zug beginnen (inkl. Rundenwechsel, Zuschauer steigen zur neuen Runde ein, Partieende)
create or replace function private.draw_next_turn(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare act text[]; ord jsonb := coalesce(s->'order', '[]'::jsonb); idx int := coalesce((s->>'idx')::int, -1);
  rnd int := greatest(1, coalesce((s->>'round')::int, 1)); rounds int := coalesce((s#>>'{settings,rounds}')::int, 3);
  cand text; tno int; ch jsonb; guard int := 0; players jsonb; now_ms bigint := private.draw_ms();
begin
  act := private.draw_active(p_room, 30);
  loop
    guard := guard + 1;
    if guard > 60 then return s || jsonb_build_object('phase', 'final', 'endReason', 'stuck', 'phaseStart', now_ms); end if;
    idx := idx + 1;
    if idx >= jsonb_array_length(ord) then
      if jsonb_array_length(ord) > 0 then rnd := rnd + 1; end if;
      if rnd > rounds then
        return s || jsonb_build_object('phase', 'final', 'endReason', 'done', 'phaseStart', now_ms, 'round', rounds);
      end if;
      -- Zuschauer werden zu Beginn der neuen Runde Mitspieler
      select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into players from (
        select x, min(o) o from (
          select value #>> '{}' x, ordinality o from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) with ordinality
          union all
          select value #>> '{}', 1000 + ordinality from jsonb_array_elements(coalesce(s->'spectators', '[]'::jsonb)) with ordinality
        ) u where exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = u.x)
        group by x) q;
      s := s || jsonb_build_object('players', players, 'spectators', '[]'::jsonb);
      select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb) into ord
        from jsonb_array_elements(players) with ordinality where (value #>> '{}') = any(act);
      if jsonb_array_length(ord) < 2 then
        return s || jsonb_build_object('phase', 'final', 'endReason', 'players', 'phaseStart', now_ms);
      end if;
      idx := 0;
    end if;
    cand := ord ->> idx;
    exit when cand = any(act);
  end loop;
  tno := coalesce((s->>'turn')::int, 0) + 1;
  ch := private.draw_pick(p_room, coalesce((s#>>'{settings,choices}')::int, 3), coalesce((s#>>'{settings,customOnly}')::boolean, false));
  insert into private.draw_turns(room_id, turn_no, drawer, choices) values (p_room, tno, cand, ch)
    on conflict (room_id, turn_no) do update set drawer = excluded.drawer, choices = excluded.choices, word = null, alts = '{}', revealed = '{}';
  return (s - 'mask' - 'hintTimes' - 'last' - 'difficulty') || jsonb_build_object(
    'phase', 'choose', 'round', rnd, 'order', ord, 'idx', idx, 'turn', tno, 'drawer', cand,
    'phaseStart', now_ms, 'deadline', now_ms + 10000, 'choiceCount', jsonb_array_length(ch),
    'guessed', '{}'::jsonb, 'drawerPts', 0, 'bonus', false, 'schat', 0);
end $$;

-- Zeitgesteuerte Übergänge. Muss unter Zeilensperre des Raums laufen; liefert den neuen State.
create or replace function private.draw_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare now_ms bigint := private.draw_ms(); ph text := s->>'phase'; dr text := s->>'drawer'; t private.draw_turns;
  hint_at jsonb; shown int; cand int[]; pos int; i int; ch text[]; guard int := 0;
begin
  loop
    guard := guard + 1; exit when guard > 8;
    ph := s->>'phase'; dr := s->>'drawer'; now_ms := private.draw_ms();
    if ph = 'choose' then
      if not private.draw_is_active(p_room, dr, 20) then s := private.draw_end_turn(p_room, s, 'drawerLeft'); continue; end if;
      if now_ms >= (s->>'deadline')::bigint then s := private.draw_start_draw(p_room, s, floor(random() * coalesce((s->>'choiceCount')::int, 1))::int); continue; end if;
      exit;
    elsif ph = 'draw' then
      if not private.draw_is_active(p_room, dr, 20) then s := private.draw_end_turn(p_room, s, 'drawerLeft'); continue; end if;
      if now_ms >= (s->>'deadline')::bigint then s := private.draw_end_turn(p_room, s, 'time'); continue; end if;
      if private.draw_pending(p_room, s) = 0 then
        -- Alle verbliebenen Rater haben es (z. B. nach Abgang eines Spielers) → Bonus, falls noch nicht vergeben
        if jsonb_typeof(s->'guessed') = 'object' and (select count(*) from jsonb_object_keys(s->'guessed')) > 0 and not coalesce((s->>'bonus')::boolean, false) then
          s := private.draw_add_score(s, dr, 100);
          s := s || jsonb_build_object('bonus', true, 'drawerPts', coalesce((s->>'drawerPts')::int, 0) + 100);
          s := private.draw_end_turn(p_room, s, 'all');
        else
          s := private.draw_end_turn(p_room, s, case when jsonb_typeof(s->'guessed') = 'object' and (select count(*) from jsonb_object_keys(s->'guessed')) > 0 then 'all' else 'empty' end);
        end if;
        continue;
      end if;
      -- Hinweise: bei 50 % und 75 % der Zeit je einen Buchstaben aufdecken
      shown := coalesce((s->>'hints')::int, 0);
      hint_at := coalesce(s->'hintTimes', '[]'::jsonb);
      if shown < jsonb_array_length(hint_at) and now_ms >= (hint_at->>shown)::bigint then
        select * into t from private.draw_turns where room_id = p_room and turn_no = (s->>'turn')::int;
        ch := pg_catalog.regexp_split_to_array(coalesce(t.word, ''), '');
        cand := '{}';
        for i in 1..coalesce(array_length(ch, 1), 0) loop
          if ch[i] !~ '^[ .''/&-]$' and not (i = any(t.revealed)) then cand := cand || i; end if;
        end loop;
        -- sehr kurze Wörter: mindestens zwei Buchstaben bleiben verdeckt
        if coalesce(array_length(cand, 1), 0) > 2 then
          pos := cand[1 + floor(random() * array_length(cand, 1))::int];
          update private.draw_turns set revealed = revealed || pos where room_id = p_room and turn_no = t.turn_no;
          s := s || jsonb_build_object('mask', private.draw_mask(t.word, t.revealed || pos));
        end if;
        s := s || jsonb_build_object('hints', shown + 1);
        continue;
      end if;
      exit;
    elsif ph = 'turnEnd' then
      if now_ms >= (s->>'deadline')::bigint then s := private.draw_next_turn(p_room, s); continue; end if;
      exit;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

-- ── Öffentliche RPCs ─────────────────────────────────────────────────────────
create or replace function public.draw_create(p_player_id text, p_player_name text, p_avatar text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0; v_name text := left(coalesce(nullif(trim(p_player_name), ''), 'Host'), 24);
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  perform pg_catalog.set_config('spioniro.draw_rpc', '1', true);
  -- Aufräumen: verwaiste Räume (6 h ohne Änderung, niemand mehr da)
  delete from public.game_rooms g where g.game = 'draw' and g.updated_at < pg_catalog.now() - interval '6 hours'
    and not exists (select 1 from public.game_room_members m where m.room_id = g.id and m.last_seen > pg_catalog.now() - interval '10 minutes');
  loop
    tries := tries + 1; v_code := public.game_room_code();
    begin
      insert into public.game_rooms(code, game, host_player_id, max_players, state)
      values (v_code, 'draw', p_player_id, 20, jsonb_build_object('v', 1, 'phase', 'lobby', 'round', 0, 'turn', 0,
        'settings', private.draw_settings(p_settings),
        'profiles', jsonb_build_object(p_player_id, jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80))),
        'ready', '{}'::jsonb, 'scores', '{}'::jsonb, 'stats', '{}'::jsonb,
        'players', '[]'::jsonb, 'spectators', '[]'::jsonb, 'kicked', '[]'::jsonb))
      returning id into rid;
      exit;
    exception when unique_violation then if tries > 12 then raise; end if;
    end;
  end loop;
  insert into public.game_room_members(room_id, player_id, player_name, is_host, member_token)
  values (rid, p_player_id, v_name, true, p_member_token);
  return query select rid, v_code;
end $$;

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

-- Heartbeat + zeitgesteuerte Übergänge. Liefert die Serverzeit (Uhrenabgleich).
create or replace function public.draw_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  s := private.draw_advance(p_room_id, r.state);
  if s is distinct from r.state then perform private.draw_write(p_room_id, s); perform private.draw_sync_scores(p_room_id, s); end if;
  perform private.draw_fix_host(p_room_id);
  return jsonb_build_object('now', private.draw_ms());
end $$;

create or replace function public.draw_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  delete from public.game_room_members where room_id = p_room_id and player_id = p_player_id;
  if not exists (select 1 from public.game_room_members where room_id = p_room_id) then
    delete from public.game_rooms where id = p_room_id; return;
  end if;
  s := r.state #- array['ready', p_player_id];
  s := jsonb_set(s, '{spectators}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'spectators', '[]'::jsonb)) v where v #>> '{}' <> p_player_id), '[]'::jsonb));
  if s->>'phase' in ('lobby', 'final') then
    s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_player_id), '[]'::jsonb));
  end if;
  if s->>'phase' in ('choose', 'draw') and s->>'drawer' = p_player_id then s := private.draw_end_turn(p_room_id, s, 'drawerLeft'); end if;
  s := private.draw_advance(p_room_id, s);
  perform private.draw_write(p_room_id, s);
  if r.host_player_id = p_player_id then
    update public.game_room_members set is_host = false where room_id = p_room_id;
    perform private.draw_fix_host(p_room_id);
  end if;
end $$;

create or replace function public.draw_ready(p_room_id uuid, p_player_id text, p_member_token uuid, p_ready boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' not in ('lobby', 'final') then return; end if;
  perform private.draw_write(p_room_id, jsonb_set(r.state, array['ready', p_player_id], to_jsonb(coalesce(p_ready, false)), true));
end $$;

create or replace function private.draw_need_host(r public.game_rooms, p_player text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if r.host_player_id <> p_player then raise exception 'Nur der Host kann das.'; end if;
end $$;

create or replace function public.draw_configure(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  perform private.draw_write(p_room_id, jsonb_set(r.state, '{settings}', private.draw_settings(p_settings, r.state->'settings')));
end $$;

-- Eigene Wörter (Komma, Semikolon oder Zeilenumbruch getrennt). Liefert die Anzahl übernommener Wörter.
create or replace function public.draw_set_custom(p_room_id uuid, p_player_id text, p_member_token uuid, p_words text) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; ws text[];
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Eigene Wörter nur vor dem Spiel.'; end if;
  if char_length(coalesce(p_words, '')) > 12000 then raise exception 'Zu viele eigene Wörter.'; end if;
  -- trimmen, Länge prüfen, Dubletten (nach Normalisierung) entfernen, Reihenfolge der Eingabe behalten
  select coalesce(array_agg(d.w order by d.p), '{}') into ws from (
    select distinct on (private.draw_norm(a.w)) a.w, a.p from (
      select pg_catalog.regexp_replace(trim(x), '\s+', ' ', 'g') as w, pos as p
      from unnest(pg_catalog.regexp_split_to_array(coalesce(p_words, ''), '[,;\n\r]+')) with ordinality as t(x, pos)
    ) a where char_length(a.w) between 2 and 32 and char_length(private.draw_norm(a.w)) >= 2
    order by private.draw_norm(a.w), a.p) d;
  ws := ws[1:300];
  insert into private.draw_custom(room_id, words) values (p_room_id, ws)
    on conflict (room_id) do update set words = excluded.words;
  perform private.draw_write(p_room_id, jsonb_set(r.state, '{settings,customCount}', to_jsonb(coalesce(array_length(ws, 1), 0))));
  return coalesce(array_length(ws, 1), 0);
end $$;

create or replace function public.draw_get_custom(p_room_id uuid, p_player_id text, p_member_token uuid) returns text
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  return coalesce((select array_to_string(words, ', ') from private.draw_custom where room_id = p_room_id), '');
end $$;

create or replace function public.draw_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id = p_room_id and player_id = p_target;
  s := r.state #- array['ready', p_target];
  s := jsonb_set(s, '{kicked}', coalesce(s->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_target), '[]'::jsonb));
  s := jsonb_set(s, '{spectators}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'spectators', '[]'::jsonb)) v where v #>> '{}' <> p_target), '[]'::jsonb));
  if s->>'phase' in ('choose', 'draw') and s->>'drawer' = p_target then s := private.draw_end_turn(p_room_id, s, 'drawerLeft'); end if;
  s := private.draw_advance(p_room_id, s);
  perform private.draw_write(p_room_id, s);
end $$;

-- Partie starten (aus Lobby oder nach dem Endstand: „Noch einmal spielen“)
create or replace function public.draw_start(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; act text[]; players jsonb; zero jsonb; cc int;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.draw_active(p_room_id, 30);
  if coalesce(array_length(act, 1), 0) < 2 then raise exception 'Mindestens 2 Spieler nötig.'; end if;
  s := r.state;
  if coalesce((s#>>'{settings,customOnly}')::boolean, false) then
    select coalesce(array_length(words, 1), 0) into cc from private.draw_custom where room_id = p_room_id;
    if coalesce(cc, 0) < coalesce((s#>>'{settings,choices}')::int, 3) then
      raise exception 'Für „Nur eigene Wörter“ braucht es mindestens % eigene Wörter.', coalesce((s#>>'{settings,choices}')::int, 3);
    end if;
  end if;
  delete from private.draw_turns where room_id = p_room_id;
  -- private.draw_used bleibt über Neustarts erhalten: In einer Spielsitzung (selber Raum) wiederholen
  -- sich Begriffe erst, wenn der Vorrat einer Schwierigkeit aufgebraucht ist.
  delete from public.draw_ops where room_id = p_room_id;
  players := to_jsonb(act);
  select coalesce(jsonb_object_agg(x, 0), '{}'::jsonb) into zero from unnest(act) x;
  s := (s - 'last' - 'endReason') || jsonb_build_object('phase', 'lobby', 'players', players, 'spectators', '[]'::jsonb,
    'order', players, 'idx', -1, 'round', 1, 'scores', zero, 'stats', '{}'::jsonb, 'ready', '{}'::jsonb);
  s := private.draw_next_turn(p_room_id, s);
  -- Countdown vor dem ersten Zug: Wortwahl-Frist beginnt erst nach startAt (5 s)
  if s->>'phase' = 'choose' then
    s := s || jsonb_build_object('startAt', (s->>'phaseStart')::bigint + 5000, 'deadline', (s->>'deadline')::bigint + 5000);
  end if;
  perform private.draw_write(p_room_id, s);
  perform private.draw_sync_scores(p_room_id, s);
  insert into public.draw_chat(room_id, turn_no, kind, body) values (p_room_id, coalesce((s->>'turn')::int, 0), 'system', 'start');
end $$;

-- Zurück in die Lobby (nach dem Endstand), z. B. um Einstellungen zu ändern
create or replace function public.draw_to_lobby(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  perform private.draw_need_host(r, p_player_id);
  if r.state->>'phase' <> 'final' then return; end if;
  perform private.draw_write(p_room_id, (r.state - 'last') || jsonb_build_object('phase', 'lobby', 'ready', '{}'::jsonb));
end $$;

-- Geheimnisse nur für den Zeichner: Vorschläge (choose) bzw. Wort (draw)
create or replace function public.draw_get_secret(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; t private.draw_turns; v_turn int;
begin
  select * into r from public.game_rooms where id = p_room_id and game = 'draw';
  if r.id is null or not exists (select 1 from public.game_room_members m where m.room_id = p_room_id and m.player_id = p_player_id and m.member_token = p_member_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  v_turn := coalesce((r.state->>'turn')::int, 0);
  if r.state->>'drawer' is distinct from p_player_id or r.state->>'phase' not in ('choose', 'draw') then
    return jsonb_build_object('turn', v_turn);
  end if;
  select * into t from private.draw_turns where room_id = p_room_id and turn_no = v_turn;
  if r.state->>'phase' = 'choose' then
    return jsonb_build_object('turn', v_turn, 'choices',
      coalesce((select jsonb_agg(jsonb_build_object('w', c->>'w', 'd', c->>'d') order by o) from jsonb_array_elements(t.choices) with ordinality as x(c, o)), '[]'::jsonb));
  end if;
  return jsonb_build_object('turn', v_turn, 'word', t.word);
end $$;

create or replace function public.draw_choose(p_room_id uuid, p_player_id text, p_member_token uuid, p_turn int, p_index int) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  s := r.state;
  if s->>'phase' <> 'choose' or s->>'drawer' <> p_player_id or (s->>'turn')::int <> p_turn then
    raise exception 'Gerade ist keine Wortwahl möglich.';
  end if;
  if p_index is null or p_index < 0 or p_index >= coalesce((s->>'choiceCount')::int, 0) then raise exception 'Ungültige Auswahl.'; end if;
  s := private.draw_start_draw(p_room_id, s, p_index);
  perform private.draw_write(p_room_id, s);
end $$;

-- Zeichen-Ops anhängen (nur aktueller Zeichner, laufender Zug, knappe Kulanz nach Zugende)
create or replace function public.draw_ops_add(p_room_id uuid, p_player_id text, p_member_token uuid, p_turn int, p_ops jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare s jsonb; n int; now_ms bigint := private.draw_ms();
begin
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) = 0 then return 0; end if;
  if jsonb_array_length(p_ops) > 80 or char_length(p_ops::text) > 48000 then raise exception 'Zu viele Zeichendaten auf einmal.'; end if;
  select g.state into s from public.game_rooms g
    join public.game_room_members m on m.room_id = g.id and m.player_id = p_player_id and m.member_token = p_member_token
    where g.id = p_room_id and g.game = 'draw';
  if s is null then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  if s->>'drawer' is distinct from p_player_id or (s->>'turn')::int is distinct from p_turn
     or not (s->>'phase' = 'draw' or (s->>'phase' = 'turnEnd' and now_ms < (s->>'phaseStart')::bigint + 2000)) then
    raise exception 'Du bist gerade nicht am Zeichnen.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_ops) e
             where jsonb_typeof(e) <> 'object' or coalesce(e->>'k', '') not in ('s', 'f', 'u', 'r', 'c')) then
    raise exception 'Ungültige Zeichendaten.';
  end if;
  insert into public.draw_ops(room_id, turn_no, op)
    select p_room_id, p_turn, e from jsonb_array_elements(p_ops) with ordinality as x(e, o) order by o;
  get diagnostics n = row_count;
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room_id and player_id = p_player_id;
  return n;
end $$;

-- Raten/Chatten. result: correct | close | wrong | chat | solvedChat | spectator | blocked | already | slow | late | empty
create or replace function public.draw_guess(p_room_id uuid, p_player_id text, p_member_token uuid, p_text text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; s0 jsonb; msg text; nm text; nw text; t private.draw_turns; ok boolean; near boolean;
  v_turn int; dr text; v_place int; v_pts int; rem numeric; total numeric; now_ms bigint; v_name text; res jsonb;
begin
  msg := left(trim(pg_catalog.regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 100);
  if msg = '' then return jsonb_build_object('result', 'empty'); end if;
  r := private.draw_member(p_room_id, p_player_id, p_member_token);
  if exists (select 1 from public.draw_chat c where c.room_id = p_room_id and c.player_id = p_player_id
             and c.created_at > pg_catalog.clock_timestamp() - interval '350 milliseconds') then
    return jsonb_build_object('result', 'slow');
  end if;
  s0 := r.state;
  s := private.draw_advance(p_room_id, r.state);   -- abgelaufene Zeiten zuerst anwenden
  v_turn := coalesce((s->>'turn')::int, 0); dr := s->>'drawer';
  v_name := coalesce(s#>>array['profiles', p_player_id, 'n'], (select player_name from public.game_room_members where room_id = p_room_id and player_id = p_player_id), 'Spieler');

  if s->>'phase' <> 'draw' then
    if s->>'phase' = 'choose' and dr = p_player_id then
      res := jsonb_build_object('result', 'blocked');
    elsif (s0->>'phase') = 'draw' then
      res := jsonb_build_object('result', 'late');      -- Zeit war schon um
    else
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'chat', msg);
      res := jsonb_build_object('result', 'chat');
    end if;
  elsif dr = p_player_id then
    res := jsonb_build_object('result', 'blocked');    -- Zeichner rät nicht mit
  else
    select * into t from private.draw_turns where room_id = p_room_id and turn_no = v_turn;
    nm := private.draw_norm(msg); nw := private.draw_norm(t.word);
    ok := nm <> '' and (nm = nw or exists (select 1 from unnest(t.alts) a where private.draw_norm(a) = nm));
    near := not ok and nm <> '' and (
      private.draw_lev(nm, nw) <= case when char_length(nw) >= 8 then 2 when char_length(nw) >= 4 then 1 else 0 end
      or (char_length(nw) >= 4 and position(nw in nm) > 0)
      or exists (select 1 from unnest(t.alts) a where private.draw_lev(nm, private.draw_norm(a)) <= case when char_length(private.draw_norm(a)) >= 8 then 2 when char_length(private.draw_norm(a)) >= 4 then 1 else 0 end));
    if not (coalesce(s->'players', '[]'::jsonb) ? p_player_id) then
      -- Zuschauer: dürfen chatten, aber nichts verraten und nicht punkten
      if ok or near then res := jsonb_build_object('result', 'spectator');
      else
        insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'guess', msg);
        res := jsonb_build_object('result', 'wrong');
      end if;
    elsif coalesce(s->'guessed', '{}'::jsonb) ? p_player_id then
      -- Schon erraten: Nachrichten sehen nur Zeichner und andere, die es schon haben
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body, vis) values (p_room_id, v_turn, p_player_id, v_name, 'chat', msg, 'solved');
      s := s || jsonb_build_object('schat', coalesce((s->>'schat')::int, 0) + 1);
      res := jsonb_build_object('result', 'solvedChat');
    elsif ok then
      now_ms := private.draw_ms();
      total := greatest(1, coalesce((s->>'drawTime')::numeric, (s#>>'{settings,drawTime}')::numeric, 80));
      rem := greatest(0, least(total, ((s->>'deadline')::bigint - now_ms) / 1000.0));
      select count(*) + 1 into v_place from private.draw_guesses where room_id = p_room_id and turn_no = v_turn;
      v_pts := round((100 + 400 * (rem / total)) * greatest(0.55, 1 - 0.06 * (v_place - 1)));
      insert into private.draw_guesses(room_id, turn_no, player_id, place, points, secs)
        values (p_room_id, v_turn, p_player_id, v_place, v_pts, round(total - rem, 2))
        on conflict do nothing;
      if not found then return jsonb_build_object('result', 'already'); end if;
      s := jsonb_set(s, array['guessed', p_player_id], jsonb_build_object('place', v_place, 'points', v_pts, 'secs', round(total - rem, 1)), true);
      s := private.draw_add_score(s, p_player_id, v_pts);
      s := private.draw_add_score(s, dr, 50);
      s := s || jsonb_build_object('drawerPts', coalesce((s->>'drawerPts')::int, 0) + 50);
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'correct', '');
      if private.draw_pending(p_room_id, s) = 0 then
        s := private.draw_add_score(s, dr, 100);
        s := s || jsonb_build_object('bonus', true, 'drawerPts', coalesce((s->>'drawerPts')::int, 0) + 100);
        s := private.draw_end_turn(p_room_id, s, 'all');
      end if;
      res := jsonb_build_object('result', 'correct', 'points', v_pts, 'place', v_place);
    elsif near then
      res := jsonb_build_object('result', 'close');     -- nur für den Ratenden sichtbar
    else
      insert into public.draw_chat(room_id, turn_no, player_id, player_name, kind, body) values (p_room_id, v_turn, p_player_id, v_name, 'guess', msg);
      res := jsonb_build_object('result', 'wrong');
    end if;
  end if;
  if s is distinct from s0 then perform private.draw_write(p_room_id, s); perform private.draw_sync_scores(p_room_id, s); end if;
  return res;
end $$;

-- Nachrichten von Spielern, die schon erraten haben (nur für Zeichner und andere „Wissende“)
create or replace function public.draw_solved_chat(p_room_id uuid, p_player_id text, p_member_token uuid, p_after bigint default 0)
returns table(id bigint, turn_no int, player_id text, player_name text, body text, created_at timestamptz)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; v_turn int;
begin
  select * into r from public.game_rooms g where g.id = p_room_id and g.game = 'draw';
  if r.id is null or not exists (select 1 from public.game_room_members m where m.room_id = p_room_id and m.player_id = p_player_id and m.member_token = p_member_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  v_turn := coalesce((r.state->>'turn')::int, 0);
  return query select c.id, c.turn_no, c.player_id, c.player_name, c.body, c.created_at from public.draw_chat c
    where c.room_id = p_room_id and c.vis = 'solved' and c.id > coalesce(p_after, 0)
      and (c.turn_no < v_turn or r.state->>'phase' in ('turnEnd', 'final', 'lobby')
           or r.state->>'drawer' = p_player_id or coalesce(r.state->'guessed', '{}'::jsonb) ? p_player_id)
    order by c.id limit 200;
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function
  private.draw_guard_room(), private.draw_guard_member(), private.draw_ms(), private.draw_norm(text), private.draw_lev(text, text),
  private.draw_mask(text, int[]), private.draw_int(jsonb, int), private.draw_bool(jsonb, boolean), private.draw_settings(jsonb, jsonb),
  private.draw_member(uuid, text, uuid), private.draw_write(uuid, jsonb), private.draw_is_active(uuid, text, int),
  private.draw_active(uuid, int), private.draw_pending(uuid, jsonb), private.draw_add_score(jsonb, text, int),
  private.draw_add_stat(jsonb, text, text, numeric), private.draw_sync_scores(uuid, jsonb), private.draw_fix_host(uuid),
  private.draw_pick(uuid, int, boolean), private.draw_end_turn(uuid, jsonb, text), private.draw_start_draw(uuid, jsonb, int),
  private.draw_next_turn(uuid, jsonb), private.draw_advance(uuid, jsonb), private.draw_need_host(public.game_rooms, text)
  from public, anon, authenticated;
revoke execute on function
  public.draw_create(text, text, text, uuid, jsonb), public.draw_join(text, text, text, text, uuid), public.draw_sync(uuid, text, uuid),
  public.draw_leave(uuid, text, uuid), public.draw_ready(uuid, text, uuid, boolean), public.draw_configure(uuid, text, uuid, jsonb),
  public.draw_set_custom(uuid, text, uuid, text), public.draw_get_custom(uuid, text, uuid), public.draw_kick(uuid, text, uuid, text),
  public.draw_start(uuid, text, uuid), public.draw_to_lobby(uuid, text, uuid), public.draw_get_secret(uuid, text, uuid),
  public.draw_choose(uuid, text, uuid, int, int), public.draw_ops_add(uuid, text, uuid, int, jsonb), public.draw_guess(uuid, text, uuid, text),
  public.draw_solved_chat(uuid, text, uuid, bigint)
  from public;
grant execute on function
  public.draw_create(text, text, text, uuid, jsonb), public.draw_join(text, text, text, text, uuid), public.draw_sync(uuid, text, uuid),
  public.draw_leave(uuid, text, uuid), public.draw_ready(uuid, text, uuid, boolean), public.draw_configure(uuid, text, uuid, jsonb),
  public.draw_set_custom(uuid, text, uuid, text), public.draw_get_custom(uuid, text, uuid), public.draw_kick(uuid, text, uuid, text),
  public.draw_start(uuid, text, uuid), public.draw_to_lobby(uuid, text, uuid), public.draw_get_secret(uuid, text, uuid),
  public.draw_choose(uuid, text, uuid, int, int), public.draw_ops_add(uuid, text, uuid, int, jsonb), public.draw_guess(uuid, text, uuid, text),
  public.draw_solved_chat(uuid, text, uuid, bigint)
  to anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.draw_ops; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.draw_chat; exception when duplicate_object then null; end $$;
