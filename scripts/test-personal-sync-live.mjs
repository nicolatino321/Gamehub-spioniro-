import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { sudokuFixture,spioniroFixture } from './personal-sync-fixtures.mjs';
const schema=readFileSync(new URL('../supabase/schema/71_account_game_state.sql',import.meta.url),'utf8'),tests=readFileSync(new URL('../supabase/tests/personal_game_sync.sql',import.meta.url),'utf8');
const sql=`begin;set local client_min_messages=warning;\n${schema}\nselect set_config('test.sudoku',$fixture$${JSON.stringify(sudokuFixture())}$fixture$,true);select set_config('test.spioniro',$fixture$${JSON.stringify(spioniroFixture)}$fixture$,true);\n${tests}\nrollback;`;
const r=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8','spioniro-pi','docker','exec','-i','supabase-db','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-X'],{input:sql,encoding:'utf8',timeout:60000});
assert.equal(r.status,0,r.error?.message||r.stderr||r.stdout);assert.ok(r.stdout.includes('ROLLBACK'));
console.log('Pi SQL: Sudoku boards, personal word libraries, revisions, stale writes, input validation, account isolation, API role and cascade deletion passed; ROLLBACK confirmed.');
