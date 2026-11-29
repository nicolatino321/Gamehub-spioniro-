-- Migration 2026-11-29 (2): Admin-Konsole v2 (supabase/schema/89_admin_konsole.sql + minigolf_round_start aus 88_progression.sql)
-- Aktivität je Tag/Stunde (inkl. Nachtrag aus den letzten 30 Tagen), Lobby-Archiv für alle Raum-Tabellen (30 Tage),
-- Admin: Überblick, Aktivität, Lobbys, Konto löschen, Secret-Codes für Minigolf-Bälle und Profilbilder.
-- Rein ergänzend (neue Tabellen/Funktionen/Trigger); minigolf_round_start bekommt den optionalen Parameter p_info.
-- Idempotent. Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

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
revoke execute on function public.minigolf_round_start(text, text, text, integer, jsonb) from public;
grant execute on function public.minigolf_round_start(text, text, text, integer, jsonb) to anon, authenticated;

-- =============================================================================
-- ADMIN-KONSOLE v2: Aktivität wie bei GitHub, Lobby-Archiv, Konten löschen, Secret-Codes für Ball-Skins/Profilbilder
-- =============================================================================
-- 1. Aktivität: private.account_activity_daily speichert je Konto und Berliner Tag die Online-Sekunden je Stunde
--    (int[24]). Gefüllt aus dem Heartbeat (accounts.last_seen_at, Lücken bis 5 Minuten zählen als online), 400 Tage.
--    Einmaliger Nachtrag aus private.account_activity (letzte 30 Tage), nur wenn die Tabelle noch leer ist.
-- 2. Lobby-Archiv: private.lobby_archive hält von jeder Lobby aller Raum-Tabellen den letzten Stand (ohne Tokens/
--    Geheimnisse) und die Mitglieder, 30 Tage lang. Trigger auf den Raum-Tabellen (höchstens alle 15 s je Raum oder bei
--    Phasenwechsel), Löschen eines Raums setzt closed_at. Minigolf meldet sich über minigolf_round_start (88).
-- 3. admin_console_delete_account: Konto endgültig löschen (Benutzername zur Bestätigung, keine Dev-Konten, Protokoll).
-- 4. Secret-Codes mit Bild: private.reward_images (PNG/WebP, max. 96 KB), admin_console_create_reward_code für
--    'ball_skin' (Farben, Muster, optional Bild als Aufdruck) und 'avatar' (eigenes Profilbild).
--    Spieler: reward_images_get (öffentlich, Aufdrucke/Profilbilder sieht jeder), account_reward_avatar_use.
-- Alle Admin-RPCs prüfen die Admin-Sitzung (private.admin_console_actor); Schnellansicht: Dev-Code (account_admin_*).

create schema if not exists private;

-- ── 1. Aktivität je Tag und Stunde ───────────────────────────────────────────
create table if not exists private.account_activity_daily (
  account_id uuid not null references public.accounts(id) on delete cascade,
  day        date not null,
  secs       integer[] not null default array_fill(0, array[24]),
  primary key (account_id, day)
);
create index if not exists account_activity_daily_day_idx on private.account_activity_daily(day);
alter table private.account_activity_daily enable row level security;
revoke all on private.account_activity_daily from public;
do $$ begin revoke all on private.account_activity_daily from anon, authenticated; exception when undefined_object then null; end $$;

