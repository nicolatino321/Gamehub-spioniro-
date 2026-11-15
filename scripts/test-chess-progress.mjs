import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const port=3106,base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['scripts/serve-local.mjs',String(port)],{stdio:'ignore'});
for(let i=0;i<40;i++){try{if((await fetch(base+'/')).ok)break;}catch(_){}await new Promise(r=>setTimeout(r,100));}
const browser=await chromium.launch(),rows=new Map(),errors=[];
let offline=false;
function remote(a){
  let s=rows.get(a.p_username);if(!s){s={legacy:{},devices:{}};rows.set(a.p_username,s);}
  const own=s.devices[a.p_device_id]||(s.devices[a.p_device_id]={});
  for(const [id,n] of Object.entries(a.p_legacy||{}))s.legacy[id]=Math.max(s.legacy[id]||0,n);
  for(const [id,n] of Object.entries(a.p_counts||{}))own[id]=Math.max(own[id]||0,n);
  const wins={...s.legacy};for(const device of Object.values(s.devices))for(const [id,n]of Object.entries(device))wins[id]=(wins[id]||0)+n;
  return {wins,own:{...own},legacy:{...s.legacy}};
}
async function open(old=null){
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.addInitScript(old=>{if(old&&!localStorage.getItem('testSeeded')){localStorage.setItem('chessBotWins',JSON.stringify(old));localStorage.setItem('testSeeded','1');}},old);
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/env.js')return route.fulfill({contentType:'text/javascript',body:`window.ENV={SUPABASE_URL:'${base}',SUPABASE_PUBLISHABLE_KEY:'test-key'};`});
    if(url.pathname==='/account.js')return route.fulfill({contentType:'text/javascript',body:`window.__owner='alice';window.__listeners=[];window.SpioniroAccount={getUsername:()=>__owner,getCode:()=>__owner?'AB12':'',getSnapshot:()=>__owner?{username:__owner,display_name:__owner,user_id:'id-'+__owner}:null,getUserId:()=>__owner?'id-'+__owner:null,getDisplayName:()=>__owner,getAvatar:()=>'',getBadges:()=>[],isLoggedIn:()=>!!__owner,onChange:f=>{__listeners.push(f);f(SpioniroAccount.getSnapshot());return()=>{}}};`});
    if(/account-ui\.js|social\.js/.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:''});
    if(url.pathname==='/rest/v1/rpc/chess_bot_progress_sync')return route.fulfill({status:offline?503:200,contentType:'application/json',body:JSON.stringify(offline?{}:remote(route.request().postDataJSON()))});
    if(url.origin!==base)return route.fulfill({contentType:'text/javascript',body:''});
    return route.continue();
  });
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/games/chess/');await page.locator('#smBot').waitFor();
  await page.evaluate(()=>ChessBotProgress.sync());
  return {ctx,page};
}
const settle=p=>p.evaluate(()=>ChessBotProgress.sync());
const login=(p,user)=>p.evaluate(user=>{window.__owner=user;__listeners.forEach(fn=>fn(SpioniroAccount.getSnapshot()));},user);
try{
  const a=await open({willi:2});
  await a.page.locator('#smBot').click();
  assert.match(await a.page.locator('[data-bot="willi"] .bot-won').getAttribute('title'),/2/);
  await a.page.locator('[data-bot="willi"]').click();await a.page.locator('#botColor [data-color="w"]').click();await a.page.locator('#botStart').click();
  await a.page.evaluate(()=>ChessUI.setPosition('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'));
  const clickCell=async(r,c)=>{const b=await a.page.locator('#board').boundingBox();await a.page.mouse.click(b.x+(c+.5)*b.width/8,b.y+(r+.5)*b.width/8);};
  await clickCell(7,0);await clickCell(0,0);await a.page.locator('#endOverlay.show').waitFor();
  assert.equal((await settle(a.page)).willi,3,'actual checkmate adds one victory');
  await a.page.locator('#endReview').click();await a.page.locator('#showResult').click();
  assert.equal((await settle(a.page)).willi,3,'viewing result does not count twice');
  const b=await open();await b.page.locator('#smBot').click();
  assert.match(await b.page.locator('[data-bot="willi"] .bot-won').getAttribute('title'),/3/);
  offline=true;
  for(const p of [a.page,b.page]){await p.evaluate(()=>ChessBotProgress.record('mia'));await settle(p);}
  assert.equal((await b.page.evaluate(()=>ChessBotProgress.wins())).mia,1,'offline victory retained');
  offline=false;
  await Promise.all([settle(a.page),settle(b.page)]);await settle(a.page);await settle(b.page);
  assert.equal((await a.page.evaluate(()=>ChessBotProgress.wins())).mia,2,'independent devices add wins');
  await settle(a.page);assert.equal((await settle(b.page)).mia,2,'retries are idempotent');
  await login(a.page,'bob');assert.deepEqual(await settle(a.page),{},'other account does not inherit victories');
  await a.page.evaluate(()=>ChessBotProgress.record('rex','alice'));
  assert.equal((await settle(a.page)).rex,undefined,'a game started by Alice cannot credit Bob');
  await login(a.page,'alice');assert.equal((await settle(a.page)).rex,1);
  await a.page.reload();await a.page.locator('#smBot').waitFor();assert.equal((await settle(a.page)).rex,1,'reload restores named progress');
  await a.page.evaluate(()=>localStorage.removeItem('chessBotProgress:v1:user:alice'));
  await settle(a.page);await a.page.evaluate(()=>ChessBotProgress.record('rex'));
  assert.equal((await settle(a.page)).rex,2,'server restores own counter baseline after a local cache loss');
  await login(a.page,'');await a.page.evaluate(()=>ChessBotProgress.record('kurt'));
  await login(a.page,'bob');assert.equal((await settle(a.page)).kurt,1,'guest wins imported on login');
  await login(a.page,'carol');assert.deepEqual(await settle(a.page),{},'guest wins are claimed only once');
  await login(a.page,'guest');await a.page.evaluate(()=>ChessBotProgress.record('sven'));
  assert.equal((await settle(a.page)).sven,1,'a registered user named guest still syncs');
  await login(a.page,'');assert.equal((await settle(a.page)).sven,undefined,'visitor storage is separate from an account named guest');
  await login(a.page,'alice');await settle(a.page);await a.page.locator('#smBot').click();
  mkdirSync('test-artifacts/chess-progress',{recursive:true});
  await a.page.screenshot({path:'test-artifacts/chess-progress/mobile.png',animations:'disabled'});
  await a.page.setViewportSize({width:1280,height:900});
  await a.page.screenshot({path:'test-artifacts/chess-progress/desktop.png',animations:'disabled'});
  assert.deepEqual(errors,[]);
  await a.ctx.close();await b.ctx.close();
  console.log('Chess bot progress: real checkmate, two devices, old wins, offline wins, retries, reload, guest import and account isolation passed.');
}finally{await browser.close();server.kill();}
