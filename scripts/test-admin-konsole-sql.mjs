// Admin-Konsole v2 (supabase/schema/89_admin_konsole.sql) gegen ein eingebettetes Postgres (PGlite) mit nachgebauten Tabellen.
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-admin-konsole-sql.mjs
// Geprüft: Aktivität je Tag/Stunde (Heartbeat, Lücken, Stundenwechsel, Nachtrag), Tages-Raster und Wochentag × Uhrzeit,
// Lobby-Archiv (Mitglieder ohne Tokens, Drosselung, Phasenwechsel, Schließen, offene Lobbys), Konto löschen,
// Secret-Codes für Ball-Skins/Profilbilder, Belohnungs-Profilbild verwenden, Rechte, idempotent.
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
create table public.accounts (id uuid unique not null default gen_random_uuid(), username text primary key, display_name text not null, avatar text not null default '',
  avatar_id text, code_hash text, role text, locked boolean default false, locked_until timestamptz, last_seen_at timestamptz);
create table public.account_admin_audit (id bigint generated always as identity primary key, admin_username text not null, target_username text not null, action text not null, created_at timestamptz not null default now());
create table public.presence_sessions (user_id uuid, game_id text, last_seen_at timestamptz);
create table private.account_activity (id bigint generated always as identity primary key, account_id uuid not null references public.accounts(id) on delete cascade,
  started_at timestamptz not null, last_seen_at timestamptz not null, last_game_id text);
create table public.account_custom_avatars (account_id uuid primary key references public.accounts(id) on delete cascade, image bytea not null, mime text not null, version integer not null default 1, updated_at timestamptz not null default now());
create table public.secret_reward_codes (id uuid primary key default gen_random_uuid(), code_hash bytea not null unique, code_hint text not null, label text not null, reward jsonb not null,
  max_redemptions integer not null default 1, redemption_count integer not null default 0, starts_at timestamptz not null default now(), expires_at timestamptz, active boolean not null default true, created_by text not null, created_at timestamptz not null default now());
create table public.account_entitlements (account_id uuid not null references public.accounts(id) on delete cascade, entitlement_key text not null, label text not null, reward jsonb not null, source_code_id uuid, unlocked_at timestamptz not null default now(), primary key (account_id, entitlement_key));
create table public.game_rooms (id uuid primary key default gen_random_uuid(), code text, game text, state jsonb not null default '{}', updated_at timestamptz default now());
create table public.game_room_members (room_id uuid references public.game_rooms(id) on delete cascade, player_id text, player_name text, member_token uuid default gen_random_uuid(), is_host boolean, score int default 0, joined_at timestamptz default now(), last_seen timestamptz default now());
create table public.battleships_rooms (id uuid primary key default gen_random_uuid(), code text, state jsonb not null default '{}', secret jsonb);
create or replace function private.admin_console_actor(p_token text) returns text language plpgsql as $$
begin if p_token = repeat('T', 32) then return 'admin'; end if; raise exception 'Admin-Sitzung ist abgelaufen'; end $$;
create or replace function public._social_require_account(p_username text, p_code text) returns accounts language plpgsql security definer set search_path = public, extensions as $$
declare v accounts%rowtype;
begin
  select * into v from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if v.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v.code_hash) then raise exception 'wrong code'; end if;
  return v;
end $$;
insert into public.accounts(username, display_name, code_hash, role) values
  ('admin', 'Admin', extensions.crypt('AAAA', extensions.gen_salt('bf', 4)), 'dev'),
  ('ben', 'Ben', extensions.crypt('BBBB', extensions.gen_salt('bf', 4)), null),
  ('cara', 'Cara', extensions.crypt('CCCC', extensions.gen_salt('bf', 4)), null);
