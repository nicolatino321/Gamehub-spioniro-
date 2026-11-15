-- =============================================================================
-- BLOCK BOOM – Block-Puzzle 8×8 mit serverseitig nachgerechneten Punktzahlen
-- =============================================================================
-- Ablauf (Details: PROJEKT_DOKUMENTATION.md → „Block Boom“):
--   • Der Server vergibt je Spieler den Seed der nächsten Partie (blockboom_players.next_seed /
--     next_game_id). Der Client kennt ihn vorab und kann eine neue Partie sofort (auch offline) starten.
--   • Der Client schickt nur Züge (smallint: Slot*64 + Zeile*8 + Spalte). private.blockboom_run
--     spielt sie mit denselben Regeln wie games/blockboom/logic.js nach: Blockfolge, Platzierung,
--     Linien, Combo, Punkte, Game Over. Eine Punktzahl kann der Client nicht senden.
--   • Version = Anzahl angewendeter Züge. blockboom_sync ist idempotent: doppelte oder verspätete
--     Anfragen mit bereits bekannten Zügen ändern nichts. Abweichende Zugfolgen (zweites Gerät)
--     werden nicht überschrieben, sondern als Konflikt mit dem Serverstand beantwortet.
--   • Nur bestätigte Züge zählen für Rekorde und Bestenlisten (Global, Freunde, Woche, Monat).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   private.blockboom_shapes    Formen (IDs, Bitmasken, Gewichte je Schwierigkeitsstufe)
--   public.blockboom_players    je Account: Rekord, Seed/ID der nächsten Partie
--   public.blockboom_games      aktive + abgeschlossene Partien inkl. Zugliste und geprüftem Zustand
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

-- ── Formen (müssen exakt zu SHAPES in games/blockboom/logic.js passen) ───────────
-- mask: Bit (Zeile*8 + Spalte) bei Ursprung (0,0). weights[1..5] = Gewicht in Stufe 0..4.
create table if not exists private.blockboom_shapes (
  id      smallint primary key,
  key     text not null unique,
  w       smallint not null check (w between 1 and 8),
  h       smallint not null check (h between 1 and 8),
  cells   smallint not null check (cells between 1 and 64),
  mask    bigint not null,
  cls     text not null,
  weights integer[] not null check (array_length(weights, 1) = 5)
);
revoke all on table private.blockboom_shapes from public, anon, authenticated;