-- Sekunden zwischen p_from und p_to auf Berliner Tage/Stunden verteilen
create or replace function private.activity_add(p_account uuid, p_from timestamptz, p_to timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := p_from; loc timestamp; d date; h integer; nxt timestamptz; s integer;
begin
  if p_account is null or p_from is null or p_to is null or p_to <= p_from then return; end if;
  while t < p_to loop
    loc := t at time zone 'Europe/Berlin';
    d := loc::date; h := extract(hour from loc)::integer;
    nxt := least(p_to, (date_trunc('hour', loc) + interval '1 hour') at time zone 'Europe/Berlin');
    if nxt <= t then nxt := least(p_to, t + interval '1 hour'); end if;   -- Zeitumstellung
    s := greatest(0, round(extract(epoch from nxt - t)))::integer;
    insert into private.account_activity_daily(account_id, day) values (p_account, d) on conflict do nothing;
    update private.account_activity_daily set secs[h + 1] = least(3600, secs[h + 1] + s) where account_id = p_account and day = d;
    t := nxt;
  end loop;
end $$;

-- Heartbeat-Trigger (aus 67_admin_account_activity.sql) + Tages-/Stundenzähler
create or replace function private.track_account_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_game text;
begin
  if new.last_seen_at is null or new.last_seen_at is not distinct from old.last_seen_at then return new; end if;
  select p.game_id into v_game from public.presence_sessions p
    where p.user_id = new.id and p.last_seen_at > new.last_seen_at - interval '90 seconds'
    order by p.last_seen_at desc limit 1;
  select h.id into v_id from private.account_activity h
    where h.account_id = new.id and h.last_seen_at >= new.last_seen_at - interval '5 minutes'
    order by h.last_seen_at desc limit 1;
  if v_id is null then
    insert into private.account_activity(account_id, started_at, last_seen_at, last_game_id)
      values (new.id, new.last_seen_at, new.last_seen_at, v_game);
  else
    update private.account_activity set last_seen_at = greatest(last_seen_at, new.last_seen_at),
      last_game_id = coalesce(v_game, last_game_id) where id = v_id;
  end if;
  delete from private.account_activity where account_id = new.id and last_seen_at < now() - interval '30 days';
  -- Zähler: Lücken bis 5 Minuten gelten als durchgehend online
  begin
    if old.last_seen_at is not null and new.last_seen_at > old.last_seen_at
       and new.last_seen_at - old.last_seen_at <= interval '5 minutes' then
      perform private.activity_add(new.id, old.last_seen_at, new.last_seen_at);
    end if;
    if random() < 0.002 then delete from private.account_activity_daily where day < current_date - 400; end if;
  exception when others then raise warning 'Aktivitätszähler: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke execute on function private.track_account_activity() from public, anon, authenticated;

-- Einmaliger Nachtrag aus den Aktivitätsphasen der letzten 30 Tage
do $$
declare r record;
begin
  if to_regclass('private.account_activity') is null or exists (select 1 from private.account_activity_daily) then return; end if;
  for r in select account_id, started_at, last_seen_at from private.account_activity loop
    perform private.activity_add(r.account_id, r.started_at, r.last_seen_at);
  end loop;
end $$;

-- Tages-Raster: Minuten (m) und Spieler (n, nur gesamt) je Tag der letzten p_days Tage (nur Tage mit Aktivität)
create or replace function private.activity_days(p_account uuid, p_days integer default 371) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('d', x.day, 'm', x.m, 'n', x.n) order by x.day), '[]'::jsonb)
  from (
    select d.day, round(sum((select sum(v) from unnest(d.secs) v)) / 60.0)::integer as m, count(distinct d.account_id)::integer as n
    from private.account_activity_daily d
    where d.day >= (now() at time zone 'Europe/Berlin')::date - (least(greatest(coalesce(p_days, 371), 7), 400) - 1)
      and (p_account is null or d.account_id = p_account)
    group by d.day
  ) x where x.m > 0
$$;

