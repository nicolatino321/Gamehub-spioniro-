-- =============================================================================
-- Migration 2026-11-24, TEIL 1 von 2: Sicherheitsprüfung (SEC-001 … SEC-003)
-- =============================================================================
-- Für die bestehende Datenbank auf dem Raspberry Pi. Fasst zusammen, was sich in
-- supabase/schema/ geändert hat (Quelle der Wahrheit bleiben die Schema-Dateien):
--   • 00_core.sql: Fehlversuch-Bremse private.code_matches, Registrierungs-Bremse,
--     account_login mit einheitlicher Meldung, alle Code-Prüfungen umgestellt
--   • 05/30/40/45/46/50: Code-Prüfungen über private.code_matches
--   • 10_chess.sql: RPCs SECURITY DEFINER, Größenprüfung
--   • 85_sicherheit.sql: Schreib-RPCs für UNO/Turbo Rush (Policies schließt Teil 2)
-- TEIL 1 ergänzt nur (Bremsen, neue RPCs, Schach als SECURITY DEFINER) und bricht
-- nichts: alte und neue Website laufen beide. Reihenfolge:
--   1. Backup (scripts/pi-backup.sh)   2. dieses Skript   3. Website veröffentlichen
--   4. 20261124120100_sicherheit_teil2.sql (schließt die offenen Policies)
-- Idempotent.
-- =============================================================================
begin;


-- ── 1) Fehlversuch- und Registrierungs-Bremse (aus 00_core.sql) ──
-- ── Fehlversuch-Bremse für Konto-Codes (SEC-001) ─────────────────────────────
-- Ein Code hat nur 4 Zeichen (36^4 ≈ 1,7 Mio.). Ohne Bremse ließe er sich über
-- jede RPC mit (username, code) durchprobieren. ALLE Code-Prüfungen laufen
-- deshalb über private.code_matches(hash, code).
--
-- Warum Sequenzen statt einer Zähler-Tabelle: Eine falsche Eingabe endet fast
-- immer mit `raise exception`, und die macht jedes UPDATE in derselben
-- Transaktion rückgängig. nextval()/setval() werden NICHT zurückgerollt – der
-- Zähler überlebt also den Fehler.
--
-- Aufbau: 1024 Sequenzen private.code_fail_0..1023. Der Bucket ergibt sich aus
-- dem bcrypt-Hash (eindeutig je Konto, ändert sich mit jedem neuen Code). Der
-- Sequenzwert kodiert Zeitfenster und Anzahl: fenster * 1e6 + fehlversuche.
-- Grenze: 20 Fehlversuche je 15-Minuten-Fenster, danach wird jede Prüfung für
-- dieses Konto bis zum nächsten Fenster abgelehnt (auch mit richtigem Code,
-- sonst wäre die Sperre wirkungslos). Teilen sich zwei Konten einen Bucket,
-- trifft eine laufende Attacke beide – bewusst in Kauf genommen.
create schema if not exists private;
do $$ begin
  for i in 0..1023 loop
    execute pg_catalog.format('create sequence if not exists private.code_fail_%s as bigint minvalue 0 start with 0', i);
    execute pg_catalog.format('revoke all on sequence private.code_fail_%s from public', i);
  end loop;
end $$;

create or replace function private.code_fail_seq(p_hash text) returns regclass
language sql stable set search_path = '' as $$
  select pg_catalog.format('private.code_fail_%s', pg_catalog.hashtext(p_hash) & 1023)::regclass
$$;

create or replace function private.code_matches(p_hash text, p_code text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  c_limit  constant int := 20;
  v_base   bigint := (pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / 900))::bigint * 1000000;
  v_seq    regclass;
  v_last   bigint;
begin
  if p_hash is null or p_hash = '' then return false; end if;
  v_seq := private.code_fail_seq(p_hash);
  v_last := pg_catalog.pg_sequence_last_value(v_seq);
  if v_last is not null and v_last - v_base >= c_limit then
    raise exception 'Zu viele falsche Codes. Bitte in 15 Minuten erneut versuchen.'
      using errcode = 'P0001', hint = 'too many attempts';
  end if;
  if p_hash = extensions.crypt(coalesce(p_code, ''), p_hash) then return true; end if;
  v_last := pg_catalog.nextval(v_seq);
  if v_last <= v_base then perform pg_catalog.setval(v_seq, v_base + 1); end if;
  return false;
end $$;
revoke all on function private.code_fail_seq(text) from public;
revoke all on function private.code_matches(text, text) from public;

