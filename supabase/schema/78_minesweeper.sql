-- =============================================================================
-- MINESWEEPER – Einzelspieler (gewertet), Duell per Matchmaking, privates Duell mit Raumcode
-- =============================================================================
-- Serverautoritativ: Die Minen eines gewerteten Spiels kennt nur der Server (private.mines_runs).
-- Jeder Zug (Aufdecken, Chording) läuft über public.mines_act; der Server rechnet Flood-Fill und Zahlen
-- (private.mines_apply, Regeln identisch zu games/minesweeper/logic.js) und schickt nur die neu
-- aufgedeckten Felder zurück. Die Minenliste kommt erst, wenn die Runde für diesen Spieler vorbei ist.
--
--   • Einzelspieler: Die Minen werden beim ersten Aufdecken gelegt – das Feld und seine Nachbarn bleiben frei.
--     Zeit: vom ersten bis zum letzten Klick. Der Client misst millisekundengenau; der Server misst mit
--     und akzeptiert die Client-Zeit nur innerhalb von ±500 ms seiner eigenen Messung (mines_clamp_ms).
--   • Duell: beide Spieler bekommen dieselbe, serverseitig erzeugte Minenanordnung mit demselben,
--     garantiert leeren Startfeld (wird für beide automatisch aufgedeckt). Start für beide zum Zeitpunkt
--     start_at (Countdown), Zeit ab start_at. Ergebnis ermittelt private.mines_settle:
--       – Wer zuerst löst, gewinnt. Fast gleichzeitige Lösungen: Gewinner steht erst fest, wenn der andere
--         die Zeit des ersten nicht mehr unterbieten kann (Toleranzfenster), gleiche Zeit = Unentschieden.
--       – Mine = diese Runde verloren; der andere spielt weiter. Beide Minen = Unentschieden.
--       – Aufgeben / Verbindung länger als 40 s weg = verloren (der andere gewinnt sofort).
--       – Zeitlimit (4 / 10 / 20 min): wer noch lebt, schlägt den, der auf eine Mine getreten ist;
--         leben beide noch, entscheidet der Fortschritt (aufgedeckte sichere Felder).
--   • Matchmaking: Warteschlange je Schwierigkeit (public.mines_queue), Paarung unter Advisory-Lock.
--   • Privates Duell: Raum mit Code (private.room_code_issue, 63_room_codes.sql), Host wählt die Schwierigkeit.
--   • Revanche: beide stimmen zu → neues Match mit denselben Spielern (mines_rematch).
--   • Bestenlisten: beste Zeit je Schwierigkeit (nur gewertete Einzelspiele), Duell-Siege, Duell-Siegquote.
--
-- Spielzüge authentifizieren sich über run_id + token (einmalig per Konto-Login ausgegeben) – kein bcrypt je Klick.
-- Benutzerdefinierte Felder und Gäste spielen nur lokal (nicht gewertet).
--
-- Setzt 05_social.sql (_social_require_account, Freunde) und 63_room_codes.sql voraus. Idempotent.
-- =============================================================================

create schema if not exists private;

-- ── Tabellen ───────────────────────────────────────────────────────────────────
create table if not exists public.mines_matches (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid,
  difficulty   text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  w            integer not null, h integer not null, m integer not null,
  safe_total   integer not null,
  opening      integer not null,
  p1           uuid not null references public.accounts(id) on delete cascade,
  p2           uuid not null references public.accounts(id) on delete cascade,
  p1_name      text not null, p2_name text not null,
  p1_avatar    text not null default '', p2_avatar text not null default '',
  start_at     timestamptz not null,
  deadline     timestamptz not null,
  status       text not null default 'running' check (status in ('running', 'done')),
  p1_status    text not null default 'playing' check (p1_status in ('playing', 'won', 'lost', 'forfeit', 'disconnect', 'timeout', 'beaten')),
  p2_status    text not null default 'playing' check (p2_status in ('playing', 'won', 'lost', 'forfeit', 'disconnect', 'timeout', 'beaten')),
  p1_progress  integer not null default 0, p2_progress integer not null default 0,
  p1_ms        integer, p2_ms integer,
  p1_seen      timestamptz not null default now(), p2_seen timestamptz not null default now(),
  p1_rematch   boolean not null default false, p2_rematch boolean not null default false,
  p1_gone      boolean not null default false, p2_gone boolean not null default false,
  winner       smallint check (winner in (0, 1, 2)),
  reason       text,
  next_match_id uuid,
  ended_at     timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 0
);
create index if not exists mines_matches_p1_idx on public.mines_matches (p1, created_at desc);
create index if not exists mines_matches_p2_idx on public.mines_matches (p2, created_at desc);

create table if not exists public.mines_rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  host        uuid not null references public.accounts(id) on delete cascade,
  guest       uuid references public.accounts(id) on delete set null,
  host_name   text not null, guest_name text,
  host_avatar text not null default '', guest_avatar text not null default '',
  difficulty  text not null default 'beginner' check (difficulty in ('beginner', 'intermediate', 'expert')),
  match_id    uuid,
  host_seen   timestamptz not null default now(), guest_seen timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 0
);

create table if not exists public.mines_queue (
  user_id    uuid primary key references public.accounts(id) on delete cascade,
  difficulty text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  joined_at  timestamptz not null default now(),
  seen_at    timestamptz not null default now()
);

create table if not exists public.mines_stats (
  user_id      uuid not null references public.accounts(id) on delete cascade,
  difficulty   text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  games        integer not null default 0,
  wins         integer not null default 0,
  losses       integer not null default 0,
  best_ms      integer,
  best_at      timestamptz,
  total_win_ms bigint not null default 0,
  duel_games   integer not null default 0,
  duel_wins    integer not null default 0,
  duel_losses  integer not null default 0,
  duel_draws   integer not null default 0,
  duel_best_ms integer,
  updated_at   timestamptz not null default now(),
  primary key (user_id, difficulty)
);
create index if not exists mines_stats_best_idx on public.mines_stats (difficulty, best_ms, best_at) where best_ms is not null;

create table if not exists private.mines_runs (
  id          uuid primary key default gen_random_uuid(),
  token       uuid not null default gen_random_uuid(),
  user_id     uuid not null references public.accounts(id) on delete cascade,
  kind        text not null check (kind in ('solo', 'duel')),
  match_id    uuid references public.mines_matches(id) on delete cascade,
  seat        smallint,
  difficulty  text not null check (difficulty in ('beginner', 'intermediate', 'expert')),
  w           integer not null, h integer not null, m integer not null,
  mines       text,                    -- '0'/'1' je Feld (Zeile für Zeile), null bis zum ersten Klick (Einzelspieler)
  rev         text not null,           -- '0'/'1' je Feld: aufgedeckt
  safe_total  integer not null,
  revealed    integer not null default 0,
  actions     integer not null default 0,
  status      text not null default 'ready' check (status in ('ready', 'playing', 'won', 'lost', 'abandoned', 'forfeit', 'disconnect', 'timeout', 'beaten')),
  started_at  timestamptz,
  ended_at    timestamptz,
  client_ms   integer,
  official_ms integer,
  hit         integer,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists mines_runs_user_idx on private.mines_runs (user_id, kind, status);
create index if not exists mines_runs_match_idx on private.mines_runs (match_id);

alter table public.mines_matches enable row level security;
alter table public.mines_rooms enable row level security;
alter table public.mines_queue enable row level security;
alter table public.mines_stats enable row level security;
alter table private.mines_runs enable row level security;

-- Matches und Räume enthalten keine Geheimnisse (Minen liegen in private.mines_runs): lesbar für Realtime.
drop policy if exists "mines matches read" on public.mines_matches;
create policy "mines matches read" on public.mines_matches for select to anon, authenticated using (true);
drop policy if exists "mines rooms read" on public.mines_rooms;
create policy "mines rooms read" on public.mines_rooms for select to anon, authenticated using (true);
revoke all on public.mines_matches, public.mines_rooms, public.mines_queue, public.mines_stats from public, anon, authenticated;
grant select on public.mines_matches, public.mines_rooms to anon, authenticated;
revoke all on private.mines_runs from public, anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.mines_matches; exception when duplicate_object or undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.mines_rooms; exception when duplicate_object or undefined_object then null; end $$;

-- ── Engine ─────────────────────────────────────────────────────────────────────
-- Feste Schwierigkeiten: [Breite, Höhe, Minen, Zeitlimit im Duell in Sekunden]
create or replace function private.mines_cfg(p_d text) returns integer[]
language sql immutable set search_path = '' as $$
  select case p_d when 'beginner' then array[9, 9, 10, 240]
                  when 'intermediate' then array[16, 16, 40, 600]
                  when 'expert' then array[30, 16, 99, 1200] end
$$;

create or replace function private.mines_now_ms() returns bigint
language sql volatile set search_path = '' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

create or replace function private.mines_ms(p_from timestamptz, p_to timestamptz) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, round(extract(epoch from (p_to - p_from)) * 1000))::integer
$$;

