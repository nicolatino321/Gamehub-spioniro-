-- =============================================================================
-- 2048 – Schiebe-Puzzle 4×4 mit serverseitig nachgerechneten Punktzahlen
-- =============================================================================
-- Gleiches Bestenlisten-System wie Block Boom (65_blockboom.sql):
--   • Der Server vergibt je Spieler den Seed der nächsten Partie (g2048_players.next_seed /
--     next_game_id). Der Client kennt ihn vorab und kann sofort (auch offline) starten.
--   • Der Client schickt nur Züge (smallint: 0 = hoch, 1 = rechts, 2 = runter, 3 = links).
--     private.g2048_run spielt sie mit denselben Regeln wie games/2048/logic.js nach:
--     Schieben, Verschmelzen, Punkte, neue Kachel (MINSTD-Zufall), Spielende.
--     Eine Punktzahl kann der Client nicht senden.
--   • Version = Anzahl angewendeter Züge. g2048_sync ist idempotent; abweichende Zugfolgen
--     (zweites Gerät) werden nicht überschrieben, sondern als Konflikt beantwortet.
--   • Nur bestätigte Züge zählen für Rekorde und Bestenlisten (Global, Freunde, Woche, Monat).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   public.g2048_players   je Account: Rekord, Seed/ID der nächsten Partie
--   public.g2048_games     aktive + abgeschlossene Partien inkl. Zugliste und geprüftem Zustand
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

-- ── Engine ─────────────────────────────────────────────────────────────────────
create or replace function private.g2048_new_seed()
returns bigint language sql volatile set search_path = '' as $$
  select 1 + pg_catalog.floor(pg_catalog.random() * 2147483646)::bigint
$$;

