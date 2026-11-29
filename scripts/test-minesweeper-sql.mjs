// Minesweeper: Server-Tests gegen PostgreSQL (supabase/schema/78_minesweeper.sql).
//   1. Parität: private.mines_apply rechnet jeden Zug exakt wie games/minesweeper/logic.js (Flood-Fill, Flaggen, Chording, Treffer);
//      private.mines_solvable urteilt wie MinesLogic.solvable; Server-Felder sind laut JS-Löser ohne Raten lösbar.
//   2. Abläufe: gewertetes Einzelspiel (sicherer Start, Geheimhaltung der Minen, Zeitprüfung, Statistik, Bestenliste),
//      Matchmaking, identische Felder, gleichzeitiger Start, faire Siegermittlung bei fast gleichzeitigem Lösen,
//      Minen beider Spieler, Aufgeben, Verbindungsabbruch, Zeitlimit, Revanche, private Räume, Bestenlisten-Bann.
// Alles läuft in EINER Transaktion mit ROLLBACK – die Datenbank wird nicht verändert.
//
// Aufruf: node scripts/test-minesweeper-sql.mjs
//   psql-Befehl über MINES_PSQL anpassbar (Standard: Raspberry Pi per SSH, siehe Projektdoku).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../games/minesweeper/logic.js');
const PSQL = process.env.MINES_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres';
const schema = readFileSync(new URL('../supabase/schema/78_minesweeper.sql', import.meta.url), 'utf8');
const bans = readFileSync(new URL('../supabase/schema/77_account_bans.sql', import.meta.url), 'utf8');

// ── 1. Paritätsfälle ──────────────────────────────────────────────────────────
const cases = [];
const sizes = [[9, 9, 10], [16, 16, 40], [30, 16, 99], [7, 5, 12], [12, 4, 30]];
for (let s = 0; s < 40; s++) {
  const [w, h, m] = sizes[s % sizes.length], n = w * h, r = L.rng(1000 + s);
  const mines = L.generate(w, h, m, Math.floor(r() * n), r), cnt = L.counts(w, h, mines);
  let rev = new Uint8Array(n);
  for (let step = 0; step < 8; step++) {
    const hidden = [...Array(n).keys()].filter(i => !rev[i]);
    if (!hidden.length) break;
    const flags = hidden.filter(() => r() < 0.12);
    let action = 'reveal', cell = hidden[Math.floor(r() * hidden.length)];
    if (step > 0 && r() < 0.35) {
      const nums = [...Array(n).keys()].filter(i => rev[i] && cnt[i] > 0);
      if (nums.length) {
        action = 'chord'; cell = nums[Math.floor(r() * nums.length)];
        // Meist korrekte Flaggen um die Zahl, manchmal falsche → Treffer möglich
        L.nbrs(w, h, cell).forEach(q => { if (!rev[q] && (mines[q] ? r() < 0.9 : r() < 0.1)) flags.push(q); });
      }
    } else if (r() < 0.15) cell = [...Array(n).keys()].find(i => mines[i] && !rev[i]) ?? cell;   // gelegentlich eine Mine
    const js = L.apply(w, h, mines, rev, action, cell, flags, cnt);
    cases.push({ w, h, mines: Array.from(mines).join(''), rev: Array.from(rev).join(''), action, cell, flags: [...new Set(flags)], js });
    if (js.hit === null) rev = js.rev;
  }
}
assert.ok(cases.some(c => c.js.hit !== null) && cases.some(c => c.action === 'chord' && c.js.changed), 'Fälle decken Treffer und Chording ab');

const arr = a => a.length ? `array[${a.join(',')}]::integer[]` : `'{}'::integer[]`;
let sql = `\\set ON_ERROR_STOP on\n\\pset format unaligned\n\\pset tuples_only on\nbegin;\nset local client_min_messages = warning;\n${schema}\n${bans}\n`;
cases.forEach((c, i) => {
  sql += `select 'p${i}|' || private.mines_apply(${c.w}, ${c.h}, '${c.mines}', '${c.rev}', '${c.action}', ${c.cell}, ${arr(c.flags)})::text;\n`;
});
// Generierung: Minenzahl + freies Startfeld (+ Nachbarn)
sql += `select 'gen|' || (select count(*) from (select private.mines_generate(30, 16, 99, 245) g from generate_series(1, 50)) x
  where length(replace(g, '0', '')) <> 99 or substr(g, 246, 1) <> '0' or exists (select 1 from unnest(private.mines_nbrs(30, 16, 245)) q where substr(g, q + 1, 1) <> '0'));\n`;

