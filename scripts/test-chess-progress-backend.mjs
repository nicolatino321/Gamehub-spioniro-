import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const context={window:{}};vm.runInNewContext(readFileSync(new URL('../env.js',import.meta.url),'utf8'),context);
const env=context.window.ENV,headers={apikey:env.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
async function rpc(name,args){
  const r=await fetch(env.SUPABASE_URL+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  const text=await r.text(),body=text?JSON.parse(text):null;if(!r.ok)throw Error(body?.message||'API '+r.status);return body;
}
const suffix=Date.now().toString(36),a={p_username:'qcba'+suffix,p_code:'CB1A'},b={p_username:'qcbb'+suffix,p_code:'CB2B'},created=[];
const sync=(auth,device,counts={},legacy={})=>rpc('chess_bot_progress_sync',{...auth,p_device_id:device,p_counts:counts,p_legacy:legacy});
try{
  for(const auth of [a,b]){auth.p_code=await rpc('account_register',{...auth,p_display_name:'QA Bot Sync'});created.push(auth);}
  assert.equal((await sync(a,'device_test_a',{}, {willi:3})).wins.willi,3);
  await Promise.all([sync(a,'device_test_a',{willi:2}),sync(a,'device_test_b',{willi:3})]);
  assert.equal((await sync(a,'device_test_c')).wins.willi,8,'independent devices add new victories');
  assert.equal((await sync(a,'device_test_a',{willi:1},{willi:2})).wins.willi,8,'retries and smaller legacy counts do not erase or duplicate');
  assert.deepEqual((await sync(b,'device_test_a')).wins,{},'accounts isolated');
  await assert.rejects(sync({...a,p_code:'ZZZZ'},'device_test_a'));
  await assert.rejects(sync(a,'device_test_a',{unknown:1}));
  await assert.rejects(sync(a,'device_test_a',{willi:-1}));
  for(const table of ['chess_bot_legacy_wins','chess_bot_device_wins']){
    const direct=await fetch(env.SUPABASE_URL+'/rest/v1/'+table+'?select=*',{headers});assert.equal(direct.ok,false);
  }
  console.log('Public Pi API: old wins, parallel devices, idempotency, isolation, validation and direct-table protection passed.');
}finally{for(const auth of created)await rpc('account_delete',auth);}
console.log('Temporary chess bot test accounts deleted.');