insert into private.blockboom_shapes (id, key, w, h, cells, mask, cls, weights) values
  (0, 'dot', 1, 1, 1, 1, 'tiny', array[12,10,9,8,7]),
  (1, 'i2h', 2, 1, 2, 3, 'tiny', array[12,10,9,8,7]),
  (2, 'i2v', 1, 2, 2, 257, 'tiny', array[12,10,9,8,7]),
  (3, 'i3h', 3, 1, 3, 7, 'small', array[11,10,9,8,8]),
  (4, 'i3v', 1, 3, 3, 65793, 'small', array[11,10,9,8,8]),
  (5, 'c3a', 2, 2, 3, 259, 'small', array[11,10,9,8,8]),
  (6, 'c3b', 2, 2, 3, 515, 'small', array[11,10,9,8,8]),
  (7, 'c3c', 2, 2, 3, 769, 'small', array[11,10,9,8,8]),
  (8, 'c3d', 2, 2, 3, 770, 'small', array[11,10,9,8,8]),
  (9, 'i4h', 4, 1, 4, 15, 'medium', array[7,7,8,8,8]),
  (10, 'i4v', 1, 4, 4, 16843009, 'medium', array[7,7,8,8,8]),
  (11, 'o2', 2, 2, 4, 771, 'medium', array[7,7,8,8,8]),
  (12, 'l4a', 2, 3, 4, 196865, 'medium', array[7,7,8,8,8]),
  (13, 'l4b', 3, 2, 4, 263, 'medium', array[7,7,8,8,8]),
  (14, 'l4c', 2, 3, 4, 131587, 'medium', array[7,7,8,8,8]),
  (15, 'l4d', 3, 2, 4, 1796, 'medium', array[7,7,8,8,8]),
  (16, 'j4a', 2, 3, 4, 197122, 'medium', array[7,7,8,8,8]),
  (17, 'j4b', 3, 2, 4, 1793, 'medium', array[7,7,8,8,8]),
  (18, 'j4c', 2, 3, 4, 65795, 'medium', array[7,7,8,8,8]),
  (19, 'j4d', 3, 2, 4, 1031, 'medium', array[7,7,8,8,8]),
  (20, 't4a', 3, 2, 4, 519, 'medium', array[7,7,8,8,8]),
  (21, 't4b', 3, 2, 4, 1794, 'medium', array[7,7,8,8,8]),
  (22, 't4c', 2, 3, 4, 66305, 'medium', array[7,7,8,8,8]),
  (23, 't4d', 2, 3, 4, 131842, 'medium', array[7,7,8,8,8]),
  (24, 's4h', 3, 2, 4, 774, 'twist', array[3,4,5,6,6]),
  (25, 's4v', 2, 3, 4, 131841, 'twist', array[3,4,5,6,6]),
  (26, 'z4h', 3, 2, 4, 1539, 'twist', array[3,4,5,6,6]),
  (27, 'z4v', 2, 3, 4, 66306, 'twist', array[3,4,5,6,6]),
  (28, 'i5h', 5, 1, 5, 31, 'large', array[4,5,6,6,7]),
  (29, 'i5v', 1, 5, 5, 4311810305, 'large', array[4,5,6,6,7]),
  (30, 'c5a', 3, 3, 5, 65799, 'large', array[4,5,6,6,7]),
  (31, 'c5b', 3, 3, 5, 263175, 'large', array[4,5,6,6,7]),
  (32, 'c5c', 3, 3, 5, 459009, 'large', array[4,5,6,6,7]),
  (33, 'c5d', 3, 3, 5, 459780, 'large', array[4,5,6,6,7]),
  (34, 'r6h', 3, 2, 6, 1799, 'huge', array[2,3,4,5,6]),
  (35, 'r6v', 2, 3, 6, 197379, 'huge', array[2,3,4,5,6]),
  (36, 'o3', 3, 3, 9, 460551, 'huge', array[2,3,4,5,6])
on conflict (id) do update set
  key = excluded.key, w = excluded.w, h = excluded.h, cells = excluded.cells,
  mask = excluded.mask, cls = excluded.cls, weights = excluded.weights;
delete from private.blockboom_shapes where id > 36;

-- ── Hilfsfunktionen der Engine ─────────────────────────────────────────────────
create or replace function private.blockboom_new_seed()
returns bigint language sql volatile set search_path = '' as $$
  select 1 + pg_catalog.floor(pg_catalog.random() * 2147483646)::bigint
$$;

-- Passt eine Form (Bitmaske am Ursprung) irgendwo auf das Feld?
create or replace function private.blockboom_fits(p_board bigint, p_mask bigint, p_w integer, p_h integer)
returns boolean language plpgsql immutable set search_path = '' as $$
declare r integer; c integer;
begin
  for r in 0 .. 8 - p_h loop
    for c in 0 .. 8 - p_w loop
      if ((p_mask << (r * 8 + c)) & p_board) = 0 then return true; end if;
    end loop;
  end loop;
  return false;
end $$;

