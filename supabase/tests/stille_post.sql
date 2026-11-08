-- Prüft die Spiellogik von Bilder-Stille-Post (64_stille_post.sql) in einer Transaktion, die zurückgerollt wird.
-- Zeitabläufe werden simuliert, indem Fristen im Raum-State in die Vergangenheit gesetzt werden.
-- Aufruf: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/tests/stille_post.sql
begin;

-- Hilfen (nur in dieser Transaktion)
create or replace function pg_temp.tok(p text) returns uuid language sql immutable as $$ select md5('tel-test-' || p)::uuid $$;
create or replace function pg_temp.room_state(p uuid) returns jsonb language sql as $$ select state from public.game_rooms where id = p $$;
-- Frist abgelaufen simulieren
create or replace function pg_temp.expire(p uuid) returns void language plpgsql as $$
begin
  perform set_config('spioniro.tel_rpc', '1', true);
  update public.game_rooms set state = (state - 'startAt') || jsonb_build_object('deadline', 0) where id = p;
  perform set_config('spioniro.tel_rpc', '', true);
end $$;
-- Erwarteter Inhalt eines Beitrags (Geschichte i, Schritt k) – Texte als Marker, Zeichnungen mit Marker im Punkt
create or replace function pg_temp.txt(i int, k int) returns text language sql immutable as $$ select 'S' || i || '-K' || k $$;
create or replace function pg_temp.drw(i int, k int) returns jsonb language sql immutable as $$
  select jsonb_build_object('ops', jsonb_build_array(jsonb_build_object('k', 's', 'c', '#000000', 'w', 6, 'p', jsonb_build_array(i, k, i + 1, k + 1)))) $$;

-- Komplette Partie mit N Spielern; jeder gibt jeden Schritt ab. Prüft Zuordnung, Sichtbarkeit, Reihenfolge, Auflösung.
create or replace function pg_temp.full_game(n int) returns uuid language plpgsql as $$
declare rid uuid; code text; ids text[] := '{}'; p text; s jsonb; ord jsonb; t jsonb; k int; i int; stories int[]; seen int[];
  steps int; st jsonb; e jsonb; authors text[]; j int;
