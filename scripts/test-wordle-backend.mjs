import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const context = { window: {} };
vm.runInNewContext(readFileSync(new URL('../env.js',import.meta.url),'utf8'),context);
const e = context.window.ENV, headers = { apikey: e.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer '+e.SUPABASE_PUBLISHABLE_KEY, 'Content-Type':'application/json' };
async function rpc(name,args) {
  const response = await fetch(e.SUPABASE_URL+'/rest/v1/rpc/'+name,{ method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(15000) });
  const text = await response.text(); let body;
  try { body = text ? JSON.parse(text) : null; } catch (_) { throw Error('Unexpected API response: '+response.status); }
  if (!response.ok) throw Error(body?.message||'API '+response.status);
  return body;
}
const suffix = Date.now().toString(36), a = {p_username:'qwsa'+suffix,p_code:'WS1A'}, b = {p_username:'qwsb'+suffix,p_code:'WS2B'}, created=[];
const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date());
const sync = (auth,state) => rpc('wordle_daily_sync',{...auth,p_day:today,p_language:'de',p_state:state});
const state = guesses => ({sourceVersion:2,answer:'APFEL',guesses});
try {
  for (const auth of [a,b]) { auth.p_code = await rpc('account_register',{...auth,p_display_name:'QA Wordle Sync'}); created.push(auth); }
  assert.equal(await sync(a,null),null);
  assert.deepEqual((await sync(a,state(['BLUME']))).guesses,['BLUME']);
  assert.deepEqual((await sync(a,null)).guesses,['BLUME']);
  assert.equal(await sync(b,null),null);
  await assert.rejects(sync({...a,p_code:'ZZZZ'},null));
  const branches = await Promise.all([sync(a,state(['BLUME','TISCH'])),sync(a,state(['BLUME','LAMPE']))]);
  assert.deepEqual(branches[0].guesses,branches[1].guesses,'parallel devices converge on one history');
  const guesses = [...branches[0].guesses,'APFEL'];
  const done = await sync(a,state(guesses)); assert.equal(done.ended,true); assert.equal(done.solved,true);
  assert.deepEqual((await sync(a,state([]))).guesses,guesses);
  await rpc('wordle_daily_submit',{...a,p_day:today,p_language:'de',p_attempts:1,p_solved:true});
  const results = await rpc('wordle_daily_friends',{...a,p_day:today,p_language:'de'});
  assert.equal(results.find(r=>r.is_me).attempts,3);
  assert.ok(results.find(r=>r.is_me).username&&'avatar' in results.find(r=>r.is_me),'Freundesliste liefert Benutzername und Profilbild für die Bestenlisten-Zeilen');
  assert.equal((await rpc('wordle_daily_friends',{...b,p_day:today,p_language:'de'})).length,0);
  const direct = await fetch(e.SUPABASE_URL+'/rest/v1/wordle_daily_progress?select=*',{headers}); assert.equal(direct.ok,false);
  console.log('Public Pi API: second device, parallel writes, immutable result, account isolation, credentials and direct-table protection passed.');
} finally {
  for (const auth of created) await rpc('account_delete',auth);
}
console.log('Temporary Wordle test accounts deleted.');
