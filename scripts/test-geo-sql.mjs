// GeoGuessr: Migration „EU-Modus + weniger Wiederholungen“ gegen ein eingebettetes Postgres (PGlite).
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-geo-sql.mjs
// Geprüft: Migration läuft (auch doppelt), freie Partie Welt/EU und Ortsart, nur EU-Länder, gesehene Orte kommen nicht wieder,
// EU zählt nicht für Rekord/Bestenliste, Daily ohne die Vortage, Lobby-Einstellung „Karte“ und Lobby-Kandidaten.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const L = require('../games/geo/logic.js');
const Pool = require('../games/geo/locations.js').concat(require('../games/geo/spots.js'));
const read = p => readFileSync(join(ROOT, p), 'utf8');

let PGlite, pgcrypto;
try {
  ({ PGlite } = await import('@electric-sql/pglite'));
  ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto'));
} catch (_) { console.error('PGlite fehlt: npm i --no-save @electric-sql/pglite'); process.exit(1); }

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`create schema if not exists extensions; create schema if not exists private; create extension if not exists pgcrypto with schema extensions;
create role anon; create role authenticated;
create table public.accounts (id uuid primary key default gen_random_uuid(), username text unique not null, display_name text, avatar text, avatar_id text,
  locked boolean default false, ban_leaderboard boolean default false);
create table public.avatars (id text primary key, value text);
create table public.user_badges (user_id uuid, badge_type text);
create or replace function public._social_require_account(p_username text, p_code text) returns public.accounts language sql as $$
  select * from public.accounts where username = p_username $$;
create or replace function public._social_are_friends(a uuid, b uuid) returns boolean language sql as $$ select false $$;
create or replace function public._social_is_blocked(a uuid, b uuid) returns boolean language sql as $$ select false $$;
create table public.game_rooms (id uuid primary key default gen_random_uuid(), code text unique, game text, host_player_id text, max_players int,
  state jsonb, version int default 0, updated_at timestamptz default now());
create table public.game_room_members (room_id uuid references public.game_rooms(id) on delete cascade, player_id text, player_name text,
  is_host boolean default false, member_token uuid, score int default 0, joined_at timestamptz default now(), last_seen timestamptz default now(),
  primary key (room_id, player_id));
create or replace function public.game_room_code() returns text language sql volatile as $$ select upper(substr(md5(random()::text), 1, 6)) $$;
create or replace function private.draw_int(v jsonb, d int) returns int language sql immutable as $$
  select case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric::int else d end $$;
create or replace function private.draw_bool(v jsonb, d boolean) returns boolean language sql immutable as $$
  select case when jsonb_typeof(v) = 'boolean' then (v #>> '{}')::boolean else d end $$;
insert into public.accounts(username, display_name) values ('anna', 'Anna'), ('ben', 'Ben');`);

const q = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => Object.values((await q(sql, args))[0])[0];
const step = m => console.log('✓ ' + m);
const byId = new Map(Pool.map(l => [l.id, l]));
const migration = read('supabase/migrations/20261204120000_geo_eu_zufall.sql');

await db.exec(read('supabase/schema/73_geoguessr.sql'));
await db.exec(read('supabase/seed/geo_locations.sql'));
await db.exec(read('supabase/schema/74_geo_rooms.sql'));
await db.exec(migration); await db.exec(migration);
await db.exec(read('supabase/schema/73_geoguessr.sql')); await db.exec(read('supabase/schema/74_geo_rooms.sql'));
step('Schema und Migration laufen, auch wiederholt');

assert.deepEqual((await q(`select distinct country from public.geo_locations where private.geo_is_eu(country) order by 1`)).map(r => r.country).sort(), [...L.EU_COUNTRIES].sort());
step('EU-Länder: SQL = JS, alle 27 im Ortspool');

const play = async (user, region) => {
  const g = await one(`select public.geo_game_start($1, 'x', $2)`, [user, region]);
  let res;
  for (let n = 1; n <= 5; n++) { const p = g.plan[n - 1]; res = await one(`select public.geo_guess($1,'x',$2,$3,$4,$5,$6)`, [user, g.id, n, p.id, p.olat, p.olng]); }
  return { start: g, end: res.game };
};
assert.equal((await one(`select public.geo_game_start('anna','x')`)).region, 'world');
const seen = [];
for (let i = 0; i < 30; i++) {
  const { start, end } = await play('anna', 'eu');
  assert.equal(start.region, 'eu'); assert.equal(start.plan.length, 20);
  assert.ok(start.plan.every(p => L.isEu(byId.get(p.id).country)), 'Ort außerhalb der EU');
  assert.equal(new Set(start.plan.map(p => byId.get(p.id).country)).size, 20, 'Länder doppelt');
  for (const r of end.rounds) { assert.ok(!seen.includes(r.loc), `Wiederholung: ${byId.get(r.loc).name} in Partie ${i + 1}`); seen.push(r.loc); }
}
step(`30 EU-Partien (150 Runden): nur EU, kein Ort doppelt, ${new Set(seen.map(id => byId.get(id).country)).size} Länder`);