begin
  for i in 1..n loop ids := ids || ('qa-tel-' || n || '-' || i); end loop;
  select room_id, room_code into rid, code from public.tel_create(ids[1], 'QA 1', '', pg_temp.tok(ids[1]), '{"textTime":30,"drawTime":60,"present":true}');
  for i in 2..n loop perform public.tel_join(code, ids[i], 'QA ' || i, '', pg_temp.tok(ids[i])); end loop;
  if n < 3 then return rid; end if;
  perform set_config('spioniro.tel_rpc', '', true);
  begin perform public.tel_start(rid, ids[2], pg_temp.tok(ids[2])); assert false, 'Gast startet';
  exception when others then assert sqlerrm = 'Nur der Host kann das.', sqlerrm; end;
  perform public.tel_start(rid, ids[1], pg_temp.tok(ids[1]));
  s := pg_temp.room_state(rid); ord := s->'order';
  assert s->>'phase' = 'write' and (s->>'step')::int = 0, 'Startphase';
  assert jsonb_array_length(ord) = n and (s->>'steps')::int = n, format('Reihenfolge/Schritte bei %s Spielern', n);
  assert (s->>'startAt')::bigint > (s->>'phaseStart')::bigint, 'Countdown';
  steps := n;
  for k in 0..steps - 1 loop
    stories := '{}';
    for i in 0..n - 1 loop
      p := ord->>i;
      t := public.tel_get_task(rid, p, pg_temp.tok(p));
      assert (t->>'step')::int = k, 'Schritt im Auftrag';
      assert (t->>'story')::int = (((i - k) % n) + n) % n, format('Zuordnung Spieler %s Schritt %s', i, k);
      stories := stories || (t->>'story')::int;
      -- Sichtbarkeit: nur der unmittelbar vorherige Beitrag seiner Geschichte
      if k = 0 then assert not t ? 'prompt', 'Startsatz ohne Vorgabe';
      elsif k % 2 = 1 then assert t#>>'{prompt,text}' = pg_temp.txt((t->>'story')::int, k - 1) and t#>'{prompt,drawing}' = 'null'::jsonb, 'Zeichner sieht nur den letzten Satz';
      else assert t#>'{prompt,drawing,ops}' = pg_temp.drw((t->>'story')::int, k - 1)->'ops' and t#>'{prompt,text}' = 'null'::jsonb, 'Beschreiber sieht nur die letzte Zeichnung';
      end if;
      if k % 2 = 1 then perform public.tel_submit(rid, p, pg_temp.tok(p), k, null, pg_temp.drw((t->>'story')::int, k), true);
      else perform public.tel_submit(rid, p, pg_temp.tok(p), k, pg_temp.txt((t->>'story')::int, k), null, true); end if;
      perform set_config('spioniro.tel_rpc', '', true);
    end loop;
    select array_agg(x order by x) into seen from unnest(stories) x;
    assert seen = (select array_agg(g order by g) from generate_series(0, n - 1) g), format('Schritt %s ist keine Permutation', k);
    s := pg_temp.room_state(rid);
    if k < steps - 1 then assert (s->>'step')::int = k + 1, format('alle fertig → Schritt %s', k + 1); end if;
  end loop;
  assert s->>'phase' = 'reveal', 'nach dem letzten Schritt: Auflösung';
  -- Auflösung: nur Enthülltes ist abrufbar
  st := public.tel_get_story(rid, ids[2], pg_temp.tok(ids[2]), 0, 0);
  assert jsonb_array_length(st->'entries') = 1 and st#>>'{entries,0,text}' = pg_temp.txt(0, 0), 'Auflösung: nur Startsatz';
  assert jsonb_array_length(public.tel_get_story(rid, ids[2], pg_temp.tok(ids[2]), 1, 0)->'entries') = 0, 'noch nicht enthüllte Geschichte abrufbar';
  perform public.tel_reveal(rid, ids[1], pg_temp.tok(ids[1]), 'next'); perform set_config('spioniro.tel_rpc', '', true);
  assert (pg_temp.room_state(rid)#>>'{reveal,shown}')::int = 2, 'Weiter';
  assert not (pg_temp.room_state(rid)#>>'{reveal,auto}')::boolean, 'Präsentationsmodus: keine Diashow';
  -- Präsentationsmodus: nur weiter/zurück
  begin perform public.tel_reveal(rid, ids[1], pg_temp.tok(ids[1]), 'all'); assert false, 'weitere Optionen im Präsentationsmodus';
  exception when others then assert sqlerrm like 'Nur weiter oder zurück%', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  perform public.tel_reveal(rid, ids[1], pg_temp.tok(ids[1]), 'prev'); perform set_config('spioniro.tel_rpc', '', true);
  assert (pg_temp.room_state(rid)#>>'{reveal,shown}')::int = 1, 'Zurück';
  -- Komplett durchblättern: danach Endstand, jeder sieht alles
  for i in 1..n * steps + 2 loop
    exit when pg_temp.room_state(rid)->>'phase' <> 'reveal';
    perform public.tel_reveal(rid, ids[1], pg_temp.tok(ids[1]), 'next'); perform set_config('spioniro.tel_rpc', '', true);
  end loop;
  assert pg_temp.room_state(rid)->>'phase' = 'finished', 'ohne Abstimmung → Endstand';
  -- Kette: Autor von Schritt k = order[(i + k) mod N], jeder höchstens einmal, nie zweimal hintereinander
  for i in 0..n - 1 loop
    st := public.tel_get_story(rid, ids[1], pg_temp.tok(ids[1]), i, 0);
    authors := '{}';
    for j in 0..steps - 1 loop
      e := st->'entries'->j;
      assert (e->>'step')::int = j, 'Reihenfolge der Beiträge';
      assert e->>'author' = ord->>((i + j) % n), 'Autor der Kette';
      assert e->>'status' = 'done', 'Status';
      assert e->>'kind' = case when j % 2 = 1 then 'drawing' else 'text' end, 'Beitragstyp';
      assert (j % 2 = 1 and e->'drawing'->'ops' = pg_temp.drw(i, j)->'ops') or (j % 2 = 0 and e->>'text' = pg_temp.txt(i, j)), 'Inhalt';
      assert e->>'at' is not null, 'Zeitstempel';
      assert not (e->>'author' = any(authors)), 'doppelter Beitrag in einer Geschichte';
      authors := authors || (e->>'author');
    end loop;
  end loop;
  return rid;
end $$;

do $$
declare rid uuid; code text; s jsonb; t jsonb; ord jsonb; p text; i int; k int; r jsonb; e jsonb; st jsonb;
  A text := 'qa-tel-a'; B text := 'qa-tel-b'; C text := 'qa-tel-c'; D text := 'qa-tel-d';
begin
  -- ── Vollständige Partien mit 3, 8 und 20 Spielern ─────────────────────────
  perform pg_temp.full_game(3);
  perform pg_temp.full_game(8);
  perform pg_temp.full_game(20);
  raise notice '✓ 3, 8 und 20 Spieler: Zuordnung, Sichtbarkeit, Reihenfolge, Präsentationsmodus (nur weiter/zurück)';

  -- ── Rechte, Lobby, Einstellungen ───────────────────────────────────────
  select room_id, room_code into rid, code from public.tel_create(A, 'QA Anna', '', pg_temp.tok(A), '{"textTime":45,"drawTime":999,"steps":1}');
  s := pg_temp.room_state(rid);
  assert (s#>>'{settings,textTime}')::int = 45 and (s#>>'{settings,drawTime}')::int = 120 and (s#>>'{settings,steps}')::int = 2, 'Einstellungen normalisiert';
  perform set_config('spioniro.tel_rpc', '', true);
  begin perform public.game_room_set_state(rid, A, pg_temp.tok(A), (select version from public.game_rooms where id = rid), '{"phase":"reveal"}'); assert false, 'freies State-Schreiben möglich';
  exception when others then assert sqlerrm like '%tel_*%', sqlerrm; end;
  begin perform public.game_room_join('stille-post', code, 'qa-tel-x', 'X'); assert false, 'game_room_join möglich';
  exception when others then assert sqlerrm like 'Beitritt nur über tel_join%' or sqlerrm like '%Raum%', sqlerrm; end;
  perform public.tel_join(code, B, 'QA Ben', '', pg_temp.tok(B));
  perform set_config('spioniro.tel_rpc', '', true);
  begin perform public.tel_start(rid, A, pg_temp.tok(A)); assert false, 'Start mit 2 Spielern';
  exception when others then assert sqlerrm = 'Mindestens 3 Spieler nötig.', sqlerrm; end;
  begin perform public.tel_join(code, B, 'Dieb', '', gen_random_uuid()); assert false, 'fremdes Token übernimmt Sitzung';
  exception when others then assert sqlerrm like 'Du bist mit diesem Konto schon im Raum%', sqlerrm; end;
  begin perform public.tel_get_task(rid, B, gen_random_uuid()); assert false, 'Auftrag ohne Token';
  exception when others then assert sqlerrm = 'Kein Zugriff auf diesen Raum.', sqlerrm; end;
  perform public.tel_join(code, C, 'QA Cem', '', pg_temp.tok(C));
  perform public.tel_join(code, D, 'QA Dora', '', pg_temp.tok(D));
  perform public.tel_ready(rid, B, pg_temp.tok(B), true);
  assert (pg_temp.room_state(rid)#>>array['ready', B])::boolean, 'Bereit';
  perform public.tel_configure(rid, A, pg_temp.tok(A), '{"steps":0,"voting":true,"early":true}');
  perform set_config('spioniro.tel_rpc', '', true);
  begin perform public.tel_configure(rid, B, pg_temp.tok(B), '{"steps":3}'); assert false, 'Gast konfiguriert';
  exception when others then assert sqlerrm = 'Nur der Host kann das.', sqlerrm; end;
  begin perform public.tel_get_story(rid, A, pg_temp.tok(A), 0, 0); assert false, 'Geschichte vor der Auflösung';
  exception when others then assert sqlerrm like 'Die Geschichten werden erst%', sqlerrm; end;
  raise notice '✓ Rechte, Token, Lobby, Einstellungen';

  -- Ohne Zeitlimit: kein Ablauf; Host kann eine 30-s-Frist setzen
  declare r2 uuid; c2 text; s2 jsonb;
  begin
    select room_id, room_code into r2, c2 from public.tel_create('qa-tel-nt-a', 'NT A', '', pg_temp.tok('nt-a'), '{"noTimer":true}');
    perform public.tel_join(c2, 'qa-tel-nt-b', 'NT B', '', pg_temp.tok('nt-b'));
    perform public.tel_join(c2, 'qa-tel-nt-c', 'NT C', '', pg_temp.tok('nt-c'));
    perform public.tel_start(r2, 'qa-tel-nt-a', pg_temp.tok('nt-a')); perform set_config('spioniro.tel_rpc', '', true);
    s2 := pg_temp.room_state(r2);
    assert s2->'deadline' = 'null'::jsonb, 'ohne Zeitlimit keine Frist';
    perform public.tel_force(r2, 'qa-tel-nt-a', pg_temp.tok('nt-a')); perform set_config('spioniro.tel_rpc', '', true);
    s2 := pg_temp.room_state(r2);
    assert (s2->>'forced')::boolean and (s2->>'deadline')::bigint - (extract(epoch from clock_timestamp()) * 1000)::bigint between 29000 and 30100, 'Frist 30 s';
    perform public.tel_sync(r2, 'qa-tel-nt-a', pg_temp.tok('nt-a')); perform set_config('spioniro.tel_rpc', '', true);
    assert pg_temp.room_state(r2)->>'phase' = 'write', 'Frist läuft noch';
  end;
  raise notice '✓ Ohne Zeitlimit: Host-Frist lässt allen 30 Sekunden';

  -- ── Partie mit 4 Spielern: Zeitablauf, Entwürfe, Überspringen, Ersatzsatz ─
  perform public.tel_start(rid, A, pg_temp.tok(A));
  perform set_config('spioniro.tel_rpc', '', true);
  s := pg_temp.room_state(rid); ord := s->'order';
  assert (s->>'steps')::int = 4, 'automatisch: 4 Schritte';
  -- Schritt 0: Spieler 0 und 1 geben ab, Spieler 2 hat nur einen Entwurf, Spieler 3 schreibt nichts
  for i in 0..1 loop p := ord->>i; perform public.tel_submit(rid, p, pg_temp.tok(p), 0, 'Satz ' || i, null, true); perform set_config('spioniro.tel_rpc', '', true); end loop;
  p := ord->>2; r := public.tel_submit(rid, p, pg_temp.tok(p), 0, '  Entwurf   von   2 ', null, false);
  assert r->>'result' = 'saved', 'Entwurf';
  assert (public.tel_get_task(rid, p, pg_temp.tok(p))->>'draft') = 'Entwurf von 2', 'Entwurf nach Reconnect wiederhergestellt';
  p := ord->>0; r := public.tel_submit(rid, p, pg_temp.tok(p), 0, 'Überschreiben', null, true);
  assert r->>'result' = 'already', 'Abgabe überschrieben';
  begin p := ord->>3; perform public.tel_submit(rid, p, pg_temp.tok(p), 0, '   ', null, true); assert false, 'leere Abgabe';
  exception when others then assert sqlerrm = 'Schreib zuerst einen Satz.', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  assert pg_temp.room_state(rid)->>'phase' = 'write', 'Phase endet nicht vor Ablauf';
  perform pg_temp.expire(rid);
  perform public.tel_sync(rid, A, pg_temp.tok(A)); perform set_config('spioniro.tel_rpc', '', true);
  s := pg_temp.room_state(rid);
  assert s->>'phase' = 'draw' and (s->>'step')::int = 1, 'Zeitablauf → Zeichnen';
  p := ord->>3; r := public.tel_submit(rid, p, pg_temp.tok(p), 0, 'zu spät', null, true);
  assert r->>'result' = 'closed', 'Abgabe für vergangenen Schritt';
  -- Zeichner von Geschichte 2 bekommt den Entwurf, Zeichner von Geschichte 3 den Zufallssatz
  p := ord->>((2 + 1) % 4); t := public.tel_get_task(rid, p, pg_temp.tok(p));
  assert (t->>'story')::int = 2 and t#>>'{prompt,text}' = 'Entwurf von 2', 'Entwurf übernommen';
  p := ord->>((3 + 1) % 4); t := public.tel_get_task(rid, p, pg_temp.tok(p));
  assert (t->>'story')::int = 3 and char_length(t#>>'{prompt,text}') > 5, 'Zufallssatz für fehlenden Startsatz';
  -- Schritt 1: Zeichner von Geschichte 1 lässt aus (kein Entwurf), alle anderen zeichnen
  for i in 0..3 loop
    p := ord->>((i + 1) % 4);
    if i <> 1 then perform public.tel_submit(rid, p, pg_temp.tok(p), 1, null, pg_temp.drw(i, 1), true); perform set_config('spioniro.tel_rpc', '', true); end if;
  end loop;
  begin p := ord->>2; perform public.tel_submit(rid, p, pg_temp.tok(p), 1, null, '{"ops":[{"k":"x"}]}', false); assert false, 'ungültige Zeichnung';
  exception when others then assert sqlerrm = 'Ungültige Zeichnung.', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  -- Mit Zeitlimit kann der Host die Zeit der anderen nicht verkürzen
  begin perform public.tel_force(rid, A, pg_temp.tok(A)); assert false, 'Host verkürzt Zeit trotz Zeitlimit';
  exception when others then assert sqlerrm like 'Mit Zeitlimit endet die Runde von selbst%', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  perform pg_temp.expire(rid);
  perform public.tel_sync(rid, A, pg_temp.tok(A)); perform set_config('spioniro.tel_rpc', '', true);
  s := pg_temp.room_state(rid);
  assert s->>'phase' = 'describe' and (s->>'step')::int = 2, '→ Beschreiben';
  -- Beschreiber von Geschichte 1: keine Zeichnung vorhanden → letzter Satz, neu formulieren
  p := ord->>((1 + 2) % 4); t := public.tel_get_task(rid, p, pg_temp.tok(p));
  assert (t->>'story')::int = 1 and (t#>>'{prompt,rephrase}')::boolean and t#>>'{prompt,text}' = 'Satz 1', 'übersprungene Zeichnung → Satz neu formulieren';
  p := ord->>((0 + 2) % 4); t := public.tel_get_task(rid, p, pg_temp.tok(p));
  assert not (t#>>'{prompt,rephrase}')::boolean and t#>'{prompt,drawing,ops}' = pg_temp.drw(0, 1)->'ops', 'Beschreiber sieht Zeichnung';
  -- Schritt 2: Beschreiber von Geschichte 0 verlässt das Spiel, alle anderen geben ab → Phase endet sofort (alle aktiven fertig)
  p := ord->>((0 + 2) % 4);
  if p = A then
    -- Host geht: Host wandert weiter
    perform public.tel_leave(rid, p, pg_temp.tok(p));
  else
    perform public.tel_leave(rid, p, pg_temp.tok(p));
  end if;
  perform set_config('spioniro.tel_rpc', '', true);
  for i in 1..3 loop
    p := ord->>((i + 2) % 4); perform public.tel_submit(rid, p, pg_temp.tok(p), 2, 'Beschreibung ' || i, null, true); perform set_config('spioniro.tel_rpc', '', true);
  end loop;
  s := pg_temp.room_state(rid);
  assert s->>'phase' = 'draw' and (s->>'step')::int = 3, 'Abwesender blockiert nicht';
  -- Geschichte 0, Schritt 3: Zeichner bekommt den letzten gültigen Satz (Schritt 0), weil Schritt 2 übersprungen wurde
  p := ord->>((0 + 3) % 4); t := public.tel_get_task(rid, p, pg_temp.tok(p));
  assert t#>>'{prompt,text}' = 'Satz 0', 'übersprungene Beschreibung → letzter gültiger Satz';
  -- Rückkehr des Gegangenen mitten im Spiel
  p := ord->>((0 + 2) % 4);
  r := (select to_jsonb(x) from public.tel_join(code, p, 'Zurück', '', pg_temp.tok(p)) x);
  assert r->>'status' = 'player', 'Wiedereinstieg mitten im Spiel';
  perform set_config('spioniro.tel_rpc', '', true);
  begin perform public.tel_join(code, 'qa-tel-neu', 'Neu', '', gen_random_uuid()); assert false, 'Neuer Spieler mitten im Spiel';
  exception when others then assert sqlerrm like 'Die Partie läuft gerade%', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  for i in 0..3 loop
    p := ord->>((i + 3) % 4); perform public.tel_submit(rid, p, pg_temp.tok(p), 3, null, pg_temp.drw(i, 3), true); perform set_config('spioniro.tel_rpc', '', true);
  end loop;
  s := pg_temp.room_state(rid);
  assert s->>'phase' = 'reveal', 'Auflösung';
  -- Ohne Präsentationsmodus läuft die Auflösung automatisch – der Host kann nicht blättern
  p := (select host_player_id from public.game_rooms where id = rid);
  assert (s#>>'{reveal,auto}')::boolean and (s#>>'{reveal,next}') is not null, 'Auflösung läuft automatisch';
  begin perform public.tel_reveal(rid, p, pg_temp.tok(p), 'next'); assert false, 'Host blättert ohne Präsentationsmodus';
  exception when others then assert sqlerrm = 'Die Auflösung läuft automatisch.', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  assert jsonb_array_length(public.tel_get_story(rid, p, pg_temp.tok(p), 3, 0)->'entries') = 0, 'Geschichte 3 vor dem Enthüllen';
  -- Durchlauf simulieren (jeweils Wartezeit abgelaufen) → nach der letzten Geschichte von selbst zur Abstimmung
  for i in 1..30 loop
    exit when pg_temp.room_state(rid)->>'phase' <> 'reveal';
    perform set_config('spioniro.tel_rpc', '1', true);
    update public.game_rooms set state = jsonb_set(state, '{reveal,next}', '0') where id = rid;
    perform set_config('spioniro.tel_rpc', '', true);
    perform public.tel_sync(rid, p, pg_temp.tok(p)); perform set_config('spioniro.tel_rpc', '', true);
    if i = 1 then assert (pg_temp.room_state(rid)#>>'{reveal,shown}')::int = 2, 'automatisch weiter'; end if;
  end loop;
  s := pg_temp.room_state(rid);
  assert s->>'phase' = 'vote', 'Abstimmung nach automatischem Durchlauf';
  st := public.tel_get_story(rid, p, pg_temp.tok(p), 0, 0);
  assert (select array_agg(x->>'status' order by (x->>'step')::int) from jsonb_array_elements(st->'entries') x) = array['done','done','skipped','done'], 'Geschichte 0: übersprungene Beschreibung';
  begin perform public.tel_vote(rid, ord->>0, pg_temp.tok(ord->>0), 0); assert false, 'eigene Geschichte gewählt';
  exception when others then assert sqlerrm like 'Deine eigene Geschichte%', sqlerrm; end;
  perform set_config('spioniro.tel_rpc', '', true);
  perform public.tel_vote(rid, ord->>0, pg_temp.tok(ord->>0), 2); perform set_config('spioniro.tel_rpc', '', true);
  perform public.tel_vote(rid, ord->>0, pg_temp.tok(ord->>0), 1); perform set_config('spioniro.tel_rpc', '', true);   -- Stimme ändern
  assert public.tel_my_vote(rid, ord->>0, pg_temp.tok(ord->>0)) = 1, 'eigene Stimme';
  assert not (pg_temp.room_state(rid)::text like '%"counts"%'), 'Zwischenstand öffentlich';
  perform public.tel_vote(rid, ord->>1, pg_temp.tok(ord->>1), 2); perform set_config('spioniro.tel_rpc', '', true);
  perform public.tel_vote(rid, ord->>2, pg_temp.tok(ord->>2), 3); perform set_config('spioniro.tel_rpc', '', true);
  assert pg_temp.room_state(rid)->>'phase' = 'vote', 'Abstimmung wartet auf alle';
  perform public.tel_vote(rid, ord->>3, pg_temp.tok(ord->>3), 2); perform set_config('spioniro.tel_rpc', '', true);
  s := pg_temp.room_state(rid);
  assert s->>'phase' = 'finished' and s#>'{result,winners}' = '[2]'::jsonb and (s#>>'{result,counts,2}')::int = 2 and (s#>>'{result,votes}')::int = 4, 'Ergebnis: ' || (s->'result')::text;
  -- Alle Geschichten bleiben bis zum Ende verfügbar
  assert jsonb_array_length(public.tel_get_story(rid, p, pg_temp.tok(p), 3, 0)->'entries') = 4, 'Geschichten im Endstand';
  st := public.tel_get_story(rid, p, pg_temp.tok(p), 3, 0);
  assert st#>>'{entries,0,status}' = 'filler' and (st#>>'{entries,0,auto}')::boolean, 'Geschichte 3: Zufallssatz';
  st := public.tel_get_story(rid, p, pg_temp.tok(p), 2, 1);
  assert jsonb_array_length(st->'entries') = 3 and (st#>>'{entries,0,step}')::int = 1, 'Nachladen ab Schritt';
  -- Noch einmal: alte Beiträge weg, neue Reihenfolge
  perform public.tel_start(rid, p, pg_temp.tok(p)); perform set_config('spioniro.tel_rpc', '', true);
  assert (select count(*) from private.tel_entries where room_id = rid) = 0, 'Neustart räumt Beiträge';
  raise notice '✓ Zeitablauf, Entwurf, Ersatzsatz, Überspringen, Verlassen/Wiedereinstieg, automatische Auflösung, Abstimmung, Neustart';
end $$;
rollback;
