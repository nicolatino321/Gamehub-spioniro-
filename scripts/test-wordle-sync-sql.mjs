// Run against temporary PGlite: npm install --prefix test-results/wordle-sql-runtime @electric-sql/pglite@0.3.15
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '../test-results/wordle-sql-runtime/node_modules/@electric-sql/pglite/dist/index.js';
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated;
    create table public.accounts(id uuid primary key, username text unique, code text);
    insert into public.accounts values('11111111-1111-1111-1111-111111111111','alice','AB12'),('22222222-2222-2222-2222-222222222222','bob','CD34');
    create function public._social_require_account(p_username text,p_code text) returns public.accounts language plpgsql as $$
      declare a public.accounts; begin select * into a from public.accounts where username=p_username and code=p_code; if a.id is null then raise exception 'bad credentials'; end if; return a; end $$;
    create table public.wordle_daily_results(user_id uuid references accounts(id) on delete cascade,day date,language text,attempts integer,solved boolean,primary key(user_id,day,language));`);
  await db.exec(readFileSync(new URL('../supabase/schema/69_wordle_progress.sql', import.meta.url), 'utf8'));
  const today = (await db.query("select (now() at time zone 'Europe/Berlin')::date::text as day")).rows[0].day;
  const state = guesses => ({ sourceVersion: 2, answer: 'APFEL', guesses });
  const sync = async (s, user = 'alice', code = 'AB12', date = today, language = 'de') => (await db.query('select public.wordle_daily_sync($1,$2,$3,$4,$5) as state', [user, code, date, language, s])).rows[0].state;
  assert.equal(await sync(null), null);
  assert.deepEqual((await sync(state(['BLUME']))).guesses, ['BLUME']);
  assert.deepEqual((await sync(null)).guesses, ['BLUME'], 'second device restores words');
  assert.deepEqual((await sync(state([]))).guesses, ['BLUME'], 'stale device cannot erase');
  assert.deepEqual((await sync(state(['TISCH']))).guesses, ['BLUME'], 'conflicting branch cannot overwrite');
  assert.equal(await sync(null, 'bob', 'CD34'), null, 'other account cannot read words');
  assert.equal(await sync(null, 'alice', 'AB12', today, 'en'), null, 'languages separate');
  await assert.rejects(sync(null, 'alice', 'XXXX'), /bad credentials/);
  await assert.rejects(sync({ ...state([]), guesses: ['<bad>'] }), /invalid guesses/);
  await assert.rejects(sync({ ...state([]), guesses: {} }), /invalid state/);
  await assert.rejects(sync({ ...state([]), guesses: ['APFEL', 'BLUME'] }), /invalid guesses/);
  await assert.rejects(sync(state([]), 'alice', 'AB12', '2000-01-01'), /invalid day/);
  const done = await sync(state(['BLUME', 'APFEL']));
  assert.equal(done.ended, true); assert.equal(done.solved, true);
  assert.deepEqual((await sync(state([]))).guesses, ['BLUME', 'APFEL']);
  assert.equal((await db.query('select attempts from wordle_daily_results')).rows[0].attempts, 2);
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from public.wordle_daily_progress'), /permission denied/);
  await db.exec('reset role');
  await db.query("insert into wordle_daily_results values ('22222222-2222-2222-2222-222222222222',$1,'de',2,true)", [today]);
  assert.equal(await sync(state(['BLUME']), 'bob', 'CD34'), null, 'unfinished board cannot replace old result');
  assert.equal((await sync(state(['BLUME', 'APFEL']), 'bob', 'CD34')).ended, true, 'old matching board imports');
  const permissions = (await db.query("select has_function_privilege('anon','wordle_daily_sync(text,text,date,text,jsonb)','execute') as rpc")).rows[0];
  assert.equal(permissions.rpc, true);
  console.log('Wordle SQL: restore, isolation, conflicts, immutable result, legacy import and validation passed.');
} finally { await db.close(); }
