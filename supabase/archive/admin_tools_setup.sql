-- =============================================================================
--  ADMIN-TOOLS-ERWEITERUNG — Dev-Tools: Profile inspizieren & bearbeiten
-- =============================================================================
--  Im Supabase-SQL-Editor ausführen. Idempotent (create or replace / add column
--  if not exists). Erweitert das bestehende Setup (SETUP_COMPLETE.sql) um:
--
--    • accounts.locked  – dauerhafte Sperre (kein Login / kein Save möglich).
--    • account_login / account_save / casino_score_submit_verified prüfen die
--      Sperre und verweigern den Zugriff.
--    • account_admin_get          – ganzes Profil (Highscores, Balance, Rolle,
--                                    Sperre, Casino-Leaderboard-Eintrag) lesen.
--    • account_admin_set_highscore – Highscore eines Spiels setzen/löschen.
--    • account_admin_set_balance   – Casino-Balance setzen.
--    • account_admin_set_casino    – Casino-Leaderboard-Eintrag öffentlich/privat
--                                    schalten oder löschen.
--    • account_admin_set_lock      – Account sperren / entsperren.
--    • account_admin_list          – liefert zusätzlich 'locked' zurück.
--
--  Alle Admin-RPCs prüfen: Aufrufer existiert, Admin-Code stimmt, Rolle = 'dev'.
--  Jede Änderung schreibt einen Audit-Eintrag (account_admin_audit).
-- =============================================================================


-- ── 0) Schema: Sperr-Spalte + Casino-Verknüpfung absichern ──────────────────
alter table accounts add column if not exists locked boolean not null default false;

-- casino_scores.account_username wird von den Admin-RPCs vorausgesetzt. Falls das
-- Basis-Setup (SETUP_COMPLETE.sql) auf dieser DB noch nicht (vollständig) lief,
-- hier nachziehen – sonst: "column cs.account_username does not exist".
alter table casino_scores add column if not exists account_username text;
alter table casino_scores add column if not exists account_verified boolean not null default false;
create unique index if not exists casino_scores_account_username_uidx
  on casino_scores (account_username)
  where account_username is not null and account_verified = true;


-- ── 1) Login prüft Sperre ───────────────────────────────────────────────────
drop function if exists account_login(text, text);
create or replace function account_login(p_username text, p_code text)
returns table (
  username text, display_name text, balance_cents bigint, highscores jsonb,
  role text, last_name_change_at timestamptz, last_code_change_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_user text := lower(trim(p_username)); v_code text := upper(trim(p_code)); v_acc record;
begin
  select * into v_acc from accounts where accounts.username = v_user;
  if not found then raise exception 'Benutzername unbekannt'; end if;
  if v_acc.code_hash is null or not (v_acc.code_hash = crypt(v_code, v_acc.code_hash)) then
    raise exception 'Code falsch';
  end if;
  if coalesce(v_acc.locked, false) then
    raise exception 'Account gesperrt';
  end if;
  update accounts set last_seen_at = now() where accounts.username = v_user;
  return query select v_acc.username, v_acc.display_name,
    coalesce(v_acc.balance_cents, 0)::bigint, coalesce(v_acc.highscores, '{}'::jsonb),
    v_acc.role, v_acc.last_name_change_at, v_acc.last_code_change_at;
end$$;
grant execute on function account_login(text, text) to anon, authenticated;


-- ── 2) Save prüft Sperre ────────────────────────────────────────────────────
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
  if v_a.code_hash <> crypt(v_code, v_a.code_hash) then raise exception 'wrong code'; end if;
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
    highscores     = v_new_highscores,
    settings       = coalesce(p_patch->'settings', settings),
    last_seen_at   = now()
  where username = v_username;
end$$;
grant execute on function account_save(text, text, jsonb) to anon, authenticated;


