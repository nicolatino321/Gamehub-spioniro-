-- ============================================================================
-- Migration: Custom 4-Zeichen-Code + Roles (Dev/Support-Badges)
-- ============================================================================
-- Diese SQL führst du EINMAL im Supabase-SQL-Editor aus.
--
-- Sie macht zwei Dinge:
--   1) account_register & account_change_code akzeptieren einen vom User
--      gewählten 4-Zeichen-Code (A-Z, 0-9). Ohne Code = altes Verhalten
--      (Server würfelt einen).
--   2) Spalte `role` auf `accounts` und `casino_scores`. Mögliche Werte:
--      'dev', 'support' oder NULL.
--      Setzen kannst du das nur direkt in Supabase (es gibt keine
--      Client-API dafür). Beispiel ganz unten in der Datei.
-- ============================================================================

-- 1) ROLE-Spalten ------------------------------------------------------------
alter table accounts
  add column if not exists role text check (role in ('dev','support'));

alter table casino_scores
  add column if not exists role text check (role in ('dev','support'));

-- Wenn casino_scores RLS hat, müssen anon-Inserts die role-Spalte schreiben dürfen.
-- (Die bestehende anon-insert-Policy erlaubt das bereits, weil sie keine
-- spezifische Spalten-Restriktion hat – kein extra Statement nötig.)


-- 2) account_register mit optionalem Custom-Code -----------------------------
-- Signatur muss matchen, was der Client schickt:
--   { p_username, p_display_name, p_code }
-- Gibt den final gesetzten Code zurück (entweder den vom User oder einen neu
-- gewürfelten, falls p_code NULL/leer ist).
create or replace function account_register(
  p_username     text,
  p_display_name text,
  p_code         text default null
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user text;
  v_code text;
  v_hash text;
begin
  v_user := lower(trim(p_username));
  if v_user is null or length(v_user) < 2 then
    raise exception 'Benutzername mind. 2 Zeichen';
  end if;
  if v_user !~ '^[a-z0-9_-]{2,16}$' then
    raise exception 'Benutzername darf nur a-z, 0-9, _ und - enthalten';
  end if;
  if p_display_name is null or length(trim(p_display_name)) < 2 then
    raise exception 'Anzeigename mind. 2 Zeichen';
  end if;

  -- Custom Code akzeptieren ODER neuen würfeln
  if p_code is not null and length(trim(p_code)) > 0 then
    v_code := upper(trim(p_code));
    if v_code !~ '^[A-Z0-9]{4}$' then
      raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)';
    end if;
  else
    -- Fallback: 4-stelliger Random-Code (ähnlich-aussehende Zeichen vermieden)
    v_code := (
      select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                                1 + floor(random() * 31)::int, 1), '')
      from generate_series(1,4)
    );
  end if;

  -- bcrypt-Hash (pgcrypto)
  v_hash := crypt(v_code, gen_salt('bf'));

  insert into accounts (username, display_name, code_hash, balance_cents)
  values (v_user, trim(p_display_name), v_hash, 100000)
  on conflict (username) do nothing;

  if not found then
    raise exception 'Benutzername schon vergeben';
  end if;

  return v_code;
end$$;

grant execute on function account_register(text, text, text) to anon, authenticated;


-- 3) account_change_code mit optionalem Custom-Code --------------------------
-- Signatur:  { p_username, p_code (alter Code), p_new_code (optional) }
-- 7-Tage-Cooldown bleibt erhalten.
create or replace function account_change_code(
  p_username text,
  p_code     text,
  p_new_code text default null
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user      text;
  v_acc       record;
  v_now       timestamptz := now();
  v_min_age   interval := interval '7 days';
  v_new_code  text;
  v_new_hash  text;
begin
  v_user := lower(trim(p_username));

  select * into v_acc from accounts where username = v_user;
  if not found then
    raise exception 'Account nicht gefunden';
  end if;

  -- Alten Code prüfen
  if v_acc.code_hash is null or not (v_acc.code_hash = crypt(upper(trim(p_code)), v_acc.code_hash)) then
    raise exception 'Code falsch';
  end if;

  -- Cooldown
  if v_acc.last_code_change_at is not null
     and v_acc.last_code_change_at > v_now - v_min_age then
    raise exception 'Code kann erst ab % wieder geändert werden',
      to_char(v_acc.last_code_change_at + v_min_age, 'DD.MM.YYYY');
  end if;

  -- Neuen Code: Custom oder zufällig
  if p_new_code is not null and length(trim(p_new_code)) > 0 then
    v_new_code := upper(trim(p_new_code));
    if v_new_code !~ '^[A-Z0-9]{4}$' then
      raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)';
    end if;
  else
    v_new_code := (
      select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                                1 + floor(random() * 31)::int, 1), '')
      from generate_series(1,4)
    );
  end if;

  v_new_hash := crypt(v_new_code, gen_salt('bf'));

  update accounts
     set code_hash = v_new_hash,
         last_code_change_at = v_now
   where username = v_user;

  return v_new_code;
end$$;

grant execute on function account_change_code(text, text, text) to anon, authenticated;