-- ── Bremse für neue Konten (SEC-002) ─────────────────────────────────────────
-- Höchstens 10 neue Konten je Anschluss und Stunde, 60 insgesamt je Stunde.
-- Die IP kommt aus dem Header, den Cloudflare vor api.spioniro.de setzt
-- (cf-connecting-ip, nicht fälschbar). Gespeichert wird nur ein SHA-256-Hash aus
-- IP + Tagesdatum, nach 24 Stunden gelöscht. Scheitert die Registrierung
-- (z. B. Name vergeben), rollt der Eintrag mit zurück und zählt nicht.
create table if not exists private.signup_rate (
  ip_hash    bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists signup_rate_lookup_idx on private.signup_rate (ip_hash, created_at);
revoke all on private.signup_rate from public;

create or replace function private.client_ip() returns text
language plpgsql stable set search_path = '' as $$
declare v_h jsonb;
begin
  begin
    v_h := nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb;
  exception when others then return null;
  end;
  if v_h is null then return null; end if;
  return coalesce(nullif(v_h->>'cf-connecting-ip', ''),
                  nullif(pg_catalog.btrim(pg_catalog.split_part(coalesce(v_h->>'x-forwarded-for', ''), ',', 1)), ''),
                  nullif(v_h->>'x-real-ip', ''));
end $$;

create or replace function private.signup_rate_check() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ip   text := private.client_ip();
  v_hash bytea := '\x00'::bytea;
begin
  delete from private.signup_rate where created_at < pg_catalog.now() - interval '1 day';
  if (select count(*) from private.signup_rate where created_at > pg_catalog.now() - interval '1 hour') >= 60 then
    raise exception 'Gerade werden sehr viele Konten erstellt. Bitte versuche es in einer Stunde erneut.';
  end if;
  if v_ip is not null then
    v_hash := extensions.digest(v_ip || '|' || pg_catalog.to_char(pg_catalog.now() at time zone 'UTC', 'YYYY-MM-DD'), 'sha256');
    if (select count(*) from private.signup_rate r
        where r.ip_hash = v_hash and r.created_at > pg_catalog.now() - interval '1 hour') >= 10 then
      raise exception 'Zu viele neue Konten von diesem Anschluss. Bitte versuche es in einer Stunde erneut.';
    end if;
  end if;
  insert into private.signup_rate(ip_hash) values (v_hash);
end $$;
revoke all on function private.client_ip() from public;
revoke all on function private.signup_rate_check() from public;

-- ── Code-Prüfungen aus 00_core.sql (16) ──
create or replace function account_register(
  p_username text, p_display_name text, p_code text default null
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_user text; v_code text; v_hash text;
begin
  v_user := lower(trim(p_username));
  if v_user is null or length(v_user) < 2 then raise exception 'Benutzername mind. 2 Zeichen'; end if;
  if v_user !~ '^[a-z0-9_-]{2,16}$' then raise exception 'Benutzername darf nur a-z, 0-9, _ und - enthalten'; end if;
  if p_display_name is null or length(trim(p_display_name)) < 2 then raise exception 'Anzeigename mind. 2 Zeichen'; end if;
  if length(trim(p_display_name)) > 20 then raise exception 'Anzeigename max. 20 Zeichen'; end if;
  perform private.signup_rate_check();
  if p_code is not null and length(trim(p_code)) > 0 then
    v_code := upper(trim(p_code));
    if v_code !~ '^[A-Z0-9]{4}$' then raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)'; end if;
  else
    v_code := _account_gen_code();
  end if;
  v_hash := crypt(v_code, gen_salt('bf'));
  insert into accounts (username, display_name, code_hash, balance_cents)
  values (v_user, trim(p_display_name), v_hash, 100000) on conflict (username) do nothing;
  if not found then raise exception 'Benutzername schon vergeben'; end if;
  return v_code;
end$$;

create or replace function account_login(p_username text, p_code text)
returns table (
  user_id uuid, username text, display_name text, avatar text, balance_cents bigint, highscores jsonb,
  role text, last_name_change_at timestamptz, last_code_change_at timestamptz,
  ban_name boolean, ban_name_prev text, ban_leaderboard boolean, ban_reason text
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_user text := lower(trim(p_username)); v_code text := upper(trim(p_code)); v_acc record;
begin
  select * into v_acc from accounts where accounts.username = v_user;
  -- Eine Meldung für beide Fälle und gleiche Laufzeit (Dummy-bcrypt): verrät nicht, ob es den Namen gibt.
  if not found then
    perform crypt(coalesce(v_code, ''), gen_salt('bf'));
    raise exception 'Benutzername oder Code falsch';
  end if;
  if not private.code_matches(v_acc.code_hash, v_code) then
    raise exception 'Benutzername oder Code falsch';
  end if;
  -- Gesperrt: erst nach richtigem Code melden (der Grund geht nur an den Besitzer), Grund steht im DETAIL
  if coalesce(v_acc.locked, false) then
    raise exception 'Account gesperrt' using detail = coalesce(v_acc.ban_reason, '');
  end if;
  update accounts set last_seen_at = now() where accounts.username = v_user;
  -- ban_name: Login klappt bewusst, damit der Spieler seinen Namen ändern kann (Rest ist gesperrt)
  return query select v_acc.id, v_acc.username, v_acc.display_name, nullif(v_acc.avatar, ''),
    coalesce(v_acc.balance_cents, 0)::bigint, coalesce(v_acc.highscores, '{}'::jsonb),
    v_acc.role, v_acc.last_name_change_at, v_acc.last_code_change_at,
    coalesce(v_acc.ban_name, false), v_acc.ban_name_prev, coalesce(v_acc.ban_leaderboard, false), v_acc.ban_reason;
end$$;

create or replace function account_save(p_username text, p_code text, p_patch jsonb)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_a accounts%rowtype;
  v_new_highscores jsonb;
  v_key text; v_new_val bigint; v_cur_val bigint;
begin
  select * into v_a from accounts where username = v_username for update;
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_a.locked, false) then raise exception 'account locked'; end if;
  if v_a.locked_until is not null and v_a.locked_until > now() then raise exception 'account locked'; end if;
  if not private.code_matches(v_a.code_hash, v_code) then raise exception 'wrong code'; end if;
  if coalesce(v_a.ban_name, false) then raise exception 'name ban: Bitte zuerst deinen Namen ändern'; end if;
  v_new_highscores := coalesce(v_a.highscores, '{}'::jsonb);
  if p_patch ? 'highscores' and jsonb_typeof(p_patch->'highscores') = 'object' then
    for v_key in select * from jsonb_object_keys(p_patch->'highscores') loop
      v_new_val := (p_patch->'highscores'->>v_key)::bigint;
      v_cur_val := coalesce((v_new_highscores->>v_key)::bigint, 0);
      if v_new_val > v_cur_val then
        v_new_highscores := jsonb_set(v_new_highscores, ARRAY[v_key], to_jsonb(v_new_val));
      end if;
    end loop;
  end if;
  update accounts set
    balance_cents  = coalesce((p_patch->>'balance_cents')::bigint, balance_cents),
    casino_history = coalesce(p_patch->'casino_history', casino_history),
    casino_bankpot = coalesce((p_patch->>'casino_bankpot')::bigint, casino_bankpot),
    spioniro_words = coalesce(p_patch->'spioniro_words', spioniro_words),
    avatar         = coalesce(nullif(trim(p_patch->>'avatar'), ''), avatar),
    highscores     = v_new_highscores,
    settings       = coalesce(p_patch->'settings', settings),
    last_seen_at   = now()
  where username = v_username;
end$$;

create or replace function account_change_name(p_username text, p_code text, p_new_display text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_a accounts%rowtype;
  v_username text := lower(trim(coalesce(p_username, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_new text := trim(coalesce(p_new_display, ''));
begin
  if length(v_new) < 2 or length(v_new) > 20 then raise exception 'display_name must be 2-20 chars'; end if;
  select * into v_a from accounts where username = v_username for update;
  if not found then raise exception 'account not found'; end if;
  if not private.code_matches(v_a.code_hash, v_code) then raise exception 'wrong code'; end if;
  if coalesce(v_a.ban_name, false) then
    -- Namensbann: keine Wartezeit, aber es muss ein wirklich anderer Name sein (nicht der gebannte,
    -- nicht wieder „Player12345“, nicht derselbe Name mit anderen Ziffern/Zeichen).
    if v_new ~* '^player[0-9]*$'
       or lower(v_new) = lower(v_a.display_name)
       or regexp_replace(lower(v_new), '[^a-zäöüß]', '', 'g') = regexp_replace(lower(coalesce(v_a.ban_name_prev, '')), '[^a-zäöüß]', '', 'g')
       or lower(v_new) = lower(coalesce(v_a.ban_name_prev, '')) then
      raise exception 'Dieser Name ist nicht zulässig – bitte wähle einen anderen Namen.';
    end if;
    update accounts set display_name = v_new, last_name_change_at = now(), ban_name = false, ban_name_prev = null,
      ban_reason = case when coalesce(locked, false) or coalesce(ban_leaderboard, false) then ban_reason else null end
    where username = v_username;
    insert into account_admin_audit (admin_username, target_username, action)
      values ('system', v_username, 'name_ban:erledigt');
  else
    if v_a.last_name_change_at is not null and v_a.last_name_change_at > now() - interval '7 days' then
      raise exception 'name can only be changed every 7 days';
    end if;
    update accounts set display_name = v_new, last_name_change_at = now() where username = v_username;
  end if;
  update casino_scores
  set name = left(v_new, 14)
  where account_verified = true
    and (account_id = v_a.id or account_username = v_a.username);
end$$;

create or replace function account_change_code(p_username text, p_code text, p_new_code text default null)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user text := lower(trim(p_username));
  v_acc record;
  v_now timestamptz := now();
  v_min_age interval := interval '7 days';
  v_new_code text; v_new_hash text;
begin
  select * into v_acc from accounts where username = v_user;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_acc.code_hash is null or not (private.code_matches(v_acc.code_hash, upper(trim(p_code)))) then
    raise exception 'Code falsch';
  end if;
  if v_acc.last_code_change_at is not null and v_acc.last_code_change_at > v_now - v_min_age then
    raise exception 'Code kann erst ab % wieder geändert werden',
      to_char(v_acc.last_code_change_at + v_min_age, 'DD.MM.YYYY');
  end if;
  if p_new_code is not null and length(trim(p_new_code)) > 0 then
    v_new_code := upper(trim(p_new_code));
    if v_new_code !~ '^[A-Z0-9]{4}$' then raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)'; end if;
  else
    v_new_code := _account_gen_code();
  end if;
  v_new_hash := crypt(v_new_code, gen_salt('bf'));
  update accounts set code_hash = v_new_hash, last_code_change_at = v_now where username = v_user;
  return v_new_code;
end$$;

create or replace function account_delete(p_username text, p_code text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_a accounts%rowtype;
  v_username text := lower(trim(coalesce(p_username, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
begin
  select * into v_a from accounts where username = v_username for update;
  if not found then return; end if;
  if not private.code_matches(v_a.code_hash, v_code) then raise exception 'wrong code'; end if;
  delete from accounts where username = v_username;
end$$;

create or replace function account_admin_set_code(
  p_admin_username text, p_admin_code text, p_target_username text, p_new_code text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
  v_code text := upper(trim(p_new_code));
  v_hash text;
begin
  select * into v_admin from accounts where accounts.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if v_code !~ '^[A-Z0-9]{4}$' then raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  v_hash := crypt(v_code, gen_salt('bf'));
  update accounts set code_hash = v_hash, last_code_change_at = now() where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_code');
end$$;

create or replace function account_admin_set_role(
  p_admin_username text, p_admin_code text, p_target_username text, p_role text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_role text := nullif(lower(trim(coalesce(p_role, ''))), '');
  v_target text := lower(trim(p_target_username));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if v_role is not null and v_role not in ('dev','support') then raise exception 'Rolle muss dev, support oder leer sein'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  update accounts set role = v_role where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_role:' || coalesce(v_role, 'none'));
end$$;

create or replace function account_admin_list(p_admin_username text, p_admin_code text)
returns table (username text, display_name text, role text, locked boolean, last_seen_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin record;
begin
  select * into v_admin from accounts a where a.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return query
    select a.username, a.display_name, a.role, coalesce(a.locked, false), a.last_seen_at, a.created_at
    from accounts a
    order by (a.last_seen_at > now() - interval '5 minutes') desc, a.last_seen_at desc;
end$$;

create or replace function account_admin_get(
  p_admin_username text, p_admin_code text, p_target_username text
) returns table (
  username text, display_name text, role text, locked boolean,
  balance_cents bigint, highscores jsonb,
  created_at timestamptz, last_seen_at timestamptz,
  last_name_change_at timestamptz, last_code_change_at timestamptz,
  casino_listed boolean, casino_listed_balance bigint
)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
begin
  select * into v_admin from accounts a where a.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return query
    select a.username, a.display_name, a.role, coalesce(a.locked, false),
           coalesce(a.balance_cents, 0)::bigint, coalesce(a.highscores, '{}'::jsonb),
           a.created_at, a.last_seen_at, a.last_name_change_at, a.last_code_change_at,
           (cs.account_id is not null or cs.account_username is not null) as casino_listed,
           coalesce(cs.balance_cents, 0)::bigint as casino_listed_balance
    from accounts a
    left join casino_scores cs
      on cs.account_verified = true
     and ((cs.account_id is not null and cs.account_id = a.id)
       or (cs.account_id is null and cs.account_username = a.username))
    where a.username = v_target;
end$$;

create or replace function account_admin_set_highscore(
  p_admin_username text, p_admin_code text, p_target_username text,
  p_game text, p_score bigint
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
  v_game text := trim(coalesce(p_game, ''));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if v_game = '' then raise exception 'Spiel fehlt'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  if p_score is null or p_score < 0 then
    update accounts set highscores = coalesce(highscores, '{}'::jsonb) - v_game where username = v_target;
  else
    update accounts
      set highscores = jsonb_set(coalesce(highscores, '{}'::jsonb), array[v_game], to_jsonb(p_score), true)
      where username = v_target;
  end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_highscore:' || v_game);
end$$;

create or replace function account_admin_set_balance(
  p_admin_username text, p_admin_code text, p_target_username text, p_balance bigint
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  if p_balance is null or p_balance < 0 then raise exception 'Ungültiger Betrag'; end if;
  update accounts set balance_cents = p_balance where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'set_balance');
end$$;

create or replace function account_admin_set_casino(
  p_admin_username text, p_admin_code text, p_target_username text, p_action text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_acc record;
  v_target text := lower(trim(p_target_username));
  v_action text := lower(trim(coalesce(p_action, '')));
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  select * into v_acc from accounts where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  if v_action = 'delete' or v_action = 'private' then
    delete from casino_scores
    where account_verified = true and (account_id = v_acc.id or account_username = v_acc.username);
  elsif v_action = 'public' then
    insert into casino_scores (name, balance_cents, role, account_verified, account_id, account_username)
    values (v_acc.display_name, least(coalesce(v_acc.balance_cents, 0), 1000000000000000)::bigint, v_acc.role, true, v_acc.id, v_acc.username)
    on conflict (account_id) where account_id is not null and account_verified = true
    do update set
      name = excluded.name,
      balance_cents = excluded.balance_cents,
      role = excluded.role,
      account_username = excluded.account_username,
      created_at = now();
  else
    raise exception 'Ungültige Aktion';
  end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, 'casino:' || v_action);
end$$;

create or replace function account_admin_set_lock(
  p_admin_username text, p_admin_code text, p_target_username text, p_locked boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin record;
  v_target text := lower(trim(p_target_username));
  v_target_role text;
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  select role into v_target_role from accounts where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  if coalesce(p_locked, false) and v_target_role = 'dev' then
    raise exception 'Dev-Accounts können nicht gesperrt werden';
  end if;
  update accounts set locked = coalesce(p_locked, false) where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin.username, v_target, case when coalesce(p_locked,false) then 'lock' else 'unlock' end);
end$$;

create or replace function admin_set_realtime_overloaded(
  p_admin_username text, p_admin_code text, p_on boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin record;
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (private.code_matches(v_admin.code_hash, upper(trim(p_admin_code)))) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  insert into system_flags (key, value, updated_by, updated_at)
    values ('realtime_overloaded', jsonb_build_object('on', coalesce(p_on, false)), v_admin.username, now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end$$;

create or replace function casino_score_submit_verified(
  p_name text, p_balance bigint, p_username text, p_code text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_acc record; v_name text;
begin
  if p_balance is null or p_balance < 0 or p_balance > 1000000000000000 then raise exception 'Ungültiger Betrag'; end if;
  select * into v_acc from accounts where username = lower(trim(p_username));
  if not found or v_acc.code_hash is null or not (private.code_matches(v_acc.code_hash, upper(trim(p_code)))) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  v_name := left(trim(coalesce(v_acc.display_name, v_acc.username, p_name, '')), 14);
  if length(v_name) < 2 then raise exception 'Name 2-14 Zeichen'; end if;

  update accounts
  set highscores = jsonb_set(
    coalesce(highscores, '{}'::jsonb), '{casino}',
    to_jsonb(greatest(coalesce((highscores->>'casino')::bigint, 0), p_balance)), true
  )
  where id = v_acc.id;

  delete from casino_scores
  where account_verified = true
    and account_id is distinct from v_acc.id
    and account_username = v_acc.username;

  insert into casino_scores (name, balance_cents, role, account_verified, account_id, account_username)
  values (v_name, p_balance, v_acc.role, true, v_acc.id, v_acc.username)
  on conflict (account_id) where account_id is not null and account_verified = true
  do update set
    name = excluded.name,
    balance_cents = greatest(casino_scores.balance_cents, excluded.balance_cents),
    role = excluded.role,
    account_username = excluded.account_username,
    created_at = case
      when excluded.balance_cents > casino_scores.balance_cents then now()
      else casino_scores.created_at
    end;
end$$;

-- ── Code-Prüfungen aus 05_social.sql (1) ──
create or replace function _social_require_account(p_username text, p_code text)
returns accounts
language plpgsql security definer set search_path = public, extensions as $$
declare v_account accounts%rowtype;
begin
  select * into v_account
  from accounts
  where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_account.locked, false) then raise exception 'account locked'; end if;
  if v_account.locked_until is not null and v_account.locked_until > now() then
    raise exception 'account locked';
  end if;
  if v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, upper(trim(coalesce(p_code, '')))) then
    raise exception 'wrong code';
  end if;
  -- Namensbann: Account unbenutzbar, bis der Name geändert ist (account_login/account_change_name gehen weiter)
  if coalesce(v_account.ban_name, false) then raise exception 'name ban: Bitte zuerst deinen Namen ändern'; end if;
  return v_account;
end $$;

-- ── Code-Prüfungen aus 30_turborush_time_trials.sql (1) ──
create or replace function turborush_time_trial_submit(
  p_username text,
  p_code text,
  p_period_type text,
  p_time_ms integer,
  p_ghost jsonb default null
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_account accounts%rowtype;
  v_period text := lower(trim(coalesce(p_period_type, '')));
  v_key text;
  v_seed bigint;
  v_saved boolean := false;
begin
  if v_period not in ('daily', 'three_hour', 'weekly') then raise exception 'invalid period type'; end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then
    raise exception 'invalid time';
  end if;
  if p_ghost is not null and (
       jsonb_typeof(p_ghost) is distinct from 'object'
       or case p_ghost->>'version'
            when '1' then
              jsonb_typeof(p_ghost->'samples') is distinct from 'array'
              or jsonb_array_length(p_ghost->'samples') < 2
              or jsonb_array_length(p_ghost->'samples') > 6000
            when '2' then
              jsonb_typeof(p_ghost->'inputs') is distinct from 'array'
              or jsonb_typeof(p_ghost->'keyframes') is distinct from 'array'
              or jsonb_array_length(p_ghost->'inputs') > 20000
              or jsonb_array_length(p_ghost->'keyframes') < 2
              or jsonb_array_length(p_ghost->'keyframes') > 3000
              or coalesce((p_ghost->>'duration_ms')::integer, 0) < 1000
            else true
          end
       or octet_length(p_ghost::text) > 300000
     ) then
    raise exception 'invalid ghost data';
  end if;

  select * into v_account from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_account.locked, false) then raise exception 'account locked'; end if;
  if v_account.locked_until is not null and v_account.locked_until > now() then
    raise exception 'account locked';
  end if;
  if v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, upper(trim(coalesce(p_code, '')))) then
    raise exception 'wrong code';
  end if;

  v_key := turborush_time_trial_period_key(v_period);
  v_seed := turborush_time_trial_seed(v_period, v_key);

  insert into turborush_time_trial_scores (period_type, period_key, seed, account_id, time_ms, ghost_data)
  values (v_period, v_key, v_seed, v_account.id, p_time_ms, p_ghost)
  on conflict (period_type, period_key, account_id) do update
    set time_ms = excluded.time_ms,
        seed = excluded.seed,
        ghost_data = excluded.ghost_data,
        updated_at = now()
    where excluded.seed <> turborush_time_trial_scores.seed
       or excluded.time_ms < turborush_time_trial_scores.time_ms
       or (
         excluded.time_ms = turborush_time_trial_scores.time_ms
         and turborush_time_trial_scores.ghost_data is null
         and excluded.ghost_data is not null
       );
  v_saved := found;

  return query
    select v_saved, s.time_ms
    from turborush_time_trial_scores s
    where s.period_type = v_period
      and s.period_key = v_key
      and s.account_id = v_account.id;
end;
$$;

-- ── Code-Prüfungen aus 40_admin_console_and_tournaments.sql (3) ──
create or replace function public.admin_console_setup_key(
  p_admin_username text, p_admin_code text, p_new_key text
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_admin public.accounts%rowtype;
begin
  if pg_catalog.length(coalesce(p_new_key, '')) < 12 or pg_catalog.length(p_new_key) > 128 then
    raise exception 'Admin-Schlüssel muss 12 bis 128 Zeichen lang sein';
  end if;
  if exists (select 1 from public.admin_console_config where id = 1) then
    raise exception 'Admin-Schlüssel ist bereits eingerichtet';
  end if;
  select * into v_admin from public.accounts
    where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found or v_admin.role is distinct from 'dev'
     or v_admin.code_hash is null
     or not private.code_matches(v_admin.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, '')))) then
    raise exception 'Keine Berechtigung';
  end if;
  insert into public.admin_console_config(id, key_hash, updated_by)
  values (1, extensions.crypt(p_new_key, extensions.gen_salt('bf', 12)), v_admin.username);
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_admin.username, v_admin.username, 'admin_console:setup_key');
end;
$$;

create or replace function public.admin_console_login(
  p_admin_username text, p_admin_code text, p_key text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.accounts%rowtype;
  v_cfg public.admin_console_config%rowtype;
  v_token text;
begin
  select * into v_cfg from public.admin_console_config where id = 1 for update;
  if not found then return pg_catalog.jsonb_build_object('ok', false, 'setup_required', true, 'message', 'Admin-Schlüssel zuerst einrichten'); end if;
  if v_cfg.locked_until is not null and v_cfg.locked_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Zu viele Versuche. Bitte später erneut versuchen.');
  end if;
  select * into v_admin from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_admin_username, '')));
  if not found or v_admin.role is distinct from 'dev' or coalesce(v_admin.locked, false)
     or v_admin.code_hash is null
     or not private.code_matches(v_admin.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_admin_code, ''))))
     or v_cfg.key_hash <> extensions.crypt(coalesce(p_key, ''), v_cfg.key_hash) then
    update public.admin_console_config
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then pg_catalog.now() + interval '10 minutes' else null end
    where id = 1;
    return pg_catalog.jsonb_build_object('ok', false, 'message', 'Anmeldung fehlgeschlagen');
  end if;
  update public.admin_console_config set failed_attempts = 0, locked_until = null where id = 1;
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_console_sessions(token_hash, admin_username, expires_at)
  values (extensions.digest(v_token, 'sha256'), v_admin.username, pg_catalog.now() + interval '30 minutes');
  return pg_catalog.jsonb_build_object('ok', true, 'token', v_token, 'expires_in', 1800);
end;
$$;

create or replace function public.turborush_tournament_submit(
  p_username text, p_code text, p_tournament_id uuid, p_time_ms integer, p_ghost jsonb default null
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = '' as $$
declare v_account public.accounts%rowtype; v_t public.turborush_tournaments%rowtype; v_saved boolean := false;
begin
  select * into v_t from public.turborush_tournaments where id = p_tournament_id;
  if not found or v_t.status in ('resolved','cancelled') or pg_catalog.now() < v_t.starts_at or pg_catalog.now() >= v_t.ends_at then
    raise exception 'Turnier ist nicht aktiv';
  end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then raise exception 'Ungültige Zeit'; end if;
  if p_ghost is not null and (pg_catalog.jsonb_typeof(p_ghost) is distinct from 'object' or pg_catalog.octet_length(p_ghost::text) > 300000) then
    raise exception 'Ungültige Ghost-Daten';
  end if;
  select * into v_account from public.accounts where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));
  if not found or coalesce(v_account.locked, false) or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  insert into public.turborush_tournament_scores(tournament_id, account_id, time_ms, ghost_data)
  values (p_tournament_id, v_account.id, p_time_ms, p_ghost)
  on conflict (tournament_id, account_id) do update set
    time_ms = excluded.time_ms, ghost_data = excluded.ghost_data, updated_at = pg_catalog.now()
  where excluded.time_ms < public.turborush_tournament_scores.time_ms
     or (excluded.time_ms = public.turborush_tournament_scores.time_ms
       and public.turborush_tournament_scores.ghost_data is null and excluded.ghost_data is not null);
  v_saved := found;
  return query select v_saved, s.time_ms from public.turborush_tournament_scores s
    where s.tournament_id = p_tournament_id and s.account_id = v_account.id;
end;
$$;

-- ── Code-Prüfungen aus 45_secret_reward_codes.sql (2) ──
create or replace function public.account_secret_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'entitlement_key', e.entitlement_key,
        'label', e.label,
        'reward', e.reward,
        'unlocked_at', e.unlocked_at
      )
      order by e.unlocked_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.account_entitlements e
  where e.account_id = v_account.id;

  return v_result;
end;
$$;

create or replace function public.account_redeem_secret_code(
  p_username text,
  p_code text,
  p_secret_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_offer public.secret_reward_codes%rowtype;
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_secret_code, ''))),
    '[^A-Z0-9]',
    '',
    'g'
  );
  v_key text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  select * into v_offer
  from public.secret_reward_codes
  where code_hash = extensions.digest(v_secret, 'sha256')
  for update;

  if not found
     or not v_offer.active
     or v_offer.starts_at > pg_catalog.now()
     or (v_offer.expires_at is not null and v_offer.expires_at <= pg_catalog.now()) then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  if exists (
    select 1 from public.secret_code_redemptions r
    where r.code_id = v_offer.id and r.account_id = v_account.id
  ) then
    raise exception 'Secret-Code wurde mit diesem Konto bereits eingelöst';
  end if;
  if v_offer.redemption_count >= v_offer.max_redemptions then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  v_key := pg_catalog.lower(pg_catalog.btrim(v_offer.reward->>'entitlement_key'));
  if v_key is null or v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Belohnung ist falsch eingerichtet';
  end if;
  if exists (
    select 1 from public.account_entitlements e
    where e.account_id = v_account.id and e.entitlement_key = v_key
  ) then
    raise exception 'Dieses Extra ist bereits freigeschaltet';
  end if;

  insert into public.secret_code_redemptions(code_id, account_id)
  values (v_offer.id, v_account.id);

  insert into public.account_entitlements(
    account_id, entitlement_key, label, reward, source_code_id
  ) values (
    v_account.id, v_key, v_offer.label, v_offer.reward, v_offer.id
  );

  update public.secret_reward_codes
  set redemption_count = redemption_count + 1
  where id = v_offer.id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'entitlement_key', v_key,
    'label', v_offer.label,
    'reward', v_offer.reward
  );
