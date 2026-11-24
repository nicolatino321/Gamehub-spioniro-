// Spielt die Sicherheits-Migration (Teil 1 + Teil 2) auf eine Datenbank im ALTEN Stand
// (Schema-Dateien aus einem Git-Stand, Standard: Commit vor der Sicherheitsprüfung) –
// so wie auf dem Raspberry Pi. Doku: docs/SEO_UND_SICHERHEIT.md („Rollout“).
//   Teil 1: läuft zweimal fehlerfrei, bricht nichts – alte Clients (direkte Tabellenzugriffe)
//           UND neue Clients (RPCs) funktionieren, Bremse aktiv, keine Code-Prüfung ohne Bremse.
//   Teil 2: läuft zweimal fehlerfrei, danach keine offenen Schreib-Policies mehr.
//   node scripts/test-security-migration.mjs [git-ref]      (Standard: 7389699)
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REF = process.argv[2] || '7389699';
const TEIL1 = readFileSync(join(ROOT, 'supabase/migrations/20261124120000_sicherheit_teil1.sql'), 'utf8');
const TEIL2 = readFileSync(join(ROOT, 'supabase/migrations/20261124120100_sicherheit_teil2.sql'), 'utf8');
const OLD = ['00_core', '05_social', '10_chess', '30_turborush_time_trials', '40_admin_console_and_tournaments',
  '45_secret_reward_codes', '46_private_secret_backgrounds', '50_account_rewards'];
const gitShow = f => execFileSync('git', ['-c', 'safe.directory=*', 'show', `${REF}:supabase/schema/${f}.sql`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;
  create role anon; create role authenticated; create role service_role;
  create schema if not exists storage; create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  set search_path = public, extensions;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  do $$ begin create publication supabase_realtime; exception when others then null; end $$;`);
for (const f of OLD) await db.exec(gitShow(f));
await db.exec(`select account_register('anna', 'Anna', 'AB12')`);

let n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) process.exitCode = 1; };
const run = async q => { try { await db.query(q); return 'ok'; } catch (e) { return e.message; } };
const runAll = async q => { try { await db.exec(q); return 'ok'; } catch (e) { return e.message; } };
const asAnon = async q => { await db.exec('set role anon'); try { return await run(q); } finally { await db.exec('reset role'); } };
const openPolicies = async () => (await db.query(`select coalesce(string_agg(tablename || ':' || policyname, ', '), '') p from pg_policies
  where schemaname = 'public' and (policyname like '% all' or (cmd <> 'SELECT' and (qual = 'true' or with_check = 'true')))`)).rows[0].p;

ok((await openPolicies()) !== '', `alter Stand (${REF}) hat die offenen Policies`);

// ── Teil 1 ────────────────────────────────────────────────────────────────────
console.log('Teil 1:');
const t1 = await runAll(TEIL1);
ok(t1 === 'ok', 'läuft fehlerfrei' + (t1 === 'ok' ? '' : ` (${t1})`));
ok((await runAll(TEIL1)) === 'ok', 'läuft ein zweites Mal fehlerfrei (idempotent)');
ok((await run(`select * from account_login('anna', 'AB12')`)) === 'ok', 'bestehendes Konto meldet sich weiter an');
ok((await run(`select * from account_login('anna', 'XXXX')`)) === 'Benutzername oder Code falsch', 'falscher Code: neue einheitliche Meldung');
const left = (await db.query(`select coalesce(string_agg(proname, ', '), '') p from pg_proc
  where prosrc ~ 'code_hash\\s*(<>|=)\\s*(extensions\\.)?crypt'`)).rows[0].p;
ok(left === '', 'keine Code-Prüfung ohne Bremse übrig' + (left ? ` (${left})` : ''));
const invoker = (await db.query(`select coalesce(string_agg(proname, ', '), '') p from pg_proc
  where proname like 'chess\\_%' and not prosecdef`)).rows[0].p;
ok(invoker === '', 'Schach-RPCs laufen als SECURITY DEFINER' + (invoker ? ` (nicht: ${invoker})` : ''));
ok((await asAnon(`insert into uno_rooms(code, state) values ('OLD111', '{"players":[]}')`)) === 'ok', 'alter Client: direkter UNO-Insert geht noch (kein Ausfall vor dem Website-Deploy)');
ok((await asAnon(`insert into race_lobbies(code, state) values ('OLD222', '{"players":[]}')`)) === 'ok', 'alter Client: direkter Turbo-Rush-Insert geht noch');
ok((await asAnon(`select uno_room_create('NEW111', '{"players":[]}')`)) === 'ok', 'neuer Client: uno_room_create geht');
ok((await asAnon(`select race_lobby_create('NEW222', '{"players":[]}')`)) === 'ok', 'neuer Client: race_lobby_create geht');
ok((await asAnon(`select * from chess_create_room('a', 'A', '{}', true)`)) === 'ok', 'Schach: Raum anlegen geht');

// ── Teil 2 ────────────────────────────────────────────────────────────────────
console.log('Teil 2:');
const t2 = await runAll(TEIL2);
ok(t2 === 'ok', 'läuft fehlerfrei' + (t2 === 'ok' ? '' : ` (${t2})`));
ok((await runAll(TEIL2)) === 'ok', 'läuft ein zweites Mal fehlerfrei (idempotent)');
const open = await openPolicies();
ok(open === '', 'keine offenen Schreib-Policies mehr' + (open ? ` (übrig: ${open})` : ''));
ok(/permission denied/.test(await asAnon(`delete from uno_rooms`)), 'anon: DELETE auf uno_rooms verboten');
ok(/permission denied/.test(await asAnon(`update race_lobbies set state = '{}'`)), 'anon: UPDATE auf race_lobbies verboten');
ok(/permission denied/.test(await asAnon(`delete from chess_rooms`)), 'anon: DELETE auf chess_rooms verboten');
ok((await asAnon(`select * from uno_rooms`)) === 'ok' && (await asAnon(`select * from race_positions`)) === 'ok', 'anon: Lesen (Polling/Realtime) geht weiter');
ok((await asAnon(`select uno_room_create('NEW333', '{"players":[]}')`)) === 'ok', 'neuer Client: uno_room_create geht weiter');
ok((await asAnon(`select * from chess_create_room('b', 'B', '{}', true)`)) === 'ok', 'Schach: Raum anlegen geht ohne Tabellenrechte');
console.log(`\n${n} Prüfungen, ${process.exitCode ? 'FEHLER' : 'alle bestanden'}`);
