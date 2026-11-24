// Sicherheits-SQL (SEC-001…003, docs/SEO_UND_SICHERHEIT.md) gegen ein eingebettetes Postgres (PGlite).
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: npm run test:security-sql
// Geprüft: Fehlversuch-Bremse (überlebt Rollback, sperrt nach 20 Fehlern, auch über
// _social_require_account), einheitliche Login-Meldung, Registrierungs-Bremse,
// keine direkten Schreibrechte mehr auf Raum-Tabellen, UNO-/Turbo-Rush-/Schach-RPCs.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const schema = f => readFileSync(join(ROOT, 'supabase/schema', f), 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });

await db.exec(`
  create schema if not exists extensions;
  create extension if not exists pgcrypto with schema extensions;
  create role anon; create role authenticated;
  alter database template1 set search_path = public, extensions;
  set search_path = public, extensions;
  do $$ begin create publication supabase_realtime; exception when others then null; end $$;
  -- wie Supabase: anon/authenticated bekommen standardmäßig alle Rechte auf neue Tabellen in public
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`);
// echte Schema-Dateien, zweimal (idempotent)
for (let run = 0; run < 2; run++) {
  for (const f of ['00_core.sql', '05_social.sql', '10_chess.sql', '85_sicherheit.sql']) {
    try { await db.exec(schema(f)); }
    catch (e) { console.error(`Fehler in ${f} (Durchlauf ${run + 1}):`, e.message); process.exit(1); }
  }
}

let n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) process.exitCode = 1; };
const err = async (q, params) => { try { await db.query(q, params); return null; } catch (e) { return e.message; } };
const asAnon = async (q) => { await db.exec('set role anon'); try { return await err(q); } finally { await db.exec('reset role'); } };

// ── Konto anlegen ─────────────────────────────────────────────────────────────
await db.exec(`select set_config('request.headers', '{"cf-connecting-ip":"203.0.113.7"}', false)`);
const code = (await db.query(`select account_register('anna', 'Anna', 'AB12') as c`)).rows[0].c;
ok(code === 'AB12', 'Registrierung liefert Code');
ok((await db.query(`select count(*)::int as n from private.signup_rate`)).rows[0].n === 1, 'Registrierung zählt in private.signup_rate (nur Hash)');

// Die Bremse zählt je 15-Minuten-Fenster. Liegt die Fenstergrenze zu nah, warten,
// sonst beginnt die Zählung mitten im Test neu (der Test braucht ~10 s).
{
  const left = 900 - (Math.floor(Date.now() / 1000) % 900);
  if (left < 45) { console.log(`  (warte ${left + 1} s auf das nächste Zeitfenster der Bremse)`); await new Promise(r => setTimeout(r, (left + 1) * 1000)); }
}

// ── Login: einheitliche Meldung ───────────────────────────────────────────────
const unknown = await err(`select * from account_login('gibtsnicht', 'AB12')`);
const wrong = await err(`select * from account_login('anna', 'ZZZZ')`);
ok(unknown === 'Benutzername oder Code falsch' && wrong === unknown, 'unbekannter Name und falscher Code: gleiche Meldung');
ok((await err(`select * from account_login('anna', 'AB12')`)) === null, 'richtiger Code: Login klappt');

// ── Fehlversuch-Bremse ────────────────────────────────────────────────────────
// 1 Fehlversuch steht schon (wrong). 18 weitere über die Social-Prüfung (eigene Transaktionen, jede rollt zurück).
for (let i = 0; i < 18; i++) await err(`select _social_require_account('anna', 'ZZZZ')`);
ok((await err(`select _social_require_account('anna', 'AB12')`)) === null, 'nach 19 Fehlversuchen: richtiger Code geht noch');
ok((await err(`select _social_require_account('anna', 'ZZZZ')`)) === 'wrong code', '20. Fehlversuch: noch „wrong code“ (Zähler überlebt Rollback)');
const blocked = await err(`select * from account_login('anna', 'AB12')`);
ok(/Zu viele falsche Codes/.test(blocked || ''), 'danach gesperrt – auch mit richtigem Code (account_login)');
ok(/Zu viele falsche Codes/.test((await err(`select _social_require_account('anna', 'AB12')`)) || ''), 'Sperre gilt auch für _social_require_account');
ok(!/code falsch|account not found|account locked/i.test(blocked || ''), 'Sperrmeldung löst im Client keine Abmeldung aus');
// Fenster künstlich weiterschieben: Sequenz auf altes Fenster setzen
await db.exec(`select setval(private.code_fail_seq((select code_hash from accounts where username='anna')), 1)`);
ok((await err(`select * from account_login('anna', 'AB12')`)) === null, 'neues Zeitfenster: Login wieder möglich');
ok((await db.query(`select private.code_matches(extensions.crypt('QQ11', extensions.gen_salt('bf')), 'QQ11') ok`)).rows[0].ok === true, 'code_matches: richtiger Code → true');
ok(/permission denied/.test((await asAnon(`select private.code_matches('x', 'y')`)) || ''), 'anon darf code_matches nicht direkt aufrufen');

