import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createTestAccount,testRpc } from './live-test-accounts.mjs';
const c={window:{}};vm.runInNewContext(readFileSync(new URL('../env.js',import.meta.url),'utf8'),c);const e=c.window.ENV;
export const FOOLS_PGN='[White "Test Weiß"]\n[Black "Test Schwarz"]\n[Result "0-1"]\n\n1.f3 e5 2.g4 Qh4# 0-1';
export async function analysisRequest(path,body,extraHeaders={}){
  const r=await fetch(e.SUPABASE_URL+'/functions/v1/chess-analysis'+path,{method:body?'POST':'GET',headers:{apikey:e.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+e.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json',...extraHeaders},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
  const text=await r.text();let data;try{data=text?JSON.parse(text):null;}catch(_){throw Error('Unexpected analysis response: '+r.status);}
  return{status:r.status,data};
}
export async function createAnalysisAccount(role='dev'){
  const a=await createTestAccount('ana','QA Analyse');
  if(role==='dev'||role==='support'||role==='verified'){
    if(!/^qana[a-f0-9]{11}$/.test(a.username))throw Error('Unexpected test username');
    const sql=`update public.accounts set role='${role}' where username='${a.username}' and display_name='QA Analyse';`;
    const r=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8','spioniro-pi','docker','exec','-i','supabase-db','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-X'],{input:sql,encoding:'utf8',timeout:15000});
    if(r.status!==0||!r.stdout.includes('UPDATE 1'))throw Error(r.error?.message||r.stderr||'Could not prepare test role');
    const result=await testRpc('account_login',{p_username:a.username,p_code:a.code});a.snapshot=Array.isArray(result)?result[0]:result;
  }
  return a;
}
export const auth=a=>({username:a.username,code:a.code});