-- Spielt Züge ab (p_state = null → neue Partie aus p_seed). Ergebnis: geprüfter Zustand als jsonb.
-- Ungültiger Zug → Ausnahme „blockboom: …“. Regeln identisch zu games/blockboom/logic.js:
--   Platzierung 1 Punkt je Quadrat; Linien 10·n² × Combo-Stufe; Combo +1 je Löschung (max. 8),
--   zurück auf 0 nach 3 Zügen ohne Löschung; leeres Feld nach Löschung +300.
--   Neue Dreiergruppe: gewichtete Auswahl je Stufe (Punkte ≥ 1500/4000/8000/15000), Wiederholung →
--   einmal neu ziehen, Stufe 0–1 mind. 2 passende Formen (ab Versuch 8: eine), nach 16 Versuchen
--   ersetzt eine zufällige passende Form Platz 1.
create or replace function private.blockboom_run(p_seed bigint, p_state jsonb, p_moves smallint[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  c_m constant bigint := 2147483647;
  v_mask bigint[]; v_w integer[]; v_h integer[]; v_n integer[]; v_wt integer[];
  v_tot integer[] := array[0, 0, 0, 0, 0];
  v_k integer;
  v_board bigint; v_hand integer[]; v_last integer[]; v_rng bigint;
  v_score integer; v_combo integer; v_streak integer; v_lines integer; v_maxc integer;
  v_perf integer; v_placed integer; v_moves integer; v_over boolean;
  v_i integer := 0;
  v_total integer := coalesce(pg_catalog.array_length(p_moves, 1), 0);
  v_m integer; v_slot integer; v_pos integer; v_row integer; v_col integer; v_id integer;
  v_pm bigint; v_clear bigint; v_cnt integer; v_rm bigint; v_cm bigint; v_mult integer; v_pts integer;
  v_level integer; v_need integer; v_att integer; v_new integer[]; v_fit integer; v_ok boolean;
  v_r integer; v_acc integer; v_list integer[]; v_any boolean; v_x integer; v_y integer; v_s integer;
begin
  select pg_catalog.array_agg(s.mask order by s.id), pg_catalog.array_agg(s.w::integer order by s.id),
         pg_catalog.array_agg(s.h::integer order by s.id), pg_catalog.array_agg(s.cells::integer order by s.id)
    into v_mask, v_w, v_h, v_n
    from private.blockboom_shapes s;
  v_k := pg_catalog.array_length(v_mask, 1);
  select pg_catalog.array_agg(s.weights[l + 1] order by l, s.id) into v_wt
    from private.blockboom_shapes s cross join pg_catalog.generate_series(0, 4) l;
  for v_x in 0 .. 4 loop
    v_acc := 0;
    for v_s in 1 .. v_k loop v_acc := v_acc + v_wt[v_x * v_k + v_s]; end loop;
    v_tot[v_x + 1] := v_acc;
  end loop;

  if p_state is null then
    v_rng := (abs(coalesce(p_seed, 0)) % 2147483646) + 1;
    v_board := 0; v_hand := array[-1, -1, -1]; v_last := '{}';
    v_score := 0; v_combo := 0; v_streak := 0; v_lines := 0; v_maxc := 0;
    v_perf := 0; v_placed := 0; v_moves := 0; v_over := false;
  else
    v_board := (p_state->>'board')::bigint;
    v_hand := array(select t.e::integer from pg_catalog.jsonb_array_elements_text(p_state->'hand') with ordinality t(e, i) order by t.i);
    v_last := array(select t.e::integer from pg_catalog.jsonb_array_elements_text(p_state->'lastSet') with ordinality t(e, i) order by t.i);
    v_rng := (p_state->>'rng')::bigint;
    v_score := (p_state->>'score')::integer; v_combo := (p_state->>'combo')::integer;
    v_streak := (p_state->>'streak')::integer; v_lines := (p_state->>'lines')::integer;
    v_maxc := (p_state->>'maxCombo')::integer; v_perf := (p_state->>'perfects')::integer;
    v_placed := (p_state->>'placed')::integer; v_moves := (p_state->>'moves')::integer;
    v_over := (p_state->>'over')::boolean;
  end if;

  loop
    -- Hand auffüllen + Game Over prüfen (nach jedem Zug und zu Beginn)
    if not v_over then
      if v_hand[1] < 0 and v_hand[2] < 0 and v_hand[3] < 0 then
        v_level := case when v_score >= 15000 then 4 when v_score >= 8000 then 3
                        when v_score >= 4000 then 2 when v_score >= 1500 then 1 else 0 end;
        v_need := case when v_level <= 1 then 2 else 1 end;
        v_ok := false;
        for v_att in 0 .. 15 loop
          v_new := '{}';
          for v_x in 1 .. 3 loop
            for v_y in 1 .. 2 loop
              v_rng := (v_rng * 48271) % c_m;
              v_r := ((v_rng - 1) * v_tot[v_level + 1]) / (c_m - 1);
              v_acc := 0; v_id := v_k - 1;
              for v_s in 0 .. v_k - 1 loop
                v_acc := v_acc + v_wt[v_level * v_k + v_s + 1];
                if v_r < v_acc then v_id := v_s; exit; end if;
              end loop;
              exit when v_y = 2 or not (v_id = any(v_last) or v_id = any(v_new));
            end loop;
            v_new := v_new || v_id;
          end loop;
          v_fit := 0;
          for v_x in 1 .. 3 loop
            if private.blockboom_fits(v_board, v_mask[v_new[v_x] + 1], v_w[v_new[v_x] + 1], v_h[v_new[v_x] + 1]) then
              v_fit := v_fit + 1;
            end if;
          end loop;
          if v_fit >= (case when v_att < 8 then v_need else 1 end) then v_ok := true; exit; end if;
        end loop;
        if not v_ok then
          v_list := '{}';
          for v_s in 0 .. v_k - 1 loop
            if private.blockboom_fits(v_board, v_mask[v_s + 1], v_w[v_s + 1], v_h[v_s + 1]) then v_list := v_list || v_s; end if;
          end loop;
          if coalesce(pg_catalog.array_length(v_list, 1), 0) > 0 then
            v_rng := (v_rng * 48271) % c_m;
            v_r := ((v_rng - 1) * pg_catalog.array_length(v_list, 1)) / (c_m - 1);
            v_new[1] := v_list[v_r + 1];
          end if;
        end if;
        v_last := v_new; v_hand := v_new;
      end if;
      v_any := false;
      for v_x in 1 .. 3 loop
        if v_hand[v_x] >= 0 and private.blockboom_fits(v_board, v_mask[v_hand[v_x] + 1], v_w[v_hand[v_x] + 1], v_h[v_hand[v_x] + 1]) then
          v_any := true; exit;
        end if;
      end loop;
      if not v_any then v_over := true; end if;
    end if;

    exit when v_i >= v_total;
    v_i := v_i + 1;
    v_m := p_moves[v_i];
    if v_over then raise exception 'blockboom: Zug % nach Spielende', v_i; end if;
    if v_m is null or v_m < 0 or v_m >= 192 then raise exception 'blockboom: Zug % hat ein ungültiges Format', v_i; end if;
    v_slot := v_m / 64; v_pos := v_m % 64; v_row := v_pos / 8; v_col := v_pos % 8;
    v_id := v_hand[v_slot + 1];
    if v_id < 0 then raise exception 'blockboom: Zug % nutzt einen leeren Platz', v_i; end if;
    if v_row + v_h[v_id + 1] > 8 or v_col + v_w[v_id + 1] > 8 then raise exception 'blockboom: Zug % liegt außerhalb', v_i; end if;
    v_pm := v_mask[v_id + 1] << v_pos;
    if (v_pm & v_board) <> 0 then raise exception 'blockboom: Zug % überdeckt belegte Felder', v_i; end if;
    v_board := v_board | v_pm;
    v_placed := v_placed + v_n[v_id + 1];

    v_clear := 0; v_cnt := 0;
    for v_x in 0 .. 7 loop
      v_rm := 255::bigint << (v_x * 8);
      if (v_board & v_rm) = v_rm then v_clear := v_clear | v_rm; v_cnt := v_cnt + 1; end if;
      v_cm := 72340172838076673::bigint << v_x;
      if (v_board & v_cm) = v_cm then v_clear := v_clear | v_cm; v_cnt := v_cnt + 1; end if;
    end loop;
    v_board := v_board & (~v_clear);

    if v_cnt > 0 then
      v_combo := least(v_combo + 1, 8); v_streak := 0; v_mult := v_combo;
    else
      v_streak := v_streak + 1;
      if v_streak >= 3 then v_combo := 0; end if;
      v_mult := 0;
    end if;
    if v_combo > v_maxc then v_maxc := v_combo; end if;
    v_pts := v_n[v_id + 1] + (case when v_cnt > 0 then 10 * v_cnt * v_cnt * v_mult else 0 end);
    if v_cnt > 0 and v_board = 0 then v_pts := v_pts + 300; v_perf := v_perf + 1; end if;
    v_lines := v_lines + v_cnt;
    v_score := v_score + v_pts;
    v_moves := v_moves + 1;
    v_hand[v_slot + 1] := -1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'v', 1, 'board', v_board::text, 'hand', pg_catalog.to_jsonb(v_hand), 'lastSet', pg_catalog.to_jsonb(v_last),
    'rng', v_rng, 'score', v_score, 'combo', v_combo, 'streak', v_streak, 'lines', v_lines,
    'maxCombo', v_maxc, 'perfects', v_perf, 'placed', v_placed, 'moves', v_moves, 'over', v_over);
end $$;

-- ── Tabellen ───────────────────────────────────────────────────────────────────
create table if not exists public.blockboom_players (
  user_id      uuid primary key references public.accounts(id) on delete cascade,
  best_score   integer not null default 0 check (best_score >= 0),
  best_at      timestamptz,
  best_game_id uuid,
  next_game_id uuid not null default pg_catalog.gen_random_uuid(),
  next_seed    bigint not null default private.blockboom_new_seed(),
  created_at   timestamptz not null default pg_catalog.now(),
  updated_at   timestamptz not null default pg_catalog.now()
);
create index if not exists blockboom_players_best_idx on public.blockboom_players (best_score desc, best_at);

create table if not exists public.blockboom_games (
  id         uuid primary key,
  user_id    uuid not null references public.accounts(id) on delete cascade,
  seed       bigint not null,
  rules      smallint not null default 1,
  status     text not null default 'active' check (status in ('active', 'over', 'abandoned')),
  version    integer not null default 0 check (version >= 0),
  moves      smallint[] not null default '{}',
  state      jsonb not null,
  score      integer not null default 0,
  lines      integer not null default 0,
  max_combo  smallint not null default 0,
  perfects   integer not null default 0,
  play_ms    bigint not null default 0,
  validated  boolean not null default true,      -- jede gespeicherte Zugfolge ist vom Server nachgerechnet
  forced     smallint not null default 0,        -- wie oft per Konfliktauflösung ersetzt
  started_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  score_at   timestamptz not null default pg_catalog.now(),   -- Zeitpunkt der letzten Punktänderung (Woche/Monat)
  ended_at   timestamptz
);
create unique index if not exists blockboom_games_one_active on public.blockboom_games (user_id) where status = 'active';
create index if not exists blockboom_games_user_idx on public.blockboom_games (user_id, updated_at desc);
create index if not exists blockboom_games_period_idx on public.blockboom_games (score_at, score desc) where version > 0;

alter table public.blockboom_players enable row level security;
alter table public.blockboom_games enable row level security;
revoke all on table public.blockboom_players from public, anon, authenticated;
revoke all on table public.blockboom_games from public, anon, authenticated;

-- ── JSON-Bausteine ─────────────────────────────────────────────────────────────
create or replace function private.blockboom_game_json(p_id uuid, p_with_moves boolean)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'seed', g.seed, 'status', g.status, 'version', g.version, 'score', g.score,
    'lines', g.lines, 'max_combo', g.max_combo, 'perfects', g.perfects, 'play_ms', g.play_ms,
    'started_at', g.started_at, 'updated_at', g.updated_at, 'ended_at', g.ended_at,
    'moves', case when p_with_moves then pg_catalog.to_jsonb(g.moves) end)
  from public.blockboom_games g where g.id = p_id
