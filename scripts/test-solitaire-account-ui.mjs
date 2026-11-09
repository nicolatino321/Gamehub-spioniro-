import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium,devices } from 'playwright';
const base=process.argv[2]||'http://127.0.0.1:3000';
const env=readFileSync(new URL('../env.js',import.meta.url),'utf8'),API=env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1],KEY=env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
const auth={p_username:'qsolui'+Date.now().toString(36),p_code:'QS3C'};
async function rpc(name,args){const r=await fetch(API+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+KEY,'Content-Type':'application/json'},body:JSON.stringify(args)});const t=await r.text(),b=t?JSON.parse(t):null;if(!r.ok)throw new Error(b?.message||t);return b;}
const browser=await chromium.launch(),errors=[];let registered=false;
async function open(opts){const ctx=await browser.newContext({...opts,serviceWorkers:'block'});await ctx.addInitScript(a=>{localStorage.setItem('spioniroAccountUsername',a.p_username);localStorage.setItem('spioniroAccountCode',a.p_code);},auth);const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.route('**/beta-guard.js*',route=>route.fulfill({contentType:'text/javascript',body:''}));await p.goto(base+'/games/solitaire/');await p.waitForFunction(()=>window.SolitaireGame?.save.official);return {ctx,p};}
const snap=p=>p.evaluate(()=>({save:SolitaireGame.save,state:SolitaireGame.state}));
try{
  auth.p_code=await rpc('account_register',{...auth,p_display_name:'QA Solitaire UI'});registered=true;
  const a=await open({viewport:{width:1440,height:1000}});
  await a.p.evaluate(()=>{SolitaireGame.act({type:'draw'});SolitaireGame.act({type:'draw'});SolitaireGame.act({type:'draw'});const a=SolitaireEngine.legalMoves(SolitaireGame.state)[0];if(a)SolitaireGame.act(a);});
  await a.p.waitForFunction(()=>SolitaireGame.save.synced===SolitaireGame.save.events.length);
  const initialCount=(await snap(a.p)).save.events.length;
  const b=await open(devices['iPad (gen 7)']);
  assert.deepEqual((await snap(a.p)).state,(await snap(b.p)).state);assert.equal((await snap(a.p)).save.id,(await snap(b.p)).save.id);
  await a.ctx.setOffline(true);await a.p.evaluate(()=>SolitaireGame.act({type:'draw'}));
  await b.p.evaluate(()=>SolitaireGame.act({type:'undo'}));await b.p.waitForFunction(n=>SolitaireGame.save.synced===n+1,initialCount);
  const remote=await rpc('solitaire_state',auth),local=await snap(a.p);
  await a.ctx.setOffline(false);await a.p.waitForSelector('#conflictDialog[open]');
  assert.deepEqual((await snap(a.p)).state,local.state);
  await a.p.getByRole('button',{name:'Lokalen Stand behalten'}).click();assert.equal((await snap(a.p)).save.official,false);
  assert.deepEqual((await rpc('solitaire_state',auth)).game.events,remote.game.events);
  console.log('✓ Desktop → iPad setzt exakt fort; Offline-Verzweigung zeigt Konflikt; lokale Auswahl bewahrt Serverstand');
  // Neustart der jetzt freien Partie muss denselben Seed behalten, auch mit angemeldetem Konto.
  const oldSeed=(await snap(a.p)).save.seed;
  await a.p.getByRole('button',{name:'Neustart',exact:true}).click();await a.p.getByRole('button',{name:'Neu starten',exact:true}).click();
  await a.p.waitForFunction(()=>SolitaireGame.state.moves===0);assert.equal((await snap(a.p)).save.seed,oldSeed);assert.equal((await snap(a.p)).save.official,false);
  console.log('✓ Neustart einer lokalen Partie mit Konto erhält dieselbe Verteilung');
  await a.ctx.close();await b.ctx.close();assert.deepEqual(errors,[]);
}finally{await browser.close();if(registered)await rpc('account_delete',auth);}
console.log('✓ Keine JavaScript-Fehler; Testkonto entfernt');
