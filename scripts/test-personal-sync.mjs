import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const base=process.argv[2]||'http://127.0.0.1:3108',browser=await chromium.launch(),rows=new Map(),results=new Map(),errors=[];
let offline=false;
const clone=v=>structuredClone(v);
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
async function device(game){
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/env.js')return route.fulfill({contentType:'text/javascript',body:`window.ENV={SUPABASE_URL:'${base}',SUPABASE_PUBLISHABLE_KEY:'test-key'};`});
    if(url.pathname==='/account.js')return route.fulfill({contentType:'text/javascript',body:`window.__user='alice';window.__listeners=[];window.SpioniroAccount={getUsername:()=>__user,getCode:()=>__user?'AB12':'',getSnapshot:()=>__user?{username:__user,user_id:'id-'+__user,display_name:__user}:null,getUserId:()=>__user?'id-'+__user:null,getDisplayName:()=>__user,getAvatar:()=>'',getBadges:()=>[],isLoggedIn:()=>!!__user,onChange:f=>{__listeners.push(f);f(SpioniroAccount.getSnapshot());return()=>{}}};`});
    if(/account-ui\.js|social\.js/.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:''});
    if(url.pathname==='/games/shared/room-net.js')return route.fulfill({contentType:'text/javascript',body:`window.SpioniroRoomNet={rpc:async(name,args)=>{const r=await fetch('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)});if(!r.ok)throw Error('offline');const t=await r.text();return t?JSON.parse(t):null;}};`});
    if(url.pathname.startsWith('/rest/v1/rpc/')){
      if(offline)return route.fulfill({status:503,body:'{}'});
      const a=route.request().postDataJSON(),name=url.pathname.split('/').at(-1);let reply=null;
      if(name==='account_game_state_sync'){
        const key=a.p_username+':'+a.p_game,old=rows.get(key)||{state:null,revision:0};
        if(a.p_state!==null&&a.p_revision===old.revision){const value={state:clone(a.p_state),revision:old.revision+1};rows.set(key,value);reply={...value,conflict:false};}
        else reply={...old,conflict:a.p_state!==null&&a.p_revision!==old.revision};
      }else if(name==='sudoku_daily_submit'){results.set(a.p_username+':'+a.p_day,{display_name:a.p_username,seconds:a.p_seconds,is_me:true});}
      else if(name==='sudoku_daily_friends')reply=results.has(a.p_username+':'+a.p_day)?[results.get(a.p_username+':'+a.p_day)]:[];
      else reply=[];
      return route.fulfill({contentType:'application/json',body:JSON.stringify(canonical(reply))});
    }
    if(url.origin!==base)return route.fulfill({contentType:'text/javascript',body:''});
    return route.continue();
  });
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/games/'+game+'/');
  await page.waitForFunction(game=>game==='sudoku'?!!window.__sudoku?.sync:!!window.SpioniroPersonalSync,game);
  await sync(page,game);return {ctx,page};
}
const sync=(p,game)=>p.evaluate(game=>game==='sudoku'?__sudoku.sync():SpioniroPersonalSync.sync(),game);
const login=(p,user)=>p.evaluate(user=>{window.__user=user;__listeners.forEach(f=>f(SpioniroAccount.getSnapshot()));},user);
async function enter(p,i,value){await p.locator('.cell').nth(i).click();await p.locator('[data-number="'+value+'"]').click();}
async function category(p,name,words){
  await p.evaluate(name=>{openCatManager();if(Object.hasOwn(SpioniroProfileAdapter.get().categories,name)){openCatEditor(name);hide('overlayCatManager');show('overlayCatEditor');}},name);
  if(!await p.locator('#overlayCatEditor').isVisible()){await p.locator('#newCatName').fill(name);await p.locator('#btnCreateCat').click();}
  await p.locator('#modalWords').fill(words.join(', '));await p.locator('#btnSaveCat').click();
}
mkdirSync('test-artifacts/personal-sync',{recursive:true});
try{
  const a=await device('sudoku');await a.page.locator('#smDaily').click();
  const holes=await a.page.evaluate(()=>__sudoku.state.puzzle.flatMap((v,i)=>v?[]:[i]));
  const solution=await a.page.evaluate(()=>__sudoku.state.solution);
  await enter(a.page,holes[0],solution[holes[0]]);await a.page.locator('#notesBtn').click();await enter(a.page,holes[1],2);
  await a.page.clock.install();await a.page.clock.fastForward(13000);
  await sync(a.page,'sudoku');
  const b=await device('sudoku');await b.page.locator('#smDaily').click();
  assert.equal(await b.page.evaluate(i=>__sudoku.state.entries[i],holes[0]),solution[holes[0]]);
  assert.equal(await b.page.evaluate(i=>__sudoku.state.notes[i],holes[1]),2);
  assert.equal(await b.page.evaluate(()=>__sudoku.state.noteMode),true);
  assert.equal(await b.page.evaluate(()=>__sudoku.state.elapsed>=13),true,'elapsed time restores');
  assert.equal(await b.page.locator('#undoBtn').isEnabled(),true,'undo history restores on another device');
  await b.page.locator('#undoBtn').click();await sync(b.page,'sudoku');await sync(a.page,'sudoku');
  assert.equal(await a.page.evaluate(i=>__sudoku.state.notes[i],holes[1]),0,'undo and note deletion sync');
  await b.page.locator('#settingsBtn').click();await b.page.locator('#optErrors').uncheck();await b.page.locator('#settingsClose').click();await sync(b.page,'sudoku');await sync(a.page,'sudoku');
  assert.equal(await a.page.locator('#optErrors').isChecked(),false,'error highlighting option syncs');
  for(const p of [a.page,b.page])if(await p.evaluate(()=>__sudoku.state.noteMode))await p.locator('#notesBtn').click();
  await Promise.all([sync(a.page,'sudoku'),sync(b.page,'sudoku')]);
  offline=true;await enter(a.page,holes[2],solution[holes[2]]);await enter(b.page,holes[3],solution[holes[3]]);
  await Promise.all([sync(a.page,'sudoku'),sync(b.page,'sudoku')]);offline=false;
  await Promise.all([sync(a.page,'sudoku'),sync(b.page,'sudoku')]);await sync(a.page,'sudoku');await sync(b.page,'sudoku');
  for(const p of [a.page,b.page])assert.deepEqual(await p.evaluate(ids=>ids.map(i=>__sudoku.state.entries[i]),[holes[2],holes[3]]),[solution[holes[2]],solution[holes[3]]]);
  await b.page.screenshot({path:'test-artifacts/personal-sync/sudoku-mobile.png',animations:'disabled'});
  await b.page.setViewportSize({width:1280,height:900});await b.page.screenshot({path:'test-artifacts/personal-sync/sudoku-desktop.png',animations:'disabled'});await b.page.setViewportSize({width:390,height:844});
  await b.page.locator('#settingsBtn').click();await b.page.locator('#setMenu').click();await b.page.locator('#smLocal').click();await b.page.locator('[data-difficulty="easy"]').click();await b.page.locator('#startGameBtn').click();await sync(b.page,'sudoku');await sync(a.page,'sudoku');
  assert.equal(await a.page.evaluate(()=>__sudoku.store.random.difficulty),'easy','random puzzle and difficulty sync');
  const randomHole=await b.page.evaluate(()=>__sudoku.state.puzzle.findIndex(v=>!v));
  const randomValue=await b.page.evaluate(i=>__sudoku.state.solution[i],randomHole);
  await enter(b.page,randomHole,randomValue);await sync(b.page,'sudoku');await sync(a.page,'sudoku');
  assert.equal(await a.page.evaluate(i=>__sudoku.store.random.entries[i],randomHole),randomValue,'random puzzle numbers sync');
  await b.page.locator('#settingsBtn').click();await b.page.locator('#setRestart').click();await b.page.locator('#setRestart').click();await sync(b.page,'sudoku');await sync(a.page,'sudoku');
  assert.equal(await a.page.evaluate(i=>__sudoku.store.random.entries[i],randomHole),0,'restart syncs without resurrecting numbers');
  await b.page.locator('#settingsBtn').click();await b.page.locator('#setMenu').click();
  await b.page.locator('#settingsBtn').click();await b.page.locator('#setClearAll').click();await b.page.locator('#setClearAll').click();await b.page.locator('#settingsClose').click();
  await sync(b.page,'sudoku');offline=true;await enter(a.page,holes[4],solution[holes[4]]);await sync(a.page,'sudoku');offline=false;await sync(a.page,'sudoku');
  assert.equal(await a.page.evaluate(()=>__sudoku.store.daily),null,'stale device cannot resurrect cleared game');
  await b.page.locator('#smDaily').click();
  await b.page.evaluate(()=>{const s=__sudoku.state;for(let i=0;i<81;i++)if(!s.puzzle[i]){document.querySelectorAll('.cell')[i].click();document.querySelector('[data-number="'+s.solution[i]+'"]').click();}});
  await sync(b.page,'sudoku');await sync(a.page,'sudoku');
  assert.equal(await a.page.evaluate(()=>__sudoku.store.daily.completed),true,'completed board restores');
  await a.page.locator('#smDaily').click();await a.page.locator('#completeOverlay:not(.hidden)').waitFor();
  await login(a.page,'bob');await sync(a.page,'sudoku');assert.equal(await a.page.evaluate(()=>__sudoku.store.daily),null,'Sudoku accounts isolated');
  await login(a.page,'alice');await sync(a.page,'sudoku');
  mkdirSync('test-artifacts/personal-sync',{recursive:true});await a.page.screenshot({path:'test-artifacts/personal-sync/sudoku.png',animations:'disabled'});
  await a.ctx.close();await b.ctx.close();

  const c=await device('spioniro');await c.page.locator('#smLocal').click();
  await c.page.locator('#playerName').fill('Alex');await c.page.locator('#btnAddPlayer').click();await c.page.locator('#playerName').fill('Bea');await c.page.locator('#btnAddPlayer').click();
  await category(c.page,'Meine Karten',['Apfel','Birne']);
  await c.page.locator('#hintToggle').click();await c.page.locator('#votingToggle').click();await c.page.evaluate(()=>openSettings('gameplay'));
  await c.page.locator('#newSpyPresetVal').fill('5');await c.page.locator('#btnAddSpyPreset').click();
  await c.page.locator('#newTimePresetVal').fill('37');await c.page.locator('#btnAddTimePreset').click();await c.page.locator('#timePresetList .preset-row').filter({hasText:'37 Minuten'}).click();
  await c.page.locator('#btnCloseSettings').click();await sync(c.page,'spioniro');
  const d=await device('spioniro');
  assert.deepEqual(await d.page.evaluate(()=>SpioniroProfileAdapter.get().categories['Meine Karten']),['Apfel','Birne']);
  assert.deepEqual(await d.page.evaluate(()=>SpioniroProfileAdapter.get().players),['Alex','Bea']);
  assert.equal(await d.page.evaluate(()=>SpioniroProfileAdapter.get().minutes),'37');
  assert.equal(await d.page.evaluate(()=>SpioniroProfileAdapter.get().hint||SpioniroProfileAdapter.get().voting),false,'hint and voting options sync');
  assert.equal(await d.page.evaluate(()=>SpioniroProfileAdapter.get().spyPresets.some(p=>p.spies===5)),true,'custom spy presets sync');
  await d.page.reload();await d.page.waitForFunction(()=>!!window.SpioniroPersonalSync);await sync(d.page,'spioniro');
  assert.equal(await d.page.evaluate(()=>SpioniroProfileAdapter.get().minutes),'37','custom selected time survives reload');
  offline=true;await category(c.page,'Meine Karten',['Apfel','Birne','Kirsche']);await category(d.page,'Meine Karten',['Apfel','Birne','Mango']);
  await Promise.all([sync(c.page,'spioniro'),sync(d.page,'spioniro')]);offline=false;
  await Promise.all([sync(c.page,'spioniro'),sync(d.page,'spioniro')]);await sync(c.page,'spioniro');await sync(d.page,'spioniro');
  assert.deepEqual(new Set(await c.page.evaluate(()=>SpioniroProfileAdapter.get().categories['Meine Karten'])),new Set(['Apfel','Birne','Kirsche','Mango']));
  offline=true;
  for(const [p,value] of [[c.page,'9'],[d.page,'11']]){await p.evaluate(value=>{const doc=SpioniroProfileAdapter.get();doc.minutes=value;SpioniroProfileAdapter.set(doc);},value);await sync(p,'spioniro');}
  offline=false;await Promise.all([sync(c.page,'spioniro'),sync(d.page,'spioniro')]);await sync(c.page,'spioniro');await sync(d.page,'spioniro');
  const recovery=await d.page.evaluate(()=>JSON.parse(localStorage.getItem('sp-account-game:v1:spioniro:user:alice:backups')||'[]'));
  const recoveryPage=recovery.length?d.page:c.page;
  const restoredMinutes=await recoveryPage.evaluate(()=>JSON.parse(localStorage.getItem('sp-account-game:v1:spioniro:user:alice:backups'))[0].state.minutes);
  await recoveryPage.evaluate(()=>SpioniroPersonalSync.showHistory());await recoveryPage.locator('dialog[open] button').first().click();await sync(recoveryPage,'spioniro');
  assert.equal(await recoveryPage.evaluate(()=>SpioniroProfileAdapter.get().minutes),restoredMinutes,'conflict backup can be restored');
  await category(d.page,'Sport',['Nur mein eigenes Wort']);
  assert.equal(await d.page.evaluate(()=>pickWordWithHint('Sport').word),'Nur mein eigenes Wort','edited built-in words are actually used');
  await sync(d.page,'spioniro');await sync(c.page,'spioniro');
  await c.page.evaluate(()=>{openCatEditor('Sport');hide('overlayCatManager');show('overlayCatEditor');});
  c.page.once('dialog',dialog=>dialog.accept());await c.page.locator('#btnDeleteCat').click();await sync(c.page,'spioniro');await sync(d.page,'spioniro');
  await d.page.reload();await d.page.waitForFunction(()=>!!window.SpioniroPersonalSync);await sync(d.page,'spioniro');
  assert.equal(await d.page.evaluate(()=>Object.hasOwn(SpioniroProfileAdapter.get().categories,'Sport')),false,'deleted category stays deleted after reload');
  await login(d.page,'bob');await sync(d.page,'spioniro');assert.equal(await d.page.evaluate(()=>SpioniroProfileAdapter.get().categories['Meine Karten']),undefined,'personal libraries isolated');
  await login(d.page,'alice');await sync(d.page,'spioniro');assert.equal(await d.page.evaluate(()=>SpioniroProfileAdapter.get().categories['Meine Karten'].length),4);
  await d.page.evaluate(()=>openCatManager());await d.page.screenshot({path:'test-artifacts/personal-sync/spioniro.png',animations:'disabled'});
  await c.ctx.close();await d.ctx.close();assert.deepEqual(errors,[]);
  console.log('Browser: full Sudoku boards/notes/undo, concurrent offline cells, random puzzles, deletion, completed boards, personal words/players/options, concurrent word edits, durable category deletion and account isolation passed.');
}finally{await browser.close();}
