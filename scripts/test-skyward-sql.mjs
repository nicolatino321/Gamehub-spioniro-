// Skyward Defense: Server-Test für den Kontofortschritt (account_game_states, game='skyward').
// Prüft die Dokumentprüfung (gültiger Stand aus progress.js, fehlerhafte Varianten), den Sync-RPC
// (Lesen, Schreiben, Revisionskonflikt, falsche Zugangsdaten) und das Löschen per Kaskade.
// Alles läuft in EINER Transaktion mit ROLLBACK – die Datenbank wird nicht verändert.
// Aufruf: node scripts/test-skyward-sql.mjs   (psql über SKY_PSQL anpassbar, Standard: Raspberry Pi per SSH)
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
for (const f of ['towers.js', 'enemies.js', 'maps.js', 'progress.js']) require('../games/skyward-defense/js/' + f);
const PR = globalThis.SkyProgress;
const PSQL = process.env.SKY_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres';
const schema = readFileSync(new URL('../supabase/schema/71_account_game_state.sql', import.meta.url), 'utf8');

const good = PR.defaults();
good.maps.meadow.normal = 1; good.maps.meadow.endless = 47; good.maps.meadow.chal = ['thrift', 'armor'];
good.ach.firstWin = Date.now(); good.stats.kills = 12345; good.skins.guard = 'autumn'; good.prefs.fx = 'low';
const variants = {
  extraKey: { ...good, hack: 1 },
  mapsArray: { ...good, maps: [] },
  badMapKey: { ...good, maps: { ...good.maps, 'Böse Karte': {} } },
  mapString: { ...good, maps: { ...good.maps, meadow: { ...good.maps.meadow, normal: 'ja' } } },
  mapExtraField: { ...good, maps: { ...good.maps, meadow: { ...good.maps.meadow, gold: 1 } } },
  chalTooMany: { ...good, maps: { ...good.maps, meadow: { ...good.maps.meadow, chal: Array(9).fill('x') } } },
  negStat: { ...good, stats: { ...good.stats, kills: -5 } },
  bigStat: { ...good, stats: { ...good.stats, kills: 1e15 } },
  skinLong: { ...good, skins: { guard: 'x'.repeat(40) } },
  prefObject: { ...good, prefs: { ...good.prefs, fx: { a: 1 } } },
  tooLarge: { ...good, ach: Object.fromEntries(Array.from({ length: 70 }, (_, i) => ['a' + i, 1])) }
};
const lit = o => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;

let sql = `\\set ON_ERROR_STOP on\n\\pset format unaligned\n\\pset tuples_only on\nbegin;\nset local client_min_messages = warning;\n${schema}\n`;
sql += `select 'good|' || private.account_game_state_valid('skyward', ${lit(good)});\n`;
for (const [k, v] of Object.entries(variants)) sql += `select 'bad_${k}|' || private.account_game_state_valid('skyward', ${lit(v)});\n`;
sql += `select 'sudoku_untouched|' || private.account_game_state_valid('sudoku', '{"x":1}'::jsonb);\n`;
sql += String.raw`
set local search_path = public, extensions;
insert into public.accounts (username, display_name, code_hash) values ('sky_test_a', 'Pip', crypt('SK12', gen_salt('bf')));
do $t$
declare r jsonb; r2 jsonb; ok boolean;
begin
  r := public.account_game_state_sync('sky_test_a', 'SK12', 'skyward', null, null);
  assert (r->>'revision')::int = 0 and r->'state' = 'null'::jsonb, 'leerer Startzustand';
  r := public.account_game_state_sync('sky_test_a', 'SK12', 'skyward', 0, ${lit(good)});
  assert (r->>'revision')::int = 1 and (r->>'conflict')::boolean = false, 'erstes Schreiben';
  r2 := public.account_game_state_sync('sky_test_a', 'SK12', 'skyward', 0, ${lit(good)});
  assert (r2->>'conflict')::boolean = true and (r2->>'revision')::int = 1, 'veraltete Revision → Konflikt';
  r := public.account_game_state_sync('sky_test_a', 'SK12', 'skyward', null, null);
  assert r->'state'->'maps'->'meadow'->>'endless' = '47', 'Stand gelesen';
  begin
    perform public.account_game_state_sync('sky_test_a', 'SK12', 'skyward', 1, ${lit(variants.extraKey)});
    ok := false;
  exception when others then ok := true; end;
  assert ok, 'ungültiger Stand wird abgelehnt';
  begin
    perform public.account_game_state_sync('sky_test_a', 'XXXX', 'skyward', null, null);
    ok := false;
  exception when others then ok := true; end;
  assert ok, 'falscher Code wird abgelehnt';
  begin
    perform public.account_game_state_sync('sky_test_a', 'SK12', 'tetris', null, null);
    ok := false;
  exception when others then ok := true; end;
  assert ok, 'unbekanntes Spiel wird abgelehnt';
  delete from public.accounts where username = 'sky_test_a';
  assert not exists (select 1 from public.account_game_states s where s.game = 'skyward' and s.state->'maps'->'meadow'->>'endless' = '47'), 'Kontolöschung entfernt den Stand';
end $t$;
select 'flows|ok';
rollback;
`;

const [cmd, ...args] = PSQL.split(' ');
const out = spawnSync(cmd, args, { input: sql, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
if (out.status !== 0) { console.error(out.stderr || out.stdout); process.exit(1); }
const lines = new Map(out.stdout.split('\n').filter(l => l.includes('|')).map(l => { const k = l.indexOf('|'); return [l.slice(0, k), l.slice(k + 1)]; }));
let n = 0;
const expect = (k, v) => { if (lines.get(k) !== v) { console.error(`${k}: erwartet ${v}, erhalten ${lines.get(k)}`); process.exit(1); } n++; };
expect('good', 'true');
for (const k of Object.keys(variants)) expect('bad_' + k, 'false');
expect('sudoku_untouched', 'false');
expect('flows', 'ok');
console.log(`Skyward-SQL: ${n} Prüfungen bestanden (Rollback, DB unverändert).`);
