-- =============================================================================
-- LEVELSYSTEM: XP, DAILY-STREAKS UND KOSMETISCHE BELOHNUNGEN (spielübergreifend)
-- =============================================================================
-- XP gibt es nur serverseitig:
--   • Daily abgeschlossen: 40 XP, einmal je Spiel und Tag (auch Sa/So). Quelle: Trigger auf den Ergebnis-Tabellen
--     der Dailies (Schätzfragen, Wordle, Sudoku, GeoGuessr, One in a Million).
--   • Neue persönliche Bestleistung auf einer öffentlichen, serverseitig nachgerechneten Bestenliste: 25 XP,
--     höchstens einmal je Bestenliste und Tag (Block Boom, 2048; weitere in private.prog_boards freischaltbar).
--     Private Bestenlisten, Freundeslisten, Räume und Lobbys geben keine Rekord-XP.
--   Doppelte Vergabe verhindert der Primärschlüssel von private.prog_events (Konto, Art, Bezug).
-- Streak: zählt Werktage (Mo–Fr, Europe/Berlin; Feiertage sind normale Werktage) mit mindestens einer Daily.
--   Sie verfällt, wenn seit der letzten Werktags-Daily mehr als 48 Stunden Werktagszeit vergangen sind –
--   Samstag und Sonntag zählen dabei nicht mit (Fr 20 Uhr gespielt → Frist bis Di 20 Uhr).
-- Belohnungen (private.prog_rewards) werden freigeschaltet über: Level, beste Streak, Minigolf-Runden,
--   Billard-Partien und One-in-a-Million-Partien. Freigeschaltetes steht in private.prog_unlocks (bleibt für immer).
-- Minigolf-Runden zählen nur online mit mindestens 2 Konten, alle Bahnen gespielt, Mindestdauer, ≤ 30 je Tag
--   (minigolf_round_start/finish). Billard-Partien zählen, wenn eine Online-Partie regulär mit der Acht endet
--   (nicht durch Verlassen) und mindestens 8 Stöße hatte.
-- Alle Trigger fangen eigene Fehler ab: Ein Fehler im Levelsystem verhindert nie das Speichern eines Spiels.
-- Clients: progress_me, progress_profile, progress_equip, minigolf_round_start, minigolf_round_finish.

create schema if not exists private;

-- ── Tabellen ─────────────────────────────────────────────────────────────────
create table if not exists private.prog_players (
  account_id  uuid primary key references public.accounts(id) on delete cascade,
  xp          integer not null default 0 check (xp >= 0),
  streak      integer not null default 0 check (streak >= 0),
  streak_best integer not null default 0 check (streak_best >= 0),
  streak_day  date,                 -- letzter Werktag, der für die Streak gezählt hat
  streak_at   timestamptz,          -- Zeitpunkt der letzten Werktags-Daily (Beginn der 48-h-Frist)
  counters    jsonb not null default '{}'::jsonb,   -- minigolf_rounds, billiard_games
  equipped    jsonb not null default '{}'::jsonb,   -- {frame, trail, cue}: Schlüssel aus prog_unlocks
  updated_at  timestamptz not null default now()
);

create table if not exists private.prog_events (
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z_:]{3,40}$'),   -- daily · record · count:<zähler>
  ref        text not null check (char_length(ref) between 1 and 120),
  xp         integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (account_id, kind, ref)
);
create index if not exists prog_events_recent_idx on private.prog_events (account_id, created_at desc);

create table if not exists private.prog_rewards (
  key       text primary key check (key ~ '^(ball|trail|cue|frame)\.[a-z0-9_]{2,30}$'),
  kind      text not null check (kind in ('ball', 'trail', 'cue', 'frame')),
  track     text not null check (track in ('level', 'streak_best', 'minigolf_rounds', 'billiard_games', 'oiam_games')),
  threshold integer not null check (threshold >= 1),
  label     text not null check (char_length(label) between 2 and 40),
  active    boolean not null default true
);

create table if not exists private.prog_unlocks (
  account_id  uuid not null references public.accounts(id) on delete cascade,
  reward_key  text not null references private.prog_rewards(key) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (account_id, reward_key)
);