-- Nachbarn eines Feldes (0-basiert, Zeile für Zeile)
create or replace function private.mines_nbrs(p_w integer, p_h integer, p_i integer) returns integer[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(((p_i / p_w) + dy) * p_w + (p_i % p_w) + dx order by dy, dx), '{}')
  from generate_series(-1, 1) dy, generate_series(-1, 1) dx
  where (dx <> 0 or dy <> 0)
    and (p_i % p_w) + dx between 0 and p_w - 1
    and (p_i / p_w) + dy between 0 and p_h - 1
$$;

-- Minen zufällig legen: p_safe und (wenn genug Platz) seine Nachbarn bleiben frei → das Startfeld ist eine 0.
create or replace function private.mines_place(p_w integer, p_h integer, p_m integer, p_safe integer) returns text
language plpgsql volatile set search_path = '' as $$
declare n integer := p_w * p_h; v_ex integer[]; v_out text;
begin
  if p_m < 1 or p_m >= n then raise exception 'mines: ungültige Minenzahl'; end if;
  v_ex := case when p_safe is null then '{}'::integer[] else array[p_safe] || private.mines_nbrs(p_w, p_h, p_safe) end;
  if n - coalesce(array_length(v_ex, 1), 0) < p_m then v_ex := array[p_safe]; end if;
  select string_agg(case when c.i is null then '0' else '1' end, '' order by g.i) into v_out
  from generate_series(0, n - 1) g(i)
  left join (select s.i from generate_series(0, n - 1) s(i) where not (s.i = any(v_ex)) order by random() limit p_m) c on c.i = g.i;
  return v_out;
end $$;

-- ── Ohne Raten ─────────────────────────────────────────────────────────────────
-- Arrays hier mit Untergrenze 0 (Feldindex = Arrayindex). Nachbartabelle: 8 Einträge je Feld, -1 = keiner (nur am Ende).
create or replace function private.mines_nbtable(p_w integer, p_h integer) returns integer[]
language plpgsql immutable set search_path = '' as $$
declare n integer := p_w * p_h; v integer[] := array_fill(-1, array[n * 8], array[0]); i integer; k integer; x integer; y integer; dx integer; dy integer;
begin
  for i in 0 .. n - 1 loop
    x := i % p_w; y := i / p_w; k := 0;
    for dy in -1 .. 1 loop for dx in -1 .. 1 loop
      if (dx <> 0 or dy <> 0) and x + dx between 0 and p_w - 1 and y + dy between 0 and p_h - 1 then
        v[i * 8 + k] := (y + dy) * p_w + x + dx; k := k + 1;
      end if;
    end loop; end loop;
  end loop;
  return v;
end $$;

-- Logik-Löser, gleiche Regeln wie MinesLogic.solve (games/minesweeper/logic.js):
--   1. Zahl − erkannte Minen = 0 → verdeckte Nachbarn sicher; = Zahl verdeckter Nachbarn → alles Minen
--   2. Paarregel: zwei offene Zahlen (Abstand ≤ 2) mit gemeinsamen verdeckten Feldern → Aussage über die Felder von b außerhalb von a
--   3. Gesamtzahl der Minen
-- p_st: 0 verdeckt, 1 offen, 2 als Mine erkannt (wird fortgeschrieben). p_queue: zu prüfende offene Felder,
-- p_reveal: Feld, das zuerst geöffnet wird (Startfeld) oder null. p_ok: alle sicheren Felder offen (ohne Raten).
create or replace function private.mines_solve(p_w integer, p_h integer, p_m integer, p_mines smallint[], p_cnt smallint[],
  p_nb integer[], p_queue integer[], p_reveal integer, inout p_st smallint[], out p_ok boolean)
language plpgsql immutable set search_path = '' as $$
declare
  n integer := p_w * p_h; q integer[]; qt integer := 0; fl integer[]; ft integer := 0; v_open integer := 0; v_known integer := 0;
  i integer; k integer; c integer; r integer; u integer; f integer; ua integer; fa integer; ub integer; fb integer;
  v_both integer; v_only integer; ra integer; rb integer; ax integer; ay integer; bx integer; b integer;
  v_prog boolean; v_mine boolean; v_safe boolean; v_unk integer;
begin
  q := array_fill(0, array[18 * n + coalesce(array_length(p_queue, 1), 0) + 16], array[0]);
  fl := array_fill(0, array[9 * n + 16], array[0]);
  foreach i in array coalesce(p_queue, '{}') loop q[qt] := i; qt := qt + 1; end loop;
  if p_reveal is not null then fl[0] := p_reveal; ft := 1; end if;
  for i in 0 .. n - 1 loop
    if p_st[i] = 1 then v_open := v_open + 1; elsif p_st[i] = 2 then v_known := v_known + 1; end if;
  end loop;
  loop
    -- Öffnen (Flood-Fill); jede neu offene Zahl und ihre offenen Nachbarn kommen in die Warteschlange
    while ft > 0 loop
      ft := ft - 1; c := fl[ft];
      continue when p_st[c] <> 0;
      if p_mines[c] = 1 then raise exception 'mines: Löser öffnet Mine'; end if;
      p_st[c] := 1; v_open := v_open + 1; q[qt] := c; qt := qt + 1;
      for k in 0 .. 7 loop
        r := p_nb[c * 8 + k]; exit when r < 0;
        if p_st[r] = 1 then q[qt] := r; qt := qt + 1;
        elsif p_st[r] = 0 and p_cnt[c] = 0 then fl[ft] := r; ft := ft + 1; end if;
      end loop;
    end loop;
    -- 1. Einzelregel (je Eintrag; sichere Felder werden oben geöffnet)
    if qt > 0 then
      qt := qt - 1; i := q[qt];
      continue when p_st[i] <> 1 or p_cnt[i] = 0;
      u := 0; f := 0;
      for k in 0 .. 7 loop
        c := p_nb[i * 8 + k]; exit when c < 0;
        if p_st[c] = 0 then u := u + 1; elsif p_st[c] = 2 then f := f + 1; end if;
      end loop;
      continue when u = 0;
      if p_cnt[i] - f = 0 then
        for k in 0 .. 7 loop c := p_nb[i * 8 + k]; exit when c < 0; if p_st[c] = 0 then fl[ft] := c; ft := ft + 1; end if; end loop;
      elsif p_cnt[i] - f = u then
        for k in 0 .. 7 loop
          c := p_nb[i * 8 + k]; exit when c < 0;
          if p_st[c] = 0 then
            p_st[c] := 2; v_known := v_known + 1;
            for b in 0 .. 7 loop r := p_nb[c * 8 + b]; exit when r < 0; if p_st[r] = 1 then q[qt] := r; qt := qt + 1; end if; end loop;
          end if;
        end loop;
      end if;
      continue;
    end if;
    if v_open = n - p_m then p_ok := true; return; end if;
    -- 2. Paarregel
    v_prog := false;
    <<la>> for a in 0 .. n - 1 loop
      continue la when p_st[a] <> 1 or p_cnt[a] = 0;
      ax := a % p_w; ay := a / p_w;
      for dy in -2 .. 2 loop
        continue when ay + dy < 0 or ay + dy >= p_h;
        <<lb>> for dx in -2 .. 2 loop
          bx := ax + dx;
          continue lb when (dx = 0 and dy = 0) or bx < 0 or bx >= p_w;
          b := (ay + dy) * p_w + bx;
          continue lb when p_st[b] <> 1 or p_cnt[b] = 0;
          ua := 0; fa := 0;
          for k in 0 .. 7 loop
            c := p_nb[a * 8 + k]; exit when c < 0;
            if p_st[c] = 0 then ua := ua + 1; elsif p_st[c] = 2 then fa := fa + 1; end if;
          end loop;
          continue la when ua = 0;
          ub := 0; fb := 0; v_both := 0;
          for k in 0 .. 7 loop
            c := p_nb[b * 8 + k]; exit when c < 0;
            if p_st[c] = 0 then
              ub := ub + 1;
              if abs(c % p_w - ax) <= 1 and abs(c / p_w - ay) <= 1 then v_both := v_both + 1; end if;
            elsif p_st[c] = 2 then fb := fb + 1; end if;
          end loop;
          v_only := ub - v_both;
          continue lb when v_both = 0 or v_only = 0;
          ra := p_cnt[a] - fa; rb := p_cnt[b] - fb;
          v_mine := rb - least(ra, v_both) = v_only;
          v_safe := rb = greatest(0, ra - (ua - v_both));
          continue lb when not v_mine and not v_safe;
          for k in 0 .. 7 loop
            c := p_nb[b * 8 + k]; exit when c < 0;
            continue when p_st[c] <> 0 or (abs(c % p_w - ax) <= 1 and abs(c / p_w - ay) <= 1);
            if v_mine then
              p_st[c] := 2; v_known := v_known + 1;
              for i in 0 .. 7 loop r := p_nb[c * 8 + i]; exit when r < 0; if p_st[r] = 1 then q[qt] := r; qt := qt + 1; end if; end loop;
            else
              -- sofort öffnen (wie MinesLogic.solve), damit die nächsten Paare den neuen Stand sehen
              fl[ft] := c; ft := ft + 1;
              while ft > 0 loop
                ft := ft - 1; i := fl[ft];
                continue when p_st[i] <> 0;
                if p_mines[i] = 1 then raise exception 'mines: Löser öffnet Mine'; end if;
                p_st[i] := 1; v_open := v_open + 1; q[qt] := i; qt := qt + 1;
                for f in 0 .. 7 loop
                  r := p_nb[i * 8 + f]; exit when r < 0;
                  if p_st[r] = 1 then q[qt] := r; qt := qt + 1;
                  elsif p_st[r] = 0 and p_cnt[i] = 0 then fl[ft] := r; ft := ft + 1; end if;
                end loop;
              end loop;
            end if;
          end loop;
          v_prog := true;
        end loop;
      end loop;
    end loop;
    continue when v_prog;
    -- 3. Gesamtzahl der Minen
    if v_known = p_m then
      for i in 0 .. n - 1 loop if p_st[i] = 0 then fl[ft] := i; ft := ft + 1; end if; end loop;
      continue;
    end if;
    v_unk := 0;
    for i in 0 .. n - 1 loop if p_st[i] = 0 then v_unk := v_unk + 1; end if; end loop;
    p_ok := p_m - v_known = v_unk;
    return;
  end loop;
