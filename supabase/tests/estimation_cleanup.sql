-- Entfernt nur Testdaten von scripts/test-estimation-backend.mjs (Spieler-IDs „qa-est-…“).
select count(*) as test_antworten from public.estimation_daily_answers where player_key like 'pid:qa-est-%';
delete from public.estimation_daily_answers where player_key like 'pid:qa-est-%';
delete from public.game_rooms r where r.game = 'estimation' and r.host_player_id like 'qa-est-%';
-- Kontrolle: in Online-Runden darf nie eine Daily-Frage gezogen worden sein
select count(*) as daily_in_runden from private.estimation_room_rounds rr
  join public.estimation_questions q on q.id = rr.question_id where q.pool = 'daily';