-- Was ein Konto besitzt: Freigeschaltetes – Admins (Rolle dev) zusätzlich automatisch jede aktive Belohnung.
-- Nicht gespeichert: ohne Admin-Rolle fällt das sofort wieder weg. Nur zum Lesen; vergeben wird in prog_unlocks.
create or replace view private.prog_owned as
  select u.account_id, u.reward_key, u.unlocked_at from private.prog_unlocks u
  union all
  select a.id, r.key, null::timestamptz
  from public.accounts a cross join private.prog_rewards r
  where a.role = 'dev' and r.active
    and not exists (select 1 from private.prog_unlocks u where u.account_id = a.id and u.reward_key = r.key);
revoke all on private.prog_owned from public;
do $$ begin
  revoke all on private.prog_owned from anon, authenticated;
exception when undefined_object then null; end $$;

-- Öffentliche Bestenlisten, die Rekord-XP geben (nur serverseitig nachgerechnete, für alle offene Listen)
create table if not exists private.prog_boards (
  board   text primary key,
  label   text not null,
  enabled boolean not null default false
);

-- Minigolf: wer hat welche Online-Runde begonnen/beendet
create table if not exists private.prog_mg_rounds (
  match_key   text not null check (match_key ~ '^[A-Za-z0-9:_-]{6,80}$'),
  account_id  uuid not null references public.accounts(id) on delete cascade,
  holes       smallint not null check (holes in (3, 6, 9, 18)),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  counted     boolean not null default false,
  primary key (match_key, account_id)
);
create index if not exists prog_mg_rounds_account_idx on private.prog_mg_rounds (account_id, started_at desc);

alter table private.prog_players enable row level security;
alter table private.prog_events enable row level security;
alter table private.prog_rewards enable row level security;
alter table private.prog_unlocks enable row level security;
alter table private.prog_boards enable row level security;
alter table private.prog_mg_rounds enable row level security;
revoke all on private.prog_players, private.prog_events, private.prog_rewards, private.prog_unlocks,
  private.prog_boards, private.prog_mg_rounds from public;
do $$ begin
  revoke all on private.prog_players, private.prog_events, private.prog_rewards, private.prog_unlocks,
    private.prog_boards, private.prog_mg_rounds from anon, authenticated;
exception when undefined_object then null; end $$;

-- ── Katalog ──────────────────────────────────────────────────────────────────
-- Bälle: Schlüssel = id in games/minigolf/js/render/ballskins.js. Die acht einfarbigen Bälle hat jeder von Anfang an.
insert into private.prog_rewards(key, kind, track, threshold, label) values
  ('ball.stripes',  'ball',  'minigolf_rounds',   1, 'Streifen'),
  ('ball.dots',     'ball',  'minigolf_rounds',   3, 'Punkte'),
  ('ball.check',    'ball',  'minigolf_rounds',   5, 'Zielflagge'),
  ('ball.tennis',   'ball',  'minigolf_rounds',  10, 'Tennisball'),
  ('ball.bands',    'ball',  'minigolf_rounds',  15, 'Bänder'),
  ('ball.melon',    'ball',  'minigolf_rounds',  20, 'Wassermelone'),
  ('ball.eight',    'ball',  'minigolf_rounds',  25, 'Billard 8'),
  ('ball.swirl',    'ball',  'minigolf_rounds',  30, 'Wirbel'),
  ('ball.lava',     'ball',  'minigolf_rounds',  40, 'Lava'),
  ('ball.galaxy',   'ball',  'minigolf_rounds',  50, 'Galaxie'),
  ('ball.disco',    'ball',  'minigolf_rounds',  75, 'Discokugel'),
  ('ball.rainbow',  'ball',  'minigolf_rounds', 100, 'Regenbogen'),
  ('ball.mint',     'ball',  'level',             2, 'Minze'),
  ('ball.smiley',   'ball',  'level',             4, 'Smiley'),
  ('ball.ladybug',  'ball',  'level',             8, 'Marienkäfer'),
  ('ball.candy',    'ball',  'level',            12, 'Zuckerstange'),
  ('ball.earth',    'ball',  'level',            20, 'Erdball'),
  ('trail.spark',   'trail', 'level',             5, 'Funkenflug'),
  ('trail.rainbow', 'trail', 'level',            15, 'Regenbogenspur'),
  ('trail.stardust','trail', 'level',            30, 'Sternenstaub'),
  ('cue.wood',      'cue',   'billiard_games',   10, 'Edelholz-Queue'),
  ('cue.neon',      'cue',   'billiard_games',   25, 'Neon-Queue'),
  ('cue.gold',      'cue',   'billiard_games',   50, 'Gold-Queue'),
  ('frame.bronze',  'frame', 'streak_best',       5, 'Bronze-Rahmen'),
  ('frame.silver',  'frame', 'streak_best',      20, 'Silber-Rahmen'),
  ('frame.gold',    'frame', 'streak_best',      50, 'Gold-Rahmen'),
  ('frame.rare',    'frame', 'oiam_games',       10, 'Selten-Rahmen'),
  ('frame.rarity',  'frame', 'oiam_games',       25, 'Raritäten-Rahmen'),
  ('frame.million', 'frame', 'oiam_games',       50, 'Eins-zu-einer-Million-Rahmen')
