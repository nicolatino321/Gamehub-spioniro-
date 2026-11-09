-- Prüft sudoku_daily_* mit drei Testkonten (A+B befreundet, C nicht) – alles in einer Transaktion, die zurückgerollt wird.
-- Aufruf: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/tests/sudoku_daily.sql
begin;
do $$
declare ca text; cb text; cc text; ida uuid; idb uuid; idc uuid; fid uuid; r record; n int; today date := (now() at time zone 'Europe/Berlin')::date;
begin
  ca := account_register('qa_sd_a','QA A','AAAA'); cb := account_register('qa_sd_b','QA B','BBBB'); cc := account_register('qa_sd_c','QA C','CCCC');
  select id into ida from accounts where username='qa_sd_a'; select id into idb from accounts where username='qa_sd_b'; select id into idc from accounts where username='qa_sd_c';
  fid := social_friend_request('qa_sd_a','AAAA', idb);
  perform social_friend_respond('qa_sd_b','BBBB', fid, true);
  perform sudoku_daily_submit('qa_sd_b','BBBB', today, 100);
  perform sudoku_daily_submit('qa_sd_c','CCCC', today, 50);      -- kein Freund von A
  perform sudoku_daily_submit('qa_sd_a','AAAA', today, 140);
  perform sudoku_daily_submit('qa_sd_a','AAAA', today, 30);      -- zweite Meldung ändert nichts
  select count(*) into n from sudoku_daily_friends('qa_sd_a','AAAA', today);
  assert n = 2, 'A sieht sich + Freund B, nicht C (gesehen: ' || n || ')';
  select * into r from sudoku_daily_friends('qa_sd_a','AAAA', today) where is_me;
  assert r.user_id = ida, 'Profil-ID fehlt oder gehört zum falschen Account';
  assert r.seconds = 140, 'erste Zeit bleibt (' || r.seconds || ')';
  assert (select display_name from sudoku_daily_friends('qa_sd_a','AAAA', today) order by seconds limit 1) = 'QA B', 'Sortierung nach Zeit';
  select count(*) into n from sudoku_daily_friends('qa_sd_c','CCCC', today); assert n = 1, 'C sieht nur sich';
  begin perform sudoku_daily_submit('qa_sd_a','AAAA', today - 5, 100); assert false, 'altes Datum akzeptiert'; exception when others then assert sqlerrm like 'Daily-Ergebnis nur%', sqlerrm; end;
  begin perform sudoku_daily_submit('qa_sd_b','BBBB', today, 5); assert false, 'zu schnelle Zeit akzeptiert'; exception when others then assert sqlerrm = 'Ungültige Zeit', sqlerrm; end;
  begin perform sudoku_daily_friends('qa_sd_a','FALSCH', today); assert false, 'falscher Code akzeptiert'; exception when others then null; end;
  raise notice 'Sudoku-Daily-SQL OK';
end $$;
rollback;