-- Spielt Züge ab (p_state = null → neue Partie aus p_seed). Ergebnis: geprüfter Zustand als jsonb.
-- Ungültiger Zug → Ausnahme „g2048: …“. Regeln identisch zu games/2048/logic.js:
--   Feld = 16 Exponenten (0 leer), Zeile für Zeile. Linien in Bewegungsrichtung, [1] am Zielrand.
--   Gleiche Nachbarn verschmelzen einmal; Punkte = Wert der neuen Kachel. Zug ohne Änderung ist ungültig.
--   Neue Kachel: k-tes freies Feld mit k = Zufall(freie Felder), Wert 4 bei Zufall(10) = 0, sonst 2.
create or replace function private.g2048_run(p_seed bigint, p_state jsonb, p_moves smallint[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  c_m constant bigint := 2147483647;
  v_b integer[]; v_n integer[]; v_rng bigint;
  v_score bigint; v_moves integer; v_merges integer; v_max integer; v_over boolean;
  v_i integer := 0;
  v_total integer := coalesce(pg_catalog.array_length(p_moves, 1), 0);
  v_dir integer; v_line integer; v_j integer; v_t integer; v_pos integer; v_e integer;
  v_idx integer[]; v_vals integer[]; v_cnt integer; v_free integer; v_k integer; v_changed boolean;
  v_spawned integer;
begin
  if p_state is null then
    v_rng := (abs(coalesce(p_seed, 0)) % 2147483646) + 1;
    v_b := array_fill(0, array[16]);
    v_score := 0; v_moves := 0; v_merges := 0; v_max := 0; v_over := false;
    v_spawned := 0;
  else
    v_b := array(select t.e::integer from pg_catalog.jsonb_array_elements_text(p_state->'board') with ordinality t(e, i) order by t.i);
    v_rng := (p_state->>'rng')::bigint;
    v_score := (p_state->>'score')::bigint; v_moves := (p_state->>'moves')::integer;
    v_merges := (p_state->>'merges')::integer; v_max := (p_state->>'maxTile')::integer;
    v_over := (p_state->>'over')::boolean;
    v_spawned := 2;
  end if;

  loop
    -- Zu Beginn zwei Kacheln, danach eine je gültigem Zug (v_spawned < 0 = Zug angewendet, Kachel fehlt)
    while v_spawned < 2 or v_spawned = -1 loop
      v_free := 0;
      for v_j in 1 .. 16 loop if v_b[v_j] = 0 then v_free := v_free + 1; end if; end loop;
      exit when v_free = 0;
      v_rng := (v_rng * 48271) % c_m;
      v_k := ((v_rng - 1) * v_free) / (c_m - 1);
      for v_j in 1 .. 16 loop
        if v_b[v_j] = 0 then
          if v_k = 0 then
            v_rng := (v_rng * 48271) % c_m;
            v_e := case when ((v_rng - 1) * 10) / (c_m - 1) = 0 then 2 else 1 end;
            v_b[v_j] := v_e;
            if v_e > v_max then v_max := v_e; end if;
            exit;
          end if;
          v_k := v_k - 1;
        end if;
      end loop;
      if v_spawned = -1 then v_spawned := 2; else v_spawned := v_spawned + 1; end if;
    end loop;

    -- Spielende: kein freies Feld und keine gleichen Nachbarn
    if not v_over then
      v_over := true;
      for v_j in 0 .. 15 loop
        if v_b[v_j + 1] = 0
           or (v_j % 4 < 3 and v_b[v_j + 1] = v_b[v_j + 2])
           or (v_j < 12 and v_b[v_j + 1] = v_b[v_j + 5]) then
          v_over := false; exit;
        end if;
      end loop;
    end if;

    exit when v_i >= v_total;
    v_i := v_i + 1;
    v_dir := p_moves[v_i];
    if v_over then raise exception 'g2048: Zug % nach Spielende', v_i; end if;
    if v_dir is null or v_dir < 0 or v_dir > 3 then raise exception 'g2048: Zug % hat ein ungültiges Format', v_i; end if;

    v_n := v_b;
    for v_line in 0 .. 3 loop
      v_idx := '{}';
      for v_j in 0 .. 3 loop
        v_idx := v_idx || (case v_dir when 0 then v_j * 4 + v_line
                                      when 1 then v_line * 4 + (3 - v_j)
                                      when 2 then (3 - v_j) * 4 + v_line
                                      else v_line * 4 + v_j end);
      end loop;
      v_vals := '{}';
      for v_j in 1 .. 4 loop
        if v_b[v_idx[v_j] + 1] <> 0 then v_vals := v_vals || v_b[v_idx[v_j] + 1]; end if;
      end loop;
      v_cnt := coalesce(pg_catalog.array_length(v_vals, 1), 0);
      v_pos := 1; v_t := 1;
      while v_t <= v_cnt loop
        if v_t < v_cnt and v_vals[v_t] = v_vals[v_t + 1] then
          v_e := v_vals[v_t] + 1;
          v_n[v_idx[v_pos] + 1] := v_e;
          v_score := v_score + (1::bigint << v_e);
          v_merges := v_merges + 1;
          if v_e > v_max then v_max := v_e; end if;
          v_t := v_t + 2;
        else
          v_n[v_idx[v_pos] + 1] := v_vals[v_t];
          v_t := v_t + 1;
        end if;
        v_pos := v_pos + 1;
      end loop;
      while v_pos <= 4 loop v_n[v_idx[v_pos] + 1] := 0; v_pos := v_pos + 1; end loop;
    end loop;

    v_changed := v_n is distinct from v_b;
    if not v_changed then raise exception 'g2048: Zug % verschiebt nichts', v_i; end if;
    v_b := v_n;
    v_moves := v_moves + 1;
    v_spawned := -1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'v', 1, 'board', pg_catalog.to_jsonb(v_b), 'rng', v_rng, 'score', v_score, 'moves', v_moves,
    'merges', v_merges, 'maxTile', v_max, 'over', v_over);
end $$;

-- ── Tabellen ───────────────────────────────────────────────────────────────────
create table if not exists public.g2048_players (
  user_id      uuid primary key references public.accounts(id) on delete cascade,
  best_score   integer not null default 0 check (best_score >= 0),
  best_tile    smallint not null default 0,
  best_at      timestamptz,
  best_game_id uuid,
  next_game_id uuid not null default pg_catalog.gen_random_uuid(),
  next_seed    bigint not null default private.g2048_new_seed(),
  created_at   timestamptz not null default pg_catalog.now(),
  updated_at   timestamptz not null default pg_catalog.now()
);
create index if not exists g2048_players_best_idx on public.g2048_players (best_score desc, best_at);

create table if not exists public.g2048_games (
  id         uuid primary key,
  user_id    uuid not null references public.accounts(id) on delete cascade,
  seed       bigint not null,
  rules      smallint not null default 1,
  status     text not null default 'active' check (status in ('active', 'over', 'abandoned')),
  version    integer not null default 0 check (version >= 0),
  moves      smallint[] not null default '{}',
  state      jsonb not null,
  score      integer not null default 0,
  max_tile   smallint not null default 0,
  merges     integer not null default 0,
  play_ms    bigint not null default 0,
  validated  boolean not null default true,      -- jede gespeicherte Zugfolge ist vom Server nachgerechnet
  forced     smallint not null default 0,        -- wie oft per Konfliktauflösung ersetzt
  started_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  score_at   timestamptz not null default pg_catalog.now(),   -- Zeitpunkt der letzten Punktänderung (Woche/Monat)
  ended_at   timestamptz
);
create unique index if not exists g2048_games_one_active on public.g2048_games (user_id) where status = 'active';
create index if not exists g2048_games_user_idx on public.g2048_games (user_id, updated_at desc);
create index if not exists g2048_games_period_idx on public.g2048_games (score_at, score desc) where version > 0;

alter table public.g2048_players enable row level security;
alter table public.g2048_games enable row level security;
revoke all on table public.g2048_players from public, anon, authenticated;
revoke all on table public.g2048_games from public, anon, authenticated;

-- ── JSON-Bausteine ─────────────────────────────────────────────────────────────
create or replace function private.g2048_game_json(p_id uuid, p_with_moves boolean)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'seed', g.seed, 'status', g.status, 'version', g.version, 'score', g.score,
    'max_tile', g.max_tile, 'merges', g.merges, 'play_ms', g.play_ms,
    'started_at', g.started_at, 'updated_at', g.updated_at, 'ended_at', g.ended_at,
    'moves', case when p_with_moves then pg_catalog.to_jsonb(g.moves) end)
  from public.g2048_games g where g.id = p_id