// Ohne Raten: Löser-Parität (gewöhnliche Felder, teils nur mit Raten lösbar) und Server-Felder aller Schwierigkeiten
const solveCases = [];
for (let s = 0; s < 60; s++) {
  const [w, h, m] = sizes[s % sizes.length], r = L.rng(5000 + s), start = Math.floor(r() * w * h);
  const mines = L.generate(w, h, m, start, r);
  solveCases.push({ w, h, m, start, mines: Array.from(mines).join(''), js: L.solvable(w, h, m, mines, start) });
}
assert.ok(solveCases.some(c => c.js) && solveCases.some(c => !c.js), 'Löser-Fälle: lösbar und nicht lösbar');
solveCases.forEach((c, i) => { sql += `select 's${i}|' || private.mines_solvable(${c.w}, ${c.h}, ${c.m}, '${c.mines}', ${c.start})::text;\n`; });
const genCases = [];
for (const d of Object.values(L.DIFFS)) for (let s = 0; s < 8; s++) genCases.push({ w: d.w, h: d.h, m: d.m, start: (s * 53 + 7) % (d.w * d.h) });
genCases.forEach((c, i) => { sql += `select 'g${i}|' || private.mines_generate(${c.w}, ${c.h}, ${c.m}, ${c.start});\n`; });

