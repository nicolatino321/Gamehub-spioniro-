-- Migration 2026-11-23: Billard (8-Ball) online (supabase/schema/84_billiard.sql)
-- Idempotent. Einspielen: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- =============================================================================
--  BILLARD (8-Ball) – private Online-Räume für 2 Spieler
-- =============================================================================
--  Self-contained & idempotent. Aufrufer: games/billiard/net.js
--  Braucht: accounts + _social_require_account (00/05), private.room_code_issue (63).
--
--  Ablauf eines Stoßes (serverautoritativ für Zug, Stoßannahme und Regeln):
--    1. billiard_shoot   – nur wer am Zug ist, genau ein Stoß je shotNo; prüft Richtung,
--                          Stärke und (bei Ball in der Hand) den Platz der Weißen.
--                          Der Stoß liegt danach als state.pending im Raum.
--    2. Beide Geräte rechnen den Stoß mit games/billiard/engine.js (deterministisch) nach.
--    3. billiard_settle  – ein Mitglied meldet Endlage + Ereignisse (erste berührte Kugel,
--                          Bande, versenkte Kugeln). Der Server prüft die Endlage auf
--                          Plausibilität (keine Rückkehr versenkter Kugeln, versenkt = Liste,
--                          alles auf dem Tisch, keine Überlappung) und wertet die Regeln selbst
--                          aus (private.billiard_rules = evaluate() in engine.js, Parität:
--                          npm run test:billiard-sql). Nur das erste gültige Ergebnis zählt.
--  Die Physik selbst rechnet der Server nicht nach (zu teuer für Postgres); die Endlage
--  kommt von einem Mitglied des Raums.
--
--  Spielstand state (öffentlich lesbar, enthält nichts Geheimes):
--    { phase:'lobby'|'playing'|'over', balls:[16× [x,y]|null], turn, groups:[g0,g1],
--      ballInHand, isBreak, shotNo, winner, last, breaker, round, pending, lastShot, rematch,
--      opts:{guide, firstHit} }   (Einstellungen des Gastgebers in der Lobby, billiard_configure)
-- =============================================================================

create schema if not exists private;

create table if not exists public.billiard_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  state      jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists billiard_rooms_updated_idx on public.billiard_rooms(updated_at);

create table if not exists public.billiard_members (
  room_id      uuid not null references public.billiard_rooms(id) on delete cascade,
  seat         smallint not null check (seat in (0, 1)),
  account_id   uuid not null,
  player_name  text not null check (char_length(player_name) between 1 and 24),
  avatar       text check (avatar is null or char_length(avatar) <= 80),
  member_token uuid not null default gen_random_uuid(),
  joined_at    timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  primary key (room_id, seat),
  unique (room_id, account_id)
);
create index if not exists billiard_members_account_idx on public.billiard_members(account_id);

-- Räume: lesbar (nur für Realtime-Benachrichtigungen), Schreiben nur per RPC.
-- Mitglieder (mit Token): gar nicht direkt lesbar, nur über billiard_sync.
alter table public.billiard_rooms enable row level security;
alter table public.billiard_members enable row level security;
drop policy if exists "billiard rooms read" on public.billiard_rooms;
create policy "billiard rooms read" on public.billiard_rooms for select to anon, authenticated using (true);
revoke all on public.billiard_rooms, public.billiard_members from public, anon, authenticated;
grant select (id, code, state, version, updated_at) on public.billiard_rooms to anon, authenticated;

do $$ begin
  alter publication supabase_realtime add table public.billiard_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ── Hilfsfunktionen ─────────────────────────────────────────────────────────
create or replace function private.billiard_group(p_id int) returns text
language sql immutable set search_path = '' as $$
  select case when p_id = 8 then 'eight' when p_id < 8 then 'solids' else 'stripes' end $$;

