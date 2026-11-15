import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
const context={window:{}};vm.runInNewContext(readFileSync(new URL('../env.js',import.meta.url),'utf8'),context);
const e=context.window.ENV,created=[];
export async function testRpc(name,args){
  const response=await fetch(e.SUPABASE_URL+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:e.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+e.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  const text=await response.text(),data=text?JSON.parse(text):null;if(!response.ok)throw Error(data?.message||'API '+response.status);return data;
}
export async function createTestAccount(prefix,displayName){
  const username='q'+prefix.slice(0,3)+randomUUID().replaceAll('-','').slice(0,11);
  const code=await testRpc('account_register',{p_username:username,p_display_name:displayName,p_code:'RE1A'});
  const account={username,code};created.push(account);
  const result=await testRpc('account_login',{p_username:username,p_code:code});
  account.snapshot=Array.isArray(result)?result[0]:result;account.id=account.snapshot.user_id||account.snapshot.id;
  return account;
}
export async function removeTestAccounts(){
  for(const a of created.splice(0))await testRpc('account_delete',{p_username:a.username,p_code:a.code});
}