on conflict (key) do update set kind = excluded.kind, track = excluded.track, threshold = excluded.threshold, label = excluded.label;

insert into private.prog_boards(board, label, enabled) values
  ('blockboom', 'Block Boom', true),
  ('g2048', '2048', true),
  ('solitaire', 'Solitär', false),       -- noch „in Bearbeitung“
  ('rush', 'Spioniro Rush', false),       -- Beta (DevArena)
  ('minesweeper', 'Minesweeper', false)  -- Beta
on conflict (board) do update set label = excluded.label;

-- ── Hilfsfunktionen ──────────────────────────────────────────────────────────
-- XP für den Aufstieg von Level L nach L+1: 100 + 25·(L−1). Level 5 ≈ 550 XP, 15 ≈ 3.675 XP, 30 ≈ 13.050 XP.
create or replace function private.prog_level(p_xp integer, out level integer, out xp_from integer, out xp_to integer)
language plpgsql immutable set search_path = '' as $$
declare step integer;
begin
  level := 1; xp_from := 0; step := 100;
  while p_xp >= xp_from + step and level < 500 loop
    xp_from := xp_from + step; level := level + 1; step := 100 + 25 * (level - 1);
  end loop;
  xp_to := xp_from + step;
end $$;

-- Sekunden Werktagszeit (Mo–Fr, Europe/Berlin) zwischen a und b
create or replace function private.prog_weekday_secs(a timestamptz, b timestamptz) returns double precision
language plpgsql stable set search_path = '' as $$
declare d date; d_end date; ds timestamptz; de timestamptz; lo timestamptz; hi timestamptz; s double precision := 0;
begin
  if a is null or b is null or b <= a then return 0; end if;
  d := (a at time zone 'Europe/Berlin')::date;
  d_end := (b at time zone 'Europe/Berlin')::date;
  if d_end - d > 21 then return 1e9; end if;
  while d <= d_end loop
    if extract(isodow from d) < 6 then
      ds := d::timestamp at time zone 'Europe/Berlin';
      de := (d + 1)::timestamp at time zone 'Europe/Berlin';
      lo := greatest(a, ds); hi := least(b, de);
      if hi > lo then s := s + extract(epoch from hi - lo); end if;
    end if;
    d := d + 1;
  end loop;
  return s;
end $$;

-- Zeitpunkt, an dem nach a genau p_secs Sekunden Werktagszeit vergangen sind (Ende der Streak-Frist)
create or replace function private.prog_weekday_deadline(a timestamptz, p_secs double precision default 172800)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare d date; ds timestamptz; de timestamptz; lo timestamptz; avail double precision; rem double precision := p_secs; i integer := 0;
begin
  if a is null then return null; end if;
  d := (a at time zone 'Europe/Berlin')::date;
  while i < 30 loop
    ds := d::timestamp at time zone 'Europe/Berlin';
    de := (d + 1)::timestamp at time zone 'Europe/Berlin';
    if extract(isodow from d) < 6 then
      lo := greatest(a, ds);
      avail := greatest(0, extract(epoch from de - lo));
      if avail >= rem then return lo + rem * interval '1 second'; end if;
      rem := rem - avail;
    end if;
    d := d + 1; i := i + 1;
  end loop;
  return null;
end $$;

create or replace function private.prog_streak_now(p private.prog_players) returns integer
language sql stable set search_path = '' as $$
  select case when p.streak_at is null or private.prog_weekday_secs(p.streak_at, now()) > 172800 then 0 else p.streak end
$$;

create or replace function private.prog_ensure(p_account uuid) returns void
language sql security definer set search_path = '' as $$
  insert into private.prog_players(account_id) values (p_account) on conflict do nothing
$$;