end $$;

-- Minenkette ('0'/'1') → Array mit Untergrenze 0 und Zahlen
create or replace function private.mines_bits(p_mines text) returns smallint[]
language plpgsql immutable set search_path = '' as $$
declare n integer := char_length(p_mines); v smallint[] := array_fill(0::smallint, array[n], array[0]); i integer;
begin
  for i in 0 .. n - 1 loop if substr(p_mines, i + 1, 1) = '1' then v[i] := 1; end if; end loop;
  return v;
end $$;
create or replace function private.mines_counts(p_mines smallint[], p_nb integer[]) returns smallint[]
language plpgsql immutable set search_path = '' as $$
declare n integer := array_length(p_mines, 1); v smallint[] := array_fill(0::smallint, array[n], array[0]); i integer; k integer; c integer;
begin
  for i in 0 .. n - 1 loop
    continue when p_mines[i] = 0;
    for k in 0 .. 7 loop c := p_nb[i * 8 + k]; exit when c < 0; v[c] := v[c] + 1; end loop;
  end loop;
  return v;
end $$;

-- Ist das Feld vom Startfeld aus ohne Raten lösbar? (= MinesLogic.solvable)
create or replace function private.mines_solvable(p_w integer, p_h integer, p_m integer, p_mines text, p_start integer) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_mines smallint[] := private.mines_bits(p_mines); v_nb integer[] := private.mines_nbtable(p_w, p_h); r record;
begin
  if v_mines[p_start] = 1 then return false; end if;
  select * into r from private.mines_solve(p_w, p_h, p_m, v_mines, private.mines_counts(v_mines, v_nb), v_nb, '{}', p_start,
                                            array_fill(0::smallint, array[p_w * p_h], array[0]));
  return r.p_ok;
end $$;

-- Minen legen, vom Startfeld p_safe aus ohne Raten lösbar (Ablauf wie MinesLogic.generateNoGuess):
-- zufällig legen und lösen; steckt der Löser fest, eine Mine am Rand des offenen Bereichs auf ein verdecktes Innenfeld
-- umlegen und weiterlösen. Gelöst nach Umlegen → frische Prüfung vom Start. Kein Innenfeld frei → neu würfeln.
create or replace function private.mines_generate(p_w integer, p_h integer, p_m integer, p_safe integer) returns text
language plpgsql volatile set search_path = '' as $$
declare
  n integer := p_w * p_h; v_txt text; v_mines smallint[]; v_cnt smallint[]; v_nb integer[]; v_st smallint[]; v_ex boolean[];
  v_queue integer[] := '{}'; v_reveal integer; v_resumed boolean := false; v_front integer[]; v_inner integer[]; nf integer; ni integer;
  v_adj boolean; r record; i integer; k integer; c integer; d integer; q integer; step integer;
begin
  v_txt := private.mines_place(p_w, p_h, p_m, p_safe);
  if p_safe is null then return v_txt; end if;
  v_nb := private.mines_nbtable(p_w, p_h);
  v_mines := private.mines_bits(v_txt);
  v_ex := array_fill(false, array[n], array[0]);
  v_ex[p_safe] := true;
  for k in 0 .. 7 loop c := v_nb[p_safe * 8 + k]; exit when c < 0; if v_mines[c] = 0 then v_ex[c] := true; end if; end loop;
  v_cnt := private.mines_counts(v_mines, v_nb);
  v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe;
  v_front := array_fill(0, array[n], array[0]); v_inner := array_fill(0, array[n], array[0]);
  for step in 1 .. 400 loop
    select * into r from private.mines_solve(p_w, p_h, p_m, v_mines, v_cnt, v_nb, v_queue, v_reveal, v_st);
    v_st := r.p_st; v_queue := '{}'; v_reveal := null;
    if r.p_ok then
      if not v_resumed then
        return array_to_string(array(select v_mines[g] from generate_series(0, n - 1) g order by g), '');
      end if;
      -- frische Gegenprüfung vom Startfeld
      v_cnt := private.mines_counts(v_mines, v_nb);
      v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe; v_resumed := false;
      continue;
    end if;
    nf := 0; ni := 0;
    for i in 0 .. n - 1 loop
      continue when v_st[i] <> 0 or v_ex[i];
      v_adj := false;
      for k in 0 .. 7 loop q := v_nb[i * 8 + k]; exit when q < 0; if v_st[q] = 1 then v_adj := true; exit; end if; end loop;
      if v_adj then
        if v_mines[i] = 1 then v_front[nf] := i; nf := nf + 1; end if;
      elsif v_mines[i] = 0 then v_inner[ni] := i; ni := ni + 1; end if;
    end loop;
    if nf = 0 or ni = 0 then
      v_mines := private.mines_bits(private.mines_place(p_w, p_h, p_m, p_safe));
      v_cnt := private.mines_counts(v_mines, v_nb);
      v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe; v_resumed := false;
      continue;
    end if;
    c := v_front[floor(random() * nf)::integer]; d := v_inner[floor(random() * ni)::integer];
    v_mines[c] := 0; v_mines[d] := 1;
    for k in 0 .. 7 loop
      q := v_nb[c * 8 + k];
      if q >= 0 then v_cnt[q] := v_cnt[q] - 1; if v_st[q] = 1 then v_queue := v_queue || q; end if; end if;
      q := v_nb[d * 8 + k];
      if q >= 0 then v_cnt[q] := v_cnt[q] + 1; end if;
    end loop;
    v_resumed := true;
  end loop;
  -- (nur bei sehr dichten Feldern denkbar) letzter Stand, Startbereich bleibt frei
  return array_to_string(array(select v_mines[g] from generate_series(0, n - 1) g order by g), '');
end $$;