end;
$$;

-- ── Code-Prüfungen aus 46_private_secret_backgrounds.sql (3) ──
create or replace function public.account_secret_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'entitlement_key', e.entitlement_key,
        'label', e.label,
        'reward', (e.reward - 'asset_path' - 'asset_url')
          || pg_catalog.jsonb_build_object('has_asset', nullif(e.reward->>'asset_path', '') is not null),
        'unlocked_at', e.unlocked_at
      )
      order by e.unlocked_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.account_entitlements e
  where e.account_id = v_account.id;

  return v_result;
end;
$$;

create or replace function public.account_redeem_secret_code(
  p_username text,
  p_code text,
  p_secret_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_offer public.secret_reward_codes%rowtype;
  v_secret text := pg_catalog.regexp_replace(
    pg_catalog.upper(pg_catalog.btrim(coalesce(p_secret_code, ''))),
    '[^A-Z0-9]', '', 'g'
  );
  v_key text;
  v_safe_reward jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;
  if char_length(v_secret) < 8 or char_length(v_secret) > 32 then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;

  select * into v_offer
  from public.secret_reward_codes
  where code_hash = extensions.digest(v_secret, 'sha256')
  for update;

  if not found
     or not v_offer.active
     or v_offer.starts_at > pg_catalog.now()
     or (v_offer.expires_at is not null and v_offer.expires_at <= pg_catalog.now())
     or v_offer.redemption_count >= v_offer.max_redemptions then
    raise exception 'Secret-Code ungültig oder nicht mehr aktiv';
  end if;
  if exists (
    select 1 from public.secret_code_redemptions r
    where r.code_id = v_offer.id and r.account_id = v_account.id
  ) then
    raise exception 'Secret-Code wurde mit diesem Konto bereits eingelöst';
  end if;

  v_key := pg_catalog.lower(pg_catalog.btrim(v_offer.reward->>'entitlement_key'));
  if v_key is null or v_key !~ '^[a-z0-9][a-z0-9._-]{2,79}$' then
    raise exception 'Belohnung ist falsch eingerichtet';
  end if;
  if exists (
    select 1 from public.account_entitlements e
    where e.account_id = v_account.id and e.entitlement_key = v_key
  ) then
    raise exception 'Dieses Extra ist bereits freigeschaltet';
  end if;

  insert into public.secret_code_redemptions(code_id, account_id)
  values (v_offer.id, v_account.id);
  insert into public.account_entitlements(account_id, entitlement_key, label, reward, source_code_id)
  values (v_account.id, v_key, v_offer.label, v_offer.reward, v_offer.id);
  update public.secret_reward_codes
  set redemption_count = redemption_count + 1
  where id = v_offer.id;

  v_safe_reward := (v_offer.reward - 'asset_path' - 'asset_url')
    || pg_catalog.jsonb_build_object('has_asset', nullif(v_offer.reward->>'asset_path', '') is not null);
  return pg_catalog.jsonb_build_object(
    'ok', true,
    'entitlement_key', v_key,
    'label', v_offer.label,
    'reward', v_safe_reward
  );
end;
$$;

create or replace function public.account_secret_asset_access(
  p_username text,
  p_code text,
  p_entitlement_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_key text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_entitlement_key, '')));
  v_path text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then raise exception 'Account gesperrt'; end if;

  select e.reward->>'asset_path' into v_path
  from public.account_entitlements e
  where e.account_id = v_account.id
    and e.entitlement_key = v_key
    and e.reward->>'kind' in ('background','image_background','image_skin');

  if v_path is null or v_path !~ '^secret/[0-9a-f-]{36}\.(png|jpg|webp)$' then
    raise exception 'Privater Hintergrund nicht verfügbar';
  end if;
  return pg_catalog.jsonb_build_object('bucket', 'secret-rewards', 'path', v_path);