-- Neues Dreieck: Acht in der Mitte, hinten je eine Volle und eine Halbe, Rest zufällig.
-- Geometrie wie rackPositions() in engine.js (W 1000, H 500, R 15, Fußpunkt 750/250).
create or replace function private.billiard_new_game(p_breaker int, p_round int) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  solids int[] := array(select g from generate_series(1, 7) g order by random());
  stripes int[] := array(select g from generate_series(9, 15) g order by random());
  rest int[]; ord int[] := array_fill(0, array[15]); balls jsonb[] := array_fill(null::jsonb, array[16]);
  d float8 := 2 * 15 + 0.05; dx float8; spot int := 0; k int := 1; rw int; i int;
begin
  dx := d * sqrt(3::float8) / 2;
  if random() < 0.5 then ord[11] := solids[7]; ord[15] := stripes[7];
  else ord[11] := stripes[7]; ord[15] := solids[7]; end if;
  ord[5] := 8;
  rest := array(select x from unnest(solids[1:6] || stripes[1:6]) x order by random());
  for spot in 1..15 loop
    if ord[spot] = 0 then ord[spot] := rest[k]; k := k + 1; end if;
  end loop;
  spot := 1;
  for rw in 0..4 loop
    for i in 0..rw loop
      balls[ord[spot] + 1] := jsonb_build_array(750 + rw * dx, 250 + (i - rw / 2.0::float8) * d);
      spot := spot + 1;
    end loop;
  end loop;
  balls[1] := jsonb_build_array(200, 250);
  return jsonb_build_object(
    'phase', 'playing', 'balls', to_jsonb(balls), 'turn', p_breaker, 'groups', jsonb_build_array(null, null),
    'ballInHand', true, 'isBreak', true, 'shotNo', 0, 'winner', null, 'last', null,
    'breaker', p_breaker, 'round', p_round, 'pending', null, 'lastShot', null, 'rematch', jsonb_build_array(false, false));
end $$;

-- Einstellungen säubern: nur guide/firstHit als Wahrheitswerte (Standard: beide an)
create or replace function private.billiard_opts(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'guide', case when jsonb_typeof(p->'guide') = 'boolean' then (p->>'guide')::boolean else true end,
    'firstHit', case when jsonb_typeof(p->'firstHit') = 'boolean' then (p->>'firstHit')::boolean else true end) $$;

-- Darf die Weiße bei (x, y) liegen? (= placementError() in engine.js)
create or replace function private.billiard_place_ok(p_balls jsonb, p_x float8, p_y float8, p_kitchen boolean) returns boolean
language plpgsql immutable set search_path = '' as $$
declare i int; b jsonb;
begin
  if p_x is null or p_y is null or p_x = 'NaN'::float8 or p_y = 'NaN'::float8 then return false; end if;
  if p_x < 15 or p_x > 1000 - 15 or p_y < 15 or p_y > 500 - 15 then return false; end if;
  if p_kitchen and p_x > 250 then return false; end if;
  for i in 1..15 loop
    b := p_balls -> i;
    if jsonb_typeof(b) = 'array' and
       ((b->>0)::float8 - p_x) * ((b->>0)::float8 - p_x) + ((b->>1)::float8 - p_y) * ((b->>1)::float8 - p_y) < 30 * 30 then
      return false;
    end if;
  end loop;
  return true;
end $$;