$$;

create or replace function private.g2048_player_json(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'best', p.best_score, 'best_tile', p.best_tile, 'best_at', p.best_at,
    'next_game_id', p.next_game_id, 'next_seed', p.next_seed,
    'rank', case when p.best_score > 0 then 1 + (
      select pg_catalog.count(*) from public.g2048_players o join public.accounts a on a.id = o.user_id
      where o.best_score > p.best_score and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)) end,
    'players', (select pg_catalog.count(*) from public.g2048_players o join public.accounts a on a.id = o.user_id
                where o.best_score > 0 and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)),
    'stats', (
      select pg_catalog.jsonb_build_object(
        'games', pg_catalog.count(*) filter (where g.status <> 'active' and g.version > 0),
        'avg_score', coalesce(pg_catalog.round(pg_catalog.avg(g.score) filter (where g.status <> 'active' and g.version > 0)), 0),
        'total_score', coalesce(pg_catalog.sum(g.score), 0),
        'max_tile', coalesce(pg_catalog.max(g.max_tile), 0),
        'wins', pg_catalog.count(*) filter (where g.max_tile >= 11),
        'merges', coalesce(pg_catalog.sum(g.merges), 0),
        'play_ms', coalesce(pg_catalog.sum(g.play_ms), 0),
        'moves', coalesce(pg_catalog.sum(g.version), 0))
      from public.g2048_games g where g.user_id = p.user_id))
  from public.g2048_players p where p.user_id = p_user
$$;

create or replace function private.g2048_reply(p_user uuid, p_status text, p_reason text, p_game_id uuid,
  p_with_moves boolean, p_record boolean default false)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v_cur uuid;
