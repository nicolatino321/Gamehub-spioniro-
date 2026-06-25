-- =============================================================================
--  FIX: "column reference 'username' is ambiguous" beim Dev-Tools-Freischalten.
--  Ursache: die RETURNS-TABLE-Spalte heißt 'username' und kollidiert in der
--  WHERE-Klausel mit accounts.username. Lösung: Spalte mit Alias qualifizieren.
--  Im Supabase-SQL-Editor ausführen (idempotent, create or replace).
-- =============================================================================
create or replace function account_admin_list(p_admin_username text, p_admin_code text)
returns table (username text, display_name text, role text, last_seen_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare v_admin record;
begin
  select * into v_admin from accounts a where a.username = lower(trim(p_admin_username));
  if not found then raise exception 'Admin nicht gefunden'; end if;
  if v_admin.code_hash is null or not (v_admin.code_hash = crypt(upper(trim(p_admin_code)), v_admin.code_hash)) then
    raise exception 'Admin-Code falsch';
  end if;
  if v_admin.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return query
    select a.username, a.display_name, a.role, a.last_seen_at, a.created_at
    from accounts a
    order by (a.last_seen_at > now() - interval '5 minutes') desc, a.last_seen_at desc;
end$$;

grant execute on function account_admin_list(text, text) to anon, authenticated;