$$;

create or replace function private.blockboom_player_json(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'best', p.best_score, 'best_at', p.best_at,
    'next_game_id', p.next_game_id, 'next_seed', p.next_seed,
    'rank', case when p.best_score > 0 then 1 + (
      select pg_catalog.count(*) from public.blockboom_players o join public.accounts a on a.id = o.user_id
      where o.best_score > p.best_score and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)) end,
    'players', (select pg_catalog.count(*) from public.blockboom_players o join public.accounts a on a.id = o.user_id
                where o.best_score > 0 and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)),
    'stats', (
      select pg_catalog.jsonb_build_object(
        'games', pg_catalog.count(*) filter (where g.status <> 'active' and g.version > 0),
        'avg_score', coalesce(pg_catalog.round(pg_catalog.avg(g.score) filter (where g.status <> 'active' and g.version > 0)), 0),
        'total_score', coalesce(pg_catalog.sum(g.score), 0),
        'lines', coalesce(pg_catalog.sum(g.lines), 0),
        'max_combo', coalesce(pg_catalog.max(g.max_combo), 0),
        'perfects', coalesce(pg_catalog.sum(g.perfects), 0),
        'play_ms', coalesce(pg_catalog.sum(g.play_ms), 0),
        'moves', coalesce(pg_catalog.sum(g.version), 0))
      from public.blockboom_games g where g.user_id = p.user_id))
  from public.blockboom_players p where p.user_id = p_user
