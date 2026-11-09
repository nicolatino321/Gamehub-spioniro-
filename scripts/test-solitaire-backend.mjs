import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { E,solve } from './solitaire-test-helpers.mjs';
const env=readFileSync(new URL('../env.js',import.meta.url),'utf8'),API=env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1],KEY=env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
const headers={apikey:KEY,Authorization:'Bearer '+KEY,'Content-Type':'application/json'};
async function rpc(name,args){const res=await fetch(API+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args)});const text=await res.text(),body=text?JSON.parse(text):null;if(!res.ok)throw new Error(body?.message||text);return body;}
const run=Date.now().toString(36),A={p_username:'qsola'+run,p_code:'QS1A'},B={p_username:'qsolb'+run,p_code:'QS2B'},created=[];
const sync=(u,g,base,events,extra={})=>rpc('solitaire_sync',{...u,p_id:g.id,p_base:base,p_events:events,p_elapsed:1000,p_paused:false,...extra});
try{
  for(const u of [A,B]){u.p_code=await rpc('account_register',{...u,p_display_name:'QA Solitär'});created.push(u);}
  assert.equal((await rpc('solitaire_state',A)).game,null);
  await assert.rejects(rpc('solitaire_state',{...A,p_code:'XXXX'}));
  let g=await rpc('solitaire_new',{...A,p_mode:3,p_restart:null});assert(g.official);assert.equal(g.events.length,0);assert.equal(E.create(g.seed,3).stock.length,24);
  const draws=Array.from({length:3},()=>({type:'draw'}));let reply=await sync(A,g,0,draws);assert.equal(reply.game.events.length,3);
  reply=await sync(A,g,0,draws);assert.equal(reply.game.events.length,3);
  const concurrent=await Promise.all([sync(A,g,3,[{type:'draw'}]),sync(A,g,3,[{type:'draw'}])]);assert(concurrent.every(r=>!r.conflict));
  assert.equal((await rpc('solitaire_state',A)).game.events.length,4);
  reply=await sync(A,g,3,[{type:'undo'}]);assert(reply.conflict);assert.equal(reply.game.events.length,4);
  await assert.rejects(sync(B,g,0,[]));await assert.rejects(sync(A,{id:crypto.randomUUID()},0,[]));
  const wrong={type:'move',from:{pile:'waste',index:0},to:{pile:'foundation',index:(E.suit(E.replay(g.seed,3,[...draws,{type:'draw'}]).state.waste.at(-1))+1)%4}};
  await assert.rejects(sync(A,g,4,[wrong]));assert.equal((await rpc('solitaire_state',A)).game.events.length,4);
  reply=await sync(A,g,4,[{type:'undo'},{type:'undo'}],{p_paused:true});assert.equal(reply.game.events.length,6);assert(reply.game.paused);assert.deepEqual(E.replay(g.seed,3,reply.game.events).state,E.replay(g.seed,3,draws.slice(0,2)).state);
  console.log('✓ Anmeldung, Server-Seed, Gerätewechsel, Wiederholungen, parallele Anfragen, Konflikte, Undo, Manipulationsschutz');
  let won;
  for(let i=0;i<20&&!won;i++){g=await rpc('solitaire_new',{...A,p_mode:1,p_restart:null});won=solve(g.seed,1,16000);}
  assert(won,'Keine Siegpartie innerhalb des Testbudgets gefunden');
  reply=await sync(A,g,0,won.events,{p_elapsed:120000});assert.equal(reply.game.events.length,won.events.length);assert(E.replay(g.seed,1,reply.game.events).state.won);
  const elapsed=reply.game.elapsed;await new Promise(r=>setTimeout(r,100));reply=await sync(A,g,0,won.events,{p_elapsed:0});assert.equal(reply.game.elapsed,elapsed,'Gewinnzeit verändert sich nach Sieg');
  for(const sort of ['score','time','moves']){const rows=await rpc('solitaire_leaderboard',{p_mode:1,p_sort:sort,p_username:null,p_code:null});const row=rows.find(r=>r.username===A.p_username);assert(row);assert.equal(row.score,E.score(won.state));assert.equal(row.moves,won.state.moves);assert.equal(row.elapsed,elapsed);}
  const other=await rpc('solitaire_leaderboard',{p_mode:3,p_sort:'score'});assert(!other.some(r=>r.username===A.p_username));
  const stats=await rpc('solitaire_stats',{...A,p_mode:1});assert.equal(stats.wins,1);assert.equal(stats.best,E.score(won.state));assert.equal(stats.streak,1);
  const direct=await fetch(API+'/rest/v1/solitaire_games?select=*',{headers});assert(!direct.ok,'Direktzugriff auf fremde Partien');
  console.log('✓ Echte Siegpartie servergeprüft, Punkte = JS, Gewinnzeit eingefroren, drei Bestenlisten pro Modus, Statistik und RLS');
}finally{for(const u of created)await rpc('account_delete',u);}
console.log('✓ Testkonten und zugehörige Partien entfernt');