-- ── 3) Casino-Submit prüft Sperre ───────────────────────────────────────────
create or replace function casino_score_submit_verified(
  p_name text, p_balance integer, p_username text, p_code text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_acc record; v_name text := trim(coalesce(p_name, ''));
begin
  if length(v_name) < 2 or length(v_name) > 14 then raise exception 'Name 2-14 Zeichen'; end if;
  if p_balance is null or p_balance < 0 or p_balance > 10000000000 then raise exception 'Ungültiger Betrag'; end if;
  select * into v_acc from accounts where username = lower(trim(p_username));
  if not found or v_acc.code_hash is null or not (v_acc.code_hash = crypt(upper(trim(p_code)), v_acc.code_hash)) then
    raise exception 'Account-Verifizierung fehlgeschlagen';
  end if;
  if coalesce(v_acc.locked, false) then raise exception 'Account gesperrt'; end if;
  insert into casino_scores (name, balance_cents, role, account_verified, account_username)
  values (v_name, p_balance, v_acc.role, true, lower(trim(p_username)))
  on conflict (account_username) where account_username is not null and account_verified = true
  do update set
    name = excluded.name,
    balance_cents = greatest(casino_scores.balance_cents, excluded.balance_cents),
    role = excluded.role,
    created_at = case
      when excluded.balance_cents > casino_scores.balance_cents then now()
      else casino_scores.created_at
    end;
end$$;
grant execute on function casino_score_submit_verified(text, integer, text, text) to anon, authenticated;


-- ── 4) Admin-Helper: Code prüfen + Dev-Rolle erzwingen ──────────────────────
-- Interner Helper, der den Admin lädt und Code/Rolle prüft. Liefert die
-- Admin-Username-Zeile (lower) zurück oder wirft eine Exception.
create or replace function _admin_assert(p_admin_username text, p_admin_code text)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin record;
begin
  select * into v_admin from accounts where username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return v_admin.username;
end$$;


-- ── 5) account_admin_list — jetzt mit 'locked' ──────────────────────────────
drop function if exists account_admin_list(text, text);
create or replace function account_admin_list(p_admin_username text, p_admin_code text)
returns table (username text, display_name text, role text, locked boolean,
               last_seen_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin_assert(p_admin_username, p_admin_code);
  return query
    select a.username, a.display_name, a.role, coalesce(a.locked, false), a.last_seen_at, a.created_at
    from accounts a
    order by (a.last_seen_at > now() - interval '5 minutes') desc, a.last_seen_at desc;
end$$;
grant execute on function account_admin_list(text, text) to anon, authenticated;


-- ── 6) account_admin_get — ganzes Profil lesen ──────────────────────────────
-- Liefert eine einzelne Zeile mit allen für die Dev-Tools relevanten Feldern,
-- inklusive Casino-Leaderboard-Eintrag (Balance + ob öffentlich gelistet).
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
declare v_target text := lower(trim(p_target_username));
begin
  perform _admin_assert(p_admin_username, p_admin_code);
  return query
    select a.username, a.display_name, a.role, coalesce(a.locked, false),
           coalesce(a.balance_cents, 0)::bigint, coalesce(a.highscores, '{}'::jsonb),
           a.created_at, a.last_seen_at, a.last_name_change_at, a.last_code_change_at,
           (cs.account_username is not null) as casino_listed,
           coalesce(cs.balance_cents, 0)::bigint as casino_listed_balance
    from accounts a
    left join casino_scores cs
      on cs.account_username = a.username and cs.account_verified = true
    where a.username = v_target;
end$$;
grant execute on function account_admin_get(text, text, text) to anon, authenticated;


-- ── 7) account_admin_set_highscore — Highscore setzen/löschen ───────────────
-- p_score = null oder < 0 ⇒ Highscore für dieses Spiel ENTFERNEN.
create or replace function account_admin_set_highscore(
  p_admin_username text, p_admin_code text, p_target_username text,
  p_game text, p_score bigint
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin text; v_target text := lower(trim(p_target_username));
        v_game text := trim(coalesce(p_game, '')); v_hs jsonb;
begin
  v_admin := _admin_assert(p_admin_username, p_admin_code);
  if v_game = '' then raise exception 'Spiel fehlt'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  select coalesce(highscores, '{}'::jsonb) into v_hs from accounts where username = v_target;
  if p_score is null or p_score < 0 then
    v_hs := v_hs - v_game;                       -- Schlüssel entfernen
  else
    v_hs := jsonb_set(v_hs, ARRAY[v_game], to_jsonb(p_score));
  end if;
  update accounts set highscores = v_hs where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin, v_target, 'set_highscore:' || v_game || '=' || coalesce(p_score::text, 'del'));