-- Wochentag × Uhrzeit (Mo = 0) der letzten p_weeks Wochen: Minuten je Feld
create or replace function private.activity_heat(p_account uuid, p_weeks integer default 8) returns jsonb
language sql stable security definer set search_path = '' as $$
  with cells as (
    select (extract(isodow from d.day)::integer - 1) as wd, (h.i - 1)::integer as hr, sum(h.v) as s
    from private.account_activity_daily d, unnest(d.secs) with ordinality h(v, i)
    where d.day > (now() at time zone 'Europe/Berlin')::date - 7 * least(greatest(coalesce(p_weeks, 8), 1), 52)
      and (p_account is null or d.account_id = p_account)
    group by 1, 2
  )
  select jsonb_agg((select jsonb_agg(coalesce(round((select c.s from cells c where c.wd = w and c.hr = hh) / 60.0), 0) order by hh)
                    from generate_series(0, 23) hh) order by w)
  from generate_series(0, 6) w
$$;

-- ── 2. Lobby-Archiv ──────────────────────────────────────────────────────────
create table if not exists private.lobby_archive (
  game       text not null check (char_length(game) between 2 and 40),
  ref        text not null check (char_length(ref) between 1 and 100),
  code       text,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  closed_at  timestamptz,
  snapshot   jsonb not null default '{}'::jsonb,
  members    jsonb not null default '[]'::jsonb,
  primary key (game, ref)
);
create index if not exists lobby_archive_recent_idx on private.lobby_archive(last_seen desc);
alter table private.lobby_archive enable row level security;
revoke all on private.lobby_archive from public;
do $$ begin revoke all on private.lobby_archive from anon, authenticated; exception when undefined_object then null; end $$;

-- Eintrag anlegen/aktualisieren (höchstens alle 15 s je Lobby, sofort bei Phasenwechsel). Zu große Stände werden gekürzt.
create or replace function private.lobby_archive_put(p_game text, p_ref text, p_code text, p_snapshot jsonb, p_members jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare snap jsonb := coalesce(p_snapshot, '{}'::jsonb);
begin
  if p_game is null or p_ref is null then return; end if;
  if pg_column_size(snap) > 200000 then
    snap := jsonb_build_object('gekuerzt', true, 'groesse', pg_column_size(snap), 'code', snap->'code', 'created_at', snap->'created_at',
                               'state', jsonb_build_object('phase', snap#>'{state,phase}', 'seed', snap#>'{state,seed}', 'settings', snap#>'{state,settings}'));
  end if;
  insert into private.lobby_archive as a (game, ref, code, snapshot, members)
  values (left(p_game, 40), left(p_ref, 100), left(p_code, 20), snap, coalesce(p_members, '[]'::jsonb))
  on conflict (game, ref) do update set last_seen = now(), closed_at = null, code = coalesce(excluded.code, a.code),
    snapshot = excluded.snapshot, members = case when excluded.members = '[]'::jsonb then a.members else excluded.members end
  where a.last_seen < now() - interval '15 seconds' or a.closed_at is not null
     or (a.snapshot#>>'{state,phase}') is distinct from (excluded.snapshot#>>'{state,phase}');
  if random() < 0.01 then delete from private.lobby_archive where last_seen < now() - interval '30 days'; end if;
end $$;

-- Mitglieder eines Raums (ohne Tokens)
create or replace function private.lobby_members(p_table text, p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_room is null then return '[]'::jsonb; end if;
  if p_table = 'game_rooms' and to_regclass('public.game_room_members') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.player_id, 'name', m.player_name, 'host', m.is_host, 'score', m.score, 'last_seen', m.last_seen) order by m.joined_at), '[]') into r
    from public.game_room_members m where m.room_id = p_room;
  elsif p_table = 'oiam_rooms' and to_regclass('public.oiam_members') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.account_id, 'name', m.player_name, 'last_seen', m.last_seen) order by m.joined_at), '[]') into r
    from public.oiam_members m where m.room_id = p_room;
  elsif p_table = 'billiard_rooms' and to_regclass('public.billiard_members') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.account_id, 'name', m.player_name, 'seat', m.seat, 'last_seen', m.last_seen) order by m.seat), '[]') into r
    from public.billiard_members m where m.room_id = p_room;
  end if;
  return coalesce(r, '[]'::jsonb);
end $$;