begin
  select g.id into v_cur from public.g2048_games g where g.user_id = p_user and g.status = 'active';
  if v_cur is null then
    select g.id into v_cur from public.g2048_games g where g.user_id = p_user order by g.updated_at desc limit 1;
  end if;
  return pg_catalog.jsonb_build_object(
    'status', p_status, 'reason', p_reason, 'record', p_record,
    'game', case when p_game_id is not null then private.g2048_game_json(p_game_id, p_with_moves) end,
    'current', case when v_cur is not null then private.g2048_game_json(v_cur, p_with_moves or v_cur is distinct from p_game_id) end,
    'player', private.g2048_player_json(p_user),
    'server_time', pg_catalog.now());
end $$;

create or replace function private.g2048_row_json(p_user uuid, p_rank bigint, p_score integer, p_tile integer, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'tile', p_tile, 'at', p_at, 'me', a.id = p_me,
    'games', (select pg_catalog.count(*) from public.g2048_games g where g.user_id = a.id and g.version > 0))
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.g2048_new_seed() from public, anon, authenticated;
revoke execute on function private.g2048_run(bigint, jsonb, smallint[]) from public, anon, authenticated;
revoke execute on function private.g2048_game_json(uuid, boolean) from public, anon, authenticated;
revoke execute on function private.g2048_player_json(uuid) from public, anon, authenticated;
revoke execute on function private.g2048_reply(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function private.g2048_row_json(uuid, bigint, integer, integer, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden ───────────────────────────────────────────────────────────
create or replace function public.g2048_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  insert into public.g2048_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  return private.g2048_reply(v_me.id, 'ok', null, null, true);
end $$;

-- ── RPC: Züge synchronisieren ──────────────────────────────────────────────────
-- p_base   = Version, die der Client für den Server annimmt; p_moves = alle Züge ab p_base.
-- p_play_ms = gesamte aktive Spielzeit dieser Partie laut Client (nur Statistik, gedeckelt).
-- p_force  = Konfliktauflösung „lokalen Stand behalten“: p_base = 0 und vollständige Zugliste.
-- Antwort status: ok | mismatch (Serverstand weicht ab, Client gleicht ab) | invalid (Zug regelwidrig).
create or replace function public.g2048_sync(
  p_username text, p_code text, p_game_id uuid, p_base integer, p_moves smallint[],
  p_play_ms bigint default 0, p_force boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_p public.g2048_players%rowtype;
  v_g public.g2048_games%rowtype;
  v_moves smallint[] := coalesce(p_moves, '{}');
  v_len integer := coalesce(array_length(p_moves, 1), 0);
  v_base integer := coalesce(p_base, 0);
  v_overlap integer; v_new smallint[]; v_all smallint[]; v_state jsonb; v_status text; v_score integer; v_tile integer;
  v_record boolean := false; v_seed bigint;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_game_id is null then raise exception 'g2048: Partie fehlt'; end if;
  if v_len > 5000 then raise exception 'g2048: zu viele Züge in einer Anfrage'; end if;
  if v_base < 0 then raise exception 'g2048: ungültige Version'; end if;

  insert into public.g2048_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  -- Zeilensperre je Spieler: gleichzeitige Anfragen (zwei Tabs/Geräte, Wiederholungen) laufen nacheinander.
  select * into v_p from public.g2048_players where user_id = v_me.id for update;
  select * into v_g from public.g2048_games where id = p_game_id for update;
  if found and v_g.user_id <> v_me.id then raise exception 'g2048: unbekannte Partie'; end if;

  if not found then
    -- Neue Partie: nur mit der vom Server vergebenen ID/Seed
    if p_game_id <> v_p.next_game_id then
      return private.g2048_reply(v_me.id, 'mismatch', 'unknown', null, true);
    end if;
    if v_base <> 0 then
      return private.g2048_reply(v_me.id, 'mismatch', 'ahead', null, true);
    end if;
    v_seed := v_p.next_seed;
    begin
      v_state := private.g2048_run(v_seed, null, v_moves);
    exception when raise_exception then
      if sqlerrm like 'g2048:%' then return private.g2048_reply(v_me.id, 'invalid', sqlerrm, null, true); end if;
      raise;
    end;
    update public.g2048_games set status = 'abandoned', ended_at = now(), updated_at = now()
      where user_id = v_me.id and status = 'active';
    v_score := (v_state->>'score')::integer;
    v_tile := (v_state->>'maxTile')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    insert into public.g2048_games (id, user_id, seed, status, version, moves, state, score, max_tile, merges, play_ms, ended_at)
    values (p_game_id, v_me.id, v_seed, v_status, v_len, v_moves, v_state, v_score, v_tile, (v_state->>'merges')::integer,
            least(greatest(coalesce(p_play_ms, 0), 0), v_len::bigint * 300000),
            case when v_status = 'over' then now() end);
    update public.g2048_players set next_game_id = gen_random_uuid(), next_seed = private.g2048_new_seed(), updated_at = now()
      where user_id = v_me.id;
  else
    if p_force then
      -- Konfliktauflösung: vollständige Zugliste ersetzt den Serverstand (nicht bei beendeten Partien).
      if v_g.status = 'over' then
        return private.g2048_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      if v_base <> 0 then raise exception 'g2048: Ersetzen braucht die vollständige Zugliste'; end if;
      perform public._social_rate_limit_check(v_me.id, 'g2048_force', 10, interval '1 day');
      begin
        v_state := private.g2048_run(v_g.seed, null, v_moves);
      exception when raise_exception then
        if sqlerrm like 'g2048:%' then return private.g2048_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      update public.g2048_games set status = 'abandoned', ended_at = now(), updated_at = now()
        where user_id = v_me.id and status = 'active' and id <> v_g.id;
      v_all := v_moves;
      update public.g2048_games set forced = least(forced + 1, 32000) where id = v_g.id;
    else
      if v_g.status = 'abandoned' then
        return private.g2048_reply(v_me.id, 'mismatch', 'replaced', v_g.id, true);
      end if;
      if v_base > v_g.version then
        return private.g2048_reply(v_me.id, 'mismatch', 'ahead', v_g.id, true);
      end if;
      v_overlap := v_g.version - v_base;
      if v_overlap > 0 and (v_len < v_overlap or v_g.moves[v_base + 1 : v_g.version] is distinct from v_moves[1 : v_overlap]) then
        return private.g2048_reply(v_me.id, 'mismatch',
          case when v_len <= v_overlap and v_g.moves[v_base + 1 : v_base + v_len] = v_moves then 'behind' else 'diverged' end,
          v_g.id, true);
      end if;
      v_new := v_moves[v_overlap + 1 : v_len];
      if coalesce(array_length(v_new, 1), 0) = 0 then
        update public.g2048_games
          set play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), version::bigint * 300000))
          where id = v_g.id;
        return private.g2048_reply(v_me.id, 'ok', null, v_g.id, false);
      end if;
      if v_g.status = 'over' then
        return private.g2048_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      begin
        v_state := private.g2048_run(v_g.seed, v_g.state, v_new);
      exception when raise_exception then
        if sqlerrm like 'g2048:%' then return private.g2048_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      v_all := v_g.moves[1 : v_g.version] || v_new;
    end if;

    v_score := (v_state->>'score')::integer;
    v_tile := (v_state->>'maxTile')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    update public.g2048_games set
      status = v_status,
      version = coalesce(array_length(v_all, 1), 0),
      moves = v_all,
      state = v_state,
      score = v_score,
      max_tile = v_tile,
      merges = (v_state->>'merges')::integer,
      play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), coalesce(array_length(v_all, 1), 0)::bigint * 300000)),
      updated_at = now(),
      score_at = case when v_score <> score then now() else score_at end,
      ended_at = case when v_status = 'over' then coalesce(ended_at, now()) else null end
    where id = v_g.id;
  end if;

  -- Rekord (nur aus nachgerechneten Zügen) + Profil-Highscore
  if v_score > v_p.best_score then
    update public.g2048_players set best_score = v_score, best_tile = v_tile, best_at = now(), best_game_id = p_game_id, updated_at = now()
      where user_id = v_me.id;
    update public.accounts
      set highscores = jsonb_set(coalesce(highscores, '{}'::jsonb), '{g2048}', to_jsonb(v_score))
      where id = v_me.id and coalesce((highscores->>'g2048')::bigint, 0) < v_score;
    v_record := true;
  end if;

  return private.g2048_reply(v_me.id, 'ok', null, p_game_id, false, v_record);
