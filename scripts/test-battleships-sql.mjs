// Schiffe versenken (supabase/schema/20_battleships.sql) gegen ein eingebettetes Postgres (PGlite).
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-battleships-sql.mjs
// Geprüft: Lobby-Start nur durch den Host mit 2 Spielern, Items-Schalter nur Host/Lobby, Aufstellen → Spiel,
// Sonar: Zählung gegen die geheime Flotte (ohne beschossene Felder, Rand), Punkte = versenkt − eingelöst,
// kein Zugwechsel, nur am Zug, nur mit Items, Schuss/Versenken wie bisher, `secret` für anon nicht lesbar.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let PGlite;
try { ({ PGlite } = await import('@electric-sql/pglite')); }
catch (_) { console.error('PGlite fehlt: npm i --no-save @electric-sql/pglite'); process.exit(1); }

const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
await db.exec(readFileSync(join(ROOT, 'supabase/schema/20_battleships.sql'), 'utf8'));
await db.exec(readFileSync(join(ROOT, 'supabase/schema/20_battleships.sql'), 'utf8'));   // idempotent

let n = 0;
const ok = (cond, msg) => { if (!cond) { console.error('✗ ' + msg); process.exit(1); } n++; };
const one = async (sql, args) => (await db.query(sql, args)).rows[0];
const rpc = async (sql, args) => { try { return { v: await one(sql, args) }; } catch (e) { return { err: e.message }; } };
const state = async id => (await one('select state from battleships_rooms where id = $1', [id])).state;

// Flotte A: alle Schiffe waagerecht in den Zeilen 0,2,4,6,8 ab Spalte 0
const fleet = rows => [['Schlachtschiff', 5], ['Kreuzer', 4], ['Zerstörer', 3], ['U-Boot', 3], ['Patrouillenboot', 2]]
  .map(([name, len], i) => ({ name, cells: Array.from({ length: len }, (_, c) => [rows[i], c]) }));

const room = await one(`select * from battleships_create_room(false, 'A', 'Alice')`);
const id = room.room_id;
ok((await rpc(`select battleships_start($1, 'A')`, [id])).err?.includes('need 2 players'), 'Start mit nur einem Spieler abgelehnt');
await one(`select battleships_join_room($1, 'B', 'Bob')`, [room.room_code]);
ok((await rpc(`select battleships_configure($1, 'B', true)`, [id])).err?.includes('only host'), 'Gast darf Items nicht schalten');
ok(!(await rpc(`select battleships_configure($1, 'A', true)`, [id])).err, 'Host schaltet Items an');
ok((await state(id)).items === true, 'state.items gesetzt');
ok((await rpc(`select battleships_start($1, 'B')`, [id])).err?.includes('only host'), 'Gast darf nicht starten');
ok(!(await rpc(`select battleships_start($1, 'A')`, [id])).err, 'Host startet');
ok((await state(id)).phase === 'placing', 'Phase placing');
ok(!(await rpc(`select battleships_start($1, 'A')`, [id])).err, 'zweiter Start ist harmlos');
ok((await rpc(`select battleships_configure($1, 'A', false)`, [id])).err?.includes('not in lobby'), 'Items nach dem Start fest');

await one(`select battleships_place($1, 'A', $2)`, [id, JSON.stringify(fleet([0, 2, 4, 6, 8]))]);
await one(`select battleships_place($1, 'B', $2)`, [id, JSON.stringify(fleet([1, 3, 5, 7, 9]))]);
let s = await state(id);
ok(s.phase === 'playing', 'beide bereit → playing');
// A ist am Zug (für den Test festlegen)
await db.query(`update battleships_rooms set state = jsonb_set(state, '{turnIdx}', '0') where id = $1`, [id]);

ok((await rpc(`select battleships_sonar($1, 'A', 1, 1)`, [id])).err?.includes('not enough points'), 'Sonar ohne Punkte abgelehnt');
// A versenkt Patrouillenboot (Zeile 9, Spalten 0–1) und U-Boot (Zeile 7, 0–2): 2 Punkte
for (const [r, c] of [[9, 0], [9, 1], [7, 0], [7, 1], [7, 2]]) {
  const res = (await one(`select battleships_fire($1, 'A', $2, $3) r`, [id, r, c])).r;
  ok(res.hit, `Treffer ${r},${c}`);
}
s = await state(id);
ok(s.players[0].sunk === 2, 'zwei Schiffe versenkt');
ok((await rpc(`select battleships_sonar($1, 'B', 1, 1)`, [id])).err?.includes('not your turn'), 'Sonar nur am Zug');
// Sonar um (8,1): Zeile 7 versenkt/beschossen, Zeile 9 beschossen → 0; um (5,1): Zeile 5 Spalten 0–2 → 3
const r1 = (await one(`select battleships_sonar($1, 'A', 5, 1) r`, [id])).r;
ok(r1.n === 3, 'Sonar zählt 3 Schiffsfelder (Zerstörer Zeile 5), bekam ' + r1.n);
s = await state(id);
ok(s.turnIdx === 0, 'Sonar kostet keinen Zug');
ok(s.players[0].spent === 2 && s.players[0].sonars.length === 1 && s.players[0].sonars[0].n === 3, 'Sonar gespeichert, 2 Punkte eingelöst');
ok((await rpc(`select battleships_sonar($1, 'A', 0, 0)`, [id])).err?.includes('not enough points'), 'ohne weitere Punkte kein zweites Sonar');
ok((await rpc(`select battleships_sonar($1, 'A', 10, 0)`, [id])).err, 'Feld außerhalb abgelehnt');

// Ohne Items: Sonar gesperrt
const room2 = await one(`select * from battleships_create_room(false, 'C', 'Cleo')`);
await one(`select battleships_join_room($1, 'D', 'Dan')`, [room2.room_code]);
await one(`select battleships_start($1, 'C')`, [room2.room_id]);
await one(`select battleships_place($1, 'C', $2)`, [room2.room_id, JSON.stringify(fleet([0, 2, 4, 6, 8]))]);
await one(`select battleships_place($1, 'D', $2)`, [room2.room_id, JSON.stringify(fleet([1, 3, 5, 7, 9]))]);
ok((await rpc(`select battleships_sonar($1, 'C', 1, 1)`, [room2.room_id])).err?.includes('items off'), 'Sonar ohne Items gesperrt');

// Alte Clients: Platzieren in Phase lobby funktioniert weiter
const room3 = await one(`select * from battleships_create_room(false, 'E', 'Emil')`);
await one(`select battleships_join_room($1, 'F', 'Fay')`, [room3.room_code]);
await one(`select battleships_place($1, 'E', $2)`, [room3.room_id, JSON.stringify(fleet([0, 2, 4, 6, 8]))]);
await one(`select battleships_place($1, 'F', $2)`, [room3.room_id, JSON.stringify(fleet([1, 3, 5, 7, 9]))]);
ok((await state(room3.room_id)).phase === 'playing', 'Ablauf ohne Start (alte Clients) bleibt möglich');

// Rechte: secret nicht lesbar
await db.exec('set role anon');
ok((await rpc('select secret from battleships_rooms limit 1')).err, 'secret für anon gesperrt');
ok(!(await rpc('select state from battleships_rooms limit 1')).err, 'state für anon lesbar');
await db.exec('reset role');

console.log(`✓ Schiffe versenken SQL: ${n} Prüfungen (Lobby-Start, Items-Schalter, Sonar, Rechte)`);
