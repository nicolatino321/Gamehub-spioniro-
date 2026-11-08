-- Raumcodes für alle Spiele: immer 6 Zeichen (A–Z ohne I/O, Ziffern 2–9), zufällig und NIE doppelt.
--
-- private.room_codes merkt sich jeden jemals vergebenen Code (wird nie geleert). Ein Code kann deshalb
-- auch nach dem Löschen seines Raums nicht erneut vergeben werden – Einladungslinks/QR-Codes alter
-- Räume führen nie in einen fremden neuen Raum. Vorrat: 32^6 ≈ 1,07 Mrd. Codes.
--
--   • Server-Spiele (game_rooms: Schätzfragen, 4 Gewinnt, Spion, Zeichnen & Raten, Party; Schach;
--     Schiffe versenken) erzeugen Codes über ihre bisherigen Generatorfunktionen – diese ziehen jetzt
--     aus dem Register (gleiche Signaturen, gleiche Aufrufer).
--   • Spiele, deren Browser den Raum selbst anlegt (UNO, Memory, Turbo Rush), holen den Code über
--     public.room_code_new(p_game) statt ihn per Math.random zu würfeln.
--
-- Ersetzt game_room_code (55), chess_gen_code (10) und _battleships_gen_code (20). Idempotent.

create schema if not exists private;

create table if not exists private.room_codes (
  code text primary key check (code ~ '^[A-Z2-9]{6}$'),
  game text not null,
  created_at timestamptz not null default now()
);
alter table private.room_codes enable row level security;
revoke all on private.room_codes from public, anon, authenticated;

-- Bereits existierende Codes übernehmen, damit kein neuer Code einem bestehenden Raum gleicht
do $$
declare t record;
begin
  for t in select * from (values ('game_rooms','code','game_rooms'), ('chess_rooms','code','chess'), ('battleships_rooms','code','battleships'),
                                 ('uno_rooms','code','uno'), ('race_lobbies','code','turborush'), ('poker_rooms','code','poker'), ('lobbies','code','spioniro-alt')) v(tbl, col, game)
  loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('insert into private.room_codes(code, game) select distinct upper(%I), %L from public.%I where upper(%I) ~ ''^[A-Z2-9]{6}$'' on conflict do nothing',
                     t.col, t.game, t.tbl, t.col);
    end if;
  end loop;
end $$;

create or replace function private.room_code_issue(p_game text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int; tries int := 0; b bytea;
begin
  loop
    tries := tries + 1;
    b := extensions.gen_random_bytes(6); c := '';
    for i in 0..5 loop c := c || substr(chars, 1 + (get_byte(b, i) % 32), 1); end loop;   -- 256 % 32 = 0 → gleichverteilt
    insert into private.room_codes(code, game) values (c, left(coalesce(nullif(trim(p_game), ''), '?'), 24)) on conflict do nothing;
    if found then return c; end if;
    if tries > 60 then raise exception 'Kein freier Raumcode gefunden – bitte erneut versuchen.'; end if;
  end loop;
end $$;

-- Für Spiele, deren Browser den Raum selbst anlegt
create or replace function public.room_code_new(p_game text) returns text
language plpgsql volatile security definer set search_path='' as $$
begin
  if p_game not in ('memory', 'uno', 'turborush') then raise exception 'Unbekanntes Spiel'; end if;
  return private.room_code_issue(p_game);
end $$;

-- Bestehende Generatoren auf das Register umstellen (Signaturen unverändert)
create or replace function public.game_room_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('game_rooms') $$;

create or replace function public.chess_gen_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('chess') $$;

create or replace function public._battleships_gen_code() returns text
language sql volatile security definer set search_path='' as $$ select private.room_code_issue('battleships') $$;

revoke execute on function private.room_code_issue(text) from public, anon, authenticated;
revoke execute on function public.game_room_code(), public._battleships_gen_code(), public.room_code_new(text), public.chess_gen_code() from public, anon, authenticated;
grant execute on function public.room_code_new(text) to anon, authenticated;
-- chess_create_room läuft ohne security definer und ruft chess_gen_code als Aufrufer auf
grant execute on function public.chess_gen_code() to anon, authenticated;