end;
$$;

-- ── Code-Prüfungen aus 50_account_rewards.sql (3) ──
create or replace function public.account_pending_rewards(p_username text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id,
        'title', r.title,
        'description', r.description,
        'has_code', r.reward_code is not null,
        'has_url', r.reward_url is not null,
        'confirmation_count', r.confirmation_count,
        'created_at', r.created_at
      ) order by r.created_at desc
    ),
    '[]'::jsonb
  ) into v_result
  from public.account_rewards r
  where r.account_id = v_account.id
    and r.confirmation_count < 2;

  return v_result;
end;
$$;

create or replace function public.account_reveal_reward(
  p_username text,
  p_code text,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_reward_code text;
  v_reward_url text;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  select r.reward_code, r.reward_url
  into v_reward_code, v_reward_url
  from public.account_rewards r
  where r.id = p_reward_id
    and r.account_id = v_account.id
    and r.confirmation_count < 2;

  if not found then
    raise exception 'Belohnung nicht gefunden oder bereits bestätigt';
  end if;

  return pg_catalog.jsonb_build_object(
    'reward_code', v_reward_code,
    'reward_url', v_reward_url
  );
end;
$$;

create or replace function public.account_confirm_reward(
  p_username text,
  p_code text,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts%rowtype;
  v_count smallint;
begin
  select * into v_account
  from public.accounts
  where username = pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));

  if not found
     or v_account.code_hash is null
     or not private.code_matches(v_account.code_hash, pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))) then
    raise exception 'Anmeldung ungültig';
  end if;
  if coalesce(v_account.locked, false) then
    raise exception 'Account gesperrt';
  end if;

  update public.account_rewards
  set confirmation_count = least(2, confirmation_count + 1),
      first_confirmed_at = case
        when confirmation_count = 0 then pg_catalog.now()
        else first_confirmed_at
      end,
      redeemed_at = case
        when confirmation_count + 1 >= 2 then pg_catalog.now()
        else redeemed_at
      end
  where id = p_reward_id
    and account_id = v_account.id
    and confirmation_count < 2
  returning confirmation_count into v_count;

  if not found then
    raise exception 'Belohnung nicht gefunden oder bereits bestätigt';
  end if;

  return pg_catalog.jsonb_build_object(
    'confirmation_count', v_count,
    'done', v_count >= 2
  );
