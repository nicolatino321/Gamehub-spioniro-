-- Bann-System: Namensbann, Bestenlisten-Bann, komplette Sperre (Quelle: schema/00_core.sql + schema/77_account_bans.sql
-- und die dort gepatchten Bestenlisten). Idempotent, läuft in einer Transaktion.
begin;

-- ── Spalten ──
-- Bann-System (siehe schema/77_account_bans.sql): locked = komplett gesperrt, ban_name = Name unzulässig
-- (Name wurde zu „Player12345“, Account unbenutzbar bis zur Namensänderung), ban_leaderboard = aus allen
-- Bestenlisten ausgeschlossen (Rekorde gelöscht). ban_reason wird dem Spieler angezeigt.
alter table accounts add column if not exists ban_name boolean not null default false;
alter table accounts add column if not exists ban_name_prev text;
alter table accounts add column if not exists ban_leaderboard boolean not null default false;
alter table accounts add column if not exists ban_reason text;
alter table accounts add column if not exists banned_at timestamptz;
alter table accounts add column if not exists banned_by text;

-- ── Login (neue Spalten im Ergebnis, Sperr-Grund im DETAIL) ──
drop function if exists account_login(text, text);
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
  if not found then raise exception 'Benutzername unbekannt'; end if;
  if v_acc.code_hash is null or not (v_acc.code_hash = crypt(v_code, v_acc.code_hash)) then
    raise exception 'Code falsch';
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
grant execute on function account_login(text, text) to anon, authenticated;

-- ── Neue Bann-Funktionen (schema/77_account_bans.sql) ──
-- ── Zufallsname für den Namensbann ─────────────────────────────────────────────
create or replace function private.ban_alias_name()
returns text language sql volatile set search_path = '' as $$
  select 'Player' || (10000 + floor(random() * 90000))::integer::text
$$;

-- ── Bestenlisten-Bann: Profil-Rekorde bleiben leer ────────────────────────────
create or replace function private.accounts_lb_ban_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.ban_leaderboard, false) and new.highscores is distinct from '{}'::jsonb then
    new.highscores := '{}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists accounts_lb_ban_guard on public.accounts;
create trigger accounts_lb_ban_guard before update on public.accounts
  for each row execute function private.accounts_lb_ban_guard();

