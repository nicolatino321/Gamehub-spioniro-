-- Schach und Schiffe versenken auf 6-stellige Register-Codes umstellen (Quelle: supabase/schema/63_room_codes.sql).
-- ERST ZUSAMMEN MIT DEM FRONTEND-DEPLOY einspielen: Die alten Eingabefelder (maxlength 4) können
-- 6-stellige Codes nicht annehmen. Setzt 20261108220000_room_codes.sql voraus.
create or replace function public.chess_gen_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('chess') $$;

create or replace function public._battleships_gen_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('battleships') $$;

revoke execute on function public._battleships_gen_code(), public.chess_gen_code() from public, anon, authenticated;
-- chess_create_room läuft ohne security definer und ruft chess_gen_code als Aufrufer auf
grant execute on function public.chess_gen_code() to anon, authenticated;