end$$;
grant execute on function account_admin_set_highscore(text, text, text, text, bigint) to anon, authenticated;


-- ── 8) account_admin_set_balance — Casino-Balance setzen ────────────────────
create or replace function account_admin_set_balance(
  p_admin_username text, p_admin_code text, p_target_username text, p_balance bigint
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin text; v_target text := lower(trim(p_target_username));
begin
  v_admin := _admin_assert(p_admin_username, p_admin_code);
  if p_balance is null or p_balance < 0 or p_balance > 10000000000 then raise exception 'Ungültiger Betrag'; end if;
  if not exists (select 1 from accounts where username = v_target) then raise exception 'Zielnutzer nicht gefunden'; end if;
  update accounts set balance_cents = p_balance where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin, v_target, 'set_balance:' || p_balance::text);
end$$;
grant execute on function account_admin_set_balance(text, text, text, bigint) to anon, authenticated;


-- ── 9) account_admin_set_casino — Leaderboard-Eintrag öffentlich/privat/löschen
-- p_action ∈ {'public','private','delete'}:
--   'public'  → Eintrag (neu) mit aktueller Account-Balance ins Leaderboard.
--   'private' → Eintrag aus dem öffentlichen Leaderboard entfernen (= delete).
--   'delete'  → Eintrag entfernen.
-- ('private' und 'delete' machen technisch dasselbe – der Eintrag verschwindet
--  aus dem öffentlichen Board; die Account-Balance bleibt unberührt.)
create or replace function account_admin_set_casino(
  p_admin_username text, p_admin_code text, p_target_username text, p_action text
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin text; v_target text := lower(trim(p_target_username));
        v_act text := lower(trim(coalesce(p_action, ''))); v_acc record;
begin
  v_admin := _admin_assert(p_admin_username, p_admin_code);
  select * into v_acc from accounts where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  if v_act in ('private','delete') then
    delete from casino_scores where account_username = v_target and account_verified = true;
  elsif v_act = 'public' then
    -- casino_scores.name ist auf 2..14 Zeichen begrenzt → Anzeigename kürzen.
    insert into casino_scores (name, balance_cents, role, account_verified, account_username)
    values (left(v_acc.display_name, 14), least(greatest(coalesce(v_acc.balance_cents,0),0),10000000000),
            v_acc.role, true, v_target)
    on conflict (account_username) where account_username is not null and account_verified = true
    do update set name = excluded.name, balance_cents = excluded.balance_cents,
                  role = excluded.role, created_at = now();
  else
    raise exception 'Aktion muss public, private oder delete sein';
  end if;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin, v_target, 'casino:' || v_act);
end$$;
grant execute on function account_admin_set_casino(text, text, text, text) to anon, authenticated;


-- ── 10) account_admin_set_lock — sperren / entsperren ───────────────────────
create or replace function account_admin_set_lock(
  p_admin_username text, p_admin_code text, p_target_username text, p_locked boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin text; v_target text := lower(trim(p_target_username)); v_target_role text;
begin
  v_admin := _admin_assert(p_admin_username, p_admin_code);
  select role into v_target_role from accounts where username = v_target;
  if not found then raise exception 'Zielnutzer nicht gefunden'; end if;
  -- Devs dürfen nicht gesperrt werden (Selbst-/Gegenseitige-Aussperrung verhindern).
  if coalesce(p_locked, false) and v_target_role = 'dev' then
    raise exception 'Dev-Accounts können nicht gesperrt werden';
  end if;
  update accounts set locked = coalesce(p_locked, false) where username = v_target;
  insert into account_admin_audit (admin_username, target_username, action)
    values (v_admin, v_target, case when coalesce(p_locked,false) then 'lock' else 'unlock' end);
end$$;
grant execute on function account_admin_set_lock(text, text, text, boolean) to anon, authenticated;