end;
$$;

-- ── Schach (10_chess.sql): SECURITY DEFINER + Größenprüfung ──
create or replace function chess_create_room(
  p_player_id text, p_player_name text, p_state jsonb, p_is_public boolean default true
) returns table(room_id uuid, room_code text) as $$
declare
  v_code text := chess_gen_code();
  v_id   uuid;
  v_state jsonb;
  v_now  bigint := extract(epoch from now())::bigint;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 262144 then
    raise exception 'Ungültiger Spielstand';
  end if;
  v_state := p_state
    || jsonb_build_object(
         'phase', 'waiting',
         'players', jsonb_build_array(
            jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                               'color', 'w', 'seat', 0, 'lastSeen', v_now)
         )
       );
  insert into chess_rooms(code, is_public, state, version)
  values (v_code, coalesce(p_is_public, true), v_state, 1)
  returning id into v_id;
  return query select v_id, v_code;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function chess_join_room(
  p_code text, p_player_id text, p_player_name text
) returns table(room_id uuid) as $$
declare
  v_room   chess_rooms;
  v_state  jsonb;
  v_players jsonb;
  v_count  int;
  v_now    bigint := extract(epoch from now())::bigint;
  v_exists boolean;
begin
  select * into v_room from chess_rooms r where r.code = upper(p_code) limit 1;
  if v_room.id is null then raise exception 'Lobby nicht gefunden'; end if;
  v_state := v_room.state;
  v_players := coalesce(v_state->'players', '[]'::jsonb);
  v_count := jsonb_array_length(v_players);
  select exists(select 1 from jsonb_array_elements(v_players) e where e->>'id' = p_player_id) into v_exists;
  if v_exists then
    v_players := (select jsonb_agg(case when e->>'id' = p_player_id
             then e || jsonb_build_object('lastSeen', v_now) else e end)
      from jsonb_array_elements(v_players) e);
    v_state := jsonb_set(v_state, '{players}', v_players);
    update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
    return query select v_room.id; return;
  end if;
  if v_count >= 2 then raise exception 'Lobby ist voll'; end if;
  v_players := v_players || jsonb_build_array(
     jsonb_build_object('id', p_player_id, 'name', left(p_player_name, 14),
                        'color', 'b', 'seat', 1, 'lastSeen', v_now));
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"ready"');
  update chess_rooms set state = v_state, version = version + 1 where id = v_room.id;
  return query select v_room.id;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function chess_set_state(
  p_room_id uuid, p_player_id text, p_expected_version int, p_new_state jsonb
) returns int as $$
declare
  v_room chess_rooms; v_new int; v_is_member boolean;