-- Ein Zug. p_action: reveal | chord. p_flags: Flaggen des Spielers (nur fürs Chording und damit Flood-Fill
-- geflaggte Felder auslässt). Ergebnis: { rev, cells: [[feld, zahl], …], hit, revealed, changed }.
-- Regeln identisch zu MinesLogic.apply (games/minesweeper/logic.js):
--   reveal: verdecktes, ungeflaggtes Feld; Mine → hit; sonst Flood-Fill (0-Felder öffnen ihre Nachbarn,
--           geflaggte Felder bleiben zu).
--   chord:  aufgedeckte Zahl, deren Flaggen-Nachbarn genau der Zahl entsprechen → alle anderen verdeckten
--           Nachbarn werden aufgedeckt (Mine darunter → hit, kleinster Index).
create or replace function private.mines_apply(p_w integer, p_h integer, p_mines text, p_rev text,
  p_action text, p_cell integer, p_flags integer[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  n integer := p_w * p_h;
  v_mine boolean[]; v_rev boolean[]; v_flag boolean[]; v_cnt integer[];
  v_ci integer[] := '{}'; v_cn integer[] := '{}';
  v_hit integer; v_targets integer[] := '{}'; v_stack integer[]; v_len integer;
  i integer; p integer; q integer; x integer; y integer; nx integer; ny integer; c integer; f integer; v_total integer;
begin
  if p_cell is null or p_cell < 0 or p_cell >= n then raise exception 'mines: ungültiges Feld'; end if;
  if char_length(p_mines) <> n or char_length(p_rev) <> n then raise exception 'mines: Feld beschädigt'; end if;
  v_mine := array(select substr(p_mines, g, 1) = '1' from generate_series(1, n) g order by g);
  v_rev := array(select substr(p_rev, g, 1) = '1' from generate_series(1, n) g order by g);
  v_flag := array_fill(false, array[n]);
  foreach f in array coalesce(p_flags, '{}'::integer[]) loop
    if f between 0 and n - 1 and not v_rev[f + 1] then v_flag[f + 1] := true; end if;
  end loop;
  v_cnt := array_fill(0, array[n]);
  for i in 0 .. n - 1 loop
    if v_mine[i + 1] then
      x := i % p_w; y := i / p_w;
      for dy in -1 .. 1 loop for dx in -1 .. 1 loop
        nx := x + dx; ny := y + dy;
        if (dx <> 0 or dy <> 0) and nx between 0 and p_w - 1 and ny between 0 and p_h - 1 then
          v_cnt[ny * p_w + nx + 1] := v_cnt[ny * p_w + nx + 1] + 1;
        end if;
      end loop; end loop;
    end if;
  end loop;

  if p_action = 'reveal' then
    if not v_rev[p_cell + 1] and not v_flag[p_cell + 1] then v_targets := array[p_cell]; end if;
  elsif p_action = 'chord' then
    if v_rev[p_cell + 1] and v_cnt[p_cell + 1] > 0 then
      c := 0;
      x := p_cell % p_w; y := p_cell / p_w;
      for dy in -1 .. 1 loop for dx in -1 .. 1 loop
        nx := x + dx; ny := y + dy;
        if (dx <> 0 or dy <> 0) and nx between 0 and p_w - 1 and ny between 0 and p_h - 1 then
          q := ny * p_w + nx;
          if not v_rev[q + 1] then
            if v_flag[q + 1] then c := c + 1; else v_targets := v_targets || q; end if;
          end if;
        end if;
      end loop; end loop;
      if c <> v_cnt[p_cell + 1] then v_targets := '{}'; end if;
    end if;
  else
    raise exception 'mines: unbekannte Aktion';
  end if;

  foreach p in array v_targets loop
    if v_mine[p + 1] then v_hit := case when v_hit is null then p else least(v_hit, p) end; end if;
  end loop;

  if v_hit is null then
    foreach p in array v_targets loop
      v_stack := array[p];
      loop
        v_len := coalesce(array_length(v_stack, 1), 0);
        exit when v_len = 0;
        q := v_stack[v_len];
        v_stack := v_stack[1:v_len - 1];
        continue when v_rev[q + 1];
        v_rev[q + 1] := true;
        v_ci := v_ci || q; v_cn := v_cn || v_cnt[q + 1];
        if v_cnt[q + 1] = 0 then
          x := q % p_w; y := q / p_w;
          for dy in -1 .. 1 loop for dx in -1 .. 1 loop
            nx := x + dx; ny := y + dy;
            if (dx <> 0 or dy <> 0) and nx between 0 and p_w - 1 and ny between 0 and p_h - 1 then
              i := ny * p_w + nx;
              if not v_rev[i + 1] and not v_flag[i + 1] and not v_mine[i + 1] then v_stack := v_stack || i; end if;
            end if;
          end loop; end loop;
        end if;
      end loop;
    end loop;
  end if;

  select count(*) into v_total from unnest(v_rev) r where r;
  return jsonb_build_object(
    'rev', array_to_string(array(select case when v_rev[g] then '1' else '0' end from generate_series(1, n) g order by g), ''),
    'cells', coalesce((select jsonb_agg(jsonb_build_array(v_ci[k], v_cn[k]) order by k) from generate_subscripts(v_ci, 1) k), '[]'::jsonb),
    'hit', v_hit,
    'revealed', v_total,
    'changed', v_hit is not null or coalesce(array_length(v_ci, 1), 0) > 0);
end $$;

-- Alle aufgedeckten Felder mit Zahl (für Wiederaufnahme nach Neuladen)
create or replace function private.mines_cells(p_w integer, p_h integer, p_mines text, p_rev text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.i,
           (select count(*) from unnest(private.mines_nbrs(p_w, p_h, g.i)) q where substr(p_mines, q + 1, 1) = '1')) order by g.i), '[]'::jsonb)
  from generate_series(0, p_w * p_h - 1) g(i)
  where substr(p_rev, g.i + 1, 1) = '1'
$$;

create or replace function private.mines_list(p_mines text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(g.i - 1 order by g.i), '[]'::jsonb)
  from generate_series(1, char_length(coalesce(p_mines, ''))) g(i) where substr(p_mines, g.i, 1) = '1'
$$;

-- Client-Zeit nur innerhalb ±500 ms der Servermessung (Netzlaufzeit), sonst Serverzeit.
create or replace function private.mines_clamp_ms(p_server integer, p_client integer) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, greatest(p_server - 500, least(p_server + 500, coalesce(p_client, p_server))))
$$;

create or replace function private.mines_who(p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', left(coalesce(nullif(trim(a.display_name), ''), a.username), 24),
                            'avatar', left(coalesce(av.value, nullif(a.avatar, ''), ''), 80))
  from public.accounts a left join public.avatars av on av.id = a.avatar_id where a.id = p_user
$$;

-- ── JSON ───────────────────────────────────────────────────────────────────────
create or replace function private.mines_run_json(p_id uuid, p_full boolean) returns jsonb
language plpgsql stable set search_path = '' as $$
declare r private.mines_runs; v_started boolean; v_over boolean;
begin
  select * into r from private.mines_runs where id = p_id;
  if not found then return null; end if;
  v_started := r.started_at is not null and r.started_at <= pg_catalog.clock_timestamp();
  v_over := r.status not in ('ready', 'playing');
  return jsonb_build_object(
    'id', r.id, 'token', r.token, 'kind', r.kind, 'difficulty', r.difficulty, 'w', r.w, 'h', r.h, 'm', r.m,
    'status', r.status, 'revealed', r.revealed, 'safe_total', r.safe_total, 'official_ms', r.official_ms, 'hit', r.hit,
    'match_id', r.match_id, 'seat', r.seat,
    'elapsed_ms', case when v_started then private.mines_ms(r.started_at, coalesce(r.ended_at, pg_catalog.clock_timestamp())) else 0 end,
    'cells', case when p_full and v_started and r.mines is not null then private.mines_cells(r.w, r.h, r.mines, r.rev) else '[]'::jsonb end,
    'mines', case when v_over and r.mines is not null then private.mines_list(r.mines) end,
    'now', private.mines_now_ms());
end $$;

create or replace function private.mines_match_json(p_id uuid, p_seat smallint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', mt.id, 'room_id', mt.room_id, 'difficulty', mt.difficulty, 'w', mt.w, 'h', mt.h, 'm', mt.m,
    'safe_total', mt.safe_total, 'status', mt.status, 'winner', mt.winner, 'reason', mt.reason,
    'start_at', (extract(epoch from mt.start_at) * 1000)::bigint,
    'deadline', (extract(epoch from mt.deadline) * 1000)::bigint,
    'next_match_id', mt.next_match_id, 'seat', p_seat, 'version', mt.version,
    'p1', jsonb_build_object('id', mt.p1, 'name', mt.p1_name, 'avatar', mt.p1_avatar, 'status', mt.p1_status,
           'progress', mt.p1_progress, 'ms', mt.p1_ms, 'online', mt.p1_seen > pg_catalog.clock_timestamp() - interval '12 seconds',
           'rematch', mt.p1_rematch, 'gone', mt.p1_gone),
    'p2', jsonb_build_object('id', mt.p2, 'name', mt.p2_name, 'avatar', mt.p2_avatar, 'status', mt.p2_status,
           'progress', mt.p2_progress, 'ms', mt.p2_ms, 'online', mt.p2_seen > pg_catalog.clock_timestamp() - interval '12 seconds',
           'rematch', mt.p2_rematch, 'gone', mt.p2_gone),
    'now', private.mines_now_ms())
  from public.mines_matches mt where mt.id = p_id
$$;

create or replace function private.mines_room_json(p_id uuid, p_me uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'difficulty', r.difficulty, 'match_id', r.match_id, 'version', r.version,
    'is_host', r.host = p_me,
    'host', jsonb_build_object('id', r.host, 'name', r.host_name, 'avatar', r.host_avatar,
            'online', r.host_seen > pg_catalog.clock_timestamp() - interval '15 seconds'),
    'guest', case when r.guest is not null then jsonb_build_object('id', r.guest, 'name', r.guest_name, 'avatar', r.guest_avatar,
            'online', r.guest_seen > pg_catalog.clock_timestamp() - interval '15 seconds') end,
    'match', case when r.match_id is not null then (
      select jsonb_build_object('id', mt.id, 'status', mt.status, 'next_match_id', mt.next_match_id)
      from public.mines_matches mt where mt.id = r.match_id) end,
    'run', (select jsonb_build_object('id', x.id, 'token', x.token) from private.mines_runs x
            where x.match_id = r.match_id and x.user_id = p_me),
    'now', private.mines_now_ms())
  from public.mines_rooms r where r.id = p_id
$$;

-- ── Statistik ──────────────────────────────────────────────────────────────────
-- Einzelspiel beendet: true = neuer persönlicher Rekord
create or replace function private.mines_solo_stats(p_user uuid, p_d text, p_won boolean, p_ms integer) returns boolean
language plpgsql set search_path = '' as $$
declare v_best integer;
begin
  insert into public.mines_stats (user_id, difficulty) values (p_user, p_d) on conflict do nothing;
  select best_ms into v_best from public.mines_stats where user_id = p_user and difficulty = p_d for update;
  update public.mines_stats set
    games = games + 1,
    wins = wins + case when p_won then 1 else 0 end,
    losses = losses + case when p_won then 0 else 1 end,
    total_win_ms = total_win_ms + case when p_won then p_ms else 0 end,
    best_ms = case when p_won and (best_ms is null or p_ms < best_ms) then p_ms else best_ms end,
    best_at = case when p_won and (best_ms is null or p_ms < best_ms) then pg_catalog.now() else best_at end,
    updated_at = pg_catalog.now()
  where user_id = p_user and difficulty = p_d;
  return p_won and (v_best is null or p_ms < v_best);
