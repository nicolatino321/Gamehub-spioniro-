-- Prüft: Die Mitteilung „Freundschaftsanfrage“ verschwindet, sobald die Anfrage beantwortet ist (annehmen, ablehnen,
-- gegenseitige Anfrage) – sie kann danach also nicht erneut aufpoppen. Läuft in einer Transaktion, die zurückgerollt wird.
-- Aufruf: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/tests/social_friend_request_notifications.sql
begin;
do $$
declare a uuid; b uuid; c uuid; fid uuid; n int;
begin
  insert into accounts(username, display_name, code_hash) values ('qa_fr_a', 'QA A', extensions.crypt('AB12', extensions.gen_salt('bf', 4))) returning id into a;
  insert into accounts(username, display_name, code_hash) values ('qa_fr_b', 'QA B', extensions.crypt('AB12', extensions.gen_salt('bf', 4))) returning id into b;
  insert into accounts(username, display_name, code_hash) values ('qa_fr_c', 'QA C', extensions.crypt('AB12', extensions.gen_salt('bf', 4))) returning id into c;

  -- Annehmen: Anfrage-Mitteilung bei B weg, A bekommt „angenommen“
  fid := social_friend_request('qa_fr_a', 'AB12', b);
  select count(*) into n from social_notifications_get('qa_fr_b', 'AB12', 50) x where x.type = 'friend_request';
  assert n = 1, 'Anfrage-Mitteilung fehlt';
  perform social_friend_respond('qa_fr_b', 'AB12', fid, true);
  select count(*) into n from notifications where user_id = b and type = 'friend_request';
  assert n = 0, 'Anfrage-Mitteilung nach dem Annehmen noch da';
  select count(*) into n from social_notifications_get('qa_fr_a', 'AB12', 50) x where x.type = 'friend_accepted';
  assert n = 1, '„angenommen“ fehlt';

  -- Ablehnen: ebenfalls weg
  fid := social_friend_request('qa_fr_c', 'AB12', b);
  perform social_friend_respond('qa_fr_b', 'AB12', fid, false);
  select count(*) into n from notifications where user_id = b and type = 'friend_request';
  assert n = 0, 'Anfrage-Mitteilung nach dem Ablehnen noch da';

  -- Gegenseitige Anfrage (C fragt A, A fragt C → automatisch angenommen): A's offene Mitteilung weg
  fid := social_friend_request('qa_fr_c', 'AB12', a);
  perform social_friend_request('qa_fr_a', 'AB12', c);
  select count(*) into n from notifications where user_id = a and type = 'friend_request';
  assert n = 0, 'Anfrage-Mitteilung nach gegenseitiger Anfrage noch da';
  raise notice '✓ Freundschaftsanfrage-Mitteilung verschwindet nach Annehmen, Ablehnen und gegenseitiger Anfrage';
end $$;
rollback;
