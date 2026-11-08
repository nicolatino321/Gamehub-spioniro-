-- Spion-Online auf game_rooms (ersetzt die alten lobbies/lobby_members-Zugriffe,
-- die anonyme Supabase-Anmeldung und nicht mehr vorhandene RPCs brauchten).
--
-- Vertraulichkeit: Wort und Spione zieht der SERVER zufällig. Sie liegen nur in
-- private.spy_rounds; jeder Spieler bekommt über spy_get_role ausschließlich
-- seine eigene Rolle (Prüfung über sein geheimes Mitglieds-Token). Erst nach
-- Rundenende landet die Auflösung im öffentlichen Raum-State.
--
-- Token: Der Client erzeugt sein Mitglieds-Token selbst und behält es lokal.
-- Ein erneuter Beitritt mit gleicher Spieler-ID klappt nur mit demselben Token
-- (anders als game_room_join, das bestehende Tokens herausgibt).
--
-- Idempotent: mehrfach ausführbar.

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw'));   -- 'draw': 62_draw_guess.sql

create table if not exists private.spy_rounds(
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  round_no int not null,
  category text not null,
  word text not null,
  hint text,
  spies text[] not null,
  created_at timestamptz not null default now(),
  primary key(room_id, round_no)
);
alter table private.spy_rounds enable row level security;
revoke all on private.spy_rounds from public, anon, authenticated;

create table if not exists private.spy_join_requests(
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id text not null,
  player_name text not null,
  emoji text,
  member_token uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  primary key(room_id, player_id)
);
alter table private.spy_join_requests enable row level security;
revoke all on private.spy_join_requests from public, anon, authenticated;

-- ── Hilfsfunktionen (nicht öffentlich aufrufbar) ─────────────────────────────
create or replace function private.spy_now_ms() returns bigint language sql stable set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint $$;

create or replace function private.spy_is_member(p_room uuid, p_player text, p_token uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.game_room_members m
    where m.room_id=p_room and m.player_id=p_player and m.member_token=p_token) $$;

create or replace function private.spy_is_host(p_room uuid, p_player text, p_token uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.game_rooms r join public.game_room_members m on m.room_id=r.id
    where r.id=p_room and r.game='spioniro' and r.host_player_id=p_player and m.player_id=p_player and m.member_token=p_token) $$;

-- aktive Mitglieder (Heartbeat in den letzten 45 s)
create or replace function private.spy_active(p_room uuid) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at), '{}') from public.game_room_members m
  where m.room_id=p_room and m.last_seen > pg_catalog.now() - interval '45 seconds' $$;

create or replace function private.spy_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare cats jsonb; mins text;
begin
  p_in := coalesce(p_in,'{}'::jsonb); p_old := coalesce(p_old,'{}'::jsonb);
  cats := case when jsonb_typeof(p_in->'cats')='array' then p_in->'cats' else coalesce(p_old->'cats','[]'::jsonb) end;
  if jsonb_array_length(cats) > 60 then raise exception 'Zu viele Kategorien'; end if;
  mins := coalesce(p_in->>'minutes', p_old->>'minutes', '4');
  if mins !~ '^([0-9]{1,2}(\.[0-9])?|∞)$' then mins := '4'; end if;
  return jsonb_build_object(
    'cats', cats,
    'spyCount', greatest(1, least(5, coalesce((p_in->>'spyCount')::int, (p_old->>'spyCount')::int, 1))),
    'minutes', mins,
    'hint', coalesce((p_in->>'hint')::boolean, (p_old->>'hint')::boolean, true),
    'voting', coalesce((p_in->>'voting')::boolean, (p_old->>'voting')::boolean, true),
    'joinLocked', coalesce((p_in->>'joinLocked')::boolean, (p_old->>'joinLocked')::boolean, true));
end $$;

