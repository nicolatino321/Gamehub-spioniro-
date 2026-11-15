// All SQL changes and temporary test accounts are rolled back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const schema = readFileSync(new URL('../supabase/schema/70_chess_bot_progress.sql',import.meta.url),'utf8');
const tests = readFileSync(new URL('../supabase/tests/chess_bot_progress.sql',import.meta.url),'utf8');
const result = spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8','spioniro-pi','docker','exec','-i','supabase-db','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-X'],{input:`begin; set local client_min_messages=warning;\n${schema}\n${tests}\nrollback;`,encoding:'utf8',timeout:60000});
assert.equal(result.status,0,result.error?.message||result.stderr||result.stdout);
assert.ok(result.stdout.includes('ROLLBACK'));
console.log('Pi SQL: legacy import, multiple devices, idempotent counters, isolation, validation, API role and account deletion passed; ROLLBACK confirmed.');