end $$;

-- ── RPC: Bestenliste ───────────────────────────────────────────────────────────
-- p_scope: global (Rekorde) | friends (Rekorde von mir + bestätigten Freunden) | week | month
-- (beste Partie im laufenden Kalender-Zeitraum, Europe/Berlin). Ohne Login: global/week/month ohne „me“.
create or replace function public.g2048_leaderboard(
  p_username text, p_code text, p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_local timestamp := now() at time zone 'Europe/Berlin';
  v_from timestamptz;
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then
    v_me := (public._social_require_account(p_username, p_code)).id;
  end if;
  if v_scope not in ('global', 'friends', 'week', 'month') then raise exception 'g2048: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'g2048: Anmeldung nötig'; end if;
  v_from := case v_scope
    when 'week' then date_trunc('week', v_local) at time zone 'Europe/Berlin'
    when 'month' then date_trunc('month', v_local) at time zone 'Europe/Berlin' end;

  with scores as (
    select p.user_id, p.best_score as score, p.best_tile::integer as tile, p.best_at as at
    from public.g2048_players p
    where v_scope in ('global', 'friends') and p.best_score > 0
      and (v_scope = 'global' or p.user_id = v_me
           or (public._social_are_friends(v_me, p.user_id) and not public._social_is_blocked(v_me, p.user_id)))
    union all
    select x.user_id, x.score, x.tile, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.max_tile::integer as tile, g.score_at as at
      from public.g2048_games g
      where v_scope in ('week', 'month') and g.version > 0 and g.score > 0 and g.score_at >= v_from
      order by g.user_id, g.score desc, g.score_at asc
    ) x
  ), ranked as (
    select s.user_id, s.score, s.tile, s.at,
           rank() over (order by s.score desc) as rnk,
           row_number() over (order by s.score desc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
  )
  select
    (select coalesce(jsonb_agg(private.g2048_row_json(r.user_id, r.rnk, r.score, r.tile, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.g2048_row_json(r.user_id, r.rnk, r.score, r.tile, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'from', v_from);
end $$;

-- ── RPC: eigene beste Partien ──────────────────────────────────────────────────
create or replace function public.g2048_history(p_username text, p_code text, p_limit integer default 10)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'score', g.score, 'max_tile', g.max_tile, 'merges', g.merges,
             'moves', g.version, 'status', g.status, 'started_at', g.started_at,
             'score_at', g.score_at, 'ended_at', g.ended_at) order by g.score desc, g.score_at)
    from (select * from public.g2048_games
          where user_id = v_me.id and version > 0
          order by score desc, score_at limit least(greatest(coalesce(p_limit, 10), 1), 50)) g
  ), '[]'::jsonb);
end $$;

revoke execute on function public.g2048_state(text, text) from public;
revoke execute on function public.g2048_sync(text, text, uuid, integer, smallint[], bigint, boolean) from public;
revoke execute on function public.g2048_leaderboard(text, text, text, integer, integer) from public;
revoke execute on function public.g2048_history(text, text, integer) from public;
grant execute on function public.g2048_state(text, text) to anon, authenticated;
grant execute on function public.g2048_sync(text, text, uuid, integer, smallint[], bigint, boolean) to anon, authenticated;
grant execute on function public.g2048_leaderboard(text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.g2048_history(text, text, integer) to anon, authenticated;