begin
  if p_new_state is null or jsonb_typeof(p_new_state) <> 'object' or octet_length(p_new_state::text) > 262144 then
    raise exception 'Ungültiger Spielstand';
  end if;
  select * into v_room from chess_rooms where id = p_room_id for update;
  if v_room.id is null then raise exception 'Raum existiert nicht'; end if;
  select exists(select 1 from jsonb_array_elements(coalesce(v_room.state->'players','[]'::jsonb)) e
    where e->>'id' = p_player_id) into v_is_member;
  if not v_is_member then raise exception 'Kein Mitglied dieses Raums'; end if;
  if v_room.version <> p_expected_version then
    raise exception 'version mismatch (have %, expected %)', v_room.version, p_expected_version;
  end if;
  v_new := v_room.version + 1;
  update chess_rooms set state = p_new_state, version = v_new where id = p_room_id;
  return v_new;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function chess_heartbeat(p_room_id uuid, p_player_id text) returns void as $$
declare
  v_room chess_rooms; v_players jsonb; v_now bigint := extract(epoch from now())::bigint;
begin
  select * into v_room from chess_rooms where id = p_room_id;
  if v_room.id is null then return; end if;
  v_players := (select jsonb_agg(case when e->>'id' = p_player_id
           then e || jsonb_build_object('lastSeen', v_now) else e end)
    from jsonb_array_elements(coalesce(v_room.state->'players','[]'::jsonb)) e);
  if v_players is null then return; end if;
  update chess_rooms set state = jsonb_set(v_room.state, '{players}', v_players) where id = p_room_id;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function chess_leave_room(p_room_id uuid, p_player_id text) returns void as $$