// ── 2. Abläufe (Assertions in PL/pgSQL; Fehler bricht ab) ─────────────────────
sql += String.raw`
set local search_path = public, extensions;
delete from public.mines_queue;
insert into public.accounts (username, display_name, code_hash) values
  ('ms_test_a', 'Minnie', crypt('AB12', gen_salt('bf'))),
  ('ms_test_b', 'Boris', crypt('CD34', gen_salt('bf'))),
  ('ms_test_c', 'Carla', crypt('EF56', gen_salt('bf')));

create function pg_temp.solve(p_run uuid, p_token uuid, p_ms integer) returns jsonb language plpgsql as $f$
declare r private.mines_runs; res jsonb; i integer;
begin
  select * into r from private.mines_runs where id = p_run;
  for i in 0 .. r.w * r.h - 1 loop
    select * into r from private.mines_runs where id = p_run;
    exit when r.status <> 'playing';
    if substr(r.mines, i + 1, 1) = '0' and substr(r.rev, i + 1, 1) = '0' then
      res := public.mines_act(p_run, p_token, 'reveal', i, '{}', p_ms);
    end if;
  end loop;
  return res;
end $f$;
create function pg_temp.mine_of(p_run uuid) returns integer language sql as $f$
  select min(g.i - 1) from private.mines_runs r, generate_series(1, r.w * r.h) g(i) where r.id = p_run and substr(r.mines, g.i, 1) = '1' $f$;
create function pg_temp.safe_hidden(p_run uuid) returns integer language sql as $f$
  select min(g.i - 1) from private.mines_runs r, generate_series(1, r.w * r.h) g(i) where r.id = p_run and substr(r.mines, g.i, 1) = '0' and substr(r.rev, g.i, 1) = '0' $f$;
-- Startzeitpunkt eines Matches in die Vergangenheit schieben (Countdown vorbei)
create function pg_temp.start(p_match uuid, p_ago interval) returns void language sql as $f$
  update public.mines_matches set start_at = clock_timestamp() - p_ago, deadline = clock_timestamp() - p_ago + interval '4 minutes', p1_seen = clock_timestamp(), p2_seen = clock_timestamp() where id = p_match;
  update private.mines_runs set started_at = clock_timestamp() - p_ago where match_id = p_match $f$;
create function pg_temp.rematch(p_old uuid) returns uuid language plpgsql as $f$
declare a private.mines_runs; b private.mines_runs; res jsonb;
begin
  select * into a from private.mines_runs where match_id = p_old and seat = 1;
  select * into b from private.mines_runs where match_id = p_old and seat = 2;
  perform public.mines_rematch(a.id, a.token, true);
  res := public.mines_rematch(b.id, b.token, true);
  return (res->'match'->>'next_match_id')::uuid;
end $f$;

do $t$
declare
  a uuid; b uuid; c uuid; run jsonb; res jsonb; rid uuid; tok uuid; r private.mines_runs; st public.mines_stats;
  q jsonb; ra jsonb; rb jsonb; mid uuid; mt public.mines_matches; ar private.mines_runs; br private.mines_runs; m2 uuid; i integer; cnt integer;
  room jsonb; v_code text; lb jsonb; failed boolean;
begin
  select id into a from public.accounts where username = 'ms_test_a';
  select id into b from public.accounts where username = 'ms_test_b';
  select id into c from public.accounts where username = 'ms_test_c';

  -- ═══ Einzelspiel ═══
  run := public.mines_solo_start('ms_test_a', 'AB12', 'beginner');
  assert run->>'status' = 'ready' and jsonb_typeof(run->'mines') = 'null', 'Start: bereit, keine Minen sichtbar';
  rid := (run->>'id')::uuid; tok := (run->>'token')::uuid;
  assert (select mines from private.mines_runs where id = rid) is null, 'Minen erst beim ersten Klick';
  res := public.mines_act(rid, tok, 'reveal', 40, '{}', 0);
  select * into r from private.mines_runs where id = rid;
  assert substr(r.mines, 41, 1) = '0' and not exists (select 1 from unnest(private.mines_nbrs(9, 9, 40)) n where substr(r.mines, n + 1, 1) = '1'), 'erstes Feld + Nachbarn sicher';
  assert jsonb_array_length(res->'cells') >= 9, 'erstes Feld ist eine 0 und öffnet einen Bereich';
  assert res->>'status' = 'won' or jsonb_typeof(res->'mines') = 'null', 'laufend: Minen bleiben geheim';
  failed := false; begin perform public.mines_act(rid, gen_random_uuid(), 'reveal', 0, '{}', 0); exception when others then failed := true; end;
  assert failed, 'falscher Token wird abgelehnt';
  failed := false; begin perform public.mines_act(rid, tok, 'reveal', 81, '{}', 0); exception when others then failed := true; end;
  assert failed, 'ungültiges Feld wird abgelehnt';
  -- Flaggen: geflaggtes Feld wird nicht aufgedeckt
  i := pg_temp.safe_hidden(rid);
  if i is not null then
    res := public.mines_act(rid, tok, 'reveal', i, array[i], 0);
    assert jsonb_array_length(res->'cells') = 0, 'geflaggtes Feld bleibt zu';
  end if;
  -- 12 s gespielt; Client meldet 11,9 s → wird übernommen
  update private.mines_runs set started_at = clock_timestamp() - interval '12 seconds' where id = rid;
  res := pg_temp.solve(rid, tok, 11900);
  assert res->>'status' = 'won', 'Einzelspiel gelöst';
  assert (res->>'official_ms')::integer = 11900, 'Client-Zeit innerhalb der Toleranz übernommen';
  assert jsonb_array_length(res->'mines') = 10 and (res->>'record')::boolean, 'Sieg: Minenliste + Rekord';
  select * into st from public.mines_stats where user_id = a and difficulty = 'beginner';
  assert st.games = 1 and st.wins = 1 and st.best_ms = 11900, 'Statistik nach Sieg';
  -- Manipulierte Zeit (1 s gemeldet, 20 s gespielt) → Serverzeit − 500 ms
  run := public.mines_solo_start('ms_test_a', 'AB12', 'beginner');
  rid := (run->>'id')::uuid; tok := (run->>'token')::uuid;
  perform public.mines_act(rid, tok, 'reveal', 0, '{}', 0);
  update private.mines_runs set started_at = clock_timestamp() - interval '20 seconds' where id = rid;
  res := pg_temp.solve(rid, tok, 1000);
  assert (res->>'official_ms')::integer between 19400 and 19700, 'zu kleine Client-Zeit wird auf Servermessung geklemmt: ' || (res->>'official_ms');
  assert not (res->>'record')::boolean, 'kein Rekord mit langsamerer Zeit';
  -- Niederlage
  run := public.mines_solo_start('ms_test_a', 'AB12', 'beginner');
  rid := (run->>'id')::uuid; tok := (run->>'token')::uuid;
  perform public.mines_act(rid, tok, 'reveal', 0, '{}', 0);
  i := pg_temp.mine_of(rid);
  res := public.mines_act(rid, tok, 'reveal', i, '{}', 500);
  assert res->>'status' = 'lost' and (res->>'hit')::integer = i and jsonb_array_length(res->'mines') = 10, 'Mine: verloren, Minen sichtbar';
  res := public.mines_act(rid, tok, 'reveal', pg_temp.safe_hidden(rid), '{}', 600);
  assert res->>'status' = 'lost' and jsonb_array_length(res->'cells') = 0, 'nach Spielende keine Züge';
  -- Abbruch einer begonnenen Runde zählt als Niederlage, unbegonnene nicht
  run := public.mines_solo_start('ms_test_a', 'AB12', 'beginner');
  perform public.mines_act((run->>'id')::uuid, (run->>'token')::uuid, 'reveal', 0, '{}', 0);
  run := public.mines_solo_start('ms_test_a', 'AB12', 'beginner');
  run := public.mines_solo_start('ms_test_a', 'AB12', 'expert');
  select * into st from public.mines_stats where user_id = a and difficulty = 'beginner';
  assert st.games = 4 and st.wins = 2 and st.losses = 2, 'Statistik: Abbruch nach Start = Niederlage (' || st.games || '/' || st.wins || '/' || st.losses || ')';
  assert (public.mines_profile('ms_test_a', 'AB12')->'solo'->>'difficulty') = 'expert', 'Profil zeigt laufende Runde';
  -- Wiederaufnahme liefert nur aufgedeckte Felder
  rid := (run->>'id')::uuid; tok := (run->>'token')::uuid;
  perform public.mines_act(rid, tok, 'reveal', 200, '{}', 0);
  res := public.mines_run_state(rid, tok);
  assert jsonb_typeof(res->'mines') = 'null' and jsonb_array_length(res->'cells') = (res->>'revealed')::integer, 'Neuladen: nur offene Felder, keine Minen';
  -- Bestenliste
  lb := public.mines_leaderboard('ms_test_a', 'AB12', 'beginner', 'global', 100, 0);
  assert (lb->'me'->>'value')::numeric = 11900, 'eigene Bestzeit in der Bestenliste';
  lb := public.mines_leaderboard(null, null, 'expert', 'global', 10, 0);
  assert not exists (select 1 from jsonb_array_elements(lb->'rows') x where x->>'username' = 'ms_test_a'), 'ohne Sieg kein Expertenplatz';
  failed := false; begin perform public.mines_leaderboard(null, null, 'beginner', 'friends', 10, 0); exception when others then failed := true; end;
  assert failed, 'Freunde-Liste nur angemeldet';

  -- ═══ Matchmaking + Duell ═══
  q := public.mines_queue_join('ms_test_a', 'AB12', 'beginner');
  assert q->>'status' = 'waiting' and (q->>'waiting')::integer = 1, 'A wartet';
  q := public.mines_queue_join('ms_test_a', 'AB12', 'beginner');
  assert q->>'status' = 'waiting', 'erneuter Herzschlag: weiter wartend, keine Selbstpaarung';
  q := public.mines_queue_join('ms_test_c', 'EF56', 'expert');
  assert q->>'status' = 'waiting', 'andere Schwierigkeit wird nicht gepaart';
  q := public.mines_queue_join('ms_test_b', 'CD34', 'beginner');
  assert q->>'status' = 'matched', 'B wird mit A gepaart';
  rb := q->'run';
  q := public.mines_queue_join('ms_test_a', 'AB12', 'beginner');
  assert q->>'status' = 'matched' and q->'run'->>'match_id' = rb->>'match_id', 'A findet dasselbe Match';
  ra := q->'run';
  perform public.mines_queue_leave('ms_test_c', 'EF56');
  mid := (ra->>'match_id')::uuid;
  select * into mt from public.mines_matches where id = mid;
  select * into ar from private.mines_runs where id = (ra->>'id')::uuid;
  select * into br from private.mines_runs where id = (rb->>'id')::uuid;
  assert ar.mines = br.mines and ar.rev = br.rev, 'beide Spieler: identisches Feld und Startfeld';
  assert substr(ar.mines, mt.opening + 1, 1) = '0' and substr(ar.rev, mt.opening + 1, 1) = '1', 'Startfeld sicher und für beide offen';
  assert mt.start_at > clock_timestamp() + interval '4 seconds', 'gemeinsamer Start mit Countdown';
  assert mt.p1_progress = mt.p2_progress and mt.p1_progress > 0, 'gleicher Startfortschritt';
  res := public.mines_match_sync(ar.id, ar.token, true);
  assert jsonb_array_length(res->'run'->'cells') = 0, 'vor dem Start keine Felder';
  failed := false; begin perform public.mines_act(ar.id, ar.token, 'reveal', pg_temp.safe_hidden(ar.id), '{}', 0); exception when others then failed := true; end;
  assert failed, 'Züge vor dem Start werden abgelehnt';
  assert not exists (select 1 from jsonb_each(to_jsonb(mt)) e where e.key ilike '%mine%' and e.key <> 'm'), 'öffentliche Match-Zeile ohne Minen';
  -- Start; fast gleichzeitig gelöst: A meldet 9,8 s, B danach 9,6 s → B gewinnt (Zeit entscheidet, nicht Ankunft)
  perform pg_temp.start(mid, interval '10 seconds');
  res := public.mines_match_sync(ar.id, ar.token, true);
  assert jsonb_array_length(res->'run'->'cells') > 0, 'nach dem Start: Startfeld sichtbar';
  res := pg_temp.solve(ar.id, ar.token, 9800);
  assert res->>'status' = 'won' and res->'match'->>'status' = 'running', 'A gelöst, Ergebnis wartet auf Toleranzfenster';
  res := pg_temp.solve(br.id, br.token, 9600);
  select * into mt from public.mines_matches where id = mid;
  assert mt.status = 'done' and mt.winner = br.seat and mt.reason = 'solved', 'schnellere Zeit gewinnt trotz späterer Ankunft (Sieger ' || coalesce(mt.winner::text, '–') || ')';
  assert mt.p1_ms is not null and mt.p2_ms is not null, 'beide Zeiten gespeichert';
  assert (select duel_wins from public.mines_stats where user_id = b and difficulty = 'beginner') = 1
     and (select duel_losses from public.mines_stats where user_id = a and difficulty = 'beginner') = 1, 'Duell-Statistik';
  -- Revanche → beide Minen = unentschieden
  m2 := pg_temp.rematch(mid);
  assert m2 is not null, 'Revanche erzeugt neues Match';
  select * into mt from public.mines_matches where id = m2;
  assert mt.p1 = b and mt.p2 = a, 'Revanche mit getauschten Seiten';
  perform pg_temp.start(m2, interval '3 seconds');
  select * into ar from private.mines_runs where match_id = m2 and user_id = a;
  select * into br from private.mines_runs where match_id = m2 and user_id = b;
  res := public.mines_act(ar.id, ar.token, 'reveal', pg_temp.mine_of(ar.id), '{}', 2000);
  assert res->>'status' = 'lost' and res->'match'->>'status' = 'running', 'A trifft Mine – B spielt weiter';
  res := public.mines_act(br.id, br.token, 'reveal', pg_temp.safe_hidden(br.id), '{}', 2500);
  assert res->>'status' = 'playing', 'B kann weiterspielen';
  res := public.mines_act(br.id, br.token, 'reveal', pg_temp.mine_of(br.id), '{}', 2600);
  select * into mt from public.mines_matches where id = m2;
  assert mt.status = 'done' and mt.winner = 0 and mt.reason = 'draw', 'beide Minen = unentschieden';
  -- Verbindungsabbruch
  mid := pg_temp.rematch(m2);
  perform pg_temp.start(mid, interval '3 seconds');
  select * into ar from private.mines_runs where match_id = mid and user_id = a;
  update public.mines_matches set p2_seen = clock_timestamp() - interval '60 seconds' where id = mid and p2 = b;
  update public.mines_matches set p1_seen = clock_timestamp() - interval '60 seconds' where id = mid and p1 = b;
  res := public.mines_match_sync(ar.id, ar.token, false);
  assert res->'match'->>'status' = 'done' and (res->'match'->>'winner')::integer = ar.seat and res->'match'->>'reason' = 'disconnect', 'Verbindung weg = Niederlage';
  -- Aufgeben
  m2 := pg_temp.rematch(mid);
  perform pg_temp.start(m2, interval '3 seconds');
  select * into ar from private.mines_runs where match_id = m2 and user_id = a;
  select * into br from private.mines_runs where match_id = m2 and user_id = b;
  perform public.mines_match_leave(br.id, br.token);
  select * into mt from public.mines_matches where id = m2;
  assert mt.status = 'done' and mt.winner = ar.seat and mt.reason = 'forfeit', 'Aufgeben = Niederlage';
  assert not mt.p1_gone and not mt.p2_gone, 'Aufgeben heißt nicht verlassen (Revanche bleibt möglich)';
  perform public.mines_match_leave(br.id, br.token);   -- jetzt die Ergebnisansicht verlassen
  failed := false; begin perform pg_temp.rematch(m2); exception when others then failed := true; end;
  assert failed, 'keine Revanche, wenn der Gegner gegangen ist';
  -- Zeitlimit: mehr Fortschritt gewinnt
  q := public.mines_queue_join('ms_test_a', 'AB12', 'intermediate');
  q := public.mines_queue_join('ms_test_b', 'CD34', 'intermediate');
  mid := (q->'run'->>'match_id')::uuid;
  perform pg_temp.start(mid, interval '30 seconds');
  select * into ar from private.mines_runs where match_id = mid and user_id = a;
  perform public.mines_act(ar.id, ar.token, 'reveal', pg_temp.safe_hidden(ar.id), '{}', 20000);
  update public.mines_matches set deadline = clock_timestamp() - interval '1 second' where id = mid;
  res := public.mines_match_sync(ar.id, ar.token, false);
  assert res->'match'->>'status' = 'done' and (res->'match'->>'winner')::integer = ar.seat and res->'match'->>'reason' = 'timeout', 'Zeitlimit: mehr Fortschritt gewinnt';
  assert res->'match'->'p1'->>'status' = 'timeout' and jsonb_array_length(res->'run'->'mines') = 40, 'Zeitlimit: Status + Minen nach Ende sichtbar';
  -- Lösen, während der andere noch spielt: Sieg erst nach Toleranzfenster
  m2 := pg_temp.rematch(mid);
  perform pg_temp.start(m2, interval '20 seconds');
  select * into ar from private.mines_runs where match_id = m2 and user_id = a;
  select * into br from private.mines_runs where match_id = m2 and user_id = b;
  res := pg_temp.solve(ar.id, ar.token, 20000);
  assert res->'match'->>'status' = 'running', 'direkt nach dem Lösen noch offen';
  update public.mines_matches set start_at = start_at - interval '2 seconds' where id = m2;
  res := public.mines_match_sync(br.id, br.token, false);
  assert res->'match'->>'status' = 'done' and (res->'match'->>'winner')::integer = ar.seat, 'nach dem Toleranzfenster gewinnt der Erste';
  assert (res->'match'->('p' || br.seat)->>'status') = 'beaten', 'der andere ist zu spät';
  failed := false; begin perform public.mines_act(br.id, br.token, 'reveal', pg_temp.safe_hidden(br.id), '{}', 30000); exception when others then failed := true; end;
  assert not failed, 'Zug nach Matchende wird ignoriert, nicht abgestürzt';

  -- ═══ Privates Duell ═══
  room := public.mines_room_create('ms_test_a', 'AB12', 'intermediate');
  v_code := room->>'code';
  assert v_code ~ '^[A-Z2-9]{6}$' and (room->>'is_host')::boolean, 'Raum mit Code';
  room := public.mines_room_join('ms_test_b', 'CD34', lower(v_code));
  assert room->'guest'->>'id' = b::text and not (room->>'is_host')::boolean, 'Gast tritt per Code bei (Groß-/Kleinschreibung egal)';
  failed := false; begin perform public.mines_room_join('ms_test_c', 'EF56', v_code); exception when others then failed := true; end;
  assert failed, 'Raum ist voll';
  failed := false; begin perform public.mines_room_set('ms_test_b', 'CD34', (room->>'id')::uuid, 'expert'); exception when others then failed := true; end;
  assert failed, 'nur der Host ändert die Schwierigkeit';
  failed := false; begin perform public.mines_room_start('ms_test_b', 'CD34', (room->>'id')::uuid); exception when others then failed := true; end;
  assert failed, 'nur der Host startet';
  room := public.mines_room_set('ms_test_a', 'AB12', (room->>'id')::uuid, 'expert');
  room := public.mines_room_start('ms_test_a', 'AB12', (room->>'id')::uuid);
  assert room->'match'->>'status' = 'running' and room->'run'->>'id' is not null, 'Host startet, bekommt seinen Lauf';
  room := public.mines_room_sync('ms_test_b', 'CD34', (room->>'id')::uuid);
  assert room->'run'->>'id' is not null and room->'run'->>'id' <> '', 'Gast bekommt seinen Lauf über den Raum';
  select * into mt from public.mines_matches where id = (room->>'match_id')::uuid;
  assert mt.difficulty = 'expert' and mt.room_id = (room->>'id')::uuid and mt.w = 30, 'Raum-Match mit gewählter Schwierigkeit';
  q := public.mines_queue_join('ms_test_a', 'AB12', 'beginner');
  assert q->>'status' = 'waiting', 'laufendes Raum-Duell blockiert die Suche nicht als Zufallsmatch';
  perform public.mines_queue_leave('ms_test_a', 'AB12');
  perform public.mines_room_leave('ms_test_b', 'CD34', (room->>'id')::uuid);
  select * into mt from public.mines_matches where id = mt.id;
  assert mt.status = 'done' and mt.reason = 'forfeit', 'Raum verlassen während des Duells = aufgegeben';
  room := public.mines_room_sync('ms_test_a', 'AB12', (room->>'id')::uuid);
  assert room->'guest' is null or jsonb_typeof(room->'guest') = 'null', 'Gast ist raus';
  perform public.mines_room_leave('ms_test_a', 'AB12', (room->>'id')::uuid);
  assert not exists (select 1 from public.mines_rooms where code = v_code), 'leerer Raum wird gelöscht';

  -- ═══ Bestenlisten-Bann ═══
  perform private.purge_account_records(a, 'ms_test_a');
  assert not exists (select 1 from public.mines_stats where user_id = a), 'Bann löscht Minesweeper-Rekorde';
  raise notice 'flows ok';
end $t$;
select 'flows|ok';
rollback;
`;