$$;

create or replace function private.blockboom_reply(p_user uuid, p_status text, p_reason text, p_game_id uuid,
  p_with_moves boolean, p_record boolean default false)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v_cur uuid;
begin
  select g.id into v_cur from public.blockboom_games g where g.user_id = p_user and g.status = 'active';
  if v_cur is null then
    select g.id into v_cur from public.blockboom_games g where g.user_id = p_user order by g.updated_at desc limit 1;
  end if;
  return pg_catalog.jsonb_build_object(
    'status', p_status, 'reason', p_reason, 'record', p_record,
    'game', case when p_game_id is not null then private.blockboom_game_json(p_game_id, p_with_moves) end,
    'current', case when v_cur is not null then private.blockboom_game_json(v_cur, p_with_moves or v_cur is distinct from p_game_id) end,
    'player', private.blockboom_player_json(p_user),
    'server_time', pg_catalog.now());
end $$;

create or replace function private.blockboom_row_json(p_user uuid, p_rank bigint, p_score integer, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'at', p_at, 'me', a.id = p_me,
    'games', (select pg_catalog.count(*) from public.blockboom_games g where g.user_id = a.id and g.version > 0))
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.blockboom_new_seed() from public, anon, authenticated;
revoke execute on function private.blockboom_fits(bigint, bigint, integer, integer) from public, anon, authenticated;
revoke execute on function private.blockboom_run(bigint, jsonb, smallint[]) from public, anon, authenticated;
revoke execute on function private.blockboom_game_json(uuid, boolean) from public, anon, authenticated;
revoke execute on function private.blockboom_player_json(uuid) from public, anon, authenticated;
revoke execute on function private.blockboom_reply(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function private.blockboom_row_json(uuid, bigint, integer, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden ───────────────────────────────────────────────────────────
-- Liefert die aktive (sonst letzte) Partie mit Zugliste, Rekord, Rang, Statistik und Seed der nächsten Partie.
create or replace function public.blockboom_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  insert into public.blockboom_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  return private.blockboom_reply(v_me.id, 'ok', null, null, true);
end $$;

-- ── RPC: Züge synchronisieren ──────────────────────────────────────────────────
-- p_base   = Version, die der Client für den Server annimmt; p_moves = alle Züge ab p_base.
-- p_play_ms = gesamte aktive Spielzeit dieser Partie laut Client (nur Statistik, gedeckelt).
-- p_force  = Konfliktauflösung „lokalen Stand behalten“: p_base = 0 und vollständige Zugliste.
-- Antwort status: ok | mismatch (Serverstand weicht ab, Client gleicht ab) | invalid (Zug regelwidrig).
create or replace function public.blockboom_sync(
  p_username text, p_code text, p_game_id uuid, p_base integer, p_moves smallint[],
  p_play_ms bigint default 0, p_force boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_p public.blockboom_players%rowtype;
  v_g public.blockboom_games%rowtype;
  v_moves smallint[] := coalesce(p_moves, '{}');
  v_len integer := coalesce(array_length(p_moves, 1), 0);
  v_base integer := coalesce(p_base, 0);
  v_overlap integer; v_new smallint[]; v_all smallint[]; v_state jsonb; v_status text; v_score integer;
  v_record boolean := false; v_seed bigint; v_err text;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_game_id is null then raise exception 'blockboom: Partie fehlt'; end if;
  if v_len > 5000 then raise exception 'blockboom: zu viele Züge in einer Anfrage'; end if;
  if v_base < 0 then raise exception 'blockboom: ungültige Version'; end if;

  insert into public.blockboom_players (user_id) values (v_me.id) on conflict (user_id) do nothing;
  -- Zeilensperre je Spieler: gleichzeitige Anfragen (zwei Tabs/Geräte, Wiederholungen) laufen nacheinander.
  select * into v_p from public.blockboom_players where user_id = v_me.id for update;
  select * into v_g from public.blockboom_games where id = p_game_id for update;
  if found and v_g.user_id <> v_me.id then raise exception 'blockboom: unbekannte Partie'; end if;

  if not found then
    -- Neue Partie: nur mit der vom Server vergebenen ID/Seed
    if p_game_id <> v_p.next_game_id then
      return private.blockboom_reply(v_me.id, 'mismatch', 'unknown', null, true);
    end if;
    if v_base <> 0 then
      return private.blockboom_reply(v_me.id, 'mismatch', 'ahead', null, true);
    end if;
    v_seed := v_p.next_seed;
    begin
      v_state := private.blockboom_run(v_seed, null, v_moves);
    exception when raise_exception then
      if sqlerrm like 'blockboom:%' then return private.blockboom_reply(v_me.id, 'invalid', sqlerrm, null, true); end if;
      raise;
    end;
    update public.blockboom_games set status = 'abandoned', ended_at = now(), updated_at = now()
      where user_id = v_me.id and status = 'active';
    v_score := (v_state->>'score')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    insert into public.blockboom_games (id, user_id, seed, status, version, moves, state, score, lines, max_combo, perfects,
                                        play_ms, ended_at)
    values (p_game_id, v_me.id, v_seed, v_status, v_len, v_moves, v_state, v_score, (v_state->>'lines')::integer,
            (v_state->>'maxCombo')::smallint, (v_state->>'perfects')::integer,
            least(greatest(coalesce(p_play_ms, 0), 0), v_len::bigint * 300000),
            case when v_status = 'over' then now() end);
    update public.blockboom_players set next_game_id = gen_random_uuid(), next_seed = private.blockboom_new_seed(), updated_at = now()
      where user_id = v_me.id;
  else
    if p_force then
      -- Konfliktauflösung: vollständige Zugliste ersetzt den Serverstand (nicht bei beendeten Partien).
      if v_g.status = 'over' then
        return private.blockboom_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      if v_base <> 0 then raise exception 'blockboom: Ersetzen braucht die vollständige Zugliste'; end if;
      perform public._social_rate_limit_check(v_me.id, 'blockboom_force', 10, interval '1 day');
      begin
        v_state := private.blockboom_run(v_g.seed, null, v_moves);
      exception when raise_exception then
        if sqlerrm like 'blockboom:%' then return private.blockboom_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      update public.blockboom_games set status = 'abandoned', ended_at = now(), updated_at = now()
        where user_id = v_me.id and status = 'active' and id <> v_g.id;
      v_all := v_moves;
      update public.blockboom_games set forced = least(forced + 1, 32000) where id = v_g.id;
    else
      if v_g.status = 'abandoned' then
        return private.blockboom_reply(v_me.id, 'mismatch', 'replaced', v_g.id, true);
      end if;
      if v_base > v_g.version then
        return private.blockboom_reply(v_me.id, 'mismatch', 'ahead', v_g.id, true);
      end if;
      v_overlap := v_g.version - v_base;
      if v_overlap > 0 and (v_len < v_overlap or v_g.moves[v_base + 1 : v_g.version] is distinct from v_moves[1 : v_overlap]) then
        return private.blockboom_reply(v_me.id, 'mismatch',
          case when v_len <= v_overlap and v_g.moves[v_base + 1 : v_base + v_len] = v_moves then 'behind' else 'diverged' end,
          v_g.id, true);
      end if;
      v_new := v_moves[v_overlap + 1 : v_len];
      if coalesce(array_length(v_new, 1), 0) = 0 then
        update public.blockboom_games
          set play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), version::bigint * 300000))
          where id = v_g.id;
        return private.blockboom_reply(v_me.id, 'ok', null, v_g.id, false);
      end if;
      if v_g.status = 'over' then
        return private.blockboom_reply(v_me.id, 'mismatch', 'over', v_g.id, true);
      end if;
      begin
        v_state := private.blockboom_run(v_g.seed, v_g.state, v_new);
      exception when raise_exception then
        if sqlerrm like 'blockboom:%' then return private.blockboom_reply(v_me.id, 'invalid', sqlerrm, v_g.id, true); end if;
        raise;
      end;
      v_all := v_g.moves[1 : v_g.version] || v_new;
    end if;

    v_score := (v_state->>'score')::integer;
    v_status := case when (v_state->>'over')::boolean then 'over' else 'active' end;
    update public.blockboom_games set
      status = v_status,
      version = coalesce(array_length(v_all, 1), 0),
      moves = v_all,
      state = v_state,
      score = v_score,
      lines = (v_state->>'lines')::integer,
      max_combo = (v_state->>'maxCombo')::smallint,
      perfects = (v_state->>'perfects')::integer,
      play_ms = greatest(play_ms, least(greatest(coalesce(p_play_ms, 0), 0), coalesce(array_length(v_all, 1), 0)::bigint * 300000)),
      updated_at = now(),
      score_at = case when v_score <> score then now() else score_at end,
      ended_at = case when v_status = 'over' then coalesce(ended_at, now()) else null end
    where id = v_g.id;
  end if;

  -- Rekord (nur aus nachgerechneten Zügen) + Profil-Highscore
  if v_score > v_p.best_score then
    update public.blockboom_players set best_score = v_score, best_at = now(), best_game_id = p_game_id, updated_at = now()
      where user_id = v_me.id;
    update public.accounts
      set highscores = jsonb_set(coalesce(highscores, '{}'::jsonb), '{blockboom}', to_jsonb(v_score))
      where id = v_me.id and coalesce((highscores->>'blockboom')::bigint, 0) < v_score;
    v_record := true;
  end if;

  return private.blockboom_reply(v_me.id, 'ok', null, p_game_id, false, v_record);