declare
  v_room chess_rooms; v_players jsonb; v_state jsonb;
begin
  select * into v_room from chess_rooms where id = p_room_id;
  if v_room.id is null then return; end if;
  v_state := v_room.state;
  v_players := (select jsonb_agg(case when e->>'id' = p_player_id
           then e || jsonb_build_object('left', true) else e end)
    from jsonb_array_elements(coalesce(v_state->'players','[]'::jsonb)) e);
  if v_players is null then delete from chess_rooms where id = p_room_id; return; end if;
  if not exists (select 1 from jsonb_array_elements(v_players) e
                 where (e->>'left') is distinct from 'true') then
    delete from chess_rooms where id = p_room_id; return;
  end if;
  v_state := jsonb_set(v_state, '{players}', v_players);
  v_state := jsonb_set(v_state, '{phase}', '"left"');
  update chess_rooms set state = v_state, version = version + 1 where id = p_room_id;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function chess_list_public()
returns table(code text, name text, seats_used int, created_at timestamptz) as $$
  select r.code,
         coalesce((r.state->'players'->0->>'name'), '—') as name,
         jsonb_array_length(coalesce(r.state->'players','[]'::jsonb)) as seats_used,
         r.created_at
  from chess_rooms r
  where r.is_public = true
    and r.state->>'phase' = 'waiting'
    and jsonb_array_length(coalesce(r.state->'players','[]'::jsonb)) = 1
    and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0)
        > extract(epoch from now())::bigint - 30
  order by r.created_at desc limit 30;
$$ language sql stable security definer set search_path = public;

create or replace function chess_cleanup_abandoned() returns void as $$
declare v_now bigint := extract(epoch from now())::bigint;
begin
  delete from chess_rooms where created_at < now() - interval '6 hours';
  delete from chess_rooms r where r.state->>'phase' = 'waiting'
     and coalesce((r.state->'players'->0->>'lastSeen')::bigint, 0) < v_now - 60;
  delete from chess_rooms r where r.state->>'phase' = 'left';
  delete from chess_rooms r where r.created_at < now() - interval '2 minutes'
     and not exists (select 1 from jsonb_array_elements(coalesce(r.state->'players','[]'::jsonb)) e
       where coalesce((e->>'lastSeen')::bigint, 0) > v_now - 120);
end;
$$ language plpgsql security definer set search_path = public;
alter function chess_gen_code() security definer set search_path = public;

-- ── 85_sicherheit.sql (Abschnitte 2–5: neue RPCs) ──
-- ── 2) Gemeinsame Prüfungen ──────────────────────────────────────────────────
create or replace function private.room_code_ok(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_code ~ '^[A-Z0-9]{4,8}$', false)
$$;

create or replace function private.room_state_ok(p_state jsonb, p_max int) returns boolean
language sql immutable set search_path = '' as $$
  select p_state is not null
     and pg_catalog.jsonb_typeof(p_state) = 'object'
     and pg_catalog.octet_length(p_state::text) <= p_max
$$;

create or replace function private.state_has_player(p_state jsonb, p_player_id text) returns boolean
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p_state->'players') = 'array'
     and exists (select 1 from pg_catalog.jsonb_array_elements(p_state->'players') e where e->>'id' = p_player_id)
$$;

revoke all on function private.room_code_ok(text) from public;
revoke all on function private.room_state_ok(jsonb, int) from public;
revoke all on function private.state_has_player(jsonb, text) from public;

-- ── 3) UNO (Color Clash) ─────────────────────────────────────────────────────
create or replace function public.uno_room_create(p_code text, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 262144) then raise exception 'Ungültiger Spielstand'; end if;
  -- insert statt upsert: nie einen bestehenden Raum überschreiben
  insert into public.uno_rooms(code, state, updated_at) values (p_code, p_state, pg_catalog.now());
end $$;

