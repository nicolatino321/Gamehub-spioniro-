// Spioniro Rush: Parität games/rush/js/core/const.js ↔ supabase/schema/82_rush.sql (PostgreSQL).
// Vergleicht Punkte- und Zeitformel, lässt echte Autopilot-Läufe von private.rush_check prüfen (müssen
// durchgehen) und manipulierte Ergebnisse (müssen abgelehnt werden).
// Alles läuft in EINER Transaktion mit ROLLBACK – die Datenbank wird nicht verändert.
//   node scripts/test-rush-sql.mjs      (psql über RUSH_PSQL anpassbar, Standard: Raspberry Pi per SSH)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { distPoints, minTime, scoreOf } from '../games/rush/js/core/const.js';
import { createRun } from '../games/rush/js/core/run.js';
import { createBot } from '../games/rush/js/core/bot.js';

const PSQL = process.env.RUSH_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres';
const schema = readFileSync(new URL('../supabase/schema/82_rush.sql', import.meta.url), 'utf8');
let sql = `\\set ON_ERROR_STOP on\n\\pset format unaligned\n\\pset tuples_only on\nbegin;\nset local client_min_messages = warning;\n${schema}\n`;
const D = [0, 1, 2, 499, 500, 501, 999, 1000, 1234, 2500, 3499, 3500, 3501, 5000, 7000, 7001, 12345, 99999];
for (const d of D) sql += `select 'dp|${d}|' || private.rush_dist_points(${d});\n`;
for (const m of ['easy', 'normal', 'hard', 'daily']) for (const d of [0, 100, 2000, 5000, 6000, 7000, 9000, 20000]) sql += `select 'mt|${m}|${d}|' || private.rush_min_time('${m}', ${d});\n`;

// Echte Läufe
const runs = [];
for (const [mode, seed] of [['normal', 11], ['hard', 12], ['easy', 13], ['daily', 14], ['normal', 15]]) {
  const run = createRun({ seed, mode }); const bot = createBot(run);
  let t = 0; while (!run.R.over && run.dist < 2600 && t < 600) { run.update(1 / 60, null); t += 1 / 60; run.takeEvents(); run.takePicks(); }
  runs.push(run.result());
}
const chk = (r, o = {}) => {
  const v = { elapsed: r.time + 0.4, dist: r.dist, coins: r.coins, boost: r.boostPts, powers: r.powerCount, boosts: r.stats.powers.boost || 0, score: r.score, play: Math.round(r.time * 1000), ...o };
  return `select coalesce(private.rush_check('${r.mode}', ${v.elapsed}, ${v.dist}, ${v.coins}, ${v.boost}, ${v.powers}, ${v.boosts}, ${v.score}, ${v.play}), 'OK')`;
};
runs.forEach((r, i) => {
  sql += `select 'ok|${i}|' || (${chk(r)});\n`;
  sql += `select 'bad-score|${i}|' || (${chk(r, { score: r.score + 1 })});\n`;
  sql += `select 'bad-fast|${i}|' || (${chk(r, { elapsed: r.time * 0.5, play: Math.round(r.time * 500) })});\n`;
  sql += `select 'bad-coins|${i}|' || (${chk(r, { coins: r.dist + 200, score: scoreOf({ dist: r.dist, coins: r.dist + 200, boostPts: r.boostPts }) })});\n`;
  sql += `select 'bad-dist|${i}|' || (${chk(r, { dist: r.dist * 3, score: scoreOf({ dist: r.dist * 3, coins: r.coins, boostPts: r.boostPts }) })});\n`;
  sql += `select 'bad-boost|${i}|' || (${chk(r, { boost: r.boostPts + 5000, score: r.score + 5000 })});\n`;
  sql += `select 'bad-boosts|${i}|' || (${chk(r, { boosts: r.powerCount + 1 })});
`;
  sql += `select 'sc|${i}|' || private.rush_score(${r.dist}, ${r.coins}, ${r.boostPts});\n`;
});
sql += 'rollback;\n';

const res = spawnSync(PSQL, { input: sql, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (res.status !== 0) { console.error(res.stderr || res.stdout); process.exit(1); }
const out = res.stdout.split('\n').filter(l => l.includes('|'));
let n = 0;
for (const line of out) {
  const [k, a, b, c] = line.split('|');
  if (k === 'dp') { assert.equal(Number(b), distPoints(Number(a)), 'distPoints ' + a); n++; }
  else if (k === 'mt') { assert.ok(Math.abs(Number(c) - minTime(a, Number(b))) < 1e-6, `minTime ${a} ${b}: ${c} vs ${minTime(a, Number(b))}`); n++; }
  else if (k === 'ok') { assert.equal(b, 'OK', `echter Lauf ${a} abgelehnt: ${b} (${JSON.stringify(runs[a])})`); n++; }
  else if (k.startsWith('bad-')) { assert.notEqual(b, 'OK', `${k} ${a} wurde angenommen`); n++; }
  else if (k === 'sc') { assert.equal(Number(b), runs[a].score, 'score ' + a); n++; }
}
assert.ok(n >= D.length + 32 + runs.length * 8, 'zu wenige Ergebnisse: ' + n);
console.log(`✓ ${n} Vergleiche JS ↔ SQL bestanden (${runs.map(r => r.mode + ' ' + r.dist + ' m').join(', ')})`);