end $$;

create or replace function private.mines_duel_stats(p_match uuid) returns void
language plpgsql set search_path = '' as $$
declare mt public.mines_matches; s integer; u uuid; won boolean; ms integer;
begin
  select * into mt from public.mines_matches where id = p_match;
  for s in 1 .. 2 loop
    u := case when s = 1 then mt.p1 else mt.p2 end;
    ms := case when s = 1 then mt.p1_ms else mt.p2_ms end;
    won := mt.winner = s and (case when s = 1 then mt.p1_status else mt.p2_status end) = 'won';
    insert into public.mines_stats (user_id, difficulty) values (u, mt.difficulty) on conflict do nothing;
    update public.mines_stats set
      duel_games = duel_games + 1,
      duel_wins = duel_wins + case when mt.winner = s then 1 else 0 end,
      duel_losses = duel_losses + case when mt.winner is not null and mt.winner not in (0, s) then 1 else 0 end,
      duel_draws = duel_draws + case when mt.winner = 0 then 1 else 0 end,
      duel_best_ms = case when won and (duel_best_ms is null or ms < duel_best_ms) then ms else duel_best_ms end,
      updated_at = pg_catalog.now()
    where user_id = u and difficulty = mt.difficulty;
  end loop;
end $$;

-- ── Duell: Match anlegen ───────────────────────────────────────────────────────
create or replace function private.mines_new_match(p_a uuid, p_b uuid, p_d text, p_room uuid) returns uuid
language plpgsql volatile set search_path = '' as $$
declare
  v_cfg integer[] := private.mines_cfg(p_d); w integer; h integer; m integer; n integer;
  v_open integer; v_mines text; v_start timestamptz; v_apply jsonb; v_id uuid; wa jsonb; wb jsonb;
begin
  if v_cfg is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  if p_a = p_b then raise exception 'mines: Gegner fehlt'; end if;
  w := v_cfg[1]; h := v_cfg[2]; m := v_cfg[3]; n := w * h;
  -- Startfeld nicht am Rand (größere Anfangsfläche), Nachbarn minenfrei → garantiert eine 0
  v_open := (1 + floor(random() * (h - 2)))::integer * w + (1 + floor(random() * (w - 2)))::integer;
  v_mines := private.mines_generate(w, h, m, v_open);
  v_apply := private.mines_apply(w, h, v_mines, repeat('0', n), 'reveal', v_open, '{}');
  v_start := pg_catalog.clock_timestamp() + interval '6 seconds';
  wa := private.mines_who(p_a); wb := private.mines_who(p_b);
  insert into public.mines_matches (room_id, difficulty, w, h, m, safe_total, opening, p1, p2, p1_name, p2_name, p1_avatar, p2_avatar,
    start_at, deadline, p1_progress, p2_progress, p1_seen, p2_seen)
  values (p_room, p_d, w, h, m, n - m, v_open, p_a, p_b, wa->>'name', wb->>'name', coalesce(wa->>'avatar', ''), coalesce(wb->>'avatar', ''),
    v_start, v_start + make_interval(secs => v_cfg[4]), (v_apply->>'revealed')::integer, (v_apply->>'revealed')::integer,
    pg_catalog.now(), pg_catalog.now())
  returning id into v_id;
  insert into private.mines_runs (user_id, kind, match_id, seat, difficulty, w, h, m, mines, rev, safe_total, revealed, status, started_at)
  values (p_a, 'duel', v_id, 1, p_d, w, h, m, v_mines, v_apply->>'rev', n - m, (v_apply->>'revealed')::integer, 'playing', v_start),
         (p_b, 'duel', v_id, 2, p_d, w, h, m, v_mines, v_apply->>'rev', n - m, (v_apply->>'revealed')::integer, 'playing', v_start);
  return v_id;
end $$;