create or replace function public.uno_room_save(p_code text, p_state jsonb)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz;
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 262144) then raise exception 'Ungültiger Spielstand'; end if;
  update public.uno_rooms set state = p_state, updated_at = pg_catalog.clock_timestamp()
  where code = p_code returning updated_at into v_at;
  if v_at is null then raise exception 'Lobby nicht gefunden'; end if;
  return v_at;
end $$;

create or replace function public.uno_room_seen(p_code text, p_player_id text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) or coalesce(pg_catalog.length(p_player_id), 0) not between 1 and 80 then return; end if;
  if not exists (select 1 from public.uno_rooms r where r.code = p_code) then return; end if;
  insert into public.uno_room_members(code, player_id, name, last_seen)
  values (p_code, p_player_id, pg_catalog.left(coalesce(p_name, ''), 18), pg_catalog.now())
  on conflict (code, player_id) do update set name = excluded.name, last_seen = excluded.last_seen;
end $$;

-- Ersetzt die alte Archiv-Fassung: Mitglied austragen. Vor dem Start wird der
-- Spieler auch aus der Lobby-Liste entfernt; ein laufendes Spiel bleibt
-- unangetastet (Zugreihenfolge), dort markieren die Clients „getrennt“.
-- Leere Räume werden gelöscht.
create or replace function public.uno_leave_room(p_code text, p_player_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_state jsonb; v_players jsonb;
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.uno_room_members where code = p_code and player_id = p_player_id;
  select state into v_state from public.uno_rooms where code = p_code for update;
  if not found then return; end if;
  if coalesce((v_state->'lobby'->>'started')::boolean, false) then
    if not exists (select 1 from public.uno_room_members m where m.code = p_code) then
      delete from public.uno_rooms where code = p_code;
    end if;
    return;
  end if;
  if pg_catalog.jsonb_typeof(v_state->'players') = 'array' then
    select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_players
    from pg_catalog.jsonb_array_elements(v_state->'players') e where e->>'id' is distinct from p_player_id;
    if pg_catalog.jsonb_array_length(v_players) = 0
       or not exists (select 1 from pg_catalog.jsonb_array_elements(v_players) e where coalesce((e->>'isBot')::boolean, false) = false) then
      delete from public.uno_rooms where code = p_code;
      return;
    end if;
    update public.uno_rooms set state = pg_catalog.jsonb_set(v_state, '{players}', v_players), updated_at = pg_catalog.clock_timestamp()
    where code = p_code;
  end if;
end $$;

-- ── 4) Turbo Rush ────────────────────────────────────────────────────────────
create or replace function public.race_lobby_create(p_code text, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 65536) then raise exception 'Ungültiger Lobby-Zustand'; end if;
  insert into public.race_lobbies(code, state) values (p_code, p_state);
end $$;

-- Optimistic Concurrency wie bisher im Client: nur schreiben, wenn updated_at
-- noch dem gelesenen Stand entspricht. Keine Zeile zurück = jemand war schneller.
create or replace function public.race_lobby_update(p_code text, p_state jsonb, p_expected timestamptz)
returns table(state jsonb, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 65536) then raise exception 'Ungültiger Lobby-Zustand'; end if;
  return query
    with u as (
      update public.race_lobbies r set state = p_state, updated_at = pg_catalog.clock_timestamp()
      where r.code = p_code and r.updated_at = p_expected
      returning r.state as s, r.updated_at as t
    )
    select u.s, u.t from u;
end $$;

create or replace function public.race_lobby_delete_if_empty(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.race_lobbies r
  where r.code = p_code
    and (pg_catalog.jsonb_typeof(r.state->'players') is distinct from 'array'
         or pg_catalog.jsonb_array_length(r.state->'players') = 0);
end $$;

create or replace function public.race_position_upsert(
  p_code text, p_player_id text, p_x double precision, p_z double precision, p_yaw double precision,
  p_speed double precision, p_lap integer, p_finished boolean, p_finish_time double precision
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  -- nur Mitglieder der Lobby; Zahlen müssen endlich und plausibel sein
  if not exists (select 1 from public.race_lobbies r where r.code = p_code and private.state_has_player(r.state, p_player_id)) then return; end if;
  if p_x is null or p_z is null or pg_catalog.abs(p_x) > 1e6 or pg_catalog.abs(p_z) > 1e6
     or p_x = 'NaN' or p_z = 'NaN' or coalesce(p_lap, 1) not between 0 and 100 then return; end if;
  insert into public.race_positions(lobby_code, player_id, x, z, yaw, speed, lap, finished, finish_time, last_seen)
  values (p_code, p_player_id, p_x, p_z, coalesce(p_yaw, 0), coalesce(p_speed, 0), coalesce(p_lap, 1),
          coalesce(p_finished, false), p_finish_time, pg_catalog.now())
  on conflict (lobby_code, player_id) do update set
    x = excluded.x, z = excluded.z, yaw = excluded.yaw, speed = excluded.speed, lap = excluded.lap,
    finished = excluded.finished, finish_time = excluded.finish_time, last_seen = excluded.last_seen;
end $$;

-- p_player_id null = alle Positionen der Lobby (Host setzt nach dem Rennen zurück)
create or replace function public.race_position_delete(p_code text, p_player_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.race_positions
  where lobby_code = p_code and (p_player_id is null or player_id = p_player_id);
end $$;

-- ── 5) Rechte ────────────────────────────────────────────────────────────────
revoke all on function public.uno_room_create(text, jsonb) from public;
revoke all on function public.uno_room_save(text, jsonb) from public;
revoke all on function public.uno_room_seen(text, text, text) from public;
revoke all on function public.uno_leave_room(text, text) from public;
revoke all on function public.race_lobby_create(text, jsonb) from public;
revoke all on function public.race_lobby_update(text, jsonb, timestamptz) from public;
revoke all on function public.race_lobby_delete_if_empty(text) from public;
revoke all on function public.race_position_upsert(text, text, double precision, double precision, double precision, double precision, integer, boolean, double precision) from public;
revoke all on function public.race_position_delete(text, text) from public;

grant execute on function public.uno_room_create(text, jsonb) to anon, authenticated;
grant execute on function public.uno_room_save(text, jsonb) to anon, authenticated;
grant execute on function public.uno_room_seen(text, text, text) to anon, authenticated;
grant execute on function public.uno_leave_room(text, text) to anon, authenticated;
grant execute on function public.race_lobby_create(text, jsonb) to anon, authenticated;
grant execute on function public.race_lobby_update(text, jsonb, timestamptz) to anon, authenticated;
grant execute on function public.race_lobby_delete_if_empty(text) to anon, authenticated;
grant execute on function public.race_position_upsert(text, text, double precision, double precision, double precision, double precision, integer, boolean, double precision) to anon, authenticated;
grant execute on function public.race_position_delete(text, text) to anon, authenticated;

commit;
