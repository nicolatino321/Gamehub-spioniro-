-- Prüft die Spiellogik von Zeichnen & Raten (62_draw_guess.sql) in einer Transaktion, die zurückgerollt wird.
-- Zeitabläufe werden simuliert, indem Fristen im Raum-State auf 0 gesetzt werden.
-- Aufruf: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/tests/draw_guess.sql
begin;
do $$
declare
  ta uuid := gen_random_uuid(); tb uuid := gen_random_uuid(); tc uuid := gen_random_uuid(); td uuid := gen_random_uuid();
  A text := 'qa-draw-a'; B text := 'qa-draw-b'; C text := 'qa-draw-c'; D text := 'qa-draw-d';
  rid uuid; code text; s jsonb; res jsonb; n int; pb int; pc int; st text;
begin
  select room_id, room_code into rid, code from public.draw_create(A, 'QA Anna', '🦊', ta, '{"rounds":1,"drawTime":60}');
  perform public.draw_join(code, B, 'QA Ben', '🐼', tb);
  perform public.draw_join(code, C, 'QA Cem', '🐸', tc);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'lobby' and (s#>>'{settings,rounds}')::int = 1 and (s#>>'{settings,drawTime}')::int = 60, 'Einstellungen beim Erstellen';
  assert s#>>array['profiles', B, 'n'] = 'QA Ben', 'Profil gespeichert';

  -- Generische RPCs sind für Draw-Räume gesperrt. (Das RPC-Flag gilt pro Transaktion; über PostgREST
  -- ist jeder Aufruf eine eigene Transaktion – hier im Test laufen alle in einer, daher zurücksetzen.)
  perform set_config('spioniro.draw_rpc', '', true);
  begin perform public.game_room_set_state(rid, A, ta, (select version from public.game_rooms where id = rid), '{"phase":"final"}'); assert false, 'freies State-Schreiben möglich';
  exception when others then assert sqlerrm like '%draw_*%', sqlerrm; end;
  begin perform public.game_room_join('draw', code, 'qa-draw-x', 'X'); assert false, 'game_room_join möglich';
  exception when others then assert sqlerrm like 'Beitritt nur über draw_join%', sqlerrm; end;
  begin perform public.draw_join(code, B, 'QA Ben', '', gen_random_uuid()); assert false, 'fremdes Token übernimmt aktive Sitzung';
  exception when others then assert sqlerrm like 'Du bist mit diesem Konto schon im Raum%', sqlerrm; end;

  -- Host-Rechte, Einstellungen, eigene Wörter
  begin perform public.draw_configure(rid, B, tb, '{"rounds":5}'); assert false, 'Gast konfiguriert';
  exception when others then assert sqlerrm = 'Nur der Host kann das.', sqlerrm; end;
  perform public.draw_configure(rid, A, ta, '{"rounds":99,"drawTime":77,"choices":3,"hints":true}');
  select state into s from public.game_rooms where id = rid;
  assert (s#>>'{settings,rounds}')::int = 10 and (s#>>'{settings,drawTime}')::int = 60, 'Einstellungen werden begrenzt/validiert';
  perform public.draw_configure(rid, A, ta, '{"rounds":1}');
  n := public.draw_set_custom(rid, A, ta, E'Apfelkuchen, apfelkuchen; X\nZaubertrank');
  assert n = 2, 'eigene Wörter: Dubletten/zu kurze entfernt (' || n || ')';
  assert public.draw_get_custom(rid, A, ta) = 'Apfelkuchen, Zaubertrank', 'eigene Wörter zurücklesen';
  perform public.draw_ready(rid, B, tb, true);
  assert (select (state#>>array['ready', B])::boolean from public.game_rooms where id = rid), 'Bereit-Status';

  -- Start
  begin perform public.draw_start(rid, B, tb); assert false, 'Gast startet'; exception when others then assert sqlerrm = 'Nur der Host kann das.', sqlerrm; end;
  perform public.draw_start(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'choose' and s->>'drawer' = A and (s->>'round')::int = 1, 'erster Zug: A wählt';
  assert jsonb_array_length(s->'players') = 3 and (s->>'choiceCount')::int = 3, 'drei Spieler, drei Vorschläge';
  assert not (s::text like '%Apfelkuchen%' or s::text like '%Zaubertrank%'), 'Wörter im öffentlichen State';
  assert (public.draw_get_secret(rid, B, tb)) ? 'choices' = false, 'Rater sieht Vorschläge';
  assert jsonb_array_length(public.draw_get_secret(rid, A, ta)->'choices') = 3, 'Zeichner sieht Vorschläge';

  -- Während der Wortwahl: Chat ja, Zeichner nein, Zeichnen nein
  assert public.draw_guess(rid, B, tb, 'Hallo zusammen')->>'result' = 'chat', 'Chat in der Wahlphase';
  assert public.draw_guess(rid, A, ta, 'psst')->>'result' = 'blocked', 'Zeichner chattet in der Wahlphase';
  begin perform public.draw_ops_add(rid, A, ta, 1, '[{"k":"c","i":1}]'); assert false, 'Zeichnen vor der Wortwahl';
  exception when others then assert sqlerrm = 'Du bist gerade nicht am Zeichnen.', sqlerrm; end;
  begin perform public.draw_choose(rid, B, tb, 1, 0); assert false, 'Rater wählt Wort'; exception when others then null; end;

  perform public.draw_choose(rid, A, ta, 1, 0);
  -- Wort für deterministische Tests festlegen
  update private.draw_turns set word = 'Elefant', alts = '{Dickhäuter}' where room_id = rid and turn_no = 1;
  perform set_config('spioniro.draw_rpc', '1', true);
  update public.game_rooms set state = state || jsonb_build_object('mask', '_______') where id = rid;
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'draw' and (s->>'drawTime')::int = 60 and jsonb_array_length(s->'hintTimes') = 2, 'Zeichenphase mit Hinweiszeiten';

  -- Zeichenrechte
  assert public.draw_ops_add(rid, A, ta, 1, '[{"k":"s","i":1,"g":0,"c":"#000000","w":4,"p":[1,2,3,4]},{"k":"u"}]') = 2, 'Ops schreiben';
  begin perform public.draw_ops_add(rid, B, tb, 1, '[{"k":"c","i":9}]'); assert false, 'Rater zeichnet'; exception when others then null; end;
  begin perform public.draw_ops_add(rid, A, ta, 1, '[{"k":"x"}]'); assert false, 'ungültige Op'; exception when others then assert sqlerrm = 'Ungültige Zeichendaten.', sqlerrm; end;
  begin perform public.draw_ops_add(rid, A, ta, 7, '[{"k":"c","i":2}]'); assert false, 'falscher Zug'; exception when others then null; end;

  -- Raten
  assert public.draw_guess(rid, A, ta, 'Elefant')->>'result' = 'blocked', 'Zeichner rät';
  assert public.draw_guess(rid, B, tb, 'noch einer')->>'result' = 'slow', 'Spam-Bremse (350 ms)';
  perform pg_sleep(0.4);
  assert public.draw_guess(rid, B, tb, 'Giraffe')->>'result' = 'wrong', 'falsche Antwort';
  assert exists (select 1 from public.draw_chat where room_id = rid and body = 'Giraffe' and vis = 'all'), 'falsche Antwort im Chat';
  perform pg_sleep(0.4);
  assert public.draw_guess(rid, B, tb, 'Elefnat')->>'result' = 'close', 'Tippfehler → fast richtig';
  assert not exists (select 1 from public.draw_chat where room_id = rid and body = 'Elefnat'), 'Fast-richtig-Antwort im Chat sichtbar';
  perform pg_sleep(0.4);
  res := public.draw_guess(rid, B, tb, '  ELEFANT ');
  assert res->>'result' = 'correct' and (res->>'place')::int = 1, 'richtig (Groß/klein, Leerzeichen) ' || res::text;
  pb := (res->>'points')::int;
  assert pb between 480 and 500, 'Punkte für schnellen Ersten: ' || pb;
  assert not exists (select 1 from public.draw_chat where room_id = rid and vis = 'all' and lower(body) like '%elefant%'), 'Lösung im öffentlichen Chat';
  assert exists (select 1 from public.draw_chat where room_id = rid and kind = 'correct' and player_id = B), 'Erraten-Meldung';
  perform pg_sleep(0.4);
  assert public.draw_guess(rid, B, tb, 'elefant')->>'result' = 'solvedChat', 'zweites Erraten wird nicht gewertet';
  select state into s from public.game_rooms where id = rid;
  assert (s#>>array['scores', B])::int = pb and (s#>>array['scores', A])::int = 50, 'keine Doppelwertung / Zeichner +50';

  -- Zeit vergeht: Restzeit 30 von 60 s → C bekommt (100 + 400 × 0,5) × 0,94 = 282
  update public.game_rooms set state = state || jsonb_build_object('deadline', private.draw_ms() + 30000) where id = rid;
  res := public.draw_guess(rid, C, tc, 'dickhäuter');
  assert res->>'result' = 'correct' and (res->>'place')::int = 2, 'Synonym akzeptiert ' || res::text;
  pc := (res->>'points')::int;
  assert pc between 280 and 283, 'Punkteformel Platz 2 bei halber Zeit: ' || pc;
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'turnEnd' and s#>>'{last,reason}' = 'all' and s#>>'{last,word}' = 'Elefant', 'alle erraten → Zugende mit Auflösung';
  assert (s#>>array['scores', A])::int = 200 and (s#>>'{last,drawerPoints}')::int = 200, 'Zeichner: 2 × 50 + 100 Bonus';
  assert (s#>>array['stats', A, 'hits'])::int = 2 and (s#>>array['stats', A, 'possible'])::int = 2 and (s#>>array['stats', B, 'guessed'])::int = 1, 'Statistik';
  assert (select score from public.game_room_members where room_id = rid and player_id = B) = pb, 'Punkte gespiegelt';

  -- Nächster Zug nach Ablauf der Anzeige
  update public.game_rooms set state = state || '{"deadline":0}' where id = rid;
  perform public.draw_sync(rid, C, tc);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'choose' and s->>'drawer' = B and (s->>'turn')::int = 2, 'Zeichnerwechsel zu B';

  -- Neue Spieler können während der Partie nicht beitreten, bekannte Mitglieder schon (Reconnect)
  begin perform public.draw_join(code, D, 'QA Dora', '', td); assert false, 'Beitritt während der Partie möglich';
  exception when others then assert sqlerrm like 'Die Partie läuft gerade%', sqlerrm; end;
  select status into st from public.draw_join(code, C, 'QA Cem', '', tc);
  assert st = 'player', 'Wiedereinstieg während der Partie';
  -- Wahlzeit läuft ab → automatische Wortwahl
  update public.game_rooms set state = state || '{"deadline":0}' where id = rid;
  perform public.draw_sync(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'draw' and s->>'drawer' = B, 'Auto-Wahl nach Ablauf';
  update private.draw_turns set word = 'Regenbogen', alts = '{}' where room_id = rid and turn_no = 2;
  -- Hinweis bei 50 %
  update public.game_rooms set state = state || jsonb_build_object('hintTimes', jsonb_build_array(0, private.draw_ms() + 99999), 'mask', '__________') where id = rid;
  perform public.draw_sync(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert (s->>'hints')::int = 1 and length(replace(s->>'mask', '_', '')) = 1, 'ein Buchstabe aufgedeckt: ' || (s->>'mask');

  -- Zeichner verlässt das Spiel → Zug wird übersprungen
  perform public.draw_leave(rid, B, tb);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'turnEnd' and s#>>'{last,reason}' = 'drawerLeft', 'Zeichner weg → Zugende';
  update public.game_rooms set state = state || '{"deadline":0}' where id = rid;
  perform public.draw_sync(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert s->>'drawer' = C and s->>'phase' = 'choose', 'C ist dran';

  -- C wählt, niemand errät, Zeit läuft ab → Runde 1 vorbei → Endstand
  perform public.draw_choose(rid, C, tc, (s->>'turn')::int, 1);
  update public.game_rooms set state = state || '{"deadline":0}' where id = rid;
  perform public.draw_sync(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'turnEnd' and s#>>'{last,reason}' = 'time' and (s#>>'{last,drawerPoints}')::int = 0, 'Zeit abgelaufen, Zeichner 0 Punkte';
  update public.game_rooms set state = state || '{"deadline":0}' where id = rid;
  perform public.draw_sync(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'final' and s->>'endReason' = 'done', 'Endstand nach einer Runde: ' || coalesce(s->>'phase', '?');

  -- Nach der Partie darf wieder beigetreten werden; der Host kann Spieler entfernen
  select status into st from public.draw_join(code, D, 'QA Dora', '', td);
  assert st = 'player', 'Beitritt nach der Partie';
  begin perform public.draw_kick(rid, C, tc, D); assert false, 'Gast entfernt'; exception when others then null; end;
  perform public.draw_kick(rid, A, ta, D);
  begin perform public.draw_join(code, D, 'QA Dora', '', td); assert false, 'Entfernter tritt wieder bei';
  exception when others then assert sqlerrm like 'Der Host hat dich%', sqlerrm; end;

  -- Noch einmal spielen
  perform public.draw_start(rid, A, ta);
  select state into s from public.game_rooms where id = rid;
  assert s->>'phase' = 'choose' and (s#>>array['scores', A])::int = 0, 'neue Partie, Punkte zurückgesetzt';
  raise notice 'Zeichnen-&-Raten-SQL OK (Punkte B=%, C=%)', pb, pc;
end $$;
rollback;