-- Regeln eines Stoßes (= evaluate() in engine.js). s = Stand vor dem Stoß, e = {first, rail, pocketed}.
create or replace function private.billiard_rules(s jsonb, e jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  me int := (s->>'turn')::int;
  opp int := 1 - (s->>'turn')::int;
  grp text[] := array[s->'groups'->>0, s->'groups'->>1];
  my_g text;
  is_break boolean := coalesce((s->>'isBreak')::boolean, false);
  first_id int := case when jsonb_typeof(e->'first') = 'number' then (e->>'first')::int end;
  rail boolean := coalesce((e->>'rail')::boolean, false);
  first_rule boolean := coalesce((s->'opts'->>'firstHit')::boolean, true);   -- aus: jede Kugel darf zuerst berührt werden
  potted jsonb; scratch boolean; eight boolean; on_eight boolean := false;
  foul text; code text; winner int; first_obj int; cont boolean; group_set boolean := false; cnt int; last jsonb;
begin
  my_g := grp[me + 1];
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into potted
    from jsonb_array_elements(coalesce(e->'pocketed', '[]'::jsonb)) with ordinality t(x, o) where (x #>> '{}')::int <> 0;
  scratch := exists (select 1 from jsonb_array_elements(coalesce(e->'pocketed', '[]'::jsonb)) x where (x #>> '{}')::int = 0);
  eight := exists (select 1 from jsonb_array_elements(potted) x where (x #>> '{}')::int = 8);
  if my_g is not null then
    select count(*) into cnt from generate_series(1, 15) i
      where jsonb_typeof(s->'balls'->i) = 'array' and private.billiard_group(i) = my_g;
    on_eight := cnt = 0;
  end if;

  if scratch then foul := 'scratch';
  elsif first_id is null then foul := 'no_hit';
  elsif first_rule and not is_break and on_eight and first_id <> 8 then foul := 'wrong_first';
  elsif first_rule and not is_break and not on_eight and my_g is not null and private.billiard_group(first_id) <> my_g then foul := 'wrong_first';
  elsif first_rule and not is_break and my_g is null and first_id = 8 then foul := 'wrong_first';
  elsif not rail and jsonb_array_length(potted) = 0 then foul := 'no_rail';
  end if;

  if eight then
    if is_break then winner := case when scratch then opp else me end; code := case when scratch then 'break_eight_scratch' else 'break_eight' end;
    elsif on_eight and foul is null then winner := me; code := 'eight_win';
    else winner := opp; code := case when foul is not null then 'eight_foul' else 'eight_early' end;
    end if;
    last := jsonb_build_object('seat', me, 'code', code, 'foul', foul is not null, 'potted', potted, 'first', first_id, 'groupSet', false);
    return jsonb_build_object('turn', me, 'groups', to_jsonb(grp), 'ballInHand', false, 'winner', winner, 'phase', 'over', 'last', last);
  end if;

  if my_g is null and not is_break and foul is null then
    select (x #>> '{}')::int into first_obj from jsonb_array_elements(potted) with ordinality t(x, o)
      where (x #>> '{}')::int <> 8 order by o limit 1;
    if first_obj is not null then
      grp[me + 1] := private.billiard_group(first_obj);
      grp[opp + 1] := case when grp[me + 1] = 'solids' then 'stripes' else 'solids' end;
      group_set := true;
    end if;
  end if;

  if foul is not null then
    last := jsonb_build_object('seat', me, 'code', foul, 'foul', true, 'potted', potted, 'first', first_id, 'groupSet', group_set);
    return jsonb_build_object('turn', opp, 'groups', to_jsonb(grp), 'ballInHand', true, 'winner', null, 'phase', 'playing', 'last', last);
  end if;

  if is_break then cont := jsonb_array_length(potted) > 0;
  else cont := grp[me + 1] is not null and exists (select 1 from jsonb_array_elements(potted) x where private.billiard_group((x #>> '{}')::int) = grp[me + 1]);
  end if;
  code := case when cont then (case when is_break then 'break_pot' else 'pot' end)
               when jsonb_array_length(potted) > 0 then 'opp_pot' else 'no_pot' end;
  last := jsonb_build_object('seat', me, 'code', code, 'foul', false, 'potted', potted, 'first', first_id, 'groupSet', group_set);
  return jsonb_build_object('turn', case when cont then me else opp end, 'groups', to_jsonb(grp), 'ballInHand', false,
                            'winner', null, 'phase', 'playing', 'last', last);
end $$;

-- Sitzplatz zum Token (sonst Fehler)
create or replace function private.billiard_seat(p_room_id uuid, p_token uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare s int;
begin
  select seat into s from public.billiard_members where room_id = p_room_id and member_token = p_token;
  if s is null then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  return s;
end $$;

-- Antwort an den Client: Raum, Stand, eigener Platz, Mitspieler (mit Sekunden seit dem letzten Lebenszeichen)
create or replace function private.billiard_view(p_room_id uuid, p_seat int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('room_id', r.id, 'code', r.code, 'version', r.version, 'state', r.state, 'seat', p_seat,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('seat', m.seat, 'name', m.player_name, 'avatar', m.avatar,
                  'account_id', m.account_id, 'away', floor(extract(epoch from now() - m.last_seen))::int) order by m.seat), '[]'::jsonb)
                from public.billiard_members m where m.room_id = r.id))
  from public.billiard_rooms r where r.id = p_room_id $$;

create or replace function private.billiard_touch(p_room_id uuid, p_state jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.billiard_rooms set state = p_state, version = version + 1, updated_at = now() where id = p_room_id $$;

-- ── RPCs ────────────────────────────────────────────────────────────────────
create or replace function public.billiard_create(p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; rid uuid; tok uuid;
begin
  me := public._social_require_account(p_username, p_code);
  delete from public.billiard_rooms where updated_at < now() - interval '12 hours';   -- verwaiste Räume
  insert into public.billiard_rooms(code, state)
    values (private.room_code_issue('billiard'), jsonb_build_object('phase', 'lobby', 'round', 0, 'breaker', 1, 'opts', private.billiard_opts('{}'::jsonb)))
    returning id into rid;
  insert into public.billiard_members(room_id, seat, account_id, player_name, avatar)
    values (rid, 0, me.id, left(coalesce(nullif(trim(me.display_name), ''), 'Spieler'), 24), nullif(left(coalesce(me.avatar, ''), 80), ''))
    returning member_token into tok;
  return private.billiard_view(rid, 0) || jsonb_build_object('token', tok);
end $$;

-- Beitreten per Code. Wer schon im Raum sitzt (gleiches Konto), kommt auf seinen Platz zurück –
-- auch von einem anderen Gerät.
create or replace function public.billiard_join(p_room_code text, p_username text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r public.billiard_rooms; m public.billiard_members; s int; tok uuid;
begin
  me := public._social_require_account(p_username, p_code);
  select * into r from public.billiard_rooms where code = upper(trim(coalesce(p_room_code, ''))) for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  select * into m from public.billiard_members where room_id = r.id and account_id = me.id;
  if m.room_id is not null then
    update public.billiard_members set last_seen = now() where room_id = r.id and seat = m.seat;
    return private.billiard_view(r.id, m.seat) || jsonb_build_object('token', m.member_token);
  end if;
  if (select count(*) from public.billiard_members where room_id = r.id) >= 2 then
    raise exception 'Der Raum ist schon voll.';
  end if;
  s := case when exists (select 1 from public.billiard_members where room_id = r.id and seat = 0) then 1 else 0 end;
  insert into public.billiard_members(room_id, seat, account_id, player_name, avatar)
    values (r.id, s, me.id, left(coalesce(nullif(trim(me.display_name), ''), 'Spieler'), 24), nullif(left(coalesce(me.avatar, ''), 80), ''))
    returning member_token into tok;
  perform private.billiard_touch(r.id, r.state);
  return private.billiard_view(r.id, s) || jsonb_build_object('token', tok);
end $$;

-- Stand holen + Lebenszeichen (höchstens alle 3 s geschrieben)
create or replace function public.billiard_sync(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token);
begin
  update public.billiard_members set last_seen = now()
    where room_id = p_room_id and seat = s and last_seen < now() - interval '3 seconds';
  return private.billiard_view(p_room_id, s);
end $$;

create or replace function public.billiard_start(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  if s <> 0 then raise exception 'Nur wer den Raum erstellt hat, kann die Partie starten.'; end if;
  if r.state->>'phase' <> 'lobby' then raise exception 'Die Partie läuft schon.'; end if;
  if (select count(*) from public.billiard_members where room_id = p_room_id) < 2 then
    raise exception 'Warte, bis dein Mitspieler da ist.';
  end if;
  perform private.billiard_touch(p_room_id, private.billiard_new_game(0, 1) || jsonb_build_object('opts', private.billiard_opts(r.state->'opts')));
  return private.billiard_view(p_room_id, s);
end $$;

-- Einstellungen in der Lobby (nur Gastgeber): Laufrichtung zeigen, eigene Kugel zuerst treffen
create or replace function public.billiard_configure(p_room_id uuid, p_token uuid, p_opts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  if s <> 0 then raise exception 'Nur wer den Raum erstellt hat, kann die Einstellungen ändern.'; end if;
  if r.state->>'phase' <> 'lobby' then raise exception 'Die Partie läuft schon.'; end if;
  perform private.billiard_touch(p_room_id, r.state || jsonb_build_object('opts', private.billiard_opts(p_opts)));
  return private.billiard_view(p_room_id, s);
end $$;

-- Revanche: beide stimmen zu → neues Dreieck, der andere Spieler stößt an.
create or replace function public.billiard_rematch(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms; v jsonb; nb int;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  if r.state->>'phase' <> 'over' then raise exception 'Die Partie ist noch nicht vorbei.'; end if;
  if (select count(*) from public.billiard_members where room_id = p_room_id) < 2 then
    raise exception 'Dein Mitspieler hat den Raum verlassen.';
  end if;
  v := coalesce(r.state->'rematch', jsonb_build_array(false, false));
  if jsonb_typeof(v) <> 'array' then v := jsonb_build_array(false, false); end if;
  v := jsonb_set(v, array[s::text], 'true'::jsonb);
  if coalesce((v->>0)::boolean, false) and coalesce((v->>1)::boolean, false) then
    nb := 1 - coalesce((r.state->>'breaker')::int, 1);
    perform private.billiard_touch(p_room_id, private.billiard_new_game(nb, coalesce((r.state->>'round')::int, 1) + 1)
      || jsonb_build_object('opts', private.billiard_opts(r.state->'opts')));
  else
    perform private.billiard_touch(p_room_id, jsonb_set(r.state, '{rematch}', v));
  end if;
  return private.billiard_view(p_room_id, s);
end $$;

-- Stoß abgeben: Zug, Stoßnummer, Richtung, Stärke und ggf. Platz der Weißen prüfen.
create or replace function public.billiard_shoot(
  p_room_id uuid, p_token uuid, p_shot_no int, p_dx float8, p_dy float8, p_power float8, p_cue_x float8, p_cue_y float8
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms; st jsonb; cue jsonb;
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  st := r.state;
  if st->>'phase' <> 'playing' then raise exception 'Die Partie läuft gerade nicht.'; end if;
  if jsonb_typeof(st->'pending') = 'object' then raise exception 'Die Kugeln rollen noch.'; end if;
  if (st->>'turn')::int <> s then raise exception 'Du bist nicht am Zug.'; end if;
  if p_shot_no is distinct from (st->>'shotNo')::int then raise exception 'Dieser Stoß wurde schon gespielt.'; end if;
  if p_dx is null or p_dy is null or p_dx = 'NaN'::float8 or p_dy = 'NaN'::float8
     or abs(p_dx * p_dx + p_dy * p_dy - 1) > 1e-6 then raise exception 'Ungültige Stoßrichtung.'; end if;
  if p_power is null or p_power = 'NaN'::float8 or p_power < 0.01 or p_power > 1 then raise exception 'Ungültige Stoßstärke.'; end if;
  if coalesce((st->>'ballInHand')::boolean, false) then
    if not private.billiard_place_ok(st->'balls', p_cue_x, p_cue_y, coalesce((st->>'isBreak')::boolean, false)) then
      raise exception 'Die Weiße kann dort nicht liegen.';
    end if;
    st := jsonb_set(st, '{balls,0}', jsonb_build_array(p_cue_x, p_cue_y));
  else
    cue := st->'balls'->0;
    if jsonb_typeof(cue) <> 'array' then raise exception 'Die Weiße liegt nicht auf dem Tisch.'; end if;
  end if;
  st := st || jsonb_build_object('ballInHand', false,
    'pending', jsonb_build_object('no', p_shot_no, 'seat', s, 'dx', p_dx, 'dy', p_dy, 'power', p_power));
  perform private.billiard_touch(p_room_id, st);
  return private.billiard_view(p_room_id, s);
end $$;

-- Ergebnis eines Stoßes melden (jedes Mitglied; das erste gültige zählt).
create or replace function public.billiard_settle(p_room_id uuid, p_token uuid, p_shot_no int, p_balls jsonb, p_events jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s int := private.billiard_seat(p_room_id, p_token); r public.billiard_rooms; st jsonb; pend jsonb; before jsonb;
  pocketed jsonb; ev jsonb; rules jsonb; first_id int; nb jsonb; ob jsonb; i int; j int; px float8; py float8;
  xs float8[] := array_fill(null::float8, array[16]); ys float8[] := array_fill(null::float8, array[16]);
begin
  select * into r from public.billiard_rooms where id = p_room_id for update;
  st := r.state; pend := st->'pending';
  if jsonb_typeof(pend) is distinct from 'object' then
    if coalesce((st->>'shotNo')::int, 0) > p_shot_no then return private.billiard_view(p_room_id, s); end if;   -- schon ausgewertet
    raise exception 'Es rollt gerade kein Stoß.';
  end if;
  if (pend->>'no')::int is distinct from p_shot_no then raise exception 'Das Ergebnis gehört zu einem anderen Stoß.'; end if;
  if jsonb_typeof(p_balls) is distinct from 'array' or jsonb_array_length(p_balls) <> 16 then raise exception 'Ungültige Kugelliste.'; end if;
  if jsonb_typeof(p_events) is distinct from 'object' or jsonb_typeof(p_events->'pocketed') is distinct from 'array'
     or jsonb_typeof(p_events->'rail') is distinct from 'boolean' then raise exception 'Ungültige Ereignisse.'; end if;
  before := st->'balls';

  -- versenkte Kugeln: ganze Zahlen 0–15, keine doppelt, vorher auf dem Tisch
  if exists (select 1 from jsonb_array_elements(p_events->'pocketed') x
             where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not in (0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15)) then
    raise exception 'Ungültige versenkte Kugel.';
  end if;
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into pocketed
    from jsonb_array_elements(p_events->'pocketed') with ordinality t(x, o);
  if (select count(distinct (x #>> '{}')::int) from jsonb_array_elements(pocketed) x) <> jsonb_array_length(pocketed) then
    raise exception 'Kugel doppelt versenkt.';
  end if;

  for i in 0..15 loop
    nb := p_balls->i; ob := before->i;
    if jsonb_typeof(nb) = 'null' then
      if jsonb_typeof(ob) = 'array' and not pocketed @> to_jsonb(i) then raise exception 'Kugel % fehlt ohne Tasche.', i; end if;
    elsif jsonb_typeof(nb) = 'array' and jsonb_array_length(nb) = 2
          and jsonb_typeof(nb->0) = 'number' and jsonb_typeof(nb->1) = 'number' then
      if jsonb_typeof(ob) is distinct from 'array' then raise exception 'Versenkte Kugel % kann nicht zurückkommen.', i; end if;
      if pocketed @> to_jsonb(i) then raise exception 'Kugel % ist versenkt und liegt trotzdem.', i; end if;
      px := (nb->>0)::float8; py := (nb->>1)::float8;
      -- ganze Fläche: In einer Taschenöffnung darf eine Kugel auch näher als R am Rand liegen bleiben
      if px is null or py is null or px < 0 or px > 1000 or py < 0 or py > 500 then raise exception 'Kugel % liegt außerhalb des Tisches.', i; end if;
      xs[i + 1] := px; ys[i + 1] := py;
    else
      raise exception 'Ungültige Kugelposition.';
    end if;
  end loop;
  -- jede versenkte Kugel muss vorher gelegen haben und jetzt fehlen
  if exists (select 1 from jsonb_array_elements(pocketed) x
             where jsonb_typeof(before->((x #>> '{}')::int)) is distinct from 'array') then
    raise exception 'Diese Kugel war schon versenkt.';
  end if;
  for i in 1..16 loop
    if xs[i] is null then continue; end if;
    for j in i + 1..16 loop
      if xs[j] is not null and (xs[i] - xs[j]) * (xs[i] - xs[j]) + (ys[i] - ys[j]) * (ys[i] - ys[j]) < 29.5 * 29.5 then
        raise exception 'Kugeln überlappen.';
      end if;
    end loop;
  end loop;

  if jsonb_typeof(p_events->'first') = 'number' then
    first_id := (p_events->>'first')::int;
    if first_id < 1 or first_id > 15 or jsonb_typeof(before->first_id) is distinct from 'array' then raise exception 'Ungültige erste Kugel.'; end if;
  elsif jsonb_typeof(p_events->'first') is distinct from 'null' and p_events ? 'first' then
    raise exception 'Ungültige erste Kugel.';
  end if;

  ev := jsonb_build_object('first', first_id, 'rail', (p_events->>'rail')::boolean, 'pocketed', pocketed);
  rules := private.billiard_rules(st, ev);
  st := st || rules || jsonb_build_object('balls', p_balls, 'isBreak', false, 'shotNo', (st->>'shotNo')::int + 1,
    'pending', null, 'lastShot', pend || jsonb_build_object('before', before));
  if rules->>'phase' = 'over' then st := st || jsonb_build_object('rematch', jsonb_build_array(false, false)); end if;
  perform private.billiard_touch(p_room_id, st);
  return private.billiard_view(p_room_id, s);
end $$;

-- Raum verlassen. Während der Partie heißt das Aufgeben; in der Lobby rückt der Gast auf Platz 1.
create or replace function public.billiard_leave(p_room_id uuid, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s int; r public.billiard_rooms; st jsonb;
begin
  select seat into s from public.billiard_members where room_id = p_room_id and member_token = p_token;
  if s is null then return; end if;
  select * into r from public.billiard_rooms where id = p_room_id for update;
  st := r.state;
  if st->>'phase' = 'playing' then
    st := st || jsonb_build_object('phase', 'over', 'winner', 1 - s, 'pending', null, 'rematch', jsonb_build_array(false, false),
      'last', jsonb_build_object('seat', s, 'code', 'left', 'foul', false, 'potted', '[]'::jsonb, 'first', null, 'groupSet', false));
  end if;
  delete from public.billiard_members where room_id = p_room_id and seat = s;
  if not exists (select 1 from public.billiard_members where room_id = p_room_id) then
    delete from public.billiard_rooms where id = p_room_id;
    return;
  end if;
  if st->>'phase' = 'lobby' and s = 0 then
    update public.billiard_members set seat = 0 where room_id = p_room_id and seat = 1;
  end if;
  perform private.billiard_touch(p_room_id, st);
end $$;

revoke all on function private.billiard_opts(jsonb), private.billiard_group(int), private.billiard_new_game(int, int), private.billiard_place_ok(jsonb, float8, float8, boolean),
  private.billiard_rules(jsonb, jsonb), private.billiard_seat(uuid, uuid), private.billiard_view(uuid, int), private.billiard_touch(uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.billiard_create(text, text), public.billiard_join(text, text, text), public.billiard_sync(uuid, uuid),
  public.billiard_start(uuid, uuid), public.billiard_rematch(uuid, uuid), public.billiard_configure(uuid, uuid, jsonb),
  public.billiard_shoot(uuid, uuid, int, float8, float8, float8, float8, float8),
  public.billiard_settle(uuid, uuid, int, jsonb, jsonb), public.billiard_leave(uuid, uuid) from public;
grant execute on function public.billiard_create(text, text), public.billiard_join(text, text, text), public.billiard_sync(uuid, uuid),
  public.billiard_start(uuid, uuid), public.billiard_rematch(uuid, uuid), public.billiard_configure(uuid, uuid, jsonb),
  public.billiard_shoot(uuid, uuid, int, float8, float8, float8, float8, float8),
  public.billiard_settle(uuid, uuid, int, jsonb, jsonb), public.billiard_leave(uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
