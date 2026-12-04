// Levelsystem (supabase/schema/88_progression.sql) gegen ein eingebettetes Postgres (PGlite) mit nachgebauten Tabellen.
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-progression-sql.mjs
// Geprüft: Daily-XP einmal je Spiel und Tag, Streak nur werktags (Wochenende pausiert, 48-h-Frist), Rekord-XP nur
// auf freigeschalteten Listen und höchstens 1× je Tag, gesperrte Bestenlisten, Freischaltungen über Level/Streak/
// Billard/One in a Million, versteckte Bälle, Ausrüsten nur von Freigeschaltetem, Minigolf-Regeln, idempotent.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let PGlite, pgcrypto;
try {
  ({ PGlite } = await import('@electric-sql/pglite'));
  ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto'));
} catch (_) { console.error('PGlite fehlt: npm i --no-save @electric-sql/pglite'); process.exit(1); }

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`create schema if not exists extensions; create schema if not exists private; create extension if not exists pgcrypto with schema extensions;
create role anon; create role authenticated;
create table public.accounts (id uuid primary key default gen_random_uuid(), username text unique not null, display_name text not null,
  code_hash text, role text, locked boolean default false, locked_until timestamptz, ban_leaderboard boolean default false, show_profile text default 'EVERYONE');
create table public.friendships (a uuid, b uuid);
create or replace function public._social_require_account(p_username text, p_code text) returns accounts language plpgsql security definer set search_path = public, extensions as $$
declare v accounts%rowtype;
begin
  select * into v from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if v.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v.code_hash) then raise exception 'wrong code'; end if;
  return v;
end $$;
create or replace function public._social_are_friends(p_a uuid, p_b uuid) returns boolean language sql as $$
  select exists (select 1 from public.friendships f where (f.a = p_a and f.b = p_b) or (f.a = p_b and f.b = p_a)) $$;
insert into public.accounts(username, display_name, code_hash) values
  ('anna', 'Anna', extensions.crypt('AAAA', extensions.gen_salt('bf', 4))),
  ('ben', 'Ben', extensions.crypt('BBBB', extensions.gen_salt('bf', 4))),
  ('cara', 'Cara', extensions.crypt('CCCC', extensions.gen_salt('bf', 4)));
-- nachgebaute Spieltabellen (nur die Spalten, die die Trigger lesen)
create table public.sudoku_daily_results (day date, user_id uuid, seconds int, primary key (day, user_id));
create table public.wordle_daily_results (user_id uuid, day date, language text, attempts int, solved boolean, primary key (user_id, day, language));
create table public.estimation_daily_answers (day date, slot smallint, player_key text, account_id uuid, primary key (day, player_key, slot));
create table public.geo_games (id serial primary key, user_id uuid, mode text, day date, status text default 'active');
create table private.oiam_runs (id serial primary key, account_id uuid, mode text, day date, status text default 'active');
create table private.oiam_players (account_id uuid primary key, games int not null default 0);
create table public.blockboom_players (user_id uuid primary key, best_score int not null default 0);
create table public.g2048_players (user_id uuid primary key, best_score int not null default 0);
create table public.billiard_rooms (id uuid primary key default gen_random_uuid(), state jsonb not null default '{}');
create table public.billiard_members (room_id uuid, seat smallint, account_id uuid);`);
const sql = readFileSync(join(ROOT, 'supabase/schema/88_progression.sql'), 'utf8');
await db.exec(sql);
await db.exec(sql);   // idempotent

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); process.exitCode = 1; } };
const q = async (s, a = []) => (await db.query(s, a)).rows;
const one = async (s, a = []) => (await q(s, a))[0];
const id = async u => (await one('select id from public.accounts where username = $1', [u])).id;
const call = async (fn, args) => (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r;
const err = async (fn, args) => { try { await call(fn, args); return null; } catch (e) { return e.message; } };
const me = u => call('progress_me', [u, { anna: 'AAAA', ben: 'BBBB', cara: 'CCCC' }[u]]);
const A = await id('anna'), B = await id('ben'), C = await id('cara');
// Berliner Ortszeit → timestamptz
const at = s => `${s} Europe/Berlin`;
const daily = (acc, game, day, now) => q('select private.prog_daily($1, $2, $3::date, $4::timestamptz)', [acc, game, day, now]);

// ── 1. Hilfsfunktionen ───────────────────────────────────────────────────
{
  const lv = async x => one('select * from private.prog_level($1)', [x]);
  ok((await lv(0)).level === 1 && (await lv(99)).level === 1 && (await lv(100)).level === 2, 'Level 1 → 2 bei 100 XP');
  ok((await lv(550)).level === 5 && (await lv(549)).level === 4, 'Level 5 bei 550 XP');
  const l15 = await lv(3675); ok(l15.level === 15 && l15.xp_from === 3675 && l15.xp_to === 3675 + 450, 'Level 15 bei 3.675 XP, nächste Stufe +450');
  const secs = async (a, b) => Number((await one('select private.prog_weekday_secs($1::timestamptz, $2::timestamptz) s', [at(a), at(b)])).s);
  ok(await secs('2026-11-27 20:00', '2026-11-30 20:00') === 24 * 3600, 'Fr 20 → Mo 20 Uhr: nur 24 h Werktagszeit (Wochenende zählt nicht)');
  ok(await secs('2026-11-23 08:00', '2026-11-25 08:00') === 48 * 3600, 'Mo 8 → Mi 8 Uhr: 48 h');
  const dl = async a => (await one(`select to_char(private.prog_weekday_deadline($1::timestamptz) at time zone 'Europe/Berlin', 'Dy HH24:MI') d`, [at(a)])).d;
  ok(await dl('2026-11-27 20:00') === 'Tue 20:00', 'Frist nach Fr 20 Uhr: Di 20 Uhr – ' + await dl('2026-11-27 20:00'));
  ok(await dl('2026-11-23 08:00') === 'Wed 08:00', 'Frist nach Mo 8 Uhr: Mi 8 Uhr');
  ok(await secs('2026-03-27 12:00', '2026-03-30 12:00') === 24 * 3600, 'Zeitumstellung (März) übers Wochenende stört nicht');
}

// ── 2. Daily-XP und Streak ───────────────────────────────────────────────
{
  await daily(A, 'sudoku', '2026-11-23', at('2026-11-23 09:00'));        // Mo
  await daily(A, 'sudoku', '2026-11-23', at('2026-11-23 10:00'));        // gleiche Daily nochmal
  let p = await one('select * from private.prog_players where account_id = $1', [A]);
  ok(p.xp === 40 && p.streak === 1, 'Daily: 40 XP, doppelt gemeldet trotzdem nur einmal');
  await daily(A, 'wordle', '2026-11-23', at('2026-11-23 11:00'));
  p = await one('select * from private.prog_players where account_id = $1', [A]);
  ok(p.xp === 80 && p.streak === 1, 'zweite Daily am selben Tag: XP ja, Streak bleibt 1');
  await daily(A, 'sudoku', '2026-11-24', at('2026-11-24 09:00'));        // Di
  await daily(A, 'sudoku', '2026-11-26', at('2026-11-26 08:00'));        // Do 8 Uhr (Mi ausgelassen, 47 h nach Di 9 Uhr)
  p = await one('select * from private.prog_players where account_id = $1', [A]);
  ok(p.streak === 3, 'ein Werktag ausgelassen, aber innerhalb der 48-h-Frist: Streak läuft weiter (' + p.streak + ')');
  await daily(A, 'sudoku', '2026-11-27', at('2026-11-27 20:00'));        // Fr
  await daily(A, 'sudoku', '2026-11-28', at('2026-11-28 12:00'));        // Sa: XP, keine Streak
  p = await one('select * from private.prog_players where account_id = $1', [A]);
  ok(p.streak === 4 && p.xp === 80 + 3 * 40 + 40, 'Samstag: XP ja, Streak unverändert (' + p.streak + ', ' + p.xp + ' XP)');
  await daily(A, 'sudoku', '2026-12-01', at('2026-12-01 19:00'));        // Di 19 Uhr (Wochenende + Mo ausgelassen, Frist Di 20 Uhr)
  p = await one('select * from private.prog_players where account_id = $1', [A]);
  ok(p.streak === 5 && p.streak_best === 5, 'Wochenende + Montag ausgelassen, Di vor 20 Uhr: Streak hält (' + p.streak + ')');
  await daily(A, 'sudoku', '2026-12-04', at('2026-12-04 09:00'));        // Fr (Mi + Do ausgelassen → > 48 h)
  p = await one('select * from private.prog_players where account_id = $1', [A]);
  ok(p.streak === 1 && p.streak_best === 5, 'zwei Werktage ausgelassen: Streak beginnt neu, Bestwert bleibt');
  ok(!!await one(`select 1 from private.prog_unlocks where account_id = $1 and reward_key = 'frame.bronze'`, [A]), 'Bronze-Rahmen nach 5 Werktagen Streak');
  ok((await one(`select equipped->>'frame' f from private.prog_players where account_id = $1`, [A])).f === 'frame.bronze', 'erster Rahmen wird automatisch getragen');
  ok(!!await one(`select 1 from private.prog_unlocks where account_id = $1 and reward_key = 'ball.mint'`, [A]), 'Ball „Minze“ ab Level 2');
}

// ── 3. Trigger der Dailies ───────────────────────────────────────────────
{
  const xp = async u => (await one('select coalesce((select xp from private.prog_players where account_id = $1), 0) x', [u])).x;
  await q(`insert into public.sudoku_daily_results values ('2026-11-20', $1, 300)`, [B]);
  ok(await xp(B) === 40, 'Sudoku-Daily per Trigger');
  await q(`insert into public.wordle_daily_results values ($1, '2026-11-20', 'de', 4, true), ($1, '2026-11-20', 'en', 6, false)`, [B]);
  ok(await xp(B) === 80, 'Wordle: beide Sprachen zusammen nur einmal');
  await q(`insert into public.estimation_daily_answers values ('2026-11-20', 1, 'k', $1), ('2026-11-20', 2, 'k', $1)`, [B]);
  ok(await xp(B) === 80, 'Schätzfragen: erst nach der dritten Frage');
  await q(`insert into public.estimation_daily_answers values ('2026-11-20', 3, 'k', $1), ('2026-11-20', 3, 'gast', null)`, [B]);
  ok(await xp(B) === 120, 'Schätzfragen: dritte Frage → XP, Gäste ohne Konto stören nicht');
  await q(`insert into public.geo_games(user_id, mode, day) values ($1, 'daily', '2026-11-20'), ($1, 'free', null)`, [B]);
  await q(`update public.geo_games set status = 'finished' where user_id = $1`, [B]);
  ok(await xp(B) === 160, 'GeoGuessr: nur die Daily, freie Partien nicht');
  await q(`insert into private.oiam_runs(account_id, mode, day) values ($1, 'daily', '2026-11-20'), ($1, 'unlimited', null)`, [B]);
  await q(`update private.oiam_runs set status = 'done' where account_id = $1`, [B]);
  ok(await xp(B) === 200, 'One in a Million: nur die Daily');
  await q(`update public.geo_games set status = 'finished' where user_id = $1`, [B]);
  ok(await xp(B) === 200, 'erneutes Speichern gibt nichts');
}

// ── 4. Rekord-XP ─────────────────────────────────────────────────────────
{
  const xp = async u => (await one('select coalesce((select xp from private.prog_players where account_id = $1), 0) x', [u])).x;
  await q(`insert into public.blockboom_players values ($1, 500)`, [C]);
  ok(await xp(C) === 25, 'Block Boom: erste Bestleistung 25 XP');
  await q(`update public.blockboom_players set best_score = 900 where user_id = $1`, [C]);
  ok(await xp(C) === 25, 'zweiter Rekord am selben Tag: keine weiteren XP');
  await q(`insert into public.g2048_players values ($1, 1000)`, [C]);
  ok(await xp(C) === 50, '2048: eigene Liste, eigene XP');
  await q(`update private.prog_events set ref = 'blockboom:2000-01-01' where account_id = $1 and kind = 'record' and ref like 'blockboom:%'`, [C]);
  await q(`update public.blockboom_players set best_score = 800 where user_id = $1`, [C]);
  ok(await xp(C) === 50, 'schlechteres Ergebnis ist kein Rekord');
  await q(`update public.blockboom_players set best_score = 1200 where user_id = $1`, [C]);
  ok(await xp(C) === 75, 'neuer Tag, neuer Rekord: wieder 25 XP');
  await q(`select private.prog_record($1, 'rush', 0, 100)`, [C]);
  ok(await xp(C) === 75, 'Beta-Liste (Rush) gibt keine Rekord-XP');
  await q(`update public.accounts set ban_leaderboard = true where id = $1`, [C]);
  await q(`update private.prog_events set ref = 'g2048:2000-01-01' where account_id = $1 and ref like 'g2048:%'`, [C]);
  await q(`update public.g2048_players set best_score = 5000 where user_id = $1`, [C]);
  ok(await xp(C) === 75, 'aus Bestenlisten gesperrt: keine Rekord-XP');
  await q(`update public.accounts set ban_leaderboard = false where id = $1`, [C]);
}

// ── 5. Billard und One in a Million ──────────────────────────────────────
{
  const games = async u => Number((await one(`select coalesce((counters->>'billiard_games')::int, 0) g from private.prog_players where account_id = $1`, [u]))?.g || 0);
  for (let i = 0; i < 10; i++) {
    const room = (await one(`insert into public.billiard_rooms(state) values ('{"phase":"playing","round":1,"shotNo":3}') returning id`)).id;
    await q(`insert into public.billiard_members values ($1, 0, $2), ($1, 1, $3)`, [room, A, B]);
    const code = i === 0 ? 'left' : 'eight_win';
    const shots = i === 1 ? 4 : 14;
    await q(`update public.billiard_rooms set state = jsonb_build_object('phase', 'over', 'round', 1, 'shotNo', $2::int, 'last', jsonb_build_object('code', $3::text)) where id = $1`, [room, shots, code]);
    await q(`update public.billiard_rooms set state = state || '{"x":1}' where id = $1`, [room]);   // erneutes Speichern
    if (i >= 2) {   // Revanche im selben Raum
      await q(`update public.billiard_rooms set state = '{"phase":"playing","round":2,"shotNo":0}' where id = $1`, [room]);
      await q(`update public.billiard_rooms set state = '{"phase":"over","round":2,"shotNo":20,"last":{"code":"eight_foul"}}' where id = $1`, [room]);
    }
  }
  ok(await games(A) === 16 && await games(B) === 16, 'Billard: verlassen/zu kurz zählt nicht, Revanche zählt extra (' + await games(A) + ')');
  ok(!!await one(`select 1 from private.prog_unlocks where account_id = $1 and reward_key = 'cue.wood'`, [B]), 'Edelholz-Queue nach 10 Partien');
  await q(`insert into private.oiam_players values ($1, 9)`, [C]);
  ok(!await one(`select 1 from private.prog_unlocks where account_id = $1 and reward_key = 'frame.rare'`, [C]), 'One in a Million: 9 Partien noch kein Rahmen');
  await q(`update private.oiam_players set games = 10 where account_id = $1`, [C]);
  ok(!!await one(`select 1 from private.prog_unlocks where account_id = $1 and reward_key = 'frame.rare'`, [C]), 'One in a Million: 10 Partien → Selten-Rahmen');
}

// ── 6. RPCs: eigener Stand, versteckte Bälle, Ausrüsten, Profile ─────────
{
  const s = await me('anna');
  ok(s.level >= 2 && s.xp > 0 && s.unlocks.some(u => u.key === 'ball.mint'), 'progress_me: Level, XP, Freischaltungen');
  const balls = s.next.filter(x => x.kind === 'ball');
  ok(balls.length > 0 && balls.every(x => x.label === null), 'nächster Ball wird nicht verraten (kein Name)');
  ok(s.next.some(x => x.kind === 'cue' && x.label === 'Neon-Queue'), 'andere Belohnungen zeigen ihren Namen');
  ok(!JSON.stringify(s.next).includes('stripes'), 'kein Ball-Schlüssel im Fortschritt');
  const cat = s.catalog || [];
  ok(cat.length === 29 && cat.every(x => x.track && x.threshold > 0), 'Katalog: alle 29 Belohnungen mit Spur und Schwelle');
  ok(cat.filter(x => x.kind === 'ball' && !x.unlocked).every(x => x.key === null && x.label === null), 'Katalog: gesperrte Bälle ohne Namen');
  ok(cat.some(x => x.key === 'ball.mint' && x.unlocked && x.label === 'Minze'), 'Katalog: freigeschaltete Bälle mit Namen');
  ok(cat.some(x => x.key === 'cue.gold' && !x.unlocked && x.label === 'Gold-Queue'), 'Katalog: andere Belohnungen auch gesperrt mit Namen');
  const lv = cat.filter(x => x.track === 'level').map(x => x.threshold);
  ok(lv.every((t, i) => !i || t >= lv[i - 1]), 'Katalog: je Spur aufsteigend sortiert');
  ok((await err('progress_equip', ['anna', 'AAAA', 'frame', 'frame.gold'])).includes('Noch nicht'), 'nicht freigeschalteter Rahmen abgelehnt');
  ok((await err('progress_equip', ['anna', 'AAAA', 'frame', 'cue.wood'])).includes('Noch nicht'), 'Queue nicht als Rahmen');
  ok((await err('progress_equip', ['anna', 'XXXX', 'frame', 'frame.bronze'])) !== null, 'falscher Code abgelehnt');
  const e = await call('progress_equip', ['anna', 'AAAA', 'frame', 'frame.bronze']);
  ok(e.equipped.frame === 'frame.bronze' && e.frame === 'frame.bronze', 'Rahmen ausgerüstet');
  const pb = await call('progress_profile', ['ben', 'BBBB', A]);
  ok(pb.frame === 'frame.bronze' && pb.level === s.level && pb.unlocks === undefined && pb.equipped === undefined, 'fremdes Profil: Level + Rahmen, keine Details');
  await q(`update public.accounts set show_profile = 'FRIENDS' where id = $1`, [A]);
  ok((await err('progress_profile', ['ben', 'BBBB', A])).includes('private'), 'privates Profil bleibt privat');
  await q(`insert into public.friendships values ($1, $2)`, [A, B]);
  ok((await call('progress_profile', ['ben', 'BBBB', A])).level === s.level, 'Freunde sehen es');
  const fr = (await one('select public.progress_frames($1::uuid[]) r', [[A, B, C]])).r;
  ok(fr[A] === 'frame.bronze' && !(B in fr) && fr[C] === 'frame.rare', 'progress_frames: getragene Rahmen (Cara: automatisch angelegt), sonst nichts');
  await q(`update private.prog_players set equipped = '{"frame":"frame.gold"}' where account_id = $1`, [B]);
  ok(!((await one('select public.progress_frames($1::uuid[]) r', [[B]])).r[B]), 'progress_frames: nicht freigeschaltete Rahmen werden nicht gezeigt');
  const many = Array.from({ length: 150 }, () => A);
  ok((await one('select public.progress_frames($1::uuid[]) r', [many])).r[A] === 'frame.bronze', 'progress_frames: lange Listen gekappt, kein Fehler');
  ok((await one(`select has_function_privilege('anon', 'public.progress_frames(uuid[])', 'execute') x`)).x, 'progress_frames: ohne Anmeldung abrufbar');
  const cleared = await call('progress_equip', ['anna', 'AAAA', 'frame', '']);
  ok(!cleared.equipped.frame, 'Rahmen abgelegt');
  // „Kein Rahmen“ ist eine Wahl: neue Rahmen werden danach nicht mehr automatisch angelegt
  await q(`update private.prog_players set streak_best = 20 where account_id = $1`, [A]);
  await q('select private.prog_grant($1)', [A]);
  ok(!(await call('progress_me', ['anna', 'AAAA'])).equipped.frame && !!await one(`select 1 from private.prog_unlocks where account_id = $1 and reward_key = 'frame.silver'`, [A]), 'nach „Kein Rahmen“: neuer Rahmen freigeschaltet, aber nicht angelegt');
}

// ── 7. Minigolf ──────────────────────────────────────────────────────────
{
  const rounds = async u => Number((await one(`select coalesce((counters->>'minigolf_rounds')::int, 0) g from private.prog_players where account_id = $1`, [u]))?.g || 0);
  ok((await err('minigolf_round_start', ['anna', 'AAAA', 'ABC123:m1', 5])).includes('Bahnanzahl'), 'ungültige Bahnanzahl');
  ok((await err('minigolf_round_start', ['anna', 'AAAA', 'x', 6])).includes('Ungültige Runde'), 'ungültiger Rundenschlüssel');
  await call('minigolf_round_start', ['anna', 'AAAA', 'ABC123:solo', 3]);
  await q(`update private.prog_mg_rounds set started_at = now() - interval '5 minutes'`);
  let r = await call('minigolf_round_finish', ['anna', 'AAAA', 'ABC123:solo']);
  ok(!r.counted && r.reason === 'solo', 'allein: zählt nicht');
  await call('minigolf_round_start', ['anna', 'AAAA', 'ABC123:m2', 6]);
  await call('minigolf_round_start', ['ben', 'BBBB', 'ABC123:m2', 6]);
  r = await call('minigolf_round_finish', ['anna', 'AAAA', 'ABC123:m2']);
  ok(!r.counted && r.reason === 'too_fast', 'zu schnell: zählt nicht');
  r = await call('minigolf_round_finish', ['anna', 'AAAA', 'ABC123:m2']);
  ok(!r.counted && r.reason === 'done', 'zweite Meldung derselben Runde: nichts');
  await call('minigolf_round_start', ['anna', 'AAAA', 'ABC123:m3', 6]);
  await call('minigolf_round_start', ['ben', 'BBBB', 'ABC123:m3', 6]);
  await q(`update private.prog_mg_rounds set started_at = now() - interval '3 minutes' where match_key = 'ABC123:m3'`);
  r = await call('minigolf_round_finish', ['anna', 'AAAA', 'ABC123:m3']);
  ok(r.counted && await rounds(A) === 1, 'zu zweit, lang genug: zählt');
  ok(r.progress.unlocks.some(u => u.key === 'ball.stripes'), 'erster Ball nach einer Runde');
  r = await call('minigolf_round_finish', ['anna', 'AAAA', 'ABC123:m3']);
  ok(!r.counted && r.reason === 'already' && await rounds(A) === 1, 'doppelt gemeldet: nur einmal gezählt');
  ok((await call('minigolf_round_finish', ['ben', 'BBBB', 'ABC123:m3'])).counted, 'Mitspieler zählt seine eigene Runde');
  ok((await call('minigolf_round_finish', ['cara', 'CCCC', 'ABC123:m3'])).reason === 'not_started', 'ohne Start keine Runde');
  for (let i = 0; i < 31; i++) {
    const k = 'LIMIT1:r' + i;
    await call('minigolf_round_start', ['cara', 'CCCC', k, 3]); await call('minigolf_round_start', ['ben', 'BBBB', k, 3]);
    await q(`update private.prog_mg_rounds set started_at = now() - interval '2 minutes' where match_key = $1`, [k]);
    r = await call('minigolf_round_finish', ['cara', 'CCCC', k]);
  }
  ok(!r.counted && r.reason === 'daily_limit' && await rounds(C) === 30, 'höchstens 30 Runden am Tag');
}

// ── Admin besitzt jede Belohnung (ohne gespeicherte Freischaltung) ────────
{
  const total = Number((await one('select count(*) n from private.prog_rewards where active')).n);
  const own = async () => Number((await one('select count(*) n from private.prog_unlocks where account_id = $1', [C])).n);
  const before = (await me('cara')).unlocks.length, stored = await own();
  ok(before < total && (await err('progress_equip', ['cara', 'CCCC', 'frame', 'frame.million'])).includes('Noch nicht'), 'ohne Admin-Rolle nicht alles');
  await q(`update public.accounts set role = 'dev' where id = $1`, [C]);
  let r = await me('cara');
  ok(r.unlocks.length === total && r.next.length === 0 && r.catalog.every(x => x.unlocked && x.key && x.label), 'Admin: jede Belohnung, auch alle Bälle mit Namen');
  r = await call('progress_equip', ['cara', 'CCCC', 'frame', 'frame.million']);
  await call('progress_equip', ['cara', 'CCCC', 'trail', 'trail.stardust']);
  ok(r.equipped.frame === 'frame.million' && (await call('progress_frames', [[C]]))[C] === 'frame.million', 'Admin: ausrüsten, Rahmen in Listen sichtbar');
  ok(await own() === stored, 'nichts dauerhaft gespeichert');
  await q('update public.accounts set role = null where id = $1', [C]);
  r = await me('cara');
  ok(r.unlocks.length === before && !r.equipped.frame && !r.equipped.trail && !(await call('progress_frames', [[C]]))[C], 'ohne Rolle wieder weg');
  ok(!(await one(`select has_table_privilege('anon', 'private.prog_owned', 'select') v`)).v, 'Sicht für Clients gesperrt');
}

// ── 8. Rechte ────────────────────────────────────────────────────────────
{
  const priv = await one(`select has_table_privilege('anon', 'private.prog_players', 'select') t,
    has_function_privilege('anon', 'private.prog_daily(uuid, text, date, timestamptz)', 'execute') f,
    has_function_privilege('anon', 'public.progress_me(text, text)', 'execute') m`);
  ok(!priv.t && !priv.f && priv.m, 'Tabellen und interne Funktionen nicht für Clients, RPCs schon');
}

console.log(bad ? `✗ ${bad} von ${n} Prüfungen fehlgeschlagen` : `✓ Levelsystem: ${n} Prüfungen bestanden`);