-- Stand je Spur (für Freischaltungen und Fortschrittsanzeige)
create or replace function private.prog_track_values(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p private.prog_players; v_oiam integer := 0;
begin
  select * into p from private.prog_players where account_id = p_account;
  begin
    select coalesce(games, 0) into v_oiam from private.oiam_players where account_id = p_account;
  exception when undefined_table then v_oiam := 0;
  end;
  return jsonb_build_object(
    'level', (private.prog_level(coalesce(p.xp, 0))).level,
    'streak_best', coalesce(p.streak_best, 0),
    'minigolf_rounds', coalesce((p.counters->>'minigolf_rounds')::integer, 0),
    'billiard_games', coalesce((p.counters->>'billiard_games')::integer, 0),
    'oiam_games', coalesce(v_oiam, 0));
end $$;

-- Alles freischalten, was erreicht ist. → Anzahl neuer Freischaltungen
create or replace function private.prog_grant(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v jsonb; n integer;
begin
  if p_account is null then return 0; end if;
  v := private.prog_track_values(p_account);
  insert into private.prog_unlocks(account_id, reward_key)
  select p_account, r.key from private.prog_rewards r
  where r.active and coalesce((v->>r.track)::integer, 0) >= r.threshold
  on conflict do nothing;
  get diagnostics n = row_count;
  -- Rahmen automatisch tragen, solange das Konto nie selbst gewählt hat („Kein Rahmen“ speichert frame = '' und zählt als Wahl)
  update private.prog_players p set equipped = jsonb_set(p.equipped, '{frame}', to_jsonb(best.key)), updated_at = now()
  from (select r.key from private.prog_unlocks u join private.prog_rewards r on r.key = u.reward_key
        where u.account_id = p_account and r.kind = 'frame' order by u.unlocked_at desc, r.threshold desc limit 1) best
  where p.account_id = p_account and not (p.equipped ? 'frame');
  return n;
end $$;

-- Daily abgeschlossen (einmal je Spiel und Tag): XP + Streak
-- p_now nur für Tests (sonst now())
drop function if exists private.prog_daily(uuid, text, date);
create or replace function private.prog_daily(p_account uuid, p_game text, p_day date, p_now timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz := coalesce(p_now, now()); v_today date := (coalesce(p_now, now()) at time zone 'Europe/Berlin')::date; p private.prog_players;
begin
  if p_account is null or p_game is null then return; end if;
  insert into private.prog_events(account_id, kind, ref, xp)
  values (p_account, 'daily', p_game || ':' || coalesce(p_day, v_today)::text, 40)
  on conflict do nothing;
  if not found then return; end if;
  perform private.prog_ensure(p_account);
  select * into p from private.prog_players where account_id = p_account for update;
  p.xp := p.xp + 40;
  if extract(isodow from v_today) < 6 then
    if p.streak_day is distinct from v_today then
      if p.streak_at is not null and p.streak > 0 and private.prog_weekday_secs(p.streak_at, v_now) <= 172800 then
        p.streak := p.streak + 1;
      else
        p.streak := 1;
      end if;
      p.streak_day := v_today;
    end if;
    p.streak_at := v_now;                       -- Frist läuft ab der letzten Werktags-Daily
    p.streak_best := greatest(p.streak_best, p.streak);
  end if;
  update private.prog_players set xp = p.xp, streak = p.streak, streak_best = p.streak_best,
    streak_day = p.streak_day, streak_at = p.streak_at, updated_at = v_now
  where account_id = p_account;
  perform private.prog_grant(p_account);
end $$;

-- Neue persönliche Bestleistung auf einer freigeschalteten öffentlichen Bestenliste (höchstens 1× je Liste und Tag)
create or replace function private.prog_record(p_account uuid, p_board text, p_old numeric, p_new numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_banned boolean;
begin
  if p_account is null or p_new is null or p_new <= coalesce(p_old, 0) then return; end if;
  if not exists (select 1 from private.prog_boards b where b.board = p_board and b.enabled) then return; end if;
  select coalesce(a.ban_leaderboard, false) or coalesce(a.locked, false) into v_banned from public.accounts a where a.id = p_account;
  if coalesce(v_banned, true) then return; end if;
  insert into private.prog_events(account_id, kind, ref, xp)
  values (p_account, 'record', p_board || ':' || (now() at time zone 'Europe/Berlin')::date::text, 25)
  on conflict do nothing;
  if not found then return; end if;
  perform private.prog_ensure(p_account);
  update private.prog_players set xp = xp + 25, updated_at = now() where account_id = p_account;
  perform private.prog_grant(p_account);
end $$;

-- Zähler (Minigolf-Runden, Billard-Partien) um 1 erhöhen – je Bezug (Partie) nur einmal
create or replace function private.prog_count(p_account uuid, p_counter text, p_ref text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_account is null then return false; end if;
  insert into private.prog_events(account_id, kind, ref) values (p_account, 'count:' || p_counter, p_ref) on conflict do nothing;
  if not found then return false; end if;
  perform private.prog_ensure(p_account);
  update private.prog_players
    set counters = jsonb_set(counters, array[p_counter], to_jsonb(coalesce((counters->>p_counter)::integer, 0) + 1)), updated_at = now()
  where account_id = p_account;
  perform private.prog_grant(p_account);
  return true;
end $$;

-- Ausgerüstete Gegenstände, die (noch) freigeschaltet sind
create or replace function private.prog_equipped(p_account uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from private.prog_players p, jsonb_each_text(p.equipped) e
  where p.account_id = p_account
    and exists (select 1 from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                where u.account_id = p_account and u.reward_key = e.value and r.kind = e.key)
$$;

-- Öffentlicher Teil (für das eigene und fremde Profile)
create or replace function private.prog_public_json(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p private.prog_players; lv record;
begin
  select * into p from private.prog_players where account_id = p_account;
  select * into lv from private.prog_level(coalesce(p.xp, 0));
  return jsonb_build_object(
    'level', lv.level, 'xp', coalesce(p.xp, 0), 'xp_from', lv.xp_from, 'xp_to', lv.xp_to,
    'streak', case when p.account_id is null then 0 else private.prog_streak_now(p) end,
    'streak_best', coalesce(p.streak_best, 0),
    'frame', private.prog_equipped(p_account)->>'frame');
end $$;

-- Eigener Stand: Freischaltungen, Ausrüstung und Fortschritt zur nächsten Belohnung je Spur.
-- Noch nicht freigeschaltete Bälle werden nicht verraten (nur „noch N Runden“ bzw. „ab Level N“).
create or replace function private.prog_self_json(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p private.prog_players; v jsonb; base jsonb; today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select * into p from private.prog_players where account_id = p_account;
  v := private.prog_track_values(p_account);
  base := private.prog_public_json(p_account);
  return base || jsonb_build_object(
    'streak_until', case when (base->>'streak')::integer > 0 then private.prog_weekday_deadline(p.streak_at) end,
    'streak_today', p.streak_day = today,
    'weekend', extract(isodow from today) >= 6,
    'dailies_today', coalesce((select jsonb_agg(split_part(e.ref, ':', 1) order by e.created_at) from private.prog_events e
                               where e.account_id = p_account and e.kind = 'daily' and e.ref like '%:' || today::text), '[]'::jsonb),
    'counters', v,
    'equipped', private.prog_equipped(p_account),
    'unlocks', coalesce((select jsonb_agg(jsonb_build_object('key', r.key, 'kind', r.kind, 'label', r.label, 'at', u.unlocked_at)
                                          order by r.kind, r.threshold)
                         from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                         where u.account_id = p_account), '[]'::jsonb),
    'next', coalesce((select jsonb_agg(x order by x->>'kind', x->>'track') from (
        select jsonb_build_object('kind', r.kind, 'track', r.track, 'value', coalesce((v->>r.track)::integer, 0),
                 'threshold', r.threshold, 'label', case when r.kind = 'ball' then null else r.label end,
                 'prev', coalesce((select max(r2.threshold) from private.prog_rewards r2
                                   where r2.active and r2.kind = r.kind and r2.track = r.track and r2.threshold < r.threshold), 0)) x
        from (select distinct on (r.kind, r.track) r.* from private.prog_rewards r
              where r.active and not exists (select 1 from private.prog_owned u where u.account_id = p_account and u.reward_key = r.key)
              order by r.kind, r.track, r.threshold) r) s), '[]'::jsonb),
    -- Alle Belohnungen je Spur der Reihe nach (für die Battle-Pass-Ansicht). Gesperrte Bälle ohne Name und Schlüssel.
    'catalog', coalesce((select jsonb_agg(jsonb_build_object(
          'track', r.track, 'threshold', r.threshold, 'kind', r.kind, 'unlocked', u.reward_key is not null,
          'key', case when r.kind = 'ball' and u.reward_key is null then null else r.key end,
          'label', case when r.kind = 'ball' and u.reward_key is null then null else r.label end)
        order by r.track, r.threshold, r.kind)
      from private.prog_rewards r
      left join private.prog_owned u on u.account_id = p_account and u.reward_key = r.key
      where r.active), '[]'::jsonb));
end $$;

-- ── Trigger auf den Spiel-Tabellen ───────────────────────────────────────────
create or replace function private.prog_trg_daily() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_account uuid; v_day date;
begin
  begin
    if TG_TABLE_NAME = 'estimation_daily_answers' then v_account := new.account_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'wordle_daily_results' then v_account := new.user_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'sudoku_daily_results' then v_account := new.user_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'geo_games' then v_account := new.user_id; v_day := new.day;
    elsif TG_TABLE_NAME = 'oiam_runs' then v_account := new.account_id; v_day := new.day;
    end if;
    perform private.prog_daily(v_account, TG_ARGV[0], v_day);
  exception when others then
    raise warning 'Levelsystem (Daily %): %', TG_ARGV[0], sqlerrm;
  end;
  return null;
end $$;

create or replace function private.prog_trg_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old integer := 0;
begin
  begin
    if TG_OP = 'UPDATE' then v_old := old.best_score; end if;
    perform private.prog_record(new.user_id, TG_ARGV[0], v_old, new.best_score);
  exception when others then
    raise warning 'Levelsystem (Rekord %): %', TG_ARGV[0], sqlerrm;
  end;
  return null;
end $$;

create or replace function private.prog_trg_oiam_players() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.prog_ensure(new.account_id);
    perform private.prog_grant(new.account_id);
  exception when others then
    raise warning 'Levelsystem (One in a Million): %', sqlerrm;
  end;
  return null;
end $$;

-- Billard: Online-Partie regulär beendet (Acht gefallen, nicht verlassen, ≥ 8 Stöße) → beide Konten +1
create or replace function private.prog_trg_billiard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  begin
    if coalesce(new.state->'last'->>'code', '') <> 'left' and coalesce((new.state->>'shotNo')::integer, 0) >= 8 then
      for m in select account_id from public.billiard_members where room_id = new.id loop
        perform private.prog_count(m.account_id, 'billiard_games', new.id::text || ':' || coalesce(new.state->>'round', '0'));
      end loop;
    end if;
  exception when others then
    raise warning 'Levelsystem (Billard): %', sqlerrm;
  end;
  return null;
end $$;

do $$
begin
  if to_regclass('public.estimation_daily_answers') is not null then
    drop trigger if exists prog_daily on public.estimation_daily_answers;
    create trigger prog_daily after insert on public.estimation_daily_answers
      for each row when (new.slot = 3 and new.account_id is not null) execute function private.prog_trg_daily('estimation');
  end if;
  if to_regclass('public.wordle_daily_results') is not null then
    drop trigger if exists prog_daily on public.wordle_daily_results;
    create trigger prog_daily after insert on public.wordle_daily_results
      for each row execute function private.prog_trg_daily('wordle');
  end if;
  if to_regclass('public.sudoku_daily_results') is not null then
    drop trigger if exists prog_daily on public.sudoku_daily_results;
    create trigger prog_daily after insert on public.sudoku_daily_results
      for each row execute function private.prog_trg_daily('sudoku');
  end if;
  if to_regclass('public.geo_games') is not null then
    drop trigger if exists prog_daily on public.geo_games;
    create trigger prog_daily after update on public.geo_games
      for each row when (new.mode = 'daily' and new.status = 'finished' and old.status is distinct from 'finished')
      execute function private.prog_trg_daily('geo');
  end if;
  if to_regclass('private.oiam_runs') is not null then
    drop trigger if exists prog_daily on private.oiam_runs;
    create trigger prog_daily after update on private.oiam_runs
      for each row when (new.mode = 'daily' and new.status = 'done' and old.status is distinct from 'done' and new.account_id is not null)
      execute function private.prog_trg_daily('oiam');
  end if;
  if to_regclass('private.oiam_players') is not null then
    drop trigger if exists prog_unlocks on private.oiam_players;
    create trigger prog_unlocks after insert or update of games on private.oiam_players
      for each row execute function private.prog_trg_oiam_players();
  end if;
  if to_regclass('public.blockboom_players') is not null then
    drop trigger if exists prog_record on public.blockboom_players;
    create trigger prog_record after insert or update of best_score on public.blockboom_players
      for each row when (new.best_score > 0) execute function private.prog_trg_record('blockboom');
  end if;
  if to_regclass('public.g2048_players') is not null then
    drop trigger if exists prog_record on public.g2048_players;
    create trigger prog_record after insert or update of best_score on public.g2048_players
      for each row when (new.best_score > 0) execute function private.prog_trg_record('g2048');
  end if;
  if to_regclass('public.billiard_rooms') is not null then
    drop trigger if exists prog_billiard on public.billiard_rooms;
    create trigger prog_billiard after update on public.billiard_rooms
      for each row when (old.state->>'phase' = 'playing' and new.state->>'phase' = 'over')
      execute function private.prog_trg_billiard();
  end if;
end $$;

-- ── RPCs ─────────────────────────────────────────────────────────────────────
create or replace function public.progress_me(p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  perform private.prog_ensure(me.id);
  perform private.prog_grant(me.id);          -- z. B. One-in-a-Million-Partien von vor dem Levelsystem
  return private.prog_self_json(me.id);
end $$;

-- Fremdes Profil: gleiche Sichtbarkeit wie social_profile_get
create or replace function public.progress_profile(p_username text, p_code text, p_target_user_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; t public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  select * into t from public.accounts where id = coalesce(p_target_user_id, me.id);
  if not found then raise exception 'profile not found'; end if;
  if t.id <> me.id and (t.show_profile = 'NOBODY' or (t.show_profile = 'FRIENDS' and not public._social_are_friends(me.id, t.id))) then
    raise exception 'profile is private';
  end if;
  return private.prog_public_json(t.id) || jsonb_build_object('user_id', t.id);
end $$;

-- Rahmen, Ballspur oder Queue ausrüsten (p_key leer = keiner). Nur Freigeschaltetes.
create or replace function public.progress_equip(p_username text, p_code text, p_slot text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; v_key text := nullif(btrim(coalesce(p_key, '')), '');
begin
  me := public._social_require_account(p_username, p_code);
  if p_slot not in ('frame', 'trail', 'cue') then raise exception 'Unbekannter Platz'; end if;
  perform private.prog_ensure(me.id);
  if v_key is not null and not exists (select 1 from private.prog_owned u join private.prog_rewards r on r.key = u.reward_key
                                       where u.account_id = me.id and u.reward_key = v_key and r.kind = p_slot) then
    raise exception 'Noch nicht freigeschaltet';
  end if;
  update private.prog_players
    -- „Kein Rahmen“ bleibt als Wahl gespeichert (frame = ''), damit neue Rahmen nicht automatisch angelegt werden
    set equipped = case when v_key is not null then jsonb_set(equipped, array[p_slot], to_jsonb(v_key))
                        when p_slot = 'frame' then jsonb_set(equipped, '{frame}', '""'::jsonb)
                        else equipped - p_slot end,
        updated_at = now()
  where account_id = me.id;
  return private.prog_self_json(me.id);
end $$;

-- Getragene Profilrahmen vieler Konten auf einmal (Lobbys, Bestenlisten, Freundesliste). Rein kosmetisch und ohne
-- Anmeldung abrufbar; höchstens 100 IDs je Aufruf; nur Rahmen, die das Konto wirklich freigeschaltet hat. → {"<uuid>": "frame.gold", …}
create or replace function public.progress_frames(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.account_id::text, p.equipped->>'frame'), '{}'::jsonb)
  from private.prog_players p
  where p.account_id = any((coalesce(p_ids, '{}'::uuid[]))[1:100])
    and p.equipped ? 'frame'
    and exists (select 1 from private.prog_owned u where u.account_id = p.account_id and u.reward_key = p.equipped->>'frame')
$$;

-- Minigolf: Online-Runde begonnen (jedes Konto meldet sich selbst; der erste Start zählt)
-- p_info (optional): Seed, Einstellungen, Spieler der Runde → Lobby-Archiv der Admin-Konsole (89_admin_konsole.sql)
drop function if exists public.minigolf_round_start(text, text, text, integer);
create or replace function public.minigolf_round_start(p_username text, p_code text, p_match text, p_holes integer, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  me := public._social_require_account(p_username, p_code);
  if p_match is null or p_match !~ '^[A-Za-z0-9:_-]{6,80}$' then raise exception 'Ungültige Runde'; end if;
  if p_holes is null or p_holes not in (3, 6, 9, 18) then raise exception 'Ungültige Bahnanzahl'; end if;
  if (select count(*) from private.prog_mg_rounds r where r.account_id = me.id and r.started_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('ok', false, 'reason', 'rate');
  end if;
  insert into private.prog_mg_rounds(match_key, account_id, holes) values (p_match, me.id, p_holes) on conflict do nothing;
  begin
    if to_regprocedure('private.lobby_archive_put(text,text,text,jsonb,jsonb)') is not null and pg_column_size(coalesce(p_info, '{}'::jsonb)) < 20000 then
      perform private.lobby_archive_put('minigolf', p_match, split_part(p_match, ':', 1),
        jsonb_build_object('state', jsonb_build_object('phase', 'playing', 'holes', p_holes) || coalesce(p_info, '{}'::jsonb)),
        coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.display_name) order by r.started_at)
                  from private.prog_mg_rounds r join public.accounts a on a.id = r.account_id where r.match_key = p_match), '[]'::jsonb));
    end if;
  exception when others then raise warning 'Lobby-Archiv (Minigolf): %', sqlerrm;
  end;
  return jsonb_build_object('ok', true);
end $$;

-- Minigolf: Runde regulär beendet. Zählt nur, wenn ≥ 2 Konten dieselbe Runde begonnen haben, die Mindestdauer
-- (15 s je Bahn) erreicht ist und heute noch keine 30 Runden gezählt wurden. → {counted, reason, progress}
create or replace function public.minigolf_round_finish(p_username text, p_code text, p_match text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r private.prog_mg_rounds; v_others integer; v_today integer; v_reason text := null;
begin
  me := public._social_require_account(p_username, p_code);
  select * into r from private.prog_mg_rounds where match_key = p_match and account_id = me.id for update;
  if not found then v_reason := 'not_started';
  elsif r.finished_at is not null then v_reason := case when r.counted then 'already' else 'done' end;
  else
    update private.prog_mg_rounds set finished_at = now() where match_key = r.match_key and account_id = me.id;
    select count(*) into v_others from private.prog_mg_rounds o
      where o.match_key = r.match_key and o.account_id <> me.id and abs(extract(epoch from o.started_at - r.started_at)) < 300;
    select count(*) into v_today from private.prog_mg_rounds o
      where o.account_id = me.id and o.counted and o.finished_at >= (date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin');
    if v_others < 1 then v_reason := 'solo';
    elsif now() - r.started_at < r.holes * interval '15 seconds' then v_reason := 'too_fast';
    elsif v_today >= 30 then v_reason := 'daily_limit';
    else
      update private.prog_mg_rounds set counted = true where match_key = r.match_key and account_id = me.id;
      perform private.prog_count(me.id, 'minigolf_rounds', r.match_key);
    end if;
  end if;
  return jsonb_build_object('counted', v_reason is null, 'reason', v_reason, 'progress', private.prog_self_json(me.id));
end $$;

-- Aufräumen: Minigolf-Startmeldungen älter als 30 Tage
create or replace function private.prog_cleanup() returns void
language sql security definer set search_path = '' as $$
  delete from private.prog_mg_rounds where started_at < now() - interval '30 days'
$$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function private.prog_level(integer), private.prog_weekday_secs(timestamptz, timestamptz),
  private.prog_weekday_deadline(timestamptz, double precision), private.prog_streak_now(private.prog_players),
  private.prog_ensure(uuid), private.prog_track_values(uuid), private.prog_grant(uuid), private.prog_daily(uuid, text, date, timestamptz),
  private.prog_record(uuid, text, numeric, numeric), private.prog_count(uuid, text, text), private.prog_equipped(uuid),
  private.prog_public_json(uuid), private.prog_self_json(uuid), private.prog_cleanup() from public;
revoke execute on function public.progress_frames(uuid[]) from public;
grant execute on function public.progress_frames(uuid[]) to anon, authenticated;
revoke execute on function public.progress_me(text, text), public.progress_profile(text, text, uuid),
  public.progress_equip(text, text, text, text), public.minigolf_round_start(text, text, text, integer, jsonb),
  public.minigolf_round_finish(text, text, text) from public;
grant execute on function public.progress_me(text, text), public.progress_profile(text, text, uuid),
  public.progress_equip(text, text, text, text), public.minigolf_round_start(text, text, text, integer, jsonb),
  public.minigolf_round_finish(text, text, text) to anon, authenticated;