// ── Registrierungs-Bremse ─────────────────────────────────────────────────────
for (let i = 0; i < 9; i++) await db.query(`select account_register('user${i}', 'User ${i}', 'CD34')`);
const tenth = await err(`select account_register('user99', 'User 99', 'CD34')`);
ok(/Zu viele neue Konten/.test(tenth || ''), '11. Konto vom selben Anschluss in einer Stunde: abgelehnt');
await db.exec(`select set_config('request.headers', '{"cf-connecting-ip":"198.51.100.9"}', false)`);
ok((await err(`select account_register('bert', 'Bert', 'EF56')`)) === null, 'anderer Anschluss: Registrierung klappt');
ok(/max\. 20/.test((await err(`select account_register('lang', '${'x'.repeat(21)}', 'EF56')`)) || ''), 'Anzeigename > 20 Zeichen abgelehnt');
ok((await err(`select account_register('bert', 'Bert', 'EF56')`)) === 'Benutzername schon vergeben', 'doppelter Name: alte Meldung');

// ── Keine direkten Schreibrechte mehr ─────────────────────────────────────────
for (const t of ['uno_rooms', 'uno_room_members', 'race_lobbies', 'race_positions', 'chess_rooms', 'suika_scores', 'lobbies', 'poker_rooms']) {
  ok(/permission denied/.test((await asAnon(`delete from ${t}`)) || ''), `anon: DELETE auf ${t} verboten`);
}
ok((await asAnon(`select * from uno_rooms`)) === null && (await asAnon(`select * from race_lobbies`)) === null && (await asAnon(`select * from chess_rooms`)) === null, 'anon: Lesen (Realtime/Polling) bleibt erlaubt');
ok(/permission denied/.test((await asAnon(`select * from lobbies`)) || ''), 'anon: ungenutzte Tabelle lobbies nicht mehr lesbar');

// ── UNO-RPCs (als anon) ───────────────────────────────────────────────────────
const st = JSON.stringify({ players: [{ id: 'p1', name: 'A' }], lobby: { hostId: 'p1', started: false } });
ok((await asAnon(`select uno_room_create('ABC234', '${st}')`)) === null, 'UNO: Raum anlegen');
ok(/duplicate|unique/.test((await asAnon(`select uno_room_create('ABC234', '${st}')`)) || ''), 'UNO: bestehender Raum wird nicht überschrieben');
ok(/Ungültiger Lobby-Code/.test((await asAnon(`select uno_room_create('x; drop', '${st}')`)) || ''), 'UNO: ungültiger Code abgelehnt');
ok(/Ungültiger Spielstand/.test((await asAnon(`select uno_room_save('ABC234', '"${'x'.repeat(300000)}"')`)) || ''), 'UNO: zu großer/kein Objekt-Zustand abgelehnt');
const st2 = JSON.stringify({ players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }], lobby: { hostId: 'p1', started: false } });
ok((await asAnon(`select uno_room_save('ABC234', '${st2}')`)) === null, 'UNO: Zustand speichern');
ok(/Lobby nicht gefunden/.test((await asAnon(`select uno_room_save('ZZZ999', '${st2}')`)) || ''), 'UNO: unbekannter Raum');
await asAnon(`select uno_room_seen('ABC234', 'p2', 'B')`);
ok((await db.query(`select count(*)::int n from uno_room_members where code='ABC234'`)).rows[0].n === 1, 'UNO: Heartbeat schreibt Mitglied');
await asAnon(`select uno_leave_room('ABC234', 'p2')`);
ok((await db.query(`select jsonb_array_length(state->'players') n from uno_rooms where code='ABC234'`)).rows[0].n === 1, 'UNO: Verlassen vor dem Start entfernt Spieler');
await asAnon(`select uno_leave_room('ABC234', 'p1')`);
ok((await db.query(`select count(*)::int n from uno_rooms where code='ABC234'`)).rows[0].n === 0, 'UNO: letzter Spieler geht → Raum gelöscht');

