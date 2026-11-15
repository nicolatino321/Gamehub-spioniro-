import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { sudokuFixture,spioniroFixture } from './personal-sync-fixtures.mjs';
const context={window:{}};vm.runInNewContext(readFileSync(new URL('../env.js',import.meta.url),'utf8'),context);
const e=context.window.ENV,headers={apikey:e.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+e.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
async function rpc(name,args){const r=await fetch(e.SUPABASE_URL+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});const text=await r.text(),body=text?JSON.parse(text):null;if(!r.ok)throw Error(body?.message||'API '+r.status);return body;}
const run=Date.now().toString(36),a={p_username:'qpsa'+run,p_code:'PS1A'},b={p_username:'qpsb'+run,p_code:'PS2B'},created=[];
const state=(auth,game,revision=null,doc=null)=>rpc('account_game_state_sync',{...auth,p_game:game,p_revision:revision,p_state:doc});
try{
  for(const auth of [a,b]){auth.p_code=await rpc('account_register',{...auth,p_display_name:'QA Personal Sync'});created.push(auth);}
  assert.equal((await state(a,'sudoku')).revision,0);
  const doc=sudokuFixture(),holes=doc.daily.puzzle.flatMap((v,i)=>v?[]:[i]);
  doc.daily.entries[holes[0]]=doc.daily.solution[holes[0]];doc.daily.notes[holes[1]]=6;doc.daily.elapsed=123;doc.daily.noteMode=true;doc.daily.selected=holes[1];
  doc.daily.undo=[{entries:doc.daily.puzzle.slice(),notes:Array(81).fill(0),selected:holes[0]}];
  let saved=await state(a,'sudoku',0,doc);assert.equal(saved.conflict,false);
  assert.deepEqual((await state(a,'sudoku')).state,doc,'full board restores over public API');
  const left=structuredClone(doc),right=structuredClone(doc);left.daily.entries[holes[2]]=doc.daily.solution[holes[2]];right.daily.entries[holes[3]]=doc.daily.solution[holes[3]];
  const parallel=await Promise.all([state(a,'sudoku',saved.revision,left),state(a,'sudoku',saved.revision,right)]);
  assert.equal(parallel.filter(r=>r.conflict).length,1,'parallel devices get an explicit revision conflict');
  saved=await state(a,'sudoku');const empty={...saved.state,daily:null};saved=await state(a,'sudoku',saved.revision,empty);
  const stale=await state(a,'sudoku',1,doc);assert.equal(stale.conflict,true);assert.equal(stale.state.daily,null,'stale upload cannot resurrect deletion');
  const done=structuredClone(doc);done.daily.entries=done.daily.solution.slice();done.daily.notes=Array(81).fill(0);done.daily.completed=true;done.daily.elapsed=150;
  saved=await state(a,'sudoku',saved.revision,done);assert.equal(saved.state.daily.completed,true);
  const spy=structuredClone(spioniroFixture),catalog=JSON.parse(readFileSync(new URL('../games/spioniro/words.json',import.meta.url),'utf8'));
  for(const [name,c]of Object.entries(catalog.categories))spy.categories[name]=Object.values(c.hintGroups).flatMap(g=>g.words);
  saved=await state(a,'spioniro',0,spy);assert.equal(saved.conflict,false);assert.deepEqual((await state(a,'spioniro')).state,spy,'full word catalog, players and options restore');
  delete spy.categories.Sport;saved=await state(a,'spioniro',saved.revision,spy);assert.equal((await state(a,'spioniro')).state.categories.Sport,undefined);
  assert.equal((await state(b,'sudoku')).state,null);assert.equal((await state(b,'spioniro')).state,null);
  await assert.rejects(state({...a,p_code:'ZZZZ'},'sudoku'));
  await assert.rejects(state(a,'sudoku',3,{...doc,daily:{...doc.daily,entries:[1,2]}}));
  await assert.rejects(state(a,'spioniro',saved.revision,{...spy,players:[{}]}));
  const direct=await fetch(e.SUPABASE_URL+'/rest/v1/account_game_states?select=*',{headers});assert.equal(direct.ok,false);
  console.log('Public Pi API: full Sudoku/undo/notes/time, simultaneous edits, stale deletion protection, completed boards, full word catalogs/options, validation and account isolation passed.');
}finally{
  const cleanup=await Promise.allSettled(created.map(auth=>rpc('account_delete',auth)));
  assert.ok(cleanup.every(r=>r.status==='fulfilled'),'Temporary test account cleanup failed');
}
console.log('Temporary personal-sync test accounts deleted.');
