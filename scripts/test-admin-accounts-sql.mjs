import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const migration = readFileSync(new URL('../supabase/migrations/20261109110421_admin_account_activity_verified.sql',import.meta.url),'utf8');
const tests = readFileSync(new URL('../supabase/tests/admin_accounts.sql',import.meta.url),'utf8');
const sql = `\\set ON_ERROR_STOP on\nbegin;\nset local client_min_messages=warning;\n${migration}\n${tests}\nrollback;\n`;
const result = spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8','spioniro-pi','docker','exec','-i','supabase-db','psql','-U','postgres','-d','postgres','-q'],{input:sql,encoding:'utf8',timeout:60000});
assert.equal(result.status,0,result.error?.message || result.stderr || result.stdout);
console.log('Admin SQL: Migration, Rechte, Profilbilder, Aktivitätsphasen und Admin-Endpunkte geprüft (ROLLBACK).');