-- Phase vor der Umstellung (für den Nachtrag): Ben 2026-11-20 10:50–11:20 Berlin
insert into private.account_activity(account_id, started_at, last_seen_at)
  select id, '2026-11-20 10:50 Europe/Berlin', '2026-11-20 11:20 Europe/Berlin' from public.accounts where username = 'ben';`);
// „Was ein Konto besitzt“ (45) und die Extras-Liste (46) – nur die benötigten Teile, Code-Prüfung nachgebaut
const part = (file, re) => { const m = readFileSync(join(ROOT, 'supabase/schema', file), 'utf8').match(re); if (!m) throw new Error('Abschnitt fehlt in ' + file); return m[0]; };
await db.exec(`create or replace function private.code_matches(p_hash text, p_code text) returns boolean language sql as $$ select p_hash = extensions.crypt(p_code, p_hash) $$;`);
await db.exec(part('45_secret_reward_codes.sql', /create or replace view private\.account_owned_entitlements as[\s\S]*?;[\r\n]/));
await db.exec(part('46_private_secret_backgrounds.sql', /create or replace function public\.account_secret_rewards[\s\S]*?[\r\n]\$\$;/));
const sql = readFileSync(join(ROOT, 'supabase/schema/89_admin_konsole.sql'), 'utf8');
await db.exec(sql);
await db.exec(`drop trigger if exists trg_accounts_activity on public.accounts;
create trigger trg_accounts_activity after update of last_seen_at on public.accounts for each row execute function private.track_account_activity();`);
await db.exec(sql);   // idempotent (Nachtrag darf nicht doppelt zählen)

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); process.exitCode = 1; } };
const q = async (s, a = []) => (await db.query(s, a)).rows;
const one = async (s, a = []) => (await q(s, a))[0];
const T = 'T'.repeat(32);
const call = async (fn, args) => (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r;
const err = async (fn, args) => { try { await call(fn, args); return null; } catch (e) { return e.message; } };
const id = async u => (await one('select id from public.accounts where username = $1', [u])).id;
const B = await id('ben'), C = await id('cara');
const secs = async (acc, day) => (await one('select secs from private.account_activity_daily where account_id = $1 and day = $2', [acc, day]))?.secs || [];

// ── 1. Aktivität ─────────────────────────────────────────────────────────
{
  const s = await secs(B, '2026-11-20');
  ok(s[10] === 600 && s[11] === 1200, 'Nachtrag: 10 Min. in Stunde 10, 20 Min. in Stunde 11 (einmal, trotz zweimal eingespielt): ' + s[10] + '/' + s[11]);
  const seen = t => q(`update public.accounts set last_seen_at = $2::timestamptz where id = $1`, [C, t]);
  await seen('2026-11-23 13:58 Europe/Berlin');
  await seen('2026-11-23 13:59 Europe/Berlin');
  await seen('2026-11-23 14:02 Europe/Berlin');     // über den Stundenwechsel
  await seen('2026-11-23 14:20 Europe/Berlin');     // Lücke > 5 Min.: zählt nicht
  await seen('2026-11-23 14:21 Europe/Berlin');
  const c = await secs(C, '2026-11-23');
  ok(c[13] === 120 && c[14] === 180, 'Heartbeat: 2 Min. vor 14 Uhr, 2 + 1 Min. danach, Lücke 14:02–14:20 nicht gezählt: ' + c[13] + '/' + c[14]);
  const days = await one('select private.activity_days($1, 400) r', [C]);
  ok(days.r.length === 1 && days.r[0].m === 5, 'Tages-Raster je Person: 5 Minuten');
  const all = (await one('select private.activity_days(null, 400) r')).r;
  ok(all.length === 2 && all.every(d => d.n === 1), 'Tages-Raster gesamt mit Spielerzahl je Tag');
  const heat = (await one('select private.activity_heat($1, 52) r', [C])).r;
  ok(heat.length === 7 && heat[0].length === 24 && heat[0][13] === 2 && heat[0][14] === 3, 'Wochentag × Uhrzeit: Montag 13 Uhr 2 Min., 14 Uhr 3 Min.');
}

// ── 2. Lobby-Archiv ──────────────────────────────────────────────────────
{
  const room = (await one(`insert into public.game_rooms(code, game, state) values ('ABC234', 'draw', '{"phase":"lobby","seed":42}') returning id`)).id;
  await q(`insert into public.game_room_members(room_id, player_id, player_name, is_host) values ($1, 'account:x', 'Ben', true)`, [room]);
  await q(`update public.game_rooms set state = state || '{"v":1}' where id = $1`, [room]);   // gedrosselt: Mitglieder noch nicht drin
  await q(`update private.lobby_archive set last_seen = now() - interval '1 minute'`);
  await q(`update public.game_rooms set state = state || '{"v":2}' where id = $1`, [room]);
  let a = await one(`select * from private.lobby_archive where game = 'draw'`);
  ok(a && a.code === 'ABC234' && a.members.length === 1 && a.members[0].name === 'Ben' && !JSON.stringify(a.members).includes('member_token'), 'Archiv: Spiel aus Spalte, Code, Mitglieder ohne Token');
  ok(a.snapshot.state.seed === 42, 'Archiv: Seed im Stand');
  await q(`update public.game_rooms set state = '{"phase":"playing","seed":42}' where id = $1`, [room]);
  a = await one(`select * from private.lobby_archive where game = 'draw'`);
  ok(a.snapshot.state.phase === 'playing', 'Archiv: Phasenwechsel sofort übernommen');
  const ships = (await one(`insert into public.battleships_rooms(code, state, secret) values ('SHIP22', '{"phase":"placing"}', '{"ships":[1,2,3]}') returning id`)).id;
  const s = await one(`select snapshot from private.lobby_archive where game = 'battleships'`);
  ok(s && !('secret' in s.snapshot), 'Archiv: geheime Spalten (Schiffe) werden nicht gespeichert');
  const counts = (await one('select private.lobby_open_counts() r')).r;
  ok(counts.draw === 1 && counts.battleships === 1, 'offene Lobbys je Spiel');
  await q('delete from public.battleships_rooms where id = $1', [ships]);
  ok(!!(await one(`select closed_at from private.lobby_archive where game = 'battleships'`)).closed_at, 'gelöschter Raum: geschlossen im Archiv');
  ok(!('battleships' in (await one('select private.lobby_open_counts() r')).r), 'geschlossene Lobby zählt nicht als offen');
  const list = await call('admin_console_lobbies', [T, null, 50]);
  ok(list.length === 2 && list[0].open && list[0].seed === '42' && list[0].players.length === 1, 'Admin-Liste: offen zuerst, Seed, Spieler');
  const det = await call('admin_console_lobby', [T, 'draw', room]);
  ok(det.snapshot.state.seed === 42 && det.open === true, 'Admin-Detail: vollständiger Stand');
  ok((await err('admin_console_lobbies', ['x'.repeat(32), null, 50])) !== null, 'ohne Admin-Sitzung kein Zugriff');
}

// ── 3. Konto löschen ─────────────────────────────────────────────────────
{
  ok((await err('admin_console_delete_account', [T, 'cara', 'car'])).includes('Bestätigung'), 'Löschen: Bestätigung muss stimmen');
  ok((await err('admin_console_delete_account', [T, 'admin', 'admin'])).includes('Admin'), 'Löschen: keine Admin-Konten');
  await call('admin_console_delete_account', [T, 'Cara', 'cara']);
  ok(!await one(`select 1 from public.accounts where username = 'cara'`), 'Konto gelöscht');
  ok(!await one(`select 1 from private.account_activity_daily where account_id = $1`, [C]), 'Aktivität des Kontos mit gelöscht');
  ok(!!await one(`select 1 from public.account_admin_audit where target_username = 'cara' and action = 'Account gelöscht'`), 'Löschen im Protokoll');
}

// ── 4. Secret-Codes mit Ball-Skin / Profilbild ───────────────────────────
{
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(120, 7)]).toString('base64');
  ok((await err('admin_console_create_reward_code', [T, 'Lila Ball', 'minigolf.ball.lila', 'ball_skin', { base: 'lila', pattern: 'dots' }, '', 5, null, null])).includes('Farben'), 'Ball-Skin: Farben geprüft');
  ok((await err('admin_console_create_reward_code', [T, 'Lila Ball', 'minigolf.ball.lila', 'ball_skin', { base: '#aa00ff', pattern: 'foo' }, '', 5, null, null])).includes('Muster'), 'Ball-Skin: Muster geprüft');
  const ball = await call('admin_console_create_reward_code', [T, 'Lila Ball', 'minigolf.ball.lila', 'ball_skin', { name: 'Lila', base: '#AA00FF', accent: '#ffffff', pattern: 'dots' }, 'data:image/png;base64,' + png, 5, null, 'LILABALL2026']);
  ok(ball.secret_code === 'LILABALL2026' && ball.reward.skin.base === '#aa00ff' && ball.reward.skin.image_id && ball.reward.skin.id.length === 10, 'Ball-Skin-Code mit Aufdruck');
  ok((await err('admin_console_create_reward_code', [T, 'X', 'minigolf.ball.x', 'ball_skin', { base: '#000000' }, '', 1, null, 'LILABALL2026'])) !== null, 'doppelter Code abgelehnt');
  ok((await err('admin_console_create_reward_code', [T, 'Bild', 'avatar.test', 'avatar', {}, '', 1, null, null])).includes('Profilbild'), 'Profilbild-Code braucht ein Bild');
  ok((await err('admin_console_create_reward_code', [T, 'Bild', 'avatar.test', 'avatar', {}, Buffer.from('GIF89a' + 'x'.repeat(80)).toString('base64'), 1, null, null])).includes('PNG'), 'nur PNG/WebP');
  const av = await call('admin_console_create_reward_code', [T, 'Krone', 'avatar.krone', 'avatar', {}, png, 1, null, null]);
  ok(av.reward.kind === 'avatar' && av.reward.image_id, 'Profilbild-Code');
  const imgs = (await q('select * from public.reward_images_get($1::uuid[])', [[ball.reward.skin.image_id, av.reward.image_id]]));
  ok(imgs.length === 2 && imgs[0].mime === 'image/png', 'Bilder öffentlich abrufbar');
  ok((await err('account_reward_avatar_use', ['ben', 'BBBB', 'avatar.krone'])).includes('nicht freigeschaltet'), 'Profilbild nur mit Freischaltung');
  await q(`insert into public.account_entitlements(account_id, entitlement_key, label, reward) values ($1, 'avatar.krone', 'Krone', $2)`, [B, av.reward]);
  const v1 = await call('account_reward_avatar_use', ['ben', 'BBBB', 'avatar.krone']);
  const v2 = await call('account_reward_avatar_use', ['ben', 'BBBB', 'avatar.krone']);
  ok(v1 === `custom:${B}:1` && v2 === `custom:${B}:2` && (await one(`select avatar from public.accounts where id = $1`, [B])).avatar === v2, 'Belohnungs-Profilbild wird zum eigenen Profilbild');
}

// ── Admin besitzt jedes Extra, auch ohne Einlösen ────────────────────────
{
  const mine = await call('account_secret_rewards', ['admin', 'AAAA']);
  const keys = mine.map(e => e.entitlement_key).sort().join();
  ok(keys === 'avatar.krone,minigolf.ball.lila', 'Admin: jedes Extra aus allen Codes: ' + keys);
  ok(mine.find(e => e.entitlement_key === 'minigolf.ball.lila').reward.skin.base === '#aa00ff', 'Admin: eigener Ball mit Aussehen');
  ok((await call('account_secret_rewards', ['ben', 'BBBB'])).map(e => e.entitlement_key).join() === 'avatar.krone', 'andere bekommen nichts dazu');
  ok((await call('account_reward_avatar_use', ['admin', 'AAAA', 'avatar.krone'])).startsWith('custom:'), 'Admin: Belohnungs-Profilbild verwendbar');
  ok(Number((await one('select count(*) n from public.account_entitlements where account_id = $1', [await id('admin')])).n) === 0, 'nichts dauerhaft gespeichert');
}

// ── 5. Überblick + Schnellansicht + Rechte ───────────────────────────────
{
  const o = await call('admin_console_overview', [T]);
  ok(o.heat.length === 7 && Array.isArray(o.days) && typeof o.open_lobbies === 'object', 'Überblick');
  ok((await err('account_admin_activity', ['ben', 'BBBB', null])).includes('Berechtigung'), 'Schnellansicht nur für Dev');
  const qa = await call('account_admin_activity', ['admin', 'AAAA', 'ben']);
  ok(qa.days.length >= 1 && qa.heat.length === 7, 'Schnellansicht: Aktivität einer Person');
  const pr = await one(`select has_table_privilege('anon', 'private.lobby_archive', 'select') t, has_table_privilege('anon', 'private.reward_images', 'select') i,
    has_function_privilege('anon', 'private.activity_add(uuid, timestamptz, timestamptz)', 'execute') f, has_function_privilege('anon', 'public.reward_images_get(uuid[])', 'execute') g`);
  ok(!pr.t && !pr.i && !pr.f && pr.g, 'Tabellen/interne Funktionen gesperrt, Bild-Abruf offen');
}

console.log(bad ? `✗ ${bad} von ${n} Prüfungen fehlgeschlagen` : `✓ Admin-Konsole: ${n} Prüfungen bestanden`);