-- Runde auflösen: Lösung wird öffentlich
create or replace function private.spy_reveal(p_room uuid, p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s private.spy_rounds;
begin
  select * into r from public.game_rooms where id=p_room for update;
  select * into s from private.spy_rounds where room_id=p_room and round_no=coalesce((r.state->>'round')::int,0);
  update public.game_rooms set state = r.state || jsonb_build_object(
      'phase','reveal','outcome',p_outcome,
      'reveal', case when s.room_id is null then null else jsonb_build_object('category',s.category,'word',s.word,'spies',to_jsonb(s.spies)) end),
    version=version+1, updated_at=pg_catalog.now() where id=p_room;
end $$;

-- Laufende Runde → Abstimmung bzw. direkt Auflösung
create or replace function private.spy_advance(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id=p_room for update;
  if r.state->>'phase' <> 'running' then return; end if;
  if coalesce((r.state#>>'{settings,voting}')::boolean,true) then
    update public.game_rooms set state = r.state || jsonb_build_object('phase','voting','votes','{}'::jsonb),
      version=version+1, updated_at=pg_catalog.now() where id=p_room;
  else
    perform private.spy_reveal(p_room, null);
  end if;
end $$;

-- Abstimmung auswerten (Gleichstand/keine Stimmen → kein Konsens = Spieler-Sieg, wie offline)
create or replace function private.spy_close_vote(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s private.spy_rounds; leader text; top int; ties int;
begin
  select * into r from public.game_rooms where id=p_room for update;
  if r.state->>'phase' <> 'voting' then return; end if;
  select * into s from private.spy_rounds where room_id=p_room and round_no=coalesce((r.state->>'round')::int,0);
  select t.target, t.n into leader, top from (
    select v.value #>> '{}' as target, count(*)::int as n from jsonb_each(coalesce(r.state->'votes','{}'::jsonb)) v group by 1) t
    order by t.n desc limit 1;
  if leader is not null then
    select count(*) into ties from (
      select v.value #>> '{}' as target, count(*)::int as n from jsonb_each(coalesce(r.state->'votes','{}'::jsonb)) v group by 1) t where t.n=top;
    if ties > 1 then leader := null; end if;
  end if;
  if leader is null then perform private.spy_reveal(p_room, 'players-win'); return; end if;
  if s.room_id is null or not (leader = any(s.spies)) then perform private.spy_reveal(p_room, 'spy-wins-wrong'); return; end if;
  update public.game_rooms set state = r.state || jsonb_build_object('phase','guess','accused',leader),
    version=version+1, updated_at=pg_catalog.now() where id=p_room;
end $$;

-- Host neu bestimmen (frühestes aktives Mitglied), leeren Raum löschen
create or replace function private.spy_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id=p_room for update;
  if r.id is null then return; end if;
  if not exists(select 1 from public.game_room_members where room_id=p_room) then
    delete from public.game_rooms where id=p_room; return;
  end if;
  if exists(select 1 from public.game_room_members where room_id=p_room and player_id=r.host_player_id
            and last_seen > pg_catalog.now() - interval '45 seconds') then return; end if;
  select player_id into next_host from public.game_room_members where room_id=p_room
    order by (last_seen > pg_catalog.now() - interval '45 seconds') desc, joined_at limit 1;
  update public.game_room_members set is_host=(player_id=next_host) where room_id=p_room;
  update public.game_rooms set host_player_id=next_host, version=version+1, updated_at=pg_catalog.now() where id=p_room;
end $$;

-- ── Öffentliche RPCs ─────────────────────────────────────────────────────────
create or replace function public.spy_create(p_player_id text, p_player_name text, p_emoji text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text, version int)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id,''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  loop tries := tries+1; v_code := public.game_room_code(); begin
    insert into public.game_rooms(code,game,host_player_id,max_players,state)
    values(v_code,'spioniro',p_player_id,12,jsonb_build_object('v',1,'phase','lobby','round',0,
      'settings',private.spy_settings(p_settings),'profiles',jsonb_build_object(p_player_id,left(coalesce(p_emoji,''),64)),'requests','{}'::jsonb))
    returning id into rid; exit;
    exception when unique_violation then if tries > 12 then raise; end if; end; end loop;
  insert into public.game_room_members(room_id,player_id,player_name,is_host,member_token)
  values(rid,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Host'),24),true,p_member_token);
  return query select rid, v_code, 0;
end $$;

-- status: 'joined' | 'pending' (Host muss bestätigen). Fehler mit verständlicher Meldung.
create or replace function public.spy_join(p_code text, p_player_id text, p_player_name text, p_emoji text, p_member_token uuid)
returns table(room_id uuid, room_code text, version int, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; q private.spy_join_requests; n int; v_name text;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id,''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name),''),'Gast'),24);
  select * into r from public.game_rooms where code=upper(trim(p_code)) and game='spioniro' for update;
  if r.id is null then raise exception 'Keine Lobby mit diesem Code gefunden.'; end if;
  select * into m from public.game_room_members gm where gm.room_id=r.id and gm.player_id=p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then raise exception 'Du bist mit diesem Konto schon in der Lobby (anderes Gerät oder Tab).'; end if;
    update public.game_room_members gm set player_name=v_name, last_seen=pg_catalog.now() where gm.room_id=r.id and gm.player_id=p_player_id;
    update public.game_rooms set state=jsonb_set(state,array['profiles',p_player_id],to_jsonb(left(coalesce(p_emoji,''),64)),true) where id=r.id;
    return query select r.id, r.code, r.version, 'joined'::text; return;
  end if;
  select * into q from private.spy_join_requests jr where jr.room_id=r.id and jr.player_id=p_player_id;
  if q.room_id is not null and q.member_token <> p_member_token then raise exception 'Für dieses Konto läuft bereits eine Beitrittsanfrage.'; end if;
  if q.status = 'rejected' then
    delete from private.spy_join_requests jr where jr.room_id=r.id and jr.player_id=p_player_id;
    update public.game_rooms set state=state #- array['requests',p_player_id], version=version+1, updated_at=pg_catalog.now() where id=r.id;
    raise exception 'Der Host hat deine Anfrage abgelehnt.';
  end if;
  if r.state->>'phase' <> 'lobby' and coalesce(q.status,'') <> 'accepted' then raise exception 'Die Runde läuft gerade. Versuche es gleich nach der Runde noch einmal.'; end if;
  select count(*) into n from public.game_room_members gm where gm.room_id=r.id;
  if n >= r.max_players then raise exception 'Die Lobby ist voll (max. 12 Spieler).'; end if;
  if coalesce((r.state#>>'{settings,joinLocked}')::boolean,true) and coalesce(q.status,'') <> 'accepted' then
    insert into private.spy_join_requests(room_id,player_id,player_name,emoji,member_token)
    values(r.id,p_player_id,v_name,left(coalesce(p_emoji,''),64),p_member_token)
    on conflict on constraint spy_join_requests_pkey do update set player_name=excluded.player_name, emoji=excluded.emoji;
    if not (coalesce(r.state->'requests','{}'::jsonb) ? p_player_id) then
      update public.game_rooms set state=jsonb_set(coalesce(state,'{}'::jsonb) || jsonb_build_object('requests',coalesce(state->'requests','{}'::jsonb)),
        array['requests',p_player_id], jsonb_build_object('name',v_name,'emoji',left(coalesce(p_emoji,''),64),'at',private.spy_now_ms()), true),
        version=version+1, updated_at=pg_catalog.now() where id=r.id;
    end if;
    return query select r.id, r.code, r.version, 'pending'::text; return;
  end if;
  insert into public.game_room_members(room_id,player_id,player_name,member_token) values(r.id,p_player_id,v_name,p_member_token);
  delete from private.spy_join_requests jr where jr.room_id=r.id and jr.player_id=p_player_id;
  update public.game_rooms set state=jsonb_set(state #- array['requests',p_player_id],array['profiles',p_player_id],to_jsonb(left(coalesce(p_emoji,''),64)),true),
    version=version+1, updated_at=pg_catalog.now() where id=r.id returning game_rooms.version into r.version;
  return query select r.id, r.code, r.version, 'joined'::text;
end $$;

-- Beitrittsanfrage abbrechen (Spieler) – ohne Token-Mitgliedschaft möglich
create or replace function public.spy_cancel_request(p_code text, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  select id into rid from public.game_rooms where code=upper(trim(p_code)) and game='spioniro';
  if rid is null then return; end if;
  delete from private.spy_join_requests where room_id=rid and player_id=p_player_id and member_token=p_member_token;
  if found then update public.game_rooms set state=state #- array['requests',p_player_id], version=version+1, updated_at=pg_catalog.now() where id=rid; end if;
end $$;

create or replace function public.spy_answer_request(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text, p_accept boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann Anfragen beantworten.'; end if;
  update private.spy_join_requests set status=case when p_accept then 'accepted' else 'rejected' end
    where room_id=p_room_id and player_id=p_target and status='pending';
  update public.game_rooms set state=state #- array['requests',p_target], version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
end $$;

create or replace function public.spy_heartbeat(p_room_id uuid, p_player_id text, p_member_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  if not found then return false; end if;
  -- lange Verschwundene entfernen, Host ggf. neu bestimmen
  delete from public.game_room_members where room_id=p_room_id and last_seen < pg_catalog.now() - interval '10 minutes';
  perform private.spy_fix_host(p_room_id);
  return true;
end $$;

create or replace function public.spy_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  delete from public.game_room_members where room_id=p_room_id and player_id=p_player_id and member_token=p_member_token;
  if not found then return; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.host_player_id = p_player_id then
    update public.game_rooms set host_player_id='' where id=p_room_id;
  end if;
  update public.game_rooms set state=(state #- array['ready',p_player_id]) #- array['votes',p_player_id], version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
  perform private.spy_fix_host(p_room_id);
end $$;

create or replace function public.spy_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann Spieler entfernen.'; end if;
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id=p_room_id and player_id=p_target;
  delete from private.spy_join_requests where room_id=p_room_id and player_id=p_target;
  update public.game_rooms set state=(state #- array['ready',p_target]) #- array['votes',p_target], version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
end $$;

create or replace function public.spy_update_settings(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare v int;
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann Einstellungen ändern.'; end if;
  update public.game_rooms set state=state || jsonb_build_object('settings',private.spy_settings(p_settings,state->'settings')),
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id returning game_rooms.version into v;
  return v;
end $$;

-- p_candidates: [{"c":Kategorie,"w":Wort,"h":Hinweis}] aus den gewählten Kategorien
create or replace function public.spy_start_round(p_room_id uuid, p_player_id text, p_member_token uuid, p_candidates jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; pick jsonb; active text[]; n int; k int; spies text[]; next_round int; roster jsonb;
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann die Runde starten.'; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.state->>'phase' not in ('lobby','reveal') then raise exception 'Die Runde läuft bereits.'; end if;
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id;
  active := private.spy_active(p_room_id); n := coalesce(array_length(active,1),0);
  if n < 2 then raise exception 'Mindestens 2 verbundene Spieler nötig.'; end if;
  if jsonb_typeof(p_candidates) <> 'array' or jsonb_array_length(p_candidates) = 0 then raise exception 'Mindestens eine Kategorie mit Wörtern wählen.'; end if;
  if jsonb_array_length(p_candidates) > 6000 then raise exception 'Zu viele Wörter.'; end if;
  pick := p_candidates -> floor(random()*jsonb_array_length(p_candidates))::int;
  if char_length(trim(coalesce(pick->>'w',''))) not between 1 and 80 then raise exception 'Ungültiges Wort in der Liste.'; end if;
  k := greatest(1, least(coalesce((r.state#>>'{settings,spyCount}')::int,1), n-1));
  select array_agg(x) into spies from (select x from unnest(active) x order by random() limit k) t;
  next_round := coalesce((r.state->>'round')::int,0)+1;
  insert into private.spy_rounds(room_id,round_no,category,word,hint,spies)
  values(p_room_id,next_round,left(coalesce(pick->>'c','?'),60),left(pick->>'w',80),left(coalesce(nullif(pick->>'h',''),pick->>'c'),60),spies)
  on conflict on constraint spy_rounds_pkey do update set category=excluded.category, word=excluded.word, hint=excluded.hint, spies=excluded.spies;
  delete from private.spy_rounds where room_id=p_room_id and round_no < next_round-1;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.player_id,'name',m.player_name) order by m.joined_at),'[]'::jsonb) into roster
    from public.game_room_members m where m.room_id=p_room_id and m.player_id = any(active);
  update public.game_rooms set state = r.state || jsonb_build_object(
      'phase','running','round',next_round,'startedAt',private.spy_now_ms(),'roster',roster,
      'ready','{}'::jsonb,'votes','{}'::jsonb,'accused',null,'outcome',null,'reveal',null),
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id;
  return next_round;
end $$;

-- Eigene Rolle: Spion sieht nur (optional) den Hinweis, alle anderen das Wort
create or replace function public.spy_get_role(p_room_id uuid, p_player_id text, p_member_token uuid)
returns table(round_no int, role text, word text, hint text, category text)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; s private.spy_rounds;
begin
  if not private.spy_is_member(p_room_id,p_player_id,p_member_token) then raise exception 'Kein Zugriff auf diese Lobby.'; end if;
  select * into r from public.game_rooms where id=p_room_id;
  select * into s from private.spy_rounds sr where sr.room_id=p_room_id and sr.round_no=coalesce((r.state->>'round')::int,0);
  if s.room_id is null then return; end if;
  if not exists(select 1 from jsonb_array_elements(coalesce(r.state->'roster','[]'::jsonb)) e where e->>'id'=p_player_id) then return; end if;
  if p_player_id = any(s.spies) then
    return query select s.round_no, 'spy'::text, null::text,
      case when coalesce((r.state#>>'{settings,hint}')::boolean,true) then s.hint else null end, null::text;
  else
    return query select s.round_no, 'player'::text, s.word, null::text, s.category;
  end if;
end $$;

create or replace function public.spy_set_ready(p_room_id uuid, p_player_id text, p_member_token uuid, p_ready boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; active text[]; missing int;
begin
  if not private.spy_is_member(p_room_id,p_player_id,p_member_token) then raise exception 'Kein Zugriff auf diese Lobby.'; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.state->>'phase' <> 'running' then return; end if;
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id;
  update public.game_rooms set state = case when p_ready then jsonb_set(state,array['ready',p_player_id],'true'::jsonb,true) else state #- array['ready',p_player_id] end,
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id returning * into r;
  active := private.spy_active(p_room_id);
  select count(*) into missing from jsonb_array_elements(coalesce(r.state->'roster','[]'::jsonb)) e
    where (e->>'id') = any(active) and not coalesce((r.state->'ready'->>(e->>'id'))::boolean,false);
  if missing = 0 then perform private.spy_advance(p_room_id); end if;
end $$;

-- Host: laufende Runde beenden bzw. Abstimmung schließen
create or replace function public.spy_skip(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare ph text;
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host kann das.'; end if;
  select state->>'phase' into ph from public.game_rooms where id=p_room_id;
  if ph = 'running' then perform private.spy_advance(p_room_id);
  elsif ph = 'voting' then perform private.spy_close_vote(p_room_id); end if;
end $$;

create or replace function public.spy_vote(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; active text[]; missing int;
begin
  if not private.spy_is_member(p_room_id,p_player_id,p_member_token) then raise exception 'Kein Zugriff auf diese Lobby.'; end if;
  select * into r from public.game_rooms where id=p_room_id for update;
  if r.state->>'phase' <> 'voting' then raise exception 'Die Abstimmung ist schon vorbei.'; end if;
  if p_target = p_player_id then raise exception 'Du kannst nicht für dich selbst stimmen.'; end if;
  if not exists(select 1 from jsonb_array_elements(r.state->'roster') e where e->>'id'=p_player_id)
     or not exists(select 1 from jsonb_array_elements(r.state->'roster') e where e->>'id'=p_target) then
    raise exception 'Ungültige Stimme.'; end if;
  update public.game_room_members set last_seen=pg_catalog.now() where room_id=p_room_id and player_id=p_player_id;
  update public.game_rooms set state=jsonb_set(state,array['votes',p_player_id],to_jsonb(p_target),true),
    version=version+1, updated_at=pg_catalog.now() where id=p_room_id returning * into r;
  active := private.spy_active(p_room_id);
  select count(*) into missing from jsonb_array_elements(r.state->'roster') e
    where (e->>'id') = any(active) and not (coalesce(r.state->'votes','{}'::jsonb) ? (e->>'id'));
  if missing = 0 then perform private.spy_close_vote(p_room_id); end if;
end $$;

-- Host: hat der enttarnte Spion das Wort erraten?
create or replace function public.spy_set_outcome(p_room_id uuid, p_player_id text, p_member_token uuid, p_spy_guessed boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.spy_is_host(p_room_id,p_player_id,p_member_token) then raise exception 'Nur der Host entscheidet das.'; end if;
  if (select state->>'phase' from public.game_rooms where id=p_room_id) <> 'guess' then return; end if;
  perform private.spy_reveal(p_room_id, case when p_spy_guessed then 'spy-wins-guess' else 'players-win' end);
end $$;

revoke all on function private.spy_now_ms(), private.spy_is_member(uuid,text,uuid), private.spy_is_host(uuid,text,uuid),
  private.spy_active(uuid), private.spy_settings(jsonb,jsonb), private.spy_reveal(uuid,text), private.spy_advance(uuid),
  private.spy_close_vote(uuid), private.spy_fix_host(uuid) from public, anon, authenticated;

revoke all on function public.spy_create(text,text,text,uuid,jsonb), public.spy_join(text,text,text,text,uuid),
  public.spy_cancel_request(text,text,uuid), public.spy_answer_request(uuid,text,uuid,text,boolean),
  public.spy_heartbeat(uuid,text,uuid), public.spy_leave(uuid,text,uuid), public.spy_kick(uuid,text,uuid,text),
  public.spy_update_settings(uuid,text,uuid,jsonb), public.spy_start_round(uuid,text,uuid,jsonb),
  public.spy_get_role(uuid,text,uuid), public.spy_set_ready(uuid,text,uuid,boolean), public.spy_skip(uuid,text,uuid),
  public.spy_vote(uuid,text,uuid,text), public.spy_set_outcome(uuid,text,uuid,boolean) from public;
grant execute on function public.spy_create(text,text,text,uuid,jsonb), public.spy_join(text,text,text,text,uuid),
  public.spy_cancel_request(text,text,uuid), public.spy_answer_request(uuid,text,uuid,text,boolean),
  public.spy_heartbeat(uuid,text,uuid), public.spy_leave(uuid,text,uuid), public.spy_kick(uuid,text,uuid,text),
  public.spy_update_settings(uuid,text,uuid,jsonb), public.spy_start_round(uuid,text,uuid,jsonb),
  public.spy_get_role(uuid,text,uuid), public.spy_set_ready(uuid,text,uuid,boolean), public.spy_skip(uuid,text,uuid),
  public.spy_vote(uuid,text,uuid,text), public.spy_set_outcome(uuid,text,uuid,boolean) to anon, authenticated;
