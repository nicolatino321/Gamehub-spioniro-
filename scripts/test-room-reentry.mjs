import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { createTestAccount,removeTestAccounts,testRpc } from './live-test-accounts.mjs';
const port=Number(process.env.ROOM_REENTRY_TEST_PORT||3112),base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['scripts/serve-local.mjs',String(port)],{stdio:'ignore'});
let browser;
const rooms=[],errors=[];
const session=page=>page.evaluate(()=>{
  if(typeof online!=='undefined'&&online.roomId)return{id:online.roomId,code:online.code,pid:online.meId,token:online.token};
  return window.__draw?.room||window.__tel?.room||null;
});
async function waitRoom(page){
  try{await page.waitForFunction(()=>typeof online!=='undefined'?!!online.roomId:!!(window.__draw?.room||window.__tel?.room));}
  catch(e){throw Error('Room entry failed: '+JSON.stringify(await page.evaluate(()=>({url:location.href,status:document.querySelector('#homeStatus')?.textContent,accountReady:SpioniroAccount.isLoggedIn(),saved:!!localStorage.getItem('sp-tel-session')})))+'; '+e.message);}
}
try{
  for(let i=0;i<50;i++){try{if((await fetch(base+'/')).ok)break;}catch(_){}await new Promise(r=>setTimeout(r,100));}
  const sdk=await fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');assert.ok(sdk.ok);const sdkBody=await sdk.text();
  browser=await chromium.launch();
  for(const game of ['spioniro','draw','stille-post'].filter(g=>!process.argv[2]||g===process.argv[2])){
    const account=await createTestAccount('reentry','QA Gerätewechsel');
    async function device(width){
      const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width,height:900}});
      await ctx.addInitScript(a=>{localStorage.setItem('spioniroAccountUsername',a.username);localStorage.setItem('spioniroAccountCode',a.code);localStorage.setItem('spioniroAccountSnapshot',JSON.stringify(a.snapshot))},account);
      await ctx.route('**/*supabase-js@2*',r=>r.fulfill({contentType:'text/javascript',body:sdkBody}));
      await ctx.route(/https:\/\/fonts\./,r=>r.abort());
      await ctx.route('**/rest/v1/rpc/social_*',r=>r.abort());
      const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(game+': '+e.message));
      return{ctx,page};
    }
    const a=await device(1280),b=await device(390);
    await a.page.goto(base+'/games/'+game+'/');await a.page.locator('#smCreate').click();await waitRoom(a.page);
    const first=await session(a.page),cleanup={game,...first};rooms.push(cleanup);
    await b.page.goto(base+'/games/'+game+'/?join='+first.code);await waitRoom(b.page);
    const second=await session(b.page);Object.assign(cleanup,second);
    assert.equal(second.id,first.id);assert.equal(second.pid,first.pid);assert.notEqual(second.token,first.token);
    // The old device must stop, rather than continuously reclaiming the same seat.
    await a.page.waitForFunction(()=>typeof online!=='undefined'?!online.roomId:!(window.__draw?.room||window.__tel?.room),null,{timeout:25000});
    await b.page.reload();await waitRoom(b.page);
    assert.equal((await session(b.page)).token,second.token,'reload keeps the current device session');
    await b.page.goto(base+'/');await b.page.goBack();await waitRoom(b.page);
    assert.equal((await session(b.page)).id,first.id,'browser back resumes the same room');
    if(game!=='spioniro'){
      await b.page.waitForFunction(()=>((window.__draw||window.__tel).members||[]).length===1);
      assert.equal(await b.page.evaluate(()=>((window.__draw||window.__tel).members||[]).length),1);
    }else{
      await b.page.waitForFunction(()=>online.members.length===1&&online.hostId===online.meId);
      assert.equal(await b.page.evaluate(()=>online.hostId===online.meId),true);
    }
    await a.ctx.close();await b.ctx.close();
    console.log(game+': second device, old session stopped, reload and browser back passed.');
  }
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();server.kill();
  for(const r of rooms){const name=r.game==='spioniro'?'spy_leave':r.game==='draw'?'draw_leave':'tel_leave';await testRpc(name,{p_room_id:r.id,p_player_id:r.pid,p_member_token:r.token});}
  await removeTestAccounts();
}