const [cmd, ...args] = PSQL.split(' ');
const out = spawnSync(cmd, args, { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (out.status !== 0) { console.error(out.stderr || out.stdout); process.exit(1); }
const lines = new Map(out.stdout.split('\n').filter(l => l.includes('|')).map(l => { const k = l.indexOf('|'); return [l.slice(0, k), l.slice(k + 1)]; }));

let checked = 0;
cases.forEach((c, i) => {
  const raw = lines.get('p' + i);
  assert.ok(raw, 'SQL-Ergebnis fehlt für Fall ' + i);
  const s = JSON.parse(raw);
  assert.equal(s.hit, c.js.hit, `Fall ${i}: Treffer`);
  assert.equal(s.revealed, c.js.revealed, `Fall ${i}: Anzahl offen`);
  assert.equal(s.rev, Array.from(c.js.rev).join(''), `Fall ${i}: offene Felder`);
  const sort = a => a.map(x => x.join(':')).sort().join(',');
  assert.equal(sort(s.cells), sort(c.js.cells), `Fall ${i}: aufgedeckte Felder + Zahlen`);
  checked++;
});
assert.equal(lines.get('gen'), '0', 'Generierung: 99 Minen, Startbereich frei');
solveCases.forEach((c, i) => { assert.equal(lines.get('s' + i), String(c.js), `Löser-Fall ${i}: SQL = JS`); });
genCases.forEach((c, i) => {
  const g = lines.get('g' + i), mines = Uint8Array.from(g || '', ch => +ch);
  assert.equal(mines.length, c.w * c.h, `Server-Feld ${i}: Größe`);
  assert.equal(mines.reduce((a, b) => a + b, 0), c.m, `Server-Feld ${i}: Minenzahl`);
  assert.ok(L.solvable(c.w, c.h, c.m, mines, c.start), `Server-Feld ${i}: ohne Raten lösbar`);
});
assert.equal(lines.get('flows'), 'ok', 'Abläufe');
console.log(`Minesweeper-SQL: ${checked} Paritätsfälle (JS = SQL), ${solveCases.length} Löser-Fälle, ${genCases.length} Felder ohne Raten, Generierung und alle Server-Abläufe bestanden (Rollback, DB unverändert).`);