const st = await one(`select public.geo_state('anna','x')`);
assert.equal(st.free, null); assert.equal(st.best, null, 'EU zählt nicht als Rekord');
assert.equal((await one(`select public.geo_leaderboard('anna','x','global')`)).total, 0);
await one(`select public.geo_game_start('anna','x','world')`);
await one(`select public.geo_game_start('anna','x','eu')`);
assert.equal((await one(`select public.geo_state('anna','x')`)).free.region, 'eu');
assert.equal(await one(`select count(*)::int from public.geo_games where mode = 'free' and status = 'active'`), 1, 'nur eine laufende freie Partie');
await play('anna', 'world');
assert.equal((await one(`select public.geo_leaderboard('anna','x','global')`)).total, 1);
step('Eine laufende freie Partie; nur die Weltkarte zählt für Rekord und Bestenliste');

for (const [region, kind] of [['world', 'random'], ['eu', 'random'], ['world', 'mix'], ['eu', 'mix'], ['world', 'town']]) {
  const used = new Set(); let spotRounds = 0;
  for (let i = 0; i < 12; i++) {
    const g = await one(`select public.geo_game_start('ben','x',$1,$2)`, [region, kind]);
    assert.equal(g.kind, kind); assert.equal(g.plan.length, 20);
    for (const p of g.plan) {
      const l = byId.get(p.id);
      if (region === 'eu') assert.ok(L.isEu(l.country));
      if (kind !== 'mix') assert.equal(L.isSpot(p.id), kind === 'random');
      if (L.isSpot(p.id)) { assert.ok(p.lat === l.lat && p.olat === l.lat && p.olng === l.lng, 'Zufallsstelle mit Versatz'); spotRounds++; }
    }
    const p = g.plan[0], r = await one(`select public.geo_guess('ben','x',$1,1,$2,$3,$4)`, [g.id, p.id, p.olat, p.olng]);
    assert.equal(r.game.rounds[0].points, 5000); assert.ok(!used.has(p.id), 'gespielte Stelle kommt wieder'); used.add(p.id);
  }
  if (kind === 'mix') assert.ok(spotRounds / 240 > 0.55 && spotRounds / 240 < 0.85, 'gemischt: ' + spotRounds / 240);
}
step('Ortsart: Städtenah / echter Zufall / gemischt, Zufallsstellen ohne Versatz, 5000 Punkte auf der Stelle');

const days = [];
for (let d = 1; d <= 20; d++) days.push((await one(`select to_jsonb(private.geo_daily_plan(date '2027-01-01' + $1::int))`, [d])));
assert.ok(days.every(p => p.length === 20 && new Set(p.map(id => byId.get(id).country)).size === 20 && p.every(id => !L.isSpot(id))));
const firstFive = days.flatMap(p => p.slice(0, 5));
assert.equal(new Set(firstFive).size, firstFive.length, 'Daily wiederholt Orte');
step('Daily: 20 Länder je Tag, in 20 Tagen kein Ort doppelt');

const dA = (await one(`select public.geo_state('anna','x')`)).daily, dB = (await one(`select public.geo_state('ben','x')`)).daily;
assert.deepEqual(dA.plan, dB.plan, 'Daily ist nicht für alle gleich'); assert.equal(dA.day, dB.day);
await db.query(`delete from private.geo_seen`);
assert.deepEqual((await one(`select public.geo_state('ben','x')`)).daily.plan, dA.plan);
step('Daily: zwei Konten bekommen denselben Plan (Orte, Reihenfolge, Zufallspunkte)');

const token = randomUUID(), pid = 'g:test';
const room = (await q(`select * from public.geo_room_create($1,'Host','',$2,'{"region":"eu"}')`, [pid, token]))[0];
const state = async () => one(`select state from public.game_rooms where id=$1`, [room.room_id]);
assert.equal((await state()).settings.region, 'eu');
await q(`select public.geo_room_configure($1,$2,$3,'{"hp":3000}')`, [room.room_id, pid, token]);
assert.equal((await state()).settings.region, 'eu', 'Karte bleibt bei anderen Änderungen erhalten');
await q(`select public.geo_room_join($1,'g:zwei','Zwei','',$2)`, [room.room_code, randomUUID()]);
const roomSeen = new Set();
for (let i = 0; i < 8; i++) {
  const c = await one(`select public.geo_room_candidates($1,$2,$3)`, [room.room_id, pid, token]);
  assert.equal(c.length, 12); assert.ok(c.every(x => L.isEu(byId.get(x.id).country) && !L.isSpot(x.id)));
  const plan = c.slice(0, 10).map((x, k) => ({ id: x.id, pano: `mock-${x.id}-${k}`, lat: x.olat, lng: x.olng }));
  plan.forEach(x => { assert.ok(!roomSeen.has(x.id), 'Lobby wiederholt einen Ort'); roomSeen.add(x.id); });
  await q(`select public.geo_room_start($1,$2,$3,$4::jsonb)`, [room.room_id, pid, token, JSON.stringify(plan)]);
  await q(`select set_config('spioniro.geo_rpc','1',false)`);
  await q(`update public.game_rooms set state = state || '{"phase":"final"}' where id=$1`, [room.room_id]);
}
assert.ok(await one(`select count(*)::int from private.geo_seen where player_key='g:zwei'`) >= 1);
await q(`select public.geo_room_configure($1,$2,$3,'{"region":"world"}')`, [room.room_id, pid, token]);
assert.ok((await one(`select public.geo_room_candidates($1,$2,$3)`, [room.room_id, pid, token])).some(x => !L.isEu(byId.get(x.id).country)));
step(`Lobby: Karte EU/Welt, ${roomSeen.size} geplante Orte in 8 Partien ohne Wiederholung`);

console.log('GeoGuessr-SQL OK');
