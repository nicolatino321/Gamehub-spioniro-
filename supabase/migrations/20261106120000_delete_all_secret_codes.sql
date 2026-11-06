-- =============================================================================
-- Einmalige Daten-Migration: alle Secret-Codes löschen, System behalten
-- =============================================================================
-- Entscheidung (06.11.2026): Codes, Einlöse-Protokoll UND alle aus Codes
-- freigeschalteten Extras werden gelöscht. Tabellen, RPCs, Admin-Konsole,
-- Edge Function "secret-assets" und der Storage-Bucket "secret-rewards" bleiben
-- unverändert, damit danach sofort neue Codes angelegt werden können.
--
-- Bewusst NICHT in supabase/schema/ bzw. SETUP_COMPLETE.sql: Das Setup ist
-- idempotent und wird ggf. erneut ausgeführt – ein DELETE dort würde jedes Mal
-- neu angelegte Codes wieder löschen. Das Schema selbst ändert sich nicht.
--
-- Hochgeladene Hintergrundbilder im Bucket "secret-rewards" werden hier nicht
-- angefasst (ein DELETE auf storage.objects entfernt beim selbst gehosteten
-- Storage nicht die Datei auf der Platte). Bei Bedarf in Supabase Studio unter
-- Storage → secret-rewards löschen.
--
-- Ausführen auf dem Pi (Beispiel):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 20261106120000_delete_all_secret_codes.sql
-- oder Inhalt im Supabase-Studio-SQL-Editor ausführen.
-- =============================================================================

begin;

-- Gleichzeitige Einlösungen während der Migration verhindern.
lock table public.secret_reward_codes, public.secret_code_redemptions, public.account_entitlements
  in share row exclusive mode;

do $$
declare
  v_entitlements integer;
  v_redemptions integer;
  v_codes integer;
begin
  -- 1) Freigeschaltete Extras: kommen ausschließlich aus Secret-Codes
  --    (einzige Einfüge-Stelle: account_redeem_secret_code). Auch Zeilen,
  --    deren source_code_id bereits NULL ist, stammen aus Codes.
  delete from public.account_entitlements;
  get diagnostics v_entitlements = row_count;

  -- 2) Einlöse-Protokoll (FK auf Codes mit ON DELETE RESTRICT → zuerst löschen).
  delete from public.secret_code_redemptions;
  get diagnostics v_redemptions = row_count;

  -- 3) Codes selbst.
  delete from public.secret_reward_codes;
  get diagnostics v_codes = row_count;

  raise notice 'Gelöscht: % Codes, % Einlösungen, % freigeschaltete Extras',
    v_codes, v_redemptions, v_entitlements;

  -- Nachvollziehbarkeit im bestehenden Admin-Audit-Log.
  insert into public.account_admin_audit (admin_username, target_username, action)
  values ('migration', 'secret-codes:alle', 'console:delete_all_secret_codes');
end $$;

commit;

-- Kontrolle (sollte dreimal 0 liefern):
-- select (select count(*) from public.secret_reward_codes) as codes,
--        (select count(*) from public.secret_code_redemptions) as redemptions,
--        (select count(*) from public.account_entitlements) as entitlements;
