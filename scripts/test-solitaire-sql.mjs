// Vollständige SQL/JS-Parität. Alle Änderungen laufen mit ROLLBACK.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),E=require('../games/solitaire/engine.js');
const schema=readFileSync(new URL('../supabase/schema/68_solitaire.sql',import.meta.url),'utf8');
let sql='begin; set local client_min_messages=warning;\n'+schema+'\n';
let count=0;
for(const seed of [1,2,701,99999,2147483646]) for(const mode of [1,3]){
  const events=[],stack=[];let st=E.create(seed,mode);
  for(let i=0;i<100&&!st.won;i++){
    if(i%13===12&&stack.length){events.push({type:'undo'});st=stack.pop();continue;}
    const legal=E.legalMoves(st),a=i%4===0||!legal.length?{type:'draw'}:legal[(seed+i*17)%legal.length];
    const n=E.apply(st,a);if(!n)break;stack.push(st);st=n;events.push(a);
  }
  const expect=JSON.stringify(st),log=JSON.stringify(events);count++;
  sql+=`do $test$ begin if private.solitaire_run(${seed},${mode},$json$${log}$json$::jsonb) <> $json$${expect}$json$::jsonb then raise exception 'Parität Seed ${seed} Modus ${mode}';end if;end $test$;\n`;
}
sql+=`do $test$ begin
  begin perform private.solitaire_run(1,1,'[{"type":"undo"}]');raise exception 'TEST: Undo akzeptiert';exception when raise_exception then if sqlerrm like 'TEST:%' then raise;end if;end;
  begin perform private.solitaire_run(1,1,'[{"type":"move","from":{"pile":"tableau","index":0,"card":0},"to":{"pile":"foundation","index":2}}]');raise exception 'TEST: Ziel akzeptiert';exception when raise_exception then if sqlerrm like 'TEST:%' then raise;end if;end;
  if has_table_privilege('anon','public.solitaire_games','SELECT') then raise exception 'TEST: Direktzugriff';end if;
  if has_function_privilege('anon','private.solitaire_run(bigint,integer,jsonb)','EXECUTE') then raise exception 'TEST: private Funktion';end if;
end $test$;
rollback;`;
const result=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=10','spioniro-pi','docker','exec','-i','supabase-db','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:sql,encoding:'utf8',maxBuffer:4*1024*1024});
assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message);
assert(result.stdout.includes('ROLLBACK'));console.log(`✓ ${count} SQL/JS-Partien mit je bis zu 100 Aktionen, Undo, ungültige Züge und Zugriffsrechte; ROLLBACK bestätigt.`);