-- Ein Trigger für alle Raum-Tabellen. TG_ARGV[0] = Spiel ('*' = Spalte game)
create or replace function private.lobby_archive_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_game text := TG_ARGV[0]; v_ref text; v_room uuid;
begin
  begin
    if TG_OP = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
    if v_game = '*' then v_game := coalesce(r->>'game', 'room'); end if;
    v_ref := coalesce(r->>'id', r->>'code');
    if TG_OP = 'DELETE' then
      update private.lobby_archive a set closed_at = now() where a.game = v_game and a.ref = v_ref;
      return null;
    end if;
    -- gedrosselt: nichts tun (auch keine Mitglieder-Abfrage), solange kürzlich gespeichert und Phase gleich
    if exists (select 1 from private.lobby_archive a where a.game = v_game and a.ref = v_ref and a.closed_at is null
               and a.last_seen > now() - interval '15 seconds' and (a.snapshot#>>'{state,phase}') is not distinct from (r#>>'{state,phase}')) then
      return null;
    end if;
    begin v_room := (r->>'id')::uuid; exception when others then v_room := null; end;
    perform private.lobby_archive_put(v_game, v_ref, r->>'code',
      r - 'secret' - 'member_token' - 'token' - 'code_hash' - 'host_token',
      private.lobby_members(TG_TABLE_NAME, v_room));
  exception when others then
    raise warning 'Lobby-Archiv (%): %', TG_TABLE_NAME, sqlerrm;
  end;
  return null;
end $$;

do $$
declare t record;
begin
  for t in select * from (values ('race_lobbies', 'turborush'), ('uno_rooms', 'uno'), ('lobbies', 'spioniro'), ('game_rooms', '*'),
                                 ('chess_rooms', 'chess'), ('battleships_rooms', 'battleships'), ('billiard_rooms', 'billiard'),
                                 ('oiam_rooms', 'oiam'), ('poker_rooms', 'poker'), ('mines_rooms', 'minesweeper')) v(tbl, game) loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('drop trigger if exists lobby_archive on public.%I', t.tbl);
      execute format('create trigger lobby_archive after insert or update or delete on public.%I for each row execute function private.lobby_archive_trg(%L)', t.tbl, t.game);
    end if;
  end loop;
end $$;

-- Offene Lobbys je Spiel (in den letzten 15 Minuten aktiv, nicht geschlossen)
create or replace function private.lobby_open_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(game, n), '{}'::jsonb) from (
    select game, count(*)::integer n from private.lobby_archive
    where closed_at is null and last_seen > now() - interval '15 minutes' group by game) x
$$;

-- ── 3./4. Bilder für Belohnungen ─────────────────────────────────────────────
create table if not exists private.reward_images (
  id         uuid primary key default gen_random_uuid(),
  image      bytea not null check (octet_length(image) between 64 and 98304),
  mime       text not null check (mime in ('image/png', 'image/webp')),
  created_by text not null,
  created_at timestamptz not null default now()
);
alter table private.reward_images enable row level security;
revoke all on private.reward_images from public;
do $$ begin revoke all on private.reward_images from anon, authenticated; exception when undefined_object then null; end $$;

-- Öffentlich: Aufdrucke von Ball-Skins und Belohnungs-Profilbilder sieht jeder Mitspieler (max. 20 je Aufruf)
create or replace function public.reward_images_get(p_ids uuid[]) returns table(id uuid, mime text, data text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.mime, encode(i.image, 'base64') from private.reward_images i
  where i.id = any((coalesce(p_ids, '{}'::uuid[]))[1:20])
$$;

-- ── Admin-RPCs ───────────────────────────────────────────────────────────────
-- Überblick: offene Lobbys je Spiel, Aktivität gesamt (Tages-Raster + Wochentag × Uhrzeit)
create or replace function public.admin_console_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return jsonb_build_object('open_lobbies', private.lobby_open_counts(), 'days', private.activity_days(null, 371),
                            'heat', private.activity_heat(null, 8), 'heat_weeks', 8,
                            'online_now', (select count(*) from public.accounts where last_seen_at > now() - interval '5 minutes'));
end $$;

-- Aktivität eines Kontos
create or replace function public.admin_console_activity(p_token text, p_target_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.admin_console_actor(p_token);
  select id into v_id from public.accounts where username = lower(btrim(coalesce(p_target_username, '')));
  if v_id is null then raise exception 'Account nicht gefunden'; end if;
  return jsonb_build_object('days', private.activity_days(v_id, 371), 'heat', private.activity_heat(v_id, 8), 'heat_weeks', 8);
end $$;

-- Lobbys (offen + Archiv), optional je Spiel; Liste ohne vollständigen Stand
create or replace function public.admin_console_lobbies(p_token text, p_game text default null, p_limit integer default 300) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_console_actor(p_token);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'game', a.game, 'ref', a.ref, 'code', a.code, 'first_seen', a.first_seen, 'last_seen', a.last_seen, 'closed_at', a.closed_at,
      'open', a.closed_at is null and a.last_seen > now() - interval '15 minutes',
      'phase', coalesce(a.snapshot#>>'{state,phase}', a.snapshot#>>'{state,status}', a.snapshot->>'status'),
      'seed', coalesce(a.snapshot#>>'{state,seed}', a.snapshot#>>'{state,settings,seed}', a.snapshot#>>'{info,seed}', a.snapshot->>'seed'),
      'players', case when jsonb_array_length(a.members) > 0 then a.members
                      when jsonb_typeof(a.snapshot#>'{state,players}') = 'array' then a.snapshot#>'{state,players}' else '[]'::jsonb end
    ) order by (a.closed_at is null and a.last_seen > now() - interval '15 minutes') desc, a.last_seen desc)
    from (select * from private.lobby_archive where p_game is null or game = p_game
          order by last_seen desc limit least(greatest(coalesce(p_limit, 300), 1), 1000)) a), '[]'::jsonb);
end $$;

create or replace function public.admin_console_lobby(p_token text, p_game text, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.lobby_archive;
begin
  perform private.admin_console_actor(p_token);
  select * into r from private.lobby_archive where game = p_game and ref = p_ref;
  if not found then raise exception 'Lobby nicht gefunden'; end if;
  return to_jsonb(r) || jsonb_build_object('open', r.closed_at is null and r.last_seen > now() - interval '15 minutes');
end $$;

-- Konto endgültig löschen (wie account_delete, aber durch einen Admin). p_confirm = Benutzername.
create or replace function public.admin_console_delete_account(p_token text, p_target_username text, p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_target text := lower(btrim(coalesce(p_target_username, ''))); v_role text;
begin
  v_actor := private.admin_console_actor(p_token);
  if lower(btrim(coalesce(p_confirm, ''))) <> v_target or v_target = '' then raise exception 'Bestätigung stimmt nicht mit dem Benutzernamen überein'; end if;
  select role into v_role from public.accounts where username = v_target;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_role = 'dev' then raise exception 'Admin-Accounts können nicht gelöscht werden'; end if;
  if v_target = v_actor then raise exception 'Den eigenen Account bitte selbst löschen'; end if;
  insert into public.account_admin_audit(admin_username, target_username, action) values (v_actor, v_target, 'Account gelöscht');
  delete from public.accounts where username = v_target;
end $$;

-- Secret-Code mit eigenem Ball-Skin oder Profilbild. p_reward: bei 'ball_skin' {name, base, accent, pattern} (#rrggbb).
-- p_image_base64: PNG/WebP (Aufdruck bzw. Profilbild), Pflicht bei 'avatar'.
create or replace function public.admin_console_create_reward_code(
  p_token text, p_label text, p_entitlement_key text, p_kind text, p_reward jsonb, p_image_base64 text,
  p_max_redemptions integer default 1, p_expires_at timestamptz default null, p_custom_code text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor text; v_label text := btrim(coalesce(p_label, '')); v_key text := lower(btrim(coalesce(p_entitlement_key, '')));
  v_kind text := lower(btrim(coalesce(p_kind, ''))); v_secret text := regexp_replace(upper(btrim(coalesce(p_custom_code, ''))), '[^A-Z0-9]', '', 'g');
  v_b64 text := btrim(coalesce(p_image_base64, '')); v_img bytea; v_mime text; v_img_id uuid; v_reward jsonb; v_skin jsonb;
  v_pattern text;
begin
  v_actor := private.admin_console_actor(p_token);
  if v_kind not in ('ball_skin', 'avatar') then raise exception 'Belohnungsart ist ungültig'; end if;
  if char_length(v_label) < 2 or char_length(v_label) > 80 then raise exception 'Bezeichnung muss 2 bis 80 Zeichen lang sein'; end if;
  if v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then raise exception 'Freischaltungs-Schlüssel ist ungültig'; end if;
  if p_max_redemptions is null or p_max_redemptions < 1 or p_max_redemptions > 100000 then raise exception 'Nutzungen müssen zwischen 1 und 100000 liegen'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'Ablaufzeit muss in der Zukunft liegen'; end if;
  if v_b64 <> '' then
    v_b64 := regexp_replace(v_b64, '^data:[^,]*,', '');
    begin v_img := decode(v_b64, 'base64'); exception when others then raise exception 'Bild ist ungültig'; end;
    v_mime := case when substr(v_img, 1, 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
                   when substr(v_img, 1, 4) = '\x52494646'::bytea and substr(v_img, 9, 4) = '\x57454250'::bytea then 'image/webp' end;
    if v_mime is null then raise exception 'Bild muss PNG oder WebP sein'; end if;
    if octet_length(v_img) > 98304 then raise exception 'Bild ist zu groß (höchstens 96 KB)'; end if;
    insert into private.reward_images(image, mime, created_by) values (v_img, v_mime, v_actor) returning id into v_img_id;
  elsif v_kind = 'avatar' then
    raise exception 'Bitte ein Profilbild auswählen';
  end if;
  if v_kind = 'ball_skin' then
    v_pattern := coalesce(nullif(p_reward->>'pattern', ''), 'solid');
    if v_pattern not in ('solid', 'stripes', 'bands', 'dots', 'check', 'swirl', 'rainbow', 'galaxy', 'lava', 'candy', 'gold') then raise exception 'Muster ist ungültig'; end if;
    if coalesce(p_reward->>'base', '') !~ '^#[0-9a-fA-F]{6}$' or coalesce(p_reward->>'accent', '#ffffff') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Farben bitte als #rrggbb'; end if;
    v_skin := jsonb_strip_nulls(jsonb_build_object('id', substr(md5(v_key), 1, 10), 'name', left(coalesce(nullif(btrim(p_reward->>'name'), ''), v_label), 24),
      'base', lower(p_reward->>'base'), 'accent', lower(coalesce(p_reward->>'accent', '#ffffff')), 'pattern', v_pattern, 'image_id', v_img_id));
    v_reward := jsonb_build_object('entitlement_key', v_key, 'kind', 'ball_skin', 'game', 'minigolf', 'label', v_label, 'skin', v_skin);
  else
    v_reward := jsonb_build_object('entitlement_key', v_key, 'kind', 'avatar', 'game', 'global', 'label', v_label, 'image_id', v_img_id);
  end if;
  if v_secret = '' then v_secret := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 12)); end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then raise exception 'Secret-Code muss 8 bis 32 Buchstaben oder Zahlen enthalten'; end if;
  begin
    insert into public.secret_reward_codes(code_hash, code_hint, label, reward, max_redemptions, expires_at, created_by)
    values (extensions.digest(v_secret, 'sha256'), right(v_secret, 4), v_label, v_reward, p_max_redemptions, p_expires_at, v_actor);
  exception when unique_violation then raise exception 'Diesen Secret-Code gibt es schon';
  end;
  insert into public.account_admin_audit(admin_username, target_username, action) values (v_actor, '-', 'Secret-Code erstellt: ' || v_label);
  return jsonb_build_object('secret_code', v_secret, 'label', v_label, 'reward', v_reward);
end $$;

-- Spieler: freigeschaltetes Belohnungs-Profilbild als eigenes Profilbild verwenden
create or replace function public.account_reward_avatar_use(p_username text, p_code text, p_entitlement_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare me public.accounts; e public.account_entitlements; img private.reward_images; v_ver integer; v_avatar text;
begin
  me := public._social_require_account(p_username, p_code);
  select * into e from public.account_entitlements where account_id = me.id and entitlement_key = lower(btrim(coalesce(p_entitlement_key, '')));
  if not found or e.reward->>'kind' <> 'avatar' then raise exception 'Dieses Profilbild ist nicht freigeschaltet'; end if;
  select * into img from private.reward_images where id = (e.reward->>'image_id')::uuid;
  if not found then raise exception 'Bild nicht gefunden'; end if;
  insert into public.account_custom_avatars as c (account_id, image, mime, version, updated_at)
  values (me.id, img.image, img.mime, 1, now())
  on conflict (account_id) do update set image = excluded.image, mime = excluded.mime, version = c.version + 1, updated_at = now()
  returning version into v_ver;
  v_avatar := 'custom:' || me.id::text || ':' || v_ver::text;
  update public.accounts set avatar = v_avatar, avatar_id = null where id = me.id;
  return v_avatar;
end $$;

-- Schnellansicht (Dev-Code statt Admin-Sitzung)
create or replace function public.account_admin_activity(p_admin_username text, p_admin_code text, p_target_username text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts; v_id uuid;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if nullif(btrim(coalesce(p_target_username, '')), '') is null then
    return jsonb_build_object('open_lobbies', private.lobby_open_counts(), 'days', private.activity_days(null, 371), 'heat', private.activity_heat(null, 8), 'heat_weeks', 8);
  end if;
  select id into v_id from public.accounts where username = lower(btrim(p_target_username));
  if v_id is null then raise exception 'Account nicht gefunden'; end if;
  return jsonb_build_object('days', private.activity_days(v_id, 371), 'heat', private.activity_heat(v_id, 8), 'heat_weeks', 8);
end $$;

-- ── Rechte ───────────────────────────────────────────────────────────────────
revoke execute on function private.activity_add(uuid, timestamptz, timestamptz), private.activity_days(uuid, integer),
  private.activity_heat(uuid, integer), private.lobby_archive_put(text, text, text, jsonb, jsonb), private.lobby_members(text, uuid),
  private.lobby_archive_trg(), private.lobby_open_counts() from public;
revoke execute on function public.reward_images_get(uuid[]), public.admin_console_overview(text), public.admin_console_activity(text, text),
  public.admin_console_lobbies(text, text, integer), public.admin_console_lobby(text, text, text),
  public.admin_console_delete_account(text, text, text),
  public.admin_console_create_reward_code(text, text, text, text, jsonb, text, integer, timestamptz, text),
  public.account_reward_avatar_use(text, text, text), public.account_admin_activity(text, text, text) from public;
grant execute on function public.reward_images_get(uuid[]), public.admin_console_overview(text), public.admin_console_activity(text, text),
  public.admin_console_lobbies(text, text, integer), public.admin_console_lobby(text, text, text),
  public.admin_console_delete_account(text, text, text),
  public.admin_console_create_reward_code(text, text, text, text, jsonb, text, integer, timestamptz, text),
  public.account_reward_avatar_use(text, text, text), public.account_admin_activity(text, text, text) to anon, authenticated;