-- ── Name an den Stellen aktualisieren, die ihn kopiert speichern ───────────────
create or replace function private.ban_sync_display_name(p_id uuid, p_username text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.casino_scores set name = left(p_name, 14)
    where account_verified = true and (account_id = p_id or account_username = p_username);
  update public.estimation_daily_answers set player_name = left(p_name, 24) where account_id = p_id;
end $$;

-- ── Alle Rekorde eines Accounts löschen ────────────────────────────────────────
-- Laufende Partien bleiben (sonst bricht der Spielstand weg); sie zählen nicht mehr, weil die Bestenlisten
-- Bestenlisten-Gebannte ausblenden. Ergebnis: Anzahl gelöschter Einträge je Bereich.
create or replace function private.purge_account_records(p_id uuid, p_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'::jsonb; n bigint;
begin
  update public.accounts set highscores = '{}'::jsonb where id = p_id;
  delete from public.casino_scores where account_verified = true and (account_id = p_id or account_username = p_username);
  get diagnostics n = row_count; r := r || jsonb_build_object('casino', n);
  delete from public.turborush_time_trial_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turborush_zeiten', n);
  delete from public.turborush_tournament_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turniere', n);
  update public.blockboom_players set best_score = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_rekord', n);
  delete from public.blockboom_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_partien', n);
  update public.g2048_players set best_score = 0, best_tile = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_rekord', n);
  delete from public.g2048_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_partien', n);
  delete from public.geo_games where user_id = p_id and status = 'finished';
  get diagnostics n = row_count; r := r || jsonb_build_object('geo', n);
  delete from public.solitaire_games where user_id = p_id and status = 'won';
  get diagnostics n = row_count; r := r || jsonb_build_object('solitaer', n);
  delete from public.estimation_daily_answers where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('schaetzfragen_daily', n);
  delete from public.wordle_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('wordle_daily', n);
  delete from public.sudoku_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('sudoku_daily', n);
  return r;
end $$;

-- ── Kern: Bann setzen oder aufheben ────────────────────────────────────────────
-- p_kind: lock | name | leaderboard · p_on: true = bannen, false = aufheben · p_reason: optional (max. 200 Zeichen),
-- wird dem Spieler angezeigt. Wird nur von den Admin-RPCs unten aufgerufen.
create or replace function private.admin_set_ban(p_actor text, p_target text, p_kind text, p_on boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.accounts%rowtype;
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_on boolean := coalesce(p_on, false);
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_alias text;
  v_deleted jsonb := '{}'::jsonb;
  v_name text;
begin
  if v_kind not in ('lock', 'name', 'leaderboard') then raise exception 'Unbekannte Bann-Art'; end if;
  select * into v_t from public.accounts where username = lower(btrim(coalesce(p_target, ''))) for update;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_on and v_t.role = 'dev' then raise exception 'Dev-Accounts können nicht gebannt werden'; end if;

  if v_kind = 'lock' then
    update public.accounts set
      locked = v_on,
      ban_reason = case when v_on then coalesce(v_reason, ban_reason)
                        when ban_name or ban_leaderboard then ban_reason else null end,
      banned_at = case when v_on then now() else banned_at end,
      banned_by = case when v_on then p_actor else banned_by end
    where id = v_t.id;

  elsif v_kind = 'name' then
    if v_on and not coalesce(v_t.ban_name, false) then
      v_alias := private.ban_alias_name();
      update public.accounts set
        ban_name = true, ban_name_prev = display_name, display_name = v_alias,
        ban_reason = coalesce(v_reason, ban_reason), banned_at = now(), banned_by = p_actor
      where id = v_t.id;
      perform private.ban_sync_display_name(v_t.id, v_t.username, v_alias);
    elsif v_on then
      update public.accounts set ban_reason = coalesce(v_reason, ban_reason) where id = v_t.id;   -- schon gebannt: nur Grund
    elsif coalesce(v_t.ban_name, false) then
      -- Aufheben: der alte Name kommt zurück
      v_name := coalesce(nullif(v_t.ban_name_prev, ''), v_t.display_name);
      update public.accounts set
        display_name = v_name, ban_name = false, ban_name_prev = null,
        ban_reason = case when locked or ban_leaderboard then ban_reason else null end
      where id = v_t.id;
      perform private.ban_sync_display_name(v_t.id, v_t.username, v_name);
    end if;

  else
    if v_on then
      update public.accounts set
        ban_leaderboard = true, ban_reason = coalesce(v_reason, ban_reason), banned_at = now(), banned_by = p_actor
      where id = v_t.id;
      v_deleted := private.purge_account_records(v_t.id, v_t.username);
    else
      update public.accounts set
        ban_leaderboard = false,
        ban_reason = case when locked or ban_name then ban_reason else null end
      where id = v_t.id;
    end if;
  end if;

  insert into public.account_admin_audit (admin_username, target_username, action)
  values (p_actor, v_t.username,
          (case when v_on then 'ban:' else 'unban:' end) || v_kind || coalesce(' – ' || left(v_reason, 80), ''));

  select * into v_t from public.accounts where id = v_t.id;
  return jsonb_build_object('ok', true, 'kind', v_kind, 'on', v_on, 'deleted', v_deleted,
    'display_name', v_t.display_name, 'locked', coalesce(v_t.locked, false),
    'ban_name', coalesce(v_t.ban_name, false), 'ban_leaderboard', coalesce(v_t.ban_leaderboard, false));
end $$;

-- ── RPC: Admin-Konsole (Sitzungstoken) ─────────────────────────────────────────
create or replace function public.admin_console_set_account_ban(
  p_token text, p_target_username text, p_kind text, p_on boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);
  return private.admin_set_ban(v_actor, p_target_username, p_kind, p_on, p_reason);
end $$;

-- ── RPC: Dev-Account mit Account-Code (wie account_admin_set_lock) ─────────────
create or replace function public.account_admin_set_ban(
  p_admin_username text, p_admin_code text, p_target_username text, p_kind text, p_on boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return private.admin_set_ban(v_me.username, p_target_username, p_kind, p_on, p_reason);
end $$;

revoke execute on function private.ban_alias_name() from public, anon, authenticated;
revoke execute on function private.accounts_lb_ban_guard() from public, anon, authenticated;
revoke execute on function private.ban_sync_display_name(uuid, text, text) from public, anon, authenticated;
revoke execute on function private.purge_account_records(uuid, text) from public, anon, authenticated;
revoke execute on function private.admin_set_ban(text, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.admin_console_set_account_ban(text, text, text, boolean, text) from public;
revoke execute on function public.account_admin_set_ban(text, text, text, text, boolean, text) from public;
grant execute on function public.admin_console_set_account_ban(text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.account_admin_set_ban(text, text, text, text, boolean, text) to anon, authenticated;

-- ── Geänderte Funktionen (Name-Bann-Prüfung, Bestenlisten ohne Gebannte) ──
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
  if v_a.code_hash <> crypt(v_code, v_a.code_hash) then raise exception 'wrong code'; end if;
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
     or v_account.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v_account.code_hash) then
    raise exception 'wrong code';
  end if;
  -- Namensbann: Account unbenutzbar, bis der Name geändert ist (account_login/account_change_name gehen weiter)
  if coalesce(v_account.ban_name, false) then raise exception 'name ban: Bitte zuerst deinen Namen ändern'; end if;
  return v_account;
end $$;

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

create or replace function public.geo_leaderboard(
  p_username text, p_code text, p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_scope not in ('global', 'friends', 'daily', 'daily_friends') then raise exception 'geo: unbekannte Ansicht'; end if;
  if v_scope in ('friends', 'daily_friends') and v_me is null then raise exception 'geo: Anmeldung nötig'; end if;

  with scores as (
    select x.user_id, x.score, x.distance_m, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.distance_m, g.finished_at as at
      from public.geo_games g
      where v_scope in ('global', 'friends') and g.status = 'finished'
        and (v_scope = 'global' or g.user_id = v_me
             or (public._social_are_friends(v_me, g.user_id) and not public._social_is_blocked(v_me, g.user_id)))
      order by g.user_id, g.score desc, g.distance_m asc, g.finished_at asc
    ) x
    union all
    select g.user_id, g.score, g.distance_m, g.finished_at
      from public.geo_games g
      where v_scope in ('daily', 'daily_friends') and g.mode = 'daily' and g.day = v_today and g.status = 'finished'
        and (v_scope = 'daily' or g.user_id = v_me
             or (public._social_are_friends(v_me, g.user_id) and not public._social_is_blocked(v_me, g.user_id)))
  ), ranked as (
    select s.user_id, s.score, s.distance_m, s.at,
           rank() over (order by s.score desc, s.distance_m asc) as rnk,
           row_number() over (order by s.score desc, s.distance_m asc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
  )
  select
    (select coalesce(jsonb_agg(private.geo_row_json(r.user_id, r.rnk, r.score, r.distance_m, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.geo_row_json(r.user_id, r.rnk, r.score, r.distance_m, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'day', v_today);
end $$;

create or replace function public.geo_daily_round(p_username text, p_code text, p_round integer)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_mine public.geo_games%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_round is null or p_round not between 1 and 5 then raise exception 'geo: ungültige Runde'; end if;
  select * into v_mine from public.geo_games where user_id = v_me.id and mode = 'daily' and day = v_today;
  if not found or jsonb_array_length(v_mine.rounds) < p_round then raise exception 'geo: erst nach deinem Tipp'; end if;
  return jsonb_build_object('round', p_round, 'rows', coalesce((
    select jsonb_agg(private.geo_row_json(g.user_id, null, g.score, g.distance_m, g.updated_at, v_me.id)
                     || jsonb_build_object('round', g.rounds -> (p_round - 1))
                     order by (g.rounds -> (p_round - 1) ->> 'dist_m')::integer, g.user_id)
    from public.geo_games g join public.accounts a on a.id = g.user_id
    where g.mode = 'daily' and g.day = v_today and g.user_id <> v_me.id and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      and jsonb_array_length(g.rounds) >= p_round
      and public._social_are_friends(v_me.id, g.user_id) and not public._social_is_blocked(v_me.id, g.user_id)
  ), '[]'::jsonb));
end $$;

create or replace function public.estimation_daily_ranking(p_player_id text default '', p_username text default null, p_code text default null)
returns table(rank int, player_name text, points int, is_me boolean)
language plpgsql stable security definer set search_path='' as $$
declare v_day date := public.estimation_berlin_today(); v_acc uuid;
begin
  v_acc := private.estimation_account(p_username, p_code);
  return query
    select (row_number() over (order by sum(a.points) desc, max(a.created_at)))::int,
           max(a.player_name), sum(a.points)::int, (a.account_id = v_acc)
    from public.estimation_daily_answers a
    where a.day = v_day and a.account_id is not null
      and not exists (select 1 from public.accounts b where b.id = a.account_id and (coalesce(b.ban_leaderboard, false) or coalesce(b.locked, false)))
    group by a.account_id
    having count(*) = 3
    order by sum(a.points) desc, max(a.created_at)
    limit 50;
end $$;

create or replace function public.estimation_daily_friends(p_username text default null, p_code text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_day date := public.estimation_berlin_today(); v_me uuid; v_rows jsonb; v_mine jsonb; v_total int;
begin
  v_me := private.estimation_account(p_username, p_code);
  if v_me is null then
    return pg_catalog.jsonb_build_object('login', true, 'rows', '[]'::jsonb, 'me', null, 'total', 0, 'day', v_day);
  end if;
  with s as (
    select a.account_id as uid, sum(a.points)::int as pts, max(a.created_at) as at, pg_catalog.jsonb_agg(a.points order by a.slot) as per
    from public.estimation_daily_answers a
    where a.day = v_day and a.account_id is not null
      and (a.account_id = v_me or (public._social_are_friends(v_me, a.account_id) and not public._social_is_blocked(v_me, a.account_id)))
    group by a.account_id
    having count(*) = 3
  ), r as (
    select s.*, rank() over (order by s.pts desc) as rnk, row_number() over (order by s.pts desc, s.at, s.uid) as pos
    from s join public.accounts ac on ac.id = s.uid
    where not coalesce(ac.locked, false) and (s.uid = v_me or not coalesce(ac.ban_leaderboard, false))
  )
  select
    (select coalesce(pg_catalog.jsonb_agg(private.estimation_friend_row(r.uid, r.rnk, r.pts, r.per, r.at, v_me) order by r.pos), '[]'::jsonb) from r where r.pos <= 50),
    (select private.estimation_friend_row(r.uid, r.rnk, r.pts, r.per, r.at, v_me) from r where r.uid = v_me),
    (select count(*)::int from r)
  into v_rows, v_mine, v_total;
  return pg_catalog.jsonb_build_object('login', false, 'rows', v_rows, 'me', v_mine, 'total', v_total, 'day', v_day);
end $$;

create or replace function public.wordle_daily_friends(
  p_username text,
  p_code text,
  p_day date,
  p_language text
) returns table(display_name text,attempts integer,solved boolean,is_me boolean,user_id uuid)
language plpgsql
security definer
set search_path=public,extensions
as $$
declare
  v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language not in ('de','en') then raise exception 'invalid language'; end if;
  return query
  select a.display_name,r.attempts,r.solved,(r.user_id=v_me.id),a.id
  from public.wordle_daily_results r
  join public.accounts a on a.id=r.user_id
  where r.day=p_day
    and r.language=p_language
    and (
      r.user_id=v_me.id
      or exists(
        select 1 from public.friendships f
        where f.status='accepted'
          and ((f.requester_id=v_me.id and f.addressee_id=r.user_id)
            or (f.addressee_id=v_me.id and f.requester_id=r.user_id))
      )
    )
    and not public._social_is_blocked(v_me.id,r.user_id)
    and (a.id=v_me.id or not coalesce(a.ban_leaderboard,false))
  order by (r.user_id=v_me.id) desc,r.solved desc,r.attempts,a.display_name;
end
$$;

create or replace function public.sudoku_daily_friends(p_username text, p_code text, p_day date)
returns table(display_name text, seconds integer, is_me boolean,user_id uuid)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return query
  select a.display_name, r.seconds, (r.user_id = v_me.id),a.id
  from public.sudoku_daily_results r
  join public.accounts a on a.id = r.user_id
  where r.day = p_day
    and (
      r.user_id = v_me.id
      or exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and ((f.requester_id = v_me.id and f.addressee_id = r.user_id)
            or (f.addressee_id = v_me.id and f.requester_id = r.user_id))
      )
    )
    and not public._social_is_blocked(v_me.id, r.user_id)
    and (a.id = v_me.id or not coalesce(a.ban_leaderboard, false))
  order by r.seconds, a.display_name;
end $$;

create or replace function public.solitaire_leaderboard(p_mode integer default 1,p_sort text default 'score',p_username text default null,p_code text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r)-'user_id'),'[]'::jsonb) from (
    select q.username,q.score,q.elapsed,q.moves from (
      select distinct on (g.user_id) g.user_id,a.username,g.score,g.elapsed,g.moves
      from public.solitaire_games g join public.accounts a on a.id=g.user_id where g.mode=p_mode and g.status='won' and not coalesce(a.ban_leaderboard,false) and not coalesce(a.locked,false)
      order by g.user_id,case when p_sort='time' then g.elapsed when p_sort='moves' then g.moves else -g.score end,g.elapsed,g.moves
    ) q order by case when p_sort='time' then q.elapsed when p_sort='moves' then q.moves else -q.score end,q.elapsed,q.username limit 25
  ) r
$$;

create or replace function turborush_time_trial_leaderboard(
  p_period_type text,
  p_limit integer default 20
) returns table(
  rank bigint,
  period_key text,
  seed bigint,
  user_id uuid,
  username text,
  display_name text,
  avatar text,
  time_ms integer,
  ghost_data jsonb
)
language sql stable security definer set search_path = public, extensions as $$
  with current_challenge as (
    select lower(trim(p_period_type)) as period_type,
           turborush_time_trial_period_key(p_period_type) as period_key,
           turborush_time_trial_seed(
             p_period_type,
             turborush_time_trial_period_key(p_period_type)
           ) as seed
  ), ranked as (
    select row_number() over (order by s.time_ms, s.updated_at, s.id) as rank,
           s.period_key, s.seed, a.id as user_id, a.username, a.display_name,
           coalesce(av.value, nullif(a.avatar, '')) as avatar, s.time_ms, s.ghost_data
    from turborush_time_trial_scores s
    join accounts a on a.id = s.account_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
    left join avatars av on av.id = a.avatar_id
    join current_challenge c
      on c.period_type = s.period_type and c.period_key = s.period_key and c.seed = s.seed
  )
  select r.rank, r.period_key, r.seed, r.user_id, r.username,
         r.display_name, r.avatar, r.time_ms, r.ghost_data
  from ranked r
  order by r.rank
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.turborush_tournament_leaderboard(p_tournament_id uuid, p_limit integer default 20)
returns table(rank bigint, user_id uuid, username text, display_name text, avatar text, time_ms integer, ghost_data jsonb)
language sql stable security definer set search_path = '' as $$
  select row_number() over(order by s.time_ms, s.updated_at, s.account_id), a.id, a.username,
    a.display_name, nullif(a.avatar, ''), s.time_ms, s.ghost_data
  from public.turborush_tournament_scores s join public.accounts a on a.id = s.account_id
  where s.tournament_id = p_tournament_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
  order by s.time_ms, s.updated_at, s.account_id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.admin_console_resolve_tournament(p_token text, p_tournament_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor text; v_t public.turborush_tournaments%rowtype; v_winner uuid; v_result jsonb;
begin
  v_actor := private.admin_console_actor(p_token);
  select * into v_t from public.turborush_tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Turnier nicht gefunden'; end if;
  if v_t.ends_at > pg_catalog.now() then raise exception 'Turnier läuft noch'; end if;
  -- Bestenlisten-Gebannte und Gesperrte können kein Turnier gewinnen
  select s.account_id into v_winner from public.turborush_tournament_scores s
  join public.accounts a on a.id = s.account_id
  where s.tournament_id = p_tournament_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
  order by s.time_ms, s.updated_at, s.account_id limit 1;
  update public.turborush_tournaments set status = 'resolved', winner_account_id = v_winner, resolved_at = pg_catalog.now()
  where id = p_tournament_id;
  insert into public.account_admin_audit(admin_username, target_username, action)
  values (v_actor, p_tournament_id::text, 'console:resolve_tournament');
  select pg_catalog.jsonb_build_object('winner_account_id', v_winner, 'username', a.username,
    'display_name', a.display_name, 'prize_label', v_t.prize_label) into v_result
  from public.accounts a where a.id = v_winner;
  return coalesce(v_result, pg_catalog.jsonb_build_object('winner_account_id', null, 'prize_label', v_t.prize_label));
end;
$$;

create or replace function private.admin_account_summaries(p_username text default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',a.id, 'username',a.username, 'display_name',a.display_name, 'avatar',a.avatar,
    'role',a.role, 'locked',coalesce(a.locked,false) or coalesce(a.locked_until > now(),false), 'locked_until',a.locked_until,
    'ban_name',coalesce(a.ban_name,false), 'ban_leaderboard',coalesce(a.ban_leaderboard,false), 'ban_reason',a.ban_reason,
    'banned_at',a.banned_at, 'banned_by',a.banned_by,
    'created_at',a.created_at, 'last_seen_at',a.last_seen_at,
    'is_online',a.last_seen_at > now() - interval '90 seconds',
    'presence_status',case when a.last_seen_at <= now() - interval '90 seconds' then 'OFFLINE' else coalesce(p.status,'ONLINE') end,
    'game_id',p.game_id, 'lobby_id',p.lobby_id,
    'balance_cents',a.balance_cents,
    'highscore_count',(select count(*) from jsonb_object_keys(coalesce(a.highscores,'{}'::jsonb))),
    'can_draw_avatar',coalesce(a.role in ('dev','support','verified'),false),
    'can_access_alpha',coalesce(a.role in ('dev','support'),false)
  ) order by a.last_seen_at desc, a.username), '[]'::jsonb)
  from public.accounts a
  left join lateral (select s.status,s.game_id,s.lobby_id from public.presence_sessions s
    where s.user_id=a.id and s.last_seen_at > now() - interval '90 seconds'
    order by s.last_seen_at desc limit 1) p on true
  where p_username is null or a.username = lower(trim(p_username));
$$;

commit;