-- ── Duell: Ergebnis ermitteln (idempotent, Aufrufer hält die Zeilensperre) ─────
create or replace function private.mines_settle(p_match uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare
  mt public.mines_matches; v_now timestamptz := pg_catalog.clock_timestamp(); v_el integer;
  s1 text; s2 text; v_win smallint; v_reason text; v_done boolean := false; k1 integer; k2 integer;
begin
  select * into mt from public.mines_matches where id = p_match for update;
  if not found or mt.status = 'done' then return; end if;
  v_el := private.mines_ms(mt.start_at, v_now);
  s1 := mt.p1_status; s2 := mt.p2_status;
  -- Vor dem Start zählt nur Aufgeben (Herzschläge kommen erst mit dem Spiel)
  if v_now >= mt.start_at then
    if s1 = 'playing' and mt.p1_seen < v_now - interval '40 seconds' then s1 := 'disconnect'; end if;
    if s2 = 'playing' and mt.p2_seen < v_now - interval '40 seconds' then s2 := 'disconnect'; end if;
  end if;
  if v_now >= mt.deadline then
    if s1 = 'playing' then s1 := 'timeout'; end if;
    if s2 = 'playing' then s2 := 'timeout'; end if;
  end if;

  if s1 = 'won' and s2 = 'won' then
    v_done := true;
    v_win := case when mt.p1_ms < mt.p2_ms then 1 when mt.p2_ms < mt.p1_ms then 2 else 0 end;
    v_reason := case when v_win = 0 then 'tie' else 'solved' end;
  elsif s1 = 'won' and (s2 <> 'playing' or v_el > mt.p1_ms + 600) then
    if s2 = 'playing' then s2 := 'beaten'; end if;
    v_done := true; v_win := 1; v_reason := 'solved';
  elsif s2 = 'won' and (s1 <> 'playing' or v_el > mt.p2_ms + 600) then
    if s1 = 'playing' then s1 := 'beaten'; end if;
    v_done := true; v_win := 2; v_reason := 'solved';
  elsif s1 in ('forfeit', 'disconnect') and s2 = 'playing' then
    v_done := true; v_win := 2; v_reason := s1;
  elsif s2 in ('forfeit', 'disconnect') and s1 = 'playing' then
    v_done := true; v_win := 1; v_reason := s2;
  elsif s1 not in ('playing', 'won') and s2 not in ('playing', 'won') then
    v_done := true;
    k1 := case when s1 = 'timeout' then 1 else 0 end; k2 := case when s2 = 'timeout' then 1 else 0 end;
    if k1 = 1 and k2 = 1 then
      v_win := case when mt.p1_progress > mt.p2_progress then 1 when mt.p2_progress > mt.p1_progress then 2 else 0 end;
      v_reason := 'timeout';
    elsif k1 <> k2 then
      v_win := case when k1 > k2 then 1 else 2 end;
      v_reason := case when (case when k1 > k2 then s2 else s1 end) in ('forfeit', 'disconnect') then (case when k1 > k2 then s2 else s1 end) else 'mine' end;
    else
      v_win := 0; v_reason := 'draw';
    end if;
  end if;

  if s1 is distinct from mt.p1_status or s2 is distinct from mt.p2_status or v_done then
    update public.mines_matches set
      p1_status = s1, p2_status = s2,
      status = case when v_done then 'done' else status end,
      winner = case when v_done then v_win else winner end,
      reason = case when v_done then v_reason else reason end,
      ended_at = case when v_done then v_now else ended_at end,
      version = version + 1, updated_at = v_now
    where id = p_match;
    update private.mines_runs r set
      status = case when r.seat = 1 then s1 else s2 end,
      ended_at = coalesce(r.ended_at, v_now), updated_at = v_now
    where r.match_id = p_match and r.status = 'playing' and (case when r.seat = 1 then s1 else s2 end) <> 'playing';
    if v_done then perform private.mines_duel_stats(p_match); end if;
  end if;
end $$;

revoke execute on function private.mines_cfg(text), private.mines_now_ms(), private.mines_ms(timestamptz, timestamptz),
  private.mines_nbrs(integer, integer, integer), private.mines_generate(integer, integer, integer, integer),
  private.mines_place(integer, integer, integer, integer), private.mines_nbtable(integer, integer),
  private.mines_solve(integer, integer, integer, smallint[], smallint[], integer[], integer[], integer, smallint[]),
  private.mines_bits(text), private.mines_counts(smallint[], integer[]), private.mines_solvable(integer, integer, integer, text, integer),
  private.mines_apply(integer, integer, text, text, text, integer, integer[]), private.mines_cells(integer, integer, text, text),
  private.mines_list(text), private.mines_clamp_ms(integer, integer), private.mines_who(uuid), private.mines_run_json(uuid, boolean),
  private.mines_match_json(uuid, smallint), private.mines_room_json(uuid, uuid), private.mines_solo_stats(uuid, text, boolean, integer),
  private.mines_duel_stats(uuid), private.mines_new_match(uuid, uuid, text, uuid), private.mines_settle(uuid)
  from public, anon, authenticated;

-- ── RPC: Profil (Statistik, laufende Partien) ──────────────────────────────────
create or replace function public.mines_profile(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_solo uuid; v_duel uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  select id into v_solo from private.mines_runs where user_id = v_me.id and kind = 'solo' and status in ('ready', 'playing')
    order by created_at desc limit 1;
  select r.id into v_duel from private.mines_runs r join public.mines_matches mt on mt.id = r.match_id
    where r.user_id = v_me.id and r.kind = 'duel' and r.status = 'playing' and mt.status = 'running' and not
      (case when r.seat = 1 then mt.p1_gone else mt.p2_gone end)
    order by r.created_at desc limit 1;
  return jsonb_build_object(
    'stats', coalesce((select jsonb_object_agg(s.difficulty, jsonb_build_object(
        'games', s.games, 'wins', s.wins, 'losses', s.losses, 'best_ms', s.best_ms, 'best_at', s.best_at,
        'avg_ms', case when s.wins > 0 then round(s.total_win_ms::numeric / s.wins) end,
        'duel_games', s.duel_games, 'duel_wins', s.duel_wins, 'duel_losses', s.duel_losses, 'duel_draws', s.duel_draws,
        'duel_best_ms', s.duel_best_ms,
        'rank', case when s.best_ms is not null then 1 + (select count(*) from public.mines_stats o join public.accounts a on a.id = o.user_id
                  where o.difficulty = s.difficulty and o.best_ms < s.best_ms and not a.locked and not coalesce(a.ban_leaderboard, false)) end))
      from public.mines_stats s where s.user_id = v_me.id), '{}'::jsonb),
    'solo', case when v_solo is not null then private.mines_run_json(v_solo, false) end,
    'duel', case when v_duel is not null then private.mines_run_json(v_duel, false) end,
    'now', private.mines_now_ms());
end $$;

-- ── RPC: Einzelspiel starten (gewertet) ────────────────────────────────────────
-- Eine laufende Partie wird abgebrochen; wurde darin schon aufgedeckt, zählt sie als verloren (wie bei Windows).
create or replace function public.mines_solo_start(p_username text, p_code text, p_difficulty text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_cfg integer[] := private.mines_cfg(p_difficulty); r record; v_id uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  if v_cfg is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  for r in select id, difficulty, status from private.mines_runs
           where user_id = v_me.id and kind = 'solo' and status in ('ready', 'playing') for update loop
    update private.mines_runs set status = 'abandoned', ended_at = pg_catalog.now(), updated_at = pg_catalog.now() where id = r.id;
    if r.status = 'playing' then perform private.mines_solo_stats(v_me.id, r.difficulty, false, null); end if;
  end loop;
  -- Aufräumen: beendete Einzelspiele nach 7 Tagen (die Statistik steht in mines_stats)
  delete from private.mines_runs where user_id = v_me.id and kind = 'solo' and status not in ('ready', 'playing')
    and updated_at < pg_catalog.now() - interval '7 days';
  insert into private.mines_runs (user_id, kind, difficulty, w, h, m, rev, safe_total, status)
  values (v_me.id, 'solo', p_difficulty, v_cfg[1], v_cfg[2], v_cfg[3], repeat('0', v_cfg[1] * v_cfg[2]), v_cfg[1] * v_cfg[2] - v_cfg[3], 'ready')
  returning id into v_id;
  return private.mines_run_json(v_id, false);
end $$;

-- ── RPC: Spielstand einer Partie (Wiederaufnahme) ──────────────────────────────
create or replace function public.mines_run_state(p_run_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token;
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  if r.kind = 'duel' then perform private.mines_settle(r.match_id); end if;
  return private.mines_run_json(r.id, true) || jsonb_build_object('match',
    case when r.kind = 'duel' then private.mines_match_json(r.match_id, r.seat) end);
end $$;

-- ── RPC: Zug ───────────────────────────────────────────────────────────────────
-- p_action: reveal | chord · p_cell: Feldindex · p_flags: Flaggen des Spielers · p_client_ms: Spielzeit laut Client
-- (Einzelspiel: seit dem ersten Klick; Duell: seit start_at). Antwort: Lauf-JSON + cells/hit + ggf. Match.
create or replace function public.mines_act(p_run_id uuid, p_token uuid, p_action text, p_cell integer,
  p_flags integer[] default '{}', p_client_ms integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r private.mines_runs; mt public.mines_matches; v_now timestamptz; v_res jsonb; v_status text; v_server integer;
  v_ms integer; v_record boolean := false; v_hit integer; v_cells jsonb := '[]'::jsonb; v_match_id uuid;
begin
  if coalesce(array_length(p_flags, 1), 0) > 2000 then raise exception 'mines: zu viele Flaggen'; end if;
  -- Sperrreihenfolge: erst Match, dann Lauf (wie mines_settle) – keine Verklemmung zwischen den beiden Spielern
  select match_id into v_match_id from private.mines_runs where id = p_run_id and token = p_token;
  if v_match_id is not null then
    select * into mt from public.mines_matches where id = v_match_id for update;
  end if;
  select * into r from private.mines_runs where id = p_run_id and token = p_token for update;
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  v_now := pg_catalog.clock_timestamp();

  if r.kind = 'duel' then
    perform private.mines_settle(r.match_id);
    select * into r from private.mines_runs where id = p_run_id;
    select * into mt from public.mines_matches where id = r.match_id;
    if v_now < mt.start_at then raise exception 'mines: Das Duell hat noch nicht begonnen'; end if;
    if r.status <> 'playing' or mt.status <> 'running' then
      return private.mines_run_json(r.id, false) || jsonb_build_object('cells', '[]'::jsonb, 'match', private.mines_match_json(mt.id, r.seat));
    end if;
    update public.mines_matches set
      p1_seen = case when r.seat = 1 then v_now else p1_seen end,
      p2_seen = case when r.seat = 2 then v_now else p2_seen end
    where id = mt.id;
  else
    if r.status = 'ready' then
      if p_action <> 'reveal' then return private.mines_run_json(r.id, false) || jsonb_build_object('cells', '[]'::jsonb); end if;
      r.mines := private.mines_generate(r.w, r.h, r.m, p_cell);
      r.started_at := v_now; r.status := 'playing';
      update private.mines_runs set mines = r.mines, started_at = v_now, status = 'playing' where id = r.id;
    elsif r.status <> 'playing' then
      return private.mines_run_json(r.id, false) || jsonb_build_object('cells', '[]'::jsonb);
    end if;
  end if;

  v_res := private.mines_apply(r.w, r.h, r.mines, r.rev, p_action, p_cell, p_flags);
  v_hit := (v_res->>'hit')::integer;
  v_cells := v_res->'cells';
  v_status := case when v_hit is not null then 'lost'
                   when (v_res->>'revealed')::integer >= r.safe_total then 'won' else 'playing' end;
  if v_status <> 'playing' then
    v_server := private.mines_ms(r.started_at, v_now);
    v_ms := private.mines_clamp_ms(v_server, p_client_ms);
  end if;
  update private.mines_runs set
    rev = v_res->>'rev', revealed = (v_res->>'revealed')::integer, actions = actions + 1,
    status = v_status, hit = v_hit,
    ended_at = case when v_status <> 'playing' then v_now end,
    client_ms = case when v_status = 'won' then p_client_ms end,
    official_ms = case when v_status = 'won' then v_ms end,
    updated_at = v_now
  where id = r.id;

  if r.kind = 'solo' then
    if v_status <> 'playing' then v_record := private.mines_solo_stats(r.user_id, r.difficulty, v_status = 'won', v_ms); end if;
    return private.mines_run_json(r.id, false) || jsonb_build_object('cells', v_cells, 'record', v_record,
      'best_ms', (select best_ms from public.mines_stats where user_id = r.user_id and difficulty = r.difficulty));
  end if;

  update public.mines_matches set
    p1_progress = case when r.seat = 1 then (v_res->>'revealed')::integer else p1_progress end,
    p2_progress = case when r.seat = 2 then (v_res->>'revealed')::integer else p2_progress end,
    p1_status = case when r.seat = 1 then v_status else p1_status end,
    p2_status = case when r.seat = 2 then v_status else p2_status end,
    p1_ms = case when r.seat = 1 and v_status = 'won' then v_ms else p1_ms end,
    p2_ms = case when r.seat = 2 and v_status = 'won' then v_ms else p2_ms end,
    version = version + 1, updated_at = v_now
  where id = r.match_id;
  perform private.mines_settle(r.match_id);
  return private.mines_run_json(r.id, false) || jsonb_build_object('cells', v_cells, 'match', private.mines_match_json(r.match_id, r.seat));
end $$;

-- ── RPC: Duell-Abgleich (Herzschlag, Ergebnis, Gegnerfortschritt) ──────────────
create or replace function public.mines_match_sync(p_run_id uuid, p_token uuid, p_full boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs; mt public.mines_matches; v_next jsonb;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token and kind = 'duel';
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  select * into mt from public.mines_matches where id = r.match_id for update;
  if mt.status = 'running' and not (case when r.seat = 1 then mt.p1_gone else mt.p2_gone end) then
    update public.mines_matches set
      p1_seen = case when r.seat = 1 then pg_catalog.clock_timestamp() else p1_seen end,
      p2_seen = case when r.seat = 2 then pg_catalog.clock_timestamp() else p2_seen end
    where id = mt.id;
  end if;
  perform private.mines_settle(mt.id);
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.next_match_id is not null then
    select jsonb_build_object('id', x.id, 'token', x.token) into v_next from private.mines_runs x
      where x.match_id = mt.next_match_id and x.user_id = r.user_id;
  end if;
  return jsonb_build_object('match', private.mines_match_json(mt.id, r.seat), 'run', private.mines_run_json(r.id, p_full), 'next', v_next);
end $$;

-- Spielt man noch: aufgeben (man bleibt fürs Ergebnis/eine Revanche da).
-- Ist die eigene Runde schon vorbei: Duell verlassen → der Gegner sieht „hat das Duell verlassen“, keine Revanche.
create or replace function public.mines_match_leave(p_run_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs; mt public.mines_matches;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token and kind = 'duel';
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  select * into mt from public.mines_matches where id = r.match_id for update;
  perform private.mines_settle(mt.id);
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.status = 'running' and (case when r.seat = 1 then mt.p1_status else mt.p2_status end) = 'playing' then
    update public.mines_matches set
      p1_status = case when r.seat = 1 then 'forfeit' else p1_status end,
      p2_status = case when r.seat = 2 then 'forfeit' else p2_status end,
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = mt.id;
    update private.mines_runs set status = 'forfeit', ended_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp() where id = r.id;
    perform private.mines_settle(mt.id);
  else
    update public.mines_matches set
      p1_gone = case when r.seat = 1 then true else p1_gone end, p1_rematch = case when r.seat = 1 then false else p1_rematch end,
      p2_gone = case when r.seat = 2 then true else p2_gone end, p2_rematch = case when r.seat = 2 then false else p2_rematch end,
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = mt.id;
  end if;
  return private.mines_match_json(mt.id, r.seat);
end $$;

-- Revanche: beide wollen → neues Match (gleiche Spieler, gleiche Schwierigkeit, gleicher Raum)
create or replace function public.mines_rematch(p_run_id uuid, p_token uuid, p_want boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mines_runs; mt public.mines_matches; v_new uuid; v_next jsonb;
begin
  select * into r from private.mines_runs where id = p_run_id and token = p_token and kind = 'duel';
  if not found then raise exception 'mines: Partie nicht gefunden'; end if;
  select * into mt from public.mines_matches where id = r.match_id for update;
  perform private.mines_settle(mt.id);
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.status <> 'done' then raise exception 'mines: Das Duell läuft noch'; end if;
  if mt.next_match_id is null then
    if coalesce(p_want, true) and (case when r.seat = 1 then mt.p2_gone else mt.p1_gone end) then
      raise exception 'mines: Dein Gegner hat das Duell verlassen';
    end if;
    update public.mines_matches set
      p1_rematch = case when r.seat = 1 then coalesce(p_want, true) else p1_rematch end,
      p2_rematch = case when r.seat = 2 then coalesce(p_want, true) else p2_rematch end,
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = mt.id returning * into mt;
    if mt.p1_rematch and mt.p2_rematch then
      -- Seiten tauschen: wer vorher Spieler 2 war, steht jetzt links
      v_new := private.mines_new_match(mt.p2, mt.p1, mt.difficulty, mt.room_id);
      update public.mines_matches set next_match_id = v_new, version = version + 1 where id = mt.id;
      if mt.room_id is not null then
        update public.mines_rooms set match_id = v_new, version = version + 1, updated_at = pg_catalog.now() where id = mt.room_id;
      end if;
    end if;
  end if;
  select * into mt from public.mines_matches where id = r.match_id;
  if mt.next_match_id is not null then
    select jsonb_build_object('id', x.id, 'token', x.token) into v_next from private.mines_runs x
      where x.match_id = mt.next_match_id and x.user_id = r.user_id;
  end if;
  return jsonb_build_object('match', private.mines_match_json(mt.id, r.seat), 'next', v_next);
end $$;

-- ── RPC: Matchmaking ───────────────────────────────────────────────────────────
-- Wird während der Suche alle ~1,5 s aufgerufen (Herzschlag). Antwort: waiting | matched (+ run).
create or replace function public.mines_queue_join(p_username text, p_code text, p_difficulty text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_run uuid; v_opp uuid; v_mid uuid; v_q public.mines_queue;
begin
  v_me := public._social_require_account(p_username, p_code);
  if private.mines_cfg(p_difficulty) is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spioniro:mines_queue'));
  delete from public.mines_queue where seen_at < pg_catalog.now() - interval '15 seconds';
  -- Aufräumen: alte Matches (Statistik steht in mines_stats)
  delete from public.mines_matches where id in (select id from public.mines_matches where created_at < pg_catalog.now() - interval '7 days' limit 200);

  -- Schon gepaart (vom Gegner) oder laufendes Duell nach Neuladen?
  select r.id into v_run from private.mines_runs r join public.mines_matches mt on mt.id = r.match_id
    where r.user_id = v_me.id and r.kind = 'duel' and r.status = 'playing' and mt.status = 'running' and mt.room_id is null
      and not (case when r.seat = 1 then mt.p1_gone else mt.p2_gone end)
    order by r.created_at desc limit 1;
  if v_run is not null then
    delete from public.mines_queue where user_id = v_me.id;
    return jsonb_build_object('status', 'matched', 'run', private.mines_run_json(v_run, false), 'now', private.mines_now_ms());
  end if;

  select q.user_id into v_opp from public.mines_queue q join public.accounts a on a.id = q.user_id
    where q.difficulty = p_difficulty and q.user_id <> v_me.id and not a.locked
      and not public._social_is_blocked(v_me.id, q.user_id)
    order by q.joined_at limit 1;
  if v_opp is not null then
    delete from public.mines_queue where user_id in (v_me.id, v_opp);
    v_mid := private.mines_new_match(v_opp, v_me.id, p_difficulty, null);
    select id into v_run from private.mines_runs where match_id = v_mid and user_id = v_me.id;
    return jsonb_build_object('status', 'matched', 'run', private.mines_run_json(v_run, false), 'now', private.mines_now_ms());
  end if;

  insert into public.mines_queue as q (user_id, difficulty) values (v_me.id, p_difficulty)
  on conflict (user_id) do update set
    seen_at = pg_catalog.now(),
    joined_at = case when q.difficulty = excluded.difficulty then q.joined_at else pg_catalog.now() end,
    difficulty = excluded.difficulty
  returning * into v_q;
  return jsonb_build_object('status', 'waiting',
    'since', (extract(epoch from v_q.joined_at) * 1000)::bigint,
    'waiting', (select count(*) from public.mines_queue where difficulty = p_difficulty),
    'queues', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (select difficulty d, count(*) n from public.mines_queue group by difficulty) x),
    'now', private.mines_now_ms());
end $$;

create or replace function public.mines_queue_leave(p_username text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts;
begin
  v_me := public._social_require_account(p_username, p_code);
  delete from public.mines_queue where user_id = v_me.id;
end $$;

-- ── RPC: Privates Duell (Raum mit Code) ────────────────────────────────────────
create or replace function public.mines_room_create(p_username text, p_code text, p_difficulty text default 'beginner')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_who jsonb; v_id uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  if private.mines_cfg(p_difficulty) is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  delete from public.mines_rooms where updated_at < pg_catalog.now() - interval '12 hours';
  v_who := private.mines_who(v_me.id);
  insert into public.mines_rooms (code, host, host_name, host_avatar, difficulty)
  values (private.room_code_issue('minesweeper'), v_me.id, v_who->>'name', coalesce(v_who->>'avatar', ''), p_difficulty)
  returning id into v_id;
  return private.mines_room_json(v_id, v_me.id);
end $$;

create or replace function public.mines_room_join(p_username text, p_code text, p_room_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_who jsonb; rm public.mines_rooms; v_busy boolean;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where code = upper(trim(coalesce(p_room_code, ''))) for update;
  if not found then raise exception 'Raum nicht gefunden'; end if;
  v_who := private.mines_who(v_me.id);
  if rm.host = v_me.id then
    update public.mines_rooms set host_seen = pg_catalog.now(), host_name = v_who->>'name', host_avatar = coalesce(v_who->>'avatar', ''),
      version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  elsif rm.guest = v_me.id then
    update public.mines_rooms set guest_seen = pg_catalog.now(), guest_name = v_who->>'name', guest_avatar = coalesce(v_who->>'avatar', ''),
      version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  else
    select exists (select 1 from public.mines_matches mt where mt.id = rm.match_id and mt.status = 'running') into v_busy;
    if rm.guest is not null and (v_busy or rm.guest_seen > pg_catalog.now() - interval '30 seconds') then raise exception 'Raum ist voll'; end if;
    if public._social_is_blocked(rm.host, v_me.id) then raise exception 'Raum nicht gefunden'; end if;
    update public.mines_rooms set guest = v_me.id, guest_name = v_who->>'name', guest_avatar = coalesce(v_who->>'avatar', ''),
      guest_seen = pg_catalog.now(), version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  end if;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

-- Herzschlag in der Lobby; übergibt den Host, wenn er länger als 45 s weg ist, und entfernt verschwundene Gäste.
create or replace function public.mines_room_sync(p_username text, p_code text, p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms; v_busy boolean;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found or (rm.host <> v_me.id and rm.guest is distinct from v_me.id) then raise exception 'Kein Zugriff auf diesen Raum'; end if;
  if rm.host = v_me.id then update public.mines_rooms set host_seen = pg_catalog.now() where id = rm.id;
  else update public.mines_rooms set guest_seen = pg_catalog.now() where id = rm.id; end if;
  select * into rm from public.mines_rooms where id = p_room_id;
  select exists (select 1 from public.mines_matches mt where mt.id = rm.match_id and mt.status = 'running') into v_busy;
  if not v_busy then
    if rm.guest = v_me.id and rm.host_seen < pg_catalog.now() - interval '45 seconds' then
      update public.mines_rooms set host = guest, host_name = guest_name, host_avatar = guest_avatar, host_seen = guest_seen,
        guest = null, guest_name = null, guest_avatar = '', guest_seen = null, version = version + 1, updated_at = pg_catalog.now()
      where id = rm.id;
    elsif rm.host = v_me.id and rm.guest is not null and rm.guest_seen < pg_catalog.now() - interval '45 seconds' then
      update public.mines_rooms set guest = null, guest_name = null, guest_avatar = '', guest_seen = null,
        version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
    end if;
  end if;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

create or replace function public.mines_room_set(p_username text, p_code text, p_room_id uuid, p_difficulty text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms;
begin
  v_me := public._social_require_account(p_username, p_code);
  if private.mines_cfg(p_difficulty) is null then raise exception 'mines: unbekannte Schwierigkeit'; end if;
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found or rm.host <> v_me.id then raise exception 'Nur der Host ändert die Einstellungen'; end if;
  update public.mines_rooms set difficulty = p_difficulty, host_seen = pg_catalog.now(), version = version + 1, updated_at = pg_catalog.now()
    where id = rm.id;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

create or replace function public.mines_room_start(p_username text, p_code text, p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms; v_mid uuid;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found or rm.host <> v_me.id then raise exception 'Nur der Host startet das Duell'; end if;
  if rm.guest is null or rm.guest_seen < pg_catalog.now() - interval '20 seconds' then raise exception 'Warte auf deinen Gegner'; end if;
  if exists (select 1 from public.mines_matches mt where mt.id = rm.match_id and mt.status = 'running') then
    return private.mines_room_json(rm.id, v_me.id);
  end if;
  v_mid := private.mines_new_match(rm.host, rm.guest, rm.difficulty, rm.id);
  update public.mines_rooms set match_id = v_mid, host_seen = pg_catalog.now(), version = version + 1, updated_at = pg_catalog.now()
    where id = rm.id;
  return private.mines_room_json(rm.id, v_me.id);
end $$;

create or replace function public.mines_room_leave(p_username text, p_code text, p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; rm public.mines_rooms; v_run private.mines_runs;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into rm from public.mines_rooms where id = p_room_id for update;
  if not found then return; end if;
  if rm.match_id is not null then
    select * into v_run from private.mines_runs where match_id = rm.match_id and user_id = v_me.id;
    if found then
      perform public.mines_match_leave(v_run.id, v_run.token);       -- ggf. aufgeben
      update public.mines_matches set                                 -- und den Raum/das Duell endgültig verlassen
        p1_gone = case when p1 = v_me.id then true else p1_gone end, p1_rematch = case when p1 = v_me.id then false else p1_rematch end,
        p2_gone = case when p2 = v_me.id then true else p2_gone end, p2_rematch = case when p2 = v_me.id then false else p2_rematch end,
        version = version + 1, updated_at = pg_catalog.clock_timestamp()
      where id = rm.match_id;
    end if;
  end if;
  if rm.guest = v_me.id then
    update public.mines_rooms set guest = null, guest_name = null, guest_avatar = '', guest_seen = null,
      version = version + 1, updated_at = pg_catalog.now() where id = rm.id;
  elsif rm.host = v_me.id then
    if rm.guest is null then delete from public.mines_rooms where id = rm.id;
    else
      update public.mines_rooms set host = guest, host_name = guest_name, host_avatar = guest_avatar, host_seen = coalesce(guest_seen, pg_catalog.now()),
        guest = null, guest_name = null, guest_avatar = '', guest_seen = null, version = version + 1, updated_at = pg_catalog.now()
      where id = rm.id;
    end if;
  end if;
end $$;

-- ── RPC: Bestenliste ───────────────────────────────────────────────────────────
-- p_board: beginner | intermediate | expert (beste Zeit, nur gewertete Einzelspiele) | duel_wins | duel_rate (ab 5 Duellen)
-- p_scope: global | friends
create or replace function public.mines_leaderboard(p_username text, p_code text, p_board text default 'beginner',
  p_scope text default 'global', p_limit integer default 25, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid; v_board text := lower(coalesce(p_board, 'beginner')); v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_board not in ('beginner', 'intermediate', 'expert', 'duel_wins', 'duel_rate') then raise exception 'mines: unbekannte Bestenliste'; end if;
  if v_scope not in ('global', 'friends') then raise exception 'mines: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'mines: Anmeldung nötig'; end if;

  with base as (
    select s.user_id, s.best_ms::numeric as val, s.best_at as at, s.games, s.wins
      from public.mines_stats s where v_board in ('beginner', 'intermediate', 'expert') and s.difficulty = v_board and s.best_ms is not null
    union all
    select s.user_id,
           case when v_board = 'duel_wins' then sum(s.duel_wins)::numeric else round(sum(s.duel_wins)::numeric * 100 / nullif(sum(s.duel_games), 0), 1) end,
           max(s.updated_at), sum(s.duel_games)::integer, sum(s.duel_wins)::integer
      from public.mines_stats s where v_board in ('duel_wins', 'duel_rate')
      group by s.user_id
      having (v_board = 'duel_wins' and sum(s.duel_wins) > 0) or (v_board = 'duel_rate' and sum(s.duel_games) >= 5)
  ), ranked as (
    select b.*,
      rank() over (order by case when v_board in ('beginner', 'intermediate', 'expert') then b.val else -b.val end) as rnk,
      row_number() over (order by case when v_board in ('beginner', 'intermediate', 'expert') then b.val else -b.val end, b.wins desc, b.at asc, b.user_id) as pos
    from base b join public.accounts a on a.id = b.user_id
    where not a.locked and not coalesce(a.ban_leaderboard, false)
      and (v_scope = 'global' or b.user_id = v_me
           or (public._social_are_friends(v_me, b.user_id) and not public._social_is_blocked(v_me, b.user_id)))
  ), out_rows as (
    select r.pos, r.user_id, jsonb_build_object('rank', r.rnk, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
      'avatar', coalesce(av.value, nullif(a.avatar, '')),
      'badges', coalesce((select jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
      'value', r.val, 'games', r.games, 'wins', r.wins, 'at', r.at, 'me', a.id = v_me) as j
    from ranked r join public.accounts a on a.id = r.user_id left join public.avatars av on av.id = a.avatar_id
  )
  select (select coalesce(jsonb_agg(j order by pos), '[]'::jsonb) from out_rows where pos > v_offset and pos <= v_offset + v_limit),
         (select j from out_rows where user_id = v_me),
         (select count(*)::integer from out_rows)
    into v_rows, v_mine, v_total;
  return jsonb_build_object('board', v_board, 'scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit);
end $$;

revoke execute on function public.mines_profile(text, text), public.mines_solo_start(text, text, text), public.mines_run_state(uuid, uuid),
  public.mines_act(uuid, uuid, text, integer, integer[], integer), public.mines_match_sync(uuid, uuid, boolean),
  public.mines_match_leave(uuid, uuid), public.mines_rematch(uuid, uuid, boolean), public.mines_queue_join(text, text, text),
  public.mines_queue_leave(text, text), public.mines_room_create(text, text, text), public.mines_room_join(text, text, text),
  public.mines_room_sync(text, text, uuid), public.mines_room_set(text, text, uuid, text), public.mines_room_start(text, text, uuid),
  public.mines_room_leave(text, text, uuid), public.mines_leaderboard(text, text, text, text, integer, integer)
  from public;
grant execute on function public.mines_profile(text, text), public.mines_solo_start(text, text, text), public.mines_run_state(uuid, uuid),
  public.mines_act(uuid, uuid, text, integer, integer[], integer), public.mines_match_sync(uuid, uuid, boolean),
  public.mines_match_leave(uuid, uuid), public.mines_rematch(uuid, uuid, boolean), public.mines_queue_join(text, text, text),
  public.mines_queue_leave(text, text), public.mines_room_create(text, text, text), public.mines_room_join(text, text, text),
  public.mines_room_sync(text, text, uuid), public.mines_room_set(text, text, uuid, text), public.mines_room_start(text, text, uuid),
  public.mines_room_leave(text, text, uuid), public.mines_leaderboard(text, text, text, text, integer, integer)
  to anon, authenticated;