end $$;

-- ── RPC: Bestenliste ───────────────────────────────────────────────────────────
-- p_scope: global (Rekorde) | friends (Rekorde von mir + bestätigten Freunden) | week | month
-- (beste Partie im laufenden Kalender-Zeitraum, Europe/Berlin). Ohne Login: global/week/month ohne „me“.
create or replace function public.blockboom_leaderboard(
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
  if v_scope not in ('global', 'friends', 'week', 'month') then raise exception 'blockboom: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'blockboom: Anmeldung nötig'; end if;
  v_from := case v_scope
    when 'week' then date_trunc('week', v_local) at time zone 'Europe/Berlin'
    when 'month' then date_trunc('month', v_local) at time zone 'Europe/Berlin' end;

  with scores as (
    select p.user_id, p.best_score as score, p.best_at as at
    from public.blockboom_players p
    where v_scope in ('global', 'friends') and p.best_score > 0
      and (v_scope = 'global' or p.user_id = v_me
           or (public._social_are_friends(v_me, p.user_id) and not public._social_is_blocked(v_me, p.user_id)))
    union all
    select x.user_id, x.score, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.score_at as at
      from public.blockboom_games g
      where v_scope in ('week', 'month') and g.version > 0 and g.score > 0 and g.score_at >= v_from
      order by g.user_id, g.score desc, g.score_at asc
    ) x
  ), ranked as (
    select s.user_id, s.score, s.at,
           rank() over (order by s.score desc) as rnk,
           row_number() over (order by s.score desc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
  )
  select
    (select coalesce(jsonb_agg(private.blockboom_row_json(r.user_id, r.rnk, r.score, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.blockboom_row_json(r.user_id, r.rnk, r.score, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'from', v_from);
end $$;

-- ── RPC: eigene beste Partien (Ansicht „Persönlich“) ──────────────────────────
create or replace function public.blockboom_history(p_username text, p_code text, p_limit integer default 10)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'score', g.score, 'lines', g.lines, 'max_combo', g.max_combo,
             'perfects', g.perfects, 'moves', g.version, 'status', g.status, 'started_at', g.started_at,
             'score_at', g.score_at, 'ended_at', g.ended_at) order by g.score desc, g.score_at)
    from (select * from public.blockboom_games
          where user_id = v_me.id and version > 0
          order by score desc, score_at limit least(greatest(coalesce(p_limit, 10), 1), 50)) g
  ), '[]'::jsonb);
end $$;

revoke execute on function public.blockboom_state(text, text) from public;
revoke execute on function public.blockboom_sync(text, text, uuid, integer, smallint[], bigint, boolean) from public;
revoke execute on function public.blockboom_leaderboard(text, text, text, integer, integer) from public;
revoke execute on function public.blockboom_history(text, text, integer) from public;
grant execute on function public.blockboom_state(text, text) to anon, authenticated;
grant execute on function public.blockboom_sync(text, text, uuid, integer, smallint[], bigint, boolean) to anon, authenticated;
grant execute on function public.blockboom_leaderboard(text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.blockboom_history(text, text, integer) to anon, authenticated;