// ── Turbo-Rush-RPCs ───────────────────────────────────────────────────────────
const rs = JSON.stringify({ players: [{ id: 'r1', host: true }], started: false });
ok((await asAnon(`select race_lobby_create('RACE22', '${rs}')`)) === null, 'Turbo Rush: Lobby anlegen');
const at = (await db.query(`select updated_at::text t from race_lobbies where code='RACE22'`)).rows[0].t;
const rs2 = JSON.stringify({ players: [{ id: 'r1', host: true }, { id: 'r2' }], started: false });
const upd = await db.query(`select * from race_lobby_update('RACE22', '${rs2}', '${at}')`);
ok(upd.rows.length === 1 && upd.rows[0].state.players.length === 2, 'Turbo Rush: Update mit passendem updated_at');
const stale = await db.query(`select * from race_lobby_update('RACE22', '${rs}', '${at}')`);
ok(stale.rows.length === 0, 'Turbo Rush: veralteter Stand → keine Zeile (Konflikt)');
await asAnon(`select race_position_upsert('RACE22', 'r2', 1.5, 2.5, 0.1, 30, 1, false, null)`);
await asAnon(`select race_position_upsert('RACE22', 'fremd', 1, 1, 0, 0, 1, false, null)`);
await asAnon(`select race_position_upsert('RACE22', 'r1', 'NaN', 1, 0, 0, 1, false, null)`);
ok((await db.query(`select string_agg(player_id, ',') p from race_positions`)).rows[0].p === 'r2', 'Turbo Rush: Position nur für Mitglieder mit gültigen Zahlen');
await asAnon(`select race_position_delete('RACE22')`);
ok((await db.query(`select count(*)::int n from race_positions`)).rows[0].n === 0, 'Turbo Rush: Positionen zurücksetzen');
await asAnon(`select race_lobby_delete_if_empty('RACE22')`);
ok((await db.query(`select count(*)::int n from race_lobbies`)).rows[0].n === 1, 'Turbo Rush: Lobby mit Spielern wird nicht gelöscht');
const at2 = (await db.query(`select updated_at::text t from race_lobbies where code='RACE22'`)).rows[0].t;
await db.query(`select * from race_lobby_update('RACE22', '{"players":[]}', '${at2}')`);
await asAnon(`select race_lobby_delete_if_empty('RACE22')`);
ok((await db.query(`select count(*)::int n from race_lobbies`)).rows[0].n === 0, 'Turbo Rush: leere Lobby wird gelöscht');

// ── Schach-RPCs (SECURITY DEFINER, ohne Schreib-Policy) ──────────────────────
await db.exec('set role anon');
let room;
try {
  room = (await db.query(`select * from chess_create_room('w1', 'Weiß', '{"fen":"start"}', true)`)).rows[0];
  await db.query(`select * from chess_join_room($1, 'b1', 'Schwarz')`, [room.room_code]);
  const v = (await db.query(`select chess_set_state($1, 'b1', 2, '{"fen":"x","players":[{"id":"w1"},{"id":"b1"}]}') v`, [room.room_id])).rows[0].v;
  ok(v === 3, 'Schach: anlegen, beitreten, Zug setzen ohne Tabellenrechte');
  ok(/Kein Mitglied/.test((await err(`select chess_set_state($1, 'fremd', 3, '{}')`, [room.room_id])) || ''), 'Schach: Fremde dürfen nicht ziehen');
} catch (e) { ok(false, 'Schach-RPCs: ' + e.message); }
finally { await db.exec('reset role'); }

console.log(`\n${n} Prüfungen, ${process.exitCode ? 'FEHLER' : 'alle bestanden'}`);