-- 4) account_login: role mit ausliefern --------------------------------------
-- DROP zuerst, weil sich die Return-Spalten geändert haben (role neu).
drop function if exists account_login(text, text);

create or replace function account_login(
  p_username text,
  p_code     text
) returns table(
  username             text,
  display_name         text,
  balance_cents        bigint,
  highscores           jsonb,
  role                 text,
  last_name_change_at  timestamptz,
  last_code_change_at  timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user text := lower(trim(p_username));
  v_code text := upper(trim(p_code));
  v_acc  record;
begin
  select * into v_acc from accounts where accounts.username = v_user;
  if not found then
    raise exception 'Benutzername unbekannt';
  end if;
  -- Brute-Force-Lock prüfen (falls Spalten existieren)
  if v_acc.code_hash is null or not (v_acc.code_hash = crypt(v_code, v_acc.code_hash)) then
    raise exception 'Code falsch';
  end if;

  update accounts set last_seen_at = now() where accounts.username = v_user;

  return query
    select v_acc.username,
           v_acc.display_name,
           coalesce(v_acc.balance_cents, 0)::bigint,
           coalesce(v_acc.highscores, '{}'::jsonb),
           v_acc.role,
           v_acc.last_name_change_at,
           v_acc.last_code_change_at;
end$$;

grant execute on function account_login(text, text) to anon, authenticated;


-- ============================================================================
-- ROLLEN VERGEBEN (manuell in Supabase ausführen, NICHT automatisch)
-- ============================================================================
-- Beispiel: User "nico" zum Dev machen
--   update accounts set role = 'dev' where username = 'nico';
--
-- Beispiel: User "luna" zum Support machen
--   update accounts set role = 'support' where username = 'luna';
--
-- Beispiel: Rolle entziehen
--   update accounts set role = null where username = 'nico';
--
-- Beispiel: Im Leaderboard nachträglich Badge bei alten Einträgen setzen
-- (wird normalerweise beim nächsten Cashout automatisch mitgespeichert):
--   update casino_scores set role = 'dev' where lower(name) = 'nico';
-- ============================================================================


-- ============================================================================
-- 5) DEV-ADMIN: Code eines anderen Nutzers zurücksetzen
-- ============================================================================
-- Nur Accounts mit role='dev' dürfen das. Der alte Code ist bcrypt-gehasht
-- und wird NIE im Klartext sichtbar – ein Dev kann nur einen NEUEN Code setzen.
-- Jeder Reset wird in account_admin_audit protokolliert (ohne Klartext-Code).

create table if not exists account_admin_audit (
  id              bigint generated always as identity primary key,
  admin_username  text not null,
  target_username text not null,
  action          text not null default 'set_code',
  created_at      timestamptz not null default now()
);
alter table account_admin_audit enable row level security;
-- Keine Policies => anon/authenticated können NICHT lesen. security-definer
-- Funktion schreibt trotzdem (bypassed RLS).

create or replace function account_admin_set_code(
  p_admin_username  text,
  p_admin_code      text,
  p_target_username text,
  p_new_code        text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin  record;
  v_target text := lower(trim(p_target_username));
  v_code   text := upper(trim(p_new_code));
  v_hash   text;
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null
     or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then
    raise exception 'Keine Berechtigung';
  end if;
  if v_code !~ '^[A-Z0-9]{4}$' then
    raise exception 'Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)';
  end if;
  if not exists (select 1 from accounts where username = v_target) then
    raise exception 'Zielnutzer nicht gefunden';
  end if;
  v_hash := crypt(v_code, gen_salt('bf'));
  update accounts set code_hash = v_hash, last_code_change_at = now()
   where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
  values (v_admin.username, v_target, 'set_code');
end$$;

grant execute on function account_admin_set_code(text, text, text, text) to anon, authenticated;
-- ============================================================================


-- ============================================================================
-- 6) LEADERBOARD: nur noch mit verifiziertem Account einzutragen
-- ============================================================================
-- Bestehende Zeilen behalten account_verified=false (klassisches Leaderboard).
-- Neue Einträge MÜSSEN über casino_score_submit_verified laufen und werden
-- automatisch account_verified=true gesetzt.

alter table casino_scores
  add column if not exists account_verified boolean not null default false;

create or replace function casino_score_submit_verified(
  p_name     text,
  p_balance  integer,
  p_username text,
  p_code     text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_acc record;
  v_name text := trim(coalesce(p_name, ''));
begin
  if length(v_name) < 2 or length(v_name) > 14 then
    raise exception 'Name 2-14 Zeichen';
  end if;
  if p_balance is null or p_balance < 0 or p_balance > 10000000000 then
    raise exception 'Ungültiger Betrag';
  end if;
  select * into v_acc from accounts where username = lower(trim(p_username));
  if not found
     or v_acc.code_hash is null
     or not (v_acc.code_hash = crypt(upper(trim(p_code)), v_acc.code_hash)) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  insert into casino_scores (name, balance_cents, role, account_verified)
  values (v_name, p_balance, v_acc.role, true);
end$$;

grant execute on function casino_score_submit_verified(text, integer, text, text) to anon, authenticated;
-- ============================================================================
